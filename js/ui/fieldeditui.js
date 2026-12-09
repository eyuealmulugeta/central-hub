// v1.96.0 (owner, 2 Dec): the inputs of each report section on the Review page, for the GM, Admin and PE (engine/fieldedit.js
// reads, checks, logs and applies them). Every input carries data-fx: it is a field of the report form, kept across
// redraws, and typing in one marks the report as changed (a warning before leaving without approving).

import { html, options } from './dom.js';
import { editValues, DELAY_CAUSES, EQUIP_STATES, INCIDENTS, STATES, PRIORITIES } from '../engine/fieldedit.js';

const withCur = (list, cur) => (cur && !list.includes(cur) ? [...list, cur] : list);
const pairs = list => list.map(x => [x, x]);

export function edInfo(r, weathers) {
  const v = editValues(r), f = r.field || {};
  return html`<div class="rep-head rep-edit-head">
    <div><span>Report No.</span><b>${f.no || ''}</b></div>
    <label><span>Prepared by</span><input name="by" data-fx value="${v.by}" required></label>
    <label><span>Weather</span><select name="weather" data-fx>${options(pairs(withCur(weathers, v.weather)), v.weather || 'Clear')}</select></label>
    <label><span>Work started</span><input type="time" name="fx_hs" data-fx value="${v.start}"></label>
    <label><span>Work finished</span><input type="time" name="fx_he" data-fx value="${v.end}"></label>
    <label><span>Temperature, °C</span><input type="number" name="fx_temp" data-fx step="any" min="-30" max="60" value="${v.temp}"></label>
    <label><span>Ground</span><input name="fx_ground" data-fx value="${v.ground}"></label>
    <label><span>Location</span><input name="fx_loc" data-fx value="${v.location}"></label>
  </div>`;
}

// v1.98.0 (owner, 6 Dec): "+ Add" under every list opens a new line of that section (empty lines are dropped when approving);
// the absent crew sit under "Add crew", from where a member is put back on the day's attendance
const more = new Map();   // report id -> { act, plan, rq, dl, eq: lines added; back: Set of attendance rows put back; tab }
export const moreOf = id => { if (!more.has(id)) more.set(id, { act: 0, plan: 0, rq: 0, dl: 0, eq: 0, back: new Set(), tab: 'site' }); return more.get(id); };
export const dropMore = id => more.delete(id);
const addBtn = (r, s, what) => html`<button type="button" class="btn small fx-add" data-act="fxAdd" data-id="${r.id}" data-s="${s}">+ Add ${what}</button>`;
const blanks = n => Array.from({ length: n }, () => '');

const lines = (list, name, label) => html`<div class="fx-lines">${list.map((x, k) => html`<input name="${name}_${k}" data-fx value="${x}" aria-label="${label} ${k + 1}" ${x === '' ? `placeholder="${label}"` : ''}>`)}</div>`;
export const edActivities = r => { const v = editValues(r), all = [...v.activities, ...blanks(moreOf(r.id).act)];
  return html`${all.length ? lines(all, 'fx_act', 'Activity') : html`<p class="none">No activities entered</p>`}${addBtn(r, 'act', 'activity')}`; };
export const edPlan = r => { const v = editValues(r), all = [...v.plan, ...blanks(moreOf(r.id).plan)];
  return html`${all.length ? lines(all, 'fx_plan', 'Next-day line') : html`<p class="none">Nothing entered</p>`}${addBtn(r, 'plan', 'line')}`; };

export function edRequests(r) {
  const v = editValues(r), all = [...v.requests, ...Array.from({ length: moreOf(r.id).rq }, () => ({ text: '', priority: 'Normal', added: true }))];
  return html`${all.length ? html`<table class="table compact rep-table"><thead><tr><th>Priority</th><th>Request</th></tr></thead><tbody>${all.map((q, k) => html`<tr>
    <td><select name="fx_rp_${k}" data-fx aria-label="Priority">${options(pairs(PRIORITIES), q.priority)}</select></td>
    <td><input name="fx_rq_${k}" data-fx value="${q.text}" ${q.added ? 'placeholder="Request"' : 'required'} aria-label="Request ${k + 1}"></td></tr>`)}</tbody></table>` : html`<p class="none">Nothing entered</p>`}${addBtn(r, 'rq', 'request')}`;
}

export function edDelays(r) {
  const v = editValues(r), all = [...v.delays, ...Array.from({ length: moreOf(r.id).dl }, () => ({ cause: '', hours: '' }))];
  return html`${all.length ? html`<table class="table compact rep-table"><thead><tr><th>Cause</th><th class="r">Hours</th></tr></thead><tbody>${all.map((d, k) => html`<tr>
    <td><select name="fx_dc_${k}" data-fx aria-label="Cause">${options(pairs(withCur(DELAY_CAUSES, d.cause)), d.cause || DELAY_CAUSES[0])}</select></td>
    <td class="r"><input class="narrow" type="number" name="fx_dh_${k}" data-fx min="0" max="24" step="any" value="${d.hours}" aria-label="Hours"></td></tr>`)}</tbody></table>` : html`<p class="none">Nothing entered</p>`}${addBtn(r, 'dl', 'delay')}`;
}

export function edSafety(r) {
  const v = editValues(r);
  return html`<div class="grid3">
    <label>Incident <select name="fx_sinc" data-fx>${options([['', 'No incidents or near misses'], ...pairs(withCur(INCIDENTS, v.incident))], v.incident)}</select></label>
    <label>Incident note <input name="fx_snote" data-fx value="${v.incidentNote}"></label>
    <label class="check"><input type="hidden" name="fx_stb_on" value="1"><input type="checkbox" name="fx_stb" data-fx ${v.toolbox ? 'checked' : ''}> Toolbox talk held</label>
  </div>`;
}

export const edNotes = r => html`<textarea name="fx_notes" data-fx rows="3" aria-label="Notes, one per line" placeholder="One note per line">${editValues(r).notes}</textarea>`;

export function edEquipment(r) {
  const v = editValues(r), n = v.equipment.length, all = [...v.equipment, ...Array.from({ length: moreOf(r.id).eq }, () => ({ name: '', qty: '', hrs: '', status: 'Active', added: true }))];
  return html`${all.length ? html`<table class="table compact rep-table"><thead><tr><th>Equipment</th><th class="r">Qty</th><th class="r">Hours</th><th>Status</th></tr></thead><tbody>${all.map((e, k) => html`<tr>
    <td>${k >= n ? html`<input name="fx_en_${k}" data-fx value="" placeholder="Equipment" aria-label="Equipment ${k + 1}, name">` : e.name}</td>
    <td class="r"><input class="narrow" type="number" name="fx_eq_${k}" data-fx min="0" value="${e.qty}" aria-label="${e.name || 'New equipment'}, quantity"></td>
    <td class="r"><input class="narrow" type="number" name="fx_eh_${k}" data-fx min="0" max="24" step="any" value="${e.hrs}" aria-label="${e.name || 'New equipment'}, hours"></td>
    <td><select name="fx_es_${k}" data-fx aria-label="${e.name || 'New equipment'}, status">${options(pairs(withCur(EQUIP_STATES, e.status)), e.status)}</select></td></tr>`)}</tbody></table>` : html`<p class="none">Nothing entered</p>`}${addBtn(r, 'eq', 'equipment')}`;
}

/** v1.98.0: on the day's list only the crew Present, on Leave or Sick; the absent under "Add crew", put back with one tap. */
export const onDay = (a, k, back) => a.state !== 'absent' || back.has(k);
export function edAttendance(r) {
  const v = editValues(r), m = moreOf(r.id);
  const row = (a, k) => { const st = m.back.has(k) && a.state === 'absent' ? 'present' : a.state;
    return html`<tr>
    <td>${a.name}</td><td>${a.trade}</td>
    <td><select name="fx_as_${k}" data-fx aria-label="${a.name}, state">${options(pairs(STATES), st)}</select></td>
    <td class="r"><input class="narrow" type="number" name="fx_ao_${k}" data-fx min="0" max="12" step="any" value="${a.ot || ''}" placeholder="0" aria-label="${a.name}, overtime"></td></tr>`; };
  const day = v.attendance.map((a, k) => [a, k]).filter(([a, k]) => onDay(a, k, m.back)), out = v.attendance.map((a, k) => [a, k]).filter(([a, k]) => !onDay(a, k, m.back));
  const head = html`<thead><tr><th>Name</th><th>Trade</th><th>State</th><th class="r">Overtime, h</th></tr></thead>`;
  return html`<div class="fx-tabs" role="tablist">
      <button type="button" role="tab" class="btn small ${m.tab === 'site' ? 'primary' : ''}" data-act="fxCrewTab" data-id="${r.id}" data-v="site" aria-selected="${m.tab === 'site'}">On the day (${day.length})</button>
      <button type="button" role="tab" class="btn small ${m.tab === 'add' ? 'primary' : ''}" data-act="fxCrewTab" data-id="${r.id}" data-v="add" aria-selected="${m.tab === 'add'}">Add crew (${out.length})</button></div>
    <table class="table compact rep-table" ${m.tab === 'site' ? '' : 'hidden'}>${head}<tbody>${day.length ? day.map(([a, k]) => row(a, k)) : html`<tr><td colspan="4" class="muted">No one present, on leave or sick.</td></tr>`}</tbody></table>
    <table class="table compact rep-table" ${m.tab === 'add' ? '' : 'hidden'}><thead><tr><th>Name</th><th>Trade</th><th></th></tr></thead><tbody>${out.length ? out.map(([a, k]) => html`<tr>
      <td>${a.name}<input type="hidden" name="fx_as_${k}" value="absent"><input type="hidden" name="fx_ao_${k}" value="0"></td><td>${a.trade}</td>
      <td class="r"><button type="button" class="btn small" data-act="fxCrewBack" data-id="${r.id}" data-k="${k}">Add to the day</button></td></tr>`)
      : html`<tr><td colspan="3" class="muted">Everyone on the crew list is on the day.</td></tr>`}</tbody></table>`;
}

/** The buttons of the sections (spread into the page's actions). */
export const fxActions = {
  fxAdd(el) { const m = moreOf(el.dataset.id); if (el.dataset.s in m) m[el.dataset.s]++; },
  fxCrewTab(el) { moreOf(el.dataset.id).tab = el.dataset.v === 'add' ? 'add' : 'site'; },
  fxCrewBack(el) { const m = moreOf(el.dataset.id); m.back.add(+el.dataset.k); m.tab = 'site'; },
};
