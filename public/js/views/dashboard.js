import { api, buildUrl } from '../api.js';
import { h, icon, num, pct, pctLabel, meter, date, cap } from '../dom.js';
import { trendChart } from '../components/trend-chart.js';
import { locationPicker } from '../components/location-picker.js';
import { navigate, state } from '../main.js';

const TARGET = 70; // WHO / AWBI guidance: >=70% sterilization and vaccination coverage

export function crumbs(breadcrumb, hrefFor, rootLabel) {
  const items = [];
  if (rootLabel) items.push(h('a', { href: hrefFor(null) }, rootLabel));
  breadcrumb.forEach((b, i) => {
    if (items.length) items.push(h('span', { class: 'sep', 'aria-hidden': 'true' }, '›'));
    items.push(i === breadcrumb.length - 1 ? h('span', { class: 'current', 'aria-current': 'page' }, b.name) : h('a', { href: hrefFor(b.id) }, b.name));
  });
  return h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, items);
}

function kpi(label, value, foot, extra) {
  return h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, label), h('div', { class: 'kpi-value' }, value), extra, foot && h('div', { class: 'kpi-foot' }, foot));
}

export async function dashboardView({ query }) {
  const loc = query.loc ? Number(query.loc) : null;
  const d = await api('/dashboard', { query: { location_id: loc } });
  const t = d.totals;
  const href = (id) => '#/dashboard' + (id ? '?loc=' + id : '');
  const denomNote = d.node.est_dog_population ? `Estimated dog population: ${num(d.node.est_dog_population)}` : null;

  // ---------- Head ----------
  const picker = locationPicker({ value: loc, onChange: (id) => navigate('/dashboard' + (id ? '?loc=' + id : '')) });
  const jump = h('details', { class: 'jump' }, h('summary', null, 'Jump to another place'), h('div', { class: 'card' }, picker.el));
  const head = h('div', { class: 'page-head' },
    h('div', null,
      d.node.id ? crumbs(d.breadcrumb, href, state.user.role === 'super_admin' ? 'India' : null) : null,
      h('h1', null, d.node.name, ' ', h('span', { class: 'type-pill' }, d.node.type_label)),
      h('div', { class: 'sub' }, 'Active community dogs on the register in this area and everything below it.')),
    h('div', { class: 'page-actions' },
      h('a', { class: 'btn', href: '#/dogs' + (loc ? '?loc=' + loc : '') }, icon('list'), 'View dogs'),
      h('a', { class: 'btn', href: buildUrl('/dogs/export.csv', { location_id: loc }), download: '' }, icon('download'), 'Export CSV'),
      h('button', { class: 'btn', type: 'button', onclick: () => window.print() }, 'Print')));

  // ---------- KPIs ----------
  const sterPct = pct(t.sterilized, t.dogs);
  const vaccPct = pct(t.vaccinated, t.dogs);
  const kpis = h('div', { class: 'kpis' },
    kpi('Dogs registered', num(t.dogs), denomNote || `${num(t.females)} female · ${num(t.dogs - t.females)} male/unknown`),
    kpi(h('span', null, icon('scissors'), ' Sterilized'), h('span', null, `${sterPct}%`),
      `${num(t.sterilized)} of ${num(t.dogs)} · target ${TARGET}%`, meter(t.sterilized, t.dogs, { target: TARGET })),
    kpi('Females sterilized', pctLabel(t.females_sterilized, t.females), `${num(t.females_sterilized)} of ${num(t.females)} females`,
      meter(t.females_sterilized, t.females, { target: TARGET })),
    kpi(h('span', null, icon('syringe'), ' Rabies-protected'), `${vaccPct}%`, `${num(t.vaccinated)} with a current anti-rabies dose`, meter(t.vaccinated, t.dogs, { target: TARGET })),
    kpi('Booster overdue', h('a', { href: '#/due?vaccination=overdue' + (loc ? '&loc=' + loc : '') }, num(t.overdue)), `${num(t.due_soon)} more due in the next 30 days`),
    kpi('Never vaccinated', h('a', { href: '#/dogs?vaccination=never' + (loc ? '&loc=' + loc : '') }, num(t.never_vaccinated)), 'No anti-rabies dose on record'));

  // ---------- Breakdown table ----------
  let sortKey = 'name', sortDir = 1;
  const tbody = h('tbody');
  const rows = d.children.map((c) => ({ ...c, sterPct: c.dogs ? c.sterilized / c.dogs : -1, vaccPct: c.dogs ? c.vaccinated / c.dogs : -1 }));
  const drawRows = () => {
    rows.sort((a, b) => (typeof a[sortKey] === 'string' ? a[sortKey].localeCompare(b[sortKey]) : a[sortKey] - b[sortKey]) * sortDir);
    tbody.replaceChildren(...rows.map((c) => h('tr', null,
      h('td', null, h('a', { class: 'cell-main', href: href(c.id) }, c.name), h('div', { class: 'cell-sub' }, c.type_label, c.child_count ? ` · ${c.child_count} sub-area${c.child_count === 1 ? '' : 's'}` : '')),
      h('td', { class: 'num' }, num(c.dogs), c.est_dog_population ? h('div', { class: 'cell-sub' }, `est. ${num(c.est_dog_population)}`) : null),
      h('td', null, c.dogs ? h('span', { class: 'cov' }, meter(c.sterilized, c.dogs, { sm: true }), pctLabel(c.sterilized, c.dogs)) : h('span', { class: 'muted' }, '—')),
      h('td', null, c.dogs ? h('span', { class: 'cov' }, meter(c.vaccinated, c.dogs, { sm: true }), pctLabel(c.vaccinated, c.dogs)) : h('span', { class: 'muted' }, '—')),
      h('td', { class: 'num' }, c.overdue ? h('span', { class: 'badge bad' }, num(c.overdue)) : '0'))));
  };
  const th = (label, key, cls) => {
    const el = h('th', { class: ['sortable', cls], scope: 'col', tabindex: 0, 'aria-sort': sortKey === key ? (sortDir > 0 ? 'ascending' : 'descending') : 'none' }, label);
    const go = () => { sortDir = sortKey === key ? -sortDir : (key === 'name' ? 1 : -1); sortKey = key; drawRows();
      el.parentElement.querySelectorAll('th').forEach((x) => x.setAttribute('aria-sort', 'none')); el.setAttribute('aria-sort', sortDir > 0 ? 'ascending' : 'descending'); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    return el;
  };
  drawRows();
  const childType = [...new Set(d.children.map((c) => c.type_label))].join(' / ') || 'sub-area';
  const breakdown = h('div', { class: 'card' },
    h('div', { class: 'card-head' },
      h('div', null, h('h2', null, `Coverage by ${childType}`), h('div', { class: 'hint' }, `Click a name to drill down. Tick on each bar marks the ${TARGET}% target.`))),
    d.children.length
      ? h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, th('Area', 'name'), th('Dogs', 'dogs', 'num'), th('Sterilized', 'sterPct'), th('ARV current', 'vaccPct'), th('Overdue', 'overdue', 'num'))),
        tbody))
      : h('div', { class: 'empty' }, icon('map'), 'This is the lowest level — no sub-areas below it.'),
    d.direct_at_node ? h('p', { class: 'small muted' }, `${num(d.direct_at_node)} dog(s) are recorded directly at ${d.node.name} without a more specific area.`) : null);

  // ---------- Recent activity ----------
  const activity = h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Recent records')),
    d.recent.length ? h('ul', { class: 'activity' }, d.recent.map((r) => h('li', null,
      h('span', { class: ['dot', r.kind === 'sterilization' ? 's1' : 's2'] }, icon(r.kind === 'sterilization' ? 'scissors' : 'syringe')),
      h('div', null,
        h('div', { class: 'what' }, h('a', { href: '#/dogs/' + r.dog_id }, r.dog_name || r.dog_code), ' — ',
          r.kind === 'sterilization' ? 'sterilized' : `${cap(r.detail).replace('Anti rabies', 'anti-rabies')} vaccine`),
        h('div', { class: 'when' }, `${date(r.date)} · ${r.location_name}`)))))
      : h('div', { class: 'empty' }, 'No records yet.'));

  return h('div', { dataset: { title: 'Dashboard' } }, head, jump, kpis,
    h('div', { class: 'grid grid-main' }, h('div', { class: 'stack' }, trendChart(d.trend), breakdown), h('div', { class: 'stack' }, activity, guidanceCard())));
}

function guidanceCard() {
  return h('div', { class: 'card' }, h('h2', null, 'Programme targets'),
    h('p', { class: 'small muted' }, 'Sterilizing and vaccinating at least 70% of the community dogs in an area, and keeping them there, is what stabilises the population and interrupts rabies transmission.'),
    h('ul', { class: 'small muted' },
      h('li', null, 'Sterilized dogs are ear-notched and returned to the same area they were caught from (ABC Rules, 2023).'),
      h('li', null, 'Anti-rabies boosters are due 12 months after the last dose.')));
}
