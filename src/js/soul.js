// Glow для ПК — soul.js (2.1): о чём песня и что она чувствует. Звук говорит, КАК играют (instr.js), а здесь — ЧТО
// сейчас происходит: злость, грусть, радость, нежность, темнота — и образы из текста: дождь, дорога, огонь, море…
// По этому визуализатор и клип выбирают картину и меняют её характер. Всё считается на компьютере, без интернета.
//
// Откуда берётся:
//   слух     — нейросеть (ear.js, 2.2), если её скачали: настроение по звуку через каждые 5 с и эмоции строк;
//              тогда она главная, а остальное только уточняет;
//   звук     — ярость (плотный шум в середине, как крик и дисторшн, на фоне того, как песня звучит обычно);
//   нотная часть — тональность и темп; карта трека — громкость и части;
//   смысл    — слова рядом с текущей строкой, вся песня целиком, название и жанр.
// Чистый расчёт: ни экрана, ни настроек.

import { WORDS } from './soulwords.js';
import { directorAt, genreFamily, lineMood, mapLevel } from './pure.js';

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };

export const FEELS = ['sad', 'angry', 'tender', 'joy', 'dark'];
export const FEEL_NAMES = { rage: 'ярость', sad: 'грусть', angry: 'злость', tender: 'нежность', joy: 'радость', dark: 'темнота' };

// ---------- Образы ----------
// Слово начинается с корня; пробел в конце — слово целиком.
export const THEMES = Object.keys(WORDS);
export const THEME_NAMES = {
  love: 'любовь', night: 'ночь', city: 'город', road: 'дорога', rain: 'дождь и слёзы', sea: 'море', fire: 'огонь', sky: 'небо и звёзды',
  winter: 'зима', summer: 'лето', death: 'смерть и тьма', war: 'война и злость', alone: 'одиночество', party: 'праздник', dream: 'сон', broken: 'осколки и память',
};
let RE = null;
const res = () => RE || (RE = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new RegExp(`(?:^|[^\\p{L}])(?:${v.split('|').map((x) => x.replace(/ $/, '(?!\\p{L})')).join('|')})`, 'giu')])));

/** Образы в строке: { rain: 2, night: 1 }. */
export function themesOf(text) {
  const s = String(text || ''), o = {};
  if (s) for (const [k, re] of Object.entries(res())) { const n = (s.match(re) || []).length; if (n) o[k] = n; }
  return o;
}
// Что образ говорит о чувстве.
const TONE = {
  love: { tender: 0.8 }, rain: { sad: 0.8 }, alone: { sad: 0.9 }, death: { dark: 0.8, sad: 0.1 }, war: { angry: 1, dark: 0.3 }, party: { joy: 0.9 },
  summer: { joy: 0.6 }, broken: { sad: 0.6 }, night: { dark: 0.35 }, fire: { angry: 0.3 }, winter: { sad: 0.3 }, dream: { tender: 0.35 }, sky: { joy: 0.2 },
};
const GENRE = {
  metal: { angry: 0.45, dark: 0.45 }, punk: { angry: 0.35 }, ambient: { tender: 0.25 }, classical: { tender: 0.2 }, disco: { joy: 0.45 }, soul: { tender: 0.3 },
  synthwave: { dark: 0.2 }, hiphop: { dark: 0.15 }, pop: { joy: 0.1 }, electronic: { joy: 0.1 }, anime: { joy: 0.2 }, folk: { tender: 0.15 }, jazz: { tender: 0.15 }, chip: { joy: 0.3 },
};
const GENRE_THEME = { synthwave: { road: 0.7, city: 0.5 }, ambient: { sky: 0.4, dream: 0.4 }, metal: { fire: 0.5, death: 0.4 }, disco: { party: 0.7 }, classical: { dream: 0.4 }, electronic: { party: 0.3 }, ost: { sky: 0.3 }, punk: { war: 0.3 }, chip: { party: 0.3 } };

// Жанры, где злость — норма, даже если песня ровная и крика «на фоне тишины» в ней нет.
const ROUGH = /phonk|фонк|drill|дрилл|trap ?metal|трэп-?метал|horror ?core|hard ?core|хардкор|hard ?style|gabber|industrial|индастриал|death|black metal|thrash|rage/i;
const CALMG = /ambient|эмбиент|lo-?fi|chill|acoustic|акуст|piano|classic|класси/i;
// Слух: 0,5 — как у обычной песни, поэтому чувство начинается заметно выше.
const felt = (x) => ss(0.5, 0.86, x);
export const EAR_FEELS = ['angry', 'sad', 'joy', 'tender', 'dark', 'calm', 'energy', 'scream'];
/** Восемь чисел слуха в момент t: между замерами — плавно. line — { step, n, v } от ядра. */
export function earLine(line, t) {
  const n = line && line.n, k = n ? line.v.length / n : 0;
  if (!k) return null;
  // Окно длиной 10 с: замер i относится к его середине.
  const x = clamp((t - 5) / line.step, 0, k - 1), i = Math.floor(x), f = x - i, j = Math.min(k - 1, i + 1), o = {};
  EAR_FEELS.forEach((id, a) => { o[id] = (line.v[i * n + a] * (1 - f) + line.v[j * n + a] * f) / 255; });
  return o;
}
/** Чувства из чисел слуха. Сильное гасит противоположное: злая песня не «нежная», весёлая — не «мрачная». */
export function earFeel(e) {
  const o = { angry: felt(Math.max(e.angry, e.scream * 0.95)), sad: felt(e.sad), joy: felt(e.joy), tender: felt(e.tender), dark: felt(e.dark) };
  o.sad *= 1 - 0.8 * o.angry; o.tender *= 1 - 0.9 * o.angry; o.joy *= 1 - 0.5 * o.angry;
  o.dark = Math.max(o.dark * (1 - 0.6 * o.joy), 0.3 * o.angry);
  return o;
}

const zero = () => ({ sad: 0, angry: 0, tender: 0, joy: 0, dark: 0 });
const addTone = (o, th, w) => { for (const k in th) for (const f in TONE[k] || {}) o[f] += TONE[k][f] * Math.min(2, th[k]) * w; };

/**
 * Песня целиком. x: { title, album, genre, key («Am»), bpm, lines: [{t, text, end}] }.
 * ear — { all: 22 числа, line, emo } из ear.js или null.
 * lines без времени тоже годятся: тогда смысл один на всю песню.
 */
export function songSoul({ title = '', album = '', genre = '', key = '', bpm = 0, lines = [], ear = null } = {}) {
  const heard = ear && (ear.all || ear.line), emo = ear && ear.emo;
  const feel = zero(), themes = {}, L = [], fam = genreFamily(genre);
  const name = themesOf(title), rec = themesOf(album);
  addTone(feel, name, 0.5); addTone(feel, rec, 0.15);
  for (const k in name) themes[k] = (themes[k] || 0) + 1;
  for (const k in rec) themes[k] = (themes[k] || 0) + 0.25;
  for (const k in GENRE_THEME[fam] || {}) themes[k] = (themes[k] || 0) + GENRE_THEME[fam][k] * 0.6;
  let n = 0; const all = {}, tone = zero();
  for (const q of lines || []) {
    const s = q && q.text; if (!s || !/\p{L}/u.test(s)) continue;
    n++;
    const th = themesOf(s), mood = lineMood(s, 0.72), em = emo && emo.get(s.trim());
    for (const k in th) all[k] = (all[k] || 0) + 1;
    // Понимать фразу целиком надёжнее, чем искать в ней слова: «не плачь» — не грусть.
    const say = em ? { joy: Math.max(em[0], em[3] * 0.6), sad: em[1], angry: em[2], dark: em[4] * 0.8, tender: th.love ? 0.5 * (1 - em[2]) : 0 } : null;
    if (say) for (const k in say) tone[k] += say[k] * 0.8;
    else { addTone(tone, th, 1); if (mood === 'scream') tone.angry += 1; else if (mood) tone[mood] += 1; }
    if (q.t >= 0) L.push({ t: q.t, e: q.end > q.t ? q.end : q.t + 4, th, mood, say });
  }
  if (n) {
    for (const k in all) themes[k] = (themes[k] || 0) + Math.min(1, all[k] / n * 6);
    for (const f of FEELS) feel[f] += Math.min(0.6, tone[f] / n * 2.2);
  }
  const rough = ROUGH.test(genre), minor = /m$/.test(key);
  if (heard) {
    // Слух уже слышал песню: слова только подправляют, тональность и жанр больше не гадают.
    for (const f of FEELS) feel[f] *= f === 'tender' ? 0.5 : 0.6;
    const e = ear.all ? earFeel(Object.fromEntries(EAR_FEELS.map((k, i) => [k, ear.all[i] / 255]))) : zero();
    for (const f of FEELS) feel[f] = clamp(e[f] * 0.85 + feel[f] * (0.4 + 0.6 * e[f]), 0, 0.95);
  } else {
    const g = GENRE[fam] || {};
    for (const f in g) feel[f] += g[f];
    if (rough) { feel.angry += 0.5; feel.dark += 0.25; }
    // Минор сам по себе не грусть: грустит только спокойный минор, это решает step по громкости.
    if (minor) feel.dark += 0.08; else if (key) feel.joy += 0.16;
    if (bpm > 0 && !rough) { feel.sad += 0.14 * ss(100, 70, bpm); feel.joy += (minor ? 0.05 : 0.14) * ss(108, 128, bpm); }
    if (rough) { feel.sad *= 0.3; feel.tender *= 0.3; feel.joy *= 0.5; }
    for (const f of FEELS) feel[f] = clamp(feel[f], 0, 0.85);
  }
  return { feel, themes, lines: L, fam, minor: minor && !heard && !rough, soft: CALMG.test(genre), ear: ear && ear.line ? ear.line : null, hard: fam === 'metal' || fam === 'punk' || rough };
}

/** Обычная для песни резкость, дБ, из карты трека (hr — через 0,5 с, 0…255 ↔ −60…0 дБ) или null. */
export function usualHarsh(map) {
  const h = map && map.hr;
  if (!h || h.length < 20) return null;
  const v = [];
  for (let i = 0; i < h.length; i++) if (!map.en || !(map.en[i] < 40)) v.push(h[i]);
  if (v.length < 12) return null;
  v.sort((a, b) => a - b);
  return v[v.length >> 1] / 255 * 60 - 60;
}

/** Держится ли резкость вокруг момента t (±1,5 с): одиночный удар тарелки — ещё не крик. */
function heldAt(h, use, t) {
  const c = Math.round(t * 2), v = [];
  for (let i = c - 3; i <= c + 3; i++) if (i >= 0 && i < h.length) v.push(h[i] / 255 * 60 - 60);
  // Начало крика должно сработать сразу, поэтому смотрим, где ровнее: до или после.
  const mean = (l) => l.reduce((x, y) => x + y, 0) / Math.max(1, l.length), k = v.length >> 1;
  const x = Math.max(mean(v.slice(0, k + 1)), mean(v.slice(k)));
  return ss(5, 12, x - use) * ss(-23, -14, x);
}

export class Soul {
  constructor() { this.out = { rage: 0, sad: 0, angry: 0, tender: 0, joy: 0, dark: 0, energy: 0.5, hit: 0, k: 'verse', themes: {} }; this.set(null, null); }

  /** Новая песня: song — из songSoul, map — карта трека (может прийти позже). */
  set(song, map) {
    const was = this.song;
    this.song = song || songSoul(); this.map = map || null; this.use = usualHarsh(map);
    // Песня резкая от начала до конца: «на фоне обычного» ярости не слышно, но она злая вся.
    this.raw = this.use === null || this.song.soft ? 0 : ss(-15, -9, this.use);
    if (!was || !song || was !== song) { this.hi = -90; this.lo = -60; this.fl = -9; this.base = null; this.age = 0; this.armed = true; this.ti = 0; }
    return this;
  }

  /** Насколько плотно и резко звучит середина: ровный шум 2,5–6 кГц против голоса и гитар внизу. */
  harsh(db, rate, dt) {
    const hz = rate / 2 / db.length, B = (a, z) => { let s = 0, g = 0, n = 0; for (let i = Math.max(1, Math.round(a / hz)); i < z / hz && i < db.length; i++) { const d = Math.max(-110, db[i]); s += 10 ** (d / 10); g += d; n++; } s = 10 * Math.log10(s / Math.max(1, n) + 1e-12); return [s, g / Math.max(1, n) - s]; };
    const [hi, flat] = B(2500, 6000), [lo] = B(260, 1000);
    // Удар тарелки или малого короткий, крик тянется: вверх идём медленно, вниз — сразу.
    this.hi += (hi - this.hi) * (1 - Math.exp(-dt / (hi > this.hi ? 0.16 : 0.03)));
    this.lo += (lo - this.lo) * (1 - Math.exp(-dt / 0.25));
    this.fl += (flat - this.fl) * (1 - Math.exp(-dt / 0.2));
    return Math.max(-60, Math.min(6, this.hi - this.lo));
  }

  /**
   * Кадр. a: { t (время песни), dt, db, rate, level (0…1), play }. out.hit — 1 в кадре, где музыка сорвалась в крик.
   */
  step({ t, dt, db, rate, level = 0.5, play = 1 }) {
    const o = this.out, S = this.song, m = this.map;
    dt = clamp(dt, 0.001, 0.2);
    let rage = 0;
    if (db && play > 0.5 && level > 0.05) {
      const x = this.harsh(db, rate, dt); this.age += dt;
      // Без карты привычную резкость узнаём на ходу: первые секунды быстро, потом медленно вверх.
      if (this.base === null) this.base = x;
      else if (this.lo > -75) this.base += (x - this.base) * (1 - Math.exp(-dt / (this.age < 12 ? 2.5 : x > this.base ? 90 : 60)));
      const usual = this.use ?? this.base;
      rage = ss(6, 17, x - usual) * ss(-9, -6, this.fl);
      rage *= this.use === null ? 0.9 * ss(-17, -11, x) : ss(-23, -14, x) * heldAt(m.hr, usual, t);
      if (S.hard) rage = Math.max(rage, 0.62 * ss(-19, -12, x) * ss(0.25, 0.6, level));
    }
    const E = earLine(S.ear, t), ef = E && earFeel(E);
    // Слух узнаёт крик и злость сам, даже если песня такая вся; громкость решает, звучит ли это прямо сейчас.
    if (E && level > 0.05 && play > 0.5) rage = Math.max(rage * (0.45 + 0.55 * ss(0.4, 0.62, Math.max(E.scream, E.angry))), 0.92 * ss(0.6, 0.86, E.scream) * ss(0.5, 0.78, E.angry), 0.5 * ss(0.72, 0.92, E.angry) * ss(0.5, 0.75, E.energy));
    // Слова рядом: строка, что звучит, и немного до и после неё.
    const near = zero(), th = {};
    let shout = 0;
    for (const q of S.lines) {
      if (q.t > t + 3) break;
      const d = t < q.t ? (q.t - t) / 3 : t > q.e ? (t - q.e) / 14 : 0;
      if (d >= 1) continue;
      const w = (1 - d) ** 1.5;
      if (q.say) for (const k in q.say) near[k] = Math.max(near[k], q.say[k] * 0.7 * w);
      else { addTone(near, q.th, 0.5 * w); if (q.mood && q.mood !== 'scream') near[q.mood] += 0.45 * w; }
      if (q.mood === 'scream') shout = Math.max(shout, w);
      for (const k in q.th) th[k] = Math.max(th[k] || 0, w * 1.6);
    }
    for (const k in S.themes) th[k] = (th[k] || 0) + S.themes[k];
    const d = directorAt(m, t), en = m ? mapLevel(m, t) : clamp(level * 1.4);
    if (shout && en > 0.6) rage = Math.max(rage, 0.55 * shout);
    rage = clamp(rage + 0.25 * near.angry * rage);
    const slow = (k, x, up, dn) => { o[k] += (x - o[k]) * (1 - Math.exp(-dt / (x > o[k] ? up : dn))); };
    slow('rage', rage, 0.12, 0.9);
    let f = S.feel;
    // По секундам слух знает больше, чем про песню в целом.
    if (ef) { const g = f; f = {}; for (const k of FEELS) f[k] = ef[k] * 0.7 + g[k] * 0.3; }
    const calm = 1 - ss(0.35, 0.85, en), loud = 1 - calm, R = o.rage;
    if (S.minor) { f = { ...f, sad: f.sad + 0.26 * calm, dark: f.dark + 0.05 * loud }; }
    if (this.raw && !ef) f = { ...f, angry: f.angry + 0.5 * this.raw * loud, sad: f.sad * (1 - 0.7 * this.raw), tender: f.tender * (1 - this.raw) };
    slow('sad', clamp((f.sad + near.sad) * (0.65 + 0.55 * calm) * (1 - 0.8 * R)), 1.6, 2.2);
    slow('angry', clamp((f.angry + near.angry) * (0.35 + 0.75 * loud) + 0.6 * R), 0.6, 2);
    slow('tender', clamp((f.tender + near.tender) * (0.7 + 0.4 * calm) * (1 - R)), 1.6, 2.2);
    slow('joy', clamp((f.joy + near.joy) * (0.45 + 0.75 * loud) * (1 - R) * (1 - 0.6 * f.dark)), 1.6, 2.2);
    slow('dark', clamp(f.dark + near.dark + 0.35 * R), 1.6, 2.2);
    slow('energy', clamp((E ? en * 0.5 + 0.4 * ss(0.25, 0.75, E.energy * 0.6 + (1 - E.calm) * 0.4) : en * 0.75) + 0.25 * level * 1.3 + 0.4 * R), 0.4, 1.2);
    o.hit = 0;
    if (this.armed && o.rage > 0.55) { this.armed = false; o.hit = 1; } else if (o.rage < 0.2) this.armed = true;
    o.k = d.k; o.build = d.build; o.themes = th;
    return o;
  }

  /** Коротко словами для подсказки: «грусть, темнота · дождь и слёзы». */
  words() {
    const o = this.out, v = { rage: o.rage, sad: o.sad, angry: o.rage > 0.45 ? 0 : o.angry, tender: o.tender, joy: o.joy, dark: o.dark };
    const l = Object.keys(v).filter((k) => v[k] > 0.28).sort((x, y) => v[y] - v[x]);
    // Второе слово — только если оно почти так же заметно: иначе подпись спорит сама с собой.
    const a = l.filter((k, i) => i < 2 && v[k] > v[l[0]] * 0.55).map((k) => FEEL_NAMES[k]);
    // Ни одно чувство не выделяется — скажем хотя бы, как песня движется.
    if (!a.length) a.push(o.energy > 0.68 ? 'драйв' : o.energy < 0.36 ? 'спокойствие' : 'ровное настроение');
    const b = Object.entries(o.themes).filter((x) => x[1] >= 0.6).sort((x, y) => y[1] - x[1]).slice(0, 2).map((x) => THEME_NAMES[x[0]]);
    return [a.join(', '), b.join(', ')].filter(Boolean).join(' · ');
  }
}

/**
 * Какая картина подойдёт. scenes — { id: { mood, tags: {rain: 1, sad: .6…} } }, st — Soul.out,
 * recent — последние показанные, rnd — 0…1, off — выключенные.
 */
export function pickScene(scenes, st, recent, rnd, off = []) {
  const ids = Object.keys(scenes), last = recent[recent.length - 1];
  let ok = ids.filter((id) => !off.includes(id));
  if (!ok.length) ok = ids;
  if (ok.length > 1) ok = ok.filter((id) => id !== last);
  const rage = st.rage > 0.45, en = st.rage > 0.45 ? 1 : st.energy, E = { calm: 0.25, mid: 0.55, loud: 0.85, rage: 1 };
  const score = (id) => {
    const P = scenes[id], T = P.tags || {};
    // Картины ярости приходят только с яростью.
    if (P.mood === 'rage') { if (!rage && !(st.angry > 0.75 && st.energy > 0.7)) return -9; } else if (rage && !T.rage) return -4;
    let s = -1.7 * Math.abs(E[P.mood] - en);
    for (const k in T) { const v = k in st && typeof st[k] === 'number' ? st[k] : Math.min(1.6, st.themes[k] || 0); s += T[k] * v * 1.15; }
    // Картина не о том: нежная под злую песню, мёртвая под весёлую.
    s -= 0.9 * ((T.tender || 0) + (T.love || 0) + (T.sad || 0) * 0.6 + (T.dream || 0) * 0.4) * st.angry + 0.7 * ((T.death || 0) + (T.sad || 0) + (T.alone || 0) * 0.6) * st.joy + 0.7 * ((T.party || 0) + (T.angry || 0) + (T.joy || 0) * 0.6) * st.sad;
    const i = recent.lastIndexOf(id);
    if (i >= 0) s -= 1.9 / (recent.length - i) ** 0.7;
    return s;
  };
  const list = ok.map((id) => [id, score(id)]).sort((a, b) => b[1] - a[1]), top = list[0][1];
  // Среди почти равных — случай, чтобы песня каждый раз выглядела немного иначе.
  const pool = list.filter((x) => x[1] > top - 0.45);
  return pool[Math.min(pool.length - 1, Math.floor(rnd * pool.length))][0];
}

/**
 * Монтаж: когда менять картину. Меняет на границах частей, на дропе и на срыве в крик; спокойные картины живут
 * дольше. step → { id, secs } или null. Одинаковое зерно rnd — одинаковый монтаж (нужно клипу).
 */
export class ScenePlan {
  constructor(scenes, rnd) { this.scenes = scenes; this.rnd = rnd; this.recent = []; this.off = []; this.reset(); }
  reset() { this.at = -99; this.clock = 0; this.sec = -1; this.drop = -1; }
  get id() { return this.recent[this.recent.length - 1] || ''; }

  go(id, secs) { this.recent.push(id); if (this.recent.length > 12) this.recent.shift(); this.at = this.clock; return { id, secs }; }
  pick(st) { return pickScene(this.scenes, st, this.recent, this.rnd(), this.off); }

  step(t, dt, st, map, locked = false) {
    this.clock += dt;
    if (!this.id) { this.note(t, map); return this.go(this.pick(st), 0); }
    const edge = this.note(t, map), age = this.clock - this.at, P = this.scenes[this.id] || {}, wild = P.mood === 'rage';
    if (locked) return null;
    if (st.hit && !wild) return this.go(this.pick(st), 0.45);
    // Крик прошёл — сразу обратно, но мягко.
    if (wild && st.rage < 0.22 && age > 1.2) return this.go(this.pick(st), 2.8);
    if (wild) return age > 7.5 ? this.go(this.pick(st), 0.7) : null;
    if (edge.drop && age > 3) return this.go(this.pick(st), 0.7);
    if (edge.part && age > 7) return this.go(this.pick(st), 2.2);
    // В тексте появился сильный образ, а картина не о нём.
    const word = Object.entries(st.themes).find(([k, v]) => v > 1.5 && !((P.tags || {})[k] >= 0.4));
    if (word && age > 10) return this.go(this.pick(st), 2.6);
    return age > (st.energy > 0.7 ? 20 : 30) ? this.go(this.pick(st), 3) : null;
  }

  /** Перешли ли границу части или дроп с прошлого кадра. */
  note(t, map) {
    const S = (map && map.sections) || [], D = (map && map.drops) || [];
    let s = -1, d = -1;
    for (let i = 0; i < S.length; i++) if (t >= S[i].s && t < S[i].e) { s = i; break; }
    for (let i = 0; i < D.length; i++) if (t >= D[i].t) d = i;
    const near = d >= 0 && t - D[d].t < 0.6 && D[d].p > 0.3;
    const o = { part: s !== this.sec && s >= 0, drop: d > this.drop && near };
    this.sec = s; this.drop = d;
    return o;
  }
}
