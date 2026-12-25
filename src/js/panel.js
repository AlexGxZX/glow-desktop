// Glow для ПК — panel.js (2.2): правая панель. Рядом со списком — очередь, текст песни или всё о треке.
// Очередь рисует player.js, здесь вкладки, текст и «О треке».

import { I } from './icons.js';
import { bkText } from './bpmkey.js';
import { glideTo } from './glide.js';
import { lineAt } from './lyrics.js';
import { loadLyrics, playTracks, setRating, toggleQueue } from './player.js';
import { similarTo } from './similar.js';
import { S, curTrack, engine, meta, saveSettings, settings } from './state.js';
import { coverHtml, starsHtml, techText } from './ui.js';
import { $, $$, UNKNOWN_ARTIST, esc, fmt, invoke, pluralWord } from './util.js';
import { go, whenText } from './views.js';

const TABS = { queue: 'Очередь', text: 'Текст', info: 'О треке' };
const tab = () => (TABS[settings.panelTab] ? settings.panelTab : 'queue');
const shown = (id) => S.queueOpen && tab() === id;
let line = -2, textKey = '', infoKey = '', held = 0;

/** Открыть вкладку; та же ещё раз из меню — просто остаётся. */
export function panelTab(id) {
  if (!TABS[id]) return;
  settings.panelTab = id;
  saveSettings();
  if (!S.queueOpen) toggleQueue(true); else drawPanel();
}

/** Зовётся при открытии панели, смене трека и текста. */
export function drawPanel() {
  const q = $('#queue'), id = tab();
  if (!q || !S.queueOpen) return;
  for (const b of $$('[data-ptab]', q)) { b.classList.toggle('on', b.dataset.ptab === id); b.setAttribute('aria-selected', b.dataset.ptab === id); }
  $('#queue-clear').style.display = id === 'queue' ? '' : 'none';
  $('#queue-list').style.display = id === 'queue' ? '' : 'none';
  $('#panel-text').style.display = id === 'text' ? '' : 'none';
  $('#panel-info').style.display = id === 'info' ? '' : 'none';
  if (id === 'text') text(); else if (id === 'info') about();
}

function text() {
  const box = $('#panel-text'), t = curTrack(), ly = S.lyrics && t && S.lyricsFor === t.path ? S.lyrics : null;
  const key = `${t ? t.path : ''}|${ly ? ly.lines.length : S.lyricsSearching ? 'wait' : 'none'}|${ly && ly.synced}`;
  if (key === textKey) { panelLine(true); return; }
  textKey = key; line = -2;
  box.classList.toggle('plain', !!ly && !ly.synced);
  if (!t) box.innerHTML = '<div class="pn-none muted">Ничего не играет</div>';
  else if (ly) box.innerHTML = ly.lines.map((l, i) => `<div class="pl-ly" data-pl="${i}">${esc(l.text) || '♪'}</div>`).join('');
  else if (S.lyricsSearching) box.innerHTML = '<div class="pn-none muted">Ищу текст в интернете…</div>';
  else box.innerHTML = `<div class="pn-none muted">Текста для этого трека нет${settings.offline ? '' : '<br><button class="btn" data-pcmd="find">Найти в интернете</button>'}</div>`;
  box.scrollTop = 0;
  panelLine(true);
}

/** Строка под голосом. Человек листает текст сам — четыре секунды не мешаем. */
export function panelLine(force = false) {
  if (!shown('text') || !S.lyrics || !S.lyrics.synced) return;
  const i = lineAt(S.lyrics, engine.time);
  if (i === line && !force) return;
  line = i;
  const box = $('#panel-text'), was = $('.pl-ly.cur', box), el = $(`[data-pl="${i}"]`, box);
  if (was && was !== el) was.classList.remove('cur');
  if (el) el.classList.add('cur');
  if (performance.now() - held < 4000 && !force) return;
  glideTo(box, el ? el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2 : 0, { tau: 140 });
}

const cell = (k, v) => (v ? `<div class="k">${k}</div><div class="v">${v}</div>` : '');
function about() {
  const box = $('#panel-info'), t = curTrack();
  const key = t ? `${t.path}|${meta.ratings[t.path] || 0}|${meta.plays[t.path] || 0}|${bkText(t)}` : '';
  if (key === infoKey && box.children.length) return;
  const same = infoKey.split('|')[0] === key.split('|')[0] ? $('.pn-sim', box) : null;
  infoKey = key;
  if (!t) { box.innerHTML = '<div class="pn-none muted">Ничего не играет</div>'; return; }
  const n = meta.plays[t.path] || 0, last = meta.last[t.path];
  box.innerHTML = `<div class="pn-cover">${coverHtml(t.cover, true, 768)}</div>
    <div class="pn-title heading">${esc(t.title)}</div><button class="pn-artist" data-pcmd="artist">${esc(t.artist || UNKNOWN_ARTIST)}</button>
    <div class="pn-stars">${starsHtml(meta.ratings[t.path] || 0)}</div>
    <div class="kv">${cell('Альбом', t.album ? `<button class="pn-link" data-pcmd="album">${esc(t.album)}</button>` : '')}${cell('Год', esc(t.year))}${cell('Жанр', esc(t.genre))}${cell('Темп и ключ', esc(bkText(t)))}${cell('Файл', esc(techText(t)))}${cell('Слушал', n ? `${n} ${pluralWord(n, 'раз', 'раза', 'раз')}` : '')}${cell('Последний раз', last ? whenText(last) : '')}</div>
    ${t.ym || t.missing ? '' : `<div class="pn-acts"><button class="btn-text" data-pcmd="reveal">Показать в папке</button><button class="btn-text" data-pcmd="similar">Похожие песни</button></div>`}<div class="pn-sim"></div>`;
  box.scrollTop = 0;
  if (same) { $('.pn-sim', box).replaceWith(same); return; }
  if (!t.ym && !t.missing) similarTo(t, 6).then((list) => {
    if (curTrack() !== t || !list.length || !$('.pn-sim', box)) return;
    box._sim = list.map((x) => x.t);
    $('.pn-sim', box).innerHTML = `<div class="overline q-label">Похоже звучат</div>${list.map(({ t: x }, i) => `<button class="q-item" data-psim="${i}"><div class="r-cover">${coverHtml(x.cover, false, 128)}</div><div class="q-text"><div class="r-title">${esc(x.title)}</div><div class="r-sub">${esc(x.artist || UNKNOWN_ARTIST)}</div></div><span class="time">${fmt(x.duration)}</span></button>`).join('')}`;
  });
}

export function initPanel() {
  const hold = () => { held = performance.now(); };
  $('#panel-text').addEventListener('wheel', hold, { passive: true });
  $('#panel-text').addEventListener('pointerdown', hold);
  $('#queue').addEventListener('click', (e) => {
    const l = e.target.closest('[data-pl]'), c = e.target.closest('[data-pcmd]'), s = e.target.closest('#panel-info [data-star]'), m = e.target.closest('[data-psim]'), t = curTrack();
    if (l && S.lyrics && S.lyrics.synced) { held = 0; engine.seek(S.lyrics.lines[+l.dataset.pl].t); return; }
    if (s && t) { setRating(t.path, +s.dataset.star); about(); return; }
    if (m) { playTracks($('#panel-info')._sim, +m.dataset.psim); return; }
    if (!c || !t) return;
    const k = c.dataset.pcmd;
    if (k === 'artist') go('artist', t.artist || UNKNOWN_ARTIST);
    else if (k === 'album' && t._album) go('album', t._album);
    else if (k === 'reveal') invoke('reveal', { path: t.path });
    else if (k === 'similar') go('similar', t.path);
    else if (k === 'find') { textKey = ''; loadLyrics(true); drawPanel(); }
  });
}
