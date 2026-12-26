// Glow для ПК — picstyle.js (1.40.1): стиль из картинки. Картинка раскладывается на цвета и характер
// (тёмная или светлая, резкая или мягкая, тёплая или холодная), из них собираются слои обычного своего стиля.
// Сама картинка нигде не хранится: в стиле остаются только цвета и то, где они лежали.

import { styleToLayers, toColor } from './editor.js';
import { contrast, hexToRgb, hslToHex, mix, rgbToHex, rgbToHsl } from './theme.js';

const GX = 4, GY = 3; // сетка пятен фона: цвета ложатся в окно так же, как лежали на картинке
const avg = (s) => (s.n ? rgbToHex([s.r / s.n, s.g / s.n, s.b / s.n]) : null);
const hsl = (hex) => rgbToHsl(hexToRgb(hex));
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/** Пиксели RGBA → из чего сделана картинка. */
export function readPicture(data, w, h) {
  const n = w * h, lum = new Float32Array(n);
  const hues = Array.from({ length: 24 }, () => ({ r: 0, g: 0, b: 0, n: 0 }));
  const cells = Array.from({ length: GX * GY }, () => ({ r: 0, g: 0, b: 0, n: 0 }));
  let light = 0, sat = 0, warm = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const [hue, s, l] = rgbToHsl([r, g, b]);
    const x = i % w, y = Math.floor(i / w);
    const chroma = s * (1 - Math.abs(2 * l - 1));
    lum[i] = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
    light += lum[i]; sat += chroma; warm += (r - b) / 255;
    const c = cells[Math.min(GY - 1, Math.floor((y / h) * GY)) * GX + Math.min(GX - 1, Math.floor((x / w) * GX))];
    c.r += r; c.g += g; c.b += b; c.n++;
    if (chroma < 0.12) continue;
    const k = chroma * chroma, H = hues[Math.floor(hue / 15) % 24]; // сочные пиксели важнее многочисленных серых
    H.r += r * k; H.g += g * k; H.b += b * k; H.n += k;
  }
  light /= n; sat /= n; warm /= n;
  let vari = 0, edge = 0, glints = 0;
  for (let i = 0; i < n; i++) {
    vari += (lum[i] - light) ** 2;
    if (lum[i] > 0.62) glints++;
    if (i % w && i >= w) edge += Math.abs(lum[i] - lum[i - 1]) + Math.abs(lum[i] - lum[i - w]);
  }
  const accents = [];
  for (const H of [...hues].sort((a, b) => b.n - a.n)) {
    if (H.n < n * 0.0006) break;
    const hex = avg(H);
    if (accents.every((a) => hueGap(hsl(a)[0], hsl(hex)[0]) > 28)) accents.push(hex);
    if (accents.length === 5) break;
  }
  return { light, sat, warm, spread: Math.sqrt(vari / n), edge: edge / n, glints: glints / n, accents, cells: cells.map(avg) };
}

/** Характер: какими будут формы, буквы и эффекты. */
export const CHARS = {
  haze: ['Дымка', { shape: [22, 28], look: ['center', 'squircle', 'circle', 'float'], type: ['rounded', 700, false], fx: { glow: 0.8, blur: true }, player: ['lights', 'breathe', 'bubble'] }],
  poster: ['Плакат', { shape: [4, 2], look: ['magazine', 'backing', 'square', 'flat'], type: ['helvetica', 800, true], fx: { glow: 0.1, borders: true }, player: ['gradient', 'beat', 'square'] }],
  night: ['Ночь', { shape: [12, 14], look: ['stage', 'neon', 'ring', 'full'], type: ['bahnschrift', 700, false], fx: { glow: 1.05 }, player: ['particles', 'beat', 'streak'] }],
  paper: ['Бумага', { shape: [6, 4], look: ['magazine', 'frame', 'circle', 'flat'], type: ['georgia', 400, false], fx: { glow: 0.08, borders: true, paper: true }, player: ['gradient', 'none', 'dot'] }],
  graphic: ['Графика', { shape: [0, 0], look: ['split', 'soft', 'square', 'flat'], type: ['inter', 700, false], fx: { glow: 0, borders: true }, player: ['blur', 'none', 'square'] }],
  paint: ['Живопись', { shape: [16, 18], look: ['split', 'tilt', 'squircle', 'float'], type: ['fraunces', 600, false], fx: { glow: 0.7 }, player: ['waves', 'parallax', 'dot'] }],
};

export function pictureChar(p) {
  if (p.sat < 0.07 && !p.accents.length) return 'graphic';
  if (p.light < 0.34 && p.glints < 0.16 && p.accents.length) return 'night';
  if (p.light > 0.55 && p.sat < 0.24 && p.warm > 0.03) return 'paper';
  if (p.edge < 0.045) return 'haze';
  if (p.edge > 0.1 && p.sat > 0.26) return 'poster';
  return 'paint';
}

/** Тянет цвет к белому или чёрному, пока он не станет виден на фоне. */
function until(hex, bg, need, to) {
  for (let i = 0; i < 24 && contrast(hex, bg) < need; i++) hex = mix(hex, to, 0.08);
  return hex;
}

/** Картинка → { layers, css, accents, char, light }. pick: { light, char, accent } — выбор человека, иначе решает картинка. */
export function pictureStyle(p, pick = {}) {
  const light = pick.light ?? (p.light > 0.56);
  const char = CHARS[pick.char] ? pick.char : pictureChar(p);
  const c = CHARS[char][1];
  const ink = light ? '#000000' : '#ffffff', deep = light ? '#ffffff' : '#000000';
  // Фон — оттенок самой картинки, но спокойный: на нём читают.
  const mid = p.cells.reduce((a, b, i) => mix(a, b, 1 / (i + 1)), p.cells[0]);
  const [mh, ms] = hsl(mid);
  const accents = p.accents.length ? p.accents : [light ? '#2c2c30' : '#e4e4e8'];
  const bg = hslToHex(mh, Math.min(ms, light ? 0.42 : 0.38), light ? 0.94 : 0.065);
  const text = until(mix(ink, bg, 0.07), bg, 13, ink);
  // Главный цвет — самый заметный из тех, что видны на фоне без правки: жёлтый на белом стал бы оливковым.
  const main = accents.includes(pick.accent) ? pick.accent : accents.find((c) => contrast(c, bg) >= 2.6) || accents[0];
  const accent = until(main, bg, 3.4, ink);
  const layers = styleToLayers('aura', {});
  layers.theme = {
    bg, text, light,
    surface: toColor(mix(bg, light ? deep : mix(ink, accent, 0.35), light ? 0.62 : 0.075), light ? 0.9 : 0.86),
    strong: toColor(mix(bg, light ? deep : mix(ink, accent, 0.5), light ? 0.5 : 0.045), 0.96),
    muted: until(mix(text, bg, 0.42), bg, 5, ink),
    line: mix(bg, mix(ink, accent, 0.4), light ? 0.14 : 0.13),
  };
  layers.accent = { ...layers.accent, source: 'fixed', color: accent, btn: char === 'graphic' ? 'text' : char === 'night' ? 'outline' : 'accent' };
  layers.shape = { radius: c.shape[0], cover: c.shape[1], kit: 'glow' };
  layers.look = { ...layers.look, layout: c.look[0], cover: c.look[1], play: c.look[2], bar: c.look[3] };
  layers.type = { ...layers.type, font: c.type[0], weight: c.type[1], upper: c.type[2] };
  layers.effects = { glow: 0, fx: 'none', art: 'none', blur: false, neon: false, borders: false, paper: false, holo: false, ...c.fx };
  layers.player = { backdrop: c.player[0], motion: c.player[1], particle: c.player[2], particles: char !== 'graphic' && char !== 'paper', scene: 'auto' };
  // Пятна цвета на тех же местах, что на картинке. Яркость прижата к фону, чтобы текст читался поверх любого.
  const blobs = p.cells.map((hex, i) => {
    const [h, s, l] = hsl(hex);
    const tone = hslToHex(h, Math.min(0.75, s * 1.15), light ? 0.8 + l * 0.12 : 0.07 + l * 0.2);
    const x = ((i % GX) + 0.5) / GX, y = (Math.floor(i / GX) + 0.5) / GY;
    return `radial-gradient(42% 52% at ${Math.round(x * 100)}% ${Math.round(y * 100)}%, ${toColor(tone, 0.86)}, ${toColor(tone, 0)})`;
  });
  const second = until(accents.find((c) => c !== main) || mix(accent, deep, 0.35), bg, 2.2, ink);
  const css = `body { --second: ${second}; }\n#bg-glow { background: ${blobs.join(',\n  ')}; }`;
  return { layers, css, accents, main, char, light, second, blobs };
}
