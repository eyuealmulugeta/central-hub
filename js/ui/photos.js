// v0.23.1: the site photos of a Field Report report, kept in Drive by Field Report 2.1.0 (report file field photoFiles,
// script 7.31.0). They are read through the server (fieldAction photoGet, office people only), once per session, and
// filled in after the page is drawn. In the local demo a drawn sample stands in for each photo.

import { clientIds, CLIENT_PHOTOS } from '../fr/model/pdfplan.js';   // v1.59.0
import { html } from './dom.js';
import { fieldPhoto, fieldVideo, fieldReady } from '../sync/fieldreport.js';
import { store } from '../core/store.js';

const cache = new Map();   // "size|proj|report|id" -> Promise<object URL, or '' when it could not be read>
// v1.25.0 (owner, 8 Nov: photos load quickly): each picture is kept in this browser (Cache Storage), so a day, a
// project or a page seen before shows at once and is not downloaded again
const SHELF = 'site-photos-v1';
const shelfKey = k => `/__photo/${k.split('|').map(encodeURIComponent).join('/')}`;
async function fromShelf(k) {
  try { const r = await (await caches.open(SHELF)).match(shelfKey(k)); return r ? URL.createObjectURL(await r.blob()) : ''; } catch { return ''; }
}
async function toShelf(k, blob) { try { await (await caches.open(SHELF)).put(shelfKey(k), new Response(blob, { headers: { 'content-type': blob.type || 'image/jpeg' } })); } catch { /* private window: shown, not kept */ } }
const b64Blob = d => fetch(`data:image/jpeg;base64,${d}`).then(r => r.blob());
/** One picture: size 'tile' (small, for the tiles) or '' (the screen copy). */
export function photoAt(key, size = '') {
  const k = `${size}|${key}`;
  if (!cache.has(k)) {
    const [proj, report, id] = key.split('|');
    cache.set(k, (async () => {
      const kept = typeof caches !== 'undefined' ? await fromShelf(k) : '';
      if (kept) return kept;
      const d = await fieldPhoto(proj, report, id, false, size), b = await b64Blob(d);
      if (typeof caches !== 'undefined') toShelf(k, b);
      return URL.createObjectURL(b);
    })().catch(() => { cache.delete(k); return ''; }));
  }
  return cache.get(k);
}

/**
 * v1.26.0 (owner, 8 Nov): a site video played in the page (muted on the tiles, with sound on the full screen). Kept in
 * this browser like the photos. '' when it cannot be played here (too big, or not readable): Drive's player then.
 */
const vcache = new Map();
let vqueue = Promise.resolve();   // one video download at a time, so the photos are not held up
export function videoAt(proj, id) {
  const k = `video|${proj}|${id}`;
  if (!vcache.has(k)) {
    vcache.set(k, (async () => {
      const kept = typeof caches !== 'undefined' ? await fromShelf(k) : '';
      if (kept) return kept;
      const job = vqueue.then(() => fieldVideo(proj, id));
      vqueue = job.catch(() => {});
      const out = await job;
      if (!out.data) return '';
      const b = await fetch(`data:${out.type || 'video/mp4'};base64,${out.data}`).then(r => r.blob());
      if (typeof caches !== 'undefined') toShelf(k, b);
      return URL.createObjectURL(b);
    })().catch(() => { vcache.delete(k); return ''; }));
  }
  return vcache.get(k);
}

/** The photos Field Report kept in Drive for this report (older reports have none). */
export const photoList = r => (r?.field?.photoFiles || []).filter(p => p && p.id);

const label = p => [p.time, p.zone, p.task, p.caption].filter(Boolean).join(' · ');   // v1.92.0 (owner, 2 Dec): no "From gallery" label

/** The photos, perPage to a block (a printed page); each picture is filled in by fillPhotos(). '' when there are none. */
/**
 * v1.92.0 (owner, 2 Dec): `edit` = { draft } on the report under review: the caption is typed under each picture, each
 * picture has Remove, and the tile after the last one adds pictures from the gallery (saved as a new office version).
 */
export function photoGrid(r, c, { perPage = 0, cls = '', pick = false, edit = null } = {}) {
  const list = photoList(r), proj = c.project?.fieldCode || '', pdf = r?.field?.pdf || '';
  if (edit && !list.length && proj && pdf) return editGrid(r, list, edit.draft, `${proj}|${pdf}|`, () => '');   // v1.98.0: a report with no photos can get some too
  if (!list.length || !proj || !pdf) return '';
  // v1.59.0 (owner, 12 Nov): with more than 12 photos, the 12 for the client are marked; the PE or GM changes them until approval
  const many = list.length > 0,   // v1.60.0: always (exactly 12)
  forClient = many ? clientIds(list, Array.isArray(r.field?.clientPick) ? r.field.clientPick : null) : [];
  const tag = p => !many ? '' : pick ? html`<button type="button" class="btn small ${forClient.includes(p.id) ? 'primary' : ''}" data-act="clientPick" data-id="${r.id}" data-v="${p.id}">${forClient.includes(p.id) ? '✓ For client' : '+ For client'}</button>`
    : forClient.includes(p.id) ? html`<span class="chip ok">For client</span>` : '';
  const fig = p => html`<figure class="ph"><img src="data:," alt="${p.caption || 'Site photo'}" data-fphoto="${proj}|${pdf}|${p.id}"><figcaption>${label(p)} ${tag(p)}</figcaption></figure>`;
  if (edit) return editGrid(r, list, edit.draft, `${proj}|${pdf}|`, tag);
  const pages = [];
  for (let i = 0; i < list.length; i += perPage || list.length) pages.push(list.slice(i, i + (perPage || list.length)));
  return html`${pages.map(pg => html`<div class="ph-grid ${cls}">${pg.map(fig)}</div>`)}`;
}

/** v1.92.0: the pictures of the report under review, each with its caption and Remove, then the Add tile. */
function editGrid(r, list, d, key, tag) {
  const meta = p => [p.time, p.zone, p.task].filter(Boolean).join(' · ');
  const fig = p => {
    const gone = d.gone.includes(p.id);
    return html`<figure class="ph ph-edit ${gone ? 'ph-gone' : ''}"><img src="data:," alt="${p.caption || 'Site photo'}" data-fphoto="${key}${p.id}">
      <input class="ph-cap" data-chg="phCap" data-id="${r.id}" data-p="${p.id}" value="${d.cap[p.id] ?? (p.caption || '')}" placeholder="Caption" aria-label="Caption" ${gone ? 'disabled' : ''}>
      <figcaption><label class="check"><input type="checkbox" data-chg="phDrop" data-id="${r.id}" data-p="${p.id}" ${gone ? 'checked' : ''}> Remove</label> ${gone ? '' : tag(p)} <span>${meta(p)}</span></figcaption></figure>`;
  };
  // v1.98.0 (owner, 6 Dec): an added picture shows its time like the site's (never a file name), and who took it when it came from a crew
  const added = p => html`<figure class="ph ph-edit"><img src="${p.data}" alt="Added picture">
      <input class="ph-cap" data-chg="phAddCap" data-id="${r.id}" data-p="${p.id}" value="${p.cap}" placeholder="Caption" aria-label="Caption">
      <figcaption><label class="check"><input type="checkbox" data-chg="phAddDrop" data-id="${r.id}" data-p="${p.id}"> Remove</label> <span>${[p.at, p.crew ? `From ${p.crew}` : ''].filter(Boolean).join(' · ')}</span></figcaption></figure>`;
  return html`<div class="ph-grid ph-editing">${list.map(fig)}${d.added.map(added)}
    ${d.adding ? html`<div class="ph ph-add ph-busy"><span>Adding ${d.adding} picture${d.adding === 1 ? '' : 's'}…</span></div>` : ''}
    <label class="ph ph-add" title="Pictures added here go into the report's PDF as a new office version"><span>+ Add picture from gallery</span>
      <input type="file" accept="image/*" multiple hidden data-chg="phAdd" data-id="${r.id}"></label>
    <button type="button" class="ph ph-add" data-act="phCrewOpen" data-id="${r.id}" title="Photos from crews of this project (Daily report, Photos from crews)"><span>+ Add pictures from other crews</span></button></div>`;
}

/** A drawn sample for the local demo (no Drive there). */
const sample = n => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#dfe6ee"/><path d="M0 300 L140 150 L220 230 L290 170 L400 300Z" fill="#9fb3c8"/><text x="200" y="60" font-family="sans-serif" font-size="22" text-anchor="middle" fill="#41536a">Sample photo ${n}</text></svg>`)}`;

/** Fills in every photo on the page (after each draw). */
export function fillPhotos(root) {
  root.querySelectorAll('img[data-fphoto]').forEach((img, i) => {
    if (img.getAttribute('src') !== 'data:,') return;
    const k = img.dataset.fphoto, size = img.dataset.fsize || '';   // v1.25.0: data-fsize="tile" = the small picture
    if (!store.cloud && !fieldReady()) { img.src = sample(i + 1); return; }
    photoAt(k, size).then(u => { if (u) img.src = u; else img.closest('figure')?.classList.add('ph-missing'); });
  });
  // v1.26.0: site videos play in the page; a tile stays on its cover picture when the video cannot be read here
  root.querySelectorAll('video[data-fvideo]').forEach(v => {
    if (v.dataset.filled || !store.cloud) return;
    v.dataset.filled = '1';
    const [proj, id] = v.dataset.fvideo.split('|');
    videoAt(proj, id).then(u => {
      if (!u) { v.dispatchEvent(new CustomEvent('novideo', { bubbles: true })); return; }
      v.src = u;
      v.play?.().catch(() => {});
    });
  });
}
