// Glow для ПК — tabs.js (2.5): вкладки, как в браузере. У каждой свой раздел, своя история «Назад», свой фильтр
// и своё место прокрутки. Пока вкладка одна, полосы нет и всё выглядит как раньше.
// Состояние открытой вкладки живёт в S.view и S.back; остальные лежат здесь.

import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { closeNow } from './player.js';
import { afterClose, moveAt } from './pure.js';
import { BUILTIN_NAV, PIN_ICONS } from './sidebar.js';
import { S, meta, saveSettings, settings } from './state.js';
import { folderName } from './ui.js';
import { $, esc, toast } from './util.js';
import { SMART, VIEW_TITLES, render, syncSearch } from './views.js';

const MAX = 20;
const T = { list: [{}], at: 0, shut: [], html: '', key: '' };

const EXTRA = { search: 'search', settings: 'settings', similar: 'smart', dupes: 'copy' };
/** Название и иконка раздела. null — его больше нет (плейлист удалили). */
export function viewInfo({ name, param }) {
  const own = {
    album: () => S.albumByKey.get(param)?.name, artist: () => param, genre: () => param, folder: () => folderName(param),
    playlist: () => meta.playlists.find((p) => p.id === param)?.name, smartx: () => (meta.smartLists || []).find((x) => x.id === param)?.name,
    search: () => `«${param}»`,
  }[name];
  if (own) { const title = own(); return title ? { title, icon: EXTRA[name] || PIN_ICONS[name] || 'music' } : null; }
  const nav = Object.values(BUILTIN_NAV).find(([v, p]) => v === name && (!p || p === param));
  return { title: tl((name === 'smart' && SMART[param]) || (nav && nav[2]) || VIEW_TITLES[name] || 'Треки'), icon: (nav && nav[3]) || EXTRA[name] || 'music' };
}
/** Что открыто в i-й вкладке: у нынешней — то, что на экране. */
const viewAt = (i) => (i === T.at ? S.view : T.list[i].view);
export const tabsOn = () => T.list.length > 1;

function stash() { T.list[T.at] = { view: S.view, back: S.back, scroll: $('#content').scrollTop }; }

function show(i) {
  const t = T.list[i];
  T.at = i;
  S.view = viewInfo(t.view) ? t.view : { name: 'tracks', param: null };
  S.back = t.back;
  // Щёлкнули вкладку, не убрав курсор из поиска: поле должно показать запрос этой вкладки.
  if (document.activeElement === $('#search')) $('#search').blur();
  syncSearch();
  if (S.nowOpen) closeNow();
  render(t.scroll || 0);
}

export function openTab(name = 'tracks', param = null, { back = false } = {}) {
  if (T.list.length >= MAX) { toast('Вкладок уже двадцать. Закрой ненужные'); return; }
  stash();
  T.list.push({ view: { name, param }, back: [], scroll: 0 });
  if (back) drawTabs(); else show(T.list.length - 1);
  if (back) $('#tabs .tab:last-of-type')?.animate([{ opacity: 0, translate: '-10px 0' }, {}], { duration: settings.animations === false ? 0 : 180, easing: 'ease-out' });
}
export function pickTab(i) {
  if (!T.list[i]) return;
  if (i === T.at) { if (S.nowOpen) closeNow(); return; }
  stash(); show(i);
}
export function closeTab(i = T.at) {
  if (!tabsOn() || !T.list[i]) return;
  stash();
  T.shut.push({ ...T.list[i], i });
  if (T.shut.length > 10) T.shut.shift();
  T.list.splice(i, 1);
  const next = afterClose(T.at, i, T.list.length);
  if (i === T.at) show(next); else { T.at = next; drawTabs(); }
}
export function reopenTab() {
  const t = T.shut.pop();
  if (!t) { toast('Закрытых вкладок нет', 1400); return; }
  stash();
  const i = Math.min(t.i, T.list.length);
  T.list.splice(i, 0, t);
  show(i);
}

/** Зовётся на каждой отрисовке раздела и меню. Ничего не изменилось — страницу не трогает. */
export function drawTabs() {
  const box = $('#tabs');
  if (!box) return;
  const on = tabsOn(), key = on ? JSON.stringify([T.at, T.list.map((_, i) => [viewAt(i).name, viewAt(i).param])]) : '';
  if (key !== T.key) { T.key = key; keepTabs(); saveSettings(); }
  const html = !on ? '' : `${T.list.map((_, i) => {
    const v = viewInfo(viewAt(i)) || viewInfo({ name: 'tracks' });
    return `<div class="tab${i === T.at ? ' on' : ''}" role="tab" aria-selected="${i === T.at}" data-tab="${i}" title="${esc(v.title)}">${I[v.icon]}<span>${esc(v.title)}</span><button class="tab-x" data-tabx="${i}" title="${esc(tl('Закрыть вкладку (Ctrl+W)'))}">${I.close}</button></div>`;
  }).join('')}<button class="tab-new" data-tabnew title="${esc(tl('Новая вкладка (Ctrl+T)'))}">${I.plus}</button>`;
  if (html === T.html) return;
  T.html = html;
  box.innerHTML = html;
  box.hidden = !on;
  const cur = $('.tab.on', box);
  if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Что запомнить до следующего запуска. */
export function keepTabs() {
  settings.tabs = settings.tabsKeep !== false && tabsOn()
    ? { at: T.at, list: T.list.map((t, i) => ({ name: viewAt(i).name, param: viewAt(i).param, scroll: Math.round(i === T.at ? $('#content').scrollTop : t.scroll || 0) })) } : null;
}
/** При запуске, до первой отрисовки. Возвращает место прокрутки открытой вкладки. */
export function restoreTabs() {
  const s = settings.tabs, list = settings.tabsKeep !== false && s && Array.isArray(s.list) ? s.list.filter((v) => v && typeof v.name === 'string').slice(0, MAX) : [];
  if (list.length < 2) return 0;
  T.list = list.map((v) => ({ view: { name: v.name, param: v.param ?? null }, back: [], scroll: +v.scroll || 0 }));
  T.at = Math.max(0, Math.min(list.length - 1, s.at | 0));
  const t = T.list[T.at];
  if (viewInfo(t.view)) S.view = t.view;
  syncSearch();
  return t.scroll;
}

export function tabKey(e) {
  if (!e.ctrlKey || e.altKey || document.body.classList.contains('vid-open')) return false;
  const n = T.list.length, step = (d) => pickTab((T.at + d + n) % n);
  if (e.code === 'KeyT') { if (e.shiftKey) reopenTab(); else openTab(); return true; }
  if (e.code === 'KeyW' && !e.shiftKey) { closeTab(); return true; }
  if (e.code === 'Tab') { step(e.shiftKey ? -1 : 1); return true; }
  if (e.code === 'PageUp' || e.code === 'PageDown') { step(e.code === 'PageUp' ? -1 : 1); return true; }
  const d = tabsOn() && !e.shiftKey && /^Digit([1-9])$/.exec(e.code);
  if (d) { pickTab(d[1] === '9' ? n - 1 : +d[1] - 1); return true; }
  return false;
}

/** Раздел под указателем: карточка, ссылка в списке, пункт меню. Кнопки на карточке — не раздел. */
function linkAt(el) {
  if (!el || !el.closest || el.closest('[data-cmd]')) return null;
  const g = el.closest('#content [data-go]');
  if (g) return [g.dataset.go, g.dataset.key ?? null];
  const b = !S.navEdit && el.closest('#sidebar .nav[data-view]');
  return b ? [b.dataset.view, b.dataset.param || null] : null;
}

export function initTabs() {
  const box = $('#tabs');
  let d = null;
  box.addEventListener('click', (e) => {
    const x = e.target.closest('[data-tabx]');
    if (x) closeTab(+x.dataset.tabx);
    else if (e.target.closest('[data-tabnew]')) openTab();
  });
  // Вкладка открывается по нажатию, а не по отпусканию, и её можно сразу потащить на другое место.
  box.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('[data-tab]');
    if (e.button || !t || e.target.closest('[data-tabx]')) return;
    const i = +t.dataset.tab;
    pickTab(i);
    d = { id: e.pointerId, x: e.clientX, on: false };
  });
  box.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    if (!(e.buttons & 1)) { d = null; return; }
    if (!d.on) { if (Math.abs(e.clientX - d.x) < 6) return; d.on = true; box.setPointerCapture(d.id); }
    const all = [...box.querySelectorAll('.tab')].map((x) => x.getBoundingClientRect()), me = all[T.at];
    // Меняемся местами, когда указатель перешёл середину соседа: иначе широкая и узкая вкладки прыгали бы туда-сюда.
    let to = T.at;
    all.forEach((r, i) => { const mid = r.left + r.width / 2; if (i > T.at && e.clientX > Math.max(mid, r.right - me.width)) to = i; else if (i < T.at && to >= T.at && e.clientX < Math.min(mid, r.left + me.width)) to = i; });
    if (to === T.at) return;
    stash();
    T.list = moveAt(T.list, T.at, to);
    T.at = to;
    drawTabs();
  });
  const end = () => { d = null; };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  box.addEventListener('wheel', (e) => { if (!e.deltaX) box.scrollLeft += e.deltaY; }, { passive: true });
  // Средняя кнопка: на разделе — открыть в новой вкладке, на вкладке — закрыть её. Ctrl+щелчок — то же, что средняя.
  document.addEventListener('mousedown', (e) => { if (e.button === 1 && (linkAt(e.target) || e.target.closest('#tabs'))) e.preventDefault(); });
  document.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const t = e.target.closest('#tabs [data-tab]'), v = linkAt(e.target);
    if (t) closeTab(+t.dataset.tab); else if (v) openTab(...v, { back: true });
  });
  document.addEventListener('click', (e) => {
    // В строке списка Ctrl+щелчок по-прежнему выделяет песню, даже если попал по имени исполнителя.
    const v = e.ctrlKey && !e.shiftKey && !e.altKey && !e.target.closest('.row') && linkAt(e.target);
    if (!v) return;
    e.preventDefault(); e.stopPropagation();
    openTab(...v, { back: true });
  }, true);
}
