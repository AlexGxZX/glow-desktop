// Glow для ПК — peek.js (2.2): стрелки в сетках карточек и быстрый взгляд.
// Стрелками выбрал альбом — пробел открывает карточку с песнями поверх сетки. Без выбора пробел, как всегда, пауза.

import { I } from './icons.js';
import { glideGoal, glideTo } from './glide.js';
import { addToQueue, playTracks } from './player.js';
import { S, curTrack, settings } from './state.js';
import { coverHtml, folderArt, folderName, listMeta } from './ui.js';
import { $, UNKNOWN_ARTIST, clamp, esc, fmt } from './util.js';
import { go } from './views.js';

let P = null; // открытая карточка: { el, i }
const grid = () => (S.vl && S.vl.grid && S.vl.box.isConnected && !S.nowOpen && !S.mini ? S.vl.grid : null);
export const gridPicked = () => { const g = grid(); return g && S.gsel >= 0 && S.gsel < g.items.length ? g.items[S.gsel] : null; };
export const peekOpen = () => !!P;

const kindOf = () => ({ albums: 'album', artists: 'artist', folders: 'folder' }[S.view.name] || '');
const info = (x, kind) => (kind === 'album' ? { title: x.name, sub: [x.artist, x.year].filter(Boolean).join(' · '), art: coverHtml(x.cover, true, 512), key: x.key }
  : kind === 'artist' ? { title: x.name, sub: '', art: coverHtml(x.cover, true, 512), key: x.name }
    : { title: folderName(x.path), sub: x.path, art: folderArt(x), key: x.path });
const tracksOf = (x) => (x.tracks.length ? x.tracks : [...(x.albums || [])].flatMap((k) => (S.albumByKey.get(k) || { tracks: [] }).tracks));

function mark() {
  const g = grid();
  if (!g) return;
  for (const el of S.vl.box.children) el.classList.toggle('gsel', +el.dataset.gi === S.gsel);
}

/** Выбрать карточку и довезти её до экрана. −1 — снять выбор. */
export function selectCard(i) {
  S.gsel = i;
  mark();
  const g = grid();
  if (!g || i < 0) return;
  const c = $('#content'), b = c.getBoundingClientRect(), pos = g.place(i), left = c.scrollTop;
  const from = glideGoal(c) - left, y = pos.top - b.top - from, low = Math.min(c.clientHeight, $('#playerbar').getBoundingClientRect().top - b.top) - 14;
  if (y < 14) glideTo(c, left + from + y - 14, { near: 1.5 });
  else if (y + pos.height > low) glideTo(c, left + from + y + pos.height - low, { near: 1.5 });
}

/** Шаг стрелкой: dx — карточка, dy — ряд. false — сетки нет или ← → без выбора (там перемотка). */
export function walkGrid(dx, dy) {
  const g = grid();
  if (!g || !g.items.length) return false;
  if (S.gsel < 0 || S.gsel >= g.items.length) {
    if (dx) return false;
    selectCard(clamp(g.seen(), 0, g.items.length - 1));
    return true;
  }
  const n = g.items.length, to = dy ? S.gsel + dy * g.cols() : S.gsel + dx;
  // Последний ряд бывает неполным: вниз — на последнюю карточку, а не никуда.
  const last = Math.floor((n - 1) / g.cols()) * g.cols();
  selectCard(to < 0 ? (dy ? S.gsel : 0) : to >= n ? (dy && S.gsel >= last ? S.gsel : n - 1) : to);
  if (P) fill();
  return true;
}

function fill() {
  const x = gridPicked(), kind = kindOf();
  if (!x || !P) return;
  const it = info(x, kind), list = tracksOf(x), cur = curTrack();
  P.kind = kind; P.list = list; P.key = it.key;
  const seen = list.slice(0, 200);
  P.el.innerHTML = `<div class="pk-art${kind === 'artist' ? ' round' : ''}">${it.art}</div>
    <div class="pk-side"><div class="pk-head"><h2 class="display">${esc(it.title)}</h2><div class="caption">${esc(it.sub)}</div><div class="caption">${listMeta(list)}</div></div>
      <div class="pk-list">${seen.map((t, i) => `<button class="pk-row${cur && cur.path === t.path ? ' on' : ''}" data-pk="${i}"><span class="pk-n">${kind === 'album' && t.track_no ? t.track_no : i + 1}</span><span class="pk-t">${esc(t.title)}${kind === 'album' && (t.artist || UNKNOWN_ARTIST) === x.artist ? '' : `<span class="caption"> ${esc(t.artist || '')}</span>`}</span><span class="time">${fmt(t.duration)}</span></button>`).join('')}</div>
      <div class="pk-acts"><button class="btn primary" data-pkc="play">${I.play}Слушать</button><button class="btn" data-pkc="queue">${I.queue}В очередь</button><button class="btn" data-pkc="open">${I.expand}Открыть</button></div></div>`;
}

export function openPeek(i = S.gsel) {
  if (P || !grid() || !kindOf()) return false;
  selectCard(i);
  const x = gridPicked();
  if (!x) return false;
  const back = document.createElement('div');
  back.id = 'peek';
  back.innerHTML = '<div class="pk-card" role="dialog" aria-label="Быстрый взгляд"></div>';
  document.body.appendChild(back);
  P = { back, el: back.firstElementChild };
  fill();
  back.addEventListener('pointerdown', (e) => { if (e.target === back) closePeek(); });
  back.addEventListener('contextmenu', (e) => e.preventDefault());
  P.el.addEventListener('click', (e) => {
    const r = e.target.closest('[data-pk]'), c = e.target.closest('[data-pkc]');
    if (r) { playTracks(P.list, +r.dataset.pk); fill(); }
    else if (c) act(c.dataset.pkc);
  });
  back.classList.add('on');
  fly(true);
  return true;
}

function act(cmd) {
  const { list, kind, key } = P;
  if (cmd === 'play') playTracks(list, 0);
  else if (cmd === 'queue') addToQueue(list.map((t) => t.path));
  closePeek(cmd === 'open');
  if (cmd === 'open') go(kind, key);
}

/** Карточка вырастает из своей обложки в сетке и складывается обратно в неё. */
function fly(open, then) {
  const src = [...(S.vl ? S.vl.box.children : [])].find((el) => +el.dataset.gi === S.gsel), art = src && (src.querySelector('.card-art, .r-cover') || src);
  const el = P.el, back = P.back;
  if (settings.animations === false || document.hidden || !art) { if (then) then(); return; }
  const a = art.getBoundingClientRect(), b = el.getBoundingClientRect(), k = Math.max(0.12, a.height / b.height);
  const small = { transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${k})`, opacity: 0 };
  const opt = { duration: open ? 260 : 180, easing: open ? 'cubic-bezier(.2,.9,.25,1)' : 'cubic-bezier(.4,0,.9,.6)', fill: 'both' };
  const an = el.animate(open ? [small, { opacity: 1, offset: 0.45 }, { transform: 'none', opacity: 1 }] : [{ transform: 'none', opacity: 1 }, small], opt);
  back.animate([{ backgroundColor: 'rgb(0 0 0 / 0)' }, {}], { duration: opt.duration, direction: open ? 'normal' : 'reverse', fill: 'both' });
  an.onfinish = () => { if (open) an.cancel(); if (then) then(); };
}

export function closePeek(now = false) {
  if (!P) return false;
  const { back } = P;
  back.style.pointerEvents = 'none';
  if (now) { back.remove(); P = null; return true; }
  fly(false, () => back.remove());
  P = null;
  return true;
}

/** Клавиши сетки и карточки. true — клавиша занята. */
export function peekKey(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  const g = grid();
  if (P && !g) closePeek(true);
  if (!g) return false;
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
  if (step && walkGrid(...step)) { e.preventDefault(); return true; }
  if (!gridPicked()) return false;
  if (e.code === 'Space') { e.preventDefault(); if (P) closePeek(); else openPeek(); return true; }
  if (e.key === 'Escape') { if (!closePeek()) selectCard(-1); return true; }
  if (e.code === 'Enter') { e.preventDefault(); if (P) act('play'); else { const x = gridPicked(), kind = kindOf(); go(kind, info(x, kind).key); } return true; }
  return false;
}
