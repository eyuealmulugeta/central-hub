// Daily reports. A report holds the same entries as the Field Report app:
// weather and hours, safety, delays, manpower, equipment, progress, notes,
// next-day plan and requests. Reports arrive from Field Report (and wait for
// the Office to confirm their progress) or are entered here directly.

import { normRole, tradeChoices } from '../engine/positions.js';
import { store } from '../core/store.js';
import { billingOf } from '../engine/billing.js';
import { fieldConfig, fieldServer, fetchFieldReports, importFieldReports, importSince, fieldFingerprint, serverFresh, suggestQuantities, reviewFieldReport, reportedByTask, buildSetup, sendSetup, FIELD_SCHEMA, DEEP_OVERLAP_DAYS, fileOf, olderId, movePdfIds, markNoAct, takeBack } from '../sync/fieldreport.js';
import { mergeCalendar, weeklyOff } from '../engine/calendar.js';
import { uid, toDay, fromDay, fmtDate, clamp, sum, num, todayISO } from '../core/util.js';
import { derive } from '../core/derive.js';
import { summaryOf } from './seen.js';
import { html, options, chip } from './dom.js';
import { connected } from './fieldsetup.js';
import { openPanel } from './panel.js';   // v1.89.0
import { toTrash, restore as restoreTrash } from '../engine/trash.js';
import { openPad, signerOf } from './sigpad.js';   // signerOf: v1.95.0
import { inPeriod, periodChoices, monthName } from '../engine/periods.js';
import { checksOf, approveSummary, pinsMessage, SECTIONS, sectionLabel } from '../engine/review.js';
import { dailyDoc } from './dailyreport.js';
import { tell } from '../core/image.js';
import { randomKey } from '../engine/sign.js';
import { siLink, fromSigned } from '../engine/siteinstr.js';
import { consultantOf, maySendDiary, diaryLink, diaryPage, contactUrl, DIARY_STATUS, DIARY_TONE } from '../engine/diary.js';
import { photoGrid, photoList } from './photos.js';
import { clientIds, CLIENT_PHOTOS } from '../fr/model/pdfplan.js';   // v1.59.0
import { monthWeeks, monthCounts, monthTitle, monthShift, findReports } from '../fr/model/review.js';   // v1.74.0 (FR 3.9.0)
import { offDates } from '../engine/calendar.js';
import { paperHtml } from '../sync/mail.js';
import { openMail } from './maildialog.js';
import { iMay } from './rules.js';   // v0.29.0: who approves follows the access rules
import { fieldSpotlight } from '../sync/fieldreport.js';
import { missTools, missActions, missPick, missBulk } from './misstools.js';   // v1.82.0 (B4); not dashboard.js, which loads when opened
import { hubNotes, actions as spotActions, changes as spotChanges, submits as spotSubmits } from './spotnotes.js';
import { fromField } from '../engine/spotlight.js';
import { engagementOf, ENGAGE_WORDS } from '../engine/evaluation.js';
import { frPdf, frPreview, officePdfOf, officePdfToDrive } from './frpdf.js';   // officePdfOf: v1.93.0; officePdfToDrive: v1.94.0
import { pdfBar, pdfActions } from './pdfdock.js';   // v1.98.0: pages and full screen
import { edInfo, edActivities, edPlan, edRequests, edDelays, edSafety, edNotes, edEquipment, edAttendance, fxActions, dropMore } from './fieldeditui.js';   // v1.96.0; fxActions, dropMore: v1.98.0
import { readEdits, editProblems, editChanges, changeLine, fieldWithEdits } from '../engine/fieldedit.js';   // v1.96.0
import { photoChanges, photoActions, changeList, saveOfficeVersion, photosAfter, draftOf, dropDraft, olderVersions, FR_WEATHER, officeFull, hhmm as clock } from './officever.js';   // v0.55.0; clock: v1.98.0

/** v0.49.0: the report's engagement (5 points), for the office only: never on the client's copy. */
const engChip = (r, c) => { const e = r.source === 'field' && engagementOf(r, c?.project?.crewStart); return e ? html`<span class="chip ${e.v >= 4 ? 'ok' : e.v >= 2 ? 'warn' : 'high'}" title="${Object.entries(ENGAGE_WORDS).map(([k, w]) => `${e.parts[k] ? '✓' : '✗'} ${w}`).join(' · ')}">Engagement ${e.v}/5</span>` : ''; };

const WEATHER = ['Clear', 'Cloudy', 'Rain', 'Wind', 'Heat'];
const GROUND = ['Dry', 'Wet', 'Muddy'];
const SAFETY = ['None', 'Near miss', 'Incident'];
const DELAY_KINDS = ['Weather', 'Material', 'Equipment', 'Manpower', 'Client', 'Other'];
const EQUIPMENT_STATUS = ['Active', 'Idle', 'Breakdown'];
const BLANK_EQUIPMENT_ROWS = 2;
const LOOKAHEAD_DAYS = 10;

let notice = '';
let fieldNotice = '';
let reviewing = null;   // id of the field report being confirmed
let busy = false;
let autoFailed = false; // the notice on screen is an error from an automatic check
let checkedAt = '';     // time of the last automatic check, e.g. 14:05
const expanded = new Set(); // ids of submitted reports shown in full
let replyNotice = '';   // result of the last reply sent to the site
const sending = new Set();   // v0.24.0: reports whose reply is on its way (the page is never held while it goes)
let sentBack = null;    // { id, decision, text }: the reply just sent from the review, shown until "Go back"
let viewing = null;     // id of a report opened for reading (its PDF on top, the history beside it)
let binNotice = '';
let tab = '';           // 'list' (the reports) or 'enter' (the Daily report form); '' until chosen: the site starts on the form
// v0.30.0: Spotlight, the notes the site sends from Field Report for Central Hub only (the Admin reads them here)
const spot = { list: null, code: '', busy: false, err: '', tone: '', about: '' };
const TONE = { pos: ['Positive', 'ok'], neg: ['Negative', 'bad'] };
/** v0.49.0: Field Report's Spotlight notes once loaded, in Central Hub's shape (for the evaluation facts). */
export const spotNotes = projectName => fromField(spotsOf(spot.code), projectName);
export function spotRows(list, { tone = '', about = '' } = {}) {
  return (list || []).filter(x => (!tone || (tone === 'visit' ? !!x.visit : x.tone === tone)) && (!about || x.about === about));
}
/** v0.93.0 (R3): the visitors logged on site (Field Report 2.49.0), once the site notes are loaded. */
export const siteVisits = () => (spotsOf(spot.code) || []).filter(x => x.visit);
/**
 * v1.53.0 (owner, 12 Nov: "sync spotlight photos and notes ... at the moment they are logged and posted"): the notes the
 * script keeps, with the live copies the phones write to siteSpots (FR 2.92.0) on top, newest first, each note once.
 * null until either has something.
 */
export function mergeSpots(list, live, code) {
  const mine = (live || []).filter(x => x && String(x.proj || '').toUpperCase() === code);
  if (!list && !mine.length) return null;
  const byId = new Map((list || []).map(x => [x.id, x]));
  for (const x of mine) { const had = byId.get(x.id); byId.set(x.id, had ? { ...had, ...x, media: (x.media || []).length ? x.media : had.media } : x); }
  return [...byId.values()].sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
export const spotsOf = code => mergeSpots(spot.list, store.siteSpots, String(code || '').toUpperCase());
/** v0.93.0: Today asks for the site notes of the open project too (the Admin and HR only, as the Spotlight page). */
export function loadSiteNotes(c) {
  const code = String(c.project.fieldCode || '').toUpperCase();
  if (spot.code !== code) Object.assign(spot, { list: null, code, err: '', tone: '', about: '' });
  if (code && !spot.list && !spot.busy && !spot.err) queueMicrotask(() => actions.spotLoad());
}
function spotCard(c) {
  const code = String(c.project.fieldCode || '').toUpperCase();
  if (spot.code !== code) Object.assign(spot, { list: null, code, err: '', tone: '', about: '' });
  if (code && !spot.list && !spot.busy && !spot.err) queueMicrotask(() => actions.spotLoad());   // v0.30.1: loads by itself, no extra click
  const L = spotsOf(code);   // v1.53.0: with the live notes
  const rows = spotRows(L, spot), abouts = [...new Set((L || []).map(x => x.about))].sort();
  const pos = (L || []).filter(x => x.tone === 'pos').length, neg = (L || []).filter(x => x.tone === 'neg').length, visits = (L || []).filter(x => x.visit).length;
  // v0.31.1: on the page: a photo as a picture, a video in Drive's player (it plays here); a tap on a photo opens it large
  const media = x => html`<div class="spot-media">${(x.media || []).map(m => /^video/.test(m.type)
    ? html`<iframe src="https://drive.google.com/file/d/${m.fileId}/preview" title="Video from the site" allow="autoplay; fullscreen" allowfullscreen loading="lazy"></iframe>`
    : html`<a href="https://drive.google.com/file/d/${m.fileId}/view" target="_blank" rel="noopener"><img src="https://drive.google.com/thumbnail?id=${m.fileId}&sz=w800" alt="Photo from the site" loading="lazy"></a>`)}</div>`;
  // v0.34.0: a modern page: figures on top, filter chips, the notes as cards grouped by day
  const people = new Set((L || []).filter(x => !x.visit).map(x => x.about).filter(a => a && !/project/i.test(a))).size;
  const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const days = [...new Set(rows.map(x => String(x.at).slice(0, 10)))];
  // v0.93.0: a visitor card: who, from where, when, why, the summary, photos and the signature
  const vcard = x => {
    const v = x.visit, all = x.media || [], sig = v.sign >= 0 ? all[v.sign] : null, photos = all.filter((_, i) => i !== v.sign);
    return html`<article class="spot-card visit"><header><span class="spot-av" aria-hidden="true">${initials(v.name)}</span>
        <div><b>${v.name}</b><span class="muted">${[v.org, `${v.tin || '?'}–${v.tout || 'on site'}`].filter(Boolean).join(' · ')}</span></div><span class="spot-tone">Visitor</span></header>
      <div class="spot-tags"><span>${v.type}</span>${v.purpose ? html`<span>${v.purpose}</span>` : ''}${v.result ? html`<span>${v.result}</span>` : ''}</div>
      ${x.note ? html`<p class="spot-note">${x.note}</p>` : ''}${photos.length ? media({ media: photos }) : ''}
      ${sig ? html`<img class="visit-sig" src="https://drive.google.com/thumbnail?id=${sig.fileId}&sz=w400" alt="Signature of ${v.name}" loading="lazy">` : ''}
      <p class="muted small">Logged by ${x.byName || x.by}</p></article>`;
  };
  const card = x => x.visit ? vcard(x) : html`<article class="spot-card ${x.tone === 'pos' ? 'pos' : 'neg'}">
      <header><span class="spot-av" aria-hidden="true">${initials(x.byName || x.by)}</span>
        <div><b>${x.byName || x.by}</b><span class="muted">${String(x.at).slice(11, 16)} UTC${x.madeAt ? ` · made ${x.madeAt.slice(11, 16)} on the phone` : ''}</span></div>
        <span class="spot-tone">${TONE[x.tone]?.[0] || ''}</span></header>
      <div class="spot-tags"><span>${x.cat}</span><span>${x.about}</span></div>
      ${x.note ? html`<p class="spot-note">${x.note}</p>` : ''}${x.media?.length ? media(x) : ''}</article>`;
  const chipBtn = (v, label, n) => html`<button type="button" class="spot-chip ${spot.tone === v ? 'on' : ''} ${v}" data-act="spotToneSet" data-v="${v}" aria-pressed="${spot.tone === v}">${label}<span>${n}</span></button>`;
  return html`${hubNotes(c)}<section class="card spot-page"><div class="card-head"><h2>Spotlight from Field Report</h2><span class="muted">Notes from the site, for Central Hub only. Not in the report. New notes appear here live.</span><span class="grow"></span>
      ${code ? html`<button type="button" class="btn small" data-act="spotLoad" ${spot.busy ? 'disabled' : ''}>${spot.busy ? 'Asking Field Report…' : spot.list ? '↻ Check again' : 'Show the notes'}</button>` : ''}</div>
    ${!code ? html`<p class="muted">This project has no Field Report code.</p>` : html`
    ${spot.err ? html`<p class="notice warn">${spot.err}</p>` : ''}
    ${L ? html`<div class="spot-kpis">
        <div><b>${L.length}</b><span>Notes</span></div><div class="pos"><b>${pos}</b><span>Positive</span></div>
        <div class="neg"><b>${neg}</b><span>Negative</span></div><div><b>${people}</b><span>People named</span></div><div class="visit"><b>${visits}</b><span>Visitors</span></div></div>
      <div class="spot-filter">${chipBtn('', 'All', L.length)}${chipBtn('pos', 'Positive', pos)}${chipBtn('neg', 'Negative', neg)}${chipBtn('visit', 'Visitors', visits)}
        <select data-chg="spotAbout" aria-label="About"><option value="">Everyone and the project</option>${options(abouts.map(a => [a, a]), spot.about)}</select></div>
      ${rows.length ? days.map(d => html`<h4 class="spot-day">${fmtDate(d)}</h4><div class="spot-grid">${rows.filter(x => String(x.at).startsWith(d)).map(card)}</div>`)
        : html`<p class="empty">No note here.</p>`}` : spot.busy ? html`<p class="muted">Asking Field Report…</p>` : ''}`}</section>`;
}
let shownTrades = new Set();   // v0.38.0: trades added with "Add manpower" (the others stay folded away)
let eqRows = 0;               // v0.38.0: equipment rows added with "Add equipment"
let docOf = null;       // id of the report shown as the Daily Site Report (v0.21.0)
let brief = false;      // the client brief (one page) instead of the office's Daily Site Report
let withAtt = false;    // the office's copy: with the attendance page (never on by itself, so the client's copy has none)
const period = { year: 0, month: 0, week: 0 };   // the reports shown: 0 is any
// v1.87.0 (owner, 23 Nov, F2): Review by person: the reports one person sent or approved ('' = everyone)
let byWho = '';
const approverOf = r => r.approval?.by || r.approvedBy || '';
/** Everyone who sent or approved a report, by name. */
export const peopleOf = reports => [...new Set(reports.flatMap(r => [r.by, approverOf(r)]).map(x => String(x || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
/** True when the report was sent or approved by `who` (or no one is chosen). */
export const byPerson = (r, who) => !who || String(r.by || '').trim() === who || approverOf(r).trim() === who;
// v1.74.0 (owner, 18 Nov; FR 3.9.0): the reports by Month › Week, one more month shown as the list is scrolled to its end
let monthsShown = 1, findId = '';
const shut = new Set();
const repStatus = r => (r.approval || r.approvedBy || r.field?.status === 'approved' || (r.source !== 'field' && r.review !== 'pending') ? 'approved' : 'submitted');
/** The report as Field Report's Review sees it (date, no, status, work lines [taskId, milestoneId, task, zone, text]). */
const asFr = (r, names) => ({ r, date: r.date, no: String(r.field?.no || ''), status: repStatus(r), name: r.id,
  w: [...(r.field?.work || []).map(w => [w.taskId || '', '', names.get(w.taskId) || '', w.location || '', w.note || '']),
    ...(r.field?.work?.length ? [] : (r.entries || []).map(e => [e.taskId || '', '', names.get(e.taskId) || '', '', e.note || ''])),   // a report typed in Central Hub
    ...(r.field?.milestones || []).map(id => ['', typeof id === 'string' ? id : id?.taskId || '', names.get(typeof id === 'string' ? id : id?.taskId) || '', '', 'Reached'])] });
const counts = n => html`<span class="muted">${n.sent} sent · ${n.approved} approved · <b class="${n.missing ? 'bad' : ''}">${n.missing} missing</b>${n.noact ? html` · <span class="na-t">${n.noact} no activity</span>` : ''}</span>`;
/** v1.75.0: a day marked No activity in its week (reason on hover; the Admin changes or removes it). */
const naRow = (d, na) => html`<li class="row na-row" title="${na.why}"><span class="row-main"><span><b>${fmtDate(d)}</b> <span class="chip na">⏸ No activity</span></span><span class="muted">${na.why} · marked by ${na.by}${na.at ? `, ${fmtDate(na.at.slice(0, 10))}` : ''}</span></span>
  ${store.isAdmin && !store.readOnly ? html`<span class="toolbar"><button class="btn ghost small" data-act="noActEdit" data-day="${d}">Change reason</button><button class="btn ghost small" data-act="noActRemove" data-day="${d}">Remove</button></span>` : ''}</li>`;
/** v1.82.0 (owner, 22 Nov, B4): the missing days of a week, the same rule as its count (today is not missing yet). */
export function missDays(w, opt, sent, na) {
  const out = [], nwDow = opt.nwDow || [0], off = new Set(opt.off || []);
  for (let t = Date.parse(w.from + 'T00:00:00Z'), end = Date.parse(w.to + 'T00:00:00Z'); t <= end; t += 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d < opt.today && (!opt.start || d >= opt.start) && !nwDow.includes(new Date(t).getUTCDay()) && !off.has(d) && !sent.has(d) && !na[d]) out.push(d);
  }
  return out.reverse();
}
const missRow = (c, d) => html`<li class="row miss-row">${missPick(c, d)}<span class="row-main"><span><b>${fmtDate(d)}</b> <span class="chip bad">Missing</span></span><span class="muted">No report for this day.</span></span>${missTools(c, d)}</li>`;
if (typeof document !== 'undefined') document.addEventListener('scroll', () => {   // the next month when the end is in view
  const b = document.getElementById('repMore');
  if (b && !b.disabled && b.getBoundingClientRect().top < innerHeight + 200) { b.disabled = true; b.click(); }
}, { passive: true, capture: true });
/** v1.74.0: the shown reports grouped by month and week; counts over every report of the project. */
function groupedList(c, shown, reports, rowOf) {
  const names = new Map((c.sched?.rows || []).map(x => [x.id, x.name]));
  const all = reports.map(r => asFr(r, names)), vis = shown.map(r => asFr(r, names));
  const months = [...new Set(all.map(x => x.date.slice(0, 7)))].sort().reverse();
  if (!months.length) return html`<p class="empty">No reports yet.</p>`;
  // v1.75.0 (owner, 19 Nov): the months start at the project start date (Project › Setup); without one, the first report
  const pst = String(c.project.start || '').slice(0, 10), sm = pst.slice(0, 7), na = c.project.noAct || {};
  const cur = c.today.slice(0, 7), list = [cur, ...months.filter(m => m < cur)].filter((m, i, a) => a.indexOf(m) === i && (!sm || m >= sm));
  const sent = new Set(all.map(x => x.date));
  const opt = { today: c.today, nwDow: weeklyOff(c.project), off: offDates(c.project, reports), noact: Object.keys(na), start: pst || all.reduce((a, x) => (!a || x.date < a ? x.date : a), '') };
  const out = list.slice(0, monthsShown).map(m => {
    let miss = [];
    const weeks = monthWeeks(m, vis.filter(x => x.date.startsWith(m)), all.filter(x => x.date.startsWith(m)), opt), open = !shut.has(m);
    return html`<div class="rep-month"><button type="button" class="link rep-h" data-act="repShut" data-k="${m}" aria-expanded="${open}"><b>${open ? '▾' : '▸'} ${monthTitle(m)}</b> ${counts(monthCounts(weeks))}</button>
      ${open ? weeks.map(w => { const wo = !shut.has(w.key); return html`<div class="rep-week"><button type="button" class="link rep-h sub" data-act="repShut" data-k="${w.key}" aria-expanded="${wo}"><b>${wo ? '▾' : '▸'} ${monthTitle(m).split(' ')[0]} › ${w.title}</b> ${counts(w)}</button>
        ${wo ? ((miss = byWho ? [] : missDays(w, opt, sent, na)).length || w.rows.length || Object.keys(na).some(d => d >= w.from && d <= w.to) ? html`<ul class="list">${missBulk(c, miss)}${miss.map(d => missRow(c, d))}${Object.keys(na).filter(d => d >= w.from && d <= w.to).sort().reverse().map(d => naRow(d, na[d]))}${w.rows.map(x => rowOf(x.r))}</ul>` : html`<p class="muted small">No report shown this week.</p>`) : ''}</div>`; }) : ''}</div>`;
  });
  const next = list[monthsShown];
  const ask = !pst && store.isAdmin ? html`<p class="notice warn">No project start date yet: Review starts at the first report. <a href="#setup">Set the start date in Project › Setup</a>.</p>` : '';
  return html`${ask}${out}${next ? html`<button class="btn" id="repMore" data-act="repMore">Show ${monthTitle(next)}</button>` : html`<p class="muted small">${pst ? `That is every report since the project start, ${fmtDate(pst)}.` : 'That is every report.'}</p>`}`;
}
/** v1.74.0: search by an activity or milestone of the schedule: the reports that name it, the first and the last. */
function findCard(c, reports) {
  const rows = c.sched?.rows || [], names = new Map(rows.map(x => [x.id, x.name]));
  const pick = html`<label class="rep-find">Find by activity or milestone <select data-chg="repFind" aria-label="Find by activity or milestone"><option value="">Choose from the schedule</option>
    ${rows.map(x => html`<option value="${x.id}" ${findId === x.id ? 'selected' : ''}>${x.milestone ? 'Milestone' : 'Activity'}: ${x.name}</option>`)}</select></label>`;
  if (!findId) return pick;
  const r = findReports(reports.map(x => asFr(x, names)), findId, names.get(findId) || '');
  const mark = (line, hit) => { const i = hit ? line.indexOf(hit) : -1; return i < 0 ? line : html`${line.slice(0, i)}<mark>${hit}</mark>${line.slice(i + hit.length)}`; };
  return html`${pick} <button class="btn ghost small" data-act="repFindClear">Clear</button>
    ${r.first ? html`<p><b>First report:</b> ${fmtDate(r.first.x.date)}${r.first.x.no ? `, No. ${r.first.x.no}` : ''} · <b>Last report:</b> ${fmtDate(r.last.x.date)}${r.last.x.no ? `, No. ${r.last.x.no}` : ''} · ${r.hits.length} report${r.hits.length === 1 ? '' : 's'}</p>
      <ul class="list">${r.hits.map(h => html`<li class="row"><span class="row-main"><span><b>${fmtDate(h.x.date)}</b> <span class="muted">${h.x.no ? `No. ${h.x.no} · ` : ''}${c.project.name}</span></span><span>${mark(h.line, h.hit)}${h.more ? ` (+${h.more} more)` : ''}</span></span>
        <button class="btn small" data-act="openReport" data-fresh data-id="${h.x.r.id}">Open</button></li>`)}</ul>` : html`<p class="empty">No report names it.</p>`}`;
}

/** v0.37.0: "1 Nov, 09:12", the time of every step of a report. */
const stamp = at => (at && !Number.isNaN(Date.parse(at)) ? new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const STEP_WORD = { office: 'Corrected', edit: 'Changed', submit: 'Sent', approve: 'Approved', changes: 'Sent back', reopen: 'Reopened', comment: 'Comment', reply: 'Reply', return: 'Returned' };
/** What happened to a field report, newest first: the script's history, Central Hub's own approval, the replies. */
export function stepsOf(r) {
  const f = r.field || {}, list = [...(f.history || [])];
  if (!list.length) list.push(...(f.comments || []).map(x => ({ ...x, kind: x.kind || 'comment' })));
  if (f.receivedAt || f.pressedAt) list.push({ at: f.receivedAt || f.pressedAt, by: r.by || '', kind: 'submit' });
  if (r.approval?.at) list.push({ at: r.approval.at, by: `${r.approval.by} (Central Hub)`, kind: 'approve' });
  for (const x of r.editLog || []) list.push({ at: x.at, by: `${x.by} (Central Hub)`, kind: 'edit', text: `${x.section}, ${x.field}${x.old || x.new ? `: ${x.old} to ${x.new}` : ''}` });   // v1.96.0
  return list.filter(x => x.at).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
const FIELD_STATUS = { submitted: ['Submitted by site', 'info'], approved: ['Approved', 'ok'], changes: ['Changes requested', 'warn'] };
const REPLY_DONE = {
  approve: 'Approved. The site is notified and the report is locked in Field Report.',
  changes: 'Sent back. The site is notified and can correct and re-submit.',
  comment: 'Comment sent to the site.',
  reopen: 'Reopened. The site can edit and re-submit.',
};

// tasks the field can report on today: anything unfinished that has started or is about to
const reportable = c => c.sched.rows.filter(r => r.progress < 100 && (r.actualStart || r.es <= toDay(c.today) + LOOKAHEAD_DAYS));
const underReview = ws => ws.reports.find(r => r.id === reviewing && r.review === 'pending') || null;
// trades with a day rate (read only by those who see pay), the team's roles, and any the field report used
const tradeList = (ws, cur) => [...new Set([...Object.keys(ws.laborRates || {}), ...ws.team.map(m => normRole(m.role)).filter(Boolean), ...(cur?.manpower || []).map(m => m.trade), ...tradeChoices()])];   // v0.57.0: and the directory's trades   // v0.39.0: Foreman, not Steel structure foreman
// equipment named in earlier reports, most recent first, offered again as ready rows
const knownEquipment = ws => [...new Set([...ws.reports].sort((a, b) => b.date.localeCompare(a.date))
  .flatMap(r => (r.field?.equipment || []).map(e => e.name)))].filter(Boolean);
const lines = text => String(text || '').split('\n').map(s => s.trim()).filter(Boolean);

/**
 * One report laid out as a document (v0.20.0): a header with the facts of the day, then one section per kind of entry,
 * as tables where the entries have columns. Used to read a report and, above the decision, to review one.
 */
function sheet(r, c, { reviewing: inReview = false, edit = null } = {}) {
  const f = r.field || {};
  const ed = inReview && edit && r.source === 'field' ? edit : null;   // v1.96.0: every section in place for the GM, Admin and PE
  if (f.nowork) {
    return html`<div class="rep-doc"><div class="rep-sec"><h4>No work reported</h4><p>${f.reason}${f.note ? ` (${f.note})` : ''}</p></div></div>`;
  }
  const { ws } = c;
  const hoursPerDay = billingOf(c.project).hoursPerDay;
  const crew = r.manpower || [];
  const hrsEach = m => m.hrs ?? (m.count ? hoursPerDay + (m.ot || 0) / m.count : 0);
  const task = id => ws.tasks.find(t => t.id === id);
  const unit = id => task(id)?.unit || '';
  const sec = (title, body, extra = '', id = '') => html`<section class="rep-sec ${extra}" ${id ? `id="sec-${id}"` : ''}><h4>${title}${pinned(r, id)}</h4>${body}</section>`;
  const none = text => html`<p class="none">${text || 'Nothing entered'}</p>`;
  const ul = items => html`<ul class="plain prose">${items.map(x => html`<li>${x}</li>`)}</ul>`;
  const table = (head, rows, right = []) => html`<table class="table compact rep-table">
    <thead><tr>${head.map((h, k) => html`<th class="${right.includes(k) ? 'r' : ''}">${h}</th>`)}</tr></thead>
    <tbody>${rows.map(row => html`<tr>${row.map((v, k) => html`<td class="${right.includes(k) ? 'r nowrap' : ''}">${v}</td>`)}</tr>`)}</tbody></table>`;
  const requests = f.requests?.length ? f.requests : r.issue ? [{ priority: 'Normal', text: r.issue }] : [];
  const att = f.attendance || [];
  const present = att.filter(a => (a.state || 'present') === 'present').length;
  const delayH = sum(f.delayItems?.length ? f.delayItems : f.delays || [], d => +(d.hours ?? d.h) || 0);
  const kv = (k, v) => (v || v === 0 ? html`<div><span>${k}</span><b>${v}</b></div>` : '');

  return html`<div class="rep-doc">
    ${ed ? edInfo(r, ed.weathers) : html`<div class="rep-head">
      ${kv('Report No.', f.no)}
      ${kv('Date', fmtDate(r.date))}
      ${kv('Prepared by', [r.by, f.position].filter(Boolean).join(', '))}
      ${kv('Working hours', f.hours?.start ? `${f.hours.start} to ${f.hours.end}` : '')}
      ${kv('Weather', [r.weather, f.tempC != null && f.tempC !== '' ? `${f.tempC}°C` : '', f.ground].filter(Boolean).join(', '))}
      ${kv('Location', f.location)}
      ${kv('On site', `${sum(crew, m => m.count)} people, ${num(sum(crew, m => m.count * hrsEach(m)), 1)} man-hours`)}
      ${kv('Delays', delayH ? `${num(delayH)} h` : 'None')}
    </div>`}

    ${f.work?.length ? sec('Work done today', table(['Task', 'Today', 'Location', 'Note'],
      f.work.map(w => [task(w.taskId)?.name || 'Unknown task', w.pct != null ? `${w.pct} %` : `${num(w.qty)} ${unit(w.taskId)}`, w.location || '', w.note || '']), [1]), '', 'work') : ''}
    ${f.milestones?.some(m => m.reached) ? sec('Milestones reached', ul(f.milestones.filter(m => m.reached).map(m => `${task(m.taskId)?.name || 'Unknown milestone'}${m.note ? `. ${m.note}` : ''}`))) : ''}
    ${inReview ? '' : sec('Progress against the schedule', r.entries?.length ? table(['Task', 'Done', 'Delay', 'Note'],
      r.entries.map(e => [task(e.taskId)?.name || 'Removed task', e.qty > 0 ? `+${num(e.qty)} ${unit(e.taskId)}` : e.progress != null ? `${e.progress} %` : '', e.delayDays ? `+${e.delayDays} d` : '', e.note || '']), [1, 2])
      : none(r.review === 'pending' ? 'Not approved yet' : 'Nothing entered'))}
    ${ed ? sec('Progress summary', html`${ed.progress}<h5>Today's activities</h5>${edActivities(r)}`, '', 'activities') : sec("Today's activities", f.progress?.length || (f.extra || []).length
      ? html`${f.progress?.length ? ul(f.progress) : ''}${(f.extra || []).map(x => html`<p class="muted">${x.activity}</p>${ul(x.items || [])}`)}`
      : none(), '', 'activities')}

    <div class="rep-two">
      ${sec('Manpower', ed ? ed.manpower : crew.length ? html`<table class="table compact rep-table">
        <thead><tr><th>Trade</th><th class="r">Qty</th><th class="r">Hours</th><th class="r">Man-hrs</th></tr></thead>
        <tbody>${crew.map(m => html`<tr><td>${m.trade}</td><td class="r">${m.count}</td><td class="r">${num(hrsEach(m), 1)}</td><td class="r">${num(m.count * hrsEach(m), 1)}</td></tr>`)}
          <tr class="group"><td>Total</td><td class="r">${sum(crew, m => m.count)}</td><td></td><td class="r">${num(sum(crew, m => m.count * hrsEach(m)), 1)}</td></tr></tbody>
      </table>` : none(), '', 'manpower')}
      ${sec('Equipment', ed ? edEquipment(r) : f.equipment?.length ? table(['Equipment', 'Qty', 'Hours', 'Status'], f.equipment.map(e => [e.name, e.qty, e.hrs, e.status || '']), [1, 2]) : none(), '', 'equipment')}
    </div>

    ${att.length ? sec(`Attendance, ${present} of ${att.length} present`,ed ? edAttendance(r) : table(['Name', 'State', 'Overtime'],
      att.map(a => [a.name, a.state || 'present', a.ot > 0 ? `${num(a.ot)} h` : '']), [2]), '', 'attendance') : ''}
    ${ed && !f.delayItems?.length && !f.delays?.length ? sec('Delays, for the claim record', edDelays(r), '', 'delays') : ''}
    ${f.delayItems?.length ? sec('Delays, for the claim record', ed ? edDelays(r) : table(['Cause', 'Responsible', 'Hours', 'Task', 'People idle'],
      f.delayItems.map(d => [`${d.cause || 'Delay'}${d.note ? `. ${d.note}` : ''}`, d.party || '', num(d.hours), d.taskId ? task(d.taskId)?.name || 'a task' : '', d.idlePeople || '']), [2, 4]), '', 'delays')
      : f.delays?.length ? sec(`Work delay, ${num(sum(f.delays, d => +d.h || 0))} h`, ul(f.delays.map(d => `${d.k}${d.h != null ? `: ${d.h} h` : ''}`)), '', 'delays') : ''}
    ${requests.length || ed ? sec('Requests', ed && ((f.requests || []).length || !requests.length) ? edRequests(r) : table(['Priority', 'Request'], requests.map(x => [x.priority || 'Normal', x.text || ''])), '', 'requests') : ''}
    ${f.received?.length ? sec('Materials received', table(['Material', 'Qty', 'Note'], f.received.map(x => [x.name, `${num(x.qty)} ${x.unit || ''}`, x.note || '']), [1]), '', 'materials') : ''}
    ${f.instructions?.length ? sec('Instructions from the client', ul(f.instructions)) : ''}
    ${sec('Safety', ed ? edSafety(r) : html`<p>${f.safety ? (f.safety === 'None' ? 'No incidents or near misses' : f.safety) : 'Not stated'}${f.toolbox == null ? '' : f.toolbox ? '. Toolbox talk held.' : '. No toolbox talk.'}</p>${f.safetyNotes?.length ? ul(f.safetyNotes) : ''}`, '', 'safety')}
    ${ed ? sec('Notes', edNotes(r), '', 'notes') : f.notes?.length ? sec('Notes', ul(f.notes)) : ''}
    ${sec('Next day schedule', ed ? edPlan(r) : f.plan?.length ? ul(f.plan) : none(), '', 'plan')}
    ${ed && !photoList(r).length && r.field?.pdf ? sec('Photos', html`${photoGrid(r, c, { edit: { draft: draftOf(r.id) } })}${crewPicker(r, c)}`, '', 'photos') : ''}
    ${f.photos ? (photoGrid(r, c) ? sec(`Photos, ${f.photos}`, html`${photoList(r).length ? html`<p class="muted">${clientIds(photoList(r), Array.isArray(f.clientPick) ? f.clientPick : null).length} of ${CLIENT_PHOTOS} chosen for the report (exactly ${CLIENT_PHOTOS}, 3 by 4 on page 2); every photo stays on the Dashboard and in Drive.${pickOk(r) ? ' Change them until the report is approved.' : ''}</p>` : ''}${photoGrid(r, c, { pick: pickOk(r), edit: inReview && r.source === 'field' && r.field?.pdf ? { draft: draftOf(r.id) } : null })}${inReview && r.source === 'field' && r.field?.pdf ? crewPicker(r, c) : ''}`, '', 'photos') : html`<p class="muted" id="sec-photos">${f.photos} photo${f.photos === 1 ? '' : 's'} in the PDF.</p>`) : ''}
    ${r.source === 'field' && !inReview ? replyBox(r, c) : ''}
  </div>`;
}

/**
 * v1.98.0 (owner, 6 Dec): "Add pictures from other crews": the crews' photos (Photos from crews) of this project on the
 * report's day, or another day chosen; a tap adds one to the report like a gallery picture (rejected ones are left out).
 */
const dayOf = t => { const d = new Date(t || 0); return Number.isNaN(+d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function crewPicker(r, c) {
  if (crewPick !== r.id) return '';
  const day = crewDay || r.date, d = draftOf(r.id), taken = new Set(d.added.map(p => p.from).filter(Boolean));
  const shots = (c.ws.workShots || []).filter(x => x.status !== 'rejected' && dayOf(x.at) === day && (x.photos || []).length);
  return html`<div class="box pad ph-crew"><div class="toolbar"><b>Pictures from other crews</b>
      <label class="small">Day <input type="date" data-chg="phCrewDay" value="${day}" aria-label="Day of the crews' photos"></label>
      ${day !== r.date ? html`<button type="button" class="link" data-act="phCrewToday">Report day</button>` : ''}<span class="grow"></span>
      <button type="button" class="btn small" data-act="phCrewOpen" data-id="${r.id}">Close</button></div>
    ${shots.length ? html`<div class="ph-grid">${shots.flatMap(x => x.photos.map((u, i) => { const has = taken.has(`${x.id}#${i}`);
      return html`<figure class="ph"><img src="${u}" alt="${x.taskName || 'Crew photo'}"><figcaption>${clock(x.at)} · ${x.byName || ''}${x.taskName ? ` · ${x.taskName}` : ''}
        <button type="button" class="btn small ${has ? '' : 'primary'}" data-act="phCrewTake" data-id="${r.id}" data-s="${x.id}" data-i="${i}" ${has ? 'disabled' : ''}>${has ? '✓ Added' : '+ Add'}</button></figcaption></figure>`; }))}</div>`
      : html`<p class="muted">No photos from crews on ${fmtDate(day)}. Choose another day.</p>`}</div>`;
}

/** The office comments pinned to a section, shown beside its heading. */
const pinned = (r, id) => {
  const n = (r.pins || []).filter(p => p.section === id).length;
  return n ? html` <span class="chip warn">${n} comment${n === 1 ? '' : 's'}</span>` : '';
};

/** The checks above a report under review: each is a link to the section it is about. */
function checkStrip(r, c) {
  const checks = checksOf(r, { ws: c.ws, rows: c.sched.rows, hoursPerDay: billingOf(c.project).hoursPerDay });
  return html`<div class="checks" role="list" aria-label="Checks before approving">${checks.map(k => html`
    <button type="button" role="listitem" class="check-tile ${k.level}" data-act="toSection" data-s="${k.section}" title="Go to ${sectionLabel(k.section)}">
      <b>${k.level === 'ok' ? '✓' : k.level === 'bad' ? '✕' : '!'} ${k.label}</b><span>${k.text}</span></button>`)}</div>`;
}

/** Comments pinned to sections of the report under review; they go to the site with Send back, Comment or Approve. */
function pinBox(r) {
  return html`<div class="pins">
    ${(r.pins || []).length ? html`<ul class="plain">${r.pins.map((p, i) => html`<li><b>${sectionLabel(p.section)}:</b> ${p.text} <button type="button" class="link" data-act="unpin" data-id="${r.id}" data-i="${i}">Remove</button></li>`)}</ul>` : ''}
    <div class="pin-add">
      <select aria-label="Section the comment is about">${options(SECTIONS.map(([k, label]) => [k, label]), 'work')}</select>
      <input placeholder="Comment on that section, e.g. add the cladding amount for Zone D" aria-label="Comment on the section">
      <button type="button" class="btn small" data-act="pin" data-id="${r.id}">Add comment</button>
    </div>
  </div>`;
}

/** Opens the Drive folder that holds the report's PDF. A report that came before Field Report's script 7.26.0 does not know
 * its folder until the next check: Drive is then searched for the file's name instead. */
const locate = (x, f) => (x.folderId
  ? html`<a class="btn small" href="https://drive.google.com/drive/folders/${encodeURIComponent(x.folderId)}" target="_blank" rel="noopener" title="Opens the Drive folder of ${f.pdf || 'this report'}">Locate the file in Drive</a>`
  : f.pdf || x.pdfId ? html`<a class="btn small" href="https://drive.google.com/drive/search?q=${encodeURIComponent(f.pdf || x.pdfId)}" target="_blank" rel="noopener" title="Searches Google Drive for ${f.pdf || 'the file'}">Locate the file in Drive</a>` : '');
/** Site users never get the report PDF, its papers or its Drive folder (v0.22.6): the client PDF is the office's. */
const isSiteUser = c => c.role === 'site';
const pdfLink = (r, c) => {
  const x = isSiteUser(c) ? {} : fileOf(c.ws, r);
  return x.pdfId ? html`<span class="actions left"><a href="https://drive.google.com/file/d/${x.pdfId}/view" target="_blank" rel="noopener">Open the Field Report PDF</a>${locate(x, r.field || {})}</span>` : '';
};

/** v0.26.0: the "Checked by" signature a Field Report brings (FR release 1), when the checker already signed there. */
const fieldSig = r => (r.field?.checked?.sig || r.field?.checkSig || '');
const at = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${fmtDate(iso.slice(0, 10))} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; };

/* v1.95.0 (owner, 2 Dec): "Checked by" moved to My settings (signerBox in ui/prices.js); the bar shows who signs. */

/** v1.72.0 (owner, 18 Nov; FR 3.7.0): sent with fewer than 12 photos and why. For the office only: never for a site account, never on the PDF. */
export const fewSent = (r, c) => {
  const x = r.field?.fewPhotos;
  return x && x.why && c?.role !== 'site' ? html`<p class="notice warn no-print">Submitted with ${x.n} photo${x.n === 1 ? '' : 's'} – ${x.why}</p>` : '';
};
/** Who approved and signed, and when: in Central Hub's history of the report, not on its PDF. */
/** v0.30.0: a report sent from the site without a connection: when Send was pressed and when it reached the office. */
export function offlineSent(f) {
  const p = Date.parse(f?.pressedAt || ''), a = Date.parse(f?.receivedAt || '');
  return p && a && a - p >= 2 * 60e3 ? `Sent offline: Send pressed ${at(f.pressedAt)}, reached the office ${at(f.receivedAt)}` : '';
}

function approvalLine(r) {
  const a = r.approval;
  if (!a && !r.approvedBy) return '';
  return html`<div class="sig-check approved no-print"><span class="muted">Approved and signed by <b>${a?.by || r.approvedBy}</b>${a?.title ? `, ${a.title}` : ''}${(a?.at || r.approvedAt) ? `, ${at(a?.at || r.approvedAt)}` : ''}${a?.from === 'field' ? ' (signature given in Field Report)' : ''}.</span>${a?.sig ? html`<img src="${a.sig}" alt="Signature of ${a.by}">` : ''}</div>`;
}

/**
 * The approver's decision on a report under review (v0.20.0). Approve applies the figures above to the schedule,
 * counts the day's attendance, pay and labour cost, and tells the site; Send back and Comment only write to the site.
 */
function decideBar(r, c, tasks = 0, title = '') {
  // v1.95.0 (owner, 2 Dec): one line: title left; Approve and the other actions right. One message field opens only
  // for the action chosen (its words, required or not, and its button follow it); "Checked by" is set in My settings.
  const field = r.source === 'field', n = (r.pins || []).length, busy = sending.has(r.id) ? 'disabled' : '';
  const me = signerOf(store.profile), signed = fieldSig(r) || (me.name && me.sig);
  const mode = ACT[actMode] && (field || actMode === 'approve') ? actMode : '';
  const a = ACT[mode];
  // v1.106.0 (owner, 12 Dec: "the review of some reports doesn't open"): a way back to the list, and the other reports
  // waiting, one tap each (before, the list was hidden while a report was open and only More… > Later went back)
  const others = (c.ws.reports || []).filter(x => x.review === 'pending' && x.id !== r.id).sort((a, b) => b.date.localeCompare(a.date));
  return html`<div class="decide reply rv-bar">
    <div class="rv-row">
      <button class="btn ghost small" type="button" data-act="rvBack" title="Back to the reports to approve">← All reports</button>
      ${title}<span class="grow"></span>
      ${store.canApprove ? (signed ? html`<span class="muted small" title="Checked by, from ${fieldSig(r) ? 'Field Report' : 'My settings'}">✓ ${fieldSig(r) ? r.field?.checked?.by || 'Signed in Field Report' : me.name}</span>`
        : html`<a class="chip warn" href="#mine" title="Approve needs your name and signature: set them once in My settings">Set signature</a>`) : ''}
      ${store.canApprove ? html`<button class="btn primary" ${busy} formnovalidate title="${approveSummary(r, tasks, billingOf(c.project).hoursPerDay)}">Approve</button>` : html`<span class="chip warn">Only the Admin and approvers can approve</span>`}
      <select data-chg="rvAction" data-id="${r.id}" aria-label="Other actions">
        <option value="">More…</option>
        ${store.canApprove ? html`<option value="approve" ${mode === 'approve' ? 'selected' : ''}>Approve with a comment</option>` : ''}
        ${field ? html`<option value="changes" ${mode === 'changes' ? 'selected' : ''}>Send back${n ? ` (${n} section comment${n === 1 ? '' : 's'})` : ''}</option><option value="comment" ${mode === 'comment' ? 'selected' : ''}>Comment</option>` : ''}
        <option value="later">Later</option>
      </select>
    </div>
    <div class="rv-row rv-msg" ${a ? '' : 'hidden'}>
      <textarea name="msg" rows="1" placeholder="${a ? a.ph(r) : ''}" aria-label="${a ? a.ph(r) : 'Message'}" ${a?.req ? 'required' : ''} ${a ? '' : 'disabled'} data-fk="rv-msg"></textarea>
      ${mode === 'approve' ? html`<button class="btn primary" ${busy}>Approve</button>`
        : html`<button class="btn primary" type="button" data-act="reply" data-id="${r.id}" data-d="${mode || 'comment'}" ${busy}>${a ? a.go : 'Send'}</button>`}
      <button class="btn ghost" type="button" data-act="rvClose">Cancel</button>
      ${field ? html`<details class="rv-pins"><summary class="link">Section comments${n ? ` (${n})` : ''}</summary>${pinBox(r)}</details>` : ''}
    </div>
    ${others.length ? html`<div class="rv-row rv-others no-print"><span class="muted small">Also to approve:</span>${others.map(x => html`<button class="btn small" type="button" data-act="review" data-fresh data-id="${x.id}">${x.field?.no ? `No. ${x.field.no} · ` : ''}${fmtDate(x.date)}</button>`)}</div>` : ''}
    ${replyNotice || notice ? html`<p class="muted small rv-note">${replyNotice || notice}${needSigner ? html` <a href="#mine">Open My settings</a>` : ''}</p>` : ''}
  </div>`;
}

/** v1.95.0: the action chosen in the bar's menu: its field's words, whether a message is required, and its button. */
let actMode = '', needSigner = false;
const ACT = {
  approve: { ph: () => 'Comment (optional), sent with Approve', req: false, go: 'Approve' },
  changes: { ph: r => `Reason for sending back to ${r.by}`, req: true, go: 'Send back' },
  comment: { ph: r => `Comment to ${r.by}`, req: true, go: 'Send comment' },
};

/** Status of a field report in the Field Report app, the conversation so far, and the reply to its preparer. */
function replyBox(r, c) {
  const f = r.field;
  const [label, cls] = FIELD_STATUS[f.status] || FIELD_STATUS.submitted;
  const send = (decision, text, primary) => html`<button class="btn small ${primary ? 'primary' : ''}" type="button" data-act="reply" data-id="${r.id}" data-d="${decision}" ${sending.has(r.id) ? 'disabled' : ''}>${text}</button>`;
  return html`<div class="reply">${fewSent(r, c)}
    <span><span class="muted">In Field Report</span> ${chip(label, cls)}${f.reviewedBy ? html` <span class="muted">by ${f.reviewedBy}</span>` : ''}</span>
    ${stepsOf(r).length ? html`<ul class="plain report-steps">${stepsOf(r).slice(0, 12).map(x => html`<li><b>${STEP_WORD[x.kind] || x.kind}</b> <span class="muted">${stamp(x.at)}${x.by ? ` · ${x.by}` : ''}</span>${x.text ? html` ${x.text}` : ''}</li>`)}</ul>` : ''}
    ${c.role === 'site' ? '' : html`
      <textarea rows="2" placeholder="Message to ${r.by}: what to correct, or a comment" aria-label="Message to the person who prepared the report"></textarea>
      <div class="actions left">
        ${f.status === 'approved' ? send('reopen', 'Reopen for the site') : html`${send('changes', 'Send back for changes', true)}${send('approve', 'Approve')}`}
        ${send('comment', 'Comment only')}
        <span class="muted">${replyNotice}</span>
      </div>`}
  </div>`;
}

/** v0.31.0: opened as Spotlight (its own tab) or as the Daily field report. */
let spotPage = false, reviewPage = false;   // v1.75.0: Review (the past reports) is its own tab
export function preset(p = {}) { spotPage = !!p.spot; reviewPage = !!p.review; }

// v0.80.0: the consultant's answer, looked up once per link while Reports is open (the server also copies it)
const diaryChecked = new Set();
function diaryLookUp(c) {
  for (const r of c.ws.reports || []) {
    if (r.diary?.status !== 'sent' || !r.diary.link || diaryChecked.has(r.diary.link)) continue;
    diaryChecked.add(r.diary.link);
    Promise.resolve(store.readDoc(`company/main/sisigned/${r.diary.link}`)).then(s => {
      if (s && maySendDiary(store.role, store.ranks)) store.update(ws => { const x = ws.reports.find(y => y.id === r.id); if (x?.diary?.status === 'sent') x.diary = { ...x.diary, ...fromSigned(s) }; });
    }).catch(() => {});
  }
}

export function render(c) {
  diaryLookUp(c);
  if (spotPage) return store.isAdmin || (store.ranks || []).includes('hr_assistant') ? html`<div class="side">${spotCard(c)}</div>` : '';   // v0.50.1: and HR
  const { ws, project } = c;
  const cur = underReview(ws);
  const tasks = reportable(c);
  const trades = tradeList(ws, cur);
  const crew = new Map((cur?.manpower || []).map(m => [m.trade, m]));
  const lead = ws.team.find(m => /site|engineer|foreman/i.test(m.role)) || ws.team[0];
  const reports = [...ws.reports].sort((a, b) => b.date.localeCompare(a.date));
  const pending = reports.filter(r => r.review === 'pending');
  // v0.55.0: a site report is corrected with Field Report's own weather words, so its PDF picture fits
  const words = cur?.source === 'field' ? FR_WEATHER : WEATHER;
  const weather = cur?.weather && !words.includes(cur.weather) ? [cur.weather, ...words] : words;
  const last = reports.find(r => r.field?.hours?.start)?.field.hours || { start: '08:00', end: '17:00' };
  const equipment = Array(eqRows).fill('');
  const mpShown = t => shownTrades.has(t) || Number(crew.get(t)?.count) > 0 || Number(crew.get(t)?.ot) > 0;

  // quantities read from the site's text, offered as starting values
  const text = cur?.field ? [...(cur.field.progress || []), ...(cur.field.extra || []).flatMap(x => x.items || [])] : [];
  // What the site entered against a task is used exactly; text is only read for a quantity where it entered none.
  const reported = cur ? reportedByTask(cur.field, billingOf(project).hoursPerDay) : {};
  const suggested = cur ? { ...suggestQuantities(text, tasks.filter(t => t.qtyTotal)), ...reported } : {};
  const entry = id => cur?.entries.find(e => e.taskId === id);
  const cfg = fieldConfig.get();
  const back = sentBack && ws.reports.find(r => r.id === sentBack.id);
  const viewed = !cur && viewing ? ws.reports.find(r => r.id === viewing) : null;
  const open = cur || viewed;
  const doc = docOf && !isSiteUser(c) ? ws.reports.find(r => r.id === docOf) : null;
  if (doc) return docView(doc, c);

  // v1.96.0 (owner, 2 Dec): the progress figures and the crew, in their own sections on the Review page (one place to edit)
  const progressTable = html`
        ${tasks.length ? html`
          <table class="table compact">
            <thead><tr><th>Task</th><th class="r">Done</th><th class="r">Delay (days)</th><th>Location, note or delay reason</th></tr></thead>
            <tbody>${tasks.map(r => html`
              <tr>
                <td>${r.name}${r.qtyTotal ? html`<span class="muted note">${num(r.qtyTotal - r.qtyDone)} of ${num(r.qtyTotal)} ${r.unit || ''} remaining</span>` : ''}</td>
                <td class="r nowrap">${r.qtyTotal
                  ? html`<input class="narrow" type="number" name="q_${r.id}" min="0" step="any" placeholder="0" value="${entry(r.id)?.qty || suggested[r.id]?.qty || ''}" title="Quantity installed that day" aria-label="Quantity installed, ${r.name}"> <span class="muted unit">${r.unit || ''}</span>`
                  : html`<input class="narrow" type="number" name="p_${r.id}" min="0" max="100" value="${entry(r.id)?.progress ?? reported[r.id]?.pct ?? r.progress}" title="Percent complete so far" aria-label="Percent done, ${r.name}"> <span class="muted unit">%</span>`}</td>
                <td class="r"><input class="narrow" type="number" name="d_${r.id}" min="0" step="any" value="${entry(r.id)?.delayDays || reported[r.id]?.delayDays || 0}" aria-label="Delay days, ${r.name}"></td>
                <td><input name="n_${r.id}" value="${entry(r.id)?.note || suggested[r.id]?.note || ''}" aria-label="Note, ${r.name}"></td>
              </tr>`)}</tbody>
          </table>` : html`<p class="empty">No open tasks to report on. Add tasks on the Schedule screen.</p>`}`;
  const manpowerTable = html`
        ${trades.length ? html`<table class="table compact mp-table"><thead><tr><th>Trade</th><th class="num">People</th><th class="num">Overtime, h</th></tr></thead>
          <tbody>${trades.map((t, i) => html`<tr ${mpShown(t) ? '' : 'hidden'}><td>${t}</td>
            <td class="num"><input type="number" name="m_${i}" min="0" value="${crew.get(t)?.count || 0}" aria-label="${t}, people on site"></td>
            <td class="num"><input type="number" name="o_${i}" min="0" step="any" placeholder="0" value="${crew.get(t)?.ot || ''}" aria-label="${t}, overtime hours"></td></tr>`)}</tbody>
          <tfoot><tr><th>Total</th><th class="num">${trades.reduce((n, t) => n + (Number(crew.get(t)?.count) || 0), 0)}</th><th class="num">${trades.reduce((n, t) => n + (Number(crew.get(t)?.ot) || 0), 0) || ''}</th></tr></tfoot></table>` : ''}
        ${trades.some(t => !mpShown(t)) ? html`<select data-chg="addTrade" aria-label="Add manpower"><option value="">+ Add manpower…</option>${trades.filter(t => !mpShown(t)).map(t => html`<option>${t}</option>`)}</select>` : ''}
        ${trades.length ? '' : html`<p class="muted">Add trades and their day rates under Settings, Labour day rates.</p>`}`;
  // v1.92.0 (owner, 2 Dec): the title, the approval buttons and the approval sections stay frozen on top; the details scroll
  const title = html`<h2>${back ? `Field report, ${fmtDate(back.date)}` : cur ? `Field report to approve, ${fmtDate(cur.date)}` : 'Daily report'}${cur?.field?.no ? html` <span class="muted">No. ${cur.field.no}</span>` : ''}</h2>`;
  const formCard = html`
    <section class="card${cur ? ' rv-card' : ''}">
      ${cur && !back ? '' : title}
      ${back ? html`
        <div class="sent-back">
          <p><b>${sentBack.decision === 'changes' ? `Sent back to ${back.by} for changes.` : `Approved. ${back.by} has been notified.`}</b></p>
          ${sentBack.text ? html`<p class="muted">Your message: ${sentBack.text}</p>` : ''}
          <p class="muted">It stays in the list as "Sent back to site". When the corrected report is filed, it comes back here by itself within a few minutes.</p>
          <button class="btn primary" type="button" data-act="goBack" data-fresh>Go back</button>
        </div>` : ''}
      <form data-form="report" class="form" ${back ? 'hidden' : ''}>
        ${cur ? html`<div class="rv-head">${decideBar(cur, c, Object.keys(suggested).length, title)}</div>` : ''}
        ${cur ? checkStrip(cur, c) : ''}
        ${cur ? sheet(cur, c, { reviewing: true, edit: mayEditReport() ? { progress: progressTable, manpower: manpowerTable, weathers: weather } : null }) : ''}
        ${cur ? html`<input type="hidden" name="date" value="${cur.date}">` : html`
        <div class="grid4">
          <label>Date <input type="date" name="date" value="${cur?.date || c.today}" max="${c.today}" required ${cur ? 'readonly' : ''}></label>
          <label>Prepared by <input name="by" list="team-names" value="${cur?.by || lead?.name || ''}" required>
            <datalist id="team-names">${ws.team.map(m => html`<option value="${m.name}"></option>`)}</datalist></label>
          ${cur ? '' : html`<label>Position <input name="position" value="${lead?.role || ''}"></label>`}
          <label>Weather <select name="weather">${options(weather.map(w => [w, w]), cur?.weather || 'Clear')}</select></label>
          ${cur ? '' : html`
            <label>Temperature, °C <input type="number" name="temp" step="any"></label>
            <label>Ground <select name="ground">${options(GROUND.map(g => [g, g]), 'Dry')}</select></label>
            <label>Work started <input type="time" name="start" value="${last.start}"></label>
            <label>Work finished <input type="time" name="end" value="${last.end}"></label>`}
        </div>

        ${cur ? '' : html`
          <h3>Safety</h3>
          <div class="grid3">
            <label>Incidents <select name="safety">${options(SAFETY.map(s => [s, s === 'None' ? 'No incidents or near misses' : s]), 'None')}</select></label>
            <label class="check"><input type="checkbox" name="toolbox" checked> Toolbox talk held</label>
            <label>Safety notes <input name="safetyNotes"></label>
          </div>

          <h3>Work delay, hours</h3>
          <div class="grid3">${DELAY_KINDS.map((k, i) => html`
            <label>${k} <input type="number" name="dl_${i}" min="0" step="any" placeholder="0"></label>`)}</div>`}`}

        ${cur ? '' : html`<h3>Progress against the schedule</h3>${progressTable}`}
        ${cur ? '' : html`<label>Progress summary, one item per line
          <textarea name="summary" rows="3" placeholder="e.g. Installed 25 pcs roof sheeting between Axis 04 and 08"></textarea></label>`}

        ${cur ? '' : html`<h3>Manpower on site</h3>${manpowerTable}`}

        ${cur ? '' : html`
          <h3>Equipment</h3>
          <datalist id="eq-known">${knownEquipment(ws).map(n => html`<option value="${n}"></option>`)}</datalist>
          ${equipment.length ? html`<table class="table compact">
            <thead><tr><th>Equipment</th><th class="r">Qty</th><th class="r">Hours</th><th>Status</th></tr></thead>
            <tbody>${equipment.map((name, i) => html`
              <tr>
                <td><input name="en_${i}" value="${name}" list="eq-known" placeholder="Equipment name" aria-label="Equipment name"></td>
                <td class="r"><input class="narrow" type="number" name="eq_${i}" min="0" placeholder="0" aria-label="Quantity"></td>
                <td class="r"><input class="narrow" type="number" name="eh_${i}" min="0" step="any" placeholder="0" aria-label="Hours"></td>
                <td><select name="es_${i}" aria-label="Status">${options(EQUIPMENT_STATUS.map(s => [s, s]), 'Active')}</select></td>
              </tr>`)}</tbody>
          </table>` : ''}
          <button class="btn small" type="button" data-act="addEquip">+ Add equipment</button>

          <label>Notes, one per line <textarea name="notes" rows="2"></textarea></label>
          <label>Next day schedule, one activity per line <textarea name="plan" rows="2"></textarea></label>
          <div class="request">
            <label>Site request or issue (opens a follow-up automatically)
              <input name="issue" placeholder="e.g. Need second mobile crane from Thursday"></label>
            <label>Priority <select name="priority"><option>Normal</option><option>Urgent</option></select></label>
          </div>`}

        ${cur ? '' : html`<div class="actions left">
          <button class="btn primary">Submit report</button>
          <button class="btn ghost" type="button" data-fresh data-act="clearForm" title="Clear everything typed in this form">Cancel</button>
          <span class="muted">${notice}</span>
        </div>`}
      </form>
    </section>`;

  const fieldCard = c.role === 'site' ? '' : html`
    <section class="card">
      <div class="toolbar">
        <h2>From Field Report</h2><span class="grow"></span>
        <span class="muted" id="fr-checked">${autoLine(project, cfg)}</span>
        <button class="btn" data-act="pull" ${busy ? 'disabled' : ''}>${busy ? 'Getting reports…' : 'Check now'}</button>
      </div>
      ${fieldNotice ? html`<p class="muted">${fieldNotice}</p>` : ''}
      ${pending.length ? html`<ul class="list">${pending.map(r => html`
        <li class="row">
          <span class="row-main">
            <span><b>${fmtDate(r.date)}</b> ${r.field?.status === 'changes' ? chip('Sent back to site', 'high') : chip('To approve', 'warn')}</span>
            <span class="muted">${r.field?.nowork ? `No work: ${r.field.reason}` : `${r.by}, ${sum(r.manpower || [], m => m.count)} on site, report No. ${r.field?.no || ''}`}</span>
          </span>
          <button class="btn small ${r.id === reviewing ? '' : 'primary'}" data-act="review" data-fresh data-id="${r.id}">Review</button>
        </li>`)}</ul>` : ''}
      ${connected(project) ? '' : html`<p class="muted">Not connected to Field Report yet. Set it up under <a href="#links">Settings, Field Report and import</a>.</p>`}
    </section>`;

  const pick = periodChoices(reports.map(r => r.date), period);
  const people = peopleOf(reports);
  if (byWho && !people.includes(byWho)) byWho = '';   // another project
  const shown = reports.filter(r => inPeriod(r.date, period) && byPerson(r, byWho));
  const listCard = html`
    <section class="card">
      <div class="toolbar">
        <h2>History</h2><span class="muted">${shown.length === reports.length ? reports.length : `${shown.length} of ${reports.length}`}</span><span class="grow"></span>
        <select data-chg="period" data-f="year" aria-label="Year"><option value="0">Every year</option>${options(pick.years.map(y => [y, String(y)]), period.year)}</select>
        <select data-chg="period" data-f="month" aria-label="Month"><option value="0">Every month</option>${options(pick.months.map(m => [m, monthName(m)]), period.month)}</select>
        <select data-chg="period" data-f="week" aria-label="Week"><option value="0">Every week</option>${options(pick.weeks.map(w => [w, `Week ${w}`]), period.week)}</select>
        ${people.length > 1 ? html`<select data-chg="repWho" aria-label="Person"><option value="">Everyone</option>${options(people.map(n => [n, n]), byWho)}</select>` : ''}
      </div>
      ${findCard(c, reports)}
      ${findId ? '' : shown.length ? groupedList(c, shown, reports, r => html`
        <li class="stack">
          <div class="row top">
            <span class="row-main">
              <span><b>${fmtDate(r.date)}</b> ${r.field?.no ? html`<span class="muted">No. ${r.field.no}</span>` : ''} ${r.source === 'field' ? chip('Field Report', 'info') : ''} ${engChip(r, c)} ${r.review === 'pending' && !store.canApprove ? chip('To approve', 'warn') : ''}</span>
              <span class="muted">${r.field?.nowork ? `No work: ${r.field.reason}`
                : `${r.by}${r.weather ? `, ${r.weather}` : ''}, ${sum(r.manpower || [], m => m.count)} on site, ${r.entries?.length || 0} task${r.entries?.length === 1 ? '' : 's'} updated`}</span>
            </span>
            ${r.review === 'pending' && store.canApprove ? html`<button class="btn small primary" data-act="quickApprove" data-fresh data-id="${r.id}" title="Approves the report as the site sent it (Open to read it, correct it or send it back)">Approve</button>` : ''}
            <button class="btn small" data-act="openReport" data-fresh data-id="${r.id}" title="Read it with its PDF on top and the history beside it">Open</button>
            ${isSiteUser(c) ? '' : html`<button class="btn small" data-act="openDoc" data-fresh data-id="${r.id}" title="The formal report to print or send">Daily site report</button>`}
            <button class="btn ghost small" data-act="toggle" data-id="${r.id}">${expanded.has(r.id) ? 'Hide' : 'Show all'}</button>
          </div>
          ${r.editLog?.length ? html`<span class="muted small">Changed by the office: ${r.editLog.length} change${r.editLog.length === 1 ? '' : 's'}, last by ${r.editLog[r.editLog.length - 1].by}</span>` : ''}
          ${expanded.has(r.id) ? html`${editLogList(r)}${sheet(r, c)}` : ''}
        </li>`) : html`<p class="empty">${reports.length ? 'No reports in this period.' : 'No reports yet.'}</p>`}
      ${binBody()}
    </section>`;

  // Reading a report: the details or the form to confirm it, its PDF beside it. v1.92.0: the history is under Daily report.
  if (open) {
    return html`
      <div class="rv">
        <div class="rv-main">
          ${cur ? formCard : readCard(open, c)}
          ${binBody()}
        </div>
        <aside class="rv-side">
          ${pdfCard(open, c)}
        </aside>
      </div>`;
  }
  // v1.75.0 (owner, 19 Nov): Daily report and Review are two tabs of Reports. v1.92.0 (owner, 2 Dec): From Field Report
  // (the reports to approve) is directly under Review; History (every report) is under Daily report
  return html`<div class="side">${reviewPage && !back ? fieldCard || listCard : html`${formCard}${back ? '' : listCard}`}</div>`;
}

/** v0.80.0: the screen's style rules of the report sheet (colours, sections, photos), for the consultant's copy. */
const sheetCss = () => [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } })
  .map(x => x.cssText).filter(t => !t.startsWith('@') && /^:root|dsr|\.paper|ph-|photo/.test(t.slice(0, 160))).join('\n');

/** v0.80.0: the consultant's part of an approved report: Send to sign, the link again, or the answer. */
function diaryButton(r, c) {
  const con = consultantOf(c.project), d = r.diary;
  if (!con.on || r.review === 'pending') return '';   // approved, or entered in Central Hub
  if (d?.status && d.status !== 'sent') return chip(`${DIARY_STATUS[d.status]}${d.consultant?.name ? `: ${d.consultant.name}` : ''}`, DIARY_TONE[d.status]);
  if (!maySendDiary(store.role, store.ranks)) return d ? chip(DIARY_STATUS.sent, 'warn') : '';
  return d ? html`${chip(DIARY_STATUS.sent, 'warn')}<button class="btn" data-act="diarySend" data-id="${r.id}" data-again>Send the link again</button>`
    : html`<button class="btn" data-act="diarySend" data-id="${r.id}" title="The consultant reads this report and signs it (site diary)">Send to the consultant to sign</button>`;
}

/** The report as the Daily Site Report, with Print, Email as PDF and WhatsApp. The attendance page is the office's only. */
function docView(r, c) {
  const office = store.isAdmin || c.role === 'office';
  return html`
    <div class="toolbar no-print">
      <button class="btn small" data-act="closeDoc" data-fresh>‹ Back</button>
      <b>Daily site report</b><span class="muted">${fmtDate(r.date)}${r.field?.no ? `, No. ${r.field.no}` : ''}. ${notice}</span><span class="grow"></span>
      ${office && !brief ? html`<label class="check"><input type="checkbox" data-chg="withAtt" ${withAtt ? 'checked' : ''}> With the attendance page (office copy)</label>` : ''}
      ${diaryButton(r, c)}
      <button class="btn" data-act="emailDoc" data-id="${r.id}">Email as PDF</button>
      <button class="btn" data-share title="Send this report as a PDF file on WhatsApp or Telegram">WhatsApp / Telegram</button>
      <button class="btn primary" data-act="printDoc">Print</button>
    </div>
    <section class="card sheet dsr-sheet">${dailyDoc(r, c, { office: office && withAtt })}</section>`;   // v0.32.0: no client brief
}

/** v1.96.0 (owner, 2 Dec): the report's change log: section, field, old and new value, who and when, newest first. */
function editLogList(r) {
  const list = [...(r.editLog || [])].reverse();
  if (!list.length) return '';
  return html`<details class="edit-log no-print"><summary><b>Changes by the office (${list.length})</b></summary>
    <table class="table compact rep-table"><thead><tr><th>Section</th><th>Field</th><th>Old</th><th>New</th><th>By</th><th>When</th></tr></thead>
    <tbody>${list.map(x => html`<tr><td>${x.section}</td><td>${x.field}</td><td>${x.old}</td><td>${x.new}</td><td>${x.by}</td><td class="nowrap">${at(x.at)}</td></tr>`)}</tbody></table></details>`;
}

/** v1.96.0 (owner, 2 Dec): a report with edits not approved yet: a warning before leaving it (another page, Later, closing). */
let dirtyId = null;
let crewPick = null, crewDay = '';   // v1.98.0: the report whose "pictures from other crews" list is open, and the day it shows
const askLeave = () => !dirtyId || confirm('Your changes to this report are not saved. They are saved when you approve it. Leave without saving?');
const leftReport = () => { if (reviewing) dropMore(reviewing); dirtyId = null; };   // v1.98.0: and the lines added with + Add
if (typeof document !== 'undefined') {
  document.addEventListener('input', e => { if (e.target.closest?.('form[data-form="report"] [data-fx], form[data-form="report"] .rep-doc input, form[data-form="report"] .rep-doc select')) dirtyId = reviewing || dirtyId; }, true);
  document.addEventListener('change', e => { if (e.target.closest?.('form[data-form="report"] .rep-doc')) dirtyId = reviewing || dirtyId; }, true);
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || !dirtyId || /^#(reports|review)$/.test(a.getAttribute('href'))) return;
    if (askLeave()) leftReport(); else { e.preventDefault(); e.stopPropagation(); }
  }, true);
  addEventListener('beforeunload', e => { if (dirtyId) { e.preventDefault(); e.returnValue = ''; } });
}

/** v1.96.0 (owner, 2 Dec): the GM, Admin and PE (approvers) edit every section of a report waiting for approval; others read it. */
const mayEditReport = () => store.canApprove && !store.readOnly;

/** v1.59.0 (owner, 12 Nov): the PE or GM (an approver) changes the 12 client photos until the report is approved. */
const pickOk = r => store.canApprove && r.source === 'field' && r.review !== 'done';

/* v1.90.0 (owner, 25 Nov): photo edits show at once in the PDF on the page (a preview made here; Drive's PDF changes on save). */
const previews = new Map();   // report id -> { key, url, busy, want, timer }
const editKey = d => (d.gone.length || d.added.length || Object.keys(d.cap).length ? JSON.stringify([d.cap, d.gone, d.added.map(p => [p.id, p.cap])]) : '');
// v1.92.0 (owner, 2 Dec): no new PDF on every touch: one rebuild a moment after the last saved edit
export const PREVIEW_WAIT_MS = 1200;
function previewOf(r, c) {
  const d = draftOf(r.id), key = editKey(d), pv = previews.get(r.id) || {};
  if (!key) return null;
  if (pv.key !== key && pv.want !== key) {
    clearTimeout(pv.timer);
    previews.set(r.id, { ...pv, want: key, timer: setTimeout(() => buildPreview(r, c), PREVIEW_WAIT_MS) });
  }
  return previews.get(r.id);
}
function buildPreview(r, c) {
  const pv = previews.get(r.id) || {}, key = editKey(draftOf(r.id));
  if (!key || pv.key === key) return;
  if (pv.busy) { previews.set(r.id, { ...pv, timer: setTimeout(() => buildPreview(r, c), PREVIEW_WAIT_MS) }); return; }
  previews.set(r.id, { ...pv, busy: true });
  frPreview(c, r, draftOf(r.id), officeFull).catch(() => '').then(url => {
    const now = previews.get(r.id) || {};
    if (now.url && url) { const old = now.url; setTimeout(() => URL.revokeObjectURL(old), 15000); }   // the dock shows it until the new one has loaded
    previews.set(r.id, { ...now, key, url: url || now.url || '', busy: false });
    if (editKey(draftOf(r.id)) !== key) previews.set(r.id, { ...previews.get(r.id), want: '', timer: setTimeout(() => buildPreview(r, c), PREVIEW_WAIT_MS) });
    store.notify();
  });
}

/** The report's own PDF, shown from Google Drive. */
function pdfCard(r, c) {
  const f = r.field || {};
  if (f.nowork) return html`<section class="card"><h3>No work this day</h3><p class="muted">${f.reason || ''}${f.note ? ` (${f.note})` : ''}</p></section>`;
  if (isSiteUser(c)) return '';
  const x = fileOf(c.ws, r);
  // v0.54.0 (20b): the same PDF as Field Report, drawn here by its own builder (ui/frpdf.js), and the client copy
  const same = r.source === 'field' ? html`<button class="btn small" data-act="frPdf" data-id="${r.id}" title="The report PDF (one for everyone, v1.62.0), made here from the report Field Report keeps in the database">PDF</button>${
    r.review === 'done' && r.field?.pdf && store.canApprove ? html` <button class="btn small" data-act="frToDrive" data-id="${r.id}" title="Makes the approved PDF (approver's name and signature) and puts it in Drive beside the site's PDF (v1.97.0)">To Drive</button>` : ''}` : '';
  if (!x.pdfId) {
    return html`<section class="card"><div class="toolbar"><h3>Report PDF</h3><span class="grow"></span>${same}</div><p class="muted">${r.source === 'field' ? 'No PDF came with this report.' : 'This report was typed in Central Hub, so there is no Field Report PDF.'}</p></section>`;
  }
  return html`<section class="card">
    <div class="toolbar"><h3>Field Report PDF, ${fmtDate(r.date)}</h3><span class="grow"></span>${same}
      <a class="btn small" href="https://drive.google.com/file/d/${x.pdfId}/view" target="_blank" rel="noopener">Open in Drive</a>${locate(x, f)}</div>
    ${(() => { const pv = r.source === 'field' && r.review === 'pending' ? previewOf(r, c) : null;
      // v1.92.0: a place on the page only; the PDF frame itself stays on the screen across redraws (ui/pdfdock.js)
      const drive = `https://drive.google.com/file/d/${x.pdfId}/preview`;
      const ov = pv ? null : officePdfOf(c, r);
      if (ov) return html`<p class="chip info">Office version ${ov.v}${ov.busy ? ' · making the PDF…' : ov.failed ? ': the PDF could not be made here, Drive shows the site’s PDF' : ', with the office’s changes'}.</p>
        ${pdfBar()}<div class="rv-pdf rv-pdf-slot" data-pdf="${ov.url ? `${ov.url}#view=FitV` : drive}" data-title="Office version ${ov.v} of ${fmtDate(r.date)}"></div>`;
      return pv ? html`<p class="chip info">Preview with your photo changes${pv.busy || pv.want !== pv.key ? ' · updating…' : ''}. Not saved yet: Approve saves them as a new office version.</p>
        ${pdfBar()}<div class="rv-pdf rv-pdf-slot" data-pdf="${pv.url ? `${pv.url}#page=2&view=FitV` : drive}" data-title="Preview of ${fmtDate(r.date)} with your changes"></div>`
      : html`${pdfBar()}<div class="rv-pdf rv-pdf-slot" data-pdf="${drive}" data-title="Field Report PDF of ${fmtDate(r.date)}"></div>
    <p class="muted">Shown through Google Drive: you need to be signed in to Google with access to the file.</p>`; })()}
    ${olderList(r, c)}${versionList(r)}
  </section>`;
}

/** v0.55.0: the office versions of a site report; the one shown is the newest, each older one opens as its PDF. */
function versionList(r) {
  const list = olderVersions(r), o = r.field?.office;
  if (!list.length && !o) return '';
  return html`<div class="older-reports"><h4>Versions</h4>
    ${o ? html`<p class="muted">Newest: version ${o.v || '?'}, corrected by the office (${o.by}${o.at ? `, ${at(o.at)}` : ''}): ${(o.changes || []).join('; ')}</p>` : ''}
    <ul>${list.map(v => html`<li>Version ${v.v} · ${v.office ? `corrected by the office (${v.by})` : `from the site (${v.by})`}${v.at ? ` · ${at(v.at)}` : ''}
      <button class="btn small" data-act="frPdf" data-id="${r.id}" data-v="${v.v}">PDF</button></li>`)}</ul></div>`;
}

/** v0.24.0: the other reports of the same day, older than the one shown: never discarded, each can be opened. */
function olderList(r, c) {
  const list = r.field?.older || [];
  if (!list.length || isSiteUser(c)) return '';
  return html`<div class="older-reports"><h4>Other reports of this day (${list.length})</h4>
    <ul>${list.map(o => {
      const x = fileOf(c.ws, { id: olderId(r.id, o) });
      return html`<li>No. ${o.no || '?'} · ${o.by || 'Site'}${o.at ? ` · sent ${fmtDate(o.at.slice(0, 10))} ${o.at.slice(11, 16)}` : ''}${o.version > 1 ? ` · version ${o.version}` : ''}
        ${x.pdfId ? html`<a class="btn small" href="https://drive.google.com/file/d/${x.pdfId}/view" target="_blank" rel="noopener">Open</a>` : html`<span class="muted">(${o.pdf || 'no PDF'})</span>`}</li>`;
    })}</ul></div>`;
}

/** A report that needs no confirming, read in full. */
function readCard(r, c) {
  return html`<section class="card">
    <div class="toolbar"><h2>Field report, ${fmtDate(r.date)}</h2>${r.field?.no ? html`<span class="muted">No. ${r.field.no}</span>` : ''} ${engChip(r, c)}${r.field?.replaced ? chip(`Replaced an older report${r.field.replaced !== '?' ? ` No. ${r.field.replaced}` : ''}`, 'warn') : ''}<span class="grow"></span>
      ${isSiteUser(c) ? '' : html`<button class="btn small primary" data-act="openDoc" data-fresh data-id="${r.id}" title="The formal report to print or send">Daily site report</button>`}
      ${r.source === 'field' && r.review === 'done' && r.field?.pdf && store.canApprove ? html`<button class="btn small" data-act="officeCorrect" data-id="${r.id}" title="Back to To approve; your corrections become a new office version">Correct</button>` : ''}
      <button class="btn ghost small" data-act="remove" data-id="${r.id}" title="Moves it to the recycle bin">Delete</button>
      <button class="btn small" data-act="closeView" data-fresh>Close</button></div>
    ${offlineSent(r.field) ? html`<p class="notice warn no-print">${offlineSent(r.field)}</p>` : ''}${fewSent(r, c)}${approvalLine(r)}
    ${editLogList(r)}
    ${(r.pastApprovals || []).map(a => html`<p class="muted no-print">Earlier approval of version ${a.v}: ${a.by}${a.at ? `, ${at(a.at)}` : ''}</p>`)}
    ${replyNotice ? html`<p class="callout ok"><b>✓</b> <span>${replyNotice}</span></p>` : notice ? html`<p class="callout ok"><b>✓</b> <span>${notice}</span></p>` : ''}
    ${sheet(r, c)}
  </section>`;
}

/** v0.26.0: deleted reports are in the hub's recycle bin (Admin settings); this line points there. */
function binBody() {
  if (!store.isAdmin || !binNotice) return '';
  return html`<p class="callout ok no-print" role="status"><b>✓</b> <span>${binNotice} <a href="#bin">Open the recycle bin</a></span></p>`;
}

/** The first time the page opens, clear what has been in the bin too long. Only the Admin can delete, so only the Admin does. */
export function onEnter() {
  const ws = store.ws;
  // older reports carry their PDF's Drive ids, which Site users can read: the office moves them out (v0.22.6)
  if (store.role !== 'site' && !store.loading && ws.reports.some(r => r.field && ('pdfId' in r.field || 'folderId' in r.field))) store.update(w => { movePdfIds(w); });
  // v0.26.0: a deleted report's line here only stops the import bringing it back; the hub's recycle bin keeps the report
  if (!store.isAdmin || !ws.trash?.some(t => ws.reports.some(r => r.id === t.record?.id))) return;
  store.update(w => { w.trash = w.trash.filter(t => !ws.reports.some(r => r.id === t.record?.id)); });
}

export const submits = {
  ...spotSubmits,
  report(fd, c) {
    const cur = underReview(c.ws);
    if (cur && !iMay('fr_approve')) { notice = 'Approving is not yours to do. Ask the Admin under Access rules.'; return false; }
    const date = cur?.date || fd.get('date') || c.today;
    const by = String(fd.get('by') ?? cur?.by ?? '').trim();
    const entries = [];
    for (const r of reportable(c)) {
      const delayDays = Math.max(0, +fd.get('d_' + r.id) || 0);
      const note = (fd.get('n_' + r.id) || '').trim();
      if (r.qtyTotal) {
        // volume-tracked: the site reports units installed and the percentage follows
        const qty = Math.max(0, +fd.get('q_' + r.id) || 0);
        if (qty || delayDays) entries.push({ taskId: r.id, progress: null, qty, delayDays, note });
        else if (note && !cur) entries.push({ taskId: r.id, progress: null, qty: 0, delayDays, note });
        continue;
      }
      const raw = fd.get('p_' + r.id);
      const progress = raw === '' || raw == null ? null : clamp(Math.round(+raw), 0, 100);
      const changed = progress != null && progress !== r.progress;
      if (changed || delayDays || note) entries.push({ taskId: r.id, progress: changed ? progress : null, delayDays, note });
    }
    const manpower = tradeList(c.ws, cur)
      .map((trade, i) => ({ trade, count: Math.max(0, +fd.get('m_' + i) || 0), ot: Math.max(0, +fd.get('o_' + i) || 0) }))
      .filter(m => m.count > 0 || m.ot > 0);

    if (cur) {
      if (!store.canApprove) { notice = 'Only the Admin and approvers can approve.'; return false; }
      // v1.95.0 (owner, 2 Dec): the name, title and signature saved in My settings (or the signature given in Field Report)
      const me = signerOf(store.profile), sig = fieldSig(cur) || me.sig;
      needSigner = !fieldSig(cur) && !(me.name && me.sig);
      if (needSigner) { notice = 'Set your name and signature in My settings first: Approve signs "Checked by" with them.'; return false; }
      // v1.96.0 (owner, 2 Dec): the sections edited in place, checked before anything is saved
      const fx = cur.source === 'field' && mayEditReport() ? readEdits(fd, cur) : null;
      const bad = fx ? editProblems(fx, manpower) : [];
      if (bad.length) { notice = `Check before approving: ${bad.slice(0, 3).join(' ')}${bad.length > 3 ? ` (and ${bad.length - 3} more)` : ''}`; return false; }
      actMode = '';
      // the site's own entries stay as written; the approver adds the progress and may correct the crew
      const hrs = new Map((cur.manpower || []).map(m => [m.trade, m.hrs]));
      const who = me.name || store.profile.name || store.user?.name || store.user?.email || 'Admin';
      // v0.55.0 (20b part 2): what the office corrected becomes an office version (ui/officever.js)
      const draft = draftOf(cur.id);
      // v1.96.0: each change with its section, field, old and new value (weather and crew from the sections; progress and photos as before)
      const stamp0 = new Date().toISOString();
      const fxLog = fx ? editChanges(cur, fx, { oldCrew: cur.manpower || [], newCrew: manpower }) : [];
      const rest = cur.source === 'field' && cur.field?.pdf ? changeList(cur, { weather: fx ? cur.weather : fd.get('weather'), manpower: fx ? cur.manpower || [] : manpower, entries, reported: reportedByTask(cur.field, billingOf(c.project).hoursPerDay),
        taskName: id => c.ws.tasks.find(t => t.id === id)?.name || 'a task', draft }) : [];
      const officeChanges = cur.source === 'field' && cur.field?.pdf ? [...fxLog.map(changeLine), ...rest] : [];
      const editLog = [...fxLog, ...rest.map(t => ({ section: /^Photo/.test(t) ? 'Photos' : /^Progress/.test(t) ? 'Progress summary' : 'Report', field: t, old: '', new: '' }))]
        .map(x => ({ ...x, by: who, email: store.user?.email || '', at: stamp0 }));
      const edited = fx && fxLog.length ? fieldWithEdits(cur, fx) : null;
      leftReport();   // saved with the approval
      const crewChanged = fxLog.some(x => x.section === 'Manpower');
      store.update(ws => Object.assign(underReview(ws), {
        officeOpen: false, ...(officeChanges.length ? { field: { ...(edited ? edited.field : cur.field), photoFiles: photosAfter(cur.field.photoFiles, draft) } } : {}),
        ...(editLog.length ? { editLog: [...(cur.editLog || []), ...editLog] } : {}),   // v1.96.0
        by, weather: fd.get('weather'), entries, review: 'done', approvedBy: who, approvedAt: new Date().toISOString(),
        // v0.26.0: who approved and signed "Checked by", and when (kept in the history here, not on the PDF)
        // v1.77.0 (owner, 19 Nov): a signature given in Field Report goes with the name and role of who gave it, never under
        // another person's name (it showed the Central Hub approver's name with the site approver's signature)
        approval: fieldSig(cur) ? { by: cur.field.checked?.by || who, email: '', title: cur.field.checked?.pos || '', at: cur.field.checked?.at || new Date().toISOString(), sig, from: 'field' }
          : { by: who, email: store.user?.email || '', title: me.title || store.profile.title || store.profile.position || '', at: new Date().toISOString(), sig, from: 'hub' },
        // v0.23.2: the site still has to be told; the server import tells it again until it has been (see importer.js)
        ...(cur.source === 'field' && cur.field?.pdf ? { tellSite: true } : {}),
        manpower: manpower.map(m => (hrs.get(m.trade) != null && m.ot === cur.manpower.find(x => x.trade === m.trade)?.ot ? { ...m, hrs: hrs.get(m.trade) } : m)),
      }));
      reviewing = null;
      viewing = cur.id;
      const done = `Field report for ${fmtDate(date)} approved. The schedule, attendance, pay and labour cost are updated.`;
      if (cur.source !== 'field' || !cur.field?.pdf) { notice = done; replyNotice = ''; return; }
      // the site is told after the figures are in: if it cannot be reached, the approval here stands and can be sent again
      replyNotice = `${done} Telling the site in the background…`;
      const id = cur.id, projectId = c.project.id, msg = pinsMessage(cur.pins, (fd.get('msg') || '').trim());
      sending.add(id);
      let officeLine = '';
      // v1.97.0 (audit fix 4, 5 Dec): with no office edits the approved PDF (approver's name and signature) goes to Drive too
      const signedPdf = () => { const rec = store.project?.id === projectId && store.ws.reports.find(x => x.id === id);
        return !rec ? Promise.resolve('') : officePdfToDrive(c, rec, rec.field?.office?.v || 1).then(n => `The approved PDF is in Drive (${n}).`, err => `The approved PDF did not reach Drive (${err.message}); press To Drive under the report.`); };
      const office = !officeChanges.length ? signedPdf() : saveOfficeVersion({ pid: projectId, code: c.project.fieldCode || '', cur, changes: officeChanges, draft, weather: fd.get('weather'), who: { name: who, email: store.user?.email || '' }, edits: edited ? fx : null, crew: crewChanged ? manpower : null, log: editLog })
        .then(out => {
          dropDraft(id);
          if (store.project?.id === projectId) store.update(ws => { const rec = ws.reports.find(x => x.id === id); if (!rec) return;
            rec.field = { ...rec.field, office: out.office };
            rec.versions = [...(rec.versions || []).filter(v => v.v !== out.before?.v && v.v !== out.v), ...(out.before ? [out.before] : []), ...(out.v ? [{ v: out.v, by: out.office.by, at: out.office.at, office: true }] : [])]; });
          const line = `Office version${out.v ? ` ${out.v}` : ''} saved (${officeChanges.length} change${officeChanges.length === 1 ? '' : 's'}).`;
          // v1.94.0 (owner, 2 Dec): its PDF also goes to Drive beside the site's (script 7.82.0); the approval stands if it does not
          const rec = store.project?.id === projectId && store.ws.reports.find(x => x.id === id);
          return !out.v || !rec ? line : officePdfToDrive(c, rec, out.v).then(n => `${line} Its PDF is in Drive (${n}).`, err => `${line} Its PDF did not reach Drive (${err.message}); the PDF button makes it.`);
        })
        .catch(err => `The office version was not saved (${err.message}); the approval stands.`);
      office.then(line => { officeLine = line; return reviewFieldReport({ name: cur.field.pdf, decision: 'approve', text: msg }); })
        .then(view => {
          if (store.project?.id === projectId) store.update(ws => { const rec = ws.reports.find(x => x.id === id); if (rec) { rec.field = { ...rec.field, status: view.status, comments: view.comments || [], reviewedBy: view.reviewedBy || '', history: view.history || rec.field.history || [] }; delete rec.tellSite; } });
          replyNotice = `${done} ${officeLine ? `${officeLine} ` : ''}The site is notified and the report is locked in Field Report.`;
        })
        .catch(err => { replyNotice = `${done} The site was not told yet (${err.message}). Central Hub tries again every 2 minutes, or press Approve under the report.`; })
        .finally(() => { sending.delete(id); store.notify(); });
      return;
    }

    const issue = fd.get('issue').trim();
    const urgent = fd.get('priority') === 'Urgent';
    const equipment = [];
    for (let i = 0; fd.has('en_' + i); i++) {
      const name = fd.get('en_' + i).trim();
      const qty = Math.max(0, +fd.get('eq_' + i) || 0);
      if (name && qty) equipment.push({ name, qty, hrs: Math.max(0, +fd.get('eh_' + i) || 0), status: fd.get('es_' + i) });
    }
    const field = {
      v: FIELD_SCHEMA, position: fd.get('position').trim(),
      hours: { start: fd.get('start'), end: fd.get('end') },
      tempC: fd.get('temp') === '' ? null : +fd.get('temp'), ground: fd.get('ground'),
      safety: fd.get('safety'), toolbox: fd.has('toolbox'), safetyNotes: lines(fd.get('safetyNotes')),
      delays: DELAY_KINDS.map((k, i) => ({ k, h: Math.max(0, +fd.get('dl_' + i) || 0) })).filter(d => d.h > 0),
      equipment, progress: lines(fd.get('summary')), extra: [], notes: lines(fd.get('notes')), plan: lines(fd.get('plan')),
      requests: issue ? [{ priority: urgent ? 'Urgent' : 'Normal', text: issue }] : [],
    };
    const said = entries.length || manpower.length || issue || equipment.length || field.delays.length
      || field.progress.length || field.notes.length || field.plan.length || field.safetyNotes.length || field.safety !== 'None';
    if (!said) {
      notice = 'Nothing to submit: enter at least progress, manpower, equipment or a note.';
      return false;
    }
    // a second report for the same day adds its quantities and manpower to the first
    const sameDay = c.ws.reports.filter(r => r.date === date && !r.field?.nowork).length;
    if (sameDay && !confirm(`There is already a report for ${fmtDate(date)}.\n\nSave this one as well? Its quantities and manpower are added to the day's totals.`)) {
      notice = 'Not saved.';
      return false;
    }
    store.update(ws => {
      // v0.54.0 (owner, 20b): a report typed here, when the site did not send one from Field Report, waits for the PE or GM like the others
      ws.reports.push({ id: uid('r'), date, by, weather: fd.get('weather'), manpower, entries, issue, field, source: 'hub', review: 'pending' });
      if (issue) {
        ws.items.push({
          id: uid('i'), type: 'site_request', title: urgent ? `URGENT: ${issue}` : issue, owner: by, created: date,
          due: urgent ? date : fromDay(toDay(date) + 3), status: 'open', remindEvery: urgent ? 1 : 2,
        });
      }
    });
    notice = `Report for ${fmtDate(date)} saved. It counts in the schedule, attendance and costs once the PE or GM approves it.`;
  },
};

export const changes = {
  // v1.95.0: the bar's menu: Later leaves the report waiting; the others open the one message field
  rvAction(el) { const v = el.value; if (v === 'later') { if (!askLeave()) { el.value = ''; return; } leftReport(); reviewing = null; notice = ''; actMode = ''; return; } actMode = v; },
  ...spotChanges,
  ...photoChanges,   // v0.55.0
  withAtt(el) { withAtt = el.checked; },
  phCrewDay(el) { crewDay = el.value || ''; },   // v1.98.0
  spotTone(el) { spot.tone = el.value; },
  spotAbout(el) { spot.about = el.value; },
  /** Year, month or week of the reports listed. A wider choice clears the narrower ones under it. */
  addTrade(el) { if (el.value) shownTrades.add(el.value); },
  repWho(el) { byWho = el.value || ''; if (byWho) monthsShown = 99; },   // v1.87.0 (F2): every month for one person
  repFind(el) { findId = el.value || ''; if (findId) monthsShown = 99; },   // v1.74.0: every month for the search
  period(el) {
    period[el.dataset.f] = +el.value || 0;
    if (el.dataset.f === 'year') { period.month = 0; period.week = 0; }
    if (el.dataset.f === 'month') period.week = 0;
  },
};

export const actions = {
  // v1.82.0 (B4): the missing-day buttons in Review do what they do in Needs attention
  ...missActions,
  // v0.80.0 (owner): the approved report to the project's consultant, who reads it and signs it by link (site diary)
  async diarySend(el, c) {
    const r = c.ws.reports.find(x => x.id === el.dataset.id), con = consultantOf(c.project);
    if (!r || !con.on || !maySendDiary(store.role, store.ranks)) return;
    if (!con.name) return tell('Add the consultant\'s name first: Documents, Consultant.');
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    let link = r.diary?.link;
    if (!('again' in el.dataset) || !link) {
      if (!confirm(`Send the daily report of ${fmtDate(r.date)} to ${con.name} to sign? The consultant's copy does not change after sending.`)) return;
      const paper = document.querySelector('.paper');
      // the report's own look (the page's rules for the sheet) goes with the copy
      const page = paper ? diaryPage((await paperHtml(paper, `Daily site report ${r.date}`)).replace('</style>', `${sheetCss()}</style>`)) : '';
      if (!page) return tell('The report is too large to send this way. Use Email as PDF instead.');
      link = randomKey(30);
      try { await store.writeDoc(`company/main/silinks/${link}`, diaryLink(r, c.project, link, store.user?.email || '', page)); }
      catch { return tell('The link could not be made. Check the internet connection and try again.'); }
      const by = store.profile?.name || store.user?.name || store.user?.email || '';
      store.update(ws => { const x = ws.reports.find(y => y.id === r.id); if (x) x.diary = { status: 'sent', link, sentAt: new Date().toISOString(), sentBy: by }; });
    }
    const url = siLink(base, link, !store.cloud);
    const text = `Dear ${con.name}, please read and sign the daily site report of ${c.project.name} for ${fmtDate(r.date)}: ${url}`;
    try { await navigator.clipboard.writeText(url); } catch { /* the link is in the message */ }
    const to = contactUrl(con.contact, text);
    if (to) window.open(to, '_blank', 'noopener'); else prompt('Copy this link for the consultant:', url);
  },
  clientPick(el) {
    const id = el.dataset.id, ph = el.dataset.v;
    let full = false;
    store.update(ws => {
      const x = ws.reports.find(y => y.id === id);
      if (!x || !pickOk(x)) return;
      const list = photoList(x), now = clientIds(list, Array.isArray(x.field.clientPick) ? x.field.clientPick : null);
      if (!now.includes(ph) && now.length >= CLIENT_PHOTOS) { full = true; return; }
      x.field = { ...x.field, clientPick: now.includes(ph) ? now.filter(v => v !== ph) : list.map(p => p.id).filter(v => v === ph || now.includes(v)) };
    });
    if (full) tell(`${CLIENT_PHOTOS} photos are chosen for the client. Untick one first.`);
  },
  frPdf(el, c) { const r = c.ws.reports.find(x => x.id === el.dataset.id); if (r && !isSiteUser(c)) frPdf(c, r, false, +el.dataset.v || 0); },
  // v1.97.0 (audit fix 4): the approved PDF to Drive, for an approval made before v1.97.0 or one whose upload failed
  frToDrive(el, c) {
    const r = c.ws.reports.find(x => x.id === el.dataset.id);
    if (!r || isSiteUser(c) || r.review !== 'done' || !store.canApprove) return;
    notice = `Making the approved PDF of ${fmtDate(r.date)}…`;
    officePdfToDrive(c, r, r.field?.office?.v || 1)
      .then(n => { notice = `The approved PDF of ${fmtDate(r.date)} is in Drive (${n}).`; }, err => { notice = `The approved PDF did not reach Drive (${err.message}).`; })
      .finally(() => store.notify());
  },
  frClient(el, c) { const r = c.ws.reports.find(x => x.id === el.dataset.id); if (r && !isSiteUser(c)) frPdf(c, r, true, +el.dataset.v || 0); },
  ...photoActions,
  ...pdfActions,   // v1.98.0: Previous, Next, Full screen
  // v1.98.0 (owner, 6 Dec): + Add on every section, the Add crew tab, pictures from other crews; each marks the report changed
  ...Object.fromEntries(Object.entries(fxActions).map(([k, fn]) => [k, el => { fn(el); if (k !== 'fxCrewTab') dirtyId = reviewing || dirtyId; }])),
  phCrewOpen(el) { crewPick = crewPick === el.dataset.id ? null : el.dataset.id; crewDay = ''; },
  phCrewToday() { crewDay = ''; },
  phCrewTake(el, c) {
    const shot = (c.ws.workShots || []).find(x => x.id === el.dataset.s), data = shot?.photos?.[+el.dataset.i];
    if (!shot || !/^data:image\//.test(data || '')) return;
    const d = draftOf(el.dataset.id), from = `${shot.id}#${el.dataset.i}`;
    if (d.added.some(p => p.from === from)) return;
    d.added.push({ id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, data, cap: [shot.taskName, shot.note].filter(Boolean).join(': ').slice(0, 80), at: clock(shot.at), from, crew: shot.byName || '' });
    dirtyId = reviewing || dirtyId;
  },
  /** v0.55.0: correct an approved site report: it goes back to To approve; the old approval stays with the old version. */
  officeCorrect(el, c) {
    const r = c.ws.reports.find(x => x.id === el.dataset.id);
    if (!r || !store.canApprove || r.review !== 'done') return;
    if (!confirm(`Correct the approved report of ${fmtDate(r.date)}?\n\nIt goes back to "To approve" until it is approved again. Your corrections become a new office version; the old approval stays with the old version.`)) return;
    store.update(ws => { const x = ws.reports.find(y => y.id === r.id); if (!x) return;
      x.pastApprovals = [...(x.pastApprovals || []), { by: x.approval?.by || x.approvedBy || '', at: x.approval?.at || x.approvedAt || '', v: x.field?.office?.v || x.field?.version || 1 }];
      x.review = 'pending'; x.officeOpen = true; });
    reviewing = r.id; viewing = null;
  },
  ...spotActions,
  spotToneSet(el) { spot.tone = el.dataset.v || ''; },   // v0.34.0: the filter chips on Spotlight
  async sigDraw() { await openPad('Checked by: your signature'); store.notify(); },
  remove(el, c) {
    const r = c.ws.reports.find(x => x.id === el.dataset.id);
    if (!r) return;
    const again = r.source === 'field' && connected(c.project) ? '\n\nIt came from Field Report, so the next check brings it back as a report to confirm.' : '';
    if (!confirm(`Delete the report of ${fmtDate(r.date)}? Its progress, manpower and labour cost are taken out of the schedule and costs.\n\nIt goes to the recycle bin (Admin settings). Restore it from there if you change your mind.${again}`)) return;
    const who = { by: store.user?.email || '', byName: store.profile.name || store.user?.name || 'Admin' };
    store.update(ws => { ws.trash.push(toTrash(r, ws, who)); ws.reports = ws.reports.filter(x => x.id !== r.id); });
    if (viewing === r.id) viewing = null;
    if (reviewing === r.id) reviewing = null;
    notice = '';
    binNotice = `Report of ${fmtDate(r.date)} moved to the recycle bin.`;
  },
  toggle(el) { if (!expanded.delete(el.dataset.id)) expanded.add(el.dataset.id); },
  repShut(el) { if (!shut.delete(el.dataset.k)) shut.add(el.dataset.k); },   // v1.74.0
  repMore() { monthsShown++; },
  repFindClear() { findId = ''; },
  // v1.75.0 (owner, 19 Nov): No activity: change the reason or remove it (the Admin only; the script checks too)
  async noActEdit(el, c) {
    const d = el.dataset.day, old = (c.project.noAct || {})[d] || {}, why = (prompt(`New reason for No activity on ${fmtDate(d)}:`, old.why || '') || '').trim();
    if (!why) return;
    try { const out = await markNoAct({ proj: c.project.fieldCode, date: d, why }); store.updateProject(p => { p.noAct = out.noAct || {}; }); }
    catch (e) { alert(`Not changed: ${e.message}`); }
  },
  async noActRemove(el, c) {
    const d = el.dataset.day;
    if (!confirm(`Remove No activity from ${fmtDate(d)}? The day is missing again.`)) return;
    try { const out = await markNoAct({ proj: c.project.fieldCode, date: d, undo: true }); store.updateProject(p => { p.noAct = out.noAct || {}; }); }
    catch (e) { alert(`Not removed: ${e.message}`); }
  },
  /** v1.12.0 (owner, 8 Nov): Approve on the list approves the report as the site sent it, in one tap after a short question;
   *  the same approval as the review form (signature, figures, the site told), so Field Report shows it at once. */
  async quickApprove(el, c) {
    const r = (c.ws.reports || []).find(x => x.id === el.dataset.id);
    if (!r || r.review !== 'pending') return;
    if (!confirm(`Approve the report of ${fmtDate(r.date)}${r.field?.no ? ` (No. ${r.field.no})` : ''} as the site sent it?\n\nThe schedule, attendance, pay and labour cost are updated and the site is told. Use Open to correct it or send it back.`)) return;
    reviewing = r.id; viewing = null; sentBack = null; notice = ''; replyNotice = ''; store.notify();
    await new Promise(res => setTimeout(res, 80));
    const f = document.querySelector('form[data-form="report"]');
    if (f && f.requestSubmit) f.requestSubmit(); else notice = 'Press Approve below to finish.';
  },
  review(el) { if (el.dataset.id !== reviewing && !askLeave()) return; if (el.dataset.id !== reviewing) leftReport(); reviewing = el.dataset.id; viewing = null; sentBack = null; notice = ''; replyNotice = ''; setTimeout(() => { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* fine */ } }, 0); },   // v1.4.0: also from the Approve button on Submitted reports
  /** From a list or the history: a report that needs confirming opens for review, any other opens for reading. */
  openReport(el, c) {
    const r = c.ws.reports.find(x => x.id === el.dataset.id);
    if (!r) return;
    sentBack = null; notice = ''; replyNotice = '';
    if (r.review === 'pending') { reviewing = r.id; viewing = null; } else { reviewing = null; viewing = r.id; }
  },
  closeView() { reviewing = null; viewing = null; sentBack = null; notice = ''; },
  restoreReport(el, c) {
    let result = { ok: false, message: '' };
    store.update(ws => { result = restoreTrash(ws, el.dataset.id); });
    binNotice = result.message;
  },
  /** Admin only: the name starts with "remove", which the shell already reserves for the Admin. */
  removeForGood(el, c) {
    const t = c.ws.trash.find(x => x.id === el.dataset.id);
    if (!t || !confirm(`Delete the report of ${fmtDate(t.record.date)} permanently? It cannot be brought back.`)) return;
    store.update(ws => { ws.trash = ws.trash.filter(x => x.id !== t.id); });
    binNotice = 'Deleted permanently.';
  },
  rvBack() { if (!askLeave()) return; leftReport(); reviewing = null; viewing = null; notice = ''; actMode = ''; },   // v1.106.0
  cancelReview() { if (!askLeave()) return; leftReport(); reviewing = null; notice = ''; actMode = ''; },
  rvClose() { actMode = ''; },   // v1.95.0
  /** Pin a comment to a section of the report under review. */
  pin(el) {
    const box = el.closest('.pin-add');
    const text = box.querySelector('input').value.trim();
    if (!text) { replyNotice = 'Write the comment first.'; return; }
    const section = box.querySelector('select').value;
    store.update(ws => { const r = ws.reports.find(x => x.id === el.dataset.id); if (r) r.pins = [...(r.pins || []), { section, text }]; });
    replyNotice = '';
  },
  unpin(el) { store.update(ws => { const r = ws.reports.find(x => x.id === el.dataset.id); if (r) r.pins = (r.pins || []).filter((_, i) => i !== +el.dataset.i); }); },
  /** From a check: scroll to the section it is about. */
  toSection(el) { document.getElementById(`sec-${el.dataset.s}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  goBack() { if (sentBack?.decision === 'changes') reviewing = null; sentBack = null; replyNotice = ''; },
  /** Discard what was typed: the form is redrawn with its starting values. */
  addEquip() { eqRows++; },
  clearForm() { shownTrades = new Set(); eqRows = 0; notice = 'Form cleared. Nothing was saved.'; },
  repTab(el) { tab = el.dataset.t; },
  async spotLoad() {
    if (!(store.isAdmin || (store.ranks || []).includes('hr_assistant')) || spot.busy || !spot.code) return;
    spot.busy = true; spot.err = ''; store.notify();
    try { spot.list = await fieldSpotlight(spot.code); } catch (e) { spot.err = `Could not get the notes: ${e.message || e}`; }
    finally { spot.busy = false; store.notify(); }
  },
  openDoc(el, c) { if (isSiteUser(c)) return; docOf = el.dataset.id; withAtt = false; brief = false; notice = ''; },
  docKind(el) { brief = el.dataset.kind === 'brief'; },
  closeDoc() { docOf = null; notice = ''; },
  printDoc() { print(); },
  emailDoc(el, c) {
    const r = c.ws.reports.find(x => x.id === el.dataset.id);
    if (!r) return;
    const name = `${brief ? 'Daily progress brief' : 'Daily Site Report'}${r.field?.no ? ` No. ${r.field.no}` : ''}, ${c.project.name}, ${fmtDate(r.date)}`.replace(/[\\/:*?"<>|]/g, '-');
    openMail({
      to: '',
      subject: name,
      message: `Dear Sir or Madam,\n\nPlease find attached the ${brief ? 'daily progress brief' : 'daily site report'} of ${c.project.name} for ${fmtDate(r.date)}.\n\nKind regards,\n${store.signature}\n${c.global.company?.name || 'Amistad Prefab'}`,
      filename: name,
      getHtml: () => paperHtml(document.querySelector('.paper'), name),
      sheet: () => document.querySelector('.paper'),
      onSent({ to }) { notice = `Sent to ${to}.`; store.notify(); },
    });
  },

  /** Send approve / changes / comment / reopen to the preparer through the Field Report receiver. */
  async reply(el, c) {
    const decision = el.dataset.d;
    const id = el.dataset.id;
    if (sending.has(id)) return;
    if (decision !== 'comment' && !iMay('fr_approve')) { replyNotice = 'Approving and sending back are not yours to do. Ask the Admin under Access rules.'; return; }
    const report = c.ws.reports.find(r => r.id === id);
    const typed = (el.closest('.reply')?.querySelector('textarea')?.value || '').trim();
    const text = reviewing === id ? pinsMessage(report.pins, typed) : typed;
    if ((decision === 'changes' || decision === 'comment') && !text) { replyNotice = 'Write the message first.'; return; }
    actMode = '';   // v1.95.0: the field closes once sent
    if (decision === 'changes') leftReport();   // v1.96.0: sent back: the site corrects it; the office's unsaved edits are dropped
    const projectId = c.project.id, before = structuredClone(report.field || {}), pins = report.pins;
    const was = { review: report.review, approval: report.approval ?? null, approvedBy: report.approvedBy || '', approvedAt: report.approvedAt || '', pastApprovals: report.pastApprovals || [] };
    // v0.24.0: shown here at once; the site is told in the background (it used to hold the page for 10-15 seconds)
    const expect = { approve: 'approved', changes: 'changes', reopen: 'submitted' }[decision];
    const mine = store.profile.name || store.user?.name || store.user?.email || 'Central Hub';
    store.update(ws => {
      const rec = ws.reports.find(r => r.id === id);
      rec.field = { ...rec.field, ...(expect ? { status: expect } : {}), ...(text ? { comments: [...(rec.field?.comments || []), { by: mine, at: new Date().toISOString(), text, sending: true }] } : {}) };
      if (decision !== 'reopen') delete rec.pins;
      if (decision === 'reopen' && rec.review === 'done') Object.assign(rec, takeBack(rec));   // v1.80.0: back to To approve at once
    });
    replyNotice = `${REPLY_DONE[decision]} (sending in the background)`;
    if (reviewing === id && (decision === 'changes' || decision === 'approve')) {
      sentBack = { id, decision, text };
      if (decision === 'changes') reviewing = null;
    }
    sending.add(id);
    store.notify();
    try {
      const view = await reviewFieldReport({ name: report.field.pdf, decision, text });
      if (store.project?.id === projectId) {
        store.update(ws => {
          const rec = ws.reports.find(r => r.id === id);
          if (!rec) return;
          rec.field = { ...rec.field, status: view.status, comments: view.comments || [], reviewedBy: view.reviewedBy || '', history: view.history || rec.field.history || [] };
          delete rec.tellSite;
        });
      }
      replyNotice = REPLY_DONE[decision];
    } catch (err) {
      // not delivered: put the report back as it was, so nothing looks sent that was not
      if (store.project?.id === projectId) {
        store.update(ws => { const rec = ws.reports.find(r => r.id === id); if (rec) { rec.field = before; if (pins) rec.pins = pins; if (decision === 'reopen') Object.assign(rec, was); } });
      }
      replyNotice = `Not sent: ${err.message}. Nothing was changed; try again.`;
    }
    sending.delete(id);
    store.notify();
  },

  /** Fetch new and re-submitted reports from the Field Report receiver into this project. */
  pull() { return pullReports(false); },
  toFieldSetup() { openPanel('field'); },
};

const autoReady = (project, cfg) => !!((fieldServer.call || (cfg.url && cfg.key)) && project?.fieldCode && project.fieldLabel);
// the server's import status, read at most once a minute (v0.24.1: the server imports every 2 minutes)
let server = null, serverReadAt = 0;
const hhmm = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function autoLine(project, cfg) {
  if (serverFresh(server) && project?.fieldCode && project.fieldLabel) {
    const mine = server.projects?.[project.id];
    return mine?.error ? `The server could not check at ${hhmm(mine.checkedAt)}: ${mine.error}`
      : `Checked by the server every 2 minutes, last at ${hhmm(mine?.checkedAt || server.lastRun)}`;
  }
  return !autoReady(project, cfg) ? ''
    : checkedAt ? `Checks every few seconds while this page is open, last at ${checkedAt}` : 'Checks every few seconds while this page is open';
}

/**
 * The automatic check, run by the shell once a minute. It only works once the
 * connection is set and the first pull has been confirmed by hand, and it
 * redraws the page only when something arrived.
 */
export async function autoPull(openOnly = false) {
  if (store.role === 'site' || store.loading || !store.project) return;
  const cfg = fieldConfig.get();
  if (Date.now() - serverReadAt > 60_000) {
    serverReadAt = Date.now();
    const was = autoLine(store.project, cfg);
    server = await store.fieldServer();
    const el = document.getElementById('fr-checked');
    if (el && autoLine(store.project, cfg) !== was) el.textContent = autoLine(store.project, cfg);
  }
  // while the server imports, browsers leave it to the server; if it stops, they check again themselves
  if (serverFresh(server)) return;
  if (autoReady(store.project, cfg)) await pullReports(true);
  // the other projects are looked at once a minute, not on the quick check of the open page
  if (!openOnly && store.seesMoney) await watchOthers(cfg);
}

// ---- the connected projects that are not open ----
// Their field reports are imported in the background too, so the red number on the project in
// the sidebar shows there is something to confirm. What the receiver last answered is remembered
// in this browser, and the project's data is only read when that answer changes.

let watching = false;
const markKey = id => `sf:frmark:${id}`;
const readMark = id => { try { return JSON.parse(localStorage.getItem(markKey(id))) || {}; } catch { return {}; } };

async function watchOthers(cfg) {
  if (watching) return;
  watching = true;
  for (const project of store.projects) {
    if (project.id === store.project.id || !autoReady(project, cfg)) continue;
    try { await pullOther(project); } catch { /* the error is shown when that project is opened */ }
  }
  watching = false;
}

async function pullOther(project) {
  const mark = readMark(project.id);
  const out = await fetchFieldReports({ proj: project.fieldCode, since: mark.since || '' });
  // the code now points somewhere else: left for the person to confirm with the project open
  if (out.project !== project.fieldLabel) return;
  if (mark.print && fieldFingerprint(out, mark.since || '') === mark.print) return;

  let result;
  const ws = await store.updateOther(project.id, w => { result = importFieldReports(w, out, { hoursPerDay: billingOf(project).hoursPerDay, addTrades: store.isAdmin }); });
  const since = importSince(ws);
  try { localStorage.setItem(markKey(project.id), JSON.stringify({ since, print: fieldFingerprint(out, since) })); } catch { /* checked in full again next time */ }
  if (result.added || result.updated) {
    // its sidebar figures and alerts are worked out here, because nobody has it open
    store.patchProject(project.id, { summary: summaryOf(derive(project, ws, store.global, todayISO())) });
  }
}

/**
 * v0.31.0: the crew allocated in Central Hub reaches Field Report by itself. A while after a change, when the site roll
 * of the open project differs from the one last sent, the lists go again (only once they were sent from Settings).
 */
let crewTimer = 0;
/** v0.59.0 (owner): what Field Report must be sent again for: the crew, and the site details (location, scope, links, status). */
// v1.78.0 (owner, 19 Nov: "why is the chart not seen in the reports?"): the schedule too (tasks, their totals and what is
// done, the finished ones, milestones). The key left them out, so a schedule change never reached Field Report and the
// report's progress chart stayed empty until someone pressed "Send lists to Field Report".
const taskKey = t => [t.id, t.name, t.unit || '', Number(t.total) || 0, Number(t.done) || 0];
export const setupKey = setup => JSON.stringify([setup.staff, setup.location || '', setup.scope || '', setup.mapLink || '', setup.layoutLink || '', setup.status || '',
  (setup.tasks || []).map(taskKey), (setup.finished || []).map(taskKey), (setup.milestones || []).map(m => [m.id, m.name, !!m.payment])]);

export function watchCrew() {
  clearTimeout(crewTimer);
  crewTimer = setTimeout(() => {
    const p = store.project;
    if (!p?.fieldCode || store.role === 'site' || !store.ws?.team) return;   // v0.31.1: a confirmed code is enough
    let key;
    try { key = setupKey(buildSetup({ ...derive(p, store.ws, store.global, todayISO()), people: store.users }, todayISO())); } catch { return; }
    if (key === p.fieldCrewKey) return;
    resendSetup().then(ok => { if (ok) store.updateProject(x => { x.fieldCrewKey = key; }); });
  }, 30000);   // v1.78.0: 30 s after the last change, so many schedule edits go as one
}

/** v0.31.1: the lists of any project (Allocated Crew changes projects that are not open), with its own workspace. */
export async function sendListsFor(project, ws) {
  if (!project?.fieldCode || !ws?.team) return false;
  try {
    const setup = buildSetup({ ...derive(project, ws, store.global, todayISO()), people: store.users }, todayISO());
    await sendSetup(setup);
    store.patchProject(project.id, { fieldSetupAt: todayISO(), fieldCrewKey: setupKey(setup) });
    return true;
  } catch (err) { console.warn(`The lists of ${project.name} could not be sent:`, err.message); return err.message || String(err); }   // v0.31.2: the reason, shown
}

/** Send the project's lists to Field Report again, quietly, when something that changes them came in (a no-work day). */
async function resendSetup() {
  const project = store.project;
  if (!project.fieldCode) return;
  try {
    const c = derive(project, store.ws, store.global, todayISO());
    await sendSetup(buildSetup({ ...c, people: store.users }, todayISO()));
    store.updateProject(p => { p.fieldSetupAt = todayISO(); });
    return true;
  } catch (err) { console.warn('The lists could not be sent again:', err.message); return false; }
}

async function pullReports(quiet) {
  if (busy) return;
  busy = true;
  if (!quiet) { fieldNotice = ''; autoFailed = false; }
  const project = store.project;
  let changed = !quiet;
  try {
    // the automatic check re-reads the last few days; "Check now" looks a month back for late or corrected reports
    const out = await fetchFieldReports({ proj: project.fieldCode, since: importSince(store.ws, quiet ? undefined : DEEP_OVERLAP_DAYS) });
    if (store.project.id !== project.id) throw new Error('The project was switched while reports were loading. Try again.');
    // The code decides whose reports arrive, so the first pull names both sides and asks.
    if (project.fieldLabel !== out.project) {
      if (quiet) throw new Error(`Field Report code ${out.proj} now points to "${out.project}". Click "Check now" to confirm.`);
      const count = (out.reports || []).length + (out.nowork || []).length;
      if (!confirm(`Field Report code ${out.proj} is "${out.project}".

Import its ${count} report(s) into the Central Hub project "${project.name}"?`)) {
        throw new Error('Nothing imported. Open the right project, or change the code under Settings.');
      }
      store.updateProject(p => { p.fieldLabel = out.project; });
    }
    // the calendar Field Report holds: its non-working dates are added to the project's, its weekly off days are only compared
    const cal = mergeCalendar(project, out);
    if (cal.added.length) store.updateProject(p => { p.nonWorking = cal.nonWorking; });
    if (out.noAct && JSON.stringify(out.noAct) !== JSON.stringify(project.noAct || {})) store.updateProject(p => { p.noAct = out.noAct; });   // v1.75.0: No activity days (script 7.72.0)
    const weeklyNote = cal.weeklyDiffers
      ? ` Field Report has ${cal.theirs.length ? cal.theirs.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ') : 'no weekday'} as weekly off days, this project has ${weeklyOff(project).map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ') || 'none'}. Change the working week under Settings if Field Report is right.` : '';
    const noworkBefore = store.ws.reports.filter(r => r.field?.nowork).length;
    // a dry run on a copy first, so a check that brings nothing does not write to the database
    const hoursPerDay = billingOf(project).hoursPerDay;
    const result = importFieldReports(structuredClone(store.ws), out, { hoursPerDay, addTrades: store.isAdmin });
    if (result.added || result.updated) {
      store.update(ws => { importFieldReports(ws, out, { hoursPerDay, addTrades: store.isAdmin }); });
      fieldNotice = `${result.added} new and ${result.updated - (result.attendance || 0)} updated from ${out.project}. Review each one to count its progress.`;
      if (result.attendance) fieldNotice += ` ${result.attendance} attendance mark(s) corrected by the site are on the Attendance sheet.`;
      for (const x of result.replaced || []) fieldNotice += ` 2 reports for ${fmtDate(x.date)}: the newer one${x.kept ? ` (No. ${x.kept})` : ''} was kept.`;
      if (out.more) fieldNotice += ' Older reports were left out.';
      fieldNotice += weeklyNote;
      changed = true;
      // a new no-work day moves the target date: Field Report gets the lists again by itself
      if (store.ws.reports.filter(r => r.field?.nowork).length > noworkBefore) resendSetup();
    } else if (!quiet) {
      fieldNotice = `No new reports.${weeklyNote}`;
    } else if (autoFailed) {
      // an earlier automatic check failed and this one worked: take the error off the screen
      fieldNotice = '';
      changed = true;
    }
    autoFailed = false;
    checkedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch (err) {
    // a failed automatic check is shown once, not redrawn every minute
    if (fieldNotice !== err.message) changed = true;
    fieldNotice = err.message;
    autoFailed = quiet;
  }
  busy = false;
  if (changed) store.notify();
  else {
    const el = document.getElementById('fr-checked');
    if (el) el.textContent = autoLine(store.project, fieldConfig.get());
  }
}

/** v1.61.0: open one report by its id from another page (Notifications, the Dashboard). */
export function openById(ws, id) {
  const r = (ws.reports || []).find(x => x.id === id);
  if (!r) return false;
  sentBack = null; notice = ""; replyNotice = "";
  if (r.review === "pending") { reviewing = r.id; viewing = null; } else { reviewing = null; viewing = r.id; }
  return true;
}
