// Земля и озеро. Рельеф лепится из светлых и тёмных мест обложки, потом один раз считаются тени и окклюзия.
import * as THREE from './lib/three.module.js';
import { W, HEAD, SKY, SIZE } from './world.glsl.js';
import { blit, brew } from './mats.js';
const N = 1024, HFT = THREE.HalfFloatType, RT = () => new THREE.WebGLRenderTarget(N, N, { type: HFT, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
const PV = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', GN = `
vec2 g2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy)*2.-1.;}
float gn(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(dot(g2(i),f),dot(g2(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(g2(i+vec2(0,1)),f-vec2(0,1)),dot(g2(i+1.),f-1.),u.x),u.y)*1.5;}
float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*gn(p);p=mat2(.8,.6,-.6,.8)*p*2.03+7.;a*=.5;}return s;}
float rg(vec2 p){float s=0.,a=.5,w=1.;for(int i=0;i<6;i++){float n=1.-abs(gn(p));n*=n;s+=n*a*w;w=clamp(n*1.5,0.,1.);p=mat2(.8,.6,-.6,.8)*p*2.07+3.;a*=.5;}return s;}`;
export function land(R) {
  const A = RT(), B = RT(), u = { uCov: W.uCov, seed: { value: 1 }, rug: { value: 1 }, mt: { value: 60 }, ter: { value: .6 }, stp: { value: 1.7 } };
  const mA = new THREE.ShaderMaterial({ uniforms: u, vertexShader: PV, fragmentShader: `varying vec2 v;uniform sampler2D uCov;uniform float seed,rug,mt,ter,stp;` + GN + `
    void main(){vec2 p=(v-.5)*${SIZE}.;float r=length(p),an=atan(p.x,p.y);vec2 d=p/max(r,.01),s=vec2(seed,seed*1.7);
      float sr=44.+9.*fb(d*1.7+s)+4.*fb(d*5.+s);sr=mix(sr,38.5+1.5*gn(d*9.+s),exp(-an*an*9.));float t=r-sr; // линия берега; прямо перед обложкой она ближе
      vec3 c=textureLod(uCov,clamp(vec2(p.x,-p.y)/250.+.5,.01,.99),5.).rgb;float L=sqrt(dot(c,vec3(.3,.55,.15)));
      float h=t<0.?-7.*(1.-exp(t*.11)):t*.055;float hl=smoothstep(3.,62.,t);h+=hl*(2.+15.*L*rug+10.*(fb(p*.017+s)+.18));h+=smoothstep(1.,16.,t)*(fb(p*.075+s)*1.5);
      float tk=ter*smoothstep(10.,24.,t)*smoothstep(190.,130.,r)*smoothstep(-.25,.25,fb(p*.012+s+9.));float q=h/stp,fl=floor(q),fr=q-fl;h=mix(h,(fl+smoothstep(.52,1.,fr)*.86+.14*fr)*stp,tk);
      float gap=1.-.72*exp(-pow((3.14159-abs(an))*1.5,2.));float m=smoothstep(105.,235.,r+18.*fb(p*.02+s));h+=m*(mt*gap*(.18+rg(p*.0085+s+fb(p*.02)*.25))+6.*fb(p*.06));
      h+=smoothstep(0.,7.,t)*(fb(p*.42+s)*.20)+m*fb(p*.3)*2.;gl_FragColor=vec4(h,fb(p*.05+s*3.)*.5+.5,tk,L);}` });
  const mB = new THREE.ShaderMaterial({ uniforms: { t: { value: A.texture }, uSun: W.uSun }, vertexShader: PV, fragmentShader: `varying vec2 v;uniform sampler2D t;uniform vec3 uSun;float H(vec2 p){return texture2D(t,p/${SIZE}.+.5).r;}
    void main(){vec2 p=(v-.5)*${SIZE}.;vec4 a=texture2D(t,v);float h=max(a.r,0.),sh=1.,x=.7;for(int i=0;i<56;i++){vec3 q=vec3(p.x,h+.15,p.y)+uSun*x;float d=q.y-max(H(q.xz),0.);sh=min(sh,.5+d/x*14.);x+=max(.55,x*.075);if(sh<0.||x>240.)break;}sh=smoothstep(0.,1.,clamp(sh,0.,1.));
      float ao=0.;for(int i=0;i<12;i++){float g=float(i)*.5236+.2,m=0.;vec2 d=vec2(cos(g),sin(g));float s=.9;for(int j=0;j<7;j++){m=max(m,(max(H(p+d*s),0.)-h)/s);s*=1.75;}ao+=1.-m/sqrt(1.+m*m);}gl_FragColor=vec4(a.r,sh,ao/12.,a.g);}` });
  // сетка: кольца гуще у озера
  const nr = 200, na = 540, P = new Float32Array((nr + 1) * (na + 1) * 3), sec = 18, X = Array.from({ length: sec }, () => []); let k = 0; for (let j = 0; j <= nr; j++) { const r = 31 * (274 / 31) ** ((j / nr) ** 1.12); for (let i = 0; i <= na; i++) { const a = i / na * Math.PI * 2; P[k++] = Math.sin(a) * r; P[k++] = 0; P[k++] = Math.cos(a) * r; if (i < na && j < nr) { const q = j * (na + 1) + i; X[i / na * sec | 0].push(q, q + na + 1, q + 1, q + 1, q + na + 1, q + na + 2); } } }
  const pos = new THREE.BufferAttribute(P, 3), g = new THREE.Group(), mat = new THREE.ShaderMaterial({ uniforms: W, vertexShader: HEAD + `varying vec3 vP;void main(){vec3 p=position;p.y=land(p.xz).x;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`, fragmentShader: HEAD + `varying vec3 vP;
    float hr(vec2 p){return textureLod(uH,p/${SIZE}.+.5,0.).x;}
    void main(){vec2 p=vP.xz;vec4 H=land(p);float r=length(p),rs=rise(r),d=distance(cameraPosition,vP),e=.55;vec3 V=(cameraPosition-vP)/d;float raw=hr(p);vec3 n=normalize(vec3((hr(p-vec2(e,0.))-hr(p+vec2(e,0.)))*rs,2.*e,(hr(p-vec2(0.,e))-hr(p+vec2(0.,e)))*rs)),n0=n;
      float nr=smoothstep(60.,8.,d),fr=smoothstep(260.,60.,d);vec3 tw=abs(n);
      // камень: слои и трещины; мох и земля: мягкий мелкий рельеф
      float st=fbm(vec3(p*.10,vP.y*1.9)),g1=fbm(vec3(p*.55,vP.y*.55)),g2_=fbm(vec3(p*2.9,vP.y*2.9)),g3=nr>.01?fbm(vP*11.):.5;float slope=1.-n0.y,rock=smoothstep(.10,.26,slope+(g1-.5)*.18+smoothstep(38.,70.,vP.y)*.15),wet=smoothstep(.75,.0,vP.y+(g1-.5)*.5),sand=smoothstep(1.35,.35,vP.y+(g2_-.5)*.9)*(1.-rock*.7);
      vec3 b=vec3(fbm(vP*2.9+vec3(.09,0.,0.))-g2_,0.,fbm(vP*2.9+vec3(0.,0.,.09))-g2_)*fr;if(nr>.01)b+=vec3(fbm(vP*11.+vec3(.09,0.,0.))-g3,0.,fbm(vP*11.+vec3(0.,0.,.09))-g3)*nr*.7;n=normalize(n-b*(1.1+1.6*rock));
      vec3 cv=textureLod(uCov,clamp(vec2(p.x,-p.y)/250.+.5,.01,.99),4.2).rgb;cv=cv/(lum(cv)+.12);
      vec3 rk=uRock*(.55+.75*st)*(.7+.6*g2_)*mix(vec3(1.),cv,.28);rk*=1.-.45*smoothstep(.56,.68,fbm(vec3(p*.9,vP.y*3.2)));vec3 ms=uFl*(.55+.8*g1)*(.65+.7*g2_)*mix(vec3(1.),cv,.55),sd=mix(uRock,vec3(.34,.30,.25)*mix(vec3(1.),cv,.35),.7)*(.8+.35*g3)*(.85+.3*g1);
      vec3 al=mix(ms,rk,rock);al=mix(al,sd,sand);if(nr>.01){float pb=smoothstep(.60,.66,g3)*sand*nr;al=mix(al,uRock*(.6+1.2*h1(floor(vP.xz*7.))),pb*.7);}al*=1.-.5*wet;float ro=mix(mix(.92,.72,rock),.22,wet*.85),ao=mix(1.,H.z,.9)*(.75+.25*smoothstep(.2,.6,g2_));
      vec3 c=lit(vP,n,V,al,ro,H.y,ao,0.);
      if(vP.y>.3){ // дорожки по краям уступов: свет бежит по ним от обложки
        float q=raw/STP,f=fract(q+.02),w=max(fwidth(q),.0001),tk=smoothstep(10.,40.,r-30.)*smoothstep(210.,120.,r);float ln=smoothstep(.055+w,.0,abs(f-.5))*min(1.,.075/w)*tk*(1.-rock*.35);float fine=smoothstep(.5,.1,abs(fract(q*7.)-.5)/.5)*.10*smoothstep(.10,.02,w)*tk*(1.-rock);
        float x=fract(r*.010),s=spc(x,r*.06),pu=rings(p,24.,5.5);vec3 k=pal(floor(q)*.13+.05);c+=k*(ln*(.05+.55*s*s*uE+2.4*pu)+fine*(.10*s+1.5*pu))*uGl*(.35+.65*uNight+.25)*smoothstep(1.,.4,1.-n0.y+.3);}
      gl_FragColor=vec4(fog(c,vP),1.);}`.replace(/STP/g, 'uStp').replace('varying vec3 vP;', 'varying vec3 vP;uniform float uStp;') });
  mat.uniforms = { ...W, uStp: u.stp }; for (const x of X) { const q = new THREE.BufferGeometry(); q.setAttribute('position', pos); q.setIndex(new THREE.BufferAttribute(new Uint32Array(x), 1)); const b = new THREE.Box3(), v = new THREE.Vector3(); for (let i = 0; i < x.length; i += 7) b.expandByPoint(v.fromArray(P, x[i] * 3)); b.max.y = 90; b.min.y = -8; q.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); g.add(new THREE.Mesh(q, mat)); }
  const cpu = { h: null }, back = new Uint16Array(N * N * 4), D = THREE.DataUtils.fromHalfFloat;
  const bake = () => { A.texture.needsUpdate = false; blit(R, mA, A); blit(R, mB, B); W.uH.value = B.texture; };
  return { g, u, make() { bake(); R.readRenderTargetPixels(B, 0, 0, N, N, back); },
    // то же без ожидания видеокарты: высоты приходят, когда готовы
    async makeA() { await brew(R, [mA, mB]); bake(); await R.readRenderTargetPixelsAsync(B, 0, 0, N, N, back); },
    // высота, наклон и влажность в точке
    at(x, z) { const i = Math.min(N - 2, Math.max(0, (x / SIZE + .5) * N - .5)), j = Math.min(N - 2, Math.max(0, (z / SIZE + .5) * N - .5)), a = i | 0, b = j | 0, f = i - a, h = j - b, q = (m, n) => D(back[((b + n) * N + a + m) * 4]); return (q(0, 0) * (1 - f) + q(1, 0) * f) * (1 - h) + (q(0, 1) * (1 - f) + q(1, 1) * f) * h; },
    wet(x, z) { const a = Math.min(N - 1, Math.max(0, (x / SIZE + .5) * N | 0)), b = Math.min(N - 1, Math.max(0, (z / SIZE + .5) * N | 0)); return D(back[(b * N + a) * 4 + 3]); } };
}
export function water() {
  const m = new THREE.Mesh(new THREE.CircleGeometry(66, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: W, vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: SKY + `varying vec3 vP;uniform sampler2D uRefl;uniform mat4 uReflM;uniform float uMir;
    void main(){vec2 p=vP.xz;vec4 H=land(p);float dp=-H.x;if(dp<-.12)discard;float d=distance(cameraPosition,vP);vec3 V=(cameraPosition-vP)/d;
      // рябь: два слоя ветра и круги от ударов
      float a=.10,k1=exp(-d*.012),k2=exp(-d*.05);vec3 q=vec3(p*.30+uT*.05,uT*.10),q2=vec3(p*1.35-uT*.16,uT*.22);float o=fbm(q),o2=fbm(q2);vec2 s=vec2(fbm(q+vec3(a,0,0))-o,fbm(q+vec3(0,a,0))-o)*.42*k1+vec2(fbm(q2+vec3(a,0,0))-o2,fbm(q2+vec3(0,a,0))-o2)*.30*k2;
      float rg=0.;for(int i=0;i<6;i++){vec2 c=p-uWv[i].xy;float l=length(c)+.001,x=l-uWv[i].z*8.5,A=exp(-x*x*.16)*exp(-uWv[i].z*.55)*uWv[i].w/(1.+l*.03);s+=c/l*cos(x*2.4)*A*.12*k1;rg+=A*(.5+.5*sin(x*2.4));}
      vec3 n=normalize(vec3(-s.x,1.,-s.y));float nv=max(dot(n,V),.02),F=.02+.98*pow(1.-nv,5.);vec3 r=reflect(-V,n);r.y=abs(r.y);
      vec3 rf;if(uMir>.5){vec4 t=uReflM*vec4(vP,1.);vec2 u=t.xy/t.w+n.xz*vec2(.55,.9)*min(1.,9./d+.12);rf=texture2D(uRefl,clamp(u,.002,.998)).rgb;}else rf=sky(r,0.);
      vec3 cv=textureLod(uCov,clamp(vec2(p.x,-p.y)/250.+.5,.01,.99),5.).rgb;vec3 deep=(uZen*.35+uFl*.10)*(.5+uGl*.2)+monL(vP,vec3(0.,1.,0.),.6)*.05;float ab=exp(-max(dp,0.)*1.1);
      float ca=pow(1.-abs(fbm(vec3(p*1.1+s*2.,uT*.25))*2.-1.),5.)*exp(-max(dp,0.)*.6);vec3 bed=mix(uRock,vec3(.30,.27,.22),.7)*(uHor*.5+uZen*.6+uSunC*H.y*max(uSun.y,.05)*(.6+2.2*ca))+monL(vP,vec3(0.,1.,0.),.3)*.12;
      vec3 c=mix(deep,bed,ab*.85);c=c*(1.-F)+rf*F;vec3 h=normalize(uSun+V);c+=uSunC*ggx(clamp(dot(n,h),0.,1.),.09)*.05*H.y;c+=uMon*rg*.10*uGl;
      // глубина светится: отсвет обложки в толще и искры планктона, их будят круги
      float rl=length(p),pk=smoothstep(.66,.86,fbm(vec3(p*.9,uT*.05)))*smoothstep(.50,.78,fbm(vec3(p*.13+7.,uT*.02)));c+=(cv*.30*exp(-rl*.055)*(.5+.5*uK*uE)+pal(rl*.02+uT*.01)*pk*(.05+1.1*rg+.22*uHi)*uNight)*(1.-F)*(1.-F)*uGl;
      float fo=smoothstep(.16,.0,dp+(fbm(vec3(p*1.7,uT*.12))-.5)*.16+.05*sin(uT*.8+o*9.))*.5+smoothstep(.02,.0,abs(dp-.20-.05*sin(uT*.8+o*9.)))*.12;c=mix(c,(uHor*.8+uZen+uSunC*.35*H.y)*.6,fo*.55);
      gl_FragColor=vec4(fog(c,vP),1.);}` })); m.renderOrder = 2; return m;
}
export function dome() { const m = new THREE.Mesh(new THREE.SphereGeometry(600, 40, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: W, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}', fragmentShader: SKY + 'varying vec3 d;void main(){vec3 r=normalize(d);gl_FragColor=vec4(sky(vec3(r.x,max(r.y,-.02),r.z),1.),1.);}' })); m.frustumCulled = false; m.renderOrder = 5; return m; }
