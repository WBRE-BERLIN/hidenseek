// Map (MapLibre GL + OpenFreeMap vector tiles) with a canvas overlay that greys out
// every area the hider cannot be in. The overlay is redrawn in screen space on each
// frame, so circles and borders stay sharp at any zoom.
/* global maplibregl */
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const D2R = Math.PI / 180;
const mx = (lo) => (lo + 180) / 360;
const my = (la) => (1 - Math.log(Math.tan(la * D2R) + 1 / Math.cos(la * D2R)) / Math.PI) / 2;
const EARTH = 40075016.686;

function ring(la, lo, r, n = 72) { // geojson circle polygon
  const pts = [], k = Math.cos(la * D2R);
  for (let i = 0; i <= n; i++) { const a = 2 * Math.PI * i / n; pts.push([lo + (r * Math.sin(a)) / (111320 * k), la + (r * Math.cos(a)) / 110574]); }
  return pts;
}
const fc = (features) => ({ type: 'FeatureCollection', features });
const pt = (p, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lo, p.la] }, properties: props });

export class MapView {
  constructor(el, opts = {}) {
    this.opts = opts; this.shapes = []; this.merc = new WeakMap(); this.maskOn = true;
    this.map = new maplibregl.Map({
      container: el, style: STYLE, center: [13.405, 52.52], zoom: 10.5, minZoom: 6, maxZoom: 19,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0,
      fadeDuration: 0, maxBounds: [[5, 46.5], [22, 56]],
    });
    const m = this.map; m.touchZoomRotate.disableRotation(); m.keyboard.disableRotation();
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 110 }), 'bottom-left');
    this.canvas = document.createElement('canvas'); this.canvas.className = 'mask';
    m.getCanvasContainer().appendChild(this.canvas);
    this.tmp = document.createElement('canvas'); this.allowed = document.createElement('canvas');
    m.on('render', () => this.draw()); m.on('resize', () => this.draw());
    this.ready = new Promise((res) => m.on('load', () => { this.setup(); res(); }));
    m.on('error', (e) => { if (!this.loadedOnce && opts.onTileError) opts.onTileError(e); });
    // long press = context action (set position, measure ...)
    let timer = null, start = null;
    const cancel = () => { clearTimeout(timer); timer = null; };
    m.on('touchstart', (e) => { if (e.originalEvent.touches.length > 1) return cancel(); start = e.point; timer = setTimeout(() => { timer = null; navigator.vibrate?.(15); opts.onLongPress?.({ la: e.lngLat.lat, lo: e.lngLat.lng }); }, 550); });
    m.on('touchmove', (e) => { if (timer && start && Math.hypot(e.point.x - start.x, e.point.y - start.y) > 8) cancel(); });
    m.on('touchend', cancel); m.on('touchcancel', cancel);
    m.on('contextmenu', (e) => opts.onLongPress?.({ la: e.lngLat.lat, lo: e.lngLat.lng }));
    m.on('click', (e) => {
      const f = m.queryRenderedFeatures(e.point, { layers: ['hs-stations', 'hs-pois', 'hs-pins', 'hs-people'].filter((l) => m.getLayer(l)) })[0];
      opts.onClick?.({ la: e.lngLat.lat, lo: e.lngLat.lng }, f ? f.properties : null);
    });
  }
  setup() {
    const m = this.map; this.loadedOnce = true;
    const at = m.getContainer().querySelector('.maplibregl-ctrl-attrib'); if (at) { at.classList.remove('maplibregl-compact-show'); at.removeAttribute('open'); } // start collapsed: tap the (i) to read it
    for (const l of m.getStyle().layers) if (l.type === 'fill-extrusion') m.removeLayer(l.id); // flat = fast
    const src = (id) => m.addSource(id, { type: 'geojson', data: fc([]) });
    ['hs-area', 'hs-stations', 'hs-pois', 'hs-pins', 'hs-people', 'hs-lines'].forEach(src);
    m.addLayer({ id: 'hs-area-fill', type: 'fill', source: 'hs-area', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['get', 'o'] } });
    m.addLayer({ id: 'hs-area-line', type: 'line', source: 'hs-area', paint: { 'line-color': ['get', 'c'], 'line-width': 2, 'line-dasharray': [2, 2] } });
    m.addLayer({ id: 'hs-lines', type: 'line', source: 'hs-lines', paint: { 'line-color': ['get', 'c'], 'line-width': 3, 'line-dasharray': [1, 1.5] } });
    m.addLayer({ id: 'hs-lines-label', type: 'symbol', source: 'hs-lines', layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 't'], 'text-size': 13, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-halo-color': '#fff', 'text-halo-width': 2, 'text-color': '#111' } });
    m.addLayer({ id: 'hs-pois', type: 'circle', source: 'hs-pois', paint: { 'circle-radius': 5, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'hs-stations', type: 'circle', source: 'hs-stations', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3, 14, 7], 'circle-color': ['case', ['get', 'on'], '#12a150', '#9aa0a6'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'hs-stations-label', type: 'symbol', source: 'hs-stations', minzoom: 11.5, layout: { 'text-field': ['get', 'n'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] }, paint: { 'text-halo-color': '#fff', 'text-halo-width': 1.5, 'text-color': '#0b3d1f' } });
    m.addLayer({ id: 'hs-pins', type: 'circle', source: 'hs-pins', paint: { 'circle-radius': 7, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    m.addLayer({ id: 'hs-pins-label', type: 'symbol', source: 'hs-pins', layout: { 'text-field': ['get', 't'], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-font': ['Noto Sans Bold'], 'text-optional': true }, paint: { 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
    m.addLayer({ id: 'hs-people', type: 'circle', source: 'hs-people', paint: { 'circle-radius': 9, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3, 'circle-opacity': ['case', ['get', 'stale'], 0.45, 1] } });
    m.addLayer({ id: 'hs-people-label', type: 'symbol', source: 'hs-people', layout: { 'text-field': ['get', 't'], 'text-size': 12, 'text-offset': [0, -1.5], 'text-anchor': 'bottom', 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-halo-color': '#fff', 'text-halo-width': 2, 'text-color': '#111' } });
    this.flush();
  }
  // Layers are set through a small cache so callers need not wait for the style.
  set(id, data) { (this.pending ||= {})[id] = data; if (this.loadedOnce) this.flush(); }
  flush() { for (const id in this.pending) this.map.getSource(id)?.setData(this.pending[id]); this.pending = {}; }

  // people: [{name, la, lo, acc, color, stale}]  areas: [{la, lo, r, color, fill}]
  setPeople(people) {
    this.set('hs-people', fc(people.map((p) => pt(p, { t: p.name, c: p.color, stale: !!p.stale }))));
    this.people = people; this.updateAreas();
  }
  setAreas(areas) { this.areas = areas; this.updateAreas(); }
  updateAreas() {
    const f = [];
    for (const p of this.people || []) if (p.acc > 15) f.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring(p.la, p.lo, p.acc)] }, properties: { c: p.color, o: 0.12 } });
    for (const a of this.areas || []) f.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring(a.la, a.lo, a.r)] }, properties: { c: a.color, o: a.fill ?? 0.08 } });
    this.set('hs-area', fc(f));
  }
  setStations(list, on = () => true) { this.set('hs-stations', fc((list || []).map((s) => pt(s, { n: s.n, on: on(s), kind: 'station' })))); }
  setPois(list, color = '#7a3ff2') { this.set('hs-pois', fc((list || []).map((p) => pt(p, { n: p.n, c: color, kind: 'poi' })))); }
  setPins(pins) { this.set('hs-pins', fc(pins.map((p) => pt(p, { t: p.t || '', c: p.color || '#111', kind: 'pin', id: p.id || '' })))); }
  setLines(lines) { this.set('hs-lines', fc(lines.map((l) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.pts.map((p) => [p.lo, p.la]) }, properties: { c: l.color || '#111', t: l.t || '' } })))); }
  setShapes(shapes) { this.shapes = shapes.filter(Boolean); this.map.triggerRepaint(); }
  setMask(on) { this.maskOn = on; this.map.triggerRepaint(); }
  flyTo(p, zoom) { this.map.easeTo({ center: [p.lo, p.la], zoom: zoom ?? Math.max(this.map.getZoom(), 14), duration: 500 }); }
  fit(points, pad = 60) {
    if (!points.length) return; const b = new maplibregl.LngLatBounds();
    points.forEach((p) => b.extend([p.lo, p.la])); this.map.fitBounds(b, { padding: pad, maxZoom: 15, duration: 500 });
  }
  center() { const c = this.map.getCenter(); return { la: c.lat, lo: c.lng }; }

  // ---- mask ---------------------------------------------------------------
  mercOf(flat) { // cache mercator coordinates of static geometry
    let a = this.merc.get(flat);
    if (!a) { a = new Float64Array(flat.length); for (let i = 0; i < flat.length; i += 2) { a[i] = mx(flat[i + 1]); a[i + 1] = my(flat[i]); } this.merc.set(flat, a); }
    return a;
  }
  draw() {
    const m = this.map, cv = this.canvas, w = m.getContainer().clientWidth, h = m.getContainer().clientHeight;
    const s = Math.min(window.devicePixelRatio || 1, 2), W = Math.round(w * s), H = Math.round(h * s);
    for (const c of [cv, this.tmp, this.allowed]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, W, H);
    if (!this.maskOn || !this.shapes.length) return;
    const z = m.getZoom(), ws = 512 * 2 ** z * s, c = m.getCenter(), cx = mx(c.lng), cy = my(c.lat);
    const X = (v) => (v - cx) * ws + W / 2, Y = (v) => (v - cy) * ws + H / 2;
    const ppm = (la) => ws / (EARTH * Math.cos(la * D2R)); // pixels per metre
    const al = this.allowed.getContext('2d'), t = this.tmp.getContext('2d');
    al.globalCompositeOperation = 'source-over'; al.fillStyle = '#000'; al.fillRect(0, 0, W, H);
    const path = (g, flat) => { const a = this.mercOf(flat); g.moveTo(X(a[0]), Y(a[1])); for (let i = 2; i < a.length; i += 2) g.lineTo(X(a[i]), Y(a[i + 1])); };
    for (const sh of this.shapes) {
      t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, W, H); t.fillStyle = '#000'; t.strokeStyle = '#000';
      for (const p of sh.parts) {
        if (p.t === 'circle') { t.beginPath(); t.arc(X(mx(p.lo)), Y(my(p.la)), p.r * ppm(p.la), 0, 6.2832); t.fill(); }
        else if (p.t === 'circles') {
          t.beginPath();
          for (const q of p.pts) { const x = X(mx(q.lo)), y = Y(my(q.la)), r = p.r * ppm(q.la); if (x + r < 0 || x - r > W || y + r < 0 || y - r > H) continue; t.moveTo(x + r, y); t.arc(x, y, r, 0, 6.2832); }
          t.fill();
        } else if (p.t === 'poly') { t.beginPath(); for (const r of p.rings) { path(t, r); t.closePath(); } t.fill('evenodd'); }
        else if (p.t === 'stroke') {
          t.lineWidth = Math.max(1, 2 * p.r * ppm(c.lat)); t.lineJoin = 'round'; t.lineCap = 'round';
          t.beginPath(); for (const l of p.lines) path(t, l); t.stroke();
          if (p.fill?.length) { t.beginPath(); for (const r of p.fill) { path(t, r); t.closePath(); } t.fill('evenodd'); }
        }
      }
      if (sh.clip) { t.globalCompositeOperation = 'destination-in'; t.beginPath(); t.arc(X(mx(sh.clip.lo)), Y(my(sh.clip.la)), sh.clip.r * ppm(sh.clip.la), 0, 6.2832); t.fill(); }
      al.globalCompositeOperation = sh.keep ? 'destination-in' : 'destination-out';
      al.drawImage(this.tmp, 0, 0);
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = 'rgba(205,35,45,0.36)'; ctx.fillRect(0, 0, W, H); // red = the hider cannot be here
    ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(this.allowed, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
}

// Download the vector tiles for Berlin so the map keeps working in the U-Bahn.
// The service worker stores every tile it sees; this just requests them all once.
export async function preloadBerlin(onProgress, signal) {
  const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json(), tpl = tj.tiles[0];
  const box = { w: 13.05, e: 13.78, s: 52.33, n: 52.68 }, urls = [];
  for (let z = 6; z <= 14; z++) {
    const n = 2 ** z, x0 = Math.floor(mx(box.w) * n), x1 = Math.floor(mx(box.e) * n), y0 = Math.floor(my(box.n) * n), y1 = Math.floor(my(box.s) * n);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) urls.push(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y));
  }
  let done = 0, failed = 0;
  const work = async () => { while (urls.length && !signal?.aborted) { const u = urls.pop(); try { const r = await fetch(u); if (!r.ok) failed++; await r.arrayBuffer(); } catch { failed++; } onProgress(++done, done + urls.length, failed); } };
  await Promise.all([1, 2, 3, 4].map(work));
  return { done, failed };
}
