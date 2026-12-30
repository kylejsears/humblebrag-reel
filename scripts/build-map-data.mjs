// Only needed if you want to regenerate data/land.js or data/places.js.
// Usage: npm i --no-save world-atlas topojson-client
//        node scripts/build-map-data.mjs path/to/ne_10m_populated_places_simple.geojson
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';
const topo = JSON.parse(fs.readFileSync(createRequire(import.meta.url).resolve('world-atlas/land-50m.json')));
const f = feature(topo, topo.objects.land), out = [];
for (const { geometry: g } of f.features ?? [f]) for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) for (const ring of poly) {
  if (ring.length <= 5) continue;
  // Undo jumps across the date line, so Siberia and Antarctica don't smear across the map.
  let turn = 0; const r = ring.map(([x, y], i) => { if (i) { const d = x - ring[i - 1][0]; if (d > 180) turn -= 360; if (d < -180) turn += 360; } return [x + turn, y]; });
  if (Math.abs(r.at(-1)[0] - r[0][0]) > 180) r.push([r.at(-1)[0], -90], [r[0][0], -90]); // Antarctica circles the pole
  const xs = r.map(p => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
  for (const s of [-360, 0, 360]) if (hi + s > -180 && lo + s < 180) out.push(r.flatMap(([x, y]) => [+(x + s).toFixed(2), +y.toFixed(2)]));
}
fs.writeFileSync('data/land.js', '// World coastlines from Natural Earth (public domain). Each ring is [lon,lat,lon,lat,...].\nexport default ' + JSON.stringify(out) + ';\n');
if (process.argv[2]) {
  const p = JSON.parse(fs.readFileSync(process.argv[2])).features.map(({ properties: q, geometry: g }) => [q.name, +g.coordinates[1].toFixed(3), +g.coordinates[0].toFixed(3), q.scalerank]);
  fs.writeFileSync('data/places.js', '// Towns and cities from Natural Earth (public domain): [name, lat, lon, rank (0 = biggest)].\nexport default ' + JSON.stringify(p) + ';\n');
}
