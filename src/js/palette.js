// Glow для ПК — palette.js (1.38): быстрый поиск Ctrl+K.
// Одна строка находит треки, альбомы, исполнителей, разделы, настройки и действия.

import { openBlind, openEarTest } from './eartest.js';
import { openPlaces, pacePreset, stepAb } from './places.js';
import { openClipMaker } from './clip.js';
import { toggleMilk } from './milkshow.js';
import { capsulesDialog } from './capsule.js';
import { I } from './icons.js';
import { openWorld } from './world3d.js';
import { t as tl } from './i18n.js';
import { STYLES } from './theme.js';
import { openModal, topModal } from './dialogs.js';
import { openEq } from './eqdialog.js';
import { addFolder, scan } from './library.js';
import { openMiniPlayer } from './handlers.js';
import { karaokeOn, karaokeSolo, setKaraoke } from './karaoke.js';
import { toggleKino } from './kinetic.js';
import { addToQueue, cycleRepeat, next, openNow, playTracks, prev, setSleep, toggleFav, togglePlay, toggleQueue, toggleShuffle, updateButtons } from './player.js';
import { FIND_WORDS, findMarks, findScore, swapLayout } from './pure.js';
import { afterSetting, renderSettings, useStyle } from './settings.js';
import { isSimple, placeName, setSettingsMode, showSetting } from './setpages.js';
import { radioOn } from './radio.js';
import { voiceListen } from './voice.js';
import { DESKS, toDesk } from './desks.js';
import { togglePane } from './pane.js';
import { openTab, reopenTab } from './tabs.js';
import { DOING, doingToggle } from './modes.js';
import { BUILTIN_NAV, toggleNav } from './sidebar.js';
import { LS, S, curTrack, engine, isFav, meta, saveSettings, settings } from './state.js';
import { MODES, setGlowMode } from './start.js';
import { openPicture } from './picdialog.js';
import { startTour } from './tips.js';
import { checkUpdates } from './updates.js';
import { $, $$, esc, fmt, invoke, norm, picSrc, toast } from './util.js';
import { go } from './views.js';
import { glideInto, glideTo } from './glide.js';

const GROUPS = { top: 'Лучшее совпадение', recent: 'Недавнее', a: 'Действия', t: 'Треки', al: 'Альбомы', ar: 'Исполнители', p: 'Плейлисты', v: 'Разделы', s: 'Настройки', st: 'Стили' };
const LIMIT = { a: 5, t: 7, al: 4, ar: 4, p: 4, v: 4, s: 6, st: 4 };

let P = null; // { m, list, items, i, base }

// ================= Что можно найти =================

/** Действия: [id, иконка, название, что сделать]. Другие слова, по которым их ищут, — FIND_WORDS в pure.js. */
function actions() {
  const t = curTrack();
  const has = (f) => () => { if (curTrack()) f(); else toast('Сначала включи песню'); };
  return [
    ['play', engine.playing ? 'pause' : 'play', engine.playing ? 'Пауза' : 'Играть', togglePlay],
    ['next', 'next', 'Следующий трек', next],
    ['prev', 'prev', 'Предыдущий трек', prev],
    ['fav', 'heart', t && isFav(t.path) ? 'Убрать из избранного' : 'В избранное', has(() => toggleFav(curTrack().path))],
    ['shuffle', 'shuffle', S.shuffle ? 'Играть по порядку' : 'Перемешать очередь', toggleShuffle],
    ['repeat', 'repeat', 'Переключить повтор', cycleRepeat],
    ['all', 'shuffle', 'Вся музыка вперемешку', () => { if (S.tracks.length) playTracks(S.tracks, Math.floor(Math.random() * S.tracks.length), { shuffle: true }); }],
    ['mute', settings.muted ? 'volume' : 'mute', settings.muted ? 'Включить звук' : 'Выключить звук', () => { settings.muted = !settings.muted; engine.setMuted(settings.muted); saveSettings(); updateButtons(); }],
    ['kar', 'mic', karaokeOn() ? 'Выключить караоке' : 'Включить караоке', () => setKaraoke(!karaokeOn(), true)],
    ['solo', 'mic', 'Караоке: только голос', karaokeSolo],
    ['kino', 'kino', 'Кинотекст: слова на весь экран', has(() => { if (!S.nowOpen) openNow(); toggleKino(true); })],
    ['milk', 'milk', 'Визуализатор на весь экран', has(() => { if (!S.nowOpen) openNow(); toggleMilk(true); })],
    ['clip', 'cam', 'Снять клип', has(() => openClipMaker())],
    ['inst', 'sun', settings.instLight ? 'Выключить свет по инструментам' : 'Включить свет по инструментам', () => { settings.instLight = !settings.instLight; afterSetting('instLight'); }],
    ['dj', 'shuffle', settings.dj ? 'Выключить диджея' : 'Включить диджея', () => { settings.dj = !settings.dj; afterSetting('dj'); toast(settings.dj ? 'Диджей включён: треки сводятся по битам' : 'Диджей выключен', 2200); }],
    ['lyrics', 'lyrics', 'Текст песни', has(() => openNow('lyrics'))],
    ['now', 'up', 'Экран воспроизведения', has(() => openNow())],
    ['queue', 'queue', 'Очередь', () => toggleQueue()],
    ['eq', 'eq', 'Эквалайзер', openEq],
    ['places', 'place', 'Места: машина, вечеринка, радио, зал', () => openPlaces()],
    ['pslow', 'timer', 'Замедлить с эхом (slowed + reverb)', has(() => pacePreset('slow'))],
    ['pnight', 'timer', 'Найткор: быстрее и выше', has(() => pacePreset('night'))],
    ['pnone', 'timer', 'Вернуть обычную скорость', has(() => pacePreset('none'))],
    ['ab', 'repeat', 'Петля A–B: отметить начало или конец', has(stepAb)],
    ['partsp', 'eq', 'Пульт по инструментам', has(() => openPlaces(null, 'parts'))],
    ['ear', 'ear', 'Проверка слуха', openEarTest],
    ['blind', 'ab', 'Слепой тест: оригинал или MP3', openBlind],
    ['books', 'book', 'Книги и подкасты', () => go('books')],
    ['s30', 'timer', 'Таймер сна: 30 минут', () => setSleep(30)],
    ['eot', 'timer', 'Таймер сна: до конца трека', () => setSleep('eot')],
    ['s0', 'timer', 'Выключить таймер сна', () => setSleep(0)],
    ['mini', 'mini', 'Мини-плеер', openMiniPlayer],
    ['nav', 'sidebar', 'Показать или скрыть боковое меню', toggleNav],
    ...Object.entries(DESKS).map(([k, d]) => [`dk-${k || 'main'}`, d.icon, `${tl('Рабочее место')}: ${tl(d.name)}`, () => toDesk(k)]),
    ['tabnew', 'tab', 'Новая вкладка', () => openTab()],
    ['tabback', 'tab', 'Вернуть закрытую вкладку', reopenTab],
    ['pane', 'split', settings.paneOn ? 'Закрыть второе окно' : 'Второе окно рядом', () => togglePane()],
    ['scan', 'refresh', 'Пересканировать медиатеку', () => scan()],
    ['folder', 'folder', 'Добавить папку с музыкой', addFolder],
    ['reveal', 'folder', 'Показать играющий файл в папке', has(() => { const c = curTrack(); if (!c.ym) invoke('reveal', { path: c.path }); })],
    ['update', 'refresh', 'Проверить обновления', () => checkUpdates(true)],
    ['fine', 'settings', isSimple() ? 'Показать все настройки' : 'Простые настройки', () => { setSettingsMode(isSimple() ? 'fine' : 'simple'); go('settings'); }],
    ...Object.entries(MODES).map(([k, m]) => [`m-${k}`, 'smart', `${tl('Режим Glow')}: ${tl(m[0])}`, () => setGlowMode(k)]),
    ...Object.entries(DOING).map(([k, d]) => [`do-${k}`, d.icon, `${tl('Режим')}: ${tl(d.name)}`, () => doingToggle(k)]),
    ['voice', 'voice', 'Голосовая команда', voiceListen],
    ['radio', 'tower', settings.radio ? 'Выключить Радио Glow' : 'Включить Радио Glow', () => radioOn()],
    ['pic', 'palette', 'Стиль из картинки', () => openPicture()],
    ['tour', 'info', 'Тур по Glow', startTour],
    ['w3d', 'scene', 'Войти в 3D-дом', () => openWorld()],
    ['caps', 'timer', 'Капсулы времени', capsulesDialog],
  ].map(([id, icon, title, run]) => ({ id: `a:${id}`, g: 'a', icon, title: tl(title), extra: `${FIND_WORDS[id] || (id.startsWith('m-') ? FIND_WORDS.mode : '')} ${title}`, run }));
}

/** Строки настроек берём из самой страницы настроек — отдельного списка нет, забыть нечего. */
function settingRows() {
  const box = document.createElement('div');
  const keep = [S.setQuery, S.setTab];
  S.setQuery = '';
  renderSettings(box);
  [S.setQuery, S.setTab] = keep;
  const out = [];
  for (const g of box.querySelectorAll('.set-group')) {
    const head = g.querySelector('.heading').textContent.trim();
    for (const r of g.querySelectorAll('.set-row')) {
      const lb = r.querySelector('.lbl > div');
      const label = lb ? lb.textContent.trim() : '';
      if (!label) continue;
      const cap = r.querySelector('.lbl > .caption');
      const tg = r.querySelectorAll('[data-toggle]');
      const key = tg.length === 1 && r.querySelectorAll('button, select, input').length === 1 ? tg[0].dataset.toggle : '';
      const { tab, page } = g.dataset;
      const hint = cap ? cap.textContent.replace(/\s+/g, ' ').trim() : '';
      out.push({ id: `s:${head}/${label}`, g: 's', icon: 'settings', title: tl(label), sub: placeName(tab, page) || tl(head), extra: `${label} ${head} ${tl(head)} ${hint} ${tl(hint)}`, key,
        run: () => showSetting(tab, label, page), stay: key ? () => { settings[key] = !settings[key]; afterSetting(key); } : null });
    }
  }
  return out;
}

/** Всё, кроме треков: их много, они проверяются отдельно. */
function base() {
  const nav = Object.values(BUILTIN_NAV).filter(([v]) => v !== 'yandex' || settings.ymOn)
    .map(([view, param, label, icon]) => ({ id: `v:${view}:${param || ''}`, g: 'v', icon, title: tl(label), extra: label, run: () => go(view, param) }));
  nav.push({ id: 'v:settings:', g: 'v', icon: 'settings', title: tl('Настройки'), extra: FIND_WORDS.settings, run: () => go('settings') });
  const styles = Object.entries(STYLES).filter(([id]) => id !== '__edit')
    .map(([id, s]) => ({ id: `st:${id}`, g: 'st', icon: 'palette', title: s.name, sub: tl('Стиль'), extra: `${FIND_WORDS.style} ${s.sub || ''}`, run: () => useStyle(id) }));
  const pls = [...meta.playlists.map((p) => ({ id: `p:${p.id}`, g: 'p', icon: 'playlist', title: p.name, extra: FIND_WORDS.playlist, run: () => go('playlist', p.id) })),
    ...meta.smartLists.map((p) => ({ id: `px:${p.id}`, g: 'p', icon: 'smart', title: p.name, extra: FIND_WORDS.smart, run: () => go('smartx', p.id) }))];
  const al = S.albums.map((a) => ({ id: `al:${a.key}`, g: 'al', icon: 'album', cover: a.tracks[0] && a.tracks[0].cover, title: a.name, sub: a.artist || (a.tracks[0] && a.tracks[0].artist) || '', extra: a.artist || (a.tracks[0] && a.tracks[0].artist) || '', run: () => go('album', a.key), alt: () => playTracks(a.tracks, 0) }));
  const ar = S.artists.map((a) => ({ id: `ar:${a.name}`, g: 'ar', icon: 'artist', title: a.name, extra: '', run: () => go('artist', a.name), alt: () => playTracks(a.tracks, 0) }));
  const list = [...actions(), ...nav, ...settingRows(), ...styles, ...pls, ...al, ...ar];
  for (const x of list) { x.nt = norm(x.title); x.ne = norm(x.extra); }
  return list;
}

const trackItem = (t) => ({ id: `t:${t.path}`, g: 't', icon: 'music', cover: t.cover, title: t.title, sub: [t.artist, t.album].filter(Boolean).join(' · '), time: t.duration, nt: norm(t.title),
  run: () => playTracks([t, ...S.tracks.filter((x) => x !== t && x.album === t.album && x.folder === t.folder)], 0), alt: () => { addToQueue([t.path]); } });

// ================= Поиск =================

function search(q) {
  const out = [];
  const pass = (words, k) => {
    for (const x of P.base) { const s = findScore(words, x.nt, x.ne); if (s) out.push([s * k + ({ a: 0.12, v: 0.1, s: -0.12, st: -0.05 }[x.g] || 0), x]); }
    for (const t of S.tracks) {
      if (!words.every((w) => (t._s || '').includes(w))) continue;
      const s = findScore(words, norm(t.title), t._s);
      if (s) out.push([s * k + Math.min(0.1, (meta.plays[t.path] || 0) * 0.01), t]);
    }
  };
  let words = norm(q).split(/\s+/).filter(Boolean);
  pass(words, 1);
  // Забыл переключить раскладку: «yfcnhjqrb» — это «настройки».
  if (!out.some((x) => x[0] >= 0.7)) {
    const w2 = norm(swapLayout(q)).split(/\s+/).filter(Boolean);
    const n = out.length;
    if (w2.join() !== words.join()) pass(w2, 0.95);
    if (out.length > n) words = [...words, ...w2];
  }
  out.sort((a, b) => b[0] - a[0]);
  const seen = {}, res = [];
  for (const [s, x] of out) {
    const g = x.g || 't';
    seen[g] = (seen[g] || 0) + 1;
    if (seen[g] <= LIMIT[g]) res.push([s, x.g ? x : trackItem(x)]);
  }
  if (!res.length) return { words, items: [] };
  // Группы идут в порядке своей лучшей находки; самая лучшая — отдельно сверху.
  const best = res[0][1], order = [...new Set(res.slice(1).map((r) => r[1].g))];
  const items = [{ ...best, head: 'top' }];
  for (const g of order) res.slice(1).filter((r) => r[1].g === g).forEach((r, i) => items.push(i ? r[1] : { ...r[1], head: g }));
  return { words, items };
}

/** Пустая строка: что открывали недавно и частые действия. */
function start() {
  const rec = LS.get('palRecent', []).map((id) => (id.startsWith('t:') ? (S.byPath.get(id.slice(2)) ? trackItem(S.byPath.get(id.slice(2))) : null) : P.base.find((x) => x.id === id))).filter(Boolean).slice(0, 5);
  const ids = new Set(rec.map((x) => x.id));
  const acts = P.base.filter((x) => ['a:play', 'a:all', 'a:kar', 'a:kino', 'a:eq', 'a:queue', 'a:s30', 'a:mini'].includes(x.id) && !ids.has(x.id));
  const mark = (list, head) => list.map((x, i) => (i ? x : { ...x, head }));
  return { words: [], items: [...mark(rec, 'recent'), ...mark(acts, 'a')] };
}

// ================= Окно =================

function marked(title, words) {
  const n = norm(title);
  if (n.length !== title.length) return esc(title);
  let h = '', at = 0;
  for (const [a, b] of findMarks(words, n)) { h += `${esc(title.slice(at, a))}<b>${esc(title.slice(a, b))}</b>`; at = b; }
  return h + esc(title.slice(at));
}

function itemHtml(x, i, words) {
  const end = x.key ? `<span class="toggle${settings[x.key] ? ' on' : ''}"></span>` : x.time ? `<span class="time">${fmt(x.time)}</span>` : '';
  return `${x.head ? `<div class="pal-h overline">${tl(GROUPS[x.head])}</div>` : ''}<div class="pal-it" role="option" id="pal-${i}" data-pi="${i}">
      <span class="pal-ico">${x.cover ? `<img src="${esc(P.src(x.cover))}" alt="" loading="lazy" decoding="async">` : I[x.icon] || I.music}</span>
      <span class="pal-t"><span class="body-strong">${marked(x.title, words)}</span>${x.sub ? `<span class="caption">${esc(x.sub)}</span>` : ''}</span>${end}</div>`;
}

function hint(x) {
  if (!x) return '';
  const k = (key, text) => `<span><span class="kbd">${key}</span>${tl(text)}</span>`;
  if (x.key) return k('Enter', settings[x.key] ? 'выключить' : 'включить') + k('Ctrl+Enter', 'открыть в настройках');
  if (x.g === 't') return k('Enter', 'играть') + k('Ctrl+Enter', 'в очередь');
  if (x.alt) return k('Enter', 'открыть') + k('Ctrl+Enter', 'играть');
  return k('Enter', x.g === 'a' ? 'выполнить' : x.g === 'st' ? 'применить' : 'открыть');
}

function select(i, scroll = true) {
  const n = P.items.length;
  if (!n) { $('.pal-foot', P.el).innerHTML = ''; return; }
  P.i = (i + n) % n;
  $('.pal-it.on', P.list)?.classList.remove('on');
  const el = $(`[data-pi="${P.i}"]`, P.list);
  el.classList.add('on');
  $('input', P.el).setAttribute('aria-activedescendant', el.id);
  if (scroll) { if (P.i === 0) glideTo(P.list, 0); else glideInto(P.list, el); }
  $('.pal-foot', P.el).innerHTML = hint(P.items[P.i]);
}

function draw(q, keep = false) {
  const top = P.list.scrollTop, i = P.i;
  const r = q ? search(q) : start();
  P.items = r.items;
  P.list.innerHTML = r.items.length ? r.items.map((x, n) => itemHtml(x, n, r.words)).join('') : `<div class="pal-none muted">${tl('Ничего не нашлось')}</div>`;
  if (keep) { P.list.scrollTop = top; select(Math.min(i, r.items.length - 1), false); } else { P.list.scrollTop = 0; select(0); }
}

function run(x, alt) {
  if (!x) return;
  if (!x.id.startsWith('a:play')) LS.set('palRecent', [x.id, ...LS.get('palRecent', []).filter((id) => id !== x.id)].slice(0, 12));
  // Переключатель щёлкает на месте: видно, что он сработал, и можно менять дальше.
  if (x.stay && !alt) {
    x.stay();
    const el = $(`[data-pi="${P.i}"] .toggle`, P.list);
    if (el) el.classList.toggle('on', !!settings[x.key]);
    $('.pal-foot', P.el).innerHTML = hint(x);
    return;
  }
  P.m.close();
  (alt && x.alt ? x.alt : x.run)();
}

export const paletteOpen = () => !!P;

export function togglePalette() {
  if (P) { P.m.close(); return; }
  if (topModal() || S.mini) return;
  const m = openModal(`<div class="pal-top">${I.search}<input id="pal-in" placeholder="Трек, настройка или действие" spellcheck="false" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-label="Быстрый поиск"><span class="kbd" data-noi18n>Esc</span></div>
    <div class="pal-list" id="pal-list" role="listbox" data-noi18n></div><div class="pal-foot caption" data-noi18n></div>`, { onClose: () => { P = null; } });
  m.el.classList.add('pal');
  m.el.parentElement.classList.add('pal-back');
  P = { m, el: m.el, list: $('.pal-list', m.el), items: [], i: 0, src: (p) => picSrc(p, 128) };
  P.base = base();
  const inp = $('#pal-in', m.el);
  draw('');
  inp.focus();
  inp.addEventListener('input', () => draw(inp.value.trim()));
  inp.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); select(Math.abs(step) > 1 ? Math.max(0, Math.min(P.items.length - 1, P.i + step)) : P.i + step); } else if (e.key === 'Enter') { e.preventDefault(); run(P.items[P.i], e.ctrlKey); }
  });
  // Выделение идёт за мышью, только когда мышь движется: прокрутка под стоящим курсором его не сбивает.
  P.list.addEventListener('pointermove', (e) => { const it = e.target.closest('.pal-it'); if (it && +it.dataset.pi !== P.i) select(+it.dataset.pi, false); });
  P.list.addEventListener('pointerdown', (e) => e.preventDefault());
  P.list.addEventListener('click', (e) => { const it = e.target.closest('.pal-it'); if (it) { P.i = +it.dataset.pi; run(P.items[P.i], e.ctrlKey); } });
}
