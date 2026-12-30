// Integrations for IT (INT-01 … INT-04): access point, email, usage readings, scheduled jobs and failures. Keys stay on the server.
import { useState } from 'react';
import { RefreshCcw, Loader2, Upload, CheckCircle2, Plug } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLang, errText } from '../../i18n/LanguageContext';
import { useDbVersion } from '../../hooks/useDb';
import { PageTitle } from '../admin/Admin';
import { allDocsWithCompany } from '../../services/modelDocs';
import { fmtDateTime } from '../../utils/format';
import * as live from '../../services/live';
import EmailSettings from './EmailSettings';

const FIELDS = [['environment', 'Environment', ['test', 'production']], ['mode', 'Mode', ['Simulation', 'Live']], ['accountRegNo', 'Model account number'], ['partnerRegNo', 'Partner account number (later phase)'], ['linkCheckHours', 'Read the links every (hours)', 'number']];

const JOBS = {
  settings: 'Apply scheduled changes', trials: 'End trials', renewals: 'Renew subscriptions', grace: 'Grace period and suspension', reminders: 'Reminders', checkouts: 'Check unfinished payments', expiry: 'Expiring documents',
  escalations: 'Escalate late tasks', 'e-invoices': "Send Model's e-invoices", email: 'Send emails', 'mail-secret': 'Check the email secret', usage: 'Read usage', linking: 'Check links',
};

export default function LiveIntegrations() {
  const { t, locale } = useLang();
  const { staffCan } = useAuth();
  useDbVersion();
  const edit = staffCan('integrations', 'act');
  const saved = live.res('admin/integrations/access-point');
  const status = live.res('admin/sync/status', 30000);
  const jobs = live.res('admin/settings/jobs', 30000) || [];
  const events = live.res('admin/integrations/events?payload=false&PageSize=50')?.items || [];
  const fails = live.logs({ type: 'Error' });
  const rejected = allDocsWithCompany().filter((d) => d.einvoice?.status === 'Rejected');
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState(null);
  const [msg, setMsg] = useState(null);
  const f = draft || saved;
  const run = async (key, fn, done) => { setBusy(key); setErr(null); setMsg(null); try { const r = await fn(); setMsg(done(r)); return true; } catch (e) { setErr(e); return false; } finally { setBusy(''); } };
  const save = async () => { if (await run('save', () => live.saveAccessPoint(f), () => ({ key: 'Saved' }))) setDraft(null); };
  return (
    <>
      <PageTitle title="Integrations" sub="Connection to the access point, readings, scheduled jobs and failures." />
      {err && <div className="alert error mb-2">{errText(t, err)}</div>}
      {msg && <div className={`alert ${msg.bad ? 'warn' : 'success'} mb-2`}><CheckCircle2 size={16} /> {t(msg.key, msg.vars)}</div>}
      <div className="dash-grid">
        <div className="card">
          <h3><Plug size={18} /> {t('Access point')}</h3>
          {!f ? <p className="muted">{t('Loading…')}</p> : (
            <div className="form-grid">{FIELDS.map(([k, l, type]) => (
              <div className="field" key={k}><label htmlFor={`ap-${k}`}>{t(l)}</label>
                {Array.isArray(type) ? <select id={`ap-${k}`} className="input" disabled={!edit} value={f[k]} onChange={(e) => setDraft({ ...f, [k]: e.target.value })}>{type.map((x) => <option key={x} value={x}>{t(x)}</option>)}</select>
                  : <input id={`ap-${k}`} className="input" dir="ltr" type={type || 'text'} disabled={!edit} value={f[k] ?? ''} onChange={(e) => setDraft({ ...f, [k]: type === 'number' ? Number(e.target.value) : e.target.value })} />}
              </div>
            ))}</div>
          )}
          <p className="muted mt-1" style={{ fontSize: 13 }}>{t('Key on the server: {a} · webhook secret: {b}. Keys are set in the secrets of the server, never here.', { a: t(status?.apiKeyConfigured ? 'set' : 'not set'), b: t(status?.webhookSecretConfigured ? 'set' : 'not set') })}</p>
          {edit && <div className="flex gap-1 wrap"><button className="btn btn-primary btn-sm" disabled={!draft || busy === 'save'} onClick={save}>{t('Save')}</button><button className="btn btn-outline btn-sm" disabled={busy === 'test'} onClick={() => run('test', live.testAccessPoint, (r) => ({ key: r.message, bad: !r.ok }))}>{busy === 'test' ? <Loader2 size={14} className="spin" /> : <RefreshCcw size={14} />} {t('Test the connection')}</button></div>}
        </div>
        <EmailSettings edit={staffCan('integrations|staff', 'act')} />
        <div className="card">
          <h3>{t('Usage readings')}</h3>
          <p className="muted" style={{ fontSize: 14 }}>{t('File from the access point with the columns TIN, Date and Documents (total of the day). Reading the same file twice does no harm.')}</p>
          {staffCan('integrations|bank', 'act') && <label className="btn btn-primary btn-sm" style={{ width: 'fit-content' }}>{busy === 'use' ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} {t('Read a file')}<input type="file" hidden accept=".xlsx,.csv" onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; if (file) run('use', () => live.importUsage(file), (r) => ({ key: '{n} customer(s) updated, {d} new document(s). {s}', vars: { n: r.updated, d: r.newDocuments, s: r.skipped.join(' · ') }, bad: r.skipped.length > 0 })); }} /></label>}
        </div>
      </div>
      <div className="card mt-2">
        <div className="flex between items-center mb-1"><h3 className="mb-0">{t('Scheduled jobs')}</h3>{edit && <button className="btn btn-outline btn-sm" disabled={busy === 'jobs'} onClick={() => run('jobs', live.runJobs, () => ({ key: 'Every job ran.' }))}>{busy === 'jobs' ? <Loader2 size={14} className="spin" /> : <RefreshCcw size={14} />} {t('Run now')}</button>}</div>
        <div className="table-wrap"><table><thead><tr><th>{t('Job')}</th><th>{t('Every')}</th><th>{t('Last run')}</th><th>{t('Error')}</th></tr></thead>
          <tbody>{jobs.map((j) => <tr key={j.name}><td><b>{t(JOBS[j.name] || j.name)}</b></td><td>{t('{n} min', { n: j.everyMinutes })}</td><td>{j.lastRunAt ? fmtDateTime(j.lastRunAt, locale) : '—'}</td><td className="text-danger">{j.lastError || ''}</td></tr>)}</tbody></table></div>
      </div>
      <div className="card mt-2">
        <h3>{t('Model e-invoices rejected')}</h3>
        <div className="table-wrap"><table><thead><tr><th>{t('Document')}</th><th>{t('Customer')}</th><th>{t('Error')}</th><th /></tr></thead>
          <tbody>{rejected.map((d) => <tr key={d.id}><td dir="ltr">{d.id}</td><td>{d.company}</td><td className="muted">{d.einvoice.error}</td><td>{edit && <button className="btn btn-outline btn-sm" disabled={busy === d.id} onClick={() => run(d.id, () => live.resendEInvoices([d.id]), () => ({ key: '{id} was sent again.', vars: { id: d.id } }))}><RefreshCcw size={14} /> {t('Resend')}</button>}</td></tr>)}
            {!rejected.length && <tr><td colSpan="4" className="muted center">{t('None.')}</td></tr>}</tbody></table></div>
      </div>
      <div className="card mt-2">
        <h3>{t('Failures in the last 30 days')}</h3>
        <div className="table-wrap"><table><thead><tr><th>{t('Time')}</th><th>{t('Operation')}</th><th>{t('Error')}</th></tr></thead>
          <tbody>{fails.slice(0, 50).map((l) => <tr key={l.id}><td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(l.at, locale)}</td><td>{l.action}</td><td className="muted" dir="auto">{t(l.details, l.vars)}</td></tr>)}
            {!fails.length && <tr><td colSpan="3" className="muted center">{t('None.')}</td></tr>}</tbody></table></div>
      </div>
      <div className="card mt-2">
        <h3>{t('Events received')}</h3>
        <div className="table-wrap"><table><thead><tr><th>{t('Time')}</th><th>{t('Event')}</th><th>{t('Result')}</th></tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}><td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(e.receivedAt, locale)}</td><td dir="ltr" style={{ textAlign: 'start' }}>{e.type}</td><td className={e.error ? 'text-danger' : ''}>{e.error || t('Done')}</td></tr>)}
            {!events.length && <tr><td colSpan="3" className="muted center">{t('None.')}</td></tr>}</tbody></table></div>
      </div>
    </>
  );
}
