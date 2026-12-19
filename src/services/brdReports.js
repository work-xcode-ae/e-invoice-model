// Management reports that read the subscription data (RPT-05): subscribers, usage and success rates.
import { getUsers } from './api';
import { stageOf, isActive, getLinkLog } from './lifecycle';
import { usageBetween, usageSummary } from './usage';
import { getModelDocs } from './modelDocs';
import { getPackage } from '../data/packages';

const customers = () => getUsers().filter((u) => u.role !== 'SuperAdmin');
const day = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const asDay = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : day(d)); // a range already holds local days
const bounds = (r) => [asDay(r.from), asDay(r.to)];
const pct = (ok, all) => (all ? (ok / all) * 100 : null);

/** Every subscriber with stage, package and monthly value. */
export function subscribers() {
  return customers().map((u) => {
    const s = u.subscription;
    const mrr = !s || !isActive(u) ? 0 : Number(s.months) === 12 ? Number(s.priceAnnual || 0) / 12 : Number(s.priceMonthly || 0);
    return { key: u.id, company: u.company?.name || u.fullName, tin: u.company?.tin || '', trn: u.company?.trn || '', emirate: u.company?.emirate || '', stage: stageOf(u), packageName: s?.packageName || '', billing: s?.billing || '', activatedAt: s?.activatedAt || '', endDate: s?.ledger ? s.endDate : '', linked: u.linking?.status === 'Linked' ? 'Yes' : 'No', mrr: +mrr.toFixed(2) };
  });
}

/** Documents sent per customer in the period, the biggest users first. */
export function usageRanking(range) {
  const [a, b] = bounds(range);
  const rows = customers().filter((u) => u.subscription).map((u) => {
    const s = usageSummary(u.subscription);
    return { key: u.id, company: u.company?.name || u.fullName, packageName: u.subscription.packageName, quota: Number(u.subscription.customQuota ?? getPackage(u.subscription.packageId)?.transactions ?? 0), docs: usageBetween(u, a, b), overage: s?.overage.count || 0, overageAmount: s?.overage.amount || 0 };
  }).sort((x, y) => y.docs - x.docs);
  const total = rows.reduce((s, r) => s + r.docs, 0);
  return rows.map((r, i) => ({ ...r, rank: i + 1, share: pct(r.docs, total) || 0 }));
}

/** Success and failure of linking, and of sending Model's own e-invoices. */
export function successRates(range) {
  const [a, b] = bounds(range);
  const inside = (d) => { const x = day(d); return x >= a && x <= b; };
  const link = getLinkLog().filter((x) => inside(x.at));
  const docs = getModelDocs().filter((d) => inside(d.date) && ['Sent', 'Rejected'].includes(d.einvoice?.status));
  const row = (key, label, ok, all, reasons) => ({ key, label, total: all, ok, failed: all - ok, rate: pct(ok, all), reason: Object.entries(reasons).sort((x, y) => y[1] - x[1])[0]?.[0] || '' });
  const count = (list, f) => list.reduce((m, x) => { const r = f(x); return r ? { ...m, [r]: (m[r] || 0) + 1 } : m; }, {});
  return [
    row('link', 'Linking through EmaraTax', link.filter((x) => x.ok).length, link.length, count(link, (x) => (x.ok ? '' : x.error))),
    row('send', 'Sending Model e-invoices', docs.filter((d) => d.einvoice.status === 'Sent').length, docs.length, count(docs, (d) => d.einvoice.error)),
  ];
}
