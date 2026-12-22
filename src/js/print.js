// Glow для ПК — print.js (1.39): почерк трека. Каждая песня рисует свою линию из своего звука
// (printPath в pure.js): на полосе перемотки, в списках, на карточках альбомов.

import { printPath } from './pure.js';
import { mapNow, onMap, printOf, wantPrints } from './songmap.js';
import { S, engine, settings } from './state.js';
import { $ } from './util.js';

export const printsOn = () => settings.trackPrint !== false;

const cache = new Map();
function path(key, p, w, h) {
  const k = `${key}|${w}|${h}`;
  let d = cache.get(k);
  if (!d) {
    d = printPath(p, w, h, { fine: 11 });
    cache.set(k, d);
    if (cache.size > 600) cache.delete(cache.keys().next().value);
  }
  return d;
}

/** Почерк в строке списка: пусто, если трек ещё не послушан. */
export function rowPrint(t) {
  if (!printsOn()) return '';
  const p = printOf(t.path);
  return p ? `<svg class="r-print" viewBox="0 0 150 34" aria-hidden="true"><path d="${path(t.path, p, 150, 34)}"/></svg>` : '';
}

export const askRows = (list) => { if (printsOn()) wantPrints(list.map((t) => t.path)); };

/** Маска полосы перемотки. null — карты ещё нет, остаётся волна. */
export function seekPrint() {
  const m = settings.seekLook === 'print' ? mapNow() : null;
  if (!m || !m.print || m.print.length < 600) return null;
  const d = printPath(m.print, 1000, 44);
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 44" preserveAspectRatio="none"><path d="${d}"/></svg>`)}")`;
}

/** Дропы на полосе перемотки. */
export function seekMarks(el) {
  let box = el.querySelector('.sl-marks');
  const m = settings.seekLook === 'print' ? mapNow() : null, d = engine.duration;
  const list = m && d ? (m.drops || []).filter((x) => x.p >= 0.22) : [];
  if (!list.length) { if (box) box.innerHTML = ''; return; }
  if (!box) { box = document.createElement('div'); box.className = 'sl-marks'; el.append(box); }
  box.innerHTML = list.map((x) => `<i style="left:${((x.t / d) * 100).toFixed(2)}%;--k:${x.p.toFixed(2)}"></i>`).join('');
}

/** Полоса карточки для сторис. */
export function drawPrint(g, p, x, y, w, h, done, on, off) {
  const path2 = new Path2D(printPath(p, w, h));
  g.save(); g.translate(x, y);
  for (const [a, b, c] of [[0, w * done, on], [w * done, w, off]]) {
    g.save(); g.beginPath(); g.rect(a, -h, b - a, h * 3); g.clip(); g.fillStyle = c; g.fill(path2); g.restore();
  }
  g.restore();
}

/** Альбом под мышкой: почерки его песен одной строкой. */
function hover(e) {
  const card = e.target.closest && e.target.closest('.card[data-go="album"]');
  if (!card || card._pr || !printsOn()) return;
  card._pr = true;
  const a = S.albums.find((x) => x.key === card.dataset.key);
  const list = a ? a.tracks.slice(0, 14) : [];
  const show = () => {
    const ps = list.map((t) => printOf(t.path)).filter(Boolean);
    if (!ps.length || card.querySelector('.card-print')) return;
    const w = 220, each = w / ps.length;
    const d = ps.map((p, i) => `<path transform="translate(${(i * each).toFixed(1)} 0)" d="${printPath(p, each - 2, 36, { fine: 10 })}"/>`).join('');
    card.querySelector('.card-art').insertAdjacentHTML('beforeend', `<svg class="card-print" viewBox="0 0 ${w} 36" preserveAspectRatio="none" aria-hidden="true">${d}</svg>`);
  };
  show();
  wantPrints(list.map((t) => t.path), show);
}

export function initPrint(renderWave) {
  document.addEventListener('pointerover', hover, { passive: true });
  onMap(() => renderWave(true));
}
export const paintRows = () => S.vl && S.vl.refresh();
export const seekEls = () => ['#progress', '#n-progress'].map((s) => $(s)).filter(Boolean);
