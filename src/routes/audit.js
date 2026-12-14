'use strict';
const express = require('express');
const sec = require('../security');
const { subtreeRange } = require('../locations');

module.exports = function auditRoutes(db) {
  const r = express.Router();
  r.get('/', sec.requireRole('admin'), (req, res) => {
    const pageSize = 50;
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const where = [];
    const args = [];
    if (req.user.role !== 'super_admin') {
      const [lo, hi] = subtreeRange(req.user.scope_path);
      where.push('scope_path >= ? AND scope_path < ?');
      args.push(lo, hi);
    }
    const action = String(req.query.action || '');
    if (/^[a-z_]{2,30}$/.test(action)) { where.push('action = ?'); args.push(action); }
    const entity = String(req.query.entity || '');
    if (/^[a-z_]{2,30}$/.test(entity)) { where.push('entity = ?'); args.push(entity); }
    const user = String(req.query.user || '').trim();
    if (user) { where.push('username = ?'); args.push(user.slice(0, 64)); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) n FROM audit_log ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT id, at, username, action, entity, entity_id, ip, details FROM audit_log ${w} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...args, pageSize, (page - 1) * pageSize);
    res.json({ total, page, page_size: pageSize, entries: rows.map((e) => ({ ...e, details: e.details ? JSON.parse(e.details) : null })) });
  });
  return r;
};
