// Glow для ПК — fine.js: список нуарных стилей и их ручки. Рисует их scapes.js, шейдеры — fineglsl.js, панели — fine.css.
// Ручка: [название, значение по умолчанию от 0 до 1]. Свои значения лежат в settings.styleKnobs[стиль].

export const FINE = ['orbit', 'horizon', 'tide', 'afterglow'];
export const KNOBS = {
  horizon: [['Яркость диска', 0.5], ['Наклон', 0.35], ['Звёзды', 0.5]],
  tide: [['Высота волн', 0.45], ['Отражение', 0.5], ['Звёзды', 0.5]],
  afterglow: [['Яркость неона', 0.5], ['Мокрый пол', 0.5], ['Дымка', 0.5]],
  orbit: [['Атмосфера', 0.5], ['Звёзды', 0.5], ['Огни городов', 0.5]],
};
/** Ручки стиля сейчас: три числа от 0 до 1. */
export function knobsOf(id, settings) {
  const own = (settings.styleKnobs || {})[id] || [];
  return (KNOBS[id] || []).map(([, d], i) => (Number.isFinite(own[i]) ? Math.max(0, Math.min(1, own[i])) : d));
}
