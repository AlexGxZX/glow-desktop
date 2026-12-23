// Glow для ПК — queuelist.js (1.39.4): очередь без рывков. Строки не рисуются заново, а переиспользуются:
// при смене трека, удалении и переносе они съезжают на новые места.
// Перенос сделан на указателе, а не на HTML5-перетаскивании: в Windows его забирает себе приём файлов Tauri.

import { settings } from './state.js';

const soft = () => settings.animations !== false && !document.hidden;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

function build(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/** Показать `items` = [{ key, i, html() }] в `list`. Ключ один и тот же трек узнаёт и после переезда. */
export function drawQueue(list, items) {
  const box = list.getBoundingClientRect();
  const old = new Map(), at = new Map();
  const seen = (r) => r.bottom > box.top - 60 && r.top < box.bottom + 60;
  for (const el of list.children) {
    const r = el.getBoundingClientRect();
    old.set(el._key, el);
    at.set(el._move, { top: r.top, seen: seen(r) });
  }
  const next = items.map((x) => {
    let el = old.get(x.key);
    if (el) {
      old.delete(x.key);
      if (x.i !== undefined && +el.dataset.qi !== x.i) {
        el.dataset.qi = x.i;
        const b = el.querySelector('[data-qx]');
        if (b) b.dataset.qx = x.i;
      }
      if (x.text !== undefined && el.textContent !== x.text) el.textContent = x.text;
    } else { el = build(x.html()); el._key = x.key; }
    el._move = x.move || x.key;
    el.style.transform = ''; el.classList.remove('q-drag');
    return el;
  });
  for (const el of old.values()) el.remove();
  // Трогаем только те строки, что стоят не на своём месте.
  let cur = list.firstElementChild;
  for (const el of next) {
    if (el === cur) cur = cur.nextElementSibling;
    else list.insertBefore(el, cur);
  }
  if (!at.size || !soft() || !box.height) return;
  // Совсем другая очередь (включили новый альбом): ехать нечему.
  if (next.filter((el) => at.has(el._move) && el.dataset.qi).length < Math.min(2, next.length - 1)) return;
  const moves = [];
  for (const el of next) {
    const r = el.getBoundingClientRect(), was = at.get(el._move);
    if (was ? was.seen || seen(r) : seen(r)) moves.push([el, was ? was.top - r.top : null]);
  }
  for (const [el, dy] of moves) {
    if (dy === null) el.animate([{ opacity: 0 }, {}], { duration: 200, easing: 'ease-out' });
    else if (Math.abs(dy) > 0.5) {
      // Издалека не летим через весь список: заходим с края.
      const far = Math.sign(dy) * Math.min(Math.abs(dy), box.height);
      el.animate([{ transform: `translateY(${far}px)` }, { transform: 'none' }], { duration: 240, easing: EASE });
    }
  }
}

/** Перенос строк мышью. `onMove(from, to)` — номера в очереди. */
export function bindQueueDrag(list, onMove) {
  let d = null, raf = 0;
  const rows = () => [...list.querySelectorAll('.q-item[data-qi]:not(.current)')];

  const place = () => {
    const dy = d.y - d.y0 + list.scrollTop - d.scroll0;
    const min = d.tops[0] - d.top, max = d.tops[d.tops.length - 1] - d.top;
    const y = Math.max(min - 8, Math.min(max + 8, dy));
    d.el.style.transform = `translateY(${y}px)`;
    const to = Math.max(0, Math.min(d.rows.length - 1, d.n + Math.round(y / d.h)));
    if (to === d.to) return;
    // Меняют место только строки между прежней и новой целью.
    for (let k = Math.min(to, d.to, d.n); k <= Math.max(to, d.to, d.n); k++) {
      if (k === d.n) continue;
      const s = k > d.n && k <= to ? -d.h : k < d.n && k >= to ? d.h : 0;
      d.rows[k].style.transform = s ? `translateY(${s}px)` : '';
    }
    d.to = to;
  };
  // У края списка он прокручивается сам.
  const tick = () => {
    raf = 0;
    if (!d || !d.on) return;
    // Очередь сменилась под рукой (начался следующий трек): строки уже другие.
    if (!d.el.isConnected || !d.el.classList.contains('q-drag')) { stop(false); return; }
    const b = list.getBoundingClientRect(), up = b.top + 44 - d.y, down = d.y - (b.bottom - 44);
    const v = up > 0 ? -Math.min(14, up / 4) : down > 0 ? Math.min(14, down / 4) : 0;
    if (v) { list.scrollTop += v; place(); }
    raf = requestAnimationFrame(tick);
  };
  const begin = () => {
    d.rows = rows();
    d.n = d.rows.indexOf(d.el);
    if (d.n < 0) { d = null; return; }
    d.tops = d.rows.map((r) => r.offsetTop);
    d.top = d.tops[d.n];
    d.h = d.rows.length > 1 ? (d.tops[d.tops.length - 1] - d.tops[0]) / (d.rows.length - 1) : d.el.offsetHeight;
    d.to = d.n; d.on = true; d.scroll0 = list.scrollTop;
    list.classList.add('q-dragging');
    d.el.classList.add('q-drag');
    list.setPointerCapture(d.id);
    raf = requestAnimationFrame(tick);
  };
  const stop = (drop) => {
    const x = d;
    d = null;
    cancelAnimationFrame(raf); raf = 0;
    if (!x || !x.on) return;
    list.classList.remove('q-dragging');
    if (list.hasPointerCapture(x.id)) list.releasePointerCapture(x.id);
    // Отпускание — не щелчок: трек под мышью не включаем.
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 60);
    if (drop && x.to !== x.n) { onMove(+x.el.dataset.qi, +x.rows[x.to].dataset.qi); return; }
    for (const r of x.rows) if (r !== x.el) r.style.transform = '';
    const from = x.el.style.transform;
    x.el.style.transform = '';
    x.el.classList.remove('q-drag');
    if (from && soft()) x.el.animate([{ transform: from }, { transform: 'none' }], { duration: 200, easing: EASE });
  };
  list.addEventListener('pointerdown', (e) => {
    if (e.button || e.pointerType === 'touch' || e.target.closest('button')) return;
    const el = e.target.closest('.q-item[data-qi]:not(.current)');
    if (el) d = { el, id: e.pointerId, y0: e.clientY, y: e.clientY };
  });
  list.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    if (!(e.buttons & 1)) { stop(false); return; }
    d.y = e.clientY;
    if (!d.on) { if (Math.abs(d.y - d.y0) < 5) return; begin(); if (!d) return; }
    place();
  });
  list.addEventListener('pointerup', () => stop(true));
  list.addEventListener('pointercancel', () => stop(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d && d.on) { e.stopPropagation(); e.preventDefault(); stop(false); } }, true);
}
