// v1.99.0: the page a client opens from their link (client.html?t=<token>). Nobody signs in: the token is what lets the
// client read their one link, fill in their company's details and upload the trade licence and the signatory's ID.
// Nothing else of Central Hub is readable from here (firestore.rules, storage.rules). See engine/clientform.js.

import { firebaseConfig } from './config.js';
import { GROUPS, UPLOADS, UPLOAD, LANGS, linkState, formMissing, uploadOk, fileMeta, formRecord, editsLeft, cleanForm, say } from './engine/clientform.js';

const FIREBASE = '10.12.2';
const BASE = 'company/main';
const params = new URLSearchParams(location.search);
const token = (params.get('t') || '').replace(/[^0-9a-f]/g, '');
const local = !firebaseConfig || params.has('local');
const app = document.getElementById('app');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOCALES = { en: 'en-GB', am: 'am-ET', fr: 'fr-FR' };

let lang = LANGS.some(([k]) => k === params.get('lang')) ? params.get('lang') : '';
let link = null, form = null, data = null, draft = {}, picked = {}, consent = false, message = '', busy = false, sent = false;
const co = () => link?.letterhead?.name || 'Amistad Prefab';
const t = (key, vars = {}) => esc(say(lang, key, { co: co(), ...vars }));
const when = ms => new Date(ms).toLocaleString(LOCALES[lang] || 'en-GB', { dateStyle: 'long', timeStyle: 'short' });

// ---- where the records are: the shared database, or this browser in the demo ----

async function openData() {
  if (local) {
    const read = () => { try { return JSON.parse(localStorage.getItem('sf:company')) || {}; } catch { return {}; } };
    const write = co => localStorage.setItem('sf:company', JSON.stringify(co));
    const fileData = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
    return {
      link: async () => (read().clientlinks || []).find(l => l.id === token) || null,
      form: async () => (read().clientforms || []).find(f => f.id === token && f.status === 'pending') || null,
      upload: async (name, file) => { try { localStorage.setItem(`sf:clientfile:${token}_${name}`, await fileData(file)); } catch { /* the demo browser is full: keep the record */ } },
      save: async rec => { const c = read(); c.clientforms = [...(c.clientforms || []).filter(f => f.id !== token), { ...rec, sentAt: new Date().toISOString() }]; write(c); },
    };
  }
  const sdk = name => import(`https://www.gstatic.com/firebasejs/${FIREBASE}/firebase-${name}.js`);
  const [{ initializeApp }, F, S] = await Promise.all([sdk('app'), sdk('firestore-lite'), sdk('storage')]);
  const fb = initializeApp(firebaseConfig);
  const db = F.getFirestore(fb);
  const get = async path => { try { const snap = await F.getDoc(F.doc(db, path)); return snap.exists() ? snap.data() : null; } catch { return null; } };
  return {
    link: () => get(`${BASE}/clientlinks/${token}`),
    form: () => get(`${BASE}/clientforms/${token}`),   // readable only while the link is open and the form pending
    upload: (name, file) => S.uploadBytes(S.ref(S.getStorage(fb), `clientforms/${token}/${name}`), file, { contentType: file.type }),
    save: rec => F.setDoc(F.doc(db, `${BASE}/clientforms/${token}`), { ...rec, sentAt: F.serverTimestamp() }),
  };
}

// ---- the page ----

function chrome() {
  document.documentElement.lang = lang;
  document.title = `${say(lang, 'title')} · ${co()}`;
  document.getElementById('co').textContent = co();
  document.getElementById('coline').textContent = [link?.letterhead?.address, link?.letterhead?.phone, link?.letterhead?.email].filter(Boolean).join(' · ');
  document.getElementById('langs').innerHTML = LANGS.map(([k, n]) => `<button type="button" data-lang="${k}" class="${k === lang ? 'on' : ''}" aria-label="${esc(n)}">${k === 'am' ? 'አማ' : k.toUpperCase()}</button>`).join('');
  document.getElementById('foot').textContent = say(lang, 'consent', { co: co() }).split('. ').slice(1).join('. ');
}

function show(key) { chrome(); app.innerHTML = `<div class="card"><h1>${t(key === 'used' ? 'sentTitle' : 'title')}</h1><p class="${key === 'used' ? 'ok' : 'bad'}">${t(key)}</p></div>`; }

function input(k, max, req) {
  const type = /email/i.test(k) ? 'email' : k === 'phone' ? 'tel' : 'text';
  const auto = { legalName: 'organization', address: 'street-address', country: 'country-name', contactName: 'name', phone: 'tel', email: 'email', signatoryName: 'off' }[k] || 'off';
  const wide = k === 'address' || k === 'billingAddress' || k === 'legalName';
  const v = esc(draft[k] || '');
  const field = wide && k !== 'legalName' ? `<textarea name="${k}" rows="2" maxlength="${max}" ${req ? 'required' : ''} autocomplete="${auto}">${v}</textarea>` : `<input type="${type}" name="${k}" value="${v}" maxlength="${max}" ${req ? 'required' : ''} autocomplete="${auto}">`;
  return `<label class="${wide ? 'wide' : ''}"><span>${t(k)} ${req ? `<em title="${t('required')}">*</em>` : ''}</span>${field}</label>`;
}

function draw() {
  chrome();
  if (sent) { app.innerHTML = `<div class="card"><h1>${t('sentTitle')}</h1><p class="ok">${t('sentText')}</p></div>`; return; }
  const left = form ? editsLeft(form) : null;
  const had = form?.files || {};
  app.innerHTML = `
    <div class="card"><h1>${t('title')}</h1><p>${t('intro')}</p>
      ${link.clientName || link.projectName ? `<p class="muted">${esc([link.clientName, link.projectName].filter(Boolean).join(' · '))}</p>` : ''}
      <p class="muted">${t('until', { when: when(link.untilMs) })}</p>
      ${form ? `<p class="${left ? 'muted' : 'bad'}">${left ? t('again', { when: when(Date.parse(form.at)), n: left }) : t('none')}</p>` : ''}
      ${message ? `<p class="bad" role="alert">${esc(message)}</p>` : ''}</div>
    <form id="form" novalidate>
      ${GROUPS.map(([g, fs]) => `<section class="card"><h2>${t(g)}</h2>${g === 'billing' ? `<p class="muted">${t('billingHint')}</p>` : ''}<div class="grid">${fs.map(([k, max, req]) => input(k, max, req)).join('')}</div></section>`).join('')}
      <section class="card"><h2>${t('uploads')}</h2><p class="muted">${t('uploadHint')}</p>
        ${UPLOADS.map(u => `<label><span>${t(u)} <em title="${t('required')}">*</em></span>
          ${had[u] ? `<span class="muted">${t('uploaded')} ${esc(had[u].name)} · ${t('replace')}</span>` : ''}
          ${picked[u] ? `<span class="ok">${esc(picked[u].name)}</span>` : ''}
          <input type="file" name="${u}" accept="${UPLOAD.accept}"></label>`).join('')}
      </section>
      <section class="card">
        <label class="check"><input type="checkbox" name="consent" ${consent ? 'checked' : ''} required> <span>${t('consent')} <em>*</em></span></label>
        <button class="primary" type="submit" ${busy || left === 0 ? 'disabled' : ''}>${busy ? t('sending') : t('send')}</button>
      </section>
    </form>`;
}

function keep() {
  const f = document.getElementById('form');
  if (!f) return;
  for (const [, fs] of GROUPS) for (const [k] of fs) if (f.elements[k]) draft[k] = f.elements[k].value;
  consent = !!f.elements.consent?.checked;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-lang]');
  if (!b) return;
  keep(); lang = b.dataset.lang; message = '';
  link ? (sent || !linkState(link) ? draw() : show(linkState(link))) : chrome();
});

document.addEventListener('change', e => {
  const el = e.target;
  if (el.type !== 'file' || !UPLOADS.includes(el.name)) return;
  keep();
  const file = el.files?.[0];
  const why = file ? uploadOk(file) : '';
  message = why ? say(lang, why, { co: co() }) : '';
  if (file && !why) picked[el.name] = file; else delete picked[el.name];
  draw();
});

document.addEventListener('submit', async e => {
  if (e.target.id !== 'form') return;
  e.preventDefault();
  if (busy) return;
  keep();
  const f = cleanForm(draft);
  const files = { ...(form?.files || {}) };
  for (const u of UPLOADS) if (picked[u]) files[u] = fileMeta(picked[u]);
  const miss = formMissing(f, files, consent);
  if (miss.length) { message = `${say(lang, 'missing')} ${miss.map(k => say(lang, k, { co: co() }).replace(/\.$/, '')).join(', ')}`; draw(); return; }
  if (form && !editsLeft(form)) { message = say(lang, 'none', { co: co() }); draw(); return; }
  busy = true; message = ''; draw();
  try {
    for (const u of UPLOADS) if (picked[u]) await data.upload(u, picked[u]);
    await data.save(formRecord(f, { token, files, lang, edits: form ? (+form.edits || 0) + 1 : 0 }));
    sent = true; picked = {};
  } catch (err) {
    message = say(lang, form && /permission/i.test(`${err?.code} ${err?.message}`) ? 'wait' : 'failed', { co: co() });
  }
  busy = false; draw();
});

(async () => {
  try {
    if (token.length < 40) { lang ||= 'en'; show('bad'); return; }
    data = await openData();
    link = await data.link();
    lang ||= link?.lang || (navigator.language || 'en').slice(0, 2);
    if (!LANGS.some(([k]) => k === lang)) lang = 'en';
    const why = linkState(link);
    if (why) { show(why === 'missing' ? 'bad' : why); return; }
    form = await data.form();
    if (form) draft = { ...form };
    draw();
  } catch { lang ||= 'en'; show('failed'); }
})();
