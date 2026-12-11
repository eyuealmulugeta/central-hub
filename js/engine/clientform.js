// v1.99.0 (owner, 11 Dec): the client information form. The Admin makes a link per project (or per client contract);
// the client fills in their company's details on their phone without signing in (client.html), with the trade licence
// and the signatory's ID; the Admin reviews, corrects and approves them into the agreement fields. Shared by Central Hub
// and client.html, so it imports nothing.
//
// How it holds together (see firestore.rules and storage.rules):
//   clientlinks/<token>   the link: a long random token, open until untilMs, revocable. Read by whoever has the token.
//   clientforms/<token>   the client's answers, "Pending review". Read back by the client only while the link is open
//                         and the form pending; sent again at most MAX_EDITS times, EDIT_GAP_S apart (rate limit).
//   Storage clientforms/<token>/licence|signatoryId   the uploads: PDF/JPG/PNG/WEBP up to 5 MB. Read by the Admin only.
// Owner's choice (11 Dec): all four groups fill the agreement; the uploads stay in the client file (not annexes).

export const LINK_DAYS = 14;
export const MAX_DAYS = 30;
export const MAX_EDITS = 5;
export const EDIT_GAP_S = 60;
export const LANGS = [['en', 'English'], ['am', 'አማርኛ'], ['fr', 'Français']];
export const UPLOAD = { maxBytes: 5 * 1024 * 1024, types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], accept: '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp' };
export const UPLOADS = ['licence', 'signatoryId'];

/** [group, [[field, max length, required]]]. Billing is optional: empty billing fields take the company's. */
export const GROUPS = [
  ['party', [['legalName', 120, true], ['regNo', 60, true], ['taxNo', 60, true], ['address', 300, true], ['country', 60, true]]],
  ['signatory', [['signatoryName', 120, true], ['signatoryTitle', 80, true]]],
  ['contact', [['contactName', 120, true], ['phone', 40, true], ['email', 160, true]]],
  ['billing', [['billingName', 120, false], ['billingAddress', 300, false], ['billingTaxNo', 60, false], ['billingRef', 80, false], ['billingEmail', 160, false]]],
];
export const FIELDS = GROUPS.flatMap(([, f]) => f.map(([k]) => k));
export const MAX = Object.fromEntries(GROUPS.flatMap(([, f]) => f.map(([k, n]) => [k, n])));
export const REQUIRED = GROUPS.flatMap(([, f]) => f.filter(x => x[2]).map(([k]) => k));
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
/** 48 hex characters nobody can guess. */
export const newToken = (random = n => crypto.getRandomValues(new Uint8Array(n))) => hex(random(24));

/** The address a client opens. */
export const clientUrl = (token, base = 'https://hub.amistadprefab.com/', local = false) => `${base.replace(/\/?$/, '/')}client.html?${local ? 'local&' : ''}t=${token}`;

/**
 * A new link. It holds only what the client's page needs: the letterhead, the client's and project's names and the
 * language. No values, prices or staff details (the client reads it).
 */
export function makeLink({ projectId = '', projectName = '', contractId = '', clientName = '', lang = 'en', days = LINK_DAYS, letterhead = {}, now = Date.now(), id = newToken() }) {
  const d = Math.min(MAX_DAYS, Math.max(1, Math.round(+days || LINK_DAYS)));
  const lh = { name: String(letterhead.name || 'Amistad Prefab').slice(0, 120), address: String(letterhead.address || '').slice(0, 300), phone: String(letterhead.phone || '').slice(0, 60), email: String(letterhead.email || '').slice(0, 160) };
  return { id, kind: 'client', projectId, projectName: String(projectName).slice(0, 120), contractId, clientName: String(clientName).slice(0, 120), lang: LANGS.some(([k]) => k === lang) ? lang : 'en', letterhead: lh, status: 'open', untilMs: now + d * 864e5, at: new Date(now).toISOString() };
}

/** '' while the link can be used; otherwise why not: 'revoked', 'used' (approved), 'expired' or 'missing'. */
export function linkState(link, now = Date.now()) {
  if (!link) return 'missing';
  if (link.status === 'revoked') return 'revoked';
  if (link.status === 'used') return 'used';
  if (link.status !== 'open' || !(link.untilMs > now)) return 'expired';
  return '';
}
export const revokeLink = (link, now = Date.now()) => ({ ...link, status: 'revoked', revokedAt: new Date(now).toISOString() });

/** The answers, trimmed and cut to their lengths; the email addresses in small letters. */
export function cleanForm(input = {}) {
  const out = {};
  for (const k of FIELDS) {
    let v = String(input[k] ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX[k]);
    if (k === 'email' || k === 'billingEmail') v = v.toLowerCase();
    out[k] = v;
  }
  return out;
}

/** What is missing or wrong: field names, 'emailBad', 'billingEmailBad', the upload names, 'consent'. */
export function formMissing(f, files = {}, consent = true) {
  const out = REQUIRED.filter(k => !String(f[k] || '').trim());
  if (f.email && !EMAIL.test(f.email)) out.push('emailBad');
  if (f.billingEmail && !EMAIL.test(f.billingEmail)) out.push('billingEmailBad');
  for (const u of UPLOADS) if (!files[u]) out.push(u);
  if (!consent) out.push('consent');
  return out;
}

/** '' when a file may be uploaded, else 'type' or 'size'. */
export function uploadOk(file) {
  if (!file) return 'type';
  if (!UPLOAD.types.includes(file.type)) return 'type';
  if (!(file.size > 0) || file.size > UPLOAD.maxBytes) return 'size';
  return '';
}
/** What is kept about an uploaded file on the form (the file itself is in Storage). */
export const fileMeta = (file, now = Date.now()) => ({ name: String(file.name || '').slice(0, 120), type: file.type, size: file.size, at: new Date(now).toISOString() });

/** The record written to clientforms/<token>. The page adds sentAt (the server's time). */
export function formRecord(f, { token, files = {}, lang = 'en', edits = 0, at = new Date().toISOString() }) {
  const keep = {};
  for (const u of UPLOADS) if (files[u]) keep[u] = files[u];
  return { id: token, link: token, ...cleanForm(f), files: keep, consent: true, lang: LANGS.some(([k]) => k === lang) ? lang : 'en', status: 'pending', at, edits };
}
/** The client may send again while pending, at most MAX_EDITS times. */
export const editsLeft = form => (form && form.status === 'pending' ? Math.max(0, MAX_EDITS - (+form.edits || 0)) : 0);

/** The agreement fields made from an approved form: empty billing fields take the company's. */
export function toAgreement(form, { by = '', now = Date.now() } = {}) {
  const f = cleanForm(form);
  return {
    ...f,
    billingName: f.billingName || f.legalName, billingAddress: f.billingAddress || f.address, billingTaxNo: f.billingTaxNo || f.taxNo, billingEmail: f.billingEmail || f.email,
    formId: form.id || '', approvedAt: new Date(now).toISOString(), approvedBy: by,
  };
}

/** The contract's party and contact from approved details; only what is still empty is filled. */
export function contractFill(contract, info) {
  return {
    clientInfo: info,
    party: contract.party || info.legalName,
    contact: contract.contact || [info.contactName, info.phone, info.email].filter(Boolean).join(', '),
  };
}
/** The project's client block: the approved details as `info` (new field), the old fields filled only if empty. */
export function projectClient(client = {}, info) {
  return {
    ...client,
    name: client.name || info.legalName, address: client.address || [info.address, info.country].filter(Boolean).join(', '),
    contact: client.contact || info.email || info.phone, taxId: client.taxId || info.taxNo, info,
  };
}

/** Rows for print and review, in the order of the form: [group, [[label, value]]]. */
export function agreementRows(info, lang = 'en') {
  if (!info) return [];
  const t = T[lang] || T.en;
  return GROUPS.map(([g, fs]) => [t[g], fs.map(([k]) => [t[k], info[k] || '']).filter(([, v]) => v)]).filter(([, r]) => r.length);
}

/** The page's words. {co} is the company on the letterhead. */
export const T = {
  en: {
    title: 'Client information', intro: 'Please fill in your company\'s details for the agreement with {co}. Fields marked * are required.',
    party: 'Company', signatory: 'Authorised signatory', contact: 'Contact person', billing: 'Billing details', uploads: 'Documents',
    legalName: 'Company legal name', regNo: 'Registration number', taxNo: 'Tax number (TIN / VAT)', address: 'Registered address', country: 'Country',
    signatoryName: 'Signatory full name', signatoryTitle: 'Signatory title or position',
    contactName: 'Contact person', phone: 'Phone', email: 'Email',
    billingName: 'Invoice to (name)', billingAddress: 'Billing address', billingTaxNo: 'Tax number on invoices', billingRef: 'PO or reference number', billingEmail: 'Invoice email',
    billingHint: 'Leave empty to use the company details above.',
    licence: 'Trade licence', signatoryId: 'Signatory ID or passport', uploadHint: 'PDF, JPG, PNG or WEBP, up to 5 MB.', uploaded: 'Received:', replace: 'Choose a new file to replace it.',
    consent: 'I confirm these details are correct and that I may give them. {co} uses them only to prepare and manage our agreement, invoices and official notices. They are kept securely, seen only by {co}\'s management, and not shared with anyone else unless the law requires it.',
    send: 'Send', sending: 'Sending…', sentTitle: 'Thank you', sentText: 'Your details were sent to {co} for review.',
    again: 'You sent this form on {when}. You may correct it and send it again ({n} left).', until: 'This link works until {when}.',
    missing: 'Please complete:', emailBad: 'a valid email', billingEmailBad: 'a valid invoice email', type: 'Only PDF, JPG, PNG or WEBP files.', size: 'The file is larger than 5 MB.',
    bad: 'This link is not valid. Please ask {co} for a new one.', expired: 'This link has expired. Please ask {co} for a new one.', revoked: 'This link was cancelled. Please ask {co} for a new one.', used: 'Your details were already approved. Thank you.',
    wait: 'Please wait a minute before sending again.', failed: 'Sending failed. Check the connection and try again.', none: 'No changes left. Please contact {co}.', lang: 'Language', required: 'required',
  },
  am: {
    title: 'የደንበኛ መረጃ', intro: 'ከ{co} ጋር ለሚደረገው ስምምነት የድርጅትዎን መረጃ ይሙሉ። * ምልክት ያላቸው መሙላት ግዴታ ነው።',
    party: 'ድርጅት', signatory: 'ሥልጣን ያለው ፈራሚ', contact: 'የሚገናኙት ሰው', billing: 'የክፍያ መጠየቂያ መረጃ', uploads: 'ሰነዶች',
    legalName: 'የድርጅቱ ሕጋዊ ስም', regNo: 'የምዝገባ ቁጥር', taxNo: 'የግብር ከፋይ መለያ ቁጥር (TIN / VAT)', address: 'የተመዘገበ አድራሻ', country: 'አገር',
    signatoryName: 'የፈራሚው ሙሉ ስም', signatoryTitle: 'የፈራሚው የሥራ መደብ',
    contactName: 'የሚገናኙት ሰው', phone: 'ስልክ', email: 'ኢሜይል',
    billingName: 'ደረሰኝ የሚወጣለት (ስም)', billingAddress: 'የክፍያ አድራሻ', billingTaxNo: 'በደረሰኝ ላይ የሚጻፍ የግብር ቁጥር', billingRef: 'የግዢ ትዕዛዝ ወይም ማጣቀሻ ቁጥር', billingEmail: 'ደረሰኝ የሚላክበት ኢሜይል',
    billingHint: 'ባዶ ከተተወ ከላይ ያለው የድርጅቱ መረጃ ይወሰዳል።',
    licence: 'የንግድ ፈቃድ', signatoryId: 'የፈራሚው መታወቂያ ወይም ፓስፖርት', uploadHint: 'PDF፣ JPG፣ PNG ወይም WEBP፣ እስከ 5 MB።', uploaded: 'ደርሷል፦', replace: 'ለመቀየር አዲስ ፋይል ይምረጡ።',
    consent: 'ይህ መረጃ ትክክል መሆኑንና የመስጠት መብት እንዳለኝ አረጋግጣለሁ። {co} መረጃውን ስምምነታችንን፣ ደረሰኞችንና ይፋዊ ማሳወቂያዎችን ለማዘጋጀትና ለማስተዳደር ብቻ ይጠቀምበታል። በጥንቃቄ ይቀመጣል፣ የ{co} አመራሮች ብቻ ያዩታል፣ ሕግ ካላስገደደ በስተቀር ለማንም አይሰጥም።',
    send: 'ላክ', sending: 'በመላክ ላይ…', sentTitle: 'እናመሰግናለን', sentText: 'መረጃዎ ለግምገማ ወደ {co} ተልኳል።',
    again: 'ይህን ቅጽ በ{when} ልከዋል። አስተካክለው እንደገና መላክ ይችላሉ (የቀሩ {n})።', until: 'ይህ ሊንክ እስከ {when} ያገለግላል።',
    missing: 'እባክዎ ይሙሉ፦', emailBad: 'ትክክለኛ ኢሜይል', billingEmailBad: 'ትክክለኛ የደረሰኝ ኢሜይል', type: 'PDF፣ JPG፣ PNG ወይም WEBP ፋይሎች ብቻ።', size: 'ፋይሉ ከ5 MB በላይ ነው።',
    bad: 'ይህ ሊንክ ትክክል አይደለም። እባክዎ ከ{co} አዲስ ይጠይቁ።', expired: 'የዚህ ሊንክ ጊዜ አልፏል። እባክዎ ከ{co} አዲስ ይጠይቁ።', revoked: 'ይህ ሊንክ ተሰርዟል። እባክዎ ከ{co} አዲስ ይጠይቁ።', used: 'መረጃዎ ቀድሞ ጸድቋል። እናመሰግናለን።',
    wait: 'እንደገና ከመላክዎ በፊት አንድ ደቂቃ ይጠብቁ።', failed: 'መላክ አልተሳካም። ግንኙነቱን አረጋግጠው እንደገና ይሞክሩ።', none: 'ተጨማሪ ማስተካከያ አይቻልም። እባክዎ {co}ን ያነጋግሩ።', lang: 'ቋንቋ', required: 'ግዴታ',
  },
  fr: {
    title: 'Informations client', intro: 'Veuillez remplir les informations de votre société pour le contrat avec {co}. Les champs marqués * sont obligatoires.',
    party: 'Société', signatory: 'Signataire autorisé', contact: 'Personne de contact', billing: 'Facturation', uploads: 'Documents',
    legalName: 'Raison sociale', regNo: 'Numéro d\'immatriculation (RCCM)', taxNo: 'Numéro fiscal (NIF / TVA)', address: 'Adresse du siège', country: 'Pays',
    signatoryName: 'Nom complet du signataire', signatoryTitle: 'Fonction du signataire',
    contactName: 'Personne de contact', phone: 'Téléphone', email: 'E-mail',
    billingName: 'Facturer à (nom)', billingAddress: 'Adresse de facturation', billingTaxNo: 'Numéro fiscal sur les factures', billingRef: 'Bon de commande ou référence', billingEmail: 'E-mail de facturation',
    billingHint: 'Laissez vide pour reprendre les informations de la société.',
    licence: 'Licence commerciale', signatoryId: 'Pièce d\'identité ou passeport du signataire', uploadHint: 'PDF, JPG, PNG ou WEBP, 5 Mo maximum.', uploaded: 'Reçu :', replace: 'Choisissez un nouveau fichier pour le remplacer.',
    consent: 'Je confirme que ces informations sont exactes et que je suis autorisé(e) à les fournir. {co} les utilise uniquement pour préparer et gérer notre contrat, les factures et les notifications officielles. Elles sont conservées en sécurité, consultées uniquement par la direction de {co} et ne sont communiquées à personne d\'autre, sauf obligation légale.',
    send: 'Envoyer', sending: 'Envoi…', sentTitle: 'Merci', sentText: 'Vos informations ont été envoyées à {co} pour vérification.',
    again: 'Vous avez envoyé ce formulaire le {when}. Vous pouvez le corriger et l\'envoyer à nouveau ({n} restant(s)).', until: 'Ce lien est valable jusqu\'au {when}.',
    missing: 'Veuillez compléter :', emailBad: 'un e-mail valide', billingEmailBad: 'un e-mail de facturation valide', type: 'Uniquement des fichiers PDF, JPG, PNG ou WEBP.', size: 'Le fichier dépasse 5 Mo.',
    bad: 'Ce lien n\'est pas valide. Demandez-en un nouveau à {co}.', expired: 'Ce lien a expiré. Demandez-en un nouveau à {co}.', revoked: 'Ce lien a été annulé. Demandez-en un nouveau à {co}.', used: 'Vos informations ont déjà été approuvées. Merci.',
    wait: 'Veuillez patienter une minute avant de renvoyer.', failed: 'L\'envoi a échoué. Vérifiez la connexion et réessayez.', none: 'Plus de modification possible. Contactez {co}.', lang: 'Langue', required: 'obligatoire',
  },
};
/** One phrase in a language, with {co}, {when} and {n} filled in. */
export const say = (lang, key, vars = {}) => String((T[lang] || T.en)[key] ?? T.en[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
