'use strict';
// First-time setup: loads States/UTs (+ sample districts) and creates the first super admin.
// Usage: npm run setup -- [--admin-username admin] [--admin-name "Full Name"]
const config = require('../src/config');
const { openDb } = require('../src/db');
const { insertLocation } = require('../src/routes/locations');
const sec = require('../src/security');
const { STATES, DISTRICTS, SAMPLE_TREE } = require('./seed-data');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };

(async () => {
  const db = openDb(config.dbFile);
  if (!db.prepare('SELECT COUNT(*) n FROM locations').get().n) {
    db.transaction(() => {
      const states = new Map();
      for (const [code, name] of STATES) states.set(name, insertLocation(db, { parent: null, type: 'STATE', name, code: 'ST' + code }));
      const districts = new Map();
      for (const [state, list] of Object.entries(DISTRICTS)) {
        for (const d of list) districts.set(`${state}/${d}`, insertLocation(db, { parent: states.get(state), type: 'DISTRICT', name: d }));
      }
      const walk = (parent, nodes) => { for (const n of nodes) walk(insertLocation(db, { parent, type: n.type, name: n.name }), n.children || []); };
      for (const [key, nodes] of Object.entries(SAMPLE_TREE)) walk(districts.get(key), nodes);
    })();
    console.log(`Loaded ${db.prepare('SELECT COUNT(*) n FROM locations').get().n} locations (all States/UTs, districts of Uttarakhand & Haryana, sample cities/wards/villages).`);
  } else {
    console.log('Locations already present - skipped.');
  }

  if (!db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'super_admin'").get().n) {
    const username = (arg('--admin-username', 'superadmin') || 'superadmin').toLowerCase();
    const name = arg('--admin-name', 'Super Administrator');
    const temp = sec.generateTempPassword();
    db.prepare("INSERT INTO users (username, full_name, role, password_hash, must_change_password) VALUES (?,?,'super_admin',?,1)")
      .run(username, name, await sec.hashPassword(temp));
    console.log('\n  Super admin created');
    console.log(`    username: ${username}`);
    console.log(`    temporary password: ${temp}`);
    console.log('  You will be asked to choose a new password at first sign-in. This password is not shown again.\n');
  } else {
    console.log('A super admin already exists - skipped. Use "npm run create-admin" to add another.');
  }
  db.close();
})();
