// Scheduled work (BIL-05, BIL-08, NTF-02, BR-22). In the demo it runs in the browser, once a minute while the
// app is open in any tab. In production each line becomes a background job on the server.
import { LIVE } from './http';
import * as live from './live';
import { read, write } from './api';
import { syncAllUsage } from './integration';
import { renewDue, graceDue, renewalReminders, checkCardExpiry } from './billing';
import { checkLicenceExpiry, endTrials } from './lifecycle';
import { checkEscalations } from './tasks';

const KEY = 'mei_jobs';
const EVERY = 60000;
const JOBS = [
  ['usage', syncAllUsage], // hourly per customer, the function checks the time of the last reading
  ['trials', endTrials],
  ['renewals', renewDue],
  ['grace', graceDue],
  ['reminders', renewalReminders],
  ['expiry', checkLicenceExpiry],
  ['cards', checkCardExpiry],
  ['escalations', checkEscalations],
];

/** Runs every job once. Several open tabs share the clock, so the work is not done twice. */
export async function runJobs({ force = false } = {}) {
  if (LIVE) return force ? live.runJobs() : false;
  const last = read(KEY, { at: 0 });
  if (!force && Date.now() - last.at < EVERY - 5000) return false;
  write(KEY, { at: Date.now(), errors: [] });
  const errors = [];
  for (const [name, fn] of JOBS) {
    try { await fn(); } catch (e) { errors.push(`${name}: ${e.message}`); console.error('Job failed', name, e); }
  }
  write(KEY, { at: Date.now(), errors });
  return true;
}
export const jobsStatus = () => read(KEY, { at: 0, errors: [] });

let timer = null;
export function startJobs() {
  if (LIVE) return; // the API runs the jobs
  if (timer) return;
  setTimeout(runJobs, 2000);
  timer = setInterval(runJobs, EVERY);
}
