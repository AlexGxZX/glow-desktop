import { TAU, sin, cos, min, max, floor, round, PI, hypot, pow, sqrt, ceil, clamp, lerp, sm, rng, hash, vn, strHash, fmt, hex, rgb, mix, lum, toHsl, hsl, tone, PX, cv, put, circ, lg, rg, at, block, clip, T, TS, pix, edges, icon, playIc, noise } from './kit.js';

/* 23 — Граффити. Стена, земля и мелочи посчитаны в Blender раздельно: цвет стены, солнце, тень неба.
   Краска ложится на цвет стены, свет умножается сверху, поэтому кирпич и швы проступают сквозь неё. */
const GF = {};
const gfLoad = () =>
  (GF.p ??= Promise.all(
    ['alb', 'sun', 'sky', 'cav', 'props', 'can', 'tint', 'roll'].map(async (n) => {
      const i = new Image();
      i.src = 'img/gr_' + n + '.webp';
      await i.decode();
      GF[n] = i;
    }),
  ));
/** Сделать ровный рисунок напылённым: край дрожит, краска местами не добита, по кромке точки. */
function gfRough(c, amp = 2, wear = 0.5) {
  const w = c.width,
    h = c.height,
    g = c.g,
    N = noise(),
    S = g.getImageData(0, 0, w, h),
    D = g.createImageData(w, h),
    s = new Uint32Array(S.data.buffer),
    d = new Uint32Array(D.data.buffer),
    A = D.data,
    k = 1 / PX;
  amp *= PX;
  for (let y = 0; y < h; y++) {
    const v = (y * k) | 0;
    for (let x = 0; x < w; x++) {
      const u = (x * k) | 0,
        n = N[((v & 255) << 8) | (u & 255)],
        m = N[(((v + 91) & 255) << 8) | ((u + 47) & 255)],
        X = (x + (n - 0.5) * amp * 2.4 + 0.5) | 0,
        Y = (y + (m - 0.5) * amp * 2.4 + 0.5) | 0;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const p = s[Y * w + X];
      if (!(p >>> 24)) continue;
      const i = y * w + x;
      d[i] = p;
      const a = p >>> 24,
        e = 1 - a / 255,
        f = N[(((v * 3 + 17) & 255) << 8) | ((u * 3 + 5) & 255)];
      A[i * 4 + 3] = a * (1 - wear * clamp((f - 0.62) * 4)) * (e > 0.08 && f < 0.42 ? 0.45 : 1);
    }
  }
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.putImageData(D, 0, 0);
  g.restore();
  return c;
}
/** Одно касание баллона: мягкое пятно и редкие капли по краю. */
function gfDab(q, x, y, R, c, a, sp = 0) {
  const g = q.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, rgb(c, a));
  g.addColorStop(0.45, rgb(c, a * 0.72));
  g.addColorStop(0.75, rgb(c, a * 0.2));
  g.addColorStop(1, rgb(c, 0));
  q.fillStyle = g;
  q.fillRect(x - R, y - R, R * 2, R * 2);
  if (sp) {
    q.fillStyle = rgb(c, min(1, a + 0.3));
    for (let i = 0; i < sp; i++) {
      const t = hash(x + i, y) * TAU,
        d = R * (0.6 + hash(y, i) * 0.75);
      circ(q, x + cos(t) * d, y + sin(t) * d, 0.4 + hash(i, x) * 1.1);
      q.fill();
    }
  }
}
/** Потёк: сужается книзу, на конце капля. */
function gfDrip(q, x, y, l, w, c, a = 1) {
  q.fillStyle = rgb(c, a);
  q.beginPath();
  q.moveTo(x - w * 0.9, y - 3);
  q.quadraticCurveTo(x - w * 0.42, y + w, x - w * 0.4, y + l * 0.5);
  q.lineTo(x - w * 0.46, y + l - w);
  q.arc(x, y + l - w * 0.5, w * 0.58, PI, 0, true);
  q.lineTo(x + w * 0.4, y + l * 0.5);
  q.quadraticCurveTo(x + w * 0.42, y + w, x + w * 0.9, y - 3);
  q.fill();
}

export default {
  id: 'graffiti',
  fonts: ['400 40px "Glow Dela"', '700 40px "Glow Caveat"'],
  load: gfLoad,
  free() {
    for (const k in GF) delete GF[k];
  },
  make() {
    return {};
  },
  draw(g, G, s) {
    const { W, H, tk } = G,
      P = tk.pal,
      A = tone(P.a, clamp(toHsl(P.a)[2], 0.5, 0.62), max(0.6, toHsl(P.a)[1])),
      B0 = tone(P.b, clamp(toHsl(P.b)[2], 0.42, 0.62), max(0.5, toHsl(P.b)[1])),
      B = hypot(A[0] - B0[0], A[1] - B0[1], A[2] - B0[2]) < 70 ? tone(A, 0.32) : B0,
      key = tk.id + (tk.rev || 0),
      on = G.playing,
      C = '"Glow Caveat",cursive',
      D = '"Glow Dela",sans-serif',
      WH = [246, 242, 232];
    const ox = max(0, (W - 1800) / 2),
      cs = 436,
      cx = ox + 100,
      cy = 62,
      x0 = cx + cs + 62,
      tw = min(W - ox, ox + 1800) - x0 - 54,
      flip = G.pv && G.tc < 1.45,
      seen = G.tc > 50 ? G.ts : max(0, G.tc - (G.pv ? 1.35 : 0));
    const big = (n) => (q) => {
        const i = GF[n];
        if (!i) {
          if (n === 'alb') {
            q.fillStyle = '#7d4636';
            q.fillRect(0, 0, W, H);
          }
          return;
        }
        const k = i.height / 900,
          w = min(W, 2160);
        q.imageSmoothingQuality = 'high';
        q.drawImage(i, (i.width - w * k) / 2, 0, w * k, i.height, (W - w) / 2, 0, w, H);
      },
      base = (n) => G.layer(n, W, H, GF[n] ? 1 : 0, big(n));
    /* === свет: небо всегда, солнце сквозь качающиеся ветки === */
    s.pw = lerp(s.pw ?? 1, on ? 1 : 0.45, 1 - pow(0.3, G.dt));
    const SN = base('sun'),
      SK = base('sky');
    s.fr = (s.fr || 0) + 1;
    if (!s.L || s.L.width !== SN.width || s.fr % 3 === 0) {
      const m = (s.m ??= cv(240, 100, 1)),
        q = m.g,
        t = G.t,
        k = (s.gust = lerp(s.gust || 0, G.bass, 0.08));
      q.globalCompositeOperation = 'copy';
      q.globalAlpha = 1;
      q.fillStyle = '#fff';
      q.fillRect(0, 0, 240, 100);
      q.globalCompositeOperation = 'destination-out';
      q.lineCap = 'round';
      q.strokeStyle = '#000';
      q.globalAlpha = 0.6;
      for (let i = 0; i < 3; i++) {
        const u = sin(t * 0.35 + i) * 2;
        q.lineWidth = 2.4 - i * 0.5;
        q.beginPath();
        q.moveTo(250, -8 + i * 14);
        q.quadraticCurveTo(205 + u, 10 + i * 13, 168 - i * 9 + u * 2, 8 + i * 17);
        q.stroke();
      }
      for (let i = 0; i < 74; i++) {
        const a = hash(i) * TAU,
          w = sin(t * (0.6 + hash(i, 2) * 0.8) + i) * (1.6 + k * 2) + sin(t * 0.23) * 2.4,
          e = pow(hash(i, 3), 0.7),
          x = 246 - e * 96 + w,
          y = hash(i, 4) * (20 + 48 * (1 - e)) - 3 + w * 0.5;
        q.globalAlpha = 0.34 + 0.4 * hash(i, 6);
        q.beginPath();
        q.ellipse(x, y, 3 + hash(i, 5) * 4.6, 1.4 + hash(i, 7) * 2, a + w * 0.06, 0, TAU);
        q.fill();
      }
      q.globalAlpha = 1;
      const f = (s.f ??= cv(240, 100, 1)).g;
      f.globalCompositeOperation = 'copy';
      f.filter = 'blur(1.1px)';
      f.drawImage(m, 0, 0);
      const L = s.L && s.L.width === SN.width ? s.L : (s.L = cv(W, H)),
        l = L.g;
      l.globalAlpha = 1;
      l.globalCompositeOperation = 'copy';
      l.drawImage(SN, 0, 0, W, H);
      l.globalCompositeOperation = 'destination-in';
      l.globalAlpha = clamp(s.pw * (0.93 + 0.07 * G.ch));
      l.drawImage(s.f, 0, 0, W, H);
      l.globalAlpha = 1;
      l.globalCompositeOperation = 'destination-over';
      l.drawImage(SK, 0, 0, W, H);
    }
    /* === стена с краской: рисунок копится на одном холсте === */
    if (!s.wall) {
      s.wall = cv(W, H);
      put(s.wall.g, base('alb'));
      G.drop('alb');
      s.buff = 0;
      s.key = null;
    }
    const w = s.wall.g,
      BU = [163, 154, 139];
    // закатка валиком: полосы с сухим краем
    const bands = [
        [cx - 34, W - ox * 2 > 0 ? x0 + tw + 20 : W, 120],
        [cx - 30, x0 + tw + 8, 284],
        [cx - 38, cx + cs + 34, 440],
      ],
      BL = G.layer('bands', W, 560, '', () => {}),
      roll = (u, i0, i1) => {
        if (!BL.r) {
          gfBands(BL, bands, BU);
          BL.r = 1;
        }
        for (let i = i0; i < i1; i++) {
          const n = 170,
            x = floor(i % n),
            k = floor(i / n),
            b = bands[k],
            st = (b[1] - b[0] + 40) / n,
            X = (k % 2 ? n - 1 - x : x) * st + b[0] - 20;
          w.save();
          w.beginPath();
          w.rect(X - 0.4, b[2] - 88, st + 0.8, k === 2 ? 190 : i >= n ? 176 : 172);
          w.clip();
          w.drawImage(BL.b[k], b[0] - 20, b[2] - 88, b[1] - b[0] + 40, 190);
          w.restore();
        }
      };
    const NB2 = 170 * 3;
    if (s.key !== key || s.px !== PX) {
      s.key = key;
      s.px = PX;
      s.i = 0;
      s.ti = 0;
      s.rl = 0;
      s.old = !!(G.pv && G.tc < 9);
      if (!s.old) {
        roll(0, 0, NB2);
        s.rl = NB2;
      }
      s.pl = gfPlan(tk, cs);
      s.tp = null;
      s.F = null;
    }
    let rx = null;
    if (s.rl < NB2) {
      const to = floor(NB2 * clamp((G.tc - 0.08) / 1.22));
      roll(0, s.rl, to);
      s.rl = to;
      const n = 170,
        i = min(NB2 - 1, to),
        b = bands[floor(i / n)],
        x = i % n;
      rx = [(floor(i / n) % 2 ? 1 - x / n : x / n) * (b[1] - b[0]) + b[0], b[2]];
    }
    let c1 = null,
      c2 = null;
    if (s.rl >= NB2) {
      // обложка: от крупных пятен к мелким
      if (s.pl) {
        const N = s.pl.length,
          to = floor(N * pow(clamp(seen / 5), 0.9));
        w.save();
        w.translate(cx, cy);
        for (; s.i < to; s.i++) {
          const z = s.pl[s.i];
          gfDab(w, z[0], z[1], z[2], z[3], z[4], z[5]);
        }
        w.restore();
        if (s.i > 0 && s.i < N) {
          const z = s.pl[s.i];
          c1 = [cx + z[0], cy + z[1], z[3]];
        }
        if (s.i >= N) s.pl = null;
      }
      // название: сначала заливка, потом контур, кисть баллона открывает готовый слой
      if (s.ti !== -1) {
        s.F ??= gfTitle(tk, tw, A, B);
        const F = s.F,
          R = 78,
          st = 34,
          row = F.rows,
          per = ceil(F.w / st),
          n1 = per * row,
          N = n1 * 2,
          to = floor(N * clamp((seen - 0.15) / 3.2));
        const T0 = (s.tmp ??= cv(R * 2, R * 2)),
          q = T0.g;
        for (; s.ti < to; s.ti++) {
          const L = s.ti < n1 ? F.fill : F.line,
            i = s.ti % n1,
            r = floor(i / per),
            x = (r % 2 ? per - 1 - (i % per) : i % per) * st + st / 2,
            y = (r + 0.5) * F.rh + sin(i * 1.35) * F.rh * 0.34;
          for (const yy of [y, y + (i % 2 ? -1 : 1) * F.rh * 0.33]) {
            q.globalCompositeOperation = 'copy';
            q.fillStyle = rg(q, R, R, R * 0.5, R, '#000', 'rgba(0,0,0,0)');
            q.fillRect(0, 0, R * 2, R * 2);
            q.globalCompositeOperation = 'source-in';
            q.drawImage(L, R - x, R - yy, L.w, L.h);
            w.drawImage(T0, x0 - 34 + x - R, 6 + yy - R, R * 2, R * 2);
          }
          c2 = [x0 - 34 + x, 6 + y, s.ti < n1 ? A : [24, 22, 28]];
        }
        if (s.ti >= N) {
          s.ti = -1;
          s.F = null;
        }
      }
    }
    put(g, s.wall);
    /* === живые потёки под картиной: спектр === */
    {
      const p = pix(tk, 48),
        n = 22,
        k = sm(3.2, 5, seen);
      if (k > 0 && !flip) {
        s.pk ??= new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const v = G.sp[floor((i * 23) / (n - 1))],
            x = cx + 12 + ((i + 0.5 + (hash(i, 3) - 0.5) * 0.5) * (cs - 24)) / n,
            c = mix(p.at(((x - cx) / cs) * 48, 46 - hash(i) * 3), [0, 0, 0], 0.08),
            ww = 5.4 + hash(i, 8) * 3.4,
            l = (12 + hash(i, 1) * 14 + v * 96) * k;
          s.pk[i] = max(l, s.pk[i] - G.dt * 16);
          gfDrip(g, x, cy + cs - 3, s.pk[i], ww * 0.8, c, 0.42);
          gfDrip(g, x, cy + cs - 3, l, ww, c, 0.96);
          g.fillStyle = 'rgba(255,255,255,.26)';
          g.fillRect(x - ww * 0.24, cy + cs + 4, 1.1, max(0, l - 12));
        }
      } else if (s.pk) s.pk.fill(0);
    }
    /* === строка песни: белый баллон === */
    let c3 = null;
    if (G.line && !flip) {
      const a = 1 - sm(G.lineD - 0.35, G.lineD, G.lineT),
        wr = clamp(G.lineT / max(0.7, min(2.6, G.lineD * 0.6))),
        L = G.layer('ly', tw + 40, 220, G.line, (q) => {
          q.translate(20, 28);
          const b = block(q, G.line, (S) => `700 ${S}px ${C}`, tw - 20, 166, 86, 0.84);
          L0.b = b;
          L0.m = b.lines.map((l) => q.measureText(l).width);
          const gl = (dx, dy, col, lw) =>
            b.lines.forEach((l, i) => {
              q.save();
              q.translate(0, b.lh * (i + 0.74));
              q.rotate(-0.012);
              q.fillStyle = q.strokeStyle = col;
              q.lineWidth = lw;
              q.lineJoin = 'round';
              T(q, l, dx, dy);
              if (lw) TS(q, l, dx, dy);
              q.restore();
            });
          q.filter = 'blur(7px)';
          gl(2, 4, 'rgba(24,16,14,.75)', 20);
          q.filter = `blur(${1.6 * PX}px)`;
          gl(0, 0, 'rgba(246,242,232,.5)', 7);
          q.filter = `blur(${0.5 * PX}px)`;
          gl(0, 0, rgb(WH), 2.6);
          q.filter = 'none';
        }),
        b = L0.b;
      if (!L.r) {
        gfRough(L, 1.1, 0.34);
        const q = L.g;
        b.lines.forEach((l, i) => {
          for (let k = 0; k < 3; k++)
            if (hash(l.length + k, i) < 0.6) gfDrip(q, L0.m[i] * hash(k, l.length + i), b.lh * (i + 0.72), 10 + hash(i, k + 3) * 34, 3, WH, 0.8);
        });
        L.r = 1;
      }
      const y0 = 376,
        tot = b.lines.reduce((v, l) => v + l.length, 0);
      let n = 0;
      b.lines.forEach((l, i) => {
        const m = L0.m[i],
          k = clamp((wr * tot) / l.length - n / l.length);
        n += l.length;
        if (k <= 0) return;
        const X = m * k + (k >= 1 ? 70 : 0),
          yy = b.lh * i;
        g.save();
        g.beginPath();
        g.rect(x0 - 20, y0 + yy + (i ? 28 : -20), X + 20, b.lh + (i === b.lines.length - 1 ? 90 : 0) + (i ? 0 : 48));
        g.clip();
        g.globalAlpha = a;
        put(g, L, x0 - 20, y0);
        g.restore();
        if (k < 1) c3 = [x0 + m * k, y0 + 28 + b.lh * (i + 0.5) + sin(m * k * 0.09) * b.s * 0.2];
      });
    }
    /* === кнопки трафаретом === */
    const by = 598;
    {
      const X = [
        ['shuf', 30, 23],
        ['prev', 132, 30],
        ['play', 252, 47],
        ['next', 372, 30],
        ['rep', 474, 23],
        ['like', 552, 23],
      ];
      for (const [n, d, r] of X) {
        const x = x0 + d,
          b = G.btn(n, x - r - 14, by - r - 12, r * 2 + 28, r * 2 + 24),
          o = G.on(n) && n !== 'play',
          nm = n === 'play' ? playIc(G) : n,
          Z = r * 2.2;
        const L = G.layer('b_' + n + nm + (o ? 1 : 0), Z * 2, Z * 2, n === 'play' || o ? key : '', (q) => {
          q.translate(Z, Z);
          const c = n === 'like' ? [206, 44, 52] : A;
          if (n === 'play') {
            for (let i = 0; i < 26; i++) {
              const a = i * 2.4,
                d2 = r * 0.62 * sqrt(i / 26);
              gfDab(q, cos(a) * d2, sin(a) * d2, r * 0.72, mix(A, B, hash(i) * 0.25), 0.85, 2);
            }
          } else
            for (let i = 0; i < 9; i++)
              gfDab(q, (hash(i, n.length) - 0.5) * r * 1.5, (hash(n.length, i) - 0.5) * r * 1.3, r * 1.15, o ? c : [26, 23, 27], o ? 0.42 : 0.34, 2);
          const dk = n === 'play' ? lum(A) > 0.62 : o && n !== 'like' && lum(A) > 0.62;
          q.fillStyle = dk ? '#1b181d' : rgb(WH);
          q.filter = `blur(${0.7 * PX}px)`;
          q.globalAlpha = 0.98;
          icon(q, nm, n === 'play' && nm === 'play' ? 3 : 0, 0, r * (n === 'play' ? 1.18 : 1.55));
          q.filter = 'none';
          q.globalCompositeOperation = 'destination-out';
          q.globalCompositeOperation = 'source-over';
        });
        if (!L.r) {
          gfRough(L, 1.1, 0.35);
          const q = L.g;
          if (n === 'play') for (let i = 0; i < 4; i++) gfDrip(q, (i - 1.4) * r * 0.42, r * 0.72, 10 + hash(i, 5) * 26, 4, mix(A, B, 0.2), 0.95);
          L.r = 1;
        }
        g.globalAlpha = 0.92;
        at(g, x, by, 0, 1 + b.h * 0.05 - b.p * 0.07, (q) => put(q, L, -Z, -Z));
        if (b.h > 0.02) {
          g.globalAlpha = b.h * 0.5;
          gfRing(g, G, x, by, r * 1.42, WH);
        }
        g.globalAlpha = 1;
      }
    }
    /* === громкость: трафаретные рёбра === */
    {
      const vw = 150,
        vx = min(x0 + tw - vw - 8, x0 + 640),
        v = G.bar('vol', vx - 10, by - 32, vw + 20, 60, (x) => (x - vx) / vw);
      if (vx > x0 + 590)
        for (let i = 0; i < 10; i++) {
          const o = G.vol * 10 > i + 0.05,
            h = 9 + i * 3.4,
            x = vx + i * 15;
          put(
            g,
            G.layer('v' + i + (o ? 1 : 0), 30, 64, o ? key : '', (q) => {
              gfDab(q, 13, 34, 17, [26, 23, 27], 0.4, 1);
              q.filter = `blur(${0.6 * PX}px)`;
              q.fillStyle = o ? rgb(mix(B, A, i / 9)) : 'rgba(246,242,232,.3)';
              q.fillRect(8, 50 - h, 9, h);
              q.filter = 'none';
            }),
            x - 6,
            by - 34,
          );
        }
    }
    /* === перемотка: линия из баллона === */
    const px = cx - 4,
      pw = x0 + tw - px,
      py = 672;
    G.bar('seek', px - 12, py - 24, pw + 24, 48, (x) => (x - px) / pw);
    const sl = G.layer('sl', pw + 60, 110, key, (q) => {
        q.translate(30, 40);
        for (let x = 0; x <= pw; x += 7) {
          const c = mix(B, A, x / pw);
          gfDab(q, x, vn(x * 0.012) * 5 - 2.5, 17, c, 0.5, x % 21 ? 0 : 2);
        }
        q.filter = `blur(${1.2 * PX}px)`;
        for (let x = 0; x <= pw; x += 4) {
          q.fillStyle = rgb(mix(B, A, x / pw));
          circ(q, x, vn(x * 0.012) * 5 - 2.5, 6.2 + vn(x * 0.05, 4) * 1.6);
          q.fill();
        }
        q.filter = 'none';
      }),
      X = px + pw * G.p;
    if (!sl.r) {
      gfRough(sl, 1.5, 0.3);
      for (let i = 0; i < pw / 44; i++) {
        const x = (i + hash(i, 2)) * 44;
        if (hash(i, 7) < 0.72) gfDrip(sl.g, x, 3, 14 + pow(hash(i, 9), 2) * 42, 3 + hash(i) * 2, mix(B, A, x / pw), 0.95);
      }
      sl.r = 1;
    }
    put(
      g,
      G.layer('sl0', pw + 60, 80, '', (q) => {
        q.translate(30, 40);
        for (let x = 0; x <= pw; x += 8) gfDab(q, x, vn(x * 0.012) * 5 - 2.5, 15, [28, 24, 27], 0.32, x % 24 ? 0 : 1);
      }),
      px - 30,
      py - 40,
    );
    g.save();
    g.beginPath();
    g.rect(px - 30, py - 60, X - px + 30 + 3, 140);
    g.clip();
    put(g, sl, px - 30, py - 40);
    g.restore();
    {
      const tx = (t, x, al) =>
        put(
          g,
          G.layer('t' + al + t, 90, 50, '', (q) => {
            q.font = `700 38px ${C}`;
            q.fillStyle = rgb(WH);
            q.strokeStyle = 'rgba(28,20,18,.55)';
            q.lineWidth = 7;
            q.lineJoin = 'round';
            const p = al === 'right' ? 86 : 4;
            q.filter = 'blur(2px)';
            TS(q, t, p, 36, al);
            q.filter = 'none';
            T(q, t, p, 36, al);
            T(q, t, p + 0.8, 36, al);
          }),
          al === 'right' ? x - 86 : x - 4,
          py - 56,
        );
      G.dropLike('tleft', 'tleft' + fmt(G.time));
      tx(fmt(G.time), px, 'left');
      tx(fmt(tk.dur), px + pw, 'right');
    }
    /* === швы без краски, потом свет === */
    g.globalAlpha = 0.6;
    put(g, base('cav'));
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'multiply';
    put(g, s.L);
    g.globalCompositeOperation = 'source-over';
    if (GF.props) {
      const p = base('props'),
        y = 630;
      g.globalAlpha = 0.72 + 0.28 * s.pw;
      const j = G.kick * 1.4;
      g.drawImage(p, 0, y * PX, p.width, p.height - y * PX, 0, y - j * 0.5, W, H - y);
      g.globalAlpha = 1;
    }
    /* === баллоны и валик в воздухе === */
    const can = (id, q) => {
      const t = (s['c' + id] ??= { a: 0, x: 0, y: 0, c: WH });
      if (q) {
        if (t.a < 0.02) {
          t.x = q[0] + 40;
          t.y = q[1] + 60;
        }
        const k = 1 - pow(0.0000003, G.dt);
        t.x = lerp(t.x, q[0], k);
        t.y = lerp(t.y, q[1], k);
        if (q[2]) t.c = q[2];
      }
      t.a = lerp(t.a, q ? 1 : 0, 1 - pow(q ? 0.0004 : 0.004, G.dt));
      if (t.a < 0.02 || !GF.can) return;
      const c = t.c.map((v) => round(v / 12) * 12),
        L = G.layer('can' + id, 360, 280, c.join(), (z) => {
          z.imageSmoothingQuality = 'high';
          z.drawImage(GF.can, 0, 0, 360, 280);
          const m = cv(360, 280),
            y = m.g;
          y.fillStyle = rgb(c);
          y.fillRect(0, 0, 360, 280);
          y.globalCompositeOperation = 'multiply';
          y.drawImage(GF.tint, 0, 0, 360, 280);
          y.globalCompositeOperation = 'destination-in';
          y.drawImage(GF.tint, 0, 0, 360, 280);
          z.drawImage(m, 0, 0, 360, 280);
        });
      // облако краски у сопла
      if (q && q[3] !== 0) {
        g.save();
        for (let i = 0; i < 5; i++) gfDab(g, t.x + (hash(i, s.fr) - 0.5) * 26, t.y + (hash(s.fr, i) - 0.5) * 22, 18 + hash(i, s.fr + 3) * 16, c, 0.1 * t.a, 1);
        g.restore();
      }
      const sh = on ? sin(G.t * 31 + id) * 0.7 : 0,
        d = (1 - t.a) * 46;
      g.globalAlpha = clamp(t.a * 1.3);
      put(g, L, t.x - 97 + sh + d * 0.6, t.y - 46 + d);
      g.globalAlpha = 1;
    };
    can(0, [X, py, mix(B, A, G.p), on ? 1 : 0]);
    can(1, c1);
    can(2, c2);
    can(3, c3 ? [c3[0], c3[1], WH] : null);
    if (rx && GF.roll) {
      g.save();
      g.imageSmoothingQuality = 'high';
      g.drawImage(GF.roll, rx[0] - 90, rx[1] - 140 + sin(G.t * 50), 440, 360);
      g.restore();
    }
  },
};
const L0 = {};
/** Кольцо из баллона вокруг кнопки под мышью. */
function gfRing(g, G, x, y, r, c) {
  put(
    g,
    G.layer('ring' + round(r), r * 3, r * 3, '', (q) => {
      q.translate(r * 1.5, r * 1.5);
      for (let i = 0; i < 54; i++) {
        const a = (i / 54) * TAU * 1.06 - 1.9,
          k = r * (1 + 0.02 * sin(a * 3));
        gfDab(q, cos(a) * k, sin(a) * k * 0.96, 6.5, c, 0.55, i % 4 ? 0 : 1);
      }
    }),
    x - r * 1.5,
    y - r * 1.5,
  );
}
/** План картины: касания баллона [x,y,радиус,цвет,плотность,брызги] от фона к мелочам. */
function gfPlan(tk, cs) {
  const n = 218,
    p = pix(tk, n),
    e = edges(tk, n),
    r = rng(strHash(tk.id) + 5),
    k = n / cs,
    out = [];
  const pass = (st, R, a, ok, j, sp, pad) => {
    let row = 0;
    for (let y = st / 2 - pad; y < cs + pad; y += st, row++) {
      const l = [];
      for (let x = st / 2 - pad; x < cs + pad; x += st) {
        const X = x + r.r(-st, st) * 0.45,
          Y = y + r.r(-st, st) * 0.45,
          i = clamp(floor(Y * k), 0, n - 1) * n + clamp(floor(X * k), 0, n - 1);
        if (!ok(e.m[i], X, Y)) continue;
        let c = p.at(X * k, Y * k);
        const [h, s, L] = toHsl(c);
        c = hsl(h + r.r(-j, j), min(1, s * 1.18), clamp(L + r.r(-0.02, 0.02), 0.05, 0.95));
        l.push([X, Y, R * r.r(0.85, 1.2), c, a, r() < sp ? 2 : 0]);
      }
      if (row % 2) l.reverse();
      out.push(...l);
    }
  };
  const inn = (m, X, Y) => X > 1 && Y > 1 && X < cs - 1 && Y < cs - 1;
  pass(30, 44, 0.62, () => 1, 5, 0.5, 10);
  pass(14, 17, 0.62, (m, X, Y) => X > -3 && Y > -3 && X < cs + 3 && Y < cs + 3, 6, 0.1, 0);
  pass(6.6, 7.6, 0.78, inn, 4, 0.015, 0);
  pass(3.8, 3.7, 0.8, (m, X, Y) => m > 0.1 && inn(m, X, Y), 2, 0, 0);
  pass(2.5, 2.3, 0.8, (m, X, Y) => m > 0.24 && inn(m, X, Y), 0, 0, 0);
  return out;
}
/** Название куском: слой заливки и слой контура, у каждой буквы свой наклон и нахлёст. */
function gfTitle(tk, tw, A, B) {
  const w = tw + 68,
    h = 400,
    D = '"Glow Dela",sans-serif',
    C = '"Glow Caveat",cursive',
    F = cv(w, h),
    L = cv(w, h),
    q = F.g,
    z = L.g,
    r = rng(strHash(tk.title + tk.artist)),
    f = (S) => `400 ${S}px ${D}`,
    WH = '#f6f2e8',
    DK = '#17151b',
    hi = tone(A, 0.84, 0.95),
    dp = tone(B, 0.3, 0.8),
    hA = toHsl(A),
    dA = hsl(hA[0] + (hA[0] > 200 ? 22 : -20), min(1, hA[1] * 1.1), max(0.3, hA[2] * 0.72));
  q.font = f(100);
  const b = block(q, tk.title.toUpperCase(), f, tw - 70, 232, 176, 0.94);
  q.font = z.font = f(b.s);
  const X0 = 52,
    Y0 = 42,
    ps = [];
  b.lines.forEach((l, li) => {
    let x = X0 + r.r(0, 16);
    const y = Y0 + b.lh * (li + 0.84);
    [...l].forEach((c, i, a) => {
      const m = q.measureText(c).width,
        ed = i === 0 || i === a.length - 1 ? 1.1 : 1;
      ps.push({
        c,
        x: x + m / 2,
        y: y + sin(i * 1.9 + li * 2) * b.s * 0.035 + (ed > 1 ? b.s * 0.03 : 0),
        a: sin(i * 2.3 + li) * 0.075,
        kx: 0.99 + r() * 0.07,
        ky: ed * (0.98 + r() * 0.09),
        sk: -0.06 + r() * 0.1,
      });
      x += m * (c === ' ' ? 0.8 : 0.9);
    });
  });
  const each = (g, fn, L = ps) =>
    L.forEach((o, i) => {
      if (o.c === ' ') return;
      g.save();
      g.translate(o.x, o.y);
      g.rotate(o.a);
      g.transform(o.kx, 0, o.sk, o.ky, 0, 0);
      fn(g, o, i);
      g.restore();
    });
  q.lineJoin = z.lineJoin = 'round';
  // облако
  const xw = max(...ps.map((o) => o.x)),
    yb = Y0 + b.lh * b.lines.length;
  for (let i = 0; i < 110; i++) {
    const o = ps[floor(r() * ps.length)];
    gfDab(q, o.x + r.r(-40, 40), o.y - b.s * 0.36 + r.r(-46, 58), r.r(30, 62), i % 3 ? mix(B, [255, 255, 255], 0.12) : mix(B, [20, 18, 30], 0.35), 0.3, 4);
  }
  for (let i = 0; i < 9; i++) {
    const a = r() * TAU,
      o = ps[floor(r() * ps.length)];
    circ(q, o.x + cos(a) * 70, o.y - b.s * 0.4 + sin(a) * b.s * 0.8, r.r(3, 9));
    q.fillStyle = rgb(mix(A, [255, 255, 255], 0.3), 0.85);
    q.fill();
  }
  // заливка: мягкие переходы баллоном внутри буквы
  each(q, (g, o, i) => {
    const t = cv(b.s * 1.7, b.s * 1.7),
      y = t.g,
      U = b.s * 0.85;
    y.translate(U, b.s * 1.25);
    y.font = f(b.s);
    y.fillStyle = rgb(A);
    T(y, o.c, 0, 0, 'center');
    y.lineWidth = 5;
    y.strokeStyle = rgb(A);
    TS(y, o.c, 0, 0, 'center');
    y.globalCompositeOperation = 'source-atop';
    y.fillStyle = lg(y, 0, -b.s * 0.76, 0, b.s * 0.05, rgb(hi), [0.3, rgb(mix(A, hi, 0.25))], [0.62, rgb(A)], rgb(dA));
    y.fillRect(-U, -b.s * 1.2, U * 2, b.s * 1.6);
    for (let k = 0; k < 13; k++) gfDab(y, r.r(-0.5, 0.5) * b.s, -r.r(-0.05, 0.8) * b.s, b.s * r.r(0.1, 0.26), k % 3 === 0 ? hi : k % 3 === 1 ? dA : A, 0.32, 5);
    y.globalAlpha = 0.5;
    y.fillStyle = rgb(hi);
    for (let k = 0; k < 4; k++) {
      circ(y, r.r(-0.4, 0.4) * b.s, -r.r(0.05, 0.65) * b.s, r.r(0.02, 0.05) * b.s);
      y.fill();
    }
    g.drawImage(t, -U, -b.s * 1.25, t.w, t.h);
  });
  // контур: внешняя светлая линия, глубина, тёмный контур каждой буквы поверх соседней
  const dX = b.s * 0.085,
    dY = b.s * 0.095,
    n = 8,
    ext = (g, st) => {
      for (let d = n; d >= 0; d--)
        each(g, (g, o) => {
          TS(g, o.c, (dX * d) / n, (dY * d) / n, 'center');
        });
    };
  z.strokeStyle = WH;
  z.lineWidth = b.s * 0.21;
  ext(z);
  z.globalCompositeOperation = 'destination-out';
  z.lineWidth = b.s * 0.155;
  ext(z);
  each(z, (g, o) => T(g, o.c, 0, 0, 'center'));
  z.globalCompositeOperation = 'source-over';
  z.strokeStyle = DK;
  z.lineWidth = b.s * 0.085;
  ext(z);
  z.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 40; i++) {
    const o = ps[floor(r() * ps.length)];
    gfDab(z, o.x + r.r(-40, 60), o.y + r.r(-10, 14), r.r(12, 26), dp, 0.3, 2);
  }
  z.globalCompositeOperation = 'source-over';
  z.fillStyle = '#000';
  each(z, (g, o) => {
    g.lineWidth = b.s * 0.075;
    g.globalCompositeOperation = 'destination-out';
    TS(g, o.c, 0, 0, 'center');
    T(g, o.c, 0, 0, 'center');
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = DK;
    g.lineWidth = b.s * 0.058;
    g.save();
    TS(g, o.c, 0, 0, 'center');
    g.restore();
    g.globalCompositeOperation = 'destination-out';
    g.save();
    g.scale(0.955, 0.955);
    g.translate(0, -b.s * 0.012);
    g.globalAlpha = 1;
    T(g, o.c, 0, 0, 'center');
    g.restore();
    g.globalCompositeOperation = 'source-over';
  });
  // блики: штрих по левому верху и звёздочки
  z.lineCap = 'round';
  each(z, (g, o, i) => {
    g.strokeStyle = WH;
    g.globalAlpha = 0.9;
    g.lineWidth = b.s * 0.028;
    const m = o.w || 0;
    g.save();
    g.beginPath();
    g.rect(-b.s, -b.s * 0.7, b.s * 2, b.s * 0.17);
    g.clip();
    g.beginPath();
    g.restore();
    if (i % 3 === 1) {
      const x = b.s * 0.22,
        y = -b.s * 0.62,
        R = b.s * 0.12;
      g.fillStyle = WH;
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + 0.1,
          q = k % 2 ? R * 0.16 : R * (k % 4 ? 0.7 : 1.25);
        g.lineTo(x + cos(a) * q, y + sin(a) * q);
      }
      g.fill();
    }
  });
  // подпись исполнителя
  const Y = yb + 58,
    nm = ((z.font = `700 60px ${C}`), clip(z, tk.artist, tw - 220)),
    m = z.measureText(nm).width;
  z.save();
  z.translate(66, Y);
  z.rotate(-0.035);
  z.filter = 'blur(5px)';
  z.fillStyle = z.strokeStyle = 'rgba(24,18,20,.55)';
  z.lineWidth = 14;
  TS(z, nm, 1, 3);
  z.filter = 'none';
  z.fillStyle = z.strokeStyle = WH;
  z.lineWidth = 2.4;
  T(z, nm, 0, 0);
  TS(z, nm, 0, 0);
  z.lineWidth = 5;
  z.beginPath();
  z.moveTo(-6, 16);
  z.quadraticCurveTo(m * 0.5, 2, m + 34, 10);
  z.quadraticCurveTo(m * 0.6, 14, m * 0.42, 26);
  z.stroke();
  z.restore();
  z.font = `400 17px ${D}`;
  z.fillStyle = 'rgba(28,24,28,.78)';
  T(z, clip(z, tk.sub.toUpperCase(), tw - m - 170), m + 118, Y - 6);
  for (const k of [F, L]) {
    const c = cv(w, h);
    c.g.filter = `blur(${0.55 * PX}px)`;
    c.g.drawImage(k, 0, 0, w, h);
    k.g.save();
    k.g.setTransform(1, 0, 0, 1, 0, 0);
    k.g.globalCompositeOperation = 'copy';
    k.g.filter = 'none';
    k.g.drawImage(c, 0, 0);
    k.g.restore();
    k.g.globalCompositeOperation = 'source-over';
    gfRough(k, 1.5, 0.32);
  }
  ps.forEach((o, i) => {
    if (o.c !== ' ' && r() < 0.6) gfDrip(z, o.x + r.r(-0.25, 0.3) * b.s, o.y + b.s * 0.1, r.r(14, 54), r.r(3, 5), r() < 0.5 ? hex(DK) : mix(A, B, 0.5), 0.95);
  });
  return { fill: F, line: L, w, rows: max(2, round((yb + 90) / 88)), rh: (yb + 90) / max(2, round((yb + 90) / 88)) };
}

/** Закраска валиком: три широкие полосы с продольными пропусками и сухими краями. */
function gfBands(BL, bands, c) {
  const N = noise();
  BL.b = bands.map((b, k) => {
    const w = b[1] - b[0] + 40,
      h = 190,
      t = cv(w, h, 1),
      d = t.g.createImageData(t.width, t.height),
      D = d.data;
    for (let y = 0; y < t.height; y++)
      for (let x = 0; x < t.width; x++) {
        const L = N[(((y * 3 + k * 50) & 255) << 8) | ((x >> 3) & 255)],
          f = N[((y & 255) << 8) | ((x * 2 + k * 70) & 255)],
          big = N[((((y >> 2) + k * 40) & 255) << 8) | ((x >> 2) & 255)],
          ey = min(y - 2, h - 16 - y),
          ex = min(x - 8, t.width - 8 - x) + (L - 0.5) * 70,
          e = min(clamp(ey / 9 + (f - 0.5) * 1.4), clamp(ex / 12 + (f - 0.5) * 1.5)),
          a = e * clamp(1.5 - (L * 0.55 + f * 0.45 - 0.38) * 3.4 - (big - 0.5) * 0.8, 0.12, 0.95),
          i = (y * t.width + x) * 4,
          v = (L - 0.5) * 34 + (big - 0.5) * 26;
        D[i] = c[0] + v;
        D[i + 1] = c[1] + v;
        D[i + 2] = c[2] + v * 0.95;
        D[i + 3] = a * 255;
      }
    t.g.putImageData(d, 0, 0);
    return t;
  });
}
