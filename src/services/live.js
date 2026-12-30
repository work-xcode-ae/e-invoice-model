// The platform's data when the site works with the API. Screens read it the same way as the sample data: a read gives what
// is already here and asks the API for the rest; DB_EVENT redraws the screens when the answer arrives.
import { LIVE, http, getAuth, setAuth, setMe, form, download, fail, DB_EVENT, SIGNED_OUT } from './http';
import { dayOf } from '../utils/day';

export { LIVE };

// ---------- store ----------
const cache = new Map(); // path → { data, at, busy, again, error, used }
let round = 0; // changes with the signed-in person, so late answers for somebody else are dropped
let queued = false;
export const emit = () => {
  if (queued) return;
  queued = true;
  setTimeout(() => { queued = false; window.dispatchEvent(new CustomEvent(DB_EVENT, { detail: { key: 'api' } })); }, 0);
};

const PAGE = 500;
async function fetchPath(path) {
  const first = await http('GET', path);
  if (!first || !Array.isArray(first.items) || !/[?&]pageSize=/.test(path)) return first;
  const items = [...first.items];
  for (let p = 2; items.length < first.total && p <= 20; p += 1) { // eslint-disable-next-line no-await-in-loop
    const next = await http('GET', `${path}&page=${p}`);
    if (!next.items.length) break;
    items.push(...next.items);
  }
  return { ...first, items };
}

function load(path) {
  const e = cache.get(path);
  if (e.busy) { e.again = true; return e.busy; }
  const mine = round;
  e.busy = (async () => {
    do {
      e.again = false;
      try { const d = await fetchPath(path); if (mine !== round) return; e.data = d; e.error = null; } catch (err) { if (mine !== round) return; e.error = err; }
      e.at = Date.now();
    } while (e.again);
  })().finally(() => { e.busy = null; if (mine === round) emit(); });
  return e.busy;
}

const TTL = 60000;
/** What we have for this address. Starts (or repeats) the request when needed. */
export function res(path, ttl = TTL) {
  let e = cache.get(path);
  if (!e) { e = { data: undefined, at: 0, busy: null, again: false, error: null, used: 0 }; cache.set(path, e); }
  e.used = Date.now();
  const wait = e.error ? Math.min(ttl, 15000) : ttl;
  if (!e.busy && Date.now() - e.at > wait) load(path);
  return e.data;
}
/** Only when somebody asked for it before. */
const peek = (path) => (cache.has(path) ? res(path) : undefined);
export const want = (path) => { res(path); };
/** Is the answer here? Starts the request when it is not. */
export const ok = (path) => res(path) !== undefined;
export const ready = async (path) => { res(path); const e = cache.get(path); if (e.busy) await e.busy; if (e.error && e.data === undefined) throw e.error; return e.data; };
export const waiting = (path) => { const e = cache.get(path); return !!e && e.data === undefined && !e.error; };
export const failed = (path) => cache.get(path)?.error || null;
/** Is something that this screen reads for the first time still on its way? */
export const loadingAny = () => [...cache.values()].some((e) => e.busy && e.data === undefined && Date.now() - e.used < 5000);

/** Reads again what is on the screen now; the rest when it is opened. */
async function renew(...prefixes) {
  const now = Date.now(); const list = [];
  cache.forEach((e, path) => {
    if (prefixes.length && !prefixes.some((p) => path.startsWith(p))) return;
    if (now - e.used < 120000) list.push(load(path)); else e.at = 0;
  });
  await Promise.all(list);
}
/** Sends a change and reads the affected data again before the screen continues. */
export async function act(method, path, body, ...prefixes) {
  const r = await http(method, path, body);
  await renew(...prefixes);
  return r;
}
export const reloadAll = () => renew();

if (LIVE && typeof window !== 'undefined') {
  setInterval(() => { if (document.visibilityState === 'visible') cache.forEach((e, path) => { if (Date.now() - e.used < 90000 && Date.now() - e.at > TTL && !e.busy) load(path); }); }, 30000);
  window.addEventListener(SIGNED_OUT, () => forget());
}
export function forget() { round += 1; cache.clear(); memos.clear(); emit(); }

const memos = new Map();
/** Same inputs → same object, so React does not redraw for nothing. */
function memo(key, deps, fn) {
  const m = memos.get(key);
  if (m && m.deps.length === deps.length && m.deps.every((d, i) => d === deps[i])) return m.value;
  const value = fn(...deps);
  memos.set(key, { deps, value });
  return value;
}

// ---------- who is signed in ----------
const me = () => getAuth()?.me || null;
export const isStaff = () => me()?.role === 'Staff';
const signedIn = () => !!me() && !me().mustChangePassword;
const customerCan = (p) => signedIn() && !isStaff() && (me().permissions || []).includes(p);
const ALLOWS = { view: () => true, act: (l) => l === 'full', approve: (l) => l === 'approve', execute: (l) => l === 'execute', request: (l) => l === 'request' || l === 'full', tech: (l) => l === 'full' || l === 'tech' };
export const staffLevels = (perm) => me()?.staffPermissions?.[perm] || [];
export const staffCan = (perms, need = 'view') => signedIn() && isStaff() && perms.split('|').some((p) => staffLevels(p).some(ALLOWS[need]));

// ---------- words ----------
const back = (m) => Object.fromEntries(Object.entries(m).map(([a, b]) => [b, a]));
const STAGE = { AwaitingPayment: 'Awaiting payment', AwaitingDocuments: 'Awaiting documents', UnderReview: 'Under review', AwaitingLinking: 'Awaiting linking', Active: 'Active', Trial: 'Trial', Suspended: 'Suspended', Disconnected: 'Disconnected', Cancelled: 'Cancelled' };
const SUB = { PendingActivation: 'Pending activation', PastDue: 'Past due', Refunded: 'Refunded (Locked)' };
const DOC = { UnderReview: 'Uploaded' };
const EINV = { NotRequired: 'Not required', AwaitingLinking: 'Awaiting linking' };
const REQ_KIND = { Reverify: 'Re-verify', Unlink: 'Unlink', MoveProvider: 'Move provider', DeletePersonalData: 'Delete personal data' };
const REQ_STATUS = { AwaitingApproval: 'Awaiting approval' };
const TK_STATUS = { Open: 'Open', InProgress: 'In progress', WaitingForCustomer: 'Waiting for customer', Resolved: 'Resolved' };
const TK_CAT = { Technical: 'Technical', Billing: 'Billing', IntegrationApi: 'Integration / API', Account: 'Account', SalesEnquiry: 'Sales enquiry' };
const PAY_TYPE = { OpenInvoice: 'Renewal', CardSetup: 'Card' };
const word = (m, k) => m[k] || k;
const day = (d) => String(d || '').slice(0, 10);
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const items = (x) => (Array.isArray(x) ? x : x?.items || []);

// ---------- money documents ----------
const toDoc = (d) => {
  const cn = d.type === 'CreditNote';
  return {
    id: d.number, uid: d.id, type: cn ? 'Credit note' : 'Invoice', kind: d.kind, customerId: d.companyId, customer: { name: d.customer, legalName: d.customer }, company: d.customer, date: d.issueDate,
    lines: (d.lines || []).map((l) => ({ ...l, desc: l.en, descAr: l.ar })), subtotal: d.subtotal, vat: d.vat, vatRate: d.vatRate, total: d.total, status: cn ? 'Issued' : d.paid ? 'Paid' : 'Unpaid',
    paymentMethod: d.paymentMethod, paymentRef: d.paymentRef || '', paymentDate: d.paymentDate || '', contractRef: d.contractRef || '', refInvoice: d.refNumber || '', reason: d.reason || '', creditedAmount: d.credited, due: d.due,
    einvoice: { status: word(EINV, d.eInvoice), error: d.eInvoiceError },
  };
};
const docsPath = () => (isStaff() ? (staffCan('bank|refunds') ? `admin/billing/invoices?pageSize=${PAGE}` : null) : customerCan('model-invoices') ? `model-invoices?pageSize=${PAGE}` : null);
const modelDocs = () => { const p = docsPath(); return p ? memo('docs', [res(p)], (r) => items(r).map(toDoc)) : []; };
export const docFile = (doc) => `${isStaff() ? 'admin/billing/invoices' : 'model-invoices'}/${doc.uid}/pdf`;
export const downloadArchive = () => download('journey/archive/file', `archive-${day(new Date().toISOString())}.zip`);
export const downloadDoc = (doc) => download(docFile(doc), `${doc.id}.pdf`);

// ---------- subscription ----------
const toLedger = (u) => u && ({
  freeTotal: u.freeTotal, freeUsed: u.freeUsed, monthQuota: u.monthQuota, monthUsed: u.monthUsed, carry: u.carry, carryUsed: u.carryUsed, overage: u.overage,
  periodStart: u.periodStart, periodEnd: u.periodEnd, yearStart: u.yearStart, yearEnd: u.yearEnd, lastSync: u.lastReading, sentTotal: u.sentTotal,
});
function toSub(s, pkgOf) {
  if (!s) return null;
  const pkg = pkgOf(s.packageId); const annual = s.months === 12; const u = s.usage;
  const status = word(SUB, s.status);
  return {
    packageId: s.packageId, packageName: s.packageName, months: s.months, billing: annual ? 'Annual' : 'Monthly',
    priceMonthly: annual ? Number(pkg?.price ?? s.price / 12) : s.price, priceAnnual: annual ? s.price : Number(pkg?.annualPrice ?? s.price * 12), overagePrice: s.overagePrice,
    usersLimit: s.usersLimit, activeUsers: s.activeUsers, entities: s.entities, customQuota: pkg?.custom ? u?.monthQuota ?? pkg.transactions : undefined, status, startDate: s.startDate, endDate: s.endDate, activatedAt: u?.yearStart || null,
    autoRenew: s.autoRenew, cancelAtPeriodEnd: !s.autoRenew && !!u, graceUntil: s.graceUntil || null, trialUntil: s.trialUntil || null, locked: s.locked, unpaidInvoice: null,
    pendingChange: s.pendingPackageId ? { packageId: s.pendingPackageId, packageName: pkgOf(s.pendingPackageId)?.name || s.pendingPackageId, effectiveDate: s.pendingEffectiveDate } : null,
    ledger: toLedger(u) || null, transactionsLimit: u?.allowance || 0, transactionsUsed: (u?.used || 0) + (u?.overage || 0),
  };
}
const toCard = (c) => (c ? { brand: c.brand.charAt(0).toUpperCase() + c.brand.slice(1), last4: c.last4, exp: `${String(c.expMonth).padStart(2, '0')}/${String(c.expYear).slice(-2)}` } : null);
const toDiscount = (d) => (d ? { type: d.type, value: d.value, cycles: d.cycles, used: d.used, note: d.note || '' } : null);
const toPayment = (p) => ({
  id: p.id, date: p.paidAt || p.createdAt, type: word(PAY_TYPE, p.type), packageId: p.packageId, invoiceId: p.taxInvoiceNumber || '', method: p.method, description: p.description, total: p.total, vat: p.vat, vatRate: p.vatRate, status: p.status, error: p.failureMessage || '',
});

// ---------- packages ----------
const toPackage = (p) => ({
  id: p.id, name: p.name, nameAr: p.nameAr || '', tagline: p.tagline || '', taglineAr: p.taglineAr || '', price: p.price, annualPrice: p.annualPrice, transactions: p.transactions, freeDocs: p.freeDocs, overagePrice: p.overagePrice, setupFee: p.setupFee,
  setupFeeType: p.setupFee > 0 ? (p.setupFeeAnnual ? 'annual' : 'one-time') : 'none', users: p.users, entities: p.entities, support: p.support || '', features: p.features || [], featuresAr: p.featuresAr || [], linkMethods: p.linkMethods || [],
  popular: p.popular, custom: p.custom, active: p.isActive, sortOrder: p.sortOrder,
});
export const packageList = () => memo('packages', [(signedIn() && isStaff() && res('admin/packages')) || res('public/packages', 5 * 60000)], (l) => (l || []).map(toPackage).sort((a, b) => a.sortOrder - b.sortOrder));
const pkgOf = (id) => packageList().find((p) => p.id === id) || null;
/** An Enterprise package is not in the public list: its customer knows it from the subscription. */
export function ownPackage(id) {
  const s = !isStaff() && signedIn() ? res('billing/subscription') : null;
  if (!s || s.packageId !== id) return null;
  return memo('ownPackage', [s], () => ({ id, name: s.packageName, tagline: '', price: s.months === 12 ? +(s.price / 12).toFixed(2) : s.price, annualPrice: s.months === 12 ? s.price : s.price * 12, transactions: s.usage?.monthQuota || 0, freeDocs: s.usage?.freeTotal || 0, overagePrice: s.overagePrice, setupFee: 0, setupFeeType: 'none', users: s.usersLimit, entities: s.entities, features: [], featuresAr: [], linkMethods: [], custom: true, active: false }));
}

// ---------- a customer ----------
const toRefund = (r) => {
  const status = r.status;
  const h = [{ status: 'Pending', at: r.requestedAt, note: 'Refund request created.' }];
  if (status === 'Rejected') h.push({ status: 'Rejected', at: r.decidedAt, note: r.decisionNote || '' });
  else if (r.decidedAt) {
    h.push({ status: 'Approved', at: r.decidedAt, note: r.decisionNote || 'Approved by administrator.' });
    if (r.creditNoteNumber) h.push({ status: 'Credit note', at: r.decidedAt, note: 'Credit note {cn} issued.', vars: { cn: r.creditNoteNumber } });
    if (r.refundedAt) h.push({ status: 'Refunded', at: r.refundedAt, note: r.transferRef ? 'Transferred back · {ref}' : 'Sent back to the card.', vars: { ref: r.transferRef } });
  }
  return {
    id: r.number, uid: r.id, userId: r.companyId, company: r.companyName || '', status, amount: r.amount, reason: r.reason, comments: r.comments || '', files: r.files || [], attachments: (r.files || []).map((f) => f.fileName), requestedAt: r.requestedAt,
    eligible: r.eligible, exception: !r.eligible, eligibilityReasons: r.eligibilityReasons || [], invoiceId: r.invoiceNumber || '', creditNoteId: r.creditNoteNumber || '', method: r.method, decisionNote: r.decisionNote || '', decidedAt: r.decidedAt,
    dueBy: r.dueBy, refundedAt: r.refundedAt, stripeRefundId: r.providerRefundId || '', transferRef: r.transferRef || '', paymentId: r.invoiceNumber || '', packageName: '', history: h,
  };
};
const toRequest = (q) => ({
  id: q.number, uid: q.id, kind: word(REQ_KIND, q.kind), newProvider: q.newProvider || '', note: q.note || '', status: word(REQ_STATUS, q.status), requestedAt: q.createdAt, by: q.requestedBy, customerId: q.companyId,
  steps: [{ at: q.createdAt, action: 'Requested', by: q.requestedBy }, ...(q.status === 'AwaitingApproval' ? [{ at: q.createdAt, action: 'Sent for approval', by: '' }] : []), ...(q.doneAt ? [{ at: q.doneAt, action: q.kind === 'Reverify' ? 'Link checked' : q.kind === 'DeletePersonalData' ? 'Personal data deleted' : q.kind === 'MoveProvider' ? 'Moved to {provider}.' : 'Unlinked.', by: '' }] : [])],
});
const toMember = (m) => ({ id: m.id, name: m.fullName, email: m.email, phone: m.phone || '', role: m.role, status: m.status, owner: m.isOwner, isYou: m.isYou, lastLoginAt: m.lastLoginAt });
const toCompany = (c) => (c ? { ...c, licenceIssuer: c.licenseIssuer || '', licenceExpiry: c.licenseExpiry || '', contactEmail: c.email || '', contactPhone: c.phone || '' } : null);
const fromJourney = (j) => {
  if (!j) return {};
  const docs = j.documents.map((d) => ({ id: d.kind, label: d.label, required: d.required, docId: d.documentId, fileName: d.fileName || '', note: d.note || '', expiry: d.expiry || '', uploadedAt: d.uploadedAt, status: d.status ? word(DOC, d.status) : null }));
  const status = j.link === 'Linked' ? 'Linked' : j.link === 'Disconnected' ? 'Unlinked' : j.stage === 'AwaitingLinking' ? 'Waiting for EmaraTax' : 'Not started';
  return {
    stage: word(STAGE, j.stage), archiveUntil: j.archiveUntil || null, requiredDocs: docs.map(({ id, label, required }) => ({ id, label, required })), documents: docs.filter((d) => d.status),
    linking: { status, peppolId: j.peppolId || '', verifiedAt: j.linkedAt, smpRegistered: j.link === 'Linked', lastError: j.linkReason || '', url: j.linkingPageUrl || '' },
    stageHistory: j.history.map((h, i) => ({ from: i ? word(STAGE, h.from) : null, to: word(STAGE, h.to), by: h.by, note: h.note || '', at: h.at })),
  };
};
const toNote = (n) => ({ id: n.id, level: n.level.toLowerCase(), key: n.key, vars: n.vars || {}, link: n.link || null, at: n.at, read: n.read });
const ALERT_ACTION = { pay: 'plan', payments: 'plan' };
const toAlert = (a) => ({ id: a.id, level: a.level.toLowerCase(), key: a.key, vars: a.vars || {}, dateVar: a.vars?.date ? 'date' : undefined, action: ALERT_ACTION[a.action] || a.action || null });

/** The customer's own account, in the shape the customer screens use. */
function self() {
  const m = me();
  if (!m || isStaff()) return null;
  const ok = signedIn();
  const r = (on, path) => (ok && on ? res(path) : undefined);
  return memo('self', [
    m, r(true, 'journey'), r(true, 'company'), r(true, 'billing/subscription'), r(customerCan('users'), 'team'), r(customerCan('billing'), `billing/payments?pageSize=${PAGE}`), r(customerCan('refund'), 'refunds'),
    r(customerCan('linking'), 'journey/requests'), r(true, 'notifications?take=60'), r(true, 'journey/policies'), r(true, 'journey/policies/accepted'), packageList(),
  ], (_m, journey, company, sub, team, payments, refunds, requests, notes, policies, accepted) => {
    const people = (team || []).map(toMember); const owner = people.find((x) => x.owner);
    return {
      id: m.companyId, fullName: owner?.name || (m.isOwner ? m.fullName : company?.contactName || m.companyName), email: owner?.email || (m.isOwner ? m.email : company?.email || ''), phone: m.phone || '', role: 'Owner',
      stage: word(STAGE, m.stage), ...fromJourney(journey), createdAt: journey?.history?.[0]?.at, company: toCompany(company) || { name: m.companyName }, subscription: toSub(sub, pkgOf), card: toCard(sub?.card), specialDiscount: toDiscount(sub?.discount),
      teamUsers: people.filter((x) => !x.owner), teamKnown: !!team, payments: items(payments).filter((p) => p.type !== 'CardSetup').map(toPayment).reverse(), refunds: (refunds || []).map(toRefund), serviceRequests: (requests || []).map(toRequest).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
      notifications: (notes?.items || []).map(toNote), alerts: (notes?.alerts || []).map(toAlert), pending: policies || [], acceptances: (accepted || []).map((a) => ({ doc: a.key, version: a.version, at: a.at, actorId: m.isOwner ? 'owner' : m.id })),
      twoFA: m.twoFactor, invoices: [], loaded: !!journey,
    };
  });
}

const toStat = (c) => ({
  userId: c.companyId, company: c.company, trn: c.trn || '', owner: c.owner, email: c.email, emirate: c.emirate || '', createdAt: c.createdAt, active: c.active, packageId: c.packageId || null, packageName: c.packageName || null, status: word(STAGE, c.status),
  limit: c.limit, used: c.used, usedPct: c.usedPct, users: c.usersActive, usersLimit: c.usersLimit, endDate: c.endDate || null, invoices: c.invoices, success: c.passed, failed: c.failed, inProgress: c.pending, successRate: c.successRate ?? null, lastInvoice: c.lastInvoice || null,
  revenue: c.revenue, mrr: c.mrr, customers: c.customers, items: c.items,
});
const toUser = (c) => ({
  id: c.companyId, fullName: c.owner, email: c.email, role: 'Owner', createdAt: c.createdAt, disabled: !c.active, stage: word(STAGE, c.stage), company: { name: c.company, trn: c.trn || '', tin: c.tin || '', emirate: c.emirate || '' },
  linking: { status: c.link === 'Linked' ? 'Linked' : c.link === 'Disconnected' ? 'Unlinked' : c.stage === 'AwaitingLinking' ? 'Waiting for EmaraTax' : 'Not started' }, docCount: [c.documentsAccepted, c.documentsRequired], stageHistory: [{ from: null, to: word(STAGE, c.stage), at: c.stageSince, by: '' }],
  subscription: c.packageId ? { packageId: c.packageId, packageName: c.packageName, status: word(SUB, c.subscription || ''), months: c.months, billing: c.months === 12 ? 'Annual' : 'Monthly', endDate: c.endDate, usersLimit: c.usersLimit, transactionsLimit: c.limit, transactionsUsed: c.used, ledger: null } : null,
  teamUsers: [], payments: [], refunds: [], serviceRequests: [], invoices: [], stat: c,
});
const COMPANIES = `admin/companies?pageSize=${PAGE}&sort=newest`;
export const companiesPath = COMPANIES;
const detailPaths = (id) => [`admin/companies/${id}`, `admin/customers/${id}/journey`];
/** Opens the whole file of one customer. */
export function openCustomer(id) {
  if (!LIVE || !isStaff()) return;
  const [company, journey] = detailPaths(id);
  if (staffCan('documents|bank|linking')) { want(company); want(journey); }
  if (staffCan('disconnect|linking')) want('admin/customers/requests');
}
export const customerLoading = (id) => LIVE && detailPaths(id).some((p) => waiting(p));
function users() {
  if (!me()) return [];
  if (!isStaff()) { const s = self(); return s ? [s] : []; }
  if (!staffCan('documents|bank|linking')) return [];
  const list = res(COMPANIES);
  const requests = staffCan('disconnect|linking') ? res('admin/customers/requests') : null;
  const refunds = staffCan('refunds') ? res('admin/billing/refunds') : null;
  const base = memo('users', [list, requests, refunds], () => items(list).map((c) => ({ ...toUser(c), serviceRequests: (requests || []).filter((q) => q.companyId === c.companyId).map(toRequest).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)), refunds: (refunds || []).filter((r) => r.companyId === c.companyId).map(toRefund) })));
  const open = items(list).filter((c) => cache.has(detailPaths(c.companyId)[0])).map((c) => c.companyId);
  if (!open.length) return base;
  return memo('usersFull', [base, packageList(), ...open.flatMap((id) => detailPaths(id).map(peek))], () => base.map((u) => {
    if (!open.includes(u.id)) return u;
    const [d, j] = detailPaths(u.id).map((p) => cache.get(p)?.data);
    const people = (d?.users || []).map(toMember);
    return {
      ...u, ...(d ? { company: toCompany(d.company), subscription: toSub(d.subscription, pkgOf), card: toCard(d.subscription?.card), specialDiscount: toDiscount(d.subscription?.discount), payments: d.payments.filter((p) => p.type !== 'CardSetup').map(toPayment).reverse(), teamUsers: people.filter((x) => !x.owner) } : {}),
      ...fromJourney(j), loaded: !!d && !!j,
    };
  }));
}
export const stats = () => (staffCan('documents|bank|linking') ? memo('stats', [res(COMPANIES)], (r) => items(r).map(toStat)) : []);

// ---------- staff data ----------
const toTask = (t) => ({
  id: t.number, uid: t.id, type: t.type, team: t.team, title: t.title, note: t.note || '', ref: { kind: t.refKind, id: t.refId, name: t.refName || '', userId: t.companyId }, companyId: t.companyId || null, assigneeId: t.assigneeId || null, assignee: t.assignee || '', status: t.status === 'InProgress' ? 'In progress' : t.status,
  createdAt: t.createdAt, dueAt: t.dueAt, doneAt: t.doneAt, escalated: t.escalated, history: (t.events || []).map((e) => ({ at: e.at, by: e.by, note: e.note || '', ...phrase(e.action) })),
});
// The API writes finished English sentences; these bring back the pattern so they can be shown in Arabic.
const PHRASES = [[/^Created and assigned to (.+)$/, 'Created and assigned to {name}', 'name'], [/^Reassigned to (.+)$/, 'Reassigned to {name}', 'name'], [/^Transferred to (.+)$/, 'Transferred to {team}', 'team'], [/^Returned to the queue and assigned to (.+)$/, 'Returned to the queue and assigned to {name}', 'name'],
  [/^New task (\S+): (.+)$/, 'New task {id}: {title}', 'id', 'title'], [/^Task (\S+) was transferred to you\.$/, 'Task {id} was transferred to you.', 'id'], [/^Task (\S+) was assigned to you\.$/, 'Task {id} was assigned to you.', 'id']];
function phrase(text) {
  for (const [re, key, ...names] of PHRASES) { const m = String(text).match(re); if (m) return { action: key, vars: Object.fromEntries(names.map((n, i) => [n, m[i + 1]])) }; }
  return { action: text, vars: {} };
}
const TASKS = `admin/tasks?pageSize=${PAGE}`;
function tasks() {
  if (!signedIn() || !isStaff()) return [];
  const base = memo('tasks', [res(TASKS)], (r) => items(r).map(toTask));
  const open = base.filter((t) => cache.has(`admin/tasks/${t.uid}`));
  if (!open.length) return base;
  return memo('tasksFull', [base, ...open.map((t) => peek(`admin/tasks/${t.uid}`))], () => base.map((t) => { const d = cache.get(`admin/tasks/${t.uid}`)?.data; return d ? toTask(d) : t; }));
}
export const openTask = (id) => { const t = tasks().find((x) => x.id === id); if (t) want(`admin/tasks/${t.uid}`); };
const notices = () => (signedIn() && isStaff() ? memo('notices', [res('admin/tasks/notices')], (l) => ({ [me().id]: (l || []).map((n) => { const p = phrase(n.text); return { id: n.id, key: p.action, vars: p.vars, link: n.link, level: n.level.toLowerCase(), at: n.createdAt, read: n.read }; }) })) : {});
const toStaff = (s) => ({ id: s.id, name: s.name, email: s.email || '', phone: s.phone || '', roles: s.roles || [], status: s.status || 'Active', lastLoginAt: s.lastLoginAt, openTasks: s.openTasks });
const staff = () => (!signedIn() || !isStaff() ? [] : staffCan('staff', 'act') ? memo('staff', [res('admin/staff')], (l) => (l || []).map(toStaff)) : memo('people', [res('admin/tasks/people', 5 * 60000)], (l) => (l || []).map(toStaff)));
const customRoles = () => (staffCan('staff', 'act') ? memo('roles', [res('admin/staff/roles')], (l) => Object.fromEntries((l || []).filter((r) => !r.builtIn).map((r) => [r.name, r.permissions]))) : {});

const toLead = (l) => {
  const ev = l.history || [];
  return {
    id: l.number, uid: l.id, name: l.name, company: l.company || '', email: l.email || '', phone: l.phone || '', trn: l.trn || '', tradeLicense: l.tradeLicense || '', source: l.source, sentBy: l.sentBy || null, partnerId: null, stage: l.stage, assigneeId: l.assigneeId || null, assignee: l.assignee || '', value: l.value, package: l.packageId || '',
    createdAt: l.createdAt, contactedAt: l.contactedAt || null, closedAt: l.closedAt || null, lossReason: l.lossReason || '', answers: l.answers || null, invite: l.invite && l.invite !== 'None' ? { status: l.invite, sentAt: l.inviteSentAt } : null, companyId: l.companyId,
    notes: ev.filter((e) => e.kind === 'note').map((e) => ({ at: e.at, by: e.by, text: e.text })), history: ev.filter((e) => e.kind !== 'note').map((e) => ({ at: e.at, by: e.by, action: e.text, vars: {} })), followUps: (l.followUps || []).map((f) => ({ id: f.id, dueAt: f.dueAt, text: f.text || '', done: f.done })), loaded: !!l.history,
  };
};
function leads() {
  if (!staffCan('leads')) return [];
  const base = memo('leads', [res(`admin/leads?pageSize=${PAGE}`)], (r) => items(r).map(toLead));
  const open = base.filter((l) => cache.has(`admin/leads/${l.uid}`));
  if (!open.length) return base;
  return memo('leadsFull', [base, ...open.map((l) => peek(`admin/leads/${l.uid}`))], () => base.map((l) => { const d = cache.get(`admin/leads/${l.uid}`)?.data; return d ? toLead(d) : l; }));
}
export const openLead = (id) => { const l = leads().find((x) => x.id === id || x.uid === id); if (l) want(`admin/leads/${l.uid}`); };

const toTicket = (t) => ({
  id: t.number, uid: t.id, userId: t.companyId || null, company: t.companyName || '', name: t.name, email: t.email, subject: t.subject, category: word(TK_CAT, t.category), priority: t.priority, status: word(TK_STATUS, t.status), source: t.source, assignee: t.assignee || '', createdAt: t.createdAt, updatedAt: t.updatedAt || t.createdAt,
  messages: t.conversation ? t.conversation.map((m) => ({ from: m.fromSupport ? 'support' : 'customer', name: m.name, text: m.text, at: m.at })) : t.firstReplyAt || !t.noReplyYet ? [{ from: 'support', name: '', text: '', at: t.firstReplyAt || t.updatedAt, hidden: true }] : [], messageCount: t.messages, loaded: !!t.conversation,
  activity: (t.activity || []).map((a) => ({ field: a.field, from: word(TK_STATUS, word(TK_CAT, a.from || '')), to: word(TK_STATUS, word(TK_CAT, a.to || '')), by: a.by, at: a.at })),
});
const ticketBase = () => (isStaff() ? 'admin/support' : 'support');
function tickets() {
  if (!(isStaff() ? staffCan('tickets', 'tech') : customerCan('support'))) return [];
  const b = ticketBase();
  const base = memo('tickets', [res(`${b}?pageSize=${PAGE}`)], (r) => items(r).map(toTicket));
  const open = base.filter((t) => cache.has(`${b}/${t.uid}`));
  if (!open.length) return base;
  return memo('ticketsFull', [base, ...open.map((t) => peek(`${b}/${t.uid}`))], () => base.map((t) => { const d = cache.get(`${b}/${t.uid}`)?.data; return d ? toTicket(d) : t; }));
}
export const openTicket = (id) => { const t = tickets().find((x) => x.id === id || x.uid === id); if (t) want(`${ticketBase()}/${t.uid}`); };

const toOrder = (o) => ({
  id: o.number, uid: o.id, userId: o.companyId, company: o.company || '', description: o.description, cart: {}, quote: { total: o.total }, method: 'Bank transfer', bankRef: o.customerReference || '', status: o.status === 'AwaitingConfirmation' ? 'Awaiting payment confirmation' : o.status, createdAt: o.createdAt, paidOn: o.paidOn || '',
  receivedRef: o.bankReference || '', confirmedBy: o.decidedBy || '', note: o.note || '', bank: o.bank || null,
});
const orders = () => { const p = isStaff() ? (staffCan('bank', 'act') ? 'admin/billing/orders' : null) : customerCan('billing') ? 'billing/orders' : null; return p ? memo('orders', [res(p)], (l) => (l || []).map(toOrder)) : []; };
const promos = () => (staffCan('packages', 'act') ? memo('promos', [res('admin/billing/offers')], (l) => (l || []).map((p) => ({ ...p, from: p.from || '', to: p.to || '', packages: p.packageIds || [], note: p.note || '' }))) : []);
const toBroadcast = (b) => ({ id: b.id, at: b.at, audience: b.audience, packageId: b.packageId || null, level: b.level.toLowerCase(), title: b.title, message: b.message, link: b.link || '', count: b.count });
const broadcasts = () => (staffCan('assign', 'act') ? memo('broadcasts', [res('admin/broadcasts')], (l) => (l || []).map(toBroadcast)) : []);

export const toLog = (l) => ({ id: String(l.id), at: l.at, type: { Activity: 'activity', Transaction: 'transaction', Provider: 'wl', Error: 'error' }[l.type] || 'activity', userId: l.companyId || null, company: l.company || '', actor: l.actor || '', area: l.area || '', action: l.action, entity: l.entity || l.company || '', details: l.details || '', vars: l.vars || {}, before: l.before, after: l.after });
const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return dayOf(d); };
export const logsPath = ({ from = ago(30), to = today(), type = '', area = '', search = '' } = {}) => `admin/logs?pageSize=200&from=${from}&to=${to}${type ? `&type=${type}` : ''}${area ? `&area=${encodeURIComponent(area)}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`;
// The log is long: one page of 200 lines, newest first. A search or other dates bring the rest.
export const logs = (f) => { if (!staffCan('audit')) return []; const p = logsPath(f).replace('pageSize=', 'PageSize='); return memo(`logs:${p}`, [res(p)], (r) => items(r).map(toLog)); };

const toRecon = (l) => Object.fromEntries((l || []).map((r) => [r.month, { month: r.month, importedAt: r.createdAt, demo: false, closed: false, partnerInvoice: { number: r.partnerInvoice || '—', docs: r.documents, amount: r.amount, perDocCost: r.documents ? +(r.amount / r.documents).toFixed(4) : 0 },
  rows: r.rows.map((x) => ({ id: x.id, customerId: x.companyId || x.id, company: x.name || x.tin, ours: x.ours, theirs: x.theirs, diff: x.theirs - x.ours, linkedOurs: x.linkedOurs, linkedTheirs: x.linkedTheirs ?? null, status: x.status, note: x.note || '' })) }]));
const recon = () => (staffCan('bank', 'act') ? memo('recon', [res('admin/billing/reconciliations')], toRecon) : {});

// ---------- settings ----------
const OFF = { partnerProgram: false, ads: false, whatsappButton: false, customerInvoicing: false, customer2fa: true }; // later phases: no screens for them on the API yet
const policyTree = (p) => Object.fromEntries(Object.entries(p || {}).map(([k, v]) => [k, v.versions ? v : { title: v.title, titleAr: v.titleAr, versions: [{ version: v.version, effectiveDate: v.effectiveDate, en: v.en, ar: v.ar }] }]));
function platform() {
  const pub = res('public/content', 5 * 60000);
  const tree = staffCan('settings', 'tech') ? res('admin/settings') : null;
  return memo('platform', [pub, tree], () => {
    const p = { ...(pub || {}), ...(tree || {}) };
    if (!pub && !tree) return { features: OFF };
    return { ...p, features: { ...p.features, ...OFF }, policies: policyTree(p.policies) };
  });
}
export const platformReady = () => LIVE && !!cache.get('public/content')?.data;
const scheduled = () => (staffCan('settings', 'act') ? memo('scheduled', [res('admin/settings/scheduled')], (l) => (l || []).map((x) => ({ id: x.id, path: x.path, label: x.label || x.path, effectiveDate: x.effectiveDate, status: x.status, createdAt: x.createdAt }))) : []);

const TAX0 = { registered: true, billingRate: 5, pricesIncludeVat: false, standardRate: 5 };
/** In the shape of services/tax: { sellerName…, periods: [{ id, from, … }] }. */
export function tax() {
  if (staffCan('packages|bank')) {
    const x = res('admin/tax') || null;
    return memo('tax', [x], () => (x ? { sellerName: x.seller.name, sellerTrn: x.seller.trn, sellerAddress: x.seller.address, periods: x.schedule.map((p) => ({ id: p.id, from: p.effectiveFrom, registered: p.registered, billingRate: p.billingRate, pricesIncludeVat: p.pricesIncludeVat, standardRate: p.standardRate })), history: x.history } : { periods: [{ id: 'now', from: '2018-01-01', ...TAX0 }], history: [] }));
  }
  const x = res('public/tax', 5 * 60000);
  return memo('taxPublic', [x], () => ({ periods: [{ id: 'now', from: x?.effectiveFrom || '2018-01-01', ...TAX0, ...(x ? { registered: x.registered, billingRate: x.rate, pricesIncludeVat: x.pricesIncludeVat } : {}) }], history: [] }));
}

// ---------- session ----------
export function session() {
  const m = me();
  if (!m) return null;
  if (m.role === 'Staff') return memo('session', [m], () => ({ token: 'api', staff: true, user: { id: m.id, fullName: m.fullName, email: m.email, role: m.staffRoles.includes('Super Admin') ? 'SuperAdmin' : 'Staff', staffRoles: m.staffRoles }, staffPermissions: m.staffPermissions || {}, mustChangePassword: m.mustChangePassword }));
  const u = self();
  return memo('session', [m, u], () => ({ token: 'api', user: u, member: m.isOwner ? null : { id: m.id, name: m.fullName, email: m.email, role: m.role }, mustChangePassword: m.mustChangePassword }));
}

// ---------- what services/api.js read() gives for each key ----------
const KEYS = {
  mei_users: users, mei_session: session, mei_staff: staff, mei_staff_roles: customRoles, mei_tasks: tasks, mei_staff_notes: notices, mei_leads: leads, mei_model_docs: modelDocs, mei_orders: orders, mei_promos: promos, mei_tickets: tickets, mei_broadcasts: broadcasts,
  mei_audit: () => logs(), mei_logs: () => logs(), mei_platform: platform, mei_scheduled_changes: scheduled, mei_reconciliation: recon, mei_finance: () => (staffCan('profit', 'act') ? res('admin/finance') || {} : {}),
};
export const read = (key, fallback) => { const v = KEYS[key]?.(); return v === undefined || v === null ? fallback : v; };
/** Nothing is written in the browser: a change must go through the API. */
export const write = (key) => { if (KEYS[key]) throw fail('This change is not available here.'); };

// ================= actions =================
const uid = (list, id, what = 'Not found.') => { const x = list.find((y) => y.id === id || y.uid === id); if (!x) throw fail(what); return x.uid; };
const enc = encodeURIComponent;

// ----- sign-in -----
async function start(s, remember) { setAuth(s, remember); forget(); if (signedIn() && !isStaff()) await Promise.all([ready('journey'), ready('company'), ready('billing/subscription')]).catch(() => {}); return session(); }
let keep = true;
export async function login({ email, password, remember }) {
  keep = !!remember;
  const r = await http('POST', 'auth/login', { email: String(email).trim(), password }, { anonymous: true });
  if (r.session) return start(r.session, keep);
  return { otpRequired: true, challengeId: r.challenge.challengeId, channel: 'Email', to: r.challenge.sentTo };
}
export const verify = async (challengeId, code) => start(await http('POST', 'auth/verify', { challengeId, code }, { anonymous: true }), keep);
export function logout() {
  const a = getAuth();
  if (a) http('POST', 'auth/logout', { refreshToken: a.refresh }, { anonymous: true }).catch(() => {});
  setAuth(null); forget();
}
export const forgot = (email) => http('POST', 'auth/forgot-password', { email }, { anonymous: true });
export const reset = (email, token, newPassword) => http('POST', 'auth/reset-password', { email, token, newPassword }, { anonymous: true });
export async function changePassword(currentPassword, newPassword) {
  await http('POST', 'auth/change-password', { currentPassword, newPassword });
  await refreshMe();
}
export async function refreshMe() { setMe(await http('GET', 'auth/me')); await renew(); emit(); return session(); }
export async function twoFactor(on) { setMe(await http('PUT', 'auth/two-factor', { on })); emit(); }
export const registerCode = (email, lang) => http('POST', 'auth/register/code', { email, lang }, { anonymous: true });
export async function register(r) { return start(await http('POST', 'auth/register', r, { anonymous: true }), true); }
export const invitation = (token) => http('GET', `public/invitations/${enc(token)}`, undefined, { anonymous: true });
/** The stage is part of the signed-in person too: read it again after a payment or a change of stage. */
export async function afterPayment() { await renew(); await refreshMe().catch(() => {}); }

// ----- website -----
export const contact = (r) => http('POST', 'public/contact', { name: r.name || r.fullName, email: r.email, phone: r.phone, company: r.company, topic: r.topic || r.subject, message: r.message }, { anonymous: true });
export const partnerForm = (r) => http('POST', 'public/partners', r, { anonymous: true });
export const requirement = (r) => http('POST', 'public/requirements', r, { anonymous: true });
export const obligation = (r) => http('POST', 'public/obligation', r, { anonymous: true });
export const consent = (visitorId, analytics) => http('POST', 'public/cookie-consent', { visitorId, analytics }, { anonymous: true }).catch(() => {});

// ----- customer: money -----
const cartOf = (c, extra = {}) => ({ type: c.type === 'upgrade' ? 'Upgrade' : 'Package', packageId: c.packageId, months: Number(c.months || 1), promo: c.promo || null, ...extra });
export const quote = (c) => http('POST', 'billing/quote', cartOf(c));
const go = (r) => { if (r.checkoutUrl) { window.location.assign(r.checkoutUrl); return true; } return false; };
/** Card: the payment page of the gateway opens. Bank transfer: an order waits for Finance. */
export async function checkout(c, method, bankReference) {
  const r = await http('POST', 'billing/checkout', cartOf(c, { method: method === 'Bank transfer' ? 'BankTransfer' : 'Card', bankReference: bankReference || null }));
  if (go(r)) return { redirect: true };
  await afterPayment();
  if (r.orderNumber) return { pending: true, order: { id: r.orderNumber, quote: { total: r.quote?.total }, bank: r.bank } };
  const p = await confirmPayment(r.paymentId);
  return { invoice: { id: p.invoiceId }, type: p.type };
}
export async function confirmPayment(id) { const p = await http('POST', `billing/payments/${enc(id)}/confirm`); await afterPayment(); return toPayment(p); }
export const setAutoRenew = (on) => act('PUT', 'billing/auto-renew', { on }, 'billing', 'notifications');
export async function changeCard() { const r = await http('POST', 'billing/card'); if (!go(r)) await renew('billing'); }
export const downgrade = (id) => act('POST', `billing/downgrade/${enc(id)}`, undefined, 'billing', 'notifications');
export const cancelDowngrade = () => act('DELETE', 'billing/downgrade', undefined, 'billing', 'notifications');
export async function payInvoice(number, savedCard = true) {
  const r = await http('POST', `billing/invoices/${uid(modelDocs(), number, 'Invoice not found.')}/pay`, { savedCard });
  if (go(r)) return { redirect: true };
  await afterPayment(); return { done: true };
}
export const cancelMyOrder = (id) => act('DELETE', `billing/orders/${uid(orders(), id)}`, undefined, 'billing');
export const refundCheck = () => (customerCan('refund') ? res('refunds/check') : null);
export async function askRefund(companyId, { reason, comments, files = [] }) {
  const r = isStaff() ? await http('POST', 'admin/billing/refunds', { companyId, reason, comments }) : await http('POST', 'refunds', { reason, comments });
  let err = null;
  if (!isStaff()) for (const f of files) { try { await http('POST', `refunds/${r.id}/files`, form(f)); } catch (e) { err = e; } } // eslint-disable-line no-await-in-loop
  await renew('refunds', 'admin/billing/refunds', 'admin/tasks', 'notifications');
  if (err) throw err;
  return toRefund(r);
}
export const refundFile = (id) => (isStaff() ? `admin/billing/refunds/files/${id}` : `refunds/files/${id}`);

// ----- customer: account -----
export const uploadDocument = (kind, file, expiry) => act('POST', `journey/documents/${enc(kind)}${expiry ? `?expiry=${expiry}` : ''}`, form(file), 'journey').then(() => refreshMe());
export const portal = () => http('GET', 'journey/portal');
export const acceptPolicies = async () => { await act('POST', 'journey/policies/accept', undefined, 'journey'); await refreshMe(); };
export const checkLink = async () => { const r = await act('POST', 'journey/link/check', undefined, 'journey'); await refreshMe(); return r; };
// ---------- personal data (NFR-12) ----------
export const privacy = () => res('journey/privacy');
export const exportPersonalData = () => download('journey/privacy/export', `personal-data-${day(new Date().toISOString())}.xlsx`);
export const askDeletion = (note) => act('POST', 'journey/privacy/delete', { note: note || null }, 'journey');

export const requestService = ({ kind, newProvider, note }) => act('POST', 'journey/requests', { kind: back(REQ_KIND)[kind], newProvider: newProvider || null, note: note || null }, 'journey');
export const archive = () => (customerCan('linking') ? res('journey/archive') : null);
export const askArchive = () => act('POST', 'journey/archive', undefined, 'journey');
export const saveCompany = (c) => act('PUT', 'company', { ...c, licenseIssuer: c.licenceIssuer, licenseExpiry: c.licenceExpiry || null, iban: c.iban || null }, 'company', 'journey', 'notifications');
export const entities = () => (signedIn() && !isStaff() ? res('company/entities') : null);
export const addEntity = (e) => act('POST', 'company/entities', e, 'company');
export const removeEntity = (id) => act('DELETE', `company/entities/${id}`, undefined, 'company');
export const addMember = (m) => act('POST', 'team', { fullName: m.name, email: m.email, role: m.role, phone: m.phone || null }, 'team', 'billing/subscription');
export const setMember = (id, patch) => act('PUT', `team/${id}`, patch, 'team', 'billing/subscription');
export const removeMember = (id) => act('DELETE', `team/${id}`, undefined, 'team', 'billing/subscription');
export const apiKeys = () => (customerCan('api') ? res('api-keys') : null);
export const addApiKey = (name) => act('POST', 'api-keys', { name }, 'api-keys');
export const revokeApiKey = (id) => act('DELETE', `api-keys/${id}`, undefined, 'api-keys');
export const readNotes = () => act('POST', 'notifications/read', undefined, 'notifications');
export const clearNotes = () => act('DELETE', 'notifications', undefined, 'notifications');

// ----- support -----
export async function newTicket(t) {
  const r = await act('POST', 'support', { subject: t.subject, category: back(TK_CAT)[t.category], priority: t.priority, message: t.message }, 'support');
  return toTicket(r);
}
export const reply = (id, text, status) => act('POST', `${ticketBase()}/${uid(tickets(), id, 'Ticket not found.')}/reply`, { text: text || null, status: status ? back(TK_STATUS)[status] : null }, ticketBase(), 'admin/tasks');
export async function setTickets(ids, patch) {
  const r = await act('PATCH', 'admin/support', { ids: ids.map((i) => uid(tickets(), i, 'Ticket not found.')), status: patch.status ? back(TK_STATUS)[patch.status] : null, priority: patch.priority || null, category: patch.category ? back(TK_CAT)[patch.category] : null, assignee: patch.assignee || null, clearAssignee: patch.assignee === '' }, 'admin/support', 'admin/tasks');
  return r.changed;
}

// ----- staff: tasks and leads -----
const task = (id, what, body) => act('POST', `admin/tasks/${uid(tasks(), id, 'Task not found.')}/${what}`, body, 'admin/tasks');
export const startTask = (id) => task(id, 'start');
export const completeTask = (id, note) => task(id, 'complete', { note: note || null });
export const noteTask = (id, note) => task(id, 'notes', { note });
export const assignTask = (id, userId, reason) => task(id, 'assign', { userId, reason });
export const transferTask = (id, team, reason) => task(id, 'transfer', { team, reason });
export const readNotices = () => act('POST', 'admin/tasks/notices/read', undefined, 'admin/tasks/notices');
const lead = (method, id, what, body) => act(method, `admin/leads/${uid(leads(), id, 'Lead not found.')}/${what}`, body, 'admin/leads', 'admin/tasks');
export async function addLead(f) {
  const r = await act('POST', 'admin/leads', { enterprise: f.source === 'Enterprise', lead: { name: f.name || f.company, company: f.company || null, email: f.email || null, phone: f.phone || null, trn: null, tradeLicense: null, packageId: null, value: Number(f.value) || 0, note: f.note || null } }, 'admin/leads', 'admin/tasks');
  return toLead(r);
}
export const leadStage = (id, stage, lossReason) => lead('POST', id, 'stage', { stage, lossReason: lossReason || null });
export const leadNote = (id, text, contacted = false) => lead('POST', id, 'notes', { text: text || null, contacted });
export const leadFollowUp = (id, f) => lead('POST', id, 'follow-ups', { dueAt: f.dueAt, text: f.text });
export const leadFollowUpDone = (id, fid, done) => lead('PUT', id, `follow-ups/${fid}?done=${done}`);
export const leadAssign = (id, userId) => lead('POST', id, 'assign', { userId });
export const leadInvite = (id) => lead('POST', id, 'invite');
export const importLeads = (file, invite) => act('POST', `admin/leads/import?invite=${!!invite}`, form(file), 'admin/leads', 'admin/tasks');

// ----- staff: customers -----
const CARE = ['admin/companies', 'admin/customers', 'admin/tasks', 'admin/billing', 'admin/dashboard'];
const care = (method, id, what, body) => act(method, `admin/customers/${id}/${what}`, body, ...CARE);
export const reviewDoc = (id, kind, decision, note, expiry) => care('POST', id, `documents/${enc(kind)}/review`, { decision, note: note || null, expiry: expiry || null });
export const staffUpload = (id, kind, file, expiry) => care('POST', id, `documents/${enc(kind)}${expiry ? `?expiry=${expiry}` : ''}`, form(file));
export const completeReview = (id) => care('POST', id, 'documents/complete');
export const recordLink = (id, linked, reason) => care('POST', id, 'link', { linked, reason: reason || null });
export const activate = (id, trial) => care('POST', id, `activate?trial=${!!trial}`);
export const openArchive = (id) => care('POST', id, 'archive');
const request = (customerId, rid, what) => { const q = (res('admin/customers/requests') || []).find((x) => x.number === rid || x.id === rid); if (!q) throw fail('Request not found.'); return act('POST', `admin/customers/requests/${q.id}/${what}`, undefined, ...CARE); };
export const submitRequest = (customerId, rid) => request(customerId, rid, 'submit');
export const executeRequest = (customerId, rid) => request(customerId, rid, 'execute');
export const docPath = (docId) => (isStaff() ? `admin/customers/documents/${docId}/file` : `journey/documents/${docId}/file`);
export const setCompanyActive = (id, on) => act('POST', `admin/companies/${id}/${on ? 'activate' : 'deactivate'}`, undefined, 'admin/companies');
export const grant = (id, count, reason) => act('POST', `admin/companies/${id}/free-documents`, { count, reason }, 'admin/companies');
export const customerUsers = () => (staffCan('assign', 'act') ? items(res(`admin/users?pageSize=${PAGE}`)).filter((u) => u.companyId) : []);
export const setUserStatus = (id, status) => act('PUT', `admin/users/${id}/status`, { status }, 'admin/users', 'admin/companies');
export const sendBroadcast = async (f) => toBroadcast(await act('POST', 'admin/broadcasts', { audience: f.audience, packageId: f.audience === 'package' ? f.packageId : null, companyIds: f.audience === 'selected' ? f.selected : null, level: f.level.charAt(0).toUpperCase() + f.level.slice(1), title: f.title, message: f.message, link: f.link || null }, 'admin/broadcasts'));
export const recipientsPath = (f) => `admin/broadcasts/recipients?audience=${enc(f.audience)}${f.audience === 'package' ? `&packageId=${enc(f.packageId)}` : ''}${f.audience === 'selected' ? f.selected.map((i) => `&ids=${i}`).join('') : ''}`;
export const recipients = (f) => (staffCan('assign', 'act') && (f.audience !== 'selected' || f.selected.length) ? (res(recipientsPath(f)) || []).map((c) => ({ userId: c.companyId, company: c.company })) : []);

// ----- staff: money -----
const MONEY = ['admin/billing', 'admin/companies', 'admin/customers', 'admin/tasks', 'admin/reports', 'admin/dashboard', 'admin/revenue'];
const docUid = (n) => uid(modelDocs(), n, 'Invoice not found.');
export const confirmOrder = (id, r) => act('POST', `admin/billing/orders/${uid(orders(), id, 'Order not found.')}/confirm`, { reference: r.ref, paidOn: r.paidOn || null }, ...MONEY);
export const cancelOrder = (id, note) => act('POST', `admin/billing/orders/${uid(orders(), id, 'Order not found.')}/cancel`, { note: note || null }, ...MONEY);
export const receipt = (n, r) => act('POST', `admin/billing/invoices/${docUid(n)}/receipt`, { reference: r.ref, paidOn: r.paidOn || null }, ...MONEY);
export const creditNote = async (n, amount, reason) => toDoc(await act('POST', `admin/billing/invoices/${docUid(n)}/credit-note`, { amount: amount ? Number(amount) : null, reason }, ...MONEY));
export const manualInvoice = async (f) => toDoc(await act('POST', 'admin/billing/invoices', { companyId: f.customerId, lines: f.lines.map((l) => ({ description: l.desc, descriptionAr: null, qty: 1, unitPrice: l.amount, period: null })), discount: 0, discountNote: null, contractRef: f.contractRef, paid: !!f.paid, paymentRef: f.paymentRef || null, paidOn: f.paid ? f.paidOn || today() : null }, ...MONEY));
export const arrears = () => (staffCan('bank', 'act') ? memo('arrears', [res('admin/billing/arrears'), res(COMPANIES)], (l, c) => (l || []).map((a) => { const u = items(c).find((x) => x.companyId === a.companyId); return { user: { id: a.companyId, company: { name: a.company }, subscription: u ? { status: word(SUB, u.subscription || '') } : null }, unpaid: a.unpaid.map(toDoc).map((d) => ({ ...d, days: Math.max(0, Math.floor((Date.now() - new Date(d.date)) / 86400000)) })), unpaidTotal: a.unpaidTotal, overage: { count: a.overageDocuments, amount: a.overageAmount }, total: a.total }; })) : []);
export const discount = (id, d) => (d ? act('PUT', `admin/billing/discounts/${id}`, { type: d.type, value: Number(d.value), cycles: Number(d.cycles || 0), note: d.note || null }, ...MONEY) : act('DELETE', `admin/billing/discounts/${id}`, undefined, ...MONEY));
export const saveOffer = (p) => act('PUT', 'admin/billing/offers', { code: p.code, type: p.type, value: Number(p.value) || 0, from: p.from || null, to: p.to || null, maxUses: Number(p.maxUses) || 0, packageIds: p.packages || [], active: !!p.active, note: p.note || null }, 'admin/billing/offers');
export async function enterprise(f) { const r = await act('POST', 'admin/billing/enterprise', { companyName: f.company, contactName: f.ownerName, email: f.email, phone: f.phone || null, contractRef: f.contractRef, monthlyPrice: Number(f.monthlyPrice) || 0, annualPrice: Number(f.annualPrice) || 0, documents: Number(f.quota) || 0, overagePrice: Number(f.overagePrice) || 0, freeDocs: Number(f.freeDocs ?? 100), users: Number(f.users) || 1, entities: Number(f.entities) || 1, months: Number(f.months), leadNumber: null }, ...MONEY, 'admin/packages'); return { tempPassword: r.temporaryPassword, id: r.companyId }; }
export const refunds = () => (staffCan('refunds') ? memo('refunds', [res('admin/billing/refunds')], (l) => (l || []).map(toRefund)) : []);
const refund = (id, what, body) => act('POST', `admin/billing/refunds/${uid(refunds(), id, 'Refund not found.')}/${what}`, body, ...MONEY);
export const approveRefund = (id, amount, note) => refund(id, 'approve', { amount: amount ?? null, note: note || null });
export const rejectRefund = (id, note) => refund(id, 'reject', { note });
export const payRefund = (id, ref) => refund(id, 'pay', { transferReference: ref || null });
export const reconcile = (month, file, { partnerInvoice, amount }) => act('POST', `admin/billing/reconciliations/${month}`, form(file, { partnerInvoice, amount: Number(amount) || 0 }), ...MONEY);
export const resolveRow = (rowId, note) => act('POST', `admin/billing/reconciliations/rows/${rowId}/resolve`, { note }, ...MONEY);
export const importUsage = (file) => act('POST', 'admin/billing/usage/import', form(file), ...MONEY);
export const closeMonth = (m) => act('POST', `admin/billing/months/${m}/close`, undefined, ...MONEY);
export const reopenMonth = (m, note) => act('POST', `admin/billing/months/${m}/reopen`, { note }, ...MONEY);
export const resendEInvoices = (ids) => act('POST', 'admin/sync/resync', { modelDocumentIds: ids.map(docUid) }, 'admin/billing', 'admin/tasks');

// ----- staff: setup -----
export const savePackage = (p, from) => act('PUT', 'admin/packages', { package: { id: p.id, name: p.name, nameAr: p.nameAr || null, tagline: p.tagline || null, taglineAr: p.taglineAr || null, price: Number(p.price) || 0, annualPrice: Number(p.annualPrice) || 0, transactions: Number(p.transactions) || 0, freeDocs: Number(p.freeDocs) || 0, overagePrice: Number(p.overagePrice) || 0,
  setupFee: p.setupFeeType === 'none' ? 0 : Number(p.setupFee) || 0, setupFeeAnnual: p.setupFeeType === 'annual', users: Number(p.users) || 1, entities: Number(p.entities) || 1, support: p.support || null, features: p.features || [], featuresAr: p.featuresAr || [], linkMethods: p.linkMethods || [], popular: !!p.popular, custom: !!p.custom, isActive: p.active !== false, sortOrder: p.sortOrder ?? packageList().length + 1 },
  from: from > today() ? from : null, confirmed: true }, 'admin/packages', 'public/packages', 'admin/settings');
export const setSetting = (path, value, from) => act('PUT', `admin/settings/${enc(path)}`, { value, from: from && from > today() ? from : null, confirmed: true }, 'admin/settings', 'public/content');
export const cancelScheduled = (id) => act('DELETE', `admin/settings/scheduled/${id}`, undefined, 'admin/settings');
export const media = async (file) => (await http('POST', 'admin/settings/media', form(file))).url;
export const addTaxPeriod = (p) => act('POST', 'admin/tax/periods', { effectiveFrom: p.from, registered: !!p.registered, billingRate: Number(p.billingRate), pricesIncludeVat: !!p.pricesIncludeVat, standardRate: Number(p.standardRate) }, 'admin/tax', 'public/tax');
export const cancelTaxPeriod = (id) => act('DELETE', `admin/tax/periods/${id}`, undefined, 'admin/tax', 'public/tax');
export const saveFinance = (f) => act('PUT', 'admin/finance', f, 'admin/finance', 'admin/sales', 'admin/overview', 'admin/reports');
export async function addStaff(f) { await act('POST', 'admin/staff', { name: f.name, email: f.email, phone: f.phone || null, roles: f.roles }, 'admin/staff', 'admin/tasks/people'); return { emailed: f.email }; }
export const updateStaff = (id, patch) => act('PUT', `admin/staff/${id}`, { name: patch.name ?? null, phone: patch.phone ?? null, roles: patch.roles ?? null, status: patch.status ?? null }, 'admin/staff', 'admin/tasks');
export const deleteStaff = (id) => act('DELETE', `admin/staff/${id}`, undefined, 'admin/staff', 'admin/tasks', 'admin/leads');
export const saveRole = (name, permissions) => act('PUT', `admin/staff/roles/${enc(name)}`, { permissions }, 'admin/staff');
export const deleteRole = (name) => act('DELETE', `admin/staff/roles/${enc(name)}`, undefined, 'admin/staff');
export const runJobs = () => act('POST', 'admin/settings/jobs/run', undefined);
export const saveAccessPoint = (s) => act('PUT', 'admin/integrations/access-point', s, 'admin/integrations');
export const testAccessPoint = () => http('POST', 'admin/integrations/access-point/test');
export const saveEmailSettings = (s) => act('PUT', 'admin/integrations/email', { tenantId: s.tenantId, clientId: s.clientId, from: s.from, secret: s.secret || null, secretExpires: s.secretExpires || null }, 'admin/integrations');
export const testEmailSettings = () => http('POST', 'admin/integrations/email/test');
