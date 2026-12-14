// v1.109.0 (owner, 14 Dec): Settings › Notifications in Central Hub. What Central Hub itself shows (the urgent notice
// pop-up, the Discuss pop-up and the computer's notification, the Admin's 🔔 count) can be turned on or off per person.
// Choices: notifPrefs/<email> = { email, off: [keys], q: { from, to } | null, at } (the person's own, on every computer);
// notifPrefs/_lock = { locked: [keys], by, at } (the Admin/GM keeps keep-on types on for everyone).
// Phone notifications are Field Report's: Field Report › Me › Notifications I get (script 7.86.0 checks them).
// Pure: no DOM, no network. Turning one off never hides the record (Discuss, Notifications page, urgent log).

export const GROUPS = ['Approvals', 'Reports', 'Requests', 'Crew', 'Finance', 'Security', 'System'];

// key, group, words, who sees it ('admin' = the Admin and the GM, '' = everyone), keep on (confirm; lockable), urgent (never held)
export const CH_TYPES = [
  ['reports', 'Approvals', 'Report waiting for review (🔔 count)', 'admin', 1, 0],
  ['requests', 'Requests', 'Site request waiting (🔔 count)', 'admin', 1, 0],
  ['devices', 'Security', 'New phone waiting for approval (🔔 count)', 'admin', 1, 1],
  ['urgent', 'System', 'Urgent notice pop-up', '', 1, 1],
  ['chat', 'System', 'Discuss message pop-up and computer notification', '', 0, 0],
];

export const typesFor = admin => CH_TYPES.filter(t => !t[3] || admin).map(t => ({ k: t[0], g: t[1], l: t[2], keep: !!t[4], urgent: !!t[5] }));
export const grouped = types => GROUPS.map(g => ({ g, items: types.filter(t => t.g === g) })).filter(x => x.items.length);

/** The new "off" list after one switch or a whole group; locked types never go off. */
export function offAfter(off, keys, on, locked = []) {
  const set = new Set(off || []);
  for (const k of keys) { if (on || locked.includes(k)) set.delete(k); else set.add(k); }
  return [...set];
}

/** Is hh:mm inside the quiet hours (they may cross midnight)? Same rule as Field Report's. */
export const inQuiet = (q, hhmm) => !!q && q.from !== q.to && (q.from < q.to ? hhmm >= q.from && hhmm < q.to : hhmm >= q.from || hhmm < q.to);

/** The site clock (Africa/Addis_Ababa, UTC+3, no summer time) as hh:mm. */
export const siteHm = (now = Date.now()) => new Date(now + 3 * 36e5).toISOString().slice(11, 16);

/** Is this type shown to this person now? Locked = always; off = no; in quiet hours only urgent ones. */
export function allowed(prefs, locked, key, now = Date.now()) {
  const t = CH_TYPES.find(x => x[0] === key);
  if ((locked || []).includes(key)) return true;
  if ((prefs?.off || []).includes(key)) return false;
  return !(t && !t[5] && key === 'chat' && inQuiet(prefs?.q, siteHm(now)));   // quiet hours hold the Discuss pop-ups only
}

/** The record saved: only known keys, a valid hh:mm pair or none. */
export function cleanPrefs(email, off, q, locked = []) {
  const keys = CH_TYPES.map(t => t[0]), hm = /^([01]\d|2[0-3]):[0-5]\d$/;
  return {
    email: String(email || '').toLowerCase(),
    off: [...new Set((off || []).filter(k => keys.includes(k) && !locked.includes(k)))],
    q: q && hm.test(q.from) && hm.test(q.to) && q.from !== q.to ? { from: q.from, to: q.to } : null,
    at: new Date().toISOString(),
  };
}
