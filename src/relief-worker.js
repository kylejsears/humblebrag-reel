// Runs relief.js on a background thread, so the page stays smooth while mountains are made.
import { relief, worldMap } from './relief.js';

onmessage = ({ data: { id, kind, args } }) => {
  try {
    const out = kind === 'relief' ? relief(args) : worldMap(args);
    postMessage({ id, out }, kind === 'relief' ? [out.px, out.Z, out.pos, out.uv, out.idx].map(a => a.buffer) : [out.buffer]);
  } catch (e) { postMessage({ id, error: String(e?.message ?? e) }); }
};
