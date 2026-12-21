// Geometry and question logic. Pure functions, no DOM: also used by the tests.
// Points are {la, lo}. Polygons/lines are flat arrays [la, lo, la, lo, ...].
import { item } from './rules.js';

const R = 6371008.8, RAD = Math.PI / 180;
export function dist(a, b) {
  const dla = (b.la - a.la) * RAD, dlo = (b.lo - a.lo) * RAD;
  const h = Math.sin(dla / 2) ** 2 + Math.cos(a.la * RAD) * Math.cos(b.la * RAD) * Math.sin(dlo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
// Local flat projection around Berlin (error well below 0.1 % inside the city).
const LA0 = 52.52, LO0 = 13.405, K = Math.cos(LA0 * RAD);
export const toXY = (p) => [(p.lo - LO0) * RAD * R * K, (p.la - LA0) * RAD * R];
export const toLL = (x, y) => ({ la: LA0 + y / R / RAD, lo: LO0 + x / (R * K) / RAD });
export function dest(p, bearingDeg, d) { // point d metres from p
  const [x, y] = toXY(p), b = bearingDeg * RAD;
  return toLL(x + Math.sin(b) * d, y + Math.cos(b) * d);
}

export function inRings(p, rings) {
  let c = false; const la = p.la, lo = p.lo;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i], xi = r[i + 1], yj = r[j], xj = r[j + 1];
    if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export function nearest(pts, p, skip = -1) {
  let bi = -1, bd = Infinity;
  for (let i = 0; i < pts.length; i++) { if (i === skip) continue; const d = dist(pts[i], p); if (d < bd) { bd = d; bi = i; } }
  return { i: bi, d: bd, p: pts[bi] };
}

// ---- line layers (borders, water, rail): distance from a point to many polylines
function makeLayer(lines, polys = []) {
  const L = [];
  for (const f of lines) {
    const n = f.length / 2, a = new Float64Array(n * 2); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const [x, y] = toXY({ la: f[2 * i], lo: f[2 * i + 1] }); a[2 * i] = x; a[2 * i + 1] = y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    L.push({ a, x0, y0, x1, y1 });
  }
  return { L, lines, polys };
}
export function distToLayer(p, layer, stopBelow = 0) {
  if (layer.polys.length && inRings(p, layer.polys)) return 0;
  const [px, py] = toXY(p); let best = Infinity;
  for (const l of layer.L) {
    const bx = Math.max(l.x0 - px, 0, px - l.x1), by = Math.max(l.y0 - py, 0, py - l.y1);
    if (bx * bx + by * by >= best * best) continue;
    const a = l.a;
    for (let i = 0; i + 3 < a.length; i += 2) {
      const ax = a[i], ay = a[i + 1], dx = a[i + 2] - ax, dy = a[i + 3] - ay, l2 = dx * dx + dy * dy;
      let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      if (d < best) { best = d; if (best < stopBelow) return best; }
    }
  }
  return best;
}

// ---- Voronoi cell of pts[idx] as a flat lat/lon ring (convex clipping)
export function voronoiCell(pts, idx) {
  const c = toXY(pts[idx]), B = 400000;
  let poly = [[c[0] - B, c[1] - B], [c[0] + B, c[1] - B], [c[0] + B, c[1] + B], [c[0] - B, c[1] + B]];
  for (let j = 0; j < pts.length && poly.length; j++) {
    if (j === idx) continue;
    const q = toXY(pts[j]), nx = q[0] - c[0], ny = q[1] - c[1];
    if (nx * nx + ny * ny < 1) continue; // same spot
    const k = (q[0] * q[0] + q[1] * q[1] - c[0] * c[0] - c[1] * c[1]) / 2; // keep n.x <= k
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = nx * a[0] + ny * a[1] - k, db = nx * b[0] + ny * b[1] - k;
      if (da <= 0) out.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    poly = out;
  }
  const flat = [];
  for (const [x, y] of poly) { const p = toLL(x, y); flat.push(p.la, p.lo); }
  return flat;
}

// ---- game context ---------------------------------------------------------
// game: { size, types: 'USRT', area: 'berlin'|'region', excluded: {set: [names]} }
export function makeCtx(data, game) {
  const types = game.types || 'USRT', berlinOnly = game.area !== 'region';
  const stations = data.stations.filter((s) => [...s.t].some((t) => types.includes(t)) && (!berlinOnly || s.b));
  const byName = new Map(stations.map((s) => [s.n, s]));
  const ex = game.excluded || {};
  const sets = {};
  for (const k in data.poi) {
    sets[k] = data.poi[k].filter((p) => !(ex[k] || []).includes(p.n) && (!berlinOnly || k === 'airport' || inRings(p, data.berlin)));
  }
  sets.rail = data.stations.filter((s) => /[USR]/.test(s.t) && (!berlinOnly || s.b));
  const bezRings = data.bezirke.flatMap((b) => b.r);
  const layers = {
    land: makeLayer(data.berlin), bezirk: makeLayer(bezRings),
    water: makeLayer([...data.water.poly, ...data.water.line], data.water.poly),
    hsr: makeLayer(data.hsr), intl: makeLayer(data.intl),
  };
  const lines = data.lines.filter((l) => types.includes(l.t)).map((l) => ({ ...l, names: l.s.map((i) => data.stations[i].n) }));
  return { data, game, stations, byName, sets, layers, lines, zone: game.size === 'L' ? 1000 : 500, cache: new Map() };
}
const polyIndex = (list, p) => list.findIndex((a) => inRings(p, a.r));
export const adminName = (ctx, lvl, p) => {
  if (lvl === 'land') return inRings(p, ctx.data.berlin) ? 'Berlin' : 'Brandenburg';
  const l = lvl === 'bezirk' ? ctx.data.bezirke : ctx.data.ortsteile, i = polyIndex(l, p);
  return i < 0 ? null : l[i].n;
};
export const nearestStation = (ctx, p) => nearest(ctx.stations, p);
export const lineByRef = (ctx, ref) => ctx.lines.find((l) => l.ref === ref);

// ---- evaluating a question --------------------------------------------------
// q: { cat, item, d?, pos?, from?, to?, line?, len? }   hider: {la,lo}   hst: hider's station
// Returns { ans, text, margin } where margin (metres) says how close the call is,
// or { ans: null, text } when the app cannot decide.
export function evaluate(q, hider, hst, ctx) {
  const it = item(q.cat, q.item) || {}, auto = it.auto || '';
  const S = q.pos;
  if (q.cat === 'radar') {
    const d = dist(S, hider);
    return { ans: d <= q.d ? 'yes' : 'no', margin: Math.abs(d - q.d), text: `You are ${fmt(d)} from the seekers (radar ${fmt(q.d)}).` };
  }
  if (q.cat === 'thermometer') {
    const d1 = dist(q.from, hider), d2 = dist(q.to, hider);
    return { ans: d2 < d1 ? 'hotter' : 'colder', margin: Math.abs(d1 - d2) / 2, text: `Start was ${fmt(d1)} from you, end is ${fmt(d2)}.` };
  }
  if (auto === 'manual' || q.cat === 'photos') return { ans: null, text: it.help || 'Answer this one yourself.' };
  if (auto === 'line') {
    if (!hst) return { ans: null, text: 'Set your station first.' };
    const l = lineByRef(ctx, q.line); if (!l) return { ans: null, text: 'Unknown line.' };
    const on = l.names.includes(hst.n);
    return { ans: on ? 'yes' : 'no', margin: Infinity, text: `${q.line} ${on ? 'stops' : 'does not stop'} at ${hst.n}. Check express/short runs yourself.` };
  }
  if (auto === 'namelen') {
    if (!hst) return { ans: null, text: 'Set your station first.' };
    return { ans: hst.n.length === q.len ? 'yes' : 'no', margin: Infinity, text: `"${hst.n}" has ${hst.n.length} characters, the seekers' station has ${q.len}.` };
  }
  if (auto.startsWith('admin:')) {
    const lvl = auto.slice(6), a = adminName(ctx, lvl, S), b = adminName(ctx, lvl, hider);
    if (a == null || b == null) return { ans: null, text: 'One of you is outside the mapped districts.' };
    return { ans: a === b ? 'yes' : 'no', margin: lvl === 'land' ? distToLayer(hider, ctx.layers.land) : borderDist(ctx, lvl, hider), text: `Seekers: ${a}. You: ${b}.` };
  }
  if (auto.startsWith('border:')) {
    const layer = ctx.layers[auto.slice(7)];
    const ds = q.sd ?? distToLayer(S, layer), dh = distToLayer(hider, layer);
    return { ans: dh < ds ? 'closer' : 'further', margin: Math.abs(dh - ds), text: `Seekers: ${fmt(ds)}. You: ${fmt(dh)}.` };
  }
  if (auto.startsWith('poi:')) {
    const set = ctx.sets[auto.slice(4)] || [];
    if (q.cat === 'tentacles') {
      const cand = set.filter((p) => dist(p, S) <= q.d);
      if (!cand.length) return { ans: 'none', margin: Infinity, text: 'No such place within range of the seekers (null answer).' };
      const d = dist(S, hider);
      if (d > q.d) return { ans: 'out', margin: d - q.d, text: `You are ${fmt(d)} away: not within reach.` };
      const n = nearest(cand, hider), n2 = cand.length > 1 ? nearest(cand, hider, n.i) : { d: Infinity };
      return { ans: n.p.n, margin: Math.min(q.d - d, (n2.d - n.d) / 2), text: `Your nearest of ${cand.length} in range: ${n.p.n} (${fmt(n.d)}).`, options: cand.map((p) => p.n) };
    }
    if (!set.length) return { ans: 'none', margin: Infinity, text: 'None inside the play area (null answer).' };
    const ns = nearest(set, S), nh = nearest(set, hider);
    if (q.cat === 'matching') {
      const same = samePlace(ns.p, nh.p);
      const other = same ? (set.length > 1 ? nearest(set, hider, nh.i).d : Infinity) : dist(hider, ns.p);
      return { ans: same ? 'yes' : 'no', margin: Math.abs(other - nh.d) / 2, text: `Seekers' nearest: ${ns.p.n}. Yours: ${nh.p.n} (${fmt(nh.d)}).` };
    }
    const ds = q.sd ?? ns.d;
    return { ans: nh.d < ds ? 'closer' : 'further', margin: Math.abs(nh.d - ds), text: `Seekers: ${fmt(ds)} to ${ns.p.n}. You: ${fmt(nh.d)} to ${nh.p.n}.` };
  }
  return { ans: null, text: '' };
}
const samePlace = (a, b) => a === b || (a.n === b.n && dist(a, b) < 30);
const borderDist = (ctx, lvl, p) => lvl === 'bezirk' ? distToLayer(p, ctx.layers.bezirk) : Infinity;
const fmt = (m) => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;

// Things worth freezing into the question at the moment it is asked, so later
// evaluation does not depend on data changes: seeker distance, nearest place...
export function snapshot(q, ctx) {
  const it = item(q.cat, q.item) || {}, auto = it.auto || '', out = {};
  if (!q.pos) return out;
  if (q.cat === 'measuring' && auto.startsWith('border:')) out.sd = Math.round(distToLayer(q.pos, ctx.layers[auto.slice(7)]));
  if (auto.startsWith('poi:') && q.cat !== 'tentacles') {
    const set = ctx.sets[auto.slice(4)] || []; if (set.length) { const n = nearest(set, q.pos); out.sn = n.p.n; if (q.cat === 'measuring') out.sd = Math.round(n.d); }
  }
  if (auto.startsWith('admin:')) out.sn = adminName(ctx, auto.slice(6), q.pos);
  return out;
}

// ---- does a position / station agree with an answered question? -----------------
const stationBased = (q) => ['line', 'namelen'].includes((item(q.cat, q.item) || {}).auto);
export const answered = (q) => q.ans != null && !q.off && !['veto', 'none', 'cannot', 'manual', 'photo', 'randomized'].includes(q.ans);
export function consistent(q, p, ctx) {
  if (!answered(q) || stationBased(q)) return true;
  const e = evaluate(q, p, null, ctx);
  return e.ans == null ? true : e.ans === q.ans;
}
export function stationConsistent(q, st, ctx) {
  if (!answered(q) || !stationBased(q)) return true;
  const e = evaluate(q, st, st, ctx);
  return e.ans == null ? true : e.ans === q.ans;
}
// Sample points of a hiding zone: centre plus three rings.
const SAMPLES = [[0, 0]];
for (const [f, n] of [[0.35, 6], [0.7, 12], [0.98, 18]]) for (let i = 0; i < n; i++) SAMPLES.push([f * Math.cos(2 * Math.PI * i / n), f * Math.sin(2 * Math.PI * i / n)]);
function zoneMask(q, st, ctx) { // per question: which zone samples are still possible
  const key = q.id + '|' + q.ans + '|' + st.n + st.la;
  let m = ctx.cache.get(key);
  if (!m) {
    m = new Uint8Array(SAMPLES.length); const [x, y] = toXY(st);
    for (let i = 0; i < SAMPLES.length; i++) m[i] = consistent(q, toLL(x + SAMPLES[i][0] * ctx.zone, y + SAMPLES[i][1] * ctx.zone), ctx) ? 1 : 0;
    ctx.cache.set(key, m);
  }
  return m;
}
// Stations whose hiding zone still contains at least one possible spot.
export function candidates(questions, ctx) {
  const qs = questions.filter(answered), pos = qs.filter((q) => !stationBased(q)), stb = qs.filter(stationBased);
  return ctx.stations.filter((st) => {
    for (const q of stb) if (!stationConsistent(q, st, ctx)) return false;
    if (!pos.length) return true;
    const acc = new Uint8Array(SAMPLES.length).fill(1);
    for (const q of pos) { const m = zoneMask(q, st, ctx); let any = 0; for (let i = 0; i < acc.length; i++) { acc[i] &= m[i]; any |= acc[i]; } if (!any) return false; }
    return true;
  });
}

// ---- shapes for the map mask ---------------------------------------------------
// { keep: true -> hider is INSIDE the parts, false -> OUTSIDE,
//   parts: [{t:'circle',la,lo,r} | {t:'circles',pts,r} | {t:'poly',rings} | {t:'stroke',lines,r,fill}],
//   clip?: {la,lo,r} }
export function shape(q, ctx) {
  if (!answered(q)) return null;
  const it = item(q.cat, q.item) || {}, auto = it.auto || '', S = q.pos;
  if (q.cat === 'radar') return { keep: q.ans === 'yes', parts: [{ t: 'circle', la: S.la, lo: S.lo, r: q.d }] };
  if (q.cat === 'thermometer') {
    const a = toXY(q.from), b = toXY(q.to), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    let nx = b[0] - a[0], ny = b[1] - a[1]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    // Half-plane on the hider's side of the perpendicular bisector of start -> end.
    // The dividing edge gets many points so it stays straight and exactly through the midpoint on the map projection.
    const s = q.ans === 'hotter' ? 1 : -1, B = 400000, ring = [], add = (x, y) => { const p = toLL(x, y); ring.push(p.la, p.lo); };
    for (let i = -80; i <= 80; i++) add(mx - ny * B * i / 80, my + nx * B * i / 80);
    add(mx - ny * B + s * nx * B, my + nx * B + s * ny * B); add(mx + ny * B + s * nx * B, my - nx * B + s * ny * B);
    return { keep: true, parts: [{ t: 'poly', rings: [ring] }] };
  }
  if (auto === 'line') {
    if (q.ans !== 'yes') return null; // "no" only removes stations, not areas
    const l = lineByRef(ctx, q.line); if (!l) return null;
    const lines = l.p.map((v) => v.flatMap((i) => [ctx.data.stations[i].la, ctx.data.stations[i].lo]));
    return { keep: true, parts: [{ t: 'stroke', lines, r: ctx.zone + 150 }] };
  }
  if (auto.startsWith('admin:')) {
    const lvl = auto.slice(6); let rings;
    if (lvl === 'land') { rings = ctx.data.berlin; return { keep: (q.ans === 'yes') === inRings(S, rings), parts: [{ t: 'poly', rings }] }; }
    const list = lvl === 'bezirk' ? ctx.data.bezirke : ctx.data.ortsteile, i = polyIndex(list, S);
    if (i < 0) return null;
    return { keep: q.ans === 'yes', parts: [{ t: 'poly', rings: list[i].r }] };
  }
  if (auto.startsWith('border:')) {
    const layer = ctx.layers[auto.slice(7)], sd = q.sd ?? distToLayer(S, layer);
    return { keep: q.ans === 'closer', parts: [{ t: 'stroke', lines: layer.lines, r: sd, fill: layer.polys }] };
  }
  if (auto.startsWith('poi:')) {
    const set = ctx.sets[auto.slice(4)] || []; if (!set.length) return null;
    if (q.cat === 'tentacles') {
      if (q.ans === 'out') return { keep: false, parts: [{ t: 'circle', la: S.la, lo: S.lo, r: q.d }] };
      const cand = set.filter((p) => dist(p, S) <= q.d), i = cand.findIndex((p) => p.n === q.ans);
      if (i < 0) return { keep: true, parts: [{ t: 'circle', la: S.la, lo: S.lo, r: q.d }] };
      return { keep: true, parts: [{ t: 'poly', rings: [voronoiCell(cand, i)] }], clip: { la: S.la, lo: S.lo, r: q.d } };
    }
    if (q.cat === 'matching') {
      const i = nearest(set, S).i;
      return { keep: q.ans === 'yes', parts: [{ t: 'poly', rings: [voronoiCell(set, i)] }] };
    }
    const sd = q.sd ?? nearest(set, S).d;
    return { keep: q.ans === 'closer', parts: [{ t: 'circles', pts: set, r: sd }] };
  }
  return null;
}
