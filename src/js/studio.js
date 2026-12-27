// Glow для ПК — studio.js: мастерская стиля. Один редактор вместо двух (стиля и Design Lab).
// Слева живое окно Glow, справа — инструменты. Можно идти от раздела, а можно показать место в окне.
// Панель нарочно не красится правимым стилем: в ней всегда видно, что нажимать.

import {
  DRAFT, FONTS, LAYERS, P_SHAPE, clone, customToStyle, exportData, fillMissing, loadCustom, parseColor, registerCustom, saveCustom, styleToLayers, toColor,
} from './editor.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { readPicture } from './picstyle.js';
import { closeNow, openNow } from './player.js';
import { S, curTrack } from './state.js';
import { RECIPES } from './recipes.js';
import { KNOBS, PICTURES } from './pictures.js';
import { TYPES, addAsset, asset, newObj, objField } from './objects.js';
import { createObjUi } from './objui.js';
import { HIDE, KIT0, LIVE, ZONES, blindsCss, lampsCss, mountKit, veilFor } from './stylekit.js';
import { FONT_STACKS } from './fonts.js';
import { STYLES, contrast, hexToRgb, hslToHex, hueShift, md3Scheme, mix, rgbToHsl } from './theme.js';
import { LOCALE, bigPic, picSrc } from './util.js';
import { go } from './views.js';

const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hslOf = (hex) => rgbToHsl(hexToRgb(hex));

// ================= Цвета из одного фона =================

/** Фон и сила контраста → все шесть цветов темы. Текст всегда читается. */
export function deriveTheme(bg, k = 0.6) {
  const light = contrast(bg, '#000000') > contrast(bg, '#ffffff');
  const ink = light ? '#000000' : '#ffffff';
  let text = mix(bg, ink, 0.8 + k * 0.17), muted = mix(bg, ink, 0.44 + k * 0.24);
  for (let i = 0; i < 20 && contrast(muted, bg) < 4.6; i++) muted = mix(muted, ink, 0.08);
  for (let i = 0; i < 20 && contrast(text, bg) < 8; i++) text = mix(text, ink, 0.1);
  return {
    bg, text, muted, light,
    surface: toColor(ink, light ? 0.05 : 0.065),
    strong: toColor(light ? mix(bg, '#ffffff', 0.55) : mix(bg, '#ffffff', 0.035), 0.95),
    line: toColor(ink, 0.07 + k * 0.05),
  };
}

// ================= Маленькое окно Glow =================

/** Стиль одним взглядом: окно с меню, строками и полоской плеера. */
export function miniWin(L) {
  const T = L.theme, A = L.accent.source === 'cover' && S.palette && S.palette.vibrant ? S.palette.vibrant : L.accent.color;
  const B = L.accent.second || hueShift(A, 50), li = { ...KIT0.light, ...L.light };
  const bg = [L.live && L.live.id !== 'none' && PICTURES[L.live.id].preview, li.bp > 0 && blindsCss(li, A, B, 0.22), lampsCss(li, A, B, 'cqmax'), !li.p1 && L.effects.glow > 0.3 && `radial-gradient(70% 60% at 10% 0, ${toColor(A, 0.3 * L.effects.glow)}, transparent)`].filter(Boolean).join(', ');
  const r = Math.min(8, L.shape.cover / 3.5), btn = L.accent.btn === 'outline' ? `box-shadow: inset 0 0 0 1.5px ${A}` : `background: ${L.accent.btn === 'text' ? T.text : A}`;
  const rim = li.rim !== 'none' ? `box-shadow: inset 0 1px 0 ${toColor(A, li.rp)};` : '';
  const cov = `background: linear-gradient(135deg, ${A}, ${B}); border-radius: ${r}px;`;
  const row = (w, on) => `<b style="${on ? `background: ${toColor(A, 0.22)};` : ''}"><i style="${cov}"></i><u style="width: ${w}%; background: ${on ? A : T.text}"></u></b>`;
  return `<span class="mw" style="background: ${T.bg}"><span class="mw-l" style="background: ${bg || 'none'}"></span>
    <span class="mw-s" style="background: ${T.surface}; ${rim}">${[60, 80, 50, 70].map((w, i) => `<u style="width: ${w}%; background: ${i ? T.muted : A}"></u>`).join('')}</span>
    <span class="mw-m"><em style="font-family: ${FONT_STACKS[L.type.font].replaceAll('"', "'")}; font-weight: ${L.type.weight}; color: ${T.text}; text-transform: ${L.type.upper ? 'uppercase' : 'none'}; ${li.txt ? `text-shadow: 0 0 8px ${A};` : ''}">Треки</em>${row(62)}${row(48, 1)}${row(70)}</span>
    <span class="mw-b" style="background: ${T.strong}; ${rim}"><i style="${cov}"></i><s style="background: ${T.line}"><s style="background: ${A}; ${li.line ? `box-shadow: 0 0 5px ${A}` : ''}"></s></s><q style="${btn}; border-radius: ${L.look.play === 'square' ? 1 : 9}px"></q></span></span>`;
}

// ================= Рисунки вариантов =================

const svg = (b) => `<svg viewBox="0 0 56 36" aria-hidden="true">${b}</svg>`;
const r = (x, y, w, h, rx = 1, o = 1, ex = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="currentColor" opacity="${o}" ${ex}/>`;
const p = (d, o = 1, ex = '') => `<path d="${d}" fill="currentColor" opacity="${o}" ${ex}/>`;
const ln = (d, w = 1.5, o = 1) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" opacity="${o}"/>`;
const ci = (x, y, q, o = 1) => `<circle cx="${x}" cy="${y}" r="${q}" fill="currentColor" opacity="${o}"/>`;
const tri = (x = 28, y = 18, k = 1) => p(`M${x - 3 * k} ${y - 5 * k}l${8 * k} ${5 * k}-${8 * k} ${5 * k}z`);
const sq = (rx) => r(16, 6, 24, 24, rx);
const cut = 'fill="none" stroke="currentColor" stroke-width="1.6"';
const rowsPic = (f) => [6, 15, 24].map((y, i) => f(y, i === 1)).join('');
const PIC = {
  'look.layout': {
    split: r(6, 7, 18, 18) + r(6, 28, 14, 2, 1, 0.6) + [8, 13, 18, 23].map((y) => r(31, y, 18, 2, 1, 0.45)).join(''),
    center: r(19, 5, 18, 18) + r(20, 27, 16, 2, 1, 0.6) + r(23, 31, 10, 1.500, 1, 0.4),
    stage: r(15, 3, 26, 22) + r(8, 28, 40, 2, 1, 0.5),
    magazine: r(30, 5, 20, 26) + r(6, 9, 20, 5) + r(6, 17, 15, 2, 1, 0.5) + r(6, 22, 17, 2, 1, 0.5),
    cinema: r(3, 4, 50, 28, 1, 0.25) + r(7, 19, 9, 9) + r(19, 20, 22, 4) + r(19, 26, 14, 1.500, 1, 0.6),
    deck: r(5, 6, 14, 14) + r(22, 6, 28, 14, 1, 0.3) + r(5, 24, 45, 7, 1, 0.5),
  },
  'look.cover': {
    soft: sq(5), circle: ci(28, 18, 12), squircle: p('M28 6c10 0 12 2 12 12s-2 12-12 12-12-2-12-12 2-12 12-12z'), frame: r(19, 9, 18, 18) + `<rect x="15" y="5" width="26" height="26" ${cut}/>`,
    tilt: `<g transform="rotate(-9 28 18)">${sq(3)}</g>`, reflect: r(18, 3, 20, 20, 2) + r(18, 25, 20, 7, 2, 0.3), backing: r(21, 9, 22, 22, 1, 0.35) + r(15, 4, 22, 22),
    neon: `<rect x="16" y="6" width="24" height="24" rx="3" ${cut}/>` + r(20, 10, 16, 16, 1, 0.5), stack: r(20, 3, 20, 20, 2, 0.25) + r(17, 6, 20, 20, 2, 0.5) + r(14, 10, 20, 20, 2),
    polaroid: `<rect x="16" y="4" width="24" height="28" rx="1" ${cut}/>` + r(19, 7, 18, 17), leaf: p('M16 18C16 8 22 6 40 6c0 16-3 24-12 24-8 0-12-5-12-12z'), gem: p('M28 5l12 7v12l-12 7-12-7V12z'),
    flower: [[28, 11], [35, 16], [32, 24], [24, 24], [21, 16]].map(([x, y]) => ci(x, y, 6)).join('') + ci(28, 18, 6), cookie: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ci(28 + 9 * Math.cos(i * 0.785), 18 + 9 * Math.sin(i * 0.785), 4)).join('') + ci(28, 18, 9),
    arch: p('M17 31V17a11 11 0 0 1 22 0v14z'),
  },
  'look.play': {
    circle: `<circle cx="28" cy="18" r="13" fill="currentColor" opacity=".25"/>${tri()}`, squircle: r(15, 5, 26, 26, 9, 0.25) + tri(), ring: `<circle cx="28" cy="18" r="12.500" ${cut}/>${tri()}`,
    square: r(16, 6, 24, 24, 1, 0.25) + tri(), fab: r(11, 7, 34, 22, 8, 0.25) + tri(), hex: p('M28 4l13 7v14l-13 7-13-7V11z', 0.25) + tri(),
  },
  'look.bar': { full: r(3, 24, 50, 10, 0, 0.8) + r(3, 3, 50, 19, 0, 0.18), float: r(3, 3, 50, 30, 1, 0.18) + r(8, 21, 40, 8, 4, 0.9), flat: r(3, 3, 50, 24, 0, 0.18) + ln('M3 27.500h50') + r(8, 30, 10, 2, 1, 0.7) },
  'look.rows': {
    soft: rowsPic((y, on) => (on ? r(5, y - 2, 46, 9, 3, 0.25) : '') + r(8, y, 5, 5) + r(16, y + 1.500, 22, 2, 1, 0.7)), lines: rowsPic((y) => r(8, y, 5, 5) + r(16, y + 1.500, 22, 2, 1, 0.7) + ln(`M5 ${y + 7}h46`, 0.8, 0.5)),
    zebra: rowsPic((y, on) => r(5, y - 2, 46, 9, 0, on ? 0.12 : 0.28) + r(8, y + 1.500, 3, 2) + r(15, y + 1.500, 20, 2, 1, 0.8) + r(43, y + 1.500, 5, 2)), pills: rowsPic((y, on) => r(5, y - 2, 46, 8, 4, on ? 0.5 : 0.18) + ci(10, y + 2, 2.500) + r(16, y + 1, 20, 2, 1, 0.8)),
  },
  'look.lib': {
    grid: [6, 22, 38].map((x) => r(x, 6, 13, 13, 2) + r(x, 22, 9, 2, 1, 0.6)).join(''), cards: [4, 21, 38].map((x) => r(x, 4, 15, 27, 2, 0.22) + r(x + 2, 6, 11, 11, 1) + r(x + 2, 21, 8, 2, 1, 0.6)).join(''),
    poster: [4, 29].map((x) => r(x, 4, 23, 28, 2, 0.6) + r(x + 3, 25, 13, 2.500, 1)).join(''), list: [5, 14, 23].map((y) => [5, 30].map((x) => r(x, y, 7, 7) + r(x + 10, y + 2, 11, 2, 1, 0.6)).join('')).join(''),
    shelf: [7, 23, 39].map((x) => r(x, 8, 11, 14, 1)).join('') + r(3, 23, 50, 4, 0, 0.45),
  },
  'accent.btn': {
    text: r(9, 10, 38, 16, 8) + p('M25 14l7 4-7 4z', 1, 'style="color: var(--st-bg)"'), accent: `<rect x="9" y="10" width="38" height="16" rx="8" fill="var(--ed-acc)"/>${p('M25 14l7 4-7 4z')}`,
    outline: `<rect x="9" y="10" width="38" height="16" rx="8" fill="none" stroke="var(--ed-acc)" stroke-width="1.8"/><path d="M25 14l7 4-7 4z" fill="var(--ed-acc)"/>`, glass: r(9, 10, 38, 16, 8, 0.25) + p('M25 14l7 4-7 4z'),
  },
  'light.rim': {
    none: r(12, 7, 32, 22, 3, 0.2), top: r(12, 7, 32, 22, 3, 0.2) + r(12, 6, 32, 2.500), bottom: r(12, 7, 32, 22, 3, 0.2) + r(12, 27.500, 32, 2.500),
    left: r(12, 7, 32, 22, 3, 0.2) + r(11, 7, 2.500, 22), right: r(12, 7, 32, 22, 3, 0.2) + r(42.500, 7, 2.500, 22), all: `${r(12, 7, 32, 22, 3, 0.2)}<rect x="12" y="7" width="32" height="22" rx="3" ${cut}/>`,
  },
  'now.frame': {
    '': r(18, 8, 20, 20, 2, 0.35), NONE: r(18, 8, 20, 20, 2), GLOW: r(13, 3, 30, 30, 9, 0.18) + r(15.500, 5.500, 25, 25, 6, 0.25) + r(18, 8, 20, 20, 2), SHADOW: r(21, 13, 20, 20, 3, 0.28) + r(18, 6, 20, 20, 2),
    BORDER: r(20, 10, 16, 16, 1) + `<rect x="16" y="6" width="24" height="24" rx="2" ${cut}/>`, GLASS: r(14, 4, 28, 28, 4, 0.3) + r(18, 8, 20, 20, 2), DOTS: r(20, 10, 16, 16, 1) + `<rect x="15" y="5" width="26" height="26" rx="2" ${cut} stroke-dasharray="0 3.6" stroke-linecap="round"/>`,
    DOUBLE: r(21, 11, 14, 14, 0) + `<rect x="18" y="8" width="20" height="20" ${cut}/><rect x="14.500" y="4.500" width="27" height="27" ${cut}/>`,
  },
  'now.pr': {
    '': r(6, 17, 44, 2, 1, 0.35), LINE: r(6, 17, 44, 2.500, 1, 0.3) + r(6, 17, 24, 2.500, 1) + ci(30, 18.200, 3.500), GLOW: r(6, 12, 26, 12, 6, 0.2) + r(6, 14.500, 25, 7, 3.500, 0.3) + r(6, 17, 24, 2.500),
    SEGMENTS: [0, 1, 2, 3, 4, 5].map((i) => r(6 + i * 7.500, 16, 6, 4, 0.5, i < 4 ? 1 : 0.3)).join(''), DOTS: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ci(8 + i * 5.700, 18, 2, i < 5 ? 1 : 0.3)).join(''), BLOCKS: Array.from({ length: 13 }, (_, i) => r(6 + i * 3.500, 14, 2.200, 8, 0, i < 8 ? 1 : 0.3)).join(''),
  },
  'now.side': { '': r(6, 8, 18, 18, 2, 0.4) + r(31, 8, 18, 18, 2, 0.15), LYRICS: r(6, 8, 18, 18, 2, 0.4) + r(30, 9, 20, 2.500, 1, 0.5) + r(30, 15, 16, 3, 1) + r(30, 22, 19, 2.500, 1, 0.5), QUEUE: r(6, 8, 18, 18, 2, 0.4) + [8, 15, 22].map((y) => r(30, y, 5, 5) + r(38, y + 1.500, 12, 2, 1, 0.7)).join(''), NONE: r(19, 5, 18, 18, 2) + r(22, 27, 12, 2, 1, 0.6) },
  'now.card': { '': r(12, 12, 32, 3) + r(18, 19, 20, 2, 1, 0.5), GLASS: r(6, 6, 44, 24, 5, 0.22) + r(12, 12, 32, 3) + r(18, 19, 20, 2, 1, 0.5), SOLID: r(6, 6, 44, 24, 5, 0.5) + r(12, 12, 32, 3), OUTLINE: `<rect x="6" y="6" width="44" height="24" rx="5" ${cut}/>` + r(12, 12, 32, 3) + r(18, 19, 20, 2, 1, 0.5) },
  'move.hover': { lift: r(17, 12, 22, 20, 2, 0.2) + r(17, 5, 22, 20, 2) + '', glow: r(12, 2, 32, 32, 9, 0.18) + r(14.500, 4.500, 27, 27, 6, 0.28) + r(18, 8, 20, 20, 2), frame: r(20, 10, 16, 16, 1) + `<rect x="16" y="6" width="24" height="24" rx="2" ${cut}/>`, none: r(18, 8, 20, 20, 2) },
};
const MATS = {
  none: 'background: #3a3c42', matte: 'background: #35373c', glass: 'background: linear-gradient(120deg, #ffffff3d, #ffffff12), linear-gradient(135deg, #7788a8, #604a68)',
  metal: 'background: repeating-linear-gradient(0deg, #ffffff12 0 1px, transparent 1px 2px), linear-gradient(100deg, #8b9098, #4c5057 30%, #8a8f97 55%, #4a4e55 78%, #7e838a)',
  lacquer: 'background: linear-gradient(180deg, #ffffff70, #ffffff1c 46%, transparent 47%), #17181b', fabric: 'background: repeating-linear-gradient(45deg, #ffffff1f 0 1px, transparent 1px 3px), repeating-linear-gradient(-45deg, #00000080 0 1px, transparent 1px 3px), #4b3037',
};

// ================= Разделы =================

const SECTIONS = [
  ['find', 'Найти', 'search'], ['start', 'Начало', 'compass'], ['color', 'Цвет', 'drop'], ['light', 'Свет', 'sun'], ['back', 'Фон', 'scene'], ['objs', 'Слои', 'copy'], ['mat', 'Материал', 'box'], ['form', 'Форма', 'fit'], ['size', 'Размеры', 'columns'], ['type', 'Шрифт', 'kino'],
  ['lists', 'Списки', 'queue'], ['player', 'Плеер', 'play'], ['move', 'Движение', 'flow'], ['zones', 'Места', 'target'], ['css', 'CSS', 'edit'],
];
/** Какие слои живут в разделе: по ним ставится точка «здесь есть правки». */
const OF = { color: ['theme', 'accent'], light: ['light', 'air'], back: ['live'], mat: ['mat', 'effects'], objs: ['objs'], size: ['size', 'hide'], form: ['shape'], type: ['type', 'text'], player: ['now', 'player'], move: ['move'], zones: Object.keys(ZONES).map((z) => `z_${z}`) };
const LOOK_OF = { layout: 'player', cover: 'player', play: 'form', bar: 'form', rows: 'lists', lib: 'lists' };
const secOfPath = (path) => { const [l, k] = path.split('.'); return l === 'look' ? LOOK_OF[k] : l === 'css' ? 'css' : Object.keys(OF).find((s) => OF[s].includes(l)); };
const PARTS = { color: 'Цвет', light: 'Свет', back: 'Фон', mat: 'Материал', objs: 'Слои', form: 'Форма', size: 'Размеры', type: 'Шрифт', lists: 'Списки', player: 'Плеер', zones: 'Места' };
const LOCKS = { color: 'Цвет', light: 'Свет', form: 'Форма', type: 'Шрифт', back: 'Фон', mat: 'Материал' };
/** Что подсветить в окне, когда мышь над полем. */
const HL = {
  'theme.strong': '.playerbar, .queue', 'theme.surface': '.search input, .nav.active, .chip', 'theme.muted': '.r-sub, .vh-meta, .nav:not(.active)', 'theme.text': '.display, .r-title', 'theme.line': '.tl-head, .playerbar', 'accent.btn': '.btn.primary, .play-btn',
  'shape.radius': '.card, .btn, .search input', 'shape.cover': '.now-cover, .r-cover, .pb-cover', 'look.play': '.play-btn', 'look.bar': '.playerbar', 'look.rows': '.row', 'look.lib': '.card', 'light.line': '#progress, #n-progress', 'light.txt': '.display, .now-title', 'type.font': '.display, .now-title',
  'mat.kind': '.sidebar, .playerbar', 'light.rim': '.sidebar, .playerbar', 'now.size': '.now-cover', 'now.frame': '.now-cover', 'now.pr': '#n-progress', 'now.ts': '.now-title', 'now.psize': '#n-play', 'look.cover': '.now-cover',
};

const pct = (v) => `${Math.round(v * 100)}%`;
const fmt = (f, v) => (f[5] <= 0.01 && f[4] <= 1.2 && f[6] === '' ? pct(v) : `${+(+v).toFixed(3)}${f[6] || ''}`);
/** Поля, где крайнее левое положение значит «сам»: в стиле хранится 0, а дальше идёт наименьший разумный размер. */
const LEAST = { 'size.side': 160, 'size.bar': 64, 'size.row': 32, 'size.rc': 20, 'size.card': 90, 'size.cg': 2, 'size.pad': 4, 'size.max': 500, 'text.tw': 100, 'text.ls': 12, fs: 8, fw: 100 };
const least = (path) => LEAST[path] || (path.startsWith('z_') && LEAST[path.split('.')[1]]) || 0;

export function createStudio(ctx) {
  const { settings, esc, toast, openModal, confirmModal } = ctx;
  const panel = document.getElementById('editor');
  let st = null, base = null, hist = [], hidx = -1, histT = 0, draftT = 0, dirty = false, prevStyle = null;
  let sec = 'start', more = lsGet('glow.studioMore', false), lampN = 1, zone = 'side', query = '', picks = [], zcopy = null, comparing = false, picking = false;
  let grabFrom = 'noir', grabParts = new Set(['light']), locks = new Set(), vars = [], recipesAll = false, listOpen = false, showT = 0;

  // Путь поля: «слой.поле», а у своих слоёв «objs.имя.поле».
  const objOf = (L, id) => L.objs.list.find((o) => o.id === id);
  const get = (path) => { const [l, k, q] = path.split('.'); return q ? objOf(st.layers, k)[q] : st.layers[l][k]; };
  const put = (path, v) => { const [l, k, q] = path.split('.'); if (q) objOf(st.layers, k)[q] = v; else st.layers[l][k] = v; };
  const was = (path) => { const [l, k, q] = path.split('.'); return q ? (objOf(base, k) || newObj(objOf(st.layers, k).t))[q] : base[l][k]; };
  const def = (path) => { const [l, k, q] = path.split('.'); if (!q) return LAYERS[l].fields.find((f) => f[0] === k); const f = objField(objOf(st.layers, k).t, q); return q === 'font' ? [...f.slice(0, 3), FONTS] : f; };
  const snap = () => clone({ name: st.name, layers: st.layers, css: st.css });
  const accent = () => (S.theme && S.theme.accent) || st.layers.accent.color;

  // ---------- Применить ----------

  let raf = 0, lastPl = '', held = false;
  addEventListener('pointerdown', () => { held = true; }, true);
  for (const x of ['pointerup', 'pointercancel', 'blur']) addEventListener(x, () => { held = false; }, true);
  function apply() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!st) return;
      STYLES.__edit = customToStyle({ name: st.name, base: st.base, layers: comparing ? base : st.layers, css: comparing ? st.css0 : st.css });
      Promise.resolve(ctx.refreshTheme()).then(() => objs.handles()); objs.handles();
      const pl = JSON.stringify(STYLES.__edit.layers.player);
      if (pl !== lastPl) { lastPl = pl; ctx.applyVisualSettings(); }
    });
  }

  function changed(redraw = true) {
    dirty = true;
    apply();
    clearTimeout(histT);
    histT = setTimeout(function keep() {
      if (!st) return;
      if (held) { histT = setTimeout(keep, 200); return; } // пока тянут ползунок или лампу, это один шаг
      const s = snap();
      if (hidx >= 0 && same(hist[hidx], s)) return;
      hist = hist.slice(0, hidx + 1); hist.push(s);
      if (hist.length > 100) hist.shift();
      hidx = hist.length - 1;
      head(); rail(); foot();
    }, 300);
    clearTimeout(draftT);
    draftT = setTimeout(saveDraft, 600);
    if (redraw) body();
  }
  const saveDraft = () => { if (st) lsSet(DRAFT, { targetId: st.targetId, base: st.base, at: Date.now(), ...snap() }); };

  function restore(s) { st.name = s.name; st.layers = clone(s.layers); st.css = s.css; dirty = true; apply(); saveDraft(); draw(); }
  const undo = () => { if (hidx > 0) restore(hist[--hidx]); };
  const redo = () => { if (hidx < hist.length - 1) restore(hist[++hidx]); };

  /** Список правок: путь каждого поля, которое отличается от исходного. */
  function edits() {
    const out = [];
    for (const z of Object.keys(ZONES)) if ((st.layers[`z_${z}`].own || base[`z_${z}`].own) && !same(st.layers[`z_${z}`], base[`z_${z}`])) out.push(`z_${z}.own`);
    for (const [l, d] of Object.entries(LAYERS)) if (!l.startsWith('z_') && l !== 'objs') for (const f of d.fields) if (!same(st.layers[l][f[0]], base[l][f[0]])) out.push(`${l}.${f[0]}`);
    const now = st.layers.objs.list, old = base.objs.list;
    for (const o of now) if (!same(o, objOf(base, o.id))) out.push(`objs.${o.id}`);
    for (const o of old) if (!objOf(st.layers, o.id)) out.push(`objs.${o.id}`);
    if (st.css !== st.css0) out.push('css.css');
    return out;
  }

  // ---------- Открыть, закрыть, сохранить ----------

  async function open({ targetId = null, base: from = null } = {}) {
    if (st) { toast('Мастерская уже открыта'); return; }
    mountKit();
    const list = loadCustom(), target = targetId ? list.find((c) => c.id === targetId) : null;
    const src = !target && STYLES[from] && STYLES[from].user ? list.find((c) => c.id === from) : null;
    const own = target || src, baseId = own ? own.base : STYLES[from] ? from : 'aura';
    const layers = own ? fillMissing(clone(own.layers), own.base) : fillMissing(styleToLayers(baseId, settings), baseId);
    st = { targetId: target ? target.id : null, base: baseId, name: target ? target.name : src ? `${src.name} (копия)` : tl(`Мой ${STYLES[baseId].name}`), layers, css: (own && own.css) || '' };
    st.css0 = st.css; base = clone(layers); dirty = false; lastPl = ''; sec = 'start'; vars = [];
    const draft = lsGet(DRAFT, null);
    if (draft && draft.layers && draft.targetId === st.targetId && draft.base === st.base && (!target || draft.at > (target.updated || 0))
      && await confirmModal('Восстановить черновик?', `Есть несохранённые изменения от ${new Date(draft.at).toLocaleString(LOCALE)}.`, 'Восстановить')) {
      st.name = draft.name; st.layers = fillMissing(draft.layers, st.base); st.css = draft.css || ''; dirty = true;
    }
    hist = [snap()]; hidx = 0; prevStyle = settings.style; settings.style = '__edit';
    document.body.classList.add('editing');
    panel.classList.remove('hidden'); panel.classList.add('st-ed');
    apply(); draw(); readCover();
  }

  async function close(force = false) {
    if (!st) return;
    if (!force && dirty && !await confirmModal('Закрыть без сохранения?', 'Черновик останется, его можно будет восстановить при следующем открытии.', 'Закрыть')) return;
    clearTimeout(draftT); clearTimeout(histT);
    if (dirty && !force) saveDraft();
    setPick(false); mark(null); objs.id = null;
    st = null; objs.handles(); settings.style = STYLES[prevStyle] ? prevStyle : 'aura'; delete STYLES.__edit;
    panel.classList.add('hidden'); panel.classList.remove('st-ed'); document.body.classList.remove('editing');
    ctx.saveSettings(); ctx.refreshTheme(); ctx.applyVisualSettings(); ctx.afterClose();
  }

  function save() {
    const list = loadCustom(), now = Date.now(), data = snap();
    if (!data.name.trim()) data.name = tl('Мой стиль');
    let it = st.targetId ? list.find((c) => c.id === st.targetId) : null;
    if (it) {
      it.versions = [{ at: it.updated || now, name: it.name, layers: it.layers, css: it.css || '' }, ...(it.versions || [])].slice(0, 20);
      Object.assign(it, data, { updated: now });
    } else { it = { id: 'u' + now.toString(36), base: st.base, created: now, updated: now, versions: [], ...data }; list.push(it); }
    if (!saveCustom(list)) { toast('Не сохранилось: кончилось место. Убери лишние картинки или старые стили'); registerCustom(); return; }
    localStorage.removeItem(DRAFT); registerCustom(); prevStyle = it.id; if (ctx.dropLook()) toast('Свой плеер из Design Lab сохранён в пресеты. Экран плеера теперь как в стиле', 4200);
    else toast(`Стиль «${it.name}» сохранён`);
    close(true);
  }

  // ---------- Обложка: её цвета под рукой ----------

  let coverOf = '';
  async function readCover() {
    const t = curTrack(), url = t && t.cover ? picSrc(t.cover, 512) : '';
    if (!st || url === coverOf) return;
    coverOf = url;
    if (!url) { picks = []; return; }
    const im = new Image(); im.crossOrigin = 'anonymous'; im.src = url;
    try {
      await im.decode();
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, 64, 64);
      picks = readPicture(x.getImageData(0, 0, 64, 64).data, 64, 64).accents;
      if (st && sec === 'color') body();
    } catch { picks = []; }
  }

  // ---------- Поля ----------

  const back = (path) => (same(get(path), was(path)) ? '' : `<button class="st-back" data-back="${path}" title="Вернуть как было" aria-label="Вернуть как было">${I.refresh}</button>`);
  const row = (path, label, ctl, cls = '') => `<div class="st-f ${cls}" data-hl="${path}"><div class="st-l"><span>${label}</span>${back(path)}</div>${ctl}</div>`;
  const lowOf = (path, f) => (least(path) ? least(path) - f[5] : f[3]);
  const show1 = (path, f, v) => (least(path) && !v ? tl('сам') : fmt(f, v));
  const share = (path, f, v) => ((Math.max(lowOf(path, f), v) - lowOf(path, f)) / (f[4] - lowOf(path, f))) * 100;
  const range = (path, label = def(path)[2], ends = null) => {
    const f = def(path), v = get(path);
    return row(path, label, `<div class="st-r"><input type="range" data-r="${path}" aria-label="${label}" min="${lowOf(path, f)}" max="${f[4]}" step="${f[5]}" value="${v || lowOf(path, f) * !!least(path)}" style="--v: ${share(path, f, v)}%"><input class="st-num" data-n="${path}" value="${show1(path, f, v)}" aria-label="${label}, точное число" spellcheck="false"></div>${ends ? `<div class="st-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div>` : ''}`);
  };
  const tiles = (path, label = def(path)[2], n = 3, keys = null) => {
    const f = def(path), v = get(path), pic = PIC[path] || {};
    return row(path, label, `<div class="st-t${/[56]/.test(n) ? ' many' : ''}" style="--n: ${n}" role="radiogroup" aria-label="${label}">${(keys || Object.keys(f[3])).map((k) => `<button role="radio" aria-checked="${k === v}" data-t="${path}" data-v="${esc(k)}">${pic[k] ? svg(pic[k]) : ''}<span>${esc(f[3][k])}</span></button>`).join('')}</div>`);
  };
  const chips = (path, label = def(path)[2], names = null) => {
    const f = def(path), v = get(path);
    return row(path, label, `<div class="st-c" role="radiogroup" aria-label="${label}">${Object.entries(names || f[3]).map(([k, n]) => `<button role="radio" aria-checked="${k === v}" data-t="${path}" data-v="${esc(k)}">${esc(n)}</button>`).join('')}</div>`);
  };
  const flag = (path, label = def(path)[2], hint = '') => `<div class="st-f st-flag" data-hl="${path}"><div class="st-l"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span>${back(path)}</div><button class="st-sw" role="switch" aria-label="${label}" aria-checked="${!!get(path)}" data-sw="${path}"></button></div>`;
  const color = (path, label = def(path)[2], { alpha = false, strip = false, auto = '' } = {}) => {
    const raw = get(path), c = parseColor(raw || auto);
    const list = strip ? [...new Set([...picks, accent()])].slice(0, 6) : [];
    let badge = '';
    if (path === 'theme.text' || path === 'theme.muted') { const k = contrast(c.hex, parseColor(st.layers.theme.bg).hex); badge = k >= 4.5 ? '<small class="ok">читается</small>' : `<button class="st-fix" data-fix="${path}">Плохо видно, исправить</button>`; }
    return row(path, label + badge, `<div class="st-col"><label class="st-swatch" style="--c: ${raw || auto}"><input type="color" data-col="${path}" value="${c.hex}" aria-label="${label}"></label><input class="st-hex" data-hex="${path}" value="${raw ? c.hex : tl('сам')}" maxlength="7" spellcheck="false" aria-label="${label}, код цвета">
      ${alpha ? `<input type="range" class="st-al" data-al="${path}" min="0" max="100" value="${Math.round(c.a * 100)}" aria-label="${label}, плотность" style="--v: ${c.a * 100}%"><output>${Math.round(c.a * 100)}%</output>` : ''}
      ${list.length ? `<div class="st-strip" title="Цвета играющей обложки">${list.map((x) => `<button data-use="${path}" data-v="${x}" style="--c: ${x}" aria-label="Взять цвет ${x}"></button>`).join('')}</div>` : ''}</div>`);
  };
  const pick = (path, label = def(path)[2]) => row(path, label, `<select class="st-sel" data-sel="${path}" aria-label="${label}">${Object.entries(def(path)[3]).map(([k, n]) => `<option value="${esc(k)}" ${k === get(path) ? 'selected' : ''} ${path.endsWith('font') || /^text\.(title|num|lyr)$/.test(path) ? `style="font-family: ${(FONT_STACKS[k] || 'inherit').replaceAll('"', "'")}"` : ''}>${esc(n)}</option>`).join('')}</select>`);
  const words = (path, label = def(path)[2]) => row(path, label, `<input class="st-text" data-txt="${path}" value="${esc(get(path))}" maxlength="80" spellcheck="false" aria-label="${label}">`);
  const file = (path, label, accept) => `<label class="st-btn st-file" data-hl="${path}">${I.folder}${label}<input type="file" accept="${accept}" data-file="${path}"></label>`;
  /** Любое поле по его описанию: так рисуются слои и найденное поиском. */
  const any = (path) => {
    const [, type, , o] = def(path);
    if (type === 'range') return range(path); if (type === 'toggle') return flag(path); if (type === 'text') return words(path);
    if (type === 'color') return color(path, undefined, { strip: true, alpha: /^(z_\w+\.(?!text|ht)|theme\.(surface|strong|line))/.test(path), auto: '#444444' });
    if (type === 'select') return Object.keys(o).length > 8 ? pick(path) : chips(path);
    return '';
  };
  const h = (t, hint = '') => `<h3>${t}${hint ? `<small>${hint}</small>` : ''}</h3>`;
  const deep = (html) => (more ? html : '');

  // ---------- Разделы ----------

  const objs = createObjUi({ esc, toast, h, file, field: any, list: () => st.layers.objs.list, changed, body: () => body(), more: () => more, show: (v) => show(v), active: () => !!st && sec === 'objs' && !picking && !comparing });

  /** Поиск по всем настройкам. Места окна ищутся по имени места. */
  function found() {
    const w = query.trim().toLowerCase().replaceAll('ё', 'е').split(/\s+/).filter(Boolean), nz = (x) => x.toLowerCase().replaceAll('ё', 'е');
    if (!w.length) return `<p class="st-note">Например: «скругление», «жалюзи», «шрифт», «меню», «скрыть».</p>`;
    const stems = w.map((x) => (x.length > 5 ? x.slice(0, -2) : x)), hit = (t) => stems.every((x) => nz(t).includes(x)), out = [], zs = Object.entries(ZONES).filter(([, z]) => hit(z.name));
    for (const [l, d] of Object.entries(LAYERS)) if (!l.startsWith('z_') && l !== 'objs') for (const f of d.fields) { const p = `${l}.${f[0]}`, sc = secOfPath(p); if (sc && f[1] !== 'asset' && !(l === 'live' && 'abc'.includes(f[0])) && hit(`${f[2]} ${d.title} ${(SECTIONS.find(([k]) => k === sc) || [])[1]}`)) out.push([sc, p]); }
    const ts = Object.entries(TYPES).filter(([, t]) => hit(`${t.name} слой`));
    if (!out.length && !zs.length && !ts.length) return '<p class="st-note">Ничего не нашлось. Попробуй другое слово.</p>';
    const by = {}; for (const [k, p] of out.slice(0, 40)) (by[k] = by[k] || []).push(p);
    return `${zs.length ? `${h('Места окна')}<div class="st-c">${zs.map(([k, z]) => `<button data-gozone="${k}" data-hlz="${k}">${z.name}</button>`).join('')}</div>` : ''}${ts.length ? `${h('Добавить слой')}<div class="st-c">${ts.map(([k, t]) => `<button data-ob="add" data-v="${k}" data-go="1">${t.name}</button>`).join('')}</div>` : ''}
      ${Object.entries(by).map(([k, l]) => `<h3><button class="st-link" data-sec="${k}">${SECTIONS.find(([x]) => x === k)[1]}</button></h3>${l.map(any).join('')}`).join('')}${out.length > 40 ? `<p class="st-note">Показаны первые 40 из ${out.length}.</p>` : ''}`;
  }

  const V = {
    find: () => `<input class="st-text st-find" id="st-find" type="text" value="${esc(query)}" placeholder="Что настроить?" spellcheck="false" aria-label="Поиск по настройкам"><div id="st-found">${found()}</div>`,
    objs: () => objs.html(),
    size: () => `${h('Панели', '«Сам» значит, что размер задаёт Glow')}${range('size.side')}${flag('size.right')}${range('size.bar')}${flag('size.up')}${range('size.gap')}${get('size.gap') ? range('size.gr') : ''}
        ${h('Списки')}${range('size.row')}${range('size.rc')}${range('size.card')}${range('size.cg')}
        ${h('Страница')}${range('size.pad')}${range('size.max')}
        ${h('Скрыть лишнее', 'Выбранное не показывается в этом стиле')}<div class="st-c">${Object.entries(HIDE).map(([k, [n]]) => `<button data-sw="hide.${k}" aria-pressed="${get(`hide.${k}`)}">${n}</button>`).join('')}</div>`,
    start() {
      const list = recipesAll ? RECIPES : RECIPES.slice(0, 6);
      return `${h('С чего начать', 'Нажми, посмотри на окно слева. Любой шаг можно отменить')}
        <div class="st-win">${list.map((x) => `<button data-recipe="${x.id}">${miniWin(recipe(x))}<span>${x.name}</span></button>`).join('')}</div>
        ${recipesAll ? '' : '<button class="st-link" data-act="recipes">Показать остальные</button>'}
        ${h('Варианты', 'Glow меняет твой стиль сам. Закрепи то, что нравится')}
        <div class="st-c st-lock">${Object.entries(LOCKS).map(([k, n]) => `<button data-lock="${k}" aria-pressed="${locks.has(k)}">${locks.has(k) ? I.pin : ''}${n}</button>`).join('')}</div>
        ${vars.length ? `<div class="st-win">${vars.map((v, i) => `<button data-var="${i}">${miniWin(v)}</button>`).join('')}</div>` : ''}
        <button class="st-btn" data-act="vars">${I.shuffle}${vars.length ? 'Другие шесть' : 'Показать шесть вариантов'}</button>
        ${h('Взять из другого стиля', 'Можно взять только часть: например, свет из одного, шрифт из другого')}
        <div class="st-scroll">${Object.keys(STYLES).filter((k) => k !== '__edit').map((k) => `<button data-from="${k}" aria-pressed="${k === grabFrom}">${miniWin(fillMissing(styleToLayers(k, settings), STYLES[k].user ? 'aura' : k))}<span>${esc(STYLES[k].name)}</span></button>`).join('')}</div>
        <div class="st-c">${Object.entries(PARTS).map(([k, n]) => `<button data-part="${k}" aria-pressed="${grabParts.has(k)}">${n}</button>`).join('')}</div>
        <button class="st-btn" data-act="grab" ${grabParts.size ? '' : 'disabled'}>${I.check}Взять из «${esc(STYLES[grabFrom].name)}»</button>`;
    },
    color() {
      const T = st.layers.theme, [hu, sa, li] = hslOf(parseColor(T.bg).hex), k = st.k ?? 0.6;
      const sl = (id, label, v, max, bg, ends) => `<div class="st-f"><div class="st-l"><span>${label}</span></div><div class="st-r"><input type="range" class="st-grad" data-bg="${id}" aria-label="${label}" min="0" max="${max}" step="${max > 1 ? 1 : 0.005}" value="${v}" style="--g: ${bg}"></div>${ends ? `<div class="st-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div>` : ''}</div>`;
      return `${h('Главный цвет', 'Полоска трека, свечение, активный пункт')}
        ${chips('accent.source', 'Откуда брать', { cover: 'Из обложки', fixed: 'Свой', mix: 'Пополам', md3: 'Вся палитра из обложки' })}
        ${st.layers.accent.source === 'cover' ? '' : color('accent.color', 'Цвет', { strip: true })}
        ${color('accent.second', 'Второй цвет', { strip: true, auto: (S.theme && S.theme.second) || '#444444' })}
        ${h('Фон окна', 'Текст, линии и панели подстроятся сами')}
        ${sl('h', 'Оттенок', hu, 359, 'linear-gradient(90deg, #f55, #fb5, #df5, #5f6, #5fe, #5af, #75f, #e5f, #f55)')}
        ${sl('s', 'Насыщенность цвета', sa, 0.8, `linear-gradient(90deg, ${hslToHex(hu, 0, Math.max(0.2, li))}, ${hslToHex(hu, 0.8, Math.max(0.2, li))})`)}
        ${sl('l', 'Светлота', li, 1, `linear-gradient(90deg, #000, ${hslToHex(hu, sa, 0.5)}, #fff)`, ['ночь', 'день'])}
        ${sl('k', 'Контраст текста', k, 1, 'linear-gradient(90deg, #56585e, #f1f1ef)', ['мягкий', 'резкий'])}
        ${tiles('accent.btn', 'Главная кнопка', 4)}
        ${deep(`${h('Каждый цвет отдельно')}${color('theme.bg')}${color('theme.text')}${color('theme.muted')}${color('theme.surface', undefined, { alpha: true })}${color('theme.strong', undefined, { alpha: true })}${color('theme.line', undefined, { alpha: true })}${flag('theme.light')}`)}`;
    },
    light() {
      const L = st.layers.light, n = lampN;
      return `${h('Лампы', 'Перетащи лампу туда, откуда должен светить свет')}
        <div class="st-pad" id="st-pad" style="background: ${padBg()}"><span class="pad-s"></span><span class="pad-b"></span>${[1, 2].map((i) => `<button class="lamp" data-lamp="${i}" aria-pressed="${i === n}" aria-label="Лампа ${i}" style="left: ${cl(L[`x${i}`])}%; top: ${cl(L[`y${i}`])}%; --c: ${lampHex(i)}; opacity: ${L[`p${i}`] ? 1 : 0.55}">${i}</button>`).join('')}</div>
        <div class="st-seg">${[1, 2].map((i) => `<button data-lampn="${i}" aria-pressed="${i === n}">Лампа ${i}${L[`p${i}`] ? '' : ' · выключена'}</button>`).join('')}</div>
        ${range(`light.p${n}`, 'Яркость')}${range(`light.s${n}`, 'Размер пятна', ['точка', 'всё окно'])}${chips(`light.c${n}`, 'Цвет лампы')}${L[`c${n}`] === 'own' ? color(`light.k${n}`, 'Свой цвет лампы', { strip: true }) : ''}
        <button class="st-btn" data-ob="add" data-v="glow" data-go="1">${I.plus}Ещё лампа отдельным слоем</button>
        ${chips('light.re', 'Лампы отвечают на музыку')}${L.re === 'none' ? '' : range('light.ra', 'Сила')}
        ${h('Полосы от жалюзи', 'Свет первой лампы проходит через щели')}
        ${range('light.bp', 'Яркость')}${L.bp > 0 || more ? `${range('light.ba', 'Наклон')}${range('light.bw', 'Ширина', ['узкие', 'широкие'])}` : ''}${deep(range('light.bs', 'Мягкость краёв'))}
        ${h('Контровой свет', 'Тонкая светлая кромка на панелях')}
        ${tiles('light.rim', 'Откуда', 6)}${L.rim !== 'none' || more ? range('light.rp', 'Яркость') : ''}${deep(range('light.rw', 'Толщина'))}
        ${h('Свечение')}${range('effects.glow', 'Вокруг обложки и кнопок')}${range('light.edge')}${range('light.txt', 'Буквы, как вывеска')}${range('light.line', 'Полоска трека')}
        ${h('Воздух')}${range('air.haze')}${range('air.wet', 'Мокрый асфальт', ['сухо', 'ливень'])}${range('air.vig')}${range('air.grain')}${deep(range('air.scan'))}`;
    },
    back() {
      const id = st.layers.live.id, kn = KNOBS[id] || [];
      return `${h('Живая картина', 'Движется под музыку, цвет берёт из стиля')}
        ${row('live.id', 'Картина', `<div class="st-m" role="radiogroup" aria-label="Картина">${Object.entries(LIVE).map(([k, n]) => `<button role="radio" aria-checked="${k === id}" data-t="live.id" data-v="${k}"><i style="background: ${k === 'none' ? '#2a2c31' : PICTURES[k].preview}"></i><span>${n}</span></button>`).join('')}</div>`)}
        ${kn.map(([n], i) => range(`live.${'abc'[i]}`, n)).join('')}${id !== 'none' ? range('live.veil') + range('live.veiln') : ''}
        ${id === 'none' ? `${h('Простой фон')}${chips('effects.fx', 'Рисунок')}${chips('effects.art', 'Обложка за окном')}` : ''}
        ${h('Своё', 'Это слои: их можно двигать и смешивать')}<div class="st-c">${['img', 'grad', 'pat', 'cover', 'spec'].map((k) => `<button data-ob="add" data-v="${k}" data-go="1">${I.plus}${TYPES[k].name}</button>`).join('')}</div>`;
    },
    mat() {
      const M = st.layers.mat;
      return `${h('Из чего сделаны панели')}
        ${row('mat.kind', 'Материал', `<div class="st-m" role="radiogroup" aria-label="Материал">${Object.entries(def('mat.kind')[3]).map(([k, n]) => `<button role="radio" aria-checked="${k === M.kind}" data-t="mat.kind" data-v="${k}"><i style="${MATS[k]}"></i><span>${n}</span></button>`).join('')}</div>`)}
        ${M.kind === 'none' ? '' : range('mat.p', 'Заметность')}${range('mat.depth', 'Глубина теней', ['плоско', 'объёмно'])}
        ${deep(`${h('Наборы из прежнего редактора')}${flag('effects.neon')}${flag('effects.borders')}${flag('effects.blur')}${flag('effects.paper')}${flag('effects.holo')}`)}`;
    },
    form() {
      return `${h('Скругления')}${range('shape.radius', 'Карточки и кнопки', ['острые', 'круглые'])}${range('shape.cover', 'Обложки', ['острые', 'круглые'])}
        <div class="st-c">${Object.entries(P_SHAPE).filter(([k]) => ['swiss', 'noir', 'nordic', 'aura', 'pill'].includes(k)).map(([k, [, v]]) => `<button data-shape="${k}"><i class="cor" style="border-top-left-radius: ${v.radius * 0.6}px"></i>${{ swiss: 'Квадрат', noir: 'Острые', nordic: 'Ровные', aura: 'Мягкие', pill: 'Пилюли' }[k]}</button>`).join('')}</div>
        ${tiles('look.play', 'Кнопка «Играть»')}${tiles('look.bar', 'Панель плеера')}${deep(chips('shape.kit', 'Переключатели и ползунки'))}`;
    },
    type() {
      const v = get('type.font');
      return `${h('Заголовки')}
        ${row('type.font', 'Шрифт', `<div class="st-fonts" role="radiogroup" aria-label="Шрифт">${Object.entries(FONTS).map(([k, n]) => `<button role="radio" aria-checked="${k === v}" data-t="type.font" data-v="${k}" title="${esc(n)}" style="font-family: ${FONT_STACKS[k].replaceAll('"', "'")}">Ночь<small>${esc(n.replace(/ \(.*/, ''))}</small></button>`).join('')}</div>`)}
        ${range('type.size', 'Размер')}${range('type.weight', 'Жирность', ['тонкий', 'жирный'])}${range('type.track')}${flag('type.upper')}
        ${h('Обычный текст', 'Строки, меню, подписи')}${chips('type.body', 'Шрифт', { system: 'Системный', inter: 'Inter', helvetica: 'Helvetica', bahnschrift: 'Bahnschrift', georgia: 'Georgia', mono: 'Моно', spacemono: 'Space Mono', own: 'Свой' })}
        ${h('По ролям', 'У каждого вида текста может быть свой шрифт')}${pick('text.title')}${range('text.tw')}${pick('text.num')}${pick('text.lyr')}${range('text.ls')}
        ${h('Свой шрифт', get('text.own') ? 'Загружен. Выбери «Свой файл» в любом списке шрифтов' : 'Файл .ttf, .otf или .woff2 до 2 МБ')}${file('text.own', get('text.own') ? 'Заменить файл' : 'Выбрать файл шрифта', '.ttf,.otf,.woff,.woff2')}`;
    },
    lists: () => `${h('Треки')}${tiles('look.rows', 'Строки', 4)}${h('Альбомы и исполнители')}${tiles('look.lib', 'Как лежат', 3)}`,
    player() {
      const P = st.layers.player;
      return `${h('Экран плеера', 'Раньше это был Design Lab')}${tiles('look.layout', 'Расположение')}${tiles('now.side', 'Рядом с обложкой', 4)}
        ${h('Обложка')}${tiles('look.cover', 'Форма', 4)}${range('now.size', 'Размер')}${tiles('now.frame', 'Рамка', 4)}
        ${h('Полоска трека')}${tiles('now.pr', 'Вид')}${range('now.thick', 'Толщина')}${chips('now.knob')}
        ${h('Название и кнопки')}${range('now.ts')}${range('now.psize')}${tiles('now.card', 'Подложка под названием', 4)}
        ${h('Фон плеера', 'Своя картинка на весь экран плеера')}${(() => {
          const o = objOf(st.layers, 'nowbg');
          return o && o.img ? `<div class="st-shot" style="background-image: url('${asset(o.img)}')"></div><div class="st-two">${file('objs.nowbg.img', 'Заменить', 'image/*')}<button class="st-btn" data-act="nobg">${I.trash}Убрать</button></div>
            ${['dk', 'b', 'st', 'o', 'zm', 'x', 'y'].map((k) => any(`objs.nowbg.${k}`)).join('')}${chips('objs.nowbg.re', 'Отвечает на музыку')}${o.re === 'none' ? '' : (o.re === 'mouse' ? '' : any('objs.nowbg.rt')) + any('objs.nowbg.ra')}` : file('objs.nowbg.img', 'Поставить своё изображение', 'image/*');
        })()}${chips('player.backdrop', 'Рисунок')}${flag('player.particles')}${P.particles ? chips('player.particle') : ''}${deep(chips('player.scene'))}`;
    },
    move: () => `${h('Отклик')}${tiles('move.hover', 'Альбом под курсором', 4)}${h('Обложка в плеере')}${chips('player.motion', 'Движение')}${h('Вывеска')}${flag('move.flicker', undefined, 'Редко, раз в несколько секунд')}`,
    zones() {
      const z = `z_${zone}`, o = st.layers[z], Z = ZONES[zone], can = (c) => Z.can.includes(c), F = (k, ...x) => any(`${z}.${k}`, ...x), names = Object.entries(ZONES), line = zone === 'line';
      return `${h('Место в окне', 'Дай одному месту свой вид, остальное не изменится')}
        <button class="st-btn" data-act="pick">${I.target}Показать место в окне</button>
        ${['Окно', 'Списки', 'Плеер'].map((g) => `<div class="st-g">${g}</div><div class="st-c">${names.filter(([, v]) => v.at === g).map(([k, v]) => `<button data-zone="${k}" data-hlz="${k}" aria-pressed="${k === zone}">${st.layers[`z_${k}`].own ? '<i class="dot"></i>' : ''}${v.name}</button>`).join('')}</div>`).join('')}
        <div id="st-zone"></div>${h(Z.name)}${flag(`${z}.own`, 'Свой вид', o.own ? '' : 'Сейчас как во всём стиле')}
        ${!o.own ? '' : `<div class="st-c"><button data-act="copyz">${I.copy}Скопировать вид</button>${zcopy ? `<button data-act="pastez">${I.check}Вставить вид «${ZONES[zcopy.from].name}»</button>` : ''}</div>
          ${can('b') ? `${F('fill')}${F('gr')}${o.gr ? F('fill2') + F('ga') : ''}${line ? '' : F('mt') + F('blur')}` : ''}${can('t') ? F('text') : ''}
          ${can('l') || line ? `${F('lw')}${o.lw || line ? F('line') : ''}${o.lw && !line ? F('ls') : ''}` : ''}${can('r') ? F('radius') : ''}${can('g') ? F('glow') : ''}
          ${can('f') ? `${h('Буквы')}${F('font')}${F('fs')}${F('fw')}${F('up')}${F('tr')}` : ''}
          ${can('h') ? `${h('Под курсором')}${F('ho')}${o.ho ? F('hf') + F('ht') + F('hs') : ''}` : ''}
          ${more && !line ? `${h('Ещё')}${F('op')}${can('b') ? F('px') : ''}` : ''}`}`;
    },
    css: () => `${h('Свой CSS', 'Для тех, кто хочет больше. Работает только в этом стиле')}<textarea class="st-css" id="st-css" spellcheck="false" placeholder="body .row { font-size: 15px; }">${esc(st.css)}</textarea>`,
  };

  const cl = (v) => Math.max(3, Math.min(97, v));
  const lampHex = (i) => { const L = st.layers.light, c = L[`c${i}`]; return c === 'accent' ? accent() : c === 'second' ? st.layers.accent.second || (S.theme && S.theme.second) || '#888888' : L[`k${i}`]; };
  const padBg = () => { const L = st.layers.light, a = accent(), b = st.layers.accent.second || (S.theme && S.theme.second) || '#888888'; return [L.bp > 0 && blindsCss(L, a, b, 0.24), lampsCss(L, a, b, '%').replace(/circle (\d+)%/g, (_, s) => `circle ${s * 3.4}px`), parseColor(st.layers.theme.bg).hex].filter(Boolean).join(', '); };

  // ---------- Разметка ----------

  function draw() {
    panel.innerHTML = `<div class="st-head" id="st-head"></div><nav class="st-rail" id="st-rail" aria-label="Разделы"></nav><div class="st-body" id="st-body"></div><div class="st-foot" id="st-foot"></div>`;
    head(); rail(); body(false); foot(); objs.handles();
  }
  function head() {
    const el = document.getElementById('st-head');
    if (!el || !st) return;
    const vw = S.nowOpen ? 'now' : S.view.name;
    if (el.contains(document.activeElement) && document.activeElement.id === 'st-name') { el.querySelector('[data-act=undo]').disabled = hidx <= 0; return; }
    el.innerHTML = `<div class="st-top"><input id="st-name" value="${esc(st.name)}" maxlength="60" spellcheck="false" aria-label="Название стиля">
        <button data-act="undo" title="Отменить (Ctrl+Z)" aria-label="Отменить" ${hidx > 0 ? '' : 'disabled'}><svg viewBox="0 0 24 24"><path d="M8 5 4 9l4 4M4.500 9H14a5.500 5.500 0 0 1 0 11h-3"/></svg></button>
        <button data-act="redo" title="Повторить (Ctrl+Y)" aria-label="Повторить" ${hidx < hist.length - 1 ? '' : 'disabled'}><svg viewBox="0 0 24 24"><path d="m16 5 4 4-4 4M19.500 9H10a5.500 5.500 0 0 0 0 11h3"/></svg></button>
        <button data-act="menu" title="Ещё" aria-label="Ещё">${I.more}</button><button data-act="close" title="Закрыть" aria-label="Закрыть">${I.close}</button></div>
      <div class="st-bar"><div class="st-seg" aria-label="Что видно в окне">${[['tracks', 'Треки'], ['albums', 'Альбомы'], ['now', 'Плеер']].map(([k, n]) => `<button data-view="${k}" aria-pressed="${vw === k}">${n}</button>`).join('')}</div>
        <button class="st-ico" data-act="pick" aria-pressed="${picking}" title="Показать место в окне">${I.target}<span>Указать</span></button><button class="st-ico" id="st-cmp" title="Держи, чтобы увидеть, как было">${I.eye}<span>Было</span></button></div>`;
  }
  function rail() {
    const el = document.getElementById('st-rail');
    if (!el || !st) return;
    const ed = new Set(edits().map(secOfPath));
    el.innerHTML = SECTIONS.filter(([k]) => k !== 'css' || more).map(([k, n, ic]) => `<button data-sec="${k}" aria-current="${k === sec}">${I[ic]}<span>${n}</span>${ed.has(k) ? '<i class="dot" title="Есть правки"></i>' : ''}</button>`).join('');
  }
  function body(keep = true) {
    const el = document.getElementById('st-body');
    if (!el || !st) return;
    const y = keep ? el.scrollTop : 0, sc = keep && el.querySelector('.st-scroll') ? el.querySelector('.st-scroll').scrollLeft : 0, f = keep && document.activeElement;
    const key = f && el.contains(f) ? ['data-t', 'data-sw', 'data-zone', 'data-lock', 'data-part', 'data-act'].filter((a) => f.hasAttribute(a)).map((a) => `[${a}="${CSS.escape(f.getAttribute(a))}"]`).join('') + (f.dataset.v !== undefined ? `[data-v="${CSS.escape(f.dataset.v)}"]` : '') : '';
    el.style.setProperty('--ed-acc', accent());
    el.innerHTML = V[sec]();
    el.scrollTop = y;
    if (sc) el.querySelector('.st-scroll').scrollLeft = sc;
    if (key) el.querySelector(key)?.focus({ preventScroll: true });
  }
  function foot() {
    const el = document.getElementById('st-foot');
    if (!el || !st) return;
    const list = edits();
    if (!list.length) listOpen = false;
    el.innerHTML = `${listOpen ? `<div class="st-list">${list.map((x) => { const [l, k] = x.split('.'); return `<div><button data-goto="${x}"><b>${LAYERS[l] ? LAYERS[l].title : 'Свой CSS'}</b>${l === 'objs' ? objs.nameOf(objOf(st.layers, k) || objOf(base, k)) + (objOf(st.layers, k) ? '' : ' (удалён)') : LAYERS[l] ? def(x)[2] : ''}</button><button class="st-back" data-back="${x}" title="Вернуть как было" aria-label="Вернуть как было">${I.refresh}</button></div>`; }).join('')}</div>` : ''}
      <button class="st-more" role="switch" aria-checked="${more}" data-act="more"><i class="st-sw" aria-checked="${more}"></i>Подробно</button>
      <button class="st-cnt" data-act="list" ${list.length ? '' : 'disabled'} aria-expanded="${listOpen}">${list.length ? `Правок: ${list.length}` : 'Правок нет'}</button><button class="st-save" data-act="save">Сохранить</button>`;
  }

  // ---------- Действия ----------

  const recipe = (x) => { const L = fillMissing(styleToLayers('noir', settings), 'noir'); for (const [l, v] of Object.entries(clone(x.layers))) Object.assign(L[l], v); return L; };

  function take(from, part) {
    const src = fillMissing(from, 'aura');
    for (const l of OF[part] || []) st.layers[l] = clone(src[l]);
    for (const [k, s] of Object.entries(LOOK_OF)) if (s === part) st.layers.look[k] = src.look[k];
  }

  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  function variant() {
    const L = clone(st.layers);
    if (!locks.has('color')) {
      const a0 = L.accent.source === 'cover' ? accent() : L.accent.color, a = hueShift(a0, rnd([-150, -90, -45, -25, 0, 25, 45, 90, 150, 180])), [ah] = hslOf(a), [, s, l] = hslOf(parseColor(L.theme.bg).hex);
      L.accent.color = a; L.accent.source = 'fixed'; L.accent.second = hueShift(a, rnd([-130, -60, 40, 90, 170])); L.accent.btn = rnd(['accent', 'outline', 'text']);
      L.theme = deriveTheme(hslToHex((ah + rnd([0, 0, 30, 180]) + 360) % 360, Math.min(0.5, Math.max(0.12, s)), Math.min(0.96, l)), 0.65);
    }
    if (!locks.has('light')) {
      Object.assign(L.light, { p1: rnd([0.35, 0.5, 0.7]), x1: rnd([4, 20, 50, 80, 97]), y1: rnd([-5, 10, 40]), s1: rnd([45, 60, 80]), p2: rnd([0, 0.3, 0.5]), x2: rnd([5, 35, 70, 95]), y2: rnd([80, 100]), s2: rnd([35, 55]), bp: rnd([0, 0, 0.3, 0.5]), ba: rnd([-24, -12, 14, 28]), rim: rnd(['none', 'top', 'top', 'all']), txt: rnd([0, 0, 0.4]) });
      Object.assign(L.air, { haze: rnd([0, 0.4, 0.7]), wet: rnd([0, 0, 0.7]), vig: rnd([0.2, 0.5]), grain: rnd([0, 0.3]) });
    }
    if (!locks.has('form')) { const q = rnd([0, 3, 8, 14, 22]); L.shape.radius = q; L.shape.cover = Math.round(q * rnd([0.6, 1, 1.3])); L.look.play = rnd(['circle', 'ring', 'square', 'squircle']); L.look.bar = rnd(['full', 'float', 'flat']); }
    if (!locks.has('type')) Object.assign(L.type, rnd([{ font: 'bahnschrift', weight: 700, upper: true, track: 0.04 }, { font: 'inter', weight: 600, upper: false, track: -0.02 }, { font: 'cormorant', weight: 600, upper: false, track: 0 }, { font: 'playfair', weight: 700, upper: false, track: -0.01 }, { font: 'bebas', weight: 400, upper: true, track: 0.03 }, { font: 'spacemono', weight: 700, upper: false, track: -0.03 }, { font: 'unbounded', weight: 600, upper: false, track: -0.02 }]));
    if (!locks.has('mat')) L.mat = { kind: rnd(['none', 'matte', 'glass', 'metal', 'lacquer', 'fabric']), p: 0.5, depth: rnd([0, 0.4]) };
    if (!locks.has('back')) { L.live = { ...KIT0.live, id: rnd(['none', 'none', 'nocturne', 'fluted', 'orbit', 'horizon', 'tide', 'afterglow', 'asphalt', 'jalousie']) }; if (L.live.id !== 'none' && !locks.has('light')) Object.assign(L.light, { p1: 0, p2: 0, bp: 0 }); }
    return L;
  }

  function show(v) {
    if (v === 'now') { if (!S.nowOpen) openNow(); } else if (S.nowOpen || S.view.name !== v) go(v);
    clearTimeout(showT); showT = setTimeout(() => { head(); objs.handles(); }, 60);
  }
  function goSec(id, path = null) {
    sec = id; objs.handles();
    if (id === 'find') requestAnimationFrame(() => document.getElementById('st-find')?.focus());
    if (id === 'player') show('now'); else if (id === 'lists' && path !== 'look.rows') show('albums');
    rail(); body(false);
    if (path) requestAnimationFrame(() => { const el = panel.querySelector(`[data-hl="${path}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); } });
  }

  function ownZone(id) {
    const z = st.layers[`z_${id}`], T = S.theme || st.layers.theme, el = document.querySelector(ZONES[id].hit), cs = el && getComputedStyle(el);
    if (z.own) return;
    const hex = (c) => { const q = parseColor(c); return toColor(q.hex, q.a); };
    Object.assign(z, { own: true, fill: id === 'line' ? accent() : ['side', 'row', 'nav', 'lhead', 'tag', 'ctl'].includes(id) ? '#00000000' : id === 'play' ? hex(cs && !cs.backgroundColor.startsWith('color') ? cs.backgroundColor : T.btn) : hex(id === 'bar' ? T.strong : T.surface), text: parseColor(cs && !cs.color.startsWith('color') ? cs.color : T.text).hex, line: id === 'line' ? '#ffffff20' : accent(), lw: 0, fill2: '#00000000', hf: toColor(accent(), 0.2), ht: T.text.startsWith('#') ? T.text : '#ffffff', radius: cs ? Math.min(60, Math.round(parseFloat(cs.borderTopLeftRadius) || 0)) : 12, glow: 0 });
  }

  // ---------- Показать место в окне ----------

  const boxes = document.createElement('div');
  boxes.className = 'st-boxes';
  document.body.appendChild(boxes);
  function mark(selector, label = '', one = null) {
    if (!selector && !one) { boxes.innerHTML = ''; return; }
    const lim = document.documentElement.clientWidth - (innerWidth > 900 ? panel.offsetWidth : 0), els = one ? [one] : [...document.querySelectorAll(selector)];
    const root = S.nowOpen ? '#now' : '#app';
    boxes.innerHTML = els.filter((e) => e.closest(root)).map((e) => e.getBoundingClientRect()).filter((q) => q.width > 4 && q.bottom > 0 && q.top < innerHeight && q.left < lim).slice(0, 24)
      .map((q, i) => `<i style="left: ${q.left}px; top: ${q.top}px; width: ${Math.min(q.width, lim - q.left)}px; height: ${q.height}px">${label && !i ? `<b class="${q.top < 40 ? 'in' : ''}">${label}</b>` : ''}</i>`).join('');
  }
  const ORDER = ['play', 'ctl', 'line', 'btn', 'tag', 'rcov', 'top', 'cov', 'title', 'art', 'lyron', 'lyr', 'head', 'sub', 'rowon', 'row', 'lhead', 'card', 'bar', 'navon', 'nav', 'side'];
  function under(e) {
    const els = document.elementsFromPoint(e.clientX, e.clientY).filter((x) => !boxes.contains(x));
    if (!els.length || panel.contains(els[0])) return null;
    for (const id of ORDER) for (const x of els) { const m = x.closest(ZONES[id].hit); if (m) return [id, m]; }
    return ['win', document.querySelector(S.nowOpen ? '#now' : '#content')];
  }
  function setPick(on) {
    picking = on; document.body.classList.toggle('st-picking', on);
    if (!on) mark(null); else toast('Наведи на место в окне и нажми', 2200);
    if (st) head();
  }
  document.addEventListener('pointermove', (e) => { if (!picking) return; const u = under(e); if (u) mark(null, u[0] === 'win' ? 'Фон окна' : ZONES[u[0]].name, u[1]); else mark(null); }, true);
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu']) {
    document.addEventListener(type, (e) => {
      if (!picking || panel.contains(e.target)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (type !== 'click') return;
      const u = under(e);
      setPick(false);
      if (!u) return;
      if (u[0] === 'win') { goSec('color'); return; }
      zone = u[0]; goSec('zones'); toZone();
    }, true);
  }

  // ---------- События панели ----------

  const mine = (fn) => (e) => { if (st) fn(e, e.target); };
  panel.addEventListener('input', mine((e, t) => {
    const d = t.dataset;
    if (t.id === 'st-name') { st.name = t.value; changed(false); return; }
    if (t.id === 'st-css') { st.css = t.value; changed(false); return; }
    if (t.id === 'st-find') { query = t.value; document.getElementById('st-found').innerHTML = found(); return; }
    if (d.txt) { put(d.txt, t.value); changed(false); return; }
    if (d.r) {
      const f = def(d.r), v = parseFloat(t.value);
      put(d.r, least(d.r) && v < least(d.r) ? 0 : v); t.style.setProperty('--v', `${share(d.r, f, v)}%`); t.nextElementSibling.value = show1(d.r, f, get(d.r));
      if (sec === 'light') document.getElementById('st-pad').style.background = padBg();
      changed(false);
    } else if (d.col) { put(d.col, toColor(t.value, d.col.includes('theme') || d.col.startsWith('z_') ? parseColor(get(d.col)).a || 1 : 1)); if (d.col === 'theme.bg') st.layers.theme = deriveTheme(t.value, st.k); t.parentElement.style.setProperty('--c', t.value); changed(false); }
    else if (d.al) { put(d.al, toColor(parseColor(get(d.al)).hex, t.value / 100)); t.style.setProperty('--v', `${t.value}%`); t.nextElementSibling.textContent = `${t.value}%`; changed(false); }
    else if (d.bg) {
      const val = Object.fromEntries([...panel.querySelectorAll('[data-bg]')].map((x) => [x.dataset.bg, +x.value]));
      st.k = val.k; st.layers.theme = deriveTheme(hslToHex(val.h, val.s, val.l), val.k); changed(false);
    }
  }));
  panel.addEventListener('change', mine((e, t) => {
    if (t.dataset.hex) { const v = t.value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{6}$/i.test(v)) { if (t.dataset.hex === 'theme.bg') st.layers.theme = deriveTheme(v, st.k); else put(t.dataset.hex, v.toLowerCase()); changed(); } else body(); return; }
    if (t.dataset.sel) { put(t.dataset.sel, t.value); changed(); return; }
    if (t.dataset.file) { takeFile(t); return; }
    if (t.dataset.n) {
      const p = t.dataset.n, f = def(p), q = fmt(f, f[4]).endsWith('%') && f[6] !== '%' ? 100 : 1, v = parseFloat(t.value.replace(',', '.').replace('−', '-')) / q;
      if (Number.isFinite(v)) { put(p, least(p) && v < least(p) ? 0 : Math.max(f[3], Math.min(f[4], v))); changed(); } else if (least(p) && t.value.trim()) { put(p, 0); changed(); } else body();
      return;
    }
    if (sec !== 'find' && (t.type === 'range' || t.type === 'color')) body();
  }));
  panel.addEventListener('focusin', (e) => { if (e.target.matches('.st-num')) e.target.select(); });
  async function takeFile(t) {
    const f = t.files[0], path = t.dataset.file, bg = path === 'objs.nowbg.img';
    t.value = '';
    if (!f || !st) return;
    let data = '';
    try {
      if (path === 'text.own') {
        const ext = (f.name.match(/\.(ttf|otf|woff2?)$/i) || [])[1];
        if (!ext || f.size > 2.1e6) { toast('Нужен файл .ttf, .otf или .woff2 до 2 МБ'); return; }
        const raw = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
        data = `data:font/${ext.toLowerCase()};base64,${raw.split(',')[1]}`;
      } else {
        const im = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        data = c.toDataURL('image/webp', 0.84);
        if (st) { const o = objOf(st.layers, path.split('.')[1]); if (o && !o.img && !bg) { o.r = Math.max(0.05, Math.min(4, Math.round((c.height / c.width) * 200) / 200)); o.q = 0; } }
      }
    } catch (e) { console.warn(e); toast('Этот файл не открылся'); return; }
    const id = addAsset(data);
    if (!id) { toast('Файл слишком большой: место для стилей кончилось'); return; }
    if (!st) return;
    // Фон плеера лежит в самом низу стопки слоёв, чтобы свет и фигуры остались видны.
    if (bg && !objOf(st.layers, 'nowbg')) st.layers.objs.list.unshift({ ...newObj('img', 'nowbg'), w: 'now', o: 1, dk: 0.45 });
    put(path, id);
    if (bg) objOf(st.layers, 'nowbg').on = true;
    if (path === 'text.own') { st.layers.type.font = 'own'; toast('Шрифт загружен и поставлен в заголовки'); }
    changed();
  }
  panel.addEventListener('dblclick', mine((e, t) => { if (t.dataset.r) { put(t.dataset.r, was(t.dataset.r)); changed(); } }));
  panel.addEventListener('click', mine((e, t0) => {
    const t = t0.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.ob) { objs.act(d.ob, d.v); if (d.go) goSec('objs'); }
    else if (d.gozone) { zone = d.gozone; goSec('zones'); showZone(); toZone(); }
    else if (d.sec) goSec(d.sec);
    else if (d.t) { put(d.t, d.v); if (d.t === 'live.id') { put('live.veil', veilFor(d.v)); put('live.veiln', veilFor(d.v, true)); (KNOBS[d.v] || []).forEach(([, v], i) => put(`live.${'abc'[i]}`, v)); } changed(); if (d.t.startsWith('look.rows')) show('tracks'); }
    else if (d.sw) { if (/^z_.*own$/.test(d.sw) && !get(d.sw)) ownZone(d.sw.split('.')[0].slice(2)); else put(d.sw, !get(d.sw)); changed(); }
    else if (d.use) { put(d.use, d.v); changed(); }
    else if (d.back) { if (d.back === 'css.css') st.css = st.css0; else if (/^objs\.\w+$/.test(d.back)) { const id = d.back.slice(5), old = objOf(base, id), l = st.layers.objs.list, i = l.findIndex((o) => o.id === id); if (i < 0) l.push(clone(old)); else if (old) l[i] = clone(old); else l.splice(i, 1); } else if (/^z_.*own$/.test(d.back)) { const l = d.back.split('.')[0]; st.layers[l] = clone(base[l]); } else put(d.back, clone(was(d.back))); changed(); foot(); }
    else if (d.fix) { const bg = parseColor(st.layers.theme.bg).hex, ink = st.layers.theme.light ? '#000000' : '#ffffff'; let c = parseColor(get(d.fix)).hex; for (let i = 0; i < 40 && contrast(c, bg) < 4.6; i++) c = mix(c, ink, 0.08); put(d.fix, c); changed(); }
    else if (d.view) show(d.view);
    else if (d.recipe) { const x = RECIPES.find((q) => q.id === d.recipe); { const keep = st.layers.objs; st.layers = recipe(x); if (!x.layers.objs) st.layers.objs = keep; } changed(); }
    else if (d.var) { st.layers = clone(vars[d.var]); changed(); }
    else if (d.lock) { locks.has(d.lock) ? locks.delete(d.lock) : locks.add(d.lock); body(); }
    else if (d.from) { grabFrom = d.from; body(); }
    else if (d.part) { grabParts.has(d.part) ? grabParts.delete(d.part) : grabParts.add(d.part); body(); }
    else if (d.zone) { zone = d.zone; showZone(); body(); toZone(); }
    else if (d.lampn) { lampN = +d.lampn; body(); }
    else if (d.shape) { Object.assign(st.layers.shape, { radius: P_SHAPE[d.shape][1].radius, cover: P_SHAPE[d.shape][1].cover }); changed(); }
    else if (d.goto) { listOpen = false; foot(); const z = d.goto.startsWith('z_'); if (d.goto.startsWith('objs.')) { objs.select(objOf(st.layers, d.goto.slice(5)) ? d.goto.slice(5) : null); goSec('objs'); return; } if (z) zone = d.goto.split('.')[0].slice(2); goSec(secOfPath(d.goto), z ? null : d.goto); }
    else if (d.act) ({
      undo, redo, save, close: () => close(), pick: () => setPick(!picking),
      more() { more = !more; lsSet('glow.studioMore', more); if (!more && sec === 'css') sec = 'start'; rail(); body(); foot(); },
      list() { listOpen = !listOpen; foot(); }, recipes() { recipesAll = true; body(); }, vars() { vars = Array.from({ length: 6 }, variant); body(); },
      grab() { const src = styleToLayers(grabFrom, settings); for (const x of grabParts) take(clone(src), x); changed(); toast(`Взято из «${STYLES[grabFrom].name}»`); },
      nobg() { const l = st.layers.objs.list; l.splice(l.findIndex((o) => o.id === 'nowbg'), 1); changed(); },
      menu() { menu(); }, copyz() { zcopy = { from: zone, look: clone(st.layers[`z_${zone}`]) }; toast('Вид скопирован. Выбери другое место и вставь'); body(); },
      pastez() { st.layers[`z_${zone}`] = clone(zcopy.look); changed(); },
    })[d.act]?.();
  }));

  const toZone = () => panel.querySelector('#st-zone')?.scrollIntoView({ block: 'start' });
  /** Открыть ту часть Glow, где это место видно. */
  function showZone() {
    if (['cov', 'title', 'art', 'lyr', 'lyron'].includes(zone)) show('now'); else if (zone === 'card') show('albums');
    else if (['row', 'rowon', 'rcov', 'sub', 'lhead', 'tag'].includes(zone)) show('tracks'); else if (S.nowOpen && !['play', 'ctl', 'line'].includes(zone)) show('tracks');
  }

  function menu() {
    const it = st.targetId ? loadCustom().find((c) => c.id === st.targetId) : null, vs = (it && it.versions) || [];
    const m = openModal(`<div class="modal-head"><div class="heading">${esc(st.name)}</div><button class="icon-btn" data-close>${I.close}</button></div>
      <div class="actions"><button class="btn" data-m="reset">${I.refresh}Сбросить все правки</button><button class="btn" data-m="export">${I.folder}Сохранить в файл</button></div>
      <div class="body-strong" style="margin: 18px 0 6px">Прежние версии</div>${vs.length ? vs.map((v, i) => `<div class="ver-row"><div><div class="body-strong">${esc(v.name)}</div><div class="caption">${new Date(v.at).toLocaleString(LOCALE)}</div></div><button class="btn" data-m="ver" data-i="${i}">Открыть</button></div>`).join('') : '<div class="muted">Появятся после второго сохранения стиля.</div>'}`);
    m.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      m.close();
      if (b.dataset.m === 'reset') { st.layers = clone(base); st.css = st.css0; changed(); } else if (b.dataset.m === 'ver') { const v = vs[+b.dataset.i]; st.layers = fillMissing(clone(v.layers), st.base); st.css = v.css; changed(); } else ctx.invoke('save_theme', { name: `${st.name}.glowtheme`, content: exportData(st) }).then((ok) => ok && toast('Стиль сохранён в файл'));
    });
  }

  // Лампа ездит по площадке мышью и стрелками.
  function moveLamp(e) {
    const q = document.getElementById('st-pad').getBoundingClientRect(), L = st.layers.light;
    L[`x${lampN}`] = Math.round(Math.max(0, Math.min(100, ((e.clientX - q.left) / q.width) * 100))); L[`y${lampN}`] = Math.round(Math.max(0, Math.min(100, ((e.clientY - q.top) / q.height) * 100)));
    lampAt();
  }
  function lampAt() {
    const L = st.layers.light, pad = document.getElementById('st-pad'), b = pad.querySelector(`[data-lamp="${lampN}"]`);
    if (!L[`p${lampN}`]) L[`p${lampN}`] = 0.5;
    b.style.left = `${cl(L[`x${lampN}`])}%`; b.style.top = `${cl(L[`y${lampN}`])}%`; b.style.opacity = 1; pad.style.background = padBg();
    changed(false);
  }
  panel.addEventListener('pointerdown', mine((e, t) => {
    if (t.closest('#st-cmp')) { comparing = true; apply(); return; }
    const pad = t.closest('#st-pad');
    if (!pad) return;
    const l = t.closest('[data-lamp]');
    if (l) { lampN = +l.dataset.lamp; for (const x of pad.querySelectorAll('[data-lamp]')) x.setAttribute('aria-pressed', x === l); }
    e.preventDefault(); pad.setPointerCapture(e.pointerId); moveLamp(e);
    const mv = (ev) => moveLamp(ev), up = () => { pad.removeEventListener('pointermove', mv); pad.removeEventListener('pointerup', up); pad.removeEventListener('pointercancel', up); if (st) body(); };
    pad.addEventListener('pointermove', mv); pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  }));
  for (const x of ['pointerup', 'pointercancel', 'blur']) addEventListener(x, () => { if (comparing) { comparing = false; apply(); } });
  panel.addEventListener('keydown', mine((e, t) => {
    if (t.id === 'st-cmp' && (e.key === ' ' || e.key === 'Enter') && !comparing) { e.preventDefault(); comparing = true; apply(); return; }
    const k = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key];
    if (k && t.dataset.lamp) { e.preventDefault(); lampN = +t.dataset.lamp; const L = st.layers.light; L[`x${lampN}`] = Math.max(0, Math.min(100, L[`x${lampN}`] + k[0])); L[`y${lampN}`] = Math.max(0, Math.min(100, L[`y${lampN}`] + k[1])); lampAt(); }
    if (!e.ctrlKey) e.stopPropagation();
  }));
  panel.addEventListener('keyup', () => { if (comparing) { comparing = false; apply(); } });
  panel.addEventListener('pointerover', mine((e, t) => {
    if (picking) return;
    const z = t.closest('[data-hlz]'), f = t.closest('[data-hl]');
    if (e.buttons) return;
    if (z) mark(ZONES[z.dataset.hlz].hit); else if (f && t.closest('.st-l')) { const q = f.dataset.hl; mark(q.startsWith('z_') ? ZONES[q.split('.')[0].slice(2)].hit : HL[q] || null); } else mark(null);
  }));
  panel.addEventListener('pointerleave', () => { if (!picking) mark(null); });

  document.addEventListener('keydown', (e) => {
    if (!st) return;
    if (e.key === 'Escape' && picking) { e.preventDefault(); e.stopImmediatePropagation(); setPick(false); return; }
    if (!e.ctrlKey || e.target.matches('input:not([type]), input[type="text"], textarea')) return;
    const k = e.code, run = k === 'KeyZ' ? (e.shiftKey ? redo : undo) : k === 'KeyY' ? redo : k === 'KeyS' ? save : null;
    if (run) { e.preventDefault(); e.stopImmediatePropagation(); run(); }
  }, true);

  return { open, close, get active() { return !!st; }, get prevStyle() { return prevStyle; }, onTrack: readCover, onView: () => { if (st) head(); } };
}
