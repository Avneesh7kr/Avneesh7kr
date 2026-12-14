import { api, setCsrf } from '../api.js';
import { h, icon, num, field, errorBox, toast, formData } from '../dom.js';
import { state } from '../main.js';

function heroPaw() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('class', 'hero-paw');
  svg.setAttribute('aria-hidden', 'true');
  for (const [cx, cy, rx, ry] of [[16, 20.5, 5.5, 4.6], [9.3, 14.2, 2.3, 2.9], [22.7, 14.2, 2.3, 2.9], [13, 9.6, 2.2, 2.8], [19, 9.6, 2.2, 2.8]]) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    Object.entries({ cx, cy, rx, ry, fill: '#fff' }).forEach(([k, v]) => e.setAttribute(k, v));
    svg.append(e);
  }
  return svg;
}

export function loginView({ onLogin }) {
  const stats = h('div', { class: 'hero-stats' },
    h('div', null, h('b', null, '—'), h('span', null, 'Dogs registered')),
    h('div', null, h('b', null, '—'), h('span', null, 'Sterilized')),
    h('div', null, h('b', null, '—'), h('span', null, 'Rabies-protected')));
  api('/public/summary').then((d) => {
    const vals = [d.totals.dogs, d.totals.sterilized, d.totals.vaccinated];
    stats.querySelectorAll('b').forEach((b, i) => { b.textContent = num(vals[i]); });
  }).catch(() => { stats.hidden = true; });

  const err = h('div');
  const user = h('input', { name: 'username', autocomplete: 'username', required: true, autofocus: true, maxlength: 64, autocapitalize: 'none', spellcheck: 'false' });
  const pass = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true, maxlength: 200 });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  const form = h('form', { novalidate: false }, err, field('Username', user), field('Password', pass), btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.replaceChildren();
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const r = await api('/auth/login', { method: 'POST', body: formData(form) });
      setCsrf(r.csrfToken);
      await onLogin();
    } catch (ex) {
      err.replaceChildren(errorBox(ex.message));
      pass.value = '';
      pass.focus();
    } finally { btn.disabled = false; btn.textContent = 'Sign in'; }
  });

  return h('div', { class: 'login' },
    h('section', { class: 'login-hero' },
      heroPaw(),
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, icon('paw')),
        h('span', null, h('div', { class: 'brand-name' }, 'Shwan Seva'), h('div', { class: 'brand-sub' }, 'Stray dog ABC & ARV tracker'))),
      h('div', null,
        h('h1', null, 'Humane, accountable dog population management.'),
        h('p', null, 'One register for every community dog — sterilization under the Animal Birth Control programme and anti-rabies vaccination — tracked from state and district down to every nagar nigam ward and village.')),
      h('div', null, h('div', { class: 'small', hidden: false }, 'Across all reporting areas'), stats)),
    h('section', { class: 'login-panel' },
      h('div', { class: 'login-box' },
        h('h2', null, 'Sign in'),
        h('div', { class: 'sub' }, 'For authorised officials, veterinarians and partner NGOs.'),
        form,
        h('div', { class: 'login-note' }, icon('lock'), 'Accounts are created by your administrator. Repeated failed attempts lock the account for 15 minutes. All actions are recorded in an audit log.'))));
}

export function changePasswordView({ forced, onDone }) {
  const err = h('div');
  const cur = h('input', { name: 'current_password', type: 'password', autocomplete: 'current-password', required: true });
  const nw = h('input', { name: 'new_password', type: 'password', autocomplete: 'new-password', required: true, minlength: 10 });
  const nw2 = h('input', { name: 'confirm', type: 'password', autocomplete: 'new-password', required: true, minlength: 10 });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Change password');
  const form = h('form', null, err,
    h('div', { class: 'form-grid' },
      field(forced ? 'Temporary password' : 'Current password', cur, { full: true, required: true }),
      field('New password', nw, { required: true, help: 'At least 10 characters, with letters and numbers.' }),
      field('Repeat new password', nw2, { required: true })),
    h('div', { class: 'form-actions' }, btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.replaceChildren();
    if (nw.value !== nw2.value) { err.append(errorBox('The two new passwords do not match.')); return; }
    btn.disabled = true;
    try {
      await api('/auth/change-password', { method: 'POST', body: { current_password: cur.value, new_password: nw.value } });
      toast('Password changed. Other sessions have been signed out.');
      form.reset();
      if (forced) { state.user.must_change_password = false; onDone?.(); }
    } catch (ex) { err.append(errorBox(ex.message)); } finally { btn.disabled = false; }
  });

  const card = h('div', { class: 'card' }, form);
  if (forced) {
    return h('div', { class: 'login-panel' }, h('div', { class: 'login-box' },
      h('h2', null, 'Choose a new password'),
      h('div', { class: 'sub' }, `Welcome, ${state.user.full_name}. For security, replace your temporary password before continuing.`), card,
      h('p', { class: 'small muted mt' }, 'Not you? ', h('a', { href: '#/', onclick: async (e) => {
        e.preventDefault();
        await api('/auth/logout', { method: 'POST' }).catch(() => {});
        state.user = null; onDone?.();
      } }, 'Sign out'))));
  }
  return h('div', { dataset: { title: 'Change password' } },
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Change password'), h('div', { class: 'sub' }, `Signed in as ${state.user.username}`))),
    h('div', { class: 'grid' }, card));
}
