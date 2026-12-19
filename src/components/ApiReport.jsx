import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLang, errText } from '../i18n/LanguageContext';
import { useDbVersion } from '../hooks/useDb';
import { failed, res } from '../services/live';
import ReportGrid from './ReportGrid';

// Words (not names) in the report rows: shown in the language of the screen.
const WORDS = ['type', 'status', 'method', 'stage', 'from', 'to', 'billing', 'linked', 'source', 'package', 'emirate', 'label', 'reason', 'document', 'what', 'category', 'priority', 'assignee', 'discount'];
const MONEY_KEYS = { trn: 1, tin: 1, number: 1, doc: 1 };
const nice = (v, k) => (typeof v === 'string' && WORDS.includes(k) && /^[A-Z][a-z]+([A-Z][a-z]+)+$/.test(v) ? v.replace(/([a-z])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`) : v);

/** One report of the API as a table with search, sorting, print, PDF, Excel and CSV. */
export function TableView({ table, title, fileName, toolbar }) {
  const { t } = useLang();
  const columns = (table.columns || []).map((c) => ({ key: c.key, label: c.label, type: c.type === 'text' ? undefined : c.type, total: c.total, translate: c.type === 'text' && WORDS.includes(c.key), ltr: !!MONEY_KEYS[c.key] }));
  const rows = (table.rows || []).map((r, i) => ({ key: i, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, nice(v, k)])) }));
  return <ReportGrid title={title || t(table.title)} subtitle={table.subtitle} meta={table.meta || []} fileName={fileName} columns={columns} rows={rows} totals={table.totals !== false} toolbar={toolbar} />;
}

export default function ApiReport({ path, title, fileName, toolbar }) {
  const { t } = useLang();
  useDbVersion();
  const [again, setAgain] = useState(0);
  const table = res(path);
  const err = failed(path);
  if (!table) {
    return (
      <div>
        {toolbar}
        {err ? <div className="alert error mt-1"><span style={{ flex: 1 }}>{errText(t, err)}</span> <button className="link-btn" onClick={() => setAgain(again + 1)}>{t('Try again')}</button></div>
          : <p className="muted center" style={{ padding: 40 }}><Loader2 size={20} className="spin" /> {t('Loading…')}</p>}
      </div>
    );
  }
  return <TableView key={path} table={table} title={title} fileName={fileName} toolbar={toolbar} />;
}
