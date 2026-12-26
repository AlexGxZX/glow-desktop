// Glow для ПК — kinetic.js (1.36): кинотекст. Строки песни — крупной типографикой на весь экран,
// слова появляются, когда их поют. У каждого стиля свой характер: как слова входят, стоят и уходят.

import { lineAt } from './lyrics.js';
import { S, curTrack, engine, settings, visuals } from './state.js';
import { STYLES } from './theme.js';
import { composeRows } from './pure.js';
import { moodOf } from './mood.js';
import { songTime as clock } from './songmap.js';
import { $, TAURI, UNKNOWN_ARTIST, clamp, esc, invoke, picSrc } from './util.js';
import { setIcon } from './player.js';

/**
 * Характеры. look — как выглядят и двигаются слова (styles.css, .k-…); just — ряды во всю ширину;
 * al — выравнивание по очереди; max — предел кегля (доля высоты); split — появление по буквам;
 * rot — наклон строк, lead — межстрочное, w — доля ширины экрана.
 */
const CHARS = {
  bloom: { al: ['center', 'left', 'center', 'right'], max: 0.2, lead: 1.12 },
  burst: { just: true, al: ['center'], max: 0.3, lead: 0.98, rot: [-3, 0, 2.5, 0] },
  gold: { al: ['center'], max: 0.15, lead: 1.28, w: 0.7 },
  cut: { just: true, al: ['left'], max: 0.36, lead: 0.92, w: 0.88 },
  mono: { al: ['left', 'right'], max: 0.2, lead: 1.02, w: 0.88 },
  liquid: { al: ['center', 'left', 'right'], max: 0.2, lead: 1.1 },
  prism: { al: ['center'], max: 0.22, lead: 1.08 },
  aurora: { al: ['left', 'center'], max: 0.19, lead: 1.14 },
  mist: { al: ['center', 'right', 'center', 'left'], max: 0.14, lead: 1.35, w: 0.66 },
  neon: { al: ['left', 'right', 'center'], max: 0.21, lead: 1.08, split: true, rot: [-2, 0, 0] },
  warp: { al: ['center'], max: 0.15, lead: 1.35, split: true },
  calm: { al: ['center', 'left'], max: 0.15, lead: 1.22, w: 0.7 },
  frost: { al: ['left'], max: 0.17, lead: 1.14, w: 0.8, split: true },
  fluent: { al: ['left', 'center'], max: 0.17, lead: 1.14 },
  clean: { just: true, al: ['left', 'center'], max: 0.24, lead: 1.0, w: 0.76 },
  type: { al: ['left'], max: 0.12, lead: 1.32, split: true, w: 0.76 },
  ink: { al: ['left', 'center'], max: 0.17, lead: 1.18, rot: [-1.5, 1, -0.6] },
  pill: { al: ['center', 'left'], max: 0.15, lead: 1.3 },
  bubble: { al: ['center', 'right', 'left'], max: 0.18, lead: 1.16 },
  crystal: { al: ['center'], max: 0.19, lead: 1.12, rot: [0, -2, 2] },
  led: { just: true, al: ['left'], max: 0.26, lead: 1.02, w: 0.84 },
  moon: { al: ['center'], max: 0.15, lead: 1.3 },
  velvet: { al: ['center', 'left'], max: 0.17, lead: 1.2 },
  leaf: { al: ['left', 'center', 'right'], max: 0.16, lead: 1.22 },
  eclipse: { al: ['center'], max: 0.13, lead: 1.45, w: 0.74 },
  ember: { al: ['left', 'center'], max: 0.2, lead: 1.08 },
  lcd: { al: ['left'], max: 0.2, lead: 1.1, split: true, w: 0.84 },
  gloss: { al: ['center', 'left'], max: 0.18, lead: 1.16 },
  crt: { al: ['left'], max: 0.12, lead: 1.36, split: true, w: 0.8 },
  groove: { al: ['center', 'left', 'right'], max: 0.21, lead: 1.12, rot: [-3, 2, -1] },
  subs: { al: ['center'], max: 0.17, lead: 1.2, w: 0.84 },
  press: { just: true, al: ['center'], max: 0.26, lead: 1.02, w: 0.8 },
  lamp: { al: ['left', 'center'], max: 0.16, lead: 1.2 },
};
export const STYLE_CHAR = {
  aura: 'bloom', dynamic: 'burst', premium: 'gold', light: 'clean', swiss: 'cut', glass: 'liquid', holo: 'prism', mglass: 'bubble',
  aurora: 'aurora', noir: 'neon', space: 'warp', soft: 'calm', nordic: 'frost', fluent: 'fluent', mono: 'mono', ambient: 'mist',
  softdark: 'lamp', studio: 'type', paper: 'ink', amethyst: 'crystal', teal: 'bubble', graphite: 'led', midnight: 'moon',
  burgundy: 'velvet', forest: 'leaf', obsidian: 'eclipse', copper: 'ember', youcustom: 'pill',
  xp: 'lcd', aero: 'gloss', term: 'crt', mag70: 'groove', anime: 'subs', gazette: 'press',
  haze: 'mist', halo: 'neon', sunset: 'aurora', orbit: 'neon', horizon: 'neon', tide: 'mist', afterglow: 'neon',
  notebook: 'ink', graffiti: 'burst', kintsugi: 'gold', vhs: 'crt',
};
export function charOf(id) {
  const st = STYLES[id] || {};
  return STYLE_CHAR[id] || STYLE_CHAR[st.base] || 'bloom';
}

const K = { on: false, fs: false, raf: 0, li: -2, el: null, words: [], key: '', idleT: 0, gap: false, plain: '' };
export const kinoOn = () => K.on;
/** Экран занят целиком: кинотекст или визуализатор (2.1), обложки и сцен не видно. */
export const bigOn = () => K.on || $('#now').classList.contains('milk');

export function toggleKino(on = !K.on) {
  if (on === K.on || (on && !S.nowOpen)) return;
  K.on = on;
  const n = $('#now');
  n.classList.toggle('kino', on);
  $('#now-kino').classList.toggle('on', on);
  cancelAnimationFrame(K.raf);
  if (on) {
    let box = $('#kino');
    if (!box) {
      box = document.createElement('div'); box.id = 'kino'; box.dataset.noi18n = '';
      box.innerHTML = '<div class="k-stage"></div><div class="k-gap"><i></i><i></i><i></i></div><div class="k-now"><span class="k-art"></span><div><b></b><span></span></div></div>';
      n.insertBefore(box, $('.now-bottom'));
    }
    K.li = -2; K.key = ''; K.el = null; K.track = '';
    wakeUi();
    K.raf = requestAnimationFrame(loop);
  } else {
    if (!bigOn()) kinoFs(false, true);
    wakeUi();
    const st = $('#kino .k-stage');
    if (st) st.innerHTML = '';
    K.el = null;
  }
}

export function kinoFs(on = !K.fs, quiet = false) {
  if (quiet && on === K.fs) return;
  K.fs = on;
  setIcon($('#kino-fs'), on ? 'minimize' : 'fullscreen');
  if (TAURI) invoke('win_fullscreen', { on }).catch(() => {});
}

/** Кнопки прячутся, когда мышь не двигают. */
export function wakeUi() {
  $('#now').classList.remove('kino-idle');
  clearTimeout(K.idleT);
  if (!bigOn()) return;
  K.idleT = setTimeout(() => { if (bigOn() && !$('#now').querySelector('.drag')) $('#now').classList.add('kino-idle'); }, 2600);
}
export function initKino() {
  $('#now').addEventListener('pointermove', () => { if (bigOn()) wakeUi(); }, { passive: true });
  $('#now-kino').onclick = () => toggleKino();
  $('#kino-fs').onclick = () => kinoFs();
  window.addEventListener('resize', () => { K.li = -2; });
}

// ---------- Набор строки ----------

const mc = document.createElement('canvas').getContext('2d');

/** Какой трек играет (1.39): обложка, название и исполнитель в углу — видно, и когда кнопки спрятались. */
function nowTag(t, show) {
  const el = $('#kino .k-now');
  el.classList.toggle('show', !!t && show && settings.kinoTrack !== false);
  const key = t ? `${t.path}|${t.title}|${t.artist}|${t.cover}` : '';
  if (!t || key === K.track) return;
  const put = () => {
    el.querySelector('.k-art').style.backgroundImage = t.cover ? `url("${picSrc(t.cover, 128)}")` : 'none';
    el.querySelector('b').textContent = t.title;
    el.querySelector('b + span').textContent = t.artist || UNKNOWN_ARTIST;
  };
  // Первый раз — сразу, при смене трека — перелистнуть.
  if (K.track && settings.animations !== false) {
    el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px)' }], { duration: 180, easing: 'ease-in' }).onfinish = () => { put(); el.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
  } else put();
  K.track = key;
}

// Свечение по характерам: размытие в долях кегля и плотность.
const HALO = { bloom: [[0.5, 0.9], [1.2, 0.5]], neon: [[0.42, 1], [1, 0.7]], liquid: [[0.7, 0.45]] };
/** Свечение слова: буквы, размытые на маленьком холсте. Тень у крупного текста видеокарта считала бы заново в каждом кадре. */
function halo(kind, text, size, { weight, family, ls, lead, color }) {
  const k = 30 / size, pad = 45, cv = document.createElement('canvas'), g = cv.getContext('2d');
  const font = () => { g.font = `${weight} 30px ${family}`; if ('letterSpacing' in g) g.letterSpacing = `${ls * 30}px`; };
  font();
  const m = g.measureText(text), h = 30 * lead, asc = m.fontBoundingBoxAscent, y = pad + (h - asc - m.fontBoundingBoxDescent) / 2 + asc;
  cv.width = Math.ceil(m.width + pad * 2); cv.height = Math.ceil(h + pad * 2);
  font();
  // Сами буквы остаются за краем холста, на него ложится только их тень.
  g.shadowOffsetX = 4000;
  for (const [blur, a] of HALO[kind]) { g.shadowBlur = blur * 30; g.shadowColor = `rgb(${color} / ${a})`; g.fillText(text, pad - 4000, y); }
  cv.className = 'k-halo';
  cv.style.cssText = `left:${-pad / k}px;top:${-pad / k}px;width:${cv.width / k}px;height:${cv.height / k}px`;
  return cv;
}

function build(words, seed, kind, small = '', mood = '') {
  const box = $('#kino'), stage = box.querySelector('.k-stage');
  // Крик — на весь экран, ряды во всю ширину.
  const loud = mood === 'scream';
  const C = loud ? { ...CHARS[kind], just: true, max: 0.62, lead: 0.96, w: 0.94, rot: null } : CHARS[kind], cs = getComputedStyle($('#now-title'));
  const upper = cs.textTransform === 'uppercase';
  const txt = words.map((w) => (upper ? w.text.toLocaleUpperCase() : w.text).trim());
  const weight = loud ? 800 : kind === 'burst' || kind === 'cut' || kind === 'clean' ? 800 : cs.fontWeight;
  const ls = parseFloat(cs.letterSpacing) / parseFloat(cs.fontSize) || 0;
  mc.font = `${weight} 100px ${cs.fontFamily}`;
  const widths = txt.map((t) => mc.measureText(t).width / 100 + Math.max(0, ls) * t.length + 0.04);
  const W = box.clientWidth * (C.w || 0.8), H = box.clientHeight * (small ? 0.5 : loud ? 0.8 : 0.62);
  const { rows, sizes } = composeRows(widths, 0.27 + Math.max(0, ls), W, H, { just: C.just, lead: C.lead, maxSize: box.clientHeight * C.max });
  const al = C.al[seed % C.al.length], rot = C.rot ? C.rot[seed % C.rot.length] : 0;
  const el = document.createElement('div');
  el.className = `k-line k-${kind} k-${al}${mood ? ` m-${mood}` : ''}`;
  const split = C.split || mood === 'sad'; // грустная строка стекает по буквам
  el.style.cssText = `width:${W}px;--rot:${rot}deg;font-weight:${weight};line-height:${C.lead}`;
  const spans = [];
  let li = 0;
  rows.forEach((r, ri) => {
    const row = document.createElement('div');
    row.className = 'k-row';
    row.style.fontSize = `${sizes[ri].toFixed(1)}px`;
    for (const wi of r) {
      const w = document.createElement('span');
      w.className = 'kw';
      w.dataset.t = txt[wi];
      w.style.setProperty('--i', wi);
      w.style.setProperty('--n', [...txt[wi]].length);
      w.style.setProperty('--r', (((wi * 7919 + seed * 104729) % 100) / 50 - 1).toFixed(2));
      if (split) w.innerHTML = [...txt[wi]].map((c, q) => `<b style="--q:${q};--l:${li++}">${esc(c)}</b>`).join('');
      else w.innerHTML = `<b>${esc(txt[wi])}</b>`;
      if (HALO[kind]) w.prepend(halo(kind, txt[wi], sizes[ri], { weight, family: cs.fontFamily, ls, lead: C.lead, color: getComputedStyle(document.body).getPropertyValue('--accent-rgb').trim() || '255 255 255' }));
      // Злая строка трескается: два осколка лежат поверх слова и расходятся, когда оно спето.
      if (mood === 'angry') w.insertAdjacentHTML('beforeend', `<i class="cr a">${esc(txt[wi])}</i><i class="cr b">${esc(txt[wi])}</i>`);
      row.append(w);
      spans.push({ el: w, t: words[wi].t, e: words[wi].e });
    }
    el.append(row);
  });
  if (small) { const s = document.createElement('div'); s.className = 'k-tr'; s.textContent = small; el.append(s); }
  leave();
  stage.append(el);
  K.el = el; K.words = spans;
}

/** Прошлая строка уходит по-своему и убирается. */
function leave() {
  const old = K.el;
  K.el = null; K.words = [];
  if (!old) return;
  old.classList.add('out');
  setTimeout(() => old.remove(), /m-sad/.test(old.className) ? 1500 : /m-angry/.test(old.className) ? 850 : 620);
}

function plain(kind) {
  // Синхронного текста нет: вместо строк — название и исполнитель, набранные тем же характером.
  const t = curTrack();
  if (!t) return;
  const wait = S.lyricsSearching;
  const words = `${t.title}`.split(/\s+/).filter(Boolean).map((text) => ({ text, t: -1, e: 0 }));
  build(words, 0, kind, wait ? `${t.artist || UNKNOWN_ARTIST}` : `${t.artist || UNKNOWN_ARTIST} · ♪`);
}

function loop(now) {
  if (!K.on) return;
  K.raf = requestAnimationFrame(loop);
  if (document.hidden) return;
  const t = curTrack(), kind = charOf(settings.style);
  const ly = S.lyrics && S.lyrics.synced && S.lyricsFor === (t && t.path) ? S.lyrics : null;
  const key = `${t ? t.path : ''}|${kind}|${settings.style}|${ly ? 1 : 0}|${settings.lyrTranslate && S.lyTr && S.lyTr.lines ? 1 : 0}`;
  if (key !== K.key) { K.key = key; K.li = -2; K.gap = false; }
  const box = $('#kino');
  const at = clock(now);
  // Камера медленно подъезжает и вздрагивает на ударах.
  // Масштаб ставится прямо на сцену. Переменная у #kino перекрашивала бы в каждом кадре все слова со свечением и градиентом.
  const beat = visuals.pulse, kick = Math.max(0, visuals.coverFx.kick), cam = parseFloat($('#now').style.getPropertyValue('--cam')) || 1;
  box.querySelector('.k-stage').style.transform = `scale(${((1 + beat * 0.018 + kick * 0.12) * cam).toFixed(4)})`;
  if (K.el && K.el.classList.contains('m-scream')) K.el.style.setProperty('--beat', beat.toFixed(3));
  if (K.gap) box.querySelector('.k-gap').style.setProperty('--beat', beat.toFixed(3));
  nowTag(t, !!ly);
  if (!ly) {
    if (K.li !== -3) { K.li = -3; plain(kind); $('#kino .k-gap').classList.remove('show'); }
    K.words.forEach((w) => w.el.classList.add('in', 'on'));
    return;
  }
  const i = lineAt(ly, at);
  const l = ly.lines[i];
  const next = ly.lines[i + 1];
  const ws = l && l.text ? l.ws || l.text.match(/\S+\s*/g).map((text) => ({ text, t: l.t, e: l.end })) : null;
  const sungTo = ws ? ws[ws.length - 1].e : l ? l.t : 0;
  // Проигрыш: строка уходит, три точки ведут отсчёт до следующей.
  const until = next ? next.t - at : Infinity;
  const gap = !ws || (at > sungTo + 1.6 && until > 2.2);
  if (gap !== K.gap || i !== K.li) {
    if (gap) { if (!K.gap || K.li === -2) leave(); }
    else if (i !== K.li || K.gap) {
      const tr = settings.lyrTranslate && S.lyTr && S.lyTr.for === t.path && S.lyTr.lines ? S.lyTr.lines[i] : '';
      build(ws.filter((w) => w.text.trim()), i, kind, tr && tr !== l.text ? tr : '', moodOf(l));
    }
    K.gap = gap; K.li = i;
  }
  const g = box.querySelector('.k-gap');
  const showGap = gap && Number.isFinite(until);
  g.classList.toggle('show', showGap);
  if (showGap) {
    const from = ws ? sungTo + 1.6 : l ? l.t : 0, p = clamp((at - from) / Math.max(0.5, next.t - from), 0, 1);
    [...g.children].forEach((d, k) => d.style.setProperty('--p', clamp(p * 3 - k, 0, 1).toFixed(3)));
  }
  for (const w of K.words) {
    const on = at >= w.t - 0.06;
    if (on !== w.on) { w.on = on; w.el.classList.toggle('in', on); }
    const cur = on && at < w.e;
    if (cur !== w.cur) { if (w.cur && on) w.el.classList.add('sung'); w.cur = cur; w.el.classList.toggle('cur', cur); }
  }
}
export const kinoState = () => K;
