import { WifiOff, RefreshCcw } from 'lucide-react';
import { useLang, errText } from '../i18n/LanguageContext';

/** The API does not answer: say so, and nothing else. */
export default function Offline({ error, onRetry }) {
  const { t } = useLang();
  return (
    <div className="card center" style={{ maxWidth: 520, margin: '14vh auto', padding: 36 }} role="alert">
      <WifiOff size={34} color="#94a3b8" style={{ margin: '0 auto' }} />
      <h2 className="mt-1">{t('The service is not available')}</h2>
      <p className="muted">{errText(t, error)}</p>
      {import.meta.env.DEV && <p className="muted" dir="ltr" style={{ fontSize: 13 }}>{`Start mei-api (Visual Studio, http profile). It must answer on ${import.meta.env.VITE_API_URL === '/' ? 'the address in .env.development (API_TARGET)' : import.meta.env.VITE_API_URL}.`}</p>}
      <button className="btn btn-primary" onClick={onRetry}><RefreshCcw size={15} /> {t('Try again')}</button>
    </div>
  );
}
