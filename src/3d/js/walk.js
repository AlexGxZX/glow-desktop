// Прогулка: WASD, мышь, бег, столкновения и проходы между сценами.
import * as THREE from './lib/three.module.js';
const { PI, sin, cos, abs, max, min, hypot, atan2, exp } = Math, cl = (x, a = 0, b = 1) => min(b, max(a, x)), damp = (a, b, l, dt) => a + (b - a) * (1 - exp(-l * dt)), wrap = a => ((a + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI;
const KEY = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run' };
export class Walk {
  constructor(cam) { Object.assign(this, { cam, on: false, p: new THREE.Vector3(), yaw: 0, pit: 0, vx: 0, vz: 0, fov: 62, k: {}, m: null, lift: 0, stuck: 0, moved: 0, eye: 0, hop: 0, hv: 0, want: 0, dip: 0, dv: 0, cr: 0, sq: 0, crT: 0 }); }
  // прыжок: примерно на полметра; нажатие за миг до приземления тоже считается
  jump() { if (this.cr) { this.cr = 0; return; } if (this.on && !this.seat && !(this.low > 1)) this.want = .16; }
  // присед: короткое нажатие садит и поднимает, долгое держит присед, пока клавиша нажата
  squat(down, t = performance.now()) { if (!this.on || this.seat) return; if (down) { this.crT = this.cr ? 0 : t; this.cr = this.cr ? 0 : 1; } else if (this.cr && this.crT && t - this.crT > 350) this.cr = 0; }
  // насколько глаза ниже обычного: присед или наклон к коту
  get low() { return max(this.duck || 0, this.sq); }
  flat() { this.p.y -= this.hop - this.dip; this.hop = this.hv = this.want = this.dip = this.dv = 0; }
  air(dt) { const g = 9.8 * this.m.u; this.want = max(0, this.want - dt); if (this.want > 0 && this.hop <= 0) { this.want = 0; this.hv = 3.1 * this.m.u; this.onJump?.(0); } if (this.hv || this.hop > 0) { this.hop += this.hv * dt - g * dt * dt / 2; this.hv -= g * dt; if (this.hop <= 0) { this.onJump?.(-this.hv / this.m.u); this.dv = min(1.1, -this.hv / this.m.u * .32) * this.m.u; this.hop = this.hv = 0; } } if (this.dv || this.dip) { this.dv += (-this.dip * 190 - this.dv * 24) * dt; this.dip += this.dv * dt; if (abs(this.dip) + abs(this.dv) < 1e-3) this.dip = this.dv = 0; } }
  // m: { u — единиц в метре, eye, sp: [шаг, бег], floor(x,z), box: [[x0,x1,z0,z1]], round: [[x,z,r]], area: [x0,x1,z0,z1], gates }
  start(m, from = this.cam) { const A = m.annex, q = from.position; this.side = A ? !!this.side && q.x > A.x && q.z > A.area[2] && q.z < A.area[3] : undefined; /* камера могла облететь стену, сам человек сквозь неё не проходит */ this.seat = null; this.cr = this.sq = 0; this.hop = this.hv = this.want = this.dip = this.dv = 0; this.m = m; const e = new THREE.Euler().setFromQuaternion(from.quaternion, 'YXZ'); this.p.copy(from.position); this.yaw = e.y; this.pit = e.x; this.fov = from.fov; this.vx = this.vz = 0; this.on = true; this.near = null; this.inside(); }
  // войти в сцену через проём: место и взгляд уже посчитаны
  enter(m, x, z, yaw, pit) { this.side = undefined; this.seat = null; this.hop = this.hv = this.want = this.dip = this.dv = 0; this.m = m; this.p.x = x; this.p.z = z; this.yaw = yaw; if (pit !== undefined) this.pit = pit; this.p.y = m.floor(x, z) + m.eye; this.on = true; const v = hypot(this.vx, this.vz); this.vx = -sin(yaw) * v; this.vz = -cos(yaw) * v; this.near = null; }
  // сесть: человек плавно опускается на место; встать: шаг любой клавишей движения
  sit(q) { this.flat(); this.cr = this.sq = 0; const p = this.p; this.seat = { ...q, k: 0, up: 0, x0: p.x, y0: p.y, z0: p.z }; this.vx = this.vz = 0; this.k = {}; }
  rest(dt, go) { const q = this.seat, p = this.p; q.k = cl(q.k + dt / .95 * (q.up ? -1.25 : 1)); const e = q.k * q.k * (3 - 2 * q.k); p.set(q.x0 + (q.x - q.x0) * e, q.y0 + (q.y - q.y0) * (q.up ? e : e * e * (2 - e)), q.z0 + (q.z - q.z0) * e); if (!q.up && q.k < 1) { this.yaw += wrap(q.yaw - this.yaw) * (1 - exp(-4.5 * dt)); this.pit = damp(this.pit, -.06, 3, dt); } if (go && !q.up && q.k > .98) q.up = 1; if (q.up && q.k <= 0) { p.set(q.x0, q.y0, q.z0); this.seat = null; } this.near = null; return null; }
  stop() { if (this.seat) { this.p.set(this.seat.x0, this.seat.y0, this.seat.z0); this.seat = null; } this.on = false; this.k = {}; }
  key(e, down) { const k = KEY[e.code]; if (!k) return false; this.k[k] = down; return true; }
  look(dx, dy) { const k = this.cam.fov * PI / 180 / innerHeight; this.yaw += dx * k * 1.25; this.pit = cl(this.pit + dy * k * 1.25, -1.45, 1.45); }
  // место каждого проёма: снаружи внутрь
  static local(g, x, z) { const s = sin(g.ry), c = cos(g.ry), dx = x - g.x, dz = z - g.z; return [dx * c - dz * s, dx * s + dz * c]; } // [вбок, перед проёмом > 0]
  inside() { const m = this.m, r = .24 * m.u, p = this.p; // не внутри мебели
    for (let n = 0; n < 4; n++) { for (const [a, b, c, d] of m.box || []) if (p.x > a - r && p.x < b + r && p.z > c - r && p.z < d + r) { const q = [[p.x - a + r, -1, 0], [b + r - p.x, 1, 0], [p.z - c + r, 0, -1], [d + r - p.z, 0, 1]].sort((x, y) => x[0] - y[0])[0]; p.x += q[1] * q[0]; p.z += q[2] * q[0]; }
      for (const [x, z, R] of m.round?.() || []) { const dx = p.x - x, dz = p.z - z, l = hypot(dx, dz), R2 = R + r; if (l < R2) { p.x = x + dx / max(l, 1e-4) * R2; p.z = z + dz / max(l, 1e-4) * R2; } } }
    // смежная комната: коридор толщиной в стену, пройти можно только через открытую дверь
    // с какой стороны стены человек, помнится: мебель не может протолкнуть его сквозь неё
    const A = m.annex; if (A) { const x0 = m.area[1] - r, x1 = A.x + r, w = A.g.w / 2 - r, dz = p.z - A.g.z; this.side ??= p.x > A.mid; if (!A.g.shut && abs(dz) < w + .9 && p.x > x0 && p.x < x1) { this.side = p.x > A.mid; p.z = A.g.z + cl(dz, -w, w); return null; } if (this.side) { p.x = cl(p.x, x1, A.area[1] - r); p.z = cl(p.z, A.area[2] + r, A.area[3] - r); return null; } p.x = min(p.x, x0); }
    let hole = null; for (const g of m.gates) { if (g.shut) continue; const [u, d] = Walk.local(g, p.x, p.z), w = (g.w || 10) / 2 - r; if (abs(u) < w + r && d < max(r * 1.2, (g.at ?? -1.2) + .3 * m.u) && d > -3 * m.u) { hole = g; if (g.wall !== 0) { const q = cl(u, -w, w) - u; p.x += q * cos(g.ry); p.z += -q * sin(g.ry); } } }
    if (!hole) { if (m.area) { p.x = cl(p.x, m.area[0] + r, m.area[1] - r); p.z = cl(p.z, m.area[2] + r, m.area[3] - r); } m.keep?.(p, r); } return hole; }
  // возвращает проём, через который человек только что прошёл
  step(dt) {
    const { m, p, k } = this, f = (k.f ? 1 : 0) - (k.b ? 1 : 0), s = (k.r ? 1 : 0) - (k.l ? 1 : 0), l = hypot(f, s) || 1; if (this.seat) return this.rest(dt, f || s); const sp = m.sp[k.run && !this.cr ? 1 : 0] * m.u * (m.slow?.(p) ?? 1) * (1 - .55 * this.sq / (.30 * m.eye)), wx = (-sin(this.yaw) * f + cos(this.yaw) * s) / l * sp, wz = (-cos(this.yaw) * f - sin(this.yaw) * s) / l * sp;
    const a = f || s ? 9 : 12; this.vx = damp(this.vx, wx, a, dt); this.vz = damp(this.vz, wz, a, dt); const x0 = p.x, z0 = p.z, n = max(1, Math.ceil(hypot(this.vx, this.vz) * dt / (.15 * m.u))); let out = null;
    for (let i = 0; i < n && !out; i++) { const b = p.clone(); p.x += this.vx * dt / n; p.z += this.vz * dt / n; const h = this.inside(); if (h) { const d0 = Walk.local(h, b.x, b.z)[1], d1 = Walk.local(h, p.x, p.z)[1], at = h.at ?? -1.2; if (d0 > at && d1 <= at || h.both && (d0 - at) * (d1 - at) < 0) out = h; } }
    if (dt > 0) { this.vx = damp(this.vx, (p.x - x0) / dt, 30, dt); this.vz = damp(this.vz, (p.z - z0) / dt, 30, dt); } this.moved += hypot(p.x - x0, p.z - z0) / m.u;
    const s0 = this.sq; this.sq = damp(s0, this.cr ? .30 * m.eye : 0, 8, dt); if (this.sq < 1e-3 * m.eye && !this.cr) this.sq = 0; const y = m.floor(p.x, p.z) + m.eye - this.low; { const y0 = damp(p.y - this.hop + this.dip, y, this.cr || this.sq ? 16 : 9, dt); for (let q = min(dt, .1); q > 1e-6; q -= 1 / 90) this.air(min(q, 1 / 90)); p.y = y0 + this.hop - this.dip; } this.fov = damp(this.fov, m.fov || 62, 4, dt); let near = null, nd = 3.2 * m.u; for (const g of m.gates) { const [u, d] = Walk.local(g, p.x, p.z), q = hypot(max(0, abs(u) - (g.w || 10) / 2), d); if (q < nd) { nd = q; near = g; } } this.near = near; return out;
  }
  apply() { const c = this.cam; c.position.copy(this.p); c.quaternion.setFromEuler(new THREE.Euler(this.pit, this.yaw, 0, 'YXZ')); const f = c.aspect < 1 ? min(82, this.fov * 1.25) : this.fov; if (abs(f - c.fov) > .01) { c.fov = f; c.updateProjectionMatrix(); } c.updateMatrixWorld(); }
}
// откуда выйти в новой сцене: то же место в проёме, взгляд повёрнут вместе с ним
export function through(a, b, ma, mb, W) { const [u] = Walk.local(a, W.p.x, W.p.z), t = -cl(u / ma.u, -(b.w || 10) / 2 / mb.u + .3, (b.w || 10) / 2 / mb.u - .3) * mb.u, d = (b.at ?? -1.2) + .02 * mb.u, s = sin(b.ry), c = cos(b.ry); return { x: b.x + t * c + d * s, z: b.z - t * s + d * c, yaw: wrap(W.yaw - a.ry + b.ry + PI) }; }

// ——— Проём: внутри виден снимок соседней сцены, взятый из той же точки, куда выйдет человек ———
const PV = 'varying vec3 vP;varying vec2 vU;void main(){vU=uv;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}';
const PF = `varying vec3 vP;varying vec2 vU;uniform sampler2D uT,uT2;uniform float uK,uA,uD,uTm,uTan,uSc;uniform vec3 uC,uG,uLo,uHi;uniform vec2 uS;
  float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  vec3 r(vec3 v){float s=sin(-uA),k=cos(-uA);return vec3(v.x*k+v.z*s,v.y,-v.x*s+v.z*k);}
  // снимок помнит расстояние до каждой точки: вперёд смотрит uT, под ноги uT2
  vec4 at(vec3 q){vec2 v,m;if(q.z<0.){v=q.xy/-q.z/uTan;m=abs(v);if(max(m.x,m.y)<.985)return textureLod(uT,v*.5+.5,0.);}if(q.y<0.){v=vec2(q.x,-q.z)/-q.y/uTan;m=abs(v);if(max(m.x,m.y)<.998)return textureLod(uT2,v*.5+.5,0.);}
    v=q.xy/max(-q.z,1e-4)/uTan;vec4 c=textureLod(uT,clamp(v,-.985,.985)*.5+.5,0.);return vec4(c.rgb*.85,1e5);}
  void main(){vec3 d=r(normalize(vP-cameraPosition)),o=r(cameraPosition-uC);float b=dot(o,d),c=dot(o,o)-uD*uD,t=-b+sqrt(max(0.,b*b-c)),t0=length(vP-cameraPosition);
    vec3 z=d+step(abs(d),vec3(1e-5))*1e-5,w3=max((uLo-o)/z,(uHi-o)/z);t=max(t0,min(t,min(w3.x,min(w3.y,w3.z))));
    // луч идёт вглубь снимка, пока не упрётся в вещь: мебель и люди стоят на своих местах, когда человек двигается
    float ta=t0,tb=t;for(int i=1;i<=32;i++){float s=float(i)/32.,x=mix(t0,t,s*s*(1.2-.2*s));vec3 q=o+d*x;if(length(q)>at(q).a*uSc*1.006*1.002){tb=x;break;}ta=x;}
    if(tb<t)for(int i=0;i<6;i++){float x=(ta+tb)*.5;vec3 q=o+d*x;if(length(q)>at(q).a*uSc*1.006*1.002)tb=x;else ta=x;}
    // луч прошёл за краем вещи: там виден фон у этого края, а не растянутая вещь
    vec3 qb=o+d*tb;vec4 hb=at(qb);if(tb<t&&length(qb)-hb.a*uSc>.02*length(qb)){vec3 qe=o+d*t;hb=at(qe);if(abs(length(qe)-hb.a*uSc)>.06*length(qe))hb=at(o+d*ta);}vec3 e=min(hb.rgb,vec3(60.));
    vec2 w=vU*uS;float g=n(w*.35+vec2(0.,uTm*.10))*.6+n(w*.9-vec2(uTm*.07,0.))*.4;vec3 fog=uG*(.10+.35*g*g);float ed=min(min(vU.x,1.-vU.x)*uS.x,(1.-vU.y)*uS.y);gl_FragColor=vec4(mix(fog,e,uK)*mix(.55,1.,smoothstep(0.,.8,ed)),.4);}`;
export class Gate {
  constructor(g, par, u) { this.g = g; this.u = { uT: { value: null }, uT2: { value: null }, uSc: { value: 1 }, uLo: { value: new THREE.Vector3() }, uHi: { value: new THREE.Vector3() }, uK: { value: 0 }, uA: { value: 0 }, uD: { value: 1 }, uR: { value: 0 }, uTm: { value: 0 }, uTan: { value: 1 }, uC: { value: new THREE.Vector3() }, uG: { value: new THREE.Vector3(.3, .4, .6) }, uS: { value: new THREE.Vector2(g.w || 10, g.h || 19.4) } }; const m = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: PV, fragmentShader: PF, side: THREE.DoubleSide, depthWrite: !g.door }), o = this.o = new THREE.Mesh(new THREE.PlaneGeometry(g.w || 10, g.h || 19.4), m), d = (g.at ?? -1.2) - .012 * u; o.position.set(g.x + sin(g.ry) * d, g.y + (g.h || 19.4) / 2, g.z + cos(g.ry) * d); o.rotation.y = g.ry; if (g.door) { o.renderOrder = -5; o.visible = false; } par.add(o); } // за дверью картинка рисуется первой и без глубины: створка уходит внутрь неё
  // eye: высота глаза в проёме этой сцены; lo, hi: пол и стены соседней сцены от точки снимка
  set(tex, down, eye, dist, tan, sc, lo, hi) { const u = this.u, g = this.g, d = g.at ?? -1.2; u.uT.value = tex; u.uT2.value = down; u.uSc.value = sc; u.uLo.value.set(...lo); u.uHi.value.set(...hi); u.uC.value.set(g.x + sin(g.ry) * d, eye, g.z + cos(g.ry) * d); u.uA.value = g.ry; u.uD.value = dist; u.uTan.value = tan; this.has = true; }
  tick(dt, acc) { const u = this.u; u.uTm.value += dt; u.uK.value = damp(u.uK.value, this.has ? 1 : 0, 3, dt); if (acc) u.uG.value.set(...acc); }
}
