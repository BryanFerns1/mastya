import { api } from './api.js';
import { auth } from './auth.js';
import { toasts } from './ui.js';

const store = (() => {
  let state = null, prev = null, lost = false, lastRecv = 0, unsub = null, staleTimer = null, error = null, noteSeq = 0;
  const listeners = new Set(), notes = [];

  const emit = () => listeners.forEach(cb => { try { cb(state); } catch (e) { console.error(e); } });

  function degrade(raw) {
    return {
      ...raw, connected: false,
      segments: raw.segments.map(s => ({ ...s, status: 'unknown', sensors: s.sensors.map(x => ({ ...x, online: false, detected_blockage: false })) }))
    };
  }

  function wants(kind) {
    const u = auth.user; if (!u) return false;
    if (kind === 'conn') return true;
    if (u.role === 'ops') return true;
    if (u.role === 'eng') return ['escalated', 'failed', 'verified'].includes(kind);
    if (u.role === 'crew') return kind === 'assigned';
    return false;
  }
  function hrefFor(kind, id) {
    const r = auth.user && auth.user.role;
    if (r === 'ops') return kind === 'offline' ? `#/ops/sensors/${id}` : `#/ops/incidents/${id}`;
    if (r === 'eng') return '#/eng/review';
    if (r === 'crew') return '#/crew/tasks';
    return '#/admin/sensors';
  }
  function notify(kind, level, text, id) {
    if (!wants(kind)) return;
    const n = { id: ++noteSeq, t: Date.now(), level, text, href: hrefFor(kind, id), read: false };
    notes.unshift(n); if (notes.length > 40) notes.pop();
    toasts.show({ text, level, href: n.href });
  }

  function diff(p, n) {
    const old = new Map(p.incidents.map(i => [i.id, i])), seg = new Map(n.segments.map(s => [s.id, s]));
    n.incidents.forEach(i => {
      const o = old.get(i.id), name = seg.get(i.segment_id)?.name || i.segment_id;
      if (!o) { if (!i.closed_at) notify('new', 'problem', `New alert: blockage suspected at ${i.detecting_sensor_id}, ${name}.`, i.id); return; }
      if (!o.escalated && i.escalated && !i.closed_at) notify('escalated', 'problem', `${i.id} escalated to engineer review: ${name}.`, i.id);
      if (!o.crew_id && i.crew_id) { const c = n.crews.find(x => x.id === i.crew_id); notify('assigned', 'work', `${c ? c.name : 'Crew'} assigned to ${i.detecting_sensor_id}, work order ${i.work_order}.`, i.id); }
      if (o.verification !== i.verification) {
        if (i.verification === 'recovered') notify('verified', 'ok', `Verification recovered at ${name}. Status is now Fixed / OK.`, i.id);
        if (i.verification === 'failed') notify('failed', 'problem', `Verification failed at ${name}. Returned to Problem.`, i.id);
      }
    });
    const was = new Map();
    p.segments.forEach(s => s.sensors.forEach(x => was.set(x.id, x.online)));
    n.segments.forEach(s => s.sensors.forEach(x => {
      if (was.get(x.id) === true && !x.online) notify('offline', 'unknown', `Sensor ${x.id} is offline.`, x.id);
    }));
  }

  function handle(raw) {
    lastRecv = Date.now();
    const wasLost = lost;
    lost = raw.connected === false;
    const next = lost ? degrade(raw) : raw;
    if (prev && !lost && !wasLost) diff(prev, next);
    if (!lost) prev = next;
    if (lost !== wasLost) notify('conn', lost ? 'unknown' : 'ok', lost ? 'Connection to the backend is lost. Sensors are shown as unknown.' : 'Connection to the backend is restored.', null);
    state = next; error = null; emit();
  }

  return {
    start() {
      this.stop();
      try { unsub = api.subscribe(handle); } catch (e) { error = e; emit(); }
      staleTimer = setInterval(() => {
        if (state && !lost && Date.now() - lastRecv > 12000) { lost = true; state = degrade(state); notify('conn', 'unknown', 'No data received from the backend for 12 seconds. Sensors are shown as unknown.', null); emit(); }
      }, 3000);
    },
    stop() { if (unsub) unsub(); unsub = null; clearInterval(staleTimer); state = prev = null; lost = false; notes.length = 0; },
    get: () => state,
    on(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    isLost: () => lost,
    lastRecv: () => lastRecv,
    error: () => error,
    notes,
    unread: () => notes.filter(n => !n.read).length,
    markRead() { notes.forEach(n => { n.read = true; }); }
  };
})();

export { store };

export const segById = (st, id) => st.segments.find(s => s.id === id);
export const crewById = (st, id) => st.crews.find(c => c.id === id);

/** One entry per station, with the first stretch it belongs to. */
export function allSensors(st) {
  const seen = new Map();
  for (const seg of st.segments) {
    for (const s of seg.sensors) {
      if (seen.has(s.id)) continue;
      seen.set(s.id, { ...s, segment_id: seg.id, segment: seg.name, ward: seg.ward, nallah: seg.nallah, status: s.online ? seg.status : 'unknown', seg });
    }
  }
  return [...seen.values()];
}

/** Status of an incident as shown to users. */
export function incStatus(i) {
  if (i.closed_at || i.stage === 'verified' || i.stage === 'closed') return 'fixed';
  return i.crew_id && (i.stage === 'assigned' || i.stage === 'under_work') ? 'under_work' : 'problem';
}

export const TASK_LABEL = { offered: 'Awaiting acceptance', accepted: 'Accepted, travelling', on_site: 'On site', complete: 'Work complete' };
