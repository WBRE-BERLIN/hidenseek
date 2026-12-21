// "Test a hiding spot": Claude plays the seeker against a station you picked.
// The browser referees: it computes every truthful answer with the same code the
// real game uses and only sends Claude what a seeker would know.
import { G, h, toast, ctx, openSheet, pickStation, pickOnMap, refresh, ansLabel, hms, revealCards } from './app.js';
import { cat, item, qTitle, fmtD, buildDeck, cardInfo, curse } from './rules.js';
import * as geo from './geo.js';
import { api } from './store.js';

const MAX_TURNS = 45;
const st8 = () => G.game.local.ai || null;
const save = (patch) => G.game.setLocal({ ai: { ...(st8() || {}), ...patch } });
const station = (name) => { const c = ctx(); return c.byName.get(name) || c.stations.find((s) => s.n.toLowerCase() === String(name).trim().toLowerCase()) || null; };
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
  const a = structuredClone(st8()); if (!a || a.done || G.aiBusy) return;
  G.aiBusy = true; refresh();
  try {
    if (!a.messages.length) a.messages.push({ role: 'user', content: stateText(a, 'The hider is hidden. You start here.') });
    const r = await api('ai', { code: G.game.code, world: world(), messages: a.messages }, { timeout: 120000 });
    const m = r.move; a.messages.push({ role: 'assistant', content: r.raw || JSON.stringify(m) });
    if (m.say) a.log.push({ who: 'claude', text: m.say });
    const result = apply(m, a); a.turns++;
    if (!a.done && a.turns >= MAX_TURNS) { a.done = 'gaveup'; a.log.push({ who: 'ref', text: 'Turn limit reached: Claude did not find you.', cls: 'ok' }); }
    a.messages.push({ role: 'user', content: stateText(a, result) });
    a.err = null; save(a);
    const p = station(a.pos), hs = station(a.station); if (p && hs) G.map.fit([p, hs], { top: 90, bottom: Math.round(innerHeight * 0.55), left: 40, right: 40 });
  } catch (err) { save({ err: err.message, auto: false }); }
  G.aiBusy = false; refresh();
  if (st8()?.done) { showRoute(); review(); }
  if (st8()?.auto && !st8().done) setTimeout(turn, 5000); // slow enough to follow on the map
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
  const a = st8(); if (!a?.done || a.review || G.revBusy) return; G.revBusy = true; refresh();
  try {
    const c = ctx(), st = station(a.station), near = (set, label) => { const l = c.sets[set] || []; if (!l.length) return null; const n = geo.nearest(l, st); return `nearest ${label}: ${n.p.n} (${fmtD(n.d)})`; };
    const sameLen = c.stations.filter((x) => x.n.length === st.n.length).length, onLines = new Set(c.lines.filter((l) => l.names.includes(st.n)).flatMap((l) => l.names)).size;
    const facts = [`Station: ${st.n}. Lines: ${st.l.join(', ')}. Bezirk ${geo.adminName(c, 'bezirk', st)}, Ortsteil ${geo.adminName(c, 'ortsteil', st)}.`,
      `Stations in play: ${c.stations.length}. Stations sharing a line with it: ${onLines}. Stations with the same name length (${st.n.length}): ${sameLen}.`,
      [near('museum', 'museum'), near('park', 'park'), near('hospital', 'hospital'), near('library', 'library'), near('cinema', 'cinema'), near('zoo', 'zoo'), near('consulate', 'consulate'), near('peak', 'mountain'), near('golf', 'golf course')].filter(Boolean).join('; ') + '.',
      `Distance to water: ${fmtD(geo.distToLayer(st, c.layers.water))}. To the nearest Bezirk border: ${fmtD(geo.distToLayer(st, c.layers.bezirk))}. To the Berlin city border: ${fmtD(geo.distToLayer(st, c.layers.land))}.`,
      `Outcome: ${a.done === 'found' ? 'the seeker named the station' : 'the seeker ran out of turns'} after ${a.asked.length} questions, ${a.min} simulated minutes and ${a.wrong} wrong guess(es). Stations still possible at the end: ${possible().length}.`,
      `Seeker route: ${(a.path || []).join(' -> ')}.`, 'Game record:', ...a.log.map((l) => (l.who === 'claude' ? 'Seeker said: ' : '- ') + l.text)];
    const r = await api('ai', { code: G.game.code, world: world(), task: 'review', messages: [{ role: 'user', content: facts.join('\n').slice(0, 11500) }] }, { timeout: 150000 });
    save({ review: r.move, reviewErr: null });
  } catch (err) { save({ reviewErr: err.message }); }
  G.revBusy = false; refresh();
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
        save({ station: hs.n, spot: d.spot, pos: ss.n, path: [ss.n], prev: null, min: 0, wrong: 0, turns: 0, cards: 0, asked: [], messages: [], log: [], done: null, auto: true, err: null }); turn();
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
    h('button', { class: 'btn grow', onclick: () => { save({ auto: !a.auto }); if (!a.auto) turn(); } }, a.auto ? '⏸ Pause auto-play' : '▶ Auto-play')),
  a.done ? h('p', { class: 'small muted center' }, 'To test another station, start a new test from the home screen.') : null);
  if (!a.done) setTimeout(() => { s.body.scrollTop = s.body.scrollHeight; }, 0);
}

// ---- Claude as hider: you seek with the normal game screen ---------------------------
// Answers are always computed by the game (Claude cannot lie); Claude picks the station,
// chooses which cards to keep and decides when to veto or curse you.
const say = (text) => text && G.game.emit('chat', { text, from: '🤖 Claude' });
async function ask(a, content) {
  a.messages.push({ role: 'user', content });
  const r = await api('ai', { code: G.game.code, world: world(), messages: a.messages }, { timeout: 120000 });
  a.messages.push({ role: 'assistant', content: r.raw || JSON.stringify(r.move) }); return r.move;
}
const cardLine = (id, i) => { const ci = cardInfo(id, G.game.cfg.size); return `${i != null ? i + ': ' : ''}[${id}] ${ci.name}: ${ci.text}`; };
async function hide() {
  if (G.aiBusy) return; G.aiBusy = true; refresh();
  const a = { mode: 'hider', deck: buildDeck(['tourist']), hand: [], messages: [], done: null, err: null, start: G.game.now(), wrong: 0 };
  const hbf = station('Hauptbahnhof'); if (hbf) { G.loc.setManual(hbf, hbf.n); G.map.flyTo(hbf, 11); } // you start at Hauptbahnhof and travel by tapping stations
  try {
    const me = G.loc.pos && geo.nearestStation(ctx(), G.loc.pos).p;
    const m = await ask(a, `Turn type: hide. The seeker starts ${me ? 'near ' + me.n : 'somewhere in central Berlin'}. Choose your hiding station.`);
    a.station = (station(m.station) || ctx().stations[Math.floor(Math.random() * ctx().stations.length)]).n;
    save(a); G.game.emit('phase', { p: 'seeking', t: G.game.now() }); say(m.say || 'I am hidden. Come and find me.');
  } catch (err) { G.game.setLocal({ ai: { err: err.message } }); }
  G.aiBusy = false; refresh();
}
async function answer(q) {
  const a = structuredClone(st8()), c = ctx(), st = station(a.station), c0 = cat(q.cat), it = item(q.cat, q.item) || {};
  G.aiBusy = true;
  try {
    const usable = q.cat !== 'photos' && it.auto !== 'manual' && (it.auto || q.cat === 'radar' || q.cat === 'thermometer');
    const ev = usable ? geo.evaluate(q, st, st, c) : { ans: null };
    if (ev.ans == null) { G.game.emit('a', { q: q.id, ans: 'cannot' }); say(q.cat === 'photos' ? 'No photos in a practice game, sorry. Ask me something else.' : 'I cannot answer that one in practice mode.'); }
    else {
      const drawn = a.deck.splice(0, c0.draw), near = q.pos ? `${fmtD(geo.dist(q.pos, st))} from you, near ${geo.nearestStation(c, q.pos).p.n}` : 'position unknown';
      const blocking = G.game.state.active.some((x) => curse(x.curse)?.blocks);
      const m = await ask(a, [`Turn type: question. You are hiding at ${st.n}. The seeker (${near}) asked: "${q.title}".`, `Truthful answer: ${ansLabel({ ...q, ans: ev.ans })}. ${ev.text || ''}`,
        `You drew (keep ${c0.keep}):`, ...drawn.map(cardLine), a.hand.length ? 'Your hand:\n' + a.hand.map((id) => cardLine(id)).join('\n') : 'Your hand is empty.',
        blocking ? 'A blocking curse is already active, so do not cast another blocking one.' : '', `Questions answered so far: ${G.game.state.qs.length - 1}.`].filter(Boolean).join('\n'));
      if (m.play === 'veto' && a.hand.includes('veto')) { a.hand.splice(a.hand.indexOf('veto'), 1); a.deck.push(...drawn); G.game.emit('a', { q: q.id, ans: 'veto', n: `🚫 ${q.title}: vetoed` }); }
      else {
        let keep = [...new Set((m.keep || []).filter((i) => Number.isInteger(i) && i >= 0 && i < drawn.length))].slice(0, c0.keep);
        for (let i = 0; keep.length < Math.min(c0.keep, drawn.length); i++) if (!keep.includes(i)) keep.push(i);
        a.hand.push(...keep.map((i) => drawn[i]));
        G.game.emit('a', { q: q.id, ans: ev.ans, n: `✅ ${q.title}: ${ansLabel({ ...q, ans: ev.ans })}` });
        if (String(m.play).startsWith('c:') && a.hand.includes(m.play)) { const cu = curse(m.play.slice(2)); a.hand.splice(a.hand.indexOf(m.play), 1); G.game.emit('curse', { curse: cu.id, note: (m.note || '').slice(0, 300), n: '🪄 You got cursed! Open the app to reveal the card.' }); revealCards(['c:' + cu.id], 'Claude cast a curse on you!'); }
        while (a.hand.length > 6) { const i = a.hand.findIndex((id) => id === 'tb1'); a.hand.splice(i >= 0 ? i : 0, 1); }
      }
      say(m.say);
    }
    a.err = null; save(a);
  } catch (err) { save({ err: err.message, stuck: q.id }); }
  G.aiBusy = false; refresh();
}
// Called on every refresh: answer the oldest open question.
export function aiTick() {
  const a = st8(); if (!hiderMode() || !a?.station || a.done || G.aiBusy) return;
  if (G.game.state.endgame?.p === 'ask') { const st = station(a.station), ok = G.loc.pos && geo.dist(G.loc.pos, st) <= ctx().zone; G.game.emit('eg', { p: ok ? 'on' : 'no' }); say(ok ? 'You are in my zone. End game: I am staying put.' : 'You are not in my zone yet.'); return; }
  const q = G.game.state.pending[0]; if (q && a.stuck !== q.id) answer(q);
}
function hiderSheet(s) {
  const a = st8(), size = G.game.cfg.size; s.setTitle('🤖 Claude is hiding');
  if (!a?.station) {
    s.body.append(h('p', { class: 'small muted' }, 'Claude picks a station and hides there. You are the seeker and start at Hauptbahnhof. You do not have to move for real: tap any station on the map (or Ask → Travel) to go there. Ask questions with the normal Ask button and get real answers, cards drawn against you and the occasional curse. Photos are not available in practice games.'),
      a?.err ? h('div', { class: 'banner warn' }, h('span', { class: 'small' }, a.err)) : null,
      h('button', { class: 'btn primary block', disabled: !!G.aiBusy, onclick: hide }, G.aiBusy ? 'Claude is choosing a station…' : 'Let Claude hide'));
    return;
  }
  const qs = G.game.state.qs.length, t = hms((a.doneTs || G.game.now()) - a.start);
  s.body.append(h('div', { class: 'row wrap' }, h('span', { class: 'tag' }, `⏱ ${t}`), h('span', { class: 'tag' }, `❓ ${qs} questions`), h('span', { class: 'tag' }, `🃏 Claude holds ${a.hand.length} cards`)));
  if (a.err) s.body.append(h('div', { class: 'banner warn' }, h('span', { class: 'small' }, a.err)), h('button', { class: 'btn block', onclick: () => { save({ err: null, stuck: null }); } }, 'Try again'));
  if (a.done) {
    const bonus = a.hand.reduce((n, id) => n + (cardInfo(id, size).min || 0), 0);
    s.body.append(h('div', { class: 'suggest' }, h('div', { class: 'big' }, a.done === 'found' ? `Found: ${a.station}` : `Claude was at ${a.station}`), h('div', {}, `${qs} questions, ${t}, ${a.wrong} wrong guess(es). Claude's time bonus in hand: +${bonus} min.`)),
      h('div', { class: 'group' }, 'Claude\'s final hand'), ...a.hand.map((id) => h('div', { class: 'cardc ' + cardInfo(id, size).type }, h('b', {}, cardInfo(id, size).name))));
    return;
  }
  const done = (how) => { save({ done: how, doneTs: G.game.now() }); G.game.emit('phase', { p: 'found', t: G.game.now() }); };
  s.body.append(h('p', { class: 'small muted' }, 'Ask questions from the Ask tab. When you think you know where Claude is, name the station.'),
    h('button', { class: 'btn primary block', onclick: () => pickStation('Claude is hiding at…', (x) => {
      if (x.n === a.station) { done('found'); toast('🎯 Correct!'); } else { save({ wrong: a.wrong + 1 }); toast(`Not at ${x.n}. Keep looking.`, 4000); }
      openSheet(aiSheet);
    }) }, '🎯 Name the station'),
    h('button', { class: 'btn block ghost', onclick: () => { if (confirm('Give up and reveal the station?')) done('gaveup'); } }, 'Give up and reveal'));
}
