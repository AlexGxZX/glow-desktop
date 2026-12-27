// Glow для ПК — pane.js (2.5): второе окно рядом с медиатекой. В нём плейлист, очередь, избранное или любой другой
// список песен; из медиатеки песни перетаскиваются прямо на нужное место. Строки рисуются только видимые.

import { capsuleHides } from './capsule.js';
import { manyMenu, showMenu, trackMenu } from './dialogs.js';
import { fadeHide, glideTo, show } from './glide.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { dropFromQueue, playTracks, startCurrent, toggleFav } from './player.js';
import { newPlaylist, removeFromPlaylist } from './sidebar.js';
import { evalSmart } from './smart.js';
import { S, curTrack, favs, meta, saveSettings, settings, sortTracks, stub, track } from './state.js';
import { openTab, viewInfo } from './tabs.js';
import { coverHtml, keepPics, listMeta } from './ui.js';
import { $, UNKNOWN_ARTIST, clamp, esc, fmt, tracksWord } from './util.js';
import { smartTracks } from './views.js';

const H = 52; // высота строки
const P = { items: [], idx: null, pick: new Set(), from: -1, cur: -1, act: false, els: new Map(), key: '', raf: 0 };
const known = (p) => S.byPath.get(p) || stub(p);

/** Откуда берётся список. idx — номера строк в самом плейлисте: спрятанных в капсулы песен на экране нет. */
const LISTS = {
  queue: () => ({ items: S.queue.map((_, i) => track(i)) }),
  favorites: () => { const away = capsuleHides(); return { items: [...favs].reverse().filter((p) => !away.has(p)).map(known) }; },
  playlist: (id) => {
    const pl = meta.playlists.find((p) => p.id === id), away = capsuleHides(), items = [], idx = [];
    if (!pl) return null;
    pl.tracks.forEach((p, i) => { if (!away.has(p)) { items.push(known(p)); idx.push(i); } });
    return { items, idx };
  },
  tracks: () => ({ items: sortTracks(S.tracks, settings.sort) }),
  album: (key) => S.albumByKey.has(key) && { items: S.albumByKey.get(key).tracks },
  artist: (n) => S.artistByName.has(n) && { items: S.artistByName.get(n).tracks },
  genre: (n) => { const g = S.genres.find((x) => x.name === n); return g && { items: sortTracks(g.tracks, 'artist') }; },
  folder: (p) => { const f = S.folders.find((x) => x.path === p); return f && { items: f.tracks }; },
  smart: (k) => ({ items: smartTracks(k) }),
  smartx: (id) => { const s = (meta.smartLists || []).find((x) => x.id === id); return s && { items: evalSmart(s) }; },
};
export const canPane = (name) => name in LISTS;
const src = () => settings.paneSrc || { name: 'queue', param: null };
const info = (v) => (v.name === 'queue' ? { title: tl('Очередь'), icon: 'queue' } : viewInfo(v));
export const paneShown = () => settings.paneOn && !S.mini && !$('#pane').classList.contains('hidden');

// ---------- Рисование ----------

function rowHtml(i) {
  const t = P.items[i], cur = curTrack(), q = src().name === 'queue', now = q ? i === S.qi : cur && cur.path === t.path;
  const del = q ? i !== S.qi : ['playlist', 'favorites'].includes(src().name);
  return `<div class="q-item p-row${now ? ' current' : ''}${P.pick.has(i) ? ' sel' : ''}${t.missing ? ' missing' : ''}" data-pi="${i}" style="top:${i * H}px"><div class="r-cover">${coverHtml(t.cover, false, 128)}</div>
    <div class="q-text"><div class="r-title">${esc(t.title)}</div><div class="r-sub">${esc(t.artist || UNKNOWN_ARTIST)}</div></div><span class="time">${t.missing ? '' : fmt(t.duration)}</span>${del ? `<button class="icon-btn q-x" data-px="${i}" title="Убрать (Del)">${I.close}</button>` : ''}</div>`;
}
/** force — содержимое могло измениться; иначе при прокрутке добавляются и убираются только крайние строки. */
function rows(force) {
  const list = $('#pane-list'), box = $('#pane-box');
  const a = Math.max(0, Math.floor(list.scrollTop / H) - 5), b = Math.min(P.items.length, Math.ceil((list.scrollTop + list.clientHeight) / H) + 5);
  for (const [i, el] of P.els) if (i < a || i >= b) { el.remove(); P.els.delete(i); }
  for (let i = a; i < b; i++) {
    const was = P.els.get(i);
    if (was && !force) continue;
    const h = rowHtml(i);
    if (was && was._h === h) continue;
    const t = document.createElement('template');
    t.innerHTML = h;
    const el = t.content.firstElementChild;
    el._h = h;
    if (was) { keepPics(was, el); was.replaceWith(el); } else box.append(el);
    P.els.set(i, el);
  }
}

function draw() {
  P.raf = 0;
  if (!paneShown()) return;
  let v = src(), d = LISTS[v.name] && LISTS[v.name](v.param), about = d && info(v);
  // Плейлист удалили, альбом ушёл из медиатеки: показываем очередь, но выбор не трогаем — диск могли просто отключить.
  if (!d || !about) { v = { name: 'queue', param: null }; d = LISTS.queue(); about = info(v); if (settings.paneSrc && settings.paneSrc.name === 'playlist') settings.paneSrc = v; }
  const key = `${v.name}|${v.param}`, moved = key !== P.key;
  if (moved || d.items.length !== P.items.length) { P.pick = new Set([...P.pick].filter((i) => !moved && i < d.items.length)); if (moved) P.from = P.cur = -1; }
  P.key = key; P.items = d.items; P.idx = d.idx || null;
  const title = $('#pane-src'), html = `${I[about.icon] || I.music}<span data-noi18n>${esc(about.title)}</span>${I.down}`;
  if (title._h !== html) { title._h = html; title.innerHTML = html; }
  $('#pane-meta').textContent = listMeta(P.items);
  $('#pane-play').style.display = P.items.some((t) => !t.missing) && v.name !== 'queue' ? '' : 'none';
  const box = $('#pane-box'), hint = { queue: 'Очередь пуста. Перетащи сюда песни из медиатеки', playlist: 'Плейлист пуст. Перетащи сюда песни из медиатеки', favorites: 'Перетащи сюда песни, и они попадут в избранное' }[v.name] || 'Здесь пока пусто';
  box.style.height = `${P.items.length * H}px`;
  const none = $('#pane-none');
  none.hidden = P.items.length > 0;
  if (none.textContent !== tl(hint)) none.textContent = tl(hint);
  if (moved) { $('#pane-list').scrollTop = v.name === 'queue' ? Math.max(0, S.qi - 1) * H : 0; }
  rows(true);
}
/** Список мог измениться. Несколько просьб подряд — одна отрисовка. */
export function drawPane() { if (settings.paneOn && !P.raf) P.raf = requestAnimationFrame(draw); }
const drawNow = () => { cancelAnimationFrame(P.raf); draw(); };

export function togglePane(on = !settings.paneOn) {
  settings.paneOn = on;
  const p = $('#pane');
  if (on) {
    // В первый раз — плейлист, если он есть: ради него второе окно и открывают.
    if (!settings.paneSrc) settings.paneSrc = meta.playlists.length ? { name: 'playlist', param: meta.playlists[0].id } : { name: 'queue', param: null };
    show(p); drawNow();
  } else if (!p.classList.contains('hidden')) {
    const r = p.getBoundingClientRect();
    p.style.setProperty('--qt', `${r.top}px`); p.style.setProperty('--qh', `${r.height}px`); p.style.setProperty('--qr', `${innerWidth - r.right}px`);
    P.act = false; fadeHide(p, 200);
  }
  saveSettings();
}
export function openPane(name, param = null) {
  settings.paneSrc = { name, param };
  togglePane(true);
}

// ---------- «В новой вкладке» и «Рядом» в меню ----------

export const nearItems = (name) => `<button class="mi" data-m="near-tab">${I.tab}Открыть в новой вкладке</button>${canPane(name) ? `<button class="mi" data-m="near-pane">${I.split}Открыть рядом</button>` : ''}`;
export function nearCmd(cmd, name, param) {
  if (cmd === 'near-tab') openTab(name, param);
  else if (cmd === 'near-pane') openPane(name, param);
  else return false;
  return true;
}

function srcMenu() {
  const r = $('#pane-src').getBoundingClientRect(), v = src();
  const item = (name, param, title, icon) => `<button class="mi" data-m="${esc(`${name}:${param ?? ''}`)}">${I[icon]}<span class="grow" data-noi18n>${esc(title)}</span>${v.name === name && (v.param ?? '') === (param ?? '') ? I.check : ''}</button>`;
  showMenu(`<div class="mi-cap overline">Что показать рядом</div><div class="flt-menu">${item('queue', null, tl('Очередь'), 'queue')}${item('favorites', null, tl('Избранное'), 'heart')}${item('tracks', null, tl('Треки'), 'music')}
    ${meta.playlists.length ? '<div class="mi-sep"></div>' : ''}${meta.playlists.map((p) => item('playlist', p.id, p.name, 'playlist')).join('')}</div>
    <div class="mi-sep"></div><button class="mi" data-m="new">${I.plus}Новый плейлист</button><div class="caption pane-tip">Альбом, исполнителя или папку открой правой кнопкой → «Открыть рядом»</div>`, r.left, r.bottom + 6, async (m) => {
    if (m === 'new') { const pl = await newPlaylist(); if (pl) openPane('playlist', pl.id); return; }
    const k = m.indexOf(':');
    openPane(m.slice(0, k), m.slice(k + 1) || null);
  });
}

// ---------- Выделение и клавиши ----------

export function pickPane(i, { add = false, range = false } = {}) {
  if (range && P.from >= 0) { P.pick = new Set(); for (let k = Math.min(P.from, i); k <= Math.max(P.from, i); k++) P.pick.add(k); }
  else if (add) { if (!P.pick.delete(i)) P.pick.add(i); P.from = i; }
  else { P.pick = new Set(i >= 0 ? [i] : []); P.from = i; }
  P.cur = i;
  rows(true);
}
const picked = () => [...P.pick].filter((i) => P.items[i]).sort((a, b) => a - b);

function play(i) {
  const v = src();
  if (v.name === 'queue') { if (i !== S.qi) { S.qi = i; startCurrent(true); } return; }
  playTracks(P.items, i);
  S.from = { name: v.name, param: v.param }; // щелчок по названию внизу ведёт в этот список
}
function remove(at) {
  const v = src();
  if (!at.length) return;
  if (v.name === 'playlist') removeFromPlaylist(v.param, at.map((i) => P.idx[i]));
  else if (v.name === 'queue') dropFromQueue(at);
  else if (v.name === 'favorites') for (const p of at.map((i) => P.items[i].path)) toggleFav(p);
  else return;
  P.pick = new Set(); P.from = -1;
  drawNow();
}
/** Клавиши достаются второму окну, пока последний щелчок был в нём. */
export function paneKey(e) {
  if (!P.act || !paneShown() || S.nowOpen || e.altKey) return false;
  const n = P.items.length, one = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8, Home: -n, End: n }[e.code];
  if (e.ctrlKey) {
    if (e.code !== 'KeyA') return false;
    P.pick = new Set(P.items.keys()); P.from = 0; rows(true);
    return true;
  }
  if (e.key === 'Escape') { if (!P.pick.size) return false; pickPane(-1); return true; }
  if (e.code === 'Delete') { if (!P.pick.size) return false; remove(picked()); return true; }
  if (e.code === 'Enter') { if (P.cur < 0 || !P.items[P.cur]) return false; play(P.cur); return true; }
  if (!one || !n) return false;
  const list = $('#pane-list'), i = clamp(P.cur < 0 ? Math.ceil(list.scrollTop / H) : P.cur + one, 0, n - 1);
  if (e.shiftKey && P.from < 0) P.from = i;
  pickPane(i, { range: e.shiftKey });
  if (i * H < list.scrollTop) glideTo(list, i * H); else if ((i + 1) * H > list.scrollTop + list.clientHeight) glideTo(list, (i + 1) * H - list.clientHeight);
  return true;
}

// ---------- Перетаскивание (drag.js) ----------

/** Что тянут отсюда. */
export function paneTake(e) {
  const el = e.target.closest('.p-row');
  if (!el || e.target.closest('button')) return null;
  const i = +el.dataset.pi, x = P.items[i], many = P.pick.size > 1 && P.pick.has(i), at = many ? picked() : [i], v = src();
  if (!x) return null;
  return { pane: true, list: at.map((k) => P.items[k]).filter((t) => !t.missing), title: many ? tl(tracksWord(at.length)) : x.title, sub: many ? x.title : x.artist || UNKNOWN_ARTIST, cover: x.cover,
    order: v.name === 'playlist' ? { id: v.param, at: at.map((k) => P.idx[k]) } : null, queue: v.name === 'queue' ? at.filter((k) => k > S.qi) : null };
}
/** Куда лягут песни, если отпустить здесь. null — в этот список класть нельзя. */
export function paneSpot(y, x) {
  const v = src(), n = P.items.length, r = $('#pane-box').getBoundingClientRect();
  let k = clamp(Math.round((y - r.top) / H), 0, n);
  if (v.name === 'favorites') return x.pane ? null : { kind: 'fav' };
  if (v.name === 'queue') { if (x.queue && !x.queue.length) return null; k = Math.max(k, Math.min(n, S.qi + 1)); }
  else if (v.name !== 'playlist') return null;
  return { kind: v.name, id: v.param, k, to: v.name === 'queue' ? k : k < n ? P.idx[k] : n ? P.idx[n - 1] + 1 : 0, line: { x: r.left, y: r.top + k * H, w: r.width } };
}
/** Только что положенные песни остаются выделенными. */
export function paneMark(i, n) {
  drawNow();
  if (P.idx) i = P.idx.indexOf(i);
  if (i < 0 || !n) return;
  P.act = true;
  P.from = i; pickPane(i + n - 1, { range: true });
}

// ---------- Запуск ----------

const setWidth = (w) => { settings.paneW = Math.round(clamp(w, 260, 900)); document.body.style.setProperty('--pane', `${settings.paneW}px`); };
export const paneWidth = setWidth;

export function initPane() {
  const p = $('#pane'), list = $('#pane-list'), grip = $('#pane-grip');
  setWidth(+settings.paneW || 400);
  if (settings.paneOn) { show(p); drawPane(); }
  $('#pane-close').onclick = () => togglePane(false);
  $('#pane-src').onclick = srcMenu;
  $('#pane-play').onclick = () => play(0);
  list.addEventListener('scroll', () => rows(false), { passive: true });
  new ResizeObserver(() => { if (paneShown()) rows(false); }).observe(list);
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#menu, #modal-root')) { P.act = !!e.target.closest('#pane'); p.classList.toggle('act', P.act); } }, true);
  list.addEventListener('click', (e) => {
    const x = e.target.closest('[data-px]'), r = e.target.closest('.p-row');
    if (x) remove([+x.dataset.px]);
    else if (r) pickPane(+r.dataset.pi, { add: e.ctrlKey, range: e.shiftKey });
    else pickPane(-1);
  });
  list.addEventListener('dblclick', (e) => { const r = e.target.closest('.p-row'); if (r && !e.ctrlKey && !e.shiftKey && !e.target.closest('button')) play(+r.dataset.pi); });
  list.addEventListener('contextmenu', (e) => {
    const r = e.target.closest('.p-row');
    if (!r) return;
    const i = +r.dataset.pi, id = src().name === 'playlist' ? src().param : undefined;
    if (P.pick.size > 1 && P.pick.has(i)) { manyMenu(e, picked().map((k) => P.items[k]), { playlistId: id, idx: P.idx ? picked().map((k) => P.idx[k]) : null }); return; }
    pickPane(i);
    trackMenu(e, P.items[i], { play: () => play(i), playlistId: id, index: P.idx ? P.idx[i] : i });
  });
  // Ширина: потянуть за край, двойной щелчок возвращает обычную, стрелки — с клавиатуры.
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId); document.body.classList.add('pane-sizing');
    const right = p.getBoundingClientRect().right, off = e.clientX - p.getBoundingClientRect().left;
    const move = (m) => setWidth(right - m.clientX + off);
    const stop = () => { grip.removeEventListener('pointermove', move); document.body.classList.remove('pane-sizing'); setWidth(p.getBoundingClientRect().width); saveSettings(); S.vl && S.vl.update(true); };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', stop, { once: true });
  });
  grip.addEventListener('dblclick', () => { setWidth(400); saveSettings(); });
  grip.addEventListener('keydown', (e) => { const d = { ArrowLeft: 20, ArrowRight: -20 }[e.code]; if (d) { e.preventDefault(); e.stopPropagation(); setWidth(settings.paneW + d); saveSettings(); } });
}
