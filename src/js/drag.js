// Glow для ПК — drag.js (1.39.5): перетаскивание на указателе. HTML5-перетаскивание в Windows не работает:
// его забирает себе приём файлов Tauri. Треки и альбомы тянутся в плейлист, избранное, очередь;
// в настройке меню так же двигаются пункты и группы.

import { S, isFav, settings } from './state.js';
import { $, $$, ROW, UNKNOWN_ARTIST, esc, tracksWord } from './util.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { coverHtml } from './ui.js';
import { picked, pickedPlaces, selectRow } from './handlers.js';
import { addToPlaylist, insertInPlaylist, moveInPlaylist, newPlaylist, saveSidebar } from './sidebar.js';
import { paneMark, paneSpot, paneTake } from './pane.js';
import { insertInQueue, placeInQueue, toggleFav, toggleQueue } from './player.js';

const soft = () => settings.animations !== false && !document.hidden;
const EDGE = 40;

/** Прокрутка у края блока под указателем. */
function edgeScroll(box, y) {
  // У списка треков сверху шапка, а снизу под стеклом может лежать панель плеера.
  const b = box.getBoundingClientRect(), main = box.id === 'content', head = main && $('.tl-head', box);
  const low = main ? Math.min(b.bottom, $('#playerbar').getBoundingClientRect().top) : b.bottom;
  const up = b.top + EDGE + (head ? head.offsetHeight / 2 : 0) - y, down = y - (low - EDGE);
  const v = up > 0 ? -Math.min(12, up / 4) : down > 0 ? Math.min(12, down / 4) : 0;
  if (v) box.scrollTop += v;
}

/**
 * Перетаскивание из `root`. pick(e) → что тянем или null; ghost(x) → разметка рядом с указателем;
 * over(x, el, y) — указатель над el; drop(x, el, y) → true, если принято; end() — убрать отметки.
 */
function bindDrag(root, { pick, ghost, over, drop, end }) {
  let d = null, raf = 0;
  const under = () => document.elementFromPoint(d.px, d.py);
  const place = () => { d.g.style.transform = `translate(${Math.min(innerWidth - d.g.offsetWidth - 8, d.px + 14)}px, ${Math.min(innerHeight - d.g.offsetHeight - 8, d.py + 12)}px)`; };
  const tick = () => {
    raf = 0;
    if (!d || !d.g) return;
    const el = under(), box = el && el.closest(d.what.order || d.what.pane ? '#sidebar, #queue-list, #pane-list, #content' : '#sidebar, #queue-list, #pane-list');
    if (box) edgeScroll(box, d.py);
    over(d.what, el, d.py, d.g);
    raf = requestAnimationFrame(tick);
  };
  const stop = (accept) => {
    const x = d;
    if (!x) return;
    cancelAnimationFrame(raf); raf = 0;
    const el = x.g && accept ? under() : null;
    d = null;
    if (!x.g) return;
    document.body.classList.remove('dragging');
    if (root.hasPointerCapture(x.id)) root.releasePointerCapture(x.id);
    // Отпускание — не щелчок.
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 60);
    const ok = !!el && drop(x.what, el, x.py);
    end(ok);
    // Принято — карточка тает на месте, нет — возвращается туда, откуда взяли.
    const g = x.g;
    if (!soft()) { g.remove(); return; }
    const to = ok ? { opacity: 0, scale: '.7' } : { opacity: 0, transform: `translate(${x.x0}px, ${x.y0}px)` };
    g.animate([{}, to], { duration: ok ? 160 : 220, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {}).then(() => g.remove());
  };
  root.addEventListener('pointerdown', (e) => {
    if (e.button || e.pointerType === 'touch') return;
    const what = pick(e);
    if (what) d = { what, id: e.pointerId, x0: e.clientX, y0: e.clientY };
  });
  root.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    if (!(e.buttons & 1)) { stop(false); return; }
    d.px = e.clientX; d.py = e.clientY;
    if (!d.g) {
      if (Math.hypot(d.px - d.x0, d.py - d.y0) < 7) return;
      d.g = document.createElement('div');
      d.g.className = 'drag-ghost';
      d.g.setAttribute('data-noi18n', '');
      d.g.innerHTML = ghost(d.what);
      document.body.appendChild(d.g);
      document.body.classList.add('dragging');
      root.setPointerCapture(d.id);
      raf = requestAnimationFrame(tick);
    }
    place();
  });
  root.addEventListener('pointerup', (e) => { if (d) { d.px = e.clientX; d.py = e.clientY; stop(true); } });
  root.addEventListener('pointercancel', () => stop(false));
  window.addEventListener('blur', () => stop(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d && d.g) { e.stopPropagation(); e.preventDefault(); stop(false); } }, true);
}

// ---------- Треки и альбомы ----------

let hot = null, gap = null, openT = 0;

function mark(el) {
  if (hot === el) return;
  if (hot) hot.classList.remove('drop-hot');
  hot = el;
  if (hot) hot.classList.add('drop-hot');
}

/** Куда попадёт трек, если отпустить здесь. */
function targetOf(el, y, x) {
  if (!el) return null;
  // Второе окно (2.5): место между строками плейлиста или очереди в нём.
  if (el.closest('#pane')) {
    const at = paneSpot(y, x);
    if (!at) return null;
    const same = (at.kind === 'playlist' && x.order && x.order.id === at.id) || (at.kind === 'queue' && x.queue);
    return { el: null, near: at, line: at.line, kind: at.kind === 'fav' ? 'fav' : 'near', same, hint: tl(at.kind === 'fav' ? 'В избранное' : same ? 'Переставить сюда' : 'Добавить сюда') };
  }
  // Свой порядок в плейлисте (2.1.1): место между строками самого списка. Из второго окна сюда можно и добавить.
  if (el.closest('#content')) {
    const box = S.vl && S.vl.box, c = S.viewCtx;
    if (!box || !box.isConnected || S.view.name !== 'playlist' || c.playlistId !== S.view.param || !c.own || !(x.order && x.order.id === c.playlistId || x.pane)) return null;
    const add = !x.order || x.order.id !== c.playlistId;
    const r = box.getBoundingClientRect(), k = Math.max(0, Math.min(S.viewList.length, Math.round((y - r.top) / ROW)));
    return { el: null, kind: add ? 'add' : 'order', k, line: { x: r.left, y: r.top + k * ROW, w: r.width }, hint: tl(add ? 'Добавить сюда' : 'Переставить сюда') };
  }
  const nav = el.closest('#sidebar .nav[data-view="playlist"]');
  if (nav) return { el: nav, id: nav.dataset.param, hint: tl(`В плейлист «${nav.textContent.trim()}»`), kind: 'pl' };
  const fav = el.closest('#sidebar .nav[data-view="favorites"]');
  if (fav) return { el: fav, hint: tl('В избранное'), kind: 'fav' };
  const group = el.closest('#sidebar .nav-group');
  if (group && group.querySelector('#pl-list')) return { el: group, hint: tl('В новый плейлист'), kind: 'new' };
  if (el.closest('#queue')) return { el: null, at: queueSpot(y), hint: tl('В очередь'), kind: 'queue' };
  const b = el.closest('#b-queue');
  if (b) return { el: b, hint: tl('В конец очереди'), kind: 'queue', at: null };
  return null;
}

const queueRows = () => $$('#queue-list .q-item[data-qi]:not(.current)');
/** Место между строками очереди: считаем по их настоящим местам, без сдвига. */
function queueSpot(y) {
  const list = $('#queue-list'), rows = queueRows();
  if (!rows.length) return { k: 0, i: S.queue.length };
  const at = y - list.getBoundingClientRect().top + list.scrollTop;
  let k = rows.findIndex((r) => at < r.offsetTop + r.offsetHeight / 2);
  if (k < 0) k = rows.length;
  return { k, i: k < rows.length ? +rows[k].dataset.qi : +rows[rows.length - 1].dataset.qi + 1 };
}
function openGap(k) {
  if (gap === k) return;
  gap = k;
  const list = $('#queue-list');
  if (k === null) {
    for (const r of queueRows()) r.style.transform = '';
    setTimeout(() => { if (gap === null) list.classList.remove('q-dragging'); }, 200);
    return;
  }
  list.classList.add('q-dragging');
  queueRows().forEach((r, n) => { r.style.transform = n >= k ? `translateY(${r.offsetHeight}px)` : ''; });
}

let line = null;
function markLine(at) {
  if (!at) { if (line) line.remove(); line = null; return; }
  if (!line) { line = document.createElement('div'); line.className = 'drop-line'; document.body.append(line); }
  line.style.width = `${at.w}px`;
  line.style.transform = `translate(${at.x}px, ${at.y - 1}px)`;
}

function bindTracks() {
  const how = {
    pick(e) {
      if (e.target.closest('button, a, input, select, [data-act], .sl')) return null;
      const row = e.target.closest('.row[data-i]');
      if (row) {
        const i = +row.dataset.i, x = S.viewList[i], c = S.viewCtx, many = S.pick.size > 1 && S.pick.has(i);
        const order = c.playlistId !== undefined && c.own && S.viewList.length > 1 ? { id: c.playlistId, at: many ? pickedPlaces() : [c.idx[i]] } : null;
        if (!x || (x.missing && !order)) return null;
        const list = (many ? picked() : [x]).filter((t) => !t.missing);
        return { list, order, title: many ? tl(tracksWord(S.pick.size)) : x.title, sub: many ? x.title : x.artist || UNKNOWN_ARTIST, cover: x.cover };
      }
      const card = e.target.closest('.card[data-go="album"]');
      const a = card && S.albumByKey.get(card.dataset.key);
      return a ? { list: a.tracks, title: a.name, sub: tl(tracksWord(a.tracks.length)), cover: a.cover } : null;
    },
    ghost: (x) => `<div class="r-cover">${coverHtml(x.cover, true, 128)}</div><div class="dg-text"><div class="r-title">${esc(x.title)}</div><div class="r-sub">${esc(x.sub)}</div></div>`,
    over(x, el, y, g) {
      const to = targetOf(el, y, x), sub = g.querySelector('.r-sub');
      mark(to && to.el);
      openGap(to && to.at ? to.at.k : null);
      markLine(to && to.line);
      const text = to ? to.hint : x.sub;
      if (sub.textContent !== text) sub.textContent = text;
      g.classList.toggle('ok', !!to);
      // Задержались на кнопке очереди — она открывается, можно выбрать место.
      const wait = to && to.kind === 'queue' && to.el && !S.queueOpen;
      if (wait && !openT) openT = setTimeout(() => { if (!S.queueOpen) toggleQueue(true); }, 500);
      else if (!wait) { clearTimeout(openT); openT = 0; }
    },
    drop(x, el, y) {
      const to = targetOf(el, y, x);
      if (!to) return false;
      if (to.kind === 'order') {
        const c = S.viewCtx;
        if (c.playlistId !== x.order.id || !c.own) return false;
        const at = moveInPlaylist(x.order.id, x.order.at, to.k < c.idx.length ? c.idx[to.k] : c.idx[c.idx.length - 1] + 1);
        // Перенесённые остаются выделенными: их можно двигать дальше.
        const row = at < 0 ? -1 : S.viewCtx.idx.indexOf(at);
        if (row >= 0) { selectRow(row); if (x.order.at.length > 1) selectRow(row + x.order.at.length - 1, { range: true }); }
        return true;
      }
      // Второе окно: песни того же списка переставляются, чужие — добавляются.
      if (to.kind === 'near' && to.same) {
        const at = x.order ? moveInPlaylist(x.order.id, x.order.at, to.near.to) : placeInQueue(x.queue, to.near.to);
        if (at >= 0) paneMark(at, (x.order ? x.order.at : x.queue).length);
        return true;
      }
      if (!x.list.length) return false;
      const paths = x.list.map((t) => t.path);
      if (to.kind === 'add') { const c = S.viewCtx; insertInPlaylist(c.playlistId, paths, to.k < c.idx.length ? c.idx[to.k] : c.idx[c.idx.length - 1] + 1); return true; }
      if (to.kind === 'near') {
        if (to.near.kind === 'queue') { insertInQueue(paths, to.near.to); paneMark(to.near.to, paths.length); }
        else { const r = insertInPlaylist(to.near.id, paths, to.near.to); paneMark(r.at, r.n); }
        return true;
      }
      if (to.kind === 'pl') addToPlaylist(to.id, paths);
      else if (to.kind === 'new') newPlaylist(paths);
      else if (to.kind === 'fav') { for (const p of paths) if (!isFav(p)) toggleFav(p); }
      else insertInQueue(paths, to.at ? to.at.i : S.queue.length);
      return true;
    },
    end() { clearTimeout(openT); openT = 0; mark(null); openGap(null); markLine(null); },
  };
  bindDrag($('#content'), how);
  bindDrag($('#pane-list'), { ...how, pick: paneTake });
}

// ---------- Настройка меню ----------

function bindNav() {
  const spot = (el) => el && el.closest('#sidebar [data-ii], #sidebar .nav-drop, #sidebar .nav-ghead, #sidebar .nav-group');
  const groupOf = (t) => +(t.dataset.gi ?? t.dataset.gdrag ?? t.closest('.nav-group').dataset.gi);
  const target = (x, el) => {
    const t = spot(el);
    if (!t) return null;
    const g = settings.sidebar.groups[groupOf(t)];
    if (!g || (x.type === 'item' && g.type === 'playlists')) return null;
    return x.type === 'group' ? t.closest('.nav-group') : t;
  };
  bindDrag($('#sidebar'), {
    pick(e) {
      if (!S.navEdit || e.target.closest('button, input')) return null;
      const it = e.target.closest('[data-ii]'), gh = e.target.closest('[data-gdrag]');
      if (it) return { type: 'item', gi: +it.dataset.gi, ii: +it.dataset.ii, name: it.querySelector('.nav-label').textContent };
      return gh ? { type: 'group', gi: +gh.dataset.gdrag, name: gh.querySelector('.nav-gtitle').value } : null;
    },
    ghost: (x) => `${I.grip}<div class="r-title">${esc(x.name)}</div>`,
    over(x, el) {
      const t = target(x, el);
      for (const m of $$('#sidebar .drag-over')) if (m !== t) m.classList.remove('drag-over');
      if (t) t.classList.add('drag-over');
    },
    drop(x, el) {
      const t = target(x, el);
      if (!t) return false;
      const sb = settings.sidebar, to = groupOf(t);
      if (x.type === 'group') sb.groups.splice(to, 0, sb.groups.splice(x.gi, 1)[0]);
      else {
        const [it] = sb.groups[x.gi].items.splice(x.ii, 1), dest = sb.groups[to].items;
        if (t.dataset.ii === undefined) dest.push(it);
        else dest.splice(+t.dataset.ii - (x.gi === to && x.ii < +t.dataset.ii ? 1 : 0), 0, it);
      }
      saveSidebar();
      return true;
    },
    end() { for (const m of $$('#sidebar .drag-over')) m.classList.remove('drag-over'); },
  });
}

export function initDrag() { bindTracks(); bindNav(); }
