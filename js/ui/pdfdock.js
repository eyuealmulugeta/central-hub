// v1.92.0 (owner, 2 Dec): the report PDF beside a report no longer reloads or flickers. The page is drawn again with
// innerHTML on every change, which threw away and reloaded the PDF frame each time. The frame now lives outside the page
// (one dock on the body), laid over the page's place for it (.rv-pdf-slot); it loads again only when its address changes,
// and a new address loads behind the shown one and replaces it once ready, so the screen never goes blank.

// v1.98.0 (owner, 6 Dec): Previous / Next and "Page x of y" over the PDF made here (a blob: address, whose pages are
// counted), and Full screen with the same buttons, the arrow keys, and Esc to close. Drive's own viewer keeps its controls.
import { store } from '../core/store.js';
import { html } from './dom.js';

let dock = null, slotNow = null, queued = false;
const pg = { base: '', page: 1, pages: 0 };
const split = src => { const i = String(src).indexOf('#'); return i < 0 ? [String(src), ''] : [src.slice(0, i), src.slice(i + 1)]; };
const ours = () => pg.base.startsWith('blob:');
const urlOf = () => `${pg.base}#page=${pg.page}&view=FitV`;
/** Pages of a PDF made here (jsPDF writes each page as "/Type /Page"). */
const countPages = base => fetch(base).then(r => r.text()).then(t => (t.match(/\/Type\s*\/Page(?!s)/g) || []).length).catch(() => 0);

/** The bar above the PDF (and the same one on the full screen). */
export function pdfBar() {
  if (!pg.base) return '';
  return html`<div class="pdf-bar" role="toolbar" aria-label="PDF pages">${ours() ? html`
    <button type="button" class="btn small" data-act="pdfPrev" ${pg.page <= 1 ? 'disabled' : ''} aria-label="Previous page">‹ Previous</button>
    <span class="pdf-count" aria-live="polite">Page ${pg.page} of ${pg.pages || '…'}</span>
    <button type="button" class="btn small" data-act="pdfNext" ${pg.pages && pg.page >= pg.pages ? 'disabled' : ''} aria-label="Next page">Next ›</button>` : ''}
    <span class="grow"></span><button type="button" class="btn small" data-act="pdfFull" title="Full screen (Esc closes)">⛶ Full screen</button></div>`;
}
/** Go to page n (kept within the PDF). */
export function pdfGo(n) {
  if (!ours()) return;
  const to = Math.max(1, Math.min(pg.pages || n, n));
  if (to === pg.page) return;
  pg.page = to;
  // the PDF viewer does not follow a new #page on the same frame: a new frame opens on that page behind the shown one
  if (dock) frame(urlOf(), shown()?.title);
  fsBarFill();
  store.notify();
}
export const pdfActions = {
  pdfPrev() { pdfGo(pg.page - 1); },
  pdfNext() { pdfGo(pg.page + 1); },
  // the PDF fills the window on every device (iPhone Safari has no full screen for a page part); the browser's own full
  // screen is asked for too where it exists
  pdfFull() { if (!dock || dock.hidden) return; fsBarFill(); dock.classList.add('fs'); document.body.classList.add('pdf-fs'); dock.focus(); try { dock.requestFullscreen?.().catch(() => {}); } catch { /* not here */ } },
};
const isFull = () => !!dock && dock.classList.contains('fs');
function closeFull() {
  if (!isFull()) return;
  dock.classList.remove('fs'); document.body.classList.remove('pdf-fs');
  if (document.fullscreenElement === dock) document.exitFullscreen?.().catch(() => {});
  place();
}
/** The full screen's own bar (outside the page, so it is filled here). */
function fsBarFill() {
  const bar = dock?.querySelector('.pdf-fsbar');
  if (!bar) return;
  bar.querySelector('.pdf-count').textContent = ours() ? `Page ${pg.page} of ${pg.pages || '…'}` : '';
  bar.querySelectorAll('[data-go]').forEach(b => { b.hidden = !ours(); b.disabled = b.dataset.go === '-1' ? pg.page <= 1 : !!pg.pages && pg.page >= pg.pages; });
}

const make = () => {
  dock = document.createElement('div');
  dock.id = 'rv-pdf-dock';
  dock.hidden = true;
  dock.tabIndex = -1;
  dock.innerHTML = '<div class="pdf-fsbar" role="toolbar" aria-label="PDF pages"><button type="button" class="btn small" data-go="-1">‹ Previous</button><span class="pdf-count"></span><button type="button" class="btn small" data-go="1">Next ›</button><span class="grow"></span><button type="button" class="btn small" data-close>Close (Esc)</button></div>';
  dock.querySelector('.pdf-fsbar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.go) pdfGo(pg.page + Number(b.dataset.go)); else closeFull();
  });
  document.addEventListener('keydown', e => {
    if (!isFull()) return;
    if (e.key === 'Escape') { e.preventDefault(); closeFull(); return; }
    if (['ArrowRight', 'PageDown', 'ArrowDown'].includes(e.key)) { e.preventDefault(); pdfGo(pg.page + 1); }
    if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(e.key)) { e.preventDefault(); pdfGo(pg.page - 1); }
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) closeFull(); });   // Esc of the browser's own full screen
  document.body.append(dock);
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; place(); }); } };
  addEventListener('resize', later);
  document.addEventListener('scroll', later, true);
};

/** The frame shown now (the last one in the dock). */
const shown = () => [...dock.querySelectorAll('iframe')].pop() || null;

function load(src, title) {
  const [base, frag] = split(src);
  if (base === pg.base && shown()) return;   // v1.98.0: the same PDF: the page chosen stays
  pg.base = base; pg.page = Math.max(1, +(/(?:^|&)page=(\d+)/.exec(frag) || [])[1] || 1); pg.pages = 0;
  if (ours()) countPages(base).then(n => { if (pg.base === base) { pg.pages = n; if (n && pg.page > n) { pg.page = n; frame(urlOf(), shown()?.title); } fsBarFill(); store.notify(); } });
  src = ours() ? urlOf() : src;
  if (shown()?.dataset.src === src) return;
  frame(src, title);
}

/** A new frame for `src`, loaded behind the shown one, which it replaces once painted. */
function frame(src, title) {
  const cur = shown();
  const f = document.createElement('iframe');
  f.dataset.src = src;
  f.title = title || 'Report PDF';
  f.className = cur ? 'next' : '';
  f.addEventListener('load', () => {
    // the PDF viewer paints a moment after load: then the new frame replaces the old one
    setTimeout(() => { f.className = ''; [...dock.querySelectorAll('iframe')].filter(x => x !== f).forEach(x => x.remove()); }, cur ? 350 : 0);
  }, { once: true });
  f.src = src;
  dock.append(f);
}

/** Lays the dock over the slot, cut to the part of the slot that is on the screen. */
function place() {
  if (!dock || isFull()) return;
  const s = slotNow && slotNow.isConnected ? slotNow : null;
  if (!s) { dock.hidden = true; return; }
  const r = s.getBoundingClientRect(), view = s.closest('.view')?.getBoundingClientRect() || { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
  const top = Math.max(r.top, view.top), bottom = Math.min(r.bottom, view.bottom, innerHeight);
  if (bottom - top < 20 || !r.width) { dock.hidden = true; return; }
  dock.hidden = false;
  Object.assign(dock.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px`,
    clipPath: `inset(${top - r.top}px 0 ${r.bottom - bottom}px 0)` });
}

/** After every redraw: the review page gets its full height and the dock follows the slot (or hides). */
export function placePdfDock(root) {
  const slot = root.querySelector('.rv-pdf-slot');
  const rv = root.querySelector('.rv');
  if (rv) rv.style.height = innerWidth > 1000 ? `${Math.max(420, innerHeight - rv.getBoundingClientRect().top - 12)}px` : '';
  slotNow = slot;
  if (!slot) { if (dock) dock.hidden = true; pg.base = ''; return; }
  if (!dock) make();
  load(slot.dataset.pdf, slot.dataset.title);
  place();
}
