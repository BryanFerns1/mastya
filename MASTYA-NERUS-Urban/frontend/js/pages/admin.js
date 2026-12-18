import { $, $$, esc, fmtTime, patch, pageHead } from '../util.js';
import { badgeRaw, dataTable, toasts } from '../ui.js';
import { api } from '../api.js';

const ADMIN_CRUMB = { label: 'System Admin' };

/** #/admin/sensors: station registry stored in the backend. */
export function adminSensorsPage() {
  let root, table, sensors = [], editing = null, fetched = 0;
  const blank = { id: '', name: '', ward: '', lat: '', lng: '', capacity_cm: 150, status: 'active' };
  const field = (id, label, input, hint) => `<div class="field"><label for="${id}">${label}</label>${input}${hint ? `<span class="hint">${hint}</span>` : ''}<span class="err" data-err="${id}" hidden></span></div>`;

  function fillForm(s) {
    editing = s.id || null;
    $('#f-id', root).value = s.id; $('#f-id', root).readOnly = !!editing;
    $('#f-name', root).value = s.name || ''; $('#f-ward', root).value = s.ward || '';
    $('#f-lat', root).value = s.lat ?? ''; $('#f-lng', root).value = s.lng ?? '';
    $('#f-cap', root).value = s.capacity_cm ?? 150; $('#f-status', root).value = s.status || 'active';
    $('#f-title', root).textContent = editing ? `Edit station ${editing}` : 'Add station';
    $$('[data-err]', root).forEach(e => { e.hidden = true; });
  }
  async function reload() {
    try { sensors = await api.listSensors(); fetched = Date.now(); renderTable(); }
    catch (e) { toasts.show({ text: `Stations could not be loaded: ${e.message}`, level: 'problem' }); }
  }
  function renderTable() {
    if (!table) return;
    table.setRows(sensors.map(s => ({
      id: s.id, name: s.name, ward: s.ward, pos: `${Number(s.lat).toFixed(4)}, ${Number(s.lng).toFixed(4)}`,
      capacity: s.capacity_cm, level: s.level_cm, online: s.online,
      status: s.status === 'retired' ? 'Retired' : 'Active', raw: s
    })));
  }
  function validate() {
    const v = {
      id: $('#f-id', root).value.trim(), name: $('#f-name', root).value.trim(), ward: $('#f-ward', root).value.trim(),
      lat: parseFloat($('#f-lat', root).value), lng: parseFloat($('#f-lng', root).value),
      capacity_cm: parseFloat($('#f-cap', root).value), status: $('#f-status', root).value
    };
    const errs = {};
    if (!/^[A-Za-z0-9-]{3,}$/.test(v.id)) errs['f-id'] = 'Use a station ID such as BLG-S07.';
    if (!v.name) errs['f-name'] = 'Station name is required.';
    if (!(v.capacity_cm > 0)) errs['f-cap'] = 'Capacity must be greater than zero.';
    if (!(v.lat >= 15.7 && v.lat <= 16.0)) errs['f-lat'] = 'Latitude must be between 15.70 and 16.00.';
    if (!(v.lng >= 74.3 && v.lng <= 74.7)) errs['f-lng'] = 'Longitude must be between 74.30 and 74.70.';
    $$('[data-err]', root).forEach(e => { const m = errs[e.dataset.err]; e.hidden = !m; e.textContent = m || ''; });
    return Object.keys(errs).length ? null : v;
  }

  return {
    crumbs: [ADMIN_CRUMB, { label: 'Stations' }],
    mount(r) {
      root = r;
      r.innerHTML = pageHead('Stations', 'Stations registered in the backend. A station is created by the simulator or from this form.') + `<div class="grid grid--side">
        <div id="tb"></div>
        <div class="stack"><section class="panel"><div class="panel__h"><h2 id="f-title">Add station</h2></div><div class="panel__b"><form id="sf" novalidate>
          ${field('f-id', 'Station ID', '<input type="text" id="f-id" class="mono" autocomplete="off" placeholder="BLG-S07">')}
          ${field('f-name', 'Name', '<input type="text" id="f-name" autocomplete="off">')}
          <div class="form-grid">
            ${field('f-ward', 'Ward', '<input type="text" id="f-ward" autocomplete="off">')}
            ${field('f-cap', 'Capacity (cm)', '<input type="number" id="f-cap" min="10" step="1">')}
            ${field('f-lat', 'Latitude', '<input type="number" id="f-lat" step="0.0001">')}
            ${field('f-lng', 'Longitude', '<input type="number" id="f-lng" step="0.0001">')}
          </div>
          ${field('f-status', 'Registry', '<select id="f-status"><option value="active">Active</option><option value="retired">Retired</option></select>')}
          <div class="row"><button type="submit" class="btn btn--primary" id="f-save">Save station</button><button type="button" class="btn" id="f-clear">Clear form</button></div></form></div></section></div></div>`;
      table = dataTable($('#tb', r), {
        label: 'Stations', rowKey: x => x.id, csvName: 'stations', sort: { key: 'id', dir: 'asc' },
        filters: [{ key: 'status', label: 'Registry', options: [{ value: 'Active', label: 'Active' }, { value: 'Retired', label: 'Retired' }] }, { key: 'ward', label: 'Ward', type: 'select' }],
        columns: [
          { key: 'id', label: 'Station ID', mono: true }, { key: 'name', label: 'Name' }, { key: 'ward', label: 'Ward' },
          { key: 'pos', label: 'Position', mono: true }, { key: 'capacity', label: 'Capacity (cm)', num: true },
          { key: 'level', label: 'Latest level (cm)', num: true, render: x => x.level == null ? '—' : Number(x.level).toFixed(1) },
          { key: 'online', label: 'Reporting', render: x => badgeRaw(x.online ? 'fixed' : 'unknown', x.online ? 'Online' : 'Offline'), text: x => x.online ? 'Online' : 'Offline', sortValue: x => (x.online ? 1 : 0) },
          { key: 'status', label: 'Registry' },
          { key: 'act', label: 'Actions', nosort: true, text: () => '', render: x => `<button type="button" class="btn btn--sm" data-act="edit" data-id="${esc(x.id)}">Edit</button> ${x.status === 'Active' ? `<button type="button" class="btn btn--sm" data-act="retire" data-id="${esc(x.id)}">Retire</button>` : ''}` }
        ]
      });
      fillForm(blank);
      $('#f-clear', r).addEventListener('click', () => fillForm(blank));
      r.addEventListener('click', async e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const s = sensors.find(x => x.id === b.dataset.id); if (!s) return;
        if (b.dataset.act === 'edit') { fillForm(s); $('#f-name', r).focus(); }
        if (b.dataset.act === 'retire') {
          const res = await api.saveSensor({ ...s, status: 'retired' });
          toasts.show({ text: res.ok === false ? res.error : `Station ${s.id} retired.`, level: res.ok === false ? 'problem' : 'ok' });
          reload();
        }
      });
      $('#sf', r).addEventListener('submit', async e => {
        e.preventDefault(); const v = validate(); if (!v) return;
        const btn = $('#f-save', r); btn.disabled = true; btn.textContent = 'Saving';
        const res = await api.saveSensor(v); btn.disabled = false; btn.textContent = 'Save station';
        toasts.show({ text: res.ok === false ? res.error : `Station ${v.id} saved.`, level: res.ok === false ? 'problem' : 'ok' });
        if (res.ok !== false) { fillForm(blank); reload(); }
      });
      reload();
    },
    update() {
      if (Date.now() - fetched > 10000) reload();
    }
  };
}
