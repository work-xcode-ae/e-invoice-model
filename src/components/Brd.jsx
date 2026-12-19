// Small shared pieces for the BRD v1.1 screens.
import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useLang, inArabic, inEnglish } from '../i18n/LanguageContext';
import { getPlatform, localized } from '../services/platform';
import { fmtDate } from '../utils/format';
import { LIVE, fileBlob } from '../services/http';
import { docFile, downloadDoc } from '../services/live';
import { errText } from '../i18n/LanguageContext';

export { Modal } from '../pages/dashboard/MasterForms';

/** The path to activation, then the stage the customer is in now (section 2.4). */
const PATH = ['Awaiting payment', 'Awaiting documents', 'Under review', 'Awaiting linking'];
export function StageTracker({ stage }) {
  const { t } = useLang();
  const steps = [...PATH, PATH.includes(stage) ? 'Active' : stage];
  const idx = steps.indexOf(stage);
  const bad = ['Suspended', 'Disconnected', 'Cancelled'].includes(stage);
  return (
    <div className="stage-track" aria-label={t('Account stage')}>
      {steps.map((s, i) => {
        const done = i < idx;
        const cur = s === stage;
        return (
          <div key={s} className={`sg ${done ? 'done' : ''} ${cur ? (bad ? 'bad' : 'cur') : ''}`}>
            <i>{done ? <CheckCircle2 size={14} /> : cur && bad ? <XCircle size={14} /> : i + 1}</i>
            <span>{t(s)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Page title, meta description and language from the CMS (WEB-03). */
export function useSeo(pageKey) {
  const { lang, t } = useLang();
  useEffect(() => {
    const page = getPlatform().content.pages[pageKey];
    if (!page) return;
    const title = localized(page, 'seoTitle', lang, t) || localized(page, 'title', lang, t);
    if (title) document.title = title;
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) { meta = document.createElement('meta'); meta.setAttribute('name', 'description'); document.head.appendChild(meta); }
    meta.setAttribute('content', localized(page, 'seoDesc', lang, t) || '');
  }, [pageKey, lang, t]);
}

/** Text for a CMS page field in the current language. */
export function usePage(pageKey) {
  const { lang, t } = useLang();
  const page = getPlatform().content.pages[pageKey] || {};
  return { title: localized(page, 'title', lang, t), subtitle: localized(page, 'subtitle', lang, t), heroImage: page.heroImage };
}

/** The issued document: with the API this is the stored PDF itself, so it is always the same as the emailed one. */
export function DocView({ doc }) {
  const { t } = useLang();
  const [url, setUrl] = useState('');
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (!LIVE) return undefined;
    let u = ''; let on = true;
    fileBlob(docFile(doc)).then((b) => { if (!on) return; u = URL.createObjectURL(b); setUrl(u); }).catch((e) => on && setErr(e));
    return () => { on = false; if (u) URL.revokeObjectURL(u); };
  }, [doc.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!LIVE) return <TaxDoc doc={doc} />;
  if (err) return <div className="alert error">{errText(t, err)}</div>;
  return url ? <iframe title={doc.id} src={url} style={{ width: '100%', height: '70vh', border: '1px solid var(--line)', borderRadius: 8 }} /> : <p className="muted center" style={{ padding: 40 }}>{t('Loading…')}</p>;
}

/** Bilingual tax invoice / credit note (INV-01, INV-02). No other party's name appears on it (BR-23). */
export function TaxDoc({ doc }) {
  const s = doc.seller;
  const isCn = doc.type === 'Credit note';
  const money = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Every line is printed in both languages, whatever the screen language is (INV-02).
  const text = (d, tr) => (typeof d === 'string' ? tr(d) : tr(d.key, Object.fromEntries(Object.entries(d.vars || {}).map(([k, v]) => [k, ['name', 'period', 'type', 'reason'].includes(k) ? tr(v) : v]))));
  const both = (d) => { const en = text(d, inEnglish); const ar = text(d, inArabic); return <>{en}{ar && ar !== en && <span dir="rtl" style={{ display: 'block' }}>{ar}</span>}</>; };
  const word = (w) => { const ar = inArabic(w); return ar && ar !== w ? `${w} · ${ar}` : w; };
  return (
    <div className="taxdoc" id={`doc-${doc.id}`} dir="ltr">
      <div className="td-head">
        <div>
          <img src="/brand/mei-logo.png" alt="Model E-Invoice" style={{ height: 40 }} />
          <div style={{ marginTop: 6 }}><b>{s.legalName}</b><br /><span dir="rtl">{s.legalNameAr}</span></div>
          <div>{s.address}</div>
          <div>TRN: <b>{s.trn}</b> · {s.licence}</div>
        </div>
        <div className="td-title">
          <h2>{isCn ? 'Tax Credit Note' : 'Tax Invoice'}</h2>
          <div className="ar">{isCn ? 'إشعار دائن ضريبي' : 'فاتورة ضريبية'}</div>
          <div style={{ fontSize: 16, fontWeight: 800, marginTop: 6 }}>{doc.id}</div>
        </div>
      </div>
      <div className="td-meta">
        <div><span>Date · التاريخ</span><b>{fmtDate(doc.date, 'en-GB')}</b></div>
        <div><span>Payment · الدفع</span><b>{word(doc.paymentMethod)}{doc.paymentDate ? ` · ${fmtDate(doc.paymentDate, 'en-GB')}` : ''}</b></div>
        <div><span>Status · الحالة</span><b>{word(doc.status)}</b></div>
        <div><span>{isCn ? 'Original invoice · الفاتورة الأصلية' : 'Contract · العقد'}</span><b>{isCn ? doc.refInvoice : (doc.contractRef || '—')}</b></div>
      </div>
      <div className="td-parties">
        <div><span className="muted">Supplier · المورد</span><b>{s.legalName}</b>TRN {s.trn}</div>
        <div><span className="muted">Customer · العميل</span><b>{doc.customer.legalName || doc.customer.name}</b>{doc.customer.trn ? `TRN ${doc.customer.trn}` : 'Not registered for VAT · غير مسجل'}<br />{doc.customer.address}</div>
      </div>
      <table>
        <thead><tr><th>#</th><th>Description<small>الوصف</small></th><th className="num">Qty<small>الكمية</small></th><th className="num">Amount (AED)<small>المبلغ</small></th><th className="num">VAT {doc.vatRate}%<small>الضريبة</small></th><th className="num">Total<small>الإجمالي</small></th></tr></thead>
        <tbody>
          {doc.lines.map((l, i) => {
            const vat = +(l.amount * doc.vatRate / 100).toFixed(2);
            return (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{both(l.desc)}{l.period ? <small className="muted" style={{ display: 'block' }}>{l.period}</small> : null}{l.qty ? <small className="muted" style={{ display: 'block' }}>{l.qty} × {money(l.unitPrice)}</small> : null}</td>
                <td className="num">{l.qty || 1}</td>
                <td className="num">{money(l.amount)}</td>
                <td className="num">{money(vat)}</td>
                <td className="num">{money(l.amount + vat)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="td-tot">
        <div><span>Total excl. VAT · الإجمالي قبل الضريبة</span><b>{money(doc.subtotal)}</b></div>
        <div><span>VAT {doc.vatRate}% · ضريبة القيمة المضافة</span><b>{money(doc.vat)}</b></div>
        <div className="grand"><span>Total AED · الإجمالي</span><b>{money(doc.total)}</b></div>
      </div>
      {isCn && doc.reason && <p style={{ marginTop: 10 }}><b>Reason · السبب:</b> {both(doc.reason)}</p>}
      <div className="td-foot">
        This document is issued electronically and does not need a signature. · <span dir="rtl">هذا المستند صادر إلكترونياً ولا يحتاج إلى توقيع.</span> · {s.email}
      </div>
    </div>
  );
}

/** Save the document as a PDF (rendered from the HTML so Arabic is correct). */
export async function downloadDocPdf(doc) {
  if (LIVE) { await downloadDoc(doc); return; }
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const el = document.getElementById(`doc-${doc.id}`);
  if (!el) return;
  const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true });
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pw = pdf.internal.pageSize.getWidth();
  const h = (canvas.height * pw) / canvas.width;
  const ph = pdf.internal.pageSize.getHeight() - 40; // long documents continue on the next page
  const img = canvas.toDataURL('image/jpeg', 0.92);
  for (let y = 0, page = 0; y < h; y += ph, page += 1) { if (page) pdf.addPage(); pdf.addImage(img, 'JPEG', 0, 20 - y, pw, h); pdf.setFillColor(255, 255, 255); pdf.rect(0, 0, pw, 20, 'F'); pdf.rect(0, ph + 20, pw, 20, 'F'); }
  pdf.setProperties({ title: doc.id, creator: 'Model E-Invoice' });
  pdf.save(`${doc.id}.pdf`);
}

export const E_STATUS_BADGE = { Sent: 'green', Queued: 'blue', 'Awaiting linking': 'orange', Rejected: 'red', 'Not required': 'gray' };
