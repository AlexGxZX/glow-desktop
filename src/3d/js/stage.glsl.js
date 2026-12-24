// Общий свет концерта: экран как большое светящееся полотно, пятна прожекторов на толпе, вспышки, дымка в воздухе.
import * as THREE from './lib/three.module.js';
const v3 = (...a) => ({ value: new THREE.Vector3(...a) }), f = (x = 0) => ({ value: x });
// клубящийся шум считается один раз и дальше читается готовым
function noise() { const N = 64, d = new Uint8Array(N ** 3 * 2), o = [[8, .55], [16, .28], [32, .17]].map(([n, a]) => { const L = new Float32Array(n ** 3); let s = 7 + n; for (let i = 0; i < L.length; i++) { s = s * 16807 % 2147483647; L[i] = s / 2147483647; } return [n, a, L, Array.from({ length: N }, (_, i) => { const x = i / N * n, k = Math.floor(x), f = x - k; return [k, (k + 1) % n, f * f * (3 - 2 * f)]; })]; }); for (let z = 0, q = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, q++) { let v = 0, w = 0; for (const [n, a, L, T] of o) { const [x0, x1, fx] = T[x], [y0, y1, fy] = T[y], [z0, z1, fz] = T[z], g = (Y, Z) => { const b = n * (Y + n * Z), m = L[b + x0]; return m + (L[b + x1] - m) * fx; }, p = g(y0, z0), r = g(y0, z1), m = p + (g(y1, z0) - p) * fy; w = m + (r + (g(y1, z1) - r) * fy - m) * fz; v += a * w; } d[q * 2] = v * 255; d[q * 2 + 1] = w * 255; } const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGFormat; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t; }
export const G = { uNz: { value: noise() }, uT: f(), uB: f(), uE: f(), uMood: { value: new THREE.Vector4() }, uWave: { value: new THREE.Vector4(0, 0, -99, 0) }, uScr: { value: null }, uCov: { value: null }, uMap: { value: null }, uPal: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1, 1, 1)) }, uSL: f(1), uFlash: v3(), uFire: v3(), uHaze: f(.012), uHz: v3(), uAmb: v3(.012, .014, .02), uHome: f(0), uBand: f(0), uBandM: f(0), uDuck: f(0) };
// экран: центр (0, SY, SZ), половины SW, SH; пятна света на полу: карта MX x MZ метров
export const SY = 7.4, SZ = -8.6, SW = 11, SH = 4.5, MAP = { x: 52, z0: -14, z1: 58 };
export const HEAD = `uniform float uT,uB,uE,uSL,uHaze,uHome,uBand,uBandM,uDuck;uniform vec4 uMood,uWave;uniform sampler2D uScr,uCov,uMap;uniform vec3 uPal[4],uFlash,uFire,uHz,uAmb;`;
export const LIT = HEAD + `
#define PI 3.14159265
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float h3(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
uniform sampler3D uNz;
float fbm(vec3 p){return texture(uNz,p*.125).r;}
float vn(vec3 p){return texture(uNz,(p+p.yzx*.37)*.03125).g;}
vec3 scrAt(vec2 xy,float l){return textureLod(uScr,clamp(vec2(xy.x/${(SW * 2).toFixed(1)}+.5,(xy.y-${SY})/${(SH * 2).toFixed(1)}+.5),.02,.98),l).rgb*uSL;}
// свет большого экрана: ближайший к точке участок, размытый по расстоянию
vec3 scrLight(vec3 p,vec3 n,float wrap){vec3 S=vec3(clamp(p.x,-9.,9.),clamp(p.y+1.,4.,10.),${SZ.toFixed(1)}),L=S-p;float d2=dot(L,L),d=sqrt(d2);L/=d;float a=step(${SZ.toFixed(1)}+.05,p.z)*clamp(L.z*-1.,0.,1.);float nl=clamp((dot(n,L)+wrap)/(1.+wrap),0.,1.);return scrAt(S.xy,clamp(4.5+log2(1.+d*.08),4.5,8.))*nl*a*198./(PI*d2+99.)*2.6;}
vec3 scrSpec(vec3 p,vec3 r,float ro){if(r.z>-.01||p.z<${SZ.toFixed(1)})return vec3(0.);float t=(${SZ.toFixed(1)}-p.z)/r.z;vec2 q=(p+r*t).xy,o=abs(q-vec2(0.,${SY}))-vec2(${SW}.,${SH});float w=ro*t*.9+.08,m=clamp(.5-max(o.x,o.y)/(2.*w),0.,1.);return scrAt(q,clamp(log2(1.+w*60.),0.,8.))*m*m*(3.-2.*m);}
vec4 spots(vec3 p){vec2 u=vec2(p.x/${(MAP.x * 2).toFixed(1)}+.5,(p.z-(${MAP.z0}.))/${(MAP.z1 - MAP.z0).toFixed(1)});if(any(lessThan(u,vec2(0.)))||any(greaterThan(u,vec2(1.))))return vec4(0.);return texture2D(uMap,u);}
vec3 fog(vec3 c,vec3 p){vec3 d=p-cameraPosition;float l=length(d);d/=l;float a=1.-exp(-l*uHaze);float s=pow(clamp(dot(d,normalize(vec3(0.,7.,-6.)-cameraPosition)),0.,1.),3.);return mix(c,uAmb*1.6+uHz*(.10+.55*s),a*.85);}
float ggx(float nh,float a){float d=nh*nh*(a*a-1.)+1.;return a*a/(PI*d*d);}
float gSp=1.; // доля зеркального блика: у людей кожа, ткань и волосы матовые
vec3 light(vec3 p,vec3 n,vec3 V,vec3 al,float ro,float me,float ao){
  vec3 F0=mix(vec3(.04),al,me),R=reflect(-V,n),df=al*(1.-me);float nv=clamp(dot(n,V),0.,1.);vec3 F=F0+(max(vec3(1.-ro),F0)-F0)*pow(1.-nv,5.);F*=gSp;
  vec3 c=df*(scrLight(p,n,.35)+uAmb*(1.2+.8*n.y)+uHz*.10*(1.+n.y*.3));
  vec4 sp=spots(p);vec3 Ls=normalize(vec3(-p.x*.25,13.,-6.)-vec3(0.,p.y,min(p.z,20.)));c+=df*sp.rgb*(clamp(dot(n,Ls)*.8+.2,0.,1.)*1.2);
  vec3 H=normalize(Ls+V);c+=sp.rgb*F*ggx(clamp(dot(n,H),0.,1.),max(.03,ro*ro))*clamp(dot(n,Ls),0.,1.)*.25;
  vec3 Lf=normalize(vec3(clamp(p.x,-10.,10.),4.,-1.)-p);float fl=1./(1.+max(0.,p.z)*.035);c+=(df*clamp(dot(n,Lf)*.8+.2,0.,1.)+F*.4*pow(clamp(dot(R,Lf),0.,1.),mix(60.,6.,ro)))*(uFlash*fl+uFire*fl*fl);
  if(p.y<2.6&&p.z>.4&&p.z<9.){float zz=1.3*(1.-p.x*p.x/225.);vec3 q=vec3(0.,1.72-p.y,zz+.05-p.z);float d2=dot(q,q);c+=df*uPal[0]*(.35+.9*uBand)*.30*(clamp(dot(n,normalize(q))*.7+.3,0.,1.))/(.10+d2)*step(abs(p.x),15.5);} // светящаяся кромка сцены
  if(p.z>27.5&&p.z<35.&&abs(p.x)<5.){vec3 q=vec3(clamp(p.x,-2.2,2.2),2.15,30.6)-p;float d2=dot(q,q);c+=df*vec3(1.,.62,.32)*.55*clamp(dot(n,normalize(q))*.7+.3,0.,1.)/(.35+d2);}
  c+=scrSpec(p,R,ro*ro+.02)*F*1.15;c+=F*(uAmb*2.+uHz*.22*smoothstep(-.2,.9,R.y))*(1.-ro*.6);return c*ao;}`;
export const FRAG_END = `gl_FragColor=vec4(fog(c,vP),1.);`;
