// Local state + sync with the server. Everything is an event in an append-only log;
// the visible game state is rebuilt from the log, so two phones always agree and
// nothing is lost while a phone is offline (events wait in an outbox).
const LS = localStorage;
const read = (k, d) => { try { return JSON.parse(LS.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { LS.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export const me = read('hs.me', null) || (() => { const m = { pid: uid(), name: '' }; write('hs.me', m); return m; })();
export const saveMe = () => write('hs.me', me);
export const games = () => read('hs.games', []);
export function rememberGame(g) { const l = games().filter((x) => x.code !== g.code); l.unshift(g); write('hs.games', l.slice(0, 12)); }
export const forgetGame = (code) => { write('hs.games', games().filter((x) => x.code !== code)); LS.removeItem('hs.g.' + code); };

export async function api(action, body, opts = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), opts.timeout || 12000);
  try {
    const r = await fetch('api/?a=' + action, { method: 'POST', signal: ctl.signal, ...(body instanceof FormData ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }) });
    const j = await r.json().catch(() => ({ error: 'Bad response from server' }));
    if (!r.ok || j.error) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  } finally { clearTimeout(t); }
}

export class Game {
  constructor(code) {
    this.code = code; const s = read('hs.g.' + code, {});
    this.events = s.events || []; this.since = s.since || 0; this.outbox = s.outbox || [];
    this.cfg = s.cfg || null; this.role = s.role || null; this.local = s.local || {}; // local: never leaves this phone
    this.pos = []; this.online = false; this.offset = 0; this.listeners = new Set(); this.myPos = null; this.alive = true;
  }
  save() { write('hs.g.' + this.code, { events: this.events.slice(-1500), since: this.since, outbox: this.outbox, cfg: this.cfg, role: this.role, local: this.local }); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed(what = 'state') { this._state = null; for (const fn of this.listeners) fn(what); }
  now() { return Date.now() + this.offset; }

  // data.n = short text for the other side's push notification
  emit(type, data = {}, vis = 'a') {
    const e = { uid: uid(), type, data, vis, ts: this.now(), role: this.role, pid: me.pid, local: true };
    this.events.push(e); this.outbox.push({ uid: e.uid, type, data, vis }); this.save(); this.changed();
    this.sync(); return e;
  }
  setLocal(patch) { Object.assign(this.local, patch); this.save(); this.changed(); }

  async sync() {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      const sending = this.outbox.slice(0, 50);
      const r = await api('sync', { code: this.code, pid: me.pid, name: me.name, since: this.since, events: sending, pos: this.role === 's' ? this.myPos : null });
      this.offset = r.now - Date.now(); this.role = r.role; this.cfg = r.cfg; this.hjoined = !!r.hjoined;
      const sent = new Set(sending.map((e) => e.uid)); this.outbox = this.outbox.filter((e) => !sent.has(e.uid));
      let fresh = [];
      if (r.events.length) {
        const byUid = new Map(this.events.map((e, i) => [e.uid, i]));
        for (const e of r.events) {
          if (byUid.has(e.uid)) this.events[byUid.get(e.uid)] = e; else { this.events.push(e); if (e.pid !== me.pid) fresh.push(e); }
          this.since = Math.max(this.since, e.id);
        }
        // server order first, then anything still waiting to be sent
        this.events.sort((a, b) => (a.id ?? Infinity) - (b.id ?? Infinity) || a.ts - b.ts);
      }
      const posChanged = JSON.stringify(r.pos) !== JSON.stringify(this.pos); this.pos = r.pos;
      const was = this.online; this.online = true; this.save();
      if (r.events.length || !was) this.changed(); else if (posChanged) this.changed('pos');
      if (fresh.length) for (const fn of this.listeners) fn('incoming', fresh);
    } catch (err) {
      if (/Unknown game/.test(err.message)) { this.dead = true; this.changed(); }
      if (/hider side/.test(err.message)) { this.denied = err.message; this.role = null; this.save(); this.changed(); }
      if (this.online) { this.online = false; this.changed('net'); }
    } finally { this.busy = false; if (this.again) { this.again = false; this.sync(); } }
  }
  start() {
    const tick = () => { if (!this.alive) return; this.sync(); this.timer = setTimeout(tick, document.hidden ? 15000 : this.outbox.length ? 2000 : 3500); };
    tick();
    this.vis = () => { if (!document.hidden) this.sync(); }; document.addEventListener('visibilitychange', this.vis);
    window.addEventListener('online', this.vis);
  }
  stop() { this.alive = false; clearTimeout(this.timer); document.removeEventListener('visibilitychange', this.vis); window.removeEventListener('online', this.vis); }

  // ---- derived state -------------------------------------------------------
  get state() { return this._state ||= fold(this.events); }
}

export function fold(events) {
  const s = { qs: [], q: new Map(), curses: [], chat: [], phases: [], thermo: null, excluded: {}, hz: null, hand: null, endgame: null, log: [], round: 1 };
  let over = false, newHz = false, newHand = false; // a round that ended: the next hiding period starts with a clean map
  for (const e of events) {
    const d = e.data || {};
    switch (e.type) {
      case 'q': { const q = { ...d, id: e.uid, ts: e.ts, by: e.role, ans: null }; s.qs.push(q); s.q.set(q.id, q); s.log.push({ k: 'q', q, ts: e.ts }); if (q.cat === 'thermometer') s.thermo = null; break; }
      case 'a': { const q = s.q.get(d.q); if (q) { q.ans = d.ans; q.ansTs = e.ts; q.photo = d.photo || q.photo; q.note = d.note; q.ansBy = e.role; } break; }
      case 'qe': { const q = s.q.get(d.q); if (q) Object.assign(q, d.patch || {}); break; }
      case 'ts': s.thermo = d.cancel ? null : { ...d, ts: e.ts }; break;
      case 'curse': { const c = { ...d, id: e.uid, ts: e.ts, cleared: false }; s.curses.push(c); s.log.push({ k: 'curse', c, ts: e.ts }); break; }
      case 'cc': { const c = s.curses.find((x) => x.id === d.c); if (c) { c.cleared = true; c.clearedTs = e.ts; } break; }
      case 'chat': s.chat.push({ ...d, id: e.uid, ts: e.ts, role: e.role, pid: e.pid }); break;
      case 'eg': s.endgame = d.p === 'no' ? null : { p: d.p, ts: e.ts }; s.log.push({ k: 'phase', p: 'eg-' + d.p, ts: e.ts }); break;
      case 'phase':
        if (d.p === 'hiding') {
          s.endgame = null;
          if (over) { s.qs = []; s.curses = []; s.thermo = null; if (!newHz) s.hz = null; if (!newHand) s.hand = null; s.round++; }
          over = false;
        }
        if (d.p === 'found') { over = true; newHz = newHand = false; s.endgame = null; }
        s.phases.push({ p: d.p, ts: d.t || e.ts }); s.log.push({ k: 'phase', p: d.p, ts: d.t || e.ts, note: d.note }); break;
      case 'poix': { const l = (s.excluded[d.set] ||= []); const i = l.indexOf(d.name); if (d.off && i < 0) l.push(d.name); if (!d.off && i >= 0) l.splice(i, 1); break; }
      case 'hz': s.hz = d; newHz = true; break;
      case 'hand': s.hand = d; newHand = true; break;
      case 'cards': s.log.push({ k: 'cards', text: d.text, ts: e.ts }); break;
    }
  }
  // Overflowing Chalice: +1 card for the next three answered questions, then it is used up.
  const ch = s.curses.filter((c) => c.curse === 'chalice' && !c.cleared).pop();
  s.chaliceUsed = ch ? s.qs.filter((q) => q.ans != null && q.ansTs > ch.ts && !['veto', 'randomized'].includes(q.ans)).length : null;
  // clock: hiding period -> seeking (the hider's time) -> found; pauses stop it
  let hideStart = null, seekStart = null, found = null, paused = 0, pauseAt = null;
  for (const p of s.phases) {
    if (p.p === 'hiding') { hideStart = p.ts; seekStart = found = null; paused = 0; pauseAt = null; }
    else if (p.p === 'seeking') seekStart = p.ts;
    else if (p.p === 'found') found = p.ts;
    else if (p.p === 'pause' && pauseAt == null) pauseAt = p.ts;
    else if (p.p === 'resume' && pauseAt != null) { if (seekStart) paused += p.ts - Math.max(pauseAt, seekStart); pauseAt = null; }
  }
  s.clock = { hideStart, seekStart, found, paused, pauseAt };
  s.pending = s.qs.filter((q) => q.ans == null && !q.off);
  s.active = s.curses.filter((c) => !c.cleared);
  return s;
}
export function elapsed(clock, now) { // hider's time in ms
  if (!clock.seekStart) return 0;
  const end = clock.found ?? clock.pauseAt ?? now;
  return Math.max(0, end - clock.seekStart - clock.paused);
}

// ---- geolocation -------------------------------------------------------------
// The #1 cause of "my dot is 1-3 km off" on iPhone is the per-app "Precise Location"
// switch being off: iOS then reports a blurred position with ~1-3 km accuracy.
export class Locator {
  constructor(onChange) { this.onChange = onChange; this.gps = null; this.manual = read('hs.manualPos', null); this.err = null; }
  get pos() { return this.manual || this.gps; }
  start() {
    if (!navigator.geolocation || this.wid != null) return;
    this.wid = navigator.geolocation.watchPosition((p) => {
      this.err = null;
      this.gps = { la: p.coords.latitude, lo: p.coords.longitude, acc: Math.round(p.coords.accuracy), alt: p.coords.altitude, ts: p.timestamp, src: 'gps' };
      this.onChange();
    }, (e) => { this.err = e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable'; this.onChange(); },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }
  restart() { this.stop(); this.start(); } // iOS often stops updating after the app was in the background
  stop() { if (this.wid != null) navigator.geolocation.clearWatch(this.wid); this.wid = null; }
  setManual(p, label) { this.manual = p ? { la: p.la, lo: p.lo, acc: 0, ts: Date.now(), src: 'pin', label } : null; write('hs.manualPos', this.manual); this.onChange(); }
  // 'good' | 'ok' | 'coarse' (probably Precise Location off) | 'none'
  quality() { const p = this.pos; if (!p) return 'none'; if (p.src === 'pin') return 'good'; return p.acc <= 30 ? 'good' : p.acc <= 150 ? 'ok' : 'coarse'; }
}

// Shrink a photo in the browser before upload (phones produce 5-10 MB files).
export async function uploadPhoto(file, code) {
  let blob = null;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82)) ;
  } catch { blob = null; }
  // Never send the original file: it can carry the GPS position in its metadata.
  if (!blob) throw new Error('this picture could not be read. Take it again or use a screenshot of it');
  const fd = new FormData(); fd.append('code', code); fd.append('file', blob, 'photo.jpg');
  return (await api('upload', fd, { timeout: 60000 })).url;
}
