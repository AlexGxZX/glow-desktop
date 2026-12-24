// Мир за окном машины: дорога, город, горы, трасса, космос. Всё едет в вершинном шейдере, геометрия стоит на месте.
import * as THREE from './lib/three.module.js';
import { tick } from './slice.js';
import { prism, rrect, circle, poly, lathe } from './geo.js';
import { cityAtlas } from './artcar.js';
export const ROUTE = 39000, RANGE = 7800, BACK = 900, LAMP = 390;
const V = (...a) => new THREE.Vector3(...a), u = v => ({ value: v });
export const X = { uDist: u(0), uLane: u(54), uBend: u(new THREE.Vector2()), uBio: u(-1), uT: u(0), uTop: u(V()), uHor: u(V()), uSunC: u(V()), uAmbC: u(V()), uSun: u(V(0, 1, 0)), uN: u(0), uFog: u(.00022), uWet: u(0), uSnow: u(0), uCloud: u(.4), uAcc: u(V(1, 1, 1)), uHead: u(1), uSpace: u(0), uAtlas: u(null), uBeat: u(0) };

const COMMON = /* glsl */`
uniform float uDist,uLane,uBio,uT,uN,uFog,uWet,uSnow,uCloud,uHead,uSpace,uBeat; uniform vec2 uBend; uniform vec3 uTop,uHor,uSunC,uAmbC,uSun,uAcc; uniform sampler2D uAtlas;
float h1(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float s=0.,k=.5;for(int i=0;i<5;i++){s+=n2(p)*k;p=mat2(1.6,1.2,-1.2,1.6)*p+7.;k*=.5;}return s;}
// вес места: 0 город, 1 трасса, 2 горы, 3 космос
float bw(float b,float D){ if(uBio>-.5)return step(abs(uBio-b),.5); D=mod(D,${ROUTE}.); float s=700.;
  float c=smoothstep(12000.+s,12000.,D)+smoothstep(${ROUTE}.-s,${ROUTE}.,D), m=smoothstep(21000.,21000.+s*2.,D)*smoothstep(33000.+s,33000.-s,D);
  return b<.5?c:b<1.5?max(0.,1.-c-m):b<2.5?m:0.; }
float hgt(float x,float D){ float a=abs(x),m=bw(2.,D),w=bw(1.,D),h=0.;
  if(m>.001){ float f=fb(vec2(x,D)*.0016+3.),r=1.-abs(fb(vec2(x,D)*.0009+9.)*2.-1.); float R=smoothstep(118.,900.,x)*(120.+1500.*f*r)+smoothstep(105.,230.,x)*(40.+60.*n2(vec2(x,D)*.02)); float L=-smoothstep(112.,330.,-x)*160.+smoothstep(700.,2600.,-x)*(300.+2100.*f*r); h+=m*(x>0.?R:L); }
  if(w>.001) h+=w*smoothstep(200.,1500.,a)*(fb(vec2(x,D)*.001)*260.-40.); return h-.5*smoothstep(94.,110.,a); }
vec3 skyB(vec3 d){ float y=max(d.y,0.); vec3 c=mix(uHor,uTop,pow(y,.42)); float s=max(dot(d,uSun),0.); c+=uSunC*(pow(s,6.)*.10+pow(s,60.)*.22)*(1.-uCloud*.75); return c; }
`;
const VERT = COMMON + /* glsl */`
varying vec3 vP,vN,vL; varying vec4 vI; varying float vD,vPart; varying vec2 vUv;
#ifdef USE_INSTANCING
attribute vec4 iD;
#endif
#ifdef PART
attribute float part;
#endif
void main(){ vec3 p=position,n=normal; float D; vI=vec4(0.); vUv=uv; vPart=0.; vL=position;
  #ifdef PART
    vPart=part;
  #endif
  #ifdef USE_INSTANCING
    vec4 o=instanceMatrix*vec4(p,1.); vec3 sc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)); n=normalize(mat3(instanceMatrix)*(n/(sc*sc))); vL=position*sc; vI=iD; float oz=instanceMatrix[3].z,lz=o.z-oz,s=oz;
    #ifndef DIRECT
      s=mod(oz+uDist,${RANGE}.)-${RANGE - BACK}.;
    #endif
    D=uDist-s; p=vec3(o.x,o.y,s+lz);
    #ifndef DIRECT
      vI.y=fract(iD.y+floor(D/${RANGE}.+.0001)*.37); p.y+=hgt(instanceMatrix[3].x,D); if(bw(iD.x,D)<.5)p=vec3(0.,-9e4,9e4);
    #else
      if(bw(3.,D)>.5)p=vec3(0.,-9e4,9e4);
    #endif
    D=uDist-p.z;
  #else
    p.z+=mod(uDist,GRID); D=uDist-p.z;
    #ifdef GROUND
      p.y=hgt(p.x,D); float e=30.; n=normalize(vec3(hgt(p.x-e,D)-hgt(p.x+e,D),2.*e,-(hgt(p.x,D-e)-hgt(p.x,D+e))));
    #endif
  #endif
  vD=D; vN=n; vP=p; p.x+=uBend.x*p.z*p.z-uLane; p.y+=uBend.y*p.z*p.z-3.-uSpace*19.; vec4 w=vec4(p,1.); vP=vec3(vP.x,vP.y,p.z); vL=mix(vL,vL,1.); gl_Position=projectionMatrix*viewMatrix*w; }`;
const FRAG = COMMON + /* glsl */`
varying vec3 vP,vN,vL; varying vec4 vI; varying float vD,vPart; varying vec2 vUv;
float bx(float x,float c,float w,float a){return smoothstep(w+a,w-a,abs(x-c));}
void main(){ vec3 N=normalize(vN),alb=vec3(.4),em=vec3(0.); float X=vP.x,Z=vP.z,D=vD,gl=0.,spc=bw(3.,D); vec3 vw=normalize(vec3(X-uLane,vP.y-14.,Z)); float dist=length(vec3(X-uLane,vP.y-14.,Z));
  float ax=fwidth(X)+1e-3,az=fwidth(D)+1e-3; float cw=bw(0.,D),mw=bw(2.,D);
  #ifdef ROAD
    if(spc>.5){ // космос: полотна нет, только светящиеся линии; слева лесенка, справа две полосы
      float w=1.7,e=bx(abs(X),94.,w,ax)+bx(X,-70.,w*.8,ax)+bx(X,84.,w*.8,ax); float q=mod(D+(X+94.)*.55,170.)-85.; e+=bx(q,0.,2.6,az)*step(-94.,X)*step(X,-70.); e=clamp(e,0.,1.); float hz=exp(-dist*.0009); vec3 yl=vec3(1.,.80,.26); float gw=exp(-abs(abs(X)-88.)*.16)*.05; float bl=bx(X,18.,2.2,ax)*bx(mod(D,1700.),60.,13.,az);
      em=yl*(e*(1.05+uBeat*.9)+gw*hz)+vec3(.12,.42,1.)*bl*1.2; alb=vec3(0.); if(max(e,bl)+gw*2.<.02||abs(X)>97.)discard; float al=max(e,bl); if(al<.5&&h2(gl_FragCoord.xy+fract(uT)*61.)>al+gw*3.)discard; }
    else { float g=n2(vec2(X,D)*1.7),g2=fb(vec2(X*.05,D*.008)); alb=mix(vec3(.050,.050,.053),vec3(.092,.089,.085),g2)*(.75+.5*mix(.5,g,smoothstep(1.2,.2,ax)));
      alb*=1.-.22*(bx(abs(abs(X)-54.),8.,4.,2.)+bx(abs(abs(X)-18.),8.,4.,2.)); float crk=smoothstep(.02,.004,abs(fb(vec2(X*.03,D*.02)+20.)-.5))*smoothstep(.6,.1,ax); alb*=1.-.45*crk;
      float wr=.55+.45*n2(vec2(X,D)*.8); float ln=bx(abs(X),1.8,.65,ax)+bx(abs(X),71.5,.75,ax)+bx(abs(X),36.,.65,ax)*bx(mod(D,130.),30.,30.,az); float zeb=cw*step(mod(D,3900.),1e9)*bx(mod(D,3900.),500.,20.,az)*bx(mod(X+6.,12.),6.,3.,ax)*step(abs(X),71.); alb=mix(alb,vec3(.72,.71,.68),clamp(ln+zeb,0.,1.)*wr*.9);
      alb=mix(alb,vec3(.20,.17,.13)*(.7+.6*g),smoothstep(84.,96.,abs(X)+8.*fb(vec2(D*.03,X*.02)))*(1.-cw)); float pud=smoothstep(.45,.62,fb(vec2(X*.02,D*.006)+4.)); gl=uWet*(.35+.65*pud); alb*=1.-.45*uWet; alb=mix(alb,vec3(.78,.8,.85),uSnow*smoothstep(.35,.7,fb(vec2(X*.08,D*.01))+.35*bx(abs(abs(X)-36.),0.,9.,6.)+.6*smoothstep(72.,90.,abs(X)))*.85); if(!gl_FrontFacing)discard; }
  #endif
  #ifdef GROUND
    if(spc>.5)discard; { float a=abs(X); vec2 gq=vec2(X+vP.y*.9,D); float f=fb(gq*.012),g=n2(gq*.5)*.5+n2(gq*1.7)*.5,tf=fb(gq*.11); vec3 st=mix(vec3(.30,.24,.16),vec3(.20,.21,.09),smoothstep(.35,.65,f)); vec3 rk=mix(vec3(.24,.20,.17),vec3(.40,.34,.28),fb(vec2(X*.02,vP.y*.05+D*.01))); float sl=1.-N.y; vec3 mt=mix(mix(vec3(.16,.19,.08),vec3(.30,.25,.15),f),rk,smoothstep(.18,.45,sl)); mt=mix(mt,vec3(.86,.88,.93),smoothstep(620.,900.,vP.y+220.*f)*smoothstep(.75,.35,sl));
      vec3 cy=a<150.?mix(vec3(.34,.33,.31),vec3(.27,.26,.25),step(.93,fract(D/12.))+step(.93,fract(X/12.))):mix(vec3(.13,.17,.07),vec3(.24,.21,.15),f); if(a<101.)cy=vec3(.42,.41,.39)*(step(.5,fract(D/40.))*.25+.8);
      alb=mix(mix(st,mt,mw),cy,cw)*(.62+.76*mix(.5,g,smoothstep(3.,.4,ax)))*(1.-.45*smoothstep(.50,.66,tf)*step(100.,a)*smoothstep(5.,1.,ax)); alb=mix(alb,vec3(.80,.82,.88),uSnow*smoothstep(.75,.45,sl)*.92); alb*=1.-.3*uWet; }
  #endif
  #ifdef BUILD
    { float s=vI.y; vec3 b=s<.22?vec3(.62,.54,.42):s<.42?vec3(.55,.52,.48):s<.6?vec3(.66,.60,.52):s<.78?vec3(.45,.36,.30):vec3(.50,.55,.58); alb=b*(.85+.25*fb(vL.xy*.02+s*9.)); float sx=abs(N.x)>.5?vL.z:vL.x,y=vL.y; vec2 c=vec2(sx/24.,(y-38.)/30.),f=fract(c),i=floor(c); float aa=fwidth(c.x)+fwidth(c.y); float w=smoothstep(.22-aa,.22+aa,f.x)*smoothstep(.80+aa,.80-aa,f.x)*smoothstep(.26-aa,.26+aa,f.y)*smoothstep(.82+aa,.82-aa,f.y)*step(38.,y)*step(abs(N.y),.5); w=mix(w,.32*step(38.,y)*step(abs(N.y),.5),smoothstep(.35,.9,aa));
      float r=h2(i+s*91.+N.xz*7.); alb*=1.-.25*smoothstep(.94,.97,fract(c.y))*step(38.,y); if(s>.22&&s<.6){ vec2 o=abs(fract(c*vec2(1.,1.)+.5)-.5); alb=mix(alb,vec3(.14,.42,.52),step(o.x+o.y,.12)*.8*step(38.,y)); } vec3 gls=mix(vec3(.03,.04,.05),skyB(reflect(vw,N))*.55,.6); alb=mix(alb,vec3(.03),w); em+=w*gls*(1.-uN*.6); float on=step(1.-.46*uN,r)*uN; em+=w*on*mix(vec3(1.,.62,.28),vec3(.72,.85,1.),step(.75,h1(r*77.)))*(.35+.9*h1(r*31.));
      if(y<34.&&abs(N.y)<.5){ float sh=step(4.,y)*step(y,20.)*smoothstep(.04,.06,fract(sx/48.))*smoothstep(.96,.94,fract(sx/48.)); alb=mix(alb,vec3(.05,.06,.07),sh); float gd=n2(vec2(sx*.9,y*.7+s*40.)); em+=sh*mix(vec3(1.,.72,.42),vec3(.75,.88,1.),step(.7,h1(floor(sx/48.)+s*50.)))*(.04+.42*uN)*(.25+1.1*gd*gd); float k=floor(sx/48.); vec2 q=vec2(fract(sx/48.),(y-22.)/10.); if(q.y>0.&&q.y<1.&&q.x>.06&&q.x<.94&&h1(k+s*17.)>.25){ float id=floor(h1(k*3.1+s*29.)*12.); if(abs(N.x)>.5?N.x>0.:N.z<0.)q.x=1.-q.x; vec2 tuv=vec2((mod(id,2.)+q.x)/2.,1.-(floor(id/2.)+1.-q.y)/8.); vec4 t=texture2D(uAtlas,tuv); alb=t.rgb; em+=t.rgb*t.rgb*uN*2.2; } } if(N.y>.5)alb=mix(vec3(.2),vec3(.8),uSnow); }
  #endif
  #ifdef TREE
    { float l=n2(vL.xy*.9+vI.y*40.)*.5+n2(vL.zy*2.3)*.5; if(vPart>.5){ float ed=1.-abs(dot(N,-vw)); if(l<smoothstep(.45,1.,ed)*.62)discard; alb=mix(vec3(.05,.10,.022),vec3(.17,.23,.05),l)*(.7+.6*vI.y); alb=mix(alb,vec3(.36,.20,.05),step(.86,vI.y)*.7); N=normalize(N+vec3(l-.5)*1.3); alb*=.55+.6*smoothstep(-.6,.8,N.y); alb=mix(alb,vec3(.8,.83,.9),uSnow*smoothstep(.1,.7,N.y)); } else { alb=vec3(.17,.12,.08)*(.6+.8*l); if(vI.x<.5&&vL.y<13.)alb=vec3(.72,.72,.68); } }
  #endif
  #ifdef CAR
    { vec3 pc=vI.xyz; float P=vPart; if(P<.5){ alb=pc*.9; float fr=pow(1.-max(dot(-vw,N),0.),4.); em+=skyB(reflect(vw,N))*(.05+.55*fr)*(1.-uN*.5); } else if(P<1.5){ alb=vec3(.012); em+=skyB(reflect(vw,N))*.28; } else if(P<2.5)alb=vec3(.02); else if(P<3.5){ alb=vec3(.7); em+=vec3(1.,.93,.8)*(vI.w>0.?0.:mix(.7,16.,uN)); } else if(P<4.5){ alb=vec3(.3,.01,.01); em+=vec3(1.,.03,.015)*mix(.12,2.4,uN); } else alb=vec3(.5); if(vP.y<1.2&&P<.5)alb*=.5; }
  #endif
  #ifdef PROP
    { float P=vPart; if(P<.5)alb=vec3(.33,.34,.35); else if(P<1.5){ alb=vec3(.7); em+=vec3(1.,.74,.42)*uN*22.; } else if(P<2.5){ vec2 q=vUv; float id=12.+floor(vI.y*3.99); vec4 t=texture2D(uAtlas,vec2((mod(id,2.)+q.x)/2.,1.-(floor(id/2.)+1.-q.y)/8.)); alb=t.rgb; em+=t.rgb*(.03+.25*uHead*uN*smoothstep(-1400.,-150.,Z)); } else if(P<3.5)alb=vec3(.62,.60,.55); else if(P<4.5){ float k=vL.y*.6+atan(vL.x,vL.z)*3.; alb=mix(vec3(.05,.33,.42),vec3(.10,.50,.58),step(.5,fract(k))); em+=alb*uN*.35; } else if(P<5.5){ alb=vec3(.0); em=vec3(1.,.78,.16)*(1.6+uBeat*2.); } else if(P<6.5)alb=mix(vec3(.75,.1,.07),vec3(.8),step(.5,fract(vL.x/14.)));
      else if(P<7.5){ vec3 q=normalize(vL); float t=fb(q.xy*3.1+vI.y*31.+q.z*2.),k=fb(q.yz*6.+vI.y*9.),cr=smoothstep(.56,.64,n2(q.xy*5.+vI.y*17.)); float ed=max(dot(N,-vw),0.); vec3 b=mix(vec3(.50,.045,.035),vec3(.98,.22,.12),smoothstep(.25,.75,t)); b=mix(b,vec3(.62,.07,.05),cr*.7); b*=.80+.45*k; alb=vec3(0.); em=b*(.42+.75*smoothstep(0.,.55,ed))*(1.+uBeat*.35); em+=vec3(1.,.30,.16)*pow(1.-ed,3.)*.30; }
      else { alb=vec3(0.); em=vec3(1.,.27,.16)*(1.0+uBeat*.6); } }
  #endif
  vec3 am=mix(uHor,uTop,.5+.5*N.y)*.75+uAmbC*.6; vec3 li=am*(.55+.45*N.y)+uSunC*max(dot(N,uSun),0.)*(1.-uCloud*.8);
  { // фонари вдоль дороги и свои фары
    float lz=mod(D+${LAMP / 2}.,${LAMP}.)-${LAMP / 2}.; vec3 a=vec3(sign(X)*78.-X,92.-vP.y,lz); float r2=dot(a,a); li+=uN*(cw+bw(1.,D)*step(1e9,D))*vec3(1.,.66,.34)*max(dot(N,a/sqrt(r2)),0.)*15000./(r2+1500.);
    float hz=-Z; vec2 q=vec2((X-uLane)/(hz*.26+16.),(vP.y-6.)/(hz*.05+10.)); float b=exp(-dot(q,q))*smoothstep(18.,90.,hz)*(1./(1.+hz*hz*3.2e-6)); li+=uN*uHead*vec3(1.,.93,.82)*b*4.2*max(.25,dot(N,normalize(vec3(uLane-X,14.-vP.y,hz)))*1.6); }
  if(spc>.5)li=vec3(.05); vec3 c=alb*li+em;
  if(gl>0.){ vec3 r=reflect(vw,normalize(vec3((n2(vec2(X,D)*.35)-.5)*.10,1.,(n2(vec2(X,D)*.35+9.)-.5)*.10))); float fr=.03+.97*pow(1.-max(-vw.y,0.),5.); vec3 rc=skyB(r); float lz=mod(D+${LAMP / 2}.,${LAMP}.)-${LAMP / 2}.; rc+=uN*cw*vec3(1.,.66,.34)*exp(-pow((abs(X)-66.)/9.,2.))*exp(-lz*lz/9000.)*2.2; c=mix(c,rc,fr*gl); }
  float fo=1.-exp(-pow(dist*uFog,1.35)); if(spc<.5)c=mix(c,skyB(normalize(vec3(vw.x,.035,vw.z))),fo); else c*=exp(-dist*.00022);
  gl_FragColor=vec4(c,1.); }`;
const SKY = COMMON + /* glsl */`varying vec3 vR; uniform float uEnv;
vec3 stars(vec3 d,float k){ vec3 c=vec3(0.); for(int l=0;l<2;l++){ float S=l==0?90.:190.; vec3 a=abs(d); vec2 q=a.x>a.y&&a.x>a.z?d.yz/a.x:a.y>a.z?d.xz/a.y:d.xy/a.z; q=q*S+float(l)*31.; vec2 i=floor(q),f=fract(q)-.5; float h=h2(i+dot(sign(d),vec3(3.,7.,11.))); vec2 o=(vec2(h1(h*91.),h1(h*37.))-.5)*.6; float r=length(f-o); c+=step(.86,h)*smoothstep(.10,.0,r)*mix(vec3(1.,.8,.6),vec3(.7,.85,1.),h1(h*13.))*pow(h1(h*57.),3.)*2.4*k; } return c; }
void main(){ vec3 d=normalize(vR); vec3 c;
  if(uSpace>.5){ c=mix(vec3(.007,.008,.014),vec3(.010,.013,.022),smoothstep(-.4,.7,d.y)); c+=stars(d,2.);
    // галактика во весь горизонт: вытянутое белое ядро, синие пылевые рукава, как рисованный фон
    vec3 a=normalize(vec3(.05,.235,-1.)),ux=normalize(cross(a,vec3(0.,1.,0.))),uy=cross(ux,a); float dz=dot(d,a);
    if(dz>.05){ vec2 g=vec2(dot(d,ux),dot(d,uy))/dz; g=mat2(.868,-.496,.496,.868)*g; vec2 e=vec2(g.x*1.05,g.y*4.3-.12*g.x*g.x); float r=length(e),an=atan(e.y,e.x);
      float str=fb(vec2(g.x*3.2,g.y*17.)+fb(g*5.)*1.7),fine=fb(vec2(g.x*13.,g.y*46.)+3.),sp=.5+.5*cos(an*2.-log(r+.05)*4.6-.6);
      float halo=exp(-r*r*4.6)*(.10+1.1*str*str),arm=exp(-r*2.9)*smoothstep(.12,.5,r)*(sp*.8+.35)*(.35+1.3*str)*(.6+.8*fine),core=exp(-pow(length(e*vec2(1.,1.25)),1.55)*8.5);
      float dust=smoothstep(.50,.72,fb(vec2(g.x*5.+2.,g.y*24.)+1.4*str))*smoothstep(.05,.30,r); vec3 gc=vec3(.030,.075,.30)*halo*1.5+vec3(.10,.20,.62)*arm*1.35+mix(vec3(.42,.55,.98),vec3(.95,.95,1.),smoothstep(.30,.85,core))*core*(.72+.4*str); c+=gc*(1.-.55*dust)*.92;
      c+=stars(d*1.9,1.6)*exp(-r*1.6)*(.5+str); }
    c+=stars(d,2.6)*vec3(1.,1.,.9); { vec3 a2=abs(d); vec2 q=a2.x>a2.y&&a2.x>a2.z?d.yz/a2.x:a2.y>a2.z?d.xz/a2.y:d.xy/a2.z; q*=34.; vec2 i=floor(q),f=fract(q)-.5; float h=h2(i+dot(sign(d),vec3(3.,7.,11.))); vec2 o=(vec2(h1(h*91.),h1(h*37.))-.5)*.8; float rr=length(f-o); c+=step(.70,h)*(smoothstep(.055,.02,rr)*1.1+exp(-rr*26.)*.35)*mix(vec3(.95,1.,.86),vec3(.75,.88,1.),h1(h*13.))*(.35+.65*h1(h*57.)); } c+=vec3(.018,.021,.007)*exp(-abs(d.y+.05)*7.)*smoothstep(.9,.2,abs(d.x)); }
  else { c=skyB(d); float s=dot(d,uSun); float hz=smoothstep(-.02,.06,d.y); c+=uSunC*smoothstep(.99955,.99985,s)*14.*(1.-uCloud)*hz*(1.-uN); c+=stars(d,uN*(1.-uCloud))*hz;
    { vec3 m=normalize(vec3(.42,.46,-1.)); float r=acos(clamp(dot(d,m),-1.,1.))/.021; if(r<1.)c+=vec3(.95,.93,.85)*(.55+.5*fb(d.xy*90.))*1.5*uN*(1.-uCloud); c+=vec3(.4,.5,.7)*exp(-r*.35)*.10*uN; }
    if(d.y>.0){ vec2 q=d.xz/(d.y+.12)*1.15+vec2(uT*.004,-uDist*.00004); float f=fb(q)*.65+fb(q*2.7+3.)*.35; float cl=smoothstep(.62-uCloud*.42,.86-uCloud*.30,f)*smoothstep(.0,.16,d.y); float lit=clamp((f-fb(q+uSun.xz*.12)*.95)*2.2+.55,0.,1.); vec3 cc=mix(mix(uTop,uHor,.45)*.7,uHor*.55+uSunC*.42+uAmbC*.35,lit*(1.-uCloud*.45)); c=mix(c,cc,cl*.93); }
    { float a=atan(d.x,-d.z); float r=.035+.10*(1.-abs(fb(vec2(a*2.6+4.,2.))*2.-1.))+.05*fb(vec2(a*9.,5.)); float e=smoothstep(r+.0015,r-.0015,d.y); if(e>0.&&uEnv<.5){ float sn=smoothstep(.5,.75,d.y/r+.3*(fb(vec2(a*40.,d.y*90.))-.5)); vec3 mc=mix(vec3(.12,.15,.19),vec3(.65,.70,.78),sn)*(uAmbC+uSunC*.22*(.4+fb(vec2(a*30.+d.y*60.,d.y*30.)))); c=mix(c,mix(mc,skyB(normalize(vec3(d.x,.03,d.z))),.55+uCloud*.4),e); } }
    if(d.y<0.)c=mix(c,skyB(normalize(vec3(d.x,.03,d.z)))*.8,smoothstep(0.,-.02,d.y)); }
  if(uEnv>.5){ // отражения салона: небо видно только в окна, вокруг тёмный салон
    float fr=smoothstep(-.02,.10,d.y)*smoothstep(.62,.46,d.y)*(1.-.85*smoothstep(.10,.0,abs(abs(atan(d.x,-d.z))-.95)))*smoothstep(.5,-.2,d.z); c=mix(uAmbC*.42+vec3(.006),min(c,vec3(9.)),fr); }
  gl_FragColor=vec4(c,1.); }`;

const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
// склейка с номером детали на вершину
function parts(list) { let n = 0, m = 0; for (const [g] of list) { n += g.attributes.position.count; m += g.index ? g.index.count : g.attributes.position.count; } const P = new Float32Array(n * 3), N = new Float32Array(n * 3), T = new Float32Array(n * 2), K = new Float32Array(n), I = new Uint32Array(m); let o = 0, q = 0; const nm = new THREE.Matrix3(), v = V();
  for (const [g, k, mx] of list) { const M = mx || new THREE.Matrix4(); nm.getNormalMatrix(M); const c = g.attributes.position.count; for (let i = 0; i < c; i++) { v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(M).toArray(P, (o + i) * 3); v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize().toArray(N, (o + i) * 3); if (g.attributes.uv) { T[(o + i) * 2] = g.attributes.uv.getX(i); T[(o + i) * 2 + 1] = g.attributes.uv.getY(i); } K[o + i] = k; } if (g.index) for (let i = 0; i < g.index.count; i++) I[q++] = o + g.index.getX(i); else for (let i = 0; i < c; i++) I[q++] = o + i; o += c; }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.BufferAttribute(N, 3)); r.setAttribute('uv', new THREE.BufferAttribute(T, 2)); r.setAttribute('part', new THREE.BufferAttribute(K, 1)); r.setIndex(new THREE.BufferAttribute(I, 1)); return r; }
const tr = (x, y, z, sx = 1, sy = sx, sz = sx, ry = 0) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), V(sx, sy, sz));

// Машины потока: седан и микроавтобус
function carGeo(van) {
  const side = (pts, w, r) => { const p = poly(pts.map(q => [q[0], q[1], q[2] ?? .8]), 5); return prism(p, [[-r, -w / 2], [0, -w / 2 + r, r * .9], [0, w / 2 - r, r * .9], [-r, w / 2]], { bottom: true, arc: 4 }).rotateZ(Math.PI / 2).rotateX(Math.PI); }; // контур: x профиля → высота, z → длина
  const L = [], sh = van ? { b: [[2.4, -17], [7.6, -17.4, 1], [9.4, -15.6, .8], [9.6, 16.8, .8], [2.4, 17]], g: [[9.2, -15.4], [17.4, -9.5, 1.8], [18, -3, 2], [18, 15.6, 1.6], [9.2, 16.6]], w: 14.4 } : { b: [[2.2, -21.5], [5.6, -22, 1.2], [8.2, -19, 2], [9.4, -9, 2], [9.9, 9, 2], [9.7, 20.4, 1.4], [6, 21.8, 1.2], [2.2, 21.4]], g: [[9, -10.4], [14.2, -2.4, 3], [14.5, 4.5, 3], [13.4, 9, 2.4], [9.6, 16.4]], w: 17 };
  const map = a => a.map(q => [-q[0], q[1], q[2]]); L.push([side(map(sh.b), sh.w, 1.1), 0], [side(map(sh.g), sh.w - 1.8, 1.5), 1]);
  const roof = van ? [[-18.15, -4], [-18.15, 14.8], [-17.6, 15.2], [-17.6, -4.4]] : [[-14.75, -1.8], [-14.8, 4.6], [-14.1, 8.2], [-13.9, 7.8], [-14.2, -2]]; L.push([side(roof.map(q => [q[0], q[1], .1]), sh.w - 3, .4), 0]);
  const zf = van ? -17.3 : -21.4, zr = van ? 16.8 : 21.2, box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  for (const s of [-1, 1]) { L.push([new THREE.SphereGeometry(1, 14, 10), 3, tr(s * (sh.w / 2 - 2.6), van ? 6.6 : 6.6, zf + .8, 1.9, 1.0, 1.1)], [box(2.6, van ? 3 : 1.7, .8), 4, tr(s * (sh.w / 2 - 1.9), van ? 7 : 7.8, zr - .05)]); for (const z of van ? [-11.5, 11] : [-13.2, 13]) { const w = new THREE.CylinderGeometry(van ? 2.6 : 3.05, van ? 2.6 : 3.05, 1.9, 24).rotateZ(Math.PI / 2); L.push([w, 2, tr(s * (sh.w / 2 - .75), van ? 2.6 : 3.05, z)], [new THREE.CylinderGeometry(1.9, 1.9, .3, 20).rotateZ(Math.PI / 2), 5, tr(s * (sh.w / 2 + .22), van ? 2.6 : 3.05, z)]); } L.push([box(1.2, 1.3, 1.7), 0, tr(s * (sh.w / 2 + .4), 10.4, van ? -11.5 : -6.2)]);
    for (const z of van ? [-4, 6] : [-1.2, 6.2]) L.push([box(.35, van ? 7.6 : 4.4, .8), 0, tr(s * (sh.w / 2 - 1.0), van ? 13.4 : 11.8, z)]); }
  L.push([box(sh.w - 5, 1.6, .5), 2, tr(0, 5.0, zf + .1)], [box(5.4, 1.2, .3), 5, tr(0, van ? 4.4 : 5.4, zr + .35)]);
  return parts(L);
}
function crown(kind) { const L = [], r = seeded(kind + 5), blob = (x, y, z, s, sy = s) => { const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position; const vv = V(); for (let i = 0; i < p.count; i++) { vv.fromBufferAttribute(p, i); const k = 1 + .16 * Math.sin(vv.x * 5 + y) * Math.sin(vv.y * 6 + x) + .10 * Math.sin(vv.z * 11 + s); p.setXYZ(i, vv.x * k, vv.y * k, vv.z * k); } g.computeVertexNormals(); { const n = g.attributes.normal; for (let i = 0; i < p.count; i++) { vv.fromBufferAttribute(p, i).normalize(); n.setXYZ(i, vv.x, vv.y, vv.z); } } L.push([g, 1, tr(x, y, z, s, sy, s)]); };
  if (kind === 1) { L.push([new THREE.CylinderGeometry(1.6, 2.6, 40, 9), 0, tr(0, 20, 0)]); for (let i = 0; i < 7; i++) blob((r() - .5) * 5, 34 + i * 17, (r() - .5) * 5, 13 - i * 1.3, 17); }
  else { L.push([new THREE.CylinderGeometry(2.0, 3.0, 46, 10), 0, tr(0, 23, 0)]); for (let i = 0; i < 9; i++) { const a = i * 2.4, q = i ? 17 : 0; blob(Math.cos(a) * q, 58 + (r() - .3) * 26, Math.sin(a) * q, 17 + r() * 8); } } return parts(L); }

export async function buildRoad() {
  await tick(); const root = new THREE.Group(); X.uAtlas.value = cityAtlas(); const sm = (def, o = {}) => new THREE.ShaderMaterial({ uniforms: X, vertexShader: VERT, fragmentShader: FRAG, defines: { GRID: '100.', ...def }, ...o }), put = (g, m) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; root.add(o); return o; };
  await tick(); const grid = (xs, z0, z1, step) => { const nz = Math.round((z1 - z0) / step), P = [], N = [], T = [], I = []; for (let j = 0; j <= nz; j++) for (const x of xs) { P.push(x, 0, z0 + j * step); N.push(0, 1, 0); T.push(0, 0); } const w = xs.length; for (let j = 0; j < nz; j++) for (let i = 0; i < w - 1; i++) { const k = j * w + i; I.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); return g; };
  await tick(); put(grid([-98, -72, -36, 0, 36, 72, 98], -7900, 900, 50), sm({ ROAD: 1, GRID: '50.' })); const ex = []; await tick(); for (let i = 0; i <= 40; i++) ex.push(97.5 + 6000 * (i / 40) ** 2.6 + i * 3); for (const s of [-1, 1]) put(grid(s > 0 ? ex : ex.map(x => -x).reverse(), -7900, 900, 100), sm({ GROUND: 1 }));
  await tick(); const inst = (g, m, list, par = root) => { const im = new THREE.InstancedMesh(g, m, list.length), a = new Float32Array(list.length * 4); list.forEach(([mx, d], i) => { im.setMatrixAt(i, mx); a.set(d, i * 4); }); g.setAttribute('iD', new THREE.InstancedBufferAttribute(a, 4)); im.frustumCulled = false; par.add(im); return im; };
  await tick(); const r = seeded(4242), L = [], T0 = [], T1 = [], PR = [], RL = [];
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
  await tick(); for (const s of [-1, 1]) { await tick(); let z = 0; while (z < RANGE - 260) { await tick(); const w = 180 + (r() * 9 | 0) * 24, d = 144 + (r() * 4 | 0) * 24, h = 38 + 30 * (r() < .2 ? 9 + (r() * 7 | 0) : 2 + (r() * 4 | 0)), x = s * (225 + d / 2 + r() * 60); await tick(); if (z % 1950 < 1500) L.push([tr(x, 0, z + w / 2, d, h, w), [0, r(), 0, 0]]); if (r() < .75) L.push([tr(s * (640 + r() * 700), 0, z + w / 2, 240, 38 + 30 * (4 + (r() * 12 | 0)), 216), [0, r(), 0, 0]]); await tick(); z += w + 24 + r() * 70; }
    await tick(); for (let q = 60; q < RANGE; q += 130 + r() * 40) T0.push([tr(s * (128 + r() * 10), 0, q, .95 + r() * .5, .9 + r() * .5, 1 + r() * .5, r() * 6), [0, r(), 0, 0]]);
    await tick(); for (let q = 20; q < RANGE; q += 62 + r() * 24) if (Math.sin(q * .0016 + s) > -.2) T1.push([tr(s * (165 + r() * 14), 0, q, .9 + r() * .45, .9 + r() * .55, 1, r() * 6), [1, r() * .85, 0, 0]]); await tick(); for (let q = 0; q < 70; q++) T0.push([tr(s * (300 + r() * 1700), 0, r() * RANGE, .8 + r() * .8), [1, r(), 0, 0]]); await tick(); for (let q = 0; q < 170; q++) T1.push([tr(s * (150 + r() ** 1.6 * 1300), -4, r() * RANGE, .6 + r() * .6, .45 + r() * .5, .8 + r() * .5, r() * 6), [2, r() * .8, 0, 0]]);
    await tick(); for (let q = LAMP / 2; q < RANGE; q += LAMP) PR.push([0, tr(s * 104, 0, q, s, 1, 1), [0, 0, 0, 0]]); await tick(); for (let q = 0; q < RANGE; q += 60) { await tick(); RL.push([tr(s * 101, 0, q, s, 1, 1), [2, 0, 0, 0]]); if (q % 1560 < 900) RL.push([tr(s * 101, 0, q, s, 1, 1), [1, 0, 0, 0]]); } }
  await tick(); inst(unit, sm({ BUILD: 1 }), L); await tick(); inst(crown(0), sm({ TREE: 1, PART: 1 }), T0); await tick(); inst(crown(1), sm({ TREE: 1, PART: 1 }), T1);
  await tick(); const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, n = 12) => new THREE.CylinderGeometry(a, b, h, n), pm = o => sm({ PROP: 1, PART: 1 }, o);
  await tick(); inst(parts([[cyl(.7, 1.3, 96), 0, tr(0, 48, 0)], [box(28, .8, .8), 0, tr(-13, 96, 0)], [box(9, 1.2, 3.4), 0, tr(-27, 96.3, 0)], [box(7.6, .5, 2.6), 1, tr(-27, 95.5, 0)], [cyl(2, 2.4, 8), 0, tr(0, 4, 0)]]), pm(), PR.map(q => [q[1].clone().multiply(new THREE.Matrix4()), q[2]]));
  await tick(); inst(parts([[box(1.1, 7.5, 1.6), 0, tr(0, 3.7, 0)], [box(.7, 1.1, 60.5), 0, tr(-.9, 6.6, 0)], [box(.4, 3, 60.5), 3, tr(-1.0, 5.4, 0)], [box(.7, 1.1, 60.5), 0, tr(-.9, 4.2, 0)]]), pm(), RL);
  await tick(); { // щиты над дорогой и указатели
    await tick(); const pl = new THREE.PlaneGeometry(100, 25), g = parts([[cyl(1.4, 1.8, 84), 0, tr(110, 42, 0)], [box(110, 1.6, 1.6), 0, tr(56, 80, -1.4)], [box(110, 1.6, 1.6), 0, tr(56, 70, -1.4)], [pl, 2, tr(54, 74, 0, .82, 1, 1)], [box(83, 26.4, .6), 0, tr(54, 74, -.5)]]), a = []; await tick(); for (const [b, z, s] of [[0, 1000, .1], [0, 4900, .3], [1, 2600, .55], [1, 6500, .8], [2, 3300, .8], [2, 7000, .55]]) a.push([tr(0, 0, z), [b, s, 0, 0]]); await tick(); inst(g, pm({ side: THREE.DoubleSide }), a); }
  await tick(); { // мечеть с бирюзовым куполом и минаретом; чайхана у обочины
    await tick(); const onion = (R, H) => new THREE.LatheGeometry(Array.from({ length: 25 }, (_, i) => { const t = i / 24; return new THREE.Vector2(Math.max(.02, R * Math.sqrt(Math.max(0, 1 - t * t)) * (1 + .10 * Math.sin(t * 4)) * (1 - .25 * t ** 6)), H * t); }), 48), dome = onion(35, 50), min = lathe([[11, 0], [8.4, 150], [11, 156], [11, 166], [7, 168], [7, 182], [8, 184], [0, 200]], { seg: 28 }); await tick(); inst(parts([[box(130, 78, 130), 3, tr(0, 39, 0)], [cyl(36, 36, 22, 40), 3, tr(0, 88, 0)], [dome, 4, tr(0, 98, 0)], [box(12, 96, 64), 3, tr(-68, 48, 0)], [box(2, 70, 36), 4, tr(-74.5, 35, 0)], [min, 3, tr(-74, 0, 92)], [onion(8.8, 20), 4, tr(-74, 184, 92)]]), pm(), [[tr(350, 0, 1700), [0, 0, 0, 0]], [tr(-380, 0, 5600, 1, 1, 1, Math.PI), [0, .3, 0, 0]]]);
    await tick(); const tea = [[box(70, 24, 90), 3, tr(18, 12, 0)], [box(120, 2, 104), 6, tr(-8, 27, 0)], [new THREE.PlaneGeometry(84, 12).rotateY(-Math.PI / 2), 2, tr(-18.5, 21, 0)]]; await tick(); for (const z of [-44, 0, 44]) tea.push([cyl(1, 1, 26), 0, tr(-62, 13, z)]); for (const z of [-26, 22]) tea.push([box(26, 4.5, 26), 3, tr(-42, 2.2, z)], [box(24, 1, 24), 4, tr(-42, 5, z)]); await tick(); inst(parts(tea), pm(), [[tr(196, 0, 900), [1, .1, 0, 0]], [tr(200, 0, 5200), [1, .3, 0, 0]], [tr(192, 0, 2400), [2, .3, 0, 0]]]); }
  await tick(); { // космос: два ряда красных планет уходят к горизонту, справа плывут чёрточки, слева столбики
    await tick(); const orb = [], post = [], dash = []; for (const x of [-1, 1]) for (let q = 0; q < RANGE; q += 487.5) orb.push([tr(x * 205, 128, q, 11.5, 11.5, 11.5, r() * 6), [3, r(), 0, 0]]); await tick(); for (let q = 0; q < RANGE; q += 340) post.push([tr(-94, 0, q), [3, 0, 0, 0]]); for (let q = 0; q < RANGE; q += 312) dash.push([tr(178 + r() * 26, 15 + r() * 3, q), [3, 0, 0, 0]]);
    await tick(); inst(parts([[new THREE.SphereGeometry(1, 40, 28), 7]]), pm(), orb); inst(parts([[box(1.5, 12, 1.5), 5, tr(0, 6, 0)]]), pm(), post); await tick(); inst(parts([[box(17, 1.5, 5), 8]]), pm(), dash); }
  // поток
  await tick(); const cols = [[.85, .85, .84], [.85, .85, .84], [.82, .83, .82], [.55, .56, .58], [.06, .06, .07], [.05, .10, .28], [.42, .04, .03], [.20, .22, .24]], TR = [], traffic = root.userData.traffic = []; await tick(); const mk = (g, n, van) => { const list = Array.from({ length: n }, (_, i) => [tr(0, 0, -500 * i), [...(van ? cols[i % 4] : cols[i % cols.length]), 0]]), im = inst(g, sm({ CAR: 1, PART: 1, DIRECT: 1 }), list); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < n; i++) TR.push({ im, i, van, on: i % 3 !== 2, z: -300 - 7000 * ((i * .618 + van * .3) % 1), v: 0, k: .8 + .35 * ((i * .37) % 1) }); };
  await tick(); mk(carGeo(false), 12, 0); mk(carGeo(true), 6, 1); const M4 = new THREE.Matrix4();
  // небо
  await tick(); const skm = new THREE.ShaderMaterial({ uniforms: { ...X, uEnv: u(0) }, vertexShader: 'varying vec3 vR;void main(){vR=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*100.,1.);gl_Position=p.xyww;}', fragmentShader: SKY, side: THREE.DoubleSide, depthWrite: false }), sky = put(new THREE.SphereGeometry(1, 32, 20), skm); await tick(); sky.renderOrder = -5;
  const envM = skm.clone(); envM.uniforms = { ...X, uEnv: u(1) }; envM.vertexShader = 'varying vec3 vR;void main(){vR=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}'; await tick(); const envS = new THREE.Scene(), eb = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), envM); await tick(); envS.add(eb);
  // осадки
  const NP = 2600, pg = new THREE.BufferGeometry(), pp = new Float32Array(NP * 12), pc = new Float32Array(NP * 8), pi = []; await tick(); for (let i = 0; i < NP; i++) { await tick(); const a = [r(), r(), r()]; for (let j = 0; j < 4; j++) { await tick(); pp.set(a, (i * 4 + j) * 3); pc.set([j & 1 ? 1 : -1, j >> 1 ? 1 : 0], (i * 4 + j) * 2); } await tick(); pi.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3); } await tick(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('uv', new THREE.BufferAttribute(pc, 2)); await tick(); pg.setIndex(pi);
  const rm = new THREE.ShaderMaterial({ uniforms: { ...X, uFall: u(0), uV: u(0), uKind: u(0) }, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: `uniform float uFall,uV,uKind,uDist;varying vec2 q;varying float a;void main(){ vec3 B=vec3(260.,130.,420.); float sn=uKind; vec3 p=position*B; float sp=mix(1.,.16,sn); p.y=B.y-mod(p.y+uFall*sp*(1.+.3*position.x),B.y)-10.; p.x=p.x-130.+sn*6.*sin(uFall*.02+position.z*40.); p.z=-mod(p.z-uDist,B.z)-15.; vec3 v=mix(vec3(0.,-9.,uV*.03),vec3(0.,-.01,uV*.006),sn); vec4 c=viewMatrix*vec4(p,1.),d=viewMatrix*vec4(p-v,1.); vec2 dir=normalize(d.xy/d.z-c.xy/c.z+1e-5),nn=vec2(-dir.y,dir.x); vec4 o=mix(c,d,uv.y); float w=mix(.06,.42,sn); o.xy+=nn*uv.x*w; if(sn>.5)o.xy+=dir*(uv.y*2.-1.)*w; q=vec2(uv.x,uv.y*2.-1.); a=smoothstep(-420.,-200.,p.z)*mix(.35,.9,sn); gl_Position=projectionMatrix*o; }`,
    fragmentShader: `uniform vec3 uHor,uAmbC;uniform float uN,uKind;varying vec2 q;varying float a;void main(){float k=mix(1.-abs(q.x),smoothstep(1.,.2,length(q)),uKind);gl_FragColor=vec4(uHor*.8+uAmbC*.7+vec3(.30,.27,.23)*uN,min(1.,k*a*1.35));}` }), rain = put(pg, rm); await tick(); rain.renderOrder = 3; rain.visible = false;

  // ——— Время суток и погода ———
  const KEY = [[-.30, [.003, .006, .018], [.012, .018, .042], [.05, .07, .12], [.016, .022, .045]], [-.06, [.03, .05, .15], [.42, .17, .13], [.35, .12, .06], [.06, .06, .10]], [.07, [.11, .20, .42], [1.05, .52, .24], [2.5, 1.15, .42], [.24, .21, .25]], [.32, [.10, .27, .62], [.62, .76, .92], [2.7, 2.35, 1.9], [.42, .48, .58]], [1.1, [.08, .24, .60], [.58, .76, .96], [3.0, 2.8, 2.5], [.46, .54, .66]]];
  function sky2(tod, wx) { const e = Math.sin((tod - 6) / 12 * Math.PI); let i = 0; while (i < KEY.length - 2 && e > KEY[i + 1][0]) i++; const A = KEY[i], B = KEY[i + 1], k = Math.min(1, Math.max(0, (e - A[0]) / (B[0] - A[0]))), mix = j => A[j].map((v, n) => v + (B[j][n] - v) * k), N = X.uN.value = Math.min(1, Math.max(0, (.10 - e) / .16)), cl = { sun: .22, rain: .92, snow: .85, fog: .8 }[wx]; X.uCloud.value += (cl - X.uCloud.value) * .05; const c = X.uCloud.value, g = Math.max(0, (c - .3) / .7);
    [X.uTop, X.uHor, X.uSunC, X.uAmbC].forEach((q, j) => { const v = mix(j + 1), l = v[0] * .3 + v[1] * .55 + v[2] * .15; q.value.set(...v.map(t => t + ((l * [.9, .72, .3, .95][j]) - t) * g)); }); const az = (tod - 12.5) / 6 * -.62; const ey = Math.max(e, -.02); X.uSun.value.set(Math.sin(az) * Math.cos(e), N > .97 ? .46 : ey * .9 + .02, -Math.cos(az)).normalize(); if (N > .97) X.uSun.value.set(.42, .46, -1).normalize();
    X.uFog.value += ({ sun: .00016, rain: .00042, snow: .0006, fog: .0021 }[wx] - X.uFog.value) * .05; X.uWet.value += ((wx === 'rain' ? 1 : 0) - X.uWet.value) * .03; X.uSnow.value += ((wx === 'snow' ? 1 : 0) - X.uSnow.value) * .02; return e; }
  await tick(); let tf = 0; return { root, sky2, envS, rain, rm,
    step(dt, v, wx, passed) { X.uDist.value = (X.uDist.value + v * dt) % ROUTE; X.uT.value += dt; rm.uniforms.uFall.value += dt * 420; rm.uniforms.uV.value = v; rm.uniforms.uKind.value = wx === 'snow' ? 1 : 0; rain.visible = (wx === 'rain' || wx === 'snow') && X.uSpace.value < .5;
      for (const c of TR) { const spd = c.on ? -150 * c.k : 165 * c.k, z0 = c.z; c.z += (v - spd) * dt; if (c.z > 900) c.z -= 7600; else if (c.z < -7000) c.z += 7700; if (!c.on && v < 60 && c.z > 0 && c.z < 20) c.z += 0; if (Math.abs(z0) < 200 && Math.sign(z0) !== Math.sign(c.z)) passed?.(c.on ? -1 : 1, Math.abs(v - spd), c.van); const lx = c.on ? (c.i % 2 ? -54 : -18) : 18; M4.makeRotationY(c.on ? Math.PI : 0).setPosition(lx, 0, c.z); c.im.setMatrixAt(c.i, M4); } for (const c of TR) if (!c.i) c.im.instanceMatrix.needsUpdate = true; } };
}
