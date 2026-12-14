'use strict';
const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const config = require('../config');
const sec = require('../security');
const { refreshDogStatus } = require('../db');
const { subtreeRange, isWithin, TYPES } = require('../locations');
const { locationInScope, resolveScope, breadcrumb, fullLabel } = require('../scope');
const { parse, z, HttpError, reqText, optText, optNum, optDate, pastDate, bool, id, today, addDays, addMonths, csvCell } = require('../util');

const SEX = ['male', 'female', 'unknown'];
const AGE = ['puppy', 'juvenile', 'adult', 'senior', 'unknown'];
const STATUS = ['active', 'deceased', 'relocated', 'adopted', 'missing'];
const VACCINES = ['anti_rabies', 'dhppil', 'combined', 'other'];

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const newDogCode = () => 'SD-' + Array.from(crypto.randomBytes(8), (b) => CODE_ALPHABET[b % 32]).join('');

const DogSchema = z.object({
  location_id: id(),
  tag_number: optText(40),
  microchip: optText(30),
  name: optText(60),
  sex: z.enum(SEX),
  age_group: z.enum(AGE).default('unknown'),
  color: optText(60),
  marks: optText(300),
  locality: optText(200),
  latitude: optNum(z.number().min(6).max(38)),
  longitude: optNum(z.number().min(68).max(98)),
  status: z.enum(STATUS).default('active'),
  notes: optText(1000),
});

const SterSchema = z.object({
  surgery_date: pastDate(),
  facility: reqText(150),
  agency: optText(150),
  vet_name: reqText(100),
  vet_reg_no: optText(50),
  ear_notched: bool().default(true),
  arv_given_at_surgery: bool().default(false),
  release_date: optDate(),
  released_same_area: bool().default(true),
  outcome: z.enum(['success', 'complication', 'died']).default('success'),
  complications: optText(500),
  notes: optText(1000),
}).refine((d) => !d.release_date || d.release_date >= d.surgery_date, { message: 'release date cannot be before surgery', path: ['release_date'] })
  .refine((d) => !d.release_date || d.release_date <= today(), { message: 'cannot be in the future', path: ['release_date'] });

const VaccSchema = z.object({
  vaccinated_on: pastDate(),
  vaccine: z.enum(VACCINES),
  product_name: optText(100),
  manufacturer: optText(100),
  batch_no: optText(50),
  dose_number: z.coerce.number().int().min(1).max(50).default(1),
  next_due_on: optDate(),
  administered_by: reqText(100),
  notes: optText(1000),
}).refine((d) => !d.next_due_on || d.next_due_on > d.vaccinated_on, { message: 'must be after the vaccination date', path: ['next_due_on'] });

// Image uploads: kept in memory, size-capped, type checked by magic bytes (not by the client's claim).
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxPhotoBytes, files: 1, fields: 5 } });
function imageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function vaccinationState(d, t = today()) {
  if (!d.arv_next_due && !d.arv_last_date) return 'never';
  if (d.arv_next_due && d.arv_next_due >= t) return 'current';
  return 'overdue';
}

module.exports = function dogRoutes(db) {
  const r = express.Router();
  fs.mkdirSync(config.uploadDir, { recursive: true });

  function dogInScope(user, dogId) {
    const dog = db.prepare('SELECT * FROM dogs WHERE id = ?').get(dogId);
    if (!dog || !isWithin(dog.location_path, user.scope_path)) throw new HttpError(404, 'Dog record not found.');
    return dog;
  }

  // Shared filter builder for list + export.
  function buildFilter(req) {
    const q = req.query;
    const { path: scopePath } = resolveScope(db, req.user, q.location_id ? parse(id(), q.location_id) : null);
    const [lo, hi] = subtreeRange(scopePath);
    const where = ['d.location_path >= ?', 'd.location_path < ?'];
    const args = [lo, hi];
    const t = today();
    if (q.status && STATUS.includes(q.status)) { where.push('d.status = ?'); args.push(q.status); }
    if (q.sex && SEX.includes(q.sex)) { where.push('d.sex = ?'); args.push(q.sex); }
    if (q.sterilized === 'yes') where.push('d.sterilized_on IS NOT NULL');
    if (q.sterilized === 'no') where.push('d.sterilized_on IS NULL');
    if (q.vaccination === 'current') { where.push('d.arv_next_due >= ?'); args.push(t); }
    if (q.vaccination === 'overdue') { where.push('d.arv_last_date IS NOT NULL AND (d.arv_next_due IS NULL OR d.arv_next_due < ?)'); args.push(t); }
    if (q.vaccination === 'never') where.push('d.arv_last_date IS NULL');
    if (q.vaccination === 'due_soon') { where.push('d.arv_next_due >= ? AND d.arv_next_due <= ?'); args.push(t, addDays(t, 30)); }
    const text = String(q.q || '').trim().slice(0, 60);
    if (text) {
      const like = '%' + text.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
      where.push("(d.dog_code LIKE ? ESCAPE '\\' OR d.tag_number LIKE ? ESCAPE '\\' OR d.microchip = ? OR d.name LIKE ? ESCAPE '\\' OR d.locality LIKE ? ESCAPE '\\' OR d.color LIKE ? ESCAPE '\\')");
      args.push(like, like, text, like, like, like);
    }
    return { where: where.join(' AND '), args };
  }

  r.get('/', (req, res) => {
    const { where, args } = buildFilter(req);
    const pageSize = Math.min(Math.max(parseInt(req.query.page_size, 10) || 25, 5), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const total = db.prepare(`SELECT COUNT(*) n FROM dogs d WHERE ${where}`).get(...args).n;
    const rows = db.prepare(`
      SELECT d.id, d.dog_code, d.tag_number, d.name, d.sex, d.age_group, d.color, d.locality, d.status,
             d.sterilized_on, d.arv_last_date, d.arv_next_due, d.photo IS NOT NULL AS has_photo, d.updated_at,
             l.name AS location_name, l.type AS location_type
      FROM dogs d JOIN locations l ON l.id = d.location_id
      WHERE ${where} ORDER BY d.updated_at DESC, d.id DESC LIMIT ? OFFSET ?`).all(...args, pageSize, (page - 1) * pageSize);
    const t = today();
    res.json({
      total, page, page_size: pageSize,
      dogs: rows.map((d) => ({ ...d, has_photo: !!d.has_photo, location_type_label: TYPES[d.location_type]?.short, vaccination_state: vaccinationState(d, t) })),
    });
  });

  r.get('/export.csv', (req, res) => {
    const { where, args } = buildFilter(req);
    const rows = db.prepare(`
      SELECT d.*, s.surgery_date, s.procedure, s.facility, s.vet_name, s.outcome
      FROM dogs d LEFT JOIN sterilizations s ON s.dog_id = d.id
      WHERE ${where} ORDER BY d.location_path, d.dog_code LIMIT 200000`).all(...args);
    const cols = ['dog_code', 'tag_number', 'microchip', 'name', 'sex', 'age_group', 'color', 'status', 'location', 'locality', 'latitude', 'longitude',
      'sterilized_on', 'procedure', 'facility', 'vet_name', 'surgery_outcome', 'arv_last_date', 'arv_next_due', 'vaccination_state', 'created_at'];
    const labelCache = new Map();
    const label = (p) => labelCache.get(p) ?? (labelCache.set(p, fullLabel(db, p)), labelCache.get(p));
    const t = today();
    const lines = [cols.join(',')];
    for (const d of rows) {
      lines.push([d.dog_code, d.tag_number, d.microchip, d.name, d.sex, d.age_group, d.color, d.status, label(d.location_path), d.locality,
        d.latitude, d.longitude, d.sterilized_on, d.procedure, d.facility, d.vet_name, d.outcome, d.arv_last_date, d.arv_next_due,
        vaccinationState(d, t), d.created_at].map(csvCell).join(','));
    }
    sec.audit(db, req, 'export', 'dog', null, { rows: rows.length, filter: req.query });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="dogs-${t}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  });

  r.post('/', sec.requireRole('officer'), (req, res) => {
    const data = parse(DogSchema, req.body);
    const loc = locationInScope(db, req.user, data.location_id);
    let dogId, code;
    try {
      db.transaction(() => {
        for (let i = 0; i < 5 && !dogId; i++) {
          code = newDogCode();
          if (db.prepare('SELECT 1 FROM dogs WHERE dog_code = ?').get(code)) continue;
          dogId = Number(db.prepare(`
            INSERT INTO dogs (dog_code, tag_number, microchip, name, sex, age_group, color, marks, location_id, location_path,
                              locality, latitude, longitude, status, notes, created_by, updated_by)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, data.tag_number, data.microchip, data.name, data.sex, data.age_group,
            data.color, data.marks, loc.id, loc.path, data.locality, data.latitude, data.longitude, data.status, data.notes, req.user.id, req.user.id).lastInsertRowid);
        }
      })();
    } catch (e) {
      if (String(e.message).includes('microchip')) throw new HttpError(409, 'A dog with this microchip number is already registered.');
      throw e;
    }
    sec.audit(db, req, 'create', 'dog', dogId, { dog_code: code, location_id: loc.id }, loc.path);
    res.status(201).json({ id: dogId, dog_code: code });
  });

  r.get('/:id', (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    const loc = db.prepare('SELECT * FROM locations WHERE id = ?').get(dog.location_id);
    const ster = db.prepare('SELECT * FROM sterilizations WHERE dog_id = ?').get(dog.id) || null;
    const vaccs = db.prepare('SELECT * FROM vaccinations WHERE dog_id = ? ORDER BY vaccinated_on DESC, id DESC').all(dog.id);
    const people = db.prepare('SELECT id, full_name FROM users WHERE id IN (?, ?)').all(dog.created_by, dog.updated_by);
    const name = (uid) => people.find((p) => p.id === uid)?.full_name || null;
    const { photo, ...rest } = dog;
    res.json({
      dog: { ...rest, has_photo: !!photo, vaccination_state: vaccinationState(dog), created_by_name: name(dog.created_by), updated_by_name: name(dog.updated_by) },
      location: { id: loc.id, name: loc.name, type: loc.type, label: fullLabel(db, loc.path) },
      breadcrumb: breadcrumb(db, req.user, loc),
      sterilization: ster,
      vaccinations: vaccs,
    });
  });

  r.patch('/:id', sec.requireRole('officer'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    const merged = { ...dog, ...req.body };
    const data = parse(DogSchema, merged);
    const loc = locationInScope(db, req.user, data.location_id);
    try {
      db.prepare(`UPDATE dogs SET tag_number=?, microchip=?, name=?, sex=?, age_group=?, color=?, marks=?, location_id=?, location_path=?,
                  locality=?, latitude=?, longitude=?, status=?, notes=?, updated_by=?, updated_at=datetime('now') WHERE id=?`)
        .run(data.tag_number, data.microchip, data.name, data.sex, data.age_group, data.color, data.marks, loc.id, loc.path,
          data.locality, data.latitude, data.longitude, data.status, data.notes, req.user.id, dog.id);
    } catch (e) {
      if (String(e.message).includes('microchip')) throw new HttpError(409, 'A dog with this microchip number is already registered.');
      throw e;
    }
    const changed = {};
    for (const k of Object.keys(data)) if (String(data[k] ?? '') !== String(dog[k] ?? '')) changed[k] = { from: dog[k], to: data[k] };
    sec.audit(db, req, 'update', 'dog', dog.id, { dog_code: dog.dog_code, changed }, loc.path);
    res.json({ ok: true });
  });

  r.delete('/:id', sec.requireRole('admin'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    db.prepare('DELETE FROM dogs WHERE id = ?').run(dog.id);
    if (dog.photo) fs.rm(path.join(config.uploadDir, dog.photo), { force: true }, () => {});
    sec.audit(db, req, 'delete', 'dog', dog.id, { dog: { ...dog, photo: undefined } }, dog.location_path);
    res.json({ ok: true });
  });

  // ----- Photo -----
  r.post('/:id/photo', sec.requireRole('officer'), upload.single('photo'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    if (!req.file) throw new HttpError(400, 'Choose a photo to upload.');
    const ext = imageType(req.file.buffer);
    if (!ext) throw new HttpError(400, 'Photo must be a JPEG, PNG or WebP image.');
    const file = `${dog.id}-${crypto.randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(config.uploadDir, file), req.file.buffer, { mode: 0o640 });
    db.prepare("UPDATE dogs SET photo = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(file, req.user.id, dog.id);
    if (dog.photo) fs.rm(path.join(config.uploadDir, dog.photo), { force: true }, () => {});
    sec.audit(db, req, 'photo_upload', 'dog', dog.id, { dog_code: dog.dog_code }, dog.location_path);
    res.json({ ok: true });
  });

  r.get('/:id/photo', (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    if (!dog.photo || !/^[0-9]+-[0-9a-f]{24}\.(jpg|png|webp)$/.test(dog.photo)) throw new HttpError(404, 'No photo.');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.sendFile(path.join(config.uploadDir, dog.photo));
  });

  // ----- Sterilization (one per dog) -----
  function saveSterilization(req, dog, data, existing) {
    const procedure = dog.sex === 'female' ? 'spay' : 'castration';
    if (dog.sex === 'unknown') throw new HttpError(400, "Set the dog's sex before recording sterilization.");
    db.transaction(() => {
      if (existing) {
        db.prepare(`UPDATE sterilizations SET surgery_date=?, procedure=?, facility=?, agency=?, vet_name=?, vet_reg_no=?, ear_notched=?,
                    arv_given_at_surgery=?, release_date=?, released_same_area=?, outcome=?, complications=?, notes=? WHERE id=?`)
          .run(data.surgery_date, procedure, data.facility, data.agency, data.vet_name, data.vet_reg_no, +data.ear_notched, +data.arv_given_at_surgery,
            data.release_date, +data.released_same_area, data.outcome, data.complications, data.notes, existing.id);
      } else {
        db.prepare(`INSERT INTO sterilizations (dog_id, surgery_date, procedure, facility, agency, vet_name, vet_reg_no, ear_notched,
                    arv_given_at_surgery, release_date, released_same_area, outcome, complications, notes, created_by)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(dog.id, data.surgery_date, procedure, data.facility, data.agency, data.vet_name, data.vet_reg_no, +data.ear_notched,
            +data.arv_given_at_surgery, data.release_date, +data.released_same_area, data.outcome, data.complications, data.notes, req.user.id);
      }
      // ABC practice: dogs are usually given anti-rabies vaccine during the surgery; record it as a vaccination too.
      const arvSameDay = db.prepare("SELECT 1 FROM vaccinations WHERE dog_id = ? AND vaccinated_on = ? AND vaccine IN ('anti_rabies','combined')").get(dog.id, data.surgery_date);
      if (!existing && data.arv_given_at_surgery && !arvSameDay) {
        db.prepare(`INSERT INTO vaccinations (dog_id, vaccinated_on, vaccine, dose_number, next_due_on, administered_by, notes, created_by)
                    VALUES (?,?,?,?,?,?,?,?)`).run(dog.id, data.surgery_date, 'anti_rabies', 1, addMonths(data.surgery_date, 12), data.vet_name,
          'Given during ABC surgery', req.user.id);
      }
      if (data.outcome === 'died') db.prepare("UPDATE dogs SET status = 'deceased' WHERE id = ?").run(dog.id);
      db.prepare("UPDATE dogs SET updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(req.user.id, dog.id);
      refreshDogStatus(db, dog.id);
    })();
  }

  r.post('/:id/sterilization', sec.requireRole('officer'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    const existing = db.prepare('SELECT * FROM sterilizations WHERE dog_id = ?').get(dog.id);
    if (existing) throw new HttpError(409, 'This dog already has a sterilization record. Edit that record instead.');
    const data = parse(SterSchema, req.body);
    saveSterilization(req, dog, data, null);
    sec.audit(db, req, 'create', 'sterilization', dog.id, { dog_code: dog.dog_code, ...data }, dog.location_path);
    res.status(201).json({ ok: true });
  });

  r.put('/:id/sterilization', sec.requireRole('officer'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    const existing = db.prepare('SELECT * FROM sterilizations WHERE dog_id = ?').get(dog.id);
    if (!existing) throw new HttpError(404, 'No sterilization record to edit.');
    const data = parse(SterSchema, req.body);
    saveSterilization(req, dog, data, existing);
    sec.audit(db, req, 'update', 'sterilization', dog.id, { dog_code: dog.dog_code, before: existing, after: data }, dog.location_path);
    res.json({ ok: true });
  });

  r.delete('/:id/sterilization', sec.requireRole('admin'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    const existing = db.prepare('SELECT * FROM sterilizations WHERE dog_id = ?').get(dog.id);
    if (!existing) throw new HttpError(404, 'No sterilization record.');
    db.transaction(() => { db.prepare('DELETE FROM sterilizations WHERE id = ?').run(existing.id); refreshDogStatus(db, dog.id); })();
    sec.audit(db, req, 'delete', 'sterilization', dog.id, { dog_code: dog.dog_code, record: existing }, dog.location_path);
    res.json({ ok: true });
  });

  // ----- Vaccinations -----
  r.post('/:id/vaccinations', sec.requireRole('officer'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    const data = parse(VaccSchema, req.body);
    // Default booster interval for anti-rabies: 12 months.
    if (!data.next_due_on && (data.vaccine === 'anti_rabies' || data.vaccine === 'combined')) data.next_due_on = addMonths(data.vaccinated_on, 12);
    const dup = db.prepare('SELECT 1 FROM vaccinations WHERE dog_id = ? AND vaccinated_on = ? AND vaccine = ?').get(dog.id, data.vaccinated_on, data.vaccine);
    if (dup) throw new HttpError(409, 'This vaccination is already recorded for that date.');
    let vid;
    db.transaction(() => {
      vid = Number(db.prepare(`INSERT INTO vaccinations (dog_id, vaccinated_on, vaccine, product_name, manufacturer, batch_no, dose_number, next_due_on, administered_by, notes, created_by)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(dog.id, data.vaccinated_on, data.vaccine, data.product_name, data.manufacturer, data.batch_no,
        data.dose_number, data.next_due_on, data.administered_by, data.notes, req.user.id).lastInsertRowid);
      db.prepare("UPDATE dogs SET updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(req.user.id, dog.id);
      refreshDogStatus(db, dog.id);
    })();
    sec.audit(db, req, 'create', 'vaccination', vid, { dog_code: dog.dog_code, ...data }, dog.location_path);
    res.status(201).json({ id: vid });
  });

  r.delete('/:id/vaccinations/:vid', sec.requireRole('admin'), (req, res) => {
    const dog = dogInScope(req.user, parse(id(), req.params.id));
    const v = db.prepare('SELECT * FROM vaccinations WHERE id = ? AND dog_id = ?').get(parse(id(), req.params.vid), dog.id);
    if (!v) throw new HttpError(404, 'Vaccination record not found.');
    db.transaction(() => { db.prepare('DELETE FROM vaccinations WHERE id = ?').run(v.id); refreshDogStatus(db, dog.id); })();
    sec.audit(db, req, 'delete', 'vaccination', v.id, { dog_code: dog.dog_code, record: v }, dog.location_path);
    res.json({ ok: true });
  });

  return r;
};
module.exports.vaccinationState = vaccinationState;
