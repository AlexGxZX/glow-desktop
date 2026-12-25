// Glow для ПК — mags.js (2.2): страница альбома и исполнителя как разворот журнала. Крупная обложка и заголовок,
// цифры, строка из припева, как это звучит, и список песен. Включается кнопкой «Журнал», выбор запоминается.

import { EAR_AXES, earMap } from './ear.js';
import { I } from './icons.js';
import { milkPalette } from './milk.js';
import { bkOf } from './bpmkey.js';
import { quoteOf } from './pure.js';
import { similarTo } from './similar.js';
import { S, meta, settings } from './state.js';
import { albumCard, coverHtml, mountList } from './ui.js';
import { $, LOCALE, UNKNOWN_ARTIST, esc, fmtLong, invoke, loadCover, picSrc, plural, pluralWord } from './util.js';

export const magOn = () => settings.magView === true;
export const magBtn = () => `<button class="btn${magOn() ? ' on' : ''}" data-cmd="mag" aria-pressed="${magOn()}" title="Страница как разворот журнала">${I.mag}Журнал</button>`;

const cols = new Map();
async function colors(cover) {
  if (!cover) return [[124, 92, 255], [60, 40, 140]];
  if (cols.has(cover)) return cols.get(cover);
  const im = await loadCover(picSrc(cover, 128));
  let px = null;
  if (im) try { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 32, 32); px = g.getImageData(0, 0, 32, 32).data; } catch { /* чужая картинка */ }
  const v = milkPalette(px).slice(0, 3);
  cols.set(cover, v);
  return v;
}
async function paint(el, cover) {
  const c = await colors(cover);
  if (!el.isConnected) return;
  c.forEach((x, i) => el.style.setProperty(`--m${i + 1}`, x.join(' ')));
  el.classList.add('ready');
}

/** Припев одной из песен. Читаем не больше шести файлов: страница открывается сразу, цитата догоняет. */
async function quote(el, list) {
  const own = (t) => meta.plays[t.path] || 0, L = [...list].filter((t) => !t.missing && !t.ym).sort((a, b) => own(b) - own(a)).slice(0, 6);
  for (const t of L) {
    const s = quoteOf(meta.lyrics[t.path] || await invoke('read_lyrics', { path: t.path }).catch(() => ''));
    if (!el.isConnected) return;
    if (!s) continue;
    const q = $('.mag-quote', el);
    q.innerHTML = `<blockquote data-noi18n>${esc(s)}</blockquote><button class="mag-src" data-magplay="${esc(t.path)}" data-noi18n>${I.play}${esc(t.title)}</button>`;
    q.classList.add('on');
    return;
  }
}

const SAY = [['energy', 'Энергия'], ['angry', 'Злость'], ['joy', 'Радость'], ['sad', 'Грусть'], ['tender', 'Нежность'], ['dark', 'Мрак'], ['calm', 'Покой']];
const PLAY = { guitar: 'гитары', piano: 'фортепиано', orchestra: 'оркестр', electronic: 'электроника', acoustic: 'акустика', voice: 'голос', rap: 'рэп', metal: 'метал', dance: 'танцевальный ритм', epic: 'размах', dreamy: 'мечтательность' };
/** Как это звучит: шкалы настроения и что слышно, среднее по песням. */
function sound(list) {
  const m = earMap(), v = list.map((t) => m.get(t.path)).filter(Boolean);
  const bpm = list.map((t) => (bkOf(t) || {}).b).filter((x) => x > 0);
  const tempo = bpm.length ? `<p>${esc(`Темп: ${Math.round(Math.min(...bpm))}–${Math.round(Math.max(...bpm))} ударов в минуту`)}</p>` : '';
  if (v.length < Math.min(3, list.length)) return tempo ? `<div class="mag-sound"><h3>Как звучит</h3>${tempo}</div>` : '';
  const avg = Object.fromEntries(EAR_AXES.map((k, i) => [k, v.reduce((s, x) => s + x[i], 0) / v.length / 255]));
  const heard = Object.keys(PLAY).filter((k) => avg[k] > 0.6).sort((a, b) => avg[b] - avg[a]).slice(0, 3).map((k) => `<span>${PLAY[k]}</span>`);
  return `<div class="mag-sound"><h3>Как звучит</h3>${SAY.map(([k, n]) => `<div class="mag-bar"><span>${n}</span><i><b style="width:${Math.round(avg[k] * 100)}%"></b></i></div>`).join('')}${heard.length ? `<div class="mag-tags">${heard.join('')}</div>` : ''}${tempo}</div>`;
}

const mins = (l) => Math.max(1, Math.round(l.reduce((s, t) => s + (t.duration || 0), 0) / 60));
const cnt = (n, a, b, c) => num(n, pluralWord(n, a, b, c));
const num = (v, name) => `<div class="mag-num"><b>${v}</b><span>${name}</span></div>`;
const date = (ts) => new Date(ts * 1000).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/ г\.$/, '');
function story(list) {
  const paths = new Set(list.map((t) => t.path)), plays = list.reduce((s, t) => s + (meta.plays[t.path] || 0), 0);
  const fav = [...list].sort((a, b) => (meta.plays[b.path] || 0) - (meta.plays[a.path] || 0))[0], long = [...list].sort((a, b) => (b.duration || 0) - (a.duration || 0))[0];
  const first = meta.history.find((h) => paths.has(h.p)), out = [];
  if (plays) out.push(`Ты слушал это ${plural(plays, 'раз', 'раза', 'раз')}.`);
  else out.push('Ты ещё ни разу это не слушал. Самое время начать.');
  if (fav && (meta.plays[fav.path] || 0) > 1) out.push(`Чаще всего играет «${fav.title}».`);
  if (first) out.push(`Самая ранняя запись в истории: ${date(first.t)}.`);
  if (list.length > 2 && long && long.duration) out.push(`Самая длинная песня: «${long.title}», ${fmtLong(long.duration, true)}.`);
  return { plays, html: out.map((s) => `<p>${esc(s)}</p>`).join('') };
}
const actions = `<div class="mag-acts"><button class="btn primary" data-cmd="play-all">${I.play}Слушать</button><button class="btn" data-cmd="shuffle-all">${I.shuffle}Перемешать</button>{x}</div>`;
// Длинному названию — мельче, чтобы не ломалось посреди слова.
const big = (s) => { const w = Math.max(...String(s).split(/\s+/).map((x) => x.length)), n = String(s).length; return `--ts:${Math.min(1, 9.5 / Math.max(w, n / 2.6)).toFixed(3)}`; };

export function albumMag(c, a, extra) {
  const st = story(a.tracks), genre = (a.tracks.find((t) => t.genre) || {}).genre || '', i = S.albums.indexOf(a);
  c.innerHTML = `<article class="mag" data-kind="album">
    <header class="mag-hero"><div class="mag-strip"><span>Glow</span><span data-noi18n>${esc(genre)}</span><span>№ ${i + 1}</span></div>
      <div class="mag-cover">${coverHtml(a.cover, true, 1280)}</div>
      <div class="mag-title"><h1 class="display" style="${big(a.name)}" data-noi18n>${esc(a.name)}</h1><button class="mag-by" data-go="artist" data-key="${esc(a.artist)}" data-noi18n>${esc(a.artist)}</button>${actions.replace('{x}', extra)}</div></header>
    <section class="mag-row"><div class="mag-nums">${a.year ? num(esc(a.year), 'год') : ''}${cnt(a.tracks.length, 'песня', 'песни', 'песен')}${cnt(mins(a.tracks), 'минута', 'минуты', 'минут')}${st.plays ? cnt(st.plays, 'прослушивание', 'прослушивания', 'прослушиваний') : ''}</div><div class="mag-story">${st.html}</div>${sound(a.tracks)}</section>
    <section class="mag-quote"></section></article><div id="tl"></div>`;
  finish(c, a.cover, a.tracks);
  mountList($('#tl'), a.tracks, { numbers: 'track' });
}

export function artistMag(c, r, albums, list, extra) {
  const st = story(list), years = albums.map((a) => +a.year || 0).filter(Boolean), genre = (list.find((t) => t.genre) || {}).genre || '';
  const top = [...list].filter((t) => meta.plays[t.path]).sort((a, b) => meta.plays[b.path] - meta.plays[a.path]).slice(0, 5);
  c.innerHTML = `<article class="mag" data-kind="artist">
    <header class="mag-hero"><div class="mag-strip"><span>Glow</span><span data-noi18n>${esc(genre)}</span><span>${years.length ? (Math.min(...years) === Math.max(...years) ? years[0] : `${Math.min(...years)}–${Math.max(...years)}`) : ''}</span></div>
      <div class="mag-cover">${coverHtml(r.cover, true, 1280)}</div>
      <div class="mag-title"><h1 class="display" style="${big(r.name)}" data-noi18n>${esc(r.name)}</h1>${actions.replace('{x}', extra)}</div></header>
    <section class="mag-row"><div class="mag-nums">${albums.length ? cnt(albums.length, 'альбом', 'альбома', 'альбомов') : ''}${cnt(list.length, 'песня', 'песни', 'песен')}${cnt(mins(list), 'минута', 'минуты', 'минут')}${st.plays ? cnt(st.plays, 'прослушивание', 'прослушивания', 'прослушиваний') : ''}</div><div class="mag-story">${st.html}</div>${sound(list)}</section>
    ${top.length > 2 ? `<section class="mag-top"><h3>Главное для тебя</h3>${top.map((t, i) => `<button data-magplay="${esc(t.path)}" data-noi18n><b>${i + 1}</b><span class="r-cover">${coverHtml(t.cover, false, 128)}</span><span class="t">${esc(t.title)}</span><i>${meta.plays[t.path]}</i></button>`).join('')}</section>` : ''}
    <section class="mag-quote"></section>
    ${albums.length ? `<section class="mag-line"><h3>Альбомы по годам</h3><div class="mag-years">${[...albums].sort((x, y) => (x.year || '9999').localeCompare(y.year || '9999')).map((a) => `<div><time>${esc(a.year || '—')}</time>${albumCard(a)}</div>`).join('')}</div></section>` : ''}
    <section class="mag-near"></section></article><div class="section-title heading">Треки</div><div id="tl"></div>`;
  finish(c, r.cover, list);
  mountList($('#tl'), list);
  near($('.mag', c), r, list);
}

/** «Рядом по звучанию»: другие исполнители, чьи песни ближе всего. */
async function near(el, r, list) {
  const t = [...list].sort((a, b) => (meta.plays[b.path] || 0) - (meta.plays[a.path] || 0))[0];
  if (!t) return;
  const names = [];
  for (const x of await similarTo(t, 80)) { const a = x.t.artist; if (a && a !== r.name && !names.includes(a) && S.artistByName.has(a)) names.push(a); if (names.length >= 6) break; }
  if (!names.length || !el.isConnected) return;
  $('.mag-near', el).innerHTML = `<h3>Рядом по звучанию</h3><div>${names.map((n) => `<button data-go="artist" data-key="${esc(n)}" data-noi18n><span class="mag-face">${coverHtml(S.artistByName.get(n).cover, false, 256)}</span><span>${esc(n || UNKNOWN_ARTIST)}</span></button>`).join('')}</div>`;
}

function finish(c, cover, list) {
  const el = $('.mag', c);
  paint(el, cover);
  quote(el, list);
}
