import {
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
  pow,
  ceil,
  clamp,
  lerp,
  mod,
  eo,
  rng,
  hash,
  strHash,
  fmt,
  rgb,
  toHsl,
  hsl,
  PX,
  cv,
  put,
  poly,
  circ,
  line,
  lg,
  at,
  block,
  clip,
  T,
  TS,
  pix,
  edges,
  strokes,
  ICON,
  playIc,
} from './kit.js';
import { t as say } from '../i18n.js';

/* 26 — Школьная тетрадь. Натюрморт (стол, тетрадь, мелочи) посчитан в Blender двумя проходами света,
   поверх живые чернила: рисунок обложки по штриху, строки песни под ручкой, график спектра, перемотка-волна. */
const NB = {};
const nbLoad = () =>
  (NB.p ??= Promise.all(
    ['sun', 'sky', 'pen', 'pencil'].map(async (n) => {
      const i = new Image();
      i.src = 'img/nb_' + n + '.webp';
      await i.decode();
      NB[n] = i;
    }),
  ));
/** Линия шариковой ручкой: чуть дрожит, местами бледнеет, на концах точка. */
function bp(q, p, w = 1.5, sd = 1, al = 0.86) {
  if (p.length < 2) return;
  const o = q.globalAlpha;
  q.lineCap = q.lineJoin = 'round';
  for (let k = 0; k < 2; k++) {
    q.globalAlpha = o * al * (k ? 0.38 : 0.8);
    q.lineWidth = w * (k ? 1.7 : 1);
    q.beginPath();
    let a = p[0];
    q.moveTo(a[0], a[1]);
    for (let i = 1; i < p.length; i++) {
      const b = p[i],
        j = (hash(i + sd * 7, k) - 0.5) * 0.7;
      q.quadraticCurveTo(a[0] + j, a[1] - j, (a[0] + b[0]) / 2 + j, (a[1] + b[1]) / 2);
      a = b;
    }
    q.lineTo(a[0], a[1]);
    q.stroke();
  }
  q.globalAlpha = o;
}
/** Прямая от руки. */
const bl = (q, x, y, X, Y, w = 1.5, sd = 1, al) => {
  const n = max(2, ceil(hypot(X - x, Y - y) / 34)),
    b = (hash(sd, 4) - 0.5) * hypot(X - x, Y - y) * 0.012,
    p = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      s = sin(t * PI) * b;
    p.push([lerp(x, X, t) - (s * (Y - y)) / 99, lerp(y, Y, t) + s]);
  }
  bp(q, p, w, sd, al);
};
const bc = (q, x, y, r, w = 1.5, sd = 1, k = 1, a0 = -2.2, a1 = 4.4, al) => {
  const n = max(10, ceil((r * (a1 - a0)) / 7)),
    p = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      a = lerp(a0, a1, t),
      R = r * (1 + 0.018 * sin(a * 2 + sd) + 0.02 * (t - 0.5));
    p.push([x + cos(a) * R, y + sin(a) * R * k]);
  }
  bp(q, p, w, sd, al);
};
/** Штриховка внутри контура (path рисует контур). */
function hat(q, path, x, y, w, h, st = 5, a = -0.9, lw = 1.1, sd = 1, al = 0.6) {
  q.save();
  q.beginPath();
  path(q);
  q.clip();
  q.translate(x + w / 2, y + h / 2);
  q.rotate(a);
  const m = hypot(w, h) / 2,
    o = q.globalAlpha;
  q.lineWidth = lw;
  q.lineCap = 'round';
  for (let v = -m, i = 0; v < m; v += st * (0.8 + hash(i, sd) * 0.4), i++) {
    q.globalAlpha = o * al * (0.65 + hash(i, sd + 2) * 0.5);
    const j = (hash(i, sd + 5) - 0.5) * 2;
    q.beginPath();
    q.moveTo(-m, v + j);
    q.quadraticCurveTo(0, v - j, m, v - j * 0.5);
    q.stroke();
  }
  q.restore();
}
/** Рукописный текст чернилами: обводка даёт толщину стержня. */
const hw = (q, t, x, y, S, c, al = 'left', b = 0.9, w = '400') => {
  q.font = `${w} ${S}px "Glow Bad Script",cursive`;
  q.lineJoin = 'round';
  q.fillStyle = q.strokeStyle = c;
  q.lineWidth = b;
  T(q, t, x, y, al);
  if (b) TS(q, t, x, y, al);
};

export default {
  id: 'notebook',
  fonts: ['400 40px "Glow Bad Script"'],
  load: nbLoad,
  free() {
    for (const k in NB) delete NB[k];
  },
  make() {
    return {};
  },
  draw(g, G, s) {
    const { W, H, tk } = G,
      P = tk.pal,
      c = round(W / 2),
      INK = '#1f3691',
      RED = '#b8202f',
      GR = '#4a4b55',
      key = tk.id + (tk.rev || 0),
      on = G.playing,
      flip = G.pv && G.tc < 1.15,
      seen = G.tc > 50 ? G.ts : max(0, G.tc - (G.pv ? 1.0 : 0));
    /* === свет: холодная тень от окна и солнце сквозь листву === */
    const base = (n) =>
      G.layer(n, W, H, NB[n] ? 1 : 0, (q) => {
        if (!NB[n]) {
          q.fillStyle = n === 'sun' ? '#efe9db' : '#cfd0cf';
          q.fillRect(0, 0, W, H);
          return;
        }
        const i = NB[n],
          k = i.height / 900,
          w = min(W, 2160);
        q.imageSmoothingQuality = 'high';
        q.drawImage(i, (i.width - w * k) / 2, 0, w * k, i.height, (W - w) / 2, 0, w, H);
      });
    const A = base('sun'),
      B = base('sky');
    s.pw = lerp(s.pw ?? 1, on ? 1 : 0.28, 1 - pow(0.3, G.dt));
    // тени от окна плывут медленно, поэтому пересчитываются на каждом третьем кадре
    s.fr = (s.fr || 0) + 1;
    if (!s.L || s.L.width !== A.width || s.fr % 3 === 0 || s.src !== A) {
      s.src = A;
      const m = (s.m ??= cv(240, 100, 1)),
        q = m.g,
        t = G.t;
      q.globalCompositeOperation = 'source-over';
      q.globalAlpha = 1;
      q.clearRect(0, 0, 240, 100);
      const sh = sin(t * 0.05) * 6;
      // переплёт окна
      q.fillStyle = '#fff';
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 2; j++) {
          const x = 8 + i * 62 + sh - j * 16,
            y = -22 + j * 70;
          poly(q, [
            [x, y],
            [x + 56, y],
            [x + 56 - 15, y + 65],
            [x - 15, y + 65],
          ]);
          q.fill();
        }
      // листва
      q.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 46; i++) {
        const a = hash(i) * TAU,
          w = sin(t * (0.5 + hash(i, 2) * 0.7) + i) * 3.2 + sin(t * 0.23) * 3,
          x = hash(i, 3) * 250 - 5 + w,
          y = pow(hash(i, 4), 1.4) * 88 - 6 + w * 0.4;
        q.globalAlpha = 0.5 + 0.4 * hash(i, 6);
        q.beginPath();
        q.ellipse(x, y, 7 + hash(i, 5) * 8, 2.6 + hash(i, 7) * 3.4, a + w * 0.05, 0, TAU);
        q.fill();
      }
      q.globalAlpha = 1;
      const f = (s.f ??= cv(240, 100, 1)).g;
      f.globalCompositeOperation = 'copy';
      f.filter = 'blur(1.8px)';
      f.drawImage(m, 0, 0);
      const L = s.L && s.L.width === A.width ? s.L : (s.L = cv(W, H)),
        l = L.g;
      l.globalCompositeOperation = 'copy';
      l.drawImage(A, 0, 0, W, H);
      l.globalCompositeOperation = 'destination-in';
      l.imageSmoothingQuality = 'high';
      l.drawImage(s.f, 0, 0, W, H);
    }
    {
      const L = s.L;
      put(g, B);
      g.globalAlpha = clamp(s.pw * (0.9 + 0.1 * G.ch) + G.kick * 0.03);
      put(g, L);
      g.globalAlpha = 1;
    }
    /* === вещи на столе живут: чай и катушки === */
    if (W > 1500 && NB.sun) {
      const kx = c - 835,
        ky = 195,
        ca = cos(-0.16),
        sa = sin(-0.16);
      for (const u of [-66, 66]) {
        const x = kx + u * ca + 6 * sa,
          y = ky + u * sa - 6 * ca;
        g.save();
        circ(g, x, y, 18);
        g.clip();
        g.translate(x, y);
        g.rotate(G.time * (u < 0 ? 1.1 : 1.9));
        g.drawImage(B, (x - 18) * PX, (y - 18) * PX, 36 * PX, 36 * PX, -18, -18, 36, 36);
        g.globalAlpha = 0.55;
        g.drawImage(A, (x - 18) * PX, (y - 18) * PX, 36 * PX, 36 * PX, -18, -18, 36, 36);
        g.restore();
      }
      if (W > 1780) {
        g.save();
        circ(g, c - 970, 455, 104);
        g.clip();
        for (let i = 0; i < 4; i++) {
          const f = mod(G.t * 0.55 + i / 4, 1);
          g.strokeStyle = `rgba(255,214,170,${(1 - f) * 0.16 * G.bass * (on ? 1 : 0)})`;
          g.lineWidth = 2.4;
          circ(g, c - 970, 455, f * 104);
          g.stroke();
        }
        g.restore();
      }
    }
    g.save();
    g.globalCompositeOperation = 'multiply';
    /* === левая страница: рисунок обложки === */
    const cs = 452,
      cx = c - 534,
      cy = 58;
    if (s.key !== key || s.px !== PX) {
      s.key = key;
      s.px = PX;
      s.pic = cv(cs + 24, cs + 24);
      s.pl = nbPlan(tk, cs);
      s.i = 0;
    }
    if (!flip && s.pl) {
      const N = s.pl.length,
        to = floor(N * clamp(seen / 4.6)),
        q = s.pic.g;
      q.lineCap = 'round';
      for (; s.i < to; s.i++) nbStroke(q, s.pl[s.i]);
      if (s.i >= N) s.pl = null;
    }
    at(g, cx + cs / 2, cy + cs / 2, -0.006, 1, (q) => put(q, s.pic, -cs / 2 - 12, -cs / 2 - 12));
    const cap = clamp((seen - 0.5) * 1.6);
    if (cap > 0) {
      g.globalAlpha = cap;
      put(
        g,
        G.layer('cap', 560, 60, key, (q) =>
          hw(q, clip(((q.font = '400 30px "Glow Bad Script"'), q), `${say('Рис.')} ${tk.n || 1}${tk.sub ? '. ' + tk.sub : ''}`, 470), 280, 38, 30, INK, 'center', 0.7),
        ),
        cx + cs / 2 - 280,
        cy + cs + 16,
      );
      g.globalAlpha = 1;
    }
    /* === график спектра: оси, подписи, столбики в косой проекции === */
    {
      const x0 = c - 520,
        y0 = 818,
        w = 452,
        h = 168,
        n = 16,
        bw = 20,
        st = (w - 34) / n;
      put(
        g,
        G.layer('ax', 560, 270, '', (q) => {
          q.translate(40, 220);
          q.strokeStyle = GR;
          bl(q, -14, 0, w + 12, 0, 1.7, 3);
          bl(q, w + 12, 0, w, -6, 1.7, 4);
          bl(q, w + 12, 0, w, 6, 1.7, 5);
          bl(q, 0, 14, 0, -h - 22, 1.7, 6);
          bl(q, 0, -h - 22, -6, -h - 9, 1.7, 7);
          bl(q, 0, -h - 22, 6, -h - 9, 1.7, 8);
          for (let i = 1; i < 4; i++) bl(q, -5, (-i * h) / 4, 5, (-i * h) / 4, 1.4, i);
          hw(q, say('дБ'), 12, -h - 8, 22, GR, 'left', 0.4);
          hw(q, say('f, Гц'), w + 4, 26, 22, GR, 'right', 0.4);
          ['60', '250', '1к', '4к'].forEach((t, i) => hw(q, t, 34 + i * st * 4.2, 26, 20, GR, 'center', 0.4));
        }),
        x0 - 40,
        y0 - 220,
      );
      g.strokeStyle = INK;
      for (let i = 0; i < n; i++) {
        const v = max(0.02, (G.sp[floor(i * 1.5)] + G.sp[floor(i * 1.5 + 0.6)]) / 2),
          bh = v * h * 0.98,
          x = x0 + 14 + i * st,
          y = y0 - 1,
          d = 7,
          red = i % 4 === 3;
        g.strokeStyle = red ? RED : INK;
        g.lineWidth = 1.5;
        g.globalAlpha = 0.9;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 0.4, y - bh);
        g.lineTo(x + bw - 5, y - bh + 0.6);
        g.lineTo(x + bw - 5, y);
        g.moveTo(x, y - bh);
        g.lineTo(x + d, y - bh - d * 0.8);
        g.lineTo(x + bw - 5 + d, y - bh - d * 0.8);
        g.lineTo(x + bw - 5 + d, y - d * 0.8);
        g.lineTo(x + bw - 5, y);
        g.moveTo(x + bw - 5, y - bh);
        g.lineTo(x + bw - 5 + d, y - bh - d * 0.8);
        g.stroke();
        g.lineWidth = 1;
        g.globalAlpha = 0.62;
        g.beginPath();
        for (let k = 4, j = 0; k < bh + 12; k += 4.6, j++) {
          const a = min(bh, k),
            b = clamp(k - 11, 0, bh);
          if (a > b) {
            g.moveTo(x + 1 + max(0, k - bh) * 1.2, y - a);
            g.lineTo(x + bw - 6, y - b - hash(j, i) * 1.5);
          }
        }
        g.stroke();
        g.globalAlpha = 0.8;
        g.beginPath();
        for (let k = 1; k < bh; k += 2.5) {
          g.moveTo(x + bw - 4, y - k);
          g.lineTo(x + bw - 5 + d, y - k - d * 0.8);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    /* === поля: рисунки ручкой === */
    put(
      g,
      G.layer('dood', W, H, '', (q) => nbDoodles(q, c, INK, GR, RED)),
    );
    /* === правая страница === */
    const x0 = c + 34,
      tw = 496,
      rw = clamp(seen * 1.5);
    const row = (k) => 24 + 22 * k - 4;
    put(
      g,
      G.layer('head', 620, 350, tk.id + tk.title, (q) => {
        q.translate(34, 0);
        const d = new Date();
        hw(
          q,
          d.toLocaleDateString('ru', { day: 'numeric', month: 'long' }) + ', ' + d.toLocaleDateString('ru', { weekday: 'long' }),
          tw,
          row(2) - 0,
          27,
          INK,
          'right',
          0.5,
        );
        hw(q, say('Классная работа'), 0, row(2), 27, INK, 'left', 0.5);
        const f = (S) => `400 ${S}px "Glow Bad Script",cursive`,
          b = block(q, tk.title, f, tw - 14, 158, 86, 0.95, 34),
          y0 = row(4) + (b.lines.length > 1 ? -6 : 14);
        b.lines.forEach((l, i) => {
          const y = y0 + b.lh * (i + 0.78);
          hw(q, l, 2, y, b.s, INK, 'left', b.s * 0.034);
          q.globalAlpha = 0.45;
          hw(q, l, 3.1, y - 0.8, b.s, INK, 'left', b.s * 0.02);
          q.globalAlpha = 1;
        });
        const m = max(...b.lines.map((l) => ((q.font = f(b.s)), q.measureText(l).width))),
          y = y0 + b.h + 20;
        q.strokeStyle = RED;
        bl(q, 0, y, m + 16, y - 3, 2.2, 3);
        bl(q, 6, y + 6, m + 6, y + 3, 1.9, 8);
        hw(q, clip(((q.font = f(36)), q), tk.artist, tw - 20), 2, y + 46, 34, INK, 'left', 0.8);
      }),
      x0 - 34,
      0,
    );
    /* строки: страница исписывается, прошлые остаются чернилами, следующая намечена карандашом */
    {
      const LN = tk.lines || [],
        li = G.li,
        step = 44,
        yc = row(23),
        S0 = 37;
      s.li ??= li;
      s.li = abs(li - s.li) > 2 ? li : lerp(s.li, li, 1 - pow(0.0006, G.dt));
      g.save();
      g.beginPath();
      g.rect(c + 10, row(15) + 2, 600, row(26) - row(15) + 4);
      g.clip();
      const fs = (t) => {
        g.font = '400 37px "Glow Bad Script"';
        const w = g.measureText(t).width;
        return min(S0, (S0 * tw) / w);
      };
      let pen = null;
      for (let i = max(0, li - 4); i <= min(LN.length - 1, li + 1); i++) {
        const t = LN[i][1],
          y = yc + (i - s.li) * step;
        if (!t) continue;
        const S = fs(t),
          e = clamp((y - row(15) - 14) / 36);
        if (i < li || (i === li && !G.line)) {
          g.globalAlpha = 0.72 * e;
          hw(g, t, x0, y, S, INK, 'left', 0.7);
        } else if (i === li) {
          const k = clamp(G.lineT / max(0.7, min(3, G.lineD * 0.72)));
          g.font = `400 ${S}px "Glow Bad Script"`;
          const w = g.measureText(t).width;
          g.globalAlpha = 0.24;
          hw(g, t, x0, y, S, GR, 'left', 0);
          g.save();
          g.beginPath();
          g.rect(x0 - 6, y - S * 1.3, w * k + 7, S * 2);
          g.clip();
          g.globalAlpha = 1;
          hw(g, t, x0, y, S, INK, 'left', 1.15);
          g.restore();
          if (k < 1) {
            const ph = G.t * 21;
            pen = [x0 + w * k + sin(ph * 0.5) * 2.4, y - S * 0.16 + sin(ph) * S * 0.17];
          }
        } else {
          g.globalAlpha = 0.24 * clamp((yc + step * 1.4 - y) / 20);
          hw(g, t, x0, y, S, GR, 'left', 0);
        }
      }
      g.restore();
      if (!LN.length) {
        hw(g, say(on ? 'слушаем и записываем…' : 'перемена'), x0, row(18), 34, GR, 'left', 0.4);
      }
      s.goal = pen || (s.hold = s.hold || [c + 566, row(25)]);
    }
    g.globalAlpha = 1;
    /* === перемотка: волна трека, пройденное обведено ручкой === */
    {
      const y = 672,
        hh = 34,
        pw = tw,
        hv = G.bar('seek', x0 - 8, y - hh - 10, pw + 16, hh * 2 + 20, (x) => (x - x0) / pw),
        pk = tk.peaks || [],
        n = 124,
        lay = (nm, col, w, al) =>
          G.layer(nm, pw + 20, 110, key, (q) => {
            q.translate(10, 55);
            q.strokeStyle = col;
            const p = [];
            for (let i = 0; i <= n; i++) {
              const v = pk.length ? max(...pk.slice(floor((i / n) * (pk.length - 4)), floor((i / n) * (pk.length - 4)) + 4)) : 0.5,
                a = (0.12 + v * 0.9) * hh;
              p.push([(i / n) * pw, (i % 2 ? 1 : -1) * a * (0.86 + hash(i) * 0.2)]);
            }
            q.lineWidth = w;
            q.lineJoin = 'round';
            q.globalAlpha = al;
            poly(q, p, 0);
            q.stroke();
            if (w > 1.2) {
              q.globalAlpha = al * 0.4;
              q.translate(0.8, 0.6);
              poly(q, p, 0);
              q.stroke();
            }
          });
      put(g, lay('wv0', GR, 1, 0.42), x0 - 10, y - 55);
      g.save();
      g.beginPath();
      g.rect(x0 - 10, y - 60, 10 + pw * G.p, 120);
      g.clip();
      put(g, lay('wv1', INK, 1.7, 0.92), x0 - 10, y - 55);
      g.restore();
      const X = x0 + pw * G.p;
      g.strokeStyle = RED;
      bl(g, X, y - hh - 9, X + 0.6, y + hh + 9, 2 + hv.h, 2);
      g.fillStyle = RED;
      poly(g, [
        [X - 6, y - hh - 16],
        [X + 6, y - hh - 16],
        [X, y - hh - 7],
      ]);
      g.fill();
      hw(g, fmt(G.time), x0, y + 66, 30, INK, 'left', 0.8);
      hw(g, fmt(tk.dur), x0 + pw, y + 66, 30, GR, 'right', 0.4);
      put(
        g,
        G.layer('meta', 300, 46, key, (q) => hw(q, tk.tempo, 150, 32, 25, GR, 'center', 0.4)),
        x0 + pw / 2 - 150,
        y + 34,
      );
    }
    /* === кнопки: чернила, под пальцем маркер === */
    {
      const by = 797,
        X = [
          ['shuf', 22, 21],
          ['prev', 116, 27],
          ['play', 228, 39],
          ['next', 340, 27],
          ['rep', 434, 21],
          ['like', 488, 21],
        ];
      for (const [n, d, r] of X) {
        const x = x0 + d,
          b = G.btn(n, x - r - 9, by - r - 9, r * 2 + 18, r * 2 + 18),
          o = G.on(n) && n !== 'play',
          col = n === 'like' ? RED : INK;
        if (b.h > 0.02) {
          g.save();
          g.globalAlpha = 0.55 * b.h;
          g.strokeStyle = '#ffe34d';
          g.lineWidth = r * 1.35;
          g.lineCap = 'butt';
          line(g, x - r * 1.25, by + 3, x - r * 1.25 + r * 2.5 * eo(b.h), by - 3);
          g.restore();
        }
        at(g, x, by, 0, 1 - b.p * 0.07, (q) =>
          put(
            q,
            G.layer('b_' + n + (n === 'play' ? playIc(G) : '') + (o ? 1 : 0), r * 3, r * 3, '', (z) => {
              z.translate(r * 1.5, r * 1.5);
              z.strokeStyle = z.fillStyle = col;
              const nm = n === 'play' ? playIc(G) : n,
                sc = (n === 'play' ? r * 1.0 : r * 1.55) / 24,
                ph = new Path2D(ICON[nm]);
              z.save();
              z.scale(sc, sc);
              z.lineWidth = 1.5 / sc;
              z.lineJoin = 'round';
              z.globalAlpha = 0.9;
              z.stroke(ph);
              z.save();
              z.translate(0.5, -0.4);
              z.globalAlpha = 0.4;
              z.stroke(ph);
              z.restore();
              z.clip(ph);
              z.lineWidth = (n === 'play' ? 1.7 : 1.35) / sc;
              z.globalAlpha = 0.8;
              if (n !== 'like' || o)
                for (let i = -24; i < 24; i += ((o || n === 'play' ? 1.9 : 3.1) / sc / 1.0) * 0.8) {
                  z.beginPath();
                  z.moveTo(i - 12, 13);
                  z.lineTo(i + 12 + hash(i) * 1.2, -13);
                  z.stroke();
                }
              z.restore();
              if (n === 'play') {
                z.lineWidth = 2;
                bc(z, 0, 0, r, 2.1, 3);
                bc(z, 0.6, 0.4, r + 2.6, 1.5, 9, 1, -1.2, 5.2, 0.7);
                hat(
                  z,
                  (q) => {
                    q.arc(0, 0, r, 0, TAU);
                    q.arc(-5, -6, r - 3, 0, TAU, true);
                  },
                  -r,
                  -r,
                  r * 2,
                  r * 2,
                  3.2,
                  -0.8,
                  1,
                  5,
                  0.7,
                );
              }
              if (o) {
                z.strokeStyle = RED;
                bc(z, 0, 0, r * 1.18, 1.9, n.length, 0.94, -1.9, 4.9);
              }
            }),
            -r * 1.5,
            -r * 1.5,
          ),
        );
      }
    }
    /* === громкость: вилка crescendo === */
    {
      const vx = x0 + 8,
        vw = tw - 70,
        y = 854,
        v = G.bar('vol', vx - 10, y - 16, vw + 20, 30, (x) => (x - vx) / vw);
      put(
        g,
        G.layer('v0', tw + 30, 40, '', (q) => {
          q.translate(20, 20);
          q.strokeStyle = GR;
          bl(q, 0, 0, vw, -11, 1.3, 2);
          bl(q, 0, 0, vw, 11, 1.3, 5);
          q.font = 'italic 700 27px "Glow Cormorant",serif';
          q.fillStyle = INK;
          T(q, 'p', -14, 7, 'center');
          T(q, 'f', vw + 15, 8, 'center');
        }),
        vx - 20,
        y - 20,
      );
      const X = vw * G.vol;
      g.save();
      g.beginPath();
      g.moveTo(vx, y);
      g.lineTo(vx + X, y - 11 * G.vol);
      g.lineTo(vx + X, y + 11 * G.vol);
      g.clip();
      put(
        g,
        G.layer('v1', tw, 30, '', (q) => {
          q.strokeStyle = INK;
          q.lineWidth = 1.4;
          for (let i = -10; i < tw; i += 3.6) {
            q.globalAlpha = 0.6 + hash(i) * 0.35;
            line(q, i, 27, i + 15, 3);
          }
        }),
        vx,
        y - 15,
      );
      g.restore();
      g.strokeStyle = RED;
      bl(g, vx + X, y - 13, vx + X, y + 13, 2.2 + v.h, 4);
    }
    /* === отметка учителя === */
    if (G.on('like')) {
      s.lk = min(1, (s.lk || 0) + G.dt * 2.2);
      g.save();
      g.beginPath();
      g.rect(c - 170, 0, 170 * s.lk + 10, 150);
      g.clip();
      put(
        g,
        G.layer('five', 190, 150, '', (q) => {
          q.save();
          q.translate(66, 98);
          q.rotate(-0.1);
          hw(q, '5+', 0, 0, 92, RED, 'center', 3.4);
          q.restore();
          q.strokeStyle = RED;
          bp(
            q,
            [
              [18, 118],
              [52, 110],
              [96, 112],
              [70, 124],
              [104, 118],
              [128, 104],
              [118, 126],
              [142, 116],
              [168, 112],
            ],
            2,
            4,
          );
        }),
        c - 172,
        14,
      );
      g.restore();
    } else s.lk = 0;
    g.restore();
    /* === карандаш и ручка с тенями === */
    const tool = (n, x, y, a = 1) => {
      if (!NB[n] || a <= 0) return;
      const L = G.layer('t_' + n, 508, 443, '1', (q) => {
        q.imageSmoothingQuality = 'high';
        q.drawImage(NB[n], 0, 0, 508, 443);
      });
      g.globalAlpha = a;
      put(g, L, x - 32.8, y - 377);
      g.globalAlpha = 1;
    };
    {
      const pa = flip ? 0 : min(clamp(seen * 4), clamp((4.9 - seen) * 3));
      if (pa > 0 && s.pl) {
        const z = s.pl[min(s.pl.length - 1, s.i)];
        s.pc = s.pc ? [lerp(s.pc[0], z[1], 0.3), lerp(s.pc[1], z[2], 0.3)] : [z[1], z[2]];
        const wb = sin(G.t * 46) * 5;
        tool('pencil', cx + s.pc[0] + wb * 0.7, cy + s.pc[1] - wb, pa);
      }
      const go2 = s.goal,
        k = 1 - pow(go2 === s.hold ? 0.03 : 0.0000008, G.dt);
      s.pn = s.pn ? [lerp(s.pn[0], go2[0], k), lerp(s.pn[1], go2[1], k)] : [...go2];
      tool('pen', s.pn[0], s.pn[1]);
    }
    if (flip && G.old?.width > 1) nbFlip(g, G, s, c, B);
  },
};

/** План рисунка: тысячи штрихов по обложке. Штрих: [вид, x, y, X, Y, цвет, толщина, прозрачность]. */
function nbPlan(tk, cs) {
  const n = 150,
    p = pix(tk, n),
    e = edges(tk, n),
    r = rng(strHash(tk.id)),
    k = n / cs,
    out = [];
  const pass = (st, ang, len, w, al, ok, kind, col) => {
    const a = [];
    for (let y = st / 2; y < cs; y += st)
      for (let x = st / 2; x < cs; x += st * 1.9) {
        const X = x + r.r(-st, st) * 0.8,
          Y = y + r.r(-st, st) * 0.6,
          l = p.bl(X * k, Y * k);
        if (X < 2 || Y < 2 || X > cs - 2 || Y > cs - 2 || !ok(l, X, Y)) continue;
        const i = clamp(floor(Y * k), 0, n - 1) * n + clamp(floor(X * k), 0, n - 1),
          m = e.m[i];
        let A = ang + r.r(-0.1, 0.1);
        if (m > 0.16) {
          let q = e.a[i] + PI / 2;
          while (q - A > PI / 2) q -= PI;
          while (q - A < -PI / 2) q += PI;
          A = lerp(A, q, clamp(m * 2.4));
        }
        const L = len * r.r(0.7, 1.25) * (m > 0.3 ? 0.6 : 1),
          dx = (cos(A) * L) / 2,
          dy = (sin(A) * L) / 2;
        a.push([
          kind,
          clamp(X - dx, 0, cs),
          clamp(Y - dy, 0, cs),
          clamp(X + dx, 0, cs),
          clamp(Y + dy, 0, cs),
          col(X, Y, l),
          w * r.r(0.75, 1.2),
          al * r.r(0.7, 1.1),
        ]);
      }
    // рисуем полосами по диагонали, туда и обратно, как рука
    const key = (q) => {
      const u = q[1] * 0.35 + q[2],
        b = floor(u / 46);
      return b * 1e4 + (b % 2 ? 1 : -1) * (q[1] - q[2] * 0.35);
    };
    a.map((q) => [key(q), q])
      .sort((a, b) => a[0] - b[0])
      .forEach((q) => out.push(q[1]));
  };
  const C = (sat, lo, hi, j) => (x, y) => {
    const [h, s, l] = toHsl(p.at(x * k, y * k));
    return rgb(hsl(h + r.r(-j, j), min(1, s * sat), clamp(l, lo, hi)));
  };
  pass(5.2, -0.92, 24, 3.1, 0.4, (l) => l < 0.97, 0, C(1.1, 0.34, 0.93, 6));
  pass(4.6, -1.12, 17, 1.9, 0.62, (l) => l < 0.93, 0, C(1.32, 0.24, 0.84, 9));
  pass(5.0, -0.55, 15, 1.7, 0.55, (l) => l < 0.64, 0, C(1.15, 0.14, 0.6, 7));
  pass(4.4, -1.35, 13, 1.6, 0.62, (l) => l < 0.36, 0, C(0.9, 0.07, 0.34, 5));
  pass(
    4.2,
    -0.25,
    11,
    1.4,
    0.55,
    (l) => l < 0.2,
    0,
    () => '#1c1d2b',
  );
  const st = strokes(tk, 200, 0.1, 7).slice(0, 340);
  st.forEach((t, i) => {
    for (let a = 0; a < t.length - 1; a += 14)
      out.push([1, t[a][0] * cs, t[a][1] * cs, 0, 0, t.slice(a, a + 16).map((v) => [v[0] * cs, v[1] * cs]), 0.8 + min(1.3, t.w * 2), 0.62, i]);
  });
  for (let q = 0; q < 4; q++)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * cs - 2,
        b = ((i + 1) / 8) * cs + 3;
      out.push([
        2,
        ...[
          [a, -1, b, -1.6],
          [cs + 1, a, cs + 0.4, b],
          [cs - a, cs + 1, cs - b, cs + 0.5],
          [-1, cs - a, -0.5, cs - b],
        ][q],
      ]);
    }
  return out;
}
function nbStroke(q, z) {
  q.save();
  q.translate(12, 12);
  if (z[0] === 0) {
    q.strokeStyle = z[5];
    // грифель цепляется за зерно бумаги: широкий бледный след и рваный плотный
    q.globalAlpha = z[7] * 0.55;
    q.lineWidth = z[6];
    q.beginPath();
    q.moveTo(z[1], z[2]);
    const mx = (z[1] + z[3]) / 2 + (z[4] - z[2]) * 0.05,
      my = (z[2] + z[4]) / 2 - (z[3] - z[1]) * 0.05;
    q.quadraticCurveTo(mx, my, z[3], z[4]);
    q.stroke();
    q.globalAlpha = z[7];
    q.lineWidth = z[6] * 0.62;
    const h = hash(z[1], z[2]);
    q.setLineDash([1.6 + h * 2.4, 1.2 + h * 1.1, 3.4 - h * 2, 1.9]);
    q.lineDashOffset = h * 9;
    q.stroke();
  } else if (z[0] === 1) {
    q.strokeStyle = '#23243a';
    bp(q, z[5], z[6], z[8], z[7]);
  } else {
    q.strokeStyle = '#3a3b46';
    bl(q, z[1], z[2], z[3], z[4], 1.8, z[1] + z[2], 0.8);
  }
  q.restore();
}

/** Рисунки на полях: шариковая ручка, штриховка, никаких человечков. */
function nbDoodles(q, c, INK, GR, RED) {
  q.strokeStyle = INK;
  q.fillStyle = INK;
  // левое поле: кубы Эшера
  const cube = (x, y, a, sd) => {
    const h = a * 0.5,
      w = a * 0.866,
      A = [x, y - a],
      B = [x + w, y - h],
      C = [x + w, y + h],
      D = [x, y + a],
      E = [x - w, y + h],
      F = [x - w, y - h],
      O = [x, y];
    for (const [u, v] of [
      [A, B],
      [B, C],
      [C, D],
      [D, E],
      [E, F],
      [F, A],
      [O, B],
      [O, F],
      [O, D],
    ])
      bl(q, u[0], u[1], v[0], v[1], 1.3, sd + u[0]);
    hat(
      q,
      (z) => {
        z.moveTo(...O);
        z.lineTo(...B);
        z.lineTo(...C);
        z.lineTo(...D);
      },
      x,
      y - h,
      w,
      a * 1.5,
      3,
      -1.0,
      1,
      sd,
      0.72,
    );
    hat(
      q,
      (z) => {
        z.moveTo(...O);
        z.lineTo(...D);
        z.lineTo(...E);
        z.lineTo(...F);
      },
      x - w,
      y - h,
      w,
      a * 1.5,
      5,
      0.9,
      0.9,
      sd + 1,
      0.5,
    );
  };
  const mx = c - 588;
  [
    [0, 0],
    [-13, 22.5],
    [13, 22.5],
    [-26, 45],
    [0, 45],
    [26, 45],
  ].forEach(([x, y], i) => cube(mx + x * 0.77, 97 + y * 0.77, 11.5, i));
  // лента с узором
  {
    let y = 196;
    const x = mx - 19,
      w = 38;
    for (let k = 0; k < 6; k++) {
      const yy = y + k * 30,
        m = k % 3;
      bl(q, x, yy, x + w, yy, 1.3, k);
      if (m === 0) {
        for (let i = 0; i < 4; i++) {
          bc(q, x + (w * (i + 0.5)) / 4, yy + 15, 4.2, 1.1, i + k);
          bc(q, x + (w * (i + 0.5)) / 4, yy + 15, 1.6, 1.4, i);
        }
        hat(
          q,
          (z) => {
            z.rect(x, yy, w, 30);
            for (let i = 0; i < 4; i++) {
              z.moveTo(x + (w * (i + 0.5)) / 4 + 5, yy + 15);
              z.arc(x + (w * (i + 0.5)) / 4, yy + 15, 5, 0, TAU, true);
            }
          },
          x,
          yy,
          w,
          30,
          2.7,
          0.0,
          1,
          k,
          0.75,
        );
      } else if (m === 1) {
        for (let j = 0; j < 4; j++)
          bp(
            q,
            Array.from({ length: 14 }, (_, i) => [x + (w * i) / 13, yy + 6 + j * 6 + sin(i * 0.97 + j * 0.5) * 3]),
            1.2,
            j + k,
          );
      } else {
        for (let i = 0; i < 4; i++) {
          const a = x + (w * i) / 4,
            b = a + w / 8,
            d = a + w / 4;
          bl(q, a, yy + 29, b, yy + 2, 1.2, i);
          bl(q, b, yy + 2, d, yy + 29, 1.2, i + 4);
          if (i % 1 === 0)
            hat(
              q,
              (z) => {
                z.moveTo(a, yy + 29);
                z.lineTo(b, yy + 2);
                z.lineTo(d, yy + 29);
              },
              a,
              yy,
              w / 4,
              29,
              2.1,
              -1.1,
              1,
              i,
              0.8,
            );
        }
      }
    }
    bl(q, x, y, x, y + 180, 1.4, 3);
    bl(q, x + w, y, x + w, y + 180, 1.4, 5);
    bl(q, x, y + 180, x + w, y + 180, 1.4, 7);
  }
  // глаз
  {
    const x = mx,
      y = 424;
    bp(
      q,
      [
        [x - 25, y + 3],
        [x - 15, y - 9],
        [x, y - 14],
        [x + 15, y - 9],
        [x + 25, y + 4],
      ],
      1.9,
      2,
    );
    bp(
      q,
      [
        [x - 25, y + 3],
        [x - 12, y + 11],
        [x + 4, y + 13],
        [x + 17, y + 9],
        [x + 25, y + 4],
      ],
      1.3,
      3,
    );
    bp(
      q,
      [
        [x - 24, y - 7],
        [x - 12, y - 18],
        [x + 2, y - 22],
        [x + 16, y - 17],
        [x + 25, y - 8],
      ],
      1.1,
      4,
    );
    bc(q, x, y - 1, 10.5, 1.5, 2);
    q.beginPath();
    q.arc(x, y - 1, 4.6, 0, TAU);
    q.arc(x + 2.2, y - 3, 1.7, 0, TAU, true);
    q.fill();
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU;
      q.globalAlpha = 0.7;
      q.lineWidth = 0.8;
      line(q, x + cos(a) * 5.4, y - 1 + sin(a) * 5.4, x + cos(a) * (8.2 + hash(i) * 2), y - 1 + sin(a) * (8.2 + hash(i) * 2));
    }
    q.globalAlpha = 1;
    for (let i = 0; i < 13; i++) {
      const t = i / 12,
        a = lerp(-2.75, -0.42, t),
        X = x + cos(a) * 25,
        Y = y + 4 + sin(a) * 17.5;
      q.lineWidth = 1.3;
      q.beginPath();
      q.moveTo(X, Y);
      q.quadraticCurveTo(X + cos(a) * 4, Y - 5, X + cos(a) * 9, Y - 8 - hash(i) * 3);
      q.stroke();
    }
  }
  // наушники
  {
    const x = mx,
      y = 506;
    bc(q, x, y, 24, 2, 3, 1.05, -PI - 0.05, 0.05);
    bc(q, x, y, 20, 1.2, 5, 1.05, -PI - 0.02, 0.02);
    for (const e of [-1, 1]) {
      const X = x + e * 22;
      q.save();
      q.beginPath();
      q.ellipse(X, y + 12, 7.5, 14, e * 0.12, 0, TAU);
      q.lineWidth = 1.5;
      q.stroke();
      q.restore();
      hat(q, (z) => z.ellipse(X, y + 12, 7.5, 14, e * 0.12, 0, TAU), X - 9, y - 4, 18, 32, 2.3, -0.9, 1, e + 4, 0.85);
      bc(q, X - e * 8, y + 12, 5, 1.2, e + 6, 2.1);
    }
    bp(
      q,
      [
        [x - 22, y + 27],
        [x - 20, y + 40],
        [x - 8, y + 46],
        [x + 4, y + 40],
        [x + 2, y + 52],
        [x - 8, y + 62],
      ],
      1.3,
      2,
    );
  }
  // скрипичный ключ с нотным станом
  {
    const x = mx - 25,
      y = 608;
    for (let i = 0; i < 5; i++) bl(q, x, y + i * 7, x + 50, y + i * 7 - 1, 0.9, i, 0.7);
    bp(
      q,
      [
        [x + 14, y + 18],
        [x + 9, y + 22],
        [x + 7, y + 15],
        [x + 14, y + 9],
        [x + 21, y + 16],
        [x + 17, y + 25],
        [x + 7, y + 25],
        [x + 3, y + 15],
        [x + 12, y + 2],
        [x + 18, y - 9],
        [x + 14, y - 17],
        [x + 10, y - 8],
        [x + 14, y + 14],
        [x + 17, y + 34],
        [x + 11, y + 40],
        [x + 7, y + 35],
      ],
      1.7,
      5,
    );
    for (const [a, b] of [
      [30, 19],
      [42, 12],
    ]) {
      q.save();
      q.translate(x + a, y + b);
      q.rotate(-0.35);
      q.beginPath();
      q.ellipse(0, 0, 4.6, 3.4, 0, 0, TAU);
      q.fill();
      q.restore();
      bl(q, x + a + 4, y + b - 1, x + a + 4, y + b - 23, 1.5, a);
    }
    bl(q, x + 34, y - 4, x + 46, y - 11, 3.2, 1);
  }
  // роза-спираль и звёзды
  {
    const x = mx,
      y = 706;
    bp(
      q,
      Array.from({ length: 58 }, (_, i) => {
        const a = i * 0.42,
          r = i * 0.36 * (1 + 0.12 * sin(a * 2.5));
        return [x + cos(a) * r, y + sin(a) * r];
      }),
      1.4,
      3,
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.3;
      bp(
        q,
        [
          [x + cos(a - 0.42) * 20, y + sin(a - 0.42) * 20],
          [x + cos(a - 0.18) * 28, y + sin(a - 0.18) * 28],
          [x + cos(a + 0.18) * 27, y + sin(a + 0.18) * 27],
          [x + cos(a + 0.46) * 20, y + sin(a + 0.46) * 20],
        ],
        1.4,
        i,
      );
    }
    hat(
      q,
      (z) => {
        z.arc(x, y, 20, 0, TAU);
        z.arc(x - 3, y - 4, 15, 0, TAU, true);
      },
      x - 22,
      y - 22,
      44,
      44,
      2.6,
      -0.9,
      1,
      7,
      0.8,
    );
    bp(
      q,
      [
        [x, y + 26],
        [x + 4, y + 46],
        [x - 2, y + 72],
        [x + 2, y + 92],
      ],
      1.6,
      3,
    );
    for (const [e, b] of [
      [1, 44],
      [-1, 62],
    ]) {
      const Y = y + b,
        l = (z) => {
          z.moveTo(x + 1, Y);
          z.quadraticCurveTo(x + e * 12, Y - 17, x + e * 25, Y - 13);
          z.quadraticCurveTo(x + e * 15, Y + 3, x + 1, Y);
        };
      q.lineWidth = 1.3;
      q.beginPath();
      l(q);
      q.stroke();
      hat(q, l, min(x, x + e * 25), Y - 20, 25, 24, 2.8, e * 0.6, 0.9, b, 0.7);
    }
  }
  // правое поле: красные пометки учителя
  q.save();
  q.translate(c + 593, 250);
  q.rotate(-1.5);
  hw(q, say('петь по нотам, не спешить!'), 0, 0, 25, RED, 'center', 0.5);
  q.restore();
  q.strokeStyle = RED;
  bp(
    q,
    [
      [c + 566, 408],
      [c + 574, 422],
      [c + 580, 430],
      [c + 590, 404],
      [c + 604, 384],
    ],
    2.4,
    3,
  );
  // дерево-фрактал карандашом внизу справа
  q.strokeStyle = GR;
  const br = (x, y, a, l, d, sd) => {
    const X = x + cos(a) * l,
      Y = y + sin(a) * l;
    bl(q, x, y, X, Y, 0.5 + d * 0.42, sd, 0.75);
    if (d > 0) for (const e of [-1, 1]) br(X, Y, a + e * (0.3 + hash(sd, e + 2) * 0.28), l * (0.7 + hash(sd, e + 5) * 0.12), d - 1, sd * 2 + (e > 0 ? 1 : 0));
  };
  br(c + 585, 600, -PI / 2 - 0.03, 17.5, 5, 1);
  bl(q, c + 567, 601, c + 606, 600, 1.2, 3);
}

/** Перелистывание: лист гнётся, на нём настоящая старая страница, под ним уже новая. */
function nbFlip(g, G, s, c, paperL) {
  const t = clamp(G.tc / 1.12),
    o = G.old,
    k = o.width / G.W,
    w = 620,
    y0 = 24,
    h = 852,
    bk = G.dir < 0,
    NOW = s.fc && s.fc.width === g.canvas.width ? s.fc : (s.fc = document.createElement('canvas'));
  NOW.width = g.canvas.width;
  NOW.height = g.canvas.height;
  NOW.getContext('2d').drawImage(g.canvas, 0, 0);
  const u = bk ? 1 - t : t,
    OLD = o,
    N = 54,
    e = (v) => {
      v = clamp(v);
      return v * v * (3 - 2 * v);
    };
  // неперевёрнутая сторона ещё старая
  g.save();
  g.beginPath();
  bk ? g.rect(c, 0, w + 40, 900) : g.rect(c - w - 40, 0, w + 40, 900);
  g.clip();
  if (!bk || 1) g.drawImage(OLD, 0, 0, o.width, o.height, 0, 0, G.W, 900);
  g.restore();
  let x = 0,
    z = 0;
  const S = [];
  for (let i = 0; i < N; i++) {
    const v = (i + 0.5) / N,
      f = PI * e(u * 1.75 - 0.75 * (1 - v) * 1.0);
    S.push([x, z, f]);
    x += cos(f) / N;
    z += sin(f) / N;
  }
  S.push([x, z, 0]);
  // тень листа на разворот
  {
    const X = c + x * w,
      zz = min(1, z * 1.6),
      a = 0.42 * sin(u * PI);
    if (a > 0.01) {
      const sg = x > 0 ? 1 : -1;
      g.fillStyle = lg(g, X, 0, X + 130 * zz + 30, 0, `rgba(30,18,8,${a})`, 'rgba(30,18,8,0)');
      g.fillRect(X, y0, 130 * zz + 30, h);
      if (x < 0) {
        g.fillStyle = lg(g, X - 40, 0, X, 0, 'rgba(30,18,8,0)', `rgba(30,18,8,${a * 0.8})`);
        g.fillRect(X - 40, y0, 40, h);
      }
    }
  }
  for (let i = 0; i < N; i++) {
    const [a, z0, f] = S[i],
      [b, z1] = S[i + 1],
      zz = (z0 + z1) / 2,
      K = 1 + zz * 0.13,
      xa = c + a * w * (1 + z0 * 0.05),
      xb = c + b * w * (1 + z1 * 0.05),
      front = cos(f) > 0,
      L = min(xa, xb),
      R = max(xa, xb),
      yy = 450 + (y0 - 450) * K - zz * 26,
      hh = h * K;
    if (R - L < 0.15) continue;
    const v = i / N,
      sw = w / N;
    if (front) g.drawImage(bk ? NOW : OLD, (c + v * w) * k, y0 * k, sw * k, h * k, L - 0.4, yy, R - L + 0.9, hh);
    else g.drawImage(bk ? OLD : NOW, (c - (v + 1 / N) * w) * k, y0 * k, sw * k, h * k, L - 0.4, yy, R - L + 0.9, hh);
    const nl = front ? 0.55 * sin(f) + 0.8 * cos(f) : -0.55 * sin(f) - 0.8 * cos(f),
      d = nl - 0.8;
    if (d < 0) {
      g.fillStyle = `rgba(46,34,40,${min(0.6, -d * 0.52)})`;
    } else g.fillStyle = `rgba(255,250,235,${min(0.3, d * 1.4)})`;
    g.fillRect(L - 0.4, yy, R - L + 0.9, hh);
  }
}
