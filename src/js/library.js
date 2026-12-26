// Glow для ПК — library.js (часть интерфейса, вынесена из main.js).

import { loadQual } from './quality.js';
import { qualReady } from './tidy.js';
import { relinkDialog } from './features.js';
import { next, playTracks, prev, setVolume, toggleFav, toggleMute, togglePlay, updateButtons, updateNowPlaying } from './player.js';
import { S, curTrack, engine, favs, isFav, flushNow, meta, saveSettings, setLibrary, settings } from './state.js';
import { $, TAURI, invoke, toast, tracksWord } from './util.js';
import { gameNotify, hotkeysForRust } from './game.js';
import { voiceListen } from './voice.js';
import { render } from './views.js';
import { videoMedia } from './video.js';
import { keepPics } from './ui.js';

// ================= Медиатека: сканирование =================

export async function addFolder() {
  const p = await invoke('pick_folder').catch(() => null);
  if (!p) return;
  if (settings.folders.includes(p)) { toast('Эта папка уже добавлена'); return; }
  settings.folders.push(p);
  saveSettings();
  watchFolders();
  if (S.view.name === 'settings') render($('#content').scrollTop);
  scan();
}

/** Нашлось ровно то, что уже показано: те же файлы с теми же тегами. */
export function sameLibrary(tracks) {
  const now = S.full || S.tracks;
  if (tracks === now) return true;
  if (tracks.length !== now.length) return false;
  const had = new Map(now.map((t) => [t.path, t]));
  for (const t of tracks) {
    const o = had.get(t.path);
    if (!o) return false;
    for (const k in t) {
      if (o[k] === t[k] || (o[k] == null && t[k] == null)) continue;
      // Громкость без тега Glow посчитал сам (setLibrary).
      if (k === 'rg_track' && t[k] == null && meta.rgCalc[t.path] !== undefined) continue;
      if (t[k] && typeof t[k] === 'object' && JSON.stringify(o[k]) === JSON.stringify(t[k])) continue;
      return false;
    }
  }
  return true;
}

// Этим разделам состав медиатеки не важен: их не перерисовываем (там может быть недописанный текст).
const ALONE = ['lab', 'flow', 'video', 'yandex', 'connect', 'catalog', 'home3d', 'know'];
/** Раздел после сканирования: место прокрутки и обложки остаются, меняется только то, что изменилось. */
export function redraw() {
  if (ALONE.includes(S.view.name)) return;
  const c = $('#content');
  const old = document.createElement('div');
  const top = c.scrollTop;
  old.append(...c.childNodes);
  render(top);
  keepPics(old, c);
}

export async function scan(quiet = false) {
  if (S.tidying) return; // файлы как раз раскладываются по папкам: перечитаем после
  if (S.scanning) { S.rescan = true; return; }
  if (!settings.folders.length) { setLibrary([]); render(); return; }
  S.scanning = true;
  S.lastScan = Date.now();
  const st0 = $('#scan-status');
  if (st0 && !quiet) { st0.classList.remove('hidden'); st0.innerHTML = 'Сканирую…<div class="scan-bar"><div></div></div>'; }
  if (!S.tracks.length) render();
  try {
    const tracks = await invoke('scan_library', { folders: settings.folders, excluded: settings.excluded });
    // 1.39.4: на диске всё по-прежнему — экран не трогаем.
    if (S.tracks.length && sameLibrary(tracks)) { setTimeout(() => relinkDialog(false), 400); return; }
    const before = S.tracks.length;
    const old = new Set(S.tracks.map((t) => t.path));
    setLibrary(tracks);
    setTimeout(() => loadQual(qualReady), 1500);
    redraw();
    const diff = tracks.length - before;
    const added = tracks.filter((t) => !old.has(t.path));
    if (before && added.length === 1 && diff === 1) toast(`Добавлен трек: ${added[0].title}`);
    else if (before && diff) toast(diff > 0 ? `Новых треков: ${diff}` : `Убрано треков: ${-diff}`);
    else if (!before) toast(`Найдено: ${tracksWord(tracks.length)}`);
    updateNowPlaying();
    setTimeout(() => relinkDialog(false), 400);
  } catch (e) {
    toast(`Не удалось просканировать: ${e}`);
  } finally {
    S.scanning = false;
    const st1 = $('#scan-status');
    if (st1) st1.classList.add('hidden');
    if (!S.tracks.length) render();
    if (S.rescan) { S.rescan = false; setTimeout(() => scan(true), 300); }
  }
}

/** Следить за папками медиатеки: новые, удалённые и изменённые файлы подхватываются сами. */
export function watchFolders() {
  invoke('watch_folders', { folders: settings.watchFolders ? settings.folders : [] }).catch((e) => console.warn('watch', e));
}

/** Команды из трея, глобальных клавиш и кнопок на миниатюре в панели задач. */
export function onMedia(action) {
  // 1.25.1: Rust уже сделал это прямо в ядре (окно за игрой могло отвечать с задержкой) — здесь только показать.
  if (action.startsWith('did-')) { mediaDone(action.slice(4)); return; }
  // Открыто видео (1.26): пауза, перемотка — ему; громкость — общая.
  if (videoMedia(action)) return;
  switch (action) {
    case 'play': if (curTrack()) { const was = engine.playing; togglePlay(); gameNotify(was ? 'pause' : 'play'); } else if (S.tracks.length) playTracks(S.tracks, 0); break;
    // Кнопки Windows (Game Bar, окно громкости): отдельно «играть» и «пауза».
    case 'resume': if (curTrack()) { if (!engine.playing) togglePlay(); } else if (S.tracks.length) playTracks(S.tracks, 0); break;
    case 'pause': engine.pause(); break;
    case 'show': gameNotify('track'); break;
    case 'mute': toggleMute(true); gameNotify('mute'); break;
    case 'voice': voiceListen(); break;
    case 'next': next(); break;
    case 'prev': prev(); break;
    case 'stop': engine.stop(); break;
    case 'volup': setVolume(settings.volume + 0.05); toast(`Громкость ${Math.round(settings.volume * 100)}%`, 900); gameNotify('volume'); break;
    case 'voldown': setVolume(settings.volume - 0.05); toast(`Громкость ${Math.round(settings.volume * 100)}%`, 900); gameNotify('volume'); break;
    case 'like': {
      const t = curTrack();
      if (t) { toggleFav(t.path); if (!t.ym) toast(favs.has(t.path) ? `«${t.title}» в избранном` : `«${t.title}» убран из избранного`, 1500); gameNotify(isFav(t.path) ? 'like' : 'unlike'); }
      break;
    }
    default: break;
  }
}

function mediaDone(what) {
  const [k, v] = what.split(':');
  if (k === 'play' || k === 'pause') { if (engine.rust) engine._playing = k === 'play'; updateButtons(); gameNotify(k); return; }
  if (k === 'vol') { setVolume(+v); toast(`Громкость ${Math.round(settings.volume * 100)}%`, 900); gameNotify('volume'); return; }
  if (k === 'mute') { settings.muted = v === '1'; engine.setMuted(settings.muted); saveSettings(); updateButtons(); gameNotify('mute'); }
  // next: ядро перешло на подготовленный трек, окно узнает об этом из audio-advanced.
}

export async function applyDesktop() {
  invoke('set_close_to_tray', { on: !!settings.closeToTray }).catch(() => {});
  try {
    const busy = await invoke('set_global_hotkeys', { on: !!settings.globalHotkeys, media: !!settings.mediaKeys, keys: hotkeysForRust() });
    S.hotkeysBusy = busy || [];
  } catch { S.hotkeysBusy = []; }
}

if (TAURI) {
  TAURI.event.listen('media', (e) => onMedia(e.payload));
  TAURI.event.listen('library-changed', () => {
    clearTimeout(S.watchT);
    S.watchT = setTimeout(() => scan(true), 600);
  });
  // Сетевые диски и флешки не всегда сообщают об изменениях — при возврате в окно проверяем, если давно не сканировали.
  window.addEventListener('focus', () => {
    if (settings.watchFolders && settings.folders.length && Date.now() - (S.lastScan || 0) > 5 * 60 * 1000) scan(true);
  });
  TAURI.event.listen('before-quit', () => flushNow());
  TAURI.event.listen('scan-progress', (e) => {
    const [done, total] = e.payload;
    const st = $('#scan-status');
    if (st) st.innerHTML = `Сканирую: ${done} / ${total}<div class="scan-bar"><div style="width:${total ? (done / total) * 100 : 0}%"></div></div>`;
  });
}

