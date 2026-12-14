// Видео (1.26): раздел «Видео» и экран просмотра.
// Картинку показывает видеоэлемент WebView2 без звука, звук играет звуковое ядро на Rust
// (EQ, AutoEQ, ночной режим, громкость R128), кадр подстраивается под часы ядра.
// Если ядро дорожку не читает (Opus в WebM) или скорость не 1× — звук идёт из самого видео.
// Свечение вокруг кадра — из цветов картинки, дорожки и субтитры с запоминанием языка,
// обложка из кадра, A–B, скорость, покадрово, перемотка с превью, главами и волной.

import { I } from './icons.js';
import { cueAt, langKey, pickAudio, pickSub } from './pure.js';
import { showMenu } from './dialogs.js';
import { LS, S, engine, saveSettings, settings, curTrack } from './state.js';
import { coverHtml, emptyHtml, viewHead } from './ui.js';
import { prepareNext } from './player.js';
import { $, LOCALE, TAURI, clamp, esc, fileSrc, fmt, invoke, plural, toast } from './util.js';

const V = {
  list: null, // найденные видео
  scanning: false,
  open: false,
  item: null,
  info: null,
  el: null, // <video>
  mode: 'web', // 'core' — звук из ядра, 'web' — из самого видео
  id: 0,
  ct: 0, ctAt: 0, cplaying: false, // часы ядра
  want: false, // пользователь хочет, чтобы играло
  rate: 1,
  a: null, b: null, // A–B
  audio: null, // выбранная звуковая дорожка
  sub: null, cues: [], cueAt: -1,
  chapters: [],
  wave: null,
  music: null, // что играло до видео
  raf: 0, glowAt: 0, accentAt: 0, saveAt: 0, idleT: 0, seeking: false, drag: null, stall: false,
  fs: false,
};
let vidSeq = 0;
/** Звук «впереди» картинки: ядро сообщает позицию отданных устройству сэмплов. */
const LATENCY = 0.05;
// Позиции, обложки и длительности видео. Читаются при первом обращении: модуль грузится
// внутри цикла импортов state.js, и LS в этот момент ещё не готов.
let storeObj = null;
const store = new Proxy({}, { get: (_, k) => {
  if (!storeObj) {
    storeObj = LS.get('videos', {}) || {};
    for (const x of ['pos', 'covers', 'dur']) if (!storeObj[x] || typeof storeObj[x] !== 'object') storeObj[x] = {};
  }
  return storeObj[k];
} });
let storeT = 0;
function saveStore() { clearTimeout(storeT); storeT = setTimeout(() => LS.set('videos', storeObj), 400); }

let dn = null;
function langName(l) {
  const k = langKey(l);
  if (!k) return '';
  try { dn = dn || new Intl.DisplayNames([LOCALE], { type: 'language' }); const n = dn.of(k); return n ? n[0].toUpperCase() + n.slice(1) : k; } catch { return k; }
}
const chText = (n) => (n >= 8 ? '7.1' : n >= 6 ? '5.1' : n === 1 ? 'моно' : n === 2 ? 'стерео' : n ? `${n} кан.` : '');

// ================= Раздел «Видео» =================

export const isVideoPath = (p) => /\.(mp4|m4v|mov|mkv)$/i.test(String(p));

export async function scanVideos(force = false) {
  if (V.scanning || (V.list && !force)) return;
  V.scanning = true;
  try {
    const list = await invoke('video_scan', { folders: settings.folders, excluded: settings.excluded || [] }).catch(() => null);
    V.list = Array.isArray(list) ? list : [];
  } finally { V.scanning = false; }
  if (S.view.name === 'video') renderVideos($('#content'));
}

function cardHtml(v) {
  const c = store.covers[v.path];
  const d = store.dur[v.path] || 0;
  const pos = store.pos[v.path] || 0;
  const pct = d && pos ? clamp(pos / d, 0, 1) * 100 : 0;
  return `<div class="card vcard" data-vid="${esc(v.path)}" title="${esc(v.path)}">
    <div class="card-art">${c ? coverHtml(c.p) : `<div class="ph">${I.film}</div>`}<button class="card-play">${I.play}</button>
      ${d ? `<span class="v-dur">${fmt(d)}</span>` : ''}${pct ? `<div class="v-prog"><div style="width:${pct.toFixed(1)}%"></div></div>` : ''}</div>
    <div class="card-title">${esc(v.name)}</div><div class="card-sub">${esc(String(v.folder).split(/[\\/]/).filter(Boolean).pop() || '')}${v.size ? ` · ${(v.size / 1073741824).toFixed(v.size > 1e10 ? 0 : 1)} ГБ` : ''}</div></div>`;
}

export function renderVideos(c) {
  if (!V.list) {
    c.innerHTML = viewHead({ title: 'Видео', noCover: true, actions: false }) + emptyHtml('film', 'Ищу видео…', 'Glow смотрит в папках медиатеки: MP4, MKV, MOV, WebM.');
    scanVideos();
    return;
  }
  const list = V.list;
  const extra = `<span class="spacer"></span><button class="btn" id="v-rescan">${I.refresh}Обновить</button>`;
  if (!list.length) {
    c.innerHTML = viewHead({ title: 'Видео', noCover: true, actions: false, extra })
      + emptyHtml('film', 'Видео не найдено', settings.folders.length ? 'Положи фильмы, клипы или концерты в папки медиатеки — Glow найдёт MP4, MKV, MOV и WebM.' : 'Сначала добавь папку в медиатеку в настройках.');
  } else {
    const cont = list.filter((v) => store.pos[v.path] > 0);
    const all = [...list].sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    c.innerHTML = viewHead({ title: 'Видео', metaText: plural(list.length, 'видео', 'видео', 'видео'), noCover: true, actions: false, extra })
      + (cont.length ? `<div class="overline v-sec">Продолжить просмотр</div><div class="grid vgrid">${cont.map(cardHtml).join('')}</div><div class="overline v-sec">Все видео</div>` : '')
      + `<div class="grid vgrid">${all.map(cardHtml).join('')}</div>`;
  }
  const rs = $('#v-rescan', c);
  if (rs) rs.onclick = () => { V.list = null; renderVideos(c); scanVideos(true); };
  for (const g of c.querySelectorAll('.vgrid')) {
    g.addEventListener('click', (e) => { const card = e.target.closest('[data-vid]'); if (card) openVideo(card.dataset.vid); });
    g.addEventListener('contextmenu', (e) => {
      const card = e.target.closest('[data-vid]');
      if (!card) return;
      e.preventDefault();
      const p = card.dataset.vid;
      showMenu(`<button class="mi" data-m="play">${I.play}Смотреть</button>
        ${store.pos[p] ? `<button class="mi" data-m="start">${I.refresh}Смотреть с начала</button>` : ''}
        <button class="mi" data-m="cover">${I.camera}Обновить обложку</button>
        <button class="mi" data-m="reveal">${I.folder}Показать в папке</button>`, e.clientX, e.clientY, (m) => {
        if (m === 'play') openVideo(p);
        else if (m === 'start') { delete store.pos[p]; saveStore(); openVideo(p); }
        else if (m === 'cover') { delete store.covers[p]; saveStore(); thumbQueue.unshift(p); pumpThumbs(); }
        else if (m === 'reveal') invoke('reveal', { path: p }).catch(() => {});
      });
    });
  }
  for (const v of list) if (!store.covers[v.path] && !thumbQueue.includes(v.path)) thumbQueue.push(v.path);
  pumpThumbs();
}

// ---------- Обложки из кадра в фоне ----------

const thumbQueue = [];
let thumbBusy = false;

/** Кадр видео → JPEG в кэш обложек. Возвращает путь или null. */
async function saveFrame(video, maxW) {
  const w = Math.min(maxW, video.videoWidth || maxW);
  const h = Math.round(w * (video.videoHeight || 9) / (video.videoWidth || 16));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  try { cv.getContext('2d').drawImage(video, 0, 0, w, h); } catch { return null; }
  const blob = await new Promise((r) => { try { cv.toBlob(r, 'image/jpeg', 0.86); } catch { r(null); } });
  if (!blob) return null;
  const data = [...new Uint8Array(await blob.arrayBuffer())];
  return invoke('save_cover_bytes', { data }).catch(() => null);
}

function seekOnce(v, t) {
  return new Promise((res) => {
    const done = () => { clearTimeout(to); v.removeEventListener('seeked', done); res(); };
    const to = setTimeout(done, 4000);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

async function pumpThumbs() {
  if (thumbBusy || !thumbQueue.length || !TAURI) return;
  thumbBusy = true;
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
  try {
    while (thumbQueue.length && S.view.name === 'video' && !V.open) {
      const path = thumbQueue.shift();
      if (store.covers[path]) continue;
      const ok = await new Promise((res) => {
        const to = setTimeout(() => res(false), 8000);
        v.onloadedmetadata = () => { clearTimeout(to); res(true); };
        v.onerror = () => { clearTimeout(to); res(false); };
        v.src = fileSrc(path);
      });
      if (!ok) { store.covers[path] = { p: null, auto: true }; continue; }
      const d = v.duration || 0;
      if (d && isFinite(d)) store.dur[path] = d;
      await seekOnce(v, d && isFinite(d) ? Math.min(d * 0.1, 90) : 5);
      const p = await saveFrame(v, 480);
      store.covers[path] = { p, auto: true };
      saveStore();
      const card = document.querySelector(`.vcard[data-vid="${CSS.escape(path)}"]`);
      if (card) card.outerHTML = cardHtml(V.list.find((x) => x.path === path) || { path, name: path, folder: '' });
    }
  } finally {
    v.removeAttribute('src'); v.load();
    thumbBusy = false;
  }
}

// ================= Экран просмотра =================

function screenHtml(item) {
  return `<section id="vid" class="vid" data-glow="${esc(settings.videoGlow)}" data-subsize="${esc(settings.videoSubSize)}">
    <canvas class="vid-glow" id="vid-glow" width="64" height="36" aria-hidden="true"></canvas>
    <div class="vid-stage" id="vid-stage">
      <video id="vid-v" crossorigin="anonymous" playsinline preload="auto"></video>
      <div class="vid-subs" id="vid-subs" aria-live="off" data-noi18n></div>
      <div class="vid-msg hidden" id="vid-msg"></div>
    </div>
    <div class="vid-top" data-tauri-drag-region>
      <button class="icon-btn" id="vid-close" title="Назад (Esc)">${I.down}</button>
      <div class="vid-title" data-tauri-drag-region><div class="body-strong" id="vid-name" data-noi18n>${esc(item.name)}</div><div class="caption" id="vid-chap" data-noi18n></div></div>
      <span class="vid-badge" id="vid-badge"></span>
    </div>
    <div class="vid-ctl" id="vid-ctl">
      <div class="vid-seek" id="vid-seek">
        <canvas class="vid-wave" id="vid-wave" width="1200" height="40"></canvas>
        <div class="vid-ab hidden" id="vid-ab"></div>
        <div class="vid-marks" id="vid-marks"></div>
        <div class="vid-fill" id="vid-fill"></div>
        <div class="vid-thumb" id="vid-thumb"></div>
        <div class="vid-prev hidden" id="vid-prev"><canvas id="vid-prev-c" width="192" height="108"></canvas><div class="vid-prev-t"><b id="vid-prev-time"></b><span id="vid-prev-chap" data-noi18n></span></div></div>
      </div>
      <div class="vid-row">
        <button class="play-btn" id="vid-play" title="Пауза (Пробел)">${I.play}</button>
        <button class="icon-btn" id="vid-b10" title="Назад на 10 с (J)">${I.back10}</button>
        <button class="icon-btn" id="vid-f10" title="Вперёд на 10 с (L)">${I.fwd10}</button>
        <button class="icon-btn" id="vid-fb" title="Кадр назад (,)">${I.frameBack}</button>
        <button class="icon-btn" id="vid-ff" title="Кадр вперёд (.)">${I.frameFwd}</button>
        <span class="time vid-time" id="vid-time">0:00 / 0:00</span>
        <span class="spacer"></span>
        <button class="chip vid-chip" id="vid-speed" title="Скорость ([ и ])">1×</button>
        <button class="icon-btn" id="vid-abbtn" title="Повтор A–B (A)">${I.ab}</button>
        <button class="icon-btn hidden" id="vid-chaps" title="Главы">${I.chapters}</button>
        <button class="icon-btn" id="vid-audio" title="Звуковая дорожка">${I.audioTrack}</button>
        <button class="icon-btn" id="vid-cc" title="Субтитры (C)">${I.cc}</button>
        <button class="icon-btn" id="vid-cover" title="Сделать этот кадр обложкой">${I.camera}</button>
        <button class="icon-btn" id="vid-glowbtn" title="Свечение вокруг кадра">${I.sun}</button>
        <button class="icon-btn" id="vid-fs" title="Во весь экран (F)">${I.fullscreen}</button>
      </div>
    </div>
  </section>`;
}

export async function openVideo(path) {
  if (!path) return;
  if (V.open) closeVideo(false);
  const item = (V.list || []).find((x) => x.path === path) || { path, name: String(path).split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), folder: '' };
  V.open = true; V.item = item; V.info = null; V.audio = null; V.sub = null; V.cues = []; V.cueAt = -1; V.chapters = [];
  V.a = V.b = null; V.rate = 1; V.wave = null; V.stall = false; V.want = false; V.mode = 'web'; V.id = 0; V.ct = 0; V.cplaying = false;
  // Музыка встаёт на паузу и вернётся на то же место после видео.
  const t = curTrack();
  V.music = t ? { track: t, at: engine.time, rust: engine.rust } : null;
  if (engine.playing) engine.pause();
  if (TAURI) invoke('audio_owner', { rust: false }).catch(() => {});
  document.body.insertAdjacentHTML('beforeend', screenHtml(item));
  document.body.classList.add('vid-open');
  const v = V.el = $('#vid-v');
  bindScreen();

  V.info = await invoke('video_info', { path }).catch(() => null);
  if (!V.open || V.item !== item) return;
  const info = V.info || { audio: [], subs: [], chapters: [], duration: 0, fps: 0 };
  V.chapters = info.chapters || [];
  $('#vid-chaps').classList.toggle('hidden', V.chapters.length < 2);
  V.audio = pickAudio(info.audio, settings.videoAudioLang);
  const start = (() => {
    const p = store.pos[path] || 0;
    const d = info.duration || store.dur[path] || 0;
    return p > 5 && (!d || p < d - 15) ? p : 0;
  })();
  if (start) toast(`Продолжаю с ${fmt(start)} — с начала: Home`, 3000);
  v.muted = true;
  v.src = fileSrc(path);
  await new Promise((res) => { v.addEventListener('loadedmetadata', res, { once: true }); v.addEventListener('error', res, { once: true }); });
  if (!V.open || V.el !== v) return;
  if (v.error) { showMsg('Этот формат картинки Glow пока не показывает. Поддержка всех форматов (AVI, HEVC и другие) — в одной из следующих версий.'); }
  if (v.duration && isFinite(v.duration)) { store.dur[path] = v.duration; saveStore(); }
  if (start) v.currentTime = start;
  await startAudio(start, true);
  if (!V.open || V.el !== v) return;
  const sub = pickSub(info.subs, settings.videoSubLang);
  if (sub) setSub(sub, false);
  loadWave();
  renderMarks();
  play();
  loop();
}

function showMsg(text) {
  const m = $('#vid-msg');
  if (!m) return;
  m.textContent = text;
  m.classList.toggle('hidden', !text);
}

/** Путь для ядра: «файл*id:поток» — выбранная звуковая дорожка. */
const corePath = () => (V.audio ? `${V.item.path}*${V.audio.id}:${V.audio.stream}` : V.item.path);

/** Звук из ядра; не вышло — из самого видео. */
async function startAudio(at, first = false) {
  const v = V.el;
  const useCore = V.rate === 1 && (await engine._ensure());
  if (!V.open || V.el !== v) return;
  if (useCore) {
    const id = 1e9 + ++vidSeq;
    V.id = id;
    const info = await invoke('audio_load', { id, path: corePath(), start: at, play: false, gain: 1, duration: V.info?.duration || 0 }).catch((e) => { console.warn('video audio', e); return null; });
    if (!V.open || V.el !== v || V.id !== id) return;
    if (info && typeof info === 'object') {
      // Медиакнопки и геймпад — через окно (оно двигает и картинку), повтор трека видео не касается.
      invoke('audio_owner', { rust: false }).catch(() => {});
      invoke('audio_set', { p: { looping: false } }).catch(() => {});
      V.mode = 'core'; V.ct = at; V.ctAt = performance.now(); V.cplaying = false;
      v.muted = true;
      badge(info.codec);
      return;
    }
    V.id = 0;
    if (first && V.audio && V.info?.audio?.length > 1) toast('Эту звуковую дорожку Glow не читает — звук из видео');
  }
  V.mode = 'web';
  v.muted = false;
  applyWebVolume();
  badge('');
}

function badge(codec) {
  const b = $('#vid-badge');
  if (!b) return;
  const a = V.audio;
  const parts = [];
  if (a) parts.push([langName(a.lang), a.codec || codec, chText(a.channels)].filter(Boolean).join(' · '));
  if (V.mode === 'web') parts.push('звук из видео');
  b.textContent = parts.join(' · ');
}

function applyWebVolume() {
  if (V.el && V.mode === 'web') { V.el.volume = settings.muted ? 0 : clamp(settings.volume, 0, 1) ** 2; V.el.playbackRate = V.rate; }
}

// ---------- Управление ----------

function clock() {
  if (V.mode !== 'core') return V.el ? V.el.currentTime : 0;
  return V.cplaying ? V.ct + (performance.now() - V.ctAt) / 1000 : V.ct;
}
const vtime = () => (V.mode === 'core' ? clock() : V.el?.currentTime || 0);
const vdur = () => (V.el && isFinite(V.el.duration) && V.el.duration > 0 ? V.el.duration : V.info?.duration || 0);

function play() {
  if (!V.el) return;
  V.want = true;
  if (V.mode === 'core') { invoke('audio_play').catch(() => {}); V.cplaying = true; V.ctAt = performance.now(); }
  V.el.play().catch(() => {});
  updatePlayBtn();
}
function pause() {
  if (!V.el) return;
  V.want = false;
  if (V.mode === 'core') { V.ct = clock(); V.cplaying = false; invoke('audio_pause').catch(() => {}); }
  V.el.pause();
  savePos();
  updatePlayBtn();
}
export const toggleVideo = () => (V.want ? pause() : play());

function seek(t, { exact = true } = {}) {
  if (!V.el) return;
  const d = vdur();
  t = clamp(t, 0, d ? d - 0.05 : t);
  if (V.mode === 'core') { V.ct = t; V.ctAt = performance.now(); invoke('audio_seek', { sec: t }).catch(() => {}); }
  V.el.currentTime = t;
  V.cueAt = -1;
  if (!exact) return;
  updateTime(t);
  drawGlow(true);
}

function frameStep(dir) {
  if (!V.el) return;
  if (V.want) pause();
  const fps = V.info?.fps > 1 ? V.info.fps : 25;
  seek(V.el.currentTime + dir / fps);
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
async function setSpeed(r) {
  r = clamp(r, 0.5, 3);
  if (r === V.rate || !V.el) return;
  const at = V.el.currentTime, was = V.want;
  const wasRate = V.rate;
  V.rate = r;
  V.el.preservesPitch = true;
  if (r !== 1 && V.mode === 'core') {
    // Скорость с сохранением высоты тона делает движок видео: звук на это время — из него.
    invoke('audio_pause').catch(() => {});
    V.id = 0; V.mode = 'web'; V.el.muted = false;
    if (wasRate === 1) toast(`Скорость ${r}× — звук без эквалайзера, вернётся на 1×`, 2600);
  } else if (r === 1 && V.mode === 'web') {
    await startAudio(at);
    if (V.mode === 'core') { V.el.playbackRate = 1; if (was) play(); }
  }
  if (V.mode === 'web') applyWebVolume();
  $('#vid-speed').textContent = `${String(r).replace('.', ',')}×`;
  badge('');
}

function cycleAB() {
  const t = V.el ? V.el.currentTime : 0;
  if (V.a === null) { V.a = t; toast(`A: ${fmt(t)} — нажми ещё раз в конце отрывка`, 1800); }
  else if (V.b === null) { if (t <= V.a + 0.3) { V.a = null; } else { V.b = t; toast(`Повтор ${fmt(V.a)} – ${fmt(V.b)}`, 1500); seek(V.a); } }
  else { V.a = V.b = null; toast('Повтор A–B выключен', 1200); }
  $('#vid-abbtn').classList.toggle('on', V.a !== null);
  renderAB();
}

async function chooseAudio(a) {
  if (!a || a === V.audio) return;
  V.audio = a;
  settings.videoAudioLang = langKey(a.lang) || settings.videoAudioLang;
  saveSettings();
  if (V.mode === 'core' || V.rate === 1) {
    const at = V.el.currentTime, was = V.want;
    if (V.mode === 'core') invoke('audio_pause').catch(() => {});
    V.el.pause();
    await startAudio(at);
    if (was) play();
  } else badge('');
}

async function setSub(s, remember = true) {
  V.sub = s; V.cues = []; V.cueAt = -1;
  $('#vid-subs').textContent = '';
  $('#vid-cc').classList.toggle('on', !!s);
  if (remember) { settings.videoSubLang = s ? (langKey(s.lang) || settings.videoSubLang || '') : 'off'; saveSettings(); }
  if (!s) return;
  const cues = await invoke('video_subs', { path: V.item.path, src: s.src }).catch(() => null);
  if (V.sub !== s) return;
  V.cues = Array.isArray(cues) ? cues : [];
  if (!V.cues.length) toast('В этих субтитрах нет текста (картинки PGS/VobSub Glow пока не показывает)');
}

function savePos() {
  if (!V.item || !V.el) return;
  const t = V.el.currentTime || 0, d = vdur();
  if (t > 5 && (!d || t < d - 15)) store.pos[V.item.path] = Math.round(t);
  else delete store.pos[V.item.path];
  saveStore();
}

async function coverFromFrame() {
  if (!V.el || !V.item) return;
  const p = await saveFrame(V.el, 1280);
  if (!p) { toast('Не удалось сохранить кадр'); return; }
  store.covers[V.item.path] = { p, auto: false };
  saveStore();
  toast('Кадр стал обложкой видео', 1600);
}

function toggleFs(force) {
  V.fs = force ?? !V.fs;
  document.body.classList.toggle('vid-fs', V.fs);
  if (TAURI) invoke('win_fullscreen', { on: V.fs }).catch(() => {});
}

function cycleGlow() {
  const order = ['strong', 'soft', 'off'];
  settings.videoGlow = order[(order.indexOf(settings.videoGlow) + 1) % order.length];
  saveSettings();
  $('#vid').dataset.glow = settings.videoGlow;
  toast({ strong: 'Свечение: яркое', soft: 'Свечение: мягкое', off: 'Свечение выключено' }[settings.videoGlow], 1200);
  drawGlow(true);
}

export function closeVideo(restore = true) {
  if (!V.open) return;
  savePos();
  cancelAnimationFrame(V.raf);
  if (V.fs) toggleFs(false);
  if (V.mode === 'core') invoke('audio_pause').catch(() => {});
  V.id = 0;
  if (V.el) { V.el.pause(); V.el.removeAttribute('src'); V.el.load(); }
  if (prevV) { prevV.removeAttribute('src'); prevV.load(); prevV = null; }
  $('#vid')?.remove();
  document.body.classList.remove('vid-open', 'vid-idle');
  V.open = false; V.el = null;
  const m = V.music;
  V.music = null;
  // Ядро сейчас держит звук видео — музыку загружаем обратно на то же место (на паузе).
  if (V.mode === 'core') invoke('audio_set', { p: { looping: !!engine.loop } }).catch(() => {});
  if (restore && m && m.rust && engine.rust && engine.track === m.track) { engine.load(m.track, { autoplay: false, startAt: m.at }); prepareNext(); }
  if (S.view.name === 'video') renderVideos($('#content'));
}

// ---------- Отрисовка ----------

function updatePlayBtn() {
  const b = $('#vid-play');
  if (b) { b.innerHTML = V.want ? I.pause : I.play; b.title = V.want ? 'Пауза (Пробел)' : 'Смотреть (Пробел)'; }
  $('#vid')?.classList.toggle('paused', !V.want);
}

function chapterAt(t) {
  let c = null;
  for (const ch of V.chapters) { if (ch.t <= t + 0.01) c = ch; else break; }
  return c;
}

function updateTime(t) {
  const d = vdur();
  const pct = d ? clamp(t / d, 0, 1) * 100 : 0;
  const fill = $('#vid-fill'), th = $('#vid-thumb');
  if (fill) fill.style.width = `${pct}%`;
  if (th) th.style.left = `${pct}%`;
  const tm = $('#vid-time');
  if (tm) tm.textContent = `${fmt(t)} / ${fmt(d)}`;
  const ch = chapterAt(t);
  const ce = $('#vid-chap');
  if (ce && ce._c !== ch) { ce._c = ch; ce.textContent = ch ? ch.title : ''; }
}

function renderMarks() {
  const host = $('#vid-marks');
  const d = vdur();
  if (!host || !d) return;
  host.innerHTML = V.chapters.filter((c) => c.t > 0.5).map((c) => `<i style="left:${(c.t / d * 100).toFixed(3)}%"></i>`).join('');
}

function renderAB() {
  const el = $('#vid-ab');
  const d = vdur();
  if (!el) return;
  if (V.a === null || !d) { el.classList.add('hidden'); return; }
  const b = V.b ?? (V.el ? V.el.currentTime : V.a);
  el.classList.remove('hidden');
  el.style.left = `${V.a / d * 100}%`;
  el.style.width = `${Math.max(0.2, (b - V.a) / d * 100)}%`;
}

async function loadWave() {
  if (V.mode !== 'core' || !TAURI) return;
  const item = V.item;
  const w = await invoke('audio_wave', { path: item.path }).catch(() => null);
  if (!V.open || V.item !== item || !w || !w.peaks) return;
  V.wave = w.peaks;
  drawWave();
}

function drawWave() {
  const cv = $('#vid-wave');
  if (!cv || !V.wave) return;
  const r = cv.getBoundingClientRect();
  cv.width = Math.max(200, Math.round(r.width * devicePixelRatio));
  cv.height = Math.round(r.height * devicePixelRatio);
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = 'rgba(255,255,255,.5)';
  const n = V.wave.length, bw = cv.width / n;
  for (let i = 0; i < n; i++) {
    const h = Math.max(1, (V.wave[i] / 255) * cv.height);
    g.fillRect(i * bw, (cv.height - h) / 2, Math.max(1, bw - 0.6), h);
  }
}

// Свечение: маленькая копия кадра, растянутая и размытая за картинкой (как подсветка телевизора).
let glowCtx = null;
function videoRect() {
  const st = $('#vid-stage'), v = V.el;
  if (!st || !v) return null;
  const W = st.clientWidth, H = st.clientHeight;
  const vw = v.videoWidth || 16, vh = v.videoHeight || 9;
  const k = Math.min(W / vw, H / vh);
  const w = vw * k, h = vh * k;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
function placeGlow() {
  const cv = $('#vid-glow'), r = videoRect();
  if (!cv || !r) return;
  cv.style.left = `${r.x}px`; cv.style.top = `${r.y}px`; cv.style.width = `${r.w}px`; cv.style.height = `${r.h}px`;
}
function drawGlow(force = false) {
  const v = V.el, cv = $('#vid-glow');
  if (!v || !cv || settings.videoGlow === 'off' || v.readyState < 2) return;
  glowCtx = glowCtx && glowCtx.canvas === cv ? glowCtx : cv.getContext('2d', { willReadFrequently: true });
  try {
    // Плавно: новый кадр поверх старого с прозрачностью — цвета перетекают, а не мигают.
    glowCtx.globalAlpha = force ? 1 : 0.35;
    glowCtx.drawImage(v, 0, 0, cv.width, cv.height);
  } catch { return; }
  const now = performance.now();
  if (force || now - V.accentAt > 600) {
    V.accentAt = now;
    try {
      const d = glowCtx.getImageData(0, 0, cv.width, cv.height).data;
      // Цвет краёв кадра → акцент кнопок и полосы перемотки.
      let r = 0, g = 0, b = 0, n = 0;
      const W = cv.width, H = cv.height;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (x > 3 && x < W - 4 && y > 3 && y < H - 4) continue;
        const i = (y * W + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
      }
      if (n) {
        const mx = Math.max(r, g, b) / n || 1;
        const boost = mx < 90 ? 90 / mx : 1; // тёмные сцены — акцент не гаснет совсем
        const c = [r, g, b].map((x) => Math.round(clamp(x / n * boost, 0, 255)));
        $('#vid')?.style.setProperty('--vid-rgb', c.join(' '));
      }
    } catch { /* холст без доступа к пикселям */ }
  }
}

// ---------- Превью кадра на полосе перемотки ----------

let prevV = null, prevBusy = false, prevWant = null;
function previewAt(t) {
  if (!V.item) return;
  if (!prevV) {
    prevV = document.createElement('video');
    prevV.muted = true; prevV.preload = 'auto'; prevV.crossOrigin = 'anonymous';
    prevV.src = fileSrc(V.item.path);
  }
  prevWant = t;
  if (prevBusy) return;
  const run = () => {
    if (prevWant === null || !prevV) { prevBusy = false; return; }
    const want = prevWant; prevWant = null; prevBusy = true;
    seekOnce(prevV, want).then(() => {
      const c = $('#vid-prev-c');
      if (c && prevV) { try { c.getContext('2d').drawImage(prevV, 0, 0, c.width, c.height); } catch { /* ещё не готово */ } }
      run();
    });
  };
  if (prevV.readyState >= 1) run();
  else { prevBusy = true; prevV.addEventListener('loadedmetadata', () => { prevBusy = false; previewAt(prevWant ?? t); }, { once: true }); }
}

// ---------- Цикл кадра ----------

function loop() {
  cancelAnimationFrame(V.raf);
  const tick = () => {
    if (!V.open || !V.el) return;
    V.raf = requestAnimationFrame(tick);
    const v = V.el, now = performance.now();
    // Картинка подстраивается под часы ядра: мелкий сдвиг — скоростью, большой — перемоткой.
    if (V.mode === 'core' && V.want && !v.paused && !v.seeking && !V.stall) {
      const drift = v.currentTime - (clock() - LATENCY);
      if (Math.abs(drift) > 0.35) { v.currentTime = Math.max(0, clock() - LATENCY + 0.05); v.playbackRate = 1; }
      else if (Math.abs(drift) > 0.03) v.playbackRate = clamp(1 - drift * 0.6, 0.92, 1.08);
      else if (v.playbackRate !== 1) v.playbackRate = 1;
    }
    if (V.mode === 'web') applyWebVolume();
    const t = V.drag ? V.drag.t : v.currentTime;
    if (!V.drag) updateTime(t);
    if (V.a !== null && V.b !== null && v.currentTime >= V.b) seek(V.a, { exact: false });
    if (V.a !== null && V.b === null) renderAB();
    // Субтитры.
    if (V.cues.length) {
      const txt = cueAt(V.cues, v.currentTime);
      const el = $('#vid-subs');
      if (el && el._t !== txt) { el._t = txt; el.textContent = txt; el.classList.toggle('on', !!txt); }
    }
    if (!v.paused && now - V.glowAt > 66) { V.glowAt = now; drawGlow(); }
    if (now - V.saveAt > 5000) { V.saveAt = now; if (V.want) savePos(); }
  };
  V.raf = requestAnimationFrame(tick);
}

// ---------- События экрана ----------

function bindScreen() {
  const root = $('#vid'), v = V.el;
  $('#vid-close').onclick = () => closeVideo();
  $('#vid-play').onclick = toggleVideo;
  $('#vid-b10').onclick = () => seek(vtime() - 10);
  $('#vid-f10').onclick = () => seek(vtime() + 10);
  $('#vid-fb').onclick = () => frameStep(-1);
  $('#vid-ff').onclick = () => frameStep(1);
  $('#vid-abbtn').onclick = cycleAB;
  $('#vid-cover').onclick = coverFromFrame;
  $('#vid-fs').onclick = () => toggleFs();
  $('#vid-glowbtn').onclick = cycleGlow;
  $('#vid-stage').onclick = (e) => { if (!e.target.closest('.vid-msg')) toggleVideo(); };
  $('#vid-stage').ondblclick = () => toggleFs();
  $('#vid-speed').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(SPEEDS.map((s) => `<button class="mi" data-m="${s}">${s === V.rate ? I.check : '<span class="mi-ico"></span>'}${String(s).replace('.', ',')}×</button>`).join(''), r.left, r.top - 8 - SPEEDS.length * 34, (m) => setSpeed(+m));
  };
  $('#vid-audio').onclick = (e) => {
    const list = V.info?.audio || [];
    const r = e.currentTarget.getBoundingClientRect();
    if (!list.length) { toast('В этом видео одна звуковая дорожка'); return; }
    showMenu(list.map((a, i) => `<button class="mi" data-m="${i}">${a === V.audio ? I.check : '<span class="mi-ico"></span>'}<span class="grow">${esc([langName(a.lang) || `Дорожка ${i + 1}`, a.name].filter(Boolean).join(' — '))}</span><span class="caption">${esc([a.codec, chText(a.channels)].filter(Boolean).join(' '))}</span></button>`).join(''),
      r.left, r.top - 8 - list.length * 34, (m) => chooseAudio(list[+m]));
  };
  $('#vid-cc').onclick = (e) => {
    const list = V.info?.subs || [];
    const r = e.currentTarget.getBoundingClientRect();
    const size = `<div class="mi-sep"></div><div class="mi-row">Размер ${['s', 'm', 'l'].map((k) => `<button class="chip${settings.videoSubSize === k ? ' on' : ''}" data-m="size:${k}">${{ s: 'S', m: 'M', l: 'L' }[k]}</button>`).join('')}</div>`;
    showMenu(`<button class="mi" data-m="off">${V.sub ? '<span class="mi-ico"></span>' : I.check}Выключены</button>`
      + list.map((s, i) => `<button class="mi" data-m="${i}">${s === V.sub ? I.check : '<span class="mi-ico"></span>'}<span class="grow">${esc([langName(s.lang) || (s.src.startsWith('file:') ? s.name : `Субтитры ${i + 1}`), s.forced ? 'только надписи' : '', s.src.startsWith('file:') ? '' : s.name].filter(Boolean).join(' — '))}</span><span class="caption">${esc(s.codec)}</span></button>`).join('')
      + size, r.left, r.top - 60 - (list.length + 1) * 34, (m) => {
      if (m === 'off') setSub(null);
      else if (m.startsWith('size:')) { settings.videoSubSize = m.slice(5); saveSettings(); $('#vid').dataset.subsize = settings.videoSubSize; }
      else setSub(list[+m]);
    });
  };
  $('#vid-chaps').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const cur = chapterAt(vtime());
    showMenu(V.chapters.map((c, i) => `<button class="mi" data-m="${i}">${c === cur ? I.check : '<span class="mi-ico"></span>'}<span class="grow" data-noi18n>${esc(c.title || `Глава ${i + 1}`)}</span><span class="caption">${fmt(c.t)}</span></button>`).join(''),
      r.left, r.top - 8 - Math.min(V.chapters.length, 12) * 34, (m) => seek(V.chapters[+m].t));
  };

  // Полоса перемотки: превью кадра, главы, перетаскивание.
  const bar = $('#vid-seek'), pv = $('#vid-prev');
  const tAt = (x) => { const r = bar.getBoundingClientRect(); return clamp((x - r.left) / r.width, 0, 1) * vdur(); };
  const showPrev = (x) => {
    const r = bar.getBoundingClientRect();
    const t = tAt(x);
    pv.classList.remove('hidden');
    pv.style.left = `${clamp(x - r.left, 100, r.width - 100)}px`;
    $('#vid-prev-time').textContent = fmt(t);
    const ch = chapterAt(t);
    $('#vid-prev-chap').textContent = ch && V.chapters.length > 1 ? ch.title : '';
    previewAt(t);
    return t;
  };
  bar.addEventListener('pointermove', (e) => {
    const t = showPrev(e.clientX);
    if (V.drag) { V.drag.t = t; updateTime(t); }
  });
  bar.addEventListener('pointerleave', () => { if (!V.drag) pv.classList.add('hidden'); });
  bar.addEventListener('pointerdown', (e) => {
    bar.setPointerCapture(e.pointerId);
    V.drag = { t: showPrev(e.clientX) };
    updateTime(V.drag.t);
  });
  const end = (e) => {
    if (!V.drag) return;
    const t = V.drag.t;
    V.drag = null;
    pv.classList.add('hidden');
    try { bar.releasePointerCapture(e.pointerId); } catch { /* уже отпущен */ }
    seek(t);
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);

  // Элементы прячутся, пока видео играет и мышь не двигается.
  const wake = () => {
    document.body.classList.remove('vid-idle');
    clearTimeout(V.idleT);
    V.idleT = setTimeout(() => { if (V.want && !V.drag && !root.querySelector(':hover.vid-ctl, .vid-ctl:hover')) document.body.classList.add('vid-idle'); }, 2600);
  };
  root.addEventListener('pointermove', wake);
  wake();

  v.addEventListener('loadedmetadata', () => { placeGlow(); renderMarks(); renderAB(); });
  v.addEventListener('seeked', () => drawGlow(true));
  v.addEventListener('loadeddata', () => drawGlow(true));
  v.addEventListener('ended', () => { if (V.mode === 'web') { V.want = false; updatePlayBtn(); delete store.pos[V.item.path]; saveStore(); } });
  // Картинка не успевает (сетевой диск) — звук ждёт её.
  v.addEventListener('waiting', () => {
    if (V.mode === 'core' && V.want && !V.stall) { V.stall = true; V.ct = clock(); V.cplaying = false; invoke('audio_pause').catch(() => {}); }
  });
  v.addEventListener('playing', () => {
    if (V.stall) { V.stall = false; if (V.mode === 'core' && V.want) { seek(v.currentTime, { exact: false }); invoke('audio_play').catch(() => {}); V.cplaying = true; V.ctAt = performance.now(); } }
  });
  window.addEventListener('resize', onResize);
}

function onResize() {
  if (!V.open) { window.removeEventListener('resize', onResize); return; }
  placeGlow(); drawWave();
}

if (TAURI && TAURI.event) {
  TAURI.event.listen('audio-time', (e) => {
    const p = e.payload || {};
    if (!V.open || p.id !== V.id || !V.id) return;
    V.ct = p.t; V.ctAt = performance.now(); V.cplaying = !!p.playing && !V.stall;
  });
  TAURI.event.listen('audio-ended', (e) => {
    const p = e.payload || {};
    if (!V.open || p.id !== V.id || !V.id) return;
    V.want = false; V.cplaying = false;
    if (V.el) V.el.pause();
    if (V.item) { delete store.pos[V.item.path]; saveStore(); }
    updatePlayBtn();
  });
}

// ---------- Клавиши и медиакнопки ----------

/** Клавиши на экране видео. true — нажатие обработано. */
export function videoKey(e) {
  if (!V.open) return false;
  if (e.target.matches && e.target.matches('input, textarea, select')) return false;
  const k = e.code;
  switch (k) {
    case 'Escape': if (V.fs) toggleFs(false); else closeVideo(); break;
    case 'Space': case 'KeyK': e.preventDefault(); toggleVideo(); break;
    case 'ArrowRight': e.preventDefault(); seek(vtime() + (e.ctrlKey ? 60 : 5)); break;
    case 'ArrowLeft': e.preventDefault(); seek(vtime() - (e.ctrlKey ? 60 : 5)); break;
    case 'KeyL': seek(vtime() + 10); break;
    case 'KeyJ': seek(vtime() - 10); break;
    case 'Comma': frameStep(-1); break;
    case 'Period': frameStep(1); break;
    case 'BracketLeft': setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(V.rate) - 1)] ?? 1); break;
    case 'BracketRight': setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(V.rate) + 1)] ?? 1); break;
    case 'Backspace': setSpeed(1); break;
    case 'KeyA': cycleAB(); break;
    case 'KeyF': toggleFs(); break;
    case 'KeyC': {
      const list = V.info?.subs || [];
      if (!list.length) { toast('Субтитров нет'); break; }
      const i = V.sub ? list.indexOf(V.sub) : -1;
      const nx = i + 1 < list.length ? list[i + 1] : null;
      setSub(nx);
      toast(nx ? `Субтитры: ${langName(nx.lang) || nx.name}` : 'Субтитры выключены', 1200);
      break;
    }
    case 'Home': seek(0); break;
    case 'PageDown': { const n = V.chapters.find((c) => c.t > vtime() + 1); if (n) seek(n.t); break; }
    case 'PageUp': { const t = vtime(); const p = [...V.chapters].reverse().find((c) => c.t < t - 3); seek(p ? p.t : 0); break; }
    default: return false; // громкость и звук — обычные клавиши Glow
  }
  return true;
}

/** Медиакнопки, трей, геймпад, пока открыто видео. true — обработано. */
export function videoMedia(action) {
  if (!V.open) return false;
  switch (action) {
    case 'play': toggleVideo(); return true;
    case 'resume': play(); return true;
    case 'pause': case 'stop': pause(); return true;
    case 'next': seek(vtime() + 30); return true;
    case 'prev': seek(vtime() - 10); return true;
    default: return false;
  }
}

export const videoOpen = () => V.open;
