import { api } from '../api.js';
import { h, num, dateTime, select, field, cap } from '../dom.js';
import { setQuery } from '../main.js';

export async function auditView({ query }) {
  const f = { action: query.action || '', entity: query.entity || '', user: query.user || '', page: Number(query.page) || 1 };
  const body = h('div');

  async function load() {
    setQuery({ ...f, page: f.page > 1 ? f.page : '' });
    const r = await api('/audit', { query: f });
    const pages = Math.ceil(r.total / r.page_size) || 1;
    body.replaceChildren(
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['When', 'User', 'Action', 'Record', 'IP', 'Details'].map((x) => h('th', null, x)))),
        h('tbody', null, r.entries.map((e) => h('tr', null,
          h('td', { class: 'nowrap small' }, dateTime(e.at)),
          h('td', null, e.username || '—'),
          h('td', null, h('span', { class: ['badge', /fail|lock|delete/.test(e.action) ? 'bad' : 'neutral'] }, cap(e.action))),
          h('td', null, e.entity ? `${cap(e.entity)}${e.entity_id ? ' #' + e.entity_id : ''}` : '—'),
          h('td', { class: 'mono small' }, e.ip || ''),
          h('td', null, e.details ? h('details', null, h('summary', { class: 'small' }, 'View'), h('pre', { class: 'json' }, JSON.stringify(e.details, null, 2))) : '')))))),
      h('div', { class: 'pager' }, h('span', null, `${num(r.total)} entries · page ${r.page} of ${num(pages)}`),
        h('div', { class: 'page-actions' },
          h('button', { class: 'btn sm', type: 'button', disabled: f.page <= 1, onclick: () => { f.page--; load(); } }, 'Previous'),
          h('button', { class: 'btn sm', type: 'button', disabled: f.page >= pages, onclick: () => { f.page++; load(); } }, 'Next'))));
  }
  const bind = (el, k) => { el.addEventListener('change', () => { f[k] = el.value.trim(); f.page = 1; load(); }); return el; };
  await load();
  return h('div', { dataset: { title: 'Audit log' } },
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Audit log'),
      h('div', { class: 'sub' }, 'Every sign-in, change, deletion and export — append-only and cannot be edited.'))),
    h('div', { class: 'card' }, h('div', { class: 'filters' },
      field('Action', bind(select('action', [['', 'All'], ['create', 'Create'], ['update', 'Update'], ['delete', 'Delete'], ['login', 'Sign-in'], ['login_failed', 'Failed sign-in'], ['account_locked', 'Account locked'], ['export', 'Export'], ['import', 'Import'], ['password_reset', 'Password reset'], ['photo_upload', 'Photo upload']], f.action), 'action')),
      field('Record type', bind(select('entity', [['', 'All'], ['dog', 'Dog'], ['sterilization', 'Sterilization'], ['vaccination', 'Vaccination'], ['location', 'Location'], ['user', 'User']], f.entity), 'entity')),
      field('Username', bind(h('input', { value: f.user, maxlength: 64 }), 'user'))),
    body));
}
