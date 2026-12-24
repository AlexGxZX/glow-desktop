// Glow для ПК — expstage.js (2.0): «Экспериментальные» стили на настоящих материалах.
// У каждого два экрана плеера: обычный и сцена во весь экран. Сама сцена — в папке exp,
// она подгружается при первом открытии.

import { t as tl } from './i18n.js';
import { kinoOn } from './kinetic.js';
import { S, curTrack, nowShown, saveSettings, settings, visuals } from './state.js';
import { $, toast } from './util.js';

export const EXP_STYLES = ['notebook', 'graffiti', 'kintsugi', 'vhs'];
export const hasScene = (id = settings.style) => EXP_STYLES.includes(id);

let host = null, open = '', broken = false;

const want = () => (hasScene() && settings.expScene !== false && !broken && nowShown() && !S.mini && !kinoOn()
  && !document.body.classList.contains('vid-open') && curTrack() ? settings.style : '');

/** Показать или убрать сцену: зовётся при открытии плеера, смене стиля и трека, кинотексте и видео. */
export function placeExp() {
  const n = $('#now'), id = want();
  n.classList.toggle('has-exp', hasScene());
  const b = $('#now-scene');
  b.classList.toggle('on', !!id);
  b.title = tl(settings.expScene !== false ? 'Обычный экран плеера' : 'Сцена во весь экран');
  if (id === open) return;
  // Уходящий экран остаётся как был: сцена не должна мигнуть обычным видом.
  if (!id && S.nowLeaving) return;
  open = id;
  n.classList.toggle('exp', !!id);
  if (id) visuals.stop(); else if (S.nowOpen) visuals.start();
  if (!id) { host?.closeScene(); return; }
  n.classList.remove('exp-ready');
  (host ? Promise.resolve(host) : import('./exp/host.js')).then((h) => {
    host = h;
    h.failed(fail);
    if (open === id) return h.openScene(id);
  }).catch((e) => { console.error('scene', e); fail(); });
}

function fail() {
  broken = true;
  host?.closeScene(true);
  placeExp();
  toast(tl('Сцена не запустилась, показываю обычный экран'));
}

export function toggleScene() {
  broken = false;
  settings.expScene = settings.expScene === false;
  saveSettings();
  placeExp();
}
export const refitScene = () => host?.refit();
export const expState = () => host?.sceneState();
