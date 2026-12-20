// Builds data/berlin.json from the raw Overpass extracts in tools/raw/.
// Run: tools/fetch-osm.sh && node tools/build-data.mjs
import fs from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
const raw = (n) => JSON.parse(fs.readFileSync(`${here}raw/${n}.json`, 'utf8')).elements;
const R = 6371008.8, LA0 = 52.52, LO0 = 13.405, K = Math.cos(LA0 * Math.PI / 180);
const xy = (la, lo) => [(lo - LO0) * Math.PI / 180 * R * K, (la - LA0) * Math.PI / 180 * R];
const dist = (a, b) => { const p = xy(a.la, a.lo), q = xy(b.la, b.lo); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
const r5 = (v) => Math.round(v * 1e5) / 1e5;

// --- geometry helpers ---------------------------------------------------
function simplify(pts, tol) { // Douglas-Peucker on [{lat,lon}]
  if (pts.length < 3) return pts;
  const P = pts.map((p) => xy(p.lat, p.lon)), keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      let t = l2 ? ((P[i][0] - ax) * dx + (P[i][1] - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(P[i][0] - ax - t * dx, P[i][1] - ay - t * dy);
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const flat = (pts) => pts.flatMap((p) => [r5(p.lat), r5(p.lon)]);
function stitch(ways) { // join way geometries into rings / lines
  const segs = ways.filter((w) => w && w.length > 1).map((w) => w.slice()), out = [];
  const key = (p) => p.lat.toFixed(7) + ',' + p.lon.toFixed(7);
  while (segs.length) {
    let cur = segs.pop(), grown = true;
    while (grown && key(cur[0]) !== key(cur[cur.length - 1])) {
      grown = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], e = key(cur[cur.length - 1]), b = key(cur[0]);
        if (key(s[0]) === e) cur = cur.concat(s.slice(1));
        else if (key(s[s.length - 1]) === e) cur = cur.concat(s.slice().reverse().slice(1));
        else if (key(s[s.length - 1]) === b) cur = s.concat(cur.slice(1));
        else if (key(s[0]) === b) cur = s.slice().reverse().concat(cur.slice(1));
        else continue;
        segs.splice(i, 1); grown = true; break;
      }
    }
    out.push(cur);
  }
  return out;
}
const outerWays = (el) => el.type === 'way' ? [el.geometry] : (el.members || []).filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.geometry);
const rings = (el, tol) => stitch(outerWays(el)).map((r) => simplify(r, tol)).filter((r) => r.length >= 4).map(flat);
function inRings(la, lo, rs) {
  let c = false;
  for (const r of rs) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i], xi = r[i + 1], yj = r[j], xj = r[j + 1];
    if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const centroid = (rs) => { let a = 0, b = 0, n = 0; for (const r of rs) for (let i = 0; i < r.length; i += 2) { a += r[i]; b += r[i + 1]; n++; } return { la: a / n, lo: b / n }; };

// --- admin ----------------------------------------------------------------
const admin = raw('admin');
const be = admin.find((e) => e.tags?.['ISO3166-2'] === 'DE-BE');
const berlin = rings(be, 8);
const lvl = (n) => admin.filter((e) => e.tags?.admin_level === String(n) && e.tags.name)
  .map((e) => ({ n: e.tags.name, r: rings(e, 5) })).filter((a) => a.r.length && (() => { const c = centroid(a.r); return inRings(c.la, c.lo, berlin); })())
  .sort((a, b) => a.n.localeCompare(b.n));
const bezirke = lvl(9), ortsteile = lvl(10);
const inBerlin = (la, lo) => inRings(la, lo, berlin);

// --- stations ---------------------------------------------------------------
const norm = (s) => s.replace(/^(S\+U|U\+S|S|U)\s+/, '').replace(/^Berlin[- ,]+/, '').replace(/\s*\(Berlin\)\s*/g, ' ')
  .replace(/\s*\[.*?\]\s*/g, ' ').replace(/\s+/g, ' ').trim();
const stations = [];
function addStation(name, type, la, lo) {
  const n = norm(name); if (!n) return null;
  const lim = type === 'T' ? 350 : 600;
  let s = stations.find((x) => x.n === n && dist(x, { la, lo }) < lim);
  if (!s) { s = { n, t: '', la: 0, lo: 0, pts: [], l: new Set() }; stations.push(s); }
  if (!s.t.includes(type)) s.t += type;
  s.pts.push([la, lo, type]);
  // Position: prefer rail nodes over tram stop nodes.
  const pr = s.pts.some((p) => p[2] !== 'T') ? s.pts.filter((p) => p[2] !== 'T') : s.pts;
  s.la = pr.reduce((a, p) => a + p[0], 0) / pr.length; s.lo = pr.reduce((a, p) => a + p[1], 0) / pr.length;
  return s;
}
for (const e of raw('stations')) {
  const t = e.tags; if (t.disused === 'yes' || t.abandoned === 'yes' || t.railway === undefined) continue;
  if (t.usage === 'tourism' || t.station === 'miniature' || t.tourism || t.railway === 'halt' && t.request_stop === 'museum') continue;
  let type = 'R';
  if (t.railway === 'tram_stop') type = 'T';
  else if (t.station === 'subway' || t.subway === 'yes') type = 'U';
  else if (t.station === 'light_rail' || t.light_rail === 'yes') type = 'S';
  else if (t.station === 'funicular' || t.station === 'monorail') continue;
  addStation(t.name, type, e.lat, e.lon);
}

// --- lines --------------------------------------------------------------------
const routes = raw('routes'), nodes = new Map();
for (const e of routes) if (e.type === 'node') nodes.set(e.id, e);
const lineMap = new Map();
const typeOf = { subway: 'U', light_rail: 'S', train: 'R', tram: 'T' };
for (const e of routes) {
  if (e.type !== 'relation') continue;
  const t = e.tags, ty = typeOf[t.route]; let ref = (t.ref || '').replace(/\s+/g, '');
  if (!ty || !ref) continue;
  if (ty === 'R' && !/^(RE|RB|FEX|IRE)\d*/.test(ref)) continue; // no ICE/IC/night trains
  if (ty === 'S' && !/^S\d/.test(ref)) continue;
  if (ty === 'U' && !/^U\d/.test(ref)) continue;
  if (ty === 'T' && !/^(M?\d+)$/.test(ref)) continue;
  const stops = [];
  for (const m of e.members) {
    if (m.type !== 'node' || !/^stop/.test(m.role || '')) continue;
    const nd = nodes.get(m.ref); if (!nd) continue;
    const p = { la: nd.lat, lo: nd.lon };
    let best = -1, bd = 450;
    stations.forEach((s, i) => { if (!s.t.includes(ty)) return; const d = dist(s, p); if (d < bd) { bd = d; best = i; } });
    if (best < 0) stations.forEach((s, i) => { const d = dist(s, p); if (d < 200 && d < bd) { bd = d; best = i; } });
    if (best >= 0 && stops[stops.length - 1] !== best) stops.push(best);
  }
  if (stops.length < 2) continue;
  const key = ty + ':' + ref;
  if (!lineMap.has(key)) lineMap.set(key, { ref, t: ty, variants: [] });
  lineMap.get(key).variants.push(stops);
}
const lines = [...lineMap.values()].map((l) => {
  l.variants.sort((a, b) => b.length - a.length);
  const all = [...new Set(l.variants.flat())];
  // keep the longest variant plus any variant that adds stations not yet covered
  const seen = new Set(), paths = [];
  for (const v of l.variants) if (v.some((s) => !seen.has(s))) { paths.push(v); v.forEach((s) => seen.add(s)); }
  return { ref: l.ref, t: l.t, s: all, p: paths };
}).sort((a, b) => a.t.localeCompare(b.t) || a.ref.localeCompare(b.ref, 'de', { numeric: true }));
lines.forEach((l) => l.s.forEach((i) => stations[i].l.add(l.ref)));

// Drop stations that no kept line serves (freight halts, museum railways ...), then re-index.
const keepIdx = stations.map((s) => s.l.size > 0), remap = []; let k = 0;
stations.forEach((s, i) => { remap[i] = keepIdx[i] ? k++ : -1; });
const stOut = stations.filter((_, i) => keepIdx[i]).map((s) => ({ n: s.n, t: s.t, la: r5(s.la), lo: r5(s.lo), b: inBerlin(s.la, s.lo) ? 1 : 0, l: [...s.l] }));
for (const l of lines) { l.s = l.s.map((i) => remap[i]); l.p = l.p.map((v) => v.map((i) => remap[i])); }

// --- POIs -----------------------------------------------------------------------
const poi = { museum: [], zoo: [], aquarium: [], theme_park: [], library: [], cinema: [], hospital: [], golf: [], consulate: [], peak: [], park: [], airport: [{ n: 'Flughafen Berlin Brandenburg (BER)', la: 52.36480, lo: 13.50970 }] };
const seen = new Set();
for (const e of raw('poi')) {
  const t = e.tags || {}, la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon; if (la == null) continue;
  let set = null;
  if (t.tourism === 'museum') set = 'museum'; else if (t.tourism === 'zoo') set = 'zoo'; else if (t.tourism === 'aquarium') set = 'aquarium';
  else if (t.tourism === 'theme_park') set = 'theme_park'; else if (t.amenity === 'library') set = 'library';
  else if (t.amenity === 'cinema') set = 'cinema'; else if (t.amenity === 'hospital') set = 'hospital';
  else if (t.leisure === 'golf_course') set = 'golf'; else if (t.natural === 'peak') set = 'peak';
  else if (/^(embassy|consulate)$/.test(t.diplomatic || '') || t.office === 'diplomatic') { if (/honorary/.test((t.diplomatic || '') + (t.consulate || '') + (t['diplomatic:type'] || ''))) continue; set = 'consulate'; }
  if (!set) continue;
  if (set === 'zoo' && (/petting|enclosure|aviary|falconry/.test(t.zoo || '') || /gehege|streichel|bauernhof|voliere|wild|kleintier|ziegen|pfauen|mini zoo|tierhof|fuchs|natur/i.test(t.name || ''))) continue;
  if (t.access === 'private' || t.disused === 'yes' || (set === 'library' && t.access === 'no')) continue;
  const n = t.name || t['name:de'] || (set === 'golf' ? 'Golfplatz' : set === 'consulate' ? (t.country ? 'Botschaft ' + t.country : 'Botschaft') : '');
  if (!n) continue;
  const key = set + '|' + n + '|' + Math.round(la * 500) + '|' + Math.round(lo * 300); if (seen.has(key)) continue; seen.add(key);
  poi[set].push({ n, la: r5(la), lo: r5(lo) });
}
for (const e of raw('parks')) {
  const rs = rings(e, 20); if (!rs.length || !e.tags?.name) continue;
  const b = e.bounds; const c = b ? { la: (b.minlat + b.maxlat) / 2, lo: (b.minlon + b.maxlon) / 2 } : centroid(rs);
  const diag = b ? dist({ la: b.minlat, lo: b.minlon }, { la: b.maxlat, lo: b.maxlon }) : 100;
  if (diag < 80) continue; // pocket greens are not "parks" on a map app
  poi.park.push({ n: e.tags.name, la: r5(c.la), lo: r5(c.lo) });
}
for (const k in poi) poi[k].sort((a, b) => a.n.localeCompare(b.n));

// --- water, high-speed rail, borders -----------------------------------------------
const water = { poly: [], line: [] };
for (const e of raw('water')) {
  const t = e.tags || {}; if (!t.name) continue;
  if (t.waterway) { const g = simplify(e.geometry, 10); if (g.length > 1) water.line.push(flat(g)); continue; }
  if (/pool|basin|wastewater|reservoir_covered/.test(t.water || '') || t.leisure === 'swimming_pool') continue;
  const b = e.bounds; if (b && dist({ la: b.minlat, lo: b.minlon }, { la: b.maxlat, lo: b.maxlon }) < 60) continue;
  for (const r of rings(e, 10)) water.poly.push(r);
}
const hsr = stitch(raw('hsr').map((e) => e.geometry)).map((l) => flat(simplify(l, 15)));
// Germany/Poland border (Oder-Neisse line), coarse hand-made polyline: good to a few km.
const intl = [[53.93, 14.22, 53.70, 14.27, 53.33, 14.40, 53.25, 14.43, 53.06, 14.37, 52.87, 14.14, 52.85, 14.12, 52.67, 14.43, 52.58, 14.64, 52.42, 14.53, 52.35, 14.55, 52.15, 14.69, 52.07, 14.76, 51.95, 14.72, 51.74, 14.65, 51.55, 14.72, 51.15, 14.99, 50.87, 14.82]];

const out = {
  meta: { built: new Date().toISOString().slice(0, 10), source: '© OpenStreetMap contributors (ODbL)', center: [LA0, LO0] },
  stations: stOut, lines, berlin, bezirke, ortsteile, poi, water, hsr, intl,
};
fs.mkdirSync(`${here}../data`, { recursive: true });
fs.writeFileSync(`${here}../data/berlin.json`, JSON.stringify(out));
const cnt = (t) => stOut.filter((s) => s.t.includes(t)).length;
console.log('stations', stOut.length, 'U', cnt('U'), 'S', cnt('S'), 'R', cnt('R'), 'T', cnt('T'), 'inBerlin', stOut.filter((s) => s.b).length);
console.log('lines', lines.length, lines.map((l) => l.ref + ':' + l.s.length).join(' '));
console.log('bezirke', bezirke.length, 'ortsteile', ortsteile.length, 'berlin rings', berlin.length);
console.log('poi', Object.entries(poi).map(([k, v]) => k + ':' + v.length).join(' '));
console.log('water poly', water.poly.length, 'line', water.line.length, 'hsr', hsr.length);
console.log('size', (fs.statSync(`${here}../data/berlin.json`).size / 1024).toFixed(0), 'KB');
