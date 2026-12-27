// Glow для ПК — desks.js (2.5): рабочие места. У каждого своё меню, панели, второе окно, столбцы, размер строк
// и размер окна. Место запоминает всё само: вернулся — всё так, как оставил. Вкладки и музыка общие.

import { hideMenu, showMenu } from './dialogs.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { paneWidth, togglePane } from './pane.js';
import { closeNow, toggleQueue } from './player.js';
import { setNavMode } from './sidebar.js';
import { S, saveSettings, settings } from './state.js';
import { keepTabs, openTab } from './tabs.js';
import { $, ROW, TAURI, invoke, setDensity, toast } from './util.js';
import { render } from './views.js';

/** set — вид при первом входе и после «Вернуть к началу». win.size — в пунктах, окно остаётся вокруг того же центра. */
export const DESKS = {
  '': { name: 'Обычное', icon: 'desk', text: 'Glow, как ты его настроил' },
  listen: { name: 'Слушаю', icon: 'headphones', text: 'Крупные строки и текст песни рядом',
    set: { nav: 'compact', queue: true, tab: 'text', pane: false, cols: ['album', 'fav', 'time'], size: 'large', win: { size: [1200, 800] } } },
  sort: { name: 'Разбираю музыку', icon: 'columns', text: 'Два окна, все столбцы, на весь экран',
    set: { nav: 'full', queue: false, tab: 'queue', pane: true, cols: ['artist', 'album', 'genre', 'year', 'bpm', 'key', 'format', 'rating', 'fav', 'time'], size: 'small', win: { max: true } } },
  game: { name: 'Играю', icon: 'pad', text: 'Маленькое окно: песни и очередь',
    set: { nav: 'hidden', queue: true, tab: 'queue', pane: false, cols: ['time'], size: 'normal', win: { size: [960, 600] } } },
};
const now = () => (DESKS[settings.desk] ? settings.desk : '');
let win = null, wait = Promise.resolve(), geomT = 0;

/** Где окно и какого оно размера. Свёрнутое, мини-плеер и видео на весь экран не считаются. */
async function geom() {
  const g = S.mini || document.body.classList.contains('vid-open') ? null : await invoke('win_geom').catch(() => null);
  // Развёрнутое окно: помним, каким оно было до этого.
  if (g) win = g.max ? { max: true, rect: win && win.rect } : { max: false, rect: g.rect };
  return win;
}
const put = (w) => invoke('win_put', { rect: (w && w.rect) || null, size: (w && w.size) || null, max: !!(w && w.max) }).catch(() => {});

const take = () => ({ nav: settings.sidebar.mode, queue: S.queueOpen, tab: settings.panelTab, pane: settings.paneOn, src: settings.paneSrc, paneW: settings.paneW, cols: settings.trackCols, size: settings.listSize, win });
const store = () => { settings.desks = { ...settings.desks, [now()]: take() }; };

function wear(d) {
  if (S.nowOpen) closeNow();
  const c = $('#content'), at = c.scrollTop, row = ROW;
  settings.trackCols = d.cols ?? null;
  settings.listSize = d.size;
  setDensity(settings.listSize, settings.gridSize);
  if (d.src) settings.paneSrc = d.src;
  if (d.paneW) paneWidth(d.paneW);
  setNavMode(d.nav);
  if (d.pane !== settings.paneOn || d.pane) togglePane(d.pane);
  settings.panelTab = d.tab;
  if (d.queue !== S.queueOpen || d.queue) toggleQueue(d.queue);
  render(at * (ROW / row)); // та же песня остаётся на том же месте
  mark();
  saveSettings();
}

export function toDesk(id, fresh = false) {
  wait = wait.then(async () => {
    if (!DESKS[id] || S.mini || S.navEdit || document.body.classList.contains('editing') || (id === now() && !fresh)) return;
    const old = now();
    await geom();
    store();
    settings.desk = id;
    const d = (!fresh && settings.desks[id]) || DESKS[id].set;
    if (!d) return;
    wear(d);
    // Обычное место без снимка окна (Windows не ответила) — окно не трогаем.
    if (d.win) { if (!d.win.max) win = null; await put(d.win); }
    await geom();
    if (old !== id || fresh) toast(id ? `${tl('Рабочее место')}: ${tl(DESKS[id].name)}` : tl('Обычное рабочее место'), 1600);
  }).catch((e) => console.warn('desk', e));
  return wait;
}

function mark() {
  const b = $('#btn-desk'), id = now();
  b.classList.toggle('on', !!id);
}
function menu() {
  const r = $('#btn-desk').getBoundingClientRect(), id = now();
  showMenu(`<div class="mi-cap overline">Рабочее место</div>${Object.entries(DESKS).map(([k, d], i) => `<button class="mi mi-doing mi-desk ${k === id ? 'on' : ''}" data-m="desk:${k}">${I[d.icon]}<span class="grow"><span>${d.name}</span><small>${d.text}</small></span>${k === id ? I.check : `<span class="caption">Alt+${i + 1}</span>`}</button>`).join('')}
    ${id ? `<button class="mi" data-m="fresh">${I.refresh}<span class="grow">Вернуть это место к началу</span></button>` : ''}
    <div class="mi-sep"></div><button class="mi" data-m="tab">${I.tab}<span class="grow">Новая вкладка</span><span class="caption">Ctrl+T</span></button>
    <button class="mi" data-m="pane">${I.split}<span class="grow">Второе окно рядом</span>${settings.paneOn ? I.check : '<span class="caption">Ctrl+\\</span>'}</button>`, r.left, r.bottom + 6, (m) => {
    if (m === 'tab') openTab();
    else if (m === 'pane') togglePane();
    else if (m === 'fresh') toDesk(id, true);
    else toDesk(m.slice(5));
  });
}

/** Alt+1–4 — рабочие места, Ctrl+\ — второе окно. */
export function deskKey(e) {
  if (e.shiftKey || document.body.classList.contains('vid-open')) return false;
  if (e.ctrlKey && !e.altKey && e.code === 'Backslash') { if (S.nowOpen) closeNow(); togglePane(); return true; }
  const d = e.altKey && !e.ctrlKey && /^Digit([1-4])$/.exec(e.code);
  if (!d) return false;
  toDesk(Object.keys(DESKS)[d[1] - 1]);
  return true;
}

/** До показа окна: у рабочего места свой размер. Обычное место открывается, как всегда. */
export function bootDesk() {
  const id = now(), d = id && settings.desks && settings.desks[id];
  if (d && d.win) { win = d.win; put(d.win); }
}
export function initDesks() {
  const b = $('#btn-desk'), id = now(), d = id && settings.desks && settings.desks[id];
  b.onclick = (e) => { e.stopPropagation(); if ($('#menu').classList.contains('hidden')) menu(); else hideMenu(); };
  if (d && d.queue) toggleQueue(true);
  mark();
  S.onFlush = () => { keepTabs(); if (now()) store(); };
  const later = () => { clearTimeout(geomT); if (now()) geomT = setTimeout(async () => { if (!now()) return; await geom(); store(); saveSettings(); }, 700); };
  window.addEventListener('resize', later);
  window.addEventListener('blur', later);
  if (TAURI) TAURI.event.listen('tauri://move', later);
}
