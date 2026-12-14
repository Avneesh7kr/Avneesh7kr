import { api } from '../api.js';
import { h, icon, dateTime, field, select, formData, errorBox, toast, modal, confirmDialog } from '../dom.js';
import { locationPicker } from '../components/location-picker.js';
import { state, rerender } from '../main.js';

export async function usersView() {
  const { users, roles } = await api('/users');
  const rows = users.map((u) => h('tr', null,
    h('td', null, h('div', { class: 'cell-main' }, u.full_name), h('div', { class: 'cell-sub mono' }, u.username)),
    h('td', null, u.role_label, u.organisation ? h('div', { class: 'cell-sub' }, u.organisation) : null),
    h('td', null, u.jurisdiction_label, u.jurisdiction_type_label ? h('div', { class: 'cell-sub' }, u.jurisdiction_type_label) : null),
    h('td', null, !u.is_active ? h('span', { class: 'badge neutral' }, 'Disabled') : u.locked ? h('span', { class: 'badge bad' }, 'Locked') : h('span', { class: 'badge good' }, 'Active')),
    h('td', { class: 'nowrap small' }, u.last_login_at ? dateTime(u.last_login_at) : 'Never'),
    h('td', { class: 'nowrap' }, u.id === state.user.id ? h('span', { class: 'muted small' }, 'You') : [
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => userForm(u, roles) }, icon('edit'), 'Edit'),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => resetPassword(u) }, icon('key'), 'Reset')])));

  return h('div', { dataset: { title: 'Users' } },
    h('div', { class: 'page-head' },
      h('div', null, h('h1', null, 'Users'), h('div', { class: 'sub' }, `People with access in ${state.user.jurisdiction_name}. Each user only sees data inside the area assigned to them.`)),
      h('div', { class: 'page-actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => userForm(null, roles) }, icon('plus'), 'Add user'))),
    h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, ['Name', 'Role', 'Area', 'Status', 'Last sign-in', ''].map((x) => h('th', null, x)))),
      h('tbody', null, rows)))),
    h('div', { class: 'card' }, h('h2', null, 'Roles'), h('ul', { class: 'small muted' },
      h('li', null, h('b', null, 'Administrator'), ' — manages users, locations and all records in their area; can delete records.'),
      h('li', null, h('b', null, 'Field officer / veterinarian'), ' — registers dogs and records sterilizations and vaccinations.'),
      h('li', null, h('b', null, 'Viewer'), ' — read-only access to dashboards and the register (e.g. for reviewing officials).'))));
}

function showPassword(title, username, pw) {
  const copy = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(pw); toast('Copied.'); } catch { toast('Select and copy the password manually.', 'error'); }
  } }, icon('copy'), 'Copy');
  modal(title, [
    h('p', null, `Share this temporary password with `, h('b', null, username), ' through a secure channel. It is shown only once; they must change it at first sign-in.'),
    h('div', { class: 'secret' }, h('span', null, pw), copy)]);
}

function userForm(u, roles) {
  const err = h('div');
  const editing = !!u;
  const roleSel = select('role', roles.map((r) => [r.key, r.label]), u?.role || 'officer');
  const picker = locationPicker({ value: u?.jurisdiction_id || null, allowAny: true });
  const pickerWrap = h('div', { class: 'field full' }, h('span', { class: 'label req' }, 'Area of responsibility'), picker.el,
    h('div', { class: 'help' }, 'The user will see and manage only this area and everything below it.'));
  const syncRole = () => { pickerWrap.hidden = roleSel.value === 'super_admin'; };
  roleSel.addEventListener('change', syncRole);
  syncRole();
  const form = h('form', null, err, h('div', { class: 'form-grid' },
    !editing && field('Username', h('input', { name: 'username', required: true, maxlength: 40, pattern: '[A-Za-z0-9._\\-]{3,40}', autocapitalize: 'none' }), { required: true, help: 'Letters, digits, dot, dash, underscore.' }),
    field('Full name', h('input', { name: 'full_name', value: u?.full_name || '', required: true, maxlength: 100 }), { required: true }),
    field('Email', h('input', { name: 'email', type: 'email', value: u?.email || '', maxlength: 120 })),
    field('Phone', h('input', { name: 'phone', type: 'tel', value: u?.phone || '', maxlength: 20 })),
    field('Department / organisation', h('input', { name: 'organisation', value: u?.organisation || '', maxlength: 150, placeholder: 'e.g. Nagar Nigam Roorkee, Animal Husbandry Dept., NGO name' })),
    field('Role', roleSel, { required: true }),
    pickerWrap,
    editing && h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'is_active', checked: u.is_active }), 'Account active')),
  h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
    h('button', { class: 'btn primary', type: 'submit' }, editing ? 'Save' : 'Create user')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.replaceChildren();
    const body = formData(form);
    body.jurisdiction_id = body.role === 'super_admin' ? null : picker.value;
    if (body.role !== 'super_admin' && !body.jurisdiction_id) { err.append(errorBox('Choose the area this user is responsible for.')); return; }
    try {
      if (editing) {
        await api('/users/' + u.id, { method: 'PATCH', body });
        dlg.close(); toast('User updated.'); rerender();
      } else {
        const r = await api('/users', { method: 'POST', body });
        dlg.close(); rerender();
        showPassword('User created', body.username, r.temporary_password);
      }
    } catch (ex) { err.append(errorBox(ex.message)); }
  });
  const dlg = modal(editing ? `Edit ${u.full_name}` : 'Add user', form);
}

async function resetPassword(u) {
  if (!(await confirmDialog(`Reset password for ${u.full_name}?`, 'A new temporary password will be generated, the account unlocked, and all their sessions signed out.', { danger: false, confirmLabel: 'Reset password' }))) return;
  try {
    const r = await api(`/users/${u.id}/reset-password`, { method: 'POST' });
    showPassword('Password reset', u.username, r.temporary_password);
  } catch (e) { toast(e.message, 'error'); }
}
