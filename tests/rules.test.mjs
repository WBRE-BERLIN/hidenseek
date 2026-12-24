import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { castCheck, handBonus, seeded, CATS, removeCards } = await import('../js/rules.js');
const { fold } = await import('../js/store.js');

test('a curse must be in hand and its cost must be payable', () => {
  assert.equal(castCheck('door', ['tb1', 'tb2'], {}).ok, false);
  assert.equal(castCheck('door', ['c:door', 'tb1'], {}).ok, false);
  const k = castCheck('door', ['c:door', 'veto', 'tb1', 'tb3'], {}); assert.ok(k.ok); assert.deepEqual(k.pay, ['tb1', 'tb3']);
  assert.deepEqual(removeCards(['c:door', 'veto', 'tb1', 'tb3'], ['c:door', ...k.pay]), ['veto']);
  assert.equal(castCheck('lemon', ['c:lemon', 'tb1'], {}).ok, false);
  assert.deepEqual(castCheck('brain', ['c:brain', 'veto', 'tb5'], {}).pay, ['veto', 'tb5']);
});
test('curse conditions: distance, water, one blocking curse', () => {
  assert.equal(castCheck('troll', ['c:troll'], { size: 'M', dist: 9000 }).ok, false);
  assert.equal(castCheck('troll', ['c:troll'], { size: 'M', dist: 11000 }).ok, true);
  assert.equal(castCheck('water', ['c:water'], { water: 500 }).ok, false);
  assert.equal(castCheck('cairn', ['c:cairn'], { blocking: true }).ok, false);
});
test('duplicate copies the best time bonus', () => { assert.equal(handBonus(['tb1', 'tb5', 'duplicate', 'veto'], 'M'), 3 + 18 + 18); });
test('randomize picks the same question on every phone', () => { assert.equal(seeded('abc')(), seeded('abc')()); assert.notEqual(seeded('abc')(), seeded('abd')()); });
test('every photo question says what the photo must show', () => { for (const it of CATS.find((c) => c.id === 'photos').items) assert.ok(it.must?.length, it.id); });
test('a new round starts with a clean map but keeps the log', () => {
  let i = 0; const e = (type, data) => ({ uid: 'e' + ++i, ts: i * 1000, type, data, role: 'h' });
  const one = [e('phase', { p: 'hiding' }), e('hz', { station: 'A' }), e('phase', { p: 'seeking' }), e('q', { cat: 'radar', d: 500 }), e('curse', { curse: 'cairn' })];
  assert.equal(fold(one).qs.length, 1);
  const s = fold([...one, e('phase', { p: 'found' }), e('phase', { p: 'hiding' })]);
  assert.equal(s.qs.length, 0); assert.equal(s.active.length, 0); assert.equal(s.hz, null); assert.equal(s.clock.found, null); assert.equal(s.round, 2); assert.ok(s.log.some((l) => l.k === 'q'));
});
test('overflowing chalice lasts three answers', () => {
  let i = 0; const e = (type, data) => ({ uid: 'e' + ++i, ts: i * 1000, type, data }); const ev = [e('curse', { curse: 'chalice' })];
  for (let n = 1; n <= 4; n++) { const q = e('q', { cat: 'radar' }); ev.push(q, e('a', { q: q.uid, ans: 'yes' })); assert.equal(fold(ev).chaliceUsed, n); }
});
