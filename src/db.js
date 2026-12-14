'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS locations (
  id                  INTEGER PRIMARY KEY,
  parent_id           INTEGER REFERENCES locations(id) ON DELETE RESTRICT,
  type                TEXT NOT NULL,
  name                TEXT NOT NULL,
  code                TEXT UNIQUE,              -- LGD code or any official code (optional)
  path                TEXT NOT NULL UNIQUE,      -- materialized path, e.g. /1/14/203/
  depth               INTEGER NOT NULL,
  est_dog_population  INTEGER CHECK (est_dog_population IS NULL OR est_dog_population >= 0),
  created_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_loc_sibling ON locations(IFNULL(parent_id, 0), type, name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS ix_loc_parent ON locations(parent_id);
CREATE INDEX IF NOT EXISTS ix_loc_name ON locations(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS users (
  id                    INTEGER PRIMARY KEY,
  username              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name             TEXT NOT NULL,
  email                 TEXT,
  phone                 TEXT,
  organisation          TEXT,
  role                  TEXT NOT NULL CHECK (role IN ('super_admin','admin','officer','viewer')),
  jurisdiction_id       INTEGER REFERENCES locations(id),
  password_hash         TEXT NOT NULL,
  must_change_password  INTEGER NOT NULL DEFAULT 1,
  is_active             INTEGER NOT NULL DEFAULT 1,
  failed_attempts       INTEGER NOT NULL DEFAULT 0,
  locked_until          INTEGER,
  last_login_at         TEXT,
  password_changed_at   TEXT,
  created_by            INTEGER REFERENCES users(id),
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (role = 'super_admin' OR jurisdiction_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token  TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS dogs (
  id              INTEGER PRIMARY KEY,
  dog_code        TEXT NOT NULL UNIQUE,
  tag_number      TEXT,
  microchip       TEXT UNIQUE,
  name            TEXT,
  sex             TEXT NOT NULL CHECK (sex IN ('male','female','unknown')),
  age_group       TEXT NOT NULL DEFAULT 'unknown' CHECK (age_group IN ('puppy','juvenile','adult','senior','unknown')),
  color           TEXT,
  marks           TEXT,
  location_id     INTEGER NOT NULL REFERENCES locations(id),
  location_path   TEXT NOT NULL,             -- copy of locations.path for fast jurisdiction filtering
  locality        TEXT,
  latitude        REAL CHECK (latitude IS NULL OR latitude BETWEEN 6 AND 38),
  longitude       REAL CHECK (longitude IS NULL OR longitude BETWEEN 68 AND 98),
  photo           TEXT,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','deceased','relocated','adopted','missing')),
  notes           TEXT,
  sterilized_on   TEXT,                      -- derived from sterilizations
  arv_last_date   TEXT,                      -- derived from vaccinations
  arv_next_due    TEXT,                      -- derived from vaccinations
  created_by      INTEGER REFERENCES users(id),
  updated_by      INTEGER REFERENCES users(id),
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_dogs_path ON dogs(location_path);
CREATE INDEX IF NOT EXISTS ix_dogs_status_path ON dogs(status, location_path);
CREATE INDEX IF NOT EXISTS ix_dogs_due ON dogs(arv_next_due);
CREATE INDEX IF NOT EXISTS ix_dogs_tag ON dogs(tag_number);

CREATE TABLE IF NOT EXISTS sterilizations (
  id                    INTEGER PRIMARY KEY,
  dog_id                INTEGER NOT NULL UNIQUE REFERENCES dogs(id) ON DELETE CASCADE,
  surgery_date          TEXT NOT NULL,
  procedure             TEXT NOT NULL CHECK (procedure IN ('spay','castration')),
  facility              TEXT NOT NULL,      -- ABC centre / hospital
  agency                TEXT,               -- implementing NGO / agency
  vet_name              TEXT NOT NULL,
  vet_reg_no            TEXT,
  ear_notched           INTEGER NOT NULL DEFAULT 1,
  arv_given_at_surgery  INTEGER NOT NULL DEFAULT 0,
  release_date          TEXT,
  released_same_area    INTEGER NOT NULL DEFAULT 1,
  outcome               TEXT NOT NULL DEFAULT 'success' CHECK (outcome IN ('success','complication','died')),
  complications         TEXT,
  notes                 TEXT,
  created_by            INTEGER REFERENCES users(id),
  created_at            TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ster_date ON sterilizations(surgery_date);

CREATE TABLE IF NOT EXISTS vaccinations (
  id              INTEGER PRIMARY KEY,
  dog_id          INTEGER NOT NULL REFERENCES dogs(id) ON DELETE CASCADE,
  vaccinated_on   TEXT NOT NULL,
  vaccine         TEXT NOT NULL CHECK (vaccine IN ('anti_rabies','dhppil','combined','other')),
  product_name    TEXT,
  manufacturer    TEXT,
  batch_no        TEXT,
  dose_number     INTEGER NOT NULL DEFAULT 1 CHECK (dose_number BETWEEN 1 AND 50),
  next_due_on     TEXT,
  administered_by TEXT NOT NULL,
  notes           TEXT,
  created_by      INTEGER REFERENCES users(id),
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_vacc_dog ON vaccinations(dog_id, vaccinated_on);
CREATE INDEX IF NOT EXISTS ix_vacc_date ON vaccinations(vaccinated_on);

CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY,
  at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  user_id     INTEGER,
  username    TEXT,
  scope_path  TEXT,          -- jurisdiction path of the affected entity, for scoped audit views
  action      TEXT NOT NULL,
  entity      TEXT,
  entity_id   INTEGER,
  ip          TEXT,
  details     TEXT
);
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit_log(at);
-- The audit log is append-only: block edits and deletes at the database level.
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
`;

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA);
  return db;
}

// Recompute the cached sterilization / vaccination fields of a dog.
function refreshDogStatus(db, dogId) {
  db.prepare(`
    UPDATE dogs SET
      sterilized_on = (SELECT surgery_date FROM sterilizations WHERE dog_id = dogs.id AND outcome != 'died'),
      arv_last_date = (SELECT MAX(vaccinated_on) FROM vaccinations WHERE dog_id = dogs.id AND vaccine IN ('anti_rabies','combined')),
      arv_next_due  = (SELECT next_due_on FROM vaccinations WHERE dog_id = dogs.id AND vaccine IN ('anti_rabies','combined')
                       ORDER BY vaccinated_on DESC, id DESC LIMIT 1)
    WHERE id = ?`).run(dogId);
}

module.exports = { openDb, refreshDogStatus };
