// Glow для ПК — setpages.js (1.40.2): настройки по коротким страницам.
// Внутри вкладки — кнопки-блоки, у каждого своя страница и «Назад». Сами строки живут в settings.js,
// здесь только то, какая группа где лежит и что сейчас видно.

import { glideInto } from './glide.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { S, saveSettings, settings } from './state.js';
import { STYLES } from './theme.js';
import { $, esc, toast } from './util.js';
import { go } from './views.js';
import { WEATHER } from './weather.js';

const COLOR_FROM = { cover: 'Из обложки', custom: 'Свой', mix: 'Смешать' };
const styleNow = () => (STYLES[settings.style] ? STYLES[settings.style].name : '');

/**
 * Вкладки. top — группы, которые видны сразу; pages — кнопки-блоки.
 * now — что выбрано сейчас, коротко. big — страница остаётся страницей и в простом виде
 * (остальные там из одной-двух строк, их показываем сразу).
 */
export const SET_TABS = [
  { id: 'look', name: 'Вид', icon: 'palette', top: ['Режим Glow', 'Язык'], pages: [
    { id: 'style', name: 'Стиль', icon: 'palette', text: 'Готовые, свои и из картинки', groups: ['Мои стили', 'Стиль', 'Material You'], now: styleNow, big: true },
    { id: 'color', name: 'Цвет', icon: 'drop', text: 'Акцент, палитра и контраст', groups: ['Цвет'], now: () => (STYLES[settings.style]?.md3 ? '' : COLOR_FROM[settings.accentMode]) },
    { id: 'light', name: 'Свет и стекло', icon: 'sun', text: 'Единый свет, преломление, живая краска', groups: ['Свет и материал', 'Стекло'] },
    { id: 'anim', name: 'Анимации', icon: 'ymwave', text: 'Свечение, прокрутка, кнопки, заставка', groups: ['Свечение и анимации', 'Живой интерфейс'], now: () => (settings.animations === false ? 'Выключены' : '') },
    { id: 'now', name: 'Экран плеера', icon: 'expand', text: 'Сцена, фон и качество графики', groups: ['Экран воспроизведения'] },
    { id: 'cover', name: 'Обложка', icon: 'album', text: 'Движение, объём, частицы, видео', groups: ['Обложка'] },
    { id: 'words', name: 'Текст песни', icon: 'lyrics', text: 'Караоке по словам, перевод, настроение', groups: ['Текст песни'] },
    { id: 'beat', name: 'Реакция на музыку', icon: 'stats', text: 'Режиссёр, частицы, удары баса', groups: ['Glow понимает музыку', 'Частицы и удары'] },
    { id: 'weather', name: 'Погода и праздники', icon: 'cloud', text: 'Дождь, снег, сезоны и редкие дни', groups: ['Погода и сезон', 'Праздники'], now: () => WEATHER[settings.weather] },
    { id: 'auto', name: 'Смена стиля', icon: 'refresh', text: 'Под жанр альбома или время суток', groups: ['Стиль под жанр альбома', 'Стиль по времени суток'], now: () => (settings.genreOn || settings.todOn ? 'Включена' : '') },
    { id: 'sets', name: 'Профили визуала', icon: 'copy', text: 'Весь вид одним нажатием', groups: ['Профили визуала'] },
    { id: 'icon', name: 'Иконка приложения', icon: 'pc', text: 'В окне, на панели задач и у ярлыков', groups: ['Иконка приложения'] },
  ] },
  { id: 'player', name: 'Звук и плеер', icon: 'eq', pages: [
    { id: 'sound', name: 'Звук и громкость', icon: 'eq', text: 'Эквалайзер, выравнивание, ночной режим', groups: ['Звук'] },
    { id: 'out', name: 'Вывод звука', icon: 'speaker', text: 'Устройства, ядро, эксклюзивный режим', groups: ['Вывод звука'] },
    { id: 'trans', name: 'Переходы между треками', icon: 'shuffle', text: 'Без пауз, кроссфейд, диджей', groups: ['Переходы между треками'] },
    { id: 'queue', name: 'Что играет дальше', icon: 'queue', text: 'Умный микс, похожие, продолжение', groups: ['Что играет дальше'] },
    { id: 'scan', name: 'Анализ музыки', icon: 'stats', text: 'Волна, почерк, темп и тональность', groups: ['Анализ музыки'] },
    { id: 'karaoke', name: 'Караоке', icon: 'mic', text: 'Модель, видеокарта, готовые голоса', groups: ['Караоке'] },
    { id: 'ears', name: 'Защита слуха', icon: 'headphones', text: 'Недельная доза громкости', groups: ['Защита слуха'] },
  ] },
  { id: 'library', name: 'Медиатека', icon: 'folder', pages: [
    { id: 'folders', name: 'Папки с музыкой', icon: 'folder', text: 'Где искать треки и тексты', groups: ['Медиатека'], now: () => (settings.folders.length ? String(settings.folders.length) : '') },
    { id: 'tidy', name: 'Порядок в медиатеке', icon: 'check', text: 'Дубликаты, пропавшие треки, импорт', groups: ['Порядок в медиатеке'] },
    { id: 'nav', name: 'Боковое меню', icon: 'sidebar', text: 'Вид, порядок и свои группы', groups: ['Боковое меню'] },
  ] },
  { id: 'online', name: 'Онлайн', icon: 'globe', top: ['Интернет'], pages: [
    { id: 'texts', name: 'Тексты и обложки', icon: 'lyrics', text: 'Где Glow ищет то, чего нет в файле', groups: ['Тексты и обложки'] },
    { id: 'yandex', name: 'Яндекс Музыка', icon: 'ymwave', text: '«Моя волна», лайки и плейлисты', groups: ['Яндекс Музыка'], now: () => (settings.ymOn ? 'Включена' : '') },
    { id: 'scrob', name: 'Скробблинг и Discord', icon: 'users', text: 'Last.fm, ListenBrainz, статус', groups: ['Скробблинг', 'Discord'] },
    { id: 'proxy', name: 'Прокси', icon: 'globe', text: 'Если сервисы не открываются', groups: ['Прокси'] },
  ] },
  { id: 'system', name: 'Система', icon: 'settings', pages: [
    { id: 'keys', name: 'Горячие клавиши', icon: 'keyboard', text: 'Все сочетания в окне Glow', groups: ['Горячие клавиши'], big: true },
    { id: 'game', name: 'Игровой режим', icon: 'mini', text: 'Клавиши и всплывашка поверх игры', groups: ['Игровой режим'] },
    { id: 'pad', name: 'Геймпад', icon: 'pad', text: 'Управление с Xbox и совместимых', groups: ['Геймпад'] },
    { id: 'tray', name: 'Трей и панель задач', icon: 'down', text: 'Что делает крестик, медиаклавиши', groups: ['Трей и панель задач'] },
    { id: 'tips', name: 'Подсказки', icon: 'info', text: 'Знакомство с функциями и тур', groups: ['Подсказки'] },
    { id: 'phone', name: 'Обмен с Android', icon: 'phone', text: 'Плейлисты и история одним файлом', groups: ['Обмен с Android'] },
    { id: 'data', name: 'Данные и копии', icon: 'store', text: 'Где лежат данные, резервная копия', groups: ['Данные и резервные копии'] },
  ] },
  { id: 'about', name: 'О программе', icon: 'info', top: ['О программе'], pages: [] },
];

const HOME = new Map(); // заголовок группы → { tab, page, rank }
let n = 0;
for (const t of SET_TABS) {
  for (const h of t.top || []) HOME.set(h, { tab: t.id, page: '', rank: n++ });
  for (const p of t.pages) for (const h of p.groups) HOME.set(h, { tab: t.id, page: p.id, rank: n++ });
}
export const homeOf = (head) => HOME.get(head) || { tab: 'look', page: '', rank: 999 };
const tabById = (id) => SET_TABS.find((t) => t.id === id) || SET_TABS[0];
const pageById = (tab, id) => (id && tabById(tab).pages.find((p) => p.id === id)) || null;
/** «Вид · Стекло» — подпись под строкой в быстром поиске. */
export const placeName = (tab, page) => [tabById(tab), pageById(tab, page)].filter(Boolean).map((x) => tl(x.name)).join(' · ');

// 1.40: простой вид. Группа → true (вся) или подписи строк, которые остаются. Остальное — в «Тонких», и находится поиском.
const SIMPLE = {
  'Режим Glow': true, Язык: true, Стиль: true, Цвет: ['Откуда брать цвет', 'Палитра из обложки', 'Светлая или тёмная'],
  'Свечение и анимации': ['Сила свечения', 'Анимации'], 'Погода и сезон': ['Что за окном', 'Город'],
  Звук: ['Эквалайзер, усиление, баланс', 'Ночной режим'], 'Вывод звука': ['Устройство вывода'], 'Переходы между треками': ['Плавный переход между треками'],
  'Что играет дальше': ['Продолжать похожими', 'Продолжать с места'],
  Медиатека: ['Папки с музыкой', 'Следить за папками'], 'Порядок в медиатеке': ['Плейлисты из других плееров'], 'Боковое меню': true,
  Интернет: ['Без интернета'], 'Тексты и обложки': ['Тексты песен из интернета'], 'Яндекс Музыка': true, Скробблинг: ['Last.fm', 'ListenBrainz'], Discord: ['Статус «Слушает» в Discord'],
  Подсказки: ['Знакомить с функциями', 'Тур по Glow'], 'Трей и панель задач': ['Закрывать в трей'], 'Горячие клавиши': true, 'Обмен с Android': true,
  'Данные и резервные копии': ['Резервная копия'], 'О программе': true,
};
export const isSimple = () => settings.setMode === 'simple';
const headOf = (g) => g.querySelector('.heading').textContent.trim();
const isPage = (p) => !!p && (!isSimple() || !!p.big);

/** Отметить строки и группы, которых нет в простом виде. Подписи ещё русские: перевод идёт после вставки. */
function markFine(c) {
  for (const g of c.querySelectorAll('.set-group')) {
    const head = headOf(g), keep = SIMPLE[head];
    if (keep === true) continue;
    let left = 0;
    for (const r of g.querySelectorAll('.set-row')) {
      const label = (r.querySelector('.lbl > div')?.textContent || '').trim();
      r.dataset.key = `${head}/${label}`;
      if (keep && keep.includes(label)) left++; else r.dataset.fine = '1';
    }
    if (!left) g.dataset.fine = '1';
  }
}

const blockHtml = (p) => {
  const now = p.now ? p.now() : '';
  return `<button class="set-block set-card" data-setpage="${p.id}"><span class="sb-ic">${I[p.icon] || ''}</span><span class="sb-t"><b>${p.name}</b><span class="caption">${p.text}</span></span>${now ? `<span class="sb-now">${esc(now)}</span>` : ''}<span class="sb-go">${I.right}</span></button>`;
};

/** Разложить группы по вкладкам и страницам, добавить блоки и шапку страницы. */
export function layoutSettings(c) {
  const box = c.querySelector('.settings');
  const groups = [...c.querySelectorAll('.set-group')].map((g) => ({ g, h: homeOf(headOf(g)) })).sort((a, b) => a.h.rank - b.h.rank);
  for (const { g, h } of groups) { g.dataset.tab = h.tab; g.dataset.page = h.page; }
  box.insertAdjacentHTML('beforeend', `<div class="set-ph" hidden><button class="btn" data-setback>${I.right}<span>Назад</span></button><h2 class="heading" data-noi18n></h2></div>`);
  for (const t of SET_TABS) {
    const mine = groups.filter((x) => x.h.tab === t.id);
    for (const x of mine) if (!x.h.page) box.append(x.g);
    if (t.pages.length) box.insertAdjacentHTML('beforeend', `<div class="set-blocks" data-tab="${t.id}">${t.pages.map(blockHtml).join('')}</div>`);
    for (const x of mine) if (x.h.page) box.append(x.g);
  }
  box.insertAdjacentHTML('beforeend', '<div class="set-more" hidden><span data-noi18n></span><button class="btn" data-setmode="fine">Показать все</button></div>');
  markFine(c);
  applySettingsFilter(c);
}

/** Что видно: блоки вкладки, одна страница или, если идёт поиск, все строки, где он нашёлся. */
export function applySettingsFilter(c) {
  const q = (S.setQuery || '').trim().toLowerCase(), simple = isSimple(), tab = S.setTab;
  let page = pageById(tab, S.setPage);
  if (page && !isPage(page)) { page = null; S.setPage = ''; }
  const opened = (r) => !!S.setOpen && S.setOpen.has(r.dataset.key);
  let more = 0, shown = 0;
  for (const g of c.querySelectorAll('.set-group')) {
    const rows = [...g.querySelectorAll('.set-row, .styles-grid > *')];
    const own = pageById(g.dataset.tab, g.dataset.page);
    g.classList.toggle('flat', !q && !page && tab !== 'about'); // на первом экране вкладки подпись строки говорит сама за себя
    if (!q) {
      const here = g.dataset.tab === tab && (page ? own === page : !isPage(own));
      g.hidden = !here || (simple && !!g.dataset.fine && !rows.some(opened));
      for (const r of rows) {
        r.hidden = simple && !!r.dataset.fine && !opened(r);
        if (r.hidden && here) more++;
      }
      if (!g.hidden) shown++;
      continue;
    }
    const inHead = headOf(g).toLowerCase().includes(q) || (!!own && `${own.name} ${tl(own.name)}`.toLowerCase().includes(q));
    let any = inHead || [...g.querySelectorAll('.keys, .caption')].some((x) => !x.closest('.set-row') && x.textContent.toLowerCase().includes(q));
    for (const r of rows) {
      const hit = inHead || r.textContent.toLowerCase().includes(q);
      r.hidden = !hit;
      any ||= hit;
    }
    g.hidden = !any;
  }
  const box = c.querySelector('.settings');
  box.classList.toggle('one', !!page && !q && shown === 1); // заголовок страницы и единственной группы не повторяем
  for (const b of c.querySelectorAll('.set-blocks')) {
    b.hidden = !!q || !!page || b.dataset.tab !== tab;
    let some = 0;
    for (const x of b.children) { x.hidden = !isPage(pageById(b.dataset.tab, x.dataset.setpage)); if (!x.hidden) some++; }
    b.classList.toggle('single', some === 1);
    if (!some) b.hidden = true;
  }
  const ph = c.querySelector('.set-ph');
  ph.hidden = !page || !!q;
  if (page) ph.querySelector('h2').textContent = tl(page.name);
  for (const b of c.querySelectorAll('[data-settab]')) b.classList.toggle('on', !q && b.dataset.settab === tab);
  for (const b of c.querySelectorAll('[data-setmode]')) b.classList.toggle('on', b.dataset.setmode === (simple ? 'simple' : 'fine'));
  const note = c.querySelector('.set-more');
  note.hidden = !more || !!q;
  if (more) note.querySelector('span').textContent = tl(`Ещё настроек здесь: ${more}`);
  c.querySelector('.set-empty').hidden = !q || !!c.querySelector('.set-group:not([hidden])');
}

/** Новое содержимое въезжает с той стороны, куда идём: вперёд — справа, назад — слева. */
function slideIn(c, dir) {
  if (settings.animations === false || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const list = [...c.querySelectorAll('.set-ph, .set-group, .set-blocks, .set-more')].filter((x) => !x.hidden);
  for (const el of list) {
    for (const a of el.getAnimations()) if (a.id === 'set') a.cancel();
    el.animate([{ opacity: 0, translate: dir ? `${dir * 22}px 0` : '0 8px' }, { opacity: 1, translate: '0 0' }], { id: 'set', duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

/** Если шапка уже уехала, остаёмся под вкладками, а не прыгаем в самый верх. */
function rest(c) {
  // У «липкой» панели offsetTop равен текущей прокрутке, поэтому место берём у соседа перед ней.
  const head = c.querySelector('.view-head'), top = head ? head.offsetTop + head.offsetHeight : 0;
  if (c.scrollTop > top) c.scrollTop = top;
}

export function openSetPage(id, c = $('#content')) {
  const p = pageById(S.setTab, id);
  if (!p) return;
  S.setScroll = c.scrollTop;
  S.setPage = id;
  S.setOpen = null;
  applySettingsFilter(c);
  rest(c);
  slideIn(c, 1);
  c.querySelector('[data-setback]').focus({ preventScroll: true });
}

/** «Назад» со страницы к блокам. false — возвращаться некуда. */
export function settingsBack() {
  if (S.view.name !== 'settings' || !S.setPage || S.setQuery) return false;
  const c = $('#content'), was = S.setPage;
  S.setPage = '';
  S.setOpen = null;
  applySettingsFilter(c);
  c.scrollTop = S.setScroll || 0;
  slideIn(c, -1);
  c.querySelector(`.set-blocks:not([hidden]) [data-setpage="${was}"]`)?.focus({ preventScroll: true });
  return true;
}

export function openSetTab(id, c = $('#content')) {
  const same = S.setTab === id, inner = !!S.setPage;
  S.setTab = id;
  S.setPage = '';
  S.setQuery = '';
  S.setOpen = null;
  S.setScroll = 0;
  c.querySelector('#set-q').value = '';
  applySettingsFilter(c);
  rest(c);
  if (!same || inner) slideIn(c, same ? -1 : 0);
}

/** Простые или тонкие настройки (1.40). Сами значения не меняются — только сколько строк видно. */
export function setSettingsMode(mode) {
  settings.setMode = mode === 'simple' ? 'simple' : 'fine';
  S.setOpen = null;
  saveSettings();
  if (S.view.name !== 'settings') return;
  const c = $('#content');
  applySettingsFilter(c);
  slideIn(c, 0);
}

/** Открыть настройки сразу на нужной странице, а в ней — на нужной строке, и подсветить её. */
export function showSetting(tab, label, page = '') {
  go('settings');
  S.setTab = tab;
  S.setPage = page;
  S.setQuery = '';
  S.setScroll = 0;
  $('#set-q').value = '';
  applySettingsFilter($('#content'));
  if (!label) return;
  const want = new Set([label, tl(label)]);
  const r = [...document.querySelectorAll('#content .set-row')].find((x) => want.has((x.querySelector('.lbl > div')?.firstChild?.textContent || '').trim()) && x.closest('.set-group').dataset.tab === tab);
  if (!r) return;
  // В простом виде этой строки может не быть на экране: открываем её одну, остальное не разворачиваем (1.40).
  if (r.dataset.fine && isSimple()) { (S.setOpen ||= new Set()).add(r.dataset.key); applySettingsFilter($('#content')); }
  glideInto($('#content'), r, { center: true, near: 1, tau: 110 });
  r.classList.add('found');
  setTimeout(() => r.classList.remove('found'), 2400);
}

/** Сообщение с кнопкой «Открыть»: ведёт сразу к нужной настройке, а не рассказывает, где она. */
export function toastGo(text, tab, page = '', label = '') {
  toast(text, 5000);
  const b = document.createElement('button');
  b.className = 'toast-undo';
  b.textContent = tl('Открыть');
  b.setAttribute('data-noi18n', '');
  b.onclick = () => { $('#toast').classList.remove('show'); showSetting(tab, label, page); };
  $('#toast').append(b);
  $('#toast').classList.add('act');
}
