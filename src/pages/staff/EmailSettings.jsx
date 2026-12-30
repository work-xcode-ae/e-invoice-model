// Microsoft 365 mailbox that sends codes, invitations and invoices. The secret goes to the server once and never comes back.
import { useState } from 'react';
import { Mail, Loader2, Send, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useLang, errText } from '../../i18n/LanguageContext';
import { fmtDate } from '../../utils/format';
import * as live from '../../services/live';

const FIELDS = [['tenantId', 'Tenant ID'], ['clientId', 'Client ID'], ['from', 'Send from', 'email']];
const daysTo = (d) => Math.ceil((new Date(d) - Date.now()) / 86400000);

export default function EmailSettings({ edit }) {
  const { t, locale } = useLang();
  const saved = live.res('admin/integrations/email');
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState(null);
  const [sentTo, setSentTo] = useState('');
  const f = draft || (saved && { ...saved, secret: '' });
  const set = (k) => (e) => setDraft({ ...f, [k]: e.target.value });
  const run = async (key, fn) => { setBusy(key); setErr(null); setSentTo(''); try { const r = await fn(); setSentTo(r.to); setDraft(null); } catch (e) { setErr(e); } finally { setBusy(''); } };
  const save = (e) => { e.preventDefault(); run('save', () => live.saveEmailSettings(f)); };
  const left = saved?.secretSaved && saved.secretExpires ? daysTo(saved.secretExpires) : null;
  return (
    <form className="card" onSubmit={save} autoComplete="off">
      <h3><Mail size={18} /> {t('Email (Microsoft 365)')}</h3>
      {left !== null && left <= 30 && <div className="alert warn mb-2"><AlertTriangle size={16} /> {left > 0 ? t('The client secret expires in {n} day(s). Create a new one in Azure and save it here, otherwise sign-in codes stop.', { n: left }) : t('The client secret has expired. Create a new one in Azure and save it here.')}</div>}
      {!f ? <p className="muted">{t('Loading…')}</p> : (
        <>
          <div className="form-grid">
            {FIELDS.map(([k, l, type]) => <div className="field full" key={k}><label htmlFor={`ml-${k}`}>{t(l)}</label><input id={`ml-${k}`} className="input" dir="ltr" type={type || 'text'} disabled={!edit} value={f[k] ?? ''} onChange={set(k)} /></div>)}
            <div className="field full"><label htmlFor="ml-secretExpires">{t('Secret expires on')}</label><input id="ml-secretExpires" className="input" type="date" disabled={!edit} value={f.secretExpires || ''} onChange={set('secretExpires')} /></div>
            {edit && <div className="field full"><label htmlFor="ml-secret">{t('Client secret (value)')}</label><input id="ml-secret" className="input" dir="ltr" type="password" autoComplete="new-password" placeholder={saved?.secretSaved ? t('Leave empty to keep the saved secret') : ''} value={f.secret} onChange={set('secret')} /></div>}
          </div>
          <p className="muted mt-1" style={{ fontSize: 13 }}>{saved?.secretSaved ? t('Secret saved on {d}, encrypted. It is never shown again.', { d: fmtDate(saved.secretSavedAt, locale) }) : t('Not set up yet: emails go through the mail server in the server settings.')}</p>
          {err && <div className="alert error mb-2">{errText(t, err)}</div>}
          {sentTo && <div className="alert success mb-2"><CheckCircle2 size={16} /> {t('Test email sent to {to}. Check that it arrived.', { to: sentTo })}</div>}
          {edit && <div className="flex gap-1 wrap">
            <button className="btn btn-primary btn-sm" disabled={!draft || !!busy}>{busy === 'save' && <Loader2 size={14} className="spin" />} {t('Test and save')}</button>
            <button type="button" className="btn btn-outline btn-sm" disabled={!saved?.secretSaved || !!draft || !!busy} onClick={() => run('test', live.testEmailSettings)}>{busy === 'test' ? <Loader2 size={14} className="spin" /> : <Send size={14} />} {t('Send test email')}</button>
          </div>}
          {edit && <p className="muted mt-1" style={{ fontSize: 13 }}>{t('Saving sends a test email to you. The new settings are used only when Microsoft accepts it.')}</p>}
        </>
      )}
    </form>
  );
}
