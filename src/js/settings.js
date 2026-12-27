// Glow для ПК — settings.js (часть интерфейса, вынесена из main.js).

import { earGroups, noiseMax } from './eartest.js';
import { PLACES, SPACES } from './places.js';
import { radioOn } from './radio.js';
import { voiceBtn, wakeSync } from './voice.js';
import { dressTitle } from './letters.js';
import { mapsStatus, scheduleMaps, stopMaps } from './songmap.js';
import { moodLyrics } from './mood.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { STYLES, ACCENTS, MD3_SEEDS, md3Scheme } from './theme.js';
import { KNOBS, knobsOf } from './fine.js';
import { placeScape } from './scapes.js';
import { BACKDROPS, MOTIONS, PART_PRESETS, QUALITIES } from './visuals.js';
import { profilesCard } from './vprofiles.js';
import { checkTimeStyle } from './timestyle.js';
import { SCENES } from './scenes.js';
import { normalizePlayer } from './playerlook.js';
import { loadCustom, getCustom, exportData, addImported, duplicateCustom, deleteCustom } from './editor.js';
import { confirmModal, showMenu } from './dialogs.js';
import { applyDesktop, scan, watchFolders } from './library.js';
import { updateNowPlaying, prepareNext, prev, renderNowRight, renderWave } from './player.js';
import { S, curTrack, editor, engine, flushNow, meta, saveSettings, settings, track } from './state.js';
import { applyAudio, applyVisualSettings, refreshTheme, viewHead } from './ui.js';
import { DESKS } from './desks.js';
import { togglePane } from './pane.js';
import { setDensity, $, APP_VERSION, esc, invoke, toast, tracksWord } from './util.js';
import { mxmStatusFill, pendingScrobbles, scheduleFlush, updateDiscord } from './online.js';
import { render } from './views.js';
import { comboLabel, hotkeyClashes, hotkeyMap } from './pure.js';
import { smtcReset } from './game.js';
import { padEnable } from './pad.js';
import { renderSidebar } from './sidebar.js';
import { ymAccountText, ymSignedIn } from './yandex.js';
import { applyTips } from './tips.js';
import { applyRemote } from './connect.js';
import { shareWork } from './catalog.js';
import { hearingGroup } from './hearing.js';
import { BKQ, BK, bkPending, scheduleBk, setBkProgress, stopBk } from './bpmkey.js';
import { translateLyrics } from './player.js';
import { styleMorph } from './morph.js';
import { applyKaraoke, karaokeGroup } from './karaoke.js';
import { capsulesText } from './capsule.js';
import { extraGroups } from './extra.js';
import { outSetting, outsideGroups } from './outside.js';
import { pushFest, world3dGroup } from './world3d.js';
import { outText } from './output.js';
import { placeStage } from './stage.js';
import { EXP_STYLES, refitScene } from './expstage.js';
import { applyHoliday } from './newyear.js';
import { MODES, modeNow } from './start.js';
import { applyAlive, materialOf, tapSound } from './alive.js';
import { checkGenreStyle, genreNote, genreStyleOf } from './genrestyle.js';
import { RARE, applyRare } from './rare.js';
import { GENRES } from './pure.js';
import { SET_TABS, layoutSettings, applySettingsFilter, openSetTab, toggleAllFolds, toggleFold } from './setpages.js';
import { INST, INST_NAMES } from './instr.js';
import { placeInst } from './instlight.js';
import { MILK, MILK_IDS } from './milkglsl.js';
import { milkOffList, milkTag, placeMilk } from './milkshow.js';
import { COLS, colName, colsOn, flipCol } from './cols.js';
import { WEATHER, applyWeather, fetchWeather, weatherText } from './weather.js';

// ================= Настройки =================

export function md3Card(id) {
  const s = STYLES[id];
  const sc = md3Scheme(s.custom ? settings.md3Seed : s.md3.primary, 'standard', s.custom ? null : s.md3);
  const sig = s.motif ? ` sig-${s.motif}` : '';
  const scene = s.scene ? ` scene-${s.scene}` : '';
  return `<button class="style-card md3-card${settings.style === id ? ' on' : ''}${sig}${scene}" data-style="${id}" style="--sa:${sc.primary};--sb:${sc.tertiary || sc.primary}">
    <div class="style-prev" style="background:${sc.surface}">
      ${s.scene ? `<span class="sc-tag">${SCENES[s.scene]}</span>` : ''}
      <div style="position:absolute;left:14px;top:16px;width:64px;height:18px;border-radius:9px;background:${sc.secondaryContainer}"></div>
      <div style="position:absolute;left:14px;top:42px;width:44px;height:6px;border-radius:3px;background:${sc.onSurfaceVariant};opacity:.6"></div>
      <div style="position:absolute;left:14px;top:56px;width:52px;height:6px;border-radius:3px;background:${sc.onSurfaceVariant};opacity:.6"></div>
      <div style="position:absolute;right:16px;top:14px;width:62px;height:62px;border-radius:16px;background:${sc.primaryContainer}"></div>
      <div style="position:absolute;left:14px;bottom:14px;width:58px;height:20px;border-radius:10px;background:${sc.primary}"></div>
      <div style="position:absolute;left:82px;right:16px;bottom:22px;height:4px;border-radius:2px;background:${sc.surfaceHighest}"><div style="width:55%;height:100%;border-radius:2px;background:${sc.primary}"></div></div>
    </div>
    <div class="sc-name"><div class="body-strong">${s.name}</div><div class="caption">${s.sub}</div></div></button>`;
}

// Группы в сетке стилей. Стиль, которого нет в списке, попадает в «Свечение».
const STYLE_GROUPS = [
  ['Свечение', ['aura', 'dynamic', 'premium', 'aurora', 'noir', 'space', 'holo', 'ambient']],
  ['Стекло', ['glass', 'fluent']],
  ['Спокойные', ['softdark', 'studio', 'mono', 'swiss']],
  ['Живой свет', ['haze', 'halo', 'sunset']],
  ['Нуар', ['orbit', 'horizon', 'tide', 'afterglow']],
  ['Эпохи', ['xp', 'aero', 'term', 'mag70', 'anime', 'gazette']],
  ['Светлые', ['light', 'soft', 'nordic', 'paper']],
];

const HOURS = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [String(h), String(h).padStart(2, '0') + ':00']));
const MAT_NAMES = { glass: 'стекло', metal: 'металл', paper: 'бумага', key: 'клавиши', neon: 'неон', stone: 'камень', soft: 'мягкий свет' };
/** Стиль для жанра: любой, свои тоже, или «Не менять». */
const genreSel = (id) => { const now = genreStyleOf(id); return `<select class="select" data-genre="${id}"><option value="">Не менять</option>${Object.keys(STYLES).filter((k) => k !== '__edit').map((k) => `<option value="${esc(k)}" ${now === k ? 'selected' : ''}>${esc(STYLES[k].name)}</option>`).join('')}</select>`; };
const todStyles = () => Object.fromEntries(Object.keys(STYLES).filter((k) => !STYLES[k].user && k !== '__edit').map((k) => [k, STYLES[k].name]));

/** «Экспериментальные» (2.0): четыре стиля на настоящих материалах и их сцены. */
function expGroup() {
  const n = settings.tvVideos.length;
  return `<div class="set-group"><div class="heading">Экспериментальные</div><div class="styles-grid">${EXP_STYLES.map(styleCard).join('')}</div><div class="set-card">
      ${row('Сцена во весь экран плеера', 'Парта, стена, тарелка или телевизор вместо обычного экрана песни. Переключить можно и в самом плеере: кнопка вверху', tog('expScene', settings.expScene !== false))}
      ${row('Звуки телевизора в VHS', 'Щелчки, шипение ленты, мотор магнитофона, а музыка звучит как из старого динамика. То же самое — щелчок по решётке динамика', tog('tvSound', settings.tvSound !== false))}
      ${row('Видео на телевизоре VHS', n ? `Добавлено: ${n}. Выбирать и убирать — правой кнопкой по сцене` : 'Своё видео на экране телевизора: поверни ручку «Канал» в сцене VHS или нажми правой кнопкой', n ? `<button class="btn" data-cmd="tv-clear">${I.trash}Убрать все</button>` : '')}
    </div></div>`;
}

/** Ручки нуарного стиля (2.3.2): появляются под своей группой, когда такой стиль выбран. */
function knobRows() {
  const id = settings.style, list = KNOBS[id];
  if (!list) return '';
  const now = knobsOf(id, settings);
  return `<div class="set-card style-knobs">${list.map(([name], i) => row(name, '', `<input type="range" data-knob="${i}" min="0" max="100" value="${Math.round(now[i] * 100)}" style="width:220px;accent-color:var(--accent)"><span class="time" style="width:64px;text-align:right">${Math.round(now[i] * 100)}%</span>`)).join('')}
      ${row(`Ручки стиля ${STYLES[id].name}`, 'Меняются сразу, у каждого стиля свои', `<button class="btn" data-cmd="knobs-reset">${I.refresh}Вернуть как было</button>`)}
    </div>`;
}

function styleGroups() {
  const ids = Object.keys(STYLES).filter((k) => !STYLES[k].md3 && !STYLES[k].user && k !== '__edit');
  const listed = new Set([...STYLE_GROUPS.flatMap((g) => g[1]), ...EXP_STYLES]);
  return STYLE_GROUPS.map(([name, list], i) => {
    const items = list.filter((k) => STYLES[k]).concat(i === 0 ? ids.filter((k) => !listed.has(k)) : []);
    return `<div class="overline sg-title">${name}</div><div class="styles-grid">${items.map(styleCard).join('')}</div>${list.includes(settings.style) ? knobRows() : ''}`;
  }).join('');
}

export function styleCard(id) {
  const s = STYLES[id];
  if (s.md3) return md3Card(id);
  const acc = s.accent;
  const r = s.cover ? Math.round(s.cover / 2.4) : 0;
  const sig = s.motif ? ` sig-${s.motif}` : '';
  const scene = s.scene ? ` scene-${s.scene}` : '';
  return `<button class="style-card${settings.style === id ? ' on' : ''}${sig}${scene}" data-style="${id}" style="--sa:${acc};--sb:${s.second || acc}">
    <div class="style-prev" style="background:${s.preview || s.bg}">
      ${s.scene ? `<span class="sc-tag">${SCENES[s.scene]}</span>` : ''}
      ${s.glow && !s.preview && !s.soften ? `<div style="position:absolute;left:-10px;top:-10px;width:120px;height:120px;border-radius:50%;background:radial-gradient(circle, ${acc}99, transparent 70%)"></div>` : ''}
      ${s.glass ? `<div style="position:absolute;inset:0;background:radial-gradient(60% 80% at 20% 30%, ${acc}88, transparent), radial-gradient(50% 70% at 90% 80%, #ff5cc866, transparent)"></div>` : ''}
      <div class="sp-cover" style="background:${s.dynamic ? 'linear-gradient(135deg,#ff7a59,#ffb547)' : acc};border-radius:${r}px;${s.glass ? 'border:1px solid rgba(255,255,255,.4);background:rgba(255,255,255,.2)' : ''}${s.neon ? `background:transparent;border:1.5px solid ${acc};box-shadow:0 0 14px ${acc}, inset 0 0 10px ${acc}66` : ''}${s.fx === 'space' ? `box-shadow:0 0 0 10px ${acc}22, 0 0 30px ${acc}` : ''}${s.light && s.soften ? 'box-shadow:0 10px 20px -8px rgba(70,55,35,.35)' : ''}"></div>
      <div class="sp-line" style="top:28px;width:70px;background:${s.text};border-radius:${s.radius ? 4 : 0}px"></div>
      <div class="sp-line" style="top:44px;width:46px;background:${s.muted};border-radius:${s.radius ? 4 : 0}px"></div>
      <div class="sp-bar" style="background:${s.line}"><div style="width:45%;height:100%;background:${s.fx === 'aurora' ? `linear-gradient(90deg,#8b5cff,${acc})` : acc};border-radius:${s.radius ? 4 : 0}px;${s.fx || s.neon ? `box-shadow:0 0 8px ${acc}` : ''}"></div></div>
    </div>
    <div class="sc-name"><div class="body-strong">${s.name}</div><div class="caption">${s.sub}</div></div></button>`;
}

export const APP_ICONS = {
  glow: 'Glow', sunset: 'Sunset', gold: 'Gold', clean: 'Clean', swiss: 'Swiss', frost: 'Frost',
  prism: 'Prism', moss: 'Moss', pulse: 'Pulse', capsule: 'Capsule', neon: 'Neon', vinyl: 'Vinyl',
};

export async function setAppIcon(name, shortcuts) {
  try {
    await invoke('set_app_icon', { name, shortcuts });
    if (shortcuts) toast('Иконка изменена. Ярлыки обновятся через пару секунд');
  } catch (e) {
    if (shortcuts) toast(`Не удалось сменить иконку: ${e}`);
  }
}

/** Список устройств вывода: сначала текущее, остальные подгружаются из ядра. */
function deviceSelect(key = 'audioDevice', none = 'Системное по умолчанию') {
  const cur = settings[key] || '';
  setTimeout(async () => {
    const box = $(`select[data-set="${key}"]`);
    if (!box) return;
    const { list = [] } = await engine.devices();
    const names = [...new Set([...(cur ? [cur] : []), ...list])].filter((n) => key === 'audioDevice' || n !== settings.audioDevice);
    box.innerHTML = `<option value="">${esc(tl(none))}</option>` + names.map((n) => `<option value="${esc(n)}" ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('');
  }, 0);
  return `<select class="select" data-set="${key}" data-noi18n><option value="">${esc(tl(none))}</option>${cur ? `<option selected value="${esc(cur)}">${esc(cur)}</option>` : ''}</select>`;
}

/** Состояние Musixmatch подставляется после отрисовки (1.34.1). */
function mxmLater() {
  if (settings.lyrMxm !== false) setTimeout(() => mxmStatusFill(), 0);
  return '';
}

/** Сколько треков с темпом и тональностью и идёт ли подсчёт (1.34). */
function bpmStatus() {
  setBkProgress(() => { if (S.view.name === 'settings') render($('#content').scrollTop); });
  if (BKQ.running) return `Считаю: ${BKQ.done} из ${BKQ.total}.`;
  const left = bkPending();
  return left ? `Посчитано: ${BK.size}, осталось ${left}.` : 'Посчитано для всей медиатеки.';
}

export const tog = (key, on) => `<button class="toggle${on ? ' on' : ''}" data-toggle="${key}"></button>`;
export const sel = (key, opts) => `<select class="select" data-set="${key}">${Object.entries(opts).map(([k, n]) => `<option value="${k}" ${String(settings[key]) === k ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
export const row = (label, hint, control) => `<div class="set-row"><div class="lbl"><div>${label}</div>${hint ? `<div class="caption">${hint}</div>` : ''}</div>${control}</div>`;
const SIZES = { small: 'Компактно', normal: 'Обычно', large: 'Крупно' };
export const range = (key, min, max, step, val, label) => `<input type="range" data-range="${key}" min="${min}" max="${max}" step="${step}" value="${val}" style="width:220px;accent-color:var(--accent)"><span class="time" data-range-v="${key}" style="width:64px;text-align:right">${label}</span>`;

/** Что даёт включённый режим; если эффекты настроены по-своему — так и скажем. */
const modeHint = () => (modeNow() ? MODES[modeNow()][1] : 'Сейчас эффекты настроены по-своему. Режим меняет их все сразу, вернуть можно через «Отменить»');

export function renderSettings(c) {
  if (!S.setTab) S.setTab = 'look';
  const folders = settings.folders.map((f, i) => `<div class="folder-row">${I.folder}<div class="grow">${esc(f)}</div><button class="icon-btn" data-cmd="rm-folder" data-i="${i}" title="Убрать">${I.close}</button></div>`).join('');
  const excl = settings.excluded.map((f, i) => `<div class="folder-row">${I.folder}<div class="grow">${esc(f)}</div><button class="icon-btn" data-cmd="rm-excl" data-i="${i}" title="Убрать">${I.close}</button></div>`).join('');
  c.innerHTML = `<div class="settings">${viewHead({ title: 'Настройки', noCover: true, actions: false })}
    <div class="set-tabs">
      ${SET_TABS.map(({ id, name, icon }) => `<button class="set-tab" data-settab="${id}">${I[icon] || ''}<span>${name}</span></button>`).join('')}
      <label class="set-search">${I.search}<input id="set-q" placeholder="Поиск" value="${esc(S.setQuery || '')}" spellcheck="false"></label>
    </div>
    <div class="set-mode chips" role="group" aria-label="Сколько настроек показывать"><button class="chip" data-setmode="simple" title="Только главное">Простые</button><button class="chip" data-setmode="fine" title="Все настройки Glow">Тонкие</button></div>
    <div class="set-empty muted" hidden>Ничего не нашлось</div>
    <div class="set-group"><div class="heading">Режим Glow</div><div class="set-card">
      ${row('Сколько красоты', modeHint(), `<div class="chips">${Object.entries(MODES).map(([k, m]) => `<button class="chip${modeNow() === k ? ' on' : ''}" data-glowmode="${k}">${m[0]}</button>`).join('')}</div>`)}
    </div></div>
    <div class="set-group"><div class="heading">Медиатека</div><div class="set-card">
      ${row('Папки с музыкой', `${tracksWord(S.tracks.length)} в медиатеке`, `<button class="btn" data-cmd="add-folder">${I.plus}Добавить</button><button class="btn" data-cmd="rescan">${I.refresh}Пересканировать</button>`)}
      ${folders || '<div class="folder-row muted">Пока нет ни одной папки</div>'}
      ${row('Исключённые папки', 'Эти папки и всё внутри них не сканируются', `<button class="btn" data-cmd="add-excl">${I.plus}Исключить</button>`)}
      ${excl}
      ${row('Сканировать при запуске', 'При открытии Glow проверяет папки целиком', tog('scanOnStart', settings.scanOnStart))}
      ${row('Следить за папками', 'Скачал или скопировал трек — он появится в медиатеке сам, без перезапуска. Удалённые и изменённые файлы тоже обновятся', tog('watchFolders', settings.watchFolders))}
    </div></div>

    <div class="set-group"><div class="heading">Порядок в медиатеке</div><div class="set-card">
      ${row('Капсулы времени', capsulesText(), `<button class="btn" data-cmd="capsules">${I.timer}Показать</button>`)}
      ${row('Порядок в файлах', 'Узнать песни без названий, проверить качество, разложить файлы по папкам. Сначала покажет, что изменится', `<button class="btn" data-go="tidy">${I.tidy}Открыть</button>`)}
      ${row('Дубликаты', 'Одинаковые треки в нескольких копиях: покажет, какая лучше по качеству, лишние можно отправить в корзину', `<button class="btn" data-go="dupes">${I.search}Найти</button>`)}
      ${row('Пропавшие треки', 'Если файлы переместили или переименовали, Glow найдёт их по тегам и перенесёт плейлисты, оценки и историю', `<button class="btn" data-cmd="relink">${I.search}Найти</button>`)}
      ${row('Плейлисты из других плееров', 'Импорт .m3u и .m3u8 — или просто перетащи файл плейлиста в окно Glow', `<button class="btn" data-cmd="m3u-import">${I.playlist}Импорт .m3u</button>`)}
    </div></div>


    <div class="set-group"><div class="heading">Мои стили</div>
      <div class="caption" style="margin:-4px 0 12px">Собери свой дизайн из слоёв: тема, акцент, формы, шрифт, эффекты, экран плеера. Правый клик по любому стилю ниже — «Создать на его основе».</div>
      <div class="actions" style="margin:0 0 14px"><button class="btn primary" data-cmd="style-new">${I.plus}Создать свой стиль</button><button class="btn" data-cmd="style-pic">${I.palette}Из картинки</button><button class="btn" data-cmd="style-import">${I.folder}Импорт .glowtheme</button></div>
      ${loadCustom().length ? `<div class="styles-grid">${loadCustom().map((c) => `<div class="ucard">${styleCard(c.id)}<button class="icon-btn ucard-more" data-umore="${esc(c.id)}" title="Действия">${I.more}</button></div>`).join('')}</div>` : ''}
    </div>

    <div class="set-group"><div class="heading">Стиль</div>${styleGroups()}</div>
    ${expGroup()}
    <div class="set-group"><div class="heading">Стиль под жанр альбома</div><div class="set-card">
      ${row('Менять стиль вместе с музыкой', settings.genreOn ? genreNote() : 'Заиграл джаз — Glow одет под джаз, начался метал — под метал. Выбранный руками стиль держится до следующего альбома', tog('genreOn', settings.genreOn))}
      ${settings.genreOn ? `<div class="genre-grid">${GENRES.map(([id, name]) => `<label><span>${name}</span>${genreSel(id)}</label>`).join('')}</div>
      ${Object.keys(settings.genreMap || {}).length ? row('Свои пары', 'Вернуть стили, которые Glow подобрал сам', `<button class="btn" data-cmd="genre-reset">${I.refresh}Сбросить</button>`) : ''}` : ''}
    </div></div>
    <div class="set-group"><div class="heading">Стиль по времени суток</div><div class="set-card">
      ${row('Включить', 'В выбранные часы включается свой стиль, после окна возвращается прежний', tog('todOn', settings.todOn))}
      ${row('С', 'Начало окна', sel('todFrom', HOURS))}
      ${row('До', 'Конец окна; если он раньше начала, окно идёт через полночь', sel('todTo', HOURS))}
      ${row('Стиль в это время', '', sel('todStyle', todStyles()))}
    </div></div>
    <div class="set-group"><div class="heading">Material You</div>
      <div class="caption" style="margin:-4px 0 12px">Тёмные темы на системе Material 3: поверхности и выделения строятся по тональным уровням, поэтому текст всегда читается.</div>
      <div class="styles-grid">${Object.keys(STYLES).filter((k) => STYLES[k].md3).map(styleCard).join('')}</div></div>

    <div class="set-group"><div class="heading">Иконка приложения</div>
      <div class="caption" style="margin:-4px 0 12px">Меняется сразу в окне и на панели задач, а также у ярлыков Glow на рабочем столе и в меню «Пуск».</div>
      <div class="icon-grid">${Object.entries(APP_ICONS).map(([k, n]) => `<button class="icon-pick${settings.appIcon === k ? ' on' : ''}" data-appicon="${k}"><img src="icons/app/${k}.png" alt="" draggable="false"><span>${n}</span></button>`).join('')}</div></div>

    <div class="set-group"><div class="heading">Цвет</div><div class="set-card">
      ${STYLES[settings.style] && STYLES[settings.style].md3 ? `
      ${row('Палитра из обложки', 'Dynamic Artwork: вся схема — поверхности, выделения, прогресс — строится из обложки текущего трека', tog('md3Dynamic', settings.md3Dynamic))}
      ${STYLES[settings.style].custom ? `${row('Исходный цвет', 'Accent Seed: из одного цвета Glow строит всю тёмную палитру' + (settings.md3Dynamic ? '. Пока включена палитра из обложки, используется она' : ''), '')}
      <div class="swatches">${MD3_SEEDS.map((a) => `<button class="swatch${settings.md3Seed === a ? ' on' : ''}" data-md3seed="${a}" style="background:${a}"></button>`).join('')}
        <span class="spacer"></span><input class="hex" id="md3hex" value="${esc(settings.md3Seed)}" maxlength="7" spellcheck="false" title="Свой цвет HEX"></div>`
        : row('Свой исходный цвет', 'Выбери тему «Material You», чтобы задать любой цвет', '')}`
      : `${row('Откуда брать цвет', 'Цвет свечения, прогресса и активных кнопок', `<div class="chips">${[['cover', 'Из обложки'], ['custom', 'Свой'], ['mix', 'Смешать']].map(([k, n]) => `<button class="chip${settings.accentMode === k ? ' on' : ''}" data-accent-mode="${k}">${n}</button>`).join('')}</div>`)}
      <div class="swatches">${ACCENTS.map((a) => `<button class="swatch${settings.customAccent === a ? ' on' : ''}" data-accent="${a}" style="background:${a}"></button>`).join('')}
        <span class="spacer"></span><input class="hex" id="hex" value="${esc(settings.customAccent)}" maxlength="7" spellcheck="false" title="Свой цвет HEX"></div>`}
      ${STYLES[settings.style] && STYLES[settings.style].md3 ? `
      ${row('Схема Material You', 'Спокойная — как в Android по умолчанию; яркая и выразительная — насыщеннее; «верная обложке» — контейнеры ровно цвета обложки', sel('md3Variant', { tonal: 'Спокойная', vibrant: 'Яркая', expressive: 'Выразительная', fidelity: 'Верная обложке', mono: 'Монохромная' }))}
      ${STYLES[settings.style].mglass ? '' : row('Светлая или тёмная', '«Как в Windows» переключается вместе с темой системы', sel('md3Mode', { dark: 'Тёмная', light: 'Светлая', system: 'Как в Windows' }))}` : ''}
      ${row('Контрастность', 'Для всех стилей: средняя и высокая делают второстепенный текст и линии заметнее', sel('contrast', { standard: 'Стандартная', medium: 'Средняя', high: 'Высокая' }))}
    </div></div>

    ${STYLES[settings.style] && STYLES[settings.style].liquid ? `<div class="set-group"><div class="heading">Стекло</div><div class="set-card">
      ${row('Толщина стекла', 'Сила размытия фона под панелями', range('glassBlur', 6, 60, 1, settings.glassBlur, settings.glassBlur + ' px'))}
      ${row('Прозрачность', 'Насколько стекло затемнено', range('glassAlpha', 0.04, 0.45, 0.01, settings.glassAlpha, Math.round(settings.glassAlpha * 100) + '%'))}
      ${row('Подкрасить цветом обложки', 'Стекло берёт оттенок играющего трека', tog('glassTint', settings.glassTint))}
      ${settings.realGlass === 'off' ? row('Эффект линзы', 'Фон по краям стекла слегка искажается. Может нагружать слабые видеокарты', tog('glassLens', settings.glassLens)) : ''}
    </div></div>` : ''}

    <div class="set-group"><div class="heading">Свет и материал</div><div class="set-card">
      ${row('Единый свет', 'Обложка светит на весь Glow: ближние кнопки и карточки ловят её цвет и отбрасывают тени', tog('unilight', settings.unilight !== false))}
      ${settings.unilight !== false ? row('Яркость света', '', range('luxPower', 0.2, 1, 0.05, settings.luxPower, Math.round(settings.luxPower * 100) + '%')) : ''}
      ${row('Настоящее стекло', 'Панели преломляют фон, край переливается радугой, блик идёт за мышью', sel('realGlass', { auto: 'Где подходит стилю', all: 'Во всех стилях', off: 'Выключено' }))}
      ${row('Живая краска', 'Цвета обложки растекаются по фону, как чернила в воде. Бас толкает волны, мышь оставляет след', sel('ink', { all: 'Окно и экран плеера', now: 'Только экран плеера', off: 'Выключена' }))}
      ${settings.ink !== 'off' ? row('Густота краски', '', range('inkPower', 0.2, 1, 0.05, settings.inkPower, Math.round(settings.inkPower * 100) + '%')) : ''}
    </div></div>

    <div class="set-group"><div class="heading">Праздники</div><div class="set-card">
      ${row('Праздники', 'Маленькие сюрпризы в особенные дни', tog('holiday', settings.holiday !== false))}
      ${row('Редкие дни', 'Луна в полнолуние, звездопад, Хеллоуин: приходят сами в свою дату', tog('rareDays', settings.rareDays !== false))}
      ${row('Посмотреть редкий день', 'Покажется на 20 секунд', `<div class="chips rare-chips">${Object.entries(RARE).map(([k, r]) => `<button class="chip" data-rare="${k}">${r[0]}</button>`).join('')}</div>`)}
    </div></div>

    <div class="set-group"><div class="heading">Живой интерфейс</div><div class="set-card">
      ${row('Живые кнопки', `У каждого стиля свой материал: вес, пружина и блеск. Сейчас: ${tl(MAT_NAMES[materialOf(settings.style)])}`, tog('alive', settings.alive !== false))}
      ${row('Звук кнопок', 'Тихий щелчок материала. Идёт в устройство Windows по умолчанию', sel('tapSound', { off: 'Выключен', soft: 'Тихий', normal: 'Обычный' }))}
      ${row('Заставка при запуске', 'Около секунды, у каждого стиля своя. Любой щелчок её пропускает', tog('splash', settings.splash !== false))}
    </div></div>

    <div class="set-group"><div class="heading">Свечение и анимации</div><div class="set-card">
      ${row('Сила свечения', 'Swiss и Liquid Glass не светятся', range('glow', 0, 1, 0.05, settings.glow, Math.round(settings.glow * 100) + '%'))}
      ${row('Анимации', 'Плавные переходы, частицы, движение обложки', tog('animations', settings.animations))}
      ${row('Плавная прокрутка', 'Списки мягко едут за колесом мыши, а не прыгают рывками', tog('smoothScroll', settings.smoothScroll !== false))}
      ${row('Живые детали стиля', 'Лучи у Aura, снег у Nordic, угли у Copper, светлячки у Soft Dark и другие — лёгкий слой поверх фона окна', tog('styleMotifs', settings.styleMotifs !== false))}
    </div></div>

    <div class="set-group"><div class="heading">Glow понимает музыку</div><div class="set-card">
      ${row('Режиссёр', 'Glow заранее знает, где дроп: перед ним свет гаснет и камера замирает, потом всё взрывается', tog('director', settings.director !== false))}
      ${row('Туман расступается за курсором', 'Стиль Morning Haze: дымка расходится под мышью, горы чуть сдвигаются', tog('scapeCursor', settings.scapeCursor === true))}
      ${row('Буквы под музыку', 'Название трека толстеет на басу, тянется на вокале и дрожит на тарелках', tog('letters', settings.letters !== false))}
    </div></div>

    <div class="set-group"><div class="heading">Погода и сезон</div><div class="set-card">
      ${row('Что за окном', 'Дождь стекает по стеклу и преломляет обложку, снег ложится на панель, листья качаются на ветру', sel('weather', WEATHER))}
      ${settings.weather === 'auto' ? row('Город', `<span id="wx-state" data-noi18n>${esc(weatherText())}</span>`, `<input class="hex wx-city" id="wx-city" placeholder="Название города" spellcheck="false" autocomplete="off"><button class="btn" data-cmd="wx-city">${I.search}Найти</button>`) : ''}
      ${settings.weather !== 'off' ? row('Сила', 'Сколько капель, снега и листьев', range('weatherPower', 0.4, 1.6, 0.1, settings.weatherPower, Math.round(settings.weatherPower * 100) + '%')) : ''}
      ${settings.weather === 'auto' ? '<div class="set-row caption">Погода — Open-Meteo.com. Glow отправляет туда только название города или его координаты. Когда нет осадков, показывается время года.</div>' : ''}
    </div></div>

    ${profilesCard()}
    <div class="set-group"><div class="heading">Экран воспроизведения</div><div class="set-card">
      ${STYLES[settings.style] && STYLES[settings.style].user ? '<div class="set-row caption">У своего стиля экран плеера настраивается в редакторе стиля (слой «Экран плеера»). Ниже — настройки для остальных стилей.</div>' : ''}
      ${row('Сцена', 'Что в центре вместо обложки. «Как в стиле» — у Dark Premium винил, у Studio кассета, у Deep Space планета…', sel('scene', { auto: 'Как в стиле', ...SCENES }))}
      ${row('Фон', '', sel('backdrop', BACKDROPS))}
      ${row('Фон открытой песни', 'Цвет дизайна — цвет стиля, а не обложки. Размытая обложка при этом скрывается', sel('nowBg', { cover: 'Из обложки', design: 'Цвет дизайна' }))}
      ${row('Справа от обложки', '', sel('nowSide', { lyrics: 'Текст песни', queue: 'Очередь' }))}
      ${row('Полоса перемотки', 'Полоса трека: «Волна» показывает громкость по всему треку, «Почерк» — рукописный узор песни и точки на дропах', sel('seekLook', { wave: 'Волна', print: 'Почерк', line: 'Простая линия' }))}
      ${row('Качество графики', 'Меньше — легче для слабых видеокарт: меньше частиц и детализация жидкого света', sel('quality', QUALITIES))}
    </div></div>

    <div class="set-group"><div class="heading">Вкладки и рабочие места</div><div class="set-card">
      ${row('Рабочее место', 'У каждого места свои панели, столбцы и размер окна. Glow запоминает их сам. Alt+1–4', `<div class="chips">${Object.entries(DESKS).map(([id, d]) => `<button class="chip${(settings.desk || '') === id ? ' on' : ''}" data-desk="${id}">${I[d.icon]}${d.name}</button>`).join('')}</div>`)}
      ${row('Второе окно рядом', 'Плейлист, очередь или альбом рядом с медиатекой. Песни перетаскиваются прямо на место. Ctrl+\\', tog('paneOn', settings.paneOn))}
      ${row('Помнить вкладки', 'После запуска откроются те же вкладки на тех же местах. Новая вкладка — Ctrl+T или средняя кнопка мыши по разделу', tog('tabsKeep', settings.tabsKeep !== false))}
    </div></div>

    <div class="set-group"><div class="heading">Списки треков</div><div class="set-card">
      ${row('Столбцы в списке', 'Что показывать в строках. То же меню открывает правый щелчок по шапке списка. В узком окне лишнее прячется само', `<div class="chips col-chips">${COLS.map(([id]) => `<button class="chip${colsOn().includes(id) ? ' on' : ''}" data-col="${id}" aria-pressed="${colsOn().includes(id)}">${colName(id)}</button>`).join('')}${settings.trackCols ? `<button class="chip" data-col="">Как было</button>` : ''}</div>`)}
      ${row('Размер строк', 'Компактно — больше песен на экране, крупно — видно издалека', sel('listSize', SIZES))}
      ${row('Размер карточек', 'Альбомы, исполнители и папки', sel('gridSize', SIZES))}
      ${row('Метка качества', 'Формат и уровень у каждой песни в списке и плеере, например «MP3 320 · Высокое». У дутых файлов после проверки видно настоящее качество', tog('qualTag', settings.qualTag))}
      ${row('Круговое меню', 'Зажми правую кнопку на песне и веди мышь к нужному действию. Короткий щелчок открывает обычное меню', tog('radial', settings.radial))}
      ${row('Кнопки-фильтры над списком', 'Любимые, без потерь, новые, жанр и годы одним нажатием. Ctrl+F ищет по открытому списку и без них', tog('listChips', settings.listChips !== false))}
      ${row('Почерк трека в списках', 'У каждой песни свой узор из её звука: в строках, на альбоме под мышкой и на карточке для сторис', tog('trackPrint', settings.trackPrint !== false))}
      ${row('Темп и тональность в списках', 'Рядом с исполнителем: «128 · 8A» (BPM и ключ Camelot)', tog('showBpm', settings.showBpm !== false))}
    </div></div>

    <div class="set-group"><div class="heading">Обложка</div><div class="set-card">
      ${row('Движение обложки', '«Бит» — обложка и свечение пульсируют на ударах баса', sel('coverMotion', MOTIONS))}
      ${row('Живая обложка', 'Обложка чуть поворачивается за мышью, у картинки мягкий объём и блик, на басе она подаётся вперёд. Не работает с «Ken Burns» и при низком качестве графики', tog('liveCover', settings.liveCover !== false))}
      ${settings.liveCover !== false || settings.coverMotion === 'parallax' ? row('Наклон и глубина обложки', '', range('livePower', 0.1, 1, 0.05, settings.livePower, Math.round(settings.livePower * 100) + '%')) : ''}
      ${row('Обложка из частиц', 'При смене трека обложка рассыпается и собирается в новую', tog('coverDust', settings.coverDust !== false))}
      ${row('Анимированные обложки', 'Свой GIF или видео вместо картинки: правой кнопкой по треку или альбому → «Анимированная обложка»', tog('motionCovers', settings.motionCovers !== false))}
    </div></div>

    <div class="set-group"><div class="heading">Текст песни</div><div class="set-card">
      ${row('Караоке-подсветка', 'Текущая строка заполняется по мере пения; если в .lrc есть метки на словах, подсвечиваются слова', tog('karaoke', settings.karaoke !== false))}
      ${settings.karaoke !== false ? row('Караоке по словам', 'Подсвечивается каждое слово, даже если в тексте есть только время строк: Glow делит строку по слогам', tog('karaokeWords', settings.karaokeWords !== false)) : ''}
      ${row('Язык перевода текстов', 'Кнопка «Перевод» под текстом песни показывает перевод под каждой строкой. Перевод сохраняется у себя', sel('lyrTransLang', { auto: 'Как язык интерфейса', ru: 'Русский', en: 'English', uk: 'Українська', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', pt: 'Português', pl: 'Polski', tr: 'Türkçe', ja: '日本語', ko: '한국어', 'zh-CN': '中文' }))}
      ${row('Текст с настроением', 'Грустная строка гаснет и стекает, злая трескается, крик занимает весь экран', tog('lyrMood', settings.lyrMood !== false))}
      ${row('Какой трек играет, в кинотексте', 'Обложка, название и исполнитель в углу, пока на экране большие слова', tog('kinoTrack', settings.kinoTrack !== false))}
    </div></div>

    <div class="set-group"><div class="heading">Свет по инструментам</div><div class="set-card">
      ${row('Свет по инструментам', 'У каждого инструмента свой прожектор на экране плеера: бочка бьёт снизу, малый режет лучами, тарелки искрят сверху, голос светит вокруг обложки', tog('instLight', settings.instLight === true))}
      ${settings.instLight ? `${row('Кто светит', 'Лампочки горят вживую: это то, что Glow слышит прямо сейчас. Нажми, чтобы погасить', `<div class="inst-lamps">${INST.map((k) => `<button data-inst="${k}" aria-pressed="${!(settings.instOff || []).includes(k)}">${INST_NAMES[k]}</button>`).join('')}</div>`)}
      ${row('Яркость прожекторов', '', range('instPower', 0.2, 1.2, 0.05, settings.instPower ?? 0.8, Math.round((settings.instPower ?? 0.8) * 100) + '%'))}` : ''}
    </div></div>

    <div class="set-group"><div class="heading">Визуализатор</div><div class="set-card">
      ${row('Визуализатор на весь экран', 'Живая картина в цветах обложки. Слушает звук и читает настроение: по тональности, словам и крику в голосе. На экране плеера клавиша G', `<button class="btn" data-cmd="milk">${I.milk}Открыть</button>`)}
      ${row('Визуализатор вместо фона', 'Та же картина позади обложки', tog('milkBack', settings.backdrop === 'milk'))}
      ${row('Что играет', 'Название и исполнитель в углу визуализатора, пока он открыт', tog('milkTag', settings.milkTag !== false))}
      ${row('Сцены', 'Ненужные можно убрать, Glow выбирает из оставшихся', `<div class="chips col-chips">${MILK_IDS.map((k) => `<button class="chip${(settings.milkOff || []).includes(k) ? '' : ' on'}" data-milkid="${k}" aria-pressed="${!(settings.milkOff || []).includes(k)}">${MILK[k].name}</button>`).join('')}</div>`)}
    </div></div>

    <div class="set-group"><div class="heading">Частицы и удары</div><div class="set-card">
      ${row('Частицы в бит', 'Вылетают из-за обложки на ударах; у каждого стиля свои', tog('particles', settings.particles))}
      ${row('Форма частиц', 'Как выглядят частицы на ударах и в потоке. «Как в стиле» — прежние формы стиля', sel('partPreset', PART_PRESETS))}
      ${row('Количество частиц', 'Сколько частиц на ударах и в потоке под музыку', range('partCount', 0.5, 2, 0.1, settings.partCount, Math.round(settings.partCount * 100) + '%'))}
      ${row('Чувствительность к ударам', 'Выше — чаще срабатывает на всплески (в том числе на хай-хетах)', range('beatSens', 0, 1, 0.05, settings.beatSens, Math.round(settings.beatSens * 100) + '%'))}
      ${row('Сила реакции обложки','Масштаб, поворот и вспышка обложки на ударах (работает при «Движении обложки: Бит»)', range('coverStrength', 0, 1, 0.05, settings.coverStrength, Math.round(settings.coverStrength * 100) + '%'))}
      ${row('Сила колец на вокале', 'Кольца от обложки на средних частотах; 0% — выключить', range('ringStrength', 0, 1, 0.05, settings.ringStrength, Math.round(settings.ringStrength * 100) + '%'))}
      ${row('Синхронизация вспышек', 'Если вспышки опережают удары, прибавь. Для Bluetooth обычно 150–300 мс', range('beatDelay', 0, 600, 10, settings.beatDelay, settings.beatDelay + ' мс'))}
    </div></div>


    <div class="set-group"><div class="heading">Звук</div><div class="set-card">
      ${row('Эквалайзер, усиление, баланс', 'Параметрический: свои полосы, профили наушников AutoEQ, пресеты, лимитер', `<button class="btn" data-cmd="open-eq">${I.eq}Открыть</button>`)}
      ${row('Место', 'Где как будто играет музыка. Кнопка рядом с эквалайзером: там же сила, скорость, петля и пульт по инструментам', sel('place', Object.fromEntries(PLACES.map((p, i) => [i, p[0]]))))}
      ${row('Объёмный звук в наушниках', 'Музыка звучит вокруг тебя, а не внутри головы', sel('space', Object.fromEntries(SPACES.map((p, i) => [i, p[0]]))))}
      ${row('Ночной режим', 'Сжимает громкость: тихое громче, громкое тише. Для фильмов и музыки на ночь', tog('nightMode', settings.nightMode))}
      ${row('ReplayGain', 'Выравнивание громкости по тегам', sel('replayGain', { off: 'Выкл', track: 'По треку', album: 'По альбому' }))}
      ${settings.replayGain !== 'off' ? row('Уровень выравнивания', 'Насколько громко звучат треки после ReplayGain. Песни сейчас пишут громче этого уровня, поэтому без выравнивания они ещё громче', sel('rgTarget', { '-18': 'Тихо, −18 LUFS', '-14': 'Как в стриминге, −14', '-11': 'Громко, −11' })) : ''}
      ${row('Считать громкость при проигрывании', 'Для трека без ReplayGain громкость измеряется в фоне при первом запуске и применяется со следующего', tog('rgAuto', settings.rgAuto))}
      ${row('Громкость для файлов без ReplayGain', `Glow сам измерит громкость (как ReplayGain 2, −18 LUFS). Посчитано: ${Object.keys(meta.rgCalc || {}).length}`, `<button class="btn" data-cmd="rg-scan">${I.eq}${S.rgScan ? 'Остановить' : 'Посчитать все'}</button>`)}
      ${row('Кроссфид для наушников', 'Немного низов из одного канала подмешивается в другой — звук не «сидит в голове», как в колонках', sel('crossfeed', { 0: 'Выкл', 1: 'Мягкий', 2: 'Средний', 3: 'Сильный' }))}
      ${row('Моно', 'Оба канала смешиваются в один — удобно с одним наушником', tog('mono', settings.mono))}
    </div></div>

    ${earGroups(range)}

    <div class="set-group"><div class="heading">Вывод звука</div><div class="set-card">
      ${row('Устройство вывода', 'Колонки, наушники или ЦАП. Работает с ядром Glow', deviceSelect())}
      ${row('Второе устройство', 'Музыка играет сразу на двух: например, колонки и наушники. Эквалайзер и громкость Glow действуют на оба', deviceSelect('audioDevice2', 'Нет'))}
      ${settings.audioDevice2 ? `${row('Громкость второго устройства', '', range('audioVol2', 0, 1, 0.01, settings.audioVol2, `${Math.round(settings.audioVol2 * 100)}%`))}
      ${row('Сдвиг второго устройства', 'Слышно эхо — подвинь, пока звук не сойдётся. У Bluetooth своя задержка: второе отстаёт — веди влево', range('audioShift2', -500, 500, 5, settings.audioShift2, `${settings.audioShift2 > 0 ? '+' : ''}${settings.audioShift2} мс`))}` : ''}
      ${row('Эксклюзивный режим', `<span id="out-st">${outText()}</span>`, tog('audioExclusive', settings.audioExclusive))}
      ${row('Звуковое ядро', 'Glow — своё ядро на Rust: все форматы (ALAC, APE, AIFF, WMA, DSD), переход без пауз до сэмпла. Браузер — прежний движок', sel('audioCore', { rust: 'Glow (Rust)', web: 'Браузер' }))}
    </div></div>

    <div class="set-group"><div class="heading">Переходы между треками</div><div class="set-card">
      ${row('Без пауз между треками', 'Следующий трек загружается заранее', tog('gapless', settings.gapless))}
      ${row('Пропускать тишину', 'Тишина в начале и в конце трека не играет. Файлы не меняются', tog('trimSilence', settings.trimSilence))}
      ${row('Плавный переход между треками', 'Кроссфейд: конец трека плавно перетекает в начало следующего. 0 — выключен', range('crossfade', 0, 12, 1, settings.crossfade, settings.crossfade ? settings.crossfade + ' с' : 'выкл'))}
      ${row('Умный кроссфейд', 'Внутри альбома — без кроссфейда, между альбомами переход начинается, когда трек затихает. Работает с ядром Glow', tog('smartCrossfade', settings.smartCrossfade !== false))}
      ${row('Диджей', 'Сводит соседние треки по долям и фразам: темп подгоняется, басы меняются на сильной доле. Концовка уходящего и вступление нового могут не доиграть. Внутри альбома не вмешивается', tog('dj', settings.dj))}
      ${settings.dj ? row('Длина сведения', '', sel('djBars', { 4: '4 такта', 8: '8 тактов', 16: '16 тактов' })) : ''}
    </div></div>

    <div class="set-group"><div class="heading">Что играет дальше</div><div class="set-card">
      ${row('Умный микс', 'При перемешивании и «Продолжать похожими» следующий трек подбирается по темпу и тональности — переходы ровнее', tog('smartMix', settings.smartMix))}
      ${row('Продолжать похожими', 'Когда очередь кончилась — тот же исполнитель, жанр и любимые', tog('autoContinue', settings.autoContinue))}
      ${row('Продолжать с места', 'После перезапуска очередь и позиция восстанавливаются', tog('resume', settings.resume))}
    </div></div>

    <div class="set-group"><div class="heading">Анализ музыки</div><div class="set-card">
      ${row('Разбирать медиатеку в фоне', `Glow слушает треки заранее и запоминает доли, куплеты и дропы. Без этого трек разбирается, когда включишь. ${mapsStatus()}`, tog('mapAuto', settings.mapAuto !== false))}
      ${row('Темп и тональность', `Glow сам определяет BPM и тональность (или берёт из тегов) — в фоне, по одному треку. ${bpmStatus()}`, `<button class="btn" data-cmd="bpm-scan">${I.eq}${BKQ.running ? 'Остановить' : 'Посчитать все'}</button>`)}
    </div></div>

    <div class="set-group"><div class="heading">Боковое меню</div><div class="set-card">
      ${row('Вид меню', 'Кнопка слева в заголовке окна или Ctrl+B прячет и возвращает меню', `<div class="chips">${[['full', 'Полное'], ['compact', 'Только иконки'], ['hidden', 'Скрыто']].map(([k, n]) => `<button class="chip${settings.sidebar.mode === k ? ' on' : ''}" data-navmode="${k}">${n}</button>`).join('')}</div>`)}
      ${row('Короткое меню', 'Главные разделы на виду, остальные — под «Ещё»', `<button class="toggle${settings.sidebar.more ? ' on' : ''}" data-cmd="short-nav"></button>`)}
      ${row('Пункты и группы', 'Порядок, скрытые пункты, свои группы, закреплённые альбомы, исполнители и папки', `<button class="btn" data-cmd="nav-edit">${I.edit}Настроить</button>`)}
    </div></div>

    <div class="set-group"><div class="heading">Язык</div><div class="set-card">
      ${row('Язык интерфейса', 'Interface language · окно перезапустится', sel('lang', { auto: 'Как в системе', ru: 'Русский', en: 'English' }))}
    </div></div>

    <div class="set-group"><div class="heading">Интернет</div><div class="set-card">
      ${row('Без интернета', 'Glow не ходит в сеть совсем: ни тексты, ни обложки, ни скробблинг. Прослушивания копятся и уйдут, когда выключишь', tog('offline', settings.offline))}
    </div></div>

    <div class="set-group"><div class="heading">Тексты и обложки</div><div class="set-card">
      ${row('Тексты песен из интернета', 'Если у трека нет своего текста, Glow найдёт его в открытых базах и сохранит у себя — дальше он работает без сети. Синхронный текст важнее обычного', tog('onlineLyrics', settings.onlineLyrics))}
      ${settings.onlineLyrics ? `${row('LRCLIB', 'Открытая база синхронных текстов', tog('lyrLrclib', settings.lyrLrclib !== false))}
      ${settings.ymOn ? row('Яндекс Музыка', 'Синхронные тексты из каталога Яндекса для любых треков, в том числе русских. Нужен вход в Яндекс Музыку', tog('lyrYandex', settings.lyrYandex !== false)) : ''}
      ${row('Musixmatch', `Самая большая база синхронных текстов. Доступ неофициальный: иногда просит капчу и может перестать работать<span id="mxm-st" data-noi18n></span>${mxmLater()}`, `<span style="display:flex;gap:8px;align-items:center"><button class="btn" data-cmd="mxm-check" id="mxm-check" style="display:none">Проверить сейчас</button>${tog('lyrMxm', settings.lyrMxm !== false)}</span>`)}
      ${row('BiniLyrics', 'Открытая база синхронных текстов. У части песен время есть у каждого слова', tog('lyrBini', settings.lyrBini !== false))}
      ${row('KuGou', 'Большой китайский каталог: там есть русские и узбекские песни, которых нет в LRCLIB', tog('lyrKugou', settings.lyrKugou !== false))}
      ${row('NetEase', 'Много синхронных текстов, в том числе русских и азиатских песен', tog('lyrNetease', settings.lyrNetease !== false))}
      ${row('Genius', 'Огромная база обычных текстов без времени строк, в том числе русских и рэпа. Спрашивается, если синхронного текста нигде нет', tog('lyrGenius', settings.lyrGenius !== false))}
      ${row('lyrics.ovh', 'Обычный текст без времени строк — если синхронного нигде нет', tog('lyrOvh', settings.lyrOvh !== false))}` : ''}
      ${row('Папка с текстами .lrc', settings.lyricsFolder ? `${esc(settings.lyricsFolder)} · найдено ${S.lrcIndex ? S.lrcIndex.size : 0}` : 'Тексты ищутся по имени файла или «Исполнитель - Название»', `<button class="btn" data-cmd="lrc-folder">${I.folder}${settings.lyricsFolder ? 'Сменить' : 'Выбрать'}</button>${settings.lyricsFolder ? `<button class="icon-btn" data-cmd="lrc-folder-clear" title="Убрать">${I.close}</button>` : ''}`)}
      ${row('Обложки из интернета', 'Правый клик по альбому или треку → «Изменить название и обложку» → «Найти в интернете». Источники: iTunes, Deezer, MusicBrainz и Last.fm', '')}
    </div></div>

    <div class="set-group"><div class="heading">Прокси</div><div class="set-card">
      ${row('Прокси для онлайн-функций', 'Яндекс Музыка, тексты и их перевод, обложки, скробблинг и обновления идут через прокси. Обмен с телефоном — напрямую. Пусто — без прокси', `<input class="field proxy-in" id="proxy-in" value="${esc(settings.proxy || '')}" placeholder="хост:порт или socks5://хост:порт" spellcheck="false"><button class="btn" data-cmd="proxy-apply">${I.check}Применить</button>`)}
    </div></div>

    <div class="set-group"><div class="heading">Яндекс Музыка</div><div class="set-card">
      ${row('Яндекс Музыка в Glow', 'Онлайн-дополнение: «Моя волна», лайки и плейлисты твоего аккаунта в меню слева. Музыка идёт потоком через звуковое ядро Glow (эквалайзер, AutoEQ и всё остальное работают) и не сохраняется на диск. API неофициальный — Яндекс может его изменить', tog('ymOn', settings.ymOn))}
      ${settings.ymOn ? `${row('Аккаунт', ymAccountText(), ymSignedIn() ? `<button class="btn" data-cmd="ym-logout">${I.close}Выйти</button>` : `<button class="btn" data-cmd="ym-login">${I.globe}Войти в Яндекс</button>`)}
      ${row('Качество', 'Без потерь — FLAC, если Яндекс отдаёт его без шифрования; иначе лучший MP3 или AAC', sel('ymQuality', { lossless: 'Без потерь', hq: 'Высокое', nq: 'Экономное' }))}` : ''}
    </div></div>

    <div class="set-group"><div class="heading">Скробблинг</div><div class="set-card">
      ${S.lfmAvail === false && !settings.lfmSession ? '' : row('Last.fm', settings.lfmSession ? `Подключён: ${esc(settings.lfmUser)}. Трек засчитывается, когда дослушан до половины или 4 минут` : 'Прослушивания попадут в твой профиль Last.fm. Откроется страница входа в браузере',
        settings.lfmSession ? `<button class="btn" data-cmd="lfm-disconnect">${I.close}Отключить</button>` : `<button class="btn" data-cmd="lfm-connect">${I.globe}Подключить</button>`)}
      ${row('ListenBrainz', settings.lbToken ? `Подключён: ${esc(settings.lbUser)}` : 'Открытая альтернатива Last.fm. Токен — на listenbrainz.org → Settings → User token',
        settings.lbToken ? `<button class="btn" data-cmd="lb-disconnect">${I.close}Отключить</button>` : `<input class="field lb-token" id="lb-token" placeholder="Токен" spellcheck="false"><button class="btn" data-cmd="lb-connect">${I.check}Подключить</button>`)}
      ${pendingScrobbles() ? row('Ждут отправки', `${pendingScrobbles()} прослушиваний — уйдут сами, когда появится интернет`, `<button class="btn" data-cmd="scrobble-flush">${I.refresh}Отправить сейчас</button>`) : ''}
    </div></div>

    <div class="set-group"><div class="heading">Discord</div><div class="set-card">
      ${row('Статус «Слушает» в Discord', 'Друзья видят трек, исполнителя и сколько осталось. Нужен запущенный Discord на этом компьютере', tog('discord', settings.discord))}
      ${row('Обложка в статусе', 'Glow ищет обложку альбома в iTunes, чтобы Discord её показал. Без этого — значок Glow', tog('discordCover', settings.discordCover))}
    </div></div>

    ${karaokeGroup()}
    ${world3dGroup()}
    ${extraGroups()}
    ${outsideGroups()}
    ${hearingGroup()}

    <div class="set-group"><div class="heading">Обмен с Android</div><div class="set-card">
      ${row('Файл обмена .glowsync', 'Плейлисты, избранное, оценки, счётчики и история. Треки сопоставляются по исполнителю и названию, поэтому пути к файлам на телефоне и ПК могут отличаться', `<button class="btn" data-cmd="sync-export">${I.folder}Экспорт</button><button class="btn" data-cmd="sync-import">${I.refresh}Импорт</button>`)}
    </div></div>

    <div class="set-group"><div class="heading">Данные и резервные копии</div><div class="set-card">
      ${row('Где хранятся данные', 'Настройки, папки, плейлисты, избранное, оценки, история и свои стили лежат в %APPDATA%\\Glow — обновление и переустановка их не трогают. При каждой смене версии Glow сам делает копию в папку backups.', '')}
      ${row('Резервная копия', 'Всё одним файлом .glowbackup — для переноса на другой компьютер или на всякий случай. Оценки, историю и плейлисты Glow и сам копирует раз в день, хранит последние семь дней', `<button class="btn" data-cmd="backup-save">${I.folder}Сохранить копию</button><button class="btn" data-cmd="backup-restore">${I.refresh}Восстановить</button><button class="btn" data-cmd="backup-restore" data-key="auto">Копии Glow</button>`)}
    </div></div>

    ${gameGroup()}
    ${padGroup()}

    <div class="set-group"><div class="heading">Подсказки</div><div class="set-card">
      ${row('Знакомить с функциями', 'Glow расскажет о функции, когда она к месту: не чаще раза в пять минут и каждую один раз', tog('tipsGuide', settings.tipsGuide))}
      ${row('Подсказки при наведении', 'Задержи мышь на кнопке — появится подпись и горячая клавиша', tog('tipsHover', settings.tipsHover !== false))}
      ${row('Значки «?» у сложных настроек', 'По клику — что это и когда включать', tog('tipsHelp', settings.tipsHelp !== false))}
      ${row('Отмечать новые функции', 'После обновления точка у нового пункта, пока его не откроешь', tog('tipsNew', settings.tipsNew !== false))}
      ${row('Тур по Glow', 'Меню, поиск, плеер, мини-плеер и настройки — меньше минуты', `<button class="btn" data-cmd="tips-tour">${I.info}Пройти тур</button>`)}
    </div></div>

    <div class="set-group"><div class="heading">Трей и панель задач</div><div class="set-card">
      ${row('Закрывать в трей', 'Крестик прячет Glow к часам, музыка играет дальше. Выйти — правой кнопкой по значку в трее', tog('closeToTray', settings.closeToTray))}
      ${row('Перехватывать мультимедиа-клавиши', 'Обычно клавиши ⏯ ⏭ ⏮ на клавиатуре и так работают через Windows. Включи, если они не реагируют', tog('mediaKeys', settings.mediaKeys))}
      ${row('Кнопки на миниатюре', 'Наведи на Glow в панели задач — под превью есть «Назад», «Играть/Пауза» и «Вперёд»', '')}
    </div></div>

    <div class="set-group"><div class="heading">Горячие клавиши</div><div class="set-card"><div class="keys">
      <div><span class="kbd">Пробел</span></div><div>Пауза / продолжить</div>
      <div><span class="kbd">←</span><span class="kbd">→</span></div><div>Перемотка на 5 секунд</div>
      <div><span class="kbd">Ctrl</span><span class="kbd">←</span><span class="kbd">→</span></div><div>Предыдущий / следующий трек</div>
      <div><span class="kbd">↑</span><span class="kbd">↓</span></div><div>По трекам в списке. На экране плеера и с Ctrl — громкость</div>
      <div><span class="kbd">Enter</span></div><div>Включить выбранный трек</div>
      <div><span class="kbd">Ctrl</span><span class="kbd">F</span></div><div>Поиск</div>
      <div><span class="kbd">Ctrl</span><span class="kbd">K</span></div><div>Быстрый поиск: треки, настройки и действия</div>
      <div><span class="kbd">K</span></div><div>Караоке</div>
      <div><span class="kbd">T</span></div><div>Кинотекст (F — во весь экран)</div>
      <div><span class="kbd">G</span></div><div>Визуализатор (F — во весь экран)</div>
      <div><span class="kbd">[</span><span class="kbd">]</span> <span class="kbd">P</span></div><div>Сменить сцену визуализатора, закрепить</div>
      <div><span class="kbd">C</span></div><div>Снять клип</div>
      <div><span class="kbd">Ctrl</span><span class="kbd">B</span></div><div>Показать / скрыть боковое меню</div>
      <div><span class="kbd">Ctrl</span><span class="kbd">T</span> <span class="kbd">W</span> <span class="kbd">Tab</span></div><div>Новая вкладка, закрыть, следующая</div>
      <div><span class="kbd">Ctrl</span><span class="kbd">Shift</span><span class="kbd">T</span></div><div>Вернуть закрытую вкладку</div>
      <div><span class="kbd">Ctrl</span><span class="kbd">\\</span></div><div>Второе окно рядом</div>
      <div><span class="kbd">Alt</span><span class="kbd">1</span>–<span class="kbd">4</span></div><div>Рабочие места</div>
      <div><span class="kbd">N</span></div><div>Экран воспроизведения</div>
      <div><span class="kbd">Q</span> <span class="kbd">S</span> <span class="kbd">R</span></div><div>Очередь, перемешать, повтор</div>
      <div><span class="kbd">L</span> <span class="kbd">M</span></div><div>В избранное, без звука</div>
      <div><span class="kbd">1</span>–<span class="kbd">5</span></div><div>Оценка играющему треку</div>
      <div>Медиаклавиши</div><div>Работают через системную панель Windows</div>
    </div></div></div>

    <div class="set-group"><div class="heading">О программе</div><div class="set-card">
      ${row(`Glow ${APP_VERSION.split('.').slice(0, 2).join('.')} для ПК`, `Версия ${APP_VERSION} · свечение от обложки, теперь на компьютере`, `<button class="btn" data-cmd="update-check">${I.refresh}Проверить обновления</button>`)}
      ${row('Проверять обновления при запуске', 'Не чаще раза в сутки. Glow спросит, прежде чем что-то ставить', tog('autoUpdate', settings.autoUpdate))}
    </div></div>
  </div>`;
  layoutSettings(c);
  c.querySelector('.settings').addEventListener('click', (e) => {
    const b = e.target.closest('[data-settab], [data-setpage], [data-setall]');
    if (!b) return;
    if (b.dataset.settab) openSetTab(b.dataset.settab, c);
    else if (b.dataset.setpage) toggleFold(b.dataset.setpage, c);
    else toggleAllFolds(c);
  });
  const q = c.querySelector('#set-q');
  q.addEventListener('input', () => { S.setQuery = q.value; applySettingsFilter(c); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Escape') { q.value = ''; S.setQuery = ''; applySettingsFilter(c); q.blur(); } });
}

export function userStyleMenu(id, x, y) {
  const c = getCustom(id);
  if (!c) return;
  showMenu(`<button class="mi" data-m="use">${I.check}Применить</button>
    <button class="mi" data-m="edit">${I.edit}Изменить</button>
    <button class="mi" data-m="dup">${I.plus}Создать копию</button>
    <button class="mi" data-m="share">${I.up}Поделиться кодом…</button>
    <button class="mi" data-m="export">${I.folder}Экспорт .glowtheme</button>
    <div class="mi-sep"></div><button class="mi" data-m="del">${I.trash}Удалить</button>`, x, y, async (cmd) => {
    if (cmd === 'use') useStyle(id);
    else if (cmd === 'edit') editor.open({ targetId: id });
    else if (cmd === 'dup') { duplicateCustom(id); render($('#content').scrollTop); toast('Копия создана'); }
    else if (cmd === 'share') shareWork(`style:${id}`);
    else if (cmd === 'export') {
      try {
        const ok = await invoke('save_theme', { name: `${c.name}.glowtheme`, content: exportData(c) });
        if (ok) toast('Стиль сохранён в файл');
      } catch (e) { toast(`Не удалось сохранить: ${e}`); }
    } else if (cmd === 'del') {
      if (!(await confirmModal('Удалить стиль?', `«${esc(c.name)}» и его история версий будут удалены.`))) return;
      deleteCustom(id);
      if (settings.style === id) { settings.style = c.base && STYLES[c.base] ? c.base : 'aura'; afterSetting('style'); }
      else render($('#content').scrollTop);
    }
  });
}

/**
 * Выбор стиля пользователем. Свой плеер из Design Lab перекрывает раскладку стиля
 * (сторону обложки и т. п.), поэтому при смене стиля он уходит в «Мои пресеты» и сбрасывается.
 */
export function useStyle(id) {
  settings.style = id;
  if (dropLook()) toast('Свой плеер из Design Lab сохранён в пресеты. Экран плеера теперь как в стиле', 4200);
  afterSetting('style');
}
/** Свой плеер из Design Lab уходит в «Мои пресеты». true — было что убирать. */
export function dropLook() {
  if (!settings.playerLook) return false;
  const n = normalizePlayer(settings.playerLook), key = (x) => JSON.stringify({ ...normalizePlayer(x), name: '' }), list = settings.labPresets || [];
  if (!list.some((x) => key(x) === key(n))) settings.labPresets = [n, ...list].slice(0, 40);
  settings.playerLook = null;
  return true;
}

export async function importStyle() {
  try {
    const path = await invoke('pick_theme');
    if (!path) return;
    const text = await invoke('read_text', { path });
    const item = addImported(JSON.parse(text));
    useStyle(item.id);
    toast(`Импортирован стиль «${item.name}»`);
  } catch (e) {
    toast(`Не удалось импортировать: ${e.message || e}`);
  }
}

const HK_NAMES = [['play', 'Пауза / продолжить'], ['next', 'Следующий трек'], ['prev', 'Предыдущий трек'], ['volup', 'Громче'], ['voldown', 'Тише'], ['mute', 'Выключить звук'], ['like', 'В избранное'], ['show', 'Показать, что играет'], ['voice', 'Голосовая команда']];

/** «Игровой режим»: глобальные клавиши, всплывашка поверх игр, Glow в Win+G. */
function gameGroup() {
  const map = hotkeyMap(settings.hotkeys);
  const bad = hotkeyClashes(map);
  const busy = new Set(S.hotkeysBusy || []);
  const keys = HK_NAMES.map(([a, n]) => {
    const k = map[a];
    const warn = bad.has(a) ? 'Такое же сочетание у другого действия' : busy.has(k) ? 'Занято другой программой' : '';
    return `<div>${n}</div><div class="hk-cell"><button class="btn hk-btn${warn ? ' hk-bad' : ''}" data-cmd="hk-set" data-key="${a}" title="Нажми и введи сочетание. Backspace — убрать, Esc — отмена">${k ? `<span data-noi18n>${esc(comboLabel(k))}</span>` : '<span class="muted">нет</span>'}</button>${warn ? `<span class="caption hk-warn">${warn}</span>` : ''}</div>`;
  }).join('');
  return `<div class="set-group"><div class="heading">Игровой режим</div><div class="set-card">
      ${row('Глобальные горячие клавиши', 'Работают, даже когда Glow свёрнут или ты в игре. Лучше сочетания с Ctrl+Alt или F13–F24 и цифровой блок: обычные клавиши нужны игре', tog('globalHotkeys', settings.globalHotkeys))}
      ${settings.globalHotkeys ? `<div class="hk-grid">${keys}</div>
      ${row('', '', `<button class="btn" data-cmd="hk-reset">${I.refresh}Как было</button>`)}` : ''}
      ${row('Всплывашка поверх игры', 'Обложка и название при смене трека, громкость и лайк по клавишам. Не забирает фокус у игры и пропускает щелчки', sel('gameOverlay', { games: 'Только в играх', always: 'Всегда, когда Glow свёрнут', off: 'Выключена' }))}
      ${settings.gameOverlay !== 'off' ? row('Где показывать', '', `${sel('gameOverlayPos', { tl: 'Слева вверху', tc: 'По центру вверху', tr: 'Справа вверху', bl: 'Слева внизу', br: 'Справа внизу' })}<button class="btn" data-cmd="game-test">${I.play}Проверить</button>`) : ''}
      ${row('Glow в Win+G и окне громкости Windows', 'Трек, обложка и кнопки в Xbox Game Bar (Win+G → «Мультимедиа») и рядом с громкостью Windows. Мультимедиа-клавиши клавиатуры тоже идут сюда', tog('gameSmtc', settings.gameSmtc !== false))}
      ${row('Совет для полноэкранных игр', 'В эксклюзивном полноэкранном режиме Windows не пускает окна поверх игры: всплывашки не видно, работают клавиши и Win+G. В настройках графики игры выбери «Без рамки» или «Оконный во весь экран» — тогда видно и всплывашку', '')}
    </div></div>`;
}

const PAD_HELP = [
  ['Крестовина / левый стик', 'Перемещать рамку по кнопкам и трекам'],
  ['A', 'Выбрать, на треке — включить'],
  ['B', 'Назад, закрыть окно или меню'],
  ['Menu (☰)', 'Меню трека, как правая кнопка мыши'],
  ['X / Y', 'Пауза / в избранное'],
  ['LB / RB', 'Предыдущий / следующий трек'],
  ['LT / RT', 'Тише / громче'],
  ['Правый стик', 'Прокрутка'],
];

/** «Геймпад» (1.25): интерфейс Glow с геймпада и сочетания с модификатором из игры. */
function padGroup() {
  const m = settings.padMod || 'View';
  const combos = [['A', 'Пауза / продолжить'], ['LB / RB', 'Предыдущий / следующий трек'], ['↑ / ↓', 'Громче / тише'], ['Y', 'В избранное'], ['X', 'Выключить звук'], ['B', 'Показать, что играет'], ['Menu (☰)', 'Меню поверх игры: плейлисты, избранное, недавние']];
  const grid = (rows, pre = '') => `<div class="hk-grid pad-grid">${rows.map(([k, v]) => `<div><span class="pad-key" data-noi18n>${pre}${k}</span></div><div class="caption">${v}</div>`).join('')}</div>`;
  return `<div class="set-group"><div class="heading">Геймпад</div><div class="set-card">
      ${row('Управление с геймпада', 'Xbox и совместимые (XInput). Когда Glow впереди — геймпад управляет интерфейсом. В игре и в фоне — сочетания с кнопкой-модификатором', tog('pad', settings.pad !== false))}
      ${settings.pad !== false ? `${row('Кнопка-модификатор', 'Держи её и жми вторую кнопку. Игра тоже видит эти нажатия: Windows не даёт их перехватить, поэтому выбери кнопку, которая в игре ничего важного не делает', sel('padMod', { View: 'View (⧉)', L3: 'Нажатие левого стика', R3: 'Нажатие правого стика' }))}
      <div class="row-cap caption">В окне Glow</div>${grid(PAD_HELP)}
      <div class="row-cap caption">Везде, в том числе в игре</div>${grid(combos, `${m === 'View' ? 'View' : m} + `)}
      ${row('Меню поверх игры', 'Видно в оконном режиме и «Без рамки». В эксклюзивном полноэкранном режиме меню не видно: сочетания работают', '')}` : ''}
    </div></div>`;
}

export function afterSetting(key, rerender = true) {
  saveSettings();
  outSetting(key);
  // 1.36: стиль перетекает в стиль; если переход невозможен, меняем сразу, как раньше.
  if (key === 'style' && styleMorph(async () => { await refreshTheme(); if (rerender && S.view.name === 'settings') render($('#content').scrollTop); })) return;
  if (key === 'voice' || key === 'voiceWake') { voiceBtn(); wakeSync(); if (key === 'voice' && rerender && S.view.name === 'settings') render($('#content').scrollTop); }
  if (key === 'radio') { const on = settings.radio; settings.radio = !on; radioOn(on); if (rerender && S.view.name === 'settings') render($('#content').scrollTop); }
  if (key === 'weather') fetchWeather(true);
  if (key === 'weatherPower') applyWeather();
  if (['unilight', 'luxPower', 'realGlass', 'ink', 'inkPower', 'coverDust', 'motionCovers', 'quality'].includes(key)) placeStage();
  if (key === 'holiday' || key === 'animations') { applyHoliday(); applyRare(); }
  if (key === 'rareDays') applyRare();
  if (key === 'w3dFest' || key === 'holiday') pushFest();
  if (key === 'styleKnobs') placeScape();
  if (key === 'expScene') placeStage();
  if (key === 'quality') refitScene();
  if (key === 'alive' || key === 'animations') applyAlive();
  if (key === 'tapSound') tapSound(materialOf(settings.style), 0.5);
  if (key === 'genreOn' || key === 'genreMap') checkGenreStyle(true);
  if (['style', 'styleMotifs', 'accentMode', 'nowBg', 'customAccent', 'glow', 'animations', 'contrast', 'md3Dynamic', 'md3Seed', 'md3Variant', 'md3Mode', 'glassBlur', 'glassAlpha', 'glassTint', 'glassLens'].includes(key)) refreshTheme();
  if (key === 'paneOn') togglePane(settings.paneOn);
  if (key === 'listSize' || key === 'gridSize') { setDensity(settings.listSize, settings.gridSize); S.vl && S.vl.refresh(); }
  if (key === 'place') settings.place = +settings.place;
  if (key === 'qualTag') { updateNowPlaying(); S.vl && S.vl.refresh(); }
  if (key === 'noiseMax') noiseMax();
  if (['replayGain', 'gapless', 'place', 'space', 'restoreHigh', 'restorePunch', 'rgPreamp', 'rgTarget', 'crossfade', 'audioCore', 'audioDevice', 'audioExclusive', 'audioDevice2', 'audioVol2', 'audioShift2', 'trimSilence', 'mono', 'crossfeed', 'nightMode', 'smartCrossfade', 'seekLook', 'dj', 'djBars'].includes(key)) { applyAudio(); prepareNext(); if (key === 'seekLook') renderWave(true); }
  if (key === 'karModel' || key === 'karCompute' || key === 'karCacheGb') applyKaraoke();
  if (key === 'lang') { flushNow(); (window.__glowFlush ? window.__glowFlush() : Promise.resolve()).then(() => location.reload()); return; }
  if (['todOn', 'todFrom', 'todTo', 'todStyle'].includes(key)) checkTimeStyle();
  if (key === 'ymOn') renderSidebar();
  if (key === 'webRemote') { applyRemote(); return; }
  if (key === 'mapAuto') { if (settings.mapAuto) scheduleMaps(500); else stopMaps(); }
  if (key === 'trackPrint') { renderWave(true); S.vl && S.vl.refresh(); }
  if (key === 'letters' || key === 'animations') dressTitle();
  if (key === 'lyrMood') moodLyrics();
  if (key === 'milkTag') milkTag();
  if (key === 'bpmAuto') { if (settings.bpmAuto) scheduleBk(0); else stopBk(); }
  if (['instLight', 'instPower', 'instOff'].includes(key)) placeInst();
  if (key === 'backdrop' || key === 'instLight') placeMilk();
  if (['showBpm'].includes(key)) S.vl && S.vl.refresh();
  if (key === 'karaokeWords' || key === 'lyrTransLang') { S.lyTr = null; if (S.nowOpen) renderNowRight(); if (settings.lyrTranslate) translateLyrics(); }
  if (key === 'ymQuality') invoke('ym_config', { quality: settings.ymQuality }).catch(() => {});
  if (key === 'watchFolders') { watchFolders(); if (settings.watchFolders) scan(true); }
  if (['discord', 'discordCover', 'offline'].includes(key)) updateDiscord(curTrack());
  if (key === 'offline' && !settings.offline) scheduleFlush(2000);
  if (key === 'gameSmtc') smtcReset();
  if (['tipsHover', 'tipsHelp', 'tipsNew'].includes(key)) applyTips();
  if (key === 'pad' || key === 'padMod') padEnable();
  if (['closeToTray', 'globalHotkeys', 'mediaKeys', 'hotkeys'].includes(key)) { applyDesktop().then(() => { if (S.view.name === 'settings') render($('#content').scrollTop); }); return; }
  if (['backdrop', 'coverMotion', 'particles', 'partPreset', 'quality', 'partCount', 'beatSens', 'coverStrength', 'ringStrength', 'beatDelay', 'animations', 'scene'].includes(key)) applyVisualSettings();
  if (key === 'nowSide' && S.nowOpen) renderNowRight();
  if (key === 'sort') { render(0); return; }
  if (rerender && S.view.name === 'settings') render($('#content').scrollTop);
}

