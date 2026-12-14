'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const config = require('./config');

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const KEYLEN = 64;

// ---------- Passwords (scrypt, per-user salt, constant-time compare) ----------
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length,
    { N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
  return crypto.timingSafeEqual(key, expected);
}

// A hash used when the username does not exist, so response time does not reveal valid usernames.
let dummyHash;
async function getDummyHash() { return (dummyHash ??= await hashPassword(crypto.randomBytes(12).toString('hex'))); }

const COMMON = new Set(['password', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'admin123', 'india123', 'welcome123', 'iloveyou']);
function passwordProblems(password, username = '') {
  const p = String(password || '');
  if (p.length < 10) return 'Password must be at least 10 characters long.';
  if (p.length > 200) return 'Password is too long.';
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'Password must contain both letters and numbers.';
  if (COMMON.has(p.toLowerCase())) return 'This password is too common.';
  if (username && p.toLowerCase().includes(String(username).toLowerCase())) return 'Password must not contain the username.';
  return null;
}

function generateTempPassword() {
  // 16 chars from an unambiguous alphabet, guaranteed to contain a digit and letters.
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  while (out.length < 14) out += alphabet[crypto.randomInt(alphabet.length)];
  return out + crypto.randomInt(10) + alphabet[crypto.randomInt(24)];
}

// ---------- Sessions (opaque random token; only its SHA-256 is stored) ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const cookieName = () => (config.secureCookies ? '__Host-sd_sid' : 'sd_sid');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k && !(k in out)) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function createSession(db, userId, req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expires = now + config.sessionAbsoluteHours * 3600e3;
  db.prepare(`INSERT INTO sessions (id_hash, user_id, csrf_token, created_at, last_seen, expires_at, ip, user_agent)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(sha256(token), userId, csrf, now, now, expires, req.ip, String(req.get('user-agent') || '').slice(0, 300));
  res.cookie(cookieName(), token, {
    httpOnly: true, secure: config.secureCookies, sameSite: 'strict', path: '/',
    maxAge: config.sessionAbsoluteHours * 3600e3,
  });
  return csrf;
}

function destroySession(db, req, res) {
  const token = parseCookies(req.headers.cookie)[cookieName()];
  if (token) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha256(token));
  res.clearCookie(cookieName(), { httpOnly: true, secure: config.secureCookies, sameSite: 'strict', path: '/' });
}

// Loads req.user (with jurisdiction path) when a valid session cookie is present.
function sessionMiddleware(db) {
  const getSession = db.prepare(`
    SELECT s.id_hash, s.csrf_token, s.last_seen, s.expires_at,
           u.id, u.username, u.full_name, u.role, u.jurisdiction_id, u.must_change_password, u.is_active,
           l.path AS scope_path, l.name AS jurisdiction_name, l.type AS jurisdiction_type
    FROM sessions s JOIN users u ON u.id = s.user_id
    LEFT JOIN locations l ON l.id = u.jurisdiction_id
    WHERE s.id_hash = ?`);
  const touch = db.prepare('UPDATE sessions SET last_seen = ? WHERE id_hash = ?');
  const del = db.prepare('DELETE FROM sessions WHERE id_hash = ?');
  const purge = db.prepare('DELETE FROM sessions WHERE expires_at < ? OR last_seen < ?');
  let lastPurge = 0;

  return (req, res, next) => {
    const now = Date.now();
    const idleMs = config.sessionIdleMinutes * 60e3;
    if (now - lastPurge > 10 * 60e3) { purge.run(now, now - idleMs); lastPurge = now; }
    const token = parseCookies(req.headers.cookie)[cookieName()];
    if (!token || token.length > 100) return next();
    const idHash = sha256(token);
    const row = getSession.get(idHash);
    if (!row) return next();
    if (row.expires_at < now || row.last_seen < now - idleMs || !row.is_active) {
      del.run(idHash);
      return next();
    }
    if (now - row.last_seen > 60e3) touch.run(now, idHash);
    req.sessionId = idHash;
    req.csrfToken = row.csrf_token;
    req.user = {
      id: row.id, username: row.username, full_name: row.full_name, role: row.role,
      jurisdiction_id: row.jurisdiction_id, jurisdiction_name: row.jurisdiction_name || 'All India',
      jurisdiction_type: row.jurisdiction_type || null,
      scope_path: row.role === 'super_admin' ? '/' : row.scope_path,
      must_change_password: !!row.must_change_password,
    };
    next();
  };
}

// ---------- CSRF: per-session token in a custom header + same-origin check ----------
function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { host = null; }
    if (host !== req.get('host')) return res.status(403).json({ error: 'Cross-origin request blocked.' });
  }
  if (!req.user) return next(); // unauthenticated endpoints (login) rely on SameSite + origin check
  const sent = String(req.get('x-csrf-token') || '');
  const a = Buffer.from(sent), b = Buffer.from(req.csrfToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: 'Security token missing or invalid. Please reload the page.' });
  }
  next();
}

// ---------- Authorization ----------
const ROLE_RANK = { viewer: 1, officer: 2, admin: 3, super_admin: 4 };
const ROLE_LABELS = {
  super_admin: 'Super Admin (All India)',
  admin: 'Administrator',
  officer: 'Field Officer / Veterinarian',
  viewer: 'Viewer (read only)',
};

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  // Until a temporary password is changed, only the account endpoints are reachable.
  if (req.user.must_change_password && !req.path.startsWith('/auth/')) {
    return res.status(403).json({ error: 'You must change your password before continuing.', code: 'MUST_CHANGE_PASSWORD' });
  }
  next();
}

function requireRole(minRole) {
  return (req, res, next) => {
    if (!req.user || ROLE_RANK[req.user.role] < ROLE_RANK[minRole]) {
      return res.status(403).json({ error: 'You do not have permission to do this.' });
    }
    next();
  };
}

function audit(db, req, action, entity, entityId, details, scopePath) {
  db.prepare(`INSERT INTO audit_log (user_id, username, scope_path, action, entity, entity_id, ip, details)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(req.user?.id ?? null, req.user?.username ?? details?.username ?? null, scopePath ?? null, action,
      entity ?? null, entityId ?? null, req.ip ?? null, details ? JSON.stringify(details).slice(0, 8000) : null);
}

module.exports = {
  hashPassword, verifyPassword, getDummyHash, passwordProblems, generateTempPassword,
  createSession, destroySession, sessionMiddleware, csrfProtection, parseCookies,
  requireAuth, requireRole, audit, ROLE_RANK, ROLE_LABELS, sha256,
};
