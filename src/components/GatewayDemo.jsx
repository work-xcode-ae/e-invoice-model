import { useState } from 'react';
import { ShieldCheck, Loader2 } from 'lucide-react';
import { useLang } from '../i18n/LanguageContext';
import { formatMoney } from '../data/packages';
import { Modal } from './Brd';

const CARD = { token: 'tok_demo', brand: 'Visa', last4: '4242', exp: '12/30', name: '' };

/**
 * Sample data only: stands for the payment page of the gateway. Card numbers are never typed on our own pages (NFR-12),
 * so the sample has no card form either. With the API the real page opens.
 */
export default function GatewayDemo({ amount, onDone, onClose }) {
  const { t } = useLang();
  const [busy, setBusy] = useState('');
  const go = async (kind) => { setBusy(kind); try { await onDone({ ...CARD, failNext: kind === 'no' }); } finally { setBusy(''); } };
  return (
    <Modal title={t('Payment page of the gateway (sample)')} icon={ShieldCheck} onClose={onClose}>
      <p>{t('Here the customer leaves our site and types the card on the secure page of the payment gateway. We only receive the result.')}</p>
      {amount !== undefined && <p><b dir="ltr">{formatMoney(amount)}</b></p>}
      <div className="flex gap-1 wrap">
        <button className="btn btn-primary" disabled={!!busy} onClick={() => go('yes')}>{busy === 'yes' ? <Loader2 size={15} className="spin" /> : null} {t(amount === undefined ? 'Save the sample card' : 'Payment accepted')}</button>
        {amount !== undefined && <button className="btn btn-outline" disabled={!!busy} onClick={() => go('no')}>{busy === 'no' ? <Loader2 size={15} className="spin" /> : null} {t('Payment declined')}</button>}
      </div>
    </Modal>
  );
}
