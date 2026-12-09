// v1.96.0 (owner, 2 Dec): the GM, Admin and PE correct every section of a Field Report report in place on the Review
// page. This module reads the edited values from the form, checks them, lists every change (section, field, old, new)
// and applies them to Central Hub's copy (r.field, r.by, r.weather) and to Field Report's full report (full.r), from
// which the office version's PDF is made. Only reports waiting for approval are edited (owner, 2 Dec: an approved one is
// reopened first with Correct). Manpower and progress figures stay in their own fields (m_ o_ q_ p_ d_ n_).

import { itemReady, itemLine } from '../fr/model/items.js';
import { requestReady, planReady, planLine } from '../fr/model/end.js';
import { DELAY_CAUSES, EQUIP_STATES, INCIDENTS } from '../fr/model/day.js';
import { STATES } from '../fr/model/crew.js';

export { DELAY_CAUSES, EQUIP_STATES, INCIDENTS, STATES };
export const PRIORITIES = ['Normal', 'Urgent'];

const str = v => String(v ?? '').trim();
const numOr = (v, d = null) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The values shown in the editable sections: from Central Hub's copy of the report. */
export function editValues(r) {
  const f = r.field || {};
  const safety = str(f.safety);
  return {
    by: str(r.by), weather: str(r.weather), start: str(f.hours?.start), end: str(f.hours?.end),
    temp: f.tempC == null ? '' : String(f.tempC), ground: str(f.ground), location: str(f.location),
    activities: (f.progress || []).map(str),
    plan: (f.plan || []).map(str),
    requests: (f.requests || []).map(q => ({ text: str(q.text), priority: q.priority === 'Urgent' ? 'Urgent' : 'Normal' })),
    notes: (f.notes || []).map(str).join('\n'),
    incident: !safety || /^(none|no incidents?)$/i.test(safety) ? '' : safety, incidentNote: (f.safetyNotes || []).map(str).join(' '), toolbox: !!f.toolbox,
    delays: (f.delayItems || []).map(d => ({ cause: str(d.cause), hours: numOr(d.hours, 0) })),
    equipment: (f.equipment || []).map(e => ({ name: str(e.name), qty: numOr(e.qty, 0), hrs: numOr(e.hrs, 0), status: str(e.status) || 'Active' })),
    attendance: (f.attendance || []).map(a => ({ name: str(a.name), trade: str(a.trade), state: a.state || 'present', ot: numOr(a.ot, 0) })),
  };
}

/** The values typed in the form (FormData), over the shown ones. */
export function readEdits(fd, r) {
  const v = editValues(r), get = (k, d) => (fd.has(k) ? fd.get(k) : d);
  // v1.98.0 (owner, 6 Dec): lines added with "+ Add" follow the site's lines (the same names, the next numbers); a new line
  // left empty is dropped
  const more = (from, name, make, keep) => { const out = []; for (let k = from; fd.has(`${name}_${k}`); k++) { const x = make(k); if (keep(x)) out.push({ ...x, added: true }); } return out; };
  return {
    by: str(get('by', v.by)), weather: str(get('weather', v.weather)), start: str(get('fx_hs', v.start)), end: str(get('fx_he', v.end)),
    temp: str(get('fx_temp', v.temp)), ground: str(get('fx_ground', v.ground)), location: str(get('fx_loc', v.location)),
    activities: [...v.activities.map((x, k) => str(get(`fx_act_${k}`, x))), ...more(v.activities.length, 'fx_act', k => ({ t: str(fd.get(`fx_act_${k}`)) }), x => x.t).map(x => x.t)],
    plan: [...v.plan.map((x, k) => str(get(`fx_plan_${k}`, x))), ...more(v.plan.length, 'fx_plan', k => ({ t: str(fd.get(`fx_plan_${k}`)) }), x => x.t).map(x => x.t)],
    requests: [...v.requests.map((q, k) => ({ text: str(get(`fx_rq_${k}`, q.text)), priority: get(`fx_rp_${k}`, q.priority) === 'Urgent' ? 'Urgent' : 'Normal' })),
      ...more(v.requests.length, 'fx_rq', k => ({ text: str(fd.get(`fx_rq_${k}`)), priority: fd.get(`fx_rp_${k}`) === 'Urgent' ? 'Urgent' : 'Normal' }), x => x.text)],
    notes: String(get('fx_notes', v.notes)).split('\n').map(str).filter(Boolean).join('\n'),
    incident: str(get('fx_sinc', v.incident)), incidentNote: str(get('fx_snote', v.incidentNote)),
    toolbox: fd.has('fx_stb_on') ? fd.get('fx_stb') === 'on' : v.toolbox,
    delays: [...v.delays.map((d, k) => ({ cause: str(get(`fx_dc_${k}`, d.cause)), hours: str(get(`fx_dh_${k}`, d.hours)) })),
      ...more(v.delays.length, 'fx_dh', k => ({ cause: str(fd.get(`fx_dc_${k}`)), hours: str(fd.get(`fx_dh_${k}`)) }), x => x.hours !== '' && Number(x.hours) !== 0)],
    equipment: [...v.equipment.map((e, k) => ({ name: e.name, qty: str(get(`fx_eq_${k}`, e.qty)), hrs: str(get(`fx_eh_${k}`, e.hrs)), status: str(get(`fx_es_${k}`, e.status)) })),
      ...more(v.equipment.length, 'fx_en', k => ({ name: str(fd.get(`fx_en_${k}`)), qty: str(fd.get(`fx_eq_${k}`)), hrs: str(fd.get(`fx_eh_${k}`)), status: str(fd.get(`fx_es_${k}`)) || 'Active' }), x => x.name)],
    attendance: v.attendance.map((a, k) => ({ name: a.name, trade: a.trade, state: str(get(`fx_as_${k}`, a.state)), ot: str(get(`fx_ao_${k}`, a.ot)) })),
  };
}

/**
 * What is wrong with the edits, in words ([] = fine). `manpower` = the edited crew by trade ({ trade, count, ot }).
 * Numbers are 0 or more, times are HH:MM with the end after the start, hours fit in a day, and a trade's crew is never
 * smaller than the people of that trade marked present in Attendance.
 */
export function editProblems(e, manpower = []) {
  const out = [];
  const bad = (v, max, what) => { const n = numOr(v, NaN); if (v !== '' && v != null && (!Number.isFinite(n) || n < 0 || (max != null && n > max))) out.push(`${what}: enter a number from 0${max != null ? ` to ${max}` : ''}.`); };
  if (!e.by) out.push('Information, Prepared by: enter a name.');
  if (e.start && !TIME.test(e.start)) out.push('Information, Work started: use HH:MM.');
  if (e.end && !TIME.test(e.end)) out.push('Information, Work finished: use HH:MM.');
  if (TIME.test(e.start) && TIME.test(e.end) && e.end <= e.start) out.push('Information: work must finish after it starts.');
  if (e.temp !== '' && (!Number.isFinite(Number(e.temp)) || Number(e.temp) < -30 || Number(e.temp) > 60)) out.push('Information, Temperature: enter °C from -30 to 60.');
  e.requests.forEach((q, k) => { if (!q.text) out.push(`Requests, line ${k + 1}: the text cannot be empty (the site's request stays; send it back to remove it).`); });
  e.delays.forEach((d, k) => { bad(d.hours, 24, `Delays, line ${k + 1}, hours`); if (!d.cause) out.push(`Delays, line ${k + 1}: choose a cause.`); });
  e.equipment.forEach((x, k) => { if (x.added && !(Number(x.qty) > 0)) out.push(`Equipment, ${x.name}: enter how many.`); bad(x.qty, 999, `Equipment, ${x.name || `line ${k + 1}`}, quantity`); bad(x.hrs, 24, `Equipment, ${x.name || `line ${k + 1}`}, hours`); });
  e.attendance.forEach((a, k) => { bad(a.ot, 12, `Attendance, ${a.name || `line ${k + 1}`}, overtime`); if (!STATES.includes(a.state)) out.push(`Attendance, ${a.name}: choose a state.`); });
  for (const m of manpower) { bad(m.count, 999, `Manpower, ${m.trade}, people`); bad(m.ot, 999, `Manpower, ${m.trade}, overtime`); }
  const here = new Map();
  for (const a of e.attendance) if (a.state === 'present' && a.trade) here.set(a.trade, (here.get(a.trade) || 0) + 1);
  const crew = new Map(manpower.map(m => [m.trade, Number(m.count) || 0]));
  for (const [t, n] of here) if ((crew.get(t) || 0) < n) out.push(`Manpower, ${t}: ${crew.get(t) || 0} is fewer than the ${n} marked present in Attendance.`);
  return out;
}

const shown = v => (v === '' || v == null ? 'none' : String(v));

/** Every change: { section, field, old, new }. `oldCrew`/`newCrew` = the crew by trade before and after. */
export function editChanges(r, e, { oldCrew = [], newCrew = [] } = {}) {
  const v = editValues(r), out = [];
  const add = (section, field, a, b) => { if (String(a ?? '') !== String(b ?? '')) out.push({ section, field, old: shown(a), new: shown(b) }); };
  add('Information', 'Prepared by', v.by, e.by); add('Information', 'Weather', v.weather, e.weather);
  add('Information', 'Work started', v.start, e.start); add('Information', 'Work finished', v.end, e.end);
  add('Information', 'Temperature, °C', v.temp, e.temp); add('Information', 'Ground', v.ground, e.ground); add('Information', 'Location', v.location, e.location);
  e.activities.forEach((x, k) => add('Progress summary', `Activity ${k + 1}${k >= v.activities.length ? ', added' : ''}`, v.activities[k] ?? '', x));
  e.plan.forEach((x, k) => add('Next-day schedule', `Line ${k + 1}${k >= v.plan.length ? ', added' : ''}`, v.plan[k] ?? '', x));
  e.requests.forEach((q, k) => { const o = v.requests[k]; if (!o) { add('Requests', `Request ${k + 1}, added`, '', `${q.text} (${q.priority})`); return; } add('Requests', `Request ${k + 1}`, o.text, q.text); add('Requests', `Request ${k + 1}, priority`, o.priority, q.priority); });
  add('Notes', 'Notes', v.notes, e.notes);
  add('Safety', 'Incident', v.incident || 'None', e.incident || 'None'); add('Safety', 'Incident note', v.incidentNote, e.incidentNote); add('Safety', 'Toolbox talk', v.toolbox ? 'held' : 'not held', e.toolbox ? 'held' : 'not held');
  e.delays.forEach((d, k) => { const o = v.delays[k]; if (!o) { add('Work delay', `Delay ${k + 1}, added`, '', `${d.cause || 'Other'}, ${numOr(d.hours, 0)} h`); return; } add('Work delay', `Delay ${k + 1}, cause`, o.cause, d.cause); add('Work delay', `Delay ${k + 1}, hours`, o.hours, numOr(d.hours, 0)); });
  e.equipment.forEach((y, k) => { const x = v.equipment[k]; if (!x) { add('Equipment', `${y.name}, added`, '', `${numOr(y.qty, 0)} × ${numOr(y.hrs, 0)} h, ${y.status}`); return; } add('Equipment', `${x.name}, quantity`, x.qty, numOr(y.qty, 0)); add('Equipment', `${x.name}, hours`, x.hrs, numOr(y.hrs, 0)); add('Equipment', `${x.name}, status`, x.status, y.status); });
  v.attendance.forEach((a, k) => { const b = e.attendance[k]; add('Attendance', `${a.name}, state`, a.state, b.state); add('Attendance', `${a.name}, overtime`, a.ot, numOr(b.ot, 0)); });
  const was = new Map(oldCrew.map(m => [m.trade, m])), now = new Map(newCrew.map(m => [m.trade, m]));
  for (const t of new Set([...was.keys(), ...now.keys()])) { add('Manpower', `${t}, people`, Number(was.get(t)?.count) || 0, Number(now.get(t)?.count) || 0); add('Manpower', `${t}, overtime`, Number(was.get(t)?.ot) || 0, Number(now.get(t)?.ot) || 0); }
  return out;
}

/** A change in words, for the version's list, Field Report's history and the site's notification. */
export const changeLine = x => `${x.section}, ${x.field}: ${x.old} to ${x.new}`;

/** Central Hub's copy with the edits (spread into the report record). */
export function fieldWithEdits(r, e) {
  const f = r.field || {};
  const delays = e.delays.map((d, k) => ({ ...(f.delayItems || [])[k], cause: d.cause, hours: numOr(d.hours, 0) }));
  return {
    by: e.by, weather: e.weather,
    field: {
      ...f, hours: e.start || e.end ? { start: e.start, end: e.end } : f.hours || null, tempC: numOr(e.temp), ground: e.ground, location: e.location,
      progress: e.activities, plan: e.plan, requests: e.requests.map((q, k) => ({ ...(f.requests || [])[k], text: q.text, priority: q.priority })),   // v1.98.0: added lines too
      notes: e.notes ? e.notes.split('\n') : [],
      safety: e.incident || 'None', toolbox: e.toolbox, safetyNotes: e.incident && e.incidentNote ? [e.incidentNote] : [],
      delayItems: delays, delays: delays.map(d => ({ k: d.cause, h: d.hours })),
      equipment: e.equipment.map((x, k) => ({ ...(f.equipment || [])[k], name: x.name, qty: numOr(x.qty, 0), hrs: numOr(x.hrs, 0), status: x.status })),
      attendance: e.attendance.map((a, k) => ({ ...(f.attendance || [])[k], state: a.state, ot: a.state === 'present' ? numOr(a.ot, 0) : 0 })),
    },
  };
}

/** Removes "<zone · task · qty>: " from an edited line when the item keeps those parts, so the PDF does not say them twice. */
const textOf = (line, prefix) => (prefix && line.startsWith(`${prefix}: `) ? line.slice(prefix.length + 2) : prefix && line === prefix ? '' : null);

/**
 * Field Report's full report (full.r) with the edits, for the office version and its PDF. Each list matches Central Hub's
 * copy in order (the same filters Field Report uses when it writes the report file). `crew` = the edited crew by trade.
 */
export function fullWithEdits(fr, e, crew = []) {
  const r = structuredClone(fr || {});
  r.start = { ...(r.start || {}), start: e.start || r.start?.start || '', end: e.end || r.start?.end || '', ground: e.ground, location: e.location, tempC: numOr(e.temp, '') };
  const items = (r.items || []).filter(itemReady);
  // v1.98.0: the lines added in Central Hub, as Field Report's own entries
  const nid = k => `o${Date.now().toString(36)}${k}`;
  r.items = r.items || [];
  e.activities.slice(items.length).forEach((t, k) => r.items.push({ id: nid(`a${k}`), at: '', zone: '', type: '', taskId: '', task: '', text: t, qty: null, unit: '', photos: [], milestoneId: '', planId: '' }));
  items.forEach((it, k) => {
    const line = e.activities[k];
    if (line == null) return;
    const t = textOf(line, itemLine(it));
    if (t != null) it.text = t; else Object.assign(it, { text: line, task: '', type: '', qty: null, zone: '' });
  });
  const plan = (r.plan || []).filter(planReady);
  plan.forEach((x, k) => {
    const line = e.plan[k];
    if (line == null || line === planLine(x)) return;
    const pre = [x.zone, x.task || x.type].filter(Boolean).join(' · '), t = textOf(line, pre);
    if (t != null) x.text = t; else Object.assign(x, { text: line, zone: '', task: '', type: '', taskId: '' });
  });
  r.plan = r.plan || [];
  e.plan.slice(plan.length).forEach((t, k) => r.plan.push({ id: nid(`p${k}`), zone: '', type: '', task: '', taskId: '', text: t }));
  const reqs = (r.requests || []).filter(requestReady);
  r.requests = r.requests || [];
  e.requests.slice(reqs.length).forEach((q, k) => r.requests.push({ id: nid(`q${k}`), category: '', text: q.text, priority: q.priority }));
  reqs.forEach((q, k) => { if (e.requests[k]) { q.text = e.requests[k].text; q.priority = e.requests[k].priority; } });
  r.notes = e.notes;
  r.safety = { ...(r.safety || {}), incident: !!e.incident, kind: e.incident || '', note: e.incident ? e.incidentNote : '', toolbox: e.toolbox };
  const delays = (r.delays || []).filter(d => d.cause);
  r.delays = r.delays || [];
  e.delays.slice(delays.length).forEach(d => r.delays.push({ cause: d.cause || 'Other', hours: numOr(d.hours, 0) }));
  delays.forEach((d, k) => { if (e.delays[k]) { d.cause = e.delays[k].cause; d.hours = numOr(e.delays[k].hours, 0); } });
  const eq = (r.equipment || []).filter(x => x.name && x.qty > 0);
  r.equipment = r.equipment || [];
  e.equipment.slice(eq.length).forEach(y => r.equipment.push({ name: y.name, qty: numOr(y.qty, 0), hrs: numOr(y.hrs, 0), status: y.status }));
  eq.forEach((x, k) => { const y = e.equipment[k]; if (y) { x.qty = numOr(y.qty, 0); x.hrs = numOr(y.hrs, 0); x.status = y.status; } });
  const rows = r.crew?.rows || [], marked = rows.filter(x => x.state);
  marked.forEach((x, k) => { const a = e.attendance[k]; if (a) { x.state = a.state; x.ot = a.state === 'present' ? numOr(a.ot, 0) : 0; } });
  // the crew of a trade beyond the people named present is the "extra" count Field Report keeps by trade
  if (r.crew && crew.length) {
    const here = new Map();
    for (const x of rows) if (x.state === 'present') here.set(x.trade || 'Other', (here.get(x.trade || 'Other') || 0) + 1);
    r.crew.extra = crew.map(m => ({ trade: m.trade, qty: Math.max(0, (Number(m.count) || 0) - (here.get(m.trade) || 0)) })).filter(x => x.qty > 0);
  }
  return r;
}
