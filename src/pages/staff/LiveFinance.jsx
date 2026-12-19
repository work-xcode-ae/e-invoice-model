// Finance and management reports from the API (RPT-01 … RPT-06, INV-09). Each role sees the reports of the BRD 4.1 matrix.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Lock, Unlock, Upload, CheckCircle2, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLang, errText } from '../../i18n/LanguageContext';
import { useDbVersion } from '../../hooks/useDb';
import { PageTitle } from '../admin/Admin';
import ApiReport from '../../components/ApiReport';
import { DateRangeFilter, rangeText } from '../../components/AdminCharts';
import { DATE_PRESETS, rangeKey, thisMonth } from '../../services/reports';
import { getReconciliations, resolveDifference } from '../../services/integration';
import { formatMoney } from '../../data/packages';
import { fmtDate, fmtDateTime } from '../../utils/format';
import * as live from '../../services/live';

const MONTH = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
// id → label, period: month | range | none
export const REPORTS = {
  revenue: ['Monthly revenue', 'month'], journal: ['Journal entries', 'month'], vat: ['VAT payable', 'range'], aging: ['Debt aging', 'none'], discounts: ['Discounts granted', 'range'], reconciliation: ['Reconciliation', 'month'], subscribers: ['Subscribers', 'none'], usage: ['Documents per customer', 'range'],
  success: ['Success rates', 'range'], leads: ['Leads by source', 'range'], kpis: ['Staff performance', 'range'], expiring: ['Expiring documents', 'none'], stages: ['Stage changes', 'range'], 'partner-errors': ['Integration failures', 'range'],
};
const PROFIT = { sales: ['Sales and payments', 'range'], pl: ['Profit and loss', 'range'], companies: ['Companies and balances', 'none'], packages: ['Packages', 'range'], support: ['Support tickets', 'range'] };

export default function LiveFinance({ profit = false }) {
  const { t, locale } = useLang();
  const { staffCan } = useAuth();
  useDbVersion();
  const mine = live.res('admin/reports', 5 * 60000);
  const all = profit ? Object.entries(PROFIT) : (mine || []).filter((id) => REPORTS[id] && id !== 'reconciliation').map((id) => [id, REPORTS[id]]);
  const tabs = [...all, ...(!profit && staffCan('bank', 'act') ? [['recon', REPORTS.reconciliation]] : [])];
  const [params, setParams] = useSearchParams();
  const id = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  const [month, setMonth] = useState(MONTH);
  const [range, setRange] = useState(thisMonth);
  if (!tabs.length) return <><PageTitle title="Finance and management reports" /><p className="muted">{t(mine ? 'No reports for your role.' : 'Loading…')}</p></>;
  const [label, period] = tabs.find(([k]) => k === id)[1];
  const q = period === 'month' ? `?month=${month}` : period === 'range' ? `?from=${range.from}&to=${range.to}` : '';
  const tool = period === 'month' ? <input className="input input-sm" type="month" dir="ltr" aria-label={t('Month')} style={{ maxWidth: 170 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /> : period === 'range' ? <DateRangeFilter value={range} onChange={setRange} presets={DATE_PRESETS} /> : null;
  return (
    <>
      <PageTitle title={profit ? 'Sales reports' : 'Finance and management reports'} sub="Pick a report, search it, then print it or export it as PDF, Excel or CSV." />
      <div className="subtabs mb-2">{tabs.map(([k, [l]]) => <button key={k} className={k === id ? 'on' : ''} onClick={() => setParams({ tab: k })}>{t(l)}</button>)}</div>
      {id === 'recon' ? <Recon /> : (
        <div className="card">
          <div className="card-head"><div><h3>{t(label)}</h3><small>{period === 'month' ? month : period === 'range' ? rangeText(range, locale) : t('Current status')}</small></div></div>
          {id === 'revenue' && staffCan('bank', 'act') && <MonthBar month={month} />}
          <ApiReport path={`admin/reports/${id}${q}`} title={t(label)} fileName={`${id}-${period === 'month' ? month : period === 'range' ? rangeKey(range) : MONTH()}`} toolbar={tool} />
        </div>
      )}
    </>
  );
}

/** Totals of the month and closing it (INV-09). Only the Super Admin opens a closed month again. */
function MonthBar({ month }) {
  const { t, locale } = useLang();
  const { staffCan } = useAuth();
  const r = live.res(`admin/revenue/${month}`);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [ask, setAsk] = useState('');
  const [note, setNote] = useState('');
  const run = async (fn) => { setBusy(true); setErr(null); try { await fn(); setAsk(''); setNote(''); } catch (e) { setErr(e); } finally { setBusy(false); } };
  if (!r) return null;
  return (
    <div className="mb-2">
      <div className="kv-grid">
        {[['Net invoiced (excl. VAT)', r.net], ['VAT for the month', r.vat], ['Recognised revenue', r.recognised], ['Deferred revenue balance (annual plans)', r.deferredBalance]].map(([l, v]) => <div key={l}><span>{t(l)}</span><b dir="ltr">{formatMoney(Number(v).toFixed(2))}</b></div>)}
      </div>
      <div className="flex gap-1 items-center wrap mt-1">
        {r.closedAt ? <span className="badge gray"><Lock size={12} /> {t('Closed by {by} on {date}', { by: r.closedBy, date: fmtDate(r.closedAt, locale) })}</span>
          : month < MONTH() && !ask && <button className="btn btn-primary btn-sm" onClick={() => setAsk('close')}><Lock size={14} /> {t('Close the month')}</button>}
        {r.closedAt && staffCan('packages', 'act') && !ask && <button className="btn btn-outline btn-sm" onClick={() => setAsk('open')}><Unlock size={14} /> {t('Open the month again')}</button>}
        {ask === 'close' && <><span>{t('After closing, the figures of {m} are fixed and no document with a date in it can be issued.', { m: month })}</span><button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => live.closeMonth(month))}>{t('Confirm')}</button></>}
        {ask === 'open' && <><input className="input input-sm" style={{ maxWidth: 260 }} placeholder={t('Reason')} value={note} onChange={(e) => setNote(e.target.value)} /><button className="btn btn-primary btn-sm" disabled={busy || !note.trim()} onClick={() => run(() => live.reopenMonth(month, note))}>{t('Confirm')}</button></>}
        {ask && <button className="btn btn-outline btn-sm" onClick={() => setAsk('')}>{t('Cancel')}</button>}
      </div>
      {err && <div className="alert error mt-1">{errText(t, err)}</div>}
    </div>
  );
}

function Recon() {
  const { t, locale } = useLang();
  useDbVersion();
  const [f, setF] = useState({ month: (() => { const d = new Date(); d.setDate(0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })(), number: '', amount: '' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState(null);
  const [notes, setNotes] = useState({});
  const all = getReconciliations();
  const months = Object.keys(all).sort().reverse();
  const [open, setOpen] = useState('');
  const rec = all[open] || all[months[0]];
  const run = async (key, fn) => { setBusy(key); setErr(null); try { await fn(); return true; } catch (e) { setErr(e); return false; } finally { setBusy(''); } };
  const send = async () => { if (await run('up', () => live.reconcile(f.month, file, { partnerInvoice: f.number, amount: f.amount }))) { setOpen(f.month); setFile(null); } };
  return (
    <>
      <div className="card mb-2">
        <h3>{t('Invoice of the access point')}</h3>
        <p className="muted" style={{ fontSize: 13 }}>{t('Excel or CSV with the columns TIN, Name, Documents and Linked (yes or no). Each difference opens a task for Finance.')}</p>
        <div className="form-grid">
          <div className="field"><label>{t('Month')}</label><input className="input" type="month" dir="ltr" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></div>
          <div className="field"><label>{t('Invoice number')}</label><input className="input" dir="ltr" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></div>
          <div className="field"><label>{t('Amount')}</label><input className="input" type="number" dir="ltr" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div className="field"><label>{t('File')}</label><label className="btn btn-outline btn-sm" style={{ width: 'fit-content' }}><Upload size={14} /> {file ? file.name : t('Choose file')}<input type="file" hidden accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files[0] || null)} /></label></div>
        </div>
        {err && <div className="alert error mt-1">{errText(t, err)}</div>}
        <button className="btn btn-primary btn-sm mt-1" disabled={!file || !f.month || busy === 'up'} onClick={send}>{busy === 'up' ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />} {t('Compare')}</button>
      </div>
      {rec && (
        <div className="card">
          <div className="flex between items-center wrap gap-1 mb-2"><h3 className="mb-0">{rec.month} · {rec.partnerInvoice.number}</h3><select className="input input-sm" style={{ maxWidth: 160 }} aria-label={t('Month')} value={rec.month} onChange={(e) => setOpen(e.target.value)}>{months.map((m) => <option key={m}>{m}</option>)}</select></div>
          <p className="muted" style={{ fontSize: 13 }}>{t('{n} documents · {a} · imported {d}', { n: rec.partnerInvoice.docs, a: formatMoney(rec.partnerInvoice.amount), d: fmtDateTime(rec.importedAt, locale) })}</p>
          <div className="table-wrap"><table>
            <thead><tr><th>{t('Company')}</th><th>{t('Our count')}</th><th>{t('Access point')}</th><th>{t('Difference')}</th><th>{t('Linked')}</th><th>{t('Status')}</th><th /></tr></thead>
            <tbody>{rec.rows.map((r) => <tr key={r.id}><td><b>{r.company}</b></td><td>{r.ours}</td><td>{r.theirs}</td><td className={r.diff ? 'text-danger' : ''} dir="ltr">{r.diff}</td><td>{t(r.linkedOurs ? 'Yes' : 'No')} / {r.linkedTheirs === null ? '—' : t(r.linkedTheirs ? 'Yes' : 'No')}</td><td><span className={`badge ${r.status === 'Difference' ? 'red' : 'green'}`}>{t(r.status)}</span>{r.note && <small className="muted" style={{ display: 'block' }}>{r.note}</small>}</td>
              <td>{r.status === 'Difference' && <div className="flex gap-1"><input className="input input-sm" placeholder={t('How was it resolved?')} value={notes[r.id] || ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} /><button className="btn btn-outline btn-sm" disabled={busy === r.id} onClick={() => run(r.id, () => resolveDifference(rec.month, r.customerId, notes[r.id]))}>{t('Resolve')}</button></div>}</td></tr>)}</tbody>
          </table></div>
        </div>
      )}
    </>
  );
}
