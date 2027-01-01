// The playback bar: the year as a mountain range, laid out in film time. For one activity, its own ups and downs.
// Height = hours trained around that date. Each featured race is a summit with a flag.

const BINS = 240, HEIGHT = 40;

/** Heights from 0 to 1 across the film. Flat before and after the year itself. */
export function ridgeHeights({ acts, beats, time, heights }) {
  if (heights) return heights; // a film of one activity brings its own
  const DAY = 864e5, h = new Float64Array(BINS); if (!acts.length) return Array.from(h);
  const load = d => acts.reduce((s, a) => s + Math.sqrt(a.moving) * Math.exp(-(((d - a.date) / DAY / 4) ** 2)), 0);
  let k = 0;
  for (let i = 0; i < BINS; i++) {
    const t = i / (BINS - 1) * time.length; if (t < time.intro || t > time.finale) continue;
    while (k < acts.length - 1 && acts[k + 1].t0 <= t) k++;
    // The date the film has reached, gliding from one activity to the next.
    const a = acts[k], b = acts[k + 1], u = b && t > a.t0 ? (t - a.t0) / (b.t0 - a.t0) : 0;
    h[i] = load(+a.date + (b ? (b.date - a.date) * u : 0)) * Math.min(1, (t - time.intro) * 2, (time.finale - t) * 2);
  }
  const top = Math.max(...h, 1), races = beats.filter(b => b.kind === 'race');
  return Array.from(h, (v, i) => Math.max(v / top * .7, ...races.map(b => Math.exp(-((Math.abs(i / (BINS - 1) * time.length - b.slam) / (time.length / 38)) ** 1.2)))));
}

export function drawRidge(box, timeline) {
  const d = `M0 ${HEIGHT}` + ridgeHeights(timeline).map((v, i) => `L${(i / (BINS - 1) * 300).toFixed(1)} ${(HEIGHT - 3 - v * (HEIGHT - 9)).toFixed(1)}`).join('') + `L300 ${HEIGHT}Z`;
  for (const p of box.querySelectorAll('path')) p.setAttribute('d', d);
  box.querySelectorAll('.flag').forEach(f => f.remove());
  for (const b of timeline.beats) if (b.kind === 'race') {
    const f = document.createElement('i'); f.className = 'flag'; f.dataset.t = b.slam; f.style.left = `${b.slam / timeline.time.length * 100}%`; box.append(f);
  }
}

export function moveRidge(box, t, length) {
  const p = t / length * 100;
  box.querySelector('.done').style.clipPath = `inset(0 ${100 - p}% 0 0)`;
  box.querySelector('.head').style.transform = `translateX(${p}%)`;
  for (const f of box.querySelectorAll('.flag')) f.classList.toggle('on', t >= +f.dataset.t);
}
