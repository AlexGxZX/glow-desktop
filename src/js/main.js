// Glow для ПК — точка входа: запуск и связывание модулей.

import { I } from './icons.js';
import { initI18n } from './i18n.js';
import { STYLES, applyTheme } from './theme.js';
import { registerCustom } from './editor.js';
import { createStudio } from './studio.js';
import { mountKit, onKit } from './stylekit.js';
import { confirmModal, freshTags, openModal, promptModal } from './dialogs.js';
import { indexLrcFolder, relinkDialog } from './features.js';
import { bindUi } from './handlers.js';
import { applyDesktop, scan, watchFolders } from './library.js';
import { closeNow, next, playTracks, prev, renderWave, restoreResume, togglePlay, updateButtons, updateNowPlaying } from './player.js';
import { dropLook, setAppIcon } from './settings.js';
import { startTimeStyle } from './timestyle.js';
import { normalizeSidebar, renderSidebar } from './sidebar.js';
import { S, ambient, curTrack, editor, engine, saveSettings, setLibrary, settings, visuals, setEditor } from './state.js';
import { applyAudio, applyVisualSettings, backgroundTheme, refreshTheme } from './ui.js';
import { ROW, setDensity, setRowStyle, $, LANG, TAURI, esc, invoke, toast, picSrc } from './util.js';
import { render } from './views.js';
import { checkUpdates } from './updates.js';
import { applyProxy, initOnline } from './online.js';
import { initBpmKey } from './bpmkey.js';
import { initYandex } from './yandex.js';
import { initDrop, openFiles } from './collection.js';
import { initSync } from './sync.js';
import { initConnect } from './connect.js';
import { initHearing } from './hearing.js';
import { loadQual } from './quality.js';
import { qualReady } from './tidy.js';
import { initRadial } from './radial.js';
import { initEarTest } from './eartest.js';
import { initBooks } from './books.js';
import { initPlaces } from './places.js';
import { initKaraoke } from './karaoke.js';
import { initOut } from './output.js';
import { initPad } from './pad.js';
import { applyMiniSkin, leaveMiniSkin } from './miniskins.js';
import { initTips } from './tips.js';
import { initWeather } from './weather.js';
import { initHoliday } from './newyear.js';
import { initMaps } from './songmap.js';
import { initPrint } from './print.js';
import { initMood } from './mood.js';
import { initEar } from './ear.js';
import { initMirror } from './mirror.js';
import { initModes } from './modes.js';
import { initRadio } from './radio.js';
import { initVoice } from './voice.js';
import { scheduleTaste } from './similar.js';
import { initDj } from './djui.js';
import { initStage, placeStage } from './stage.js';
import { initStart, markFresh } from './start.js';
import { initAlive } from './alive.js';
import { endSplash, startSplash } from './splash.js';
import { initRare } from './rare.js';
import { initCapsules } from './capsule.js';
import { initExtra } from './extra.js';
import { initOutside } from './outside.js';
import { initKnow } from './know.js';
import { initWorld3d } from './world3d.js';
import { glideTo, initGlide } from './glide.js';
import { syncObjects } from './objview.js';
import { bootDesk, initDesks } from './desks.js';
import { restoreTabs } from './tabs.js';

// Перевод интерфейса включается до первой отрисовки.
initI18n();

// ================= Material 3: формы, волна от клика =================

/** Многоугольники с одинаковым числом точек — CSS плавно перетекает между ними. */
export function shapePolygon(fn, n = 72) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = fn(a);
    pts.push(`${(50 + r * 50 * Math.cos(a)).toFixed(2)}% ${(50 + r * 50 * Math.sin(a)).toFixed(2)}%`);
  }
  return `polygon(${pts.join(',')})`;
}

export function initShapes() {
  const st = document.documentElement.style;
  st.setProperty('--shape-circle', shapePolygon(() => 1));
  st.setProperty('--shape-cookie', shapePolygon((a) => 0.9 + 0.1 * Math.cos(9 * a)));
  st.setProperty('--shape-flower', shapePolygon((a) => 0.84 + 0.16 * Math.cos(6 * a)));
  // Скруглённый квадрат (суперэллипс).
  st.setProperty('--shape-soft', shapePolygon((a) => {
    const c = Math.abs(Math.cos(a)), s2 = Math.abs(Math.sin(a));
    return 0.96 / Math.pow(Math.pow(c, 4) + Math.pow(s2, 4), 0.25);
  }));
}

export function bindRipple() {
  document.addEventListener('pointerdown', (e) => {
    if (!document.body.classList.contains('md3') || settings.animations === false || e.button !== 0) return;
    const host = e.target.closest('.btn, .nav, .chip, .mi, .icon-btn, .row, .lrow, .q-item, .style-card');
    if (!host) return;
    const r = host.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    const sp = document.createElement('span');
    sp.className = 'ripple';
    sp.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    host.appendChild(sp);
    setTimeout(() => sp.remove(), 600);
  }, true);
}

/** Блик стекла и перелив голографии следуют за мышкой. */
export function bindPointerLight() {
  let raf = 0, mx = 0, my = 0;
  window.addEventListener('pointermove', (e) => {
    mx = e.clientX; my = e.clientY;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const b = document.body.classList;
      if (!b.contains('liquid') && !b.contains('holo-style')) return;
      const st = document.documentElement.style;
      st.setProperty('--mx', `${mx}px`);
      st.setProperty('--my', `${my}px`);
      const hx = mx / window.innerWidth, hy = my / window.innerHeight;
      st.setProperty('--hx', hx.toFixed(3));
      st.setProperty('--hy', hy.toFixed(3));
      st.setProperty('--holo-tilt', `${((hx - 0.5) * 120).toFixed(1)}deg`);
    });
  }, { passive: true });
}

/** Шапка при прокрутке: название раздела, «Слушать» и «Наверх». */
export function bindScrollHead() {
  initGlide();
  initMirror();
  const c = $('#content'), head = $('#scroll-head');
  const upd = () => {
    // Шапка меняется раз за прокрутку, а событие приходит на каждом кадре: лишний раз страницу не трогаем.
    const title = c.scrollTop > 180 ? $('.view-head .display', c) : null;
    // В настройках вместо шапки прилипают вкладки.
    const show = !!title && !c.querySelector('.set-tabs, .flt.on, .flt.find');
    head.classList.toggle('show', show);
    // Шапка списка тоже прилипает: плашка встаёт под ней, а не поверх названий столбцов.
    if (show) head.classList.toggle('low', !!c.querySelector('.tl-head'));
    if (show) {
      const name = $('#sh-title'), play = $('#sh-play'), look = S.viewList.length ? '' : 'none';
      if (name.textContent !== title.textContent) name.textContent = title.textContent;
      if (play.style.display !== look) play.style.display = look;
    }
  };
  c.addEventListener('scroll', upd, { passive: true });
  $('#sh-top').onclick = () => glideTo(c, 0, { tau: 110, near: 6 });
  $('#sh-play').onclick = () => { if (S.viewList.length) playTracks(S.viewList, 0); };
}

// ================= Мини-плеер и системная панель =================

export function setMini(on) {
  S.mini = on;
  if (on && S.nowOpen) closeNow();
  document.body.classList.toggle('mini', on);
  invoke('set_mini', { mini: on }).catch(() => {});
  // 1.32: скин мини-плеера (окно по размеру устройства, прозрачное) или классический вид.
  if (on) applyMiniSkin(); else leaveMiniSkin();
  placeStage();
  setTimeout(() => S.vl && S.vl.update(true), 300);
}

export function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const t = curTrack();
  if (!t) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist || '', album: t.album || '',
      artwork: t.cover ? [{ src: picSrc(t.cover, 512), sizes: '512x512' }] : [],
    });
  } catch { /* ignore */ }
}

export function bindMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const h = (a, f) => { try { ms.setActionHandler(a, f); } catch { /* не поддерживается */ } };
  h('play', () => { if (!engine.playing) togglePlay(); });
  h('pause', () => engine.pause());
  h('previoustrack', prev);
  h('nexttrack', next);
  h('seekto', (d) => engine.seek(d.seekTime));
  h('seekbackward', () => engine.seek(engine.time - 10));
  h('seekforward', () => engine.seek(engine.time + 10));
}

// ================= Запуск =================

export async function init() {
  settings.sidebar = normalizeSidebar(settings.sidebar);
  registerCustom();
  if (!STYLES[settings.style]) settings.style = 'aura';
  setEditor(createStudio({
    settings, I, esc, toast, openModal, confirmModal, promptModal, invoke,
    refreshTheme, applyVisualSettings, saveSettings,
    dropLook, getPalette: () => S.palette,
    afterClose: () => { if (S.view.name === 'settings') render($('#content').scrollTop); },
  }));
  bindUi();
  initShapes();
  bindRipple();
  bindPointerLight();
  bindScrollHead();
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (settings.md3Mode === 'system') refreshTheme(); });
  }
  bindMediaSession();
  applyAudio();
  setDensity(settings.listSize, settings.gridSize);
  // Свой стиль: свет, слои и высота строк. Готовым стилям всё это не нужно.
  onKit((layers) => {
    if (layers) mountKit();
    syncObjects(layers);
    if (setRowStyle((layers && layers.size && layers.size.row) || 0) && S.vl && S.vl.box.isConnected) { S.vl.box.style.height = `${S.vl.count * ROW}px`; S.vl.update(true); }
  });
  applyVisualSettings();
  S.theme = applyTheme(settings, null);
  bootDesk(); // у рабочего места свой размер окна (2.5)
  startSplash(); // под заставкой грузится медиатека (1.40.1)
  initAlive();
  visuals.setTheme(backgroundTheme(S.theme));
  ambient.set(S.theme.fx || (settings.styleMotifs !== false ? S.theme.motif : null), S.theme, settings.animations);
  renderSidebar();
  updateButtons();

  let lib = [];
  try { lib = await invoke('load_library'); } catch (e) { console.warn(e); }
  markFresh(); // новая установка (1.40) или удалённые настройки (2.1.1): короткое меню и выбор режима
  applyProxy(); // прокси для онлайн-функций (1.34) — до первых запросов в сеть
  initYandex(); // треки Яндекса из очереди и истории (1.29)
  initBpmKey();
  initMaps();
  initPrint(renderWave);
  initMood();
  initRadio(); initVoice(); // ведущий и голосовые команды (2.2)
  initModes(); // работа, игра, вечеринка, сон (2.2)
  let fresh = 0;
  engine.addEventListener('trackchange', () => { clearTimeout(fresh); fresh = setTimeout(() => freshTags(curTrack()), 2500); });
  initEar(); // настроение по звуку и словам (2.2)
  scheduleTaste(60000);
  initDj(); // темп и тональность (1.34)
  setLibrary(lib || []);
  setTimeout(() => loadQual(qualReady), 4000);
  render(restoreTabs()); // вкладки прошлого запуска (2.5)
  const rv = await invoke('revive_take').catch(() => null);
  restoreResume(rv && rv.at ? rv : null);
  if (rv && rv.at) setTimeout(() => toast('Окно Glow перестало работать и открылось заново', 5000), 1500);
  updateNowPlaying();
  initDesks();
  refreshTheme().finally(() => endSplash());
  indexLrcFolder();
  applyDesktop();
  watchFolders();
  setTimeout(() => checkUpdates(false), 8000);
  invoke('set_ui_lang', { lang: LANG }).catch(() => {});
  initOnline();
  initDrop();
  // Glow открыли двойным щелчком по файлу (1.25.2); если окно уже было открыто — файл приходит событием.
  invoke('open_files_take').then((p) => { if (p && p.length) endSplash(true); openFiles(p, { cold: true }); }).catch(() => {});
  if (TAURI) TAURI.event.listen('open-files', (e) => openFiles(e.payload || []));
  initSync();
  initConnect();
  initHearing();
  initBooks(); initRadial(); initEarTest(); initPlaces(); // книги, места, скорость, пульт (2.3)
  initKaraoke(); // голос отдельно от музыки (1.38)
  initOut(); // эксклюзивный режим и второе устройство (1.38)
  initPad();
  initTips();
  initWeather();
  initStage();
  initHoliday();
  initRare();
  initWorld3d();
  initExtra();
  initOutside(); // обои, заставка, виджет OBS, подсветка (2.4)
  initCapsules();
  initKnow();
  initStart();
  startTimeStyle();
  if (settings.scanOnStart && settings.folders.length) scan();
  else setTimeout(() => relinkDialog(false), 800);
  // Своя иконка окна; ярлыки уже обновлены при выборе, их не трогаем.
  if (settings.appIcon && settings.appIcon !== 'glow') setAppIcon(settings.appIcon, false);
}

init();

