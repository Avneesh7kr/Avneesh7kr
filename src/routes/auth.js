'use strict';
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const config = require('../config');
const sec = require('../security');
const { parse, z, HttpError } = require('../util');

module.exports = function authRoutes(db) {
  const r = express.Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60e3, limit: config.loginRateLimit, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many sign-in attempts from this network. Try again in 15 minutes.' },
  });

  const LoginSchema = z.object({
    username: z.string().trim().min(1).max(64),
    password: z.string().min(1).max(200),
  });

  r.post('/login', loginLimiter, async (req, res) => {
    const { username, password } = parse(LoginSchema, req.body);
    const user = db.prepare('SELECT u.*, l.path AS scope_path FROM users u LEFT JOIN locations l ON l.id = u.jurisdiction_id WHERE u.username = ?').get(username);
    const generic = 'Incorrect username or password.';
    const now = Date.now();

    if (!user) {
      await sec.verifyPassword(password, await sec.getDummyHash());
      sec.audit(db, req, 'login_failed', 'user', null, { username, reason: 'unknown_user' });
      throw new HttpError(401, generic);
    }
    if (user.locked_until && user.locked_until > now) {
      const mins = Math.ceil((user.locked_until - now) / 60e3);
      throw new HttpError(423, `Account temporarily locked after repeated failed attempts. Try again in ${mins} minute(s).`);
    }
    const ok = await sec.verifyPassword(password, user.password_hash);
    if (!ok || !user.is_active) {
      if (!ok) {
        const attempts = user.failed_attempts + 1;
        const lock = attempts >= config.maxFailedLogins ? now + config.lockoutMinutes * 60e3 : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
          .run(lock ? 0 : attempts, lock, user.id);
        sec.audit(db, req, lock ? 'account_locked' : 'login_failed', 'user', user.id, { username: user.username }, user.scope_path || '/');
      }
      throw new HttpError(401, user.is_active ? generic : 'This account has been disabled. Contact your administrator.');
    }
    db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?").run(user.id);
    const csrf = sec.createSession(db, user.id, req, res);
    req.user = { id: user.id, username: user.username };
    sec.audit(db, req, 'login', 'user', user.id, null, user.scope_path || '/');
    res.json({ ok: true, csrfToken: csrf, mustChangePassword: !!user.must_change_password });
  });

  r.post('/logout', (req, res) => {
    if (req.user) sec.audit(db, req, 'logout', 'user', req.user.id);
    sec.destroySession(db, req, res);
    res.json({ ok: true });
  });

  r.get('/me', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Not signed in.' });
    res.json({ user: { ...req.user, role_label: sec.ROLE_LABELS[req.user.role] }, csrfToken: req.csrfToken });
  });

  const ChangeSchema = z.object({ current_password: z.string().min(1).max(200), new_password: z.string().max(200) });
  r.post('/change-password', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Please sign in.');
    const { current_password, new_password } = parse(ChangeSchema, req.body);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!(await sec.verifyPassword(current_password, user.password_hash))) throw new HttpError(400, 'Current password is incorrect.');
    const problem = sec.passwordProblems(new_password, user.username);
    if (problem) throw new HttpError(400, problem);
    if (await sec.verifyPassword(new_password, user.password_hash)) throw new HttpError(400, 'New password must differ from the current one.');
    const hash = await sec.hashPassword(new_password);
    db.transaction(() => {
      db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = datetime('now') WHERE id = ?").run(hash, user.id);
      // Sign out every other session of this user.
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?').run(user.id, req.sessionId);
    })();
    sec.audit(db, req, 'password_changed', 'user', user.id);
    res.json({ ok: true });
  });

  return r;
};
