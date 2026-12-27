// Glow для ПК — setpages.js (1.40.2, 1.40.4): настройки по блокам.
// Внутри вкладки — кнопки-блоки, каждый раскрывается на месте; «Раскрыть все» показывает всё сразу.
// Сами строки живут в settings.js, здесь только то, какая группа где лежит и что сейчас видно.

import { hasScene } from './expstage.js';
import { glideInto } from './glide.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { S, saveSettings, settings } from './state.js';
import { STYLES } from './theme.js';
import { $, esc, toast } from './util.js';
import { go } from './views.js';
import { WEATHER } from './weather.js';
import { world3dNow } from './world3d.js';

const COLOR_FROM = { cover: 'Из обложки', custom: 'Свой', mix: 'Смешать' };
const styleNow = () => (STYLES[settings.style] ? STYLES[settings.style].name : '');

/**
 * Вкладки. top — группы, которые видны сразу; pages — кнопки-блоки.
 * now — что выбрано сейчас, коротко. big — блок остаётся блоком и в простом виде
 * (остальные там из одной-двух строк, их показываем сразу).
 */
export const SET_TABS = [
  { id: 'look', name: 'Вид', icon: 'palette', top: ['Режим Glow', 'Язык'], pages: [
    { id: 'style', name: 'Стиль', icon: 'palette', text: 'Готовые, свои и из картинки', groups: ['Мои стили', 'Стиль', 'Material You'], now: styleNow, big: true },
    { id: 'exp', name: 'Экспериментальные', icon: 'scene', text: 'Тетрадь, граффити, VHS, кинцуги', groups: ['Экспериментальные'], now: () => (hasScene() ? styleNow() : ''), big: true },
    { id: 'color', name: 'Цвет', icon: 'drop', text: 'Акцент, палитра и контраст', groups: ['Цвет'], now: () => (STYLES[settings.style]?.md3 ? '' : COLOR_FROM[settings.accentMode]) },
    { id: 'light', name: 'Свет и стекло', icon: 'sun', text: 'Единый свет, преломление, живая краска', groups: ['Свет и материал', 'Стекло'] },
    { id: 'anim', name: 'Анимации', icon: 'ymwave', text: 'Свечение, прокрутка, кнопки, заставка', groups: ['Свечение и анимации', 'Живой интерфейс'], now: () => (settings.animations === false ? 'Выключены' : '') },
    { id: 'now', name: 'Экран плеера', icon: 'expand', text: 'Сцена, фон, полоса трека, качество графики', groups: ['Экран воспроизведения'] },
    { id: 'desks', name: 'Вкладки и рабочие места', icon: 'desk', text: 'Два окна рядом, «Слушаю», «Разбираю», «Играю»', groups: ['Вкладки и рабочие места'], now: () => (settings.desk ? { listen: 'Слушаю', sort: 'Разбираю музыку', game: 'Играю' }[settings.desk] : ''), big: true },
    { id: 'lists', name: 'Списки треков', icon: 'queue', text: 'Размер, метка качества, столбцы, круговое меню', groups: ['Списки треков'] },
    { id: 'cover', name: 'Обложка', icon: 'album', text: 'Движение, объём, частицы, видео', groups: ['Обложка'] },
    { id: 'words', name: 'Текст песни', icon: 'lyrics', text: 'Караоке по словам, перевод, настроение', groups: ['Текст песни'] },
    { id: 'beat', name: 'Реакция на музыку', icon: 'stats', text: 'Визуализатор, свет по инструментам, частицы', groups: ['Glow понимает музыку', 'Визуализатор', 'Свет по инструментам', 'Частицы и удары'] },
    { id: 'weather', name: 'Погода и праздники', icon: 'cloud', text: 'Дождь, снег, сезоны и редкие дни', groups: ['Погода и сезон', 'Праздники'], now: () => WEATHER[settings.weather] },
    { id: 'auto', name: 'Смена стиля', icon: 'refresh', text: 'Под жанр альбома или время суток', groups: ['Стиль под жанр альбома', 'Стиль по времени суток'], now: () => (settings.genreOn || settings.todOn ? 'Включена' : '') },
    { id: 'sets', name: 'Профили визуала', icon: 'copy', text: 'Весь вид одним нажатием', groups: ['Профили визуала'] },
    { id: 'icon', name: 'Иконка приложения', icon: 'pc', text: 'В окне, на панели задач и у ярлыков', groups: ['Иконка приложения'] },
  ] },
  { id: 'player', name: 'Звук и плеер', icon: 'eq', pages: [
    { id: 'sound', name: 'Звук и громкость', icon: 'eq', text: 'Эквалайзер, места, объёмный звук, ночной режим', groups: ['Звук'] },
    { id: 'hear', name: 'Твой слух', icon: 'ear', text: 'Проверка слуха, слепой тест, шум комнаты', groups: ['Твой слух'], now: () => (settings.earFix && settings.earFix.on ? 'Включена' : '') },
    { id: 'old', name: 'Старые записи', icon: 'magic', text: 'Вернуть верха и удары', groups: ['Старые записи'], now: () => (settings.restoreHigh || settings.restorePunch ? 'Включены' : '') },
    { id: 'out', name: 'Вывод звука', icon: 'speaker', text: 'Устройства, ядро, эксклюзивный режим', groups: ['Вывод звука'] },
    { id: 'trans', name: 'Переходы между треками', icon: 'shuffle', text: 'Без пауз, кроссфейд, диджей', groups: ['Переходы между треками'] },
    { id: 'queue', name: 'Что играет дальше', icon: 'queue', text: 'Умный микс, похожие, продолжение', groups: ['Что играет дальше'] },
    { id: 'scan', name: 'Анализ музыки', icon: 'stats', text: 'Разбор медиатеки в фоне, темп и тональность', groups: ['Анализ музыки'] },
    { id: 'karaoke', name: 'Караоке', icon: 'mic', text: 'Модель, чем считать, готовые голоса', groups: ['Караоке'] },
    { id: 'ears', name: 'Защита слуха', icon: 'headphones', text: 'Недельная доза громкости', groups: ['Защита слуха'] },
  ] },
  { id: 'library', name: 'Медиатека', icon: 'folder', pages: [
    { id: 'folders', name: 'Папки с музыкой', icon: 'folder', text: 'Где искать треки', groups: ['Медиатека'], now: () => (settings.folders.length ? String(settings.folders.length) : '') },
    { id: 'tidy', name: 'Порядок в медиатеке', icon: 'check', text: 'Капсулы времени, дубликаты, импорт', groups: ['Порядок в медиатеке'] },
    { id: 'nav', name: 'Боковое меню', icon: 'sidebar', text: 'Вид, порядок и свои группы', groups: ['Боковое меню'] },
  ] },
  { id: 'online', name: 'Онлайн', icon: 'globe', top: ['Интернет'], pages: [
    { id: 'texts', name: 'Тексты и обложки', icon: 'lyrics', text: 'Папка с .lrc и поиск того, чего нет в файле', groups: ['Тексты и обложки'] },
    { id: 'yandex', name: 'Яндекс Музыка', icon: 'ymwave', text: '«Моя волна», лайки и плейлисты', groups: ['Яндекс Музыка'], now: () => (settings.ymOn ? 'Включена' : '') },
    { id: 'scrob', name: 'Скробблинг и Discord', icon: 'users', text: 'Last.fm, ListenBrainz, статус', groups: ['Скробблинг', 'Discord'] },
    { id: 'proxy', name: 'Прокси', icon: 'globe', text: 'Если сервисы не открываются', groups: ['Прокси'] },
  ] },
  { id: 'extra', name: 'Доп. контент', icon: 'box', pages: [
    { id: 'ear', name: 'Слух Glow', icon: 'headphones', text: 'Понимает настроение музыки и слов', groups: ['Слух Glow'], big: true },
    { id: 'voice', name: 'Голосовое управление', icon: 'voice', text: 'Команды голосом без интернета', groups: ['Голосовое управление'], big: true },
    { id: 'radio', name: 'Радио Glow', icon: 'tower', text: 'Ведущий между песнями, без интернета', groups: ['Радио Glow'], big: true },
    { id: 'w3d', name: '3D-дом', icon: 'scene', text: 'Полная версия или Lite, проверка скорости', groups: ['3D-дом'], now: world3dNow, big: true },
    { id: 'karmodel', name: 'Модель караоке', icon: 'mic', text: 'Отделяет голос от музыки', groups: ['Модель караоке'], big: true },
    { id: 'parts', name: 'Пульт по инструментам', icon: 'eq', text: 'Голос, барабаны, бас и остальное отдельно', groups: ['Пульт по инструментам'], big: true },
    { id: 'asr', name: 'Модели автосубтитров', icon: 'speech', text: 'Распознают речь в видео без интернета', groups: ['Модели автосубтитров'], big: true },
  ] },
  { id: 'outside', name: 'За окном', icon: 'wall', pages: [
    { id: 'lights', name: 'Подсветка в такт', icon: 'sun', text: 'Клавиатура, лента и лампы под музыку', groups: ['Подсветка в такт'], now: () => (settings.lightsOn ? 'Включена' : ''), big: true },
    { id: 'wall', name: 'Живые обои', icon: 'pc', text: 'Картина и песня за значками рабочего стола', groups: ['Живые обои'], now: () => (settings.wallOn ? 'Включены' : ''), big: true },
    { id: 'saver', name: 'Заставка', icon: 'moon', text: 'Когда за компьютером никого нет', groups: ['Заставка'], now: () => (settings.saverOn ? 'Включена' : ''), big: true },
    { id: 'obs', name: 'Виджет для OBS', icon: 'cast', text: 'Что играет, для стрима и записи', groups: ['Виджет для OBS'], now: () => (settings.obsOn ? 'Включён' : ''), big: true },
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
  'Режим Glow': true, Язык: true, Стиль: true, Экспериментальные: true, Цвет: ['Откуда брать цвет', 'Палитра из обложки', 'Светлая или тёмная'],
  'Свечение и анимации': ['Сила свечения', 'Анимации'], 'Погода и сезон': ['Что за окном', 'Город'],
  Звук: ['Эквалайзер, усиление, баланс', 'Ночной режим'], 'Вывод звука': ['Устройство вывода'], 'Переходы между треками': ['Плавный переход между треками'],
  'Что играет дальше': ['Продолжать похожими', 'Продолжать с места'],
  Медиатека: ['Папки с музыкой', 'Следить за папками'], 'Порядок в медиатеке': ['Плейлисты из других плееров'], 'Боковое меню': true,
  Интернет: ['Без интернета'], 'Тексты и обложки': ['Тексты песен из интернета'], 'Яндекс Музыка': true, Скробблинг: ['Last.fm', 'ListenBrainz'], Discord: ['Статус «Слушает» в Discord'],
  Подсказки: ['Знакомить с функциями', 'Тур по Glow'], 'Трей и панель задач': ['Закрывать в трей'], 'Горячие клавиши': true, 'Обмен с Android': true, '3D-дом': true, 'Модель караоке': true, 'Пульт по инструментам': true, 'Твой слух': ['Проверка слуха', 'Оригинал или MP3?'], 'Списки треков': ['Размер строк', 'Размер карточек', 'Метка качества'], 'Слух Glow': true, 'Модели автосубтитров': true,
  'Подсветка в такт': ['Свет в такт музыке', 'Характер света', 'Яркость света', 'Устройства'], 'Живые обои': ['Музыка на рабочем столе', 'Картина обоев', 'Где обложка и название'],
  Заставка: ['Заставка Glow', 'Появляется через', 'Картина заставки'], 'Виджет для OBS': ['Песня в трансляции', 'Вид виджета', 'Адрес для OBS'],
  'Данные и резервные копии': ['Резервная копия'], 'О программе': true,
};
export const isSimple = () => settings.setMode === 'simple';
const headOf = (g) => g.querySelector('.heading').textContent.trim();
/** Есть ли у раздела кнопка-блок: в простом виде — только у больших, при «Раскрыть все» — ни у кого. */
const canFold = (p) => !!p && (!isSimple() || !!p.big);
const isPage = (p) => canFold(p) && !settings.setAll;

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
  return `<button class="set-block set-card" data-setpage="${p.id}" aria-expanded="false"><span class="sb-ic">${I[p.icon] || ''}</span><span class="sb-t"><b>${p.name}</b><span class="caption">${p.text}</span></span>${now ? `<span class="sb-now">${esc(now)}</span>` : ''}<span class="sb-go">${I.right}</span></button>`;
};

const foldHtml = (p) => `${blockHtml(p)}<div class="set-fold" data-fold="${p.id}"></div>`;

/** Раскрытые блоки: до выхода из настроек. settings.setAll — «Раскрыть все»: сплошной список с заголовками. */
const folds = () => (S.setFold ||= new Set());
const isOpen = (id) => folds().has(id);

/** Разложить группы по вкладкам и блокам. */
export function layoutSettings(c) {
  const box = c.querySelector('.settings');
  const groups = [...c.querySelectorAll('.set-group')].map((g) => ({ g, h: homeOf(headOf(g)) })).sort((a, b) => a.h.rank - b.h.rank);
  for (const { g, h } of groups) { g.dataset.tab = h.tab; g.dataset.page = h.page; }
  for (const t of SET_TABS) {
    const mine = groups.filter((x) => x.h.tab === t.id);
    for (const x of mine) if (!x.h.page) box.append(x.g);
    if (!t.pages.length) continue;
    box.insertAdjacentHTML('beforeend', `<div class="set-blocks" data-tab="${t.id}"><button class="set-all" data-setall><span></span>${I.down}</button>${t.pages.map(foldHtml).join('')}</div>`);
    for (const x of mine) if (x.h.page) box.lastElementChild.querySelector(`[data-fold="${x.h.page}"]`).append(x.g);
  }
  box.insertAdjacentHTML('beforeend', '<div class="set-more" hidden><span data-noi18n></span><button class="btn" data-setmode="fine">Показать все</button></div>');
  markFine(c);
  applySettingsFilter(c);
}

/** Что видно: блоки вкладки и раскрытое в них или, если идёт поиск, все строки, где он нашёлся. */
export function applySettingsFilter(c) {
  const q = (S.setQuery || '').trim().toLowerCase(), simple = isSimple(), tab = S.setTab;
  const opened = (r) => !!S.setOpen && S.setOpen.has(r.dataset.key);
  let more = 0;
  for (const g of c.querySelectorAll('.set-group')) {
    const rows = [...g.querySelectorAll('.set-row, .styles-grid > *')];
    const own = pageById(g.dataset.tab, g.dataset.page);
    if (!q) {
      const here = g.dataset.tab === tab && (!isPage(own) || isOpen(own.id));
      g.hidden = !here || (simple && !!g.dataset.fine && !rows.some(opened));
      for (const r of rows) {
        r.hidden = simple && !!r.dataset.fine && !opened(r);
        if (r.hidden && here) more++;
      }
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
  for (const b of c.querySelectorAll('.set-blocks')) {
    let blocks = 0, any = 0, can = 0;
    for (const f of b.querySelectorAll('.set-fold')) {
      const x = f.previousElementSibling, p = pageById(b.dataset.tab, f.dataset.fold);
      x.hidden = !!q || !isPage(p);
      x.classList.toggle('open', isOpen(p.id));
      x.setAttribute('aria-expanded', String(isOpen(p.id)));
      const seen = [...f.children].filter((g) => !g.hidden);
      f.hidden = !seen.length;
      for (const g of seen) g.classList.toggle('flat', !q && !canFold(p)); // подпись строки говорит сама за себя
      if (canFold(p)) can++;
      if (!x.hidden) blocks++;
      any += seen.length;
    }
    b.hidden = b.dataset.tab !== tab && !q ? true : !blocks && !any;
    b.classList.toggle('single', blocks === 1);
    const all = b.querySelector('.set-all');
    all.hidden = !!q || can < 2;
    all.classList.toggle('open', !!settings.setAll);
    all.firstElementChild.textContent = tl(settings.setAll ? 'Свернуть все' : 'Раскрыть все');
  }
  for (const g of c.querySelectorAll('.settings > .set-group')) g.classList.toggle('flat', !q && tab !== 'about');
  for (const b of c.querySelectorAll('[data-settab]')) b.classList.toggle('on', !q && b.dataset.settab === tab);
  for (const b of c.querySelectorAll('[data-setmode]')) b.classList.toggle('on', b.dataset.setmode === (simple ? 'simple' : 'fine'));
  const note = c.querySelector('.set-more');
  note.hidden = !more || !!q;
  if (more) note.querySelector('span').textContent = tl(`Ещё настроек здесь: ${more}`);
  c.querySelector('.set-empty').hidden = !q || !!c.querySelector('.set-group:not([hidden])');
}

const still = () => settings.animations === false || matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

/** Содержимое вкладки мягко проявляется. */
function slideIn(c) {
  if (still()) return;
  const list = [...c.querySelectorAll('.settings > .set-group, .set-blocks, .set-more')].filter((x) => !x.hidden);
  for (const el of list) {
    for (const a of el.getAnimations()) if (a.id === 'set') a.cancel();
    el.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { id: 'set', duration: 260, easing: EASE });
  }
}

/**
 * Раскрыть или свернуть блок. Раскладка меняется один раз, а едет всё через translate и clip-path:
 * соседи съезжают ровно на высоту содержимого, и оно открывается вслед за ними.
 */
export function toggleFold(id, c = $('#content')) {
  const f = c.querySelector(`.set-blocks[data-tab="${S.setTab}"] [data-fold="${id}"]`);
  if (!f) return;
  const open = !isOpen(id);
  for (const a of f.closest('.settings').getAnimations({ subtree: true })) if (a.id === 'fold') a.cancel();
  const flip = () => { if (open) folds().add(id); else folds().delete(id); applySettingsFilter(c); };
  if (still()) { flip(); return; }
  const parts = () => [...f.parentNode.children, c.querySelector('.set-more')].filter((x) => x !== f && !x.hidden);
  const tops = () => new Map(parts().map((x) => [x, x.offsetTop + (x.classList.contains('set-more') ? 0 : f.parentNode.offsetTop)]));
  const was = tops();
  const h0 = f.offsetHeight;
  flip();
  const now = tops(), h = open ? f.offsetHeight : h0;
  const opt = { id: 'fold', duration: Math.min(420, 240 + h / 8), easing: EASE };
  for (const [x, y] of now) {
    const d = (was.get(x) ?? y) - y;
    if (d) x.animate([{ translate: `0 ${d}px` }, { translate: '0 0' }], opt);
  }
  if (open) f.animate([{ clipPath: 'inset(0 -40px 100% -40px)', opacity: 0 }, { clipPath: 'inset(0 -40px -40px -40px)', opacity: 1 }], opt);
}

/** «Раскрыть все» или «Свернуть все»: запоминается. */
export function toggleAllFolds(c = $('#content')) {
  settings.setAll = !settings.setAll;
  folds().clear();
  saveSettings();
  applySettingsFilter(c);
  slideIn(c);
}

/** Если шапка уже уехала, остаёмся под вкладками, а не прыгаем в самый верх. */
function rest(c) {
  // У «липкой» панели offsetTop равен текущей прокрутке, поэтому место берём у соседа перед ней.
  const head = c.querySelector('.view-head'), top = head ? head.offsetTop + head.offsetHeight : 0;
  if (c.scrollTop > top) c.scrollTop = top;
}

/** Esc: свернуть блок, раскрытый последним. false — сворачивать нечего. */
export function settingsBack() {
  if (S.view.name !== 'settings' || S.setQuery || settings.setAll) return false;
  const id = [...folds()].filter((x) => pageById(S.setTab, x)).pop();
  if (!id) return false;
  toggleFold(id);
  $('#content').querySelector(`.set-blocks:not([hidden]) [data-setpage="${id}"]`)?.focus({ preventScroll: true });
  return true;
}

export function openSetTab(id, c = $('#content')) {
  const same = S.setTab === id && !S.setQuery;
  S.setTab = id;
  S.setQuery = '';
  S.setOpen = null;
  c.querySelector('#set-q').value = '';
  applySettingsFilter(c);
  rest(c);
  if (!same) slideIn(c);
}

/** Простые или тонкие настройки (1.40). Сами значения не меняются — только сколько строк видно. */
export function setSettingsMode(mode) {
  settings.setMode = mode === 'simple' ? 'simple' : 'fine';
  S.setOpen = null;
  saveSettings();
  if (S.view.name !== 'settings') return;
  const c = $('#content');
  applySettingsFilter(c);
  slideIn(c);
}

/** Открыть настройки с нужным раскрытым блоком, доехать до нужной строки и подсветить её. */
export function showSetting(tab, label, page = '') {
  go('settings');
  S.setTab = tab;
  folds().clear();
  if (page) folds().add(page);
  S.setQuery = '';
  $('#set-q').value = '';
  applySettingsFilter($('#content'));
  if (!label) {
    const b = page && document.querySelector(`#content .set-blocks:not([hidden]) :is([data-setpage="${page}"], [data-fold="${page}"]):not([hidden])`);
    if (b) glideInto($('#content'), b, { near: 1, tau: 110 });
    return;
  }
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
