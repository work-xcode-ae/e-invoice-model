// v9 demo data (BRD v2.1): the new document list, daily usage history, linking attempts and the "Cancelled" status.
// Works on fresh demo data and on browsers that already hold v8 data.
import { getUsers, saveUsers, read, write } from './api';
import { logUsage } from './usage';
import { importPartnerInvoice, getReconciliations } from './integration';
import { getTasks } from './tasks';

const DAY = 86400000;

export function migrateV9() {
  const users = getUsers();
  const log = [];
  users.forEach((u, i) => {
    if (u.role === 'SuperAdmin') return;
    // Documents: the authorisation letter and the Emirates ID are no longer asked for; the memorandum is.
    const docs = u.documents || [];
    const old = docs.find((d) => d.id === 'auth') || docs.find((d) => d.id === 'eid');
    const next = docs.filter((d) => !['eid', 'auth'].includes(d.id));
    if (old && !next.some((d) => d.id === 'moa')) next.push({ ...old, id: 'moa', label: 'Memorandum of association', fileName: 'memorandum.pdf' });
    u.documents = next;
    const s = u.subscription;
    if (s?.status === 'Cancelled' && u.stage === 'Suspended') {
      u.stage = 'Cancelled';
      u.stageHistory = [...(u.stageHistory || []), { from: 'Suspended', to: 'Cancelled', at: s.endedAt || new Date().toISOString(), by: 'System', note: 'Subscription ended' }];
    }
    // Daily usage: this month adds up to the ledger, earlier months are near the monthly quota.
    const l = s?.ledger;
    if (l && !u.usageHistory) {
      let h = {};
      const start = new Date(l.periodStart); const today = new Date();
      const firstMonth = new Date(l.yearStart) >= start;
      const spread = (from, days, total) => { for (let d = 0, left = total; d < days && left > 0; d += 1) { const n = Math.ceil(left / (days - d)); h = logUsage(h, n, new Date(from.getTime() + d * DAY)); left -= n; } };
      const used = l.monthUsed + l.carryUsed + l.overage + (firstMonth ? l.freeUsed : 0);
      spread(start, Math.max(1, Math.floor((today - start) / DAY) + 1), used);
      for (let m = 1; m <= 5; m += 1) {
        const a = new Date(start.getFullYear(), start.getMonth() - m, 1);
        const end = new Date(a.getFullYear(), a.getMonth() + 1, 0);
        if (end < new Date(l.yearStart)) break;
        const from = a < new Date(l.yearStart) ? new Date(l.yearStart) : a;
        spread(from, end.getDate() - from.getDate() + 1, Math.round((l.monthQuota || 10) * (0.7 + ((i + m) % 4) * 0.1)));
      }
      u.usageHistory = h;
    }
    const k = u.linking;
    if (k?.status === 'Failed') log.push({ at: k.authorisedAt, userId: u.id, company: u.company?.name, ok: false, error: k.lastError || '' });
    else if (k?.verifiedAt) {
      if (i % 4 === 0) log.push({ at: new Date(new Date(k.verifiedAt).getTime() - DAY).toISOString(), userId: u.id, company: u.company?.name, ok: false, error: 'Authorisation not found in EmaraTax yet (simulated).' });
      log.push({ at: k.verifiedAt, userId: u.id, company: u.company?.name, ok: true, error: '' });
    }
  });
  saveUsers(users);
  if (!read('mei_link_log', null)) write('mei_link_log', log.sort((a, b) => String(b.at).localeCompare(String(a.at))));

  // Demo reconciliations are compared again with the new daily counts; their old tasks are replaced.
  const demo = Object.values(getReconciliations()).filter((r) => r.demo || /^TP-/.test(r.partnerInvoice?.number || ''));
  if (demo.length) {
    const months = demo.map((r) => r.month);
    write('mei_tasks', getTasks().filter((t) => !(t.type === 'reconciliation-diff' && t.status !== 'Done' && months.some((m) => String(t.ref?.id).startsWith(`${m}:`)))));
    months.forEach((m) => importPartnerInvoice(m));
  }
}
