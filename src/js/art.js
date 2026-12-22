// Glow для ПК — art.js (1.37): цвета играющей обложки для света и краски. Маленькая картинка 32×32,
// которая плавно перетекает от трека к треку, а у анимированной обложки меняется вместе с кадром.

import { S, curTrack, settings } from './state.js';
import { loadImg, square } from './glu.js';
import { hexToRgb, mix } from './theme.js';
import { picSrc } from './util.js';

const N = 32;
const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
export const art = { cv: mk(), ver: 0, px: null, on: false, get: null };
const cx = art.cv.getContext('2d', { willReadFrequently: true });
const goal = mk(), gx = goal.getContext('2d', { willReadFrequently: true });
let key = null, req = 0, timer = 0, left = 0;

/** Анимированная обложка отдаёт сюда свой кадр (motion.js). */
export function setArtSource(get) { art.get = get; if (get) run(2); else { key = null; refreshArt(); } }

function design(th) {
  const a = th.accent || '#7c5cff', b = /^#/.test(String(th.second)) ? th.second : mix(a, '#000000', 0.4);
  const g = gx.createLinearGradient(0, 0, N, N);
  g.addColorStop(0, mix(a, '#ffffff', 0.12)); g.addColorStop(0.5, a); g.addColorStop(1, b);
  gx.fillStyle = g; gx.fillRect(0, 0, N, N);
}

function put(src) {
  const th = S.theme || {};
  gx.globalAlpha = 1;
  // Строгий монохром остаётся чёрно-белым, мягкие светлые стили — приглушёнными.
  gx.filter = th.mono ? 'grayscale(1) contrast(1.2)' : `saturate(${th.soften ? 0.75 : 1.35})`;
  gx.drawImage(src, 0, 0, N, N);
  gx.filter = 'none';
}

export async function refreshArt() {
  const t = curTrack(), th = S.theme || {};
  const url = t && t.cover && settings.nowBg !== 'design' ? picSrc(t.cover, 128) : '';
  const k = `${url}|${url ? !!th.mono + (th.soften || '') : th.accent + th.second}`;
  if (k === key) return;
  key = k;
  const my = ++req;
  const im = url ? await loadImg(url) : null;
  if (my !== req) return;
  if (im) put(square(im, 64)); else design(th);
  run(art.ver ? 24 : 1);
}

function run(n) { left = Math.max(left, n); if (!timer) timer = setTimeout(step, 0); }

function step() {
  timer = 0;
  if (art.get && !document.hidden) { const f = art.get(); if (f) try { put(f); } catch { /* кадр ещё не готов */ } }
  cx.globalAlpha = left > 1 ? 0.16 : 1;
  cx.drawImage(goal, 0, 0);
  cx.globalAlpha = 1;
  try { art.px = cx.getImageData(0, 0, N, N).data; } catch { art.px = null; }
  art.ver++;
  art.on = true;
  left--;
  if (art.get) { left = 2; timer = setTimeout(step, 160); } else if (left > 0) timer = setTimeout(step, 45);
}

/** Цвет обложки у точки u, v (0…1), усреднённый по пятну 5×5. */
export function artAt(u, v) {
  if (!art.px) return hexToRgb((S.theme && S.theme.accent) || '#7c5cff');
  const x = Math.round(u * (N - 1)), y = Math.round(v * (N - 1));
  let r = 0, g = 0, b = 0, n = 0;
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
    const p = x + i, q = y + j;
    if (p < 0 || q < 0 || p >= N || q >= N) continue;
    const o = (q * N + p) * 4;
    r += art.px[o]; g += art.px[o + 1]; b += art.px[o + 2]; n++;
  }
  return [r / n, g / n, b / n];
}

/** Тёмная обложка светит слабее, но не гаснет: цвет поднимается до видимой яркости. */
export function lift([r, g, b], to = 190) {
  const m = Math.max(r, g, b, 1), k = Math.min(6, Math.max(1, to / m));
  return [Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k)];
}

/** Загрузить 32×32 в текстуру, если картинка сменилась. */
export function artTexture(gl, slot) {
  if (!slot.tex) {
    slot.tex = gl.createTexture(); slot.ver = -1;
    gl.bindTexture(gl.TEXTURE_2D, slot.tex);
    for (const [p, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
  }
  gl.bindTexture(gl.TEXTURE_2D, slot.tex);
  if (slot.ver !== art.ver) {
    slot.ver = art.ver;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art.cv);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}
