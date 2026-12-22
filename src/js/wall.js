// Glow для ПК — wall.js (1.36): стена обложек. «Полотно» — бесконечная стена, которую тянешь мышью,
// «Полка» — пластинки на глянцевой 3D-полке. Рисует WebGL, обложки уменьшаются и хранятся в видеопамяти.

import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { hexToRgb, rgbToHsl } from './theme.js';
import { setOrigin } from './morph.js';
import { loadImg, makeGl, program, square, texture } from './glu.js';
import { openNow, playTracks } from './player.js';
import { LS, S, curTrack, engine, saveSettings, settings } from './state.js';
import { $, clamp, coll, esc, toast, tracksWord, picSrc } from './util.js';
import { go } from './views.js';
import { wallIndex } from './pure.js';

const MODES = { canvas: 'Полотно', shelf: 'Полка' };
const SORT = { name: 'По названию', artist: 'По исполнителю', year: 'По году', added: 'Недавно добавленные', color: 'По цвету' };
const PITCH = 1.07;

const VS = `
in vec2 p; out vec2 v; out float fog;
uniform vec3 pos; uniform float size, rot, flip, bend, asp, foc, look;
void main(){
  vec2 c = p*size;
  float cr = cos(rot), sr = sin(rot);
  vec3 w = vec3(c.x*cr, c.y, -c.x*sr) + pos;
  if (flip > .5) w.y = -w.y - 1.03;
  // the canvas is slightly domed
  w.z -= bend*dot(w.xy, w.xy);
  float ca = cos(look), sa = sin(look);
  w = vec3(w.x, w.y*ca - w.z*sa, w.y*sa + w.z*ca);
  float z = foc - w.z;
  v = vec2(p.x+.5, .5-p.y);
  fog = length(pos.xy);
  gl_Position = vec4(w.x*foc/asp, w.y*foc, (z-foc)*.02*z, z);
}`;
const FS = `
in vec2 v; in float fog; out vec4 o;
uniform sampler2D img; uniform float a, flip, glow, dim, rad, soft, fade; uniform vec3 acc;
float rr(vec2 p, float r){ vec2 q = abs(p) - .5 + r; return length(max(q,0.)) + min(max(q.x,q.y),0.) - r; }
void main(){
  if (soft > .5) { // glow under the tile
    float d = max(0., rr((v-.5)*1.9, .12));
    float k = exp(-d*7.)*glow;
    o = vec4(acc*k, k*.55)*a; return;
  }
  float d = rr(v-.5, rad), w = max(fwidth(d), .0005);
  float m = 1. - smoothstep(-w, w, d);
  vec3 c = texture(img, v, flip > .5 ? 1.6 : -.4).rgb;
  // sleeve edge: light on top, shade below
  float edge = 1. - smoothstep(0., .02, -d);
  c += edge*(.16*(1.-v.y) - .10*v.y) + acc*edge*glow*.9;
  c *= dim;
  if (flip > .5) m *= pow(clamp(v.y,0.,1.), 2.2)*.34;
  m *= a * (1. - smoothstep(fade*.72, fade, fog));
  o = vec4(c*m, m);
}`;

const W = {
  mode: 'canvas', items: [], x: 0, y: 0, vx: 0, vy: 0, dist: 1, zoom: 1, f: 0, vf: 0, tf: null,
  goal: null, hover: null, pick: null, down: null, waves: [], intro: 0, idle: 0, cols: 1, rows: 1,
};
let cv = null, gl = null, prog = null, tex = new Map(), busy = 0, queue = [], raf = 0, tick = 0, hues = null, hueRun = 0, drawn = [];

// ---------- Обложки в видеопамяти ----------

function phCanvas(a) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const h = [...(a.name + a.artist)].reduce((x, y) => (x * 31 + y.charCodeAt(0)) % 360, 7);
  const gr = g.createLinearGradient(0, 0, 256, 256);
  gr.addColorStop(0, `hsl(${h} 45% 34%)`); gr.addColorStop(1, `hsl(${(h + 50) % 360} 50% 16%)`);
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,255,255,.86)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 92px "Segoe UI", sans-serif';
  g.fillText((a.name || '♪').trim().slice(0, 2).toUpperCase(), 128, 134);
  return c;
}

async function thumb(url, size) {
  // Уменьшение идёт в фоне браузера: оригиналы бывают по 3000 точек.
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    const b = await createImageBitmap(await r.blob(), { resizeWidth: size, resizeQuality: 'medium' });
    const c = square(b, size);
    b.close();
    return c;
  } catch {
    const im = await loadImg(url);
    return im ? square(im, size) : null;
  }
}

function getTex(a, size) {
  const k = `${a.key}|${size}`;
  let t = tex.get(k);
  if (t) { t.used = tick; return t; }
  t = { used: tick, t: null, born: 0, a, size };
  tex.set(k, t);
  queue.push(t);
  pump();
  return t;
}

function pump() {
  while (busy < 6 && queue.length) {
    // Сначала то, что на экране сейчас: при быстрой прокрутке старые заявки не нужны.
    queue.sort((x, y) => x.used - y.used);
    const e = queue.pop();
    if (e.used < tick - 30) { tex.delete(`${e.a.key}|${e.size}`); continue; }
    busy++;
    (e.a.cover ? thumb(picSrc(e.a.cover, 512), e.size) : Promise.resolve(null)).then((c) => {
      if (!gl) return;
      e.t = texture(gl, c || phCanvas(e.a), { mip: true });
      e.born = performance.now();
    }).catch(() => {}).finally(() => { busy--; pump(); });
  }
  // Видеопамять не бесконечна: давно не виденные обложки выгружаем.
  if (tex.size > 340) {
    const old = [...tex.entries()].filter(([, e]) => e.t && e.used < tick - 60).sort((x, y) => x[1].used - y[1].used).slice(0, tex.size - 300);
    for (const [k, e] of old) { gl.deleteTexture(e.t); tex.delete(k); }
  }
}

// ---------- Порядок ----------

const hueOf = (a) => (a.cover && hues && hues[a.cover] !== undefined ? hues[a.cover] : 2000);

function sorted() {
  const list = S.albums.slice();
  const by = {
    name: () => 0,
    artist: (x, y) => coll.compare(x.artist, y.artist) || (x.year || '').localeCompare(y.year || ''),
    year: (x, y) => (y.year || '').localeCompare(x.year || ''),
    added: (x, y) => (y.added || 0) - (x.added || 0),
    color: (x, y) => hueOf(x) - hueOf(y),
  }[settings.wallSort] || (() => 0);
  return list.sort(by);
}

/** Цвет обложек для радуги: считается один раз в фоне и запоминается. */
async function countHues() {
  hues = hues || LS.get('wallHue', {});
  const todo = S.albums.filter((a) => a.cover && hues[a.cover] === undefined);
  if (!todo.length || hueRun) return;
  const my = ++hueRun;
  let done = 0;
  const one = async () => {
    for (let a; (a = todo.pop());) {
      const c = await thumb(picSrc(a.cover, 128), 24);
      hues[a.cover] = c ? hueKey(c.getContext('2d').getImageData(0, 0, 24, 24).data) : 1999;
      if (++done % 25 === 0) status(`${tl('Раскладываю по цвету')}: ${done}`);
      if (!cv || !cv.isConnected) return;
    }
  };
  await Promise.all([one(), one(), one(), one()]);
  if (my === hueRun) hueRun = 0;
  LS.set('wallHue', hues);
  status('');
  if (cv && cv.isConnected && settings.wallSort === 'color') { W.items = sorted(); W.intro = performance.now(); }
}

/** Место в радуге: оттенок самого яркого цвета; серые обложки — в конец, от светлых к тёмным. */
export function hueKey(px) {
  const b = new Array(24).fill(0);
  let l = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [h, s, li] = rgbToHsl([px[i], px[i + 1], px[i + 2]]);
    b[Math.min(23, Math.floor(h / 15))] += s * s * (1 - Math.abs(li - 0.5) * 1.6 > 0 ? 1 - Math.abs(li - 0.5) * 1.6 : 0);
    l += li; n++;
  }
  const top = Math.max(...b);
  return top / n < 0.025 ? 1000 + Math.round((1 - l / n) * 100) : b.indexOf(top) * 15 + Math.round((1 - l / n) * 14);
}

function status(s) { const el = $('#wall-status'); if (el) el.textContent = s; }

// ---------- Кадр ----------

const view = () => { const w = cv.clientWidth, h = cv.clientHeight; return { w, h, asp: w / h }; };
const FOC = 3.2;

/** Точка мира → точка экрана (как в шейдере). */
function project(x, y, z, bend, look, v) {
  z -= bend * (x * x + y * y);
  const ca = Math.cos(look), sa = Math.sin(look);
  const yy = y * ca - z * sa, zz = y * sa + z * ca, d = FOC - zz;
  return [(x * FOC / v.asp / d * 0.5 + 0.5) * v.w, (0.5 - yy * FOC / d * 0.5) * v.h, FOC / d * v.h * 0.5];
}

function bump(d, now) {
  let z = 0;
  for (const w of W.waves) { const q = (now - w.at) / 1000, r = d - q * 5; z += w.s * Math.exp(-r * r * 1.6) * Math.exp(-q * 1.7); }
  return z;
}

function tilesCanvas(now, v, playKey) {
  const s = W.zoom; // размер плитки на экране (высота окна = 2)
  const hw = v.asp * 1.35, hh = 1.4;
  const i0 = Math.floor(W.x - hw / s / PITCH) - 1, i1 = Math.ceil(W.x + hw / s / PITCH) + 1;
  const j0 = Math.floor(W.y - hh / s / PITCH) - 1, j1 = Math.ceil(W.y + hh / s / PITCH) + 1;
  const out = [];
  let from = null;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const a = W.items[wallIndex(i, j, W.cols, W.rows, W.items.length)];
    const t = { a, i, j, x: (i - W.x) * PITCH * s, y: -(j - W.y) * PITCH * s, z: 0, size: s, rot: 0, glow: 0, dim: 1 };
    if (a.key === playKey) { t.glow = 0.55 + Math.min(0.45, W.beat || 0); if (!from || Math.hypot(t.x, t.y) < Math.hypot(from.x, from.y)) from = t; }
    out.push(t);
  }
  for (const t of out) {
    if (from && W.waves.length) { const b = bump(Math.hypot(t.x - from.x, t.y - from.y) / s / PITCH, now); t.z += b * s * 0.5; t.dim += b * 0.35; }
    const k = (now - W.intro) / 1000 - Math.hypot(t.x, t.y) * 0.22; // появление волной от середины
    t.op = clamp(k / 0.35, 0, 1);
    if (settings.animations !== false && t.op < 1) t.z -= (1 - t.op) ** 2 * 1.2;
  }
  return out;
}

function tilesShelf(now, v, playKey) {
  const n = W.items.length, out = [], span = Math.ceil(v.asp * 6) + 5;
  const c = Math.round(W.f);
  const size = 0.98;
  for (let k = Math.max(0, c - span); k <= Math.min(n - 1, c + span); k++) {
    const o = k - W.f, s = Math.sign(o), q = Math.min(1, Math.abs(o)), e = q * q * (3 - 2 * q);
    const a = W.items[k];
    const beat = a.key === playKey ? (W.beat || 0) : 0;
    out.push({
      a, i: k, j: 0,
      x: s * (e * 0.86 + Math.max(0, Math.abs(o) - 1) * 0.27), y: 0,
      z: (1 - e) * 0.62 - Math.max(0, Math.abs(o) - 1) * 0.05 + beat * 0.08, size, rot: -s * e * 1.08,
      glow: a.key === playKey ? 0.6 + beat * 0.4 : (1 - e) * 0.16, dim: 1 - e * 0.22, op: 1, ord: Math.abs(o),
    });
  }
  return out.sort((x, y) => y.ord - x.ord);
}

function frame(now) {
  raf = 0;
  if (!cv || !cv.isConnected || !gl) { stop(); return; }
  raf = requestAnimationFrame(frame);
  if (document.hidden || S.nowOpen || S.mini) return;
  const moving = W.down || W.goal || W.tf !== null || Math.abs(W.vx) + Math.abs(W.vy) + Math.abs(W.vf) > 0.001 || now - W.intro < 2500 || now - W.idle < 1500 || W.hover;
  // Когда ничего не двигают — половина кадров: видеокарта отдыхает.
  if (!moving && now - (W.last || 0) < 32) return;
  const dt = Math.min(0.05, (now - (W.last || now)) / 1000);
  W.last = now; tick++;
  const v = view();
  if (!v.w || !W.items.length) return;
  const dpr = Math.min(settings.quality === 'high' ? 2 : settings.quality === 'low' ? 0.8 : 1.25, devicePixelRatio || 1);
  const cw = Math.round(v.w * dpr), ch = Math.round(v.h * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }

  const lv = engine.levels();
  W.beat = Math.max(0, (W.beat || 0) - dt * 2.6);
  const anim = settings.animations !== false;
  if (anim && lv.beat > 0.25) { W.beat = Math.min(1, W.beat + lv.beat); if (now - (W.lastWave || 0) > 420) { W.waves.push({ at: now, s: 0.22 + lv.beat * 0.3 }); W.lastWave = now; } }
  W.waves = W.waves.filter((w) => now - w.at < 2600);
  step(dt, now, anim);

  const t = curTrack(), playKey = t ? t._album : null;
  const shelf = W.mode === 'shelf';
  const bend = shelf ? 0 : 0.045, look = shelf ? 0.1 : 0;
  const list = shelf ? tilesShelf(now, v, playKey) : tilesCanvas(now, v, playKey);
  const h = W.hover;
  drawn = [];
  const acc = hexToRgb((S.theme && S.theme.accent) || '#7c5cff').map((x) => x / 255);

  gl.viewport(0, 0, cw, ch);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(prog.p);
  gl.uniform1f(prog.u('bend'), bend); gl.uniform1f(prog.u('look'), look);
  gl.uniform1f(prog.u('asp'), v.asp); gl.uniform1f(prog.u('foc'), FOC);
  gl.uniform3f(prog.u('acc'), ...acc);
  gl.uniform1i(prog.u('img'), 0);
  gl.uniform1f(prog.u('fade'), shelf ? v.asp * 1.5 : Math.hypot(v.asp, 1) * 1.28);
  const rad = clamp(((S.theme && S.theme.cover) || 0) / 260, 0, 0.14);
  gl.uniform1f(prog.u('rad'), rad);

  const lift = (x) => {
    const on = h && h.i === x.i && h.j === x.j, sel = W.pick && W.pick.i === x.i && W.pick.j === x.j;
    const k = `${x.i}:${x.j}`;
    const cur = W.lifts.get(k) || 0, want = sel ? 1 : on ? 0.6 : 0;
    const nx = cur + (want - cur) * Math.min(1, dt * 12);
    if (nx > 0.004) W.lifts.set(k, nx); else W.lifts.delete(k);
    return nx;
  };
  const top = [];
  const put = (x) => {
    if (!shelf && project(x.x, x.y, 0, bend, look, v)[0] < -x.size * v.h) return;
    const T = getTex(x.a, shelf && x.ord < 1.6 ? 512 : 256);
    // Пока большая обложка полки грузится, показываем маленькую.
    const use = T.t ? T : shelf ? getTex(x.a, 256) : T;
    drawn.push(x);
    if (!use.t) return;
    const age = clamp((now - use.born) / 260, 0, 1);
    const al = x.op * (T.t || !shelf ? age : 1);
    gl.uniform3f(prog.u('pos'), x.x, x.y, x.z);
    gl.uniform1f(prog.u('rot'), x.rot);
    if (x.glow > 0.2) {
      gl.uniform1f(prog.u('soft'), 1); gl.uniform1f(prog.u('flip'), 0); gl.uniform1f(prog.u('size'), x.size * 1.9);
      gl.uniform1f(prog.u('glow'), x.glow * 1.1); gl.uniform1f(prog.u('a'), al);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.uniform1f(prog.u('soft'), 0);
    gl.uniform1f(prog.u('size'), x.size); gl.uniform1f(prog.u('glow'), x.glow); gl.uniform1f(prog.u('dim'), x.dim); gl.uniform1f(prog.u('a'), al);
    gl.bindTexture(gl.TEXTURE_2D, use.t);
    if (shelf) { gl.uniform1f(prog.u('flip'), 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.uniform1f(prog.u('flip'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  for (const x of list) {
    if (!shelf) {
      const l = lift(x);
      if (l) { x.z += l * 0.28 * Math.min(1, x.size * 2); x.dim += l * 0.1; x.glow = Math.max(x.glow, l * 0.5); top.push(x); continue; }
      if (W.pick) x.dim *= 0.62;
    }
    put(x);
  }
  top.sort((x, y) => x.z - y.z).forEach(put);
  if (shelf) info(W.items[clamp(Math.round(W.f), 0, W.items.length - 1)]);
}

function step(dt, now, anim) {
  if (W.mode === 'shelf') {
    const n = W.items.length;
    if (W.tf !== null && !W.down) {
      const d = W.tf - W.f;
      W.f += d * (anim ? 1 - Math.exp(-dt * 9) : 1);
      if (Math.abs(d) < 0.003) { W.f = W.tf; W.tf = null; }
    } else if (!W.down) {
      W.f += W.vf * dt;
      W.vf *= Math.exp(-dt * 3.2);
      if (Math.abs(W.vf) < 1.2 && W.f % 1) W.tf = clamp(Math.round(W.f + W.vf * 0.2), 0, n - 1);
    }
    W.f = clamp(W.f, 0, n - 1);
    return;
  }
  W.zoom += (W.dist - W.zoom) * (1 - Math.exp(-dt * 9));
  if (W.goal && !W.down) {
    const k = anim ? 1 - Math.exp(-dt * 7) : 1;
    W.x += (W.goal.x - W.x) * k; W.y += (W.goal.y - W.y) * k;
    if (Math.hypot(W.goal.x - W.x, W.goal.y - W.y) < 0.002) W.goal = null;
  } else if (!W.down) {
    W.x += W.vx * dt; W.y += W.vy * dt;
    const f = Math.exp(-dt * 2.4);
    W.vx *= f; W.vy *= f;
    // Стену не трогают — она сама медленно плывёт.
    if (anim && !W.pick && !W.hover && now - W.idle > 5000) { const e = Math.min(1, (now - W.idle - 5000) / 3000); W.x += dt * 0.09 * e; W.y += dt * 0.035 * e; }
  }
}

function stop() {
  cancelAnimationFrame(raf); raf = 0;
  if (gl) { for (const e of tex.values()) if (e.t) gl.deleteTexture(e.t); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  tex = new Map(); queue = []; gl = null; cv = null;
}

// ---------- Мышь ----------

function hit(mx, my) {
  const v = view(), shelf = W.mode === 'shelf', bend = shelf ? 0 : 0.045, look = shelf ? 0.1 : 0;
  for (let k = drawn.length - 1; k >= 0; k--) {
    const x = drawn[k], c = Math.cos(x.rot) * x.size / 2, s = Math.sin(x.rot) * x.size / 2, h = x.size / 2;
    const q = [[-c, h, s], [c, h, -s], [c, -h, -s], [-c, -h, s]].map(([a, b, z]) => project(x.x + a, x.y + b, x.z + z, bend, look, v));
    let ok = true;
    for (let e = 0; e < 4 && ok; e++) { const [ax, ay] = q[e], [bx, by] = q[(e + 1) % 4]; if ((bx - ax) * (my - ay) - (by - ay) * (mx - ax) < 0) ok = false; }
    if (ok) return { ...x, sx: (q[0][0] + q[2][0]) / 2, sy: (q[0][1] + q[2][1]) / 2, sw: Math.max(24, q[1][0] - q[0][0]) };
  }
  return null;
}

/** Место плитки в окне — отсюда вырастет экран плеера или страница альбома. */
function originOf(t) {
  const r = cv.getBoundingClientRect(), v = view();
  const [x, y, u] = project(t.x, t.y, t.z || 0, W.mode === 'shelf' ? 0 : 0.045, W.mode === 'shelf' ? 0.1 : 0, v);
  return { x: r.left + x, y: r.top + y, w: u * t.size, radius: 10 };
}

const tileNow = () => (W.mode === 'shelf'
  ? drawn.find((x) => x.i === Math.round(W.f))
  : W.pick && drawn.find((x) => x.i === W.pick.i && x.j === W.pick.j));

function play(t, open) {
  if (!t) return;
  playTracks(t.a.tracks, 0);
  if (open && curTrack()) { setOrigin(originOf(t)); openNow(); }
}

let shown = null;
function info(a) {
  const el = $('#wall-info');
  if (!el || shown === a) return;
  shown = a;
  el.classList.toggle('show', !!a);
  if (!a) return;
  $('#wall-name').textContent = a.name;
  $('#wall-sub').textContent = [a.artist, a.year, tracksWord(a.tracks.length)].filter(Boolean).join(' · ');
}

function choose(t) {
  if (W.mode === 'shelf') { W.tf = t.i; W.vf = 0; return; }
  W.pick = { i: t.i, j: t.j, a: t.a };
  W.goal = { x: t.i, y: t.j - 0.0 };
  if (W.dist < 0.62) W.dist = 0.78;
  info(t.a);
}
function unpick() { W.pick = null; if (W.mode !== 'shelf') info(null); }

function bind(box) {
  const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    cv.setPointerCapture(e.pointerId);
    W.down = { x: e.clientX, y: e.clientY, wx: W.x, wy: W.y, f: W.f, moved: 0, lx: e.clientX, ly: e.clientY, lt: performance.now() };
    W.goal = null; W.tf = null; W.vx = W.vy = W.vf = 0; W.idle = performance.now();
  });
  cv.addEventListener('pointermove', (e) => {
    const d = W.down, [mx, my] = at(e);
    W.idle = performance.now();
    if (!d) { const h = hit(mx, my); W.hover = h; cv.style.cursor = h ? 'pointer' : 'grab'; tip(h, mx, my); return; }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.moved = Math.max(d.moved, Math.hypot(dx, dy));
    if (d.moved < 5) return;
    cv.style.cursor = 'grabbing';
    W.hover = null; tip(null);
    if (W.pick) unpick();
    const u = cv.clientHeight / 2 * W.zoom * PITCH, now = performance.now(), q = Math.max(4, now - d.lt) / 1000;
    if (W.mode === 'shelf') {
      const us = cv.clientHeight * 0.17;
      W.f = d.f - dx / us;
      W.vf = W.vf * 0.6 - (e.clientX - d.lx) / us / q * 0.4;
    } else {
      W.x = d.wx - dx / u; W.y = d.wy - dy / u;
      W.vx = W.vx * 0.6 - (e.clientX - d.lx) / u / q * 0.4; W.vy = W.vy * 0.6 - (e.clientY - d.ly) / u / q * 0.4;
    }
    d.lx = e.clientX; d.ly = e.clientY; d.lt = now;
  });
  const up = (e) => {
    const d = W.down;
    W.down = null;
    if (!d) return;
    if (performance.now() - d.lt > 90) { W.vx = W.vy = W.vf = 0; }
    if (e.type === 'pointercancel') return;
    if (d.moved < 5) {
      const h = hit(...at(e));
      if (!h) unpick();
      else if (W.mode !== 'shelf' && W.pick && W.pick.i === h.i && W.pick.j === h.j && performance.now() - (W.pickAt || 0) > 450) unpick();
      else { choose(h); W.pickAt = performance.now(); }
    } else if (W.mode === 'shelf' && Math.abs(W.vf) < 0.5) W.tf = clamp(Math.round(W.f), 0, W.items.length - 1);
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { W.hover = null; tip(null); });
  cv.addEventListener('dblclick', (e) => { const h = hit(...at(e)); if (h) play(h, true); });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    W.idle = performance.now();
    if (W.mode === 'shelf') { W.tf = clamp(Math.round((W.tf ?? W.f) + Math.sign(e.deltaY || e.deltaX)), 0, W.items.length - 1); W.vf = 0; return; }
    // Колесо приближает к месту под курсором.
    const [mx, my] = at(e), h = cv.clientHeight, was = W.dist;
    W.dist = clamp(W.dist * Math.exp(-e.deltaY * 0.0011), 0.16, 1.15);
    const ox = (mx - cv.clientWidth / 2) / (h / 2) / PITCH, oy = (my - h / 2) / (h / 2) / PITCH;
    const g = W.goal || { x: W.x, y: W.y };
    W.goal = { x: g.x + ox / was - ox / W.dist, y: g.y + oy / was - oy / W.dist };
    if (W.pick) unpick();
  }, { passive: false });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-wall]');
    if (!b) return;
    e.stopPropagation();
    const [c, val] = b.dataset.wall.split(':');
    if (c === 'mode') { settings.wallMode = val; saveSettings(); setMode(val); }
    else if (c === 'play') play(tileNow(), true);
    else if (c === 'open') { const t = tileNow(); if (t) { setOrigin(originOf(t)); go('album', t.a.key); } }
    else if (c === 'rand') jump(Math.floor(Math.random() * W.items.length));
    else if (c === 'now') {
      const t = curTrack(), i = t ? W.items.findIndex((a) => a.key === t._album) : -1;
      if (i < 0) toast('Сейчас играет не альбом из медиатеки'); else jump(i);
    }
  });
  $('#wall-sort', box).addEventListener('change', (e) => {
    e.stopPropagation();
    settings.wallSort = e.target.value; saveSettings();
    hues = hues || LS.get('wallHue', {});
    W.items = sorted(); W.pick = null; W.intro = performance.now(); W.f = Math.min(4, Math.floor(W.items.length / 2)); W.tf = null; shown = null; info(null);
    if (settings.wallSort === 'color') countHues();
  });
}

function jump(k) {
  W.idle = performance.now();
  if (W.mode === 'shelf') { W.tf = k; W.vf = 0; return; }
  // Ближайшая копия альбома на бесконечном полотне.
  let best = null;
  const cx = Math.round(W.x), cy = Math.round(W.y);
  for (let r = 0; r < W.cols + W.rows + 2 && !best; r++) for (let j = -r; j <= r && !best; j++) for (let i = -r; i <= r; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
    if (wallIndex(cx + i, cy + j, W.cols, W.rows, W.items.length) === k) { best = { i: cx + i, j: cy + j }; break; }
  }
  if (best) choose({ ...best, a: W.items[k] });
}

function tip(h, mx, my) {
  const el = $('#wall-tip');
  if (!el) return;
  const on = h && W.mode === 'canvas' && !(W.pick && W.pick.i === h.i && W.pick.j === h.j);
  el.classList.toggle('show', !!on);
  if (!on) return;
  el.innerHTML = `<div class="body-strong">${esc(h.a.name)}</div><div class="caption">${esc(h.a.artist)}</div>`;
  el.style.transform = `translate(${Math.min(mx + 16, cv.clientWidth - 260)}px, ${Math.min(my + 18, cv.clientHeight - 60)}px)`;
}

function setMode(m) {
  W.mode = MODES[m] ? m : 'canvas';
  W.pick = null; W.hover = null; W.goal = null; W.tf = null; W.vx = W.vy = W.vf = 0; W.intro = performance.now();
  shown = null; info(null); tip(null);
  const t = curTrack(), i = t ? W.items.findIndex((a) => a.key === t._album) : -1;
  // Полка без музыки открывается не с самого края: обложки видны с обеих сторон.
  W.f = i >= 0 ? i : Math.min(4, Math.floor(W.items.length / 2));
  for (const b of document.querySelectorAll('.wall [data-wall^="mode:"]')) b.classList.toggle('on', b.dataset.wall === `mode:${W.mode}`);
}

export function renderWall(c) {
  stop();
  const n = S.albums.length;
  c.innerHTML = `<div class="wall">
    <canvas id="wall-cv"></canvas>
    <div class="wall-top"><h1 class="display">${esc(tl('Стена обложек'))}</h1>
      <div class="chips">${Object.entries(MODES).map(([k, v]) => `<button class="chip" data-wall="mode:${k}">${v}</button>`).join('')}</div>
      <select class="select" id="wall-sort">${Object.entries(SORT).map(([k, v]) => `<option value="${k}" ${settings.wallSort === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <button class="icon-btn" data-wall="rand" title="Случайный альбом">${I.shuffle}</button>
      <button class="icon-btn" data-wall="now" title="Показать то, что играет">${I.music}</button>
      <span class="caption" id="wall-status" data-noi18n></span></div>
    <div class="wall-tip" id="wall-tip" data-noi18n></div>
    <div class="wall-info" id="wall-info"><div class="wall-txt" data-noi18n><div class="heading" id="wall-name"></div><div class="caption" id="wall-sub"></div></div>
      <button class="btn primary" data-wall="play">${I.play}Слушать</button><button class="btn" data-wall="open">${I.album}Открыть альбом</button></div>
  </div>`;
  cv = $('#wall-cv');
  gl = makeGl(cv, { powerPreference: 'default' });
  if (!gl) { cv = null; go('albums', null, { replace: true }); toast('Стене обложек нужна видеокарта с WebGL. Открыл обычный список'); return; }
  prog = program(gl, VS, FS);
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (cv === e.target && S.view.name === 'wall') setTimeout(() => { if (S.view.name === 'wall' && cv === e.target) renderWall(c); }, 400); });
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(prog.p, 'p');
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  hues = settings.wallSort === 'color' ? LS.get('wallHue', {}) : hues;
  W.items = sorted();
  W.cols = Math.max(1, Math.ceil(Math.sqrt(n * 1.6))); W.rows = Math.max(1, Math.ceil(n / W.cols));
  W.lifts = new Map(); W.dist = 0.44; W.zoom = 0.3; W.down = null; W.waves = []; W.last = 0; W.idle = performance.now();
  bind(c.firstElementChild);
  setMode(settings.wallMode);
  if (settings.wallSort === 'color') countHues();
  raf = requestAnimationFrame(frame);
}
export const wallState = () => ({ W, drawn, loaded: [...tex.values()].filter((e) => e.t).length, originOf });
