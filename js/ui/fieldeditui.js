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

const lines = (list, name, label) => html`<div class="fx-lines">${list.map((x, k) => html`<input name="${name}_${k}" data-fx value="${x}" aria-label="${label} ${k + 1}">`)}</div>`;
export const edActivities = r => { const v = editValues(r); return v.activities.length ? lines(v.activities, 'fx_act', 'Activity') : html`<p class="none">No activities entered</p>`; };
export const edPlan = r => { const v = editValues(r); return v.plan.length ? lines(v.plan, 'fx_plan', 'Next-day line') : html`<p class="none">Nothing entered</p>`; };

export function edRequests(r) {
  const v = editValues(r);
  return html`<table class="table compact rep-table"><thead><tr><th>Priority</th><th>Request</th></tr></thead><tbody>${v.requests.map((q, k) => html`<tr>
    <td><select name="fx_rp_${k}" data-fx aria-label="Priority">${options(pairs(PRIORITIES), q.priority)}</select></td>
    <td><input name="fx_rq_${k}" data-fx value="${q.text}" required aria-label="Request ${k + 1}"></td></tr>`)}</tbody></table>`;
}

export function edDelays(r) {
  const v = editValues(r);
  return html`<table class="table compact rep-table"><thead><tr><th>Cause</th><th class="r">Hours</th></tr></thead><tbody>${v.delays.map((d, k) => html`<tr>
    <td><select name="fx_dc_${k}" data-fx aria-label="Cause">${options(pairs(withCur(DELAY_CAUSES, d.cause)), d.cause)}</select></td>
    <td class="r"><input class="narrow" type="number" name="fx_dh_${k}" data-fx min="0" max="24" step="any" value="${d.hours}" aria-label="Hours"></td></tr>`)}</tbody></table>`;
}

export function edSafety(r) {
  const v = editValues(r);
  return html`<div class="grid3">
    <label>Incident <select name="fx_sinc" data-fx>${options([['', 'No incidents or near misses'], ...pairs(withCur(INCIDENTS, v.incident))], v.incident)}</select></label>
    <label>Incident note <input name="fx_snote" data-fx value="${v.incidentNote}"></label>
    <label class="check"><input type="hidden" name="fx_stb_on" value="1"><input type="checkbox" name="fx_stb" data-fx ${v.toolbox ? 'checked' : ''}> Toolbox talk held</label>
  </div>`;
}

export const edNotes = r => html`<textarea name="fx_notes" data-fx rows="3" aria-label="Notes, one per line">${editValues(r).notes}</textarea>`;

export function edEquipment(r) {
  const v = editValues(r);
  return v.equipment.length ? html`<table class="table compact rep-table"><thead><tr><th>Equipment</th><th class="r">Qty</th><th class="r">Hours</th><th>Status</th></tr></thead><tbody>${v.equipment.map((e, k) => html`<tr>
    <td>${e.name}</td>
    <td class="r"><input class="narrow" type="number" name="fx_eq_${k}" data-fx min="0" value="${e.qty}" aria-label="${e.name}, quantity"></td>
    <td class="r"><input class="narrow" type="number" name="fx_eh_${k}" data-fx min="0" max="24" step="any" value="${e.hrs}" aria-label="${e.name}, hours"></td>
    <td><select name="fx_es_${k}" data-fx aria-label="${e.name}, status">${options(pairs(withCur(EQUIP_STATES, e.status)), e.status)}</select></td></tr>`)}</tbody></table>` : html`<p class="none">Nothing entered</p>`;
}

export function edAttendance(r) {
  const v = editValues(r);
  return html`<table class="table compact rep-table"><thead><tr><th>Name</th><th>Trade</th><th>State</th><th class="r">Overtime, h</th></tr></thead><tbody>${v.attendance.map((a, k) => html`<tr>
    <td>${a.name}</td><td>${a.trade}</td>
    <td><select name="fx_as_${k}" data-fx aria-label="${a.name}, state">${options(pairs(STATES), a.state)}</select></td>
    <td class="r"><input class="narrow" type="number" name="fx_ao_${k}" data-fx min="0" max="12" step="any" value="${a.ot || ''}" placeholder="0" aria-label="${a.name}, overtime"></td></tr>`)}</tbody></table>`;
}
