export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad2 = n => String(n).padStart(2, '0');
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const round1 = v => Math.round(v * 10) / 10;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtTime(t) { if (t == null) return '—'; const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; }
export function fmtHM(t) { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
export function fmtDateTime(t) { if (t == null) return '—'; const d = new Date(t); return `${pad2(d.getDate())} ${MONTHS[d.getMonth()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
export function fmtDate(t) { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
export function fmtMin(m) { if (m == null) return '—'; m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; }
export function fmtNum(v, dp = 1) { return v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(dp); }

export function download(filename, text, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function focusKey(n) {
  return n.dataset.fk || n.getAttribute('href') || (n.dataset.act ? `${n.dataset.act}:${n.dataset.id || n.dataset.key || ''}` : n.dataset.exp ? `exp:${n.dataset.exp}` : n.dataset.sort ? `sort:${n.dataset.sort}` : n.dataset.seg ? `seg:${n.dataset.seg}` : null);
}

/** Replace innerHTML only when it changed; keep scroll position and focus. */
export function patch(el, html) {
  if (el.__html === html) return;
  el.__html = html;
  const a = document.activeElement;
  const key = a && el.contains(a) && a !== el ? focusKey(a) : null;
  const top = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = top;
  if (key) { const n = $$('a,button,input,select', el).find(x => focusKey(x) === key); if (n) n.focus({ preventScroll: true }); }
}

const ICONS = {
  map: 'M2 3.5l4-1.5 4 1.5 4-1.5v10.5l-4 1.5-4-1.5-4 1.5z M6 2v10.5 M10 3.5V14',
  sensor: 'M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M4.5 4.5a5 5 0 0 0 0 7 M11.5 4.5a5 5 0 0 1 0 7',
  alert: 'M8 2L14.5 13.5H1.5z M8 6.5v3.2 M8 11.5v.3',
  clipboard: 'M4 3h8v11H4z M6 3V2h4v1 M6 7h4 M6 10h4',
  clock: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M8 4.5V8l2.5 1.5',
  chart: 'M2 14V2 M2 14h12 M5 11V8 M8 11V5 M11 11V7',
  sliders: 'M2 4h12 M2 8h12 M2 12h12 M5 2.5v3 M10 6.5v3 M6 10.5v3',
  flag: 'M3 14V2 M3 2.5h9l-2 3 2 3H3',
  target: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  file: 'M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3 M5.5 8h5 M5.5 11h5',
  history: 'M2.5 8a5.5 5.5 0 1 0 1.8-4 M2 2.5V5h2.5 M8 5v3.5l2 1',
  users: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M1.5 14c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4 M11 3a2.3 2.3 0 0 1 0 4.4 M12.5 10.3c1.2.6 2 1.7 2 3.7',
  log: 'M3 2h10v12H3z M5.5 5.5h5 M5.5 8h5 M5.5 10.5h3',
  menu: 'M2 4h12M2 8h12M2 12h12',
  bell: 'M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11z M6.5 14h3'
};
export function icon(name, size = 16) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ''}"/></svg>`;
}

export const emptyState = msg => `<div class="empty">${esc(msg)}</div>`;
export const loadingState = msg => `<div class="loading" role="status"><span class="spinner"></span>${esc(msg || 'Loading data')}</div>`;
export const errorState = msg => `<div class="errbox" role="alert">${esc(msg)}</div>`;
export function panel(title, body, o = {}) {
  return `<section class="panel ${o.cls || ''}"><div class="panel__h"><h2>${esc(title)}</h2>${o.actions || ''}</div><div class="panel__b ${o.flush ? 'panel__b--flush' : ''}">${body}</div></section>`;
}
export function pageHead(title, sub, actions) {
  return `<div class="ph"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${actions ? `<div class="ph__actions">${actions}</div>` : ''}</div>`;
}
