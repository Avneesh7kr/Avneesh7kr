'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.LOGIN_RATE_LIMIT = '1000';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-up-'));
const request = require('supertest');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { insertLocation } = require('../src/routes/locations');
const sec = require('../src/security');

const PW = 'Str0ng-test-pass';
let db, app, L;

async function addUser(username, role, jurisdiction, mustChange = 0) {
  db.prepare('INSERT INTO users (username, full_name, role, jurisdiction_id, password_hash, must_change_password) VALUES (?,?,?,?,?,?)')
    .run(username, username, role, jurisdiction?.id ?? null, await sec.hashPassword(PW), mustChange);
}

async function login(username, password = PW) {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').send({ username, password });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  agent.csrf = r.body.csrfToken;
  return agent;
}
const post = (agent, url, body) => agent.post(url).set('X-CSRF-Token', agent.csrf).send(body);

test.before(async () => {
  db = openDb(':memory:');
  app = createApp(db);
  L = {};
  db.transaction(() => {
    L.uk = insertLocation(db, { parent: null, type: 'STATE', name: 'Uttarakhand', code: 'ST05' });
    L.up = insertLocation(db, { parent: null, type: 'STATE', name: 'Uttar Pradesh', code: 'ST09' });
    L.hdr = insertLocation(db, { parent: L.uk, type: 'DISTRICT', name: 'Haridwar' });
    L.ddn = insertLocation(db, { parent: L.uk, type: 'DISTRICT', name: 'Dehradun' });
    L.nn = insertLocation(db, { parent: L.hdr, type: 'NAGAR_NIGAM', name: 'Nagar Nigam Roorkee' });
    L.w1 = insertLocation(db, { parent: L.nn, type: 'WARD', name: 'Ward 1' });
    L.teh = insertLocation(db, { parent: L.hdr, type: 'TEHSIL', name: 'Roorkee' });
    L.blk = insertLocation(db, { parent: L.teh, type: 'BLOCK', name: 'Roorkee' });
    L.vil = insertLocation(db, { parent: L.blk, type: 'VILLAGE', name: 'Dhandhera' });
    L.ddnW = insertLocation(db, { parent: insertLocation(db, { parent: L.ddn, type: 'NAGAR_NIGAM', name: 'Nagar Nigam Dehradun' }), type: 'WARD', name: 'Ward 1' });
  })();
  await addUser('root', 'super_admin', null);
  await addUser('hdradmin', 'admin', L.hdr);
  await addUser('vet', 'officer', L.nn);
  await addUser('ddnvet', 'officer', L.ddn);
  await addUser('viewer', 'viewer', L.hdr);
  await addUser('newbie', 'officer', L.hdr, 1);
});

test('unauthenticated API access is refused', async () => {
  assert.equal((await request(app).get('/api/dogs')).status, 401);
  assert.equal((await request(app).get('/api/dashboard')).status, 401);
});

test('security headers are set', async () => {
  const r = await request(app).get('/');
  assert.match(r.headers['content-security-policy'], /script-src 'self'/);
  assert.match(r.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.equal(r.headers['x-powered-by'], undefined);
});

test('session cookie is HttpOnly and SameSite=Strict', async () => {
  const r = await request(app).post('/api/auth/login').send({ username: 'vet', password: PW });
  const c = r.headers['set-cookie'].join(';');
  assert.match(c, /HttpOnly/i);
  assert.match(c, /SameSite=Strict/i);
});

test('wrong password gives a generic error and locks the account after 5 attempts', async () => {
  await addUser('locky', 'viewer', L.hdr);
  for (let i = 0; i < 5; i++) {
    const r = await request(app).post('/api/auth/login').send({ username: 'locky', password: 'wrong-password-1' });
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'Incorrect username or password.');
  }
  const r = await request(app).post('/api/auth/login').send({ username: 'locky', password: PW });
  assert.equal(r.status, 423);
  const u = await request(app).post('/api/auth/login').send({ username: 'nobody', password: 'x' });
  assert.equal(u.body.error, 'Incorrect username or password.');
});

test('writes without the CSRF token are rejected', async () => {
  const a = await login('vet');
  const r = await a.post('/api/dogs').send({ location_id: L.w1.id, sex: 'male' });
  assert.equal(r.status, 403);
  const x = await a.post('/api/dogs').set('X-CSRF-Token', a.csrf).set('Origin', 'https://evil.example').send({ location_id: L.w1.id, sex: 'male' });
  assert.equal(x.status, 403);
});

test('temporary password must be changed before anything else', async () => {
  const a = await login('newbie');
  const r = await a.get('/api/dogs');
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'MUST_CHANGE_PASSWORD');
  const weak = await post(a, '/api/auth/change-password', { current_password: PW, new_password: 'short' });
  assert.equal(weak.status, 400);
  const ok = await post(a, '/api/auth/change-password', { current_password: PW, new_password: 'An0ther-good-one' });
  assert.equal(ok.status, 200);
  assert.equal((await a.get('/api/dogs')).status, 200);
});

let dogId;
test('officer registers a dog, sterilization + ARV update its status', async () => {
  const a = await login('vet');
  const r = await post(a, '/api/dogs', { location_id: L.w1.id, sex: 'female', color: 'Brown', name: '<img src=x onerror=alert(1)>' });
  assert.equal(r.status, 201);
  assert.match(r.body.dog_code, /^SD-[0-9A-Z]{8}$/);
  dogId = r.body.id;

  const s = await post(a, `/api/dogs/${dogId}/sterilization`, { surgery_date: '2026-01-10', facility: 'ABC Centre', vet_name: 'Dr X', arv_given_at_surgery: true });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  const dup = await post(a, `/api/dogs/${dogId}/sterilization`, { surgery_date: '2026-01-10', facility: 'ABC Centre', vet_name: 'Dr X' });
  assert.equal(dup.status, 409);

  const d = (await a.get('/api/dogs/' + dogId)).body;
  assert.equal(d.sterilization.procedure, 'spay');
  assert.equal(d.dog.sterilized_on, '2026-01-10');
  assert.equal(d.dog.arv_next_due, '2027-01-10');
  assert.equal(d.vaccinations.length, 1);
  assert.equal(d.dog.name, '<img src=x onerror=alert(1)>', 'stored verbatim; the UI renders it as text');

  const future = await post(a, `/api/dogs/${dogId}/vaccinations`, { vaccinated_on: '2999-01-01', vaccine: 'anti_rabies', administered_by: 'X' });
  assert.equal(future.status, 400);
});

test('ARV given at surgery is not double-counted', async () => {
  const a = await login('vet');
  const id = (await post(a, '/api/dogs', { location_id: L.w1.id, sex: 'male' })).body.id;
  await post(a, `/api/dogs/${id}/vaccinations`, { vaccinated_on: '2026-02-01', vaccine: 'anti_rabies', administered_by: 'X' });
  await post(a, `/api/dogs/${id}/sterilization`, { surgery_date: '2026-02-01', facility: 'F', vet_name: 'V', arv_given_at_surgery: true });
  assert.equal((await a.get('/api/dogs/' + id)).body.vaccinations.length, 1);
  db.prepare('DELETE FROM dogs WHERE id = ?').run(id);
});

test('dashboard rolls numbers up the hierarchy', async () => {
  const a = await login('hdradmin');
  const r = (await a.get('/api/dashboard')).body;
  assert.equal(r.node.name, 'Haridwar');
  assert.equal(r.totals.dogs, 1);
  assert.equal(r.totals.sterilized, 1);
  const nn = r.children.find((c) => c.id === L.nn.id);
  assert.equal(nn.dogs, 1);
  const w = (await a.get('/api/dashboard?location_id=' + L.w1.id)).body;
  assert.equal(w.totals.dogs, 1);
  const vil = (await a.get('/api/dashboard?location_id=' + L.vil.id)).body;
  assert.equal(vil.totals.dogs, 0);
});

test('users cannot see or touch data outside their jurisdiction', async () => {
  const other = await login('ddnvet');
  assert.equal((await other.get('/api/dogs/' + dogId)).status, 404);
  assert.equal((await other.get('/api/dogs')).body.total, 0);
  assert.equal((await other.get('/api/locations/' + L.hdr.id)).status, 404);
  assert.equal((await other.get('/api/dashboard?location_id=' + L.hdr.id)).status, 404);
  assert.equal((await post(other, '/api/dogs', { location_id: L.w1.id, sex: 'male' })).status, 404);
  assert.equal((await other.patch('/api/dogs/' + dogId).set('X-CSRF-Token', other.csrf).send({ color: 'x' })).status, 404);
  const exp = await other.get('/api/dogs/export.csv');
  assert.ok(!exp.text.includes('Brown'));
  // moving one of your own dogs into another district is refused too
  const mine = (await post(other, '/api/dogs', { location_id: L.ddnW.id, sex: 'male' })).body.id;
  assert.equal((await other.patch('/api/dogs/' + mine).set('X-CSRF-Token', other.csrf).send({ location_id: L.w1.id })).status, 404);
});

test('role permissions are enforced', async () => {
  const v = await login('viewer');
  assert.equal((await v.get('/api/dogs/' + dogId)).status, 200);
  assert.equal((await post(v, '/api/dogs', { location_id: L.w1.id, sex: 'male' })).status, 403);
  assert.equal((await v.get('/api/users')).status, 403);
  const o = await login('vet');
  assert.equal((await o.delete('/api/dogs/' + dogId).set('X-CSRF-Token', o.csrf)).status, 403);
  assert.equal((await post(o, '/api/locations', { parent_id: L.nn.id, type: 'WARD', name: 'Ward 9' })).status, 403);
});

test('admins cannot escalate privileges or reach above their jurisdiction', async () => {
  const a = await login('hdradmin');
  assert.equal((await post(a, '/api/users', { username: 'boss', full_name: 'B', role: 'super_admin' })).status, 403);
  assert.equal((await post(a, '/api/users', { username: 'upguy', full_name: 'U', role: 'officer', jurisdiction_id: L.up.id })).status, 404);
  const ok = await post(a, '/api/users', { username: 'wardvet', full_name: 'Ward Vet', role: 'officer', jurisdiction_id: L.w1.id });
  assert.equal(ok.status, 201);
  assert.ok(ok.body.temporary_password.length >= 14);
  const list = (await a.get('/api/users')).body.users.map((u) => u.username);
  assert.ok(!list.includes('root') && !list.includes('ddnvet'));
  assert.equal((await post(a, '/api/locations', { parent_id: null, type: 'STATE', name: 'Fake State' })).status, 403);
  assert.equal((await a.delete('/api/locations/' + L.hdr.id).set('X-CSRF-Token', a.csrf)).status, 403);
});

test('hierarchy rules are enforced and CSV import works', async () => {
  const a = await login('hdradmin');
  const bad = await post(a, '/api/locations', { parent_id: L.vil.id, type: 'DISTRICT', name: 'Nope' });
  assert.equal(bad.status, 400);
  const csv = 'code,name,type,parent_code,est_dog_population\nW-2,Ward 2,WARD,NN-X,40\nNN-X,Nagar Palika Laksar,Municipal Council,,\nV-9,Raisi,VILLAGE,BAD-PARENT,\n=cmd,Evil,DISTRICT,,\n';
  const r = await a.post('/api/locations/import?parent_id=' + L.hdr.id).set('X-CSRF-Token', a.csrf).set('Content-Type', 'text/csv').send(csv);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.created, 2);
  assert.equal(r.body.error_count, 2);
  const again = await a.post('/api/locations/import?parent_id=' + L.hdr.id).set('X-CSRF-Token', a.csrf).set('Content-Type', 'text/csv').send(csv);
  assert.equal(again.body.created, 0);
  assert.equal(again.body.skipped, 2);
});

test('CSV export neutralises spreadsheet formulas', async () => {
  const a = await login('vet');
  await post(a, '/api/dogs', { location_id: L.w1.id, sex: 'male', name: '=HYPERLINK("http://evil")' });
  const r = await a.get('/api/dogs/export.csv');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes(`"'=HYPERLINK(""http://evil"")"`));
});

test('photo upload accepts real images only', async () => {
  const a = await login('vet');
  const fake = await a.post(`/api/dogs/${dogId}/photo`).set('X-CSRF-Token', a.csrf).attach('photo', Buffer.from('<script>alert(1)</script>'), { filename: 'x.jpg', contentType: 'image/jpeg' });
  assert.equal(fake.status, 400);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  const ok = await a.post(`/api/dogs/${dogId}/photo`).set('X-CSRF-Token', a.csrf).attach('photo', png, { filename: 'x.png', contentType: 'image/png' });
  assert.equal(ok.status, 200);
  const g = await a.get(`/api/dogs/${dogId}/photo`);
  assert.equal(g.status, 200);
  assert.match(g.headers['content-type'], /image\/png/);
  const other = await login('ddnvet');
  assert.equal((await other.get(`/api/dogs/${dogId}/photo`)).status, 404);
});

test('audit log records changes and cannot be altered', async () => {
  const n = db.prepare("SELECT COUNT(*) n FROM audit_log WHERE entity = 'dog' AND action = 'create'").get().n;
  assert.ok(n >= 2);
  assert.throws(() => db.prepare('DELETE FROM audit_log').run(), /append-only/);
  assert.throws(() => db.prepare("UPDATE audit_log SET action = 'x'").run(), /append-only/);
  const a = await login('hdradmin');
  const r = (await a.get('/api/audit')).body;
  assert.ok(r.entries.length > 0);
  assert.ok(r.entries.every((e) => e.username !== 'ddnvet'), 'admins only see their own area');
});

test('logout ends the session', async () => {
  const a = await login('vet');
  assert.equal((await post(a, '/api/auth/logout', {})).status, 200);
  assert.equal((await a.get('/api/dogs')).status, 401);
});

test('public summary exposes aggregates only', async () => {
  const r = await request(app).get('/api/public/summary');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.totals).sort(), ['dogs', 'sterilized', 'vaccinated']);
  assert.ok(!JSON.stringify(r.body).includes('SD-'));
});
