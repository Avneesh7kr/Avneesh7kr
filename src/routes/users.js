'use strict';
const express = require('express');
const sec = require('../security');
const { subtreeRange, isWithin, TYPES } = require('../locations');
const { locationInScope, fullLabel } = require('../scope');
const { parse, z, HttpError, reqText, optText, optNum, id } = require('../util');

const ROLES = ['super_admin', 'admin', 'officer', 'viewer'];

module.exports = function userRoutes(db) {
  const r = express.Router();
  r.use(sec.requireRole('admin'));

  // Admins manage users whose jurisdiction lies inside their own, and never with a role above their own.
  function userInScope(actor, userId) {
    const u = db.prepare('SELECT u.*, l.path AS scope_path FROM users u LEFT JOIN locations l ON l.id = u.jurisdiction_id WHERE u.id = ?').get(userId);
    if (!u) throw new HttpError(404, 'User not found.');
    if (actor.role !== 'super_admin' && (u.role === 'super_admin' || !isWithin(u.scope_path, actor.scope_path))) throw new HttpError(404, 'User not found.');
    return u;
  }
  function checkAssignable(actor, role, jurisdictionId) {
    if (sec.ROLE_RANK[role] > sec.ROLE_RANK[actor.role]) throw new HttpError(403, 'You cannot grant a role higher than your own.');
    if (role === 'super_admin') return null;
    if (!jurisdictionId) throw new HttpError(400, 'jurisdiction_id: choose the area this user is responsible for.');
    const loc = locationInScope(db, actor, jurisdictionId);
    return loc;
  }

  r.get('/', (req, res) => {
    const [lo, hi] = subtreeRange(req.user.scope_path);
    const rows = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.email, u.phone, u.organisation, u.role, u.jurisdiction_id, u.is_active,
             u.last_login_at, u.created_at, u.locked_until, l.path, l.name AS jurisdiction_name, l.type AS jurisdiction_type
      FROM users u LEFT JOIN locations l ON l.id = u.jurisdiction_id
      WHERE ${req.user.role === 'super_admin' ? '1=1' : "u.role != 'super_admin' AND l.path >= ? AND l.path < ?"}
      ORDER BY u.is_active DESC, u.full_name COLLATE NOCASE`).all(...(req.user.role === 'super_admin' ? [] : [lo, hi]));
    res.json({
      users: rows.map(({ path, locked_until, ...u }) => ({
        ...u, is_active: !!u.is_active, locked: !!(locked_until && locked_until > Date.now()),
        role_label: sec.ROLE_LABELS[u.role], jurisdiction_label: path ? fullLabel(db, path) : 'All India',
        jurisdiction_type_label: TYPES[u.jurisdiction_type]?.short || null,
      })),
      roles: ROLES.filter((x) => sec.ROLE_RANK[x] <= sec.ROLE_RANK[req.user.role]).map((k) => ({ key: k, label: sec.ROLE_LABELS[k] })),
    });
  });

  const CreateSchema = z.object({
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'use 3-40 letters, digits, dot, dash or underscore'),
    full_name: reqText(100),
    email: optText(120).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'is not a valid email'),
    phone: optText(20).refine((v) => !v || /^[+0-9 ()-]{7,20}$/.test(v), 'is not a valid phone number'),
    organisation: optText(150),
    role: z.enum(ROLES),
    jurisdiction_id: optNum(z.number().int().positive()),
  });

  r.post('/', async (req, res) => {
    const data = parse(CreateSchema, req.body);
    const loc = checkAssignable(req.user, data.role, data.jurisdiction_id);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(data.username)) throw new HttpError(409, 'That username is already taken.');
    const temp = sec.generateTempPassword();
    const hash = await sec.hashPassword(temp);
    const info = db.prepare(`INSERT INTO users (username, full_name, email, phone, organisation, role, jurisdiction_id, password_hash, must_change_password, created_by)
                             VALUES (?,?,?,?,?,?,?,?,1,?)`)
      .run(data.username, data.full_name, data.email, data.phone, data.organisation, data.role, loc?.id ?? null, hash, req.user.id);
    sec.audit(db, req, 'create', 'user', Number(info.lastInsertRowid), { username: data.username, role: data.role, jurisdiction_id: loc?.id ?? null }, loc?.path ?? '/');
    res.status(201).json({ id: Number(info.lastInsertRowid), temporary_password: temp });
  });

  const UpdateSchema = z.object({
    full_name: reqText(100).optional(),
    email: optText(120).optional(),
    phone: optText(20).optional(),
    organisation: optText(150).optional(),
    role: z.enum(ROLES).optional(),
    jurisdiction_id: optNum(z.number().int().positive()).optional(),
    is_active: z.boolean().optional(),
  });

  r.patch('/:id', (req, res) => {
    const target = userInScope(req.user, parse(id(), req.params.id));
    const data = parse(UpdateSchema, req.body);
    if (target.id === req.user.id && (data.role || data.is_active === false || data.jurisdiction_id !== undefined)) {
      throw new HttpError(403, 'You cannot change your own role, area or active status.');
    }
    if (sec.ROLE_RANK[target.role] > sec.ROLE_RANK[req.user.role]) throw new HttpError(403, 'You cannot edit this user.');
    const role = data.role ?? target.role;
    const jur = data.jurisdiction_id !== undefined ? data.jurisdiction_id : target.jurisdiction_id;
    const loc = checkAssignable(req.user, role, jur);
    const next = {
      full_name: data.full_name ?? target.full_name, email: data.email !== undefined ? data.email : target.email,
      phone: data.phone !== undefined ? data.phone : target.phone, organisation: data.organisation !== undefined ? data.organisation : target.organisation,
      role, jurisdiction_id: loc?.id ?? null, is_active: data.is_active !== undefined ? +data.is_active : target.is_active,
    };
    db.transaction(() => {
      db.prepare('UPDATE users SET full_name=?, email=?, phone=?, organisation=?, role=?, jurisdiction_id=?, is_active=? WHERE id=?')
        .run(next.full_name, next.email, next.phone, next.organisation, next.role, next.jurisdiction_id, next.is_active, target.id);
      // Any change to access rights ends that user's sessions so it takes effect immediately.
      if (role !== target.role || next.jurisdiction_id !== target.jurisdiction_id || !next.is_active) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
      }
    })();
    sec.audit(db, req, 'update', 'user', target.id, { username: target.username,
      before: { role: target.role, jurisdiction_id: target.jurisdiction_id, is_active: !!target.is_active }, after: { ...next, is_active: !!next.is_active } }, loc?.path ?? '/');
    res.json({ ok: true });
  });

  r.post('/:id/reset-password', async (req, res) => {
    const target = userInScope(req.user, parse(id(), req.params.id));
    if (target.id === req.user.id) throw new HttpError(400, 'Use "Change password" for your own account.');
    if (sec.ROLE_RANK[target.role] > sec.ROLE_RANK[req.user.role]) throw new HttpError(403, 'You cannot reset this password.');
    const temp = sec.generateTempPassword();
    const hash = await sec.hashPassword(temp);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(hash, target.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
    })();
    sec.audit(db, req, 'password_reset', 'user', target.id, { username: target.username }, target.scope_path ?? '/');
    res.json({ temporary_password: temp });
  });

  return r;
};
