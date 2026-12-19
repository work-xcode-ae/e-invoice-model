// First sign-in with a temporary password, or a change from the account (REG-02, NFR-06).
import { useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { Lock, Loader2, AlertCircle } from 'lucide-react';
import AuthSide from './AuthSide';
import { useAuth } from '../context/AuthContext';
import { useLang, errText } from '../i18n/LanguageContext';
import { changePassword, LIVE } from '../services/api';
import { strength } from './Register';

export default function ChangePassword() {
  const { t } = useLang();
  const navigate = useNavigate();
  const { isAuthenticated, isStaff, mustChangePassword, logout } = useAuth();
  const [f, setF] = useState({ old: '', pw: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!LIVE || !isAuthenticated) return <Navigate to="/login" replace />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setError('');
    if (strength(f.pw) < 3) { setError('Use 8+ characters with upper & lower case letters and a number.'); return; }
    if (f.pw !== f.again) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try { await changePassword(f.old, f.pw); navigate(isStaff ? '/admin' : '/dashboard', { replace: true }); } catch (er) { setError(er); } finally { setBusy(false); }
  };
  const F = (k, l, ac) => <div className="field"><label htmlFor={`cp-${k}`}>{t(l)}</label><div className="input-wrap"><Lock size={18} /><input id={`cp-${k}`} type="password" autoComplete={ac} className="input" value={f[k]} onChange={set(k)} /></div></div>;
  return (
    <div className="auth">
      <AuthSide title={t('Choose a new password')} text={t('Only you know this password. Nobody at Model asks for it.')} />
      <main className="auth-main">
        <div className="auth-card">
          <h1>{t('New password')}</h1>
          {mustChangePassword && <p className="muted">{t('You signed in with a temporary password. Choose your own to continue.')}</p>}
          <form onSubmit={submit} className="grid" style={{ gap: 14 }} noValidate>
            {error && <div className="alert error"><AlertCircle size={18} /> {errText(t, error)}</div>}
            {F('old', mustChangePassword ? 'Temporary password' : 'Current password', 'current-password')}
            {F('pw', 'New password', 'new-password')}
            {F('again', 'Confirm password', 'new-password')}
            <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : t('Save the new password')}</button>
          </form>
          <button className="link-btn mt-2" onClick={() => (mustChangePassword ? (logout(), navigate('/login')) : navigate(-1))}>{t(mustChangePassword ? 'Logout' : 'Back')}</button>
        </div>
      </main>
    </div>
  );
}
