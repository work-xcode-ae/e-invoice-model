// Sales, profit and overview from the API, in the shape the charts use.
import { res, stats } from './live';
import { monthOf } from '../utils/day';

const EMPTY = { gross: 0, vat: 0, revenueWithoutVat: 0, refunds: 0, deliveryCost: 0, delivered: 0, gatewayFees: 0, fixedCosts: 0, profit: 0, margin: 0, mrr: 0, arr: 0, activeSubscriptions: 0, arpa: 0, newSubscriptions: 0, churned: 0, series: [], byType: {}, byPackage: [], topCompanies: [], renewals30: [], expectedRenewals: 0, unit: 'day' };
const dateOf = (key) => (/^\d{4}-\d{2}$/.test(key) ? `${key}-01` : key);
const point = (x) => ({ key: x.key, date: new Date(dateOf(x.key)), parts: { New: x.new, Renewal: x.renewal, Upgrade: x.upgrade, 'Add-on': x.other, Refund: x.refund }, revenue: x.revenueWithoutVat });
const company = (c) => ({ userId: c.companyId, company: c.company, packageName: c.packageName || '', endDate: c.endDate, limit: c.limit, used: c.used, usedPct: c.usedPct, status: c.status, leftPct: Math.max(0, 100 - c.usedPct), left: c.left, expected: c.mrr, rangeRevenue: c.revenue });

function month(s0, payments, finance, types) {
  const s = s0 || EMPTY;
  const count = s.payments ?? payments.filter((p) => p.total > 0).length;
  return {
    unit: s.unit, gross: s.gross, refunds: s.refunds, vat: s.vat, revenueExVat: s.revenueWithoutVat, refundsExVat: s.refunds, deliveryCost: s.deliveryCost, delivered: s.delivered, gatewayFees: s.gatewayFees, fixedCosts: s.fixedCosts, profit: s.profit, margin: s.margin, trend: s.trendPct ?? null,
    mrr: s.mrr, arr: s.arr, active: s.activeSubscriptions, arpa: s.arpa, newCustomers: s.newSubscriptions, churned: s.churned, series: s.series.map(point), profitSeries: s.series.map(point), count, payments, finance,
    byType: types.map((t) => ({ ...t, value: s.byType[t.id === 'Add-on' ? 'Other' : t.id] || 0, count: payments.filter((p) => p.type === (t.id === 'Add-on' ? 'Other' : t.id)).length })),
    byPackage: s.byPackage.map((p) => ({ id: p.id, name: p.name, price: p.price, revenue: p.sales, active: p.active, expired: p.expired, mrr: p.mrr })), top: s.topCompanies.map(company), renewals: s.renewals30.map(company), expected30: s.expectedRenewals, loading: !s0,
  };
}

const payment = (p) => ({ date: p.date, id: p.id, userId: '', company: p.company, type: p.type, packageName: p.package || '', net: p.net, vat: p.vat, total: p.total, status: p.status });
export function sales({ from, to }, finance, types) {
  const q = `from=${from}&to=${to}`;
  return month(res(`admin/sales?${q}`), (res(`admin/reports/sales?${q}`)?.rows || []).map(payment), finance, types);
}
export function overview(finance, types, months) {
  const o = res('admin/overview');
  const m = month(o?.month, [], finance, types);
  return {
    companies: o?.companies || 0, active: o?.activeCompanies || 0, newThisMonth: o?.newThisMonth || 0, passedToday: o?.passedToday || 0, failedToday: o?.failedToday || 0, pending: o?.pendingSync || 0, pendingByStatus: Object.entries(o?.pendingByStatus || {}).map(([label, value]) => ({ label, value })),
    failed: o?.failed || 0, oldestPending: o?.oldestPending ? { createdAt: o.oldestPending } : null, month: m, packages: (o?.packages || []).map((p) => ({ id: p.id, name: p.name, price: p.price, active: p.active, expired: p.expired, mrr: p.mrr, revenue: p.sales })),
    balances: (o?.lowestBalances || []).map(company), lowBalance: o?.lowBalance || 0, expiringSoon: m.renewals.length, yearly: (o?.last12Months || []).map(point), newSeries: months.map((x) => ({ ...x, value: stats().filter((c) => monthOf(new Date(c.createdAt)) === x.key).length })), loading: !o,
  };
}
