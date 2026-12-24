// Кадр: зеркала панели и стола, запечённая окклюзия, боке, ореолы, плёночная обработка.
import * as THREE from './lib/three.module.js'; import { L as LD } from './lod.js';
import { U, blit, SP, PLATE_Y, BODY } from './mats.js';
const VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const sm = (fs, u) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 v;\n' + fs, uniforms: u });
const HF = THREE.HalfFloatType;

// Отражение относительно горизонтальной плоскости y = h
export class Mirror {
  constructor(h, u, um) { this.h = h; this.rt = new THREE.WebGLRenderTarget(4, 4, { type: HF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 }); u.value = this.rt.texture; this.m = um.value; this.cam = new THREE.PerspectiveCamera(); }
  size(w, h) { this.rt.setSize(Math.max(4, w | 0), Math.max(4, h | 0)); }
  render(R, scene, cam, hide, box) {
    const c = this.cam, e = cam.matrixWorld.elements, h = this.h; if (cam.position.y < h) return;
    c.position.set(cam.position.x, 2 * h - cam.position.y, cam.position.z);
    const f = new THREE.Vector3(-e[8], e[9], -e[10]), up = new THREE.Vector3(e[4], -e[5], e[6]); // отражённые оси
    c.up.copy(up); c.lookAt(f.add(c.position)); c.far = cam.far; c.near = cam.near; c.updateMatrixWorld(); c.projectionMatrix.copy(cam.projectionMatrix);
    this.m.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -h + .0005).applyMatrix4(c.matrixWorldInverse), p = c.projectionMatrix.elements, cp = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const q = new THREE.Vector4((Math.sign(cp.x) + p[8]) / p[0], (Math.sign(cp.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]); cp.multiplyScalar(2 / cp.dot(q)); p[2] = cp.x; p[6] = cp.y; p[10] = cp.z + 1; p[14] = cp.w; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    // зеркалим только ту часть кадра, где видна сама поверхность
    this.rt.scissorTest = false; if (box) { const [x0, x1, z0, z1] = box, W = this.rt.width, H = this.rt.height, lo = [1, 1], hi = [0, 0], v = new THREE.Vector4(); let ok = true; for (const x of [x0, x1]) for (const z of [z0, z1]) { v.set(x, h, z, 1).applyMatrix4(this.m); if (v.w < .2) { ok = false; continue; } lo[0] = Math.min(lo[0], v.x / v.w); lo[1] = Math.min(lo[1], v.y / v.w); hi[0] = Math.max(hi[0], v.x / v.w); hi[1] = Math.max(hi[1], v.y / v.w); }
      if (ok) { const a = lo.map(q => Math.max(0, q - .06)), b = hi.map(q => Math.min(1, q + .06)); if (b[0] <= a[0] || b[1] <= a[1]) return; this.rt.scissorTest = true; this.rt.scissor.set(a[0] * W | 0, a[1] * H | 0, Math.ceil((b[0] - a[0]) * W), Math.ceil((b[1] - a[1]) * H)); } }
    const vis = hide.map(o => o.visible); hide.forEach(o => o.visible = false); const au = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false;
    const t = this.u, old = t && t.value; if (t) t.value = null; // не читать текстуру, в которую пишем
    R.setRenderTarget(this.rt); R.setClearColor(0, 0); R.clear(); const lt = LD.t; LD.t = Math.max(1.5, lt * 2); R.render(scene, c); LD.t = lt; R.setRenderTarget(null); if (t) t.value = old; R.shadowMap.autoUpdate = au; hide.forEach((o, i) => o.visible = vis[i]);
  }
}

// Окклюзия плоскостей: сцена «освещается» с N направлений купола, карты глубины складываются
export function* aoSteps(R, scene, { hide = [], w, d, cx = 0, cz = 0, y, size = [1024, 768], N = 128, rad = 4.2, bias = .0016, target }) {
  const S = 1024, dt = new THREE.DepthTexture(S, S), rt = new THREE.WebGLRenderTarget(S, S, { depthTexture: dt }), cam = new THREE.OrthographicCamera(-rad, rad, rad, -rad, .1, Math.max(20, rad * 4.4));
  const acc = target || new THREE.WebGLRenderTarget(...size, { type: HF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false }), bm = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), M = new THREE.Matrix4();
  const m = sm(`uniform sampler2D t;uniform mat4 M;uniform vec4 r;uniform float y,k;void main(){vec3 p=vec3((v.x-.5)*r.x+r.z,y,(.5-v.y)*r.y+r.w);vec4 q=M*vec4(p,1.);float s=0.;for(int i=0;i<4;i++){vec2 o=(vec2(i&1,i>>1)-.5)/${S}.;s+=step(q.z-${bias},texture2D(t,q.xy+o).r);}if(any(lessThan(q.xy,vec2(0.)))||any(greaterThan(q.xy,vec2(1.))))s=4.;gl_FragColor=vec4(vec3(s*.25*k),1.);}`, { t: { value: dt }, M: { value: M }, r: { value: new THREE.Vector4(w, d, cx, cz) }, y: { value: y }, k: { value: 1 / N } });
  m.blending = THREE.AdditiveBlending; m.transparent = true; let vis, ac, au; const on = () => { vis = hide.map(o => o.visible); hide.forEach(o => o.visible = false); ac = R.autoClear; au = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setClearColor(0, 1); }, off = () => { R.autoClear = ac; R.shadowMap.autoUpdate = au; hide.forEach((o, i) => o.visible = vis[i]); R.setRenderTarget(null); }; on();
  R.setRenderTarget(acc); R.clear();
  for (let i = 0; i < N; i++) { const u = (i + .5) / N, a = i * 2.39996323, r = Math.sqrt(u), dir = new THREE.Vector3(r * Math.cos(a), Math.sqrt(1 - u) + .02, r * Math.sin(a)).normalize(); cam.position.copy(dir).multiplyScalar(Math.max(9, rad * 2.1)).add(new THREE.Vector3(cx, y, cz)); cam.up.set(0, 0, 1); cam.lookAt(cx, y, cz); cam.updateMatrixWorld();
    scene.overrideMaterial = bm; R.autoClear = true; R.setRenderTarget(rt); R.render(scene, cam); scene.overrideMaterial = null;
    M.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse); R.autoClear = false; blit(R, m, acc); if (i % 4 === 3) { off(); yield; on(); } }
  off(); rt.dispose(); dt.dispose(); return acc.texture;
}
export function bakeAO(...a) { const g = aoSteps(...a); let r; while (!(r = g.next()).done); return r.value; }

export class Post {
  constructor(R) {
    this.R = R; this.main = null; this.lv = [];
    this.down = sm(`uniform sampler2D t;uniform vec2 px;uniform float first;
      vec3 S(vec2 o){vec3 c=texture2D(t,v+o*px).rgb;return first>.5?min(c,vec3(40.)):c;}
      float kw(vec3 c){return first>.5?1./(1.+max(c.r,max(c.g,c.b))*.35):1.;}
      void main(){vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),e=S(vec2(0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2)),j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1));
      vec3 A=(j+k+l+m)*.25,B=(a+b+d+e)*.25,C=(b+c+e+f)*.25,D=(d+e+g+h)*.25,E=(e+f+h+i)*.25;float wa=.5*kw(A),wb=.125*kw(B),wc=.125*kw(C),wd=.125*kw(D),we=.125*kw(E);
      vec3 o=(A*wa+B*wb+C*wc+D*wd+E*we)/(wa+wb+wc+wd+we); if(first>.5){float L=max(o.r,max(o.g,o.b));o*=smoothstep(.35,1.7,L);} gl_FragColor=vec4(o,1.);}`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.up = sm(`uniform sampler2D t;uniform vec2 px;uniform float k;void main(){vec3 c=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)c+=texture2D(t,v+vec2(x,y)*px).rgb*float((2-abs(x))*(2-abs(y)));gl_FragColor=vec4(c/16.*k,1.);}`, { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } });
    this.up.blending = THREE.AdditiveBlending; this.up.transparent = true;
    // Сглаживание по времени: каждый кадр снят с крошечным сдвигом, кадры складываются с учётом движения камеры
    this.taa = sm(`uniform sampler2D t,h,dt;uniform mat4 M,V;uniform vec2 px,po;uniform float rs,rot,mvd,sp,hd;uniform vec2 jt;uniform vec3 ext;
      vec3 T(vec3 c){c=max(c,0.);return c/(1.+max(c.r,max(c.g,c.b)));}vec3 I(vec3 c){return c/max(.004,1.-max(c.r,max(c.g,c.b)));}
      vec3 Y(vec3 c){return vec3(.25*c.r+.5*c.g+.25*c.b,.5*c.r-.5*c.b,-.25*c.r+.5*c.g-.25*c.b);}vec3 R(vec3 c){return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
      vec3 H(vec2 u){vec2 s=u/po,c=floor(s-.5)+.5,f=s-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w=w1+w2,o=w2/w;vec2 a=(c-1.)*po,b=(c+o)*po,e=(c+2.)*po;
        vec3 r=texture2D(h,vec2(b.x,a.y)).rgb*w.x*w0.y+texture2D(h,vec2(a.x,b.y)).rgb*w0.x*w.y+texture2D(h,b).rgb*w.x*w.y+texture2D(h,vec2(e.x,b.y)).rgb*w3.x*w.y+texture2D(h,vec2(b.x,e.y)).rgb*w.x*w3.y;
        return max(r/(w.x*w0.y+w0.x*w.y+w.x*w.y+w3.x*w.y+w.x*w3.y),0.);}
      // кадр снимается мельче, чем показывается: каждая точка экрана собирается из ближайших к ней снимков последних кадров
      void main(){float dm=1.;vec2 ip=v/px,bc=floor(ip)+.5,bv=bc*px,bo=bv-v,sh=bc-ip+jt;vec3 m=vec3(0.),m2=vec3(0.),cf=vec3(0.),cw=vec3(0.);float wf=0.,ww=0.,dy=1.,wm=0.;
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=bv+vec2(x,y)*px;float d=texture2D(dt,o).r;if(d<dm){dm=d;bo=o-v;}vec4 q=texture2D(t,o);vec3 c=Y(T(q.rgb));dy=min(dy,q.a);m+=c;m2+=c*c;vec2 jo=vec2(x,y)+sh;float jd=dot(jo,jo),w=exp(-2.6*sp*sp*jd)+1e-6,z=exp(-2.2*jd);cf+=c*w;wf+=w;cw+=c*z;ww+=z;wm=max(wm,w);}
        m/=9.;vec3 sd=sqrt(max(m2/9.-m*m,0.));cf/=wf;cw/=ww;vec4 p=M*vec4((v+bo)*2.-1.,dm*2.-1.,1.);p/=p.w;{vec2 r=p.xz-vec2(${SP.x.toFixed(3)},${SP.z.toFixed(3)});if(rot!=0.&&p.y>.75&&p.y<.99&&dot(r,r)<2.7){float c=cos(rot),s=sin(rot);p.xz=vec2(${SP.x.toFixed(3)},${SP.z.toFixed(3)})+vec2(r.x*c+r.y*s,-r.x*s+r.y*c);}}if(ext.x!=0.&&!((p.z>-12.1&&abs(p.x)<9.8)||(p.z>-25.&&p.y<8.8&&abs(p.x)<8.))){float z0=p.z,z1=p.z-ext.x;p.x+=ext.y*(z1*z1-z0*z0);p.y+=ext.z*(z1*z1-z0*z0);p.z=z1;}p=V*p;vec2 u=dm<hd?v:p.xy/p.w*.5+.5-bo;float mv=length((u-v)/po),cn=sp>1.01?clamp(wm*1.7,.04,1.15):1.;
        if(rs>.5||any(lessThan(u,vec2(0.)))||any(greaterThan(u,vec2(1.)))){gl_FragColor=vec4(I(R(sp>1.01?cw:cf)),texture2D(t,v).a);return;}
        float ha=texture2D(h,u).a,dn=mvd*clamp(1.-min(dy,ha),0.,1.);vec3 hc=Y(T(mv<.02?texture2D(h,v).rgb:H(u))),e=sd*mix(1.35,.8,dn)+.002,dl=hc-m,k=abs(dl/e);float mk=max(k.x,max(k.y,k.z));if(mk>1.)hc=m+dl/mk;if(sp>1.01)cf=mix(cf,cw,max(dn,clamp(mv*.3-.15,0.,1.)*clamp(mk-.4,0.,1.)));
        cn=mix(cn,1.,clamp(mk-1.,0.,1.)*clamp(mv*.3,0.,1.));gl_FragColor=vec4(I(clamp(R(mix(hc,cf,mix(mix(.07,.13,clamp(mv*.2,0.,1.))*cn,.42,dn))),0.,.996)),texture2D(t,v).a);}`, { t: { value: null }, h: { value: null }, dt: { value: null }, M: { value: new THREE.Matrix4() }, V: { value: new THREE.Matrix4() }, rot: { value: 0 }, jt: { value: new THREE.Vector2() }, ext: { value: new THREE.Vector3() }, px: { value: new THREE.Vector2() }, rs: { value: 1 }, mvd: { value: 0 }, hd: { value: 0 }, po: { value: new THREE.Vector2() }, sp: { value: 1 } });
    this.prev = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.n = 0; this.reset = true;
    const lin = `uniform float n,f,zf,K;float Z(float d){return n*f/(f-d*(f-n));}float coc(float z){return clamp((z-zf)/z*K/zf,-1.,1.);}`;
    this.dof = sm(`uniform sampler2D t,dt;uniform vec2 px;uniform float R;${lin}
      float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){float zc=Z(texture2D(dt,v).r),cc=abs(coc(zc))*R;vec3 a=min(texture2D(t,v).rgb,vec3(24.));float w=1.,mx=cc;float an=ign(gl_FragCoord.xy)*6.283;
      for(int i=0;i<TAPS;i++){float r=sqrt((float(i)+.5)/float(TAPS))*R,g=float(i)*2.39996+an;vec2 o=vec2(cos(g),sin(g))*r;float z=Z(texture2D(dt,v+o*px).r),c=abs(coc(z))*R;if(z>zc)c=min(c,cc*1.6);float k=smoothstep(r-1.2,r+1.2,c);a+=min(texture2D(t,v+o*px).rgb,vec3(24.))*k;w+=k;mx=max(mx,k*c*step(z,zc));}
      gl_FragColor=vec4(a/w,mx/R);}`, { t: { value: null }, dt: { value: null }, px: { value: new THREE.Vector2() }, R: { value: 10 }, n: { value: .1 }, f: { value: 60 }, zf: { value: 5 }, K: { value: 1 } });
    this.dof.defines = { TAPS: 44 };
    this.fin = sm(`uniform sampler2D t,b,d;uniform vec2 px;uniform float bk,time,dofOn,ex,fade,sh,sat,con,gr,vg;uniform vec3 tint,lift;
      vec3 tm(vec3 c){c=max(c,0.);return c/(1.+max(c.r,max(c.g,c.b)));}
      vec3 aces(vec3 c){const mat3 A=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);c=A*c;c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.432951)+.238081);return clamp(B*c,0.,1.);}
      float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      void main(){vec3 c=texture2D(t,v).rgb;
      { // возврат резкости после сглаживания: усиливает мелкие детали, не выходя за яркость соседей
        vec3 e=tm(c),a=tm(texture2D(t,v+vec2(0.,px.y)).rgb),b_=tm(texture2D(t,v-vec2(0.,px.y)).rgb),l=tm(texture2D(t,v-vec2(px.x,0.)).rgb),r=tm(texture2D(t,v+vec2(px.x,0.)).rgb);
        vec3 mn=min(min(a,b_),min(l,r)),mx=max(max(a,b_),max(l,r)),hl=max(-min(mn,e)/(4.*mx+1e-4),(1.-max(mx,e))/(4.*mn-4.-1e-4));
        float lb=max(-.1875,min(max(hl.r,max(hl.g,hl.b)),0.))*sh; e=clamp((lb*(a+b_+l+r)+e)/(4.*lb+1.),0.,.996); c=e/max(.004,1.-max(e.r,max(e.g,e.b))); }
      if(dofOn>.5){vec4 s=vec4(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)s+=texture2D(d,v+vec2(x,y)*px*2.)*float((2-abs(x))*(2-abs(y)));s/=16.;c=mix(c,s.rgb,smoothstep(.1,.3,s.a));}
      vec3 bl=texture2D(b,v).rgb;c+=bl*bk;vec2 q=(v-.5)*vec2(px.y/px.x,1.)*vec2(.62,1.);c*=1.-.42*vg*smoothstep(.28,.95,length(q));
      c=aces(c*ex*tint);c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
      c=mix(vec3(dot(c,vec3(.25,.65,.10))),c,sat);c=clamp((c-.42)*con+.42,0.,1.);c+=lift*(1.-c);
      float g=h(gl_FragCoord.xy+fract(time)*vec2(171.,89.))+h(gl_FragCoord.xy*1.7+fract(time)*61.)-1.;c+=g*(.011+.012*(1.-c))*gr;gl_FragColor=vec4(c*fade,1.);}`, { t: { value: null }, b: { value: null }, d: { value: null }, px: { value: new THREE.Vector2() }, bk: { value: .1 }, time: { value: 0 }, dofOn: { value: 1 }, ex: { value: 1 }, sh: { value: .9 }, fade: { value: 1 }, sat: { value: 1 }, con: { value: 1 }, gr: { value: 1 }, vg: { value: 1 }, tint: { value: new THREE.Vector3(1, 1, 1) }, lift: { value: new THREE.Vector3() } });
    this.look = { sat: 1, con: 1, gr: 1, vg: 1, tint: [1, 1, 1], lift: [0, 0, 0] };
  }
  size(W, H, samples, sp = 1) { const w = Math.round(W / sp), h = Math.round(H / sp); this.W = W; this.H = H; this.sp = sp;
    this.main?.dispose(); this.main?.depthTexture?.dispose(); this.lv.forEach(r => r.dispose()); this.drt?.dispose(); this.hist?.forEach(r => r.dispose()); this.hist = [0, 1].map(() => new THREE.WebGLRenderTarget(W, H, { type: HF, depthBuffer: false })); this.reset = true; this.w = w; this.h = h;
    this.main = new THREE.WebGLRenderTarget(w, h, { type: HF, samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    this.drt = new THREE.WebGLRenderTarget(W >> 1, H >> 1, { type: HF, depthBuffer: false }); this.lv = []; let a = W >> 1, b = H >> 1;
    for (let i = 0; i < 7 && Math.min(a, b) > 6; i++) { this.lv.push(new THREE.WebGLRenderTarget(a, b, { type: HF, depthBuffer: false })); a >>= 1; b >>= 1; }
  }
  // сдвиг кадра на долю пикселя; вернуть проекцию на место — в render()
  jitter(cam) {
    const hal = (i, b) => { let f = 1, r = 0; while (i) { f /= b; r += f * (i % b); i = i / b | 0; } return r - .5; }; this.n = this.n % (this.sp > 1.01 ? 32 : 16) + 1; U.uFrame.value = this.n % 8;
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const e = cam.projectionMatrix.elements; this.j = [e[8], e[9]]; const jx = hal(this.n, 2), jy = hal(this.n, 3); this.taa.uniforms.jt.value.set(jx, jy); e[8] += jx * 2 / this.w; e[9] += jy * 2 / this.h;
  }
  render(cam, o) {
    const { R } = this, { over, mvd = over ? 1 : 0 } = o; let src = over || this.main;
    { const e = cam.projectionMatrix.elements; [e[8], e[9]] = this.j; const u = this.taa.uniforms, [a, b] = this.hist; u.mvd.value = mvd; u.t.value = src.texture; u.h.value = a.texture; u.dt.value = this.main.depthTexture; u.px.value.set(1 / this.w, 1 / this.h); u.po.value.set(1 / this.W, 1 / this.H); u.sp.value = this.sp; u.M.value.copy(this.vp).invert(); u.V.value.copy(this.prev); u.rot.value = this.rot || 0; u.rs.value = this.reset ? 1 : 0; blit(R, this.taa, b); this.hist = [b, a]; this.prev.copy(this.vp); this.reset = false; src = b; }
    this.finish(src, cam, o);
  }
  // ореолы, размытие и плёнка: из готового кадра на экран
  finish(src, cam, { bloom, focus, dof, time, ex, fade }) {
    const { R, lv, down, up, fin, look } = this, D = down.uniforms, Up = up.uniforms, F = fin.uniforms, sharp = src;
    lv.forEach((r, i) => { D.t.value = src.texture; D.px.value.set(1 / src.width, 1 / src.height); D.first.value = i ? 0 : 1; blit(R, down, r); src = r; });
    const ac = R.autoClear; R.autoClear = false; for (let i = lv.length - 1; i > 0; i--) { Up.t.value = lv[i].texture; Up.px.value.set(1 / lv[i].width, 1 / lv[i].height); Up.k.value = .86; blit(R, up, lv[i - 1]); } R.autoClear = ac;
    if (dof) { const u = this.dof.uniforms; u.t.value = sharp.texture; u.dt.value = this.main.depthTexture; u.px.value.set(1 / this.W, 1 / this.H); u.R.value = 17 * this.H / 1080; u.K.value = dof; u.zf.value = focus; u.n.value = cam.near; u.f.value = cam.far; blit(R, this.dof, this.drt); F.d.value = this.drt.texture; }
    F.t.value = sharp.texture; F.b.value = lv[0].texture; F.px.value.set(1 / this.W, 1 / this.H); F.bk.value = bloom; F.time.value = time; F.dofOn.value = dof ? 1 : 0; F.ex.value = ex; F.fade.value = fade; for (const k of ['sat', 'con', 'gr', 'vg']) F[k].value = look[k]; F.tint.value.set(...look.tint); F.lift.value.set(...look.lift); blit(R, fin, null);
  }
}
