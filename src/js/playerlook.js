// Glow для ПК — конструктор экрана плеера (1.19): формат .glowplayer v2, общий с Android.
// Общие поля (blocks, cs, pr, layout…) читает и телефон; раздел `pc` — только ПК,
// телефон хранит его и отдаёт обратно без изменений. Формат — docs/GLOWTHEME.md репозитория Android.
// Здесь чистые функции (нормализация, сопоставление) и применение к странице.

import { FONT_STACKS } from './fonts.js';
import { LOOKS, STYLES, lookOf } from './theme.js';

export const BLOCKS = ['COVER', 'TITLE', 'WAVE', 'PROGRESS', 'CONTROLS', 'LINKS', 'TECH', 'NEXT'];
export const E = {
  cs: ['SQUARE', 'ROUNDED', 'CIRCLE', 'VINYL', 'EARS', 'BLOB', 'ARCH', 'HEX', 'SQUIRCLE'],
  pr: ['LINE', 'WAVE', 'DOTS', 'PAW', 'SYMBOL', 'BAR', 'SEGMENTS', 'GLOW', 'BLOCKS'],
  side: ['SHUFFLE', 'REPEAT', 'LIKE', 'QUEUE', 'LYRICS', 'NONE'],
  pbg: ['STYLE', 'BLUR', 'GRADIENT', 'LIGHTS', 'WAVES', 'PARTICLES'],
  aa: ['OFF', 'FADE', 'SLIDE', 'DEPTH'],
  align: ['START', 'CENTER', 'END'],
  frame: ['NONE', 'GLOW', 'SHADOW', 'BORDER', 'GLASS', 'DOTS', 'DOUBLE'],
  motion: ['NONE', 'BREATHE', 'BEAT', 'TILT', 'ROTATE'],
  knob: ['NONE', 'DOT', 'RING', 'BAR'],
  play: ['CIRCLE', 'PILL', 'RING', 'SQUARE', 'ORB', 'BLOB', 'PLAIN'],
  arrange: ['SPREAD', 'CENTER', 'COMPACT'],
  font: ['STYLE', 'SYSTEM', 'SERIF', 'MONO', 'CONDENSED', 'PIXEL', 'UNBOUNDED', 'PACIFICO', 'CORMORANT', 'INTER', 'ORBITRON', 'FRAUNCES', 'BEBAS', 'SPACE_MONO', 'PLAYFAIR', 'BUNGEE', 'CAVEAT'],
  weight: ['REGULAR', 'BOLD', 'BLACK'],
  card: ['NONE', 'GLASS', 'SOLID', 'OUTLINE'],
  // Только ПК
  layout: ['split', 'center', 'stage', 'cinema', 'magazine', 'deck'],
  cover: ['soft', 'circle', 'squircle', 'tilt', 'stack', 'frame', 'polaroid', 'reflect', 'backing', 'neon', 'gem', 'arch', 'flower', 'cookie', 'leaf'],
  pcplay: ['circle', 'squircle', 'ring', 'square', 'fab', 'hex', 'pill', 'orb', 'plain'],
  pcside: ['AUTO', 'LYRICS', 'QUEUE', 'NONE'],
  textAlign: ['CENTER', 'START'],
};

const clamp = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };
const pick = (v, list, d) => (list.includes(v) ? v : d);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Значения по умолчанию — как экран плеера выглядит без конструктора. */
export function defaultPlayer(name = 'Мой плеер') {
  return normalizePlayer({ name });
}

/** Привести любой .glowplayer (v1, v2, от телефона или старый) к полному виду v2. Незнакомое → по умолчанию. */
export function normalizePlayer(src) {
  const p = obj(src);
  const l = obj(p.layout), c = obj(l.cover), g = obj(l.progress), b = obj(l.buttons), t = obj(l.text), pc = obj(p.pc);
  const order = String(p.blocks || '').split(',').map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  const list = [];
  for (const x of order) {
    const id = x.replace(/^-/, '');
    if (!BLOCKS.includes(id) || seen.has(id)) continue;
    seen.add(id);
    list.push(x.startsWith('-') ? `-${id}` : id);
  }
  for (const id of BLOCKS) if (!seen.has(id)) list.push(order.length ? `-${id}` : (['WAVE', 'NEXT'].includes(id) ? `-${id}` : id));
  return {
    // Неизвестные поля верхнего уровня (от будущих версий) сохраняем.
    ...p,
    glow: 'player-preset',
    v: 2,
    name: String(p.name || 'Мой плеер').slice(0, 60),
    blocks: list.join(','),
    cs: pick(p.cs, E.cs, 'ROUNDED'),
    pr: pick(p.pr, E.pr, 'LINE'),
    sym: String(p.sym || '●').slice(0, 2),
    lb: pick(p.lb, E.side, 'SHUFFLE'),
    rb: pick(p.rb, E.side, 'REPEAT'),
    pbg: pick(p.pbg === 'IMAGE' ? 'STYLE' : p.pbg, E.pbg, 'STYLE'),
    csz: clamp(p.csz, 40, 100, 88),
    tc: p.tc !== false,
    aa: pick(p.aa, E.aa, 'FADE'),
    layout: {
      ...l,
      cover: { ...c, align: pick(c.align, E.align, 'CENTER'), radius: clamp(c.radius, -1, 80, -1), frame: pick(c.frame, E.frame, 'GLOW'), motion: pick(c.motion, E.motion, 'BEAT'), y: clamp(c.y, -40, 40, 0) },
      progress: { ...g, width: clamp(g.width, 50, 100, 100), thick: clamp(g.thick, 2, 14, 4), knob: pick(g.knob, E.knob, 'DOT') },
      buttons: { ...b, play: pick(b.play, E.play, 'CIRCLE'), playSize: clamp(b.playSize, 48, 110, 64), scale: clamp(b.scale, 0.7, 1.5, 1), arrange: pick(b.arrange, E.arrange, 'SPREAD') },
      text: { ...t, font: pick(t.font, E.font, 'STYLE'), size: clamp(t.size, 16, 40, 28), weight: pick(t.weight, E.weight, 'BOLD') },
      card: pick(l.card, E.card, 'NONE'),
      particles: l.particles !== false,
    },
    pc: {
      ...pc,
      layout: pick(pc.layout, ['', ...E.layout], ''),
      cover: pick(pc.cover, ['', ...E.cover], ''),
      play: pick(pc.play, ['', ...E.pcplay], ''),
      size: clamp(pc.size, 20, 80, 42),
      x: clamp(pc.x, -400, 400, 0),
      side: pick(pc.side, E.pcside, 'AUTO'),
      textAlign: pick(pc.textAlign, E.textAlign, 'CENTER'),
      barWidth: clamp(pc.barWidth, 400, 1600, 900),
      upper: !!pc.upper,
      track: clamp(pc.track, -0.05, 0.2, 0),
    },
  };
}

export const hidden = (p, id) => String(p.blocks).split(',').includes(`-${id}`);

/** Форма обложки телефона → облик обложки ПК (если на ПК своя не выбрана). */
export const CS_TO_PC = { SQUARE: 'soft', ROUNDED: 'soft', CIRCLE: 'circle', VINYL: 'circle', EARS: 'soft', BLOB: 'flower', ARCH: 'arch', HEX: 'gem', SQUIRCLE: 'squircle' };
/** Облик обложки ПК → ближайшая форма на телефоне. */
export const PC_TO_CS = { soft: 'ROUNDED', circle: 'CIRCLE', squircle: 'SQUIRCLE', arch: 'ARCH', gem: 'HEX', flower: 'BLOB', cookie: 'BLOB', leaf: 'ROUNDED', tilt: 'ROUNDED', stack: 'ROUNDED', frame: 'SQUARE', polaroid: 'SQUARE', reflect: 'ROUNDED', backing: 'SQUARE', neon: 'ROUNDED' };
export const PLAY_TO_PC = { CIRCLE: 'circle', PILL: 'pill', RING: 'ring', SQUARE: 'square', ORB: 'orb', BLOB: 'squircle', PLAIN: 'plain' };
export const PC_TO_PLAY = { circle: 'CIRCLE', squircle: 'BLOB', ring: 'RING', square: 'SQUARE', fab: 'PILL', hex: 'BLOB', pill: 'PILL', orb: 'ORB', plain: 'PLAIN' };
export const FONT_TO_PC = { SYSTEM: 'system', SERIF: 'georgia', MONO: 'mono', CONDENSED: 'bahnschrift', PIXEL: 'pixel', UNBOUNDED: 'unbounded', PACIFICO: 'pacifico', CORMORANT: 'cormorant', INTER: 'inter', ORBITRON: 'orbitron', FRAUNCES: 'fraunces', BEBAS: 'bebas', SPACE_MONO: 'spacemono', PLAYFAIR: 'playfair', BUNGEE: 'bungee', CAVEAT: 'caveat' };
const PC_TO_FONT = { system: 'SYSTEM', helvetica: 'SYSTEM', bahnschrift: 'CONDENSED', georgia: 'SERIF', mono: 'MONO', rounded: 'SYSTEM', pixel: 'PIXEL', unbounded: 'UNBOUNDED', pacifico: 'PACIFICO', cormorant: 'CORMORANT', inter: 'INTER', orbitron: 'ORBITRON', fraunces: 'FRAUNCES', bebas: 'BEBAS', spacemono: 'SPACE_MONO', playfair: 'PLAYFAIR', bungee: 'BUNGEE', caveat: 'CAVEAT' };
/** Фон плеера → настройка «Фон экрана плеера» (backdrop) ПК. */
export const PBG_TO_BACKDROP = { STYLE: null, BLUR: 'blur', GRADIENT: 'glow', LIGHTS: 'lights', WAVES: 'waves', PARTICLES: 'particles' };
export const MOTION_TO_PC = { NONE: 'none', BREATHE: 'breathe', BEAT: 'beat', TILT: 'parallax', ROTATE: 'beat' };

/** Плеер из облика стиля ПК: так в конструктор попадает всё, что есть в готовых стилях. */
export function playerFromStyle(id) {
  const lk = lookOf(id);
  const st = STYLES[id] || {};
  return normalizePlayer({
    name: st.name || id,
    cs: PC_TO_CS[lk.cover] || 'ROUNDED',
    layout: {
      cover: { frame: lk.cover === 'neon' ? 'GLOW' : lk.cover === 'frame' ? 'DOUBLE' : 'GLOW' },
      buttons: { play: PC_TO_PLAY[lk.play] || 'CIRCLE' },
      text: { font: PC_TO_FONT[lk.font] || 'STYLE', weight: lk.weight >= 800 ? 'BLACK' : lk.weight >= 600 ? 'BOLD' : 'REGULAR' },
    },
    pc: { layout: lk.layout, cover: lk.cover, play: lk.play, upper: !!lk.upper, track: lk.track || 0 },
  });
}

/** Готовые пресеты: свои и «облик» каждого стиля. */
export function builtinPresets() {
  const own = [
    { name: 'Сцена', cs: 'ROUNDED', pr: 'GLOW', layout: { cover: { frame: 'GLOW', motion: 'BEAT' }, progress: { thick: 6, knob: 'NONE' }, buttons: { play: 'ORB', playSize: 84 }, text: { size: 30, weight: 'BLACK' } }, pc: { layout: 'center', size: 50, side: 'NONE' } },
    { name: 'Пластинка', cs: 'VINYL', pr: 'DOTS', layout: { cover: { frame: 'SHADOW', motion: 'ROTATE' }, buttons: { play: 'RING' }, text: { font: 'SERIF', weight: 'REGULAR' } }, pc: { layout: 'stage', cover: 'circle', size: 46 } },
    { name: 'Минимум', cs: 'SQUARE', pr: 'LINE', layout: { cover: { frame: 'NONE', motion: 'NONE' }, progress: { thick: 2, knob: 'NONE' }, buttons: { play: 'PLAIN', scale: 0.85, arrange: 'CENTER' }, text: { size: 22, weight: 'REGULAR' }, particles: false }, pc: { layout: 'split', size: 38 } },
    { name: 'Постер', cs: 'SQUARE', pr: 'BAR', layout: { cover: { frame: 'DOUBLE', motion: 'NONE' }, progress: { thick: 10, knob: 'BAR' }, buttons: { play: 'SQUARE', arrange: 'COMPACT' }, text: { font: 'CONDENSED', size: 36, weight: 'BLACK' } }, pc: { layout: 'magazine', cover: 'backing', upper: true, textAlign: 'START' } },
    { name: 'Капля', cs: 'BLOB', pr: 'SEGMENTS', layout: { cover: { frame: 'GLASS', motion: 'BREATHE' }, buttons: { play: 'BLOB', playSize: 76 }, card: 'GLASS' }, pc: { layout: 'center', cover: 'flower', size: 44 } },
    { name: 'Ретро-дисплей', cs: 'HEX', pr: 'BLOCKS', layout: { cover: { frame: 'BORDER' }, progress: { thick: 8 }, buttons: { play: 'SQUARE' }, text: { font: 'MONO' } }, pc: { layout: 'deck', cover: 'gem', play: 'hex' } },
  ].map(normalizePlayer);
  const styles = Object.keys(LOOKS).filter((id) => STYLES[id]).map(playerFromStyle);
  return { own, styles };
}

/** Применить конструктор к странице. p = null — экран как в стиле. */
export function applyPlayerLook(p) {
  const body = document.body;
  const ds = body.dataset;
  const bs = body.style;
  const KEYS = ['plFrame', 'plKnob', 'plPr', 'plCard', 'plArr', 'plAlign', 'plMotion', 'plCs', 'plSide', 'plText'];
  body.classList.toggle('pl-on', !!p);
  for (const b of BLOCKS) body.classList.toggle(`pl-hide-${b.toLowerCase()}`, !!p && hidden(p, b));
  if (!p) {
    for (const k of KEYS) delete ds[k];
    for (const v of ['--pl-cover', '--pl-x', '--pl-y', '--pl-play', '--pl-scale', '--pl-prw', '--pl-prh', '--pl-ts', '--pl-tw', '--pl-font', '--pl-radius', '--pl-barw']) bs.removeProperty(v);
    return;
  }
  const L = p.layout, pc = p.pc;
  if (pc.layout) ds.layout = pc.layout;
  ds.cover = pc.cover || (p.cs === 'SQUARE' || p.cs === 'ROUNDED' ? ds.cover : CS_TO_PC[p.cs]) || ds.cover;
  ds.play = pc.play || PLAY_TO_PC[L.buttons.play] || ds.play;
  Object.assign(ds, {
    plFrame: L.cover.frame.toLowerCase(), plKnob: L.progress.knob.toLowerCase(), plPr: p.pr.toLowerCase(),
    plCard: L.card.toLowerCase(), plArr: L.buttons.arrange.toLowerCase(), plAlign: L.cover.align.toLowerCase(),
    plMotion: L.cover.motion.toLowerCase(), plCs: p.cs.toLowerCase(), plSide: pc.side.toLowerCase(), plText: p.tc ? pc.textAlign.toLowerCase() : 'start',
  });
  bs.setProperty('--pl-cover', `${pc.size}vh`);
  bs.setProperty('--pl-x', `${pc.x}px`);
  bs.setProperty('--pl-y', `${L.cover.y * 2}px`);
  bs.setProperty('--pl-play', `${L.buttons.playSize}px`);
  bs.setProperty('--pl-scale', String(L.buttons.scale));
  bs.setProperty('--pl-prw', `${L.progress.width}%`);
  bs.setProperty('--pl-prh', `${L.progress.thick}px`);
  bs.setProperty('--pl-ts', `${L.text.size}px`);
  bs.setProperty('--pl-tw', String({ REGULAR: 400, BOLD: 700, BLACK: 900 }[L.text.weight]));
  bs.setProperty('--pl-barw', `${pc.barWidth}px`);
  if (L.text.font !== 'STYLE') bs.setProperty('--font-display', FONT_STACKS[FONT_TO_PC[L.text.font]]);
  if (pc.upper) bs.setProperty('--dt', 'uppercase');
  if (pc.track) bs.setProperty('--dls', `${pc.track}em`);
  if (p.cs === 'SQUARE') bs.setProperty('--pl-radius', '0px');
  else if (L.cover.radius >= 0) bs.setProperty('--pl-radius', `${L.cover.radius}px`);
  else bs.removeProperty('--pl-radius');
}

/** Визуальные настройки ПК, которые меняет пресет (фон, движение обложки, частицы). */
export function visualFromPlayer(p) {
  const out = { coverMotion: MOTION_TO_PC[p.layout.cover.motion], particles: p.layout.particles };
  const bd = PBG_TO_BACKDROP[p.pbg];
  if (bd) out.backdrop = bd;
  return out;
}
