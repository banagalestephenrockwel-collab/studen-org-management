/* auth.js - Register / Login + Member Drawer Navigation + Admin Logout & Inbox
   Load it AFTER your main <script>:  <script src="auth.js"></script>
   Admin (fixed account): username "admin", password "admin123" */

class Account {
  #username; #hash;
  constructor(username, password, hashed = false) {
    if (new.target === Account) throw new Error('Account is abstract.');
    const id = (username || '').trim();
    if (id.toLowerCase() !== 'admin' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) {
      throw new Error('Enter a valid email address.');
    }
    this.#username = username.trim().toLowerCase();
    if (hashed) this.#hash = password; else this.setPassword(password);
  }
  static hash(s) {
    let h = 5381;
    for (const c of s) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
    return h.toString(16) + s.length;
  }
  get username() { return this.#username; }
  set username(v) {
    const id = (v || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) throw new Error('Enter a valid email address.');
    this.#username = id;
  }
  get hash() { return this.#hash; }
  get role() { throw new Error('Subclass must implement role.'); }
  setPassword(pw) {
    if (!pw || pw.length < 6) throw new Error('Password must be at least 6 characters.');
    this.#hash = Account.hash(pw);
  }
  verify(pw) { return this.#hash === Account.hash(pw || ''); }
}

class AdminAccount extends Account {
  get role() { return 'Admin'; }
}

class UserAccount extends Account {
  #studentId; #orgName;
  constructor(username, password, studentId, orgName, hashed = false) {
    super(username, password, hashed);
    this.#studentId = studentId;
    this.#orgName = orgName;
  }
  get studentId() { return this.#studentId; }
  get orgName() { return this.#orgName; }
  get role() { return 'User'; }
  toJSON() { return { u: this.username, h: this.hash, id: this.#studentId, org: this.#orgName }; }
  static fromJSON(d) { return new UserAccount(d.u, d.h, d.id, d.org, true); }
}

class AuthService {
  static KEY = 'student-org-accounts-v1';
  static MSG_KEY = 'student-org-messages-v1';
  #admin = new AdminAccount('admin', 'admin123');
  #users = [];
  #messages = [];

  constructor() {
    try {
      (JSON.parse(localStorage.getItem(AuthService.KEY)) || [])
        .forEach(d => this.#users.push(UserAccount.fromJSON(d)));
    } catch (e) {}
    try {
      this.#messages = JSON.parse(localStorage.getItem(AuthService.MSG_KEY)) || [];
    } catch (e) {}
  }

  get users() { return [...this.#users]; }
  get messages() { return [...this.#messages]; }

  persist() {
    try { localStorage.setItem(AuthService.KEY, JSON.stringify(this.#users)); } catch (e) {}
  }
  persistMessages() {
    try { localStorage.setItem(AuthService.MSG_KEY, JSON.stringify(this.#messages)); } catch (e) {}
  }

  find(u) {
    u = (u || '').trim().toLowerCase();
    return this.#users.find(x => x.username === u);
  }
  findByStudent(orgName, studentId) {
    return this.#users.find(x => x.orgName === orgName && x.studentId === studentId);
  }
  add(acc) {
    if (acc.username === this.#admin.username || this.find(acc.username)) {
      throw new Error('That email is already registered.');
    }
    this.#users.push(acc);
    this.persist();
  }
  drop(username) {
    this.#users = this.#users.filter(x => x.username !== username);
    this.persist();
  }
  login(u, p) {
    u = (u || '').trim().toLowerCase();
    const a = u === this.#admin.username ? this.#admin : this.find(u);
    if (!a || !a.verify(p)) throw new Error('Wrong email or password.');
    return a;
  }

  /* ---- Messaging between Member & Admin ---- */
  threadFor(orgName, studentId) {
    return this.#messages.filter(m => m.orgName === orgName && m.studentId === studentId);
  }
  sendMessage({ orgName, studentId, senderName, fromRole, text }) {
    const clean = (text || '').trim();
    if (!clean) throw new Error('Please type a message first.');
    this.#messages.push({
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      orgName,
      studentId,
      senderName,
      fromRole,
      text: clean,
      time: new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
      readByAdmin: fromRole === 'admin',
      readByMember: fromRole === 'member'
    });
    this.persistMessages();
  }
  markReadForMember(orgName, studentId) {
    let changed = false;
    this.#messages.forEach(m => {
      if (m.orgName === orgName && m.studentId === studentId && !m.readByMember) {
        m.readByMember = true;
        changed = true;
      }
    });
    if (changed) this.persistMessages();
  }
  markReadForAdmin(orgName, studentId) {
    let changed = false;
    this.#messages.forEach(m => {
      if (m.orgName === orgName && m.studentId === studentId && !m.readByAdmin) {
        m.readByAdmin = true;
        changed = true;
      }
    });
    if (changed) this.persistMessages();
  }
  unreadForMember(orgName, studentId) {
    return this.#messages.filter(m => m.orgName === orgName && m.studentId === studentId && !m.readByMember).length;
  }
  unreadForAdmin() {
    return this.#messages.filter(m => !m.readByAdmin).length;
  }
}

/* ---------- state + helpers ---------- */
const auth = new AuthService();
let session = null;
let authTab = 'login';
let memberPage = 'dashboard';
let drawerOpen = false;
let adminThreadKey = null;

const orgOfAcc = a => orgs.find(o => o.name === a.orgName);
const memberOfAcc = a => { const o = orgOfAcc(a); return o && o.find(a.studentId); };
const money = n => 'PHP ' + n.toLocaleString(undefined, { minimumFractionDigits: 2 });

/* ---------- header setup ---------- */
const hdr = document.querySelector('header');
hdr.insertAdjacentHTML('afterbegin', `
  <button type="button" id="menuBtn" data-x="toggleDrawer" aria-label="Open navigation menu" title="Menu">
    <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" fill="none" stroke-width="2.2" stroke-linecap="round">
      <line x1="3" y1="6" x2="21" y2="6"></line>
      <line x1="3" y1="12" x2="21" y2="12"></line>
      <line x1="3" y1="18" x2="21" y2="18"></line>
    </svg>
  </button>
`);
hdr.insertAdjacentHTML('beforeend', '<div id="bar"></div>');

/* ---------- styles ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
body:not([data-mode="admin"]) header > :not(h1):not(#bar):not(#menuBtn){display:none !important}
body:not([data-mode="member"]) #menuBtn{display:none !important}

#bar{
  margin-left:auto;
  display:flex !important;
  gap:8px;
  align-items:center;
  flex-shrink:0;
}
.hdr-btn{
  padding:8px 14px;
  border-radius:10px;
  border:1px solid rgba(255,255,255,.35);
  background:rgba(255,255,255,.14);
  color:#fff;
  font-size:13px;
  font-weight:600;
  cursor:pointer;
  white-space:nowrap;
}
.hdr-btn:hover{background:rgba(255,255,255,.25)}
.hdr-btn.logout{
  background:#dc2626;
  border-color:#dc2626;
  color:#fff;
}
.hdr-btn.logout:hover{background:#b91c1c}

#menuBtn{
  display:inline-flex;align-items:center;justify-content:center;
  width:40px;height:40px;border-radius:10px;border:1px solid rgba(255,255,255,.25);
  background:rgba(255,255,255,.12);color:inherit;cursor:pointer;padding:0;flex:none;
}
#menuBtn:hover{background:rgba(255,255,255,.22)}

/* Slide-out Drawer */
.drw-backdrop{
  position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:998;
  opacity:0;pointer-events:none;transition:opacity .2s ease;
}
.drw-backdrop.open{opacity:1;pointer-events:auto}
.drw{
  position:fixed;top:0;left:0;bottom:0;width:280px;max-width:82vw;
  background:#fff;color:#1e293b;z-index:999;box-shadow:4px 0 24px rgba(0,0,0,.18);
  transform:translateX(-102%);transition:transform .24s ease;
  display:flex;flex-direction:column;
}
.drw.open{transform:translateX(0)}
.drw-head{
  padding:20px 18px;background:#123a6b;color:#fff;
  display:flex;align-items:flex-start;justify-content:space-between;gap:10px;
}
.drw-avatar{
  width:42px;height:42px;border-radius:50%;background:rgba(255,255,255,.18);
  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:17px;margin-bottom:10px;
}
.drw-name{font-weight:700;font-size:15px;line-height:1.25}
.drw-meta{font-size:12px;opacity:.82;margin-top:2px}
.drw-close{
  background:none;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:2px 6px;opacity:.85;
}
.drw-nav{padding:12px 10px;display:flex;flex-direction:column;gap:4px;flex:1}
.drw-item{
  display:flex;align-items:center;gap:12px;width:100%;text-align:left;
  padding:11px 14px;border:0;border-radius:10px;background:transparent;
  color:#334155;font-size:14px;font-weight:600;cursor:pointer;
}
.drw-item:hover{background:#f1f5f9}
.drw-item.on{background:#e8f0fe;color:#123a6b}
.drw-item svg{width:19px;height:19px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.drw-badge{
  margin-left:auto;background:#dc2626;color:#fff;font-size:11px;font-weight:700;
  padding:2px 7px;border-radius:999px;
}
.drw-foot{padding:12px 14px;border-top:1px solid #e2e8f0}

/* Chat / Messages UI */
.chat-box{
  display:flex;flex-direction:column;gap:10px;max-height:360px;overflow-y:auto;
  padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:12px;
}
.msg{max-width:80%;padding:10px 14px;border-radius:14px;font-size:14px;line-height:1.4;word-wrap:break-word}
.msg.me{align-self:flex-end;background:#123a6b;color:#fff;border-bottom-right-radius:4px}
.msg.them{align-self:flex-start;background:#fff;color:#1e293b;border:1px solid #e2e8f0;border-bottom-left-radius:4px}
.msg-meta{font-size:11px;opacity:.72;margin-top:4px}
.chat-form{display:flex;gap:8px}
.chat-form input{flex:1;margin:0}

/* Login / Register styles */
.lg{max-width:400px;margin:30px auto;background:#fff;border-radius:20px;padding:32px 28px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center}
.lg h2{margin:0 0 4px;color:#123a6b}
.lg .sub{color:#7b8794;font-size:13px;margin:0 0 24px}
.lg .lg-f{display:flex;align-items:center;gap:14px;border:1.5px solid #e1e8f0;border-radius:14px;padding:0 16px;height:56px;margin-bottom:16px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.05)}
.lg .lg-f:focus-within{border-color:#123a6b}
.lg .lg-f svg{width:24px;height:24px;stroke:#1e3a6e;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.lg .lg-f input,.lg .lg-f select{border:0!important;outline:0!important;box-shadow:none!important;flex:1;width:auto!important;min-width:0;padding:0!important;margin:0!important;font-size:16px;background:transparent!important;color:#334155}
.lg input::-ms-reveal,.lg input::-ms-clear{display:none}
.lg input::-webkit-credentials-auto-fill-button{visibility:hidden;display:none!important;pointer-events:none}
.lg .lg-eye{background:none!important;border:0!important;padding:0!important;cursor:pointer;display:flex;box-shadow:none!important}
.lg .lg-btn{width:100%;height:52px;border:0;border-radius:14px;background:#123a6b;color:#fff;font-size:16px;font-weight:600;cursor:pointer;box-shadow:0 3px 8px rgba(18,58,107,.35)}
.lg .lg-reg{margin-top:20px;font-size:14px;color:#222}
.lg .lg-reg a{color:#2a4d82;font-weight:600;font-size:15px;margin-left:6px;cursor:pointer}
</style>`);

const EYE_SVG = `<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;

/* ---------- auth views ---------- */
function authView() {
  document.body.dataset.mode = 'auth';
  drawerOpen = false;
  $('#bar').innerHTML = '';

  if (authTab === 'login') {
    $('#app').innerHTML = `<div class="lg">
      <h2>Welcome back</h2>
      <p class="sub">Log in to continue</p>
      <div class="lg-f">
        <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>
        <input id="l-user" type="text" inputmode="email" placeholder="Email or admin" autocomplete="username">
      </div>
      <div class="lg-f">
        <svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>
        <input id="l-pass" type="password" placeholder="Password" autocomplete="current-password">
        <button type="button" class="lg-eye" data-x="togglepw" data-for="l-pass" aria-label="Show password">${EYE_SVG}</button>
      </div>
      <button type="button" class="lg-btn" data-x="doLogin">Log In</button>
      <div class="lg-reg">Don't have an account? <a data-x="toReg">Register</a></div>
    </div>`;
    return;
  }

  $('#app').innerHTML = `<div class="lg">
    <h2>Create member account</h2>
    <p class="sub">Link your registered Student ID</p>
    <div class="lg-f">
      <svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V7l7-4 7 4v14"/></svg>
      <select id="r-org">${orgs.map(o => `<option value="${esc(o.name)}">${esc(o.name)}</option>`).join('')}</select>
    </div>
    <div class="lg-f">
      <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M15 8h3M15 12h3M7 16h10"/></svg>
      <input id="r-sid" type="text" placeholder="Student ID (e.g. 2023-0001)">
    </div>
    <div class="lg-f">
      <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>
      <input id="r-email" type="email" placeholder="Registered Email">
    </div>
    <div class="lg-f">
      <svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>
      <input id="r-pass" type="password" placeholder="Create Password (min 6 chars)">
      <button type="button" class="lg-eye" data-x="togglepw" data-for="r-pass" aria-label="Show password">${EYE_SVG}</button>
    </div>
    <button type="button" class="lg-btn" data-x="doReg">Register</button>
    <div class="lg-reg">Already registered? <a data-x="toLogin">Log In</a></div>
  </div>`;
}

/* ---------- member portal + 3-line drawer ---------- */
function memberView() {
  document.body.dataset.mode = 'member';
  const o = orgOfAcc(session);
  const m = memberOfAcc(session);

  $('#bar').innerHTML = `<button type="button" class="hdr-btn logout" data-x="logout">Log out</button>`;

  if (!o || !m) {
    $('#app').innerHTML = `<div class="card"><h2>Account unavailable</h2>
      <p>Your member record could not be found in <b>${esc(session.orgName)}</b>. Please contact the administrator.</p></div>`;
    return;
  }

  if (memberPage === 'messages') {
    auth.markReadForMember(o.name, m.id);
  }
  const unread = auth.unreadForMember(o.name, m.id);
  const initials = m.name.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();

  const drawerHTML = `
    <div class="drw-backdrop ${drawerOpen ? 'open' : ''}" data-x="closeDrawer"></div>
    <aside class="drw ${drawerOpen ? 'open' : ''}" aria-label="Member navigation">
      <div class="drw-head">
        <div>
          <div class="drw-avatar">${esc(initials)}</div>
          <div class="drw-name">${esc(m.name)}</div>
          <div class="drw-meta">${esc(m.id)} · ${esc(m.role)}</div>
        </div>
        <button type="button" class="drw-close" data-x="closeDrawer" aria-label="Close menu">&times;</button>
      </div>
      <div class="drw-nav">
        <button type="button" class="drw-item ${memberPage === 'dashboard' ? 'on' : ''}" data-x="nav" data-page="dashboard">
          <svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
          Dashboard
        </button>
        <button type="button" class="drw-item ${memberPage === 'profile' ? 'on' : ''}" data-x="nav" data-page="profile">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6"/></svg>
          Profile
        </button>
        <button type="button" class="drw-item ${memberPage === 'settings' ? 'on' : ''}" data-x="nav" data-page="settings">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          Settings
        </button>
        <button type="button" class="drw-item ${memberPage === 'messages' ? 'on' : ''}" data-x="nav" data-page="messages">
          <svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          Message Admin
          ${unread ? `<span class="drw-badge">${unread}</span>` : ''}
        </button>
      </div>
      <div class="drw-foot">
        <button type="button" class="drw-item" style="color:#dc2626" data-x="logout">
          <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          Log out
        </button>
      </div>
    </aside>
  `;

  let bodyHTML = '';

  if (memberPage === 'dashboard') {
    const acts = o.activities;
    const myPays = o.payments.filter(p => p.memberId === m.id);
    bodyHTML = `
      <div class="stats">
        <div class="stat"><b style="font-size:15px;padding-top:6px">${esc(o.name)}</b><span>Organization</span></div>
        <div class="stat"><b>${esc(m.title)}</b><span>Role</span></div>
        <div class="stat"><b>${o.attendanceOf(m.id)}/${acts.length}</b><span>Attendance</span></div>
        <div class="stat"><b style="font-size:16px;padding-top:5px">${money(o.totalPaid(m.id))}</b><span>Total Paid</span></div>
      </div>
      <div class="card">
        <h2>Activities & Attendance</h2>
        ${acts.length ? acts.map(a => `
          <div style="padding:8px 0;border-bottom:1px solid var(--bd);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div>
              <span class="tag ${a.type === 'Event' ? 'o' : ''}">${a.type}</span>
              <b>${esc(a.title)}</b>
              <div style="font-size:13px;color:var(--mut);margin-top:3px">${a.date} · ${esc(a.venue)} · ${esc(a.extra)}</div>
            </div>
            <div><span class="tag ${a.attendedBy(m.id) ? '' : 'off'}">${a.attendedBy(m.id) ? '✅ Attended' : '⬜ Absent'}</span></div>
          </div>`).join('') : '<div class="empty">No activities recorded yet.</div>'}
      </div>
      <div class="card">
        <h2>My Payments</h2>
        ${myPays.length ? `<div class="tw"><table><thead><tr><th>Date</th><th>Method</th><th>Receipt</th></tr></thead><tbody>
          ${myPays.map(p => `<tr><td>${p.date}</td><td><span class="tag">${p.method}</span></td><td>${esc(p.pay())}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">No payments recorded yet.</div>'}
      </div>`;
  } else if (memberPage === 'profile') {
    bodyHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px">
          <div>
            <h2 style="margin:0">${esc(m.name)}</h2>
            <div style="color:var(--mut);font-size:13px">${esc(o.name)}</div>
          </div>
          <div>
            <span class="tag ${m instanceof Officer ? 'o' : ''}">${esc(m.role)}</span>
            <span class="tag ${m.active ? '' : 'off'}">${m.active ? 'Active' : 'Inactive'}</span>
          </div>
        </div>
        <div class="tw"><table><tbody>
          ${m.displayInfo().map(line => {
            const [k, ...rest] = line.split(': ');
            return `<tr><th style="width:160px;text-align:left;color:var(--mut)">${esc(k)}</th><td>${esc(rest.join(': '))}</td></tr>`;
          }).join('')}
          <tr><th style="text-align:left;color:var(--mut)">Organization</th><td>${esc(o.name)}</td></tr>
          <tr><th style="text-align:left;color:var(--mut)">Total Contributions</th><td>${money(o.totalPaid(m.id))}</td></tr>
        </tbody></table></div>
        <div class="row" style="margin-top:14px">
          <button class="b" data-x="nav" data-page="settings">Edit Profile Information</button>
        </div>
      </div>`;
  } else if (memberPage === 'settings') {
    bodyHTML = `
      <div class="card">
        <h2>Edit Member Information</h2>
        <p style="color:var(--mut);font-size:13px;margin-top:-4px">Update your personal details in <b>${esc(o.name)}</b>.</p>
        <div class="grid">
          <div><label>Student ID (Read-only)</label><input value="${esc(m.id)}" readonly></div>
          <div><label>Full Name</label><input id="s-name" value="${esc(m.name)}"></div>
          <div><label>Email Address</label><input id="s-email" type="email" value="${esc(m.email)}"></div>
          <div><label>Course</label><input id="s-course" value="${esc(m.course)}"></div>
          <div><label>Year Level</label>
            <select id="s-year">${[1, 2, 3, 4].map(n => `<option value="${n}" ${m.year === n ? 'selected' : ''}>Year ${n}</option>`).join('')}</select>
          </div>
          <div><label>New Password (optional)</label><input id="s-pass" type="password" placeholder="Leave blank to keep current"></div>
        </div>
        <div class="row">
          <button class="b" data-x="saveSettings">Save Changes</button>
          <button class="g" data-x="nav" data-page="profile">View Profile</button>
        </div>
      </div>`;
  } else if (memberPage === 'messages') {
    const thread = auth.threadFor(o.name, m.id);
    bodyHTML = `
      <div class="card">
        <h2>Message Admin</h2>
        <p style="color:var(--mut);font-size:13px;margin-top:-4px">Send inquiries, excuses, or record correction requests directly to the organization administrator.</p>
        <div class="chat-box" id="chatBox">
          ${thread.length ? thread.map(msg => `
            <div class="msg ${msg.fromRole === 'member' ? 'me' : 'them'}">
              <div>${esc(msg.text)}</div>
              <div class="msg-meta">${msg.fromRole === 'member' ? 'You' : 'Admin'} · ${esc(msg.time)}</div>
            </div>`).join('') : '<div class="empty">No messages yet. Start a conversation with the admin below.</div>'}
        </div>
        <div class="chat-form">
          <input id="m-msg" placeholder="Type your message to the admin…">
          <button class="b" data-x="sendMemberMsg">Send</button>
        </div>
      </div>`;
  }

  $('#app').innerHTML = drawerHTML + bodyHTML;
  const cb = $('#chatBox');
  if (cb) cb.scrollTop = cb.scrollHeight;
}

/* ---------- hook into Admin render() to add Messages inbox + Logout ---------- */
const _origRender = render;
render = function () {
  if (!session) return authView();
  if (session.role === 'User') return memberView();

  document.body.dataset.mode = 'admin';
  const unreadAdmin = auth.unreadForAdmin();
  $('#bar').innerHTML = `
    <button type="button" class="hdr-btn" data-x="adminInbox">
      Messages ${unreadAdmin ? `(${unreadAdmin})` : ''}
    </button>
    <button type="button" class="hdr-btn logout" data-x="logout">Log out</button>
  `;

  if (tab === 'inbox') {
    $('#orgSel').innerHTML = orgs.map((o, i) => `<option value="${i}" ${i === cur ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
    const allMsgs = auth.messages;
    const threadsMap = new Map();
    allMsgs.forEach(msg => {
      const k = `${msg.orgName}::${msg.studentId}`;
      if (!threadsMap.has(k)) threadsMap.set(k, []);
      threadsMap.get(k).push(msg);
    });
    const keys = [...threadsMap.keys()];
    if (!adminThreadKey || !threadsMap.has(adminThreadKey)) adminThreadKey = keys[0] || null;

    let inboxHTML = `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap">
        <h2 style="margin:0">Member Messages</h2>
        <button type="button" class="g" data-x="backToAdmin">← Back to Organization</button>
      </div>`;

    if (!keys.length) {
      inboxHTML += `<div class="empty">No messages from members yet.</div></div>`;
    } else {
      const [selOrg, selSid] = adminThreadKey.split('::');
      auth.markReadForAdmin(selOrg, selSid);
      const activeMsgs = threadsMap.get(adminThreadKey) || [];
      inboxHTML += `
        <div class="grid" style="margin-bottom:12px">
          <div>
            <label>Select Conversation</label>
            <select id="adm-thread">
              ${keys.map(k => {
                const list = threadsMap.get(k);
                const last = list[list.length - 1];
                return `<option value="${esc(k)}" ${k === adminThreadKey ? 'selected' : ''}>${esc(last.senderName)} (${esc(last.studentId)}) — ${esc(last.orgName)}</option>`;
              }).join('')}
            </select>
          </div>
        </div>
        <div class="chat-box" id="admChatBox">
          ${activeMsgs.map(msg => `
            <div class="msg ${msg.fromRole === 'admin' ? 'me' : 'them'}">
              <div>${esc(msg.text)}</div>
              <div class="msg-meta">${msg.fromRole === 'admin' ? 'Admin (You)' : esc(msg.senderName)} · ${esc(msg.time)}</div>
            </div>`).join('')}
        </div>
        <div class="chat-form">
          <input id="adm-reply" placeholder="Write a reply to ${esc(activeMsgs[0].senderName)}…">
          <button type="button" class="b" data-x="sendAdminReply">Reply</button>
        </div>
      </div>`;
    }
    $('#app').innerHTML = inboxHTML;
    const acb = $('#admChatBox');
    if (acb) acb.scrollTop = acb.scrollHeight;
    return;
  }

  _origRender();
};

/* ---------- event listeners for auth, drawer, settings & messages ---------- */
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-x]');
  if (!el) return;
  const x = el.dataset.x;

  if (x === 'togglepw') {
    const inp = $('#' + el.dataset.for);
    if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
  }
  if (x === 'toReg') { authTab = 'register'; render(); }
  if (x === 'toLogin') { authTab = 'login'; render(); }

  if (x === 'doLogin') {
    try {
      session = auth.login(v('l-user'), v('l-pass'));
      memberPage = 'dashboard';
      drawerOpen = false;
      render();
    } catch (e) { toast(e.message); }
  }

  if (x === 'doReg') {
    try {
      const orgName = v('r-org');
      const sid = v('r-sid').trim();
      const email = v('r-email').trim().toLowerCase();
      const pass = v('r-pass');
      const targetOrg = orgs.find(o => o.name === orgName);
      if (!targetOrg) throw new Error('Organization not found.');
      const mem = targetOrg.find(sid);
      if (!mem) throw new Error('Student ID not found in ' + orgName + '. Ask the admin to register you first.');
      if (mem.email.toLowerCase() !== email) throw new Error('Email does not match the member record.');
      if (auth.findByStudent(orgName, sid)) throw new Error('An account already exists for this Student ID.');

      const acc = new UserAccount(email, pass, sid, orgName);
      auth.add(acc);
      session = acc;
      memberPage = 'dashboard';
      toast('Account created!');
      render();
    } catch (e) { toast(e.message); }
  }

  if (x === 'logout') {
    session = null;
    drawerOpen = false;
    if (tab === 'inbox') tab = 'members';
    toast('Logged out');
    render();
  }

  /* Three-line drawer controls */
  if (x === 'toggleDrawer') { drawerOpen = !drawerOpen; render(); }
  if (x === 'closeDrawer') { drawerOpen = false; render(); }
  if (x === 'nav') {
    memberPage = el.dataset.page;
    drawerOpen = false;
    render();
  }

  /* Save Member Settings */
  if (x === 'saveSettings') {
    act(() => {
      const m = memberOfAcc(session);
      if (!m) throw new Error('Member record not found.');
      const newEmail = v('s-email').trim().toLowerCase();
      const newPass = v('s-pass');

      if (newEmail !== session.username && auth.find(newEmail)) {
        throw new Error('That email is already used by another account.');
      }
      m.name = v('s-name');
      m.email = newEmail;
      m.course = v('s-course');
      m.year = v('s-year');

      session.username = newEmail;
      if (newPass) session.setPassword(newPass);
      auth.persist();

      $('#s-pass').value = '';
      toast('Profile & settings updated');
    });
  }

  /* Send message to Admin */
  if (x === 'sendMemberMsg') {
    try {
      const o = orgOfAcc(session);
      const m = memberOfAcc(session);
      auth.sendMessage({
        orgName: o.name,
        studentId: m.id,
        senderName: m.name,
        fromRole: 'member',
        text: v('m-msg')
      });
      render();
    } catch (e) { toast(e.message); }
  }

  /* Admin Inbox Controls */
  if (x === 'adminInbox') { tab = 'inbox'; render(); }
  if (x === 'backToAdmin') { tab = 'members'; render(); }
  if (x === 'sendAdminReply') {
    try {
      if (!adminThreadKey) return;
      const [orgName, studentId] = adminThreadKey.split('::');
      auth.sendMessage({
        orgName,
        studentId,
        senderName: 'Admin',
        fromRole: 'admin',
        text: v('adm-reply')
      });
      render();
    } catch (e) { toast(e.message); }
  }
});

document.addEventListener('change', ev => {
  if (ev.target.id === 'adm-thread') {
    adminThreadKey = ev.target.value;
    render();
  }
});

document.addEventListener('keydown', ev => {
  if (ev.key === 'Enter') {
    if (ev.target.id === 'm-msg') document.querySelector('[data-x="sendMemberMsg"]')?.click();
    if (ev.target.id === 'adm-reply') document.querySelector('[data-x="sendAdminReply"]')?.click();
    if (ev.target.id === 'l-pass') document.querySelector('[data-x="doLogin"]')?.click();
  }
});

/* Initial render */
render();