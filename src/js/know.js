// Glow для ПК — know.js (2.0): «Что умеет Glow». Карточки возможностей: что это, как читать,
// живой пример и «Попробовать». Отметка «Ещё не пробовали» гаснет сама. Всё хранится только на этом ПК.

import { openEarTest } from './eartest.js';
import { openPlaces, partsOn } from './places.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { karaokeOn, openKaraoke } from './karaoke.js';
import { kinoOn, toggleKino } from './kinetic.js';
import { openClipMaker } from './clip.js';
import { toDesk } from './desks.js';
import { togglePane } from './pane.js';
import { openTab, tabsOn } from './tabs.js';
import { milkOn, toggleMilk } from './milkshow.js';
import { openNow } from './player.js';
import { togglePalette } from './palette.js';
import { printPath } from './pure.js';
import { showSetting } from './setpages.js';
import { mapNow, onMap, songTime } from './songmap.js';
import { S, curTrack, engine, meta, saveMeta, settings } from './state.js';
import { EXP_STYLES } from './expstage.js';
import { viewHead } from './ui.js';
import { $, $$, esc, picSrc, plural, toast } from './util.js';
import { vinylOn } from './vinyl.js';
import { go, render } from './views.js';
import { openWorld } from './world3d.js';

const song = (f) => () => { if (curTrack()) f(); else toast('Сначала включи песню'); };
const album = () => { const t = curTrack(); if (t && t._album && S.albumByKey.has(t._album)) go('album', t._album); else go('albums'); };

/** Пример, пока ничего не играет: придуманная песня с тихим вступлением и двумя припевами. */
const DEMO = (() => {
  const en = Array.from({ length: 400 }, (_, i) => { const x = i / 400, loud = (x > 0.28 && x < 0.44) || (x > 0.62 && x < 0.86); return Math.round((loud ? 215 : x < 0.08 || x > 0.94 ? 50 : 120) + 22 * Math.sin(i * 1.7) * Math.sin(i * 0.31)); });
  const print = Array.from({ length: 600 }, (_, i) => { const e = en[Math.floor((i % 200) * 2)]; return Math.round(e * [0.95, 0.7, 0.5][Math.floor(i / 200)] * (0.75 + 0.25 * Math.sin(i * 0.9))); });
  return { dur: 200, en, print, drops: [{ t: 56, p: 1 }, { t: 124, p: 1 }] };
})();
const now = () => mapNow() || DEMO;

const printDemo = () => { const m = now(); return `<svg class="kn-print" viewBox="0 0 520 74" preserveAspectRatio="none" aria-hidden="true"><path class="off" d="${printPath(m.print, 520, 74)}"/><g class="kn-cut"><path d="${printPath(m.print, 520, 74)}"/></g></svg>`; };
const directDemo = () => {
  const m = now(), n = 64, w = m.en.length / n;
  const bars = Array.from({ length: n }, (_, i) => { let v = 0; for (let k = Math.floor(i * w); k < (i + 1) * w; k++) v = Math.max(v, m.en[k] || 0); return `<i style="--h:${(0.12 + 0.88 * v / 255).toFixed(2)}"></i>`; }).join('');
  return `<div class="kn-bars">${bars}${(m.drops || []).slice(0, 6).map((d) => `<b style="left:${(d.t / m.dur * 100).toFixed(1)}%"></b>`).join('')}<u></u></div>`;
};

/** [id, иконка, название, что это, как читать, пример, кнопка, что сделать, пробовали ли]. */
const CARDS = [
  ['world3d', 'scene', '3D-дом', 'Комната, где играет твоя музыка: альбомы стоят на полке, пластинку можно взять и поставить на диск. За дверью машина, концерт и мир альбома.',
    'WASD — ходить, мышь — смотреть, E — взять или нажать, X — присесть, пробел — прыгнуть, Esc — меню.', () => '<div class="kn-pic" style="background-image:url(3d/img/room.webp)"><span class="kn-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span></div>', 'Войти', () => openWorld(), () => settings.w3dSeen],
  ['print', 'edit', 'Почерк трека', 'Линия, которую рисует сама песня. У каждой своя, как подпись.',
    'Слева начало, справа конец. Широкие петли — бас, высота линии — середина, мелкая дрожь — тарелки. Где линия тонкая, там тихо.', printDemo, 'Поставить на полосу', () => showSetting('look', 'Полоса перемотки', 'now'), () => settings.seekLook === 'print'],
  ['director', 'stats', 'Режиссёр', 'Glow знает, где у песни куплет, а где дроп, и ведёт свет: перед ударом всё гаснет, на ударе вспыхивает.',
    'Столбики — громкость по ходу песни. Яркие отметки сверху — дропы, туда режиссёр ведёт свет. Черта — где песня сейчас.', directDemo, 'Открыть плеер', song(() => openNow()), () => S.nowOpen && settings.director !== false],
  ['dj', 'shuffle', 'Диджей', 'Сводит соседние песни по долям: подгоняет темп и меняет басы местами на сильной доле. Внутри альбома не вмешивается.',
    'Когда идёт сведение, внизу появляется табличка: сколько тактов оно длится и какой был и стал темп.', () => '<div class="kn-dj"><i></i><i></i><b></b></div>', 'Включить', () => showSetting('player', 'Диджей', 'trans'), () => settings.dj],
  ['karaoke', 'mic', 'Караоке', 'Убирает голос из любой песни или оставляет только его. Нужна модель, она скачивается один раз.',
    'Ползунок голоса: слева тишина, справа как в оригинале. Процент показывает, какая часть песни уже разобрана.', () => '<div class="kn-kar"><i></i><i></i></div>', 'Открыть', song(() => openKaraoke($('#b-karaoke'))), () => karaokeOn()],
  ['kino', 'kino', 'Кинотекст', 'Слова песни во весь экран, у каждого стиля свой характер.', 'Включается клавишей T на экране плеера. Нужен синхронный текст.', () => '<div class="kn-kino"><span>каждое</span> <span>слово</span> <span>вовремя</span></div>', 'Показать', song(() => { if (!S.nowOpen) openNow(); toggleKino(true); }), () => kinoOn()],
  ['milk', 'milk', 'Визуализатор', 'Живая картина в цветах обложки. Она слушает не только удары, но и настроение: грустная песня идёт дождём, а на крике картину рвёт.',
    'Внизу видно, что Glow услышал: «тоска», «ярость», «нежность». Клавиши [ и ] меняют сцену, P закрепляет, F разворачивает на весь экран.', () => '<div class="kn-milk"><i></i><i></i><i></i></div>', 'Открыть', song(() => { if (!S.nowOpen) openNow(); toggleMilk(true); }), () => milkOn()],
  ['inst', 'sun', 'Свет по инструментам', 'У бочки, баса, малого, тарелок, голоса и мелодии свои прожекторы.',
    'Бочка бьёт снизу, малый режет лучами, тарелки искрят сверху, голос светит вокруг обложки. Любой прожектор можно погасить.', () => '<div class="kn-inst"><i></i><i></i><i></i><i></i><i></i><i></i></div>', 'Настроить', () => showSetting('look', 'Свет по инструментам', 'beat'), () => settings.instLight === true],
  ['clip', 'cam', 'Клип одной кнопкой', 'Видео на 15–60 секунд из любой песни: для Reels, TikTok и друзей. Лучшее место Glow находит сам.',
    'Полоска внизу — вся песня, окошко — то, что попадёт в клип. Файл ложится в папку «Видео», никуда не отправляется.', () => '<div class="kn-clip"><b></b></div>', 'Снять', song(() => openClipMaker()), () => settings.clipMade > 0],
  ['sky', 'sky', 'Карта музыки', 'Вся медиатека — ночное небо. Песня — звезда, похожие стоят рядом, жанры собираются в созвездия.',
    'Колесо приближает, щелчок включает песню. «Проложить путь» — проведи линию, и песни на ней станут плейлистом с плавным переходом настроения.', () => '<div class="kn-sky">' + Array.from({ length: 34 }, (_, i) => `<i style="left:${(i * 37.7) % 100}%;top:${(i * 61.3) % 100}%;--s:${1 + (i % 4)}px"></i>`).join('') + '</div>', 'Открыть карту', () => go('sky'), () => S.view.name === 'sky'],
  ['ask', 'search', 'Поиск своими словами', 'Опиши музыку, а не название: «спокойное без слов», «быстрый рок после 2010», «похоже на Muse».',
    'Под запросом видно, как Glow его понял. Удачный поиск можно сохранить подборкой, она обновляется сама.', () => '<div class="kn-ask"><b></b><span></span><span></span><span></span></div>', 'Попробовать', () => { const s = document.querySelector('#search'); s.focus(); s.select(); }, () => S.askTried],
  ['voice', 'voice', 'Голосовое управление', 'Скажи «включи похожее» или «таймер сна на полчаса». Интернет не нужен.',
    'Кнопка с волной вверху или Ctrl+Пробел. Когда договоришь, Glow поймёт сам.', () => '<div class="kn-voice"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>', 'Настроить', () => showSetting('extra', 'Голосовые команды', 'voice'), () => settings.voice],
  ['pane', 'split', 'Два окна рядом', 'Слева медиатека, справа плейлист или очередь. Песни перетаскиваются прямо на нужное место.',
    'Ctrl+\\ открывает второе окно. Название вверху выбирает, что в нём показать.', () => '<div class="kn-cols"><i></i><i></i></div>', 'Открыть рядом', () => { if (!settings.paneOn) togglePane(true); go('tracks'); }, () => settings.paneOn || !!settings.paneSrc],
  ['tabs', 'tab', 'Вкладки', 'Как в браузере: альбом в одной, плейлист в другой. Каждая помнит место, где ты остановился.',
    'Средняя кнопка мыши по альбому или разделу открывает его в новой вкладке. Ctrl+W закрывает, Ctrl+Shift+T возвращает.', () => '<div class="kn-cols"><i></i><i></i><i></i></div>', 'Новая вкладка', () => openTab(), () => tabsOn()],
  ['desks', 'desk', 'Рабочие места', '«Слушаю», «Разбираю музыку», «Играю»: у каждого свои панели, столбцы и размер окна.',
    'Alt+1–4 или кнопка вверху справа. Поменяй что угодно, место это запомнит.', () => '<div class="kn-cols"><i></i><i></i><i></i><i></i></div>', 'Попробовать', () => toDesk('sort'), () => !!settings.desk || Object.keys(settings.desks || {}).length > 0],
  ['cols', 'columns', 'Свои столбцы', 'Список треков показывает то, что нужно тебе: темп, год, жанр, битрейт, дату добавления.',
    'Правый щелчок по шапке списка открывает выбор. Когда окно узкое, лишние столбцы прячутся сами.', () => '<div class="kn-cols"><i></i><i></i><i></i><i></i></div>', 'К трекам', () => go('tracks'), () => Array.isArray(settings.trackCols)],
  ['vinyl', 'album', 'Режим винила', 'Альбом целиком: без перемоток и пропусков, а между сторонами пластинку надо перевернуть.',
    'Табличка внизу показывает сторону и номер песни на ней. Крестик снимает пластинку.', () => '<div class="kn-disc"><i>A</i></div>', 'К альбому', album, () => vinylOn()],
  ['capsule', 'timer', 'Капсула времени', 'Песня исчезает из Glow и возвращается сюрпризом через месяц, год или три. Можно оставить себе записку.',
    'Правый клик по треку → «В капсулу времени». Файл не двигается, а открыть можно и раньше: Настройки → Медиатека.', () => '<div class="kn-cap"><span class="cap-orb"></span></div>', 'К трекам', () => go('tracks'), () => (meta.capsules || []).length > 0],
  ['flow', 'flow', 'Glow Flow', 'Свои правила из кубиков: «если вечер, то тише», «если наушники, то другой эквалайзер». Работают на телефоне.',
    'Слева событие, дальше условия, справа действие. Точка бежит по проводу в ту сторону, куда идёт сигнал.', () => '<div class="kn-flow"><i>Если</i><u></u><i>и</i><u></u><i>то</i></div>', 'Открыть', () => go('flow'), () => !!settings.flow],
  ['lab', 'palette', 'Design Lab', 'Мастерская вида: собери свой экран плеера на ПК и тему для телефона.', 'Тяни детали мышью, справа их настройки. Готовое сохраняется файлом, им можно поделиться.', () => '<div class="kn-lab"><i></i><i></i><i></i><i></i></div>', 'Открыть', () => go('lab'), () => !!settings.playerLook || !!settings.labPhone || (settings.labPresets || []).length > 0],
  ['palette', 'search', 'Одна строка на всё', 'Ctrl+K находит песни, настройки и действия. Можно писать своими словами и даже не в той раскладке.', 'Стрелки выбирают, Enter включает.', () => '<div class="kn-pal"><kbd>Ctrl</kbd><kbd>K</kbd><span>таймер 30</span></div>', 'Открыть', () => togglePalette(), () => false],
  ['wall', 'wall', 'Стена обложек', 'Вся музыка одним полотном. Двойной щелчок включает альбом.', 'Тяни мышью, колесом приближай.', () => `<div class="kn-wall">${S.albums.filter((a) => a.cover).slice(0, 12).map((a) => `<i style="background-image:url('${esc(picSrc(a.cover, 128))}')"></i>`).join('') || '<i></i>'.repeat(12)}</div>`, 'Открыть', () => go('wall'), () => S.view.name === 'wall'],
  ['exp', 'compass', 'Стили со сценой', 'Тетрадь, граффити, VHS и кинцуги: настоящие материалы вместо обычного экрана песни.', 'Переключить сцену и обычный вид можно кнопкой вверху экрана плеера.', () => `<div class="kn-pic" style="background-image:url(img/vh_room.webp)"></div>`, 'Выбрать', () => showSetting('look', 'Сцена во весь экран плеера', 'exp'), () => EXP_STYLES.includes(settings.style)],
  ['places', 'place', 'Места', 'Музыка звучит как в машине, на вечеринке с огромными колонками, из старого радио, за стеной или в концертном зале. Эквалайзер не меняется.',
    'Кнопка рядом с эквалайзером. Правый щелчок по ней сразу возвращает обычный звук.', () => `<div class="kn-icons">${['car', 'party', 'radio', 'door', 'hall'].map((x) => `<i>${I[x]}</i>`).join('')}</div>`, 'Открыть «Места»', () => openPlaces($('#b-place'), 'place'), () => settings.place > 0],
  ['parts', 'eq', 'Пульт по инструментам', 'Ползунки для ударных, баса, голоса и остального. Можно убрать барабаны и играть самому или оставить один бас.',
    'Кнопка «Места» → «Инструменты». Нейросеть скачивается один раз, 84 МБ.', () => `<div class="kn-desk">${[0.9, 0.35, 0.7, 0.55].map((v) => `<i style="--v:${v}"></i>`).join('')}</div>`, 'Открыть пульт', () => openPlaces($('#b-place'), 'parts'), () => partsOn()],
  ['eartest', 'ear', 'Проверка слуха', 'Тихие гудки в каждое ухо, и Glow сам поправит звук под твой слух и твои наушники.',
    'Настройки → Звук и плеер → «Твой слух». Нужны наушники и тишина.', () => `<div class="kn-icons"><i>${I.ear}</i></div>`, 'Пройти проверку', openEarTest, () => !!settings.earFix],
  ['lights', 'sun', 'Подсветка в такт', 'Клавиатура, лента и лампы дышат цветами обложки: OpenRGB, WLED и Philips Hue.',
    'Настройки → «За окном» → «Найти». Когда выключишь, вернётся прежний режим света.', () => `<div class="kn-icons">${['keyboard', 'sun', 'pc'].map((x) => `<i>${I[x]}</i>`).join('')}</div>`, 'Настроить', () => showSetting('outside', '', 'lights'), () => settings.lightsOn],
  ['desk', 'pc', 'Живые обои и заставка', 'Сцена Glow с обложкой и строкой песни прямо на рабочем столе, а когда ты отошёл — на весь экран.',
    'Под игрой и развёрнутым окном обои не рисуются и ничего не тратят.', () => `<div class="kn-icons">${['wall', 'moon'].map((x) => `<i>${I[x]}</i>`).join('')}</div>`, 'Включить', () => showSetting('outside', '', 'wall'), () => settings.wallOn || settings.saverOn],
  ['obs', 'cast', 'Виджет для OBS', 'Что играет — прозрачной карточкой, строкой, пластинкой или спектром в твоей трансляции.',
    'Включи в настройках, скопируй адрес и добавь в OBS источник «Браузер».', () => `<div class="kn-icons"><i>${I.cast}</i></div>`, 'Настроить', () => showSetting('outside', '', 'obs'), () => settings.obsOn],
  ['share', 'store', 'Обмен стилями', 'Свой стиль, плеер или весь вид Glow — одним кодом в сообщении. Чужой можно примерить и вернуть как было.',
    'Каталог → «Поделиться» и «Вставить код».', () => `<div class="kn-icons"><i>${I.palette}</i><i>${I.right}</i><i>${I.users}</i></div>`, 'Открыть каталог', () => go('catalog'), () => !!settings.shareBy],
];
// ================= Пробовали ли =================

const tried = () => (meta.tried && typeof meta.tried === 'object' ? meta.tried : (meta.tried = {}));
export function markTried(id) {
  if (tried()[id]) return;
  tried()[id] = 1;
  saveMeta();
  const c = document.querySelector(`.kn-card[data-know="${id}"]`);
  if (c) c.classList.remove('fresh');
  count();
}
const sweep = () => { for (const c of CARDS) if (!tried()[c[0]]) try { if (c[8]()) markTried(c[0]); } catch { /* раздел ещё не готов */ } };
export const untried = () => CARDS.filter((c) => !tried()[c[0]]).map((c) => c[0]);

// ================= Раздел =================

let only = false, timer = 0;
function count() { const e = $('#kn-only'); if (e) { const n = untried().length; e.textContent = n ? `${tl('Ещё не пробовали')}: ${n}` : tl('Всё уже попробовано'); e.classList.toggle('on', only && n > 0); e.disabled = !n; } }

export function renderKnow(c, id) {
  sweep();
  c.innerHTML = viewHead({ title: 'Что умеет Glow', metaText: plural(CARDS.length, 'возможность', 'возможности', 'возможностей'), noCover: true, actions: false, extra: '<button class="chip" id="kn-only" data-noi18n></button>' })
    + `<div class="kn-grid">${CARDS.map(([k, icon, name, what, how, demo, act]) => `<article class="kn-card${tried()[k] ? '' : ' fresh'}" data-know="${k}"><div class="kn-demo">${demo()}</div>
      <div class="kn-body"><div class="kn-head">${I[icon]}<b>${name}</b><span class="kn-new">Ещё не пробовали</span></div><p>${what}</p><p class="kn-how"><b>Как читать.</b> ${how}</p><button class="btn" data-try="${k}">${act}</button></div></article>`).join('')}</div>`;
  count(); filter();
  clearInterval(timer);
  timer = setInterval(tick, 250);
  tick();
  if (id) { const el = $(`.kn-card[data-know="${id}"]`, c); if (el) { el.classList.add('pick'); requestAnimationFrame(() => el.scrollIntoView({ block: 'center' })); } }
}
function filter() { const f = only && untried().length; for (const el of $$('.kn-card')) el.hidden = !!f && !el.classList.contains('fresh'); }
function tick() {
  const g = $('.kn-grid');
  if (!g) { clearInterval(timer); return; }
  if (S.nowOpen || document.hidden) return;
  const m = mapNow(), x = m ? songTime() / (m.dur || engine.duration || 1) : (performance.now() / 2e4) % 1;
  g.style.setProperty('--at', Math.max(0, Math.min(1, x)).toFixed(4));
}

/** Подпись настройки → карточка: из окошка «?» можно перейти к подробному рассказу. */
export const KNOW_FOR = { 'Место': 'places', 'Нейросеть для пульта': 'parts', 'Проверка слуха': 'eartest', 'Полоса перемотки': 'print', 'Почерк трека в списках': 'print', 'Режиссёр': 'director', 'Диджей': 'dj', 'Длина сведения': 'dj', 'Чище: Kim Mel-Band RoFormer': 'karaoke', 'Быстрее: UVR-MDX-Net Inst HQ 5': 'karaoke', 'Сцена во весь экран плеера': 'exp', 'Версия 3D-дома': 'world3d', 'Открыть 3D-дом': 'world3d', 'Капсулы времени': 'capsule' };

export function initKnow() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-try], #kn-only');
    if (!b) return;
    if (b.id === 'kn-only') { only = !only; count(); filter(); return; }
    const c = CARDS.find((x) => x[0] === b.dataset.try);
    if (!c) return;
    if (c[0] === 'palette') markTried('palette');
    c[7]();
  });
  // Ctrl+K нажали сами.
  document.addEventListener('keydown', (e) => { if (e.ctrlKey && e.code === 'KeyK') markTried('palette'); });
  onMap(() => { for (const k of ['print', 'director']) { const el = $(`.kn-card[data-know="${k}"] .kn-demo`); if (el) el.innerHTML = CARDS.find((c) => c[0] === k)[5](); } });
  for (const n of ['advanced', 'statechange']) engine.addEventListener(n, sweep);
  setInterval(() => { if (!document.hidden) sweep(); }, 20000);
}
