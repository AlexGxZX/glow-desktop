// Glow для ПК — books.js (2.3): аудиокниги и подкасты. Место в каждом файле запоминается, скорость своя у каждой
// книги, главы — из файла. В случайную музыку книги не попадают.

import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { playTracks, setSleep, updateButtons } from './player.js';
import { LS, S, curTrack, engine, saveSettings, settings } from './state.js';
import { coverHtml, viewHead, mountList } from './ui.js';
import { $, TAURI, UNKNOWN_ARTIST, esc, invoke, plural, toast } from './util.js';
import { go, render } from './views.js';

const GENRE = /аудиокниг|подкаст|audio ?book|podcast|spoken|радиоспектакл|лекци/i;
const B = {
  pos: {}, // путь → { p: место, d: дослушан, at: когда }
  speed: {}, // книга → скорость
  chaps: new Map(), // путь → [{ t, title }]
  saved: 0, end: null,
};
const dirs = () => settings.bookDirs || [];

export function isBook(t) {
  if (!t || t.ym) return false;
  return /\.m4b$/i.test(t.path || '') || GENRE.test(t.genre || '') || dirs().some((d) => t.folder === d || String(t.folder || '').startsWith(`${d}\\`) || String(t.folder || '').startsWith(`${d}/`));
}
export const isBookDir = (path) => dirs().includes(path);
export function flipBookDir(path) {
  settings.bookDirs = isBookDir(path) ? dirs().filter((x) => x !== path) : [...dirs(), path];
  saveSettings();
  toast(isBookDir(path) ? 'Теперь это аудиокниги: место запоминается, раздел «Книги и подкасты»' : 'Папка снова с музыкой', 3500);
  render($('#content').scrollTop);
}

/** Книга — альбом, а без альбома — папка. */
const keyOf = (t) => (t.album ? `${t.album_artist || t.artist || ''}|${t.album}` : t.folder || t.path);
export const bookPace = (t) => [B.speed[keyOf(t)] || 1, 1, true];
export const bookSpeed = (t = engine.track) => (t ? B.speed[keyOf(t)] || 1 : 1);
export function setBookSpeed(v) {
  const t = engine.track;
  if (!t) return;
  B.speed[keyOf(t)] = Math.round(v * 20) / 20;
  LS.set('bookSpeed', B.speed);
}

/** С какого места включать файл: на три секунды раньше, чтобы вспомнить, о чём речь. */
export function bookAt(t) {
  const s = isBook(t) && B.pos[t.path];
  return s && !s.d && s.p > 10 ? s.p - 3 : 0;
}

function keep(force = false) {
  const t = engine.track;
  if (!t || !isBook(t)) return;
  const now = Date.now(), p = engine.time, d = engine.duration || t.duration || 0;
  if (!force && now - B.saved < 5000) return;
  if (p < 1) return;
  B.saved = now;
  B.pos[t.path] = d && p > d - Math.min(20, d * 0.02) ? { p: 0, d: 1, at: now } : { p: Math.round(p * 10) / 10, at: now };
  LS.set('books', B.pos);
}

// ================= Главы =================

export async function chapters(t) {
  if (!t || !TAURI) return [];
  if (!B.chaps.has(t.path)) B.chaps.set(t.path, await invoke('book_chapters', { path: t.path }).catch(() => []) || []);
  return B.chaps.get(t.path);
}
export const chaptersNow = (t) => (t && B.chaps.get(t.path)) || [];
export const chapterAt = (list, time) => { let i = -1; list.forEach((c, k) => { if (c.t <= time + 0.3) i = k; }); return i; };
/** Таймер сна до конца главы. */
export function sleepAtChapter() {
  const t = engine.track, l = chaptersNow(t), i = chapterAt(l, engine.time);
  if (!l.length || !l[i + 1]) { setSleep('eot'); return; }
  B.end = { path: t.path, t: l[i + 1].t };
  toast('Остановлю в конце главы');
}

// ================= Раздел =================

function groups() {
  const m = new Map();
  for (const t of S.tracks) {
    if (!isBook(t) || t.missing) continue;
    const k = keyOf(t);
    if (!m.has(k)) m.set(k, { key: k, name: t.album || (t.folder || '').split(/[\\/]/).pop() || t.title, author: t.album_artist || t.artist || '', cover: '', list: [], at: 0, dur: 0, heard: 0 });
    const g = m.get(k), s = B.pos[t.path];
    g.list.push(t); g.cover = g.cover || t.cover; g.dur += t.duration || 0;
    if (s) { g.at = Math.max(g.at, s.at || 0); g.heard += s.d ? t.duration || 0 : s.p; }
  }
  for (const g of m.values()) g.list.sort((a, b) => (a.disc_no || 0) - (b.disc_no || 0) || (a.track_no || 0) - (b.track_no || 0) || a.path.localeCompare(b.path, 'ru', { numeric: true }));
  return [...m.values()].sort((a, b) => b.at - a.at || a.name.localeCompare(b.name, 'ru', { numeric: true }));
}
/** Где остановились: последний недослушанный файл, иначе первый, который ещё не открывали. */
function stopAt(g) {
  let best = -1, at = 0;
  g.list.forEach((t, i) => { const s = B.pos[t.path]; if (s && s.at > at) { at = s.at; best = s.d ? Math.min(i + 1, g.list.length - 1) : i; } });
  return Math.max(0, best);
}
const left = (s) => { const m = Math.max(1, Math.round(s / 60)), h = Math.floor(m / 60); return h ? `${h} ${tl('ч')} ${m % 60} ${tl('мин')}` : `${m} ${tl('мин')}`; };

export function renderBooks(c, key) {
  const all = groups(), one = key && all.find((g) => g.key === key);
  if (one) {
    c.innerHTML = viewHead({ title: one.name, metaText: esc(one.author), cover: one.cover, actions: false,
      extra: `<button class="btn primary" data-bk="${esc(one.key)}">${I.play}${one.heard ? 'Продолжить' : 'Слушать'}</button>` }) + '<div id="tl"></div>';
    mountList($('#tl'), one.list, { numbers: 'track' });
  } else {
    c.innerHTML = viewHead({ title: 'Книги и подкасты', metaText: all.length ? plural(all.length, 'книга', 'книги', 'книг') : '', noCover: true, actions: false }) + (all.length
      ? `<div class="bk-list">${all.map((g) => {
        const p = g.dur ? Math.min(1, g.heard / g.dur) : 0, done = p > 0.985;
        return `<div class="bk-it" data-bkopen="${esc(g.key)}" tabindex="0"><div class="bk-pic">${coverHtml(g.cover)}</div>
          <div class="grow"><div class="body-strong bk-n">${esc(g.name)}</div><div class="caption bk-a">${esc(g.author || UNKNOWN_ARTIST)}</div>
            <div class="bk-bar"><i style="width:${(p * 100).toFixed(1)}%"></i></div>
            <div class="caption bk-l">${done ? tl('Дослушано') : g.heard ? `${tl('Осталось')} ${left(g.dur - g.heard)}` : left(g.dur)}</div></div>
          <button class="btn${g.heard && !done ? ' primary' : ''}" data-bk="${esc(g.key)}">${I.play}${done ? 'Заново' : g.heard ? 'Продолжить' : 'Слушать'}</button></div>`;
      }).join('')}</div>`
      : `<div class="empty">${I.book}<div class="heading">Книг пока нет</div><p class="muted">Glow узнаёт их по файлам .m4b и жанру «Аудиокнига» или «Подкаст». Остальные отметь сам: правый щелчок по папке, «Это книги или подкасты».</p><button class="btn" data-go="folders">${I.folder}Папки</button></div>`);
  }
}

export function initBooks() {
  B.pos = LS.get('books', {}); B.speed = LS.get('bookSpeed', {});
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bk]'), o = b ? null : e.target.closest('[data-bkopen]');
    if (o) { go('books', o.dataset.bkopen); return; }
    const g = b && groups().find((x) => x.key === b.dataset.bk);
    if (!g) return;
    if (g.heard / (g.dur || 1) > 0.985) { for (const t of g.list) delete B.pos[t.path]; LS.set('books', B.pos); }
    playTracks(g.list, stopAt(g));
  });
  engine.addEventListener('timeupdate', () => {
    keep();
    if (B.end) {
      const t = engine.track;
      if (!t || t.path !== B.end.path) B.end = null;
      else if (engine.time >= B.end.t) { B.end = null; engine.pause(); updateButtons(); keep(true); }
    }
  });
  let was = false;
  engine.addEventListener('statechange', () => { if (was && !engine.playing) keep(true); was = engine.playing; });
  engine.addEventListener('ended', () => { const t = engine.track; if (isBook(t)) { B.pos[t.path] = { p: 0, d: 1, at: Date.now() }; LS.set('books', B.pos); } });
  // Файл дочитан, пошёл следующий: предыдущий отмечаем.
  let prev = null;
  const step = () => { const t = curTrack(); if (prev && prev !== t && isBook(prev) && B.pos[prev.path] && !B.pos[prev.path].d && prev.duration && B.pos[prev.path].p > prev.duration - 15) { B.pos[prev.path] = { p: 0, d: 1, at: Date.now() - 1 }; LS.set('books', B.pos); } prev = t; if (isBook(t)) chapters(t).then(() => document.dispatchEvent(new Event('glow-chapters'))); };
  engine.addEventListener('trackchange', step);
  window.addEventListener('beforeunload', () => keep(true));
}
export const bookLine = (t) => { const l = chaptersNow(t), i = chapterAt(l, engine.time); return i >= 0 ? l[i].title || `${tl('Глава')} ${i + 1}` : ''; };
