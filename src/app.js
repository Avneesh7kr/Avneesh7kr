'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const config = require('./config');
const sec = require('./security');
const { HttpError } = require('./util');

function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(config.isProd ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'same-origin' },
    crossOriginEmbedderPolicy: false,
  }));
  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(), payment=(), usb=()');
    next();
  });

  // ---------- API ----------
  const api = express.Router();
  api.use(rateLimit({ windowMs: 60e3, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Slow down.' } }));
  api.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  api.use(express.json({ limit: '100kb' }));
  api.use(sec.sessionMiddleware(db));
  api.use(sec.csrfProtection);

  api.use('/public', require('./routes/public')(db));
  api.use('/auth', require('./routes/auth')(db));
  api.use(sec.requireAuth);
  api.use('/locations', require('./routes/locations')(db));
  api.use('/dogs', require('./routes/dogs')(db));
  api.use('/dashboard', require('./routes/dashboard')(db));
  api.use('/users', require('./routes/users')(db));
  api.use('/audit', require('./routes/audit')(db));
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  api.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed request body.' });
    if (err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Upload is too large.' });
    if (err.name === 'MulterError') return res.status(400).json({ error: 'Invalid upload.' });
    if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return res.status(409).json({ error: 'This record is linked to other records.' });
    console.error(new Date().toISOString(), req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Something went wrong. The error has been logged.' });
  });
  app.use('/api', api);

  // ---------- Static single-page app ----------
  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: config.isProd ? '1h' : 0 }));
  app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', 'index.html')));
  return app;
}

module.exports = { createApp };
