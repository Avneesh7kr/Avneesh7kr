'use strict';
const express = require('express');
const { subtreeRange, TYPES } = require('../locations');
const { resolveScope, breadcrumb } = require('../scope');
const { parse, id, today, addDays, addMonths } = require('../util');

const STATS_SQL = `
  COUNT(*) AS dogs,
  SUM(d.sterilized_on IS NOT NULL) AS sterilized,
  SUM(d.sex = 'female') AS females,
  SUM(d.sex = 'female' AND d.sterilized_on IS NOT NULL) AS females_sterilized,
  SUM(d.arv_next_due >= :today) AS vaccinated,
  SUM(d.arv_last_date IS NOT NULL AND (d.arv_next_due IS NULL OR d.arv_next_due < :today)) AS overdue,
  SUM(d.arv_last_date IS NULL) AS never_vaccinated,
  SUM(d.arv_next_due >= :today AND d.arv_next_due <= :soon) AS due_soon`;

function computeStats(db, scopePath) {
  const [lo, hi] = subtreeRange(scopePath);
  const t = today();
  const p = { lo, hi, today: t, soon: addDays(t, 30), prefix: scopePath, plen: scopePath.length };
  const totals = db.prepare(`SELECT ${STATS_SQL} FROM dogs d WHERE d.status = 'active' AND d.location_path >= :lo AND d.location_path < :hi`).get(p);
  for (const k of Object.keys(totals)) totals[k] = totals[k] || 0;

  // Per-child breakdown in one pass: the child id is the path segment right after this node's path.
  const childRows = db.prepare(`
    SELECT CAST(substr(seg, 1, instr(seg, '/') - 1) AS INTEGER) AS child_id, ${STATS_SQL}
    FROM (SELECT d.*, substr(d.location_path, :plen + 1) AS seg FROM dogs d
          WHERE d.status = 'active' AND d.location_path >= :lo AND d.location_path < :hi) d
    GROUP BY child_id`).all(p);
  const byChild = new Map(childRows.map((r) => [r.child_id, r]));

  const parentId = scopePath === '/' ? null : Number(scopePath.split('/').filter(Boolean).pop());
  const children = db.prepare(`SELECT id, name, type, est_dog_population, (SELECT COUNT(*) FROM locations c WHERE c.parent_id = l.id) AS child_count
                               FROM locations l WHERE parent_id IS ? ORDER BY name COLLATE NOCASE`).all(parentId)
    .map((c) => {
      const s = byChild.get(c.id) || {};
      return { id: c.id, name: c.name, type: c.type, type_label: TYPES[c.type]?.short, child_count: c.child_count, est_dog_population: c.est_dog_population,
        dogs: s.dogs || 0, sterilized: s.sterilized || 0, vaccinated: s.vaccinated || 0, overdue: s.overdue || 0, never_vaccinated: s.never_vaccinated || 0 };
    });
  const direct = byChild.get(0); // dogs recorded directly at this node (seg had no '/'), child_id parses as 0
  return { totals, children, direct_at_node: direct ? direct.dogs : 0 };
}

function computeTrend(db, scopePath, months = 12) {
  const [lo, hi] = subtreeRange(scopePath);
  const t = today();
  const start = addMonths(t.slice(0, 7) + '-01', -(months - 1));
  const ster = db.prepare(`SELECT substr(s.surgery_date,1,7) m, COUNT(*) n FROM sterilizations s JOIN dogs d ON d.id = s.dog_id
                           WHERE d.location_path >= ? AND d.location_path < ? AND s.surgery_date >= ? GROUP BY m`).all(lo, hi, start);
  const vacc = db.prepare(`SELECT substr(v.vaccinated_on,1,7) m, COUNT(*) n FROM vaccinations v JOIN dogs d ON d.id = v.dog_id
                           WHERE d.location_path >= ? AND d.location_path < ? AND v.vaccinated_on >= ? AND v.vaccine IN ('anti_rabies','combined') GROUP BY m`).all(lo, hi, start);
  const sm = new Map(ster.map((r) => [r.m, r.n])), vm = new Map(vacc.map((r) => [r.m, r.n]));
  const out = [];
  for (let i = 0; i < months; i++) {
    const m = addMonths(start, i).slice(0, 7);
    out.push({ month: m, sterilizations: sm.get(m) || 0, vaccinations: vm.get(m) || 0 });
  }
  return out;
}

module.exports = function dashboardRoutes(db) {
  const r = express.Router();

  r.get('/', (req, res) => {
    const { node, path } = resolveScope(db, req.user, req.query.location_id ? parse(id(), req.query.location_id) : null);
    const stats = computeStats(db, path);
    res.json({
      node: node ? { id: node.id, name: node.name, type: node.type, type_label: TYPES[node.type]?.label, est_dog_population: node.est_dog_population,
        is_jurisdiction_root: node.path === req.user.scope_path } : { id: null, name: 'India', type: 'COUNTRY', type_label: 'Country', is_jurisdiction_root: true },
      breadcrumb: breadcrumb(db, req.user, node),
      ...stats,
      trend: computeTrend(db, path),
      recent: recentActivity(db, path),
    });
  });

  function recentActivity(db, path) {
    const [lo, hi] = subtreeRange(path);
    return db.prepare(`
      SELECT * FROM (
        SELECT 'sterilization' AS kind, s.surgery_date AS date, s.created_at, d.id AS dog_id, d.dog_code, d.name AS dog_name, l.name AS location_name, s.facility AS detail
        FROM sterilizations s JOIN dogs d ON d.id = s.dog_id JOIN locations l ON l.id = d.location_id
        WHERE d.location_path >= ? AND d.location_path < ?
        ORDER BY s.created_at DESC LIMIT 8)
      UNION ALL
      SELECT * FROM (
        SELECT 'vaccination', v.vaccinated_on, v.created_at, d.id, d.dog_code, d.name, l.name, v.vaccine
        FROM vaccinations v JOIN dogs d ON d.id = v.dog_id JOIN locations l ON l.id = d.location_id
        WHERE d.location_path >= ? AND d.location_path < ?
        ORDER BY v.created_at DESC LIMIT 8)
      ORDER BY created_at DESC LIMIT 10`).all(lo, hi, lo, hi);
  }

  return r;
};
module.exports.computeStats = computeStats;
