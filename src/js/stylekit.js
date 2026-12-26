// Glow для ПК — stylekit.js: части своего стиля. Свет, воздух, материал панелей и вид отдельных мест окна.
// Каждая часть при нуле ничего не рисует, поэтому прежние стили выглядят как раньше.
// Здесь нет картинок и своих циклов: из слоёв стиля получается текст CSS, слои неподвижны.

import { FONT_STACKS } from './fonts.js';
import { PICTURES } from './pictures.js';

/** Места окна, которым можно дать свой вид. can: b заливка, t текст, l рамка, r скругление, g свечение, f шрифт, h под курсором. */
export const ZONES = {
  side: { name: 'Боковое меню', at: 'Окно', sel: '.sidebar', hit: '.sidebar', can: 'btlgf' },
  nav: { name: 'Пункты меню', at: 'Окно', sel: '.nav', hit: '.nav:not(.active)', can: 'btlrgfh' },
  navon: { name: 'Открытый пункт', at: 'Окно', sel: '.nav.active', hit: '.nav.active', can: 'btlrgf' },
  top: { name: 'Поиск', at: 'Окно', sel: '.search input', hit: '.search', can: 'btlrgfh' },
  btn: { name: 'Кнопки', at: 'Окно', sel: '.btn, .chip, .select', hit: '#content .btn, #content .chip, #content .select', can: 'btlrgfh' },
  menu: { name: 'Всплывающие окна', at: 'Окно', sel: '.menu, .modal', hit: '.menu, .modal', can: 'btlrgf' },
  head: { name: 'Заголовки', at: 'Списки', sel: '.display', hit: '.display', can: 'tgf' },
  row: { name: 'Строки треков', at: 'Списки', sel: '.row', hit: '.row:not(.playing)', can: 'btlrgfh' },
  rowon: { name: 'Играющая строка', at: 'Списки', sel: '.row.playing', hit: '.row.playing', can: 'btlrgf' },
  rcov: { name: 'Обложки в строках', at: 'Списки', sel: '.row .r-cover', hit: '.row .r-cover', can: 'lrg' },
  sub: { name: 'Исполнитель и альбом', at: 'Списки', sel: '.r-sub, .r-album, .card-sub', hit: '.r-album, .card-sub', can: 'tf' },
  lhead: { name: 'Шапка списка', at: 'Списки', sel: '.tl-head', hit: '.tl-head', can: 'btlf' },
  card: { name: 'Карточки альбомов', at: 'Списки', sel: '.card', hit: '.card', can: 'btlrgfh' },
  tag: { name: 'Метки качества', at: 'Списки', sel: '.q-tag', hit: '.q-tag', can: 'btlrgf' },
  bar: { name: 'Панель плеера', at: 'Плеер', sel: '.playerbar', hit: '.playerbar', can: 'btlgf' },
  play: { name: 'Кнопка «Играть»', at: 'Плеер', sel: '.play-btn, .btn.primary, .card-play', hit: '.play-btn, .btn.primary', can: 'btlrgh' },
  ctl: { name: 'Кнопки управления', at: 'Плеер', sel: '.controls .icon-btn, .pb-right .icon-btn', hit: '.controls .icon-btn, .pb-right .icon-btn', can: 'btlrgh' },
  line: { name: 'Полоски', at: 'Плеер', sel: '.slider', hit: '.slider', can: 'brg' },
  cov: { name: 'Обложка в плеере', at: 'Плеер', sel: '.now-cover', hit: '.now-cover', can: 'lrg' },
  title: { name: 'Название в плеере', at: 'Плеер', sel: '.now-title', hit: '.now-title', can: 'tgf' },
  art: { name: 'Исполнитель в плеере', at: 'Плеер', sel: '.now-artist', hit: '.now-artist', can: 'tgf' },
  lyr: { name: 'Текст песни', at: 'Плеер', sel: '.lyrics .ly', hit: '.lyrics .ly:not(.cur)', can: 'tgf' },
  lyron: { name: 'Поющаяся строка', at: 'Плеер', sel: '.lyrics .ly.cur', hit: '.lyrics .ly.cur', can: 'tgf' },
};

const ZONE0 = {
  own: false, fill: '#00000000', fill2: '#00000000', gr: false, ga: 180, mt: 'none', blur: 0, text: '#ffffff', line: '#ffffff20', lw: 0, ls: 'all', radius: 12, glow: 0,
  font: '', fs: 0, fw: 0, up: '', tr: 0, op: 1, px: 0, hf: '#00000000', ht: '#ffffff', hs: 1, ho: false,
};
/** Чего можно не показывать. */
export const HIDE = {
  tags: ['Метки качества', '.q-tag, .now-tech, .pb-tech, .r-tech'], caps: ['Подписи групп в меню', '.sidebar .overline'], icons: ['Значки в меню', '.nav svg'], labels: ['Счётчик под заголовком', '.vh-meta'],
  lhead: ['Шапка списка', '.tl-head'], rcov: ['Обложки в строках', '.row .r-cover'], nums: ['Номера строк', '.row .r-n'], subs: ['Исполнитель под названием', '.row .r-sub'], brand: ['Логотип', '.brand'],
  key: ['Подсказка Ctrl K', '.search-k'], src: ['Откуда играет', '.now-src'], acts: ['Оценка и сердце в плеере', '.now-acts'], times: ['Время у полоски', '.progress-row .time'], rnd: ['Перемешать и повтор', '#c-shuffle, #c-repeat, #n-shuffle, #n-repeat'], vol: ['Громкость в плеере', '.now-vol'],
};

/** Фоны, которые рисует scapes.js. Их можно поставить в любой свой стиль. */
export const LIVE = { none: 'Нет', ...Object.fromEntries(Object.entries(PICTURES).map(([k, p]) => [k, p.name])) };

/** Нейтральные значения новых слоёв: стиль с ними не отличается от стиля без них. */
export const KIT0 = {
  light: {
    p1: 0, x1: 78, y1: 8, s1: 60, c1: 'accent', k1: '#ff2e63',
    p2: 0, x2: 12, y2: 96, s2: 50, c2: 'second', k2: '#3aa0ff',
    bp: 0, ba: 24, bw: 26, bs: 30, rim: 'none', rw: 1, rp: 0.5, txt: 0, line: 0, edge: 1, re: 'none', ra: 0.5,
  },
  air: { haze: 0, wet: 0, vig: 0, grain: 0, scan: 0 },
  mat: { kind: 'none', p: 0.5, depth: 0 },
  live: { id: 'none', a: 0.5, b: 0.5, c: 0.5, veil: 0, veiln: 0 },
  now: { size: 42, frame: '', pr: '', thick: 6, knob: '', psize: 64, side: '', card: '', ts: 28 },
  move: { hover: 'lift', flicker: false },
  size: { side: 0, right: false, bar: 0, up: false, gap: 0, gr: 14, row: 0, rc: 0, card: 0, cg: 0, pad: 0, max: 0 },
  hide: Object.fromEntries(Object.keys(HIDE).map((k) => [k, false])),
  text: { title: '', tw: 0, num: '', lyr: '', ls: 0, own: '' },
  objs: { list: [] },
  ...Object.fromEntries(Object.keys(ZONES).map((z) => [`z_${z}`, { ...ZONE0 }])),
};

const mix = (c, p) => `color-mix(in srgb, ${c} ${Math.round(Math.max(0, Math.min(1, p)) * 1000) / 10}%, transparent)`;
const lamp = (kind, own) => (kind === 'accent' ? 'var(--accent)' : kind === 'second' ? 'var(--second)' : own);
const uri = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
/** Зерно: белые крупинки с заданной плотностью. fx, fy — частота: разная по осям даёт шлифовку. */
const noise = (a, fx, fy, w = 220, h = 220, c = 1) => uri(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'><filter id='n' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='${fx} ${fy}' numOctaves='2' seed='4' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} ${a} 0 0 0 ${-(a * 0.4).toFixed(3)}'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`);
const step = (v) => Math.round(v * 20) / 20;

const PANELS = '.sidebar, .playerbar, .queue, .menu, .modal';

/** Фон двух ламп — им же рисуются маленькие окошки в редакторе. unit: чем мерить размер пятна. */
export function lampsCss(L, accent = 'var(--accent)', second = 'var(--second)', unit = 'vmax') {
  const c = (k, own) => (k === 'accent' ? accent : k === 'second' ? second : own);
  return [1, 2].filter((i) => L[`p${i}`] > 0).map((i) => {
    const col = c(L[`c${i}`], L[`k${i}`]), p = L[`p${i}`];
    return `radial-gradient(circle ${L[`s${i}`]}${unit} at ${L[`x${i}`]}% ${L[`y${i}`]}%, ${mix(col, p)} 0, ${mix(col, p * 0.42)} 34%, ${mix(col, p * 0.12)} 66%, transparent 100%)`;
  }).join(', ');
}

/** Полосы света из-под жалюзи: лежат там, куда светит первая лампа. */
export function blindsCss(L, accent = 'var(--accent)', second = 'var(--second)', k = 1) {
  const col = L.c1 === 'accent' ? accent : L.c1 === 'second' ? second : L.k1;
  const w = L.bw * k, soft = (w * 0.5 * L.bs) / 100;
  return `repeating-linear-gradient(${L.ba}deg, transparent 0 ${(w * 0.5 - soft).toFixed(1)}px, ${mix(col, L.bp)} ${(w * 0.5).toFixed(1)}px ${(w - soft).toFixed(1)}px, transparent ${w.toFixed(1)}px)`;
}

function materialBg(kind, p) {
  const w = (a) => `rgb(255 255 255 / ${(a * p).toFixed(3)})`, k = (a) => `rgb(0 0 0 / ${(a * p).toFixed(3)})`;
  switch (kind) {
    case 'matte': return noise(step(p * 0.5), 0.9, 0.9);
    case 'metal': return `linear-gradient(100deg, ${w(0.2)}, transparent 26%, ${w(0.12)} 52%, transparent 74%, ${w(0.16)}), ${noise(step(p * 0.3), 0.004, 0.7, 600, 200)}`;
    case 'lacquer': return `linear-gradient(180deg, ${w(0.3)}, ${w(0.07)} 46%, transparent 47%), linear-gradient(0deg, ${w(0.07)}, transparent 30%)`;
    case 'fabric': return `repeating-linear-gradient(45deg, ${w(0.09)} 0 1px, transparent 1px 3px), repeating-linear-gradient(-45deg, ${k(0.4)} 0 1px, transparent 1px 3px), ${noise(step(p * 0.4), 0.02, 0.05)}`;
    default: return '';
  }
}

function rimShadow(side, w, p, c = 'var(--accent)') {
  if (side === 'none' || !p || !w) return '';
  const hard = mix(c, p), soft = mix(c, p * 0.5), b = Math.round(14 + w * 10), s = Math.round(b * 0.7);
  if (side === 'all') return `inset 0 0 0 ${w}px ${hard}, inset 0 0 ${b}px ${mix(c, p * 0.28)}`;
  const [x, y] = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] }[side];
  return `inset ${x * w}px ${y * w}px 0 ${hard}, inset ${x * s}px ${y * s}px ${b}px -${s}px ${soft}`;
}

const fontOf = (k) => (k && FONT_STACKS[k]) || '';

/** Свет от обложки на кнопках (light.css) с силой k. Чёрной тени здесь нет: на цветном фоне она выглядит грязным пятном. */
const edgeCss = (B, k) => {
  const i = `calc(var(--li) * ${k}`;
  return `${B}.lit :is(.btn, .chip, .select).lt:not(:hover) { box-shadow: inset calc(var(--lx) * 1.6px) calc(var(--ly) * 1.6px) 1px -.3px rgb(var(--lc) / ${i} * .95)), inset calc(var(--lx) * 14px) calc(var(--ly) * 14px) 22px -14px rgb(var(--lc) / ${i} * .55)), var(--lb) !important; }
${B}.lit:not(.era) :is(.btn:not(.primary), .chip:not(.on), .select).lt { background-image: linear-gradient(var(--la), rgb(var(--lc) / ${i} * .3)), rgb(var(--lc) / ${i} * .06)) 60%, transparent); }`;
};

/** Одно место окна. */
function zoneCss(id, z, o, rule) {
  const can = (c) => z.can.includes(c), css = [], paint = o.gr ? `linear-gradient(${o.ga}deg, ${o.fill}, ${o.fill2})` : o.fill;
  if (id === 'line') {
    rule('.sl-fill', `background: ${paint}; border-radius: ${o.radius}px; box-shadow: ${o.glow ? `0 0 ${Math.round(6 + o.glow * 30)}px ${mix(o.fill, o.glow)}` : 'none'};`);
    rule('.slider::before', `background: ${o.line}; border-radius: ${o.radius}px;`);
    if (o.lw) rule('.slider .sl-fill, .slider::before, .slider:hover .sl-fill, .slider:hover::before', `height: ${o.lw * 2}px; margin-top: -${o.lw}px;`);
    return;
  }
  const boxed = can('b') || can('l');
  if (can('b')) {
    const m = o.mt !== 'none' && o.mt !== 'glass' ? materialBg(o.mt, 0.7) : '';
    css.push(m ? `background: ${m}, ${o.gr ? paint : `linear-gradient(${o.fill}, ${o.fill})`}` : `background: ${paint}`);
    if (o.blur || o.mt === 'glass') css.push(`backdrop-filter: blur(${o.blur || 18}px) saturate(1.4)`);
  }
  if (can('t')) css.push(`color: ${o.text}`);
  if (can('r')) css.push(`border-radius: ${o.radius}px`);
  if (o.px) css.push(id === 'card' ? `padding: ${o.px}px` : `padding-left: ${o.px}px; padding-right: ${o.px}px`);
  if (o.op < 1) css.push(`opacity: ${o.op}`);
  if (boxed) {
    const [x, y] = { all: [0, 0], top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] }[o.ls], out = ['cov', 'rcov'].includes(id) && o.ls === 'all';
    const sh = [o.lw ? (o.ls === 'all' ? `${out ? '' : 'inset '}0 0 0 ${o.lw}px ${o.line}` : `inset ${x * o.lw}px ${y * o.lw}px 0 ${o.line}`) : '', o.glow ? `0 0 ${Math.round(8 + o.glow * 36)}px ${mix(o.lw ? o.line : 'var(--accent)', o.glow * 0.8)}` : ''].filter(Boolean).join(', ');
    css.push(`box-shadow: ${sh || 'none'}`);
    if (can('b')) css.push('border-color: transparent');
  } else if (can('g')) { css.push(`text-shadow: ${o.glow ? `0 0 ${Math.round(6 + o.glow * 30)}px ${mix(o.text, o.glow)}` : 'none'}`); if (o.glow) css.push('padding: 14px 28px; margin: -14px -28px'); }
  if (can('f')) {
    const f = [fontOf(o.font) && `font-family: ${fontOf(o.font)}`, o.fs && `font-size: ${o.fs}px; line-height: 1.25`, o.fw && `font-weight: ${o.fw}`, o.up && `text-transform: ${o.up}`, o.tr && `letter-spacing: ${o.tr}em`].filter(Boolean).join('; ');
    const deep = { row: '.row .r-title', rowon: '.row.playing .r-title', card: '.card-title', bar: '.pb-title', side: '.nav' }[id];
    if (f && deep) rule(deep, f); else if (f) css.push(f);
  }
  rule(z.sel, css.join('; '));
  const words = { row: '.row .r-title', rowon: '.row.playing .r-title, .row.playing .r-num, .row.playing .time', card: '.card-title', bar: '.pb-title', navon: '.nav.active svg' }[id];
  if (words) rule(words, `color: ${o.text};`);
  if (id === 'side') rule('.nav:not(.active)', `color: ${mix(o.text, 0.72)};`);
  if (o.ho && can('h')) {
    const on = z.sel.split(', ').map((x) => `${x}:hover`).join(', ');
    rule(on, `background: ${o.hf}; color: ${o.ht};${o.hs !== 1 ? ` transform: scale(${o.hs});` : ''} transition: background .18s, color .18s, transform .18s;`);
    if (id === 'row') rule('.row:hover .r-title', `color: ${o.ht};`);
    if (id === 'card') rule('.card:hover .card-title', `color: ${o.ht};`);
  }
}

/** Размеры и расположение панелей. */
function sizes(layers, B, rule, out) {
  const z = { ...KIT0.size, ...layers.size }, free = `${B}:not(.nav-compact, .nav-hidden, .nav-edit)`;
  if (z.side) out.push(`${free} { --sidebar: ${z.side}px; }`);
  if (z.bar) out.push(`${B} { --bar: ${z.bar}px; }`);
  if (z.right || z.up) {
    const mid = z.right ? 'main queue side' : 'side main queue';
    rule('#app', `grid-template-areas: ${z.up ? `"title title title" "bar bar bar" "${mid}"` : `"title title title" "${mid}" "bar bar bar"`};${z.right ? ' grid-template-columns: minmax(0, 1fr) auto var(--sidebar);' : ''}${z.up ? ' grid-template-rows: var(--title) var(--bar) minmax(0, 1fr);' : ''}`);
  }
  if (z.gap) {
    rule('.playerbar', `margin: ${z.up ? `0 ${z.gap}px ${z.gap}px` : `0 ${z.gap}px ${z.gap}px`}; border-radius: ${z.gr}px; border: 1px solid var(--line);`);
    out.push(`${B} { --bar: ${(z.bar || 88) + z.gap}px; }`);
    rule('.sidebar', `margin: 0 ${z.right ? z.gap : 0}px ${z.gap}px ${z.right ? 0 : z.gap}px; border-radius: ${z.gr}px; border: 1px solid var(--line); background-color: color-mix(in srgb, var(--strong) 70%, transparent);`);
    out.push(`${free} { --sidebar: ${(z.side || 232) + z.gap}px; }`);
    rule('.queue', `margin: 0 ${z.gap}px ${z.gap}px 0; border-radius: ${z.gr}px; border: 1px solid var(--line);`);
  }
  if (z.rc) rule('.row .r-cover', `width: ${z.rc}px; height: ${z.rc}px;`);
  if (z.card) rule('.grid', `grid-template-columns: repeat(auto-fill, minmax(${z.card}px, 1fr));`);
  if (z.cg) rule('.grid', `gap: ${z.cg}px;`);
  if (z.pad || z.max) rule('#content', `padding-left: max(${z.pad || 28}px, ${z.max ? `calc((100% - ${z.max}px) / 2)` : '0px'}); padding-right: max(${z.pad || 28}px, ${z.max ? `calc((100% - ${z.max}px) / 2)` : '0px'});`);
}

/** Шрифты по ролям. */
function texts(layers, rule) {
  const t = { ...KIT0.text, ...layers.text };
  const one = (sel, k, w, extra = '') => { const css = [fontOf(k) && `font-family: ${fontOf(k)}`, w && `font-weight: ${w}`, extra].filter(Boolean).join('; '); if (css) rule(sel, css); };
  one('.r-title, .pb-title, .card-title, .q-item .q-text > :first-child', t.title, t.tw);
  one('.time, .r-num, .r-dur, .tl-head, .r-tech, .q-tag', t.num, 0);
  one('.lyrics .ly', t.lyr, 0, t.ls ? `font-size: ${t.ls}px; line-height: 1.38` : '');
}

/** Слои стиля → CSS. Чего в стиле нет, того нет и здесь. */
/** Светлым картинам вуаль нужна сразу: текст стиля рассчитан на его фон, а не на закат. */
/** Вуаль по умолчанию. Нуарные сцены приглушены только под списками, на экране песни они горят в полную силу. */
export const veilFor = (id, now = false) => ({ haze: 0.82, sunset: 0.62 }[id] || (now ? 0 : { orbit: 0.3, horizon: 0.55, tide: 0.4, afterglow: 0.5 }[id]) || 0);

export function kitCss(layers) {
  const L = { ...KIT0.light, ...layers.light }, A = { ...KIT0.air, ...layers.air }, M = { ...KIT0.mat, ...layers.mat }, V = { ...KIT0.move, ...layers.move };
  const B = 'body.u-style.u-style', out = [];
  const on = (sel) => sel.split(', ').map((s) => `${B} ${s}`).join(', ');
  const rule = (sel, css) => out.push(`${on(sel)} { ${css} }`);
  if (layers.accent.second) out.push(`${B} { --second: ${layers.accent.second}; }`);

  // Вуаль цвета фона между живой картиной и текстом
  const F = layers.live;
  if (F && F.id !== 'none' && (F.veil > 0 || F.veiln > 0)) out.push(`${B}.scape.now-open::before { background: ${mix('var(--bg)', F.veiln)}; }`, `${B}.scape:not(.now-open)::before { background: ${mix('var(--bg)', F.veil)}; }`, `${B}.scape::before { content: ''; position: fixed; inset: 0; z-index: -1; pointer-events: none; }`);

  // Заголовки
  const T = layers.type;
  if (T.size && T.size !== 44) out.push(`${B} .display { font-size: ${T.size}px; line-height: 1.1; }`);
  if (T.track !== undefined) out.push(`${B} .display { letter-spacing: ${T.track}em; }`);

  // Свет
  out.push(edgeCss(B, L.edge));
  const lamps = lampsCss(L);
  // Под шапкой списка есть что показать: лампы или слои за списками. Делаем её полупрозрачной.
  if (lamps || (layers.objs && layers.objs.list.length)) rule('.tl-head, .scroll-head, .flt.on, .flt.find', 'background: color-mix(in srgb, var(--bg) 55%, transparent); backdrop-filter: blur(18px);');
  if (lamps) { rule('.kit-lamps', `background: ${lamps};`); if (layers.accent.source === 'fixed') rule('.row.playing', `background-image: linear-gradient(90deg, ${mix('var(--accent)', 0.24)}, ${mix('var(--accent)', 0.05)} 70%, transparent);`); }
  if (L.bp > 0) rule('.kit-blinds', `background: ${blindsCss(L)}; -webkit-mask: radial-gradient(circle ${L.s1 * 1.25}vmax at ${L.x1}% ${L.y1}%, #000 10%, transparent 100%);`);
  const rim = rimShadow(L.rim, L.rw, L.rp);
  const deep = M.depth > 0 ? `0 ${Math.round(M.depth * 26)}px ${Math.round(M.depth * 60)}px -${Math.round(M.depth * 16)}px rgb(0 0 0 / ${(M.depth * 0.75).toFixed(2)})` : '';
  if (rim || deep) {
    rule(PANELS, `box-shadow: ${[rim, deep].filter(Boolean).join(', ')};`);
    out.push(`${B}[data-lib="cards"] .card { box-shadow: ${[rim, deep].filter(Boolean).join(', ')}; }`);
  }
  if (deep) rule('.card-art, .vh-cover', `box-shadow: ${deep};`);
  if (L.txt > 0) {
    rule('.display, .now-title, .row.playing .r-title, .nav.active, .lyrics .ly.cur', `text-shadow: 0 0 ${Math.round(3 + L.txt * 5)}px ${mix('var(--accent)', L.txt * 0.75)}, 0 0 ${Math.round(12 + L.txt * 30)}px ${mix('var(--accent)', L.txt * 0.8)};`);
    rule('.display, .now-title', 'padding: 14px 28px; margin: -14px -28px;'); // свету букв нужно место, иначе его режет край строки
    rule('.display, .now-title', `color: color-mix(in srgb, var(--text) ${Math.round(100 - L.txt * 30)}%, var(--accent));`);
  }
  if (L.line > 0) rule('.sl-fill, .brand-dot', `box-shadow: 0 0 ${Math.round(3 + L.line * 5)}px var(--accent), 0 0 ${Math.round(8 + L.line * 22)}px ${mix('var(--accent)', L.line)};`);

  // Воздух
  if (A.haze > 0) rule('.kit-haze', `background: linear-gradient(to top, ${mix('color-mix(in srgb, var(--second) 55%, var(--text))', A.haze * 0.34)}, transparent 46%), radial-gradient(70% 34% at 24% 72%, ${mix('var(--second)', A.haze * 0.3)}, transparent), radial-gradient(60% 26% at 74% 58%, ${mix('var(--accent)', A.haze * 0.24)}, transparent);`);
  if (A.wet > 0) {
    const s = (x, w, h, c, p) => `radial-gradient(${w}% ${h}% at ${x}% 100%, ${mix(c, p * A.wet)}, transparent)`;
    const c1 = lamp(L.c1, L.k1), c2 = lamp(L.c2, L.k2);
    rule('.kit-wet', `background: ${[s(L.x1, 3.5, 96, c1, 0.8), s(L.x1 - 7, 2, 60, c1, 0.5), s(L.x1 + 5, 6, 74, c1, 0.4), s(L.x2, 3, 90, c2, 0.75), s(L.x2 + 8, 2, 66, c2, 0.5), s(50, 60, 30, c1, 0.28)].join(', ')}; -webkit-mask: repeating-linear-gradient(0deg, #000 0 3px, rgb(0 0 0 / .72) 5px 7px, #000 9px), repeating-linear-gradient(0deg, #000 0 17px, rgb(0 0 0 / .7) 26px 30px, #000 41px), linear-gradient(to top, #000, transparent); mask-composite: intersect;`);
  }
  const air = [];
  if (A.scan > 0) air.push(`repeating-linear-gradient(0deg, rgb(0 0 0 / ${(A.scan * 0.42).toFixed(2)}) 0 1px, transparent 1px 3px)`);
  if (A.vig > 0) air.push(`radial-gradient(120% 110% at 50% 46%, transparent 42%, rgb(0 0 0 / ${(A.vig * 0.85).toFixed(2)}) 100%)`);
  if (A.grain > 0) air.push(noise(step(A.grain * 0.62), 0.8, 0.8, 260, 260, layers.theme.light ? 0 : 1));
  if (air.length) rule('.kit-air', `background: ${air.join(', ')};`);

  // Материал панелей
  if (M.kind === 'glass') {
    rule(PANELS, `background-color: color-mix(in srgb, var(--strong) ${Math.round(82 - M.p * 60)}%, transparent); backdrop-filter: blur(${Math.round(8 + M.p * 26)}px) saturate(1.5);`);
  } else if (M.kind !== 'none') {
    rule(PANELS, `background-color: var(--strong); background-image: ${materialBg(M.kind, M.p)};`);
    if (M.kind !== 'matte') out.push(`${B}[data-lib="cards"] .card { background-image: ${materialBg(M.kind, M.p * 0.8)}; }`);
    if (M.kind === 'metal' || M.kind === 'lacquer') out.push(`${B}:not(.btn-outline) :is(.btn.primary, .play-btn) { background-image: linear-gradient(180deg, rgb(255 255 255 / ${(M.p * 0.6).toFixed(2)}), transparent 48%, rgb(0 0 0 / ${(M.p * 0.3).toFixed(2)})); }`);
  }

  // Движение
  if (V.hover !== 'lift') {
    rule('.card:hover .card-art, .card:hover', 'transform: none;');
    rule('.card:hover .card-art', { glow: `box-shadow: 0 0 0 1px ${mix('var(--accent)', 0.7)}, 0 0 34px ${mix('var(--accent)', 0.65)};`, frame: 'box-shadow: none; outline: 2px solid var(--accent); outline-offset: 3px;', none: 'box-shadow: none;' }[V.hover]);
    if (V.hover === 'glow') rule('.row:hover', `background: linear-gradient(90deg, ${mix('var(--accent)', 0.2)}, transparent 70%);`);
    if (V.hover === 'frame') rule('.row:hover', 'background: none; outline: 1px solid var(--accent); outline-offset: -1px;');
  }
  if (V.flicker) {
    out.push('@keyframes kit-flick { 0%, 7%, 9%, 60%, 62.500%, 100% { opacity: 1; } 8% { opacity: .55; } 61% { opacity: .35; } 61.800% { opacity: .9; } 62% { opacity: .5; } }');
    rule('.display, .now-title', 'animation: kit-flick 9s linear infinite;');
  }

  // Свой вид места сильнее всего остального в Glow, в том числе света от обложки.
  const own = (sel, css) => out.push(`${sel.split(', ').map((s) => `${B}${B.slice(4)}${B.slice(4)} ${s}`).join(', ')} { ${css.replace(/((?:background|box-shadow|backdrop-filter|border-color): [^;]+)/g, '$1 !important')} }`);
  sizes(layers, B, rule, out);
  texts(layers, rule);
  for (const [k, [, sel]] of Object.entries(HIDE)) if (layers.hide && layers.hide[k]) rule(sel, ['nums', 'key'].includes(k) ? 'visibility: hidden;' : 'display: none;');
  for (const [id, z] of Object.entries(ZONES)) { const o = layers[`z_${id}`]; if (o && o.own) zoneCss(id, z, { ...ZONE0, ...o }, own); }
  return out.join('\n');
}

let hook = null;
/** Кто оживляет стиль: свои слои, высота строк. Ставит main.js, чтобы тема не тянула за собой весь плеер. */
export const onKit = (fn) => { hook = fn; };
export const kitSync = (layers) => hook && hook(layers);

const BG = '<i class="kit-lamps"></i><i class="kit-blinds"></i><i class="kit-haze"></i><i class="kit-wet"></i>';

/** Слои света в окне и на экране плеера. Без своего стиля они спрятаны. */
export function mountKit() {
  if (document.querySelector('.kit-bg')) return;
  document.getElementById('bg-fx').insertAdjacentHTML('afterend', `<div class="kit-bg" aria-hidden="true">${BG}</div>`);
  document.getElementById('now-blur').insertAdjacentHTML('afterend', `<div class="kit-bg" aria-hidden="true">${BG}</div>`);
  document.body.insertAdjacentHTML('beforeend', '<div class="kit-air" aria-hidden="true"></div>');
}

/** Экран плеера из стиля → поля .glowplayer. null — ничего своего нет, экран как в облике. */
export function nowLook(layers) {
  const n = { ...KIT0.now, ...layers.now };
  if (Object.keys(KIT0.now).every((k) => n[k] === KIT0.now[k])) return null;
  return {
    name: 'Из стиля', pr: n.pr || 'LINE',
    layout: {
      cover: { frame: n.frame || 'GLOW', motion: { none: 'NONE', breathe: 'BREATHE', parallax: 'TILT' }[layers.player.motion] || 'BEAT' },
      progress: { thick: n.thick, knob: n.knob || 'DOT' }, buttons: { playSize: n.psize, arrange: 'CENTER' },
      text: { size: n.ts, weight: layers.type.weight >= 800 ? 'BLACK' : layers.type.weight >= 600 ? 'BOLD' : 'REGULAR' },
      card: n.card || 'NONE', particles: layers.player.particles,
    },
    pc: { layout: layers.look.layout, cover: layers.look.cover, play: layers.look.play, size: n.size, side: n.side || 'AUTO', upper: layers.type.upper },
  };
}
