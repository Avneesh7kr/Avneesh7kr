import { api, setCsrf, onAuthLost } from './api.js';
import { h, icon, clear, toast } from './dom.js';
import { loginView, changePasswordView } from './views/auth.js';
import { dashboardView } from './views/dashboard.js';
import { dogsView } from './views/dogs.js';
import { dogDetailView } from './views/dog-detail.js';
import { dogFormView } from './views/dog-form.js';
import { locationsView } from './views/locations.js';
import { usersView } from './views/users.js';
import { auditView } from './views/audit.js';

export const state = { user: null };
const RANK = { viewer: 1, officer: 2, admin: 3, super_admin: 4 };
export const can = (role) => state.user && RANK[state.user.role] >= RANK[role];

const routes = [
  { re: /^\/$/, go: () => navigate('/dashboard', true) },
  { re: /^\/dashboard$/, view: dashboardView, nav: 'dashboard' },
  { re: /^\/dogs$/, view: dogsView, nav: 'dogs' },
  { re: /^\/due$/, view: (ctx) => dogsView({ ...ctx, due: true }), nav: 'due' },
  { re: /^\/dogs\/new$/, view: dogFormView, nav: 'new', role: 'officer' },
  { re: /^\/dogs\/(\d+)$/, view: dogDetailView, nav: 'dogs' },
  { re: /^\/dogs\/(\d+)\/edit$/, view: dogFormView, nav: 'dogs', role: 'officer' },
  { re: /^\/locations$/, view: locationsView, nav: 'locations' },
  { re: /^\/users$/, view: usersView, nav: 'users', role: 'admin' },
  { re: /^\/audit$/, view: auditView, nav: 'audit', role: 'admin' },
  { re: /^\/account$/, view: () => changePasswordView({ forced: false }), nav: 'account' },
];

export function navigate(path, replace = false) {
  const target = '#' + path;
  if (replace) history.replaceState(null, '', target); else if (location.hash !== target) { location.hash = target; return; }
  render();
}

export function parseHash() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}

// Updates the query string of the current route without re-rendering.
export function setQuery(query) {
  const { path } = parseHash();
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
  history.replaceState(null, '', '#' + path + (qs ? '?' + qs : ''));
}

const root = document.getElementById('root');
let shell = null;

function navLink(key, href, label, iconName, active) {
  return h('a', { class: ['nav-link', active === key && 'active'], href: '#' + href, 'aria-current': active === key ? 'page' : null }, icon(iconName), label);
}

function buildShell(active) {
  const u = state.user;
  const sidebar = h('nav', { class: 'sidebar', 'aria-label': 'Main' },
    h('a', { class: 'brand', href: '#/dashboard' }, h('span', { class: 'brand-mark' }, icon('paw')),
      h('span', null, h('div', { class: 'brand-name' }, 'Shwan Seva'), h('div', { class: 'brand-sub' }, 'Stray dog ABC & ARV tracker'))),
    navLink('dashboard', '/dashboard', 'Dashboard', 'dashboard', active),
    navLink('dogs', '/dogs', 'Dog register', 'list', active),
    can('officer') && navLink('new', '/dogs/new', 'Register a dog', 'plus', active),
    navLink('due', '/due', 'Vaccinations due', 'bell', active),
    h('div', { class: 'nav-section' }, 'Administration'),
    navLink('locations', '/locations', 'Locations', 'map', active),
    can('admin') && navLink('users', '/users', 'Users', 'users', active),
    can('admin') && navLink('audit', '/audit', 'Audit log', 'shield', active),
    navLink('account', '/account', 'Change password', 'key', active),
    h('div', { class: 'sidebar-foot' },
      h('strong', null, u.full_name),
      h('div', null, u.role_label),
      h('div', null, u.jurisdiction_name, u.jurisdiction_type ? ` (${u.jurisdiction_type.replace(/_/g, ' ').toLowerCase()})` : ''),
      h('button', { class: 'btn sm', type: 'button', onclick: logout }, icon('logout'), 'Sign out')));
  const main = h('main', { class: 'main', id: 'main', tabindex: '-1' });
  const scrim = h('div', { class: 'scrim', hidden: true, onclick: () => toggleMenu(false) });
  const toggleMenu = (open) => { sidebar.classList.toggle('open', open); scrim.hidden = !open; };
  sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) toggleMenu(false); });
  const topbar = h('header', { class: 'topbar' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Open menu', onclick: () => toggleMenu(true) }, icon('menu')),
    h('strong', null, 'Shwan Seva'));
  return { el: h('div', { class: 'shell' }, sidebar, h('div', null, topbar, main), scrim), main };
}

let renderToken = 0;
async function render() {
  const token = ++renderToken;
  if (!state.user) { clear(root).append(loginView({ onLogin: boot })); return; }
  if (state.user.must_change_password) { clear(root).append(changePasswordView({ forced: true, onDone: boot })); return; }
  const { path, query } = parseHash();
  const route = routes.find((r) => r.re.test(path));
  if (!route) return navigate('/dashboard', true);
  if (route.go) return route.go();
  shell = buildShell(route.nav);
  clear(root).append(shell.el);
  if (route.role && !can(route.role)) { shell.main.append(h('div', { class: 'alert error' }, 'You do not have access to this page.')); return; }
  shell.main.append(h('div', { class: 'loading' }, h('span', { class: 'spinner' })));
  try {
    const params = path.match(route.re).slice(1);
    const content = await route.view({ params, query });
    if (token !== renderToken) return;
    clear(shell.main).append(content);
    document.title = (content.dataset?.title ? content.dataset.title + ' · ' : '') + 'Shwan Seva';
    window.scrollTo(0, 0);
  } catch (e) {
    if (token !== renderToken) return;
    clear(shell.main).append(h('div', { class: 'alert error', role: 'alert' }, e.message || 'Could not load this page.'));
  }
}

async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  state.user = null;
  setCsrf(null);
  history.replaceState(null, '', '#/');
  render();
}

async function boot() {
  try {
    const me = await api('/auth/me');
    state.user = me.user;
    setCsrf(me.csrfToken);
  } catch {
    state.user = null;
  }
  render();
}

onAuthLost((reason) => {
  if (reason === 'password') { if (state.user) state.user.must_change_password = true; render(); return; }
  if (state.user) toast('Your session has ended. Please sign in again.', 'error');
  state.user = null;
  render();
});
window.addEventListener('hashchange', render);
export const rerender = render;
boot();
