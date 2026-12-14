'use strict';
const { HttpError } = require('./util');
const { isWithin, TYPES } = require('./locations');

// Returns a location the user may access, or throws 404 (we do not reveal out-of-scope records exist).
function locationInScope(db, user, id) {
  const loc = db.prepare('SELECT * FROM locations WHERE id = ?').get(id);
  if (!loc || !isWithin(loc.path, user.scope_path)) throw new HttpError(404, 'Location not found.');
  return loc;
}

// Resolves the node a report is about. No location_id means the user's whole jurisdiction.
function resolveScope(db, user, locationId) {
  if (locationId) {
    const node = locationInScope(db, user, locationId);
    return { node, path: node.path };
  }
  if (user.role === 'super_admin') return { node: null, path: '/' };
  const node = db.prepare('SELECT * FROM locations WHERE id = ?').get(user.jurisdiction_id);
  return { node, path: node.path };
}

// Ancestors from the user's jurisdiction root down to the node (inclusive), for breadcrumbs.
function breadcrumb(db, user, node) {
  if (!node) return [];
  const ids = node.path.split('/').filter(Boolean).map(Number);
  const rows = db.prepare(`SELECT id, name, type, path FROM locations WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((i) => byId.get(i)).filter((r) => r && isWithin(r.path, user.scope_path))
    .map((r) => ({ id: r.id, name: r.name, type: r.type, type_label: TYPES[r.type]?.short || r.type }));
}

function fullLabel(db, path) {
  const ids = path.split('/').filter(Boolean).map(Number);
  if (!ids.length) return '';
  const rows = db.prepare(`SELECT id, name FROM locations WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return ids.map((i) => byId.get(i)).reverse().join(', ');
}

module.exports = { locationInScope, resolveScope, breadcrumb, fullLabel };
