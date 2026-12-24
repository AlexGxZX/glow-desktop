// Фоторежим: время стоит, а кадр собирается из сотен снимков. У каждого своя точка в объективе, своя доля пикселя и своё место лампы,
// поэтому размытие, края и тени получаются как у настоящей камеры, а отражённый свет красит соседние поверхности.
import * as THREE from './lib/three.module.js';
import { blit, U } from './mats.js';
const $ = s => document.querySelector(s), cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', sm = (fs, u) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 v;\n' + fs, uniforms: u, depthTest: false, depthWrite: false });
const hal = (i, b) => { let f = 1, r = 0; while (i) { f /= b; r += f * (i % b); i = i / b | 0; } return r; };
// sat цвет, con контраст, tint белый, lift тени, split холод теней и тепло светов, gr зерно, vg затемнение углов
export const LOOKS = {
  real: { n: 'Как есть', sat: 1, con: 1, tint: [1, 1, 1], lift: [0, 0, 0], gr: .25, vg: .6 },
  rich: { n: 'Сочно', sat: 1.24, con: 1.10, tint: [1.02, 1, .99], lift: [0, 0, 0], gr: .25, vg: .8 },
  film: { n: 'Плёнка', sat: .92, con: .94, tint: [1.04, 1.0, .93], lift: [.030, .026, .034], gr: 1.5, vg: 1 },
  gold: { n: 'Закат', sat: 1.12, con: 1.04, tint: [1.12, 1.0, .82], lift: [.012, .002, .016], gr: .5, vg: .9 },
  neon: { n: 'Неон', sat: 1.26, con: 1.10, tint: [1.06, .95, 1.10], lift: [.004, .012, .042], gr: .5, vg: 1.1 },
  noir: { n: 'Чёрно-белое', sat: 0, con: 1.16, tint: [1.01, 1, .98], lift: [.006, .006, .006], gr: 1.7, vg: 1.2 } };
const FRAMES = { full: ['Весь экран', 0], wide: ['16:9', 16 / 9], sq: ['1:1', 1], post: ['4:5', 4 / 5], story: ['9:16', 9 / 16] }, WANT = { low: 96, mid: 160, high: 240, max: 320 };

export class Photo {
  // o: { R, cam, post, cvs, area(), shoot(ph), live(dof), open(), close(), lamps(), name(), lvl() }
  constructor(o) {
    Object.assign(this, o, { on: false, n: 0, k: {}, S: { ap: .4, ex: 1, look: 'real', frame: 'full', grid: 0, bl: 1 }, p: new THREE.Vector3(), v: new THREE.Vector3(), eu: new THREE.Euler(0, 0, 0, 'YXZ'), F: 10, L: [], quiet: 0 });
    // Отражённый свет и затенение в углах: один случайный луч на точку за снимок, за сотни снимков выходит чистая картина
    this.gi = sm(`uniform sampler2D t,dt;uniform mat4 I,P;uniform vec2 px;uniform float sd,far,k;
      vec3 at(vec2 u){float d=texture2D(dt,u).r;vec4 q=I*vec4(vec3(u,d)*2.-1.,1.);return q.xyz/q.w;}
      float h(vec2 p,float s){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract(fract((q.x+q.y)*q.z)+s);}
      void main(){vec4 src=texture2D(t,v);vec3 c=src.rgb;float d0=texture2D(dt,v).r;if(d0>.99999){gl_FragColor=src;return;}
        vec3 p=at(v),r=at(v+vec2(px.x,0.)),l=at(v-vec2(px.x,0.)),u=at(v+vec2(0.,px.y)),b=at(v-vec2(0.,px.y));vec3 dx=abs(r.z-p.z)<abs(l.z-p.z)?r-p:p-l,dy=abs(u.z-p.z)<abs(b.z-p.z)?u-p:p-b;vec3 n=normalize(cross(dx,dy));if(dot(n,p)>0.)n=-n;
        float a=h(gl_FragCoord.xy,sd*.8191725)*6.2832,z=h(gl_FragCoord.yx+17.,sd*.6710436)*2.-1.,s=sqrt(max(0.,1.-z*z));vec3 dir=normalize(n+vec3(cos(a)*s,sin(a)*s,z)*.999);
        float rr=h(gl_FragCoord.xy+71.,sd*.5497005),st=far*.0045,ln=st*(.35+rr);vec3 hit=vec3(0.);float ao=1.;p+=n*(-p.z)*.0025;
        for(int i=0;i<22;i++){vec3 q=p+dir*ln;if(q.z>-.05)break;vec4 w=P*vec4(q,1.);vec2 e=w.xy/w.w*.5+.5;if(e.x<0.||e.y<0.||e.x>1.||e.y>1.)break;float zs=at(e).z,df=zs-q.z,th=st*1.2+ln*.30;if(df>0.&&df<th){hit=texture2D(t,e).rgb;hit*=min(1.,1.9/max(max(hit.r,max(hit.g,hit.b)),1e-4));ao=smoothstep(0.,far*.16,ln);break;}st*=1.235;ln+=st;}
        float mx=max(c.r,max(c.g,c.b));vec3 alb=clamp(c/(mx+.03),0.,1.);alb=mix(vec3(dot(alb,vec3(.3333))),alb,.7)*.58+.05;float lamp=smoothstep(1.4,3.,mx);
        c=c*mix(1.,ao,.42*k*(1.-lamp))+hit*alb*.85*k*(1.-lamp);gl_FragColor=vec4(c,1.);}`, { t: { value: null }, dt: { value: null }, I: { value: new THREE.Matrix4() }, P: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, sd: { value: 0 }, far: { value: 30 }, k: { value: 1 } });
    // редкие очень яркие точки приглушаются, иначе они остаются искрами
    this.mix = sm('uniform sampler2D a,b;uniform float k;void main(){vec3 q=max(texture2D(b,v).rgb,0.);if(!(q.r+q.g+q.b<1e5))q=vec3(0.);float m=max(q.r,max(q.g,q.b));q*=min(1.,24./max(m,1e-4));gl_FragColor=vec4(mix(texture2D(a,v).rgb,q,k),1.);}', { a: { value: null }, b: { value: null }, k: { value: 1 } });
    this.dep = sm('uniform sampler2D dt;uniform vec2 p;void main(){float d=texture2D(dt,p).r;vec4 e=fract(d*vec4(1.,255.,65025.,16581375.));e-=e.yzww*vec4(vec3(1./255.),0.);gl_FragColor=e;}', { dt: { value: null }, p: { value: new THREE.Vector2(.5, .5) } }); this.d1 = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }); this.px4 = new Uint8Array(4);
    this.bind();
  }
  get fov() { return this.cam.fov; }
  dirty() { this.n = 0; this.quiet = 0; }
  // ——— Вход и выход ———
  start() {
    this.on = true; this.k = {}; const c = this.cam, f = c.fov; this.p.copy(c.position); this.p0 = c.position.clone(); this.q0 = c.quaternion.clone(); this.eu.setFromQuaternion(c.quaternion); this.zoom = cl(f, 14, 80); this.open(); this.roll = 0; this.v.set(0, 0, 0); this.size(); this.L = this.lamps().map(l => ({ l, p: l.position.clone(), r: l.position.distanceTo(l.target.position) * .035 }));
    document.body.classList.add('photo'); $('#shot').hidden = false; $('#shZ').value = 100 - (c.fov - 14) / .66; this.ui(); this['g#shZ']?.(); this.put(); this.post.reset = true; this.live(0); this.F = this.depth(.5, .5); this.dirty();
  }
  stop() { this.on = false; document.body.classList.remove('photo'); $('#shot').hidden = true; $('#shP').hidden = true; for (const q of this.L) q.l.position.copy(q.p); this.acc?.forEach(r => r.dispose()); this.acc = null; this.g1?.dispose(); this.g1 = null; Object.assign(this.post.look, { sat: 1, con: 1, gr: 1, vg: 1 }); this.post.look.tint = [1, 1, 1]; this.post.look.lift = [0, 0, 0]; this.cam.position.copy(this.p0); this.cam.quaternion.copy(this.q0); this.close(); }
  size() { const { W, H } = this.post, mk = t => new THREE.WebGLRenderTarget(W, H, { type: t, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter }); this.acc?.forEach(r => r.dispose()); this.g1?.dispose(); const ok = this.R.extensions.has('EXT_color_buffer_float') && this.R.extensions.has('OES_texture_float_linear'); this.acc = [0, 1].map(() => mk(ok ? THREE.FloatType : THREE.HalfFloatType)); this.g1 = mk(THREE.HalfFloatType); this.dirty(); }
  // камера стоит на своём месте
  put() { const c = this.cam; c.position.copy(this.p); c.quaternion.setFromEuler(this.eu); if (Math.abs(c.fov - this.zoom) > .001) { c.fov = this.zoom; } c.updateProjectionMatrix(); c.updateMatrixWorld(); }
  depth(x, y) { this.dep.uniforms.dt.value = this.post.main.depthTexture; this.dep.uniforms.p.value.set(x, y); blit(this.R, this.dep, this.d1); this.R.readRenderTargetPixels(this.d1, 0, 0, 1, 1, this.px4); this.R.setRenderTarget(null); const [a, b, c, d] = this.px4, z = a / 255 + b / 65025 + c / 16581375, { near: n, far: f } = this.cam; return cl(n * f / (f - z * (f - n)), n * 2, f * .9); }
  // ——— Один снимок ———
  snap() {
    const { cam: c, post, n, R } = this, i = n + 1; this.put(); const e = c.projectionMatrix.elements, a = this.lens, r = Math.sqrt(hal(i, 5)) * a, th = hal(i, 7) * 6.2832, ox = Math.cos(th) * r, oy = Math.sin(th) * r;
    c.position.add((this.v3 ||= new THREE.Vector3()).set(ox, oy, 0).applyQuaternion(c.quaternion)); c.updateMatrixWorld(); e[8] += -e[0] * ox / this.F + (hal(i, 2) - .5) * 2 / post.w; e[9] += -e[5] * oy / this.F + (hal(i, 3) - .5) * 2 / post.h; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); U.uFrame.value = i % 8;
    for (const [j, q] of this.L.entries()) { const w = hal(i, 11 + j * 2) * 2 - 1, g = hal(i, 13 + j * 4) * 6.2832, s = Math.sqrt(1 - w * w); q.l.position.set(q.p.x + s * Math.cos(g) * q.r, q.p.y + w * q.r, q.p.z + s * Math.sin(g) * q.r); }
    let src; try { src = this.shoot(); } finally { for (const q of this.L) q.l.position.copy(q.p); }
    const G = this.gi.uniforms; G.t.value = src.texture; G.dt.value = post.main.depthTexture; G.I.value.copy(c.projectionMatrixInverse); G.P.value.copy(c.projectionMatrix); G.px.value.set(1 / post.w, 1 / post.h); G.sd.value = i; G.far.value = this.reach(); G.k.value = 1; blit(R, this.gi, this.g1);
    const [A, B] = this.acc, M = this.mix.uniforms; M.a.value = A.texture; M.b.value = this.g1.texture; M.k.value = 1 / i; blit(R, this.mix, B); this.acc = [B, A]; this.n = i; this.put();
  }
  get lens() { return this.S.ap <= 0 ? 0 : Math.pow(this.S.ap, 2) * .045 * Math.min(this.F, this.reach() * 1.2); }
  get want() { return this.need || WANT[this.lvl()] || 200; }
  show() { const q = LOOKS[this.S.look], k = this.post.look; k.sat = q.sat; k.con = q.con; k.tint = q.tint; k.lift = q.lift; k.gr = q.gr; k.vg = q.vg; this.post.finish(this.acc[0], this.cam, { bloom: this.glow() * this.S.bl, dof: 0, time: 0, ex: this.S.ex, fade: 1 }); }
  // ——— Кадр за кадром: пока камера движется, рисуется обычная картинка, потом копится снимок ———
  step(dt) {
    dt = Math.min(dt, .1); const k = this.k, f = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0), s = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0), u = (k.KeyE || k.Space ? 1 : 0) - (k.KeyQ ? 1 : 0), sp = this.reach() * (k.ShiftLeft || k.ShiftRight ? 1 : .36), t = (this.v4 ||= new THREE.Vector3()).set(s * sp, 0, -f * sp).applyEuler(this.eu); t.y += u * sp * .7; this.v.lerp(t, 1 - Math.exp(-9 * dt));
    if (this.v.length() > sp * .004) { this.p.addScaledVector(this.v, dt); this.keep(); this.dirty(); } else this.v.set(0, 0, 0); if (this.moved) { this.moved = 0; this.dirty(); }
    if (this.quiet < .12 && this.n === 0) { this.quiet += dt; this.put(); const e = this.cam.projectionMatrix.elements, q = LOOKS[this.S.look], l = this.post.look; Object.assign(l, { sat: q.sat, con: q.con, tint: q.tint, lift: q.lift, gr: q.gr, vg: q.vg }); this.live(this.lens * e[5] * this.post.H / 2 / (17 * this.post.H / 1080)); this.bar(0); return; }
    if (this.n < this.want) { this.snap(); this.show(); this.bar(this.n / this.want); }
  }
  bar(k) { const p = Math.round(k * 100); if (p === this.bp) return; this.bp = p; $('#shB').style.width = p + '%'; $('#shT').textContent = p >= 100 ? 'Кадр готов' : p ? 'Кадр проявляется, ' + p + ' %' : 'Выбирай ракурс'; }
  keep() { const [x0, x1, y0, y1, z0, z1] = this.area(); this.p.set(cl(this.p.x, x0, x1), cl(this.p.y, y0, y1), cl(this.p.z, z0, z1)); }
  // ——— Сохранить: полный размер кадра, выбранная рамка ———
  save() {
    if (!this.n) return; this.show(); const c = this.cvs, W = c.width, H = c.height, r = FRAMES[this.S.frame][1] || W / H; let w = W, h = Math.round(W / r); if (h > H) { h = H; w = Math.round(H * r); } const o = document.createElement('canvas'); o.width = w; o.height = h; o.getContext('2d').drawImage(c, (W - w) / 2, (H - h) / 2, w, h, 0, 0, w, h);
    return new Promise(ok => o.toBlob(b => { if (this.url) URL.revokeObjectURL(this.url); this.url = URL.createObjectURL(b); this.blob = b; const a = document.createElement('a'), d = new Date(), z = n => String(n).padStart(2, '0'); a.href = this.url; a.download = `Glow ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}.png`; a.click(); $('#shI').src = this.url; $('#shN').textContent = `${w}×${h}`; $('#shP').hidden = false; ok([w, h, b.size]); }, 'image/png'));
  }
  // ——— Управление ———
  ui() { document.querySelectorAll('[data-look]').forEach(b => b.setAttribute('aria-pressed', b.dataset.look === this.S.look)); document.querySelectorAll('[data-fr]').forEach(b => b.setAttribute('aria-pressed', b.dataset.fr === this.S.frame)); $('#shG').setAttribute('aria-pressed', !!this.S.grid); $('#shX').hidden = !this.S.grid; const r = FRAMES[this.S.frame][1], f = $('#shF'), a = innerWidth / innerHeight; f.hidden = !r; if (r) { const w = r > a ? innerWidth : innerHeight * r, h = r > a ? innerWidth / r : innerHeight; for (const q of [f, $('#shX')]) { q.style.width = w + 'px'; q.style.height = h + 'px'; } } else { $('#shX').style.width = '100vw'; $('#shX').style.height = '100vh'; } }
  bind() {
    const S = this.S, seg = (el, L, at, f) => el.replaceChildren(...Object.entries(L).map(([k, v]) => { const b = document.createElement('button'); b.dataset[at] = k; b.textContent = v.n || v[0]; b.onclick = () => { f(k); this.ui(); this.again(); }; return b; })); seg($('#shL'), LOOKS, 'look', k => S.look = k); seg($('#shR'), FRAMES, 'fr', k => S.frame = k);
    const sl = (id, f) => { const e = $(id), g = () => { e.style.setProperty('--p', (e.value - e.min) / (e.max - e.min) * 100 + '%'); }; e.addEventListener('input', () => { g(); f(+e.value); }); this['g' + id] = g; g(); }; sl('#shA', v => { S.ap = v / 100; this.dirty(); }); sl('#shZ', v => { this.zoom = 14 + (100 - v) * .66; this.dirty(); }); sl('#shE', v => { S.ex = 2 ** (v / 50); this.again(); }); sl('#shO', v => { S.bl = v / 50; this.again(); });
    $('#shG').onclick = () => { S.grid ^= 1; this.ui(); }; $('#shS').onclick = () => this.save(); $('#shQ').onclick = () => this.stop(); $('#shC').onclick = () => { $('#shP').hidden = true; };
    const mine = e => this.on && e.target === this.cvs; let at = null, far = 0; const P = new Map(); let pin = 0;
    addEventListener('pointerdown', e => { if (!mine(e)) return; e.stopImmediatePropagation(); P.set(e.pointerId, [e.clientX, e.clientY]); at = [e.clientX, e.clientY]; far = 0; try { this.cvs.setPointerCapture(e.pointerId); } catch { } }, true);
    addEventListener('pointermove', e => { if (!mine(e)) return; e.stopImmediatePropagation(); const q = P.get(e.pointerId); if (!q) return; const dx = e.clientX - q[0], dy = e.clientY - q[1]; q[0] = e.clientX; q[1] = e.clientY; far += Math.abs(dx) + Math.abs(dy); if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pin) this.zoomTo(this.zoom * pin / d); pin = d; return; } if (far < 5) return; const k = this.cam.fov * Math.PI / 180 / innerHeight; this.eu.y += dx * k; this.eu.x = cl(this.eu.x + dy * k, -1.5, 1.5); this.moved = 1; }, true);
    const up = e => { if (!mine(e)) return; e.stopImmediatePropagation(); P.delete(e.pointerId); pin = 0; if (e.type === 'pointerup' && far < 5 && at) this.focus(e.clientX, e.clientY); at = null; }; addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
    addEventListener('wheel', e => { if (!mine(e)) return; e.preventDefault(); e.stopImmediatePropagation(); this.zoomTo(this.zoom * Math.exp(e.deltaY * .0007)); }, { passive: false, capture: true });
    addEventListener('keydown', e => { if (!this.on || e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.code)) return; if (e.code === 'Tab' || e.target.matches?.('input') && /^Arrow|Home|End/.test(e.code) || e.target.matches?.('button') && /^(Enter|Space)$/.test(e.code)) { e.stopImmediatePropagation(); return; } e.stopImmediatePropagation(); if (e.code === 'Space') e.preventDefault(); if (e.repeat) return; if (e.code === 'Escape' || e.code === 'KeyP') { if (!$('#shP').hidden) $('#shP').hidden = true; else this.stop(); } else if (e.code === 'Enter') this.save(); else if (e.code === 'KeyG') $('#shG').click(); else if (e.code === 'KeyH') document.body.classList.toggle('bare'); else this.k[e.code] = true; }, true);
    addEventListener('keyup', e => { if (!this.on) return; e.stopImmediatePropagation(); this.k[e.code] = false; }, true); addEventListener('blur', () => this.k = {}); addEventListener('resize', () => { if (this.on) { this.size(); this.put(); this.ui(); } });
  }
  zoomTo(z) { this.zoom = cl(z, 14, 80); const e = $('#shZ'); e.value = 100 - (this.zoom - 14) / .66; this['g#shZ'](); this.dirty(); }
  focus(x, y) { this.F = this.depth(x / innerWidth, 1 - y / innerHeight); const f = $('#shD'); f.style.left = x + 'px'; f.style.top = y + 'px'; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); this.dirty(); this.quiet = 1; }
  // обработка меняется без пересъёмки
  again() { if (this.n) this.show(); }
}
