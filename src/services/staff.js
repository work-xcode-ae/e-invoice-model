// Model staff (ADM-01): six roles with the permission matrix of BRD section 4.1, plus custom roles
// created in Settings. One staff member can hold several roles. Two-factor sign-in is mandatory.
import { LIVE } from './http';
import * as live from './live';
import { read, write, fail, delay } from './api';
import { addAudit } from './audit';

export const STAFF_KEY = 'mei_staff';
export const ROLES_KEY = 'mei_staff_roles';

export const SUPER_ADMIN = 'Super Admin';
export const STAFF_ROLES = [SUPER_ADMIN, 'Admin', 'Finance', 'Support', 'Sales Agent', 'IT'];

// Levels: full · view · approve (decides) · execute (pays what was approved) · request (raises it for approval) ·
// tech (technical part) · own (own tasks only) · finance (finance reports only)
export const STAFF_PERMS = [
  { id: 'staff', label: 'Staff and roles' },
  { id: 'assign', label: 'Distribute and reassign tasks' },
  { id: 'leads', label: 'Leads and quotes' },
  { id: 'documents', label: 'Review and complete documents' },
  { id: 'linking', label: 'Linking, activation and partner events' },
  { id: 'disconnect', label: 'Unlinking and moving provider' },
  { id: 'tickets', label: 'Support tickets' },
  { id: 'packages', label: 'Packages, prices and discounts' },
  { id: 'bank', label: 'Bank transfer confirmation and manual invoices' },
  { id: 'refunds', label: 'Refunds and credit notes' },
  { id: 'partners', label: 'Partners, commission plans and payouts' },
  { id: 'integrations', label: 'Integrations, keys and error logs' },
  { id: 'settings', label: 'General settings' },
  { id: 'reports', label: 'Reports' },
  { id: 'profit', label: 'Sales and profit at actual cost' },
  { id: 'audit', label: 'Audit log' },
];

export const DEFAULT_MATRIX = {
  'Super Admin': { staff: 'full', assign: 'full', leads: 'full', documents: 'full', linking: 'full', disconnect: 'approve', tickets: 'full', packages: 'full', bank: 'full', refunds: 'approve', partners: 'full', integrations: 'view', settings: 'full', reports: 'full', profit: 'full', audit: 'full' },
  Admin: { assign: 'full', leads: 'full', documents: 'full', linking: 'full', tickets: 'full', reports: 'full' },
  Finance: { bank: 'full', refunds: 'execute', reports: 'finance' },
  Support: { leads: 'view', documents: 'full', linking: 'full', disconnect: 'full', tickets: 'full', refunds: 'request', reports: 'own' },
  'Sales Agent': { leads: 'full', reports: 'own' },
  IT: { linking: 'tech', tickets: 'tech', integrations: 'full', settings: 'tech', reports: 'tech', audit: 'view' },
};

const LEVEL_RANK = { view: 1, own: 1, tech: 2, finance: 2, request: 2, execute: 3, approve: 3, full: 4 };

/** Built-in roles plus the ones created in Settings → Roles. */
export function roleMatrix() {
  const custom = read(ROLES_KEY, {});
  return { ...DEFAULT_MATRIX, ...custom };
}
export const allRoleNames = () => Object.keys(roleMatrix());

export function saveCustomRole(name, perms) {
  if (!name || !name.trim()) throw fail('Enter a role name.');
  if (DEFAULT_MATRIX[name]) throw fail('This is a built-in role. Choose another name.');
  if (LIVE) return live.saveRole(name.trim(), perms);
  const custom = read(ROLES_KEY, {});
  const before = custom[name] || null;
  write(ROLES_KEY, { ...custom, [name.trim()]: perms });
  addAudit({ area: 'Staff', action: before ? 'Role changed' : 'Role created', entity: name, before, after: perms });
}
export function deleteCustomRole(name) {
  if (LIVE) return live.deleteRole(name);
  const custom = read(ROLES_KEY, {});
  if (!custom[name]) return;
  if (getStaff().some((s) => s.roles.includes(name))) throw fail('Remove this role from every staff member first.');
  const { [name]: removed, ...rest } = custom;
  write(ROLES_KEY, rest);
  addAudit({ area: 'Staff', action: 'Role deleted', entity: name, before: removed, after: null });
}

/** Highest level a set of roles gives for one permission (null = no access). */
export function levelFor(roles, perm) {
  const m = roleMatrix();
  let best = null;
  (roles || []).forEach((r) => {
    const lv = m[r]?.[perm];
    if (lv && (!best || LEVEL_RANK[lv] > LEVEL_RANK[best])) best = lv;
  });
  return best;
}

/** Does this level allow what is needed? need = view | act | approve | execute | request | tech (same rules as the API). */
export const levelAllows = (level, need) => {
  switch (need) {
    case 'view': return !!level;
    case 'act': return level === 'full';
    case 'approve': return level === 'approve';
    case 'execute': return level === 'execute';
    case 'request': return level === 'request' || level === 'full';
    case 'tech': return level === 'full' || level === 'tech';
    default: return false;
  }
};
/** Can any of these roles do it? `perm` may name several permissions: 'documents|bank'. */
export const rolesCan = (roles, perm, need = 'view') => {
  const m = roleMatrix();
  return perm.split('|').some((p) => (roles || []).some((r) => levelAllows(m[r]?.[p], need)));
};

export const DEFAULT_STAFF = [
  { id: 'admin-0001', name: 'MEI Administrator', email: 'admin@modelfc.ae', password: 'Admin@2026', roles: ['Super Admin'], status: 'Active' },
  { id: 'st-admin', name: 'Hussain Salim', email: 'manager@modelfc.ae', password: 'Demo@2026', roles: ['Admin'], status: 'Active' },
  { id: 'st-fin', name: 'Mariam Al Suwaidi', email: 'finance@modelfc.ae', password: 'Demo@2026', roles: ['Finance'], status: 'Active' },
  { id: 'st-cs1', name: 'Noura Al Hammadi', email: 'support@modelfc.ae', password: 'Demo@2026', roles: ['Support'], status: 'Active' },
  { id: 'st-cs2', name: 'Ahmed Fathy', email: 'support2@modelfc.ae', password: 'Demo@2026', roles: ['Support'], status: 'Active' },
  { id: 'st-it', name: 'Rami Kassem', email: 'it@modelfc.ae', password: 'Demo@2026', roles: ['IT'], status: 'Active' },
  { id: 'st-sales1', name: 'Lina Haddad', email: 'sales@modelfc.ae', password: 'Demo@2026', roles: ['Sales Agent'], status: 'Active' },
  { id: 'st-sales2', name: 'Yousef Karim', email: 'sales2@modelfc.ae', password: 'Demo@2026', roles: ['Sales Agent'], status: 'Active' },
];

// Data saved by an older version used other role names. Staff and open tasks move to the new ones once.
const OLD_ROLES = { Manager: SUPER_ADMIN, 'Customer Service': 'Support', Sales: 'Sales Agent', Owner: 'Admin' };
const TASKS_KEY = 'mei_tasks';
function moveOldRoles(list) {
  if (!list.some((s) => s.roles.some((r) => OLD_ROLES[r]))) return list;
  const rename = (r) => OLD_ROLES[r] || r;
  const known = new Set(list.map((s) => s.id));
  const next = list.map((s) => {
    const fresh = DEFAULT_STAFF.find((d) => d.id === s.id);
    return { ...s, email: fresh ? fresh.email : s.email, roles: [...new Set(s.roles.map(rename))] };
  }).filter((s) => s.id !== 'st-owner');
  const out = [...next, ...DEFAULT_STAFF.filter((d) => !known.has(d.id) && !next.some((s) => s.email === d.email))];
  write(STAFF_KEY, out);
  write(TASKS_KEY, read(TASKS_KEY, []).map((t) => ({ ...t, team: rename(t.team) })));
  return out;
}

export const getStaff = () => {
  if (LIVE) return read(STAFF_KEY, []);
  const list = read(STAFF_KEY, null);
  if (list) return moveOldRoles(list);
  write(STAFF_KEY, DEFAULT_STAFF);
  return DEFAULT_STAFF;
};
export const getStaffById = (id) => getStaff().find((s) => s.id === id) || null;
export const staffName = (id) => getStaffById(id)?.name || '—';
export const activeStaffWithRole = (role) => getStaff().filter((s) => s.status === 'Active' && s.roles.includes(role));
export const publicStaff = ({ password, ...s }) => s; // eslint-disable-line no-unused-vars

export async function addStaff({ name, email, roles }) {
  await delay(300);
  const list = getStaff();
  const em = String(email || '').trim().toLowerCase();
  if (!name || !/^\S+@\S+\.\S+$/.test(em)) throw fail('Enter a name and a valid email.');
  if (!roles?.length) throw fail('Choose at least one role.');
  if (LIVE) return live.addStaff({ name, email: em, roles });
  if (list.some((s) => s.email.toLowerCase() === em)) throw fail('A user with this email already exists.');
  const tempPassword = `Mei-${Math.random().toString(36).slice(2, 7)}${Math.floor(10 + Math.random() * 89)}`;
  const s = { id: `st-${Date.now().toString(36)}`, name, email: em, password: tempPassword, roles, status: 'Active', createdAt: new Date().toISOString() };
  write(STAFF_KEY, [...list, s]);
  addAudit({ area: 'Staff', action: 'Staff member added', entity: em, before: null, after: { name, roles } });
  return { ...publicStaff(s), tempPassword };
}

export function updateStaff(id, patch) {
  if (LIVE) return live.updateStaff(id, patch);
  const list = getStaff();
  const before = list.find((s) => s.id === id);
  if (!before) throw fail('User not found.');
  if (patch.roles && !patch.roles.length) throw fail('Choose at least one role.');
  const after = { ...before, ...patch };
  write(STAFF_KEY, list.map((s) => (s.id === id ? after : s)));
  addAudit({ area: 'Staff', action: 'Staff member changed', entity: before.email, before: { roles: before.roles, status: before.status }, after: { roles: after.roles, status: after.status } });
  return after;
}

/** For good, only by a Super Admin and never yourself. Open tasks go to the team first (releaseTasksOf). */
export function deleteStaff(id) {
  if (LIVE) return live.deleteStaff(id);
  const gone = getStaff().find((s) => s.id === id);
  if (!gone) throw fail('User not found.');
  write(STAFF_KEY, getStaff().filter((s) => s.id !== id));
  addAudit({ area: 'Staff', action: 'Staff member deleted', entity: gone.email, before: { name: gone.name, roles: gone.roles }, after: null });
  return { email: gone.email };
}
