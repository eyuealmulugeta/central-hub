// State store. Views read and change data only through this module, and it
// keeps the same shape whichever backend holds the data:
//
//   Local (no sign-in)             Cloud (Firebase)
//   sf:meta      project list      projects/<id>                       settings, one doc per project
//   sf:global    prices, rates     global/main                         price matrix, rates, letterhead
//   sf:ws:<id>   one workspace     projects/<id>/<section>/<record>    one doc per record
//                                  users/<email>, config/setup         who may see what
//
// Operational data is reachable only through `store.ws`, which resolves to the
// active project's own workspace, so one project's data cannot leak into another.

import { seed } from './seed.js';
import { cleanPrefs, CH_TYPES } from '../engine/notifprefs.js';   // v1.109.0
import { emptyWorkspace, emptyCompany, OWNER_SECTIONS, PUBLIC_SECTIONS, DEFAULT_MARKUPS } from './schema.js';
import { SECTIONS, COMPANY_SECTIONS, diffWorkspace, sectionFromDocs, stamp } from './sync.js';
import { todayISO, uid, DEFAULT_WEEK } from './util.js';
import { isGMRanks, newOfficePages } from './access.js';   // v1.48.0 (R1, R2)
import { ROLE_PAGES, pagesOf, mayOpen, seesMoney, seesPay, companySections, MONEY_SECTIONS, PAY_SECTIONS } from './access.js';
import { movePayOut } from '../engine/people.js';
import { receiptWrites, keep as keepReceipt } from '../engine/receipts.js';   // v1.37.0: Sent / Delivered / Seen
import { joinDates } from '../engine/people.js';
import { divisionsOf } from './nav.js';
import { DIVIDED, stampPlan } from './division.js';
import { prefs, prefsPath } from './prefs.js';
import { OWNER_RANKS } from '../engine/evaluation.js';
import { lostBetween, restore } from '../engine/undo.js';
import { binEntry, projectEntry, restoreEntry, binExpired, binDays, keptForGood } from '../engine/bin.js';
import { isLimited, isActive } from '../engine/deployment.js';
import { claim, sessionPath, newDeviceId, deviceName, isEnded, HEARTBEAT_MS } from '../engine/session.js';
import { syncCrewPhotos } from './crewphotos.js';
import { presence, newEntry, seesSignins, BEAT_MS, KEEP_DAYS, inputClock } from '../engine/signlog.js';   // v0.98.0 (G2)
import { entry as actEntry, isRepeat } from '../engine/activity.js';   // v0.99.0 (G1)

const K = { meta: 'sf:meta', global: 'sf:global', company: 'sf:company', ws: id => `sf:ws:${id}`, active: 'sf:active' };
const COMPANY_PATH = 'company/main';
export const SERVER_BACKUP_URL = 'https://europe-west1-amistad-ops.cloudfunctions.net/backupFile';   // v1.46.0 (QA B1)
const VERSION = 1;
// What a Site user may read. Must match firestore.rules.
const SUMMARY_REPEAT_MS = 10 * 60 * 1000;
const SITE_SECTIONS = ['tasks', 'reports', 'items', 'team', 'assemblies', 'procurement', 'requests', 'attendance', 'siteInstr'];

const ls = () => globalThis.localStorage;
const read = key => { try { return JSON.parse(ls().getItem(key)); } catch { return null; } };
const write = (key, value) => {
  try { ls().setItem(key, JSON.stringify(value)); } catch (e) { console.warn('Could not save', key, e); }
};
const clean = v => JSON.parse(JSON.stringify(v));

let meta = { projects: [], activeId: null };
let global = null;
let company = emptyCompany();   // company-wide records (shipments, ...), not tied to one project
export const ROUTES = ['script', 'read', 'both'];   // v0.44.0: Both (E3a)
const pingFns = new Set();         // v0.37.0: listeners of fieldPing (Field Report's "something changed")
let fieldRoute = null;           // Phase E1: public/fieldRoute, how Field Report phones read their data
let outs = [];                 // v1.1.0 (G4): the outgoing register (all for the Admin and Tier 1, one's own for the others)
let feed = null;   // v1.2.0 (G5): datafeed/latest
let siteSpots = [];   // v1.53.0 (FR 2.92.0): Spotlight notes and visitors, live from the phones (the Admin and the GM)
let weekly = [];               // v1.86.0 (F1): weekly/<Monday> report summaries
let urgent = [];               // v0.72.0: urgent notices from the GM (engine/urgent.js)
let notifPrefs = null;         // v1.109.0: this person's Settings › Notifications (notifPrefs/<email>)
let notifLock = null;          // v1.109.0: the types the Admin/GM keeps on for everyone (notifPrefs/_lock)
let rcpt = { ch: [], dm: [], c: false, d: false };
let people = null;   // v1.38.0: directory/people (Discuss names, positions, projects)   // v1.37.0: Discuss receipts (engine/receipts.js)
/** v1.37.0: write this person's Delivered (got) or, for the conversation on screen, Seen. */
function receiptsTick(field = 'got', only = '') {
  if (!api || !me || !rcpt.c || !rcpt.d) return;
  if (field === 'seen' && typeof document !== 'undefined' && document.hidden) return;
  const writes = receiptWrites({ list: [...(company.messages || []), ...(company.direct || [])], mine: [...rcpt.ch, ...rcpt.dm], me: me.email, name: profile.name || me.name || '', field, only });
  for (const w of writes) {
    if (w.sec === 'dmSeen') rcpt.dm = keepReceipt(rcpt.dm, w); else rcpt.ch = keepReceipt(rcpt.ch, w);
    Promise.resolve(api.set(`${COMPANY_PATH}/${w.sec}/${w.id}`, w.data)).catch(() => {});
  }
}
let booking = null;              // settings of the public booking page (public/booking); null = the defaults
const cache = new Map();
const subscribers = new Set();
const errorSubscribers = new Set();
const undoSubscribers = new Set();   // told when a person deleted or cleared something, with a way to put it back
const netSubscribers = new Set();    // told when the count of changes waiting to reach the database changes
let pending = 0;                      // changes sent and not yet confirmed by the database (they wait here while offline)
let userEditing = false;               // true while a handler of something a person did runs: only those can be undone
let deleting = null;                  // v0.26.0: { page } while a delete handler runs: what it takes away goes to the recycle bin
let bin = [];                          // v0.26.0: the recycle bin (bin/<id>), read by the Admin only
const NO_BIN = new Set(['messages', 'direct', 'trash', 'signfiles']);
let faults = [];                      // problems reported by devices: the Owner sees these
const emit = () => subscribers.forEach(fn => fn());

// ---- cloud state ----
let api = null;          // adapter from cloud.js; null = local mode
let me = null;           // { email, name }
let ownerEmail = '';     // config/setup.owner: the Admin, who is never offered for evaluation
let coOwners = [];        // the other owners (config/setup.coOwners): the same rights as the Admin
let primary = true;      // the first owner: the only one who adds or removes co-owners and hands the role on
let role = 'owner';      // owner | office | site. Local mode has no sign-in, so everything is allowed.
let users = [];          // other people with access (the Owner sees these)
let requests = [];       // people who signed in and are waiting for the Admin's approval
let loading = false;     // the open workspace is still arriving
let connectedAt = 0;     // when this sign-in started: counts are not trusted to lower a "read" mark for a few seconds
let pages = ROLE_PAGES.office;   // pages this person may open (the Admin opens everything)
let ranks = OWNER_RANKS;   // Site Engineer, Project Engineer, General Manager: decides whom this person may evaluate
let session = null;      // the record this device holds in sessions/<email>: one signed-in device per person (not the Admin)
let heartbeat = null;    // timer that keeps the session record fresh
let sessions = [];       // every person's session record (the Owner sees these, to reset one)
let signlogs = [];      // v0.98.0: the last 31 days of sign-ins of both apps (the Admin and Tier 1 read them)
let here = null;        // v0.98.0: this device's presence loop (engine/signlog.js)
let acts = [];          // v0.99.0: the last 31 days of the activity record (the Admin and Tier 1 read them)
let lastAct = null;
let lockedBy = null;     // the record of the device that holds this person's session, when this one was refused
const endedSubscribers = [];
let divisions = [];       // the divisions this person works in (empty = both); set by the Admin
let gmAdmin = false;   // v1.51.0 (owner, 10 Nov): the GM does all the Admin does, but is not the first Admin (no hand-over, no Executive Partners)
let gmView = false;   // v1.48.0 (owner R2): the GM reads HR, salary and pay; changes only letters there
let execView = false;   // v1.47.0 (owner Q2): an Executive reads every page but pay and HR, and changes nothing
let limited = false;      // sees only the projects linked to their email (every Site user; an Office user the Admin limited)
let approver = false;    // may issue client reports (the Owner, or Office users the Owner ticked)
let profile = { name: '', title: '' }; // how the signed-in person is named on documents they approve
// When the signed-in person was given access (since) and put on each project (joined): Discuss shows them only
// what was written from then on. Empty for people given access before v0.16.1, who keep the history.
let since = '';
let joined = {};
let openId = null;
let shared = [];         // listeners that live for the whole session
let opened = [];         // listeners of the open workspace
const sentSummary = new Map(); // project id -> { key, at }: the last sidebar summary this browser wrote

/** A random id for this device, kept in this browser. */
function deviceId() {
  try {
    let id = localStorage.getItem('sf:device');
    if (!id) { id = newDeviceId(); localStorage.setItem('sf:device', id); }
    return id;
  } catch { return 'device-unknown'; }
}
/** v0.98.0 (G2): the sign-in history of this device; the server adds the approximate place. */
function startPresence() {
  if (!api || !me?.email || typeof document === 'undefined') return;
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const standalone = (() => { try { return matchMedia('(display-mode: standalone)').matches; } catch { return false; } })();
  here = presence(now => newEntry({ app: 'CH', email: me.email, name: profile?.name || me.name || '', position: profile?.title || (role === 'owner' ? 'Admin' : ''), projects: role === 'owner' ? [] : assigned, device: deviceName(ua), mode: standalone ? 'app' : 'browser', now }), {
    create: e => api.set(`signlog/${e.id}`, e),
    touch: (id, last, act) => api.merge(`signlog/${id}`, act != null ? { last, act } : { last }),
    close: (id, end) => api.merge(`signlog/${id}`, { last: end, end, how: 'signout' }),
    place: id => api.call('signPlace', { id }).catch(() => {}),
  }, inputClock(typeof document === 'undefined' ? null : document).busy);   // v1.7.0 (G3): active minutes
  const front = () => document.visibilityState === 'visible' && navigator.onLine !== false;
  const tick = () => { if (here && front()) here.tick(Date.now()); };
  const vis = () => { if (!here) return; if (document.visibilityState === 'visible') tick(); else here.hide(Date.now()); };
  tick();
  const t = setInterval(tick, BEAT_MS); t.unref?.();
  document.addEventListener('visibilitychange', vis);
  shared.push(() => { clearInterval(t); document.removeEventListener('visibilitychange', vis); });
  // v1.2.0 (G5): the data tracker's summary, made by the server
  // v1.53.0 (owner, 12 Nov): Spotlight from Field Report the moment a phone sends it; the rules give it to the Admin and the GM
  if (role === 'owner') shared.push(api.watchCol('siteSpots', docs => { siteSpots = docs; emit(); }, () => {}, ['at', '>=', new Date(Date.now() - 62 * 864e5).toISOString()]));
  if (role === 'owner' || role === 'office') shared.push(api.watchDoc('datafeed/latest', d => { feed = d; emit(); }, () => {}));
  // v1.1.0 (G4): the outgoing register
  if (seesSignins(role, ranks)) shared.push(api.watchCol('outgoing', docs => { outs = docs; emit(); }, () => {}));
  else if (me?.email) shared.push(api.watchCol('outgoing', docs => { outs = docs; emit(); }, () => {}, ['by', '==', String(me.email).toLowerCase()]));
  if (seesSignins(role, ranks)) shared.push(api.watchCol('activity', docs => { acts = docs; emit(); }, () => {}, ['at', '>=', Date.now() - 31 * 864e5]));   // v0.99.0
  if (seesSignins(role, ranks)) shared.push(api.watchCol('signlog', docs => { signlogs = docs; emit(); }, () => {}, ['start', '>=', Date.now() - 31 * 864e5]));
}
function stopSession() { clearInterval(heartbeat); heartbeat = null; session = null; }
/** This device holds the session: keep it fresh, and notice when it is taken away. */
function beginSession(record) {
  stopSession();
  session = record;
  const path = sessionPath(me.email);
  heartbeat = setInterval(() => {
    if (session && navigator.onLine !== false) api.set(path, { ...session, lastSeen: Date.now() }).catch(() => {});
  }, HEARTBEAT_MS);
  heartbeat.unref?.();   // never keeps a Node process (the tests) alive
  shared.push(() => clearInterval(heartbeat));
  shared.push(api.watchDoc(path, data => {
    if (!session || !isEnded(data, session.token)) return;
    const reason = data && !data.released ? 'taken' : 'reset';
    stopSession();
    endedSubscribers.forEach(fn => fn(reason));
  }, () => {}));
}

function fail(err) {
  console.warn(err);
  const denied = /permission/i.test(`${err?.code} ${err?.message}`);
  errorSubscribers.forEach(fn => fn(denied ? 'You do not have permission to change that.' : 'Could not save. Check the connection.'));
}
let toldAt = 0;
/** A co-owner reads everything and changes nothing: every way of writing stops here, and says so (not more than once in a few seconds). */
const viewOnly = (quiet = false) => {
  if (!api || ((primary || gmAdmin || role !== 'owner') && !execView)) return false;
  const now = Date.now();
  if (!quiet && now - toldAt > 4000 && typeof dispatchEvent === 'function') {
    toldAt = now;
    dispatchEvent(new CustomEvent('hub-toast', { detail: execView ? '✗ Executives can view, but cannot edit, delete or change anything.' : '✗ Executive Partners can view everything, but cannot edit, delete or change settings and permissions.' }));
  }
  return true;
};

const send = promise => {
  if (!promise?.then) return;
  pending++;
  netSubscribers.forEach(fn => fn());
  promise.then(() => { pending--; netSubscribers.forEach(fn => fn()); }, err => { pending--; netSubscribers.forEach(fn => fn()); fail(err); });
};

/** After something a person did: if it deleted or cleared anything, offer to put it back. */
/** v0.26.0: what a delete took away, kept in the recycle bin with who, when and from which page. */
function toBin(before, after, sections, place) {
  if (!deleting) return;
  const lost = lostBetween(before, after, sections.filter(s => !NO_BIN.has(s)));
  if (!lost?.removed.length) return;
  addBin(binEntry({ ...lost, label: lost.removed.length === 1 ? lost.label.split(',')[0] : `Deleted ${lost.removed.length} items` }, place,
    { page: deleting.page, by: me?.email || '', byName: profile?.name || me?.name || (api ? '' : 'Admin') }));
}
function addBin(e) {
  bin = [e, ...bin.filter(x => x.id !== e.id)];
  if (api) send(api.set(`bin/${e.id}`, clean(e))); else write('sf:bin', bin);
}
function dropBin(id) {
  bin = bin.filter(x => x.id !== id);
  if (api) send(api.remove(`bin/${id}`)); else write('sf:bin', bin);
}
const live = () => meta.projects.filter(p => !p.binned);

function offerUndo(before, after, sections, apply) {
  if (!userEditing) return;
  const lost = lostBetween(before, after, sections);
  if (lost) undoSubscribers.forEach(fn => fn({ label: lost.label, undo: () => apply(target => restore(target, lost)) }));
}

function load(id) {
  if (!cache.has(id)) cache.set(id, { ...emptyWorkspace(), ...(api ? {} : read(K.ws(id)) || {}) });
  return cache.get(id);
}

function install({ meta: m, global: g, workspaces, company: co }) {
  for (let i = ls().length - 1; i >= 0; i--) {
    const key = ls().key(i);
    if (key?.startsWith('sf:ws:')) ls().removeItem(key);
  }
  meta = m; global = g;
  company = { ...emptyCompany(), ...co };
  cache.clear();
  write(K.meta, meta);
  write(K.global, global);
  write(K.company, company);
  for (const [id, ws] of Object.entries(workspaces)) write(K.ws(id), ws);
}

/**
 * The project sections this person loads: a Site user the site ones (and money with a money page ticked, never pay),
 * an Office user everything but money without a money page, and pay only with Costs or Payments ticked.
 */
export function projectSections(role, pages) {
  const money = seesMoney(role, pages) ? MONEY_SECTIONS.filter(s => !PAY_SECTIONS.includes(s) || (seesPay(role, pages) && !execView)) : [];
  return role === 'site' ? [...SITE_SECTIONS, ...money] : SECTIONS.filter(s => !MONEY_SECTIONS.includes(s) || money.includes(s));
}
const readable = () => projectSections(role, pages);

/** Listen to every section of one project and keep its workspace in memory. */
function openWorkspace(id) {
  opened.forEach(off => off());
  opened = [];
  openId = id;
  cache.clear();
  loading = false;
  if (!id) return;
  const ws = load(id);
  const sections = readable();
  const pending = new Set(sections);
  loading = true;
  const arrived = section => { pending.delete(section); loading = pending.size > 0; emit(); };
  for (const section of sections) {
    opened.push(api.watchCol(`projects/${id}/${section}`,
      docs => { ws[section] = sectionFromDocs(section, docs); arrived(section); },
      err => { fail(err); arrived(section); }));
  }
  // v0.71.0: Field Report's live attendance marks and the reporter's check; read only, never a saved section
  opened.push(api.watchCol(`projects/${id}/fieldDay`, docs => { ws.fieldDays = docs; emit(); }, () => {}));
  // v0.73.0: the site people's signatures from Field Report (engine/sitesig.js); read only, never saved
  opened.push(api.watchCol(`projects/${id}/fieldSigs`, docs => { ws.fieldSigs = docs; emit(); }, () => {}));
}

function setProjects(list) {
  meta.projects = [...list].sort((a, b) => (a.created || 0) - (b.created || 0) || a.name.localeCompare(b.name));
  if (!live().some(p => p.id === meta.activeId)) meta.activeId = live()[0]?.id || null;
  if (meta.activeId !== openId) openWorkspace(meta.activeId);
  emit();
}

export const store = {
  /** Local mode: everything in this browser. */
  init(today = todayISO()) {
    meta = read(K.meta);
    global = read(K.global);
    company = { ...emptyCompany(), ...read(K.company) };
    booking = read('sf:booking');
    bin = read('sf:bin') || [];
    cache.clear();
    if (!meta?.projects?.length || !global) install(seed(today));
  },

  /**
   * Cloud mode. Resolves false when the signed-in person has not been given access.
   * The first person ever to sign in becomes the Owner.
   */
  async connect(adapter, user, today = todayISO()) {
    [...shared, ...opened].forEach(off => off());
    stopSession(); lockedBy = null; sessions = [];
    shared = []; opened = []; openId = null; users = []; requests = []; profile = { name: '', title: '' }; feed = null;
    api = adapter; me = user; connectedAt = Date.now();
    api.get(prefsPath(me.email)).then(d => { prefs.attach(api, me.email, d); emit(); }).catch(() => prefs.attach(api, me.email, null));
    company = emptyCompany();
    cache.clear();
    meta = { projects: [], activeId: ls().getItem(K.active) };

    // a refusal is tagged with what was being read, so the sign-in page can say where it stopped
    const reading = (what, promise) => promise.catch(err => { err.step = what; throw err; });
    let setup = await reading('config/setup', api.get('config/setup'));
    if (!setup) {
      try { await api.set('config/setup', { owner: me.email, created: new Date().toISOString() }); } catch { /* someone else claimed it first */ }
      setup = await api.get('config/setup');
    }
    let assigned = [];
    ownerEmail = setup?.owner || '';
    coOwners = Array.isArray(setup?.coOwners) ? setup.coOwners : [];
    primary = setup?.owner === me.email;
    const first = primary || coOwners.includes(me.email) ? null : await api.get(`users/${me.email}`).catch(() => null);
    gmAdmin = !!first && first.role === 'office' && isGMRanks('office', first.ranks || []) && first.readOnly !== true;
    if (primary || coOwners.includes(me.email) || gmAdmin) {
      role = 'owner';
      pages = ROLE_PAGES.office;
      ranks = OWNER_RANKS;
      divisions = [];
      limited = false;
      execView = false;
      gmView = false;
      approver = true;
      // the Owner's own entry under users/ exists only to hold their name and title
      const own = first || await api.get(`users/${me.email}`).catch(() => null);
      profile = { name: own?.name || '', title: own?.title || '' };
    } else {
      const mine = first;
      if (!mine) { role = null; return false; }
      role = mine.role === 'office' ? 'office' : 'site';
      pages = pagesOf({ ...mine, role });
      ranks = Array.isArray(mine.ranks) ? mine.ranks : [];
      limited = isLimited({ ...mine, role });
      execView = role === 'office' && mine.readOnly === true;   // v1.47.0: Executive
      gmView = !execView && isGMRanks(role, ranks);
      if (gmView && !pages.includes('payments')) pages = [...pages, 'payments'];   // the rules give the GM Payments too
      if (execView && !pages.includes('master')) pages = [...pages, 'master'];
      if (execView && !pages.includes('discovery')) pages = [...pages, 'discovery'];   // v1.52.0 (Discovery)   // v1.48.0 (M1–M4): the Executive reads the Master page
      divisions = Array.isArray(mine.divisions) ? mine.divisions : [];
      // nobody comes in before the Admin has chosen their department
      if (!divisionsOf({ role, divisions }).length) { role = null; return 'unassigned'; }
      approver = role === 'office' && mine.approver === true;
      profile = { name: mine.name || '', title: mine.title || '' };
      assigned = mine.projects || [];
      since = typeof mine.since === 'string' ? mine.since : '';
      joined = mine.joined && typeof mine.joined === 'object' ? mine.joined : {};
    }

    // one signed-in device per person: a second device is refused until the first signs out or
    // the Admin resets it. Silence never frees it. The Admin is never locked.
    if (role !== 'owner') {
      const got = await claim(api, { email: me.email, deviceId: deviceId(), device: deviceName(typeof navigator === 'undefined' ? '' : navigator.userAgent) });
      if (!got.ok) { lockedBy = got.by; return 'locked'; }
      if (got.record) beginSession(got.record);
    }

    // v0.98.0 (owner, G2): this session in the sign-in history, kept fresh every minute while Central Hub is in front
    startPresence();

    global = await reading('global/main', api.get('global/main'));
    if (!global) {
      global = seed(today).global; // starter materials, regions and sample prices
      if (role === 'owner' && (primary || gmAdmin)) await api.set('global/main', global);   // a co-owner never writes
    }
    shared.push(api.watchDoc('global/main', data => { if (data) { global = data; emit(); } }, fail));
    if (role === 'owner') shared.push(api.watchDoc('public/fieldRoute', data => { fieldRoute = data; emit(); }, () => {}));
    if (role === 'owner') shared.push(api.watchCol('fieldPing', docs => { pingFns.forEach(f => { try { f(docs); } catch { /* a listener's own problem */ } }); }, () => {}));
    // v0.37.0: the crew photos Field Report shows, made here from HR (only the Admin reads HR)
    if (role === 'owner' && primary) {
      const photos = () => syncCrewPhotos(api, live(), company.staff || []).catch(err => console.warn('Crew photos for Field Report:', err.message));
      setTimeout(photos, 20_000).unref?.(); setInterval(photos, 30 * 60e3).unref?.();   // unref: tests end without waiting
    }
    if (role === 'owner' || pages.includes('meetings')) shared.push(api.watchDoc('public/booking', data => { booking = data; emit(); }, () => {}));
    if (role === 'owner') {
      shared.push(api.watchCol('users', docs => { users = docs; emit(); }, fail));
      shared.push(api.watchCol('sessions', docs => { sessions = docs; emit(); }, () => {}));
      shared.push(api.watchCol('diagnostics', docs => { faults = docs; emit(); }, () => {}));
      // quiet until the rules with the recycle bin are published
      shared.push(api.watchCol('bin', docs => { bin = docs; emit(); }, () => {}));
      // quiet when the rules that allow requests have not been published yet
      shared.push(api.watchCol('requests', docs => { requests = docs; emit(); }, () => {}));
    }
    // company-wide records: what each person's ticked pages show (a Site user has only the messages until given more)
    {
      for (const section of [...companySections(role, pages), ...(gmView ? ['staff', 'letters', 'payroll'] : [])]) {
        // the rules let an Office or Site user read only their own division of a divided section, so the app asks for just that
        const only = role !== 'owner' && !(gmView && ['staff', 'letters', 'payroll'].includes(section)) && DIVIDED.includes(section) ? ['division', '==', divisions[0] || 'installation'] : undefined;
        shared.push(api.watchCol(`${COMPANY_PATH}/${section}`, docs => { company[section] = sectionFromDocs(section, docs); emit(); if (section === 'messages') receiptsTick(); }, section === 'messages' ? () => {} : fail, only));
      }
    }

    // v0.65.0: one-to-one messages are read only by the two people in them (not the Admin): the query says so
    shared.push(api.watchCol(`${COMPANY_PATH}/direct`, docs => { company.direct = sectionFromDocs('direct', docs); emit(); receiptsTick(); }, () => {}, ['members', 'array-contains', String(me.email).toLowerCase()]));
    // v1.37.0 (owner, 9 Nov): who has received and seen each conversation (Sent / Delivered / Seen under one's own messages)
    rcpt = { ch: [], dm: [], c: false, d: false };
    shared.push(api.watchDoc('directory/people', d => { people = d; emit(); }, () => {}));   // v1.38.0
    shared.push(api.watchCol(`${COMPANY_PATH}/chatSeen`, docs => { rcpt.ch = docs; rcpt.c = true; emit(); receiptsTick(); }, () => {}));
    shared.push(api.watchCol(`${COMPANY_PATH}/dmSeen`, docs => { rcpt.dm = docs; rcpt.d = true; emit(); receiptsTick(); }, () => {}, ['members', 'array-contains', String(me.email).toLowerCase()]));
    // v1.86.0 (owner, 23 Nov, F1): the Monday report summaries of the last 8 weeks (the Admin and the GM only)
    if (role === 'owner' || gmAdmin) shared.push(api.watchCol('weekly', docs => { weekly = docs.sort((x, y) => String(y.from).localeCompare(String(x.from))); emit(); }, () => {}, ['at', '>=', Date.now() - 56 * 864e5]));
    // v0.72.0: urgent notices from the GM: the Admin reads them all (the log), everyone else those sent to them
    shared.push(api.watchCol('urgent', docs => { urgent = docs; emit(); }, () => {}, role === 'owner' ? undefined : ['emails', 'array-contains', String(me.email).toLowerCase()]));
    // v1.109.0 (owner, 14 Dec): Settings › Notifications, the same on every computer
    shared.push(api.watchDoc(`notifPrefs/${String(me.email).toLowerCase()}`, d => { notifPrefs = d; emit(); }, () => {}));
    shared.push(api.watchDoc('notifPrefs/_lock', d => { notifLock = d; emit(); }, () => {}));
    // evaluations are read only by whoever wrote them (the Admin reads all): the query says so, or the database refuses it
    if (role !== 'owner' && ranks.length) {
      shared.push(api.watchCol(`${COMPANY_PATH}/evaluations`, docs => { company.evaluations = sectionFromDocs('evaluations', docs); emit(); }, () => {}, ['by', '==', me.email]));
    }
    // v0.50.1: HR marks the office staff's attendance from a names-and-positions list (never Employee data)
    if (role !== 'owner' && ranks.includes('hr_assistant')) {
      for (const section of ['officeStaff', 'officeAttendance']) shared.push(api.watchCol(`${COMPANY_PATH}/${section}`, docs => { company[section] = sectionFromDocs(section, docs); emit(); }, () => {}));
    }
    // v0.49.0: Spotlight notes: HR reads them all, everyone else their own (the Admin has them with the company sections)
    if (role !== 'owner') {
      shared.push(api.watchCol(`${COMPANY_PATH}/spotlight`, docs => { company.spotlight = sectionFromDocs('spotlight', docs); emit(); }, () => {}, ranks.includes('hr_assistant') ? undefined : ['by', '==', me.email]));
    }

    await new Promise(resolve => {
      if (!limited) {
        shared.push(api.watchCol('projects', docs => { setProjects(docs); resolve(); }, err => { fail(err); resolve(); }));
        return;
      }
      // a limited user may only read the projects linked to their email, one by one
      const got = new Map();
      let waiting = assigned.length;
      if (!waiting) { setProjects([]); resolve(); }
      for (const id of assigned) {
        let first = true;
        const settle = () => { if (first) { first = false; if (--waiting === 0) resolve(); } };
        shared.push(api.watchDoc(`projects/${id}`,
          // a Site user does not get a project that is on hold or completed
          data => { if (data && (role !== 'site' || isActive(data))) got.set(id, data); else got.delete(id); setProjects([...got.values()]); settle(); },
          // the database refuses a project that is not active for a Site user: it simply is not shown
          err => { if (/permission/i.test(`${err?.code} ${err?.message}`)) { got.delete(id); setProjects([...got.values()]); } else fail(err); settle(); }));
      }
    });
    return true;
  },

  get cloud() { return !!api; },
  /** The server's Field Report import status (system/fieldImport), or null locally or when it cannot be read. */
  /** A server function, with this person's sign-in (cloud only). */
  /** v0.33.0: one record written straight to the database (a crew form link made by someone who does not load the list). */
  cloudPut(path, data) { if (!api?.set) throw new Error('Not signed in to the cloud.'); return api.set(path, data); },
  /** v1.46.0 (QA B1): the server's weekly copy: its status (system/backup) and the file, for the Admin. */
  async discoveryStatus() { return api ? api.get('system/discovery').catch(() => null) : null; },   // v1.52.0
  async serverBackup() { return api ? api.get('system/backup').catch(() => null) : null; },
  async serverBackupFile() {
    if (!api?.idToken) throw new Error('Not signed in to the cloud.');
    const res = await fetch(SERVER_BACKUP_URL, { headers: { Authorization: `Bearer ${await api.idToken()}` } });
    if (!res.ok) throw new Error((await res.text()) || `The server answered ${res.status}.`);
    return res.text();
  },
  /** v1.111.0 (R4): the complete copy (every record), as the zipped file itself. */
  async serverFullFile(kind = 'full') {
    if (!api?.idToken) throw new Error('Not signed in to the cloud.');
    const res = await fetch(`${SERVER_BACKUP_URL}?${kind === 'field' ? 'field' : 'full'}=1`, { headers: { Authorization: `Bearer ${await api.idToken()}` } });
    if (!res.ok) throw new Error((await res.text()) || `The server answered ${res.status}.`);
    return res.blob();
  },
  /** v1.99.0: the address of an uploaded client form file (Admin only; storage.rules). */
  cloudFileUrl(path) { if (!api?.fileUrl) throw new Error('Not signed in to the cloud.'); return api.fileUrl(path); },
  callServer(name, data) { if (!api?.call) throw new Error('Not signed in to the cloud.'); return api.call(name, data); },
  async fieldServer() { if (!api) return null; try { return await api.get('system/fieldImport'); } catch { return null; } },
  get user() { return me; },
  get role() { return role; },
  /** The Admin is the Owner: the only one who deletes records and changes settings. Local mode has no sign-in. */
  get isAdmin() { return role === 'owner'; },
  /** The first owner. Co-owners are Admins too, but cannot add co-owners or hand the Admin role on. */
  get isPrimary() { return !api || primary; },
  /** A co-owner: sees everything, changes nothing. */
  /** From when this person sees a Discuss channel ('' = all of it): their access for General, their joining for a project. */
  seesFrom(channel, generalChannel) {
    if (role === 'owner') return '';
    return channel === generalChannel ? since : joined[channel] || '';
  },
  get readOnly() { return !!api && ((role === 'owner' && !primary && !gmAdmin) || execView); },
  get isGMAdmin() { return !!api && gmAdmin; },   // v1.51.0
  get executive() { return !!api && execView; },
  get coOwners() { return coOwners; },
  /** The Admin and the co-owners. */
  get owners() { return [ownerEmail, ...coOwners].filter(Boolean); },
  /** May this person open the page? */
  can(page) { return mayOpen(role, pages, page, ranks); },
  /** Costs, invoices and billing terms are loaded only for people with a page that shows them. */
  get seesMoney() { return seesMoney(role, pages); },
  /** Day rates, trade rates and crew pay: the Admin, and Office people with Costs or Payments ticked. */
  get seesPay() { return seesPay(role, pages) && !execView; },
  /** Everyone the Owner has given access to (the Owner's own entry is left out). */
  get users() { return users.filter(u => u.email !== me?.email && !coOwners.includes(u.email) && u.role !== 'owner'); },
  get profile() { return profile; },
  /** Changes sent and not yet confirmed by the database. While offline they wait here and go when signal returns. */
  get pending() { return pending; },
  onNet(fn) { netSubscribers.add(fn); return () => netSubscribers.delete(fn); },
  /** Call fn({ label, undo }) when a person deletes or clears something; undo() puts it back. */
  onUndoable(fn) { undoSubscribers.add(fn); return () => undoSubscribers.delete(fn); },
  /** Mark that the code now running answers something a person did (a click, a typed change, a submitted form). */
  /** `del` = { page } when the handler deletes: what it takes away goes to the recycle bin. */
  userEdit(on, del = null) { userEditing = !!on; deleting = on ? del : null; },
  /** v0.26.0: the recycle bin, for the Admin. */
  get bin() { return bin; },
  /**
   * Put an entry back where it came from, with the records deleted with it. A project comes back as it was:
   * its records never left. Resolves { ok, message }.
   */
  async restoreBin(id) {
    const e = bin.find(x => x.id === id);
    if (!e || viewOnly()) return { ok: false, message: 'That item is no longer in the bin.' };
    deleting = null;
    if (e.kind === 'project') {
      const p = meta.projects.find(x => x.id === e.projectId);
      if (!p) { dropBin(id); return { ok: false, message: 'That project is gone.' }; }
      delete p.binned;
      if (api) send(api.set(`projects/${p.id}`, clean(p))); else write(K.meta, meta);
    } else if (e.scope === 'company') this.updateCompany(co => restoreEntry(co, e));
    else if (e.scope === 'global') this.updateGlobal(g => restoreEntry(g, e));
    else {
      if (!live().some(p => p.id === e.projectId)) return { ok: false, message: `Restore the project "${e.projectName}" first.` };
      await this.updateOther(e.projectId, ws => restoreEntry(ws, e));
    }
    dropBin(id);
    emit();
    return { ok: true, message: `Restored: ${e.what.replace(/^Deleted /, '')}${e.projectName && e.kind !== 'project' ? ` (${e.projectName})` : ''}.` };
  },
  /** Admin only: erase an entry for good. A project in the bin is deleted with all its records. */
  eraseBin(id) {
    const e = bin.find(x => x.id === id);
    if (!e || viewOnly()) return;
    if (e.kind === 'project') this.eraseProject(e.projectId);
    dropBin(id);
    emit();
  },
  /** What has been in the bin longer than its days is erased. Returns how many. */
  purgeBin(now = new Date().toISOString()) {
    if (role !== 'owner' && api) return 0;
    const old = bin.filter(e => !keptForGood(e) && binExpired(e, binDays(global), now));   // v1.109.2 (CH-B1)
    for (const e of old) this.eraseBin(e.id);
    return old.length;
  },
  /** Problems reported by devices (the Owner only), newest first. */
  get faults() { return [...faults].sort((a, b) => String(b.at).localeCompare(String(a.at))); },
  clearFaults() { if (viewOnly()) return; send(api.batch(faults.map(f => ({ path: `diagnostics/${f.id}`, data: null })))); },
  /** The divisions this person works in, as ticked by the Admin. Empty means both. */
  get divisions() { return divisions; },
  /** The ranks this person holds. The Admin holds General Manager and Project Engineer. */
  get ranks() { return ranks; },
  /** Admin only: addresses that signed in without having been given access, waiting for a yes or no. */
  get requests() { return requests.filter(r => r.email && !users.some(u => u.email === r.email)); },
  /** Someone who signed in but has no access yet: leave a request for the Admin. */
  requestAccess() {
    return api.set(`requests/${me.email}`, { email: me.email, name: me.name && me.name !== me.email ? me.name : '', at: new Date().toISOString() });
  },
  /** Admin only: approve a request as 'site' or 'office', or decline it with no role. */
  answerRequest(email, as, division) {
    if (viewOnly()) return;
    const r = requests.find(x => x.email === email);
    if (as) this.setUser(email, { role: as, name: r?.name || '', projects: [], divisions: [division] });
    send(api.remove(`requests/${email}`));
  },
  /** "Name, Title" for documents this person approves; the email only if no name is known at all. */
  get signature() {
    const name = profile.name || (me && me.name !== me.email ? me.name : '');
    return [name, profile.title].filter(Boolean).join(', ') || me?.email || 'Office';
  },
  get loading() { return loading; },
  /** Local data is there at once; signed in, the records are taken as all arrived 15 seconds after sign-in. */
  get settled() { return !api || Date.now() - connectedAt > 15000; },
  /** Local mode has no sign-in, so there is nobody to restrict. */
  get canApprove() { return !api || approver; },

  get global() { return global; },
  /** Company-wide records. Change them only through updateCompany. */
  get company() { return company; },
  /** Mutate the company-wide records: store.updateCompany(co => co.shipments.push(s)) */
  updateCompany(fn) {
    if (viewOnly()) return;
    const before = structuredClone(company);
    fn(company);
    toBin(before, company, COMPANY_SECTIONS, { scope: 'company' });
    if (!api) {
      write(K.company, company);
    } else {
      // v1.14.2: never messages or chats: their records may only change text (rules), so stamping one written on a phone
      // made the whole save fail (Directory edits were refused once Field Report sent its first message)
      stamp(company, COMPANY_SECTIONS.filter(s => !PUBLIC_SECTIONS.includes(s) && s !== 'messages' && s !== 'direct'));
      const diff = diffWorkspace(before, company, COMPANY_SECTIONS);
      // v1.48.0 (owner R2): the GM reads Employee data, Salary and the owners' records but changes only letters there
      if (gmView && diff.some(o => OWNER_SECTIONS.includes(o.section) && o.section !== 'letters')) {
        company = before; emit();
        if (typeof dispatchEvent === 'function') dispatchEvent(new CustomEvent('hub-toast', { detail: '✗ Only the Admin changes Employee data and salaries. You can read them and make letters.' }));
        return;
      }
      const ops = diff.map(o => ({ path: `${COMPANY_PATH}/${o.section}/${o.id}`, data: o.data }));
      if (ops.length) send(api.batch(ops));
    }
    offerUndo(before, company, COMPANY_SECTIONS.filter(s => s !== 'messages' && s !== 'direct'), apply => this.updateCompany(apply));
    emit();
  },
  /** Phase E1: Field Report's data route, 'script' (the default) or 'read' (the phones read live from the database). */
  get fieldRoute() { return fieldRoute?.route || 'script'; },
  /** v0.89.0: the day the route was last switched (yyyy-mm-dd), '' if never; Compare counts from it. */
  get fieldRouteSince() { return String(fieldRoute?.at || '').slice(0, 10); },
  get fieldRouteAt() { return String(fieldRoute?.at || ''); },   // v1.14.1: the time, for Compare
  /** v0.44.0: one collection, read once (Compare). */
  async listCol(path) { return api ? api.list(path) : []; },
  async getDoc(path) { return api ? api.get(path) : null; },   // v0.54.0: one record read once (a Field Report report's whole text)
  async setDoc(path, data) { if (api) await api.set(path, data); },   // v0.55.0: an office version of a Field Report report
  /** v0.37.0: called with the fieldPing records whenever Field Report signals a change. Returns the way to stop. */
  onFieldPing(fn) { pingFns.add(fn); return () => pingFns.delete(fn); },
  /** v1.14.0 (owner): the Field Report features switched off, read by every phone (public/fieldFeatures). */
  setFieldFeatures(off) {
    if (viewOnly()) return;
    const rec = { off: [...new Set(off || [])].sort(), at: new Date().toISOString() };
    if (api) send(api.set('public/fieldFeatures', rec)); else write('sf:fieldFeatures', rec);
  },
  /** Admin only: one switch; moving it back is the rollback. */
  setFieldRoute(route) {
    if (viewOnly() || !ROUTES.includes(route)) return;
    fieldRoute = { route, at: new Date().toISOString() };
    if (api) send(api.set('public/fieldRoute', fieldRoute)); else write('sf:fieldRoute', fieldRoute);
    emit();
  },
  /** Settings of the public booking page. Null until the Admin changes something: the page then uses its defaults. */
  get booking() { return booking; },
  get urgent() { return urgent; },
  get notifPrefs() { return notifPrefs || { off: [], q: null }; },   // v1.109.0
  get notifLocked() { return (notifLock && Array.isArray(notifLock.locked) && notifLock.locked) || []; },
  get weekly() { return weekly; },   // v1.86.0 (F1)
  /** v1.37.0: Discuss receipts of everyone (channels) and of this person's one-to-one chats. */
  get receipts() { return [...rcpt.ch, ...rcpt.dm]; },
  /** v1.38.0: the Discuss people list { people: [{ e, n, t, p }], projects: [{ id, name, code }] }, or null. */
  get people() { return people; },
  /** v1.37.0: the conversation `chat` (chatKey) is on screen: Seen up to its newest message. */
  markChatSeen(chat) { receiptsTick('seen', chat); },
  /** v0.72.0: send an urgent notice (engine/urgent.js urgentRecord). */
  async sendUrgent(rec) {
    if (!api) { urgent = [...urgent, rec]; emit(); return; }
    await api.set(`urgent/${rec.id}`, rec);
  },
  /** v1.109.0: this person's notification choices (Settings › Notifications). Locked types never go off. */
  async saveNotifPrefs(off, q) {
    const doc = cleanPrefs(me?.email || 'local', off, q, this.notifLocked);
    notifPrefs = doc; emit();
    if (api) await api.set(`notifPrefs/${doc.email}`, doc);
  },
  /** v1.109.0: the Admin/GM keeps keep-on types on for everyone. */
  async saveNotifLock(locked) {
    const keep = CH_TYPES.filter(t => t[4]).map(t => t[0]);
    notifLock = { locked: [...new Set(locked)].filter(k => keep.includes(k)), by: String(me?.email || '').toLowerCase(), at: new Date().toISOString() }; emit();
    if (api) await api.set('notifPrefs/_lock', notifLock);
  },
  /** v0.72.0: this person's answer to a notice: { kind: 'read' | 'reply', text, at, name }. */
  async answerUrgent(id, ans) {
    const e = String(me?.email || '').toLowerCase();
    if (!api) { urgent = urgent.map(n => (n.id === id ? { ...n, answers: { ...(n.answers || {}), [e]: ans } } : n)); emit(); return; }
    await api.merge(`urgent/${id}`, { answers: { [e]: ans } });
  },
  /** Admin only: change the booking page. `full` is the complete settings object. */
  setBooking(patch) {
    if (viewOnly()) return;
    booking = { ...(booking || {}), ...patch };
    if (api) send(api.set('public/booking', clean(booking))); else write('sf:booking', booking);
    emit();
  },
  /** A file too large for one record (a PDF sent for signature), stored as numbered parts of text. */
  async putFile(name, parts) {
    if (viewOnly()) return;
    for (const [i, data] of parts.entries()) {
      if (api) await api.set(`${COMPANY_PATH}/signfiles/${name}_${i}`, { id: `${name}_${i}`, data });
      else ls().setItem(`sf:signfile:${name}_${i}`, data);
    }
  },
  async getFile(name, count) {
    let text = '';
    for (let i = 0; i < count; i++) text += api ? (await api.get(`${COMPANY_PATH}/signfiles/${name}_${i}`))?.data || '' : ls().getItem(`sf:signfile:${name}_${i}`) || '';
    return text;
  },
  async dropFile(name, count) {
    if (viewOnly()) return;
    for (let i = 0; i < count; i++) { if (api) await api.remove(`${COMPANY_PATH}/signfiles/${name}_${i}`); else ls().removeItem(`sf:signfile:${name}_${i}`); }
  },
  /** Demo only: another tab of this browser (the signing page) changed the company records. */
  reloadCompany() { if (!api) { company = { ...emptyCompany(), ...read(K.company) }; booking = read('sf:booking'); emit(); } },
  /** The projects, without those in the recycle bin. */
  get projects() { return live(); },
  get project() { return live().find(p => p.id === meta.activeId) || live()[0]; },
  /** The active project's workspace. The only mutable handle on operational data. */
  get ws() { return load(this.project.id); },
  /** Read-only copy of another project's workspace (local mode; in the cloud only the open project is loaded). */
  peek(id) { return structuredClone(load(id)); },

  switchTo(id) {
    if (!live().some(p => p.id === id)) return;
    meta.activeId = id;
    if (api) { ls().setItem(K.active, id); openWorkspace(id); } else write(K.meta, meta);
    emit();
  },

  /** Mutate the active workspace: store.update(ws => ws.tasks.push(task)) */
  update(fn) {
    if (viewOnly()) return;
    const id = this.project.id;
    const ws = load(id);
    const before = structuredClone(ws);
    fn(ws);
    toBin(before, ws, Object.keys(emptyWorkspace()), { scope: 'project', projectId: id, projectName: this.project.name });
    if (!api) {
      write(K.ws(id), ws);
    } else {
      stamp(ws);
      const ops = diffWorkspace(before, ws).map(o => ({ path: `projects/${id}/${o.section}/${o.id}`, data: o.data }));
      if (ops.length) send(api.batch(ops));
    }
    offerUndo(before, ws, Object.keys(emptyWorkspace()), apply => this.updateOther(id, apply));
    emit();
  },
  /**
   * Change the workspace of any project, open or not, and get that workspace back.
   * In the cloud a project that is not open is read once for this, so use it sparingly.
   */
  /** v0.77.0: one record outside the workspace (a site instruction's link and answer); this browser's copy in local mode. */
  async readDoc(path) {
    if (!api) { try { return JSON.parse(ls().getItem(`sf:doc:${path}`)); } catch { return null; } }
    return api.get(path);
  },
  async writeDoc(path, data) {
    if (!api) { write(`sf:doc:${path}`, data); return; }
    await api.set(path, data);
  },
  /** The tasks of any project this person can open, without opening it (the Schedule's Import). */
  async readTasks(id) {
    if (id === this.project?.id) return structuredClone(this.ws.tasks);
    if (!api) return load(id).tasks || [];
    return sectionFromDocs('tasks', await api.list(`projects/${id}/tasks`));
  },
  /** v0.25.0: a copy of any project's workspace, to look at only (the currency list before converting). */
  async readOther(id) {
    if (id === this.project?.id) return structuredClone(this.ws);
    if (!api) return load(id);
    const ws = emptyWorkspace();
    for (const section of readable()) ws[section] = sectionFromDocs(section, await api.list(`projects/${id}/${section}`));
    return ws;
  },
  async updateOther(id, fn) {
    if (viewOnly()) return;
    if (id === this.project?.id) { this.update(fn); return load(id); }
    if (!api) {
      const ws = load(id);
      fn(ws);
      write(K.ws(id), ws);
      emit();
      return ws;
    }
    const ws = emptyWorkspace();
    for (const section of readable()) ws[section] = sectionFromDocs(section, await api.list(`projects/${id}/${section}`));
    const before = structuredClone(ws);
    fn(ws);
    stamp(ws);
    const ops = diffWorkspace(before, ws).map(o => ({ path: `projects/${id}/${o.section}/${o.id}`, data: o.data }));
    if (ops.length) await api.batch(ops);
    return ws;
  },
  updateProject(fn) {
    if (viewOnly()) return;
    const p = this.project;
    fn(p);
    if (api) send(api.set(`projects/${p.id}`, clean(p))); else write(K.meta, meta);
    emit();
  },
  /** Change settings of a project that is not the open one (for example to release something it holds). */
  patchProject(id, patch) {
    if (viewOnly()) return;
    const p = meta.projects.find(x => x.id === id);
    if (!p) return;
    Object.assign(p, patch);
    if (api) send(api.set(`projects/${p.id}`, clean(p))); else write(K.meta, meta);
    emit();
  },
  updateGlobal(fn) {
    if (viewOnly()) return;
    const before = deleting ? structuredClone(global) : null;
    fn(global);
    if (before) toBin(before, global, Object.keys(before).filter(k => k !== 'fx' && before[k] && typeof before[k] === 'object'), { scope: 'global' });
    if (api) send(api.set('global/main', clean(global))); else write(K.global, global);
    emit();
  },

  /** `extra` holds anything else the New project wizard settled: client, contract value, billing, markups, start. */
  addProject({ name, type, regionId, currency, ...extra }) {
    if (viewOnly()) return;
    const project = {
      id: uid('p'), name, type, regionId, currency, created: Date.now(),
      workDays: [...DEFAULT_WEEK], markups: { ...DEFAULT_MARKUPS }, budget: 0, contractValue: 0, ...extra,
    };
    meta.projects.push(project);
    meta.activeId = project.id;
    if (api) {
      ls().setItem(K.active, project.id);
      send(api.set(`projects/${project.id}`, project));
      openWorkspace(project.id);
    } else {
      write(K.meta, meta);
      write(K.ws(project.id), load(project.id));
    }
    emit();
    return project;
  },

  /**
   * v0.26.0: a deleted project goes to the recycle bin: it is hidden, its records stay, and it can be restored
   * until the bin erases it. The last remaining project cannot be deleted.
   */
  removeProject(id) {
    if (viewOnly()) return;
    const p = live().find(x => x.id === id);
    if (live().length < 2 || !p) return false;
    const who = { by: me?.email || '', byName: profile?.name || me?.name || 'Admin' };
    p.binned = { at: new Date().toISOString(), by: who.by };
    if (meta.activeId === id) meta.activeId = live()[0].id;
    addBin(projectEntry(p, who, p.binned.at));
    if (api) {
      send(api.set(`projects/${id}`, clean(p)));
      if (openId === id) openWorkspace(meta.activeId);
    } else write(K.meta, meta);
    emit();
    return true;
  },

  /** Deletes a project and its workspace for good (the recycle bin, after its days or when the Admin empties it). */
  eraseProject(id) {
    if (viewOnly()) return;
    if (!meta.projects.some(p => p.id === id)) return false;
    meta.projects = meta.projects.filter(p => p.id !== id);
    if (meta.activeId === id) meta.activeId = meta.projects[0].id;
    if (api) {
      // a project document has no automatic cascade, so its records are deleted section by section
      send((async () => {
        for (const section of SECTIONS) {
          const docs = sectionFromDocs(section, await api.list(`projects/${id}/${section}`));
          const ops = diffWorkspace({ [section]: docs }, {}).map(o => ({ path: `projects/${id}/${o.section}/${o.id}`, data: null }));
          if (ops.length) await api.batch(ops);
        }
        await api.remove(`projects/${id}`);
      })());
      if (openId === id) openWorkspace(meta.activeId);
    } else {
      cache.delete(id);
      ls().removeItem(K.ws(id));
      write(K.meta, meta);
    }
    emit();
    return true;
  },

  /** Progress shown next to each project in the sidebar; kept on the project so other projects need not be loaded. */
  saveSummary(summary) {
    if (viewOnly(true)) return;
    const p = this.project;
    // someone who does not load the money records would work out a poorer figure than the one already saved
    if (!api || !seesPay(role, pages) || execView || !p || loading) return;
    const alerts = (summary.alerts || []).join('\n');
    const cash = m => (m ? `${m.invoiced}|${m.received}|${m.spent}|${m.owed}|${m.currency}|${m.month || ''}|${m.monthIn || 0}|${m.monthOut || 0}` : '');   // month figures: v1.48.0
    if (p.summary?.progress === summary.progress && p.summary?.slip === summary.slip && p.summary?.basis === summary.basis && cash(p.summary?.money) === cash(summary.money) && (p.summary?.alerts || []).join('\n') === alerts
      && (p.summary?.waiting || 0) === (summary.waiting || 0) && (p.summary?.lastReport || '') === (summary.lastReport || '') && (p.summary?.crew || 0) === (summary.crew || 0) && (p.summary?.crewDate || '') === (summary.crewDate || '')) return;
    // Two people whose computers are on different dates work out different figures and would
    // keep overwriting each other, so the same figures are not written again straight away.
    const key = `${summary.progress}|${summary.basis}|${summary.slip}|${cash(summary.money)}|${alerts}|${summary.waiting || 0}|${summary.lastReport || ''}|${summary.crew || 0}|${summary.crewDate || ''}`;
    const last = sentSummary.get(p.id);
    if (last?.key === key && Date.now() - last.at < SUMMARY_REPEAT_MS) return;
    sentSummary.set(p.id, { key, at: Date.now() });
    p.summary = summary;
    send(api.set(`projects/${p.id}`, clean(p)));
  },

  /** Owner only: give a Google account access. role is 'office' or 'site'; Site users see only `projects`. */
  setUser(email, patch) {
    if (viewOnly()) return;
    email = email.trim().toLowerCase();
    const known = users.find(u => u.email === email);
    const current = known || { email, role: 'site', projects: [] };
    // v1.48.0 (owner R1): a new Office person starts without the money pages
    if (!known && patch.role === 'office' && !patch.pages) Object.assign(patch, { pages: newOfficePages(patch.ranks || []), pagesV: 2 });
    send(api.set(`users/${email}`, { ...current, ...patch, ...joinDates(known, patch, new Date().toISOString()) }));
  },
  /** Owner only: their own name and title. Everyone else's are set by the Owner through setUser. */
  setProfile(patch) {
    if (viewOnly()) return;
    profile = { ...profile, ...patch };
    const own = users.find(u => u.email === me.email) || { email: me.email, role: 'owner' };
    send(api.set(`users/${me.email}`, { ...own, ...profile }));
    emit();
  },
  removeUser(email) { if (viewOnly()) return; send(api.remove(`users/${email}`)); },
  /**
   * Admin only: hand the Admin role to another Google account (for example when moving to a company
   * address). The old address stays on as an Office user. Resolves once the server has accepted both steps.
   */
  async transferAdmin(email) {
    email = String(email || '').trim().toLowerCase();
    if (role !== 'owner' || !primary) throw new Error('Only the first Admin can do this.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a full email address.');
    if (email === me.email) throw new Error('That is already the Admin.');
    const setup = await api.get('config/setup');
    // the present Admin keeps access, as an Office user who may approve reports
    await api.set(`users/${me.email}`, { email: me.email, role: 'office', approver: true, projects: [], divisions: ['installation'], name: profile.name, title: profile.title });
    const next = users.find(u => u.email === email);
    await api.set(`users/${email}`, { email, role: 'owner', projects: [], name: next?.name || '', title: next?.title || '' });
    await api.set('config/setup', { ...setup, owner: email, coOwners: (setup?.coOwners || []).filter(x => x !== email), previousOwner: me.email, transferred: new Date().toISOString() });
  },
  /** First Admin only: another person who is an Admin too (sees both departments, may do everything the Admin may). */
  async addCoOwner(email) {
    email = String(email || '').trim().toLowerCase();
    if (role !== 'owner' || !primary) throw new Error('Only the first Admin can do this.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a full email address.');
    if (email === me.email) throw new Error('That is you.');
    const setup = await api.get('config/setup');
    const next = [...new Set([...(setup?.coOwners || []), email])];
    await api.set('config/setup', { ...setup, coOwners: next });
    coOwners = next;
    emit();
  },
  async removeCoOwner(email) {
    if (role !== 'owner' || !primary) throw new Error('Only the first Admin can do this.');
    const setup = await api.get('config/setup');
    const next = (setup?.coOwners || []).filter(x => x !== email);
    await api.set('config/setup', { ...setup, coOwners: next });
    coOwners = next;
    emit();
  },
  /** Let go of this device's session (so the person can sign in elsewhere), then sign out. */
  async signOut() {
    prefs.detach();
    if (here) { const h = here; here = null; await h.signOut(Date.now()); }   // v0.98.0: the end of this session in the history
    if (session) {
      const rec = { ...session, released: true, lastSeen: Date.now() };
      stopSession();
      try { await api.set(sessionPath(me.email), rec); } catch { /* offline: the session stays held until this device signs in and out again online, or the Admin resets it */ }
    }
    return api.signOut();
  },
  /** The device that holds this person's session, when this one was refused. */
  get lockedBy() { return lockedBy; },
  /** Every person's session record: the Owner only. */
  get sessions() { return sessions; },
  get signlogs() { return signlogs; },   // v0.98.0
  get activity() { return acts; },   // v0.99.0
  get outgoing() { return outs; },   // v1.1.0 (G4)
  get datafeed() { return feed; },   // v1.2.0 (G5)
  get siteSpots() { return siteSpots; },   // v1.53.0
  /** v1.1.0 (G4): one record of the outgoing register (engine/outgoing.js), shown at once and saved. */
  putOutgoing(rec) {
    outs = [...outs.filter(x => x.id !== rec.id), rec]; emit();
    if (api) api.set(`outgoing/${rec.id}`, rec).catch(e => console.warn('outgoing', e));
  },
  /** v0.99.0 (G1): one line of the activity record, in this person's name, with the open project. */
  logActivity(e) {
    if (!api || !me?.email) return;
    const now = Date.now(), p = live().find(x => x.id === meta.activeId) || null;
    if (isRepeat(lastAct, { ...e, doc: String(e.doc || '').slice(0, 120), channel: String(e.channel || '').slice(0, 40) }, now)) return;
    const rec = actEntry(e, { app: 'CH', email: me.email, name: profile?.name || me.name || '', position: profile?.title || (role === 'owner' ? 'Admin' : ''), project: p?.id || '', projectName: p?.name || '' }, now);
    lastAct = rec;
    api.set(`activity/${rec.id}`, rec).catch(() => {});
  },
  /** v0.98.0: older sign-ins (before the last 31 days), read once when asked. */
  async signlogsSince(ms) { return api && api.query ? api.query('signlog', ['start', '>=', ms]) : signlogs; },
  keepDays: KEEP_DAYS,
  /** Call fn('taken' | 'reset') when this device loses its session to another device or to the Admin. */
  onSessionEnded(fn) { endedSubscribers.push(fn); },
  /** Owner only: end someone's session so they can sign in on another device. */
  resetSession(email) { if (viewOnly()) return; send(api.remove(sessionPath(email))); },

  subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
  /** Re-render without a data change, for example when a background request finishes. */
  notify: emit,
  onError(fn) { errorSubscribers.add(fn); return () => errorSubscribers.delete(fn); },

  /** The first Admin only, once (0.18.0): day rates kept on team records move to crewRates, which Site cannot read. Returns how many moved. */
  async movePay() {
    if (role !== 'owner' || !primary && api) return 0;
    let moved = 0;
    for (const p of meta.projects) {
      // only the team list is read first: once everything has moved, nothing more is loaded
      const [team, ledger] = api && p.id !== openId
        ? await Promise.all([api.list(`projects/${p.id}/team`), api.list(`projects/${p.id}/ledger`)])
        : [load(p.id).team || [], load(p.id).ledger || []];
      if (team.some(m => 'dayRate' in m) || ledger.some(e => e.payId)) await this.updateOther(p.id, ws => { moved += movePayOut(ws); });
    }
    return moved;
  },
  /** The first Admin only: every record of a divided section that does not say its division yet is given it (once). */
  async stampDivisions() {
    if (!api || role !== 'owner' || !primary) return 0;
    const ops = stampPlan(company).map(o => ({ path: `${COMPANY_PATH}/${o.section}/${o.id}`, data: clean(o.data) }));
    if (ops.length) await api.batch(ops);
    return ops.length;
  },
  async exportAll() {
    const workspaces = {};
    for (const p of meta.projects) {
      if (!api || p.id === openId) { workspaces[p.id] = load(p.id); continue; }
      const ws = emptyWorkspace();
      for (const section of SECTIONS) ws[section] = sectionFromDocs(section, await api.list(`projects/${p.id}/${section}`));
      workspaces[p.id] = ws;
    }
    // the Admin's backup also holds who has access, so a lost database can be rebuilt with its people
    let access;
    if (api && role === 'owner' && (primary || gmAdmin)) {
      const setup = await api.get('config/setup').catch(() => null);
      access = { users: structuredClone(users), coOwners: setup?.coOwners || [] };
    }
    return { app: 'siteflow', version: VERSION, exportedAt: new Date().toISOString(), meta, global, company, workspaces, ...(access ? { access } : {}) };
  },

  /** Local: replaces everything in this browser. Cloud: adds or replaces the projects in the file, and the shared prices. */
  async importAll(data) {
    if (viewOnly()) return;
    if (data?.app !== 'siteflow' || !data.meta?.projects?.length || !data.global || !data.workspaces) {
      throw new Error('Not an Amistad Prefab Central Hub backup file');
    }
    if (!api) { install(data); emit(); return; }
    const ops = [{ path: 'global/main', data: clean(data.global) }];
    const co = { ...emptyCompany(), ...clean(data.company || {}) };
    // HR records in a backup can only be restored by the Owner; anyone else's import leaves them out
    if (role !== 'owner') for (const section of OWNER_SECTIONS) co[section] = [];
    stamp(co, COMPANY_SECTIONS);
    for (const o of diffWorkspace(emptyCompany(), co, COMPANY_SECTIONS)) ops.push({ path: `${COMPANY_PATH}/${o.section}/${o.id}`, data: o.data });
    data.meta.projects.forEach((p, i) => {
      ops.push({ path: `projects/${p.id}`, data: clean({ created: Date.now() + i, ...p }) });
      const ws = { ...emptyWorkspace(), ...clean(data.workspaces[p.id] || {}) };
      stamp(ws);
      for (const o of diffWorkspace(emptyWorkspace(), ws)) ops.push({ path: `projects/${p.id}/${o.section}/${o.id}`, data: o.data });
    });
    // the people with access come back too, but only through the first Admin, and never anyone's Admin role
    if (role === 'owner' && primary && data.access) {
      for (const u of data.access.users || []) if (u?.email && u.role !== 'owner') ops.push({ path: `users/${String(u.email).toLowerCase()}`, data: clean(u) });
    }
    await api.batch(ops);
    if (role === 'owner' && primary && data.access?.coOwners?.length) {
      const setup = await api.get('config/setup');
      if (setup?.owner === me.email) await api.set('config/setup', { ...setup, coOwners: [...new Set([...(setup.coOwners || []), ...data.access.coOwners])] });
    }
  },
  reset(today = todayISO()) { if (!api) { install(seed(today)); emit(); } },
};

// local mode: another tab saved something, so drop the caches and re-render
if (typeof addEventListener === 'function') {
  addEventListener('storage', e => {
    if (api || !e.key?.startsWith('sf:')) return;
    meta = read(K.meta) || meta;
    global = read(K.global) || global;
    company = { ...emptyCompany(), ...read(K.company) };
    cache.clear();
    emit();
  });
}
