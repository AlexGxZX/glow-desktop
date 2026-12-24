// Новый год: ёлка с гирляндой и подарками, венок, огоньки по комнате, снег за окнами, салют в полночь.
// Всё лёгкое: хвоя одной командой, лампочки одной командой, остальное склеено. Теней от ключевого света здесь нет, под ёлкой своя.
import * as THREE from './lib/three.module.js';
import { lathe, prism, rrect, circle, block, tube, merge, at } from './geo.js';
import { mat, U } from './mats.js';
import { tick } from './slice.js';
import { Batch } from './batch.js';
import { LITE } from './glow.js';
const { PI, sin, cos, min, max, hypot, exp } = Math, FY = -6, TAU = PI * 2, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), cl = (x, a = 0, b = 1) => min(b, max(a, x));
export const TREE = { x: 24.6, z: 19, h: 21.2, r: 5.1 };
const COL = [[1, .10, .05], [1, .56, .10], [.10, .85, .24], [.12, .34, 1], [1, .22, .62]], WARM = [1, .60, .24];
export const MODES = ['в такт музыке', 'плавно', 'тёплый свет', 'выключена'];
const wide = h => TREE.r * (1 - cl((h - 3) / (TREE.h - 3))) ** .92 + .12;

// веточка вдоль оси y: каждая иголка — один тонкий треугольник
function sprig(n, w) {
  const p = [], N = [], ix = [], L = 1.7; for (let i = 0; i < n; i++) { const t = (i + .5) / n, a = i * 2.39996, c = cos(a), s = sin(a) * .62, l = .46 * (1 - .42 * t), y = t * L, q = V(c * .78, .62, s * .78).normalize(), k = p.length / 3;
    p.push(-s * w - 0, y, c * w, s * w, y, -c * w, q.x * l, y + q.y * l, q.z * l); for (let j = 0; j < 3; j++) { const m = V(c, .35, s).normalize(); N.push(m.x, m.y, m.z); } ix.push(k, k + 1, k + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(ix); return g;
}
function starGeo(R, r, d) { const p = [], N = [], ix = [], a = V(), b = V(), P = Array.from({ length: 10 }, (_, i) => { const q = i % 2 ? r : R, t = i * PI / 5; return V(sin(t) * q, cos(t) * q, 0); });
  for (const s of [1, -1]) for (let i = 0; i < 10; i++) { const A = V(0, 0, d * s), B = P[s > 0 ? (i + 1) % 10 : i], C = P[s > 0 ? i : (i + 1) % 10], n = a.subVectors(B, A).cross(b.subVectors(C, A)).normalize(), k = p.length / 3; for (const v of [A, B, C]) { p.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); } ix.push(k, k + 1, k + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); g.setIndex(ix); return g; }

// Стекло в морозных узорах, снег на разной глубине и салют. Плоскость стоит перед видом из окна, поэтому снег идёт и за своим фото.
const SU = { uT: { value: 0 }, uC: { value: V(.30, .36, .48) }, uF: { value: 0 }, uS: { value: V(1, 1, 0) } };
const snowMat = (w, h, bars) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  uniforms: { ...SU, uW: { value: new THREE.Vector4(w / 2, h / 2, ...bars) } }, vertexShader: 'varying vec3 l,c;void main(){l=position;c=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 l,c;uniform float uT,uF;uniform vec3 uC;uniform vec4 uW;
  float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  void main(){vec3 d=l-c;vec2 k=d.xy/max(-d.z,.05);vec3 o=vec3(0.);float a=0.;
    for(int i=0;i<6;i++){float z=5.*pow(1.75,float(i)),g=1.5+.28*z*.5;vec2 p=l.xy+k*z;float fi=float(i);p.y+=uT*(9.5+1.5*fi);p.x+=uT*(1.2+.5*fi)+sin(uT*.5+p.y*.07+fi)*1.1;
      vec2 q=p/g+fi*17.3,e=floor(q),f=fract(q);float r=h(e),r2=h(e+31.7);vec2 m=.5+(vec2(r,r2)-.5)*.62+vec2(.10*sin(uT*1.6+r*40.),0.);float R=(.13+.10*r2)/g,x=length(f-m),b=max(fwidth(q.x),.004),s=0.;if(r<.30||x>R+b)continue;s=smoothstep(R+b,R*.3,x)*min(1.,R/b*1.4)*exp(-z*.012);o=mix(o,uC*(1.35-.12*fi),s*.85);a=max(a,s*.85);}
    if(uF>.0)for(int i=0;i<4;i++){float w=uT*.36+float(i)*.27,j=floor(w),t=fract(w)*1.7;vec2 s=vec2(j,float(i)*7.+3.);if(t>1.||h(s+5.)>uF)continue;vec2 ce=vec2((h(s)-.5)*1.5,.10+.34*h(s+2.)),p=k-ce;float R=(.17+.15*h(s+9.))*(1.-exp(-t*4.5));p.y+=.05*t*t;float r=length(p),an=atan(p.y,p.x)/6.28318*30.,id=floor(an),j2=h(vec2(id,j+float(i)));
      float y=R*(.55+.45*j2),dl=length(vec2((fract(an)-.5)*r*.21,(r-y)*mix(1.,.35,step(r,y)))),v=(exp(-dl*dl*9e4)+.12*exp(-dl*dl*6e3))*(1.-t)*(1.-t)*(.6+.4*sin(uT*30.+j2*50.)),up=0.;
      vec3 cc=.5+.5*cos(6.28318*(h(s+4.)+vec3(0.,.33,.67)));o+=mix(cc,vec3(1.,.85,.6),.2)*(v*11.+.25*exp(-r*9.)*exp(-t*7.));}
    // мороз растёт от углов каждой створки
    vec2 u=l.xy;float ex=min(uW.x-abs(u.x),min(abs(u.x-uW.z),abs(u.x+uW.z))),ey=min(uW.y-abs(u.y),abs(u.y-uW.w));float low=smoothstep(.3,-1.,u.y/uW.y),e=min(ex,ey)*.55+ex*ey*.16;if(e>.93+low*.9){gl_FragColor=vec4(o,a);return;}float nn=n(u*2.3)*.55+n(u*6.1)*.3+n(u*17.)*.15;
    float fr=smoothstep(.70+low*.9,.0,e+nn*.9-.22);float cr=abs(n(u*vec2(9.,5.)+nn*6.)-.5)*2.;fr*=.35+.65*smoothstep(.55,.0,cr);o=mix(o,uC*(1.05+.6*nn),fr*.62);a=max(a,fr*.62);gl_FragColor=vec4(o*1.,a);}` });
export function snow(par, w, h, z, bars) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), snowMat(w, h, bars)); m.position.z = z; m.renderOrder = 2; m.userData.live = 1; m.visible = false; par.add(m); return m; }

export async function build(c) {
  const root = new THREE.Group(), still = new THREE.Group(), house = c.house(), M = c.room().M, T = TREE; root.userData.live = 1; root.add(still); let sd = 20261231; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  const add = (g, m, x = 0, y = 0, z = 0, par = still) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = true; par.add(o); return o; }, put = (g, m, mt) => { const o = add(g, m); mt.decompose(o.position, o.quaternion, o.scale); return o; };

  let hat = null;
  // ——— Ветки: ярусы расходятся от ствола, концы чуть приподняты ———
  const twigs = [], tips = [], wood = [], dir = V(), up = V(0, 1, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = V();
  for (let h = 3.5, n = 0; h < T.h - .5; h += .62 + .34 * wide(h) / T.r, n++) { const R = wide(h), nb = Math.round(TAU * R / 1.55) + 4; for (let i = 0; i < nb; i++) { await tick('ёлка');
    const a = (i + (n % 2) * .5 + (rnd() - .5) * .45) / nb * TAU, r = R * (.90 + .17 * rnd()), P = t => V(T.x + cos(a) * r * t, FY + h + .55 * R * .22 - r * .30 * t * (1.55 - t) + (rnd() - .5) * .02, T.z + sin(a) * r * t), k = max(2, Math.round(r * .95)); if (r > 1.2) wood.push([new THREE.CylinderGeometry(.025, .07, r * .9, 4).translate(0, r * .45, 0), m4.clone().compose(P(0), q.setFromUnitVectors(up, dir.subVectors(P(.9), P(0)).normalize()), V(1, 1, 1))]);
    for (let j = 0; j <= k; j++) { const t = .34 + .60 * j / k, p = P(t), end = j === k; for (const s of end ? [0] : [-1, 1]) { const b = a + s * (.72 + rnd() * .25), e = min(1.12, .66 + R * .10) * (.85 + rnd() * .3); dir.set(cos(b), .05 + .22 * t + (rnd() - .5) * .3, sin(b)).normalize(); q.setFromUnitVectors(up, dir); twigs.push([p, q.clone().multiply(q2.setFromAxisAngle(up, rnd() * TAU)), e]); } }
    tips.push(P(1.12)); } }
  for (let i = 0; i < 12; i++) { const a = i * 2.4; dir.set(cos(a) * .5, 1, sin(a) * .5).normalize(); twigs.push([V(T.x, FY + T.h - 1.6 + i * .09, T.z), q.setFromUnitVectors(up, dir).clone(), .72]); }
  // венок на простенке из тех же веточек
  const wr = V(17.2, 11.4, -2.35); for (let i = 0; i < 150; i++) { const a = i / 150 * TAU, r = 1.75 + (rnd() - .5) * .42; dir.set(-sin(a) + cos(a) * (rnd() - .42) * 1.3, cos(a) + sin(a) * (rnd() - .42) * 1.3, .15 + rnd() * .5).normalize(); twigs.push([V(wr.x + cos(a) * r, wr.y + sin(a) * r, wr.z + .05), q.setFromUnitVectors(up, dir).clone(), .62]); }

  // ——— Гирлянды: точки всех лампочек дома в одном списке ———
  const B = [], wires = [], wm = mat({ color: 0x12301c, roughness: .6 }), dark = mat({ color: 0x17181a, roughness: .6 }), wire = (p, r, m, n) => wires.push([tube(p, r, n, 4), m]);
  { const L = [], N = 158; for (let i = 0; i <= N; i++) { const t = i / N, h = 3.5 + (T.h - 4.7) * (1 - (1 - t) ** 1.55), a = t * TAU * 8.5, r = wide(h) * .985 + .14 * sin(i * 2.7), y = FY + h - r * .13 + .10 * sin(i * 1.9); L.push([T.x + cos(a) * r, y, T.z + sin(a) * r]); B.push({ p: L[i], c: i % 5, s: 1 }); } await tick(); wire(L, .02, wm, 900); }
  const swag = (x0, x1, y, z, n, deep, per) => { for (let i = 0; i < n; i++) { const L = []; for (let k = 0; k <= per; k++) { const t = k / per, X = x0 + (x1 - x0) * (i + t) / n, Y = y - deep * (1 - (2 * t - 1) ** 2); L.push([X, Y, z + .02 * sin(k * 2)]); if (k < per || i === n - 1) B.push({ p: [X, Y - .06, z + .03], c: 5 + (B.length % 3), s: .8 }); } wire(L, .014, dark, per * 3); } };
  swag(-7.95, 7.95, -.42, 3.02, 5, .72, 9); swag(-21.6, 22.6, 17.62, -.24, 6, 1.5, 13); await tick();
  { const W = 18.9, n = 16; for (let i = 0; i < n; i++) { const z = 13 - W / 2 + W * i / (n - 1), l = 8.5 + 6.4 * (.5 + .5 * sin(i * 2.3 + 1)), y = 19.0; wire([[43.42, y, z], [43.42, y - l / 2, z + .03], [43.42, y - l, z]], .009, dark, 4); for (let k = 0; k * 1.42 < l; k++) B.push({ p: [43.38, y - .5 - k * 1.42 - (i % 2) * .7, z], c: 5 + (i + k * 2) % 3, s: .62 }); } wire([[43.42, 19, 13 - W / 2], [43.42, 19.02, 13], [43.42, 19, 13 + W / 2]], .014, dark, 8); }
  const bm = new THREE.MeshBasicMaterial(), bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.092, 8, 6).scale(1, 1.45, 1), bm, B.length); B.forEach((b, i) => { bulbs.setMatrixAt(i, m4.compose(V(...b.p), q.identity(), one.setScalar(b.s))); bulbs.setColorAt(i, new THREE.Color(0)); }); bulbs.receiveShadow = false; bulbs.frustumCulled = false; root.add(bulbs);
  { const by = new Map(); for (const [g, m] of wires) by.set(m, [...(by.get(m) || []), [g]]); for (const [m, l] of by) { await tick(); add(merge(l), m); } }

  // ——— Хвоя: одна команда на все веточки, вблизи иголок больше ———
  const n = twigs.length, im = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16), near = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), tb = B.filter(b => b.c < 5);
  for (let i = 0; i < n; i++) { if (i % 60 === 0) await tick('хвоя'); const [p, r, s] = twigs[i]; m4.compose(p, r, one.setScalar(s)).toArray(im.array, i * 16); dir.set(0, .9 * s, 0).applyQuaternion(r).add(p); let d = 1e9, b = tb[0]; for (const o of tb) { const e = (o.p[0] - dir.x) ** 2 + (o.p[1] - dir.y) ** 2 + (o.p[2] - dir.z) ** 2; if (e < d) { d = e; b = o; } } near.array.set([...b.p, b.c], i * 4); }
  const G = { value: COL.map(() => V()) }, fir = mat({ color: 0x1d5232, roughness: .85, specularIntensity: .22, side: THREE.DoubleSide }, ['NEEDLE'], { key: 'fir', uni: { uGar: G }, pre: 'uniform vec3 uGar[5]; varying vec4 vB;',
    normal: `{ normal*=faceDirection; float h_=(vW.y+6.)/${T.h.toFixed(1)},r_=length(vW.xz-vec2(${T.x},${T.z.toFixed(1)}))/(${T.r.toFixed(1)}*pow(max(1.-h_,0.),.92)+.5); diffuseColor.rgb*=mix(.10,1.,smoothstep(.30,1.,r_))*(.62+.62*vId); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.5,1.45,1.05),smoothstep(.9,2.,vO.y)); }`,
    emi: '{ vec3 e_=vW-vB.xyz; totalEmissiveRadiance+=(diffuseColor.rgb*3.6+.018)*uGar[int(vB.w+.5)]*1./(.10+dot(e_,e_)*2.6)*smoothstep(1.7,.4,length(e_)); }' });
  { const o = fir.onBeforeCompile; fir.onBeforeCompile = (s, r) => { o(s, r); s.vertexShader = s.vertexShader.replace('void main() {', 'attribute vec4 aB; varying vec4 vB;\nvoid main() { vB=aB;'); }; }
  const leaf = (k, w) => { const g = sprig(k, w); g.setAttribute('aB', near); const o = new THREE.InstancedMesh(g, fir, n); o.instanceMatrix = im; o.receiveShadow = true; o.boundingSphere = new THREE.Sphere(V(T.x, 5, 13), 19); root.add(o); return o; }, far = leaf(LITE ? 14 : 20, .056), mid = LITE ? null : leaf(34, .040), rich = LITE ? null : leaf(56, .026);
  // сначала одна глубина, потом цвет: дорогой свет считается только для видимых иголок, а не для всех слоёв хвои
  const deep = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
  for (const o of [far, mid, rich]) if (o) { const p = new THREE.InstancedMesh(o.geometry, deep, n); p.instanceMatrix = im; p.boundingSphere = o.boundingSphere; p.renderOrder = 1; o.renderOrder = 2; o.add(p); }

  // ——— Ствол, подставка, юбка ———
  await tick(); const bark = mat({ color: 0x3a2417, roughness: .85 }); add(new THREE.CylinderGeometry(.06, .42, T.h - .6, 14), bark, T.x, FY + (T.h - .6) / 2, T.z); add(merge(wood), bark); await tick();
  { const g = lathe([[1.0, .34], [1.6, .40, .2], [4.9, .10, .3], [5.25, .10, .05], [5.25, .02]].reverse(), { seg: 150, arc: 4 }), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = hypot(x, z), a = Math.atan2(z, x), k = cl((r - 1.2) / 4); p.setXYZ(i, x * (1 + .035 * k * sin(a * 11 + 1)), p.getY(i) + k * (1 - k * .55) * (.16 + .16 * sin(a * 11) + .06 * sin(a * 23 + 2)), z * (1 + .035 * k * sin(a * 11 + 1))); } g.computeVertexNormals(); add(g, mat({ color: 0xcfc8ba, roughness: 1, sheen: .8, sheenRoughness: .5, sheenColor: 0xffffff }, ['CLOTH'], { key: 'sofa' }), T.x, FY, T.z); }

  // ——— Игрушки: шары четырёх видов, маленькие пластинки, золотые бусы, звезда ———
  await tick(); const ball = (c, r = .09, k = 1) => mat({ color: c, metalness: 1, roughness: r, clearcoat: k, clearcoatRoughness: .04 }), kinds = [ball(0xb3141f), ball(0xd9a441), ball(0xc4ccd6), ball(0x1c4c8f), ball(0xd9a441, .38, .2), ball(0xa80f1c, .42, .2)], gold = ball(0xd9a441, .22, .3), sph = new THREE.SphereGeometry(1, 30, 20), cap = merge([[lathe([[.20, .93], [.21, 1.10, .02], [0, 1.13]], { seg: 14, arc: 2 })], [new THREE.TorusGeometry(.09, .022, 5, 12), at(0, 1.2, 0)]]);
  const disc = lathe([[.05, -.03], [.98, -.03, .01], [1, 0, .01], [.98, .03, .01], [.86, .024], [.84, .03], [.70, .024], [.68, .03], [.52, .024], [.50, .03], [.05, .03]], { seg: 44, arc: 2 }).rotateX(PI / 2), lab = lathe([[.07, -.036], [.36, -.036], [.36, .036], [.07, .036]], { seg: 28 }).rotateX(PI / 2), vin = mat({ color: 0x0b0b0c, roughness: .20, clearcoat: 1, clearcoatRoughness: .05 }), labs = [0xc8352b, 0xd9a441, 0x2f6fb0, 0xe8e0d0].map(c => mat({ color: c, roughness: .45, clearcoat: .4, clearcoatRoughness: .2 }));
  const hung = []; let disks = 0; for (let g = 0; g < 900 && hung.length < 74; g++) { const p = tips[rnd() * tips.length | 0], y = (p.y - FY) / T.h; if (y > .93 || hung.some(o => o.distanceTo(p) < 1.05 + .75 * (1 - y))) continue; await tick(); hung.push(p); const r = (.30 + .20 * rnd()) * (1 - .35 * y), a = Math.atan2(p.x - T.x, p.z - T.z);
    if (hung.length % 8 === 3) { const R = r * 1.35, o = at(p.x, p.y - R - .1, p.z, 0, a + (rnd() - .5) * .7, 0, R); put(disc, vin, o); put(lab, labs[disks++ % 4], o); } else { const o = at(p.x, p.y - r - .1, p.z, 0, rnd() * 6, 0, r); put(sph, kinds[rnd() * kinds.length | 0], o); put(cap, gold, o); } }
  await tick(); { const l = [], b = new THREE.SphereGeometry(.052, 6, 4); for (let i = 0; i < 380; i++) { const t = i / 380, h = 4.0 + (T.h - 5.6) * (1 - (1 - t) ** 1.5), a = -t * TAU * 6 + 1, r = wide(h) * 1.0 + .05, w = (i % 19) / 19; l.push([b, at(T.x + cos(a) * r, FY + h - r * .10 - .34 * sin(w * PI), T.z + sin(a) * r)]); } add(merge(l), gold); } await tick();
  const sm = mat({ color: 0xe8b452, metalness: 1, roughness: .20, clearcoat: .6, clearcoatRoughness: .05, emissive: 0xff9a2e, emissiveIntensity: .5 }), star = add(starGeo(1.22, .52, .30), sm, T.x, FY + T.h + .85, T.z); star.rotation.y = -.55; add(lathe([[.10, 0], [.17, .5, .05], [.05, .75], [0, .75]], { seg: 20 }), gold, T.x, FY + T.h - .75, T.z);
  // венок: шарики и бант
  for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + .5; put(sph, kinds[i % 6], at(wr.x + cos(a) * 1.75, wr.y + sin(a) * 1.75, wr.z + .42, 0, 0, 0, .19 + .05 * (i % 2))); }

  // ——— Подарки: коробки с лентами, а плоский квадрат завёрнут в обложку того, что играет ———
  const satin = c => mat({ color: c, roughness: .34, sheen: .3, sheenRoughness: .4, sheenColor: 0xffffff }, ['CLOTH'], { key: 'sofa' }), paper = c => mat({ color: c, roughness: .42, clearcoat: .35, clearcoatRoughness: .3 }), rib = { r: satin(0xb01623), g: satin(0xc99335), w: satin(0xe6dfd2) }, wrap = { red: paper(0x9c1b22), green: paper(0x1d4a34), cream: paper(0xd8ccb2), navy: paper(0x1f2e55), kraft: paper(0xa57a4a) };
  const loop = (a, l, w) => { const p = [], N = [], uv = [], ix = [], n = 18; for (let i = 0; i <= n; i++) { const t = i / n * TAU, x = l * (.5 - .5 * cos(t)), y = .34 * l * sin(t) * (.35 + .65 * (.5 - .5 * cos(t))) + .16 * l * (.5 - .5 * cos(t)); for (const s of [-1, 1]) { p.push(x, y, s * w * (.35 + .65 * sin(t / 2))); uv.push(i / n, s); } if (i < n) { const k = i * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 1, k, k + 2, k + 3, k + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix.filter((_, i) => i % 12 < 6)); g.computeVertexNormals(); const b = g.clone(), I = b.index.array, NN = b.attributes.normal.array; for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 2]; I[i + 2] = t; } for (let i = 0; i < NN.length; i++) NN[i] *= -1; return merge([[g, at(0, 0, 0, 0, a)], [b, at(0, 0, 0, 0, a)]]); };
  const bow = k => merge([...[.4, PI - .4, PI + .5, -.5].map(a => [loop(a, k, k * .22)]), ...[1.2, 4.4].map(a => [loop(a, k * .72, k * .2), at(0, k * .08, 0)]), [new THREE.SphereGeometry(k * .17, 14, 10).scale(1, .8, 1), at(0, k * .10, 0)]]);
  const gift = (x, z, w, h, d, ry, pm, rm, y = 0, tilt = 0) => { const o = new THREE.Group(); o.position.set(T.x + x, FY + .2 + y, T.z + z); o.rotation.set(0, ry, tilt); still.add(o); add(block(w, h, d, .03, .05), pm, 0, 0, 0, o); add(block(w + .03, h + .02, .34, .012, .02), rm, 0, 0, 0, o); add(block(.34, h + .02, d + .03, .012, .02), rm, 0, 0, 0, o); add(bow(min(w, d) * .36), rm, 0, h + .03, 0, o); return o; };
  await tick(); gift(-3.54, 2.71, 2.5, 1.7, 2.1, .35, wrap.red, rib.g); gift(-0.35, 4.60, 2.0, 1.2, 2.4, -.25, wrap.cream, rib.r); gift(-3.60, 2.65, 1.5, 1.0, 1.3, .9, wrap.navy, rib.w, 1.73); await tick(); gift(2.95, 3.66, 1.9, 2.1, 1.9, .6, wrap.green, rib.r); gift(-4.72, -0.71, 1.7, 1.3, 1.7, -.2, wrap.kraft, rib.r); gift(4.37, 0.24, 1.8, 1.1, 2.2, .2, wrap.red, rib.w); await tick();
  { const o = new THREE.Group(); o.position.set(T.x - 1.0, FY + .22, T.z + 6.1); o.rotation.set(-.32, -.30, 0, 'YXZ'); still.add(o); const S = 3.3; add(block(S, S, .16, .02, .03), wrap.kraft, 0, 0, -.085, o); if (M.cover) { const p = add(new THREE.PlaneGeometry(S - .04, S - .04), M.cover, 0, S / 2, .008, o); p.userData.act = 'cover'; } add(block(.26, S + .02, .2, .01, .02), rib.w, .55, -.005, -.085, o); add(block(S + .02, .26, .2, .01, .02), rib.w, 0, S * .62, -.085, o); add(bow(.78), rib.w, .55, S * .62 + .13, .06, o).rotation.x = PI / 2 - .2; }
  const wb = add(bow(1.05), rib.r, wr.x, wr.y - 1.65, wr.z + .5); wb.rotation.x = PI / 2; await tick();

  // колпак на коте: держится на голове между ушей и двигается вместе с ней
  { const cat = c.cat(), h = cat?.bone('h'); if (h) { const g = hat = new THREE.Group(); g.scale.setScalar(.86); g.position.set(0, .47, .20); g.rotation.set(.06, 0, -.20); g.userData.live = 1; h.add(g); const cone = lathe([[.335, 0], [.31, .20, .1], [.20, .56, .2], [.07, .86, .06], [0, .92]], { seg: 40, arc: 5 }), p = cone.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = cl((y - .25) / .67) ** 2; p.setX(i, p.getX(i) + .34 * k); p.setY(i, y - .30 * k); } cone.computeVertexNormals(); const wool = mat({ color: 0xd9d4ca, roughness: 1, sheen: .8, sheenRoughness: .5, sheenColor: 0xffffff }, ['CLOTH'], { key: 'sofa' }); add(cone, mat({ color: 0xa01420, roughness: .9, sheen: .6, sheenColor: 0xff8080 }, ['CLOTH'], { key: 'sofa' }), 0, 0, 0, g); add(new THREE.TorusGeometry(.325, .072, 10, 36).rotateX(PI / 2), wool, 0, .02, 0, g); add(new THREE.SphereGeometry(.105, 16, 12), wool, .37, .60, 0, g); } }

  // мягкая тень под юбкой и подарками
  { const s = 256, cv = document.createElement('canvas'); cv.width = cv.height = s; const g = cv.getContext('2d'), k = s / 18, gr = g.createRadialGradient(s / 2, s / 2, 3.6 * k, s / 2, s / 2, 8.2 * k); gr.addColorStop(0, 'rgba(0,0,0,.72)'); gr.addColorStop(.45, 'rgba(0,0,0,.30)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); const t = new THREE.CanvasTexture(cv), o = new THREE.Mesh(new THREE.PlaneGeometry(18, 18).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false })); o.position.set(T.x, FY + .215, T.z); o.renderOrder = 1; root.add(o); }

  await new Batch(still).build();
  house.root.add(root);

  // ——— Жизнь ———
  let mode = +(c.mem('glow3d-garland') ?? 0) || 0, pulse = 0, power = mode === 3 ? 0 : 1, shots = 0, on = false; const col = Array.from({ length: 8 }, () => V()), tc = new THREE.Color(), box = [T.x - 4.8, T.x + 4.8, T.z - 4.8, T.z + 4.8], sum = V(), look = V();
  const panes = []; const windows = () => { for (const h of [house, c.nook()]) if (h?.win && !h.win.snow) { const w = h.win; w.snow = snow(w.g, w.w + 1, w.h + 1, w.z, w.bars); panes.push(w); } for (const w of panes) { w.snow.visible = on; w.city.uniforms.uSn.value = on ? 1 : 0; } }; const item = { k: 'act', m: 'room', r: 4.2, pos: () => item.p, p: V(T.x, 5, T.z), ok: () => on, get t() { return `Гирлянда: ${MODES[mode]}. E: ${MODES[(mode + 1) % 4]}`; }, run() { mode = (mode + 1) % 4; c.mem('glow3d-garland', mode); c.acts.fx.tock(); } }; c.acts.T.room.push(item);
  return { root, windows, get mode() { return mode; }, set mode(v) { mode = v; }, item, bulbs, rich, mid, far, SU, count: { twigs: n, bulbs: B.length },
    show(v) { on = v; root.visible = v; if (hat) hat.visible = v; windows(); const L = house.block, i = L.indexOf(box); if (v && i < 0) L.push(box); if (!v && i >= 0) L.splice(i, 1); c.moved(box, v); if (v) { SU.uT.value = 40; this.t0 = SU.uT.value; } },
    // o: { cam, bass, eve, style, lamp } — где камера и что играет
    step(dt, time, o) {
      const u = SU.uT.value += dt; pulse += ((o.down ? o.bass : 0) - pulse) * (1 - exp(-dt * (o.bass > pulse ? 18 : 5))); power += ((mode === 3 ? 0 : 1) - power) * (1 - exp(-dt * 4)); sum.set(0, 0, 0);
      for (let i = 0; i < 5; i++) { const w = .5 + .5 * cos((time * (mode === 1 ? .16 : .24) + i / 5) * TAU), k = power * (mode === 2 ? .85 : mode === 1 ? .28 + .85 * w * w : o.down ? .30 + .30 * w + .95 * pulse : .32 + .6 * w * w); col[i].set(...(mode === 2 ? WARM : COL[i])).multiplyScalar(k); G.value[i].copy(col[i]); sum.add(col[i]); }
      for (let i = 5; i < 8; i++) { const w = .5 + .5 * sin(time * .7 + i * 2.1); col[i].set(...WARM).multiplyScalar((.55 + .45 * w) * .9); }
      const A = bulbs.instanceColor.array; for (let i = 0; i < B.length; i++) { const v = col[B[i].c], k = B[i].c < 5 ? 4.3 : 3.0; A[i * 3] = v.x * k + .02; A[i * 3 + 1] = v.y * k + .02; A[i * 3 + 2] = v.z * k + .02; } bulbs.instanceColor.needsUpdate = true; sm.emissiveIntensity = .35 + .25 * sin(time * .9) + .2 * pulse;
      const p = o.cam.position, d = hypot(p.x - T.x, p.y - 4, p.z - T.z), dir = o.cam.getWorldDirection(look); item.p.y = Math.max(0, Math.min(13, p.y + dir.y / Math.max(.2, hypot(dir.x, dir.z)) * hypot(p.x - T.x, p.z - T.z))); const lv = LITE ? 2 : d < (rich.visible ? 13 : 12) ? 0 : d < (far.visible ? 25 : 27) ? 1 : 2; if (!LITE) { rich.visible = lv === 0; mid.visible = lv === 1; } far.visible = lv === 2;
      // свет ёлки на полу и мебели: свободный источник есть, пока за окном не закат и не своё фото
      const E = U.uEp.value[10], C = U.uEc.value[10]; if (o.room && E.w <= 0) { E.set(T.x - 2.2, 1.5, T.z + 1.5, 26); C.set(sum.x, sum.y, sum.z).multiplyScalar(26).addScalar(5 * power); }
      if (o.eve === 'sun') SU.uC.value.set(.95, .62, .46); else SU.uC.value.set(.30, .36, .48);
      // салют: в новогоднюю ночь почти без пауз, в другие вечера короткий залп раз в четыре минуты
      const D = o.date || new Date(), hm = D.getHours() * 60 + D.getMinutes(), m = D.getMonth(), g = D.getDate(), night = m === 11 && g === 31 && hm >= 1438 || m === 0 && g === 1 && hm < 40; const s = u - this.t0; SU.uF.value = o.eve === 'sun' ? 0 : night ? .95 : (s + 225) % 240 < 13 ? .6 : 0; } };
}
