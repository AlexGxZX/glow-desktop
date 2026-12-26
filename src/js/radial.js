// Glow для ПК — radial.js (2.3): круговое меню. Правую кнопку зажимают на треке, ведут мышь в сторону нужного
// действия и отпускают. Короткий щелчок, как и раньше, открывает обычное меню.

import { hideMenu } from './dialogs.js';
import { I } from './icons.js';
import { addToQueue, playNext, playTracks, toggleFav } from './player.js';
import { radialAt } from './pure.js';
import { S, isFav, settings } from './state.js';
import { $, clamp, tracksWord } from './util.js';
import { go } from './views.js';

const R = 92, HOLD = 260, MOVE = 14;
let P = null; // нажатие: { x, y, row, timer, el, items, at, late }
let mute = 0; // до какого времени глотать системное contextmenu

const rowItems = (row) => {
  const i = +row.dataset.i, t = S.viewList[i];
  const many = S.pick.size > 1 && S.pick.has(i) ? [...S.pick].sort((a, b) => a - b).map((k) => S.viewList[k]).filter((x) => x && !x.missing) : null;
  const list = many || (t && !t.missing ? [t] : []), paths = list.map((x) => x.path);
  if (!list.length) return null;
  const fav = list.every((x) => isFav(x.path)), one = !many;
  return { title: one ? t.title : tracksWord(list.length), items: [
    ['next', 'Играть следующим', () => playNext(paths)],
    ['queue', 'В очередь', () => addToQueue(paths)],
    one && !t.ym && S.byPath.has(t.path) ? ['smart', 'Похожие песни', () => go('similar', t.path)] : null,
    one && !t.ym && t.artist ? ['artist', 'Исполнитель', () => go('artist', t.artist)] : null,
    ['play', 'Слушать', () => (one ? playTracks(S.viewList, i) : playTracks(list, 0))],
    one && !t.ym && t._album ? ['album', 'Альбом', () => go('album', t._album)] : null,
    [fav ? 'heartFill' : 'heart', fav ? 'Убрать из избранного' : 'В избранное', () => { for (const x of list) if (isFav(x.path) === fav) toggleFav(x.path); }],
  ].filter(Boolean) };
};

function open() {
  const d = rowItems(P.row);
  if (!d) { drop(); return; }
  hideMenu();
  const x = clamp(P.x, R + 84, innerWidth - R - 84), y = clamp(P.y, R + 34, innerHeight - R - 34), n = d.items.length;
  P.cx = x; P.cy = y; P.items = d.items; P.at = -1;
  const el = document.createElement('div');
  el.className = 'radial'; el.setAttribute('role', 'menu');
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  el.innerHTML = `<div class="rad-ring"></div><div class="rad-mid"><span></span></div>${d.items.map(([icon, name], i) => {
    const a = (i / n) * 2 * Math.PI, sx = Math.sin(a), cy = -Math.cos(a);
    return `<div class="rad-it ${Math.abs(sx) < 0.3 ? 'mid' : sx > 0 ? 'right' : 'left'}${cy < 0 ? ' up' : ''}" role="menuitem" style="--x:${(sx * R).toFixed(1)}px;--y:${(cy * R).toFixed(1)}px"><i>${I[icon]}</i><b>${name}</b></div>`;
  }).join('')}`;
  $('.rad-mid span', el).textContent = d.title;
  document.body.append(el);
  P.el = el;
  document.body.classList.add('radial-on');
}
function drop() {
  if (!P) return;
  clearTimeout(P.timer);
  if (P.el) { const el = P.el; el.classList.add('out'); setTimeout(() => el.remove(), 130); }
  document.body.classList.remove('radial-on');
  P = null;
}

export function initRadial() {
  const c = $('#content');
  c.addEventListener('pointerdown', (e) => {
    if (e.button !== 2 || settings.radial === false || e.pointerType === 'touch') return;
    const row = e.target.closest('.row');
    if (!row) return;
    drop();
    P = { x: e.clientX, y: e.clientY, row, target: e.target, timer: setTimeout(open, HOLD) };
  });
  document.addEventListener('pointermove', (e) => {
    if (!P) return;
    if (!P.el) { if (Math.hypot(e.clientX - P.x, e.clientY - P.y) > MOVE) { clearTimeout(P.timer); open(); } if (!P || !P.el) return; }
    const at = radialAt(e.clientX - P.cx, e.clientY - P.cy, P.items.length);
    if (at === P.at) return;
    P.at = at;
    P.el.querySelectorAll('.rad-it').forEach((el, i) => el.classList.toggle('on', i === at));
  });
  document.addEventListener('pointerup', (e) => {
    if (!P || e.button !== 2) return;
    const p = P, run = p.el && p.at >= 0 ? p.items[p.at][2] : null;
    if (p.el) mute = Date.now() + 400;
    drop();
    // Там, где обычное меню приходит по нажатию, а не по отпусканию, показываем его сейчас.
    if (!p.el && p.late && p.target.isConnected) p.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y }));
    if (run) run();
  });
  document.addEventListener('contextmenu', (e) => {
    if (P && e.isTrusted) { e.preventDefault(); e.stopPropagation(); P.late = true; } else if (e.isTrusted && Date.now() < mute) { e.preventDefault(); e.stopPropagation(); mute = 0; }
  }, true);
  document.addEventListener('keydown', (e) => { if (P && P.el && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); drop(); mute = Date.now() + 3000; } }, true);
  window.addEventListener('blur', drop);
  c.addEventListener('scroll', () => { if (P && !P.el) drop(); }, { passive: true });
}
