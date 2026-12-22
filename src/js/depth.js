// Glow для ПК — depth.js (1.36): глубина обложки без нейросети. Картинка делится на пятна близкого
// цвета; пятна, которые тянутся вдоль краёв, — фон, то, что собрано в середине, — передний план.

/** RGBA N×N → Float32Array N×N, 0 — фон, 1 — ближе всего. */
export function depthMap(px, N, K = 6) {
  const n = N * N;
  const f = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255;
    // Яркость и две цветовые оси, плюс слабый вес места: пятна получаются цельными.
    f[i * 5] = 0.3 * r + 0.59 * g + 0.11 * b;
    f[i * 5 + 1] = (r - g) * 0.9;
    f[i * 5 + 2] = (0.5 * (r + g) - b) * 0.9;
    f[i * 5 + 3] = ((i % N) / N - 0.5) * 0.45;
    f[i * 5 + 4] = (Math.floor(i / N) / N - 0.5) * 0.45;
  }
  // Центры: первый — угол, дальше — самая непохожая точка (без случайности, результат всегда один).
  const d2 = (i, c, k) => { let s = 0; for (let q = 0; q < 5; q++) { const v = f[i * 5 + q] - c[k * 5 + q]; s += v * v; } return s; };
  const c = new Float32Array(K * 5);
  for (let q = 0; q < 5; q++) c[q] = f[q];
  const near = new Float32Array(n).fill(1e9);
  for (let k = 1; k < K; k++) {
    let best = 0, bd = -1;
    for (let i = 0; i < n; i += 3) { near[i] = Math.min(near[i], d2(i, c, k - 1)); if (near[i] > bd) { bd = near[i]; best = i; } }
    for (let q = 0; q < 5; q++) c[k * 5 + q] = f[best * 5 + q];
  }
  const lab = new Uint8Array(n);
  for (let it = 0; it < 8; it++) {
    const sum = new Float32Array(K * 5), cnt = new Float32Array(K);
    for (let i = 0; i < n; i++) {
      let b = 0, bd = 1e9;
      for (let k = 0; k < K; k++) { const d = d2(i, c, k); if (d < bd) { bd = d; b = k; } }
      lab[i] = b; cnt[b]++;
      for (let q = 0; q < 5; q++) sum[b * 5 + q] += f[i * 5 + q];
    }
    for (let k = 0; k < K; k++) if (cnt[k]) for (let q = 0; q < 5; q++) c[k * 5 + q] = sum[k * 5 + q] / cnt[k];
  }
  // Плавный переход цвета (градиент) — одно пятно, а не ступеньки: соседей без резкой границы склеиваем.
  const step = new Float32Array(K * K), met = new Float32Array(K * K);
  const jump = (i, j, k) => {
    // Разница поперёк границы на расстоянии трёх точек: у градиента она мала, у контура — велика.
    const a = i - k, b = j + k;
    if (a < 0 || b >= n) return -1;
    return Math.abs(f[a * 5] - f[b * 5]) + Math.abs(f[a * 5 + 1] - f[b * 5 + 1]) + Math.abs(f[a * 5 + 2] - f[b * 5 + 2]);
  };
  for (let i = 0; i < n; i++) for (const k of [1, N]) {
    const j = i + k;
    if (j >= n || (k === 1 && j % N === 0) || lab[i] === lab[j]) continue;
    const v = jump(i, j, k);
    if (v < 0) continue;
    const q = Math.min(lab[i], lab[j]) * K + Math.max(lab[i], lab[j]);
    step[q] += v; met[q]++;
  }
  const root = Array.from({ length: K }, (_, k) => k);
  const top = (k) => (root[k] === k ? k : top(root[k]));
  for (let q = 0; q < K * K; q++) if (met[q] > N * 0.08 && step[q] / met[q] < 0.075) root[top(q % K)] = top((q / K) | 0);
  for (let i = 0; i < n; i++) lab[i] = top(lab[i]);
  // Доля края рамки у пятна и его удалённость от середины.
  const cnt = new Float32Array(K), edge = new Float32Array(K), far = new Float32Array(K);
  const m = Math.max(1, Math.round(N * 0.05));
  let edges = 0;
  for (let i = 0; i < n; i++) {
    const x = i % N, y = (i / N) | 0, k = lab[i];
    cnt[k]++;
    far[k] += Math.hypot(x / N - 0.5, y / N - 0.52);
    if (x < m || y < m || x >= N - m || y >= N - m) { edge[k]++; edges++; }
  }
  const z = new Float32Array(K);
  for (let k = 0; k < K; k++) {
    if (!cnt[k]) continue;
    const share = edge[k] / edges, own = edge[k] / cnt[k];
    z[k] = 1.1 - 1.6 * Math.min(0.6, share) - 1.2 * Math.min(0.5, own) - 0.9 * (far[k] / cnt[k]);
  }
  let d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i % N) / N - 0.5, y = ((i / N) | 0) / N - 0.52;
    d[i] = z[lab[i]] + 0.22 * (1 - Math.min(1, Math.hypot(x, y) * 1.6));
  }
  // Сглаживание, которое не перетекает через границы цвета (фильтр по самой картинке).
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = f[i * 5];
  d = guided(g, d, N, Math.max(2, Math.round(N * 0.05)), 0.002);
  let lo = Infinity, hi = -Infinity;
  for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo;
  if (span < 1e-4) return d.fill(0.5);
  for (let i = 0; i < n; i++) d[i] = (d[i] - lo) / span;
  return d;
}

/**
 * 1.39.1: мягкий объём. Чёткая карта глубины рвала картинку по контуру фигур, поэтому глубина
 * размывается до пологого холма, а его крутизна ограничена: линии рисунка почти не гнутся.
 * Возвращает 0…1, середина — 0,5; на ширину обложки высота меняется не быстрее `steep`.
 */
export function softRelief(d, N, steep = 2.4) {
  let b = d;
  for (let k = 0; k < 3; k++) b = box(b, N, Math.max(2, Math.round(N * 0.09)));
  let lo = Infinity, hi = -Infinity, g = 1e-6;
  for (const v of b) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let y = 0; y < N - 1; y++) for (let x = 0; x < N - 1; x++) {
    const i = y * N + x;
    g = Math.max(g, Math.hypot(b[i + 1] - b[i], b[i + N] - b[i]) * N);
  }
  const k = Math.min(steep / g, 1 / Math.max(1e-6, hi - lo)), mid = (lo + hi) / 2;
  return b.map((v) => 0.5 + (v - mid) * k);
}

function box(a, N, r) {
  const t = new Float32Array(N * N), o = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0, c = 0;
    for (let k = -r; k <= r; k++) { const q = x + k; if (q >= 0 && q < N) { s += a[y * N + q]; c++; } }
    t[y * N + x] = s / c;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0, c = 0;
    for (let k = -r; k <= r; k++) { const q = y + k; if (q >= 0 && q < N) { s += t[q * N + x]; c++; } }
    o[y * N + x] = s / c;
  }
  return o;
}

function guided(I, p, N, r, eps) {
  const mul = (a, b) => a.map((v, i) => v * b[i]);
  const mI = box(I, N, r), mp = box(p, N, r), cII = box(mul(I, I), N, r), cIp = box(mul(I, p), N, r);
  const a = new Float32Array(N * N), b = new Float32Array(N * N);
  for (let i = 0; i < a.length; i++) { a[i] = (cIp[i] - mI[i] * mp[i]) / (cII[i] - mI[i] * mI[i] + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const ma = box(a, N, r), mb = box(b, N, r);
  return I.map((v, i) => ma[i] * v + mb[i]);
}
