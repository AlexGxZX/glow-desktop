// Glow для ПК — state.js (часть интерфейса, вынесена из main.js).

import { t as tl } from './i18n.js';
import { STYLES } from './theme.js';
import { CoreEngine } from './core.js';
import { migrateEq } from './peq.js';
import { Visuals } from './visuals.js';
import { Ambient } from './ambient.js';
import { capsuleHides } from './capsule.js';
import { rememberKnown } from './features.js';
import { bpmOf, keyOf } from './bpmkey.js';
import { camelot } from './pure.js';
import { watchFolders } from './library.js';
import { saveResume } from './player.js';
import { sel } from './settings.js';
import { folderCovers, folderName } from './ui.js';
import { $, UNKNOWN_ARTIST, baseName, coll, fileSrc, norm } from './util.js';

// ================= Хранилище =================

export const LS = {
  get(k, d) { try { const v = localStorage.getItem('glow.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('glow.' + k, JSON.stringify(v)); } catch (e) { console.warn('save', k, e); } },
};

/** Новая установка (1.40): Glow ещё ничего не сохранял. Считается один раз при запуске, до первой записи. */
export const FRESH = !window.__glowReadFailed && !Object.keys(localStorage).some((k) => k.startsWith('glow.'));

export const DEFAULTS = {
  folders: [], excluded: [], scanOnStart: true,
  style: 'aura', accentMode: 'cover', customAccent: '#7c5cff', glow: 0.75, animations: true, smoothScroll: true,
  contrast: 'standard', md3Dynamic: false, md3Seed: '#6750a4', appIcon: 'glow',
  md3Variant: 'tonal', md3Mode: 'dark', glassBlur: 30, glassAlpha: 0.14, glassTint: false, glassLens: false,
  crossfade: 0, lyricsFolder: '', rgAuto: true, closeToTray: false, globalHotkeys: true, mediaKeys: false, hotkeys: {}, gameOverlay: 'games', gameOverlayPos: 'tr', gameSmtc: true, pad: true, padMod: 'View', watchFolders: true, autoUpdate: true, lang: 'auto', scene: 'auto',
  offline: false, onlineLyrics: true, lyrLrclib: true, lyrNetease: true, lyrOvh: true, lyrGenius: true, lyrYandex: true, lyrMxm: true, lyrBini: true, lyrKugou: true, lfmSession: '', lfmUser: '', lbToken: '', lbUser: '', discord: false, discordCover: true,
  backdrop: 'glow', coverMotion: 'beat', particles: true, partPreset: 'style', quality: 'medium', visualProfiles: [], karaoke: true, todOn: false, todFrom: 22, todTo: 7, todStyle: 'aura', partCount: 1, beatSens: 0.3, coverStrength: 0.5, ringStrength: 0.5, nowBg: 'cover', beatDelay: 0, nowSide: 'lyrics',
  audioCore: 'rust', audioDevice: '', trimSilence: true,
  // 1.38: эксклюзивный режим, второе устройство, караоке (голос, только голос, чем считать, место под готовые голоса).
  audioExclusive: false, audioDevice2: '', audioVol2: 1, audioShift2: 0,
  karVoice: 0, karSolo: false, karCompute: 'auto', karCacheGb: '10', asrCompute: 'auto',
  mono: false, crossfeed: '0', nightMode: false, smartCrossfade: true, waveSeek: true, seekLook: '',
  autoContinue: true, gapless: true, replayGain: 'track', rgPreamp: 0, resume: true,
  // 2.2: кнопки-фильтры над списком; вкладка правой панели (queue | text | info).
  listChips: true, doing: '', doingWas: null, doingMusic: true, tidyTpl: 'album',
  // 2.2: голос (кнопка, ждать «Глоу», отвечать вслух) и «Радио Glow» (ведущий M1 | F1, раз во сколько песен).
  voice: false, voiceWake: false, voiceTalk: true, radio: false, radioVoice: 'M1', radioEvery: '2', radioVol: 1, panelTab: 'queue',
  volume: 0.8, muted: false, sort: 'title', sorts: {}, navOffer: false, bareWas: null,
  // Мини-плеер (1.32): скин (classic — прежний вид), масштаб, поверх окон, экран DISP.
  miniSkin: 'classic', miniScale: 1, miniTop: true, miniDisp: 0, miniSkinHint: false,
  // Сеть (1.35): пульт и стрим для телефона, треков от одного гостя; защита слуха; карточки.
  webRemote: false, partyLimit: 3, hearing: true, hearMax: '106', hearAll: false, hearCap: 'off',
  cardLook: 'glow', cardSize: 'story', cardLyric: true,
  // Визуал (1.36): живая обложка, погода (off | auto | season | вид), город, стена обложек.
  liveCover: true, livePower: 0.6, weather: 'off', weatherPower: 1, weatherPlace: null, wallMode: 'canvas', wallSort: 'name',
  // Свет и материал (1.37): единый свет, стекло (auto | all | off), живая краска (all | now | off), частицы, анимация, праздники.
  unilight: true, luxPower: 0.7, realGlass: 'auto', ink: 'all', inkPower: 0.7, coverDust: true, motionCovers: true, holiday: true, rareDays: true, nyYear: 0,
  // Glow понимает музыку (1.39): разбор медиатеки в фоне, режиссёр, почерк, буквы, настроение текста, трек в кинотексте, диджей.
  mapAuto: true, director: true, trackPrint: true, letters: true, scapeCursor: false, lyrMood: true, kinoTrack: true, dj: false, djBars: '8',
  // Подсказки (1.33): всплывашки, значки «?», точки «новое»; tipsTour — тур предложен; tipsSeen — погашенные точки.
  // 2.1: свет по инструментам и какие огни погашены; какие картины визуализатора не показывать.
  clipLook: 'show', clipSize: 'story', clipLen: 30, clipFps: 30, clipWords: true, clipMade: 0, trackCols: null,
  instLight: false, instPower: 0.8, instOff: [], milkOff: [], milkTag: true, earAsk: true, skyColor: 'genre', magView: false,
  tipsHover: true, tipsHelp: true, tipsNew: true, tipsTour: false, tipsSeen: null,
  // 1.40: welcome — «ask», пока новичок не выбрал режим; setMode — настройки simple | fine; tipsGuide — знакомство с функциями по ходу дела.
  // Здесь значения для тех, кто обновился: у них ничего не меняется.
  welcome: 'done', setMode: 'fine', setAll: false, tipsGuide: false, guideSeen: [], cardPrint: true,
  // 1.40.1: живой интерфейс (вес и блеск), звук кнопок (off | soft | normal), заставка; стиль под жанр: свои пары, включённый жанром стиль и стиль, к которому вернуться; rareSeen — о каком редком дне уже сказали.
  alive: true, tapSound: 'off', splash: true, genreOn: false, genreMap: {}, genreNow: '', genreHome: '', rareSeen: '',
  // До какой громкости выравнивать треки (LUFS): −18 — как считает ReplayGain, −14 — как в стриминге.
  rgTarget: '-18',
  // 2.0: экспериментальные стили — сцена во весь экран плеера; телевизор VHS: свои видео, что на экране (0 — обложка, 1 — видео), звуки.
  expScene: true, tvVideos: [], tvMode: 0, tvSound: true,
  // 3D-дом (2.0): версия (auto | full | lite), итог проверки скорости, открывали ли.
  w3dVer: 'auto', w3dFest: 'auto', w3dBench: null, w3dSeen: false,
  // bands — полосы параметрического эквалайзера (1.23), hp — профиль наушников AutoEQ; gains — старые 10 полос (для переноса).
  eq: { enabled: true, gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, balance: 0, limiter: true, preset: 'flat', hp: null },
  customPresets: [],
  sidebar: null,
  syncOn: false,
  // Design Lab (1.19): свой плеер ПК (.glowplayer v2), тема телефона (.glowtheme v3), мои пресеты.
  playerLook: null, labPhone: null, labPresets: [],
  // Glow Flow (1.20): схемы из узлов для телефона (.glowflow v2).
  flow: null,
  // Яндекс Музыка (1.29): онлайн-дополнение выключено, пока его не включат.
  ymOn: false, ymQuality: 'lossless',
  // 1.34: прокси для онлайн-функций; темп и тональность; умный микс; караоке по словам; перевод текстов.
  proxy: '', bpmAuto: true, showBpm: true, smartMix: false, karaokeWords: true, lyrTranslate: false, lyrTransLang: 'auto',
  // Видео (1.26): свечение вокруг кадра, запомненные языки звука и субтитров, размер субтитров.
  videoGlow: 'strong', videoAudioLang: '', videoSubLang: '', videoSubSize: 'm', videoSub2Lang: '', videoDialog: false, videoFit: 'contain', videoUpscale: 'auto', videoAutoSubs: false, videoAutoLang: '', asrModel: '',
};
export const settings = Object.assign({}, DEFAULTS, LS.get('settings', {}));
settings.eq = Object.assign({}, DEFAULTS.eq, settings.eq || {});
// 1.23: 10 полос → параметрический эквалайзер, свои пресеты — тоже.
migrateEq(settings);
// 1.39.1: вид полосы перемотки выбирают; раньше был только выключатель волны.
if (!settings.seekLook) settings.seekLook = settings.waveSeek === false ? 'line' : 'wave';

export const meta = Object.assign(
  { favorites: [], ratings: {}, plays: {}, last: {}, history: [], playlists: [], lyrics: {}, lrcFiles: {}, listenSec: 0, folderCovers: {}, known: {}, rgCalc: {}, smartLists: [], capsules: [], tried: {} },
  LS.get('meta', {}),
);
export const favs = new Set(meta.favorites);
// 1.29: лайки Яндекс Музыки — отдельно от «Избранного» Glow (не уходят на телефон).
export const ymLiked = new Set();
export const isFav = (p) => favs.has(p) || ymLiked.has(p);

export let saveSetT, saveMetaT;
export function saveSettings() {
  clearTimeout(saveSetT);
  // Пока открыт редактор, в настройках временный стиль «__edit» — сохраняем прежний.
  saveSetT = setTimeout(() => LS.set('settings', { ...settings, style: settings.style === '__edit' && editor ? editor.prevStyle : settings.style }), 200);
}
export let editor = null;
export function setEditor(e) { editor = e; }

/** Сохранить настройки, метаданные и очередь сразу, без задержки. */
export function flushNow() {
  clearTimeout(saveSetT); clearTimeout(saveMetaT);
  LS.set('settings', { ...settings, style: settings.style === '__edit' && editor ? editor.prevStyle : settings.style });
  meta.favorites = [...favs];
  rememberKnown(false);
  LS.set('meta', meta);
  saveResume();
}

/** Настройки экрана плеера: у своего стиля они свои, иначе — общие. */
export function vis() {
  const st = STYLES[settings.style];
  if (st && st.user && st.player) return st.player;
  return { backdrop: settings.backdrop, motion: settings.coverMotion, particles: settings.particles };
}
export function saveMeta() {
  clearTimeout(saveMetaT);
  saveMetaT = setTimeout(() => { meta.favorites = [...favs]; rememberKnown(false); LS.set('meta', meta); }, 400);
}

// ================= Состояние =================

export const S = {
  tracks: [], byPath: new Map(), albums: [], albumByKey: new Map(), artists: [], artistByName: new Map(),
  genres: [], folders: [],
  queue: [], qi: -1, orig: null, shuffle: false, repeat: 'off',
  view: { name: 'tracks', param: null }, back: [], viewList: [], viewCtx: {}, vl: null, sel: -1, gsel: -1, pick: new Set(), selFrom: -1,
  palette: null, theme: null,
  lyrics: null, lyricsFor: null, lyIdx: -1,
  sleep: null, scanning: false,
  listened: 0, counted: false, lastTime: 0, errors: 0,
  nowOpen: false, nowLeaving: false, queueOpen: false, mini: false,
  external: new Map(), // треки, перетащенные в окно не из медиатеки
};
/** Экран плеера на виду: открыт или ещё улетает. Свет и краска до конца полёта остаются на нём. */
export const nowShown = () => S.nowOpen || S.nowLeaving;
// Список едет: живые фоны (краска, свет обложки, стили «Живой свет») рисуются вдвое реже (на слабой видеокарте замирают) и отдают её прокрутке.
let scrolledAt = -1e9;
if (typeof document !== 'undefined') document.addEventListener('scroll', (e) => { if (e.target && e.target.id === 'content') scrolledAt = performance.now(); }, { capture: true, passive: true });
export const listMoving = () => performance.now() - scrolledAt < 160 && !nowShown();

export const engine = new CoreEngine(fileSrc);
export const visuals = new Visuals($('#fx'), engine);
export const ambient = new Ambient($('#bg-fx'), engine);

export const track = (i) => {
  const p = S.queue[i];
  if (!p) return null;
  return S.byPath.get(p) || stub(p);
};
export const curTrack = () => track(S.qi);
export const stub = (p) => ({ path: p, title: baseName(p), artist: tl('Файл не найден'), album: '', duration: 0, missing: true });

// ================= Медиатека =================

export function setLibrary(tracks) {
  // 2.0: треки в капсулах времени прячутся; полный список остаётся в S.full.
  S.full = tracks;
  const away = capsuleHides();
  if (away.size) tracks = tracks.filter((t) => !away.has(t.path));
  S.tracks = tracks;
  S.byPath = new Map(tracks.map((t) => [t.path, t]));
  for (const [p, t] of S.external) if (!S.byPath.has(p)) S.byPath.set(p, t);
  // Посчитанная громкость для файлов без тегов ReplayGain.
  for (const t of tracks) if (!t.rg_track && !t.rg_album && meta.rgCalc[t.path] !== undefined) t.rg_track = `${meta.rgCalc[t.path]} dB`;
  rememberKnown();
  const albums = new Map(), artists = new Map(), genres = new Map(), folders = new Map();
  for (const t of tracks) {
    t._s = norm(`${t.title} ${t.artist} ${t.album} ${t.album_artist}`);
    const aa = t.album_artist || t.artist || UNKNOWN_ARTIST;
    const name = t.album || 'Без альбома';
    const key = norm(`${name}\u0001${t.album ? aa : t.folder}`);
    let a = albums.get(key);
    if (!a) { a = { key, name, artist: aa, year: t.year, cover: t.cover, tracks: [], added: 0 }; albums.set(key, a); }
    a.tracks.push(t);
    if (!a.cover && t.cover) a.cover = t.cover;
    if (!a.year && t.year) a.year = t.year;
    a.added = Math.max(a.added, t.added || 0);
    t._album = key;

    const ar = t.artist || UNKNOWN_ARTIST;
    let r = artists.get(ar);
    if (!r) { r = { name: ar, tracks: [], albums: new Set(), cover: null }; artists.set(ar, r); }
    r.tracks.push(t); r.albums.add(key);
    if (!r.cover && t.cover) r.cover = t.cover;
    if (aa !== ar) {
      let r2 = artists.get(aa);
      if (!r2) { r2 = { name: aa, tracks: [], albums: new Set(), cover: null }; artists.set(aa, r2); }
      r2.albums.add(key);
      if (!r2.cover && t.cover) r2.cover = t.cover;
    }

    const g = t.genre || '';
    if (g) { if (!genres.has(g)) genres.set(g, []); genres.get(g).push(t); }
    if (!folders.has(t.folder)) folders.set(t.folder, []);
    folders.get(t.folder).push(t);
  }
  const byTrackNo = (x, y) => (x.disc_no || 0) - (y.disc_no || 0) || (x.track_no || 0) - (y.track_no || 0) || coll.compare(x.title, y.title);
  for (const a of albums.values()) a.tracks.sort(byTrackNo);
  S.albums = [...albums.values()].sort((x, y) => coll.compare(x.name, y.name));
  S.albumByKey = albums;
  for (const r of artists.values()) r.tracks.sort((x, y) => coll.compare(x.album, y.album) || byTrackNo(x, y));
  S.artists = [...artists.values()].filter((r) => r.tracks.length || r.albums.size).sort((x, y) => coll.compare(x.name, y.name));
  S.artistByName = artists;
  S.genres = [...genres.entries()].map(([name, list]) => ({ name, tracks: list })).sort((x, y) => coll.compare(x.name, y.name));
  S.folders = [...folders.entries()].map(([path, list]) => ({ path, tracks: list.sort(byTrackNo) })).sort((x, y) => coll.compare(folderName(x.path), folderName(y.path)) || coll.compare(x.path, y.path));
}

export const SORTS = {
  title: 'По названию', artist: 'По исполнителю', album: 'По альбому', added: 'Недавно добавленные',
  duration: 'По длительности', plays: 'По прослушиваниям', rating: 'По оценке', bpm: 'По темпу (BPM)', key: 'По тональности',
};
/** Порядок в альбомах, папках, избранном и плейлистах (2.1.1): у каждого раздела свой, у плейлиста — у каждого. */
export const sortOf = (key, def = 'own') => (settings.sorts || {})[key] || def;
export function sortGroups(list, key) {
  const plays = (x) => x.tracks.reduce((s, t) => s + (meta.plays[t.path] || 0), 0);
  const by = {
    artist: (x, y) => coll.compare(x.artist, y.artist) || String(x.year || '').localeCompare(String(y.year || '')) || coll.compare(x.name, y.name),
    year: (x, y) => String(y.year || '').localeCompare(String(x.year || '')) || coll.compare(x.name, y.name),
    added: (x, y) => y.k - x.k, plays: (x, y) => y.k - x.k, count: (x, y) => y.k - x.k,
  }[key];
  if (!by) return list;
  // Число для сортировки считаем один раз: медиатека бывает на тысячи альбомов.
  const num = { added: (x) => x.tracks.reduce((m, t) => Math.max(m, t.added || 0), 0), plays, count: (x) => x.tracks.length }[key];
  return num ? list.map((x) => ({ x, k: num(x) })).sort(by).map((o) => o.x) : list.slice().sort(by);
}
const camKey = (t) => { const c = camelot(keyOf(t)); return c ? parseInt(c, 10) * 2 + (c.endsWith('B') ? 1 : 0) : 1e3; };
export function sortTracks(list, key) {
  const a = list.slice();
  const by = {
    title: (x, y) => coll.compare(x.title, y.title),
    artist: (x, y) => coll.compare(x.artist, y.artist) || coll.compare(x.album, y.album) || (x.track_no - y.track_no),
    album: (x, y) => coll.compare(x.album, y.album) || (x.disc_no - y.disc_no) || (x.track_no - y.track_no),
    added: (x, y) => (y.added || 0) - (x.added || 0),
    duration: (x, y) => (y.duration || 0) - (x.duration || 0),
    plays: (x, y) => (meta.plays[y.path] || 0) - (meta.plays[x.path] || 0),
    rating: (x, y) => (meta.ratings[y.path] || 0) - (meta.ratings[x.path] || 0) || coll.compare(x.title, y.title),
    // 1.34: без темпа — в конце; тональность — по кругу Camelot (соседние сводятся).
    bpm: (x, y) => (bpmOf(x) || 1e4) - (bpmOf(y) || 1e4) || coll.compare(x.title, y.title),
    key: (x, y) => camKey(x) - camKey(y) || (bpmOf(x) || 1e4) - (bpmOf(y) || 1e4),
  }[key] || ((x, y) => coll.compare(x.title, y.title));
  return a.sort(by);
}

