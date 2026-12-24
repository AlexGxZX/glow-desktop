// Сцена «Кассетник»: дека с фронтальной загрузкой, прозрачная кассета, живая лентопротяжка.
import * as THREE from './lib/three.module.js';
import { tick } from './slice.js';
import { lathe, prism, rrect, circle, poly, block, merge, at } from './geo.js';
import { mat, led, lamp, U } from './mats.js';
import * as art from './art.js';

const FACE = g => g.rotateX(Math.PI / 2), ZF = 1.3, CY = 1.01, BX = -1.33, BY = 1.18;
const lerp = (a, b, k) => a + (b - a) * k, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt)), ease = x => x * x * (3 - 2 * x);

export async function buildTape(P, maps, covers) {
  await tick(); const root = new THREE.Group(), hit = [], M = { ...P.M };
  const add = (g, m, par = root, x = 0, y = 0, z = 0, act) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; par.add(o); if (act) { o.userData.act = act; hit.push(o); } return o; };
  await tick(); const grp = (par, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); par.add(g); return g; }, zl = (p, o) => lathe(p, o).rotateX(Math.PI / 2);
  await tick(); const screwZ = (par, x, y, z, r, m = M.steel) => add(zl([[r, 0], [r, r * .5, r * .2], [r * .5, r * .5], [r * .45, r * .1], [0, r * .1]], { seg: 28 }), m, par, x, y, z);
  await tick(); M.front = mat({ color: 0x1b1c20, metalness: 1, roughness: .34 }, ['BRUSH']); M.case = mat({ color: 0x141518, metalness: .6, roughness: .5 }, ['GRAIN']);
  await tick(); M.smoke = mat({ color: 0x9aa4ad, roughness: .07, transparent: true, opacity: .16, clearcoat: 1, clearcoatRoughness: .04, depthWrite: false }, [], { key: 'gl' });
  await tick(); M.pane = mat({ color: 0x0a0c0e, roughness: .04, transparent: true, opacity: .2, clearcoat: 1, clearcoatRoughness: .02, depthWrite: false }, [], { key: 'gl' });
  await tick(); M.tape = mat({ color: 0x5a3320, metalness: .65, roughness: .3 }, ['SPUN'], { axis: [0, 0, 1] }); await tick(); M.ribbon = mat({ color: 0x3a2115, metalness: .4, roughness: .3 });
  M.felt = mat({ color: 0x15100d, roughness: .95 });

  // ——— Корпус и передняя панель ———
  await tick(); const bay = { o: rrect(1.46, 1.02, .07, 8, BX, -(BY - CY)), pts: [[.012, -.62], [.012, .07], [0, .1, .012], [-.012, .1]] }, disp = { o: rrect(1.76, .66, .04, 8, .5, -(1.33 - CY)), pts: [[.0, -.06], [0, .1, .012], [-.012, .1]] }, keys = { o: rrect(1.76, .30, .03, 8, .5, -(.62 - CY)), pts: [[0, -.12], [0, .1, .008], [-.008, .1]] };
  await tick(); add(FACE(prism(rrect(4.4, 1.7, .06, 10), [[-.03, 0], [0, .0], [0, .1, .014], [-.02, .1]], { holes: [bay, disp, keys], arc: 7 })), M.front, root, 0, CY, ZF - .1);
  await tick(); add(FACE(prism(rrect(4.4, 1.7, .06, 10), [[.0012, .012], [.0012, .02]], { top: false })), M.gold, root, 0, CY, ZF - .1);
  await tick(); { // кожух: верх, бока, зад — листами, чтобы внутри осталась ниша
    await tick(); const t = add(block(4.28, .03, 2.7, .008, .03), M.case, root, 0, CY + .785, ZF - 1.47); t.receiveShadow = true;
    await tick(); for (const s of [-1, 1]) add(block(.03, 1.58, 2.7, .008, .01), M.case, root, s * 2.125, CY - .79, ZF - 1.47);
    await tick(); add(block(4.28, 1.58, .03, .008, .01), M.case, root, 0, CY - .79, ZF - 2.81); add(block(4.28, .03, 2.7, .008, .03), M.case, root, 0, .19, ZF - 1.47);
    await tick(); const v = []; for (let r = 0; r < 3; r++) for (let i = 0; i < 34; i++) v.push([prism(rrect(.034, .52, .0165, 5), [[0, 0], [-.001, .0012]]), at(-1.75 + i * .106, CY + .8155, ZF - .75 - r * .66)]); await tick(); add(merge(v), M.seam);
    const rm = []; for (let r = 0; r < 3; r++) for (let i = 0; i < 34; i++) rm.push([prism(rrect(.034, .52, .0165, 5), [[.006, 0], [.004, .003, .001], [0, .003]], { top: false }), at(-1.75 + i * .106, CY + .815, ZF - .75 - r * .66)]); await tick(); add(merge(rm), M.case);
    for (const x of [-2.02, 2.02]) for (const z of [-.3, -2.6]) P.screw(root, x, CY + .815, ZF + z, .03);
  }
  await tick(); const foot = lathe([[.2, .02], [.23, .02, .01], [.23, .15, .015], [.15, .165]], { seg: 64 }), pad = lathe([[0, 0], [.19, 0, .01], [.19, .03], [0, .03]], { seg: 48 });
  await tick(); for (const x of [-1.8, 1.8]) for (const z of [-.35, -2.4]) { await tick(); add(foot, M.spun, root, x, 0, ZF + z); add(pad, M.rubber, root, x, 0, ZF + z); }
  await tick(); const ub = rrect(4.1, 2.6, .08, 8, 0, ZF - 1.42); const under = add(prism(ub, [[-.01, .145], [0, .15, .005], [0, .185]], { top: false, bottom: true }), led('under', 1.5)); await tick(); under.castShadow = false;
  M.print = mat({ map: art.tapePrint(4.4, 1.7, 900), transparent: true, roughness: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }, [], { key: 'lg' }); await tick(); add(new THREE.PlaneGeometry(4.4, 1.7), M.print, root, 0, CY, ZF + .0008).castShadow = false;

  // ——— Ниша ———
  await tick(); const nz = ZF - .42; add(new THREE.PlaneGeometry(1.5, 1.06), M.felt, root, BX, BY, nz - .02);
  await tick(); const glowLed = led('under', 1); glowLed.fragmentShader = `uniform sampler2D uAmb;uniform float uK,k;varying vec3 vW;void main(){vec2 u=(vW.xy-vec2(${BX.toFixed(3)},${BY.toFixed(3)}))/vec2(1.4,.96);vec3 c=texture2D(uAmb,clamp(.5+u*.7,.02,.98)).rgb;float e=1.-smoothstep(.15,.62,length(u*vec2(1.,.9)));gl_FragColor=vec4(c*uK*k*(.10+.55*e)+vec3(.006),1.);}`;
  await tick(); glowLed.uniforms.uK = { value: 0 }; const lb = add(FACE(prism(rrect(1.34, .8, .06, 6), [[0, 0], [0, .012, .005], [-.005, .012]])), glowLed, root, BX, BY + .07, nz - .02); await tick(); lb.castShadow = false;
  const spin = [-.2125, .2125].map(x => { const g = grp(root, BX + x, BY + .055, nz); add(zl([[.052, 0], [.052, .02, .006], [.034, .03, .006], [.034, .3, .01], [.012, .33, .006], [0, .33]], { seg: 36 }), M.chrome, g); for (let i = 0; i < 3; i++) add(block(.014, .16, .05, .003, .003).rotateX(Math.PI / 2), M.steel, g, Math.sin(i * 2.094) * .036, Math.cos(i * 2.094) * .036, .12).rotation.z = -i * 2.094; return g; });
  await tick(); const heads = grp(root, BX, .70, nz); add(FACE(block(1.0, .05, .16, .008, .01).rotateX(-Math.PI / 2)), M.satin, heads, 0, -.02, .14);
  await tick(); const headG = FACE(prism(poly([[-.1, -.02, .01], [.1, -.02, .01], [.1, .05, .01], [.05, .098, .03], [-.05, .098, .03], [-.1, .05, .01]].map(q => [q[0], -q[1], q[2]])), [[0, 0], [0, .2, .006], [-.006, .2]])); await tick(); add(headG, M.chrome, heads, 0, 0, .1); for (const x of [-.018, .018]) add(block(.004, .001, .15, .0004, .001), M.seam, heads, x, .0985, .2);
  await tick(); add(headG, M.gold, heads, -.24, -.01, .1).scale.set(.7, .9, 1); const pinch = [.36, -.40].map(x => { const g = grp(heads, x, .045, .1); add(zl([[.06, 0], [.062, .01, .006], [.062, .19, .006], [.02, .2]], { seg: 48 }), M.rubber, g); add(zl([[.018, 0], [.018, .225, .004], [0, .225]], { seg: 24 }), M.steel, g); return g; });
  await tick(); const caps = add(zl([[.014, 0], [.014, .33, .004], [0, .33]], { seg: 20 }), M.chrome, root, BX + .36, .868, nz);
  await tick(); for (const x of [-.62, .62]) { await tick(); screwZ(root, BX + x, 1.6, nz - .015, .022); screwZ(root, BX + x, .75, nz - .015, .022); }

  // ——— Кассета ———
  await tick(); const lcv = document.createElement('canvas'); lcv.width = 1024; lcv.height = 460; const lg = lcv.getContext('2d'), ltx = art.tx(lcv);
  await tick(); const hubH = (x, r = .058) => ({ o: circle(r, 40, x, -.055), pts: [[0, -.0], [0, .014, .003], [.003, .014]] });
  function cassette(label, live) {
    const c = new THREE.Group(), out = rrect(1.004, .638, .028, 6), W = .055;
    const plate = z => { const o = add(FACE(prism(out, [[-.004, 0], [0, 0], [0, .014, .004], [-.004, .014]], { holes: [hubH(-.2125), hubH(.2125)], bottom: true })), M.smoke, c, 0, 0, z); o.castShadow = false; return o; };
    add(FACE(prism(out, [[0, -W], [0, W]], { top: false })), M.smoke, c).castShadow = false; add(FACE(prism(rrect(.976, .61, .02, 6), [[0, -W], [0, W]], { top: false })), M.smoke, c).castShadow = false;
    plate(-W); const trap = poly([[-.375, -.319, .01], [.375, -.319, .01], [.335, -.165, .02], [-.335, -.165, .02]].map(q => [q[0], -q[1], q[2]]));
    for (const [x, y] of [[-.46, .278], [.46, .278], [-.46, -.278], [.46, -.278], [0, -.225]]) { add(zl([[.024, -W], [.024, W]], { seg: 20 }), M.smoke, c, x, y, 0).castShadow = false; screwZ(c, x, y, W + (y === -.225 ? .024 : .013), .017); }
    const hubs = [-1, 1].map(s => { const g = grp(c, s * .2125, .055, 0); add(zl([[.108, -.038], [.108, .038, .004], [.062, .044, .004], [.052, .044], [.052, -.038]], { seg: 64 }), M.white, g); for (let i = 0; i < 6; i++) add(block(.012, .022, .07, .002, .002), M.white, g, Math.sin(i * 1.0472) * .046, Math.cos(i * 1.0472) * .046, 0).rotation.z = -i * 1.0472; add(block(.03, .012, .078, .002, .003), M.red, g, .085, -.006, .002); return g; });
    const pk = zl([[0, -.032], [1, -.032, .004], [1, .032, .004], [0, .032]], { seg: 128 }), packs = [-1, 1].map(s => add(pk, M.tape, c, s * .2125, .055, 0));
    for (const s of [-1, 1]) { add(zl([[.03, -.04], [.03, -.034, .003], [.022, -.03], [.022, .03], [.03, .034, .003], [.03, .04]], { seg: 28 }), M.white, c, s * .43, -.262, 0); add(zl([[.009, -.05], [.009, .05]], { seg: 14 }), M.steel, c, s * .43, -.262, 0); }
    const rb = block(1, .003, .062, .0008, .001); rb.translate(0, -.0015, 0); const runs = [0, 1, 2].map(() => add(rb, M.ribbon, c)); const lay = (o, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0); o.rotation.z = Math.atan2(dy, dx); o.scale.x = Math.hypot(dx, dy); }; lay(runs[2], [-.43, -.285], [.43, -.285]);
    add(block(.15, .012, .05, .002, .003), M.gold, c, 0, -.262, 0); add(block(.05, .016, .04, .003, .003), M.felt, c, 0, -.278, 0);
    const lb = FACE(prism(rrect(.90, .404, .022, 6, 0, -.075), [[-.001, 0], [0, .001], [-.0008, .0016]], { holes: [{ o: rrect(.61, .155, .077, 14, 0, -.055), pts: [[0, 0], [0, .0016]] }] })); { const p = lb.attributes.position, u = lb.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / .90 + .5, (p.getY(i) - .075) / .404 + .5); }
    add(lb, mat({ map: label, roughness: .55 }, ['GRAIN'], { key: 'lb' }), c, 0, 0, W + .0145, live ? 'eject' : null);
    plate(W).renderOrder = 2; const tr = add(FACE(prism(trap, [[0, W], [0, W + .022, .006], [-.006, W + .022]])), M.smoke, c); tr.renderOrder = 3; tr.castShadow = false;
    c.userData = { hubs, packs, set(k) { const Rm = .252, r0 = .108, a = Math.sqrt(lerp(Rm * Rm, r0 * r0 + .002, k)), b = Math.sqrt(lerp(r0 * r0 + .002, Rm * Rm, k)); packs[0].scale.set(a, a, 1); packs[1].scale.set(b, b, 1); lay(runs[0], [-.2125 - a * .93, .055 - a * .36], [-.455, -.25]); lay(runs[1], [.2125 + b * .93, .055 - b * .36], [.455, -.25]); return [a, b]; } }; c.userData.set(.3); return c;
  }
  await tick(); const hinge = grp(root, BX, .69, ZF - .03), holder = grp(hinge, 0, BY + 0 - .69, -.17), tape = cassette(ltx, true); await tick(); holder.add(tape);
  // держатель и дверца
  for (const s of [-1, 1]) add(block(.03, .62, .17, .006, .008), M.dark, holder, s * .522, -.31, 0); 
  await tick(); const door = FACE(prism(rrect(1.42, .98, .06, 8), [[-.004, 0], [0, 0], [0, .045, .012], [-.02, .045]], { holes: [{ o: rrect(1.25, .82, .045, 8), pts: [[0, 0], [0, .03, .006], [.012, .045, .004], [.014, .045]] }], bottom: true, arc: 6 }));
  await tick(); add(door, M.edge, hinge, 0, BY - .69, -.012, 'eject'); const pane = add(FACE(prism(rrect(1.26, .83, .045, 8), [[0, 0], [0, .012, .003], [-.003, .012]])), M.pane, hinge, 0, BY - .69, .004); await tick(); pane.renderOrder = 6; pane.castShadow = false;

  // ——— Дисплей ———
  const vfd = new art.Vfd(); await tick(); M.vfd = mat({ color: 0x030404, roughness: .09, emissive: 0xffffff, emissiveMap: vfd.t, clearcoat: 1, clearcoatRoughness: .03 }, [], { key: 'vf' });
  await tick(); const vfdM = add(new THREE.PlaneGeometry(1.74, .627), M.vfd, root, .5, 1.33, ZF - .035); vfdM.castShadow = false;
  // дисплей перерисовывается, только пока он в кадре: вблизи 30 раз в секунду, издалека реже
  const vs = { n: -99, far: 0, a: new THREE.Vector3(), b: new THREE.Vector3() }; vfdM.onBeforeRender = (r, sc, c) => { vs.n = T.n || 0; const e = vfdM.matrixWorld.elements; vs.far = vs.a.setFromMatrixPosition(c.matrixWorld).distanceTo(vs.b.setFromMatrixPosition(vfdM.matrixWorld)) / Math.hypot(e[0], e[1], e[2]); };
  // ——— Клавиши ———
  await tick(); const act = ['eject', 'rew', 'start', 'ff', 'stop'], leds = {}, key = {}; const kb = FACE(prism(rrect(.322, .272, .016, 6), [[-.004, -.09], [0, -.09], [0, .03, .014], [-.045, .018, .05], [-.10, .015]], { arc: 7 }));
  await tick(); const tri = (x, d = 1, s = 1) => poly([[x - .026 * d * s, -.034 * s, .002], [x + .03 * d * s, 0, .002], [x - .026 * d * s, .034 * s, .002]], 2), ic = o => FACE(prism(o, [[0, 0], [0, .0035]]));
  await tick(); act.forEach((a, i) => { const g = key[a] = grp(root, -.17 + i * .335, .62, ZF); g.userData.z = ZF; add(kb, M.satinK ||= mat({ color: 0x33353b, metalness: 1, roughness: .36 }, ['GRAIN']), g, 0, 0, 0, a);
    const w = (o) => add(ic(o), M.white, g, 0, .03, .0145); if (a === 'start') w(tri(0)); if (a === 'stop') w(rrect(.058, .058, .004, 3)); if (a === 'ff') { w(tri(-.026)); w(tri(.03)); } if (a === 'rew') { w(tri(-.03, -1)); w(tri(.026, -1)); } if (a === 'eject') { w(poly([[-.036, .0, .002], [.036, .0, .002], [0, -.04, .002]], 2)); w(rrect(.072, .013, .003, 3, 0, .018)); }
    leds[a] = lamp(a === 'eject' ? '#ff7a30' : '#ffffff', 2.6); add(FACE(prism(rrect(.09, .010, .0049, 5), [[0, 0], [0, .004, .001], [-.001, .004]])), leds[a], g, 0, -.062, .013); });
  // ——— Ручки ———
  await tick(); const knob = (x, y, R, d, a, n) => { const g = grp(root, x, y, ZF); add(zl([[R * 1.12, -.005], [R * 1.12, .006, .003], [R * 1.02, .006]], { seg: 72 }), M.seam, g); add(zl([[R * .98, 0], [R, .012, .004], [R, d * .86, .006], [R * .93, d, .01], [R * .88, d, .003], [R * .86, d - .008, .003], [0, d - .008]], { knurl: { n, a: R * .012, y0: .02, y1: d * .8 } }), M.spunZ, g, 0, 0, 0, a); add(FACE(prism(rrect(.012, R * .34, .005, 4, 0, -R * .64), [[0, d - .009], [0, d - .0045]])), M.red, g); return g; };
  await tick(); const kv = knob(1.79, 1.33, .27, .2, 'vol', 96); await tick(); const k1 = knob(1.60, .63, .095, .12, 'bass', 40), k2 = knob(1.98, .63, .095, .12, 'treb', 40);
  await tick(); const dotOn = lamp('#ffffff', 2.4), dotOff = lamp('#ffffff', 0), dg = zl([[.0085, 0], [.0085, .003, .001], [0, .0035]], { seg: 14 }), dots = Array.from({ length: 31 }, (_, i) => { const a = (-135 + 9 * i) * Math.PI / 180; return add(dg, dotOff, root, 1.79 + Math.sin(a) * .318, 1.33 + Math.cos(a) * .318, ZF); });
  await tick(); const pw = grp(root, -1.86, .40, ZF); add(FACE(prism(rrect(.27, .15, .02, 6), [[.01, 0], [.01, .005, .002], [0, .005]])), M.alu, pw); await tick(); add(FACE(prism(rrect(.25, .13, .016, 6), [[0, 0], [0, .05, .012], [-.03, .047]])), M.satin, pw, 0, 0, 0, 'power'); await tick(); const pl = lamp('#ff3a14', 4); add(dg, pl, root, -1.64, .40, ZF);
  add(zl([[.078, 0], [.078, .014, .005], [.05, .02, .004], [.036, .016], [.034, -.08], [0, -.08]], { seg: 48 }), M.gold, root, -.80, .40, ZF); await tick(); add(zl([[.0365, -.05], [.0, -.05]], { seg: 24 }), M.seam, root, -.80, .40, ZF);

  // запасные кассеты на столе
  await tick(); const spares = []; for (const [n, i] of [1, 3, 2].entries()) { await tick(); const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 460; art.tapeLabel(cv.getContext('2d'), covers[i].c, covers[i].t); await tick(); const c = cassette(art.tx(cv)), pos = [[2.45, .058, 1.98, .38], [2.52, .175, 1.95, .16], [1.25, .058, 2.1, -.3]][n]; c.position.set(pos[0], pos[1], pos[2]); c.rotation.set(-Math.PI / 2, 0, 0); const g = grp(root); g.position.copy(c.position); c.position.set(0, 0, 0); g.rotation.y = pos[3]; g.add(c); c.userData.set([.05, .5, .9][n]); const hb = add(new THREE.BoxGeometry(1, .13, .64), new THREE.MeshBasicMaterial({ visible: false }), g, 0, 0, 0, 'cover' + i); hb.castShadow = false; spares.push(g); }

  // ——— Механика ———
  await tick(); const s = { door: 0, out: 0, head: 0, dir: 0, spd: 0, busy: false, angA: 0, angB: 0, jobs: [], vol: .8 };
  await tick(); const press = {}, T = {
    root, hit, s, M, tapeObj: tape,
    paint(canv, title, side) { art.tapeLabel(lg, canv, title, 1024, 460, side); ltx.needsUpdate = true; },
    press(a) { press[a] = 1; },
    // дверца открывается, кассета выходит, меняется, возвращается
    swap(apply, done) { s.busy = true; s.jobs = [['head', 0, .25], ['door', 1, .75], ['out', 1, .6], apply, ['wait', 0, .35], ['out', 0, .6], ['door', 0, .7], () => { s.busy = false; done?.(); }]; },
    toggleDoor() { const o = s.door > .5; s.busy = true; s.jobs = o ? [['door', 0, .7], () => s.busy = false] : [['head', 0, .25], ['door', 1, .8]]; return !o; },
    get closed() { return s.door < .02 && !s.busy; },
    // S — общее состояние; возвращает {down, rate}
    step(S, dt, dur) {
      let j = s.jobs[0]; if (j) { if (typeof j === 'function') { s.jobs.shift(); j(); } else { if (j.t === undefined) { j.t = 0; j.f = s[j[0]] || 0; } j.t += dt / j[2]; if (j[0] !== 'wait') s[j[0]] = lerp(j.f, j[1], ease(clamp(j.t))); if (j.t >= 1) s.jobs.shift(); } }
      const ok = T.closed && S.power, play = S.on && ok && !s.dir; if (!s.jobs.length) s.head = damp(s.head, play ? 1 : 0, 9, dt);
      s.spd = damp(s.spd, play ? 1 : s.dir && ok ? s.dir * 26 : 0, s.dir ? 3 : 8, dt); if (Math.abs(s.spd) < .002) s.spd = 0; S.pos = clamp(S.pos + s.spd * dt, 0, dur);
      if (s.dir < 0 && S.pos <= 0 || s.dir > 0 && S.pos >= dur) { s.dir = 0; s.spd = 0; } if (play && S.pos >= dur - .02) { S.on = false; S.pos = 0; T.onEnd?.(); }
      const [a, b] = tape.userData.set(S.pos / dur), v = s.spd * .475; s.angA -= v / a * dt; s.angB -= v / b * dt; const vis = s.out < .01; tape.userData.hubs[0].rotation.z = tape.userData.packs[0].rotation.z = s.angA; tape.userData.hubs[1].rotation.z = tape.userData.packs[1].rotation.z = s.angB; if (vis) { spin[0].rotation.z = s.angA; spin[1].rotation.z = s.angB; }
      hinge.rotation.x = .46 * s.door; tape.position.set(0, .05 * s.door + s.out * 1.35, 0); tape.rotation.x = 0; heads.position.y = .70 + .085 * s.head; for (const p of pinch) p.rotation.z -= s.head * v / .062 * dt; 
      for (const a in key) { const p = press[a] || 0; press[a] = Math.max(0, p - dt * 4.5); const hold = a === 'start' && S.on || a === 'ff' && s.dir > 0 || a === 'rew' && s.dir < 0 ? .014 : 0; key[a].position.z = damp(key[a].position.z, ZF - hold - (p > 0 ? .03 * Math.sin(p * Math.PI) : 0), 30, dt); }
      return { down: play && s.head > .6, rate: clamp(s.spd) };
    },
    light(S, g, e, acc, snd, info) {
      const on = S.power; glowLed.uniforms.uK.value = g * (.55 + S.bass * .8) * 2.6 * on; for (const a in leds) { const v = a === 'start' ? S.on : a === 'ff' ? s.dir > 0 : a === 'rew' ? s.dir < 0 : a === 'eject' ? s.door > .1 : 0; leds[a].userData.c.setRGB(...acc); if (a === 'eject') leds[a].userData.c.set('#ff7a30'); leds[a].set(on * (v ? 1 : .06)); }
      pl.set(on); dotOn.userData.c.setRGB(...acc); dotOn.set(on); const nv = Math.round(snd.vol * 30); dots.forEach((d, i) => d.material = i <= nv ? dotOn : dotOff); kv.rotation.z = -(-135 + 270 * snd.vol) * Math.PI / 180; k1.rotation.z = -(snd.eb || 0) / 12 * 2.35; k2.rotation.z = -(snd.et || 0) / 12 * 2.35;
      M.vfd.emissiveIntensity = on * 1.9; const L = info.down ? snd.loudAt(S.pos) * (.55 + .5 * snd.vol) : 0; if ((T.n = (T.n || 0) + 1) < 3 || T.n - vs.n < 4 && T.n % (vs.far > 14 ? 8 : vs.far > 8 ? 4 : 2) === 0) vfd.draw({ on, acc, title: info.title, time: S.pos, dur: snd.dur, mode: s.dir ? 2 : S.on ? 0 : 1, lv: [L * .92, L * (.86 + .1 * Math.sin(S.pos * 7))], spec: i => info.down ? snd.spectrum(S.pos)[i] : 0 });;
      if (info.room) return; const E = U.uEp.value, C = U.uEc.value; E[0].set(BX, BY, ZF - .22, .05); C[0].set(...acc).multiplyScalar(g * (.55 + S.bass) * .10 * on); E[1].set(.5, 1.33, ZF + .25, .12); C[1].set(...acc).multiplyScalar(.5).add(new THREE.Vector3(.15, .4, .36)).multiplyScalar(.022 * on);
    },
    setBody(b) { const c = { blk: [.018, .019, .022], sil: [.62, .63, .65], cha: [.62, .47, .30] }[b]; M.front.color.setRGB(...c); M.satinK.color.setRGB(...(b === 'blk' ? [.04, .042, .05] : c.map(v => v * .9))); M.print.color.set(b === 'blk' ? 0xffffff : 0x000000); M.case.color.set(b === 'blk' ? 0x141518 : 0x2a2a2c); },
    views: { all: [[1.5, 3.1, 8.9], [.05, .8, 0]], cass: [[-.75, 1.62, 3.85], [-1.32, 1.16, 1.0]], disp: [[1.3, 1.55, 3.95], [.55, 1.18, 1.25]], keys: [[.15, 1.35, 3.1], [.45, .74, 1.25]], knob: [[2.75, 1.65, 3.0], [1.72, 1.08, 1.25]], front: [[0, 1.15, 7.3], [0, 1.1, 0]], top: [[.3, 7.4, 3.4], [.1, .7, .1]] },
  }; await tick(); T.setBody('sil'); return T;
}
