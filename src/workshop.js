// Hands heavy work to background threads and remembers the results. If a browser won't start a
// thread (or this is the single-file version), the same work runs on the page instead.
import * as here from './relief.js';

const phone = globalThis.matchMedia?.('(pointer: coarse)').matches, HANDS = phone ? 2 : Math.min(4, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 4) - 2));
let hands = null, next = 0;
function hire() {
  if (hands) return hands;
  try { hands = Array.from({ length: HANDS }, () => { const w = new Worker(new URL('./relief-worker.js', import.meta.url), { type: 'module' }), jobs = new Map();
    w.onmessage = ({ data: d }) => { const j = jobs.get(d.id); jobs.delete(d.id); d.error ? j.no(new Error(d.error)) : j.ok(d.out); };
    w.onerror = e => { e.preventDefault?.(); hands = []; for (const j of jobs.values()) j.no(new Error('NO_WORKER')); jobs.clear(); };
    return { w, jobs }; }); } catch { hands = []; }
  return hands;
}
async function run(kind, args) {
  const all = hire(), local = async () => { await new Promise(r => setTimeout(r)); return kind === 'relief' ? here.relief(args) : here.worldMap(args); };
  if (!all.length) return local();
  const hand = all.reduce((a, b) => b.jobs.size < a.jobs.size ? b : a), id = ++next;
  try { return await new Promise((ok, no) => { hand.jobs.set(id, { ok, no }); hand.w.postMessage({ id, kind, args }); }); } catch (e) { if (e.message !== 'NO_WORKER') throw e; return local(); }
}

/** Keeps the last few results. Changing the length or a race then reuses every landscape that didn't change. */
function shelf(max) {
  const kept = new Map();
  return (key, make) => {
    const hit = kept.get(key); if (hit) { kept.delete(key); kept.set(key, hit); return hit; }
    const job = make(); kept.set(key, job); job.then(r => { if (r.ok === false) kept.delete(key); }, () => kept.delete(key));
    while (kept.size > max) kept.delete(kept.keys().next().value);
    return job;
  };
}
const reliefs = shelf(phone ? 6 : 20), maps = shelf(phone ? 1 : 2);
export const makeRelief = (key, args) => reliefs(key, () => run('relief', args));
export const makeWorld = theme => maps(theme.sea + theme.mid + theme.settled, () => run('world', { sea: theme.sea, mid: theme.mid, settled: theme.settled }));
