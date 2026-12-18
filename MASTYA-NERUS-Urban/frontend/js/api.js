import { clamp, round1 } from './util.js';

const BASE = window.MATSYA_API || '/api';
const SOURCE = window.MATSYA_SOURCE || 'simulation';
const POLL_MS = 3000;
const CENTER = [15.8497, 74.4977];

/* Default field crews created on first load when the backend has none. */
const DEFAULT_WORKERS = ['Crew A', 'Crew B', 'Crew C', 'Engineering cell', 'Crew E', 'Inspection team'];

const CAUSE_LABEL = {
  suspected_blockage: 'Suspected blockage',
  rainfall_overload: 'Rainfall overload',
  sensor_fault: 'Sensor fault',
  uncertain: 'Uncertain, inspection needed',
  normal: 'Normal'
};
const STAGE_MAP = {
  open: 'detected', assigned: 'assigned', acknowledged: 'assigned',
  inspection: 'under_work', in_progress: 'under_work',
  awaiting_verification: 'under_work', reopened: 'diagnosed', closed: 'closed'
};
const TASK_MAP = {
  assigned: 'offered', acknowledged: 'accepted',
  inspection: 'on_site', in_progress: 'on_site',
  awaiting_verification: 'complete', closed: 'complete'
};
const STEP_MAP = {
  open: ['detected', null], assigned: ['assigned', null],
  inspection: ['under_work', null], in_progress: ['under_work', null],
  awaiting_verification: ['under_work', 'complete'],
  verification_pending: ['verified', null],
  verification_verified: ['verified', 'recovered'],
  verification_failed: ['verified', 'failed'],
  closed: ['closed', null]
};
const ACTOR_MAP = {
  open: 'System', assigned: 'Control room', inspection: 'Field crew',
  in_progress: 'Field crew', awaiting_verification: 'Field crew',
  verification_pending: 'System (verification)', verification_verified: 'System (verification)',
  verification_failed: 'System (verification)', closed: 'System'
};

const crewIdOf = id => 'CR-' + String(id).padStart(2, '0');
const incidentIdOf = n => 'INC-' + n;
const workOrderOf = n => 'WO-' + (2000 + n);
const numOf = v => parseInt(String(v).split('-')[1], 10);
const ms = v => (v ? Date.parse(v) : null);

const state = {
  snapshot: null, listeners: new Set(), timer: null, busy: null,
  topology: null, workersChecked: false, timelines: new Map(), verifyAt: new Map()
};

async function request(path, options = {}) {
  const res = await fetch(BASE + path, { headers: { 'Content-Type': 'application/json' }, ...options });
  let body;
  try { body = await res.json(); } catch { throw new Error(`Backend returned ${res.status}`); }
  if (!res.ok || body.success === false) throw new Error(body.message || `Backend returned ${res.status}`);
  return body.data;
}

async function ensureWorkers() {
  if (state.workersChecked) return;
  const workers = await request('/workers');
  if (!workers.length) {
    for (const name of DEFAULT_WORKERS) {
      await request('/workers', { method: 'POST', body: JSON.stringify({ name, ward: 'Demo Ward' }) });
    }
  }
  state.workersChecked = true;
}

async function timelineFor(inc) {
  const cached = state.timelines.get(inc.incident_id);
  if (cached && cached.updated === inc.updated_at) return cached.rows;
  let rows = [];
  try { rows = await request(`/incidents/${inc.incident_id}/timeline`); } catch (e) { console.error(e); }
  state.timelines.set(inc.incident_id, { updated: inc.updated_at, rows });
  return rows;
}

async function autoVerify(incidents) {
  const now = Date.now();
  for (const inc of incidents) {
    if (inc.status !== 'awaiting_verification') continue;
    const last = state.verifyAt.get(inc.incident_id) || 0;
    if (now - last < 30000) continue;
    state.verifyAt.set(inc.incident_id, now);
    try { await request(`/incidents/${inc.incident_id}/verify`, { method: 'POST' }); } catch (e) { /* wait for next poll */ }
  }
}

function emptySnapshot() {
  return {
    time: Date.now(), running: true, speed: 1, rain_mm_h: 0, scenario: SOURCE, source: SOURCE,
    connected: false, stage: 'No data', segments: [], gateways: [], crews: [], incidents: [],
    metrics: {
      active_problems: 0, under_work: 0, unknown_segments: 0, sensors_total: 0, sensors_online: 0,
      offline_sensors: 0, gateways_offline: 0, incidents_open: 0, incidents_closed: 0,
      avg_response_min: null, avg_clear_min: null,
      outcomes: { recovered: 0, partial: 0, failed: 0, pending: 0 }, rain_series: []
    },
    history: {}
  };
}

function verificationOf(inc, rows) {
  if (inc.status === 'closed') return 'recovered';
  if (inc.status === 'reopened') return 'failed';
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].status === 'verification_verified') return 'recovered';
    if (rows[i].status === 'verification_failed') return 'failed';
  }
  return 'pending';
}

function buildHistory(upHist = [], downHist = []) {
  const downBy = new Map(downHist.map(r => [r.timestamp, r.water_level_cm]));
  const lastDown = downHist.length ? downHist[downHist.length - 1].water_level_cm : null;
  return upHist
    .map(r => ({ t: Date.parse(r.timestamp), upstream: r.water_level_cm, downstream: downBy.has(r.timestamp) ? downBy.get(r.timestamp) : lastDown }))
    .filter(p => p.t && p.upstream != null);
}

function buildSnapshot({ stations, readings, incidents, workers, analytics, histories, topology, timelines, network, now }) {
  const nowMs = Date.parse(now) || Date.now();
  const stationBy = new Map(stations.map(s => [s.station_id, s]));
  const readingBy = new Map(readings.map(r => [r.station_id, r]));
  const segmentBy = new Map((topology.edges || []).map(e => [e.segment_id, e]));

  /* Show the last known status. A station is offline only when it is inactive,
     has no reading at all, or its last reading reports a sensor fault. */
  const isOnline = station => {
    const r = readingBy.get(station.station_id);
    return !!(station.active && r && r.sensor_status === 'OK');
  };

  const mapped = incidents.map(inc => {
    const rows = timelines.get(inc.incident_id) || [];
    const edge = inc.segment_id ? segmentBy.get(inc.segment_id) : null;
    const cls = inc.classification || inc.analysis?.classification || {};
    const net = inc.analysis?.network || {};
    const factors = [
      { label: 'Severity', value: String(inc.severity || '—') },
      { label: 'Severity score', value: String(Math.round(inc.severity_score || 0)) }
    ];
    if (net.level_difference_cm != null) factors.push({ label: 'Level difference', value: `${net.level_difference_cm} cm` });
    if (cls.confidence != null) factors.push({ label: 'Diagnosis confidence', value: `${Math.round(cls.confidence)} %` });
    if (cls.reason) factors.push({ label: 'Diagnosis note', value: cls.reason });

    const timeline = rows.filter(r => STEP_MAP[r.status]).map(r => ({
      step: STEP_MAP[r.status][0], t: ms(r.timestamp), actor: ACTOR_MAP[r.status] || 'System',
      reason: r.notes || '', factors: null, result: STEP_MAP[r.status][1]
    }));
    const lastReason = [...timeline].reverse().find(t => t.reason)?.reason;
    const hasWork = !!(inc.assigned_at || inc.status !== 'open');

    return {
      id: incidentIdOf(inc.incident_id),
      numeric_id: inc.incident_id,
      station_id: inc.station_id,
      segment_id: inc.segment_id || null,
      detecting_sensor_id: edge ? edge.source : inc.station_id,
      cause: CAUSE_LABEL[cls.label] || (cls.label ? String(cls.label).replace(/_/g, ' ') : 'Under assessment'),
      cause_confidence: cls.confidence != null ? Math.round(cls.confidence) / 100 : 0,
      severity: inc.severity,
      stage: STAGE_MAP[inc.status] || 'detected',
      backend_status: inc.status,
      crew_id: inc.worker_id ? crewIdOf(inc.worker_id) : null,
      reason: lastReason || cls.reason || '',
      factors,
      opened_at: ms(inc.created_at),
      closed_at: ms(inc.closed_at),
      verification: verificationOf(inc, rows),
      escalated: (inc.reopen_count || 0) > 0 || inc.status === 'reopened' || ['high', 'critical'].includes(inc.severity),
      work_order: hasWork ? workOrderOf(inc.incident_id) : null,
      task_status: TASK_MAP[inc.status] || null,
      attempts: inc.reopen_count || 0,
      completed_by: inc.worker_id && ['awaiting_verification', 'closed'].includes(inc.status) ? [crewIdOf(inc.worker_id)] : [],
      timeline
    };
  });
  const mappedById = new Map(mapped.map(i => [i.numeric_id, i]));

  const openBySeg = new Map();
  incidents.forEach(inc => {
    if (inc.status !== 'closed' && inc.segment_id && !openBySeg.has(inc.segment_id)) openBySeg.set(inc.segment_id, inc);
  });
  const suspectBy = new Map((network?.suspected_blockages || []).map(s => [s.segment_id, s]));

  const segHistory = {};
  const segments = (topology.edges || []).map(edge => {
    const upStation = stationBy.get(edge.source), downStation = stationBy.get(edge.target);
    const upReading = readingBy.get(edge.source), downReading = readingBy.get(edge.target);
    const upOnline = upStation ? isOnline(upStation) : false;
    const downOnline = downStation ? isOnline(downStation) : false;
    const offline = !upOnline || !downOnline;
    const up = upReading ? upReading.water_level_cm : null;
    const down = downReading ? downReading.water_level_cm : null;
    const openInc = openBySeg.get(edge.segment_id);
    const inc = openInc ? mappedById.get(openInc.incident_id) : null;
    const suspect = suspectBy.get(edge.segment_id);

    let status = 'fixed';
    if (offline) status = 'unknown';
    else if (openInc) status = (openInc.status === 'open' || openInc.status === 'reopened') ? 'problem' : 'under_work';
    else if (suspect) status = 'problem';

    const capacity = upStation?.capacity_cm || 150;
    const fill = up != null ? clamp(up / capacity * 100, 0, 150) : 0;
    const risk = offline ? 0 : suspect ? Math.round(suspect.risk_score) : Math.round(clamp(fill * 0.45, 0, 100));
    const path = [[upStation?.latitude, upStation?.longitude], [downStation?.latitude, downStation?.longitude]];
    const history = buildHistory(histories[edge.source], histories[edge.target]);
    segHistory[edge.segment_id] = history;

    const factors = [
      { label: 'Upstream level', value: up != null ? `${round1(up)} cm` : 'No data' },
      { label: 'Downstream level', value: down != null ? `${round1(down)} cm` : 'No data' },
      { label: 'Level difference', value: up != null && down != null ? `${round1(up - down)} cm` : '—' },
      { label: 'Upstream fill', value: `${Math.round(fill)} %` },
      { label: 'Risk score', value: String(risk) }
    ];
    const sensor = (station, reading, online, role, position, detected) => ({
      id: station?.station_id || '—', name: station?.name || '', role, online,
      position, level_cm: reading ? reading.water_level_cm : null,
      last_reading_at: ms(reading?.timestamp), detected_blockage: !!detected
    });

    return {
      id: edge.segment_id, name: edge.name, ward: upStation?.ward || 'Unassigned',
      nallah: edge.channel_type === 'open_drain' ? 'Open drain' : (edge.channel_type || 'Drain'),
      path, status,
      upstream_level_cm: up, downstream_level_cm: down,
      risk_score: risk, readiness_score: clamp(Math.round(100 - risk * 0.7), 0, 100),
      predicted_overflow_min: null,
      cause: inc?.cause || (suspect ? CAUSE_LABEL.suspected_blockage : null),
      cause_confidence: inc?.cause_confidence || (suspect ? 0.6 : 0),
      factors,
      incident_id: inc ? inc.id : null,
      sensors: [
        sensor(upStation, upReading, upOnline, 'upstream', path[0], !!(openInc || suspect) && status !== 'fixed'),
        sensor(downStation, downReading, downOnline, 'downstream', path[1], false)
      ]
    };
  });

  const rain = readings.reduce((m, r) => Math.max(m, r.rainfall_mm_h || 0), 0);

  /* Rain and risk history from recorded telemetry. */
  const times = new Map();
  Object.values(histories).forEach(list => (list || []).forEach(r => {
    const t = Date.parse(r.timestamp);
    if (!t) return;
    const cur = times.get(t) || { t, rain: 0 };
    if (r.rainfall_mm_h != null) cur.rain = Math.max(cur.rain, r.rainfall_mm_h);
    times.set(t, cur);
  }));
  const rainSeries = [...times.values()].sort((a, b) => a.t - b.t).slice(-45).map(p => {
    let risk = 0;
    segments.forEach(seg => {
      const point = segHistory[seg.id]?.find(x => x.t === p.t);
      if (!point) return;
      const cap = stationBy.get(seg.sensors[0].id)?.capacity_cm || 150;
      const value = (point.upstream / cap) * 60 + Math.max(0, point.upstream - (point.downstream ?? point.upstream)) / 30 * 40;
      risk = Math.max(risk, clamp(value, 0, 100));
    });
    return { t: p.t, rain: p.rain, risk: Math.round(risk) };
  });

  const activeByWorker = new Map();
  incidents.forEach(inc => {
    if (inc.worker_id && inc.status !== 'closed' && inc.status !== 'reopened') activeByWorker.set(inc.worker_id, inc);
  });
  const crews = workers.map((w, i) => {
    const inc = activeByWorker.get(w.worker_id);
    return {
      id: crewIdOf(w.worker_id), name: w.name, type: w.ward || 'Field crew',
      status: w.available ? 'idle' : inc && ['assigned', 'acknowledged'].includes(inc.status) ? 'travelling' : 'working',
      segment_id: inc ? inc.segment_id : null,
      position: [CENTER[0] + ((i % 3) - 1) * 0.0018, CENTER[1] + (Math.floor(i / 3) - 0.5) * 0.0018],
      task: inc ? workOrderOf(inc.incident_id) : null
    };
  });

  const allSensors = [...new Map(segments.flatMap(s => s.sensors).map(s => [s.id, s])).values()];
  const cnt = st => segments.filter(s => s.status === st).length;
  const respMetrics = analytics?.response_metrics || {};
  const verif = analytics?.verification_metrics || {};
  const closed = mapped.filter(i => i.closed_at);
  const avg = a => a.length ? Math.max(1, Math.round(a.reduce((x, y) => x + y, 0) / a.length)) : null;
  const history = {};
  segments.forEach(s => { history[s.id] = segHistory[s.id] || []; });

  return {
    time: nowMs, running: true, speed: 1, rain_mm_h: rain,
    scenario: SOURCE === 'gateway' ? 'Gateway feed' : 'Simulation feed', source: SOURCE, connected: true,
    stage: cnt('problem') ? 'Blockage detected' : cnt('under_work') ? 'Crew at work' : cnt('unknown') ? 'Sensors offline' : 'Normal',
    segments, gateways: [], crews,
    incidents: mapped.sort((a, b) => b.opened_at - a.opened_at),
    metrics: {
      active_problems: cnt('problem'), under_work: cnt('under_work'), unknown_segments: cnt('unknown'),
      sensors_total: allSensors.length,
      sensors_online: allSensors.filter(s => s.online).length,
      offline_sensors: allSensors.filter(s => !s.online).length,
      gateways_offline: 0,
      incidents_open: mapped.filter(i => !i.closed_at).length,
      incidents_closed: closed.length,
      avg_response_min: respMetrics.assignment_minutes != null ? Math.round(respMetrics.assignment_minutes) : avg(mapped.map(i => { const a = i.timeline.find(t => t.step === 'assigned'); return a ? (a.t - i.opened_at) / 60000 : null; }).filter(v => v != null)),
      avg_clear_min: respMetrics.resolution_minutes != null ? Math.round(respMetrics.resolution_minutes) : avg(closed.map(i => (i.closed_at - i.opened_at) / 60000)),
      outcomes: {
        recovered: verif.successful_verifications || 0,
        partial: 0,
        failed: verif.failed_verifications || 0,
        pending: verif.pending_verifications || 0
      },
      rain_series: rainSeries
    },
    history
  };
}

function refresh() {
  if (state.busy) return state.busy;
  state.busy = (async () => {
    try {
      await ensureWorkers();
      if (!state.topology) state.topology = await request('/network');
      const [dashboard, incidents, workers, analytics] = await Promise.all([
        request(`/dashboard?source=${SOURCE}`),
        request(`/incidents?source=${SOURCE}`),
        request('/workers'),
        request(`/analytics?source=${SOURCE}`)
      ]);
      await autoVerify(incidents);
      const stations = dashboard.stations || [];
      const readings = dashboard.latest_readings || [];
      const histories = {};
      await Promise.all(stations.map(async s => {
        try { histories[s.station_id] = await request(`/telemetry/history/${encodeURIComponent(s.station_id)}?source=${SOURCE}&limit=90`); }
        catch (e) { histories[s.station_id] = []; }
      }));
      const timelines = new Map();
      await Promise.all(incidents.slice(0, 40).map(async inc => { timelines.set(inc.incident_id, await timelineFor(inc)); }));
      const snap = buildSnapshot({
        stations, readings, incidents, workers, analytics, histories,
        topology: state.topology, timelines, network: dashboard.network,
        now: dashboard.timestamp
      });
      state.snapshot = snap;
      state.listeners.forEach(cb => { try { cb(snap); } catch (e) { console.error(e); } });
    } catch (err) {
      console.error('Backend unavailable:', err);
      const lost = state.snapshot ? { ...state.snapshot, connected: false } : emptySnapshot();
      state.snapshot = lost;
      state.listeners.forEach(cb => { try { cb(lost); } catch (e) { console.error(e); } });
    } finally {
      state.busy = null;
    }
  })();
  return state.busy;
}

export const api = {
  getState: () => state.snapshot,

  subscribe(cb) {
    state.listeners.add(cb);
    if (!state.timer) {
      refresh();
      state.timer = setInterval(refresh, POLL_MS);
    } else if (state.snapshot) {
      cb(state.snapshot);
    }
    return () => {
      state.listeners.delete(cb);
      if (!state.listeners.size) { clearInterval(state.timer); state.timer = null; }
    };
  },

  async assignCrew(incidentId, crewId, actor = 'Control room operator') {
    try {
      await request(`/incidents/${numOf(incidentId)}/assign`, {
        method: 'POST',
        body: JSON.stringify({ worker_id: numOf(crewId), notes: `Assigned by ${actor}` })
      });
      await refresh();
      return { ok: true, work_order: workOrderOf(numOf(incidentId)) };
    } catch (e) { return { ok: false, error: e.message }; }
  },

  async updateTask(taskId, status) {
    const numeric = numOf(taskId) - 2000;
    try {
      if (status === 'accepted') {
        await request(`/incidents/${numeric}/progress`, { method: 'POST', body: JSON.stringify({ status: 'acknowledged', notes: 'Task accepted by field crew' }) });
      } else if (status === 'on_site') {
        await request(`/incidents/${numeric}/progress`, { method: 'POST', body: JSON.stringify({ status: 'inspection', notes: 'Crew on site' }) });
        await request(`/incidents/${numeric}/progress`, { method: 'POST', body: JSON.stringify({ status: 'in_progress', notes: 'Work started' }) });
      } else if (status === 'complete') {
        await request(`/incidents/${numeric}/progress`, { method: 'POST', body: JSON.stringify({ status: 'awaiting_verification', notes: 'Work completed by field crew' }) });
        state.verifyAt.set(numeric, Date.now());
        await request(`/incidents/${numeric}/verify`, { method: 'POST' });
      } else {
        return { ok: false, error: 'That step is not available yet.' };
      }
      await refresh();
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  },

  async listSensors() {
    const [stations, readings] = await Promise.all([
      request('/stations'),
      request(`/telemetry/latest?source=${SOURCE}`)
    ]);
    const by = new Map(readings.map(r => [r.station_id, r]));
    return stations.map(s => {
      const r = by.get(s.station_id);
      const t = r ? ms(r.timestamp) : null;
      return {
        id: s.station_id, name: s.name, ward: s.ward, lat: s.latitude, lng: s.longitude,
        capacity_cm: s.capacity_cm, status: s.active ? 'active' : 'retired',
        level_cm: r ? r.water_level_cm : null, last_reading_at: t,
        online: !!(s.active && r && r.sensor_status === 'OK')
      };
    });
  },

  async saveSensor(sensor) {
    try {
      const stations = await request('/stations');
      const exists = stations.some(s => s.station_id === sensor.id);
      const payload = {
        name: sensor.name, ward: sensor.ward || 'Unassigned',
        latitude: +sensor.lat, longitude: +sensor.lng,
        capacity_cm: +sensor.capacity_cm, active: sensor.status !== 'retired'
      };
      if (exists) {
        await request(`/stations/${encodeURIComponent(sensor.id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await request('/stations', { method: 'POST', body: JSON.stringify({ station_id: sensor.id, ...payload }) });
      }
      await refresh();
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  }
};
