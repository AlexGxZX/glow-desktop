// Glow для ПК — outside.js (2.4): «За окном». Рассказывает обоям, заставке, виджету OBS и подсветке, что сейчас играет,
// и держит их настройки. Пока ничего из этого не включено, не делает ни одного лишнего шага.

import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { songFacts } from './live.js';
import { loadImg } from './glu.js';
import { milkPalette } from './milk.js';
import { LIGHT_FX, OBS_LOOKS, PICS } from './outkit.js';
import { range, row, sel, tog } from './settings.js';
import { mapNow, onMap } from './songmap.js';
import { S, curTrack, engine, saveSettings, settings } from './state.js';
import { STYLES } from './theme.js';
import { $, LANG, TAURI, esc, invoke, picSrc, toast } from './util.js';

const O = { t: 0, sent: '', at: 0, place: 0, force: false, colors: null, colorsFor: null, showing: 0, url: '', error: '', found: null, busy: '', seen: null, poll: 0, set: '', lights: '' };
const call = (cmd, args) => (TAURI ? invoke(cmd, args) : Promise.reject(new Error('no core')));

/** Нужно ли кому-нибудь знать, что играет. */
const heard = () => settings.wallOn || settings.saverOn || settings.obsOn || settings.lightsOn || O.showing > Date.now();

// ---------- Что играет ----------

const rgbOf = (name) => { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/[\s,]+/).map(Number); return v.length === 3 && v.every(Number.isFinite) ? v : null; };

/** Цвета обложки для ламп и визуализатора. Считаются один раз на обложку. */
async function dress(cover, accent) {
  const key = `${cover}|${cover ? '' : accent}`;
  if (O.colorsFor === key) return;
  O.colorsFor = key;
  let px = null;
  const im = await loadImg(cover && picSrc(cover, 512));
  if (O.colorsFor !== key) return;
  if (im) try {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(im, 0, 0, 32, 32); px = x.getImageData(0, 0, 32, 32).data;
  } catch { /* чужая картинка без разрешения: хватит акцента */ }
  O.colors = milkPalette(px, accent).map((c) => c.map(Math.round));
  outPush();
}

/** Своему стилю из мастерской подходит картина стиля, от которого он сделан. */
const ownPic = () => { if (settings.backdrop === 'milk') return 'milk'; const s = STYLES[settings.style]; return (s && s.user && (s.layers?.player?.backdrop || s.base)) || ''; };

/** Скорость воспроизведения: книги и «Темп» играют не один к одному. */
const pace = () => (engine.paceOf && engine.track && engine.paceOf(engine.track)?.[0]) || 1;

function stateDoc() {
  const t = curTrack(), accent = rgbOf('--accent-rgb') || [124, 92, 255], cover = (t && t.cover) || '';
  dress(cover, accent);
  const colors = O.colors || [accent], facts = t ? songFacts(t) : null;
  return {
    path: t ? t.path : '', title: t ? t.title || '' : '', artist: t ? t.artist || '' : '', cover, dur: engine.duration || (t && t.duration) || 0, t: engine.time || 0, playing: !!engine.playing, rate: pace(),
    style: settings.style, own: ownPic(), lang: LANG, accent, second: colors[1] || accent, colors, knobs: settings.styleKnobs || {}, milkOff: settings.milkOff || [],
    lines: facts ? facts.lines : [], facts, map: t ? mapNow() : null,
    wall: { pic: settings.wallPic, place: settings.wallPlace, clock: settings.wallClock, lyric: settings.wallLyric, fps: +settings.wallFps || 60, dim: settings.wallDim },
    saver: { pic: settings.saverPic, clock: settings.saverClock, lyric: settings.saverLyric },
    obs: { look: settings.obsLook, lyric: settings.obsLyric, hide: settings.obsHide },
  };
}

/** Рассказать, если что-то изменилось. Место в песне там досчитывают сами. */
export function outPush() {
  if (!heard() || O.t) return;
  O.t = setTimeout(() => {
    O.t = 0;
    if (!heard()) return;
    const doc = stateDoc(), now = performance.now(), same = JSON.stringify({ ...doc, t: 0 });
    const guess = O.place + (doc.playing ? (now - O.at) / 1000 * doc.rate : 0);
    if (!O.force && same === O.sent && Math.abs(guess - doc.t) < 0.4) return;
    O.force = false; O.sent = same; O.at = now; O.place = doc.t;
    call('out_state', { doc }).catch(() => {});
  }, 90);
}

// ---------- Включить и настроить ----------

const lightCfg = () => { const l = settings.lights || {}; return { on: !!settings.lightsOn, effect: settings.lightFx, bright: settings.lightBright, openrgb: l.openrgb !== false, skip: l.skip || [], wled: l.wled || [], hue: l.hue || null }; };
const say = () => { if (S.view.name === 'settings') paint(); };

async function applyWalls() {
  const cfg = { wall: !!settings.wallOn, all: !!settings.wallAll, battery: !!settings.wallBattery, saver: settings.saverOn ? +settings.saverMin || 5 : 0, music: !!settings.saverMusic }, key = JSON.stringify(cfg);
  if (O.set === key) return;
  O.set = key;
  O.force = true; outPush(); // окну есть что показать уже в первом кадре
  try { await call('outside_set', { cfg }); O.error = ''; } catch (e) { O.error = TAURI ? String(e) : ''; if (O.error && cfg.wall) toast(O.error, 6000); }
  say();
}
async function applyObs() {
  try { O.url = await call('obs_set', { on: !!settings.obsOn }) || ''; } catch (e) { O.url = ''; if (TAURI) toast(String(e), 5000); }
  O.force = true; outPush(); say();
}
async function applyLights() {
  const cfg = lightCfg(), key = JSON.stringify(cfg);
  if (O.lights === key) return;
  O.lights = key; O.force = true; outPush();
  await call('lights_set', { cfg }).catch(() => {});
  watch();
}
/** Подключение занимает пару секунд: следим за ним, пока человек смотрит на настройки. */
function watch() {
  clearTimeout(O.poll);
  if (S.view.name !== 'settings' || !$('#ol-list')) return;
  call('lights_status').then((s) => { O.seen = s; paint(); }, () => {});
  O.poll = setTimeout(watch, 1500);
}

/** Настройка изменилась. */
export function outSetting(key) {
  if (!/^(wall|saver|obs|light)[A-Z]|^lights/.test(key)) return;
  if (/^(wall|saver)/.test(key)) applyWalls();
  if (key === 'obsOn') applyObs();
  if (/^light/.test(key)) applyLights();
  O.force = true; outPush();
}

// ---------- Настройки ----------

const pct = (v) => `${Math.round(v * 100)}%`;
export function outsideGroups() {
  setTimeout(() => { if ($('#ol-list')) { paint(); watch(); } }, 0);
  const s = settings;
  return `<div class="set-group"><div class="heading">Подсветка в такт</div><div class="set-card">
      ${row('Свет в такт музыке', 'Клавиатура, корпус, лента и лампы дышат цветами обложки. Когда выключишь, вернётся прежний режим', tog('lightsOn', s.lightsOn))}
      ${row('Характер света', '', sel('lightFx', LIGHT_FX))}
      ${row('Яркость света', '', range('lightBright', 0.1, 1, 0.05, s.lightBright, pct(s.lightBright)))}
      ${row('Устройства', '<span id="ol-state"></span>', `<button class="btn" data-ol="test">${I.sun}Проверить</button><button class="btn" data-ol="find" id="ol-find">${I.search}Найти</button>`)}
      <div id="ol-list"></div>
      <div class="folder-row muted caption">Клавиатуры, мыши и корпуса светятся через бесплатную программу OpenRGB: открой её и нажми Start Server на вкладке SDK Server. Ленты WLED и лампы Hue Glow находит в домашней сети сам. Вспышки мягкие, не чаще трёх в секунду</div>
    </div></div>
    <div class="set-group"><div class="heading">Живые обои</div><div class="set-card">
      ${row('Музыка на рабочем столе', '<span id="ow-state"></span>', tog('wallOn', s.wallOn))}
      ${row('Картина обоев', '', sel('wallPic', PICS))}
      ${row('Где обложка и название', '', sel('wallPlace', { center: 'По центру', right: 'Справа', left: 'Слева', none: 'Не показывать' }))}
      ${row('Строка песни на обоях', 'Если у текста есть время строк', tog('wallLyric', s.wallLyric))}
      ${row('Часы на обоях', '', tog('wallClock', s.wallClock))}
      ${row('Яркость обоев', 'Темнее — лучше видно значки', range('wallDim', 0.3, 1, 0.05, s.wallDim, pct(s.wallDim)))}
      ${row('Плавность обоев', '30 кадров вдвое меньше нагружают видеокарту', sel('wallFps', { 60: '60 кадров', 30: '30 кадров' }))}
      ${row('На всех экранах', 'Иначе только на главном', tog('wallAll', s.wallAll))}
      ${row('Беречь батарею', 'Обои замирают, когда ноутбук работает не от сети', tog('wallBattery', s.wallBattery))}
    </div></div>
    <div class="set-group"><div class="heading">Заставка</div><div class="set-card">
      ${row('Заставка Glow', 'Большая картина с песней, когда за компьютером никого нет. Любое движение мыши её прячет', `<button class="btn" data-ol="saver">${I.play}Показать сейчас</button>${tog('saverOn', s.saverOn)}`)}
      ${row('Появляется через', '', sel('saverMin', { 1: '1 минуту', 3: '3 минуты', 5: '5 минут', 10: '10 минут', 20: '20 минут', 30: '30 минут' }))}
      ${row('Только под музыку', 'Без музыки экран гаснет как обычно в Windows', tog('saverMusic', s.saverMusic))}
      ${row('Картина заставки', '', sel('saverPic', PICS))}
      ${row('Строка песни на заставке', '', tog('saverLyric', s.saverLyric))}
      ${row('Часы на заставке', '', tog('saverClock', s.saverClock))}
    </div></div>
    <div class="set-group"><div class="heading">Виджет для OBS</div><div class="set-card">
      ${row('Песня в трансляции', 'Прозрачная карточка с песней для стрима или записи. Видна только программам на этом компьютере', tog('obsOn', s.obsOn))}
      ${row('Вид виджета', '', sel('obsLook', OBS_LOOKS))}
      ${row('Строка песни в виджете', '', tog('obsLyric', s.obsLyric))}
      ${row('Прятать на паузе', '', tog('obsHide', s.obsHide))}
      ${s.obsOn ? row('Адрес для OBS', `<span class="mono" id="oo-url" data-noi18n>${esc(O.url)}</span>`, `<button class="btn" data-ol="open">${I.eye}Посмотреть</button><button class="btn primary" data-ol="copy">${I.copy}Скопировать</button>`) : ''}
      <div class="folder-row muted caption">В OBS: Источники, плюс, «Браузер», вставь адрес. Размер 900 на 260, для вида «Пластинка» 420 на 520</div>
    </div></div>`;
}

const put = (el, s) => { if (el && el.textContent !== s) el.textContent = s; };
/** Живые части раздела: что нашлось и что подключено. */
function paint() {
  put($('#oo-url'), O.url);
  put($('#ow-state'), tl(O.error || 'Живая картина за значками. Под игрой и развёрнутым окном не рисуется и ничего не тратит'));
  const box = $('#ol-list');
  if (!box) return;
  const f = $('#ol-find'), l = settings.lights || {}, seen = O.seen, on = settings.lightsOn;
  if (f) { f.disabled = O.busy === 'find'; put(f.lastChild.nodeType === 3 ? { get textContent() { return f.lastChild.data; }, set textContent(v) { f.lastChild.data = v; } } : null, tl(O.busy === 'find' ? 'Ищу…' : 'Найти')); }
  const orgb = (seen && seen.ok && seen.devices) || (O.found && O.found.openrgb && O.found.openrgb.devices) || [];
  const count = orgb.filter(([n]) => !(l.skip || []).includes(n)).length + (l.wled || []).length + (l.hue ? l.hue.names.length : 0);
  put($('#ol-state'), tl(O.busy === 'find' ? 'Ищу OpenRGB, WLED и мост Hue…' : count ? on ? 'Подключены и светятся' : 'Найдены. Включи свет сверху' : O.found ? 'Ничего не нашлось. Проверь, что OpenRGB запущен и включён SDK Server' : 'Нажми «Найти»: Glow поищет их в домашней сети и на этом компьютере'));
  const item = (icon, name, about, btn) => `<div class="folder-row ol-row">${I[icon]}<div class="grow"><span data-noi18n>${esc(name)}</span><div class="caption">${about}</div></div>${btn}</div>`;
  const sw = (kind, key, yes) => `<button class="toggle${yes ? ' on' : ''}" data-ol="${kind}" data-key="${esc(key)}" aria-label="${esc(key)}"></button>`;
  const wled = new Map([...((O.found && O.found.wled) || []), ...(l.wled || [])].map((x) => [x.ip, x]));
  const hues = new Set([...((O.found && O.found.hue) || []), ...(l.hue ? [l.hue.ip] : [])]);
  const html = orgb.map(([n, k]) => item('keyboard', n, `OpenRGB · ${tl('огоньков')}: ${k}`, sw('rgb', n, !(l.skip || []).includes(n)))).join('')
    + [...wled.values()].map((x) => item('sun', x.name, `WLED · ${tl('огоньков')}: ${x.leds}`, sw('wled', x.ip, (l.wled || []).some((y) => y.ip === x.ip)))).join('')
    + [...hues].map((ip) => (l.hue && l.hue.ip === ip ? item('sun', 'Philips Hue', esc(l.hue.names.join(', ')), `<button class="btn" data-ol="hue-off">${I.close}${tl('Отключить')}</button>`)
      : item('sun', 'Philips Hue', tl(O.busy === 'hue' ? 'Нажми круглую кнопку на мосту Hue' : 'Мост нашёлся. Нужно один раз познакомиться'), `<button class="btn" data-ol="hue" data-key="${esc(ip)}"${O.busy ? ' disabled' : ''}>${tl(O.busy === 'hue' ? 'Жду…' : 'Подключить')}</button>`))).join('')
    + (O.found ? `<div class="folder-row ol-row">${I.plus}<input class="field grow" id="ol-ip" placeholder="${tl('Адрес WLED, если не нашлась: 192.168.1.50')}" spellcheck="false"><button class="btn" data-ol="ip">${tl('Добавить')}</button></div>` : '');
  if (box._html === html) return;
  const typed = $('#ol-ip')?.value;
  box._html = html; box.innerHTML = html;
  if (typed) $('#ol-ip').value = typed;
}

const save = (part) => { settings.lights = { ...settings.lights, ...part }; saveSettings(); applyLights(); paint(); };

async function find() {
  if (O.busy) return;
  O.busy = 'find'; paint();
  try {
    O.found = await call('lights_find');
    // Нашлась лента — сразу в дело: человек сам нажал «Найти». Выключить её можно тут же.
    if (!(settings.lights?.wled || []).length && O.found.wled?.length) save({ wled: O.found.wled });
  } catch { O.found = { wled: [], hue: [] }; }
  O.busy = ''; paint();
}
/** Знакомство с мостом Hue: ждём полминуты, пока человек дойдёт до кнопки. */
async function hue(ip) {
  if (O.busy) return;
  O.busy = 'hue'; paint();
  let err = 'press';
  for (let i = 0; i < 20 && err === 'press'; i++) {
    try {
      const r = await call('lights_hue', { ip, key: null });
      save({ hue: { ip: r.ip, key: r.key, lights: r.lights.map((x) => x[0]), names: r.lights.map((x) => x[1]) } });
      err = '';
    } catch (e) { err = String(e.message || e); if (err === 'press') await new Promise((r) => setTimeout(r, 1500)); }
    if (S.view.name !== 'settings') break;
  }
  O.busy = ''; paint();
  if (err) toast(err === 'press' ? tl('Кнопку на мосту так и не нажали. Попробуй ещё раз') : err, 5000); else toast(tl('Лампы Hue подключены'));
}

async function onClick(e) {
  const b = e.target.closest && e.target.closest('[data-ol]');
  if (!b) return;
  const k = b.dataset.ol, key = b.dataset.key, l = settings.lights || {};
  if (k === 'find') find();
  else if (k === 'test') { if (!settings.lightsOn) { toast(tl('Сначала включи свет в такт музыке')); return; } call('lights_test').catch(() => {}); toast(tl('Шесть секунд ровного пульса')); }
  else if (k === 'rgb') save({ skip: (l.skip || []).includes(key) ? l.skip.filter((x) => x !== key) : [...(l.skip || []), key] });
  else if (k === 'wled') { const on = (l.wled || []).some((x) => x.ip === key), x = O.found?.wled?.find((y) => y.ip === key); if (on) { if (O.found && !x) O.found.wled = [...(O.found.wled || []), l.wled.find((y) => y.ip === key)]; save({ wled: l.wled.filter((y) => y.ip !== key) }); } else if (x) save({ wled: [...(l.wled || []), x] }); }
  else if (k === 'ip') {
    const ip = $('#ol-ip').value.trim();
    if (!ip) return;
    try { const x = await call('lights_wled', { ip }); $('#ol-ip').value = ''; save({ wled: [...(l.wled || []).filter((y) => y.ip !== x.ip), x] }); } catch (err) { toast(String(err.message || err), 5000); }
  } else if (k === 'hue') hue(key);
  else if (k === 'hue-off') save({ hue: null });
  else if (k === 'saver') { O.showing = Date.now() + 36e5; O.force = true; outPush(); setTimeout(() => call('saver_show').catch((err) => toast(String(err.message || err))), 160); }
  else if (k === 'copy') navigator.clipboard.writeText(O.url).then(() => toast('Ссылка скопирована'), () => toast('Не удалось скопировать'));
  else if (k === 'open' && O.url) call('open_url', { url: O.url }).catch((err) => toast(String(err.message || err)));
}

export function initOutside() {
  document.addEventListener('click', onClick);
  const push = S.onPush;
  S.onPush = () => { push && push(); outPush(); };
  for (const n of ['trackchange', 'statechange']) engine.addEventListener(n, outPush);
  // Перемотка: место ушло от того, что там досчитали.
  engine.addEventListener('timeupdate', () => { if (heard() && !O.t && Math.abs(O.place + (engine.playing ? (performance.now() - O.at) / 1000 * pace() : 0) - engine.time) > 0.6) outPush(); });
  onMap(outPush);
  if (settings.wallOn || settings.saverOn) applyWalls();
  if (settings.obsOn) applyObs();
  if (settings.lightsOn) applyLights();
}
