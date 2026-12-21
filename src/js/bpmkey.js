// Glow для ПК — bpmkey.js (1.34): темп (BPM) и тональность треков.
// Считает звуковое ядро (audio_bpmkey: теги или анализ, кэш в папке данных), здесь — фоновая
// очередь по медиатеке, хранение для сортировки, умных подборок и умного микса.
// На уровне модуля LS/settings не трогаем (цикл импортов): всё — в initBpmKey.

import { camelot, normKey } from './pure.js';
import { LS, S, settings } from './state.js';
import { TAURI, invoke } from './util.js';

/** path → { b: BPM (0 — не определён), k: «Am» … } */
export const BK = new Map();

export const bkOf = (t) => (t ? BK.get(t.path) : undefined);
export const bpmOf = (t) => { const v = bkOf(t); return v && v.b > 0 ? v.b : 0; };
export const keyOf = (t) => { const v = bkOf(t); return (v && v.k) || ''; };

/** Подпись «128 BPM · Am (8A)» или короткая «128 · 8A». */
export function bkText(t, short = false) {
  const v = bkOf(t);
  if (!v || (!v.b && !v.k)) return '';
  const cam = camelot(v.k);
  if (short) return [v.b ? Math.round(v.b) : '', cam || v.k].filter(Boolean).join(' · ');
  return [v.b ? `${Math.round(v.b)} BPM` : '', v.k ? `${v.k}${cam ? ` (${cam})` : ''}` : ''].filter(Boolean).join(' · ');
}

let saveT = 0;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const o = {};
    for (const [p, v] of BK) if (!S.byPath.size || S.byPath.has(p)) o[p] = v.e ? 0 : [v.b, v.k];
    LS.set('bpmkey', o);
  }, 2000);
}

export function initBpmKey() {
  const o = LS.get('bpmkey', {});
  for (const [p, v] of Object.entries(o)) BK.set(p, Array.isArray(v) ? { b: v[0] || 0, k: v[1] || '' } : { b: 0, k: '', e: 1 });
  scheduleBk(15000);
}

function store(path, r) {
  BK.set(path, r ? { b: Math.round((r.bpm || 0) * 10) / 10, k: normKey(r.key) } : { b: 0, k: '', e: 1 });
  save();
}

/** Посчитать для одного трека (текущего, если ещё не знаем). */
export async function analyzeTrack(t) {
  if (!TAURI || !t || t.missing || t.ym || BK.has(t.path)) return bkOf(t);
  try { store(t.path, await invoke('audio_bpmkey', { path: t.path })); } catch { store(t.path, null); }
  return bkOf(t);
}

// ---------- Фоновый анализ медиатеки ----------

export const BKQ = { running: false, done: 0, total: 0 };
let timer = 0;
let onProgress = null;
export const setBkProgress = (f) => { onProgress = f; };

export const bkPending = () => S.tracks.filter((t) => !t.missing && !t.ym && !BK.has(t.path)).length;

export function scheduleBk(delay = 4000) {
  clearTimeout(timer);
  if (!TAURI || settings.bpmAuto === false || BKQ.running) return;
  timer = setTimeout(runBk, delay);
}

export function stopBk() { BKQ.running = false; clearTimeout(timer); }

async function runBk() {
  if (BKQ.running || settings.bpmAuto === false) return;
  const todo = S.tracks.filter((t) => !t.missing && !t.ym && !BK.has(t.path));
  if (!todo.length) return;
  BKQ.running = true; BKQ.done = 0; BKQ.total = todo.length;
  for (const t of todo) {
    if (!BKQ.running || settings.bpmAuto === false) break;
    // Пока смотрят видео, процессор нужнее ему.
    if (document.body.classList.contains('vid-open')) { await new Promise((r) => setTimeout(r, 5000)); }
    await analyzeTrack(t);
    BKQ.done++;
    if (BKQ.done % 25 === 0) { S.vl && S.vl.refresh(); onProgress && onProgress(); }
    await new Promise((r) => setTimeout(r, 150));
  }
  BKQ.running = false;
  S.vl && S.vl.refresh();
  onProgress && onProgress();
}
