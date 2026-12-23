// Glow для ПК — rare.js (1.40.1): редкие дни. Полнолуние, звездопад, Хеллоуин, пятница 13-е, День
// космонавтики, День музыки. Всё рисуется кодом; холст живёт, только пока на нём что-то движется.

import { t as tl } from './i18n.js';
import { rareDay } from './pure.js';
import { S, engine, saveSettings, settings } from './state.js';
import { toast } from './util.js';

export const RARE = {
  moon: ['Полнолуние', 'Сегодня полнолуние: луна вышла послушать музыку вместе с тобой'],
  stars: ['Звездопад', 'Сегодня ночь падающих звёзд. Загадай желание'],
  bats: ['Хеллоуин', 'Сегодня Хеллоуин. Не бойся, они просто летят на бас'],
  cat: ['Пятница 13-е', 'Пятница, 13-е. По плееру ходит чёрный кот — к удаче'],
  orbit: ['День космонавтики', 'С Днём космонавтики! Над Glow летит спутник'],
  notes: ['День музыки', 'Сегодня Международный день музыки. С праздником!'],
};
const BACK = new Set(['moon', 'stars']); // эти — за интерфейсом, остальные перед ним
const R = { kind: '', show: '', until: 0, cv: null, cx: null, box: null, w: 0, h: 0, k: 1, raf: 0, last: 0, t: 0, wait: 0, list: [], beat: 0, back: 0 };
const rnd = (a, b) => a + Math.random() * (b - a);
const lightUi = () => document.body.classList.contains('light');
const quiet = () => document.hidden || S.mini || document.body.classList.contains('vid-open');

// ---------- Луна ----------

/** Повторяемый шум: у Луны всегда одно и то же лицо. */
function noise(x, y) {
  const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
}
const fbm = (x, y) => noise(x, y) * 0.5 + noise(x * 2.1, y * 2.1) * 0.26 + noise(x * 4.3, y * 4.3) * 0.15 + noise(x * 9, y * 9) * 0.09;
// Моря видимой стороны: [x, y, радиус, глубина] в долях радиуса диска.
const SEAS = [[-0.36, -0.46, 0.33, 1], [0.2, -0.42, 0.22, 0.95], [0.42, -0.16, 0.26, 1], [0.62, 0.1, 0.17, 0.8], [0.36, 0.2, 0.15, 0.75], [0.77, -0.28, 0.12, 0.95], [-0.62, -0.05, 0.4, 0.85], [-0.24, 0.32, 0.22, 0.75], [-0.52, 0.42, 0.14, 0.8], [0.02, -0.8, 0.3, 0.42], [0.04, 0.02, 0.13, 0.45]];
// Лучистые кратеры: [x, y, радиус, длина лучей].
const RAYS = [[-0.13, 0.69, 0.05, 0.85], [-0.34, -0.13, 0.035, 0.32], [-0.62, -0.13, 0.024, 0.2], [0.66, 0.52, 0.022, 0.2], [-0.7, -0.4, 0.024, 0.16]];

/** Лицо Луны считается по точкам: делим работу на куски по 7 мс, чтобы интерфейс не замирал. */
async function moonFace(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), im = g.createImageData(size, size), d = im.data, r = size / 2 - 1;
  const pits = Array.from({ length: 90 }, (_, i) => { const a = i * 2.39996, q = Math.sqrt((i + 0.5) / 130) * 0.97; return [Math.cos(a) * q + noise(i, 3) * 0.1 - 0.05, Math.sin(a) * q + noise(i, 9) * 0.1 - 0.05, 0.007 + noise(i, 5) ** 5 * 0.07]; });
  let slice = performance.now();
  for (let y = 0; y < size; y++) {
    if (performance.now() - slice > 7) { await new Promise((r) => setTimeout(r, 9)); slice = performance.now(); }
    for (let x = 0; x < size; x++) {
      const u = (x - size / 2) / r, v = (y - size / 2) / r, q = u * u + v * v, o = (y * size + x) * 4;
      if (q > 1) continue;
      const z = Math.sqrt(1 - q), n = fbm(u * 3.2 + 7, v * 3.2 + 3), fine = fbm(u * 15 + 40, v * 15 + 9);
      let l = 0.9 + (n - 0.5) * 0.16 + (fine - 0.5) * 0.2;
      let sea = 0;
      for (const [sx, sy, sr, k] of SEAS) sea = Math.max(sea, k * Math.min(1, Math.max(0, (1 - Math.hypot(u - sx, v - sy) / sr + (n - 0.5) * 1.5) * 1.7)));
      l -= sea * (0.37 + (fine - 0.5) * 0.12);
      for (const [cx, cy, cr] of pits) {
        const dx = u - cx, dy = v - cy, e = Math.hypot(dx, dy) / cr;
        if (e > 1.35) continue;
        const lit = (dx + dy) / cr; // свет чуть сверху слева: дальняя стенка кратера светлее
        l += e < 1 ? lit * 0.055 * e - 0.012 : 0.035 * (1.35 - e);
      }
      for (const [cx, cy, cr, len] of RAYS) {
        const dx = u - cx, dy = v - cy, e = Math.hypot(dx, dy);
        if (e < cr) l += 0.14 - (e < cr * 0.7 ? 0.17 : 0);
        else if (e < len) l += Math.max(0, noise(Math.atan2(dy, dx) * 5.5 + 20, cr * 90) - 0.42) * 0.5 * (1 - e / len) ** 1.4;
      }
      l *= 0.62 + 0.38 * z ** 0.42;
      const a = Math.min(1, (1 - Math.sqrt(q)) * r);
      d[o] = Math.min(255, l * 262); d[o + 1] = Math.min(255, l * 252); d[o + 2] = Math.min(255, l * (232 + sea * 10)); d[o + 3] = a * 255;
    }
  }
  g.putImageData(im, 0, 0);
  return c;
}

function cloud(w, h, seed) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = Math.sin((x / w) * Math.PI) * Math.sin((y / h) * Math.PI);
    const n = fbm(x / 34 + seed, y / 11 + seed), a = Math.max(0, n * 1.5 - 0.62) * e * 1.5, o = (y * w + x) * 4;
    im.data[o] = 170; im.data[o + 1] = 178; im.data[o + 2] = 202; im.data[o + 3] = Math.min(1, a) * 235;
  }
  g.putImageData(im, 0, 0);
  return c;
}

async function moonOn() {
  const face = await moonFace(Math.round(190 * Math.min(2, devicePixelRatio || 1)));
  if (R.show !== 'moon' || R.box) return; // пока считали, показали другое
  R.box = document.createElement('div');
  R.box.id = 'moon';
  R.box.setAttribute('aria-hidden', 'true');
  R.box.innerHTML = '<div class="mo-light"></div><div class="mo-sky"><div class="mo-halo"></div></div>';
  const sky = R.box.lastElementChild;
  face.className = 'mo-face';
  sky.append(face);
  for (const [i, s] of [3, 11].entries()) { const c = cloud(300, 74, s); c.className = `mo-cloud c${i}`; sky.append(c); }
  document.body.insertBefore(R.box, document.getElementById('app'));
}

// ---------- Холст ----------

function canvasOn(kind) {
  R.cv = document.createElement('canvas');
  R.cv.id = 'rare';
  R.cv.className = BACK.has(kind) ? 'back' : '';
  R.cv.setAttribute('aria-hidden', 'true');
  if (BACK.has(kind)) document.body.insertBefore(R.cv, document.getElementById('app')); else document.body.appendChild(R.cv);
  R.cx = R.cv.getContext('2d');
  size();
}
function size() {
  if (!R.cv) return;
  R.w = innerWidth; R.h = innerHeight; R.k = Math.min(1.5, devicePixelRatio || 1);
  R.cv.width = Math.round(R.w * R.k); R.cv.height = Math.round(R.h * R.k);
}
const barTop = () => { const b = document.getElementById('playerbar'), r = b && b.getBoundingClientRect(); return r && r.height ? r.top : innerHeight; };

/** Кто выходит на сцену и через сколько секунд следующий. */
const SPAWN = {
  stars: () => { const s = rnd(560, 980), a = rnd(0.42, 0.72); R.list.push({ x: rnd(R.w * 0.1, R.w * 1.05), y: rnd(-20, R.h * 0.35), vx: -Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, d: rnd(0.55, 1.15), w: rnd(1.2, 2.6), len: rnd(120, 260) }); return Math.random() < 0.22 ? 0.25 : rnd(1.6, 6); },
  bats: () => { const n = 3 + Math.floor(Math.random() * 6), left = Math.random() < 0.5, y = rnd(R.h * 0.12, R.h * 0.5); for (let i = 0; i < n; i++) R.list.push({ x: left ? -40 - rnd(0, 260) : R.w + 40 + rnd(0, 260), y: y + rnd(-90, 90), vx: (left ? 1 : -1) * rnd(170, 260), s: rnd(0.55, 1.35), f: rnd(9, 13), p: rnd(0, 6), t: 0, d: 14 }); return rnd(9, 20); },
  cat: () => { const left = Math.random() < 0.5; R.list.push({ dir: left ? 1 : -1, x: left ? -90 : R.w + 90, step: 0, sit: 0, stop: rnd(0.25, 0.75) * R.w, sat: false, t: 0, d: 1e9 }); return rnd(40, 80); },
  orbit: () => { const left = Math.random() < 0.5; R.list.push({ left, t: 0, d: 17, y: rnd(R.h * 0.16, R.h * 0.34), top: rnd(40, 90) }); return rnd(24, 40); },
  notes: () => { R.list.push(note()); return rnd(0.5, 1.4); },
};
const note = () => ({ x: rnd(R.w * 0.04, R.w * 0.96), y: barTop() + 6, vy: -rnd(38, 78), s: rnd(0.7, 1.5), p: rnd(0, 6), k: Math.floor(Math.random() * 3), t: 0, d: rnd(4, 7), hue: Math.random() < 0.5 });

const DRAW = {
  stars(g, o, dt) {
    o.x += o.vx * dt; o.y += o.vy * dt;
    const q = o.t / o.d, a = Math.sin(Math.min(1, q) * Math.PI) ** 0.7, n = Math.hypot(o.vx, o.vy), L = o.len * Math.min(1, q * 3);
    const x2 = o.x - (o.vx / n) * L, y2 = o.y - (o.vy / n) * L, gr = g.createLinearGradient(o.x, o.y, x2, y2);
    const c = lightUi() ? '60,80,130' : '215,232,255';
    gr.addColorStop(0, `rgba(${lightUi() ? '40,60,110' : '255,255,255'},${a})`); gr.addColorStop(0.12, `rgba(${c},${a * 0.7})`); gr.addColorStop(1, `rgba(${c},0)`);
    g.strokeStyle = gr; g.lineCap = 'round'; g.lineWidth = o.w; g.beginPath(); g.moveTo(o.x, o.y); g.lineTo(x2, y2); g.stroke();
    const h = g.createRadialGradient(o.x, o.y, 0, o.x, o.y, 13); h.addColorStop(0, `rgba(${c},${a * 0.9})`); h.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = h; g.fillRect(o.x - 13, o.y - 13, 26, 26);
  },
  bats(g, o, dt) {
    o.x += o.vx * dt * (1 + R.beat * 0.5);
    const y = o.y + Math.sin(o.t * 1.7 + o.p) * 34 + Math.sin(o.t * 4.1 + o.p) * 7, w = Math.sin(o.t * o.f + o.p);
    if ((o.vx > 0 && o.x > R.w + 60) || (o.vx < 0 && o.x < -60)) o.t = o.d;
    g.save(); g.translate(o.x, y - w * 4 * o.s); g.scale(o.s, o.s); g.rotate((o.vx > 0 ? 1 : -1) * 0.12);
    g.fillStyle = lightUi() ? '#241b33' : '#05030a'; g.strokeStyle = 'rgba(255,140,40,.55)'; g.lineWidth = 0.9;
    // Крыло: плечо поднимается, кончик запаздывает.
    const up = w * 15, tip = Math.sin(o.t * o.f + o.p - 0.8) * 20;
    g.beginPath(); g.moveTo(0, -5);
    for (const m of [1, -1]) {
      if (m === 1) { g.lineTo(3, -9); g.lineTo(4.5, -4); g.quadraticCurveTo(12, -8 - up, 20, -7 - up); g.quadraticCurveTo(31, -8 - tip, 37, 2 - tip); g.quadraticCurveTo(29, -1 - tip * 0.7, 26, 6 - tip * 0.5); g.quadraticCurveTo(19, 0 - up * 0.5, 15, 8 - up * 0.3); g.quadraticCurveTo(9, 3, 4, 10); g.lineTo(0, 13); }
      else { g.lineTo(-4, 10); g.quadraticCurveTo(-9, 3, -15, 8 - up * 0.3); g.quadraticCurveTo(-19, 0 - up * 0.5, -26, 6 - tip * 0.5); g.quadraticCurveTo(-29, -1 - tip * 0.7, -37, 2 - tip); g.quadraticCurveTo(-31, -8 - tip, -20, -7 - up); g.quadraticCurveTo(-12, -8 - up, -4.5, -4); g.lineTo(-3, -9); }
    }
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#ffb347'; g.beginPath(); g.arc(-1.5, -3.6, 0.8, 0, 7); g.arc(1.5, -3.6, 0.8, 0, 7); g.fill();
    g.restore();
  },
  cat(g, o, dt) {
    const near = !o.sat && (o.dir > 0 ? o.x >= o.stop : o.x <= o.stop);
    if (near) o.sit += dt;
    if (o.sit > 6) o.sat = true;
    const s = Math.min(1, near ? o.sit * 1.8 : 0), down = near && o.sit > 5.4 ? Math.max(0, 1 - (o.sit - 5.4) * 1.7) * s : s; // садится и встаёт плавно
    const go = near ? 0 : Math.min(1, o.t * 2) * 62;
    o.x += o.dir * go * dt; o.step += go * dt * 0.115;
    if (o.sat && (o.x < -110 || o.x > R.w + 110)) o.t = o.d;
    drawCat(g, o, down, go > 0);
  },
  orbit(g, o) {
    const q = o.t / o.d, x = (o.left ? q : 1 - q) * (R.w + 160) - 80, y = o.y - Math.sin(q * Math.PI) * o.top;
    const a = Math.min(1, q * 8, (1 - q) * 8), dir = o.left ? 1 : -1, ink = lightUi() ? '#31405f' : '#dfe9ff';
    g.save(); g.globalAlpha = a; g.translate(x, y); g.rotate(dir * (0.35 - q * 0.7));
    // Четыре уса антенн отстают от шара, как у первого спутника.
    g.strokeStyle = ink; g.lineCap = 'round'; g.lineWidth = 1.3;
    for (const [sy, ey] of [[-7, -30], [-4, -13], [4, 13], [7, 30]]) { g.beginPath(); g.moveTo(-dir * 7, sy); g.lineTo(-dir * 62, ey); g.stroke(); }
    const b = g.createRadialGradient(dir * 4, -6, 1, 0, 0, 14);
    b.addColorStop(0, '#fff'); b.addColorStop(0.25, '#dfe6f2'); b.addColorStop(0.62, '#8794ab'); b.addColorStop(0.92, '#2f3a50'); b.addColorStop(1, '#6d7c97');
    g.fillStyle = b; g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill();
    g.strokeStyle = 'rgba(20,28,44,.6)'; g.lineWidth = 0.8; g.beginPath(); g.ellipse(0, 0, 2.6, 13, 0, 0, 7); g.stroke();
    // «Бип-бип»: круги радиосигнала.
    const p = (o.t % 1.6) / 1.6;
    for (const k of [p, p - 0.22]) if (k > 0 && k < 0.75) { g.globalAlpha = a * (1 - k / 0.75) * 0.55; g.strokeStyle = ink; g.lineWidth = 1.2; g.beginPath(); g.arc(0, 0, 18 + k * 74, 0, 7); g.stroke(); }
    g.restore();
  },
  notes(g, o, dt) {
    o.y += o.vy * dt * (1 + R.beat * 1.4);
    const q = o.t / o.d, a = Math.min(1, q * 5) * (1 - q) ** 0.8, st = getComputedStyle(document.documentElement);
    if (!o.c) o.c = st.getPropertyValue(o.hue ? '--accent-text' : '--text').trim() || '#fff';
    g.save(); g.globalAlpha = a * 0.85; g.translate(o.x + Math.sin(o.t * 1.3 + o.p) * 18, o.y); g.rotate(Math.sin(o.t * 1.1 + o.p) * 0.24); g.scale(o.s, o.s);
    g.fillStyle = g.strokeStyle = o.c; g.lineWidth = 1.7; g.shadowColor = o.c; g.shadowBlur = 9 + R.beat * 14;
    const head = (x, y) => { g.beginPath(); g.ellipse(x, y, 4.8, 3.5, -0.4, 0, 7); g.fill(); };
    if (o.k === 0) { head(0, 0); g.beginPath(); g.moveTo(4.4, -1); g.lineTo(4.4, -20); g.stroke(); }
    else if (o.k === 1) { head(0, 0); g.beginPath(); g.moveTo(4.4, -1); g.lineTo(4.4, -20); g.stroke(); g.beginPath(); g.moveTo(4, -20.5); g.quadraticCurveTo(6, -14, 12, -11.5); g.quadraticCurveTo(13.5, -7, 10.5, -3.5); g.quadraticCurveTo(11.5, -9, 4.4, -13); g.fill(); }
    else { head(-6, 1); head(8, -2); g.beginPath(); g.moveTo(-1.6, 0); g.lineTo(-1.6, -18); g.moveTo(12.4, -3); g.lineTo(12.4, -21); g.stroke(); g.beginPath(); g.moveTo(-2.4, -20); g.lineTo(13.2, -23); g.lineTo(13.2, -18); g.lineTo(-2.4, -15); g.fill(); }
    g.restore();
  },
};

/** Кот идёт по верхнему краю плеера: ноги ступают парами, хвост запаздывает. sit 0…1 — насколько он сел. */
function drawCat(g, o, sit, walking) {
  const y0 = barTop() + 1, ink = '#0b0910', rim = lightUi() ? 'rgba(0,0,0,0)' : 'rgba(205,214,255,.3)';
  const ph = o.step * Math.PI, bob = walking ? Math.sin(ph * 2) * 0.8 : 0, L = (a, b) => a + (b - a) * sit;
  const blink = (o.t % 3.7) < 0.13, K = R.k * 1.5, out = g;
  // Кот рисуется отдельно и ложится одним силуэтом: контровой свет обводит его целиком, а не каждую лапу.
  const cv = o.cv || (o.cv = document.createElement('canvas'));
  if (cv.width !== Math.ceil(150 * K)) { cv.width = Math.ceil(150 * K); cv.height = Math.ceil(80 * K); }
  g = cv.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  g.save(); g.setTransform(o.dir * K, 0, 0, K, 75 * K, 72 * K);
  g.fillStyle = g.strokeStyle = ink; g.lineCap = g.lineJoin = 'round';
  const hipX = L(-20, -12), hipY = L(-25, -11) + bob, shX = L(15, 6), shY = L(-26, -29) + bob * 0.6;
  // Хвост: на ходу поднят, сидя — обвивает край и качается под музыку.
  const wag = Math.sin(o.t * 2.1) * (3 + R.beat * 4);
  g.lineWidth = 4.2; g.beginPath(); g.moveTo(hipX - 3, hipY - 1);
  g.bezierCurveTo(L(-36, -26), L(-24, -4), L(-33 + wag * 0.4, -34), L(-44, -1), L(-42 + wag, -36), L(-52 + wag * 0.3, -3 + wag * 0.5)); g.stroke();
  // Лапы: бедро → колено → подушечка. Опорная скользит назад, переносимая поднимается.
  const leg = (x, y, p, back, far) => {
    const c = Math.cos(p), lift = walking ? Math.max(0, Math.sin(p)) * 6 : 0, fx = L(x + (walking ? c * 9 : back ? -2 : 1), back ? 0 : 9), fy = -1.6 - lift * (1 - sit);
    const kx = (x + fx) / 2 + (back ? -4.5 : 3) * (1 - sit * 0.6), ky = (y + fy) / 2 + 1;
    g.globalAlpha = 1; g.strokeStyle = far ? '#15121b' : ink; g.lineWidth = back ? 6 : 5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(kx, ky); g.stroke();
    g.lineWidth = 3.8; g.beginPath(); g.moveTo(kx, ky); g.lineTo(fx, fy); g.lineTo(fx + 3.4, fy); g.stroke();
  };
  leg(hipX + 2, hipY + 5, ph + Math.PI, true, true); leg(shX - 1, shY + 7, ph, false, true);
  g.strokeStyle = ink;
  // Туловище с лёгким прогибом спины.
  const body = new Path2D();
  body.moveTo(hipX - 8, hipY + 2);
  body.bezierCurveTo(hipX - 8, hipY - 9, L(-8, -10), L(-32, -30) + bob, shX - 4, shY - 7);
  body.bezierCurveTo(shX + 7, shY - 9, shX + 10, shY + 2, shX + 5, shY + 9);
  body.bezierCurveTo(L(4, 6), L(-15, -10), L(-8, 0), L(-15, -2), hipX + 2, L(hipY + 11, -1));
  body.bezierCurveTo(hipX - 7, L(hipY + 10, -1), hipX - 10, hipY + 8, hipX - 8, hipY + 2);
  g.fill(body);
  leg(hipX, hipY + 4, ph, true, false); leg(shX + 1, shY + 6, ph + Math.PI, false, false);
  // Голова: сидя кот поворачивается к тебе.
  const hx = L(26, 11), hy = L(-37, -43) + bob * 0.5, turn = 1 - sit;
  g.lineWidth = 9; g.strokeStyle = ink; g.beginPath(); g.moveTo(shX + 2, shY); g.lineTo(hx - 1, hy + 3); g.stroke();
  g.beginPath(); g.ellipse(hx, hy, 8.6, 7.6, 0, 0, 7); g.fill();
  if (turn > 0.3) { g.beginPath(); g.ellipse(hx + 7.4 * turn, hy + 2.4, 3.4 * turn, 2.8, 0, 0, 7); g.fill(); }
  for (const [ax, tx, bx] of [[-8, -6.8 + turn * 1.6, 0.5], [8 - turn, 6.8 - turn * 1.4, -0.5]]) { g.beginPath(); g.moveTo(hx + ax, hy - 1.5); g.quadraticCurveTo(hx + ax, hy - 9, hx + tx, hy - 14.5); g.quadraticCurveTo(hx + (tx + bx) / 2, hy - 10.5, hx + bx, hy - 5.5); g.fill(); }
  // Контровой свет, чтобы чёрный кот не терялся на чёрном.
  g.lineWidth = 0.9; g.strokeStyle = rim; g.beginPath(); g.moveTo(hipX - 8, hipY + 2); g.bezierCurveTo(hipX - 8, hipY - 9, L(-8, -10), L(-32, -30) + bob, shX - 4, shY - 7); g.stroke();
  if (!blink) {
    g.shadowColor = '#ffd23c'; g.shadowBlur = 6 + R.beat * 8; g.fillStyle = '#ffe15a';
    const eye = (ex) => { g.beginPath(); g.ellipse(ex, hy - 0.4, 2, 1.7, 0, 0, 7); g.fill(); };
    if (sit > 0.35) eye(hx - 3.4);
    eye(hx + 3.6);
    g.shadowBlur = 0; g.fillStyle = '#120e06';
    if (sit > 0.35) { g.beginPath(); g.ellipse(hx - 3.4, hy - 0.4, 0.55, 1.6, 0, 0, 7); g.fill(); }
    g.beginPath(); g.ellipse(hx + 3.6, hy - 0.4, 0.55, 1.6, 0, 0, 7); g.fill();
  }
  g.restore();
  out.save();
  if (!lightUi()) { out.shadowColor = 'rgba(186,200,255,.75)'; out.shadowBlur = 4 * R.k; }
  out.drawImage(cv, o.x - 112.5, y0 - 108, 225, 120);
  out.restore();
}

function sleepSky(kind) {
  if (kind !== 'stars') return;
  // Неподвижные звёзды — один раз, отдельным слоем под метеорами.
  const c = document.createElement('canvas');
  c.id = 'rare-sky'; c.width = innerWidth; c.height = innerHeight;
  const g = c.getContext('2d');
  g.fillStyle = lightUi() ? '#41507a' : '#fff';
  for (let i = 0; i < 170; i++) { const s = Math.random() ** 3 * 1.5 + 0.35; g.globalAlpha = rnd(0.12, 0.65); g.beginPath(); g.arc(Math.random() * c.width, Math.random() ** 1.4 * c.height, s, 0, 7); g.fill(); }
  document.body.insertBefore(c, R.cv);
}

const kick = () => { if (R.cv && !R.raf && !quiet()) { R.last = 0; R.raf = requestAnimationFrame(loop); } };

function loop(now) {
  R.raf = 0;
  if (!R.cv || quiet()) { clearTimeout(R.back); if (R.cv) R.back = setTimeout(kick, 2000); return; }
  const dt = Math.min(0.05, R.last ? (now - R.last) / 1000 : 0.016), kind = R.show, g = R.cx;
  R.last = now; R.t += dt; R.wait -= dt;
  R.beat = Math.max(R.beat * Math.exp(-dt * 5), engine.playing && engine.levels().beat > 0.1 ? 1 : 0);
  if (R.wait <= 0 && !(kind === 'cat' && R.list.length)) R.wait = SPAWN[kind]();
  g.setTransform(R.k, 0, 0, R.k, 0, 0);
  g.clearRect(0, 0, R.w, R.h);
  for (const o of R.list) { o.t += dt; DRAW[kind](g, o, dt); }
  R.list = R.list.filter((o) => o.t < o.d);
  // Сцена пуста — холст спит до следующего выхода.
  if (R.list.length) R.raf = requestAnimationFrame(loop);
  else { g.clearRect(0, 0, R.w, R.h); clearTimeout(R.back); R.back = setTimeout(() => { R.wait = 0; kick(); }, Math.max(30, R.wait * 1000)); }
}

// ---------- Когда ----------

function hide() {
  cancelAnimationFrame(R.raf); clearTimeout(R.back);
  R.raf = 0; R.list = []; R.show = '';
  for (const el of [R.cv, R.box, document.getElementById('rare-sky')]) if (el) el.animate([{}, { opacity: 0 }], { duration: 500, fill: 'forwards' }).finished.catch(() => {}).then(() => el.remove());
  R.cv = R.box = null;
}

function show(kind) {
  if (kind === R.show) return;
  if (R.show) hide();
  R.show = kind;
  if (!kind) return;
  if (kind === 'moon') { moonOn(); return; }
  canvasOn(kind); sleepSky(kind);
  R.wait = kind === 'notes' ? 0 : 0.6;
  kick();
}

export function applyRare(now = new Date()) {
  const on = settings.rareDays !== false && settings.holiday !== false && settings.animations !== false;
  R.kind = on ? rareDay(now) : '';
  if (R.until > Date.now() && on) return; // идёт показ из настроек
  show(R.kind);
  if (!R.kind || S.mini || document.hidden || settings.welcome === 'ask') return;
  // Поздравляем один раз за событие; ночь после полуночи — то же событие.
  const day = new Date(now - 12 * 3600e3).toDateString(), key = `${R.kind} ${day}`, last = settings.rareSeen || '';
  if (last === 'off' || last === key || (R.kind === 'moon' && last.startsWith('moon') && now - new Date(last.slice(5)) < 5 * 864e5)) return;
  settings.rareSeen = key;
  saveSettings();
  setTimeout(() => toast(tl(RARE[R.kind || 'moon'][1]), 6000), 3200);
}

/** Показать день из настроек: посмотреть, не дожидаясь даты. */
export function previewRare(kind) {
  if (!RARE[kind]) return;
  if (settings.animations === false) { toast('Включи анимации, чтобы это увидеть'); return; }
  R.until = Date.now() + 20000;
  if (R.show === kind) { R.wait = 0; kick(); } else show(kind);
  clearTimeout(R.end);
  R.end = setTimeout(() => { R.until = 0; show(R.kind); }, 20000);
}

export function initRare() {
  applyRare();
  setInterval(() => applyRare(), 10 * 60e3);
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { applyRare(); if (R.list.length) kick(); } });
}
export const rareState = () => R;
