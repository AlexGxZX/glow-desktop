// Glow для ПК — objview.js: рисует свои слои стиля (objects.js) в окне и на экране плеера.
// Пока слоёв нет, здесь не работает ничего: ни элементов, ни цикла кадров.

import { FONT_STACKS } from './fonts.js';
import { asset, isFull } from './objects.js';
import { curTrack, engine, settings } from './state.js';
import { picSrc } from './util.js';

let ownId = '', face = null;
function ownFont(id) {
  if (id === ownId) return;
  ownId = id;
  if (face) { document.fonts.delete(face); face = null; }
  const d = asset(id);
  if (!d) return;
  const f = face = new FontFace('Glow Own', `url(${d})`);
  document.fonts.add(f); f.load().catch((e) => console.warn('font', e));
}

// ================= Рисование =================

const col = (c, k) => ({ accent: 'var(--accent)', second: 'var(--second)', text: 'var(--text)', none: 'transparent' }[c] || k);
const al = (c, p) => `color-mix(in srgb, ${c} ${Math.round(Math.max(0, Math.min(1, p)) * 100)}%, transparent)`;
const U = '1cqmax';
const fade = (q) => (q > 0 ? `radial-gradient(closest-side, #000 ${Math.round((1 - q) * 100)}%, transparent)` : '');

function pattern(o, c) {
  const s = o.p, w = o.q;
  switch (o.v) {
    case 'dots': return [`radial-gradient(circle, ${c} ${w}px, transparent ${w + 0.7}px)`, `${s}px ${s}px`];
    case 'lines': return [`repeating-linear-gradient(${o.rot}deg, ${c} 0 ${w}px, transparent ${w}px ${s}px)`, ''];
    case 'cross': return [`repeating-linear-gradient(${45 + o.rot}deg, ${c} 0 ${w}px, transparent ${w}px ${s}px), repeating-linear-gradient(${-45 + o.rot}deg, ${c} 0 ${w}px, transparent ${w}px ${s}px)`, ''];
    case 'rings': return [`repeating-radial-gradient(circle at ${o.x}% ${o.y}%, ${c} 0 ${w}px, transparent ${w + 0.7}px ${s}px)`, ''];
    case 'weave': return [`radial-gradient(circle at 50% 100%, transparent ${s * 0.5 - w}px, ${c} ${s * 0.5 - w + 0.5}px ${s * 0.5}px, transparent ${s * 0.5 + 0.5}px)`, `${s}px ${s * 0.5}px`];
    default: return [`linear-gradient(${c} ${w}px, transparent ${w}px), linear-gradient(90deg, ${c} ${w}px, transparent ${w}px)`, `${s}px ${s}px`];
  }
}

/** Стиль слоя: внешняя коробка (место) и краска. */
function styleOf(o) {
  const c = col(o.c, o.k), d = col(o.c2, o.k2), full = isFull(o), out = [`opacity: ${o.o}`], ink = [];
  if (o.mix !== 'normal') out.push(`mix-blend-mode: ${o.mix}`);
  if (full) out.push(o.v === 'win' && o.b ? `inset: -${o.b}px` : 'inset: 0'); else {
    out.push(`left: ${o.x}%; top: ${o.y}%`);
    if (o.t === 'text') out.push('width: max-content; height: auto'); else out.push(`width: calc(${o.s} * ${U}); height: max(1px, calc(${(o.s * o.r).toFixed(3)} * ${U}))`);
    out.push(`transform: translate(-50%, -50%) rotate(${o.rot}deg)`);
  }
  if (o.b) ink.push(`filter: blur(${o.b}px)`);
  const lines = {
    glow: () => ink.push(`background: radial-gradient(closest-side, ${c}, ${al(c, 0.42)} ${Math.round(18 + (1 - o.p) * 50)}%, ${al(c, 0.12)} ${Math.round(56 + (1 - o.p) * 34)}%, transparent)`),
    beam: () => { const a = 50 - o.p * 50, m = o.q * 30; ink.push(`background: linear-gradient(${c}, ${al(c, 0.35)} 45%, transparent)`, `clip-path: polygon(${a}% 0, ${100 - a}% 0, 100% 100%, 0 100%)`, `filter: blur(${Math.round(m + o.b)}px)`); },
    tube: () => ink.push(`border-radius: 99px; background: linear-gradient(90deg, color-mix(in srgb, ${c} 45%, #fff), color-mix(in srgb, ${d === 'transparent' ? c : d} 45%, #fff))`, o.p ? `box-shadow: 0 0 ${4 + o.p * 8}px ${c}, 0 0 ${12 + o.p * 34}px ${al(c, 0.4 + o.p * 0.6)}, 0 0 ${40 + o.p * 90}px ${al(c, o.p * 0.7)}` : ''),
    ring: () => ink.push(`border-radius: 50%; border: ${o.p}px solid ${c}`, o.q ? `box-shadow: 0 0 ${6 + o.q * 40}px ${al(c, o.q)}, inset 0 0 ${6 + o.q * 40}px ${al(c, o.q)}` : ''),
    box: () => ink.push(`border-radius: ${o.p}px`, o.v === 'line' ? `border: 2px solid ${c}` : o.v === 'glass' ? `background: ${al(c, 0.16)}; backdrop-filter: blur(18px) saturate(1.4); box-shadow: inset 0 1px 0 rgb(255 255 255 / .3)` : `background: linear-gradient(160deg, ${c}, ${d})`, o.q && o.v !== 'glass' ? `box-shadow: 0 0 ${10 + o.q * 80}px ${al(c, o.q)}` : ''),
    grad: () => ink.push(`background: linear-gradient(${o.rot}deg, ${c} ${o.p * 100}%, ${d} ${o.q * 100}%)`),
    pat: () => { const [i, sz] = pattern(o, c); ink.push(`background-image: ${i}`, sz ? `background-size: ${sz}; background-position: center` : ''); },
    img: () => {
      const u = asset(o.img), d1 = `color-mix(in srgb, var(--bg) ${Math.round(o.dk * 100)}%, transparent)`, win = o.v === 'win';
      ink.push(u ? `background: ${o.dk ? `linear-gradient(${d1}, ${d1}), ` : ''}url("${u}") ${win ? `${o.x}% ${o.y}%` : 'center'} / ${o.v === 'contain' ? 'contain' : 'cover'} no-repeat` : 'background: rgb(255 255 255 / .12)', `border-radius: ${o.p}px`);
      if (win && o.zm > 1) ink.push(`transform: scale(${o.zm}); transform-origin: ${o.x}% ${o.y}%`);
      if (o.st !== 1) ink.push(`filter: ${o.b ? `blur(${o.b}px) ` : ''}saturate(${o.st})`);
      const m = fade(o.q); if (m) ink.push(`-webkit-mask: ${m}`);
    },
    cover: () => { ink.push(`background: ${coverUrl ? `url("${coverUrl}") center / cover` : 'var(--surface)'}`, `border-radius: ${o.p}px`); const m = fade(o.q); if (m) ink.push(`-webkit-mask: ${m}`); },
    text: () => ink.push(`font: 700 calc(${o.s} * ${U}) / 1.05 ${FONT_STACKS[o.font] || FONT_STACKS.inter}; letter-spacing: ${o.q}em; white-space: pre`, o.v === 'line' ? `color: transparent; -webkit-text-stroke: max(1px, .018em) ${c}` : `color: ${c}`, o.p ? `text-shadow: 0 0 ${0.04 + o.p * 0.06}em ${al(c, o.p)}, 0 0 ${0.12 + o.p * 0.4}em ${al(c, o.p)}` : ''),
    spec: () => {},
  };
  lines[o.t]();
  if (full && o.v !== 'win' && o.s < 200) out.push(`-webkit-mask: radial-gradient(circle calc(${o.s} * ${U}) at ${o.x}% ${o.y}%, #000 ${o.t === 'pat' ? 20 : 45}%, transparent)`);
  const an = o.mv === 'none' ? '' : `animation: ob-${o.mv} ${({ drift: 26, breathe: 7, spin: 40, sway: 9, flicker: 6 }[o.mv] / o.ms).toFixed(1)}s ${o.mv === 'spin' ? 'linear' : o.mv === 'flicker' ? 'steps(1)' : 'ease-in-out'} infinite`;
  return [out.filter(Boolean).join('; '), an, ink.filter(Boolean).join('; ')];
}

const hosts = {}; // under|now|over → элемент
let list = [], sig = '', coverUrl = '', coverOf = '', raf = 0, light = null, els = [], env = 0, last = 0, m = [0, 0], mouseOn = false, fontKey = '';

export function mountObjects() {
  if (hosts.app) return;
  const mk = (el) => { el.className = 'kit-objs'; el.setAttribute('aria-hidden', 'true'); return el; };
  hosts.app = mk(document.createElement('div')); hosts.now = mk(document.createElement('div')); hosts.over = mk(document.createElement('div'));
  document.querySelector('body > .kit-bg').append(hosts.app); document.querySelector('.now > .kit-bg').append(hosts.now);
  document.querySelector('.kit-air').before(hosts.over); hosts.over.classList.add('over');
  addEventListener('resize', () => { if (els.length) draw(true); });
}

const mouse = (e) => { m = [(e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1]; wake(); };

/** Поставить слои стиля. Зовётся из applyTheme при каждой перекраске, поэтому дерево меняется только по делу. */
export function syncObjects(layers) {
  if (!hosts.app && !document.querySelector('body > .kit-bg')) return;
  mountObjects();
  ownFont((layers && layers.text && layers.text.own) || '');
  list = ((layers && layers.objs && layers.objs.list) || []).filter((o) => o.on);
  light = layers && layers.light && layers.light.re && layers.light.re !== 'none' ? layers.light : null;
  const t = curTrack(), c = t && t.cover ? picSrc(t.cover, 1024) : '';
  coverUrl = c.replace(/["\\\n]/g, encodeURIComponent);
  const s = list.map((o) => `${o.id}${o.t}${o.w}${o.z}`).join();
  if (s !== sig) {
    sig = s; els = [];
    for (const h of Object.values(hosts)) h.textContent = '';
    for (const o of list) for (const h of o.z === 'over' ? ['over'] : o.w === 'both' ? ['app', 'now'] : [o.w]) {
      const el = document.createElement('i'); el.className = `ob ob-${o.t}`; el.dataset.w = o.w; el.dataset.id = o.id;
      el.innerHTML = `<em><u>${o.t === 'spec' ? '<canvas></canvas>' : '<b></b>'}</u></em>`;
      hosts[h].append(el); els.push({ o, el, em: el.firstChild, u: el.querySelector('u'), b: el.querySelector('b, canvas'), css: '' });
    }
  }
  for (const e of els) {
    e.o = list.find((o) => o.id === e.o.id);
    const [out, an, ink] = styleOf(e.o), k = out + an + ink + e.o.txt;
    if (k === e.css) continue;
    e.css = k; e.el.style.cssText = out; e.em.style.cssText = an; e.b.style.cssText = ink; e.u.style.cssText = '';
    if (e.o.t === 'text') e.b.textContent = e.o.txt;
  }
  const needMouse = list.some((o) => o.re === 'mouse');
  if (needMouse !== mouseOn) { mouseOn = needMouse; (needMouse ? addEventListener : removeEventListener)('pointermove', mouse, { passive: true }); }
  if (!light) for (const l of document.querySelectorAll('.kit-lamps, .kit-blinds')) l.style.opacity = '';
  draw(true); wake();
}

const calm = () => settings.animations === false || matchMedia('(prefers-reduced-motion: reduce)').matches;
const busy = () => light || list.some((o) => o.t === 'spec' || (o.re !== 'none' && o.re !== 'mouse'));
function wake() { if (!raf && (els.length || light)) raf = requestAnimationFrame(loop); }
function loop(now) {
  raf = 0;
  if (document.hidden) return;
  draw(false, now);
  if (engine.playing ? busy() : env > 0.01) raf = requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
setInterval(() => { if (!raf && engine.playing && busy()) wake(); }, 700);

// Песни сведены плотно, поэтому отклик меряется от тихого до громкого места последних секунд, а не от нуля.
const LO = { bass: 0, mid: 0, high: 0, level: 0 }, HI = { bass: 0.3, mid: 0.3, high: 0.2, level: 0.3 };
const V = { bass: 0, mid: 0, high: 0, level: 0, beat: 0, track: 0 };
function draw(force, now = performance.now()) {
  const dt = Math.min(0.1, (now - last) / 1000) || 0.016; last = now;
  const on = engine.playing && !calm();
  if (on && busy()) {
    const lv = engine.levels();
    if (lv.beat) V.beat = Math.min(1, 0.6 + lv.beat * 0.4);
    for (const k of ['bass', 'mid', 'high', 'level']) { const y = lv[k] || 0; LO[k] = y < LO[k] ? y : LO[k] + (y - LO[k]) * dt * 0.35; HI[k] = y > HI[k] ? y : HI[k] + (y - HI[k]) * dt * 0.35; const x = Math.max(0, Math.min(1, (y - LO[k]) / Math.max(0.12, HI[k] - LO[k]))); V[k] += (x * x - V[k]) * (x * x > V[k] ? 0.5 : 0.14); }
  } else for (const k of ['bass', 'mid', 'high', 'level']) V[k] *= Math.exp(-dt * 4);
  V.beat *= Math.exp(-dt * 5);
  V.track = Math.max(0, Math.min(1, (engine.time || 0) / (engine.duration || 1)));
  env = V.bass + V.mid + V.high + V.beat;
  for (const { o, el, u, b } of els) {
    if (!el.isConnected) continue;
    const a = o.ra;
    if (o.re === 'mouse') u.style.transform = calm() ? '' : `translate(${(m[0] * a * 60).toFixed(1)}px, ${(m[1] * a * 60).toFixed(1)}px)`;
    else if (o.re !== 'none') {
      const v = V[o.re];
      if (o.rt === 'o') u.style.opacity = (a >= 0 ? 1 - a + a * v : 1 + a * v).toFixed(3);
      else u.style.transform = o.rt === 's' ? `scale(${Math.max(0.02, 1 + a * v).toFixed(4)})` : o.rt === 'y' ? `translateY(${(-a * v * 160).toFixed(1)}px)` : `rotate(${(a * v * (o.re === 'track' ? 360 : 60)).toFixed(2)}deg)`;
    }
    if (o.t === 'spec') spectrum(o, b, force);
  }
  if (light) { const v = (light.ra >= 0 ? 1 - light.ra + light.ra * V[light.re] : 1 + light.ra * V[light.re]).toFixed(3); for (const l of document.querySelectorAll('.kit-lamps, .kit-blinds')) l.style.opacity = l.classList.contains('kit-blinds') && !l.closest('.now') ? v * 0.5 : v; }
}

const smooth = new Map();
function spectrum(o, cv, force) {
  const w0 = cv.offsetWidth, h0 = cv.offsetHeight;
  if (!w0 || !h0 || (!force && !engine.playing && env < 0.01)) return;
  const k = Math.min(devicePixelRatio || 1, 1400 / w0), w = Math.round(w0 * k), h = Math.round(h0 * k), x = cv.getContext('2d'), n = o.p | 0;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } else x.clearRect(0, 0, w, h);
  const cs = getComputedStyle(document.body), pick = (c, own) => (c === 'own' ? own : c === 'none' ? cs.getPropertyValue('--accent') : cs.getPropertyValue(`--${c}`)).trim();
  const g = o.v === 'ring' ? x.createLinearGradient(0, 0, w, h) : x.createLinearGradient(0, h, 0, 0);
  try { g.addColorStop(0, pick(o.c, o.k)); g.addColorStop(1, pick(o.c2, o.k2)); } catch { g.addColorStop(0, '#fff'); }
  const sp = engine.spectrum(n), was = smooth.get(cv) || [], rest = 0.05;
  const val = sp.map((v, i) => { const p = was[i] || 0; return v > p ? p + (v - p) * 0.6 : p * 0.9; });
  smooth.set(cv, val);
  x.fillStyle = x.strokeStyle = g; x.lineCap = x.lineJoin = 'round';
  if (o.v === 'wave') {
    x.lineWidth = 1 + o.q * 8 * k; x.beginPath();
    for (let i = 0; i <= n * 2; i++) { const j = Math.min(n - 1, Math.abs(i - n)), y = h / 2 - (i % 2 ? 1 : -1) * (val[j] * 0.85) * (h / 2 - x.lineWidth); i ? x.lineTo((i / (n * 2)) * w, y) : x.moveTo(0, y); }
    x.stroke();
  } else if (o.v === 'ring') {
    const R = Math.min(w, h) / 2, r0 = R * 0.62;
    x.lineWidth = Math.max(1, (2 * Math.PI * r0 / n) * (0.15 + o.q * 0.75));
    for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI - Math.PI / 2, q = val[i < n / 2 ? i * 2 : (n - 1 - i) * 2 + 1] || 0, e = r0 + (R - r0 - x.lineWidth) * Math.max(rest, q); x.beginPath(); x.moveTo(w / 2 + Math.cos(a) * r0, h / 2 + Math.sin(a) * r0); x.lineTo(w / 2 + Math.cos(a) * e, h / 2 + Math.sin(a) * e); x.stroke(); }
  } else {
    const st = w / n, bw = Math.max(1, st * (0.15 + o.q * 0.8));
    for (let i = 0; i < n; i++) { const q = Math.max(rest, val[i]) * h; x.beginPath(); x.roundRect(i * st + (st - bw) / 2, h - q, bw, q, Math.min(bw / 2, 4 * k)); x.fill(); }
  }
}
