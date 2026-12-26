// Стили Glow — те же значения, что в Theme.kt Android-версии (и в дизайн-системе Glow).

export const STYLES = {
  aura: {
    name: 'Aura', sub: 'Свечение',
    bg: '#0b0b0f', text: '#f4f4f6', muted: '#9a9aa6',
    surface: 'rgba(255,255,255,0.06)', strong: 'rgba(28,28,36,0.92)', line: 'rgba(255,255,255,0.07)',
    accent: '#7c5cff', btn: '#f4f4f6', onBtn: '#0b0b0f',
    glow: 1, radius: 20, cover: 28, particle: 'dot',

    motif: 'rays',
  },
  dynamic: {
    name: 'Dynamic Art', sub: 'Цвет обложки', dynamic: true,
    bg: '#512a22', text: '#ffffff', muted: 'rgba(255,208,197,0.85)',
    surface: 'rgba(255,255,255,0.08)', strong: 'rgba(53,27,22,0.95)', line: 'rgba(255,255,255,0.10)',
    accent: '#ff7a59', btn: '#ffffff', onBtn: '#311914',
    glow: 0.8, radius: 24, cover: 32, particle: 'dot',
  },
  premium: {
    name: 'Dark Premium', sub: 'Золото на чёрном',
    bg: '#050505', text: '#f5f1e8', muted: '#9c968a',
    surface: '#121211', strong: 'rgba(22,22,20,0.95)', line: '#22211e',
    accent: '#e2b857', btn: '#e2b857', onBtn: '#16120a',
    glow: 0.45, radius: 18, cover: 18, particle: 'spark',

    motif: 'velvet', scene: 'vinyl',
  },
  light: {
    name: 'Clean Light', sub: 'Светлая', light: true,
    bg: '#f6f6f3', text: '#16161a', muted: '#6b6b73',
    surface: '#ffffff', strong: 'rgba(255,255,255,0.97)', line: '#e6e6e1',
    accent: '#3f6bff', btn: '#16161a', onBtn: '#ffffff',
    glow: 0.35, radius: 22, cover: 26, particle: 'dot',
  },
  swiss: {
    name: 'Swiss', sub: 'Типографика',
    bg: '#0e0e0e', text: '#f2f0eb', muted: '#a3a19b',
    surface: '#1c1c1b', strong: '#1c1c1b', line: '#2a2a28',
    accent: '#ff4a1c', btn: '#f4f4f6', onBtn: '#0b0b0f',
    glow: 0, radius: 0, cover: 0, particle: 'square',
  },
  glass: {
    name: 'Liquid Glass', sub: 'Стекло', glass: true,
    bg: '#07070b', text: '#ffffff', muted: 'rgba(255,255,255,0.78)',
    surface: 'rgba(255,255,255,0.10)', strong: 'rgba(255,255,255,0.14)', line: 'rgba(255,255,255,0.22)',
    accent: '#5b7cff', btn: 'rgba(255,255,255,0.28)', onBtn: '#ffffff',
    glow: 0, radius: 28, cover: 30, particle: 'bubble', liquid: true, fx: 'liquid',
  },
  holo: {
    name: 'Holographic', sub: 'Перламутр и перелив', holo: true, holoStyle: true, fx: 'holo',
    bg: '#0c0b16', text: '#f4f2ff', muted: '#a9a6c4',
    surface: 'rgba(255,255,255,0.05)', strong: 'rgba(18,16,32,0.86)', line: 'rgba(200,190,255,0.12)',
    accent: '#a8c0ff', btn: '#f4f2ff', onBtn: '#0c0b16',
    glow: 0.7, radius: 22, cover: 30, particle: 'prism',
    preview: 'conic-gradient(from 200deg at 30% 40%, #ff9ad5, #a8c0ff, #8ffff0, #fff6a8, #ff9ad5)',
  },
  mglass: {
    ...md3Style('Material Glass', 'Material 3 и стекло', '#111015', '#c9a8ff', '#4a3a78'),
    mglass: true, liquid: true, blur: true, floatBar: true, fx: 'liquid', particle: 'bubble', radius: 20, cover: 28,
    preview: 'radial-gradient(55% 70% at 25% 35%, #9a6bffaa, transparent 70%), radial-gradient(50% 60% at 80% 70%, #ff8ad888, transparent 70%), #111015',
  },
  aurora: {
    name: 'Aurora', sub: 'Северное сияние', fx: 'aurora', blur: true,
    bg: '#06070d', text: '#f3f4fa', muted: '#959aae',
    surface: 'rgba(255,255,255,0.05)', strong: 'rgba(12,14,26,0.62)', line: 'rgba(255,255,255,0.08)',
    accent: '#4fe3c1', btn: '#f3f4fa', onBtn: '#06070d',
    glow: 1.1, radius: 22, cover: 26, particle: 'dot',
    preview: 'radial-gradient(70% 90% at 15% 20%, #4fe3c1aa, transparent 70%), radial-gradient(60% 90% at 85% 70%, #8b5cffaa, transparent 70%), radial-gradient(50% 60% at 60% 0%, #ff5cc866, transparent 70%), #06070d',
  },
  noir: {
    name: 'Neo-Noir', sub: 'Неоновый минимализм', neon: true, sideNow: true,
    bg: '#050505', text: '#f4f4f5', muted: '#8b8b92',
    surface: '#0e0e10', strong: 'rgba(9,9,11,0.97)', line: '#1d1d21',
    accent: '#ff2e63', btn: 'rgba(0,0,0,0)', onBtn: '#ff2e63',
    glow: 0.6, radius: 4, cover: 4, particle: 'streak',

    motif: 'neonrain',
  },
  space: {
    name: 'Deep Space', sub: 'Космическая глубина', fx: 'space', blur: true,
    bg: '#05061a', text: '#eef0ff', muted: '#b2b6de',
    surface: 'rgba(140,150,255,0.07)', strong: 'rgba(10,12,38,0.7)', line: 'rgba(150,160,255,0.13)',
    accent: '#8b7bff', btn: '#eef0ff', onBtn: '#05061a',
    glow: 0.95, radius: 20, cover: 24, particle: 'star',
    preview: 'radial-gradient(1.5px 1.5px at 20% 30%, #fff, transparent), radial-gradient(1px 1px at 70% 20%, #fff, transparent), radial-gradient(1px 1px at 85% 75%, #fff, transparent), radial-gradient(1.5px 1.5px at 40% 85%, #fff, transparent), radial-gradient(55% 75% at 75% 35%, #8b7bff77, transparent 70%), radial-gradient(45% 60% at 15% 80%, #3fb5ff55, transparent 70%), #05061a',

    scene: 'planet',
  },
  soft: {
    name: 'Soft Minimal', sub: 'Мягкий минимализм', light: true, soften: 0.35,
    bg: '#f3efe8', text: '#2b2824', muted: '#6f695f',
    surface: '#faf8f4', strong: 'rgba(250,248,244,0.96)', line: '#e3ddd2',
    accent: '#a07850', btn: '#2b2824', onBtn: '#faf8f4',
    glow: 0.25, radius: 16, cover: 18, particle: 'dot',
  },
  nordic: {
    name: 'Nordic', sub: 'Скандинавский минимализм', light: true, soften: 0.2, softenTo: '#7a8590',
    bg: '#eef0f1', text: '#1f2326', muted: '#5f666c',
    surface: '#f8f9f9', strong: 'rgba(248,249,249,0.96)', line: '#dde1e4',
    accent: '#5b7a99', btn: '#1f2326', onBtn: '#f8f9f9',
    glow: 0.15, radius: 10, cover: 10, particle: 'dot',

    motif: 'snow', particle: 'snow',
  },
  fluent: {
    name: 'Fluent', sub: 'Windows 11, Mica', mica: true, blur: true, btnAccent: true,
    bg: '#202020', text: '#ffffff', muted: '#c5c5c5',
    surface: 'rgba(255,255,255,0.055)', strong: 'rgba(44,44,44,0.78)', line: 'rgba(255,255,255,0.08)',
    accent: '#60cdff', btn: '#60cdff', onBtn: '#000000',
    glow: 0.2, radius: 8, cover: 8, particle: 'dot',
    preview: 'linear-gradient(135deg, #2b2b33, #1d2027 60%, #262230)',
  },
  mono: {
    name: 'Monochrome', sub: 'Строгий монохром', mono: true,
    bg: '#0a0a0a', text: '#f2f2f2', muted: '#8c8c8c',
    surface: '#141414', strong: 'rgba(12,12,12,0.97)', line: '#262626',
    accent: '#f2f2f2', btn: '#f2f2f2', onBtn: '#0a0a0a',
    glow: 0, radius: 6, cover: 4, particle: 'dot',

    particle: 'streak',
  },
  ambient: {
    name: 'Ambient', sub: 'Атмосферный минимализм', fx: 'ambient', blur: true,
    bg: '#0d0e12', text: '#ecebf0', muted: '#a3a2ad',
    surface: 'rgba(255,255,255,0.04)', strong: 'rgba(13,14,18,0.35)', line: 'rgba(255,255,255,0.05)',
    accent: '#c08bff', btn: '#ecebf0', onBtn: '#0d0e12',
    glow: 0.7, radius: 18, cover: 22, particle: 'dot',
    preview: 'radial-gradient(45% 60% at 25% 35%, #c08bff66, transparent 70%), radial-gradient(45% 60% at 75% 65%, #ff9a7a55, transparent 70%), radial-gradient(40% 50% at 70% 15%, #6fd3ff44, transparent 70%), #0d0e12',

    scene: 'lava',
  },
  softdark: {
    name: 'Soft Dark', sub: 'Мягкая тёмная', borders: true,
    bg: '#1e1f22', text: '#dcdde0', muted: '#9a9ca3',
    surface: '#26272b', strong: '#232428', line: '#34363b',
    accent: '#8ab4f8', btn: '#dcdde0', onBtn: '#1e1f22',
    glow: 0.12, radius: 10, cover: 12, particle: 'dot',

    motif: 'fireflies', particle: 'firefly',
  },
  studio: {
    name: 'Studio', sub: 'Музыкальная студия', studio: true,
    bg: '#141619', text: '#e6e8eb', muted: '#8b9099',
    surface: '#1b1e22', strong: '#181a1e', line: '#2a2e34',
    accent: '#3ddc84', btn: '#e6e8eb', onBtn: '#141619',
    glow: 0.2, radius: 4, cover: 4, particle: 'square',

    scene: 'cassette',
  },
  paper: {
    name: 'Warm Paper', sub: 'Тёплая бумага', light: true, soften: 0.4, softenTo: '#b5532c',
    bg: '#f4ece0', text: '#3b2a20', muted: '#6b5848',
    surface: '#fbf6ec', strong: 'rgba(251,246,236,0.97)', line: '#e6d9c6',
    accent: '#c4643a', btn: '#3b2a20', onBtn: '#fbf6ec',
    glow: 0.12, radius: 8, cover: 4, particle: 'dot',
    motif: 'dust',
  },

  // ---- Эпохи (1.40). own — цвета своей эпохи, а не обложки; оформление — eras.css ----
  xp: {
    name: 'Millennium', sub: '2001: синие окна и плеер-прибор', light: true, own: true,
    bg: '#f2f0e4', text: '#1a1a1a', muted: '#5a5a55',
    surface: '#ffffff', strong: '#ece9d8', line: '#c9c5b0',
    accent: '#2a62d8', second: '#3c9a2e', btn: '#2a62d8', onBtn: '#ffffff',
    glow: 0, radius: 6, cover: 3, particle: 'square',
    preview: 'linear-gradient(#2f6fe8 0 14px, transparent 14px), linear-gradient(100deg, #7ba2e7 0 30%, #f2f0e4 30%)',
  },
  aero: {
    name: 'Frutiger Aero', sub: '2007: глянец, небо и трава', light: true, own: true, blur: true,
    bg: '#d9f1fb', text: '#0d3550', muted: '#2a4f67',
    surface: 'rgba(255,255,255,0.55)', strong: 'rgba(240,251,255,0.80)', line: 'rgba(20,110,160,0.20)',
    accent: '#0c86c6', second: '#5fae1f', btn: '#0c86c6', onBtn: '#ffffff',
    glow: 0.5, radius: 14, cover: 14, particle: 'bubble', motif: 'bubbles',
    preview: 'radial-gradient(70% 60% at 80% 0, #fff, transparent 70%), linear-gradient(#5cc4f0, #c9f0fb 62%, #8fd048 64%, #4f9a1c)',
  },
  term: {
    name: 'Терминал', sub: '1983: зелёный люминофор', own: true,
    bg: '#030a05', text: '#8dffa9', muted: '#4fae69',
    surface: 'rgba(80,255,130,0.06)', strong: '#051009', line: 'rgba(90,255,140,0.26)',
    accent: '#4dff7c', second: '#1c8f3f', btn: '#4dff7c', onBtn: '#031006',
    glow: 0.55, radius: 0, cover: 0, particle: 'square',
    preview: 'repeating-linear-gradient(rgba(0,0,0,.35) 0 1px, transparent 1px 3px), radial-gradient(90% 90% at 50% 50%, #0c2a15, #030a05)',
  },
  mag70: {
    name: 'Журнал 70-х', sub: '1974: полосы, охра, толстые буквы', light: true, own: true,
    bg: '#f4e4c1', text: '#3a2115', muted: '#7b5a40',
    surface: '#fbf0d6', strong: '#f9ebcb', line: '#dcc394',
    accent: '#cf4f1a', second: '#e6a02c', btn: '#3a2115', onBtn: '#fbf0d6',
    glow: 0, radius: 18, cover: 18, particle: 'dot',
    preview: 'radial-gradient(circle at 100% 100%, #7a3b1d 0 38px, #cf4f1a 38px 56px, #e6a02c 56px 74px, #2f7f78 74px 92px, transparent 92px), #f4e4c1',
  },
  anime: {
    name: 'Аниме по ТВ', sub: '1995: сумерки, титры и кассета', own: true,
    bg: '#17133a', text: '#fff3e6', muted: '#b9add9',
    surface: 'rgba(255,220,240,0.08)', strong: 'rgba(30,23,72,0.95)', line: 'rgba(255,200,230,0.16)',
    accent: '#ff7eb0', second: '#ffd54a', btn: '#ffd54a', onBtn: '#251a4d',
    glow: 0.55, radius: 8, cover: 6, particle: 'star',
    preview: 'radial-gradient(circle at 78% 34%, #ffe9b0 0 15px, transparent 16px), linear-gradient(#221b57, #7b3f8f 60%, #ff8f7a 100%)',
  },
  gazette: {
    name: 'Газета', sub: '1936: чёрная краска и колонки', light: true, own: true,
    bg: '#efeadd', text: '#1b1916', muted: '#5f594f',
    surface: 'rgba(27,25,22,0.05)', strong: '#e9e3d4', line: '#a9a294',
    accent: '#1b1916', second: '#6d665b', btn: '#1b1916', onBtn: '#efeadd',
    glow: 0, radius: 0, cover: 0, particle: 'dot',
    preview: 'linear-gradient(#1b1916 0 3px, transparent 3px 6px, #1b1916 6px 7px, transparent 7px), #efeadd',
  },

  // ---- Экспериментальные (2.0). Оформление — exp.css, рисунки материалов — img/ ----
  notebook: {
    name: 'Школьная тетрадь', sub: 'Парта, клетка и шариковая ручка', light: true, own: true,
    bg: '#efeadd', text: '#1f3691', muted: '#5b678f',
    surface: 'rgba(31,54,145,0.05)', strong: '#f4efe2', line: 'rgba(31,54,145,0.24)',
    accent: '#b8202f', second: '#2f6a4d', btn: '#1f3691', onBtn: '#f7f3e8',
    glow: 0, radius: 5, cover: 2, particle: 'dot',
    preview: 'linear-gradient(90deg, #1f5a3f 0 30%, transparent 30%), linear-gradient(90deg, transparent 38%, #d0425488 38% 39%, transparent 39%), repeating-linear-gradient(#7088c866 0 1px, transparent 1px 11px), repeating-linear-gradient(90deg, #7088c866 0 1px, transparent 1px 11px), #efeadd',
  },
  graffiti: {
    name: 'Граффити', sub: 'Кирпич, баллоны и трафареты', own: true,
    bg: '#1f1d20', text: '#f6f2e8', muted: '#b7b0ab',
    surface: 'rgba(246,242,232,0.06)', strong: '#29262b', line: 'rgba(246,242,232,0.16)',
    accent: '#ffb020', second: '#1fa9c4', btn: '#ffb020', onBtn: '#17131a',
    glow: 0, radius: 2, cover: 0, particle: 'dot',
    preview: 'radial-gradient(circle at 70% 45%, #ffb020 0 16px, transparent 17px), linear-gradient(90deg, #7d3f2e 0 30%, transparent 30%), #1f1d20',
  },
  kintsugi: {
    name: 'Кинцуги', sub: 'Чёрный лак, глазурь и золото', own: true,
    bg: '#140d0b', text: '#f4e8d3', muted: '#b9a48a',
    surface: 'rgba(255,226,170,0.06)', strong: '#21140f', line: 'rgba(226,172,73,0.24)',
    accent: '#e8b04a', second: '#8a5a20', btn: '#e8b04a', onBtn: '#281404',
    glow: 0, radius: 10, cover: 9, particle: 'dot',
    preview: 'linear-gradient(118deg, transparent 47%, #f0b545 47.5% 50%, transparent 50.5%), linear-gradient(28deg, transparent 57%, #f0b545 57.5% 59.5%, transparent 60%), linear-gradient(90deg, #5f3f2b 0 26%, transparent 26%), #140d0b',
  },
  vhs: {
    name: 'VHS', sub: 'Кинескоп, кассеты и видеомагнитофон', own: true,
    bg: '#0b1130', text: '#f3f7ff', muted: '#a3b0d8',
    surface: 'rgba(190,210,255,0.07)', strong: '#141b42', line: 'rgba(190,210,255,0.18)',
    accent: '#ffe640', second: '#35d6ff', btn: '#ffe640', onBtn: '#10163a',
    glow: 0, radius: 3, cover: 2, particle: 'square',
    preview: 'repeating-linear-gradient(#0004 0 1px, transparent 1px 3px), linear-gradient(#ffe640 0 0) 60% 62% / 38% 12% no-repeat, linear-gradient(#f3f7ff 0 0) 48% 40% / 22% 8% no-repeat, linear-gradient(90deg, #2a2a2e 0 24%, transparent 24%), #16259a',
  },

  // ---- Живой свет. Фон рисуют scapes.js и scapesglsl.js, панели — scapes.css ----
  haze: {
    name: 'Morning Haze', sub: 'Горы в утреннем тумане', light: true, soften: 0.5, softenTo: '#5d7390',
    bg: '#eef0f2', text: '#2c3a4b', muted: '#48566a',
    surface: 'rgba(255,255,255,0.42)', strong: 'rgba(250,250,250,0.90)', line: 'rgba(70,95,125,0.12)',
    accent: '#e08a63', btn: '#ffffff', onBtn: '#35506b',
    glow: 0.3, radius: 26, cover: 26, particle: 'dot',
    preview: 'radial-gradient(circle at 78% 34%, #fffaf0 0 13px, #ffe2c800 40px), radial-gradient(70% 40% at 30% 100%, #8ea3b8, transparent 72%), radial-gradient(60% 34% at 86% 104%, #7790a6, transparent 74%), linear-gradient(#bfd6ea, #ffdcc8 55%, #fff5ea 78%, #e6ebef)',
  },
  halo: {
    name: 'Halo', sub: 'Контур света на чёрном',
    bg: '#050507', text: '#f1f2f6', muted: '#8d909c',
    surface: 'rgba(255,255,255,0.025)', strong: 'rgba(7,7,10,0.94)', line: 'rgba(255,255,255,0.13)',
    accent: '#9fb8ff', btn: 'rgba(0,0,0,0)', onBtn: '#9fb8ff',
    glow: 0.8, radius: 16, cover: 20, particle: 'dot',
    preview: 'radial-gradient(120% 150% at 78% 50%, transparent 0 22%, #cfdcff 22.6%, transparent 23.4% 34%, #9fb8ff88 34.6%, transparent 35.4% 46%, #9fb8ff44 46.6%, transparent 47.4%), #050507',
  },
  sunset: {
    name: 'Sunset', sub: 'Закат длиной в песню',
    bg: '#2b1a3a', text: '#fff4e8', muted: '#e2c3bf',
    surface: 'rgba(255,225,205,0.10)', strong: 'rgba(40,22,52,0.93)', line: 'rgba(255,225,205,0.16)',
    accent: '#ffb27a', btn: '#fff1dc', onBtn: '#4a2342',
    glow: 0.4, radius: 20, cover: 20, particle: 'dot',
    preview: 'radial-gradient(circle at 72% 64%, #fff0c4 0 13px, transparent 14px), linear-gradient(transparent 72%, #4b2a58 72%), linear-gradient(#4a3f7d, #c0607a 45%, #f9a55b 72%)',
  },

  // ---- Нуар. Фон рисуют scapes.js и fineglsl.js, панели — fine.css. lift — насколько акцент обязан быть виден на чёрном ----
  orbit: {
    name: 'Orbit', sub: 'Рассвет на краю ночной планеты', lift: 5.5,
    bg: '#030408', text: '#eef2fb', muted: '#949db3',
    surface: 'rgba(255,255,255,0.04)', strong: 'rgba(13,13,17,0.95)', line: 'rgba(255,255,255,0.11)',
    accent: '#6f9dff', btn: 'rgba(0,0,0,0)', onBtn: '#eef2fb',
    glow: 0.6, radius: 12, cover: 8, particle: 'dot',
    preview: 'radial-gradient(circle at 50% 330%, #030408 0 74.4%, #dfeaff 74.8%, #4d86ff 76%, #16245a 79%, transparent 88%), #020306',
  },
  horizon: {
    name: 'Horizon', sub: 'Обложка в центре чёрной дыры', lift: 5.5,
    bg: '#030305', text: '#f3f3f7', muted: '#9a9ba6',
    surface: 'rgba(255,255,255,0.04)', strong: 'rgba(13,13,17,0.95)', line: 'rgba(255,255,255,0.11)',
    accent: '#ff9a4d', btn: 'rgba(0,0,0,0)', onBtn: '#eef0f6',
    glow: 0.6, radius: 6, cover: 4, particle: 'dot',
    preview: 'radial-gradient(circle at 50% 50%, #000 0 17%, #ffe2bd 18% 20%, transparent 25%), radial-gradient(52% 9% at 50% 54%, #fff1dc, #ff9a4d 45%, transparent), radial-gradient(circle at 50% 50%, #7a3a14, transparent 48%), #030305',
  },
  tide: {
    name: 'Tide', sub: 'Обложка над ночным океаном', lift: 5.5,
    bg: '#030508', text: '#f3f3f7', muted: '#9a9ba6',
    surface: 'rgba(255,255,255,0.04)', strong: 'rgba(13,13,17,0.95)', line: 'rgba(255,255,255,0.11)',
    accent: '#4fb7ff', btn: 'rgba(0,0,0,0)', onBtn: '#eef0f6',
    glow: 0.6, radius: 14, cover: 10, particle: 'dot',
    preview: 'linear-gradient(#4fb7ff, #1c5f96) 50% 30% / 26% 40% no-repeat, repeating-linear-gradient(transparent 0 3px, #03060a 3px 5px) 0 100% / 100% 42% no-repeat, linear-gradient(#4fb7ff, transparent) 50% 100% / 34% 42% no-repeat, linear-gradient(#03060a, #0d2a42 58%, #03060a)',
  },
  afterglow: {
    name: 'Afterglow', sub: 'Неоновая вывеска в тёмном зале', lift: 5.5,
    bg: '#050506', text: '#f3f3f7', muted: '#9a9ba6',
    surface: 'rgba(255,255,255,0.04)', strong: 'rgba(13,13,17,0.95)', line: 'rgba(255,255,255,0.11)',
    accent: '#ff4d7d', btn: 'rgba(0,0,0,0)', onBtn: '#eef0f6',
    glow: 0.6, radius: 20, cover: 16, particle: 'dot',
    preview: 'radial-gradient(circle at 50% 44%, transparent 0 26%, #ff4d7d 28%, #fff 30%, #ff4d7d 32%, #ff4d7d44 36%, transparent 62%), linear-gradient(transparent 76%, #ff4d7d55 78%, transparent 96%), #050506',
  },

  // ---- Material You (MD3): тёмные темы, палитра строится по тональным уровням ----
  amethyst: { ...md3Style('Amethyst', 'Material You · кристаллы', '#17131d', '#d0bcff', '#493b60'), motif: 'crystals', particle: 'crystal' },
  teal: { ...md3Style('Deep Teal', 'Material You · глубина', '#101a1a', '#80d5c8', '#294442'), motif: 'bubbles', particle: 'bubble' },
  graphite: { ...md3Style('Graphite', 'Material You · графит и лайм', '#151617', '#c6f26b', '#3a412c'), particle: 'square', scene: 'led' },
  midnight: { ...md3Style('Midnight Blue', 'Material You · лунный свет', '#0b1220', '#9ecbff', '#1f3a5f'), motif: 'frost', particle: 'frost' },
  burgundy: { ...md3Style('Burgundy', 'Material You · вино и бархат', '#1d1418', '#f2b8c6', '#57333f'), motif: 'drops', particle: 'drop' },
  forest: { ...md3Style('Sage', 'Material You · шалфей', '#141a16', '#b2cba8', '#3d4f3e'), motif: 'pollen', particle: 'pollen' },
  obsidian: { ...md3Style('Obsidian', 'Material You · затмение', '#0e0e10', '#e6e1d6', '#303030'), motif: 'eclipse', particle: 'spark', eclipse: true },
  copper: { ...md3Style('Copper', 'Material You · угли', '#1c1714', '#e6b89c', '#654638'), motif: 'embers', particle: 'ember' },
  youcustom: { ...md3Style('Material You', 'Свой цвет → вся палитра', '#141218', '#d0bcff', '#4f378b'), custom: true },
};

/**
 * Облик стиля: раскладка экрана плеера, форма обложек, вид медиатеки, шрифт, кнопки и панель.
 * layout: split | center | stage | cinema | magazine | deck
 * cover: soft | circle | tilt | stack | frame | polaroid | reflect | backing | neon | gem | arch | flower | cookie | leaf | squircle
 * lib: grid | cards | poster | list | shelf
 * rows: soft | lines | zebra | pills;  play: circle | squircle | square | ring | fab | hex;  bar: full | float | flat
 */
export const BASE_LOOK = { layout: 'split', cover: 'soft', lib: 'grid', rows: 'soft', play: 'circle', bar: 'full', font: 'system', weight: 700, upper: false, track: -0.01 };
export const LOOKS = {
  aura: { layout: 'split', cover: 'soft', lib: 'grid', play: 'circle', weight: 800 },
  dynamic: { layout: 'center', cover: 'soft', lib: 'poster', play: 'squircle', bar: 'float', weight: 800, track: -0.03 },
  premium: { layout: 'stage', cover: 'frame', lib: 'shelf', rows: 'lines', play: 'ring', font: 'georgia', weight: 400, track: 0.02 },
  light: { layout: 'split', cover: 'reflect', lib: 'cards', play: 'circle', bar: 'float', weight: 700 },
  swiss: { layout: 'magazine', cover: 'backing', lib: 'list', rows: 'lines', play: 'square', bar: 'flat', font: 'helvetica', weight: 800, upper: true, track: -0.035 },
  glass: { layout: 'center', cover: 'tilt', lib: 'poster', play: 'circle', bar: 'float', weight: 600 },
  holo: { layout: 'center', cover: 'stack', lib: 'cards', play: 'squircle', bar: 'float', font: 'rounded', weight: 700 },
  mglass: { layout: 'split', cover: 'squircle', lib: 'cards', rows: 'pills', play: 'fab', bar: 'float', font: 'rounded', weight: 600 },
  aurora: { layout: 'cinema', cover: 'soft', lib: 'poster', play: 'circle', weight: 300, track: -0.02 },
  noir: { layout: 'cinema', cover: 'neon', lib: 'list', rows: 'lines', play: 'ring', bar: 'flat', font: 'bahnschrift', weight: 700, upper: true, track: 0.04 },
  space: { layout: 'stage', cover: 'circle', lib: 'grid', play: 'ring', font: 'bahnschrift', weight: 300, upper: true, track: 0.14 },
  soft: { layout: 'center', cover: 'soft', lib: 'cards', rows: 'pills', play: 'fab', bar: 'float', font: 'rounded', weight: 600 },
  nordic: { layout: 'magazine', cover: 'frame', lib: 'grid', rows: 'lines', play: 'square', bar: 'flat', weight: 300, track: -0.01 },
  fluent: { layout: 'split', cover: 'reflect', lib: 'cards', play: 'circle', weight: 600 },
  mono: { layout: 'magazine', cover: 'backing', lib: 'list', rows: 'lines', play: 'square', bar: 'flat', font: 'mono', weight: 600, upper: true, track: 0 },
  ambient: { layout: 'stage', cover: 'circle', lib: 'poster', play: 'circle', bar: 'float', weight: 300, track: 0 },
  softdark: { layout: 'split', cover: 'stack', lib: 'cards', play: 'squircle', font: 'rounded', weight: 600 },
  studio: { layout: 'deck', cover: 'soft', lib: 'list', rows: 'zebra', play: 'square', bar: 'flat', font: 'mono', weight: 600, track: -0.01 },
  paper: { layout: 'magazine', cover: 'polaroid', lib: 'shelf', rows: 'lines', play: 'circle', bar: 'flat', font: 'georgia', weight: 400, track: -0.01 },
  amethyst: { layout: 'center', cover: 'gem', lib: 'grid', rows: 'pills', play: 'fab', font: 'rounded', weight: 500 },
  teal: { layout: 'split', cover: 'circle', lib: 'cards', rows: 'pills', play: 'fab', bar: 'float', font: 'rounded', weight: 500 },
  graphite: { layout: 'stage', cover: 'soft', lib: 'list', rows: 'zebra', play: 'hex', bar: 'flat', font: 'bahnschrift', weight: 600, upper: true, track: 0.03 },
  midnight: { layout: 'center', cover: 'arch', lib: 'grid', rows: 'pills', play: 'fab', font: 'rounded', weight: 400 },
  burgundy: { layout: 'split', cover: 'flower', lib: 'grid', rows: 'pills', play: 'fab', font: 'georgia', weight: 400 },
  forest: { layout: 'magazine', cover: 'leaf', lib: 'cards', rows: 'pills', play: 'fab', font: 'rounded', weight: 500 },
  obsidian: { layout: 'stage', cover: 'circle', lib: 'grid', rows: 'lines', play: 'ring', font: 'georgia', weight: 400, upper: true, track: 0.12 },
  copper: { layout: 'cinema', cover: 'cookie', lib: 'poster', rows: 'pills', play: 'fab', font: 'georgia', weight: 500 },
  xp: { layout: 'deck', cover: 'soft', lib: 'cards', rows: 'zebra', play: 'square', font: 'tahoma', weight: 700, track: 0 },
  aero: { layout: 'center', cover: 'reflect', lib: 'cards', rows: 'pills', play: 'circle', bar: 'float', font: 'rounded', weight: 600, track: 0 },
  term: { layout: 'deck', cover: 'neon', lib: 'list', rows: 'lines', play: 'square', bar: 'flat', font: 'mono', weight: 700, track: 0 },
  mag70: { layout: 'magazine', cover: 'arch', lib: 'cards', rows: 'lines', play: 'circle', bar: 'flat', font: 'oi', weight: 400, track: 0 },
  anime: { layout: 'cinema', cover: 'soft', lib: 'poster', rows: 'soft', play: 'squircle', font: 'dela', weight: 400, track: 0 },
  gazette: { layout: 'magazine', cover: 'soft', lib: 'grid', rows: 'lines', play: 'square', bar: 'flat', font: 'playfair', weight: 900, track: -0.01 },
  notebook: { layout: 'split', cover: 'soft', lib: 'cards', rows: 'lines', play: 'circle', bar: 'full', font: 'badscript', weight: 400, track: 0 },
  graffiti: { layout: 'split', cover: 'soft', lib: 'cards', rows: 'lines', play: 'circle', bar: 'full', font: 'dela', weight: 400, track: 0 },
  kintsugi: { layout: 'split', cover: 'soft', lib: 'cards', rows: 'lines', play: 'circle', bar: 'full', font: 'cormorant', weight: 600, track: 0 },
  vhs: { layout: 'split', cover: 'soft', lib: 'cards', rows: 'lines', play: 'square', bar: 'full', font: 'handjet', weight: 700, track: 0 },
  haze: { layout: 'center', cover: 'soft', lib: 'cards', rows: 'pills', play: 'circle', bar: 'flat', font: 'jost', weight: 300, track: -0.005 },
  halo: { layout: 'center', cover: 'soft', lib: 'cards', rows: 'lines', play: 'ring', bar: 'flat', font: 'inter', weight: 500, track: -0.02 },
  sunset: { layout: 'cinema', cover: 'soft', lib: 'cards', rows: 'soft', play: 'circle', bar: 'flat', font: 'forum', weight: 400, track: 0 },
  orbit: { layout: 'magazine', cover: 'soft', lib: 'cards', rows: 'lines', play: 'ring', bar: 'flat', font: 'inter', weight: 300, track: -0.035 },
  horizon: { layout: 'stage', cover: 'circle', lib: 'cards', rows: 'pills', play: 'ring', bar: 'flat', font: 'unbounded', weight: 500, track: -0.03 },
  tide: { layout: 'center', cover: 'reflect', lib: 'cards', rows: 'lines', play: 'circle', bar: 'flat', font: 'jost', weight: 400, track: 0 },
  afterglow: { layout: 'center', cover: 'soft', lib: 'poster', rows: 'lines', play: 'ring', bar: 'flat', font: 'oswald', weight: 500, upper: true, track: 0.03 },
  youcustom: { layout: 'split', cover: 'squircle', lib: 'grid', rows: 'pills', play: 'fab', font: 'rounded', weight: 500 },
};

/** Облик стиля (свой стиль наследует облик своей основы). */
export function lookOf(id) {
  const st = STYLES[id] || {};
  return { ...BASE_LOOK, ...(LOOKS[id] || (st.base && LOOKS[st.base]) || {}), ...(st.look || {}) };
}

export const FONT_STACKS = {
  system: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  helvetica: '"Helvetica Neue", Arial, "Segoe UI", sans-serif',
  bahnschrift: 'Bahnschrift, "Segoe UI", sans-serif',
  georgia: 'Georgia, Cambria, "Times New Roman", serif',
  mono: '"Cascadia Mono", Consolas, ui-monospace, monospace',
  rounded: '"Segoe UI Variable Display", "Arial Rounded MT Bold", "Segoe UI", sans-serif',
  pixel: '"Glow Pixel", monospace',
  unbounded: '"Glow Unbounded", sans-serif',
  pacifico: '"Glow Pacifico", cursive',
  cormorant: '"Glow Cormorant", serif',
  inter: '"Glow Inter", sans-serif',
  orbitron: '"Glow Orbitron", sans-serif',
  fraunces: '"Glow Fraunces", serif',
  bebas: '"Glow Bebas", sans-serif',
  spacemono: '"Glow Space Mono", monospace',
  playfair: '"Glow Playfair", serif',
  bungee: '"Glow Bungee", sans-serif',
  caveat: '"Glow Caveat", cursive',
  badscript: '"Glow Bad Script", "Segoe Script", cursive',
  tahoma: 'Tahoma, Verdana, "Segoe UI", sans-serif',
  oi: '"Glow Oi", "Cooper Black", serif',
  dela: '"Glow Dela", "Arial Black", sans-serif',
  jost: '"Glow Jost", "Segoe UI", sans-serif',
  oswald: '"Glow Oswald", "Arial Narrow", sans-serif',
  forum: '"Glow Forum", Georgia, serif',
  handjet: '"Glow Handjet", "Cascadia Mono", monospace',
};

/** Цвет как свет лампы: оттенок тот же, а яркости хватает, чтобы гореть на чёрном. Почти серый цвет остаётся серым. */
export function lampOf(hex, min) {
  let [h, s, l] = rgbToHsl(hexToRgb(hex)), c = hex;
  if (s > 0.1) s = Math.max(s, Math.min(0.78, s * 1.9));
  for (l = Math.min(0.92, Math.max(l, 0.35)); l < 0.94; l += 0.02) { c = hslToHex(h, s, l); if (contrast(c, '#050506') >= min) break; }
  return c;
}

/** Сдвиг оттенка цвета на deg градусов (для переливов Aurora и туманностей). */
export function hueShift(hex, deg) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return hslToHex((h + deg + 360) % 360, s, l);
}

export function hslToHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

// ---------- Тональные палитры Material 3 ----------
// Тон = светлота L* (CIELAB), как в MD3/HCT: тон 90 на тоне 6 всегда читается,
// какого бы цвета ни была обложка. Насыщенность снижается, пока цвет не влезет в sRGB.

// Объявлены функциями, а не константами: ими пользуется STYLES выше при загрузке модуля.
function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function delin(c) { return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055); }
function XN() { return 0.95047; }
function ZN() { return 1.08883; }

export function hexToLch(hex) {
  const [r, g, b] = hexToRgb(hex).map(lin);
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / XN(), Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / ZN();
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const L = 116 * f(Y) - 16, A = 500 * (f(X) - f(Y)), B = 200 * (f(Y) - f(Z));
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}

function lchToRgb(L, C, h) {
  const A = C * Math.cos(h * Math.PI / 180), B = C * Math.sin(h * Math.PI / 180);
  const fy = (L + 16) / 116, fx = fy + A / 500, fz = fy - B / 200;
  const inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = inv(fx) * XN(), Y = inv(fy), Z = inv(fz) * ZN();
  return [
    delin(3.2406 * X - 1.5372 * Y - 0.4986 * Z),
    delin(-0.9689 * X + 1.8758 * Y + 0.0415 * Z),
    delin(0.0557 * X - 0.2040 * Y + 1.0570 * Z),
  ];
}

/** Цвет с заданным оттенком, насыщенностью и тоном (0…100). */
export function tone(h, C, T) {
  let c = C, rgb = lchToRgb(T, c, h);
  while (c > 0 && rgb.some((v) => v < -0.5 || v > 255.5)) { c = Math.max(0, c - 1.5); rgb = lchToRgb(T, c, h); }
  return rgbToHex(rgb);
}

function contrastTones() { return {
  standard: { primary: 80, onSurface: 90, onVar: 80, outline: 60, outlineVar: 30 },
  medium: { primary: 86, onSurface: 94, onVar: 86, outline: 70, outlineVar: 40 },
  high: { primary: 92, onSurface: 100, onVar: 95, outline: 85, outlineVar: 60 },
}; }

/** Тёмная схема MD3 из одного исходного цвета. over — точные цвета фиксированной темы. */
/**
 * Схема MD3 из одного исходного цвета.
 * variant: tonal (спокойная), vibrant (яркая), expressive (выразительная — оттенки сдвинуты),
 * fidelity (верная обложке — контейнер ровно цвета исходника), mono (монохромная).
 * light: светлая схема. over — точные цвета фиксированной темы (только для тёмной).
 */
export function md3Scheme(seed, level = 'standard', over = null, variant = 'tonal', light = false) {
  const [sL, C, h0] = hexToLch(seed);
  const gray = C < 6 || variant === 'mono';
  let pC, sC, nC, nvC, h = h0, hs = h0;
  if (gray) { pC = 0; sC = 0; nC = 0; nvC = 0; }
  else if (variant === 'vibrant') { pC = Math.max(C, 60); sC = Math.min(pC / 2, 30); nC = 8; nvC = 14; }
  else if (variant === 'expressive') { pC = Math.max(C, 44); sC = 28; nC = 7; nvC = 12; h = (h0 + 240) % 360; hs = (h0 + 30) % 360; }
  else if (variant === 'fidelity') { pC = Math.max(C, 20); sC = Math.min(C / 2.5, 24); nC = Math.min(C / 8, 6); nvC = Math.min(C / 6, 10); }
  else { pC = Math.min(Math.max(C, 32), 48); sC = Math.min(pC / 3, 18); nC = 4; nvC = 9; }
  const ct = contrastTones();
  const k = ct[level] || ct.standard;
  const P = (T) => tone(h, pC, T), S = (T) => tone(hs, sC, T), N = (T) => tone(h0, nC, T), NV = (T) => tone(h0, nvC, T);
  let sch;
  if (light) {
    const d = level === 'high' ? 15 : level === 'medium' ? 8 : 0;
    sch = {
      primary: P(40 - d), onPrimary: P(100),
      primaryContainer: P(90), onPrimaryContainer: P(10),
      secondaryContainer: S(90), onSecondaryContainer: S(10),
      surface: N(98), surfaceLow: N(96), surfaceContainer: N(94), surfaceHigh: N(92), surfaceHighest: N(90),
      onSurface: N(Math.max(0, 10 - d)), onSurfaceVariant: NV(30 - d), outline: NV(50 - d), outlineVariant: NV(80 - d),
    };
  } else {
    sch = {
      primary: P(k.primary), onPrimary: P(20),
      primaryContainer: P(30), onPrimaryContainer: P(92),
      secondaryContainer: S(level === 'high' ? 35 : 30), onSecondaryContainer: S(level === 'standard' ? 90 : 96),
      surface: N(6), surfaceLow: N(10), surfaceContainer: N(12), surfaceHigh: N(17), surfaceHighest: N(22),
      onSurface: N(k.onSurface), onSurfaceVariant: NV(k.onVar), outline: NV(k.outline), outlineVariant: NV(k.outlineVar),
    };
  }
  if (variant === 'fidelity' && !gray) {
    // Контейнер — сам цвет обложки, текст на нём — чёрный или белый.
    sch.primaryContainer = seed;
    sch.onPrimaryContainer = sL > 60 ? '#000000' : '#ffffff';
  }
  if (over && !light && variant === 'tonal') {
    // Фиксированная тема: фон и контейнер — ровно те, что задуманы; поверхности строим от фона.
    const [bL, bC, bH] = hexToLch(over.bg);
    const B = (dT) => tone(bH, bC < 1.5 ? 0 : Math.max(bC, 3), bL + dT);
    Object.assign(sch, { surface: over.bg, surfaceLow: B(4), surfaceContainer: B(6), surfaceHigh: B(11), surfaceHighest: B(16) });
    sch.primaryContainer = over.container;
    sch.secondaryContainer = over.container;
    if (level === 'standard') sch.primary = over.primary;
  }
  return sch;
}

function md3Style(name, sub, bg, primary, container) {
  const s = md3Scheme(primary, 'standard', { bg, primary, container });
  return {
    name, sub, md3: { bg, primary, container },
    bg, text: s.onSurface, muted: s.onSurfaceVariant,
    surface: s.surfaceLow, strong: s.surfaceContainer, line: s.outlineVariant,
    accent: primary, btn: primary, onBtn: s.onPrimary,
    glow: 0.3, radius: 16, cover: 24, particle: 'dot',
  };
}

/** Голографические цвета — те же, что в Android-версии. */
export const HOLO_COLORS = ['#ff9ad5', '#a8c0ff', '#8ffff0', '#fff6a8'];

export function md3IsLight(settings) {
  const m = settings.md3Mode || 'dark';
  if (m === 'light') return true;
  if (m === 'system') return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
  return false;
}

export const MD3_SEEDS = [
  '#6750a4', '#7d5260', '#b3261e', '#e8590c', '#c77c02', '#6b8e23',
  '#2e7d32', '#00796b', '#0288d1', '#3949ab', '#5e35b1', '#8e24aa',
];

export const ACCENTS = [
  '#7c5cff', '#9b5cff', '#b45cff', '#d05cff', '#ff5cc8',
  '#ff5c8a', '#ff6b6b', '#ff7a59', '#ffb547', '#e2b857',
  '#4cd97b', '#2ec5b6', '#3fb5ff', '#3f6bff', '#5b7cff',
];

// ---------- Цвет ----------

export function hexToRgb(hex) {
  let h = String(hex).replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [124, 92, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
}

export function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function lum(hex) {
  const ch = hexToRgb(hex).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function contrast(a, b) {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// ---------- Плавная смена палитры ----------

const shown = {};
let tweenRaf = 0;

/** Цвет из любой записи стиля: hex, rgba() или «r g b» → {r,g,b,a,triple}. */
function parseAny(v) {
  const s = String(v).trim();
  let m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) { const n = parseInt(m[1], 16); return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255, a: m[2] ? parseInt(m[2], 16) / 255 : 1 }; }
  m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) { const [r, g, b] = m[1].split('').map((c) => parseInt(c + c, 16)); return { r, g, b, a: 1 }; }
  m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
  m = s.match(/^(\d+) (\d+) (\d+)$/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: 1, triple: true };
  return null;
}

/**
 * Записывает CSS-переменные; цвета плавно перетекают за 0,45 с.
 * Каждый шаг перерисовывает почти всё окно, поэтому (1.40.4): шагов не больше 30 в секунду при любой
 * частоте экрана, свои переходы цвета у кнопок и карточек на это время выключены (класс tint), а если
 * видеокарта не успевает, цвет дальше меняется сразу — одной перерисовкой вместо череды рывков.
 */
const TWEEN = 450, STEP = 32;
let slowUntil = 0, tintRaf = 0;
export const colorsJump = () => performance.now() < slowUntil;

/** Снять tint, когда последний цвет уже нарисован: иначе переходы запустятся на нём. */
function endTint(root) {
  cancelAnimationFrame(tintRaf);
  tintRaf = requestAnimationFrame(() => { tintRaf = requestAnimationFrame(() => root.classList.remove('tint')); });
}

function setVars(root, vars, animate) {
  cancelAnimationFrame(tweenRaf);
  cancelAnimationFrame(tintRaf);
  const flow = animate && !colorsJump();
  if (Object.entries(vars).some(([k, v]) => shown[k] !== undefined && shown[k] !== v)) root.classList.add('tint');
  const moving = [];
  for (const [k, v] of Object.entries(vars)) {
    const to = parseAny(v), from = shown[k] !== undefined ? parseAny(shown[k]) : null;
    if (flow && to && from && !!to.triple === !!from.triple && shown[k] !== v) moving.push([k, from, to, v]);
    else root.style.setProperty(k, v);
    shown[k] = v;
  }
  if (!moving.length) { endTint(root); return; }
  const t0 = performance.now();
  let last = 0, drawn = -STEP, bad = 0;
  const step = (now) => {
    const gap = last ? now - last : 0;
    last = now;
    if (gap > 45) bad += gap > 100 ? 2 : 1;
    if (bad >= 2) slowUntil = now + 10 * 60e3;
    const p = bad >= 2 ? 1 : Math.min(1, (now - t0) / TWEEN);
    if (p < 1 && now - drawn < STEP - 4) { tweenRaf = requestAnimationFrame(step); return; }
    drawn = now;
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    for (const [k, f, t, fin] of moving) {
      if (p >= 1) { root.style.setProperty(k, fin); continue; }
      const r = Math.round(f.r + (t.r - f.r) * e), g = Math.round(f.g + (t.g - f.g) * e), b = Math.round(f.b + (t.b - f.b) * e);
      root.style.setProperty(k, t.triple ? `${r} ${g} ${b}` : `rgba(${r},${g},${b},${(f.a + (t.a - f.a) * e).toFixed(3)})`);
    }
    if (p < 1) tweenRaf = requestAnimationFrame(step); else endTint(root);
  };
  tweenRaf = requestAnimationFrame(step);
}

/**
 * Уровень контрастности для остальных стилей: второстепенный текст и линии
 * подтягиваются к основному тексту, основной текст становится чисто белым/чёрным.
 */
function applyContrastLevel(t, level, light) {
  if (!level || level === 'standard') return;
  const k = level === 'high' ? 1 : 0.5;
  const pure = light ? '#000000' : '#ffffff';
  if (t.text.startsWith('#')) t.text = mix(t.text, pure, 0.6 * k);
  if (t.muted.startsWith('#')) t.muted = mix(t.muted, t.text, 0.45 * k);
  else t.muted = light ? `rgba(0,0,0,${0.62 + 0.25 * k})` : `rgba(255,255,255,${0.78 + 0.17 * k})`;
  if (t.line.startsWith('#')) t.line = mix(t.line, t.muted, 0.35 * k);
  else t.line = light ? `rgba(0,0,0,${0.12 + 0.12 * k})` : `rgba(255,255,255,${0.12 + 0.14 * k})`;
}

/** Акцент, подогнанный для читаемости текста на фоне стиля. */
function readable(accent, bg, light) {
  let c = accent;
  for (let i = 0; i < 12 && contrast(c, bg) < 4.5; i++) c = mix(c, light ? '#000000' : '#ffffff', 0.12);
  return c;
}

export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

// ---------- Палитра обложки ----------

const paletteCache = new Map();

/** Достаёт цвета из обложки: яркий (vibrant), второй для градиентов и общий (dominant). */
export function extractPalette(url) {
  if (!url) return Promise.resolve(null);
  if (paletteCache.has(url)) return Promise.resolve(paletteCache.get(url));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const N = 48;
        const cv = document.createElement('canvas');
        cv.width = N; cv.height = N;
        const cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, 0, 0, N, N);
        const data = cx.getImageData(0, 0, N, N).data;
        const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
        let ar = 0, ag = 0, ab = 0, n = 0, satSum = 0, lightSum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          ar += r; ag += g; ab += b; n++;
          const [h, s, l] = rgbToHsl([r, g, b]);
          satSum += s; lightSum += l;
          if (s < 0.22 || l < 0.16 || l > 0.88) continue;
          const w = s * (1 - Math.abs(l - 0.55));
          const k = Math.floor(h / 30) % 12;
          const B = buckets[k];
          B.w += w; B.r += r * w; B.g += g * w; B.b += b * w;
        }
        const sorted = buckets.filter((x) => x.w > 0).sort((a, b) => b.w - a.w);
        const col = (x) => rgbToHex([x.r / x.w, x.g / x.w, x.b / x.w]);
        const dominant = rgbToHex([ar / n, ag / n, ab / n]);
        const vibrant = sorted[0] && sorted[0].w > 2 ? col(sorted[0]) : null;
        const second = sorted[1] && sorted[1].w > 1 ? col(sorted[1]) : vibrant ? mix(vibrant, '#000000', 0.35) : dominant;
        const p = { vibrant, second, dominant, saturation: satSum / n, lightness: lightSum / n };
        if (paletteCache.size > 400) paletteCache.delete(paletteCache.keys().next().value);
        paletteCache.set(url, p);
        resolve(p);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// ---------- Применение стиля ----------

/**
 * Считает итоговые цвета и записывает CSS-переменные.
 * Возвращает объект с итоговыми значениями (для визуала и частиц).
 */
let hook = null;
/** Стили, которые часть цветов считают сами (scapes.js). */
export const setThemeHook = (f) => { hook = f; };
export function applyTheme(settings, palette) {
  const st = STYLES[settings.style] || STYLES.aura;
  const coverAccent = palette && palette.vibrant;
  let accent;
  if (st.user) {
    // Свой стиль: откуда брать акцент, решает слой «Акцент».
    const own = st.accent;
    accent = st.accentSource === 'fixed' ? own
      : st.accentSource === 'mix' ? (coverAccent ? mix(own, coverAccent, 0.5) : own)
        : (coverAccent || own);
  } else switch (settings.accentMode) {
    case 'custom': accent = settings.customAccent || st.accent; break;
    case 'mix': accent = coverAccent ? mix(settings.customAccent || st.accent, coverAccent, 0.5) : (settings.customAccent || st.accent); break;
    default: accent = (!st.own && coverAccent) || st.accent;
  }

  // Очень тёмная обложка: её цвет сливался с чёрным фоном, поэтому на тёмных стилях он чуть светлее (2.3).
  if (coverAccent && accent !== st.accent && !st.light && !st.dynamic && !st.lift && st.bg.startsWith('#')) for (let i = 0; i < 8 && contrast(accent, st.bg) < 2.6; i++) accent = mix(accent, '#ffffff', 0.1);

  // Нуар: свет лампы. Тёмный или блёклый цвет обложки становится ярче и сочнее, а не белее.
  if (st.lift) accent = lampOf(accent, st.lift);

  // Soft Minimal приглушает цвет обложки, чтобы акцент не кричал на светлом фоне.
  if (st.soften) accent = mix(accent, st.softenTo || '#8a8073', st.soften);
  // Monochrome: никаких цветных акцентов — цветными остаются только обложки.
  if (st.mono) accent = st.accent;

  const t = { ...st };
  if (st.neon) t.onBtn = accent;
  if (st.btnAccent) {
    t.btn = accent;
    t.onBtn = contrast(accent, '#000000') >= contrast(accent, '#ffffff') ? '#000000' : '#ffffff';
  }
  if (st.user) {
    if (st.btnMode === 'text') { t.btn = t.text; t.onBtn = t.bg; }
    else if (st.btnMode === 'accent') { t.btn = accent; t.onBtn = contrast(accent, '#000000') >= contrast(accent, '#ffffff') ? '#000000' : '#ffffff'; }
    else if (st.btnMode === 'outline') { t.btn = 'rgba(0,0,0,0)'; t.onBtn = accent; }
    else { t.btn = st.light ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.28)'; t.onBtn = t.text; }
  }
  if (st.dynamic) {
    t.bg = mix('#07070a', accent, 0.30);
    t.muted = rgba(mix(accent, '#ffffff', 0.65), 0.85);
    t.strong = rgba(mix(t.bg, '#000000', 0.35), 0.95);
    t.onBtn = mix(t.bg, '#000000', 0.4);
  }

  // Material You: вся схема из одного цвета — своего, из обложки или заданного темой.
  let sch = null;
  let mdLight = false;
  if (st.user && st.accentSource === 'md3') {
    // Свой стиль с палитрой Material You из обложки: цвета темы строит генератор.
    sch = md3Scheme(coverAccent || st.accent, settings.contrast || 'standard', null);
    accent = sch.primary;
    Object.assign(t, {
      bg: sch.surface, text: sch.onSurface, muted: sch.onSurfaceVariant,
      surface: sch.surfaceLow, strong: sch.surfaceContainer, line: sch.outlineVariant,
    });
    if (st.btnMode === 'accent' || st.btnMode === 'text') { t.btn = sch.primary; t.onBtn = sch.onPrimary; }
    if (st.btnMode === 'outline') t.onBtn = accent;
  } else if (st.md3) {
    const dyn = settings.md3Dynamic && coverAccent;
    const seed = dyn ? coverAccent : st.custom ? (settings.md3Seed || '#6750a4') : st.md3.primary;
    mdLight = !st.mglass && md3IsLight(settings);
    sch = md3Scheme(seed, settings.contrast || 'standard', dyn || st.custom ? null : st.md3, settings.md3Variant || 'tonal', mdLight);
    accent = sch.primary;
    Object.assign(t, {
      bg: sch.surface, text: sch.onSurface, muted: sch.onSurfaceVariant,
      surface: sch.surfaceLow, strong: sch.surfaceContainer, line: sch.outlineVariant,
      btn: sch.primary, onBtn: sch.onPrimary,
    });
  } else {
    applyContrastLevel(t, settings.contrast, !!st.light);
  }

  // Стекло: прозрачность, подкраска и толщина задаются в настройках.
  if (st.liquid) {
    const a = settings.glassAlpha ?? 0.14;
    const tint = settings.glassTint ? mix(accent, '#000000', 0.45) : (st.mglass ? '#2a2340' : '#ffffff');
    t.strong = rgba(tint, settings.glassTint || st.mglass ? Math.min(0.9, a + 0.32) : a);
    t.surface = rgba('#ffffff', Math.max(0.03, a * 0.55));
    t.line = rgba('#ffffff', Math.min(0.4, 0.1 + a * 0.8));
  }
  if (hook) {
    // Второй свет сцены виден на чёрном так же, как первый.
    hook(settings.style, t, accent, lampOf((palette && palette.second) || st.second || hueShift(accent, 40), 5));
  }
  const isLight = !!st.light || mdLight;

  const accentText = readable(accent, t.bg.startsWith('#') ? t.bg : '#0b0b0f', isLight);
  const glow = st.glow * (settings.glow ?? 0.75);
  const [ar, ag, ab] = hexToRgb(accent);
  // Для Aurora и Deep Space второй цвет должен быть ярким: сдвигаем оттенок, а не затемняем.
  let second = (palette && palette.second) || (st.fx ? hueShift(accent, 55) : mix(accent, st.light ? '#ffffff' : '#000000', 0.4));
  if (st.fx && rgbToHsl(hexToRgb(second))[2] < 0.3) second = hueShift(accent, 55);
  if (st.soften) second = mix(second, st.softenTo || '#8a8073', st.soften);
  if (st.mono) second = '#8c8c8c';
  if (st.own && settings.accentMode === 'cover') second = st.second;

  const root = document.documentElement;
  const vars = {
    '--bg': t.bg, '--text': t.text, '--muted': t.muted,
    '--surface': t.surface, '--strong': t.strong, '--line': t.line,
    '--accent': accent, '--accent-rgb': `${ar} ${ag} ${ab}`, '--accent-text': accentText,
    '--second': second,
    '--btn': t.btn, '--on-btn': t.onBtn,
    '--radius': `${st.radius}px`, '--cover-radius': `${st.cover}px`,
    '--row-radius': st.radius <= 6 ? `${st.radius}px` : '10px',
    '--chip-radius': st.radius <= 6 ? `${st.radius}px` : '999px',
    '--glow': String(glow),
    '--text-rgb': t.text.startsWith('#') ? hexToRgb(t.text).join(' ') : (st.light ? '0 0 0' : '255 255 255'),
    '--container': sch ? sch.secondaryContainer : t.surface,
    '--on-container': sch ? sch.onSecondaryContainer : t.text,
    '--p-container': sch ? sch.primaryContainer : t.surface,
    '--on-p-container': sch ? sch.onPrimaryContainer : t.text,
    '--surface-high': sch ? sch.surfaceHigh : t.surface,
    '--outline': sch ? sch.outline : t.line,
    '--gblur': `${settings.glassBlur ?? 30}px`,
  };
  // Когда стиль «перетекает» целиком (morph.js), цвета меняются сразу: плавность даёт сам переход.
  setVars(root, vars, settings.animations !== false && settings.style !== '__edit' && !root.classList.contains('vt'));

  const b = document.body.classList;
  for (const id of Object.keys(STYLES)) b.toggle(`style-${id}`, id === settings.style);
  b.toggle('light', isLight);
  b.toggle('holo-style', !!st.holoStyle);
  b.toggle('liquid', !!st.liquid);
  const lk = lookOf(settings.style);
  const ds = document.body.dataset;
  for (const k of ['layout', 'cover', 'lib', 'rows', 'play', 'bar']) ds[k] = lk[k];
  b.toggle('float-bar', !!st.floatBar || lk.bar === 'float');
  b.toggle('lens', !!st.liquid && !!settings.glassLens);
  b.toggle('glass', !!st.glass);
  b.toggle('square', st.radius === 0);
  b.toggle('no-anim', settings.animations === false);
  b.toggle('fx-on', !!st.fx);
  b.toggle('fx-aurora', st.fx === 'aurora');
  b.toggle('fx-space', st.fx === 'space');
  b.toggle('neon', !!st.neon);
  b.toggle('blur-ui', !!st.blur);
  b.toggle('fx-ambient', st.fx === 'ambient');
  b.toggle('mica', !!st.mica);
  b.toggle('studio', !!st.studio);
  b.toggle('borders', !!st.borders);
  b.toggle('mono', !!st.mono);
  b.toggle('era', !!st.own);
  b.toggle('md3', !!st.md3 || st.kit === 'md3');
  b.toggle('u-style', !!st.user);
  b.toggle('paper-tex', !!st.paperTex);
  b.toggle('holo', !!st.holo);
  b.toggle('btn-outline', !!st.user && st.btnMode === 'outline');
  const bs = document.body.style;
  if (st.user) {
    bs.setProperty('--font-display', FONT_STACKS[st.font] || FONT_STACKS.system);
    bs.setProperty('--dw', String(st.weight || 700));
    bs.setProperty('--dt', st.upper ? 'uppercase' : 'none');
  } else {
    bs.setProperty('--font-display', FONT_STACKS[lk.font] || FONT_STACKS.system);
    bs.setProperty('--dw', String(lk.weight));
    bs.setProperty('--dt', lk.upper ? 'uppercase' : 'none');
  }
  bs.setProperty('--dls', `${lk.track}em`);
  let css = document.getElementById('user-css');
  if (!css) { css = document.createElement('style'); css.id = 'user-css'; document.head.appendChild(css); }
  css.textContent = st.user ? st.css || '' : '';
  b.toggle('contrast-high', settings.contrast === 'high');

  return { ...t, light: isLight, accent, accentText, second, glow, palette };
}
