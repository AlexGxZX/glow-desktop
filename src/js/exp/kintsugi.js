import { TAU, sin, cos, min, max, floor, round, PI, hypot, atan2, pow, ceil, clamp, lerp, sm, mod, eo, eio, rng, hash, strHash, fmt, PX, cv, put, poly, circ, rg, at, block, clip, T, strokes, icon, playIc, noise } from './kit.js';
import { t as say } from '../i18n.js';

/* 13 — Кинцуги. Стол, тарелка с трещинами, чаши и золото посчитаны в Blender; обложка ложится росписью под глазурь.
   Рисунок трещин один и тот же (shards с постоянным зерном): по нему построена и тарелка, и золотые швы. */
const KN = {};
const knLoad = () =>
  (KN.p ??= Promise.all(
    ['base', 'gold', 'tab', 'spec', 'leaf'].map(async (n) => {
      const i = new Image();
      i.src = 'img/kn_' + n + '.webp';
      await i.decode();
      KN[n] = i;
    }),
  ));
export default {
  id: 'kintsugi',
  fonts: ['500 40px "Glow Cormorant"', '600 40px "Glow Cormorant"', 'italic 400 40px "Glow Cormorant"'],
  load: knLoad,
  free() {
    for (const k in KN) delete KN[k];
  },
  make() {
    return { d: [] };
  },
  draw(g, G, s) {
    const { W, H, tk } = G,
      c = W / 2,
      R = 372,
      cx = c - 336,
      cy = 438,
      Fs = '"Glow Cormorant",serif',
      key = tk.id + (tk.rev || 0),
      on = G.playing,
      k0 = min(1, W / 1540),
      tx = (x) => c + (x - c) * k0,
      ty = (y) => 450 + (y - 450) * k0,
      Q = 420;
    g.save();
    g.translate(c, 450);
    g.scale(k0, k0);
    g.translate(-c, -450);
    const bg = (n) =>
        G.layer(n, 2160, 1100, KN[n] ? 1 : 0, (q) => {
          if (!KN[n]) {
            q.fillStyle = '#2b1b12';
            q.fillRect(0, 0, 2160, 1100);
            return;
          }
          q.imageSmoothingQuality = 'high';
          q.drawImage(KN[n], 0, 0, 2160, 1100);
        }),
      bx = c - 1080,
      by0 = -100;
    put(g, bg('base'), bx, by0);
    const sh = (s.sh ??= shards({ id: 'k4', title: '' }, R));
    /* === тарелка с росписью: рисунок умножается на белую глазурь, сверху отражение окна === */
    const plate = (n, t) =>
      G.layer(n, Q * 2, Q * 2, t.id + (t.rev || 0), (q) => {
        q.drawImage(bg('base'), 0, 0, bg('base').width, bg('base').height, -(cx - Q - bx), -(cy - Q - by0), 2160, 1100);
        const m = G.layer('pm', Q * 2, Q * 2, t.id + (t.rev || 0), (z) => knPaint(z, t, Q));
        q.globalCompositeOperation = 'multiply';
        put(q, m);
        if (KN.spec) {
          const u = cv(Q * 2, Q * 2),
            z = u.g;
          z.drawImage(KN.spec, 0, 0, Q * 2, Q * 2);
          z.globalCompositeOperation = 'destination-in';
          z.fillStyle = rg(z, Q, Q, 290, 322, '#000', 'rgba(0,0,0,0)');
          z.fillRect(0, 0, Q * 2, Q * 2);
          q.globalCompositeOperation = 'lighter';
          q.globalAlpha = 0.8;
          put(q, u);
          q.globalAlpha = 1;
        }
        q.globalCompositeOperation = 'source-over';
        G.drop('pm');
      });
    if (s.k !== key) {
      s.pk = G.pv && G.tc < 1 ? s.k : null;
      s.k = key;
      s.gi = 0;
      s.mk = null;
    }
    const pl = plate('pl' + (s.f1 = s.f1 || 0), tk),
      tcA = G.tc < 4 && G.pv ? G.tc : 9;
    const shard = (e, L, x, y, a, z, al) => {
      g.save();
      g.globalAlpha = al;
      g.translate(x, y);
      g.rotate(a);
      const S = 1 + z * 0.0011;
      // тень уходит вниз-вправо тем дальше, чем выше поднят осколок
      g.save();
      g.rotate(-a);
      g.translate(5 + z * 0.5, 6 + z * 0.42);
      g.rotate(a);
      g.scale(S, S);
      g.translate(-e.c[0], -e.c[1]);
      shardPath(g, e.p);
      g.fillStyle = `rgba(12,5,2,${0.62 - min(0.34, z * 0.003)})`;
      g.filter = z > 4 ? `blur(${min(7, z * 0.06) * PX}px)` : 'none';
      g.fill();
      g.filter = 'none';
      g.restore();
      g.scale(S, S);
      g.translate(-e.c[0], -e.c[1]);
      // черепок на сломе: светлая глина
      g.save();
      g.translate(2.2 * cos(-a + 0.8), 2.6 * sin(-a + 0.9) + 1.4);
      shardPath(g, e.p);
      g.fillStyle = '#8d7358';
      g.fill();
      g.restore();
      g.save();
      shardPath(g, e.p);
      g.clip();
      put(g, L, -Q, -Q);
      g.restore();
      shardPath(g, e.p);
      g.strokeStyle = 'rgba(255,236,205,.35)';
      g.lineWidth = 0.9;
      g.stroke();
      g.restore();
    };
    let whole = 1;
    if (tcA < 2.5) {
      whole = 0;
      if (KN.tab) g.drawImage(KN.tab, cx - Q, cy - Q, Q * 2, Q * 2);
      const t = G.tc,
        o = plate('plo', G.pv);
      if (t < 1)
        for (const e of sh.cells) {
          const u = eo(t / 0.95),
            z = 130 * sin(min(1, t / 0.95) * PI * 0.6);
          shard(e, o, cx + e.c[0] * (1 + u * 1.15), cy + e.c[1] * (1 + u * 1.15), e.rot * u * 2, z, 1 - sm(0.62, 0.98, t));
        }
      const t2 = clamp((t - 0.55) / 1.85);
      if (t2 > 0)
        for (const e of sh.cells) {
          const u = eio(clamp(t2 * 1.55 - e.o * 0.55)),
            w = 1 - u;
          if (u <= 0) continue;
          shard(e, pl, cx + e.c[0] * (1 + w * 1.25), cy + e.c[1] * (1 + w * 1.25), e.rot * w * 2.4, w * 120, min(1, u * 3));
        }
    } else {
      G.drop('plo');
      put(g, pl, cx - Q, cy - Q);
    }
    /* === золото: готовые швы открываются маской, пока течёт === */
    const gd = (dx, dy) => {
      const L = bg('gold');
      g.drawImage(L, 0, 0, L.width, L.height, bx + (dx || 0), by0 + (dy || 0), 2160, 1100);
    };
    if (KN.gold) {
      if (whole) {
        const f = G.p * sh.len;
        let tips = [];
        if (!s.mk || s.gp !== PX || f < s.gf - 1) {
          s.mk = cv(Q * 2, Q * 2);
          s.mk.g.translate(Q, Q);
          s.mk.g.lineCap = s.mk.g.lineJoin = 'round';
          s.gi = 0;
          s.gp = PX;
          s.gc = null;
        }
        const m = s.mk.g,
          dr = (e, a) => {
            const n = max(1, ceil((e.p.length - 1) * a));
            poly(m, e.p.slice(0, n + 1), 0);
            m.strokeStyle = '#000';
            m.lineWidth = e.w * 2 + 9;
            m.stroke();
          };
        let ch = s.gf === undefined || !s.gc;
        s.gf = f;
        while (s.gi < sh.ed.length && sh.ed[s.gi].b <= f) {
          dr(sh.ed[s.gi++], 1);
          ch = 1;
        }
        for (let i = s.gi; i < sh.ed.length; i++) {
          const e = sh.ed[i];
          if (e.a > f) continue;
          const a = clamp((f - e.a) / (e.b - e.a)),
            n = (e.p.length - 1) * a,
            j = floor(n),
            A = e.p[j],
            B = e.p[min(j + 1, e.p.length - 1)];
          if (e.q !== j) {
            e.q = j;
            dr(e, a);
            ch = 1;
          }
          tips.push([lerp(A[0], B[0], n - j), lerp(A[1], B[1], n - j), e.w]);
        }
        if (ch) {
          const z = (s.gc ??= cv(Q * 2, Q * 2)).g,
            L = bg('gold');
          z.globalCompositeOperation = 'copy';
          z.drawImage(L, 0, 0, L.width, L.height, -(cx - Q - bx), -(cy - Q - by0), 2160, 1100);
          z.globalCompositeOperation = 'destination-in';
          put(z, s.mk);
        }
        put(g, s.gc, cx - Q, cy - Q);
        // золото отзывается на удар волной от места скола
        if (G.kick > 0.05 || G.ch > 0.3) {
          g.save();
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = clamp(G.kick * 0.55 + G.ch * 0.14);
          const r = (1 - G.kick) * R * 1.7,
            x = cx + sh.o[0],
            y = cy + sh.o[1];
          g.beginPath();
          g.arc(x, y, r + 90, 0, TAU);
          g.arc(x, y, max(0, r - 90), 0, TAU, true);
          g.clip('evenodd');
          put(g, s.gc, cx - Q, cy - Q);
          g.restore();
        }
        // капля лака на конце шва
        for (const [x, y, w] of tips) {
          const X = cx + x,
            Y = cy + y,
            r = w * 0.72 + 1.4 + G.bass * 1.6;
          g.fillStyle = 'rgba(30,12,2,.5)';
          circ(g, X + 1.8, Y + 2.4, r * 1.05);
          g.fill();
          g.fillStyle = rg(g, X - r * 0.3, Y - r * 0.35, 0, r * 1.15, '#fff6d2', '#f7c95e', [0.62, '#c07f24'], '#6b3c0c');
          circ(g, X, Y, r);
          g.fill();
          g.save();
          g.globalCompositeOperation = 'lighter';
          g.fillStyle = rg(g, X, Y, 0, 26, 'rgba(255,190,80,.30)', 'rgba(255,170,60,0)');
          g.fillRect(X - 26, Y - 26, 52, 52);
          g.restore();
          if (on && Math.random() < 0.14 + G.kick * 0.5)
            s.d.push({
              x: X,
              y: Y,
              vx: (Math.random() - 0.5) * 34,
              vy: -12 - Math.random() * 36,
              t: 0,
              l: 1 + Math.random() * 1.6,
              r: 0.5 + Math.random() * 1.1,
            });
        }
      }
      // перемотка: золотая проволока в столешнице
      const rr2 = R + 24,
        ea = -PI / 2 + G.p * TAU,
        rk = G.bar(
          'seek',
          tx(cx - R - 60),
          ty(cy - R - 60),
          (R * 2 + 120) * k0,
          (R * 2 + 120) * k0,
          (x, y) => mod(atan2(y - ty(cy), x - tx(cx)) + PI / 2, TAU) / TAU,
        );
      g.save();
      g.beginPath();
      g.arc(cx, cy, rr2 + 12, -PI / 2, ea);
      g.arc(cx, cy, rr2 - 7, ea, -PI / 2, true);
      g.closePath();
      g.clip();
      gd();
      g.restore();
      knBead(g, cx + cos(ea) * rr2, cy + sin(ea) * rr2, 7.5 + rk.h * 2.5 + G.kick * 0.8);
    }
    /* === заголовок сусальным золотом === */
    const x0 = c + 150,
      tw = 590,
      foil = (q, w, h) => {
        q.globalCompositeOperation = 'source-in';
        if (KN.leaf) {
          q.imageSmoothingQuality = 'high';
          q.drawImage(KN.leaf, 0, 0, max(w, 760), max(w, 760) * 0.487);
          if (h > max(w, 760) * 0.487) q.drawImage(KN.leaf, 0, max(w, 760) * 0.48, max(w, 760), max(w, 760) * 0.487);
        } else {
          q.fillStyle = '#e2ac49';
          q.fillRect(0, 0, w, h);
        }
        q.globalCompositeOperation = 'source-over';
      };
    const leafText = (q, w, h, fn) => {
      const a = cv(w, h),
        b = cv(w, h);
      a.g.fillStyle = '#000';
      fn(a.g);
      put(b.g, a);
      const m = cv(w, h);
      put(m.g, a);
      foil(m.g, w, h);
      // фольга лежит на лаке: снизу тень, сверху тонкая светлая кромка
      q.save();
      q.filter = `blur(${1.6 * PX}px)`;
      q.globalAlpha = 0.85;
      q.drawImage(a, 2.2, 2.8, w, h);
      q.restore();
      put(q, m);
      const e = cv(w, h),
        z = e.g;
      put(z, a);
      z.globalCompositeOperation = 'destination-out';
      z.drawImage(a, 0.9, 1.1, w, h);
      z.globalCompositeOperation = 'source-in';
      z.fillStyle = 'rgba(255,244,205,.75)';
      z.fillRect(0, 0, w, h);
      put(q, e);
    };
    put(
      g,
      G.layer('ttl', tw + 30, 330, key + tk.title, (q, w, h) => {
        leafText(q, w, h, (z) => {
          const b = block(z, tk.title, (S) => `600 ${S}px ${Fs}`, tw, 196, 108, 0.92);
          b.lines.forEach((l, i) => T(z, l, 4, b.lh * (i + 0.8)));
          z.b = b;
          q.bh = b.h;
        });
        q.fillStyle = 'rgba(16,7,3,.7)';
        q.font = `500 40px ${Fs}`;
        const Y = q.bh + 50;
        T(q, clip(q, tk.artist, tw), 6.4, Y + 1.8);
        q.fillStyle = '#f3e6cf';
        T(q, clip(q, tk.artist, tw), 5, Y);
        q.font = `italic 400 28px ${Fs}`;
        q.fillStyle = 'rgba(243,230,207,.74)';
        T(q, clip(q, tk.sub, tw), 5, Y + 40);
      }),
      x0,
      126,
    );
    /* === строка песни: сначала след кисти, потом золото === */
    const la = G.line ? min(1, G.lineT * 2.4) * (1 - sm(G.lineD - 0.35, G.lineD, G.lineT)) : 0;
    if (la > 0.01) {
      let info;
      const mk = (gold) =>
        G.layer(gold ? 'lyg' : 'lyw', tw + 30, 170, G.line, (q, w, h) => {
          const b = block(q, G.line, (S) => `500 ${S}px ${Fs}`, tw, 150, 50, 1.1),
            dr = (z) => {
              z.font = `500 ${b.s}px ${Fs}`;
              b.lines.forEach((l, i) => T(z, l, 5, b.lh * (i + 0.8)));
            };
          if (gold) leafText(q, w, h, dr);
          else {
            q.fillStyle = 'rgba(14,6,2,.6)';
            q.save();
            q.translate(1.4, 1.8);
            dr(q);
            q.restore();
            q.fillStyle = 'rgba(240,226,204,.62)';
            dr(q);
          }
          s.lb = { lh: b.lh, m: b.lines.map((l) => q.measureText(l).width), n: b.lines.map((l) => l.length) };
        });
      const A = mk(0),
        B = mk(1),
        b = s.lb,
        tot = b.n.reduce((a, v) => a + v, 0),
        pr = clamp(G.lineT / max(0.5, min(G.lineD, 4.6) * 0.78)) * tot;
      g.globalAlpha = la;
      put(g, A, x0, 440);
      let n = 0;
      b.m.forEach((m, i) => {
        const u = clamp((pr - n) / b.n[i]);
        n += b.n[i];
        if (u <= 0) return;
        g.save();
        g.beginPath();
        g.rect(x0 - 4, 440 + b.lh * i, m * u + 9, b.lh * 1.08);
        g.clip();
        put(g, B, x0, 440);
        g.restore();
      });
      g.globalAlpha = 1;
    }
    /* === чаши-кнопки: сами чаши стоят на столе, здесь только знак на дне и свет === */
    for (const [n, X, r, d] of [
      ['shuf', 172, 38, 0],
      ['prev', 272, 48, 0.1],
      ['play', 392, 62, 0],
      ['next', 512, 48, 0.1],
      ['rep', 610, 38, 0],
      ['like', 698, 36, 0],
    ]) {
      const x = c + X,
        y = 705,
        b = G.btn(n, tx(x - r - 5), ty(y - r - 5), (r * 2 + 10) * k0, (r * 2 + 10) * k0),
        o = G.on(n) && n !== 'play',
        nm = n === 'play' ? playIc(G) : n,
        z = r * 1.5;
      if (b.h > 0.02 || o) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = rg(g, x, y, 0, r * 0.95, `rgba(255,186,84,${0.34 * b.h + (o ? 0.26 + G.kick * 0.12 : 0)})`, 'rgba(255,170,60,0)');
        circ(g, x, y, r * 0.95);
        g.fill();
        g.restore();
      }
      const L = G.layer('ic' + nm, z, z, '', (q, w, h) =>
        leafText(q, w, h, (q) => {
          q.translate(w / 2, h / 2);
          icon(q, nm, n === 'play' && nm === 'play' ? r * 0.05 : 0, 0, r * (n === 'play' ? 0.7 : 0.8));
        }),
      );
      g.globalAlpha = o || n === 'play' || n === 'prev' || n === 'next' ? 1 : 0.62 + 0.38 * b.h;
      at(g, x, y + b.p * 1.5, 0, 1 - b.p * 0.06 + b.h * 0.03, (q) => put(q, L, -z / 2, -z / 2));
      g.globalAlpha = 1;
    }
    /* === громкость: вторая проволока === */
    {
      const vx = c + 155,
        vw = 575,
        y = 820,
        v = G.bar('vol', tx(vx - 12), ty(y - 20), (vw + 24) * k0, 40 * k0, (x) => (x - tx(vx)) / (vw * k0));
      g.save();
      g.beginPath();
      g.rect(vx - 6, y - 12, vw * G.vol + 6, 24);
      g.clip();
      gd();
      g.restore();
      knBead(g, vx + vw * G.vol, y, 8 + v.h * 2.5);
      // время стоит рядом с обложечными данными, под проволокой — только подпись громкости
      const tt = (t, x, y, f, c, al) => {
        g.font = f;
        g.fillStyle = 'rgba(14,6,2,.75)';
        T(g, t, x + 1.5, y + 1.8, al);
        g.fillStyle = c;
        T(g, t, x, y, al);
      };
      tt(say('тихо'), vx, y + 36, `italic 400 21px ${Fs}`, 'rgba(243,230,207,.6)');
      tt(say('громко'), vx + vw, y + 36, `italic 400 21px ${Fs}`, 'rgba(243,230,207,.6)', 'right');
      tt(fmt(G.time) + ' / ' + fmt(tk.dur), vx + vw, 308, `500 30px ${Fs}`, '#f3e6cf', 'right');
    }
    g.restore();
    /* === тени ветки за окном и пылинки в луче === */
    s.fr = (s.fr || 0) + 1;
    if (!s.f || s.fr % 3 === 0) {
      const m = (s.m ??= cv(240, 100, 1)),
        q = m.g,
        t = G.t;
      q.globalCompositeOperation = 'copy';
      q.fillStyle = 'rgba(0,0,0,0)';
      q.fillRect(0, 0, 240, 100);
      q.globalCompositeOperation = 'source-over';
      q.fillStyle = q.strokeStyle = '#120a08';
      q.lineCap = 'round';
      for (let i = 0; i < 2; i++) {
        const u = sin(t * 0.4 + i * 2) * 2.2;
        q.globalAlpha = 0.7;
        q.lineWidth = 2 - i * 0.5;
        q.beginPath();
        q.moveTo(-6, 20 + i * 52);
        q.quadraticCurveTo(60 + u, 8 + i * 50, 128 + u * 2, 32 + i * 46);
        q.stroke();
        for (let j = 0; j < 30; j++) {
          const v = j / 30,
            x = lerp(4, 132, v) + u * v * 2,
            y = lerp(16, 30, v) + i * 49 - sin(v * PI) * 9,
            a = hash(j, i) * TAU,
            f = sin(t * (1 + hash(j, 3)) + j) * 1.2;
          q.globalAlpha = 0.45 + 0.3 * hash(i, j);
          q.beginPath();
          q.ellipse(x + cos(a) * 6 + f, y + sin(a) * 5, 4.4, 1.5, a + f * 0.12, 0, TAU);
          q.fill();
        }
      }
      q.globalAlpha = 1;
      const f = (s.f ??= cv(240, 100, 1)).g;
      f.globalCompositeOperation = 'copy';
      f.filter = 'blur(1.5px)';
      f.drawImage(m, 0, 0);
    }
    s.pw = lerp(s.pw ?? 1, on ? 1 : 0, 1 - pow(0.25, G.dt));
    g.globalAlpha = 0.34 * (0.35 + 0.65 * s.pw);
    g.drawImage(s.f, 0, 0, W, H);
    g.globalAlpha = 1;
    if (s.pw < 0.99) {
      g.fillStyle = `rgba(14,14,30,${(1 - s.pw) * 0.34})`;
      g.fillRect(0, 0, W, H);
    }
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const p of s.d) {
      p.t += G.dt;
      p.x += p.vx * G.dt;
      p.y += p.vy * G.dt;
      p.vy += 9 * G.dt;
      p.vx *= 0.99;
      const a = sin(min(1, p.t / p.l) * PI);
      g.fillStyle = `rgba(255,206,110,${a * 0.85})`;
      circ(g, tx(p.x), ty(p.y), p.r);
      g.fill();
    }
    s.d = s.d.filter((p) => p.t < p.l).slice(-90);
    for (let i = 0; i < 34; i++) {
      const x = mod(hash(i) * W + G.t * (5 + hash(i, 2) * 8), W),
        y = mod(hash(i, 1) * H - G.t * (3 + hash(i, 3) * 6), H),
        a = (0.05 + 0.16 * pow(max(0, sin(G.t * 0.6 + i * 1.7)), 2)) * s.pw;
      g.fillStyle = `rgba(255,222,170,${a})`;
      circ(g, x, y, 0.8 + hash(i, 4) * 1.5);
      g.fill();
    }
    g.restore();
  },
};
/** Золотая бусина-бегунок с тенью. */
function knBead(g, x, y, r) {
  g.fillStyle = 'rgba(12,5,1,.55)';
  g.beginPath();
  g.ellipse(x + r * 0.45, y + r * 0.55, r * 1.12, r * 1.02, 0.6, 0, TAU);
  g.fill();
  g.fillStyle = rg(g, x - r * 0.32, y - r * 0.38, 0, r * 1.3, '#fffbe6', [0.18, '#ffe08a'], [0.5, '#dc9a32'], [0.82, '#7c4710'], '#c98a36');
  circ(g, x, y, r);
  g.fill();
}
/** Роспись: обложка кругом с неровным краем кисти, краска чуть собирается у контуров. */
function knPaint(q, tk, Q) {
  const r = 326,
    N = noise(),
    m = cv(Q * 2, Q * 2),
    z = m.g;
  z.imageSmoothingQuality = 'high';
  const w = tk.img.width,
    h = tk.img.height,
    a = min(w, h);
  z.filter = 'saturate(1.08) contrast(1.04)';
  z.drawImage(tk.img, (w - a) / 2, (h - a) / 2, a, a, Q - r, Q - r, r * 2, r * 2);
  z.filter = 'none';
  z.save();
  z.translate(Q - r, Q - r);
  z.strokeStyle = 'rgba(30,16,20,.30)';
  z.lineCap = 'round';
  z.lineJoin = 'round';
  strokes(tk, 150, 0.16, 14)
    .slice(0, 70)
    .forEach((t) => {
      z.lineWidth = 1 + min(1.4, t.w * 1.6);
      poly(
        z,
        t.map((v) => [v[0] * r * 2, v[1] * r * 2]),
        0,
      );
      z.stroke();
    });
  z.restore();
  const I = z.getImageData(0, 0, m.width, m.height),
    D = I.data,
    W = m.width,
    k = 1 / PX;
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < W; x++) {
      const X = x * k - Q,
        Y = y * k - Q,
        d = hypot(X, Y),
        i = (y * W + x) * 4;
      if (d > r + 2) {
        D[i + 3] = 0;
        continue;
      }
      const A = atan2(Y, X),
        u = (A * 160) & 255,
        n = N[(((d * 0.35) & 255) << 8) | u],
        f = N[((y & 255) << 8) | (x & 255)],
        e = clamp((r - 14 + n * 22 - d) / 7 + (f - 0.5) * 1.6),
        v = 0.93 + 0.14 * N[(((y >> 1) & 255) << 8) | ((x >> 1) & 255)],
        pool = 1 - 0.2 * sm(r - 46, r - 8, d);
      D[i] *= v * pool;
      D[i + 1] *= v * pool;
      D[i + 2] *= v * pool;
      D[i + 3] *= e * 0.965;
    }
  z.putImageData(I, 0, 0);
  put(q, m);
}
const shardPath = (g, p) => {
  g.beginPath();
  p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
  g.closePath();
};
/** Осколки тарелки радиуса R с центром в нуле: cells — многоугольники, ed — рёбра в порядке заливки. */
function shards(tk, R) {
  const h = rng(strHash(tk.id + tk.title)),
    oa = h() * TAU,
    o = [cos(oa) * R * 0.45, sin(oa) * R * 0.45],
    pt = [];
  for (let ring = 0; ring < 4; ring++) {
    const n = [4, 7, 9, 8][ring],
      d = [60, 170, 330, 540][ring];
    for (let i = 0; i < n; i++) {
      const a = ((i + h() * 0.8) / n) * TAU,
        q = d * h.r(0.75, 1.2),
        x = o[0] + cos(a) * q,
        y = o[1] + sin(a) * q;
      if (hypot(x, y) < R * 1.02) pt.push([x, y]);
    }
  }
  const memo = {},
    key = (a, b) => {
      const f = (p) => round(p[0] / 2) + ',' + round(p[1] / 2),
        x = f(a),
        y = f(b);
      return x < y ? x + '|' + y : y + '|' + x;
    },
    ed = [];
  const jag = (a, b) => {
    const k = key(a, b);
    if (!memo[k]) {
      let p = [a, b];
      const r = rng(strHash(k));
      for (let it = 0; it < 4; it++) {
        const n = [p[0]];
        for (let i = 1; i < p.length; i++) {
          const A = p[i - 1],
            B = p[i],
            L = hypot(B[0] - A[0], B[1] - A[1]),
            d = (r() - 0.5) * L * 0.22;
          n.push([(A[0] + B[0]) / 2 - ((B[1] - A[1]) / (L || 1)) * d, (A[1] + B[1]) / 2 + ((B[0] - A[0]) / (L || 1)) * d], B);
        }
        p = n;
      }
      memo[k] = { a, p };
      ed.push(memo[k]);
    }
    const m = memo[k];
    return hypot(m.a[0] - a[0], m.a[1] - a[1]) < 3 ? m.p : [...m.p].reverse();
  };
  const N = 56,
    cells = [];
  for (const c of pt) {
    let P = Array.from({ length: N }, (_, i) => [cos((i / N) * TAU) * R, sin((i / N) * TAU) * R, 1]);
    for (const d of pt) {
      if (d === c) continue;
      const mx = (c[0] + d[0]) / 2,
        my = (c[1] + d[1]) / 2,
        nx = d[0] - c[0],
        ny = d[1] - c[1],
        f = (p) => (p[0] - mx) * nx + (p[1] - my) * ny,
        Q = [];
      for (let i = 0; i < P.length; i++) {
        const A = P[i],
          B = P[(i + 1) % P.length],
          a = f(A),
          b = f(B);
        if (a <= 0) Q.push(A);
        if (a <= 0 !== b <= 0) {
          const t = a / (a - b);
          Q.push([lerp(A[0], B[0], t), lerp(A[1], B[1], t), a <= 0 ? 0 : A[2]]);
        }
      }
      P = Q;
      if (!P.length) break;
    }
    if (P.length < 3) continue;
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const A = P[i],
        B = P[(i + 1) % P.length],
        L = hypot(A[0] - B[0], A[1] - B[1]);
      if (A[2] || L < 4) {
        out.push([A[0], A[1]]);
        if (!A[2]) jag([A[0], A[1]], [B[0], B[1]]);
      } else out.push(...jag([A[0], A[1]], [B[0], B[1]]).slice(0, -1));
    }
    const m = out.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]).map((v) => v / out.length);
    cells.push({ p: out, c: m, rot: h.r(-0.5, 0.5), o: h() });
  }
  // порядок: от удара наружу; концы рёбер — от ближнего к дальнему
  const D = (p) => hypot(p[0] - o[0], p[1] - o[1]);
  for (const e of ed) {
    if (D(e.p[0]) > D(e.p[e.p.length - 1])) e.p = [...e.p].reverse();
    e.d = D(e.p[0]);
    e.w = h.r(4.4, 7.6) * (1.25 - 0.4 * min(1, e.d / 500));
    let L = 0;
    for (let i = 1; i < e.p.length; i++) L += hypot(e.p[i][0] - e.p[i - 1][0], e.p[i][1] - e.p[i - 1][1]);
    e.L = L;
  }
  ed.sort((a, b) => a.d - b.d);
  let at = 0;
  const lanes = [0, 0, 0];
  for (const e of ed) {
    const l = lanes.indexOf(min(...lanes));
    e.a = lanes[l];
    lanes[l] += e.L;
    e.b = lanes[l];
  }
  const len = max(...lanes);
  ed.sort((a, b) => a.b - b.b);
  return { cells, ed, len, o };
}
