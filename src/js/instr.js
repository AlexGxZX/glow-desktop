// Glow для ПК — instr.js (2.1): кто сейчас играет. По спектру кадра узнаём шесть «инструментов»:
// бочку, бас, малый барабан, тарелки, голос и мелодию. Чистый расчёт без экрана и времени: им пользуются
// свет на экране плеера, визуализатор, съёмка клипа (кадр за кадром, без звука) и концерт в 3D-доме.

export const INST = ['kick', 'bass', 'snare', 'hat', 'voice', 'keys'];
export const INST_NAMES = { kick: 'Бочка', bass: 'Бас', snare: 'Малый', hat: 'Тарелки', voice: 'Голос', keys: 'Мелодия' };
export const INST_ZERO = Object.freeze({ kick: 0, bass: 0, snare: 0, hat: 0, voice: 0, keys: 0, hits: Object.freeze({ kick: 0, snare: 0, hat: 0 }) });

// Полосы, Гц: удар низа, тело малого, шум малого, верх тарелок, голос и мелодия, бас.
const BANDS = { low: [30, 115], body: [150, 520], noise: [1800, 6500], air: [7500, 15500], mid: [260, 3600], bass: [38, 210] };
// Огибающие ударов: за сколько секунд свет гаснет.
const FALL = { kick: 0.2, snare: 0.19, hat: 0.085 };
// Пауза между двумя ударами одного барабана, с.
const REST = { kick: 0.13, snare: 0.13, hat: 0.065 };
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };

export class Instruments {
  constructor() { this.reset(); }

  reset() {
    this.t = 0; this.prev = []; this.rate = 0;
    this.max = { low: 1e-4, body: 1e-4, noise: 1e-4, air: 1e-4, mid: 1e-4, bass: 1e-4 };
    this.fx = { kick: { m: 0, p: 0.12 }, snare: { m: 0, p: 0.12 }, hat: { m: 0, p: 0.12 } };
    this.last = { kick: -9, snare: -9, hat: -9 };
    this.out = { kick: 0, bass: 0, snare: 0, hat: 0, voice: 0, keys: 0, hits: { kick: 0, snare: 0, hat: 0 } };
    this.v = 0; this.k = 0;
  }

  bins(rate, n) {
    const hz = rate / 2 / n;
    this.rate = rate; this.n = n; this.b = {};
    for (const k in BANDS) { const a = Math.max(1, Math.round(BANDS[k][0] / hz)); this.b[k] = [Math.min(a, n - 1), Math.min(n, Math.max(a + 1, Math.round(BANDS[k][1] / hz)))]; }
  }

  /**
   * Один кадр. db — спектр в децибелах без сглаживания (getFloatFrequencyData или VisFrame.db), rate — частота,
   * dt — секунд с прошлого кадра, cen — насколько середина стерео громче краёв в полосе голоса (0…1; нет — 0.6).
   */
  step(db, rate, dt, cen = 0.6) {
    const o = this.out, n = db.length;
    if (rate !== this.rate || n !== this.n) this.bins(rate, n);
    dt = clamp(dt, 0.001, 0.2); this.t += dt;
    // Амплитуда по полосам и насколько каждая выросла за последние ~25 мс.
    const e = {}, up = {};
    let old = null;
    for (const p of this.prev) if (this.t - p.t >= 0.018) old = p;
    const from = old || this.prev[0];
    for (const k in this.b) {
      const [a, z] = this.b[k];
      let s = 0, f = 0;
      for (let i = a; i < z; i++) {
        const d = Math.max(-100, db[i]);
        s += 10 ** (d / 10);
        if (from) { const r = d - Math.max(-100, from.db[i]); if (r > 0 && d > -88) f += Math.min(r, 24) / 24; }
      }
      e[k] = Math.sqrt(s / (z - a)); up[k] = f / (z - a);
      this.max[k] = Math.max(e[k], this.max[k] * Math.exp(-dt / 9), 3e-5);
    }
    const kept = this.prev.length > 7 ? this.prev.shift() : { db: new Float32Array(n) };
    if (kept.db.length !== n) kept.db = new Float32Array(n);
    kept.db.set(db); kept.t = this.t; this.prev.push(kept);
    const rel = (k) => e[k] / this.max[k];

    // Удары. Малый — это шум и тело сразу; одинокий щелчок бочки шума не даёт.
    const flux = {
      kick: up.low * ss(0.22, 0.6, rel('low')),
      snare: Math.sqrt(up.noise * up.body) * ss(0.25, 0.6, rel('noise')) * ss(0.12, 0.4, rel('body')),
      hat: up.air * ss(0.1, 0.35, rel('air')),
    };
    for (const k in flux) {
      const q = this.fx[k], f = flux[k];
      const thr = Math.max(0.07, q.m * 1.5 + 0.02, q.p * (k === 'hat' ? 0.34 : 0.46));
      const hit = from && f > thr && this.t - this.last[k] > REST[k] ? clamp(0.45 + 0.55 * f / Math.max(q.p, 0.01)) : 0;
      if (hit) this.last[k] = this.t;
      q.m += (f - q.m) * (1 - Math.exp(-dt / 0.35));
      q.p = Math.max(f, q.p * Math.exp(-dt / 6), 0.1);
      o.hits[k] = hit;
      o[k] = Math.max(hit, o[k] * Math.exp(-dt / FALL[k]));
    }

    // Бас — ровная часть низа: удар бочки из неё вычтен.
    const bass = clamp(ss(0.12, 0.8, rel('bass')) * (1 - 0.45 * o.kick));
    o.bass += (bass - o.bass) * (1 - Math.exp(-dt / (bass > o.bass ? 0.05 : 0.2)));

    // Голос и мелодия — выраженные пики в середине. Голос почти всегда записан по центру.
    const [a, z] = this.b.mid;
    let top = -120, top2 = -120, sum = 0;
    for (let i = a; i < z; i++) { const d = Math.max(-100, db[i]); sum += d; if (d > top) { top2 = top; top = d; } else if (d > top2) top2 = d; }
    const tone = ss(11, 24, (top + top2) / 2 - sum / (z - a)) * ss(0.1, 0.45, rel('mid'));
    const v = tone * ss(0.42, 0.78, cen), m = tone * (1 - 0.75 * ss(0.42, 0.78, cen));
    this.v += (v - this.v) * (1 - Math.exp(-dt / (v > this.v ? 0.06 : 0.28)));
    this.k += (m - this.k) * (1 - Math.exp(-dt / (m > this.k ? 0.09 : 0.4)));
    o.voice = this.v; o.keys = this.k;
    return o;
  }

  /** Тишина или пауза: огни гаснут сами. */
  rest(dt) {
    const o = this.out;
    for (const k of INST) o[k] *= Math.exp(-dt / 0.18);
    this.v = o.voice; this.k = o.keys;
    o.hits.kick = o.hits.snare = o.hits.hat = 0;
    return o;
  }
}

// ---------- Спектр для съёмки: тот же расчёт, что в ядре (audio/vis.rs), но в браузере ----------

const N = 1024;
let win = null, rev = null, cosT = null, sinT = null;
function tables() {
  win = new Float32Array(N); rev = new Uint16Array(N); cosT = new Float32Array(N / 2); sinT = new Float32Array(N / 2);
  for (let i = 0; i < N; i++) {
    const x = i / N;
    win[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x);
    let r = 0; for (let b = 0; b < 10; b++) if (i & (1 << b)) r |= 1 << (9 - b);
    rev[i] = r;
  }
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(-2 * Math.PI * i / N); sinT[i] = Math.sin(-2 * Math.PI * i / N); }
}
const re = new Float32Array(N), im = new Float32Array(N);

/**
 * Разбор куска стерео L, R вокруг кадра `at`: спектр в дБ, осциллограмма, громкость и «середина» голоса.
 * За один проход считаются оба канала (левый — вещественная часть, правый — мнимая).
 */
export function analyseAt(L, R, at, rate) {
  if (!win) tables();
  const s0 = Math.round(at) - (N >> 1), db = new Float32Array(N / 2), wave = new Float32Array(128);
  let pow = 0;
  for (let i = 0; i < N; i++) {
    const l = L[s0 + i] || 0, r = R[s0 + i] || 0, j = rev[i];
    pow += (l * l + r * r) / 2;
    re[j] = l * win[i]; im[j] = r * win[i];
  }
  for (let i = 0; i < 128; i++) { const j = s0 + 256 + i * 4; wave[i] = ((L[j] || 0) + (R[j] || 0)) / 2; }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, st = N / len;
    for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) {
      const c = cosT[k * st], q = sinT[k * st], a = i + k, b = a + h;
      const tr = re[b] * c - im[b] * q, ti = re[b] * q + im[b] * c;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  const hz = rate / N, a = Math.max(1, Math.round(260 / hz)), z = Math.round(3600 / hz);
  let mid = 0, side = 0;
  for (let k = 1; k < N / 2; k++) {
    const p = N - k;
    const lr = (re[k] + re[p]) / 2, li = (im[k] - im[p]) / 2, rr = (im[k] + im[p]) / 2, ri = (re[p] - re[k]) / 2;
    const mr = (lr + rr) / 2, mi = (li + ri) / 2, m = mr * mr + mi * mi;
    db[k] = 10 * Math.log10(Math.max(1e-20, m / (N * N)));
    if (k >= a && k < z) { mid += m; side += ((lr - rr) ** 2 + (li - ri) ** 2) / 4; }
  }
  db[0] = db[1];
  return { db, wave, rate, rms: Math.sqrt(pow / N), cen: mid + side > 1e-9 ? mid / (mid + side) : 0.6 };
}

/** Полосы 0…1 из спектра в дБ, как у CoreEngine.spectrum. */
export function bandsOf(db, rate, n) {
  const out = new Float32Array(n), hz = rate / 2 / db.length;
  for (let i = 0; i < n; i++) {
    const a = Math.max(1, Math.floor(40 * 400 ** (i / n) / hz)), b = Math.max(a + 1, Math.ceil(40 * 400 ** ((i + 1) / n) / hz));
    let m = -120;
    for (let k = a; k < b && k < db.length; k++) m = Math.max(m, db[k]);
    out[i] = clamp((m + 100) / 70);
  }
  return out;
}
