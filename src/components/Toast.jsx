import { useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useLang, errText } from '../i18n/LanguageContext';

/** An action that failed and that no form shows: never fail in silence. */
export default function ErrorToast() {
  const { t } = useLang();
  const [err, setErr] = useState(null);
  useEffect(() => {
    const on = (e) => { if (e.reason?.key) { e.preventDefault(); setErr(e.reason); } };
    window.addEventListener('unhandledrejection', on);
    return () => window.removeEventListener('unhandledrejection', on);
  }, []);
  useEffect(() => { if (!err) return undefined; const id = setTimeout(() => setErr(null), 8000); return () => clearTimeout(id); }, [err]);
  if (!err) return null;
  return <div className="alert error toast" role="alert"><AlertCircle size={18} /> <span style={{ flex: 1 }}>{errText(t, err)}</span><button className="ab-close" onClick={() => setErr(null)} aria-label={t('Close')}><X size={16} /></button></div>;
}
