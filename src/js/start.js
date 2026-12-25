// Glow для ПК — start.js (1.40): первый запуск, режим Glow и знакомство с функциями по ходу дела.
// Окно выбора видит только новая установка: у тех, у кого уже есть настройки, ничего не меняется.
// Модуль не трогает settings на верхнем уровне (иначе цикл импортов → TDZ).

import { topModal } from './dialogs.js';
import { t as tl } from './i18n.js';
import { karaokeOn } from './karaoke.js';
import { bigOn } from './kinetic.js';
import { afterSetting } from './settings.js';
import { renderSidebar, shortSidebar } from './sidebar.js';
import { showSetting } from './setpages.js';
import { DEFAULTS, FRESH, S, favs, saveSettings, settings } from './state.js';
import { offerTour, tipsState } from './tips.js';
import { toastUndo } from './undo.js';
import { $ } from './util.js';
import { render } from './views.js';

// ================= Режим Glow =================

/** Чем режимы отличаются. Стиль, цвет, звук и папки режим не трогает. */
const EFFECTS = ['quality', 'particles', 'partCount', 'unilight', 'luxPower', 'realGlass', 'ink', 'inkPower', 'coverDust', 'motionCovers', 'liveCover', 'livePower',
  'styleMotifs', 'coverMotion', 'coverStrength', 'ringStrength', 'director', 'letters', 'lyrMood', 'mapAuto', 'bpmAuto', 'instLight'];
const PLAIN = { quality: 'low', particles: false, unilight: false, realGlass: 'off', ink: 'off', coverDust: false, motionCovers: false, liveCover: false,
  styleMotifs: false, coverMotion: 'none', director: false, letters: false, lyrMood: false, mapAuto: false, bpmAuto: false, instLight: false };
const MAX = { quality: 'high', partCount: 1.4, luxPower: 0.9, realGlass: 'all', inkPower: 0.9, livePower: 0.8, coverStrength: 0.7, ringStrength: 0.7, instLight: true };

/** «Самое лёгкое» (2.1.1) гасит ещё и это. Прежние значения лежат в settings.bareWas и возвращаются вместе с другим режимом. */
const BARE = { animations: false, smoothScroll: false, holiday: false, rareDays: false, splash: false, alive: false, trackPrint: false, backdrop: 'none', scene: 'none', nowBg: 'design', glow: 0, weather: 'off', style: 'softdark' };

export const MODES = {
  bare: ['Самое лёгкое', 'Выключено всё: эффекты, анимации, фон, праздники. Самый простой стиль для очень слабого компьютера'],
  plain: ['Просто плеер', 'Спокойный вид без эффектов. Меньше всего памяти, легко даже слабому компьютеру'],
  beauty: ['Красиво', 'Свечение, живая обложка и краска в цветах музыки. Подходит почти всем'],
  max: ['Всё на максимум', 'Все эффекты на полную и все настройки сразу. Нужна хорошая видеокарта'],
};

/** Набор настроек режима: всё, что в нём не названо, — как у Glow по умолчанию. */
export function modeValues(id) {
  const own = id === 'bare' ? { ...PLAIN, coverStrength: 0, ringStrength: 0 } : id === 'plain' ? PLAIN : id === 'max' ? MAX : {};
  return Object.fromEntries(EFFECTS.map((k) => [k, k in own ? own[k] : k in DEFAULTS ? DEFAULTS[k] : true]));
}

/** Какой режим включён сейчас; '' — настройки свои. */
export function modeNow() {
  const same = (k, v) => (settings[k] === undefined ? (k in DEFAULTS ? DEFAULTS[k] : true) : settings[k]) === v;
  // Свет по инструментам появился в 2.1: у тех, кто выбрал режим раньше, он выключен, и режим от этого не «свой».
  if (settings.bareWas && Object.entries({ ...modeValues('bare'), ...BARE }).every(([k, v]) => k === 'style' || same(k, v))) return 'bare';
  return Object.keys(MODES).find((id) => id !== 'bare' && Object.entries(modeValues(id)).every(([k, v]) => k === 'instLight' || same(k, v))) || '';
}

/** Всё, что меняет режим: «Самое лёгкое» прячет прежние стиль, фон и анимации, любой другой их возвращает. */
function modeSet(id) {
  const vals = modeValues(id);
  if (id === 'bare') return { ...vals, ...BARE, bareWas: settings.bareWas || Object.fromEntries(Object.keys(BARE).map((k) => [k, settings[k]])) };
  if (!settings.bareWas) return vals;
  // Что человек поменял сам, пока было включено «Самое лёгкое», остаётся.
  const back = Object.entries(settings.bareWas).filter(([k]) => k in BARE && settings[k] === BARE[k]);
  return { ...vals, ...Object.fromEntries(back), bareWas: null };
}

function putEffects(vals) {
  const extra = Object.keys(BARE).filter((k) => k in vals && vals[k] !== settings[k]);
  Object.assign(settings, vals);
  for (const k of extra) afterSetting(k, false);
  for (const k of ['quality', 'styleMotifs', 'letters', 'lyrMood', 'mapAuto', 'bpmAuto']) afterSetting(k, false);
  if (S.view.name === 'settings') render($('#content').scrollTop);
}

/** Сменить режим в настройках: одним нажатием и с возможностью вернуть. */
export function setGlowMode(id) {
  if (!MODES[id] || modeNow() === id) return;
  const was = Object.fromEntries([...EFFECTS, ...Object.keys(BARE), 'bareWas'].map((k) => [k, settings[k]]));
  putEffects(modeSet(id));
  toastUndo(`${tl('Режим Glow')}: ${tl(MODES[id][0])}`, () => putEffects(was));
}

// ================= Первый запуск =================

/** Новая установка или удалённые данные: настроек нет совсем (список треков мог остаться). Зовётся до первой отрисовки меню. */
export function markFresh() {
  if (!FRESH || window.__GLOW_NO_WELCOME) return;
  settings.welcome = 'ask';
  settings.tipsGuide = true;
  settings.sidebar = shortSidebar();
  renderSidebar();
  saveSettings();
}

const art = `<div class="wl-win"><i class="wl-side"></i><i class="wl-lux"></i><i class="wl-ring"></i><i class="wl-ring b"></i>
  <span class="wl-dots">${'<i></i>'.repeat(9)}</span><i class="wl-cover"></i><i class="wl-line a"></i><i class="wl-line b"></i><i class="wl-bar"></i></div>`;

let el = null;
export const welcomeOpen = () => !!el;

/** Окно выбора. Закрыть его, не выбрав, нельзя: «Красиво» уже под Enter. */
export function openWelcome() {
  if (settings.welcome !== 'ask' || el || S.mini) return false;
  el = document.createElement('div');
  el.id = 'welcome';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="wl-head"><h1 class="display">Каким будет твой Glow?</h1><p>Выбери, с чего начать. Сменить можно в любой момент: Настройки → Вид</p></div>
    <div class="wl-cards">${Object.entries(MODES).map(([id, [name, text]]) => `<button class="wl-card wl-${id}" data-wl="${id}">${art}
      <span class="wl-name">${name}</span><span class="wl-text">${text}</span></button>`).join('')}</div>`;
  document.body.appendChild(el);
  document.body.classList.add('welcoming');
  const cards = [...el.querySelectorAll('.wl-card')];
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-wl]'); if (b) choose(b); });
  // Пока окно открыто, клавиши не доходят до плеера.
  window.addEventListener('keydown', keys, true);
  requestAnimationFrame(() => { if (el) { el.classList.add('on'); el.querySelector('.wl-beauty').focus({ preventScroll: true }); } });
  return true;
}

function keys(e) {
  if (!el || topModal()) return;
  const cards = [...el.querySelectorAll('.wl-card')], i = cards.indexOf(document.activeElement);
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Tab: e.shiftKey ? -1 : 1 }[e.key];
  if (step) { e.preventDefault(); cards[(i + step + cards.length) % cards.length].focus(); }
  if (e.key !== 'Enter' && e.key !== ' ') e.preventDefault();
  e.stopPropagation();
}

function choose(card) {
  if (!el || el.classList.contains('done')) return;
  const id = card.dataset.wl, box = el;
  box.classList.add('done');
  document.body.classList.remove('welcoming');
  card.classList.add('pick');
  window.removeEventListener('keydown', keys, true);
  settings.welcome = 'done';
  settings.setMode = id === 'max' ? 'fine' : 'simple';
  putEffects(modeSet(id));
  saveSettings();
  const gone = () => { box.remove(); el = null; setTimeout(offerTour, 900); };
  if (settings.animations === false) gone(); else setTimeout(gone, 620);
}

// ================= Знакомство по ходу дела =================

/** Подсказки по одной: каждая — когда функция к месту и один раз. `when` смотрит на то, что происходит сейчас. */
export const GUIDE = [
  { id: 'karaoke', sel: ['#now-karaoke'], when: (c) => c.lyrics && !karaokeOn(), title: 'Хочешь спеть?', text: 'Glow уберёт голос из песни и оставит музыку. Или наоборот — только голос.' },
  { id: 'kino', sel: ['#now-kino'], when: (c) => c.lyrics && c.played >= 3, title: 'Текст на весь экран', text: 'Кинотекст показывает слова крупно и в ритм. Клавиша T.' },
  { id: 'lyrics', sel: ['#now-lyrics'], when: (c) => c.now && !c.lyrics && settings.nowSide !== 'lyrics', title: 'Здесь текст песни', text: 'Glow находит его сам и ведёт строку за голосом.' },
  { id: 'drag', sel: ['.row.playing .r-main', '.row .r-main'], when: (c) => c.list && c.played >= 2, title: 'Тяни трек мышью', text: 'В плейлист, в «Избранное» или на кнопку очереди. Ctrl+Z отменит.' },
  { id: 'palette', sel: ['#btn-pal', '#search'], when: (c) => c.played >= 5 && !c.now, title: 'Всё в одной строке', text: 'Ctrl+K находит треки, разделы, настройки и действия.' },
  { id: 'styles', sel: ['#sidebar .nav[data-view="settings"]'], when: (c) => c.played >= 8 && !c.now, go: ['look', 'style'], title: 'Glow можно переодеть', text: 'Десятки стилей: от газеты до терминала. Настройки → Вид.' },
  { id: 'sleep', sel: ['#b-timer'], when: (c) => !c.now && (c.hour >= 23 || c.hour < 4), title: 'Засыпаешь под музыку?', text: 'Таймер сна плавно убавит звук и остановит плеер.' },
  { id: 'smart', sel: ['#sidebar [data-navcmd="more"]'], when: (c) => c.favs >= 10 && !c.now, title: 'Подборки собираются сами', text: 'Например, «любимое, что давно не слушал». Они лежат в меню под «Ещё».' },
];

/** Какую подсказку показать: первую уместную из тех, что ещё не показывали. */
export const pickGuide = (ctx, seen, list = GUIDE) => list.find((g) => !seen.includes(g.id) && g.when(ctx)) || null;

const GAP = 5 * 60e3; // не чаще раза в пять минут
let lastAt = 0, hintEl = null, played = 0, playedFor = '';

function closeHint() {
  if (!hintEl) return;
  const h = hintEl;
  hintEl = null;
  h.classList.remove('on');
  setTimeout(() => h.remove(), 220);
}

function placeHint(h, target) {
  const r = target.getBoundingClientRect(), w = h.offsetWidth, hh = h.offsetHeight;
  const under = r.top < innerHeight / 2;
  const x = Math.max(12, Math.min(innerWidth - w - 12, r.left + Math.min(r.width / 2, 120) - w / 2));
  h.style.left = `${Math.round(x)}px`;
  h.style.top = `${Math.round(under ? r.bottom + 12 : r.top - hh - 12)}px`;
  h.classList.toggle('up', under);
  h.style.setProperty('--ax', `${Math.round(Math.max(18, Math.min(w - 18, r.left + Math.min(r.width / 2, 120) - x)))}px`);
}

/** Показать подсказку сейчас, если есть уместная. Возвращает её id. */
export function guideStep(force = false) {
  if (!settings.tipsGuide || hintEl || el || S.mini || document.hidden || topModal() || tipsState().tour || $('.tips-offer') || $('.tour')) return '';
  if (bigOn() || !$('#menu').classList.contains('hidden')) return '';
  if (!force && Date.now() - lastAt < GAP) return '';
  const cur = S.queue && S.queue[S.qi];
  const ctx = { now: !!S.nowOpen, lyrics: !!(S.nowOpen && settings.nowSide === 'lyrics' && S.lyrics && cur), list: !S.nowOpen && S.viewList.length > 3, played, favs: favs.size, hour: new Date().getHours() };
  const seen = settings.guideSeen || [];
  const g = pickGuide(ctx, seen);
  if (!g) return '';
  const target = g.sel.map((s) => $(s)).find((x) => { const r = x && x.getBoundingClientRect(); return r && r.width && r.top >= 0 && r.bottom <= innerHeight; });
  if (!target) return '';
  settings.guideSeen = [...seen, g.id];
  saveSettings();
  lastAt = Date.now();
  hintEl = document.createElement('div');
  hintEl.className = 'guide';
  hintEl.setAttribute('role', 'status');
  hintEl.innerHTML = `<div class="guide-h">${g.title}</div><div class="guide-t">${g.text}</div><div class="guide-a"><button class="btn-text" data-gd="off">Больше не показывать</button>${g.go ? '<button class="btn" data-gd="go">Открыть</button>' : ''}<button class="btn primary" data-gd="ok">Понятно</button></div>`;
  hintEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gd]');
    if (!b) return;
    if (b.dataset.gd === 'off') { settings.tipsGuide = false; saveSettings(); }
    if (b.dataset.gd === 'go') showSetting(g.go[0], '', g.go[1]);
    closeHint();
  });
  document.body.appendChild(hintEl);
  // Перевод подставляется сразу после вставки и меняет размер — место считаем уже по нему.
  const h = hintEl;
  requestAnimationFrame(() => { if (hintEl === h && target.isConnected) { placeHint(h, target); h.classList.add('on'); } });
  return g.id;
}

export function initStart() {
  openWelcome();
  window.addEventListener('resize', closeHint);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHint(); }, true);
  // Место, на которое показывала подсказка, ушло с экрана — уходит и она.
  document.addEventListener('pointerdown', (e) => { if (hintEl && !hintEl.contains(e.target)) closeHint(); }, true);
  if (!settings.tipsGuide) return;
  lastAt = Date.now() - GAP + 60e3; // первая — не раньше минуты
  setInterval(() => {
    const t = S.queue && S.queue[S.qi];
    if (t && t !== playedFor) { playedFor = t; played++; }
    guideStep();
  }, 6000);
}
