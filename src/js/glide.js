// Glow для ПК — glide.js (1.39.3): плавная прокрутка. Колесо мыши шлёт рывки по 100 точек; список едет
// к цели и мягко тормозит, новые щелчки продолжают движение. Тачпад и так плавный — его не трогаем.

import { S, settings } from './state.js';

const TAU = 75; // мс: за это время проходим около двух третей пути
const runs = new Map(); // элемент → { to, y, set, at, tau }
let raf = 0;

export const glideOn = () => settings.smoothScroll !== false && settings.animations !== false && !document.hidden;

const maxTop = (el) => Math.max(0, el.scrollHeight - el.clientHeight);
/** Ставим место сами и сразу сообщаем: строки списка дорисуются в этом же кадре, без пустых полос. */
function put(el, y) {
  el.scrollTo({ top: y, behavior: 'instant' });
  el.dispatchEvent(new Event('scroll'));
}

function step(now) {
  raf = 0;
  for (const [el, r] of runs) {
    // Место сменил кто-то другой (ползунок, клавиши, новый раздел) или элемент исчез: уступаем.
    if (!el.isConnected || Math.abs(el.scrollTop - r.set) > 2) { runs.delete(el); continue; }
    const dt = Math.min(50, Math.max(1, now - r.at));
    r.at = now;
    r.to = Math.min(r.to, maxTop(el));
    r.y += (r.to - r.y) * (1 - Math.exp(-dt / r.tau));
    if (Math.abs(r.to - r.y) < 0.6) { put(el, r.to); runs.delete(el); continue; }
    put(el, r.y);
    r.set = el.scrollTop;
  }
  if (runs.size) raf = requestAnimationFrame(step);
}

/** Доехать до места `top`. `near` — если до цели далеко, сначала оказаться рядом (экранов). */
export function glideTo(el, top, { tau = TAU, near = 0 } = {}) {
  if (!el) return;
  const to = Math.min(maxTop(el), Math.max(0, top));
  if (!glideOn()) { runs.delete(el); put(el, to); return; }
  const far = near * el.clientHeight;
  if (far && Math.abs(to - el.scrollTop) > far) { runs.delete(el); put(el, to - Math.sign(to - el.scrollTop) * far); }
  const r = runs.get(el), y = el.scrollTop;
  if (r && Math.abs(y - r.set) <= 2) { r.to = to; r.tau = tau; } else runs.set(el, { to, y, set: y, at: performance.now(), tau });
  if (!raf) raf = requestAnimationFrame(step);
}
/** Куда блок едет сейчас: место, на котором он остановится. */
export const glideGoal = (el) => { const r = runs.get(el); return r && Math.abs(el.scrollTop - r.set) <= 2 ? r.to : el.scrollTop; };
export function glideBy(el, dy, opts) {
  const r = runs.get(el);
  glideTo(el, (r && Math.abs(el.scrollTop - r.set) <= 2 ? r.to : el.scrollTop) + dy, opts);
}
/** Показать элемент внутри прокручиваемого блока: сдвиг ровно на столько, сколько не хватает. */
export function glideInto(box, el, { center = false, ...opts } = {}) {
  if (!box || !el) return;
  const b = box.getBoundingClientRect(), e = el.getBoundingClientRect();
  const r = runs.get(box), left = r ? r.to - box.scrollTop : 0; // сколько ещё проедет само
  const top = e.top - b.top - left, end = e.bottom - b.top - left;
  const dy = center ? (top + end - box.clientHeight) / 2 : top < 0 ? top : end > box.clientHeight ? end - box.clientHeight : 0;
  if (dy) glideBy(box, dy, opts);
}

/** Ближайший блок с прокруткой. */
export function scroller(el, dy = 0) {
  for (; el && el.nodeType === 1 && el !== document.body; el = el.parentElement) {
    const over = el.scrollHeight - el.clientHeight;
    if (over < 1) continue;
    const st = getComputedStyle(el);
    if (!/auto|scroll/.test(st.overflowY)) continue;
    const y = el.scrollTop;
    if (!dy || runs.has(el) || (dy > 0 ? y < over - 1 : y > 0) || /contain|none/.test(st.overscrollBehaviorY)) return el;
  }
  return null;
}

/** Колесо мыши, а не тачпад: полные щелчки по 120. Тачпад шлёт мелкие сдвиги, у него wheelDelta = −3·delta. */
export function mouseWheel(e) {
  const w = e.wheelDeltaY || 0;
  return !!w && w % 120 === 0 && Math.abs(e.deltaY) >= 1 && Math.abs(w + 3 * e.deltaY) > 1;
}

export function initGlide() {
  window.addEventListener('wheel', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.shiftKey || e.altKey || !e.deltaY || e.deltaMode || S.mini || !glideOn() || !mouseWheel(e)) return;
    const el = scroller(e.target, e.deltaY);
    if (!el) return;
    e.preventDefault();
    glideBy(el, e.deltaY);
  }, { passive: false });
}

// ---------- Мягкий уход ----------

const soft = () => settings.animations !== false && !document.hidden;
/** Убрать всплывающий элемент: гаснет и исчезает. Нажатия он уже не ловит, id отдаёт сразу. */
export function bye(el, ms = 130, to = { opacity: 0, scale: '.98' }) {
  if (!el) return;
  el.removeAttribute('id');
  if (!soft() || !el.isConnected) { el.remove(); return; }
  el.style.pointerEvents = 'none';
  el.animate([{}, to], { duration: ms, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {}).then(() => el.remove());
}
/** Спрятать элемент классом hidden, но дать ему догаснуть (стиль .hidden.bye). Убираем по концу
 *  самой анимации: первый кадр может задержаться, и таймер срезал бы её на середине. */
export function fadeHide(el, ms = 120) {
  if (el.classList.contains('hidden')) return;
  el.classList.add('hidden');
  if (!soft()) return;
  el.classList.add('bye');
  const end = (e) => { if (e && e.target !== el) return; unhook(el); el.classList.remove('bye'); };
  el._byeEnd = end;
  el.addEventListener('animationend', end);
  el._bye = setTimeout(end, ms + 600); // если анимации нет вовсе
}
function unhook(el) { clearTimeout(el._bye); if (el._byeEnd) el.removeEventListener('animationend', el._byeEnd); el._byeEnd = null; }
export function show(el) { unhook(el); el.classList.remove('hidden', 'bye'); }
