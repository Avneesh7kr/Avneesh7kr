// Grouped monthly bar chart: two series (sterilizations, anti-rabies vaccinations).
// One y-axis, rounded data-ends on the baseline, 2px gap between adjacent bars, hover/focus tooltip,
// legend + a table view so values never depend on colour or hover alone.
import { h, s, num, icon } from '../dom.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m) => MONTHS[Number(m.slice(5, 7)) - 1] + (m.slice(5, 7) === '01' ? ' ’' + m.slice(2, 4) : '');
const monthLong = (m) => MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4);

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

// Path for a bar with 4px rounded top corners and a square base on the baseline.
function barPath(x, y, w, hgt, r = 4) {
  if (hgt <= 0) return '';
  const rr = Math.min(r, w / 2, hgt);
  return `M${x},${y + hgt}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt}Z`;
}

export function trendChart(data) {
  const series = [
    { key: 'sterilizations', label: 'Sterilizations', cls: 's1' },
    { key: 'vaccinations', label: 'Anti-rabies vaccinations', cls: 's2' },
  ];
  const W = 720, H = 240, M = { t: 12, r: 8, b: 26, l: 40 };
  const iw = W - M.l - M.r, ih = H - M.t - M.b;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((x) => d[x.key]))));
  const y = (v) => M.t + ih - (v / max) * ih;
  const band = iw / data.length;
  const gap = 2;
  const bw = Math.max(3, Math.min(18, (band * 0.62 - gap) / 2));

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Monthly sterilizations and anti-rabies vaccinations over the last 12 months' });
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i, yy = y(v);
    if (i > 0) svg.append(s('line', { class: 'gridline', x1: M.l, x2: W - M.r, y1: yy, y2: yy }));
    svg.append(s('text', { class: 'tick', x: M.l - 8, y: yy + 4, 'text-anchor': 'end' }, num(v)));
  }
  const wrap = h('div', { class: 'chart' });
  const tip = h('div', { class: 'tooltip', hidden: true });

  data.forEach((d, i) => {
    const cx = M.l + band * i + band / 2;
    const x0 = cx - bw - gap / 2;
    series.forEach((ser, j) => {
      const v = d[ser.key];
      const yy = y(v);
      svg.append(s('path', { class: 'bar-' + ser.cls, d: barPath(x0 + j * (bw + gap), yy, bw, M.t + ih - yy) }));
    });
    svg.append(s('text', { class: 'tick', x: cx, y: H - 8, 'text-anchor': 'middle' }, monthLabel(d.month)));
    const hit = s('rect', { class: 'hit', x: M.l + band * i, y: M.t, width: band, height: ih, tabindex: 0,
      'aria-label': `${monthLong(d.month)}: ${d.sterilizations} sterilizations, ${d.vaccinations} vaccinations` });
    const show = () => {
      tip.replaceChildren(h('div', { class: 't-title' }, monthLong(d.month)),
        ...series.map((ser) => h('div', { class: 't-row' }, h('span', { class: 'key ' + ser.cls }), h('b', null, num(d[ser.key])), ser.label)));
      tip.hidden = false;
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / W;
      tip.style.left = Math.min(Math.max(cx * scale, 90), rect.width - 90) + 'px';
      tip.style.top = (y(Math.max(d.sterilizations, d.vaccinations)) * scale - 8) + 'px';
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('focus', show);
    hit.addEventListener('pointerleave', () => { tip.hidden = true; });
    hit.addEventListener('blur', () => { tip.hidden = true; });
    svg.append(hit);
  });
  svg.append(s('line', { class: 'baseline', x1: M.l, x2: W - M.r, y1: M.t + ih, y2: M.t + ih }));
  wrap.append(svg, tip);

  const table = h('div', { class: 'table-wrap', hidden: true }, h('table', null,
    h('thead', null, h('tr', null, h('th', null, 'Month'), ...series.map((x) => h('th', { class: 'num' }, x.label)))),
    h('tbody', null, data.map((d) => h('tr', null, h('td', null, monthLong(d.month)), ...series.map((x) => h('td', { class: 'num' }, num(d[x.key]))))))));

  const chartBtn = h('button', { type: 'button', class: 'on', 'aria-pressed': 'true' }, 'Chart');
  const tableBtn = h('button', { type: 'button', 'aria-pressed': 'false' }, 'Table');
  const setMode = (t) => {
    wrap.hidden = t; table.hidden = !t;
    chartBtn.classList.toggle('on', !t); tableBtn.classList.toggle('on', t);
    chartBtn.setAttribute('aria-pressed', String(!t)); tableBtn.setAttribute('aria-pressed', String(t));
  };
  chartBtn.onclick = () => setMode(false);
  tableBtn.onclick = () => setMode(true);

  const total = (k) => data.reduce((a, d) => a + d[k], 0);
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' },
      h('div', null, h('h2', null, 'Monthly activity'), h('div', { class: 'hint' },
        `Last 12 months: ${num(total('sterilizations'))} sterilizations · ${num(total('vaccinations'))} anti-rabies doses`)),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'View as' }, chartBtn, tableBtn)),
    h('div', { class: 'legend' }, series.map((x) => h('span', null, h('i', { class: x.cls }), x.label))),
    wrap, table);
}
export { icon };
