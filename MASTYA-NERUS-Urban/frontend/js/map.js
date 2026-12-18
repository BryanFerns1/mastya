import { $, esc, clamp, fmtNum, fmtTime } from './util.js';
import { badge, lampSvg, STATUS } from './ui.js';
import { segById, crewById } from './store.js';

const MAP_CENTER = [15.8497, 74.4977];
/* Illustrative ward outlines and roads for the Belagavi area. Not survey data. */
const WARDS = {
  'Ward 07': [[15.8660, 74.4830], [15.8660, 74.4950], [15.8565, 74.4950], [15.8565, 74.4830]],
  'Ward 09': [[15.8565, 74.4950], [15.8565, 74.5050], [15.8480, 74.5050], [15.8480, 74.4950]],
  'Ward 12': [[15.8480, 74.5050], [15.8480, 74.5230], [15.8280, 74.5230], [15.8280, 74.5050]],
  'Ward 15': [[15.8620, 74.4680], [15.8620, 74.4830], [15.8510, 74.4830], [15.8510, 74.4680]],
  'Ward 18': [[15.8510, 74.4770], [15.8510, 74.4960], [15.8300, 74.4960], [15.8300, 74.4770]],
  'Ward 21': [[15.8280, 74.4900], [15.8280, 74.5180], [15.8080, 74.5180], [15.8080, 74.4900]]
};
const AREAS = [
  { name: 'Camp', pos: [15.8640, 74.5040] }, { name: 'Fort area', pos: [15.8590, 74.5100] }, { name: 'Tilakwadi', pos: [15.8450, 74.5170] },
  { name: 'Shahapur', pos: [15.8250, 74.5150] }, { name: 'Khanapur Road', pos: [15.8575, 74.4640] }, { name: 'Udyambag', pos: [15.8380, 74.4820] },
  { name: 'Vadgaon', pos: [15.8160, 74.4980] }, { name: 'Angol', pos: [15.8120, 74.5230] }
];
const OFFLINE_WATER = [
  [[15.8545, 74.5110], [15.8548, 74.5140], [15.8522, 74.5148], [15.8515, 74.5115]],
  [[15.8200, 74.4860], [15.8215, 74.4900], [15.8185, 74.4920], [15.8170, 74.4880]]
];
const OFFLINE_ROADS = (() => {
  const major = [
    [[15.8780, 74.4650], [15.8600, 74.4850], [15.8470, 74.4990], [15.8340, 74.5090], [15.8200, 74.5190], [15.8050, 74.5300]],
    [[15.8450, 74.4400], [15.8480, 74.4650], [15.8505, 74.4830], [15.8500, 74.4980]],
    [[15.8420, 74.5000], [15.8400, 74.5200], [15.8390, 74.5400]],
    [[15.8750, 74.5200], [15.8600, 74.5300], [15.8300, 74.5350], [15.8100, 74.5280]],
    [[15.8660, 74.5050], [15.8580, 74.5000], [15.8500, 74.4980]]
  ].map(pts => ({ cls: 'major', pts }));
  let s = 7; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const minor = [];
  for (let i = 0; i < 46; i++) {
    let lat = 15.805 + rnd() * 0.065, lng = 74.465 + rnd() * 0.065, a = rnd() * Math.PI; const pts = [[lat, lng]];
    for (let k = 0; k < 5; k++) { a += (rnd() - 0.5) * 0.7; lat += Math.sin(a) * 0.0034; lng += Math.cos(a) * 0.0034; pts.push([lat, lng]); }
    minor.push({ cls: 'minor', pts });
  }
  return minor.concat(major);
})();
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function createLeafletBackend(el, { onTilesFailed }) {
  const map = L.map(el, { zoomControl: true, attributionControl: true }).setView(MAP_CENTER, 14);
  let loaded = 0, errors = 0, failed = false;
  const fail = () => { if (!failed && !loaded) { failed = true; onTilesFailed && onTilesFailed(); } };
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  tiles.on('tileload', () => { loaded++; });
  tiles.on('tileerror', () => { errors++; if (errors >= 4) fail(); });
  const timer = setTimeout(fail, 9000);
  if (navigator.onLine === false) setTimeout(fail, 0);
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
  const groups = {};
  const grp = n => groups[n] || (groups[n] = L.layerGroup().addTo(map));
  return {
    kind: 'leaflet',
    addPolyline(group, pts, st, o = {}) {
      const l = L.polyline(pts, { color: st.color, weight: st.weight, opacity: st.opacity ?? 1, dashArray: st.dash || null, className: st.cls || '', lineCap: st.cap || 'round', lineJoin: 'round', interactive: !!(o.onClick || o.tip) });
      if (o.onClick) l.on('click', () => o.onClick());
      if (o.tip) l.bindTooltip(() => o.tip(), { sticky: true, className: 'maptip', opacity: 1 });
      grp(group).addLayer(l); return { remove() { grp(group).removeLayer(l); } };
    },
    addPolygon(group, pts, st) {
      const l = L.polygon(pts, { color: st.color, weight: st.weight, dashArray: st.dash || null, fill: false, interactive: false, className: 'ward-poly' });
      grp(group).addLayer(l); return { remove() { grp(group).removeLayer(l); } };
    },
    addMarker(group, ll, html, o = {}) {
      const icon = L.divIcon({ className: 'mkwrap', html, iconSize: [0, 0], iconAnchor: [0, 0] });
      const m = L.marker(ll, { icon, keyboard: !!o.onClick, zIndexOffset: o.z || 0, interactive: !!(o.onClick || o.tip) });
      if (o.onClick) m.on('click', () => o.onClick());
      if (o.tip) m.bindTooltip(() => o.tip(), { direction: 'top', offset: [0, -14], className: 'maptip', opacity: 1 });
      grp(group).addLayer(m); return { remove() { grp(group).removeLayer(m); }, setLatLng(p) { m.setLatLng(p); } };
    },
    setGroupVisible(n, v) { const g = grp(n); v ? map.addLayer(g) : map.removeLayer(g); },
    flyTo(ll, z) { map.flyTo(ll, z, { duration: 0.8 }); },
    fitBounds(pts, maxZ) { map.fitBounds(pts, { padding: [50, 50], maxZoom: maxZ || 15 }); },
    invalidate() { map.invalidateSize(); },
    destroy() { clearTimeout(timer); map.remove(); }
  };
}

function createSvgBackend(host) {
  host.classList.add('svgmap'); host.tabIndex = 0; host.setAttribute('role', 'application');
  host.setAttribute('aria-label', 'Offline street map of Belagavi, illustrative. Drag to pan. Plus and minus keys zoom.');
  host.innerHTML = '<svg class="svgmap__svg" aria-hidden="true"><g data-g="base"></g><g data-g="dyn"></g></svg><div class="svgmap__mk"></div><div class="svgmap__zoom"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">&minus;</button></div><div class="svgmap__scale"><div data-l></div><span></span></div><div class="maptip" hidden></div>';
  const NS = 'http://www.w3.org/2000/svg';
  const gBase = $('[data-g=base]', host), gDyn = $('[data-g=dyn]', host), mk = $('.svgmap__mk', host), tip = $('.maptip', host), scLbl = $('[data-l]', host), scBar = $('.svgmap__scale span', host);
  let W = 0, H = 0, moved = false, raf = 0, drag = null;
  const view = { lat: MAP_CENTER[0], lng: MAP_CENTER[1], z: 14 };
  const items = new Set(), groups = {}, hidden = new Set();
  const ppd = () => 256 * Math.pow(2, view.z) / 360, kLat = () => Math.cos(view.lat * Math.PI / 180);
  const proj = p => [W / 2 + (p[1] - view.lng) * ppd(), H / 2 - (p[0] - view.lat) * ppd() / kLat()];
  const grp = n => groups[n] || (() => { const g = document.createElementNS(NS, 'g'); gDyn.appendChild(g); return (groups[n] = g); })();
  ['wards', 'nallahs', 'segments'].forEach(grp);

  function place(i) {
    const hid = hidden.has(i.group); i.el.style.display = hid ? 'none' : '';
    if (hid || !W) return;
    if (i.type === 'm') { const [x, y] = proj(i.ll); i.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
    else i.el.setAttribute('d', 'M' + i.pts.map(p => proj(p).map(v => v.toFixed(1)).join(' ')).join('L') + (i.type === 'poly' ? 'Z' : ''));
  }
  function updateScale() {
    const mpp = 156543.03 * kLat() / Math.pow(2, view.z); let best = 10;
    [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].forEach(s => { if (s / mpp <= 110) best = s; });
    scBar.style.width = `${(best / mpp).toFixed(0)}px`; scLbl.textContent = best >= 1000 ? `${best / 1000} km` : `${best} m`;
  }
  function redraw() { W = host.clientWidth; H = host.clientHeight; items.forEach(place); updateScale(); }
  const queue = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
  function bindTip(el, fn) {
    const move = e => { const r = host.getBoundingClientRect(); tip.style.left = `${Math.min(e.clientX - r.left + 12, r.width - 230)}px`; tip.style.top = `${Math.max(4, e.clientY - r.top + 12)}px`; };
    el.addEventListener('mouseenter', e => { tip.innerHTML = fn(); tip.hidden = false; move(e); });
    el.addEventListener('mousemove', move);
    el.addEventListener('mouseleave', () => { tip.hidden = true; });
    el.addEventListener('focus', () => { const r = el.getBoundingClientRect(), h = host.getBoundingClientRect(); tip.innerHTML = fn(); tip.hidden = false; tip.style.left = `${r.left - h.left + 20}px`; tip.style.top = `${r.top - h.top + 20}px`; });
    el.addEventListener('blur', () => { tip.hidden = true; });
  }
  function vec(type, parent, group, pts, st = {}, o = {}) {
    const el = document.createElementNS(NS, 'path');
    if (st.cls) el.setAttribute('class', st.cls);
    el.setAttribute('fill', 'none');
    if (st.color) { el.setAttribute('stroke', st.color); el.setAttribute('stroke-width', st.weight || 1); el.setAttribute('stroke-linecap', st.cap || 'round'); el.setAttribute('stroke-linejoin', 'round'); if (st.opacity != null) el.setAttribute('stroke-opacity', st.opacity); if (st.dash) el.setAttribute('stroke-dasharray', st.dash); }
    if (!(o.onClick || o.tip)) el.style.pointerEvents = 'none';
    else { if (o.onClick) { el.style.cursor = 'pointer'; el.addEventListener('click', () => { if (!moved) o.onClick(); }); } if (o.tip) bindTip(el, o.tip); }
    const item = { type, pts, el, group }; items.add(item); parent.appendChild(el); place(item);
    return { remove() { items.delete(item); el.remove(); } };
  }
  OFFLINE_WATER.forEach(p => vec('poly', gBase, 'base', p, { cls: 'water' }));
  OFFLINE_ROADS.filter(r => r.cls === 'minor').forEach(r => vec('line', gBase, 'base', r.pts, { cls: 'road--minor' }));
  OFFLINE_ROADS.filter(r => r.cls === 'major').forEach(r => { vec('line', gBase, 'base', r.pts, { cls: 'road--case' }); vec('line', gBase, 'base', r.pts, { cls: 'road--major' }); });

  const setView = (ll, z) => { view.lat = ll[0]; view.lng = ll[1]; if (z != null) view.z = clamp(z, 11, 18); redraw(); };
  const zoomBy = d => { view.z = clamp(view.z + d, 11, 18); redraw(); };
  host.addEventListener('pointerdown', e => { if (e.target.closest('.svgmap__zoom')) return; drag = { x: e.clientX, y: e.clientY, lat: view.lat, lng: view.lng, id: e.pointerId }; moved = false; });
  host.addEventListener('pointermove', e => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved) { if (Math.hypot(dx, dy) < 5) return; moved = true; try { host.setPointerCapture(drag.id); } catch (x) { /* ignore */ } }
    view.lng = drag.lng - dx / ppd(); view.lat = drag.lat + dy * kLat() / ppd(); queue();
  });
  const end = () => { drag = null; setTimeout(() => { moved = false; }, 0); };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
  host.addEventListener('wheel', e => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.5 : -0.5); }, { passive: false });
  host.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (b) zoomBy(+b.dataset.z); });
  host.addEventListener('keydown', e => {
    if (e.target !== host) return;
    const step = 60 / ppd();
    if (e.key === '+' || e.key === '=') zoomBy(1); else if (e.key === '-') zoomBy(-1);
    else if (e.key === 'ArrowLeft') { view.lng -= step; redraw(); } else if (e.key === 'ArrowRight') { view.lng += step; redraw(); }
    else if (e.key === 'ArrowUp') { view.lat += step * kLat(); redraw(); } else if (e.key === 'ArrowDown') { view.lat -= step * kLat(); redraw(); }
  });
  const ro = new ResizeObserver(queue); ro.observe(host);
  redraw();
  return {
    kind: 'svg',
    addPolyline: (group, pts, st, o) => vec('line', grp(group), group, pts, st, o),
    addPolygon: (group, pts, st) => vec('poly', grp(group), group, pts, { ...st, cap: 'butt' }),
    addMarker(group, ll, html, o = {}) {
      const el = document.createElement('div'); el.className = `svgmk ${o.onClick || o.tip ? 'svgmk--act' : ''}`; el.innerHTML = html; el.style.zIndex = String(o.z || 0);
      if (o.onClick) {
        el.tabIndex = 0; el.setAttribute('role', 'button');
        el.addEventListener('click', e => { e.stopPropagation(); if (!moved) o.onClick(); });
        el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onClick(); } });
      }
      if (o.tip) bindTip(el, o.tip);
      const item = { type: 'm', ll, el, group }; items.add(item); mk.appendChild(el); place(item);
      return { remove() { items.delete(item); el.remove(); }, setLatLng(p) { item.ll = p; place(item); } };
    },
    setGroupVisible(n, v) { v ? hidden.delete(n) : hidden.add(n); items.forEach(i => { if (i.group === n) place(i); }); },
    flyTo(ll, z) { setView(ll, Math.min(z, 17)); },
    fitBounds(pts, maxZ) {
      redraw(); if (!W || !H) return;
      const la = pts.map(p => p[0]), lo = pts.map(p => p[1]), dLat = (Math.max(...la) - Math.min(...la)) || 0.001, dLng = (Math.max(...lo) - Math.min(...lo)) || 0.001;
      const c = [(Math.max(...la) + Math.min(...la)) / 2, (Math.max(...lo) + Math.min(...lo)) / 2], cosL = Math.cos(c[0] * Math.PI / 180);
      const need = Math.min(W * 0.8 / dLng, H * 0.8 * cosL / dLat);
      setView(c, Math.min(maxZ || 15, Math.log2(need * 360 / 256)));
    },
    invalidate: redraw,
    destroy() { ro.disconnect(); cancelAnimationFrame(raf); host.innerHTML = ''; host.className = 'citymap__canvas'; host.removeAttribute('tabindex'); host.removeAttribute('role'); }
  };
}

const TRUCK = '<svg viewBox="0 0 24 18" aria-hidden="true"><rect class="crm__b" x="1" y="4" width="13" height="9"/><path class="crm__b" d="M14 7h5l4 4v2h-9z"/><circle class="crm__w" cx="6" cy="14.5" r="2.2"/><circle class="crm__w" cx="18" cy="14.5" r="2.2"/></svg>';

function createScene(backend, h) {
  const reg = new Map(); let data = null, selected = null;
  const col = { problem: cssVar('--st-problem'), under_work: cssVar('--st-work'), fixed: cssVar('--st-ok'), unknown: cssVar('--st-unknown'), nallah: cssVar('--c-nallah'), ink: cssVar('--c-ink') };
  const SEG = {
    problem: { color: col.problem, weight: 9, cls: 'seg seg--problem' },
    under_work: { color: col.under_work, weight: 9, dash: '12 8', cap: 'butt', cls: 'seg seg--work' },
    fixed: { color: col.fixed, weight: 8, cls: 'seg seg--ok' },
    unknown: { color: col.unknown, weight: 8, dash: '2 7', cls: 'seg seg--unk' }
  };
  function sync(key, sig, make) { const e = reg.get(key); if (e && e.sig === sig) return e; if (e) e.handle.remove(); const n = { sig, handle: make() }; reg.set(key, n); return n; }
  const findSensor = id => { if (data) for (const s of data.segments) for (const x of s.sensors) if (x.id === id) return { s: x, seg: s }; return null; };

  function tipSensor(id) {
    const f = findSensor(id); if (!f) return '';
    const st = f.s.online ? f.seg.status : 'unknown';
    return `<div><span class="mono">${esc(id)}</span> ${esc(f.s.name || '')}</div><div>${f.s.role === 'upstream' ? 'Upstream' : 'Downstream'} station on ${esc(f.seg.name)}</div><div>Level <b class="mono">${fmtNum(f.s.level_cm)}</b> cm</div><div>Last reading ${fmtTime(f.s.last_reading_at)}</div><div>${badge(st)}</div>`;
  }
  function tipSeg(id) {
    const s = data && segById(data, id);
    return s ? `<div><strong>${esc(s.name)}</strong></div><div>${esc(s.ward)}</div><div>${badge(s.status, 'segment')}</div><div>Risk score ${s.risk_score}</div>` : '';
  }
  function sensorHtml(sn, st, det, sel) {
    const word = st === 'fixed' ? '' : `<small>${st === 'unknown' ? 'Offline' : STATUS[st].label}</small>`;
    return `<div class="mk ${det ? 'mk--detect' : ''} ${sel ? 'mk--sel' : ''}"><span class="mk__ring"></span><span class="mk__lamp">${lampSvg(st, { size: det ? 26 : 18 })}</span><span class="mk__label">${esc(sn.id)}${word}</span></div>`;
  }
  const hazardHtml = '<div class="hz"><svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 1.5L23 20.5H1z" fill="#C62828" stroke="#fff" stroke-width="1.5"/><path d="M12 8v6M12 16.5v1.5" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg><span class="hz__t">Suspected blockage zone</span></div>';

  function drawStatic() {
    Object.entries(WARDS).forEach(([name, poly]) => {
      backend.addPolygon('wards', poly, { color: '#4A5A68', weight: 1.2, dash: '6 5' });
      const top = Math.max(...poly.map(p => p[0])) - 0.0009, left = Math.min(...poly.map(p => p[1])) + 0.0012;
      backend.addMarker('wards', [top, left], `<div class="wardlbl">${esc(name)}</div>`);
    });
    AREAS.forEach(a => backend.addMarker('wards', a.pos, `<div class="arealbl">${esc(a.name)}<small>illustrative</small></div>`));
  }
  drawStatic();

  function update(state, sel) {
    data = state; selected = sel; const seen = new Set(), keep = k => { seen.add(k); return k; };
    state.segments.forEach(seg => {
      sync(keep('sc:' + seg.id), 'c', () => backend.addPolyline('segments', seg.path, { color: col.ink, weight: 14, opacity: 0.5, cls: 'seg-case' }));
      sync(keep('sg:' + seg.id), seg.status, () => backend.addPolyline('segments', seg.path, SEG[seg.status] || SEG.unknown, { onClick: () => h.onSegment(seg.id), tip: () => tipSeg(seg.id) }));
      if (seg.status === 'problem') {
        const mid = seg.path[Math.floor(seg.path.length / 2)];
        sync(keep('hz:' + seg.id), '1', () => backend.addMarker('hazard', mid, hazardHtml, { onClick: () => h.onSegment(seg.id), z: 500, tip: () => tipSeg(seg.id) }));
      }
      seg.sensors.forEach(sn => {
        const st = sn.online ? seg.status : 'unknown', det = sn.detected_blockage && (st === 'problem' || st === 'under_work'), sel2 = selected === sn.id;
        sync(keep('sn:' + sn.id), `${st}|${det}|${sel2}`, () => backend.addMarker('sensors', sn.position, sensorHtml(sn, st, det, sel2), { onClick: () => h.onSensor(sn.id), tip: () => tipSensor(sn.id), z: det ? 1000 : sel2 ? 900 : 100 }));
      });
    });
    state.crews.forEach(c => {
      const e = sync(keep('cr:' + c.id), `${c.type}|${c.status}`, () => backend.addMarker('crews', c.position, `<div class="crm crm--${c.status}">${TRUCK}<span class="crm__label">${esc(c.name)}${c.status === 'idle' ? '' : ', ' + esc(c.status)}</span></div>`, { z: 300, tip: () => { const x = crewById(data, c.id); return x ? `<div><strong>${esc(x.name)}</strong></div><div>${esc(x.type)} crew, ${esc(x.status)}</div>${x.task ? `<div>Work order ${esc(x.task)}</div>` : ''}` : ''; } }));
      if (e.handle.setLatLng) e.handle.setLatLng(c.position);
    });
    for (const [k, e] of reg) if (!seen.has(k)) { e.handle.remove(); reg.delete(k); }
  }
  return { update };
}

function legendHtml(compact) {
  const rows = ['problem', 'under_work', 'fixed', 'unknown'].map(s => `<li><span class="sw">${lampSvg(s, { size: 16 })}<svg class="seg-sw seg-sw--${STATUS[s].cls}" viewBox="0 0 30 8" aria-hidden="true"><line x1="0" x2="30" y1="4" y2="4"/></svg></span>${s === 'unknown' ? 'Offline' : STATUS[s].label}</li>`).join('');
  return `<details class="legend" ${compact ? '' : 'open'}><summary>Legend</summary><ul>${rows}</ul><hr><ul>
    <li><span class="sw">${lampSvg('problem', { size: 22 })}</span>Detecting sensor (larger, ringed, bold ID)</li>
    <li><span class="sw"><svg class="sw-truck" viewBox="0 0 24 18" width="24" height="18" aria-hidden="true"><rect class="crm__b" x="1" y="4" width="13" height="9"/><path class="crm__b" d="M14 7h5l4 4v2h-9z"/><circle class="crm__w" cx="6" cy="14.5" r="2.2"/><circle class="crm__w" cx="18" cy="14.5" r="2.2"/></svg></span>Crew vehicle</li>
    <li><span class="sw"><svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true"><line class="sw-ward" x1="0" x2="22" y1="4" y2="4"/></svg></span>Ward boundary</li></ul>
    <p class="small muted">Ward and area outlines are illustrative.</p></details>`;
}

export function createCityMap(host, o = {}) {
  const layerBox = o.compact ? '' : `<fieldset class="citymap__layers"><legend>Layers</legend>${[['sensors', 'Stations'], ['wards', 'Wards'], ['crews', 'Crews'], ['rain', 'Rain overlay']].map(([k, l]) => `<label><input type="checkbox" data-layer="${k}" checked> ${l}</label>`).join('')}</fieldset>`;
  host.innerHTML = `<div class="citymap"><div class="citymap__canvas"></div><div class="citymap__rain" data-level="1" hidden><span class="citymap__rainlbl"></span></div>${layerBox}${legendHtml(o.compact)}<div class="citymap__notice" role="status" hidden></div></div>`;
  const canvas = $('.citymap__canvas', host), rainEl = $('.citymap__rain', host), notice = $('.citymap__notice', host);
  const layers = { sensors: true, wards: true, crews: true, rain: true };
  let backend = null, scene = null, last = null, selected = null, fitted = false;
  if (host.clientWidth && host.clientWidth < 700) { const d = $('.legend', host); if (d) d.open = false; }

  function applyLayers() { ['sensors', 'wards', 'crews'].forEach(k => backend.setGroupVisible(k, layers[k])); }
  function fit() {
    if (!last || !backend) return;
    const segs = o.focusSegment ? last.segments.filter(s => s.id === o.focusSegment) : last.segments;
    const pts = segs.flatMap(s => s.path).filter(p => p[0] != null); if (pts.length) backend.fitBounds(pts, o.compact ? 17 : 15);
  }
  function init(kind) {
    if (backend) backend.destroy();
    canvas.innerHTML = '';
    try { backend = kind === 'leaflet' && window.L ? createLeafletBackend(canvas, { onTilesFailed: () => { if (backend.kind === 'leaflet') init('svg'); } }) : createSvgBackend(canvas); }
    catch (e) { console.warn('Leaflet unavailable, using offline map', e); backend = createSvgBackend(canvas); }
    scene = createScene(backend, { onSensor: id => o.onSensor && o.onSensor(id), onSegment: id => o.onSegment && o.onSegment(id) });
    applyLayers();
    notice.hidden = backend.kind === 'leaflet';
    if (backend.kind === 'svg') notice.textContent = 'Street tiles unavailable. Showing the offline street map (illustrative).';
    if (last) { scene.update(last, selected); requestAnimationFrame(() => { backend.invalidate(); fit(); }); }
  }
  function updateRain() {
    const r = last ? last.rain_mm_h : 0;
    rainEl.hidden = !(layers.rain && r > 0);
    rainEl.dataset.level = r >= 60 ? '3' : r >= 25 ? '2' : '1';
    $('.citymap__rainlbl', host).textContent = `Rain overlay: ${r} mm/h`;
  }
  host.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.layer; if (!k) return;
    layers[k] = e.target.checked; k === 'rain' ? updateRain() : backend.setGroupVisible(k, layers[k]);
  });
  const ro = new ResizeObserver(() => backend && backend.invalidate()); ro.observe(host);
  init('leaflet');
  const mid = id => { const s = last && segById(last, id); return s ? s.path[Math.floor(s.path.length / 2)] : null; };
  return {
    update(state) {
      last = state; scene.update(state, selected); updateRain();
      if (!fitted && state.segments.length) { fitted = true; requestAnimationFrame(() => { backend.invalidate(); fit(); }); }
    },
    select(id) { selected = id; if (last) scene.update(last, selected); },
    flyToSegment(id) { const m = mid(id); if (m) backend.flyTo(m, 16); },
    kind: () => backend.kind,
    destroy() { ro.disconnect(); backend.destroy(); }
  };
}
