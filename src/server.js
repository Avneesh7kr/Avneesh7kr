'use strict';
const config = require('./config');
const { openDb } = require('./db');
const { createApp } = require('./app');

const db = openDb(config.dbFile);
const userCount = db.prepare('SELECT COUNT(*) n FROM users').get().n;
if (!userCount) {
  console.warn('\n  No users yet. Run "npm run setup" to load India\'s states and create the first super admin.\n');
}
const app = createApp(db);
const server = app.listen(config.port, config.host, () => {
  console.log(`Shwan Seva running at http://${config.host}:${config.port} (${config.isProd ? 'production' : 'development'})`);
});
server.headersTimeout = 30e3;
server.requestTimeout = 120e3;

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
