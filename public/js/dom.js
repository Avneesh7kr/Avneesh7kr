// DOM helpers. All dynamic text goes in via text nodes - never innerHTML - so user data cannot inject markup.
const SVG_NS = 'http://www.w3.org/2000/svg';

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  applyAttrs(el, attrs);
  append(el, children);
  return el;
}

export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  applyAttrs(el, attrs);
  append(el, children);
  return el;
}

function applyAttrs(el, attrs) {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value' && 'value' in el && el.namespaceURI !== SVG_NS) el.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'hidden' || k === 'required' || k === 'multiple') el[k] = !!v;
    else if (k === 'style' || k === 'innerHTML' || k === 'srcdoc') throw new Error('unsafe attribute ' + k);
    else if (k === 'href' && typeof v === 'string' && /^\s*javascript:/i.test(v)) throw new Error('unsafe href');
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clear = (el) => { el.replaceChildren(); return el; };

// ---------- Icons (inline SVG built from path data - static, trusted) ----------
const ICONS = {
  paw: ['M12 13c-2.8 0-5 2.1-5 4.4 0 1.7 1.4 2.6 3 2.6 1 0 1.4-.4 2-.4s1 .4 2 .4c1.6 0 3-.9 3-2.6C17 15.1 14.8 13 12 13z', 'M5.5 12.5a1.9 2.4 0 1 0 0-.1z', 'M18.5 12.5a1.9 2.4 0 1 0 0-.1z', 'M9 8a1.9 2.4 0 1 0 0-.1z', 'M15 8a1.9 2.4 0 1 0 0-.1z'],
  dashboard: ['M3 13h8V3H3z', 'M13 21h8V11h-8z', 'M13 3v6h8V3z', 'M3 21h8v-6H3z'],
  list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  plus: ['M12 5v14', 'M5 12h14'],
  syringe: ['M18 2l4 4', 'M17 7l3-3', 'M19 9L8.7 19.3a2.4 2.4 0 0 1-3.4 0l-.6-.6a2.4 2.4 0 0 1 0-3.4L15 5', 'M9 11l4 4', 'M5 19l-3 3', 'M14 4l6 6'],
  scissors: ['M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M20 4L8.1 15.9', 'M14.5 14.5L20 20', 'M8.1 8.1L12 12'],
  map: ['M9 3L3 6v15l6-3 6 3 6-3V3l-6 3-6-3z', 'M9 3v15', 'M15 6v15'],
  users: ['M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M23 21v-2a4 4 0 0 0-3-3.9', 'M16 3.1a4 4 0 0 1 0 7.8'],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
  key: ['M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'],
  menu: ['M3 12h18', 'M3 6h18', 'M3 18h18'],
  x: ['M18 6L6 18', 'M6 6l12 12'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  bell: ['M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9', 'M13.7 21a2 2 0 0 1-3.4 0'],
  edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'],
  trash: ['M3 6h18', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M10 11v6', 'M14 11v6', 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2'],
  pin: ['M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z', 'M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  camera: ['M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z', 'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  copy: ['M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2z', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'],
  lock: ['M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2z', 'M7 11V7a5 5 0 0 1 10 0v4'],
  chevron: ['M9 18l6-6-6-6'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.3-4.3'],
  table: ['M3 3h18v18H3z', 'M3 9h18', 'M3 15h18', 'M9 3v18'],
  chart: ['M3 3v18h18', 'M7 15v3', 'M11 10v8', 'M15 13v5', 'M19 7v11'],
};
export function icon(name, cls) {
  const svg = s('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: cls });
  for (const d of ICONS[name] || []) svg.append(s('path', { d }));
  return svg;
}

// ---------- Formatting ----------
const nf = new Intl.NumberFormat('en-IN');
export const num = (n) => nf.format(n || 0);
export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
export const pctLabel = (a, b) => (b ? `${pct(a, b)}%` : '—');
export function date(d) {
  if (!d) return '—';
  const x = new Date(d.length === 10 ? d + 'T00:00:00' : d.replace(' ', 'T') + (d.includes('Z') ? '' : 'Z'));
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function dateTime(d) {
  if (!d) return '—';
  const x = new Date(d.includes('T') ? d : d.replace(' ', 'T') + 'Z');
  return x.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1).replace(/_/g, ' ') : '');

export const VACCINE_LABELS = { anti_rabies: 'Anti-rabies (ARV)', dhppil: 'DHPPiL (core canine)', combined: 'Combined incl. rabies', other: 'Other' };

// ---------- Status badges (dot + label, never colour alone) ----------
export function sterBadge(d) {
  return d.sterilized_on ? h('span', { class: 'badge good', title: 'Sterilized on ' + date(d.sterilized_on) }, 'Sterilized')
    : h('span', { class: 'badge warn' }, 'Not sterilized');
}
export function vaccBadge(state, due) {
  if (state === 'current') return h('span', { class: 'badge good', title: due ? 'Booster due ' + date(due) : '' }, 'ARV current');
  if (state === 'overdue') return h('span', { class: 'badge bad', title: due ? 'Was due ' + date(due) : '' }, 'ARV overdue');
  return h('span', { class: 'badge neutral' }, 'Never vaccinated');
}

export function meter(value, total, { target = 70, sm = false } = {}) {
  const p = total ? Math.min(100, (value / total) * 100) : 0;
  const fill = h('span', { class: 'meter-fill' });
  fill.style.width = p + '%';
  const tick = h('span', { class: 'meter-target', title: `Target ${target}%` });
  tick.style.left = `calc(${target}% - 1px)`;
  return h('span', { class: ['meter', sm && 'sm'], role: 'img', 'aria-label': `${Math.round(p)} percent, target ${target} percent` }, fill, tick);
}

// ---------- Toasts ----------
export function toast(message, type = 'ok') {
  const box = document.getElementById('toasts');
  const t = h('div', { class: ['toast', type === 'error' && 'error'] }, message);
  box.append(t);
  setTimeout(() => t.remove(), type === 'error' ? 6000 : 3500);
}

// ---------- Modal ----------
export function modal(title, body, { onClose } = {}) {
  const dlg = h('dialog', { 'aria-label': title },
    h('div', { class: 'modal-head' }, h('h2', null, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('x'))),
    h('div', { class: 'modal-body' }, body));
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

export function confirmDialog(title, message, { danger = true, confirmLabel = 'Confirm' } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const dlg = modal(title, [
      h('p', null, message),
      h('div', { class: 'form-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
        h('button', { class: ['btn', danger ? 'danger' : 'primary'], type: 'button', onclick: () => { result = true; dlg.close(); } }, confirmLabel)),
    ], { onClose: () => resolve(result) });
  });
}

// ---------- Forms ----------
export function field(label, control, { help, full, required } = {}) {
  const id = control.id || (control.id = 'f' + Math.random().toString(36).slice(2, 9));
  return h('div', { class: ['field', full && 'full'] },
    h('label', { for: id, class: required && 'req' }, label), control, help && h('div', { class: 'help' }, help));
}
export function select(name, options, value, attrs = {}) {
  return h('select', { name, ...attrs }, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value ?? '') }, l)));
}
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else out[el.name] = el.value;
  }
  return out;
}
export function errorBox(msg) { return h('div', { class: 'alert error', role: 'alert' }, msg); }

export async function withBusy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; if (btn.textContent !== label) btn.textContent = label; }
}
