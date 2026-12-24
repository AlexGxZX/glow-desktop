// Сцена «Комната»: тот же проигрыватель на тумбе, напольные колонки, ламповый усилитель, лампа.
import * as THREE from './lib/three.module.js';
import { tick } from './slice.js';
import { lathe, prism, rrect, circle, poly, block, tube, merge, at } from './geo.js';
import { mat, lamp, U, WALL_Z } from './mats.js';
import { extra as decor } from './styles.js';
import * as art from './art.js';
const FACE = g => g.rotateX(Math.PI / 2), FY = -6, lerp = (a, b, k) => a + (b - a) * k, damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));

export async function buildRoom(P) {
  await tick(); const root = new THREE.Group(), hit = [], M = { ...P.M };
  const add = (g, m, par = root, x = 0, y = 0, z = 0, act) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; par.add(o); if (act) { o.userData.act = act; hit.push(o); } return o; };
  await tick(); const grp = (par, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); par.add(g); return g; }, zl = (p, o) => lathe(p, o).rotateX(Math.PI / 2);
  await tick(); const FL = { cab: { value: 0 }, door: { value: 0 }, spk: { value: 0 } }; M.wood = mat({ color: 0xffffff, roughness: .5 }, ['WOODB'], { key: 'w', flat: FL.cab }); await tick(); M.woodV = mat({ color: 0xffffff, roughness: .5 }, ['WOODB', 'VERT'], { key: 'w', flat: FL.door }); await tick(); M.woodP = mat({ color: 0xffffff, roughness: .5 }, ['WOODB', 'VERT'], { key: 'w', flat: FL.cab }); await tick(); M.spk = mat({ color: 0xffffff, roughness: .5, clearcoat: 1, clearcoatRoughness: .1 }, ['WOODB', 'VERT'], { flat: FL.spk }); await tick(); M.ampW = mat({ color: 0xffffff, roughness: .5 }, ['WOODB'], { key: 'w' }); M.legs = mat({ color: 0xc79a52, metalness: 1, roughness: .28 }); await tick(); M.knob = mat({ color: 0xc79a52, metalness: 1, roughness: .28 }); const S0 = grp(root), rugs = {}; await tick(); M.baffle = mat({ color: 0x101114, roughness: .42, clearcoat: .35, clearcoatRoughness: .3 }, ['GRAIN']);
  await tick(); M.cone = mat({ color: 0x1c1d21, roughness: .52, metalness: .35 }, ['SPUN'], { axis: [0, 0, 1] }); await tick(); M.copper = mat({ color: 0xd98a5a, metalness: 1, roughness: .2 }); M.brass = mat({ color: 0xc79a52, metalness: 1, roughness: .28 });
  await tick(); M.glass = mat({ color: 0xaab4bc, roughness: .03, transparent: true, opacity: .13, clearcoat: 1, clearcoatRoughness: .02, depthWrite: false }, [], { key: 'gl' }); await tick(); M.plateG = mat({ color: 0x74777c, metalness: .55, roughness: .5, emissive: 0xff5a18, emissiveIntensity: .05 }); await tick(); M.getter = mat({ color: 0x9aa0a8, metalness: 1, roughness: .12, transparent: true, opacity: .8 }, [], { key: 'gl' }); await tick(); M.mica = mat({ color: 0xb9ae9c, roughness: .5 }); M.rug = mat({ color: 0x3a3230, roughness: .96 }, ['RUBBER']);

  // ——— Пол, плинтус, ковёр ———
  await tick(); const floor = add(new THREE.PlaneGeometry(68, 52).rotateX(-Math.PI / 2), mat({ color: 0xffffff, roughness: .35 }, ['FLOOR']), root, 10.8, FY, 25.8 + WALL_Z); await tick(); floor.castShadow = false;
  add(block(46, .7, .14, .03, .02), M.baffle, root, 0, FY, WALL_Z + .27);
  await tick(); add(prism(rrect(15, 8.4, .25, 10), [[-.02, 0], [0, .03, .03], [0, .10, .04], [-.06, .11]]), M.rug, root, 0, FY, 9.2); await tick(); { await tick(); const c = await art.rugA('wal'); rugs.wal = c; const m = M.rugT = mat({ map: c, roughness: .98, sheen: .5, sheenRoughness: .7, sheenColor: 0x6a5040 }, [], { key: 'rug' }); await tick(); add(new THREE.PlaneGeometry(14.7, 8.1).rotateX(-Math.PI / 2), m, root, 0, FY + .114, 9.2).castShadow = false; }

  // ——— Тумба ———
  await tick(); const cz = .16, W = 16.2, D = 5.5, y0 = -4.35, y1 = -.42;
  add(block(W, .22, D, .02, .05), M.wood, root, 0, y0, cz); await tick(); add(block(W, y1 - y0, .12, .01, .02), M.wood, root, 0, y0, cz - D / 2 + .08);
  for (const x of [-W / 2 + .11, -3.6, 3.6, W / 2 - .11]) add(block(.22, y1 - y0 - .2, D - .1, .01, .03), M.woodP, root, x, y0 + .2, cz);
  await tick(); add(block(7.0, .16, D - .3, .01, .03), M.wood, root, 0, -2.45 + .9, cz);
  const dh = y1 - y0 - .34, dw = (W / 2 - 3.6 - .22) / 2 - .05; await tick(); for (const s of [-1, 1]) for (const k of [0, 1]) { await tick(); const x = s * (3.74 + dw / 2 + k * (dw + .06)); add(FACE(prism(rrect(dw, dh, .03, 5), [[-.01, 0], [0, .01], [0, .16, .02], [-.02, .16]])), M.woodV, root, x, (y0 + y1) / 2 + .06, cz + D / 2 - .14); await tick(); add(zl([[.03, 0], [.03, .10, .01], [.075, .13, .015], [.075, .17, .02], [0, .18]], { seg: 32 }), M.knob, root, x + s * (k ? -1 : 1) * (dw / 2 - .22), -2.1, cz + D / 2 + .02); }
  await tick(); const leg = lathe([[0, 0], [.09, 0, .02], [.10, .34], [.105, .35], [.105, .36], [.17, 1.62, .02], [0, 1.65]], { seg: 40 }); await tick(); for (const x of [-6.9, -2.4, 2.4, 6.9]) for (const z of [-2, 2.2]) add(leg, M.legs, S0, x, FY, z + cz);
  await tick(); { // пластинки в открытой нише
    await tick(); const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(31), cols = ['#20242c', '#7b2d26', '#c9b79a', '#1f4a56', '#3b2a4a', '#ad6a2b', '#d9d6cd', '#31452f', '#151515', '#8a8f98', '#5b1f33', '#24365e'], n = 120, im = new THREE.InstancedMesh(prism(rrect(.042, 3.1, .008, 2), [[-.004, 0], [0, .004], [0, 2.3], [-.004, 2.304]], { bottom: true }), mat({ color: 0xffffff, roughness: .55 }, ['GRAIN'], { key: 'sp' }), n); await tick(); let x = -3.35;
    for (let i = 0; i < n; i++) { await tick(); if (i === 62) x += .62; im.setMatrixAt(i, at(x, y0 + .22, cz + .75 - rnd() * .1, 0, 0, (i > 56 && i < 62 ? -.03 * (i - 56) : 0) + rnd() * .008)); await tick(); im.setColorAt(i, new THREE.Color(cols[rnd() * cols.length | 0])); x += .0475 + rnd() * .005; } await tick(); im.castShadow = im.receiveShadow = true; root.add(im); }

  // ——— Колонки ———
  await tick(); const halo = lamp('#ffffff', 1.6), cones = [], speaker = async s => {
    const g = grp(root, s * 11.1, FY, -.35); g.rotation.y = -s * .16; const w = 2.7, h = 9.9, d = 3.3, by = .42;
    await tick(); add(prism(rrect(w, d - .62, .06, 6), [[-.02, by], [0, by + .02, .01], [0, by + h, .02], [-.02, by + h]], { bottom: true }), M.spk, g, 0, 0, -.31); add(FACE(prism(rrect(w, h, .06, 6), [[0, 0], [0, .62, .03], [-.04, .62]], { holes: [{ o: rrect(w - .20, h - .28, .10, 10), pts: [[0, 0], [0, .62, .008], [.008, .62]] }] })), M.spk, g, 0, by + h / 2, d / 2 - .62);
    await tick(); add(prism(rrect(w + .5, d + .4, .12, 8), [[-.02, .16], [0, .18, .015], [0, .34, .02], [-.03, .34]], { bottom: true }), M.gloss, g); add(block(w - .3, .1, d - .3, .01, .03), M.brass, g, 0, .335, 0);
    await tick(); for (const x of [-1, 1]) for (const z of [-1, 1]) add(lathe([[0, 0], [.02, .0], [.10, .11], [.10, .17]], { seg: 28 }), M.brass, g, x * (w / 2 + .08), 0, z * (d / 2 + .05));
    const hole = (r, y) => ({ o: circle(r, 72, 0, -(y - h / 2)), pts: [[0, -.2], [0, .12, .012], [-.012, .12]] }), Y = { t: 8.55, m: 7.0, a: 4.75, b: 2.45, p: .95 };
    await tick(); add(FACE(prism(rrect(w - .22, h - .3, .10, 10), [[-.01, 0], [0, .01], [0, .12, .03], [-.04, .12]], { holes: [hole(.30, Y.t), hole(.62, Y.m), hole(.98, Y.a), hole(.98, Y.b), { o: rrect(1.5, .34, .165, 12, 0, -(Y.p - h / 2)), pts: [[.03, -.5], [0, .02, .06], [-.05, .12, .05], [-.09, .12]] }], arc: 7 })), M.baffle, g, 0, by + h / 2, d / 2 - .02);
    await tick(); add(new THREE.PlaneGeometry(1.7, .5), M.seam, g, 0, by + Y.p, d / 2 - .34);
    const zf = d / 2 + .10, drv = async (R, y, amp) => { const u = grp(g, 0, by + y, zf);
      await tick(); add(zl([[R * .955, -.1], [R * .97, .012, .006], [R * 1.10, .022, .010], [R * 1.12, 0]], { seg: 120 }), M.edge, u); const hl = add(zl([[R * 1.12, .002], [R * 1.125, .024, .006], [R * 1.17, .024, .006], [R * 1.175, .0]], { seg: 120 }), halo, u); hl.castShadow = false;
      await tick(); for (let i = 0; i < 8; i++) { const a = (i + .5) * Math.PI / 4; const sc = grp(u, Math.sin(a) * R * 1.045, Math.cos(a) * R * 1.045, .018); add(zl([[.032 * R + .008, 0], [.032 * R + .008, .012, .004], [.016 * R, .012], [.015 * R, .004], [0, .004]], { seg: 20 }), M.steel, sc); }
      await tick(); const roll = Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return [R * (.96 - .09 + .09 * Math.cos(a)) + .0, Math.sin(a) * R * .085 - .01]; }), sr = add(zl(roll, { seg: 120 }), M.rubber, u);
      await tick(); const c = grp(u), pr = [[R * .80, -.012]]; for (let i = 1; i <= 14; i++) { const k = i / 14; pr.push([R * lerp(.80, .26, k), -.012 - R * .34 * (1 - (1 - k) ** 1.7) * .92]); } add(zl(pr, { seg: 120 }), M.cone, c); add(zl([[R * .815, -.02], [R * .80, .004, .004], [R * .775, -.016]], { seg: 120 }), M.dark, c);
      await tick(); if (R > .7) add(zl([[R * .27, -R * .32], [R * .25, -R * .22], [R * .19, -R * .14], [R * .1, -R * .095], [0, -R * .085]], { seg: 72 }), M.gloss, c); else add(zl([[R * .21, -R * .35], [R * .2, -R * .1, .02], [R * .11, R * .02, .05], [0, R * .07]], { seg: 64 }), M.copper, u);
      cones.push({ c, sr, amp, s }); }; await drv(.98, Y.a, 1); await drv(.98, Y.b, 1); await drv(.62, Y.m, .16);
    { const u = grp(g, 0, by + Y.t, zf); add(zl([[.42, 0], [.42, .02, .008], [.36, .02, .02], [.20, -.05, .03], [.135, -.052]], { seg: 96 }), M.edge, u); const dm = Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI / 2; return [.135 * Math.cos(a), -.05 + .075 * Math.sin(a)]; }); add(zl(dm, { seg: 48 }), M.copper, u); }
    await tick(); add(FACE(block(.5, .07, .012, .003, .005).rotateX(-Math.PI / 2)), M.brass, g, 0, by + 5.96, zf - .02); return g; };
  await tick(); await speaker(-1); await tick(); await speaker(1);

  // ——— Ламповый усилитель ———
  const A = grp(root, 6.5, 0, .1), heat = lamp('#ff7a24', 5), tubes = [];
  await tick(); add(prism(rrect(3.4, 2.4, .1, 10), [[-.03, .14], [0, .17, .02], [0, .78, .035], [-.05, .78]], { bottom: true }), M.gloss, A); await tick(); add(prism(rrect(3.41, 2.41, .1, 10), [[0, .69], [.004, .695, .003], [.004, .715, .003], [0, .72]], { top: false }), M.brass, A);
  await tick(); for (const s of [-1, 1]) add(block(.14, .74, 2.5, .03, .04), M.ampW, A, s * 1.76, .1, 0); const af = lathe([[0, 0], [.16, 0, .02], [.18, .14, .02], [0, .15]], { seg: 40 }); await tick(); for (const x of [-1.4, 1.4]) for (const z of [-.9, .9]) add(af, M.spun, A, x, 0, z);
  add(FACE(prism(rrect(3.3, .52, .05, 6), [[0, 0], [0, .03, .01], [-.01, .03]])), M.brushD, A, 0, .465, 1.19);
  await tick(); const face = art.vuFace(), needles = [-.42, .42].map(x => { const u = grp(A, x, .465, 1.2); add(FACE(prism(rrect(.70, .44, .03, 6), [[0, 0], [0, .05, .008], [-.012, .05]], { holes: [{ o: rrect(.64, .38, .02, 5), pts: [[0, .0], [0, .05, .006], [.008, .05]] }] })), M.brass, u); const fm = M['vu' + x] = mat({ map: face, roughness: .8, emissive: 0xffffff, emissiveMap: face, emissiveIntensity: .5 }, [], { key: 'vu' }); add(new THREE.PlaneGeometry(.64, .39), fm, u, 0, 0, .024); const n = grp(u, 0, -.20, .034); const nb = block(.007, .30, .003, .0005, .001); add(nb, M.red, n, 0, .02, 0); add(zl([[.05, 0], [.05, .012, .004], [0, .014]], { seg: 24 }), M.black, u, 0, -.185, .034); const gl = add(new THREE.PlaneGeometry(.64, .38), M.glass, u, 0, 0, .046); gl.castShadow = false; gl.renderOrder = 5; return n; });
  await tick(); const vk = grp(A, 1.26, .465, 1.22); add(zl([[.2, 0], [.2, .012, .004], [.175, .02, .004], [.175, .2, .015], [.155, .205, .004], [0, .2]], { knurl: { n: 60, a: .003, y0: .03, y1: .18 } }), M.spunZ, vk, 0, 0, 0, 'vol'); await tick(); add(FACE(prism(rrect(.014, .07, .005, 3, 0, -.12), [[0, .2], [0, .2065]])), M.red, vk);
  const pwr = lamp('#ff8a30', 4); await tick(); add(zl([[.05, 0], [.05, .02, .01], [0, .034]], { seg: 28 }), pwr, A, -1.02, .465, 1.22); add(zl([[.1, 0], [.1, .012, .004], [.06, .02], [.045, .13, .01], [0, .135]], { seg: 36 }), M.brass, A, -1.35, .465, 1.22, 'power');
  await tick(); for (const [x, w] of [[-1.08, .82], [0, .95], [1.08, .82]]) { await tick(); add(block(w, .92, .86, .03, .06), M.baffle, A, x, .775, -.62); add(block(w + .06, .06, .92, .012, .07), M.gloss, A, x, 1.69, -.62); await tick(); for (const a of [-1, 1]) for (const b of [-1, 1]) P.screw(A, x + a * (w / 2 - .06), 1.75, -.62 + b * .36, .035, M.brass); }
  await tick(); const bulb = (x, z, R, H) => { const g = grp(A, x, .775, z); add(lathe([[R * 1.25, 0], [R * 1.25, .02, .006], [R * 1.08, .03, .006], [R * 1.04, H * .22, .02], [R * .8, H * .24]], { seg: 56 }), M.black, g); add(lathe([[R * 1.06, H * .17], [R * 1.08, H * .175, .004], [R * 1.08, H * .22, .004], [R * 1.0, H * .235]], { seg: 56 }), M.brass, g);
    const gp = [[R * .84, H * .22], [R * .98, H * .32, R * .2]], ty = H - R * 1.02; for (let i = 0; i <= 14; i++) { const a = i / 14 * 1.42; gp.push([R * Math.cos(a), ty + R * .98 * Math.sin(a)]); } gp.push([R * .13, H * .985], [R * .10, H * 1.03, R * .06], [0, H * 1.045]);
    const gl = add(lathe(gp, { seg: 72 }), M.glass, g); gl.castShadow = false; gl.renderOrder = 4;
    add(block(R * 1.1, H * .42, R * .62, .008, .04), M.plateG, g, 0, H * .33, 0); for (const s of [-1, 1]) { add(block(.012, H * .44, R * .8, .003, .004), M.plateG, g, s * R * .62, H * .32, 0); add(new THREE.CylinderGeometry(.008, .008, H * .56, 8), M.copper, g, s * R * .3, H * .53, R * .40); }
    for (const y of [.30, .77]) { add(lathe([[0, 0], [R * .8, 0, .003], [R * .8, .012, .003], [0, .012]], { seg: 36 }), M.mica, g, 0, H * y, 0); } add(new THREE.CylinderGeometry(R * .17, R * .17, H * .035, 14), heat, g, 0, H * .795, 0).castShadow = false; add(new THREE.CylinderGeometry(R * .20, R * .20, H * .035, 14), heat, g, 0, H * .285, R * .1).castShadow = false; add(block(R * .9, H * .012, .01, .001, .002), heat, g, 0, H * .322, R * .33).castShadow = false;
    const cp = []; for (let i = 0; i <= 10; i++) { const a = .42 + i / 10 * 1.0; cp.push([R * .95 * Math.cos(a), ty + R * .93 * Math.sin(a)]); } add(lathe(cp, { seg: 64 }), M.getter, g); tubes.push(g); };
  await tick(); for (const x of [-1.2, -.4, .4, 1.2]) await tick(), bulb(x, .42, .25, 1.12); for (const x of [-.8, 0, .8]) await tick(), bulb(x, .92, .12, .56);

  // ——— Настольная лампа-гриб ———
  await tick(); const L = S0.lamp = grp(root, -5.9, 0, -.5); add(lathe([[0, 0], [.78, 0, .02], [.80, .08, .03], [.3, .16, .12], [.12, .5, .4], [.11, 1.9], [0, 1.95]], { seg: 96, arc: 12 }), M.brass, L, 0, 0, 0, 'lampR');
  await tick(); const om = mat({ color: 0xf4e3c8, roughness: .28, clearcoat: .8, clearcoatRoughness: .1, emissive: 0xffb469 }, [], { key: 'om' }); await tick(); const dome = [[1.18, 1.62], [1.24, 1.66, .03]]; for (let i = 1; i <= 16; i++) { await tick(); const a = i / 16 * Math.PI / 2; dome.push([1.24 * Math.cos(a), 1.66 + 1.0 * Math.sin(a)]); } await tick(); add(lathe(dome, { seg: 128 }), om, L, 0, 0, 0, 'lampR'); add(lathe([[1.2, 1.63], [.12, 1.72]], { seg: 96 }), om, L); await tick(); add(lathe([[.05, 2.65], [.05, 2.70, .01], [.02, 2.74, .02], [0, 2.75]], { seg: 24 }), M.brass, L);

  await tick(); const st = { lamp: 1, l: 0, warm: 0, n: [0, 0], x: 0 }, v = new THREE.Vector3();
  const ctx = { root, add, grp, zl, M, FL, S0, L, om, halo, st, hit, rugs, floor, P, heat, FY }, DC = (await decor(ctx)); await tick(); const T = { setStyle: DC.set, root, hit, floor, st, M, FL,
    views: { all: [[3.4, 2.7, 28.5], [0, -.75, 0]], cat: [[3.2, 1.9, 8.6], [0, -4.6, 0]], left: [[-4.6, .5, 12.4], [-10.6, -.9, 0]], amp: [[4.6, 2.35, 7.2], [6.35, .75, .2]], tubes: [[7.6, 1.5, 4.3], [6.4, 1.15, .4]], shelf: [[16.9, .4, 25.5], [16.9, -1.15, 0]], deck: [[2.2, 4.3, 9.4], [.02, .9, -.35]], low: [[-9.5, -4.2, 16], [2.2, -1.4, -1]] },
    light(S, dt, g, acc, snd, down, time) {
      const on = S.power; st.l = damp(st.l, st.lamp, 5, dt); st.warm = damp(st.warm, on, .9, dt); om.emissiveIntensity = st.l * 1.9; M.plateG.emissiveIntensity = st.warm * .07; heat.set(st.warm * (1 + .05 * Math.sin(time * 9))); pwr.set(on);
      const lum = on * (.6 + S.bass * .7); for (let i = 8; i < 12; i++) U.uEp.value[i].w = 0; halo.userData.c.setRGB(...acc); halo.set(g * lum * 2.6);
      // диффузоры ходят по басу: ход берём из самой записи
      const t = S.pos, x = down ? snd.bass(t) * Math.sin(t * 6.2832 * 27) * .6 + (snd.bass(t) - .25) * .75 : 0; st.x = damp(st.x, x * snd.vol * 1.1, 60, dt); for (const c of cones) { c.c.position.z = st.x * .075 * c.amp; c.sr.position.z = st.x * .038 * c.amp; }
      needles.forEach((n, i) => { const l = down ? snd.loudAt(t - i * .02) * (.35 + .8 * snd.vol) : 0; st.n[i] = damp(st.n[i], l, l > st.n[i] ? 14 : 5, dt); n.rotation.z = .78 - 1.5 * Math.min(1.05, st.n[i]); }); for (const x of [-.42, .42]) M['vu' + x].emissiveIntensity = .05 + on * .55; vk.rotation.z = -(-135 + 270 * snd.vol) * Math.PI / 180;
      const E = U.uEp.value, C = U.uEc.value; v.set(...acc); const put = (i, x, y, z, r, k) => { E[i].set(x, y, z, r); C[i].copy(v).addScalar(.12 * Math.max(v.x, v.y, v.z)).multiplyScalar(k); };
      const w = g * lum * 52; put(0, -11.3, -3.2, -1.0, .5, w); put(1, 11.3, -3.2, -1.0, .5, w); put(2, -11.3, 1.9, -1.0, .5, w); put(3, 11.3, 1.9, -1.0, .5, w); put(6, -4.6, -5.2, .2, 3.2, g * lum * 15); put(7, 4.6, -5.2, .2, 3.2, g * lum * 15);
      E[4].set(6.5, 1.3, .55, .12); C[4].set(1, .36, .08).multiplyScalar(st.warm * .55); E[5].set(-5.9, 1.55, -.5, .3); C[5].set(1, .62, .30).multiplyScalar(st.l * 5.0); DC.light({ E, C, put, acc: v, g, lum, l: st.l, on });
    } }; return T;
}
