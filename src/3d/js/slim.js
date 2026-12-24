// Прореживание сетки: ребро схлопывается, только если форма, складки, пряди и границы цвета от этого не меняются
import { drive } from './slice.js';
import * as pack from './pack.js';
import { Hash } from './pack.js';
export const slim = (...a) => drive(slimG(...a));
export function* slimG(m, levels, lim) {
  if (!m.key) return yield* slimAll(m, levels, lim); const key = 's' + new Hash().text(m.key + JSON.stringify(levels) + lim).key, was = pack.get(key); if (was) return was;
  if (m.raw) { console.warn('3D: формы изменились, перепеки pack/shapes.bin'); const f = yield* m.full(); m = { ...f, K: m.K.length ? m.K : new Uint8Array(f.P.length / 3 * 4) }; }
  const o = yield* slimAll(m, levels, lim); pack.put(key, o); pack.put(m.key, { raw: 1, P: new Float32Array(0), N: new Float32Array(0), K: new Uint8Array(0), X: [] }); return o;
}
function* slimAll(m, levels, lim) {
  const P = Float64Array.from(m.P), N = m.N, K = m.K, n = P.length / 3; let X = Uint32Array.from(m.X), out = []; const Q = new Float64Array(n * 11), dead = new Uint8Array(n), hot = new Uint32Array(n); let run = 0;
  const pl = (a, b, c, o) => { const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2]; o[0] = uy * vz - uz * vy; o[1] = uz * vx - ux * vz; o[2] = ux * vy - uy * vx; const l = Math.hypot(o[0], o[1], o[2]) || 1e-12; o[0] /= l; o[1] /= l; o[2] /= l; o[3] = l; return o; }, T = [0, 0, 0, 0], T2 = [0, 0, 0, 0];
  for (let i = 0; i < X.length; i += 3) { if (i % 6000 === 5997) yield; pl(X[i], X[i + 1], X[i + 2], T); const [a, b, c, w] = T, d = -(a * P[X[i] * 3] + b * P[X[i] * 3 + 1] + c * P[X[i] * 3 + 2]); for (let j = 0; j < 3; j++) { const q = X[i + j] * 11; Q[q] += a * a * w; Q[q + 1] += a * b * w; Q[q + 2] += a * c * w; Q[q + 3] += a * d * w; Q[q + 4] += b * b * w; Q[q + 5] += b * c * w; Q[q + 6] += b * d * w; Q[q + 7] += c * c * w; Q[q + 8] += c * d * w; Q[q + 9] += d * d * w; Q[q + 10] += w; } }
  const err = (u, v) => { const a = u * 11, b = v * 11, x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], g = i => Q[a + i] + Q[b + i]; return Math.sqrt(Math.max(0, (g(0) * x * x + 2 * g(1) * x * y + 2 * g(2) * x * z + 2 * g(3) * x + g(4) * y * y + 2 * g(5) * y * z + 2 * g(6) * y + g(7) * z * z + 2 * g(8) * z + g(9)) / (g(10) || 1))); };
  const pure = v => { for (let i = 0; i < 4; i++) { const k = K[v * 4 + i]; if (k > 8 && k < 247) return false; } return true; }, dk = (u, v) => Math.max(Math.abs(K[u * 4] - K[v * 4]), Math.abs(K[u * 4 + 1] - K[v * 4 + 1]), Math.abs(K[u * 4 + 2] - K[v * 4 + 2]), Math.abs(K[u * 4 + 3] - K[v * 4 + 3]));
  const st = new Uint32Array(n + 1), mark = new Uint32Array(n); let mk = 0;
  for (const [E, bend, keep] of levels) {
    for (let pass = 0; pass < 24; pass++) { const t = E * Math.min(1, .25 + pass * .15); run++; st.fill(0); for (const v of X) st[v + 1]++; for (let i = 0; i < n; i++) st[i + 1] += st[i]; const A = new Uint32Array(X.length), at = st.slice(0, n); for (let i = 0; i < X.length; i++) A[at[X[i]]++] = i / 3 | 0;
      let cut = 0; for (let i = 0; i < X.length; i++) { if (i % 1500 === 1499) yield; const u = X[i], v = X[i % 3 === 2 ? i - 2 : i + 1]; for (const [a, b] of [[u, v], [v, u]]) { if (hot[a] === run || hot[b] === run) continue;
        const nd = N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2], L = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); if (nd < bend || err(a, b) + (1 - nd) * L * .35 > t) continue; if (keep && !(pure(a) && dk(a, b) < 9) && (keep > 1 || dk(a, b) > 50)) continue;
        // общих соседей ровно два, треугольники не выворачиваются и не вытягиваются
        mk++; for (let j = st[b]; j < st[b + 1]; j++) for (let q = 0; q < 3; q++) mark[X[A[j] * 3 + q]] = mk; let sh = 0, ok = true; mk++; for (let j = st[a]; j < st[a + 1] && ok; j++) for (let q = 0; q < 3; q++) { const w = X[A[j] * 3 + q]; if (w === a || w === b) continue; if (mark[w] === mk - 1) { sh++; mark[w] = mk; } if (hot[w] === run) ok = false; } if (!ok || sh !== 2) continue;
        for (let j = st[a]; j < st[a + 1] && ok; j++) { const f = A[j] * 3; if (X[f] === b || X[f + 1] === b || X[f + 2] === b) continue; const w = [X[f], X[f + 1], X[f + 2]]; pl(w[0], w[1], w[2], T); const r = w.map(x => x === a ? b : x); pl(r[0], r[1], r[2], T2); if (T[0] * T2[0] + T[1] * T2[1] + T[2] * T2[2] < .55 || T2[3] < 1e-8) { ok = false; break; }
          let mx = 0, s = 0; for (let q = 0; q < 3; q++) { const c = r[q], d = r[(q + 1) % 3], l = Math.hypot(P[c * 3] - P[d * 3], P[c * 3 + 1] - P[d * 3 + 1], P[c * 3 + 2] - P[d * 3 + 2]); mx = Math.max(mx, l); s = T2[0] * N[c * 3] + T2[1] * N[c * 3 + 1] + T2[2] * N[c * 3 + 2]; if (s < .25) ok = false; } if (mx > lim(P[b * 3], P[b * 3 + 1], P[b * 3 + 2]) * (E / levels[0][0]) ** .5 || T2[3] / (mx * mx) < .12) ok = false; }
        if (!ok) continue; for (let j = st[a]; j < st[a + 1]; j++) { const f = A[j] * 3; for (let q = 0; q < 3; q++) { hot[X[f + q]] = run; } } for (let j = st[a]; j < st[a + 1]; j++) { const f = A[j] * 3; for (let q = 0; q < 3; q++) if (X[f + q] === a) X[f + q] = b; } for (let q = 0; q < 11; q++) Q[b * 11 + q] += Q[a * 11 + q]; dead[a] = 1; hot[a] = hot[b] = run; cut++; break; } }
      yield; const Y = []; for (let i = 0; i < X.length; i += 3) if (X[i] !== X[i + 1] && X[i + 1] !== X[i + 2] && X[i] !== X[i + 2]) Y.push(X[i], X[i + 1], X[i + 2]); X = Uint32Array.from(Y); if (!cut || pass > 6 && cut < 12) break; }
    yield; const map = new Int32Array(n).fill(-1), o = { P: [], N: [], K: [], X: [] }; for (const v of X) { if (map[v] < 0) { map[v] = o.P.length / 3; for (let q = 0; q < 3; q++) { o.P.push(P[v * 3 + q]); o.N.push(N[v * 3 + q]); } for (let q = 0; q < 4; q++) o.K.push(K[v * 4 + q]); } o.X.push(map[v]); } out.push(o); }
  return out;
}
