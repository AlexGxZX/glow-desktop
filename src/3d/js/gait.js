// Походка: у каждой стопы своё место на полу. Она стоит, пока через неё переносится вес, потом перешагивает туда, где окажется тело.
// Длины в единицах сцены (11 на метр), углы в радианах, вперёд значит −z.
const { PI, sin, cos, abs, max, min, hypot, exp, sqrt, atan2, round } = Math, cl = (x, a = 0, b = 1) => min(b, max(a, x)), lerp = (a, b, k) => a + (b - a) * k, sst = (a, b, x) => { x = cl((x - a) / (b - a)); return x * x * (3 - 2 * x); }, damp = (a, b, l, dt) => a + (b - a) * (1 - exp(-l * dt)), wrap = a => a - 2 * PI * round(a / (2 * PI));
const U = 11, ANK = .97, HEEL = .60, BALL = 1.50; // щиколотка над полом, от неё до края пятки и до подушечки

export class Gait {
  constructor() { this.F = [-1, 1].map(s => ({ s, x: 0, z: 0, w: 0, up: false, u: 0, T: .4, x0: 0, z0: 0, w0: 0, a0: 0, a: 0, h: 0, stay: 0, X: 0, Y: 0, Z: 0, W: 0, toe: 0 })); Object.assign(this, { ph: 0, go: false, v: 0, hy: 0, tw: 0, sw: 0, run: 0, py: 0, px: 0, roll: 0, back: false, air: 0, fresh: true, land: 0 }); }
  // место стопы в покое: чуть врозь, левая на ладонь впереди, носки слегка наружу
  rest(f, x, z, w, dk) { const lx = f.s * lerp(1.0, 1.12, dk), lz = lerp(1.5, .9, dk) + f.s * lerp(.18, .62, dk), c = cos(w), s = sin(w); return [x + lx * c + lz * s, z - lx * s + lz * c, w - f.s * .15]; }
  snap(x, z, w, dk) { for (const f of this.F) { [f.x, f.z, f.w] = this.rest(f, x, z, w, dk); f.up = false; f.a = f.h = f.a0 = 0; f.u = 0; } this.go = false; this.hy = w; }
  // p: { x, z, yaw, vx, vz, dk (присед 0..1), hop (высота прыжка), sit (0..1), leg (длина ноги), hip: [y, z] бедро в осях тела, fl: пол в осях тела }
  step(dt, p) {
    const { x, z, yaw } = p, v0 = hypot(p.vx, p.vz), c = cos(yaw), s = sin(yaw), dk = p.dk; this.v = damp(this.v, v0 / U, 14, dt); const v = this.v, F = this.F;
    if (this.fresh || p.sit > .6 || F.some(f => hypot(f.x - x, f.z - z) > 1.5 * U)) { this.snap(x, z, yaw, dk); this.fresh = false; }
    // куда идём относительно взгляда; назад ноги шагают спиной вперёд, а не разворачиваются
    const go = v0 / U > .22 && v > .12 && !p.sit, lx = p.vx * c - p.vz * s, lz = p.vx * s + p.vz * c, fi = atan2(-lx, -lz); if (go) this.back = this.back ? abs(fi) > 1.35 : abs(fi) > 1.85;
    const side = go ? wrap(this.back ? fi + PI : fi) : 0; this.tw = damp(this.tw, cl(side, -1.05, 1.05) * .72, 9, dt); const aim = yaw + this.tw, lat = abs(sin(side - this.tw));
    // бег: шаг длиннее, стопа на полу меньше времени, есть полёт
    const run = this.run = damp(this.run, sst(2.1, 3.0, v) * (1 - dk), 8, dt), L = min(1.12, .27 + .265 * v) * (this.back ? .78 : 1) * lerp(1, .74, lat) * lerp(1, .66, dk), Tc = go ? cl(2 * L / max(v, .25), .46, 1.7) : 1, du = lerp(.61, .37, run), Tsw = Tc * (1 - du), ux = v0 > .01 ? p.vx / v0 : 0, uz = v0 > .01 ? p.vz / v0 : 0, tr = du * Tc * v0;
    const lift = (f, T) => { f.up = true; f.u = 0; f.T = T; f.x0 = f.x; f.z0 = f.z; f.w0 = f.w; f.a0 = f.a; f.stay = 0; }, down = f => { f.up = false; f.u = 0; f.stay = 0; this.land++; };
    if (p.hop > .05) { // в воздухе ноги летят с телом, колени подбираются, носки вниз
      this.air = damp(this.air, 1, 14, dt); for (const f of F) { const r = this.rest(f, x + p.vx * .05, z + p.vz * .05, yaw, 0), k = 1 - exp(-12 * dt); f.x += p.vx * dt; f.z += p.vz * dt; f.x = lerp(f.x, r[0], k); f.z = lerp(f.z, r[1], k); f.w += wrap(r[2] - f.w) * k; f.up = false; f.a = damp(f.a, -.55, 12, dt); f.h = p.hop * (f.s > 0 ? 1.12 : 1.05); } this.go = false;
    } else {
      this.air = damp(this.air, 0, 18, dt);
      if (go && !this.go) { // с места: первой идёт нога, что в воздухе или осталась сзади
        const f = F.find(f => f.up) || ((F[0].x - F[1].x) * ux + (F[0].z - F[1].z) * uz < -.05 ? F[0] : F[1]); this.ph = du + (f.up ? f.u : 0) * (1 - du) + (f.s > 0 ? .5 : 0);
      }
      this.go = go; if (go) this.ph = (this.ph + dt / Tc) % 1;
      // нога отстала сильнее обычного (разгон с места, смена скорости): её шаг начинается раньше
      if (go) for (const f of F) { const o = f.s > 0 ? .5 : 0, t = (this.ph + o) % 1; if (!f.up && !F.some(q => q.up) && t < du && (x - f.x) * ux + (z - f.z) * uz > max(.66 * tr, 1.6)) { this.ph = (du - o + 1) % 1; break; } }
      if (go) for (const f of F) { const t = (this.ph + (f.s > 0 ? .5 : 0)) % 1; if (t >= du) { if (!f.up) lift(f, Tsw); f.T = Tsw; f.u = max(f.u, (t - du) / (1 - du)); } else if (f.up) f.u = 1; }
      else { // стоим: стопа переступает, только если тело ушло или развернулось, и только одна за раз
        let best = null, q = 0; for (const f of F) { if (f.up) { f.T = min(f.T, .34); f.u += dt / f.T; best = 0; } else { f.stay += dt; const r = this.rest(f, x, z, yaw, dk), e = max(hypot(r[0] - f.x, r[1] - f.z) / 1.1, abs(wrap(r[2] - f.w)) / .42, p.sit ? 0 : f.stay > .5 && f.a < -.1 ? 1.1 : 0); if (best !== 0 && e > 1 && e > q) { q = e; best = f; } } } if (best) { lift(best, q > 2.4 ? .22 : .32); best.a0 = best.a; }
      }
      for (const f of F) if (f.up) { const u = f.u = min(1, f.u); // приземление считается заново каждый кадр: тело к тому моменту уйдёт вперёд
        const left = go ? (1 - u) * f.T : 0, ahead = go ? tr * lerp(.43, .40, run) : 0, r = this.rest(f, x + p.vx * left + ux * ahead, z + p.vz * left + uz * ahead, go ? aim : yaw, dk), k = go ? u * u * (3 - 2 * u) * .75 + u * .25 : sst(0, 1, u);
        if (go) { const m = (f.s * .18) * (1 - dk); r[0] -= m * sin(r[2]); r[1] -= m * cos(r[2]); const b = .10 * f.s * lerp(1, 2.6, run); r[0] -= b * cos(aim); r[1] += b * sin(aim); } // в ходьбе следы ложатся ближе к одной линии
        f.x = lerp(f.x0, r[0], k); f.z = lerp(f.z0, r[1], k); f.w = f.w0 + wrap(r[2] - f.w0) * sst(0, .9, u); const e = go ? cl(v / 1.3, .3, 1) : .25;
        f.a = this.back ? lerp(f.a0, -.30 * e, sst(.1, .9, u)) : u < .55 ? lerp(f.a0, -.12 * e - .55 * run * (1 - u), sst(0, .55, u)) : lerp(-.12 * e - .55 * run * .45, .34 * e * (1 - .7 * run) * (1 - lat * .7), sst(.55, .95, u));
        f.h = go ? (.34 + .16 * e) * sin(PI * u) ** 1.2 * lerp(1, .8, dk) + run * 3.1 * sin(PI * min(1, u * 1.08)) ** 2 * (1 - .55 * u) : .42 * sin(PI * u); if (u >= 1) { f.h = 0; down(f); } }
      else { f.h = damp(f.h, 0, 30, dt); if (go) { const t = ((this.ph + (f.s > 0 ? .5 : 0)) % 1) / du, e = cl(v / 1.3, .3, 1), hb = this.back; // перекат: пятка, вся стопа, носок
          const a = hb ? lerp(-.30 * e, 0, sst(0, .25, t)) + .22 * e * sst(.72, 1, t) : .34 * e * (1 - .7 * run) * (1 - lat * .7) * (1 - sst(0, .17, t)) - (lerp(.86, 1.0, run) * e * (1 - .45 * lat)) * sst(lerp(.50, .42, run), 1.02, t); f.a = damp(f.a, a, 40, dt); } else f.a = damp(f.a, f.stay < .5 && f.a < -.1 ? f.a : 0, 10, dt); if (abs(f.a) < .002) f.a = 0; }
    }
    // таз смотрит между ступнями и взглядом
    { const m = wrap(F[0].w + F[1].w - 2 * yaw) / 2; let g = go ? this.tw + wrap(F[0].w - F[1].w - .3) * .10 : cl(m, -.9, .9) * .55; this.hr = damp(this.hr || 0, cl(g, -.8, .8), 12, dt); }
    // щиколотки в осях тела: перекат идёт вокруг пятки или подушечки, носок остаётся на полу
    let py = lerp(.16, 0, dk) + run * .22 * sin(this.ph * 4 * PI - .6); const ph = this.ph * 2 * PI, bx = go ? sin(ph + lerp(.1, .5, run)) * -.13 * (1 - run * .6) : 0; this.px = damp(this.px, bx, 14, dt); this.roll = damp(this.roll, go ? sin(ph + .3) * .035 * cl(v) : 0, 14, dt);
    for (const f of F) { const pv = f.a > 0 ? HEEL : -BALL, ca = cos(f.a), sa = sin(f.a), ay = ANK * ca - (0 - pv) * sa, az = pv + ANK * sa + (0 - pv) * ca, dx = f.x + sin(f.w) * az - x, dz = f.z + cos(f.w) * az - z; f.X = dx * c - dz * s; f.Z = dx * s + dz * c; f.Y = p.fl + ay + f.h; f.W = wrap(f.w - yaw); f.toe = f.a < 0 ? -f.a * (f.up ? 1 - sst(.05, .4, f.u) : 1) * (1 - this.air) : 0;
      const hx = f.s * cos(this.hr) + this.px, hz = p.hip[1] - f.s * sin(this.hr), q = p.leg * p.leg - (f.X - hx) ** 2 - (f.Z - hz) ** 2, y = f.Y + sqrt(max(q, 9)) - p.hip[0]; if (!f.up || f.u > .72 || f.u < .12) py = min(py, y); }
    this.py = damp(this.py, max(py, -1.3), py < this.py ? 34 : 16, dt); const A = F[0], B = F[1]; this.sw = damp(this.sw, go ? cl((A.Z - B.Z) / 7.5, -1, 1) * cos(side) : 0, 16, dt); // >0: левая нога сзади
  }
}
