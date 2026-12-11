// v1.99.0 (owner, 11 Dec): Client information form, the Admin's side. Shown on an open client contract (Agreements) and
// under the project's Client (Documents, project settings). The Admin makes a link (random token, 14 days by default,
// can be revoked), the client fills it in on client.html, the form waits as "Pending review" (Today: Needs your action),
// and the Admin corrects it and approves it into the agreement fields: the contract's clientInfo (and party/contact if
// empty) or the project's client.info (and its name/address/contact/tax ID if empty). New fields only.

import { store } from '../core/store.js';
import { html, options, chip } from './dom.js';
import { GROUPS, UPLOADS, LANGS, LINK_DAYS, MAX_DAYS, T, makeLink, linkState, revokeLink, clientUrl, cleanForm, formMissing, toAgreement, contractFill, projectClient } from '../engine/clientform.js';

let draft = { lang: 'en', days: LINK_DAYS };
let notice = '', editing = '';
const L = T.en;
const STATE = { '': ['Open', 'ok'], expired: ['Expired', 'warn'], revoked: ['Revoked', ''], used: ['Approved', 'info'], missing: ['Missing', 'warn'] };
const when = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const base = () => (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? `${location.origin}/` : 'https://hub.amistadprefab.com/');
const urlOf = l => clientUrl(l.id, base(), !store.cloud);
const linksOf = (company, target, project) => (company.clientlinks || [])
  .filter(l => (target.kind === 'contract' ? l.contractId === target.id : !l.contractId && l.projectId === project?.id))
  .sort((a, b) => String(b.at).localeCompare(String(a.at)));

/** The forms waiting for the Admin on one project (Today: Needs your action). */
export function pendingForms(company, projectId) {
  const links = new Map((company.clientlinks || []).map(l => [l.id, l]));
  return (company.clientforms || []).filter(f => f.status === 'pending' && (links.get(f.id)?.projectId || '') === (projectId || ''))
    .map(f => ({ id: f.id, legalName: f.legalName, at: f.at, contractId: links.get(f.id)?.contractId || '' }));
}

function infoTable(info, target) {
  const ed = editing === `info:${target.kind}:${target.id || ''}`;
  return html`<table class="table compact"><tbody>${GROUPS.map(([g, fs]) => html`<tr><th colspan="2">${L[g]}</th></tr>${fs.map(([k]) => (ed || info[k]) ? html`<tr><td class="muted">${L[k]}</td><td>${ed
    ? html`<input data-chg="ciInfo" data-kind="${target.kind}" data-id="${target.id || ''}" data-f="${k}" value="${info[k] || ''}">` : info[k]}</td></tr>` : '')}`)}</tbody></table>
    <p class="muted">Approved ${when(info.approvedAt)}${info.approvedBy ? ` by ${info.approvedBy}` : ''}. The trade licence and ID stay in the client file below.</p>
    <div class="actions left"><button class="btn small" type="button" data-act="ciEditOn" data-k="info:${target.kind}:${target.id || ''}">${ed ? 'Done editing' : 'Edit details'}</button></div>`;
}

function review(f, target) {
  const ed = editing === f.id;
  const miss = formMissing(f, f.files || {});
  return html`<li class="cf-form"><div>
    <b>${f.legalName || 'Client'}</b> ${chip('Pending review', 'warn')} <span class="muted">sent ${when(f.at)}${f.edits ? `, corrected ${f.edits}×` : ''} · ${LANGS.find(([k]) => k === f.lang)?.[1] || 'English'}</span>
    ${miss.length ? html`<p class="callout warn small"><b>!</b> <span>Missing: ${miss.map(k => L[k] || k).join(', ')}</span></p>` : ''}
    <table class="table compact"><tbody>${GROUPS.map(([g, fs]) => html`<tr><th colspan="2">${L[g]}</th></tr>${fs.map(([k]) => html`<tr><td class="muted">${L[k]}</td><td>${ed
      ? html`<input data-chg="ciEdit" data-id="${f.id}" data-f="${k}" value="${f[k] || ''}">` : f[k] || ''}</td></tr>`)}`)}
      <tr><th colspan="2">${L.uploads}</th></tr>${UPLOADS.map(u => html`<tr><td class="muted">${L[u]}</td><td>${f.files?.[u]
        ? html`<button class="btn small" type="button" data-act="ciFile" data-id="${f.id}" data-u="${u}">Open ${f.files[u].name}</button> <span class="muted">${Math.round((f.files[u].size || 0) / 1024)} KB</span>` : html`<span class="muted">not sent</span>`}</td></tr>`)}</tbody></table>
    <div class="actions left">
      <button class="btn small primary" type="button" data-act="ciApprove" data-id="${f.id}">Approve into the ${target.kind === 'contract' ? 'agreement' : 'project\'s client details'}</button>
      <button class="btn small" type="button" data-act="ciEditOn" data-k="${f.id}">${ed ? 'Done editing' : 'Edit'}</button>
      <button class="btn small ghost" type="button" data-act="ciReject" data-id="${f.id}">Reject</button></div></div></li>`;
}

/** target: { kind: 'contract', id, rec } or { kind: 'project' }. The Admin only. */
export function block(target, c) {
  if (!store.isAdmin) return '';
  const links = linksOf(c.company, target, c.project);
  const ids = new Set(links.map(l => l.id));
  const forms = (c.company.clientforms || []).filter(f => ids.has(f.id));
  const pending = forms.filter(f => f.status === 'pending');
  const info = target.kind === 'contract' ? target.rec?.clientInfo : c.project?.client?.info;
  const files = forms.filter(f => f.status === 'approved' && Object.keys(f.files || {}).length);
  return html`<div class="client-info">
    <h3>Client information form ${pending.length ? chip(`${pending.length} to review`, 'high') : ''}</h3>
    <p class="muted">Send the client a secure link: they fill in the company, signatory, contact and billing details and upload the trade licence and the signatory's ID on their phone (English, Amharic or French). Nothing else of Central Hub is visible to them.</p>
    ${notice ? html`<p class="callout small"><span>${notice}</span></p>` : ''}
    ${pending.length ? html`<ul class="list">${pending.map(f => review(f, target))}</ul>` : ''}
    ${info ? infoTable(info, target) : ''}
    <div class="grid3">
      <label>Language <select data-chg="ciDraft" data-f="lang">${options(LANGS, draft.lang)}</select></label>
      <label>Works for, days <input type="number" min="1" max="${MAX_DAYS}" data-chg="ciDraft" data-f="days" value="${draft.days}"></label>
    </div>
    <div class="actions left"><button class="btn primary" type="button" data-act="ciMake" data-kind="${target.kind}" data-id="${target.id || ''}">Make a client form link</button></div>
    ${links.length ? html`<ul class="list">${links.slice(0, 10).map(l => {
      const st = linkState(l), [label, tone] = STATE[st] || STATE.expired;
      return html`<li class="cf-link"><div><b>${l.clientName || 'Client'}</b> ${chip(label, tone)} <span class="muted">made ${when(l.at)} · until ${when(l.untilMs)}</span>
        ${st ? '' : html`<br><code class="cf-url">${urlOf(l)}</code>`}</div>
        ${st ? '' : html`<div class="actions left"><button class="btn small" type="button" data-act="ciCopy" data-id="${l.id}">Copy</button>
          <button class="btn small" type="button" data-act="ciShare" data-id="${l.id}" title="WhatsApp, Telegram, email or another app">Share</button>
          <button class="btn small ghost" type="button" data-act="ciRevoke" data-id="${l.id}">Revoke</button></div>`}</li>`;
    })}</ul>` : ''}
    ${files.length ? html`<h4>Client file</h4><ul class="plain">${files.map(f => html`<li>${f.legalName}: ${UPLOADS.filter(u => f.files[u]).map(u => html`<button class="btn small" type="button" data-act="ciFile" data-id="${f.id}" data-u="${u}">${L[u]}</button> `)}</li>`)}</ul>` : ''}
  </div>`;
}

const findLink = (c, id) => (c.company.clientlinks || []).find(l => l.id === id);
const findForm = (c, id) => (c.company.clientforms || []).find(f => f.id === id);
const message = (l, c) => `Dear ${l.clientName || 'Sir or Madam'},\n\nPlease fill in your company's details for our agreement with this secure link (English, Amharic or French). It takes about 5 minutes; please have your trade licence and the signatory's ID ready.\n\n${urlOf(l)}\n\nThe link works until ${new Date(l.untilMs).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}.\n\nKind regards,\n${store.signature || c.global.company?.name || 'Amistad Prefab'}`;
const toBlobUrl = async src => URL.createObjectURL(await (await fetch(src)).blob());

export const actions = {
  ciMake(el, c) {
    if (!store.isAdmin) return;
    const contract = el.dataset.kind === 'contract' ? c.company.contracts.find(x => x.id === el.dataset.id) : null;
    const pid = contract ? contract.projectId || '' : c.project.id;
    const project = store.projects.find(p => p.id === pid);
    const co = c.global.company || {};
    const link = makeLink({
      projectId: pid, projectName: project?.name || '', contractId: contract?.id || '',
      clientName: contract?.party || project?.client?.name || '', lang: draft.lang, days: draft.days,
      letterhead: { name: co.name, address: co.address, phone: co.phone, email: co.email },
    });
    store.updateCompany(x => { x.clientlinks = [...(x.clientlinks || []), link]; });
    notice = 'Link made. Copy or share it with the client.';
  },
  async ciCopy(el, c) {
    const l = findLink(c, el.dataset.id);
    if (!l) return;
    try { await navigator.clipboard.writeText(urlOf(l)); notice = 'Link copied.'; } catch { notice = 'Copy did not work: select the link and copy it.'; }
    store.notify();
  },
  async ciShare(el, c) {
    const l = findLink(c, el.dataset.id);
    if (!l) return;
    const text = message(l, c);
    if (navigator.share) { try { await navigator.share({ title: 'Client information', text }); return; } catch { /* closed */ } }
    try { await navigator.clipboard.writeText(text); notice = 'Message with the link copied: paste it into WhatsApp, Telegram or an email.'; } catch { notice = 'Copy the link above and send it.'; }
    store.notify();
  },
  ciRevoke(el, c) {
    const l = findLink(c, el.dataset.id);
    if (!l || !confirm('Revoke this link? The client can no longer open or send the form.')) return;
    store.updateCompany(co => { co.clientlinks = (co.clientlinks || []).map(x => (x.id === l.id ? revokeLink(x) : x)); });
    notice = 'Link revoked.';
  },
  ciEditOn(el) { editing = editing === el.dataset.k ? '' : el.dataset.k; },
  async ciFile(el) {
    const path = `clientforms/${el.dataset.id}/${el.dataset.u}`;
    const w = window.open('', '_blank');   // opened at once, so the browser does not block it
    try {
      const src = store.cloud ? await store.cloudFileUrl(path) : localStorage.getItem(`sf:clientfile:${el.dataset.id}_${el.dataset.u}`);
      if (!src) throw new Error('missing');
      const url = src.startsWith('data:') ? await toBlobUrl(src) : src;
      if (w) { w.opener = null; w.location.href = url; } else location.assign(url);
    } catch { w?.close(); notice = 'The file could not be opened.'; store.notify(); }
  },
  ciApprove(el, c) {
    const f = findForm(c, el.dataset.id), l = f && findLink(c, f.id);
    if (!f || !l) return;
    const miss = formMissing(f, f.files || {});
    if (miss.length && !confirm(`Missing: ${miss.map(k => L[k] || k).join(', ')}. Approve anyway?`)) return;
    const info = toAgreement(f, { by: store.user?.email || '' });
    if (!l.contractId && l.projectId !== c.project.id) { notice = `Open the project ${l.projectName || ''} to approve this form.`; return; }
    if (!l.contractId) store.updateProject(p => { p.client = projectClient(p.client || {}, info); });
    store.updateCompany(co => {
      if (l.contractId) { const x = co.contracts.find(k => k.id === l.contractId); if (x) Object.assign(x, contractFill(x, info)); }
      co.clientforms = (co.clientforms || []).map(x => (x.id === f.id ? { ...x, status: 'approved', approvedAt: info.approvedAt, approvedBy: info.approvedBy } : x));
      co.clientlinks = (co.clientlinks || []).map(x => (x.id === l.id ? { ...x, status: 'used' } : x));
    });
    editing = ''; notice = `Approved: ${info.legalName} is now in the ${l.contractId ? 'agreement' : 'project\'s client details'}.`;
  },
  ciReject(el, c) {
    const f = findForm(c, el.dataset.id);
    if (!f) return;
    const why = prompt('Why is it rejected? (kept on the record; the client needs a new link to send again)', '');
    if (why === null) return;
    store.updateCompany(co => { co.clientforms = (co.clientforms || []).map(x => (x.id === f.id ? { ...x, status: 'rejected', rejectedAt: new Date().toISOString(), rejectedBy: store.user?.email || '', why: String(why).slice(0, 300) } : x)); });
    notice = 'Form rejected.';
  },
};

export const changes = {
  ciDraft(el) { draft[el.dataset.f] = el.dataset.f === 'days' ? Math.min(MAX_DAYS, Math.max(1, +el.value || LINK_DAYS)) : el.value; store.notify(); },
  ciEdit(el) {
    const k = el.dataset.f, v = cleanForm({ [k]: el.value })[k];
    store.updateCompany(co => { const f = (co.clientforms || []).find(x => x.id === el.dataset.id); if (f && f.status === 'pending') f[k] = v; });
  },
  ciInfo(el) {
    const k = el.dataset.f, v = cleanForm({ [k]: el.value })[k];
    if (el.dataset.kind === 'contract') store.updateCompany(co => { const x = co.contracts.find(y => y.id === el.dataset.id); if (x?.clientInfo) x.clientInfo = { ...x.clientInfo, [k]: v }; });
    else store.updateProject(p => { if (p.client?.info) p.client = { ...p.client, info: { ...p.client.info, [k]: v } }; });
  },
};
