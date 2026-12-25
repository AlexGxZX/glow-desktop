// Glow для ПК — world3d.js (2.0): 3D-дом отдельным окном.
// Сцена лежит в src/3d и живёт, только пока открыто её окно. Играет всегда сам Glow:
// сюда приходят нажатия из сцены («игла опустилась», «поставь этот альбом»), туда уходит, что играет.

import { I } from './icons.js';
import { openModal } from './dialogs.js';
import { next, playTracks, prev, setVolume } from './player.js';
import { adviseLite, weakGpu } from './pure.js';
import { row, sel } from './settings.js';
import { S, curTrack, engine, saveSettings, settings } from './state.js';
import { viewHead } from './ui.js';
import { APP_VERSION, TAURI, esc, invoke, picSrc, toast } from './util.js';
import { render } from './views.js';

const W = { open: false, bench: false, timer: 0, sent: '' };
const SCENES = {
  room: ['Комната', 'Колонки, полка с твоими альбомами, кот и игровой автомат'],
  deck: ['Проигрыватель', 'Винил крупным планом, тонарм можно двигать'],
  tape: ['Кассетник', 'Дека с дисплеем, кассеты вставляются'],
  reel: ['Магнитофон', 'Комната с ковром, катушки и чай'],
  car: ['Машина', 'Бесконечная дорога, погода и время суток'],
  show: ['Концерт', 'Арена или фестиваль, толпа под твой трек'],
  world: ['Мир альбома', 'Мир вырастает из обложки'],
};
/** Праздники 3D-дома. Новый праздник: строка здесь и в FESTS сцены. */
export const FESTS = { auto: 'Сами по календарю', ny: 'Новый год сейчас', off: 'Не украшать' };
const FAR = ['car', 'show', 'world']; // этого нет в Lite

/** Какую версию открывать: выбранную руками или по проверке скорости. Не проверяли — полную, качество она подбирает сама. */
export const isLite = () => settings.w3dVer === 'lite' || (settings.w3dVer !== 'full' && adviseLite(settings.w3dBench));

// ================= Что уходит в сцену =================

/** Альбомы для полки: [название, исполнитель, год, жанр, обложка, [[путь, название, исполнитель, длина]]]. */
export const shelfOf = (albums) => albums.map((a) => [a.name, a.artist, parseInt(a.year, 10) || 0, (a.tracks[0] && a.tracks[0].genre) || '', a.cover ? picSrc(a.cover, 1280) : '',
  a.tracks.map((t) => [t.path, t.title, t.artist || a.artist, t.duration || 0])]);

const state = () => {
  const t = curTrack();
  if (!t || t.missing) return { path: '', playing: false, t: 0, dur: 0, vol: settings.volume };
  return { path: t.path, t: engine.time || 0, dur: engine.duration || t.duration || 0, playing: engine.playing, vol: settings.muted ? 0 : settings.volume,
    title: t.title, a: t.artist || '', album: t.album || '', y: parseInt(t.year, 10) || 0, cover: t.cover ? picSrc(t.cover, 1280) : '' };
};
/** В сцене название трека — поле t, а в состоянии t — секунды. Поэтому имя едет отдельно. */
const send = (p) => TAURI.event.emitTo('world3d', 'w3d', p).catch(() => {});
const push = () => { if (W.open) send({ st: state() }); };
/** Праздник в доме: выбор человека и общий выключатель «Праздники». Какой сегодня день, решает сама сцена (3d/js/fest.js). */
const fest = () => ({ pref: settings.w3dFest || 'auto', on: settings.holiday !== false });
export const pushFest = () => { if (W.open) send({ fest: fest() }); };

function onCmd(p) {
  const v = p || {};
  if (v.k === 'hello') { if (!W.open) { W.open = true; clearInterval(W.timer); W.timer = setInterval(push, 1000); } send({ hello: 1, albums: shelfOf(S.albums), st: state(), fest: fest() }); return; }
  if (v.k === 'bench') { benchDone(v); return; }
  if (v.k === 'fest') { if (typeof v.v === 'string' && v.v in FESTS) { settings.w3dFest = v.v; saveSettings(); redraw(); } return; }
  if (v.k === 'play') {
    const list = (Array.isArray(v.list) ? v.list : [v.path]).map((x) => S.byPath.get(x)).filter((t) => t && !t.missing);
    const i = list.findIndex((t) => t.path === v.path);
    if (i < 0) { toast('Этого трека больше нет в медиатеке'); return; }
    const was = S.shuffle; S.shuffle = false; // пластинка играет по порядку
    playTracks(list, i);
    S.shuffle = was && list.length < 2;
    if (v.at > 1) engine.seek(v.at);
  } else if (v.k === 'pause') { if (engine.playing) engine.pause(); }
  else if (v.k === 'resume') { if (!engine.playing) engine.play(); }
  else if (v.k === 'seek' && Number.isFinite(v.t)) engine.seek(v.t);
  else if (v.k === 'next') next();
  else if (v.k === 'prev') prev();
  else if (v.k === 'vol' && Number.isFinite(v.v)) setVolume(v.v);
  setTimeout(push, 60);
}

// ================= Открыть, проверить скорость =================

/** Имя видеокарты, на которой рисует окно. Спрашиваем один раз. */
let gpu = null;
export function gpuName() {
  if (gpu !== null) return gpu;
  gpu = '';
  try {
    const g = document.createElement('canvas').getContext('webgl'), e = g && g.getExtension('WEBGL_debug_renderer_info');
    const n = String(e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '');
    gpu = (n.match(/ANGLE \([^,]+, ([^,]+?)(?: \(0x| Direct3D|,|\))/)?.[1] || n).slice(0, 60);
    const x = g && g.getExtension('WEBGL_lose_context');
    if (x) x.loseContext();
  } catch { /* останется пустым */ }
  return gpu;
}

/** Окно перед первым входом (2.1.1): что нужно дому, какая видеокарта здесь, и проверка скорости по желанию. */
let gate = null;
function openGate(scene) {
  if (gate) gate.close();
  const b = settings.w3dBench, name = (b && b.gpu) || gpuName(), lite = b ? adviseLite(b) : weakGpu(name);
  const far = FAR.includes(scene);
  const verdict = b ? `Проверка: ${b.fps} кадров в секунду, в тяжёлые моменты ${b.low}. Совет: ${lite ? 'Lite' : 'полная версия'}`
    : lite ? 'Похоже на встроенную графику. Лучше начать с Lite' : 'Подойдёт ли полная версия, покажет проверка: около десяти секунд, музыка не прервётся';
  const m = gate = openModal(`<div class="modal-head"><div class="heading">Перед входом в 3D-дом</div></div>
    <div class="set-card w3-gate">
      ${row('Твоя видеокарта', verdict, `<span class="w3-gpu" data-noi18n>${esc(name || '—')}</span>`)}
      ${row('Полная версия', 'Нужна отдельная видеокарта. На RX 580 8 ГБ на максимуме выходит 50–60 кадров в секунду и занято до 4,8 ГБ видеопамяти', '')}
      ${row('Lite', 'Только дом: проще текстуры и отражения. Для слабых и встроенных видеокарт', '')}
    </div>
    <p class="caption">Первый вход самый долгий, до минуты: Glow готовит сцену под твою видеокарту. Версию можно сменить в разделе «3D-дом».</p>
    <div class="modal-foot"><button class="btn" data-gate="bench">${I.speed}${b ? 'Проверить ещё раз' : 'Проверить скорость'}</button><span class="spacer"></span>
      <button class="btn${lite ? ' primary' : ''}" data-gate="lite">Войти в Lite</button><button class="btn${lite ? '' : ' primary'}" data-gate="full">Войти в полную</button></div>`,
  { wide: true, onClose: () => { if (gate === m) gate = null; } });
  m.el.addEventListener('click', (e) => {
    const x = e.target.closest('[data-gate]');
    if (!x) return;
    m.close();
    if (x.dataset.gate === 'bench') { W.gate = scene; openWorld('room', { bench: true }); return; }
    // «Полная» — выбор только вопреки совету, иначе версию и дальше подсказывает проверка.
    settings.w3dVer = x.dataset.gate === 'lite' ? 'lite' : adviseLite(settings.w3dBench) ? 'full' : 'auto';
    settings.w3dSeen = true; saveSettings();
    openWorld(x.dataset.gate === 'lite' && far ? 'room' : scene);
    redraw();
  });
}

export async function openWorld(scene = 'room', { bench = false } = {}) {
  if (!TAURI) { toast('3D-дом открывается в приложении Glow'); return; }
  if (!bench && !settings.w3dSeen) { openGate(scene); return; }
  const lite = !bench && isLite();
  if (lite && FAR.includes(scene)) { toast('В Lite только дом: машина, концерт и мир альбома есть в полной версии'); scene = 'room'; }
  W.bench = bench;
  try {
    if (bench) { await invoke('world3d_close'); await new Promise((r) => setTimeout(r, 300)); }
    // по этой записи окно узнаёт первый запуск после установки или обновления (шейдеры собираются заново)
    try { localStorage.setItem('glow3d-ver', APP_VERSION); } catch { /* не критично */ }
    await invoke('world3d_open', { scene, lite, bench });
    W.open = true;
    clearInterval(W.timer);
    W.timer = setInterval(push, 1000);
  } catch (e) { toast(`3D-дом не открылся: ${e}`, 6000); }
}

function benchDone(r) {
  if (!W.bench) return;
  W.bench = false;
  settings.w3dBench = { fps: Math.round(+r.fps) || 0, low: Math.round(+r.low) || 0, gpu: String(r.gpu || '').slice(0, 60) };
  saveSettings();
  invoke('world3d_close').catch(() => {});
  toast(adviseLite(settings.w3dBench) ? `Кадров в секунду: ${settings.w3dBench.fps}. Лучше подойдёт Lite` : `Кадров в секунду: ${settings.w3dBench.fps}. Полная версия пойдёт ровно`, 6000);
  redraw();
  if (W.gate) { const s = W.gate; W.gate = ''; openGate(s); }
}

const redraw = () => { if (['home3d', 'settings'].includes(S.view.name)) render(document.getElementById('content').scrollTop); };
const benchText = () => { const b = settings.w3dBench; return b ? `${b.fps} кадров в секунду, в тяжёлые моменты ${b.low}. Совет: ${adviseLite(b) ? 'Lite' : 'полная версия'}` : 'Сцена покрутится около десяти секунд, и Glow посоветует версию. Музыка не прервётся'; };

// ================= Раздел и настройки =================

export function renderHome3d(c) {
  const lite = isLite();
  c.innerHTML = viewHead({ title: '3D-дом', noCover: true, actions: false,
    extra: `<button class="btn primary" data-w3d="room">${I.play}Войти в дом</button><button class="btn" data-w3dbench>${I.speed}Проверить скорость</button>` })
    + `<p class="w3-lead">Настоящая комната, где играет твоя музыка. На полке стоят твои альбомы, пластинку можно взять, рассмотреть и поставить на проигрыватель. Открывается отдельным окном, закрыл его, и память снова свободна.</p>
    <div class="w3-grid">${Object.entries(SCENES).map(([k, [n, about]]) => `<button class="w3-card${lite && FAR.includes(k) ? ' off' : ''}" data-w3d="${k}"><span class="w3-pic" style="background-image:url(3d/img/${k}.webp)"></span><b>${n}</b><span class="caption">${lite && FAR.includes(k) ? 'Только в полной версии' : about}</span></button>`).join('')}</div>
    <div class="set-group w3-set"><div class="set-card">${rows()}</div></div>
    <div class="caption w3-keys">WASD — ходить, мышь — смотреть, E — взять или нажать, Esc — меню сцены, F11 — во весь экран. Скорость и перемотку ведёт Glow, поэтому эквалайзер, очередь и горячие клавиши работают как обычно.</div>`;
}

const rows = () => `${row('Версия 3D-дома', 'Полная: весь дом, машина, концерт и мир альбома. Lite: только дом, проще текстуры и отражения, мелкие детали вдалеке убраны', sel('w3dVer', { auto: 'По проверке скорости', full: 'Полная', lite: 'Lite' }))}
      ${row('Праздники в доме', 'С 20 декабря по 14 января в комнате ёлка, гирлянды и снег за окном', sel('w3dFest', FESTS))}
      ${row('Скорость на этой видеокарте', benchText(), `<button class="btn" data-w3dbench>${I.speed}Проверить</button>`)}`;

export const world3dGroup = () => `<div class="set-group"><div class="heading">3D-дом</div><div class="set-card">
      ${row('Открыть 3D-дом', 'Уже внутри Glow, скачивать ничего не нужно: сцена занимает около 2 МБ, текстуры рисуются на месте', `<button class="btn primary" data-w3d="room">${I.play}Открыть</button>`)}
      ${rows()}
    </div></div>`;

export function initWorld3d() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-w3d], [data-w3dbench]');
    if (!b) return;
    if (b.dataset.w3d) openWorld(b.dataset.w3d); else openWorld('room', { bench: true });
  });
  if (!TAURI || !TAURI.event) return;
  TAURI.event.listen('w3d-cmd', (e) => onCmd(e.payload));
  TAURI.event.listen('w3d-closed', () => { W.open = false; W.bench = false; W.gate = ''; clearInterval(W.timer); });
  for (const n of ['advanced', 'statechange']) engine.addEventListener(n, () => setTimeout(push, 0));
}
export const world3dState = () => W;
/** Для подписи в настройках. */
export const world3dNow = () => esc(settings.w3dVer === 'lite' ? 'Lite' : settings.w3dVer === 'full' ? 'Полная' : '');
