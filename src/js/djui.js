// Glow для ПК — djui.js (1.39): табличка «Диджей», пока ядро сводит два трека.

import { S, engine } from './state.js';
import { $, esc, plural } from './util.js';

let el = null, t = 0;

function hide() {
  if (!el) return;
  const x = el; el = null;
  x.classList.remove('show');
  setTimeout(() => x.remove(), 400);
}

export function initDj() {
  engine.addEventListener('dj', (e) => {
    const { on, plan, track } = e.detail;
    clearTimeout(t);
    if (!on || S.mini) { hide(); return; }
    hide();
    el = document.createElement('div');
    el.className = 'dj-pill';
    el.dataset.noi18n = '';
    el.style.setProperty('--len', `${plan.len.toFixed(2)}s`);
    el.style.setProperty('--beat', `${plan.beat.toFixed(3)}s`);
    const bpm = plan.bpmA === plan.bpmB ? `${plan.bpmA} BPM` : `${plan.bpmA} → ${plan.bpmB} BPM`;
    el.innerHTML = `<i class="dj-dot"></i><div class="dj-txt"><b>${esc(track ? track.title : '')}</b><span>${plan.echo ? bpm : `${plural(plan.bars, 'такт', 'такта', 'тактов')} · ${bpm}`}</span></div><i class="dj-bar"></i>`;
    (S.nowOpen ? $('#now') : document.body).append(el);
    const x = el;
    requestAnimationFrame(() => requestAnimationFrame(() => x.classList.add('show')));
    t = setTimeout(hide, (plan.len + 1.5) * 1000);
  });
}
