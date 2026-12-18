export const ROLES = {
  ops: { label: 'Control Room Operator', short: 'Operator', home: '/ops/overview' },
  eng: { label: 'Engineer / Supervisor', short: 'Engineer', home: '/eng/review' },
  crew: { label: 'Field Crew', short: 'Field crew', home: '/crew/tasks' },
  admin: { label: 'System Admin', short: 'Admin', home: '/admin/sensors' }
};

/* Demo accounts. The backend does not ship an auth service yet. */
export const USER_LIST = [
  { username: 'ops1', password: 'ops123', role: 'ops', name: 'Bryan F', crew_id: null },
  { username: 'eng1', password: 'eng123', role: 'eng', name: 'Tanmay', crew_id: null },
  { username: 'crew1', password: 'crew123', role: 'crew', name: 'Soham', crew_id: 'CR-01' },
  { username: 'admin1', password: 'admin123', role: 'admin', name: 'P. Naik', crew_id: null }
];

export const auth = {
  user: null,
  lastPage: new Map(),
  pending: null,
  notice: null,

  async login(username, password, role) {
    const u = USER_LIST.find(x => x.username === String(username).trim().toLowerCase() && x.password === password);
    if (!u) throw new Error('Incorrect username or password.');
    if (role && role !== 'auto' && role !== u.role) throw new Error(`This account is not authorised for the role "${ROLES[role].label}".`);
    const { password: _p, ...safe } = u;
    this.user = safe; this.notice = null;
    return safe;
  },

  logout(reason) {
    this.user = null; this.notice = reason || null;
  },

  home() {
    return this.user ? (this.lastPage.get(this.user.username) || ROLES[this.user.role].home) : '/login';
  }
};
