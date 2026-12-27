// Glow для ПК — glass.js (1.37): настоящее стекло. Для каждой панели считается карта преломления по
// форме её края (закон Снеллиуса для выпуклой фаски): фон у кромки выгибается, как под линзой, а
// красный, зелёный и синий преломляются по-разному — отсюда радужный край. Блик следует за мышью.

import { bend } from './pure.js';
import { S, settings } from './state.js';
import { STYLES } from './theme.js';
import { $, $$ } from './util.js';

const PANELS = '#playerbar, #queue, #menu, .modal, #scroll-head, #editor, .wall-info, .tips-offer, .help-pop, #toast';
const NS = 'http://www.w3.org/2000/svg';
const maps = new Map(); // размер и скругление → фильтр
let svg = null, seq = 0, ro = null, raf = 0;
const pt = { x: -999, y: -999 };

/** Стекло подходит стилям, у которых панели и так прозрачные; остальные сохраняют свой материал. */
export function glassOn() {
  const m = settings.realGlass || 'auto', st = STYLES[settings.style] || {}, b = STYLES[st.base] || {};
  if (m === 'off' || S.mini) return false;
  return m === 'all' || !!(st.liquid || st.glass || st.blur || st.holoStyle || b.liquid || b.blur || ['aura', 'dynamic'].includes(settings.style) || ['aura', 'dynamic'].includes(st.base));
}
const refracts = () => glassOn() && settings.quality !== 'low';

function mapUrl(w, h, rad, bezel) {
  const k = w * h > 260000 ? 0.5 : 1, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data;
  const top = bend(0.06), lut = Float32Array.from({ length: 128 }, (_, i) => Math.min(1, bend(i / 127) / top));
  const hx = w / 2, hy = h / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = (x + 0.5) / k - hx, py = (y + 0.5) / k - hy;
    const qx = Math.abs(px) - (hx - rad), qy = Math.abs(py) - (hy - rad);
    const inside = rad - (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0));
    let dx = 0, dy = 0;
    if (inside < bezel) {
      const f = lut[Math.max(0, Math.min(127, Math.round((inside / bezel) * 127)))];
      let nx, ny;
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; } else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
      dx = -Math.sign(px) * nx * f; dy = -Math.sign(py) * ny * f;
    }
    const o = (y * W + x) * 4;
    d[o] = Math.round(127.5 + dx * 127); d[o + 1] = Math.round(127.5 + dy * 127); d[o + 2] = 128; d[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c.toDataURL();
}

const node = (name, a) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };

function filterFor(w, h, rad) {
  const key = `${w}x${h}r${rad}`;
  if (maps.has(key)) return maps.get(key).id;
  if (!svg) { svg = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }); document.body.appendChild(svg); }
  const bezel = Math.min(30, h / 2.4, w / 2.4), S0 = bezel * 2.5;
  const f = node('filter', { id: `rg${++seq}`, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', x: 0, y: 0, width: w, height: h, 'color-interpolation-filters': 'sRGB' });
  f.append(node('feImage', { href: mapUrl(w, h, rad, bezel), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'm' }));
  // Дисперсия: три цвета — три силы преломления.
  [['r', 1, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['g', 1.12, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['b', 1.25, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']].forEach(([c, s, m]) => {
    f.append(node('feDisplacementMap', { in: 'SourceGraphic', in2: 'm', scale: (S0 * s).toFixed(1), xChannelSelector: 'R', yChannelSelector: 'G', result: `d${c}` }),
      node('feColorMatrix', { in: `d${c}`, type: 'matrix', values: m, result: c }));
  });
  f.append(node('feBlend', { in: 'r', in2: 'g', mode: 'screen', result: 'rg' }), node('feBlend', { in: 'rg', in2: 'b', mode: 'screen' }));
  svg.appendChild(f);
  maps.set(key, f);
  if (maps.size > 14) { const [k, old] = maps.entries().next().value; maps.delete(k); old.remove(); } // старые размеры не копим
  return f.id;
}

function fit(el) {
  if (!el.isConnected) return;
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!w || !h) return;
  if (!refracts()) { el.style.removeProperty('--lens'); el._rg = ''; return; }
  const rad = Math.min(Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0), Math.floor(Math.min(w, h) / 2));
  const key = `${w}x${h}r${rad}`;
  if (el._rg === key && maps.has(key)) return;
  el._rg = key;
  el.style.setProperty('--lens', `url(#${filterFor(w, h, rad)})`);
}

const wait = new Map();
/** Размер меняется плавно (открывается очередь) — карту считаем, когда он устоялся. */
function later(el) { clearTimeout(wait.get(el)); wait.set(el, setTimeout(() => { wait.delete(el); fit(el); }, el._rg ? 90 : 0)); }

export function glassScan() {
  const on = glassOn();
  document.body.classList.toggle('rglass', on);
  if (!on) return;
  if (!ro) ro = new ResizeObserver((es) => { for (const e of es) later(e.target); });
  for (const el of $$(PANELS)) { if (!el._gl) { el._gl = true; ro.observe(el); } fit(el); }
}

function shine() {
  raf = 0;
  if (!document.body.classList.contains('rglass')) return;
  // Сначала все места, потом запись: иначе страница раскладывалась заново на каждой панели.
  for (const [el, r] of [...$$(PANELS)].filter((p) => p.offsetWidth).map((p) => [p, p.getBoundingClientRect()])) {
    const x = pt.x - r.left, y = pt.y - r.top;
    const far = Math.hypot(Math.max(0, -x, x - r.width), Math.max(0, -y, y - r.height));
    const k = Math.max(0, 1 - far / 420);
    if (!k && !el._k) continue;
    el._k = k;
    el.style.setProperty('--gx', `${x.toFixed(0)}px`); el.style.setProperty('--gy', `${y.toFixed(0)}px`);
    el.style.setProperty('--gk', k.toFixed(2));
    el.style.setProperty('--ga', `${(Math.atan2(y - r.height / 2, x - r.width / 2) * 57.3 + 90).toFixed(0)}deg`);
  }
}

/** Кромка и блик лежат внутри панели: при прокрутке длинного окна они должны стоять на месте. */
const ride = (el) => el.style.setProperty('--sy', `${el.scrollTop}px`);
/** Содержимое стало короче: сдвинутая кромка не должна держать пустое место внизу. */
function settle() {
  for (const el of $$('.modal, .menu')) {
    if (!el.scrollTop) continue;
    el.style.setProperty('--sy', '0px');
    ride(el); // чтение scrollTop пересчитывает высоту
  }
}

export function initGlass() {
  document.addEventListener('scroll', (e) => { if (e.target !== document && e.target.matches(PANELS)) ride(e.target); }, { capture: true, passive: true });
  document.addEventListener('click', () => requestAnimationFrame(settle));
  window.addEventListener('pointermove', (e) => { pt.x = e.clientX; pt.y = e.clientY; if (!raf) raf = requestAnimationFrame(shine); }, { passive: true });
  // Меню и окна появляются на ходу.
  const mo = new MutationObserver(() => glassScan());
  mo.observe($('#modal-root'), { childList: true, subtree: false });
  mo.observe($('#content'), { childList: true });
  mo.observe(document.body, { childList: true });
  mo.observe($('#menu'), { attributes: true, attributeFilter: ['class'], childList: true });
  glassScan();
}
