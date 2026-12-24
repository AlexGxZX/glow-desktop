// Стили комнаты: стена, пол, мебель, светильники и декор. Стена и столешница общие для всех сцен.
import * as THREE from './lib/three.module.js';
import { tick } from './slice.js';
import { lathe, prism, rrect, poly, block, tube, merge, at } from './geo.js';
import { mat, lamp, U, WALL_Z } from './mats.js';
import * as art from './art.js';
const FACE = g => g.rotateX(Math.PI / 2), seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

export const STYLES = {
  wal: { n: 'Орех', dot: '#8a4f2b', key: 0xffe6c8, k: 1, env: 1, table: [0xffffff, 0], floor: 0 },
  lof: { n: 'Лофт', dot: '#a4482c', key: 0xffdcb4, k: 1.05, env: .9, table: [[1.6, 1.8, 2.0], 0], floor: 1 },
  sca: { n: 'Светлая', dot: '#e6dccb', key: 0xfff1de, k: .8, kd: 2.1, env: 1.25, table: [[5.2, 6.4, 7], 0], floor: 2 },
  neo: { n: 'Неон', dot: '#5b6cff', key: 0xb9c2ff, k: .85, env: .8, table: [0x0b0c10, 1], floor: 3 },
};

const FLAT = { table: [[2.5, 1.45, 1.0], 0], floor: 0 }; // квартира с ковром: свои обои, полировка
// ——— Стены (для всех сцен) ———
export function walls(P) {
  const G = {}, acc = [];
  const make = {
    lof(g) { // кирпич: каждый со своей фаской, цветом и вылетом
      const rnd = seeded(91), cols = ['#8a5442', '#7a483a', '#956450', '#6a4237', '#a07260', '#58382f', '#84594c'], n = 39 * 19, im = new THREE.InstancedMesh(block(2.42, .585, .34, .035, .05), mat({ color: 0xffffff, roughness: .93 }, ['BRICK', 'WALL']), n); let i = 0;
      for (let r = 0; r < 39; r++) for (let q = 0; q < 19; q++, i++) { im.setMatrixAt(i, at((q - 9) * 2.5 + (r % 2 ? 1.25 : 0) + (rnd() - .5) * .02, -6.02 + r * .655, WALL_Z - .02 + rnd() * .055, (rnd() - .5) * .02, (rnd() - .5) * .012, (rnd() - .5) * .008)); im.setColorAt(i, new THREE.Color(cols[rnd() * cols.length | 0]).multiplyScalar(.85 + rnd() * .4)); }
      im.receiveShadow = true; im.frustumCulled = false; g.add(im); const mo = new THREE.Mesh(new THREE.PlaneGeometry(48, 26), mat({ color: 0x7d746a, roughness: .97 }, ['PLASTER', 'WALL'])); mo.position.set(0, 6.5, WALL_Z + .095); mo.receiveShadow = true; g.add(mo); },
    sca(g) { // крашеная стена с молдингами
      const m = mat({ color: 0xb9b8a6, roughness: .82 }, ['PLASTER', 'WALL']), w = new THREE.Mesh(new THREE.PlaneGeometry(48, 26), m); w.position.set(0, 6.5, WALL_Z + .06); w.receiveShadow = true; g.add(w);
      const fr = (W, H, x, y) => { const o = new THREE.Mesh(FACE(prism(rrect(W, H, .04, 3), [[0, 0], [0, .05, .02], [-.05, .13, .03], [-.09, .07, .02], [-.16, .09, .02], [-.20, .0]], { top: false })), m); o.position.set(x, y, WALL_Z + .05); o.castShadow = o.receiveShadow = true; g.add(o); };
      for (const x of [-20.4, -10.2, 0, 10.2, 20.4]) { fr(9.3, 16.4, x, 8.6); fr(9.3, 4.2, x, -3.1); }
      const rail = new THREE.Mesh(FACE(prism(rrect(47, .34, .02, 2), [[0, 0], [0, .08, .03], [-.05, .16, .04], [-.09, .16]])), m); rail.position.set(0, -.40, WALL_Z + .05); rail.castShadow = rail.receiveShadow = true; g.add(rail); },
    neo(g) { // шестиугольные панели с разным вылетом и светом в щелях
      const rnd = seeded(17), R = 1.12, hex = poly(Array.from({ length: 6 }, (_, i) => { const a = (i + .5) * Math.PI / 3; return [R * Math.cos(a), R * Math.sin(a), .05]; }), 5), px = R * Math.sqrt(3) + .075, py = R * 1.5 + .066, N = 25 * 16, im = new THREE.InstancedMesh(FACE(prism(hex, [[0, 0], [0, .16, .035], [-.09, .185, .02]])), mat({ color: 0x15161b, roughness: .38, metalness: .25, clearcoat: .35, clearcoatRoughness: .25 }, ['GRAIN', 'WALL'], { key: 'hx' }), N); let i = 0;
      for (let r = 0; r < 16; r++) for (let q = 0; q < 25; q++, i++) im.setMatrixAt(i, at((q - 12) * px + (r % 2 ? px / 2 : 0), -6.4 + r * py, WALL_Z + .02 + [0, 0, .04, .08, .13][rnd() * 5 | 0])); im.receiveShadow = im.castShadow = true; im.frustumCulled = false; g.add(im);
      const b = lamp('#ffffff', 1), bp = new THREE.Mesh(new THREE.PlaneGeometry(50, 27), b); bp.position.set(0, 6.5, WALL_Z + .01); g.add(bp); acc.push(v => { b.userData.c.setRGB(...v.a); b.set(v.k * .62); }); },
  };
  return { set(s) { P.slats.visible = P.back.visible = s === 'wal'; if (make[s] && !G[s]) { G[s] = new THREE.Group(); make[s](G[s]); P.world.add(G[s]); } for (const k in G) G[k].visible = k === s; const q = STYLES[s] || FLAT, [c, f] = q.table; Array.isArray(c) ? P.table.material.color.setRGB(...c) : P.table.material.color.set(c); U.uTabF.value = f; U.uFlr.value = q.floor; }, light(a, k) { acc.forEach(f => f({ a, k })); } };
}

// ——— Обстановка сцены «Комната» ———
export async function extra({ root, add, grp, zl, M, FL, S0, L, om, halo, st, hit, rugs, P, FY }) {
  await tick(); const G = {}, H = {}, lights = {}; let cur = 'wal';
  const steel = mat({ color: 0x17181a, metalness: .7, roughness: .52 }, ['GRAIN'], { key: 'st' }), OAK = [2.9, 3.9, 4.7];
  await tick(); const look = { // [цвет, плоский, шероховатость]
    wal: { cab: [0xffffff, 0, .5], door: [0xffffff, 0, .5], spk: [0xffffff, 0, .5], legs: [0xc79a52, 1], knob: [0xc79a52, 1], baffle: 0x101114, cone: 0x1c1d21 },
    lof: { cab: [[1.5, 1.8, 2.0], 0, .62], door: [0x1b1d20, 1, .5], spk: [0x111214, 1, .55], legs: [0x17181a, .7], knob: [0x9b8a6c, 1], baffle: 0x1b1a19, cone: 0xb58a3c },
    sca: { cab: [OAK, 0, .55], door: [0xcfcabd, 1, .5], spk: [0xcdc9c0, 1, .35], legs: [0xb58d5c, 0], knob: [0xb99a62, 1], baffle: 0xb9b5ab, cone: 0x2a2c30 },
    neo: { cab: [0x14161d, 1, .2], door: [0x1a1c26, 1, .16], spk: [0x14161d, 1, .14], legs: [0x222329, 1], knob: [0x9aa0ad, 1], baffle: 0x0a0b0e, cone: 0x14151b } };
  await tick(); const col = (m, c) => Array.isArray(c) ? m.color.setRGB(...c) : m.color.set(c);
  const wire = (pts, r, m, g) => { const o = add(tube(pts, r, 40, 8), m, g); return o; };

  await tick(); const build = {
    wal() { },
    lof(g, h) {
      // рама тумбы из профиля
      const bar = (w, hh, d, x, y, z) => add(block(w, hh, d, .015, .03), steel, g, x, y, z); for (const x of [-7.9, 7.9]) for (const z of [-2.3, 2.6]) bar(.26, 5.5, .26, x, FY, z); for (const z of [-2.3, 2.6]) { bar(15.6, .22, .22, 0, FY + .5, z); } for (const x of [-7.9, 7.9]) bar(.22, .22, 4.8, x, FY + .5, .15); for (const x of [-3.6, 3.6]) bar(.2, 1.7, .2, x, FY, 2.6);
      // заклёпки по дверцам
      const rv = zl([[.055, 0], [.05, .03, .02], [0, .045]], { seg: 18 }), im = []; for (const s of [-1, 1]) for (const k of [0, 1]) { const dw = 2.035, x = s * (3.74 + dw / 2 + k * (dw + .06)); for (const a of [-1, 1]) for (let j = 0; j < 7; j++) im.push([rv, at(x + a * (dw / 2 - .13), -4.0 + j * .575, 2.94)]); } add(merge(im), M.steel, g);
      // подвесы с ретро-лампами
      const am = M.amber = mat({ color: 0xffc680, roughness: .04, transparent: true, opacity: .2, clearcoat: 1, clearcoatRoughness: .02, depthWrite: false, emissive: 0xff9a40, emissiveIntensity: .1 }, [], { key: 'gl' }), fil = h.fil = lamp('#ffa040', 9);
      for (const [x, y, z] of [[-5.9, 2.75, .3], [-4.7, 3.5, -.5], [-3.55, 2.95, .5]]) { const b = grp(g, x, y, z); add(new THREE.CylinderGeometry(.03, .03, 24, 10), M.black, b, 0, 13.1, 0); add(lathe([[0, 1.32], [.09, 1.32, .03], [.13, 1.18, .05], [.22, 1.12, .03], [.23, .72, .02], [.2, .70], [.2, .66]], { seg: 48 }), M.knob, b, 0, 0, 0, 'lampR');
        const gl = add(lathe([[0, -.62], [.12, -.6, .1], [.42, -.30, .3], [.45, .02, .3], [.24, .48, .2], [.19, .68]], { seg: 64, arc: 12 }), am, b, 0, 0, 0, 'lampR'); gl.castShadow = false; gl.renderOrder = 4; add(new THREE.CylinderGeometry(.035, .05, .5, 14), M.glass, b, 0, .42, 0).castShadow = false;
        const p = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI * 2 * .92, r = .17; p.push([Math.cos(a) * r, i % 2 ? .22 : -.28, Math.sin(a) * r]); } const f = add(tube(p, .009, 220, 6, .25), fil, b); f.castShadow = false; }
      // металлические ящики и книги на столе
      const cr = grp(g, -6.6, 0, -.8), rnd = seeded(5); add(prism(rrect(2.5, 1.7, .08, 6), [[0, 0], [0, .95, .02], [-.04, .95], [-.05, .1], [-.05, .1]], { bottom: true, top: false }), steel, cr); add(block(2.4, .06, 1.6, .01, .05), steel, cr, 0, .06, 0);
      let x = -1.08; const bk = ['#6b3b2a', '#c9b79a', '#26323b', '#8a2f22', '#3d4a35', '#d5cbb8', '#1c1c1e']; while (x < 1.0) { const w = .10 + rnd() * .14, hh = 1.35 + rnd() * .55, m = mat({ color: bk[rnd() * 7 | 0], roughness: .8 }, ['GRAIN'], { key: 'bkk' }); add(block(w, hh, 1.15, .012, .02), m, cr, x + w / 2, .13, .1); x += w + .012; }
      lights.lof = ({ E, C, l }) => { fil.set(l); am.emissiveIntensity = l * .35; E[5].set(-4.7, 3.1, .1, .5); C[5].set(1, .55, .22).multiplyScalar(l * 7); };
    },
    sca(g, h) {
      // керамическая лампа с льняным абажуром
      const b = grp(g, -5.9, 0, -.5), lin = h.lin = mat({ color: 0xe9dfcc, roughness: .9, emissive: 0xffc58a, side: THREE.DoubleSide }, ['GRAIN'], { key: 'ln' }), cer = mat({ color: 0xd8d2c6, roughness: .45, clearcoat: .5, clearcoatRoughness: .3 }, ['GRAIN'], { key: 'cr' });
      add(lathe([[0, 0], [.42, 0, .04], [.72, .45, .5], [.62, 1.05, .4], [.22, 1.35, .15], [.17, 1.5, .03], [0, 1.52]], { seg: 96, arc: 14 }), cer, b, 0, 0, 0, 'lampR'); add(new THREE.CylinderGeometry(.03, .03, .8, 12), M.knob, b, 0, 1.8, 0); add(lathe([[1.22, 1.62], [.92, 3.0]], { seg: 128 }), lin, b, 0, 0, 0, 'lampR').castShadow = false; for (const [r, y] of [[1.22, 1.62], [.92, 3.0]]) { const o = add(new THREE.TorusGeometry(r, .018, 10, 128).rotateX(Math.PI / 2), M.white, b, 0, y, 0); o.castShadow = false; }
      // картины в дубовых рамах
      const oak = mat({ color: 0xa87a48, roughness: .5 }, ['GRAIN'], { key: 'cr' }); for (const [x, y, k] of [[5.35, 5.55, 0], [8.35, 5.55, 1]]) { const f = grp(g, x, y, WALL_Z + .12); f.rotation.x = 0; add(FACE(prism(rrect(2.6, 3.5, .02, 3), [[0, 0], [0, .14, .015], [-.09, .14, .01], [-.09, .07]], { top: false })), oak, f); add(new THREE.PlaneGeometry(2.44, 3.34), mat({ map: art.poster(k), roughness: .75, clearcoat: .6, clearcoatRoughness: .05 }, [], { key: 'cv' }), f, 0, 0, .07).castShadow = false; }
      // фикус в плетёном горшке
      const pl = grp(g, -13.4, FY, 3.4), pot = mat({ color: 0xd9d4ca, roughness: .7 }, ['GRAIN'], { key: 'cr' }); add(lathe([[0, 0], [.85, 0, .08], [1.12, 1.9, .06], [1.0, 1.92, .03], [.95, 1.6]], { seg: 96 }), pot, pl, 0, .5, 0); add(new THREE.CircleGeometry(.98, 48).rotateX(-Math.PI / 2), mat({ color: 0x2a1d14, roughness: 1 }, ['RUBBER'], { key: 'so' }), pl, 0, 2.15, 0); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .6; add(lathe([[0, 0], [.07, 0], [.1, 1.5], [0, 1.5]], { seg: 20 }), oak, pl, Math.cos(a) * 1.02, 0, Math.sin(a) * 1.02); }
      const rnd = seeded(23), lf = leaf(), N = 74, im = new THREE.InstancedMesh(lf, mat({ color: 0x1f4a22, roughness: .34, clearcoat: .35, clearcoatRoughness: .3, side: THREE.DoubleSide }, ['LEAF']), N), bark = mat({ color: 0x5a4632, roughness: .9 }, ['GRAIN'], { key: 'cr' }); let n = 0; const e = new THREE.Euler(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), mm = new THREE.Matrix4();
      for (const [bx, bz, h, k] of [[.1, 0, 7.6, 30], [-.3, .25, 6.2, 24], [.35, -.2, 4.9, 20]]) { const pts = Array.from({ length: 6 }, (_, i) => [bx + Math.sin(i * 1.1 + h) * .16 * i * .5 + bx * i * .35, 2.1 + (h - 2.1) * i / 5, bz + Math.cos(i * .9 + h) * .12 * i * .5 + bz * i * .35]), cu = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))); add(new THREE.TubeGeometry(cu, 40, .055, 10), bark, pl);
        for (let i = 0; i < k && n < N; i++, n++) { const t = .22 + .78 * (i + .5) / k, p = cu.getPoint(t), yaw = i * 2.4 + bx * 9, up = .15 + t * .75 + (rnd() - .5) * .3, s = (.9 + rnd() * .45) * (1.12 - t * .35); q.setFromEuler(e.set(-up, yaw, 0, 'YXZ')); q2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), (rnd() - .5) * .6); q.multiply(q2); mm.compose(p, q, new THREE.Vector3(s, s, s)); im.setMatrixAt(n, mm); } }
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false; pl.add(im);
      lights.sca = ({ E, C, l }) => { lin.emissiveIntensity = l * .85; E[5].set(-5.9, 2.2, -.5, .4); C[5].set(1, .72, .44).multiplyScalar(l * 2.6); };
    },
    neo(g, h) {
      const nl = h.nl = lamp('#ffffff', 2.4), n2 = lamp('#ffffff', 2.4), clip = M.chrome, V = WALL_Z + .62;
      // вывеска: гнутые стеклянные трубки на держателях
      const s = grp(g, .1, 4.95, V), arc = (cx, cy, r, a, b, n = 18, ry = r) => Array.from({ length: n + 1 }, (_, i) => { const t = a + (b - a) * i / n; return [cx + Math.cos(t) * r, cy + Math.sin(t) * ry, 0]; }), T = (pts, x, ten = .5) => { const o = add(tube(pts, .062, 200, 14, ten), nl, s, x, 0, 0); o.castShadow = false; for (const p of [pts[0], pts[pts.length - 1]]) { add(new THREE.SphereGeometry(.064, 14, 10), nl, s, x + p[0], p[1], 0).castShadow = false; const c = add(zl([[.09, 0], [.09, .16, .02], [.05, .2]], { seg: 20 }), M.black, s, x + p[0], p[1], -.33); add(new THREE.CylinderGeometry(.018, .018, .3, 8).rotateX(Math.PI / 2), clip, s, x + p[0], p[1], -.2); } };
      T([...arc(0, 0, .82, .75, 5.75, 26, 1), [.80, -.06, 0], [.22, -.06, 0]], -3.35, .15); T([[-.5, 1, 0], [-.5, .3, 0], [-.5, -.9, 0], [-.42, -1, 0], [.5, -1, 0]], -1.1, .1); T(arc(0, 0, .86, -1.42, -1.42 + 6.08, 34, 1), .85); T([[-1.1, 1, 0], [-.58, -.98, 0], [0, .62, 0], [.58, -.98, 0], [1.1, 1, 0]], 3.35, .04);
      { const u = Array.from({ length: 30 }, (_, i) => { const t = i / 29; return [-4.3 + 8.9 * t, -1.55 + Math.sin(t * 25) * .16 * Math.sin(t * Math.PI), 0]; }); const o = add(tube(u, .045, 260, 12), n2, s); o.castShadow = false; for (const t of [0, 29]) add(new THREE.CylinderGeometry(.018, .018, .45, 8).rotateX(Math.PI / 2), clip, s, u[t][0], u[t][1], -.2); }
      // вертикальные световые трубы
      for (const x of [-9.0, 9.0]) { const p = grp(g, x, FY, -1.5); add(lathe([[0, 0], [.42, 0, .03], [.42, .12, .04], [.1, .18, .03], [.1, .4]], { seg: 64 }), M.gloss, p); add(new THREE.CylinderGeometry(.085, .085, 10.6, 24), n2, p, 0, 5.75, 0).castShadow = false; add(lathe([[.1, 11.0], [.11, 11.25, .02], [0, 11.27]], { seg: 32 }), M.gloss, p); }
      // шар-луна на столе
      const mo = h.mo = mat({ color: 0xdfe4ff, roughness: .5, emissive: 0xffffff, emissiveMap: art.moon(), emissiveIntensity: 1 }, [], { key: 'mn' }); add(new THREE.SphereGeometry(1.05, 96, 64), mo, g, -5.9, 1.22, -.4, 'lampR').castShadow = false; add(lathe([[0, 0], [.62, 0, .03], [.62, .16, .04], [.45, .2, .03], [.42, .26]], { seg: 72 }), M.gloss, g, -5.9, 0, -.4, 'lampR');
      // подсветка кромки тумбы
      for (const y of [-4.38, -.47]) { const o = add(block(15.9, .035, .03, .005, .005), n2, g, 0, y, 2.93); o.castShadow = false; }
      const c2 = new THREE.Vector3(); lights.neo = ({ E, C, put, acc, lum, g: gl, l, on }) => { const m = Math.max(acc.x, acc.y, acc.z, .001); c2.set(acc.z, acc.x * .35, acc.y + acc.x * .4).multiplyScalar(1 / Math.max(acc.z, acc.x, acc.y, .001)).multiplyScalar(m); // парный цвет к акценту обложки
        nl.userData.c.setRGB(acc.x + .12 * m, acc.y + .12 * m, acc.z + .12 * m); nl.set(on * (.25 + gl) * (.7 + lum * .3)); n2.userData.c.setRGB(c2.x + .08 * m, c2.y + .08 * m, c2.z + .08 * m); n2.set(on * (.15 + gl) * (.6 + lum * .4)); mo.emissive.setRGB(.75, .82, 1); mo.emissiveIntensity = l * 1.1;
        const k = on * (.25 + gl); E[8].set(-2.2, 4.95, V, .5); C[8].copy(acc).multiplyScalar(k * 5); E[9].set(2.4, 4.95, V, .5); C[9].copy(acc).multiplyScalar(k * 5); E[10].set(-9, -.4, -1.5, .9); C[10].copy(c2).multiplyScalar(k * 8); E[11].set(9, -.4, -1.5, .9); C[11].copy(c2).multiplyScalar(k * 8); E[5].set(-5.9, 1.3, -.4, .9); C[5].set(.7, .8, 1).multiplyScalar(l * 1.5); };
    },
  };
  return {
    set(s) {
      cur = s; if (!G[s]) { G[s] = grp(root); H[s] = {}; build[s](G[s], H[s]); } for (const k in G) G[k].visible = k === s; L.visible = s === 'wal'; S0.visible = s === 'wal' || s === 'sca';
      const v = look[s]; for (const [m, f, k] of [[M.wood, FL.cab, v.cab], [M.woodV, FL.door, v.door], [M.spk, FL.spk, v.spk]]) { col(m, k[0]); f.value = k[1]; m.roughness = k[2]; } M.legs.color.set(v.legs[0]); M.legs.metalness = v.legs[1]; M.knob.color.set(v.knob[0]); M.baffle.color.set(v.baffle); M.cone.color.set(v.cone); M.woodP.color.copy(M.wood.color); M.woodP.roughness = M.wood.roughness; M.spk.clearcoat = s === 'lof' ? .1 : 1;
      rugs[s] ??= art.rug(s); M.rugT.map = rugs[s]; M.rug.color.set({ wal: 0x3a3230, lof: 0x35322e, sca: 0xb5ab98, neo: 0x101116 }[s]);
    },
    hits: () => hit, light(a) { lights[cur]?.(a); },
  };
}

// Лист: овал с заострённым концом, сложен по жилке и изогнут вниз
function leaf() {
  const nx = 8, nz = 14, p = [], u = [], I = []; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const t = j / nz, a = i / nx * 2 - 1, w = .40 * Math.pow(Math.sin(Math.PI * Math.pow(t, .8)), .8) + (t < .02 ? .01 : 0), x = a * w; p.push(x, Math.abs(x) * .28 - t * t * .42 + Math.sin(t * 9) * Math.abs(a) * .012, t * 1.5 + .12); u.push(a, t); if (i < nx && j < nz) { const k = j * (nx + 1) + i; I.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
