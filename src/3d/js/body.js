// Люди: тело вылеплено как единая гладкая форма (поле расстояний), потом снята сетка. Поза собирается в шейдере.
import { drive } from './slice.js';
import * as pack from './pack.js';
import { Hash } from './pack.js';
import * as THREE from './lib/three.module.js';
import { slim, slimG } from './slim.js';
const { sqrt, abs, max, min, hypot, sin, cos, atan2 } = Math, cl = (x, a = 0, b = 1) => min(b, max(a, x));
const sm = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25; };
const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => { x -= cx; y -= cy; z -= cz; const a = hypot(x / rx, y / ry, z / rz), b = hypot(x / rx / rx, y / ry / ry, z / rz / rz); return b < 1e-6 ? -min(rx, ry, rz) : a * (a - 1) / b; };
const cap = (x, y, z, ax, ay, az, bx, by, bz, ra, rb) => { const ux = bx - ax, uy = by - ay, uz = bz - az, px = x - ax, py = y - ay, pz = z - az, h = cl((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz)); return hypot(px - ux * h, py - uy * h, pz - uz * h) - ra + (ra - rb) * h; };
// сложения: f — женская фигура, sl — конец рукава, hair, hood, skirt
export const KIND = [{ f: 0, sl: .35, hair: 'short', w: 1 }, { f: 1, sl: .27, hair: 'long', w: 1 }, { f: 0, sl: .69, hair: 'cap', hood: 1, w: 1.12 }, { f: 1, sl: .0, hair: 'tail', skirt: 1, w: 1 }, { f: 1, sl: .69, hair: 'bun', hood: 1, w: 1.05 }, { f: 0, sl: .33, hair: 'curl', w: 1.02 }];
const D = [0, 0, 0, 0, 0]; // кожа, волосы, верх, низ, обувь
export function field(x, y, z, v, part) {
  x = abs(x); const f = v.f, w = v.w; let sk = 9, ha = 9, to = 9, bo = 9, sh = 9;
  if (part !== 'head') {
    // ноги и таз
    let leg = sm(cap(x, y, z, .086, .90, 0, .096, .49, .012, .090 + f * .004, .061), cap(x, y, z, .096, .49, .012, .103, .10, -.012, .055, .040), .05); leg = sm(leg, ell(x, y, z, .099, .36, -.024, .047, .11, .048), .05);
    const pel = sm(ell(x, y, z, 0, .95, -.004, .150 + f * .014, .12, .102), ell(x, y, z, .070, .925, -.050, .085, .085, .078), .06), low = sm(leg, pel, .06);
    if (v.skirt) { sk = leg; const t = cl((1.08 - y) / .56), a = atan2(z, x + 1e-5), r = hypot(x, z * 1.22); bo = max(r - (.128 + .15 * t * (1.6 - .6 * t)) - sin(a * 11) * .013 * t * t, .52 - y, y - 1.08) * .8; bo = sm(bo, max(pel - .012, .80 - y, y - 1.08), .03); }
    else { const fold = sin(y * 78 + z * 30 + sin(x * 60)) * .0022 * (cl((.62 - y) * 9) * cl((y - .1) * 14) + .4); bo = max(low - .010 - .010 * cl((.5 - y) * 3) - fold, y - 1.03, .075 - y); sk = max(low, .09 - y); }
    // обувь с подошвой
    sh = sm(ell(x, y, z, .113, .052, .035, .049, .052, .138), cap(x, y, z, .104, .075, -.04, .103, .115, -.022, .050, .050), .03); const sole = max(ell(x, y, z, .114, .018, .033, .057, .05, .150), abs(y - .014) - .014); sh = min(max(sh, -y + .012), sole);
    // торс
    let tr = sm(ell(x, y, z, 0, 1.09, 0, (.132 - f * .018) * w, .18, .094 * w), ell(x, y, z, 0, 1.27, -.004, (.157 - f * .014) * w, .19, .112 * w), .08); tr = sm(tr, pel, .08);
    tr = sm(tr, f ? ell(x, y, z, .066, 1.288, .080, .060, .058, .054) : ell(x, y, z, .068, 1.325, .062, .082, .062, .048), .045);
    tr = sm(tr, cap(x, y, z, 0, 1.425, -.012, .158 - f * .012, 1.427, -.012, .074, .064 - f * .006), .06); tr = sm(tr, cap(x, y, z, 0, 1.505, -.022, .11, 1.450, -.016, .042, .036), .05);
    const sx = f * -.006; let arm = sm(cap(x, y, z, .165 + sx, 1.43, -.01, .455, 1.43, -.01, .054 - f * .007, .041 - f * .005), cap(x, y, z, .455, 1.43, -.01, .722, 1.43, -.003, .040 - f * .005, .0265 - f * .002), .03); arm = sm(arm, ell(x, y, z, .54, 1.432, -.008, .095, .043 - f * .006, .042 - f * .006), .03); arm = sm(arm, ell(x, y, z, .31, 1.445, -.008, .09, .050 - f * .010, .047 - f * .008), .03);
    const neck = cap(x, y, z, 0, 1.44, -.016, 0, 1.575, .004, .055 - f * .009, .050 - f * .008); let skin = sm(sm(tr, arm, .05), neck, .04); sk = min(sk, max(skin, (v.skirt ? .8 : .97) - y));
    if (part === 'body') sk = max(sk, y - 1.525);
    // верх: ткань толще тела, у низа и рукава есть край
    const loose = v.hood ? .020 : f ? .009 : .014, wr = sin(y * 52 + x * 38 + sin(z * 31 + y * 9) * 1.4) * .0030 * (v.hood ? 1.5 : 1); let t2 = sm(tr - loose - wr - (f ? 0 : .010 * cl((1.12 - y) * 5)), neck - .004, .03), hem = v.hood ? .885 : v.skirt ? 1.05 : f ? 1.0 : .86;
    t2 = max(t2, hem - y, y - (v.skirt ? 1.40 - x * .1 : 1.492 - .34 * max(0, z - .02) + x * .1)); if (v.sl) { const sl = max(sm(arm - .0085, cap(x, y, z, .15, 1.426, -.01, .40, 1.423, -.01, .070 - f * .008, .058 - f * .008), .02) - (v.hood ? .006 + sin(x * 95 + z * 40) * .0035 * cl((x - .42) * 7) : .002) - wr * .5, x - v.sl, .1 - x); t2 = sm(t2, sl, .035); }
    if (v.hood) { t2 = min(t2, sm(max(ell(x, y, z, 0, 1.485, -.075, .118, .070, .078), -ell(x, y, z, 0, 1.525, -.045, .085, .055, .070)), t2, .03)); t2 = sm(t2, max(ell(x, y, z, 0, 1.03, .095, .105, .055, .035), .97 - y), .02); }
    to = t2;
  }
  if (part !== 'body') { // голова
    let h = sm(ell(x, y, z, 0, 1.670, -.010, .0765 - f * .003, .090, .094), ell(x, y, z, 0, 1.612, .022, .058 - f * .003, .076, .066), .04); h = sm(h, ell(x, y, z, 0, 1.549, .064, .023 - f * .004, .019, .020), .035); h = sm(h, cap(x, y, z, .030, 1.660, .076, 0, 1.655, .084, .011, .010), .02);
    h = max(h, -(ell(x, y, z, .031, 1.640, .098, .018, .011, .014)) * .8 - .0005) ; h = min(h, ell(x, y, z, .031, 1.640, .073, .013, .011, .012)); h = sm(h, cap(x, y, z, 0, 1.645, .084, 0, 1.606, .101, .006, .0105), .014); h = sm(h, ell(x, y, z, .009, 1.602, .092, .009, .006, .008), .008); h = sm(h, ell(x, y, z, 0, 1.579, .081, .022, .0055, .010), .009); h = sm(h, ell(x, y, z, 0, 1.570, .079, .018, .0055, .009), .008); h = sm(h, ell(x, y, z, .044, 1.612, .055, .022, .022, .022), .03); h = sm(h, max(ell(x, y, z, .078, 1.632, -.006, .010, .030, .019), -ell(x, y, z, .088, 1.634, .000, .007, .019, .011)), .012);
    sk = min(sk, sm(h, cap(x, y, z, 0, 1.44, -.016, 0, 1.575, .004, .055 - f * .009, .050 - f * .008), .03)); if (part === 'head') sk = max(sk, 1.485 - y);
    const st = (sin(atan2(x, -z) * 46 + y * 22) + .7 * sin(x * 230 + y * 34 + z * 40)) * .0011, line = z - .028 - (y - 1.690) * 1.05 - x * -.25; // линия роста волос
    if (v.hair === 'short' || v.hair === 'cap') { ha = max(ell(x, y, z, 0, 1.684, -.016, .0835, .092, .101) - st * 1.6 - .006 * cl((y - 1.70) * 14), line * .7, 1.585 + z * .35 - y); ha = max(ha, .010 + -hypot(x - .080, (y - 1.632) * .75, z + .004) + .014); }
    if (v.hair === 'curl') { const n = sin(x * 118) * sin(y * 112 + 1) * sin(z * 121); ha = max(ell(x, y, z, 0, 1.712, -.022, .118, .112, .122) + n * .011, line * .75 - .012, 1.58 - y) * .8; }
    if (f) { ha = max(ell(x, y, z, 0, 1.684, -.016, .0860, .092, .1025) - st * 2, line * .75 - .006, 1.56 + z * .5 - y);
      if (v.hair === 'long') { let b = ell(x, y, z, 0, 1.46, -.082, .100, .245, .040); b = sm(b, cap(x, y, z, .074, 1.690, -.008, .094, 1.400, .030, .022, .013), .04); ha = sm(ha, b - st * 1.5, .04); }
      if (v.hair === 'tail') ha = min(ha, sm(ell(x, y, z, 0, 1.722, -.112, .022, .022, .018), cap(x, y, z, 0, 1.72, -.125, 0, 1.47, -.150, .034, .012) - st * 1.4, .02)); if (v.hair === 'bun') ha = min(ha, ell(x, y, z, 0, 1.775, -.050, .046, .042, .046) - st * 1.6); }
    if (v.hair === 'cap') { const c = max(ell(x, y, z, 0, 1.700, -.012, .0905, .092, .108), 1.683 - y + z * .10), br = max(ell(x, y, z, 0, 1.694 - x * x * 3.2, .105, .074, .010, .078), .05 - z); to = min(to, c, br); }
  }
  D[0] = sk; D[1] = ha; D[2] = to; D[3] = bo; D[4] = sh; return min(sk, ha, to, bo, sh);
}
// кисть: ладонь, четыре пальца, большой
const FG = [[.030, .072, .0088], [.0105, .080, .0091], [-.0100, .075, .0087], [-.0290, .058, .0077]];
export function hand(x, y, z) { y -= 1.43; let d = ell(x, y, z, .772, 0, 0, .056, .0165, .043); d = sm(d, cap(x, y, z, .705, 0, -.002, .752, 0, 0, .0205, .024), .022); for (const [q, l, r] of FG) d = sm(d, cap(x, y, z, .805, .002, q, .815 + l, -.004, q * 1.22, r, r * .82), .010); d = sm(d, sm(cap(x, y, z, .745, -.004, .026, .787, -.012, .058, .0145, .0115), cap(x, y, z, .787, -.012, .058, .822, -.016, .070, .0112, .0092), .006), .014); D[0] = max(d, .700 - x); D[1] = D[2] = D[3] = D[4] = 9; return D[0]; }
// снятие сетки: ячейки вокруг поверхности, вершины дотягиваются до самой поверхности, нормали из поля
export const nets = (...a) => drive(netsG(...a));
// ключ формы: коробка, шаг сетки и сама форма, спрошенная в двухстах точках
const shapeKey = (F, a, b, c) => { const h = new Hash().text([a, b, c].join()); let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 200; i++) { D.fill(9); h.int(Math.round(F(a[0] + r() * (b[0] - a[0]), a[1] + r() * (b[1] - a[1]), a[2] + r() * (b[2] - a[2])) * 1e5)); for (let q = 0; q < 5; q++) h.int(Math.round(D[q] * 1e4)); } return 'n' + h.key; };
export function* netsG(F, a, b, c) {
  const key = shapeKey(F, a, b, c), was = pack.get(key); if (was) { was.key = key; if (was.raw) was.full = () => netsAll(F, a, b, c); return was; }
  const m = yield* netsAll(F, a, b, c); m.key = key; pack.put(key, { P: m.P, N: m.N, K: m.K.slice(), X: m.X }); return m;
}
function* netsAll(F, [x0, y0, z0], [x1, y1, z1], c) {
  const nx = Math.ceil((x1 - x0) / c) + 1, ny = Math.ceil((y1 - y0) / c) + 1, nz = Math.ceil((z1 - z0) / c) + 1, V = new Float32Array(nx * ny * nz).fill(1), B = 4, id = (i, j, k) => i + nx * (j + ny * k);
  for (let K = 0; K < nz; K += B, yield) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx; I += B) { const d = F(x0 + (I + 1.5) * c, y0 + (J + 1.5) * c, z0 + (K + 1.5) * c), far = abs(d) > c * B * 1.7 + .02; for (let k = K; k < min(nz, K + B); k++) for (let j = J; j < min(ny, J + B); j++) for (let i = I; i < min(nx, I + B); i++) V[id(i, j, k)] = far ? d : F(x0 + i * c, y0 + j * c, z0 + k * c); }
  const at = new Int32Array(V.length).fill(-1), P = [], X = [];
  for (let k = 0; k < nz - 1; k++, yield) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { let s = 0, m = 0, a = 0, b = 0, q = 0; const v = []; for (let e = 0; e < 8; e++) { v[e] = V[id(i + (e & 1), j + (e >> 1 & 1), k + (e >> 2))]; if (v[e] < 0) s |= 1 << e; } if (!s || s === 255) continue; for (const [e, g] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) if (v[e] < 0 !== v[g] < 0) { const t = v[e] / (v[e] - v[g]); a += (e & 1) + ((g & 1) - (e & 1)) * t; b += (e >> 1 & 1) + ((g >> 1 & 1) - (e >> 1 & 1)) * t; q += (e >> 2) + ((g >> 2) - (e >> 2)) * t; m++; } at[id(i, j, k)] = P.length / 3; P.push(x0 + (i + a / m) * c, y0 + (j + b / m) * c, z0 + (k + q / m) * c); }
  const quad = (a, b, c2, d, f) => { if (a < 0 || b < 0 || c2 < 0 || d < 0) return; f ? X.push(a, b, c2, a, c2, d) : X.push(a, c2, b, a, d, c2); };
  for (let k = 1; k < nz - 1; k++, yield) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const n = V[id(i, j, k)] < 0; if (n !== V[id(i + 1, j, k)] < 0) quad(at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], at[id(i, j, k)], at[id(i, j - 1, k)], n); if (n !== V[id(i, j + 1, k)] < 0) quad(at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], at[id(i, j, k)], at[id(i, j, k - 1)], n); if (n !== V[id(i, j, k + 1)] < 0) quad(at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], at[id(i, j, k)], at[id(i - 1, j, k)], n); }
  const m = yield* finishG(F, P, X, 2, c); for (let i = 0; i < P.length; i++) P[i] = Math.fround(P[i]); return m;
}
const finish = (...a) => drive(finishG(...a));
function* finishG(F, P, X, it, c) {
  const n = P.length / 3, N = new Float32Array(P.length), K = new Uint8Array(n * 4), h = .0018, g = [0, 0, 0];
  for (let i = 0; i < n; i++) { if (i % 400 === 399) yield; let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; const gr = () => { g[0] = F(x + h, y, z) - F(x - h, y, z); g[1] = F(x, y + h, z) - F(x, y - h, z); g[2] = F(x, y, z + h) - F(x, y, z - h); const l = hypot(...g) || 1; g[0] /= l; g[1] /= l; g[2] /= l; }; for (let q = 0; q < it; q++) { gr(); const d = cl(F(x, y, z), -c * .6, c * .6); x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; } gr(); P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; N.set(g, i * 3); F(x, y, z); for (let m = 1; m < 5; m++) { let o = 9; for (let q = 0; q < 5; q++) if (q !== m) o = min(o, D[q]); K[i * 4 + m - 1] = 255 * cl(.5 + (o - D[m]) / .024 * (c > .03 ? .5 : 1)); } }
  return { P, N, K, X };
}
// кольца вокруг костей, посаженные на то же тело. hi: вдвое гуще и с отдельными пальцами
function rings(F, hi) {
  const P = [], X = []; const dens = cs => { if (!hi) return cs; const o = []; cs.forEach((c, i) => { o.push(c); const n = cs[i + 1]; if (n) o.push([c[0].map((v, k) => (v + n[0][k]) / 2), (c[1] + n[1]) / 2, (c[2] + n[2]) / 2]); }); return o; };
  const tube = (cs, seg, dir) => { const s0 = P.length / 3; for (const [c, rx, rz] of cs) for (let i = 0; i < seg; i++) { const a = i / seg * 6.28318, u = cos(a), w = sin(a); dir ? P.push(c[0], c[1] + u * rx, c[2] + w * rz) : P.push(c[0] + u * rx, c[1], c[2] + w * rz); } for (let r = 0; r < cs.length - 1; r++) for (let i = 0; i < seg; i++) { const a = s0 + r * seg + i, b = s0 + r * seg + (i + 1) % seg; X.push(a, b, b + seg, a, b + seg, a + seg); } for (const [r, f] of [[0, 1], [cs.length - 1, 0]]) for (let i = 1; i < seg - 1; i++) { const o = s0 + r * seg; (f ^ 1) ? X.push(o, o + i, o + i + 1) : X.push(o, o + i + 1, o + i); } };
  const k = hi ? 2 : 1; tube(dens([[[0, 1.80, -.01], .03, .04], [[0, 1.74, -.01], .07, .08], [[0, 1.64, 0], .08, .09], [[0, 1.56, .01], .05, .06]]), 6 * k, 0); tube(dens([[[0, 1.50, -.01], .06, .06], [[0, 1.42, -.01], .19, .08], [[0, 1.27, 0], .15, .11], [[0, 1.08, 0], .13, .09], [[0, .90, 0], .16, .11]]), 7 * k, 0);
  for (const s of [1, -1]) { const t = (cs, seg, d) => { if (s < 0) { const n0 = P.length / 3, x0 = X.length; tube(cs, seg, d); for (let i = n0; i < P.length / 3; i++) P[i * 3] *= -1; for (let i = x0; i < X.length; i += 3) [X[i + 1], X[i + 2]] = [X[i + 2], X[i + 1]]; } else tube(cs, seg, d); };
    const arm = [[[.15, 1.43, -.01], .05, .05], [[.30, 1.43, -.01], .05, .05], [[.45, 1.43, -.01], .04, .04], [[.60, 1.43, -.01], .035, .035], [[.72, 1.43, 0], .026, .026]]; if (hi) { t(dens(arm), 7, 1); t([[[.725, 1.43, 0], .024, .024], [[.755, 1.43, 0], .018, .034], [[.79, 1.43, 0], .016, .040], [[.815, 1.43, 0], .012, .040]], 8, 1); for (const [q, l, r] of FG) t([[[.808, 1.431, q], r, r], [[.832, 1.430, q * 1.05], r, r], [[.850, 1.429, q * 1.12], r, r], [[.815 + l, 1.427, q * 1.22], r * .8, r * .8]], 4, 1); t([[[.748, 1.426, .028], .014, .014], [[.787, 1.418, .058], .012, .012], [[.824, 1.414, .070], .009, .009]], 4, 1); } else t([...arm, [[.80, 1.43, 0], .014, .042], [[.88, 1.43, 0], .008, .03]], 4, 1);
    t(dens([[[.09, .92, 0], .08, .08], [[.095, .50, .01], .06, .06], [[.103, .11, -.01], .045, .045], [[.112, .02, .03], .045, .12]]), 4 * k - (hi ? 1 : 0), 0); }
  return finish((x, y, z) => abs(x) > .73 ? hand(abs(x), y, z) : F(x, y, z), P, X, 2, hi ? .028 : .05);
}
const join = (...l) => { const g = new THREE.BufferGeometry(), P = [], N = [], K = [], X = []; for (const m of l) { const o = P.length / 3; for (const v of m.P) P.push(v); for (const v of m.N) N.push(v); for (const v of m.K) K.push(v); for (const v of m.X) X.push(v + o); } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aK', new THREE.Uint8BufferAttribute(K, 4, true)); g.setIndex(X); return g; };
const mir = m => { const P = m.P.slice(), N = m.N.slice(), X = m.X.slice(); for (let i = 0; i < P.length; i += 3) { P[i] *= -1; N[i] *= -1; } for (let i = 0; i < X.length; i += 3) [X[i + 1], X[i + 2]] = [X[i + 2], X[i + 1]]; return { P, N, K: m.K, X }; };
let HD; const LV = [[.0013, .72, 1], [.0032, .42, 1], [.0070, .0, 0], [.0150, -.4, 0]], bodyL = (x, y) => abs(x) > .36 && abs(x) < .58 || abs(x) > .10 && abs(x) < .24 && y > 1.24 || y > .40 && y < .58 ? .042 : .075, headL = () => .045, handL = () => .0135, cache = {};
export const person = (k, lod) => drive(personG(k, lod));
export function* personG(k, lod) {
  if (lod > 3) return join(rings((x, y, z) => field(x, y, z, KIND[k]), false)); HD ||= yield* slimG(yield* netsG(hand, [.69, 1.385, -.055], [.915, 1.465, .095], .0072), LV.map(([e, b]) => [e * .6, b, 0]), handL);
  const v = KIND[k], F = p => (x, y, z) => field(x, y, z, v, p), c = cache[k] ||= [yield* slimG(yield* netsG(F('body'), [-.76, -.03, -.24], [.76, 1.55, .30], .023), LV, bodyL), yield* slimG(yield* netsG(F('head'), [-.15, 1.26, -.21], [.15, 1.86, .21], .0105), LV.map(([e, b, c], i) => [e * .5, [.8, .66, .45, .1][i], i < 2 ? c : 0]), headL)];
  yield; const h = HD[lod]; return join(c[0][lod], c[1][lod], h, mir(h));
}
