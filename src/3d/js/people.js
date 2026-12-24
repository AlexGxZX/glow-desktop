// Толпа: позы считает видеокарта, каждый двигается по-своему в ритм музыки.
import * as THREE from './lib/three.module.js';
import { crawl } from './slice.js';
import { G, LIT } from './stage.glsl.js';
import { personG, KIND } from './body.js';
export const POSE = `
vec2 r2(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(v.x*c-v.y*s,v.x*s+v.y*c);}
float hh(float n){return fract(sin(n*12.9898)*43758.5453);}
attribute vec4 iA,iB,iC; // место и поворот; случайности; рост, ширина, роль, номер
varying vec3 vP,vN,vR;varying vec4 vK;flat varying vec4 vI;flat varying vec4 vJ;flat varying float vUp;
void pose(inout vec3 p,inout vec3 n){
  float role=iC.z,r1=iB.x,r2_=iB.y,r3=iB.z,r4=iB.w,sd=p.x<0.?-1.:1.,ax=abs(p.x);
  float b=uB+(r1-.5)*.16*(role==1.?0.:1.),c=.5+.5*cos(6.28318*b),bar=3.14159*b;
  float eager=clamp(uMood.x*1.3+(r2_-.5)*.8,0.,1.),jump=smoothstep(r3*.7+.12,r3*.7+.3,uMood.y),calm=uMood.w;
  float wv=0.;{float d=distance(iA.xz,uWave.xy)-uWave.z*13.;wv=exp(-d*d/7.)*uWave.w;}
  float hands=smoothstep(r4-.1,r4+.1,max(uMood.z,wv*1.3));jump=max(jump,wv*.6);
  if(role==1.){jump=smoothstep(.75,.95,uMood.y);hands=smoothstep(.6,.9,uMood.z);eager=clamp(uMood.x*1.1,.25,1.);calm=0.;} if(role==2.){eager=.05;jump=hands=0.;calm=0.;} if(role==3.){jump*=.25;eager*=.7;} 
  float crouch=mix(.05+.05*c,.42*c+.06,eager)*(1.-.35*calm),u=clamp((fract(b)-.20)/.68,0.,1.),air=4.*u*(1.-u)*jump;crouch=mix(crouch,.50*smoothstep(.30,.0,abs(fract(b+.02)-.02))*1.+.10,jump);
  float sway=sin(bar+r1*.6)*mix(.028,.055,eager)*(1.-.7*jump)+sin(bar*.5+r1*2.)*.05*calm,twist=sin(bar+r4*6.)*.20*eager,roll=sin(bar+r1*.6)*(.05+.05*eager+.04*calm)*(1.-.6*jump),bend=.05+.17*c*eager+r2_*.05-.10*hands,nod=.05+.30*c*eager-.16*hands,look=(r3-.5)*.5+.12*sin(uT*.3+r1*30.);
  float film=(role==0.||role==3.)&&iC.w<.5&&r2_<.16+.22*calm?1.:0.;if(role==1.)bend+=.10,nod+=.10,look*=.4;
  // кисть и пальцы
  float g=fract(r1*7.31+r3*3.7),horn=step(.80,g)*hands,fist=step(.5,g)*step(g,.80)*hands;float cu=.55;cu=mix(cu,.10+.12*r4,hands);
  if(ax>.70){vec3 q=vec3(ax,p.y,p.z);vec3 m=vec3(n.x*sd,n.y,n.z);float fi=step(q.z,.020)+step(q.z,.0005)+step(q.z,-.0195);bool th=q.z>.044+(q.x<.80?-.02:.0)&&q.x<.835;float cc=cu+fi*.07;if(horn>.5&&(fi==1.||fi==2.))cc=1.5;if(fist>.5)cc=1.45;if(film>.5)cc=.8;if(role==1.&&hands<.5)cc=.35;
    if(!th){float w2=smoothstep(.842,.858,q.x);vec2 k=q.xy-vec2(.85,1.428);vec2 kk=r2(k,-cc*w2);q.xy=kk+vec2(.85,1.428);m.xy=r2(m.xy,-cc*w2);float w1=smoothstep(.803,.823,q.x+(w2>.0?.05:0.));k=q.xy-vec2(.812,1.428);q.xy=r2(k,-cc*w1)+vec2(.812,1.428);m.xy=r2(m.xy,-cc*w1);}
    p=vec3(q.x*sd,q.y,q.z);n=vec3(m.x*sd,m.y,m.z);}
  // рука: сгиб, поворот плеча, подъём, вперёд
  float wa=smoothstep(.105,.225,ax)*smoothstep(1.25,1.37,vR.y);
  if(ax>.10&&vR.y>1.24&&wa>0.){vec3 q=vec3(p.x*sd,p.y,p.z),m=vec3(n.x*sd,n.y,n.z);
    float mx=step(fract(r4*5.3),.5)*2.-1.,one=step(.5,fract(r1*3.3+r2_*5.1)),pump=.5+.5*cos(6.28318*(b-.04)+sd*1.2);
    vec4 A=vec4(-1.36+r3*.10,.16,-.1,.30+r2_*.25);vec4 dn=vec4(-1.05-.12*c,.28+.22*sd*sin(bar),-.45-.5*r3,1.25+.55*r4+.30*pump);if(r3>.7)dn=vec4(-1.22,.30+.5*sd*sin(bar),-.25,1.0+.35*pump);A=mix(A,dn,smoothstep(.15,.65,eager)*(1.-.5*calm));
    vec4 up=vec4(1.02+.16*r2_-.12*c,.22+.2*r3,-.75,.42+.35*c);
    if(g<.18)up=vec4(.62,.55,-1.35,1.12-.0*c),up.w+=.22*(.5+.5*cos(6.28318*b))-.12,up.y+=.12*c; // хлопки
    else if(g>.5&&g<.80){up=vec4(.95-.42*(1.-c),.35,-1.25,.35+1.15*(1.-c));if(sd!=mx)up=mix(dn,up,step(.72,r2_));} // кулак в такт
    else if(g>=.80){if(sd!=mx)up=dn;} // коза
    else if(one>.5&&r2_>.55&&sd!=mx)up=dn;
    vec4 wvA=vec4(1.12+sd*.34*sin(bar*.5+r1*.5),.15,-.5,.22);up=mix(up,wvA,calm); // руки из стороны в сторону
    A=mix(A,up,hands);if(film>.5)A=sd>0.?vec4(.42+.05*sin(uT*.7+r1*9.),1.02,-1.30,.75):mix(A,vec4(.30,1.05,-1.30,.95),step(.5,r4));
    if(role==1.){vec4 play=vec4(-.72-.03*c,.62+.10*sin(uT*.9+sd),-.38,1.02+.10*sin(uT*1.3+sd*2.)+.05*c);A=mix(play,sd!=1.?play:up,hands);if(uMood.y>.85)A=up;} if(role==2.)A=vec4(-1.02,.62,-.55,1.55);
    float tw=A.z;if(ax>.66){float wh=smoothstep(.69,.745,ax);vec2 k=q.xy-vec2(.722,1.43);float wr=hands>.3?.12*sin(6.283*b):.12;if(role==1.)wr=.25;q.xy=r2(k,wr*wh)+vec2(.722,1.43);m.xy=r2(m.xy,wr*wh);}
    if(ax>.55){float ro=smoothstep(.50,.70,ax)*(hands>.3?1.1:.5);if(film>.5)ro=1.45;if(role==1.)ro=-.1;vec2 k=q.yz-vec2(1.43,-.005);q.yz=r2(k,ro)+vec2(1.43,-.005);m.yz=r2(m.yz,ro);}
    float we=smoothstep(.405,.505,ax);vec2 k=q.xz-vec2(.455,-.01);q.xz=r2(k,A.w*we)+vec2(.455,-.01);m.xz=r2(m.xz,A.w*we);
    k=q.yz-vec2(1.43,-.01);q.yz=r2(k,A.z*wa)+vec2(1.43,-.01);m.yz=r2(m.yz,A.z*wa);
    vec2 P=vec2(.158,1.425);k=q.xy-P;q.xy=r2(k,A.x*wa)+P;m.xy=r2(m.xy,A.x*wa);q.xy+=vec2(-.012,.042)*max(0.,A.x)*wa+vec2(-.010,-.016)*max(0.,-A.x)*wa;
    k=q.xz-vec2(.158,-.01);q.xz=r2(k,A.y*wa)+vec2(.158,-.01);m.xz=r2(m.xz,A.y*wa);
    p=vec3(q.x*sd,q.y,q.z);n=vec3(m.x*sd,m.y,m.z);}
  float ry=vR.y,wsp=max(wa,smoothstep(.92,1.36,ry)),wh=(1.-wa)*smoothstep(1.485,1.60,ry)*step(ax,.2);if(wh>0.){float back=smoothstep(-.02,-.09,vR.z)*smoothstep(1.62,1.50,ry);wh*=1.-back;vec2 k=p.yz-vec2(1.52,-.005);p.yz=r2(k,nod*wh)+vec2(1.52,-.005);n.yz=r2(n.yz,nod*wh);k=p.xz;p.xz=r2(k,look*wh);n.xz=r2(n.xz,look*wh);k=p.xy-vec2(0.,1.52);p.xy=r2(k,-roll*1.3*wh)+vec2(0.,1.52);}
  {vec2 k=p.yz-vec2(1.0,0.);p.yz=r2(k,bend*wsp)+vec2(1.0,0.);n.yz=r2(n.yz,bend*wsp);p.xz=r2(p.xz,twist*wsp);n.xz=r2(n.xz,twist*wsp);k=p.xy-vec2(0.,1.0);p.xy=r2(k,roll*wsp)+vec2(0.,1.0);n.xy=r2(n.xy,roll*wsp);}
  // ноги: колени гнутся, ступни остаются на полу, шаг вбок
  float st=max(0.,sin(bar+(sd>0.?0.:3.14159)))*.22*eager*(1.-jump),a=crouch+st+air*.35*(.6+.5*hh(r1*9.+sd)),drop=.82*(1.-cos(crouch));
  if(ry<1.02&&wa<=0.){float wk=smoothstep(.555,.425,ry),wt=smoothstep(.98,.82,ry),wf=smoothstep(.125,.07,ry);bool sk=vK.z>.5&&vK.w<.5&&false;vec2 k=p.yz-vec2(.09,-.012);p.yz=r2(k,-a*wf)+vec2(.09,-.012);n.yz=r2(n.yz,-a*wf);k=p.yz-vec2(.49,.01);p.yz=r2(k,2.*a*wk)+vec2(.49,.01);n.yz=r2(n.yz,2.*a*wk);k=p.yz-vec2(.91,0.);p.yz=r2(k,-a*wt)+vec2(.91,0.);n.yz=r2(n.yz,-a*wt);}
  p.x+=sway*clamp(ry/.95,0.,1.);if(ry<.9)p.x+=sd*r4*.06*(1.-ry/.9);p.y+=air*.24-drop;
  p.xz*=iC.y;p*=iC.x;p.xz=r2(p.xz,iA.w);n.xz=r2(n.xz,iA.w);p+=iA.xyz;vUp=hands;}`;
const VS = 'attribute vec4 aK;' + `attribute vec4 iD;flat varying vec4 vD;uniform float uT,uB,uYou;uniform vec4 uMood,uWave;` + POSE + `void main(){vR=position;vK=aK;vI=iB;vJ=iC;vD=iD;vec3 p=position,n=normal;if(aK.w>.5&&aK.x<.5&&position.x>.8&&aK.y>0.){vec3 o=vec3(.834,p.y,.056);p=o+(p-o)*(1.+uMood.w*(1.5+distance(iA.xyz,cameraPosition)*.45));}pose(p,n);if(uYou>0.&&iC.z<.5){vec2 q=iA.xz-cameraPosition.xz;float l=max(length(q),.02);p.xz+=q/l*max(0.,1.05-l)*.92;}vP=p;vN=n;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const FS = LIT + `flat varying vec4 vD;varying vec3 vP,vN,vR;varying vec4 vK;flat varying vec4 vI;flat varying vec4 vJ;flat varying float vUp;uniform vec3 uDJ;
float hs(float k){return fract(sin((vI.x*91.7+vI.w*37.1+k)*12.9898)*43758.5453);}
vec3 uc(float f){f=abs(f);vec3 c=vec3(floor(f/65536.),mod(floor(f/256.),256.),mod(f,256.))/255.;return c*c;}
void main(){vec3 n=normalize(vN),V=normalize(cameraPosition-vP);float kd=float(KD);
  vec3 skin=uc(vD.x),hair=uc(vD.y),top=uc(vD.z),bot=uc(vD.w),sho=vec3(vD.x<0.?.55:.03);
  vec4 e=max(fwidth(vK)*.8,.004),k=smoothstep(.5-e,.5+e,vK);vec3 al=skin;float ro=.74,cl=0.;al=mix(al,top,k.y);al=mix(al,bot,k.z);al=mix(al,hair,k.x);al=mix(al,sho,k.w);cl=max(k.y,k.z);ro=mix(ro,.97,cl);ro=mix(ro,.72,k.x);
  if(k.x+cl+k.w<.4&&vR.y>1.5){float ex=length((vec2(abs(vR.x),vR.y)-vec2(.031,1.640))/vec2(.0125,.0062)),br=length((vec2(abs(vR.x),vR.y-(.0+1.659)+abs(abs(vR.x)-.034)*.25)-vec2(.034,0.))/vec2(.018,.0038)),lp=length((vec2(vR.x,vR.y)-vec2(0.,1.5745))/vec2(.024,.0085));float fr=step(.05,vR.z);al=mix(al,vec3(.55),fr*smoothstep(1.15,.9,ex));al=mix(al,vec3(.02),fr*smoothstep(1.1,.8,length((vec2(abs(vR.x),vR.y)-vec2(.031,1.640))/vec2(.0055,.0060))));al=mix(al,hair*1.4+.006,fr*smoothstep(1.2,.75,br)*.85);al=mix(al,skin*vec3(.85,.42,.42),fr*smoothstep(1.2,.7,lp)*.8);if(ex<1.1)ro=.12;}
  // принт на груди и спине: обложка трека, на своих футболках
  if(cl>.5&&k.z<.5&&hs(3.)<.62&&hs(10.)<.38&&vJ.z<1.5&&KD!=3){vec2 q=vec2(vR.z<0.?-vR.x:vR.x,vR.y-(vR.z<0.?1.265:1.275))/vec2(vR.z<0.?.105:.075);if(abs(q.x)<1.&&abs(q.y)<1.&&abs(vR.z)>.05)al=mix(al,texture2D(uCov,q*.5+.5).rgb*.8,.92);}
  #if LOD<2
  float dst=length(cameraPosition-vP);if(dst<9.){float w=(1.-dst/9.);vec3 q=vR*vec3(1.,.8,1.);float e2=.012,n0=fbm(q*13.+vI.x*9.),nx=fbm((q+vec3(e2,0.,0.))*13.+vI.x*9.),ny=fbm((q+vec3(0.,e2,0.))*13.+vI.x*9.);n=normalize(n+vec3(n0-nx,n0-ny,0.)*2.6*cl*w);if(k.x>.5){float s=sin(atan(vR.x,-vR.z)*90.+vR.y*50.+fbm(vR*40.)*5.);n=normalize(n+vec3(s*.07*w,0.,s*.05*w));al*=.8+.35*s*w;}if(cl>.5&&k.z>.5&&KD!=3)al*=.86+.22*h1(floor(vR.xy*900.));}
  #endif
  // теснота: чем ниже, тем меньше света доходит
  float hy=(vP.y-DECK(vP))/1.7,ao=vJ.z==1.||vJ.z==2.?mix(.55,1.,smoothstep(0.,.5,hy)):mix(.05,1.,smoothstep(.35,.92,hy)),nv=clamp(dot(n,V),0.,1.);
  gSp=mix(mix(.45,.10,cl),.30,k.x);if(ro<.2)gSp=1.;vec3 c=light(vP,n,V,al,ro,0.,ao);
  // контур: свет со сцены обнимает силуэт, у кожи и волос он мягче проникает
  vec3 Ls=normalize(vec3(clamp(vP.x,-10.,10.),7.,-7.)-vP);float bk=clamp(dot(-V,Ls)*.75+.35,0.,1.),rim=(1.-nv)*(1.-nv)*bk;vec3 key=scrAt(vec2(clamp(vP.x,-8.,8.),8.),6.)*.75/(1.+max(0.,vP.z)*.024)+uHz*.8+uFlash*.5+uFire*.4;key/=1.+.45*max(key.r,max(key.g,key.b));c+=key*rim*(al*1.1+mix(.05,.035,cl))*(.5+.5*smoothstep(-.3,.6,n.y+.3))*ao*.9;
  // мягкий переход от света к тени: свет рассеивается в ткани и под кожей, без жирного блика
  float wr=clamp((dot(n,Ls)+.55)/1.55,0.,1.);c+=al*key*wr*wr*mix(vec3(.30,.22,.20),vec3(.22),cl)*ao;
  c+=skin*vec3(1.,.35,.2)*key*(1.-cl)*(1.-k.x)*(1.-k.w)*pow(clamp(dot(-V,Ls),0.,1.),2.)*.07*ao;
  // светящиеся браслеты
  if(vJ.z!=2.&&hs(11.)<uBandM){float w=smoothstep(.004,.0,abs(abs(vR.x)-.690)-.012)*step(1.3,vR.y);
   #if LOD>1
   w=smoothstep(.06,.0,abs(abs(vR.x)-.70)-.03)*step(1.3,vR.y);
   #endif
   float ph=fract(vP.x*.02+vP.z*.03-uB*.25+hs(12.)*.25);vec3 bc=mix(uPal[0],uPal[1],step(.5,ph));w*=step(.0,vR.x);c=mix(c,bc*(1.2+5.*uBand*(.35+.65*pow(1.-fract(uB+hs(13.)*.2),2.))),w);}
  gl_FragColor=vec4(fog(c,vP),0.);}`; // нулевая альфа: метка «движется само», чтобы сглаживание не тянуло шлейф
const PF = LIT + `varying vec3 vP,vN,vR;varying vec4 vK;flat varying vec4 vI;flat varying vec4 vJ;flat varying float vUp;void main(){vec3 n=normalize(vN),V=normalize(cameraPosition-vP);vec3 c=light(vP,n,V,vec3(.03),.25,.2,1.);
  if(vK.x>.5){vec2 q=vK.yz;bool fr=q.x<.03||q.x>.97||q.y<.015||q.y>.985;if(!fr){vec2 s=(q-.5)*vec2(.8,.62)*vec2(.55,1.)*1.5+.5;c=textureLod(uScr,clamp(s,0.,1.),1.5).rgb*.55*step(abs(q.y-.56),.27)*step(abs(s.x-.5),.5)*step(abs(s.y-.5),.5)+vec3(.012);if(length((q-vec2(.5,.09))*vec2(.47,1.))<.030)c=vec3(.9);if(length((q-vec2(.5,.09))*vec2(.47,1.))<.019)c=vec3(.75,.02,.02);c*=1.3;}}
  else if(vK.w>.5){float l=uMood.w;c=vec3(1.,.97,.9)*(.4+18.*l);}
  gl_FragColor=vec4(fog(c,vP),0.);}`; // нулевая альфа: метка «движется само», чтобы сглаживание не тянуло шлейф
const put4 = (a, j, x, y, z, w) => { a[j] = x; a[j + 1] = y; a[j + 2] = z; a[j + 3] = w; };
export const LOD_D = [1.75, 3.7, 7, 18]; const CAPN = [60, 200, 260, 1500, 9000], NL = 5, DEF = [0, 1, 1, 1, 3];
// в гуще толпы ниже колен темно и закрыто соседями: эти треугольники не рисуются
const upper = g => { const P = g.attributes.position.array, X = g.index.array, o = []; for (let i = 0; i < X.length; i += 3) if (Math.max(P[X[i] * 3 + 1], P[X[i + 1] * 3 + 1], P[X[i + 2] * 3 + 1]) > .56) o.push(X[i], X[i + 1], X[i + 2]); return new THREE.BufferAttribute(new (P.length > 196605 ? Uint32Array : Uint16Array)(o), 1); };
function inner(all) { const C = new Map(), key = (x, z) => Math.floor(x) * 4096 + Math.floor(z); for (const o of all) { o.in = false; if (o.role === 0) { const k = key(o.x, o.z); C.has(k) ? C.get(k).push(o) : C.set(k, [o]); } }
  for (const o of all) { if (o.role !== 0) continue; const s = new Set(); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const b of C.get(key(o.x + i, o.z + j)) || []) if (b !== o && Math.hypot(b.x - o.x, b.z - o.z) < 1.15) s.add(Math.floor((Math.atan2(b.x - o.x, b.z - o.z) / Math.PI + 1) * 2.999)); o.in = s.size >= 5; } }
// цвет кожи, волос и одежды выбирается один раз на человека
const fr = v => v - Math.floor(v), mx3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), hsv = (h, s, v) => [0, 2 / 3, 1 / 3].map(o => v * (1 + (Math.min(1, Math.max(0, Math.abs(fr(h + o) * 6 - 3) - 1)) - 1) * s)), g3 = v => [v, v, v], pk = c => c.reduce((s, v) => s * 256 + Math.round(Math.sqrt(Math.min(1, v)) * 255), 0);
function dress(o) { const hs = k => fr(Math.sin((o.r[0] * 91.7 + o.r[3] * 37.1 + k) * 12.9898) * 43758.5453); let skin = mx3([.62, .36, .24], [.17, .075, .04], hs(1) ** 1.6); if (hs(8) <= .35) skin = [.70, .43, .31]; const ht = hs(2), tt = hs(3), th = hs(4), h5 = hs(5);
  let hair = ht < .55 ? [.026, .021, .019] : ht < .8 ? [.055, .028, .014] : ht < .92 ? [.30, .18, .08] : hsv(hs(9), .75, .32), top = tt < .36 ? g3(.034) : tt < .62 ? [.62, .60, .57] : hsv(th, .72, .36), bot = h5 < .6 ? mx3([.03, .05, .10], [.10, .16, .26], hs(6)) : h5 < .85 ? g3(.03) : [.28, .23, .16], sho = hs(7) < .55; if (o.k === 3) bot = top = tt < .4 ? g3(.02) : hsv(th, .6, .45);
  if (o.role === 2) { top = bot = g3(.012); hair = g3(.01); sho = false; } if (o.role === 1) { top = bot = g3(.014); sho = true; } return [pk(skin) * (sho ? -1 : 1), pk(hair), pk(top), pk(bot)]; }
export function buildPeople(geo, deck = 'float DECK(vec3 p){return 0.;}') {
  const root = new THREE.Group(), all = [], sets = []; let order = []; const U = { ...G, uDJ: { value: new THREE.Vector3() }, uYou: { value: 0 } };
  for (let u = 0; u < 2; u++) for (let k = 0; k < KIND.length; k++) for (let l = 0; l < NL; l++) { const g = new THREE.InstancedBufferGeometry(), s = geo[k][l]; g.index = u ? upper(s) : s.index; for (const a of ['position', 'normal', 'aK']) g.setAttribute(a, s.getAttribute(a)); const n = CAPN[l] / 2.4 | 0, at = ['iA', 'iB', 'iC', 'iD'].map(a => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(a, b); return b; }); g.instanceCount = 0;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: `#define KD ${k}\n#define LOD ${DEF[l]}\n${deck}\n` + FS })); m.frustumCulled = false; m.renderOrder = l - 9; root.add(m); sets.push({ m, g, at, n, k, l }); }
  // телефон в правой руке
  const pg = new THREE.InstancedBufferGeometry(), P = [], N = [], K = [], X = []; { const W = .0365, H = .077, T = .0042, R = .009, S = 6, cx = .838, cy = 1.418, cz = .004, o = []; for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= S; i++) { const a = (a0 + i / S) * Math.PI / 2; o.push([sx * (W - R) + Math.cos(a) * R, sy * (H - R) + Math.sin(a) * R]); }
    const L = o.length, put = (u, v, w, nx, ny, nz, k) => { P.push(cx + v * .0 + u, cy + w - .012, cz + v); N.push(nx, nz, ny); K.push(k, u / W / 2 + .5, v / H / 2 + .5, 0); }; for (const [w, s] of [[-T, 1], [T, 0]]) { const b = P.length / 3; put(0, 0, w, 0, 0, w < 0 ? -1 : 1, s); for (const [u, v] of o) put(u, v, w, 0, 0, w < 0 ? -1 : 1, s); for (let i = 0; i < L; i++) w < 0 ? X.push(b, b + 1 + i, b + 1 + (i + 1) % L) : X.push(b, b + 1 + (i + 1) % L, b + 1 + i); } const b = P.length / 3; for (const [u, v] of o) for (const w of [-T, T]) { const l = Math.hypot(u, v); put(u, v, w, u / l, v / l, 0, 0); } for (let i = 0; i < L; i++) { const a = b + i * 2, c = b + (i + 1) % L * 2; X.push(a, a + 1, c, c, a + 1, c + 1); }
    for (const [u, v, r] of [[-.018, .060, .0062], [-.018, .042, .0062]]) { const b = P.length / 3; put(u, v, T + .0012, 0, 0, 1, 0); for (let i = 0; i < 10; i++) put(u + Math.cos(i * .6283) * r, v + Math.sin(i * .6283) * r, T + .0012, 0, 0, 1, 0); for (let i = 0; i < 10; i++) X.push(b, b + 1 + (i + 1) % 10, b + 1 + i); } { const b = P.length / 3; for (let i = 0; i < 9; i++) { put(i ? -.004 + Math.cos(i * .7854) * .004 : -.004, i ? .052 + Math.sin(i * .7854) * .004 : .052, T + .001, 0, 0, 1, 0); K[K.length - 1] = 1; } for (let i = 0; i < 8; i++) X.push(b, b + 1 + (i + 1) % 8, b + 1 + i); } }
  pg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); pg.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); pg.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4)); pg.setIndex(X); const pat = ['iA', 'iB', 'iC'].map(a => { const b = new THREE.InstancedBufferAttribute(new Float32Array(2400 * 4), 4).setUsage(THREE.DynamicDrawUsage); pg.setAttribute(a, b); return b; }); const phones = new THREE.Mesh(pg, new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: PF, side: THREE.DoubleSide })); phones.frustumCulled = false; root.add(phones);
  // наушники диджея
  const hg = new THREE.InstancedBufferGeometry(), HP = [], put = (g, m) => { if (m) g.applyMatrix4(m); HP.push(g.index ? g.toNonIndexed() : g); }, mt = (x, y, z, rz = 0) => new THREE.Matrix4().makeRotationZ(rz).setPosition(x, y, z); { const c = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return new THREE.Vector3(Math.cos(a) * .098, 1.640 + Math.sin(a) * .148, -.012); })); put(new THREE.TubeGeometry(c, 40, .009, 10)); for (const s of [-1, 1]) { const cup = [[0, -.006], [.030, -.006], [.036, 0], [.037, .014], [.032, .024], [.020, .027], [0, .027]].map(p => new THREE.Vector2(...p)); put(new THREE.LatheGeometry(cup, 28), mt(s * .086, 1.632, -.004, -s * Math.PI / 2)); put(new THREE.TorusGeometry(.030, .010, 10, 28).rotateY(Math.PI / 2), mt(s * .086, 1.632, -.004)); } }
  { const p = [], n = []; for (const g of HP) { p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); } hg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); hg.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); hg.setAttribute('aK', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 4), 4)); hg.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array([0, 2.38, -4.24, 0]), 4)); hg.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array([.5, .5, .6, .3]), 4)); hg.setAttribute('iC', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1, .9]), 4)); hg.instanceCount = 1; const h = new THREE.Mesh(hg, phones.material); h.frustumCulled = false; root.add(h); }
  const T = { root, all, U, phones, q: 1, n: sets.map(() => 0), np: 0,
    add(x, y, z, yaw, o = {}) { const r = o.r || [0, 0, 0, 0].map(() => T.rnd()); all.push({ x, y, z, yaw, r, h: o.h ?? .90 + T.rnd() * .15, w: o.w ?? .94 + T.rnd() * .14, role: o.role || 0, k: o.k ?? [0, 1, 2, 3, 0, 4, 5, 1][T.rnd() * 8 | 0], id: o.id ?? T.rnd() }); },
    solo(on) { sets.forEach((s, i) => { s.m.visible = on ? !i : T.n[i] > 0; if (!i) s.g.instanceCount = on ? 1 : T.n[0]; }); phones.visible = !on && T.np > 0; }, // только диджей, для живой камеры
    warm(on) { sets.forEach((s, i) => s.m.visible = on || T.n[i] > 0); phones.visible = on || T.np > 0; },
    seed: 7, rnd() { T.seed = T.seed * 16807 % 2147483647; return (T.seed - 1) / 2147483646; },
    // раскладка по детальности: рядом полные тела, дальше проще
    sort(cam, calm = 0, all_ = false) { const e = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements, c = cam.position, n = sets.map(() => 0); let np = 0; if (order.length !== all.length || order.src !== all[1]) { order = all.slice(); order.src = all[1]; inner(all); } const q = (cam.fov < 40 ? 1.4 : 1) * T.q;
      for (const o of all) o.d = o.role === 1 ? 0 : Math.hypot(o.x - c.x, o.y + 1 - c.y, o.z - c.z); order.sort((a, b) => a.d - b.d); // ближние первыми: закрытое ими не рисуется
      for (const o of order) { const dx = o.x - c.x, dz = o.z - c.z, d = o.d; if (o.role === 0 && d < 1.35 && Math.hypot(dx, dz) < (U.uYou.value ? .12 : .55)) continue; const w = e[3] * o.x + e[7] * (o.y + 1) + e[11] * o.z + e[15]; if (o.role !== 1 && w < -2) continue; const X_ = e[0] * o.x + e[4] * (o.y + 1) + e[8] * o.z + e[12], Y_ = e[1] * o.x + e[5] * (o.y + 1) + e[9] * o.z + e[13]; if (o.role !== 1) if (Math.abs(X_) > Math.abs(w) + 3 || Math.abs(Y_) > Math.abs(w) + 4) continue;
        let l = o.role === 1 || d < LOD_D[0] * q ? 0 : d < LOD_D[1] * q ? 1 : d < LOD_D[2] * q ? 2 : d < LOD_D[3] * q ? 3 : 4; let i = (o.k + (o.in ? KIND.length : 0)) * NL + l, s = sets[i]; while (l < NL - 1 && n[i] >= s.n) { l++; i++; s = sets[i]; } if (n[i] >= s.n) continue; const j = n[i]++ * 4; const [a, b, g, w4] = s.at, C = o.c ||= dress(o); put4(w4.array, j, C[0], C[1], C[2], C[3]); put4(a.array, j, o.x, o.y, o.z, o.yaw); put4(b.array, j, o.r[0], o.r[1], o.r[2], o.r[3]); put4(g.array, j, o.h, o.w, o.role, o.id); if ((o.role === 0 || o.role === 3) && o.id < .5 && o.r[1] < .38 && np < 2400 && d < 60) { const j = np++ * 4; put4(pat[0].array, j, o.x, o.y, o.z, o.yaw); put4(pat[1].array, j, o.r[0], o.r[1], o.r[2], o.r[3]); put4(pat[2].array, j, o.h, o.w, o.role, o.id); } }
      sets.forEach((s, i) => { s.g.instanceCount = n[i]; s.m.visible = n[i] > 0; if (n[i]) for (const a of s.at) { a.clearUpdateRanges(); a.addUpdateRange(0, n[i] * 4); a.needsUpdate = true; } }); pg.instanceCount = np; phones.visible = np > 0; for (const a of pat) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(4, np * 4)); a.needsUpdate = true; } T.n = n; T.np = np; } };
  return T;
}
export async function makeGeo(tick) { const g = []; for (let k = 0; k < KIND.length; k++) { const q = []; for (const l of [0, 1, 2, 3, 4]) q.push(await crawl(personG(k, l))); g.push(q); await tick?.(k / KIND.length); } return g; }
