// Игровой режим (1.24): всплывашка поверх игры, Glow в Game Bar / окне громкости Windows (SMTC),
// свои глобальные клавиши. Rust-часть — src-tauri/src/game.rs.
import { t } from './i18n.js';
import { comboFromEvent, hotkeyMap } from './pure.js';
import { S, curTrack, engine, settings } from './state.js';
import { TAURI, UNKNOWN_ARTIST, invoke, picSrc } from './util.js';

const accent = () => getComputedStyle(document.body).getPropertyValue('--accent-rgb').trim() || '140 120 255';

/**
 * Показать всплывашку. kind: track, play, pause, volume, like, unlike, mute.
 * test = true — показать сразу, даже если Glow впереди (кнопка «Проверить»).
 */
export function gameNotify(kind, test = false) {
  if (!TAURI || (!test && settings.gameOverlay === 'off')) return;
  // Открыто меню геймпада — оно в том же окне, всплывашка его не перекрывает.
  if (S.padMenu && !test) return;
  const tr = curTrack();
  if (!tr && kind !== 'volume' && kind !== 'mute') return;
  const p = {
    kind,
    title: tr ? tr.title : 'Glow',
    sub: tr ? (tr.artist || UNKNOWN_ARTIST) : '',
    cover: tr && tr.cover ? picSrc(tr.cover, 512) : '',
    accent: accent(),
    volume: settings.muted ? 0 : settings.volume,
    label: {
      track: t('Сейчас играет'), play: t('Играет'), pause: t('Пауза'), volume: `${t('Громкость')} ${Math.round(settings.volume * 100)}%`,
      like: t('В избранном'), unlike: t('Убран из избранного'), mute: settings.muted ? t('Звук выключен') : t('Звук включён'),
    }[kind] || '',
    ms: kind === 'track' ? 4000 : 2200,
    light: document.body.classList.contains('light'),
  };
  invoke('overlay_show', { payload: p, mode: test ? 'test' : settings.gameOverlay || 'games', pos: settings.gameOverlayPos || 'tr' }).catch(() => {});
}

let lastPath = null;

/** Сведения для Windows (Game Bar, окно громкости, экран блокировки). */
export function smtcSync() {
  if (!TAURI) return;
  if (settings.gameSmtc === false) { if (lastPath !== '') { lastPath = ''; invoke('smtc_update', { title: '', artist: '', album: '', cover: '', state: 'none' }).catch(() => {}); } return; }
  const tr = curTrack();
  const state = tr ? (engine.playing ? 'playing' : 'paused') : 'none';
  const changed = tr && tr.path !== lastPath;
  lastPath = tr ? tr.path : null;
  invoke('smtc_update', {
    title: changed ? tr.title : '', artist: changed ? tr.artist || '' : '', album: changed ? tr.album || '' : '',
    cover: changed && tr.cover ? tr.cover : '', state,
  }).catch(() => {});
}

/** Сброс, чтобы следующий smtcSync заново отправил трек (после смены настройки). */
export function smtcReset() { lastPath = null; smtcSync(); }

// ---------- Запись своей клавиши ----------

let capture = null;

export function hotkeysForRust() { return hotkeyMap(settings.hotkeys); }

/**
 * Ждать сочетание для действия. На время записи глобальные клавиши снимаются, иначе Windows
 * перехватит уже занятое сочетание и Glow его не увидит.
 * done(combo|''|null): '' — очистить (Backspace/Delete), null — отмена (Escape).
 */
export function captureHotkey(done) {
  stopCapture();
  invoke('set_global_hotkeys', { on: false, media: false, keys: null }).catch(() => {});
  const onKey = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { finish(null); return; }
    if ((e.code === 'Backspace' || e.code === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) { finish(''); return; }
    const c = comboFromEvent(e);
    if (c) finish(c);
  };
  const finish = (v) => { stopCapture(); done(v); };
  window.addEventListener('keydown', onKey, true);
  capture = { onKey, done };
}

export function stopCapture() {
  if (!capture) return;
  window.removeEventListener('keydown', capture.onKey, true);
  capture = null;
}

export const capturing = () => !!capture;
