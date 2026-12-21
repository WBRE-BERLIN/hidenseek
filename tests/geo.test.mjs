import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as G from '../js/geo.js';
import { CATS, CURSES, buildDeck, sized } from '../js/rules.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/berlin.json', import.meta.url)));
const ctx = G.makeCtx(data, { size: 'M', types: 'USRT', area: 'berlin' });
const st = (n) => ctx.byName.get(n);
const alex = st('Alexanderplatz'), zoo = st('Zoologischer Garten'), staaken = st('Staaken');

test('distances are right to a few metres', () => {
  // Alexanderplatz -> Zoologischer Garten is about 5.6 km as the crow flies
  const d = G.dist(alex, zoo); assert.ok(d > 5500 && d < 5800, String(d));
  const p = G.dest(alex, 90, 1000); assert.ok(Math.abs(G.dist(alex, p) - 1000) < 2);
});
test('data has the obscure regional-only stations', () => {
  assert.equal(staaken.t, 'R'); assert.equal(st('Albrechtshof').t, 'R');
  assert.equal(data.bezirke.length, 12);
});
test('radar', () => {
  const q = { id: 'a', cat: 'radar', item: 'r5', d: 5000, pos: alex };
  assert.equal(G.evaluate(q, zoo, zoo, ctx).ans, 'no');
  assert.equal(G.evaluate({ ...q, d: 10000 }, zoo, zoo, ctx).ans, 'yes');
});
test('thermometer', () => {
  const q = { cat: 'thermometer', item: 't1', d: 1000, from: alex, to: G.dest(alex, 270, 1000) };
  assert.equal(G.evaluate(q, zoo, zoo, ctx).ans, 'hotter');
  assert.equal(G.evaluate(q, st('Lichtenberg'), null, ctx).ans, 'colder');
});
test('matching: district, line, name length', () => {
  assert.equal(G.adminName(ctx, 'bezirk', alex), 'Mitte');
  assert.equal(G.adminName(ctx, 'bezirk', staaken), 'Spandau');
  assert.equal(G.evaluate({ cat: 'matching', item: 'admin2', pos: alex }, staaken, staaken, ctx).ans, 'no');
  assert.equal(G.evaluate({ cat: 'matching', item: 'line', line: 'U8', pos: alex }, zoo, zoo, ctx).ans, 'no');
  assert.equal(G.evaluate({ cat: 'matching', item: 'line', line: 'U2', pos: alex }, zoo, zoo, ctx).ans, 'yes');
  assert.equal(G.evaluate({ cat: 'matching', item: 'namelen', len: 7, pos: alex }, staaken, staaken, ctx).ans, 'yes');
});
test('measuring and tentacles give an answer', () => {
  const q = { cat: 'measuring', item: 'airport', pos: alex };
  assert.equal(G.evaluate(q, staaken, staaken, ctx).ans, 'further');
  assert.equal(G.evaluate({ cat: 'measuring', item: 'admin1', pos: alex }, staaken, staaken, ctx).ans, 'closer');
  const t = G.evaluate({ cat: 'tentacles', item: 'museum', d: 2000, pos: alex }, G.dest(alex, 0, 500), null, ctx);
  assert.ok(t.options.includes(t.ans));
  assert.equal(G.evaluate({ cat: 'tentacles', item: 'museum', d: 2000, pos: alex }, zoo, null, ctx).ans, 'out');
});
test('the true station always survives; candidates shrink', () => {
  const hider = G.dest(staaken, 40, 300), qs = [];
  const ask = (q) => { q.id = 'q' + qs.length; Object.assign(q, G.snapshot(q, ctx)); q.ans = G.evaluate(q, hider, staaken, ctx).ans; qs.push(q); };
  ask({ cat: 'radar', item: 'r10', d: 10000, pos: alex });
  ask({ cat: 'matching', item: 'admin2', pos: zoo });
  ask({ cat: 'thermometer', item: 't5', d: 5000, from: alex, to: zoo });
  ask({ cat: 'measuring', item: 'rail', pos: zoo });
  ask({ cat: 'measuring', item: 'water', pos: alex });
  ask({ cat: 'measuring', item: 'admin2', pos: alex });
  ask({ cat: 'matching', item: 'park', pos: st('Spandau') });
  ask({ cat: 'matching', item: 'line', line: 'RE4', pos: zoo });
  ask({ cat: 'radar', item: 'r2', d: 2000, pos: st('Spandau') });
  let prev = ctx.stations.length;
  for (let i = 1; i <= qs.length; i++) {
    const c = G.candidates(qs.slice(0, i), ctx);
    assert.ok(c.includes(staaken), 'lost the true station after ' + qs[i - 1].item);
    assert.ok(c.length <= prev); prev = c.length;
    assert.ok(G.consistent(qs[i - 1], hider, ctx));
  }
  assert.ok(prev < 15, 'still ' + prev + ' candidates');
  for (const q of qs) { const s = G.shape(q, ctx); assert.ok(s === null || s.parts.length); }
});
test('voronoi cell contains its own site', () => {
  const set = ctx.sets.hospital, cell = G.voronoiCell(set, 3);
  assert.ok(G.inRings(set[3], [cell])); assert.ok(!G.inRings(set[10], [cell]));
});
test('rules: 100 card deck, sized text', () => {
  assert.equal(buildDeck().length, 55 + 21 + 24); assert.equal(CURSES.length, 24);
  assert.equal(sized('wait [5/10/15] minutes', 'M'), 'wait 10 minutes');
  assert.equal(sized('for [30 min/1 h/3 h] now', 'L'), 'for 3 h now');
  assert.equal(CATS.reduce((a, c) => a + c.items.length, 0), 80);
});

test('thermometer: dividing line is the perpendicular bisector through the midpoint', () => {
  const from = { la: 52.5251, lo: 13.3694 }, to = { la: 52.5203, lo: 13.3870 }; // Hauptbahnhof -> Friedrichstraße
  const sh = G.shape({ id: 't', cat: 'thermometer', item: 't1', d: 1000, from, to, pos: to, ans: 'colder' }, ctx);
  const r = sh.parts[0].rings[0];
  for (let i = 0; i < 161 * 2; i += 2) { const p = { la: r[i], lo: r[i + 1] }; if (G.dist(p, from) > 25000) continue; assert.ok(Math.abs(G.dist(p, from) - G.dist(p, to)) < 10, 'edge point is equidistant'); }
  assert.ok(G.inRings({ la: 52.52, lo: 13.30 }, [r]), 'colder keeps the start side (west)');
  assert.ok(!G.inRings({ la: 52.52, lo: 13.45 }, [r]), 'colder removes the end side (east)');
});
