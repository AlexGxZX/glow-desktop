// Glow для ПК — undo.js (1.39.5): «Отменить» после удаления — кнопка в подсказке снизу или Ctrl+Z.

import { $, LANG, toast } from './util.js';

const LIFE = 7000;
let last = null; // { run, at }

/** Подсказка с кнопкой «Отменить». run() возвращает false, если вернуть уже некуда. */
export function toastUndo(text, run) {
  last = { run, at: Date.now() };
  toast(text, LIFE);
  const b = document.createElement('button');
  b.className = 'toast-undo';
  b.textContent = LANG === 'en' ? 'Undo' : 'Отменить'; // в словаре это слово — «Cancel»
  b.title = 'Ctrl+Z';
  b.setAttribute('data-noi18n', '');
  b.onclick = undoLast;
  const box = $('#toast');
  box.append(b);
  box.classList.add('act');
}

export function undoLast() {
  const u = last;
  last = null;
  // Кнопка исчезла — и Ctrl+Z не вернёт то, о чём уже забыли.
  if (!u || Date.now() - u.at > LIFE + 3000) { toast('Отменять нечего', 1400); return; }
  toast(u.run() === false ? 'Уже не вернуть: список сменился' : 'Возвращено', 1400);
}
