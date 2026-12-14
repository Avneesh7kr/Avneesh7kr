import { api } from '../api.js';
import { h, icon, num, field, select, formData, errorBox, toast, modal, confirmDialog } from '../dom.js';
import { crumbs } from './dashboard.js';
import { can, state, navigate, rerender } from '../main.js';

let typeInfo = null;
const typeLabel = (k) => typeInfo?.find((t) => t.key === k)?.label || k;

export async function locationsView({ query }) {
  typeInfo ??= (await api('/locations/types')).types;
  const id = query.id ? Number(query.id) : null;
  const isSuper = state.user.role === 'super_admin';
  let node = null, children, breadcrumb = [];
  if (id) ({ location: node, children, breadcrumb } = await api('/locations/' + id));
  else if (isSuper) children = (await api('/locations/roots')).locations;
  else { navigate('/locations?id=' + state.user.jurisdiction_id, true); return h('div'); }

  const href = (lid) => '#/locations' + (lid ? '?id=' + lid : '');
  const allowed = node ? node.allowed_child_types : ['STATE'];
  const admin = can('admin');

  const list = children.length ? h('ul', { class: 'tree-list' }, children.map((c) => h('li', null,
    h('div', null, h('a', { class: 'cell-main', href: href(c.id) }, c.name), ' ', h('span', { class: 'type-pill' }, c.type_label),
      h('div', { class: 'meta' }, [c.child_count ? `${num(c.child_count)} sub-area${c.child_count === 1 ? '' : 's'}` : 'No sub-areas', c.code && `Code ${c.code}`,
        c.est_dog_population != null && `Est. ${num(c.est_dog_population)} dogs`].filter(Boolean).join(' · '))),
    h('div', { class: 'page-actions' },
      h('a', { class: 'btn sm ghost', href: '#/dashboard?loc=' + c.id }, 'Dashboard'),
      admin && h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Edit ' + c.name, onclick: () => editForm(c) }, icon('edit')),
      admin && c.child_count === 0 && h('button', { class: 'btn sm ghost danger', type: 'button', 'aria-label': 'Delete ' + c.name, onclick: async () => {
        if (!(await confirmDialog(`Delete ${c.name}?`, 'Only empty locations (no sub-areas, dogs or users) can be deleted.', { confirmLabel: 'Delete' }))) return;
        try { await api('/locations/' + c.id, { method: 'DELETE' }); toast('Location deleted.'); rerender(); } catch (e) { toast(e.message, 'error'); }
      } }, icon('trash'))))))
    : h('div', { class: 'empty' }, icon('map'), allowed.length ? 'Nothing added below this level yet.' : 'This is the lowest level of the hierarchy.');

  return h('div', { dataset: { title: 'Locations' } },
    h('div', { class: 'page-head' },
      h('div', null,
        node ? crumbs(breadcrumb, href, isSuper ? 'India' : null) : null,
        h('h1', null, node ? node.name : 'States & Union Territories', ' ', node ? h('span', { class: 'type-pill' }, node.type_label) : null),
        h('div', { class: 'sub' }, node ? [node.code && `Code ${node.code}`, node.est_dog_population != null && `Estimated dog population ${num(node.est_dog_population)}`].filter(Boolean).join(' · ') || 'Administrative hierarchy'
          : 'State › District › City / Nagar Nigam / Tehsil › Zone / Block › Ward / Gram Panchayat › Village › Locality')),
      h('div', { class: 'page-actions' },
        node && admin && h('button', { class: 'btn', type: 'button', onclick: () => editForm(node) }, icon('edit'), 'Edit'),
        admin && allowed.length && (node || isSuper) && h('button', { class: 'btn', type: 'button', onclick: () => importForm(node) }, icon('upload'), 'Import CSV'),
        admin && allowed.length && (node || isSuper) && h('button', { class: 'btn primary', type: 'button', onclick: () => addForm(node, allowed) }, icon('plus'), 'Add'))),
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, `${num(children.length)} ${children.length === 1 ? 'area' : 'areas'} below`)), list));
}

function addForm(parent, allowed) {
  const err = h('div');
  const form = h('form', null, err, h('div', { class: 'form-grid' },
    field('Type', select('type', allowed.map((k) => [k, typeLabel(k)]), allowed[0]), { required: true }),
    field('Name', h('input', { name: 'name', required: true, maxlength: 120, autofocus: true }), { required: true }),
    field('Official code (LGD)', h('input', { name: 'code', maxlength: 40 }), { help: 'Optional but recommended — used to link CSV imports.' }),
    field('Estimated dog population', h('input', { name: 'est_dog_population', type: 'number', min: 0 }), { help: 'Optional. Used to measure coverage against the real population.' })),
  h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Add')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.replaceChildren();
    try { await api('/locations', { method: 'POST', body: { ...formData(form), parent_id: parent?.id ?? null } }); dlg.close(); toast('Location added.'); rerender(); } catch (ex) { err.append(errorBox(ex.message)); }
  });
  const dlg = modal(parent ? `Add under ${parent.name}` : 'Add a State / UT', form);
}

function editForm(loc) {
  const err = h('div');
  const form = h('form', null, err, h('div', { class: 'form-grid' },
    field('Name', h('input', { name: 'name', value: loc.name, required: true, maxlength: 120 }), { required: true }),
    field('Official code (LGD)', h('input', { name: 'code', value: loc.code || '', maxlength: 40 })),
    field('Estimated dog population', h('input', { name: 'est_dog_population', type: 'number', min: 0, value: loc.est_dog_population ?? '' }))),
  h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Save')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.replaceChildren();
    try { await api('/locations/' + loc.id, { method: 'PATCH', body: formData(form) }); dlg.close(); toast('Saved.'); rerender(); } catch (ex) { err.append(errorBox(ex.message)); }
  });
  const dlg = modal(`Edit ${loc.name}`, form);
}

function importForm(parent) {
  const out = h('div');
  const file = h('input', { type: 'file', accept: '.csv,text/csv', required: true });
  const template = 'code,name,type,parent_code,est_dog_population\n' +
    'D-0001,Example District,DISTRICT,,\nNN-0001,Example Nagar Nigam,NAGAR_NIGAM,D-0001,\nW-0001,Ward 1,WARD,NN-0001,120\n' +
    'T-0001,Example Tehsil,TEHSIL,D-0001,\nB-0001,Example Block,BLOCK,T-0001,\nV-0001,Example Village,VILLAGE,B-0001,45\n';
  const tplLink = h('a', { href: URL.createObjectURL(new Blob([template], { type: 'text/csv' })), download: 'locations-template.csv' }, 'Download a template');
  const btn = h('button', { class: 'btn primary', type: 'submit' }, icon('upload'), 'Import');
  const form = h('form', null,
    h('p', { class: 'small' }, `Rows without a parent_code are added directly under ${parent ? parent.name : 'India (as States)'}. Rows can refer to each other's codes, in any order, or to codes already in the system. Existing places (same code, or same name and type under the same parent) are skipped, so re-importing is safe.`),
    h('p', { class: 'small muted' }, 'Types: ', (typeInfo || []).map((t) => t.key).join(', '), '. Common names such as "Municipal Corporation", "Taluka", "Mandal" and "GP" are understood too. ', tplLink, '.'),
    h('p', { class: 'small muted' }, 'Tip: the official lists of villages, wards and local bodies can be downloaded from the Local Government Directory (lgdirectory.gov.in).'),
    field('CSV file', file, { required: true }), out,
    h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close'), btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); out.replaceChildren();
    const f = file.files[0];
    if (!f) return;
    if (f.size > 30 * 1024 * 1024) { out.append(errorBox('File is larger than 30 MB. Split it into parts.')); return; }
    btn.disabled = true;
    try {
      const text = await f.text();
      const r = await api('/locations/import' + (parent ? '?parent_id=' + parent.id : ''), { method: 'POST', body: text, headers: { 'Content-Type': 'text/csv' } });
      out.append(h('div', { class: ['alert', r.error_count ? 'warn' : 'info'] }, `Created ${num(r.created)}, skipped ${num(r.skipped)} existing, ${num(r.error_count)} problem row(s).`));
      if (r.errors.length) out.append(h('pre', { class: 'json' }, r.errors.join('\n')));
      if (r.created) dlg.addEventListener('close', rerender, { once: true });
    } catch (ex) { out.append(errorBox(ex.message)); } finally { btn.disabled = false; }
  });
  const dlg = modal('Import locations from CSV', form);
}
