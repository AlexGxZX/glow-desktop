// Glow для ПК — starmap.js (2.2): карта музыки. Вся медиатека — звёздное небо: похожие песни рядом, жанры — туманности.
// Черновик раскладки — по тегам (skyInit), точное место подсказывает звук (taste_map в ядре). Звёзды рисует WebGL,
// подписи, обложки и линии — обычный холст поверх.

import { earAt, earMap, onEar } from './ear.js';
import { makeGl, program } from './glu.js';
import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { trackMenu } from './dialogs.js';
import { playTracks } from './player.js';
import { GENRES, genreFamily, hash01, skyAlong, skyInit, skyWalk } from './pure.js';
import { newPlaylist } from './sidebar.js';
import { hexToRgb } from './theme.js';
import { S, curTrack, engine, meta, saveSettings, settings } from './state.js';
import { $, TAURI, UNKNOWN_ARTIST, clamp, esc, invoke, loadCover, picSrc, plural, toast } from './util.js';
import { go } from './views.js';

// Свет звезды по семейству жанра: r, g, b.
const HUE = { chip: 150, synthwave: 305, anime: 335, metal: 8, punk: 22, jazz: 38, classical: 48, disco: 325, hiphop: 262, soul: 345, ambient: 188, electronic: 205, ost: 225, folk: 95, rock: 14, pop: 292, other: 218 };
const MOODS = { angry: [255, 74, 60], sad: [92, 132, 255], joy: [255, 208, 84], tender: [255, 140, 190], dark: [150, 96, 255], calm: [90, 220, 205] };
const MOOD_NAMES = { angry: 'Злые', sad: 'Грустные', joy: 'Радостные', tender: 'Нежные', dark: 'Мрачные', calm: 'Спокойные' };

const VS = `
in vec2 a; in vec2 b; in vec3 c; in vec2 s; out vec3 col; out float big; out float tw;
uniform vec2 cam, res; uniform float zoom, mixk, time, dpr, near, born, fog;
void main(){
  vec2 p = (mix(a, b, mixk) - cam) * zoom;
  gl_Position = vec4(p / (res * .5) * vec2(1., -1.), 0., 1.);
  tw = .82 + .18 * sin(time * (.6 + s.y * 1.7) + s.y * 40.);
  float in1 = clamp(born * 1.6 - s.y * .6, 0., 1.);
  // Туманность — те же звёзды, только каждая огромная и едва заметная.
  if (fog > 0.) { gl_PointSize = clamp(zoom * dpr * 5.5, 40., 900.); col = c * .15 * born; return; }
  float r = s.x * (1. + near * 1.5);
  big = clamp((r - 3.) / 6., 0., 1.);
  gl_PointSize = max(3., r * 7. * dpr * (.6 + .4 * in1));
  col = c * in1 * (.75 + .5 * big);
}`;
const FS = `
in vec3 col; in float big, tw; out vec4 o; uniform float fog;
void main(){
  vec2 q = gl_PointCoord * 2. - 1.; float d = length(q);
  if (d > 1.) discard;
  if (fog > 0.) { o = vec4(col * pow(1. - d, 2.2), 0.); return; }
  float core = smoothstep(.2, .06, d), halo = pow(1. - d, 3.2) * .62;
  vec2 w = abs(q); float ray = max(0., 1. - w.x * 26.) * pow(max(0., 1. - w.y), 3.) + max(0., 1. - w.y * 26.) * pow(max(0., 1. - w.x), 3.);
  vec3 c = col * halo * tw + mix(col, vec3(1.), .72) * core * tw + col * ray * big * .5 * tw;
  o = vec4(c, 0.);
}`;
const BVS = 'in vec2 a; out vec2 v; void main(){ v = a; gl_Position = vec4(a, 0., 1.); }';
const BFS = `
in vec2 v; out vec4 o; uniform vec2 cam, res; uniform float zoom, time, dpr; uniform vec3 acc;
float h(vec2 p){ p = fract(p * vec2(.1031, .11369)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
float f(vec2 p){ return n(p) * .55 + n(p * 2.1 + 7.) * .28 + n(p * 4.3 + 3.) * .17; }
void main(){
  vec2 px = v * res * .5 / dpr * vec2(1., -1.);
  vec3 c = vec3(.012, .013, .03);
  vec2 p = px * .0021 + cam * .012;
  float a = f(p + f(p * 1.3 + 4.) * .9), b = f(p * .8 + 21.);
  c += acc * pow(a, 3.2) * .55 + vec3(.16, .2, .5) * pow(b, 3.6) * .5;
  for (int i = 0; i < 2; i++) {
    float k = float(i), sc = 46. + 34. * k; vec2 g = (px + cam * (2. + k * 4.)) / sc, id = floor(g), q = fract(g) - .5;
    float r = h(id + k * 57.); vec2 of = vec2(h(id + 3.), h(id + 9.)) - .5;
    c += vec3(.75, .82, 1.) * smoothstep(.035 / (1. + k * .3), 0., length(q - of * .8)) * step(.62, r) * (.2 + .5 * r * (.7 + .3 * sin(time + r * 60.)));
  }
  o = vec4(c, 1.);
}`;

const M = {
  cv: null, over: null, gl: null, P: null, B: null, buf: null, raf: 0, last: 0,
  tracks: [], key: '', a: null, b: null, pts: [], mix: 1, born: 0, R: 1, grid: null, fams: [], arts: [], idx: new Map(),
  x: 0, y: 0, z: 20, tz: 20, vx: 0, vy: 0, goal: null, anchor: null, down: null, hover: -1, pick: -1, links: [], path: null, drawing: false, line: null, way: null, w: 1, h: 1, pad: 0, still: 0, beat: 0,
  sound: 0, asked: 0,
};

const accRgb = () => hexToRgb((S.theme && S.theme.accent) || '#7c5cff');
const css = (h, s, l) => { const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };
const hueOf = (t) => (HUE[genreFamily(t.genre) || 'other'] ?? 218);
function moodOf(t) {
  let best = '', v = 0.56;
  for (const k in MOODS) { const x = earAt(t.path, k); if (x !== null && x * (k === 'calm' ? 0.94 : 1) > v) { v = x; best = k; } }
  return best;
}
const colorOf = (t) => {
  if (settings.skyColor === 'mood') { const m = moodOf(t); return m ? MOODS[m].map((x) => x / 255) : [0.42, 0.45, 0.55]; }
  const p = t.path || t.title;
  return css((hueOf(t) + (hash01(p) - 0.5) * 26 + 360) % 360, 0.85, 0.62);
};

// ---------- Раскладка ----------

function norm(pts) {
  let x = 0, y = 0, r = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  x /= pts.length || 1; y /= pts.length || 1;
  for (const p of pts) r += (p[0] - x) ** 2 + (p[1] - y) ** 2;
  // Плотность неба всегда одна: корень из числа песен.
  const k = Math.sqrt(pts.length) * 0.72 / (Math.sqrt(r / (pts.length || 1)) || 1);
  return pts.map((p) => [(p[0] - x) * k, (p[1] - y) * k]);
}

function build() {
  const list = S.tracks.filter((t) => !t.ym && !t.missing), key = `${list.length}|${list.length ? list[0].path + list[list.length - 1].path : ''}`;
  if (key === M.key) return;
  M.key = key; M.tracks = list; M.idx = new Map(list.map((t, i) => [t.path, i]));
  M.pts = norm(skyInit(list)); M.a = M.b = null; M.mix = 1; M.sound = 0; M.hover = M.pick = -1; M.path = null; M.links = [];
  measure();
}
function measure() {
  const pts = M.pts, mid = (l) => [l.reduce((s, i) => s + pts[i][0], 0) / l.length, l.reduce((s, i) => s + pts[i][1], 0) / l.length];
  M.R = Math.max(2, ...pts.map((p) => Math.hypot(p[0], p[1])));
  const G = new Map(), F = new Map(), A = new Map();
  pts.forEach((p, i) => {
    const k = `${Math.floor(p[0])},${Math.floor(p[1])}`, t = M.tracks[i], f = genreFamily(t.genre), a = t.artist || '';
    (G.get(k) || G.set(k, []).get(k)).push(i);
    if (f) (F.get(f) || F.set(f, []).get(f)).push(i);
    if (a) (A.get(a) || A.set(a, []).get(a)).push(i);
  });
  M.grid = G;
  M.fams = [...F].filter((x) => x[1].length >= Math.max(3, pts.length * 0.01)).map(([f, l]) => ({ name: (GENRES.find((g) => g[0] === f) || [])[1] || f, at: dense(l, mid(l)), n: l.length, hue: HUE[f] ?? 218 })).sort((a, b) => b.n - a.n);
  M.arts = [...A].filter((x) => x[1].length > 2).map(([name, l]) => ({ name, at: dense(l, mid(l)), n: l.length })).sort((a, b) => b.n - a.n);
}
/** Подпись — у самой гущи, а не в пустоте между двумя скоплениями. */
function dense(l, m) {
  let best = l[0], d = Infinity;
  const s = l.length > 60 ? l.filter((_, i) => i % Math.ceil(l.length / 60) === 0) : l;
  for (const i of s) { let k = 0; for (const j of s) k += Math.min(16, (M.pts[i][0] - M.pts[j][0]) ** 2 + (M.pts[i][1] - M.pts[j][1]) ** 2); if (k < d) { d = k; best = i; } }
  return d / s.length > 10 ? M.pts[best] : [(m[0] + M.pts[best][0]) / 2, (m[1] + M.pts[best][1]) / 2];
}

/** Уточнить места по звуку: считает ядро, звёзды плавно переезжают. */
async function listen() {
  if (!TAURI || M.asked || !M.tracks.length) return;
  const known = earMap().size, key = M.key, n = M.tracks.length;
  if (M.sound && known - M.sound < n * 0.1) return;
  M.asked = 1;
  status('Слушаю, что на что похоже…');
  const init = skyInit(M.tracks), r = Math.max(1, ...init.map((p) => Math.hypot(p[0], p[1])));
  const out = await invoke('taste_map', { paths: M.tracks.map((t) => t.path), init: init.map((p) => [p[0] / r, p[1] / r]) }).catch(() => null);
  M.asked = 0; M.sound = Math.max(1, known);
  if (key !== M.key) return;
  status('');
  if (!Array.isArray(out) || out.length !== n) return;
  const from = M.pts;
  M.pts = norm(out);
  measure();
  if (M.gl) { M.mix = settings.animations === false ? 1 : 0; M.still = 0; upload(from); }
  link();
}

// ---------- Видеокарта ----------

function upload(from) {
  const n = M.tracks.length, d = new Float32Array(n * 9), src = from || M.pts;
  M.tracks.forEach((t, i) => {
    const c = colorOf(t), plays = meta.plays[t.path] || 0, k = i * 9;
    d[k] = src[i][0]; d[k + 1] = src[i][1]; d[k + 2] = M.pts[i][0]; d[k + 3] = M.pts[i][1];
    d[k + 4] = c[0]; d[k + 5] = c[1]; d[k + 6] = c[2];
    // Чаще слушаешь — ярче звезда.
    d[k + 7] = 2.1 + hash01(t.path || t.title, 3) * 0.9 + Math.min(3.4, Math.log2(1 + plays) * 0.72) + ((meta.ratings[t.path] || 0) >= 4 ? 0.8 : 0); d[k + 8] = hash01(t.path || t.title, 17);
  });
  const gl = M.gl;
  gl.bindBuffer(gl.ARRAY_BUFFER, M.buf);
  gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
  // Для туманностей хватает каждой k-й звезды.
  M.skip = Math.max(1, Math.ceil(n / 320));
  for (const [vao, step] of [[M.vao, 1], [M.fvao, M.skip]]) { gl.bindVertexArray(vao); [['a', 2, 0], ['b', 2, 8], ['c', 3, 16], ['s', 2, 28]].forEach(([name, size, off]) => { const l = gl.getAttribLocation(M.P.p, name); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 36 * step, off); }); }
}
function setup() {
  M.gl = makeGl(M.cv, { alpha: false });
  if (!M.gl) return false;
  const gl = M.gl;
  try { M.P = program(gl, VS, FS); M.B = program(gl, BVS, BFS); } catch (e) { console.warn('sky', e); return false; }
  M.vao = gl.createVertexArray(); M.fvao = gl.createVertexArray(); M.buf = gl.createBuffer(); M.bvao = gl.createVertexArray();
  gl.bindVertexArray(M.bvao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const l = gl.getAttribLocation(M.B.p, 'a'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  upload();
  return true;
}

// ---------- Кадр ----------

// Стеклянная панель плеера закрывает низ неба: середина карты — выше неё.
const cy = () => (M.h - M.pad) / 2 + 14;
const fitZoom = () => Math.min(M.w, M.h - M.pad - 40) * 0.49 / M.R;
const maxZoom = () => Math.max(150, fitZoom() * 6);
const sx = (p) => (p[0] - M.x) * M.z + M.w / 2;
const sy = (p) => (p[1] - M.y) * M.z + cy();
const at = (i) => { const p = M.pts[i]; return [sx(p), sy(p)]; };
const fade = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

function frame(now) {
  M.raf = 0;
  if (!M.cv || !M.cv.isConnected) { stop(); return; }
  M.raf = requestAnimationFrame(frame);
  if (document.hidden || S.nowOpen || S.mini) return;
  const dt = Math.min(0.05, (now - (M.last || now)) / 1000), anim = settings.animations !== false;
  const lv = engine.levels();
  // Никто не двигает — хватает тридцати кадров: звёзды только мерцают.
  const quiet = now - M.still > 1200 && !M.down && !M.goal && M.mix >= 1 && Math.abs(M.tz / M.z - 1) < 0.002 && M.born >= 1;
  if (quiet && now - M.last < (anim ? 32 : 400)) return;
  M.last = now;
  size();
  M.beat = Math.max(0, M.beat - dt * 2.6, anim ? Math.min(1, lv.beat || 0) : 0);
  M.born = anim ? Math.min(1, M.born + dt / 1.4) : 1;
  if (M.mix < 1) M.mix = Math.min(1, M.mix + dt / 2.6);
  // Камера: приближение держит точку под курсором, отпущенное небо докатывается.
  const z0 = M.z;
  M.z += (M.tz - M.z) * (anim ? 1 - Math.exp(-dt * 11) : 1);
  if (M.goal) {
    const k = anim ? 1 - Math.exp(-dt * 5) : 1;
    M.x += (M.goal[0] - M.x) * k; M.y += (M.goal[1] - M.y) * k;
    if (Math.hypot(M.goal[0] - M.x, M.goal[1] - M.y) * M.z < 0.5) M.goal = null;
  } else if (M.anchor) { const k = 1 / z0 - 1 / M.z; M.x += (M.anchor[0] - M.w / 2) * k; M.y += (M.anchor[1] - cy()) * k; }
  if (!M.down && !M.goal) { M.x += M.vx * dt; M.y += M.vy * dt; const f = Math.exp(-dt * 4); M.vx *= f; M.vy *= f; }
  M.x = clamp(M.x, -M.R * 1.15, M.R * 1.15); M.y = clamp(M.y, -M.R * 1.15, M.R * 1.15);

  const gl = M.gl;
  if (gl) {
    const acc = accRgb(), ease = 1 - (1 - M.mix) ** 3;
    gl.viewport(0, 0, M.cv.width, M.cv.height);
    gl.disable(gl.BLEND);
    gl.useProgram(M.B.p); gl.bindVertexArray(M.bvao);
    gl.uniform2f(M.B.u('cam'), M.x, M.y); gl.uniform2f(M.B.u('res'), M.cv.width, M.cv.height); gl.uniform1f(M.B.u('dpr'), M.dpr); gl.uniform1f(M.B.u('time'), now / 1000); gl.uniform3f(M.B.u('acc'), acc[0] / 255, acc[1] / 255, acc[2] / 255);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(M.P.p);
    gl.uniform2f(M.P.u('cam'), M.x, M.y + (M.h / 2 - cy()) / M.z); gl.uniform2f(M.P.u('res'), M.w, M.h); gl.uniform1f(M.P.u('zoom'), M.z); gl.uniform1f(M.P.u('mixk'), ease); gl.uniform1f(M.P.u('time'), anim ? now / 1000 : 0);
    gl.uniform1f(M.P.u('dpr'), M.dpr); gl.uniform1f(M.P.u('near'), fade(14, 110, M.z)); gl.uniform1f(M.P.u('born'), M.born);
    const mist = settings.quality === 'low' ? 0 : 1 - fade(40, 90, M.z);
    if (mist > 0) { gl.bindVertexArray(M.fvao); gl.uniform1f(M.P.u('fog'), 1); gl.uniform1f(M.P.u('born'), M.born * mist * Math.min(1, 160 / Math.ceil(M.tracks.length / M.skip))); gl.drawArrays(gl.POINTS, 0, Math.floor(M.tracks.length / M.skip)); gl.uniform1f(M.P.u('born'), M.born); }
    gl.bindVertexArray(M.vao); gl.uniform1f(M.P.u('fog'), 0);
    gl.drawArrays(gl.POINTS, 0, M.tracks.length);
  }
  overlay(now);
}

function size() {
  const w = M.cv.clientWidth || 1, h = M.cv.clientHeight || 1, d = Math.min(settings.quality === 'high' ? 2 : settings.quality === 'low' ? 1 : 1.5, devicePixelRatio || 1);
  const cw = Math.round(w * d), ch = Math.round(h * d);
  if (M.w !== w || M.h !== h) { const first = M.w === 1; M.w = w; M.h = h; M.pad = clamp(M.cv.getBoundingClientRect().bottom - $('#playerbar').getBoundingClientRect().top, 0, h / 2); if (first) home(true); }
  M.dpr = d;
  if (M.cv.width !== cw || M.cv.height !== ch) { M.cv.width = cw; M.cv.height = ch; M.over.width = Math.round(w * (devicePixelRatio || 1)); M.over.height = Math.round(h * (devicePixelRatio || 1)); }
}
function home(now) { M.goal = [0, 0]; M.tz = fitZoom(); M.anchor = null; if (now) { M.x = M.y = 0; M.z = M.tz * (settings.animations === false ? 1 : 0.72); M.goal = null; } M.still = performance.now(); }

function overlay(now) {
  const g = M.over.getContext('2d'), d = devicePixelRatio || 1, font = getComputedStyle(document.body).getPropertyValue('--font') || 'sans-serif';
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, M.w, M.h);
  if (!M.gl) M.tracks.forEach((t, i) => { const [x, y] = at(i); if (x < -5 || y < -5 || x > M.w + 5 || y > M.h + 5) return; const c = colorOf(t).map((v) => Math.round(v * 255)); g.fillStyle = `rgb(${c})`; g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fill(); });
  const still = M.mix >= 1, k = M.z / fitZoom(), taken = [];
  const free = (x, y, w, h) => { if (x < 4 || y < 4 || x + w > M.w - 4 || y + h > M.h - 4) return false; for (const r of taken) if (x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1]) return false; taken.push([x, y, w, h]); return true; };
  const line = (l, color, width, alpha) => { if (l.length < 2) return; g.beginPath(); l.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.strokeStyle = color; g.globalAlpha = alpha; g.lineWidth = width; g.lineJoin = g.lineCap = 'round'; g.stroke(); g.globalAlpha = 1; };
  if (still) {
    // Созвездие выбранной песни: её ближайшие соседи.
    const c = M.pick >= 0 ? M.pick : M.hover;
    if (c >= 0) for (const j of M.pick >= 0 ? M.links : nearest(c, 5)) line([at(c), at(j)], '#dfe6ff', 1, 0.42);
    if (M.path) {
      const l = M.way.map((p) => [sx(p), sy(p)]);
      line(l, `rgb(${accRgb()})`, 12, 0.3); line(l, '#fff', 1.6, 0.8);
      g.fillStyle = '#fff'; for (const i of M.path) { const [x, y] = at(i); g.beginPath(); g.arc(x, y, clamp(M.z * 0.12, 1.5, 3.5), 0, 7); g.fill(); }
    }
  }
  if (M.line) { const l = M.line.map((p) => [sx(p), sy(p)]); line(l, `rgb(${accRgb()})`, 10, 0.3); line(l, '#fff', 2, 0.9); }
  const cur = curTrack(), ci = cur ? M.idx.get(cur.path) : undefined;
  if (ci !== undefined && still) {
    const [x, y] = at(ci);
    for (let i = 0; i < 2; i++) { const q = settings.animations === false ? 0.35 + i * 0.3 : (now / 2200 + i * 0.5) % 1; g.beginPath(); g.arc(x, y, 9 + q * 26 + M.beat * 5, 0, 7); g.strokeStyle = '#fff'; g.globalAlpha = (1 - q) * 0.75; g.lineWidth = 1.6; g.stroke(); }
    g.globalAlpha = 1;
  }
  // Близко — вместо звёзд обложки с названиями.
  const close = fade(52, 82, M.z);
  if (close > 0 && still) {
    const r = clamp(M.z * 0.2, 12, 34), seen = visible(70);
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (const i of seen) {
      const t = M.tracks[i], [x, y] = at(i), im = pic(t);
      g.globalAlpha = close;
      if (im) { g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip(); g.drawImage(im, x - r, y - r, r * 2, r * 2); g.restore(); g.beginPath(); g.arc(x, y, r, 0, 7); g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1; g.stroke(); }
    }
    g.font = `600 12px ${font}`; g.shadowColor = '#000'; g.shadowBlur = 5;
    for (const i of [...seen].sort((a, b) => (b === M.pick) - (a === M.pick) || (b === M.hover) - (a === M.hover))) {
      const [x, y] = at(i), s = cut(g, M.tracks[i].title, 130), w = g.measureText(s).width;
      if (!free(x - w / 2 - 4, y + r + 3, w + 8, 17)) continue;
      g.globalAlpha = close; g.fillStyle = '#eef1ff'; g.fillText(s, x, y + r + 5);
    }
    g.shadowBlur = 0; g.globalAlpha = 1;
  }
  // Далеко — названия туманностей, ближе — исполнители.
  const artA = fade(1.7, 2.6, k) * (1 - fade(58, 84, M.z)), famA = 1 - fade(3.2, 5, k);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 8;
  if (famA > 0) for (const f of M.fams) {
    const s = tl(f.name).toUpperCase(), fs = clamp(11 + Math.log2(f.n) * 1.1, 12, 21), x = sx(f.at), y = sy(f.at);
    g.font = `700 ${fs}px ${font}`; g.letterSpacing = '3px';
    const w = g.measureText(s).width;
    if (!free(x - w / 2, y - fs, w, fs * 2)) continue;
    g.globalAlpha = famA * 0.92 * M.born; g.fillStyle = settings.skyColor === 'mood' ? '#e8ebfa' : `hsl(${f.hue} 90% 88%)`; g.fillText(s, x, y);
  }
  g.letterSpacing = '0px';
  if (artA > 0) for (const a of M.arts.slice(0, 900)) {
    const x = sx(a.at), y = sy(a.at);
    if (x < 0 || y < 0 || x > M.w || y > M.h) continue;
    g.font = `600 13px ${font}`;
    const s = cut(g, a.name, 180), w = g.measureText(s).width;
    if (!free(x - w / 2 - 6, y - 26, w + 12, 20)) continue;
    g.globalAlpha = artA * 0.9; g.fillStyle = '#d8ddf4'; g.fillText(s, x, y - 16);
  }
  g.globalAlpha = 1; g.shadowBlur = 0;
}
const cut = (g, s, max) => { s = String(s || ''); if (g.measureText(s).width <= max) return s; while (s.length > 2 && g.measureText(`${s}…`).width > max) s = s.slice(0, -1); return `${s}…`; };

const pics = new Map();
function pic(t) {
  if (!t.cover) return null;
  let p = pics.get(t.cover);
  if (!p) {
    pics.set(t.cover, p = { im: null });
    loadCover(picSrc(t.cover, 128)).then((im) => { p.im = im; });
    if (pics.size > 400) pics.delete(pics.keys().next().value);
  }
  return p.im;
}
/** Звёзды на экране, ближайшие к середине первыми. */
function visible(max) {
  const x0 = M.x - M.w / 2 / M.z - 0.5, x1 = M.x + M.w / 2 / M.z + 0.5, y0 = M.y - cy() / M.z - 0.5, y1 = M.y + (M.h - cy()) / M.z + 0.5, out = [];
  for (let i = Math.floor(x0); i <= x1; i++) for (let j = Math.floor(y0); j <= y1; j++) for (const k of M.grid.get(`${i},${j}`) || []) out.push(k);
  if (out.length <= max) return out;
  return out.sort((a, b) => Math.hypot(M.pts[a][0] - M.x, M.pts[a][1] - M.y) - Math.hypot(M.pts[b][0] - M.x, M.pts[b][1] - M.y)).slice(0, max);
}
function nearest(i, n) {
  const p = M.pts[i], l = [], c = [Math.floor(p[0]), Math.floor(p[1])];
  for (let r = 0; r < 7 && l.length < n * 3; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (Math.max(Math.abs(a), Math.abs(b)) === r) for (const j of M.grid.get(`${c[0] + a},${c[1] + b}`) || []) if (j !== i) l.push(j);
  return l.sort((a, b) => Math.hypot(M.pts[a][0] - p[0], M.pts[a][1] - p[1]) - Math.hypot(M.pts[b][0] - p[0], M.pts[b][1] - p[1])).slice(0, n);
}
function hit(mx, my) {
  const px = M.x + (mx - M.w / 2) / M.z, py = M.y + (my - cy()) / M.z, r = Math.max(13, M.z > 60 ? M.z * 0.24 : 0) / M.z;
  let best = -1, d = r;
  for (let i = Math.floor(px - r); i <= px + r; i++) for (let j = Math.floor(py - r); j <= py + r; j++) for (const k of M.grid.get(`${i},${j}`) || []) { const q = Math.hypot(M.pts[k][0] - px, M.pts[k][1] - py); if (q < d) { d = q; best = k; } }
  return best;
}

// ---------- Подписи и команды ----------

function status(s) { const el = $('#sky-status'); if (el) el.textContent = tl(s); }
function link() { M.links = M.pick >= 0 ? nearest(M.pick, 8) : []; }
function info() {
  const el = $('#sky-info');
  if (!el) return;
  const t = M.pick >= 0 ? M.tracks[M.pick] : null;
  el.classList.toggle('show', !!(t || M.path));
  if (M.path) {
    $('.sky-txt', el).innerHTML = `<div class="body-strong">${esc(tl(`Путь: ${plural(M.path.length, 'песня', 'песни', 'песен')}`))}</div><div class="caption">${esc(M.tracks[M.path[0]].title)} → ${esc(M.tracks[M.path[M.path.length - 1]].title)}</div>`;
    $('.sky-art', el).innerHTML = I.playlist;
  } else if (t) {
    $('.sky-txt', el).innerHTML = `<div class="body-strong">${esc(t.title)}</div><div class="caption">${esc(t.artist || UNKNOWN_ARTIST)}</div>`;
    $('.sky-art', el).innerHTML = t.cover ? `<img src="${esc(picSrc(t.cover, 128))}" alt="">` : I.tracks;
  }
  el.classList.toggle('path', !!M.path);
}
function choose(i, fly = true) {
  M.pick = i; M.path = null;
  link(); info();
  if (i >= 0 && fly) { M.goal = [...M.pts[i]]; M.anchor = null; M.vx = M.vy = 0; if (M.tz < fitZoom() * 2.4) M.tz = Math.min(maxZoom(), Math.max(fitZoom() * 2.8, 40)); }
  M.still = performance.now();
}
const walk = (i) => skyWalk(M.pts, i, 60).map((k) => M.tracks[k]);
function play(i) { choose(i); playTracks(walk(i), 0); }

function press(cmd) {
  if (cmd === 'home') { choose(-1); home(); }
  else if (cmd === 'cur') {
    const t = curTrack(), i = t ? M.idx.get(t.path) : undefined;
    if (i === undefined) toast(t ? 'Этой песни нет на карте' : 'Сейчас ничего не играет'); else choose(i);
  } else if (cmd === 'draw') { M.drawing = !M.drawing; if (M.drawing) { M.path = null; choose(-1); toast('Проведи линию по небу: песни на ней станут плейлистом'); } mode(); }
  else if (cmd === 'plus' || cmd === 'minus') { M.anchor = null; M.tz = clamp(M.tz * (cmd === 'plus' ? 1.6 : 1 / 1.6), fitZoom() * 0.6, maxZoom()); M.still = performance.now(); }
  else if (cmd === 'play') { if (M.path) playTracks(M.path.map((i) => M.tracks[i]), 0); else if (M.pick >= 0) playTracks(walk(M.pick), 0); }
  else if (cmd === 'save') { if (M.path) newPlaylist(M.path.map((i) => M.tracks[i].path)); }
  else if (cmd === 'sim') { if (M.pick >= 0) go('similar', M.tracks[M.pick].path); }
  else if (cmd === 'close') { M.path = null; choose(-1, false); }
}
function mode() { const b = $('[data-sky="draw"]'); if (b) { b.classList.toggle('on', M.drawing); M.over.classList.toggle('drawing', M.drawing); } }

function bind() {
  const cv = M.over, pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, world = ([x, y]) => [M.x + (x - M.w / 2) / M.z, M.y + (y - cy()) / M.z];
  const tip = $('#sky-tip');
  cv.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    cv.setPointerCapture(e.pointerId);
    const p = pos(e);
    M.goal = null; M.vx = M.vy = 0; M.still = performance.now();
    if (M.drawing) { M.line = [world(p)]; M.down = { draw: true }; } else M.down = { p, x: M.x, y: M.y, far: 0, last: p, at: performance.now() };
    tip.classList.remove('show');
  });
  cv.addEventListener('pointermove', (e) => {
    const p = pos(e), D = M.down;
    M.still = performance.now();
    if (D && D.draw) { const w = world(p), q = M.line[M.line.length - 1]; if (Math.hypot(w[0] - q[0], w[1] - q[1]) * M.z > 5) M.line.push(w); return; }
    if (D) {
      D.far = Math.max(D.far, Math.hypot(p[0] - D.p[0], p[1] - D.p[1]));
      M.x = D.x - (p[0] - D.p[0]) / M.z; M.y = D.y - (p[1] - D.p[1]) / M.z;
      const n = performance.now(), dt = Math.max(8, n - D.at) / 1000;
      M.vx = M.vx * 0.6 - (p[0] - D.last[0]) / M.z / dt * 0.4; M.vy = M.vy * 0.6 - (p[1] - D.last[1]) / M.z / dt * 0.4;
      D.last = p; D.at = n;
      return;
    }
    const i = M.drawing || M.mix < 1 ? -1 : hit(...p);
    if (i !== M.hover) {
      M.hover = i;
      cv.style.cursor = i >= 0 ? 'pointer' : '';
      if (i >= 0) { const t = M.tracks[i], m = moodOf(t); tip.innerHTML = `<div class="body-strong">${esc(t.title)}</div><div class="caption">${esc(t.artist || UNKNOWN_ARTIST)}</div><div class="caption">${esc([t.genre, m && tl(MOOD_NAMES[m]).toLowerCase()].filter(Boolean).join(' · '))}</div>`; }
      tip.classList.toggle('show', i >= 0);
    }
    if (i >= 0) tip.style.transform = `translate(${Math.min(p[0] + 16, M.w - 256)}px, ${Math.min(p[1] + 16, M.h - 90)}px)`;
  });
  const up = (e) => {
    const D = M.down;
    M.down = null; M.still = performance.now();
    if (!D) return;
    if (D.draw) {
      const l = M.line; M.line = null; M.drawing = false; mode();
      const got = l && l.length > 1 ? skyAlong(M.pts, l, Math.max(0.55, 16 / M.z)) : [];
      if (got.length < 2) { toast('На этой линии почти нет песен. Проведи там, где звёзд больше'); return; }
      M.pick = -1; M.path = got.slice(0, 500); M.way = l; info();
      return;
    }
    if (performance.now() - D.at > 90) M.vx = M.vy = 0;
    if (D.far < 5 && e.type === 'pointerup') { const i = hit(...pos(e)); if (i < 0 && !M.path && M.pick < 0) return; choose(i); }
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { M.hover = -1; tip.classList.remove('show'); });
  cv.addEventListener('dblclick', (e) => { const i = hit(...pos(e)); if (i >= 0) play(i); });
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); const i = hit(...pos(e)); if (i >= 0) { choose(i, false); S.viewList = walk(i); trackMenu(e, M.tracks[i]); } });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    M.goal = null; M.anchor = pos(e); M.still = performance.now();
    M.tz = clamp(M.tz * Math.exp(-clamp(e.deltaY, -240, 240) * 0.0017), fitZoom() * 0.6, maxZoom());
  }, { passive: false });
}

function stop() {
  cancelAnimationFrame(M.raf); M.raf = 0;
  if (M.gl) { const x = M.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  M.gl = M.cv = M.over = null; M.w = M.h = 1; M.down = M.line = null; M.drawing = false; M.hover = -1;
}

export function renderSky(c) {
  if (M.cv) stop();
  build();
  const ear = earMap().size > 0;
  if (!heard) { heard = true; onEar(() => { const el = $('#sky-by'); if (el && earMap().size) { el.style.display = ''; if (settings.skyColor === 'mood' && M.gl && M.mix >= 1) upload(); } }); }
  c.innerHTML = `<div class="sky" data-noi18n><canvas id="sky-cv"></canvas><canvas id="sky-over" tabindex="-1"></canvas>
    <div class="sky-top"><h1 class="display">${esc(tl('Карта музыки'))}</h1><span class="caption">${esc(tl(plural(M.tracks.length, 'песня', 'песни', 'песен')))}</span><span class="caption" id="sky-status"></span><span class="spacer"></span>
      <div class="chips" id="sky-by"${ear ? '' : ' style="display:none"'}><button class="chip${settings.skyColor === 'mood' ? '' : ' on'}" data-skyc="genre">${esc(tl('Жанры'))}</button><button class="chip${settings.skyColor === 'mood' ? ' on' : ''}" data-skyc="mood">${esc(tl('Настроение'))}</button></div>
      <button class="btn" data-sky="draw">${I.edit}${esc(tl('Проложить путь'))}</button><button class="btn" data-sky="cur">${I.target || I.search}${esc(tl('Где я'))}</button></div>
    ${ear && settings.skyColor === 'mood' ? `<div class="sky-key caption">${Object.entries(MOOD_NAMES).map(([k, n]) => `<span><i style="background:rgb(${MOODS[k]})"></i>${esc(tl(n))}</span>`).join('')}</div>` : ''}
    <div class="sky-zoom"><button class="icon-btn" data-sky="plus" title="${esc(tl('Ближе'))}">${I.plus}</button><button class="icon-btn" data-sky="minus" title="${esc(tl('Дальше'))}">${I.minus || '−'}</button><button class="icon-btn" data-sky="home" title="${esc(tl('Всё небо'))}">${I.fit || I.expand}</button></div>
    <div class="wall-tip" id="sky-tip"></div>
    <div class="sky-info" id="sky-info"><span class="sky-art"></span><div class="sky-txt"></div><button class="btn primary" data-sky="play">${I.play}${esc(tl('Слушать отсюда'))}</button><button class="btn sky-one" data-sky="sim">${I.smart}${esc(tl('Похожие'))}</button><button class="btn sky-path" data-sky="save">${I.playlist}${esc(tl('В плейлист'))}</button><button class="icon-btn" data-sky="close" title="${esc(tl('Закрыть'))}">${I.close}</button></div></div>`;
  M.cv = $('#sky-cv'); M.over = $('#sky-over');
  M.born = settings.animations === false ? 1 : 0; M.last = 0; M.still = performance.now(); M.goal = null; M.vx = M.vy = 0;
  if (!setup()) M.gl = null;
  M.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (e.target === M.cv && S.view.name === 'sky') setTimeout(() => { if (S.view.name === 'sky') renderSky(c); }, 500); });
  bind();
  $('.sky', c).addEventListener('click', (e) => {
    const b = e.target.closest('[data-sky]'), k = e.target.closest('[data-skyc]');
    if (b) press(b.dataset.sky);
    else if (k) { settings.skyColor = k.dataset.skyc; saveSettings(); const keep = [M.x, M.y, M.z, M.tz]; renderSky(c); size(); [M.x, M.y, M.z, M.tz] = keep; M.goal = null; M.born = 0.99; }
  });
  info(); link();
  M.raf = requestAnimationFrame(frame);
  setTimeout(listen, 600);
}
let heard = false;
/** Для проверок. */
export const skyState = () => M;
