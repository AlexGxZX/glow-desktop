// Glow для ПК — vinyl.js (2.0): режим винила. Альбом целиком, без перемоток и пропусков,
// между сторонами пластинку надо перевернуть. Включил другую музыку — пластинку сняли.

import { openModal } from './dialogs.js';
import { bye } from './glide.js';
import { I } from './icons.js';
import { startCurrent, updateButtons } from './player.js';
import { sidesOf } from './pure.js';
import { S, engine } from './state.js';
import { esc, picSrc, toast } from './util.js';

let V = null, pill = null, box = null, own = 0;

export const vinylOn = () => !!V;
const letter = (n) => 'ABCDEFGHIJKLMNOP'[n] || String(n + 1);

export function startVinyl(album) {
  const tracks = album.tracks.filter((t) => !t.missing);
  if (!tracks.length) return;
  V = null;
  const sides = sidesOf(tracks);
  const list = tracks.map((t) => t.path), edge = [];
  sides.reduce((n, s) => { edge.push(n + s.length - 1); return n + s.length; }, 0);
  S.shuffle = false; S.repeat = 'off'; S.orig = null; S.ymWave = null;
  S.queue = list.slice(); S.qi = 0;
  V = { name: album.name, cover: album.cover, list, sides, edge, side: 0, wait: false };
  engine.lock = vinylBlocks; // перемотка на пластинке не работает
  play();
  draw();
  toast('Пластинка на диске: без перемоток и пропусков', 3000);
}

function play() { own++; try { startCurrent(true); } finally { own--; } }

export function stopVinyl(say = true) {
  if (!V) return;
  V = null; engine.lock = null;
  if (pill) { bye(pill, 160); pill = null; }
  if (box) { const b = box; box = null; b.close(); }
  if (say) toast('Пластинка снята, всё как обычно', 1800);
  updateButtons();
}

/** Кнопки «дальше», «назад», перемотка, порядок: на пластинке их нет. */
export function vinylBlocks() {
  if (!V || own) return false;
  toast('Это пластинка: песни идут по порядку. Снять её можно крестиком внизу', 2600);
  return true;
}
/** Сколько ещё можно идти без остановки: следующий номер на этой же стороне или −1. */
export const vinylNext = () => (V && !V.edge.includes(S.qi) && S.qi + 1 < S.queue.length ? S.qi + 1 : -1);
/** Включили что-то другое — пластинки больше нет. */
export function vinylStarted() { if (V && !own) stopVinyl(false); }
/** Очередь поменяли руками. */
export function vinylQueue() { if (V && (S.queue.length !== V.list.length || S.queue.some((p, i) => p !== V.list[i]))) stopVinyl(); }

/** Трек кончился. true — разобрались сами. */
export function vinylEnded() {
  if (!V) return false;
  const k = V.edge.indexOf(S.qi);
  if (k < 0) { S.qi++; play(); draw(); return true; }
  engine.stop(); updateButtons();
  if (k === V.sides.length - 1) { stopVinyl(false); toast('Пластинка доиграла до конца', 3500); return true; }
  V.wait = true; V.side = k + 1;
  flipCard();
  draw();
  return true;
}

/** Какая сторона сейчас наверху. */
const sideNow = () => V.edge.findIndex((x) => S.qi <= x);

function flip() {
  if (!V) return;
  if (!V.wait && V.side === sideNow()) return;
  V.wait = false;
  S.qi = V.side ? V.edge[V.side - 1] + 1 : 0;
  if (box) { const b = box; box = null; b.close(); }
  play(); draw();
}

/** Перевернуть, не дослушав: оборотная сторона этой же пластинки играет с начала. */
export function vinylTurn() {
  if (!V) return;
  if (V.wait) { flipCard(); return; }
  const to = sideNow() ^ 1;
  if (!V.sides[to]) return;
  V.side = to;
  flip();
  toast(`Играет сторона ${letter(to)}`, 1800);
}

/** Без перевёрнутой пластинки дальше не играем: «Играть» тоже показывает эту карточку. */
export function vinylWaits() { if (!V || !V.wait) return false; flipCard(); return true; }

function flipCard() {
  if (box) return;
  const second = V.side % 2 === 0;
  box = openModal(`<div class="vn-card"><button class="vn-disc" data-flip aria-label="Перевернуть"><span class="vn-side">${letter(V.side - 1)}</span><span class="vn-side back">${letter(V.side)}</span></button>
    <div class="heading">${second ? 'Поставь следующую пластинку' : 'Переверни пластинку'}</div><div class="muted">Сторона ${letter(V.side - 1)} доиграла, дальше сторона ${letter(V.side)}</div></div>
    <div class="modal-foot"><button class="btn" data-off>Снять</button><button class="btn primary" data-flip>${second ? 'Поставить' : 'Перевернуть'}</button></div>`, { onClose: () => { box = null; } });
  box.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-off]')) { stopVinyl(); return; }
    if (!e.target.closest('[data-flip]')) return;
    const d = box && box.el.querySelector('.vn-disc');
    if (!d || d.classList.contains('turn')) return;
    d.classList.add('turn');
    setTimeout(flip, 760);
  });
}

export function vinylDraw() { if (V) draw(); }
function draw() {
  if (!V) return;
  if (!pill) { pill = document.createElement('div'); pill.className = 'vn-pill'; pill.addEventListener('click', (e) => { if (e.target.closest('[data-off]')) stopVinyl(); else if (e.target.closest('[data-turn]')) vinylTurn(); }); document.body.append(pill); }
  const side = V.edge.findIndex((x) => S.qi <= x), from = side ? V.edge[side - 1] + 1 : 0;
  pill.innerHTML = `<span class="vn-mini">${V.cover ? `<img src="${esc(picSrc(V.cover, 128))}" alt="">` : ''}</span><div class="cap-txt"><b data-noi18n>${esc(V.name)}</b><span>${V.wait ? 'Сторона доиграла' : `Сторона ${letter(side)}, ${S.qi - from + 1} из ${V.edge[side] - from + 1}`}</span></div>${V.wait || V.sides[side ^ 1] ? `<button class="btn${V.wait ? ' primary' : ''}" data-turn>Перевернуть</button>` : ''}<button class="icon-btn" data-off title="Снять пластинку">${I.close}</button>`;
}
export const vinylState = () => V;
