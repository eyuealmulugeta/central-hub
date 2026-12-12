// Manpower Directory (Phase B1, v0.45.0). The Admin sees everybody who works for the company in two tables, Staff
// (Tiers 1, 2, 3 and 5) and Crew (Tier 4), and sets each person's position and project right in the row; each
// change is confirmed first. A person is added here, and each one is an employee-data record (People > HR).
// Everybody else keeps the staff directory of before: the open project's team by name and position, nothing private.

import { store } from '../core/store.js';
import { html, options, chip } from './dom.js';
import { uid, money } from '../core/util.js';
import { stamp } from '../core/division.js';
import { positionGroups, ROLES, ROLE_GROUPS, normRole, setExtraPositions, linkTrades, departmentOf } from '../engine/positions.js';
import { chooseGroups, chosenValue } from './choose.js';
import { assign, unassign, activeProjects, accountOf } from '../engine/people.js';
import { mayAllProjects } from '../engine/onesource.js';   // v1.31.0
const ALL = '@all';
const adminMails = () => (store.users || []).filter(u => u.role === 'owner').map(u => u.email);
import { ratingOf } from '../engine/hr.js';
import { tierOfTitle, tierOfPerson, positionsOf, tableOf, payOf, projectOfRow, directoryRows, moveTo, addedStamp, addedName, rankPatchFor, TIER_WORDS } from '../engine/manpower.js';
import { syncPages, sendRules } from './rules.js';   // v1.89.0
import { focusOn, relink } from './hr.js';
import { sendListsFor } from './reports.js';
import { tell } from '../core/image.js';
import { makeLink, linkUrl } from '../engine/crewform.js';
import { PAY_OPTIONS } from '../engine/currencies.js';
import { withPayChange } from '../engine/paysteps.js';
import { directoryPay } from '../engine/crewpay.js';
import { unlinked } from '../engine/people.js';
import * as fieldusers from './fieldusers.js';
import * as crewforms from './crewforms.js';
import { actions as hrActions } from './hr.js';
// v1.50.0 (owner, 10 Nov, Option A): the Directory is the one People control page: CH and FR ticks, access status,
// Import and data conflicts come from People & Access (ui/peopleaccess.js), for the Admin and the GM only
import { actions as paActions, changes as paChanges, submits as paSubmits, mayManage, accessData, accessTicks, accessStatus, accessActs, accessMatch, accessButtons, accessNotes, rowHook } from './peopleaccess.js';
import { isGMRanks } from '../core/access.js';
import { divOf, currentDivision } from '../core/division.js';
let more = false;   // v1.50.0: Rating, pay and Added by are behind "More columns"

let search = '';
let table = 'staff';      // staff | crew | all | lists | new (v0.46.0: New crew for approval; v0.57.0: All people, Positions & trades)
const filt = { search: '', position: '', tier: '', project: '', status: 'active', app: '', group: '', trade: '' };   // group, trade: v1.107.0   // app: v1.50.0
/** v0.60.0: Employee data's "Change in Manpower Directory" opens the person's row (All people, searched by name). */
export function showInDirectory(name) { table = 'all'; Object.assign(filt, { search: name || '', position: '', tier: '', project: '', status: '', app: '', group: '', trade: '' }); }

/** The active members of a project's team, as the directory shows them. Pure. */
export const directoryOf = (team, projectName) => team.filter(m => m.active !== false && String(m.name || '').trim())
  .map(m => ({ name: m.name.trim(), position: m.role || '', project: projectName }))
  .sort((a, b) => a.name.localeCompare(b.name));

const full = () => store.role === 'owner';

// v0.74.0: crew corrected in Field Report by the project's SE, PE or GM (v0.75.0: not in Central Hub)
/** Who changed a crew member last, and when, for the lists. */
// v0.78.0 (owner): the person's name, not their email
export const editedLine = m => (m.editedBy && m.editedAt ? `Changed by ${addedName(m.editedBy, store.company?.staff, store.users)} · ${String(m.editedAt).slice(0, 10)}` : '');

export function render(c) {
  return full() || isGMRanks(store.role, store.ranks) ? manpower(c) : teamList(c);   // v1.50.0: and the GM (reads it, changes access only)
}

function teamList(c) {
  // v0.74.0: with who changed it last (in Field Report)
  const all = c.ws.team.filter(m => m.active !== false && String(m.name || '').trim())
    .map(m => ({ ...directoryOf([m], c.project.name)[0], id: m.id, contact: m.contact || '', editedBy: m.editedBy || '', editedAt: m.editedAt || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const q = search.trim().toLowerCase();
  const shown = all.filter(r => !q || `${r.name} ${r.position}`.toLowerCase().includes(q));
  return html`<section class="card">
    <div class="toolbar"><h2>Staff directory</h2>
      <input class="search" type="search" data-chg="search" data-fk="dir-search" value="${search}" placeholder="Search a name or position" aria-label="Search the staff">
      <span class="grow"></span><span class="muted">${shown.length} of ${all.length}</span></div>
    <p class="muted">The people working on ${c.project.name}. Choose another project at the top to see its team.</p>
    ${shown.length ? html`<table class="table">
      <thead><tr><th>Name</th><th>Job position</th><th>Project</th></tr></thead>
      <tbody>${shown.map(r => html`<tr><td><b>${r.name}</b>${editedLine(r) ? html`<br><span class="muted small">${editedLine(r)}</span>` : ''}</td><td>${r.position}</td><td>${r.project}</td></tr>`)}</tbody>
    </table>` : html`<p class="empty">${all.length ? 'Nobody matches.' : 'Nobody is on this project yet.'}</p>`}
  </section>`;
}

const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
const photo = p => (p.photo ? html`<img class="avatar" src="${p.photo}" alt="">` : html`<span class="avatar">${initials(p.name)}</span>`);
const PER = { month: '/ month', day: '/ day', hour: '/ hour' };

/** v0.59.0 (owner): rate, currency (ETB or USD) and wage type, kept here only; every money page reads them. */
const WAGE_TYPES = [['day', 'Daily'], ['month', 'Monthly']];
function payCells(p, c) {
  const a = p.agreement || {}, d = directoryPay(p);
  const per = a.payPer === 'hour' ? 'hour' : d ? d.per : tableOf(p) === 'crew' ? 'day' : 'month';
  return html`<input class="price" type="number" min="0" step="any" data-chg="mpPay" data-id="${p.id}" data-f="pay" data-fk="mp-pay-${p.id}" value="${+a.pay > 0 ? a.pay : ''}" placeholder="Rate" aria-label="Rate of ${p.name}">
    <select data-chg="mpPay" data-id="${p.id}" data-f="currency" aria-label="Currency of ${p.name}">${options(PAY_OPTIONS, a.currency || c.global.fx.base)}</select>
    <select data-chg="mpPay" data-id="${p.id}" data-f="payPer" aria-label="Wage type of ${p.name}">${options(per === 'hour' ? [...WAGE_TYPES, ['hour', 'Hourly']] : WAGE_TYPES, per)}</select>`;
}

// ---- v1.107.0 (owner, 12 Dec): a compact directory. Six columns by default (photo, name, trade, project, status,
// phone), the rest in the Columns menu (kept per user on this device); one 40 px line per person; a click opens the
// side panel with everything else (position, project, status, access, pay, documents, history). Phones get cards.
const STATUS_WORDS = { active: ['Active', 'ok'], leave: ['On leave', 'warn'], left: ['Left', 'muted'] };
const workStatus = p => (p.status === 'left' ? 'left' : p.status === 'leave' ? 'leave' : 'active');
const statusChip = p => chip(...STATUS_WORDS[workStatus(p)]);
const OPT_COLS = [['no', 'No.'], ['email', 'Email'], ['tier', 'Tier'], ['access', 'Access'], ['chfr', 'CH and FR ticks'], ['rating', 'Rating'], ['pay', 'Pay'], ['added', 'Added by']];
const colsKey = () => `mp-cols:${store.user?.email || 'local'}`;
let cols = null, openId = '', sortBy = 'tier';
function shownCols() {
  if (!cols) { try { const v = globalThis.localStorage?.getItem(colsKey()); cols = v == null ? ['chfr'] : JSON.parse(v); } catch { cols = ['chfr']; } }   // v1.108.0: CH and FR shown until hidden
  return cols;
}
const has = k => shownCols().includes(k);
const projNames = p => (p.allProjects ? 'All projects' : activeProjects(p).map(id => store.projects.find(x => x.id === id)?.name).filter(Boolean).join(', '));
const projTags = p => (p.allProjects ? [['All', 'All projects']] : activeProjects(p).map(id => store.projects.find(x => x.id === id)).filter(Boolean).map(x => [x.fieldCode || x.name, x.name]));   // v1.108.0
let sortDir = 1, lastC = null, limit = 100;   // v1.108.0: 100 lines drawn at first, more on request (fast with 500 people)
const cut = (text, cls = '') => html`<span class="mp-cut ${cls}" title="${text}">${text}</span>`;
function sorted(rows) {
  const by = { name: p => p.name || '', trade: p => normRole(p.title) || '~', project: p => projNames(p) || '~', status: p => workStatus(p), added: p => p.addedOn || '' }[sortBy];
  if (!by) return rows;
  const list = rows.map(p => [String(by(p)), String(p.name || ''), p]).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])).map(x => x[2]);   // v1.108.0: each key read once (500 rows)
  return (sortBy === 'added') !== (sortDir < 0) ? list.reverse() : list;
}

/** v1.108.0: sort, filter and search redraw only the list and its count, in place (the rest of the page, the
 * search box being typed in and the scroll stay). Returns 'row' when done, or nothing to let the page redraw. */
function drawList() {
  const sec = document.getElementById('panel-manpower'), c = lastC;
  if (!sec || !c || table === 'lists' || table === 'new') return undefined;
  const t = document.createElement('template');
  t.innerHTML = String(manpower(c));
  const fresh = t.content.firstElementChild, pick = el => el.querySelector(':scope > .mp-wrap, :scope > p.empty');
  const oldList = pick(sec), newList = pick(fresh), oldCount = sec.querySelector('.mp-title .muted'), newCount = fresh.querySelector('.mp-title .muted');
  if (!oldList || !newList) return undefined;
  oldList.replaceWith(newList);
  if (oldCount && newCount) oldCount.textContent = newCount.textContent;
  return 'row';
}
/** v1.108.0: a column name that sorts when clicked (again: the other way). */
const sortTh = (k, label) => html`<th class="mp-sort ${sortBy === k ? 'on' : ''}" data-act="mpSortBy" data-k="${k}" aria-sort="${sortBy === k ? (sortDir > 0 ? 'ascending' : 'descending') : 'none'}">${label}${sortBy === k ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
/** v1.108.0: after a tick only that person's row is drawn again, in place: the scroll and the order stay. */
rowHook.fn = id => {
  const tr = document.querySelector(`tr.mp-row[data-id="${CSS.escape(id)}"]`), c = lastC;
  const p = c && (c.company.staff || []).find(x => x.id === id);
  if (!tr || !p) return;
  const i = [...tr.parentElement.children].indexOf(tr);
  const t = document.createElement('tbody');
  t.innerHTML = String(row(p, i, c, mayManage(store.role, store.ranks)));
  if (t.firstElementChild) tr.replaceWith(t.firstElementChild);
};
/** v1.108.0: what was changed, when and by whom, kept with the person (newest first, 50 kept). */
const logChange = (x, what) => { x.changeLog = [{ at: new Date().toISOString(), by: store.profile?.name || store.user?.name || store.user?.email || 'local', what }, ...(x.changeLog || [])].slice(0, 50); };

function row(p, i, c, manage) {
  const tier = tierOfPerson(p), pay = payOf(p), r = has('rating') ? ratingOf(p, c.company.evaluations || []) : null;
  const trade = normRole(p.title) || '', proj = projNames(p), email = p.email || accountOf(p) || '';
  return html`<tr class="mp-row ${p.status === 'left' ? 'muted' : ''} ${openId === p.id ? 'on' : ''}" data-act="mpOpen" data-id="${p.id}" tabindex="0">
    ${has('no') ? html`<td class="mp-c-no">${i + 1}</td>` : ''}
    <td class="mp-c-photo">${photo(p)}</td>
    <td class="mp-c-name">${cut(p.name || 'No name yet', 'b')}</td>
    <td class="mp-c-trade">${trade ? cut(positionsOf(p).join(', ')) : html`<span class="muted">No position</span>`} ${tier ? html`<span class="mp-badge ${tier === 4 ? '' : 'info'}" title="${TIER_WORDS[tier]}">T${tier}</span>` : html`<span class="mp-badge warn">No tier</span>`}</td>
    <td class="mp-c-proj">${proj ? projTags(p).map(([t, n]) => html`<span class="mp-badge tag" title="${n}">${t}</span>`) : html`<span class="muted">No project</span>`}</td>
    <td class="mp-c-status">${statusChip(p)}</td>
    <td class="mp-c-phone nowrap">${p.phone ? html`<a href="tel:${p.phone}">${p.phone}</a>` : html`<span class="muted">—</span>`}</td>
    ${has('email') ? html`<td>${email ? cut(email) : html`<span class="muted">—</span>`}</td>` : ''}
    ${has('tier') ? html`<td>${tier ? chip(TIER_WORDS[tier], tier === 4 ? '' : 'info') : chip('No tier', 'warn')}</td>` : ''}
    ${manage && has('access') ? html`<td>${accessStatus(p.id)}</td>` : ''}
    ${manage && has('chfr') ? html`<td class="c mp-tick">${accessTicks(p.id)[0]}</td><td class="c mp-tick">${accessTicks(p.id)[1]}</td>` : ''}
    ${has('rating') ? html`<td class="nowrap">${r == null ? html`<span class="muted">Not rated</span>` : html`${r.toFixed(1)} ★`}</td>` : ''}
    ${has('pay') ? html`<td class="nowrap">${pay ? `${money(pay.amount, pay.currency || c.global.fx.base)} ${PER[pay.per] || ''}` : html`<span class="muted">Not set</span>`}</td>` : ''}
    ${has('added') ? html`<td>${cut(`${addedName(p.addedBy, store.company?.staff, store.users) || '—'}${p.addedOn ? ` · ${p.addedOn}` : ''}`)}</td>` : ''}
  </tr>`;
}

/** The side panel: every detail of one person, and the changes that used to sit in the row. */
function panel(p, c, edit, manage) {
  const tier = tierOfPerson(p), more = positionsOf(p).slice(1), pay = payOf(p), r = ratingOf(p, c.company.evaluations || []);
  const mayAll = mayAllProjects(p, tier, adminMails());
  const proj = p.allProjects ? ALL : projectOfRow(p), names = activeProjects(p).map(id => store.projects.find(x => x.id === id)?.name).filter(Boolean);
  const dis = edit ? '' : 'disabled', a = p.agreement || {}, docs = p.documents || [], hist = p.payHistory || [];
  const line = (label, value) => html`<div class="mp-kv"><span>${label}</span><div>${value}</div></div>`;
  return html`<div class="mp-shade" data-act="mpClose"></div>
  <aside class="mp-panel" role="dialog" aria-label="Details of ${p.name}">
    <div class="mp-panel-head">${photo(p)}<div class="mp-title"><h3>${p.name || 'No name yet'}</h3><span class="muted small">${normRole(p.title) || 'No position'}${tier ? ` · ${TIER_WORDS[tier]}` : ''}</span></div>
      <button type="button" class="btn ghost small" data-act="mpClose" aria-label="Close">✕</button></div>
    <div class="mp-panel-body">
      <h4>Contact</h4>
      ${line('Email', p.email || accountOf(p) || html`<span class="muted">—</span>`)}
      ${line('Phone', p.phone || html`<span class="muted">—</span>`)}
      ${p.nationality ? line('Nationality', p.nationality) : ''}
      <h4>Work</h4>
      ${line('Position', html`<select data-chg="mpTitle" data-id="${p.id}" aria-label="Position of ${p.name}" ${dis}>${chooseGroups(positionGroups(p.title), normRole(p.title), 'No position')}</select>
        ${more.map(w => html`<span class="chip">${w}${edit ? html` <button type="button" class="mini" data-act="mpDropPos" data-id="${p.id}" data-w="${w}" aria-label="Remove ${w} from ${p.name}">✕</button>` : ''}</span>`)}
        ${edit && p.title ? html`<select data-chg="mpAddPos" data-id="${p.id}" aria-label="Another position for ${p.name}">${chooseGroups(positionGroups(), '', '+ Another position')}</select>` : ''}`)}
      ${line('Tier', html`${tier ? chip(TIER_WORDS[tier], tier === 4 ? '' : 'info') : chip('No tier', 'warn')}${departmentOf(p) ? html` <span class="muted small">${departmentOf(p)}</span>` : ''}`)}
      ${line('Project', html`<select data-chg="mpProject" data-id="${p.id}" aria-label="Project of ${p.name}" ${dis}>${options([['', 'No project'], ...(mayAll || proj === ALL ? [[ALL, 'All projects']] : []), ...(proj === '*' ? [['*', names.join(', ')]] : []), ...store.projects.map(x => [x.id, x.name])], proj)}</select>`)}
      ${line('Status', html`<select data-chg="mpStatus" data-id="${p.id}" aria-label="Status of ${p.name}" ${dis}>${options([['active', 'Active'], ['leave', 'On leave'], ['left', 'Left']], workStatus(p))}</select>`)}
      ${line('Rating', r == null ? html`<span class="muted">Not rated</span>` : html`${r.toFixed(1)} ★`)}
      ${line('Added by', html`${addedName(p.addedBy, store.company?.staff, store.users) || '—'}${p.addedOn ? html` <span class="muted small">${p.addedOn}</span>` : ''}`)}
      ${editedLine(p) ? html`<p class="muted small">${editedLine(p)}</p>` : ''}
      ${(p.changeLog || []).length ? html`<details><summary class="small">Changes (${p.changeLog.length})</summary><ul class="small mp-log">${p.changeLog.slice(0, 10).map(l => html`<li>${String(l.at).slice(0, 16).replace('T', ' ')} · ${l.by}: ${l.what}</li>`)}</ul></details>` : ''}
      ${manage ? html`<h4>App access</h4>
        ${line('Status', accessStatus(p.id) || html`<span class="muted">Reading…</span>`)}
        ${line('Central Hub · Field Report', html`<span class="mp-tick">${accessTicks(p.id)[0]}</span> <span class="mp-tick">${accessTicks(p.id)[1]}</span>`)}
        <div class="actions left">${accessActs(p.id)}</div>` : ''}
      <h4>Pay</h4>
      ${edit ? html`<div class="mp-pay">${payCells(p, c)}</div>` : line('Pay', pay ? `${money(pay.amount, pay.currency || c.global.fx.base)} ${PER[pay.per] || ''}` : html`<span class="muted">Not set</span>`)}
      ${edit ? html`
        ${hist.length ? html`<details><summary class="small">Pay history (${hist.length})</summary><ul class="small">${hist.map(h => html`<li>${h.from}: ${money(+h.pay || 0, h.currency || c.global.fx.base)} ${PER[h.payPer] || ''}</li>`)}</ul></details>` : ''}
        <h4>Agreement</h4>
        ${line('Started', p.started || a.start || html`<span class="muted">—</span>`)}
        ${a.end ? line('Ends', a.end) : ''}${a.type ? line('Type', a.type) : ''}
        <h4>Documents</h4>
        ${docs.length ? html`<ul class="small">${docs.map(d => html`<li>${d.name || d.type || d.kind || 'Document'}${d.expires ? html` <span class="muted">· until ${d.expires}</span>` : ''}</li>`)}</ul>` : html`<p class="muted small">None yet.</p>`}` : ''}
    </div>
    <div class="actions left mp-panel-foot">
      ${edit ? html`<button type="button" class="btn small" data-act="mpEdit" data-id="${p.id}">Edit</button>` : ''}
      <button type="button" class="btn small" data-act="mpData" data-id="${p.id}">Employee data</button>
      ${edit ? html`<button type="button" class="btn ghost small danger" data-act="mpRemove" data-id="${p.id}">Remove</button>` : ''}
    </div>
  </aside>`;
}

/** v0.57.0: the one list of positions and trades, by tier. Every position, tier and trade dropdown reads it; a new one is added here. */
function lists(edit) {
  const added = new Set((store.company?.extraPositions || []).map(x => x.name));
  return html`<div class="grid2">${ROLE_GROUPS.map(([g, l], i) => html`<div class="set-box"><h3>${g}</h3>
    <p>${l.map(w => chip(w, added.has(w) ? 'info' : ''))}</p></div>`)}</div>
    ${edit ? html`<form data-form="mpNewPos" class="entry"><input name="name" required placeholder="New position or trade" aria-label="New position or trade" class="wide">
      <select name="tier" aria-label="Tier">${options([1, 2, 3, 4, 5].map(t => [String(t), `Tier ${t}`]), '4')}</select><button class="btn primary">Add</button></form>` : ''}
    <p class="muted">Tier 4 and 5 positions are the site trades: Field Report, the day rates and the crew form links use them. The five tiers are fixed, as they decide who rates whom; a new position or trade goes in one of them.</p>`;
}

function manpower(c) {
  const staff = (c.company.staff || []).filter(p => divOf(p) === currentDivision());   // v1.50.0: each division its own people
  const edit = store.isAdmin, manage = mayManage(store.role, store.ranks);
  lastC = c;
  if (manage) accessData();
  const group = ['staff', 'crew', 'avail'].includes(filt.group) ? filt.group : 'all';
  const rows = sorted(directoryRows(staff, group, filt).filter(p => (!manage || accessMatch(p.id, filt.app)) && (!filt.trade || positionsOf(p).includes(filt.trade))));
  // v1.108.0: the four group counts in one pass over the people (fast with 500)
  const counts = { all: 0, staff: 0, crew: 0, avail: 0 };
  for (const p of directoryRows(staff, 'all', { status: filt.status })) { counts.all++; const t = tableOf(p); counts[t] = (counts[t] || 0) + 1; if (t === 'crew' && !p.allProjects && !activeProjects(p).length) counts.avail++; }
  const count = t => counts[t] || 0;
  const sel = (f, label, list) => html`<select data-chg="mpFilt" data-f="${f}" data-fk="mp-f-${f}" aria-label="${label}">${options(list, filt[f])}</select>`;
  const used = [...new Set(staff.map(p => normRole(p.title)).filter(Boolean))];
  const trades = [...ROLES.filter(r => used.includes(r)), ...used.filter(r => !ROLES.includes(r))];
  const waiting = newCount(c), open = openId && find(c, openId);
  const list = table === 'lists' || table === 'new';
  const optCols = OPT_COLS.filter(([k]) => manage || !['access', 'chfr'].includes(k));
  return html`<section class="card mp" id="panel-manpower">
    <div class="toolbar mp-head"><div class="mp-title"><h2>${table === 'lists' ? 'Positions & trades' : table === 'new' ? 'New crew for approval' : 'Manpower Directory'}</h2>
      <span class="muted small">${list ? '' : `${rows.length} of ${count('all')} people`}</span></div>
      <span class="grow"></span>
      ${list ? html`<button type="button" class="btn small" data-act="mpTable" data-t="all">← All people</button>` : ''}
      ${edit && !list ? html`<button type="button" class="btn primary small" data-act="mpAdd">+ Add a person</button>` : ''}
      <details class="mp-menu"><summary class="btn ghost small" aria-label="More actions">⋯${waiting ? html` <span class="badge">${waiting}</span>` : ''}</summary>
        <div class="menu" role="menu">
          ${manage ? accessButtons(edit) : ''}
          <button type="button" class="btn ghost small" data-act="mpTable" data-t="new">New crew for approval <span class="badge">${waiting}</span></button>
          <button type="button" class="btn ghost small" data-act="mpTable" data-t="lists">Positions &amp; trades <span class="badge">${ROLES.length}</span></button>
        </div></details>
    </div>
    ${manage ? accessNotes() : ''}
    ${table === 'new' ? newCrew(c) : table === 'lists' ? lists(edit) : html`
    <div class="toolbar mp-tools">
      <input class="search" type="search" data-chg="mpFilt" data-f="search" data-fk="mp-search" value="${filt.search}" placeholder="Search name, trade, phone, email" aria-label="Search the directory">
      ${sel('group', 'Group', [['', `All people · ${count('all')}`], ['staff', `Staff (Tiers 1-3, 5) · ${count('staff')}`], ['crew', `Crew (Tier 4) · ${count('crew')}`], ['avail', `Available crew · ${count('avail')}`]])}
      ${sel('project', 'Project', [['', 'Every project'], ...store.projects.map(x => [x.id, x.name])])}
      ${sel('trade', 'Trade', [['', 'Every trade'], ...trades.map(x => [x, x])])}
      ${sel('tier', 'Tier', [['', 'Every tier'], ...[1, 2, 3, 4, 5].map(t => [String(t), `Tier ${t}`])])}
      ${sel('status', 'Status', [['active', 'Active'], ['leave', 'On leave'], ['left', 'Left'], ['all', 'Every status']])}
      ${manage ? sel('app', 'App access', [['', 'Any access'], ['ch', 'Central Hub'], ['fr', 'Field Report'], ['both', 'Both apps'], ['none', 'No access']]) : ''}
      <details class="mp-menu mp-cols"><summary class="btn ghost small">Columns</summary>
        <div class="menu" role="menu">${optCols.filter(([k]) => k !== 'pay' || edit || manage).map(([k, l]) => html`<label class="mp-colpick"><input type="checkbox" data-chg="mpCol" data-k="${k}" ${has(k) ? 'checked' : ''}> ${l}</label>`)}</div></details>
      <button type="button" class="btn ghost small" data-act="mpExport" ${rows.length ? '' : 'disabled'}>Export</button>
    </div>
    ${rows.length ? html`<div class="table-wrap mp-wrap"><table class="table mpd">
      <thead><tr>${has('no') ? html`<th>No.</th>` : ''}<th class="mp-c-photo"></th>${sortTh('name', 'Name')}${sortTh('trade', 'Trade · Tier')}${sortTh('project', 'Project')}${sortTh('status', 'Status')}<th>Phone</th>${has('email') ? html`<th>Email</th>` : ''}${has('tier') ? html`<th>Tier</th>` : ''}${manage && has('access') ? html`<th>Access</th>` : ''}${manage && has('chfr') ? html`<th class="c">CH</th><th class="c">FR</th>` : ''}${has('rating') ? html`<th>Rating</th>` : ''}${has('pay') ? html`<th>Pay</th>` : ''}${has('added') ? html`<th>Added by</th>` : ''}</tr></thead>
      <tbody>${rows.slice(0, limit).map((p, i) => row(p, i, c, manage))}</tbody>
    </table>${rows.length > limit ? html`<div class="actions mp-moreline"><button type="button" class="btn small" data-act="mpShowMore">Show ${Math.min(100, rows.length - limit)} more (${rows.length - limit} not shown)</button></div>` : ''}</div>` : html`<p class="empty">${count(group) ? 'Nobody matches.' : group === 'crew' ? 'No crew yet. Add a person and choose a Tier 4 position.' : group === 'avail' ? 'Every crew member is on a project.' : 'Nobody yet. Add the first person with "+ Add a person".'}</p>`}
    <p class="muted small">Click a person for the full details. Rates, currency and wage type are set in the details and nowhere else; they are never shown to Site users.</p>`}
    ${open ? panel(open, c, edit, manage) : ''}
  </section>`;
}

/** v1.107.0: the people shown, as a CSV file with the columns shown (pay only when its column is on). */
function exportCsv(c) {
  const staff = (c.company.staff || []).filter(p => divOf(p) === currentDivision());
  const manage = mayManage(store.role, store.ranks);
  const group = ['staff', 'crew', 'avail'].includes(filt.group) ? filt.group : 'all';
  const rows = sorted(directoryRows(staff, group, filt).filter(p => (!manage || accessMatch(p.id, filt.app)) && (!filt.trade || positionsOf(p).includes(filt.trade))));
  const head = ['Name', 'Trade / role', 'Project', 'Status', 'Phone', ...(has('email') ? ['Email'] : []), ...(has('tier') ? ['Tier'] : []), ...(has('pay') ? ['Pay'] : [])];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map(p => { const pay = payOf(p), t = tierOfPerson(p); return [p.name, positionsOf(p).join(', '), projNames(p), STATUS_WORDS[workStatus(p)][0], p.phone, ...(has('email') ? [p.email || accountOf(p)] : []), ...(has('tier') ? [t ? `Tier ${t}` : ''] : []), ...(has('pay') ? [pay ? `${pay.amount} ${pay.currency || c.global.fx.base} ${PER[pay.per] || ''}` : ''] : [])].map(q).join(','); });
  const blob = new Blob([`﻿${[head.map(q).join(','), ...lines].join('\r\n')}`], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `Manpower directory ${c.today}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// ---- v0.46.0: New crew for approval: every name the directory does not know yet, in one place ----

let asked = 0;
const formsWaiting = c => (c.company.crewforms || []).filter(f => f.status === 'new');
const looseTeam = c => (c.ws?.team ? unlinked(c.ws.team).filter(m => m.active !== false && String(m.name || '').trim()) : []);
const newCount = c => formsWaiting(c).length + fieldusers.crewWaiting().length + looseTeam(c).length;

function newCrew(c) {
  // the site crew comes with the Field Report feed: asked at most once a minute from here, even when it fails
  if (store.cloud && Date.now() - asked > 60e3) { asked = Date.now(); fieldusers.load(); }
  const forms = formsWaiting(c), site = fieldusers.crewWaiting(), loose = looseTeam(c), edit = store.isAdmin;
  const when = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); };
  const rows = [
    ...forms.map(f => ({ name: f.name, trade: f.trade, from: 'Crew form', project: (c.company.crewlinks || []).find(l => l.id === f.link)?.projectName || '', at: f.at,
      act: html`<button type="button" class="btn small primary" data-act="mpForms">Review the form</button>` })),
    ...site.map(r => ({ name: r.name, trade: r.trade, from: `Field Report${r.by ? `, ${r.by}` : ''}`, project: r.proj, at: r.at,
      act: html`<button type="button" class="btn small primary" data-act="fuCrew" data-p="${r.proj}" data-id="${r.id}" data-v="approve">Approve</button> <button type="button" class="btn small ghost" data-act="fuCrew" data-p="${r.proj}" data-id="${r.id}" data-v="reject">Reject</button>` })),
    ...loose.map(m => ({ name: m.name, trade: m.role, from: 'Project team list', project: c.project.name, at: '', act: '' })),
  ];
  return html`<p class="muted">Names typed in Field Report or Central Hub, and forms people filled in, that are not in the directory yet. Approving adds the person to the directory and to the project.</p>
    ${rows.length ? html`<div class="table-wrap"><table class="table compact">
      <thead><tr><th>Name</th><th>Trade</th><th>From</th><th>Project</th><th>Sent</th><th></th></tr></thead>
      <tbody>${rows.map(r => html`<tr><td><b>${r.name}</b></td><td>${r.trade || html`<span class="muted">—</span>`}</td><td>${r.from}</td><td>${r.project || html`<span class="muted">—</span>`}</td><td class="nowrap">${when(r.at)}</td><td class="nowrap">${edit ? r.act : ''}</td></tr>`)}</tbody>
    </table></div>` : html`<p class="empty">Nobody is waiting.</p>`}
    ${loose.length && edit ? html`<div class="actions left"><button type="button" class="btn small" data-act="mpFromTeam">Add the ${loose.length} from ${c.project.name}'s team list to the directory</button></div>` : ''}
    ${store.cloud && fieldusers.isBusy() ? html`<p class="muted">Asking Field Report for the crew sent from site…</p>` : ''}`;
}

/**
 * v0.47.0 "+ Add a position": a name not in the list is added to it with the tier the Admin or GM gives
 * (company.extraPositions). Returns the position, '' for none, or null when nothing is to be done.
 */
function known(value) {
  if (value === null || value === '' || tierOfTitle(value)) return value;
  if (!(store.isAdmin || (store.profile?.ranks || []).includes('general_manager'))) { tell('Only the Admin or the General Manager adds a position.'); return null; }
  const t = Number((typeof prompt === 'function' ? prompt(`"${value}" is a new position. Its tier (1 to 5)?\n1 Owner, GM · 2 Project Engineer, Accountant, HR · 3 Site Engineer, Foreman, office · 4 daily crew · 5 Security`) : '') || 0);
  if (![1, 2, 3, 4, 5].includes(t)) { tell('Not added: the tier must be 1, 2, 3, 4 or 5.'); return null; }
  store.updateCompany(co => { co.extraPositions = [...(co.extraPositions || []).filter(x => x.name !== value), { name: value, tier: t }]; });
  setExtraPositions([...(store.company?.extraPositions || []), { name: value, tier: t }]);
  tell(`✓ "${value}" added to the positions, ${TIER_WORDS[t]}.`);
  return value;
}

/** v0.45.1, v0.47.0: the sign-in follows all the person's positions: its ranks (highest tier first), pages and access rules. */
function signIn(id, c) {
  const p = find(c, id);
  const u = p && accountOf(p) && store.users.find(x => x.email === accountOf(p));
  if (!u) return;
  const patch = rankPatchFor(positionsOf(p));
  store.setUser(u.email, patch); syncPages([{ ...u, ...patch }]); sendRules();
}

const find = (c, id) => (c.company.staff || []).find(p => p.id === id);
const ask = text => confirm(`${text}\n\nPress OK to apply, Cancel to leave it as it is.`);

/** Tell each project that gained or lost the person, and Field Report with it; the sign-in follows. */
function follow(person, on, off, a) {
  for (const [pid, isOn] of [...on.map(id => [id, true]), ...off.map(id => [id, false])]) {
    const project = store.projects.find(x => x.id === pid);
    const entry = a.find(x => x.projectId === pid);
    Promise.resolve(store.updateOther(pid, ws => (isOn ? assign(ws, person, entry) : unassign(ws, person))))
      .then(ws => sendListsFor(project, ws)).catch(() => {});
    relink(person, pid, isOn);
  }
}

export const actions = {
  ...paActions,   // v1.50.0: the access buttons in the rows
  mpTable(el) { table = el.dataset.t; filt.position = ''; filt.tier = ''; el.closest('details')?.removeAttribute('open'); },
  /** v1.107.0: a click on a row opens its side panel (not a click on a tick or a phone link inside it). */
  mpOpen(el, c, e) { const t = e?.target?.closest?.('input, label, a, button, select'); if (t && t !== el && el.contains(t)) return 'row'; openId = el.dataset.id; },
  mpClose() { openId = ''; },
  mpShowMore() { limit += 100; return drawList(); },   // v1.108.0
  mpSortBy(el) { const k = el.dataset.k; sortDir = sortBy === k ? -sortDir : 1; sortBy = k; return drawList(); },   // v1.108.0
  mpExport(el, c) { exportCsv(c); },
  mpMore() { more = !more; },   // v1.50.0
  mpAdd(el, c) {
    const name = (typeof prompt === 'function' ? prompt('Full name of the new person:') : '') || '';
    if (!name.trim()) return;
    const p = { id: uid('st'), name: name.trim(), title: table === 'crew' ? 'Helper/general labourer' : '', department: '', projectId: '', status: 'active', started: c.today,
      agreement: {}, documents: [], notes: '', level: 'crew', accountEmail: '', assignments: [], ...stamp(), ...addedStamp(store.profile?.name || store.user?.name || store.user?.email, c.today) };
    store.updateCompany(co => co.staff.push(p));
    // v0.46.0: the person may fill in their own details (Fayda ID or passport, photo) with a 7-day link
    if (!confirm(`${p.name} is added. Send them a link to fill in their own details (photo, Fayda ID or passport)?`)) return tell(`✓ ${p.name} added. Choose the position and project in the row.`);
    const l = makeLink({ kind: 'one', name: p.name, trades: linkTrades(), by: store.user?.email || 'local', byName: store.signature || store.user?.name || '' });
    store.updateCompany(co => { (co.crewlinks ||= []).push(l); });
    const url = `${linkUrl(l.id, location.hostname === 'localhost' ? `${location.origin}/` : 'https://hub.amistadprefab.com/')}${store.cloud ? '' : '&local'}`;
    Promise.resolve(navigator.clipboard?.writeText(url)).then(() => tell(`✓ ${p.name} added. Their link is copied: paste it in WhatsApp, Telegram or an email. It works 7 days; the form comes back under New crew for approval.`), () => tell(`✓ ${p.name} added. Their link: ${url}`));
  },
  mpForms() { crewforms.openReview(); location.hash = '#crewforms'; },
  mpFromTeam: (...a) => hrActions.fromTeam(...a),
  fuCrew: (...a) => fieldusers.actions.fuCrew(...a),
  mpDropPos(el, c) {
    const p = find(c, el.dataset.id), w = el.dataset.w;
    if (!p || !ask(`Take the position ${w} away from ${p.name}?`)) return;
    store.updateCompany(co => { const x = co.staff.find(y => y.id === p.id); x.titles = positionsOf(x).slice(1).filter(v => v !== w); logChange(x, `Position ${w} taken away`); });
    signIn(p.id, c);
  },
  mpEdit(el) { focusOn(el.dataset.id, 'work'); location.hash = '#hr'; },
  mpData(el) { focusOn(el.dataset.id, 'private'); location.hash = '#hr'; },
  mpRemove(el, c) {
    const p = find(c, el.dataset.id);
    if (!p || !confirm(`Remove ${p.name || 'this person'} from the directory, with their employee data? To keep the record of someone who has left, set them to Left in Employee data instead.`)) return;
    const was = activeProjects(p);
    store.updateCompany(co => { co.staff = co.staff.filter(x => x.id !== p.id); });
    follow(p, [], was, []);
  },
};

export const changes = {
  ...paChanges,
  /** v0.59.0: a rate, currency or wage type; a change of an existing pay is kept with the date it applies from (as in Employee data). */
  mpPay(el, c) {
    const p = find(c, el.dataset.id), f = el.dataset.f;
    if (!p || !store.isAdmin || !['pay', 'currency', 'payPer'].includes(f)) return;
    const value = f === 'pay' ? Math.max(0, +el.value || 0) : el.value;
    const old = p.agreement || {};
    if (String(old[f] ?? '') === String(value)) return;
    let from = '';
    if (+old.pay > 0) {
      from = (typeof prompt === 'function' ? prompt(`${p.name}: from which date does the new pay apply? (YYYY-MM-DD)`, c.today) : c.today) || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) { store.notify(); return; }
    }
    store.updateCompany(co => {
      const x = (co.staff || []).find(y => y.id === p.id);
      if (!x) return;
      const was = x.agreement || {};
      if (from && !(x.payHistory || []).length) x.payHistory = withPayChange([], { from: was.start || x.started || '2000-01-01', pay: was.pay, payPer: was.payPer, currency: was.currency });
      x.agreement = { ...was, [f]: value, ...(f === 'pay' && !was.currency ? { currency: c.global.fx.base } : {}), ...(f === 'pay' && !was.payPer ? { payPer: tableOf(x) === 'crew' ? 'day' : 'month' } : {}) };
      if (from) x.payHistory = withPayChange(x.payHistory, { from, pay: x.agreement.pay, payPer: x.agreement.payPer, currency: x.agreement.currency, by: store.user?.email || '' });
    });
  },
  search(el) { search = el.value; },
  mpSort(el) { sortBy = el.value; },   // v1.107.0
  mpCol(el) {   // v1.107.0: the Columns menu, kept per user on this device
    const k = el.dataset.k, now = shownCols().filter(x => x !== k);
    cols = el.checked ? [...now, k] : now;
    try { globalThis.localStorage?.setItem(colsKey(), JSON.stringify(cols)); } catch { /* private window: this visit only */ }
  },
  /** v1.107.0 (owner, 12 Dec): Active, On leave or Left; Left asks first and keeps the record (as in Employee data). */
  mpStatus(el, c) {
    const p = find(c, el.dataset.id), v = el.value;
    if (!p || !store.isAdmin || !['active', 'leave', 'left'].includes(v)) { store.notify(); return; }
    if (!ask(`Set ${p.name} to ${STATUS_WORDS[v][0]}?`)) { store.notify(); return; }
    store.updateCompany(co => { const x = co.staff.find(y => y.id === p.id); logChange(x, `Status ${STATUS_WORDS[workStatus(x)][0]} → ${STATUS_WORDS[v][0]}`); x.status = v; if (v === 'left' && !x.leftOn) x.leftOn = c.today; if (v !== 'left') x.leftOn = ''; });
  },
  mpFilt(el) { filt[el.dataset.f] = el.value; limit = 100; return drawList(); },
  mpTitle(el, c) {
    const p = find(c, el.dataset.id);
    const value = known(chosenValue(el, 'position'));
    if (!p || value === null || value === normRole(p.title)) { store.notify(); return; }
    const t = tierOfTitle(value);
    if (!ask(`Make ${p.name} ${value || 'no position'}${t ? ` (${TIER_WORDS[t]})` : ''}? It was ${p.title || 'no position'}.`)) { store.notify(); return; }
    let a = [];
    store.updateCompany(co => {
      const x = co.staff.find(y => y.id === p.id);
      logChange(x, `Position ${x.title || 'none'} → ${value || 'none'}`);
      x.title = value;
      x.titles = (x.titles || []).map(normRole).filter(w => w && w !== value);   // the others stay
      x.assignments = (x.assignments || []).map(y => (y.active !== false ? { ...y, role: value } : y));
      a = x.assignments;
    });
    // v0.45.1: the sign-in follows the position: its title (rank), and so its pages and access rules
    const u = accountOf(p) && store.users.find(x => x.email === accountOf(p));
    signIn(p.id, c);
    const live = a.filter(y => y.active !== false);
    for (const y of live) store.updateOther(y.projectId, ws => assign(ws, { ...p, title: value }, y));
    if (tableOf(find(c, p.id) || {}) !== table) tell(`✓ ${p.name} is now in the ${table === 'crew' ? 'Staff' : 'Crew'} table.`);
  },
  /** v0.47.0: one more position; the highest tier of all counts. */
  mpAddPos(el, c) {
    const p = find(c, el.dataset.id);
    const value = known(chosenValue(el, 'position'));
    if (!p || !value || positionsOf(p).includes(value)) { store.notify(); return; }
    const t = tierOfTitle(value);
    if (!ask(`Give ${p.name} the position ${value}${t ? ` (${TIER_WORDS[t]})` : ''} as well? Main position stays ${p.title}.`)) { store.notify(); return; }
    store.updateCompany(co => { const x = co.staff.find(y => y.id === p.id); x.titles = [...positionsOf(x).slice(1), value]; logChange(x, `Position ${value} added`); });
    signIn(p.id, c);
  },
  mpProject(el, c) {
    const p = find(c, el.dataset.id);
    if (!p || el.value === '*') { store.notify(); return; }
    // v1.31.0 (owner, 9 Nov): All projects, for the Admin, the GM and Tier 1: Central Hub and Field Report give every project, new ones too
    if (el.value === ALL) {
      if (!mayAllProjects(p, tierOfPerson(p), adminMails())) { tell(`"All projects" is for the Admin, the GM and Tier 1 only. ${p.name} is not.`); store.notify(); return; }
      if (!ask(`Give ${p.name} all projects, now and future ones, in Central Hub and Field Report?`)) { store.notify(); return; }
      store.updateCompany(co => { const x = co.staff.find(y => y.id === p.id); x.allProjects = true; logChange(x, 'Project → All projects'); });
      return;
    }
    if (p.allProjects) store.updateCompany(co => { const x = co.staff.find(y => y.id === p.id); delete x.allProjects; });
    const pn = store.projects.find(x => x.id === el.value)?.name;
    const was = activeProjects(p).map(id => store.projects.find(x => x.id === id)?.name).filter(Boolean);
    if (!ask(el.value ? `Put ${p.name} on ${pn}${was.length ? `, and take them off ${was.join(', ')}` : ''}?` : `Take ${p.name} off ${was.join(', ') || 'every project'}?`)) { store.notify(); return; }
    const m = moveTo(p, el.value);
    store.updateCompany(co => { const x = co.staff.find(y => y.id === p.id); x.assignments = m.assignments; logChange(x, `Project ${was.join(', ') || 'none'} → ${pn || 'none'}`); });
    follow(p, m.on, m.off, m.assignments);
  },
};

export const submits = {
  ...paSubmits,
  /** v0.57.0: a new position or trade, under the tier chosen, from the Positions & trades tab. */
  mpNewPos(fd) {
    const name = String(fd.get('name') || '').trim().replace(/\s+/g, ' ');
    const t = Number(fd.get('tier'));
    if (!name || ![1, 2, 3, 4, 5].includes(t)) return false;
    if (!(store.isAdmin || (store.profile?.ranks || []).includes('general_manager'))) { tell('Only the Admin or the General Manager adds a position.'); return false; }
    if (ROLES.some(r => r.toLowerCase() === name.toLowerCase()) || tierOfTitle(normRole(name))) { tell(`"${name}" is already in the list.`); return false; }
    const list = [...(store.company?.extraPositions || []).filter(x => x.name !== name), { name, tier: t }];
    store.updateCompany(co => { co.extraPositions = list; });
    setExtraPositions(list);
    tell(`✓ "${name}" added to the positions, ${TIER_WORDS[t]}.`);
  },
};
