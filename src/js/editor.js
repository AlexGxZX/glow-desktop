// Редактор своего стиля.
// Стиль состоит из слоёв: базовая тема, акцент, формы, типографика, эффекты, экран плеера и свой CSS.
// Любой слой и любой параметр можно сбросить к исходному стилю, на котором основан свой.
// Черновик сохраняется сам, у сохранённого стиля хранится история версий, есть отмена шагов.

import { LOCALE } from './util.js';
import { STYLES, lookOf, md3Scheme, contrast, mix, hexToRgb, rgbToHex, rgbToHsl, hslToHex } from './theme.js';
import { BACKDROPS, MOTIONS } from './visuals.js';
import { SCENES } from './scenes.js';
import { addAsset, asset, assetsOf, cleanObjs, sweepAssets } from './objects.js';
import { HIDE, KIT0, LIVE, ZONES, veilFor } from './stylekit.js';
import { FINE, knobsOf } from './fine.js';

// ---------- Цвета ----------

/** Любой цвет стиля → { hex: '#rrggbb', a: 0…1 }. */
export function parseColor(str) {
  const s = String(str || '').trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return { hex: '#' + m[1].split('').map((c) => c + c).join('').toLowerCase(), a: 1 };
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) return { hex: '#' + m[1].toLowerCase(), a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return { hex: rgbToHex([+m[1], +m[2], +m[3]]), a: m[4] !== undefined ? +m[4] : 1 };
  return { hex: '#808080', a: 1 };
}

export function toColor(hex, a = 1) {
  if (a >= 0.995) return hex;
  return hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');
}

const normColor = (c) => { const p = parseColor(c); return toColor(p.hex, p.a); };

// ---------- Схема слоёв ----------

export const FONTS = { system: 'Системный', helvetica: 'Helvetica / Arial', bahnschrift: 'Bahnschrift', georgia: 'Georgia (с засечками)', mono: 'Моноширинный', rounded: 'Округлый', pixel: 'Пиксельный (Press Start 2P)', unbounded: 'Unbounded', pacifico: 'Pacifico (рукописный)', cormorant: 'Cormorant', inter: 'Inter', orbitron: 'Orbitron', fraunces: 'Fraunces', bebas: 'Bebas Neue', spacemono: 'Space Mono', playfair: 'Playfair Display', bungee: 'Bungee', caveat: 'Caveat (рукописный)', jost: 'Jost', oswald: 'Oswald', forum: 'Forum', own: 'Свой файл' };
const PARTICLES = { dot: 'Светящиеся точки', square: 'Квадраты', bubble: 'Пузырьки', spark: 'Искры', streak: 'Неоновые штрихи', star: 'Звёздочки', prism: 'Перламутровые ромбики' };

// Варианты облика и сцены для редактора (значения — те же, что в LOOKS и SCENES).
const LAYOUT_OPTS = { split: 'Разделённый', center: 'По центру', stage: 'Сцена', magazine: 'Журнал', cinema: 'Кинотеатр', deck: 'Колода' };
const COVER_OPTS = { soft: 'Мягкая', circle: 'Круг', squircle: 'Суперэллипс', frame: 'Рамка', tilt: 'Наклон', reflect: 'Отражение', backing: 'Подложка', neon: 'Неон', stack: 'Стопка', polaroid: 'Полароид', leaf: 'Лист', gem: 'Огранка', flower: 'Цветок', cookie: 'Печенье', arch: 'Арка' };
const PLAY_OPTS = { circle: 'Круг', squircle: 'Суперэллипс', ring: 'Кольцо', square: 'Квадрат', fab: 'Плавающая кнопка', hex: 'Шестиугольник' };
const BAR_OPTS = { full: 'Полная', float: 'Плавающая', flat: 'Плоская' };
const ROWS_OPTS = { soft: 'Мягкие', lines: 'Линии', zebra: 'Таблица', pills: 'Пилюли' };
const LIB_OPTS = { grid: 'Сетка', cards: 'Карточки', poster: 'Постеры', list: 'Список', shelf: 'Полка' };
const LAMP = { accent: 'Главный', second: 'Второй', own: 'Свой' };
const SCENE_OPTS = { auto: 'Как в основе', ...SCENES };

export const LAYERS = {
  theme: {
    title: 'Базовая тема', hint: 'Фон, поверхности и текст',
    fields: [
      ['bg', 'color', 'Фон'],
      ['surface', 'color', 'Карточки и наведение'],
      ['strong', 'color', 'Панели: плеер, очередь, меню'],
      ['text', 'color', 'Текст'],
      ['muted', 'color', 'Второстепенный текст'],
      ['line', 'color', 'Линии и рамки'],
      ['light', 'toggle', 'Светлая тема'],
    ],
  },
  accent: {
    title: 'Акцент', hint: 'Цвет свечения, прогресса и активных элементов',
    fields: [
      ['source', 'select', 'Откуда цвет', { cover: 'Из обложки', fixed: 'Свой', mix: 'Смешать со своим', md3: 'Вся палитра из обложки (Material You)' }],
      ['color', 'color', 'Свой цвет'],
      ['second', 'color', 'Второй цвет'],
      ['btn', 'select', 'Главная кнопка', { text: 'Цвета текста', accent: 'Цвета акцента', outline: 'Контур', glass: 'Полупрозрачная' }],
    ],
  },
  shape: {
    title: 'Формы', hint: 'Скругления и набор элементов',
    fields: [
      ['radius', 'range', 'Скругление карточек', 0, 32, 1, 'px'],
      ['cover', 'range', 'Скругление обложек', 0, 48, 1, 'px'],
      ['kit', 'select', 'Элементы', { glow: 'Glow', md3: 'Material 3' }],
    ],
  },
  type: {
    title: 'Типографика', hint: 'Заголовки',
    fields: [
      ['font', 'select', 'Шрифт заголовков', FONTS],
      ['weight', 'range', 'Насыщенность', 300, 900, 100, ''],
      ['upper', 'toggle', 'Заголовки капсом'],
      ['size', 'range', 'Размер заголовков', 28, 88, 1, 'px'],
      ['track', 'range', 'Расстояние между буквами', -0.06, 0.24, 0.005, 'em'],
      ['body', 'select', 'Шрифт текста', FONTS],
    ],
  },
  effects: {
    title: 'Эффекты', hint: 'Свечение, живой фон, стекло',
    fields: [
      ['glow', 'range', 'Сила свечения', 0, 1.2, 0.05, ''],
      ['fx', 'select', 'Живой фон окна', { none: 'Нет', aurora: 'Северное сияние', space: 'Космос', ambient: 'Цветные пятна', liquid: 'Жидкие пятна под стеклом', holo: 'Перламутр' }],
      ['art', 'select', 'Обложка за окном', { none: 'Нет', glass: 'Яркая, как стекло', mica: 'Приглушённая, как Mica' }],
      ['blur', 'toggle', 'Размытие панелей'],
      ['neon', 'toggle', 'Неоновые контуры'],
      ['borders', 'toggle', 'Рамки вместо теней'],
      ['paper', 'toggle', 'Текстура бумаги'],
      ['holo', 'toggle', 'Голографические акценты'],
    ],
  },
  look: {
    title: 'Облик', hint: 'Расположение экрана и форма элементов',
    fields: [
      ['layout', 'select', 'Расположение', LAYOUT_OPTS],
      ['cover', 'select', 'Форма обложки', COVER_OPTS],
      ['play', 'select', 'Кнопка play', PLAY_OPTS],
      ['bar', 'select', 'Панель плеера', BAR_OPTS],
      ['rows', 'select', 'Строки треков', ROWS_OPTS],
      ['lib', 'select', 'Альбомы', LIB_OPTS],
    ],
  },
  player: {
    title: 'Экран плеера', hint: 'Фон, обложка и частицы',
    fields: [
      ['backdrop', 'select', 'Фон', BACKDROPS],
      ['motion', 'select', 'Движение обложки', MOTIONS],
      ['particle', 'select', 'Форма частиц', PARTICLES],
      ['particles', 'toggle', 'Частицы в бит'],
      ['scene', 'select', 'Сцена вместо обложки', SCENE_OPTS],
    ],
  },
  light: {
    title: 'Свет', hint: 'Лампы, жалюзи, контровой свет',
    fields: [
      ...[1, 2].flatMap((i) => [
        [`p${i}`, 'range', `Лампа ${i}: яркость`, 0, 1, 0.01, ''], [`x${i}`, 'range', `Лампа ${i}: место по ширине`, -10, 110, 1, '%'], [`y${i}`, 'range', `Лампа ${i}: место по высоте`, -10, 110, 1, '%'],
        [`s${i}`, 'range', `Лампа ${i}: размер пятна`, 10, 120, 1, ''], [`c${i}`, 'select', `Лампа ${i}: цвет`, LAMP], [`k${i}`, 'color', `Лампа ${i}: свой цвет`]]),
      ['bp', 'range', 'Полосы света', 0, 1, 0.01, ''], ['ba', 'range', 'Наклон полос', -90, 90, 1, '°'], ['bw', 'range', 'Шаг полос', 8, 120, 1, 'px'], ['bs', 'range', 'Мягкость полос', 0, 100, 1, '%'],
      ['rim', 'select', 'Контровой свет', { none: 'Нет', top: 'Сверху', bottom: 'Снизу', left: 'Слева', right: 'Справа', all: 'Вокруг' }],
      ['rw', 'range', 'Толщина кромки', 0.5, 4, 0.5, 'px'], ['rp', 'range', 'Яркость кромки', 0, 1, 0.01, ''],
      ['re', 'select', 'Лампы отвечают на', { none: 'Ничего', bass: 'Бас', mid: 'Голос', high: 'Тарелки', level: 'Громкость', beat: 'Удар' }], ['ra', 'range', 'Сила отклика ламп', -1, 1, 0.01, ''],
      ['edge', 'range', 'Свет от обложки на кнопках', 0, 1.5, 0.01, ''],
      ['txt', 'range', 'Свечение букв', 0, 1, 0.01, ''], ['line', 'range', 'Свечение полоски трека', 0, 1, 0.01, ''],
    ],
  },
  air: {
    title: 'Воздух', hint: 'Дымка, плёнка, мокрый асфальт',
    fields: [['haze', 'range', 'Дымка', 0, 1, 0.01, ''], ['wet', 'range', 'Мокрый асфальт', 0, 1, 0.01, ''], ['vig', 'range', 'Тёмные края', 0, 1, 0.01, ''], ['grain', 'range', 'Зерно плёнки', 0, 1, 0.01, ''], ['scan', 'range', 'Строки экрана', 0, 1, 0.01, '']],
  },
  mat: {
    title: 'Материал', hint: 'Из чего сделаны панели',
    fields: [['kind', 'select', 'Материал панелей', { none: 'Как в основе', matte: 'Матовый', glass: 'Стекло', metal: 'Сталь', lacquer: 'Лак', fabric: 'Ткань' }], ['p', 'range', 'Заметность материала', 0, 1, 0.01, ''], ['depth', 'range', 'Глубина теней', 0, 1, 0.01, '']],
  },
  live: {
    title: 'Фон', hint: 'Живая картина за окном',
    fields: [['id', 'select', 'Картина', LIVE], ['a', 'range', 'Ручка 1', 0, 1, 0.01, ''], ['b', 'range', 'Ручка 2', 0, 1, 0.01, ''], ['c', 'range', 'Ручка 3', 0, 1, 0.01, ''], ['veil', 'range', 'Приглушить в списках', 0, 1, 0.01, ''], ['veiln', 'range', 'Приглушить в плеере', 0, 1, 0.01, '']],
  },
  now: {
    title: 'Плеер', hint: 'Раньше это был Design Lab',
    fields: [
      ['size', 'range', 'Размер обложки', 20, 80, 1, '%'], ['frame', 'select', 'Рамка обложки', { '': 'Как в стиле', NONE: 'Без рамки', GLOW: 'Свечение', SHADOW: 'Тень', BORDER: 'Обводка', GLASS: 'Стекло', DOTS: 'Точки', DOUBLE: 'Картина' }],
      ['pr', 'select', 'Полоска трека', { '': 'Как в стиле', LINE: 'Линия', GLOW: 'Светящаяся', SEGMENTS: 'Сегменты', DOTS: 'Точки', BLOCKS: 'Дисплей' }], ['thick', 'range', 'Толщина полоски', 2, 14, 1, 'px'],
      ['knob', 'select', 'Бегунок', { '': 'Как в стиле', NONE: 'Без него', DOT: 'Точка', RING: 'Кольцо', BAR: 'Черта' }], ['psize', 'range', 'Размер кнопки «Играть»', 48, 110, 1, 'px'],
      ['side', 'select', 'Рядом с обложкой', { '': 'Как выбрано', LYRICS: 'Текст', QUEUE: 'Очередь', NONE: 'Ничего' }], ['card', 'select', 'Подложка под названием', { '': 'Нет', GLASS: 'Стекло', SOLID: 'Плотная', OUTLINE: 'Обводка' }], ['ts', 'range', 'Размер названия', 16, 40, 1, 'px'],
    ],
  },
  move: {
    title: 'Движение', hint: 'Отклик на курсор и мерцание',
    fields: [['hover', 'select', 'Под курсором', { lift: 'Подъём', glow: 'Свет', frame: 'Рамка', none: 'Ничего' }], ['flicker', 'toggle', 'Заголовок мерцает, как вывеска']],
  },
  size: {
    title: 'Размеры', hint: 'Панели, строки, карточки',
    fields: [
      ['side', 'range', 'Ширина меню', 0, 380, 4, 'px'], ['right', 'toggle', 'Меню справа'], ['bar', 'range', 'Высота панели плеера', 0, 150, 2, 'px'], ['up', 'toggle', 'Панель плеера сверху'],
      ['gap', 'range', 'Отступ панелей от краёв', 0, 32, 1, 'px'], ['gr', 'range', 'Скругление панелей', 0, 48, 1, 'px'],
      ['row', 'range', 'Высота строки', 0, 96, 2, 'px'], ['rc', 'range', 'Обложка в строке', 0, 84, 2, 'px'], ['card', 'range', 'Ширина карточки', 0, 340, 5, 'px'], ['cg', 'range', 'Расстояние между карточками', 0, 60, 1, 'px'],
      ['pad', 'range', 'Поля страницы', 0, 160, 4, 'px'], ['max', 'range', 'Предел ширины страницы', 0, 1800, 20, 'px'],
    ],
  },
  hide: { title: 'Скрыть', hint: 'Чего не показывать', fields: Object.entries(HIDE).map(([k, [n]]) => [k, 'toggle', n]) },
  text: {
    title: 'Шрифты по ролям', hint: '',
    fields: [['title', 'select', 'Названия треков', { '': 'Как текст', ...FONTS }], ['tw', 'range', 'Жирность названий', 0, 900, 100, ''], ['num', 'select', 'Цифры и время', { '': 'Как в основе', ...FONTS }], ['lyr', 'select', 'Текст песни', { '': 'Как заголовки', ...FONTS }], ['ls', 'range', 'Размер текста песни', 0, 72, 1, 'px'], ['own', 'asset', 'Свой файл шрифта']],
  },
  objs: { title: 'Слои', hint: '', fields: [['list', 'objs', 'Слой']] },
  ...Object.fromEntries(Object.entries(ZONES).map(([id, z]) => [`z_${id}`, {
    title: z.name, hint: '',
    fields: [['own', 'toggle', 'Свой вид'], ['fill', 'color', id === 'line' ? 'Заполненная часть' : 'Заливка'], ['gr', 'toggle', 'Градиент'], ['fill2', 'color', 'Второй цвет заливки'], ['ga', 'range', 'Направление', 0, 360, 5, '°'],
      ['mt', 'select', 'Материал', { none: 'Нет', matte: 'Матовый', glass: 'Стекло', metal: 'Сталь', lacquer: 'Лак', fabric: 'Ткань' }], ['blur', 'range', 'Размытие за ним', 0, 60, 1, 'px'],
      ['text', 'color', 'Текст'], ['line', 'color', id === 'line' ? 'Дорожка' : 'Цвет рамки'], ['lw', 'range', id === 'line' ? 'Толщина' : 'Толщина рамки', 0, 10, 0.5, 'px'], ['ls', 'select', 'Где рамка', { all: 'Вокруг', top: 'Сверху', bottom: 'Снизу', left: 'Слева', right: 'Справа' }],
      ['radius', 'range', 'Скругление', 0, 60, 1, 'px'], ['glow', 'range', 'Свечение', 0, 1, 0.01, ''],
      ['font', 'select', 'Шрифт', { '': 'Как в стиле', ...FONTS }], ['fs', 'range', 'Размер букв', 0, 96, 1, 'px'], ['fw', 'range', 'Жирность', 0, 900, 100, ''], ['up', 'select', 'Буквы', { '': 'Как есть', uppercase: 'ВСЕ БОЛЬШИЕ', lowercase: 'все маленькие', none: 'Обычные' }], ['tr', 'range', 'Между буквами', -0.1, 0.5, 0.01, 'em'],
      ['op', 'range', 'Плотность', 0, 1, 0.01, ''], ['px', 'range', 'Внутренний отступ', 0, 48, 1, 'px'],
      ['ho', 'toggle', 'Свой вид под курсором'], ['hf', 'color', 'Заливка под курсором'], ['ht', 'color', 'Текст под курсором'], ['hs', 'range', 'Рост под курсором', 0.8, 1.4, 0.01, '×']],
  }])),
};

// ---------- Пресеты слоёв ----------

export const P_SHAPE = {
  swiss: ['Swiss — квадратные', { radius: 0, cover: 0, kit: 'glow' }],
  noir: ['Neo-Noir — почти без скруглений', { radius: 4, cover: 4, kit: 'glow' }],
  paper: ['Paper — карточки каталога', { radius: 6, cover: 3, kit: 'glow' }],
  nordic: ['Nordic — аккуратные', { radius: 10, cover: 10, kit: 'glow' }],
  md3: ['Material 3', { radius: 16, cover: 24, kit: 'md3' }],
  aura: ['Aura — мягкие', { radius: 20, cover: 28, kit: 'glow' }],
  glass: ['Liquid Glass — крупные', { radius: 28, cover: 30, kit: 'glow' }],
  pill: ['Пилюли', { radius: 32, cover: 48, kit: 'glow' }],
};
export const P_TYPE = {
  glow: ['Glow — системный жирный', { font: 'system', weight: 700, upper: false }],
  swiss: ['Swiss — плотный капс', { font: 'helvetica', weight: 800, upper: true }],
  paper: ['Paper — с засечками', { font: 'georgia', weight: 400, upper: false }],
  noir: ['Neo-Noir — Bahnschrift капсом', { font: 'bahnschrift', weight: 700, upper: true }],
  md3: ['Material 3 — тонкий', { font: 'system', weight: 400, upper: false }],
  soft: ['Soft — спокойный', { font: 'system', weight: 600, upper: false }],
  studio: ['Studio — моноширинный', { font: 'mono', weight: 600, upper: false }],
  rounded: ['Округлый', { font: 'rounded', weight: 700, upper: false }],
};
const FX0 = { glow: 0.75, fx: 'none', art: 'none', blur: false, neon: false, borders: false, paper: false, holo: false };
const P_EFFECTS = {
  none: ['Без эффектов', { ...FX0, glow: 0 }],
  aura: ['Aura — свечение', { ...FX0, glow: 1 }],
  aurora: ['Aurora — сияние', { ...FX0, glow: 1.1, fx: 'aurora', blur: true }],
  space: ['Deep Space — космос', { ...FX0, glow: 0.95, fx: 'space', blur: true }],
  ambient: ['Ambient — пятна', { ...FX0, glow: 0.7, fx: 'ambient', blur: true }],
  glass: ['Liquid Glass — стекло', { ...FX0, glow: 0, art: 'glass', blur: true }],
  mica: ['Fluent — Mica', { ...FX0, glow: 0.2, art: 'mica', blur: true }],
  noir: ['Neo-Noir — неон', { ...FX0, glow: 0.6, neon: true }],
  holo: ['Holographic — переливы', { ...FX0, glow: 0.6, holo: true }],
  paper: ['Paper — бумага', { ...FX0, glow: 0.1, paper: true, borders: true }],
  soft: ['Soft Dark — рамки', { ...FX0, glow: 0.12, borders: true }],
};
const P_PLAYER = {
  aura: ['Свечение и бит', { backdrop: 'glow', motion: 'beat', particle: 'dot', particles: true }],
  blur: ['Размытая обложка, дыхание', { backdrop: 'blur', motion: 'breathe', particle: 'bubble', particles: true }],
  lights: ['Световые пятна, параллакс', { backdrop: 'lights', motion: 'parallax', particle: 'dot', particles: true }],
  waves: ['Жидкие волны, Ken Burns', { backdrop: 'waves', motion: 'kenburns', particle: 'dot', particles: false }],
  space: ['Частицы и звёзды', { backdrop: 'particles', motion: 'beat', particle: 'star', particles: true }],
  neon: ['Неон', { backdrop: 'glow', motion: 'beat', particle: 'streak', particles: true }],
  calm: ['Спокойный минимум', { backdrop: 'glow', motion: 'none', particle: 'dot', particles: false }],
};
const P_ACCENT = {
  cover: ['Из обложки, кнопка цвета текста', { source: 'cover', btn: 'text' }],
  coverBtn: ['Из обложки, кнопка цвета акцента', { source: 'cover', btn: 'accent' }],
  fixed: ['Свой цвет', { source: 'fixed', btn: 'accent' }],
  neon: ['Неоновый контур', { source: 'fixed', color: '#ff2e63', btn: 'outline' }],
  md3: ['Material You из обложки', { source: 'md3', btn: 'accent' }],
  glass: ['Стеклянная кнопка', { source: 'cover', btn: 'glass' }],
};

// ---------- Преобразования ----------

export const clone = (o) => JSON.parse(JSON.stringify(o));
const FONT_OF = { swiss: 'helvetica', noir: 'bahnschrift', paper: 'georgia' };

/** Старые свои стили не знают новых слоёв и полей: добираем их из основы. */
export function fillMissing(layers, baseId) {
  const base = styleToLayers(baseId, {});
  for (const ln of Object.keys(base)) {
    layers[ln] = layers[ln] || {};
    for (const k of Object.keys(base[ln])) if (layers[ln][k] === undefined) layers[ln][k] = base[ln][k];
  }
  return layers;
}

/** Слои любого стиля — встроенного или своего. */
export function styleToLayers(id, settings) {
  const st = STYLES[id] || STYLES.aura;
  if (st.user && st.layers) return clone(st.layers);
  return {
    theme: {
      bg: normColor(st.bg), surface: normColor(st.surface), strong: normColor(st.strong),
      text: normColor(st.text), muted: normColor(st.muted), line: normColor(st.line), light: !!st.light,
    },
    accent: {
      source: st.mono || st.md3 ? 'fixed' : 'cover', color: parseColor(st.accent).hex,
      second: st.second && st.own ? parseColor(st.second).hex : '',
      btn: st.btnAccent || st.md3 ? 'accent' : st.neon ? 'outline' : st.glass ? 'glass' : 'text',
    },
    shape: { radius: st.radius, cover: st.cover, kit: st.md3 ? 'md3' : 'glow' },
    look: (({ layout, cover, play, bar, rows, lib }) => ({ layout, cover, play, bar, rows, lib }))(lookOf(id)),
    type: {
      font: FONTS[lookOf(id).font] ? lookOf(id).font : FONT_OF[id] || 'system', size: 44, track: lookOf(id).track, body: 'system',
      weight: FINE.includes(id) ? lookOf(id).weight : id === 'swiss' ? 800 : id === 'paper' || st.md3 ? 400 : id === 'soft' || id === 'nordic' ? 600 : 700,
      upper: id === 'swiss' || !!st.neon || (FINE.includes(id) && !!lookOf(id).upper),
    },
    effects: {
      glow: st.glow, fx: st.fx || 'none', art: st.glass ? 'glass' : st.mica ? 'mica' : 'none',
      blur: !!(st.blur || st.glass), neon: !!st.neon, borders: !!st.borders, paper: id === 'paper', holo: false,
    },
    player: {
      backdrop: settings.backdrop || 'glow', motion: settings.coverMotion || 'beat',
      particle: st.particle || 'dot', particles: settings.particles !== false, scene: 'auto',
    },
    ...clone(KIT0),
    ...(LIVE[id] ? { live: { ...KIT0.live, id, ...(FINE.includes(id) ? { veil: veilFor(id), ...Object.fromEntries(knobsOf(id, settings).map((v, i) => ['abc'[i], v])) } : {}) } } : {}),
  };
}

/** Свой стиль → объект стиля, который понимает applyTheme. */
export function customToStyle(c) {
  const L = c.layers;
  return {
    user: true, layers: c.layers, name: c.name, sub: 'Свой стиль', base: c.base, look: L.look,
    bg: L.theme.bg, text: L.theme.text, muted: L.theme.muted, surface: L.theme.surface,
    strong: L.theme.strong, line: L.theme.line, light: L.theme.light,
    lift: L.live && FINE.includes(L.live.id) ? STYLES[L.live.id].lift : undefined, // тёмная обложка светит и в своём стиле
    accent: L.accent.color, accentSource: L.accent.source, btnMode: L.accent.btn,
    btn: L.theme.text, onBtn: L.theme.bg,
    glow: L.effects.glow, radius: L.shape.radius, cover: L.shape.cover, kit: L.shape.kit,
    font: L.type.font, weight: L.type.weight, upper: L.type.upper,
    fx: L.effects.fx === 'none' ? null : L.effects.fx,
    glass: L.effects.art === 'glass', mica: L.effects.art === 'mica',
    blur: L.effects.blur, neon: L.effects.neon, borders: L.effects.borders,
    paperTex: L.effects.paper, holo: L.effects.holo,
    particle: L.player.particle, scene: L.player.scene === 'auto' ? undefined : L.player.scene, player: L.player, bodyFont: L.type.body, size: L.type.size, track: L.type.track, css: c.css || '',
  };
}

// ---------- Хранилище своих стилей ----------

const KEY = 'glow.customStyles';
export const DRAFT = 'glow.styleDraft';
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); } };

export function loadCustom() { return lsGet(KEY, []); }
/** Возвращает false, если место в хранилище кончилось. */
export function saveCustom(list) {
  sweepAssets([...list.flatMap((c) => [c, ...(c.versions || [])]), lsGet(DRAFT, {}), ...(STYLES.__edit ? [STYLES.__edit] : [])].filter((c) => c && c.layers).flatMap((c) => assetsOf(c.layers)));
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { console.warn(e); return false; }
}

/** Добавляет свои стили в общий список стилей. */
export function registerCustom() {
  for (const k of Object.keys(STYLES)) if (STYLES[k].user && k !== '__edit') delete STYLES[k];
  for (const c of loadCustom()) STYLES[c.id] = customToStyle(c);
}

/** Проверка и нормализация импортированного стиля. */
export function sanitizeImported(obj) {
  if (!obj || typeof obj !== 'object' || !obj.layers) throw new Error('Это не файл стиля Glow');
  for (const d of Object.values(obj.assets || {}).slice(0, 30)) addAsset(d);
  const base = styleToLayers('aura', {});
  const out = { name: String(obj.name || 'Импортированный стиль').slice(0, 60), base: STYLES[obj.base] && !STYLES[obj.base].user ? obj.base : 'aura', layers: {}, css: String(obj.css || '').slice(0, 20000) };
  for (const [ln, def] of Object.entries(LAYERS)) {
    out.layers[ln] = {};
    for (const [key, type, , a] of def.fields) {
      const v = obj.layers[ln] ? obj.layers[ln][key] : undefined;
      if (type === 'objs') { out.layers[ln][key] = cleanObjs(v); continue; }
      if (type === 'asset') { out.layers[ln][key] = typeof v === 'string' && asset(v) ? v : ''; continue; }
      let ok = false;
      if (type === 'color') ok = typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v);
      else if (type === 'toggle') ok = typeof v === 'boolean';
      else if (type === 'range') ok = typeof v === 'number' && Number.isFinite(v);
      else if (type === 'select') ok = typeof v === 'string' && Object.prototype.hasOwnProperty.call(a, v);
      out.layers[ln][key] = ok ? v : base[ln][key];
    }
  }
  return out;
}

// ---------- Файлы и копии ----------

export function exportData(c) {
  return JSON.stringify({ format: 'glowtheme', version: 1, name: c.name, base: c.base, layers: c.layers, css: c.css || '', assets: Object.fromEntries(assetsOf(c.layers).map((id) => [id, asset(id)])) }, null, 2);
}

export function addImported(obj) {
  const clean = sanitizeImported(obj);
  const list = loadCustom();
  const now = Date.now();
  const item = { id: 'u' + now.toString(36), created: now, updated: now, versions: [], ...clean };
  list.push(item);
  saveCustom(list);
  registerCustom();
  return item;
}

export function duplicateCustom(id) {
  const list = loadCustom();
  const c = list.find((x) => x.id === id);
  if (!c) return null;
  const now = Date.now();
  const item = { ...clone(c), id: 'u' + now.toString(36), name: `${c.name} (копия)`, created: now, updated: now, versions: [] };
  list.push(item);
  saveCustom(list);
  registerCustom();
  return item;
}

export function deleteCustom(id) {
  saveCustom(loadCustom().filter((c) => c.id !== id));
  registerCustom();
}

export function getCustom(id) { return loadCustom().find((c) => c.id === id) || null; }
