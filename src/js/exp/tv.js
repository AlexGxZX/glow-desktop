// Glow для ПК — exp/tv.js (2.0): своё видео на телевизоре сцены VHS.
// Ручка «Канал» выбирает, что на экране: 0 — обложка, 1 — видео под песню, 2 — только видео.
// Файлы никуда не отправляются: Glow помнит пути и играет их с диска.

import { t as say } from '../i18n.js';
import { saveSettings, settings } from '../state.js';
import { fileSrc, invoke } from '../util.js';
import { PI, TAU, atan2, abs, clamp, lerp, lum, max, min, mix, mod, palette, round, sqrt } from './kit.js';
import { TVS } from './tvsound.js';
import { G, H } from './world.js';

export const VIDEO_EXTS = ['mp4', 'm4v', 'webm', 'mov', 'mkv'];
const nameOf = (p) => String(p).split(/[\\/]/).pop();
const paths = () => (Array.isArray(settings.tvVideos) ? settings.tvVideos : []);

export const VV = {
  l: [], // загруженные видео: { path, name, el, tk, ready, an, buf, lv }
  ch: 0, // что на экране: 0 — обложка, n — видео n
  last: 0,
  solo: false,
  paused: false,
  zoom: false,
  seen: 0,

  get m() { return VV.solo ? 2 : VV.ch ? 1 : 0; },
  /** Есть ли что показывать: сохранённые видео ещё могут быть не открыты. */
  get any() { return paths().length > 0; },

  /** Подъехать к экрану и обратно. */
  near(on = !VV.zoom) { VV.zoom = on; G.ptr.t = performance.now(); },

  /** Сцена открылась: видео под песню включаем снова, «Только видео» само не начинается. */
  open() { if (settings.tvMode && VV.any) VV.pick(1); },

  /** Сцена закрылась: песня возвращается, файлы отпускаем. */
  close() {
    const m = VV.m;
    VV.mode(false);
    settings.tvMode = m ? 1 : 0;
    for (const v of VV.l) { v.el.pause(); v.el.removeAttribute('src'); v.el.load(); }
    Object.assign(VV, { l: [], ch: 0, last: 0, zoom: false, g: null, tm: undefined, ta: undefined, pv: null, col: null });
  },

  /** Выбрать режим. Видео ещё нет — сначала спросим файл. */
  async pick(m) {
    VV.t = performance.now();
    if (m && !VV.any) { await VV.choose(m); return; }
    if (m && !VV.l.length) { VV.load(paths(), m); return; }
    if (m === VV.m) return;
    if (m === 2) VV.mode(true);
    else { VV.mode(false); VV.set(m ? VV.ch || VV.last || 1 : 0); }
    VV.keep();
  },
  keep() { settings.tvMode = VV.m ? 1 : 0; saveSettings(); },

  /** Окно выбора файла; новое видео сразу на экране. */
  async choose(m = VV.m || 2) {
    if (VV.asking) return;
    VV.asking = true;
    const p = await invoke('pick_file', { exts: VIDEO_EXTS, label: say('Видео') }).catch(() => null);
    VV.asking = false;
    if (!p || !H.live) return;
    if (!VV.l.length) VV.load(paths().filter((x) => x !== p));
    if (!paths().includes(p)) settings.tvVideos = [...paths(), p];
    saveSettings();
    if (!VV.l.some((v) => v.path === p)) VV.load([p], m);
    else { VV.set(VV.l.findIndex((v) => v.path === p) + 1); VV.pick(m); }
  },

  /** Убрать видео с телевизора; сам файл остаётся на диске. */
  drop1(v = VV.l[VV.ch - 1]) {
    const k = VV.l.indexOf(v);
    if (k < 0) return;
    v.el.pause(); v.el.removeAttribute('src'); v.el.load();
    VV.l.splice(k, 1);
    settings.tvVideos = paths().filter((p) => p !== v.path);
    if (VV.ch > k + 1) VV.ch--;
    else if (VV.ch === k + 1) {
      if (VV.l.length) { VV.ch = 0; VV.set(min(k + 1, VV.l.length)); } else { VV.mode(false); VV.ch = 0; }
    }
    VV.last = min(VV.last, VV.l.length);
    VV.keep();
  },

  /** Открыть файлы; m — режим, который включить, когда первый из них загрузится. */
  load(list, m = 0) {
    list.forEach((path, i) => {
      const e = document.createElement('video'), n = VV.l.length + 1, name = nameOf(path);
      const v = { path, name, el: e, tk: { id: `vid:${path}`, title: name.replace(/\.\w+$/, ''), artist: say('Своё видео'), sub: '', n, rev: 0, dur: 0, lines: [], _c: {} } };
      Object.assign(e, { crossOrigin: 'anonymous', muted: true, loop: true, playsInline: true, preload: i ? 'metadata' : 'auto' });
      e.addEventListener('loadeddata', () => {
        if (v.ready || !VV.l.includes(v)) return;
        v.tk.dur = Number.isFinite(e.duration) ? e.duration : 0;
        VV.thumb(v);
        v.ready = true;
        if (m && !i) { if (VV.l[VV.ch - 1] !== v) VV.set(VV.l.indexOf(v) + 1); VV.pick(m); }
      });
      e.addEventListener('ended', () => { if (VV.on() && VV.cur() === v) VV.set(VV.ch + 1); });
      e.addEventListener('error', () => {
        if (!VV.l.includes(v) || !e.getAttribute('src')) return;
        H.note(`${say('Не получилось открыть видео')}: ${name}`);
        VV.drop1(v);
      });
      e.src = fileSrc(path);
      VV.l.push(v);
    });
  },

  cur() { const v = VV.l[VV.ch - 1]; return v && v.ready ? v : null; },
  set(c) {
    const n = VV.l.length, o = VV.l[VV.ch - 1];
    if (VV.solo && n) c = mod(c - 1, n) + 1;
    VV.dir = c < VV.ch ? -1 : 1;
    VV.ch = mod(c, n + 1);
    if (VV.ch) VV.last = VV.ch;
    VV.t = VV.osd = performance.now();
    const v = VV.l[VV.ch - 1];
    if (v) v.el.preload = 'auto';
    VV.pv = o && o !== v && o.ready ? o.tk : null;
    if (VV.solo && v && o !== v) v.el.currentTime = 0;
    VV.hush();
  },

  // ---------- Ручка «Канал»: щелчок — следующее положение, можно провернуть мышью ----------

  turn([x, y]) {
    const a = atan2(y, x);
    if (!VV.g) { VV.g = { a, s: 0, m: VV.m }; return; }
    VV.g.s += mod(a - VV.g.a + PI, TAU) - PI;
    VV.g.a = a;
    if (abs(VV.g.s) < 0.15 && VV.tm === undefined) return;
    const v = clamp(VV.g.m + VV.g.s / (PI / 2), -0.2, 2.2);
    VV.ta = PI + (v * PI) / 2;
    VV.tm = clamp(round(v), 0, 2);
  },
  drop() {
    const m = VV.tm ?? (VV.m + 1) % 3;
    VV.letGo();
    VV.pick(m);
  },
  letGo() { VV.g = null; VV.tm = VV.ta = undefined; },

  // ---------- «Только видео»: песня молчит, магнитофон управляет видео ----------

  on() { return VV.solo && !!VV.cur() && H.id === 'vhs' && H.live; },
  /** resume = false — песню уже включили иначе, трогать её не надо. */
  mode(on, resume = true) {
    if (on === VV.solo || (on && !VV.l.length)) return;
    VV.solo = on;
    VV.paused = false;
    if (on) { VV.was = H.pause(); VV.set(VV.ch || VV.last || 1); } else { VV.hush(); if (VV.was && resume) H.resume(); }
    VV.sync();
  },
  /** Звук есть только у видео на экране и только в своём режиме. */
  hush() {
    for (const v of VV.l) {
      const mute = G.scr !== null || !(VV.solo && v === VV.l[VV.ch - 1]);
      v.el.muted = mute;
      v.el.volume = G.vol * G.vol;
      v.el.loop = !VV.solo || G.rep || VV.l.length === 1;
      if (!mute && !v.an) TVS.plug(v);
    }
  },
  seek(s) { VV.cur().el.currentTime = clamp(s, 0, max(0, VV.dur() - 0.05)); VV.osd = performance.now(); },
  dur() { const d = VV.cur().el.duration; return Number.isFinite(d) && d > 0 ? d : 1; },
  /** Кнопки магнитофона в «Только видео». true — нажатие обработано. */
  act(n, v) {
    if (n === 'play') { VV.paused = !VV.paused; VV.osd = performance.now(); VV.sync(); } else if (n === 'next') VV.set(VV.ch + 1);
    else if (n === 'prev') { if (VV.cur().el.currentTime > 4 || VV.l.length < 2) VV.seek(0); else VV.set(VV.ch - 1); } else if (n === 'seek') VV.seek(clamp(v) * VV.dur());
    else return n === 'shuf' || n === 'like';
    return true;
  },

  /** Сцена рисует то же самое, только вместо песни видит видео. */
  face(g) {
    if (!VV.on()) return g;
    const v = VV.cur(), e = v.el;
    let l = 0;
    if (!e.paused && v.an) {
      v.an.getFloatTimeDomainData(v.buf);
      for (const x of v.buf) l += x * x;
      l = clamp(sqrt(l / v.buf.length) * 3.2);
    }
    v.lv = l > (v.lv || 0) ? l : lerp(v.lv || 0, l, 0.12);
    return Object.assign(Object.create(g), {
      tk: v.tk, time: e.currentTime, p: clamp(e.currentTime / VV.dur()), playing: !VV.paused, line: '',
      lvl: v.lv, kick: 0, L: v.lv, R: v.lv * 0.94,
      tc: VV.pv ? (performance.now() - VV.t) / 1000 : 99, pv: VV.pv, dir: VV.dir, ti: `v${VV.ch}.${VV.l.filter((x) => x.ready).length}`, solo: true,
      on: (n) => (n === 'play' ? !VV.paused : n === 'rep' ? G.rep : false),
      queue: (n) => VV.l.map((_, i) => VV.l[(VV.ch - 1 + i) % VV.l.length]).filter((x) => x.ready).slice(0, n).map((x) => x.tk),
    });
  },

  /** Обложка кассеты из кадра видео. */
  thumb(v) {
    const e = v.el, c = document.createElement('canvas'), s = min(e.videoWidth, e.videoHeight) || 1;
    c.width = c.height = 480;
    c.getContext('2d').drawImage(e, (e.videoWidth - s) / 2, (e.videoHeight - s) / 2, s, s, 0, 0, 480, 480);
    v.tk.img = c;
    v.tk._c = {};
    v.tk.pal = palette(v.tk);
    v.tk.rev++;
  },

  /** Играет только то, что видно: другой канал, пауза песни или свёрнутое окно останавливают видео. */
  sync() {
    const c = VV.cur(), on = (VV.solo ? !VV.paused : G.playing) && H.live && !document.hidden && performance.now() - VV.seen < 900;
    for (const v of VV.l) {
      if (v === c && on) {
        // Первый кадр часто чёрный: обложку кассеты берём чуть позже.
        if (!v.th && v.el.currentTime > 1.5) { v.th = true; VV.thumb(v); }
        if (v.el.paused) v.el.play().catch(() => {});
      } else if (!v.el.paused) v.el.pause();
    }
  },

  /** Средний цвет кадра: им экран светит в комнату. */
  light(src) {
    const c = (VV.c ??= Object.assign(document.createElement('canvas'), { width: 8, height: 6 })), q = (VV.q ??= c.getContext('2d', { willReadFrequently: true }));
    q.drawImage(src, 0, 0, 8, 6);
    const d = q.getImageData(0, 0, 8, 6).data, a = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) a[k] += d[i + k] / 48;
    const m = max(...a, 1);
    VV.lum = lum(a);
    const b = a.map((x) => lerp((x * 230) / max(m, 60), 150, 0.18));
    VV.col = VV.col ? mix(VV.col, b, 0.45) : b;
  },
};
