// Admin dashboard (ADM-04) with the figures of the API: customers, money and everything that needs attention.
import { Link } from 'react-router-dom';
import { AlertTriangle, Building2, Receipt, Target, TrendingUp } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLang, errText } from '../../i18n/LanguageContext';
import { useDbVersion } from '../../hooks/useDb';
import { PageTitle } from '../admin/Admin';
import { STAGES } from '../../services/lifecycle';
import { formatMoney } from '../../data/packages';
import { failed, res } from '../../services/live';

const API_STAGE = { 'Awaiting payment': 'AwaitingPayment', 'Awaiting documents': 'AwaitingDocuments', 'Under review': 'UnderReview', 'Awaiting linking': 'AwaitingLinking' };

export default function LiveDashboard() {
  const { t } = useLang();
  const { staffCan } = useAuth();
  useDbVersion();
  const d = res('admin/dashboard', 30000);
  const err = failed('admin/dashboard');
  const n = (k) => d?.[k] ?? 0;
  const stage = (s) => d?.stages?.[API_STAGE[s] || s] || 0;
  const Card = ({ icon: Icon, label, value, note }) => (
    <div className="card kpi2"><span className="icon-box mb-0" style={{ width: 34, height: 34 }}><Icon size={17} /></span><span className="kpi2-label">{t(label)}</span><strong className="kpi2-value" dir="ltr">{d ? value : '…'}</strong>{note ? <span className="kpi2-note">{note}</span> : null}</div>
  );
  const groups = [
    ['Waiting for approval', [['Document reviews', n('documentsWaiting'), '/admin/onboarding?stage=Under%20review', 'documents'], ['Refund requests', n('refundsWaiting'), '/admin/refunds', 'refunds'], ['Bank transfers', n('ordersWaiting'), '/admin/billing?tab=bank', 'bank']]],
    ['Late or expiring', [['Customers with unpaid invoices', n('overdue'), '/admin/billing?tab=arrears', 'bank', formatMoney(Number(n('overdueTotal')).toFixed(2))], ['Documents about to expire', n('expiring'), '/admin/finance?tab=expiring', 'reports'], ['Open tasks', n('openTasks'), '/admin/tasks'], ['Escalated tasks', n('escalatedTasks'), '/admin/tasks'], ['Differences with the access point', n('reconciliationDifferences'), '/admin/finance?tab=recon', 'bank']]],
  ];
  return (
    <>
      <PageTitle title="Admin dashboard" sub="Customers, revenue and everything that needs attention now." />
      {err && !d && <div className="alert error mb-2">{errText(t, err)}</div>}
      <div className="owner-grid">
        <Card icon={TrendingUp} label="Monthly recurring revenue" value={formatMoney(Math.round(n('mrr')))} note={t('Per year: {v}', { v: formatMoney(Math.round(n('arr'))) })} />
        <Card icon={Building2} label="Active customers" value={stage('Active') + stage('Trial')} />
        <Card icon={Target} label="Open leads" value={n('openLeads')} />
        <Card icon={Receipt} label="Unpaid invoices" value={formatMoney(Math.round(n('overdueTotal')))} />
        <Card icon={AlertTriangle} label="Escalated tasks" value={n('escalatedTasks')} />
      </div>
      <div className="dash-grid mt-2">
        {groups.map(([title, rows]) => (
          <div className="card" key={title}>
            <h3>{t(title)}</h3>
            {rows.map(([label, count, to, perm, extra]) => {
              const body = <><span>{t(label)}{extra && count > 0 ? <span className="muted" dir="ltr"> · {extra}</span> : null}</span><b dir="ltr" className={count ? 'text-danger' : ''}>{count}</b></>;
              return !perm || staffCan(perm) ? <Link key={label} to={to} className="queue-row" style={{ textDecoration: 'none', color: 'inherit' }}>{body}</Link> : <div key={label} className="queue-row">{body}</div>;
            })}
          </div>
        ))}
      </div>
      <div className="card mt-2"><h3>{t('Customers by stage')}</h3>{STAGES.map((s) => <Link className="queue-row" key={s} to={`/admin/onboarding?stage=${encodeURIComponent(s)}`} style={{ textDecoration: 'none', color: 'inherit' }}><span>{t(s)}</span><b dir="ltr">{stage(s)}</b></Link>)}</div>
    </>
  );
}
