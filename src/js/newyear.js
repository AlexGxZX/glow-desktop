// Glow для ПК — newyear.js (1.37): новогодний сюрприз. С 20 декабря по 14 января под шапкой окна висит
// гирлянда: лампы мигают в такт, качаются от мыши, а щелчок по лампе запускает ракету. В новогоднюю
// ночь (или при первом запуске в новом году) — салют, который складывается в цифры года.

import { S, engine, saveSettings, settings } from './state.js';
import { $, toast } from './util.js';
import { newYearOf, newYearSeason } from './pure.js';

const COLORS = ['#ff4b4b', '#ffb52e', '#38d56b', '#3fa2ff', '#ff5fc4', '#b07bff'];
const SPAN = 210, STEP = 32, TOP = 38;
const G = { cv: null, cx: null, w: 0, k: 1, lamps: [], wires: [], raf: 0, last: 0, t: 0, beat: 0, wave: 0, mx: -1, my: -1, mvx: 0, spr: new Map() };
const F = { cv: null, cx: null, w: 0, h: 0, k: 1, rockets: [], bits: [], raf: 0, last: 0, until: 0, plan: [], text: null };

const wanted = () => settings.holiday !== false && settings.animations !== false && newYearSeason(new Date());

// ---------- Гирлянда ----------

function build() {
  G.cv = document.createElement('canvas');
  G.cv.id = 'ny';
  G.cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(G.cv);
  G.cx = G.cv.getContext('2d');
  layout();
  window.addEventListener('resize', () => G.cv && layout());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  window.addEventListener('pointermove', (e) => { G.mvx = e.clientX - G.mx; G.mx = e.clientX; G.my = e.clientY; if (e.clientY < 110) nudge(); }, { passive: true });
  // Лампа не мешает интерфейсу: срабатывает, только если под ней нет кнопки.
  document.addEventListener('pointerdown', (e) => {
    if (!G.cv || G.cv.style.display === 'none' || e.button !== 0 || e.clientY > 100) return;
    if (e.target.closest('button, input, select, a, .slider, .card, .row, .modal, .menu')) return;
    const l = G.lamps.find((q) => Math.hypot(q.px - e.clientX, q.py - e.clientY) < 15);
    if (!l) return;
    l.boom = 1;
    launch(l.px, l.py + 10, l.c, { aim: Math.min(innerHeight * 0.55, 240 + Math.random() * 160), down: true });
  }, true);
}

function layout() {
  G.w = innerWidth;
  G.k = Math.min(2, devicePixelRatio || 1);
  G.cv.width = Math.round(G.w * G.k); G.cv.height = Math.round(96 * G.k);
  const n = Math.max(2, Math.round(G.w / SPAN)), sp = G.w / n;
  G.wires = Array.from({ length: n }, (_, i) => ({ x: i * sp, w: sp, sag: 9 + ((i * 7) % 4) }));
  G.lamps = [];
  let c = 0;
  for (const w of G.wires) {
    const m = Math.round(w.w / STEP);
    for (let i = 0; i < m; i++) {
      const q = (i + 0.5) / m;
      G.lamps.push({ x: w.x + q * w.w, y: TOP + w.sag * 4 * q * (1 - q), a: 0, v: 0, c: c++ % COLORS.length, seed: (c * 0.618) % 1, on: 0.5, boom: 0 });
    }
  }
}

function nudge() {
  for (const l of G.lamps) if (Math.abs(l.x - G.mx) < 26 && G.my > l.y - 6 && G.my < l.y + 34) l.v += Math.max(-5, Math.min(5, G.mvx * 0.28));
}

/** Лампа: стеклянная капля с патроном. Свет — отдельная картинка поверх. */
function sprite(kind, c) {
  const key = `${kind}${c}${G.k}`;
  if (G.spr.has(key)) return G.spr.get(key);
  const s = document.createElement('canvas'), k = G.k * 1.5, W = kind === 'halo' ? 74 : 20, H = kind === 'halo' ? 74 : 30;
  s.width = W * k; s.height = H * k;
  const g = s.getContext('2d');
  g.scale(k, k);
  const col = COLORS[c];
  if (kind === 'halo') {
    const r = g.createRadialGradient(37, 37, 0, 37, 37, 37);
    r.addColorStop(0, col + 'c8'); r.addColorStop(0.25, col + '5a'); r.addColorStop(0.6, col + '16'); r.addColorStop(1, col + '00');
    g.fillStyle = r; g.fillRect(0, 0, 74, 74);
  } else {
    const drop = () => { g.beginPath(); g.moveTo(7, 8); g.bezierCurveTo(1.5, 13, 3, 20, 10, 27.5); g.bezierCurveTo(17, 20, 18.5, 13, 13, 8); g.closePath(); };
    drop();
    if (kind === 'off') {
      const b = g.createLinearGradient(3, 8, 17, 26);
      b.addColorStop(0, col + 'b0'); b.addColorStop(1, col + '60');
      g.fillStyle = b; g.fill();
      g.fillStyle = 'rgba(0,0,0,.42)'; g.fill();
    } else {
      const b = g.createRadialGradient(10, 15, 0.5, 10, 16, 12);
      b.addColorStop(0, '#ffffff'); b.addColorStop(0.28, '#fff6e2'); b.addColorStop(0.6, col); b.addColorStop(1, col + 'e0');
      g.fillStyle = b; g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 0.6; drop(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(6.7, 13.5, 1.1, 3.2, 0.25, 0, 7); g.fill();
    const m = g.createLinearGradient(6, 0, 14, 0);
    m.addColorStop(0, '#20352a'); m.addColorStop(0.35, '#5d7d69'); m.addColorStop(1, '#14231b');
    g.fillStyle = m; g.beginPath(); g.roundRect(6.2, 1, 7.6, 8, 1.6); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 0.5;
    for (const y of [3.4, 5.4, 7.4]) { g.beginPath(); g.moveTo(6.4, y); g.lineTo(13.6, y); g.stroke(); }
  }
  G.spr.set(key, s);
  return s;
}

function kick() { if (G.cv && !G.raf && G.cv.style.display !== 'none' && !document.hidden) { G.last = 0; G.raf = requestAnimationFrame(loop); } }

function loop(now) {
  G.raf = 0;
  if (document.hidden || G.cv.style.display === 'none') return;
  G.raf = requestAnimationFrame(loop);
  if (S.mini || document.body.classList.contains('vid-open')) return;
  if (G.last && now - G.last < 30) return;
  const dt = Math.min(0.06, G.last ? (now - G.last) / 1000 : 0.03);
  G.last = now; G.t += dt;
  const lv = engine.levels(), play = engine.playing;
  if (lv.beat > 0.1) { G.beat = 1; G.wave++; }
  G.beat *= Math.exp(-dt * 5);
  const g = G.cx, wind = Math.sin(G.t * 0.7) * 0.05;
  g.setTransform(G.k, 0, 0, G.k, 0, 0);
  g.clearRect(0, 0, G.w, 96);
  // Провод: два витка, на светлой теме темнее.
  const light = document.body.classList.contains('light');
  for (const [dy, col, lw] of [[0.8, light ? '#1d3b2b' : '#0c1a12', 2.4], [0, light ? '#3f6b52' : '#2c4a39', 1.1]]) {
    g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
    for (const w of G.wires) { g.moveTo(w.x, TOP + dy); g.quadraticCurveTo(w.x + w.w / 2, TOP + w.sag * 2 + dy, w.x + w.w, TOP + dy); }
    g.stroke();
  }
  for (let i = 0; i < G.lamps.length; i++) {
    const l = G.lamps[i];
    l.v += (-l.a * 60 + wind * 30) * dt; l.v *= Math.exp(-dt * 1.6); l.a += l.v * dt;
    l.a = Math.max(-1.2, Math.min(1.2, l.a));
    l.boom *= Math.exp(-dt * 3);
    // Под музыку — бегущая волна через удар, в тишине — медленное мерцание.
    const goal = play ? ((i + G.wave) % 2 ? 0.28 : 0.72) + G.beat * ((i + G.wave) % 3 ? 0.15 : 0.45)
      : 0.42 + 0.4 * Math.sin(G.t * (0.6 + l.seed) + l.seed * 40);
    l.on += (Math.min(1, goal + l.boom) - l.on) * Math.min(1, dt * (goal > l.on ? 22 : 7));
    const on = Math.max(0.05, l.on);
    g.save();
    g.translate(l.x, l.y - 1); g.rotate(l.a);
    g.drawImage(sprite('off', l.c), -8.5, 0, 17, 25.5);
    g.globalAlpha = on; g.drawImage(sprite('on', l.c), -8.5, 0, 17, 25.5);
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    g.globalAlpha = on * (light ? 0.5 : 0.85);
    const s = 48 + on * 20;
    g.drawImage(sprite('halo', l.c), -s / 2, 14.5 - s / 2, s, s);
    g.restore();
    l.px = l.x - Math.sin(l.a) * 14; l.py = l.y + Math.cos(l.a) * 14;
  }
}

// ---------- Салют ----------

function stage() {
  if (F.cv) return;
  F.cv = document.createElement('canvas');
  F.cv.id = 'ny-fw';
  F.cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(F.cv);
  F.cx = F.cv.getContext('2d');
  F.w = innerWidth; F.h = innerHeight; F.k = Math.min(1.5, devicePixelRatio || 1);
  F.cv.width = F.w * F.k; F.cv.height = F.h * F.k;
}

function launch(x, y, c, { aim, down = false, year = null } = {}) {
  stage();
  const ty = aim ?? F.h * (0.16 + Math.random() * 0.3);
  F.rockets.push({ x, y, x0: x, y0: y, tx: x + (Math.random() - 0.5) * (down ? 60 : 140), ty, t: 0, d: down ? 0.55 : 0.9 + Math.random() * 0.3, c: COLORS[c], year });
  if (!F.raf) { F.last = 0; F.raf = requestAnimationFrame(fly); }
}

/** Точки цифр года: искры разлетаются и собираются в «2027». */
function yearDots(text) {
  const c = document.createElement('canvas'), W = 360, H = 120;
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.font = '800 116px "Glow Unbounded", "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, W / 2, H / 2 + 6, W - 10);
  const px = g.getImageData(0, 0, W, H).data, out = [];
  for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) if (px[(y * W + x) * 4 + 3] > 128) out.push([(x - W / 2) / W, (y - H / 2) / W]);
  return out;
}

function burst(r) {
  const n = r.year ? 0 : 90 + Math.round(Math.random() * 50), kind = Math.random();
  const two = COLORS[Math.floor(Math.random() * COLORS.length)];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, ring = kind < 0.25, sp = ring ? 210 + Math.random() * 14 : 250 * Math.sqrt(Math.random());
    F.bits.push({ x: r.x, y: r.y, px: r.x, py: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, d: 1.1 + Math.random() * 0.9 + (kind > 0.75 ? 0.9 : 0), c: kind > 0.75 ? '#ffd98a' : i % 3 ? r.c : two, g: kind > 0.75 ? 70 : 105, tw: Math.random() * 6 });
  }
  if (r.year) {
    const size = Math.min(F.w * 0.62, 820);
    for (const [dx, dy] of yearDots(String(r.year))) {
      F.bits.push({ x: r.x, y: r.y, px: r.x, py: r.y, hx: F.w / 2 + dx * size + (Math.random() - 0.5) * 3, hy: F.h * 0.4 + dy * size + (Math.random() - 0.5) * 3, t: 0, d: 5.2 + Math.random() * 0.9, c: COLORS[Math.floor((dx + 0.5) * 5.9)], tw: Math.random() * 6, vx: 0, vy: 0, g: 90, s: 0.5 + Math.random() * 0.5 });
    }
  }
}

function fly(now) {
  F.raf = 0;
  const dt = Math.min(0.05, F.last ? (now - F.last) / 1000 : 0.016);
  F.last = now;
  while (F.plan.length && F.plan[0].at <= now) { const p = F.plan.shift(); launch(p.x * F.w, F.h + 10, p.c, { year: p.year, aim: p.year ? F.h * 0.4 : undefined }); }
  const g = F.cx;
  g.setTransform(F.k, 0, 0, F.k, 0, 0);
  g.clearRect(0, 0, F.w, F.h);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  for (const r of F.rockets) {
    r.t += dt;
    const q = Math.min(1, r.t / r.d), e = 1 - (1 - q) ** 2.2;
    r.x = r.x0 + (r.tx - r.x0) * e; r.y = r.y0 + (r.ty - r.y0) * e;
    F.bits.push({ x: r.x, y: r.y, px: r.x, py: r.y, vx: (Math.random() - 0.5) * 30, vy: 40 + Math.random() * 40, t: 0, d: 0.35 + Math.random() * 0.3, c: '#ffcf8a', g: 60, tw: 0 });
    if (q >= 1) { r.done = true; burst(r); }
  }
  F.rockets = F.rockets.filter((r) => !r.done);
  for (const b of F.bits) {
    b.t += dt;
    const q = b.t / b.d;
    if (q >= 1) continue;
    b.px = b.x; b.py = b.y;
    if (b.hx !== undefined && q < 0.72) {
      // Искра года: летит на своё место и мерцает там, пока не осыплется.
      const k = 1 - Math.exp(-dt * (2.2 + b.s * 3.4));
      b.x += (b.hx - b.x) * k; b.y += (b.hy - b.y) * k;
    } else {
      const drag = Math.exp(-dt * 1.9);
      b.vx *= drag; b.vy = b.vy * drag + b.g * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
    const a = (q < 0.6 ? 1 : 1 - (q - 0.6) / 0.4) * (0.72 + 0.28 * Math.sin(b.t * 22 + b.tw));
    g.globalAlpha = Math.max(0, a);
    g.strokeStyle = b.c;
    g.beginPath(); g.moveTo(b.px - (b.x - b.px) * 2.4, b.py - (b.y - b.py) * 2.4); g.lineTo(b.x + 0.01, b.y);
    g.lineWidth = b.hx !== undefined ? 12 : 9; g.globalAlpha *= 0.16; g.stroke(); // ореол
    g.globalAlpha = Math.max(0, a); g.lineWidth = b.hx !== undefined ? 4.6 : 3; g.stroke();
    g.strokeStyle = '#fff'; g.globalAlpha *= 0.6 * (1 - q); g.lineWidth = 1.1; g.stroke();
  }
  F.bits = F.bits.filter((b) => b.t < b.d);
  if (!F.plan.length && F.bits.length < 120) F.cv.classList.remove('night');
  if (F.rockets.length || F.bits.length || F.plan.length) F.raf = requestAnimationFrame(fly);
  else { F.cv.remove(); F.cv = null; }
}

/** Большой салют: залпы, в середине — год. */
export function fireworks(year) {
  if (F.plan.length) return;
  stage();
  F.cv.classList.add('night');
  const now = performance.now();
  F.plan = Array.from({ length: 14 }, (_, i) => ({ at: now + i * 330 + (i > 4 ? 900 : 0) + Math.random() * 180, x: 0.12 + Math.random() * 0.76, c: i % COLORS.length }));
  F.plan.push({ at: now + 1500, x: 0.5, c: 1, year });
  F.plan.sort((a, b) => a.at - b.at);
  if (!F.raf) { F.last = 0; F.raf = requestAnimationFrame(fly); }
}

// ---------- Когда ----------

function greet(year) {
  settings.nyYear = year;
  saveSettings();
  toast(`С Новым ${year} годом!`, 6000);
  if (settings.animations !== false && !S.mini) fireworks(year);
}

function check() {
  if (settings.holiday === false) return;
  const y = newYearOf(new Date());
  if (!y || settings.nyYear === y || document.hidden || document.body.classList.contains('vid-open')) return;
  greet(y);
}

export function applyHoliday() {
  const on = wanted();
  if (on && !G.cv) build();
  if (G.cv) G.cv.style.display = on ? '' : 'none';
  document.body.classList.toggle('ny-on', on);
  if (on) kick();
}

export function initHoliday() {
  applyHoliday();
  setTimeout(check, 2500);
  // Полночь ловим до секунды, остальное время проверяем редко.
  const tick = () => {
    const d = new Date(), left = new Date(d.getFullYear() + 1, 0, 1) - d;
    setTimeout(() => { applyHoliday(); check(); tick(); }, Math.min(10 * 60e3, left + 30));
  };
  tick();
}
export const holidayState = () => ({ G, F });
