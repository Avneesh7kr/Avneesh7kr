'use strict';
const path = require('node:path');

const env = process.env;
const isProd = env.NODE_ENV === 'production';

module.exports = {
  isProd,
  port: Number(env.PORT) || 3000,
  host: env.HOST || '127.0.0.1',
  dbFile: env.DB_FILE || path.join(__dirname, '..', 'data', 'app.db'),
  uploadDir: env.UPLOAD_DIR || path.join(__dirname, '..', 'data', 'uploads'),
  // Set TRUST_PROXY=1 when running behind nginx / a load balancer so client IPs are correct.
  trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) || env.TRUST_PROXY : false,
  // Secure cookies are on in production; force with COOKIE_SECURE=1 when serving over HTTPS elsewhere.
  secureCookies: isProd || env.COOKIE_SECURE === '1',
  sessionIdleMinutes: Number(env.SESSION_IDLE_MINUTES) || 120,
  sessionAbsoluteHours: Number(env.SESSION_ABSOLUTE_HOURS) || 12,
  loginRateLimit: Number(env.LOGIN_RATE_LIMIT) || 20, // sign-in attempts per IP per 15 minutes
  maxFailedLogins: 5,
  lockoutMinutes: 15,
  maxPhotoBytes: 4 * 1024 * 1024,
  maxImportBytes: 30 * 1024 * 1024,
  publicStats: env.PUBLIC_STATS !== '0',
};
