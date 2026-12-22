// Glow для ПК — Design Lab (1.19).
// 1) Конструктор экрана плеера ПК: правится прямо на живом плеере (панель справа), пресеты,
//    облик любого стиля как отправная точка, файл .glowplayer (общий с телефоном).
// 2) Тема телефона: .glowtheme v3 с предпросмотром экрана телефона; сохраняется в файл
//    или отдаётся телефону по синхронизации (GET /glow/v1/theme).

import { I } from './icons.js';
import { promptModal } from './dialogs.js';
import { openNow } from './player.js';
import { FONT_TO_PC, builtinPresets, normalizePlayer, playerFromStyle, visualFromPlayer } from './playerlook.js';
import { FONT_STACKS } from './theme.js';
import { S, saveSettings, settings } from './state.js';
import { applyVisualSettings, refreshTheme, viewHead } from './ui.js';
import { $, esc, invoke, toast } from './util.js';

// ================= Подписи =================

const L = {
  cs: { SQUARE: 'Квадрат', ROUNDED: 'Скруглённая', CIRCLE: 'Круг', VINYL: 'Пластинка', EARS: 'С ушками', BLOB: 'Капля', ARCH: 'Арка', HEX: 'Шестиугольник', SQUIRCLE: 'Суперэллипс' },
  pr: { LINE: 'Линия', WAVE: 'Волна', DOTS: 'Точки', PAW: 'Лапки', SYMBOL: 'Свой символ', BAR: 'Толстая', SEGMENTS: 'Сегменты', GLOW: 'Светящаяся', BLOCKS: 'Точечный дисплей' },
  side: { SHUFFLE: 'Перемешать', REPEAT: 'Повтор', LIKE: 'Избранное', QUEUE: 'Очередь', LYRICS: 'Текст', NONE: 'Ничего' },
  pbg: { STYLE: 'Как в стиле', BLUR: 'Размытая обложка', GRADIENT: 'Градиент', LIGHTS: 'Световые пятна', WAVES: 'Волны', PARTICLES: 'Частицы' },
  aa: { OFF: 'Без перехода', FADE: 'Растворение', SLIDE: 'Сдвиг', DEPTH: 'Глубина' },
  align: { START: 'Слева', CENTER: 'По центру', END: 'Справа' },
  frame: { NONE: 'Без рамки', GLOW: 'Свечение', SHADOW: 'Тень', BORDER: 'Обводка', GLASS: 'Стеклянная', DOTS: 'Кольцо точек', DOUBLE: 'Двойная («картина»)' },
  motion: { NONE: 'Неподвижна', BREATHE: 'Дыхание', BEAT: 'В такт', TILT: 'Наклон', ROTATE: 'Вращение (круг, пластинка)' },
  knob: { NONE: 'Без бегунка', DOT: 'Точка', RING: 'Кольцо', BAR: 'Черта' },
  play: { CIRCLE: 'Круг', PILL: 'Таблетка', RING: 'Кольцо', SQUARE: 'Квадрат', ORB: 'Стеклянный шар', BLOB: 'Капля', PLAIN: 'Только значок' },
  arrange: { SPREAD: 'По всей ширине', CENTER: 'Кучно по центру', COMPACT: 'Без боковых' },
  font: { STYLE: 'Как в стиле', SYSTEM: 'Системный', SERIF: 'С засечками', MONO: 'Моноширинный', CONDENSED: 'Узкий', PIXEL: 'Пиксельный (Press Start 2P)', UNBOUNDED: 'Unbounded', PACIFICO: 'Pacifico (рукописный)', CORMORANT: 'Cormorant', INTER: 'Inter', ORBITRON: 'Orbitron', FRAUNCES: 'Fraunces', BEBAS: 'Bebas Neue', SPACE_MONO: 'Space Mono', PLAYFAIR: 'Playfair Display', BUNGEE: 'Bungee', CAVEAT: 'Caveat (рукописный)' },
  weight: { REGULAR: 'Обычный', BOLD: 'Жирный', BLACK: 'Очень жирный' },
  card: { NONE: 'Нет', GLASS: 'Стекло', SOLID: 'Плотное', OUTLINE: 'Обводка' },
  layout: { '': 'Как в стиле', split: 'Разделённый', center: 'По центру', stage: 'Сцена', cinema: 'Кинотеатр', magazine: 'Журнал', deck: 'Колода' },
  cover: { '': 'По форме', soft: 'Мягкая', circle: 'Круг', squircle: 'Суперэллипс', tilt: 'Наклон', stack: 'Стопка', frame: 'Рамка', polaroid: 'Полароид', reflect: 'Отражение', backing: 'Подложка', neon: 'Неон', gem: 'Огранка', arch: 'Арка', flower: 'Цветок', cookie: 'Печенье', leaf: 'Лист' },
  pcplay: { '': 'Как кнопка «Играть»', circle: 'Круг', squircle: 'Суперэллипс', ring: 'Кольцо', square: 'Квадрат', fab: 'Плавающая', hex: 'Шестиугольник', pill: 'Таблетка', orb: 'Стеклянный шар', plain: 'Только значок' },
  pcside: { AUTO: 'Как выбрано (текст или очередь)', LYRICS: 'Текст песни', QUEUE: 'Очередь', NONE: 'Ничего — плеер по центру' },
  textAlign: { CENTER: 'По центру', START: 'Слева' },
  blocks: { COVER: 'Обложка', TITLE: 'Название и исполнитель', WAVE: 'Волна (телефон)', PROGRESS: 'Полоска трека', CONTROLS: 'Кнопки', LINKS: 'Оценка и избранное', TECH: 'Формат и битрейт', NEXT: 'Следующий трек (телефон)' },
};

// Стили телефона (base в .glowtheme).
const ANDROID_STYLES = {
  AURA: 'Aura', DYNAMIC: 'Dynamic', PREMIUM: 'Premium', LIGHT: 'Light', SWISS: 'Swiss', GLASS: 'Glass', HOLO: 'Holo',
  MATERIAL_GLASS: 'Material Glass', MATERIAL_YOU: 'Material You', MONET_LIGHT: 'Monet Light', IMMERSIVE: 'Immersive',
  ORGANIC: 'Organic', BRUTALIST: 'Brutalist', CHAMPAGNE: 'Champagne', GALLERY: 'Gallery', MOON_CAT: 'Moon Cat',
};
const PH = {
  font: { SYSTEM: 'Системный', SERIF: 'С засечками', MONO: 'Моноширинный', CONDENSED: 'Узкий', PIXEL: 'Пиксельный (Press Start 2P)', UNBOUNDED: 'Unbounded', PACIFICO: 'Pacifico (рукописный)', CORMORANT: 'Cormorant', INTER: 'Inter', ORBITRON: 'Orbitron', FRAUNCES: 'Fraunces', BEBAS: 'Bebas Neue', SPACE_MONO: 'Space Mono', PLAYFAIR: 'Playfair Display', BUNGEE: 'Bungee', CAVEAT: 'Caveat (рукописный)' },
  density: { COMPACT: 'Компактно', NORMAL: 'Обычно', LARGE: 'Крупно' },
  rows: { COVER: 'С обложкой', NUMBER: 'С номером', PLAIN: 'Без обложек', TILE: 'Плитка' },
  transitions: { SMOOTH: 'Плавные', FAST: 'Быстрые', OFF: 'Без анимаций' },
  album: { OFF: 'Без перехода', FADE: 'Растворение', SLIDE: 'Сдвиг', DEPTH: 'Глубина' },
  particles: { AUTO: 'Как в стиле', GLOW: 'Свечение', SPARK: 'Искры', STAR: 'Звёзды', HEART: 'Сердечки', NOTE: 'Ноты', SQUARE: 'Квадраты', TRIANGLE: 'Треугольники', RING: 'Кольца', BUBBLE: 'Пузырьки', SNOW: 'Снег', PETAL: 'Лепестки', CONFETTI: 'Конфетти', MIX: 'Всё вместе' },
  backdrop: { GLOW: 'Свечение', BLUR_COVER: 'Размытая обложка', GRADIENT: 'Градиент', LIGHTS: 'Световые пятна', WAVES: 'Волны', PARTICLES: 'Частицы' },
  card: { OFF: 'Выключено', ON: 'Включено' },
};

// ================= Поля =================
// [путь, тип, подпись, параметры, где: both | pc | phone]

const PLAYER_GROUPS = [
  ['Обложка', [
    ['cs', 'select', 'Форма', L.cs],
    ['pc.cover', 'select', 'Облик обложки на ПК', L.cover, 'pc'],
    ['pc.size', 'range', 'Размер на ПК, % высоты окна', [20, 80, 1], 'pc'],
    ['csz', 'range', 'Ширина на телефоне, % экрана', [40, 100, 1], 'phone'],
    ['layout.cover.align', 'select', 'Положение', L.align],
    ['pc.x', 'range', 'Сдвиг влево / вправо (ПК), px', [-400, 400, 4], 'pc'],
    ['layout.cover.y', 'range', 'Сдвиг вверх / вниз', [-40, 40, 1]],
    ['layout.cover.radius', 'range', 'Скругление (−1 — как в стиле)', [-1, 80, 1]],
    ['layout.cover.frame', 'select', 'Рамка', L.frame],
    ['layout.cover.motion', 'select', 'Движение', L.motion],
  ]],
  ['Название', [
    ['layout.text.font', 'select', 'Шрифт', L.font],
    ['layout.text.size', 'range', 'Размер', [16, 40, 1]],
    ['layout.text.weight', 'select', 'Толщина', L.weight],
    ['tc', 'toggle', 'По центру'],
    ['pc.textAlign', 'select', 'Выравнивание на ПК', L.textAlign, 'pc'],
    ['pc.upper', 'toggle', 'Заглавными буквами', null, 'pc'],
    ['pc.track', 'range', 'Разрядка букв', [-0.05, 0.2, 0.01], 'pc'],
  ]],
  ['Полоска трека', [
    ['pr', 'select', 'Вид', L.pr],
    ['sym', 'text', 'Символ для «Свой символ»', null, 'phone'],
    ['layout.progress.width', 'range', 'Ширина, %', [50, 100, 1]],
    ['layout.progress.thick', 'range', 'Толщина', [2, 14, 1]],
    ['layout.progress.knob', 'select', 'Бегунок', L.knob],
    ['pc.barWidth', 'range', 'Наибольшая ширина на ПК, px', [400, 1600, 20], 'pc'],
  ]],
  ['Кнопки', [
    ['layout.buttons.play', 'select', 'Кнопка «Играть»', L.play],
    ['pc.play', 'select', 'Кнопка «Играть» на ПК', L.pcplay, 'pc'],
    ['layout.buttons.playSize', 'range', 'Размер «Играть»', [48, 110, 1]],
    ['layout.buttons.scale', 'range', 'Размер остальных кнопок', [0.7, 1.5, 0.05]],
    ['layout.buttons.arrange', 'select', 'Расположение', L.arrange],
    ['lb', 'select', 'Кнопка слева', L.side, 'phone'],
    ['rb', 'select', 'Кнопка справа', L.side, 'phone'],
  ]],
  ['Экран', [
    ['pc.layout', 'select', 'Раскладка на ПК', L.layout, 'pc'],
    ['pc.side', 'select', 'Правая часть на ПК', L.pcside, 'pc'],
    ['layout.card', 'select', 'Окно вокруг плеера', L.card],
    ['pbg', 'select', 'Фон', L.pbg],
    ['layout.particles', 'toggle', 'Частицы'],
    ['aa', 'select', 'Смена альбома', L.aa, 'phone'],
  ]],
];

const THEME_GROUPS = [
  ['Основа', [
    ['name', 'text', 'Название'],
    ['base', 'select', 'Стиль-основа на телефоне', ANDROID_STYLES],
    ['light', 'toggle', 'Светлая тема'],
  ]],
  ['Цвета', [
    ['colors.bg', 'argb', 'Фон'], ['colors.surface', 'argb', 'Карточки'], ['colors.text', 'argb', 'Текст'],
    ['colors.muted', 'argb', 'Второстепенный текст'], ['colors.accent', 'argb', 'Акцент'], ['colors.line', 'argb', 'Линии'],
  ]],
  ['Материал и форма', [
    ['material.glow', 'range', 'Свечение', [0, 2, 0.05]],
    ['material.outline', 'range', 'Обводка, dp', [0, 3, 0.5]],
    ['material.depth', 'toggle', 'Глубина'],
    ['geometry.radius', 'range', 'Скругление карточек (−1 — как в стиле)', [-1, 40, 1]],
    ['geometry.cover', 'range', 'Скругление обложек (−1 — как в стиле)', [-1, 80, 1]],
    ['geometry.font', 'select', 'Шрифт', PH.font],
    ['geometry.density', 'select', 'Плотность списков', PH.density],
    ['geometry.rows', 'select', 'Строки треков', PH.rows],
  ]],
  ['Движение и эффекты', [
    ['motion.transitions', 'select', 'Анимации', PH.transitions],
    ['motion.album', 'select', 'Переход к альбому', PH.album],
    ['motion.beat', 'range', 'Реакция на бит', [0, 2, 0.05]],
    ['motion.animations', 'toggle', 'Анимации включены'],
    ['fx.particles', 'select', 'Частицы', PH.particles],
    ['fx.backdrop', 'select', 'Фон плеера', PH.backdrop],
    ['fx.card', 'select', 'Окно плеера в Glass и Material Glass', PH.card],
  ]],
];

// ================= Чтение и запись по пути =================

const getP = (o, path) => path.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
function setP(o, path, v) {
  const ks = path.split('.');
  let cur = o;
  for (const k of ks.slice(0, -1)) { if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {}; cur = cur[k]; }
  cur[ks[ks.length - 1]] = v;
}

const fmtNum = (v, step) => (step < 1 ? Number(v).toFixed(2).replace(/\.?0+$/, '') : String(Math.round(v)));
const argbToRgb = (h) => { const s = String(h || '').replace('#', ''); return `#${(s.length === 8 ? s.slice(2) : s.padStart(6, '0')).slice(0, 6)}`; };
const argbAlpha = (h) => { const s = String(h || '').replace('#', ''); return s.length === 8 ? parseInt(s.slice(0, 2), 16) : 255; };
const toArgb = (rgb, a) => `#${Math.round(a).toString(16).padStart(2, '0')}${rgb.replace('#', '')}`.toUpperCase();
/** #AARRGGBB → CSS rgba(). */
export function argbCss(h) {
  const s = String(h || '').replace('#', '');
  const full = s.length === 8 ? s : `FF${s.padStart(6, '0')}`;
  const n = (i) => parseInt(full.slice(i, i + 2), 16) || 0;
  return `rgba(${n(2)},${n(4)},${n(6)},${(n(0) / 255).toFixed(3)})`;
}

function fieldHtml(doc, [path, type, label, opt]) {
  const v = getP(doc, path);
  let ctl;
  if (type === 'select') ctl = `<select class="select" data-lp="${path}">${Object.entries(opt).map(([k, n]) => `<option value="${esc(k)}"${String(v ?? '') === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  else if (type === 'range') ctl = `<input type="range" data-lp="${path}" data-num="1" min="${opt[0]}" max="${opt[1]}" step="${opt[2]}" value="${v}"><span class="time lab-val">${fmtNum(v, opt[2])}</span>`;
  else if (type === 'toggle') ctl = `<button class="toggle${v ? ' on' : ''}" data-lt="${path}"></button>`;
  else if (type === 'argb') ctl = `<input type="color" data-lc="${path}" value="${argbToRgb(v)}"><input type="range" data-la="${path}" min="0" max="255" step="1" value="${argbAlpha(v)}" title="Прозрачность">`;
  else ctl = `<input class="field" data-lp="${path}" value="${esc(v ?? '')}" spellcheck="false" maxlength="60">`;
  return `<div class="lab-f"><div class="lab-l">${esc(label)}</div><div class="lab-c">${ctl}</div></div>`;
}

function groupsHtml(doc, groups, scope) {
  return groups.map(([title, fields]) => {
    const list = fields.filter((f) => !f[4] || f[4] === scope);
    return `<details class="lab-g" open><summary class="body-strong">${esc(title)}</summary>${list.map((f) => fieldHtml(doc, f)).join('')}</details>`;
  }).join('');
}

/** Порядок и видимость блоков. На ПК порядок фиксирован — он для телефона. */
function blocksHtml(p, scope) {
  const items = String(p.blocks).split(',').filter((x) => scope === 'phone' || !['WAVE', 'NEXT'].includes(x.replace('-', '')));
  return `<details class="lab-g" open><summary class="body-strong">Блоки</summary>
    ${scope === 'pc' ? '<div class="caption">На ПК место блоков задаёт раскладка; порядок действует на телефоне.</div>' : ''}
    ${items.map((x) => { const id = x.replace('-', ''); return `<div class="lab-f lab-blk"><div class="lab-l">${esc(L.blocks[id])}</div><div class="lab-c">
      ${scope === 'phone' ? `<button class="icon-btn" data-lbu="${id}" title="Выше">${I.down}</button>` : ''}
      <button class="toggle${x.startsWith('-') ? '' : ' on'}" data-lb="${id}"></button></div></div>`; }).join('')}</details>`;
}

function toggleBlock(p, id, up = false) {
  const list = String(p.blocks).split(',');
  const i = list.findIndex((x) => x.replace('-', '') === id);
  if (i < 0) return;
  if (up) { if (i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]]; } else list[i] = list[i].startsWith('-') ? id : `-${id}`;
  p.blocks = list.join(',');
}

/** Общий обработчик полей внутри host: меняет doc и зовёт onChange(path). */
function bindFields(host, getDoc, onChange, getBlocks = getDoc) {
  const val = (el) => (el.dataset.num ? Number(el.value) : el.value);
  host.addEventListener('input', (e) => {
    const el = e.target;
    const doc = getDoc();
    if (el.dataset.lp) {
      setP(doc, el.dataset.lp, val(el));
      const out = el.nextElementSibling;
      if (out && out.classList.contains('lab-val')) out.textContent = fmtNum(el.value, Number(el.step) || 1);
      onChange(el.dataset.lp, el.type === 'range');
    } else if (el.dataset.lc || el.dataset.la) {
      const path = el.dataset.lc || el.dataset.la;
      const rgb = $(`[data-lc="${path}"]`, host).value, a = Number($(`[data-la="${path}"]`, host).value);
      setP(doc, path, toArgb(rgb, a));
      onChange(path, true);
    }
  });
  host.addEventListener('change', (e) => { if (e.target.matches('select[data-lp]')) onChange(e.target.dataset.lp, false, false); });
  host.addEventListener('click', (e) => {
    const t = e.target.closest('[data-lt]');
    const doc = getDoc();
    if (t) { const v = !getP(doc, t.dataset.lt); setP(doc, t.dataset.lt, v); t.classList.toggle('on', v); onChange(t.dataset.lt); return; }
    const b = e.target.closest('[data-lb]');
    if (b) { toggleBlock(getBlocks(), b.dataset.lb); b.classList.toggle('on'); onChange('blocks'); return; }
    const u = e.target.closest('[data-lbu]');
    if (u) { toggleBlock(getBlocks(), u.dataset.lbu, true); onChange('blocks', false, true); }
  });
}

// ================= Плеер ПК =================

/** Текущий плеер ПК (копия для правки). Нет своего — берём облик текущего стиля. */
function pcPlayer() {
  if (!settings.playerLook) settings.playerLook = playerFromStyle(settings.style);
  settings.playerLook = normalizePlayer(settings.playerLook);
  return settings.playerLook;
}

let applyT = 0;
function applyPc(path) {
  saveSettings();
  if (['pbg', 'layout.particles', 'layout.cover.motion'].includes(path)) { Object.assign(settings, visualFromPlayer(settings.playerLook)); applyVisualSettings(); }
  if (path === 'pc.side' && ['LYRICS', 'QUEUE'].includes(settings.playerLook.pc.side)) settings.nowSide = settings.playerLook.pc.side.toLowerCase();
  clearTimeout(applyT);
  applyT = setTimeout(() => refreshTheme(), 40);
}

/** Применить пресет к ПК целиком. */
export function usePlayer(p) {
  settings.playerLook = normalizePlayer(p);
  Object.assign(settings, visualFromPlayer(settings.playerLook));
  saveSettings();
  applyVisualSettings();
  refreshTheme();
}

/** Панель справа поверх живого экрана плеера. */
export function openDock() {
  pcPlayer();
  openNow();
  let d = $('#lab-dock');
  if (!d) {
    d = document.createElement('aside');
    d.id = 'lab-dock';
    d.className = 'lab-dock';
    document.body.appendChild(d);
    bindFields(d, () => settings.playerLook, (path, live, redraw) => { applyPc(path); if (redraw) drawDock(); });
    d.addEventListener('click', (e) => {
      const c = e.target.closest('[data-ld]');
      if (!c) return;
      if (c.dataset.ld === 'close') closeDock();
      else if (c.dataset.ld === 'save') savePreset(settings.playerLook);
      else if (c.dataset.ld === 'export') exportPlayer(settings.playerLook);
    });
  }
  refreshTheme();
  drawDock();
}

function drawDock() {
  const d = $('#lab-dock');
  if (!d) return;
  const p = settings.playerLook;
  const sc = d.querySelector('.lab-dock-body');
  const top = sc ? sc.scrollTop : 0;
  d.innerHTML = `<div class="lab-dock-head"><div><div class="overline">Design Lab · плеер на ПК</div><div class="heading" data-noi18n>${esc(p.name)}</div></div>
    <button class="icon-btn" data-ld="close" title="Готово">${I.close}</button></div>
    <div class="lab-dock-body">${fieldHtml(p, ['name', 'text', 'Название пресета'])}${groupsHtml(p, PLAYER_GROUPS, 'pc')}${blocksHtml(p, 'pc')}</div>
    <div class="lab-dock-foot"><button class="btn" data-ld="save">${I.plus}В мои пресеты</button><button class="btn" data-ld="export">${I.folder}Файл .glowplayer</button>
    <button class="btn primary" data-ld="close">${I.check}Готово</button></div>`;
  d.querySelector('.lab-dock-body').scrollTop = top;
}

export function closeDock() {
  const d = $('#lab-dock');
  if (d) d.remove();
  if (S.view.name === 'lab') renderLabIfOpen();
}

async function savePreset(p) {
  const name = await promptModal('Название пресета', p.name, 'Мой плеер');
  if (!name) return;
  const list = (settings.labPresets || []).filter((x) => x.name !== name);
  list.unshift(normalizePlayer({ ...p, name }));
  settings.labPresets = list.slice(0, 40);
  if (settings.playerLook === p) p.name = name;
  saveSettings();
  toast('Пресет сохранён');
  drawDock();
  renderLabIfOpen();
}

async function exportPlayer(p) {
  try {
    const ok = await invoke('save_file', { name: `${p.name || 'Glow'}.glowplayer`, content: JSON.stringify(p, null, 2), ext: 'glowplayer', label: 'Плеер Glow' });
    if (ok) toast('Плеер сохранён в файл. Его можно открыть и на телефоне');
  } catch (e) { toast(String(e)); }
}

async function readJsonFile(exts, label) {
  const path = await invoke('pick_file', { exts, label }).catch(() => null);
  if (!path) return null;
  try { return JSON.parse(await invoke('read_text', { path })); } catch { toast('Файл не читается'); return null; }
}

function versionNote(doc, max) {
  if (Number(doc.v) > max) toast('Файл из более новой версии Glow: часть настроек могла не перенестись', 5000);
}

// ================= Тема телефона =================

const DEF_COLORS = { bg: '#FF0B0B14', surface: '#14FFFFFF', text: '#FFF2F2F7', muted: '#FF8E8EA0', accent: '#FF7C5CFF', line: '#14FFFFFF' };

export function normalizeTheme(src) {
  const t = src && typeof src === 'object' ? src : {};
  const o = (v) => (v && typeof v === 'object' ? v : {});
  const n = (v, a, b, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; };
  const pk = (v, m, d) => (v in m ? v : d);
  const col = (v, d) => (/^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(v || '')) ? (String(v).length === 7 ? `#FF${String(v).slice(1)}` : String(v)).toUpperCase() : d);
  const c = o(t.colors), m = o(t.material), g = o(t.geometry), mo = o(t.motion), fx = o(t.fx);
  return {
    ...t,
    glow: 'theme', v: 3,
    name: String(t.name || 'Моя тема').slice(0, 60),
    base: pk(t.base, ANDROID_STYLES, 'AURA'),
    light: !!t.light,
    colors: Object.fromEntries(Object.keys(DEF_COLORS).map((k) => [k, col(c[k], DEF_COLORS[k])])),
    material: { ...m, glow: n(m.glow, 0, 2, 1), outline: n(m.outline, 0, 3, 1), depth: m.depth !== false },
    geometry: { ...g, radius: n(g.radius, -1, 40, 20), cover: n(g.cover, -1, 80, 28), font: pk(g.font, PH.font, 'SYSTEM'), density: pk(g.density, PH.density, 'NORMAL'), rows: pk(g.rows, PH.rows, 'COVER') },
    motion: { ...mo, transitions: pk(mo.transitions, PH.transitions, 'SMOOTH'), album: pk(mo.album, PH.album, 'FADE'), beat: n(mo.beat, 0, 2, 1), animations: mo.animations !== false },
    fx: { ...fx, particles: pk(fx.particles, PH.particles, 'AUTO'), backdrop: pk(fx.backdrop, PH.backdrop, 'GLOW'), card: pk(fx.card, PH.card, 'OFF') },
    player: normalizePlayer(t.player || { name: 'Плеер' }),
  };
}

/** Для старых телефонов (1.12–1.14): плоские поля рядом с новыми. */
export function themeForExport(t) {
  const int = (h) => parseInt(String(h).replace('#', ''), 16) | 0;
  const doc = { ...normalizeTheme(t) };
  for (const k of Object.keys(DEF_COLORS)) doc[k] = int(doc.colors[k]);
  doc.radius = doc.geometry.radius;
  doc.cover = doc.geometry.cover;
  doc.border = doc.material.outline;
  delete doc.id; delete doc.src;
  return doc;
}

function labTheme() {
  settings.labPhone = normalizeTheme(settings.labPhone);
  return settings.labPhone;
}

/** Предпросмотр экрана плеера телефона — та же раскладка, что на Android. */
export function phoneMock(t) {
  const p = t.player, Lo = p.layout, c = t.colors;
  const rad = p.cs === 'CIRCLE' || p.cs === 'VINYL' ? '50%' : p.cs === 'SQUARE' ? '4px' : p.cs === 'BLOB' ? '58% 42% 55% 45% / 46% 56% 44% 54%' : p.cs === 'EARS' ? '38% 38% 18px 18px' : `${Lo.cover.radius >= 0 ? Lo.cover.radius : t.geometry.cover}px`;
  const clip = p.cs === 'HEX' ? 'clip-path:polygon(25% 3%,75% 3%,100% 50%,75% 97%,25% 97%,0 50%);' : p.cs === 'ARCH' ? 'border-radius:50% 50% 10px 10px / 40% 40% 10px 10px;' : '';
  const frame = { NONE: '', GLOW: `box-shadow:0 18px 50px -12px ${argbCss(c.accent)};`, SHADOW: 'box-shadow:0 16px 30px -10px rgba(0,0,0,.6);', BORDER: `outline:2px solid ${argbCss(c.accent)};outline-offset:4px;`, GLASS: 'box-shadow:0 0 0 7px rgba(255,255,255,.14);', DOTS: `outline:3px dotted ${argbCss(c.accent)};outline-offset:8px;`, DOUBLE: `box-shadow:0 0 0 6px ${argbCss(c.bg)},0 0 0 7px ${argbCss(c.accent)};` }[Lo.cover.frame];
  const just = { START: 'flex-start', CENTER: 'center', END: 'flex-end' }[Lo.cover.align];
  const font = { STYLE: t.geometry.font, SYSTEM: 'SYSTEM', SERIF: 'SERIF', MONO: 'MONO', CONDENSED: 'CONDENSED' }[Lo.text.font];
  const ff = FONT_STACKS[FONT_TO_PC[font]] || 'system-ui';
  const fw = { REGULAR: 400, BOLD: 700, BLACK: 900 }[Lo.text.weight];
  const sc = Lo.buttons.scale;
  const ps = Lo.buttons.playSize * 0.8;
  const playStyle = { CIRCLE: 'border-radius:50%;', PILL: `border-radius:999px;width:${ps * 1.6}px;`, RING: `border-radius:50%;background:transparent;border:2px solid ${argbCss(c.accent)};color:${argbCss(c.accent)};`, SQUARE: 'border-radius:8px;', ORB: `border-radius:50%;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.6),${argbCss(c.accent)} 45%);`, BLOB: 'border-radius:58% 42% 55% 45% / 46% 56% 44% 54%;', PLAIN: `background:transparent;color:${argbCss(c.text)};` }[Lo.buttons.play];
  const side = (k) => (k === 'NONE' || Lo.buttons.arrange === 'COMPACT' ? '' : `<span class="lm-ic" style="transform:scale(${sc})">${I[{ SHUFFLE: 'shuffle', REPEAT: 'repeat', LIKE: 'heart', QUEUE: 'queue', LYRICS: 'lyrics' }[k]] || ''}</span>`);
  const knob = { NONE: '', DOT: `<i style="left:42%;width:${Lo.progress.thick + 8}px;height:${Lo.progress.thick + 8}px;border-radius:50%;background:${argbCss(c.accent)}"></i>`, RING: `<i style="left:42%;width:${Lo.progress.thick + 10}px;height:${Lo.progress.thick + 10}px;border-radius:50%;border:3px solid ${argbCss(c.accent)};background:${argbCss(c.bg)}"></i>`, BAR: `<i style="left:42%;width:4px;height:${Lo.progress.thick + 12}px;border-radius:2px;background:${argbCss(c.text)}"></i>` }[Lo.progress.knob];
  const mask = { DOTS: `-webkit-mask:radial-gradient(circle,#000 45%,transparent 50%) 0 50%/${Lo.progress.thick}px ${Lo.progress.thick}px repeat-x;`, PAW: `-webkit-mask:radial-gradient(circle,#000 45%,transparent 50%) 0 50%/${Lo.progress.thick}px ${Lo.progress.thick}px repeat-x;`, SEGMENTS: '-webkit-mask:repeating-linear-gradient(90deg,#000 0 10px,transparent 10px 13px);', BLOCKS: '-webkit-mask:linear-gradient(90deg,#000 70%,transparent 70%) 0 0/5px 100%;', WAVE: '-webkit-mask:radial-gradient(circle at 50% 100%,transparent 40%,#000 42%) 0 0/10px 100% repeat-x;' }[p.pr] || '';
  const glowBar = p.pr === 'GLOW' ? `box-shadow:0 0 12px ${argbCss(c.accent)};` : '';
  const thick = p.pr === 'BAR' ? Math.max(Lo.progress.thick, 10) : Lo.progress.thick;
  const sym = p.pr === 'SYMBOL' ? `<b class="lm-sym" style="left:42%;color:${argbCss(c.accent)}">${esc(p.sym)}</b>` : '';
  const blocks = {
    COVER: `<div class="lm-cov-row" style="justify-content:${just};transform:translateY(${Lo.cover.y}px)"><div class="lm-cov" style="width:${p.csz}%;border-radius:${rad};${clip}${frame}"><div class="lm-art" style="background:linear-gradient(135deg,${argbCss(c.accent)},${argbCss(c.bg)})"></div></div></div>`,
    TITLE: `<div class="lm-title" style="text-align:${p.tc ? 'center' : 'left'};font-family:${ff};font-weight:${fw};font-size:${Lo.text.size * 0.8}px;color:${argbCss(c.text)}">Название песни<div style="font-size:${Lo.text.size * 0.52}px;font-weight:400;color:${argbCss(c.muted)}">Исполнитель</div></div>`,
    WAVE: `<div class="lm-wave" style="color:${argbCss(c.accent)}">${'▁▃▅▇▅▃▂▄▆▇▆▄▂▁▃▅'.repeat(2)}</div>`,
    PROGRESS: `<div class="lm-pr" style="width:${Lo.progress.width}%"><div class="lm-track" style="height:${thick}px;background:${argbCss(c.line)};${mask}"><div style="width:42%;height:100%;background:${argbCss(c.accent)};${glowBar}"></div></div>${knob}${sym}</div>`,
    CONTROLS: `<div class="lm-ctl" style="justify-content:${Lo.buttons.arrange === 'SPREAD' ? 'space-between' : 'center'};gap:${Lo.buttons.arrange === 'SPREAD' ? 0 : 10}px;color:${argbCss(c.text)}">${side(p.lb)}<span class="lm-ic" style="transform:scale(${sc})">${I.prev}</span><span class="lm-play" style="width:${ps}px;height:${ps}px;background:${argbCss(c.accent)};color:${argbCss(c.bg)};${playStyle}">${I.play}</span><span class="lm-ic" style="transform:scale(${sc})">${I.next}</span>${side(p.rb)}</div>`,
    LINKS: `<div class="lm-links" style="color:${argbCss(c.muted)}">Текст · Очередь</div>`,
    TECH: `<div class="lm-tech" style="color:${argbCss(c.muted)}">FLAC · 44.1 кГц</div>`,
    NEXT: `<div class="lm-next" style="background:${argbCss(c.surface)};color:${argbCss(c.muted)}">Далее: следующий трек</div>`,
  };
  const list = String(p.blocks).split(',').filter((x) => !x.startsWith('-'));
  const cardOn = Lo.card !== 'NONE' || (t.fx.card === 'ON' && ['GLASS', 'MATERIAL_GLASS'].includes(t.base));
  const cardCss = { GLASS: 'background:rgba(255,255,255,.08);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.14);', SOLID: `background:${argbCss(c.surface)};`, OUTLINE: `border:1px solid ${argbCss(c.line)};`, NONE: 'background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);' }[Lo.card];
  const inner = list.filter((x) => x !== 'COVER').map((x) => blocks[x]).join('');
  const body = list.map((x) => (x === 'COVER' ? blocks.COVER : '')).join('') + (cardOn ? `<div class="lm-card" style="${cardCss}border-radius:${Math.max(t.geometry.radius, 12)}px">${inner}</div>` : inner);
  const bg = { STYLE: argbCss(c.bg), BLUR: `radial-gradient(circle at 50% 30%, ${argbCss(c.accent)}, ${argbCss(c.bg)} 70%)`, GRADIENT: `linear-gradient(180deg, ${argbCss(c.accent)}, ${argbCss(c.bg)} 75%)`, LIGHTS: `radial-gradient(circle at 20% 20%, ${argbCss(c.accent)}, transparent 40%), radial-gradient(circle at 80% 70%, ${argbCss(c.accent)}, transparent 35%), ${argbCss(c.bg)}`, WAVES: `repeating-radial-gradient(circle at 50% 120%, ${argbCss(c.bg)} 0 18px, ${argbCss(c.surface)} 18px 22px)`, PARTICLES: `radial-gradient(circle, ${argbCss(c.accent)} 1px, transparent 1.6px) 0 0/22px 22px, ${argbCss(c.bg)}` }[p.pbg];
  return `<div class="lab-phone" style="background:${bg};color:${argbCss(c.text)}"><div class="lm-top"><span>${I.down}</span><span class="lm-src">Сейчас играет</span><span>${I.more}</span></div><div class="lm-body">${body}</div></div>`;
}

// ================= Экран Design Lab =================

let tab = 'pc';
/** Какую вкладку показать при открытии Design Lab (каталог открывает «Телефон»). */
export const openLabTab = (id) => { tab = id; };

function renderLabIfOpen() {
  const c = $('#content');
  if (c && S.view.name === 'lab') renderLab(c);
}

export function renderLab(c) {
  const p = settings.playerLook ? normalizePlayer(settings.playerLook) : null;
  const pres = builtinPresets();
  const mine = (settings.labPresets || []).map(normalizePlayer);
  const card = (pp, kind, i) => `<button class="lab-pre${p && p.name === pp.name && kind !== 'style' ? ' on' : ''}" data-lpre="${kind}:${i}" title="${esc(pp.name)}">
    <span class="lab-pre-art lab-cs-${pp.cs.toLowerCase()}"></span><span class="lab-pre-name" data-noi18n>${esc(pp.name)}</span>
    <span class="caption">${esc(L.cs[pp.cs])} · ${esc(L.pr[pp.pr])}</span></button>`;
  const tabs = `<div class="chips lab-tabs"><button class="chip${tab === 'pc' ? ' on' : ''}" data-ltab="pc">${I.pc || ''}Плеер на ПК</button><button class="chip${tab === 'phone' ? ' on' : ''}" data-ltab="phone">${I.phone}Тема телефона</button></div>`;
  let body;
  if (tab === 'pc') {
    body = `<div class="set-group"><div class="heading">Плеер на ПК</div><div class="set-card lab-cur">
      <div><div class="body-strong">${p ? `Свой плеер: <span data-noi18n>${esc(p.name)}</span>` : 'Как в стиле'}</div>
      <div class="caption">Обложка, полоска трека, кнопки, шрифт, окно вокруг плеера, фон и частицы. Правь прямо на экране плеера — изменения видны сразу.</div></div>
      <div class="actions" style="margin:0"><button class="btn primary" data-lcmd="dock">${I.edit}Настроить на живом плеере</button>
      ${p ? `<button class="btn" data-lcmd="reset">${I.refresh}Как в стиле</button>` : ''}
      <button class="btn" data-lcmd="open">${I.folder}Открыть .glowplayer</button>
      ${p ? `<button class="btn" data-lcmd="export">${I.folder}Сохранить .glowplayer</button>` : ''}</div></div></div>
      ${mine.length ? `<div class="set-group"><div class="heading">Мои пресеты</div><div class="lab-pres">${mine.map((x, i) => card(x, 'mine', i)).join('')}</div></div>` : ''}
      <div class="set-group"><div class="heading">Готовые</div><div class="lab-pres">${pres.own.map((x, i) => card(x, 'own', i)).join('')}</div></div>
      <div class="set-group"><div class="heading">Облик стилей</div><div class="caption" style="margin-bottom:8px">Раскладка, обложка, кнопка и шрифт любого стиля — как отправная точка для своего.</div>
      <div class="lab-pres">${pres.styles.map((x, i) => card(x, 'style', i)).join('')}</div></div>`;
  } else {
    const t = labTheme();
    body = `<div class="lab-phone-wrap"><div class="lab-form" id="lab-form">${groupsHtml(t, THEME_GROUPS, 'phone')}
      <div class="heading" style="margin:18px 0 6px">Плеер на телефоне</div>
      <div class="caption">Кроме того, что есть на телефоне, здесь можно задать размер и место кнопок, обложки и полоски трека.</div>
      ${groupsHtml(t.player, PLAYER_GROUPS, 'phone').replaceAll('data-lp="', 'data-lp="player.').replaceAll('data-lt="', 'data-lt="player.')}
      ${blocksHtml(t.player, 'phone')}</div>
      <div class="lab-side"><div id="lab-mock">${phoneMock(t)}</div>
      <div class="actions lab-side-acts"><button class="btn primary" data-lcmd="send">${I.phone}Отправить на телефон</button>
      <button class="btn" data-lcmd="t-save">${I.folder}Сохранить .glowtheme</button><button class="btn" data-lcmd="t-open">${I.folder}Открыть</button>
      <button class="btn" data-lcmd="t-pc">${I.refresh}Плеер как на ПК</button><button class="btn" data-lcmd="t-reset">Сбросить</button></div>
      <div class="caption">Телефон получает тему при синхронизации и спрашивает, применить ли её. Нужен Glow для Android новее 2.0.0.</div></div></div>`;
  }
  c.innerHTML = `<div id="lab">${viewHead({ title: 'Design Lab', metaText: 'Вид плеера на ПК и тема телефона', noCover: true, actions: false })}${tabs}${body}</div>`;
  bindLab($('#lab'));
}

function bindLab(root) {
  root.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-ltab]');
    if (tb) { tab = tb.dataset.ltab; renderLabIfOpen(); return; }
    const pr = e.target.closest('[data-lpre]');
    if (pr) {
      const [kind, i] = pr.dataset.lpre.split(':');
      const pres = builtinPresets();
      const src = kind === 'mine' ? (settings.labPresets || [])[+i] : kind === 'own' ? pres.own[+i] : pres.styles[+i];
      if (src) { usePlayer(src); toast('Плеер применён. Открой экран плеера, чтобы посмотреть'); renderLabIfOpen(); }
      return;
    }
    const b = e.target.closest('[data-lcmd]');
    if (!b) return;
    switch (b.dataset.lcmd) {
      case 'dock': openDock(); break;
      case 'reset': settings.playerLook = null; saveSettings(); refreshTheme(); renderLabIfOpen(); break;
      case 'export': exportPlayer(normalizePlayer(settings.playerLook)); break;
      case 'open': {
        const doc = await readJsonFile(['glowplayer', 'json'], 'Плеер Glow');
        if (!doc) break;
        if (doc.glow && doc.glow !== 'player-preset') { toast('Это не файл плеера'); break; }
        versionNote(doc, 2);
        usePlayer(doc);
        toast('Плеер открыт');
        renderLabIfOpen();
        break;
      }
      case 't-save': {
        const t = themeForExport(labTheme());
        try { if (await invoke('save_theme', { name: `${t.name}.glowtheme`, content: JSON.stringify(t, null, 2) })) toast('Тема сохранена. Открой файл на телефоне: Design Lab → Импорт'); } catch (er) { toast(String(er)); }
        break;
      }
      case 't-open': {
        const doc = await readJsonFile(['glowtheme', 'json'], 'Тема Glow');
        if (!doc) break;
        if (doc.glow && doc.glow !== 'theme') { toast('Это не файл темы'); break; }
        versionNote(doc, 3);
        settings.labPhone = normalizeTheme(doc); saveSettings(); renderLabIfOpen();
        break;
      }
      case 't-pc': {
        const t = labTheme();
        t.player = normalizePlayer({ ...(settings.playerLook || playerFromStyle(settings.style)), pc: (settings.playerLook || {}).pc });
        saveSettings(); renderLabIfOpen();
        break;
      }
      case 't-reset': settings.labPhone = null; saveSettings(); renderLabIfOpen(); break;
      case 'send': sendTheme(); break;
      default: break;
    }
  });
  const form = $('#lab-form', root);
  if (form) {
    let t = 0;
    bindFields(form, () => settings.labPhone, (path, live, redraw) => {
      if (path === 'blocks' || path.startsWith('player.')) settings.labPhone.player = normalizePlayer(settings.labPhone.player);
      clearTimeout(t);
      t = setTimeout(() => { saveSettings(); const m = $('#lab-mock'); if (m) m.innerHTML = phoneMock(normalizeTheme(settings.labPhone)); }, 30);
      if (redraw) renderLabIfOpen();
    }, () => settings.labPhone.player);
  }
}

function sendTheme() {
  const t = themeForExport(labTheme());
  invoke('sync_publish', { kind: 'theme', doc: t })
    .then(() => invoke('sync_notify', { kind: 'theme' }).then((ok) => toast(ok ? 'Тема отправлена. Подтверди на телефоне' : 'Тема готова: телефон заберёт её при следующей синхронизации', 5000))
      .catch(() => toast('Тема готова: телефон заберёт её при следующей синхронизации', 5000)))
    .catch((e) => toast(String(e)));
}
