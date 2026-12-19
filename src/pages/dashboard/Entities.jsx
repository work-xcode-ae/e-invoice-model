// More companies of the same owner under one subscription (BIL-01: entities per package).
import { useState } from 'react';
import { Building2, Plus, Trash2 } from 'lucide-react';
import { useLang, errText } from '../../i18n/LanguageContext';
import { useDbVersion } from '../../hooks/useDb';
import { fail, updateUser } from '../../services/api';
import { LIVE } from '../../services/http';
import * as live from '../../services/live';

const EMPTY = { name: '', tin: '', trn: '', tradeLicense: '' };

export default function Entities({ user }) {
  const { t } = useLang();
  useDbVersion();
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const c = user.company || {};
  const data = LIVE ? live.entities() : { limit: Number(user.subscription?.entities || 1), items: [{ name: c.name, tin: c.tin, trn: c.trn, tradeLicense: c.tradeLicense, main: true }, ...(user.entities || [])] };
  if (!data) return null;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const run = async (fn) => { setBusy(true); setErr(null); try { await fn(); return true; } catch (e) { setErr(e); return false; } finally { setBusy(false); } };
  const add = async (e) => {
    e.preventDefault();
    const ok = await run(async () => {
      if (!f.name.trim()) throw fail('Enter the legal name.');
      if (!/^1\d{9}$/.test(f.tin)) throw fail('TIN must be 10 digits and start with 1.');
      const row = { name: f.name.trim(), tin: f.tin, trn: f.trn || null, tradeLicense: f.tradeLicense || null };
      if (LIVE) await live.addEntity(row);
      else if (data.items.some((x) => x.tin === f.tin)) throw fail('This TIN is already in the list.');
      else updateUser(user.id, (u) => ({ entities: [...(u.entities || []), { ...row, id: `en-${Date.now().toString(36)}` }] }));
    });
    if (ok) setF(EMPTY);
  };
  const remove = (id) => run(async () => (LIVE ? live.removeEntity(id) : updateUser(user.id, (u) => ({ entities: (u.entities || []).filter((x) => x.id !== id) }))));
  return (
    <div className="card mt-2">
      <div className="flex between items-center mb-1"><h3 className="mb-0"><Building2 size={18} /> {t('Companies under this subscription')}</h3><span className="badge blue" dir="ltr">{data.items.length} / {data.limit}</span></div>
      <p className="muted" style={{ fontSize: 14 }}>{t('Documents of every company here count in the same package.')}</p>
      <div className="table-wrap"><table>
        <thead><tr><th>{t('Company')}</th><th>{t('TIN')}</th><th>{t('TRN')}</th><th>{t('Trade licence')}</th><th /></tr></thead>
        <tbody>{data.items.map((x) => <tr key={x.id || 'main'}><td><b>{x.name}</b> {x.main && <span className="badge gray">{t('Main company')}</span>}</td><td dir="ltr">{x.tin || '—'}</td><td dir="ltr">{x.trn || '—'}</td><td dir="ltr">{x.tradeLicense || '—'}</td><td>{!x.main && <button className="icon-btn danger" disabled={busy} aria-label={t('Remove')} onClick={() => remove(x.id)}><Trash2 size={15} /></button>}</td></tr>)}</tbody>
      </table></div>
      {err && <div className="alert error mt-2">{errText(t, err)}</div>}
      {data.items.length < data.limit ? (
        <form className="form-grid mt-2" onSubmit={add} noValidate>
          <div className="field"><label htmlFor="en-n">{t('Legal name')}</label><input id="en-n" className="input" value={f.name} onChange={set('name')} /></div>
          <div className="field"><label htmlFor="en-t">{t('TIN (10 digits)')}</label><input id="en-t" className="input" dir="ltr" inputMode="numeric" maxLength={10} value={f.tin} onChange={set('tin')} /></div>
          <div className="field"><label htmlFor="en-r">{t('TRN (optional)')}</label><input id="en-r" className="input" dir="ltr" inputMode="numeric" maxLength={15} value={f.trn} onChange={set('trn')} /></div>
          <div className="field"><label htmlFor="en-l">{t('Trade licence number')}</label><input id="en-l" className="input" dir="ltr" value={f.tradeLicense} onChange={set('tradeLicense')} /></div>
          <button className="btn btn-primary btn-sm" disabled={busy}><Plus size={15} /> {t('Add company')}</button>
        </form>
      ) : <p className="muted mt-2 mb-0">{t('Your package allows {n} company(ies). Upgrade to add more.', { n: data.limit })}</p>}
    </div>
  );
}
