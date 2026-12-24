// Рисованные текстуры: обложки-образцы, надписи на панели, этикетка, шкалы. И цвет света из обложки.
import * as THREE from './lib/three.module.js';
import { canvas, keep } from './hd.js';
import { drive, crawl } from './slice.js';
const cv = canvas;
const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const FONT = "'Onest','Segoe UI',system-ui,sans-serif";
function grain(g, S, a) { const [c, x] = cv(256), d = x.createImageData(256, 256), r = rng(9); for (let i = 0; i < d.data.length; i += 4) { const v = r() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); g.save(); g.globalAlpha = a; g.globalCompositeOperation = 'overlay'; g.fillStyle = g.createPattern(c, 'repeat'); g.fillRect(0, 0, S, S); g.restore(); }
const S = 1024;
export const COVERS = [
  { t: 'Полярная волна', a: 'Glow Demo', draw(g) {
    let b = g.createLinearGradient(0, 0, 0, S); b.addColorStop(0, '#05051c'); b.addColorStop(.6, '#0b1f3e'); b.addColorStop(1, '#0c2a3a'); g.fillStyle = b; g.fillRect(0, 0, S, S);
    const r = rng(5); g.fillStyle = '#fff'; for (let i = 0; i < 260; i++) { g.globalAlpha = r() * .8; const q = r() * 1.6 + .3; g.fillRect(r() * S, r() * S * .7, q, q); } g.globalAlpha = 1; g.globalCompositeOperation = 'lighter';
    const band = (y0, c1, c2, ph, h) => { for (let x = 0; x < S; x += 2) { const u = x / S, y = y0 + Math.sin(u * 5 + ph) * 70 + Math.sin(u * 13 + ph * 2) * 26, k = .55 + .45 * Math.sin(u * 31 + ph * 3) * Math.sin(u * 7 + ph), l = g.createLinearGradient(0, y - h * (.7 + .3 * k), 0, y + 26); l.addColorStop(0, 'rgba(0,0,0,0)'); l.addColorStop(.55, c2 + (.16 * k + .05) + ')'); l.addColorStop(.93, c1 + (.62 * k + .16) + ')'); l.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = l; g.fillRect(x, 0, 2, S); } };
    band(560, 'rgba(40,255,190,', 'rgba(120,60,255,', .4, 460); band(440, 'rgba(30,200,255,', 'rgba(230,40,200,', 2.3, 380); band(650, 'rgba(90,255,140,', 'rgba(30,120,255,', 4.1, 300);
    g.globalCompositeOperation = 'source-over'; [['#0a1c30', 760, 70, 3], ['#061220', 830, 60, 8], ['#02060d', 910, 40, 15]].forEach(([c, y, a, s]) => { const q = rng(s); g.fillStyle = c; g.beginPath(); g.moveTo(0, S); let h = y; for (let x = 0; x <= S; x += 16) { h += (q() - .5) * a * .5; h += (y - h) * .08; g.lineTo(x, h - Math.abs(Math.sin(x * .006 + s)) * a); } g.lineTo(S, S); g.fill(); }); } },
  { t: 'Жар', a: 'Glow Demo', draw(g) {
    let b = g.createLinearGradient(0, 0, S, S); b.addColorStop(0, '#3a0610'); b.addColorStop(1, '#7c1408'); g.fillStyle = b; g.fillRect(0, 0, S, S);
    const ball = (x, y, r, a, c, d) => { const q = g.createRadialGradient(x - r * .35, y - r * .45, r * .05, x, y, r); q.addColorStop(0, a); q.addColorStop(.55, c); q.addColorStop(1, d); g.fillStyle = q; g.shadowColor = 'rgba(20,0,0,.7)'; g.shadowBlur = 90; g.shadowOffsetY = 40; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.shadowColor = 'transparent'; };
    ball(610, 430, 330, '#ffd27a', '#ff6a1a', '#a11506'); ball(300, 700, 190, '#ff9a4a', '#d02a12', '#4a0610'); ball(790, 800, 92, '#fff0c0', '#ffb030', '#d05010');
    g.strokeStyle = 'rgba(255,220,170,.8)'; g.lineWidth = 3; g.beginPath(); g.ellipse(610, 430, 455, 120, -.42, 2.75, 6.75); g.stroke(); } },
  { t: 'Глубина', a: 'Glow Demo', draw(g) {
    g.fillStyle = '#02101f'; g.fillRect(0, 0, S, S); for (let i = 34; i > 0; i--) { const u = i / 34; g.beginPath(); for (let k = 0; k <= 180; k++) { const a = k / 180 * 6.2832, r = u * 640 * (1 + .13 * Math.sin(a * 3 + u * 5) + .07 * Math.sin(a * 5 - u * 9) + .03 * Math.sin(a * 11 + u * 20)); g.lineTo(560 + Math.cos(a) * r, 470 + Math.sin(a) * r * .92); }
      const q = 1 - u; g.fillStyle = `hsl(${212 - q * 42 + (q > .86 ? -10 : 0)},${88 - q * 6}%,${7 + q ** 1.35 * 62}%)`; g.shadowColor = 'rgba(0,10,30,.65)'; g.shadowBlur = 24; g.shadowOffsetY = 9; g.fill(); } g.shadowColor = 'transparent'; } },
  { t: 'Ночной трамвай', a: 'Glow Demo', draw(g) {
    let b = g.createLinearGradient(0, 0, 0, S); b.addColorStop(0, '#0a0418'); b.addColorStop(1, '#1a0630'); g.fillStyle = b; g.fillRect(0, 0, S, S); const r = rng(21), C = ['255,40,140', '40,200,255', '255,170,50', '160,70,255', '255,80,60']; g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 95; i++) { const x = r() * S, y = 250 + (r() + r()) * 260, q = 14 + r() * r() * 105, c = C[r() * 5 | 0], a = .1 + r() * .3, d = g.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, `rgba(${c},${a * .75})`); d.addColorStop(.86, `rgba(${c},${a})`); d.addColorStop(1, `rgba(${c},0)`); g.fillStyle = d; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); const l = g.createLinearGradient(0, y, 0, y + 420); l.addColorStop(0, `rgba(${c},${a * .35})`); l.addColorStop(1, `rgba(${c},0)`); g.fillStyle = l; g.fillRect(x - q * .25, y, q * .5, 420); }
    g.lineCap = 'round'; for (let i = 0; i < 9; i++) { const y = 700 + i * 26; g.strokeStyle = `rgba(${C[i % 5]},.5)`; g.lineWidth = 1.5 + i * .6; g.beginPath(); g.moveTo(-10, y + 70); g.bezierCurveTo(300, y - 60, 620, y + 130, S + 10, y - 40); g.stroke(); } } },
  { t: 'Соль', a: 'Glow Demo', draw(g) {
    g.fillStyle = '#d9d7d2'; g.fillRect(0, 0, S, S); const r = rng(3); for (let i = 0; i < 46; i++) { const y = 120 + i * 18; g.beginPath(); g.moveTo(130, y + 40); for (let x = 130; x <= S - 130; x += 5) { const u = (x - 512) / 210, e = Math.exp(-u * u); g.lineTo(x, y - e * (70 * r() + 60 * Math.sin(i * .7 + x * .02) + 40) * .9); } g.lineTo(S - 130, y + 40); g.fillStyle = '#d9d7d2'; g.fill(); g.strokeStyle = '#141414'; g.lineWidth = 3; g.stroke(); } g.fillStyle = '#d9d7d2'; g.fillRect(125, 948, 780, 40); } },
];
export function coverCanvas(i) { const [c, g] = cv(S); COVERS[i].draw(g); grain(g, S, .16); return c; }
export function fromImage(img) { const w = img.width, h = img.height, m = Math.min(w, h), S = Math.max(1024, Math.min(4096, m)), [c, g] = cv(S); g.drawImage(img, (w - m) / 2, (h - m) / 2, m, m, 0, 0, S, S); return c; }

// Сетка цветов обложки 12×12: тёмные места поддерживаем главным цветом, чтобы свет не пропадал
export const AN = 12;
export function ambient(canvas) {
  const [a, g] = cv(96); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, 96, 96); const [b, h] = cv(AN); h.imageSmoothingQuality = 'high'; h.drawImage(a, 0, 0, AN, AN);
  const d = h.getImageData(0, 0, AN, AN).data, lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, px = [], acc = [0, 0, 0]; let W = 0;
  const D = g.getImageData(0, 0, 96, 96).data;
  for (let i = 0; i < D.length; i += 4) { const c = [lin(D[i]), lin(D[i + 1]), lin(D[i + 2])], M = Math.max(...c), m = Math.min(...c), w = ((M - m) / (M + .02)) ** 2 * M + .002 * M; W += w; c.forEach((v, k) => acc[k] += v * w); }
  const nm = c => { const M = Math.max(...c, 1e-4); return c.map(v => v / M); }, sat = (c, k) => { const l = c[0] * .3 + c[1] * .55 + c[2] * .15; return c.map(v => Math.max(0, l + (v - l) * k)); };
  const A = nm(sat(acc.map(v => v / W), 1.5)), out = new Float32Array(AN * AN * 4), ss = (a, b, x) => (x = Math.min(1, Math.max(0, (x - a) / (b - a)))) * x * (3 - 2 * x);
  for (let y = 0; y < AN; y++) for (let x = 0; x < AN; x++) { const i = (y * AN + x) * 4, c = sat([lin(d[i]), lin(d[i + 1]), lin(d[i + 2])], 1.55), M = Math.max(...c), n = nm(c), k = ss(.02, .22, M), o = ((AN - 1 - y) * AN + x) * 4, L = Math.min(...n) * k, e = (.45 + .55 * Math.min(1, M) ** .45) * (1 - .5 * L); for (let j = 0; j < 3; j++) out[o + j] = (A[j] * .6 * (1 - k) + (n[j] * .8 + A[j] * .2) * k) * e; out[o + 3] = 1; }
  return { grid: out, accent: A };
}
export const tx = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return keep(t); };

export function drawLabel(g, cover, title, L = 1024, side = 'A') {
  const c = L / 2; g.save(); g.fillStyle = '#111'; g.fillRect(0, 0, L, L); g.drawImage(cover, 0, 0, L, L);
  g.beginPath(); g.arc(c, c, c * .985, 0, 7); g.lineWidth = L * .008; g.strokeStyle = 'rgba(255,255,255,.5)'; g.stroke();
  g.fillStyle = 'rgba(8,8,10,.80)'; g.beginPath(); g.arc(c, c, c * .985, .62, Math.PI - .62); g.closePath(); g.fill();
  g.fillStyle = '#f2f0ea'; g.textAlign = 'center'; let fs = L * .052; g.font = `600 ${fs}px ${FONT}`; const w = g.measureText(title).width; if (w > L * .62) { fs *= L * .62 / w; g.font = `600 ${fs}px ${FONT}`; } g.fillText(title, c, c * 1.70);
  g.font = `400 ${L * .026}px ${FONT}`; g.fillStyle = 'rgba(242,240,234,.75)'; g.fillText(`33⅓ об/мин   ·   сторона ${side}   ·   стерео`, c, c * 1.79);
  g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,.9)'; g.font = `700 ${L * .045}px ${FONT}`; g.textAlign = 'center'; g.fillText('GLOW', c, c * .27);
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, c * .33, 0, 7); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.arc(c, c, c * .335, 0, 7); g.stroke(); g.restore();
}
export function heightScale() { const [c, g] = cv(2048, 72); g.fillStyle = '#121315'; g.fillRect(0, 0, 2048, 72); g.strokeStyle = g.fillStyle = '#d9dade'; g.textAlign = 'center'; g.font = `500 26px ${FONT}`; for (let i = 0; i < 128; i++) { const x = i * 16 + 8, k = i % 8 === 0; g.lineWidth = k ? 3 : 1.6; g.beginPath(); g.moveTo(x, 72); g.lineTo(x, k ? 38 : 52); g.stroke(); if (k) g.fillText(((i / 8) % 16) * .5 + '', x, 28); } return tx(c); }
export function vtfScale() { const [c, g] = cv(2048, 122); g.fillStyle = '#0d0d0e'; g.fillRect(0, 0, 2048, 122); g.fillStyle = g.strokeStyle = '#ecebe6'; g.textAlign = 'center'; g.font = `600 50px ${FONT}`; for (let i = 0; i < 40; i++) { const x = i * 51.2 + 25, k = i % 5 === 0; g.lineWidth = k ? 6 : 3; g.beginPath(); g.moveTo(x, 122); g.lineTo(x, k ? 76 : 96); g.stroke(); if (k) g.fillText((i / 10).toFixed(i % 10 ? 1 : 0), x, 58); } return tx(c); }
export function cartLogo() { const [c, g] = cv(384, 128); g.fillStyle = '#e8c27a'; g.font = `700 92px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('G·One', 192, 68); return tx(c); }

// Шелкография на стекле панели
export function platePrint(W, D, k) {
  const [c, g] = cv(Math.round(W * k), Math.round(D * k)), X = x => (x + W / 2) * k, Y = z => (z + D / 2) * k, mm = k / 100;
  const ink = 'rgba(214,216,220,.92)', dim = 'rgba(190,193,200,.62)'; g.fillStyle = g.strokeStyle = ink;
  const txt = (s, x, z, h, al = 'center', w = 500, col = ink, ls = 0) => { g.fillStyle = col; g.textAlign = al; g.textBaseline = 'middle'; g.font = `${w} ${h * mm * 1.38}px ${FONT}`; try { g.letterSpacing = ls * mm + 'px'; } catch { } g.fillText(s, X(x), Y(z)); };
  const line = (x1, z1, x2, z2, w = .3, col = ink) => { g.strokeStyle = col; g.lineWidth = w * mm; g.beginPath(); g.moveTo(X(x1), Y(z1)); g.lineTo(X(x2), Y(z2)); g.stroke(); };
  txt('START · STOP', -2.2, 1.735, 2.1, 'center', 600, ink, .15);
  txt('33', 1.86, 1.665, 2.2, 'center', 600); txt('45', 2.15, 1.665, 2.2, 'center', 600);
  // питание
  { txt('ВЫКЛ', -1.965, 1.36, 1.4, 'center', 500, dim); txt('ВКЛ', -1.58, 1.665, 1.4, 'center', 500, dim); }
  // шкала питча
  const fx = 2.1, fz = .52, L = 1.08; for (let i = -40; i <= 40; i++) { const z = fz + i / 40 * L / 2, k5 = i % 5 === 0, k10 = i % 10 === 0; if (i) line(fx + .165, z, fx + .165 + (k10 ? .06 : k5 ? .045 : .026), z, k10 ? .45 : .26, k5 ? ink : dim); if (k10) txt(i === 0 ? '0' : (Math.abs(i) / 5) + '', fx + .262, z, 1.9, 'center', 500); }
  txt('+', fx + .2, fz + L / 2 + .095, 2.4); txt('−', fx + .2, fz - L / 2 - .095, 2.4); txt('ПИТЧ, %', fx, fz - .80, 1.7, 'center', 600, ink, .12); line(fx - .15, fz, fx - .137, fz, .4);
  // тонарм
  const px = 1.3, pz = -.98;
  txt('антискейтинг', px + .62, pz - .465 - .05, 1.5, 'center', 500, dim);
  txt('ВВЕРХ', px + .60, pz + .53, 1.4, 'center', 500, dim);
  txt('GLOW', -.6 + 1.52, -1.60, 3.6, 'left', 700, ink, .9); 
  txt('прямой привод · кварцевая стабилизация', -.6 + 1.52, -1.695, 1.35, 'left', 400, dim, .05);
  txt('45', -2.12, -1.165, 1.7, 'center', 600, dim);
  g.strokeStyle = 'rgba(190,193,200,.35)'; g.lineWidth = .22 * mm; g.beginPath(); g.arc(X(-.6), Y(.02), 1.765 * k, 0, 7); g.stroke();
  const t = tx(c); t.generateMipmaps = true; return t;
}

// ——— Кассетник ———
export function tapeLabel(g, cover, title, W = 1024, H = 460, side = 'A') {
  g.fillStyle = '#ece6da'; g.fillRect(0, 0, W, H); g.drawImage(cover, 0, 300, 1024, 460 * .62, 0, H * .30, W, H * .46);
  g.fillStyle = '#1a1816'; g.textBaseline = 'middle'; g.font = `700 74px ${FONT}`; g.textAlign = 'left'; g.fillText(side, 44, 72); let fs = 48; g.font = `600 ${fs}px ${FONT}`; const w = g.measureText(title).width; if (w > 760) g.font = `600 ${fs * 760 / w}px ${FONT}`; g.fillText(title, 130, 64);
  g.strokeStyle = 'rgba(26,24,22,.45)'; g.lineWidth = 2; for (const y of [98, 124]) { g.beginPath(); g.moveTo(130, y); g.lineTo(980, y); g.stroke(); }
  g.font = `600 30px ${FONT}`; g.fillText('GLOW', 44, H - 56); g.textAlign = 'right'; g.fillText('C-90   хром', 980, H - 56); g.fillStyle = '#c8401c'; g.fillRect(0, H - 24, W, 24);
}
export function tapePrint(W, D, k) {
  const [c, g] = cv(W * k, D * k), X = x => (x + W / 2) * k, Y = y => (D / 2 - (y - 1.01)) * k, mm = k / 100, ink = '#f1f1ee';
  const t = (s, x, y, h, w = 500, al = 'center', a = 1) => { g.globalAlpha = a; g.fillStyle = ink; g.textAlign = al; g.textBaseline = 'middle'; g.font = `${w} ${h * mm * 1.38}px ${FONT}`; try { g.letterSpacing = h * .06 * mm + 'px'; } catch { } g.fillText(s, X(x), Y(y)); g.globalAlpha = 1; };
  const ring = (x, y, r, n, h) => { g.strokeStyle = ink; for (let i = 0; i <= n; i++) { const a = (-135 + 270 * i / n) * Math.PI / 180, k5 = i % 5 === 0; g.lineWidth = (k5 ? .45 : .25) * mm; g.beginPath(); g.moveTo(X(x) + Math.sin(a) * r * k, Y(y) - Math.cos(a) * r * k); g.lineTo(X(x) + Math.sin(a) * (r + (k5 ? h : h * .6)) * k, Y(y) - Math.cos(a) * (r + (k5 ? h : h * .6)) * k); g.stroke(); } };
  t('GLOW', -.36, 1.775, 3.4, 700, 'left'); t('стереокассетная дека · три головки', 1.36, 1.775, 1.7, 400, 'right', .8);
  t('ГРОМКОСТЬ', 1.79, .95, 1.8, 600); ring(1.79, 1.33, .335, 40, .03);
  t('БАСЫ', 1.60, .40, 1.7, 600); t('ВЕРХА', 1.98, .40, 1.7, 600); ring(1.60, .63, .125, 20, .02); ring(1.98, .63, .125, 20, .02);
  t('ПИТАНИЕ', -1.86, .555, 1.5, 600); t('НАУШНИКИ', -.80, .555, 1.5, 600);
  ['ИЗВЛЕЧЬ', 'НАЗАД', 'ПУСК', 'ВПЕРЁД', 'СТОП'].forEach((s, i) => t(s, -.17 + i * .335, .375, 1.45, 600)); return tx(c);
}
// Вакуумный дисплей: уровни с пиками, спектр, счётчик, название
export class Vfd {
  constructor() { [this.c, this.g] = cv(1376, 496); this.t = tx(this.c); this.b = new Float32Array(26); this.p = new Float32Array(26); this.l = [0, 0]; this.k = [0, 0]; }
  draw(o) { // {lv:[l,r], spec:fn(i), title, time, dur, mode, on, acc:[r,g,b]}
    const { g } = this, col = o.acc.map(v => Math.round(255 * Math.min(1, .25 + .75 * v ** .45))), A = `rgb(${col})`, T = '#7df5e4', dim = 'rgba(125,245,228,.10)'; g.globalAlpha = 1; g.fillStyle = '#010304'; g.fillRect(0, 0, 1376, 496); if (!o.on) { this.t.needsUpdate = true; return; }
    for (let i = 0; i < 26; i++) { const v = o.spec(i); this.b[i] = v > this.b[i] ? v : Math.max(v, this.b[i] - .045); this.p[i] = Math.max(this.b[i], this.p[i] - .009); for (let j = 0; j < 14; j++) { const on = j < this.b[i] * 14, pk = Math.floor(this.p[i] * 13.99) === j && this.p[i] > .04; g.fillStyle = on || pk ? (j > 11 ? '#ff5a30' : A) : dim; g.fillRect(40 + i * 31, 262 - j * 15, 25, 10); } }
    for (let c = 0; c < 2; c++) { const v = o.lv[c]; this.l[c] = v > this.l[c] ? v : Math.max(v, this.l[c] - .03); this.k[c] = Math.max(this.l[c], this.k[c] - .006); const y = 310 + c * 52; g.fillStyle = T; g.font = `700 30px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('ЛП'[c], 40, y + 15); for (let i = 0; i < 48; i++) { const on = i < this.l[c] * 48, pk = Math.floor(this.k[c] * 47.9) === i && this.k[c] > .02; g.fillStyle = on || pk ? (i > 38 ? '#ff5a30' : T) : dim; g.fillRect(84 + i * 26.3, y, 21, 30); } }
    g.fillStyle = 'rgba(125,245,228,.75)'; g.font = `500 22px ${FONT}`; g.textAlign = 'center'; [['−40', 0], ['−20', 12], ['−10', 21], ['−5', 29], ['0', 38], ['+3', 43], ['+6 дБ', 46.4]].forEach(([s, i]) => g.fillText(s, 96 + i * 26.3, 432));
    const mm = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`; g.textAlign = 'right'; g.fillStyle = T; g.font = `700 96px ${FONT}`; g.fillText(mm(o.time), 1336, 98); g.font = `500 30px ${FONT}`; g.fillStyle = 'rgba(125,245,228,.8)'; g.fillText('осталось ' + mm(Math.max(0, o.dur - o.time)), 1336, 172);
    g.fillStyle = A; g.font = `600 34px ${FONT}`; let s = o.title; while (g.measureText(s).width > 420 && s.length > 4) s = s.slice(0, -2) + '…'; g.fillText(s, 1336, 222); g.textAlign = 'left'; g.font = `600 26px ${FONT}`; ['ПУСК', 'ПАУЗА', 'ПЕРЕМОТКА', 'ХРОМ', 'СТЕРЕО'].forEach((w, i) => { g.fillStyle = (i === o.mode || i > 2) ? (i ? T : A) : dim; g.fillText(w, [84, 200, 340, 560, 680][i], 470); });
    this.t.needsUpdate = true;
  }
}
// ——— Комната: стрелочные индикаторы и лицевая панель усилителя ———
export function vuFace() { const [c, g] = cv(640, 400); const b = g.createRadialGradient(320, 330, 30, 320, 300, 420); b.addColorStop(0, '#fff0c4'); b.addColorStop(1, '#c98f3c'); g.fillStyle = b; g.fillRect(0, 0, 640, 400); g.strokeStyle = g.fillStyle = '#17120c'; g.textAlign = 'center'; const P = (a, r) => [320 + Math.sin(a) * r, 400 - Math.cos(a) * r];
  [['−20', -.78], ['−10', -.46], ['−7', -.26], ['−5', -.08], ['−3', .14], ['0', .42], ['+3', .78]].forEach(([s, a], i) => { g.fillStyle = g.strokeStyle = i > 5 ? '#b3200f' : '#17120c'; g.lineWidth = 5; g.beginPath(); g.moveTo(...P(a, 268)); g.lineTo(...P(a, 296)); g.stroke(); g.font = `600 30px ${FONT}`; g.fillText(s, ...P(a, 314)); });
  g.lineWidth = 4; g.strokeStyle = '#17120c'; g.beginPath(); g.arc(320, 400, 268, -Math.PI / 2 - .78, -Math.PI / 2 + .42); g.stroke(); g.strokeStyle = '#b3200f'; g.lineWidth = 12; g.beginPath(); g.arc(320, 400, 264, -Math.PI / 2 + .42, -Math.PI / 2 + .80); g.stroke(); g.fillStyle = '#17120c'; g.font = `700 44px ${FONT}`; g.fillText('VU', 320, 250); return tx(c); }

// ковёр: рисунок под стиль комнаты, поверх — плетение
// готовые ковры общие для всех комнат
const RUGS = {}; export const rug = kind => RUGS[kind] ??= drive(rugG(kind));
export const rugA = async kind => RUGS[kind] ??= await crawl(rugG(kind));
export function* rugG(kind) {
  const [c, x] = cv(1764, 972), W = 1764, H = 972; const bg = s => { x.fillStyle = s; x.fillRect(0, 0, W, H); };
  const fr = (d, w, s) => { x.strokeStyle = s; x.lineWidth = w; x.strokeRect(d, d, W - 2 * d, H - 2 * d); };
  const dia = (X, Y, a, b, s) => { x.fillStyle = s; x.beginPath(); x.moveTo(X, Y - b); x.lineTo(X + a, Y); x.lineTo(X, Y + b); x.lineTo(X - a, Y); x.fill(); };
  if (kind === 'sca') { bg('#d9d0c0'); x.strokeStyle = '#3a3532'; x.lineWidth = 9; const a = 147, b = 121.5; for (let r = -1; r < 10; r++) for (let q = -1; q < 14; q++) { const X = q * a + (r % 2 ? a / 2 : 0), Y = r * b; x.beginPath(); for (let i = 0; i <= 20; i++) { const j = Math.sin(i * 2.7 + q * 5 + r) * 3; x.lineTo(X + a / 2 * i / 20 + j, Y + b * i / 20); } x.stroke(); x.beginPath(); for (let i = 0; i <= 20; i++) { const j = Math.sin(i * 2.1 + q * 3 + r * 2) * 3; x.lineTo(X + a / 2 * i / 20 + j, Y - b * i / 20); } x.stroke(); } }
  else if (kind === 'lof') { bg('#4a4742'); for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${Math.random() < .5 ? '20,19,18' : '150,140,125'},${.03 + Math.random() * .07})`; const X = Math.random() * W, Y = Math.random() * H; x.fillRect(X, Y, 20 + Math.random() * 190, 2 + Math.random() * 5); } for (const [X, w, s] of [[150, 46, '#a4482c'], [215, 14, '#c9b79a'], [W - 196, 46, '#a4482c'], [W - 229, 14, '#c9b79a']]) { x.fillStyle = s; x.globalAlpha = .82; x.fillRect(X, 0, w, H); x.globalAlpha = 1; } }
  else if (kind === 'neo') { bg('#101117'); x.lineWidth = 5; for (let i = 0; i < 9; i++) { x.strokeStyle = i % 3 ? '#20232d' : '#39404f'; const d = 40 + i * 50; x.beginPath(); x.moveTo(d, d * .4 + 60); x.lineTo(d + 120, d * .4); x.lineTo(W - d, d * .4); x.lineTo(W - d, H - d * .4 - 60); x.lineTo(W - d - 120, H - d * .4); x.lineTo(d, H - d * .4); x.closePath(); x.stroke(); } }
  else {
  x.fillStyle = '#5a2a22'; x.fillRect(0, 0, W, H); fr(14, 10, '#20181a'); fr(62, 62, '#1d2a38'); fr(33, 5, '#c9a878'); fr(98, 5, '#c9a878'); fr(118, 6, '#20181a');
  const dia = (X, Y, a, b, s) => { x.fillStyle = s; x.beginPath(); x.moveTo(X, Y - b); x.lineTo(X + a, Y); x.lineTo(X, Y + b); x.lineTo(X - a, Y); x.fill(); };
  for (let i = 0; i < 40; i++) { const X = 62 + (W - 124) * (i + .5) / 40; for (const Y of [66, H - 66]) { dia(X, Y, 15, 20, '#b98a56'); dia(X, Y, 7, 10, '#5a2a22'); } } for (let i = 1; i < 20; i++) { const Y = 62 + (H - 124) * (i + .5) / 21; for (const X of [66, W - 66]) { dia(X, Y, 20, 15, '#b98a56'); dia(X, Y, 10, 7, '#5a2a22'); } }
  for (let i = 0; i < 5; i++) { const X = W * (i + .5) / 5 * .82 + W * .09; [[128, 300, '#20181a'], [118, 280, '#c9a878'], [110, 262, '#1d2a38'], [84, 200, '#7a3a2a'], [72, 172, '#c9a878'], [64, 154, '#5a2a22'], [34, 82, '#1d2a38'], [16, 40, '#c9a878']].forEach(([a, b, s]) => dia(X, H / 2, a, b, s)); }
  for (let i = 0; i < 6; i++) for (const Y of [205, H - 205]) { const X = W * i / 5 * .82 + W * .09; dia(X, Y, 44, 70, '#c9a878'); dia(X, Y, 36, 58, '#20181a'); dia(X, Y, 14, 24, '#b98a56'); } }
  yield; for (let y0 = 0; y0 < H; y0 += 54, yield) { const d = x.getImageData(0, y0, W, 54), p = d.data; for (let Y = y0, i = 0; Y < y0 + 54; Y++) for (let X = 0; X < W; X++, i += 4) { const k = (.74 + .26 * (((X >> 1) + (Y >> 1)) % 2 ? 1 : .4)) * (.86 + .28 * Math.random()) * (.94 + .06 * Math.sin(Y * .21 + Math.sin(X * .01) * 2)); p[i] *= k; p[i + 1] *= k; p[i + 2] *= k; } x.putImageData(d, 0, y0); } return tx(c); }
// абстрактные постеры и поверхность луны
export function poster(k) {
  const [c, x] = cv(730, 1000); x.fillStyle = '#ece5d8'; x.fillRect(0, 0, 730, 1000); x.fillStyle = '#e2d8c6'; x.fillRect(80, 90, 570, 820); x.save(); x.beginPath(); x.rect(80, 90, 570, 820); x.clip();
  const el = (a, b, r, s, ry = r) => { x.fillStyle = s; x.beginPath(); x.ellipse(a, b, r, ry, 0, 0, 7); x.fill(); };
  if (!k) { el(400, 330, 150, '#c4673f'); x.fillStyle = '#2f4a44'; x.beginPath(); x.moveTo(80, 640); x.bezierCurveTo(240, 480, 380, 700, 650, 540); x.lineTo(650, 910); x.lineTo(80, 910); x.fill(); x.fillStyle = '#d9a35c'; x.beginPath(); x.moveTo(80, 780); x.bezierCurveTo(260, 660, 430, 860, 650, 700); x.lineTo(650, 910); x.lineTo(80, 910); x.fill(); }
  else { x.strokeStyle = '#26302f'; x.lineWidth = 5; for (let i = 0; i < 9; i++) { x.beginPath(); x.arc(365, 910, 90 + i * 34, Math.PI, 0); x.stroke(); } el(365, 330, 105, '#26302f'); el(400, 300, 105, '#e2d8c6'); x.fillStyle = '#c4673f'; x.fillRect(80, 850, 570, 60); }
  x.restore(); const d = x.getImageData(0, 0, 730, 1000), p = d.data; for (let i = 0; i < p.length; i += 4) { const n = (Math.random() - .5) * 13; p[i] += n; p[i + 1] += n; p[i + 2] += n; } x.putImageData(d, 0, 0); return tx(c);
}
export function moon() {
  const [c, x] = cv(1024, 512); x.fillStyle = '#c9ccd6'; x.fillRect(0, 0, 1024, 512); let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 60; i++) { const X = r() * 1024, Y = 90 + r() * 330, R = 20 + r() * 90, g = x.createRadialGradient(X, Y, 0, X, Y, R); g.addColorStop(0, `rgba(96,100,118,${.2 + r() * .3})`); g.addColorStop(1, 'rgba(96,100,118,0)'); x.fillStyle = g; x.fillRect(X - R, Y - R, 2 * R, 2 * R); }
  for (let i = 0; i < 420; i++) { const X = r() * 1024, Y = r() * 512, R = 1.5 + r() ** 5 * 26; x.fillStyle = `rgba(110,114,130,${.2 + r() * .3})`; x.beginPath(); x.arc(X, Y, R, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth = Math.max(.8, R * .14); x.beginPath(); x.arc(X, Y, R, 2.4, 5.4); x.stroke(); }
  return tx(c);
}
