// Glow для ПК — mirror.js (2.2): общие состояния окна классами на <body> и <html>.
// Раньше их узнавал CSS: body:has(#queue:not(.hidden)). Из-за таких правил браузер на каждую новую строку
// списка перепроверял всю страницу, и прокрутка теряла кадры. Не добавляй :has() к body, html и #content.

import { $ } from './util.js';

const set = (el, name, on) => { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); };
const has = (el, c) => !!el && el.classList.contains(c);

function look() {
  const b = document.body, now = $('#now'), open = !!now && !has(now, 'hidden');
  set(b, 'is-panel', !has($('#queue'), 'hidden'));
  set(b, 'is-pane', !has($('#pane'), 'hidden'));
  set(b, 'is-now', open);
  set(b, 'is-exp', open && has(now, 'exp'));
  set(b, 'is-milk', has(now, 'milk-in'));
  set(b, 'is-wall', has($('#content'), 'wall-on'));
  set(b, 'is-voice', has($('#voice'), 'on'));
  set(b, 'is-lab', !!$('#lab-dock'));
  set(document.documentElement, 'is-clear', (has(b, 'vid-mpv') && has(b, 'vid-open')) || (has(b, 'mini') && has(b, 'mini-skinned')));
}

export function initMirror() {
  // Наблюдатель срабатывает до отрисовки того же кадра: промежуточного вида не бывает.
  const o = new MutationObserver(look), cls = { attributes: true, attributeFilter: ['class'] };
  for (const el of [document.body, $('#now'), $('#queue'), $('#pane'), $('#content')]) if (el) o.observe(el, cls);
  // Панель «Глоу» и мастерская появляются по требованию, прямо в <body>.
  new MutationObserver(() => { const v = $('#voice'); if (v && !v._seen) { v._seen = true; o.observe(v, cls); } look(); }).observe(document.body, { childList: true });
  look();
}
