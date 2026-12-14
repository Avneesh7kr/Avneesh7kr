import { api, buildUrl } from '../api.js';
import { h, icon, num, date, select, field, sterBadge, vaccBadge, cap } from '../dom.js';
import { locationPicker } from '../components/location-picker.js';
import { can, setQuery, navigate } from '../main.js';

export async function dogsView({ query, due = false }) {
  const f = {
    loc: query.loc || '', q: query.q || '', status: query.status ?? 'active', sterilized: query.sterilized || '', sex: query.sex || '',
    vaccination: query.vaccination || (due ? 'overdue' : ''), page: Number(query.page) || 1,
  };
  if (f.status === 'all') f.status = '';
  const results = h('div');
  const summary = h('div', { class: 'muted small' });
  const exportLink = h('a', { class: 'btn', download: '' }, icon('download'), 'Export CSV');

  const apiQuery = () => ({ location_id: f.loc, q: f.q, status: f.status, sterilized: f.sterilized, sex: f.sex, vaccination: f.vaccination });

  async function load() {
    setQuery({ ...f, page: f.page > 1 ? f.page : '', status: f.status === 'active' ? '' : f.status || 'all' });
    exportLink.href = buildUrl('/dogs/export.csv', apiQuery());
    results.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' })));
    try {
      const r = await api('/dogs', { query: { ...apiQuery(), page: f.page, page_size: 25 } });
      summary.textContent = `${num(r.total)} dog${r.total === 1 ? '' : 's'} found`;
      results.replaceChildren(renderTable(r));
    } catch (e) {
      results.replaceChildren(h('div', { class: 'alert error' }, e.message));
    }
  }

  function renderTable(r) {
    if (!r.dogs.length) {
      return h('div', { class: 'empty' }, icon('paw'), due ? 'No dogs in this list. Well done!' : 'No dogs match these filters.',
        can('officer') && !due ? h('div', null, h('a', { class: 'btn primary', href: '#/dogs/new' }, icon('plus'), 'Register a dog')) : null);
    }
    const pages = Math.ceil(r.total / r.page_size);
    return h('div', null,
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Dog'), h('th', null, 'Sex / age'), h('th', null, 'Location'), h('th', null, 'Sterilization'),
          h('th', null, 'Anti-rabies'), h('th', null, due ? 'Booster due' : 'Updated'))),
        h('tbody', null, r.dogs.map((d) => {
          const tr = h('tr', { class: 'clickable' },
            h('td', null, h('a', { class: 'cell-main', href: '#/dogs/' + d.id }, d.name || d.color || 'Unnamed'),
              h('div', { class: 'cell-sub mono' }, d.dog_code, d.tag_number ? ` · Tag ${d.tag_number}` : '')),
            h('td', null, cap(d.sex), h('div', { class: 'cell-sub' }, cap(d.age_group), d.status !== 'active' ? ` · ${cap(d.status)}` : '')),
            h('td', null, d.location_name, h('div', { class: 'cell-sub' }, d.location_type_label, d.locality ? ` · ${d.locality}` : '')),
            h('td', null, sterBadge(d), d.sterilized_on ? h('div', { class: 'cell-sub' }, date(d.sterilized_on)) : null),
            h('td', null, vaccBadge(d.vaccination_state, d.arv_next_due), d.arv_last_date ? h('div', { class: 'cell-sub' }, 'Last ' + date(d.arv_last_date)) : null),
            h('td', { class: 'nowrap' }, due ? date(d.arv_next_due) : date(d.updated_at)));
          tr.addEventListener('click', (e) => { if (!e.target.closest('a')) navigate('/dogs/' + d.id); });
          return tr;
        })))),
      pages > 1 ? h('div', { class: 'pager' },
        h('span', null, `Page ${r.page} of ${num(pages)}`),
        h('div', { class: 'page-actions' },
          h('button', { class: 'btn sm', type: 'button', disabled: r.page <= 1, onclick: () => { f.page--; load(); } }, 'Previous'),
          h('button', { class: 'btn sm', type: 'button', disabled: r.page >= pages, onclick: () => { f.page++; load(); } }, 'Next'))) : null);
  }

  // ---------- Filters ----------
  const picker = locationPicker({ value: f.loc ? Number(f.loc) : null, onChange: (id) => { f.loc = id || ''; f.page = 1; load(); } });
  const search = h('input', { type: 'search', value: f.q, placeholder: 'Dog ID, tag, name, colour, locality…', maxlength: 60 });
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.q = search.value.trim(); f.page = 1; load(); }, 300); });
  const bind = (el, key) => { el.addEventListener('change', () => { f[key] = el.value; f.page = 1; load(); }); return el; };

  const filters = h('div', { class: 'card' },
    h('div', { class: 'filters' },
      Object.assign(field('Search', search), { className: 'field grow' }),
      field('Status', bind(select('status', [['active', 'Active'], ['', 'All statuses'], ['deceased', 'Deceased'], ['relocated', 'Relocated'], ['adopted', 'Adopted'], ['missing', 'Missing']], f.status), 'status')),
      !due && field('Sterilization', bind(select('sterilized', [['', 'Any'], ['yes', 'Sterilized'], ['no', 'Not sterilized']], f.sterilized), 'sterilized')),
      !due && field('Anti-rabies', bind(select('vaccination', [['', 'Any'], ['current', 'Current'], ['due_soon', 'Due in 30 days'], ['overdue', 'Overdue'], ['never', 'Never vaccinated']], f.vaccination), 'vaccination')),
      field('Sex', bind(select('sex', [['', 'Any'], ['female', 'Female'], ['male', 'Male'], ['unknown', 'Unknown']], f.sex), 'sex'))),
    h('div', { class: 'label' }, 'Area'), picker.el);

  const tabs = due ? h('div', { class: 'tabs' }, [['overdue', 'Overdue'], ['due_soon', 'Due in next 30 days'], ['never', 'Never vaccinated']].map(([k, l]) => {
    const a = h('a', { href: '#', class: f.vaccination === k ? 'on' : null }, l);
    a.addEventListener('click', (e) => { e.preventDefault(); f.vaccination = k; f.page = 1; a.parentElement.querySelectorAll('a').forEach((x) => x.classList.toggle('on', x === a)); load(); });
    return a;
  })) : null;

  load();
  return h('div', { dataset: { title: due ? 'Vaccinations due' : 'Dog register' } },
    h('div', { class: 'page-head' },
      h('div', null, h('h1', null, due ? 'Anti-rabies vaccinations due' : 'Dog register'),
        h('div', { class: 'sub' }, due ? 'Dogs whose yearly booster is overdue or coming up — plan your vaccination drives from here.' : 'Every community dog recorded in your area.')),
      h('div', { class: 'page-actions' }, exportLink, can('officer') && h('a', { class: 'btn primary', href: '#/dogs/new' }, icon('plus'), 'Register a dog'))),
    filters, h('div', { class: 'card' }, tabs, h('div', { class: 'card-head' }, summary), results));
}
