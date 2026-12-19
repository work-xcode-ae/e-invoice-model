// Reports for the customer (RPT-06): monthly usage, usage log and billing history, with print, PDF, Excel and CSV.
import { useState } from 'react';
import { useLang } from '../../i18n/LanguageContext';
import { useDbVersion } from '../../hooks/useDb';
import { DateRangeFilter, rangeText } from '../../components/AdminCharts';
import ApiReport, { TableView } from '../../components/ApiReport';
import { DATE_PRESETS, dayStr, rangeKey } from '../../services/reports';
import { docsOf } from '../../services/modelDocs';
import { useAuth } from '../../context/AuthContext';
import { LIVE } from '../../services/http';

const REPORTS = [['usage-months', 'Monthly usage', 'Documents sent each month'], ['usage-days', 'Usage log', 'Documents sent each day'], ['billing', 'Billing history', 'Every invoice and credit note from Model']];

/** The same tables from the sample data. */
function sample(user, id, { from, to }) {
  const inside = (d) => d >= from && d <= to;
  if (id === 'billing') {
    return {
      columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'number', label: 'Document', type: 'text' }, { key: 'type', label: 'Type', type: 'text' }, { key: 'net', label: 'Net', type: 'money' }, { key: 'vat', label: 'VAT', type: 'money' }, { key: 'total', label: 'Total', type: 'money' }, { key: 'status', label: 'Status', type: 'text' }, { key: 'method', label: 'Payment', type: 'text' }],
      rows: docsOf(user.id).filter((d) => inside(d.date.slice(0, 10))).map((d) => { const s = d.type === 'Credit note' ? -1 : 1; return { date: d.date, number: d.id, type: s < 0 ? 'Credit note' : d.kind, net: s * d.subtotal, vat: s * d.vat, total: s * d.total, status: d.status, method: d.paymentMethod }; }),
    };
  }
  const days = Object.entries(user.usageHistory || {}).filter(([d]) => inside(d)).sort((a, b) => b[0].localeCompare(a[0]));
  if (id === 'usage-days') return { columns: [{ key: 'day', label: 'Day', type: 'date' }, { key: 'tin', label: 'TIN', type: 'text' }, { key: 'documents', label: 'Documents', type: 'number' }], rows: days.map(([day, n]) => ({ day, tin: user.company?.tin || '', documents: n })) };
  const months = {};
  days.forEach(([d, n]) => { const m = d.slice(0, 7); months[m] = months[m] || { month: m, documents: 0, days: 0 }; months[m].documents += n; if (n) months[m].days += 1; });
  return { columns: [{ key: 'month', label: 'Month', type: 'text' }, { key: 'documents', label: 'Documents', type: 'number' }, { key: 'days', label: 'Days with documents', type: 'number', total: false }], rows: Object.values(months) };
}

const lastYear = () => { const n = new Date(); return { from: dayStr(new Date(n.getFullYear() - 1, n.getMonth(), n.getDate())), to: dayStr(n) }; };

export default function MyReports({ user }) {
  const { t, locale } = useLang();
  const { can } = useAuth();
  useDbVersion();
  const list = REPORTS.filter(([id]) => id !== 'billing' || can('modelInvoices'));
  const [id, setId] = useState('usage-months');
  const [range, setRange] = useState(lastYear);
  const [, title] = list.find(([k]) => k === id);
  const label = rangeText(range, locale);
  const name = (user.company?.name || 'company').replace(/[^\p{L}\p{N}]+/gu, '-');
  const props = { title: `${t(title)} · ${user.company?.name || ''}`, fileName: `${name}-${id}-${rangeKey(range)}`, toolbar: <DateRangeFilter value={range} onChange={setRange} presets={DATE_PRESETS} /> };
  return (
    <div className="card">
      <div className="card-head"><div><h3>{t('Reports')}</h3><small>{label}</small></div></div>
      <div className="subtabs mb-2">{list.map(([k, l, d]) => <button key={k} className={k === id ? 'on' : ''} title={t(d)} onClick={() => setId(k)}>{t(l)}</button>)}</div>
      {LIVE ? <ApiReport path={`my-reports/${id}?from=${range.from}&to=${range.to}`} {...props} /> : <TableView key={`${id}${rangeKey(range)}`} table={{ ...sample(user, id, range), subtitle: label }} {...props} />}
    </div>
  );
}
