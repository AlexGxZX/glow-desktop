// Glow для ПК — livecover.js (1.36): живая обложка. У картинки мягкий объём (depth.js):
// ближняя часть чуть ходит за мышью и подаётся вперёд на басе.

import { depthMap, softRelief } from './depth.js';
import { loadImg, makeGl, program, square, texture } from './glu.js';
import { dustBusy } from './dust.js';
import { motionShown } from './motion.js';
import { S, curTrack, settings, vis } from './state.js';
import { $, bigPic, picSrc } from './util.js';
import { hexToRgb } from './theme.js';

const VS = 'in vec2 p; out vec2 v; void main(){ v = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }';
const FS = `
in vec2 v; out vec4 o;
uniform sampler2D img, dep; uniform vec2 tilt; uniform float amp, kick, flash, t; uniform vec3 acc;
// a gentle relief instead of layers: nothing tears, nothing hides
void main(){
  vec2 u = .5 + (v-.5)*(1. - amp*1.3);
  float d = texture(dep, u).r - .5;
  vec2 q = u - tilt*d*amp - (u-.5)*kick*(.3 + d*.25);
  vec3 c = texture(img, q).rgb;
  // soft highlight follows the tilt, the near part gets a bit brighter on beats
  float s = dot(v-.5, normalize(vec2(1.,.6))) - tilt.x*.7 - tilt.y*.35;
  c += (.05 + .05*d) * exp(-s*s*22.);
  c += acc * flash * .12 * (.5 + d);
  o = vec4(c,1.);
}`;

const DN = 96;
let cv = null, gl = null, prog = null, tImg = null, tDep = null;
let key = '', ready = false, req = 0, dead = false;
const tilt = { x: 0, y: 0, mx: 0, my: 0 };
const turn = { x: 0, y: 0, soft: 0, was: '' };
let grow = 0; // 0 — холст неотличим от картинки, 1 — глубина в полную силу

window.addEventListener('pointermove', (e) => { tilt.mx = (e.clientX / innerWidth - 0.5) * 2; tilt.my = (e.clientY / innerHeight - 0.5) * 2; }, { passive: true });

/** Живая обложка сейчас уместна: включена, анимации есть, вместо обложки не сцена и сама картинка не крутится. */
export function liveWanted() {
  return !dead && settings.liveCover !== false && settings.animations !== false && settings.quality !== 'low'
    && vis().motion !== 'kenburns' && !$('#now').classList.contains('has-scene')
    && !(document.body.classList.contains('pl-on') && document.body.dataset.plMotion === 'rotate');
}

/**
 * 1.37.2: за мышью поворачивается вся обложка — с рамкой, тенью и полями, а не только картинка внутри.
 * Кадр: вызывается циклом экрана плеера. Полный наклон — у «Параллакса», у живой обложки — мягче.
 */
export function turnFrame(dt) {
  const box = $('#now-cover'), now = $('#now');
  const flat = settings.animations === false || now.classList.contains('has-scene') || dustBusy();
  // 1.39.1: углы небольшие, иначе квадрат превращается в трапецию. Силу меняет «Глубина обложки».
  const power = settings.livePower ?? 0.6, live = liveWanted() ? 2 + power * 2.5 : 0;
  const max = flat ? 0 : vis().motion === 'parallax' ? 3 + power * 4 : live;
  // В углу экрана оси не складываются: общий наклон не больше, чем у края.
  const far = Math.max(1, Math.hypot(tilt.mx, tilt.my));
  // После полёта обложки наклон набирается плавно, а не рывком.
  const step = Math.min(0.1, dt || 0.016);
  turn.soft = now.classList.contains('morph') ? 0 : Math.min(1, turn.soft + step / 0.9); // в полёте наклон замирает
  const k = 1 - Math.pow(0.0015, step * turn.soft * turn.soft);
  turn.x += ((tilt.mx / far) * max - turn.x) * k;
  turn.y += ((tilt.my / far) * -max - turn.y) * k;
  const v = `${turn.x.toFixed(2)}deg`, w = `${turn.y.toFixed(2)}deg`;
  if (turn.was === v + w) return;
  turn.was = v + w;
  box.style.setProperty('--tx', v);
  box.style.setProperty('--ty', w);
}

function setup() {
  cv = document.createElement('canvas');
  cv.className = 'cv-live';
  gl = makeGl(cv);
  if (!gl) { dead = true; return false; }
  // Видеокарту могли отобрать (сон, обновление драйвера): собираем всё заново при следующем кадре.
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cv.remove(); cv = null; gl = null; key = ''; ready = false; tImg = tDep = null; });
  try {
    prog = program(gl, VS, FS);
  } catch (e) { console.warn('livecover', e); dead = true; return false; }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(prog.p, 'p');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  return true;
}

async function load(url) {
  const my = ++req;
  ready = false;
  const im = await loadImg(url);
  if (my !== req || !im || !gl) return;
  try {
    const px = square(im, DN).getContext('2d').getImageData(0, 0, DN, DN).data;
    const d = Uint8Array.from(softRelief(depthMap(px, DN), DN), (x) => Math.round(Math.max(0, Math.min(1, x)) * 255));
    if (tImg) { gl.deleteTexture(tImg); gl.deleteTexture(tDep); }
    tImg = texture(gl, square(im, Math.min(1024, Math.max(256, im.naturalWidth || 512))), { mip: true });
    tDep = texture(gl, d, { w: DN, h: DN });
    ready = true;
  } catch (e) { console.warn('livecover', e); }
}

/** Кадр: вызывается циклом экрана плеера. fx — пружины обложки, lv — уровни. */
export function liveFrame(fx, lv, dt) {
  const box = $('#now-cover');
  const t = curTrack();
  const url = t && t.cover ? picSrc(t.cover, bigPic()) : '';
  if (!url || !liveWanted() || dustBusy() || motionShown()) { liveOff(); return; }
  if ($('#now').classList.contains('morph')) return; // сначала обложка долетает, потом оживает
  if (!cv && !setup()) return;
  if (url !== key) { key = url; load(url); }
  const img = box.querySelector(':scope > img:not(.cv-old)');
  if (!ready || !img || !img.complete) { if (cv.isConnected) cv.remove(); return; }
  if (cv.parentNode !== box) { img.after(cv); grow = 0; }
  grow = Math.min(1, grow + Math.min(0.1, dt || 0.016) / 1.4);
  const g = grow * grow * (3 - 2 * grow);
  // Холст ложится ровно на картинку: у полароида и рамок вокруг неё есть поля.
  const w = img.offsetWidth, h = img.offsetHeight;
  if (!w) return;
  const place = `${img.offsetLeft},${img.offsetTop},${w},${h},${document.body.dataset.cover}`;
  if (cv._place !== place) {
    cv._place = place;
    Object.assign(cv.style, { left: `${img.offsetLeft}px`, top: `${img.offsetTop}px`, width: `${w}px`, height: `${h}px`, borderRadius: getComputedStyle(img).borderRadius });
    const k = Math.min(settings.quality === 'high' ? 2 : 1.25, devicePixelRatio || 1);
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  }
  const now = performance.now() / 1000, lvl = (lv && lv.level) || 0;
  const k = 1 - Math.pow(0.002, dt);
  const tx = tilt.mx * 0.75 + Math.sin(now * 0.55) * (0.32 + lvl * 0.5), ty = tilt.my * 0.6 + Math.cos(now * 0.43) * (0.26 + lvl * 0.4);
  tilt.x += (tx - tilt.x) * k; tilt.y += (ty - tilt.y) * k;
  const power = settings.livePower ?? 0.6;
  gl.viewport(0, 0, cv.width, cv.height);
  gl.useProgram(prog.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tImg); gl.uniform1i(prog.u('img'), 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tDep); gl.uniform1i(prog.u('dep'), 1);
  gl.uniform2f(prog.u('tilt'), tilt.x, tilt.y);
  // Обложка поворачивается целиком, поэтому слои внутри сдвигаются меньше: иначе картинка «отклеивается» от рамки.
  gl.uniform1f(prog.u('amp'), (0.008 + power * 0.022) * g);
  gl.uniform1f(prog.u('kick'), Math.max(-0.05, Math.min(0.22, fx.kick * 1.5)) * (0.4 + power) * g);
  gl.uniform1f(prog.u('flash'), fx.flash);
  const a = hexToRgb((S.theme && S.theme.accent) || '#7c5cff');
  gl.uniform3f(prog.u('acc'), a[0] / 255, a[1] / 255, a[2] / 255);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

export function liveOff() { if (cv && cv.isConnected) cv.remove(); }
export const liveState = () => ({ ready, on: !!(cv && cv.isConnected), dead });
