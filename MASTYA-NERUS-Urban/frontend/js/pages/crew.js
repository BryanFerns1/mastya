import { $, esc, fmtNum, fmtDateTime, patch, emptyState, panel, pageHead } from '../util.js';
import { badge, statusIcon, verifBadge, dataTable, VERIF, STATUS } from '../ui.js';
import { createCityMap } from '../map.js';
import { segById, crewById, incStatus } from '../store.js';
import { api } from '../api.js';
import { toasts } from '../ui.js';

const CREW_CRUMB = { label: 'Field Crew' };
const facts = rows => `<dl class="facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
const TASK_ORDER = ['offered', 'accepted', 'on_site', 'complete'];
const TASK_BTNS = [['accepted', 'Accept'], ['on_site', 'On site'], ['complete', 'Work complete']];
const SAFETY = {
  common: ['Wear a high-visibility vest, gloves and boots.', 'Work from the bank. Do not enter the channel while the level is rising.', 'Place barricades and signs before starting.'],
  'Suspected blockage': ['Use long-handled tools. The channel may contain sharp debris.', 'Keep removed material clear of the channel edge.'],
  'Rainfall overload': ['Work from the bank. Water levels can rise quickly.', 'Watch for fast flow before entering the area.'],
  'Sensor fault': ['Check the sensor mounting and cable before any channel work.', 'Report the fault to the control room.'],
  'Uncertain, inspection needed': ['Inspect from a safe position and photograph the location.', 'Do not enter the channel.']
};

function taskButtons(inc) {
  const idx = TASK_ORDER.indexOf(inc.task_status);
  return `<div class="task__acts">${TASK_BTNS.map(([s, l], i) => {
    const done = idx > i, ok = idx === i;
    return `<button type="button" class="btn btn--lg ${ok ? 'btn--primary' : ''}" data-act="task" data-wo="${esc(inc.work_order)}" data-status="${s}" data-done="${done}" ${ok ? '' : 'disabled'}>${done ? statusIcon('fixed') + ' ' : ''}${l}</button>`;
  }).join('')}</div><p class="small muted">${idx >= 3 ? 'Work complete reported. The control room is verifying levels.' : `Next step: ${TASK_BTNS[Math.max(0, idx)][1]}.`}</p>`;
}

function bindTaskButtons(root) {
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-act=task]'); if (!b || b.disabled) return;
    b.disabled = true;
    const r = await api.updateTask(b.dataset.wo, b.dataset.status);
    if (r && r.ok === false) toasts.show({ text: r.error || 'Update failed.', level: 'problem' });
    else toasts.show({ text: `Task updated: ${TASK_BTNS.find(x => x[0] === b.dataset.status)[1]}.`, level: 'ok' });
  });
}

const myTasks = (st, u) => st.incidents.filter(i => i.crew_id === u.crew_id && i.work_order && !i.closed_at);

/** #/crew/tasks */
export function crewTasksPage(ctx) {
  let root;
  return {
    crumbs: [CREW_CRUMB, { label: 'My tasks' }],
    mount(r) { root = r; r.innerHTML = pageHead('My tasks') + '<div id="cb"></div><div id="tl"></div>'; bindTaskButtons(r); },
    update(st) {
      const crew = crewById(st, ctx.user.crew_id), tasks = myTasks(st, ctx.user);
      patch($('#cb', root), `<div class="crewbar"><div><span class="muted small">Crew</span><br><strong>${esc(crew ? crew.name : ctx.user.crew_id)}</strong></div><div><span class="muted small">Status</span><br><strong>${esc(crew ? crew.status : '—')}</strong></div></div>`);
      patch($('#tl', root), tasks.length ? tasks.map(i => {
        const seg = segById(st, i.segment_id), s = incStatus(i);
        return `<article class="task task--${STATUS[s].cls}"><div class="task__top"><span class="mono"><strong>${esc(i.work_order)}</strong></span>${badge(s)}</div>
          <h2><a href="#/crew/tasks/${esc(i.id)}">${esc(seg ? seg.name : i.detecting_sensor_id)}</a></h2>
          <p class="muted">${esc(seg ? seg.ward : '')}. Station <span class="mono">${esc(i.detecting_sensor_id)}</span></p>
          <p><strong>Cause:</strong> ${esc(i.cause || 'Under assessment')}</p>
          ${taskButtons(i)}<p><a href="#/crew/tasks/${esc(i.id)}">Open task detail</a></p></article>`;
      }).join('') : emptyState('No tasks assigned. New tasks appear here when the control room assigns your crew.'));
    }
  };
}

/** #/crew/tasks/:id */
export function crewTaskDetailPage(ctx) {
  const id = ctx.params.id; let root, map;
  return {
    crumbs: [CREW_CRUMB, { label: 'My tasks', href: '#/crew/tasks' }, { label: id }],
    mount(r) { root = r; r.innerHTML = '<div id="td-head"></div><div class="minimap" id="tm-slot" role="region" aria-label="Task location map" hidden></div><div id="td"></div>'; bindTaskButtons(r); },
    update(st) {
      const inc = st.incidents.find(i => i.id === id), el = $('#td', root), slot = $('#tm-slot', root);
      if (!inc) { slot.hidden = true; patch($('#td-head', root), `${pageHead('Task not found')}${emptyState(`No task with ID ${id}.`)}<p><a href="#/crew/tasks">Back to my tasks</a></p>`); return; }
      const seg = segById(st, inc.segment_id), mine = inc.crew_id === ctx.user.crew_id || (inc.completed_by || []).includes(ctx.user.crew_id), s = incStatus(inc);
      const notes = SAFETY.common.concat(SAFETY[inc.cause] || []);
      const sRows = seg ? seg.sensors.map(x => `<tr><td class="mono">${esc(x.id)}</td><td>${x.role === 'upstream' ? 'Upstream' : 'Downstream'}</td><td class="num">${fmtNum(x.level_cm)}</td><td>${badge(x.online ? seg.status : 'unknown')}</td></tr>`).join('') : '';
      patch($('#td-head', root), `<div class="ph"><div><h1>${esc(seg ? seg.name : inc.detecting_sensor_id)}</h1><p><span class="mono">${esc(inc.work_order || 'No work order')}</span>. ${esc(seg ? seg.ward : '')}</p></div>${badge(s)}</div>${mine ? '' : '<div class="demo-warn">This task is not assigned to your crew.</div>'}`);
      patch(el, `<div class="stack">
          ${mine && !inc.closed_at && inc.work_order ? panel('Status', taskButtons(inc)) : ''}
          ${panel('Station pair', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th class="plain">Station</th><th class="plain">Role</th><th class="plain num">Level (cm)</th><th class="plain">Status</th></tr></thead><tbody>${sRows}</tbody></table></div>`, { flush: true })}
          ${panel('Cause and reason', facts([['Cause', esc(inc.cause || 'Under assessment')], ['Confidence', seg && seg.cause ? Math.round(seg.cause_confidence * 100) + '%' : '—'], ['Reason', esc(inc.reason)]]))}
          ${panel('Safety notes', `<ul class="list-disc safety">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`)}
        </div>`);
      if (!seg) { slot.hidden = true; return; }
      slot.hidden = false;
      if (!map) map = createCityMap(slot, { compact: true, focusSegment: inc.segment_id });
      map.update(st);
    },
    destroy() { if (map) map.destroy(); }
  };
}

/** #/crew/history */
export function crewHistoryPage(ctx) {
  let table;
  return {
    crumbs: [CREW_CRUMB, { label: 'History' }],
    mount(r) {
      r.innerHTML = pageHead('Completed tasks') + '<div id="tb"></div>';
      table = dataTable($('#tb', r), {
        label: 'Completed tasks', rowKey: x => x.id, rowHref: x => `#/crew/tasks/${x.id}`, csvName: 'task-history', sort: { key: 'done', dir: 'desc' }, empty: 'No completed tasks yet.',
        columns: [
          { key: 'wo', label: 'Work order', mono: true }, { key: 'segment', label: 'Segment', render: x => `<a href="#/crew/tasks/${esc(x.id)}">${esc(x.segment)}</a>` }, { key: 'ward', label: 'Ward' }, { key: 'cause', label: 'Cause' },
          { key: 'verification', label: 'Result', render: x => verifBadge(x.verification), text: x => (VERIF[x.verification] || VERIF.pending)[1] },
          { key: 'done', label: 'Closed', num: true, render: x => fmtDateTime(x.done), text: x => fmtDateTime(x.done) }
        ]
      });
    },
    update(st) {
      table.setRows(st.incidents.filter(i => (i.completed_by || []).includes(ctx.user.crew_id)).map(i => { const s = segById(st, i.segment_id); return { id: i.id, wo: i.work_order || '—', segment: s ? s.name : '—', ward: s ? s.ward : '', cause: i.cause || '', verification: i.verification, done: i.closed_at || i.opened_at }; }));
    }
  };
}
