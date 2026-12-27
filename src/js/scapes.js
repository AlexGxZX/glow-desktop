// Glow для ПК — scapes.js: стили Morning Haze, Halo, Sunset и нуарные (fine.js). Фон рисует один холст WebGL под интерфейсом:
// один и тот же под панелями окна и под экраном плеера. Он знает, где обложка, какого она цвета,
// как звучит музыка и сколько сыграно. На паузе плавно замирает и видеокарту не занимает.

import { S, curTrack, engine, listMoving, nowShown, settings } from './state.js';
import { makeGl, program } from './glu.js';
import { artTexture } from './art.js';
import { STYLES, hexToRgb, mix } from './theme.js';
import { motionOn } from './morph.js';
import { SCAPE_FS, SCAPE_HEAD } from './scapesglsl.js';
import { OWN_PICTURES } from './pictures.js';
import { PICTURE_FS } from './picturesgl.js';
import { FINE, knobsOf } from './fine.js';
import { FINE_FS } from './fineglsl.js';
import { $ } from './util.js';

export const SCAPES = ['haze', 'halo', 'sunset', ...FINE, ...OWN_PICTURES];
const VS = 'in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
// Чёткость слоя: туману и небу хватает части точек, тонким линиям нужны все.
const SHARP = { haze: 0.6, halo: 1, sunset: 0.75, nocturne: 0.8, fluted: 1, chrono: 1, asphalt: 0.8, jalousie: 0.7, orbit: 1, horizon: 0.8, tide: 0.8, afterglow: 0.85 };
const TW = 96, TH = 54; // след курсора: маленькая карта, где разогнан туман

const N = {
  cv: null, gl: null, prog: {}, slot: {}, trailTex: null, trail: new Float32Array(TW * TH), trailB: new Uint8Array(TW * TH), trailOn: 0,
  id: '', raf: 0, last: 0, t: 0, play: 0, bass: 0, mid: 0, high: 0, sp: new Float32Array(16), wv: [9, 9, 9, 9], ws: [0, 0, 0, 0], wi: 0, lastWave: 0,
  at: 0, seen: -1, key: '', q: 1, slow: 0, box: [0, 0, 40, 40], rad: 0, hz: 0, m: [0, 0], mv: null, xy: null, dead: false, was: undefined, go: null, view: null, cssT: 0, ac: [1, 1, 1], ac2: [1, 1, 1], ring: null, ringKey: '', wake: 0,
};
/** Какой фон рисовать: у своего стиля он выбран в мастерской, у готового совпадает с именем стиля. */
const mine = () => { const st = STYLES[settings.style]; return st && st.user ? { id: 'none', ...st.layers.live } : null; };
const sceneId = () => { const m = mine(); return m ? m.id : settings.style; };
export const scapeOn = () => SCAPES.includes(sceneId()) && !S.mini;
export const scapeState = () => N;

/** Цвета, которые стиль считает сам (вызывает applyTheme). */
export function scapeTheme(id, t, accent, second) {
  if (id === 'halo') t.onBtn = accent;
  N.ac = hexToRgb(accent).map((v) => v / 255); N.ac2 = hexToRgb(second || accent).map((v) => v / 255);
}

// ---------- Холст ----------
function build() {
  N.cv = document.createElement('canvas');
  N.cv.id = 'scape';
  N.cv.setAttribute('aria-hidden', 'true');
  N.cv.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); N.cv.remove(); cancelAnimationFrame(N.raf);
    Object.assign(N, { cv: null, gl: null, prog: {}, slot: {}, trailTex: null, raf: 0, id: '' });
    setTimeout(placeScape, 1200);
  });
  const gl = N.gl = makeGl(N.cv, { alpha: false });
  if (!gl) { N.dead = true; N.cv = null; return false; }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  N.trailTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, N.trailTex);
  for (const [p, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
  sendTrail();
  return true;
}
function sendTrail() {
  const gl = N.gl;
  for (let i = 0; i < N.trail.length; i++) N.trailB[i] = Math.min(255, N.trail[i] * 255);
  gl.bindTexture(gl.TEXTURE_2D, N.trailTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, TW, TH, 0, gl.RED, gl.UNSIGNED_BYTE, N.trailB);
}
function progFor(id) {
  if (N.prog[id]) return N.prog[id];
  const gl = N.gl, p = program(gl, VS, SCAPE_HEAD + (SCAPE_FS[id] || FINE_FS[id] || PICTURE_FS[id]));
  const a = gl.getAttribLocation(p.p, 'p');
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  return (N.prog[id] = p);
}

const songAt = () => Math.max(0, Math.min(1, (engine.time || 0) / (engine.duration || (curTrack() || {}).duration || 1)));

/** Показать, убрать или перенести фон: зовётся вместе с остальными слоями из stage.js. */
export function placeScape() {
  const on = scapeOn() && !N.dead && !document.body.classList.contains('vid-open');
  // Без WebGL остаётся обычный фон Glow в цветах стиля.
  document.body.classList.toggle('scape', scapeOn() && !N.dead);
  document.body.classList.toggle('fine', FINE.includes(settings.style) && !S.mini);
  if (sceneId() !== 'sunset') document.body.classList.remove('scape-night');
  placeRing();
  if (!on) { if (N.cv) N.cv.remove(); cancelAnimationFrame(N.raf); N.raf = 0; N.id = ''; return; }
  if (!N.cv && !build()) { document.body.classList.remove('scape'); return; }
  // Холст один на окно и экран плеера (2.2.5). Раньше он переезжал, и после закрытия плеера фон пропадал, а потом на миг
  // показывал контур большой обложки.
  if (N.cv.parentNode !== document.body) document.body.insertBefore(N.cv, $('#app'));
  if (N.id !== sceneId()) {
    N.id = sceneId(); N.q = 1; N.trail.fill(0); N.trailOn = 1; N.seen = -1;
    try { progFor(N.id); } catch (e) { console.error('scape', N.id, e); N.dead = true; N.cv.remove(); document.body.classList.remove('scape'); return; }
  }
  wakeUp();
}
/** Разбудить рисование: на паузе фон спит. */
function wakeUp(sec = 2.5) {
  N.wake = performance.now() + sec * 1000;
  if (!N.raf && N.cv && N.cv.isConnected) { N.last = 0; N.raf = requestAnimationFrame(loop); }
}

const kinoNow = () => $('#now').matches('.kino, .milk');
/** Плеер открывается или закрывается: линии и горизонт едут вместе с обложкой, а не прыгают. → 0 — окно, 1 — плеер. */
const GLIDE = 460;
function glide(open) {
  const now = performance.now();
  if (open !== N.was) { N.go = N.was === undefined || !motionOn() ? null : { ...N.view, at: now }; N.was = open; }
  const go = N.go, x = go ? Math.min(1, (now - go.at) / GLIDE) : 1, k = 1 - (1 - x) ** 4, mixTo = (a, b) => a + (b - a) * k;
  if (x >= 1) N.go = null;
  else { N.box = N.box.map((v, n) => mixTo(go.box[n], v)); N.rad = mixTo(go.rad, N.rad); N.hz = mixTo(go.hz, N.hz); }
  const wide = go ? mixTo(go.wide, +open) : +open;
  N.view = { box: N.box, rad: N.rad, hz: N.hz, wide };
  return wide;
}
function measure(open, dt) {
  const el = open ? $('#now-cover') : $('#pb-cover');
  // Обложку спрятал текст на весь экран: её отсвет не должен висеть на пустом месте.
  N.kino = kinoNow();
  const vis = el && el.offsetWidth && !(open && N.kino) ? 1 : 0;
  N.shown = N.shown === undefined ? vis : N.shown + (vis - N.shown) * (1 - Math.exp(-dt * 7));
  if (el && el.offsetWidth) {
    // Место обложки без наклона и пульса: иначе линии дрожали бы вместе с ней.
    let x = 0, y = 0;
    if (open) { for (let e = el; e && e !== $('#now'); e = e.offsetParent) { x += e.offsetLeft - e.scrollLeft; y += e.offsetTop - e.scrollTop; } } else { const r = el.getBoundingClientRect(); x = r.left; y = r.top; }
    const w = el.offsetWidth, h = el.offsetHeight, br = getComputedStyle(el).borderTopLeftRadius;
    N.box = [x + w / 2, y + h / 2, w / 2, h / 2];
    N.rad = Math.min(w / 2, br.endsWith('%') ? w * parseFloat(br) / 100 : parseFloat(br) || 0);
  }
  // Горизонт заката: линия перемотки в плеере, верх нижней панели в окне.
  const line = $(open ? '#n-progress' : '#playerbar'), r = line && line.getBoundingClientRect();
  N.hz = r && r.width > 4 ? (open ? r.top + r.height / 2 : r.top) : innerHeight * (open ? 0.8 : 0.9);
}

function loop(now) {
  N.raf = 0;
  if (!N.cv || !N.cv.isConnected || !N.id || document.hidden) return;
  const open = S.nowOpen, gap = open || N.go || N.was !== open ? 12 : 30; // 12, а не 15: на экране 75 Гц фон шёл через кадр, 37 в секунду
  N.raf = requestAnimationFrame(loop);
  const ride = listMoving();
  if (ride && settings.quality === 'low') { N.last = 0; return; } // на остальных фон идёт, как шёл: замедление видно глазом
  if (N.last && now - N.last < gap) return;
  const raw = N.last ? now - N.last : 16;
  N.last = now;
  scapeFrame(Math.min(0.05, raw / 1000), open);
  // Слабая видеокарта: слой рисуется мельче, а не дёргается.
  if (engine.playing && !ride) { N.slow = N.slow * 0.96 + (raw > (gap < 30 ? 32 : 47) ? 0.04 : 0); if (N.slow > 0.45 && N.q > 0.4) { N.q *= 0.78; N.slow = 0; } }
  if (N.play < 0.004 && now > N.wake && !N.trailOn) { cancelAnimationFrame(N.raf); N.raf = 0; }
}

function levels(dt) {
  const lv = engine.levels(), on = engine.playing && settings.animations !== false;
  N.play += ((on ? 1 : 0) - N.play) * (1 - Math.exp(-dt * (on ? 2.5 : 1.3)));
  const f = (k, v, up, dn) => { N[k] += (v - N[k]) * (1 - Math.exp(-dt * (v > N[k] ? up : dn))); };
  f('bass', on ? lv.bass || 0 : 0, 16, 3.2); f('mid', on ? lv.mid || 0 : 0, 10, 3); f('high', on ? lv.high || 0 : 0, 14, 5);
  const hit = on ? Math.max(lv.beat || 0, (lv.bandBeat && lv.bandBeat.bass) || 0) : 0;
  // Волна света расходится медленно, поэтому новая рождается не чаще раза в 1,4 секунды.
  if (hit > 0.1 && N.t - N.lastWave > 1.4) { N.lastWave = N.t; N.wi = (N.wi + 1) % 4; N.wv[N.wi] = 0; N.ws[N.wi] = Math.min(1, 0.5 + hit); }
  for (let i = 0; i < 4; i++) N.wv[i] += dt;
  // Шестнадцать полос для линий Halo: плавная форма из баса, голоса и верхов.
  for (let i = 0; i < 16; i++) { const x = i / 15, v = x < 0.33 ? N.bass : x < 0.7 ? N.mid : N.high; N.sp[i] += (v * (0.62 + 0.38 * Math.sin(N.t * (1.7 + i * 0.23) + i * 2.1)) - N.sp[i]) * (1 - Math.exp(-dt * 9)); }
}

/** След курсора в тумане: дымка расходится и медленно смыкается снова. */
function trailStep(dt) {
  if (N.id !== 'haze') { N.trailOn = 0; N.mv = null; return; }
  const T = N.trail, k = Math.exp(-dt * 0.45);
  let any = 0;
  for (let i = 0; i < T.length; i++) { T[i] *= k; if (T[i] > any) any = T[i]; }
  if (N.mv) {
    const [x0, y0, x1, y1] = N.mv, len = Math.hypot(x1 - x0, y1 - y0);
    N.mv = null;
    if (len > 0.5) {
      const n = Math.min(40, Math.ceil(len / 12)), cw = innerWidth / TW, ch = innerHeight / TH, r = 80;
      for (let j = 1; j <= n; j++) {
        const px = x0 + (x1 - x0) * j / n, py = y0 + (y1 - y0) * j / n;
        for (let cy = Math.max(0, Math.floor((py - r) / ch)); cy <= Math.min(TH - 1, (py + r) / ch); cy++) for (let cx = Math.max(0, Math.floor((px - r) / cw)); cx <= Math.min(TW - 1, (px + r) / cw); cx++) {
          const d = Math.hypot((cx + 0.5) * cw - px, (cy + 0.5) * ch - py) / r;
          if (d < 1) T[cy * TW + cx] = Math.min(1, T[cy * TW + cx] + (1 - d * d) * Math.min(1, len / 26) * 0.5);
        }
      }
      any = 1;
    }
  }
  if (any > 0.012 || N.trailOn) sendTrail();
  N.trailOn = any > 0.012 ? 1 : 0;
}

export function scapeFrame(dt, open = S.nowOpen) {
  const gl = N.gl, W = innerWidth, H = innerHeight;
  levels(dt);
  N.t += dt * (0.25 + 0.75 * N.play);
  trailStep(dt);
  measure(open, dt);
  const wide = glide(open);
  const k = Math.min(SHARP[N.id] * N.q * Math.min(window.devicePixelRatio || 1, 2), Math.sqrt(2.6e6 / (W * H)));
  const w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k));
  if (N.cv.width !== w || N.cv.height !== h) { N.cv.width = w; N.cv.height = h; }
  gl.viewport(0, 0, w, h);
  const P = progFor(N.id), f = (n, v) => gl.uniform1f(P.u(n), v);
  gl.useProgram(P.p);
  gl.activeTexture(gl.TEXTURE0); artTexture(gl, N.slot); gl.uniform1i(P.u('art'), 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, N.trailTex); gl.uniform1i(P.u('trail'), 1);
  gl.activeTexture(gl.TEXTURE0);
  // Перемотка: солнце доезжает до нового места, а не прыгает. Новая песня начинает свой закат сразу.
  const t = curTrack(), key = t ? t.path : '', to = songAt();
  N.at = key !== N.key || N.seen < 0 ? to : N.at + (to - N.at) * (1 - Math.exp(-dt * 3));
  // Новая песня: вывеска Afterglow моргает и загорается.
  if (key !== N.key && N.id === 'afterglow' && open && motionOn()) $('#now-title').animate([1, 0.15, 0.9, 0.2, 0.25, 1, 0.55, 1].map((opacity) => ({ opacity })), { duration: 900, easing: 'steps(8)' });
  N.key = key; N.seen = to;
  gl.uniform2f(P.u('R'), W, H); f('px', w / W); f('T', N.t); f('bass', N.bass); f('mid', N.mid); f('high', N.high);
  f('prog', N.at); f('play', N.play); f('open', wide); f('shown', N.shown); f('rad', N.rad); f('hz', N.hz);
  gl.uniform4fv(P.u('box'), N.box); gl.uniform4fv(P.u('wa'), N.wv); gl.uniform4fv(P.u('ws'), N.ws); gl.uniform1fv(P.u('sp'), N.sp);
  gl.uniform3fv(P.u('ac'), N.ac); gl.uniform3fv(P.u('ac2'), N.ac2);
  gl.uniform3fv(P.u('kn'), mine() ? [mine().a, mine().b, mine().c] : FINE.includes(N.id) ? knobsOf(N.id, settings) : [0, 0, 0]);
  gl.uniform2f(P.u('ms'), N.m[0], N.m[1]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  N.cssT += dt;
  if (N.cssT > 0.09) { N.cssT = 0; paint(open, to); }
  if (open && N.ring) { follow(); runRing(dt); }
}

// ---------- Что меняется в самом интерфейсе ----------
const SKY = [ // зенит, середина, горизонт, солнце — от золотого вечера до ночи
  [0, '#5a4a86', '#c9687a', '#f7a65c', '#fff0c4'], [0.3, '#40336f', '#b64c70', '#f58350', '#ffdf9c'], [0.55, '#2a2358', '#83386c', '#e5604f', '#ffb67a'],
  [0.75, '#171a42', '#472a62', '#a34668', '#ff9478'], [1, '#080d24', '#151b42', '#343464', '#dfe6ff'],
];
/** Цвета неба в этот момент песни (0 — начало, 1 — конец). */
export function skyAt(p) {
  let i = 0;
  while (i < SKY.length - 2 && p > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], k = Math.max(0, Math.min(1, (p - a[0]) / (b[0] - a[0])));
  return [1, 2, 3, 4].map((j) => mix(a[j], b[j], k));
}
const was = new WeakMap();
function setV(el, k, v) {
  if (!el) return;
  const m = was.get(el) || {};
  if (m[k] === v) return;
  m[k] = v; was.set(el, m); el.style.setProperty(k, v);
}
function paint(open, at) {
  const beat = (N.bass * N.play).toFixed(2);
  setV($(open ? '#n-play' : '#c-play'), '--b', beat);
  if (N.id === 'sunset') { skyAt(at).forEach((c, i) => setV(document.body, '--sky-' + 'zmhs'[i], c)); document.body.classList.toggle('scape-night', at > 0.8); }
}

// ---------- Halo: контур вокруг обложки заполняется вместе с песней ----------
const PAD = 16;
function placeRing() {
  const cover = $('#now-cover');
  if (sceneId() !== 'halo' || !scapeOn() || N.dead || !nowShown() || !cover || $('#now').classList.contains('has-scene')) { if (N.ring) { N.ring.remove(); N.ring = null; } return; }
  if (!N.ring) {
    N.ring = document.createElement('div'); N.ringAt = N.ringSet = undefined;
    N.ring.id = 'scape-ring'; N.ring.setAttribute('aria-hidden', 'true');
    N.ring.innerHTML = '<svg><rect class="base"/><rect class="run" pathLength="1000"/><rect class="tip" pathLength="1000"/></svg>';
  }
  if (N.ring.parentNode !== cover.parentNode) { cover.before(N.ring); N.ringKey = ''; }
  follow(); runRing(0);
}
/** Контур идёт вровень с полосой перемотки: и пока играет, и пока её тянут мышью. Скачок он проходит плавно. */
function runRing(dt) {
  const bar = $('#n-progress'), to = bar && bar.classList.contains('drag') ? parseFloat(bar.style.getPropertyValue('--p')) || 0 : songAt();
  N.ringAt = N.ringAt === undefined ? to : N.ringAt + (to - N.ringAt) * (1 - Math.exp(-dt * 14));
  if (Math.abs(to - N.ringAt) < 0.0003) N.ringAt = to;
  // Меньше трети точки глазу не видно, а перерисовка свечения стоит кадра.
  if (N.ringSet === undefined || Math.abs(N.ringAt - N.ringSet) >= 0.0002) { N.ringSet = N.ringAt; setV(N.ring, '--p', N.ringAt.toFixed(5)); }
}
/** Контур повторяет место, размер и наклон обложки. */
function follow() {
  const c = $('#now-cover'), e = N.ring, cs = getComputedStyle(c), w = c.offsetWidth + PAD * 2, rx = parseFloat(cs.borderTopLeftRadius) || 0;
  const k = [c.offsetLeft, c.offsetTop, w, rx].join();
  if (k !== N.ringKey) {
    N.ringKey = k;
    Object.assign(e.style, { left: c.offsetLeft - PAD + 'px', top: c.offsetTop - PAD + 'px', width: w + 'px', height: w + 'px' });
    e.firstChild.setAttribute('viewBox', `0 0 ${w} ${w}`);
    for (const r of e.firstChild.children) for (const [a, v] of Object.entries({ x: 2, y: 2, width: w - 4, height: w - 4, rx: rx + PAD - 2 })) r.setAttribute(a, v);
  }
  if (e.style.transform !== cs.transform) e.style.transform = cs.transform;
}

export function initScapes() {
  // Реакция на курсор: настройка scapeCursor, по умолчанию выключена.
  addEventListener('pointermove', (e) => {
    if (!settings.scapeCursor) { N.m = [0, 0]; N.mv = N.xy = null; return; }
    if (!N.cv || !N.cv.isConnected || N.id !== 'haze') return;
    const x = e.clientX, y = e.clientY, [px, py] = N.xy || [x, y];
    N.mv = N.mv ? [N.mv[0], N.mv[1], x, y] : [px, py, x, y]; N.xy = [x, y];
    N.m = [x / innerWidth - 0.5, y / innerHeight - 0.5];
    wakeUp(1.2);
  }, { passive: true });
  addEventListener('resize', () => wakeUp());
  // На паузе фон спит, а контур Halo должен ехать за полосой, которую тянут.
  for (const n of ['pointerdown', 'pointermove']) $('#n-progress').addEventListener(n, () => { if (N.ring && $('#n-progress').classList.contains('drag')) wakeUp(1); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wakeUp(); });
  // Музыка пошла или на паузе перемотали: спящий фон надо разбудить.
  setInterval(() => { if (!N.raf && !document.hidden && scapeOn() && (engine.playing || kinoNow() !== N.kino || Math.abs(songAt() - N.seen) > 0.002)) wakeUp(); }, 400);
}
