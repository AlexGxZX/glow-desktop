// Стеллаж с пластинками: корешки, показ конверта в руках, путь пластинки с полки на диск и обратно.
import * as THREE from './lib/three.module.js';
import { tick } from './slice.js';
import { lathe, prism, rrect, block, at } from './geo.js';
import { mat, lamp, U, WALL_Z, SP, REC_Y, SLEEVE } from './mats.js';
import * as art from './art.js';
import * as L from './library.js';
const FACE = g => g.rotateX(Math.PI / 2), FY = -6, lerp = (a, b, k) => a + (b - a) * k, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = x => x * x * (3 - 2 * x), damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')), H = Math.PI / 2;
export const SX = 16.9, B = .16, CW = 3.52, CH = 3.38, ZB = WALL_Z + .3, DEP = 3.42, ZF = ZB + DEP, Y0 = FY + .52, W = 2 * CW + 3 * B, YT = Y0 + 3 * CH + 4 * B, R3 = 3.15;

export async function buildShelf(P, room) {
  await tick(); const root = new THREE.Group(), hit = [], M = P.M, RM = room.M; room.root.add(root);
  const add = (g, m, par = root, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; par.add(o); return o; };
  await tick(); U.uShelf.value.set(YT - B, CH + B, ZF, 0);
  const wood = mat({ color: 0xffffff, roughness: .5 }, ['WOODB', 'NICHE'], { key: 'w', flat: room.FL.cab }), woodV = mat({ color: 0xffffff, roughness: .5 }, ['WOODB', 'VERT', 'NICHE'], { key: 'w', flat: room.FL.cab }), strip = lamp('#ffffff', 2);
  // ——— Корпус ———
  await tick(); for (let i = 0; i <= 3; i++) add(block(W, B, DEP, .012, .025), wood, root, SX, Y0 + i * (CH + B), ZB + DEP / 2);
  await tick(); for (let i = 0; i <= 2; i++) add(block(B, YT - Y0 - 2 * B - .002, DEP - .02, .012, .025), woodV, root, SX + (i - 1) * (CW + B), Y0 + B + .001, ZB + DEP / 2 - .012);
  await tick(); add(block(W - .1, YT - Y0 - .1, .08, .01, .02), woodV, root, SX, Y0 + .05, ZB + .04); add(block(W - .5, Y0 - FY, DEP - .55, .01, .03), M.dark, root, SX, FY, ZB + DEP / 2 - .12);
  await tick(); for (let r = 0; r < 3; r++) for (const s of [-.5, .5]) { await tick(); const o = add(block(CW - .1, .022, .035, .004, .006), strip, root, SX + s * (CW + B), Y0 + (r + 1) * (CH + B) - .024, ZF - .06); await tick(); o.castShadow = false; }
  await tick(); const cell = i => ({ x: SX - W / 2 + B + (i % 2) * (CW + B), y: Y0 + B + (2 - (i >> 1)) * (CH + B) });

  // ——— Пластинки на полке ———
  await tick(); const sp = new L.Spines(), g0 = new THREE.BoxGeometry(R3, R3, 1), row = new THREE.InstancedBufferAttribute(new Float32Array(L.MAXN * 2), 2); await tick(); g0.setAttribute('aRow', row);
  const sm = mat({ color: 0xffffff, roughness: .5, clearcoat: .22, clearcoatRoughness: .35 }, ['NICHE'], { key: 'spine', normal: `{ float n_=floor(vRow.x+.5); if(vNO.x<-.5){ float v_=clamp(vO.z+.5,0.,1.),ed=min(v_,1.-v_); vec2 su=vec2((mod(n_,2.)+clamp(.5-vO.y/${R3},0.,1.))*.5,1.-(floor(n_*.5)+clamp(1.-v_,.06,.94))/${L.ROWS}.); diffuseColor.rgb=texture2D(uSpine,su).rgb*mix(.35,1.,smoothstep(0.,.2,ed))*vRow.y; normal=normalize(normal+w2v(vec3((v_-.5)*.9,0.,0.))); roughnessFactor=.42; } else if(abs(vNO.y)>.5)diffuseColor.rgb=vec3(.62,.59,.54)*(.55+.45*step(.3,fract(vO.z*3.)))*vRow.y; else diffuseColor.rgb*=.8*vRow.y; }` });
  await tick(); { await tick(); const o = sm.onBeforeCompile; sm.onBeforeCompile = s => { o(s); s.uniforms.uSpine = { value: sp.t }; s.vertexShader = 'attribute vec2 aRow; varying vec2 vRow;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRow=aRow;'); s.fragmentShader = 'varying vec2 vRow; uniform sampler2D uSpine;\n' + s.fragmentShader; }; }
  await tick(); const im = new THREE.InstancedMesh(g0, sm, L.MAXN); im.castShadow = im.receiveShadow = true; await tick(); im.frustumCulled = false; im.count = 0; im.userData.act = 'rec'; root.add(im); hit.push(im);
  await tick(); const ends = Array.from({ length: 6 }, () => { const g = new THREE.Group(); add(block(.04, 1.7, 1.5, .006, .02), M.dark, g); add(block(.7, .025, 1.5, .005, .02), M.dark, g, .35); root.add(g); return g; });
  // ——— Что стоит в свободных ячейках: золотой диск и стопка ———
  await tick(); const deco = [4, 5].map(i => { const c = cell(i), g = new THREE.Group(); g.position.set(c.x + CW / 2, c.y, ZF - 1.35); root.add(g); g.userData.cell = i; return g; });
  await tick(); { await tick(); const gold = mat({ color: 0xffc766, metalness: 1, roughness: .2 }, ['SPUN', 'NICHE'], { axis: [0, 1, 0] }), d = new THREE.Group(); await tick(); d.position.set(0, 1.62, 0); d.rotation.x = H - .16; add(lathe([[0, -.02], [1.36, -.02, .006], [1.37, 0, .006], [.52, .002], [.5, .012, .003], [0, .012]], { seg: 160 }), gold, d); await tick(); const [c, g] = (() => { const c = document.createElement('canvas'); c.width = c.height = 512; return [c, c.getContext('2d')]; })(); await tick(); g.fillStyle = '#17130d'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#ffd98c'; g.textAlign = 'center'; await tick(); g.font = "700 84px 'Onest',system-ui"; g.fillText('GLOW', 256, 205); g.font = "500 38px 'Onest',system-ui"; await tick(); g.fillText('100 часов музыки', 256, 345); g.beginPath(); g.arc(256, 256, 238, 0, 7); g.lineWidth = 6; await tick(); g.strokeStyle = '#ffd98c'; g.stroke(); const lb = add(new THREE.CircleGeometry(.5, 64).rotateX(-H), mat({ map: art.tx(c), roughness: .5 }, ['NICHE'], { key: 'gl' }), d, 0, .0135, 0); await tick(); lb.castShadow = false; deco[0].add(d); add(block(1.5, .16, .8, .02, .04), wood, deco[0]); for (const s of [-1, 1]) add(block(.09, .5, .16, .01, .02), wood, deco[0], s * .55, .14, .12); }
  await tick(); { await tick(); const n = 17, g = new THREE.BoxGeometry(R3, 1, R3), s = new THREE.InstancedMesh(g, mat({ color: 0xffffff, roughness: .55 }, ['NICHE'], { key: 'pl' }), n), r = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(41), col = ['#20242c', '#7b2d26', '#c9b79a', '#1f4a56', '#3b2a4a', '#ad6a2b', '#d9d6cd', '#31452f', '#8a8f98']; await tick(); let y = 0; for (let i = 0; i < n; i++) { await tick(); const h = .055 + r() * .03; s.setMatrixAt(i, at((r() - .5) * .1, y + h / 2, (r() - .5) * .1 - .28, 0, (r() - .5) * .07, 0).scale(V(1, h, 1))); await tick(); s.setColorAt(i, new THREE.Color(col[r() * 9 | 0])); y += h + .004; } await tick(); s.castShadow = s.receiveShadow = true; deco[1].add(s); const pot = mat({ color: 0xb8623d, roughness: .85 }, ['NICHE'], { key: 'pl' }), leaf = mat({ color: 0x3f7a45, roughness: .55 }, ['NICHE'], { key: 'pl' }); await tick(); add(lathe([[0, 0], [.27, 0, .03], [.36, .5, .02], [.4, .5, .02], [.4, .6, .02], [.33, .6], [.32, .5], [0, .5]], { seg: 48 }), pot, deco[1], .55, y, .35); await tick(); const cact = (x, yy, z, R, h) => { const pr = Array.from({ length: 13 }, (_, i) => { const a = i / 12; return [R * Math.sqrt(Math.max(0, 1 - Math.max(0, a * 2 - 1) ** 2)) * (.86 + .14 * Math.min(1, a * 5)), h * a]; }); const g = lathe(pr, { seg: 90 }), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const an = Math.atan2(p.getX(i), p.getZ(i)), k = 1 + .09 * Math.cos(an * 11); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } g.computeVertexNormals(); add(g, leaf, deco[1], x, yy, z); }; await tick(); cact(.55, y + .5, .35, .2, .75); cact(.72, y + .5, .45, .11, .36); }

  // ——— Два конверта «в руках»: новый и тот, что возвращается ———
  await tick(); const cnv = () => { const c = document.createElement('canvas'); c.width = c.height = 1024; return c; };
  await tick(); const hero = () => { const g = new THREE.Group(), h = { g, fc: cnv(), bc: cnv(), lc: cnv(), item: null }; h.f = art.tx(h.fc); h.b = art.tx(h.bc); h.l = art.tx(h.lc); h.edge = mat({ color: 0x222222, roughness: .55 }, [], { key: 'cv0' }); const cm = m => mat({ map: m, roughness: .42, clearcoat: .5, clearcoatRoughness: .18, emissive: 0xffffff, emissiveMap: m, emissiveIntensity: .40 }, [], { key: 'cvh' });
    h.box = add(new THREE.BoxGeometry(R3, R3, 1), h.edge, g); const pl = new THREE.PlaneGeometry(R3 - .004, R3 - .004); h.front = add(pl, cm(h.f), g); h.back = add(pl, cm(h.b), g); h.back.rotation.y = Math.PI; h.front.castShadow = h.back.castShadow = false; for (const o of [h.front, h.back, h.box]) { o.userData.act = 'held'; hit.push(o); }
    h.disc = P.record.clone(true); h.disc.rotation.set(H, 0, 0); h.disc.position.set(0, 0, 0); h.disc.children.forEach(o => { delete o.userData.act; if (o.material === M.label) o.material = mat({ map: h.l, roughness: .62 }, ['GRAIN'], { key: 'lb' }); }); g.add(h.disc); g.visible = false; root.add(g); return h; };
  await tick(); const A = hero(), O = hero();
  const load = (h, it, c) => { h.item = it; const w = it.w || .07; h.fc.getContext('2d').drawImage(c, 0, 0); h.bc.getContext('2d').drawImage(L.drawBack(it, c), 0, 0); art.drawLabel(h.lc.getContext('2d'), c, it.t); h.f.needsUpdate = h.b.needsUpdate = h.l.needsUpdate = true; h.edge.color.set(L.spineStyle(it).bg); h.box.scale.z = w; h.front.position.z = w / 2 + .0015; h.back.position.z = -w / 2 - .0015; h.g.add(h.disc); h.disc.position.set(0, 0, 0); h.disc.rotation.set(H, 0, 0); h.disc.visible = true; h.g.scale.setScalar(1); };

  // ——— Раскладка ———
  await tick(); let items = [], page = 0, hov = -1, find = '', cur = null, dirty = 2; const m4 = new THREE.Matrix4(), qs = Q(0, H, 0), v = V(), sc = V(1, 1, 1), qz = new THREE.Quaternion(), zAx = V(0, 0, 1);
  await tick(); const pages = []; let shown = [];
  function layout(first) {
    pages.length = 0; let pg = [], ci = 0, x = 0; const tot = items.reduce((a, i) => a + i.w + .005, 0), lim = CW - .1, use = tot > lim * 4 ? lim : clamp(tot / 3.6, 1, lim);
    for (const it of items) { if (x + it.w > use) { ci++; x = 0; } if (ci > 5 || pg.length >= L.MAXN) { pages.push(pg); pg = []; ci = 0; x = 0; } const c = cell(ci); it.slot = { x: c.x + .05 + x + it.w / 2, y: c.y + R3 / 2 + .004, ci }; x += it.w + .005; pg.push(it); }
    if (pg.length || !pages.length) pages.push(pg); page = Math.min(page, pages.length - 1); show(first);
  }
  function show(first) {
    const was = new Map(shown.map(i => [i, 1])); shown = pages[page]; hov = -1; sp.draw(shown); im.count = shown.length; const end = {}; let last = -1;
    shown.forEach((it, i) => { const s = it.slot; row.setXY(i, i, 1); im.setColorAt(i, new THREE.Color(L.spineStyle(it).bg)); it.k = i; it.pull ??= 0; it.dim = 1; if (first || !it.pos || !was.has(it)) { it.pos = V(s.x, s.y, 0); it.from = null; } else { it.from = it.pos.clone(); it.t = -(s.x - SX + W / 2) / W * .5 - s.ci * .06; } end[s.ci] = s.x + it.w / 2; last = Math.max(last, s.ci); });
    ends.forEach((e, i) => { const c = cell(i); e.visible = i in end && end[i] < c.x + CW - .8; if (e.visible) e.position.set(end[i] + .03, c.y, ZF - 1.35); }); for (const d of deco) d.visible = d.userData.cell > last;
    row.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; dirty = 2; T.onPage?.(); search(find);
  }
  await tick(); const depth = it => ZF - .3 - R3 / 2 - ((it.sd || 1) * 7 % 11) * .007;
  function place(it) { const p = it.pos, o = it.out ? 0 : 1; v.set(p.x, p.y, depth(it) + it.pull * .62 + (it.ez || 0)); sc.set(o, o, (it.w - .004) * o); m4.compose(v, qs, sc); im.setMatrixAt(it.k, m4); }
  await tick(); const slotPose = it => ({ p: V(it.slot?.x ?? SX, it.slot?.y ?? 0, depth(it)), q: qs.clone(), s: 1 }), onPage = it => it && shown.includes(it);
  function search(s) { find = s.trim().toLowerCase(); let n = 0; const ws = find.split(/\s+/).filter(Boolean); for (const it of items) { const h = (it.a + ' ' + it.t + ' ' + (it.y || '') + ' ' + (it.g || '') + (it.tracks ? ' ' + it.tracks.map(t => t.t).join(' ') : '')).toLowerCase(); it.hit = !!ws.length && ws.every(w => h.includes(w)); if (it.hit) n++; } if (ws.length && n && !shown.some(i => i.hit)) { const k = pages.findIndex(p => p.some(i => i.hit)); if (k >= 0) { page = k; show(true); } } dirty = 2; return n; }

  // ——— Движения: каждая задача двигается кадрами ———
  await tick(); const jobs = []; const tw = function* (d, f, e = ease) { let t = 0; while (t < d) { t += yield; f(e(clamp(t / d))); } }, all = function* (...g) { let dt = 0; const L = g.map(x => (x.next(), x)); let live = L.slice(); while (live.length) { dt = yield; live = live.filter(x => !x.next(dt).done); } }, pause = d => tw(d, () => { });
  await tick(); const pose = o => ({ p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.x });
  const move = function* (o, to, d, up = 0) { const a = pose(o); yield* tw(d, k => { const b = typeof to === 'function' ? to() : to; o.position.lerpVectors(a.p, b.p, k); o.position.y += Math.sin(k * Math.PI) * up; o.quaternion.slerpQuaternions(a.q, b.q, k); o.scale.setScalar(lerp(a.s, b.s ?? 1, k)); }); };
  await tick(); const run = g => { g.next(); jobs.push(g); };
  const hold = { yaw: 0, to: 0, tilt: 0, on: false, drag: false, vx: 0, peek: 0 };
  await tick(); const held = cam => { const d = 10.6 * Math.min(1, .268 / Math.tan(cam.fov / 2 * Math.PI / 180)), f = Math.min(1, 2 * d * Math.tan(cam.fov / 2 * Math.PI / 180) * cam.aspect / (R3 * 1.18)), o = V(cam.aspect > 1 ? -.036 * d : 0, .047 * d, -d).applyQuaternion(cam.quaternion).add(cam.position); return { p: o, q: cam.quaternion.clone().multiply(Q(hold.tilt, hold.yaw, 0)), s: f }; };
  await tick(); let cam = null, busy = false;
  const T = { root, hit, hold, L, get items() { return items; }, get page() { return page; }, get pages() { return pages.length; }, get busy() { return busy; }, get item() { return A.g.visible ? A.item : null; }, get on() { return hold.on; }, get shown() { return shown; }, A, O,
    set(list, sort) { items = list.slice().sort(L.SORT[sort][1]); for (const it of items) it.w ??= .066; layout(true); T.current(cur); },
    sort(k) { items.sort(L.SORT[k][1]); page = 0; const first = pages.length > 1; layout(first); T.current(cur); }, turn(d) { page = (page + d + pages.length) % pages.length; show(true); T.current(cur); }, search,
    hover(i) { if (hov !== i) hov = i; }, itemAt: i => shown[i],
    current(it) { if (cur && cur !== it) cur.out = false; cur = it; for (const i of items) i.out = i === it || i === (A.g.visible && A.item) || i === (O.g.visible && O.item); dirty = 2; },
    // достать с полки к глазам
    take(it, c, camera) { if (busy) return; cam = camera; const go = function* (first) { busy = true; if (!first) yield* back(.45); load(A, it, c); const from = onPage(it) ? slotPose(it) : { ...held(cam), p: held(cam).p.add(V(0, -7, 0)) }; if (onPage(it)) from.p.z += it.pull * .62; A.g.position.copy(from.p); A.g.quaternion.copy(from.q); A.g.scale.setScalar(from.s); A.g.visible = true; it.out = true; it.pull = 0; dirty = 2; hold.yaw = hold.to = hold.tilt = hold.peek = 0; hold.drag = false; T.onHold?.(it); yield* move(A.g, { ...from, p: from.p.clone().add(V(0, .02, 3.3)) }, .42); yield* move(A.g, () => held(cam), .72, .25); hold.on = true; busy = false; T.onHold?.(it); }; run(go(!A.g.visible)); },
    flip() { if (!hold.on) return; hold.to += Math.PI; T.onHold?.(A.item); }, putBack() { if (busy || !A.g.visible) return; run((function* () { busy = true; yield* back(.7); busy = false; T.onHold?.(null); })()); },
    // поставить на проигрыватель. hooks: fly(), stop(), idle(), swap(), start()
    play(old, oldC, hk) { if (busy || !hold.on) return; run((function* () {
      busy = true; hold.on = false; const it = A.item; hk.fly(); hk.stop(); const w1 = { p: V(1.75, 3.05, 1.5), q: Q(-.12, .16, 0), s: .82 };
      yield* all(move(A.g, w1, 1.9, 1.0), tw(1.2, k => { A.disc.position.x = lerp(hold.peek * 1.1, 0, k); })); while (!hk.idle()) yield;
      const rec = P.record, rp = rec.getWorldPosition(V()), top = { p: V(SP.x, REC_Y + 1.55, SP.z), q: Q(0, 0, 0) };
      { // прежняя пластинка: с диска в конверт, конверт на полку
        load(O, old, oldC); O.g.position.set(SLEEVE.x, SLEEVE.y, WALL_Z + .43); O.g.quaternion.identity(); O.g.visible = true; root.attach(O.disc); O.disc.position.copy(rp); O.disc.quaternion.copy(rec.getWorldQuaternion(new THREE.Quaternion())); rec.visible = false; P.sleeve.children.forEach(o => { if (o !== P.halo) o.visible = false; }); const w2 = V(-2.9, 3.0, .9);
        yield* all(move(O.g, { p: w2, q: Q(-.1, -.1, 0), s: .82 }, .95, .35), move(O.disc, top, .7)); yield* move(O.disc, { p: w2.clone().add(V(2.75, 0, -.02)), q: Q(-.1, -.1, 0).multiply(Q(H, 0, 0)), s: .82 }, .6, .1); O.g.attach(O.disc); yield* move(O.disc, { p: V(), q: Q(H, 0, 0), s: 1 }, .45); O.disc.visible = false;
        run((function* () { yield* move(O.g, onPage(old) ? (() => { const q = slotPose(old); q.p.z += 3.4; return q; })() : { p: V(SX, 1, 9), q: Q(0, H, 0), s: 1 }, 1.5, 1.2); if (onPage(old)) yield* move(O.g, slotPose(old), .5); O.g.visible = false; old.out = false; dirty = 2; })()); }
      // новая: из конверта на шпиндель
      yield* move(A.disc, { p: V(3.3, 0, 0), q: Q(H, 0, 0), s: 1 }, .55); root.attach(A.disc); hk.swap(it); yield* all(move(A.disc, top, .8, .25), move(A.g, { p: V(SLEEVE.x, SLEEVE.y, WALL_Z + .43), q: Q(), s: 1 }, 1.25, .5)); yield* move(A.disc, { p: rp, q: rec.getWorldQuaternion(new THREE.Quaternion()), s: 1 }, .6);
      rec.visible = true; P.sleeve.children.forEach(o => o.visible = true); A.g.add(A.disc); A.g.visible = false; busy = false; T.current(it); T.onHold?.(null); hk.start(); })()); },
    // сцену сменили посреди пути: всё на свои места
    reset() { jobs.length = 0; busy = false; hold.on = false; for (const h of [A, O]) { h.g.add(h.disc); h.g.visible = false; if (h.item) h.item.out = false; } P.record.visible = true; P.sleeve.children.forEach(o => o.visible = true); T.current(cur); T.onHold?.(null); },
    setStyle(n) {  for (const m of [wood, woodV]) { m.color.copy(RM.wood.color); m.roughness = RM.wood.roughness; } },
    light(g, lum, room, acc) { { const E = U.uEp.value, C = U.uEc.value, q = .3 + room * 1.1; E[8].set(SX - 1.5, 7.2, 7.5, 9); C[8].set(1, .80, .58).multiplyScalar(62 * q); E[9].set(SX + 6.5, 4.5, 4.5, 6); C[9].set(1, .74, .48).multiplyScalar(20 * q).addScaledVector(v.set(...acc), 14 * g * lum); } const m = Math.max(...acc, .001), k = g * lum; U.uShelf.value.w = k * 1.9 + .22 + room * .45; U.uShelfC.value.set(...acc).multiplyScalar(.8).addScalar(.2 * m).lerp(v.set(1, .78, .55), clamp(.4 - k * .25, .12, .4)); strip.userData.c.setRGB(...U.uShelfC.value.toArray()); strip.set(.25 + k * 1.1); },
    step(dt) {
      for (const j of jobs.slice()) if (j.next(dt).done) jobs.splice(jobs.indexOf(j), 1);
      if (hold.on) { if (!hold.drag) { hold.yaw = damp(hold.yaw, hold.to, 7, dt); hold.tilt = damp(hold.tilt, 0, 6, dt); } hold.peek = damp(hold.peek, 1, 3.5, dt); A.disc.position.x = hold.peek * 1.1; const h = held(cam); A.g.position.copy(h.p); A.g.quaternion.copy(h.q); A.g.scale.setScalar(h.s); }
      let ch = dirty > 0; if (dirty) dirty--; const any = !!find;
      for (const it of shown) { const to = (it.k === hov && !it.out ? 1 : 0) * .55 + (any && it.hit ? .9 : 0), d = any && !it.hit ? .22 : 1; if (Math.abs(it.pull - to) > .002) { it.pull = damp(it.pull, to, 13, dt); ch = true; } else it.pull = to; if (Math.abs(it.dim - d) > .004) { it.dim = damp(it.dim, d, 9, dt); row.setY(it.k, it.dim); row.needsUpdate = true; }
        if (it.from) { it.t += dt / 1.15; const k = ease(clamp(it.t)); it.pos.set(lerp(it.from.x, it.slot.x, ease(clamp(k * 1.5 - .25))), lerp(it.from.y, it.slot.y, ease(clamp(k * 1.5 - .25))), 0); it.ez = Math.sin(clamp(k) * Math.PI) ** .6 * (3.35 + (it.k % 9) * .12); if (it.t >= 1) { it.from = null; it.ez = 0; } ch = true; } }
      if (ch) { shown.forEach(place); im.instanceMatrix.needsUpdate = true; im.boundingSphere = null; }
    } };
  function* back(d) { hold.on = false; const it = A.item; if (onPage(it)) { const s = slotPose(it); yield* all(move(A.g, { ...s, p: s.p.clone().add(V(0, 0, 3.4)) }, d), tw(d * .6, k => { A.disc.position.x = lerp(hold.peek * 1.1, 0, k); })); yield* move(A.g, s, d * .6); } else { const p = pose(A.g); yield* move(A.g, { ...p, p: p.p.add(V(0, -8, 0)) }, d); } A.g.visible = false; if (it !== cur) it.out = false; dirty = 2; }
  return T;
}
