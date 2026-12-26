// Glow для ПК — cols.js (2.1): столбцы в списке треков. Какие показывать, выбирают правым щелчком по шапке списка
// или в настройках. Что не помещается в окно, прячется само, начиная с последнего.

import { BK } from './bpmkey.js';
import { camelot } from './pure.js';
import { meta, settings } from './state.js';
import { esc, fmt } from './util.js';

const kb = (n) => (n > 0 ? `${(n / 1048576).toFixed(n < 1e7 ? 1 : 0)} МБ` : '');
const day = (s) => (s > 0 ? new Date(s < 1e11 ? s * 1000 : s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
const bk = (t) => BK.get(t.path) || {};
/** [id, название, подпись в шапке, ширина, наименьшая ширина в точках, текст ячейки]. Порядок — слева направо. */
export const COLS = [
  ['artist', 'Исполнитель', 'Исполнитель', 'minmax(0, 1fr)', 120, (t) => t.artist],
  ['album', 'Альбом', 'Альбом', 'minmax(0, 1.2fr)', 130, (t) => t.album],
  ['genre', 'Жанр', 'Жанр', 'minmax(0, .7fr)', 90, (t) => t.genre],
  ['year', 'Год', 'Год', '44px', 44, (t) => (String(t.year || '').match(/\d{4}/) || [''])[0]],
  ['added', 'Дата добавления', 'Добавлен', '68px', 68, (t) => day(t.added)],
  ['plays', 'Прослушивания', 'Играл', '52px', 52, (t) => meta.plays[t.path] || ''],
  ['last', 'Когда слушали', 'Слушали', '68px', 68, (t) => day((meta.last || {})[t.path])],
  ['bpm', 'Темп', 'BPM', '44px', 44, (t) => (bk(t).b ? Math.round(bk(t).b) : '')],
  ['key', 'Тональность', 'Ключ', '44px', 44, (t) => camelot(bk(t).k) || bk(t).k || ''],
  ['format', 'Формат и качество', 'Формат', '176px', 176, null],
  ['bitrate', 'Битрейт', 'кбит/с', '56px', 56, (t) => t.bitrate || ''],
  ['size', 'Размер файла', 'Размер', '64px', 64, (t) => kb(t.size)],
  ['rating', 'Оценка', 'Оценка', '96px', 96, null],
  ['fav', 'Избранное', '', '36px', 36, null],
  ['time', 'Время', 'Время', '56px', 56, null],
];
const BY = Object.fromEntries(COLS.map((c) => [c[0], c]));
export const colName = (id) => BY[id][1];

/** Включённые столбцы. Пока человек ничего не менял — как было всегда: у Studio вместо оценки формат. */
export function colsOn(saved = settings.trackCols, studio = settings.style === 'studio') {
  if (!Array.isArray(saved)) return ['album', studio ? 'format' : 'rating', 'fav', 'time'];
  return COLS.map((c) => c[0]).filter((id) => saved.includes(id));
}
export function flipCol(id) {
  const now = colsOn();
  settings.trackCols = now.includes(id) ? now.filter((x) => x !== id) : colsOn([...now, id]);
}

/**
 * Что поместится: w — ширина списка, own — у списка свой третий столбец («Когда», «Почему»), он встаёт на место альбома.
 * Возвращает { ids, tpl } — столбцы и сетку CSS.
 */
export function fitCols(w, ids, own = false) {
  const list = own ? ['own', ...ids.filter((x) => x !== 'album')] : ids.slice();
  const min = (x) => (x === 'own' ? 110 : BY[x][4]) + 12;
  let left = w - 24 - 44 - 12 - 190 - list.reduce((s, x) => s + min(x), 0);
  // Прячем самые широкие из второстепенных; время, избранное и свой столбец — в последнюю очередь.
  const weak = ['size', 'bitrate', 'last', 'added', 'genre', 'format', 'key', 'bpm', 'year', 'plays', 'artist', 'rating', 'album'];
  for (const x of weak) { if (left >= 0) break; const i = list.indexOf(x); if (i >= 0) { list.splice(i, 1); left += min(x); } }
  return { ids: list, tpl: `44px minmax(0, 2fr) ${list.map((x) => (x === 'own' ? 'minmax(0, 1.2fr)' : BY[x][3])).join(' ')}` };
}

/** Обычная ячейка с текстом. */
export const colText = (id, t) => { const v = String(BY[id][5](t) ?? ''); return `<div class="r-album r-c-${id}"${v.length > 12 ? ` title="${esc(v)}"` : ''}>${esc(v)}</div>`; };
export const colHead = (id) => BY[id][2];
export const colTime = (t) => (t.missing ? '' : fmt(t.duration));
