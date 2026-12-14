'use strict';
const express = require('express');
const sec = require('../security');
const config = require('../config');
const { TYPES, TYPE_KEYS, canContain, subtreeRange, isWithin } = require('../locations');
const { locationInScope, breadcrumb, fullLabel } = require('../scope');
const { parse, z, HttpError, reqText, optText, optNum, id } = require('../util');

function insertLocation(db, { parent, type, name, code, est_dog_population }) {
  const info = db.prepare(`INSERT INTO locations (parent_id, type, name, code, path, depth, est_dog_population)
                           VALUES (?,?,?,?,?,?,?)`)
    .run(parent?.id ?? null, type, name, code ?? null, 'tmp:' + Math.random(), parent ? parent.depth + 1 : 0, est_dog_population ?? null);
  const path = (parent ? parent.path : '/') + info.lastInsertRowid + '/';
  db.prepare('UPDATE locations SET path = ? WHERE id = ?').run(path, info.lastInsertRowid);
  return { id: Number(info.lastInsertRowid), path, depth: parent ? parent.depth + 1 : 0, type, name };
}

function friendlyConstraint(e) {
  if (String(e.message).includes('UNIQUE') && String(e.message).includes('code')) return new HttpError(409, 'Another location already uses this code.');
  if (String(e.message).includes('UNIQUE')) return new HttpError(409, 'A location with this name and type already exists here.');
  return e;
}

module.exports = function locationRoutes(db) {
  const r = express.Router();
  const childStmt = db.prepare(`
    SELECT l.id, l.name, l.type, l.code, l.est_dog_population,
           (SELECT COUNT(*) FROM locations c WHERE c.parent_id = l.id) AS child_count
    FROM locations l WHERE l.parent_id IS ? ORDER BY l.type, l.name COLLATE NOCASE`);

  const describe = (rows) => rows.map((c) => ({ ...c, type_label: TYPES[c.type]?.short || c.type }));

  r.get('/types', (req, res) => {
    res.json({ types: TYPE_KEYS.map((k) => ({ key: k, ...TYPES[k] })) });
  });

  // Top of the tree for this user: states for super admins, their own jurisdiction otherwise.
  r.get('/roots', (req, res) => {
    if (req.user.role === 'super_admin') return res.json({ locations: describe(childStmt.all(null)) });
    const loc = db.prepare('SELECT id, name, type, code, est_dog_population, (SELECT COUNT(*) FROM locations c WHERE c.parent_id = locations.id) child_count FROM locations WHERE id = ?').get(req.user.jurisdiction_id);
    res.json({ locations: describe([loc]) });
  });

  r.get('/search', (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 2) return res.json({ locations: [] });
    const [lo, hi] = subtreeRange(req.user.scope_path);
    const like = '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
    const rows = db.prepare(`SELECT id, name, type, path FROM locations
                             WHERE path >= ? AND path < ? AND (name LIKE ? ESCAPE '\\' OR code = ?)
                             ORDER BY depth, name LIMIT 25`).all(lo, hi, like, q);
    res.json({ locations: rows.map((l) => ({ id: l.id, name: l.name, type: l.type, type_label: TYPES[l.type]?.short, label: fullLabel(db, l.path) })) });
  });

  r.get('/:id', (req, res) => {
    const loc = locationInScope(db, req.user, parse(id(), req.params.id));
    res.json({
      location: { id: loc.id, name: loc.name, type: loc.type, type_label: TYPES[loc.type]?.label, code: loc.code,
        est_dog_population: loc.est_dog_population, parent_id: loc.parent_id, allowed_child_types: TYPES[loc.type].children,
        is_jurisdiction_root: loc.path === req.user.scope_path },
      breadcrumb: breadcrumb(db, req.user, loc),
      children: describe(childStmt.all(loc.id)),
    });
  });

  r.get('/:id/children', (req, res) => {
    const loc = locationInScope(db, req.user, parse(id(), req.params.id));
    res.json({ locations: describe(childStmt.all(loc.id)) });
  });

  const CreateSchema = z.object({
    parent_id: optNum(z.number().int().positive()),
    type: z.enum(TYPE_KEYS),
    name: reqText(120),
    code: optText(40),
    est_dog_population: optNum(z.number().int().min(0).max(50_000_000)),
  });

  r.post('/', sec.requireRole('admin'), (req, res) => {
    const data = parse(CreateSchema, req.body);
    let parent = null;
    if (data.parent_id) parent = locationInScope(db, req.user, data.parent_id);
    else if (req.user.role !== 'super_admin') throw new HttpError(403, 'Only a super admin can add a State / UT.');
    if (!canContain(parent?.type, data.type)) {
      throw new HttpError(400, parent ? `A ${TYPES[parent.type].short} cannot contain a ${TYPES[data.type].short}.` : 'Top-level locations must be States / UTs.');
    }
    let created;
    try { created = db.transaction(() => insertLocation(db, { parent, ...data }))(); } catch (e) { throw friendlyConstraint(e); }
    sec.audit(db, req, 'create', 'location', created.id, { name: data.name, type: data.type, parent_id: parent?.id ?? null }, created.path);
    res.status(201).json({ location: created });
  });

  const UpdateSchema = z.object({
    name: reqText(120).optional(),
    code: optText(40).optional(),
    est_dog_population: optNum(z.number().int().min(0).max(50_000_000)).optional(),
  });

  r.patch('/:id', sec.requireRole('admin'), (req, res) => {
    const loc = locationInScope(db, req.user, parse(id(), req.params.id));
    if (req.user.role !== 'super_admin' && loc.path === req.user.scope_path && req.body?.name !== undefined && req.body.name !== loc.name) {
      throw new HttpError(403, 'You cannot rename your own jurisdiction.');
    }
    const data = parse(UpdateSchema, req.body);
    const next = { name: data.name ?? loc.name, code: data.code !== undefined ? data.code : loc.code,
      est: data.est_dog_population !== undefined ? data.est_dog_population : loc.est_dog_population };
    try {
      db.prepare('UPDATE locations SET name = ?, code = ?, est_dog_population = ? WHERE id = ?').run(next.name, next.code, next.est, loc.id);
    } catch (e) { throw friendlyConstraint(e); }
    sec.audit(db, req, 'update', 'location', loc.id, { before: { name: loc.name, code: loc.code, est_dog_population: loc.est_dog_population }, after: next }, loc.path);
    res.json({ ok: true });
  });

  r.delete('/:id', sec.requireRole('admin'), (req, res) => {
    const loc = locationInScope(db, req.user, parse(id(), req.params.id));
    if (loc.path === req.user.scope_path) throw new HttpError(403, 'You cannot delete your own jurisdiction.');
    const kids = db.prepare('SELECT COUNT(*) n FROM locations WHERE parent_id = ?').get(loc.id).n;
    const dogs = db.prepare('SELECT COUNT(*) n FROM dogs WHERE location_id = ?').get(loc.id).n;
    const users = db.prepare('SELECT COUNT(*) n FROM users WHERE jurisdiction_id = ?').get(loc.id).n;
    if (kids || dogs || users) throw new HttpError(409, `Cannot delete: it still has ${kids} sub-location(s), ${dogs} dog record(s) and ${users} user(s).`);
    db.prepare('DELETE FROM locations WHERE id = ?').run(loc.id);
    sec.audit(db, req, 'delete', 'location', loc.id, { name: loc.name, type: loc.type }, loc.path);
    res.json({ ok: true });
  });

  // Bulk import. CSV columns: code,name,type,parent_code[,est_dog_population]
  // Parents may appear anywhere in the file, or already exist in the database.
  // Rows without parent_code are attached to ?parent_id= (or are States, for super admins).
  r.post('/import', sec.requireRole('admin'), express.text({ type: 'text/csv', limit: config.maxImportBytes }), (req, res) => {
    if (typeof req.body !== 'string' || !req.body.trim()) throw new HttpError(400, 'Send the CSV file as text/csv.');
    const defaultParent = req.query.parent_id ? locationInScope(db, req.user, parse(id(), req.query.parent_id)) : null;
    const rows = parseCsv(req.body);
    const header = rows.shift().map((h) => h.trim().toLowerCase());
    const col = (n) => header.indexOf(n);
    if (col('name') < 0 || col('type') < 0) throw new HttpError(400, 'CSV must have at least the columns: name, type (and ideally code, parent_code).');
    if (rows.length > 200_000) throw new HttpError(400, 'Import at most 200,000 rows per file.');

    const typeAlias = (t) => {
      const k = String(t || '').trim().toUpperCase().replace(/[\s/-]+/g, '_');
      const aliases = { MUNICIPAL_CORPORATION: 'NAGAR_NIGAM', MUNICIPAL_COUNCIL: 'NAGAR_PALIKA', NAGAR_PALIKA_PARISHAD: 'NAGAR_PALIKA',
        TALUKA: 'TEHSIL', MANDAL: 'TEHSIL', SUB_DISTRICT: 'TEHSIL', SUBDISTRICT: 'TEHSIL', GP: 'GRAM_PANCHAYAT', UT: 'STATE',
        MOHALLA: 'LOCALITY', COLONY: 'LOCALITY', TOWN: 'CITY' };
      return aliases[k] || k;
    };
    const pending = rows.filter((r) => r.some((c) => c.trim())).map((r, i) => ({
      line: i + 2, code: (r[col('code')] || '').trim() || null, name: (r[col('name')] || '').trim(),
      type: typeAlias(r[col('type')]), parent_code: col('parent_code') >= 0 ? (r[col('parent_code')] || '').trim() || null : null,
      est: col('est_dog_population') >= 0 && r[col('est_dog_population')] ? Number(r[col('est_dog_population')]) : null,
    }));

    const errors = [];
    let created = 0, skipped = 0;
    const byCode = db.prepare('SELECT * FROM locations WHERE code = ?');
    const sibling = db.prepare('SELECT id FROM locations WHERE IFNULL(parent_id,0) = IFNULL(?,0) AND type = ? AND name = ? COLLATE NOCASE');
    db.transaction(() => {
      let queue = pending;
      for (let pass = 0; pass < 20 && queue.length; pass++) {
        const deferred = [];
        for (const row of queue) {
          if (!row.name || row.name.length > 120 || !TYPES[row.type]) { errors.push(`Line ${row.line}: invalid name or type "${row.type}".`); continue; }
          if (row.est !== null && !(Number.isInteger(row.est) && row.est >= 0)) { errors.push(`Line ${row.line}: est_dog_population must be a whole number.`); continue; }
          let parent = defaultParent;
          if (row.parent_code) {
            parent = byCode.get(row.parent_code);
            if (!parent) { deferred.push(row); continue; }
          }
          if (parent && !isWithin(parent.path, req.user.scope_path)) { errors.push(`Line ${row.line}: parent is outside your jurisdiction.`); continue; }
          if (!parent && req.user.role !== 'super_admin') { errors.push(`Line ${row.line}: no parent given.`); continue; }
          if (!canContain(parent?.type, row.type)) { errors.push(`Line ${row.line}: a ${parent ? TYPES[parent.type].short : '(top level)'} cannot contain a ${TYPES[row.type].short}.`); continue; }
          if ((row.code && byCode.get(row.code)) || sibling.get(parent?.id ?? null, row.type, row.name)) { skipped++; continue; }
          insertLocation(db, { parent, type: row.type, name: row.name, code: row.code, est_dog_population: row.est });
          created++;
        }
        if (deferred.length === queue.length) {
          for (const row of deferred) errors.push(`Line ${row.line}: parent code "${row.parent_code}" not found.`);
          break;
        }
        queue = deferred;
      }
    })();
    sec.audit(db, req, 'import', 'location', defaultParent?.id ?? null, { created, skipped, errors: errors.length }, defaultParent?.path ?? req.user.scope_path);
    res.json({ created, skipped, errors: errors.slice(0, 200), error_count: errors.length });
  });

  return r;
};

// Small RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF).
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
module.exports.insertLocation = insertLocation;
module.exports.parseCsv = parseCsv;
