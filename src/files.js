// Opens what the person gives us: a .zip, or the already-unzipped folder.
// (Safari on a Mac unzips downloads by itself, so the folder case is common.)
// Only the pieces we need are read, so an export full of photos still opens fast.
import { inflateSync } from '../vendor/fflate.min.js';

const u16 = (v, o) => v.getUint16(o, true), u32 = (v, o) => v.getUint32(o, true);
const u64 = (v, o) => Number(v.getBigUint64(o, true));
const bytes = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
const view = u => new DataView(u.buffer, u.byteOffset, u.byteLength);

/** Streams a blob while reporting how much has been read, 0..1. */
function counted(blob, onProgress) {
  let n = 0;
  return blob.stream().pipeThrough(new TransformStream({ transform(c, ctl) { n += c.length; onProgress(n / blob.size); ctl.enqueue(c); } }));
}

/** Returns a Map of path -> function that reads that file's bytes. */
export async function openZip(blob) {
  const tailStart = Math.max(0, blob.size - 65557);
  const tail = await bytes(blob, tailStart, blob.size), tv = view(tail);
  let e = tail.length - 22;
  while (e >= 0 && u32(tv, e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('NOT_A_ZIP');
  let count = u16(tv, e + 10), size = u32(tv, e + 12), start = u32(tv, e + 16);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) { // very large exports ("zip64")
    const loc = e - 20;
    if (loc < 0 || u32(tv, loc) !== 0x07064b50) throw new Error('NOT_A_ZIP');
    const at = u64(tv, loc + 8), z = view(await bytes(blob, at, at + 56));
    count = u64(z, 32); size = u64(z, 40); start = u64(z, 48);
  }
  const dir = await bytes(blob, start, start + size), dv = view(dir), out = new Map();
  for (let p = 0, i = 0; i < count && p + 46 <= dir.length && u32(dv, p) === 0x02014b50; i++) {
    const method = u16(dv, p + 10), nl = u16(dv, p + 28), xl = u16(dv, p + 30), cl = u16(dv, p + 32);
    let csize = u32(dv, p + 20), usize = u32(dv, p + 24), off = u32(dv, p + 42);
    const name = new TextDecoder().decode(dir.subarray(p + 46, p + 46 + nl));
    for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) {
      const id = u16(dv, x), len = u16(dv, x + 2); let q = x + 4;
      if (id === 1) {
        if (usize === 0xffffffff) { usize = u64(dv, q); q += 8; }
        if (csize === 0xffffffff) { csize = u64(dv, q); q += 8; }
        if (off === 0xffffffff) off = u64(dv, q);
      }
      x += 4 + len;
    }
    if (!name.endsWith('/')) {
      const part = async () => { const h = view(await bytes(blob, off, off + 30)), s = off + 30 + u16(h, 26) + u16(h, 28); return blob.slice(s, s + csize); };
      const read = async () => { const raw = new Uint8Array(await (await part()).arrayBuffer()); return method === 0 ? raw : inflateSync(raw); };
      // For files too big to hold in memory (Apple Health's main file).
      read.stream = async (onProgress = () => {}) => { const s = counted(await part(), onProgress); return method === 0 ? s : s.pipeThrough(new DecompressionStream('deflate-raw')); };
      // For a zip inside the zip (Garmin). Stored ones are read in place, without a copy.
      read.blob = async () => method === 0 ? part() : new Response(await read.stream()).blob();
      out.set(name, read);
    }
    p += 46 + nl + xl + cl;
  }
  return out;
}

export function openFileList(files) {
  const out = new Map();
  for (const f of files) {
    const read = async () => new Uint8Array(await f.arrayBuffer());
    read.stream = async (onProgress = () => {}) => counted(f, onProgress);
    read.blob = async () => f;
    out.set(f.webkitRelativePath || f.relPath || f.name, read);
  }
  return out;
}

/** Turns a drag-and-drop into either a zip or a folder's worth of files. */
export async function filesFromDrop(dt) {
  const entries = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some(e => e.isDirectory)) return [...dt.files];
  const files = [];
  const walk = async (e, path) => {
    if (e.isFile) {
      const f = await new Promise((ok, no) => e.file(ok, no));
      Object.defineProperty(f, 'relPath', { value: path + f.name }); files.push(f);
    } else {
      const r = e.createReader();
      for (;;) {
        const batch = await new Promise((ok, no) => r.readEntries(ok, no));
        if (!batch.length) break;
        for (const c of batch) await walk(c, path + e.name + '/');
      }
    }
  };
  for (const e of entries) await walk(e, '');
  return files;
}
