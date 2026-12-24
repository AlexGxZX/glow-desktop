// Glow для ПК — morph.js (1.36): плавные переходы. Обложка из списка вырастает в экран плеера и
// улетает обратно, карточка альбома становится обложкой его страницы, стиль перетекает в стиль.

import { dust } from './dust.js';
import { S, settings } from './state.js';
import { $ } from './util.js';

const EASE = 'cubic-bezier(.22,.9,.24,1)';

export const motionOn = () => settings.animations !== false && !document.hidden && !S.mini
  && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/** Место обложки на экране: прямоугольник и скругление. null — её не видно. */
export function spot(el) {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, el };
}

// Откуда растёт следующий переход: строка списка, карточка, плитка на стене обложек.
let origin = null;
export function setOrigin(o) { origin = o && o.nodeType ? spot(o) : o; }

let live = [];
let timer = 0;
function stopAll() {
  clearTimeout(timer);
  for (const a of live) a.cancel();
  live = [];
  $('#now').classList.remove('morph');
}

/** Элемент летит из места `from` в своё собственное. */
function fly(el, from, dur, extra = {}) {
  const r = el.getBoundingClientRect();
  const w = el.offsetWidth || r.width;
  if (!w || !from) return null;
  const s = Math.max(0.02, from.w / w);
  const far = { scale: String(s), borderRadius: `${from.radius / s}px`, ...extra.far };
  const own = { scale: '1', borderRadius: getComputedStyle(el).borderRadius, ...extra.own };
  const how = { duration: dur, easing: EASE };
  // Сдвиг прибавляется к собственному (обложка «Космоса» парит), иначе в конце полёта она прыгала бы на своё место.
  const move = el.animate([{ translate: `${from.x - r.left - r.width / 2}px ${from.y - r.top - r.height / 2}px` }, { translate: '0px 0px' }], { ...how, composite: 'add' });
  const main = el.animate([far, own], how);
  return { cancel() { move.cancel(); main.cancel(); } };
}

/**
 * Обложка садится ровно на место `to`. Наклон за мышью, толчок от баса и парение по дороге сходят
 * на нет, своя тень гаснет: иначе при подмене на маленькую обложку был бы виден скачок.
 */
function land(el, to, dur, far = {}, own = {}) {
  const now = getComputedStyle(el);
  const from = { scale: '1', translate: now.translate, transform: now.transform, filter: now.filter, borderRadius: now.borderRadius, boxShadow: now.boxShadow, ...own };
  const was = { animation: el.style.animation, transform: el.style.transform, translate: el.style.translate };
  Object.assign(el.style, { animation: 'none', transform: 'none', translate: 'none' });
  const r = el.getBoundingClientRect();
  // Дыхание и парение остаются выключенными до конца: начатые заново, они перебили бы полёт.
  Object.assign(el.style, was, { animation: 'none' });
  if (!r.width) { el.style.animation = was.animation; return null; }
  const s = to.w / r.width;
  const a = el.animate([from, {
    scale: String(s), translate: `${to.x - r.left - r.width / 2}px ${to.y - r.top - r.height / 2}px`,
    transform: 'none', filter: 'brightness(1)', borderRadius: `${to.radius / s}px`, boxShadow: 'none', ...far,
  }], { duration: dur, easing: EASE, fill: 'forwards' });
  return { cancel() { a.cancel(); el.style.animation = was.animation; } };
}

const parts = () => ['.now-top', '#now-title', '#now-artist', '#now-tech', '.now-acts', '#now-right', '.now-bottom', '#fx', '#now-blur', '#wx', '#scape', '#scape-ring'].map((q) => $(q, $('#now'))).filter(Boolean);

/** Экран плеера открывается: обложка вырастает из строки, карточки или нижней панели. */
export function growNow() {
  stopAll();
  const from = origin || spot($('#pb-cover'));
  origin = null;
  const n = $('#now'), cover = $('#now-cover');
  n.classList.remove('grown');
  if (!motionOn() || !from || !cover.offsetWidth) return;
  // grown остаётся до закрытия: без него в конце полёта заново запускалось обычное появление экрана (now-in).
  n.classList.add('morph', 'grown');
  const scene = n.classList.contains('has-scene');
  const D = 520;
  // Со сценой (винил, кассета) обложка долетает и растворяется в ней.
  const main = fly(cover, from, D, scene ? { far: { opacity: 1 }, own: { opacity: 0 } } : {});
  if (!main) { n.classList.remove('morph', 'grown'); return; }
  live.push(main);
  live.push(n.animate({ backgroundColor: ['transparent', getComputedStyle(n).backgroundColor] }, { duration: 300, easing: 'ease-out' }));
  live.push($('#app').animate([{ opacity: 1, visibility: 'visible' }, { opacity: 0, visibility: 'visible' }], { duration: 300 }));
  parts().forEach((el, i) => {
    const bg = el.id === 'fx' || el.id === 'wx' || el.id === 'now-blur' || el.id === 'scape';
    live.push(el.animate(bg ? { opacity: [0, getComputedStyle(el).opacity] } : [{ opacity: 0, translate: '0 18px' }, {}],
      { duration: 340, delay: bg ? 60 : 130 + i * 25, easing: EASE, fill: 'backwards' }));
  });
  if (from.el) { const src = from.el; src.style.opacity = '0'; setTimeout(() => { src.style.opacity = ''; }, D); }
  timer = setTimeout(stopAll, D + 40);
}

/** Экран плеера закрывается. Возвращает длительность (мс) или 0, если перехода не будет. */
export function shrinkNow() {
  stopAll();
  const to = spot($('#pb-cover'));
  const n = $('#now'), cover = $('#now-cover');
  if (!motionOn() || !to || !cover.offsetWidth) return 0;
  n.classList.add('morph');
  const scene = n.classList.contains('has-scene');
  const main = land(cover, to, 360, ...(scene ? [{ opacity: 1 }, { opacity: 0 }] : []));
  if (!main) { n.classList.remove('morph'); return 0; }
  live.push(main);
  live.push(n.animate({ backgroundColor: [getComputedStyle(n).backgroundColor, 'transparent'] }, { duration: 300, fill: 'forwards' }));
  live.push($('#app').animate({ opacity: [0, 1] }, { duration: 260 }));
  // Живая обложка чуть крупнее картинки под ней, а свет и краска вырезаны по форме обложки: гаснут вместе с экраном.
  const glow = ['#lux', '#ink', '.cv-live'].map((q) => $(q, n)).filter(Boolean);
  for (const el of [...parts(), ...glow]) live.push(el.animate([{}, { opacity: 0 }], { duration: 170, fill: 'forwards' }));
  return 360;
}
export const endShrink = stopAll;

// ---------- Переходы между разделами ----------

const SHARED = ['album', 'artist', 'folder'];
const cardArt = (view, c) => {
  if (!view || !SHARED.includes(view.name) || view.param == null) return null;
  const card = c.querySelector(`[data-go="${view.name}"][data-key="${CSS.escape(String(view.param))}"] :is(.card-art, .r-cover)`);
  return card;
};

/** Запомнить общую обложку до перерисовки: карточка → шапка альбома или наоборот. */
export function beforeView(from, to) {
  if (!motionOn() || (from.name === to.name && from.param === to.param)) { origin = null; return null; }
  const c = $('#content');
  const given = origin;
  origin = null;
  const fwd = given || spot(cardArt(to, c));
  const back = !fwd && SHARED.includes(from.name) ? spot($('.vh-cover', c)) : null;
  return { from, to, fwd, back };
}

export function afterView(m) {
  if (!m || m.from.name === m.to.name && m.to.name === 'search') return;
  const c = $('#content');
  if (c.classList.contains('wall-on')) return;
  const el = m.fwd ? $('.vh-cover', c) : m.back ? cardArt(m.from, c) : null;
  const at = m.fwd || m.back;
  if (el && spot(el)) fly(el, at, 420, { far: { zIndex: 5 }, own: { zIndex: 5 } });
  for (const ch of c.children) {
    if (el && ch.contains(el)) {
      const txt = ch.querySelector('.vh-text');
      if (txt) txt.animate([{ opacity: 0, translate: '14px 0' }, {}], { duration: 300, delay: 60, easing: EASE, fill: 'backwards' });
    } else ch.animate([{ opacity: 0, translate: '0 10px' }, {}], { duration: 220, easing: 'ease-out' });
  }
}

// ---------- Смена трека: старая обложка растворяется поверх новой ----------

export function swapCover(box, html) {
  if (box._html === html && box.firstElementChild) return;
  const old = box.querySelector(':scope > img, :scope > .ph');
  const animate = old && box._html && html && motionOn() && box.offsetWidth;
  box._html = html;
  box.innerHTML = html;
  if (!animate) return;
  old.classList.add('cv-old');
  box.appendChild(old);
  // 1.37: картинка рассыпается на частицы и собирается в новую; иначе — прежнее растворение.
  const fresh = box.querySelector(':scope > img:not(.cv-old)');
  if (old.src && fresh && old.src !== fresh.src && dust(box, old, fresh, () => old.remove())) return;
  old.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '1.08' }], { duration: 480, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {}).then(() => old.remove());
}

// ---------- Стиль перетекает в стиль ----------

let px = innerWidth / 2, py = innerHeight / 2, vtNo = 0;
document.addEventListener('pointerdown', (e) => { px = e.clientX; py = e.clientY; }, true);

/**
 * Новый стиль разливается по окну от места нажатия; на экране плеера обложка и название
 * переезжают на новые места. apply меняет интерфейс. false — перехода не будет, меняй сразу.
 */
export function styleMorph(apply) {
  if (!document.startViewTransition || !motionOn()) return false;
  const h = document.documentElement;
  const no = ++vtNo;
  const kind = S.nowOpen ? 'vt-now' : 'vt-flow';
  h.classList.remove('vt-now', 'vt-flow');
  h.classList.add('vt', kind);
  h.style.setProperty('--vt-x', `${px}px`);
  h.style.setProperty('--vt-y', `${py}px`);
  const done = () => { if (no === vtNo) h.classList.remove('vt', 'vt-now', 'vt-flow'); };
  const vt = document.startViewTransition(async () => { try { await apply(); } catch (e) { console.warn('style', e); } });
  vt.ready.catch(() => {});
  vt.finished.then(done, done);
  return true;
}
