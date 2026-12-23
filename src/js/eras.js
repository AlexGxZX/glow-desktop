// Glow для ПК — eras.js (1.40): мелочи стилей эпох, которым мало CSS.

import { t as tl } from './i18n.js';
import { LOCALE } from './util.js';

/** Строка под шапкой газеты: «среда, 23 декабря 2026 г.». Дата меняется — меняется и выпуск. */
export function eraDate(now = new Date(), locale = LOCALE) {
  const s = now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function applyEra(style) {
  const st = document.body.style;
  if (style === 'gazette') st.setProperty('--era-date', JSON.stringify(eraDate()));
  else st.removeProperty('--era-date');
  // Заголовки окон на экране плеера.
  if (style === 'xp') {
    st.setProperty('--era-now', JSON.stringify(tl('Сейчас играет')));
    st.setProperty('--era-side', JSON.stringify(tl('Текст и очередь')));
  }
}
