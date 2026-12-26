// Glow для ПК — fineglsl.js: рисунок нуарных стилей. Общее (координаты, шум, обложка) — SCAPE_HEAD в scapesglsl.js.
// Правило: чернота, один свет в цвет обложки и настоящая объёмная сцена, без мелочей. Образ виден и в медиатеке, и на экране песни. ac и ac2 — акцент и второй цвет обложки, поднятые до видимых на чёрном,
// kn — три ручки стиля от 0 до 1.

export const FINE_FS = {

// Край ночной планеты: рассвет идёт вдоль тонкой полоски воздуха
orbit: `
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y, as = R.x/u; vec2 q = p/u;
  float top = mix(.80,.765,open), RR = 2.35; vec2 c = vec2(as*.44,top+RR); vec2 e = q-c; float r = length(e), h = r-RR; float an = atan(e.x,-e.y);
  float lim = asin(clamp(as*.44/RR,0.,1.))*.94, sa = mix(-lim*.92,lim*1.10,prog); vec2 sp0 = c+vec2(sin(sa),-cos(sa))*(RR+.004+.020*sin(prog*PI)); float sd = length(q-sp0), da = an-sa;
  float atm = kn.x*2.; vec3 blue = mix(ac,vec3(.30,.55,1.),.30), warm = mix(vec3(1.,.70,.42),ac2,.22); vec3 col = vec3(.004,.005,.009);
  // звёзды
  { vec2 mw = rot(.55)*(q-vec2(as*.6,.25)); float band = exp(-mw.y*mw.y*16.); vec2 g = p/21.; vec2 id = floor(g), rr = H2(id); float b = H(id+4.), on = step(1.-.55*kn.y*(.35+band),H(id+9.)); float s0 = mix(.35,1.25,pow(b,7.)); col += mix(vec3(.75,.84,1.),vec3(1.,.90,.78),rr.x)*on*(.20+.80*b*b)*smoothstep(s0+.7,s0-.3,length((g-id-.2-.6*rr)*21.))*(.8+.2*sin(T*(1.+2.*b)+b*50.))*step(0.,h)*(1.-exp(-sd*5.)*.9); float dust = F(mw*vec2(2.2,7.)+3.); col += (blue*.09+.018)*band*sq(dust)*kn.y*2.*step(0.,h); }
  float day = exp(-abs(da)*4.2), far = exp(-abs(da)*1.5);
  if (h>0.){ // воздух: слой у края, над ним тонкое зарево
  } else { // ночная сторона: облака ловят скользящий свет, внизу огни городов
    float dp = -h; vec2 sph = vec2(an*5.2+T*.0035,sqrt(max(dp,0.))*5.4); float cl = F(sph*vec2(1.6,3.2)+F2(sph*2.1)*1.3), c2 = F(sph*vec2(1.6,3.2)+vec2(.10,-.12)+F2(sph*2.1)*1.3); float cm = smoothstep(.46,.78,cl); float gz = exp(-dp*9.)*day+exp(-dp*3.2)*far*.16; 
    col = vec3(.006,.008,.014)+blue*.010; col += (mix(warm,vec3(1.),.35)*.50*cm+blue*.10)*gz*(.55+2.6*max(cl-c2,0.)); col += blue*(exp(-dp*60.)*.50+exp(-dp*13.)*.13)*(.12+far)*atm; col += warm*exp(-dp*95.)*day*.8*atm;
    vec2 cg = vec2(an*330.,dp*u/3.6); float land = smoothstep(.50,.66,F(sph*vec2(.9,1.5)+11.)), net = smoothstep(.55,.80,V(sph*vec2(9.,13.)))+smoothstep(.06,.0,abs(V(sph*vec2(4.,6.)+4.)-.5))*.8; vec2 ci = floor(cg); float on = step(.50,H(ci))*land*net; float lt = smoothstep(.62,.12,length(fract(cg)-.5))*(.4+.6*H(ci+2.)); col += vec3(1.,.70,.36)*on*lt*(1.-cm*.85)*kn.z*2.6*smoothstep(.0,.05,dp)*(1.-day*.8)*(.85+.3*high); }
  { float k = sqrt(h*h+1.2e-6)*(h>0.?1.:1.6); col += blue*(exp(-k*150.)*.95+exp(-k*44.)*.30+exp(-k*13.)*.07)*(.10+.95*far)*atm*(1.+.25*bass)+warm*(exp(-k*210.)*1.1+exp(-k*52.)*.34)*day*atm+vec3(1.)*exp(-k*330.)*day*.7*atm; }
  // солнце: ядро, лучи объектива, тонкая горизонтальная полоса
  float vis = smoothstep(-.012,.006,h); float pk = .55+.45*sin(prog*PI); vec2 sv = q-sp0; float ang = atan(sv.y,sv.x); float ray = pow(max(.5+.5*cos(ang*6.+.6),0.),30.)*exp(-sd*9.)*.40+pow(max(.5+.5*cos(ang*14.+2.),0.),18.)*exp(-sd*16.)*.18;
  col += (vec3(1.,.97,.92)*(exp(-sd*sd*9000.)*1.6+exp(-sd*62.)*.55)*mix(.25,1.,vis)+warm*(exp(-sd*13.)*.26+ray*vis)+blue*exp(-sd*3.6)*.10)*pk*(1.+.35*bass)*mix(.55,1.,open);
  col += mix(warm,vec3(1.),.4)*exp(-abs(sv.y)*260.)*exp(-abs(sv.x)*4.5)*.20*pk*open;
  col *= mix(.55,1.,open); col *= mix(1.,.72,open*smoothstep(.80,1.,q.y));
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,


// Чёрная дыра: луч каждой точки идёт по искривлённому пространству, поэтому дальний край диска виден над тенью и под ней
horizon: `
float disk(float r, vec3 h, float a, float s){ float w = a*1.9*inversesqrt(r*r*r)*9.; float c = cos(w), n = sin(w); vec2 d = mat2(c,n,-n,c)*h.xz/r; return V(vec2(r*2.6+s,0.)+d*2.6)*.50+V(d*7.5+vec2(r*5.5,s))*.32+V(d*15.+vec2(r*13.,s+4.))*.18; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y, as = R.x/u; vec2 q = p/u;
  vec2 hc = mix(vec2(as*.70,.70),box.xy/u,open); vec2 s = (q-hc)*vec2(1.,-1.)*mix(15.5,2.6/(1.09*max(box.z,20.)/u),open); s = rot(-.16)*s;
  float inc = mix(.16,.46,kn.y)+.08*prog, D = 26.; vec3 ro = vec3(0.,sin(inc),-cos(inc))*D, fw = -ro/D, rt = vec3(1.,0.,0.), uv = cross(fw,rt);
  vec3 v = normalize(fw*D+rt*s.x+uv*s.y), x = ro; float b0 = dot(x,v), RM = 14.5; float ds = b0*b0-dot(x,x)+RM*RM;
  vec3 hot = mix(vec3(1.,.93,.84),up(ac,1.),.16), warm = mix(ac,vec3(1.,.55,.24),.22), deep = mix(ac2,ac*.5,.5)*.8;
  vec3 col = vec3(0.); float tr = 1., dead = 0., glow = 0.;
  if (ds>0.) {
    x += v*(-b0-sqrt(ds)); vec3 hh = cross(x,v); float h2 = dot(hh,hh);
    x += v*.9*H(gl_FragCoord.xy)*.12;
    for (int i=0;i<120;i++) {
      float r2 = dot(x,x), r = sqrt(r2); if (r<1.02) { dead = 1.; break; } if (r>15. && dot(x,v)>0.) break;
      float dt = clamp(.115*r,.05,.9)*mix(.42,1.,smoothstep(1.6,3.4,r)); if (abs(x.y)<.6 && r<11.) dt = min(dt,.32);
      vec3 pv = x; v += -1.5*h2*x/(r2*r2*r)*dt; x += v*dt;
      glow += dt*exp(-abs(x.y)*1.7)*smoothstep(12.,2.2,r)/(r*1.2);
      if (pv.y*x.y<0.) {
        vec3 h = mix(pv,x,pv.y/(pv.y-x.y)); float d = length(h.xz);
        if (d>2.55 && d<11.5) {
          float a = T*.16, f0 = fract(a), f1 = fract(a+.5); float n = mix(disk(d,h,f0,floor(a)*7.),disk(d,h,f1,floor(a+.5)*7.+31.),abs(f0*2.-1.));
          float ring = V(vec2(d*7.,3.))*.6+V(vec2(d*19.,8.))*.4; n = smoothstep(.20,.86,n*.72+ring*.34);
          float edge = smoothstep(2.55,3.1,d)*smoothstep(11.4,5.,d), t = pow(3./d,1.35);
          vec3 vd = normalize(vec3(h.z,0.,-h.x)); float be = sqrt(.5/(d-1.)), g = sqrt(1.-1.5/d)/(1.+be*dot(vd,normalize(v))); g = clamp(g,.4,1.9);
          float I = edge*(.10+1.5*n*n)*t*pow(g,2.6)*(1.+.9*bass*smoothstep(8.,3.,d));
          for (int w=0;w<4;w++) I += edge*n*ws[w]*.75*exp(-sq((d-2.8-wa[w]*2.6)*1.5))*exp(-wa[w]*.7)*play;
          float aa = atan(h.z,h.x)+T*.09+3./d; vec3 pic = up(sat(textureLod(art,.5+vec2(cos(aa),sin(aa))*mix(.10,.47,(d-2.5)/9.),3.2).rgb,1.4),1.); // диск закручен из красок обложки
          vec3 c = mix(mix(deep,warm,smoothstep(.05,.42,t*g)),pic*mix(.75,1.1,t),.72); c = mix(c,hot,smoothstep(.55,1.5,t*g)*.85);
          col += tr*c*I*3.4*mix(.5,1.5,kn.x); tr *= 1.-edge*clamp(.28+.62*n,0.,.93);
        }
      }
      if (tr<.02) break;
    }
  }
  vec3 sky = vec3(.003,.0035,.006); vec3 vn = normalize(v);
  if (dead<.5) { vec2 a = vec2(vn.x,vn.y+.02)/max(abs(vn.z),.25)*mix(30.,34.,open);
    for (int k=0;k<2;k++) { vec2 g = a*(k==0?1.3:3.1)+float(k)*17., id = floor(g), rr = H2(id); float b = H(id+4.), on = step(1.-.42*kn.z,H(id+9.)); sky += mix(vec3(.72,.82,1.),vec3(1.,.88,.74),rr.x)*on*(.12+1.1*b*b*b*b)*exp(-dot(g-id-.2-.6*rr,g-id-.2-.6*rr)*(k==0?1100.:260.)); }
    float ne = F(a*.16+3.); sky += deep*.10*sq(smoothstep(.42,.86,ne)); } else sky = vec3(0.);
  col += tr*sky; float gd = length(s*vec2(.55,1.)); col += (warm*glow*.055+warm*exp(-gd*.30)*.055)*(1.+.8*bass)*mix(.5,1.5,kn.x)*(dead>.5?.35:1.);
  col = 1.-exp(-col*1.15); col = mix(col,col*col*(3.-2.*col),.35);
  col *= mix(.50,1.,open); { float x = (q.x-hc.x)/.62, y = smoothstep(hc.y+.20,hc.y+.34,q.y); col *= 1.-.72*open*y*exp(-x*x); } // под названием и словами темнее
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,

// Ночной океан: над водой висит обложка, и волны собирают её отражение
tide: `
float wv(vec2 x, int n){ float a = 1., w = 0., s = 0., f = 1., sp = 1.15, k = 0.; for (int i=0;i<n;i++){ vec2 d = vec2(sin(k),cos(k)); float ph = dot(d,x)*f+T*sp; float e = exp(sin(ph)-1.); x -= d*e*cos(ph)*a*.34; w += e*a; s += a; a *= .80; f *= 1.19; sp *= 1.065; k += 2.399; } return w/s; }
vec3 box0; vec2 bh; float Z, foc;
vec3 lamp(vec3 P, vec3 r, float rough){ // свет обложки в отражённом луче
  float t = (Z-P.z)/max(r.z,.02); if (r.z<=.02||t<0.) return vec3(0.); vec2 h = (P+r*t).xy-box0.xy; vec2 e = h/bh; vec2 uvv = clamp(vec2(e.x,-e.y)*.5+.5,.02,.98);
  float d = max(sdB(h,bh,bh.x*.04),0.)/bh.x; vec3 c = mix(textureLod(art,uvv,2.5+rough*2.).rgb,textureLod(art,vec2(.5),5.).rgb,mix(1.,0.,open*.9));
  c = up(sat(c,1.25),.95)*.55+c*.75; c = mix(up(ac,1.),c,open); return c*exp(-d*mix(1.6,7.,open*(1.-rough*.6))); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y, as = R.x/u; vec2 q = p/u; foc = 1.15; Z = mix(26.,7.,open*open);
  vec2 cc = mix(vec2(as*.66,.53),box.xy/u,open), hb = mix(vec2(.17,.13),box.zw/u,open); float hy = mix(.60,min(cc.y+hb.y*.42,.60),open), H0 = 1.25;
  vec2 v2 = vec2(q.x-as*.5,hy-q.y); vec3 rd = normalize(vec3(v2,foc)), ro = vec3(0.,H0,0.);
  box0 = vec3((cc.x-as*.5)/foc*Z,H0+(hy-cc.y)/foc*Z,Z); bh = hb/foc*Z; float A = mix(.22,.95,kn.x)*(1.+.30*bass); box0.y = max(box0.y,bh.y+A*.2);
  float dawn = smoothstep(.0,1.,prog); vec3 fog = mix(ac,ac2,.35), hzc = fog*(.045+.07*dawn)*(1.+.5*bass); vec3 col;
  float cx = (q.x-cc.x);
  #define SKY(r) (vec3(.0035,.0045,.008)+hzc*(exp(-max(r.y,0.)*7.)*1.25+exp(-max(r.y,0.)*26.)*1.4)*(.22+.98*exp(-sq(r.x/max(r.z,.1)*foc-(cc.x-as*.5))*2.2)))
  if (rd.y>=-.0008) {
    col = SKY(rd); vec2 a = q*vec2(1.,1.)*24.; vec2 id = floor(a), rr = H2(id); float b = H(id+4.); col += vec3(.8,.87,1.)*step(1.-.62*kn.z,H(id+9.))*(.14+1.1*b*b*b)*exp(-dot(a-id-.2-.6*rr,a-id-.2-.6*rr)*620.)*(.8+.2*sin(T*(1.+b*2.)+b*40.))*smoothstep(.0,.35,rd.y);
    float cl = F(vec2(v2.x*2.2+T*.004,v2.y*9.)+5.); col += fog*sq(smoothstep(.44,.82,cl))*.10*exp(-v2.y*4.)*(.5+dawn);
  } else {
    float t0 = (H0-A)/-rd.y, t1 = H0/-rd.y; t0 = max(t0,0.); float t = t0; 
    for (int i=0;i<14;i++) { vec3 P = ro+rd*t; float h = P.y-(wv(P.xz*.95,9)-1.)*A-.0; if (h<.004*t||t>90.) break; t += h*mix(1.1,2.2,clamp(-rd.y*3.,0.,1.))/max(-rd.y,.12)*.42; if (t>t1*1.0) { t = t1; break; } }
    vec3 P = ro+rd*t; float e = max(.006,.0016*t), h0 = wv(P.xz*.95,18); vec3 n = normalize(vec3(h0-wv((P.xz+vec2(e,0.))*.95,18),e/A,h0-wv((P.xz+vec2(0.,e))*.95,18)));
    float far = 1.-exp(-t*.045); n = normalize(mix(n,vec3(0.,1.,0.),far*.72)); if (dot(n,rd)>0.) n = normalize(n-rd*dot(n,rd)*1.02);
    float fr = .02+.98*pow(clamp(1.-dot(n,-rd),0.,1.),5.); vec3 r = reflect(rd,n); r.y = abs(r.y); 
    float lb = mix(.85*(1.-smoothstep(Z*.30,Z*.95,P.z)),1.,open); vec3 L = lamp(P,r,.15+far*.6)*lb; vec3 r2 = reflect(rd,normalize(mix(n,vec3(0.,1.,0.),.55))); r2.y = abs(r2.y); L = L*.75+lamp(P,r2,.6)*.35*lb;
    float ld = length((P-vec3(box0.x,0.,Z)).xz*vec2(1.,.55)); vec3 body = fog*(.010+.055*exp(-ld*.32)*(.4+h0))*(1.+.6*bass);
    col = body+SKY(r)*fr*1.6+L*(fr*.92+.055)*2.1*mix(.45,1.55,kn.y)*(1.+.45*bass);
    // круги от басов бегут от обложки к зрителю
    for (int w=0;w<4;w++) { float rr = wa[w]*2.4; col += up(ac,1.)*fr*ws[w]*exp(-sq((ld-rr)*1.6))*exp(-wa[w]*.8)*.5*play; }
    col = mix(col,SKY(vec3(rd.x,0.,rd.z)),smoothstep(12.,75.,t)*.9);
  }
  { vec2 e2 = p-box.xy; float d = max(sdB(e2,box.zw,rad),0.)/u; vec3 g = textureLod(art,clamp(e2/box.zw*.5+.5,.05,.95),4.).rgb; col += up(sat(g,1.2),.9)*(exp(-d*26.)*.16+exp(-d*6.)*.075)*open*shown*(1.+.6*bass); }
  { vec2 m = (q-vec2(cc.x,cc.y+hb.y+.085))/vec2(.25,.085); col *= 1.-.55*open*shown*exp(-dot(m,m)); } // под названием вода темнее
  col = 1.-exp(-col*1.35); col *= mix(.95,1.,open); col *= mix(1.,.62,open*smoothstep(.80,1.,q.y));
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,

// Неоновое кольцо в тёмном зале: светит на бетон позади и отражается в мокром полу. Горит столько, сколько сыграно
afterglow: `
vec3 C; float RR, Zr, Zw, foc; vec3 neon;
float onAt(vec2 e){ float a = atan(e.x,e.y)/(2.*PI); a = a<0.?a+1.:a; return mix(.13,1.,mix(1.,1.-smoothstep(prog-.004,prog+.004,a),open)); }
float onS(vec2 e){ float a = atan(e.x,e.y)/(2.*PI); a = a<0.?a+1.:a; float w = .055, s = 0.; for (int i=-1;i<2;i++) { float b = a+float(i); s += smoothstep(-w,w,b)*(1.-smoothstep(prog-w,prog+w,b)); } return mix(.13,1.,mix(1.,min(s,1.),open)); }
vec3 tube(vec3 P, vec3 r, float soft){ // кольцо, видимое по лучу: белая нить, цветное стекло, ореол
  if (r.z<.01) return vec3(0.); float t = (Zr-P.z)/r.z; if (t<0.) return vec3(0.); vec2 e = (P+r*t).xy-C.xy; float l = length(e), d = abs(l-RR), k = onAt(e), w = .016+soft;
  float core = exp(-sq(d/w)*.9)*(.016/w), gl = exp(-d/(w*2.6))*(.016/w); return (mix(neon,vec3(1.),.80)*core*2.3*k+neon*gl*1.05*onS(e))*(1.+.5*bass); }
vec3 lit(vec3 P, vec3 n){ // свет кольца на поверхности: двенадцать точек по кругу
  vec3 s = vec3(0.); for (int i=0;i<12;i++){ float a = (float(i)+.5)/12.*2.*PI; vec2 e = vec2(sin(a),cos(a)); vec3 L = C+vec3(e*RR,0.)-P; float d2 = dot(L,L)+.02; s += max(dot(n,L)*inversesqrt(d2),0.)/d2*onAt(e); } return s*neon/12.*(1.+.6*bass); }
float con(vec2 p){ return F(p*1.3)*.62+F2(p*9.+3.)*.10+V(p*34.)*.030+V(p*90.)*.018+.11; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y, as = R.x/u; vec2 q = p/u; foc = 1.15; Zr = 4.; Zw = 4.75;
  float rs = mix(.50,min(.365,min(box.x/u,as-box.x/u)-.035),open); vec2 cs = mix(vec2(as*.80,.60),vec2(box.x/u,box.y/u+.045),open); float hy = .50; float W = Zr/foc;
  float H0 = (cs.y+rs+.012-hy)*W; vec3 ro = vec3(0.,H0,0.), rd = normalize(vec3(q.x-as*.5,hy-q.y,foc)); C = vec3((cs.x-as*.5)*W,H0+(hy-cs.y)*W,Zr); RR = rs*W;
  neon = up(sat(ac,1.25),1.)*mix(.5,1.5,kn.x); vec3 col; float tf = rd.y<0.?H0/-rd.y:1e9, tw = Zw/rd.z; float tt = min(tf,tw);
  if (tw<tf) { // стена: старый бетон, рельеф виден на скользящем свету
    vec3 P = ro+rd*tw; float e = .012, c0 = con(P.xy); vec3 n = normalize(vec3((c0-con(P.xy+vec2(e,0.)))*1.5,(c0-con(P.xy+vec2(0.,e)))*1.5,-e*2.2)); float al = .10+.62*sq(c0)*1.3; al *= mix(.55,1.,smoothstep(.0,.35,P.y)); 
    col = lit(P,n)*al*1.15+vec3(.0025,.0028,.004);
  } else { // пол: сухой бетон впитывает, лужи отражают
    vec3 P = ro+rd*tf; vec2 g = P.xz; float wet = smoothstep(.62,.40,F(g*vec2(.75,1.1)+4.)+.16*F(g*4.)-mix(.02,.24,kn.y)); float e = .01, b0 = con(g*1.3); vec2 gr = vec2(con((g+vec2(e,0.))*1.3)-b0,con((g+vec2(0.,e))*1.3)-b0)/e;
    vec2 wg = vec2(V(g*5.+T*.22)-.5,V(g*5.-T*.19+9.)-.5)*.010; float ld = length(g-vec2(C.x,Zr)); for (int i=0;i<4;i++){ float x = ld-wa[i]*.95; wg += normalize(g-vec2(C.x,Zr))*ws[i]*cos(x*26.)*exp(-sq(x*3.4))*exp(-wa[i]*.8)*.05*play; }
    vec3 n = normalize(vec3(-gr.x*.10*(1.-wet)+wg.x*wet,1.,-gr.y*.10*(1.-wet)+wg.y*wet)); vec3 r = reflect(rd,n); r.y = abs(r.y); float fr = .04+.96*pow(clamp(1.-dot(n,-rd),0.,1.),4.);
    float al = .13+.32*sq(b0); col = lit(P,normalize(vec3(-gr.x*.5,1.,-gr.y*.5)))*al*mix(1.,.40,wet)+vec3(.002,.0024,.0034);
    vec3 m = mix(tube(P,r,.11+.05*b0)*2.0*.55,tube(P,r,.006)*1.05,wet); col += m*mix(fr*.9+.05,fr*2.2+.34,wet);
    float t2 = (Zw-P.z)/max(r.z,.01); if (t2>0.) { vec3 Q = P+r*t2; col += lit(Q,vec3(0.,0.,-1.))*.20*fr*(.4+wet); }
    if (P.z>Zr) col *= 1.; }
  // дымка в воздухе и само кольцо
  { vec2 h = (ro+rd*(Zr/rd.z)).xy-C.xy; float l = length(h), d = abs(l-RR); float under = step(-.0,(ro+rd*(Zr/rd.z)).y+.001); vec2 fq = h*vec2(.55,.9)+vec2(T*.030,-T*.012); float fg = smoothstep(.25,.85,F(fq+F2(fq*1.7+T*.02)*.9)); float k = onS(h);
    float a2 = (exp(-d*1.15)*.115+exp(-d*4.5)*.13)*mix(.45,1.7,kn.z)*(.35+1.1*fg); col += neon*a2*mix(1.,.55,step(l,RR))*(.25+.75*k)*(1.+.6*bass)*(under>.5?1.:exp(-(tt-0.)*.0)*.35);
    if (under>.5) { col += tube(ro,rd,0.)*1.15; float gls = smoothstep(.030,.022,d)*(1.-smoothstep(.0,.022,d)*.4); col += vec3(.05,.052,.06)*gls*(1.-k)+neon*.10*gls*(1.-k); } }
  // обложка закрывает свет: тень вокруг неё помогает читать название
  { float d = max(sdB(p-box.xy,box.zw,rad),0.)/u; vec2 m = (q-vec2(cs.x,box.y/u+box.w/u+.075))/vec2(.24,.085); col *= 1.-.50*open*shown*exp(-dot(m,m)); vec3 a = textureLod(art,vec2(.5),5.).rgb; col += up(a,.8)*exp(-d*14.)*.07*open*shown; }
  col = 1.-exp(-col*1.7); col *= mix(.50,1.,open); col *= mix(1.,.60,open*smoothstep(.84,1.,q.y));
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,
};
