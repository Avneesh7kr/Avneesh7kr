'use strict';
// Creates an additional super admin, or resets an existing account's password (break-glass recovery).
// Usage: npm run create-admin -- --username name [--name "Full Name"] [--reset]
const config = require('../src/config');
const { openDb } = require('../src/db');
const sec = require('../src/security');

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
(async () => {
  const username = String(arg('--username') || '').toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) { console.error('Give --username (3-40 letters, digits, . _ -)'); process.exit(1); }
  const db = openDb(config.dbFile);
  const temp = sec.generateTempPassword();
  const hash = await sec.hashPassword(temp);
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    if (!process.argv.includes('--reset')) { console.error('User exists. Add --reset to reset their password.'); process.exit(1); }
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL, is_active = 1 WHERE id = ?').run(hash, existing.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
  } else {
    db.prepare("INSERT INTO users (username, full_name, role, password_hash, must_change_password) VALUES (?,?,'super_admin',?,1)")
      .run(username, arg('--name') || username, hash);
  }
  db.prepare("INSERT INTO audit_log (username, action, entity, details, scope_path) VALUES (?, ?, 'user', ?, '/')")
    .run('cli', existing ? 'password_reset' : 'create', JSON.stringify({ username, via: 'command line' }));
  console.log(`${existing ? 'Password reset for' : 'Super admin created:'} ${username}\nTemporary password: ${temp}\n(must be changed at first sign-in)`);
  db.close();
})();
