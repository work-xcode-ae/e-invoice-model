// Customer journey (REG-06..REG-12, BR-06, BR-20, section 2.4):
// Awaiting payment → Awaiting documents → Under review → Awaiting linking → Active (or Trial) → Suspended → Disconnected or Cancelled.
// Screens, notifications and tasks follow the stage.
import { LIVE } from './http';
import * as live from './live';
import { getUserById, updateUser, fail, delay, getUsers, read, write } from './api';
import { getPackage } from '../data/packages';
import { getPlatform } from './platform';
import { addAudit } from './audit';
import { addLog } from './logs';
import { createTask, completeTasksFor } from './tasks';
import { sendTemplate } from './messaging';
import { newLedger, withLegacy } from './usage';
import { sendPendingEInvoices } from './modelDocs';
import { dayOf } from '../utils/day';

export const STAGES = ['Awaiting payment', 'Awaiting documents', 'Under review', 'Awaiting linking', 'Active', 'Trial', 'Suspended', 'Disconnected', 'Cancelled'];
export const STAGE_BADGE = { 'Awaiting payment': 'gray', 'Awaiting documents': 'orange', 'Under review': 'blue', 'Awaiting linking': 'purple', Active: 'green', Trial: 'blue', Suspended: 'red', Disconnected: 'gray', Cancelled: 'gray' };

const iso = (d = new Date()) => new Date(d).toISOString();
const who = () => { try { const s = JSON.parse(localStorage.getItem('mei_session')); return s?.member?.name || s?.user?.fullName || 'System'; } catch { return 'System'; } };

/** Stage of a customer account (old demo accounts without one are treated as active). */
export const stageOf = (u) => u?.stage || (u?.subscription ? 'Active' : 'Awaiting payment');
/** Trial customers use the service like active ones; a trial never skips the linking step (2.4). */
export const isActive = (u) => ['Active', 'Trial'].includes(stageOf(u));

/** What the customer should do next, for the dashboard (REG-09). */
export function nextStep(u) {
  switch (stageOf(u)) {
    case 'Awaiting payment': return { key: 'Choose a package and pay to submit your application.', action: 'packages' };
    case 'Awaiting documents': return { key: 'Upload your documents so our team can review them.', action: 'journey' };
    case 'Under review': return { key: 'Our team is reviewing your documents. We will contact you if anything is missing.', action: 'journey' };
    case 'Awaiting linking': return { key: 'Authorise Model in EmaraTax. Your Peppol ID appears here as soon as EmaraTax confirms the link.', action: 'journey' };
    case 'Trial': return { key: 'Your trial is active until {date}. Open the billing portal to issue invoices.', vars: { date: u.subscription?.trialUntil }, dateVar: 'date', action: 'portal' };
    case 'Active': return { key: 'Your account is active. Open the billing portal to issue invoices.', action: 'portal' };
    case 'Suspended': return { key: 'Your account is suspended for non-payment. Pay the open invoice to resume at once.', action: 'plan' };
    case 'Disconnected': return { key: 'Your account is disconnected. Your archive is available until {date}.', vars: { date: u.archiveUntil }, dateVar: 'date', action: null };
    case 'Cancelled': return { key: 'Your subscription has ended. Choose a package to start again.', action: 'packages' };
    default: return null;
  }
}

export function setStage(userId, stage, note = '') {
  const u = getUserById(userId);
  if (!u) throw fail('User not found.');
  const from = stageOf(u);
  if (from === stage) return u;
  const updated = updateUser(userId, (x) => ({ stage, stageHistory: [...(x.stageHistory || []), { from, to: stage, at: iso(), by: who(), note }] }));
  addAudit({ area: 'Customers', action: 'Stage changed', entity: u.company?.name || u.email, before: from, after: stage });
  addLog({ type: 'activity', userId, company: u.company?.name, action: 'Stage changed', details: '{from} → {to}', vars: { from, to: stage } });
  return updated;
}

const refOf = (u) => ({ kind: 'company', id: u.id, name: u.company?.name || u.fullName });

/** Called once payment succeeds (REG-05/REG-06): the application is submitted and Customer Service gets a task. */
export function onPaid(userId) {
  const u = getUserById(userId);
  if (!u) return;
  if (['Awaiting payment', undefined].includes(u.stage) || !u.stage) {
    setStage(userId, 'Awaiting documents', 'Payment received');
    createTask({ type: 'docs-review', ref: refOf(u), note: 'New customer paid. First contact within the deadline.' });
    sendTemplate('welcome', { userId }, { name: u.fullName.split(' ')[0] }, { level: 'success', link: 'journey' });
  } else if (u.stage === 'Cancelled') {
    // A former customer subscribes again: documents already accepted are not asked for twice.
    const ok = requiredDocs(u).filter((d) => d.required).every((d) => (u.documents || []).some((x) => x.id === d.id && x.status === 'Accepted'));
    setStage(userId, ok ? 'Awaiting linking' : 'Awaiting documents', 'Payment received');
    createTask({ type: ok ? 'linking' : 'docs-review', ref: refOf(u), note: 'Returning customer paid.' });
  }
}

// ---------- Documents (REG-06) ----------
export const requiredDocs = (u) => (LIVE ? u?.requiredDocs || [] : getPlatform().registration.requiredDocs.map((d) => ({ ...d, required: d.id === 'vat' ? u?.company?.vatRegistered !== false && !!u?.company?.trn : d.required })));

export async function uploadDocument(userId, docId, file, { expiry = '' } = {}) {
  if (LIVE) { await live.uploadDocument(docId, file, expiry); return getUserById(userId); }
  const fileName = file.name;
  await delay(400);
  const def = getPlatform().registration.requiredDocs.find((d) => d.id === docId);
  updateUser(userId, (u) => {
    const docs = (u.documents || []).filter((d) => d.id !== docId);
    return { documents: [...docs, { id: docId, label: def?.label || docId, fileName, uploadedAt: iso(), status: 'Uploaded', by: who(), ...(expiry ? { expiry } : {}) }] };
  });
  const u = getUserById(userId);
  addAudit({ area: 'Customers', action: 'Document uploaded', entity: u.company?.name || u.email, before: null, after: { document: def?.label || docId, fileName } });
  const req = requiredDocs(u).filter((d) => d.required);
  const allIn = req.every((d) => (u.documents || []).some((x) => x.id === d.id && !['Missing', 'Rejected'].includes(x.status)));
  if (allIn && stageOf(u) === 'Awaiting documents') {
    setStage(userId, 'Under review', 'All required documents uploaded');
    completeTasksFor(userId, ['docs-missing']);
    createTask({ type: 'docs-review', ref: refOf(u), note: 'All required documents uploaded.' });
  }
  return getUserById(userId);
}

/** Customer Service: accept one document. */
export function acceptDocument(userId, docId, expiry = '') {
  if (LIVE) return live.reviewDoc(userId, docId, 'Accepted', '', expiry);
  const u0 = getUserById(userId);
  addAudit({ area: 'Customers', action: 'Document accepted', entity: u0?.company?.name || u0?.email, before: null, after: docId });
  updateUser(userId, (u) => ({ documents: (u.documents || []).map((d) => (d.id === docId ? { ...d, status: 'Accepted', ...(expiry ? { expiry } : {}), reviewedAt: iso(), reviewedBy: who() } : d)) }));
}

/** Set the expiry date printed on a document; the customer and the team are warned before it (REG-06). */
export function setDocumentExpiry(userId, docId, expiry) {
  updateUser(userId, (u) => ({ documents: (u.documents || []).map((d) => (d.id === docId ? { ...d, expiry } : d)) }));
}

/** A document is missing or unclear: ask the customer to complete it. */
export const requestDocument = (userId, docId, note) => returnDocument(userId, docId, note, 'Missing');
/** A document is not acceptable: reject it with a reason. The customer uploads a new copy. */
export const rejectDocument = (userId, docId, note) => returnDocument(userId, docId, note, 'Rejected');

function returnDocument(userId, docId, note, status) {
  if (!note?.trim()) throw fail(status === 'Rejected' ? 'Give the customer a reason for the rejection.' : 'Tell the customer what is missing.');
  if (LIVE) return live.reviewDoc(userId, docId, status, note);
  const def = getPlatform().registration.requiredDocs.find((d) => d.id === docId);
  updateUser(userId, (u) => {
    const docs = (u.documents || []).filter((d) => d.id !== docId);
    const old = (u.documents || []).find((d) => d.id === docId);
    return { documents: [...docs, { ...(old || { id: docId, label: def?.label || docId }), status, note, reviewedAt: iso(), reviewedBy: who() }] };
  });
  const u = getUserById(userId);
  if (['Under review'].includes(stageOf(u))) setStage(userId, 'Awaiting documents', 'Document requested again');
  sendTemplate(status === 'Rejected' ? 'docRejected' : 'missingDocs', { userId }, { doc: def?.label || docId, note }, { level: 'warning', link: 'journey' });
  addAudit({ area: 'Customers', action: status === 'Rejected' ? 'Document rejected' : 'Document requested', entity: u.company?.name || u.email, before: null, after: { document: def?.label || docId, note } });
  createTask({ type: 'docs-missing', ref: refOf(u), note: `${def?.label}: ${note}` });
}

/** Review complete → linking. */
export function completeReview(userId) {
  if (LIVE) return live.completeReview(userId);
  const u = getUserById(userId);
  const req = requiredDocs(u).filter((d) => d.required);
  const missing = req.filter((d) => !(u.documents || []).some((x) => x.id === d.id && x.status === 'Accepted'));
  if (missing.length) throw fail('Accept every required document first: {list}.', { list: missing.map((d) => d.label).join(', ') });
  setStage(userId, 'Awaiting linking', 'Documents complete');
  completeTasksFor(userId, ['docs-review', 'docs-missing']);
  createTask({ type: 'linking', ref: refOf(u) });
  sendTemplate('docAccepted', { userId }, {}, { level: 'success', link: 'journey' });
  return getUserById(userId);
}

// ---------- Linking through EmaraTax and Peppol ID (REG-07) ----------
/** Customer: "I have authorised Model in EmaraTax". The Peppol ID is then retrieved automatically. */
export async function confirmAuthorisation(userId) {
  if (LIVE) { const r = await live.checkLink(); return { ok: r.linked, checked: r.checked, peppolId: getUserById(userId)?.linking?.peppolId }; }
  updateUser(userId, (u) => ({ linking: { ...(u.linking || {}), status: 'Authorisation sent', authorisedAt: iso() } }));
  return retrievePeppolId(userId);
}

// Every linking attempt is kept, so the reports can show the success and failure rates (RPT-05).
const LINK_LOG = 'mei_link_log';
export const getLinkLog = () => read(LINK_LOG, []);
const logLink = (u, ok, error = '') => write(LINK_LOG, [{ at: iso(), userId: u.id, company: u.company?.name || u.fullName, ok, error }, ...getLinkLog()].slice(0, 2000));

/** Ask the access point for the customer's Peppol ID (simulated) and check it is registered. */
export async function retrievePeppolId(userId, { forceFail = false } = {}) {
  updateUser(userId, (u) => ({ linking: { ...(u.linking || {}), status: 'Retrieving', attempts: (u.linking?.attempts || 0) + 1 } }));
  await delay(1200);
  const u = getUserById(userId);
  const tin = u.company?.tin || (u.company?.trn ? u.company.trn.slice(0, 10) : '');
  const ok = !forceFail && /^\d{10}$/.test(tin) && Math.random() > 0.15;
  if (ok) {
    const peppolId = `0235:${tin}`;
    updateUser(userId, (x) => ({ linking: { ...(x.linking || {}), status: 'Linked', peppolId, tin, verifiedAt: iso(), smpRegistered: true, lastError: null } }));
    addLog({ type: 'activity', userId, company: u.company?.name, action: 'Peppol ID retrieved', details: '{id}', vars: { id: peppolId } });
    completeTasksFor(userId, ['peppol-failed']);
    logLink(u, true);
    sendTemplate('linkSuccess', { userId }, { id: peppolId, dedupe: `link-${peppolId}-${iso().slice(0, 10)}` }, { level: 'success', link: 'journey' });
    return { ok: true, peppolId };
  }
  const error = !/^\d{10}$/.test(tin) ? 'The TIN on file is not 10 digits.' : 'Authorisation not found in EmaraTax yet (simulated).';
  updateUser(userId, (x) => ({ linking: { ...(x.linking || {}), status: 'Failed', lastError: error } }));
  createTask({ type: 'peppol-failed', ref: refOf(u), note: error });
  logLink(u, false, error);
  sendTemplate('linkFailed', { userId }, { dedupe: `linkfail-${iso().slice(0, 10)}` }, { level: 'warning', link: 'journey' });
  addLog({ type: 'error', userId, company: u.company?.name, action: 'Peppol ID retrieval failed', details: error });
  return { ok: false, error };
}

/** Customer Service: activate. The subscription year starts today, not on the payment date (BR-06). */
export function activate(userId, { trialUntil = null } = {}) {
  if (LIVE) return live.activate(userId, !!trialUntil);
  const u = getUserById(userId);
  if (u.linking?.status !== 'Linked') throw fail('Retrieve and verify the Peppol ID before activation.');
  if (!u.subscription) throw fail('There is no paid subscription.');
  const pkg = getPackage(u.subscription.packageId);
  const now = new Date();
  const ledger = newLedger(u.subscription.customQuota !== undefined ? { ...pkg, transactions: u.subscription.customQuota } : pkg, now);
  const annual = Number(u.subscription.months) === 12;
  const monthly = Number(u.subscription.priceMonthly ?? pkg.price);
  const sub = withLegacy({
    ...u.subscription,
    status: 'Active', activatedAt: iso(now), startDate: iso(now),
    endDate: annual ? ledger.yearEnd : ledger.periodEnd,
    ledger, trialUntil,
    // First month prorated: the unused part of the first month's fee is credited on the first renewal invoice.
    prorationCredit: annual || ledger.firstPeriodShare >= 1 ? 0 : +(monthly * (1 - ledger.firstPeriodShare)).toFixed(2),
  });
  updateUser(userId, { subscription: sub });
  setStage(userId, trialUntil ? 'Trial' : 'Active', 'Activated');
  completeTasksFor(userId, ['linking', 'peppol-failed', 'docs-review']);
  sendPendingEInvoices(userId);
  sendTemplate('activation', { userId }, { date: now.toLocaleDateString('en-GB') }, { level: 'success', link: 'portal' });
  return getUserById(userId);
}

export function suspend(userId, note = 'Not paid after the grace period') {
  if (LIVE) return live.setCompanyActive(userId, false);
  updateUser(userId, (u) => ({ subscription: { ...u.subscription, status: 'Suspended' } }));
  setStage(userId, 'Suspended', note);
  sendTemplate('suspension', { userId }, {}, { level: 'danger', link: 'plan' });
}
/** The trial period is over: the customer continues as a normal active subscriber. */
export function endTrials() {
  const today = iso().slice(0, 10);
  getUsers().forEach((u) => { if (stageOf(u) === 'Trial' && u.subscription?.trialUntil && u.subscription.trialUntil < today) setStage(u.id, 'Active', 'Trial ended'); });
}

/** A disconnected customer authorised Model again in EmaraTax (REG-10): back to active while the subscription runs. */
export async function relink(userId) {
  if (LIVE) { const r = await live.checkLink(); return { ok: r.linked, checked: r.checked }; }
  const u = getUserById(userId);
  if (stageOf(u) !== 'Disconnected') throw fail('Only a disconnected account can be linked again.');
  if (!u.subscription?.endDate || new Date(u.subscription.endDate) < new Date()) {
    setStage(userId, 'Cancelled', 'Subscription ended while disconnected');
    throw fail('Your subscription period has ended. Choose a package to start again.');
  }
  const res = await retrievePeppolId(userId);
  if (res.ok) {
    updateUser(userId, (x) => ({ archiveUntil: null, subscription: { ...x.subscription, status: 'Active' }, linking: { ...x.linking, movedTo: null, unlinkedAt: null } }));
    setStage(userId, 'Active', 'Linked again');
  }
  return res;
}

export function resume(userId, note = 'Payment received') {
  if (LIVE) return live.setCompanyActive(userId, true);
  updateUser(userId, (u) => ({ subscription: { ...u.subscription, status: 'Active', graceUntil: null } }));
  setStage(userId, 'Active', note);
}

// ---------- Re-verify, unlink, move provider (REG-10, BR-20) ----------
export async function requestService(userId, { kind, newProvider = '', note = '' }) {
  if (LIVE) return live.requestService({ kind, newProvider, note });
  await delay(300);
  const req = { id: `SR-${Date.now().toString(36).toUpperCase()}`, kind, newProvider, note, status: 'Requested', requestedAt: iso(), by: who(), steps: [{ at: iso(), action: 'Requested', by: who() }] };
  updateUser(userId, (u) => ({ serviceRequests: [req, ...(u.serviceRequests || [])] }));
  const u = getUserById(userId);
  createTask({ type: 'disconnect', ref: { ...refOf(u), id: `${userId}:${req.id}`, userId }, note: `${kind}${newProvider ? ` → ${newProvider}` : ''}` });
  return req;
}

const stepReq = (userId, reqId, patch, action) => updateUser(userId, (u) => ({
  serviceRequests: (u.serviceRequests || []).map((r) => (r.id === reqId ? { ...r, ...patch, steps: [...r.steps, { at: iso(), action, by: who() }] } : r)),
}));

/** Customer Service prepares the request; unlinking and moving need the manager's approval (section 4.1). */
export function submitForApproval(userId, reqId) { if (LIVE) return live.submitRequest(userId, reqId); stepReq(userId, reqId, { status: 'Awaiting approval' }, 'Sent for manager approval'); }

/** Executes at once, never held back for unpaid amounts. Every step is logged. */
export async function executeService(userId, reqId) {
  if (LIVE) return live.executeRequest(userId, reqId);
  const u = getUserById(userId);
  const req = (u.serviceRequests || []).find((r) => r.id === reqId);
  if (!req) throw fail('Request not found.');
  if (req.kind === 'Re-verify') {
    stepReq(userId, reqId, { status: 'In progress' }, 'Re-verification started');
    const res = await retrievePeppolId(userId);
    stepReq(userId, reqId, { status: res.ok ? 'Done' : 'Failed', doneAt: iso() }, res.ok ? 'Peppol ID verified' : 'Verification failed');
  } else {
    stepReq(userId, reqId, { status: 'In progress' }, 'Deregistration from SMP requested');
    await delay(800);
    const archiveDays = getPlatform().durations.archiveDays;
    const until = new Date(Date.now() + archiveDays * 86400000);
    updateUser(userId, (x) => ({
      linking: { ...(x.linking || {}), status: 'Unlinked', smpRegistered: false, unlinkedAt: iso(), movedTo: req.newProvider || null },
      subscription: x.subscription ? { ...x.subscription, autoRenew: false, status: 'Ended' } : x.subscription,
      archiveUntil: iso(until),
    }));
    stepReq(userId, reqId, { status: 'Done', doneAt: iso() }, req.kind === 'Move provider' ? 'Moved to {provider}. Removed from SMP.' : 'Unlinked. Removed from SMP.');
    setStage(userId, 'Disconnected', req.kind);
  }
  completeTasksFor(`${userId}:${reqId}`);
  addAudit({ area: 'Customers', action: `${req.kind} executed`, entity: u.company?.name || u.email, before: { stage: stageOf(u) }, after: { stage: stageOf(getUserById(userId)) } });
  return getUserById(userId);
}

// ---------- Consulting services (BIL-12) ----------
export function consultingBalance(u) {
  const pkg = getPackage(u?.subscription?.packageId);
  const yearStart = u?.subscription?.ledger?.yearStart || u?.subscription?.startDate || '';
  const used = (u?.consulting || []).filter((r) => r.requestedAt >= yearStart && r.status !== 'Cancelled').reduce((s, r) => s + (r.coveredHours || 0), 0);
  const total = pkg?.consultingHours || 0;
  return { total, used, left: Math.max(0, total - used), discount: pkg?.consultingDiscount || 0 };
}

export async function requestConsulting(userId, serviceId, note = '') {
  await delay(300);
  const u = getUserById(userId);
  const svc = getPlatform().consulting.find((s) => s.id === serviceId);
  if (!svc) throw fail('Choose a service.');
  const bal = consultingBalance(u);
  const covered = Math.min(bal.left, svc.hours);
  const paidShare = (svc.hours - covered) / svc.hours;
  const final = +(svc.price * paidShare * (1 - bal.discount / 100)).toFixed(2);
  const req = { id: `CR-${Date.now().toString(36).toUpperCase()}`, serviceId, name: svc.name, hours: svc.hours, price: svc.price, coveredHours: covered, discountPct: bal.discount, final, note, status: 'Requested', requestedAt: iso(), by: who() };
  updateUser(userId, (x) => ({ consulting: [req, ...(x.consulting || [])] }));
  createTask({ type: 'consulting-request', ref: { ...refOf(u), id: `${userId}:${req.id}` }, note: `${svc.name} · ${svc.hours} h` });
  return req;
}

export function setConsultingStatus(userId, reqId, status) {
  updateUser(userId, (u) => ({ consulting: (u.consulting || []).map((r) => (r.id === reqId ? { ...r, status, [`${status.toLowerCase()}At`]: iso() } : r)) }));
  if (status === 'Completed') completeTasksFor(`${userId}:${reqId}`);
}

// ---------- Terms acceptance by version (REG-04) ----------
const latest = (key) => {
  const p = getPlatform().policies[key];
  const today = dayOf();
  const live = p.versions.filter((v) => v.effectiveDate <= today);
  return live[live.length - 1] || p.versions[0];
};

/** Policies the signed-in person still has to accept (a new version asks again at sign-in). */
export function pendingPolicies(u, actorId) {
  if (LIVE) return (u?.pending || []).map((p) => ({ key: p.key, version: p.version, title: p.title, titleAr: p.titleAr }));
  if (!u) return [];
  return ['terms', 'disclaimer'].filter((k) => !(u.acceptances || []).some((a) => a.doc === k && a.version === latest(k).version && a.actorId === actorId))
    .map((k) => ({ key: k, version: latest(k).version, title: getPlatform().policies[k].title, titleAr: getPlatform().policies[k].titleAr }));
}

export function acceptPolicies(userId, actor, keys) {
  if (LIVE) return live.acceptPolicies();
  const at = iso();
  updateUser(userId, (u) => ({ acceptances: [...(u.acceptances || []), ...keys.map((k) => ({ doc: k, version: latest(k).version, at, actorId: actor.id, actorName: actor.name }))] }));
  addAudit({ area: 'Customers', action: 'Terms accepted', entity: actor.name, before: null, after: keys.map((k) => `${k} v${latest(k).version}`) });
}

// ---------- Licence and document expiry (REG-06, NTF-02) ----------
const noticeMs = () => (Number(getPlatform().durations.expiryNoticeDays) || 30) * 86400000;
/** Documents that expire within the notice period, or have expired. */
export function expiringDocuments() {
  const soon = Date.now() + noticeMs();
  return getUsers().filter((u) => u.role !== 'SuperAdmin' && !['Disconnected', 'Cancelled'].includes(stageOf(u))).flatMap((u) => {
    const list = (u.documents || []).filter((d) => d.expiry && d.id !== 'licence').map((d) => ({ id: d.id, label: d.label, date: d.expiry }));
    if (u.company?.licenceExpiry) list.push({ id: 'licence', label: 'Trade licence', date: u.company.licenceExpiry });
    return list.filter((d) => new Date(d.date).getTime() < soon).map((d) => ({ ...d, userId: u.id, company: u.company?.name || u.fullName }));
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export function checkLicenceExpiry() {
  const soon = Date.now() + noticeMs();
  expiringDocuments().filter((d) => d.id !== 'licence').forEach((d) => {
    sendTemplate('docExpiry', { userId: d.userId }, { doc: d.label, date: d.date, dedupe: `doc-${d.id}-${d.date}` }, { level: 'warning', link: 'journey' });
    createTask({ type: 'licence-expiry', ref: { kind: 'company', id: `${d.userId}:doc-${d.id}`, name: d.company }, note: `${d.label} · ${d.date}`, once: d.date });
  });
  getUsers().forEach((u) => {
    const exp = u.company?.licenceExpiry;
    if (!exp || u.role === 'SuperAdmin' || ['Disconnected', 'Cancelled'].includes(stageOf(u))) return;
    const t = new Date(exp).getTime();
    if (t < soon) {
      sendTemplate('licenceExpiry', { userId: u.id }, { date: exp, dedupe: `lic-${exp}` }, { level: 'warning', link: 'company' });
      createTask({ type: 'licence-expiry', ref: { kind: 'company', id: `${u.id}:lic`, name: u.company?.name }, once: exp });
    }
  });
}
