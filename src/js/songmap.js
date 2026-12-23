// Glow для ПК — songmap.js (1.39): карты треков. Ядро заранее слушает файл (audio_map) и знает,
// где в нём доли, куплет, затишье и дроп; здесь — карта играющего трека, точные часы песни,
// почерки для списков и фоновая очередь по медиатеке.
// На уровне модуля LS/settings не трогаем (цикл импортов): всё — в initMaps.

import { BKQ } from './bpmkey.js';
import { nextIndex } from './player.js';
import { LS, S, curTrack, engine, settings, track } from './state.js';
import { TAURI, invoke } from './util.js';

const M = { path: '', map: null, at: 0, et: -1, shift: 0 };
const subs = new Set();
/** Подписка: карта играющего трека появилась или сменилась. */
export const onMap = (f) => { subs.add(f); return () => subs.delete(f); };
const tell = () => subs.forEach((f) => { try { f(M.map); } catch (e) { console.warn('map', e); } });

/** Карта играющего трека или null. */
export function mapNow() {
  const t = curTrack();
  return t && M.path === t.path ? M.map : null;
}

/** Время песни между сообщениями ядра: они приходят реже кадров. */
export function songTime(now = performance.now()) {
  const e = engine.time;
  if (e !== M.et) { M.et = e; M.at = now; }
  return e + (engine.playing ? Math.min(0.5, (now - M.at) / 1000) : 0);
}

// ---------- Почерки ----------

const prints = new Map(); // путь → 600 чисел или null (ещё не слушали)
const ask = new Set();
let askT = 0;
const done = new Set(); // треки, у которых карта уже есть

export const printOf = (path) => prints.get(path) || null;
const fromMap = (path, m) => { if (m && m.print && m.print.length >= 600) { prints.delete(path); prints.set(path, m.print); mark(path); } };

let saveT = 0;
function mark(path) {
  if (done.has(path)) return;
  done.add(path);
  clearTimeout(saveT);
  saveT = setTimeout(() => LS.set('maps', [...done].filter((p) => !S.byPath.size || S.byPath.has(p))), 3000);
}

/** Почерки для видимых строк: чего нет в памяти — спросить у ядра одной пачкой. */
export function wantPrints(paths, then) {
  if (!TAURI) return;
  for (const p of paths) if (!prints.has(p) && done.has(p)) ask.add(p);
  if (!ask.size) return;
  clearTimeout(askT);
  askT = setTimeout(async () => {
    const list = [...ask].slice(0, 80);
    list.forEach((p) => ask.delete(p));
    const r = await invoke('audio_prints', { paths: list }).catch(() => null);
    let n = 0;
    list.forEach((p, i) => { const v = Array.isArray(r) ? r[i] : null; prints.set(p, v || null); if (v) n++; });
    while (prints.size > 3000) prints.delete(prints.keys().next().value);
    if (n) then ? then() : redraw();
  }, 60);
}

function redraw() { S.vl && S.vl.refresh(); }

// ---------- Играющий трек ----------

function follow() {
  const t = curTrack(), path = t && !t.ym && !t.missing ? t.path : '';
  if (path === M.path) return;
  M.path = path; M.map = null;
  tell();
  if (!path || !engine.map) return;
  // Сначала пусть трек заиграет, потом слушаем его целиком.
  setTimeout(() => {
    if (M.path !== path) return;
    engine.map(path).then((m) => {
      if (m) fromMap(path, m);
      if (M.path !== path || !m) return;
      M.map = m;
      tell();
      if (settings.trackPrint !== false) redraw();
      // Следующий — сразу за ним: режиссёр и диджей готовы к переходу.
      const i = nextIndex(), nx = i >= 0 ? track(i) : null;
      if (nx && !nx.ym && !nx.missing) engine.map(nx.path).then((x) => { if (x) fromMap(nx.path, x); });
    });
  }, 400);
}

// ---------- Фоновый разбор медиатеки ----------

export const MAPQ = { running: false, done: 0, total: 0 };
let timer = 0;

const todo = () => S.tracks.filter((t) => !t.missing && !t.ym && !done.has(t.path));
export const mapsPending = () => todo().length;
export function mapsStatus() {
  const all = S.tracks.filter((t) => !t.missing && !t.ym).length;
  return `Готово: ${all - todo().length} из ${all}`;
}

export function scheduleMaps(delay = 30000) {
  clearTimeout(timer);
  if (!TAURI || settings.mapAuto === false || MAPQ.running) return;
  timer = setTimeout(run, delay);
}
export function stopMaps() { MAPQ.running = false; clearTimeout(timer); }

async function run() {
  if (MAPQ.running || settings.mapAuto === false) return;
  // Темп и тональность считаются раньше: две очереди сразу заняли бы процессор.
  if (BKQ.running) { scheduleMaps(20000); return; }
  const list = todo();
  if (!list.length) return;
  MAPQ.running = true; MAPQ.done = 0; MAPQ.total = list.length;
  for (const t of list) {
    if (!MAPQ.running || settings.mapAuto === false) break;
    while (MAPQ.running && document.body.classList.contains('vid-open')) await new Promise((r) => setTimeout(r, 5000));
    if (done.has(t.path)) continue;
    const m = await invoke('audio_map', { path: t.path, fresh: true }).catch(() => null);
    // Не прочитался — в этот раз больше не пробуем.
    if (m) fromMap(t.path, m); else done.add(t.path);
    MAPQ.done++;
    if (MAPQ.done % 12 === 0) redraw();
    await new Promise((r) => setTimeout(r, 400));
  }
  MAPQ.running = false;
  redraw();
}

export function initMaps() {
  for (const p of LS.get('maps', []) || []) done.add(p);
  engine.addEventListener('statechange', follow);
  engine.addEventListener('advanced', () => setTimeout(follow, 0));
  engine.addEventListener('timeupdate', follow);
  scheduleMaps();
}
export const mapState = () => ({ M, prints, done });
