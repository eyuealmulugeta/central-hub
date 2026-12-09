// Central Hub backup: pushes a file to Google Drive through the Apps Script web app (Code.gs).
// The endpoint and shared secret are kept in this browser only.

const KEY = 'sf:drive';

export const driveConfig = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } },
  set(cfg) { localStorage.setItem(KEY, JSON.stringify(cfg)); },
};

const toBase64 = text => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};

/** `opts.folder` "2026/11/MJO" puts the file in that folder (v0.51.0, made when missing); `opts.pdf` keeps an HTML page as a PDF. */
export const saveToDrive = (name, text, mimeType = 'application/json', opts = {}) => saveBase64(name, toBase64(text), mimeType, opts);

/** The same for a file already read as base64 (a PDF or photo chosen on this computer). */
/**
 * ops Week 1 (W2, W3): an approved weekly report waits in Drive (_system/Weekly waiting) until Monday 08:30, when the Drive
 * script (Drive script v12, weeklySend) moves it to its folder and emails it to the one address `to` (the GM who approved it).
 */
export async function holdWeekly({ name, dataBase64, folder, to, subject, text, on = '' }) {   // v1.98.1: on = the day it is emailed (Drive script v13)
  const { endpoint, token } = driveConfig.get();
  if (!endpoint || !token) throw new Error('Enter the web app URL and shared secret first');
  const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token, action: 'weeklyHold', name, pdfBase64: dataBase64, folder, to, subject, text, on }) });
  const out = await res.json();
  if (!out.ok || !out.held) throw new Error(out.ok || /decode|undefined|null/i.test(out.error || '') ? 'The Drive script is older than v12: paste the new version and deploy it.' : out.error || 'Not held in Drive');
  return out;
}

export async function saveBase64(name, dataBase64, mimeType, { folder = '', pdf = false } = {}) {
  const { endpoint, token } = driveConfig.get();
  if (!endpoint || !token) throw new Error('Enter the web app URL and shared secret first');
  const res = await fetch(endpoint, {
    method: 'POST',
    // text/plain avoids a CORS preflight, which Apps Script cannot answer
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token, name, mimeType, dataBase64, ...(folder ? { folder } : {}), ...(pdf ? { pdf: true } : {}) }),
  });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error || 'Drive upload failed');
  return out;
}

/** v1.66.0 (owner, 15 Nov, R6b): move Central Hub's old Drive folder into the main folder once. names: { old code: '<CODE> <name>' }. */
export async function tidyDrive(dry, names) {
  const { endpoint, token } = driveConfig.get();
  if (!endpoint || !token) throw new Error('Google Drive is not set up on this computer (Backup).');
  const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token, action: 'tidy', dry: !!dry, names }) });
  const out = await res.json();
  if (!out.ok) throw new Error(out.id ? 'The Central Hub Drive script is older than v1.66.0: deploy apps-script/Code.gs.' : String(out.error || 'Drive refused.').replace(/^Error:\s*/, ''));
  return { dry: !!out.dry, steps: out.steps || [], left: out.left || [], more: !!out.more };
}
