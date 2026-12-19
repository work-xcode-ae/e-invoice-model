// Connection to the platform's API (mei-api). LIVE is off when VITE_API_URL is empty: then the site works with sample
// data in the browser (npm run demo). Everything else in src/services asks LIVE before it touches browser storage.
const RAW = String(import.meta.env.VITE_API_URL || '').trim();
export const LIVE = RAW !== '';
const BASE = `${RAW.replace(/\/+$/, '')}/api/v1/`;
export const apiUrl = (path) => (/^https?:/.test(path) ? path : path.startsWith('/api/') ? `${RAW.replace(/\/+$/, '')}${path}` : BASE + path);

export const DB_EVENT = 'mei-db-change';
export const SIGNED_OUT = 'mei-signed-out';
export const API_ERROR = 'mei-api-error';

/** Error with an English template + values, so the UI can translate it (see i18n/errText). */
export const fail = (key, vars) => {
  const err = new Error(String(key).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m)));
  err.key = key;
  err.vars = vars;
  return err;
};

// ---------- the signed-in person ----------
// { access, exp, refresh, me }. "Remember me" keeps it in localStorage, otherwise until the browser tab is closed.
const AUTH_KEY = 'mei_auth';
const stores = () => [localStorage, sessionStorage];
let auth;
export function getAuth() {
  if (auth !== undefined) return auth;
  auth = null;
  for (const s of stores()) { try { auth = auth || JSON.parse(s.getItem(AUTH_KEY)); } catch { /* not readable */ } }
  return auth;
}
export function setAuth(session, remember) {
  const keep = remember ?? (() => { try { return !!localStorage.getItem(AUTH_KEY); } catch { return false; } })();
  auth = session ? { access: session.accessToken, exp: new Date(session.expiresAt).getTime(), refresh: session.refreshToken, me: session.user } : null;
  stores().forEach((s) => { try { s.removeItem(AUTH_KEY); } catch { /* ignore */ } });
  if (auth) { try { (keep ? localStorage : sessionStorage).setItem(AUTH_KEY, JSON.stringify(auth)); } catch { /* kept in memory */ } }
}
export function setMe(me) {
  if (!getAuth()) return;
  auth = { ...auth, me };
  stores().forEach((s) => { try { if (s.getItem(AUTH_KEY)) s.setItem(AUTH_KEY, JSON.stringify(auth)); } catch { /* ignore */ } });
}
if (LIVE && typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === AUTH_KEY || e.key === null) { auth = undefined; if (!getAuth()) window.dispatchEvent(new Event(SIGNED_OUT)); } });

const signedOut = () => { setAuth(null); window.dispatchEvent(new Event(SIGNED_OUT)); };

let refreshing = null;
/** One refresh at a time, also between browser tabs: the refresh token works once. */
function refresh(old) {
  refreshing = refreshing || (async () => {
    const run = async () => {
      auth = undefined; const a = getAuth(); // another tab may have done it already
      if (!a) return false;
      if (a.access !== old) return true;
      const r = await fetch(apiUrl('auth/refresh'), { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: a.refresh }) });
      if (r.ok) { setAuth(await r.json()); return true; }
      if (r.status === 400 || r.status === 401 || r.status === 403) { signedOut(); return false; }
      throw fail('The server is busy. Try again in a moment.');
    };
    try { return navigator.locks ? await navigator.locks.request('mei-refresh', run) : await run(); } finally { refreshing = null; }
  })();
  return refreshing;
}

async function problem(r) {
  let p = null;
  try { p = await r.json(); } catch { /* not JSON */ }
  const first = p?.errors?.[0];
  const e = fail(first?.key || p?.key || (r.status === 429 ? 'Too many attempts. Wait a minute and try again.' : r.status >= 500 ? 'Something went wrong on our side. Please try again.' : r.status === 404 ? 'Not found.' : 'The request was not accepted.'), first ? first.vars : p?.vars);
  e.status = r.status; e.code = p?.code; e.errors = p?.errors || null;
  return e;
}

/** Calls the API. body: an object (JSON) or FormData. raw: returns the Response (files). */
export async function http(method, path, body, { raw = false, anonymous = false } = {}) {
  const send = () => {
    const a = anonymous ? null : getAuth();
    const form = typeof FormData !== 'undefined' && body instanceof FormData;
    return fetch(apiUrl(path), {
      method,
      credentials: 'include', // the device cookie that ties a session to this browser
      headers: { Accept: 'application/json', ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}), ...(a ? { Authorization: `Bearer ${a.access}` } : {}) },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  };
  let r;
  try {
    const a = anonymous ? null : getAuth();
    if (a && a.exp - Date.now() < 20000) await refresh(a.access);
    const used = getAuth()?.access;
    r = await send();
    if (r.status === 401 && used && !anonymous) { if (await refresh(used)) r = await send(); }
  } catch (e) {
    if (e.key) throw e;
    const off = fail('The server cannot be reached. Check the connection and try again.'); off.offline = true;
    throw off;
  }
  if (!r.ok) {
    const e = await problem(r);
    if (r.status === 401 && !anonymous && getAuth()) signedOut();
    throw e;
  }
  if (raw) return r;
  if (r.status === 204) return null;
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

export const form = (file, fields = {}) => {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') f.append(k, v); });
  f.append('file', file, file.name || 'file');
  return f;
};

/** Files need the sign-in too, so they are read here and not opened by address. */
export const fileBlob = async (path) => (await http('GET', path, undefined, { raw: true })).blob();
export async function download(path, name) {
  const url = URL.createObjectURL(await fileBlob(path));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function openFile(path) {
  const w = window.open('', '_blank'); // opened by the click itself, or the browser blocks it
  try {
    const url = URL.createObjectURL(await fileBlob(path));
    if (w) w.location = url; else window.location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { w?.close(); throw e; }
}
