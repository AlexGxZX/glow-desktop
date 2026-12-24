// Glow для ПК — exp/world.js (2.0): общее состояние сцены «Экспериментального» стиля.
// Его читают сцены, пишет host.js; здесь же то, что сценам нужно от остального Glow.

export const G = {
  W: 1600, H: 900, t: 0, dt: 0.016, time: 0, p: 0, playing: false, vol: 0.8, shuf: false, rep: false,
  tk: null, pv: null, ti: 0, dir: 1, tc: 99, ts: 99,
  sp: new Float32Array(24), bass: 0, lvl: 0, kick: 0, L: 0, R: 0, ch: 0, sec: 'V',
  li: -1, line: '', lineT: 0, lineD: 0,
  ptr: { x: -1, y: -1, down: false, t: 0 },
  scr: null, // куда тянут полосу перемотки (0–1), null — не тянут
};

/** Что host.js даёт сценам: id открытой сцены, пауза и продолжение песни, всплывающая подсказка. */
export const H = { id: '', live: false, pause() {}, resume() {}, note() {} };
