import { $, esc, fmtTime, fmtDateTime, fmtMin, fmtNum, patch, emptyState, panel, pageHead } from '../util.js';
import { badge, verifBadge, lampSvg, statusFilterOptions, miniBar, dataTable, lineChart, groupedBars, barH, sparkline, timelineHtml, incidentSteps, VERIF, STAGE_LABEL, STATUS, openModal, toasts } from '../ui.js';
import { createCityMap } from '../map.js';
import { store, segById, crewById, allSensors, incStatus } from '../store.js';
import { api } from '../api.js';
import { auth, ROLES } from '../auth.js';

const OPS_CRUMB = { label: 'Control Room Operator' };
const facts = rows => `<dl class="facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
const sensorRoleLabel = r => (r === 'upstream' ? 'Upstream' : 'Downstream');
const statusText = (st, kind) => st === 'unknown' ? (kind === 'segment' ? 'Unknown' : 'Offline') : STATUS[st].label;
const causeText = s => s.cause ? `${s.cause} (${Math.round(s.cause_confidence * 100)}% confidence)` : 'None identified';

function assignCrewDialog(inc, state, done) {
  const crews = [...state.crews].sort((a, b) => (b.status === 'idle') - (a.status === 'idle'));
  let picked = false;
  const rows = crews.map(c => {
    const avail = c.status === 'idle' && !c.task, check = avail && !picked; if (check) picked = true;
    return `<label class="crew-opt ${avail ? '' : 'is-off'}"><input type="radio" name="crew" value="${c.id}" ${avail ? '' : 'disabled'} ${check ? 'checked' : ''}><span><strong>${esc(c.name)}</strong> <span class="tag">${esc(c.type)}</span><br><span class="small muted">${avail ? 'Available' : `Not available: ${esc(c.status)}`}${c.id === 'CR-01' ? '. Uses the field crew phone page.' : ''}</span></span></label>`;
  }).join('');
  openModal({
    title: `Assign crew: ${inc.detecting_sensor_id}`,
    body: `<p class="small muted">${esc(inc.id)}. Cause: ${esc(inc.cause || 'under assessment')}.</p>${rows}<p class="err" role="alert" data-err hidden></p>`,
    actions: [{ label: 'Cancel' }, {
      label: 'Assign crew', primary: true, onClick: async box => {
        const v = $('input[name=crew]:checked', box), err = $('[data-err]', box);
        if (!v) { err.textContent = 'Select an available crew.'; err.hidden = false; return false; }
        const who = `${ROLES[auth.user.role].short} ${auth.user.name}`;
        const r = await api.assignCrew(inc.id, v.value, who);
        if (r && r.ok === false) { err.textContent = r.error || 'Assignment failed.'; err.hidden = false; return false; }
        toasts.show({ text: `Crew assigned to ${inc.detecting_sensor_id}. Work order ${r.work_order || ''}.`, level: 'work' });
        if (done) done();
      }
    }]
  });
}

/** #/ops/overview: map, alerts panel and station side panel. */
export function overviewPage() {
  let map = null, sel = null, last = null, root = null;
  const kpiHtml = st => {
    const m = st.metrics;
    const k = [[m.active_problems, 'Active problems'], [m.under_work, 'Under work'], [m.offline_sensors, 'Offline stations'], [`${m.sensors_online} of ${m.sensors_total}`, 'Stations reporting'], [`${st.rain_mm_h} mm/h`, 'Rain'], [st.scenario, 'Data source']];
    return k.map(([v, l]) => `<div class="kpi"><div class="kpi__v">${esc(v)}</div><div class="kpi__l">${l}</div></div>`).join('');
  };
  const alertItem = s => {
    const det = s.sensors.find(x => x.detected_blockage) || s.sensors[0], cls = s.status === 'problem' ? 'problem' : s.status === 'under_work' ? 'work' : 'unknown';
    const extra = s.status === 'under_work' ? ', crew assigned' : s.status === 'unknown' ? ', no readings' : '';
    return `<li><button type="button" class="alert alert--${cls}" data-seg="${s.id}" data-sensor="${det.id}"><span class="alert__top"><span class="alert__id">${esc(det.id)}</span>${badge(s.status, 'segment')}</span><span class="alert__name">${esc(s.name)}</span><span class="alert__meta">${esc(s.ward)}${extra}. Risk ${s.risk_score}</span></button></li>`;
  };
  const alertsHtml = st => {
    const by = k => st.segments.filter(s => s.status === k).sort((a, b) => b.risk_score - a.risk_score);
    const p = by('problem'), w = by('under_work'), u = by('unknown');
    const sec = (title, arr) => arr.length ? `<div class="side__sec">${title} (${arr.length})</div><ul class="plain">${arr.map(alertItem).join('')}</ul>` : '';
    const body = sec('Problems, highest risk first', p) + sec('Under work', w) + sec('Offline or unknown', u);
    return `<div class="side__h"><h2>Alerts</h2><span class="tag">${p.length} active</span></div>${body || emptyState('No active problems. All reporting stretches are normal.')}`;
  };
  const panelHtml = (st, id) => {
    const f = allSensors(st).find(s => s.id === id); if (!f) return null;
    const seg = f.seg, hist = (st.history[seg.id] || []).slice(-40);
    const inc = seg.incident_id ? st.incidents.find(i => i.id === seg.incident_id) : null;
    return `<div class="side__h"><button type="button" class="btn btn--sm" data-act="back">Back to alerts</button><span class="tag">Station</span></div><div class="sp">
      <div class="sp__head">${lampSvg(f.status, { size: 30 })}<div><div class="mono">${esc(f.id)}</div>${badge(f.status)}</div></div>
      ${facts([['Segment', esc(seg.name)], ['Channel', esc(seg.nallah)], ['Ward', esc(seg.ward)], ['Role', sensorRoleLabel(f.role)], ['Level', `<span class="mono">${fmtNum(f.level_cm)} cm</span>`], ['Last reading', `<span class="mono">${fmtTime(f.last_reading_at)}</span>`]])}
      ${sparkline([{ cls: 's1', values: hist.map(h => h.upstream) }, { cls: 's2', values: hist.map(h => h.downstream).filter(v => v != null) }])}
      <p class="chart-note">Upstream (dark) and downstream (blue) level, last ${hist.length} readings, cm.</p>
      ${facts([['Cause', esc(causeText(seg))], ['Risk score', `${seg.risk_score} of 100`], ['Incident', inc ? `<span class="mono">${esc(inc.id)}</span>, ${esc(STAGE_LABEL[inc.stage])}` : 'None open']])}
      ${inc ? `<a class="btn btn--primary" href="#/ops/incidents/${esc(inc.id)}">Open incident</a>` : ''}
      ${inc && !inc.crew_id && !inc.closed_at ? ` <button type="button" class="btn" data-act="assign" data-id="${esc(inc.id)}">Assign crew</button>` : ''}
    </div>`;
  };
  function renderSide(st) {
    const side = $('#ov-side', root); let h = sel ? panelHtml(st, sel) : null;
    if (sel && !h) { sel = null; map.select(null); }
    patch(side, h || alertsHtml(st));
  }
  function pick(id) { sel = id; if (map) map.select(id); if (last) renderSide(last); }
  return {
    flush: true, crumbs: [OPS_CRUMB, { label: 'Overview' }],
    mount(r) {
      root = r;
      r.innerHTML = '<div class="ov"><div class="kpis" id="ov-kpis" role="status" aria-label="Key figures"></div><div class="ov__body"><div class="ov__map" id="ov-map"></div><aside class="ov__side" id="ov-side" aria-label="Alerts and station details"></aside></div></div>';
      map = createCityMap($('#ov-map', r), { onSensor: pick, onSegment: id => { const s = last && segById(last, id); if (s) pick((s.sensors.find(x => x.detected_blockage) || s.sensors[0]).id); } });
      r.addEventListener('click', e => {
        const a = e.target.closest('[data-seg]');
        if (a) { map.flyToSegment(a.dataset.seg); pick(a.dataset.sensor); return; }
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'back') { sel = null; map.select(null); renderSide(last); }
        if (b.dataset.act === 'assign') { const inc = last.incidents.find(i => i.id === b.dataset.id); if (inc) assignCrewDialog(inc, last); }
      });
    },
    update(st) { last = st; map.update(st); patch($('#ov-kpis', root), kpiHtml(st)); renderSide(st); },
    destroy() { if (map) map.destroy(); }
  };
}

/** #/ops/sensors: station registry with current status. */
export function sensorsPage() {
  let table;
  return {
    crumbs: [OPS_CRUMB, { label: 'Stations' }],
    mount(r) {
      r.innerHTML = pageHead('Station registry', 'All monitoring stations with current status. Select a row for detail.') + '<div id="tb"></div>';
      table = dataTable($('#tb', r), {
        label: 'Stations', rowKey: x => x.id, rowHref: x => `#/ops/sensors/${x.id}`, csvName: 'stations', empty: 'No stations match the current filters.', sort: { key: 'id', dir: 'asc' },
        filters: [{ key: 'status', label: 'Status', options: statusFilterOptions('sensor') }, { key: 'ward', label: 'Ward', type: 'select' }, { key: 'role', label: 'Role', type: 'select' }],
        columns: [
          { key: 'id', label: 'Station ID', render: x => `<a class="mono" href="#/ops/sensors/${esc(x.id)}">${esc(x.id)}</a>` },
          { key: 'name', label: 'Name' }, { key: 'segment', label: 'Segment' }, { key: 'ward', label: 'Ward' }, { key: 'role', label: 'Role' },
          { key: 'level', label: 'Level (cm)', num: true, render: x => fmtNum(x.level) },
          { key: 'last', label: 'Last reading', num: true, render: x => fmtTime(x.last), text: x => fmtTime(x.last) },
          { key: 'status', label: 'Status', render: x => badge(x.status), text: x => statusText(x.status), sortValue: x => statusText(x.status) }
        ]
      });
    },
    update(st) {
      table.setRows(allSensors(st).map(s => ({ id: s.id, name: s.name, segment: s.seg.name, ward: s.ward, role: sensorRoleLabel(s.role), level: s.level_cm, last: s.last_reading_at, status: s.status })));
    }
  };
}

function fixMarkers(st, segId) {
  const out = [];
  st.incidents.filter(i => i.segment_id === segId).forEach(i => (i.timeline || []).forEach(e => {
    if (e.step === 'verified' && e.result === 'recovered') out.push({ x: e.t, label: 'Fix verified' });
    if (e.step === 'verified' && e.result === 'failed') out.push({ x: e.t, label: 'Fix failed' });
    if (e.step === 'under_work' && e.result === 'complete') out.push({ x: e.t, label: 'Work complete' });
  }));
  return out;
}

export function levelChart(st, segId, label) {
  const h = st.history[segId] || [];
  const series = [
    { name: 'Upstream level (cm)', cls: 's1', pts: h.map(p => [p.t, p.upstream]) },
    { name: 'Downstream level (cm)', cls: 's2', pts: h.filter(p => p.downstream != null).map(p => [p.t, p.downstream]) }
  ];
  const top = Math.max(160, Math.ceil(Math.max(0, ...h.map(p => p.upstream || 0)) / 20) * 20);
  return lineChart({ series, ymin: 0, ymax: top, vlines: fixMarkers(st, segId), label });
}

/** #/ops/sensors/:id */
export function sensorDetailPage(ctx) {
  const id = ctx.params.id; let root;
  return {
    crumbs: [OPS_CRUMB, { label: 'Stations', href: '#/ops/sensors' }, { label: id }],
    mount(r) { root = r; r.innerHTML = '<div id="sd"></div>'; },
    update(st) {
      const f = allSensors(st).find(s => s.id === id), el = $('#sd', root);
      if (!f) { patch(el, `${pageHead('Station not found')}${emptyState(`No station with ID ${id} is registered.`)}<p><a href="#/ops/sensors">Back to stations</a></p>`); return; }
      const seg = f.seg, h = (st.history[seg.id] || []).slice(-8).reverse();
      const rows = h.map(p => `<tr><td class="mono">${fmtTime(p.t)}</td><td class="num">${fmtNum(p.upstream)}</td><td class="num">${fmtNum(p.downstream)}</td></tr>`).join('');
      patch(el, `<div class="ph"><div class="row">${lampSvg(f.status, { size: 36 })}<div><h1 class="mono">${esc(f.id)}</h1><p>${esc(seg.name)}</p></div></div><div class="ph__actions">${badge(f.status)}${seg.incident_id ? `<a class="btn" href="#/ops/incidents/${esc(seg.incident_id)}">Open incident</a>` : ''}</div></div>
      <div class="grid grid--side"><div class="stack">
        ${panel('Level history', levelChart(st, seg.id, `Water level for ${seg.name}`) + '<p class="chart-note">Vertical markers show repair and verification events.</p>')}
      </div><div class="stack">
        ${panel('Station', facts([['Station ID', `<span class="mono">${esc(f.id)}</span>`], ['Name', esc(f.name)], ['Channel', esc(seg.nallah)], ['Ward', esc(seg.ward)], ['Segment', esc(seg.name)], ['Role', sensorRoleLabel(f.role) + ' station'], ['Last reading', `<span class="mono">${fmtTime(f.last_reading_at)}</span>`], ['Current level', `<span class="mono">${fmtNum(f.level_cm)} cm</span>`], ['Stretch status', badge(seg.status, 'segment')], ['Station status', badge(f.status)]]))}
        ${panel('Recent readings', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th class="plain">Time</th><th class="plain num">Upstream (cm)</th><th class="plain num">Downstream (cm)</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="tbl-empty">No readings recorded.</td></tr>'}</tbody></table></div>`, { flush: true })}
      </div></div>`);
    }
  };
}

/** #/ops/incidents */
export function incidentsPage() {
  let table;
  return {
    crumbs: [OPS_CRUMB, { label: 'Incidents' }],
    mount(r) {
      r.innerHTML = pageHead('Incidents', 'Detected alerts with diagnosis and verification result.') + '<div id="tb"></div>';
      table = dataTable($('#tb', r), {
        label: 'Incidents', rowKey: x => x.id, rowHref: x => `#/ops/incidents/${x.id}`, csvName: 'incidents', sort: { key: 'opened', dir: 'desc' }, empty: 'No incidents match the current filters.',
        filters: [{ key: 'status', label: 'Status', options: statusFilterOptions('segment').filter(o => o.value !== 'unknown') }, { key: 'ward', label: 'Ward', type: 'select' }, { key: 'cause', label: 'Cause', type: 'select' }],
        columns: [
          { key: 'id', label: 'Incident', render: x => `<a class="mono" href="#/ops/incidents/${esc(x.id)}">${esc(x.id)}</a>` },
          { key: 'segment', label: 'Segment' }, { key: 'sensor', label: 'Detecting station', mono: true }, { key: 'ward', label: 'Ward' }, { key: 'cause', label: 'Cause' }, { key: 'stage', label: 'Stage' },
          { key: 'status', label: 'Status', render: x => badge(x.status), text: x => STATUS[x.status].label },
          { key: 'verification', label: 'Verification', render: x => verifBadge(x.verification), text: x => (VERIF[x.verification] || VERIF.pending)[1] },
          { key: 'opened', label: 'Opened', num: true, render: x => fmtDateTime(x.opened), text: x => fmtDateTime(x.opened) },
          { key: 'closed', label: 'Closed', num: true, render: x => fmtDateTime(x.closed), text: x => fmtDateTime(x.closed) }
        ]
      });
    },
    update(st) {
      table.setRows(st.incidents.map(i => { const s = segById(st, i.segment_id); return { id: i.id, segment: s ? s.name : '—', sensor: i.detecting_sensor_id, ward: s ? s.ward : '', cause: i.cause || 'Under assessment', stage: STAGE_LABEL[i.stage], status: incStatus(i), verification: i.verification, opened: i.opened_at, closed: i.closed_at }; }));
    }
  };
}

/** #/ops/incidents/:id */
export function incidentDetailPage(ctx) {
  const id = ctx.params.id; let root, last;
  return {
    crumbs: [OPS_CRUMB, { label: 'Incidents', href: '#/ops/incidents' }, { label: id }],
    mount(r) {
      root = r; r.innerHTML = '<div id="idt"></div>';
      r.addEventListener('click', e => { const b = e.target.closest('[data-act=assign]'); if (b && last) { const inc = last.incidents.find(i => i.id === id); if (inc) assignCrewDialog(inc, last); } });
    },
    update(st) {
      last = st; const inc = st.incidents.find(i => i.id === id), el = $('#idt', root);
      if (!inc) { patch(el, `${pageHead('Incident not found')}${emptyState(`No incident with ID ${id}.`)}<p><a href="#/ops/incidents">Back to incidents</a></p>`); return; }
      const seg = segById(st, inc.segment_id), crew = crewById(st, inc.crew_id), s = incStatus(inc);
      const canAssign = !inc.crew_id && !inc.closed_at && ['open', 'reopened'].includes(inc.backend_status);
      patch(el, `<div class="ph"><div><h1><span class="mono">${esc(inc.id)}</span> ${esc(seg ? seg.name : '')}</h1><p>Detected at ${esc(inc.detecting_sensor_id)}${seg ? ` between ${esc(seg.sensors[0].id)} and ${esc(seg.sensors[1].id)}` : ''}</p></div><div class="ph__actions">${badge(s)}${canAssign ? '<button type="button" class="btn btn--primary" data-act="assign">Assign crew</button>' : ''}</div></div>
      <div class="grid grid--side">
        ${panel('Timeline', timelineHtml(incidentSteps(inc)))}
        <div class="stack">
          ${panel('Summary', facts([['Detecting station', `<span class="mono">${esc(inc.detecting_sensor_id)}</span>`], ['Ward', esc(seg ? seg.ward : '')], ['Channel', esc(seg ? seg.nallah : '')], ['Cause', esc(inc.cause || 'Under assessment')], ['Severity', esc(inc.severity || '—')], ['Stage', esc(STAGE_LABEL[inc.stage])], ['Crew', crew ? esc(crew.name) : 'Not assigned'], ['Work order', `<span class="mono">${esc(inc.work_order || 'None')}</span>`], ['Verification', verifBadge(inc.verification)], ['Escalated', inc.escalated ? 'Yes, engineer review' : 'No'], ['Opened', fmtDateTime(inc.opened_at)], ['Closed', fmtDateTime(inc.closed_at)]]))}
          ${panel('Latest reason', `<p>${esc(inc.reason || 'No reason recorded.')}</p>`)}
          ${panel('Contributing factors', inc.factors && inc.factors.length ? `<ul class="factor-list">${inc.factors.map(f => `<li><span>${esc(f.label)}</span><b>${esc(f.value)}</b></li>`).join('')}</ul>` : emptyState('No factors recorded.'))}
        </div></div>`);
    }
  };
}

/** #/ops/workorders */
export function workOrdersPage() {
  let table, last;
  return {
    crumbs: [OPS_CRUMB, { label: 'Work orders' }],
    mount(r) {
      r.innerHTML = pageHead('Work orders', 'Crew assignments and task progress. Unassigned incidents are listed so a crew can be assigned.') + '<div id="tb"></div>';
      table = dataTable($('#tb', r), {
        label: 'Work orders', rowKey: x => x.key, csvName: 'work-orders', sort: { key: 'created', dir: 'desc' }, empty: 'No work orders yet.',
        filters: [{ key: 'status', label: 'Status', options: statusFilterOptions('segment').filter(o => o.value !== 'unknown') }, { key: 'crew', label: 'Crew', type: 'select' }],
        columns: [
          { key: 'wo', label: 'Work order', mono: true }, { key: 'incident', label: 'Incident', render: x => `<a class="mono" href="#/ops/incidents/${esc(x.incident)}">${esc(x.incident)}</a>` },
          { key: 'segment', label: 'Segment' }, { key: 'ward', label: 'Ward' }, { key: 'crew', label: 'Crew' }, { key: 'task', label: 'Task' },
          { key: 'status', label: 'Status', render: x => badge(x.status), text: x => STATUS[x.status].label },
          { key: 'created', label: 'Opened', num: true, render: x => fmtDateTime(x.created), text: x => fmtDateTime(x.created) },
          { key: 'act', label: 'Action', nosort: true, render: x => x.canAssign ? `<button type="button" class="btn btn--sm btn--primary" data-act="assign" data-id="${esc(x.incident)}">Assign crew</button>` : '', text: () => '' }
        ]
      });
      r.addEventListener('click', e => { const b = e.target.closest('[data-act=assign]'); if (b && last) { const inc = last.incidents.find(i => i.id === b.dataset.id); if (inc) assignCrewDialog(inc, last); } });
    },
    update(st) {
      last = st;
      table.setRows(st.incidents.filter(i => !i.closed_at || i.work_order).map(i => {
        const s = segById(st, i.segment_id), c = crewById(st, i.crew_id);
        return { key: i.id, wo: i.work_order || 'Not issued', incident: i.id, segment: s ? s.name : '', ward: s ? s.ward : '', crew: c ? c.name : 'Unassigned', task: i.closed_at ? 'Closed' : (i.task_status === 'offered' ? 'Awaiting acceptance' : i.task_status === 'accepted' ? 'Accepted' : i.task_status === 'on_site' ? 'On site' : i.task_status === 'complete' ? 'Work complete' : 'Awaiting assignment'), status: incStatus(i), created: i.opened_at, canAssign: !i.crew_id && !i.closed_at && ['open', 'reopened'].includes(i.backend_status) };
      }));
    }
  };
}

/** #/ops/forecast: risk ranking and ward readiness. */
export function forecastPage() {
  let table, root;
  const factorList = s => `<p class="small"><strong>Risk score ${s.risk_score} of 100</strong> for ${esc(s.name)}.</p><ul class="factor-list">${s.factors.map(f => `<li><span>${esc(f.label)}</span><b>${esc(f.value)}</b></li>`).join('')}</ul>`;
  const readiness = st => {
    const w = {}; st.segments.forEach(s => { (w[s.ward] = w[s.ward] || []).push(s); });
    const rows = Object.entries(w).map(([ward, arr]) => ({ ward, avg: arr.reduce((a, s) => a + s.readiness_score, 0) / arr.length, n: arr.length, worst: Math.max(...arr.map(s => s.risk_score)) })).sort((a, b) => a.avg - b.avg);
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th class="plain">Ward</th><th class="plain">Readiness</th><th class="plain num">Stretches</th><th class="plain num">Highest risk</th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.ward)}</td><td>${miniBar(x.avg)}<span class="mono">${Math.round(x.avg)}</span></td><td class="num">${x.n}</td><td class="num">${x.worst}</td></tr>`).join('')}</tbody></table></div><p class="chart-note">Readiness is 100 when a ward is fully prepared. Lowest readiness is listed first.</p>`;
  };
  return {
    crumbs: [OPS_CRUMB, { label: 'Risk ranking' }],
    mount(r) {
      root = r;
      r.innerHTML = pageHead('Risk ranking', 'Current risk per stretch from live readings and network analysis.') + '<div class="grid grid--side"><div id="tb"></div><div id="rd"></div></div>';
      table = dataTable($('#tb', r), {
        label: 'Risk ranking', rowKey: x => x.id, csvName: 'risk-ranking', sort: { key: 'rank', dir: 'asc' }, expand: x => factorList(x.seg), expandText: 'Why this rank?',
        filters: [{ key: 'status', label: 'Status', options: statusFilterOptions('segment') }, { key: 'ward', label: 'Ward', type: 'select' }],
        columns: [
          { key: 'rank', label: 'Rank', num: true }, { key: 'name', label: 'Segment' }, { key: 'ward', label: 'Ward' },
          { key: 'risk', label: 'Risk score', num: true, render: x => `${miniBar(x.risk)}${x.risk}` },
          { key: 'cause', label: 'Cause and confidence' },
          { key: 'status', label: 'Status', render: x => badge(x.status, 'segment'), text: x => statusText(x.status, 'segment') }
        ]
      });
    },
    update(st) {
      const ranked = [...st.segments].sort((a, b) => b.risk_score - a.risk_score);
      table.setRows(ranked.map((s, i) => ({ id: s.id, rank: i + 1, name: s.name, ward: s.ward, risk: s.risk_score, cause: s.cause ? `${s.cause} (${Math.round(s.cause_confidence * 100)}%)` : 'None identified', status: s.status, seg: s })));
      patch($('#rd', root), panel('Ward readiness', readiness(st), { flush: true }));
    }
  };
}

/** #/ops/analytics */
export function analyticsPage() {
  let root, segSel = null;
  return {
    crumbs: [OPS_CRUMB, { label: 'Analytics' }],
    mount(r) {
      root = r;
      r.innerHTML = pageHead('Analytics', 'Level, flow, rainfall, recurrence and outcomes.', '<label class="small" for="an-seg">Stretch for level chart</label><select id="an-seg"></select>') + '<div id="an" class="grid grid--2"></div>';
      $('#an-seg', r).addEventListener('change', e => { segSel = e.target.value; this.update(store.get()); });
    },
    update(st) {
      const sel = $('#an-seg', root);
      if (!sel.options.length) { sel.innerHTML = st.segments.map(s => `<option value="${s.id}">${esc(s.name)} (${esc(s.ward)})</option>`).join(''); }
      if (!segSel) segSel = (st.segments.find(s => s.status === 'problem') || st.segments[0] || {}).id;
      if (!segSel) { patch($('#an', root), emptyState('No segments available.')); return; }
      if (document.activeElement !== sel) sel.value = segSel;
      const seg = segById(st, segSel), m = st.metrics;
      const rs = m.rain_series || [];
      const outcomes = [['recovered', 'Recovered', 'ok'], ['partial', 'Partial', 'work'], ['failed', 'Failed', 'problem'], ['pending', 'Pending', 'unknown']].map(([k, l, c]) => ({ label: l, value: m.outcomes[k] || 0, cls: c }));
      const incCounts = st.segments.map(s => ({ label: s.name, value: st.incidents.filter(i => i.segment_id === s.id).length, cls: s.status === 'problem' ? 'problem' : s.status === 'under_work' ? 'work' : 'acc' })).sort((a, b) => b.value - a.value);
      patch($('#an', root), [
        panel('Water level over time', levelChart(st, segSel, `Water level for ${seg ? seg.name : ''}`)),
        panel('Rainfall and risk', rs.length ? lineChart({ series: [{ name: 'Rain (mm/h, left axis)', cls: 's1', pts: rs.map(p => [p.t, p.rain]) }, { name: 'Highest risk score (right axis)', cls: 's2', y2: true, pts: rs.map(p => [p.t, p.risk]) }], y2: true, ymin: 0, ymax: Math.max(40, Math.ceil(Math.max(...rs.map(p => p.rain), 1) / 20) * 20 + 20), y2max: 100, label: 'Rainfall compared with highest risk score' }) : emptyState('No rainfall readings yet.')),
        panel('Incidents per stretch', barH(incCounts, { label: 'Incidents per stretch' })),
        panel('Incident outcomes (verification result)', barH(outcomes, { label: 'Incident outcomes', lw: 100 }) + '<p class="chart-note">Counts from recorded recovery verifications in the backend.</p>'),
        panel('Response times (minutes)', barH([{ label: 'Assign crew', value: m.avg_response_min ?? 0 }, { label: 'Close incident', value: m.avg_clear_min ?? 0 }], { label: 'Response times', lw: 130, unit: ' min' }) + '<p class="chart-note">Average recorded times from the analytics endpoint.</p>')
      ].join(''));
    }
  };
}
