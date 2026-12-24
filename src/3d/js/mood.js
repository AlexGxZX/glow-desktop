// Разбор трека: удары, сильные доли, спокойные места, подъёмы и взрывы. Работает на любом файле.
import { drive } from './slice.js';
const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), sst = (a, b, x) => { x = cl((x - a) / (b - a)); return x * x * (3 - 2 * x); };
export const analyse = snd => drive(analyseG(snd));
export function* analyseG(snd) {
  const FR = 60, B = snd.env, L = snd.loud, n = L.length, O = new Float32Array(n); let mx = 1e-6;
  for (let i = 2; i < n; i++) { O[i] = Math.max(0, B[i] - B[i - 2]) * 1.4 + Math.max(0, L[i] - L[i - 2]); mx = Math.max(mx, O[i]); }
  // темп: где рисунок ударов повторяет сам себя
  let mean = 0; for (const v of O) mean += v / n; const lo = Math.round(FR * 60 / 176), hi = Math.round(FR * 60 / 66); let best = -1, lag = 34; const ac = l => { let s = 0; const f = Math.floor(l), k = l - f; for (let i = f + 1; i < n; i++) s += O[i] * (O[i - f] * (1 - k) + O[i - f - 1] * k); return s / (n - f); };
  for (let l = lo; l <= hi; l += .25) { if (l % 1 === 0) yield; const p = Math.exp(-.5 * (Math.log2(l / 29) / .75) ** 2), v = (ac(l) + .8 * ac(l * 2) + 1.3 * ac(l * 4) + .7 * ac(l * 8)) * p; if (v > best) { best = v; lag = l; } }
  // доли: путь через самые сильные удары с ровным шагом
  const S = new Float32Array(n), prev = new Int32Array(n).fill(-1), a = Math.round(lag * .6), b = Math.round(lag * 1.6); for (let i = 0; i < n; i++) { if (i % 3000 === 2999) yield; let m = 0, q = -1; for (let j = Math.max(0, i - b); j <= i - a; j++) { const v = S[j] - 45 * Math.log((i - j) / lag) ** 2; if (v > m || q < 0) { m = v; q = j; } } S[i] = O[i] / (mean * 4 + 1e-6) + (q >= 0 ? m : 0); prev[i] = q; }
  let e = n - 1; for (let i = Math.max(0, n - b); i < n; i++) if (S[i] > S[e]) e = i; const beats = []; while (e >= 0) { beats.push(e / FR); e = prev[e]; } beats.reverse(); const T = lag / FR; while (beats[0] > T * .6) beats.unshift(beats[0] - T); while (beats[beats.length - 1] < n / FR + T * 5) beats.push(beats[beats.length - 1] + T);
  // первая доля такта: там бас сильнее
  const sum = [0, 0, 0, 0]; beats.forEach((t, i) => sum[i % 4] += snd.bass(t + .04)); const off = sum.indexOf(Math.max(...sum));
  // энергия по долям, сглаженная на такт
  const E0 = beats.map((t, i) => { const x = Math.floor(t * FR), y = Math.floor((beats[i + 1] ?? t + T) * FR); let l = 0, s = 0, m = 0; for (let j = x; j < y; j++) { l += L[j] || 0; s += B[j] || 0; m++; } return (l * .45 + s * .55) / Math.max(1, m); }), avg = (i, a, b) => { let s = 0, m = 0; for (let j = i + a; j < i + b; j++) if (E0[j] !== undefined) { s += E0[j]; m++; } return m ? s / m : 0; };
  const Es = E0.map((_, i) => avg(i, -2, 3)), so = Es.slice().sort((x, y) => x - y), q = p => so[Math.floor(p * (so.length - 1))], q1 = q(.06), q9 = q(.88), rng = Math.max(.06, q9 - q1), E = Es.map(v => cl((v - q1) / rng));
  // взрыв: тихо, потом сразу громко, на первой доле
  const drops = []; let last = -99; for (let i = 8; i < beats.length - 8; i++) { if ((i - off + 400) % 4) continue; const d = (avg(i, 0, 8) - avg(i, -8, 0)) / rng; if (d > .34 && i - last > 24 && avg(i, 0, 2) > avg(i, -2, 0)) { drops.push(i); last = i; } }
  const at = t => { let x = 0, y = beats.length - 1; while (x < y - 1) { const m = x + y >> 1; beats[m] <= t ? x = m : y = m; } return x + cl((t - beats[x]) / ((beats[x + 1] ?? beats[x] + T) - beats[x]), -4, 1); };
  const m0 = Math.min(8, beats.length >> 2), m1 = beats.length - 1 - Math.min(12, beats.length >> 2);
  return { bpm: 60 * (m1 - m0) / (beats[m1] - beats[m0]), beats, off, E, drops, at,
    get(t) { const b = at(t) - off, i = Math.floor(b), f = b - i, g = (k) => E[cl(k + off, 0, E.length - 1)], e = g(i) * (1 - f) + g(i + 1) * f; let since = 99, till = 99; for (const d of drops) { const k = b - (d - off); if (k >= 0) since = Math.min(since, k); else till = Math.min(till, -k); } return { b: b + 64, e, since, till, build: till < 8 ? sst(8, 0, till) : 0, dark: till < 1 ? 1 : 0, hype: Math.exp(-Math.max(0, since - 12) / 6) * (since < 90 ? 1 : 0) }; } };
}
