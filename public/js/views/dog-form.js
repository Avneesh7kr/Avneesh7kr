import { api } from '../api.js';
import { h, icon, field, select, formData, errorBox, toast } from '../dom.js';
import { locationPicker } from '../components/location-picker.js';
import { navigate, parseHash } from '../main.js';

export async function dogFormView({ params }) {
  const editing = params.length > 0;
  const id = editing ? Number(params[0]) : null;
  const dog = editing ? (await api('/dogs/' + id)).dog : { sex: 'female', age_group: 'adult', status: 'active' };
  const startLoc = editing ? dog.location_id : Number(parseHash().query.loc) || Number(sessionStorage.getItem('lastLoc')) || null;

  const err = h('div');
  const picker = locationPicker({ value: startLoc, allowAny: false });
  const lat = h('input', { name: 'latitude', type: 'number', step: 'any', min: 6, max: 38, value: dog.latitude ?? '', inputmode: 'decimal' });
  const lng = h('input', { name: 'longitude', type: 'number', step: 'any', min: 68, max: 98, value: dog.longitude ?? '', inputmode: 'decimal' });
  const gpsBtn = h('button', { class: 'btn sm', type: 'button' }, icon('pin'), 'Use my current location');
  gpsBtn.addEventListener('click', () => {
    if (!navigator.geolocation) { toast('Location is not available on this device.', 'error'); return; }
    gpsBtn.disabled = true;
    navigator.geolocation.getCurrentPosition((p) => {
      lat.value = p.coords.latitude.toFixed(6); lng.value = p.coords.longitude.toFixed(6);
      gpsBtn.disabled = false; toast(`Location captured (±${Math.round(p.coords.accuracy)} m).`);
    }, (e) => { gpsBtn.disabled = false; toast('Could not get location: ' + e.message, 'error'); }, { enableHighAccuracy: true, timeout: 15000 });
  });
  const photoIn = editing ? null : h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', capture: 'environment' });

  const submit = h('button', { class: 'btn primary', type: 'submit' }, editing ? 'Save changes' : 'Register dog');
  const form = h('form', { novalidate: true }, err,
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Where was the dog found?'),
      h('div', { class: 'hint' }, 'Choose the most specific area — ward or village. Sterilized dogs must be released back here.')),
    picker.el,
    h('div', { class: 'form-grid mt' },
      field('Locality / landmark', h('input', { name: 'locality', value: dog.locality || '', maxlength: 200, placeholder: 'e.g. Near Shiv temple, Gali no. 4' }), { full: true }),
      field('Latitude', lat), field('Longitude', lng), h('div', { class: 'field' }, h('span', { class: 'label' }, ' '), gpsBtn))),
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Identification')),
      h('div', { class: 'form-grid' },
        field('Sex', select('sex', [['female', 'Female'], ['male', 'Male'], ['unknown', 'Unknown']], dog.sex), { required: true }),
        field('Age group', select('age_group', [['puppy', 'Puppy (< 6 months)'], ['juvenile', 'Juvenile (6-12 months)'], ['adult', 'Adult'], ['senior', 'Senior'], ['unknown', 'Unknown']], dog.age_group)),
        field('Colour', h('input', { name: 'color', value: dog.color || '', maxlength: 60, placeholder: 'e.g. Brown & white' })),
        field('Name (if locals call it something)', h('input', { name: 'name', value: dog.name || '', maxlength: 60 })),
        field('Tag / collar number', h('input', { name: 'tag_number', value: dog.tag_number || '', maxlength: 40 })),
        field('Microchip number', h('input', { name: 'microchip', value: dog.microchip || '', maxlength: 30, inputmode: 'numeric' })),
        editing && field('Status', select('status', [['active', 'Active (on the street)'], ['deceased', 'Deceased'], ['relocated', 'Relocated'], ['adopted', 'Adopted'], ['missing', 'Missing']], dog.status)),
        field('Identifying marks', h('textarea', { name: 'marks', maxlength: 300, placeholder: 'Scars, ear notch, spots, limp…' }, dog.marks || ''), { full: true }),
        field('Notes', h('textarea', { name: 'notes', maxlength: 1000 }, dog.notes || ''), { full: true }),
        photoIn && field('Photo (optional)', photoIn, { help: 'JPEG, PNG or WebP, up to 4 MB.', full: true }))),
    h('div', { class: 'form-actions' }, h('a', { class: 'btn', href: editing ? `#/dogs/${id}` : '#/dogs' }, 'Cancel'), submit));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.replaceChildren();
    const body = formData(form);
    body.location_id = picker.value;
    if (!body.location_id) { err.append(errorBox('Choose the area where the dog lives.')); window.scrollTo(0, 0); return; }
    submit.disabled = true;
    try {
      let dogId = id;
      if (editing) await api('/dogs/' + id, { method: 'PATCH', body });
      else dogId = (await api('/dogs', { method: 'POST', body })).id;
      sessionStorage.setItem('lastLoc', String(body.location_id));
      if (photoIn?.files[0]) {
        const fd = new FormData(); fd.append('photo', photoIn.files[0]);
        await api(`/dogs/${dogId}/photo`, { method: 'POST', body: fd }).catch((ex) => toast('Dog saved, but the photo failed: ' + ex.message, 'error'));
      }
      toast(editing ? 'Changes saved.' : 'Dog registered.');
      navigate('/dogs/' + dogId);
    } catch (ex) {
      err.append(errorBox(ex.message));
      window.scrollTo(0, 0);
    } finally { submit.disabled = false; }
  });

  await picker.ready;
  return h('div', { dataset: { title: editing ? 'Edit dog' : 'Register a dog' } },
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, editing ? `Edit ${dog.dog_code}` : 'Register a dog'),
      h('div', { class: 'sub' }, editing ? 'Update identification or location.' : 'A unique Dog ID is generated automatically. Record sterilization and vaccination on the next screen.'))),
    form);
}
