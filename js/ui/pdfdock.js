// v1.92.0 (owner, 2 Dec): the report PDF beside a report no longer reloads or flickers. The page is drawn again with
// innerHTML on every change, which threw away and reloaded the PDF frame each time. The frame now lives outside the page
// (one dock on the body), laid over the page's place for it (.rv-pdf-slot); it loads again only when its address changes,
// and a new address loads behind the shown one and replaces it once ready, so the screen never goes blank.

let dock = null, slotNow = null, queued = false;

const make = () => {
  dock = document.createElement('div');
  dock.id = 'rv-pdf-dock';
  dock.hidden = true;
  document.body.append(dock);
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; place(); }); } };
  addEventListener('resize', later);
  document.addEventListener('scroll', later, true);
};

/** The frame shown now (the last one in the dock). */
const shown = () => dock.lastElementChild;

function load(src, title) {
  const cur = shown();
  if (cur && cur.dataset.src === src) return;
  const f = document.createElement('iframe');
  f.dataset.src = src;
  f.title = title || 'Report PDF';
  f.className = cur ? 'next' : '';
  f.addEventListener('load', () => {
    // the PDF viewer paints a moment after load: then the new frame replaces the old one
    setTimeout(() => { f.className = ''; [...dock.children].filter(x => x !== f).forEach(x => x.remove()); }, cur ? 350 : 0);
  }, { once: true });
  f.src = src;
  dock.append(f);
}

/** Lays the dock over the slot, cut to the part of the slot that is on the screen. */
function place() {
  if (!dock) return;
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
  if (!slot) { if (dock) dock.hidden = true; return; }
  if (!dock) make();
  load(slot.dataset.pdf, slot.dataset.title);
  place();
}
