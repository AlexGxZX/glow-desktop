// Glow для ПК — objects.js: свои слои стиля. Свет, фигуры, узоры, картинки и надписи, которые человек сам кладёт на окно.
// Слой лежит под интерфейсом или поверх него, в списках, в плеере или везде, и может отвечать на музыку.
// Здесь описание слоёв и их файлы, рисует их objview.js.

import { FONT_STACKS } from './fonts.js';

// ================= Картинки и шрифты стиля =================
// Лежат отдельно от стиля: иначе каждая прежняя версия стиля хранила бы свою копию картинки.

const AKEY = 'glow.styleAssets';
let assets = null;
const all = () => { if (!assets) { try { assets = JSON.parse(localStorage.getItem(AKEY)) || {}; } catch { assets = {}; } } return assets; };
const SAFE = /^data:(image\/(webp|png|jpeg)|font\/(woff2?|ttf|otf));base64,[A-Za-z0-9+/=]+$/;
export const assetOk = (d) => typeof d === 'string' && d.length < 3e6 && SAFE.test(d);
export const asset = (id) => (id && all()[id]) || '';
/** Сохранить файл стиля. Возвращает его имя; если места нет — пустую строку. */
export function addAsset(data) {
  if (!assetOk(data)) return '';
  let h = 5381;
  for (let i = 0; i < data.length; i++) h = ((h * 33) ^ data.charCodeAt(i)) >>> 0;
  const id = `a${h.toString(36)}${data.length.toString(36)}`;
  if (all()[id]) return id;
  all()[id] = data;
  try { localStorage.setItem(AKEY, JSON.stringify(assets)); return id; } catch (e) { console.warn(e); delete assets[id]; return ''; }
}
export const assetsOf = (layers) => [layers.text && layers.text.own, ...((layers.objs && layers.objs.list) || []).map((o) => o.img)].filter((x) => x && asset(x));
/** Убрать файлы, на которые больше не ссылается ни один стиль. */
export function sweepAssets(used) {
  const keep = new Set(used); let n = 0;
  for (const k of Object.keys(all())) if (!keep.has(k)) { delete assets[k]; n++; }
  if (n) try { localStorage.setItem(AKEY, JSON.stringify(assets)); } catch (e) { console.warn(e); }
}

// ================= Виды слоёв =================

const COL = { accent: 'Главный', second: 'Второй', text: 'Цвет текста', own: 'Свой' };
const P = {
  p: (n, a = 0, b = 1, s = 0.01, u = '') => ['p', 'range', n, a, b, s, u],
  q: (n, a = 0, b = 1, s = 0.01, u = '') => ['q', 'range', n, a, b, s, u],
  v: (n, o) => ['v', 'select', n, o],
};
/** Виды: имя, начальные значения, свои настройки. full — слой на всё окно, x, y и s показывают, где он виден. */
export const TYPES = {
  glow: { name: 'Пятно света', def: { s: 60, o: 0.5, mix: 'screen' }, own: [P.p('Мягкость края')] },
  beam: { name: 'Луч', def: { s: 46, r: 1.6, y: 40, o: 0.4, mix: 'screen', p: 0.12, q: 0.5 }, own: [P.p('Ширина у лампы'), P.q('Мягкость')] },
  tube: { name: 'Неоновая трубка', def: { s: 30, r: 0.02, o: 1, p: 0.6 }, own: [P.p('Свечение')] },
  ring: { name: 'Кольцо', def: { s: 30, o: 0.9, p: 3, q: 0.5 }, own: [P.p('Толщина', 1, 40, 1, 'px'), P.q('Свечение')] },
  box: { name: 'Плашка', def: { s: 30, r: 0.6, o: 0.25, p: 12, q: 0, v: 'fill' }, own: [P.p('Скругление', 0, 200, 1, 'px'), P.q('Свечение'), P.v('Вид', { fill: 'Заливка', line: 'Контур', glass: 'Стекло' })] },
  grad: { name: 'Градиент', full: true, def: { s: 200, o: 0.6, rot: 160, p: 0, q: 1 }, own: [P.p('Где начинается'), P.q('Где заканчивается')] },
  pat: { name: 'Узор', full: true, def: { s: 90, o: 0.2, p: 28, q: 1, v: 'grid' }, own: [P.v('Рисунок', { grid: 'Сетка', dots: 'Точки', lines: 'Линии', cross: 'Клетка наискосок', rings: 'Круги', weave: 'Чешуя' }), P.p('Шаг', 4, 160, 1, 'px'), P.q('Толщина', 0.5, 12, 0.5, 'px')] },
  img: { name: 'Картинка', def: { s: 60, r: 1, o: 0.35, p: 0, q: 0, v: 'win' }, own: [P.v('Как лежит', { win: 'На всё окно', cover: 'Куском', contain: 'Куском целиком' }), ['zm', 'range', 'Приблизить', 1, 4, 0.01, '×'], ['dk', 'range', 'Затемнить', 0, 1, 0.01, ''], ['st', 'range', 'Насыщенность', 0, 2, 0.01, ''], P.p('Скругление', 0, 400, 1, 'px'), P.q('Растворить края')] },
  cover: { name: 'Обложка трека', def: { s: 50, r: 1, o: 0.35, b: 40, p: 12, q: 0, v: 'win' }, own: [P.v('Как лежит', { win: 'На всё окно', cover: 'Куском' }), P.p('Скругление', 0, 400, 1, 'px'), P.q('Растворить края')] },
  text: { name: 'Надпись', def: { s: 14, r: 1, o: 1, txt: 'NOIR', font: 'bebas', p: 0, q: 0, v: 'fill' }, own: [['txt', 'text', 'Текст'], ['font', 'select', 'Шрифт', {}], P.v('Вид', { fill: 'Заливка', line: 'Контур' }), P.p('Свечение'), P.q('Между буквами', -0.1, 1, 0.01, 'em')] },
  spec: { name: 'Спектр музыки', def: { s: 60, r: 0.3, y: 80, o: 0.8, p: 48, q: 0.6, v: 'bars' }, own: [P.v('Вид', { bars: 'Столбики', wave: 'Волна', ring: 'Кольцо' }), P.p('Сколько полос', 8, 128, 1, ''), P.q('Толщина')] },
};
const OBJ0 = { t: 'glow', on: true, w: 'both', z: 'under', x: 50, y: 50, s: 40, r: 1, rot: 0, o: 0.6, b: 0, mix: 'normal', c: 'accent', k: '#ff4f7a', c2: 'second', k2: '#4aa3ff', p: 0.5, q: 0.5, v: '', txt: '', font: 'inter', img: '', zm: 1, dk: 0, st: 1, re: 'none', rt: 'o', ra: 0.5, mv: 'none', ms: 1 };

const PLACE = [['x', 'range', 'По ширине', -30, 130, 0.5, '%'], ['y', 'range', 'По высоте', -30, 130, 0.5, '%'], ['s', 'range', 'Размер', 1, 200, 0.5, ''], ['r', 'range', 'Высота к ширине', 0.005, 4, 0.005, '×'], ['rot', 'range', 'Поворот', -180, 180, 1, '°']];
const LOOK = [['o', 'range', 'Плотность', 0, 1, 0.01, ''], ['b', 'range', 'Размытие', 0, 120, 1, 'px'],
  ['mix', 'select', 'Наложение', { normal: 'Обычное', screen: 'Свет', overlay: 'Контраст', multiply: 'Тень', 'color-dodge': 'Яркий свет', difference: 'Разница' }]];
const PAINT = [['c', 'select', 'Цвет', COL], ['k', 'color', 'Свой цвет']], PAINT2 = [['c2', 'select', 'Второй цвет', { ...COL, none: 'Прозрачный' }], ['k2', 'color', 'Свой второй цвет']];
const WHERE = [['w', 'select', 'Где виден', { both: 'Везде', app: 'В списках', now: 'В плеере' }], ['z', 'select', 'Глубина', { under: 'Под интерфейсом', over: 'Поверх' }]];
export const REACT = { none: 'Ничего', bass: 'Бас', mid: 'Голос', high: 'Тарелки', level: 'Громкость', beat: 'Удар', track: 'Ход песни', mouse: 'Мышь' };
const LIVEF = [['re', 'select', 'Отвечает на', REACT], ['rt', 'select', 'Что меняется', { o: 'Яркость', s: 'Размер', y: 'Высота', rot: 'Поворот' }], ['ra', 'range', 'Сила', -1, 1, 0.01, ''],
  ['mv', 'select', 'Само движется', { none: 'Нет', drift: 'Плывёт', breathe: 'Дышит', spin: 'Вращается', sway: 'Качается', flicker: 'Мерцает' }], ['ms', 'range', 'Скорость', 0.1, 4, 0.1, '×']];
const PAINTED = (t) => !['img', 'cover'].includes(t), TWO = ['grad', 'tube', 'spec', 'box', 'text'];
/** Слой на всё окно: рамки с размером у него нет. */
export const isFull = (o) => !!TYPES[o.t].full || o.v === 'win';
/** Поля слоя, сгруппированные для панели. */
export const groupsOf = (t) => ({
  own: TYPES[t].own, paint: PAINTED(t) ? [...PAINT, ...(TWO.includes(t) ? PAINT2 : [])] : [], look: LOOK, where: WHERE, place: TYPES[t].full ? PLACE.filter(([k]) => (t === 'grad' ? k !== 'r' : !['r'].includes(k))) : t === 'text' ? PLACE.filter(([k]) => k !== 'r') : PLACE, live: LIVEF,
});
export const objField = (t, k) => Object.values(groupsOf(t)).flat().find((f) => f[0] === k);
export const newObj = (t, id) => ({ ...OBJ0, ...TYPES[t].def, t, id });
export const MAX_OBJS = 24;

/** Слои из чужого файла: оставляем только известные поля с допустимыми значениями. */
export function cleanObjs(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_OBJS).filter((o) => o && Object.prototype.hasOwnProperty.call(TYPES, o.t)).map((o, i) => {
    const out = newObj(o.t, `o${i}${Math.random().toString(36).slice(2, 6)}`);
    for (const [k, type, , a, b] of Object.values(groupsOf(o.t)).flat()) {
      const v = o[k];
      if (type === 'range' ? Number.isFinite(v) && v >= a && v <= b : type === 'color' ? /^#[0-9a-f]{6}$/i.test(v) : type === 'text' ? typeof v === 'string' : k === 'font' ? Object.prototype.hasOwnProperty.call(FONT_STACKS, v) : typeof v === 'string' && Object.prototype.hasOwnProperty.call(a, v)) out[k] = type === 'text' ? v.slice(0, 80) : v;
    }
    out.on = o.on !== false;
    if (/^a[0-9a-z]+$/.test(o.img || '')) out.img = o.img;
    return out;
  });
}

