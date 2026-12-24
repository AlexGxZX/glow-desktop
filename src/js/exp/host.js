// Glow для ПК — exp/host.js (2.0): ведёт сцену «Экспериментального» стиля на экране плеера.
// Сцена рисует весь экран на одном холсте; здесь время, звук, мышь, обложка трека и кадры.
// Файл подгружается, только когда сцену открыли впервые; закрытая сцена память не занимает.

import { bkText } from '../bpmkey.js';
import { trackMenu, showMenu } from '../dialogs.js';
import { I } from '../icons.js';
import { cycleRepeat, next, nextIndex, prev, setVolume, toggleFav, togglePlay, toggleShuffle } from '../player.js';
import { directorAt } from '../pure.js';
import { mapNow, songTime } from '../songmap.js';
import { S, curTrack, engine, isFav, settings, track } from '../state.js';
import { $, esc, picSrc, toast } from '../util.js';
import { PX, clamp, cv, lerp, lg, max, min, mod, palette, pow, round, setPX, sign, sqrt } from './kit.js';
import { VV } from './tv.js';
import { TVS } from './tvsound.js';
import { G, H } from './world.js';

const LOAD = { notebook: () => import('./notebook.js'), graffiti: () => import('./graffiti.js'), kintsugi: () => import('./kintsugi.js'), vhs: () => import('./vhs.js') };
/** Точек на весь холст: «Качество графики» из настроек. */
const PIXELS = { low: 1.2e6, medium: 2.9e6, high: 5e6 };

let cvs = null, g2 = null, scene = null, st = null, raf = 0, last = 0, freeT = 0, req = 0, ro = null, clean = null;
let layers = {}, zones = [], anim = {}, drag = null, press = null;

// ---------- То, чем пользуются сцены ----------

/** Неподвижное хранится слоем и перерисовывается, только когда сменился ключ. */
G.layer = (name, w, h, key, fn) => {
  let l = layers[name];
  key = `${w}|${h}|${key}`;
  if (!l || l.key !== key) {
    if (l) l.width = 1;
    l = cv(w, h);
    l.key = key;
    fn(l.g, w, h);
    layers[name] = l;
  }
  return l;
};
G.drop = (n) => { if (layers[n]) { layers[n].width = 1; delete layers[n]; } };
G.dropLike = (pre, keep) => { for (const k in layers) if (k.startsWith(pre) && k !== keep) G.drop(k); };
const state = (n) => (anim[n] ??= { h: 0, p: 0, k: 0 });
/** Кнопка: зона нажатия плюс плавные h (наведение) и p (нажатие) 0…1. */
G.btn = (n, x, y, w, h) => { zones.push({ n, x, y, w, h }); return state(n); };
/** Полоса: map(x, y) → 0…1, без неё — слева направо. */
G.bar = (n, x, y, w, h, map) => { zones.push({ n, x, y, w, h, map: map || ((a) => (a - x) / w) }); return state(n); };
G.on = (n) => (n === 'shuf' ? G.shuf : n === 'rep' ? G.rep : n === 'like' ? isFav(G.tk.id) : n === 'play' ? G.playing : false);
G.queue = (n) => Array.from({ length: n }, (_, i) => track(mod(S.qi + i, max(1, S.queue.length)))).filter(Boolean).map((t, i) => (i ? trackOf(t, 96) : G.tk));

H.pause = () => { const on = engine.playing; if (on) engine.pause(); return on; };
H.resume = () => { if (!engine.playing) engine.play(); };
H.note = (s) => toast(s);

const over = () => {
  const { x, y } = G.ptr;
  for (let i = zones.length - 1; i >= 0; i--) { const z = zones[i]; if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z; }
  return null;
};

/**
 * Перемотка мышью: пока тянут, сцена показывает место, а песня играет дальше, как у обычной полосы Glow.
 * Плеер прыгает один раз, когда кнопку отпустили: перемотка на каждое движение рвала звук.
 * Своё видео на экране VHS листается сразу, но молча.
 */
function pull() {
  const v = drag.map(G.ptr.x, G.ptr.y);
  if (drag.n !== 'seek') { act(drag.n, v); return; }
  const first = G.scr === null;
  G.scr = clamp(v);
  if (VV.on()) { act('seek', v); if (first) VV.hush(); }
}
function scrub(done) {
  const v = G.scr;
  if (v === null) return;
  G.scr = null;
  if (VV.on()) VV.hush(); else if (done) act('seek', v);
}

function act(n, v) {
  if (n === 'vol') { setVolume(clamp(v)); G.vol = clamp(v); VV.hush(); return; }
  if (n === 'rep') { cycleRepeat(); G.rep = S.repeat !== 'off'; VV.hush(); return; }
  if (VV.on() && VV.act(n, v)) return;
  if (n === 'play') togglePlay();
  else if (n === 'next') next();
  else if (n === 'prev') prev();
  else if (n === 'shuf') toggleShuffle();
  else if (n === 'like') toggleFav(G.tk.id);
  else if (n === 'seek') engine.seek(clamp(v) * G.tk.dur);
  else if (n === 'tvs') TVS.toggle();
  else if (n === 'tvz' || n === 'tvo') VV.near();
  else if (n === 'tvk') VV.turn(v);
  else if (n.startsWith('scr')) VV.pick(+n[3]);
}

// ---------- Трек: обложка холстом, палитра, строки, волна ----------

const cache = new Map();
const sigOf = (t) => [t.path, t.cover, t.title, t.artist, t.album, t.year].join('|');

/** Обложки нет: цвет из названия и нота. */
function plain(t, n) {
  const c = cv(n, n, 1), g = c.g;
  let h = 7;
  for (const x of t.album || t.title || t.path) h = (h * 31 + x.charCodeAt(0)) % 360;
  g.fillStyle = lg(g, 0, 0, n, n, `hsl(${h} 58% 52%)`, `hsl(${(h + 48) % 360} 52% 24%)`);
  g.fillRect(0, 0, n, n);
  g.fillStyle = 'rgba(255,255,255,.82)';
  g.font = `600 ${round(n * 0.5)}px "Glow Inter",sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('♪', n / 2, n * 0.52);
  return c;
}

/** Данные трека для сцены; size — сторона обложки: 640 для играющего, 96 для стопки кассет. */
function trackOf(t, size) {
  const key = `${size}|${sigOf(t)}`;
  let k = cache.get(key);
  if (k) { cache.delete(key); cache.set(key, k); return k; }
  const year = String(t.year || '').slice(0, 4);
  k = {
    id: t.path, sig: sigOf(t), title: t.title || '', artist: t.artist || '', album: t.album || '', year, n: t.track_no || 1, dur: t.duration || 1,
    sub: [t.album, year].filter(Boolean).join(', '), tempo: bkText(t), lines: [], peaks: null, rev: 0, _c: {}, img: plain(t, size),
  };
  k.pal = palette(k);
  k.ready = !t.cover ? Promise.resolve() : new Promise((done) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const c = cv(size, size, 1), s = min(im.naturalWidth, im.naturalHeight);
        c.g.imageSmoothingQuality = 'high';
        c.g.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, size, size);
        const pal = palette({ img: c });
        Object.assign(k, { img: c, _c: {}, pal, rev: k.rev + 1 });
      } catch (e) { console.warn('scene cover', e); }
      done();
    };
    im.onerror = done;
    im.src = picSrc(t.cover, size > 200 ? 768 : 128);
  });
  cache.set(key, k);
  while (cache.size > 24) cache.delete(cache.keys().next().value);
  return k;
}

function peaksFor(k) {
  if (k.peaks || !engine.wave) return;
  engine.wave(k.id).then((w) => { if (w && w.peaks && w.peaks.length) { k.peaks = Array.from(w.peaks, (v) => v / 255); k.rev++; } });
}

let want = '';
/** Сменился трек: дождаться обложки (недолго) и передать сцене — смену она показывает сама. */
function follow() {
  const t = curTrack();
  if (!t) return;
  const sig = sigOf(t);
  if (sig === want) return;
  want = sig;
  const k = trackOf(t, 640);
  const go = () => {
    if (want !== sig || !scene) return;
    const o = G.tk, moved = o && o.id !== k.id;
    if (moved) snap();
    G.dir = S.qi < G.ti && !(G.ti === S.queue.length - 1 && !S.qi) ? -1 : 1;
    G.ti = S.qi;
    G.tk = k;
    G.pv = moved ? o : null;
    G.tc = moved ? 0 : 99;
    k.lines = [];
    lySrc = null;
    peaksFor(k);
    // Обложку следующего готовим заранее: смена не ждёт диск.
    const i = nextIndex(), nx = i >= 0 ? track(i) : null;
    if (nx) trackOf(nx, 640);
  };
  if (!G.tk) go(); else Promise.race([k.ready, new Promise((r) => setTimeout(r, 450))]).then(go);
}

/** Снимок уходящего кадра: тетрадь перелистывает его страницей. */
function snap() {
  if (!st) return;
  const c = (G.old ??= document.createElement('canvas'));
  c.width = cvs.width;
  c.height = cvs.height;
  c.getContext('2d').drawImage(cvs, 0, 0);
}

let lySrc = null;
function lyrics() {
  const L = S.lyrics && S.lyrics.synced && S.lyricsFor === G.tk.id ? S.lyrics : null;
  if (L !== lySrc) { lySrc = L; G.tk.lines = L ? L.lines.filter((l) => l.text).map((l) => [l.t, l.text]) : []; }
  const a = G.tk.lines;
  let i = -1;
  while (i + 1 < a.length && a[i + 1][0] <= G.time) i++;
  G.li = i;
  G.lineT = i >= 0 ? G.time - a[i][0] : 0;
  G.lineD = i >= 0 ? (a[i + 1]?.[0] ?? G.tk.dur) - a[i][0] : 0;
  // Проигрыш длиннее десяти секунд: строку убираем, она давно спета.
  G.line = i >= 0 && G.lineT < 10 ? a[i][1] : '';
}

// ---------- Звук и кадры ----------

let bAvg = 0, bPrev = 0;
const raw = new Float32Array(24);
function levels(dt) {
  if (G.playing) raw.set(engine.spectrum(24)); else raw.fill(0);
  const calm = settings.animations === false;
  for (let b = 0; b < 24; b++) { const v = raw[b], o = G.sp[b]; G.sp[b] = lerp(o, v, 1 - pow(v > o ? 1e-14 : 0.004, dt)); }
  const av = (a, z) => { let s = 0; for (let i = a; i < z; i++) s += raw[i]; return s / (z - a); };
  const to = (k, v) => { G[k] = lerp(G[k], v, 1 - pow(v > G[k] ? 1e-9 : 0.01, dt)); };
  const B = av(0, 5);
  to('bass', B);
  to('lvl', av(0, 24));
  bAvg = lerp(bAvg, B, 1 - pow(0.25, dt));
  const hit = !calm && G.playing && B - bPrev > 0.05 && B > bAvg * 1.12 && G.kick < 0.45;
  bPrev = lerp(bPrev, B, 1 - pow(1e-8, dt));
  G.kick = hit ? 1 : G.kick * pow(0.012, dt);
  const m = G.playing ? engine.meters() : { l: 0, r: 0 };
  to('L', m.l);
  to('R', m.r);
}

function step(dt) {
  G.dt = dt;
  G.t += dt;
  G.tc += dt;
  G.ts += dt;
  G.playing = engine.playing;
  // Песню включили клавишей или из трея, пока играло видео: видео уступает.
  if (VV.solo && G.playing) VV.mode(false, false);
  G.vol = settings.muted ? 0 : settings.volume;
  G.shuf = S.shuffle;
  G.rep = S.repeat !== 'off';
  G.tk.dur = engine.duration || G.tk.dur;
  G.time = G.scr === null ? clamp(songTime(), 0, G.tk.dur) : G.scr * G.tk.dur;
  G.p = G.time / G.tk.dur;
  levels(dt);
  lyrics();
  const map = mapNow();
  G.sec = map ? (/chorus|drop/.test(directorAt(map, G.time).k) ? 'C' : 'V') : G.lvl > 0.45 ? 'C' : 'V';
  G.ch = lerp(G.ch, G.sec === 'C' ? 1 : 0, 1 - pow(0.1, dt));
  const z = drag || over();
  for (const n in anim) {
    const a = anim[n], h = z && z.n === n && !(G.touch && !G.ptr.down) ? 1 : 0;
    a.h = lerp(a.h, h, 1 - pow(0.00002, dt));
    a.p = lerp(a.p, (h && G.ptr.down) || a.k > 0 ? 1 : 0, 1 - pow(1e-7, dt));
    a.k = max(0, a.k - dt);
  }
  const idle = performance.now() - G.ptr.t > 2600, on = VV.on() ? !VV.paused : G.playing;
  cvs.style.cursor = idle && on && !drag ? 'none' : !z ? 'default' : z.n !== 'tvz' ? 'pointer' : VV.zoom ? 'zoom-out' : 'zoom-in';
  $('#now').classList.toggle('exp-bar', !idle && G.ptr.y >= 0 && G.ptr.y < 130);
}

function render() {
  zones = [];
  g2.setTransform(PX, 0, 0, PX, 0, 0);
  g2.globalAlpha = 1;
  g2.globalCompositeOperation = 'source-over';
  g2.save();
  scene.draw(g2, G, st);
  g2.restore();
}

function loop(now) {
  raf = requestAnimationFrame(loop);
  // На паузе без мыши картинка стоит: хватает 20 кадров. Без анимаций и на низком качестве — 30.
  const rest = !G.playing && !VV.on() && G.tc > 4 && G.ts > 4 && !G.ptr.down && now - G.ptr.t > 2500;
  const gap = rest ? 48 : settings.animations === false || settings.quality === 'low' ? 30 : 0;
  if (now - last < gap) return;
  const dt = min(0.05, (now - last) / 1000);
  last = now;
  try { follow(); step(dt); render(); } catch (e) { fail(e); return; }
  $('#now').classList.add('exp-ready');
}

let onFail = () => {};
export const failed = (f) => { onFail = f; };
/** Сцена сломалась — обычный экран плеера важнее. */
function fail(e) {
  console.error('scene', e);
  cancelAnimationFrame(raf);
  onFail();
}

/** Сцена занимает экран и держит пропорции от 1,42 до 2,4. */
function fit() {
  const b = $('#now').getBoundingClientRect();
  if (!b.width || !b.height) return;
  let w = b.width, h = b.height;
  const a = clamp(w / h, 1.42, 2.4);
  if (w / h < a) h = w / a; else w = h * a;
  const d = min(devicePixelRatio || 1, 2.5, sqrt((PIXELS[settings.quality] || PIXELS.medium) / (w * h)));
  Object.assign(cvs.style, { width: `${w}px`, height: `${h}px` });
  cvs.width = round(w * d);
  cvs.height = round(h * d);
  G.W = (900 * w) / h;
  setPX(cvs.height / 900);
  reset();
}
function reset() {
  for (const k in layers) layers[k].width = 1;
  layers = {};
  anim = {};
  st = scene.make(G);
}

// ---------- Мышь и клавиши ----------

const point = (e) => {
  const b = cvs.getBoundingClientRect();
  Object.assign(G.ptr, { x: ((e.clientX - b.left) / b.width) * G.W, y: ((e.clientY - b.top) / b.height) * 900, t: performance.now() });
  G.touch = e.pointerType === 'touch';
};

function menu(e) {
  const t = curTrack();
  if (!t) return;
  if (H.id !== 'vhs') { trackMenu(e, t); return; }
  e.preventDefault();
  const list = VV.l.map((v, i) => `<button class="mi" data-m="v${i + 1}">${VV.ch === i + 1 ? I.check : I.clip}<span class="grow" data-noi18n>${esc(v.tk.title)}</span></button>`).join('');
  showMenu(`<button class="mi" data-m="add">${I.plus}Добавить видео…</button>${list ? `<div class="mi-sep"></div>${list}` : ''}
    ${VV.ch ? `<button class="mi" data-m="del">${I.trash}Убрать это видео с телевизора</button>` : ''}
    <div class="mi-sep"></div><button class="mi" data-m="track">${I.more}Меню трека</button>`, e.clientX, e.clientY, (m) => {
    if (m === 'add') VV.choose();
    else if (m === 'del') VV.drop1();
    else if (m === 'track') setTimeout(() => trackMenu(e, t));
    else { if (VV.ch !== +m.slice(1)) VV.set(+m.slice(1)); VV.keep(); }
  });
}

/** Клавиши, которые в сцене значат другое. Остальное решает общий обработчик Glow. */
function onKey(e) {
  if (H.id !== 'vhs' || e.target.matches('input, textarea, select') || !$('#menu').classList.contains('hidden') || $('.modal-back:not(.out)')) return;
  const k = e.code, solo = VV.on();
  if (k === 'Escape' && VV.zoom) VV.near(false);
  else if (k === 'KeyZ' && !e.ctrlKey && !e.altKey) VV.near();
  else if (solo && k === 'Space') act('play');
  else if (solo && k === 'ArrowRight') { if (e.ctrlKey) act('next'); else VV.seek(VV.cur().el.currentTime + 5); } else if (solo && k === 'ArrowLeft' && !e.altKey) { if (e.ctrlKey) act('prev'); else VV.seek(VV.cur().el.currentTime - 5); } else return;
  if (k === 'Space') state('play').k = 0.14;
  e.preventDefault();
  e.stopImmediatePropagation();
}

function bind() {
  const off = new AbortController(), on = (el, n, f, o = {}) => el.addEventListener(n, f, { ...o, signal: off.signal });
  on(cvs, 'pointerdown', (e) => {
    if (e.button) return;
    point(e);
    G.ptr.down = true;
    press = over();
    if (!press) return;
    cvs.setPointerCapture(e.pointerId);
    state(press.n).k = 0.12;
    if (press.map) { drag = press; pull(); }
  });
  on(cvs, 'pointermove', (e) => { point(e); if (drag && G.ptr.down) pull(); });
  on(cvs, 'pointerup', (e) => {
    if (!G.ptr.down) return;
    point(e);
    const z = over();
    if (drag?.n === 'tvk') VV.drop();
    if (drag?.n === 'seek') scrub(true);
    if (!drag && press && z && z.n === press.n) act(z.n);
    drag = press = null;
    G.ptr.down = false;
  });
  on(cvs, 'pointercancel', () => { scrub(false); drag = press = null; VV.letGo(); G.ptr.down = false; });
  on($('#now'), 'pointerleave', () => { if (!drag) G.ptr.x = G.ptr.y = -1; });
  // Над кнопками шапки координаты тоже нужны: по ним шапка остаётся на виду.
  on($('#now .now-top'), 'pointermove', (e) => { point(e); G.ptr.x = -1; });
  on(cvs, 'wheel', (e) => {
    e.preventDefault();
    point(e);
    const z = over(), now = performance.now();
    if (!z || !/^(tvk|scr)/.test(z.n)) { act('vol', G.vol - sign(e.deltaY) * 0.04); return; }
    if (now - (VV.w || 0) < 220) return;
    VV.w = now;
    VV.pick(clamp(VV.m + sign(e.deltaY), 0, 2));
  }, { passive: false });
  on(cvs, 'contextmenu', menu);
  on(document, 'keydown', onKey, { capture: true });
  ro = new ResizeObserver(() => { if (scene && st && H.live) fit(); });
  ro.observe($('#now'));
  const tv = setInterval(() => { if (H.id === 'vhs') VV.sync(); }, 400);
  return () => { off.abort(); ro.disconnect(); clearInterval(tv); };
}

// ---------- Открыть и закрыть ----------

export async function openScene(id) {
  clearTimeout(freeT);
  if (H.id === id && H.live) return;
  if (H.live) closeScene(true);
  const my = ++req, now = $('#now');
  H.id = id;
  H.live = true;
  const s = (await LOAD[id]()).default;
  await Promise.all([s.load(), ...s.fonts.map((f) => document.fonts.load(f, '\u0410\u0431ABC123').catch(() => 0))]);
  if (my !== req) return;
  cvs = $('#now-exp') || Object.assign(document.createElement('canvas'), { id: 'now-exp' });
  if (!cvs.isConnected) now.querySelector('.now-top').before(cvs);
  g2 = cvs.getContext('2d', { alpha: false });
  scene = s;
  G.tk = null;
  G.pv = null;
  G.ts = 0;
  G.tc = 99;
  Object.assign(G.ptr, { x: -1, y: -1, down: false, t: performance.now() });
  want = '';
  follow();
  if (!G.tk) { closeScene(true); return; }
  await Promise.race([trackOf(curTrack(), 640).ready, new Promise((r) => setTimeout(r, 500))]);
  if (my !== req) return;
  fit();
  clean = bind();
  if (id === 'vhs') { TVS.open(); VV.open(); }
  last = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
}

/** Закрыть. Картинки держим ещё минуту: вдруг экран плеера откроют снова. */
export function closeScene(now = false) {
  if (!H.live) return;
  req++;
  cancelAnimationFrame(raf);
  if (H.id === 'vhs' && scene) { VV.close(); H.live = false; TVS.close(); }
  H.live = false;
  clean?.();
  clean = null;
  for (const k in layers) layers[k].width = 1;
  layers = {};
  zones = [];
  st = null;
  if (cvs) { cvs.width = cvs.height = 1; cvs.remove(); }
  if (G.old) G.old.width = 1;
  $('#now').classList.remove('exp-ready', 'exp-bar');
  const s = scene;
  scene = null;
  clearTimeout(freeT);
  const free = () => { s?.free?.(); cache.clear(); };
  if (now) free(); else freeT = setTimeout(free, 60000);
}

/** Сцена перечитывает размер и качество. */
export const refit = () => { if (scene && st) fit(); };
/** Для тестов: что сцена видит сейчас и где её кнопки. */
export const sceneState = () => ({ G, VV, TVS, H, zones, at: (n) => { const z = zones.find((q) => q.n === n), b = cvs.getBoundingClientRect(); return z ? { x: b.left + ((z.x + z.w / 2) / G.W) * b.width, y: b.top + ((z.y + z.h / 2) / 900) * b.height } : null; } });
