'use strict';
// Adds DEMO users and ~900 sample dogs with sterilization/vaccination history, for evaluation only.
// Refuses to run in production. Run "npm run setup" first.
const crypto = require('node:crypto');
const config = require('../src/config');
const { openDb, refreshDogStatus } = require('../src/db');
const sec = require('../src/security');
const { today, addDays, addMonths } = require('../src/util');

if (config.isProd) { console.error('Refusing to load demo data with NODE_ENV=production.'); process.exit(1); }

const rnd = (n) => crypto.randomInt(n);
const pick = (a) => a[rnd(a.length)];
const COLORS = ['Brown', 'Black', 'White', 'Black & tan', 'Fawn', 'Brown & white', 'Brindle', 'Cream', 'Grey'];
const NAMES = [null, null, null, 'Moti', 'Kalu', 'Sheru', 'Bhura', 'Laali', 'Tommy', 'Chhotu', 'Rani', 'Jacky', 'Golu', 'Simba', 'Raja'];
const FACILITIES = { Haridwar: 'ABC Centre, Jagjeetpur, Haridwar', Dehradun: 'ABC Centre, Kedarpuram, Dehradun', Gurugram: 'ABC Centre, Gurugram' };

(async () => {
  const db = openDb(config.dbFile);
  const loc = (name, type) => db.prepare('SELECT * FROM locations WHERE name = ? AND type = ?').get(name, type);
  const haridwar = loc('Haridwar', 'DISTRICT');
  if (!haridwar) { console.error('Run "npm run setup" first.'); process.exit(1); }
  if (db.prepare('SELECT COUNT(*) n FROM dogs').get().n) { console.log('Dogs already exist - demo data not loaded again.'); process.exit(0); }

  const demoPassword = 'Demo-' + crypto.randomBytes(4).toString('hex') + '7';
  const demoUsers = [
    ['state.uk', 'Uttarakhand State Nodal Officer', 'admin', loc('Uttarakhand', 'STATE')],
    ['dist.haridwar', 'Haridwar District Animal Welfare Officer', 'admin', haridwar],
    ['vet.roorkee', 'Dr. Field Veterinarian, Roorkee', 'officer', loc('Nagar Nigam Roorkee', 'NAGAR_NIGAM')],
    ['viewer.gurugram', 'Gurugram Observer', 'viewer', loc('Gurugram', 'DISTRICT')],
  ];
  const hash = await sec.hashPassword(demoPassword);
  for (const [u, n, role, j] of demoUsers) {
    db.prepare('INSERT OR IGNORE INTO users (username, full_name, role, jurisdiction_id, password_hash, must_change_password) VALUES (?,?,?,?,?,0)')
      .run(u, n, role, j.id, hash);
  }

  const leaves = db.prepare(`SELECT l.* FROM locations l WHERE l.type IN ('WARD','VILLAGE')`).all();
  const districtOf = (p) => db.prepare('SELECT name FROM locations WHERE id = ?').get(Number(p.split('/')[2])).name;
  const t = today();
  const insertDog = db.prepare(`INSERT INTO dogs (dog_code, tag_number, name, sex, age_group, color, location_id, location_path, locality, status, created_at, updated_at)
                                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  let n = 0;
  db.transaction(() => {
    for (const leaf of leaves) {
      const count = 15 + rnd(40);
      const district = districtOf(leaf.path);
      for (let i = 0; i < count; i++) {
        const sex = rnd(100) < 52 ? 'female' : 'male';
        const created = addDays(t, -rnd(420));
        const status = rnd(100) < 95 ? 'active' : pick(['deceased', 'relocated', 'missing']);
        const code = 'SD-' + crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, 8);
        const id = insertDog.run(code, rnd(100) < 70 ? `T-${1000 + n}` : null, pick(NAMES), sex, pick(['puppy', 'juvenile', 'adult', 'adult', 'adult', 'senior']),
          pick(COLORS), leaf.id, leaf.path, pick(['Near temple', 'Market road', 'School gate', 'Bus stand', 'Main chowk', 'Near pond', null]), status,
          created + ' 10:00:00', created + ' 10:00:00').lastInsertRowid;
        n++;
        if (rnd(100) < 68) {
          const sd = addDays(created, rnd(30));
          if (sd <= t) {
            const arv = rnd(100) < 85;
            db.prepare(`INSERT INTO sterilizations (dog_id, surgery_date, procedure, facility, agency, vet_name, vet_reg_no, ear_notched, arv_given_at_surgery, release_date, released_same_area, outcome)
                        VALUES (?,?,?,?,?,?,?,1,?,?,1,?)`).run(id, sd, sex === 'female' ? 'spay' : 'castration', FACILITIES[district] || 'District ABC Centre',
              'Demo Animal Welfare Society', pick(['Dr. A. Sharma', 'Dr. R. Negi', 'Dr. P. Yadav', 'Dr. S. Khan']), 'VCI-' + (1000 + rnd(9000)), +arv,
              addDays(sd, 4 + rnd(4)), rnd(100) < 97 ? 'success' : 'complication');
            if (arv) db.prepare("INSERT INTO vaccinations (dog_id, vaccinated_on, vaccine, product_name, batch_no, dose_number, next_due_on, administered_by) VALUES (?,?,'anti_rabies','Rabies vaccine (demo)',?,1,?,?)")
              .run(id, sd, 'B' + rnd(99999), addMonths(sd, 12), 'ABC surgical team');
          }
        } else if (rnd(100) < 55) {
          const vd = addDays(created, rnd(60));
          if (vd <= t) db.prepare("INSERT INTO vaccinations (dog_id, vaccinated_on, vaccine, product_name, batch_no, dose_number, next_due_on, administered_by) VALUES (?,?,'anti_rabies','Rabies vaccine (demo)',?,1,?,?)")
            .run(id, vd, 'B' + rnd(99999), addMonths(vd, 12), 'Mass vaccination drive');
        }
        refreshDogStatus(db, id);
      }
    }
    // Rough dog-population estimates so coverage against target shows up.
    for (const l of db.prepare("SELECT id FROM locations WHERE type IN ('WARD','VILLAGE')").all()) db.prepare('UPDATE locations SET est_dog_population = ? WHERE id = ?').run(60 + rnd(50), l.id);
  })();

  console.log(`Loaded ${n} demo dogs across ${leaves.length} wards/villages.`);
  console.log('\nDemo accounts (all share one password - DEMO ONLY):');
  for (const [u, , role, j] of demoUsers) console.log(`  ${u.padEnd(16)} ${role.padEnd(8)} ${j.name}`);
  console.log(`  password: ${demoPassword}\n`);
  db.close();
})();
