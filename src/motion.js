// Small movements that make changes on the page easy to follow. All of them respect "reduce motion".
const still = matchMedia('(prefers-reduced-motion: reduce)');
export const EASE = 'cubic-bezier(.22, 1, .36, 1)';
const move = (e, frames, ms, delay = 0) => still.matches ? null : e.animate(frames, { duration: ms, delay, easing: EASE, fill: 'backwards' });

/** A panel arrives: its parts fade in and rise a little, one after the other. */
export function enter(panel) {
  [...panel.children].filter(e => !e.hidden && !e.matches('.sr')).forEach((e, i) => move(e, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 420, Math.min(i, 6) * 45));
}
export const appear = e => move(e, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 300);

/** Changes words with a soft fade, and only when they really change. */
export function say(e, text) {
  if (e.textContent === text) return; const had = e.textContent; e.textContent = text;
  if (had) move(e, [{ opacity: 0 }, { opacity: 1 }], 350);
}

/**
 * Runs a change to the lists in the editor, then glides everything from where it was to where it is.
 * Rows and cards are matched by data-id or data-key. New ones fade in.
 */
let depth = 0;
export function glide(root, change) {
  if (still.matches || root.hidden || depth) return change();
  const name = e => e.dataset.id ? `i${e.dataset.id}` : e.dataset.key != null ? `k${e.dataset.key}` : null;
  const parts = () => [...root.children].filter(e => !e.hidden && !e.matches('.sr')), items = () => [...root.querySelectorAll('[data-id], [data-key]')];
  const top = root.getBoundingClientRect(), at = e => { const r = e.getBoundingClientRect(); return { x: r.x - top.x, y: r.y - top.y }; };
  const partsWere = new Map(parts().map(e => [e, at(e)])), were = new Map(items().map(e => [name(e), { ...at(e), part: partsWere.get(parts().find(p => p.contains(e))) }]));
  depth++; let out; try { out = change(); } finally { depth--; }
  const now = root.getBoundingClientRect(), here = e => { const r = e.getBoundingClientRect(); return { x: r.x - now.x, y: r.y - now.y, seen: r.bottom > -200 && r.top < innerHeight + 200 }; };
  const jobs = [], partsNow = new Map(parts().map(e => [e, here(e)]));
  for (const [e, p] of partsNow) { const was = partsWere.get(e); if (!p.seen) continue; if (!was) jobs.push([e, null]); else if (Math.abs(was.y - p.y) > 1) jobs.push([e, 0, was.y - p.y]); }
  for (const e of items()) {
    const p = here(e), part = partsNow.get(parts().find(q => q.contains(e))), was = were.get(name(e)); if (!p.seen || !part) continue;
    if (!was) jobs.push([e, null]);
    // The section it sits in glides too, so only move it by what's left.
    else { const dx = was.x - p.x, dy = (was.y - (was.part?.y ?? 0)) - (p.y - part.y); if (Math.abs(dx) + Math.abs(dy) > 1) jobs.push([e, dx, dy]); }
  }
  for (const [e, dx, dy] of jobs) dx === null ? move(e, [{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], 350) : move(e, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], 420);
  return out;
}

/** Puts a new film over the old one and fades it in. */
export function dissolve(frame, canvas) {
  const old = [...frame.querySelectorAll('canvas')]; for (const c of old) c.removeAttribute('id');
  (old.at(-1) ?? frame.firstChild).after(canvas);
  const done = () => { for (const c of old) c.remove(); frame.classList.add('ready'); };
  if (!move(canvas, [{ opacity: 0 }, { opacity: 1 }], 550)) return done(); setTimeout(done, 560);
}
