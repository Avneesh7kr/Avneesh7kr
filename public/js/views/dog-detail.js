import { api } from '../api.js';
import { h, icon, date, dateTime, cap, field, select, formData, errorBox, toast, modal, confirmDialog, sterBadge, vaccBadge, todayISO, VACCINE_LABELS } from '../dom.js';
import { crumbs } from './dashboard.js';
import { can, navigate, rerender } from '../main.js';

const fact = (label, value) => h('div', null, h('dt', null, label), h('dd', null, value ?? '—'));
const yesNo = (v) => (v ? 'Yes' : 'No');

export async function dogDetailView({ params }) {
  const id = Number(params[0]);
  const d = await api('/dogs/' + id);
  const dog = d.dog;

  // ---------- Photo ----------
  const photo = h('div', { class: 'photo' });
  if (dog.has_photo) photo.append(h('img', { src: `/api/dogs/${id}/photo?v=${encodeURIComponent(dog.updated_at)}`, alt: `Photo of ${dog.name || dog.dog_code}` }));
  else photo.append(icon('paw'));
  const fileIn = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', capture: 'environment', hidden: true });
  fileIn.addEventListener('change', async () => {
    if (!fileIn.files[0]) return;
    if (fileIn.files[0].size > 4 * 1024 * 1024) { toast('Photo must be under 4 MB.', 'error'); return; }
    const fd = new FormData(); fd.append('photo', fileIn.files[0]);
    try { await api(`/dogs/${id}/photo`, { method: 'POST', body: fd }); toast('Photo saved.'); rerender(); } catch (e) { toast(e.message, 'error'); }
  });

  const mapLink = dog.latitude != null && dog.longitude != null
    ? h('a', { href: `https://www.openstreetmap.org/?mlat=${dog.latitude}&mlon=${dog.longitude}#map=17/${dog.latitude}/${dog.longitude}`, target: '_blank', rel: 'noopener noreferrer' },
      icon('pin'), ` ${dog.latitude.toFixed(5)}, ${dog.longitude.toFixed(5)}`) : null;

  const hero = h('div', { class: 'card' }, h('div', { class: 'dog-hero' },
    h('div', null, photo, can('officer') && h('button', { class: 'btn sm', type: 'button', onclick: () => fileIn.click() }, icon('camera'), dog.has_photo ? 'Replace photo' : 'Add photo'), fileIn),
    h('div', null,
      h('div', { class: 'page-actions' }, sterBadge(dog), vaccBadge(dog.vaccination_state, dog.arv_next_due),
        dog.status !== 'active' ? h('span', { class: 'badge neutral' }, cap(dog.status)) : null),
      h('dl', { class: 'facts' },
        fact('Dog ID', h('span', { class: 'code-big' }, dog.dog_code)), fact('Tag / collar no.', dog.tag_number), fact('Microchip', dog.microchip),
        fact('Sex', cap(dog.sex)), fact('Age group', cap(dog.age_group)), fact('Colour', dog.color),
        fact('Area', d.location.label), fact('Locality / landmark', dog.locality), fact('GPS', mapLink),
        fact('Identifying marks', dog.marks), fact('Notes', dog.notes),
        fact('Registered', `${date(dog.created_at)}${dog.created_by_name ? ' by ' + dog.created_by_name : ''}`),
        fact('Last updated', `${dateTime(dog.updated_at)}${dog.updated_by_name ? ' by ' + dog.updated_by_name : ''}`)))));

  // ---------- Sterilization ----------
  const s = d.sterilization;
  const sterCard = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, icon('scissors'), ' Sterilization (ABC)'),
      h('div', { class: 'page-actions' },
        !s && can('officer') && dog.status === 'active' && h('button', { class: 'btn primary sm', type: 'button', onclick: () => sterForm(dog, null) }, icon('plus'), 'Record sterilization'),
        s && can('officer') && h('button', { class: 'btn sm', type: 'button', onclick: () => sterForm(dog, s) }, icon('edit'), 'Edit'),
        s && can('admin') && h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
          if (!(await confirmDialog('Delete sterilization record?', 'This removes the surgery record. The deletion is recorded in the audit log.', { confirmLabel: 'Delete' }))) return;
          try { await api(`/dogs/${id}/sterilization`, { method: 'DELETE' }); toast('Sterilization record deleted.'); rerender(); } catch (e) { toast(e.message, 'error'); }
        } }, icon('trash'))) ),
    s ? h('div', { class: 'record s1' },
      h('div', { class: 'record-head' }, h('strong', null, `${cap(s.procedure)} on ${date(s.surgery_date)}`),
        h('span', { class: ['badge', s.outcome === 'success' ? 'good' : s.outcome === 'died' ? 'bad' : 'warn'] }, cap(s.outcome))),
      h('dl', { class: 'facts' },
        fact('ABC centre / facility', s.facility), fact('Implementing agency', s.agency), fact('Veterinarian', s.vet_name + (s.vet_reg_no ? ` (Reg. ${s.vet_reg_no})` : '')),
        fact('Ear-notched', yesNo(s.ear_notched)), fact('ARV at surgery', yesNo(s.arv_given_at_surgery)), fact('Released on', date(s.release_date)),
        fact('Released in same area', yesNo(s.released_same_area)), fact('Complications', s.complications), fact('Notes', s.notes)))
      : h('div', { class: 'empty' }, 'Not sterilized yet.'));

  // ---------- Vaccinations ----------
  const vaccCard = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, icon('syringe'), ' Vaccinations'),
      can('officer') && dog.status === 'active' && h('button', { class: 'btn primary sm', type: 'button', onclick: () => vaccForm(dog) }, icon('plus'), 'Record vaccination')),
    d.vaccinations.length ? d.vaccinations.map((v) => h('div', { class: 'record s2' },
      h('div', { class: 'record-head' },
        h('strong', null, `${VACCINE_LABELS[v.vaccine]} · dose ${v.dose_number} · ${date(v.vaccinated_on)}`),
        can('admin') && h('button', { class: 'btn sm danger ghost', type: 'button', 'aria-label': 'Delete vaccination', onclick: async () => {
          if (!(await confirmDialog('Delete vaccination record?', `Remove the ${VACCINE_LABELS[v.vaccine]} dose given on ${date(v.vaccinated_on)}?`, { confirmLabel: 'Delete' }))) return;
          try { await api(`/dogs/${id}/vaccinations/${v.id}`, { method: 'DELETE' }); toast('Vaccination deleted.'); rerender(); } catch (e) { toast(e.message, 'error'); }
        } }, icon('trash'))),
      h('dl', { class: 'facts' },
        fact('Product', [v.product_name, v.manufacturer].filter(Boolean).join(' · ') || null), fact('Batch / lot', v.batch_no),
        fact('Given by', v.administered_by), fact('Next due', date(v.next_due_on)), fact('Notes', v.notes))))
      : h('div', { class: 'empty' }, 'No vaccinations recorded.'));

  return h('div', { dataset: { title: dog.name || dog.dog_code } },
    h('div', { class: 'page-head' },
      h('div', null, crumbs(d.breadcrumb, (lid) => '#/dashboard' + (lid ? '?loc=' + lid : ''), null),
        h('h1', null, dog.name || `${cap(dog.color || '')} ${dog.sex === 'unknown' ? 'dog' : dog.sex === 'female' ? 'female dog' : 'male dog'}`.trim()),
        h('div', { class: 'sub mono' }, dog.dog_code)),
      h('div', { class: 'page-actions' },
        h('a', { class: 'btn', href: '#/dogs' }, 'Back to register'),
        can('officer') && h('a', { class: 'btn', href: `#/dogs/${id}/edit` }, icon('edit'), 'Edit'),
        can('admin') && h('button', { class: 'btn danger', type: 'button', onclick: async () => {
          if (!(await confirmDialog('Delete this dog?', `Permanently delete ${dog.dog_code} and all its records? Consider marking it deceased / relocated instead.`, { confirmLabel: 'Delete permanently' }))) return;
          try { await api('/dogs/' + id, { method: 'DELETE' }); toast('Dog record deleted.'); navigate('/dogs'); } catch (e) { toast(e.message, 'error'); }
        } }, icon('trash'), 'Delete'))),
    hero, h('div', { class: 'grid grid-2' }, sterCard, vaccCard));
}

function sterForm(dog, s) {
  const err = h('div');
  const t = todayISO();
  const v = s || { surgery_date: t, ear_notched: 1, released_same_area: 1, arv_given_at_surgery: 1, outcome: 'success' };
  const form = h('form', null, err,
    dog.sex === 'unknown' ? h('div', { class: 'alert warn' }, "Set the dog's sex (edit the dog) before recording sterilization.") : null,
    h('div', { class: 'form-grid' },
      field('Surgery date', h('input', { name: 'surgery_date', type: 'date', value: v.surgery_date, max: t, required: true }), { required: true }),
      field('Procedure', h('input', { value: dog.sex === 'female' ? 'Spay (ovario-hysterectomy)' : 'Castration', disabled: true })),
      field('ABC centre / facility', h('input', { name: 'facility', value: v.facility || '', required: true, maxlength: 150 }), { required: true }),
      field('Implementing agency / NGO', h('input', { name: 'agency', value: v.agency || '', maxlength: 150 })),
      field('Veterinarian', h('input', { name: 'vet_name', value: v.vet_name || '', required: true, maxlength: 100 }), { required: true }),
      field('Vet registration no.', h('input', { name: 'vet_reg_no', value: v.vet_reg_no || '', maxlength: 50 })),
      field('Release date', h('input', { name: 'release_date', type: 'date', value: v.release_date || '', max: t })),
      field('Outcome', select('outcome', [['success', 'Success'], ['complication', 'Complication'], ['died', 'Died']], v.outcome)),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ear_notched', checked: !!v.ear_notched }), 'Ear-notched (V-cut)'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'released_same_area', checked: !!v.released_same_area }), 'Released in the same area'),
      !s && h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'arv_given_at_surgery', checked: !!v.arv_given_at_surgery }), 'Anti-rabies vaccine given at surgery (also adds a vaccination record)'),
      field('Complications', h('textarea', { name: 'complications', maxlength: 500 }, v.complications || ''), { full: true }),
      field('Notes', h('textarea', { name: 'notes', maxlength: 1000 }, v.notes || ''), { full: true })),
    h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn primary', type: 'submit' }, 'Save')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.replaceChildren();
    const body = formData(form);
    if (s) body.arv_given_at_surgery = !!s.arv_given_at_surgery;
    try {
      await api(`/dogs/${dog.id}/sterilization`, { method: s ? 'PUT' : 'POST', body });
      dlg.close(); toast('Sterilization saved.'); rerender();
    } catch (ex) { err.append(errorBox(ex.message)); }
  });
  const dlg = modal(s ? 'Edit sterilization' : 'Record sterilization', form);
}

function vaccForm(dog) {
  const err = h('div');
  const t = todayISO();
  const form = h('form', null, err,
    h('div', { class: 'form-grid' },
      field('Date given', h('input', { name: 'vaccinated_on', type: 'date', value: t, max: t, required: true }), { required: true }),
      field('Vaccine', select('vaccine', Object.entries(VACCINE_LABELS), 'anti_rabies')),
      field('Product name', h('input', { name: 'product_name', maxlength: 100 })),
      field('Manufacturer', h('input', { name: 'manufacturer', maxlength: 100 })),
      field('Batch / lot no.', h('input', { name: 'batch_no', maxlength: 50 })),
      field('Dose number', h('input', { name: 'dose_number', type: 'number', min: 1, max: 50, value: 1 })),
      field('Next due', h('input', { name: 'next_due_on', type: 'date' }), { help: 'Leave blank for anti-rabies: set to 12 months automatically.' }),
      field('Given by', h('input', { name: 'administered_by', required: true, maxlength: 100 }), { required: true }),
      field('Notes', h('textarea', { name: 'notes', maxlength: 1000 }), { full: true })),
    h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn primary', type: 'submit' }, 'Save')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.replaceChildren();
    try {
      await api(`/dogs/${dog.id}/vaccinations`, { method: 'POST', body: formData(form) });
      dlg.close(); toast('Vaccination saved.'); rerender();
    } catch (ex) { err.append(errorBox(ex.message)); }
  });
  const dlg = modal('Record vaccination', form);
}
