// Glow для ПК — splash.js (1.40.1): заставка при запуске, своя у каждого стиля. Пока она идёт,
// загружается медиатека, поэтому запуск не становится дольше. Любой щелчок или клавиша её прерывают.

import { materialOf } from './alive.js';
import { I } from './icons.js';
import { FRESH, settings } from './state.js';
import { STYLES } from './theme.js';
import { APP_VERSION, invoke } from './util.js';

const LETTERS = [...'Glow'].map((c, i) => `<b style="--i:${i}">${c}</b>`).join('');
const WORD = `<div class="sp-word" aria-hidden="true">${LETTERS}</div>`;
const ERA = {
  xp: `<div class="sp-xpbox"><div class="sp-disc">${I.music}</div><div class="sp-word"><b>Glow</b><small>Millennium</small></div><div class="sp-load"><i></i><i></i><i></i></div></div>`,
  aero: `<div class="sp-orb"></div>${WORD}`,
  term: `<pre class="sp-crt"><span>GLOW AUDIO SYSTEM ${APP_VERSION}</span><span>64K RAM ......... OK</span><span>PHOSPHOR ........ OK</span><span>READY.<u></u></span></pre>`,
  mag70: `<div class="sp-arcs"><i></i><i></i><i></i><i></i></div>${WORD}`,
  anime: '<div class="sp-cut"><i></i><i></i></div><div class="sp-word"><b>Glow</b><small>グロウ</small></div>',
  gazette: '<div class="sp-paper"><i></i><div class="sp-word"><b>Glow</b></div><i></i></div>',
};
const P = { el: null, at: 0, min: 0, kind: '', done: false };

/** Окно создаётся скрытым и появляется, когда в нём уже есть что показать: без пустого белого окна (1.40.4). */
function showWindow() {
  let sent = false;
  const go = () => { if (!sent) { sent = true; invoke('window_ready').catch(() => {}); } };
  requestAnimationFrame(() => requestAnimationFrame(go));
  setTimeout(go, 250); // скрытое окно может не рисовать кадры
}

/** Показать заставку: зовётся до загрузки медиатеки. */
export function startSplash() {
  showWindow();
  if (settings.splash === false || settings.animations === false || FRESH || settings.welcome === 'ask') return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const st = STYLES[settings.style], kind = ERA[settings.style] ? settings.style : `m-${materialOf(settings.style)}`;
  const el = document.createElement('div');
  el.id = 'splash';
  el.className = `sp-${kind}`;
  el.setAttribute('data-noi18n', '');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = ERA[kind] || `<div class="sp-aura"></div>${WORD}<div class="sp-glint"></div>`;
  if (st && st.light) el.classList.add('lt');
  document.body.appendChild(el);
  Object.assign(P, { el, at: performance.now(), min: ERA[kind] ? 1350 : 1150, kind, done: false });
  const skip = () => endSplash(true);
  addEventListener('pointerdown', skip, { capture: true, once: true });
  addEventListener('keydown', skip, { capture: true, once: true });
  setTimeout(() => { if (P.el === el) skip(); }, 4000); // медиатека грузится слишком долго — окно важнее заставки
}

/** Медиатека на месте: доиграть до конца и открыть окно. now — убрать сразу. */
export function endSplash(now = false) {
  const el = P.el;
  if (!el || P.done === 'out' || (P.done && !now)) return;
  P.done = true;
  const left = now ? 0 : Math.max(0, P.min - (performance.now() - P.at));
  setTimeout(() => {
    if (P.el !== el || P.done === 'out') return;
    P.done = 'out';
    el.classList.add('out');
    const bye = () => { el.remove(); if (P.el === el) P.el = null; };
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: now ? 160 : 420, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).finished.then(bye, bye);
  }, left);
}
export const splashState = () => P;
