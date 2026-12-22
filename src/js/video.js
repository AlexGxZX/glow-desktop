// Видео (1.26): раздел «Видео» и экран просмотра.
// Картинку показывает видеоэлемент WebView2 без звука, звук играет звуковое ядро на Rust
// (EQ, AutoEQ, ночной режим, громкость R128), кадр подстраивается под часы ядра.
// Если ядро дорожку не читает (Opus в WebM) или скорость не 1× — звук идёт из самого видео.
// Свечение вокруг кадра — из цветов картинки, дорожки и субтитры с запоминанием языка,
// обложка из кадра, A–B, скорость, покадрово, перемотка с превью, главами и волной.
// 1.27: скорость тоже через ядро (растяжение без смены тона — EQ работает), «Чёткие диалоги»,
// «Только звук», картинка в картинке, вторая строка субтитров (перевод), открытка из кадра,
// концерт по главам → альбом (CUE), клип к треку, передача на телефон, правила Flow для видео.
// 1.31: что WebView2 не показывает (AVI, HEVC, WMV, MPEG…), рисует libmpv под страницей (mpv.js).

import { I } from './icons.js';
import { cueAt, findClip, langKey, mergeCues, pickAudio, pickSub, setlistCue } from './pure.js';
import { Upscaler, needUpscale } from './vupscale.js';
import { MPV_ONLY, MpvVideo, mpvAvailable, mpvThumb } from './mpv.js';
import { openModal } from './dialogs.js';
import { simulate } from './flowgraph.js';
import { showMenu } from './dialogs.js';
import { LS, S, engine, saveSettings, settings, curTrack } from './state.js';
import { coverHtml, emptyHtml, viewHead } from './ui.js';
import { makeSlider, setVolume, updateButtons } from './player.js';
import { scan } from './library.js';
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
  bg: false, // «Только звук»: экран спрятан, звук идёт
  pip: false, // маленькое окно поверх всех
  sub2: null, cues2: [], // вторая строка — перевод
  clip: false, // открыт как клип к треку: после него музыка продолжится с того же места
  standalone: '', // 1.27.1: открыт из Проводника — 'cold' (Glow запущен ради видео) или 'warm'
  jumpAt: 0, waitT: 0, // подстройка картинки: последняя перемотка кадра, ожидание кадров
  auto: null, // 1.28: автосубтитры {gen, from, to, busy, cues}
  up: null, upOn: false, upT: -1, upH: 0, upKey: '', // 1.28: улучшение картинки
};
/** Автосубтитры за сеанс: путь → фразы (повторно не распознаём). */
const autoCache = new Map();
let vidSeq = 0;
/** Звук «впереди» картинки: ядро сообщает позицию отданных устройству сэмплов. */
const LATENCY = 0.05;
// Позиции, обложки и длительности видео. Читаются при первом обращении: модуль грузится
// внутри цикла импортов state.js, и LS в этот момент ещё не готов.
let storeObj = null;
const store = new Proxy({}, { get: (_, k) => {
  if (!storeObj) {
    storeObj = LS.get('videos', {}) || {};
    for (const x of ['pos', 'covers', 'dur', 'handoff', 'fromPhone']) if (!storeObj[x] || typeof storeObj[x] !== 'object') storeObj[x] = {};
  }
  return storeObj[k];
} });
let storeT = 0;
function saveStore() { clearTimeout(storeT); storeT = setTimeout(() => LS.set('videos', storeObj), 400); }

let dn = null;
/** «Русский · DTS» — подпись звуковой дорожки для сообщений. */
function trackLabel(a) {
  return [langName(a.lang) || a.name, a.codec].filter(Boolean).join(' · ') || `№${(V.info?.audio || []).indexOf(a) + 1}`;
}

function langName(l) {
  const k = langKey(l);
  if (!k) return '';
  try { dn = dn || new Intl.DisplayNames([LOCALE], { type: 'language' }); const n = dn.of(k); return n ? n[0].toUpperCase() + n.slice(1) : k; } catch { return k; }
}
const chText = (n) => (n >= 8 ? '7.1' : n >= 6 ? '5.1' : n === 1 ? 'моно' : n === 2 ? 'стерео' : n ? `${n} кан.` : '');

// ================= Раздел «Видео» =================

export const isVideoPath = (p) => /\.(mp4|m4v|mov|mkv)$/i.test(String(p)) || MPV_ONLY.test(String(p));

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
  // 1.31: кадр mpv — снимком (его окно под страницей, в холст не нарисовать).
  const src = video.isMpv ? await video.snap() : video;
  if (!src) return null;
  try { cv.getContext('2d').drawImage(src, 0, 0, w, h); } catch { return null; }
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

function refreshCard(path) {
  const card = document.querySelector(`.vcard[data-vid="${CSS.escape(path)}"]`);
  if (card) card.outerHTML = cardHtml(V.list.find((x) => x.path === path) || { path, name: path, folder: '' });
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
      const ok = MPV_ONLY.test(path) ? false : await new Promise((res) => {
        const to = setTimeout(() => res(false), 8000);
        v.onloadedmetadata = () => { clearTimeout(to); res(true); };
        v.onerror = () => { clearTimeout(to); res(false); };
        v.src = fileSrc(path);
      });
      if (!ok) {
        // 1.31: WebView2 не открыл — кадр даёт mpv.
        const r = await mpvThumb(path);
        if (r?.duration > 0) store.dur[path] = r.duration;
        store.covers[path] = { p: r?.p || null, auto: true };
        saveStore();
        refreshCard(path);
        continue;
      }
      const d = v.duration || 0;
      if (d && isFinite(d)) store.dur[path] = d;
      await seekOnce(v, d && isFinite(d) ? Math.min(d * 0.1, 90) : 5);
      const p = await saveFrame(v, 480);
      store.covers[path] = { p, auto: true };
      saveStore();
      refreshCard(path);
    }
  } finally {
    v.removeAttribute('src'); v.load();
    thumbBusy = false;
  }
}

// ================= Экран просмотра =================

function screenHtml(item) {
  return `<section id="vid" class="vid" data-glow="${esc(settings.videoGlow)}" data-subsize="${esc(settings.videoSubSize)}" data-fit="${esc(settings.videoFit || 'contain')}">
    <canvas class="vid-glow" id="vid-glow" width="64" height="36" aria-hidden="true"></canvas>
    <div class="vid-stage" id="vid-stage">
      <video id="vid-v" crossorigin="anonymous" playsinline preload="auto"></video>
      <canvas class="vid-up" id="vid-up" aria-hidden="true"></canvas>
      <div class="vid-subs" id="vid-subs" aria-live="off" data-noi18n></div>
      <div class="vid-asr" id="vid-asr" aria-hidden="true"><span id="vid-asr-t"></span><div class="vid-asr-bar"><i id="vid-asr-i"></i></div></div>
      <div class="vid-msg hidden" id="vid-msg"></div>
    </div>
    <div class="vid-top" data-tauri-drag-region>
      <button class="icon-btn" id="vid-close" title="Назад (Esc)">${I.down}</button>
      <div class="vid-title" data-tauri-drag-region><div class="body-strong" id="vid-name" data-noi18n>${esc(item.name)}</div><div class="caption" id="vid-chap" data-noi18n></div></div>
      <span class="vid-badge" id="vid-badge"></span>
      <button class="icon-btn" id="vid-x" title="Закрыть видео (Esc)">${I.close}</button>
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
        <button class="icon-btn" id="vid-mute" title="Без звука (M)">${I.volume}</button>
        <div class="slider volume vid-vol" id="vid-vol" title="Громкость (↑ ↓, колесо мыши)"><div class="sl-fill"></div><div class="sl-thumb"></div></div>
        <span class="spacer"></span>
        <button class="chip vid-chip" id="vid-speed" title="Скорость ([ и ]) — звук без смены тона, эквалайзер работает">1×</button>
        <button class="icon-btn" id="vid-dialog" title="Чёткие диалоги (D)">${I.speech}</button>
        <button class="icon-btn" id="vid-abbtn" title="Повтор A–B (A)">${I.ab}</button>
        <button class="icon-btn hidden" id="vid-chaps" title="Главы">${I.chapters}</button>
        <button class="icon-btn" id="vid-audio" title="Звуковая дорожка">${I.audioTrack}</button>
        <button class="icon-btn" id="vid-cc" title="Субтитры (C)">${I.cc}</button>
        <button class="icon-btn" id="vid-cover" title="Сделать этот кадр обложкой">${I.camera}</button>
        <button class="icon-btn" id="vid-glowbtn" title="Свечение вокруг кадра">${I.sun}</button>
        <button class="icon-btn" id="vid-bgbtn" title="Только звук (B)">${I.headphones}</button>
        <button class="icon-btn" id="vid-pipbtn" title="Картинка в картинке (P)">${I.mini}</button>
        <button class="icon-btn" id="vid-fit" title="Масштаб: вписать / заполнить / растянуть (Z)">${I.expand}</button>
        <button class="icon-btn" id="vid-more" title="Ещё">${I.more}</button>
        <button class="icon-btn" id="vid-fs" title="Во весь экран (F)">${I.fullscreen}</button>
      </div>
    </div>
  </section>`;
}

export async function openVideo(path, { start: startAt = null, clip = false, standalone = '' } = {}) {
  if (!path) return;
  if (V.open) closeVideo(false);
  const item = (V.list || []).find((x) => x.path === path) || { path, name: String(path).split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), folder: '' };
  V.open = true; V.item = item; V.info = null; V.audio = null; V.sub = null; V.cues = []; V.cueAt = -1; V.chapters = [];
  V.a = V.b = null; V.rate = 1; V.wave = null; V.stall = false; V.want = false; V.mode = 'web'; V.id = 0; V.ct = 0; V.cplaying = false;
  V.bg = false; V.pip = false; V.sub2 = null; V.cues2 = []; V.clip = clip; V.standalone = standalone; V.jumpAt = 0; V.auto = null; V.up = null; V.upOn = false; V.upT = -1;
  if (store.fromPhone[path]) { delete store.fromPhone[path]; saveStore(); }
  // Музыка встаёт на паузу и вернётся на то же место после видео.
  const t = curTrack();
  V.music = t ? { track: t, at: engine.time, rust: engine.rust } : null;
  if (engine.playing) engine.pause();
  bindVcore();
  // Медиакнопки и геймпад — через окно (оно двигает и картинку), а не сразу в музыкальное ядро.
  if (TAURI) invoke('audio_owner', { rust: false }).catch(() => {});
  document.body.insertAdjacentHTML('beforeend', screenHtml(item));
  document.body.classList.add('vid-open');
  let v = V.el = $('#vid-v');
  bindScreen();

  V.info = await invoke('video_info', { path }).catch(() => null);
  if (!V.open || V.item !== item) return;
  const info = V.info || { audio: [], subs: [], chapters: [], duration: 0, fps: 0 };
  V.chapters = info.chapters || [];
  $('#vid-chaps').classList.toggle('hidden', V.chapters.length < 2);
  V.audio = pickAudio(info.audio, settings.videoAudioLang);
  const start = startAt !== null ? Math.max(0, startAt) : (() => {
    const p = store.pos[path] || 0;
    const d = info.duration || store.dur[path] || 0;
    return p > 5 && (!d || p < d - 15) ? p : 0;
  })();
  if (start && startAt === null) toast(`Продолжаю с ${fmt(start)} — с начала: Home`, 3000);
  // 1.31: AVI, WMV, MPEG и т. п. — сразу в mpv; остальное сначала пробует WebView2.
  let useMpv = MPV_ONLY.test(path);
  if (!useMpv) {
    v.muted = true;
    v.src = fileSrc(path);
    await new Promise((res) => { v.addEventListener('loadedmetadata', res, { once: true }); v.addEventListener('error', res, { once: true }); });
    if (!V.open || V.el !== v) return;
    // Не открылось, или открылся только звук (HEVC без расширения, старые кодеки в MKV).
    useMpv = !!v.error || !v.videoWidth;
  }
  if (useMpv) {
    if (await mpvAvailable()) {
      if (!V.open || V.el !== v) return;
      v = await openMpv(v, path, start);
      if (!v) return;
    } else if (v.error || MPV_ONLY.test(path)) {
      showMsg('Этот формат показывает движок mpv (libmpv-2.dll), а его нет рядом с Glow. Переустанови Glow 1.31 или положи libmpv-2.dll в папку «mpv» рядом с Glow.exe.');
    }
  } else if (start) v.currentTime = start;
  if (v.duration && isFinite(v.duration)) { store.dur[path] = v.duration; saveStore(); }
  await startAudio(start, true);
  if (!V.open || V.el !== v) return;
  const sub = pickSub(info.subs, settings.videoSubLang);
  if (sub) setSub(sub, false);
  else if (settings.videoAutoSubs && settings.videoSubLang !== 'off') startAuto(start, false);
  const sub2 = settings.videoSub2Lang ? (info.subs || []).find((x) => x !== sub && langKey(x.lang) === settings.videoSub2Lang) : null;
  if (sub2) setSub2(sub2, false);
  $('#vid-dialog')?.classList.toggle('on', !!settings.videoDialog);
  loadWave();
  renderMarks();
  play();
  loop();
  runFlow('VIDEO_START');
}

/** 1.31: картинку показывает mpv — окно под прозрачной страницей, <video> убираем. */
async function openMpv(old, path, start) {
  old.removeAttribute('src'); old.load(); old.remove();
  const m = new MpvVideo();
  V.el = m;
  document.body.classList.add('vid-mpv');
  bindMedia(m);
  const up = settings.videoUpscale !== 'off';
  const ok = await m.open(path, { start, opts: up ? [['scale', 'ewa_lanczossharp'], ['cscale', 'ewa_lanczossharp']] : [] });
  if (!V.open || V.el !== m) { m.close(); return null; }
  if (!ok) { showMsg(`Видео не открылось: ${m.error?.message || 'формат не поддерживается'}`); return m; }
  if (!V.info) V.info = { audio: [], subs: [], chapters: [], duration: 0, fps: 0 };
  if (!V.info.fps && m.fps) V.info.fps = m.fps;
  placeMpv();
  snapGlow(true);
  return m;
}

/** Где кадр mpv: сцена экрана видео и масштаб. */
function placeMpv() {
  const v = V.el, st = $('#vid-stage');
  if (!v?.isMpv || !st) return;
  v.place(st.getBoundingClientRect(), window.innerWidth, window.innerHeight, settings.videoFit || 'contain');
}

/** Свечение для mpv: снимок кадра раз в 5 с (дальше цвета перетекают в loop). */
function snapGlow(force = false) {
  const v = V.el;
  if (!v?.isMpv || settings.videoGlow === 'off' || V.bg || V.snapBusy) return;
  const now = performance.now();
  if (!force && now - (V.snapAt || 0) < 5000) return;
  V.snapAt = now; V.snapBusy = true;
  v.snap().then(() => { if (force || v.paused) drawGlow(true); }).catch(() => {}).finally(() => { V.snapBusy = false; });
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
  const useCore = await engine._ensure();
  if (!V.open || V.el !== v) return;
  if (useCore) {
    const id = 1e9 + ++vidSeq;
    V.id = id;
    // 1.28.2: у звука видео своё ядро (свой поток вывода) — музыка стоит на своём месте и его не перебьёт.
    // Скорость и «Чёткие диалоги» делает декодер — задаём до загрузки.
    await invoke('vaudio_set', { p: { tempo: V.rate, dialog: !!settings.videoDialog } }).catch(() => {});
    const load = () => invoke('vaudio_load', { id, path: corePath(), start: at, duration: V.info?.duration || 0 }).catch((e) => { console.warn('video audio', e); return null; });
    let info = await load();
    if (!V.open || V.el !== v || V.id !== id) return;
    // 1.28.7: выбранную дорожку ядро не читает (например, DTS или TrueHD) — пробуем остальные,
    // иначе звук уходил в <video>, который такие кодеки тоже не играет, и было тихо.
    if (!(info && typeof info === 'object') && V.audio && (V.info?.audio?.length || 0) > 1) {
      const bad = V.audio;
      for (const a of V.info.audio) {
        if (a === bad) continue;
        V.audio = a;
        info = await load();
        if (!V.open || V.el !== v || V.id !== id) return;
        if (info && typeof info === 'object') {
          toast(`Дорожку «${trackLabel(bad)}» Glow пока не читает — включил «${trackLabel(a)}»`, 5000);
          break;
        }
      }
      if (!(info && typeof info === 'object')) V.audio = bad;
    }
    if (info && typeof info === 'object') {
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
  if (V.el?.isMpv) parts.push(V.el.codec ? `${V.el.codec.split(/[\s(]/)[0]} · mpv` : 'mpv');
  if (V.upOn && V.el) parts.push(`улучшено ${V.el.videoHeight}p → ${V.upH}p`);
  if (V.auto) parts.push(V.auto.busy ? 'распознаю речь…' : 'автосубтитры');
  b.textContent = parts.join(' · ');
}

function applyWebVolume() {
  if (V.el && V.mode === 'web') { V.el.volume = settings.muted ? 0 : clamp(settings.volume, 0, 1) ** 2; V.el.playbackRate = V.rate; }
}

// ---------- Управление ----------

function clock() {
  if (V.mode !== 'core') return V.el ? V.el.currentTime : 0;
  return V.cplaying ? V.ct + (performance.now() - V.ctAt) / 1000 * V.rate : V.ct;
}
const vtime = () => (V.mode === 'core' ? clock() : V.el?.currentTime || 0);
const vdur = () => (V.el && isFinite(V.el.duration) && V.el.duration > 0 ? V.el.duration : V.info?.duration || 0);

function play() {
  if (!V.el) return;
  V.want = true;
  if (V.mode === 'core') { invoke('vaudio_play').catch(() => {}); V.cplaying = true; V.ctAt = performance.now(); }
  // «Только звук»: картинка стоит, видеокарта отдыхает (звук из видео — элемент играет дальше).
  if (!(V.bg && V.mode === 'core')) V.el.play().catch(() => {});
  updatePlayBtn();
}
function pause() {
  if (!V.el) return;
  V.want = false;
  if (V.mode === 'core') { V.ct = clock(); V.cplaying = false; invoke('vaudio_pause').catch(() => {}); }
  V.el.pause();
  savePos();
  updatePlayBtn();
}
export const toggleVideo = () => (V.want ? pause() : play());

function seek(t, { exact = true } = {}) {
  if (!V.el) return;
  const d = vdur();
  t = clamp(t, 0, d ? d - 0.05 : t);
  if (V.mode === 'core') { V.ct = t; V.ctAt = performance.now(); invoke('vaudio_seek', { sec: t }).catch(() => {}); }
  V.el.currentTime = t;
  V.cueAt = -1;
  if (V.auto && (t < V.auto.from - 1 || t > V.auto.to + 3)) runAuto(Math.max(0, t - 1));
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
  V.rate = r;
  V.el.preservesPitch = true;
  if (V.mode === 'core') {
    // 1.27: скорость без смены тона делает ядро — эквалайзер и ночной режим остаются.
    const at = clock();
    await invoke('vaudio_set', { p: { tempo: r } }).catch(() => {});
    restartCore(at);
    V.el.playbackRate = r;
  } else applyWebVolume();
  const b = $('#vid-speed');
  if (b) b.textContent = `${String(r).replace('.', ',')}×`;
}

/** Очередь ядра сделана со старыми настройками декодера — перематываем на то же место. */
function restartCore(at) {
  V.ct = at; V.ctAt = performance.now();
  invoke('vaudio_seek', { sec: at }).catch(() => {});
}

// ---------- «Чёткие диалоги» (1.27) ----------


async function toggleDialog() {
  settings.videoDialog = !settings.videoDialog;
  saveSettings();
  $('#vid-dialog')?.classList.toggle('on', !!settings.videoDialog);
  if (V.mode !== 'core') { toast('Звук сейчас из самого видео — «Чёткие диалоги» заработают, когда звук пойдёт через Glow', 3000); return; }
  toast(settings.videoDialog ? 'Чёткие диалоги: речь громче, взрывы тише' : 'Чёткие диалоги выключены', 1600);
  const at = clock();
  // Центр 5.1 громче, тылы тише + ночной компрессор; выключено — ночной режим из настроек.
  await invoke('vaudio_set', { p: { dialog: !!settings.videoDialog } }).catch(() => {});
  restartCore(at);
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
  const at = vtime(), was = V.want;
  if (V.mode === 'core') invoke('vaudio_pause').catch(() => {});
  V.el.pause();
  await startAudio(at);
  if (V.mode === 'web') V.el.currentTime = at;
  if (was) play();
}

async function setSub(s, remember = true) {
  stopAuto();
  V.sub = s; V.cues = []; V.cueAt = -1;
  const el = $('#vid-subs');
  el.textContent = ''; el._t = '';
  $('#vid-cc').classList.toggle('on', !!s);
  if (remember) { settings.videoSubLang = s ? (langKey(s.lang) || settings.videoSubLang || '') : 'off'; saveSettings(); }
  if (!s) return;
  const cues = await invoke('video_subs', { path: V.item.path, src: s.src }).catch(() => null);
  if (V.sub !== s) return;
  V.cues = Array.isArray(cues) ? cues : [];
  if (!V.cues.length) toast('В этих субтитрах нет текста (картинки PGS/VobSub Glow пока не показывает)');
}

/** Вторая строка субтитров — перевод (1.27): другой язык мельче под основной. */
async function setSub2(s, remember = true) {
  V.sub2 = s; V.cues2 = [];
  const el = $('#vid-subs');
  if (el) { el.textContent = ''; el._t = ''; }
  if (remember) { settings.videoSub2Lang = s ? (langKey(s.lang) || '') : ''; saveSettings(); }
  if (!s) return;
  const cues = await invoke('video_subs', { path: V.item.path, src: s.src }).catch(() => null);
  if (V.sub2 !== s) return;
  V.cues2 = Array.isArray(cues) ? cues : [];
}

function savePos() {
  if (!V.item || !V.el) return;
  const t = vtime() || 0, d = vdur();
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
  if (V.pip) setPip(false);
  $('#vid-pill')?.remove();
  stopAuto();
  const clipAt = vtime(), clipPlay = V.want;
  if (V.mode === 'core') invoke('vaudio_pause').catch(() => {});
  V.id = 0;
  if (V.el) { V.el.pause(); V.el.removeAttribute('src'); V.el.load(); }
  if (prevV) { prevV.removeAttribute('src'); prevV.load(); prevV = null; }
  $('#vid')?.remove();
  document.body.classList.remove('vid-open', 'vid-idle', 'vid-bg', 'vid-pip', 'vid-mpv');
  V.open = false; V.el = null; V.bg = false;
  const m = V.music;
  V.music = null;
  // 1.28.2: у звука видео своё ядро — закрываем его; музыка всё это время стояла на своём месте.
  if (TAURI) {
    invoke('vaudio_close').catch(() => {});
    invoke('audio_owner', { rust: engine.rust && !!engine.track }).catch(() => {});
  }
  const sa = V.standalone;
  V.standalone = '';
  if (restore && V.clip && m && engine.track === m.track) {
    // Клип к треку: песня продолжается с того места, где закончился клип.
    engine.seek(Math.min(clipAt, Math.max(0, (m.track.duration || clipAt) - 1)));
    if (clipPlay) engine.play();
  }
  V.clip = false;
  // 1.27.1: видео из Проводника — отдельный плеер. Glow запустился ради него — закрываем окно
  // (или прячем в трей, как настроено); Glow уже был открыт — сворачиваем, музыку не трогаем.
  if (restore && sa && TAURI) { invoke(sa === 'cold' ? 'win_close' : 'win_minimize').catch(() => {}); return; }
  if (S.view.name === 'video') renderVideos($('#content'));
}

// ---------- Отрисовка ----------

function updatePlayBtn() {
  const b = $('#vid-play');
  if (b) { b.innerHTML = V.want ? I.pause : I.play; b.title = V.want ? 'Пауза (Пробел)' : 'Смотреть (Пробел)'; }
  $('#vid')?.classList.toggle('paused', !V.want);
  const pb = $('#vid-pill-play');
  if (pb) pb.innerHTML = V.want ? I.pause : I.play;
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
let glowCtx = null, accCtx = null;
function videoRect() {
  const st = $('#vid-stage'), v = V.el;
  if (!st || !v) return null;
  const W = st.clientWidth, H = st.clientHeight;
  const vw = v.videoWidth || 16, vh = v.videoHeight || 9;
  const fit = settings.videoFit || 'contain';
  if (fit === 'fill') return { x: 0, y: 0, w: W, h: H };
  const k = fit === 'cover' ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh);
  const w = vw * k, h = vh * k;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
function placeGlow() {
  const cv = $('#vid-glow'), r = videoRect();
  if (!cv || !r) return;
  cv.style.left = `${r.x}px`; cv.style.top = `${r.y}px`; cv.style.width = `${r.w}px`; cv.style.height = `${r.h}px`;
}
function drawGlow(force = false) {
  const cv = $('#vid-glow');
  // 1.31: у mpv рисуем из последнего снимка кадра.
  const v = V.el?.isMpv ? V.el.bitmap : V.el;
  if (!v || !cv || settings.videoGlow === 'off' || (!V.el.isMpv && v.readyState < 2)) return;
  // 1.27.1: холст свечения остаётся на видеокарте; цвета краёв читаются из крошечной копии раз в секунду.
  glowCtx = glowCtx && glowCtx.canvas === cv ? glowCtx : cv.getContext('2d');
  try {
    // Плавно: новый кадр поверх старого с прозрачностью — цвета перетекают, а не мигают.
    glowCtx.globalAlpha = force ? 1 : 0.35;
    glowCtx.drawImage(v, 0, 0, cv.width, cv.height);
  } catch { return; }
  const now = performance.now();
  if (force || now - V.accentAt > 1000) {
    V.accentAt = now;
    try {
      accCtx = accCtx || Object.assign(document.createElement('canvas'), { width: 16, height: 9 }).getContext('2d', { willReadFrequently: true });
      accCtx.drawImage(v, 0, 0, 16, 9);
      const d = accCtx.getImageData(0, 0, 16, 9).data;
      // Цвет краёв кадра → акцент кнопок и полосы перемотки.
      let r = 0, g = 0, b = 0, n = 0;
      const W = 16, H = 9;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (x > 1 && x < W - 2 && y > 1 && y < H - 2) continue;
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
  if (!V.item || V.el?.isMpv) return; // 1.31: mpv — превью без кадра, только время и глава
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
    if (V.mode === 'core' && V.want && !V.bg && !v.paused && !v.seeking && !V.stall) {
      // 1.27.1: звук главный и никогда не ждёт картинку. Отстала — догоняет скоростью до +25 %,
      // перематывается не чаще раза в 3 с (частые перемотки сами вызывали отставание).
      const lat = LATENCY * V.rate;
      const drift = v.currentTime - (clock() - lat);
      if (Math.abs(drift) > 1.2 * Math.max(1, V.rate) && now - V.jumpAt > 3000) { V.jumpAt = now; v.currentTime = Math.max(0, clock() - lat + 0.15 * V.rate); v.playbackRate = V.rate; }
      else if (Math.abs(drift) > 0.04) v.playbackRate = V.rate * clamp(1 - drift * 0.8, 0.85, 1.25);
      else if (v.playbackRate !== V.rate) v.playbackRate = V.rate;
    }
    if (V.bg) {
      if (now - V.saveAt > 5000) { V.saveAt = now; if (V.want) savePos(); }
      const pt = $('#vid-pill-time');
      if (pt) pt.textContent = `${fmt(vtime())} / ${fmt(vdur())}`;
      if (V.a !== null && V.b !== null && vtime() >= V.b) seek(V.a, { exact: false });
      return;
    }
    if (V.mode === 'web') applyWebVolume();
    syncVolUi();
    const t = V.drag ? V.drag.t : v.currentTime;
    if (!V.drag) updateTime(t);
    if (V.a !== null && V.b !== null && v.currentTime >= V.b) seek(V.a, { exact: false });
    if (V.a !== null && V.b === null) renderAB();
    // Субтитры.
    if (V.cues.length || V.cues2.length) {
      const txt = V.cues.length ? cueAt(V.cues, v.currentTime) : '';
      const tr = V.cues2.length ? cueAt(V.cues2, v.currentTime) : '';
      const key = `${txt}\u0001${tr}`;
      const el = $('#vid-subs');
      if (el && el._t !== key) {
        el._t = key;
        el.innerHTML = (txt ? `<div class="vs-main">${esc(txt)}</div>` : '') + (tr ? `<div class="vs-tr">${esc(tr)}</div>` : '');
        el.classList.toggle('on', !!(txt || tr));
      }
    }
    if (!v.paused && now - V.glowAt > 66) { V.glowAt = now; drawGlow(); }
    if (v.isMpv && !v.paused) snapGlow();
    drawUp();
    // Распознавание знает, где зритель: прошедшие куски пропускает и догоняет (1.28.2).
    if (V.auto && TAURI && now - (V.asrPosAt || 0) > 1000) { V.asrPosAt = now; invoke('asr_pos', { t: vtime() }).catch(() => {}); }
    if (V.auto && !V.auto.busy && (V.auto.fails || 0) < 3 && V.want && v.currentTime > V.auto.to + 2 && now - (V.auto.at || 0) > 3000) runAuto(Math.max(0, v.currentTime - 1));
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
  $('#vid-dialog').onclick = toggleDialog;
  $('#vid-fit').onclick = cycleFit;
  $('#vid-mute').onclick = () => {
    settings.muted = !settings.muted;
    if (!settings.muted && settings.volume === 0) setVolume(0.5);
    engine.setMuted(settings.muted);
    saveSettings(); updateButtons();
  };
  makeSlider($('#vid-vol'), { onInput: (p) => setVolume(p), wheel: (d) => setVolume(settings.volume + d * 0.05) });
  $('#vid-stage').addEventListener('wheel', (e) => { e.preventDefault(); setVolume(settings.volume + (e.deltaY < 0 ? 0.05 : -0.05)); showVolToast(); }, { passive: false });
  volSeen = -1; // экран создан заново — ползунок пустой, рисуем громкость сразу
  syncVolUi();
  $('#vid-bgbtn').onclick = () => setBg(true);
  $('#vid-x').onclick = () => closeVideo();
  // Видео из Проводника — отдельный плеер: «Только звук» (картинка прячется в окно музыки) ему не нужен.
  $('#vid-bgbtn').classList.toggle('hidden', !!V.standalone);
  $('#vid-pipbtn').onclick = () => setPip(!V.pip);
  $('#vid-more').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const items = [
      `<button class="mi" data-m="up">${settings.videoUpscale !== 'off' ? I.check : '<span class="mi-ico"></span>'}Улучшение картинки (апскейл и резкость)</button>`,
      `<button class="mi" data-m="card">${I.postcard}Открытка из кадра…</button>`,
      `<button class="mi" data-m="card-copy">${I.postcard}Скопировать открытку</button>`,
      V.chapters.length > 1 ? `<button class="mi" data-m="album">${I.album}Сохранить главы как альбом</button>` : '',
      `<button class="mi" data-m="phone">${I.phone}Продолжить на телефоне</button>`,
    ].filter(Boolean);
    showMenu(items.join(''), r.left - 180, r.top - 8 - items.length * 34, (m) => {
      if (m === 'up') toggleUpscale();
      else if (m === 'card') postcard(false);
      else if (m === 'card-copy') postcard(true);
      else if (m === 'album') saveSetlist();
      else if (m === 'phone') handoff();
    });
  };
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
    const al = settings.videoAutoLang || '';
    const auto = `<button class="mi" data-m="auto">${V.auto ? I.check : '<span class="mi-ico"></span>'}<span class="grow">Автосубтитры — распознать речь</span></button>`
      + `<div class="mi-row">Язык речи ${[['', 'Авто'], ['ru', 'RU'], ['en', 'EN']].map(([k, n]) => `<button class="chip${al === k ? ' on' : ''}" data-m="alang:${k}">${n}</button>`).join('')}</div>`
      + `<div class="mi-row">Модель ${['lite', 'fast', 'best'].map((k) => `<button class="chip${(settings.asrModel || 'fast') === k ? ' on' : ''}" data-m="amodel:${k}">${MODEL_NAMES[k]}</button>`).join('')}</div>`
      + (asrGpu ? `<div class="mi-row">Считать ${[['auto', 'Видеокарта'], ['cpu', 'Процессор']].map(([k, n]) => `<button class="chip${settings.asrCompute === k ? ' on' : ''}" data-m="acomp:${k}">${n}</button>`).join('')}</div>` : '') + '<div class="mi-sep"></div>';
    showMenu(`<button class="mi" data-m="off">${V.sub || V.auto ? '<span class="mi-ico"></span>' : I.check}Выключены</button>` + auto
      + list.map((s, i) => `<button class="mi" data-m="${i}">${s === V.sub ? I.check : '<span class="mi-ico"></span>'}<span class="grow">${esc([langName(s.lang) || (s.src.startsWith('file:') ? s.name : `Субтитры ${i + 1}`), s.forced ? 'только надписи' : '', s.src.startsWith('file:') ? '' : s.name].filter(Boolean).join(' — '))}</span><span class="caption">${esc(s.codec)}</span></button>`).join('')
      + (list.length > 1 ? `<div class="mi-sep"></div><div class="mi-row caption">Вторая строка — перевод</div>`
        + `<button class="mi" data-m="tr:off">${V.sub2 ? '<span class="mi-ico"></span>' : I.check}Без перевода</button>`
        + list.map((s, i) => `<button class="mi" data-m="tr:${i}">${s === V.sub2 ? I.check : '<span class="mi-ico"></span>'}<span class="grow">${esc(langName(s.lang) || s.name || `Субтитры ${i + 1}`)}</span></button>`).join('') : '')
      + size, r.left, r.top - 174 - (list.length + 1) * 34 - (list.length > 1 ? (list.length + 2) * 34 : 0), (m) => {
      if (m === 'auto') { if (V.auto) { setSub(null); } else startAuto(vtime(), true); }
      else if (m.startsWith('amodel:')) chooseModel(m.slice(7));
      else if (m.startsWith('acomp:')) { settings.asrCompute = m.slice(6); saveSettings(); if (V.auto) { V.auto.rtf = 0; runAuto(Math.max(0, vtime() - 1)); } }
      else if (m.startsWith('alang:')) { settings.videoAutoLang = m.slice(6); saveSettings(); if (V.auto) { autoCache.delete(V.item.path); V.auto.cues = []; V.cues = []; runAuto(Math.max(0, vtime() - 1)); } }
      else if (m === 'tr:off') setSub2(null);
      else if (m.startsWith('tr:')) setSub2(list[+m.slice(3)]);
      else if (m === 'off') { setSub(null); if (settings.videoAutoSubs) { settings.videoAutoSubs = false; saveSettings(); } }
      else if (m.startsWith('size:')) { settings.videoSubSize = m.slice(5); saveSettings(); $('#vid').dataset.subsize = settings.videoSubSize; }
      else setSub(list[+m]);
    });
  };
  $('#vid-chaps').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const cur = chapterAt(vtime());
    showMenu(V.chapters.map((c, i) => `<button class="mi" data-m="${i}">${c === cur ? I.check : '<span class="mi-ico"></span>'}<span class="grow" data-noi18n>${esc(c.title || `Глава ${i + 1}`)}</span><span class="caption">${fmt(c.t)}</span></button>`).join('')
      + `<div class="mi-sep"></div><button class="mi" data-m="album">${I.album}Сохранить как альбом (сетлист)</button>`,
      r.left, r.top - 50 - Math.min(V.chapters.length, 12) * 34, (m) => (m === 'album' ? saveSetlist() : seek(V.chapters[+m].t)));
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

  bindMedia(v);
  window.addEventListener('resize', onResize);
}

/** События видеоэлемента (или MpvVideo — 1.31). */
function bindMedia(v) {
  v.addEventListener('loadedmetadata', () => { placeGlow(); renderMarks(); renderAB(); });
  v.addEventListener('seeked', () => drawGlow(true));
  v.addEventListener('loadeddata', () => drawGlow(true));
  v.addEventListener('ended', () => { if (V.mode === 'web') { V.want = false; updatePlayBtn(); delete store.pos[V.item.path]; saveStore(); runFlow('VIDEO_END'); } });
  // Картинка не успевает. 1.27.1: звук не останавливаем — иначе он рвётся «как в эмуляторе».
  // Ждём кадры дольше 2,5 с (сетевой диск, файл ещё качается) — тогда звук встаёт и ждёт.
  v.addEventListener('waiting', () => {
    if (V.mode !== 'core' || !V.want || V.bg) return;
    clearTimeout(V.waitT);
    V.waitT = setTimeout(() => {
      if (V.open && V.el === v && V.want && !V.stall && v.readyState < 3) { V.stall = true; V.ct = clock(); V.cplaying = false; invoke('vaudio_pause').catch(() => {}); }
    }, 2500);
  });
  v.addEventListener('playing', () => {
    clearTimeout(V.waitT);
    if (V.stall) { V.stall = false; if (V.mode === 'core' && V.want) { seek(v.currentTime, { exact: false }); invoke('vaudio_play').catch(() => {}); V.cplaying = true; V.ctAt = performance.now(); } }
  });
}

function onResize() {
  if (!V.open) { window.removeEventListener('resize', onResize); return; }
  placeGlow(); drawWave(); placeMpv();
}

// 1.28.2: устройство вывода сменилось или пропало — заново грузим звук видео с того же места.
let vcoreBound = false;
function bindVcore() {
  if (vcoreBound || !TAURI || !TAURI.event) return;
  vcoreBound = true;
  TAURI.event.listen('vaudio-device', async () => {
    if (!V.open || V.mode !== 'core') return;
    const at = clock(), was = V.want;
    V.cplaying = false;
    await startAudio(at);
    if (was && V.open && V.mode === 'core') play();
  });
}

if (TAURI && TAURI.event) {
  TAURI.event.listen('asr-cues', (e) => {
    const p = e.payload || {};
    if (!V.open || !V.auto || p.gen !== V.auto.gen) return;
    const add = (p.cues || []).filter((c) => c.text);
    const from = add.length ? Math.min(V.auto.to, add[0].s) : V.auto.to;
    V.auto.cues = mergeCues(V.auto.cues, add, from, p.to || from);
    if ((p.to || 0) > V.auto.to + 1) V.auto.fails = 0;
    // 1.28.7: распознавание медленнее видео — фразы приходят, когда зритель их уже прошёл.
    if ((p.late || p.rtf > 1) && !V.auto.slowSaid) {
      V.auto.slowSaid = true;
      const x = String(Math.max(1.1, p.rtf || 1.1).toFixed(1)).replace('.', ',');
      toast(`Автосубтитры не успевают за видео на этом ПК: распознают в ${x} раза медленнее. Поставь паузу на несколько секунд или выбери модель «Лёгкая» в меню субтитров`, 7000);
    }
    V.auto.to = Math.max(V.auto.to, p.to || 0);
    if (p.rtf > 0) V.auto.rtf = p.rtf;
    if (V.auto.step && (p.to || 0) >= V.auto.step.to - 0.05) V.auto.step = null;
    asrBar();
    autoCache.set(V.item.path, V.auto.cues);
    if (V.auto) V.cues = V.auto.cues;
  });
  // 1.30.1: какой кусок сейчас распознаётся — для полоски прогресса.
  TAURI.event.listen('asr-step', (e) => {
    const p = e.payload || {};
    if (!V.open || !V.auto || p.gen !== V.auto.gen) return;
    V.auto.step = { stage: p.stage, from: p.from, to: p.to, t0: performance.now() };
    asrBar();
  });
  TAURI.event.listen('asr-state', (e) => {
    const p = e.payload || {};
    if (!V.open || !V.auto || p.gen !== V.auto.gen) return;
    V.auto.busy = !!p.busy;
    if (!p.busy) V.auto.step = null;
    asrBar();
    // 1.38: видеокарта не справилась — с того же места продолжает процессор.
    if (p.error === 'gpu') { asrGpu = ''; V.auto.rtf = 0; toast('Автосубтитры: видеокарта не справилась, считает процессор', 4000); runAuto(V.auto.to); return; }
    // 1.28.2: прогон закончился, а распознанное не продвинулось — не перезапускаем по кругу (грело процессор).
    if (!p.busy && (p.error || V.auto.to <= V.auto.from + 1)) V.auto.fails = (V.auto.fails || 0) + 1;
    if (p.error) toast(p.error === 'unsupported' ? 'Автосубтитры: эту звуковую дорожку Glow пока не читает' : `Автосубтитры: ${p.error}`, 4000);
    badge('');
  });
  TAURI.event.listen('asr-progress', (e) => {
    const p = e.payload || {};
    const el = document.getElementById('asr-dl');
    if (el) el.textContent = p.total ? `${Math.round(p.done / 1048576)} из ${Math.round(p.total / 1048576)} МБ` : `${Math.round(p.done / 1048576)} МБ`;
    const bar = document.getElementById('asr-bar');
    if (bar && p.total) bar.style.width = `${(p.done / p.total * 100).toFixed(1)}%`;
  });
  TAURI.event.listen('vaudio-time', (e) => {
    const p = e.payload || {};
    if (!V.open || p.id !== V.id || !V.id) return;
    V.ct = p.t; V.ctAt = performance.now(); V.cplaying = !!p.playing && !V.stall;
  });
  TAURI.event.listen('vaudio-ended', (e) => {
    const p = e.payload || {};
    if (!V.open || p.id !== V.id || !V.id) return;
    V.want = false; V.cplaying = false;
    if (V.el) V.el.pause();
    if (V.item) { delete store.pos[V.item.path]; saveStore(); }
    updatePlayBtn();
    runFlow('VIDEO_END');
  });
}

// ---------- Клавиши и медиакнопки ----------

/** Клавиши на экране видео. true — нажатие обработано. */
export function videoKey(e) {
  if (!V.open) return false;
  if (e.target.matches && e.target.matches('input, textarea, select')) return false;
  const k = e.code;
  // «Только звук»: окно Glow снова обычное, видео слушается только пробела.
  if (V.bg) { if (k === 'Space') { e.preventDefault(); toggleVideo(); return true; } return false; }
  switch (k) {
    case 'Escape': if (V.pip) setPip(false); else if (V.fs) toggleFs(false); else closeVideo(); break;
    case 'KeyD': toggleDialog(); break;
    case 'KeyZ': cycleFit(); break;
    case 'ArrowUp': e.preventDefault(); setVolume(settings.volume + 0.05); showVolToast(); break;
    case 'ArrowDown': e.preventDefault(); setVolume(settings.volume - 0.05); showVolToast(); break;
    case 'KeyB': if (!V.standalone) setBg(true); break;
    case 'KeyP': setPip(!V.pip); break;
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

// ================= «Только звук» и картинка в картинке (1.27) =================

export function setBg(on) {
  if (!V.open || V.bg === on || !V.el) return;
  if (on && V.standalone) return;
  if (on && V.pip) setPip(false);
  if (on && V.fs) toggleFs(false);
  V.bg = on;
  document.body.classList.toggle('vid-bg', on);
  document.body.classList.toggle('vid-open', !on);
  if (on) {
    if (V.mode === 'core') V.el.pause();
    document.body.insertAdjacentHTML('beforeend', `<div class="vid-pill" id="vid-pill">
      <span class="vid-pill-ico">${I.headphones}</span>
      <div class="vid-pill-t"><div class="body-strong" data-noi18n>${esc(V.item.name)}</div><div class="caption" id="vid-pill-time"></div></div>
      <button class="icon-btn" id="vid-pill-play" title="Пауза (Пробел)">${V.want ? I.pause : I.play}</button>
      <button class="icon-btn" id="vid-pill-back" title="Вернуть картинку">${I.film}</button>
      <button class="icon-btn" id="vid-pill-close" title="Закрыть видео">${I.close}</button></div>`);
    $('#vid-pill-play').onclick = toggleVideo;
    $('#vid-pill-back').onclick = () => setBg(false);
    $('#vid-pill-close').onclick = () => closeVideo();
    toast('Только звук: картинка спрятана, Glow можно пользоваться', 2200);
  } else {
    $('#vid-pill')?.remove();
    if (V.mode === 'core') { V.el.currentTime = clock(); if (V.want) V.el.play().catch(() => {}); }
    setTimeout(() => { placeGlow(); drawWave(); drawGlow(true); }, 60);
  }
}

function setPip(on) {
  if (!V.open || V.pip === on) return;
  if (on && V.bg) setBg(false);
  if (on && V.fs) { V.fs = false; document.body.classList.remove('vid-fs'); }
  V.pip = on;
  document.body.classList.toggle('vid-pip', on);
  $('#vid-pipbtn')?.classList.toggle('on', on);
  if (TAURI) invoke('win_pip', { on }).catch(() => {});
  setTimeout(() => { placeGlow(); drawWave(); }, 300);
}

// ================= Открытка из кадра (1.27) =================

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Кадр в рамке текущего стиля: свечение цветом кадра, название, время, глава. */
async function postcard(copy) {
  const v = V.el;
  if (!v || !v.videoWidth || v.readyState < 2) { toast('Кадр ещё не готов'); return; }
  const img = v.isMpv ? await v.snap() : v; // 1.31: кадр mpv — снимком
  if (!img) { toast('Кадр ещё не готов'); return; }
  const b = document.body.classList;
  const light = b.contains('light'), neon = b.contains('neon'), square = b.contains('square'), mono = b.contains('mono');
  const rgb = String($('#vid')?.style.getPropertyValue('--vid-rgb') || '').trim().split(/\s+/).map(Number);
  const acc = rgb.length === 3 && rgb.every((x) => isFinite(x)) ? rgb.join(',') : '150,120,255';
  const W = 1600, pad = 80, iw = W - pad * 2, ih = Math.round(iw * v.videoHeight / v.videoWidth), H = pad + ih + 200;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const ff = mono ? 'ui-monospace, Consolas, monospace' : getComputedStyle(document.body).fontFamily;
  try {
    g.filter = 'blur(70px) saturate(1.6)';
    g.drawImage(img, -160, -160, W + 320, H + 320);
    g.filter = 'none';
    g.fillStyle = light ? 'rgba(255,255,255,.62)' : 'rgba(6,6,10,.5)';
    g.fillRect(0, 0, W, H);
    const r = square ? 0 : 30;
    g.save();
    g.shadowColor = `rgba(${acc},.9)`; g.shadowBlur = neon ? 110 : 70;
    roundRect(g, pad, pad, iw, ih, r); g.fillStyle = '#000'; g.fill();
    g.restore();
    g.save(); roundRect(g, pad, pad, iw, ih, r); g.clip(); g.drawImage(img, pad, pad, iw, ih); g.restore();
    if (neon || b.contains('borders')) { g.lineWidth = neon ? 4 : 2; g.strokeStyle = `rgba(${acc},.95)`; roundRect(g, pad, pad, iw, ih, r); g.stroke(); }
  } catch { toast('Не удалось нарисовать кадр'); return; }
  const t = vtime(), ch = chapterAt(t);
  let title = V.item.name;
  g.textBaseline = 'alphabetic';
  g.fillStyle = light ? '#14141a' : '#fff';
  g.font = `700 56px ${ff}`;
  while (title.length > 4 && g.measureText(title).width > iw - 240) title = `${title.slice(0, -2).trimEnd()}…`;
  g.fillText(title, pad, pad + ih + 100);
  g.globalAlpha = 0.72;
  g.font = `400 34px ${ff}`;
  g.fillText([ch && V.chapters.length > 1 ? ch.title : '', fmt(t)].filter(Boolean).join(' · '), pad, pad + ih + 152);
  g.globalAlpha = 1;
  g.textAlign = 'right';
  g.fillStyle = `rgb(${acc})`;
  g.font = `700 36px ${ff}`;
  g.fillText('Glow', W - pad, pad + ih + 152);
  const blob = await new Promise((res) => { try { cv.toBlob(res, 'image/png'); } catch { res(null); } });
  if (!blob) { toast('Не удалось сохранить открытку'); return; }
  if (copy) {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Открытка скопирована — вставь её в чат', 2200); } catch { toast('Не удалось скопировать открытку'); }
    return;
  }
  const data = [...new Uint8Array(await blob.arrayBuffer())];
  const name = `${V.item.name} ${fmt(t).replace(/:/g, '-')}.png`.replace(/[\\/:*?"<>|]/g, '_');
  const ok = await invoke('save_image', { name, data }).catch((e) => { toast(String(e)); return null; });
  if (ok) toast('Открытка сохранена', 1600);
}

// ================= Концерт по главам → альбом (1.27) =================

async function saveSetlist() {
  if (!V.item || V.chapters.length < 2) { toast('В этом видео нет глав'); return; }
  try {
    const p = await invoke('video_save_cue', { path: V.item.path, content: setlistCue(V.item, V.chapters) });
    toast(`Концерт сохранён альбомом (${V.chapters.length} песен): ${p}`, 4500);
    scan(true);
  } catch (e) { toast(String(e), 4000); }
}

// ================= Продолжить на телефоне (1.27) =================

/** Видео ждёт телефон: он увидит его со временем в списке /glow/v1/videos (handoff). */
async function handoff() {
  if (!V.item) return;
  if (V.want) pause();
  savePos();
  const pos = Math.round(vtime());
  for (const k of Object.keys(store.handoff)) delete store.handoff[k]; // ждёт одно видео — последнее
  store.handoff[V.item.path] = { pos, at: Date.now() };
  store.pos[V.item.path] = pos;
  saveStore();
  const ok = await invoke('sync_notify', { kind: 'video' }).catch(() => null);
  toast(ok ? `Телефон получил «${V.item.name}» с ${fmt(pos)}` : `Готово: телефон предложит продолжить с ${fmt(pos)} при следующей синхронизации`, 4500);
}

/** Для телефона: все видео с позициями. Пути Rust заменит на id. */
export async function videosForPhone() {
  await scanVideos();
  const hand = store.handoff || {};
  return {
    videos: (V.list || []).map((v) => ({
      path: v.path,
      name: String(v.path).split(/[\\/]/).pop(),
      title: v.name,
      size: v.size || 0,
      duration: Math.round(store.dur[v.path] || 0),
      pos: Math.round(store.pos[v.path] || 0),
      handoff: hand[v.path] ? hand[v.path].at : 0,
    })),
  };
}

/** Телефон досмотрел до pos: следующий запуск на ПК продолжит с этого места. */
export async function videoPosFromPhone(body) {
  await scanVideos();
  const b = body || {};
  const v = (V.list || []).find((x) => String(x.path).split(/[\\/]/).pop() === b.name && (!b.size || !x.size || x.size === b.size));
  if (!v) return { ok: false, error: 'not found' };
  const pos = Math.max(0, Number(b.pos) || 0);
  if (pos > 5) store.pos[v.path] = Math.round(pos); else delete store.pos[v.path];
  store.fromPhone[v.path] = Date.now();
  if (store.handoff[v.path]) delete store.handoff[v.path];
  saveStore();
  if (pos > 5) toast(`С телефона: «${v.name}» — продолжить с ${fmt(pos)} в разделе «Видео»`, 6000);
  if (S.view.name === 'video' && !V.open) renderVideos($('#content'));
  return { ok: true };
}

// ================= Клип к треку (1.27) =================

export const clipFor = (track) => findClip(track, V.list);

/** Клип вместо песни: с того же места, после него песня продолжится. */
export async function openClip(track) {
  const t = track || curTrack();
  if (!t) return;
  await scanVideos();
  const c = clipFor(t);
  if (!c) { toast('Клип не найден: положи видео «Исполнитель - Название» в папку медиатеки', 3500); return; }
  const same = curTrack() && curTrack().path === t.path;
  openVideo(c.path, { start: same ? engine.time || 0 : 0, clip: same });
}

// ================= Правила Flow для видео (1.27) =================

/** Схемы с триггерами «Началось видео» / «Видео досмотрено» выполняет сам ПК. */
function runFlow(ev) {
  const f = settings.flow;
  if (!f || !Array.isArray(f.graphs)) return;
  for (const g of f.graphs) {
    if (!g || g.on === false || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) continue;
    for (const n of g.nodes) {
      if (n.k !== 'when' || n.t !== ev) continue;
      let delay = 0;
      for (const id of simulate(g, n.id, flowIf)) {
        const x = g.nodes.find((y) => y.id === id);
        if (!x) continue;
        if (x.k === 'wait') delay += clamp(Number(x.a) || 0, 0, 3600) * 1000;
        else if (x.k === 'do') { if (delay) setTimeout(() => flowDo(x), delay); else flowDo(x); }
      }
    }
  }
}

function flowIf(n) {
  const now = new Date();
  switch (n.t) {
    case 'VIDEO_LONGER': return vdur() >= (Number(String(n.a).replace(',', '.')) || 0) * 60;
    case 'VIDEO_CHAPTERS': return V.chapters.length > 1;
    case 'DAYS': return !!((Number(n.a) || 0) & (1 << ((now.getDay() + 6) % 7)));
    case 'TIME_BETWEEN': {
      const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(String(n.a).trim());
      if (!m) return true;
      const cur = now.getHours() * 60 + now.getMinutes(), a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
      return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
    }
    case 'PLAYING': return !!V.want;
    default: return true; // условия телефона (зарядка, наушники) ПК не проверяет
  }
}

function flowDo(n) {
  const a = String(n.a || '').trim().toLowerCase();
  if (n.t === 'NOTIFY') { toast(n.a || 'Glow Flow', 4000); return; }
  if (!V.open) return;
  switch (n.t) {
    case 'VIDEO_AUDIO_ONLY': setBg(true); break;
    case 'VIDEO_PIP': setPip(true); break;
    case 'VIDEO_FULLSCREEN': if (!V.fs && !V.bg) toggleFs(true); break;
    case 'VIDEO_DIALOG': if (!settings.videoDialog) toggleDialog(); break;
    case 'VIDEO_SPEED': setSpeed(Number(a.replace(',', '.').replace('x', '')) || 1); break;
    case 'VIDEO_GLOW': {
      const k = /выкл|off|нет/.test(a) ? 'off' : /мяг|soft/.test(a) ? 'soft' : 'strong';
      settings.videoGlow = k; saveSettings();
      const el = $('#vid'); if (el) el.dataset.glow = k;
      break;
    }
    case 'PAUSE': pause(); break;
    case 'RESUME': closeVideo(); if (curTrack()) engine.play(); break;
    default: break;
  }
}


// ================= Громкость и масштаб (1.27.1) =================

let volSeen = -1;
function syncVolUi() {
  const v = settings.muted ? 0 : settings.volume;
  if (v === volSeen) return;
  volSeen = v;
  const el = $('#vid-vol');
  if (el) el.style.setProperty('--p', v);
  const b = $('#vid-mute');
  if (b) b.innerHTML = v === 0 ? I.mute : v < 0.45 ? I.volumeLow : I.volume;
}

function showVolToast() { toast(`Громкость ${Math.round((settings.muted ? 0 : settings.volume) * 100)} %`, 700); }

const FITS = ['contain', 'cover', 'fill'];
function cycleFit() {
  settings.videoFit = FITS[(FITS.indexOf(settings.videoFit || 'contain') + 1) % FITS.length];
  saveSettings();
  const el = $('#vid');
  if (el) el.dataset.fit = settings.videoFit;
  V.upKey = ''; V.upT = -1;
  drawUp();
  placeMpv();
  toast({ contain: 'Масштаб: вписать целиком', cover: 'Масштаб: заполнить экран (края обрезаны)', fill: 'Масштаб: растянуть на весь экран' }[settings.videoFit], 1400);
  placeGlow();
}


// ================= Автосубтитры (1.28) =================

const MODEL_NAMES = { lite: 'Лёгкая', fast: 'Быстрая', best: 'Точная' };

/** Скачать модель распознавания: окно с выбором и прогрессом. id или null. */
/** Модель для распознавания; `want` — именно эта (не скачана — предложит скачать только её). */
async function pickModel(want = null) {
  let list = await invoke('asr_models').catch(() => []);
  const have = want ? list.find((m) => m.have && m.id === want) : list.find((m) => m.have && m.id === settings.asrModel) || list.find((m) => m.have);
  if (have) return have.id;
  if (!list.length) { toast('Автосубтитры в этой сборке недоступны'); return null; }
  if (want) list = list.filter((m) => m.id === want);
  return new Promise((resolve) => {
    let done = false;
    const m = openModal(`<div class="modal-head"><div class="heading">Автосубтитры</div></div>
      <div class="muted">Glow распознаёт речь прямо на компьютере, без интернета и без отправки звука куда-либо. Для этого один раз нужно скачать модель распознавания (Whisper, MIT).</div>
      <div class="asr-pick">${list.map((x) => `<button class="btn${x.id === 'fast' ? ' primary' : ''}" data-model="${x.id}">${MODEL_NAMES[x.id] || x.id} · ${x.mb} МБ</button>`).join('')}</div>
      <div class="caption">Лёгкая успевает даже на слабом ПК, но ошибается чаще. Быстрая — золотая середина. Точная лучше понимает речь, но заметно медленнее на слабом процессоре.</div>
      <div class="asr-prog hidden" id="asr-prog"><div class="asr-track"><div id="asr-bar"></div></div><span class="caption" id="asr-dl">Начинаю…</span></div>`,
    { onClose: () => { if (!done) resolve(null); } });
    m.el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-model]');
      if (!b || m.el.dataset.busy) return;
      m.el.dataset.busy = '1';
      for (const x of m.el.querySelectorAll('[data-model]')) x.disabled = true;
      m.el.querySelector('#asr-prog').classList.remove('hidden');
      try {
        await invoke('asr_download', { id: b.dataset.model });
        settings.asrModel = b.dataset.model; saveSettings();
        done = true; m.close(); resolve(b.dataset.model);
      } catch (err) {
        toast(String(err), 5000);
        delete m.el.dataset.busy;
        for (const x of m.el.querySelectorAll('[data-model]')) x.disabled = false;
      }
    });
  });
}

/** 1.28.3: смена модели из меню субтитров (скачанная раньше больше не держит выбор навсегда). */
async function chooseModel(id) {
  if (id === (settings.asrModel || 'fast') && !V.auto) { settings.asrModel = id; saveSettings(); return; }
  const model = await pickModel(id);
  if (!model) return;
  settings.asrModel = model;
  saveSettings();
  toast({ best: 'Автосубтитры: точная модель', lite: 'Автосубтитры: лёгкая модель' }[model] || 'Автосубтитры: быстрая модель', 1600);
  if (V.auto && V.item) { autoCache.delete(V.item.path); V.auto.cues = []; V.cues = []; V.auto.fails = 0; runAuto(Math.max(0, vtime() - 1)); }
}

async function startAuto(at, remember) {
  if (!V.open || !V.item) return;
  const item = V.item;
  const model = await pickModel();
  if (!model || !V.open || V.item !== item) return;
  setSub(null, false);
  if (remember) { settings.videoAutoSubs = true; saveSettings(); }
  settings.asrModel = model;
  V.auto = { gen: 0, from: at, to: at, busy: true, cues: autoCache.get(item.path) || [] };
  V.cues = V.auto.cues;
  $('#vid-cc')?.classList.add('on');
  if (remember) toast('Автосубтитры: первые фразы появятся через несколько секунд', 2600);
  runAuto(Math.max(0, at - 1));
}

async function runAuto(at) {
  if (!V.auto || !TAURI) return;
  const a = V.auto;
  a.from = at; a.to = at; a.busy = true; a.at = performance.now();
  const start = at;
  asrGpu = (await invoke('asr_gpu').catch(() => '')) || '';
  await invoke('asr_pos', { t: vtime() }).catch(() => {});
  try {
    a.gen = await invoke('asr_start', { path: corePath(), start, model: settings.asrModel || 'fast', lang: settings.videoAutoLang || '', cpu: settings.asrCompute === 'cpu' });
  } catch (e) { toast(`Автосубтитры: ${e}`, 4000); stopAuto(); }
  badge('');
}

// 1.30.1: полоска «Субтитры: распознаю…» — пока для текущего места фраз ещё нет.
// whisper не сообщает проценты внутри куска: оцениваем по скорости прошлого куска.
const RTF_GUESS = { lite: 0.35, fast: 0.9, best: 2.2 };
let asrGpu = ''; // видеокарта для распознавания (1.38), '' — нет или не подошла
let asrTimer = 0;
function asrBar() {
  const box = $('#vid-asr');
  if (!box) return;
  const a = V.auto, st = a?.step;
  const t = vtime();
  const show = !!(a && st && (st.stage === 'model' || t >= a.to - 1.5 || !a.cues.length));
  box.classList.toggle('on', show);
  clearTimeout(asrTimer);
  if (!a || !st) return;
  // Проверяем раз в 0,3 с: зритель мог догнать край распознанного.
  asrTimer = setTimeout(asrBar, 300);
  if (!show) return;
  const bar = $('#vid-asr-i');
  if (st.stage === 'model') {
    $('#vid-asr-t').textContent = 'Субтитры: загружаю модель распознавания…';
    box.classList.add('wait');
    return;
  }
  box.classList.remove('wait');
  const rtf = a.rtf || (RTF_GUESS[settings.asrModel || 'fast'] || 1) * (asrGpu && settings.asrCompute !== 'cpu' ? 0.2 : 1);
  const need = Math.max(1, (st.to - st.from) * rtf);
  const pct = Math.min(97, Math.round((performance.now() - st.t0) / 10 / need));
  bar.style.width = `${pct}%`;
  $('#vid-asr-t').textContent = rtf > 1
    ? `Субтитры: распознаю ${fmt(st.from)}–${fmt(st.to)} · ${pct}% · ПК не успевает за видео`
    : `Субтитры: распознаю ${fmt(st.from)}–${fmt(st.to)} · ${pct}%`;
}

function stopAuto() {
  if (!V.auto) return;
  V.auto = null;
  clearTimeout(asrTimer);
  $('#vid-asr')?.classList.remove('on');
  if (TAURI) invoke('asr_stop').catch(() => {});
  badge('');
}

// ================= Улучшение картинки (1.28) =================

function toggleUpscale() {
  settings.videoUpscale = settings.videoUpscale === 'off' ? 'auto' : 'off';
  saveSettings();
  toast(settings.videoUpscale === 'off' ? 'Улучшение картинки выключено' : 'Улучшение картинки: маленькие видео увеличиваются до размера экрана с резкостью', 2200);
  V.upT = -1;
}

/** Кадр через апскейлер, если кадр меньше места на экране. Иначе — обычный видеоэлемент. */
function drawUp() {
  const v = V.el, cv = $('#vid-up'), root = $('#vid'), st = $('#vid-stage');
  if (!v || !cv || !root || !st || v.isMpv) return; // 1.31: у mpv свой апскейл (ewa_lanczossharp)
  const full = videoRect();
  // 1.28.2: только видимая часть кадра — в «Заполнить» края за экраном не считаем (было тяжело и дёргалось).
  let r = null, crop = [0, 0, 1, 1];
  if (full && full.w > 0 && full.h > 0) {
    const x0 = Math.max(0, full.x), y0 = Math.max(0, full.y);
    const x1 = Math.min(st.clientWidth, full.x + full.w), y1 = Math.min(st.clientHeight, full.y + full.h);
    if (x1 > x0 && y1 > y0) {
      r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      crop = [(x0 - full.x) / full.w, (y0 - full.y) / full.h, r.w / full.w, r.h / full.h];
    }
  }
  const dpr = devicePixelRatio || 1;
  const k = Math.min(1, 3840 / Math.max(1, r ? r.w * dpr : 1), 2160 / Math.max(1, r ? r.h * dpr : 1));
  const w = r ? Math.round(r.w * dpr * k) : 0, h = r ? Math.round(r.h * dpr * k) : 0;
  // Нужен ли апскейл — по размеру всего кадра на экране, а не его видимой части.
  const fw = full ? full.w * dpr : 0, fh = full ? full.h * dpr : 0;
  const want = settings.videoUpscale !== 'off' && !V.bg && v.readyState >= 2 && r && needUpscale(v.videoWidth, v.videoHeight, fw, fh);
  if (!want) { if (V.upOn) { V.upOn = false; root.classList.remove('up-on'); badge(''); } return; }
  if (!V.up) { V.up = new Upscaler(cv); V.up.sharp = 0.85; if (!V.up.ok) { settings.videoUpscale = 'off'; return; } }
  if (!V.up.ok) { if (V.upOn) { V.upOn = false; root.classList.remove('up-on'); } return; }
  const t = v.currentTime, key = `${w}x${h}:${crop.map((c) => c.toFixed(4)).join(',')}`;
  if (t === V.upT && key === V.upKey && V.upOn) return;
  if (!V.up.draw(v, w, h, crop)) { root.classList.remove('up-on'); V.upOn = false; return; }
  V.upT = t;
  if (key !== V.upKey || !V.upOn) {
    V.upKey = key; V.upH = Math.round(fh);
    Object.assign(cv.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    if (!V.upOn) { V.upOn = true; root.classList.add('up-on'); }
    badge('');
  }
}
