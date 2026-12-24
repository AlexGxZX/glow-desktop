// Геометрия: тела вращения и призмы с настоящими фасками и точными нормалями.
// Единица сцены = 10 см.
import * as THREE from './lib/three.module.js';

// Ломаная [x, y, радиус скругления] -> точки с нормалями. Внешняя сторона справа по ходу.
export function profile(pts, seg = 6, closed = false) {
  const out = [], n = pts.length;
  const nrm = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[i - 1] || (closed && pts[n - 1]), b = pts[i + 1] || (closed && pts[0]);
    if (!a) { const m = nrm(p, b); out.push([p[0], p[1], m[0], m[1]]); continue; }
    if (!b) { const m = nrm(a, p); out.push([p[0], p[1], m[0], m[1]]); continue; }
    const n1 = nrm(a, p), n2 = nrm(p, b), r = p[2] || 0;
    if (!r) { out.push([p[0], p[1], n1[0], n1[1]], [p[0], p[1], n2[0], n2[1]]); continue; }
    const d1 = [-n1[1], n1[0]], d2 = [-n2[1], n2[0]];
    const cr = d1[0] * d2[1] - d1[1] * d2[0], ang = Math.atan2(cr, d1[0] * d2[0] + d1[1] * d2[1]);
    const t = Math.min(r * Math.tan(Math.abs(ang) / 2), Math.hypot(p[0] - a[0], p[1] - a[1]) * .499, Math.hypot(b[0] - p[0], b[1] - p[1]) * .499);
    const rr = t / Math.tan(Math.abs(ang) / 2), s = Math.sign(ang);
    const c = [p[0] - d1[0] * t - s * n1[0] * rr, p[1] - d1[1] * t - s * n1[1] * rr];
    for (let k = 0; k <= seg; k++) {
      const f = ang * k / seg, cs = Math.cos(f), sn = Math.sin(f);
      const nx = n1[0] * cs - n1[1] * sn, ny = n1[0] * sn + n1[1] * cs;
      out.push([c[0] + s * nx * rr, c[1] + s * ny * rr, nx, ny]);
    }
  }
  if (closed) out.push(out[0].slice());
  return out;
}

class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  v(x, y, z, nx, ny, nz, u, v) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); return this.p.length / 3 - 1; }
  tri(a, b, c) { // порядок вершин выбираем по нормали
    const P = this.p, N = this.n, s = k => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
    const A = s(a), B = s(b), C = s(c), u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...f) < 1e-12) return;
    let d = 0; for (const k of [a, b, c]) d += f[0] * N[k * 3] + f[1] * N[k * 3 + 1] + f[2] * N[k * 3 + 2];
    d >= 0 ? this.i.push(a, b, c) : this.i.push(a, c, b);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i); return g;
  }
}

// Тело вращения вокруг Y. knurl: {n, a, y0, y1} — накатка.
// k < 1: та же вещь для взгляда издалека, граней меньше
export const GQ = { k: 1 }; const gq = (n, m) => GQ.k < 1 ? Math.max(m, Math.round(n * GQ.k)) : n;
export function lathe(pts, { seg = 96, arc = 6, knurl, closed = false } = {}) {
  if (GQ.k < 1) { seg = gq(seg, 8); arc = gq(arc, 1); knurl = null; } const pr = profile(pts, arc, closed), b = new Builder(), m = pr.length;
  if (knurl) seg = knurl.n * 6;
  let s = 0; const S = pr.map((q, i) => i ? s += Math.hypot(q[0] - pr[i - 1][0], q[1] - pr[i - 1][1]) : 0);
  for (let j = 0; j <= seg; j++) {
    const t = j / seg * Math.PI * 2, sn = Math.sin(t), cs = Math.cos(t);
    pr.forEach((q, i) => {
      let r = q[0], nt = 0;
      if (knurl && q[1] >= knurl.y0 - 1e-6 && q[1] <= knurl.y1 + 1e-6 && Math.abs(q[2]) > .5) { r += knurl.a * Math.cos(knurl.n * t); nt = knurl.a * knurl.n * Math.sin(knurl.n * t) / r; }
      const nx = q[2], l = Math.hypot(nx, q[3], nt) || 1;
      b.v(r * sn, q[1], r * cs, (nx * sn + nt * cs) / l, q[3] / l, (nx * cs - nt * sn) / l, j / seg, S[i]);
    });
  }
  for (let j = 0; j < seg; j++) for (let i = 0; i < m - 1; i++) { const a = j * m + i; b.quad(a, a + 1, a + m + 1, a + m); }
  return b.done();
}

// Контуры на плоскости XZ: [x, z, nx, nz]
export function rrect(w, h, r, seg = 10, cx = 0, cz = 0) { seg = gq(seg, 1);
  const o = [], c = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 1], [-w / 2 + r, -h / 2 + r, 2], [w / 2 - r, -h / 2 + r, 3]];
  for (const [x, z, k] of c) for (let i = 0; i <= seg; i++) { const a = (k + i / seg) * Math.PI / 2; o.push([cx + x + r * Math.cos(a), cz + z + r * Math.sin(a), Math.cos(a), Math.sin(a)]); }
  return o;
}
export function circle(r, seg = 128, cx = 0, cz = 0) {
  return Array.from({ length: seg }, (_, i) => { const a = i / seg * Math.PI * 2; return [cx + r * Math.cos(a), cz + r * Math.sin(a), Math.cos(a), Math.sin(a)]; });
}
// Произвольный многоугольник (обход любой) со скруглёнными углами
export function poly(pts, seg = 5) {
  let A = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }); if (A < 0) pts = [...pts].reverse();
  return profile(pts, seg, true).slice(0, -1).map(q => [q[0], q[1], q[2], q[3]]);
}
const offs = (o, d) => o.map(q => [q[0] + q[2] * d, q[1] + q[3] * d]);

// Призма: контур протягивается по профилю [сдвиг наружу, y, радиус]; крышки сверху/снизу; отверстия со своим профилем
export function prism(outline, pts, { holes = [], top = true, bottom = false, arc = 5 } = {}) { arc = gq(arc, 1);
  const b = new Builder();
  const sweep = (o, pr, sgn) => {
    const n = o.length, m = pr.length; let L = 0; const base = b.p.length / 3;
    let s = 0; const S = pr.map((q, i) => i ? s += Math.hypot(q[0] - pr[i - 1][0], q[1] - pr[i - 1][1]) : 0);
    for (let j = 0; j <= n; j++) {
      const q = o[j % n]; if (j) L += Math.hypot(q[0] - o[j - 1][0], q[1] - o[j - 1][1]);
      pr.forEach((k, i) => b.v(q[0] + q[2] * k[0] * sgn, k[1], q[1] + q[3] * k[0] * sgn, q[2] * k[2] * sgn, k[3], q[3] * k[2] * sgn, L, S[i]));
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < m - 1; i++) { const a = base + j * m + i; b.quad(a, a + 1, a + m + 1, a + m); }
  };
  const pr = profile(pts, arc); sweep(outline, pr, 1);
  const hp = holes.map(h => { const q = profile(h.pts, arc); sweep(h.o, q, -1); return q; });
  const cap = (q, hq, ny) => {
    const c = offs(outline, q[0]).map(a => new THREE.Vector2(a[0], a[1]));
    const hs = holes.map((h, i) => offs(h.o, -hq[i][0]).map(a => new THREE.Vector2(a[0], a[1])));
    const f = THREE.ShapeUtils.triangulateShape(c, hs), all = c.concat(...hs), base = b.p.length / 3;
    all.forEach(a => b.v(a.x, q[1], a.y, 0, ny, 0, a.x, a.y));
    f.forEach(t => b.tri(base + t[0], base + t[1], base + t[2]));
  };
  if (top) cap(pr[pr.length - 1], hp.map(q => q[q.length - 1]), 1);
  if (bottom) cap(pr[0], hp.map(q => q[0]), -1);
  return b.done();
}
// Простая коробка с фаской r, стоит на y=0
export const block = (w, h, d, r = .01, cr = .02, o = {}) =>
  prism(rrect(w, d, cr, 6), [[-r * .7, 0], [0, r * .7], [0, h, r], [-r * 1.4, h]], { bottom: true, ...o });

export function tube(points, r, seg = 160, rs = 24, tension = .5) {
  const c = points.getPoint ? points : new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'catmullrom', tension);
  return new THREE.TubeGeometry(c, gq(seg, 6), r, gq(rs, 4));
}
export function merge(list) { // [geometry, matrix?]
  const b = new Builder(); let o = 0; const v = new THREE.Vector3(), m3 = new THREE.Matrix3();
  for (const [g, m] of list) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, M = m || new THREE.Matrix4(); m3.getNormalMatrix(M);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M); b.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i).applyMatrix3(m3).normalize(); b.n.push(v.x, v.y, v.z); b.u.push(U.getX(i), U.getY(i));
    }
    const I = g.index; for (let i = 0; i < I.count; i++) b.i.push(o + I.getX(i)); o += P.count;
  }
  return b.done();
}
export const at = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
