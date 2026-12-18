import { $, $$, esc, icon, patch, loadingState, errorState, pageHead } from './util.js';
import { store } from './store.js';
import { auth, ROLES, USER_LIST } from './auth.js';
import { openModal } from './ui.js';
import { overviewPage, sensorsPage, sensorDetailPage, incidentsPage, incidentDetailPage, workOrdersPage, forecastPage, analyticsPage } from './pages/ops.js';
import { engReviewPage, engHotspotsPage, engReportsPage } from './pages/eng.js';
import { crewTasksPage, crewTaskDetailPage, crewHistoryPage } from './pages/crew.js';
import { adminSensorsPage } from './pages/admin.js';

const NAV = {
  ops: [['/ops/overview', 'Overview', 'map'], ['/ops/sensors', 'Stations', 'sensor'], ['/ops/incidents', 'Incidents', 'alert'], ['/ops/workorders', 'Work orders', 'clipboard'], ['/ops/forecast', 'Risk ranking', 'target'], ['/ops/analytics', 'Analytics', 'chart']],
  eng: [['/eng/review', 'Review queue', 'flag'], ['/eng/hotspots', 'Hotspots', 'target'], ['/eng/reports', 'Weekly report', 'file']],
  crew: [['/crew/tasks', 'My tasks', 'clipboard'], ['/crew/history', 'History', 'history']],
  admin: [['/admin/sensors', 'Stations', 'sensor']]
};

const isMobile = () => window.matchMedia('(max-width:900px)').matches;
let ROUTES = [], current = null, bannerDismissed = false;

const SESSION = { limit: 10 * 60e3, warn: 60e3, last: Date.now(), modal: null, timer: null };
['pointerdown', 'keydown', 'touchstart', 'mousemove'].forEach(ev => document.addEventListener(ev, () => { if (!SESSION.modal) SESSION.last = Date.now(); }, { passive: true }));
function startSession() { SESSION.last = Date.now(); clearInterval(SESSION.timer); SESSION.timer = setInterval(checkSession, 1000); }
function checkSession() {
  if (!auth.user) return;
  const idle = Date.now() - SESSION.last;
  if (idle >= SESSION.limit) { if (SESSION.modal) SESSION.modal.close(); doLogout('You were signed out after a period of inactivity.'); return; }
  if (idle >= SESSION.limit - SESSION.warn && !SESSION.modal) showSessionWarning();
  const cd = $('#sess-cd'); if (cd) cd.textContent = Math.max(0, Math.ceil((SESSION.limit - idle) / 1000));
}
function showSessionWarning() {
  SESSION.modal = openModal({
    title: 'Session about to expire',
    body: `<p>There has been no activity. You will be signed out in <strong class="mono" id="sess-cd">${Math.ceil((SESSION.limit - (Date.now() - SESSION.last)) / 1000)}</strong> seconds.</p>`,
    actions: [{ label: 'Sign out now', onClick: () => { doLogout(); } }, { label: 'Stay signed in', primary: true }],
    onClose: () => { SESSION.modal = null; SESSION.last = Date.now(); }
  });
}
function doLogout(reason) {
  clearInterval(SESSION.timer); store.stop(); auth.logout(reason);
  teardownPage(); $('#app').innerHTML = '';
  location.hash === '#/login' ? resolve() : (location.hash = '#/login');
}

function mountShell() {
  if ($('#shell')) return;
  const u = auth.user;
  $('#app').innerHTML = `<div class="shell" id="shell">
  <header class="topbar" role="banner">
    <button type="button" class="icon-btn" id="nav-toggle" aria-label="Toggle navigation menu" aria-controls="sidebar" aria-expanded="true">${icon('menu', 18)}</button>
    <div class="brand"><strong>MASTYA</strong><span>Belagavi City Corporation</span></div>
    <div class="topbar__spacer"></div>
    <div class="tb-item tb-hide-sm" id="tb-updated"></div>
    <div class="tb-item conn conn--live" id="tb-conn" role="status"></div>
    <div class="bellwrap"><button type="button" class="icon-btn" id="bell" aria-label="Notifications" aria-haspopup="true" aria-expanded="false">${icon('bell', 18)}<span class="bell__count" id="bell-count" hidden>0</span></button>
      <div class="pop" id="bell-pop" hidden><div class="pop__h">Notifications</div><div class="pop__list" id="bell-list"></div></div></div>
    <div class="usermenu"><button type="button" class="usermenu__btn" id="user-btn" aria-haspopup="menu" aria-expanded="false"><span><span class="usermenu__name">${esc(u.name)}</span><br><span class="usermenu__role">${esc(ROLES[u.role].label)}</span></span></button>
      <div class="pop" id="user-pop" role="menu" hidden><div class="pop__h">${esc(u.username)}, ${esc(ROLES[u.role].label)}</div>
        <button type="button" class="pop__item" role="menuitem" data-act="timeout">Test session timeout notice</button>
        <button type="button" class="pop__item" role="menuitem" data-act="logout">Sign out</button></div></div>
  </header>
  <nav class="sidebar" id="sidebar" aria-label="Main navigation"></nav>
  <div class="main">
    <div class="banner" id="conn-banner" role="alert" hidden><svg class="ico ico--unknown" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.4" y="1.4" width="9.2" height="9.2"/></svg><span class="grow">Connection to the backend is lost. Stations are shown as unknown until it is restored.</span><button type="button" class="btn btn--sm" id="banner-x">Dismiss</button></div>
    <div class="crumbs" id="crumbs"></div>
    <main class="content" id="main" tabindex="-1"></main>
  </div></div>`;
  $('#sidebar').innerHTML = `<div class="nav__group">${esc(ROLES[u.role].short)}</div>` + NAV[u.role].map(([href, label, ic]) => `<a class="nav__item" href="#${href}" data-path="${href}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ic)}<span class="nav__label">${esc(label)}</span></a>`).join('') + '<div class="sidebar__foot">Belagavi City Corporation<br>Drain health monitoring and early warning</div>';
  const shell = $('#shell');
  $('#nav-toggle').addEventListener('click', () => {
    const cls = isMobile() ? 'nav-open' : 'is-collapsed'; shell.classList.toggle(cls);
    $('#nav-toggle').setAttribute('aria-expanded', String(isMobile() ? shell.classList.contains('nav-open') : !shell.classList.contains('is-collapsed')));
  });
  $('#sidebar').addEventListener('click', e => { if (e.target.closest('a') && isMobile()) shell.classList.remove('nav-open'); });
  bindPopover('#bell', '#bell-pop', () => { store.markRead(); renderBell(); updateTopbar(); });
  bindPopover('#user-btn', '#user-pop');
  $('#user-pop').addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return; closePops();
    if (a.dataset.act === 'logout') doLogout();
    if (a.dataset.act === 'timeout') { SESSION.last = Date.now() - (SESSION.limit - 15e3); if (!SESSION.modal) showSessionWarning(); }
  });
  $('#banner-x').addEventListener('click', () => { bannerDismissed = true; $('#conn-banner').hidden = true; });
  updateTopbar();
}
function bindPopover(btnSel, popSel, onOpen) {
  const btn = $(btnSel), pop = $(popSel);
  btn.addEventListener('click', e => { e.stopPropagation(); const open = pop.hidden; closePops(); if (open) { pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); if (onOpen) onOpen(); } });
  pop.addEventListener('click', e => e.stopPropagation());
}
function closePops() { $$('.pop').forEach(p => { p.hidden = true; }); $$('[aria-haspopup]').forEach(b => b.setAttribute('aria-expanded', 'false')); }
document.addEventListener('click', closePops);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePops(); });

function renderBell() {
  const el = $('#bell-list'); if (!el) return;
  patch(el, store.notes.length ? store.notes.map(n => `<a class="note-item" href="${esc(n.href)}" data-unread="${!n.read}">${esc(n.text)}<time>${new Date(n.t).toLocaleTimeString()}</time></a>`).join('') : '<div class="note-item muted">No notifications.</div>');
}
function updateTopbar() {
  if (!$('#tb-conn')) return;
  const lost = store.isLost(), n = store.unread();
  $('#tb-conn').className = `tb-item conn ${lost ? 'conn--lost' : 'conn--live'}`;
  $('#tb-conn').innerHTML = lost ? '<svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7"/></svg>Disconnected' : '<svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4.2"/></svg>Live';
  $('#tb-updated').innerHTML = store.lastRecv() ? `Data updated <span class="mono">${new Date(store.lastRecv()).toLocaleTimeString()}</span>` : 'Waiting for data';
  const c = $('#bell-count'); c.hidden = n === 0; c.textContent = n > 99 ? '99+' : n;
  $('#bell').setAttribute('aria-label', n ? `Notifications, ${n} unread` : 'Notifications');
  if (!lost) bannerDismissed = false;
  $('#conn-banner').hidden = !lost || bannerDismissed;
  if (!$('#bell-pop').hidden) renderBell();
}
function renderCrumbs(list) {
  $('#crumbs').innerHTML = `<nav aria-label="Breadcrumb"><ol>${list.map((c, i) => i === list.length - 1 ? `<li><span aria-current="page">${esc(c.label)}</span></li>` : `<li>${c.href ? `<a href="${esc(c.href)}">${esc(c.label)}</a>` : esc(c.label)}</li>`).join('')}</ol></nav>`;
}
function updateNav(path) {
  $$('.nav__item').forEach(a => { const p = a.dataset.path, on = path === p || path.startsWith(p + '/'); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
}

function compileRoutes(defs) {
  return defs.map(d => ({ ...d, re: new RegExp('^' + d.path.replace(/:[a-z]+/g, '([^/]+)') + '$') }));
}
function matchRoute(path) {
  for (const r of ROUTES) { const m = r.re.exec(path); if (m) return { route: r, params: { id: m[1] ? decodeURIComponent(m[1]) : undefined } }; }
  return null;
}
function redirect(p) { if (location.hash === '#' + p) resolve(); else location.replace('#' + p); }
function teardownPage() { if (current && current.page.destroy) { try { current.page.destroy(); } catch (e) { console.error(e); } } current = null; }

function resolve() {
  teardownPage();
  const path = location.hash.replace(/^#/, '') || '/', user = auth.user;
  if (path === '/') return redirect(user ? auth.home() : '/login');
  const m = matchRoute(path);
  if (!m) return redirect('/404');
  const r = m.route;
  if (r.public) {
    if (path === '/login' && user) return redirect(auth.home());
    if (!user) { $('#app').innerHTML = ''; const page = r.page({ params: m.params }); page.mount($('#app')); document.title = `${r.title} - MASTYA`; return; }
  }
  if (!user) { auth.pending = path; return redirect('/login'); }
  if (r.role && r.role !== user.role) return redirect('/forbidden');
  mountShell(); renderRoute(r, m.params, path);
}
function renderRoute(r, params, path) {
  if (auth.user && r.role) auth.lastPage.set(auth.user.username, path);
  let page;
  try { page = r.page({ params, user: auth.user, route: r }); }
  catch (e) { console.error(e); page = { crumbs: [{ label: r.title }], mount(root) { root.innerHTML = errorState('This page could not be loaded.'); } }; }
  current = { page, route: r, mounted: false };
  renderCrumbs(page.crumbs || [{ label: auth.user.role && ROLES[auth.user.role].label }, { label: r.title }]);
  $('#main').className = `content ${page.flush ? 'content--flush' : ''}`;
  document.title = `${r.title} - MASTYA`;
  updateNav(path); tryMount();
  const main = $('#main'); if (main) main.focus({ preventScroll: true });
}
function tryMount() {
  if (!current || current.mounted) return;
  const st = store.get(), main = $('#main');
  if (!st && !current.page.noState) { main.innerHTML = store.error() ? errorState(`Data could not be loaded: ${store.error().message}`) : loadingState('Loading data'); return; }
  main.innerHTML = '';
  const root = document.createElement('div'); if (!current.page.flush) root.className = 'page'; main.appendChild(root);
  try { current.page.mount(root); current.mounted = true; if (current.page.update && st) current.page.update(st); }
  catch (e) { console.error(e); main.innerHTML = `${errorState('This page could not be displayed.')}<p><button type="button" class="btn" id="retry">Retry</button></p>`; $('#retry').addEventListener('click', () => { current.mounted = false; tryMount(); }); }
}
function onStore(st) {
  updateTopbar();
  if (!current) return;
  if (!current.mounted) { tryMount(); return; }
  try { if (current.page.update) current.page.update(st); } catch (e) { console.error(e); }
}

function loginPage() {
  return {
    noState: true,
    mount(root) {
      const note = auth.notice;
      root.innerHTML = `<div class="login"><main class="login__panel" id="main">
        <div class="login__org">Belagavi City Corporation</div><h1 class="login__prod">MASTYA</h1><div class="login__sub">Drain health monitoring and early warning</div>
        ${note ? `<div class="login__note" role="status">${esc(note)}</div>` : ''}
        <div class="login__err" id="l-err" role="alert" hidden></div>
        <form id="lf" novalidate>
          <div class="field"><label for="l-user">Username</label><input type="text" id="l-user" autocomplete="username" autocapitalize="none" required></div>
          <div class="field"><label for="l-pass">Password</label><input type="password" id="l-pass" autocomplete="current-password" required></div>
          <div class="field"><label for="l-role">Role</label><select id="l-role"><option value="auto">Detect from account</option>${Object.entries(ROLES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></div>
          <button type="submit" class="btn btn--primary" id="l-go">Sign in</button>
        </form>
        <details><summary>Test accounts</summary><table><thead><tr><th>Username</th><th>Password</th><th>Role</th></tr></thead><tbody>${USER_LIST.map(u => `<tr><td class="mono">${u.username}</td><td class="mono">${u.password}</td><td>${esc(ROLES[u.role].label)}</td></tr>`).join('')}</tbody></table></details>
      </main></div>`;
      const err = $('#l-err', root), go = $('#l-go', root);
      $('#l-user', root).focus();
      $('#lf', root).addEventListener('submit', async e => {
        e.preventDefault(); err.hidden = true;
        const u = $('#l-user', root).value, p = $('#l-pass', root).value;
        if (!u || !p) { err.textContent = 'Enter a username and password.'; err.hidden = false; return; }
        go.disabled = true; go.textContent = 'Signing in';
        try {
          const user = await auth.login(u, p, $('#l-role', root).value);
          store.start(); startSession();
          const m = auth.pending && matchRoute(auth.pending);
          let target = ROLES[user.role].home;
          if (m && !m.route.public && m.route.role === user.role) target = auth.pending; else if (auth.lastPage.get(user.username)) target = auth.lastPage.get(user.username);
          auth.pending = null; location.hash = '#' + target;
        } catch (ex) { err.textContent = ex.message; err.hidden = false; go.disabled = false; go.textContent = 'Sign in'; $('#l-pass', root).value = ''; $('#l-pass', root).focus(); }
      });
    }
  };
}
function messagePage(title, text, crumbLabel) {
  return {
    noState: true, crumbs: [{ label: crumbLabel }],
    mount(root) {
      const home = auth.user ? `<a class="btn btn--primary" href="#${auth.home()}">Go to my home page</a>` : '<a class="btn btn--primary" href="#/login">Go to sign in</a>';
      const body = `${pageHead(title)}<p>${esc(text)}</p><p>${home}</p>`;
      root.innerHTML = auth.user ? body : `<div class="login"><main class="login__panel" id="main">${body}</main></div>`;
    }
  };
}
const forbiddenPage = () => messagePage('Access denied', `Your role${auth.user ? ` (${ROLES[auth.user.role].label})` : ''} cannot open that page.`, 'Access denied');
const notFoundPage = () => messagePage('Page not found', 'The address does not match any page.', 'Page not found');

const ROUTE_DEFS = [
  { path: '/login', public: true, title: 'Sign in', page: loginPage },
  { path: '/forbidden', public: true, title: 'Access denied', page: forbiddenPage },
  { path: '/404', public: true, title: 'Page not found', page: notFoundPage },
  { path: '/ops/overview', role: 'ops', title: 'Overview', page: overviewPage },
  { path: '/ops/sensors', role: 'ops', title: 'Stations', page: sensorsPage },
  { path: '/ops/sensors/:id', role: 'ops', title: 'Station detail', page: sensorDetailPage },
  { path: '/ops/incidents', role: 'ops', title: 'Incidents', page: incidentsPage },
  { path: '/ops/incidents/:id', role: 'ops', title: 'Incident detail', page: incidentDetailPage },
  { path: '/ops/workorders', role: 'ops', title: 'Work orders', page: workOrdersPage },
  { path: '/ops/forecast', role: 'ops', title: 'Risk ranking', page: forecastPage },
  { path: '/ops/analytics', role: 'ops', title: 'Analytics', page: analyticsPage },
  { path: '/eng/review', role: 'eng', title: 'Review queue', page: engReviewPage },
  { path: '/eng/hotspots', role: 'eng', title: 'Hotspots', page: engHotspotsPage },
  { path: '/eng/reports', role: 'eng', title: 'Weekly report', page: engReportsPage },
  { path: '/crew/tasks', role: 'crew', title: 'My tasks', page: crewTasksPage },
  { path: '/crew/tasks/:id', role: 'crew', title: 'Task detail', page: crewTaskDetailPage },
  { path: '/crew/history', role: 'crew', title: 'History', page: crewHistoryPage },
  { path: '/admin/sensors', role: 'admin', title: 'Stations', page: adminSensorsPage }
];

function boot() {
  ROUTES = compileRoutes(ROUTE_DEFS);
  $('.skip').addEventListener('click', e => { e.preventDefault(); const m = $('#main'); if (m) m.focus(); });
  store.on(onStore);
  window.addEventListener('hashchange', resolve);
  resolve();
}
boot();
