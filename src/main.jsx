import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { LanguageProvider } from './i18n/LanguageContext';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import '@fontsource/montserrat/300.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './index.css';
import './brd.css';
import './services/tax'; // apply the admin's VAT settings before anything prices or invoices
import { seedAll } from './services/seed';
import { startEngine } from './services/invoices';
import { startJobs } from './services/jobs';
import { LIVE } from './services/http';
import * as live from './services/live';
import { applyPackageOverrides } from './data/packages';
import { applyTax } from './services/tax';
import Offline from './components/Offline';

const root = ReactDOM.createRoot(document.getElementById('root'));
const show = (screen) => root.render(<React.StrictMode><BrowserRouter><LanguageProvider>{screen}</LanguageProvider></BrowserRouter></React.StrictMode>);

async function start() {
  if (LIVE) {
    // Prices, texts and VAT come from the API before the first screen, so nothing wrong is shown for a moment.
    try { await Promise.all([live.ready('public/content'), live.ready('public/packages'), live.ready('public/tax')]); } catch (e) { show(<Offline error={e} onRetry={() => { live.forget(); start(); }} />); return; }
    applyPackageOverrides(); applyTax();
    if (live.session()?.user && !live.isStaff()) await Promise.all(['journey', 'company', 'billing/subscription'].map((p) => live.ready(p))).catch(() => {});
  } else {
    // Without the API: sample data and the simulated background work.
    try { seedAll(); } catch (e) { console.error('Seed failed', e); }
    startEngine();
    startJobs();
  }
  show(<AuthProvider><App /></AuthProvider>);
}
start();
