// Glow для ПК — objui.js: раздел «Слои» мастерской. Список слоёв, их настройки и рамка, за которую слой двигают прямо по окну.

import { I } from './icons.js';
import { MAX_OBJS, TYPES, groupsOf, isFull, newObj } from './objects.js';
import { S } from './state.js';

const SW = {
  glow: 'radial-gradient(closest-side, #fff, transparent)', beam: 'linear-gradient(#fff, transparent 90%) center / 40% 100% no-repeat', tube: 'linear-gradient(#fff, #fff) center / 80% 3px no-repeat',
  ring: 'radial-gradient(closest-side, transparent 62%, #fff 64% 78%, transparent 80%)', box: 'linear-gradient(#fff9, #fff9) center / 70% 56% no-repeat', grad: 'linear-gradient(90deg, #fff, transparent)',
  pat: 'linear-gradient(#fff8 1px, transparent 1px) 0 0 / 7px 7px, linear-gradient(90deg, #fff8 1px, transparent 1px) 0 0 / 7px 7px', img: 'linear-gradient(135deg, transparent 50%, #fffc 50%), linear-gradient(225deg, transparent 62%, #fff8 62%)',
  cover: 'radial-gradient(circle, #222429 0 4px, transparent 5px), linear-gradient(#fffb, #fffb) center / 24px 24px no-repeat', text: '', spec: [10, 18, 13, 22, 8].map((h, i) => `linear-gradient(#fff, #fff) ${12 + i * 19}% 100% / 4px ${h}px no-repeat`).join(', '),
};
const sw = (t) => `<i class="ob-sw" style="background: ${SW[t]}">${t === 'text' ? 'Тт' : ''}</i>`;

/** ui: get list, field(path, type), changed(), body(), esc, more(), toast. */
export function createObjUi(ui) {
  const { esc, toast } = ui;
  let id = null;
  const cur = () => ui.list().find((o) => o.id === id) || null;
  const nameOf = (o) => (o.t === 'text' && o.txt ? `«${esc(o.txt.slice(0, 18))}»` : TYPES[o.t].name);

  const field = (o, [k]) => {
    if (k === 'k' && o.c !== 'own') return '';
    if (k === 'k2' && o.c2 !== 'own') return '';
    if (['rt', 'ra'].includes(k) && o.re === 'none') return '';
    if (k === 'rt' && o.re === 'mouse') return '';
    if (k === 'ms' && o.mv === 'none') return '';
    if (k === 'mix' && !ui.more()) return '';
    if (o.v === 'win' && ((o.t === 'img' ? ['s', 'r', 'rot'] : ['x', 'y', 's', 'r', 'rot']).includes(k) || (k === 'p' && ['img', 'cover'].includes(o.t)))) return '';
    if (k === 'zm' && o.v !== 'win') return '';
    if (k === 'r' && o.t === 'ring' && !ui.more()) return '';
    return ui.field(`objs.${o.id}.${k}`);
  };
  function html() {
    const l = ui.list(), o = cur(), g = o && groupsOf(o.t), part = (n) => g[n].map((f) => field(o, f)).join('');
    return `${ui.h('Свои слои', 'Клади на окно что угодно. Слой можно двигать, тянуть за угол и крутить прямо в окне слева')}
      <div class="ob-add">${Object.entries(TYPES).map(([t, x]) => `<button data-ob="add" data-v="${t}">${sw(t)}<span>${x.name}</span></button>`).join('')}</div>
      ${l.length ? `${ui.h('Стопка', 'Верхний в списке лежит сверху')}<div class="ob-list">${[...l].reverse().map((x) => `<div class="${x.id === id ? 'on' : ''}"><button data-ob="sel" data-v="${x.id}" aria-pressed="${x.id === id}">${sw(x.t)}<span>${nameOf(x)}${x.w === 'both' ? '' : `<small>${x.w === 'app' ? 'в списках' : 'в плеере'}</small>`}</span></button>
        <button class="ob-i" data-ob="on" data-v="${x.id}" aria-pressed="${x.on}" title="${x.on ? 'Спрятать' : 'Показать'}" aria-label="${x.on ? 'Спрятать' : 'Показать'}">${I.eye}</button></div>`).join('')}</div>` : ''}
      ${o ? `<div class="ob-tools"><button data-ob="up">${I.up}Выше</button><button data-ob="down">${I.down}Ниже</button><button data-ob="copy">${I.copy}Копия</button><button data-ob="del">${I.trash}Удалить</button></div>
        ${ui.h(nameOf(o))}${o.t === 'img' ? ui.file(`objs.${o.id}.img`, o.img ? 'Выбрать другую картинку' : 'Выбрать картинку', 'image/*') : ''}${part('own')}${part('paint')}${part('look')}
        ${ui.h('Музыка и движение')}${part('live')}
        ${ui.h('Место')}${part('where')}${part('place')}` : ''}`;
  }

  const seen = (o) => o.w === 'both' || (o.w === 'now') === !!S.nowOpen;
  function select(next) { id = next; const o = cur(); if (o && !seen(o)) ui.show(o.w === 'now' ? 'now' : 'tracks'); }
  function act(what, v) {
    const l = ui.list(), i = l.findIndex((x) => x.id === (what === 'on' ? v : id));
    if (what === 'sel') { select(v === id ? null : v); ui.body(); handles(); return; }
    if (what === 'add' || what === 'copy') {
      if (l.length >= MAX_OBJS) { toast(`Больше ${MAX_OBJS} слоёв нельзя`); return; }
      const nid = `o${Date.now().toString(36)}${Math.floor(Math.random() * 99)}`, o = what === 'add' ? newObj(v, nid) : { ...l[i], id: nid, x: l[i].x + 4, y: l[i].y + 4 };
      if (what === 'add' && !isFull(o)) { const n = l.length % 5; o.x += (n - 2) * 5; }
      l.push(o); id = nid;
    } else if (i < 0) return;
    else if (what === 'del') { l.splice(i, 1); id = null; } else if (what === 'on') l[i].on = !l[i].on;
    else if (what === 'up' && i < l.length - 1) l.splice(i, 2, l[i + 1], l[i]); else if (what === 'down' && i > 0) l.splice(i - 1, 2, l[i], l[i - 1]);
    ui.changed();
  }

  // ---------- Рамка в окне ----------

  const box = document.createElement('div');
  box.className = 'ob-stage'; document.body.append(box);
  const size = () => box.getBoundingClientRect();
  function handles() {
    const on = ui.active(), o = on && cur(), l = on ? ui.list().filter((x) => x.on && seen(x)) : [];
    box.hidden = !on;
    if (!on) { box.textContent = ''; delete box.dataset.key; return; }
    const key = l.map((x) => x.id + isFull(x)).join() + id;
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = l.map((x) => (x.id === id ? `<div class="ob-box" ${x.v === 'win' ? 'hidden' : ''} data-h="move" tabindex="0" role="button" aria-label="${nameOf(x)}: двигать стрелками">${isFull(x) ? '' : '<i data-h="size" title="Размер"></i><i data-h="rot" title="Поворот"></i>'}</div>` : `<button class="ob-pin" ${x.v === 'win' ? 'hidden' : ''} data-pin="${x.id}" title="${nameOf(x)}" aria-label="Выбрать: ${nameOf(x)}"></button>`)).join('');
    }
    const q = size();
    for (const x of l) {
      const el = x.id === id ? box.querySelector('.ob-box') : box.querySelector(`[data-pin="${x.id}"]`), k = (v) => Math.max(1.5, Math.min(98.5, v));
      el.style.left = `${x.id === id ? x.x : k(x.x)}%`; el.style.top = `${x.id === id ? x.y : k(x.y)}%`;
      if (x.id !== id) continue;
      const m = Math.max(q.width, q.height) / 100, r = !isFull(x), t = x.t === 'text' && document.querySelector(`.ob[data-id="${x.id}"]`);
      el.classList.toggle('full', !r);
      el.style.width = `${r ? Math.max(18, t ? t.offsetWidth : x.s * m) : 44}px`; el.style.height = `${r ? Math.max(18, t ? t.offsetHeight : x.s * x.r * m) : 44}px`;
      el.style.transform = `translate(-50%, -50%) rotate(${r ? x.rot : 0}deg)`;
    }
  }
  box.addEventListener('pointerdown', (e) => {
    const pin = e.target.closest('[data-pin]');
    if (pin) { e.preventDefault(); select(pin.dataset.pin); ui.body(); handles(); return; }
    const h = e.target.closest('[data-h]'), o = cur();
    if (!h || !o) return;
    e.preventDefault(); e.stopPropagation();
    const q = size(), mode = h.dataset.h, x0 = e.clientX, y0 = e.clientY, from = { ...o }, cx = q.left + (o.x / 100) * q.width, cy = q.top + (o.y / 100) * q.height, d0 = Math.hypot(x0 - cx, y0 - cy) || 1;
    h.setPointerCapture(e.pointerId);
    const half = (v) => Math.round(v * 2) / 2, lim = (v, a, b) => Math.max(a, Math.min(b, v));
    const mv = (ev) => {
      const c = cur();
      if (!c) return;
      if (mode === 'move') {
        c.x = lim(half(from.x + ((ev.clientX - x0) / q.width) * 100), -30, 130); c.y = lim(half(from.y + ((ev.clientY - y0) / q.height) * 100), -30, 130);
        if (!ev.altKey) for (const k of ['x', 'y']) if (Math.abs(c[k] - 50) < 1) c[k] = 50; // липнет к середине, Alt отключает
      } else if (mode === 'size') c.s = lim(half(from.s * (Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0)), 1, 200);
      else { let a = Math.round((Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90); if (!ev.altKey && Math.abs(a / 15 - Math.round(a / 15)) < 0.2) a = Math.round(a / 15) * 15; c.rot = ((a + 540) % 360) - 180; }
      ui.changed(false); handles();
    };
    const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); ui.body(); };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  });
  box.addEventListener('wheel', (e) => { const o = cur(); if (!o || !e.target.closest('.ob-box')) return; e.preventDefault(); o.s = Math.max(1, Math.min(200, Math.round(o.s * (e.deltaY < 0 ? 1.06 : 0.94) * 2) / 2)); ui.changed(); handles(); }, { passive: false });
  box.addEventListener('keydown', (e) => {
    const o = cur(), k = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] }[e.key];
    if (!o || e.ctrlKey) return;
    e.stopPropagation();
    if (k) { e.preventDefault(); const n = e.shiftKey ? 10 : 1; o.x += k[0] * n; o.y += k[1] * n; ui.changed(); handles(); } else if (e.key === 'Delete') { e.preventDefault(); act('del'); } else if (e.key === 'Escape') { select(null); ui.body(); handles(); }
  });
  addEventListener('resize', () => handles());
  return { html, act, handles, nameOf, select, get id() { return id; }, set id(v) { id = v; } };
}
