'use strict';
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const config = require('../config');
const { computeStats } = require('./dashboard');

// Aggregate, anonymous national figures for the sign-in page. No individual records are exposed.
module.exports = function publicRoutes(db) {
  const r = express.Router();
  let cache = null, cachedAt = 0;
  r.use(rateLimit({ windowMs: 60e3, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }));
  r.get('/summary', (req, res) => {
    if (!config.publicStats) return res.status(404).json({ error: 'Not available.' });
    if (!cache || Date.now() - cachedAt > 5 * 60e3) {
      const s = computeStats(db, '/');
      cache = {
        totals: { dogs: s.totals.dogs, sterilized: s.totals.sterilized, vaccinated: s.totals.vaccinated },
        states_reporting: s.children.filter((c) => c.dogs > 0).length,
        locations: db.prepare('SELECT COUNT(*) n FROM locations').get().n,
        generated_at: new Date().toISOString(),
      };
      cachedAt = Date.now();
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(cache);
  });
  return r;
};
