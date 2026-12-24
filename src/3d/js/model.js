// Модель проигрывателя: каждая деталь — отдельное тело с фасками, зазорами и своим материалом.
import * as THREE from './lib/three.module.js';
import { lathe, prism, rrect, circle, poly, block, tube, merge, at } from './geo.js';
import { mat, led, lamp, U, SP, PLATE_Y, REC_Y, WALL_Z, BODY, SLEEVE } from './mats.js';

export const PIVOT = new THREE.Vector3(SP.x + 1.9, 1.19, SP.z - 1.0), ARM_L = 2.3, PIV_D = Math.hypot(1.9, 1.0);
const PSI0 = Math.atan2(-1.9, 1.0);
export const R_IN = 1.44, R_OUT = .62;
export const yawAt = r => PSI0 + Math.acos(Math.min(1, (PIV_D ** 2 + ARM_L ** 2 - r * r) / (2 * PIV_D * ARM_L)));
export const radiusAt = y => Math.sqrt(PIV_D ** 2 + ARM_L ** 2 - 2 * PIV_D * ARM_L * Math.cos(y - PSI0));

export function build(maps) {
  let root = new THREE.Group(); const all = new THREE.Group(), P = { hit: [], turn: root }; all.add(root);
  const M = {
    plate: mat({ color: 0x050506, roughness: .06, ior: 1.52 }, ['PLATE']),
    body: mat({ color: 0xffffff, roughness: .5, clearcoat: 1, clearcoatRoughness: .07 }, ['WOODB']),
    bodyV: mat({ color: 0xffffff, roughness: .5, clearcoat: 1, clearcoatRoughness: .07 }, ['WOODB', 'VERT']),
    seam: mat({ color: 0x020202, roughness: .8 }),
    alu: mat({ color: 0xd4d6da, metalness: 1, roughness: .31 }),
    badge: mat({ color: 0xf2e6d2, metalness: .55, roughness: .42 }),
    satin: mat({ color: 0xb4b7bd, metalness: 1, roughness: .4 }, ['GRAIN']),
    spun: mat({ color: 0xd2d4d9, metalness: 1, roughness: .3 }, ['SPUN']),
    spunZ: mat({ color: 0xb9bcc2, metalness: 1, roughness: .3 }, ['SPUN'], { axis: [0, 0, 1] }),
    brush: mat({ color: 0xc6c8cd, metalness: 1, roughness: .3 }, ['BRUSH']),
    edge: mat({ color: 0x9a9ca2, metalness: 1, roughness: .46 }),
    brushD: mat({ color: 0x4c4e54, metalness: 1, roughness: .34 }, ['BRUSH']),
    rim: mat({ color: 0xc9ccd2, metalness: 1, roughness: .26 }, ['RIM']),
    chrome: mat({ color: 0xe9ebef, metalness: 1, roughness: .055 }),
    steel: mat({ color: 0x9a9da3, metalness: 1, roughness: .2 }),
    dark: mat({ color: 0x17181b, metalness: 1, roughness: .42 }, ['GRAIN']),
    darkSpun: mat({ color: 0x2b2d32, metalness: 1, roughness: .34 }, ['SPUN']),
    black: mat({ color: 0x0b0b0c, roughness: .38 }, ['GRAIN']),
    gloss: mat({ color: 0x070708, roughness: .12 }),
    rubber: mat({ color: 0x101012, roughness: .86 }, ['RUBBER']),
    gold: mat({ color: 0xf0c060, metalness: 1, roughness: .18 }),
    white: mat({ color: 0xdedcd6, roughness: .5 }),
    ivory: mat({ color: 0xcfc6b4, roughness: .42, clearcoat: .5, clearcoatRoughness: .2 }),
    red: mat({ color: 0xa01818, roughness: .4 }), wire: ['#d8d8d8', '#c23a2c', '#2f8f4e', '#2b62c4'].map(c => mat({ color: c, roughness: .45 })),
  };
  P.M = M;
  const add = (g, m, par = root, x = 0, y = 0, z = 0, act) => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; par.add(o);
    if (act) { o.userData.act = act; P.hit.push(o); } return o;
  };
  const grp = (par, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); par.add(g); return g; };

  // ——— Корпус ———
  const out = rrect(BODY.w, BODY.d, .24, 14);
  const wellO = circle(1.69, 200, SP.x, SP.z);
  add(prism(out, [[-.11, .2], [-.07, .2, .01], [-.07, .285], [-.02, .285, .012]], { bottom: true, top: false }), M.dark);          // металлическое днище
  P.under = add(prism(out, [[-.065, .222], [-.05, .222, .006], [-.05, .262, .006], [-.065, .262]], { top: false }), led('under', 1.5)); P.under.castShadow = false;
  add(prism(out, [[-.07, .275], [0, .275, .022], [0, .655, .03], [-.035, .655, .004], [-.035, .60]], { top: false, bottom: false, arc: 8 }), M.body);
  add(prism(out, [[-.034, .60], [-.034, .625], [-.05, .625]], { top: false }), M.seam);                                         // шов между корпусом и панелью
  add(prism(out, [[-.052, .60], [-.052, .727, .002], [-.066, .741, .002], [-.08, .7405]], { top: false }), M.edge);               // алмазная грань
  P.plate = add(prism(rrect(BODY.w - .135, BODY.d - .135, .175, 14), [[-.004, .70], [-.004, PLATE_Y, .004], [-.02, PLATE_Y]], { holes: [{ o: wellO, pts: [[.022, .60], [.022, PLATE_Y - .001]] }] }), M.plate);
  P.plate.castShadow = false;
  const ringAt = (g, m) => add(g, m, root, SP.x, 0, SP.z);
  ringAt(lathe([[1.712, .70], [1.712, .747, .004], [1.69, .747, .004], [1.678, .73, .004], [1.678, .62]], { seg: 220 }), M.spun);    // кольцо колодца
  P.ringLed = ringAt(lathe([[1.677, .688], [1.677, .7, .004], [1.45, .7]], { seg: 200 }), led('ring', 1.35)); P.ringLed.castShadow = false;
  ringAt(lathe([[1.46, .72], [1.3, .72], [1.3, .70]], { seg: 96 }), M.seam);
  // ножки: точёный алюминий, резина, канавки
  const foot = lathe([[.30, .055], [.335, .055, .012], [.335, .10, .008], [.322, .108, .004], [.322, .122, .004], [.335, .13, .008], [.335, .195, .02], [.2, .2]], { seg: 80 });
  const pad = lathe([[0, 0], [.27, 0, .02], [.27, .06], [0, .06]], { seg: 64 });
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { add(foot, M.spun, root, x * 2.02, 0, z * 1.38); add(pad, M.rubber, root, x * 2.02, 0, z * 1.38); }

  // ——— Диск ———
  const plat = P.platter = grp(root, SP.x, PLATE_Y + .012, SP.z);
  add(lathe([[1.3, .004], [1.59, .004, .008], [1.628, .03, .012], [1.622, .045, .003], [1.598, .163, .003], [1.592, .186, .014], [1.555, .19, .006]], { seg: 256 }), M.rim, plat, 0, 0, 0, 'platter');
  add(lathe([[1.558, .189], [1.535, .189, .006], [1.53, .172, .004], [.2, .172]], { seg: 200 }), M.spun, plat);
  add(lathe([[1.518, .172], [1.518, .206, .012], [1.2, .206]].concat(Array.from({ length: 26 }, (_, i) => { const r = 1.49 - i * .034; return [[r, .206, .003], [r - .006, .200, .003], [r - .012, .200, .003], [r - .018, .206, .003]]; }).flat().map(q => q)).filter((q, i) => i !== 2).concat([[.56, .206, .004], [.55, .2], [0, .2]]), { seg: 160, arc: 2 }), M.rubber, plat); // мат с рёбрами
  // пластинка
  const rec = P.record = grp(plat, 0, REC_Y - PLATE_Y - .012, 0); rec.rotation.z = .0011;
  M.vinyl = mat({ color: 0x050505, roughness: .3, ior: 1.6 }, ['VINYL']);
  add(lathe([[0, -.021], [1.488, -.021, .004], [1.502, -.012, .007], [1.497, .0025, .006], [1.47, .001, .01], [1.46, 0, .004], [.56, 0, .004], [.545, -.004, .004], [.51, -.003], [0, -.003]], { seg: 256, arc: 4 }), M.vinyl, rec, 0, 0, 0, 'platter');
  M.label = mat({ map: maps.label, roughness: .62 }, ['GRAIN'], { key: 'lb' });
  const lab = new THREE.CircleGeometry(.5, 128).rotateX(-Math.PI / 2); add(lab, M.label, rec, 0, .0005, 0, 'platter');
  add(lathe([[.055, -.004], [.055, .0022, .002], [.036, .0022, .002], [.036, -.01]], { seg: 48 }), M.black, rec);
  add(lathe([[.036, -.1], [.036, .045, .003], [.034, .085, .012], [.012, .1, .01], [0, .1]], { seg: 48 }), M.chrome, plat, 0, .24, 0);

  // ——— Тонарм ———
  const base = grp(root, PIVOT.x, PLATE_Y, PIVOT.z);
  const pill = poly([[-.47, -.47, .46], [-.47, .47, .46], [.47, .47, .3], [.80, .40, .12], [.80, -.32, .12], [.47, -.47, .3]].reverse(), 14);
  add(prism(pill, [[0, -.02], [0, .035, .012], [-.02, .035]]), M.dark, base);
  add(prism(pill.map(q => [q[0] * .965 + .005, q[1] * .965, q[2], q[3]]), [[0, .03], [0, .0375], [-.004, .0375]]), M.brush, base);
  add(lathe([[.40, .03], [.40, .055, .006], [.385, .065, .004], [.385, .155, .004], [.40, .165, .004], [.40, .185, .008], [.33, .19]], { knurl: { n: 110, a: .0055, y0: .068, y1: .152 } }), M.satin, base);
  const scale = new THREE.CylinderGeometry(.3335, .3335, .075, 128, 1, true); M.heightScale = mat({ map: maps.height, roughness: .5, metalness: .2 }, [], { key: 'hs' });
  add(scale, M.heightScale, base, 0, .225, 0);
  add(lathe([[.333, .262], [.345, .262, .004], [.345, .285, .008], [.12, .285]], { seg: 128 }), M.spun, base);
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + .5; screw(base, Math.sin(a) * .235, .285, Math.cos(a) * .235, .024); }
  const yaw = P.yaw = grp(root, PIVOT.x, PIVOT.y, PIVOT.z);
  add(lathe([[.2, -.163], [.2, -.13, .008], [.15, -.12, .01], [.15, -.095, .004], [0, -.095]], { seg: 96 }), M.darkSpun, yaw);
  // вилка подвеса: две стойки с фасками, поперечина и опоры-иглы
  const yoke = prism(rrect(.075, .2, .02, 6), [[-.006, -.11], [0, -.10, .004], [0, .075, .03], [-.02, .075]], { arc: 6 });
  for (const s of [-1, 1]) {
    add(yoke, M.satin, yaw, s * .165, 0, 0);
    const cap = lathe([[0, 0], [.05, 0], [.05, .02, .006], [.026, .024, .003], [.022, .012, .002], [0, .012]], { seg: 48 }); add(cap, M.gold, yaw, s * .2025, 0, 0).rotation.z = -s * Math.PI / 2;
    add(new THREE.CylinderGeometry(.013, .013, .09, 20).rotateZ(Math.PI / 2), M.steel, yaw, s * .11, 0, 0);
  }
  add(block(.4, .028, .11, .008, .02), M.satin, yaw, 0, -.122, 0);
  const pit = P.pitch = grp(yaw);
  const zl = (p, o) => lathe(p, o).rotateX(Math.PI / 2); // ось Y -> Z
  add(zl([[0, -.1], [.082, -.1, .012], [.088, -.08, .004], [.088, .08, .004], [.082, .1, .012], [.056, .1, .004], [.056, .15, .008], [.044, .152]], { seg: 72 }), M.spunZ, pit);
  // S-образная трубка
  const T = P.tubeCurve = new THREE.CatmullRomCurve3([[0, 0, .1], [0, 0, .35], [0, 0, .62], [.012, 0, .84], [.085, 0, 1.06], [.185, 0, 1.27], [.246, -.003, 1.47], [.234, -.007, 1.64], [.2, -.011, 1.77], [.171, -.0135, 1.857]].map(p => new THREE.Vector3(...p)), false, 'catmullrom', .5);
  add(new THREE.TubeGeometry(T, 260, .0455, 36), M.chrome, pit, 0, 0, 0, 'arm');
  add(zl([[.0456, .15], [.058, .15, .004], [.058, .19, .004], [.0456, .19]], { seg: 48 }), M.gold, pit);
  // задний шток и противовес с лимбом
  add(zl([[0, -.80], [.036, -.80, .006], [.036, -.1]], { seg: 40 }), M.steel, pit);
  add(zl([[.036, -.70], [.15, -.70, .012], [.172, -.675, .008], [.172, -.62, .004], [.164, -.612, .003], [.164, -.60, .003], [.172, -.592, .004], [.172, -.44, .004], [.16, -.425, .008], [.06, -.425]], { knurl: { n: 90, a: .003, y0: -.585, y1: -.45 } }), M.spunZ, pit);
  add(zl([[.05, -.422], [.158, -.422, .006], [.158, -.345, .006], [.05, -.34]], { seg: 96 }), M.black, pit);
  M.vtf = mat({ map: maps.vtf, roughness: .5 }, [], { key: 'vtf' });
  add(new THREE.CylinderGeometry(.1585, .1585, .06, 96, 1, true).rotateX(Math.PI / 2), M.vtf, pit, 0, 0, -.384);
  // головка
  const hs = P.head = grp(pit, .0193, 0, ARM_L - .0494); hs.rotation.y = Math.atan2(-.365, .931); hs.rotation.order = 'YXZ';
  add(zl([[.03, -.475], [.052, -.475, .004], [.062, -.465, .004], [.062, -.395, .004], [.054, -.385, .004], [.036, -.385]], { knurl: { n: 48, a: .0028, y0: -.46, y1: -.40 } }), M.satin, hs, 0, -.012, 0);
  add(zl([[0, -.40], [.04, -.40], [.04, -.345, .006], [0, -.345]], { seg: 40 }), M.dark, hs, 0, -.012, 0);
  const shell = poly([[-.052, -.36, .02], [.052, -.36, .02], [.098, -.27, .05], [.098, .075, .035], [.06, .115, .03], [-.06, .115, .03], [-.098, .075, .035], [-.098, -.27, .05]], 8);
  const slot = (x) => ({ o: rrect(.03, .19, .0149, 8, x, -.045), pts: [[.004, -.04], [0, -.036, .002], [0, -.020, .002], [.004, -.0165]] });
  add(prism(shell, [[-.004, -.04], [0, -.036, .002], [0, -.021, .003], [-.005, -.0165]], { holes: [slot(-.062), slot(.062)], bottom: true }), M.dark, hs, 0, 0, 0, 'arm');
  add(prism(shell.map(q => [q[0], q[1], q[2], q[3]]), [[.0006, -.030], [.0006, -.0275]], { top: false }), M.gold, hs);
  for (const s of [-1, 1]) { screw(hs, s * .062, -.0165, -.02, .02, M.gold); add(new THREE.CylinderGeometry(.008, .008, .06, 12), M.gold, hs, s * .062, -.05, -.02); }
  add(tube([[.09, -.03, .03], [.13, -.03, .035], [.165, -.024, .05], [.2, -.002, .075], [.225, .03, .09]], .0075, 50, 14), M.chrome, hs, 0, 0, 0, 'arm'); // крючок для пальца
  add(new THREE.SphereGeometry(.0085, 16, 12), M.chrome, hs, .225, .03, .09);
  // картридж
  const ct = prism(poly([[-.078, -.17, .012], [.078, -.17, .012], [.078, .05, .012], [.05, .085, .012], [-.05, .085, .012], [-.078, .05, .012]], 5), [[-.02, -.150], [-.012, -.150, .004], [0, -.118, .008], [0, -.044, .004], [-.004, -.041]], { bottom: true });
  M.cart = mat({ color: 0x1a1a1d, roughness: .3, clearcoat: .6, clearcoatRoughness: .1 }); add(ct, M.cart, hs);
  P.stylusBody = mat({ color: 0xd04a1c, roughness: .32, clearcoat: .8, clearcoatRoughness: .12 });
  add(prism(poly([[-.05, -.03, .01], [.05, -.03, .01], [.042, .098, .014], [-.042, .098, .014]], 5), [[-.012, -.176], [0, -.166, .008], [0, -.118, .008], [-.01, -.112]], { bottom: true }), P.stylusBody, hs);
  M.logo = mat({ map: maps.cart, transparent: true, roughness: .35, metalness: .6, polygonOffset: true, polygonOffsetFactor: -2 }, [], { key: 'lg' });
  add(new THREE.PlaneGeometry(.095, .032), M.logo, hs, 0, -.078, .0858).castShadow = false;
  const cant = add(new THREE.CylinderGeometry(.0042, .0056, .098, 12), M.alu, hs, 0, -.182, .044); cant.rotation.x = Math.PI / 2 + .36; cant.position.z = .012;
  const tip = add(new THREE.ConeGeometry(.0052, .017, 8), mat({ color: 0xffffff, roughness: .02, ior: 2.4, clearcoat: 1, clearcoatRoughness: 0 }), hs, 0, -.2055, .053); tip.rotation.x = Math.PI; cant.position.set(0, -.187, .008);
  P.tip = new THREE.Object3D(); P.tip.position.set(0, -.165, .1); hs.add(P.tip);
  const wx = [-.045, -.015, .015, .045];
  wx.forEach((x, i) => {
    add(new THREE.CylinderGeometry(.0065, .0065, .05, 12).rotateX(Math.PI / 2), M.gold, hs, x, -.085, -.19);
    add(new THREE.CylinderGeometry(.0105, .0105, .04, 14).rotateX(Math.PI / 2), M.gold, hs, x, -.085, -.215);
    add(tube([[x, -.085, -.225], [x * 1.25, -.087, -.265], [x * 1.1, -.07, -.31], [x * .55, -.035, -.345], [x * .4, -.018, -.37]], .0062, 40, 10), M.wire[i], hs);
  });
  P.headLamp = lamp('#ffe2b8', 5); add(new THREE.CylinderGeometry(.009, .009, .006, 16), P.headLamp, hs, 0, -.152, .072);

  // стойка с защёлкой
  const rest = grp(root, PIVOT.x, PLATE_Y, PIVOT.z + .66);
  add(lathe([[.075, 0], [.075, .012, .004], [.034, .02, .01], [.03, .05, .02], [.03, .355]], { seg: 48 }), M.satin, rest);
  add(prism(poly([[-.075, -.03, .02], [.075, -.03, .02], [.075, .03, .02], [-.075, .03, .02]].map(q => q)), [[-.004, .35], [0, .354, .003], [0, .378, .006], [-.008, .378]], { bottom: true }), M.black, rest);
  for (const s of [-1, 1]) add(prism(rrect(.02, .05, .008, 4), [[0, .37], [0, .50, .008], [-.007, .50]]), M.black, rest, s * .064, 0, 0);
  P.clip = grp(rest, .066, .478, 0); add(tube([[0, 0, 0], [-.02, .034, 0], [-.066, .048, 0], [-.115, .03, 0], [-.142, -.006, 0]], .008, 40, 12), M.chrome, P.clip);
  // микролифт: рычаг и дуга
  const lift = grp(base, .60, .0375, .16);
  add(lathe([[.085, 0], [.085, .055, .008], [.03, .06]], { seg: 64 }), M.satin, lift);
  P.lever = grp(lift, 0, .075, 0); add(lathe([[0, -.035], [.04, -.035, .01], [.04, .035, .01], [0, .035]], { seg: 40 }).rotateZ(Math.PI / 2), M.satin, P.lever, 0, 0, 0, 'lift');
  add(tube([[0, 0, 0], [0, .035, .10], [0, .06, .22], [0, .066, .30]], .014, 40, 16), M.chrome, P.lever, 0, 0, 0, 'lift'); add(zl([[0, 0], [.02, 0, .006], [.026, .1, .018], [0, .108]], { seg: 32 }), M.black, P.lever, 0, .062, .27, 'lift');
  P.liftBar = grp(base, 0, .30, 0);
  add(tube(Array.from({ length: 13 }, (_, i) => { const a = -1.05 + i / 12 * 1.45; return [Math.sin(a) * .42, 0, Math.cos(a) * .42]; }), .013, 60, 14), M.rubber, P.liftBar);
  add(new THREE.CylinderGeometry(.013, .013, .2, 18), M.steel, P.liftBar, .16, -.1, .388);
  // антискейтинг
  P.skate = grp(base, .62, .0375, -.13); add(lathe([[.13, 0], [.13, .012, .004], [.108, .02, .004], [.108, .085, .01], [.085, .09, .005], [0, .086]], { knurl: { n: 40, a: .004, y0: .024, y1: .078 } }), M.spun, P.skate);
  add(block(.008, .003, .06, .001, .003), M.red, P.skate, 0, .087, .055);

  // ——— Органы управления ———
  const well = (o, x, z) => add(prism(o, [[.012, 0], [.012, .006, .003], [0, .006, .003], [-.001, -.05]], { top: false }), M.alu, root, x, PLATE_Y, z);
  const button = (w, h, x, z, act, m = M.brush) => { well(rrect(w + .03, h + .03, .03, 6), x, z); add(prism(rrect(w + .028, h + .028, .03, 6), [[0, .0005], [-.001, .001]]), M.seam, root, x, PLATE_Y, z); const g = grp(root, x, PLATE_Y, z); g.userData.y = PLATE_Y; add(prism(rrect(w, h, .024, 8), [[0, -.03], [0, .046, .011], [-.03, .043, .02], [-.05, .043]], { arc: 6 }), m, g, 0, 0, 0, act); return g; };
  P.bStart = button(.34, .30, -2.2, 1.54, 'start', M.brushD);
  P.startLed = lamp('#ffffff', 2.2); add(prism(rrect(.12, .014, .0069, 6), [[0, .040], [0, .0445, .001], [-.001, .0445]]), P.startLed, P.bStart, 0, 0, .085);
  P.b33 = button(.2, .13, 1.86, 1.56, 's33', M.satin); P.b45 = button(.2, .13, 2.15, 1.56, 's45', M.satin);
  P.led33 = lamp('#ffb43c', 3.4); P.led45 = lamp('#ffb43c', 3.4);
  const dot = lathe([[.013, 0], [.013, .004, .002], [0, .0052]], { seg: 24 }); add(dot, P.led33, root, 1.86, PLATE_Y, 1.445); add(dot, P.led45, root, 2.15, PLATE_Y, 1.445);
  // стробоскоп + выключатель питания
  const st = grp(root, -1.77, PLATE_Y, 1.52);
  add(lathe([[.125, 0], [.125, .014, .005], [.118, .02, .003], [.118, .11, .003], [.108, .12, .006], [0, .12]], { knurl: { n: 64, a: .0032, y0: .026, y1: .102 } }), M.spun, P.power = grp(st), 0, 0, 0, 'power');
  add(block(.01, .003, .07, .001, .004), M.gloss, P.power, 0, .1195, .062);
  const tw = grp(st, 0, .12, 0); tw.rotation.y = Math.atan2(SP.x + 1.77, SP.z - 1.52);
  add(prism(rrect(.12, .13, .03, 8), [[0, 0], [0, .125, .02], [-.03, .125]]), M.black, tw); P.strobe = lamp('#ff3a14', 7);
  add(prism(rrect(.07, .02, .008, 5), [[0, .05], [0, .10, .004], [-.004, .10]], { bottom: true }), P.strobe, tw, 0, 0, .058);
  // выдвижная лампа у иглы
  const lx = .93, lz = 1.17; P.lampPos = new THREE.Vector3(lx, PLATE_Y, lz);
  add(lathe([[.105, 0], [.105, .008, .004], [.076, .008, .003], [.076, -.05]], { seg: 64 }), M.alu, root, lx, PLATE_Y, lz);
  P.popup = grp(root, lx, PLATE_Y, lz); P.popup.rotation.y = Math.atan2(-.9, -.42);
  add(lathe([[.071, -.45], [.071, .0, .003], [.068, .006, .002], [.068, .012, .002], [.071, .018, .003], [.071, .075, .014], [0, .078]], { seg: 72 }), M.satin, P.popup, 0, 0, 0, 'lamp');
  P.popLens = lamp('#ffe9c9', 9); const pl = add(new THREE.SphereGeometry(.026, 24, 16, 0, 6.3, 0, 1.5).rotateX(Math.PI / 2), P.popLens, P.popup, 0, .036, .058); pl.castShadow = false;
  add(zl([[.026, .05], [.036, .05], [.036, .074, .004], [.027, .074, .003], [.024, .055]], { seg: 40 }), M.black, P.popup, 0, .036, 0);
  // питч-фейдер
  const fx = 2.1, fz = .52, fl = 1.3; P.fader = { x: fx, z: fz, l: fl - .22 };
  add(prism(rrect(.27, fl + .12, .05, 8), [[0, 0], [0, .008, .004], [-.012, .008]], { holes: [{ o: rrect(.05, fl, .0249, 10), pts: [[.004, -.06], [0, .004, .002], [.004, .008]] }] }), M.dark, root, fx, PLATE_Y, fz);
  add(prism(rrect(.052, fl + .002, .0255, 8), [[0, .0004], [-.001, .001]]), M.seam, root, fx, PLATE_Y, fz);
  P.pitchKnob = grp(root, fx, PLATE_Y, fz);
  add(prism(rrect(.19, .11, .016, 6), [[-.006, .02], [0, .026, .004], [0, .065, .01], [-.02, .105, .014], [-.04, .096, .02], [-.052, .094]], { arc: 6, bottom: true }), M.satin, P.pitchKnob, 0, 0, 0, 'pitch');
  add(block(.084, .002, .008, .0005, .002), M.white, P.pitchKnob, 0, .0935, 0);
  P.ledZero = lamp('#59ff9a', 3); add(dot, P.ledZero, root, fx - .17, PLATE_Y, fz);
  // адаптер 45 об/мин в гнезде
  add(lathe([[.245, 0], [.245, .008, .004], [.208, .008, .004], [.208, -.03]], { seg: 96 }), M.alu, root, -2.12, PLATE_Y, -1.47);
  add(lathe([[.196, 0], [.196, .045, .01], [.15, .056, .01], [.06, .062, .006], [.05, .05, .004], [.036, .05], [.036, .01]], { seg: 96 }), M.spun, root, -2.12, PLATE_Y, -1.47);
  // петли крышки
  for (const x of [-1.45, .35]) { add(block(.42, .11, .10, .012, .02), M.black, root, x, PLATE_Y, -1.72); add(block(.3, .012, .05, .003, .01), M.satin, root, x, PLATE_Y + .108, -1.72); }
  // буквы GLOW на передней грани
  const F = grp(root, 0, .465, BODY.d / 2), let_ = (o, holes, flat) => add(prism(o, flat ? [[0, -.01], [0, .018]] : [[0, -.01], [0, .018, .001], [-.0012, .018]], { holes }).rotateX(Math.PI / 2), M.badge, F).castShadow = false;
  const H = .052, W = .015, bar = pts => poly(pts.map(q => [q[0], -q[1], .0015]).reverse(), 2);
  const L = (x) => let_(bar([[x, H], [x + W, H], [x + W, -H + W], [x + .062, -H + W], [x + .062, -H], [x, -H]].reverse()));
  L(-.075);
  { const n = 64, o = [], inr = [], A0 = .62, A1 = Math.PI * 2, B1 = A1 - Math.asin(W / .039); for (let i = 0; i <= n; i++) { const a = A0 + i / n * (A1 - A0), b = B1 - i / n * (B1 - A0); o.push([-.2 + Math.cos(a) * .058, Math.sin(a) * .054]); inr.push([-.2 + Math.cos(b) * .043, Math.sin(b) * .039]); }
    let_(poly([...o, [-.2 - .004, 0], [-.2 - .004, -W], ...inr].map(q => [q[0], -q[1], 0]), 1), [], true); }
  { const c = circle(1, 72); const e = (a, b) => c.map(q => { const nx = q[0] / a, nz = q[1] / b, l = Math.hypot(nx, nz); return [.075 + q[0] * a, q[1] * b, nx / l, nz / l]; }); let_(e(.058, .054), [{ o: e(.043, .039), pts: [[0, -.01], [0, .018, .001], [.0012, .018]] }]); }
  let_(bar([[.17, H], [.187, H], [.205, -H + .028], [.224, H * .72], [.238, H * .72], [.257, -H + .028], [.275, H], [.292, H], [.266, -H], [.249, -H], [.231, H * .3], [.213, -H], [.196, -H]].reverse()));

  // ——— Конверт пластинки, стена, стол ———
  root = P.world = new THREE.Group(); all.add(root);
  const sl = P.sleeve = grp(root, SLEEVE.x, SLEEVE.y, WALL_Z + .43);
  M.cover = mat({ map: maps.cover, roughness: .38, clearcoat: .55, clearcoatRoughness: .16 }, [], { key: 'cv' }); M.card = mat({ color: 0x1b1a19, roughness: .7 });
  add(prism(rrect(3.15, 3.15, .02, 4), [[-.008, -.022], [0, -.016, .006], [0, .012, .006], [-.008, .0175]], { bottom: true }).rotateX(Math.PI / 2), M.card, sl);
  const cg = prism(rrect(3.138, 3.138, .02, 4), [[0, 0], [-.0005, .0005]]); { const p = cg.attributes.position, u = cg.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 3.138 + .5, p.getZ(i) / -3.138 + .5); } cg.rotateX(Math.PI / 2); 
  { const p = cg.attributes.position, u = cg.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 3.138 + .5, p.getY(i) / 3.138 + .5); }
  P.cover = add(cg, M.cover, sl, 0, 0, .0178, 'cover');
  P.halo = add(prism(rrect(2.9, 2.9, .1, 8), [[0, 0], [0, .05]], { top: false }).rotateX(Math.PI / 2), led('halo', 1.2), sl, 0, 0, -.11); P.halo.castShadow = false;
  // рейки
  const N = 116, sg = prism(rrect(.27, .2, .012, 3), [[0, -6.2], [0, 19.5]], { top: false }), slats = new THREE.InstancedMesh(sg, mat({ color: 0xffffff, roughness: .55 }, ['WOODB', 'WALL']), N);
  for (let i = 0; i < N; i++) slats.setMatrixAt(i, at((i - N / 2 + .5) * .4, 0, WALL_Z + .1)); P.slats = slats; slats.receiveShadow = true; slats.frustumCulled = false; root.add(slats);
  const back = P.back = add(new THREE.PlaneGeometry(48, 26), mat({ color: 0x0d0d0e, roughness: .95 }, ['WALL'], { key: 'bk' }), root, 0, 6.5, WALL_Z); back.castShadow = false;
  P.table = add(prism(rrect(17, 6.0, .06, 6, 0, .16), [[-.05, -.42], [0, -.38, .03], [0, 0, .035], [-.06, 0]], { arc: 6 }), mat({ color: 0xffffff, roughness: .4 }, ['TABLE'])); P.table.castShadow = false;

  // стопка пластинок справа за проигрывателем
  { const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(77), cols = ['#20242c', '#7b2d26', '#c9b79a', '#1f4a56', '#3b2a4a', '#ad6a2b', '#d9d6cd', '#31452f', '#151515', '#8a8f98', '#5b1f33', '#24365e'];
    const g = prism(rrect(.036, 3.13, .006, 2), [[-.004, 0], [0, .004, .003], [0, 3.13, .003], [-.004, 3.134]], { bottom: true }), n = 34, im = new THREE.InstancedMesh(g, mat({ color: 0xffffff, roughness: .55 }, ['GRAIN'], { key: 'sp' }), n); let x = 3.02;
    for (let i = 0; i < n; i++) { im.setMatrixAt(i, at(x, .0, -1.25 - rnd() * .05, 0, 0, -.045 + rnd() * .006)); im.setColorAt(i, new THREE.Color(cols[rnd() * cols.length | 0])); x += .0405 + rnd() * .004; } im.castShadow = im.receiveShadow = true; const sg_ = P.stackG = new THREE.Group(); root.add(sg_); sg_.add(im); P.stack = im; const wr = root; root = sg_;
    const be = (x, s) => { add(block(.03, 1.5, 1.3, .006, .02), M.dark, root, x, 0, -1.25); if (s) add(block(.5, .02, 1.3, .005, .02), M.dark, root, x + s * .25, 0, -1.25); }; be(x + .09, 1); M.art2 = mat({ map: maps.second, roughness: .4, clearcoat: .5, clearcoatRoughness: .2 }, [], { key: 'cv' }); const q = add(new THREE.PlaneGeometry(3.1, 3.1).rotateY(-Math.PI / 2), M.art2, root, 2.999 - .07, 1.565, -1.29); q.rotation.z = -.045; q.castShadow = false; root = wr; }
  // кабель
  add(tube([[1.9, .4, -1.84], [1.95, .38, -2.05], [2.05, .16, -2.2], [2.4, .05, -2.3], [3.0, .045, -2.42], [4.6, .045, -2.5]], .038, 120, 16), M.rubber, P.turn);

  P.screw = screw;
  function screw(par, x, y, z, r, m = M.steel) {
    add(lathe([[r, 0], [r, r * .55, r * .2], [r * .56, r * .55], [r * .5, r * .15], [0, r * .15]], { seg: 36 }), m, par, x, y, z);
  }
  P.root = all; return P;
}
