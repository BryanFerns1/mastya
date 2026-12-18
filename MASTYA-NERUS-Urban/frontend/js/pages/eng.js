import { $, esc, fmtDate, fmtDateTime, fmtMin, patch, emptyState, panel, pageHead } from '../util.js';
import { badge, badgeRaw, verifBadge, dataTable, barH, timelineHtml, incidentSteps, VERIF, STATUS, openModal, toasts } from '../ui.js';
import { segById, crewById, allSensors } from '../store.js';
import { api } from '../api.js';
import { auth, ROLES } from '../auth.js';
import { levelChart } from './ops.js';

const ENG_CRUMB = { label: 'Engineer / Supervisor' };
const actorName = () => `${ROLES[auth.user.role].short} ${auth.user.name}`;
const idleCrews = st => st.crews.filter(c => c.status === 'idle' && !c.task);

async function runAssign(incId, crewId) {
  const r = await api.assignCrew(incId, crewId, actorName());
  if (r && r.ok === false) toasts.show({ text: r.error || 'Assignment failed.', level: 'problem' });
  else toasts.show({ text: `Crew assigned. Work order ${r.work_order || ''}.`, level: 'work' });
}

/** #/eng/review: escalated cases with evidence and decisions. */
export function engReviewPage() {
  let table, root, last, selId = null, reCrew = '';
  const evidenceLive = (st, inc) => {
    const seg = segById(st, inc.segment_id);
    const why = inc.backend_status === 'reopened' || inc.verification === 'failed'
      ? 'Failed fix. Verification did not recover levels after crew work.'
      : inc.severity === 'critical' ? 'Critical severity. Engineer review is required.'
      : inc.verification === 'recovered' ? 'Resolved after repair.' : 'High severity alert flagged for engineer review.';
    return `<p><strong>Reason for escalation:</strong> ${esc(why)}</p>
      ${facts([['Segment', esc(seg ? seg.name : '—')], ['Ward', esc(seg ? seg.ward : '')], ['Detecting station', `<span class="mono">${esc(inc.detecting_sensor_id)}</span>`], ['Cause', esc(inc.cause || 'Under assessment')], ['Attempts so far', inc.attempts || 0], ['Verification', verifBadge(inc.verification)], ['Latest reason', esc(inc.reason)]])}
      ${seg ? levelChart(st, inc.segment_id, `Level evidence for ${seg.name}`) : ''}
      ${inc.factors && inc.factors.length ? `<ul class="factor-list">${inc.factors.map(f => `<li><span>${esc(f.label)}</span><b>${esc(f.value)}</b></li>`).join('')}</ul>` : ''}
      <details><summary>Timeline (${(inc.timeline || []).length} entries)</summary>${timelineHtml(incidentSteps(inc))}</details>`;
  };
  const actionsHtml = (st, inc) => {
    if (inc.closed_at) return '<p class="muted">This case is closed.</p>';
    const idle = idleCrews(st), has = !!inc.crew_id;
    if (!reCrew || !idle.some(c => c.id === reCrew)) reCrew = idle[0] ? idle[0].id : '';
    const canAssign = !has && ['open', 'reopened'].includes(inc.backend_status);
    if (!canAssign) return `<p class="hint small muted">${has ? 'A crew is already assigned to this case.' : 'This case is waiting for recovery verification.'}</p>`;
    const sug = idle[0];
    return `<div class="row"><button type="button" class="btn btn--primary" data-act="approve" data-id="${esc(inc.id)}" ${!sug ? 'disabled' : ''}>Approve${sug ? ': ' + esc(sug.name) : ''}</button>
      <select id="re-crew" aria-label="Crew for reassignment" ${!idle.length ? 'disabled' : ''}>${idle.map(c => `<option value="${c.id}" ${c.id === reCrew ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <button type="button" class="btn" data-act="reassign" data-id="${esc(inc.id)}" ${!idle.length ? 'disabled' : ''}>Reassign</button></div>
      <p class="hint small muted">${sug ? `Approve assigns the first available crew (${esc(sug.name)}). Reassign uses the crew selected.` : 'No crew is available at the moment.'}</p>`;
  };
  return {
    crumbs: [ENG_CRUMB, { label: 'Review queue' }],
    mount(r) {
      root = r;
      r.innerHTML = pageHead('Escalated cases', 'Critical alerts, failed fixes and reopened cases that need an engineer decision.') + '<div class="grid grid--side"><div id="tb"></div><section class="panel"><div class="panel__h"><h2 id="ev-h">Evidence</h2></div><div class="panel__b"><div id="ev-live"></div><div id="ev-act"></div></div></section></div>';
      table = dataTable($('#tb', r), {
        label: 'Escalated cases', rowKey: x => x.id, csvName: 'escalated-cases', sort: { key: 'opened', dir: 'desc' }, empty: 'No escalated cases.',
        filters: [{ key: 'state', label: 'Case', options: [{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }] }],
        columns: [
          { key: 'id', label: 'Incident', render: x => `<button type="button" class="link-btn mono" data-act="pick" data-id="${esc(x.id)}">${esc(x.id)}</button>` },
          { key: 'segment', label: 'Segment' }, { key: 'ward', label: 'Ward' }, { key: 'reason', label: 'Reason' },
          { key: 'verification', label: 'Verification', render: x => verifBadge(x.verification), text: x => (VERIF[x.verification] || VERIF.pending)[1] },
          { key: 'state', label: 'Case', render: x => x.state === 'open' ? badgeRaw('problem', 'Open') : badgeRaw('fixed', 'Closed'), text: x => x.state },
          { key: 'opened', label: 'Opened', num: true, render: x => fmtDateTime(x.opened), text: x => fmtDateTime(x.opened) }
        ]
      });
      r.addEventListener('click', async e => {
        const b = e.target.closest('[data-act]'); if (!b || !last) return;
        const id = b.dataset.id || selId, act = b.dataset.act;
        if (act === 'pick') { selId = id; reCrew = ''; this.update(last); }
        if (act === 'approve') { const idle = idleCrews(last), sug = idle[0]; if (sug) await runAssign(id, sug.id); }
        if (act === 'reassign') { const v = $('#re-crew', r); if (v && v.value) await runAssign(id, v.value); }
      });
      r.addEventListener('change', e => { if (e.target.id === 're-crew') reCrew = e.target.value; });
    },
    update(st) {
      last = st;
      const esc_ = st.incidents.filter(i => i.escalated);
      table.setRows(esc_.map(i => { const s = segById(st, i.segment_id); return { id: i.id, segment: s ? s.name : '—', ward: s ? s.ward : '', reason: i.backend_status === 'reopened' || i.verification === 'failed' ? 'Failed fix' : i.severity === 'critical' ? 'Critical severity' : 'High severity', verification: i.verification, state: i.closed_at ? 'closed' : 'open', opened: i.opened_at }; }));
      let inc = esc_.find(i => i.id === selId) || esc_.find(i => !i.closed_at) || esc_[0];
      if (inc) selId = inc.id;
      if (!inc) { patch($('#ev-live', root), emptyState('No escalated cases to review.')); patch($('#ev-act', root), ''); $('#ev-h', root).textContent = 'Evidence'; return; }
      $('#ev-h', root).textContent = `Evidence: ${inc.id}`;
      patch($('#ev-live', root), evidenceLive(st, inc)); patch($('#ev-act', root), actionsHtml(st, inc));
    }
  };
}

const facts = rows => `<dl class="facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;

/** #/eng/hotspots */
export function engHotspotsPage() {
  let table, root;
  return {
    crumbs: [ENG_CRUMB, { label: 'Hotspots' }],
    mount(r) {
      root = r;
      r.innerHTML = pageHead('Recurring blockage hotspots', 'Stretches with the most incidents on record.') + '<div class="stack"><div id="hc"></div><div id="tb"></div></div>';
      table = dataTable($('#tb', r), {
        label: 'Hotspots', rowKey: x => x.id, csvName: 'hotspots', sort: { key: 'count', dir: 'desc' },
        filters: [{ key: 'ward', label: 'Ward', type: 'select' }],
        columns: [
          { key: 'name', label: 'Segment' }, { key: 'ward', label: 'Ward' },
          { key: 'count', label: 'Incidents on record', num: true },
          { key: 'open', label: 'Open now', num: true },
          { key: 'since', label: 'Days since last closed', num: true, sortValue: x => x.since == null ? 99999 : x.since },
          { key: 'last', label: 'Last incident', render: x => fmtDateTime(x.lastAt), text: x => fmtDateTime(x.lastAt) },
          { key: 'risk', label: 'Risk score', num: true },
          { key: 'status', label: 'Status', render: x => badge(x.status, 'segment'), text: x => STATUS[x.status].label }
        ]
      });
    },
    update(st) {
      const rows = st.segments.map(s => {
        const incs = st.incidents.filter(i => i.segment_id === s.id);
        const closed = incs.filter(i => i.closed_at).map(i => i.closed_at).sort((a, b) => b - a)[0];
        const lastAt = incs.length ? Math.max(...incs.map(i => i.opened_at)) : null;
        return { id: s.id, name: s.name, ward: s.ward, count: incs.length, open: incs.filter(i => !i.closed_at).length, since: closed ? Math.round((st.time - closed) / 86400000) : null, lastAt, risk: s.risk_score, status: s.status };
      });
      table.setRows(rows);
      patch($('#hc', root), panel('Incidents on record per stretch', barH([...rows].sort((a, b) => b.count - a.count).map(x => ({ label: x.name, value: x.count })), { lw: 270, label: 'Incidents per stretch' })));
    }
  };
}

/** #/eng/reports: printable weekly summary. */
export function engReportsPage() {
  let root, gen = null;
  const t = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}">None in this period.</td></tr>`}</tbody></table>`;
  return {
    crumbs: [ENG_CRUMB, { label: 'Weekly report' }],
    mount(r) {
      root = r;
      r.innerHTML = pageHead('Weekly summary', 'Printable. Use Print and choose Save as PDF if needed.', '<button type="button" class="btn btn--primary no-print" id="print">Print report</button>') + '<article class="report" id="rep" aria-label="Weekly summary report"></article>';
      $('#print', r).addEventListener('click', () => window.print());
    },
    update(st) {
      if (!gen) gen = st.time;
      const from = gen - 7 * 86400000, inWeek = st.incidents.filter(i => i.opened_at >= from), m = st.metrics;
      const counts = st.segments.map(s => ({ s, n: st.incidents.filter(i => i.segment_id === s.id).length })).sort((a, b) => b.n - a.n).slice(0, 5);
      const off = allSensors(st).filter(s => !s.online);
      patch($('#rep', root), `<div class="small muted">Belagavi City Corporation</div><h1>Drain health weekly summary</h1><p>Period: ${fmtDate(from)} to ${fmtDate(gen)}. Prepared by ${esc(auth.user.name)} (${esc(ROLES[auth.user.role].label)}).</p>
        <h2>1. Summary</h2>${t(['Measure', 'Value'], [['Incidents opened', inWeek.length], ['Incidents closed', inWeek.filter(i => i.closed_at).length], ['Open now', m.incidents_open], ['Escalated to engineer', inWeek.filter(i => i.escalated).length], ['Average time to assign a crew', m.avg_response_min == null ? '—' : fmtMin(m.avg_response_min)], ['Average time to close', m.avg_clear_min == null ? '—' : fmtMin(m.avg_clear_min)], ['Verification recovered', inWeek.filter(i => i.verification === 'recovered').length], ['Verification failed', inWeek.filter(i => i.attempts > 0 || i.verification === 'failed').length]])}
        <h2>2. Incidents</h2>${t(['Incident', 'Segment', 'Cause', 'Opened', 'Closed', 'Verification'], inWeek.map(i => { const s = segById(st, i.segment_id); return [esc(i.id), esc(s ? s.name : '—'), esc(i.cause || 'Under assessment'), fmtDateTime(i.opened_at), fmtDateTime(i.closed_at), (VERIF[i.verification] || VERIF.pending)[1]]; }))}
        <h2>3. Hotspots, most incidents on record</h2>${t(['Segment', 'Ward', 'Incidents on record', 'Risk score'], counts.map(x => [esc(x.s.name), esc(x.s.ward), x.n, x.s.risk_score]))}
        <h2>4. Network health</h2><p>Stations reporting: ${m.sensors_online} of ${m.sensors_total}.</p>${t(['Offline station', 'Segment', 'Last reading'], off.map(s => [esc(s.id), esc(s.seg.name), fmtDateTime(s.last_reading_at)]))}
        <div class="sign"><div>Prepared by</div><div>Reviewed by (Executive Engineer)</div></div>`);
    }
  };
}
