// Glow для ПК — karaoke.js (1.38): голос отдельно от музыки.
// Разделяет нейросеть в ядре (src-tauri/src/audio/stems.rs): точная Kim Mel-Band RoFormer или быстрая Inst HQ 5 (2.5.1);
// здесь — кнопка, панель, загрузка модели и очередь «какой трек нужен сейчас».

import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { kinoOn, toggleKino } from './kinetic.js';
import { makeSlider, nextIndex, openNow, toggleQueue } from './player.js';
import { toastGo } from './setpages.js';
import { S, curTrack, engine, saveSettings, settings, track } from './state.js';
import { stemsSoon } from './pure.js';
import { row, sel } from './settings.js';
import { $, $$, TAURI, invoke, toast, tracksWord } from './util.js';
import { bye } from './glide.js';
import { partsStop } from './places.js';

/** Готовые положения: [ключ, подпись, громкость голоса, только голос]. */
const MODES = [['off', 'Без голоса', 0, false], ['low', 'Подпеть', 0.25, false], ['full', 'Как в песне', 1, false], ['solo', 'Только голос', 1, true]];

/** Модели: точная и быстрая. Ключ — settings.karModel и поле в karaoke_status. */
const KAR_MODELS = {
  kim: ['Чище', 'Чтобы убрать голос начисто, нужна нейросеть Kim Mel-Band RoFormer. Скачивается один раз, работает без интернета.'],
  fast: ['Быстрее', 'Нейросеть UVR-MDX-Net Inst HQ 5 считает в несколько раз быстрее, но иногда оставляет отзвуки голоса. Скачивается один раз, работает без интернета.'],
};

const K = {
  on: false, // после запуска Glow караоке всегда выключено: музыка играет как есть
  st: null, // состояние модели и кэша из ядра
  dl: null, // загрузка: { id, done, total, check }
  prog: new Map(), // путь → последнее событие karaoke-progress
  later: new Set(), // «Подготовить для караоке»
  key: '', next: '', sent: 0, last: 0,
  speed: 0, // во сколько раз счёт быстрее музыки: последнее, что сообщило ядро
};
let panel = null, anchor = null;

export const karaokeOn = () => K.on;
/** Отделяет голос только ядро Glow: у браузерного движка и колонок в сети звук идёт мимо него. */
const usable = () => !!TAURI && !engine.casting && settings.audioCore !== 'web' && (engine.rust || !engine.track);
const mode = () => (settings.karSolo ? 'solo' : (MODES.find((m) => !m[3] && Math.abs(m[2] - settings.karVoice) < 0.01) || [''])[0]);
const model = () => (settings.karModel === 'fast' ? 'fast' : 'kim');
/** Состояние выбранной модели: { have, mb, part }. */
const cur = () => K.st && K.st[model()];
const send = (p) => invoke('karaoke_set', { p }).catch(() => {});

async function status() {
  try { K.st = (await invoke('karaoke_status')) || K.st; } catch { /* ядра нет */ }
  if (K.st && !K.st.downloading) K.dl = null;
  draw();
  fillSettings();
  return K.st;
}

// ================= Включение и громкость =================

export function setKaraoke(on, say = false) {
  if (on && !usable()) { if (engine.casting) toast('Караоке работает, когда звук идёт с этого ПК', 4500); else toastGo('Караоке работает со звуковым ядром Glow', 'player', 'out', 'Звуковое ядро'); return; }
  if (on) partsStop();
  K.on = !!on;
  send({ on: K.on, solo: K.on && settings.karSolo, ...(settings.karSolo ? {} : { voice: settings.karVoice }) });
  K.key = '';
  if (K.on) want(true);
  for (const b of $$('#b-karaoke, #now-karaoke')) b.classList.toggle('on', K.on);
  if (say) {
    toast(K.on ? 'Караоке включено' : 'Караоке выключено', 1400);
    // Модели нет — показываем, что скачать: с клавиши иначе не понять, почему голос слышен.
    if (K.on) status().then((s) => { if (s && !s[model()].have && !panel) openKaraoke($(S.nowOpen ? '#now-karaoke' : '#b-karaoke')); });
  }
  draw();
}

/** Нейросеть сейчас нужна: караоке включено или что-то готовится заранее. */
export const karaokeBusy = () => K.on || K.later.size > 0;
/** Выключить всё сразу, откуда угодно: из меню песни или правой кнопкой по микрофону (2.2.3). */
export function karaokeStop() {
  if (K.later.size) { invoke('karaoke_later_stop').catch(() => {}); K.later.clear(); }
  if (K.on) setKaraoke(false, true); else { toast('Караоке выключено', 1400); draw(); }
}

function setVoice(v, solo = false) {
  const wasSolo = settings.karSolo;
  settings.karVoice = solo ? settings.karVoice : Math.round(v * 100) / 100;
  settings.karSolo = solo;
  saveSettings();
  if (!K.on) { setKaraoke(true); return; }
  if (solo !== wasSolo) send({ solo });
  if (!solo) send({ voice: settings.karVoice });
  level();
}

/** Чище или быстрее. Голос текущей песни пересчитывается новой моделью. */
function setModel(id) {
  if (id === model()) return;
  settings.karModel = id;
  saveSettings();
  applyKaraoke();
  const sl = $('[data-set="karModel"]');
  if (sl) sl.value = id;
}

export function karaokeSolo() { setVoice(1, true); }

// ================= Какой трек нужен =================

/** Сказать ядру, что играет и что дальше: сначала считается текущий трек с текущего места. */
function want(force = false, later = []) {
  if (!K.on && !later.length) return;
  const cur = K.on ? engine.track : null, i = nextIndex();
  let nx = cur && i >= 0 ? track(i) : null;
  // Следующая песня — ближе к концу этой и не на паузе. Раз начали, не бросаем: ядро доведёт её до конца.
  if (nx && K.next !== nx.path) { if (engine.playing && stemsSoon((engine.duration || cur.duration || 0) - engine.time, nx.duration, K.speed)) K.next = nx.path; else nx = null; }
  const paths = [cur, nx].filter((t) => t && !t.missing && !(K.prog.get(t.path) || {}).error).map((t) => t.path);
  const key = paths.join('\n');
  if (!force && key === K.key && !later.length) return;
  K.key = key;
  K.sent = performance.now();
  invoke('karaoke_want', { paths, pos: engine.time || 0, later }).catch(() => {});
}

function onTime() {
  if (!K.on) return;
  const t = engine.time, jump = Math.abs(t - K.last) > 3;
  K.last = t;
  const p = K.prog.get(engine.track && engine.track.path);
  const ready = p && p.done && p.done === p.total;
  // Перемотка — сразу; пока трек считается, место напоминаем раз в 4 секунды.
  if (!ready && (jump || performance.now() - K.sent > 4000)) want(true);
  else want();
}

/** «Подготовить для караоке»: голос отделяется в фоне, когда ядро не занято текущим треком. */
export async function prepareKaraoke(tracks) {
  const list = tracks.filter((t) => t && !t.missing && !t.ym);
  if (!list.length) return;
  const st = await status();
  if (!st) { toast('Караоке работает в приложении Glow'); return; }
  if (!cur().have) { openKaraoke($(S.nowOpen ? '#now-karaoke' : '#b-karaoke')); toast('Сначала скачай модель караоке'); return; }
  for (const t of list) { K.prog.delete(t.path); K.later.add(t.path); }
  want(true, list.map((t) => t.path));
  toast(`Отделяю голос в фоне: ${tracksWord(list.length)}`);
}

// ================= Модель =================

async function download(id = model()) {
  if (K.dl) return;
  const st = (K.st && K.st[id]) || {};
  K.dl = { id, done: st.part || 0, total: (st.mb || (id === 'fast' ? 59 : 913)) * 1e6 };
  draw(); fillSettings();
  try {
    await invoke('karaoke_download', { fast: id === 'fast' });
    toast('Модель караоке готова');
    K.prog.clear();
  } catch (e) {
    if (String(e) !== 'cancel') toast(`Модель не скачалась: ${e}`, 6000);
  }
  K.dl = null;
  await status();
  want(true);
}

const karPct = (p) => (p.done < p.total && p.part ? Math.max(1, pct(p.done + 0.5, p.total)) : pct(p.done, p.total));
const pct = (a, b) => (b ? Math.min(100, Math.floor((a / b) * 100)) : 0);
const dlText = () => (K.dl.check ? 'Проверяю файл…' : `${Math.round(K.dl.done / 1e6)} из ${Math.round(K.dl.total / 1e6)} МБ`);

// ================= Панель =================

/** Строка состояния: что слышно сейчас и сколько осталось. */
function stateText() {
  const t = curTrack(), p = t && K.prog.get(t.path);
  if (!K.on) return 'Выключено: песня играет как есть';
  if (!usable()) return engine.casting ? 'Не работает на колонках и телевизоре в сети' : 'Этот трек играет браузерный движок — караоке для него нет';
  if (!t) return 'Включи песню';
  if (K.st && !cur().have) return 'Без модели голос только приглушается: чище не получится';
  if (p && p.error) return p.error === 'no-model' ? 'Без модели голос только приглушается: чище не получится' : p.error;
  if (p && p.total && p.done >= p.total) return 'Голос отделён';
  if (!p || p.loading || !p.total) return 'Готовлю нейросеть…';
  // Посчитанный кусок двигает полоску сразу, хотя первый готовый участок складывается из двух (1.39.2).
  const n = karPct(p);
  // Видеокарта выбрана, но отказала: причина — в настройках.
  if (!p.gpu && K.st && K.st.gpu_err && settings.karCompute !== 'cpu') return `Отделяю голос: ${n}% · видеокарта отказала, считает процессор. Причина — в настройках`;
  if (!p.gpu && p.speed && p.speed < 1.1 && model() === 'kim') return `Отделяю голос: ${n}% · процессор не успевает за песней. Попробуй «Быстрее»`;
  if (!p.gpu && p.speed && p.speed < 1.1) return `Отделяю голос: ${n}% · процессор не успевает за песней, пока голос приглушён`;
  const sec = p.speed ? ((p.total - p.done) * 4) / p.speed : 0;
  const min = Math.round(sec / 60);
  if (sec > 0 && min < 1) return p.gpu ? `Отделяю голос: ${n}% · видеокарта · осталось меньше минуты` : `Отделяю голос: ${n}% · процессор · осталось меньше минуты`;
  if (sec > 0) return p.gpu ? `Отделяю голос: ${n}% · видеокарта · осталось около ${min} мин` : `Отделяю голос: ${n}% · процессор · осталось около ${min} мин`;
  return p.gpu ? `Отделяю голос: ${n}% · видеокарта` : `Отделяю голос: ${n}% · процессор`;
}

function html() {
  const need = K.st && !cur().have;
  return `<div class="kar-head">${I.mic}<div class="grow"><div class="body-strong" id="kar-name">Караоке</div></div><button class="toggle" data-kar="toggle" role="switch" aria-labelledby="kar-name"></button></div>
    <div class="kar-state"><div class="kar-line"><i></i></div><div class="caption" data-kar-st></div></div>
    ${need ? `<div class="kar-model"><div class="caption">${KAR_MODELS[model()][1]}</div>
      <div class="kar-dl"><button class="btn primary" data-kar="get"></button><span class="caption" data-kar-dl></span></div></div>` : ''}
    <div class="kar-voice"><span class="caption">Голос</span><div class="slider" data-kar-sl><div class="sl-fill"></div><div class="sl-thumb"></div></div><span class="time" data-kar-v></span></div>
    <div class="chips kar-modes">${MODES.map(([id, name]) => `<button class="chip" data-kar="m:${id}">${name}</button>`).join('')}</div>
    <div class="kar-pick"><span class="caption grow">Модель</span>${Object.entries(KAR_MODELS).map(([id, [name]]) => `<button class="chip" data-kar="q:${id}">${name}</button>`).join('')}</div>
    <div class="kar-later" hidden><span class="caption grow"></span><button class="btn-text" data-kar="stop">Остановить</button></div>
    <button class="mi kar-kino" data-kar="kino">${I.kino}<span class="grow">Слова на весь экран</span><span class="caption" data-noi18n>T</span></button>`;
}

function level() {
  if (!panel) return;
  const v = settings.karSolo ? 1 : settings.karVoice, m = mode();
  const sl = $('[data-kar-sl]', panel);
  if (!sl.classList.contains('drag')) sl.style.setProperty('--p', v);
  $('[data-kar-v]', panel).textContent = `${Math.round(v * 100)}%`;
  for (const b of $$('.kar-modes .chip', panel)) b.classList.toggle('on', b.dataset.kar === `m:${m}`);
  for (const b of $$('.kar-pick .chip', panel)) b.classList.toggle('on', b.dataset.kar === `q:${model()}`);
}

const put = (el, s) => { const v = tl(s); if (el && el.textContent !== v) el.textContent = v; };

function draw() {
  if (!panel) return;
  // Блок загрузки у каждой модели свой, поэтому помним и какая она.
  const need = K.st && !cur().have ? model() : '';
  // Разметка меняется, только когда появляется или исчезает блок модели: иначе ползунок сорвался бы.
  const was = panel._need !== undefined && panel._need !== need ? panel.offsetHeight : 0;
  if (panel._need !== need) {
    panel._need = need;
    panel.innerHTML = html();
    makeSlider($('[data-kar-sl]', panel), { onInput: (v) => setVoice(v) });
  }
  panel.classList.toggle('is-on', K.on);
  $('.kar-head .toggle', panel).classList.toggle('on', K.on);
  put($('[data-kar-st]', panel), stateText());
  const p = K.prog.get(curTrack() && curTrack().path);
  const busy = K.on && p && !p.error && !(p.total && p.done >= p.total);
  const line = $('.kar-line', panel);
  line.classList.toggle('on', !!busy);
  line.firstElementChild.style.transform = `scaleX(${p && p.total ? karPct(p) / 100 : 0})`;
  if (need) {
    const mine = K.dl && K.dl.id === need;
    put($('[data-kar="get"]', panel), mine ? 'Отменить' : cur().part ? 'Докачать' : 'Скачать');
    put($('[data-kar-dl]', panel), mine ? dlText() : `${cur().mb} МБ`);
  }
  const lt = $('.kar-later', panel);
  lt.hidden = !K.later.size;
  if (K.later.size) put(lt.firstElementChild, `Заранее: осталось ${K.later.size}`);
  level();
  // Модель скачалась — панель плавно становится ниже, а не прыгает.
  if (was && settings.animations !== false && panel.offsetHeight !== was) {
    panel.style.overflow = 'hidden';
    const me = panel, a = me.animate([{ height: `${was}px` }, { height: `${me.offsetHeight}px` }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    a.onfinish = () => { me.style.overflow = ''; };
  }
}

export const karaokeOpen = () => !!panel;

export function closeKaraoke() {
  if (!panel) return;
  bye(panel, 120);
  panel = null;
}

/** Панель у кнопки. Держится за край кнопки, поэтому при смене высоты не прыгает. */
export function openKaraoke(btn) {
  if (panel) { closeKaraoke(); return; }
  anchor = btn && btn.offsetParent !== null ? btn : null;
  panel = document.createElement('div');
  panel.className = 'menu kar';
  panel.id = 'kar';
  const r = anchor ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight - 90, bottom: innerHeight - 90, width: 0 };
  const right = Math.max(10, Math.min(innerWidth - 350, innerWidth - (r.left + r.right) / 2 - 170));
  panel.style.right = `${right}px`;
  if (r.top > innerHeight / 2) panel.style.bottom = `${innerHeight - r.top + 10}px`; else panel.style.top = `${r.bottom + 8}px`;
  panel.style.transformOrigin = `${340 - (innerWidth - right - (r.left + r.right) / 2) < 0 ? '100%' : '50%'} ${r.top > innerHeight / 2 ? '100%' : '0'}`;
  panel.addEventListener('click', onClick);
  // Состояние модели узнаём до показа: панель сразу нужной высоты.
  draw();
  panel.style.visibility = 'hidden';
  document.body.appendChild(panel);
  const me = panel;
  status().then(() => { if (panel === me) { me.style.visibility = ''; me.classList.add('in'); } });
}

function onClick(e) {
  const b = e.target.closest('[data-kar]');
  if (!b) return;
  const c = b.dataset.kar;
  if (c === 'toggle') setKaraoke(!K.on);
  else if (c === 'get') {
    if (!K.dl) download();
    else if (K.dl.id === model()) invoke('karaoke_cancel').catch(() => {});
    else toast('Сначала докачается другая модель');
  } else if (c.startsWith('q:')) setModel(c.slice(2));
  else if (c === 'stop') { invoke('karaoke_later_stop').catch(() => {}); K.later.clear(); draw(); }
  else if (c === 'kino') {
    closeKaraoke();
    if (!curTrack()) { toast('Включи песню'); return; }
    if (S.queueOpen) toggleQueue(false);
    if (!S.nowOpen) openNow();
    if (!kinoOn()) toggleKino(true);
  } else if (c.startsWith('m:')) { const m = MODES.find((x) => x[0] === c.slice(2)); setVoice(m[2], m[3]); }
}

// ================= Настройки =================

/** Группа «Караоке» на вкладке «Звук и плеер». Числа подставляются, когда ответит ядро. */
export function karaokeGroup() {
  setTimeout(status, 0);
  return `<div class="set-group"><div class="heading">Караоке</div><div class="set-card">
      ${row('Модель', 'Kim Mel-Band RoFormer убирает голос чище. Inst HQ 5 считает в несколько раз быстрее, но иногда оставляет отзвуки голоса', sel('karModel', { kim: 'Чище', fast: 'Быстрее' }))}
      ${row('Чем считать', '<span id="kar-gpu">Видеокарта справляется в разы быстрее. Подходит любая с DirectX 12</span>', `<button class="btn" data-cmd="kar-gpu" id="kar-gpu-b" style="display:none">Попробовать снова</button>${sel('karCompute', { auto: 'Видеокарта', cpu: 'Процессор' })}`)}
      ${row('Готовые голоса', '<span id="kar-cache">Отделённый голос хранится на диске, чтобы не считать второй раз</span>', `${sel('karCacheGb', { 2: 'до 2 ГБ', 5: 'до 5 ГБ', 10: 'до 10 ГБ', 30: 'до 30 ГБ', 100: 'до 100 ГБ' })}<button class="btn" data-cmd="kar-clear">${I.trash}Очистить</button>`)}
    </div></div>`;
}

function fillSettings() {
  const s = K.st;
  if (!s) return;
  for (const id in KAR_MODELS) {
    const m = $(`#kar-m-${id}`), b = $(`#kar-b-${id}`), x = s[id];
    if (!m) continue;
    // Две загрузки сразу не идут: у второй модели кнопка ждёт.
    b.style.display = K.dl && K.dl.id !== id && !x.have ? 'none' : '';
    if (K.dl && K.dl.id === id) { put(m, dlText()); put(b, 'Отменить'); } else if (x.have) { put(m, `Скачана, ${x.mb} МБ`); put(b, 'Удалить'); } else { put(m, `Не скачана, ${x.mb} МБ`); put(b, 'Скачать'); }
  }
  if (!$('#kar-gpu')) return;
  const bad = settings.karCompute !== 'cpu' && s.gpu_err;
  put($('#kar-gpu'), bad ? `Видеокарта не справилась, пока считает процессор. Причина: ${s.gpu_err}` : 'Видеокарта справляется в разы быстрее. Подходит любая с DirectX 12');
  $('#kar-gpu-b').style.display = bad ? '' : 'none';
  put($('#kar-cache'), s.cached ? `Песен: ${s.cached}, занято ${s.cache_mb} МБ` : 'Отделённый голос хранится на диске, чтобы не считать второй раз');
}

export async function karaokeCmd(cmd) {
  if (cmd === 'kar-gpu') {
    await invoke('karaoke_gpu_retry').catch((e) => toast(String(e)));
    if (K.on) { K.prog.clear(); want(true); }
    toast('Пробую видеокарту снова');
    status();
    return;
  }
  if (cmd === 'kar-clear') await invoke('karaoke_delete', { what: 'cache' }).catch((e) => toast(String(e)));
  else {
    const id = cmd.slice(4); // kar-kim, kar-fast
    if (K.dl && K.dl.id === id) { invoke('karaoke_cancel').catch(() => {}); return; }
    if (!(K.st && K.st[id].have)) { download(id); return; }
    await invoke('karaoke_delete', { what: id }).catch((e) => toast(String(e)));
    if (id !== model()) { status(); return; }
  }
  K.prog.clear();
  status();
}

let sentModel = '';
export function applyKaraoke() {
  const m = model();
  send({ cpu: settings.karCompute === 'cpu', cache_gb: +settings.karCacheGb || 10, fast: m === 'fast' });
  if (sentModel && sentModel !== m) {
    // Ядро забыло голоса прежней модели: спрашиваем заново.
    K.prog.clear();
    K.speed = 0;
    want(true);
    draw();
  }
  sentModel = m;
}

export function initKaraoke() {
  for (const id of ['#b-karaoke', '#now-karaoke']) $(id).onclick = (e) => openKaraoke(e.currentTarget);
  for (const id of ['#b-karaoke', '#now-karaoke']) $(id).oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); if (karaokeBusy()) karaokeStop(); else setKaraoke(true, true); };
  document.addEventListener('pointerdown', (e) => { if (panel && !e.target.closest('#kar, #b-karaoke, #now-karaoke')) closeKaraoke(); }, true);
  window.addEventListener('resize', closeKaraoke);
  applyKaraoke();
  engine.addEventListener('timeupdate', onTime);
  engine.addEventListener('advanced', () => { want(); draw(); });
  engine.addEventListener('statechange', () => { want(); draw(); });
  if (!TAURI || !TAURI.event) return;
  TAURI.event.listen('karaoke-progress', ({ payload: p }) => {
    if (!p || !p.path) return;
    const was = K.prog.get(p.path);
    K.prog.set(p.path, p);
    if (p.speed) K.speed = p.speed;
    // Сменилось то, что считает, — узнаём, не отказала ли видеокарта.
    if (p.total && (!was || was.gpu !== p.gpu)) status();
    if (p.error || (p.total && p.done >= p.total)) K.later.delete(p.path);
    if (p.error === 'no-model') { K.later.clear(); if (K.st) cur().have = false; } else if (p.error && K.on && curTrack() && curTrack().path === p.path) toast(`Караоке: ${p.error}`, 5000);
    draw();
  });
  TAURI.event.listen('karaoke-download', ({ payload: p }) => { if (p && K.dl) { K.dl = { ...p, id: K.dl.id }; draw(); fillSettings(); } });
}
