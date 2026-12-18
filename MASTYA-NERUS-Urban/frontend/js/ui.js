import { $, $$, esc, clamp, patch, download, fmtNum, fmtHM, fmtDateTime, emptyState } from './util.js';

export const STATUS = {
  problem: { cls: 'problem', ico: 'problem', label: 'Problem' },
  under_work: { cls: 'work', ico: 'work', label: 'Under work' },
  fixed: { cls: 'ok', ico: 'ok', label: 'Fixed / OK' },
  unknown: { cls: 'unknown', ico: 'unknown', label: 'Unknown' }
};

const SHAPES = {
  problem: '<path d="M6 .8L11.6 11H.4z"/>',
  under_work: '<path d="M6 .4L11.6 6 6 11.6.4 6z"/>',
  fixed: '<circle cx="6" cy="6" r="5.2"/>',
  unknown: '<rect x="1.4" y="1.4" width="9.2" height="9.2"/>'
};

export function statusIcon(st) {
  const m = STATUS[st] || STATUS.unknown;
  return `<svg class="ico ico--${m.ico}" viewBox="0 0 12 12" aria-hidden="true">${SHAPES[st] || SHAPES.unknown}</svg>`;
}

export function badge(st, kind) {
  const m = STATUS[st] || STATUS.unknown;
  const label = st === 'unknown' && kind !== 'segment' ? 'Offline' : m.label;
  return `<span class="badge badge--${m.cls}">${statusIcon(st)}<span>${label}</span></span>`;
}
export function badgeRaw(st, label) {
  const m = STATUS[st] || STATUS.unknown;
  return `<span class="badge badge--${m.cls}">${statusIcon(st)}<span>${esc(label)}</span></span>`;
}

export const VERIF = { recovered: ['fixed', 'Recovered'], partial: ['under_work', 'Partial'], failed: ['problem', 'Failed'], pending: ['unknown', 'Pending'] };
export const verifBadge = v => { const [s, l] = VERIF[v] || VERIF.pending; return badgeRaw(s, l); };

export function lampSvg(st, o = {}) {
  const size = o.size || 18, m = STATUS[st] || STATUS.unknown;
  const glyph = {
    problem: '<path class="lamp__g" d="M9 4.2v5.6M9 12.2v.8"/>',
    under_work: '<path class="lamp__g" d="M5.5 7h7M5.5 11h7"/>',
    fixed: '<path class="lamp__g" d="M5.3 9.4l2.5 2.5 4.8-5"/>',
    unknown: '<path class="lamp__g" d="M7 7.4a2 2 0 1 1 2.8 1.8c-.6.3-.8.7-.8 1.3M9 12.5v.5"/>'
  }[st] || '';
  const label = st === 'unknown' ? 'Offline' : m.label;
  return `<svg class="lamp lamp--${m.cls}" width="${size}" height="${size}" viewBox="0 0 18 18" role="img" aria-label="${label}"><circle class="lamp__body" cx="9" cy="9" r="8"/><circle class="lamp__rim" cx="9" cy="9" r="6.6"/>${glyph}</svg>`;
}

export const statusFilterOptions = kind => ['problem', 'under_work', 'fixed', 'unknown'].map(s => ({
  value: s, label: STATUS[s].label,
  html: `${statusIcon(s)}${s === 'unknown' ? (kind === 'segment' ? 'Unknown' : 'Offline') : STATUS[s].label}`
}));

export function miniBar(v, max = 100) {
  return `<svg class="minibar" viewBox="0 0 100 8" aria-hidden="true"><rect class="bg" width="100" height="8"/><rect class="fg" width="${(clamp(v / max, 0, 1) * 100).toFixed(0)}" height="8"/></svg>`;
}

export const STAGE_LABEL = { detected: 'Detected', diagnosed: 'Diagnosed', assigned: 'Assigned', under_work: 'Under work', verified: 'Verified', closed: 'Closed' };
export const STAGES = ['detected', 'diagnosed', 'assigned', 'under_work', 'verified', 'closed'];

/** Sortable, filterable table with CSV export. */
export function dataTable(host, opts) {
  const cols = opts.columns, hasExp = !!opts.expand, ncols = cols.length + (hasExp ? 1 : 0);
  const st = { q: '', sort: opts.sort || null, filters: {}, rows: [], open: new Set() };
  (opts.filters || []).forEach(f => { st.filters[f.key] = 'all'; });
  host.innerHTML = `<div class="tbl-tools">
    <label class="search"><span class="sr-only">Search</span><input type="search" placeholder="Search" data-role="q" aria-label="Search ${esc(opts.label || 'table')}"></label>
    <span class="row" data-role="filters"></span><span class="grow"></span>
    <span class="tbl-count" data-role="count" aria-live="polite"></span>
    <button type="button" class="btn btn--sm" data-role="csv">Export CSV</button></div>
    <div class="tbl-wrap" tabindex="0" role="region" aria-label="${esc(opts.label || 'Data table')}"><table class="tbl"><thead></thead><tbody></tbody></table></div>`;
  const fEl = $('[data-role=filters]', host), body = $('tbody', host), head = $('thead', host), countEl = $('[data-role=count]', host);

  const cellText = (c, row) => c.text ? c.text(row) : (row[c.key] ?? '');
  const sortVal = (c, row) => c.sortValue ? c.sortValue(row) : (c.num ? Number(row[c.key]) : cellText(c, row));
  const cmp = (a, b) => (a == null || a === '' || Number.isNaN(a)) ? 1 : (b == null || b === '' || Number.isNaN(b)) ? -1 : (typeof a === 'number' && typeof b === 'number') ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true });
  const selOptions = f => f.options || [...new Set(st.rows.map(r => r[f.key]))].filter(v => v != null && v !== '').sort().map(v => ({ value: String(v), label: String(v) }));

  function filtersHtml() {
    return (opts.filters || []).map(f => {
      const o = selOptions(f);
      if (f.type === 'select') return `<label class="sel"><span class="sr-only">${esc(f.label)}</span><select data-f="${f.key}" aria-label="${esc(f.label)}"><option value="all">${esc(f.label)}: all</option>${o.map(x => `<option value="${esc(x.value)}" ${st.filters[f.key] === x.value ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>`;
      return `<span class="chips" role="group" aria-label="${esc(f.label)}"><button type="button" class="chip" data-f="${f.key}" data-v="all" aria-pressed="${st.filters[f.key] === 'all'}">All</button>${o.map(x => `<button type="button" class="chip" data-f="${f.key}" data-v="${esc(x.value)}" aria-pressed="${st.filters[f.key] === x.value}">${x.html || esc(x.label)}</button>`).join('')}</span>`;
    }).join('');
  }
  let fSig = null;
  function renderFilters() {
    const sig = JSON.stringify((opts.filters || []).map(f => selOptions(f).map(o => o.value)));
    if (sig === fSig) return; fSig = sig; fEl.innerHTML = filtersHtml();
  }
  const sortSvg = d => `<svg viewBox="0 0 8 10" aria-hidden="true"><path d="${d === 'desc' ? 'M0 6h8L4 10z' : d === 'asc' ? 'M0 4h8L4 0z' : 'M0 4h8L4 0z M0 6h8L4 10z'}"/></svg>`;
  function renderHead() {
    patch(head, `<tr>${hasExp ? '<th class="plain" scope="col"><span class="sr-only">Details</span></th>' : ''}${cols.map(c => {
      if (c.nosort) return `<th class="plain ${c.num ? 'num' : ''}" scope="col">${esc(c.label)}</th>`;
      const s = st.sort && st.sort.key === c.key, dir = s ? (st.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
      return `<th class="${c.num ? 'num' : ''}" scope="col" aria-sort="${dir}"><button type="button" class="th-btn" data-sort="${c.key}">${esc(c.label)}${sortSvg(s ? st.sort.dir : null)}</button></th>`;
    }).join('')}</tr>`);
  }
  function visible() {
    let r = st.rows.filter(row => {
      for (const f of opts.filters || []) { const v = st.filters[f.key]; if (v !== 'all' && String(row[f.key]) !== v) return false; }
      if (st.q) { const hay = (opts.searchText ? opts.searchText(row) : cols.map(c => cellText(c, row)).join(' ')).toLowerCase(); if (!hay.includes(st.q)) return false; }
      return true;
    });
    if (st.sort) { const c = cols.find(x => x.key === st.sort.key), d = st.sort.dir === 'asc' ? 1 : -1; if (c) r = [...r].sort((a, b) => cmp(sortVal(c, a), sortVal(c, b)) * d); }
    return r;
  }
  function renderBody() {
    const rows = visible();
    countEl.textContent = `${rows.length} of ${st.rows.length}`;
    if (!rows.length) { patch(body, `<tr><td colspan="${ncols}" class="tbl-empty">${esc(opts.empty || 'No records match the current filters.')}</td></tr>`); return; }
    patch(body, rows.map(row => {
      const key = String(opts.rowKey(row)), open = st.open.has(key);
      const tds = cols.map(c => `<td class="${c.num ? 'num' : ''} ${c.mono ? 'mono' : ''}">${c.render ? c.render(row) : esc(cellText(c, row))}</td>`).join('');
      const exp = hasExp ? `<td><button type="button" class="exp" data-exp="${esc(key)}" aria-expanded="${open}">${esc(opts.expandText || 'Details')}</button></td>` : '';
      return `<tr data-key="${esc(key)}" class="${opts.rowHref ? 'row-link' : ''}">${exp}${tds}</tr>${open ? `<tr class="tbl-expand"><td colspan="${ncols}">${opts.expand(row)}</td></tr>` : ''}`;
    }).join(''));
  }
  host.addEventListener('input', e => { if (e.target.dataset.role === 'q') { st.q = e.target.value.toLowerCase().trim(); renderBody(); } });
  fEl.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.filters[b.dataset.f] = b.dataset.v;
    $$(`.chip[data-f="${b.dataset.f}"]`, fEl).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    renderBody();
  });
  fEl.addEventListener('change', e => { const s = e.target.closest('select'); if (s) { st.filters[s.dataset.f] = s.value; renderBody(); } });
  head.addEventListener('click', e => {
    const b = e.target.closest('[data-sort]'); if (!b) return;
    const k = b.dataset.sort; st.sort = st.sort && st.sort.key === k ? { key: k, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' };
    renderHead(); renderBody();
  });
  body.addEventListener('click', e => {
    const x = e.target.closest('[data-exp]');
    if (x) { const k = x.dataset.exp; st.open.has(k) ? st.open.delete(k) : st.open.add(k); renderBody(); return; }
    const tr = e.target.closest('tr.row-link');
    if (tr && !e.target.closest('a,button,input,select')) { const row = st.rows.find(r => String(opts.rowKey(r)) === tr.dataset.key); if (row) location.hash = opts.rowHref(row); }
  });
  $('[data-role=csv]', host).addEventListener('click', () => {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [cols.map(c => q(c.label)).join(',')].concat(visible().map(r => cols.map(c => q(c.csv ? c.csv(r) : cellText(c, r))).join(',')));
    download(`${opts.csvName || 'export'}.csv`, lines.join('\r\n'));
  });
  renderHead();
  return { setRows(rows) { st.rows = rows; renderFilters(); renderBody(); } };
}

/* Charts (plain SVG) */
function niceTicks(min, max, n = 5) {
  const span = max - min || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag, out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 0.001; v += step) out.push(+v.toFixed(6));
  return out;
}
const legendHtml = series => `<ul class="legend-l">${series.map(s => `<li><svg viewBox="0 0 28 8" aria-hidden="true"><line class="ln--${s.cls}" stroke-width="2.5" x1="0" x2="28" y1="4" y2="4"/></svg>${esc(s.name)}</li>`).join('')}</ul>`;

export function lineChart(o) {
  const W = o.w || 720, H = o.h || 240, m = { l: 48, r: o.y2 ? 46 : 14, t: 14, b: 28 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
  const all = o.series.flatMap(s => s.pts);
  if (!all.length) return emptyState('No readings yet.');
  const xmin = o.xmin ?? Math.min(...all.map(p => p[0])), xmax = o.xmax ?? Math.max(...all.map(p => p[0]));
  const left = o.series.filter(s => !s.y2).flatMap(s => s.pts.map(p => p[1])).concat((o.hlines || []).map(h => h.y));
  const ymin = o.ymin ?? 0, ymax = o.ymax ?? Math.max(10, Math.ceil(Math.max(...left, 1) * 1.1 / 10) * 10), y2max = o.y2max ?? 100;
  const sx = x => m.l + (x - xmin) / ((xmax - xmin) || 1) * pw;
  const sy = y => clamp(m.t + ph - (y - ymin) / ((ymax - ymin) || 1) * ph, m.t, m.t + ph);
  const sy2 = y => clamp(m.t + ph - y / y2max * ph, m.t, m.t + ph);
  let g = '';
  niceTicks(ymin, ymax, 4).forEach(v => { const y = sy(v); g += `<line class="gl" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/><text x="${m.l - 6}" y="${y + 4}" text-anchor="end">${v}</text>`; });
  if (o.y2) niceTicks(0, y2max, 4).forEach(v => { g += `<text x="${W - m.r + 6}" y="${sy2(v) + 4}">${v}</text>`; });
  for (let i = 0; i <= 4; i++) { const x = xmin + (xmax - xmin) * i / 4; g += `<text x="${sx(x)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${(o.xFmt || fmtHM)(x)}</text>`; }
  g += `<line class="ax" x1="${m.l}" x2="${m.l}" y1="${m.t}" y2="${m.t + ph}"/><line class="ax" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ph}" y2="${m.t + ph}"/>`;
  (o.hlines || []).forEach(h => { const y = sy(h.y); g += `<line class="hl" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/><text class="lbl-ui" x="${m.l + 6}" y="${y - 4}">${esc(h.label)}</text>`; });
  (o.vlines || []).forEach(v => { if (v.x < xmin || v.x > xmax) return; const x = sx(v.x), right = x > W - m.r - 120; g += `<line class="vl" x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ph}"/><text class="lbl-ui" x="${x + (right ? -4 : 4)}" y="${m.t + 11}" text-anchor="${right ? 'end' : 'start'}">${esc(v.label)}</text>`; });
  o.series.forEach(s => { const f = s.y2 ? sy2 : sy; g += `<polyline class="ln ln--${s.cls}" points="${s.pts.map(p => `${sx(p[0]).toFixed(1)},${f(p[1]).toFixed(1)}`).join(' ')}"/>`; });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}"><title>${esc(o.label)}</title>${g}</svg>${legendHtml(o.series)}`;
}

export function barH(items, o = {}) {
  if (!items.length) return emptyState('No data.');
  const W = o.w || 640, lw = o.lw || 210, rw = 70, rowH = 26, H = items.length * rowH + 6, bw = W - lw - rw;
  const max = o.max ?? Math.max(1, ...items.map(i => i.value)), unit = o.unit || '';
  const rows = items.map((it, i) => { const y = i * rowH + 2, w = Math.max(1, it.value / max * bw); return `<text class="lbl-ui" x="0" y="${y + 16}">${esc(it.label)}</text><rect class="bar--${it.cls || 'acc'}" x="${lw}" y="${y + 4}" width="${w.toFixed(1)}" height="14"/><text x="${lw + w + 6}" y="${y + 16}">${fmtNum(it.value, o.dp ?? 0)}${unit}</text>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Bar chart')}"><title>${esc(o.label || 'Bar chart')}</title><line class="ax" x1="${lw}" x2="${lw}" y1="0" y2="${H}"/>${rows}</svg>`;
}

export function groupedBars(groups, names, o = {}) {
  if (!groups.length) return emptyState('No data.');
  const W = o.w || 720, H = o.h || 240, m = { l: 36, r: 8, t: 12, b: 30 }, ph = H - m.t - m.b, max = o.max || 100, gw = (W - m.l - m.r) / groups.length, bw = Math.min(20, (gw - 8) / 2);
  let g = '';
  niceTicks(0, max, 4).forEach(v => { const y = m.t + ph - v / max * ph; g += `<line class="gl" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/><text x="${m.l - 6}" y="${y + 4}" text-anchor="end">${v}</text>`; });
  groups.forEach((d, i) => {
    const cx = m.l + gw * i + gw / 2, ha = d.a / max * ph, hb = d.b / max * ph;
    g += `<rect class="bar--grey" x="${cx - bw}" y="${m.t + ph - ha}" width="${bw}" height="${ha}"><title>${esc(names[0])}: ${fmtNum(d.a, 0)}</title></rect><rect class="bar--acc" x="${cx}" y="${m.t + ph - hb}" width="${bw}" height="${hb}"><title>${esc(names[1])}: ${fmtNum(d.b, 0)}</title></rect><text x="${cx}" y="${H - 12}" text-anchor="middle">${esc(d.label)}</text>`;
  });
  g += `<line class="ax" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ph}" y2="${m.t + ph}"/>`;
  const lg = `<ul class="legend-l"><li><svg class="sq" viewBox="0 0 10 10" aria-hidden="true"><rect class="bar--grey" width="10" height="10"/></svg>${esc(names[0])}</li><li><svg class="sq" viewBox="0 0 10 10" aria-hidden="true"><rect class="bar--acc" width="10" height="10"/></svg>${esc(names[1])}</li></ul>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Grouped bars')}"><title>${esc(o.label || 'Grouped bars')}</title>${g}</svg>${lg}`;
}

export function sparkline(lists, w = 300, h = 70) {
  const vals = lists.flatMap(l => l.values); if (!vals.length) return '';
  const mn = Math.min(...vals), mx = Math.max(...vals), pad = 6, rng = (mx - mn) || 1;
  const lines = lists.map(l => `<polyline class="ln ln--${l.cls}" points="${l.values.map((v, i) => `${(pad + i / Math.max(1, l.values.length - 1) * (w - 2 * pad)).toFixed(1)},${(h - pad - (v - mn) / rng * (h - 2 * pad)).toFixed(1)}`).join(' ')}"/>`).join('');
  return `<svg class="spark chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Level history, lowest ${fmtNum(mn)} cm, highest ${fmtNum(mx)} cm">${lines}<text x="${w - 4}" y="10" text-anchor="end">${fmtNum(mx)}</text><text x="${w - 4}" y="${h - 3}" text-anchor="end">${fmtNum(mn)}</text></svg>`;
}

export function timelineHtml(steps) {
  const icoMap = { done: 'fixed', current: 'under_work', failed: 'problem', pending: 'unknown' }, labMap = { done: 'Done', current: 'In progress', failed: 'Failed', pending: 'Pending' };
  return `<ol class="tl">${steps.map(s => `<li class="tl__item tl__item--${s.state}"><span class="tl__node">${statusIcon(icoMap[s.state])}</span><div class="tl__head"><span class="tl__title">${esc(s.label)}</span><span class="tl__state">${labMap[s.state]}</span>${s.t ? `<time class="tl__time">${fmtDateTime(s.t)}</time>` : ''}${s.actor ? `<span class="tl__actor">by ${esc(s.actor)}</span>` : ''}</div>${s.reason ? `<p class="tl__reason">${esc(s.reason)}</p>` : ''}${s.factors && s.factors.length ? `<ul class="factor-list">${s.factors.map(f => `<li><span>${esc(f.label)}</span><b>${esc(f.value)}</b></li>`).join('')}</ul>` : ''}</li>`).join('')}</ol>`;
}

export function incidentSteps(inc) {
  const steps = (inc.timeline || []).map(e => ({
    label: STAGE_LABEL[e.step] + (e.step === 'under_work' && e.result === 'complete' ? ': work complete' : '') + (e.step === 'verified' ? (e.result === 'failed' ? ': failed' : e.result === 'recovered' ? ': recovered' : '') : ''),
    state: e.result === 'failed' ? 'failed' : 'done', t: e.t, actor: e.actor, reason: e.reason, factors: e.factors
  }));
  if (!inc.closed_at) {
    const last = steps[steps.length - 1]; if (last && last.state === 'done') last.state = 'current';
    STAGES.slice(STAGES.indexOf(inc.stage) + 1).forEach(k => steps.push({ label: STAGE_LABEL[k], state: 'pending' }));
  }
  return steps;
}

export function openModal({ title, body, actions = [], onClose }) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mdl-t"><div class="modal__h"><h2 id="mdl-t">${esc(title)}</h2></div><div class="modal__b">${body}</div><div class="modal__f"></div></div>`;
  const prev = document.activeElement, box = back.firstElementChild, foot = $('.modal__f', back);
  const close = () => { document.removeEventListener('keydown', onKey, true); back.remove(); if (prev && prev.focus) prev.focus(); if (onClose) onClose(); };
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const f = $$('button:not([disabled]),input:not([disabled]),select,textarea,a[href]', box); if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  actions.forEach(a => {
    const b = document.createElement('button'); b.type = 'button'; b.className = `btn ${a.primary ? 'btn--primary' : ''}`; b.textContent = a.label;
    b.addEventListener('click', async () => { b.disabled = true; const r = a.onClick ? await a.onClick(box) : null; b.disabled = false; if (r !== false) close(); });
    foot.appendChild(b);
  });
  document.body.appendChild(back); document.addEventListener('keydown', onKey, true);
  const first = $('input:not([disabled]),textarea,select', box) || $('.btn--primary', box) || $('button', box); if (first) first.focus();
  return { box, close };
}

export const toasts = {
  show({ text, level = 'info', href }) {
    const host = $('#toasts'); if (!host) return;
    const map = { problem: 'problem', work: 'under_work', ok: 'fixed', unknown: 'unknown' }, cls = { problem: 'problem', work: 'work', ok: 'ok', unknown: 'unknown' }[level] || 'info';
    const t = document.createElement('div'); t.className = `toast toast--${cls}`;
    t.innerHTML = `${map[level] ? statusIcon(map[level]) : ''}<div class="toast__t">${esc(text)}${href ? ` <a href="${esc(href)}">View</a>` : ''}</div><button type="button" class="toast__x" aria-label="Dismiss notification">&times;</button>`;
    $('.toast__x', t).addEventListener('click', () => t.remove());
    host.prepend(t); while (host.children.length > 4) host.lastChild.remove();
    setTimeout(() => t.remove(), 9000);
  }
};
