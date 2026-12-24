// Материалы: физическая модель three.js + свой свет от лент, анизотропия, винил, отражения, тени с полутенью.
import * as THREE from './lib/three.module.js';
import { tiles } from './hd.js';
import { rest } from './slice.js';

export const SP = new THREE.Vector3(-.6, 0, .02);       // ось шпинделя
export const PLATE_Y = .74, REC_Y = .985, WALL_Z = -2.86;
export const BODY = { w: 5, d: 3.7 };
export const SLEEVE = { x: -.62, y: 1.6, half: 1.575 };

const tex = v => ({ value: v });
export const U = { uTx: { value: 0 }, uTs: { value: null }, uTl: { value: null }, uTc: { value: null }, uTp: { value: null }, uTb: { value: null }, uTg: { value: null }, uDS: { value: 1 }, uMB: { value: 0 },
  uAmb: tex(null), uUnder: tex(0), uRing: tex(0), uHalo: tex(0), uAccent: tex(new THREE.Color(1, .3, .1)),
  uSpin: tex(0), uStrobe: tex(0), uBlur: tex(0), uLamp: tex(0),
  uNeedle: tex(new THREE.Vector3(0, -9, 0)), uNeedleGlow: tex(0),
  uAoP: tex(null), uAoT: tex(null), uReflP: tex(null), uReflPM: tex(new THREE.Matrix4()), uReflT: tex(null), uReflTM: tex(new THREE.Matrix4()), uReflTOn: tex(1),
  uGroove: tex(null), uWoodA: tex(null), uWoodB: tex(null), uPrint: tex(null), uRoom: tex(1), uCamW: tex(new THREE.Vector3()), uVinylTint: tex(new THREE.Vector3()), uFrame: tex(0),
  uUR: tex(new THREE.Vector4(0, 0, BODY.w / 2 - .03, BODY.d / 2 - .03)), uUY: tex(.232), uReflY: tex(0), uAoTR: tex(new THREE.Vector4(9, 7, 0, .3)), uAoFR: tex(new THREE.Vector4(46, 37, 0, 14.5)), uAoF: tex(null), uFlr: tex(0), uTabF: tex(0), uShelf: tex(new THREE.Vector4(0, 1, 0, 0)), uShelfC: tex(new THREE.Vector3(1, .8, .6)),
  uBt: tex(new THREE.Vector4(1e9, 0, 0, 0)), uEp: tex(Array.from({ length: 19 }, () => new THREE.Vector4())), uEc: tex(Array.from({ length: 19 }, () => new THREE.Vector3())), // точечные свечения сцены: место+размер, цвет
};
U.uEp.value.glowFlat = null; U.uEc.value.glowFlat = null; // складываются в числа один раз за проход (см. flatten в three)

const CHUNK = THREE.ShaderChunk.shadowmap_pars_fragment;
// Мягкие тени: чем дальше предмет, тем шире полутень (PCSS). Обе лампы имеют near/far = 0.2.
const SHADOW = /* glsl */`
float ign(vec2 p){p+=5.588238*uFrame;return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec2 vogel(int i,int n,float a){float r=sqrt((float(i)+.5)/float(n)),t=float(i)*2.39996323+a;return vec2(cos(t),sin(t))*r;}
float getShadow(sampler2D m,vec2 sz,float inten,float bias,float rad,vec4 c){
  c.xyz/=c.w; vec3 px_=dFdx(c.xyz),py_=dFdy(c.xyz); float dt_=px_.x*py_.y-px_.y*py_.x; vec2 gz=abs(dt_)>1e-12?vec2(py_.y*px_.z-px_.y*py_.z,px_.x*py_.z-py_.x*px_.z)/dt_:vec2(0.); gz=clamp(gz,-3.,3.); if(any(lessThan(c.xy,vec2(0.)))||any(greaterThan(c.xy,vec2(1.)))||c.z>1.)return 1.;
  float L=rad*.001,a=ign(gl_FragCoord.xy)*6.2831853,zr=c.z+bias,b=0.,nb=0.; bool hi=inten>.9995; int NB=hi?12:8,NS=hi?18:12;
#ifdef F_NEEDLE
  NB=4;NS=5; // на иголке тоньше точки лишние пробы не видны
#endif
  for(int i=0;i<12;i++){if(i>=NB)break;vec2 o=vogel(i,NB,a)*L*.8;float d=textureLod(m,c.xy+o,0.).r;if(d<zr+dot(gz,o)-abs(dot(gz,o))*.05){b+=d;nb+=1.;}}
  if(nb<.5)return 1.; b/=nb; bool full=nb>float(NB)-.5;
  float pen=clamp(((1.-.8*b)/(1.-.8*zr)-1.)*L*2.2,.6/sz.x,L);
  if(full&&pen<L*.8)return 1.-inten;
  float s=0.; for(int i=0;i<18;i++){if(i>=NS)break;vec2 o=vogel(i,NS,a)*pen;s+=step(zr+dot(gz,o)-abs(dot(gz,o))*.05,textureLod(m,c.xy+o,0.).r);}
  return mix(1.,s/float(NS),inten);
}`;
let shKey = 'h';
// простые и мягкие тени отличаются только числом проб: оно приходит вместе с силой тени (0,999 вместо 1), шейдеры не пересобираются
export function patchShadows() {
  const c = CHUNK;
  const i = c.lastIndexOf('float getShadow(');
  // последняя ветка (BASIC) — единственное место, которое меняем
  const end = c.indexOf('#endif', c.indexOf('return mix( 1.0, shadow, shadowIntensity );', i));
  THREE.ShaderChunk.shadowmap_pars_fragment = c.slice(0, i) + SHADOW + '\n' + c.slice(end);
}

const PARS = /* glsl */`
varying vec3 vW; varying vec3 vO; varying vec3 vNO; varying vec3 vAx; varying float vId;
uniform sampler2D uAmb,uAoP,uAoT,uReflP,uReflT,uGroove,uWoodA,uWoodB,uPrint;
uniform mat4 uReflPM,uReflTM; uniform mat3 normalMatrix;
uniform float uUnder,uRing,uHalo,uSpin,uStrobe,uBlur,uLamp,uNeedleGlow,uRoom,uReflTOn,uFrame,uUY,uReflY;
uniform vec4 uUR,uAoTR,uAoFR,uEp[19],uBt; uniform vec3 uEc[19]; uniform sampler2D uAoF; uniform float uFlr,uTabF; uniform float uFl;
uniform vec3 uAccent,uNeedle,uVinylTint,uShelfC; uniform vec4 uShelf;
#define SPX ${SP.x.toFixed(3)}
#define SPZ ${SP.z.toFixed(3)}
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h11(i),h11(i+1.),f);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return n2(p)*.5+n2(p*2.03+7.)*.27+n2(p*4.1+3.)*.15+n2(p*8.3)*.08;}
vec3 amb(vec2 uv){return texture2D(uAmb,clamp(uv,.02,.98)).rgb;}
vec3 v2w(vec3 d){return normalize((vec4(d,0.)*viewMatrix).xyz);}
vec3 w2v(vec3 d){return (viewMatrix*vec4(d,0.)).xyz;}
vec2 edgeRect(vec2 p,vec2 h){vec2 a=abs(p),q;if(a.x>h.x||a.y>h.y)q=min(a,h);else q=(h.x-a.x<h.y-a.y)?vec2(h.x,a.y):vec2(a.x,h.y);return q*vec2(p.x<0.?-1.:1.,p.y<0.?-1.:1.);}
// карты поверхностей (hd.js): проекция по главной оси предмета
uniform sampler2D uTs,uTl,uTc,uTp,uTb,uTg; uniform float uTx; float gWR=0.;
vec4 dT(sampler2D t,vec3 p,vec3 n,float k){vec3 a=abs(n),q=(p+vId*vec3(1.7,2.9,4.1))*k,x=dFdx(p)*k*uDS,y=dFdy(p)*k*uDS;return a.y>.6?textureGrad(t,q.xz,x.xz,y.xz):a.x>.6?textureGrad(t,q.zy,x.zy,y.zy):textureGrad(t,q.xy,x.xy,y.xy);}
vec3 dN(vec2 g,vec3 n){vec3 a=abs(n);return normalMatrix*(a.y>.6?vec3(g.x,0.,g.y):a.x>.6?vec3(0.,g.y,g.x):vec3(g,0.));}
vec3 bump(vec3 n,float h){vec3 p=-vViewPosition,sx=dFdx(p),sy=dFdy(p),r1=cross(sy,n),r2=cross(n,sx);float d=dot(sx,r1);vec2 g=vec2(dFdx(h),dFdy(h));return normalize(abs(d)*n-sign(d)*(g.x*r1+g.y*r2)+n*1e-9);}
vec3 gT=vec3(0.),gB=vec3(0.); float gSB=.4,gST=.03,gK=1.;
`;
// Анизотропный блик: узкий вдоль штриха/дорожки, широкий поперёк
// Светильники, которые точку не освещают (выключены, вне конуса, за спиной), пропускаются целиком: картинка та же, работы меньше
const FACES = `
#ifdef USE_CLEARCOAT
#define FACES(d) (dot(geometryNormal,d)>0.||dot(geometryClearcoatNormal,d)>0.)
#else
#define FACES(d) (dot(geometryNormal,d)>0.)
#endif
`;
const SPOTS = () => { const c = THREE.ShaderChunk.lights_fragment_begin, i = c.indexOf('SpotLight spotLight;'), j = c.indexOf('#pragma unroll_loop_end', i); return FACES + c.slice(0, i) + c.slice(i, j).replace('( directLight.visible && receiveShadow )', '( directLight.visible && receiveShadow && FACES( directLight.direction ) )').replace('RE_Direct(', 'if ( directLight.visible && dot( directLight.color, vec3( 1. ) ) > 0. ) RE_Direct(') + c.slice(j); };
const ANISO = /* glsl */`
void RE_Direct_Aniso(const in IncidentLight dl,const in vec3 gp,const in vec3 gn,const in vec3 vd,const in vec3 cn,const in PhysicalMaterial mt,inout ReflectedLight rl){
  float nl=saturate(dot(gn,dl.direction)); if(nl<=0.)return;
  vec3 h=normalize(dl.direction+vd); float ht=dot(h,gT),hb=dot(h,gB),hn=max(dot(h,gn),.001),vh=saturate(dot(vd,h));
  float ph=atan(hb,hn),D=exp(-ht*ht/(2.*gST*gST))*exp(-ph*ph/(2.*gSB*gSB))/(6.2832*gST*gSB); D=min(D,2.6);
  vec3 F=mt.specularColorBlended+(1.-mt.specularColorBlended)*pow(1.-vh,5.);
  vec3 tint=vec3(1.);
  #ifdef F_VINYL
    tint=1.+.5*cos(6.2832*(ph*1.7+vec3(0.,.33,.67)))*smoothstep(.05,.5,abs(ph));
  #endif
  rl.directSpecular+=dl.color*nl*D*F*.25*gK*tint/max(.25,dot(gn,vd));
  rl.directDiffuse+=nl*dl.color*BRDF_Lambert(mt.diffuseContribution);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Aniso
`;
// Свет от лент: считаем в мире по ближайшей точке ленты, цвет берём из обложки в этом месте
const GLOW = /* glsl */`
#ifdef F_NEEDLE
#define GLOW_DIM 1e9
#else
#define GLOW_DIM .03
#endif
{
  float keepR=material.roughness; material.roughness=max(keepR,.32);
  #ifdef USE_CLEARCOAT
    float keepC=material.clearcoatRoughness; material.clearcoatRoughness=.55;
  #endif
  IncidentLight g; g.visible=true; vec3 Ld; float d;
  #if !defined(F_WALL)
  if(uUnder>0.){ // подсветка под корпусом
    vec2 hb=uUR.zw,q=edgeRect(vW.xz-uUR.xy,hb);
    Ld=vec3(q.x+uUR.x,uUY,q.y+uUR.y)-vW; d=length(Ld); Ld/=d;
    float up=smoothstep(.42,-.05,-Ld.y);
    g.color=amb(vec2(q.x/hb.x*.4+.5,.5-q.y/hb.y*.34))*uUnder*up*1.0/((d+.03)*(1.+d*1.15)); g.direction=w2v(Ld);
    if(max(g.color.r,max(g.color.g,g.color.b))>.0006&&FACES(g.direction))RE_Direct(g,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  }
  if(uRing>0.){ // кольцо под диском
    vec2 p=vW.xz-vec2(SPX,SPZ); float r=length(p); vec2 u=p/max(r,.001);
    Ld=vec3(SPX+u.x*1.675,${(PLATE_Y + .03).toFixed(3)},SPZ+u.y*1.675)-vW; d=length(Ld); Ld/=d;
    float occ=1.-smoothstep(${(PLATE_Y + .13).toFixed(3)},${(PLATE_Y + .2).toFixed(3)},vW.y)*smoothstep(1.78,1.6,r);
    occ*=smoothstep(.5,.74,vW.y);
    g.color=amb(vec2(.5+u.x*.36,.5-u.y*.36))*uRing*occ*.24/((d+.03)*(1.+d*1.6)); g.direction=w2v(Ld);
    if(max(g.color.r,max(g.color.g,g.color.b))>.0006&&FACES(g.direction))RE_Direct(g,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  }
  #endif
  #if defined(F_WALL)||defined(F_TABLE)
  if(uHalo>0.){ // ореол за конвертом
    vec2 c=vW.xy-vec2(${SLEEVE.x.toFixed(3)},${SLEEVE.y.toFixed(3)}),hs=vec2(${SLEEVE.half.toFixed(3)}),q=edgeRect(c,hs);
    Ld=vec3(q.x+${SLEEVE.x.toFixed(3)},q.y+${SLEEVE.y.toFixed(3)},${(WALL_Z + .34).toFixed(3)})-vW; d=length(Ld); Ld/=d;
    vec3 cc=amb(q/hs*.42+.5)*uHalo*1.7/((d+.22)*(1.+d*.5));
    #ifdef F_TABLE
      cc*=smoothstep(-1.5,-2.5,vW.z);
    #endif
    g.color=cc; g.direction=w2v(Ld);
    if(max(g.color.r,max(g.color.g,g.color.b))>.0006&&FACES(g.direction))RE_Direct(g,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  }
  #endif
  #if !defined(F_WALL)&&!defined(F_TABLE)
  if(uNeedleGlow>0.){ // светодиод в головке, рядом с иглой
    Ld=uNeedle-vW; d=length(Ld); Ld/=d;
    g.color=vec3(1.,.82,.6)*uNeedleGlow*.02/(d*d+.004)*smoothstep(.9,.0,d); g.direction=w2v(Ld);
    if(max(g.color.r,max(g.color.g,g.color.b))>.0006&&FACES(g.direction))RE_Direct(g,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  }
  #endif
  material.roughness=max(material.roughness,.62);
  #ifdef USE_CLEARCOAT
    material.clearcoatRoughness=max(material.clearcoatRoughness,.45);
  #endif
  // за стеной свой свет: лампа из соседней комнаты видна только через открытую дверь (uBt: стена, края проёма, верх)
  bool ib=vW.x>uBt.x; for(int i=0;i<19;i++){ if(uEp[i].w<=0.)continue; float bk=1.; if((uEp[i].x>uBt.x)!=ib){ if(uBt.y>uBt.z)continue; vec3 hp=mix(vW,uEp[i].xyz,(uBt.x-vW.x)/(uEp[i].x-vW.x)); bk=smoothstep(uBt.y-.45,uBt.y+.45,hp.z)*smoothstep(uBt.z+.45,uBt.z-.45,hp.z)*smoothstep(uBt.w+.4,uBt.w-.4,hp.y); if(bk<.004)continue; }
    Ld=uEp[i].xyz-vW; d=dot(Ld,Ld); g.color=uEc[i]*bk/(d+uEp[i].w); float qm=max(g.color.r,max(g.color.g,g.color.b)); if(qm<.002)continue; g.direction=w2v(Ld*inversesqrt(d));
    // слабый свет даёт только рассеянную часть: блик от него всё равно не виден
    if(qm<GLOW_DIM&&material.metalness<.5){ reflectedLight.directDiffuse+=saturate(dot(geometryNormal,g.direction))*g.color*BRDF_Lambert(material.diffuseContribution); continue; }
    if(FACES(g.direction))RE_Direct(g,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight); }
  material.roughness=keepR;
  #ifdef USE_CLEARCOAT
    material.clearcoatRoughness=keepC;
  #endif
}
`;
const WOOD = n => /* glsl */`
  vec2 wuv; { vec3 a=abs(vNO); 
  #ifdef F_WALL
    wuv=vec2(vW.y*.11+vId*3.7,(a.x>.5?vW.z:vW.x-vId*.4)*.11+vId*1.31);
  #else
    wuv=(a.y>.5?vO.xz:(a.z>.5?vO.xy:vO.zy))*${n === 'A' ? '.075' : '.16'}+.37;
  #endif
  }
  #ifdef F_VERT
    if(abs(vNO.y)<.6)wuv=wuv.yx;
  #endif
  vec4 wd=texture2D(uWood${n},wuv); wd.rgb*=wd.rgb;`;

const F = {
  // точёный металл: бесконечно тонкие концентрические риски
  SPUN: { aniso: 1, normal: `{ vec3 rd=vO-vAx*dot(vO,vAx); float rr=length(rd); vec3 r3=rd/max(rr,1e-4);
      vec3 on=normalize(vNO); vec3 t=normalize(cross(vAx,r3)); vec3 b=normalize(cross(t,on));
      gT=normalize(normalMatrix*t); gB=normalize(normalMatrix*b);
      float s=abs(dot(on,vAx))>.6?rr:dot(vO,vAx); float w=fwidth(s*420.); gK=mix(1.,.55+.9*n1(s*420.),smoothstep(.55,.15,w));
      gK*=mix(1.,.8+.4*n1(s*90.),smoothstep(.55,.15,w*.21)); gSB=.32;gST=.05; }`, ibl: [2, .42, .16] },
  // прямой шлиф вдоль X
  BRUSH: { aniso: 1, normal: `{ vec3 on=normalize(vNO); vec3 t=abs(on.x)>.9?vec3(0,0,1):vec3(1,0,0); vec3 b=normalize(cross(t,on)); gT=normalize(normalMatrix*t); gB=normalize(normalMatrix*b);
      float s=dot(vO,b); float w=fwidth(s*380.); gK=mix(1.,.6+.8*n1(s*380.+n1(vO.x*3.)*2.),smoothstep(.55,.15,w)); gSB=.3;gST=.06; }`, ibl: [2, .4, .18] },
  // винил: стенки дорожек ±45°, рисунок громкости трека, паузы, лёгкое биение
  VINYL: { aniso: 1, normal: `
      vec2 vp=vO.xz; float vr=length(vp); vec2 vu=vp/max(vr,1e-4); float grv=smoothstep(.585,.59,vr)*smoothstep(1.462,1.457,vr);
      float gv=textureLod(uGroove,vec2(clamp((1.44-vr)/(1.44-.62),0.,1.),.5),max(0.,log2(fwidth(vr)*2500.)+.5)).r;
      { vec3 t=vec3(-vu.y,0.,vu.x),b=vec3(vu.x,0.,vu.y); float ang=atan(vp.y,vp.x);
        t=normalize(t+b*(.012*sin(ang+vr*3.)+.006*sin(ang*3.+vr*40.)));
        gT=normalize(normalMatrix*t); gB=normalize(normalMatrix*b);
        float w=fwidth(vr*260.),fine=mix(.5,n1(vr*260.),smoothstep(.55,.15,w)),w2=fwidth(vr*2100.),mic=mix(.5,.5+.5*sin(vr*2100.),smoothstep(1.,.25,w2));
        gK=grv*(.35+.95*gv)*(.72+.56*fine)*(.7+.6*mic); gSB=.62; gST=.022+.012*gv; }`, ibl: [4, 1.05, .2] },
  RIM: { normal: `{ // четыре ряда точек стробоскопа; под лампой они «застывают»
      float an=atan(vO.x,vO.z); vec3 on=normalize(vNO); vec3 tt=normalize(vec3(vO.z,0.,-vO.x)),bb=normalize(cross(on,tt));
      float vv=clamp((vO.y-.045)/.118,0.,.9999)*4.; float row=floor(vv); float cnt=row<1.?180.:row<2.?192.:row<3.?168.:204.;
      float yy=(fract(vv)-.5)*.0295; float inb=step(.045,vO.y)*step(vO.y,.163);
      float ph=(an)/6.2831853*cnt; float px=(fract(ph)-.5)*6.2831853*1.6/cnt;
      vec2 q=vec2(px,yy)/.0105; float r2=dot(q,q); rimD=smoothstep(1.,.86,r2)*inb*(1.-uBlur*.75); rimIn=inb;
      if(inb>.5){ vec3 dn=normalize(on*sqrt(max(1.-r2*.8,.05))+tt*q.x*.75+bb*q.y*.75); normal=normalize(normalMatrix*mix(on,dn,rimD)); }
      float wa=an+uSpin; float ph2=(wa-uStrobe)/6.2831853*cnt; vec2 q2=vec2((fract(ph2)-.5)*6.2831853*1.6/cnt,yy)/.0105; rimS=smoothstep(1.,.8,dot(q2,q2))*inb;
      roughnessFactor=mix(mix(roughnessFactor,.72,inb),.16,rimD); diffuseColor.rgb*=mix(mix(1.,.12,inb),1.,max(rimD,uBlur*.42*inb)); }`,
    pre: 'float rimD=0.,rimS=0.,rimIn=0.;' },
};

let ID = 0;
export function mat(o = {}, feat = [], extra = {}) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .4, metalness: 0, ...o });
  m.userData.fl = extra.flat; m.userData.own = !!(extra.uni || extra.pre || extra.normal || extra.emi); m.userData.plain = !feat.length && !extra.normal && !extra.emi && !o.map; m.defines = { ...m.defines }; feat.forEach(f => m.defines['F_' + f] = 1);
  const an = feat.map(f => F[f]).find(f => f && f.aniso), axis = (extra.axis || [0, 1, 0]).map(v => v.toFixed(1)).join();
  m.customProgramCacheKey = () => feat.join() + axis + (extra.key || '') + shKey;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, extra.uni); s.uniforms.uFl = extra.flat || { value: 0 };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aO; attribute vec3 aN; varying vec3 vW; varying vec3 vO; varying vec3 vNO; varying vec3 vAx; varying float vId;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        bool bt_=aO.w>1.5; vO=bt_?aO.xyz:transformed; vNO=bt_?aN:objectNormal; vAx=vec3(${axis}); vId=0.; vec4 wp_=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wp_=instanceMatrix*wp_; vId=fract(float(gl_InstanceID)*.6180339);
        #endif
        vW=(modelMatrix*wp_).xyz;`);
    let f = s.fragmentShader;
    f = f.replace('varying vec3 vViewPosition;', '').replace('#include <common>', '#include <common>\nvarying vec3 vViewPosition;\n' + PARS + (extra.pre || ''));
    if (an) f = f.replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + ANISO);
    let pre = '', nrm = '', mid = '', post = '', emi = '';
    for (const k of feat) if (F[k]) { nrm += F[k].normal || ''; pre += F[k].pre || ''; if (F[k].ibl) { const [n, sp, ro] = F[k].ibl;
      mid += `{ vec3 a=vec3(0.); float ws=0.; for(int i=-${n};i<=${n};i++){ float x=float(i)/${n}.; vec3 nn=normalize(geometryNormal+gB*x*${sp.toFixed(2)}); float w=max(dot(nn,geometryViewDir),0.)*(1.1-abs(x)*.55)+.001; a+=getIBLRadiance(geometryViewDir,nn,${ro.toFixed(2)})*w; ws+=w; }
        ${k === 'VINYL' ? 'vec3 flat_=getIBLRadiance(geometryViewDir,geometryNormal,.12); radiance=mix(flat_,a/ws*3.1*gK,grv*.86);' : 'radiance=a/ws*gK;'} }`; } }
    if (feat.includes('VINYL')) {
      nrm += 'roughnessFactor=mix(.16,.42,grv); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.7,grv);';
      emi = `{ float e=smoothstep(.45,1.5,vr); vec2 d2=normalize(vW.xz-vec2(SPX,SPZ)); totalEmissiveRadiance+=uVinylTint*(.12+.88*e*e)*(.55+.45*gv*grv)*uRing*amb(.5+vec2(d2.x,-d2.y)*.46*vr/1.5)*.055; }`;
    }
    if (feat.includes('RIM')) emi = `{ vec2 l=vec2(-1.77,1.52)-vec2(vW.x,vW.z); float lit=exp(-dot(l,l)*11.)*uLamp; totalEmissiveRadiance+=vec3(1.,.13,.03)*lit*(rimS*1.6+.05*rimIn); }`;
    if (feat.includes('PLATE')) {
      nrm += `vec2 pu=vec2(vW.x/${(BODY.w).toFixed(2)}+.5,.5-vW.z/${BODY.d.toFixed(2)}); vec4 pr=texture2D(uPrint,pu); float flatP=smoothstep(.9,.999,vNO.y);
        pr.a*=flatP; diffuseColor.rgb=mix(diffuseColor.rgb,pr.rgb,pr.a); float smd=fbm(vW.xz*2.3+3.); roughnessFactor=mix(.05+.10*smoothstep(.45,.8,smd),.5,pr.a); float plAo=texture2D(uAoP,pu).r;`;
      mid += `{ vec4 q=uReflPM*vec4(vW,1.); vec2 uv=q.xy/q.w; float lod=roughnessFactor*11.; vec4 c=vec4(0.); for(int i=0;i<4;i++){ vec2 o=(vec2(i&1,i>>1)-.5)*.0022*lod; c+=textureLod(uReflP,uv+o,max(0.,lod-.585)); } c*=.25; radiance=mix(radiance*plAo,c.rgb,c.a*flatP); }`;
      post += 'reflectedLight.indirectDiffuse*=mix(1.,plAo,flatP);';
    }
    if (feat.includes('TABLE')) {
      nrm += WOOD('A') + `vec2 tu=vec2((vW.x-uAoTR.z)/uAoTR.x+.5,.5-(vW.z-uAoTR.w)/uAoTR.y); float tAo=texture2D(uAoT,tu).r; if(any(lessThan(tu,vec2(0.)))||any(greaterThan(tu,vec2(1.))))tAo=1.;
        diffuseColor.rgb*=mix(wd.rgb,vec3(1.),uTabF); wd.a=mix(wd.a,.86,uTabF); float hx=texture2D(uWoodA,wuv+vec2(.0006,0.)).a-wd.a,hz=texture2D(uWoodA,wuv+vec2(0.,.0006)).a-wd.a;
        normal=normalize(normal+w2v(vec3(-hx,0.,-hz))*.12*(1.-uTabF)); roughnessFactor=.30+.28*(1.-wd.a)+.06*n2(vW.xz*3.); roughnessFactor=mix(roughnessFactor,.13,uTabF);`;
      mid += `if(uReflTOn>.5&&abs(vW.y-uReflY)<.05&&vNO.y>.9){ vec4 q=uReflTM*vec4(vW,1.); vec2 uv=q.xy/q.w+w2v(normal-vec3(0.)).xy*0.; vec3 dn=v2w(normal); uv+=vec2(dn.x,-dn.z)*.02; float a0=ign(gl_FragCoord.xy)*6.28; vec4 c=vec4(0.); for(int i=0;i<10;i++)c+=textureLod(uReflT,uv+vogel(i,10,a0)*vec2(.011,.02),1.2); c*=.1; radiance=mix(radiance*tAo,c.rgb,c.a); } else radiance*=tAo;`;
      post += 'reflectedLight.indirectDiffuse*=tAo;';
    }
    if (feat.includes('FLOOR')) { // паркетная доска с фаской
      nrm += `vec2 fp=vec2(vW.x,vW.z); float rw=floor(fp.y/1.35); float cl=fp.x/11.+h11(rw*3.1)*7.; float pid=h21(vec2(rw,floor(cl))); vec2 wuv=vec2(fp.x*.055+pid*5.,fract(fp.y/1.35)*.085+pid*3.7); vec4 wd=texture2D(uWoodA,wuv,-.5); wd.rgb*=wd.rgb;
        vec2 ge=vec2(abs(fract(cl)-.5)*11.,abs(fract(fp.y/1.35)-.5)*1.35); float gw=max(smoothstep(5.475,5.495,ge.x),smoothstep(.655,.673,ge.y)); float fw=fwidth(fp.y)+fwidth(fp.x)*.3; gw*=smoothstep(.12,.02,fw)*.8+.2;
        diffuseColor.rgb*=wd.rgb*(.75+.5*pid)*(1.-.7*gw); roughnessFactor=.27+.25*(1.-wd.a)+.08*pid;
        if(uFlr>.5&&uFlr<1.5){ // полированный бетон: пятна, поры, швы, трещины
          float s1=fbm(fp*.22+3.),s2=fbm(fp*1.1+9.),s3=n2(fp*14.); vec2 q=abs(fract(fp/vec2(12.,9.)+vec2(.5,.13))-.5)*vec2(12.,9.); float jw=max(smoothstep(5.96,5.985,q.x),smoothstep(4.46,4.485,q.y)); float cr=abs(fbm(fp*.33+vec2(20.,4.))-.5); cr=smoothstep(.0035,.0008,cr)*smoothstep(.62,.72,s1)*.6;
          diffuseColor.rgb=mix(vec3(.17,.16,.152),vec3(.36,.345,.33),clamp(s1*.75+s2*.45-.1,0.,1.))*(.9+.2*s3)*(1.-.75*jw)*(1.-.5*cr); roughnessFactor=.24+.3*s2+.1*s3; }
        else if(uFlr<2.5&&uFlr>1.5){ // светлый дуб «ёлочкой»
          float w=1.0,L=5.0; vec2 h=vec2(fp.x+fp.y,fp.x-fp.y)*.70711; vec2 c=floor(h/w); float m=mod(c.x-c.y,2.*L); vec2 st; vec2 idv; if(m<L){ st=vec2(h.x-w*(c.x-m),h.y-c.y*w); idv=vec2(c.x-m,c.y); } else { st=vec2(h.y-w*(c.y-(2.*L-1.-m)),h.x-c.x*w); idv=vec2(c.x,c.y-(2.*L-1.-m)+91.); }
          float hd=h21(idv+.5); vec4 wh=textureGrad(uWoodA,vec2(st.x*.06+hd*5.,st.y*.09+hd*3.7),dFdx(fp)*.05*uDS,dFdy(fp)*.05*uDS); wh.rgb*=wh.rgb; vec2 ed=min(st,vec2(L*w,w)-st); float gp=smoothstep(.028,.008,min(ed.x,ed.y))*smoothstep(.16,.03,fw);
          float lu=dot(wh.rgb,vec3(.3,.5,.2)); diffuseColor.rgb=mix(vec3(.33,.215,.125),vec3(.68,.52,.36),clamp(lu*6.5,0.,1.))*(.82+.36*hd)*(1.-.62*gp); roughnessFactor=.36+.1*hd; }
        else if(uFlr>2.5){ // чёрная глянцевая плитка
          vec2 q=abs(fract(fp/4.5+vec2(.5,.2))-.5)*4.5; float gt=smoothstep(2.225,2.24,max(q.x,q.y)); float th=h21(floor(fp/4.5+vec2(.5,.2))); diffuseColor.rgb=mix(vec3(.010,.011,.015)*(.8+.5*th),vec3(.03),gt); roughnessFactor=mix(.05+.04*th,.6,gt); pid=.5+(th-.5)*.3; }
        vec2 fu=vec2((vW.x-uAoFR.z)/uAoFR.x+.5,.5-(vW.z-uAoFR.w)/uAoFR.y); float tAo=texture2D(uAoF,fu).r; if(any(lessThan(fu,vec2(0.)))||any(greaterThan(fu,vec2(1.))))tAo=1.;`;
      mid += `if(uReflTOn>.5&&vNO.y>.9){ vec4 q=uReflTM*vec4(vW,1.); vec2 uv=q.xy/q.w+(pid-.5)*vec2(.004,.002); float a0=ign(gl_FragCoord.xy)*6.28; vec4 c=vec4(0.); for(int i=0;i<10;i++)c+=textureLod(uReflT,uv+vogel(i,10,a0)*vec2(.006,.014),.8); c*=.1; radiance=mix(radiance*tAo,c.rgb,c.a); } else radiance*=tAo;`;
      post += 'reflectedLight.indirectDiffuse*=tAo;';
    }
    if (feat.includes('WOODB')) nrm += WOOD('B') + 'diffuseColor.rgb*=mix(wd.rgb*(.85+.3*vId),vec3(1.),uFl); wd.a=mix(wd.a,1.,uFl); roughnessFactor=mix(roughnessFactor,.75,(1.-wd.a)*.4); if(uTx>.5)normal=bump(normal,wd.a*.0013);';
    if (feat.includes('WALL')) { nrm += 'float wAo=mix(1.,smoothstep(-.02,.27,vW.z-(' + WALL_Z.toFixed(2) + ')),.86);'; mid += 'radiance*=wAo;'; post += 'reflectedLight.indirectDiffuse*=wAo; reflectedLight.directDiffuse*=mix(1.,wAo,.55);'; }
    if (feat.includes('BRICK')) nrm += `if(uTx<.5){ vec2 bp=vO.xy*vec2(1.,1.4)+vId*61.+vO.z*3.; float e=.012,hb=fbm(bp*4.),hx=fbm((bp+vec2(e,0.))*4.),hy=fbm((bp+vec2(0.,e))*4.),pt=smoothstep(.72,.9,n2(bp*31.))*.6; float fz=smoothstep(.12,.02,fwidth(vO.x)); normal=normalize(normal+w2v(vec3(hb-hx,hb-hy,0.))*3.2*fz+(n2(bp*46.)-.5)*.16*fz);
      diffuseColor.rgb*=(.62+.75*hb)*(1.-.4*pt)*(.9+.2*n2(bp*46.)); float lm=smoothstep(.5,.8,fbm(vW.xy*.4+4.))*(.35+.65*fbm(bp*9.)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36,.32,.28),lm*.5); }else { vec4 t=dT(uTb,vO+vec3(vId*61.,0.,0.),vNO,.125); normal=normalize(normal+dN(t.rg*2.-1.,vNO)*.75*faceDirection); float lm=smoothstep(.5,.8,fbm(vW.xy*.4+4.))*(.35+.65*t.b); diffuseColor.rgb*=(.62+.75*t.b)*(.35+.80*t.a); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36,.32,.28),lm*.5); }`;
    if (feat.includes('PLASTER')) nrm += 'if(uTx<.5){ vec2 p=vec2(vW.x+(vW.z+2.8)*1.,vW.y); float s=fbm(p*.5); float fz=smoothstep(.1,.02,fwidth(p.x)); normal=normalize(normal+vec3(n2(p*23.)-.5,n2(p*23.+40.)-.5,0.)*.05*fz+w2v(vec3(fbm(p*3.)-.5,fbm(p*3.+9.)-.5,0.))*.05); diffuseColor.rgb*=.93+.12*s; }else { vec4 t=dT(uTp,vec3(vW.x+vW.z,vW.y,0.),vec3(0.,0.,1.),.125); normal=normalize(normal+w2v(vec3(t.rg*2.-1.,0.))*.42); diffuseColor.rgb*=(.93+.12*t.b)*(.55+.47*t.a); }';
    if (feat.includes('LEAF')) nrm += '{ float vx=vO.x,vz=vO.z; float vn=smoothstep(.012,.0,abs(vx)-.002)+.35*smoothstep(.16,.02,abs(fract((vz-abs(vx)*.7)*7.)-.5)); diffuseColor.rgb*=.8+.5*vId; diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*2.1+vec3(.01,.02,.0),vn*.5); if(!gl_FrontFacing)diffuseColor.rgb*=vec3(1.5,1.3,.9); }';
    if (feat.includes('LEATHER')) nrm += `if(uTx<.5){ vec3 lp=vO*15.; vec3 la=abs(vNO); vec2 q=la.y>.6?lp.xz:la.x>.6?lp.zy:lp.xy; float fz=smoothstep(.55,.10,fwidth(q.x)+fwidth(q.y)); vec2 e=vec2(.09,0.); 
      #define LH(p) (n2((p)*2.1)*.6+n2((p)*4.7+3.)*.4)
      float a0=LH(q); normal=normalize(normal+w2v(la.y>.6?vec3(a0-LH(q+e),0.,a0-LH(q+e.yx)):la.x>.6?vec3(0.,a0-LH(q+e.yx),a0-LH(q+e)):vec3(a0-LH(q+e),a0-LH(q+e.yx),0.))*.5*fz*faceDirection); roughnessFactor*=.9+.25*a0; diffuseColor.rgb*=.88+.2*a0; } else { vec4 t=dT(uTl,vO,vNO,.25); normal=normalize(normal+dN(t.rg*2.-1.,vNO)*.46*faceDirection); roughnessFactor*=.86+.30*t.a; diffuseColor.rgb*=.84+.26*t.b; }`;
    if (feat.includes('CLOTH')) nrm += 'if(uTx<.5){ vec2 q=(vO.xz+vO.yy*.6)*26.; float fz=smoothstep(1.2,.3,fwidth(q.x)); float t=.5+.5*sin(q.x*3.1)*sin(q.y*3.1); diffuseColor.rgb*=mix(1.,.78+.4*t,fz)*(.94+.12*n2(vO.xz*3.)); }else { vec4 t=dT(uTc,vO,vNO,.25); normal=normalize(normal+dN(t.rg*2.-1.,vNO)*.55*faceDirection); diffuseColor.rgb*=(.62+.52*t.b)*(.80+.40*t.a)*(.94+.12*n2(vO.xz*3.)); }';
    if (feat.includes('CAB')) { nrm += 'float cab=(.30+.70*smoothstep(3.2,9.,vW.y))*mix(1.,.75,smoothstep(12.2,13.6,vW.y))*mix(.75,1.,smoothstep(-.35,.5,normalize(vNO).y+.4));'; mid += 'radiance*=cab; clearcoatRadiance*=cab;'; post += 'reflectedLight.indirectDiffuse*=cab;'; }
    if (feat.includes('NICHE')) { // внутри стеллажа: глубже темнее, сверху светит планка
      nrm += 'float nd=clamp((uShelf.z-vW.z)/3.4,0.,1.),nAo=mix(1.,.10,smoothstep(0.,.75,nd));'; mid += 'radiance*=nAo; clearcoatRadiance*=nAo;'; post += 'reflectedLight.indirectDiffuse*=nAo;';
      emi += '{ float cy=mod(uShelf.x-vW.y,uShelf.y); vec3 L_=vec3(0.,cy,uShelf.z-.06-vW.z); float d2=dot(L_,L_),on_=smoothstep(.05,-.02,vW.z-uShelf.z)*step(vW.y,uShelf.x+.01); totalEmissiveRadiance+=diffuseColor.rgb*uShelfC*uShelf.w*on_*max(dot(normal,w2v(L_/sqrt(d2+1e-4))),0.)/(.10+d2*.55); }'; }
    if (feat.includes('RUBBER')) nrm += 'diffuseColor.rgb*=.8+.4*n2(vO.xz*60.);';
    if (feat.includes('GRAIN')) nrm += 'if(uTx<.5){ float g=n2(vO.xy*160.+vO.z*90.); roughnessFactor*=.93+.14*g; normal=normalize(normal+(g-.5)*.012); }else if(max(fwidth(vO.x),max(fwidth(vO.y),fwidth(vO.z)))<.006){ vec4 t=dT(uTg,vO,vNO,.5); roughnessFactor*=.90+.18*t.b; normal=normalize(normal+dN(t.rg*2.-1.,vNO)*.05*faceDirection); }';
    // мелкий износ: царапины, разводы, пыль сверху
    if (!feat.some(k => /CLOTH|LEATHER|PLASTER|BRICK|LEAF|VINYL|FLOOR|NICHE|WALL/.test(k)) && !/rug|spine/.test(extra.key || '')) nrm += `float fp_=max(fwidth(vO.x),max(fwidth(vO.y),fwidth(vO.z))),fk=smoothstep(.0085,.0050,fp_); if(uTx>.5&&fk>0.){ vec4 t=dT(uTs,vO,vNO,.33333); float sm=(t.b-.45)*fk,du=fk*t.a*smoothstep(.75,.98,v2w(normal).y); normal=normalize(normal+dN(t.rg*2.-1.,vNO)*.085*fk*faceDirection); roughnessFactor=clamp(roughnessFactor+sm*.20*(1.-roughnessFactor),.02,1.); gWR=sm*.09; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.31,.27),du*.17); roughnessFactor=mix(roughnessFactor,.9,du*.35); gWR+=du*.25; }`;
    f = f.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity );' + pre)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + nrm + (extra.normal || ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + emi + (extra.emi || ''))
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoatRoughness=clamp(material.clearcoatRoughness+gWR,.02,1.);\n#endif')
      .replace('#include <lights_fragment_begin>', SPOTS())
      .replace('#include <lights_fragment_maps>', GLOW + '\n#include <lights_fragment_maps>\n' + mid)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + post);
    s.fragmentShader = f;
  };
  return m;
}

// Светящийся рассеиватель: цвет из обложки по месту
export function led(kind, k = 1) {
  const m = new THREE.ShaderMaterial({ uniforms: { uAmb: U.uAmb, uUR: U.uUR, uK: kind === 'ring' ? U.uRing : kind === 'halo' ? U.uHalo : U.uUnder, k: { value: k } },
    vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `uniform sampler2D uAmb;uniform vec4 uUR;uniform float uK,k;varying vec3 vW;void main(){vec2 uv;
      ${kind === 'ring' ? `vec2 p=normalize(vW.xz-vec2(${SP.x},${SP.z}));uv=.5+vec2(p.x,-p.y)*.36;` : kind === 'halo' ? `uv=(vW.xy-vec2(${SLEEVE.x},${SLEEVE.y}))/${(2 * SLEEVE.half).toFixed(2)}+.5;` : `vec2 e=(vW.xz-uUR.xy)/uUR.zw;uv=vec2(e.x*.4+.5,.5-e.y*.34);`}
      vec3 c=texture2D(uAmb,clamp(uv,.02,.98)).rgb; gl_FragColor=vec4(c*uK*k+vec3(.012),1.);}` });
  return m;
}
// Простой огонёк с управляемой яркостью
export function lamp(color, k = 1) { const m = new THREE.MeshBasicMaterial({ toneMapped: false }); m.userData = { c: new THREE.Color(color), k }; m.set = v => m.color.copy(m.userData.c).multiplyScalar(v * k + .02); m.set(0); return m; }

// Дерево: считается один раз на видеокарте
export function woodTexture(R, size, p, late) {
  const rt = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, anisotropy: 16, depthBuffer: false });
  const m = new THREE.ShaderMaterial({ uniforms: { a: { value: new THREE.Color(p.a) }, b: { value: new THREE.Color(p.b) }, c: { value: new THREE.Color(p.c) }, sc: { value: p.scale }, sd: { value: p.seed } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `varying vec2 v;uniform vec3 a,b,c;uniform float sc,sd;
    float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    vec2 g2(vec2 i){float a=h(i)*6.2831853;return vec2(cos(a),sin(a));}
    float n(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);float a=dot(g2(i),f),b=dot(g2(i+vec2(1,0)),f-vec2(1,0)),c=dot(g2(i+vec2(0,1)),f-vec2(0,1)),d=dot(g2(i+vec2(1,1)),f-vec2(1,1));return clamp(.5+.72*mix(mix(a,b,u.x),mix(c,d,u.x),u.y),0.,1.);}
    float fb(vec2 p){float s=0.,k=.5;for(int i=0;i<6;i++){s+=n(p)*k;p=mat2(1.6,1.2,-1.2,1.6)*p+11.;k*=.5;}return s;}
    void main(){ vec2 p=v*sc+sd; 
      vec2 w=vec2(p.x*.17,p.y); float warp=fb(w*vec2(.55,.8))*2.2+fb(w*vec2(1.3,3.))*.35;
      float d=(p.y*1.15+warp*1.7); float ring=fract(d*4.3); float late=smoothstep(.15,.93,ring)*smoothstep(1.,.955,ring);
      late*=.55+.45*n(vec2(floor(d*4.3)*7.3,3.));
      float fib=n(vec2(p.x*3.1,p.y*85.+warp*18.))*.6+n(vec2(p.x*6.7+3.,p.y*210.+warp*18.))*.4; float fib2=n(vec2(p.x*14.,p.y*420.+warp*40.));
      float pore=0.; for(int k=0;k<2;k++){ vec2 pc=vec2(p.x*(17.+float(k)*9.),(p.y+warp*.12)*(230.+float(k)*90.)+float(k)*7.); float rw=floor(pc.y); pc.x+=h(vec2(rw,float(k)))*17.; float id=h(vec2(floor(pc.x),rw)); vec2 pf=fract(pc)-.5; pore=max(pore,step(.80-.22*late,id)*smoothstep(.5,.1,abs(pf.y))*smoothstep(.5,.15,abs(pf.x))*(.4+.6*id)); }
      float fig=fb(vec2(p.x*2.6,p.y*.9)+warp);
      vec3 col=mix(a,b,clamp(late*.5+fib*.6-.12,0.,1.)); col=mix(col,c,smoothstep(.45,.95,fb(w*vec2(.9,1.6)+9.))*.35);
      col*=.88+.2*fig; col*=.9+.2*fib2; col*=1.-pore*.42; float hgt=clamp(.86-pore*.7-late*.12-fib2*.12,0.,1.);
      gl_FragColor=vec4(sqrt(max(col,0.)),hgt);}` });
  if (late) return { rt, run: tiles(R, m, rt) }; blit(R, m, rt); m.dispose(); return rt.texture;
}
const tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)));
tri.frustumCulled = false; const cam0 = new THREE.Camera(), sc0 = new THREE.Scene(); sc0.add(tri);
// шейдер собирается заранее, пока видеокарта занята другим: первый показ не ждёт
export async function brew(R, m) { const l = [m].flat(), old = R.getRenderTarget(); R.setRenderTarget(BT ||= new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType })); for (const q of l) { q.depthTest = q.depthWrite = false; tri.material = q; try { R.compile(sc0, cam0); } catch { } } R.setRenderTarget(old); for (let i = 0; i < 1500 && l.some(q => { const p = R.properties.get(q).currentProgram; return p && !p.isReady(); }); i++) await rest(); }
let BT;
export function blit(R, m, rt) { const old = R.getRenderTarget(); tri.material = m; m.depthTest = m.depthWrite = false; R.setRenderTarget(rt); R.render(sc0, cam0); R.setRenderTarget(old); }

// Кадр снимается мельче, чем показывается (post.js, sp), поэтому резкость текстур и мелких узоров считается по размеру показа
const MAPS = ['map_fragment', 'alphamap_fragment', 'normal_fragment_maps', 'roughnessmap_fragment', 'metalnessmap_fragment', 'emissivemap_fragment'];
export function fine(s) {
  if (s.shaderID === 'depth' || s.shaderID === 'distance' || !/project_vertex|projectionMatrix|viewMatrix/.test(s.vertexShader)) return;
  let f = s.fragmentShader; for (const m of MAPS) f = f.replaceAll(`#include <${m}>`, THREE.ShaderChunk[m]);
  f = f.replace(/\bfwidth\(/g, 'fw_('); let o = '', i = 0; const T = 'texture2D(';
  for (let j; (j = f.indexOf(T, i)) >= 0;) {
    let k = j + T.length, d = 0, n = 0; for (; k < f.length; k++) { const c = f[k]; if (c === '(') d++; else if (c === ')' && !d--) break; else if (c === ',' && !d) n++; }
    o += f.slice(i, k) + (n === 1 ? ',uMB)' : ')'); i = k + 1;
  }
  s.uniforms.uDS = U.uDS; s.uniforms.uMB = U.uMB; s.fragmentShader = 'uniform float uDS,uMB;\n#define fw_(x) (uDS*fwidth(x))\n' + o + f.slice(i);
}
