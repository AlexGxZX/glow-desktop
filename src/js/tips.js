// Glow для ПК — tips.js (1.33): подсказки в интерфейсе.
// 1) Всплывашки при наведении: свои вместо системных title, с горячей клавишей.
// 2) Значки «?» у сложных настроек: по клику — пара строк, что это и когда включать.
// 3) Тур при первом запуске и точки «новое» у новых функций.
// Всё отключается в Настройках → Система → «Подсказки».
// Модуль не трогает settings на верхнем уровне (иначе цикл импортов → TDZ).

import { t } from './i18n.js';
import { S, engine, saveSettings, settings } from './state.js';
import { bye } from './glide.js';
import { KNOW_FOR } from './know.js';
import { go } from './views.js';
import { toggleShortNav } from './sidebar.js';

// ================= 1. Всплывашки =================

/** Подписи кнопок-иконок, у которых нет title: по id, по атрибутам, по значку. */
const BY_ID = {
  'n-shuffle': 'Перемешать (S)', 'n-prev': 'Назад (Ctrl+←)', 'n-next': 'Дальше (Ctrl+→)',
  'm-prev': 'Назад (Ctrl+←)', 'm-next': 'Дальше (Ctrl+→)',
  'queue-close': 'Закрыть очередь', 'sh-play': 'Играть всё', 'pb-cover': 'Экран воспроизведения',
};
const BY_ICON = {
  close: 'Закрыть', play: 'Играть', pause: 'Пауза', more: 'Ещё', trash: 'Удалить', plus: 'Добавить',
  search: 'Поиск', folder: 'Выбрать папку', refresh: 'Обновить', heart: 'В избранное', edit: 'Изменить',
};
const PLAY_IDS = new Set(['c-play', 'n-play', 'm-play']);
const FAV_IDS = new Set(['pb-fav', 'now-fav']);
const REPEAT_IDS = new Set(['c-repeat', 'n-repeat']);
const SHUFFLE_IDS = new Set(['c-shuffle', 'n-shuffle']);

const CAND = '[title], [data-tip], [aria-label], button, [data-icon]';
const KEY_RE = /^(.*?)\s*\(([^()]{1,18})\)$/;
const IS_KEY = /^(Ctrl|Alt|Shift|Win|Esc|Пробел|Space|Enter|Del|Tab|F\d{1,2}|[A-ZА-Я0-9←→↑↓]{1,2}|ПКМ|RMB)([+ ].*)?$/;

let tipEl = null, tipFor = null, showT = 0, warmUntil = 0;

/** Состояние кнопок плеера меняется, а title в разметке один — подсказку считаем на лету. */
function liveText(el) {
  const id = el.id;
  if (PLAY_IDS.has(id)) return engine.playing ? 'Пауза (Пробел)' : 'Играть (Пробел)';
  if (FAV_IDS.has(id)) return el.classList.contains('on') ? 'Убрать из избранного (L)' : 'В избранное (L)';
  if (REPEAT_IDS.has(id)) return { off: 'Повтор: нет', all: 'Повтор: очередь', one: 'Повтор: трек' }[S.repeat] + ' (R)';
  if (SHUFFLE_IDS.has(id)) return (S.shuffle ? 'Перемешивание включено' : 'Перемешать') + ' (S)';
  return null;
}

function hasOwnText(el) {
  // Кнопка с видимой подписью и без title не нуждается в подсказке.
  return (el.innerText || '').trim().length > 0;
}

/** Текст подсказки для элемента или null. Системный title переносим в data-tip, чтобы не всплывали две. */
export function tipText(el) {
  if (!el || el.closest('[data-notip], #tip, .tour, .tips-offer')) return null;
  if (el.hasAttribute('title')) {
    const v = el.getAttribute('title');
    el.removeAttribute('title');
    if (v) el.dataset.tip = v;
  }
  const live = liveText(el);
  if (live) return live;
  if (el.dataset.tip) return el.dataset.tip;
  const aria = el.getAttribute('aria-label');
  if (aria && !hasOwnText(el)) return aria;
  if (el.tagName !== 'BUTTON' && !el.dataset.icon) return null;
  if (hasOwnText(el)) return null;
  if (BY_ID[el.id]) return BY_ID[el.id];
  if (el.hasAttribute('data-close')) return 'Закрыть';
  if (el.classList.contains('card-play')) return 'Играть';
  const ico = el.dataset.icon || el._ico;
  return (ico && BY_ICON[ico]) || null;
}

function splitKey(text) {
  const m = KEY_RE.exec(text);
  return m && IS_KEY.test(m[2].trim()) ? [m[1], m[2].trim()] : [text, ''];
}

function ensureTip() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.id = 'tip';
    tipEl.className = 'tip';
    tipEl.setAttribute('role', 'tooltip');
    tipEl.setAttribute('data-noi18n', '');
    document.body.appendChild(tipEl);
  }
  return tipEl;
}

/** Поставить пузырь у элемента: сверху, а если не влезает — снизу; не выходит за окно. */
export function placeNear(box, rect, gap = 8) {
  const w = box.offsetWidth, h = box.offsetHeight;
  const vw = window.innerWidth, vh = window.innerHeight;
  let top = rect.top - h - gap, below = false;
  if (top < 4) { top = rect.bottom + gap; below = true; }
  if (top + h > vh - 4) top = Math.max(4, vh - h - 4);
  let left = rect.left + rect.width / 2 - w / 2;
  left = Math.max(6, Math.min(left, vw - w - 6));
  box.style.left = Math.round(left) + 'px';
  box.style.top = Math.round(top) + 'px';
  box.classList.toggle('below', below);
}

function showTip(el) {
  const raw = tipText(el);
  if (!raw) return hideTip();
  const [ru, key] = splitKey(raw);
  const main = t(ru);
  const fresh = newFor(el);
  const tip = ensureTip();
  tip.textContent = '';
  const m = document.createElement('span');
  m.textContent = main;
  tip.appendChild(m);
  if (key) {
    const k = document.createElement('kbd');
    k.textContent = t(key);
    tip.appendChild(k);
  }
  if (fresh) {
    const n = document.createElement('div');
    n.className = 'tip-new';
    n.textContent = t(fresh.text);
    tip.appendChild(n);
  }
  tip.classList.add('on');
  placeNear(tip, el.getBoundingClientRect());
  tipFor = el;
}

export function hideTip() {
  clearTimeout(showT);
  if (tipEl && tipEl.classList.contains('on')) { tipEl.classList.remove('on'); warmUntil = performance.now() + 500; }
  tipFor = null;
}

function onOver(e) {
  if (settings.tipsHover === false) return;
  const el = e.target.closest && e.target.closest(CAND);
  if (!el || el === tipFor) return;
  if (!tipText(el) && !newFor(el)) { hideTip(); return; }
  clearTimeout(showT);
  // Пока подсказки «тёплые» (только что была одна), следующая появляется сразу.
  const delay = performance.now() < warmUntil || (tipEl && tipEl.classList.contains('on')) ? 60 : 450;
  showT = setTimeout(() => { if (el.isConnected && el.matches(':hover')) showTip(el); }, delay);
}

function onOut(e) {
  if (!tipFor && !showT) return;
  const to = e.relatedTarget;
  const el = e.target.closest && e.target.closest(CAND);
  if (el && to && el.contains(to)) return;
  hideTip();
}

// ================= 2. Значки «?» =================

/** Подпись строки настроек → короткое объяснение. Ключ — русская подпись (как в settings.js). */
export const HELP = {
  'Диджей': 'Работает с ядром Glow. Темп нового трека на время перехода подгоняется под старый и потом плавно возвращается, высота звука не меняется. Если темпы слишком разные, старый трек уходит в эхо, а новый вступает с сильной доли. Где ритм не слышен, остаётся обычный переход.',
  'Почерк трека в списках': 'Бас рисует широкие петли, середина задаёт высоту, тарелки дают мелкую дрожь. Такой же узор можно поставить на полосу перемотки: «Полоса перемотки» → «Почерк».',
  'Разбирать медиатеку в фоне': 'Трек читается один раз, по одному, результат хранится на диске. Файлы не меняются. На большой медиатеке это может занять несколько часов работы Glow.',
  'Режиссёр': 'Работает на экране воспроизведения. Если вспышки не совпадают со звуком на Bluetooth-наушниках, подвинь «Синхронизация вспышек».',
  'Понимать настроение': 'Нейросеть слушает каждую песню и чувствует злость, грусть, радость, покой и крик, а вторая читает смысл строк. Скачивается один раз, дальше всё считается на твоём компьютере, понемногу и в паузах.',
  'Голосовые команды': 'Нажми кнопку и скажи: «пауза», «громкость тридцать», «включи группу Кино», «включи что-нибудь грустное». Пока ты говоришь, музыка тише. Речь распознаётся на твоём компьютере и нигде не хранится.',
  'Отзываться на «Глоу»': 'Начни фразу со слова «Глоу»: «Глоу, дальше». Распознаются только короткие отдельные фразы, остальное сразу забывается. В наушниках работает лучше: микрофон не слышит музыку.',
  'Ведущий между песнями': 'Ведущий говорит поверх вступления и знает только твою медиатеку: что за песня, сколько раз ты её слушал и как давно. В интернет не ходит, песни не прерывает. Крестик на табличке заставит его замолчать.',
  'Кнопки-фильтры над списком': 'Над списком появляются кнопки: любимые, без потерь, новые, жанр, годы. Их можно сочетать и сохранить как подборку. Ctrl+F ищет прямо в открытом списке.',
  'Текст с настроением': 'Настроение берётся из смысла строки, а без «Слуха» угадывается по словам и громкости песни в этом месте. Сильнее всего видно в кинотексте (T). Работает без интернета, на русском и английском.',
  'Эксклюзивный режим': 'Обычно Windows смешивает звук всех программ и пересчитывает его в одну частоту. Здесь Glow отдаёт музыку прямо в ЦАП, и частота меняется вместе с треком: 44,1, 96 или 192 кГц. Цена: пока играет музыка, другие программы на этом устройстве молчат. Через 5 секунд после паузы Glow отпускает устройство.',
  'Второе устройство': 'У каждого устройства свои часы, и без поправки звук за час разошёлся бы на доли секунды. Glow подстраивает второе на ходу, на слух это незаметно.',
  'Чем считать': '«Видеокарта» работает на NVIDIA, AMD и Intel с DirectX 12. На процессоре трек может считаться дольше, чем играет: тогда подготовь песни заранее. Правый клик по треку или альбому → «Подготовить для караоке».',
  'Настоящее стекло': '«Где подходит стилю» включает стекло там, где панели и так прозрачные, а у бумаги, пластика и других стилей остаётся свой материал. Если Glow работает рывками, выключи стекло первым: оно нагружает видеокарту сильнее остального.',
  'Живая краска': 'На слабой видеокарте Glow сам снижает чёткость краски, чтобы всё шло плавно. Под спокойные стили краска бледнее, под яркие — гуще.',
  'Анимированные обложки': 'Подходят GIF, WebP, MP4, MOV, WebM и MKV. Конец ролика плавно переходит в начало. Ещё можно положить в папку альбома файл cover.mp4, cover.webm или cover.gif: Glow найдёт его сам. Звук ролика не играет.',
  'Что за окном': '«Как за окном» показывает настоящую погоду в выбранном городе, «По времени года» работает без интернета. Остальное — включить дождь или снег просто для настроения.',
  'Живая обложка': 'Glow сам угадывает, что на обложке ближе, а что дальше, и делает мягкий объём. Слишком сильно или слабо — подвинь «Наклон и глубину обложки».',
  'Чувствительность наушников': 'Насколько громко играют наушники на полной громкости. Если знаешь паспортное значение, выбери ближайшее. Не знаешь — оставь «Обычные»: для предупреждений этого хватает.',
  'Не давать играть громче': 'Glow следит за уровнем у уха и, если музыка громче выбранного предела, сам убавляет свою громкость. Обратно не прибавляет.',
  'Звуковое ядро': 'Оставь «Glow (Rust)»: с ним играют все форматы и работают пропуск тишины, умный кроссфейд, моно, кроссфид, ночной режим и выбор устройства. «Браузер» — запасной вариант, если с ядром пропал звук.',
  'Устройство вывода': '«Системное по умолчанию» идёт за Windows: подключил наушники — звук перешёл туда. Выбери конкретное устройство, если Glow должен играть всегда в одно место.',
  'ReplayGain': 'Выравнивает громкость, чтобы тихие и громкие треки звучали одинаково. «По треку» — для перемешанной музыки, «по альбому» — сохраняет задуманную разницу громкости внутри альбома.',
  'Громкость для файлов без ReplayGain': 'Если в файле нет тегов ReplayGain, Glow измерит громкость сам. «Посчитать все» делает это для всей медиатеки заранее. В файлы ничего не пишется.',
  'Пропускать тишину': 'Убирает длинную тишину в начале и в конце трека, например у скрытых треков на альбомах. Файлы не меняются. Выключи, если важны паузы между частями концерта.',
  'Без пауз между треками': 'Для живых альбомов и миксов, где треки переходят друг в друга. Лучше не выключать.',
  'Плавный переход между треками': 'Кроссфейд: на сколько секунд конец трека накладывается на начало следующего. 0 — выключен. Для вечеринки подойдут 4–8 секунд.',
  'Умный кроссфейд': 'Не портит альбомы: внутри одного альбома переход без наложения, а между разными — когда трек уже затих. Работает вместе с «Плавным переходом».',
  'Моно': 'Смешивает левый и правый канал. Включай, если слушаешь в одном наушнике или на одной колонке.',
  'Кроссфид для наушников': 'В наушниках некоторые записи звучат «внутри головы». Кроссфид делает звук похожим на колонки. Начни с «Мягкого».',
  'Ночной режим': 'Компрессор: тихие места громче, громкие тише. Удобно ночью и в шумном транспорте. Для спокойного прослушивания — выключи.',
  'Полоса перемотки': 'Полоса перемотки рисуется как волна громкости: видно припевы и тихие места. Считается в фоне один раз для каждого трека.',
  'Эквалайзер, усиление, баланс': 'Там же профиль наушников AutoEQ: найди свою модель, и Glow выровняет её звук. Свои полосы — точки на графике: тяни мышью, колесо меняет ширину.',
  'Продолжать похожими': 'Когда очередь кончилась, Glow сам подбирает треки того же исполнителя и жанра, а также любимые. Выключи, если хочешь тишину после очереди.',
  'Следить за папками': 'Glow замечает новые, удалённые и изменённые файлы в папках с музыкой примерно за 2 секунды. Пересканировать вручную не нужно.',
  'Пропавшие треки': 'Переложил музыку в другую папку? Glow найдёт файлы по исполнителю, названию и длительности и перенесёт плейлисты, избранное, оценки и историю.',
  'Без интернета': 'Полностью офлайн: никаких запросов в сеть. Тексты и обложки берутся только из файлов, а прослушивания для скробблинга подождут.',
  'Файл обмена .glowsync': 'Перенос плейлистов, избранного, оценок и истории между ПК и телефоном. Пути на устройствах могут отличаться: треки сопоставляются по исполнителю и названию.',
  'Глобальные горячие клавиши': 'Работают, даже когда Glow свёрнут или открыта игра. Выбирай сочетания, которые не заняты в играх, например Ctrl+Alt+клавиша или цифровой блок.',
  'Всплывашка поверх игры': 'Маленькая карточка трека поверх игры при смене трека, громкости или лайке. Фокус у игры не забирает.',
  'Glow в Win+G и окне громкости Windows': 'Трек и кнопки управления появятся в Xbox Game Bar (Win+G) и во всплывающем окне громкости Windows.',
  'Управление с геймпада': 'Геймпад Xbox управляет Glow: в интерфейсе — как пульт, а в игре — с зажатой кнопкой-модификатором.',
  'Кнопка-модификатор': 'Держи её и жми вторую кнопку, чтобы управлять музыкой в игре. Игра тоже видит эти нажатия, поэтому выбери кнопку, которая в игре почти не нужна.',
  'Меню поверх игры': 'Плейлисты, избранное и недавние поверх игры, выбор крестовиной. Видно в оконном режиме и «Без рамки».',
  'Сцена': 'Что показывать в центре экрана воспроизведения вместо обложки: винил, кассету, планету и другое. «Как в стиле» — у каждого стиля своя.',
  'Качество графики': 'Если Glow тормозит или греет ноутбук, поставь ниже: будет меньше частиц и проще жидкий свет.',
  'Синхронизация вспышек': 'Если вспышки опережают удары, прибавь задержку. С Bluetooth-наушниками обычно нужно 150–300 мс.',
  'Яндекс Музыка в Glow': 'Необязательное онлайн-дополнение: «Моя волна», лайки и плейлисты твоего аккаунта. Работает через неофициальный API, поэтому может сломаться.',
  'Профиль наушников (AutoEQ)': 'Найди свою модель наушников: Glow выровняет их звук по измерениям AutoEQ. База вшита, интернет не нужен. Работает вместе с твоими полосами.',
  'Подсказки при наведении': 'Подпись появляется, если задержать мышь на кнопке. Рядом — горячая клавиша, если она есть.',
  // 2.4
  'Свет в такт музыке': 'Бас и удары делают свет ярче, цвета берутся из обложки. Вспышки ограничены: не чаще трёх в секунду и без резких провалов. Если свет в комнате всё равно мешает, поставь «Спокойный».',
  'Музыка на рабочем столе': 'Окно с картиной встаёт за значки рабочего стола. Звук Glow при этом не трогается. Когда рабочий стол закрыт игрой или развёрнутым окном, картина замирает. Свои обои Windows вернутся, как только выключишь.',
  'Заставка Glow': 'Не мешает видео и играм: когда они на весь экран, заставка не появляется. Картинка медленно плывёт, поэтому экран не выгорает.',
  'Песня в трансляции': 'Страница живёт на этом компьютере и в интернет не выходит. Можно поставить сразу два вида: добавь к адресу ?look=vinyl, ?look=line, ?look=bars или ?look=card.',
  // 1.34
  'Musixmatch': 'Если Musixmatch сломается или попросит капчу, Glow сам поставит его на паузу (10 мин → 1 ч → 6 ч → 24 ч) и будет искать тексты в других источниках. Если сломался насовсем — его можно выключить или дать новый адрес у всех через репозиторий Glow, без новой версии. «Проверить сейчас» снимает паузу.',
  'Прокси для онлайн-функций': 'Если Яндекс Музыка или тексты не открываются в твоей сети, впиши адрес прокси: «127.0.0.1:8080» — HTTP, «socks5://127.0.0.1:1080» — SOCKS5. Нажми «Применить». Пусто — напрямую.',
  'Умный микс': 'Перемешивание становится похоже на работу диджея: каждый следующий трек близок по темпу (BPM) и сочетается по тональности (соседи по кругу Camelot). Нужны посчитанные темп и тональность.',
  'Темп и тональность': 'Glow слушает трек в фоне и определяет BPM и тональность. Если их уже записала DJ-программа в теги, берёт оттуда. Файлы не меняются. По ним можно сортировать списки и делать подборки по правилам.',
  'Караоке по словам': 'Обычно у текста есть только время строк. Glow делит строку на слова по слогам и плавно подсвечивает их — получается почти как настоящее караоке. С метками слов в .lrc всё точно.',
  // 2.0
  'Версия 3D-дома': 'Полная: весь дом, машина, концерт и мир альбома. Lite: только дом, проще текстуры и отражения. Файлы у них одни, поэтому переключаться можно сколько угодно.',
  'Капсулы времени': 'Песня прячется из медиатеки и перемешивания, а в выбранный срок возвращается сюрпризом. Файл остаётся на месте.',
  'Язык перевода текстов': 'Перевод включается кнопкой «Перевод» под текстом песни. Переводит Google, а если он недоступен — MyMemory. Каждый текст переводится один раз и хранится у себя.',
};

const HELP_SEL = '.set-row > .lbl > div:first-child, .peq-hp-text > div:first-child';
let helpLookup = null;

function lookupHelp(label) {
  if (!helpLookup) {
    helpLookup = new Map();
    for (const k of Object.keys(HELP)) { helpLookup.set(k, k); helpLookup.set(t(k), k); }
  }
  return helpLookup.get(label.trim()) || null;
}

function decorateHelp(root) {
  for (const d of root.querySelectorAll(HELP_SEL)) {
    if (d.querySelector('.help-q')) continue;
    const key = lookupHelp(d.textContent);
    if (!key) continue;
    const b = document.createElement('button');
    b.className = 'help-q';
    b.dataset.help = key;
    b.dataset.notip = '';
    b.setAttribute('aria-label', t('Подробнее'));
    b.textContent = '?';
    d.appendChild(b);
  }
}

let popEl = null;
function closeHelp() { if (popEl) { bye(popEl, 110); popEl = null; } }

function openHelp(btn) {
  const key = btn.dataset.help;
  if (popEl && popEl._for === btn) { closeHelp(); return; }
  closeHelp();
  hideTip();
  popEl = document.createElement('div');
  popEl.className = 'help-pop';
  popEl.setAttribute('data-noi18n', '');
  popEl._for = btn;
  const h = document.createElement('div');
  h.className = 'help-h';
  h.textContent = t(key);
  const p = document.createElement('div');
  p.textContent = t(HELP[key] || '');
  popEl.append(h, p);
  if (KNOW_FOR[key]) {
    const b = document.createElement('button');
    b.className = 'help-more';
    b.textContent = t('Подробнее с примером');
    b.onclick = () => { closeHelp(); go('know', KNOW_FOR[key]); };
    popEl.append(b);
  }
  document.body.appendChild(popEl);
  placeNear(popEl, btn.getBoundingClientRect(), 10);
}

// ================= 3. Точки «новое» =================

/** Новые функции: где поставить точку и что сказать. Точка гаснет после первого клика. */
export const NEW = [
  { id: 'skins', sel: '#btn-mini', text: 'Новое: скины мини-плеера. Открой мини-плеер и нажми по нему правой кнопкой.' },
  { id: 'tips', sel: '#sidebar .nav[data-view="settings"]', go: ['system', 'tips'], text: 'Новое: подсказки. Включаются и выключаются в Настройках → Система → «Подсказки».' },
  // 1.34
  { id: 'discover', sel: '#sidebar .nav[data-view="discover"]', text: 'Новое: «Открытия» — каждый день треки из твоей медиатеки, которые ты ещё не слушал или давно забыл.' },
  { id: 'ymsearch', sel: '#sidebar .nav[data-view="yandex"]', text: 'Новое в Яндекс Музыке: поиск, альбомы и исполнители, волна по треку и исполнителю, быстрая перемотка вперёд.' },
  { id: 'lyrtr', sel: '#b-lyrics', text: 'Новое: перевод текста песни (кнопка «Перевод» под текстом) и караоке-подсветка каждого слова.' },
  // 1.35
  { id: 'cast', sel: '#b-cast', text: 'Новое: музыка на Chromecast и DLNA, телефон как пульт и общая очередь для гостей.' },
  { id: 'catalog', sel: '#sidebar .nav[data-view="catalog"]', text: 'Новое: каталог стилей, плееров, тем телефона и схем Flow. Применяются одним нажатием.' },
  { id: 'card', sel: '#now-more', text: 'Новое: «Карточка для сторис» — красивая картинка с треком, обложкой и строкой текста.' },
  { id: 'hearing', sel: '#sidebar .nav[data-view="stats"]', text: 'Новое: защита слуха. Glow считает громкость за неделю и предупредит, если слушаешь слишком громко.' },
  // 1.36
  { id: 'wall', sel: '#sidebar .nav[data-view="wall"]', text: 'Новое: стена обложек. Тяни её мышью, колесом приближай, двойной щелчок включает альбом.' },
  { id: 'kino', sel: '#now-kino', text: 'Новое: кинотекст (T) — строки песни крупно на весь экран, у каждого стиля свой характер.' },
  { id: 'weather', sel: '#sidebar .nav[data-view="settings"]', go: ['look', 'weather'], text: 'Новое: дождь, снег и листопад. Настройки → Вид → «Погода и праздники».' },
  // 1.37
  { id: 'material', sel: '#sidebar .nav[data-view="settings"]', go: ['look', 'light'], text: 'Новое: единый свет, настоящее стекло и живая краска. Настройки → Вид → «Свет и стекло».' },
  { id: 'motion', sel: '#now-more', text: 'Новое: анимированные обложки. Поставь треку или альбому свой GIF или видео.' },
  // 1.38
  { id: 'karaoke', sel: '#b-karaoke', text: 'Новое: караоке. Убери голос из любой песни или оставь только его.' },
  { id: 'palette', sel: '#btn-pal', text: 'Новое: Ctrl+K — одна строка для треков, настроек и действий.' },
  { id: 'twoout', sel: '#sidebar .nav[data-view="settings"]', go: ['player', 'out'], text: 'Новое: эксклюзивный режим и музыка сразу на двух устройствах. Настройки → Звук и плеер → «Вывод звука».' },
  // 1.39
  { id: 'dj', sel: '#c-next', text: 'Новое: «Диджей» сводит треки по битам. Включается в Настройках → Звук и плеер → «Переходы между треками».' },
  { id: 'director', sel: '#sidebar .nav[data-view="settings"]', go: ['look', 'beat'], text: 'Новое: Glow понимает музыку. Перед дропом свет гаснет, название двигается под звук, у текста есть настроение. Настройки → Вид → «Реакция на музыку».' },
  { id: 'bpm', sel: '#c-shuffle', text: 'Новое: Glow знает темп и тональность треков. Включи «Умный микс» в Настройках → Звук и плеер → «Что играет дальше» — перемешивание подберёт треки, которые сводятся.' },
  // 1.40
  { id: 'eras', sel: '#sidebar .nav[data-view="settings"]', go: ['look', 'style'], text: 'Новое: стили эпох — XP, Frutiger Aero, терминал, журнал 70-х, аниме по ТВ и газета. Настройки → Вид → «Стиль».' },
  // 1.40.1
  { id: 'picstyle', sel: '#btn-pal', text: 'Новое: перетащи картинку в окно Glow, и он оденется в её цвета. А ещё стиль умеет меняться сам под жанр альбома: Настройки → Вид → «Смена стиля».' },
  // 2.0
  { id: 'home3d', sel: '#sidebar .nav[data-view="home3d"]', text: 'Новое: 3D-дом. Комната, где играет твоя музыка, а на полке стоят твои альбомы.' },
  // 2.1
  { id: 'milk', sel: '#now-milk', text: 'Новое: визуализатор (G). Он чувствует настроение песни, а на крике картину рвёт.' },
  { id: 'clip', sel: '#now-clip', text: 'Новое: снять клип. Готовое видео для Reels и TikTok из любимого места песни.' },
  { id: 'cols', sel: '.tl-head', text: 'Новое: выбери столбцы списка. Щёлкни по шапке правой кнопкой.' },
  { id: 'know', sel: '#sidebar .nav[data-view="know"]', text: 'Новое: «Что умеет Glow» — все возможности с живыми примерами.' },
  // 2.2
  { id: 'sky', sel: '#sidebar .nav[data-view="sky"]', text: 'Новое: карта музыки. Каждая песня — звезда, похожие рядом. Проведи линию по небу, и получится плейлист.' },
  { id: 'diary', sel: '#sidebar .nav[data-view="diary"]', text: 'Новое: дневник. Что играло в любой день, заметка к нему и «год назад».' },
  { id: 'doing', sel: '#btn-doing', text: 'Новое: режимы. Работа, игра, вечеринка или сон — вид, звук и музыка под дело одним нажатием.' },
  { id: 'words', sel: '#search', text: 'Новое: поиск своими словами. Напиши «грустное из 90-х без рэпа» или строчку из песни.' },
  { id: 'panel', sel: '#b-queue', text: 'Новое: в правой панели теперь не только очередь, но и текст, и сведения о песне.' },
  { id: 'voice', sel: '#sidebar .nav[data-view="settings"]', go: ['extra', 'voice'], text: 'Новое: голосовое управление и Радио Glow, оба без интернета. Настройки → Доп. контент.' },
  { id: 'tidy', sel: '#sidebar .nav[data-view="tidy"]', text: 'Новое: порядок в файлах. Узнает песни без названий, найдёт битые файлы и разложит музыку по папкам.' },
  // 2.3
  { id: 'places', sel: '#b-place', text: 'Новое: «Места». Музыка звучит как в машине, на вечеринке, из старого радио, за стеной или в концертном зале.' },
  { id: 'radial', sel: '.row', text: 'Новое: зажми правую кнопку на песне и веди мышь к действию.' },
  { id: 'books', sel: '#sidebar .nav[data-view="books"]', text: 'Новое: книги и подкасты. Место запоминается, скорость своя у каждой книги, есть главы.' },
  { id: 'eartest', sel: '#sidebar .nav[data-view="settings"]', go: ['player', 'hear'], text: 'Новое: проверка слуха. Glow подстроит звук под каждое ухо. Настройки → Звук и плеер → «Твой слух».' },
  // 2.4
  { id: 'outside', sel: '#sidebar .nav[data-view="settings"]', go: ['outside', ''], text: 'Новое: Glow за пределами окна. Подсветка в такт, живые обои, заставка и виджет для OBS. Настройки → «За окном».' },
  { id: 'share', sel: '#sidebar .nav[data-view="catalog"]', text: 'Новое: делись стилями одним кодом. Чужой стиль можно примерить и вернуть как было.' },
  // 2.5
  { id: 'desks', sel: '#btn-desk', text: 'Новое: рабочие места, вкладки и второе окно. Плейлист рядом с медиатекой: песни перетаскиваются прямо на место.' },
];

function newFor(el) {
  if (settings.tipsNew === false || !el.classList || !el.classList.contains('has-new')) return null;
  return NEW.find((n) => n.id === el.dataset.newId) || null;
}

function markNew() {
  const seen = settings.tipsSeen || [];
  for (const n of NEW) {
    const el = document.querySelector(n.sel);
    const want = settings.tipsNew !== false && !seen.includes(n.id) && !S.mini;
    if (!el) continue;
    if (want && !el.classList.contains('has-new')) {
      el.classList.add('has-new');
      el.dataset.newId = n.id;
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    } else if (!want && el.classList.contains('has-new') && el.dataset.newId === n.id) {
      el.classList.remove('has-new');
    }
  }
}

function seeNew(el) {
  const n = el && el.closest('.has-new');
  if (!n) return;
  const id = n.dataset.newId;
  // Подсказка на экране говорит, где искать, — щелчок по ней туда и ведёт (1.40.2).
  const fresh = tipEl && tipEl.classList.contains('on') && tipFor === n && newFor(n);
  if (fresh && fresh.go) S.setGo = fresh.go;
  n.classList.remove('has-new');
  if (!id) return;
  // У одной кнопки может быть несколько новинок: одно нажатие гасит точку совсем.
  settings.tipsSeen = [...new Set([...(settings.tipsSeen || []), id, ...NEW.filter((x) => n.matches(x.sel)).map((x) => x.id)])];
  saveSettings();
}

// ================= 4. Тур =================

/** Шаги тура: первый найденный и видимый элемент из списка. */
const STEPS = [
  { sel: ['#sidebar .nav[data-view]', '#btn-nav'], target: '#sidebar', title: 'Меню', text: 'Медиатека, плейлисты, подборки, видео и Яндекс Музыка. Ctrl+B прячет меню. Пункты и группы настраиваются в Настройках → Медиатека.' },
  { sel: ['#search'], title: 'Поиск', text: 'Ищет по названию, исполнителю и альбому.' },
  { sel: ['#playerbar .pb-center'], title: 'Управление', text: 'Пробел — пауза, Ctrl+← и Ctrl+→ — треки. На полосе перемотки видна волна громкости трека.' },
  { sel: ['#pb-cover'], title: 'Экран воспроизведения', text: 'Клик по обложке открывает большой экран: свечение, частицы, текст песни. Esc — назад.' },
  { sel: ['#playerbar .pb-right'], title: 'Звук и очередь', text: 'Текст песни, таймер сна, эквалайзер с профилями наушников, очередь и громкость.' },
  { sel: ['#btn-mini'], title: 'Мини-плеер', text: 'Маленькое окно поверх остальных. Правый клик по нему — скины, масштаб и «поверх окон».' },
  { sel: ['#sidebar .nav[data-view="settings"]'], title: 'Настройки', text: 'Папки с музыкой, стили, звук и горячие клавиши. Значок «?» у настройки объясняет её. Подсказки выключаются в разделе «Система».' },
];

let tour = null;

function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4 && !!el.offsetParent;
}

function stepEl(st) {
  for (const s of st.sel) {
    const el = document.querySelector(s);
    if (visible(el)) {
      const big = st.target && s !== '#btn-nav' ? document.querySelector(st.target) : null;
      return visible(big) ? big : el;
    }
  }
  return null;
}

function tourSteps() { return STEPS.filter((st) => stepEl(st)); }

export function startTour() {
  if (S.mini || tour) return;
  closeOffer();
  hideTip();
  closeHelp();
  const steps = tourSteps();
  if (!steps.length) return;
  const root = document.createElement('div');
  root.className = 'tour';
  root.setAttribute('data-noi18n', '');
  root.innerHTML = '<div class="tour-hole"></div><div class="tour-card" role="dialog"><div class="tour-n overline"></div><div class="tour-h heading"></div><div class="tour-t"></div><div class="tour-act"><button class="btn-text" data-tour="skip"></button><span class="spacer"></span><button class="btn" data-tour="back"></button><button class="btn primary" data-tour="next"></button></div></div>';
  document.body.appendChild(root);
  tour = { root, steps, i: 0 };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour]');
    if (!b) return;
    const a = b.dataset.tour;
    if (a === 'skip') endTour();
    else if (a === 'back') tourGo(tour.i - 1);
    else tourGo(tour.i + 1);
  });
  tourGo(0);
  requestAnimationFrame(() => root.classList.add('on'));
}

function tourGo(i) {
  if (!tour) return;
  if (i >= tour.steps.length) { endTour(); return; }
  tour.i = Math.max(0, i);
  layoutTour();
  const b = tour.root.querySelector('[data-tour="next"]');
  if (b) b.focus({ preventScroll: true });
}

function layoutTour() {
  if (!tour) return;
  const { root, steps, i } = tour;
  const st = steps[i];
  const el = stepEl(st);
  if (!el) { tourGo(i + 1); return; }
  // Пункт может быть за краем прокрученного меню — подкручиваем к нему.
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  const pad = 6;
  const hole = root.querySelector('.tour-hole');
  Object.assign(hole.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  root.querySelector('.tour-n').textContent = `${i + 1} / ${steps.length}`;
  root.querySelector('.tour-h').textContent = t(st.title);
  root.querySelector('.tour-t').textContent = t(st.text);
  root.querySelector('[data-tour="skip"]').textContent = t('Пропустить');
  const back = root.querySelector('[data-tour="back"]');
  back.textContent = t('Назад');
  back.hidden = i === 0;
  root.querySelector('[data-tour="next"]').textContent = t(i === steps.length - 1 ? 'Готово' : 'Далее');
  // Карточка — справа от элемента, если там есть место, иначе над или под ним.
  const card = root.querySelector('.tour-card');
  const cw = card.offsetWidth, ch = card.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
  let left, top;
  if (r.right + 18 + cw < vw - 8 && r.height < vh * 0.6) { left = r.right + 18; top = r.top + r.height / 2 - ch / 2; }
  else if (r.left - 18 - cw > 8 && r.height < vh * 0.6) { left = r.left - 18 - cw; top = r.top + r.height / 2 - ch / 2; }
  else if (r.width > vw * 0.5 && r.height > vh * 0.5) { left = r.right - cw - 24; top = r.top + 24; }
  else {
    left = r.left + r.width / 2 - cw / 2;
    top = r.top - ch - 18 > 8 ? r.top - ch - 18 : r.bottom + 18;
  }
  card.style.left = Math.round(Math.max(8, Math.min(left, vw - cw - 8))) + 'px';
  card.style.top = Math.round(Math.max(8, Math.min(top, vh - ch - 8))) + 'px';
}

export function endTour() {
  if (!tour) return;
  tour.root.remove();
  tour = null;
  if (!settings.tipsTour) { settings.tipsTour = true; saveSettings(); }
}

let offerEl = null;
let tourAsked = false; // тур уже предлагали в этом запуске
/** Меню длинное и человек его не настраивал: плейлисты уезжают за край. */
const longNav = () => settings.sidebar.mode === 'full' && !settings.sidebar.more && settings.sidebar.groups.filter((g) => !g.hidden).reduce((n, g) => n + g.items.filter((it) => !it.hidden).length, 0) >= 16;
function closeOffer() { if (offerEl) { offerEl.remove(); offerEl = null; } }

/** Один раз предлагаем тур: новичкам и тем, кто обновился до 1.33. */
export function offerTour() {
  if (settings.welcome === 'ask') return; // сначала выбор режима (1.40), тур — после него
  if (settings.tipsTour || offerEl || S.mini || tour || window.__GLOW_NO_TOUR) return;
  tourAsked = true;
  const fresh = settings.tipsGuide || !settings.folders.length;
  offerEl = document.createElement('div');
  offerEl.className = 'tips-offer';
  offerEl.setAttribute('role', 'dialog');
  offerEl.innerHTML = `<div class="heading"></div><div class="caption"></div><div class="tour-act"><button class="btn-text" data-offer="no"></button><span class="spacer"></span><button class="btn primary" data-offer="yes"></button></div>`;
  offerEl.querySelector('.heading').textContent = fresh ? 'Добро пожаловать в Glow' : 'В Glow появились подсказки';
  offerEl.querySelector('.caption').textContent = 'Короткий тур по интерфейсу, меньше минуты. Его можно пройти и позже: Настройки → Система.';
  offerEl.querySelector('[data-offer="no"]').textContent = 'Не сейчас';
  offerEl.querySelector('[data-offer="yes"]').textContent = 'Показать тур';
  offerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-offer]');
    if (!b) return;
    closeOffer();
    if (b.dataset.offer === 'yes') startTour();
    else { settings.tipsTour = true; saveSettings(); }
  });
  document.body.appendChild(offerEl);
  requestAnimationFrame(() => offerEl && offerEl.classList.add('on'));
}

/** Один раз предлагаем короткое меню тем, кто слушает давно (2.1.1). Само ничего не меняется.
    Не сразу после тура и не поверх настроек: тогда вопрос ждёт следующего запуска. */
export function offerShortNav() {
  if (settings.navOffer || tourAsked || S.view.name === 'settings' || settings.welcome === 'ask' || !settings.tipsTour || offerEl || tour || S.mini || S.nowOpen || S.navEdit || window.__GLOW_NO_TOUR || document.querySelector('.modal-back') || !longNav()) return;
  offerEl = document.createElement('div');
  offerEl.className = 'tips-offer';
  offerEl.dataset.kind = 'nav';
  offerEl.setAttribute('role', 'dialog');
  offerEl.innerHTML = '<div class="heading">Сделать меню короче?</div><div class="caption">Главное останется на виду, остальное спрячется под «Ещё», а плейлисты поднимутся выше. Вернуть можно в Настройках → Медиатека.</div><div class="tour-act"><button class="btn-text" data-offer="no">Не сейчас</button><span class="spacer"></span><button class="btn primary" data-offer="yes">Сделать короче</button></div>';
  offerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-offer]');
    if (!b) return;
    closeOffer();
    settings.navOffer = true; saveSettings();
    if (b.dataset.offer === 'yes') toggleShortNav();
  });
  document.body.appendChild(offerEl);
  requestAnimationFrame(() => offerEl && offerEl.classList.add('on'));
}

// ================= Запуск =================

let scanQueued = false;
function scheduleScan() {
  if (scanQueued) return;
  scanQueued = true;
  requestAnimationFrame(() => {
    scanQueued = false;
    if (offerEl && offerEl.dataset.kind === 'nav' && S.view.name === 'settings') closeOffer();
    if (settings.tipsHelp !== false) decorateHelp(document.body);
    markNew();
  });
}

export function initTips() {
  if (!Array.isArray(settings.tipsSeen)) {
    // Новая установка: все функции и так новые, точки не нужны.
    settings.tipsSeen = settings.folders.length ? [] : NEW.map((n) => n.id);
    saveSettings();
  }
  document.addEventListener('pointerover', onOver, { passive: true });
  document.addEventListener('pointerout', onOut, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    seeNew(e.target); // до hideTip: важно, была ли подсказка на экране
    hideTip();
    if (popEl && !popEl.contains(e.target) && !e.target.closest('.help-q')) closeHelp();
  }, true);
  document.addEventListener('click', (e) => {
    const q = e.target.closest && e.target.closest('.help-q');
    if (!q) return;
    e.preventDefault();
    e.stopPropagation();
    openHelp(q);
  }, true);
  document.addEventListener('keydown', (e) => {
    hideTip();
    if (e.key === 'Escape' && popEl) { closeHelp(); e.stopPropagation(); return; }
    if (!tour) return;
    if (e.key === 'Escape') { endTour(); e.preventDefault(); e.stopPropagation(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { tourGo(tour.i + 1); e.preventDefault(); e.stopPropagation(); }
    else if (e.key === 'ArrowLeft') { tourGo(tour.i - 1); e.preventDefault(); e.stopPropagation(); }
    else if (e.key !== 'Tab') { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.addEventListener('wheel', () => { hideTip(); closeHelp(); }, { passive: true, capture: true });
  window.addEventListener('blur', hideTip);
  window.addEventListener('resize', () => { hideTip(); closeHelp(); layoutTour(); });
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  scheduleScan();
  setTimeout(offerTour, 1800);
  setTimeout(offerShortNav, 3200);
}

/** Выключили подсказки в настройках — убрать то, что уже на экране. */
export function applyTips() {
  if (settings.tipsHover === false) hideTip();
  if (settings.tipsHelp === false) { closeHelp(); for (const b of document.querySelectorAll('.help-q')) b.remove(); }
  markNew();
}

export const tipsState = () => ({ tour: !!tour, step: tour ? tour.i : -1, steps: tour ? tour.steps.length : 0 });
