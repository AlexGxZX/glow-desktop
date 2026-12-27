// Glow для ПК — outpage.js (2.4): страница живых обоев и заставки. Живёт в отдельном окне и ничего не знает о плеере, кроме
// того, что пришлёт главное окно (outside.js): песня, место, цвета, текст. Звук спрашивает у ядра сама (out_vis).

import { FINE_FS } from './fineglsl.js';
import { FINE, knobsOf } from './fine.js';
import { loadImg, makeGl, program, square } from './glu.js';
import { INST_ZERO, Instruments } from './instr.js';
import { MILK } from './milkglsl.js';
import { Milk, milkPalette, rng } from './milk.js';
import { drift, lineAt, picOf, placeNow } from './outkit.js';
import { FLOW_FS } from './outglsl.js';
import { SCAPE_FS, SCAPE_HEAD } from './scapesglsl.js';
import { ScenePlan, Soul, songSoul } from './soul.js';
import { $, TAURI, invoke, picSrc } from './util.js';

const KIND = (location.hash.slice(1).split('&')[0] || 'saver').replace(/[^a-z]/g, '');
const V = {
  doc: null, got: 0, cfg: {}, pic: '', cv: $('#pic'), sleep: false, raf: 0, last: 0, t: 0, frames: 0,
  inst: new Instruments(), soul: new Soul(), heard: null, asking: false, fresh: 0, level: 0, play: 0, bass: 0, mid: 0, high: 0,
  sp: new Float32Array(16), wv: [9, 9, 9, 9], ws: [0, 0, 0, 0], wi: 0, wave: 0, at: 0, seen: -1, song: '', facts: '', box: [0, 0, 40, 40], rad: 0, ac: [0.55, 0.47, 1], ac2: [0.2, 0.15, 0.5], slow: 0, q: 1,
};
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Обложка: цвета для сцены ----------

const N = 32, mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
const art = { cv: mk(), goal: mk(), left: 0, ver: 0, px: null };
const ax = art.cv.getContext('2d', { willReadFrequently: true }), gx = art.goal.getContext('2d', { willReadFrequently: true });

async function dress(url) {
  if (url === V.cover) return;
  V.cover = url;
  const im = await loadImg(url && picSrc(url, 512));
  if (V.cover !== url) return;
  gx.filter = 'none';
  if (im) { gx.filter = 'saturate(1.35)'; gx.drawImage(square(im, 64), 0, 0, N, N); gx.filter = 'none'; } else {
    const g = gx.createLinearGradient(0, 0, N, N), [a, b] = [V.ac, V.ac2].map((c) => `rgb(${c.map((x) => Math.round(x * 255)).join(' ')})`);
    g.addColorStop(0, a); g.addColorStop(1, b); gx.fillStyle = g; gx.fillRect(0, 0, N, N);
  }
  art.left = art.ver ? 26 : 1;
  // Две картинки: новая проявляется поверх прежней.
  const [a, b] = $('#cover').children, on = a.classList.contains('on') ? b : a;
  on.style.backgroundImage = im ? `url("${im.src}")` : 'none';
  $('#cover').append(on); on.classList.add('on');
  setTimeout(() => { if (on.nextSibling === null) (on === a ? b : a).classList.remove('on'); }, 1150);
  $('#cover').hidden = !im;
  if (V.milk) { if (im) V.milk.setCover(im); V.paint = 0; }
}
function artStep() {
  if (!art.left) return false;
  ax.globalAlpha = art.left > 1 ? 0.14 : 1; ax.drawImage(art.goal, 0, 0); ax.globalAlpha = 1;
  art.left--; art.ver++;
  try { art.px = ax.getImageData(0, 0, N, N).data; } catch { art.px = null; }
  return true;
}

// ---------- Звук ----------

/** Ядро отвечает за миллисекунду; следующий вопрос — не раньше ответа. */
function ask() {
  if (V.asking || !TAURI) return;
  V.asking = true;
  invoke('out_vis').then((r) => { V.asking = false; if (r && r.playing) { V.heard = r; V.fresh++; } else V.heard = null; }, () => { V.asking = false; V.heard = null; });
}
function hear(dt) {
  const on = !!(V.doc && V.doc.playing && V.heard), r = V.heard;
  if (V.used !== V.fresh && r) {
    V.used = V.fresh;
    V.out = V.inst.step(r.db, r.rate, V.gap + dt, r.cen); V.gap = 0;
    V.level += (Math.min(1, (r.meters[0] + r.meters[1]) * 1.3) - V.level) * 0.35;
    V.wavef = r.wave;
  } else { V.gap = Math.min(0.2, (V.gap || 0) + dt); if (V.out && V.out.hits) V.out.hits.kick = V.out.hits.snare = V.out.hits.hat = 0; }
  if (!on) { V.out = V.inst.rest(dt); V.level *= Math.exp(-dt * 3); }
  const o = V.out || INST_ZERO;
  V.play += ((on ? 1 : 0) - V.play) * (1 - Math.exp(-dt * (on ? 2.5 : 1.3)));
  const f = (k, v, up, dn) => { V[k] += (v - V[k]) * (1 - Math.exp(-dt * (v > V[k] ? up : dn))); };
  f('bass', on ? Math.max(o.bass, o.kick) * 0.8 : 0, 14, 3.2); f('mid', on ? Math.max(o.voice, o.keys) * 0.8 : 0, 10, 3); f('high', on ? o.hat * 0.8 : 0, 14, 5);
  if (on && o.hits.kick > 0.25 && V.t - V.wave > 1.4) { V.wave = V.t; V.wi = (V.wi + 1) % 4; V.wv[V.wi] = 0; V.ws[V.wi] = Math.min(1, 0.5 + o.hits.kick * 0.5); }
  for (let i = 0; i < 4; i++) V.wv[i] += dt;
  for (let i = 0; i < 16; i++) { const x = i / 15, v = x < 0.33 ? V.bass : x < 0.7 ? V.mid : V.high; V.sp[i] += (v * (0.62 + 0.38 * Math.sin(V.t * (1.7 + i * 0.23) + i * 2.1)) - V.sp[i]) * (1 - Math.exp(-dt * 9)); }
}

// ---------- Картины ----------

const VS = 'in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
const SHARP = { flow: 0.6, haze: 0.6, halo: 1, sunset: 0.75, orbit: 1, horizon: 0.8, tide: 0.8, afterglow: 0.85 };

/** Холст под новую картину: у визуализатора свой движок, поэтому каждый раз чистый. */
function setPic(id) {
  if (id === V.pic) return;
  V.pic = id; V.q = 1; V.slow = 0; V.seen = -1;
  for (const c of [...document.body.classList]) if (c.startsWith('p-')) document.body.classList.remove(c);
  document.body.classList.add(`p-${id}`);
  if (V.milk) { V.milk.free(); V.milk = null; } else if (V.gl) { const x = V.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  V.gl = V.prog = null; V.artTex = null;
  const cv = document.createElement('canvas');
  cv.id = 'pic'; cv.setAttribute('aria-hidden', 'true');
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (V.cv === cv) { V.pic = ''; setTimeout(() => { if (V.cv === cv) setPic(id); }, 1500); } });
  V.cv.replaceWith(cv); V.cv = cv; V.frames = 0;
  try {
    if (id === 'milk') {
      const e = new Milk(cv);
      if (e.dead) throw new Error('webgl');
      V.milk = e; V.plan = new ScenePlan(MILK, rng(Date.now())); V.paint = 0; V.line = Object.keys(MILK);
      const c = V.cover; V.cover = null; dress(c || '');
    } else {
      const gl = makeGl(cv, { alpha: false });
      if (!gl) throw new Error('webgl');
      const P = program(gl, VS, SCAPE_HEAD + (SCAPE_FS[id] || FINE_FS[id] || FLOW_FS));
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(P.p, 'p');
      gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      const tex = (w, h, d) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [p, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, d ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, p, v); if (d) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d); return t; };
      V.trail = tex(1, 1, new Uint8Array([0, 0, 0, 255])); V.artTex = tex(); V.artVer = -1;
      V.gl = gl; V.prog = P;
    }
  } catch (e) { console.warn('out', id, e); V.gl = V.prog = V.milk = null; }
  measure();
}

/** Где обложка: по этому месту сцена строит свет, отражения и кольца. */
function measure() {
  const c = $('#cover'), w = c.offsetWidth, r = c.getBoundingClientRect(), hidden = document.body.classList.contains('at-none');
  const p = $('#play').getBoundingClientRect();
  if (!w) { V.box = [innerWidth / 2, innerHeight * 0.42, innerHeight * 0.17, innerHeight * 0.17]; V.rad = 10; V.shown = 0; return; }
  V.box = [p.left, p.top, w / 2, w / 2];
  const br = getComputedStyle(c).borderTopLeftRadius;
  V.rad = br.endsWith('%') ? w * parseFloat(br) / 100 : Math.min(w / 2, parseFloat(br) || 0);
  V.shown = hidden || c.hidden || !r.width ? 0 : 1;
}

function drawScene(dt) {
  const gl = V.gl, P = V.prog, W = innerWidth, H = innerHeight, f = (n, v) => gl.uniform1f(P.u(n), v);
  const top = KIND === 'wall' ? 2.1e6 : 2.6e6, k = Math.min((SHARP[V.pic] || 0.8) * V.q * Math.min(devicePixelRatio || 1, 2), Math.sqrt(top / (W * H)));
  const w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k));
  if (V.cv.width !== w || V.cv.height !== h) { V.cv.width = w; V.cv.height = h; }
  gl.viewport(0, 0, w, h); gl.useProgram(P.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, V.artTex);
  if (V.artVer !== art.ver) { V.artVer = art.ver; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art.cv); gl.generateMipmap(gl.TEXTURE_2D); }
  gl.uniform1i(P.u('art'), 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, V.trail); gl.uniform1i(P.u('trail'), 1); gl.activeTexture(gl.TEXTURE0);
  const d = V.doc || {}, to = d.dur ? Math.min(1, placeNow(d, V.got, performance.now()) / d.dur) : 0;
  V.at = V.seen < 0 || d.path !== V.atFor ? to : V.at + (to - V.at) * (1 - Math.exp(-dt * 3));
  V.seen = to; V.atFor = d.path;
  gl.uniform2f(P.u('R'), W, H); f('px', w / W); f('T', V.t); f('bass', V.bass); f('mid', V.mid); f('high', V.high);
  f('prog', V.at); f('play', V.play); f('open', 1); f('shown', V.shown); f('rad', V.rad); f('hz', H * (V.pic === 'sunset' ? 0.76 : 0.8));
  gl.uniform4fv(P.u('box'), V.box); gl.uniform4fv(P.u('wa'), V.wv); gl.uniform4fv(P.u('ws'), V.ws); gl.uniform1fv(P.u('sp'), V.sp);
  gl.uniform3fv(P.u('ac'), V.ac); gl.uniform3fv(P.u('ac2'), V.ac2); gl.uniform2f(P.u('ms'), 0, 0);
  gl.uniform3fv(P.u('kn'), FINE.includes(V.pic) ? knobsOf(V.pic, { styleKnobs: d.knobs }) : [0, 0, 0]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

const FLAT = new Float32Array(128);
function drawMilk(dt) {
  const e = V.milk, d = V.doc || {}, t = placeNow(d, V.got, performance.now()), k = KIND === 'wall' ? 0.7 : 0.85;
  const z = Math.min(1, 1300 / (innerHeight * (devicePixelRatio || 1))) * (devicePixelRatio || 1) * k * V.q;
  e.resize(innerWidth * z, innerHeight * z, 0.9);
  const s = V.soul.step({ t, dt, db: V.heard ? V.heard.db : null, rate: V.heard ? V.heard.rate : 48000, level: V.level, play: V.play });
  // Программы собираются по одной и заранее, чтобы смена картины не дёргала кадр.
  if (V.line.length && V.frames % 6 === 3 && e.prep(V.line[0])) V.line.shift();
  if (V.paint !== art.ver && art.px && !art.left) { V.paint = art.ver; e.setColors(milkPalette(art.px, V.ac.map((x) => x * 255)), !e.frames); }
  V.plan.off = d.milkOff || [];
  const go = V.next || V.plan.step(t, dt, s, d.map || null);
  if (go) { if (!e.now || e.prep(go.id)) { V.next = null; e.show(go.id, go.secs); } else V.next = go; }
  e.frame(dt, { inst: V.out || INST_ZERO, wave: V.heard ? V.heard.wave : FLAT, level: V.level, build: s.build || 0, play: V.play, light: KIND === 'wall' ? 0.8 : 1,
    feel: { rage: s.rage * 0.7, sad: s.sad, joy: s.joy, dark: s.dark, hit: 0 } });
}

function loop(now) {
  V.raf = 0;
  if (V.sleep) return;
  V.raf = requestAnimationFrame(loop);
  // Обоям хватает 30 или 60 кадров, лишние только греют видеокарту.
  const gap = 1000 / (KIND === 'wall' ? V.cfg.fps || 60 : 60) - 3.5;
  if (V.last && now - V.last < gap) return;
  const raw = V.last ? now - V.last : 16, dt = Math.min(0.05, raw / 1000);
  V.last = now;
  ask(); hear(dt);
  if (art.left && now - (art.tick || 0) > 42) { art.tick = now; artStep(); }
  V.t += dt * (still ? 0.25 : 0.25 + 0.75 * V.play);
  if (V.milk) drawMilk(dt); else if (V.gl) drawScene(dt);
  if (++V.frames === 2) V.cv.classList.add('on');
  if (raw < 120 && V.play > 0.5) { V.slow = V.slow * 0.97 + (raw > gap + 14 ? 0.03 : 0); if (V.slow > 0.45 && V.q > 0.45) { V.q *= 0.8; V.slow = 0; } }
  words(now);
  // На паузе всё замерло: пять кадров в секунду вместо шестидесяти.
  if (V.play < 0.004 && !art.left && now > (V.wake || 0)) { cancelAnimationFrame(V.raf); V.raf = 0; clearTimeout(V.nap); V.nap = setTimeout(() => { V.last = 0; if (!V.raf) V.raf = requestAnimationFrame(loop); }, 200); }
}
function wakeUp() { V.wake = performance.now() + 2500; if (V.sleep) return; clearTimeout(V.nap); if (!V.raf) { V.last = 0; V.raf = requestAnimationFrame(loop); } }

// ---------- Подписи ----------

const put = (el, s) => { if (el.textContent !== s) el.textContent = s; };
function words(now) {
  const d = V.doc || {}, t = placeNow(d, V.got, now);
  if (now - (V.barAt || 0) > 250) { V.barAt = now; $('#bar i').style.transform = `scaleX(${d.dur ? Math.min(1, t / d.dur).toFixed(4) : 0})`; }
  const line = V.cfg.lyric && d.playing ? lineAt(d.lines, t) : '', el = $('#line');
  if (line !== V.say) {
    V.say = line; el.classList.remove('on');
    clearTimeout(V.sayT); V.sayT = setTimeout(() => { if (line) { put(el, line); el.classList.add('on'); } }, line && el.textContent ? 200 : 20);
  }
}
function clock() {
  const c = $('#clock'), on = !!V.cfg.clock;
  c.hidden = !on;
  if (!on) return;
  const n = new Date(), loc = (V.doc && V.doc.lang) === 'en' ? 'en-US' : 'ru-RU';
  put(c.firstElementChild, n.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }));
  put(c.lastElementChild, n.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }));
}
/** Заставка медленно плывёт, чтобы экран не выгорал. Сцена едет вместе с обложкой. */
function float() {
  const [x, y] = drift(performance.now() / 1000);
  document.body.style.setProperty('--dx', `${(x * innerWidth).toFixed(1)}px`);
  for (const id of ['#play', '#clock', '#line']) $(id).style.transform = `translate(${(x * innerWidth).toFixed(1)}px, ${(y * innerHeight).toFixed(1)}px)`;
  measure();
}

function apply(doc) {
  if (!doc) return;
  V.doc = doc; V.got = performance.now();
  const c = V.cfg = (KIND === 'wall' ? doc.wall : doc.saver) || {}, B = document.body.classList;
  document.documentElement.lang = doc.lang || 'ru';
  document.body.style.setProperty('--a', (doc.accent || [140, 120, 255]).join(' '));
  V.cv.style.setProperty('--dim', String(c.dim ?? 1));
  document.body.style.setProperty('--dim', String(c.dim ?? 1));
  for (const p of ['center', 'right', 'left', 'none']) B.toggle(`at-${p}`, (c.place || 'center') === p);
  const quiet = !doc.path;
  B.toggle('quiet', quiet);
  const unit = (x, d) => (Array.isArray(x) ? x.map((v) => v / 255) : d);
  V.ac = unit(doc.accent, V.ac); V.ac2 = unit(doc.second, V.ac2);
  setPic(picOf(c.pic || 'auto', doc.style, doc.own));
  const play = $('#play');
  play.hidden = quiet;
  play.classList.toggle('on', !quiet);
  if (doc.path !== V.song) {
    const first = !V.song, w = $('#words');
    V.song = doc.path; V.say = undefined;
    const set = () => { put($('#title'), doc.title || ''); put($('#artist'), doc.artist || ''); w.classList.remove('swap'); };
    if (first) set(); else { w.classList.add('swap'); clearTimeout(V.swapT); V.swapT = setTimeout(set, 480); }
  }
  dress(doc.cover || '');
  const key = JSON.stringify([doc.path, doc.facts && doc.facts.lines && doc.facts.lines.length, !!doc.map]);
  if (key !== V.facts) { V.facts = key; V.soul.set(songSoul(doc.facts || {}), doc.map || null); }
  clock(); measure(); wakeUp();
}

// ---------- Окно ----------

async function start() {
  document.body.classList.add(KIND);
  if (KIND !== 'wall') {
    // Любое движение руки прячет заставку. Первые полсекунды мышь ещё доезжает.
    const from = performance.now(); let at = null;
    const bye = () => { if (performance.now() - from > 500) invoke('saver_hide').catch(() => {}); };
    addEventListener('pointermove', (e) => { if (performance.now() - from < 500) return; at ||= [e.screenX, e.screenY]; if (Math.hypot(e.screenX - at[0], e.screenY - at[1]) > 12) bye(); });
    for (const n of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(n, (e) => { e.preventDefault(); bye(); }, { passive: false });
    if (TAURI) TAURI.event.listen('out-bye', () => document.body.classList.add('bye'));
  }
  addEventListener('contextmenu', (e) => e.preventDefault());
  if (KIND === 'dark') return;
  addEventListener('resize', () => { measure(); wakeUp(); });
  if (TAURI) {
    TAURI.event.listen('out', (e) => apply(e.payload));
    TAURI.event.listen('out-sleep', (e) => { V.sleep = !!e.payload; if (V.sleep) { cancelAnimationFrame(V.raf); V.raf = 0; clearTimeout(V.nap); } else wakeUp(); });
    V.sleep = !!(await invoke('out_asleep').catch(() => false));
    apply(await invoke('out_last').catch(() => null));
  }
  setInterval(clock, 2000);
  if (KIND === 'saver') { float(); setInterval(float, 100); }
}
export { V as outState, apply as outApply, loop as outLoop };
start();
