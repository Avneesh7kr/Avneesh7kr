# Shwan Seva: Stray Dog Sterilization & Vaccination Tracker

A secure web application for tracking the **Animal Birth Control (ABC) sterilization** and **anti-rabies vaccination (ARV)** of community (stray) dogs across India. Data is held at every administrative level:

```
State / UT
 └─ District
     ├─ City ─ Nagar Nigam / Nagar Palika / Nagar Panchayat / Cantonment ─ Zone ─ Ward ─ Locality
     └─ Tehsil ─ Block ─ Gram Panchayat ─ Village ─ Locality
```

Every number rolls up automatically. A dog recorded in *Ward 4, Nagar Nigam Roorkee* counts towards Roorkee, Haridwar district, Uttarakhand and All-India.

## Features

| Area | What it does |
|---|---|
| **Dashboard** | Dogs registered, % sterilized (overall and females), % with current rabies protection, overdue boosters, and dogs never vaccinated. Coverage bars show the 70% programme target, a 12-month activity chart (with a table view) and a sortable drill-down table by sub-area. |
| **Dog register** | A unique Dog ID for each dog (`SD-XXXXXXXX`), plus tag and microchip numbers, sex, age, colour, marks, locality, GPS from the phone and a photo. Filter by area, status, sterilization and vaccination state. CSV export. |
| **Sterilization** | Date, ABC centre, agency/NGO, vet and registration number, ear-notch, ARV at surgery, release date, release in the same area (ABC Rules 2023), and outcome. The procedure (spay or castration) follows from the dog's sex. One record per dog. |
| **Vaccination** | Anti-rabies, DHPPiL and others, with product, batch and dose. The next due date defaults to 12 months for ARV. A **Vaccinations due** list (overdue, due in 30 days, never vaccinated) helps plan drives. |
| **Locations** | Browse and edit the hierarchy, store LGD codes and estimated dog populations, and bulk-import from CSV (the official LGD lists work; parents can appear in any order; re-imports are safe). |
| **Users** | Super Admin (All India), Administrator, Field Officer/Vet and Viewer. Each user is tied to one area and **sees only that area and below**. |
| **Audit log** | Every sign-in, failed sign-in, create, edit, delete, export and import, with before/after values. The database rejects edits and deletes on it. |

The app works on mobile for field staff, has a dark mode and a print layout, and needs no build step.

## Quick start

Requires **Node.js 20+**.

```bash
npm install
npm run setup        # loads all 36 States/UTs, districts of Uttarakhand & Haryana, sample
                     # nagar nigams/wards/villages, and prints the first super-admin password
npm run seed:demo    # OPTIONAL: ~1,900 sample dogs + demo users (refuses to run in production)
npm start            # http://127.0.0.1:3000
npm test             # 18 security & behaviour tests
```

Sign in as `superadmin` with the printed temporary password. You will be asked to set your own password.
If you are locked out of every super-admin account: `npm run create-admin -- --username superadmin --reset`.

### Loading the full map of India
Only Uttarakhand and Haryana come with districts, plus a few sample wards and villages for Haridwar, Dehradun and Gurugram. To load the rest:
1. Download the lists you need from the **Local Government Directory** (lgdirectory.gov.in): districts, sub-districts, blocks, villages, urban local bodies and wards.
2. Arrange them as `code,name,type,parent_code,est_dog_population`. A template can be downloaded from *Locations › Import CSV*.
   Types: `DISTRICT, CITY, NAGAR_NIGAM, NAGAR_PALIKA, NAGAR_PANCHAYAT, CANTONMENT, ZONE, WARD, TEHSIL, BLOCK, GRAM_PANCHAYAT, VILLAGE, LOCALITY`. Synonyms such as *Municipal Corporation*, *Taluka*, *Mandal* and *GP* are also accepted.
   Seeded states have codes `ST01` to `ST38` (Census/LGD state code), so a district row can use `parent_code` = `ST05` for Uttarakhand.
3. Open the state (or district) under *Locations* and click **Import CSV**. Up to 200,000 rows go in per file.

## Security

- **Passwords**: scrypt with a per-user salt, at least 10 characters with letters and digits, and common passwords are refused. Temporary passwords must be changed at first sign-in, and a change signs out every other session.
- **Brute force**: a generic "incorrect username or password" message, the same timing whether or not the user exists, a **5-failure / 15-minute account lockout**, and a per-IP rate limit on sign-in and on the API.
- **Sessions**: random 256-bit tokens, stored only as SHA-256 hashes, in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` and `__Host-` prefix in production). 2-hour idle timeout and 12-hour absolute timeout. Sessions end immediately when a user's role or area changes or the account is disabled.
- **CSRF**: a per-session token is required in a header on every write, and cross-origin requests are rejected.
- **Authorization on the server**: roles are checked on every endpoint, and every record lookup is checked against the user's area. Out-of-area records return *404*, so their existence is not revealed. Admins cannot grant roles above their own or act outside their area.
- **Injection and XSS**: only parameterised SQL, and every input is validated with schemas. The UI builds the DOM through `textContent`, never `innerHTML`. A strict Content-Security-Policy (`script-src 'self'`, no inline scripts or styles, `frame-ancestors 'none'`) plus Helmet headers and HSTS in production.
- **Uploads**: photos up to 4 MB, checked by their actual bytes (JPEG/PNG/WebP), saved under random names, and served only to authorised users with a sandbox CSP.
- **Exports**: CSV cells are protected against spreadsheet formula injection, and every export is audited.
- **Privacy**: the public endpoint returns only national totals, never individual records.

## Production deployment (summary)

1. On a Linux server: `git clone`, then `npm ci --omit=dev`, copy `.env.example` into your service environment and run `npm run setup`.
2. Run it with systemd (or pm2) as an unprivileged user, with `NODE_ENV=production` and `HOST=127.0.0.1`.
3. Put **nginx or Caddy with HTTPS** (e.g. Let's Encrypt) in front, set `TRUST_PROXY=1`, and limit request bodies to about 32 MB.
4. **Back up** `DB_FILE` and `UPLOAD_DIR` every day (`sqlite3 app.db ".backup backup.db"` is safe while the app is running) and keep copies off the server.
5. SQLite on one server handles a state-level programme comfortably (millions of dog records). For a single national deployment with very heavy concurrent use, the schema is portable to PostgreSQL.

## Project layout

```
src/            Express API: app.js (security middleware), security.js (auth/sessions/CSRF),
                db.js (schema), locations.js (hierarchy rules), scope.js (jurisdiction checks), routes/
public/         Single-page front end (vanilla JS modules, no build step)
scripts/        setup, demo data, create-admin
test/           node:test + supertest security tests
```
