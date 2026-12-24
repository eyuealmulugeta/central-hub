import { approvalLimits } from '../engine/expenses.js';
import { store } from '../core/store.js';
import { signerOf, saveSigner, openPad } from './sigpad.js';   // v1.95.0
import { isForeign, foreignSummary, convertGlobal, convertProject, convertCompany } from '../engine/currencies.js';
import { uid } from '../core/util.js';
import { html, options, field } from './dom.js';
import * as fieldsetup from './fieldsetup.js';
import * as fieldprojects from './fieldprojects.js';
import { fold, tip } from './fold.js';
import * as fieldusers from './fieldusers.js';
import * as directory from './directory.js';   // v0.45.0: the Manpower Directory, also a tab of People and access
import { binPage, binActions, binChanges, purgeOld } from './bin.js';
import { typesOf } from '../core/seed.js';
import { notifPrefsBox, npActions } from './notifprefs.js';   // v1.109.0
import { GRANTABLE, GRANT_GROUPS, SWITCHABLE, APPS, TWINS, appOn, frOff, pagesOf, pageOn, grantableFor, tickPage, defaultPages, MONEY_PAGES } from '../core/access.js';
import { icon } from './dom.js';
import { MARKS } from './icons.js';   // v1.14.0
import { record as recordFault } from '../core/diagnostics.js';
import { checkPack, packSummary, applyToWorkspace, applyToCompany, applyToProject } from '../core/pack.js';
import { OWNER_SECTIONS } from '../core/schema.js';
import { LEVELS, levelOf, levelLabel } from '../engine/evaluation.js';
const SHORT_TIERS = LEVELS.map(([k]) => [k, `Tier ${k.slice(1)}`]);
import { positionGroups } from '../engine/positions.js';
import { positionsOf, personByEmail } from '../engine/manpower.js';
import { chooseGroups, groupOptions, chosenValue } from './choose.js';
import { TITLES, GROUPS, ONE_PROJECT, titleOf, titleLabel, titlePatch, mayJoin, mayTake } from '../engine/titles.js';
import { DIVISIONS, divisionsOf, INSTALL_SETTINGS, pagesIn } from '../core/nav.js';
import { currentDivision } from '../core/division.js';
import { pictureFor, sizeNote, tell, LOGO } from '../core/image.js';
import { stampPng } from './seal.js';

/** v0.53.0: the last uses of the stamp and signatures (company/main/sealLog), newest first: the Admin's. */
const sealUses = () => {
  const list = [...(store.company?.sealLog || [])].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30);
  return list.length ? html`<details><summary>Stamp and signatures used (${(store.company?.sealLog || []).length})</summary><table class="table compact">
    <thead><tr><th>When</th><th>Who</th><th>Document</th><th>Signed as</th><th>Added</th></tr></thead>
    <tbody>${list.map(u => html`<tr><td class="nowrap">${String(u.at).slice(0, 16).replace('T', ' ')}</td><td>${u.name || u.by}</td><td>${u.ref || u.key}${u.type ? ` (${u.type})` : ''}</td><td>${u.as || ''}</td>
      <td>${[u.stamp ? 'stamp' : '', u.sig ? 'signature' : ''].filter(Boolean).join(' + ')}</td></tr>`)}</tbody></table></details>` : html`<p class="muted">The stamp has not been used yet.</p>`;
};
import { assign, unassign, dayRateOf, dayCurOf, setDayRate, assignmentOf, unlinked, accountOf, activeProjects } from '../engine/people.js';
import { transferMember } from '../engine/sitecrew.js';
import { FEATURES, TIERS, POSITIONS, positionOf, tierOf, positionWords, valueOf, levelValue, reached, setFlag, clearAt, askText, pagesFrom, frRules, startChanges, blank, mayDo, copyLevel, seeAs } from '../engine/accessrules.js';
import { act as logAct } from '../core/activity.js';   // v1.0.0 (G6): access changes go to the activity record
import { fieldReady, fieldUserDo } from '../sync/fieldreport.js';
import { rulesOn, rulesNow, syncPages, iMay, sendRules } from './rules.js';   // v1.89.0
import { getSection, setSection, openPanel, takePanel } from './panel.js';   // v1.89.0
export { rulesOn, syncPages, iMay, sendRules, getSection, setSection, openPanel };

/** v0.28.0: the projects a team member can be moved to. */
const otherProjects = p => store.projects.filter(x => x.id !== p.id && !x.binned && x.status !== 'closed');
import { focusOn as focusPerson, relink } from './hr.js';
import { sendListsFor } from './reports.js';   // v0.31.1: Allocated Crew reaches Field Report at once
import { describe as describeSession } from '../engine/session.js';
import { targetFor, parseDates, companyCalendar, ownWeekOf, ownOffOf, projectPatch } from '../engine/calendar.js';
import { STATUSES, statusLabel, activitiesOf, parseList, isLimited, assignedUsers, LIMITS } from '../engine/deployment.js';
import { money, num, fmtFull } from '../core/util.js';
import { PAY_PERIODS, payPeriodOf, weekStartOf } from '../engine/attendance.js';
import { monthlyRolesOf, directoryPay } from '../engine/crewpay.js';
import { tradeActuals, tradeLines } from '../engine/tradebudget.js';
import { tradeChoices } from '../engine/positions.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ROLES = [['office', 'Office: works from the office, on the projects ticked'], ['site', 'Site: works on site, on the projects ticked (active ones only)']];
const PAGE_NAME = Object.fromEntries(GRANTABLE);

// Settings is five pages, one per tab: this project, people and access, currencies,
// company details, and Field Report and import. Each shows its cards in full, so nothing has to
// be unfolded and nothing moves when a value is changed.
/** All the text of a Settings page, every tab of it, for the search (one tab is on screen at a time). Put back as it was. */
export function indexText(c) {
  const keep = { projTab, accTab };
  const parts = [];
  const tabs = getSection() === 'prices' ? ['projTab', PROJ_TABS.map(t => t[0])] : getSection() === 'access' ? ['accTab', ['manpower', 'people', 'crew', 'perms', 'you', 'problems']] : null;
  try {
    for (const k of tabs ? tabs[1] : [null]) {
      if (tabs) ({ projTab, accTab } = { ...keep, [tabs[0]]: k });
      parts.push(String(render(c)));
    }
  } finally { ({ projTab, accTab } = keep); }
  return parts.join(' ');
}
// v1.39.0: the exchange rates are a box of Company details
const SECTION_OF = { fx: 'company', company: 'company', calendar: 'company', monthly: 'company', field: 'links', import: 'links' };
// Two pages are split in tabs: This project (Basics, Site, Team, Calendar and rates) and People and access
// (People, You, Problems). One tab is on screen at a time, so a page is short and nothing has to be scrolled past.
// v0.25.0: the calendar went to Admin settings, Company; day rates and the pay period to Payments
const PROJ_TABS = [['basics', 'Basics'], ['site', 'Site and deployment'], ['team', 'Team']];
let projTab = 'basics';
let accTab = 'perms';   // v1.47.0: Manpower and People moved to People & Access
let accScope = 'pos';     // v0.29.0: the Access rules tab shows a tier, a position or a person
let accPick = '';
let who = null;                 // the email of the person open on the People tab
const tabStrip = (list, now, act) => html`<div class="emp-tabs set-tabs" role="tablist">${list.map(([k, label, n]) => html`
  <button type="button" role="tab" class="tab ${now === k ? 'on' : ''}" data-act="${act}" data-t="${k}" aria-selected="${now === k ? 'true' : 'false'}">${label}${n ? html` <span class="badge">${n}</span>` : ''}</button>`)}</div>`;
/** v0.63.0 (Phase B3): a budget in man-days and money for each trade; the actual so far beside it. */
function tradeBudgetBox(c) {
  const p = c.project, cur = p.payCurrency || p.currency;
  const lines = tradeLines(p, tradeActuals(c.ws, p, c.company.staff));
  const team = [...new Set((c.ws.team || []).map(m => m.role).filter(Boolean))];
  const shown = [...new Set([...lines.map(l => l.trade), ...team])];
  const add = tradeChoices().filter(t => !shown.some(x => x.toLowerCase() === t.toLowerCase()));
  const b = t => (p.tradeBudgets || {})[t] || {};
  return html`<table class="table compact"><thead><tr><th>Trade</th><th class="r">Man-days</th><th class="r">Amount</th><th class="r">So far</th></tr></thead>
    <tbody>${shown.map(t => { const l = lines.find(x => x.trade === t); return html`<tr><td>${t}</td>
      <td class="r"><input class="price" type="number" min="0" step="any" data-chg="tradeBudget" data-t="${t}" data-f="days" value="${b(t).days || ''}" aria-label="Man-days for ${t}"></td>
      <td class="r"><input class="price" type="number" min="0" step="any" data-chg="tradeBudget" data-t="${t}" data-f="amount" value="${b(t).amount || ''}" aria-label="Amount for ${t}"></td>
      <td class="r nowrap muted">${l ? `${l.days} days · ${money(l.cost, cur)}` : '—'}</td></tr>`; })}</tbody></table>
    ${add.length ? html`<label>Add a trade <select data-chg="tradeAdd"><option value="">Choose…</option>${options(add.map(t => [t, t]), null)}</select></label>` : ''}`;
}

// v1.112.0 (owner, 15 Dec): every card of Settings folds; the first one of a page is open, and a card stays as it was left.
const FIRST = new Set(['notifprefs', 'company', 'project', 'deploy', 'team', 'you']);
const box = (id, title, body, sub = '', info = null) => fold({ id: `panel-${id}`, key: `${getSection()}:${id}`, title, fact: sub, info, first: FIRST.has(id) }, body);
/** A row of tick boxes drawn as small pills. */
const pills = list => html`<div class="pills">${list}</div>`;
const panel = (id, title, sub, body, info = null) => (SECTION_OF[id] !== getSection() ? '' : box(id, title, body(), sub, info));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The pages of Settings, listed down the left with their icons, the way a settings screen
// usually is: the list stays put and only the right side changes.
// v1.112.0: the order the owner approved on 15 Dec
const NAV = [['company', 'Company details', 'company'], ['prices', 'This project', 'dashboard'], ['access', 'People and access', 'access'],
  ['links', 'Field Report and import', 'links'], ['apps', 'Apps', 'apps'], ['bin', 'Recycle bin', 'backup']];
const link = ([k, label, ic]) => html`
      <a href="#${k}" class="side-link ${k === getSection() ? 'on' : ''}" ${k === getSection() ? html`aria-current="page"` : ''}>${icon(ic)}<span>${label}</span>${k === 'access' && store.requests.length ? html`<em title="Waiting for your approval">${store.requests.length}</em>` : ''}</a>`;
// v0.24.0: My settings for everyone, then the Admin settings (backup and clear cache are the Admin's tools)
const inTrading = () => currentDivision() === 'trading';   // v1.22.2: Trading sees only what belongs to it
const nav = () => html`
  <nav class="card set-nav" aria-label="Settings pages">
    <div class="set-group">My settings</div>
    ${link(['mine', 'My settings', 'access'])}
    ${store.isAdmin ? html`<div class="set-group">Admin settings</div>
    ${NAV.filter(([k]) => !inTrading() || !INSTALL_SETTINGS.includes(k)).map(link)}
    <hr>
    <button type="button" class="side-link" id="btn-backup">${icon('backup')}<span>Backup</span></button>
    <button type="button" class="side-link" id="btn-clear-cache" title="Fixes a page that looks old or broken. Your records are kept.">${icon('backup')}<span>Clear cache</span></button>` : ''}
  </nav>`;

const THEMES = [['auto', 'Same as this device'], ['light', 'Light'], ['dark', 'Dark']];
const themeNow = () => { try { return localStorage.getItem('sf:theme') || 'auto'; } catch { return 'auto'; } };
let problemNotice = '';
const flushNow = () => dispatchEvent(new Event('hub-faults'));
/** v1.95.0 (owner, 2 Dec): "Checked by" on the reports you approve: name, title and signature, set once (moved off the Review bar). */
function signerBox() {
  if (!store.canApprove) return '';
  const s = signerOf(store.profile);
  return box('signer', 'Signing reports', html`
    <div class="grid2">
      <label>Name <input data-chg="signer" data-f="name" data-fk="sg-name" value="${s.name}" placeholder="Full name"></label>
      <label>Title <input data-chg="signer" data-f="title" data-fk="sg-title" value="${s.title}" placeholder="e.g. Project Engineer"></label>
    </div>
    <div class="sig-check">${s.sig ? html`<img src="${s.sig}" alt="Your signature">` : html`<span class="muted">No signature yet.</span>`}
      <button type="button" class="btn small" data-act="signerSig">${s.sig ? 'Change signature' : 'Draw or upload signature'}</button></div>`, s.sig && s.name ? 'Set' : 'Not set yet', 'Approve uses these on every report you approve, on every device.');
}

/** v0.24.0: My settings, for everyone: theme, notifications, sign out and report a problem. */
function minePage() {
  const t = themeNow();
  const notif = typeof Notification === 'undefined' ? 'none' : Notification.permission;
  return html`<div class="side settings">
    <div class="set-head"><h2>My settings</h2><span class="muted">${store.cloud ? store.user?.email || '' : 'Demo'}</span></div>
    <div class="set-cols">
      ${box('notifprefs', 'Notifications I get', notifPrefsBox())}
      ${box('notify', 'Notifications on this device', html`
        <p class="muted">${notif === 'granted' ? 'On for this device.' : notif === 'denied' ? 'Blocked in this browser. Allow notifications for this site in the browser settings, then reload.' : notif === 'none' ? 'This browser cannot show notifications.' : 'Off for this device.'}</p>
        ${notif === 'default' ? html`<button type="button" class="btn" data-act="askNotify">Turn on for this device</button>` : ''}`, notif === 'granted' ? 'On' : notif === 'denied' ? 'Blocked' : 'Off')}
      ${signerBox()}
      ${box('theme', 'Look', html`<div class="seg" role="group" aria-label="Theme">${THEMES.map(([k, label]) => html`<button type="button" class="${t === k ? 'on' : ''}" aria-pressed="${t === k}" data-act="setTheme" data-t="${k}">${label}</button>`)}</div>`, THEMES.find(([k]) => k === t)?.[1] || '')}
      ${box('problem', 'Report a problem', html`
        <form data-form="reportProblem" class="entry">
          <textarea name="what" rows="3" required placeholder="What went wrong, and on which page?" aria-label="What went wrong" class="wide"></textarea>
          <button class="btn">Send to the Admin</button>
        </form>
        ${problemNotice ? html`<p class="ok">${problemNotice}</p>` : ''}`)}
      ${store.cloud ? box('signout', 'Sign out', html`<p class="muted">Signed in as ${store.user?.email || ''} on this device.</p><button type="button" class="btn" data-act="signOutHere">Sign out</button>`, store.user?.email || '') : ''}
    </div>
  </div>`;
}

let rulesNotice = '';
let transferNotice = '';
let coOwnerNotice = '';
let fxNotice = '';
let fxPlan = null;      // v0.25.0: the list of what converting would change, shown before anything is saved
let calFor = '';        // v0.25.0: the project whose exceptions are open on the company calendar
let coOwnerBad = false;
let pack = null;        // a data pack that has been chosen and is waiting for confirmation
let packFor = '';       // the project that was open when it was chosen: it is imported there and nowhere else
let packNotice = '';
let packBad = false;
const SETTING_NAME = { currency: 'currency', contractValue: 'contract value' };

/** Preview of a chosen data pack, and the button that merges it into the open project. */
function importBody(c) {
  const p = c.project;
  const chooser = html`
    <p class="muted">A data pack is a file prepared from your Excel sheets. Choosing one only shows what is in it: nothing is saved until you confirm.</p>
    <label class="btn">Choose a data pack<input type="file" accept="application/json,.json" data-chg="pack" hidden></label>
    ${packNotice ? html`<p class="${packBad ? 'bad' : 'ok'}">${packNotice}</p>` : ''}`;
  if (!pack) return chooser;

  const s = packSummary(pack);
  const m = v => money(v, s.currency || p.currency, 2);
  const line = (n, text) => (n ? html`<li>${text}</li>` : '');
  const changes = Object.entries(pack.project || {}).filter(([k, v]) => typeof v !== 'object' && p[k] !== v);
  return html`
    <h3>${s.title}</h3>
    <p class="muted">From ${s.source || 'an unnamed file'}${s.made ? `, prepared ${fmtFull(s.made)}` : ''}. It will be added to <b>${p.name}</b>.</p>
    <ul class="plain">
      ${line(s.reports, `${s.reports} daily reports, ${fmtFull(s.from)} to ${fmtFull(s.to)}, ${num(s.personDays)} person-days`)}
      ${line(s.invoices, `${s.invoices} invoices: ${m(s.invoiced)} issued${s.drafts ? `, ${m(s.drafts)} still a draft` : ''}`)}
      ${line(s.payments, `${s.payments} payments received, ${m(s.received)}`)}
      ${line(s.costs, `${s.costs} cost entries, ${m(s.spent)}`)}
      ${line(s.tasks, `${s.tasks} schedule tasks`)}
      ${line(s.team, `${s.team} team members`)}
      ${line(s.rates, `${s.rates} client day rates`)}
      ${line(s.shipments, `${s.shipments} shipments`)}
      ${line(s.contracts, `${s.contracts} contracts`)}
      ${line(s.staff, store.role === 'owner' ? `${s.staff} HR records` : `${s.staff} HR records, left out: only the Owner can import those`)}
    </ul>
    ${changes.length ? html`<p><b>Project settings that change:</b> ${changes.map(([k, v]) => `${SETTING_NAME[k] || k} from ${p[k] ?? 'none'} to ${v}`).join('; ')}.${pack.project.billing ? ' Billing terms are set to those of the pack.' : ''}</p>` : ''}
    ${changes.some(([k]) => k === 'currency') ? html`<p class="bad">The project's currency changes. Invoices and amounts already in this project are not converted, so import into a project that holds no real figures yet.</p>` : ''}
    ${s.notes.length ? html`<details class="setup" open><summary>Notes from the conversion</summary><ul class="plain">${s.notes.map(n => html`<li class="muted">${n}</li>`)}</ul></details>` : ''}
    <div class="actions left">
      ${packFor && packFor !== p.id ? html`<p class="bad">This pack was chosen while "${store.projects.find(x => x.id === packFor)?.name || 'another project'}" was open. Choose it again for ${p.name}, or go back to that project.</p>` : ''}
      <button class="btn primary" data-act="importPack" ${packFor && packFor !== p.id ? 'disabled' : ''}>Import into ${p.name}</button>
      <button class="btn ghost" data-act="dropPack">Cancel</button>
    </div>
    <p class="muted">Importing the same pack again replaces what it added the first time. It does not duplicate.</p>`;
}

const MARKUPS = [['overhead', 'Overhead'], ['contingency', 'Contingency'], ['profit', 'Profit'], ['vat', 'VAT']];

/** Problems the devices reported, for the Admin. */
function diagBody() {
  const list = store.faults.slice(0, 30);
  return html`
    <p class="muted">When something breaks on a phone or computer, it is saved quietly and sent here when that device is online. The person sees nothing. Send this list to whoever maintains Central Hub.</p>
    ${list.length ? html`<table class="table compact">
      <thead><tr><th>When</th><th>Who</th><th>Where</th><th>Problem</th><th class="r">Times</th></tr></thead>
      <tbody>${list.map(f => html`<tr><td class="nowrap">${String(f.at).slice(0, 16).replace('T', ' ')}</td><td>${f.by}</td><td>${f.where} <span class="muted">${f.page}</span></td><td>${f.message}</td><td class="r">${f.count || 1}</td></tr>`)}</tbody>
    </table>
    <div class="actions left"><button class="btn small" data-act="clearFaults">Clear the list</button></div>` : html`<p class="muted">Nothing reported.</p>`}`;
}

const initialsOf = text => String(text || '?').trim().split(/[\s@.]+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
const ROLE_NAME = { office: 'Office', site: 'Site' };

/** The person open on the People tab: the one chosen, else the first. */
const openUser = () => store.users.find(u => u.email === who) || store.users[0] || null;

/** One title, from the one list for everybody. An older free-text title that is not in the list is shown and kept until another is chosen. */
function titleSelect(u) {
  const key = titleOf(u);
  const old = !key && u.title ? u.title : '';
  return html`<select class="emp-job" data-chg="userTitle" data-id="${u.email}" data-fk="ut-${u.email}" aria-label="Title of ${u.email}">
    <option value="" ${key ? '' : 'selected'}>${old ? `${old} (not in the list)` : 'Choose a title…'}</option>
    ${GROUPS.map(g => html`<optgroup label="${g}">${options(TITLES.filter(t => t[2] === g).map(([k, label]) => [k, label]), key || null)}</optgroup>`)}</select>`;
}

/** The pages a person may open, ticked in groups, with a way back to what a role starts with. */
function pageTicks(u) {
  const may = grantableFor(u).map(([k]) => k);
  const have = pagesOf(u);
  const money = MONEY_PAGES.filter(k => have.includes(k));
  return html`
    ${GRANT_GROUPS.map(([g, list]) => {
      const here = list.filter(([k]) => may.includes(k));
      return here.length ? html`<h4 class="tick-group">${g}</h4>${pills(here.map(([k, label]) => html`<label class="check pill"><input type="checkbox" data-chg="userPage" data-id="${u.email}" data-p="${k}" ${have.includes(k) ? 'checked' : ''}> ${label}</label>`))}` : '';
    })}
    ${u.role === 'site' && money.length ? html`<p class="bad">This Site person sees the money of their projects (${money.map(k => PAGE_NAME[k]).join(', ')}). With Costs ticked they also enter costs; with Invoices and documents, drafts only.</p>` : ''}
    <div class="actions left">
      <button class="btn small ghost" type="button" data-act="resetPages" data-id="${u.email}" data-r="site">Site defaults</button>
      <button class="btn small ghost" type="button" data-act="resetPages" data-id="${u.email}" data-r="office">Office defaults</button>
    </div>
    <p class="muted">HR, Payroll, Letters, Company owners and Settings stay yours alone. Home and Discuss are open to everyone.</p>`;
}

function personDetail(u) {
  const s = store.sessions.find(x => x.email === u.email && !x.released);
  return html`
    <section class="card person" id="panel-person">
      <header class="person-head">
        <span class="who-avatar big">${initialsOf(u.name || u.email)}</span>
        <div class="person-id">
          <input class="emp-name" data-chg="userField" data-id="${u.email}" data-f="name" data-fk="un-${u.email}" value="${u.name || ''}" placeholder="Full name" aria-label="Name of ${u.email}">
          <span class="emp-job" title="Set by the position in the Manpower Directory">${positionsOf(personByEmail(store.company?.staff, u.email)).join(', ') || u.title || 'No title'}</span>
          <span class="muted">${u.email}</span>
        </div>
        <button class="btn ghost small" data-act="removeUser" data-id="${u.email}">Remove access</button>
      </header>

      <div class="set-cols">
        <div class="set-box">
          <h3>Role</h3>
          <select data-chg="userRole" data-id="${u.email}" data-fk="ur-${u.email}" aria-label="Role of ${u.email}">${options(ROLES, u.role)}</select>
          <h3>Division <span class="muted">signs in to this one only</span></h3>
          <select data-chg="userDivision" data-id="${u.email}" data-fk="ud-${u.email}" aria-label="Division of ${u.email}">${divisionsOf(u).length ? '' : html`<option value="">Not assigned: cannot sign in</option>`}${options(DIVISIONS, divisionsOf(u)[0] || null)}</select>
          <h3>Signed in</h3>
          ${s ? html`<div class="split"><span class="muted">${describeSession(s)}</span><button class="btn small" data-act="resetSession" data-id="${u.email}" title="Ends that session so this person can sign in on another device">Reset session</button></div>`
            : html`<span class="muted">Not signed in on any device</span>`}
        </div>

        <div class="set-box">
          <h3>Pages this person may open</h3>
          ${rulesOn() ? html`<p>${pagesOf(u).map(k => PAGE_WORD[k] || k).join(', ') || 'None yet'}</p><p class="muted">Set by the access rules (${positionWords(positionOf(u))}, Tier ${tierOf(u)}).</p>
            <div class="actions left"><button class="btn small" type="button" data-act="openRules" data-id="${u.email}">Change in Access rules</button></div>` : pageTicks(u)}
          ${u.role === 'office' ? html`<label class="check"><input type="checkbox" data-chg="userApprover" data-id="${u.email}" ${u.approver ? 'checked' : ''}> May approve and issue client reports</label>` : ''}
          <h3>Projects <span class="muted">${ONE_PROJECT.includes(titleOf(u)) ? `a ${titleLabel(titleOf(u))} is on one only` : 'one or several'}</span></h3>
          ${pills(store.projects.map(p => html`<label class="check pill"><input type="checkbox" data-chg="userProject" data-id="${u.email}" data-p="${p.id}" ${(u.projects || []).includes(p.id) ? 'checked' : ''}> ${p.name}</label>`))}
          ${(u.projects || []).length ? '' : html`<p class="bad">Not on any project: they sign in and see nothing yet.</p>`}
        </div>
      </div>
    </section>`;
}

function peopleTab() {
  const list = store.users;
  const u = openUser();
  return html`
    ${store.requests.length ? html`
      <div class="requests">
        <h3>Waiting for your approval <span class="badge">${store.requests.length}</span></h3>
        <p class="muted">These people signed in but cannot open anything yet. Approve only addresses you recognise.</p>
        <ul class="list">${store.requests.map(r => html`
          <li class="split">
            <span><b>${r.name || r.email}</b> <span class="muted">${r.name ? `${r.email}, ` : ''}asked ${fmtFull(String(r.at || '').slice(0, 10))}</span></span>
            <span class="actions">
              <select class="req-dept" aria-label="Division of ${r.email}"><option value="">Choose division…</option>${options(DIVISIONS, null)}</select>
              <button class="btn small primary" data-act="answer" data-id="${r.email}" data-r="site">Approve as Site</button>
              <button class="btn small" data-act="answer" data-id="${r.email}" data-r="office">Approve as Office</button>
              <button class="btn ghost small" data-act="answer" data-id="${r.email}" data-r="">Decline</button>
            </span>
          </li>`)}</ul>
      </div>` : ''}
    <div class="people-grid">
      <aside class="card people-list">
        <form data-form="user" class="add-person">
          <input type="email" name="email" placeholder="Add: name@gmail.com" required aria-label="Google account email">
          <input name="name" placeholder="Full name" aria-label="Full name">
          <select name="role" aria-label="Role">${options([['site', 'Site'], ['office', 'Office']], 'site')}</select>
          <select name="division" required aria-label="Division"><option value="">Choose division…</option>${options(DIVISIONS, null)}</select>
          <select name="projectId" class="span2" aria-label="Link to a project"><option value="">No project yet</option>${options(store.projects.map(p => [p.id, `Link to ${p.name}`]), null)}</select>
          <button class="btn primary span2">Add person</button>
        </form>
        ${list.length ? html`<p class="muted pad-s">Switch on to link a person to <b>${store.project?.name || 'the open project'}</b>.</p><ul class="who-list">${list.map(x => {
          const live = store.sessions.some(s => s.email === x.email && !s.released);
          const linkedHere = (x.projects || []).includes(store.project?.id);
          return html`<li class="pwho-row ${u && x.email === u.email ? 'on' : ''}"><button type="button" class="pwho" data-act="pickUser" data-id="${x.email}">
            <span class="who-avatar">${initialsOf(x.name || x.email)}</span>
            <span class="who-text"><b>${x.name || x.email}</b><span class="muted">${x.title || x.email}</span></span>
            ${divisionsOf(x).length ? html`<span class="chip ${x.role === 'office' ? 'info' : ''}">${ROLE_NAME[x.role] || x.role}</span>` : html`<span class="chip warn" title="Cannot sign in until a division is chosen">No division</span>`}
            <i class="dot ${live ? 'live' : ''}" title="${live ? 'Signed in now' : 'Not signed in'}"></i>
          </button>
          <label class="switch" title="${linkedHere ? 'Linked to this project. Switch off to unlink' : 'Switch on to link to this project'}"><input type="checkbox" data-chg="userLink" data-id="${x.email}" ${linkedHere ? 'checked' : ''} aria-label="Linked to ${store.project?.name || 'the open project'}"><i></i></label></li>`;
        })}</ul>` : html`<p class="muted pad">Nobody else has access yet. Add the first person above.</p>`}
      </aside>
      ${u ? personDetail(u) : html`<section class="card"><p class="empty">Add a person to give them access.</p></section>`}
    </div>`;
}

// v1.89.0 (Release C step 2): the access-rule helpers live in rules.js, so this page can load when opened
// the demo has nobody who signs in: the Access rules show sample people there
const SAMPLE = [{ email: 'sara@example.com', name: 'Sara (sample)', role: 'office', ranks: ['project_manager'] }, { email: 'abebe@example.com', name: 'Abebe (sample)', role: 'site', ranks: ['site_engineer'] },
  { email: 'hana@example.com', name: 'Hana (sample)', role: 'office', ranks: ['accountant'] }, { email: 'meron@example.com', name: 'Meron (sample)', role: 'office', ranks: ['coordinator'] }];
const people = () => (store.cloud ? store.users : SAMPLE);
const PAGE_WORD = Object.fromEntries(GRANTABLE);
const scopeWords = (scope, id) => scope === 'person' ? (people().find(u => u.email === id)?.name || id)
  : scope === 'pos' ? `a ${positionWords(id)}` : `in ${TIERS.find(t => String(t[0]) === String(id))?.[1].split(' · ')[0] || `Tier ${id}`}`;

/** A change of position or project: what it does to the person's access, asked before it is made. */
function verifyMove(u, patch, what) {
  const next = { ...u, ...patch };
  let extra = '';
  if (rulesOn() && 'ranks' in patch) {
    const now = FEATURES.filter(f => !f.admin).map(f => [f, valueOf(rulesNow(), u, f.key).v, valueOf(rulesNow(), next, f.key).v]).filter(([, a, b]) => a !== b);
    extra = now.length ? `\n\nTheir access changes:\n${now.slice(0, 14).map(([f, a, b]) => `· ${f.label}: ${a || 'none'} → ${b || 'none'}`).join('\n')}` : '\n\nTheir access stays the same.';
    extra += `\nTier: ${tierOf(u)} → ${tierOf(next)}`;
  }
  return confirm(`${what}?${extra}\n\nPress OK to apply, Cancel to leave it as it is.`);
}

/** v0.29.0: the access rules. One level at a time: a tier, a position or a person; each tick is asked first. */
function permsTab() {
  const r = rulesNow(), on = rulesOn(), users = people().filter(u => u.role !== 'owner');
  if (!on) {
    const ch = startChanges(r, users, pagesOf);
    return html`<section class="card" id="panel-perms">
      <div class="toolbar"><h2>Access rules</h2></div>
      <p>The access rules set who <b>sees</b>, who <b>does</b> and who is <b>told</b>, for every feature of Field Report and Central Hub: for a whole tier, a position, or one person. They start from your decisions of 31 October.</p>
      ${ch.length ? html`<p class="bad">Starting them changes the pages of ${ch.length} ${ch.length === 1 ? 'person' : 'people'}:</p>
        <ul class="plain">${ch.map(x => html`<li><b>${x.user.name || x.user.email}</b> (${positionWords(positionOf(x.user))})${x.gain.length ? html` · gets ${x.gain.map(k => PAGE_WORD[k] || k).join(', ')}` : ''}${x.lose.length ? html` · loses ${x.lose.map(k => PAGE_WORD[k] || k).join(', ')}` : ''}</li>`)}</ul>`
        : html`<p class="muted">Nobody's pages change when they start.</p>`}
      <div class="actions left"><button class="btn primary" type="button" data-act="accStart">Start the access rules</button></div>
    </section>`;
  }
  if (accScope === 'grid') return gridView(r, users);   // v1.0.0 (G6)
  const lists = { tier: TIERS.map(([k, w]) => [String(k), w]), pos: POSITIONS.map(p => [p.key, `${p.words} (Tier ${p.tier})`]), person: users.map(u => [u.email, `${u.name || u.email} · ${positionWords(positionOf(u))}`]) };
  const list = lists[accScope];
  if (!list.some(([k]) => k === accPick)) accPick = list[0]?.[0] || '';
  const FROM = { 'set here': 'Set here', tier: 'From the tier', position: 'From the position', start: 'Starting value', admin: 'Admin' };
  const row = f => {
    if (f.admin) return html`<tr><td class="muted">${f.no}</td><td><b>${f.label}</b><br><span class="muted">${f.about}</span></td><td class="c" colspan="3"><span class="chip">Admin and GM only</span></td><td></td></tr>`;
    const { v, from } = accPick ? levelValue(r, accScope, accPick, f.key, people()) : { v: '', from: 'start' };
    const sw = (flag, word) => html`<td class="c"><label class="switch" title="${word}"><input type="checkbox" data-chg="accFlag" data-f="${f.key}" data-fl="${flag}" ${v.includes(flag) ? 'checked' : ''} aria-label="${word}: ${f.label}"><i></i></label></td>`;
    return html`<tr><td class="muted">${f.no}</td><td><b>${f.label}</b><br><span class="muted">${f.about}</span></td>${sw('S', 'Sees')}${sw('D', 'Does')}${sw('N', 'Is told')}
      <td>${from === 'set here' ? html`<button type="button" class="btn small ghost" data-act="accClear" data-f="${f.key}" title="Take this away: it follows the level above again">Set here · undo</button>` : html`<span class="muted">${FROM[from] || from}</span>`}</td></tr>`;
  };
  const table = (app, words) => html`<h3>${words}</h3><div class="table-wrap"><table class="table compact">
    <thead><tr><th>#</th><th>Feature</th><th class="c">Sees</th><th class="c">Does</th><th class="c">Is told</th><th>Comes from</th></tr></thead>
    <tbody>${FEATURES.filter(f => f.app === app).map(row)}</tbody></table></div>`;
  const who = accPick ? reached(r, people(), accScope, accPick, '__none') : [];
  return html`<section class="card" id="panel-perms">
    <div class="toolbar"><h2>Access rules</h2>${tip('The nearest wins: person, then position, then tier. The Admin and the GM have everything.', 'About Access rules')}</div>
    <div class="actions left">
      ${tabStrip([['grid', 'All positions'], ['tier', 'By tier'], ['pos', 'By position'], ['person', 'By person']], accScope, 'accScope')}
      <label>${accScope === 'tier' ? 'Tier' : accScope === 'pos' ? 'Position' : 'Person'} <select data-chg="accPick" aria-label="Which one">${options(list, accPick)}</select></label>
      <span class="muted">${accScope === 'person' ? '' : `${who.length} ${who.length === 1 ? 'person' : 'people'} here`}</span>
      ${accScope === 'pos' ? html`<label>Start from <select data-chg="accCopy" aria-label="Copy every tick from another position"><option value="">another position…</option>${options(POSITIONS.filter(p => p.key !== accPick).map(p => [p.key, p.words]), '')}</select></label>` : ''}
    </div>
    ${accScope === 'person' && accPick ? seeAsBox(r, people().find(u => u.email === accPick)) : ''}
    ${table('fr', 'Field Report (the phone app)')}
    ${table('ch', 'Central Hub (the office app)')}
    <h3>Changes</h3>
    ${(r.log || []).length ? html`<ul class="plain">${r.log.slice(0, 25).map(x => html`<li><span class="muted">${String(x.at).slice(0, 16).replace('T', ' ')}</span> · ${x.by || 'Admin'} · ${x.scope === 'all' ? 'The access rules started' : x.feat === '*' ? html`${scopeWords(x.scope, x.id)} · ${x.to}` : html`${scopeWords(x.scope, x.id)} · ${FEATURES.find(f => f.key === x.feat)?.label || x.feat}: ${x.from || 'none'} → ${x.to || 'none'}`}</li>`)}</ul>` : html`<p class="muted">No changes yet.</p>`}
  </section>`;
}

/** v1.0.0 (owner, G6): every position against every page of CH and FR on one grid. A cell opens that position. */
function gridView(r, users) {
  const pos = POSITIONS.filter(p => p.key !== 'owner');
  const cell = (p, f) => { if (f.admin) return html`<td class="c muted">—</td>`; const { v, from } = levelValue(r, 'pos', p.key, f.key, users); return html`<td class="c acc-cell ${v.includes('S') ? 'on' : ''} ${from === 'set here' ? 'own' : ''}"><button type="button" class="linkish" data-act="accOpen" data-id="${p.key}" title="${f.label} · ${p.words}: ${v || 'none'}">${v || '·'}</button></td>`; };
  const head = app => FEATURES.filter(f => f.app === app).map(f => html`<th class="c acc-h" title="${f.about}">${f.label}</th>`);
  return html`<section class="card" id="panel-perms">
    <div class="toolbar"><h2>Access rules</h2>${tip('A page nobody may see is hidden in Central Hub and Field Report: not in the menu, search, Quick, links or notifications.', 'About Access rules')}<span class="muted">S sees · D does · N is told · bold: set here</span></div>
    <div class="actions left">${tabStrip([['grid', 'All positions'], ['tier', 'By tier'], ['pos', 'By position'], ['person', 'By person']], accScope, 'accScope')}</div>
    <div class="table-wrap"><table class="table compact acc-grid">
      <thead><tr><th>Position</th><th class="c">People</th><th class="c acc-app" colspan="${FEATURES.filter(f => f.app === 'fr').length}">Field Report</th><th class="c acc-app" colspan="${FEATURES.filter(f => f.app === 'ch').length}">Central Hub</th></tr>
        <tr><th></th><th></th>${head('fr')}${head('ch')}</tr></thead>
      <tbody>${pos.map(p => html`<tr><th><button type="button" class="linkish" data-act="accOpen" data-id="${p.key}">${p.words}</button></th><td class="c muted">${users.filter(u => positionOf(u) === p.key).length || ''}</td>${FEATURES.filter(f => f.app === 'fr').map(f => cell(p, f))}${FEATURES.filter(f => f.app === 'ch').map(f => cell(p, f))}</tr>`)}</tbody>
    </table></div>
  </section>`;
}
/** v1.0.0 (G6): See as this person: the pages and rights they get, in CH and in FR, and their projects. */
function seeAsBox(r, u) {
  if (!u) return '';
  const x = seeAs(r, u), projs = (store.projects || []).filter(p => (u.projects || []).includes(p.id)).map(p => p.name || p.code);
  const list = l => l.length ? l.map(f => html`<span class="chip" title="${f.v}">${f.label} · ${f.v}</span>`) : html`<span class="muted">nothing</span>`;
  return html`<div class="note acc-see"><b>See as ${u.name || u.email}</b> (${positionWords(positionOf(u))}, Tier ${tierOf(u)})
    <p><b>Central Hub:</b> ${list(x.ch)}</p><p><b>Field Report:</b> ${list(x.fr)}</p>
    <p class="muted">Hidden from them: ${x.none.join(', ') || 'nothing'}.${projs.length ? ` Projects: ${projs.join(', ')}.` : ''} More projects per person: Allocated Crew.</p></div>`;
}

// Allocated Crew: everyone who works on the projects, one row each, one column per project.
let crewShow = '';        // '' everybody, 'none' on no project, or a project id
let crewApps = null;      // the email whose app ticks are open under their row

const nameKey = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
/**
 * v0.36.4: the sign-in of a directory person: by the account email, else (no email in Employee data) by the same
 * name, when no other directory person has that sign-in as their account. One person, one row.
 */
export function userOf(p, staff, users) {
  const mail = accountOf(p);
  if (mail) return users.find(u => u.email === mail) || null;
  const taken = new Set(staff.map(accountOf).filter(Boolean));
  const same = users.filter(u => !taken.has(u.email) && nameKey(u.name) && nameKey(u.name) === nameKey(p.name));
  return same.length === 1 ? same[0] : null;
}

/** The rows: the directory's people still working (Installation), then sign-ins that have no directory record. */
export function crewRows(staff, users) {
  const rows = staff.filter(p => p.status !== 'left' && p.division !== 'trading').map(p => {
    const user = userOf(p, staff, users);
    return { key: p.id, person: p, user, byName: !!user && !accountOf(p), on: activeProjects(p) };
  });
  const known = new Set(rows.map(x => x.user?.email).filter(Boolean));
  const loose = users.filter(u => !known.has(u.email) && (divisionsOf(u)[0] || 'installation') === 'installation')
    .map(u => ({ key: u.email, person: null, user: u, on: u.projects || [] }));
  return [...rows, ...loose];
}

function crewRow(row, projects) {
  const u = row.user, name = row.person?.name || u?.name || u?.email || 'No name yet';
  const nat = row.person?.nationality || '';
  const sub = [row.person?.title || u?.title || '', nat].filter(Boolean).join(' · ');   // v0.43.0: with the nationality
  const live = projects.map(p => p.id);
  return html`<tr>
    <th scope="row"><b>${name}</b>${sub ? html`<br><span class="muted">${sub}</span>` : ''}${row.person ? '' : html`<br><span class="chip warn" title="Signs in, but has no record under Crew, Employee data">Not in the directory</span>`}${row.byName ? html`<br><span class="muted small" title="Add the sign-in email in Employee data to link them for good">Sign-in matched by name</span>` : ''}</th>
    ${projects.map(p => {
      const on = row.on.includes(p.id);
      const may = !on && u ? mayJoin(u, p.id, live) : { ok: true };
      return html`<td class="c"><input type="checkbox" data-chg="crewOn" data-k="${row.key}" data-p="${p.id}" ${on ? 'checked' : ''} ${may.ok ? '' : 'disabled'} title="${may.ok ? `${on ? 'Take off' : 'Put on'} ${p.name}` : may.reason}" aria-label="${name} on ${p.name}"></td>`;
    })}
    <td class="nowrap">${u ? html`<span class="chip ${u.role === 'office' ? 'info' : ''}">${ROLE_NAME[u.role] || u.role}</span> <button type="button" class="btn small" data-act="crewApps" data-id="${u.email}" aria-expanded="${crewApps === u.email ? 'true' : 'false'}">${crewApps === u.email ? 'Close' : 'Apps'}</button>` : html`<span class="muted">No sign-in</span>`}</td>
  </tr>
  ${u && crewApps === u.email ? html`<tr class="crew-apps"><td colspan="${projects.length + 2}"><b>Apps ${name} may open</b>${pageTicks(u)}</td></tr>` : ''}`;
}

const GM_RE = /\bgm\b|general manager/i;
const tradeOf = x => String(x.person?.title || x.user?.title || '').trim();
const natOf = x => String(x.person?.nationality || '');
const nameOf = x => String(x.person?.name || x.user?.name || x.user?.email || '');

function crewTab(c) {
  if (c.division === 'trading') return html`<section class="card"><p class="empty">Projects belong to Installation. Switch to Installation to allocate the crew.</p></section>`;
  const projects = store.projects;
  // v0.43.0: the GM is not crew; the rest by trade, then nationality, then name
  const all = crewRows(c.company.staff || [], store.cloud ? store.users : []).filter(x => !GM_RE.test(tradeOf(x)) && !(x.user?.ranks || []).includes('general_manager'))
    .sort((a, b) => (tradeOf(a) || '~').localeCompare(tradeOf(b) || '~') || natOf(a).localeCompare(natOf(b)) || nameOf(a).localeCompare(nameOf(b)));
  const rows = all.filter(x => !crewShow || (crewShow === 'none' ? !x.on.length : x.on.includes(crewShow)));
  return html`<section class="card" id="panel-crew">
    <div class="toolbar"><h2>Allocated Crew</h2>${tip('Their place on the team, the Field Report lists and their sign-in follow the ticks. A Project Engineer or Site Engineer is on one project at a time: their other boxes are greyed out. The role and day rate on each project are set on the person\'s record.', 'About Allocated Crew')}<span class="muted">Tick to put a person on a project, untick to take them off.</span></div>
    <div class="actions left"><label>Show <select data-chg="crewShow" aria-label="Who to show">${options([['', `Everybody (${all.length})`], ['none', 'On no project'], ...projects.map(p => [p.id, `On ${p.name}`])], crewShow)}</select></label></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table compact crew-table">
      <thead><tr><th>Person</th>${projects.map(p => html`<th class="c">${p.name}${statusLabel(p) !== statusLabel({}) ? html`<br><span class="muted">${statusLabel(p)}</span>` : ''}</th>`)}<th>Sign-in</th></tr></thead>
      <tbody>${rows.map((x, i) => html`${i === 0 || tradeOf(rows[i - 1]) !== tradeOf(x) ? html`<tr class="crew-group"><th colspan="${projects.length + 2}">${tradeOf(x) || 'No trade'} <span class="muted">${rows.filter(y => tradeOf(y) === tradeOf(x)).length}</span></th></tr>` : ''}${crewRow(x, projects)}`)}</tbody>
    </table></div>` : html`<p class="empty">${all.length ? 'Nobody matches.' : 'Nobody yet. People are added under Crew, Employee data.'}</p>`}
  </section>`;
}

/** v0.69.0 (Phase F2): who approves an expense up to how much. The GM has no limit; 0 = always the GM. */
function limitsBox() {
  const L = approvalLimits(store.global);
  const cell = (rank, cur) => html`<input class="price" type="number" min="0" step="any" data-chg="approvalLimit" data-r="${rank}" data-cur="${cur}" value="${L[rank][cur]}" aria-label="${rank} ${cur}">`;
  return html`<table class="table compact"><thead><tr><th>Approver</th><th class="r">ETB</th><th class="r">USD</th></tr></thead><tbody>
    <tr><td>Site Engineer</td><td class="r">${cell('site_engineer', 'ETB')}</td><td class="r">${cell('site_engineer', 'USD')}</td></tr>
    <tr><td>Project Engineer</td><td class="r">${cell('project_manager', 'ETB')}</td><td class="r">${cell('project_manager', 'USD')}</td></tr>
    <tr><td>GM</td><td class="r muted">No limit</td><td class="r muted">No limit</td></tr></tbody></table>
    <p class="muted">An expense above a person's limit goes to the next one up; 0 means it always goes to the GM. Nobody below the GM approves their own expense.</p>`;
}

function youTab() {
  return html`
    <div class="set-cols">
      ${box('you', 'You', html`
        <p class="muted">Signed in as ${store.user.email}, the Admin.</p>
        <div class="grid2">
          <label>Your name <input data-chg="myProfile" data-f="name" data-fk="me-name" value="${store.profile.name}" placeholder="${store.user.name}"></label>
          <label>Your title <input data-chg="myProfile" data-f="title" data-fk="me-title" value="${store.profile.title}" placeholder="e.g. General Manager"></label>
        </div>
        <p class="muted">Documents you approve are signed "${store.signature}".</p>`, '', 'Only the Admin and the GM can delete records, change settings, open HR and manage people.')}
      ${store.isPrimary ? box('coowners', 'Executive Partners', html`
        ${store.coOwners.length ? html`<ul class="list">${store.coOwners.map(e => html`<li class="split"><span>${e}</span><button class="btn ghost small" data-act="removeCoOwner" data-id="${e}">Remove</button></li>`)}</ul>` : html`<p class="muted">No Executive Partner yet.</p>`}
        <form data-form="coOwner" class="entry">
          <input type="email" name="email" placeholder="partner@gmail.com" required aria-label="Executive Partner's Google account" class="wide">
          <button class="btn primary">Make Executive Partner</button>
        </form>
        ${coOwnerNotice ? html`<p class="${coOwnerBad ? 'bad' : 'ok'}">${coOwnerNotice}</p>` : ''}`, store.coOwners.length || 'None', 'An Executive Partner sees everything in both divisions, including HR and payroll, but cannot add, edit or delete anything, or change settings and permissions. Only you add or remove Executive Partners.') : ''}
      ${box('limits', 'Approval limits', limitsBox(), 'expenses')}
      ${box('rules', 'Database rules', html`
        <p class="muted">The database enforces who may read, change and delete. After an update, paste the rules in the Firebase console: Firestore Database, Rules, then Publish.</p>
        <div class="actions left">
          <button class="btn small" type="button" data-act="copyRules" title="Copies the database access rules, ready to paste into the Firebase console">Copy the access rules</button>
          ${rulesNotice ? html`<span class="muted">${rulesNotice}</span>` : ''}
        </div>`)}
      ${box('admin', 'Move the Admin', html`
        <p class="muted">Use this when you change to a company address. The new address becomes the Admin; this one stays on as an Office user. It cannot be undone from this account, only by the new Admin.</p>
        <form data-form="transferAdmin" class="entry">
          <input type="email" name="email" placeholder="new.address@amistadprefab.com" required aria-label="New Admin address" class="wide">
          <button class="btn danger">Make this address the Admin</button>
        </form>
        ${transferNotice ? html`<p class="bad">${transferNotice}</p>` : ''}`)}
    </div>`;
}

function accessPage(c) {
  if (store.role !== 'owner') return html`<div class="side settings"><section class="card"><p class="empty">Only the Admin manages people and access.</p></section></div>`;
  // the demo has nobody who signs in: only the crew of the directory can be allocated there
  const demo = !store.cloud;
  if (demo && accTab !== 'perms') accTab = 'crew';
  // v1.47.0: People & Access > Pages opens this person's page ticks here (the People tab is no longer in the strip)
  const asked = globalThis.sessionStorage?.getItem('pa-person');
  if (asked && !demo) { globalThis.sessionStorage.removeItem('pa-person'); who = asked; accTab = 'people'; }
  const tabs = demo ? [['crew', 'Allocated Crew'], ['perms', 'Access rules']]
    : [['crew', 'Allocated Crew'], ['perms', 'Access rules'], ['you', 'Approvals and Admin'], ['problems', 'Problems', store.faults.length || 0]];   // v1.47.0: Manpower and People are on People & Access
  return html`<div class="side settings">
    <div class="set-head"><h2>People and access</h2><span class="muted">You and ${plural(store.users.length, 'other')} can sign in</span></div>
    ${projectBar(c, 'The switches link people to')}
    <p class="muted project-bar-sub">People, their sign-in and their pay are in one place: <a href="#directory">Manpower Directory</a>.</p>
    ${tabStrip(tabs, accTab, 'accTab')}
    ${accTab === 'people' ? html`<p class="callout info small">Page ticks of one person. Who has access is ticked in the <a href="#directory">Manpower Directory</a>.</p>` : ''}
    ${demo ? html`<p class="muted">Nobody signs in to the demo, so People is only in the signed-in version. Access rules shows sample people.</p>` : ''}
    ${accTab === 'you' ? youTab() : accTab === 'problems' ? html`<section class="card">${diagBody()}</section>` : accTab === 'crew' ? crewTab(c) : accTab === 'manpower' ? directory.render(c) : accTab === 'perms' ? permsTab() : peopleTab()}
  </div>`;
}

/** The project a page is about, said plainly with a way to change it right there: setting up the wrong project is the easy mistake. */
const projectBar = (c, what) => html`
  <div class="project-bar">
    <span class="project-bar-what">${what}</span>
    <select data-chg="switchProject" aria-label="Project being set up">${options(store.projects.map(x => [x.id, x.name]), c.project.id)}</select>
    <span class="chip ${statusLabel(c.project) === 'Active' ? 'ok' : 'warn'}">${statusLabel(c.project)}</span>
  </div>`;


/** Field Report and import: the connection (three steps) and the data pack, one tab each. */
/** v1.110.0: one page for Field Report and import: a status line, then folding cards in the order of the work. */
function linksPage(c) {
  const { project, ws } = c;
  const fs = fieldsetup.parts(c);
  const fp = fieldprojects.parts();
  const ok = fieldsetup.connected(project);
  const lastReport = (ws.reports || []).filter(r => r.source === 'field' && r.date).map(r => r.date).sort().pop();
  const problem = fieldsetup.lastProblem(project) || fp.lastProblem;
  const cal = companyCalendar(c.global, store.projects);
  const own = ownWeekOf(project, cal);
  const days = own ? project.workDays || [] : cal.workDays;
  const offs = ownOffOf(project, cal).length;
  return html`<div class="side settings links-page">
    ${projectBar(c, 'Field Report and import for')}
    <p class="fr-status" role="status">
      <span class="${ok ? 'ok' : 'bad'}"><b>${ok ? '✓' : '✗'}</b> ${ok ? 'Connected' : 'Not connected'}</span>
      <span>${project.fieldSetupAt ? `Lists sent ${project.fieldSetupAt}` : 'Lists not sent yet'}</span>
      <span>${lastReport ? `Last report ${fmtFull(lastReport)}` : 'No report received yet'}</span>
      <span class="${problem ? 'bad' : 'muted'}">${problem || 'No errors'}</span>
    </p>
    ${fold({ id: 'panel-field', title: '1. Connection', fact: fs.connectFact, first: true }, fs.connect)}
    ${fold({ id: 'panel-people', title: '2. Projects and people', fact: fs.listsFact }, html`${fs.lists}${fp.sync}${fp.why}`)}
    ${fold({ id: 'panel-days', title: '3. Work days and cutoff', fact: `${days.length} days · cutoff 18:00`, info: 'The working week and holidays come from the company calendar and the exceptions of this project. The report times are fixed in the Field Report script.' }, html`
      <p>${project.name} works ${days.map(d => WEEKDAYS[d]).join(', ')}${own ? ' (its own week)' : ' (the company week)'}${offs ? ` · ${offs} own day${offs === 1 ? '' : 's'} off` : ''}.</p>
      <p>Reports: reminders at 17:00, 17:30 and 18:00; cutoff 18:00.</p>
      <div class="actions left"><a class="btn" href="#company">Change in Company details</a></div>`)}
    ${fold({ id: 'panel-drive', title: '4. Drive archive and naming', fact: `date_country_${project.fieldCode || 'code'}_number.pdf`, info: 'A report file is named date, country, project code and report number.' }, fp.tidy)}
    ${fold({ id: 'panel-import', title: '5. Import', fact: pack ? 'A data pack is waiting' : 'Data pack from Excel', force: !!(pack || packNotice) }, html`${importBody(c)}${fs.remove}`)}
    ${fold({ id: 'panel-notify', title: '6. Notifications', fact: 'Per person' }, html`
      <p>In Central Hub: each person chooses in My settings, Notifications I get. In Field Report: Me, Notifications I get.</p>
      <div class="actions left"><a class="btn" href="#mine">Open My settings</a></div>`)}
    ${fold({ id: 'panel-advanced', title: '7. Advanced and maintenance', fact: 'Renumber · script help' }, html`${fp.renumber}${fs.script}${fs.missing}`)}
  </div>`;
}

/** The open project, as four tabs. */
function projectPage(c) {
  const { global: g, project: p, ws } = c;
  const linked = assignedUsers(store.users, p.id).length;
  const t = targetFor(p, c.ws, c.today);
  const reported = t.nonWorking.filter(d => !(p.nonWorking || []).includes(d));
  const tabs = PROJ_TABS.map(([k, label]) => [k, label, k === 'team' ? ws.team.length : 0]);

  const basics = html`
    <div class="set-cols">
      ${box('project', 'The project', html`
        <label>Project name <input data-chg="project" data-f="name" data-fk="pj-name" value="${p.name}"></label>
        <div class="grid2">
          <label>Type of work <select data-chg="ptype" data-fk="pj-type">${options([...typesOf(g), ['__new', 'Add new…']], p.type || 'steel')}</select></label>
          <label title="Contracts, costs and payments to the company are in USD only">Currency <input value="USD" disabled></label>
          <label>Budget <input type="number" min="0" step="any" data-chg="project" data-f="budget" data-fk="pj-budget" value="${p.budget}"></label>
          <label>Contract value <input type="number" min="0" step="any" data-chg="project" data-f="contractValue" data-fk="pj-contract" value="${p.contractValue}"></label>
          <label title="The labour line of the budget: crew and staff pay. Printed on the labour cost sheet (Payments).">Labour budget <input type="number" min="0" step="any" data-chg="project" data-f="labourBudget" data-fk="pj-labour" value="${p.labourBudget || ''}"></label>
        </div>`)}
      ${box('tradebudget', 'Labour budget per trade', tradeBudgetBox(c), `in ${p.payCurrency || p.currency}`, 'Leave a trade empty to keep it on the one labour line. The actual comes from the approved daily reports at the trade\'s day pay (Manpower Directory).')}
    </div>
    <div class="actions left"><button class="btn danger" data-act="deleteProject">Delete this project</button></div>`;

  const site = html`
    <div class="set-cols">
      ${box('deploy', 'Where and what', html`
        <div class="grid2">
          <label>Status <select data-chg="project" data-f="status" data-fk="pj-status">${options(STATUSES, p.status || 'active')}</select></label>
          <label>Site location <input data-chg="project" data-f="location" data-fk="pj-location" maxlength="${LIMITS.location}" value="${p.location || ''}" placeholder="Town, site name, GPS"></label>
          <label>Site map link <input type="url" data-chg="project" data-f="mapLink" data-fk="pj-map" value="${p.mapLink || ''}" placeholder="https://maps.google.com/..."></label>
          <label>Layout or drawings link <input type="url" data-chg="project" data-f="layoutLink" data-fk="pj-layout" value="${p.layoutLink || ''}" placeholder="https://..."></label>
        </div>
        <label>Scope of work <textarea data-chg="project" data-f="scope" data-fk="pj-scope" maxlength="${LIMITS.scope}" rows="4" placeholder="What this project covers">${p.scope || ''}</textarea></label>`, statusLabel(p), 'A project shows for a person only when their email is linked (Team tab) and the project is Active.')}
    </div>`;

  const team = html`
    <div class="set-cols team-cols">
      ${box('team', 'On this project', html`
        ${ws.team.length ? html`<ul class="list">${ws.team.map(m => m.personId ? html`
          <li class="team-row team-linked">
            <span class="tm-name" title="Kept in the directory">${m.name} <span class="chip">Directory</span></span>
            <span>${m.role || ''}</span>
            <span class="muted">${m.contact || ''}</span>
            <span title="${levelLabel(levelOf(m))}">Tier ${levelOf(m).slice(1)}</span>
            <span class="muted">${m.active === false ? 'Off site' : 'On site'}</span>
            <span class="muted nowrap">${(d => (d ? `${d.amount} ${d.currency || p.payCurrency || p.currency} ${d.per === 'day' ? 'Daily' : 'Monthly'}` : dayRateOf(ws, m.id) ? `${dayRateOf(ws, m.id)} ${dayCurOf(ws, m.id) || p.payCurrency || p.currency}` : 'No rate'))(directoryPay(c.company.staff.find(x => x.id === m.personId)))}</span>
            ${store.isAdmin ? html`<span class="nowrap"><button class="btn ghost small" data-act="openPerson" data-pid="${m.personId}">Edit in the directory</button> <button class="btn ghost small" data-act="removeMember" data-id="${m.id}">Remove</button></span>` : html`<span></span>`}
            ${store.isAdmin && otherProjects(p).length ? html`<select data-chg="memberMove" data-id="${m.id}" aria-label="Move ${m.name} to another project"><option value="">Move to…</option>${otherProjects(p).map(x => html`<option value="${x.id}">${x.name}</option>`)}</select>` : ''}${m.wageReview ? html`<span class="chip warn" title="The site typed ${m.wageReview.wage} a day; the trade's daily wage is ${m.wageReview.tradeWage}. Clear it on Payments.">Wage to review</span>` : ''}
          </li>` : html`
          <li class="team-row">
            <input data-chg="member" data-id="${m.id}" data-f="name" data-fk="tm-n-${m.id}" value="${m.name}" placeholder="Name" aria-label="Name">
            <select data-chg="member" data-id="${m.id}" data-f="role" data-what="role" data-fk="tm-r-${m.id}" aria-label="Role of ${m.name}">${chooseGroups(positionGroups(m.role), m.role, 'Role…')}</select>
            <input data-chg="member" data-id="${m.id}" data-f="contact" data-fk="tm-c-${m.id}" value="${m.contact || ''}" placeholder="Email or phone" aria-label="Contact of ${m.name}">
            <select data-chg="member" data-id="${m.id}" data-f="level" data-fk="tm-l-${m.id}" aria-label="Evaluation tier of ${m.name}" title="Decides who evaluates this person: the tier above">${options(SHORT_TIERS, levelOf(m))}</select>
            <label class="check" title="Untick when the person leaves this project"><input type="checkbox" data-chg="memberActive" data-id="${m.id}" ${m.active === false ? '' : 'checked'}> On site</label>
            <input class="price" type="number" min="0" step="any" data-chg="memberRate" data-id="${m.id}" data-fk="mr-${m.id}" value="${dayRateOf(ws, m.id) || ''}" placeholder="Day rate" title="Day rate in ${p.payCurrency || p.currency}" aria-label="Day rate of ${m.name}">
            <button class="btn ghost small" data-act="removeMember" data-id="${m.id}">Remove</button>
            ${store.isAdmin && otherProjects(p).length ? html`<select data-chg="memberMove" data-id="${m.id}" aria-label="Move ${m.name} to another project"><option value="">Move to…</option>${otherProjects(p).map(x => html`<option value="${x.id}">${x.name}</option>`)}</select>` : ''}${m.wageReview ? html`<span class="chip warn" title="The site typed ${m.wageReview.wage} a day; the trade's daily wage is ${m.wageReview.tradeWage}. Clear it on Payments.">Wage to review</span>` : ''}
          </li>`)}</ul>
          <p class="muted">People marked Directory are changed in the Manpower Directory, their pay too (rate, ETB or USD, Daily or Monthly). Only people not in the directory have a day rate here, in ETB or USD on Payments.</p>` : html`<p class="muted">Add the people working on this project to assign tasks and follow-ups.</p>`}
        ${store.isAdmin && c.company.staff.some(x => x.status !== 'left' && !assignmentOf(x, p.id)) ? html`<form data-form="fromDirectory" class="entry">
          <select name="personId" aria-label="Person from the directory">${options(c.company.staff.filter(x => x.status !== 'left' && !assignmentOf(x, p.id)).map(x => [x.id, x.title ? `${x.name}, ${x.title}` : x.name]), null)}</select>
          <select name="role" aria-label="Role here"><option value="">Role: same as their job</option>${groupOptions(positionGroups(), null)}</select>
          <input name="dayRate" type="number" min="0" step="any" placeholder="Day rate" aria-label="Day rate" class="amount">
          <button class="btn primary">Add from the directory</button></form>` : ''}
        ${store.isAdmin && unlinked(ws.team).length ? html`<p class="muted">${unlinked(ws.team).length} on this team ${unlinked(ws.team).length === 1 ? 'is' : 'are'} not in the directory. <a href="#hr">Add them under Crew, Employee data</a>.</p>` : ''}
        <form data-form="member" class="entry"><span class="muted">Not in the directory, for example a casual worker:</span>
          <input name="name" placeholder="Name" required aria-label="Name" class="wide">
          <select name="role" aria-label="Role"><option value="">Role…</option>${groupOptions(positionGroups(), null)}</select>
          <input name="contact" placeholder="Email or phone" aria-label="Email or phone" class="wide">
          <select name="level" aria-label="Evaluation tier">${options([['crew', 'Tier by role'], ...SHORT_TIERS], 'crew')}</select>
          <button class="btn">Add</button>
        </form>`)}
      ${box('linked', 'Who can open this project', html`
        ${linked ? '' : html`<p class="bad">Nobody is linked yet. Until someone is, only the Admin and managers can work on it in Field Report.</p>`}
        ${store.users.length ? html`<ul class="list">${store.users.map(u => html`
          <li class="split">
            <span><b>${u.name || u.email}</b> <span class="muted">${ROLE_NAME[u.role] || u.role}${titleOf(u) ? `, ${titleLabel(titleOf(u))}` : ''}</span></span>
            <label class="check"><input type="checkbox" data-chg="userProject" data-id="${u.email}" data-p="${p.id}" ${(u.projects || []).includes(p.id) ? 'checked' : ''}> Linked</label>
          </li>`)}</ul>` : html`<p class="muted">Nobody else has access yet. Add people in the <a href="#directory">Manpower Directory</a>.</p>`}`)}
    </div>`;

  return html`<div class="side settings">
    ${projectBar(c, 'Setting up')}
    <p class="muted project-bar-sub">${plural(linked, 'person', 'people')} linked. ${p.currency}. Everything on this page is for this project only.</p>
    ${tabStrip(tabs, projTab, 'projTab')}
    ${projTab === 'site' ? site : projTab === 'team' ? team : basics}
  </div>`;
}

/** Choose your apps: every app as a tile, grouped like the menu, switched on or off for the whole company. */
function appsPage(c) {
  const g = c.global;
  // v1.22.2: in Trading only the apps of the Trading menu (no projects, site or Field Report features)
  const groups = inTrading() ? APPS.map(grp => ({ ...grp, apps: grp.apps.filter(a => pagesIn('trading').includes(a.page)) })).filter(grp => grp.apps.length) : APPS;
  const all = groups.flatMap(x => x.apps);
  const on = all.filter(a => appOn(g, a.page)).length;
  return html`
    <div class="side settings">
      <section class="apps-hero">
        <h2>Choose your apps</h2>
        <p>Switch on what Amistad uses. A page or Field Report feature that is off disappears for everyone (phones within seconds); nothing is deleted, and it comes back when you switch it on again. Access rules still apply on top.</p>
        <div class="actions left">
          ${chipText(`${on} of ${all.length} apps on`)}
          ${on < all.length ? html`<button class="btn small" data-act="appsAll">Switch all on</button>` : ''}
        </div>
      </section>
      ${groups.map((grp, i) => fold({ id: `panel-apps-${i + 1}`, key: `apps:${grp.group}`, title: grp.group, fact: `${grp.apps.filter(a => appOn(g, a.page)).length} of ${grp.apps.length} on`, info: grp.about, first: i === 0 }, html`
          <div class="apps-grid">${grp.apps.map(a => {
            const live = appOn(g, a.page);
            return html`
              <button type="button" class="app-tile ${live ? 'on' : 'off'}" data-act="app" data-p="${a.page}" aria-pressed="${live ? 'true' : 'false'}" ${a.fixed ? html`disabled title="Always on: every project needs it"` : html`title="${live ? 'Click to switch off' : 'Click to switch on'}"`}>
                <span class="app-icon">${icon(MARKS[a.page] ? a.page : 'apps')}</span>
                <span class="app-text"><b>${a.name}</b><span class="muted">${a.does}</span></span>
                <span class="app-state">${a.fixed ? 'Always on' : live ? 'On' : 'Off'}</span>
              </button>`;
          })}</div>
        `))}
      <p class="muted">Who may open each app is set under People and access.${inTrading() ? ' Installation apps are set from Installation.' : ' Pages a single project does not need are switched off under This project.'}</p>
    </div>`;
}
/** v0.25.0: save the company calendar and write it on every project (each keeps its own week and days off). */
function saveCalendar(fn) {
  const old = companyCalendar(store.global, store.projects);
  const cal = structuredClone(old);
  fn(cal);
  store.updateGlobal(g => { g.calendar = cal; });
  for (const p of store.projects) store.patchProject(p.id, projectPatch(p, old, cal));
}
/** One project's exceptions: its own working week, its own days off. */
function saveOwn(id, change) {
  const p = store.projects.find(x => x.id === id);
  if (!p) return;
  const cal = companyCalendar(store.global, store.projects);
  if (!store.global.calendar) store.updateGlobal(g => { g.calendar = cal; });
  store.patchProject(id, projectPatch(p, cal, cal, change));
}
/** The company calendar (Admin settings, Company): the week, the holidays, and each project's exceptions. */
function calendarPanel(c) {
  const cal = companyCalendar(c.global, store.projects);
  const p = store.projects.find(x => x.id === calFor) || c.project;
  const t = p.id === c.project.id ? targetFor(p, c.ws, c.today) : null;
  const own = ownWeekOf(p, cal);
  return html`
    <h4>Working week</h4>
    ${pills(WEEKDAYS.map((d, i) => html`<label class="check pill"><input type="checkbox" data-chg="calWeekday" data-d="${i}" ${cal.workDays.includes(i) ? 'checked' : ''}> ${d}</label>`))}
    <label>Public holidays and days nobody works, one date per line (YYYY-MM-DD)
      <textarea data-chg="calHolidays" data-fk="cal-hol" rows="4" placeholder="2026-11-12">${cal.holidays.join('\n')}</textarea></label>
    <h4>Exceptions of one project</h4>
    <label>Project <select data-chg="calProject" data-fk="cal-p">${options(store.projects.map(x => [x.id, x.name]), p.id)}</select></label>
    <label class="check"><input type="checkbox" data-chg="calOwnWeek" data-p="${p.id}" ${own ? 'checked' : ''}> Its own working week</label>
    ${own ? pills(WEEKDAYS.map((d, i) => html`<label class="check pill"><input type="checkbox" data-chg="calOwnDay" data-p="${p.id}" data-d="${i}" ${(p.workDays || []).includes(i) ? 'checked' : ''}> ${d}</label>`)) : ''}
    <label>Its own days off, one date per line
      <textarea data-chg="calOwnOff" data-p="${p.id}" data-fk="cal-own-${p.id}" rows="3" placeholder="2026-11-20">${ownOffOf(p, cal).join('\n')}</textarea></label>
    ${t ? (t.targetDate ? html`<p>Target date of ${p.name}: <b>${fmtFull(t.targetDate)}</b>, ${t.plannedWorkingDays} planned working days, ${t.workingDaysLeft} left. Each day off moves it one working day later.</p>` : html`<p class="muted">The target date of ${p.name} appears once its schedule has tasks.</p>`) : html`<p class="muted">Open ${p.name} to see its target date here.</p>`}`;
}
const chipText = text => html`<span class="chip ok">${text}</span>`;

export function render(c) {
  const want = takePanel(); if (want) projTab = want;   // v1.89.0: Setup's "Do this" opens the right tab
  if (getSection() === 'mine' || !store.isAdmin) return html`${nav()}${minePage()}`;
  if (getSection() === 'apps' || (inTrading() && INSTALL_SETTINGS.includes(getSection()))) return html`${nav()}${appsPage(c)}`;
  if (getSection() === 'prices') return html`${nav()}${projectPage(c)}`;
  if (getSection() === 'access') return html`${nav()}${accessPage(c)}`;
  if (getSection() === 'links') return html`${nav()}${linksPage(c)}`;
  if (getSection() === 'bin') return html`${nav()}${binPage(c)}`;
  const { global: g, project: p } = c;
  const co = g.company || {};

  return html`
    ${nav()}
    <div class="side settings">
    ${panel('company', 'Company letterhead', co.name || 'Name, address, bank details and logo for printed documents', () => html`
        <div class="form">
          <label>Company name <input data-chg="company" data-f="name" data-fk="co-name" value="${co.name || ''}"></label>
          <label>Address <textarea data-chg="company" data-f="address" data-fk="co-addr" rows="2">${co.address || ''}</textarea></label>
          <div class="grid2">
            <label>Phone <input data-chg="company" data-f="phone" data-fk="co-phone" value="${co.phone || ''}"></label>
            <label>Email <input data-chg="company" data-f="email" data-fk="co-email" value="${co.email || ''}"></label>
          </div>
          <label>Tax ID <input data-chg="company" data-f="taxId" data-fk="co-tax" value="${co.taxId || ''}"></label>
          <label>Bank details for invoices <textarea data-chg="company" data-f="bank" data-fk="co-bank" rows="3">${co.bank || ''}</textarea></label>
          <label>Logo <input type="file" accept="image/*" data-chg="logo"></label>
          ${co.logo ? html`<div class="split"><img class="logo-preview" src="${co.logo}" alt="Company logo"><button class="btn ghost small" data-act="removeLogo">Remove logo</button></div>` : ''}
          ${store.isAdmin ? html`<label>Company stamp (PNG with a clear background) <input type="file" accept="image/png" data-chg="stampPng"></label>
          ${stampPng() ? html`<div class="split"><img class="logo-preview" src="${stampPng()}" alt="Company stamp"><button class="btn ghost small" data-act="removeStamp">Remove stamp</button></div>` : ''}
          <p class="muted">The Admin and Office people see it and may add it, with their own signature, to letters, invoices, quotations, purchase orders, client reports and payslips; every use is logged below.</p>
          ${sealUses()}` : ''}
        </div>`, 'Printed at the top of every invoice, quotation, purchase order and report. Shared by all projects.')}

    ${inTrading() ? '' : panel('calendar', 'Company calendar', 'The working week and holidays of every project', () => calendarPanel(c), 'Every project works this week and stops on these holidays, unless it has exceptions of its own. The schedule, the target date, pay and the calendar sent to Field Report all use it.')}

    ${panel('fx', 'Currency', 'USD; staff pay in USD or ETB', () => html`
        ${(() => {
          const left = [...foreignSummary(g, store.projects, store.company), ...((store.ws?.ledger || []).some(e => isForeign(e.currency)) ? [`Costs of ${p.name} in another currency`] : [])];
          return left.length ? html`<div class="card"><b>Still in other currencies</b>
            <ul>${left.map(r => html`<li>${r}</li>`)}</ul>
            <p class="muted">Each record is converted to USD at the rate saved on it; one with no rate of its own uses the rate below. The original amount and currency stay in a note on each record. Export a backup first (Backup, Export JSON).</p>
            <div class="grid2">${Object.entries(g.fx.rates).filter(([k]) => k !== 'USD').map(([k, v]) => html`
              <label>${k} per 1 USD <input type="number" min="0" step="any" data-chg="fx" data-k="${k}" data-fk="fx-${k}" value="${v}"></label>`)}</div>
            ${store.isAdmin && !store.readOnly ? html`<button class="btn" data-act="planCurrencies">Show the list of changes</button>` : ''}
            ${fxPlan ? html`<div class="fx-plan"><h4>What converting changes (${fxPlan.length})</h4>
              <ul class="plain">${fxPlan.map(x => html`<li>${x.text}</li>`)}</ul>
              <p class="muted">Nothing is saved until you press Convert.</p>
              <button class="btn primary" data-act="convertCurrencies">Convert these to USD</button> <button class="btn ghost" data-act="closePlan">Cancel</button></div>` : ''}
          </div>` : html`<p class="ok">Everything is in USD, and staff pay in USD or ETB.</p>`;
        })()}
        ${fxNotice ? html`<p class="ok">${fxNotice}</p>` : ''}`, 'Contracts, costs, invoices and payments to the company are in USD only. Staff pay is in USD or ETB, chosen per person in their HR agreement (and for day rates, on Payments). Each ETB pay keeps its own ETB-to-USD rate, typed with that pay.')}

    ${panel('monthly', 'Paid monthly', 'By tier: Tiers 1, 2, 3 and 5 monthly (Payroll), Tier 4 by the day (Payments)', () => html`
        <p class="muted">The tier of a person's positions decides how they are paid; set positions in the Manpower Directory.</p>`)}
    </div>`;
}

/** v0.26.0: what has been in the recycle bin too long is erased when the Admin opens Settings. */
export function onEnter() { purgeOld(); }

export const actions = {
  ...npActions,   // v1.109.0
  async signerSig() { await openPad('Checked by: your signature'); store.notify(); },   // v1.95.0
  ...binActions,
  ...fieldsetup.actions,
  /** Edit in the directory: the person's record in Crew, Employee data, on its Projects tab. */
  openPerson(el) { focusPerson(el.dataset.pid, 'projects'); location.hash = '#hr'; },
  ...fieldprojects.actions,
  ...fieldusers.actions,
  mpTable: (...a) => directory.actions.mpTable(...a), mpAdd: (...a) => directory.actions.mpAdd(...a), mpEdit: (...a) => directory.actions.mpEdit(...a), mpData: (...a) => directory.actions.mpData(...a), mpRemove: (...a) => directory.actions.mpRemove(...a), mpForms: (...a) => directory.actions.mpForms(...a), mpDropPos: (...a) => directory.actions.mpDropPos(...a), mpFromTeam: (...a) => directory.actions.mpFromTeam(...a),
  dropPack() { pack = null; packNotice = ''; },
  projTab(el) { projTab = el.dataset.t; },
  accTab(el) { accTab = el.dataset.t; },
  accScope(el) { accScope = el.dataset.t; accPick = ''; },
  accOpen(el) { accScope = 'pos'; accPick = el.dataset.id; },   // v1.0.0 (G6): a cell of the grid opens its position
  openRules(el) { accTab = 'perms'; accScope = 'person'; accPick = el.dataset.id; },
  /** Start the access rules: every person's pages follow them from now on. */
  accStart() {
    const ch = startChanges(rulesNow(), people(), pagesOf);
    if (!confirm(`Start the access rules?\n\n${ch.length ? `The pages of ${ch.length} ${ch.length === 1 ? 'person' : 'people'} change, as listed.` : 'Nobody\'s pages change.'} From now on, access is set here.\n\nPress OK to start, Cancel to wait.`)) return;
    store.updateGlobal(g => { g.access = { ...blank(), ...(g.access || {}), started: new Date().toISOString(), log: [{ at: new Date().toISOString(), by: store.user?.name || 'Admin', scope: 'all', id: '', feat: 'start', from: '', to: 'started' }] }; });
    const n = syncPages();
    sendRules();
    tell(`✓ The access rules are on. ${n} ${n === 1 ? 'person' : 'people'} updated.`);
  },
  // v0.24.0: My settings
  setTheme(el) { try { localStorage.setItem('sf:theme', el.dataset.t); } catch { /* this visit only */ } globalThis.applyTheme?.(); },
  async askNotify() { try { await Notification.requestPermission(); } catch { /* the browser says no */ } store.notify(); },
  signOutHere() { store.signOut(); },
  pickUser(el) { who = el.dataset.id; },
  /** From the Permissions table: open the person on the People tab. */
  openUser(el) { who = el.dataset.id; accTab = 'people'; },
  crewApps(el) { crewApps = crewApps === el.dataset.id ? null : el.dataset.id; },
  /** Put a person back on what a role starts with (they keep their role). */
  resetPages(el) {
    const u = store.users.find(x => x.email === el.dataset.id);
    if (!u) return;
    const want = defaultPages({ ...u, role: el.dataset.r });
    store.setUser(u.email, { pages: grantableFor(u).map(([k]) => k).filter(k => want.includes(k)), pagesV: 2 });
    tell(`✓ ${u.name || u.email} now opens the ${el.dataset.r === 'site' ? 'Site' : 'Office'} pages.`);
  },
  /** Switch one app on or off for the whole company. */
  app(el) {
    const page = el.dataset.p;
    const both = [page, TWINS[page]].filter(Boolean);   // v1.44.0: Discuss switches in both apps at once
    store.updateGlobal(g => {
      const turnOff = appOn(g, page);
      const off = (g.appsOff || []).filter(k => !both.includes(k));
      if (turnOff) off.push(...both);
      g.appsOff = off;
    });
    if (both.some(k => k.startsWith('fr_'))) store.setFieldFeatures(frOff(store.global));   // v1.14.0: the phones follow within seconds
  },
  appsAll() { store.updateGlobal(g => { g.appsOff = []; }); store.setFieldFeatures([]); },
  async copyRules() {
    try {
      const res = await fetch('firestore.rules', { cache: 'no-store' });
      if (!res.ok) throw new Error('the rules file is not in this copy of Central Hub. Upload firestore.rules to the central-hub repository on GitHub with the other files, or open the file in the Central Hub folder on your computer and copy its text');
      await navigator.clipboard.writeText(await res.text());
      rulesNotice = 'Rules copied. In the Firebase console open Firestore Database, Rules, select everything, paste, and click Publish.';
    } catch (err) {
      rulesNotice = `Not copied: ${err.message}.`;
    }
    store.notify();
  },
  /** Merge the chosen pack into the open project, its settings, and the company records. */
  importPack(el, c) {
    if (!pack) return;
    if (packFor && packFor !== c.project.id) { alert('This pack was chosen for another project. Choose it again here.'); return; }
    const title = pack.title || 'data pack';
    if (!confirm(`Import "${title}" into ${c.project.name}?`)) return;
    let count = { added: 0, replaced: 0 };
    const tally = r => { count = { added: count.added + r.added, replaced: count.replaced + r.replaced }; };
    const chosen = pack;
    store.updateProject(p => applyToProject(p, chosen));
    store.update(ws => tally(applyToWorkspace(ws, chosen)));
    if (chosen.company) store.updateCompany(co => tally(applyToCompany(co, chosen, c.project.id, store.role === 'owner' ? [] : OWNER_SECTIONS)));
    pack = null;
    packBad = false;
    packNotice = `"${title}" imported: ${count.added} records added${count.replaced ? `, ${count.replaced} replaced` : ''}. Check Daily report, Costs, and Invoices and documents.`;
  },
  /** Approve (as Site or Office) or decline someone who asked to come in. */
  answer(el) {
    const as = el.dataset.r;
    if (!as && !confirm(`Decline ${el.dataset.id}? They can ask again by signing in.`)) return;
    const division = el.closest('li')?.querySelector('.req-dept')?.value || '';
    if (as && !division) { alert('Choose the division (Installation or Trading) first. Nobody is approved without one.'); return; }
    store.answerRequest(el.dataset.id, as, division);
  },
  clearFaults() { if (confirm('Clear the list of reported problems?')) store.clearFaults(); },
  /** End someone's session, for example when their phone is lost, so they can sign in on another device. */
  resetSession(el) { if (confirm(`End the session of ${el.dataset.id}? They are signed out on that device and can sign in on another.`)) store.resetSession(el.dataset.id); },
  /** Everything in another currency to USD, at today's table: every project, the company records, then the shared settings. */
  /** v0.25.0: the list of every record that would change, worked out without saving anything. */
  async planCurrencies(el, c) {
    if (!store.isAdmin) return;
    const fx = store.global.fx, on = c.today, list = [];
    for (const p of [...store.projects]) list.push(...convertProject(p, await store.readOther(p.id), fx, on).changes);
    list.push(...convertCompany(store.company, fx, on).changes, ...convertGlobal(store.global, on).changes);
    fxPlan = list.map(x => (typeof x === 'string' ? { text: x } : x));
    fxNotice = fxPlan.length ? '' : 'Nothing to convert.';
    store.notify();
  },
  closePlan() { fxPlan = null; },
  async convertCurrencies(el, c) {
    if (!store.isAdmin || store.readOnly || !fxPlan) return;
    if (!confirm(`Convert the ${fxPlan.length} items on the list to USD?\n\nThe original amount and currency stay in a note on each record. Export a backup first if you have not.`)) return;
    fxPlan = null;
    const fx = structuredClone(store.global.fx), on = c.today;
    let n = 0;
    for (const p of [...store.projects]) {
      let next = null;
      await store.updateOther(p.id, ws => { const r = convertProject(p, ws, fx, on); n += r.changes.length; next = r.project; Object.assign(ws, r.ws); });
      if (next && next !== p) store.patchProject(p.id, { currency: next.currency, budget: next.budget, labourBudget: next.labourBudget, contractValue: next.contractValue, fxFrom: next.fxFrom, ...(next.payCurrency ? { payCurrency: next.payCurrency } : {}) });
    }
    const co = convertCompany(store.company, fx, on);
    if (co.changes.length) store.updateCompany(x => Object.assign(x, co.sections));
    const gl = convertGlobal(store.global, on);
    store.updateGlobal(g => { g.fx = gl.global.fx; g.regions = gl.global.regions; g.prices = gl.global.prices; });
    fxNotice = `Converted to USD: ${n + co.changes.length + gl.changes.length} item${n + co.changes.length + gl.changes.length === 1 ? '' : 's'}. Staff pay stays in USD or ETB.`;
    store.notify();
  },
  removeCoOwner(el) {
    if (!confirm(`Remove ${el.dataset.id} as an Executive Partner? They can no longer sign in to see everything.`)) return;
    store.removeCoOwner(el.dataset.id).catch(err => { coOwnerNotice = err.message; coOwnerBad = true; store.notify(); });
  },
  removeUser(el) { if (confirm(`Remove access for ${el.dataset.id}?`)) store.removeUser(el.dataset.id); },
  removeLogo() { store.updateGlobal(g => { g.company = { ...g.company, logo: '' }; }); },
  removeStamp() {
    if (!store.isAdmin || !confirm('Remove the company stamp? Documents can no longer have it until a new one is added.')) return;
    store.updateCompany(co => { co.seals = (co.seals || []).filter(s => s.id !== 'stamp'); });
  },
  /** Take someone off this project's team. A person from the directory keeps their record there; only this project is taken off it. */
  removeMember(el, c) {
    const id = el.dataset.id;
    const m = c.ws.team.find(x => x.id === id);
    if (!m || !confirm(`Remove ${m.name || 'this person'} from the team of ${c.project.name}?${m.personId ? ' Their record in the directory stays.' : ''}`)) return;
    const person = m.personId && c.company.staff.find(x => x.id === m.personId);
    if (person) {
      store.updateCompany(co => { const x = co.staff.find(y => y.id === person.id); if (x) x.assignments = (x.assignments || []).filter(a => a.projectId !== c.project.id); });
      // their sign-in is unlinked from the project too, as when HR takes them off it
      const u = store.users.find(x => x.email === accountOf(person));
      if (u) store.setUser(u.email, { projects: (u.projects || []).filter(id => id !== c.project.id) });
    }
    store.update(ws => {
      ws.team = ws.team.filter(m => m.id !== id);
      for (const t of ws.tasks) if (t.assigneeId === id) t.assigneeId = '';
    });
  },
  deleteProject(el, c) {
    if (store.projects.length < 2) { alert('This is the only project, so it cannot be deleted.'); return; }
    if (confirm(`Delete "${c.project.name}" with its reports, schedule, costs and estimate?\n\nIt goes to the recycle bin (Admin settings). Restore it from there if you change your mind.`)) {
      store.removeProject(c.project.id);
    }
  },
};

export const changes = {
  /** v0.69.0: an approval limit (Admin). */
  approvalLimit(el) {
    const v = Math.max(0, +el.value || 0), r = el.dataset.r, cur = el.dataset.cur;
    store.updateGlobal(g => { g.approvalLimits = { ...(g.approvalLimits || {}), [r]: { ...((g.approvalLimits || {})[r] || {}), [cur]: v } }; });
  },
  /** v0.63.0: a trade's budget in man-days or money; both empty = off the per-trade list. */
  tradeBudget(el) {
    const t = el.dataset.t, f = el.dataset.f, v = Math.max(0, +el.value || 0);
    store.updateProject(p => {
      const all = { ...(p.tradeBudgets || {}) }, one = { ...(all[t] || {}), [f]: v };
      if (!one.days && !one.amount) delete all[t]; else all[t] = one;
      p.tradeBudgets = all;
    });
  },
  tradeAdd(el) {
    const t = el.value;
    if (t) store.updateProject(p => { p.tradeBudgets = { ...(p.tradeBudgets || {}), [t]: { days: 0, amount: 0, ...((p.tradeBudgets || {})[t] || {}) } }; });
  },
  ...binChanges,
  ...fieldsetup.changes,
  ...fieldprojects.changes,
  ...fieldusers.changes,
  mpFilt: (...a) => directory.changes.mpFilt(...a), mpAddPos: (...a) => directory.changes.mpAddPos(...a), mpTitle: (...a) => directory.changes.mpTitle(...a), mpProject: (...a) => directory.changes.mpProject(...a),
  /** Read the chosen file and show what is in it. Nothing is saved here. */
  async pack(el) {
    const file = el.files[0];
    if (!file) return;
    try {
      pack = checkPack(JSON.parse(await file.text()));
      packFor = store.project?.id || '';
      packNotice = '';
    } catch (err) {
      pack = null;
      packBad = true;
      packNotice = err instanceof SyntaxError ? 'This file could not be read as a data pack.' : err.message;
    }
    store.notify();
  },
  /** Change the project that the Settings pages are about. */
  switchProject(el) { store.switchTo(el.value); },
  userRole(el) {
    const u = store.users.find(x => x.email === el.dataset.id);
    if (!u || !confirm(`Make ${u.name || u.email} ${ROLE_NAME[el.value] || el.value} (was ${ROLE_NAME[u.role] || u.role})?\n\nPress OK to apply, Cancel to leave it as it is.`)) { store.notify(); return; }
    store.setUser(el.dataset.id, { role: el.value });
    syncPages([{ ...u, role: el.value }]); sendRules();
  },
  /** One title, which is also the person's one rank for evaluations. */
  userTitle(el) {
    const u = store.users.find(x => x.email === el.dataset.id);
    const ok = el.value ? mayTake(u, el.value, store.projects.map(x => x.id)) : { ok: confirm('Clear this person\'s title?') };
    if (!ok.ok) { if (ok.reason) tell(`✗ ${ok.reason}`); store.notify(); return; }
    const patch = titlePatch(el.value);
    if (el.value && !verifyMove(u, patch, `Make ${u.name || u.email} a ${titleLabel(el.value)} (was ${titleLabel(titleOf(u)) || 'no title'})`)) { store.notify(); return; }
    store.setUser(el.dataset.id, patch);
    syncPages([{ ...u, ...patch }]); sendRules();
  },
  /** Switch a person on or off the open project: on puts the project in their list, off takes it out. */
  userLink(el) {
    const u = store.users.find(x => x.email === el.dataset.id);
    const project = store.project;
    if (!u || !project) return;
    const live = store.projects.map(x => x.id);
    const projects = (u.projects || []).filter(id => id !== project.id && live.includes(id));   // a deleted project is dropped from the list
    if (el.checked) {
      const may = mayJoin(u, project.id, live);
      if (!may.ok) { tell(`✗ ${may.reason}`); store.notify(); return; }
      projects.push(project.id);
    }
    if (!verifyMove(u, {}, `${el.checked ? 'Put' : 'Take'} ${u.name || u.email} ${el.checked ? 'on' : 'off'} ${project.name}`)) { store.notify(); return; }
    store.setUser(u.email, { projects });
    tell(`${el.checked ? '✓ Linked' : '✓ Unlinked'} ${u.name || u.email} ${el.checked ? 'to' : 'from'} ${project.name}.`);
  },
  /** The one division a person signs in to (Installation or Trading). */
  userDivision(el) {
    const u = store.users.find(x => x.email === el.dataset.id);
    const next = { ...u, divisions: [el.value] };
    store.setUser(el.dataset.id, { divisions: [el.value], ...(Array.isArray(u?.pages) ? { pages: u.pages.filter(p => grantableFor(next).some(([k]) => k === p)) } : {}) });
  },
  /** The dates nobody works on the open project, one per line. */
  nonWorking(el) { store.updateProject(p => { p.nonWorking = parseDates(el.value); }); },
  /** Open a person's directory record, on its Projects tab. */
  /** v0.28.0: move a team member to another project; a directory person's assignments follow. */
  async memberMove(el, c) {
    const to = store.projects.find(x => x.id === el.value), from = c.project, m = c.ws.team.find(x => x.id === el.dataset.id);
    if (!to || !m || !store.isAdmin) return;
    if (!confirm(`Move ${m.name} from ${from.name} to ${to.name}?\n\nThey leave this project's attendance list (their records here stay) and join ${to.name} with the same day rate.`)) { el.value = ''; return; }
    const at = new Date().toISOString();
    let moved = null;
    const keep = structuredClone(c.ws);
    await store.updateOther(to.id, ws => { moved = transferMember(keep, ws, m.id, () => uid('m'), at, from.name); });
    store.update(ws => { const x = ws.team.find(y => y.id === m.id); if (x) x.active = false; });
    if (m.personId) {
      store.updateCompany(co => {
        const x = (co.staff || []).find(y => y.id === m.personId);
        if (!x) return;
        const old = assignmentOf(x, from.id) || {};
        x.assignments = [...(x.assignments || []).filter(a => a.projectId !== from.id && a.projectId !== to.id), { ...old, projectId: from.id, active: false }, { projectId: to.id, role: old.role || m.role || '', dayRate: dayRateOf(c.ws, m.id), active: true }];
      });
    }
    tell(moved ? `✓ ${m.name} moved to ${to.name}.` : `✗ ${m.name} could not be moved.`);
  },
  memberActive(el) { store.update(ws => { const m = ws.team.find(x => x.id === el.dataset.id); if (m) m.active = el.checked; }); },
  /** The activity types of the open project, one per line. */
  activities(el) { store.updateProject(p => { p.activities = parseList(el.value); }); },
  userApprover(el) { store.setUser(el.dataset.id, { approver: el.checked }); },
  userField(el) { store.setUser(el.dataset.id, { [el.dataset.f]: el.value.trim() }); },
  myProfile(el) { store.setProfile({ [el.dataset.f]: el.value.trim() }); },
  signer(el) { saveSigner(el.dataset.f, el.value); store.notify(); },   // v1.95.0
  /** Tick or untick one page for a person (Office or Site). */
  userPage(el) {
    const u = store.users.find(x => x.email === el.dataset.id);
    if (u) store.setUser(u.email, tickPage(u, el.dataset.p, el.checked));
  },
  crewShow(el) { crewShow = el.value; },
  accPick(el) { accPick = el.value; },
  /** One tick of the access rules, asked first, with the people it reaches. */
  accFlag(el) {
    const feat = el.dataset.f, flag = el.dataset.fl, on = el.checked;
    const hit = reached(rulesNow(), people(), accScope, accPick, feat);
    if (!confirm(askText(accScope, scopeWords(accScope, accPick), feat, flag, on, hit))) { store.notify(); return; }
    let next;
    store.updateGlobal(g => { next = setFlag(g.access, accScope, accPick, feat, flag, on, store.user?.name || 'Admin', new Date().toISOString(), people()); next.started = g.access?.started; g.access = next; });
    syncPages(hit, next);
    sendRules();
    logAct({ action: 'save', channel: 'Access rules', page: 'Access rules', doc: `${scopeWords(accScope, accPick)} · ${FEATURES.find(f => f.key === feat)?.label}: ${next.log[0].from || 'none'} → ${next.log[0].to || 'none'}` });   // v1.0.0
    tell(`✓ Applied. ${hit.length} ${hit.length === 1 ? 'person' : 'people'} reached.`);
  },
  /** v1.0.0 (G6): a position starts from another position's ticks, asked first. */
  accCopy(el) {
    const from = el.value; if (!from || accScope !== 'pos') return;
    const hit = people().filter(u => u.role !== 'owner' && positionOf(u) === accPick);
    if (!confirm(`Give ${scopeWords('pos', accPick)} every tick of ${scopeWords('pos', from)}?\n\nThis changes the access of ${hit.length} ${hit.length === 1 ? 'person' : 'people'}${hit.length ? `: ${hit.slice(0, 12).map(u => u.name || u.email).join(', ')}` : ''}. A tick set for one person stays.\n\nPress OK to apply, Cancel to leave it as it is.`)) { el.value = ''; store.notify(); return; }
    let next;
    store.updateGlobal(g => { next = copyLevel(g.access, from, accPick, store.user?.name || 'Admin'); next.started = g.access?.started; g.access = next; });
    syncPages(people(), next);
    sendRules();
    logAct({ action: 'save', channel: 'Access rules', page: 'Access rules', doc: `${positionWords(accPick)}: copied from ${positionWords(from)}` });
    tell('✓ Applied.');
  },
  accClear(el) {
    const feat = el.dataset.f, hit = reached(rulesNow(), people(), accScope, accPick, feat);
    if (!confirm(`Take away what is set here for "${FEATURES.find(f => f.key === feat)?.label}"? It follows the level above again.\n\n${hit.length} ${hit.length === 1 ? 'person' : 'people'} may change.\n\nPress OK to apply.`)) return;
    let next;
    store.updateGlobal(g => { next = clearAt(g.access, accScope, accPick, feat, store.user?.name || 'Admin', new Date().toISOString(), people()); next.started = g.access?.started; g.access = next; });
    syncPages(people(), next);
    sendRules();
    logAct({ action: 'save', channel: 'Access rules', page: 'Access rules', doc: `${scopeWords(accScope, accPick)} · ${FEATURES.find(f => f.key === feat)?.label}: follows the level above` });   // v1.0.0
  },
  payPeriod(el) { store.updateProject(p => { p.payPeriod = el.value; }); },
  payWeekStart(el) { store.updateProject(p => { p.payWeekStart = +el.value; }); },
  /** Allocated Crew: put a person on a project or take them off. A directory person goes the way of their HR record. */
  crewOn(el, c) {
    const pid = el.dataset.p, on = el.checked;
    const project = store.projects.find(p => p.id === pid);
    const person = (c.company.staff || []).find(p => p.id === el.dataset.k);
    const u = person ? userOf(person, c.company.staff || [], store.users) : store.users.find(x => x.email === el.dataset.k);
    if (on && u) {
      const may = mayJoin(u, pid, store.projects.map(x => x.id));
      if (!may.ok) { tell(`✗ ${may.reason}`); store.notify(); return; }
    }
    if (!confirm(`${on ? 'Put' : 'Take'} ${person?.name || u?.name || mail} ${on ? 'on' : 'off'} ${project?.name || 'the project'}?\n\nPress OK to apply, Cancel to leave it as it is.`)) { store.notify(); return; }
    if (person) {
      let a;
      store.updateCompany(co => {
        const x = co.staff.find(y => y.id === person.id);
        const old = assignmentOf(x, pid);
        a = { ...(old || { projectId: pid, role: x.title || '', dayRate: 0 }), active: on };
        x.assignments = [...(x.assignments || []).filter(y => y.projectId !== pid), a];
      });
      // v0.31.1: the project's crew goes to Field Report straight away
      Promise.resolve(store.updateOther(pid, ws => (on ? assign(ws, person, a) : unassign(ws, person))))
        .then(ws => sendListsFor(project, ws)).catch(e => e.message || String(e))
        .then(ok => tell(ok === true ? `✓ Field Report has the new crew of ${project?.name || 'the project'}.` : !project?.fieldCode ? `${project?.name || 'This project'} has no Field Report code, so Field Report is not told.` : `✗ Field Report was not told: ${ok || 'no answer'}`));
      relink(person, pid, on);
    } else if (u) {
      const live = store.projects.map(x => x.id);
      const projects = (u.projects || []).filter(id => id !== pid && live.includes(id));
      if (on) projects.push(pid);
      store.setUser(u.email, { projects });
    }
    tell(`✓ ${person?.name || u?.name || mail} ${on ? 'is on' : 'is off'} ${project?.name || 'the project'}.`);
  },
  /** Switch a page on or off for the open project. */
  pageOn(el) {
    store.updateProject(p => {
      const off = (p.off || []).filter(k => k !== el.dataset.p);
      if (!el.checked) off.push(el.dataset.p);
      p.off = off;
    });
  },
  userProject(el) {
    const u = store.users.find(x => x.email === el.dataset.id);
    const live = store.projects.map(x => x.id);
    const projects = (u?.projects || []).filter(id => id !== el.dataset.p && live.includes(id));
    if (el.checked) {
      const may = mayJoin(u, el.dataset.p, live);
      if (!may.ok) { tell(`✗ ${may.reason}`); store.notify(); return; }
      projects.push(el.dataset.p);
    }
    const pn = store.projects.find(x => x.id === el.dataset.p)?.name || 'the project';
    if (!verifyMove(u, {}, `${el.checked ? 'Put' : 'Take'} ${u.name || u.email} ${el.checked ? 'on' : 'off'} ${pn}`)) { store.notify(); return; }
    store.setUser(el.dataset.id, { projects });
  },
  company(el) { store.updateGlobal(g => { g.company = { ...g.company, [el.dataset.f]: el.value.trim() }; }); },
  monthlyRole(el) {
    store.updateGlobal(g => {
      const list = monthlyRolesOf(g).filter(r => r !== el.dataset.v);
      g.monthlyRoles = el.checked ? [...list, el.dataset.v] : list;
    });
  },
  /** v0.53.0: the company stamp, a PNG scaled to fit like the logo; the Admin's. */
  async stampPng(el) {
    const file = el.files[0];
    el.value = '';
    if (!file || !store.isAdmin) return;
    try {
      const r = await pictureFor(file, LOGO, 'logo');
      if (!/^data:image\/png/.test(r.dataUrl)) throw new Error('The stamp must be a PNG file, so its background stays clear.');
      const rec = { id: 'stamp', png: r.dataUrl, by: store.user?.email || '', at: new Date().toISOString() };
      store.updateCompany(co => { co.seals = [...(co.seals || []).filter(s => s.id !== 'stamp'), rec]; });
      tell(sizeNote('Stamp', r) || 'Stamp added.');
    } catch (err) { tell(err.message); }
  },
  /** Any picture is accepted: it is scaled down to fit (about 200 KB), keeping a transparent background. */
  async logo(el) {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    try {
      const r = await pictureFor(file, LOGO, 'logo');
      store.updateGlobal(g => { g.company = { ...g.company, logo: r.dataUrl }; });
      tell(sizeNote('Logo', r) || 'Logo added.');
    } catch (err) { tell(err.message); }
  },
  fx(el) {
    const rate = field(el);
    if (rate > 0) store.updateGlobal(g => { g.fx.rates[el.dataset.k] = rate; });
  },
  project(el) {
    const f = el.dataset.f;
    const value = field(el);
    if (f === 'name' && !value.trim()) return;
    store.updateProject(p => { p[f] = typeof value === 'number' ? Math.max(0, value) : value; });
  },
  /** v0.25.0: the type of work, or a new one the Admin names. */
  ptype(el) {
    if (el.value !== '__new') { store.updateProject(p => { p.type = el.value; }); return; }
    const name = (prompt('Name of the new type of work') || '').trim().slice(0, 60);
    if (!name) { store.notify(); return; }
    const id = `t_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    store.updateGlobal(g => { if (!typesOf(g).some(([k]) => k === id)) g.projectTypes = [...(g.projectTypes || []), [id, name]]; });
    store.updateProject(p => { p.type = id; });
  },
  calProject(el) { calFor = el.value; },
  /** The company's working week or holidays: written on every project, each keeping its own exceptions. */
  calWeekday(el) { saveCalendar(cal => { const days = cal.workDays.filter(x => x !== +el.dataset.d); if (el.checked) days.push(+el.dataset.d); if (days.length) cal.workDays = days.sort(); }); },
  calHolidays(el) { saveCalendar(cal => { cal.holidays = parseDates(el.value); }); },
  calOwnWeek(el) { saveOwn(el.dataset.p, { ownWeek: el.checked }); },
  calOwnDay(el) {
    const p = store.projects.find(x => x.id === el.dataset.p);
    if (!p) return;
    const days = (p.workDays || []).filter(x => x !== +el.dataset.d);
    if (el.checked) days.push(+el.dataset.d);
    if (days.length) saveOwn(p.id, { ownWeek: true, week: days });
  },
  calOwnOff(el) { saveOwn(el.dataset.p, { ownOff: parseDates(el.value) }); },
  weekday(el) {
    const d = +el.dataset.d;
    store.updateProject(p => {
      const days = p.workDays.filter(x => x !== d);
      if (el.checked) days.push(d);
      if (days.length) p.workDays = days.sort(); // a week needs at least one working day
    });
  },
  /** Change the name, role or contact of someone already on the team. A name cannot be left empty. */
  member(el) {
    const f = el.dataset.f;
    const value = f === 'role' ? chosenValue(el, 'role') : el.value.trim();
    if (value === null) { store.notify(); return; }
    if (f === 'name' && !value) return;
    store.update(ws => { const m = ws.team.find(x => x.id === el.dataset.id); if (m) m[f] = value; });
  },
  memberRate(el) { store.update(ws => { if (ws.team.some(x => x.id === el.dataset.id)) setDayRate(ws, el.dataset.id, field(el)); }); },
  labor(el) { store.update(ws => { ws.laborRates[el.dataset.t] = Math.max(0, field(el)); }); },
};

export const submits = {
  /** v0.24.0: My settings, Report a problem: it joins the Admin's "Problems reported" (sent now, or once online). */
  reportProblem(fd) {
    const what = String(fd.get('what') || '').trim();
    if (!what) return false;
    recordFault({ message: `Reported by ${store.user?.email || 'someone'}: ${what}` }, 'reported');
    flushNow();
    problemNotice = 'Sent to the Admin. Thank you.';
  },
  ...fieldprojects.submits,
  ...fieldusers.submits,
  currency(fd) {
    const code = fd.get('code').trim().toUpperCase();
    const rate = +fd.get('rate');
    if (ALLOWED.includes(code) && rate > 0) store.updateGlobal(g => { g.fx.rates[code] = rate; });
  },
  coOwner(fd) {
    const email = String(fd.get('email') || '').trim().toLowerCase();
    if (!confirm(`Make ${email} an Executive Partner? They can view everything in both divisions, including HR and payroll, but cannot edit, delete or change settings and permissions.`)) return false;
    coOwnerNotice = '';
    store.addCoOwner(email).then(() => { coOwnerNotice = `${email} is an Executive Partner (view only). Publish the latest access rules first, or they will not see the data.`; coOwnerBad = false; store.notify(); })
      .catch(err => { coOwnerNotice = /permission/i.test(`${err.code} ${err.message}`) ? 'The database refused it. Publish the latest access rules first, then try again.' : err.message; coOwnerBad = true; store.notify(); });
    return false;
  },
  transferAdmin(fd) {
    const email = fd.get('email').trim().toLowerCase();
    if (!confirm(`Make ${email} the Admin of Central Hub?\n\nYou will be signed out. Sign in again with ${email} to manage Central Hub. ${store.user.email} stays on as an Office user.`)) return false;
    transferNotice = '';
    store.transferAdmin(email).then(() => store.signOut()).catch(err => {
      transferNotice = /permission/i.test(`${err.code} ${err.message}`) ? 'The database refused it. Publish the latest access rules first, then try again.' : err.message;
      store.notify();
    });
    return false;
  },
  /** Give a person access, in one division and, when chosen, linked to a project; then show them. */
  user(fd) {
    const email = String(fd.get('email') || '').trim().toLowerCase();
    const division = fd.get('division');
    if (!email || !DIVISIONS.some(([k]) => k === division)) { alert('Choose the division first: nobody is given access without one.'); return false; }
    const role = fd.get('role') === 'office' ? 'office' : 'site';
    const pid = String(fd.get('projectId') || '');
    store.setUser(email, { role, projects: pid ? [pid] : [], name: String(fd.get('name') || '').trim(), title: '', divisions: [division] });
    who = email;
    accTab = 'people';
  },
  /** Put a person from the directory on this project's team; their record keeps the role and day rate. */
  fromDirectory(fd, c) {
    const person = c.company.staff.find(x => x.id === fd.get('personId'));
    if (!person) return false;
    const a = { projectId: c.project.id, role: String(fd.get('role') || '').trim(), dayRate: Math.max(0, +fd.get('dayRate') || 0), active: true };
    store.updateCompany(co => { const x = co.staff.find(y => y.id === person.id); x.assignments = [...(x.assignments || []).filter(y => y.projectId !== a.projectId), a]; });
    store.update(ws => assign(ws, person, a));
  },
  member(fd) {
    const name = fd.get('name').trim();
    if (name) store.update(ws => ws.team.push({ id: uid('m'), name, role: fd.get('role').trim(), contact: fd.get('contact').trim(), level: fd.get('level') || 'crew' }));
  },
  trade(fd) {
    const trade = fd.get('trade').trim();
    if (trade) store.update(ws => { ws.laborRates[trade] = Math.max(0, +fd.get('rate') || 0); });
  },
};
