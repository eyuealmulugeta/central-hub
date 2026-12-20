// v1.110.0: folding cards and the (i) icon of the Settings pages.
// A card stays as it was left (open or closed) while the app is open. The (i) shows its text on hover and
// keyboard focus, and as a pop-up on a tap; a tap anywhere else or Escape closes it.
import { html } from './dom.js';

const openState = new Map();

/** The (i) icon with its description. */
export const tip = (text, about = 'About this') => html`<span class="tipw"><button type="button" class="info" aria-label="${about}" aria-expanded="false">i</button><span class="tip" role="tooltip">${text}</span></span>`;

/** One folding card. first: open until the person closes it. force: open now, whatever was left. */
export function fold({ id, key = id, title, fact = '', info = null, first = false, force = false }, body) {
  const open = force || (openState.has(key) ? openState.get(key) : first);
  return html`
    <details class="card set-box fold" id="${id}" data-fold="${key}" ${open ? 'open' : ''}>
      <summary><span class="fold-title">${title}</span>${info ? tip(info, `About ${title}`) : ''}<span class="fold-fact muted">${fact}</span></summary>
      <div class="fold-body">${body}</div>
    </details>`;
}

if (typeof document !== 'undefined') {
  const close = keep => {
    for (const w of document.querySelectorAll('.tipw.open')) {
      if (w === keep) continue;
      w.classList.remove('open');
      w.querySelector('.info')?.setAttribute('aria-expanded', 'false');
    }
  };
  // 'toggle' does not bubble: listen on the way down
  document.addEventListener('toggle', e => { const k = e.target?.dataset?.fold; if (k) openState.set(k, e.target.open); }, true);
  document.addEventListener('click', e => {
    const btn = e.target.closest?.('.info');
    const wrap = e.target.closest?.('.tipw') || null;
    close(wrap);
    if (!btn) return;
    e.preventDefault();   // inside a card heading the tap must not fold the card
    btn.setAttribute('aria-expanded', String(wrap.classList.toggle('open')));
  });
  document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; close(); if (document.activeElement?.classList.contains('info')) document.activeElement.blur(); });
}
