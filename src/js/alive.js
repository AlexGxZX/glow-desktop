// Glow для ПК — alive.js (1.40.1): живой интерфейс. У каждого стиля свой материал: стекло звенит и
// пружинит, металл тяжёлый и коротко щёлкает, бумага шуршит. Вес и блеск — в alive.css, звук считается
// здесь на лету, без файлов. Звуковой выход создаётся при первом щелчке и засыпает, когда не нужен.

import { settings } from './state.js';
import { STYLES } from './theme.js';

const MAT = {
  glass: ['glass', 'mglass', 'holo', 'aero', 'fluent'],
  metal: ['premium', 'copper', 'graphite', 'studio', 'obsidian'],
  paper: ['paper', 'gazette', 'mag70', 'notebook'],
  key: ['term', 'xp', 'anime', 'vhs'],
  neon: ['halo', 'noir', 'aurora', 'space', 'midnight'],
  stone: ['swiss', 'mono', 'graffiti', 'kintsugi'],
};
export const MATERIALS = Object.keys(MAT).concat('soft');

/** Материал стиля. У своего стиля — по его слоям. */
export function materialOf(id) {
  const s = STYLES[id];
  if (s && s.user) {
    if (s.paperTex) return 'paper';
    if (s.glass || s.fx === 'liquid' || s.blur) return 'glass';
    if (s.neon || s.btnMode === 'outline') return 'neon';
    if (!s.radius) return 'stone';
    return 'soft';
  }
  return MATERIALS.find((m) => MAT[m] && MAT[m].includes(id)) || 'soft';
}

// Звук: f — частоты собственных колебаний, d — за сколько секунд гаснут, g — громкость; n — шорох [частота, острота, длина, громкость].
const VOICE = {
  soft: { f: [[210, 0.045, 0.5], [390, 0.025, 0.16]], n: [900, 0.7, 0.012, 0.18] },
  glass: { f: [[1860, 0.16, 0.2], [3140, 0.11, 0.1], [4870, 0.06, 0.05]], n: [5200, 1.2, 0.006, 0.12] },
  metal: { f: [[148, 0.05, 0.42], [1240, 0.05, 0.13], [2710, 0.035, 0.07]], n: [2600, 1.6, 0.011, 0.34] },
  paper: { f: [[170, 0.03, 0.22]], n: [2300, 0.5, 0.05, 0.3] },
  key: { f: [[265, 0.028, 0.34], [1720, 0.018, 0.12]], n: [3300, 1.1, 0.014, 0.42] },
  neon: { f: [[620, 0.07, 0.17], [932, 0.1, 0.1]], n: [6200, 2.2, 0.018, 0.1] },
  stone: { f: [[118, 0.045, 0.6], [330, 0.02, 0.16]], n: [1300, 0.9, 0.009, 0.26] },
};
const A = { ctx: null, out: null, noise: null, sleep: 0, played: 0, mat: 'soft' };

function audio() {
  if (!A.ctx) {
    A.ctx = new AudioContext({ latencyHint: 'interactive' });
    A.out = A.ctx.createGain();
    A.out.connect(A.ctx.destination);
    const n = A.ctx.sampleRate / 5, b = A.ctx.createBuffer(1, n, A.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    A.noise = b;
  }
  if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {});
  clearTimeout(A.sleep);
  A.sleep = setTimeout(() => A.ctx.suspend().catch(() => {}), 5000);
  return A.ctx;
}

/** Щелчок материала. size — 0 (мелкая кнопка) … 1 (play): крупное звучит ниже. up — отпускание, оно выше и тише. */
export function tapSound(mat, size = 0.4, up = false) {
  const level = { soft: 0.055, normal: 0.13 }[settings.tapSound];
  if (!level) return;
  const v = VOICE[mat] || VOICE.soft, c = audio(), t = c.currentTime + 0.002;
  const pitch = (1.18 - size * 0.42) * (up ? 1.32 : 1) * (0.985 + Math.random() * 0.03); // два одинаковых щелчка подряд звучат мёртво
  A.out.gain.setValueAtTime(level * (up ? 0.42 : 1), t);
  for (const [f, d, g] of v.f) {
    const o = c.createOscillator(), a = c.createGain();
    o.frequency.setValueAtTime(f * pitch * 1.06, t);
    o.frequency.exponentialRampToValueAtTime(f * pitch, t + d * 0.4);
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(g, t + 0.0015);
    a.gain.exponentialRampToValueAtTime(0.0004, t + d * (0.8 + size * 0.5));
    o.connect(a).connect(A.out);
    o.start(t); o.stop(t + d * 1.5);
  }
  const [nf, q, nd, ng] = v.n, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain();
  s.buffer = A.noise;
  b.type = 'bandpass'; b.frequency.value = nf * pitch; b.Q.value = q;
  a.gain.setValueAtTime(ng, t);
  a.gain.exponentialRampToValueAtTime(0.0004, t + nd);
  s.connect(b).connect(a).connect(A.out);
  s.start(t, Math.random() * 0.1, nd * 1.2);
  A.played++;
}
export const aliveState = () => A;

const TAP = '.btn, .icon-btn, .play-btn, .chip, .nav, .toggle, .set-tab, .tb-btn, .swatch, .style-card, .card-play, .menu-item, .mi';
const SHINE = '.btn, .play-btn, .chip, .card-play, .style-card';

export function applyAlive() {
  const b = document.body.classList;
  A.mat = materialOf(settings.style);
  const on = settings.alive !== false && settings.animations !== false;
  for (const m of MATERIALS) b.toggle(`mat-${m}`, on && m === A.mat);
  b.toggle('alive', on);
}

export function initAlive() {
  applyAlive();
  let down = null, lit = null, raf = 0, ex = 0, ey = 0;
  const sizeOf = (el) => (el.matches('.play-btn, .card-play') ? 1 : el.matches('.icon-btn, .chip, .swatch, .toggle, .tb-btn') ? 0.15 : 0.5);
  document.addEventListener('pointerdown', (e) => {
    down = e.button === 0 && !e.target.closest('.dev') ? e.target.closest(TAP) : null;
    if (down) tapSound(A.mat, sizeOf(down));
  }, true);
  const lift = () => { if (down) tapSound(A.mat, sizeOf(down), true); down = null; };
  document.addEventListener('pointerup', lift, true);
  document.addEventListener('pointercancel', () => { down = null; }, true);
  // Блик лежит там, где над кнопкой мышь: двигаем его только у той кнопки, на которую смотрят.
  document.addEventListener('pointermove', (e) => {
    ex = e.clientX; ey = e.clientY;
    if (raf || !document.body.classList.contains('alive')) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const el = document.elementFromPoint(ex, ey)?.closest(SHINE) || null;
      if (lit && lit !== el) { lit.style.removeProperty('--gx'); lit.style.removeProperty('--gy'); }
      lit = el;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--gx', `${(((ex - r.left) / r.width) * 100).toFixed(1)}%`);
      el.style.setProperty('--gy', `${(((ey - r.top) / r.height) * 100).toFixed(1)}%`);
    });
  }, { passive: true });
}
