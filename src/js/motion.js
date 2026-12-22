// Glow для ПК — motion.js (1.37): анимированные обложки. Свой GIF или видео вместо картинки у трека или
// у всего альбома. Цикл без рывка: конец плавно растворяется в начале. Свет и краска берут цвета из кадра.

import { S, curTrack, engine, meta, saveMeta, settings } from './state.js';
import { setArtSource } from './art.js';
import { $, fileSrc, invoke, toast } from './util.js';

export const MOTION_VIDEO = /\.(mp4|m4v|mov|webm|mkv)$/i;
export const MOTION_FILE = /\.(gif|webp|mp4|m4v|mov|webm|mkv)$/i;
const M = { url: '', path: '', box: null, el: null, kill: null, raf: 0, req: 0, found: new Map() };
const FADE = 0.7;

const map = () => (meta.motion = meta.motion || {});
const albumKey = (t) => (t && t._album ? `al:${t._album}` : null);

/** Анимированная обложка трека: своя, альбома или файл cover.mp4/.webm/.gif в папке. */
export function motionOf(t) {
  if (!t) return null;
  const own = map()[t.path];
  if (own !== undefined) return own || null;
  const al = map()[albumKey(t)];
  if (al !== undefined) return al || null;
  return M.found.get(t.folder) || null;
}

async function look(t) {
  if (!t || !t.folder || t.ym || M.found.has(t.folder)) return;
  M.found.set(t.folder, null);
  const f = await invoke('motion_cover', { folder: t.folder }).catch(() => null);
  if (typeof f === 'string' && MOTION_FILE.test(f)) { M.found.set(t.folder, f); if (curTrack() === t) syncMotion(); }
}

/** Выбрать файл для трека или альбома. */
export async function pickMotion(t, album) {
  const f = await invoke('pick_motion').catch(() => null);
  if (typeof f !== 'string') return;
  const key = album ? albumKey(t) : t.path;
  if (!key) return;
  map()[key] = f;
  if (album) delete map()[t.path];
  saveMeta();
  syncMotion();
  toast(album ? 'Анимированная обложка поставлена всему альбому' : 'Анимированная обложка поставлена треку');
}

/** Убрать: вернётся обычная картинка (файл в папке тоже больше не показывается). */
export function dropMotion(t) {
  delete map()[t.path]; delete map()[albumKey(t)];
  if (motionOf(t)) map()[albumKey(t) || t.path] = '';
  saveMeta();
  syncMotion();
  toast('Вернулась обычная обложка');
}

function off() {
  cancelAnimationFrame(M.raf); M.raf = 0;
  if (M.kill) M.kill();
  if (M.el) M.el.remove();
  M.kill = M.el = null;
  if (M.url) setArtSource(null);
  M.url = ''; M.path = '';
}

// Видео: два плеера по очереди, второй проявляется поверх, когда первый подходит к концу.
function video(url) {
  const wrap = document.createElement('div');
  const vs = [0, 1].map(() => { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.disablePictureInPicture = true; v.src = url; wrap.appendChild(v); return v; });
  let cur = 0, fading = false, dead = false;
  vs[1].style.opacity = 0;
  vs[0].addEventListener('error', () => { if (!dead) fail(); });
  vs[0].addEventListener('loadeddata', () => wrap.classList.add('ready'));
  const tick = () => {
    if (dead) return;
    const v = vs[cur], w = vs[1 - cur], d = v.duration;
    if (!(d > 0)) return;
    const f = Math.min(FADE, d * 0.3), left = d - v.currentTime;
    if (!fading && left < f && !v.paused) { fading = true; w.currentTime = 0; w.play().catch(() => {}); wrap.appendChild(w); w.style.opacity = 0; }
    if (fading) {
      w.style.opacity = Math.max(0, Math.min(1, 1 - left / f)).toFixed(3);
      if (left <= 0.03 || v.ended) { w.style.opacity = 1; v.pause(); cur = 1 - cur; fading = false; }
    }
  };
  return { el: wrap, tick, frame: () => (vs[cur].readyState > 1 ? vs[cur] : null), play: (on) => { if (on) { vs[cur].play().catch(() => {}); if (fading) vs[1 - cur].play().catch(() => {}); } else vs.forEach((v) => v.pause()); }, kill() { dead = true; vs.forEach((v) => { v.pause(); v.removeAttribute('src'); v.load(); }); } };
}

// GIF: кадры разбирает ImageDecoder, последние смешиваются с первыми. Без него — обычная картинка.
function gif(url) {
  const cv = document.createElement('canvas'), cx = cv.getContext('2d');
  cv.width = cv.height = 16;
  let dead = false, dec = null, n = 0, i = 0, next = null, due = 0, busy = false, on = true, head = [], tail = 0, img = null;
  const wrap = document.createElement('div');
  wrap.appendChild(cv);
  const get = async (k) => { const r = await dec.decode({ frameIndex: k }); return { im: r.image, ms: Math.max(20, (r.image.duration || 1e5) / 1000) }; };
  (async () => {
    try {
      if (!window.ImageDecoder) throw new Error('no ImageDecoder');
      const res = await fetch(url), type = res.headers.get('content-type') || 'image/gif';
      dec = new ImageDecoder({ data: await res.arrayBuffer(), type });
      await dec.tracks.ready; await dec.completed;
      n = dec.tracks.selectedTrack.frameCount;
      const f = await get(0);
      if (dead) { f.im.close(); return; }
      const k = Math.min(1, 720 / Math.max(f.im.displayWidth, f.im.displayHeight));
      cv.width = Math.round(f.im.displayWidth * k); cv.height = Math.round(f.im.displayHeight * k);
      tail = n > 8 ? Math.min(8, Math.round(n * 0.25)) : 0;
      f.im.close();
      for (let j = 0; j < tail * 2 && !dead; j++) { const h = await get(j); head.push({ im: await createImageBitmap(h.im, { resizeWidth: cv.width, resizeHeight: cv.height }), ms: h.ms }); h.im.close(); }
      await pump();
      wrap.classList.add('ready');
    } catch (e) {
      if (dead) return;
      dec = null;
      img = new Image(); img.crossOrigin = 'anonymous'; img.onerror = () => { if (!dead) fail(); }; img.onload = () => wrap.classList.add('ready'); img.src = url;
      cv.replaceWith(img);
    }
  })();
  async function pump() {
    if (busy || dead || !dec || next) return;
    busy = true;
    try { next = i < head.length && i >= tail && looped ? { ...head[i], keep: true } : await get(i); } catch { next = null; }
    busy = false;
  }
  let looped = false;
  const tick = (now) => {
    if (dead || !on || !dec || now < due) return;
    if (!next) { pump(); return; }
    const f = next; next = null;
    cx.globalAlpha = 1; cx.drawImage(f.im, 0, 0, cv.width, cv.height);
    const z = i - (n - tail);
    if (tail && z >= 0) { cx.globalAlpha = (z + 1) / (tail + 1); cx.drawImage(head[z].im, 0, 0, cv.width, cv.height); cx.globalAlpha = 1; }
    if (!f.keep) f.im.close();
    due = Math.max(now - 60, due) + f.ms;
    if (++i >= n) { i = tail; looped = true; }
    if (n > 1) pump(); else due = Infinity;
  };
  return { el: wrap, tick, frame: () => (img ? (img.complete && img.naturalWidth ? img : null) : cv.width > 16 ? cv : null), play: (v) => { on = v; }, kill() { dead = true; head.forEach((h) => h.im.close()); if (next && !next.keep) next.im.close(); next = null; if (dec) dec.close(); } };
}

function fail() {
  const p = M.path;
  off();
  toast('Анимированная обложка не открылась: файл перемещён или его формат не поддерживается', 4500);
  M.bad = p;
}

/** Показать анимацию там, где обложка видна: на экране плеера или в нижней панели. */
export function syncMotion() {
  const t = curTrack();
  if (t) look(t);
  const p = settings.motionCovers !== false && settings.animations !== false && !S.mini && !document.body.classList.contains('vid-open') ? motionOf(t) : null;
  const url = p && p !== M.bad ? fileSrc(p) : '';
  if (!url) { off(); return; }
  const box = $(S.nowOpen ? '#now-cover' : '#pb-cover');
  if (url !== M.url) {
    off();
    M.url = url; M.path = p;
    const o = MOTION_VIDEO.test(p) ? video(url) : gif(url);
    M.o = o; M.el = o.el; M.kill = o.kill;
    o.el.className = 'cv-motion';
    setArtSource(o.frame);
  }
  if (M.el.parentNode !== box) box.appendChild(M.el);
  const im = box.querySelector('img');
  if (im) for (const [k, v] of [['--ml', im.offsetLeft], ['--mt', im.offsetTop], ['--mw', im.offsetWidth], ['--mh', im.offsetHeight]]) M.el.style.setProperty(k, v + 'px');
  M.o.play(engine.playing && !document.hidden);
  if (!M.raf) M.raf = requestAnimationFrame(loop);
}

function loop(now) {
  M.raf = 0;
  if (!M.o || !M.url) return;
  if (!document.hidden) M.o.tick(now);
  M.raf = requestAnimationFrame(loop);
}
export const motionShown = () => !!M.url && !!M.el && M.el.classList.contains('ready');
export const motionState = () => M;

export function initMotion() {
  const sync = () => { if (M.o && M.url) M.o.play(engine.playing && !document.hidden); };
  engine.addEventListener('statechange', sync);
  document.addEventListener('visibilitychange', sync);
}
