import { Link } from 'react-router-dom';
import { apiUrl } from '../services/http';
import { useLang } from '../i18n/LanguageContext';

export default function PageHero({ title, subtitle, crumb, children, overlap = false, center = false, image = '' }) {
  const { t } = useLang();
  return (
    <section className={`page-hero ${overlap ? 'page-hero-overlap' : ''} ${center ? 'center' : ''}`} style={image ? { backgroundImage: `linear-gradient(rgba(9, 47, 88, .78), rgba(9, 47, 88, .78)), url("${image.startsWith('/api/') ? apiUrl(image) : image}")`, backgroundSize: 'cover', backgroundPosition: 'center', color: '#fff' } : undefined}>
      <div className="container">
        <div className="crumbs"><Link to="/">{t('Home')}</Link> / {crumb || title}</div>
        <h1>{title}</h1>
        {subtitle && <p style={center ? { margin: '0 auto' } : undefined}>{subtitle}</p>}
        {children}
      </div>
    </section>
  );
}
