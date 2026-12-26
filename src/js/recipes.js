// Glow для ПК — recipes.js: заготовки мастерской. Каждая собрана только из настроек, которые есть в панели.

const dark = (bg, text, muted, strong, a = 0.96) => ({ bg, text, muted, surface: '#ffffff0f', strong: strong + Math.round(a * 255).toString(16), line: '#ffffff1a', light: false });
const quiet = { glow: 0.35, fx: 'none', art: 'none', blur: false, neon: false, borders: false, paper: false, holo: false };

export const RECIPES = [
  { id: 'rain', name: 'Ночной дождь', layers: {
    theme: dark('#070b12', '#e9eef6', '#8d9bb0', '#0b111b', 0.9), accent: { source: 'fixed', color: '#6cb2ff', second: '#ff5b4a', btn: 'outline' }, shape: { radius: 6, cover: 4 }, effects: quiet,
    type: { font: 'bahnschrift', weight: 700, upper: true, track: 0.05, size: 46 }, look: { play: 'ring', bar: 'flat', rows: 'lines', lib: 'poster', layout: 'cinema', cover: 'soft' },
    light: { p1: 0.5, x1: 82, y1: 4, s1: 58, p2: 0.42, x2: 30, y2: 100, s2: 42, rim: 'top', rp: 0.55, line: 0.6 }, air: { wet: 0.85, haze: 0.4, vig: 0.4, grain: 0.18 }, mat: { kind: 'glass', p: 0.5, depth: 0.2 } } },
  { id: 'blinds', name: 'Жалюзи', layers: {
    theme: dark('#0c0907', '#f5eadb', '#ab9b88', '#130e0a'), accent: { source: 'fixed', color: '#ffb765', second: '#8c3b1f', btn: 'accent' }, shape: { radius: 2, cover: 2 }, effects: { ...quiet, glow: 0.15 },
    type: { font: 'playfair', weight: 700, upper: false, track: -0.015, size: 54 }, look: { play: 'circle', bar: 'flat', rows: 'lines', lib: 'grid', layout: 'magazine', cover: 'soft' },
    light: { p1: 0.24, x1: 92, y1: 6, s1: 62, bp: 0.36, ba: 14, bw: 54, bs: 45 }, air: { vig: 0.75, grain: 0.35 }, mat: { kind: 'matte', p: 0.3, depth: 0.5 } } },
  { id: 'lacquer', name: 'Чёрный лак', layers: {
    theme: dark('#08080a', '#f4f2f2', '#a19c9f', '#121215'), accent: { source: 'fixed', color: '#f0354b', second: '#5a1020', btn: 'accent' }, shape: { radius: 14, cover: 10 }, effects: { ...quiet, glow: 0.4 },
    type: { font: 'inter', weight: 600, upper: false, track: -0.03, size: 48 }, look: { play: 'circle', bar: 'float', rows: 'soft', lib: 'cards', layout: 'center', cover: 'reflect' },
    light: { p1: 0.34, x1: 50, y1: -8, s1: 62, rim: 'top', rp: 0.8, rw: 1 }, air: { vig: 0.45 }, mat: { kind: 'lacquer', p: 0.55, depth: 0.7 } } },
  { id: 'steel', name: 'Холодная сталь', layers: {
    theme: dark('#0e1114', '#eaf0f4', '#97a3ad', '#1b2025'), accent: { source: 'fixed', color: '#c3dcec', second: '#3c6480', btn: 'accent' }, shape: { radius: 5, cover: 3 }, effects: { ...quiet, glow: 0.2 },
    type: { font: 'bebas', weight: 400, upper: true, track: 0.045, size: 60 }, look: { play: 'square', bar: 'full', rows: 'zebra', lib: 'list', layout: 'deck', cover: 'frame' },
    light: { p1: 0.3, x1: 12, y1: 0, s1: 60, rim: 'top', rp: 0.5 }, air: { vig: 0.35, grain: 0.15 }, mat: { kind: 'metal', p: 0.55, depth: 0.5 } } },
  { id: 'velvet', name: 'Бархатный зал', layers: {
    theme: dark('#17060c', '#f7e6e2', '#bd969b', '#220a12'), accent: { source: 'fixed', color: '#e9b39a', second: '#8d1f3a', btn: 'accent' }, shape: { radius: 10, cover: 8 }, effects: { ...quiet, glow: 0.3 },
    type: { font: 'cormorant', weight: 600, upper: false, track: 0, size: 62 }, look: { play: 'ring', bar: 'full', rows: 'lines', lib: 'shelf', layout: 'stage', cover: 'frame' },
    light: { p1: 0.55, x1: 50, y1: -10, s1: 66, c1: 'second', p2: 0.25, x2: 50, y2: 104, s2: 46, c2: 'accent' }, air: { vig: 0.7, grain: 0.2 }, mat: { kind: 'fabric', p: 0.6, depth: 0.5 } } },
  { id: 'smoke', name: 'Дымный клуб', layers: {
    theme: dark('#0a0b10', '#eceaf4', '#9d9ab0', '#10111a', 0.8), accent: { source: 'fixed', color: '#63d6c5', second: '#7d5cf0', btn: 'glass' }, shape: { radius: 18, cover: 16 }, effects: { ...quiet, glow: 0.5 },
    type: { font: 'jost', weight: 300, upper: false, track: -0.01, size: 56 }, look: { play: 'circle', bar: 'float', rows: 'pills', lib: 'poster', layout: 'center', cover: 'soft' },
    light: { p1: 0.42, x1: 22, y1: 0, s1: 52, c1: 'second', p2: 0.4, x2: 88, y2: 30, s2: 48, c2: 'accent' }, air: { haze: 0.85, vig: 0.4, grain: 0.22 }, mat: { kind: 'glass', p: 0.7, depth: 0.3 } } },
  { id: 'sign', name: 'Вывеска', layers: {
    theme: dark('#0b0710', '#fdf0f8', '#a893ae', '#120b19'), accent: { source: 'fixed', color: '#ff4f9a', second: '#35dcff', btn: 'outline' }, shape: { radius: 8, cover: 6 }, effects: { ...quiet, glow: 0.7, neon: true },
    type: { font: 'pacifico', weight: 400, upper: false, track: 0, size: 54 }, look: { play: 'ring', bar: 'flat', rows: 'soft', lib: 'grid', layout: 'split', cover: 'neon' },
    light: { p1: 0.35, x1: 14, y1: 6, s1: 44, p2: 0.3, x2: 92, y2: 92, s2: 46, rim: 'all', rp: 0.4, txt: 0.7, line: 0.9 }, air: { wet: 0.4, vig: 0.4 }, mat: { kind: 'none' }, move: { hover: 'glow', flicker: true } } },
  { id: 'white', name: 'Белая ночь', layers: {
    theme: { bg: '#e6eaee', text: '#14202b', muted: '#50606e', surface: '#0f20300d', strong: '#f7f9faf2', line: '#14202b1f', light: true }, accent: { source: 'fixed', color: '#1f5fa8', second: '#e79a6b', btn: 'text' }, shape: { radius: 12, cover: 8 }, effects: { ...quiet, glow: 0.15 },
    type: { font: 'forum', weight: 400, upper: false, track: 0, size: 56 }, look: { play: 'circle', bar: 'float', rows: 'lines', lib: 'cards', layout: 'magazine', cover: 'soft' },
    light: { p1: 0.5, x1: 88, y1: 96, s1: 60, c1: 'second', p2: 0.26, x2: 10, y2: 0, s2: 50, c2: 'accent' }, air: { haze: 0.35 }, mat: { kind: 'glass', p: 0.4, depth: 0.25 } } },
];
