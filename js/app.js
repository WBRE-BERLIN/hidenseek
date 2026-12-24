// Hide+Seek Berlin: UI. Vanilla JS, no build step.
import { CATS, CURSES, SIZES, cat, item, qTitle, fmtD, sizeOk, sized, curse, cardInfo, buildDeck, handBonus, seeded } from './rules.js';
import * as geo from './geo.js';
import { MapView, preloadBerlin } from './mapview.js';
import { Game, Locator, api, me, saveMe, games, rememberGame, forgetGame, elapsed, uploadPhoto } from './store.js';
import { aiSheet, aiPeople, aiTick, aiRoute, practiceOk, practiceTravel } from './ai.js';

// ---- tiny DOM helpers ---------------------------------------------------------
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v; else if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const $app = document.getElementById('app');
export function toast(text, ms = 3200) { const t = h('div', { class: 'toast' }, text); document.getElementById('toasts').append(t); setTimeout(() => t.remove(), ms); }
const btn = (label, onclick, cls = '') => h('button', { class: 'btn ' + cls, onclick }, label);
const ago = (ts, now) => { const s = Math.max(0, Math.round((now - ts) / 1000)); return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
export const hms = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), p = (n) => String(n).padStart(2, '0'); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + p(Math.floor(s / 60) % 60) + ':' + p(s % 60); };
const clockTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const coords = (p) => `${p.la.toFixed(5)}, ${p.lo.toFixed(5)}`;
function parseCoords(text) { const m = /(-?\d{1,2}[.,]\d+)[\s,;]+(-?\d{1,3}[.,]\d+)/.exec(text || ''); if (!m) return null; const la = +m[1].replace(',', '.'), lo = +m[2].replace(',', '.'); return la > 45 && la < 60 && lo > 5 && lo < 25 ? { la, lo } : null; }
async function share(text, title) { try { if (navigator.share) await navigator.share({ title, text }); else { await navigator.clipboard.writeText(text); toast('Copied'); } } catch { /* cancelled */ } }
const linkFor = (code) => location.origin + location.pathname + '#g/' + code;

// Redrawing a button between finger down and finger up swallows the tap, so redraws wait for the finger to lift.
let heldAt = 0;
const held = () => heldAt && Date.now() - heldAt < 1500;
addEventListener('pointerdown', () => { heldAt = Date.now(); }, true);
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => setTimeout(() => { heldAt = 0; if (G.late) refresh(); }, 90), true);

let DATA = null;
const loadData = () => DATA ? Promise.resolve(DATA) : fetch('data/berlin.json').then((r) => r.json()).then((d) => (DATA = d));
export const G = {}; // current game session
export const VERSION = '2026-12-24 a';

// ---- home ------------------------------------------------------------------------
function viewHome() {
  closeGame(); document.title = 'Hide+Seek Berlin';
  const name = h('input', { type: 'text', placeholder: 'Your name (shown on the map)', value: me.name, maxlength: 20, oninput: (e) => { me.name = e.target.value.trim(); saveMe(); } });
  const code = h('input', { type: 'text', placeholder: 'Game code or link', autocapitalize: 'characters', autocomplete: 'off' });
  const join = () => { const c = (code.value.split('#g/').pop() || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(); if (c.length < 6) return toast('Enter the code you were sent'); location.hash = 'g/' + c; };
  const recent = games();
  $app.replaceChildren(h('div', { class: 'home' },
    h('div', {}, h('h1', {}, 'Hide', h('span', {}, '+'), 'Seek Berlin'), h('p', { class: 'muted' }, 'Map, questions and curses for your game. Unofficial fan tool.')),
    h('div', { class: 'card' }, h('label', { class: 'f' }, 'Your name', name)),
    h('div', { class: 'card' }, h('h2', {}, 'Join a game'), h('div', { class: 'row' }, h('div', { class: 'grow' }, code), btn('Join', join, 'primary'))),
    h('div', { class: 'card' }, h('h2', {}, 'New game'), newGameForm(false)),
    recent.length ? h('div', { class: 'card' }, h('h2', {}, 'Your games'), h('div', { class: 'list' }, recent.map((g) =>
      h('button', { class: 'item', onclick: () => { location.hash = 'g/' + g.code; } }, h('span', { class: 'ic' }, g.ai ? '🤖' : g.role === 'h' ? '🙈' : '🔎'),
        h('span', { class: 'grow' }, h('div', { class: 't' }, g.name), h('div', { class: 'small muted' }, `${g.role === 'h' ? 'Hider' : 'Seeker'} · ${g.code} · ${new Date(g.ts).toLocaleDateString()}`)))))) : null,
    h('div', { class: 'card' }, h('h2', {}, '🤖 Practice against Claude'), h('p', { class: 'small muted' }, 'Let Claude seek to test how well your station holds up, or let Claude hide and try the whole app as a seeker: questions, answers, cards and curses.'), newGameForm(true)),
    h('p', { class: 'small muted center' }, `Version ${VERSION} · Map data © OpenStreetMap contributors. Not affiliated with Jet Lag: The Game.`)));
}
function newGameForm(ai) {
  const f = { name: ai ? 'Practice' : 'Hide+Seek', size: 'M', types: new Set(['U', 'S', 'R', 'T']), area: 'berlin', role: 's', aimode: 'seeker', hide: +localStorage.getItem('hs.hide') || 45 };
  const el = h('div', { class: 'col' });
  const draw = () => el.replaceChildren(...[
    ai ? null : h('label', { class: 'f' }, 'Game name', h('input', { type: 'text', value: f.name, maxlength: 40, oninput: (e) => { f.name = e.target.value; } })),
    ai ? null : h('label', { class: 'f' }, 'Game size', h('div', { class: 'chips' }, Object.entries(SIZES).map(([k, s]) => h('button', { class: 'chip' + (f.size === k ? ' on' : ''), onclick: () => { f.size = k; draw(); } }, s.name)))),
    h('label', { class: 'f' }, 'Transit in play', h('div', { class: 'chips' }, [['U', 'U-Bahn'], ['S', 'S-Bahn'], ['R', 'Regional'], ['T', 'Tram']].map(([k, n]) =>
      h('button', { class: 'chip' + (f.types.has(k) ? ' on' : ''), onclick: () => { f.types.has(k) ? f.types.delete(k) : f.types.add(k); draw(); } }, n)))),
    h('label', { class: 'f' }, 'Play area', h('div', { class: 'chips' }, [['berlin', 'Berlin city limits'], ['region', 'Berlin + surroundings']].map(([k, n]) => h('button', { class: 'chip' + (f.area === k ? ' on' : ''), onclick: () => { f.area = k; draw(); } }, n)))),
    ai ? null : h('label', { class: 'f' }, 'Hiding time (minutes)', h('div', { class: 'chips' }, [30, 45, 60].map((m) => h('button', { class: 'chip' + (f.hide === m ? ' on' : ''), onclick: () => { f.hide = m; draw(); } }, m + ' min')),
      h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 600, style: 'width:90px', value: f.hide, oninput: (e) => { f.hide = +e.target.value || 0; } }))),
    ai ? h('label', { class: 'f' }, 'Claude plays', h('div', { class: 'chips' }, [['seeker', '🔎 Seeker (tests my station)'], ['hider', '🙈 Hider (I seek)']].map(([k, n]) => h('button', { class: 'chip' + (f.aimode === k ? ' on' : ''), onclick: () => { f.aimode = k; draw(); } }, n)))) : null,
    ai ? null : h('label', { class: 'f' }, 'I am', h('div', { class: 'chips' }, [['s', '🔎 Seeker'], ['h', '🙈 Hider']].map(([k, n]) => h('button', { class: 'chip' + (f.role === k ? ' on' : ''), onclick: () => { f.role = k; draw(); } }, n)))),
    btn(ai ? 'Start practice game' : 'Create game', async (e) => {
      if (!f.types.size) return toast('Pick at least one kind of transit');
      e.target.disabled = true;
      try {
        if (ai) { f.role = f.aimode === 'seeker' ? 'h' : 's'; f.name = f.aimode === 'seeker' ? 'Spot test' : 'Claude hides'; }
        if (!ai && !(f.hide >= 1)) { e.target.disabled = false; return toast('Enter the hiding time in minutes'); }
        if (!ai) localStorage.setItem('hs.hide', f.hide);
        const r = await api('create', { name: f.name, size: f.size, types: [...f.types].join(''), area: f.area, ai, aimode: f.aimode, hide: ai ? 0 : f.hide });
        const mine = f.role === 'h' ? r.hk : r.sk;
        rememberGame({ code: mine, role: f.role, name: r.cfg.name, ts: Date.now(), sk: r.sk, hk: r.hk, ai });
        location.hash = 'g/' + mine;
      } catch (err) { toast('Could not create game: ' + err.message); e.target.disabled = false; }
    }, 'primary block')].filter(Boolean));
  draw(); return el;
}

// ---- game shell ----------------------------------------------------------------------
function closeGame() { G.game?.stop(); G.loc?.stop(); clearInterval(G.tick); G.map?.map.remove(); clearTimeout(G.aiTimer); document.removeEventListener('visibilitychange', G.onVis); document.querySelectorAll('.reveal').forEach((e) => e.remove()); for (const k in G) delete G[k]; }
async function viewGame(code) {
  closeGame();
  $app.replaceChildren(h('div', { class: 'home' }, h('p', { class: 'muted center' }, 'Loading…')));
  const game = new Game(code); G.game = game;
  try { await Promise.all([loadData(), game.role ? null : game.sync()]); } catch { /* handled below */ }
  if (G.game !== game) return;
  if (!game.role) {
    return $app.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'card' }, h('h2', {}, game.denied ? 'Hider side is locked' : game.dead ? 'Game not found' : 'No connection'),
      h('p', { class: 'muted' }, game.denied || (game.dead ? `There is no game with the code ${code}.` : 'Could not reach the server. Check your connection and try again.')),
      btn('Retry', () => viewGame(code), 'primary'), btn('Back', () => { location.hash = ''; }))));
  }
  const known = games().find((g) => g.code === code) || {};
  rememberGame({ ...known, code, role: game.role, name: game.cfg.name, ts: Date.now(), ai: !!game.cfg.ai });
  document.title = game.cfg.name;
  Object.assign(G, { ui: { stations: false, mask: true, pins: true, pois: null }, sheet: null, draft: null, shapeCache: new Map() });

  const root = h('div', { class: 'game' },
    h('div', { id: 'map' }),
    h('div', { class: 'top' }, G.elBar = h('div', { class: 'bar' }), G.elBanners = h('div', { class: 'col', style: 'gap:8px' })),
    G.elStat = h('button', { class: 'statchip hide', onclick: () => { G.ui.stations = !G.ui.stations; refresh(); } }),
    h('div', { class: 'fabs' },
      G.fabLayers = h('button', { class: 'fab', title: 'Layers', onclick: () => openSheet(sheetLayers) }, '🗂️'),
      G.fabMeasure = h('button', { class: 'fab', title: 'Measure', onclick: toggleMeasure }, '📐'),
      G.fabLoc = h('button', { class: 'fab', title: 'My position', onclick: locate }, '◎')),
    G.elNav = h('div', { class: 'nav' }), G.elOver = h('div', {}));
  $app.replaceChildren(root);
  G.map = new MapView(document.getElementById('map'), {
    onLongPress: (p) => mapMenu(p),
    onClick: (p, f) => { if (G.measure) return measureTap(p); if (f?.kind === 'station' && practiceSeek() && ctx().byName.get(f.n)) return travelTo(ctx().byName.get(f.n)); if (f?.kind === 'station' || f?.kind === 'poi') toast(f.n); },
  });
  G.loc = new Locator(() => { const p = G.loc.pos; game.myPos = p ? { la: p.la, lo: p.lo, acc: p.acc, src: p.src, ts: p.ts } : null; refresh('pos'); });
  G.loc.start();
  game.on((what, fresh) => { if (what === 'incoming') return incoming(fresh); refresh(what); });
  G.onVis = () => { if (!document.hidden) G.loc?.restart(); }; document.addEventListener('visibilitychange', G.onVis);
  autoPush(game); game.start(); G.tick = setInterval(() => { if (held()) return; if (G.late) refresh(); drawBar(); drawBanners(); alerts(); if (G.game.role && G.game.cfg.ai) aiTick(); }, 1000);
  refresh();
  const first = G.loc.pos || game.pos[0]; if (first) G.map.flyTo(first, 12);
  if (practiceSeek()) G.ui.stations = true; // practice: travel by tapping a station
  if (game.cfg.ai) openSheet(aiSheet);
}
const isH = () => G.game.role === 'h';
export const hideMin = () => G.game.cfg.hide || SIZES[G.game.cfg.size].hide;
const practiceSeek = () => !!G.game.cfg.ai && G.game.cfg.aimode === 'hider';
const state = () => G.game.state;
export function ctx() {
  const key = JSON.stringify([G.game.cfg, state().excluded]);
  if (G.ctxKey !== key) { G.ctxKey = key; G.ctx = geo.makeCtx(DATA, { ...G.game.cfg, excluded: state().excluded }); G.shapeCache.clear(); }
  return G.ctx;
}
const myStation = () => { const n = state().hz?.station; return n ? ctx().byName.get(n) : null; };
// What the hider's answers are based on: the phone's position, else the station itself.
export const hiderPos = () => G.loc.pos || myStation() || null;

function incoming(events) {
  for (const e of events) if (e.data?.n) { toast(e.data.n, 5000); navigator.vibrate?.([80, 60, 80]); }
  const cu = events.find((e) => e.type === 'curse' && curse(e.data?.curse)); if (cu && !isH()) revealCards(['c:' + cu.data.curse], '🪄 You got cursed!', () => openSheet(sheetCurses));
  const an = events.filter((e) => e.type === 'a' && !['randomized'].includes(e.data?.ans) && e.role === 'h').pop(); if (an && !cu && !isH() && !G.sheet && !document.querySelector('.pickbar')) showAnswer(an.data.q);
  if (events.some((e) => e.type === 'phase' && e.data?.p === 'found') && !G.sheet) openSheet(sheetRecap);
  const rz = events.find((e) => e.type === 'a' && e.data?.ans === 'randomized'); if (rz && !isH() && state().q.get(rz.data.q)) openSheet(sheetSpin, state().q.get(rz.data.q));
  const q = events.find((e) => e.type === 'q'); if (q && isH() && !G.sheet) openSheet(sheetAnswer, state().q.get(q.uid));
}

// Reminders while the app is open. Each one fires once.
function alerts() {
  const g = G.game; if (!g.role || g.cfg.ai) return; const done = (G.alerted ||= new Set()), now = g.now(), c = state().clock;
  const once = (key, text) => { if (done.has(key)) return; done.add(key); toast(text, 7000); navigator.vibrate?.([200, 100, 200]); };
  if (c.hideStart && !c.seekStart) {
    const left = c.hideStart + hideMin() * 60000 - now;
    if (left > 0) G.sawHiding = true;
    if (left > 240000 && left <= 300000) once('h5' + c.hideStart, '⏱️ 5 minutes of hiding time left');
    if (left <= 0 && G.sawHiding) once('h0' + c.hideStart, isH() ? '🔎 Hiding time is over: you must be at your station now' : '🔎 Hiding time is over: start seeking!');
  }
  if (isH()) for (const q of state().pending) { const left = q.ts + answerLimit(q) - now; if (left > 0 && left <= 60000) once('q' + q.id, `⏱️ 1 minute left to answer: ${q.title}`); }
}
const answerLimit = (q) => (q.cat === 'photos' ? SIZES[G.game.cfg.size].photoMin : 5) * 60000;

// ---- refresh: bar, banners, nav, map ---------------------------------------------
export function refresh(what) {
  if (!G.game?.role) return;
  if (held()) { G.late = true; return; } G.late = false;
  if (G.game.dead) { toast('This game no longer exists'); location.hash = ''; return; }
  if (G.game.denied) { toast(G.game.denied, 6000); forgetGame(G.game.code); location.hash = ''; return; }
  drawBar(); drawBanners(); drawNav(); drawMap();
  if (G.game.cfg.ai) aiTick();
  if (what !== 'pos' && what !== 'net') rerenderSheet(); else if (G.sheet?.live) rerenderSheet();
}
function clockInfo() {
  const c = state().clock, now = G.game.now(), hideMs = hideMin() * 60000;
  if (!c.hideStart && !c.seekStart) return { label: 'not started', text: '--:--' };
  const seekStart = c.seekStart ?? (now >= c.hideStart + hideMs ? c.hideStart + hideMs : null);
  if (!seekStart) return { label: 'hiding period', text: hms(c.hideStart + hideMs - now), phase: 'hiding' };
  const cl = { ...c, seekStart };
  return { label: c.found ? 'found after' : c.pauseAt ? 'paused' : 'hidden for', text: hms(elapsed(cl, now)), phase: c.found ? 'found' : 'seeking' };
}
function drawBar() {
  const g = G.game, ci = clockInfo();
  G.elBar.replaceChildren(
    h('button', { class: 'iconbtn', title: 'Home', onclick: () => { location.hash = ''; } }, '‹'),
    h('div', { class: 'grow' }, h('div', { class: 'name' }, g.cfg.name), h('div', { class: 'row', style: 'gap:6px' }, h('span', { class: 'tag ' + g.role }, isH() ? 'Hider' : 'Seeker'), h('span', { class: 'small muted' }, SIZES[g.cfg.size].name))),
    h('div', { class: 'clock' }, ci.text, h('small', {}, ci.label)),
    h('span', { class: 'dot ' + (g.online ? (g.outbox.length ? 'wait' : '') : 'off'), title: g.online ? 'Connected' : 'Offline: changes are sent when you are back online' }));
}
function drawBanners() {
  const s = state(), now = G.game.now(), out = [];
  const lq = G.loc.quality();
  if (lq === 'coarse') out.push(h('button', { class: 'banner warn', onclick: () => openSheet(sheetPosition) }, h('span', {}, '⚠️'), h('span', { class: 'grow' }, h('div', { class: 't' }, `Location only accurate to ±${fmtD(G.loc.pos.acc)}`), h('div', { class: 'small' }, 'Tap to fix (Precise Location) or set it by hand.'))));
  else if (lq === 'none' && G.loc.err) out.push(h('button', { class: 'banner warn', onclick: () => openSheet(sheetPosition) }, h('span', {}, '📍'), h('span', { class: 'grow' }, h('div', { class: 't' }, G.loc.err === 'denied' ? 'Location access is off' : 'No GPS signal'), h('div', { class: 'small' }, 'Tap to set your position by station or pin.'))));
  if (!G.game.online) out.push(h('div', { class: 'banner warn' }, h('span', {}, '📡'), h('span', { class: 'grow small' }, `Offline. ${G.game.outbox.length ? G.game.outbox.length + ' change(s) waiting to send.' : 'The map and tools keep working.'}`)));
  // End game: seekers claim to be in the zone and off transit, the hider confirms, then the hider must stay put.
  if (s.endgame?.p === 'on') out.push(h('div', { class: 'banner curse', style: 'border-left-color:var(--bad)' }, h('span', {}, '🏁'), h('span', { class: 'grow' }, h('div', { class: 't' }, 'END GAME'), h('div', { class: 'small muted' }, isH() ? 'Stay exactly where you are until you are found.' : 'The hider may not move any more. Find them: within 2 m and spotted.')), h('span', { class: 'cd' }, hms(now - s.endgame.ts))));
  else if (s.endgame?.p === 'ask') {
    if (isH()) { const sp = [...G.game.pos].sort((a, b) => b.ts - a.ts)[0], st = myStation(), d = sp && st ? geo.dist(sp, st) : null;
      out.push(h('div', { class: 'banner warn' }, h('span', {}, '🏁'), h('span', { class: 'grow' }, h('div', { class: 't' }, 'Seekers say they are in your zone and off transit'), h('div', { class: 'small' }, d == null ? 'Check where they are.' : `App: seekers are ${fmtD(d)} from your station (zone ${fmtD(ctx().zone)}). Check by hand!`),
        h('div', { class: 'row', style: 'margin-top:6px' }, btn('Yes: end game', () => G.game.emit('eg', { p: 'on', n: '🏁 End game! The hider must stay put.' }), 'sm ok'), btn('No, not in my zone', () => G.game.emit('eg', { p: 'no', n: '🏁 Not in the zone yet. Keep seeking.' }), 'sm'))))); }
    else out.push(h('div', { class: 'banner info' }, h('span', {}, '🏁'), h('span', { class: 'grow' }, h('div', { class: 't' }, 'End game requested'), h('div', { class: 'small muted' }, 'Waiting for the hider to confirm you are in the zone.'))));
  }
  for (const q of s.pending) {
    const c = cat(q.cat), limit = answerLimit(q), left = q.ts + limit - now;
    out.push(h('button', { class: 'banner', style: `border-left-color:${c.color}`, onclick: () => practiceSeek() ? openSheet(aiSheet) : openSheet(sheetAnswer, q) }, h('span', {}, c.icon),
      h('span', { class: 'grow' }, h('div', { class: 't' }, q.title), h('div', { class: 'small muted' }, isH() ? 'Tap to answer' : practiceSeek() ? (G.aiBusy ? '🤖 Claude is thinking…' : 'Claude answers in a moment') : 'Waiting for the hider · tap to enter the answer yourself')),
      h('span', { class: 'cd', style: left < 0 ? 'color:var(--bad)' : '' }, left < 0 ? '+' + hms(-left) : hms(left))));
  }
  if (s.thermo) {
    const p = isH() ? [...G.game.pos].sort((a, b) => b.ts - a.ts)[0] : G.loc.pos, d = p ? geo.dist(s.thermo.pos, p) : null;
    out.push(h('button', { class: 'banner info', onclick: () => isH() ? toast('The seekers are running a thermometer') : openSheet(sheetThermo) }, h('span', {}, '🌡️'),
      h('span', { class: 'grow' }, h('div', { class: 't' }, `Thermometer ${fmtD(s.thermo.d)} running`), h('div', { class: 'small muted' }, d == null ? 'Started ' + clockTime(s.thermo.ts) : `Travelled ${fmtD(d)} of ${fmtD(s.thermo.d)}`)),
      !isH() && d >= s.thermo.d ? h('span', { class: 'tag ok' }, 'ready') : null));
  }
  for (const c of s.active) {
    const cu = curse(c.curse) || { name: c.name || 'Curse' }, mins = cu.timer?.['SML'.indexOf(G.game.cfg.size)], left = mins ? c.ts + mins * 60000 - now : null;
    out.push(h('button', { class: 'banner curse', onclick: () => openSheet(sheetCurses) }, h('span', {}, '🪄'),
      h('span', { class: 'grow' }, h('div', { class: 't' }, cu.name), h('div', { class: 'small muted' }, cu.blocks ? 'No questions until cleared' : 'Active')),
      left != null ? h('span', { class: 'cd' }, left > 0 ? hms(left) : 'over') : null));
  }
  G.elBanners.replaceChildren(...out.slice(0, 4));
}
function drawNav() {
  const s = state(), tab = (id, ic, label, fn, badge, main) => h('button', { class: (G.sheet?.fn === fn ? 'on ' : '') + (main ? 'main' : ''), onclick: () => G.sheet?.fn === fn ? closeSheet() : openSheet(fn) },
    h('span', { class: 'ic' }, ic), label, badge ? h('span', { class: 'badge' }, badge) : null);
  const unread = s.chat.filter((m) => m.ts > (G.game.local.chatSeen || 0) && m.pid !== me.pid).length;
  G.elNav.replaceChildren(...(isH()
    ? [tab('a', '💬', 'Answer', sheetHiderAnswer, s.pending.length, true), tab('c', '🃏', 'Cards', sheetCards), tab('l', '📜', 'Log', sheetLog), tab('ch', '✉️', 'Chat', sheetChat, unread), tab('m', '☰', 'More', sheetMore)]
    : [tab('a', '❓', 'Ask', sheetAsk, 0, true), tab('c', '🪄', 'Curses', sheetCurses, s.active.length), tab('l', '📜', 'Log', sheetLog), tab('ch', '✉️', 'Chat', sheetChat, unread), tab('m', '☰', 'More', sheetMore)]));
}
function candidateList() {
  const s = state(), key = s.qs.map((q) => q.id + q.ans + (q.off ? 'x' : '')).join('|') + G.ctxKey;
  if (G.candKey !== key) { G.candKey = key; G.cand = geo.candidates(s.qs, ctx()); }
  return G.cand;
}
function drawMap() {
  const s = state(), c = ctx(), now = G.game.now(), showMask = !isH() || G.game.local.seekerView || !!G.game.cfg.ai;
  // mask
  const shapes = [];
  if (showMask && G.game.cfg.area !== 'region') shapes.push(G.areaShape ||= { keep: true, parts: [{ t: 'poly', rings: DATA.berlin }] }); // outside the play area
  if (showMask) for (const q of s.qs) {
    if (!geo.answered(q)) continue;
    const key = q.id + '|' + q.ans; let sh = G.shapeCache.get(key);
    if (sh === undefined) { sh = geo.shape(q, c); G.shapeCache.set(key, sh); }
    if (sh) shapes.push(sh);
  }
  G.map.setShapes(shapes); G.map.setMask(G.ui.mask);
  // people
  const people = [], my = G.loc.pos;
  for (const p of G.game.pos) if (p.pid !== me.pid) people.push({ ...p, name: p.name || 'Seeker', color: '#f2711c', stale: now - p.ts > 180000 });
  if (my) people.push({ ...my, name: isH() ? 'Me (hidden)' : 'Me', color: isH() ? '#7a3ff2' : '#1a73e8' });
  if (G.game.cfg.ai) people.push(...aiPeople());
  G.map.setPeople(people);
  // hider zone, measure/radius previews
  const areas = [], st = isH() ? myStation() : null;
  if (st) areas.push({ la: st.la, lo: st.lo, r: c.zone, color: '#12a150', fill: 0.1 });
  if (G.measure?.a && G.measure.r) areas.push({ ...G.measure.a, r: G.measure.r, color: '#1a73e8', fill: 0.06 });
  if (G.draft?.preview) areas.push({ ...G.draft.preview, color: '#e06a1a', fill: 0.08 });
  G.map.setAreas(areas);
  // pins: where questions were asked from
  const pins = [];
  if (G.ui.pins) for (const q of s.qs) if (q.pos && !q.off) pins.push({ ...q.pos, t: shortTitle(q), color: cat(q.cat)?.color });
  if (s.thermo) pins.push({ ...s.thermo.pos, t: '🌡 start', color: '#e0a100' });
  if (st) pins.push({ ...st, t: st.n, color: '#12a150' });
  G.map.setPins(pins);
  // stations (hidden unless the player asks for them) and the count chip
  // Which stations are still possible is the hider's knowledge only: seekers get the shaded map, never a count or a list.
  const know = isH(), cand = know ? candidateList() : c.stations, set = new Set(cand);
  if (!isH() && !practiceSeek()) G.ui.stations = false; // seekers never see the station layer in a real game
  G.map.setStations(G.ui.stations ? c.stations : [], (x) => set.has(x));
  G.map.setPois(G.ui.pois ? c.sets[G.ui.pois] : []);
  if (G.game.cfg.ai) pins.push(...aiRoute().pins);
  G.map.setPins(pins);
  const lines = [...(G.game.cfg.ai ? aiRoute().lines : [])]; if (G.measure?.a && G.measure.b) lines.push({ pts: [G.measure.a, G.measure.b], t: fmtD(geo.dist(G.measure.a, G.measure.b)), color: '#1a73e8' });
  G.map.setLines(lines);
  G.elStat.classList.toggle('hide', !know || !!G.measure || !state().qs.length);
  G.elStat.textContent = `🚉 ${cand.length} of ${c.stations.length} stations still fit`;
  G.fabLoc.classList.toggle('warn', G.loc.quality() === 'coarse' || G.loc.quality() === 'none');
  G.fabMeasure.classList.toggle('on', !!G.measure);
}
const shortTitle = (q) => q.cat === 'radar' || q.cat === 'thermometer' ? `${cat(q.cat).icon} ${fmtD(q.d)}` : `${cat(q.cat)?.icon || ''} ${item(q.cat, q.item)?.name.replace(/^(A|An) /, '').slice(0, 14) || ''}`;

// ---- sheets ------------------------------------------------------------------------
export function openSheet(fn, arg, opts = {}) { G.sheet = { fn, arg, ...opts }; renderSheet(true); drawNav(); }
export function closeSheet() { if (G.sheet?.onClose) G.sheet.onClose(); G.sheet = null; G.draft = null; G.ui.pois = null; G.elOver.replaceChildren(); drawNav(); drawMap(); }
function rerenderSheet() {
  if (!G.sheet || G.sheet.fixed) return; // fixed: the sheet holds something unsent (photo, note) or is animating
  const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && G.elOver.contains(a)) return; // do not steal focus while typing
  renderSheet(false);
}
function renderSheet(fresh) {
  const old = G.elOver.querySelector('.sheet .body'), top = old && !fresh ? old.scrollTop : 0, sh = G.sheet;
  const body = h('div', { class: 'body' }), title = h('h2', {});
  body.append = (...kids) => Element.prototype.append.apply(body, kids.flat(Infinity).filter((k) => k != null && k !== false)); // tolerate null/arrays
  const api2 = { body, setTitle: (t) => { title.textContent = t; } };
  sh.fn(api2, sh.arg);
  const el = h('div', { class: 'sheet' + (sh.half ? ' half' : '') }, h('header', {}, sh.back ? h('button', { onclick: sh.back }, '‹') : null, title, h('button', { onclick: closeSheet, title: 'Close' }, '✕')), body);
  if (!fresh) el.style.animation = 'none';
  G.elOver.replaceChildren(...(sh.noScrim ? [el] : [h('div', { class: 'scrim', onclick: closeSheet }), el])); body.scrollTop = top;
}

// ---- position: GPS, pin, station ---------------------------------------------------------
function locate() { const p = G.loc.pos; if (!p) return openSheet(sheetPosition); G.map.flyTo(p, 15); if (G.loc.quality() === 'coarse') openSheet(sheetPosition); }
function posLabel(p) { if (!p) return 'No position yet'; if (p.src === 'pin') return `📌 ${p.label || 'Set by hand'}`; return `GPS ±${fmtD(p.acc)}`; }
function sheetPosition(s) {
  s.setTitle('My position'); G.sheet.live = true; const p = G.loc.pos, q = G.loc.quality();
  s.body.append(
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', style: 'font-weight:700' }, posLabel(p)), p ? h('div', { class: 'small muted' }, coords(p) + (p.alt != null ? ` · altitude ${Math.round(p.alt)} m` : '')) : null),
      h('span', { class: 'tag ' + (q === 'good' ? 'ok' : q === 'ok' ? 'warn' : 'bad') }, q === 'good' ? 'exact' : q === 'ok' ? 'rough' : q === 'coarse' ? 'too coarse' : 'none'))),
    q === 'coarse' || G.loc.err ? h('div', { class: 'card' }, h('h2', {}, G.loc.err === 'denied' ? 'Location access is off' : 'Why is my dot off?'),
      h('p', { class: 'small' }, 'On iPhone the usual cause is that "Precise Location" is switched off for this app. iOS then deliberately blurs your position by 1–3 km.'),
      h('p', { class: 'small' }, h('b', {}, 'Fix: '), 'Settings → Privacy & Security → Location Services → "Hide+Seek" (or Safari Websites) → allow "While Using" and turn ', h('b', {}, 'Precise Location'), ' on. Then reopen the app.'),
      h('p', { class: 'small muted' }, 'Underground there is no GPS: set your position by station instead.')) : null,
    h('div', { class: 'col' },
      btn('🚉 I am at a station…', () => pickStation('Where are you?', (st) => { G.loc.setManual(st, st.n); G.map.flyTo(st, 15); openSheet(sheetPosition); }), 'block'),
      btn('📌 Pick my spot on the map', () => pickOnMap('Move the map so the cross is where you are', G.loc.pos, (pt) => { G.loc.setManual(pt, 'Pinned'); openSheet(sheetPosition); }), 'block'),
      G.loc.manual ? btn('◎ Back to GPS', () => { G.loc.setManual(null); }, 'block primary') : null,
      p ? btn('↗ Share my exact position', () => share(`My position: ${coords(p)}\nhttps://www.openstreetmap.org/?mlat=${p.la.toFixed(5)}&mlon=${p.lo.toFixed(5)}#map=17/${p.la.toFixed(5)}/${p.lo.toFixed(5)}`), 'block ghost') : null),
    isH() ? h('p', { class: 'small muted' }, 'Hider: your position stays on this phone. It is only used to suggest answers and is never sent to the server.') : h('p', { class: 'small muted' }, 'Seekers: your position is shared with your team and the hider while the app is open.'));
}
export function pickStation(title, cb, list) {
  const back = G.sheet;
  openSheet((s) => {
    s.setTitle(title); G.sheet.fixed = true; const c = ctx(), all = list || c.stations, near = G.loc.pos;
    const out = h('div', { class: 'list' });
    const input = h('input', { type: 'text', placeholder: 'Search station', oninput: () => fill() });
    const fill = () => {
      const t = input.value.trim().toLowerCase();
      let l = t ? all.filter((x) => x.n.toLowerCase().includes(t)) : near ? [...all].sort((a, b) => geo.dist(a, near) - geo.dist(b, near)) : all;
      out.replaceChildren(...l.slice(0, 40).map((st) => h('button', { class: 'item', onclick: () => cb(st) }, h('span', { class: 'ic' }, '🚉'),
        h('span', { class: 'grow' }, h('div', { class: 't' }, st.n), h('div', { class: 'small muted' }, st.l.slice(0, 9).join(' · '))), near ? h('span', { class: 'small muted' }, fmtD(geo.dist(st, near))) : null)));
    };
    fill(); s.body.append(input, out);
  }, null, { back: back ? () => openSheet(back.fn, back.arg) : null });
}
export function pickOnMap(text, start, cb) {
  const back = G.sheet; G.sheet = null; if (start) G.map.flyTo(start, 15);
  const done = (use) => { G.elOver.replaceChildren(); if (use) cb(G.map.center()); else if (back) openSheet(back.fn, back.arg); drawNav(); };
  G.elOver.replaceChildren(h('div', { class: 'cross' }), h('div', { class: 'pickbar' }, h('div', { style: 'font-weight:700' }, text), h('div', { class: 'row' }, btn('Cancel', () => done(false), 'grow'), btn('Use this point', () => done(true), 'primary grow'))));
}
function mapMenu(p) {
  if (G.measure) return measureTap(p, true);
  openSheet((s) => {
    s.setTitle(coords(p)); const st = geo.nearestStation(ctx(), p), mine = G.loc.pos;
    s.body.append(h('p', { class: 'small muted' }, [mine ? `${fmtD(geo.dist(mine, p))} from you` : null, `Bezirk ${geo.adminName(ctx(), 'bezirk', p) || '–'}`, `Ortsteil ${geo.adminName(ctx(), 'ortsteil', p) || '–'}`].filter(Boolean).join(' · ')),
      btn('📌 I am here', () => { G.loc.setManual(p, 'Pinned'); closeSheet(); toast('Position set by hand'); }, 'block'),
      btn('📐 Measure from here', () => { closeSheet(); G.measure = { a: p, b: null, r: 0 }; drawMeasure(); refresh('pos'); }, 'block'),
      isH() ? null : btn('❓ Ask a question from here', () => { G.askFrom = { ...p, label: 'Pinned point' }; openSheet(sheetAsk); }, 'block'),
      btn('↗ Share this point', () => share(coords(p)), 'block ghost'));
  }, null, { half: true });
}

// ---- measuring tool ----------------------------------------------------------------------
function toggleMeasure() { if (G.measure) { G.measure = null; G.elOver.replaceChildren(); } else { closeSheet(); G.measure = { a: G.loc.pos ? { ...G.loc.pos } : null, b: null, r: 0 }; drawMeasure(); } refresh('pos'); }
function measureTap(p, asStart) { const m = G.measure; if (!m.a || asStart || m.setA) { m.a = p; m.setA = false; } else m.b = p; drawMeasure(); refresh('pos'); }
function drawMeasure() {
  const m = G.measure; if (!m) return;
  const d = m.a && m.b ? geo.dist(m.a, m.b) : null;
  G.elOver.replaceChildren(h('div', { class: 'pickbar' },
    h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { style: 'font-weight:800;font-size:20px' }, d != null ? fmtD(d) : m.a ? 'Tap the map' : 'Tap a start point'), h('div', { class: 'small muted' }, m.setA ? 'Tap the new start point' : m.a ? 'Tap = end point · long-press = new start' : '')), btn('Done', toggleMeasure, 'sm')),
    h('div', { class: 'chips' }, btn('Start: me', () => { if (G.loc.pos) { m.a = { ...G.loc.pos }; drawMeasure(); refresh('pos'); } }, 'sm'), btn('Start: tap', () => { m.setA = true; drawMeasure(); }, 'sm' + (m.setA ? ' dark' : '')),
      [500, 1000, 2000, 5000].map((r) => h('button', { class: 'chip' + (m.r === r ? ' on' : ''), onclick: () => { m.r = m.r === r ? 0 : r; drawMeasure(); refresh('pos'); } }, '◯ ' + fmtD(r))))));
}

// ---- asking ------------------------------------------------------------------------------
function askPosDefault() {
  if (G.askFrom) return G.askFrom;
  if (!isH()) { const p = G.loc.pos; return p ? { la: p.la, lo: p.lo, acc: p.acc, label: p.src === 'pin' ? (p.label || 'Pinned') : `My GPS ±${fmtD(p.acc)}` } : null; }
  const s = [...G.game.pos].sort((a, b) => b.ts - a.ts)[0];
  return s ? { la: s.la, lo: s.lo, acc: s.acc, label: `${s.name || 'Seeker'} (${ago(s.ts, G.game.now())})` } : null;
}
const timesAsked = (cid, iid, d) => state().qs.filter((q) => q.cat === cid && q.item === iid && (!d || q.d === d) && q.ans !== 'randomized').length;
// Practice games: no need to move for real. Travel by picking a station.
export function travelTo(st) {
  openSheet((s) => { s.setTitle('🚆 ' + st.n); s.body.append(h('p', { class: 'small muted' }, `${st.l.join(' · ')}${G.loc.pos ? ' · ' + fmtD(geo.dist(G.loc.pos, st)) + ' from you' : ''}`),
    btn('Travel here', () => { practiceTravel(G.loc.pos, st); G.loc.setManual(st, st.n); closeSheet(); G.map.flyTo(st); toast('You are now at ' + st.n); }, 'primary block')); }, null, { half: true });
}
function sheetAsk(s) {
  s.setTitle(isH() ? 'Which question was asked?' : 'Ask a question'); const size = G.game.cfg.size, st = state();
  if (practiceSeek()) s.body.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'small muted' }, 'You are at'), h('div', { style: 'font-weight:700' }, G.loc.pos?.label || posLabel(G.loc.pos))),
    btn('🚆 Travel…', () => pickStation('Travel to', (x) => { practiceTravel(G.loc.pos, x); G.loc.setManual(x, x.n); G.map.flyTo(x); openSheet(sheetAsk); }), 'sm primary')), h('div', { class: 'small muted' }, 'Or close this and tap any station on the map.')));
  const blocked = st.active.filter((c) => curse(c.curse)?.blocks);
  if (st.pending.length && !isH()) s.body.append(h('div', { class: 'banner warn' }, h('span', { class: 'small' }, 'A question is still unanswered. You must wait for the answer before asking the next one.')));
  if (blocked.length && !isH()) s.body.append(h('div', { class: 'banner curse' }, h('span', { class: 'small' }, `${curse(blocked[0].curse).name} is active: clear it before asking.`)));
  s.body.append(h('div', { class: 'grid2' }, CATS.map((c) => h('button', { class: 'catbtn', style: `--c:${c.color}`, disabled: !sizeOk(c.size, size) || (practiceSeek() && c.id === 'photos'), onclick: () => openSheet(sheetAskCat, c.id) },
    h('span', { class: 'ic' }, c.icon), h('b', {}, c.name), h('span', { class: 'small muted' }, practiceSeek() && c.id === 'photos' ? 'Not in practice games' : sizeOk(c.size, size) ? `Hider draws ${c.draw}, keeps ${c.keep}` : 'Medium/large games only')))));
  if (st.thermo && !isH()) s.body.append(btn('🌡️ Finish running thermometer', () => openSheet(sheetThermo), 'block'));
}
function sheetAskCat(s, cid) {
  const c = cat(cid), size = G.game.cfg.size; s.setTitle(`${c.icon} ${c.name}`); G.sheet.back = () => openSheet(sheetAsk);
  s.body.append(h('p', { class: 'qtext' }, c.ask), h('p', { class: 'small muted' }, `Cost: hider draws ${c.draw}, keeps ${c.keep}. ${c.min} minutes to answer.`));
  let group = null; const list = h('div', { class: 'list card', style: 'padding:4px 12px' });
  for (const it of c.items) {
    if (!sizeOk(it.size, size) || (practiceSeek() && !practiceOk(cid, it))) continue;
    if (it.group && it.group !== group) { group = it.group; list.append(h('div', { class: 'group', style: 'padding:10px 0 4px;border:0' }, group)); }
    const n = timesAsked(cid, it.id, it.choose ? 0 : null);
    list.append(h('button', { class: 'item', onclick: () => startDraft(cid, it.id) }, h('span', { class: 'grow' }, h('div', { class: 't' }, it.name), it.auto === 'manual' ? h('div', { class: 'small muted' }, 'No map support: answer is only logged') : null),
      n ? h('span', { class: 'tag warn' }, `asked ${n}× · costs ×${n + 1}`) : null, h('span', { class: 'muted' }, '›')));
  }
  s.body.append(list);
}
function startDraft(cid, iid) {
  const it = item(cid, iid), pos = askPosDefault();
  G.draft = { cat: cid, item: iid, pos, d: it.d || 0 };
  if (cid === 'thermometer' && !isH()) return openSheet(sheetThermo, it.id);
  if (it.auto?.startsWith('poi:')) G.ui.pois = it.auto.slice(4);
  openSheet(sheetDraft);
}
function posRow(label, d, key = 'pos') {
  const p = d[key], set = (v) => { d[key] = v; openSheet(sheetDraft); };
  return h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'small muted' }, label), h('div', { style: 'font-weight:700' }, p ? p.label || coords(p) : 'Not set'), p ? h('div', { class: 'small muted' }, coords(p)) : null),
    p?.acc > 100 ? h('span', { class: 'tag bad' }, 'inexact') : null),
  h('div', { class: 'chips' },
    isH() ? null : btn('My position', () => { const save = G.askFrom; G.askFrom = null; const v = askPosDefault(); G.askFrom = save; v ? set(v) : toast('No position yet'); }, 'sm'),
    isH() ? G.game.pos.map((x) => btn(x.name || 'Seeker', () => set({ la: x.la, lo: x.lo, acc: x.acc, label: `${x.name || 'Seeker'} (${ago(x.ts, G.game.now())})` }), 'sm')) : null,
    btn('Map', () => pickOnMap('Move the cross to the seekers\' position', p, (pt) => set({ ...pt, label: 'Picked on map' })), 'sm'),
    btn('Station', () => pickStation('Seekers are at…', (st) => set({ la: st.la, lo: st.lo, label: st.n })), 'sm'),
    btn('Paste', async () => { const t = prompt('Paste coordinates, e.g. 52.52001, 13.40495', ''); const c = parseCoords(t); c ? set({ ...c, label: 'Pasted coordinates' }) : t && toast('Could not read coordinates'); }, 'sm')));
}
function buildQ(d) {
  const it = item(d.cat, d.item), c = ctx(), q = { cat: d.cat, item: d.item };
  if (d.pos) q.pos = { la: +d.pos.la.toFixed(6), lo: +d.pos.lo.toFixed(6) };
  if (d.pos?.acc) q.acc = d.pos.acc;
  if (d.cat === 'radar' || d.cat === 'tentacles') q.d = d.d;
  if (d.cat === 'thermometer') { q.d = d.d; q.from = { la: d.from.la, lo: d.from.lo }; q.to = q.pos; }
  if (it.auto === 'line') q.line = d.line;
  if (it.auto === 'namelen') { q.len = d.st.n.length; q.st = d.st.n; }
  Object.assign(q, geo.snapshot(q, c));
  q.title = qTitle(q) + (q.line ? ` (${q.line})` : q.st ? ` (${q.st}: ${q.len})` : '');
  const n = timesAsked(d.cat, d.item, it.choose ? 0 : null); if (n) q.times = n + 1;
  q.n = '❓ ' + q.title; return q;
}
function sheetDraft(s) {
  const d = G.draft; if (!d) return closeSheet();
  const c = cat(d.cat), it = item(d.cat, d.item), cx = ctx(); s.setTitle(`${c.icon} ${it.name}`); G.sheet.back = () => openSheet(sheetAskCat, d.cat);
  const problems = [];
  if (it.help) s.body.append(h('p', { class: 'small muted' }, it.help));
  if (it.must) s.body.append(mustList(it, 'The hider\'s photo must show'));
  const needsPos = d.cat !== 'photos' && it.auto !== 'manual';
  if (needsPos) { s.body.append(posRow(isH() ? 'Seekers\' position when asking' : 'Asking from', d)); if (!d.pos) problems.push('Set the position first'); }
  if (d.cat === 'thermometer') { s.body.append(posRow('Thermometer start point', d, 'from')); if (!d.from) problems.push('Set the start point'); }
  if (d.cat === 'radar' && it.choose) {
    s.body.append(h('label', { class: 'f' }, 'Radar distance in metres', h('input', { type: 'number', inputmode: 'numeric', min: 50, step: 50, value: d.d || '', placeholder: 'e.g. 750', oninput: (e) => { d.d = +e.target.value; d.preview = d.pos && d.d ? { ...d.pos, r: d.d } : null; drawMap(); } })));
    if (!d.d) problems.push('Enter a distance');
  }
  if (d.cat === 'radar' || d.cat === 'tentacles') d.preview = d.pos && d.d ? { la: d.pos.la, lo: d.pos.lo, r: d.d } : null;
  if (it.auto === 'line') {
    const near = d.pos ? geo.nearestStation(cx, d.pos).p : null, here = near ? cx.lines.filter((l) => l.names.includes(near.n)) : [];
    const opts = [...here, ...cx.lines.filter((l) => !here.includes(l))];
    if (!d.line && here.length === 1) d.line = here[0].ref;
    s.body.append(h('label', { class: 'f' }, `Line the seekers are riding${near ? ` (nearest station: ${near.n})` : ''}`, h('select', { onchange: (e) => { d.line = e.target.value; } }, h('option', { value: '' }, 'Choose line…'), opts.map((l) => h('option', { value: l.ref, selected: d.line === l.ref }, `${l.ref}${here.includes(l) ? ' · stops here' : ''}`)))));
    if (!d.line) problems.push('Choose the line');
  }
  if (it.auto === 'namelen') {
    if (!d.st && d.pos) d.st = geo.nearestStation(cx, d.pos).p;
    s.body.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'small muted' }, 'Seekers\' station'), h('div', { style: 'font-weight:700' }, d.st ? `${d.st.n} · ${d.st.n.length} characters` : 'Not set')), btn('Change', () => pickStation('Seekers\' station', (st) => { d.st = st; openSheet(sheetDraft); }), 'sm'))));
    if (!d.st) problems.push('Choose the station');
  }
  // What the app sees from the seekers' side (helps to spot data problems before asking)
  if (d.pos && it.auto && !problems.length) {
    const info = geo.snapshot({ cat: d.cat, item: d.item, pos: d.pos }, cx), bits = [];
    if (info.sn) bits.push(`Seekers' nearest: ${info.sn}`); if (info.sd != null) bits.push(`distance ${fmtD(info.sd)}`);
    if (d.cat === 'tentacles') { const set = cx.sets[it.auto.slice(4)] || [], inr = set.filter((p) => geo.dist(p, d.pos) <= d.d); bits.push(`${inr.length} in range: ${inr.map((p) => p.n).slice(0, 8).join(', ') || 'none'}`); }
    if (bits.length) s.body.append(h('p', { class: 'small muted' }, bits.join(' · ')));
    if (it.auto.startsWith('poi:') && !['rail', 'airport'].includes(it.auto.slice(4))) s.body.append(btn('Review which places count', () => openSheet(sheetPlaces, it.auto.slice(4), { back: () => openSheet(sheetDraft) }), 'sm ghost'));
  }
  const n = timesAsked(d.cat, d.item, it.choose ? 0 : null);
  if (n) s.body.append(h('div', { class: 'banner warn' }, h('span', { class: 'small' }, `Already asked ${n}×. Asking again costs ×${n + 1}: the hider draws ${c.draw} and keeps ${c.keep}, ${n + 1} separate times.`)));
  s.body.append(btn(problems[0] || (isH() ? 'Continue to answer' : 'Ask the hider'), () => {
    const e = G.game.emit('q', buildQ(d)); G.askFrom = null; G.draft = null; G.ui.pois = null;
    isH() ? openSheet(sheetAnswer, state().q.get(e.uid)) : (closeSheet(), toast('Question sent'));
  }, 'primary block' + (problems.length ? ' hide' : '')), problems.length ? h('p', { class: 'muted center' }, problems[0]) : null);
  drawMap();
}
function sheetThermo(s, itemId) {
  const st = state(), th = st.thermo; s.setTitle('🌡️ Thermometer'); G.sheet.live = true; G.sheet.back = () => openSheet(sheetAskCat, 'thermometer');
  const p = askPosDefault();
  if (!th) {
    const it = item('thermometer', itemId || 't1');
    s.body.append(h('p', { class: 'qtext' }, `Travel at least ${it.name}, then ask "hotter or colder?".`), h('p', { class: 'small muted' }, 'Starting tells the hider where you are now. The app measures the distance as the crow flies while you travel.'),
      h('div', { class: 'card' }, h('div', { class: 'small muted' }, 'Start point'), h('div', { style: 'font-weight:700' }, p ? p.label : 'No position'), p ? h('div', { class: 'small muted' }, coords(p)) : null,
        h('div', { class: 'chips' }, btn('Station', () => pickStation('Start station', (x) => { G.askFrom = { la: x.la, lo: x.lo, label: x.n }; openSheet(sheetThermo, itemId); }), 'sm'), btn('Map', () => pickOnMap('Move the cross to the start point', p, (pt) => { G.askFrom = { ...pt, label: 'Picked on map' }; openSheet(sheetThermo, itemId); }), 'sm'))),
      btn('Start thermometer here', () => { if (!p) return toast('Set a start point'); G.game.emit('ts', { pos: { la: p.la, lo: p.lo }, d: it.d, item: it.id, n: `🌡️ Seekers started a ${it.name} thermometer` }); G.askFrom = null; closeSheet(); }, 'primary block'));
    return;
  }
  const d = p ? geo.dist(th.pos, p) : 0, ok = d >= th.d;
  s.body.append(h('div', { class: 'suggest ' + (ok ? '' : 'unsure') }, h('div', { class: 'big' }, `${fmtD(d)} of ${fmtD(th.d)}`), h('div', { class: 'small' }, ok ? 'Far enough. You can ask now.' : `Keep going: ${fmtD(th.d - d)} to go (straight-line distance).`)),
    h('p', { class: 'small muted' }, `End point: ${p ? p.label : 'no position'}`),
    h('div', { class: 'chips' }, btn('End at station', () => pickStation('End station', (x) => { G.askFrom = { la: x.la, lo: x.lo, label: x.n }; openSheet(sheetThermo); }), 'sm'), btn('End on map', () => pickOnMap('Move the cross to the end point', p, (pt) => { G.askFrom = { ...pt, label: 'Picked on map' }; openSheet(sheetThermo); }), 'sm'), G.askFrom ? btn('Use my position', () => { G.askFrom = null; openSheet(sheetThermo); }, 'sm') : null),
    btn('Ask: hotter or colder?', () => { if (!p) return toast('No end position'); G.game.emit('q', buildQ({ cat: 'thermometer', item: th.item, d: th.d, from: th.pos, pos: p })); G.askFrom = null; closeSheet(); toast('Question sent'); }, 'primary block' + (ok ? '' : ' ghost')),
    ok ? null : h('p', { class: 'small muted center' }, 'You can still ask early if your group allows it.'),
    btn('Cancel this thermometer', () => { G.game.emit('ts', { cancel: true }); closeSheet(); }, 'block ghost'));
}

// ---- randomize: the app picks the replacement question on a spinning reel -------------------
function sheetSpin(s, q) {
  const c = cat(q.cat), size = G.game.cfg.size; s.setTitle('🎲 Randomize'); G.sheet.fixed = true; const rnd = seeded(q.id);
  const ok = (it) => sizeOk(it.size, size) && it.id !== q.item && (!practiceSeek() || practiceOk(c.id, it));
  const before = new Set(state().qs.filter((x) => x.cat === c.id && x.ts <= q.ts && x.ans !== 'randomized').map((x) => x.item)); // asked before this one: the same for everybody, also later
  let pool = c.items.filter((it) => ok(it) && !it.choose && !before.has(it.id));
  if (!pool.length) pool = c.items.filter(ok); if (!pool.length) pool = [item(q.cat, q.item)];
  const ROW = 56, pick = pool[Math.floor(rnd() * pool.length)], loops = Math.max(3, Math.ceil(36 / pool.length));
  const rows = []; for (let i = 0; i < loops; i++) rows.push(...[...pool].sort(() => Math.random() - 0.5)); rows.push(pool[(pool.indexOf(pick) + pool.length - 1) % pool.length], pick, pool[(pool.indexOf(pick) + 1) % pool.length]);
  const strip = h('div', { class: 'strip' }, rows.map((it) => h('div', {}, it.name))), out = h('div', {});
  const go = btn('Spin!', () => {
    go.disabled = true; strip.style.transition = 'transform 4.2s cubic-bezier(.12,.6,.1,1)'; strip.style.transform = `translateY(${-(rows.length - 3) * ROW}px)`;
    const tick = setInterval(() => navigator.vibrate?.(8), 180);
    setTimeout(() => { clearInterval(tick); navigator.vibrate?.([60, 40, 120]); strip.children[rows.length - 2].classList.add('hit');
      out.replaceChildren(h('p', { class: 'qtext center' }, `${c.icon} ${pick.name}`), btn('Ask this question', () => startDraft(c.id, pick.id), 'primary block')); go.remove(); }, 4400);
  }, 'primary block');
  s.body.append(h('p', { class: 'small muted' }, `The hider played Randomize on "${q.title}". You must ask a random other ${c.name} question instead. ${pool.length} to choose from.`),
    h('div', { class: 'reel', style: `--c:${c.color}` }, strip), go, out);
}

// ---- answering -----------------------------------------------------------------------------
export function ansLabel(q) {
  if (q.ans == null) return 'waiting…';
  const special = { veto: '🚫 Veto', none: 'Null answer', cannot: 'Cannot answer', out: 'Not within reach', photo: '📷 Photo', randomized: '🎲 Randomized', manual: 'Answered' };
  return special[q.ans] || cat(q.cat)?.answers.find((a) => a[0] === q.ans)?.[1] || q.ans;
}
function sheetHiderAnswer(s) {
  const st = state(); s.setTitle('Answer');
  if (!myStation()) s.body.append(h('button', { class: 'banner info', onclick: () => pickStation('Your hiding station', setZone) }, h('span', {}, '🚉'), h('span', { class: 'grow' }, h('div', { class: 't' }, 'Set your hiding station'), h('div', { class: 'small muted' }, 'Needed for line and station-name questions. Stays with your team.'))));
  if (st.pending.length) s.body.append(...st.pending.map((q) => h('button', { class: 'banner', style: `border-left-color:${cat(q.cat).color}`, onclick: () => openSheet(sheetAnswer, q) }, h('span', {}, cat(q.cat).icon), h('span', { class: 'grow' }, h('div', { class: 't' }, q.title), h('div', { class: 'small muted' }, 'Tap to answer')))));
  else s.body.append(h('p', { class: 'muted center', style: 'padding:14px' }, 'No open question. New questions pop up here.'));
  s.body.append(btn('A question was asked outside the app…', () => openSheet(sheetAsk), 'block'));
}
const setZone = (st) => { G.game.emit('hz', { station: st.n }, 'h'); G.map.flyTo(st, 15); openSheet(sheetHiderAnswer); };
function sheetAnswer(s, q0) {
  const q = state().q.get(q0.id) || q0, c = cat(q.cat), it = item(q.cat, q.item) || {}, cx = ctx(); s.setTitle(`${c.icon} ${q.title}`); G.sheet.live = isH();
  const first = q.ans == null, photoQ = q.cat === 'photos' && isH(); if (photoQ) { G.sheet.live = false; G.sheet.fixed = true; if (G.shot?.q !== q.id) G.shot = { q: q.id, ticks: new Set() }; }
  const give = (ans, extra = {}) => {
    G.game.emit('a', { q: q.id, ans, n: `✅ ${q.title}: ${ansLabel({ ...q, ans })}`, ...extra });
    if (isH() && first && !['veto', 'randomized'].includes(ans)) openSheet(sheetDraw, q); // a correction does not draw again
     else closeSheet();
  };
  s.body.append(h('p', { class: 'qtext' }, c.ask.replace('___', it.name || '').replace('___', it.name || '')),
    h('p', { class: 'small muted' }, [q.pos ? `Asked from ${coords(q.pos)}` : null, q.acc > 100 ? `⚠️ seeker position only ±${fmtD(q.acc)}` : null, q.sn ? `seekers' nearest: ${q.sn}` : null, q.sd != null ? `seekers' distance: ${fmtD(q.sd)}` : null, q.times ? `asked ${q.times}× (cost ×${q.times})` : null].filter(Boolean).join(' · ')));
  if (q.pos) s.body.append(btn('Show on map', () => { closeSheet(); G.map.flyTo(q.pos, 13); }, 'sm ghost'));
  let ev = null;
  if (isH()) {
    const hp = hiderPos(), hst = myStation();
    if (!hp && q.cat !== 'photos') s.body.append(h('div', { class: 'suggest none' }, 'No position for you yet. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); openSheet(sheetPosition); } }, 'Set it'), ' to get a suggested answer.'));
    else if (q.cat !== 'photos') {
      ev = geo.evaluate(q, hp, hst, cx);
      const acc = (G.loc.pos?.acc || 0) + (q.acc || 0), unsure = ev.ans != null && ev.margin < Math.max(40, acc * 1.5);
      s.body.append(h('div', { class: 'suggest ' + (ev.ans == null ? 'none' : unsure ? 'unsure' : '') },
        h('div', { class: 'small muted' }, ev.ans == null ? 'No automatic suggestion' : unsure ? 'Too close to call: check by hand!' : 'Suggested answer'),
        ev.ans != null ? h('div', { class: 'big' }, ansLabel({ ...q, ans: ev.ans })) : null, h('div', { class: 'small' }, ev.text),
        ev.ans != null && isFinite(ev.margin) ? h('div', { class: 'small muted' }, `Margin ${fmtD(ev.margin)} · your position ${posLabel(G.loc.pos || { src: 'pin', label: 'station centre' })}`) : null));
    }
  } else if (q.ans == null) s.body.append(h('p', { class: 'small muted' }, 'Got the answer another way (WhatsApp, call)? Enter it here and the map updates for everyone.'));
  if (q.ans != null) s.body.append(h('div', { class: 'banner info' }, h('span', { class: 'small' }, 'Current answer: ', h('b', {}, ansLabel(q)), '. Choosing another one corrects it.')));
  const pick = (v, label, cls = '') => btn(label, () => give(v), 'block ' + (ev?.ans === v ? 'ok' : cls));
  if (q.cat === 'tentacles') {
    const opts = (geo.evaluate(q, q.pos, null, cx).options || []);
    s.body.append(h('div', { class: 'col' }, opts.map((n) => pick(n, n)), pick('out', 'Not within reach')));
  } else if (q.cat === 'photos') {
    if (!photoQ) s.body.append(it.must ? mustList(it, 'The photo must show') : null, pick('photo', 'Photo received elsewhere'), pick('cannot', 'Hider cannot answer'));
    else {
      const shot = G.shot, file = h('input', { type: 'file', accept: 'image/*', class: 'hide', onchange: (e) => { const f = e.target.files[0]; if (!f) return; if (shot.url) URL.revokeObjectURL(shot.url); shot.file = f; shot.url = URL.createObjectURL(f); renderSheet(false); } });
      const send = btn('Send this photo', async () => { send.disabled = true; send.textContent = 'Sending…';
        try { const photo = await uploadPhoto(shot.file, G.game.code); G.shot = null; give('photo', { photo }); }
        catch (err) { toast(`Not sent: ${err.message}. The photo is kept, try again when you have signal.`, 6000); send.disabled = false; send.textContent = 'Try again'; } }, 'primary block');
      s.body.append(shot.url ? h('img', { src: shot.url, style: 'width:100%;max-height:38vh;object-fit:contain;border-radius:12px;background:#1f2433' }) : null,
        it.must ? mustList(it, shot.url ? 'Check your photo: does it show' : 'What the photo must show', shot.ticks) : null,
        h('p', { class: 'small muted' }, '👀 Look for station names, street signs, line numbers and shop names in the picture before you send it. The printed rules win if they differ.'),
        file, shot.url ? send : null, btn(shot.url ? '📷 Take another one' : '📷 Take / choose photo', () => file.click(), shot.url ? 'block' : 'primary block'), pick('cannot', 'I cannot answer the question'));
    }
  } else if (c.answers.length) s.body.append(h('div', { class: 'grid2' }, c.answers.map(([v, l]) => pick(v, l, 'dark'))));
  // With a digital deck these powerups exist only while the card is in the hider's hand, and playing one uses it up.
  const dig = isH() ? state().hand : null, has = (id) => !dig || dig.hand.includes(id);
  const spend = (id) => { if (!dig) return; const n = structuredClone(dig); n.hand.splice(n.hand.indexOf(id), 1); saveHand(n); };
  s.body.append(h('div', { class: 'group' }, 'Other'), h('div', { class: 'chips' },
    btn('Null answer', () => give('none'), 'sm'), q.cat !== 'photos' ? btn('Cannot answer', () => give('cannot'), 'sm') : null,
    has('veto') ? btn('🚫 Veto', () => { if (confirm('Play a Veto? The seekers get no answer and you draw no cards.')) { spend('veto'); give('veto'); } }, 'sm') : null,
    has('randomize') ? btn('🎲 Randomize', () => { if (confirm('Play a Randomize? The seekers must ask a random other question from this category.')) { spend('randomize'); give('randomized', { n: `🎲 ${q.title}: randomized. Spin for your new question.` }); } }, 'sm') : null));
  if (dig && !dig.hand.includes('veto') && !dig.hand.includes('randomize')) s.body.append(h('p', { class: 'small muted' }, 'No Veto or Randomize in your hand.'));
}
// What a photo has to show, as a list. With ticks the hider can tick the points off.
function mustList(it, title, ticks) {
  return h('div', { class: 'card must' }, h('b', {}, title), it.must.map((m, i) => { if (!ticks) return h('div', { class: 'small' }, '• ' + m);
    const el = h('button', { class: 'tick' + (ticks.has(i) ? ' on' : ''), onclick: () => { ticks.has(i) ? ticks.delete(i) : ticks.add(i); el.classList.toggle('on', ticks.has(i)); } }, m); return el; }));
}
// The answer, big, as soon as it arrives.
export function showAnswer(id, extra) {
  const q = state().q.get(id); if (!q) return;
  if (q.ans === 'randomized') return openSheet(sheetSpin, q);
  openSheet((s) => { const c = cat(q.cat), it = item(q.cat, q.item) || {}; s.setTitle(`${c.icon} ${q.title}`);
    s.body.append(h('div', { class: 'suggest' + (geo.answered(q) || q.ans === 'photo' ? '' : ' none') }, h('div', { class: 'small muted' }, 'Answer'), h('div', { class: 'big' }, ansLabel(q))),
      q.photo ? h('a', { href: q.photo, target: '_blank' }, h('img', { src: q.photo, style: 'max-width:100%;border-radius:12px;display:block' })) : null, q.photo && it.must ? mustList(it, 'It must show') : null,
      extra ? h('p', { class: 'small muted' }, extra) : null, btn('OK', closeSheet, 'primary block')); }, null, { half: !q.photo, noScrim: !q.photo, fixed: true });
}
function sheetDraw(s, q0) {
  const q = state().q.get(q0.id) || q0, late = q.ansTs - q.ts > answerLimit(q);
  const c = cat(q.cat), times = q.times || 1, chalice = state().chaliceUsed != null && state().chaliceUsed <= 3; s.setTitle('Draw your cards');
  if (late) s.body.append(h('div', { class: 'banner warn' }, h('span', { class: 'small' }, `Answered after the ${answerLimit(q) / 60000} minute limit. By the rules you draw no cards for this one.`)));
  s.body.append(h('div', { class: 'suggest' }, h('div', { class: 'big' }, `Draw ${c.draw + (chalice ? 1 : 0)}, keep ${c.keep}`), times > 1 ? h('div', {}, `${times} separate times (question asked ${times}×).`) : null, chalice ? h('div', { class: 'small' }, `Includes +1 from the Overflowing Chalice (question ${state().chaliceUsed} of 3).`) : null),
    state().hand ? btn('Draw from the digital deck', () => { drawCards(c.draw + (chalice ? 1 : 0), c.keep, times); openSheet(sheetCards); }, 'primary block') : h('p', { class: 'small muted' }, 'Draw from your physical deck. (You can switch to a digital deck under Cards.)'),
    btn('Done', closeSheet, 'block'));
}

// ---- cards and curses --------------------------------------------------------------------------
const saveHand = (hd) => G.game.emit('hand', hd, 'h');
// again = how many more times to draw afterwards (a repeated question is paid several times).
function dealInto(hd, n, keep, times = 1) { const cards = hd.deck.splice(0, n); hd.draw = cards.length ? { cards, keep: Math.min(keep, cards.length), n, k: keep, again: times - 1 } : null; G.sel = []; return hd; }
function drawCards(n, keep, times) { if (!state().hand.deck.length) return toast('The deck is empty'); saveHand(dealInto(structuredClone(state().hand), n, keep, times)); }
function sheetCards(s) {
  const hd = state().hand, size = G.game.cfg.size; s.setTitle('Cards');
  s.body.append(btn('🪄 Cast a curse…', () => openSheet(sheetCurseList), 'primary block'));
  if (!hd) {
    s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Digital hider deck (optional)'), h('p', { class: 'small muted' }, 'Playing with the physical deck? Ignore this. Otherwise the app shuffles the 100-card deck, deals your draws and keeps your hand.'),
      btn('Use a digital deck', () => saveHand({ deck: buildDeck(['tourist']), hand: [], max: 6, draw: null }), 'block'), h('p', { class: 'small muted' }, 'Curse of the Unguided Tourist is left out, as the rulebook recommends for Germany.')));
    return;
  }
  if (hd.draw) {
    const key = hd.draw.cards.join() + hd.deck.length; if (G.revKey !== key) { G.revKey = key; revealCards(hd.draw.cards, 'You drew'); }
    const sel = new Set(G.sel || []);
    s.body.append(h('div', { class: 'group' }, `You drew ${hd.draw.cards.length}: keep ${hd.draw.keep}${hd.draw.again > 0 ? ` · ${hd.draw.again} more draw(s) after this` : ''}`), ...hd.draw.cards.map((id, i) => cardEl(id, size, { sel: sel.has(i), onclick: () => { sel.has(i) ? sel.delete(i) : sel.add(i); G.sel = [...sel]; renderSheet(false); } })),
      btn(`Keep ${sel.size} of ${hd.draw.keep}`, () => { if (sel.size !== hd.draw.keep) return toast(`Select exactly ${hd.draw.keep}`); const n = structuredClone(hd); n.hand.push(...[...sel].map((i) => hd.draw.cards[i])); if (hd.draw.again > 0) dealInto(n, hd.draw.n, hd.draw.k, hd.draw.again); else { n.draw = null; G.sel = []; } saveHand(n); }, 'primary block'));
    return;
  }
  const bonus = handBonus(hd.hand, size), over = hd.hand.length > hd.max;
  s.body.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', {}, `Hand ${hd.hand.length}/${hd.max}`), h('div', { class: 'small muted' }, `Time bonus in hand: +${bonus} min · ${hd.deck.length} cards left in deck`)), btn('Draw…', () => { const n = +prompt('Draw how many cards?', '1'); if (!n) return; const k = +prompt('Keep how many?', String(n)); drawCards(n, k || n); }, 'sm')),
    over ? h('div', { class: 'banner warn' }, h('span', { class: 'small' }, 'Over the hand limit: play or discard cards now.')) : null,
    ...hd.hand.map((id, i) => { const ci = cardInfo(id, size), rm = () => { const n = structuredClone(hd); n.hand.splice(i, 1); return n; };
      return cardEl(id, size, { actions: [ci.type !== 'bonus' ? btn('Play', () => {
        if (ci.type === 'curse') return openSheet(sheetCast, { id: ci.curse.id, handIndex: i });
        const n = rm(); if (id === 'expand') { n.max++; dealInto(n, 1, 1); }
        if (id === 'd1d2') dealInto(n, 2, 2); if (id === 'd2d3') dealInto(n, 3, 3);
        if (id === 'move') { n.hand = []; G.game.emit('chat', { text: '🚚 The hider played MOVE and is relocating. Seekers: stay where you are and ask nothing until the move timer is up.' }); }
        saveHand(n); toast(id === 'd1d2' ? 'Now discard 1 other card' : id === 'd2d3' ? 'Now discard 2 other cards' : ci.name + ' played');
      }, 'sm primary') : null, btn('Discard', () => saveHand(rm()), 'sm')] }); }),
    hd.hand.length ? null : h('p', { class: 'muted center' }, 'Your hand is empty.'),
    btn('Reset deck (new round)', () => { if (confirm('Shuffle a fresh deck and empty your hand?')) saveHand({ deck: buildDeck(['tourist']), hand: [], max: 6, draw: null }); }, 'block ghost'));
}
// Full-screen reveal: each card comes in face down and flips over. Tap for the next one.
const ART = { bonus: '⏱️', powerup: '⚡', curse: '🪄' };
// Optional own card pictures: custom/cards/<name>.jpg (or .png / .webp) replaces the drawn card. See README.
const cardPics = new Map();
function cardPic(name) {
  if (!cardPics.has(name)) cardPics.set(name, new Promise((res) => { const ext = ['jpg', 'png', 'webp']; const tryNext = () => { const e = ext.shift(); if (!e) return res(null); const im = new Image(); im.onload = () => res(im.src); im.onerror = tryNext; im.src = `custom/cards/${name}.${e}`; }; tryNext(); }));
  return cardPics.get(name);
}
const usePic = (face, name) => cardPic(name).then((src) => { if (src) { face.classList.add('pic'); face.replaceChildren(h('img', { src, alt: '' })); } });
export function revealCards(ids, caption, done) {
  const size = G.game.cfg.size, cap = h('div', { class: 'cap' }), hint = h('div', { class: 'hint' }), slot = h('div', {}); let i = -1, busy = false, card = null, up = false;
  const root = h('div', { class: 'reveal', onclick: () => tap() }, cap, slot, hint); document.body.append(root);
  const tap = () => { // first tap turns the card over, the next one moves on
    if (busy) return;
    if (card && !up) { busy = true; up = true; card.classList.remove('in'); card.classList.add('show'); navigator.vibrate?.(30); hint.textContent = '';
      setTimeout(() => { busy = false; hint.textContent = i + 1 < ids.length ? 'Tap for the next card' : 'Tap to continue'; }, 1000); return; }
    next();
  };
  const next = () => {
    const old = slot.firstChild; i++;
    if (i >= ids.length) { root.remove(); done?.(); return; }
    busy = true; up = false; if (old) old.classList.add('out');
    setTimeout(() => {
      const ci = cardInfo(ids[i], size);
      const back = h('div', { class: 'face back' }), front = h('div', { class: 'face front' }); usePic(back, 'back'); usePic(front, ids[i].replace(':', '-'));
      card = h('div', { class: 'pcard ' + ci.type }, back, front); front.append( h('div', { class: 'band' }, h('span', {}, ci.type === 'bonus' ? 'Time bonus' : ci.type), h('span', {}, SIZES[size].name)),
          h('div', { class: 'art' }, ART[ci.type]), h('div', { class: 'ttl' }, ci.name), h('div', { class: 'txt' }, ci.text), ci.cost ? h('div', { class: 'foot' }, 'Casting cost: ' + ci.cost) : h('div', { class: 'foot' }, ci.type === 'bonus' ? 'Keep it until you are found' : 'Play at any time'));
      slot.replaceChildren(card); cap.textContent = caption + (ids.length > 1 ? ` · ${i + 1} of ${ids.length}` : ''); hint.textContent = '';
      requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('in')));
      setTimeout(() => { busy = false; hint.textContent = 'Tap the card to reveal it'; }, 560);
    }, old ? 300 : 0);
  };
  next();
}
function cardEl(id, size, o = {}) {
  const ci = cardInfo(id, size);
  return h('div', { class: `cardc ${ci.type}${o.sel ? ' sel' : ''}`, onclick: o.onclick }, h('div', { class: 'row' }, h('b', { class: 'grow' }, ci.name), h('button', { class: 'btn sm ghost', onclick: (e) => { e.stopPropagation(); revealCards([id], 'Your card'); } }, '🔍'), h('span', { class: 'tag' }, ci.type)), h('div', { class: 'small' }, ci.text), ci.cost ? h('div', { class: 'small muted' }, 'Cost: ' + ci.cost) : null, o.actions ? h('div', { class: 'row' }, o.actions) : null);
}
function sheetCurseList(s) {
  s.setTitle('Cast a curse'); G.sheet.back = () => openSheet(sheetCards); const size = G.game.cfg.size;
  const blocking = state().active.find((c) => curse(c.curse)?.blocks);
  if (blocking) s.body.append(h('div', { class: 'banner warn' }, h('span', { class: 'small' }, `${curse(blocking.curse).name} is still blocking the seekers. Only one blocking curse may be active at a time.`)));
  const hand = state().hand?.hand, list = hand ? CURSES.filter((c) => hand.includes('c:' + c.id)) : CURSES; // digital deck: only what you really hold
  if (!list.length) return s.body.append(h('p', { class: 'muted center', style: 'padding:14px' }, 'No curse in your hand. Curses come from the cards you draw after answering a question.'));
  s.body.append(h('div', { class: 'list card', style: 'padding:4px 12px' }, list.map((c) => h('button', { class: 'item', onclick: () => openSheet(sheetCast, { id: c.id, handIndex: hand ? hand.indexOf('c:' + c.id) : null }) }, h('span', { class: 'grow' }, h('div', { class: 't' }, c.name.replace('Curse of the ', '')), h('div', { class: 'small muted' }, 'Cost: ' + sized(c.cost, size))), h('span', { class: 'muted' }, '›')))));
}
function sheetCast(s, a) {
  const c = curse(a.id), size = G.game.cfg.size, sp = [...G.game.pos].sort((x, y) => y.ts - x.ts)[0], hp = hiderPos(); s.setTitle(c.name); G.sheet.fixed = true; G.sheet.back = () => openSheet(a.handIndex != null ? sheetCards : sheetCurseList);
  const note = h('textarea', { rows: 2, placeholder: 'Message for the seekers (tower height, bird time, destination…)' });
  let photo = null; const prev = h('div', {});
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hide', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; toast('Uploading…'); try { photo = await uploadPhoto(f, G.game.code); prev.replaceChildren(h('img', { src: photo, style: 'max-width:100%;border-radius:10px' })); } catch (err) { toast('Upload failed: ' + err.message); } } });
  s.body.append(h('div', { class: 'cardc curse' }, h('div', {}, sized(c.text, size)), h('div', { class: 'small muted' }, 'Casting cost: ' + sized(c.cost, size))),
    c.note ? h('div', { class: 'banner warn' }, h('span', { class: 'small' }, c.note)) : null,
    sp && hp ? h('p', { class: 'small muted' }, `Seekers are ${fmtD(geo.dist(sp, hp))} from you (${ago(sp.ts, G.game.now())}).`) : null,
    note, file, prev, btn(c.photo ? '📷 Add photo (needed for this curse)' : '📷 Add photo', () => file.click(), 'block'),
    btn('Cast curse', () => {
      const bl = c.blocks && state().active.find((x) => curse(x.curse)?.blocks); if (bl && !confirm(`${curse(bl.curse).name} is still blocking the seekers. Only one blocking curse may be active. Cast anyway?`)) return;
      G.game.emit('curse', { curse: c.id, note: note.value.trim(), photo, n: '🪄 You got cursed! Open the app to reveal the card.' });
      if (a.handIndex != null && state().hand) { const n = structuredClone(state().hand); n.hand.splice(a.handIndex, 1); saveHand(n); }
      closeSheet(); toast(`Curse cast. Cost: ${sized(c.cost, size)}`, 5000);
    }, 'primary block'));
}
function sheetCurses(s) {
  const st = state(), size = G.game.cfg.size; s.setTitle('Curses');
  const row = (c) => { const cu = curse(c.curse) || { name: 'Curse', text: '' };
    return h('div', { class: 'logitem' + (c.cleared ? ' off' : ''), style: '--c:#7a3ff2' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, cu.name), h('span', { class: 'small muted' }, clockTime(c.ts))), h('div', { class: 'small' }, sized(cu.text, size)),
      c.note ? h('div', {}, '“' + c.note + '”') : null, c.photo ? h('img', { src: c.photo, loading: 'lazy' }) : null,
      c.cleared ? h('span', { class: 'tag ok' }, 'cleared ' + clockTime(c.clearedTs)) : btn('✓ Mark as cleared', () => G.game.emit('cc', { c: c.id, n: `✓ ${cu.name} cleared` }), 'sm ok')); };
  s.body.append(...(st.curses.length ? [...st.curses].reverse().map(row) : [h('p', { class: 'muted center', style: 'padding:14px' }, 'No curses yet.')]));
  s.body.append(h('details', {}, h('summary', { class: 'group', style: 'cursor:pointer' }, 'All curses in the deck'), CURSES.map((c) => h('div', { class: 'cardc curse', style: 'margin-top:8px' }, h('b', {}, c.name), h('div', { class: 'small' }, sized(c.text, size)), h('div', { class: 'small muted' }, 'Cost: ' + sized(c.cost, size))))));
}

// ---- log, chat ---------------------------------------------------------------------------------
function sheetLog(s) {
  const st = state(); s.setTitle('Log');
  if (!st.log.length) s.body.append(h('p', { class: 'muted center', style: 'padding:14px' }, 'Nothing yet. Questions, answers and curses appear here.'));
  for (const l of [...st.log].reverse()) {
    if (l.k === 'q') { const q = l.q, c = cat(q.cat);
      s.body.append(h('div', { class: 'logitem' + (q.off ? ' off' : ''), style: `--c:${c.color}` }, h('div', { class: 'row' }, h('b', { class: 'grow' }, `${c.icon} ${q.title}`), h('span', { class: 'small muted' }, clockTime(q.ts))),
        h('div', { class: 'ans' }, ansLabel(q), q.off ? ' (ignored on map)' : ''), q.photo ? h('a', { href: q.photo, target: '_blank' }, h('img', { src: q.photo, loading: 'lazy' })) : null,
        h('div', { class: 'row wrap' }, q.pos ? btn('Map', () => { closeSheet(); G.map.flyTo(q.pos, 13); }, 'sm') : null, btn(q.ans == null ? 'Answer' : 'Correct', () => openSheet(sheetAnswer, q), 'sm'), q.ans === 'randomized' && !isH() ? btn('🎲 Spin', () => openSheet(sheetSpin, q), 'sm primary') : null,
          btn(q.off ? 'Use again' : 'Ignore', () => G.game.emit('qe', { q: q.id, patch: { off: !q.off } }), 'sm ghost'))));
    } else if (l.k === 'curse') { const cu = curse(l.c.curse) || { name: 'Curse' }; s.body.append(h('div', { class: 'logitem', style: '--c:#7a3ff2' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, '🪄 ' + cu.name), h('span', { class: 'small muted' }, clockTime(l.ts))), l.c.note ? h('div', { class: 'small' }, l.c.note) : null)); }
    else if (l.k === 'cards') s.body.append(h('div', { class: 'logitem' }, h('div', { class: 'row' }, h('span', { class: 'grow small' }, l.text), h('span', { class: 'small muted' }, clockTime(l.ts)))));
    else s.body.append(h('div', { class: 'logitem' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, { hiding: '🏃 Hiding period started', seeking: '🔎 Seeking started', found: '🎉 Hider found', pause: '⏸ Paused', resume: '▶️ Resumed', 'eg-ask': '🏁 Seekers requested the end game', 'eg-on': '🏁 End game started', 'eg-no': '🏁 End game refused: not in the zone' }[l.p] || l.p), h('span', { class: 'small muted' }, clockTime(l.ts)))));
  }
}
function sheetChat(s) {
  const st = state(); s.setTitle('Chat & photos');
  if (st.chat.length) G.game.local.chatSeen = st.chat[st.chat.length - 1].ts, G.game.save();
  const list = h('div', { class: 'col' }, st.chat.map((m) => h('div', { class: 'msg' + (m.pid === me.pid ? ' me' : '') }, h('div', { class: 'who' }, `${m.from || (m.role === 'h' ? 'Hider' : 'Seeker')} · ${clockTime(m.ts)}`), m.text ? h('div', {}, m.text) : null, m.photo ? h('a', { href: m.photo, target: '_blank' }, h('img', { src: m.photo, loading: 'lazy' })) : null)));
  const input = h('input', { type: 'text', placeholder: 'Message', value: G.chatText || '', oninput: (e) => { G.chatText = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') send(); } });
  const send = (photo) => { const text = input.value.trim(); if (!text && !photo) return; input.value = G.chatText = ''; G.game.emit('chat', { text, photo, from: me.name || (isH() ? 'Hider' : 'Seeker'), n: `✉️ ${me.name || 'Message'}: ${photo ? 'sent a photo' : text.slice(0, 80)}` }); };
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hide', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; toast('Uploading…'); try { send(await uploadPhoto(f, G.game.code)); } catch (err) { toast('Upload failed: ' + err.message); } } });
  s.body.append(st.chat.length ? list : h('p', { class: 'muted center', style: 'padding:14px' }, 'No messages yet. Photos and evidence go here too.'), file, h('div', { class: 'row' }, btn('📷', () => file.click()), h('div', { class: 'grow' }, input), btn('Send', () => send(), 'primary')));
  setTimeout(() => { s.body.scrollTop = s.body.scrollHeight; }, 0);
}

// ---- layers, places, more ------------------------------------------------------------------------
function sheetLayers(s) {
  s.setTitle('Map layers'); const t = (label, on, fn, sub) => h('button', { class: 'item', onclick: () => { fn(); refresh(); } }, h('span', { class: 'grow' }, h('div', { class: 't' }, label), sub ? h('div', { class: 'small muted' }, sub) : null), h('span', { class: 'tag ' + (on ? 'ok' : '') }, on ? 'on' : 'off'));
  s.body.append(h('div', { class: 'list card', style: 'padding:4px 12px' },
    t('Shade impossible areas', G.ui.mask, () => { G.ui.mask = !G.ui.mask; }),
    isH() ? t('Show what the seekers know', !!G.game.local.seekerView, () => G.game.setLocal({ seekerView: !G.game.local.seekerView }), 'Shades the map from your answers so far') : null,
    isH() || practiceSeek() ? t('Stations', G.ui.stations, () => { G.ui.stations = !G.ui.stations; }, isH() ? 'Green = the seekers cannot rule it out yet.' : 'Practice game: tap a station to travel there.')
      : h('div', { class: 'item dim', style: 'opacity:.45' }, h('span', { class: 'grow' }, h('div', { class: 't' }, 'Stations'), h('div', { class: 'small muted' }, 'Hider only: seekers do not get to see the stations.')), h('span', { class: 'tag' }, '🔒')),
    t('Question pins', G.ui.pins, () => { G.ui.pins = !G.ui.pins; })),
  h('div', { class: 'group' }, 'Show places'), h('div', { class: 'chips' }, [['museum', 'Museums'], ['library', 'Libraries'], ['cinema', 'Cinemas'], ['hospital', 'Hospitals'], ['park', 'Parks'], ['zoo', 'Zoos'], ['consulate', 'Consulates'], ['peak', 'Mountains'], ['golf', 'Golf'], ['theme_park', 'Amusement']].map(([k, n]) =>
    h('button', { class: 'chip' + (G.ui.pois === k ? ' on' : ''), onclick: () => { G.ui.pois = G.ui.pois === k ? null : k; G.sheet.keepPois = true; refresh(); } }, n))),
  h('p', { class: 'small muted' }, 'Tap a dot on the map to see its name. Distances are measured to these points, like the map icon in the rulebook.'));
  G.sheet.onClose = null;
}
function sheetPlaces(s, set) {
  const ex = state().excluded[set] || [], all = DATA.poi[set] || []; s.setTitle(`Places: ${set.replace('_', ' ')}`);
  s.body.append(h('p', { class: 'small muted' }, 'Switch off anything your group agrees does not count. This applies to everyone in the game and changes the map.'),
    h('div', { class: 'list card', style: 'padding:4px 12px' }, all.map((p) => { const off = ex.includes(p.n);
      return h('button', { class: 'item' + (off ? ' dim' : ''), onclick: () => G.game.emit('poix', { set, name: p.n, off: !off }) }, h('span', { class: 'grow t' }, p.n), h('span', { class: 'tag ' + (off ? 'bad' : 'ok') }, off ? 'off' : 'counts')); })));
}
// Result of the round.
function sheetRecap(s) {
  const st = state(), size = G.game.cfg.size, cl = st.clock, start = cl.seekStart ?? (cl.hideStart ? cl.hideStart + hideMin() * 60000 : null), ms = elapsed({ ...cl, seekStart: start }, G.game.now());
  s.setTitle('🎉 Result'); const bonus = isH() && st.hand ? handBonus(st.hand.hand, size) : 0, n = {}; for (const q of st.qs) n[q.cat] = (n[q.cat] || 0) + 1;
  const parts = Object.entries(n).map(([k, v]) => `${cat(k).icon} ${v}`).join('  ');
  const text = [`${G.game.cfg.name}: hidden for ${hms(ms)}`, bonus ? `+ ${bonus} min time bonus = ${hms(ms + bonus * 60000)}` : null, `${st.qs.length} questions ${parts}`, `${st.curses.length} curses`].filter(Boolean).join('\n');
  s.body.append(h('div', { class: 'suggest' }, h('div', { class: 'small muted' }, 'Hidden for'), h('div', { class: 'big' }, hms(ms)), bonus ? h('div', {}, `+ ${bonus} min from your hand = `, h('b', {}, hms(ms + bonus * 60000))) : null),
    h('p', {}, `${st.qs.length} questions  ${parts}`), h('p', {}, `🪄 ${st.curses.length} curses`),
    isH() && !st.hand ? h('p', { class: 'small muted' }, 'Add the time bonus cards from your physical hand.') : !isH() ? h('p', { class: 'small muted' }, 'The hider adds the time bonus cards still in hand.') : null,
    btn('Send result to the chat', () => { G.game.emit('chat', { text: '🎉 ' + text, from: me.name || (isH() ? 'Hider' : 'Seeker'), n: '🎉 Result of the round' }); closeSheet(); toast('Sent'); }, 'primary block'), btn('Share…', () => share(text), 'block'));
}
function sheetMore(s) {
  const g = G.game, ci = clockInfo(), known = games().find((x) => x.code === g.code) || {}, c = state().clock; s.setTitle('More');
  const phase = (p, label, cls = '') => btn(label, () => { g.emit('phase', { p, t: g.now(), n: label }); }, 'block ' + cls);
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Round'), h('p', { class: 'small muted' }, `${SIZES[g.cfg.size].name} game · hiding period ${hideMin()} min · hiding zone ${fmtD(ctx().zone)} · clock: ${ci.label} ${ci.text}`),
    !c.hideStart && !c.found ? phase('hiding', '🏃 Start hiding period', 'primary') : null,
    c.found ? [btn('🎉 Show the result', () => openSheet(sheetRecap), 'block primary'), g.cfg.ai ? null : btn('🏃 Start the next round', () => { if (confirm('Start a new round with the same hider? Questions, curses and the shaded map start fresh. The log is kept.')) g.emit('phase', { p: 'hiding', t: g.now(), n: '🏃 New round: hiding period started' }); }, 'block')] : null,
    ci.phase === 'hiding' ? phase('seeking', '🔎 Start seeking now') : null,
    ci.phase === 'seeking' && !isH() && !state().endgame ? btn('🏁 We are in the zone and off transit: start end game', () => { g.emit('eg', { p: 'ask', n: '🏁 Seekers say they are in your zone and off transit. Confirm the end game.' }); closeSheet(); }, 'block') : null,
    ci.phase === 'seeking' && isH() && state().endgame?.p !== 'on' ? btn('🏁 Seekers are in my zone: start end game', () => { g.emit('eg', { p: 'on', n: '🏁 End game! The hider must stay put.' }); closeSheet(); }, 'block') : null,
    ci.phase === 'seeking' ? [g.cfg.ai ? null : btn('🎉 Hider found!', () => { if (!confirm('Stop the clock: the hider was found?')) return; g.emit('phase', { p: 'found', t: g.now(), n: '🎉 Hider found!' }); openSheet(sheetRecap); }, 'block ok'), c.pauseAt ? phase('resume', '▶️ Resume') : phase('pause', '⏸ Pause game', 'ghost')] : null));
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Invite'),
    !isH() || known.sk ? btn('🔎 Share seeker link', () => share(linkFor(known.sk || g.code), 'Join as seeker'), 'block') : null,
    // The hider side opens on one phone only. Seekers can hand the link over once; after that it is locked.
    isH() ? btn('🙈 Add another hider phone', async () => { try { await api('hseat', { code: g.code, pid: me.pid }); await share(linkFor(g.code), 'Join as hider'); toast('The next phone that opens the link joins your side'); } catch (err) { toast(err.message); } }, 'block')
      : g.cfg.ai ? null : known.hk && !g.hjoined ? btn('🙈 Invite the hider (works once)', () => share(linkFor(known.hk), 'Join as hider'), 'block')
      : h('p', { class: 'small muted' }, g.hjoined ? '🔒 The hider has joined. The hider side is locked to their phone and cannot be opened by seekers.' : 'The hider invitation is on the phone that created the game.'),
    h('p', { class: 'small muted' }, isH() ? 'Only phones you add can open the hider side.' : 'The hider link works for the first phone that opens it. A phone that has played as seeker in this game can never open it.')));
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'My position'), h('p', { class: 'small muted' }, posLabel(G.loc.pos)), btn('Position settings', () => openSheet(sheetPosition), 'block')));
  if (isH()) s.body.append(h('div', { class: 'card' }, h('h2', {}, 'My hiding zone'), h('p', { class: 'small muted' }, myStation() ? `${myStation().n} · ${myStation().l.join(', ')}` : 'Not set'), btn('Choose station', () => pickStation('Your hiding station', setZone), 'block')));
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Maps & network'),
    h('a', { class: 'btn block', href: 'https://www.bvg.de/de/verbindungen/netzplaene-und-linien', target: '_blank', rel: 'noopener' }, '🗺️ BVG network maps (PDF)'),
    h('a', { class: 'btn block', href: 'https://fahrinfo.vbb.de/', target: '_blank', rel: 'noopener' }, '🚆 VBB journey planner'),
    G.elDl = btn('⬇️ Download Berlin map for offline use', async (e) => { e.target.disabled = true; try { const r = await preloadBerlin((d, t) => { e.target.textContent = `Downloading… ${Math.round(d / t * 100)} %`; }); e.target.textContent = `Offline map ready (${r.done - r.failed} tiles)`; } catch { e.target.textContent = 'Download failed: try again on Wi-Fi'; e.target.disabled = false; } }, 'block')));
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Notifications'), h('p', { class: 'small muted' }, 'Get a push when a question, answer or curse arrives. On iPhone: first add the app to your Home Screen (Share → Add to Home Screen), then tap here.'), btn('🔔 Enable notifications', enablePush, 'block'), btn('Send me a test notification', testPush, 'block ghost')));
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Places that count'), h('div', { class: 'chips' }, ['museum', 'library', 'cinema', 'hospital', 'park', 'zoo', 'consulate', 'peak', 'golf', 'theme_park', 'aquarium'].map((k) => btn(k.replace('_', ' '), () => openSheet(sheetPlaces, k, { back: () => openSheet(sheetMore) }), 'sm')))));
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'Quick rules'), h('ul', { class: 'small', style: 'margin:0;padding-left:18px' }, ['Hider must be at a station when the hiding period ends; the zone is ' + fmtD(ctx().zone) + ' around it.', 'One question at a time. 5 min to answer, photos ' + SIZES[g.cfg.size].photoMin + ' min.', 'Asking a question again costs double, then triple…', 'Hand limit 6. Time bonuses only count if still in hand when found.', 'End game starts when seekers are in the zone and off transit: the hider must stay put.', 'Found = within 2 m and spotted.', 'Google Street View is not allowed.'].map((t) => h('li', {}, t)))));
  if (g.cfg.ai) s.body.append(btn('🤖 Claude panel', () => openSheet(aiSheet), 'block primary'));
  s.body.append(h('div', { class: 'card' }, h('h2', {}, 'App version'), h('p', { class: 'small muted' }, `Version ${VERSION}`), btn('Check for update and reload', hardUpdate, 'block')));
  s.body.append(btn('Leave this game', () => { if (confirm('Remove this game from this phone?')) { forgetGame(g.code); location.hash = ''; } }, 'block ghost'));
}

// The service worker carries push and offline use. If it is not running, say so instead of waiting forever.
const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('the background part of the app is not running. Use "Check for update and reload" under More, then try again')), 6000))]);
// ---- push notifications ---------------------------------------------------------------------------
async function enablePush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('Not supported here. On iPhone, add the app to the Home Screen first.', 6000);
    if (await Notification.requestPermission() !== 'granted') return toast('Notifications were not allowed');
    const reg = await swReady(), key = (await api('ping')).vapid;
    const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    await api('subscribe', { code: G.game.code, pid: me.pid, endpoint: sub.endpoint });
    const cache = await caches.open('hs-meta'); await cache.put('game', new Response(JSON.stringify({ code: G.game.code, pid: me.pid })));
    toast('Notifications are on');
  } catch (err) { toast('Could not enable notifications: ' + err.message, 6000); }
}
// Once allowed on this phone, every game you open is registered automatically.
async function autoPush(game) {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return;
    const sub = await (await swReady()).pushManager.getSubscription(); if (!sub) return;
    await api('subscribe', { code: game.code, pid: me.pid, endpoint: sub.endpoint });
    await (await caches.open('hs-meta')).put('game', new Response(JSON.stringify({ code: game.code, pid: me.pid })));
  } catch { /* offline: next time */ }
}
async function testPush() {
  try {
    await autoPush(G.game); const r = await api('pushtest', { code: G.game.code, pid: me.pid });
    const ok = r.status >= 200 && r.status < 300;
    alert(ok ? 'The push service accepted the test. Close or background the app now: the notification should arrive within a few seconds.\n\nIf nothing arrives: iPhone Settings → Notifications → this app → allow, and check Focus / Do Not Disturb.'
      : `The push service refused the test.\n\nService: ${r.service}\nStatus: ${r.status || 'no answer'} ${r.answer || r.error || ''}${r.subject_ok ? '' : '\n\npush_subject in deploy.config.json must be a real address like mailto:name@yourdomain.de. Fix it and deploy again.'}`);
  } catch (err) { alert('Test failed: ' + err.message + '\n\nTap "Enable notifications" first.'); }
}
async function hardUpdate() {
  try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.update(); for (const k of await caches.keys()) if (k.startsWith('hs-v')) await caches.delete(k); } catch { /* ignore */ }
  location.reload();
}

// ---- boot --------------------------------------------------------------------------------------
function route() { const m = /^#g\/([A-Za-z0-9]+)/.exec(location.hash); if (m) viewGame(m[1].toUpperCase()); else viewHome(); }
window.addEventListener('hashchange', route);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.open && location.hash !== e.data.open) location.hash = e.data.open; }); // tapped a notification
}
route();
