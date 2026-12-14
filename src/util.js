'use strict';
const { z } = require('zod');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const issue = r.error.issues[0];
    const field = issue.path.join('.');
    throw new HttpError(400, field ? `${field}: ${issue.message}` : issue.message);
  }
  return r.data;
}

// Dates are handled as India Standard Time calendar days (YYYY-MM-DD).
const TZ = 'Asia/Kolkata';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
function addDays(ymd, days) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function addMonths(ymd, months) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

const isRealDate = (s) => {
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const dateStr = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date (YYYY-MM-DD)')
  .refine(isRealDate, 'is not a valid date');
const pastDate = () => dateStr().refine((s) => s <= today(), 'cannot be in the future')
  .refine((s) => s >= '2000-01-01', 'is too far in the past');
// Optional text: trims, turns '' into null, caps length, strips control characters.
const optText = (max = 200) => z.preprocess(
  (v) => (v === undefined || v === null ? null : String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() || null),
  z.string().max(max).nullable());
const reqText = (max = 200) => z.preprocess(
  (v) => (v === undefined || v === null ? '' : String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()),
  z.string().min(1, 'is required').max(max));
const optDate = () => z.preprocess((v) => (v === '' || v === undefined ? null : v), dateStr().nullable());
const optNum = (schema) => z.preprocess((v) => (v === '' || v === undefined || v === null ? null : Number(v)), schema.nullable());
const bool = () => z.preprocess((v) => v === true || v === 1 || v === '1' || v === 'true' || v === 'on', z.boolean());
const id = () => z.coerce.number().int().positive();

// Protect CSV exports against spreadsheet formula injection.
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

module.exports = { HttpError, parse, today, addDays, addMonths, dateStr, pastDate, optText, reqText, optDate, optNum, bool, id, csvCell, z };
