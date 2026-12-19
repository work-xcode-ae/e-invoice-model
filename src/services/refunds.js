// Refund process flow:
// Customer request → Pending → Admin review (approve / reject) → Stripe refund
// → package Refunded (Locked), invoice creation & API disabled, pending queue cancelled → customer notified.
import { LIVE } from './http';
import * as live from './live';
import { getUsers, saveUsers, updateUser, fail, delay } from './api';
import { addLog } from './logs';
import { notify } from './notifications';
import { ACTIVE_STATUSES } from './invoices';
import { getPlatform } from './platform';
import { docsOf, issueCreditNote } from './modelDocs';
import { onRefund as commissionOnRefund } from './partners';
import { createTask, completeTasksFor, addWorkingHours } from './tasks';
import { sendTemplate } from './messaging';
import { addAudit } from './audit';
import { setStage, isActive } from './lifecycle';
import { formatMoney } from '../data/packages';

/**
 * Refund rules (BR-09, BR-10): a full refund when requested within 14 days of payment, linking is not
 * complete and no document was sent. After linking the setup fee is not refundable and there is no partial
 * refund on cancellation; any exception is the manager's decision.
 */
export function refundEligibility(user) {
  if (LIVE) { const c = live.refundCheck(); return c ? { eligible: c.eligible, reasons: c.reasons.map((key) => ({ key })), fullAmount: c.amountExVat, method: c.method, daysLeft: c.daysLeft } : null; }
  const days = getPlatform().durations.refundDays;
  const inv = docsOf(user.id).filter((d) => d.type === 'Invoice' && d.status === 'Paid').sort((a, b) => b.date.localeCompare(a.date))[0];
  const paidAt = inv?.date || user.subscription?.paidAt || user.payments?.slice(-1)[0]?.date;
  const age = paidAt ? (Date.now() - new Date(paidAt).getTime()) / 86400000 : 999;
  const linked = user.linking?.status === 'Linked' || isActive(user);
  const sent = user.subscription?.ledger?.sentTotal || 0;
  const reasons = [];
  if (age > days) reasons.push({ key: 'More than {n} days since payment.', vars: { n: days } });
  if (linked) reasons.push({ key: 'Linking is complete: the setup fee is not refundable and there is no partial refund.' });
  if (sent > 0) reasons.push({ key: '{n} document(s) were already sent.', vars: { n: sent } });
  const setup = inv ? inv.lines.filter((l) => l.kind === 'setup').reduce((x, l) => x + l.amount, 0) : 0;
  return { eligible: !reasons.length, reasons, invoice: inv || null, fullAmount: inv ? +(inv.subtotal - (inv.creditedAmount || 0)).toFixed(2) : 0, setup, method: inv?.paymentMethod || 'Card', daysLeft: Math.max(0, Math.ceil(days - age)) };
}

const iso = () => new Date().toISOString();
const rid = (p) => `${p}${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

export const REFUND_REASONS = [
  'Not satisfied with the service',
  'Purchased the wrong package',
  'Duplicate payment',
  'Business closed or no longer needs e-invoicing',
  'Other',
];

export const activeRefund = (user) => (user.refunds || []).find((r) => r.status === 'Pending' || r.status === 'Approved');

export async function requestRefund(user, { reason, comments, files = [] }) {
  const attachments = files.map((f) => f.name);
  if (LIVE) return live.askRefund(user.id, { reason, comments, files });
  await delay(500);
  if (!user.subscription || user.subscription.locked) throw fail('There is no active package to refund.');
  if (activeRefund(user)) throw fail('You already have a refund request in review.');
  if (!reason) throw fail('Please choose a reason for the refund.');
  const isPackagePayment = (p) => p.status === 'Paid' && (typeof p.description === 'string' ? /package/i.test(p.description) : String(p.description?.key || '').includes('package'));
  const payments = [...(user.payments || [])].sort((a, b) => b.date.localeCompare(a.date));
  const lastPayment = payments.find(isPackagePayment) || payments.find((p) => p.status === 'Paid');
  const elig = refundEligibility(user);
  const refund = {
    id: `RF-${String(Date.now()).slice(-5)}`,
    status: 'Pending',
    eligible: elig.eligible, eligibilityReasons: elig.reasons, invoiceId: elig.invoice?.id || null, method: elig.method,
    exception: !elig.eligible,
    reason, comments: comments || '', attachments: attachments || [],
    requestedAt: iso(),
    amount: elig.invoice ? +(elig.fullAmount * (1 + (elig.invoice.vatRate || 0) / 100)).toFixed(2) : (lastPayment?.total ?? user.subscription.total ?? 0),
    paymentId: lastPayment?.id || user.subscription.paymentId,
    packageName: user.subscription.packageName,
    usage: { used: user.subscription.transactionsUsed, limit: user.subscription.transactionsLimit },
    history: [{ status: 'Pending', at: iso(), note: 'Refund request created.' }],
  };
  updateUser(user.id, (u) => ({ refunds: [refund, ...(u.refunds || [])] }));
  addLog({ type: 'activity', userId: user.id, company: user.company?.name, action: 'Refund requested', details: '{id} · {reason}', vars: { id: refund.id, reason } });
  notify(user.id, { level: 'info', key: 'Refund request {id} was submitted and is pending review.', vars: { id: refund.id }, link: 'plan' });
  createTask({ type: 'refund-approval', ref: { kind: 'refund', id: `${user.id}:${refund.id}`, name: `${refund.id} · ${user.company?.name || user.fullName}` }, note: elig.eligible ? 'Eligible for a full refund' : 'Exception: outside the refund rules' });
  return refund;
}

/** All refund requests across customers (admin). */
export function allRefunds() {
  if (LIVE) return live.refunds();
  return getUsers().flatMap((u) => (u.refunds || []).map((r) => ({ ...r, userId: u.id, company: u.company?.name || u.fullName, owner: u.fullName, email: u.email })))
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

export async function rejectRefund(userId, refundId, note) {
  if (LIVE) return live.rejectRefund(refundId, note);
  if (!note || !note.trim()) throw fail('Please give the customer a reason for the rejection.');
  await delay(400);
  updateUser(userId, (u) => ({
    refunds: (u.refunds || []).map((r) => (r.id === refundId ? { ...r, status: 'Rejected', decisionNote: note, decidedAt: iso(), history: [...r.history, { status: 'Rejected', at: iso(), note }] } : r)),
  }));
  const u = getUsers().find((x) => x.id === userId);
  completeTasksFor(`${userId}:${refundId}`);
  addLog({ type: 'activity', userId, company: u?.company?.name, action: 'Refund rejected', details: '{id} · {note}', vars: { id: refundId, note } });
  notify(userId, { level: 'warning', key: 'Your refund request {id} was rejected: {note}', vars: { id: refundId, note }, link: 'plan' });
}

/**
 * Super Admin approves (BRD 4.1): the credit note is issued and the package is locked. Finance then returns the money
 * with payRefund. An exception to the refund rules needs a written reason.
 */
export async function approveRefund(userId, refundId, { amountExVat, note = '' } = {}) {
  if (LIVE) return live.approveRefund(refundId, amountExVat, note);
  const r0 = (getUsers().find((x) => x.id === userId)?.refunds || []).find((r) => r.id === refundId);
  if (!r0) throw fail('Refund not found.');
  if (r0.status !== 'Pending') throw fail('This refund is already {status}.', { status: r0.status });
  if (r0.exception && !note.trim()) throw fail('This is an exception to the refund rules. Write the reason for approving it.');
  await delay(500);
  let cn = null;
  if (r0.invoiceId) {
    const inv = docsOf(userId).find((d) => d.id === r0.invoiceId);
    const left = inv ? +(inv.subtotal - (inv.creditedAmount || 0)).toFixed(2) : 0;
    const amt = amountExVat !== undefined && amountExVat !== '' ? Math.min(left, Number(amountExVat)) : left;
    if (amt > 0) cn = issueCreditNote({ invoiceId: r0.invoiceId, amount: amt, reason: `Refund ${refundId}` });
  }
  commissionOnRefund(userId, r0.invoiceId ? [r0.invoiceId] : null);
  const method = r0.method || 'Card';
  const dueBy = addWorkingHours(new Date(), (getPlatform().durations.refundPayoutBusinessDays || 7) * 9).toISOString();
  const amount = cn ? cn.total : r0.amount;

  const users = getUsers();
  const u = users.find((x) => x.id === userId);
  let cancelled = 0;
  u.invoices = (u.invoices || []).map((i) => {
    if (!ACTIVE_STATUSES.includes(i.status)) return i;
    cancelled += 1;
    return { ...i, status: 'Cancelled', history: [...i.history, { status: 'Cancelled', at: iso(), note: 'Cancelled: package refunded.' }] };
  });
  u.subscription = { ...u.subscription, status: 'Refunded (Locked)', locked: true, lockedAt: iso(), apiDisabled: true, autoRenew: false };
  u.refunds = (u.refunds || []).map((r) => (r.id === refundId
    ? { ...r, status: 'Approved', amount, creditNoteId: cn?.id || null, decisionNote: note, decidedAt: iso(), dueBy, cancelledInvoices: cancelled,
        history: [...r.history, { status: 'Approved', at: iso(), note: note || 'Approved by administrator.' },
          ...(cn ? [{ status: 'Credit note', at: iso(), note: 'Credit note {cn} issued.', vars: { cn: cn.id } }] : [])] }
    : r));
  saveUsers(users);
  setStage(userId, 'Cancelled', 'Package refunded');
  completeTasksFor(`${userId}:${refundId}`);
  createTask({ type: 'refund-payout', ref: { kind: 'refund', id: `${userId}:${refundId}`, name: `${refundId} · ${u.company?.name || u.fullName}` }, note: `${formatMoney(amount)} · ${method}` });
  addAudit({ area: 'Refunds', action: 'Refund approved', entity: refundId, before: { status: 'Pending' }, after: { amount, creditNote: cn?.id, method, note } });
  sendTemplate('refund', { userId }, { id: refundId, cn: cn?.id || '—', amount: formatMoney(amount), method: method === 'Card' ? 'card' : 'bank account' }, { level: 'info', link: 'plan' });
  return refundId;
}

/** Finance returns the money the way it came: to the card through the gateway, or by a bank transfer with its reference. */
export async function payRefund(userId, refundId, transferRef = '') {
  if (LIVE) return live.payRefund(refundId, transferRef);
  const u = getUsers().find((x) => x.id === userId);
  const r0 = (u?.refunds || []).find((r) => r.id === refundId);
  if (!r0) throw fail('Refund not found.');
  if (r0.status !== 'Approved') throw fail('This refund is already {status}.', { status: r0.status });
  const card = (r0.method || 'Card') === 'Card';
  if (!card && !transferRef.trim()) throw fail('Enter the bank transfer reference.');
  await delay(900);
  const ref = card ? `re_${Math.random().toString(36).slice(2, 12)}` : transferRef.trim();
  updateUser(userId, (x) => ({
    refunds: x.refunds.map((r) => (r.id === refundId ? { ...r, status: 'Refunded', refundedAt: iso(), ...(card ? { stripeRefundId: ref } : { transferRef: ref }),
      history: [...r.history, card
        ? { status: 'Refunded', at: iso(), note: 'Refund {re} sent to the card. It reaches the customer within {n} working days.', vars: { re: ref, n: getPlatform().durations.refundPayoutBusinessDays } }
        : { status: 'Refunded', at: iso(), note: 'Transferred back · {ref}', vars: { ref } }] } : r)),
    payments: [...(x.payments || []), { id: ref, date: iso(), description: { key: 'Refund · {id}', vars: { id: refundId } }, total: -Math.abs(r0.amount || 0), status: 'Refunded', method: r0.method }],
  }));
  completeTasksFor(`${userId}:${refundId}`);
  addAudit({ area: 'Refunds', action: 'Refund paid', entity: refundId, before: { status: 'Approved' }, after: { amount: r0.amount, method: r0.method, ref } });
  addLog({ type: 'transaction', userId, company: u.company?.name, action: 'Refund processed', details: '{id} · {re} · {n} pending invoice(s) cancelled', vars: { id: refundId, re: ref, n: r0.cancelledInvoices || 0 } });
  return ref;
}
