// Cascading location picker: State > District > Nagar Nigam / Tehsil > Ward / Village ...
// Starts at the user's jurisdiction; includes a search box to jump straight to any place.
import { api } from '../api.js';
import { h, icon } from '../dom.js';

export function locationPicker({ value = null, onChange, allowAny = true, requireLeaf = false, label = 'Location' } = {}) {
  let chain = []; // selected ids from the root down
  let roots = [];
  const levels = h('div', { class: 'loc-levels' });
  const results = h('div', { class: 'loc-results', hidden: true, role: 'listbox' });
  const search = h('input', { type: 'search', placeholder: 'Search a district, nagar nigam, ward or village…', 'aria-label': 'Search locations', autocomplete: 'off' });
  const el = h('div', { class: 'loc-picker' }, h('div', { class: 'loc-search' }, search, results), levels);
  const childCache = new Map();

  const getChildren = async (id) => {
    if (!childCache.has(id)) childCache.set(id, api(`/locations/${id}/children`).then((r) => r.locations));
    return childCache.get(id);
  };

  async function draw() {
    const frag = [];
    const lists = [roots];
    for (const id of chain) lists.push(await getChildren(id));
    lists.forEach((list, i) => {
      if (!list.length) return;
      const types = [...new Set(list.map((l) => l.type_label))];
      const sel = h('select', { 'aria-label': `${label} level ${i + 1}` },
        h('option', { value: '' }, allowAny || i > 0 ? (i === 0 ? `All (${types.join(' / ')})` : `Any ${types.join(' / ')}`) : `Choose ${types.join(' / ')}`),
        list.map((l) => h('option', { value: l.id, selected: chain[i] === l.id }, l.name + (types.length > 1 ? ` (${l.type_label})` : ''))));
      sel.addEventListener('change', () => {
        chain = chain.slice(0, i);
        if (sel.value) chain.push(Number(sel.value));
        draw();
        emit();
      });
      frag.push(sel);
    });
    levels.replaceChildren(...frag);
  }

  function emit() { onChange?.(picker.value); }

  const picker = {
    el,
    get value() { return chain.length ? chain[chain.length - 1] : null; },
    async set(id) {
      if (!id) { chain = roots.length === 1 && !allowAny ? [roots[0].id] : []; await draw(); return; }
      const r = await api(`/locations/${id}`);
      chain = r.breadcrumb.map((b) => b.id);
      await draw();
    },
    async isLeafOk() {
      if (!requireLeaf || !picker.value) return !!picker.value || !requireLeaf;
      return true;
    },
  };

  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    const q = search.value.trim();
    if (q.length < 2) { results.hidden = true; return; }
    timer = setTimeout(async () => {
      const r = await api('/locations/search', { query: { q } }).catch(() => ({ locations: [] }));
      results.replaceChildren(...(r.locations.length ? r.locations.map((l) => h('button', { type: 'button', role: 'option', onclick: async () => {
        results.hidden = true; search.value = '';
        await picker.set(l.id); emit();
      } }, h('span', null, l.name, ' ', h('span', { class: 'type-pill' }, l.type_label)), h('small', null, l.label)))
        : [h('button', { type: 'button', disabled: true }, 'No matching places')]));
      results.hidden = false;
    }, 220);
  });
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') results.hidden = true; });
  document.addEventListener('click', (e) => { if (!el.contains(e.target)) results.hidden = true; });

  picker.ready = (async () => {
    roots = (await api('/locations/roots')).locations;
    if (value) await picker.set(value);
    else { if (roots.length === 1) chain = [roots[0].id]; await draw(); }
  })();
  return picker;
}
export { icon };
