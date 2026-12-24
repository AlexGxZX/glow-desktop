// Мир альбома: общий свет, небо, дымка и круги от ударов. Все цвета приходят с обложки.
import * as THREE from './lib/three.module.js';
import { G } from './stage.glsl.js';
const f = (x = 0) => ({ value: x }), v3 = (...a) => ({ value: new THREE.Vector3(...a) });
export const SIZE = 560, MY = 9.4, MH = 7; // сторона карты высот в метрах; середина и половина стороны обложки
export const W = { uNz: G.uNz, uT: f(), uG: f(.3), uBorn: f(400), uE: f(), uK: f(), uHi: f(), uB: f(), uGl: f(1), uFly: f(), uCov: f(null), uSp: f(null), uRow: f(), uH: f(null), uLit: f(null), uPal: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1, 1, 1)) }, uSun: v3(0, .3, -1), uSunC: v3(1, 1, 1), uZen: v3(), uHor: v3(), uFl: v3(), uRock: v3(), uMon: v3(1, 1, 1), uNight: f(1), uFogD: f(.004), uWv: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 99, 0)) }, uRefl: f(null), uReflM: { value: new THREE.Matrix4() }, uMir: f(1), uPl: v3(.40, .36, -.84) };
export const HEAD = `
#define PI 3.14159265
uniform highp sampler3D uNz;uniform sampler2D uCov,uSp,uH,uLit;uniform float uT,uG,uBorn,uE,uK,uHi,uB,uGl,uFly,uRow,uNight,uFogD;uniform vec3 uPal[4],uSun,uSunC,uZen,uHor,uFl,uRock,uMon,uPl;uniform vec4 uWv[6];
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float fbm(vec3 p){return texture(uNz,p*.125).r;}
float lum(vec3 c){return dot(c,vec3(.3,.55,.15));}
float lmx(vec3 c){return mix(lum(c),max(c.r,max(c.g,c.b)),.55);}
vec3 pal(float t){t=fract(t)*4.;int i=int(t);return mix(uPal[i],uPal[(i+1)&3],smoothstep(0.,1.,fract(t)));}
float spc(float x,float t){return textureLod(uSp,vec2(x*.78+.02,(uRow-t+.5)/64.),0.).r;}
float rise(float r){return smoothstep(0.,1.,clamp((uBorn-r)/46.,0.,1.));}
vec4 land(vec2 p){vec4 h=textureLod(uH,p/${SIZE}.+.5,0.);h.x*=h.x>0.?rise(length(p)):1.;return h;}
float rings(vec2 p,float v,float w){float s=0.;for(int i=0;i<6;i++){float d=(distance(p,uWv[i].xy)-uWv[i].z*v)/w;s+=exp(-d*d)*uWv[i].w*exp(-uWv[i].z*.42);}return s;}
// дымка: гуще внизу, светится у солнца и вокруг обложки
vec3 air(vec3 rd){float s=max(dot(rd,uSun),0.),y=max(rd.y,0.);vec3 c=mix(uHor,uZen,1.-exp(-y*3.2));return c+uSunC*(.20*pow(s,5.)+.10*pow(s,24.))*exp(-y*1.6);}
vec3 halo(vec3 rd,float l){vec3 q=cameraPosition-vec3(0.,${MY},0.);float b=dot(rd,q),s=1./sqrt(max(dot(q,q)-b*b,0.)+9.);return uMon*(s*(atan((l+b)*s)-atan(b*s)))*.30*uGl;}
vec3 fog(vec3 c,vec3 p){vec3 d=p-cameraPosition;float l=length(d);d/=l;float k=d.y*.045,o=abs(k*l)<.001?l:(1.-exp(-k*l))/k;float a=1.-exp(-uFogD*o*exp(-max(cameraPosition.y,0.)*.045));return mix(c,air(vec3(d.x,abs(d.y)*.5,d.z)),a)+halo(d,l);}
float ggx(float nh,float a){float d=nh*nh*(a*a-1.)+1.;return a*a/(PI*d*d);}
// свет: солнце или луна, небо, обложка как большое окно, пробегающие круги
vec3 monL(vec3 p,vec3 n,float wrap){vec3 S=vec3(clamp(p.x,-5.,5.),clamp(p.y+2.,4.,15.),0.),L=S-p;float d2=dot(L,L);L/=sqrt(d2);float nl=clamp((dot(n,L)+wrap)/(1.+wrap),0.,1.);vec2 u=vec2(S.x/14.*(p.z<0.?-1.:1.)+.5,(S.y-${MY})/14.+.5);return textureLod(uCov,u,5.5).rgb*(nl*(.25+.75*abs(L.z))*150./(d2+60.)*uGl);}
// пятна света под фонариками и кристаллами
vec3 lamp(vec3 p){vec4 l=textureLod(uLit,p.xz/${SIZE}.+.5,0.);vec3 k=l.rgb*l.rgb*20.;k*=1.4/(1.+1.3*lmx(k));return k*uGl*(.30+.70*uNight)*(.8+.6*uK*uE)*smoothstep(l.a,l.a+.09,uG+.02)*rise(length(p.xz)+6.);}
vec3 lit(vec3 p,vec3 n,vec3 V,vec3 al,float ro,float sh,float ao,float tr){
  float nl=dot(n,uSun),nv=clamp(dot(n,V),0.,1.);vec3 amb=mix(uHor*.35+uFl*.06,uZen*1.25+uHor*.45,n.y*.5+.5)*ao;amb=mix(amb,vec3(lmx(amb)),.45);vec3 c=al*(amb+uSunC*(max(nl,0.)*sh)+monL(p,n,.25)*(.35+.65*ao));
  c+=al*lamp(p)*(.45+.55*max(n.y,0.)+(tr>.9&&tr<.96?-.28:.4*tr));c+=al*uSunC*(tr*sh*(max(-nl,0.)*.6+.5*pow(max(dot(-V,uSun),0.),4.)))*vec3(1.05,1.,.7);vec3 h=normalize(uSun+V);float F=.04+.96*pow(1.-nv,5.);c+=uSunC*(sh*max(nl,0.)*ggx(clamp(dot(n,h),0.,1.),max(.04,ro*ro))*.05);c+=(uHor*.6+uZen)*F*(1.-ro)*ao*.8;return c;}
`;
export const PLANET = 'normalize(uPl)';
export const SKY = HEAD + `
mat2 ro(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec3 sky(vec3 r,float hq){
  float y=max(r.y,0.);vec3 c=air(r);float mu=dot(r,uSun);
  // звёзды: мелкие, разной яркости
  if(uNight>.02&&r.y>-.02){vec2 a=vec2(atan(r.x,r.z),asin(clamp(r.y,-1.,1.)));for(int k=0;k<2;k++){vec2 q=a*vec2(cos(a.y)*.5+.5,1.)*(k==0?64.:150.),i=floor(q),f=fract(q)-.5;float h=h1(i+float(k)*7.);vec2 o=(h2(i+3.)-.5)*.7;float d=dot(f-o,f-o);c+=mix(vec3(.7,.8,1.),pal(h1(i+5.))*.7+.4,.5)*step(.78,h)*pow(h1(i+1.),5.)*exp(-d*(k==0?300.:150.))*(.75+.45*sin(uT*2.6+h*90.))*smoothstep(.02,.25,y)*2.6*uNight;}
    vec3 mw=normalize(vec3(.35,.55,.76));float b=exp(-pow(dot(r,mw)*3.2,2.)),n=fbm(r*9.)*.6+fbm(r*22.)*.4;c+=mix(uHor,uPal[1],.4)*b*smoothstep(.35,.8,n)*.34*uNight*smoothstep(.05,.4,y);}
  // планета из обложки, вместо кольца дорожки пластинки
  vec3 P=normalize(uPl);float m=dot(r,P);if(m>.80){vec3 X=normalize(cross(P,vec3(0,1,0))),Y=cross(X,P);vec2 q=vec2(dot(r,X),dot(r,Y))/m/.165;float d=length(q);vec2 s2=vec2(dot(uSun,X),dot(uSun,Y));s2/=max(length(s2),.05);vec3 sL=normalize(vec3(s2+vec2(0.,-.32),.42)),s3=vec3(ro(.38)*sL.xy,sL.z);const vec3 rN=vec3(0.,.953,.303);vec3 o=vec3(0.),sc=mix(vec3(1.),uSunC/max(lmx(uSunC),.05),.55);float al=0.;
    if(d<1.02){vec3 n=vec3(q,sqrt(max(0.,1.-d*d))),n0=n;vec3 w=n;w.xy=ro(-.38)*w.xy;w.xz=ro(uT*.018)*w.xz;float lat=asin(clamp(w.y,-1.,1.)),lon=atan(w.x,w.z);vec3 wp=w*3.;float t=fbm(wp*vec3(1.,3.,1.))-.5;vec3 k=textureLod(uCov,abs(fract(vec2(lon/6.28318*2.+t*.10,lat/PI+.5+t*.05)*.5)*2.-1.),2.5).rgb;float cl=fbm(w*vec3(5.,22.,5.)),c2=fbm(w*vec3(5.,22.,5.)+sL*.22);k=mix(k,vec3(lum(k)),.12)*(.62+.76*cl)+.018;
      // облачные полосы чуть выпуклые: у границы дня и ночи видны их тени
      float mu0=dot(n0,sL),dl=mu0+(cl-c2)*.55*(1.-abs(mu0)),df=smoothstep(-.10,.26,dl)*pow(clamp(dl*.92+.08,0.,1.),.72);
      // тень колец на планете, с мягким краем
      vec3 nr=vec3(ro(.38)*n0.xy,n0.z);float tt=-dot(nr,rN)/dot(s3,rN);if(tt>0.){float rh=length(nr+s3*tt),x=(rh-1.30)/1.05;df*=1.-.80*smoothstep(-.015,.05,x)*smoothstep(1.02,.93,x)*(.55+.45*smoothstep(.0,.03,abs(x-.62)-.012))*(.55+.45*fbm(vec3(rh*20.,1.,1.)));}
      // потемнение к краю, красная полоса заката, голубая кромка воздуха только на дневной стороне
      float ld=mix(.42,1.,pow(n0.z,.55)),tw=exp(-pow((mu0-.03)/.13,2.)),day=smoothstep(-.16,.35,mu0),rim=pow(1.-n0.z,3.2);vec3 at=mix(uZen*1.6+uHor*.5,uHor+vec3(.10,.16,.26),.5);
      o=k*sc*df*ld*2.1+k*vec3(1.15,.55,.30)*tw*.20+at*rim*day*1.35+at*pow(1.-n0.z,1.4)*day*.16;
      // ночная сторона: отсвет колец и тонкий ободок
      o+=k*mix(pal(.3),vec3(.8),.5)*.055*(1.-day)*smoothstep(-.9,.4,-nr.y+.3)+at*rim*.07*(1.-day);al=smoothstep(1.012,.992,d);}
    vec2 g=ro(.38)*q;g.y*=3.3;float rr=length(g);if(rr>1.30&&rr<2.35&&!(d<1.&&(ro(.38)*q).y>0.)){float x=(rr-1.30)/1.05;float gr=.55+.45*fbm(vec3(rr*46.,1.,1.));gr*=.7+.3*smoothstep(.3,.6,fbm(vec3(rr*9.,4.,2.)));float gap=smoothstep(.0,.02,abs(x-.62)-.012),ed=smoothstep(0.,.05,x)*smoothstep(1.,.95,x)*gap;float sp=spc(x,0.);vec3 p3=vec3(g.x,g.y*.303,-g.y*.953);float ps=dot(p3,s3),pl=length(p3-s3*ps),pn=.02+.05*max(-ps,0.);
      // тень планеты на кольцах с полутенью и тёплой каймой, за тенью лёд светится на просвет
      float sh=mix(1.,smoothstep(1.-pn,1.+pn,pl),smoothstep(.05,-.10,ps)),wr=sh*(1.-sh)*4.*smoothstep(.0,-.3,ps),ph=pow(max(dot(normalize(p3),s3)*.5+.5,0.),2.);vec3 b=mix(pal(x*.8),vec3(.86,.82,.76),.42)*gr*ed;
      vec3 k=b*sc*(sh*(.62+.75*ph)+.035)+b*vec3(1.2,.5,.25)*wr*.22+b*.05*smoothstep(1.9,1.3,rr);float a2=(.22+.55*gr)*ed;k=k*mix(.75,1.15,lum(uSunC))+pal(x*.8)*sp*sp*1.5*gr*uGl*gap*(.35+.65*sh);o=o*(1.-a2)*step(d,1.02)+k*.92;al=max(al,a2*.92);}
    // днём планета видна сквозь воздух: светлое поверх неба, теневая сторона тонет в голубом
    if(al>0.)o=mix(air(r)*.96+o*.62,o,uNight);float hz=smoothstep(-.01,.22,r.y);o=mix(air(r),o,mix(.35,1.,hz));float gl=dot(q/max(d,.01),normalize(sL.xy))*.5+.5;c=mix(c,o,al)+(uHor*.6+uZen)*(exp(-max(d-1.,0.)*24.)*.55+exp(-max(d-1.,0.)*4.)*.12)*gl*gl*step(1.,d)*(1.-al*.7);}
  float sd=acos(clamp(mu,-1.,1.));c+=uSunC*(smoothstep(.022,.0195,sd)*mix(9.,2.4,uNight)+exp(-sd*22.)*.35);
  // облака в два слоя, подсвечены снизу
  if(hq>.5&&r.y>.005){vec2 q=r.xz/(r.y+.16);float a=fbm(vec3(q*.85+uT*.006,1.+uT*.004)),b=fbm(vec3(q*2.3-uT*.004,3.)),k=a*.68+b*.38,cv=smoothstep(.50,.80,k);float lt=clamp((fbm(vec3(q*.85+uT*.006+uSun.xz*.22,1.+uT*.004))-a)*-2.2+.45,0.,1.);vec3 cc=mix(uZen*1.2+uHor*.18,uHor*1.15+uSunC*(.22+.5*pow(max(mu,0.),6.)),lt);c=mix(c,cc,cv*.80*smoothstep(.01,.16,y)*mix(1.,.7,uNight));}
  // сияние: занавес, который дрожит от верхних частот
  if(uNight>.1&&r.y>.04){float s=0.;for(int i=0;i<2;i++){float hgt=1.1+float(i)*.5;vec2 q=r.xz/(r.y+.08)*hgt;float w=fbm(vec3(q*.42+float(i)*3.,uT*.02)),l=abs(fract(w*3.2+q.x*.08)-.5);s+=smoothstep(.16,.0,l)*(.5+.5*fbm(vec3(q.x*7.,q.y*7.,uT*.35)))*smoothstep(.10,.32,r.y)*smoothstep(.95,.35,r.y);}c+=mix(uPal[2],uPal[3],smoothstep(.1,.7,r.y))*s*(.05+.36*uHi+.16*uE)*uNight*uGl;}
  return c+halo(r,900.);}
`;
