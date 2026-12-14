// v1.109.0 (owner, 14 Dec): Settings › My settings › Notifications I get. One switch per type, grouped, All on / All off,
// quiet hours, and for the Admin/GM a lock on the keep-on types. See engine/notifprefs.js.
import { store } from '../core/store.js';
import { html } from './dom.js';
import { tell } from '../core/image.js';
import { typesFor, grouped, offAfter } from '../engine/notifprefs.js';

const sw = (k, on, title, sub, dis) => html`<button type="button" class="np-sw" data-act="npFlip" data-k="${k}" aria-pressed="${on}" ${dis ? 'disabled' : ''}><span><b>${title}</b>${sub ? html`<br><span class="muted small">${sub}</span>` : ''}</span><span class="np-dot ${on ? 'on' : ''}"></span></button>`;

export function notifPrefsBox() {
  const p = store.notifPrefs, locked = store.notifLocked, admin = store.isAdmin, off = new Set(p.off || []), q = p.q;
  return html`<div class="np">
    <p class="muted small">What Central Hub shows on this and your other computers. Turning one off never hides the record. Phone notifications: Field Report › Me › Notifications I get.</p>
    ${grouped(typesFor(admin)).map(({ g, items }) => html`<div class="np-g"><b>${g}</b><span><button type="button" class="btn small" data-act="npAll" data-g="${g}" data-on="1">All on</button> <button type="button" class="btn small" data-act="npAll" data-g="${g}" data-on="0">All off</button></span></div>
      ${items.map(t => {
        const lk = locked.includes(t.k), on = lk || !off.has(t.k);
        const sub = lk ? 'Locked on by the Admin' : t.keep ? 'Stays on unless you confirm' : '';
        return html`${sw(t.k, on, t.l, sub, lk && !admin)}${admin && t.keep ? html`<button type="button" class="btn small np-lock" data-act="npLock" data-k="${t.k}">${lk ? 'Unlock for everyone' : 'Lock on for everyone'}</button>` : ''}`;
      })}`)}
    <div class="np-g"><b>Quiet hours</b></div>
    ${sw('', !!q, 'Quiet hours', q ? `${q.from}–${q.to} site time: no Discuss pop-ups. Urgent notices still show.` : 'Off')}
    ${q ? html`<div class="np-q"><label>From <input id="npFrom" type="time" value="${q.from}"></label> <label>To <input id="npTo" type="time" value="${q.to}"></label> <button type="button" class="btn small" data-act="npQuietSave">Save</button></div>` : ''}
  </div>`;
}

const save = async (off, q) => {
  try { await store.saveNotifPrefs(off, q); tell('Saved. It applies on all your computers.'); }
  catch (e) { tell(`Not saved: ${e.message}`); }
};

export const npActions = {
  npFlip(el) {
    const k = el.dataset.k, p = store.notifPrefs;
    if (!k) { save(p.off, p.q ? null : { from: '22:00', to: '06:00' }); return; }   // the quiet hours switch
    const t = typesFor(store.isAdmin).find(x => x.k === k); if (!t) return;
    if (store.notifLocked.includes(k)) { tell('The Admin keeps this one on for everyone.'); return; }
    const on = (p.off || []).includes(k);
    if (!on && t.keep && !confirm(`Turn off "${t.l}"? It is a security or approval alert: you may miss something that waits for you.`)) return;
    save(offAfter(p.off, [k], on, store.notifLocked), p.q);
  },
  npAll(el) {
    const p = store.notifPrefs, on = el.dataset.on === '1', items = typesFor(store.isAdmin).filter(t => t.g === el.dataset.g);
    const keep = items.filter(t => t.keep && !store.notifLocked.includes(t.k));
    let keys = items.map(t => t.k);
    if (!on && keep.length && !confirm(`Turn off all of ${el.dataset.g}, including ${keep.map(t => t.l).join(', ')}? Press Cancel to keep those on.`)) keys = keys.filter(k => !keep.some(t => t.k === k));
    save(offAfter(p.off, keys, on, store.notifLocked), p.q);
  },
  npQuietSave() {
    const f = document.getElementById('npFrom')?.value || '', t = document.getElementById('npTo')?.value || '';
    if (!/^\d\d:\d\d$/.test(f) || !/^\d\d:\d\d$/.test(t) || f === t) { tell('Choose two different times.'); return; }
    save(store.notifPrefs.off, { from: f, to: t });
  },
  async npLock(el) {
    if (!store.isAdmin) return;
    const k = el.dataset.k, cur = store.notifLocked, lk = cur.includes(k);
    if (!confirm(lk ? 'Unlock it? Each person can turn it off again.' : 'Lock it on for everyone? Nobody can turn it off until you unlock it.')) return;
    try { await store.saveNotifLock(lk ? cur.filter(x => x !== k) : [...cur, k]); tell('Saved for everyone.'); }
    catch (e) { tell(`Not saved: ${e.message}`); }
  },
};
