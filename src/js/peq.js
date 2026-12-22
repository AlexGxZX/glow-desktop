// Параметрический эквалайзер (1.23): модель полос, перенос старых 10 полос, АЧХ для графика,
// итоговая цепочка для ядра (профиль наушников AutoEQ + свои полосы). Без DOM — есть юнит-тесты.

/** Частоты прежнего 10-полосного эквалайзера (пресеты и перенос настроек). */
export const OLD_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const OLD_Q = 1.3;
/** Q полки, при которой наклон совпадает с прежним (S = 1). */
export const SHELF_Q = 0.707;
export const MAX_BANDS = 20;
export const F_MIN = 20;
export const F_MAX = 20000;

/** Типы полос: пик, полки, срезы. */
export const BAND_TYPES = ['peak', 'low', 'high', 'hp', 'lp'];
/** У срезов нет усиления — только частота и крутизна (Q). */
export const isCut = (t) => t === 'lp' || t === 'hp';
/** Коды AutoEQ (ParametricEQ.txt) → наши типы. */
const AE_TYPES = { p: 'peak', l: 'low', h: 'high' };

/** Усиление: от −12 до +45 дБ (1.38.1). Левая половина ползунка — прежние ±12 дБ, правая — до потолка. */
export const PRE_MIN = -12;
export const PRE_MID = 12;
export const PRE_MAX = 45;
export const preToSlider = (db) => (db <= PRE_MID ? (db - PRE_MIN) / (PRE_MID - PRE_MIN) / 2 : 0.5 + (db - PRE_MID) / (PRE_MAX - PRE_MID) / 2);
export const sliderToPre = (p) => {
  const db = p <= 0.5 ? PRE_MIN + p * 2 * (PRE_MID - PRE_MIN) : PRE_MID + (p - 0.5) * 2 * (PRE_MAX - PRE_MID);
  return Math.max(PRE_MIN, Math.min(PRE_MAX, Math.round(db * 2) / 2)) || 0;
};

const num = (v, d) => (Number.isFinite(+v) ? +v : d);
const clampN = (v, a, b) => Math.min(b, Math.max(a, v));

/** Приводит полосу к допустимым значениям. */
export function normBand(b) {
  const t = BAND_TYPES.includes(b && b.t) ? b.t : 'peak';
  return {
    t,
    f: Math.round(clampN(num(b && b.f, 1000), F_MIN, F_MAX)),
    g: isCut(t) ? 0 : Math.round(clampN(num(b && b.g, 0), -24, 24) * 10) / 10,
    q: Math.round(clampN(num(b && b.q, t === 'peak' ? 1 : SHELF_Q), 0.1, 20) * 100) / 100,
    on: !(b && b.on === false),
  };
}

/** 10 прежних ползунков → полосы с тем же звуком (крайние — полки, остальные — пики Q 1,3). */
export function gainsToBands(gains) {
  const g = Array.isArray(gains) ? gains : [];
  return OLD_FREQS.map((f, i) => normBand({
    t: i === 0 ? 'low' : i === OLD_FREQS.length - 1 ? 'high' : 'peak',
    f, g: num(g[i], 0), q: i === 0 || i === OLD_FREQS.length - 1 ? SHELF_Q : OLD_Q,
  }));
}

/** Перенос настроек до 1.23: eq.gains → eq.bands, свои пресеты {name, gains} → {name, bands}. */
export function migrateEq(settings) {
  const eq = settings.eq || (settings.eq = {});
  if (!Array.isArray(eq.bands)) eq.bands = gainsToBands(eq.gains);
  else eq.bands = eq.bands.slice(0, MAX_BANDS).map(normBand);
  if (eq.hp && !(Array.isArray(eq.hp.f) && eq.hp.name)) eq.hp = null;
  if (eq.hp === undefined) eq.hp = null;
  if (Array.isArray(settings.customPresets)) {
    settings.customPresets = settings.customPresets
      .filter((p) => p && (Array.isArray(p.bands) || Array.isArray(p.gains)))
      .map((p) => ({ name: String(p.name || ''), bands: Array.isArray(p.bands) ? p.bands.map(normBand) : gainsToBands(p.gains) }));
  } else settings.customPresets = [];
  return settings;
}

/** Профиль AutoEQ ({n, s, pre, f: [[тип, Гц, дБ, Q]…]}) → то, что храним в settings.eq.hp. */
export function profileToHp(p) {
  return {
    name: String(p.n), src: String(p.s || ''), pre: num(p.pre, 0), on: true,
    f: (p.f || []).map(([t, f, g, q]) => [t, f, g, q]),
  };
}

/** Полосы профиля наушников в нашем виде. */
export const hpBands = (hp) => (hp && Array.isArray(hp.f) ? hp.f.map(([t, f, g, q]) => normBand({ t: AE_TYPES[t] || 'peak', f, g, q })) : []);

/**
 * Что уходит в ядро: все включённые полосы по порядку (сначала профиль наушников)
 * и общее предусиление в дБ.
 */
export function eqChain(eq) {
  if (!eq || !eq.enabled) return { bands: [], preamp: 0 };
  const hpOn = !!(eq.hp && eq.hp.on !== false);
  const own = (eq.bands || []).filter((b) => b.on !== false && (isCut(b.t) || Math.abs(b.g) >= 0.05));
  const bands = [...(hpOn ? hpBands(eq.hp) : []), ...own].map(({ t, f, g, q }) => ({ t, f, g, q }));
  return { bands, preamp: num(eq.preamp, 0) + (hpOn ? num(eq.hp.pre, 0) : 0) };
}

/** Эквалайзер что-то меняет (для подсветки кнопки). */
export const eqActive = (eq) => eqChain(eq).bands.length > 0;

/** Коэффициенты биквада (RBJ), нормированные на a0. */
export function biquad(b, rate = 48000) {
  const w0 = (2 * Math.PI * b.f) / rate;
  const sn = Math.sin(w0), cs = Math.cos(w0);
  const A = Math.pow(10, (b.g || 0) / 40);
  const al = sn / (2 * Math.max(0.1, b.q || SHELF_Q));
  let c;
  if (b.t === 'low') {
    const sa = 2 * Math.sqrt(A) * al;
    c = [A * ((A + 1) - (A - 1) * cs + sa), 2 * A * ((A - 1) - (A + 1) * cs), A * ((A + 1) - (A - 1) * cs - sa),
      (A + 1) + (A - 1) * cs + sa, -2 * ((A - 1) + (A + 1) * cs), (A + 1) + (A - 1) * cs - sa];
  } else if (b.t === 'high') {
    const sa = 2 * Math.sqrt(A) * al;
    c = [A * ((A + 1) + (A - 1) * cs + sa), -2 * A * ((A - 1) + (A + 1) * cs), A * ((A + 1) + (A - 1) * cs - sa),
      (A + 1) - (A - 1) * cs + sa, 2 * ((A - 1) - (A + 1) * cs), (A + 1) - (A - 1) * cs - sa];
  } else if (b.t === 'lp') {
    c = [(1 - cs) / 2, 1 - cs, (1 - cs) / 2, 1 + al, -2 * cs, 1 - al];
  } else if (b.t === 'hp') {
    c = [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2, 1 + al, -2 * cs, 1 - al];
  } else {
    c = [1 + al * A, -2 * cs, 1 - al * A, 1 + al / A, -2 * cs, 1 - al / A];
  }
  const a0 = c[3];
  return [c[0] / a0, c[1] / a0, c[2] / a0, c[4] / a0, c[5] / a0];
}

/** АЧХ одной полосы в дБ на частотах freqs. */
export function bandResponse(b, freqs, rate = 48000) {
  const out = new Float64Array(freqs.length);
  if (b.f >= rate / 2 || (!isCut(b.t) && Math.abs(b.g || 0) < 1e-3)) return out;
  const [b0, b1, b2, a1, a2] = biquad(b, rate);
  freqs.forEach((f, k) => {
    const w = (2 * Math.PI * f) / rate;
    const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2);
    const dr = 1 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
    out[k] = 10 * Math.log10(Math.max(1e-12, (nr * nr + ni * ni) / (dr * dr + di * di)));
  });
  return out;
}

/** Суммарная АЧХ набора полос в дБ. */
export function eqResponse(bands, freqs, rate = 48000) {
  const out = new Float64Array(freqs.length);
  for (const b of bands || []) {
    if (b.on === false) continue;
    const r = bandResponse(b, freqs, rate);
    for (let k = 0; k < out.length; k++) out[k] += r[k];
  }
  return out;
}

/** Логарифмическая сетка частот 20 Гц…20 кГц. */
export function logFreqs(n = 200) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(F_MIN * Math.pow(F_MAX / F_MIN, i / (n - 1)));
  return out;
}

/** Поиск профиля наушников: все слова запроса в названии, без регистра. */
export function searchProfiles(list, query, kind = '', limit = 200) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const p of list || []) {
    if (kind && p.k !== kind) continue;
    const n = p.n.toLowerCase();
    if (words.every((w) => n.includes(w))) { out.push(p); if (out.length >= limit) break; }
  }
  return out;
}

/** Подпись частоты: 63 Гц, 1.2 кГц. */
export const fmtHz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : `${Math.round(f)}`);
