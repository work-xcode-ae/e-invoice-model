import { Link } from 'react-router-dom';
import { Mail, MapPin, Globe } from 'lucide-react';
import { openCookieSettings } from './Site';
import Logo from './Logo';
import { useLang } from '../i18n/LanguageContext';
import { feature, getPlatform } from '../services/platform';

export default function Footer() {
  const { t, lang } = useLang();
  const k = getPlatform().content.contact || {};
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Logo variant="white" />
            <p>{t('Accredited UAE e-invoicing: Peppol PINT AE exchange, Tax Data reporting to the FTA, and onboarding support, all under one brand.')}</p>
            <p className="flex items-center gap-1 mb-0"><MapPin size={15} /> {(lang === 'ar' && k.addressAr) || k.addressEn}</p>
          </div>
          <div>
            <h5>{t('Platform')}</h5>
            <ul>
              <li><Link to="/packages">{t('Packages & Pricing')}</Link></li>
              <li><Link to="/how-it-works">{t('How it works')}</Link></li>
              <li><Link to="/check">{t('Are you obligated?')}</Link></li>
              <li><Link to="/requirements">{t('Requirements')}</Link></li>
              <li><Link to="/register">{t('Create Account')}</Link></li>
              <li><Link to="/login">{t('Customer Login')}</Link></li>
            </ul>
          </div>
          <div>
            <h5>{t('Company')}</h5>
            <ul>
              <li><Link to="/news">{t('News')}</Link></li>
              <li><Link to="/faq">{t('FAQ')}</Link></li>
              <li><Link to="/partners">{t('Become a partner')}</Link></li>
              {feature('ads') && <li><Link to="/advertise">{t('Advertise with us')}</Link></li>}
            </ul>
            <h5 style={{ marginTop: 22 }}>{t('Legal')}</h5>
            <ul>
              <li><Link to="/terms">{t('Terms and Conditions')}</Link></li>
              <li><Link to="/privacy">{t('Privacy Policy')}</Link></li>
              <li><Link to="/refund-policy">{t('Refund policy')}</Link></li>
              <li><Link to="/disclaimer">{t('Disclaimer')}</Link></li>
              <li><button type="button" className="link-btn" style={{ color: 'inherit', padding: 0 }} onClick={openCookieSettings}>{t('Cookie settings')}</button></li>
            </ul>
          </div>
          <div>
            <h5>{t('Contact')}</h5>
            <ul>
              <li><Link to="/contact">{t('Contact Us')}</Link></li>
              {k.email && <li className="flex items-center gap-1"><Mail size={14} /> <a href={`mailto:${k.email}`} dir="ltr">{k.email}</a></li>}
              {k.website && <li className="flex items-center gap-1"><Globe size={14} /> <a href={`https://${k.website.replace(/^https?:\/\//, '')}`} target="_blank" rel="noreferrer" dir="ltr">{k.website}</a></li>}
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} {t('Model Financial Consulting. All rights reserved.')}</span>
          <span dir="ltr">{k.certificates}</span>
        </div>
      </div>
    </footer>
  );
}
