// Крупные текстуры. Рисованные картинки запоминают, как их рисовали, и по команде рисуются заново в 2–4 раза крупнее.
import * as THREE from './lib/three.module.js';
const LIST = [], RAW = new Set(['getImageData', 'putImageData', 'createImageData']), SKIP = new Set(['measureText', 'isPointInPath', 'createLinearGradient', 'createRadialGradient', 'createConicGradient', 'createPattern', 'getTransform', 'getContextAttributes']);
export function canvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), rec = c.rec = { log: [], raw: false, shut: false, late: false }, fn = {};
  const add = o => { if (rec.shut) rec.late = true; else rec.log.push(o); };
  return [c, new Proxy(g, {
    get(_, k) { const v = g[k]; if (typeof v !== 'function') return v; return fn[k] ||= (...a) => { if (RAW.has(k)) rec.raw = true; else if (!SKIP.has(k)) add([k, a]); return g[k](...a); }; },
    set(_, k, v) { g[k] = v; if (!rec.shut) rec.log.push([k, v, 1]); return true; } })];
}
export function keep(t) { const r = t.image?.rec; if (!r) return t; r.shut = true; if (!r.raw && r.log.length > 3) LIST.push({ t, c: t.image, r, k: 1, tag: TAG }); else r.log = []; return t; }
// перерисовка порциями: после каждых нескольких миллисекунд отдаёт управление, чтобы кадр не дёрнулся
function* redraw(e, k) {
  const n = document.createElement('canvas'); n.width = Math.round(e.c.width * k); n.height = Math.round(e.c.height * k); yield* replay(n.getContext('2d', { willReadFrequently: true }), e, k, 0); return n;
}
// повтор записанного рисунка в полосу, которая начинается на высоте top. Браузер рисует не сразу, а копит, поэтому копилка сбрасывается чтением одной точки
function* replay(g, e, k, top) {
  g.canvas.width = g.canvas.width; g.setTransform(k, 0, 0, k, 0, -top); let t = performance.now(), i = 0;
  for (const [f, a, set] of e.r.log) {
    if (set) g[f] = f === 'shadowBlur' || f === 'shadowOffsetX' || f === 'shadowOffsetY' ? a * k : f === 'filter' ? String(a).replace(/([\d.]+)px/g, (_, v) => v * k + 'px') : a;
    else { g[f](...a); if (f === 'setTransform' || f === 'resetTransform') { const m = g.getTransform(); g.setTransform(m.a * k, m.b * k, m.c * k, m.d * k, m.e * k, m.f * k - top); } }
    if (++i % 4 === 0) { g.getImageData(0, 0, 1, 1); if (performance.now() - t > 3) { yield; t = performance.now(); } }
  }
  g.getImageData(0, 0, 1, 1); if (performance.now() - t > 1.5) yield;
}
// картинка уходит в видеокарту полосами и только потом заменяет прежнюю
const PUT = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, a: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D t;uniform vec2 a;varying vec2 v;void main(){gl_FragColor=texture2D(t,vec2(v.x,(v.y-a.x)*a.y));}', blending: THREE.NoBlending, depthTest: false, depthWrite: false });
// первая загрузка большой картинки такими же полосами
export function* first(R, t) { const r = t.image.rec; if (r && !r.raw && r.log.length > 3) yield* put(R, t, null, { c: t.image, r }, 1); }
export function* put(R, t, big, e, k) {
  const w = big ? big.width : Math.round(e.c.width * k), h = big ? big.height : Math.round(e.c.height * k), H = Math.max(64, Math.min(h, Math.ceil(1.2e6 / w))), rt = new THREE.WebGLRenderTarget(w, h, { colorSpace: t.colorSpace, generateMipmaps: false, minFilter: t.minFilter, magFilter: t.magFilter, wrapS: t.wrapS, wrapT: t.wrapT, anisotropy: t.anisotropy, depthBuffer: false });
  const c = document.createElement('canvas'); c.width = w; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }), st = new THREE.CanvasTexture(c); st.colorSpace = t.colorSpace; st.generateMipmaps = false; st.minFilter = st.magFilter = THREE.NearestFilter; rt.scissorTest = true;
  for (let y = 0; y < h; y += H) { // y считается снизу, как в видеокарте
    if (big) { g.clearRect(0, 0, w, H); g.drawImage(big, 0, h - y - H, w, H, 0, 0, w, H); } else yield* replay(g, e, k, h - y - H); st.needsUpdate = true; PUT.uniforms.t.value = st; PUT.uniforms.a.value.set(y / h, h / H); rt.scissor.set(0, y, w, Math.min(H, h - y)); rt.texture.generateMipmaps = y + H >= h;
    const old = R.getRenderTarget(), ac = R.autoClear; R.autoClear = false; tri.material = PUT; R.setRenderTarget(rt); R.render(sc0, cam0); R.setRenderTarget(old); R.autoClear = ac; yield; }
  rt.scissorTest = false; st.dispose(); if (big) big.width = big.height = 0; c.width = c.height = 0; drop(R, t); t.dispose(); const p = R.properties.get(t); p.__webglTexture = R.properties.get(rt.texture).__webglTexture; p.__webglInit = true; p.__version = t.version; t.hd = rt;
}
// вернуть обычную картинку, крупную убрать из видеопамяти
export function drop(R, t) { if (!t.hd) return false; t.hd.dispose(); t.hd = null; R.properties.remove(t); t.needsUpdate = true; return true; }
let TAG = 'base'; export const tag = n => { TAG = n; };
// огромное размытие в четырёхкратном размере держало бы кадр, а мягкому свечению хватает двукратного
// список работ: каждая перерисовывает одну картинку. Чужим сценам крупные картинки не нужны
export function jobs(R, K, cap, on) {
  const out = []; for (const e of LIST) { if (e.r.late) { if (e.k > 1) { drop(R, e.t); e.k = 1; } continue; } const k = on.has(e.tag) ? Math.max(1, Math.min(K, (e.r.soft ??= e.r.log.some(q => q[0] === 'shadowBlur' && q[1] > 60) ? 2 : 9), cap / Math.max(e.c.width, e.c.height))) : 1; if (Math.abs(k - e.k) < .01) continue;
    if (k === 1) { drop(R, e.t); e.k = 1; } else out.push(() => (function* () { yield* put(R, e.t, null, e, k); e.k = k; })()); }
  return out;
}

// ——— Карты поверхностей: считаются на видеокарте один раз и повторяются без швов ———
const COM = /* glsl */`varying vec2 v; uniform float E;
float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float H(vec2 i,float N){return h(mod(i,N)+N*.137);} vec2 H2(vec2 i,float N){return vec2(H(i,N),H(i+17.,N));}
float n(vec2 u,float N){vec2 p=u*N,i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(H(i,N),H(i+vec2(1,0),N),f.x),mix(H(i+vec2(0,1),N),H(i+vec2(1,1),N),f.x),f.y);}
float fb(vec2 u,float N){return n(u,N)*.5+n(u+.31,N*2.)*.27+n(u+.17,N*4.)*.15+n(u+.53,N*8.)*.08;}
float seg(vec2 p,vec2 a,vec2 d,float l,float bend){vec2 q=p-a;float t=clamp(dot(q,d),-l,l);vec2 c=d*t+vec2(-d.y,d.x)*bend*(1.-t*t/(l*l));return length(q-c);}
float cells(vec2 u,float N,out float o){vec2 p=u*N,i=floor(p),f=fract(p);float a=9.,b=9.;o=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),r=g+.15+.7*H2(i+g,N)-f;float d=dot(r,r);if(d<a){b=a;a=d;o=H(i+g+5.,N);}else if(d<b)b=d;}return sqrt(b)-sqrt(a);}
`;
// каждая функция S возвращает (высота, a, b)
const SET = {
  // износ гладких вещей: тонкие царапины, разводы и отпечатки, пыль с ворсинками. Повтор через 3 единицы
  uTs: [1.6, `vec3 S(vec2 u){ float s=0.; for(int k=0;k<3;k++){ float N=k==0?9.:k==1?26.:60.; vec2 p=u*N,i=floor(p),f=fract(p); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); for(int m=0;m<2;m++){ vec2 c=i+g+float(m)*31.; float r=H(c+3.,N),a=(r<.6?.35+.5*(H(c+9.,N)-.5):H(c+9.,N)*6.283); vec2 d=vec2(cos(a),sin(a)); float l=.25+.7*H(c+11.,N),w=max((.0011+.0016*H(c+13.,N))*(k==0?.8:k==1?1.9:3.4),1.3*E*N); float q=seg(f,g+H2(c,N),d,l,.12*(H(c+15.,N)-.5)); s+=smoothstep(w,w*.2,q)*step(.35,H(c+21.,N))*(.25+.75*H(c+23.,N))*(k==0?1.:k==1?.6:.32); } } }
      float sm=fb(u+.06*vec2(fb(u,6.),fb(u+.5,6.)),5.); { vec2 p=u*4.,i=floor(p),f=fract(p); if(H(i+2.,4.)>.55){ float a=H(i+7.,4.)*6.283; vec2 q=f-.32-.36*H2(i+4.,4.); q=mat2(cos(a),-sin(a),sin(a),cos(a))*q; float el=length(q*vec2(1.,.72))*7.5,rg=.5+.5*sin((length(q*vec2(1.,.8)+vec2(0.,.03))+.012*n(u,64.))*520.); sm=mix(sm,.30+.5*rg,smoothstep(1.,.75,el)*.75*(.4+.6*n(u,90.))); } }
      float du=0.; for(int k=0;k<2;k++){ float N=k==0?70.:190.; vec2 p=u*N,i=floor(p),f=fract(p); float r=H(i+41.,N); du=max(du,step(k==0?.80:.70,r)*smoothstep(1.,.5,length(f-.3-.4*H2(i,N))/(.05+.13*H(i+3.,N)))*(k==0?1.:.6)); }
      { float N=7.; vec2 p=u*N,i=floor(p),f=fract(p); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),c=i+g+60.; float a=H(c,N)*6.283; du=max(du,.8*step(.55,H(c+8.,N))*smoothstep(.0052,.0020,seg(f,g+H2(c+2.,N),vec2(cos(a),sin(a)),.08+.16*H(c+5.,N),.10*(H(c+6.,N)-.5)))); } }
      du=max(du,.20*n(u,900.)*smoothstep(.45,.75,fb(u+.2,7.))); return vec3(-s*.00022,sm,du); }`],
  // кожа: поры и складки. Повтор через 4 единицы
  uTl: [1, `vec3 S(vec2 u){ vec2 w=u+.0012*vec2(n(u,240.),n(u+.4,240.)); float o,q=cells(w,150.,o),o2,q2=cells(w+.2,330.,o2); float a=n(u,126.)*.6+n(u+.7,282.)*.4,cr=fb(u,14.); float hh=.55*smoothstep(0.,.30,q)+.22*smoothstep(0.,.26,q2)+.25*a; hh-=.25*smoothstep(.47,.5,cr)*smoothstep(.53,.5,cr); float po=smoothstep(.10,.03,length(fract(u*210.)-.3-.4*H2(floor(u*210.),210.)))*step(.72,H(floor(u*210.)+9.,210.)); return vec3((hh-po*.35)*.0024,a,.5*o+.5*fb(u,40.)); }`],
  // ткань: нити внахлёст, скрутка, ворсинки. Повтор через 4 единицы
  uTc: [1, `vec3 S(vec2 u){ vec2 p=u*104.; p+=.10*vec2(n(u,60.)-.5,n(u+.3,60.)-.5); vec2 i=floor(p),f=fract(p)-.5; float k=mod(i.x+i.y,2.); vec2 q=k<.5?f:f.yx; float id=k<.5?H(vec2(i.y,3.),104.):H(vec2(i.x,57.),104.); float r=sqrt(max(0.,1.-q.y*q.y*4.6))*(.55+.45*cos(q.x*3.1)); float tw=.5+.5*sin((q.x*1.0+q.y*1.7)*22.); float fz=n(u,1500.); float hh=r*(.80+.20*tw)+.08*fz; return vec3(hh*.0050,clamp(r*(.72+.28*tw),0.,1.),clamp(.5+.45*(id-.5)+.35*(fz-.5),0.,1.)); }`],
  // штукатурка и бетон: зерно, раковины, волосяные трещины. Повтор через 8 единиц
  uTp: [1, `vec3 S(vec2 u){ float s=fb(u,4.),g=n(u,184.)*.5+n(u+.3,410.)*.3+n(u+.6,1100.)*.2,m=fb(u+.4,24.); vec2 i=floor(u*90.); float pt=smoothstep(1.,.55,length(fract(u*90.)-.3-.4*H2(i,90.))/(.05+.16*H(i+3.,90.)))*step(.86,H(i+9.,90.)); float o,c=cells(u+.02*vec2(fb(u,20.),fb(u+.5,20.)),5.,o),cr=smoothstep(.010,.0,c)*smoothstep(.52,.62,fb(u+.8,6.)); return vec3((g*.55+m*.9-pt*1.1-cr*1.2)*.0026,s,clamp(1.-.55*pt-.6*cr-.18*(1.-g),0.,1.)); }`],
  // кирпич: песок, сколы, каверны. Повтор через 8 единиц
  uTb: [1, `vec3 S(vec2 u){ float hb=fb(u,32.),g=n(u,368.)*.6+n(u+.2,900.)*.4,pt=smoothstep(.68,.88,n(u,248.))*.6; float o,c=cells(u+.004*vec2(n(u,90.),n(u+.5,90.)),120.,o); float gr=smoothstep(.32,.0,c)*step(.86,o)*.0+step(.90,o)*smoothstep(0.,.25,c); return vec3((hb*2.4+g*.35-pt*.7+gr*.45)*.0050,hb,clamp((1.-.55*pt)*(.72+.42*g)+gr*.12,0.,1.)); }`],
  // пластик и порошковая краска: мелкая шагрень. Повтор через 2 единицы
  uTg: [1, `vec3 S(vec2 u){ float o,c=cells(u,620.,o),g=n(u,640.); float hh=smoothstep(0.,.45,c)*(.6+.4*o)+.25*n(u,1300.); return vec3(hh*.0005,g,fb(u,30.)); }`] };
const mk = (w, h) => { const rt = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4, depthBuffer: false }); return rt; };
const tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)));
tri.frustumCulled = false; const cam0 = new THREE.Camera(), sc0 = new THREE.Scene(); sc0.add(tri);
// большая карта считается плитками: видеокарта не замирает надолго
export function* tiles(R, m, rt, T = 512) {
  { const old = R.getRenderTarget(); tri.material = m; m.depthTest = m.depthWrite = false; R.setRenderTarget(rt); try { R.compile(sc0, cam0); } catch { } R.setRenderTarget(old); const p = R.properties.get(m).currentProgram; for (let i = 0; p && i < 3000 && !p.isReady(); i++) yield; }
  const gen = rt.texture.generateMipmaps; rt.texture.generateMipmaps = false; rt.scissorTest = true;
  for (let y = 0; y < rt.height; y += T) for (let x = 0; x < rt.width; x += T) { rt.scissor.set(x, y, T, T); const last = y + T >= rt.height && x + T >= rt.width; if (last) rt.texture.generateMipmaps = gen; const old = R.getRenderTarget(), ac = R.autoClear; R.autoClear = false; tri.material = m; m.depthTest = m.depthWrite = false; R.setRenderTarget(rt); R.render(sc0, cam0); R.setRenderTarget(old); R.autoClear = ac; yield; }
  rt.scissorTest = false; m.dispose();
}
export function* surface(R, key, size, U) {
  const [k, src] = SET[key], rt = mk(size, size), m = new THREE.ShaderMaterial({ uniforms: { E: { value: Math.max(1 / size, 1 / 8192) } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: COM + src + `void main(){ vec3 a=S(v); vec2 g=vec2(a.x-S(v+vec2(E,0.)).x,a.x-S(v+vec2(0.,E)).x)/E*${k.toFixed(2)}; gl_FragColor=vec4(clamp(g*.5+.5,0.,1.),a.y,a.z); }` });
  yield* tiles(R, m, rt); U[key].value?.dispose?.(); const old = U[key].rt; U[key].rt = rt; U[key].value = rt.texture; old?.dispose();
}
export const KEYS = Object.keys(SET);
// крупная копия нарисованной картинки (для обложек)
export function* enlarge(c, k) { return c.rec && !c.rec.raw && c.rec.log.length > 3 ? yield* redraw({ c, r: c.rec }, k) : null; }

// ——— Счётчик видеопамяти: сколько отдано картинкам, кадрам и формам ———
const BPP = { 0x8058: 4, 0x8C43: 4, 0x881A: 8, 0x8814: 16, 0x8C3A: 4, 0x8229: 1, 0x822B: 2, 0x822D: 2, 0x822F: 4, 0x8231: 1, 0x822E: 4, 0x8230: 8, 0x81A5: 2, 0x8CAD: 8 }, TB = { 0x0DE1: 0, 0x8513: 1, 0x806F: 2, 0x8C1A: 3 };
export function meter(g) {
  const M = { tex: new Map(), buf: new Map(), sum: 0, get gb() { return M.sum / 1073741824; } }, on = {}, bb = {}; let unit = 0, rb = null;
  const put = (m, o, b) => { if (!o) return; M.sum += b - (m.get(o) || 0); m.set(o, b); }, del = (m, o) => { if (m.has(o)) { M.sum -= m.get(o); m.delete(o); } };
  const wrap = (n, f) => { const o = g[n]; g[n] = function (...a) { f(a); return o.apply(g, a); }; }, cur = t => on[unit * 4 + (TB[t >= 0x8515 && t <= 0x851A ? 0x8513 : t] ?? 0)];
  const px = (l, w, h) => { let s = 0; for (let i = 0; i < l; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i); return s; };
  wrap('activeTexture', a => unit = a[0] - 0x84C0); wrap('bindTexture', a => on[unit * 4 + (TB[a[0]] ?? 0)] = a[1]); wrap('bindBuffer', a => bb[a[0]] = a[1]); wrap('bindRenderbuffer', a => rb = a[1]);
  wrap('texStorage2D', ([t, l, f, w, h]) => put(M.tex, cur(t), px(l, w, h) * (BPP[f] || 4) * (t === 0x8513 ? 6 : 1))); wrap('texStorage3D', ([t, l, f, w, h, d]) => put(M.tex, cur(t), px(l, w, h) * d * (BPP[f] || 4)));
  wrap('texImage2D', a => { if (a[1]) return; const [t, , f] = a, w = a.length < 9 ? a[5].width : a[3], h = a.length < 9 ? a[5].height : a[4]; put(M.tex, cur(t), w * h * (BPP[f] || 4) * (t >= 0x8515 && t <= 0x851A ? 6 : 1)); });
  wrap('renderbufferStorage', ([, f, w, h]) => put(M.buf, rb, w * h * (BPP[f] || 4))); wrap('renderbufferStorageMultisample', ([, s, f, w, h]) => put(M.buf, rb, w * h * (BPP[f] || 4) * Math.max(1, s)));
  wrap('bufferData', ([t, d]) => put(M.buf, bb[t], typeof d === 'number' ? d : d?.byteLength || 0)); wrap('deleteTexture', a => del(M.tex, a[0])); wrap('deleteBuffer', a => del(M.buf, a[0])); wrap('deleteRenderbuffer', a => del(M.buf, a[0]));
  return M;
}
