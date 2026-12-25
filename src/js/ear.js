// Glow для ПК — ear.js (2.2): «Слух» — нейросеть, которая понимает настроение песни по звуку и по словам.
// Считает ядро (ear.rs) без интернета; модели скачиваются один раз по кнопке. Здесь — что о песнях уже известно,
// настроение играющего трека по секундам, эмоции его строк и фоновый разбор медиатеки.
// На уровне модуля LS/settings не трогаем (цикл импортов): всё — в initEar.

import { BKQ } from './bpmkey.js';
import { S, curTrack, engine, settings } from './state.js';
import { TAURI, invoke, toast } from './util.js';

/** Порядок чисел у ядра; 128 — «как у обычной песни», больше — заметнее. */
export const EAR_AXES = ['angry', 'sad', 'joy', 'tender', 'dark', 'calm', 'energy', 'scream', 'voice', 'inst', 'female', 'male', 'guitar', 'piano', 'orchestra', 'electronic', 'acoustic', 'dance', 'epic', 'dreamy', 'rap', 'metal'];
const AT = Object.fromEntries(EAR_AXES.map((k, i) => [k, i]));

/** ready — модели скачаны; ver растёт, когда о чём-то узнали больше. */
export const EAR = { ready: false, mb: 0, busy: false, done: 0, total: 0, ver: 0, on: false, left: 0 };
const all = new Map(); // путь → 22 числа
const subs = new Set();
/** Подписка: изменилось состояние моделей или настроение играющей песни. */
export const onEar = (f) => { subs.add(f); };
const tell = () => { EAR.ver++; subs.forEach((f) => { try { f(); } catch (e) { console.warn('ear', e); } }); };

export const earMap = () => all;
/** Насколько песня такая: earAt(path, 'angry') → 0…1 или null, если ещё не слушали. */
export const earAt = (path, axis) => { const v = all.get(path); return v ? v[AT[axis]] / 255 : null; };

// ---------- Играющий трек ----------

const N = { path: '', line: null, words: '', emo: null };

/** { all, line, emo } для песни; line и emo есть только у играющей. emo — Map: строка → [радость, грусть, злость, подъём, страх] 0…1. */
export function earOf(path) {
  const now = N.path === path;
  return EAR.ready && (all.has(path) || (now && (N.line || N.emo))) ? { all: all.get(path) || null, line: now ? N.line : null, emo: now ? N.emo : null } : null;
}

async function follow() {
  const t = curTrack(), path = t && !t.ym && !t.missing ? t.path : '';
  if (!EAR.ready || path === N.path) return;
  N.path = path; N.line = N.emo = null; N.words = '';
  if (!path) return;
  // Сначала пусть трек заиграет. Быстрый общий портрет, потом подробно по времени.
  await new Promise((r) => setTimeout(r, 700));
  if (N.path !== path) return;
  readWords();
  if (!all.has(path)) await learn(path);
  if (N.path !== path) return;
  tell();
  const l = await invoke('ear_line', { path }).catch(() => null);
  if (N.path !== path || !l || !Array.isArray(l.v)) return;
  N.line = l;
  tell();
}

/** Эмоции строк: зовётся, когда текст загрузился. */
export async function readWords() {
  const path = N.path;
  if (!EAR.ready || !path || !S.lyrics || S.lyricsFor !== path) return;
  const lines = [...new Set(S.lyrics.lines.map((l) => String(l.text || '').trim()).filter(Boolean))].slice(0, 600), key = lines.join('\n');
  if (!lines.length || key === N.words) return;
  N.words = key;
  const r = await invoke('ear_text', { lines }).catch(() => null);
  if (N.path !== path || N.words !== key || !Array.isArray(r)) return;
  N.emo = new Map(lines.map((s, i) => [s, (r[i] || []).map((x) => x / 255)]));
  tell();
}
/** Эмоция строки играющей песни или null. */
export const emoOf = (text) => (N.emo && N.emo.get(String(text || '').trim())) || null;

// ---------- Медиатека в фоне ----------

const bad = new Set();
async function learn(path) {
  const v = await invoke('ear_get', { path }).catch((e) => { if (!/модел/i.test(String(e))) bad.add(path); return null; });
  if (Array.isArray(v) && v.length === EAR_AXES.length) all.set(path, v);
}

let timer = 0;
export function scheduleEar(delay = 30000) {
  clearTimeout(timer);
  if (!TAURI || !EAR.ready || EAR.on || settings.mapAuto === false) return;
  timer = setTimeout(run, delay);
}
async function run() {
  if (EAR.on || !EAR.ready || settings.mapAuto === false) return;
  if (BKQ.running) { scheduleEar(30000); return; }
  const todo = S.tracks.filter((t) => !t.ym && !t.missing && !all.has(t.path) && !bad.has(t.path)).map((t) => t.path);
  if (!todo.length) return;
  EAR.on = true; EAR.left = todo.length;
  for (const p of todo) {
    if (settings.mapAuto === false || !EAR.ready) break;
    while (document.body.classList.contains('vid-open')) await new Promise((r) => setTimeout(r, 5000));
    if (S.byPath.has(p) && !all.has(p)) await learn(p);
    EAR.left--;
    if (EAR.left % 20 === 0) tell();
    // Ноутбуку нужен отдых: слушаем не больше трети времени.
    await new Promise((r) => setTimeout(r, engine.playing ? 2500 : 900));
  }
  EAR.on = false;
  tell();
}
export const earText = () => (!EAR.ready ? '' : EAR.left > 0 ? `Послушано ${all.size}, осталось ${EAR.left}` : all.size ? `Послушано песен: ${all.size}` : 'Готов слушать');

// ---------- Модели ----------

export async function earStatus() {
  const s = TAURI ? await invoke('ear_status').catch(() => null) : null;
  if (!s || typeof s !== 'object') return;
  EAR.ready = !!s.ready; EAR.mb = s.mb || 0;
  if (EAR.ready && !all.size) {
    const m = await invoke('ear_all').catch(() => null);
    for (const [p, v] of Object.entries(m || {})) all.set(p, v);
  }
  tell();
}
/** Разобранное с прошлых запусков уже прочитано? Поиску словами и похожим лучше подождать мгновение, чем сказать «не нашлось». */
let first = null;
export const earStart = () => first || (first = earStatus());
export async function earLoad() {
  if (EAR.busy) { invoke('ear_cancel').catch(() => {}); return; }
  EAR.busy = true; EAR.done = EAR.total = 0; tell();
  try {
    await invoke('ear_download');
    toast('Слух готов: Glow понимает настроение музыки');
  } catch (e) { toast(String(e), 5000); }
  EAR.busy = false;
  await earStatus();
  N.path = ''; follow(); scheduleEar(4000);
}
export async function earDrop() {
  await invoke('ear_delete').catch((e) => toast(String(e), 5000));
  EAR.ready = false; N.path = ''; N.line = N.emo = null;
  await earStatus();
}

export function initEar() {
  if (!TAURI) return;
  if (TAURI.event) TAURI.event.listen('ear-progress', (e) => { const p = e.payload || {}; EAR.done = p.done || 0; EAR.total = p.total || 0; tell(); });
  engine.addEventListener('trackchange', follow);
  setTimeout(() => earStart().then(() => { follow(); scheduleEar(40000); }), 1200);
}
