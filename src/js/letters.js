// Glow для ПК — letters.js (1.39): буквы под музыку. Название трека толстеет на басу,
// тянется на вокале и дрожит на тарелках. Место на экране буквы не меняют — раскладка стоит.

import { engine, settings, visuals } from './state.js';
import { $, esc } from './util.js';

const L = { text: null, el: null, list: [], on: false, b: 0, v: 0, h: 0, top: 0.25, t: 0, still: true, stroke: '' };

const CALM = ['haze', 'halo', 'sunset', 'orbit', 'horizon', 'tide', 'afterglow']; // строгие стили: название стоит на месте
const wanted = () => settings.letters !== false && settings.animations !== false && !CALM.includes(settings.style);

/** Разложить название на буквы. Текст внутри остаётся тем же — его читают и копируют как раньше. */
export function dressTitle() {
  const el = $('#now-title');
  if (!el) return;
  const text = el.textContent;
  L.el = el; L.text = text; L.list = []; L.still = true; L.stroke = '';
  el.style.removeProperty('--lb');
  el.classList.remove('dance');
  // Голография красит текст фоном целиком: по буквам делить нельзя, двигается всё слово.
  L.on = wanted() && !!text;
  if (!L.on) { if (el.firstElementChild) el.textContent = text; return; }
  el.classList.add('dance');
  if (document.body.classList.contains('holo') || text.length > 70) { if (el.firstElementChild) el.textContent = text; return; }
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? (w) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(w)].map((x) => x.segment) : (w) => [...w];
  el.innerHTML = text.split(/(\s+)/).map((w) => (/^\s*$/.test(w) ? esc(w) : `<span class="lw">${seg(w).map((c) => `<span class="ll">${esc(c)}</span>`).join('')}</span>`)).join('');
  L.list = [...el.querySelectorAll('.ll')];
}

/** Кадр: зовёт цикл визуала. */
export function lettersFrame(lv, dt) {
  if (!L.el || !L.on) return;
  const step = Math.min(0.05, dt || 0.016), play = engine.playing;
  const bb = (lv && lv.bandBeat) || {}, calm = visuals.calm ?? 1;
  const to = (cur, want, up, down) => cur + (want - cur) * (1 - Math.exp(-step * (want > cur ? up : down)));
  // Громкость у треков разная: меряем относительно недавнего пика.
  L.top = Math.max(0.16, L.top * Math.exp(-step * 0.12), (lv && lv.bass) || 0);
  L.b = to(L.b, play ? Math.min(1, ((lv.bass || 0) / L.top) ** 2 * 0.75 + (bb.bass || 0)) * calm : 0, 26, 7);
  L.v = to(L.v, play ? Math.min(1, (lv.mid || 0) * 2.1 + (bb.mid || 0) * 0.5) * calm : 0, 12, 4);
  L.h = Math.max(L.h * Math.exp(-step * 9), play ? Math.min(1, (bb.high || 0) * 1.5) * calm : 0);
  L.t += step * (1.6 + L.v * 3.2) * calm;
  const quiet = L.b < 0.004 && L.v < 0.004 && L.h < 0.004;
  if (quiet && L.still) return;
  L.still = quiet;
  const s = (L.b * 0.052).toFixed(3);
  if (s !== L.stroke) { L.stroke = s; L.el.style.setProperty('--lb', `${quiet ? 0 : s}em`); }
  const n = L.list.length;
  for (let i = 0; i < n; i++) {
    const w = Math.max(0, Math.sin(L.t * 2.2 - i * 0.55)), up = 1 + L.v * (0.06 + w * 0.24);
    const j = L.h > 0.02 ? L.h : 0, r = Math.sin(i * 12.99 + L.t * 61) * j, q = Math.sin(i * 78.2 + L.t * 83) * j;
    L.list[i].style.transform = quiet ? '' : `translate(${(q * 0.035).toFixed(3)}em,${(r * 0.045).toFixed(3)}em) rotate(${(r * 4).toFixed(2)}deg) scaleY(${up.toFixed(3)})`;
  }
}
export const lettersState = () => L;
