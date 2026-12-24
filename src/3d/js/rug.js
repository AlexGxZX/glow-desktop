// Ковёр на стене: узор по узелкам, настоящий ворс (короткий ход луча по высоте), провисание на гвоздях, бахрома.
import * as THREE from './lib/three.module.js';
import { tick, crawl } from './slice.js';
import { lathe, tube, merge, at } from './geo.js';
import { mat, blit } from './mats.js';
import { tx } from './art.js';
import { canvas, tiles } from './hd.js';

export const RUG = { w: 17.1, h: 9.69, y: 3.75, c: .0285 };
const { PI, sin, cos, abs, min, max, floor, hypot } = Math, rng = s => () => (s = s * 16807 % 2147483647) / 2147483647;
const C = { red: '#7d1219', deep: '#4d0a10', wine: '#5e0d15', cream: '#d8bd8b', navy: '#141d38', green: '#3c5b3e', gold: '#b27d2c', rose: '#c05a52', sky: '#5d7f93', ink: '#120b0d' };

function* pattern() {
  const K = 2, W = Math.round(RUG.w / RUG.c) * K, H = Math.round(RUG.h / RUG.c) * K, [c, g] = canvas(W, H); g.scale(W / 1710, H / 969); const w = 1710, h = 969;
  const petal = (x, y, a, l, b, col) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(l * .25, -b, l * .8, -b * .9, l, 0); g.bezierCurveTo(l * .8, b * .9, l * .25, b, 0, 0); g.fill(); g.restore(); };
  const flower = (x, y, r, n, a, cs) => { cs.forEach((col, k) => { const q = r * (1 - k * .27); for (let i = 0; i < n; i++) petal(x, y, a + (i + (k % 2) * .5) / n * 2 * PI, q, q * 1.5 / n * 1.25, col); }); g.fillStyle = C.gold; g.beginPath(); g.arc(x, y, r * .17, 0, 7); g.fill(); };
  const leaf = (x, y, a, l, col = C.green) => { petal(x, y, a, l, l * .26, C.ink); petal(x + cos(a) * l * .08, y + sin(a) * l * .08, a, l * .82, l * .17, col); };
  const stem = (p, col, t) => { g.strokeStyle = col; g.lineWidth = t; g.lineCap = 'round'; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 4) g.quadraticCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3]); g.stroke(); };
  const lobed = (cx, cy, rx, ry, n, d, col) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= 360; i++) { const a = i / 360 * 2 * PI, k = 1 - d * (1 - abs(sin(a * n / 2)) ** .7); g.lineTo(cx + cos(a) * rx * k, cy + sin(a) * ry * k); } g.fill(); };
  const quad = f => { for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { g.save(); g.translate(w / 2, h / 2); g.scale(a, b); f(); g.restore(); } }; // четверть рисунка отражается, как в станке
  const frame = (d, t, col) => { g.fillStyle = col; g.fillRect(d, d, w - 2 * d, t); g.fillRect(d, h - d - t, w - 2 * d, t); g.fillRect(d, d, t, h - 2 * d); g.fillRect(w - d - t, d, t, h - 2 * d); };
  g.fillStyle = C.red; g.fillRect(0, 0, w, h);
  // поле: мелкая сетка веточек
  yield; quad(() => { for (let i = 0; i < 9; i++) for (let j = 0; j < 6; j++) { const x = 40 + i * 78 + (j % 2) * 39, y = 34 + j * 66; if (x > 690 || y > 330) continue; stem([x - 26, y + 12, x, y - 16, x + 26, y + 8], C.deep, 5); leaf(x - 18, y + 4, 2.4, 20); leaf(x + 14, y + 2, .5, 20, C.sky); (i + j) % 2 ? flower(x, y - 6, 15, 6, .3, [C.ink, C.rose, C.cream]) : flower(x, y - 6, 12, 5, 0, [C.ink, C.gold, C.cream]); } });
  // углы поля
  yield; quad(() => { const X = w / 2 - 152, Y = h / 2 - 152; for (const [k, col] of [[1, C.ink], [.965, C.gold], [.93, C.navy], [.70, C.ink], [.68, C.cream], [.65, C.wine]]) { g.fillStyle = col; g.beginPath(); g.moveTo(X, Y); for (let i = 0; i <= 80; i++) { const a = i / 80 * PI / 2, r = k * (1 - .10 * (1 - abs(sin(a * 5)) ** .7)); g.lineTo(X - cos(a) * 330 * r, Y - sin(a) * 236 * r); } g.fill(); }
    flower(X - 96, Y - 70, 62, 9, .2, [C.ink, C.rose, C.cream, C.red]); for (let i = 0; i < 6; i++) { const a = (i + .5) / 6 * PI / 2, x = X - cos(a) * 262, y = Y - sin(a) * 186; flower(x, y, 25, 6, a, [C.ink, i % 2 ? C.rose : C.sky, C.cream]); } for (let i = 1; i < 6; i++) { const a = i / 6 * PI / 2; leaf(X - cos(a) * 236, Y - sin(a) * 168, a + PI, 36); } });
  // медальон
  yield; for (const [k, n, d, col] of [[1.05, 16, .13, C.ink], [1.02, 16, .13, C.gold], [.985, 16, .13, C.navy], [.80, 16, .11, C.ink], [.785, 16, .11, C.cream], [.755, 16, .11, C.wine], [.53, 12, .12, C.ink], [.515, 12, .12, C.gold], [.49, 12, .12, C.green], [.33, 8, .16, C.ink], [.315, 8, .16, C.cream], [.29, 8, .16, C.red]]) lobed(w / 2, h / 2, 452 * k, 298 * k, n, d, col);
  yield; for (let i = 0; i < 16; i++) { const a = (i + .5) / 16 * 2 * PI, e = r => [w / 2 + cos(a) * 452 * r, h / 2 + sin(a) * 298 * r], [x, y] = e(.87); flower(x, y, 31, 7, a, [C.ink, i % 2 ? C.rose : C.sky, C.cream, C.red]); const b = i / 16 * 2 * PI, q = [w / 2 + cos(b) * 452 * .885, h / 2 + sin(b) * 298 * .885]; leaf(q[0], q[1], b + 1.2, 30); leaf(q[0], q[1], b - 1.2, 30); }
  yield; for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * PI, x = w / 2 + cos(a) * 292, y = h / 2 + sin(a) * 193; flower(x, y, 34, 8, a, [C.ink, C.gold, C.rose, C.cream]); const b = (i + .5) / 12 * 2 * PI; stem([w / 2 + cos(b - .12) * 292, h / 2 + sin(b - .12) * 193, w / 2 + cos(b) * 330, h / 2 + sin(b) * 218, w / 2 + cos(b + .12) * 292, h / 2 + sin(b + .12) * 193], C.cream, 4); leaf(w / 2 + cos(b) * 262, h / 2 + sin(b) * 173, b, 40, C.sky); }
  yield; for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * 2 * PI; flower(w / 2 + cos(a) * 178, h / 2 + sin(a) * 118, 26, 6, a, [C.ink, C.cream, C.rose]); } flower(w / 2, h / 2, 96, 12, 0, [C.ink, C.cream, C.rose, C.navy]);
  yield; for (const s of [-1, 1]) { const x = w / 2 + s * 545; lobed(x, h / 2, 86, 70, 8, .2, C.ink); lobed(x, h / 2, 80, 64, 8, .2, C.gold); lobed(x, h / 2, 72, 57, 8, .2, C.navy); flower(x, h / 2, 42, 8, 0, [C.ink, C.rose, C.cream]); }
  // кайма: три полосы и вьюн
  yield; frame(0, 152, C.deep); frame(10, 16, C.gold); frame(26, 4, C.ink); frame(30, 92, C.navy); frame(122, 4, C.ink); frame(126, 14, C.cream); frame(140, 5, C.ink); frame(145, 7, C.gold);
  const side = (len, f) => { const n = Math.round(len / 93), s = len / n; for (let i = 0; i < n; i++) f((i + .5) * s, i, s); };
  const band = (x0, y0, rot, len) => { g.save(); g.translate(x0, y0); g.rotate(rot); const s0 = len / Math.round(len / 93); for (let i = -1; i <= len / s0; i++) stem([i * s0, 0, (i + .5) * s0, i % 2 ? 46 : -46, (i + 1) * s0, 0], C.green, 7); side(len, (x, i, s) => { i % 2 ? flower(x, 0, 38, 8, .4, [C.ink, C.rose, C.cream, C.red]) : flower(x, 0, 33, 6, 0, [C.ink, C.gold, C.cream, C.wine]); leaf(x + s * .34, 10, -.9, 30); leaf(x + s * .66, -10, 2.2, 30, C.sky); }); g.restore(); };
  yield; band(76, 76, 0, w - 152); band(76, h - 76, 0, w - 152); band(76, 76, PI / 2, h - 152); band(w - 76, 76, PI / 2, h - 152); for (const x of [76, w - 76]) for (const y of [76, h - 76]) { g.fillStyle = C.navy; g.fillRect(x - 44, y - 44, 88, 88); flower(x, y, 44, 10, 0, [C.ink, C.cream, C.rose, C.navy]); }
  yield; for (let i = 0; i < w / 19; i++) for (const y of [133, h - 133]) { g.fillStyle = i % 2 ? C.red : C.navy; g.beginPath(); g.arc(9 + i * 19, y, 4.6, 0, 7); if (i * 19 > 126 && i * 19 < w - 140) g.fill(); } for (let i = 0; i < h / 19; i++) for (const x of [133, w - 133]) { g.fillStyle = i % 2 ? C.red : C.navy; g.beginPath(); g.arc(x, 9 + i * 19, 4.6, 0, 7); if (i * 19 > 126 && i * 19 < h - 140) g.fill(); }
  return tx(c);
}

const KN = 64; // узелков в повторяющемся куске
function bake(R, size = 2048, one = false) { // высота и наклон каждого узелка, выцветание и примятый ворс: считаются один раз
  const H = `varying vec2 v;float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}`;
  const mk = (w, h, wrap, fs) => { const rt = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: wrap, wrapT: wrap, anisotropy: 4, depthBuffer: false }), m = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: H + fs }); rt.texture.own = rt; return { rt, run: tiles(R, m, rt) }; };
  const list = [mk(size, size, THREE.RepeatWrapping, `float nw(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);const float N=420.;return mix(mix(h21(mod(i,N)),h21(mod(i+vec2(1,0),N)),f.x),mix(h21(mod(i+vec2(0,1),N)),h21(mod(i+vec2(1,1),N)),f.x),f.y);}
    float K(vec2 k){vec2 p=k;k.x+=mod(floor(k.y),2.)*.5;vec2 ci=mod(floor(k),${KN}.);float r0=h21(ci);vec2 ln=(vec2(h21(ci+3.1),h21(ci+7.7))-.5)*.42;float d=length(fract(k)-.5-ln);return (.66+.34*r0)*smoothstep(.78,.22,d)+.10*(nw(p*420./${KN}.)-.5);}
    void main(){vec2 k=v*${KN}.;float a=K(k),e=${(.0050 / RUG.c).toFixed(5)};gl_FragColor=vec4(clamp(a,0.,1.),(a-K(k+vec2(e,0.)))*.5+.5,(a-K(k+vec2(0.,e)))*.5+.5,1.);}`),
  one ? null : mk(1536, 870, THREE.ClampToEdgeWrapping, `float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){return n2(p)*.5+n2(p*2.03+7.)*.27+n2(p*4.1+3.)*.15+n2(p*8.3)*.08;}
    void main(){vec2 o=(v-.5)*vec2(${RUG.w},${RUG.h});gl_FragColor=vec4(fbm(o*.35),fbm(o*.8+9.),0.,1.);}`)]; return list;
}

export async function buildRug(M, z, P0) {
  await tick(); const root = new THREE.Group(), { w, h, y: cy, c } = RUG, X = 190, Y = 60, NAIL = 9, g = new THREE.PlaneGeometry(w, h, X, Y), P = g.attributes.position;
  // висит на гвоздях: край чуть провисает, книзу мягкие волны
  await tick(); const shape = (x, y) => { const v = .5 - y / h, t = (x / w + .5) * NAIL, sag = abs(sin((t % 1) * PI)) ** 1.3 * .10 * Math.exp(-v * 5), wave = (sin(x * 1.05 + .7) * .030 + sin(x * .43 + 2.) * .045 + sin(x * 2.3 + y * .3) * .010) * (.25 + .75 * v); return [x, y - sag, .10 + wave + .05 * Math.exp(-v * 9) * sin((t % 1) * PI)]; };
  await tick(); for (let i = 0; i < P.count; i++) P.setXYZ(i, ...shape(P.getX(i), P.getY(i))); g.computeVertexNormals();
  await tick(); const uKS = { value: 2048 }, uKn = { value: null }, [bk, bw] = bake(P0.R), knot = bk.rt.texture, wear = bw.rt.texture; await crawl(bk.run); await crawl(bw.run); await tick(); const PAT = await crawl(pattern()); uKn.value = knot; await tick(); const m = mat({ map: PAT, roughness: 1, sheen: .55, sheenRoughness: .55, sheenColor: 0x8a4a3a }, [], { key: 'rug', pre: 'uniform sampler2D uKn,uWr;uniform float uKS;', uni: { uKS, uKn, uWr: { value: wear } }, normal: `{
    vec3 vd=normalize(cameraPosition-vW); float px=max(fwidth(vO.x),fwidth(vO.y)),fz=smoothstep(.021,.006,px); vec2 q=vO.xy; float lay=1.,hh=1.; const vec2 sz=vec2(${w.toFixed(3)},${h.toFixed(3)}); const float KT=${(1 / (c * KN)).toFixed(6)}; float kl=max(0.,log2(px*KT*uKS));
    if(fz>0.){ vec2 dl=-vd.xy/max(vd.z,.22)*.0062; for(int i=0;i<9;i++){ hh=textureLod(uKn,q*KT,kl).r; if(hh>=lay)break; q+=dl; lay-=.1; } }
    vec2 kq=q/${c.toFixed(5)}; float ro=mod(floor(kq.y),2.)*.5; vec2 ci=floor(vec2(kq.x+ro,kq.y)),ku=(vec2(ci.x-ro,ci.y)+.5)*${c.toFixed(5)}/sz+.5; vec3 kc=mix(texture2D(map,vMapUv).rgb,textureLod(map,ku,0.).rgb,fz*.92);
    vec2 wr=texture2D(uWr,vO.xy/sz+.5).rg; float rn=h21(ci+1.7),ab=n1(vO.y*1.9+3.)*.16+n1(vO.y*9.)*.08+wr.r*.24; kc*=.80+ab; kc=mix(kc,vec3(dot(kc,vec3(.33))),.10+.06*rn);
    vec2 gd=(textureLod(uKn,q*KT,kl).gb-.5)*2.; normal=normalize(normal+vec3(gd,0.)*1.05*fz);
    float nap=(wr.g-.5)*.5; kc*=mix(1.,(.30+.95*lay*lay)*(.82+.36*rn),fz); kc*=1.+nap*(vd.x*.7+vd.y*.5+.4);
    diffuseColor.rgb=kc*1.12; roughnessFactor=.98; }` });
  await tick(); const o = new THREE.Mesh(g, m); o.position.set(0, cy, z); o.receiveShadow = true; root.add(o);
  // обмётка края, петли и гвозди
  await tick(); const edge = [], line = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, [x, y, zz] = shape(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); return [x, y, zz - .012]; }); await tick(); for (const [a, b, n] of [[[-w / 2, h / 2], [w / 2, h / 2], 90], [[-w / 2, -h / 2], [w / 2, -h / 2], 60], [[-w / 2, -h / 2], [-w / 2, h / 2], 30], [[w / 2, -h / 2], [w / 2, h / 2], 30]]) edge.push([tube(line(a, b, n), .036, n * 3, 8)]);
  await tick(); const em = mat({ color: 0x4a1014, roughness: .95 }, ['CLOTH']), eo = new THREE.Mesh(merge(edge), em); await tick(); eo.position.copy(o.position); eo.castShadow = eo.receiveShadow = true; root.add(eo);
  const loop = [], nails = []; await tick(); for (let i = 0; i <= NAIL; i++) { await tick(); const x = (i / NAIL - .5) * (w - .2), yy = h / 2; loop.push([new THREE.TorusGeometry(.055, .012, 8, 20), at(x, yy + .05, .06)]); await tick(); nails.push([lathe([[0, 0], [.012, 0], [.012, .2], [.042, .205, .006], [.036, .225, .01], [0, .232]], { seg: 14 }).rotateX(PI / 2), at(x, yy + .085, -.06, -.12)]); }
  await tick(); for (const [l, mm] of [[loop, em], [nails, M.gold]]) { await tick(); const q = new THREE.Mesh(merge(l), mm); q.position.copy(o.position); q.castShadow = true; root.add(q); }
  // бахрома по коротким сторонам
  await tick(); const rnd = rng(77), N = 2 * 170, tas = new THREE.InstancedMesh(merge([0, 1, 2].map(k => [tube([[0, 0, 0], [.10, -.03, .008 * (k - 1)], [.20, -.13, .012 * (k - 1)], [.26 + .02 * k, -.30 - .03 * k, .01]], .0085, 9, 5)])), mat({ color: 0xc9b78f, roughness: .95 }), N), M4 = new THREE.Matrix4();
  await tick(); for (let i = 0; i < N; i++) { await tick(); const s = i % 2 ? 1 : -1, y = ((i >> 1) + .5) / 170 * h - h / 2, [x, yy, zz] = shape(s * w / 2, y), k = .85 + rnd() * .4; await tick(); M4.compose(new THREE.Vector3(x, yy, zz), new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - .5) * .3, s < 0 ? PI + (rnd() - .5) * .2 : (rnd() - .5) * .2, (rnd() - .5) * .35 * s)), new THREE.Vector3(k, k, k)); await tick(); tas.setMatrixAt(i, M4); } await tick(); tas.position.copy(o.position); tas.receiveShadow = true; tas.frustumCulled = false; root.add(tas);
  await tick(); const hd = { size: 2048, *make(size) { const n = bake(P0.R, size, true)[0], t = n.rt.texture; yield* n.run; const old = uKn.value; uKn.value = t; uKS.value = size; hd.size = size; old.own?.dispose(); } };
  await tick(); root.userData = { hd, shape: (x, y) => { const [a, b, d] = shape(x, y - cy); return [a, b + cy, d + z]; } }; return root;
}
