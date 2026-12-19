// Access point integration (INT-01, INT-04, RPT-02). Its name never appears in the UI (BR-23):
// the platform calls it "the access point" / "access point".
//  - usage reading every hour + a refresh button (CUS-01)
//  - every integration failure creates an IT task with the error log (no silent failure)
//  - monthly reconciliation between the partner's invoice and our own document counts
import { LIVE } from './http';
import * as live from './live';
import { read, write, getUsers, getUserById, updateUser, fail, delay } from './api';
import { consume, withLegacy, logUsage, usageBetween, usageSummary } from './usage';
import { createTask, completeTasksFor } from './tasks';
import { addLog } from './logs';
import { getPlatform } from './platform';
import { isActive } from './lifecycle';
import { sendTemplate } from './messaging';
import { formatMoney } from '../data/packages';

const ERR_KEY = 'mei_integration_errors';
const RECON_KEY = 'mei_reconciliation';
const iso = (d = new Date()) => new Date(d).toISOString();

export const getIntegrationErrors = () => read(ERR_KEY, []);

/** Log an integration error and open an IT task for it (INT-04). */
export function integrationError({ system, operation, error, ref = {} }) {
  const e = { id: `IE-${Date.now().toString(36)}`, at: iso(), system, operation, error, ref, status: 'Open' };
  write(ERR_KEY, [e, ...getIntegrationErrors()].slice(0, 300));
  createTask({ type: 'integration-error', ref: { kind: 'integration', id: e.id, name: `${system} · ${operation}` }, note: error });
  addLog({ type: 'error', action: 'Integration error', details: '{system} · {op}: {err}', vars: { system, op: operation, err: error } });
  return e;
}
export function resolveIntegrationError(id) {
  write(ERR_KEY, getIntegrationErrors().map((e) => (e.id === id ? { ...e, status: 'Resolved', resolvedAt: iso() } : e)));
}

/**
 * Read the customer's document count from the access point (demo: a few new documents since the last
 * reading). Sent documents only; received documents never count (BR-03).
 */
export async function syncUsage(userId, { manual = false, fail: forceFail = false } = {}) {
  if (LIVE) { const before = getUserById(userId)?.subscription?.ledger?.sentTotal || 0; await live.reloadAll(); return { newDocs: (getUserById(userId)?.subscription?.ledger?.sentTotal || 0) - before }; }
  await delay(manual ? 800 : 0);
  const u = getUserById(userId);
  const s = u?.subscription;
  if (!s?.ledger || !isActive(u)) return null;
  if (forceFail) {
    integrationError({ system: 'Access point', operation: 'Usage reading', error: 'HTTP 503 from usage endpoint (simulated)', ref: { kind: 'company', id: userId, name: u.company?.name } });
    throw fail('The usage reading failed. Our IT team was notified.');
  }
  const mins = (Date.now() - new Date(s.ledger.lastSync || 0).getTime()) / 60000;
  const newDocs = Math.min(40, Math.max(0, Math.round(mins / 60 * (2 + Math.random() * 4))));
  const ledger = { ...consume(s.ledger, newDocs), lastSync: iso() };
  updateUser(userId, { subscription: withLegacy({ ...s, ledger }), usageHistory: logUsage(u.usageHistory, newDocs) });
  usageAlerts(userId);
  return { newDocs, at: ledger.lastSync };
}

/** Messages at 80% and 100% of the allowance, once each per period (BIL-05, NTF-02). */
export function usageAlerts(userId) {
  const u = getUserById(userId);
  const s = usageSummary(u?.subscription);
  if (!s || !s.allowance) return;
  const key = s.pct >= 1 ? 'usage100' : s.pct >= 0.8 ? 'usage80' : null;
  if (key) sendTemplate(key, { userId }, { price: formatMoney(s.overage.price), dedupe: `${key}-${s.periodStart.slice(0, 10)}` }, { level: 'warning', link: 'usage' });
}

/** Hourly job, started by services/jobs.js. */
export function syncAllUsage() {
  const every = Number(getPlatform().durations.usageSyncMinutes) || 60;
  getUsers().forEach((u) => {
    const l = u.subscription?.ledger;
    if (l && isActive(u) && (Date.now() - new Date(l.lastSync || 0).getTime()) / 60000 >= every) syncUsage(u.id).catch(() => {});
  });
}

// ---------- Reconciliation with the access point's invoice (RPT-02) ----------
export const getReconciliations = () => read(RECON_KEY, {});

const monthRange = (m) => [`${m}-01`, `${m}-31`];
/** Documents we counted for a customer in a month. */
export const ourCount = (u, month) => usageBetween(u, ...monthRange(month));

const pick = (r, names) => { const k = Object.keys(r).find((x) => names.includes(x.trim().toLowerCase())); return k ? r[k] : undefined; };
/** Reads the rows of the access point's file: TIN (or company), documents, linked (yes/no). */
export function parsePartnerRows(raw) {
  const rows = raw.map((r) => ({
    tin: String(pick(r, ['tin', 'الرقم الضريبي']) ?? '').replace(/\D/g, ''),
    company: String(pick(r, ['company', 'customer', 'name', 'المنشأة', 'العميل']) ?? '').trim(),
    docs: Number(pick(r, ['documents', 'docs', 'sent', 'count', 'المستندات'])),
    linked: (() => { const v = pick(r, ['linked', 'مربوط']); return v === undefined || v === '' ? null : /^(yes|true|1|linked|نعم)$/i.test(String(v).trim()); })(),
  })).filter((r) => r.tin || r.company);
  if (!rows.length) throw fail('The file has no rows. Use the columns TIN, Company, Documents and Linked.');
  const bad = rows.findIndex((r) => !Number.isFinite(r.docs) || r.docs < 0);
  if (bad >= 0) throw fail('Row {n}: the number of documents is not valid.', { n: bad + 2 });
  return rows;
}

/**
 * Import the access point's monthly invoice and compare it customer by customer: documents and linking status.
 * `file` = { rows, number, amount } from the uploaded file. Without a file, demo figures are built from our own.
 * Every difference gets a status and a task.
 */
export function importPartnerInvoice(month, { perDocCost = 0.35, file = null } = {}) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw fail('Choose a month.');
  const users = getUsers().filter((u) => u.subscription?.ledger);
  const left = file ? [...file.rows] : [];
  const line = (u, theirs, theirLinked) => {
    const ours = ourCount(u, month);
    const linkedOurs = u.linking?.status === 'Linked';
    const linkDiff = theirLinked !== null && theirLinked !== linkedOurs;
    return { customerId: u.id, company: u.company?.name || u.fullName, ours, theirs, diff: theirs - ours, linkedOurs, linkedTheirs: theirLinked, status: theirs === ours && !linkDiff ? 'Matched' : 'Difference', note: '' };
  };
  const rows = users.map((u, i) => {
    if (!file) { const ours = ourCount(u, month); return line(u, Math.max(0, ours + (i % 4 === 1 ? 3 : i % 7 === 3 ? -2 : 0)), u.linking?.status === 'Linked'); }
    const k = left.findIndex((r) => (r.tin && r.tin === u.company?.tin) || (!r.tin && r.company.toLowerCase() === String(u.company?.name || '').toLowerCase()));
    const hit = k >= 0 ? left.splice(k, 1)[0] : null;
    return line(u, hit ? hit.docs : 0, hit ? hit.linked : null);
  }).filter((r) => r.ours || r.theirs || r.status === 'Difference');
  // In their file but not one of our customers.
  left.forEach((r, i) => rows.push({ customerId: `unknown-${r.tin || i}`, company: `${r.company || '—'}${r.tin ? ` (${r.tin})` : ''}`, ours: 0, theirs: r.docs, diff: r.docs, linkedOurs: false, linkedTheirs: r.linked, status: 'Difference', note: '' }));
  const docs = rows.reduce((s, r) => s + r.theirs, 0);
  const amount = file && Number(file.amount) > 0 ? Number(file.amount) : +(docs * perDocCost).toFixed(2);
  const rec = { month, importedAt: iso(), demo: !file, partnerInvoice: { number: file?.number || `DEMO-${month.replace('-', '')}`, docs, perDocCost: docs ? +(amount / docs).toFixed(4) : 0, amount }, rows, closed: false };
  write(RECON_KEY, { ...getReconciliations(), [month]: rec });
  rows.forEach((r) => {
    const id = `${month}:${r.customerId}`;
    if (r.status === 'Difference') createTask({ type: 'reconciliation-diff', ref: { kind: 'recon', id, name: `${month} · ${r.company}` }, note: `Ours ${r.ours} · access point ${r.theirs}` });
    else completeTasksFor(id, ['reconciliation-diff']);
  });
  return rec;
}

export function resolveDifference(month, customerId, note) {
  if (!note?.trim()) throw fail('Explain how the difference was resolved.');
  if (LIVE) { const row = getReconciliations()[month]?.rows.find((r) => r.customerId === customerId); return live.resolveRow(row?.id, note); }
  const all = getReconciliations();
  const rec = all[month];
  write(RECON_KEY, { ...all, [month]: { ...rec, rows: rec.rows.map((r) => (r.customerId === customerId ? { ...r, status: 'Resolved', note, resolvedAt: iso() } : r)) } });
  completeTasksFor(`${month}:${customerId}`, ['reconciliation-diff']);
}
