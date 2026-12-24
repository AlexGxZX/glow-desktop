// Коллекции кассет и катушек: полка с корешками, коробка в руках, путь к деке и обратно. Записи те же, что у полки с пластинками.
import * as THREE from './lib/three.module.js';
import { tick } from './slice.js';
import { block } from './geo.js';
import { mat } from './mats.js';
import * as art from './art.js';
import * as L from './library.js';

const lerp = (a, b, k) => a + (b - a) * k, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = x => x * x * (3 - 2 * x), damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt)), H = Math.PI / 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')), FONT = "'Onest','Segoe UI',system-ui,sans-serif";
// w, h, d: коробка в руках. Кассета лежит корешком наружу, коробка с катушкой стоит, как книга
export const KINDS = {
  tape: { w: .76, h: 1.2, d: .185, tw: 648, th: 1024, cols: 6, rows: 26, stepX: 1.27, stepY: .232, one: ['кассета', 'кассеты', 'кассет'], T: .09 },
  reel: { w: 1.96, h: 1.96, d: .21, tw: 1024, th: 1024, cols: 17, rows: 6, stepX: .222, stepY: 2.28, one: ['катушка', 'катушки', 'катушек'], T: .16 },
};
const cut = (g, s, w) => { if (g.measureText(s).width <= w) return s; while (s.length > 3 && g.measureText(s + '…').width > w) s = s.slice(0, -1).trimEnd(); return s + '…'; };
const paper = (g, k, st) => { g.fillStyle = st.bg; g.fillRect(0, 0, k.tw, k.th); g.fillStyle = st.fg; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; };
function front(g, k, it, c, st) {
  paper(g, k, st); if (k === KINDS.reel) { g.drawImage(c, 0, 0, 1024, 1024); g.fillStyle = st.bg; g.fillRect(0, 0, 1024, 74); g.fillStyle = st.fg; g.font = `700 34px ${FONT}`; g.fillText('МАГНИТНАЯ ЛЕНТА', 40, 49); g.textAlign = 'right'; g.font = `500 30px ${FONT}`; g.fillText('525 м, 19 см/с, стерео', 984, 49); return; }
  g.drawImage(c, 0, 0, 648, 648); g.font = `700 54px ${FONT}`; g.fillText(cut(g, it.t, 576), 36, 740); g.font = `500 38px ${FONT}`; g.globalAlpha = .8; g.fillText(cut(g, it.a, 576), 36, 796); g.globalAlpha = .35; for (const y of [852, 904]) g.fillRect(36, y, 576, 2); g.globalAlpha = .8; g.font = `600 30px ${FONT}`; g.fillText('C-90', 36, 978); g.textAlign = 'right'; g.fillText([it.y, 'хром'].filter(Boolean).join(', '), 612, 978); g.globalAlpha = 1;
}
function back(g, k, it, c, st) {
  if (k === KINDS.reel) return g.drawImage(L.drawBack(it, c, 'Дорожки 1 и 4, 19 см/с'), 0, 0);
  paper(g, k, st); const l = L.tracksOf(it), n = Math.ceil(l.length / 2), max = 9; [l.slice(0, n), l.slice(n)].forEach((q, s) => { if (!q.length) return; const y = 84 + s * 478; g.font = `700 40px ${FONT}`; g.fillText('Сторона ' + 'AB'[s], 36, y); g.fillRect(36, y + 18, 576, 2); g.font = `500 29px ${FONT}`; q.slice(0, max).forEach((t, i) => g.fillText(cut(g, i === max - 1 && q.length > max ? `и ещё ${q.length - max + 1}` : `${i + 1}. ${t}`, 576), 36, y + 62 + i * 41)); });
}

/** kind: tape или reel. par: сцена, at: [x, y, z, ry] левый нижний угол полки спереди, wood: материал, floor: на сколько ниже пол (0: полка висит на стене). */
export async function buildRack(kind, par, pos, wood, M, floor = 0) {
  const k = KINDS[kind], tape = kind === 'tape', N = k.cols * k.rows, W = k.cols * k.stepX + .24, HH = k.rows * k.stepY + .3, D = (tape ? k.w : k.w) + .16;
  await tick(); const root = new THREE.Group(), G = new THREE.Group(), hit = []; par.add(root); root.add(G); G.position.set(pos[0], pos[1], pos[2]); G.rotation.y = pos[3];
  const add = (g, m, p = G, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
  // ——— Корпус ———
  await tick(); for (const x of [.06, W - .06]) add(block(.12, HH + floor, D, .012, .02), wood, G, x, -floor, D / 2); for (const y of [0, HH - .12]) add(block(W - .24, .12, D, .012, .02), wood, G, W / 2, y, D / 2); add(block(W - .2, HH - .04, .05, .006, .01), M.dark, G, W / 2, .02, .03);
  await tick(); if (tape) { for (let c = 1; c < k.cols; c++) add(block(.045, HH - .24, D - .1, .006, .01), wood, G, .12 + c * k.stepX, .12, D / 2 - .02); for (let r = 1; r < k.rows; r++) add(block(W - .26, .014, D - .22, .003, .004), M.dark, G, W / 2, .12 + r * k.stepY, D / 2 - .06); }
  else { for (let r = 1; r < k.rows; r++) add(block(W - .24, .12, D - .04, .012, .02), wood, G, W / 2, r * k.stepY + .06, D / 2 - .01); if (floor) add(block(W - .24, floor - .1, D - .3, .01, .02), M.dark, G, W / 2, -floor, D / 2 - .1); }

  // ——— Корешки: одна сетка на всю полку ———
  await tick(); const sp = new L.Spines(Math.ceil(N / 2)), R = Math.ceil(N / 2), g0 = tape ? new THREE.BoxGeometry(k.h, k.d, k.w) : new THREE.BoxGeometry(k.d, k.h, k.w), row = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2); g0.setAttribute('aRow', row);
  await tick(); const u = tape ? `clamp(vO.x/${k.h.toFixed(3)}+.5,0.,1.)` : `clamp(.5-vO.y/${k.h.toFixed(3)},0.,1.)`, v = tape ? `clamp(vO.y/${k.d.toFixed(3)}+.5,0.,1.)` : `clamp(vO.x/${k.d.toFixed(3)}+.5,0.,1.)`;
  const sm = mat({ color: 0xffffff, roughness: .42, clearcoat: tape ? .8 : .15, clearcoatRoughness: .12 }, [], { key: 'rk' + kind, normal: `{ if(vNO.z>.5){ float n_=floor(vRow.x+.5),v_=${v}; vec2 su=vec2((mod(n_,2.)+${u})*.5,1.-(floor(n_*.5)+clamp(1.-v_,.05,.95))/${R}.); diffuseColor.rgb=texture2D(uSpine,su).rgb*mix(.45,1.,smoothstep(0.,.12,min(v_,1.-v_)))*vRow.y; totalEmissiveRadiance+=diffuseColor.rgb*.10; } else diffuseColor.rgb*=.75*vRow.y; }` });
  { const o = sm.onBeforeCompile; sm.onBeforeCompile = s => { o(s); s.uniforms.uSpine = { value: sp.t }; s.vertexShader = 'attribute vec2 aRow; varying vec2 vRow;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRow=aRow;'); s.fragmentShader = 'varying vec2 vRow; uniform sampler2D uSpine;\n' + s.fragmentShader; }; }
  await tick(); const im = new THREE.InstancedMesh(g0, sm, N); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.count = 0; im.userData.act = 'rec'; G.add(im); hit.push(im);

  // ——— Коробка в руках ———
  await tick(); const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, fc = cnv(k.tw, k.th), bc = cnv(k.tw, k.th), ft = art.tx(fc), bt = art.tx(bc), one = new L.Spines(1), A = new THREE.Group(); A.visible = false; A.userData.live = 1; root.add(A);
  await tick(); const edge = mat({ color: 0x222222, roughness: .5 }, [], { key: 'cv0' }), cm = t => mat({ map: t, roughness: .4, clearcoat: .7, clearcoatRoughness: .14, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .40 }, [], { key: 'cvh' });
  { const pl = new THREE.PlaneGeometry(k.w - .01, k.h - .01), sg = new THREE.PlaneGeometry(k.h - .01, k.d - .01), uv = sg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * .5); const bx = add(new THREE.BoxGeometry(k.w, k.h, k.d), edge, A), f = add(pl, cm(ft), A, 0, 0, k.d / 2 + .002), b = add(pl, cm(bt), A, 0, 0, -k.d / 2 - .002), s = add(sg, cm(one.t), A, -k.w / 2 - .002); b.rotation.y = Math.PI; s.rotation.set(0, -H, 0); s.rotateZ(-H); for (const o of [f, b, s]) o.castShadow = false; for (const o of [bx, f, b, s]) { o.userData.act = 'held'; hit.push(o); } }

  // ——— Раскладка ———
  let items = [], page = 0, shown = [], hov = -1, find = '', dirty = 2, cam = null, busy = false, item = null; const m4 = new THREE.Matrix4(), id = Q(), p0 = V(), s0 = V(), jobs = [], hold = { yaw: 0, to: 0, tilt: 0, on: false, drag: false };
  const slotQ = tape ? new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, -1), V(-1, 0, 0), V(0, 1, 0))) : Q(0, H, 0), zIn = D - .03 - k.w / 2;
  const cell = (i, n) => tape ? [.12 + (i / n | 0) * k.stepX + k.stepX / 2, .12 + (k.rows - 1 - i % n) * k.stepY + .014 + k.d / 2] : [.12 + (i % k.cols) * k.stepX + k.stepX / 2, .12 + (k.rows - 1 - (i / k.cols | 0)) * k.stepY + k.h / 2 + .004];
  // маленькая медиатека не жмётся в один столбец, а расходится по всей ширине
  const spread = () => tape && shown.length < N ? Math.max(5, Math.ceil(shown.length / k.cols)) : k.rows, pages = () => Math.max(1, Math.ceil(items.length / N));
  function show() { shown = items.slice(page * N, page * N + N); sp.draw(shown); im.count = shown.length; hov = -1; const n = spread(); shown.forEach((it, i) => { [it.x, it.y0] = cell(i, n); it.k = i; it.pull = 0; it.dim = 1; row.setXY(i, i, 1); }); row.needsUpdate = true; dirty = 2; T.onPage?.(); search(find); }
  const slot = it => { G.updateWorldMatrix(true, false); const p = V(it.x, it.y0, zIn).applyMatrix4(G.matrixWorld); return { p, q: G.getWorldQuaternion(new THREE.Quaternion()).multiply(slotQ), s: 1 }; }, out = d => V(0, 0, d).applyQuaternion(G.quaternion), onPage = it => shown.includes(it);
  const held = () => { const s = Math.max(k.h, k.w / Math.max(.4, cam.aspect) * 1.1), d = s / (1.05 * Math.tan(cam.fov * Math.PI / 360)); return { p: V(0, d * .035, -d).applyQuaternion(cam.quaternion).add(cam.position), q: cam.quaternion.clone().multiply(Q(hold.tilt, hold.yaw, 0)), s: 1 }; };
  function search(s) { find = s.trim().toLowerCase(); let n = 0; const ws = find.split(/\s+/).filter(Boolean); for (const it of items) { it.hit = !!ws.length && ws.every(w => (it.hay ??= (it.a + ' ' + it.t + ' ' + (it.y || '') + ' ' + (it.g || '') + (it.tracks ? ' ' + it.tracks.map(t => t.t).join(' ') : '')).toLowerCase()).includes(w)); if (it.hit) n++; } if (n && !shown.some(i => i.hit)) { page = Math.floor(items.findIndex(i => i.hit) / N); show(); } dirty = 2; return n; }

  // ——— Движения ———
  const tw = function* (d, f) { let t = 0; while (t < d) { t += yield; f(ease(clamp(t / d))); } }, run = g => { g.next(); jobs.push(g); };
  const move = function* (to, d, up = 0) { const a = { p: A.position.clone(), q: A.quaternion.clone(), s: A.scale.x }; yield* tw(d, e => { const b = typeof to === 'function' ? to() : to; A.position.lerpVectors(a.p, b.p, e); A.position.y += Math.sin(e * Math.PI) * up; A.quaternion.slerpQuaternions(a.q, b.q, e); A.scale.setScalar(lerp(a.s, b.s, e)); }); };
  const home = function* (d) { hold.on = false; if (onPage(item)) { const s = slot(item), f = { ...s, p: s.p.clone().add(out(k.w + .5)) }; yield* move(f, d); yield* move(s, d * .6); } else { const b = held(); b.p.y -= 8; yield* move(b, d); } A.visible = false; item.out = false; item = null; dirty = 2; };
  const T = {
    root, hit, hold, im, kind, words: k.one, get items() { return items; }, get page() { return page; }, get pages() { return pages(); }, get busy() { return busy; }, get item() { return A.visible ? item : null; }, get shown() { return shown; },
    /** list: общие записи медиатеки. У полки свои метки места, поэтому запись заворачивается, а не меняется. */
    set(list, sort) { items = list.map(b => Object.assign(Object.create(b), { b, out: false, hay: null })).sort(L.SORT[sort][1]); page = Math.min(page, pages() - 1); show(); },
    sort(s) { items.sort(L.SORT[s][1]); page = 0; show(); }, turn(d) { page = (page + d + pages()) % pages(); show(); }, search, hover(i) { hov = i; }, itemAt: i => shown[i],
    take(it, c, camera) { if (busy) return; cam = camera; run((function* () {
      busy = true; if (A.visible) yield* home(.32); item = it; const st = L.spineStyle(it); front(fc.getContext('2d'), k, it, c, st); back(bc.getContext('2d'), k, it, c, st); one.draw([it]); ft.needsUpdate = bt.needsUpdate = true; edge.color.set(st.bg); Object.assign(hold, { yaw: 0, to: 0, tilt: 0, drag: false });
      const s = onPage(it) ? slot(it) : (b => (b.p.y -= 7, b))(held()); A.position.copy(s.p); A.quaternion.copy(s.q); A.scale.setScalar(1); A.visible = true; it.out = true; dirty = 2; T.onHold?.(); if (onPage(it)) yield* move({ ...s, p: s.p.clone().add(out(k.w + .5)) }, .34); yield* move(held, .6, .1); hold.on = true; busy = false; T.onHold?.(); })()); },
    flip() { if (!hold.on) return; hold.to += Math.PI; T.onHold?.(); }, putBack() { if (busy || !A.visible) return; run((function* () { busy = true; yield* home(.5); busy = false; T.onHold?.(); })()); },
    /** К деке: to = место перед ней. Дальше запись меняет сама дека, коробка возвращается на полку. */
    play(to, done) { if (busy || !hold.on) return; run((function* () { busy = true; hold.on = false; yield* move({ p: V(...to), q: G.quaternion.clone(), s: 1 }, 1.15, .4); done(); yield* tw(.5, () => { }); yield* home(.8); busy = false; T.onHold?.(); })()); },
    reset() { jobs.length = 0; busy = hold.on = false; A.visible = false; if (item) item.out = false; item = null; dirty = 2; T.onHold?.(); },
    step(dt) {
      for (const j of jobs.slice()) if (j.next(dt).done) jobs.splice(jobs.indexOf(j), 1);
      if (hold.on) { if (!hold.drag) { hold.yaw = damp(hold.yaw, hold.to, 7, dt); hold.tilt = damp(hold.tilt, 0, 6, dt); } const h = held(); A.position.copy(h.p); A.quaternion.copy(h.q); A.scale.setScalar(1); }
      let ch = dirty > 0; if (dirty) dirty--; for (const it of shown) { const to = (it.k === hov && !it.out ? .3 : 0) + (find && it.hit ? .25 : 0), d = find && !it.hit ? .22 : 1; if (Math.abs(it.pull - to) > .002) { it.pull = damp(it.pull, to, 13, dt); ch = true; } else it.pull = to; if (Math.abs(it.dim - d) > .004) { it.dim = damp(it.dim, d, 9, dt); row.setY(it.k, it.dim); row.needsUpdate = true; } }
      if (ch) { for (const it of shown) im.setMatrixAt(it.k, m4.compose(p0.set(it.x, it.y0, zIn + it.pull), id, s0.setScalar(it.out ? 0 : 1))); im.instanceMatrix.needsUpdate = true; im.boundingSphere = null; }
    } };
  return T;
}
