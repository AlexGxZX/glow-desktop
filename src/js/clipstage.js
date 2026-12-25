// Glow для ПК — clipstage.js (2.1): что в кадре клипа. Рисует момент песни `t` на холсте любого размера.
// Время и звук ему дают снаружи, поэтому просмотр и съёмка показывают одно и то же.

import { Instruments, analyseAt } from './instr.js';
import { drawLight, lightColors, lightProgram, heat } from './instlight.js';
import { MILK } from './milkglsl.js';
import { Milk, milkPalette, rng } from './milk.js';
import { makeGl } from './glu.js';
import { ScenePlan, Soul, songSoul } from './soul.js';

export const CLIP_LOOKS = { show: 'Визуализатор', light: 'Свет', vinyl: 'Винил', words: 'Слова' };
export const CLIP_SIZES = { story: ['Сторис 9:16', 1080, 1920], square: ['Квадрат', 1080, 1080], wide: ['Широкая 16:9', 1920, 1080] };
export const RATE = 48000;

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const css = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
const ease = (x) => { x = Math.max(0, Math.min(1, x)); return 1 - (1 - x) ** 3; };

/** Разложить слова по строкам не шире max. words: [{ text }], measure(text) → ширина. */
export function rowsOf(words, measure, max) {
  const rows = []; let row = [], w = 0;
  const sp = measure(' ');
  for (const x of words) {
    const n = measure(x.text);
    if (row.length && w + sp + n > max) { rows.push({ row, w }); row = []; w = 0; }
    w += (row.length ? sp : 0) + n; row.push({ ...x, n });
  }
  if (row.length) rows.push({ row, w });
  return rows;
}

export class ClipStage {
  /** o: { cv, w, h, look, words, img, font, facts (для songSoul), map, title, artist, L, R (звук), from (время первого отсчёта), seed }. */
  constructor(o) {
    Object.assign(this, o);
    this.cv.width = o.w; this.cv.height = o.h;
    this.g = this.cv.getContext('2d', { alpha: false });
    this.u = Math.min(o.w, o.h) / 1080; this.lines = (o.facts.lines || []).filter((l) => l.t >= 0).map((l) => ({ ...l, e: l.end > l.t ? l.end : l.t + 4 }));
    const s = canvas(64, 64), x = s.getContext('2d', { willReadFrequently: true });
    if (o.img) { const k = Math.min(o.img.width, o.img.height); x.drawImage(o.img, (o.img.width - k) / 2, (o.img.height - k) / 2, k, k, 0, 0, 64, 64); }
    let px = null; try { px = o.img ? x.getImageData(0, 0, 64, 64).data : null; } catch { /* чужая картинка */ }
    this.cols = milkPalette(px); this.acc = this.cols[0];
    this.spots = lightColors((u, v) => { if (!px) return this.acc; const i = (Math.round(v * 63) * 64 + Math.round(u * 63)) * 4; return [px[i], px[i + 1], px[i + 2]]; });
    if (o.look === 'show' || o.look === 'words') this._milk();
    if (o.look === 'light' || o.look === 'vinyl') this._light();
    this.back = this._back();
    this.reset(o.from);
  }

  _milk() {
    const q = Math.min(1, 1280 / Math.max(this.w, this.h));
    this.mcv = canvas(2, 2);
    this.milk = new Milk(this.mcv, { seed: this.seed || 7 });
    if (this.milk.dead) { this.milk = null; return; }
    this.milk.resize(this.w * Math.max(q, 0.75), this.h * Math.max(q, 0.75), Math.min(1, q / 0.75));
    this.milk.setColors(this.cols, true);
    if (this.img) this.milk.setCover(this.img);
  }
  _light() {
    this.lcv = canvas(Math.round(this.w / 2), Math.round(this.h / 2));
    this.gl = makeGl(this.lcv);
    this.P = this.gl && lightProgram(this.gl);
  }
  /** Фон под обложкой: она же, сильно размытая и притушенная. */
  _back() {
    const s = canvas(90, 90), x = s.getContext('2d'), b = canvas(Math.round(this.w / 4), Math.round(this.h / 4)), g = b.getContext('2d');
    x.fillStyle = css(this.acc); x.fillRect(0, 0, 90, 90);
    x.filter = 'blur(12px) saturate(1.5)';
    if (this.img) x.drawImage(this.img, -20, -20, 130, 130);
    const m = Math.max(b.width, b.height) * 1.12;
    g.imageSmoothingQuality = 'high'; g.drawImage(s, 8, 8, 74, 74, (b.width - m) / 2, (b.height - m) / 2, m, m);
    const sh = g.createLinearGradient(0, 0, 0, b.height);
    sh.addColorStop(0, 'rgba(8,8,14,.62)'); sh.addColorStop(0.5, 'rgba(8,8,14,.66)'); sh.addColorStop(1, 'rgba(8,8,14,.9)');
    g.fillStyle = sh; g.fillRect(0, 0, b.width, b.height);
    return b;
  }

  /** Начать с момента t: слух и картина с чистого листа. */
  reset(t) {
    this.inst = new Instruments(); this.soul = new Soul().set(songSoul(this.facts), this.map);
    this.plan = new ScenePlan(MILK, rng((this.seed || 7) * 31)); this.t = t; this.level = 0; this.spin = 0; this.f = this.wave = null;
  }

  /** Дослушать до момента t шагами по 1/60 с: удары не теряются и при 30 кадрах. */
  hear(t) {
    const dt = 1 / 60, hits = { kick: 0, snare: 0, hat: 0 };
    let hit = 0, n = 0;
    if (this.t + dt > t && !this.wave) this.t = t - dt;
    while (this.t + dt <= t + 1e-6 && n++ < 12) {
      this.t += dt;
      const a = analyseAt(this.L, this.R, (this.t - this.from) * RATE, RATE), i = this.inst.step(a.db, RATE, dt, a.cen);
      for (const k in hits) hits[k] = Math.max(hits[k], i.hits[k]);
      this.level += (Math.min(1, a.rms * 2.6) - this.level) * Math.min(1, dt * 14);
      const s = this.soul.step({ t: this.t, dt, db: a.db, rate: RATE, level: this.level });
      hit = Math.max(hit, s.hit); this.wave = a.wave;
    }
    this.t = Math.max(this.t, t - dt);
    this.f = { ...this.inst.out, hits }; this.hit = hit;
  }

  /** Кадр в момент песни t, прошло dt. p — доля клипа 0…1 для полосы внизу, dim — затемнение концов. */
  draw(t, dt, p = 0, dim = 0) {
    this.hear(t);
    const { g, w, h, u } = this, i = this.f, o = this.soul.out, tall = h > w * 1.2, wide = w > h * 1.2;
    this.spin += dt * 3.49;
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    if (this.milk) {
      const go = this.plan.step(t, dt, o, this.map);
      if (go) this.milk.show(go.id, this.milk.now ? go.secs : 0);
      this.milk.frame(dt, { inst: i, wave: this.wave, level: this.level, build: o.build || 0, play: 1, light: this.look === 'words' ? 0.6 : 1, feel: { ...o, hit: this.hit } });
      g.drawImage(this.mcv, 0, 0, w, h);
      if (this.look === 'show') this._foot(tall, wide);
    } else {
      g.drawImage(this.back, 0, 0, w, h);
      this._cover(tall, wide, i, t, o.rage);
    }
    if (this.words && this.lines.length) this._words(t, tall, wide, o);
    // Полоса клипа и подпись.
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, h - 6 * u, w, 6 * u);
    g.fillStyle = css(this.acc.map((v) => v + (255 - v) * 0.4)); g.fillRect(0, h - 6 * u, w * p, 6 * u);
    if (dim > 0) { g.fillStyle = `rgba(0,0,0,${Math.min(1, dim)})`; g.fillRect(0, 0, w, h); }
  }

  _pic(x, y, s) {
    const g = this.g, im = this.img;
    if (!im) { const q = g.createLinearGradient(x, y, x + s, y + s); q.addColorStop(0, css(this.cols[0])); q.addColorStop(1, css(this.cols[1])); g.fillStyle = q; g.fillRect(x, y, s, s); return; }
    const k = Math.min(im.width, im.height); g.drawImage(im, (im.width - k) / 2, (im.height - k) / 2, k, k, x, y, s, s);
  }
  _fit(text, weight, size, max) { const g = this.g; let s = size; do { g.font = `${weight} ${s}px ${this.font}`; if (g.measureText(text).width <= max || s < size * 0.55) break; s *= 0.94; } while (s); let x = text; while (x.length > 2 && g.measureText(x).width > max) x = `${x.slice(0, -2).trimEnd()}…`; return x; }

  /** Обложка (или пластинка) со светом инструментов, под ней название. */
  _cover(tall, wide, i, t, rage = 0) {
    const { g, w, h, u } = this, words = this.words && this.lines.length;
    const s = (tall ? 800 : wide ? 620 : words ? 520 : 640) * u, cx = wide && words ? w * 0.28 : w / 2, cy = tall ? h * (words ? 0.33 : 0.42) : wide ? h * 0.43 : h * (words ? 0.33 : 0.42);
    const vin = this.look === 'vinyl', k = 1 + 0.026 * i.kick + 0.01 * i.bass, r = s / 2 * k;
    // Крик: фон багровеет, обложку трясёт.
    if (rage > 0.02) { const q = g.createRadialGradient(cx, cy, r * 0.4, cx, cy, Math.max(w, h) * 0.8); q.addColorStop(0, `rgba(190,8,24,${0.5 * rage})`); q.addColorStop(1, `rgba(40,0,6,${0.8 * rage})`); g.fillStyle = q; g.fillRect(0, 0, w, h); }
    if (this.P) {
      drawLight(this.gl, this.P, { w: this.lcv.width, h: this.lcv.height, src: [cx / h, 1 - cy / h, r / h, r / h], round: vin ? 1 : 0.1, t, light: false, power: 1, inst: i, cols: heat(this.spots, rage) });
      g.globalCompositeOperation = 'lighter'; g.drawImage(this.lcv, 0, 0, w, h); g.globalCompositeOperation = 'source-over';
    }
    const sh = rage * (3 + 9 * i.snare) * u;
    g.save(); g.translate(cx + Math.sin(t * 71) * sh, cy + Math.cos(t * 83) * sh); g.rotate(Math.sin(t * 59) * sh / u * 0.0011);
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 60 * u; g.shadowOffsetY = 18 * u;
    if (vin) {
      g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = '#0c0c10'; g.fill(); g.shadowColor = 'transparent';
      g.lineWidth = 1.4 * u;
      for (let q = r * 0.46, n = 0; q < r - 8 * u; q += 6 * u, n++) { g.strokeStyle = `rgba(255,255,255,${n % 9 === 0 ? 0.1 : 0.035})`; g.beginPath(); g.arc(0, 0, q, 0, 7); g.stroke(); }
      const co = g.createConicGradient(0.6, 0, 0);
      for (const [a, b] of [[0, 0], [0.08, 0.2], [0.16, 0], [0.5, 0], [0.58, 0.16], [0.66, 0], [1, 0]]) co.addColorStop(a, `rgba(255,255,255,${b})`);
      g.fillStyle = co; g.beginPath(); g.arc(0, 0, r - 3 * u, 0, 7); g.fill();
      g.rotate(this.spin); const l = r * 0.42;
      g.save(); g.beginPath(); g.arc(0, 0, l, 0, 7); g.clip(); this._pic(-l, -l, l * 2); g.restore();
      g.fillStyle = '#0b0b10'; g.beginPath(); g.arc(0, 0, 10 * u, 0, 7); g.fill();
    } else {
      g.beginPath(); g.roundRect(-r, -r, r * 2, r * 2, r * 0.1); g.fillStyle = css(this.acc); g.fill(); g.shadowColor = 'transparent';
      g.clip(); this._pic(-r, -r, r * 2);
    }
    g.restore();
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const y = cy + s / 2 + (tall ? 120 : 84) * u, mw = wide && words ? w * 0.42 : w * 0.86;
    g.fillStyle = '#fff'; g.fillText(this._fit(this.title, 800, (tall ? 68 : 52) * u, mw), cx, y);
    g.fillStyle = 'rgba(255,255,255,.74)'; g.fillText(this._fit(this.artist, 500, (tall ? 42 : 34) * u, mw), cx, y + (tall ? 62 : 48) * u);
  }

  /** Визуализатор: маленькая обложка и название внизу. */
  _foot(tall) {
    const { g, w, h, u } = this, s = (tall ? 132 : 104) * u, x = 56 * u, y = h - s - (tall ? 190 : 56) * u;
    const q = g.createLinearGradient(0, y - 120 * u, 0, h); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,0,0,.66)');
    g.fillStyle = q; g.fillRect(0, y - 120 * u, w, h);
    g.save(); g.beginPath(); g.roundRect(x, y, s, s, 16 * u); g.clip(); this._pic(x, y, s); g.restore();
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const tx = x + s + 28 * u, mw = w - tx - 56 * u;
    g.fillStyle = '#fff'; g.fillText(this._fit(this.title, 750, (tall ? 48 : 40) * u, mw), tx, y + s * 0.46);
    g.fillStyle = 'rgba(255,255,255,.76)'; g.fillText(this._fit(this.artist, 500, (tall ? 36 : 30) * u, mw), tx, y + s * 0.84);
  }

  /** Строка песни: слова загораются, когда их поют. На крике буквы больше, красные и дрожат. */
  _words(t, tall, wide, o) {
    const { g, w, h, u } = this, big = this.look === 'words';
    const l = this.lines.find((x, n) => t >= x.t - 0.12 && t < Math.min(x.e, (this.lines[n + 1] || { t: Infinity }).t - 0.12));
    if (!l || !l.text) return;
    const list = (l.ws && l.ws.length ? l.ws : l.text.split(/\s+/).map((x, n, a) => ({ text: x, t: l.t + (l.e - l.t) * 0.8 * n / a.length }))).map((x) => ({ text: x.text.trim(), t: x.t })).filter((x) => x.text);
    if (!list.length) return;
    const side = wide && !big && !this.milk, mw = (side ? 0.42 : big ? 0.88 : 0.84) * w, rage = o.rage;
    let size = (big ? (tall ? 150 : 128) : tall ? 74 : side ? 62 : 56) * u * (1 + 0.22 * rage), rows;
    const maxH = big ? h * 0.62 : side ? h * 0.6 : (tall ? 0.2 : 0.17) * h;
    for (let n = 0; n < 24; n++) { g.font = `800 ${size}px ${this.font}`; rows = rowsOf(list, (x) => g.measureText(x).width, mw); if (rows.length * size * 1.16 <= maxH && rows.every((r) => r.w <= mw)) break; size *= 0.93; }
    const lh = size * 1.16, H = rows.length * lh, cx = side ? w * 0.74 : w / 2;
    const cy = big ? h * 0.47 : this.milk ? h * (tall ? 0.7 : 0.66) : side ? h * 0.46 : h * (tall ? 0.8 : 0.84);
    const out = Math.max(0, Math.min(1, (l.e + 0.02 - t) / 0.18)), hot = this.acc.map((v) => v + (255 - v) * 0.62), shake = rage > 0.3 ? rage * 7 * u : 0;
    g.textAlign = 'left'; g.textBaseline = 'middle';
    rows.forEach((r, n) => {
      let x = cx - r.w / 2; const y = cy - H / 2 + lh * (n + 0.5), sp = g.measureText(' ').width;
      for (const q of r.row) {
        const k = ease((t - q.t + 0.06) / 0.22), past = t > q.t + 0.6;
        const jx = shake * Math.sin(t * 91 + x), jy = shake * Math.sin(t * 77 + x * 1.7);
        g.globalAlpha = (0.16 + 0.84 * k) * out;
        g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 22 * u;
        g.fillStyle = rage > 0.45 && k > 0.4 ? '#ff5a44' : k > 0.4 && !past ? css(hot) : '#fff';
        g.fillText(q.text, x + jx, y + (1 - k) * 16 * u + jy);
        x += q.n + sp;
      }
    });
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.globalAlpha = 1;
  }

  free() { if (this.milk) this.milk.free(); if (this.gl) this.gl.getExtension('WEBGL_lose_context')?.loseContext(); this.milk = this.gl = this.P = null; }
}

/**
 * Лучший отрезок песни длиной secs: там, где тихое сменяется громким или начинается крик, и чтобы перемена
 * случилась в первой трети клипа. Начало — на сильной доле. Без карты — с трети песни.
 */
export function bestStart(map, secs, dur) {
  const end = Math.max(0, (dur || (map && map.dur) || 0) - secs);
  if (!end) return 0;
  const e = map && map.en;
  if (!e || e.length < 20) return Math.min(end, Math.round((dur || 0) * 0.33));
  const h = map.hr && map.hr.length ? map.hr : null, mean = (v, a, b) => { let s = 0, n = 0; for (let i = Math.max(0, Math.round(a * 2)); i < Math.min(v.length, b * 2); i++) { s += v[i]; n++; } return n ? s / n / 255 : 0; };
  let best = [-9, 0];
  for (let t = secs * 0.12; t <= end + secs * 0.5; t += 0.5) {
    const s = Math.max(0, Math.min(end, t - secs * 0.28));
    let q = (mean(e, t, t + 8) - mean(e, t - 6, t)) * 1.1 + mean(e, s, s + secs) * 0.9;
    if (h) q += Math.max(0, mean(h, t, t + 8) - mean(h, t - 6, t)) * 1.6;
    for (const d of map.drops || []) if (Math.abs(d.t - t) < 0.6) q += 0.35 * d.p;
    const sec = (map.sections || []).find((x) => Math.abs(x.s - t) < 1);
    if (sec && sec.k === 'chorus') q += 0.16;
    if (q > best[0]) best = [q, s];
  }
  return snapBar(map, best[1], end);
}
/** Ближайшая сильная доля. */
export function snapBar(map, t, end = Infinity) {
  const b = map && map.beats;
  if (!b || b.length < 8 || t < 0.3) return Math.min(end, Math.max(0, t));
  let r = t, d = 9;
  for (let i = map.bar || 0; i < b.length; i += 4) if (Math.abs(b[i] - t) < d && b[i] <= end) { d = Math.abs(b[i] - t); r = b[i]; }
  return d < 3 ? r : Math.min(end, t);
}
