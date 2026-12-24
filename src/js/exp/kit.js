// Glow для ПК — exp/kit.js (2.0): инструменты рисования сцен «Экспериментальных» стилей.
// Все размеры в условных точках сцены: высота всегда 900, ширина зависит от окна.

const TAU = Math.PI * 2,
  { sin, cos, abs, min, max, floor, round, PI, hypot, atan2, pow, sqrt, ceil, sign } = Math;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v),
  lerp = (a, b, t) => a + (b - a) * t,
  sm = (a, b, v) => {
    v = clamp((v - a) / (b - a));
    return v * v * (3 - 2 * v);
  };
const mod = (a, n) => ((a % n) + n) % n;
const eo = (t) => 1 - pow(1 - clamp(t), 3),
  eio = (t) => {
    t = clamp(t);
    return t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2;
  },
  back = (t) => {
    t = clamp(t);
    const c = 1.7;
    return 1 + (c + 1) * pow(t - 1, 3) + c * pow(t - 1, 2);
  };
/** Случайность с зерном: рисунок одинаков при каждой перерисовке. */
function rng(seed = 1) {
  let s = (seed * 2654435761) >>> 0 || 1;
  const f = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 6; i++) f();
  f.r = (a, b) => a + (b - a) * f();
  f.i = (a, b) => floor(f.r(a, b + 1));
  f.p = (a) => a[floor(f() * a.length)];
  return f;
}
const hash = (x, y = 0) => {
  const s = sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - floor(s);
};
const vn = (x, y = 0) => {
  const i = floor(x),
    j = floor(y),
    a = x - i,
    b = y - j,
    u = a * a * (3 - 2 * a),
    v = b * b * (3 - 2 * b);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};
const strHash = (s) => {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % 99991) + 1;
};
const fmt = (s) => {
  s = max(0, floor(s || 0));
  return floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
const mm = (s) => {
  s = max(0, floor(s || 0));
  return String(floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
};

/* --- цвет: массивы [r,g,b] --- */
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb = (c, a) => (a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`);
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const lum = (c) => (c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) / 255;
function toHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const M = max(r, g, b),
    m = min(r, g, b),
    d = M - m,
    l = (M + m) / 2;
  let h = 0;
  if (d) {
    h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  }
  return [h * 60, d ? d / (1 - abs(2 * l - 1)) : 0, l];
}
function hsl(h, s, l) {
  h = mod(h, 360);
  const c = (1 - abs(2 * l - 1)) * s,
    x = c * (1 - abs(((h / 60) % 2) - 1)),
    m = l - c / 2,
    p = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return p.map((v) => (v + m) * 255);
}
const tone = (c, l, s) => {
  const [h, S] = toHsl(c);
  return hsl(h, s === undefined ? S : s, l);
};

/* --- холсты --- */
let PX = 1; // плотность точек сцены, ставит core
function cv(w, h, s = PX) {
  const c = document.createElement('canvas');
  c.width = max(1, ceil(w * s));
  c.height = max(1, ceil(h * s));
  const g = c.getContext('2d');
  g.scale(s, s);
  c.g = g;
  c.w = w;
  c.h = h;
  return c;
}
const put = (g, c, x = 0, y = 0) => g.drawImage(c, x, y, c.w, c.h);
function rr(g, x, y, w, h, r = 0) {
  r = min(r, abs(w) / 2, abs(h) / 2);
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
const poly = (g, p, close = 1) => {
  g.beginPath();
  p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
  if (close) g.closePath();
};
const circ = (g, x, y, r) => {
  g.beginPath();
  g.arc(x, y, max(0, r), 0, TAU);
};
const line = (g, x, y, X, Y) => {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(X, Y);
  g.stroke();
};
function lg(g, x, y, X, Y, ...st) {
  const q = g.createLinearGradient(x, y, X, Y);
  st.forEach((s, i) => (Array.isArray(s) ? q.addColorStop(s[0], s[1]) : q.addColorStop(i / (st.length - 1), s)));
  return q;
}
function rg(g, x, y, r0, r1, ...st) {
  const q = g.createRadialGradient(x, y, r0, x, y, r1);
  st.forEach((s, i) => (Array.isArray(s) ? q.addColorStop(s[0], s[1]) : q.addColorStop(i / (st.length - 1), s)));
  return q;
}
const at = (g, x, y, rot, k, fn) => {
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  if (k !== 1) g.scale(k, k);
  fn(g);
  g.restore();
};
const alpha = (g, a, fn) => {
  const o = g.globalAlpha;
  g.globalAlpha = o * clamp(a);
  fn(g);
  g.globalAlpha = o;
};

/** Тень под предметом произвольной формы: path(g) рисует контур. Только для статичных слоёв. */
function shadow(g, col, blur, dx, dy, fn) {
  g.save();
  g.shadowColor = col;
  g.shadowBlur = blur * PX;
  g.shadowOffsetX = dx * PX;
  g.shadowOffsetY = dy * PX;
  fn(g);
  g.restore();
}
/* --- текст --- */
/** Подобрать размер, чтобы строка влезла. f(size) возвращает строку font. */
function fitFont(g, txt, f, maxW, maxS, minS = 8) {
  let s = maxS;
  g.font = f(s);
  const w = g.measureText(txt).width + (parseFloat(g.letterSpacing) || 0) * 0;
  if (w > maxW) {
    s = max(minS, (s * maxW) / w);
    g.font = f(s);
  }
  return s;
}
function wrap(g, txt, maxW) {
  const out = [];
  let l = '';
  for (const w of String(txt).split(/\s+/)) {
    const t = l ? l + ' ' + w : w;
    if (l && g.measureText(t).width > maxW) {
      out.push(l);
      l = w;
    } else l = t;
  }
  if (l) out.push(l);
  return out;
}
/** Разместить текст блоком w×h: подбирает размер и переносы. */
function block(g, txt, f, w, h, maxS, lh = 1.05, minS = 10) {
  let s = maxS,
    ls;
  for (;;) {
    g.font = f(s);
    ls = wrap(g, txt, w);
    if ((ls.length * s * lh <= h && ls.every((l) => g.measureText(l).width <= w)) || s <= minS) break;
    s *= 0.94;
  }
  while (ls.length * s * lh > h + 1 && ls.length > 1) {
    ls.pop();
    ls[ls.length - 1] = clip(g, ls[ls.length - 1] + '…', w);
  }
  return { s, lines: ls.map((l) => clip(g, l, w)), lh: s * lh, h: ls.length * s * lh };
}
function clip(g, t, w) {
  if (g.measureText(t).width <= w) return t;
  while (t.length > 1 && g.measureText(t + '…').width > w) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}
const T = (g, t, x, y, al = 'left', bl = 'alphabetic') => {
  g.textAlign = al;
  g.textBaseline = bl;
  g.fillText(t, x, y);
};
const TS = (g, t, x, y, al = 'left', bl = 'alphabetic') => {
  g.textAlign = al;
  g.textBaseline = bl;
  g.strokeText(t, x, y);
};

/* --- обложка --- */
/** Точки обложки n×n: {n, d:Uint8ClampedArray, L:Float32Array яркость 0..1 с растяжкой}. */
function pix(tk, n, m = n) {
  const k = 'px' + n + 'x' + m;
  tk._c ??= {};
  if (tk._c[k]) return tk._c[k];
  const c = document.createElement('canvas');
  c.width = n;
  c.height = m;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const q = tk.img,
    W = q.width,
    H = q.height,
    s = min(W, H);
  // уменьшаем ступенями, чтобы не было лесенки
  let src = q,
    sx = (W - s) / 2,
    sy = (H - s) / 2,
    sz = s;
  while (sz > n * 2.2) {
    const t = document.createElement('canvas');
    const z = round(sz / 2);
    t.width = t.height = z;
    t.getContext('2d').drawImage(src, sx, sy, sz, sz, 0, 0, z, z);
    src = t;
    sx = sy = 0;
    sz = z;
  }
  g.drawImage(src, sx, sy, sz, sz, 0, 0, n, m);
  const d = g.getImageData(0, 0, n, m).data,
    L = new Float32Array(n * m);
  const srt = [];
  for (let i = 0; i < n * m; i++) {
    L[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
    srt.push(L[i]);
  }
  srt.sort((a, b) => a - b);
  const lo = srt[floor(srt.length * 0.02)],
    hi = srt[floor(srt.length * 0.98)];
  for (let i = 0; i < L.length; i++) L[i] = clamp((L[i] - lo) / max(0.08, hi - lo));
  return (tk._c[k] = {
    n,
    m,
    d,
    L,
    at: (x, y) => {
      x = clamp(floor(x), 0, n - 1);
      y = clamp(floor(y), 0, m - 1);
      const i = (y * n + x) * 4;
      return [d[i], d[i + 1], d[i + 2]];
    },
    l: (x, y) => L[clamp(floor(y), 0, m - 1) * n + clamp(floor(x), 0, n - 1)],
    bl: (x, y) => {
      x = clamp(x, 0, n - 1.001);
      y = clamp(y, 0, m - 1.001);
      const i = floor(x),
        j = floor(y),
        a = x - i,
        b = y - j,
        I = min(i + 1, n - 1),
        J = min(j + 1, m - 1);
      return lerp(lerp(L[j * n + i], L[j * n + I], a), lerp(L[J * n + i], L[J * n + I], a), b);
    },
  });
}
/** Границы (Собель) по яркости и цвету: {m величина 0..1, a угол}. */
function edges(tk, n) {
  const k = 'ed' + n;
  tk._c ??= {};
  if (tk._c[k]) return tk._c[k];
  const p = pix(tk, n),
    m = new Float32Array(n * n),
    a = new Float32Array(n * n),
    B = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let s = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += p.l(x + i, y + j);
      B[y * n + x] = s / 9;
    }
  const l = (x, y) => B[clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)];
  let mx = 0.001;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const gx = l(x + 1, y - 1) + 2 * l(x + 1, y) + l(x + 1, y + 1) - l(x - 1, y - 1) - 2 * l(x - 1, y) - l(x - 1, y + 1),
        gy = l(x - 1, y + 1) + 2 * l(x, y + 1) + l(x + 1, y + 1) - l(x - 1, y - 1) - 2 * l(x, y - 1) - l(x + 1, y - 1);
      const i = y * n + x;
      m[i] = hypot(gx, gy);
      a[i] = atan2(gy, gx);
      mx = max(mx, m[i]);
    }
  for (let i = 0; i < m.length; i++) m[i] = min(1, (m[i] / mx) * 1.5);
  return (tk._c[k] = { n, m, a });
}
/** Линии контура: цепочки точек по гребням границ, координаты 0..1, длинные первыми. */
function strokes(tk, n = 150, th = 0.16, minLen = 6) {
  const k = 'st' + n + th;
  tk._c ??= {};
  if (tk._c[k]) return tk._c[k];
  const e = edges(tk, n),
    on = new Uint8Array(n * n);
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      if (e.m[i] < th) continue;
      const dx = round(cos(e.a[i])),
        dy = round(sin(e.a[i]));
      if (e.m[i] >= e.m[i + dy * n + dx] && e.m[i] >= e.m[i - dy * n - dx]) on[i] = 1;
    }
  const out = [],
    nb = [
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ];
  const go = (x, y) => {
    const p = [];
    for (;;) {
      p.push([x, y]);
      on[y * n + x] = 0;
      const q = nb.find(([a, b]) => on[(y + b) * n + x + a]);
      if (!q) return p;
      x += q[0];
      y += q[1];
    }
  };
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++)
      if (on[y * n + x]) {
        const a = go(x, y),
          b = go(x, y);
        const p = b.slice(1).reverse().concat(a);
        if (p.length >= minLen) {
          const s = p.map((q, i) => {
            const A = p[max(0, i - 1)],
              B = p[min(p.length - 1, i + 1)];
            return [(A[0] + q[0] * 2 + B[0]) / 4 / n + 0.5 / n, (A[1] + q[1] * 2 + B[1]) / 4 / n + 0.5 / n];
          });
          s.w = p.reduce((v, q) => v + e.m[q[1] * n + q[0]], 0) / p.length;
          out.push(s);
        }
      }
  out.sort((a, b) => b.length - a.length);
  return (tk._c[k] = out);
}
/** Палитра обложки: a — самый яркий, b — второй по отличию, d — тёмный, l — светлый, all — 6 цветов. */
function palette(tk) {
  const p = pix(tk, 40),
    bins = {};
  for (let i = 0; i < 1600; i++) {
    const c = [p.d[i * 4], p.d[i * 4 + 1], p.d[i * 4 + 2]],
      [h, s, l] = toHsl(c),
      k = s < 0.14 ? 'g' + floor(l * 4) : floor(h / 24) + '_' + floor(l * 3.99);
    bins[k] ??= [0, 0, 0, 0];
    const b = bins[k];
    b[0] += c[0];
    b[1] += c[1];
    b[2] += c[2];
    b[3]++;
  }
  const all = Object.values(bins)
    .map((b) => ({ c: [b[0] / b[3], b[1] / b[3], b[2] / b[3]], n: b[3] }))
    .sort((a, b) => b.n - a.n);
  const sc = (q) => {
    const [, s, l] = toHsl(q.c);
    return s * (1 - abs(2 * l - 1)) * (l < 0.2 ? 0.4 : 1) * pow(q.n, 0.25);
  };
  const viv = [...all].sort((a, b) => sc(b) - sc(a));
  const a = viv[0].c,
    ha = toHsl(a)[0];
  const df = (q) => {
    const d = abs(toHsl(q.c)[0] - ha);
    return min(d, 360 - d);
  };
  const b = (viv.slice(0, 9).filter((q) => df(q) > 32 && toHsl(q.c)[2] > 0.2)[0] || viv[1] || viv[0]).c,
    ls = [...all].filter((q) => q.n > 12).sort((x, y) => lum(x.c) - lum(y.c));
  const d = (ls[0] || all[0]).c,
    l = (ls[ls.length - 1] || all[0]).c;
  const u = [];
  for (const q of all) {
    if (u.every((z) => hypot(z[0] - q.c[0], z[1] - q.c[1], z[2] - q.c[2]) > 46)) u.push(q.c);
    if (u.length >= 8) break;
  }
  while (u.length < 6) u.push(mix(a, l, u.length / 8));
  return {
    a,
    b,
    d,
    l,
    all: u,
    viv: viv.slice(0, 8).map((q) => q.c),
    acc: tone(a, clamp(toHsl(a)[2], 0.5, 0.62), max(0.55, toHsl(a)[1])),
    acc2: tone(b, clamp(toHsl(b)[2], 0.5, 0.65), max(0.45, toHsl(b)[1])),
  };
}

/* --- значки управления: стиль задаёт заливку сам, контур тут --- */
function icon(g, name, x, y, s, st = 'fill') {
  g.save();
  g.translate(x, y);
  g.scale(s / 24, s / 24);
  const p = new Path2D(ICON[name]);
  if (st === 'fill') g.fill(p);
  else {
    g.lineWidth *= 24 / s;
    g.stroke(p);
  }
  g.restore();
}
const ICON = {
  play: 'M-7-10L10 0L-7 10Z',
  pause: 'M-8-10H-2.5V10H-8ZM2.5-10H8V10H2.5Z',
  next: 'M-9-9L4 0L-9 9ZM5-9H9V9H5Z',
  prev: 'M9-9L-4 0L9 9ZM-5-9H-9V9H-5Z',
  heart: 'M0 9C-13 0-10-9-5-9C-2-9 0-6.5 0-5C0-6.5 2-9 5-9C10-9 13 0 0 9Z',
  shuf: 'M-10-6H-5.5L-1.6-1.6L-3.6 .8L-7-3H-10ZM-10 6V3H-7L3-7H6V-10L11-5.5L6-1V-4H4.5L-5.5 6ZM2 1.8L4.5 4H6V1L11 5.5L6 10V7H3L.2 4.2Z',
  rep: 'M-10-1V-3Q-10-8-5-8H4V-11L10-6.5L4-2V-5H-5Q-7-5-7-3V-1ZM10 1V3Q10 8 5 8H-4V11L-10 6.5L-4 2V5H5Q7 5 7 3V1Z',
  vol: 'M-10-4H-5L1-9V9L-5 4H-10ZM4-5.5Q8.5 0 4 5.5L5.8 7.3Q12 0 5.8-7.3Z',
};
ICON.like = ICON.heart;
const playIc = (G) => (G.playing ? 'pause' : 'play');

/** Плотность точек сцены: ставит stage.js, когда меняется размер окна. */
function setPX(v) {
  PX = v;
}
let noiseMap = null;
/** Плавный шум плиткой 256×256 для рваных краёв и пропусков краски. */
const noise = () =>
  (noiseMap ??= (() => {
    const N = new Float32Array(65536);
    let w = 0;
    for (const [s, a] of [
      [32, 0.45],
      [8, 0.3],
      [2, 0.25],
    ]) {
      const m = 256 / s,
        q = Float32Array.from({ length: m * m }, (_, i) => hash(i, s));
      for (let y = 0; y < 256; y++)
        for (let x = 0; x < 256; x++) {
          const X = x / s,
            Y = y / s,
            i = floor(X),
            j = floor(Y),
            u = X - i,
            v = Y - j,
            g = (a, b) => q[(b % m) * m + (a % m)];
          N[y * 256 + x] += a * lerp(lerp(g(i, j), g(i + 1, j), u), lerp(g(i, j + 1), g(i + 1, j + 1), u), v);
        }
      w += a;
    }
    return N;
  })());

export {
  TAU,
  sin,
  cos,
  abs,
  min,
  max,
  floor,
  round,
  PI,
  hypot,
  atan2,
  pow,
  sqrt,
  ceil,
  clamp,
  lerp,
  sm,
  mod,
  eo,
  eio,
  rng,
  hash,
  vn,
  strHash,
  fmt,
  mm,
  hex,
  rgb,
  mix,
  lum,
  toHsl,
  hsl,
  tone,
  PX,
  cv,
  put,
  rr,
  poly,
  circ,
  line,
  lg,
  rg,
  at,
  alpha,
  shadow,
  fitFont,
  block,
  clip,
  T,
  TS,
  pix,
  edges,
  strokes,
  palette,
  icon,
  ICON,
  playIc,
  setPX,
  sign,
  noise,
};
