// Choose a new password from the link sent by email (REG-02).
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import AuthSide from './AuthSide';
import { useLang, errText } from '../i18n/LanguageContext';
import { resetPassword, resetTokenValid } from '../services/api';
import { strength } from './Register';

export default function ResetPassword() {
  const { t } = useLang();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [valid] = useState(() => resetTokenValid(token));
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setError('');
    if (strength(pw) < 3) { setError('Use 8+ characters with upper & lower case letters and a number.'); return; }
    if (pw !== again) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try { await resetPassword(token, pw, params.get('email') || ''); setDone(true); } catch (er) { setError(er); } finally { setBusy(false); }
  };
  return (
    <div className="auth">
      <AuthSide title={t('Choose a new password')} text={t('The link works once and for one hour.')} />
      <main className="auth-main">
        <div className="auth-card">
          <h1>{t('New password')}</h1>
          {done ? (
            <><div className="alert success mb-2"><CheckCircle2 size={18} /> {t('Your password was changed. You can sign in now.')}</div><Link to="/login" className="btn btn-primary btn-block">{t('Login')}</Link></>
          ) : !valid ? (
            <><div className="alert error mb-2"><AlertCircle size={18} /> {t('This link has expired or was already used. Ask for a new one.')}</div><Link to="/login" className="btn btn-outline btn-block">{t('Back to sign in')}</Link></>
          ) : (
            <form onSubmit={submit} className="grid" style={{ gap: 14 }} noValidate>
              {error && <div className="alert error"><AlertCircle size={18} /> {errText(t, error)}</div>}
              <div className="field"><label htmlFor="np">{t('New password')}</label><div className="input-wrap"><Lock size={18} /><input id="np" type="password" autoComplete="new-password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} /></div></div>
              <div className="field"><label htmlFor="np2">{t('Confirm password')}</label><div className="input-wrap"><Lock size={18} /><input id="np2" type="password" autoComplete="new-password" className="input" value={again} onChange={(e) => setAgain(e.target.value)} /></div></div>
              <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : t('Save the new password')}</button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
