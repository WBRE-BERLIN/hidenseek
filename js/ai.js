// "Test a hiding spot": Claude plays the seeker against a station you picked.
// The browser referees: it computes every truthful answer with the same code the
// real game uses and only sends Claude what a seeker would know.
import { G, h, toast, ctx, openSheet, pickStation, pickOnMap, refresh, ansLabel, revealCards, showAnswer } from './app.js';
import { cat, item, qTitle, fmtD, buildDeck, cardInfo, curse, castCheck, cheapest, removeCards, handBonus, worth } from './rules.js';
import * as geo from './geo.js';
import { api } from './store.js';

const MAX_TURNS = 45;
const st8 = () => G.game.local.ai || null;
const save = (patch) => G.game.setLocal({ ai: { ...(st8() || {}), ...patch } });
const station = (name) => { const c = ctx(); return c.byName.get(name) || c.stations.find((s) => s.n.toLowerCase() === String(name).trim().toLowerCase()) || null; };
// Work started for one game must never write into another one (or into a closed one).
const alive = (game) => !!game && G.game === game;
// One request to Claude. Short time limit and a second try: phones drop requests when they lock or go underground.
async function callAi(game, body, { timeout = 60000, tries = 2 } = {}) {
  for (let i = 1; ; i++) {
    try { return await api('ai', { code: game.code, world: world(), ...body }, { timeout }); }
    catch (err) { if (!alive(game) || i >= tries || /API key|turn limit|Daily Claude limit|SDK missing|Not an AI/i.test(err.message)) throw err.name === 'AbortError' ? new Error('Claude took too long to reply') : err; await new Promise((res) => setTimeout(res, 1500)); }
  }
}
const minutesFor = (a, b) => Math.round(geo.dist(a, b) / 1000 * 2.4) + 5; // ~25 km/h door to door plus a wait

const hiderMode = () => G.game.cfg.aimode === 'hider';
export function aiPeople() {
  const a = st8(), p = !hiderMode() && a?.pos && station(a.pos);
  return p ? [{ la: p.la, lo: p.lo, name: '🤖 Claude', color: '#f2711c' }] : [];
}
// Everything the seeker may know about the network. Must stay byte-identical between turns (it is cached).
function world() {
  const c = ctx();
  return c.stations.map((s) => `${s.n} | ${s.l.join(',')} | ${geo.adminName(c, 'bezirk', s) || 'Brandenburg'} | ${s.la.toFixed(4)},${s.lo.toFixed(4)}`).join('\n');
}
const hiderSpot = (a) => a.spot || station(a.station);
const possible = () => geo.candidates(G.game.state.qs, ctx());

function stateText(a, note) {
  const cand = possible(), used = G.game.state.qs.map((q) => `${q.title} from ${q.sta || '?'} -> ${ansLabel(q)}`);
  return [note, `You are at: ${a.pos}. Previous station: ${a.prev || 'none'}.`, `Time used: ${a.min} min. Wrong guesses: ${a.wrong}.`,
    `Stations still possible: ${cand.length}${cand.length <= 30 ? ' (' + cand.map((s) => s.n).join('; ') + ')' : ''}.`,
    used.length ? 'Questions so far:\n- ' + used.join('\n- ') : 'No questions asked yet.', 'Your move.'].filter(Boolean).join('\n');
}

// Apply one move; returns the text Claude gets back.
function apply(m, a) {
  const c = ctx(), here = station(a.pos), say = (t, cls) => a.log.push({ who: 'ref', text: t, cls });
  if (m.action === 'travel') {
    const to = station(m.station); if (!to) return `There is no station called "${m.station}". Use an exact name from the list.`;
    if (to.n === a.pos) return 'You are already there.';
    const min = minutesFor(here, to); a.prev = a.pos; a.pos = to.n; a.min += min; (a.path ||= []).push(to.n); say(`🚆 Travels to ${to.n} (${fmtD(geo.dist(here, to))}, ${min} min)`);
    return `You travelled to ${to.n}. That took ${min} minutes.`;
  }
  if (m.action === 'guess') {
    const g = station(m.station); if (!g) return `There is no station called "${m.station}".`;
    if (g.n === a.station) { a.done = 'found'; say(`🎯 Guesses ${g.n}: correct!`, 'ok'); return 'Correct.'; }
    a.wrong++; a.min += 10; say(`❌ Guesses ${g.n}: wrong (+10 min)`, 'bad'); return `Wrong: the hider is not at ${g.n}. That cost 10 minutes.`;
  }
  const cid = m.category, c0 = cat(cid); if (!c0 || cid === 'photos') return 'Unknown category.';
  let it = item(cid, m.question), d = 0;
  const q = { cat: cid, pos: { la: here.la, lo: here.lo }, sta: here.n };
  if (cid === 'radar') { d = Math.max(50, Math.round(+m.radius_m || 0)); it = c0.items.find((i) => i.d === d) || c0.items.find((i) => i.choose); q.d = d; }
  if (!it) return `Unknown question "${m.question}" in ${cid}.`;
  if (it.auto === 'manual' || (!it.auto && cid !== 'radar' && cid !== 'thermometer')) return 'That question is not available in this mode.';
  q.item = it.id;
  const key = cid + ':' + it.id; if (a.asked.includes(key)) return `You already used ${qTitle({ ...q, d: q.d || it.d })}. Pick a different question.`;
  if (cid === 'thermometer') {
    const from = a.prev && station(a.prev); q.d = it.d;
    if (!from || geo.dist(from, here) < it.d) return `Thermometer ${it.name} needs you to have travelled at least ${it.name} in a straight line since your previous station${from ? ` (you moved ${fmtD(geo.dist(from, here))})` : ''}. Travel first.`;
    q.from = { la: from.la, lo: from.lo }; q.to = q.pos;
  }
  if (cid === 'tentacles') q.d = it.d;
  if (it.auto === 'line') {
    const l = c.lines.find((x) => x.ref.toLowerCase() === String(m.line).trim().toLowerCase());
    if (!l || !l.names.includes(here.n)) return `Line "${m.line}" does not stop at ${here.n}. Lines here: ${here.l.join(', ')}.`;
    q.line = l.ref;
  }
  if (it.auto === 'namelen') { q.len = here.n.length; q.st = here.n; }
  Object.assign(q, geo.snapshot(q, c));
  const ev = geo.evaluate(q, hiderSpot(a), station(a.station), c);
  if (ev.ans == null) return `The game cannot answer that one here (${ev.text}). It was not counted; pick another.`;
  q.title = qTitle(q) + (q.line ? ` (${q.line})` : q.st ? ` (${q.st}: ${q.len})` : '');
  const e = G.game.emit('q', q); G.game.emit('a', { q: e.uid, ans: ev.ans });
  a.asked.push(key); a.min += 5; a.cards += c0.keep;
  const left = possible().length; say(`${c0.icon} ${q.title} → ${ansLabel({ ...q, ans: ev.ans })} · ${left} stations left`);
  return `Answer to "${q.title}" asked from ${here.n}: ${ansLabel({ ...q, ans: ev.ans })}.`;
}

async function turn() {
  clearTimeout(G.aiTimer); G.aiTimer = null;
  const game = G.game, a = structuredClone(st8()); if (!a || a.done || G.aiBusy) return;
  G.aiBusy = true; refresh();
  // Everything except "auto": the player may have pressed pause while Claude was thinking.
  const keep = ({ auto, ...rest }) => save(rest);
  try {
    if (!a.messages.length) a.messages.push({ role: 'user', content: stateText(a, 'The hider is hidden. You start here.') });
    const r = await callAi(game, { messages: a.messages }, { timeout: 90000 }); if (!alive(game)) return;
    const m = r.move; a.messages.push({ role: 'assistant', content: r.raw || JSON.stringify(m) });
    if (m.say) a.log.push({ who: 'claude', text: m.say });
    const result = apply(m, a); a.turns++;
    if (!a.done && a.turns >= MAX_TURNS) { a.done = 'gaveup'; a.log.push({ who: 'ref', text: 'Turn limit reached: Claude did not find you.', cls: 'ok' }); }
    a.messages.push({ role: 'user', content: stateText(a, result) });
    a.err = null; a.fails = 0; keep(a);
    const p = station(a.pos), hs = station(a.station); if (p && hs) G.map.fit([p, hs], { top: 90, bottom: Math.round(innerHeight * 0.55), left: 40, right: 40 });
  } catch (err) { if (alive(game)) { const fails = (st8().fails || 0) + 1, again = st8().auto && fails < 3; save({ fails: again ? fails : 0, auto: again, err: `${err.message}. ${again ? 'Trying again…' : 'Tap "Next move" to try again.'}` }); } }
  finally { if (alive(game)) G.aiBusy = false; }
  refresh();
  if (st8()?.done) { showRoute(); review(); }
}

function verdict(a) {
  const n = a.asked.length;
  if (a.done !== 'found') return ['Excellent spot', 'Claude ran out of turns without naming your station.'];
  if (n >= 12 || a.min >= 150) return ['Strong spot', 'It took a long chain of questions to pin you down.'];
  if (n >= 8 || a.min >= 100) return ['Solid spot', 'About average: expect a decent run here.'];
  if (n >= 5) return ['Weak spot', 'A handful of standard questions is enough to find this station.'];
  return ['Easy to find', 'This station falls out of the first few questions. Try somewhere less distinctive.'];
}

// Route Claude took, drawn on the map: numbered stops joined by a line.
export function aiRoute() {
  const a = st8(); if (hiderMode() || !a?.path) return { lines: [], pins: [] };
  const pts = a.path.map(station).filter(Boolean);
  return { lines: pts.length > 1 ? [{ pts, color: '#f2711c' }] : [], pins: pts.map((p, i) => ({ la: p.la, lo: p.lo, t: `${i + 1} ${p.n}`, color: '#f2711c' })) };
}
function showRoute() { const a = st8(), pts = [...(a.path || []).map(station), station(a.station)].filter(Boolean); if (pts.length) G.map.fit(pts, { top: 100, bottom: 120, left: 50, right: 50 }); }
// After the game: a written assessment of the station from the full record plus measured facts.
async function review() {
  const game = G.game, a = st8(); if (!a?.done || a.review || G.revBusy) return; G.revBusy = true; refresh();
  try {
    const c = ctx(), st = station(a.station), near = (set, label) => { const l = c.sets[set] || []; if (!l.length) return null; const n = geo.nearest(l, st); return `nearest ${label}: ${n.p.n} (${fmtD(n.d)})`; };
    const sameLen = c.stations.filter((x) => x.n.length === st.n.length).length, onLines = new Set(c.lines.filter((l) => l.names.includes(st.n)).flatMap((l) => l.names)).size;
    const facts = [`Station: ${st.n}. Lines: ${st.l.join(', ')}. Bezirk ${geo.adminName(c, 'bezirk', st)}, Ortsteil ${geo.adminName(c, 'ortsteil', st)}.`,
      `Stations in play: ${c.stations.length}. Stations sharing a line with it: ${onLines}. Stations with the same name length (${st.n.length}): ${sameLen}.`,
      [near('museum', 'museum'), near('park', 'park'), near('hospital', 'hospital'), near('library', 'library'), near('cinema', 'cinema'), near('zoo', 'zoo'), near('consulate', 'consulate'), near('peak', 'mountain'), near('golf', 'golf course')].filter(Boolean).join('; ') + '.',
      `Distance to water: ${fmtD(geo.distToLayer(st, c.layers.water))}. To the nearest Bezirk border: ${fmtD(geo.distToLayer(st, c.layers.bezirk))}. To the Berlin city border: ${fmtD(geo.distToLayer(st, c.layers.land))}.`,
      `Outcome: ${a.done === 'found' ? 'the seeker named the station' : 'the seeker ran out of turns'} after ${a.asked.length} questions, ${a.min} simulated minutes and ${a.wrong} wrong guess(es). Stations still possible at the end: ${possible().length}.`,
      `Seeker route: ${(a.path || []).join(' -> ')}.`, 'Game record:', ...a.log.map((l) => (l.who === 'claude' ? 'Seeker said: ' : '- ') + l.text)];
    const r = await callAi(game, { task: 'review', messages: [{ role: 'user', content: facts.join('\n').slice(0, 11500) }] }, { timeout: 150000 }); if (!alive(game)) return;
    save({ review: r.move, reviewErr: null });
  } catch (err) { if (alive(game)) save({ reviewErr: err.message }); }
  finally { if (alive(game)) G.revBusy = false; }
  refresh();
}
const bullets = (title, list) => list?.length ? [h('div', { class: 'group' }, title), h('ul', { style: 'margin:0;padding-left:20px' }, list.map((t) => h('li', {}, t)))] : [];

export function aiSheet(s) {
  if (hiderMode()) return hiderSheet(s);
  const a = st8(), c = ctx(); s.setTitle('🤖 Claude as seeker'); G.sheet.live = true; G.sheet.half = G.sheet.noScrim = !!a && !a.done; // half height: the map stays visible
  if (!a) {
    const d = G.aiDraft ||= { station: null, start: null, spot: null };
    const hs = d.station && station(d.station), ss = station(d.start || 'Hauptbahnhof') || c.stations[0];
    s.body.append(h('p', { class: 'small muted' }, 'Pick the station you would hide at. Claude starts somewhere else, asks questions, travels and tries to name your station. No photos, no end game: this only tests how quickly the station itself is found.'),
      h('div', { class: 'card' }, h('div', { class: 'small muted' }, 'Your hiding station'), h('div', { style: 'font-weight:700' }, hs ? `${hs.n} · ${hs.l.join(', ')}` : 'Not chosen'),
        h('div', { class: 'chips' }, h('button', { class: 'btn sm', onclick: () => pickStation('Your hiding station', (x) => { d.station = x.n; d.spot = null; G.map.flyTo(x, 14); openSheet(aiSheet); }) }, 'Choose station'),
          hs ? h('button', { class: 'btn sm', onclick: () => pickOnMap(`Exact spot within ${fmtD(c.zone)} of ${hs.n}`, d.spot || hs, (p) => { if (geo.dist(p, hs) > c.zone) toast('That is outside the hiding zone: using the station itself'); else d.spot = p; openSheet(aiSheet); }) }, d.spot ? 'Exact spot set ✓' : 'Exact spot (optional)') : null)),
      h('div', { class: 'card' }, h('div', { class: 'small muted' }, 'Claude starts at'), h('div', { style: 'font-weight:700' }, ss.n), h('div', { class: 'chips' }, h('button', { class: 'btn sm', onclick: () => pickStation('Seeker start', (x) => { d.start = x.n; openSheet(aiSheet); }) }, 'Change'))),
      h('button', { class: 'btn primary block', onclick: () => {
        if (!hs) return toast('Choose your hiding station first'); if (hs.n === ss.n) return toast('Start and hiding station must differ');
        G.game.emit('hz', { station: hs.n }, 'h');
        save({ station: hs.n, spot: d.spot, pos: ss.n, path: [ss.n], prev: null, min: 0, wrong: 0, turns: 0, cards: 0, asked: [], messages: [], log: [], done: null, auto: true, err: null }); openSheet(aiSheet); turn();
      } }, 'Start the test'));
    return;
  }
  const cand = possible();
  s.body.append(h('div', { class: 'row wrap' }, h('span', { class: 'tag' }, `⏱ ${a.min} min`), h('span', { class: 'tag' }, `❓ ${a.asked.length} questions`), h('span', { class: 'tag ' + (cand.length <= 3 ? 'bad' : cand.length <= 20 ? 'warn' : 'ok') }, `🚉 ${cand.length} possible`), h('span', { class: 'tag' }, `📍 ${a.pos}`)));
  if (a.done) { const [t, x] = verdict(a);
    s.body.append(h('div', { class: 'suggest ' + (a.done === 'found' && a.asked.length < 8 ? 'unsure' : '') }, h('div', { class: 'big' }, t), h('div', {}, x),
      h('div', { class: 'small muted' }, `${a.station}: ${a.done === 'found' ? 'found' : 'not found'} after ${a.asked.length} questions, ${a.min} simulated minutes, ${a.wrong} wrong guess(es). You would have kept about ${a.cards} cards.`))); }
  if (a.done) {
    const r = a.review;
    s.body.append(h('button', { class: 'btn block', onclick: () => { G.sheet = null; G.elOver.replaceChildren(); refresh(); showRoute(); } }, '🗺️ Show Claude\'s route on the map'));
    if (r) s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Claude\'s review of your station'), h('p', {}, r.verdict), ...bullets('What works', r.good), ...bullets('What gives it away', r.bad),
      r.photos ? [h('div', { class: 'group' }, 'Photo questions (not checked on site)'), h('p', { class: 'small' }, r.photos)] : [], ...bullets('Tips', r.tips)));
    else if (G.revBusy) s.body.append(h('p', { class: 'muted center' }, 'Claude is writing the review…'));
    else s.body.append(a.reviewErr ? h('div', { class: 'banner warn' }, h('span', { class: 'small' }, 'Review failed: ' + a.reviewErr)) : null, h('button', { class: 'btn primary block', onclick: review }, 'Write the review'));
    s.body.append(h('div', { class: 'group' }, 'How the game went'));
  }
  s.body.append(...a.log.slice(-60).map((l) => h('div', { class: 'msg' + (l.who === 'claude' ? '' : ' me') }, h('div', { class: 'who' }, l.who === 'claude' ? 'Claude' : 'Game'), h('div', {}, l.text))));
  if (a.err) s.body.append(h('div', { class: 'banner warn' }, h('span', { class: 'small' }, a.err)));
  if (G.aiBusy) s.body.append(h('p', { class: 'muted center' }, 'Claude is thinking…'));
  s.body.append(a.done ? null : h('div', { class: 'row' }, h('button', { class: 'btn primary grow', disabled: !!G.aiBusy, onclick: turn }, 'Next move'),
    h('button', { class: 'btn grow', onclick: () => { const on = !st8().auto; save({ auto: on, err: null }); if (on) turn(); } }, a.auto ? '⏸ Pause auto-play' : '▶ Auto-play')),
  a.done ? h('p', { class: 'small muted center' }, 'To test another station, start a new test from the home screen.') : null);
  if (!a.done) setTimeout(() => { s.body.scrollTop = s.body.scrollHeight; }, 0);
}

// ---- Claude as hider: you seek with the normal game screen ---------------------------
// Answers are always computed by the game (Claude cannot lie, and you always get one, even if
// Claude does not reply). Claude picks the station, chooses which cards to keep and what to play.
const say = (text) => text && G.game.emit('chat', { text, from: '🤖 Claude' });
const note = (text) => G.game.emit('cards', { text });
const s1 = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
async function ask(game, a, content) {
  // Keep the conversation short: the last few turns are enough, every message carries the full hand.
  const hist = a.messages.slice(-20); while (hist.length && hist[0].role !== 'user') hist.shift();
  const r = await callAi(game, { messages: [...hist, { role: 'user', content }] });
  a.messages = [...hist, { role: 'user', content }, { role: 'assistant', content: r.raw || JSON.stringify(r.move) }]; return r.move;
}
const cardLine = (id, i) => { const ci = cardInfo(id, G.game.cfg.size); return `${i != null ? i + ': ' : ''}[${id}] ${ci.name}: ${ci.text}`; };
// Cards Claude cannot really use: they need a picture, a drawing or a live game from the hider, or a move to a new zone.
export const claudeDeck = () => buildDeck(['tourist', 'hangman', 'labyrinth', 'cuisine', 'zoologist', 'car']).filter((id) => id !== 'move');
async function hide() {
  if (G.aiBusy) return; const game = G.game; G.aiBusy = true; refresh();
  const a = { mode: 'hider', deck: claudeDeck(), hand: [], max: 6, messages: [], done: null, err: null, start: G.game.now(), wrong: 0, min: 0 };
  const hbf = station('Hauptbahnhof'); if (hbf) { G.loc.setManual(hbf, hbf.n); G.map.flyTo(hbf, 11); } // you start at Hauptbahnhof and travel by tapping stations
  try {
    const me = G.loc.pos && geo.nearestStation(ctx(), G.loc.pos).p;
    const m = await ask(game, a, `Turn type: hide. The seeker starts ${me ? 'near ' + me.n : 'somewhere in central Berlin'}. Choose your hiding station.`); if (!alive(game)) return;
    a.station = (station(m.station) || ctx().stations[Math.floor(Math.random() * ctx().stations.length)]).n; a.start = G.game.now();
    save(a); G.game.emit('phase', { p: 'seeking', t: G.game.now() }); say(clean(m.say, a.station) || 'I am hidden. Come and find me.');
  } catch (err) { if (alive(game)) G.game.setLocal({ ai: { err: err.message } }); }
  finally { if (alive(game)) G.aiBusy = false; }
  refresh();
}
// Claude is told not to name its station; if it slips, the line is dropped.
const clean = (text, name) => { const t = String(text || '').trim(); return t.toLowerCase().includes(name.toLowerCase()) ? '' : t; };
// What to keep when Claude does not say (or says something impossible).
const bestOf = (cards, n) => [...cards.keys()].sort((x, y) => worth(cards[y]) - worth(cards[x])).slice(0, n);
const playable = (id, hand, at) => id.startsWith('c:') ? castCheck(id.slice(2), hand, at)
  : ['d1d2', 'd2d3'].includes(id) ? (hand.length > (id === 'd1d2' ? 1 : 2) ? { ok: true } : { ok: false, why: 'not enough other cards to discard' })
    : { ok: ['veto', 'randomize', 'expand'].includes(id), why: 'cannot be played now' };

async function answer(q) {
  const game = G.game, a = structuredClone(st8()), c = ctx(), st = station(a.station), c0 = cat(q.cat), it = item(q.cat, q.item) || {};
  G.aiBusy = true; const size = game.cfg.size, S = game.state;
  try {
    const usable = practiceOk(q.cat, it), ev = usable ? geo.evaluate(q, st, st, c) : { ans: null };
    if (ev.ans == null) { game.emit('a', { q: q.id, ans: 'cannot' }); say(q.cat === 'photos' ? 'No photos in a practice game, sorry. Ask me something else.' : 'I cannot answer that one in practice mode.'); showAnswer(q.id, 'No cards drawn, no time lost.'); return; }
    // 1. Draw. A repeated question is paid several times; an Overflowing Chalice adds a card.
    const sets = Math.max(1, q.times || 1), per = c0.draw + (S.chaliceUsed != null && S.chaliceUsed < 3 ? 1 : 0), drawn = a.deck.slice(0, per * sets), max = a.max || 6;
    const seekerPos = q.pos || G.loc.pos, d = seekerPos ? geo.dist(seekerPos, st) : null;
    const at = { size, dist: d, water: seekerPos ? geo.distToLayer(seekerPos, c.layers.water) : Infinity, away: a.lastD != null && d != null && d > a.lastD + 200,
      endgame: S.endgame?.p === 'on', blocking: S.active.some((x) => curse(x.curse)?.blocks) };
    const all = [...a.hand, ...drawn], can = [...new Set(all)].filter((id) => !id.startsWith('tb') && id !== 'duplicate').map((id) => { const k = (id === 'veto' || id === 'randomize') && !a.hand.includes(id) ? { ok: false, why: 'just drawn, usable from the next question on' } : playable(id, all, at); return `[${id}] ${k.ok ? 'can be played now' + (k.pay?.length ? `, costs ${s1(k.pay.length, 'card')}` : '') + (k.die ? ', needs a lucky die roll' : '') : 'NOT playable: ' + k.why}`; });
    // 2. Let Claude decide. No reply? Then the game picks the best cards, so the answer still arrives.
    let m = null, err = null;
    try {
      m = await ask(game, a, [`Turn type: question. You are hiding at ${st.n}. The seeker (${d == null ? 'position unknown' : `${fmtD(d)} from you, near ${geo.nearestStation(c, seekerPos).p.n}`}) asked: "${q.title}".`, `Truthful answer: ${ansLabel({ ...q, ans: ev.ans })}. ${ev.text || ''}`,
        `You draw ${drawn.length}, keep ${c0.keep * sets}:`, ...drawn.map(cardLine), a.hand.length ? `Your hand (limit ${max}):\n` + a.hand.map((id) => cardLine(id)).join('\n') : 'Your hand is empty.',
        can.length ? 'Playing:\n' + can.join('\n') : '', `Questions answered so far: ${S.qs.length - 1}.`].filter(Boolean).join('\n'));
    } catch (e) { err = e.message; }
    if (!alive(game)) return;
    if (game.state.q.get(q.id)?.ans != null) return; // answered or changed by hand in the meantime
    const lines = [], play = String(m?.play || '').replace(/[[\]\s]/g, ''), left = () => `${a.hand.length} of ${a.max || 6} cards in hand`;
    if ((play === 'veto' || play === 'randomize') && a.hand.includes(play)) { // played instead of answering: no draw
      a.hand = removeCards(a.hand, [play]);
      const txt = `🃏 Claude played ${play === 'veto' ? 'Veto' : 'Randomize'} from hand · ${left()}`;
      save({ hand: a.hand, messages: a.messages, lastD: d, err }); note(txt);
      game.emit('a', { q: q.id, ans: play === 'veto' ? 'veto' : 'randomized' }); say(clean(m.say, st.n)); showAnswer(q.id, txt); return;
    }
    // 3. Keep cards: at most c0.keep out of each set of drawn cards.
    a.deck.splice(0, drawn.length); const kept = [];
    for (let k = 0; k < sets; k++) {
      const from = k * per, set = drawn.slice(from, from + per), n = Math.min(c0.keep, set.length);
      const want = [...new Set((m?.keep || []).filter((i) => Number.isInteger(i) && i >= from && i < from + set.length))].map((i) => i - from).slice(0, n);
      for (const i of bestOf(set, set.length)) if (want.length < n && !want.includes(i)) want.push(i);
      kept.push(...want.map((i) => set[i]));
    }
    a.hand.push(...kept); lines.push(`🃏 Claude drew ${s1(drawn.length, 'card')} and kept ${kept.length}`);
    // 4. Play one card, costs included.
    let cast = null;
    if (a.hand.includes(play) && playable(play, a.hand, at).ok) {
      if (play.startsWith('c:')) {
        const cu = curse(play.slice(2)), k = castCheck(cu.id, a.hand, at), roll = 1 + Math.floor(Math.random() * 6), fizzle = k.die === 'high' ? roll >= 5 : k.die === 'even' ? roll % 2 === 0 : false;
        a.hand = removeCards(a.hand, [play, ...k.pay]);
        lines.push(`🪄 Played ${kept.includes(play) ? 'the curse it just drew' : 'a curse from hand'}${k.pay.length ? `, discarded ${s1(k.pay.length, 'card')} to pay for it` : ''}${k.die ? ` · 🎲 rolled ${roll}${fizzle ? ': the curse has no effect' : ''}` : ''}`);
        if (!fizzle) cast = cu;
      } else if (play !== 'veto' && play !== 'randomize') {
        a.hand = removeCards(a.hand, [play]);
        if (play === 'expand') a.max = max + 1; else a.hand = removeCards(a.hand, cheapest(a.hand, play === 'd1d2' ? 1 : 2));
        const n = play === 'expand' ? 1 : play === 'd1d2' ? 2 : 3; a.hand.push(...a.deck.splice(0, n)); lines.push(`⚡ Played ${cardInfo(play, size).name}`);
      }
    }
    const over = a.hand.length - (a.max || 6); if (over > 0) { a.hand = removeCards(a.hand, cheapest(a.hand, over)); lines.push(`Discarded ${s1(over, 'card')} (hand limit)`); }
    lines.push(left()); if (err) lines.push(`Claude did not reply (${err.replace(/\.$/, "")}), so the game chose the cards`);
    // 5. Tell the player. Save the hand first: nothing below may be repeated.
    const text = lines.join(' · ');
    save({ hand: a.hand, deck: a.deck, max: a.max || 6, messages: a.messages, lastD: d, err, min: (st8().min || 0) + c0.min });
    note(text); game.emit('a', { q: q.id, ans: ev.ans }); say(clean(m?.say, st.n));
    if (cast) game.emit('curse', { curse: cast.id, note: clean(m.note, st.n).slice(0, 300) });
    showAnswer(q.id, text);
    if (cast) revealCards(['c:' + cast.id], 'Claude cast a curse on you!');
  } catch (err) { // never leave a question hanging
    console.error(err); if (alive(game) && game.state.q.get(q.id)?.ans == null) game.emit('a', { q: q.id, ans: 'cannot' });
  } finally { if (alive(game)) G.aiBusy = false; refresh(); }
}
// Questions that work without a real person at the other end.
export const practiceOk = (cid, it) => cid !== 'photos' && it.auto !== 'manual' && !!(it.auto || cid === 'radar' || cid === 'thermometer');
export const practiceTravel = (from, to) => { const a = st8(); if (hiderMode() && a?.station && !a.done && from) save({ min: (a.min || 0) + minutesFor(from, to) }); };
// Called once a second and on every refresh: keeps Claude moving, also after the app was closed or in the background.
export function aiTick() {
  const a = st8(), game = G.game; if (G.aiBusy || !a?.station || a.done) return;
  if (!hiderMode()) { if (a.auto && !G.aiTimer && !document.hidden) G.aiTimer = setTimeout(() => { if (!alive(game)) return; G.aiTimer = null; if (st8()?.auto) turn(); }, 5000); return; } // slow enough to follow on the map
  if (G.game.state.endgame?.p === 'ask') { const st = station(a.station), ok = G.loc.pos && geo.dist(G.loc.pos, st) <= ctx().zone; G.game.emit('eg', { p: ok ? 'on' : 'no' }); const t = ok ? 'You are in my zone. End game: I am staying put.' : 'You are not in my zone yet.'; say(t); toast('🤖 ' + t, 5000); return; }
  const q = G.game.state.pending[0]; if (q) answer(q);
}
function hiderSheet(s) {
  const a = st8(), size = G.game.cfg.size; s.setTitle('🤖 Claude is hiding');
  if (!a?.station) {
    s.body.append(h('p', { class: 'small muted' }, 'Claude picks a station and hides there. You are the seeker and start at Hauptbahnhof. You do not have to move for real: tap any station on the map (or Ask → Travel) to go there. Ask questions with the normal Ask button. You always get a true answer, and you see how many cards Claude draws, keeps and plays. Photo questions are switched off in practice games.'),
      a?.err ? h('div', { class: 'banner warn' }, h('span', { class: 'small' }, a.err)) : null,
      h('button', { class: 'btn primary block', disabled: !!G.aiBusy, onclick: hide }, G.aiBusy ? 'Claude is choosing a station…' : 'Let Claude hide'));
    return;
  }
  const qs = G.game.state.qs.length, t = `${a.min || 0} min`, last = G.game.state.log.filter((l) => l.k === 'cards').pop();
  s.body.append(h('div', { class: 'row wrap' }, h('span', { class: 'tag' }, `⏱ ${t}`), h('span', { class: 'tag' }, `❓ ${qs} questions`), h('span', { class: 'tag' }, `🃏 Claude holds ${a.hand.length}/${a.max || 6} cards`)),
    h('p', { class: 'small muted' }, 'Simulated time: travel plus 5 minutes per question and 10 per wrong guess.'));
  if (G.aiBusy) s.body.append(h('p', { class: 'muted center' }, 'Claude is thinking…'));
  if (last) s.body.append(h('div', { class: 'card small' }, last.text));
  if (a.err) s.body.append(h('div', { class: 'banner warn' }, h('span', { class: 'small' }, `Last reply from Claude failed: ${a.err}. You still get true answers; the game picks Claude's cards until Claude is back.`)));
  if (a.done) {
    const bonus = handBonus(a.hand, size);
    s.body.append(h('div', { class: 'suggest' }, h('div', { class: 'big' }, a.done === 'found' ? `Found: ${a.station}` : `Claude was at ${a.station}`), h('div', {}, `${qs} questions, ${t}, ${a.wrong} wrong guess(es). Claude's time bonus in hand: +${bonus} min, so Claude scores ${(a.min || 0) + bonus} min.`)),
      h('div', { class: 'group' }, 'Claude\'s final hand'), ...a.hand.map((id) => h('div', { class: 'cardc ' + cardInfo(id, size).type }, h('b', {}, cardInfo(id, size).name))));
    return;
  }
  const done = (how) => { save({ done: how, doneTs: G.game.now() }); G.game.emit('phase', { p: 'found', t: G.game.now() }); };
  s.body.append(h('p', { class: 'small muted' }, 'Ask questions from the Ask tab. When you think you know where Claude is, name the station.'),
    h('button', { class: 'btn primary block', onclick: () => pickStation('Claude is hiding at…', (x) => {
      if (x.n === a.station) { done('found'); toast('🎯 Correct!'); } else { save({ wrong: st8().wrong + 1, min: (st8().min || 0) + 10 }); toast(`Not at ${x.n} (+10 min). Keep looking.`, 4000); }
      openSheet(aiSheet);
    }) }, '🎯 Name the station'),
    h('button', { class: 'btn block ghost', onclick: () => { if (confirm('Give up and reveal the station?')) done('gaveup'); } }, 'Give up and reveal'));
}
