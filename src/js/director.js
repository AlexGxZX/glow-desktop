// Glow для ПК — director.js (1.39): режиссёр. Карта трека известна заранее, поэтому экран
// ведёт песню, а не догоняет её: перед дропом свет гаснет и всё замирает, на дропе — взрыв.
// В тихих частях движение спокойнее, в припеве — размашистее.

import { inkSplash } from './ink.js';
import { directorAt } from './pure.js';
import { mapNow, songTime } from './songmap.js';
import { engine, settings, visuals } from './state.js';
import { $ } from './util.js';

const D = { hush: 0, boom: 0, drive: 1, cam: 1, x: 0, v: 0, last: '', lastDrop: '', was: '', el: null };

export const directorOn = () => settings.director !== false && settings.animations !== false;
/** Во сколько раз ярче или темнее обычного светят обложка и краска. */
export const directorLight = () => (1 - 0.82 * D.hush) * (1 + 0.9 * D.boom);

function layers() {
  if (D.el && D.el.isConnected) return D.el;
  const el = document.createElement('div');
  el.className = 'd-veil';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<i class="d-dark"></i><i class="d-flash"></i><i class="d-ring"></i><i class="d-ring two"></i>';
  $('#now .now-bottom').before(el);
  D.el = el;
  return el;
}

function boom(p) {
  const el = layers(), a = visuals.anchor();
  el.style.setProperty('--dx', `${a.x.toFixed(0)}px`);
  el.style.setProperty('--dy', `${a.y.toFixed(0)}px`);
  // Одна вспышка на дроп, не чаще: мигания нет.
  el.querySelector('.d-flash').animate([{ opacity: 0 }, { opacity: 0.25 + 0.4 * p, offset: 0.06 }, { opacity: 0 }], { duration: 620 + 380 * p, easing: 'ease-out' });
  const r = Math.max(visuals.w, visuals.h) * (0.75 + 0.5 * p), s = a.r * 2;
  el.querySelectorAll('.d-ring').forEach((q, i) => {
    q.style.width = q.style.height = `${s.toFixed(0)}px`;
    q.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.9)' }, { opacity: 0.85 - i * 0.3, offset: 0.08 }, { opacity: 0, transform: `translate(-50%,-50%) scale(${((r * 2) / s).toFixed(2)})` }],
      { duration: 900 + i * 260, delay: i * 90, easing: 'cubic-bezier(.12,.7,.25,1)' });
  });
  visuals.burst(0.4 + 0.6 * p);
  inkSplash(0.5 + 0.5 * p);
  D.v += 1.1 + 1.5 * p; // камера: толчок вперёд, дальше пружина
}

/** Кадр режиссёра: зовёт цикл визуала, пока открыт экран «Сейчас играет». */
export function directorFrame(dt) {
  const step = Math.min(0.05, dt || 0.016), m = directorOn() ? mapNow() : null;
  // Звук из Bluetooth-колонок идёт позже — задержка та же, что у вспышек.
  const o = directorAt(m, songTime() - (visuals.beatDelay || 0) / 1000);
  const live = !!m && engine.playing;
  const k = 1 - Math.exp(-step * 14);
  D.hush = o.since < 0.4 ? 0 : D.hush + ((live ? o.hush : 0) - D.hush) * k;
  if (D.hush < 0.002) D.hush = 0;
  D.boom = live ? o.boom : D.boom * Math.exp(-step * 3);
  const want = live ? 0.72 + 0.36 * o.en + 0.3 * o.boom - (o.k === 'break' ? 0.12 : 0) : 1;
  D.drive += (want - D.drive) * (1 - Math.exp(-step * 2));
  const key = `${engine.track ? engine.track.path : ''}|${o.drop}`;
  if (live && o.drop >= 0 && o.since < 0.35 && key !== D.lastDrop) boom(o.p);
  if (o.drop >= 0) D.lastDrop = key; else if (o.next < 8) D.lastDrop = '';
  // Камера: в затишье едва заметно подъезжает и стоит, на дропе — толчок и возврат.
  const to = 0.05 * D.hush;
  D.v += ((to - D.x) * 130 - D.v * 13) * step;
  D.x += D.v * step;
  D.cam = 1 + Math.max(-0.02, Math.min(0.14, D.x));
  visuals.calm = 1 - D.hush;
  visuals.drive = D.drive;
  const s = `${D.hush.toFixed(3)}|${D.cam.toFixed(4)}`;
  if (s === D.last) return;
  D.last = s;
  if (D.hush && !(D.el && D.el.isConnected)) layers();
  const st = $('#now').style;
  st.setProperty('--hush', D.hush.toFixed(3));
  st.setProperty('--cam', D.cam.toFixed(4));
}

/** Экран закрывают или он закрыт: свет возвращается сразу. */
export function directorOff() {
  Object.assign(D, { hush: 0, boom: 0, last: '' });
  visuals.calm = 1; visuals.drive = 1;
  $('#now').style.setProperty('--hush', '0');
}
export const directorState = () => D;
