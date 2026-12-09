// v0.54.0 (Phase C, 20b part 1): a Field Report report's PDF drawn here by Field Report's own builder (js/fr/, copied
// by tools/sync-fr-pdf.mjs), from the whole report Field Report 2.23.0 keeps in projects/<id>/fieldReports/<date>.
// So Central Hub and Field Report give exactly the same PDF. The client copy is the same builder's client mode: no
// photo times and no time under the signatures. Photos come from Drive through the server, like the report page.

import { clientIds, CLIENT_PHOTOS, progressRows } from '../fr/model/pdfplan.js';   // v1.59.0; v1.60.0 exactly 12
import { schedule } from '../engine/gantt.js';
import { calendarOf } from '../engine/calendar.js';
import { buildPdf, loadPdfLib, photoCaption, weatherFile } from '../fr/pdf.js';
import { weatherTerm } from '../fr/model/report.js';
import { fieldPhoto, fieldOfficePdf } from '../sync/fieldreport.js';   // fieldOfficePdf: v1.94.0
import { downloadFile } from '../sync/share.js';
import { store } from '../core/store.js';
// v1.55.0 (owner, 12 Nov, FR 2.93.0): a gallery photo says "From Gallery" on the office copy only; older captions carried it.
const GAL_CAP = /^From gallery: |\s*·\s*From gallery$/i;
export const plainCap = cap => String(cap || '').replace(GAL_CAP, '');
import { tell } from '../core/image.js';

/** v1.98.0 (owner, 6 Dec): a photo's time in the PDF caption as the site's ("14:05"); office pictures kept a full date-time. */
export const capTime = t => { const s = String(t || ''); if (!/T\d\d:\d\d/.test(s)) return s; const d = new Date(s); return Number.isNaN(+d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/**
 * v1.98.0 (owner, 6 Dec: "the final PDF is not generated"): the photos in the PDF. The site's 12 chosen for the report, then
 * every picture the office added (gallery or crews), so the approved PDF shows what the preview showed. An office version
 * is never stopped by the 12-photo rule: a removed chosen photo is filled from the site's others. null = the site still
 * has to choose its 12 (a report not corrected by the office).
 */
export function pdfPhotoIds(all = [], pick = null, office = false) {
  const site = all.filter(p => !p.gallery), added = all.filter(p => p.gallery).map(p => p.id);
  const okPick = Array.isArray(pick) ? pick.filter(id => site.some(p => p.id === id)) : null;
  let ids = clientIds(site, okPick && okPick.length ? okPick : Array.isArray(pick) && !office ? pick : null);
  if (office && ids.length < CLIENT_PHOTOS) ids = [...ids, ...site.map(p => p.id).filter(id => !ids.includes(id))].slice(0, CLIENT_PHOTOS);
  if (!office && ids.length !== CLIENT_PHOTOS && site.length >= CLIENT_PHOTOS) return null;
  return [...ids, ...added.filter(id => !ids.includes(id))];
}

/** The saved Field Report record of a report: { full: { r, project, profile, sig, signedAt }, pdf, version, ... } or null. */
export const savedReport = (c, r) => store.getDoc(`projects/${c.project.id}/fieldReports/${r.date}`).catch(() => null);

/** Everything buildPdf takes, from the saved record. `pics` = { logo, weather, photos } read separately. */
export const pdfInput = (rec, pics = {}, client = false) => ({
  r: rec.full.r, project: rec.full.project, profile: rec.full.profile, file: rec.pdf || '', sig: rec.full.sig || '', signedAt: rec.full.signedAt || '', progress: rec.full.progress || [],   // v1.57.0 (owner R7): the chart, as the phone saved it
 
  logo: pics.logo || '', weather: pics.weather || '', photos: pics.photos || [], ...(client ? { client: true } : {}),
});

/**
 * v1.78.0 (owner, 19 Nov): the chart of a report saved without one (sent before the schedule reached the phone). Done
 * before = the schedule worked out from the approved reports before that day; done that day = the report's own lines.
 */
export function pastProgress(project, ws, date, items) {
  const before = (ws.reports || []).filter(x => x.review !== 'pending' && String(x.date || '') < date);
  const xl = (ws.xlProgress || []).filter(x => String(x.date || '') < date);
  const rows = schedule(ws.tasks || [], [...before, ...xl], { today: date, workDays: calendarOf(project, ws.reports || []) }).rows || [];
  const tasks = rows.filter(r => !r.milestone && r.name).map(r => ({ id: r.id, name: r.name, unit: r.qtyTotal ? r.unit || '' : '%', total: r.qtyTotal || 0, done: r.qtyTotal ? r.qtyDone : r.progress }));
  return progressRows({ tasks }, items || []);
}

/** The file name: Field Report's name. v1.54.0 (owner, 12 Nov: "dont label as client copy in the pdf"): the copy for the client has the same name, no "(client)". */
export const pdfFileName = rec => `${String(rec.pdf || `report-${rec.date}`).replace(/\.pdf$/i, '')}.pdf`;

const asDataUrl = url => fetch(url).then(x => (x.ok ? x.blob() : null)).then(b => (b ? new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(''); f.readAsDataURL(b); }) : '')).catch(() => '');
const sizeOf = src => new Promise(ok => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth || 4, h: i.naturalHeight || 3 }); i.onerror = () => ok({ w: 4, h: 3 }); i.src = src; });

/** Draws and downloads the PDF (or the client copy) of report `r`. */
export async function frPdf(c, r, client = false, v = 0) {
  // v0.55.0: an older version is read from where it is kept (projects/<id>/fieldVersions/<date>_v<n>)
  const rec = v ? await store.getDoc(`projects/${c.project.id}/fieldVersions/${r.date}_v${v}`).catch(() => null) : await savedReport(c, r);
  if (!rec?.full?.r) {
    tell('This report was sent before Field Report 2.23.0 (or not by the Both data route), so only its Drive PDF exists. Open it from the report.');
    return;
  }
  tell(client ? 'Making the client copy…' : 'Making the PDF…');
  try {
    const out = await reportBlob(c, r, rec);
    if (out.short) { tell(`The client copy needs exactly ${CLIENT_PHOTOS} photos for the client (${out.short} now). Choose them on the report page.`); return; }   // v1.60.0
    downloadFile(new File([out.blob], pdfFileName(rec, client), { type: 'application/pdf' }));
    tell(`✓ ${pdfFileName(rec, client)} downloaded.${out.missing > 0 ? ` ${out.missing} photo${out.missing > 1 ? 's' : ''} could not be read from Drive.` : ''}`);
  } catch (err) { tell(`The PDF could not be made: ${err?.message || err}`); }
}

/**
 * The report PDF of a saved record, as a blob: { blob, missing } (or { short: n } when the 12 photos are not chosen).
 * v1.93.0 (owner, 2 Dec): split from frPdf so the page can show the office version's PDF and Drive can keep it.
 */
export async function reportBlob(c, r, rec) {
    const JsPDF = await loadPdfLib();
    const code = rec.full.project?.code || c.project.fieldCode || '';
    const photos = [];
    // v1.59.0 (owner, 12 Nov): the client copy has only the 12 photos for the client (the PE or GM may have changed them)
    // v1.62.0 (owner, 15 Nov): one report for everyone: always the 12 chosen photos; the rest on the Dashboard and in Drive
    const all = rec.full.r.photos || [], ids = pdfPhotoIds(all, Array.isArray(r.field?.clientPick) ? r.field.clientPick : null, !!rec.office);   // v1.98.0
    if (!ids) return { short: clientIds(all, Array.isArray(r.field?.clientPick) ? r.field.clientPick : null).length || -1 };
    for (const ph of all.filter(p => ids.includes(p.id))) {
      const b64 = await picOf(code, rec.pdf, ph.id);
      if (!b64) continue;
      const data = `data:image/jpeg;base64,${b64}`;
      photos.push({ data, ...(await sizeOf(data)), at: capTime(ph.at), cap: plainCap(photoCaption(ph, rec.full.r.items)), gal: !!ph.gallery || GAL_CAP.test(String(ph.caption || '')) });
    }
    const w = weatherFile(weatherTerm(rec.full.r.start?.cond));
    const [logo, weather] = await Promise.all([asDataUrl('assets/fr/icon-192.png'), w ? asDataUrl(`assets/fr/weather/${w}.png`) : '']);
    // v1.62.0: Approved by, on the right. v1.77.0 (owner, 19 Nov): full name, role, date AND time, signature; the role and
    // signature given in Field Report fill what the record lacks (they were dropped: blank role, date only)
    const ap = r.approval || {}, fc = r.field?.checked || {};
    const approver = (ap.by || r.approvedBy) ? { name: ap.by || r.approvedBy, position: ap.title || (ap.from === 'field' ? fc.pos || '' : ''), sig: ap.sig || (ap.from === 'field' ? fc.sig || '' : ''), at: ap.at || r.approvedAt || '' } : null;
    const input = pdfInput(rec, { logo, weather, photos }, false);
    if (!input.progress.length && c.ws) { try { input.progress = pastProgress(c.project, c.ws, rec.full.r.date || r.date, rec.full.r.items); } catch { /* no chart */ } }
    const doc = buildPdf(JsPDF, { ...input, ...(approver ? { approver } : {}) });
    return { blob: doc.output('blob'), missing: ids.length - photos.length };
}

/** v1.94.0 (owner, 2 Dec): after the office version is saved, its PDF goes to Drive (script 7.82.0). Returns the file name. */
export async function officePdfToDrive(c, r, v) {
  const rec = await savedReport(c, r);
  if (!rec?.full?.r) throw new Error('the saved report has no full copy');
  const out = await reportBlob(c, r, rec);
  if (!out.blob) throw new Error(`exactly ${CLIENT_PHOTOS} photos must be chosen`);
  const data = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1] || ''); f.onerror = () => no(new Error('the PDF could not be read')); f.readAsDataURL(out.blob); });
  return (await fieldOfficePdf(r.field.pdf, v, data)).name;
}

/** v1.93.0 (owner, 2 Dec: "i modified the caption ... it didnt update in the final pdf"): once the office saved a version,
 * the page shows the PDF made from that saved version (the Drive file is the site's). Made once per version and kept. */
const savedPdfs = new Map();   // `${report id}|v` -> { url, busy }
export function officePdfOf(c, r) {
  const v = r.field?.office?.v;
  if (!v || r.source !== 'field') return null;
  const k = `${r.id}|${v}|${r.approvedAt || ''}`;
  if (!savedPdfs.has(k)) {
    savedPdfs.set(k, { url: '', busy: true });
    savedReport(c, r).then(rec => (rec?.full?.r ? reportBlob(c, r, rec) : null)).catch(() => null).then(out => {
      savedPdfs.set(k, { url: out?.blob ? URL.createObjectURL(out.blob) : '', busy: false, failed: !out?.blob });
      store.notify();
    });
  }
  return { v, ...savedPdfs.get(k) };
}

/* v1.90.0 (owner, 25 Nov): "when I change the caption and tick Remove, it should instantly change in the PDF preview".
 * The report page shows this preview, made here from the saved report with the office's photo edits (officever.js),
 * until the office version is saved; Drive's PDF changes only then. Photos read from Drive once and kept. */
const picCache = new Map();
const picOf = (code, pdf, id) => (picCache.has(`${pdf}|${id}`) ? Promise.resolve(picCache.get(`${pdf}|${id}`))
  : fieldPhoto(code, pdf, id).catch(() => '').then(b => { if (b) picCache.set(`${pdf}|${id}`, b); return b; }));
export async function frPreview(c, r, draft, officeFull) {
  const rec = await savedReport(c, r);
  if (!rec?.full?.r) return '';
  const full = officeFull(rec.full, { draft, at: new Date().toISOString() });
  const code = full.project?.code || c.project.fieldCode || '';
  // v1.98.0: the same photos as the approved PDF will have (pdfPhotoIds)
  const all = full.r.photos || [], ids = pdfPhotoIds(all, Array.isArray(r.field?.clientPick) ? r.field.clientPick : null, true);
  const added = new Map(draft.added.map(p => [p.id, p.data]));
  const photos = [];
  for (const ph of all.filter(p => ids.includes(p.id))) {
    const data = added.get(ph.id) || (await picOf(code, rec.pdf, ph.id).then(b => (b ? `data:image/jpeg;base64,${b}` : '')));
    if (!data) continue;
    photos.push({ data, ...(await sizeOf(data)), at: capTime(ph.at), cap: plainCap(photoCaption(ph, full.r.items)), gal: !!ph.gallery || GAL_CAP.test(String(ph.caption || '')) });
  }
  const w = weatherFile(weatherTerm(full.r.start?.cond));
  const [logo, weather] = await Promise.all([asDataUrl('assets/fr/icon-192.png'), w ? asDataUrl(`assets/fr/weather/${w}.png`) : '']);
  const input = pdfInput({ ...rec, full }, { logo, weather, photos }, false);
  if (!input.progress.length && c.ws) { try { input.progress = pastProgress(c.project, c.ws, full.r.date || r.date, full.r.items); } catch { /* no chart */ } }
  const doc = buildPdf(await loadPdfLib(), input);
  return URL.createObjectURL(doc.output('blob'));
}
