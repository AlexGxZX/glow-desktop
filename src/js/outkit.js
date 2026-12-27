// Glow для ПК — outkit.js (2.4): то, что видно за пределами окна. Список картин и чистые расчёты: ими пользуются
// настройки, главное окно (outside.js) и сама страница обоев и заставки (outpage.js). Состояние плеера сюда не тянем.

/** Картины обоев и заставки. auto — как у стиля Glow. */
export const PICS = {
  auto: 'Как стиль Glow', flow: 'Цвета обложки', milk: 'Визуализатор', orbit: 'Orbit', horizon: 'Horizon', tide: 'Tide', afterglow: 'Afterglow', haze: 'Morning Haze', halo: 'Halo', sunset: 'Sunset',
};
/** Что рисовать на самом деле: у стилей со своей сценой — она, у остальных — цвета обложки. own — картина своего стиля. */
export const picOf = (want, style, own = '') => {
  if (want !== 'auto') return want in PICS ? want : 'flow';
  for (const id of [own, style]) if (id && id !== 'auto' && id in PICS) return id;
  return 'flow';
};

export const LIGHT_FX = { breathe: 'Дыхание', spectrum: 'Спектр', wave: 'Волны от ударов', calm: 'Спокойный' };
export const OBS_LOOKS = { card: 'Карточка', line: 'Строка', vinyl: 'Пластинка', bars: 'Спектр' };

/** Место песни сейчас: состояние приходит редко, между сообщениями досчитываем сами. */
export const placeNow = (doc, got, now) => {
  if (!doc || !doc.path) return 0;
  const t = doc.t + (doc.playing ? (now - got + (doc.age || 0)) / 1000 * (doc.rate || 1) : 0);
  return Math.max(0, doc.dur ? Math.min(doc.dur, t) : t);
};

/** Строка текста, которая звучит. lines: [{ t, end, text }], t < 0 — текст без времени. */
export function lineAt(lines, t) {
  let hit = '';
  for (const l of lines || []) {
    if (!(l.t >= 0) || l.t > t + 0.15) break;
    // Долгий проигрыш: последняя строка не висит всю минуту.
    hit = l.end > 0 && t > l.end + 4 ? '' : l.text || '';
  }
  return hit;
}

/** Медленный сдвиг заставки: одни и те же точки экрана не светятся часами. t — секунды, → доли экрана. */
export const drift = (t) => [Math.sin(t / 97) * 0.022 + Math.sin(t / 41) * 0.006, Math.cos(t / 83) * 0.018 + Math.sin(t / 53) * 0.005];

/** Часы песни: 3:07. */
export const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
