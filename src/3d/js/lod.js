// Упрощённые формы: вдали, в отражениях и в тенях вещь рисуется сеткой попроще. Берётся та ступень,
// чья ошибка на экране меньше доли точки, поэтому на глаз разницы нет, а видеокарте достаётся в разы меньше треугольников.
import * as THREE from './lib/three.module.js';
import { MeshoptSimplifier as MS } from './lib/meshopt_simplifier.js';
import { tick } from './slice.js';
import * as pack from './pack.js';
import { Hash } from './pack.js';
// t: сколько точек ошибки прощаем в кадре, sh: в тенях; k: меньше этой доли расстояния вещь не рисуется
export const L = { t: .6, sh: .9, k: 0, on: !globalThis.location?.hash.includes('nolod'), cpu: 0 };
let ok = null; export const ready = () => ok ??= MS.supported && L.on ? MS.ready.then(() => true, () => false) : Promise.resolve(false);
const STEPS = [[.5, .004], [.22, .015], [.08, .05]]; // доля оставленных треугольников и предел ошибки от размера
/** Ступени одной формы: [{ i: номера вершин, e: ошибка в единицах формы }], первая — как есть. */
export function levels(G) {
  if (G.userData.lv) return G.userData.lv; const P = G.attributes.position, n = P.count, id = G.index, full = new Uint32Array(id ? id.count : n); for (let i = 0; i < full.length; i++) full[i] = id ? id.array[i] : i; const out = G.userData.lv = [{ i: full, e: 0 }]; if (full.length < 288 || full.length % 3) return out;
  let pos = P.array; if (P.isInterleavedBufferAttribute || !(pos instanceof Float32Array) || P.itemSize !== 3) { pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i); } }
  // нормали, развёртка и окраска держат форму: ребро с изломом или границей цвета не схлопывается
  const ex = Object.entries(G.attributes).filter(([k, a]) => k !== 'position' && a.itemSize <= 4 && !a.isInstancedBufferAttribute && !/skin/.test(k)); let st = 0; const W = []; for (const [k, a] of ex) for (let c = 0; c < a.itemSize; c++) { if (W.length > 11) break; W.push(k === 'normal' ? .5 : k === 'uv' ? .35 : .5); st++; }
  const A = new Float32Array(n * st); { let c0 = 0; for (const [k, a] of ex) for (let c = 0; c < a.itemSize && c0 < st; c++, c0++) { let m = 1; if (k !== 'normal') { m = 1e-6; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(a.getComponent(i, c))); } for (let i = 0; i < n; i++) A[i * st + c0] = a.getComponent(i, c) / m; } }
  const h = new Hash().data(full).data(pos).data(A).text(STEPS + '|' + W), key = 'l' + h.key, old = pack.get(key); if (old) { out.push(...old); return out; }
  const sc = MS.getScale(pos.subarray(0, n * 3), 3); let was = full.length; for (const [q, lim] of STEPS) { let r; try { r = st ? MS.simplifyWithAttributes(full, pos.subarray(0, n * 3), 3, A, st, W, null, Math.floor(full.length * q / 3) * 3, lim, []) : MS.simplify(full, pos.subarray(0, n * 3), 3, Math.floor(full.length * q / 3) * 3, lim, []); } catch { break; } const [i, e] = r; if (!i.length || i.length > was * .8) continue; was = i.length; out.push({ i, e: Math.max(e * sc, out[out.length - 1].e) }); }
  pack.put(key, out.slice(1));
  return out; }
/** Ступени для вещи, которая рисуется сама. */
export function thin(o) { const G = o.geometry; if (!o.isMesh || G.lod || G.groups.length > 1 || G.morphAttributes.position || !G.attributes.position || (G.index?.count || G.attributes.position.count) < 900) return; const v = levels(G); if (v.length < 2) { G.lod = null; return; }
  let n = 0; for (const l of v) n += l.i.length; const X = G.attributes.position.count > 65535 ? new Uint32Array(n) : new Uint16Array(n), R = []; let s = 0; for (const l of v) { X.set(l.i, s); R.push({ s, n: l.i.length, e: l.e }); s += l.i.length; } G.lod = { idx: new THREE.BufferAttribute(X, 1), R }; G.userData.lv = null; delete G.userData.lv; if (!G.boundingSphere) G.computeBoundingSphere(); }
export async function thinAll(root) { if (!await ready()) return; const Q = []; root.traverse(o => { if (o.isMesh && o.layers.mask !== 32 && !o.glowBm) Q.push(o); }); for (const o of Q) { thin(o); await tick(); } }

// ——— Выбор ступени в момент рисования ———
const at = new THREE.Vector3(), c = new THREE.Vector3(), M = new THREE.Matrix4(), F = new THREE.Frustum(), eyes = new WeakMap(); let R0 = null;
const eye = (cam, sh) => { const f = R0.info.render.frame, rt = R0.getRenderTarget(), h = rt ? rt.height : R0.domElement.height; let q = eyes.get(cam); if (!q) eyes.set(cam, q = { f: -1, h: 0, p: new THREE.Vector3(), V: new THREE.Matrix4(), n: 0 }); if (q.f !== f || q.h !== h || sh) { q.f = f; q.h = h; q.n++; q.p.setFromMatrixPosition(cam.matrixWorld); q.K = Math.abs(cam.projectionMatrix.elements[5]) * h / 2; q.flat = !cam.isPerspectiveCamera; q.V.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); } return q; };
const RET = { s: 0, n: 0 };
const pickLod = (o, G, cam, shadow) => { const D = G.lod.R; if (G.drawRange.count !== Infinity || G.drawRange.start) return null; const q = eye(cam, shadow), S = G.boundingSphere || (G.computeBoundingSphere(), G.boundingSphere), s = o.matrixWorld.getMaxScaleOnAxis(); let r = S.radius * s, C = S; if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); C = o.boundingSphere; r = C.radius * s; } if (o.isSkinnedMesh) r *= 1.4;
  const d = q.flat ? 1 : Math.max(.05, c.copy(C.center).applyMatrix4(o.matrixWorld).distanceTo(q.p) - r), t = (shadow ? L.sh : L.t) * d / (q.K * s); let l = D[0]; for (let i = 1; i < D.length; i++) if (D[i].e < t) l = D[i]; RET.s = l.s; RET.n = l.n; return RET; };
/** Подключается к отрисовщику: он спрашивает, какой кусок списка вершин рисовать. */
export function hook(R) { R0 = R; R.glowLod = (o, G, cam, shadow) => o.glowBm ? o.glowBm.pick(cam, shadow) : G.lod ? pickLod(o, G, cam, shadow) : null; }

/** Склеенная вещь: куски, из которых она состоит, отбираются и упрощаются по отдельности, а рисуются одной командой. */
export class Multi {
  constructor(o, items, bytes) { this.o = o; this.I = items; this.b = bytes; this.s = new Int32Array(items.length); this.c = new Int32Array(items.length); this.n = 0; this.multi = true; this.ver = 0; this.inv = new THREE.Matrix4(); this.last = new Float64Array(16).fill(NaN); this.memo = new Map(); }
  drop(it) { const i = this.I.indexOf(it); if (i >= 0) { this.I.splice(i, 1); this.ver++; } if (!this.I.length) this.o.visible = false; }
  pick(cam, shadow) { const e = this.o.matrixWorld.elements, l = this.last; let same = true; for (let i = 0; i < 16; i++) if (l[i] !== e[i]) { same = false; l[i] = e[i]; } if (!same) this.inv.copy(this.o.matrixWorld).invert();
    const q = eye(cam, shadow); at.copy(q.p).applyMatrix4(this.inv); const sc = this.o.matrixWorld.getMaxScaleOnAxis(); F.setFromProjectionMatrix(M.multiplyMatrices(q.V, this.o.matrixWorld)); const pl = F.planes, K = q.K * sc, T = (shadow ? L.sh : L.t) / K, k = shadow ? 0 : L.k, I = this.I, s = this.s, cn = this.c; let n = 0, end = -1;
    for (let i = 0; i < I.length; i++) { const a = I[i], x = a.x, y = a.y, z = a.z, r = a.r; let j = 0; for (; j < 6; j++) { const p = pl[j], m = p.normal; if (m.x * x + m.y * y + m.z * z + p.constant < -r) break; } if (j < 6) continue; const dx = x - at.x, dy = y - at.y, dz = z - at.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (r < d * k) continue;
      const t = q.flat ? T : T * Math.max(.05, d - r), D = a.R; let v = D[0]; for (let g = 1; g < D.length; g++) if (D[g].e < t) v = D[g]; if (v.s === end) cn[n - 1] += v.n; else { s[n] = v.s * this.b; cn[n++] = v.n; } end = v.s + v.n; }
    this.n = n; return this; }
}
