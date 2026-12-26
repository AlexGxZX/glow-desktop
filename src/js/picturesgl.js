// Glow для ПК — picturesgl.js: шейдеры живых картин мастерской. Общее (координаты, шум, обложка) — SCAPE_HEAD в scapesglsl.js.
// ac и ac2 — два света (акцент и второй цвет), kn — три ручки картины от 0 до 1.

export const PICTURE_FS = {

// Ночной город за мокрым стеклом
nocturne: `
vec3 lights(vec2 q, float foc){ // огни не в фокусе; foc — насколько резко их собирает капля
  vec3 c = vec3(0.); float hv = kn.y*1.7;
  for (int i=0;i<3;i++){ float fi = float(i), s = mix(.26,.13,fi/2.); vec2 g = q/s+vec2(fi*7.3+T*.004*(fi+1.),fi*3.1), id = floor(g);
    for (int k=0;k<4;k++){ vec2 n = id+vec2(k&1,k>>1)-step(fract(g),vec2(.5)); vec2 r = H2(n+fi*19.); float on = step(.46,H(n+fi*5.+2.)); vec2 d = (g-n-.2-.6*r)*s;
      float hgt = exp(-sq((q.y-.50-.10*fi)*3.0)); float rr = mix(.050,.020,fi/2.)*(.7+.6*r.x)*mix(1.,.42,foc); float l = length(d);
      float disc = smoothstep(rr,rr*mix(.82,.5,foc),l)*(.55+.45*smoothstep(rr*.5,rr,l)); float w = H(n+fi*31.); vec3 cc = w<.46?ac:w<.74?ac2:mix(vec3(1.,.72,.42),ac,.25);
      float tw = .8+.2*sin(T*(.4+r.y)+r.x*40.); c += cc*disc*on*hgt*tw*mix(.52,.95,foc)*mix(.6,1.,r.y); } }
  c += (ac*exp(-sq((q.y-.62)*3.4))*.12+ac2*exp(-sq((q.y-.45)*3.))*.05)*(1.+.8*bass);
  return c*hv+vec3(.010,.011,.016); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y; vec2 q = p/u; float rain = kn.x;
  vec2 nr = vec2(0.); float wet = 0., clr = 0., edge = 0.;
  // мелкие стоячие капли: рождаются и высыхают
  for (int i=0;i<2;i++){ float s = i==0?17.:31.; vec2 g = p/s+float(i)*4.7, id = floor(g); vec2 r = H2(id+float(i)*11.); float a = H(id+3.7), life = fract(T*.022*(.6+a)+a*7.), sz = (.10+.20*a*a)*smoothstep(0.,.12,life)*smoothstep(1.,.75,life)*step(1.-rain*.95,H(id+8.1));
    vec2 d = fract(g)-.3-.4*r; d.y *= .88; float l = length(d); if (l<sz){ nr = d/sz; wet = 1.; edge = l/sz; } }
  // тяжёлые капли ползут рывками и стирают туман со стекла
  for (int i=0;i<2;i++){ float W = i==0?74.:118., Hh = i==0?390.:560.; float cx = p.x/W+float(i)*.37, id = floor(cx), a = H(vec2(id,float(i)+1.)); if (a>rain*1.15) continue;
    float t = T*(.050+.045*a)+a*9., st = t+.045*sin(t*31.)+.02*sin(t*77.); float yy = p.y/Hh-st*3.; float rw = floor(yy), fy = fract(yy); float b = H(vec2(id,rw+17.));
    float wob = (F2(vec2(p.y*.011,id*3.+rw))-.5)*.34; float x = (fract(cx)-.5-wob-(b-.5)*.3)*W; float dy = (fy-.86)*Hh; float rr = (i==0?6.2:8.6)*(.7+.5*b);
    float tail = smoothstep(.10,.80,fy)*step(dy,0.); float tw = rr*.62*tail; clr = max(clr,smoothstep(tw+2.,tw-1.,abs(x))*tail*step(fy,.86));
    vec2 d = vec2(x,dy*(dy<0.?.62:.9))/rr; float l = length(d); if (l<1.){ nr = d; wet = 1.; edge = l; clr = 1.; }
    // бусины, оставшиеся в следе
    float by = p.y/15., bi = floor(by), bs = H(vec2(bi,id+rw*3.)); vec2 bd = vec2(x-(bs-.5)*3.,(fract(by)-.5)*15.); float br = 3.1*bs*tail*step(.35,bs)*step(fy,.83); if (br>.6 && length(bd)<br){ nr = bd/br; wet = 1.; edge = length(bd)/br; } }
  float fogk = kn.z; float mist = F(q*2.3+vec2(0.,T*.004));
  vec3 bg = lights(q,0.); vec3 col = mix(bg, bg*.62+(ac*.030+vec3(.018))*(.5+mist), fogk*(1.-clr));
  col = mix(col, lights(q,.35)*1.05, clr*.7);
  if (wet>.5){ vec2 bend = nr*(.4+.6*dot(nr,nr)); vec3 c = lights(vec2(q.x-bend.x*.30,.52-bend.y*.30),1.)*1.25; c *= mix(1.1,.22,smoothstep(.55,1.,edge)); c += vec3(.75,.80,.95)*smoothstep(.34,.10,length(nr-vec2(-.35,-.45)))*.42+ac*smoothstep(.55,.95,edge)*max(nr.y,0.)*.40; col = c; }
  float calm = mix(.40,1.-.45*smoothstep(R.x*.60,R.x*.78,p.x),open); calm *= mix(1.,.55,smoothstep(.70,1.,q.y));
  float d; vec3 l = up(sat(glowOf(p,d),1.2),.9); col = col*calm+l*exp(-d/70.)*(.06+.10*bass)*open*shown;
  col *= 1.-.45*sq(length(q-vec2(.5*R.x/u,.5))/1.05);
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,

// Чёрное рифлёное стекло, за ним неон и обложка
fluted: `
vec3 behind(vec2 q){ // q в долях высоты: две трубки и размытая обложка
  vec2 c = box.xy/R.y; float hw = box.z/R.y; vec2 e = q-c;
  vec2 uv = e/(hw*3.4)+.5; vec3 a = sat(textureLod(art,clamp(uv,.02,.98),3.5).rgb,1.5); float m = smoothstep(.95,.15,length(e)/(hw*3.));
  float sw = sin(T*.16)*.05; float t1 = abs(e.x*.80-hw*.92+e.y*.62-sw), t2 = abs(e.x*.80+hw*1.35+e.y*.62+sw); float lp = kn.z*2.;
  float en = smoothstep(1.25,.4,abs(e.y)/.62);
  vec3 r = a*m*.40*mix(.45,1.,open);
  r += ac*(exp(-t1*t1*2600.)*1.35+exp(-t1*8.)*.20)*lp*en*(.72+.6*bass); r += ac2*(exp(-t2*t2*2200.)*.80+exp(-t2*7.)*.12)*lp*en*(.75+.5*mid);
  return r; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y; float W = mix(16.,64.,kn.x);
  float pane = mix(R.x+90., min(box.x+box.z*1.95,R.x*.5-24.), open), inn = step(p.x,pane);
  float f = (fract(p.x/W)-.5)*2., cx = (floor(p.x/W)+.5)*W; float n = f*sqrt(max(1.-f*f*.72,0.))*1.25;
  vec3 col = vec3(0.); float am = mix(.4,3.4,kn.y);
  for (int i=0;i<3;i++){ float j = (float(i)-1.)*.07; vec2 q = vec2(cx-(f+j)*am*W,p.y)/u; col += behind(q); } col /= 3.;
  float bw = 1.-f*f; col *= .16+.95*pow(max(bw,0.),.42); // край ребра темнеет
  col += (ac*.5+.5)*smoothstep(.10,.0,abs(f+.70))*.085*(.45+dot(col,vec3(.9)))+vec3(1.)*smoothstep(.06,.0,abs(f-.78))*.040;
  col *= .93+.10*V(vec2(p.x*.02,p.y*.006));
  float gr = V(p*1.4)-.5; col += gr*.006;
  // за торцом стекла — гладкая темнота
  vec3 back = vec3(.013,.013,.017)+ac*exp(-max(p.x-pane,0.)/150.)*.075*(1.+bass); 
  col = mix(back, col, inn); float ed = p.x-pane; col += (mix(ac,vec3(1.),.45)*(smoothstep(1.4,.2,abs(ed))*.75+smoothstep(1.,.2,abs(ed+7.))*.16)+ac*exp(-abs(ed)/16.)*.16)*(.35+.65*smoothstep(1.,.25,abs(p.y/u-.45)*1.9))*open;
  col *= mix(.42,1.,open)*mix(1.,.38,smoothstep(.74,1.,p.y/u))*(1.-.80*open*shown*smoothstep(box.y+box.w-10.,box.y+box.w+50.,p.y)*smoothstep(box.z*1.25,box.z*.55,abs(p.x-box.x)));
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,

// Чёрный циферблат: солнечная шлифовка, накладные метки, стрелка идёт вместе с песней
chrono: `
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px, e = p-box.xy; float r = length(e), an = atan(e.x,-e.y); vec2 dir = e/max(r,.001);
  float aa = .8/px, r0 = box.z; float gl0 = kn.x*2., br = kn.y*2.;
  // шлифовка лучами: тонкие штрихи по углу, блик ходит бантом
  float g1 = V(dir*190.)-.5, g2 = V(dir*520.+r*.004)-.5, g3 = V(dir*61.)-.5; float lean = T*.035+.25*sin(T*.11); float ph = an-lean+(g1*.10+g3*.10)*br;
  float bow = pow(abs(cos(ph)),14.)*.85+pow(abs(cos(ph+1.05)),40.)*.45+pow(abs(cos(ph-1.25)),26.)*.30;
  vec3 tint = mix(vec3(lum(ac)),ac,.72); vec3 base = tint*.050+.008;
  vec3 col = base*(1.+(g1*.9+g2*.7)*br*.55); col += (tint*.75+.10)*bow*gl0*(.135+.05*bass)*(1.+(g1+g2)*br*.9);
  float fume = smoothstep(R.y*1.05,r0*1.1,r); col *= mix(.16,1.,fume);
  float o1 = open;
  // углублённое кольцо: концентрическая канавка ловит свет иначе
  float ra = r0+16., rb = r0+76.; float ring = smoothstep(ra-aa,ra+aa,r)*smoothstep(rb+aa,rb-aa,r);
  { float gv = sin(r*2.4)*.5+.5; vec3 rc = vec3(.010)+tint*.020+(tint*.6+.2)*pow(abs(cos(an+lean*1.7+.6)),20.)*.10*gl0*(.7+.5*gv); col = mix(col,rc,ring*.92*o1);
    col += (tint*.5+.5)*(smoothstep(1.5,.3,abs(r-ra))*(.12+.35*max(dot(dir,vec2(-.5,-.86)),0.))+smoothstep(1.6,.3,abs(r-rb))*(.10+.40*max(dot(dir,vec2(.5,.86)),0.)))*o1; }
  // метки: шестьдесят тонких и двенадцать накладных с фаской
  float mk = kn.z*2.; float ti = an/(2.*PI)*60., tf = (fract(ti+.5)-.5)/60.*2.*PI*r; float pr = fract(an/(2.*PI)+1.); float past = smoothstep(prog+.0015,prog-.0015,pr);
  float tick = smoothstep(.75+aa,.75-aa,abs(tf))*smoothstep(rb-14.-aa,rb-14.+aa,r)*smoothstep(rb-5.+aa,rb-5.-aa,r); col = mix(col,mix(vec3(.42),mix(ac,vec3(1.),.25),past),tick*o1*min(mk,1.)*(.45+.55*past));
  { float hi = an/(2.*PI)*12., id = floor(hi+.5), ha = id/12.*2.*PI; vec2 hd = vec2(sin(ha),-cos(ha)), hn = vec2(-hd.y,hd.x); float L = dot(e,hd), Q = dot(e,hn); float big = mod(id,3.)==0.?1.:0.; float w = mix(2.4,4.,big), c0 = mix(r0+38.,r0+39.,big), hl = mix(14.,17.,big);
    float bx = sdB(vec2(Q,L-c0),vec2(w,hl),.8), sh = sdB(vec2(Q,L-c0)-vec2(dot(vec2(2.5,4.),hn),dot(vec2(2.5,4.),hd)),vec2(w,hl),2.); col *= 1.-.65*smoothstep(5.,-1.,sh)*o1;
    float side = smoothstep(-.4,.4,Q); vec3 ln = vec3(-.45,-.8,.4); float la = max(dot(hn,ln.xy),0.), lb = max(dot(-hn,ln.xy),0.); float li = mix(lb,la,side); vec3 st = vec3(.10)+vec3(.95,.96,1.)*(.16+.80*li*li+.10*max(dot(hd,ln.xy),0.)); st = mix(st,st*(ac*.55+.6),.5);
    float lum0 = smoothstep(prog+.003,prog-.003,mod(id/12.+1.,1.)); vec3 lume = mix(ac,vec3(1.),.35); float core = smoothstep(.6,-.4,sdB(vec2(Q,L-c0),vec2(w-1.5,hl-2.5),.4)); st = mix(st,lume*1.05,core*lum0); float on = smoothstep(aa,-aa,bx); col = mix(col,st,on*o1*min(mk,1.)); col += ac*exp(-max(bx,0.)/7.)*lum0*.30*o1*mk*.5*(1.+bass); }
  // стрелка: клин с хребтом, тень и светящийся кончик
  { float ha = prog*2.*PI; vec2 hd = vec2(sin(ha),-cos(ha)), hn = vec2(-hd.y,hd.x); float L = dot(e,hd), Q = dot(e,hn); float a0 = r0+8., a1 = rb+20., k = clamp((L-a0)/(a1-a0),0.,1.), w = mix(4.6,.7,k); vec2 so = vec2(4.,7.); float sL = dot(e-so,hd), sQ = dot(e-so,hn); 
    col *= 1.-.6*smoothstep(w+4.,w-2.,abs(sQ))*smoothstep(a0,a0+4.,sL)*smoothstep(a1+2.,a1-4.,sL)*o1; float on = smoothstep(w+aa,w-aa,abs(Q))*smoothstep(a0-aa,a0+aa,L)*smoothstep(a1+aa,a1-aa,L); vec3 hc = mix(ac,vec3(1.),.30)*(Q>0.?1.06:.60)+.04; col = mix(col,hc,on*o1); col += ac*exp(-length(e-hd*(a1-6.))/15.)*.42*o1*(1.+bass); }
  // полированный обод вокруг обложки
  { float bz = smoothstep(r0+1.-aa,r0+1.+aa,r)*smoothstep(r0+8.+aa,r0+8.-aa,r); float k = (r-r0-1.)/7.; float c = .5+.5*cos(an*2.-lean*2.+k*1.6); vec3 m = mix(vec3(.03),vec3(.82,.84,.88),pow(max(c,0.),5.))+ac*pow(max(.5+.5*cos(an*2.+1.9),0.),9.)*.5; col = mix(col,m,bz*o1*mix(1.,.0,1.-shown)); }
  float d; col += up(sat(glowOf(p,d),1.2),.8)*exp(-max(r-r0,0.)/46.)*(.03+.07*bass)*open*shown; col *= mix(.95,1.,open);
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,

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
  { float k = h>0.?h:-h*4.5; col += blue*(exp(-k*150.)*.95+exp(-k*44.)*.30+exp(-k*13.)*.07)*(.10+.95*far)*atm*(1.+.25*bass)+warm*(exp(-k*210.)*1.1+exp(-k*52.)*.34)*day*atm+vec3(1.)*exp(-k*420.)*day*.7*atm; }
  // солнце: ядро, лучи объектива, тонкая горизонтальная полоса
  float vis = smoothstep(-.012,.006,h); float pk = .55+.45*sin(prog*PI); vec2 sv = q-sp0; float ang = atan(sv.y,sv.x); float ray = pow(max(.5+.5*cos(ang*6.+.6),0.),30.)*exp(-sd*9.)*.40+pow(max(.5+.5*cos(ang*14.+2.),0.),18.)*exp(-sd*16.)*.18;
  col += (vec3(1.,.97,.92)*(exp(-sd*sd*9000.)*1.6+exp(-sd*62.)*.55)*mix(.25,1.,vis)+warm*(exp(-sd*13.)*.26+ray*vis)+blue*exp(-sd*3.6)*.10)*pk*(1.+.35*bass)*mix(.55,1.,open);
  col += mix(warm,vec3(1.),.4)*exp(-abs(sv.y)*260.)*exp(-abs(sv.x)*4.5)*.20*pk*open;
  col *= mix(.55,1.,open); col *= mix(1.,.72,open*smoothstep(.80,1.,q.y));
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,

// Неоновая трубка вокруг обложки и мокрый асфальт под ней
asphalt: `
float per(vec2 e, vec2 b){ vec2 k = clamp(e,-b,b); vec2 g = b-abs(e); float w = b.x, h = b.y, P = 4.*(w+h), s; // путь по рамке по часовой от середины верха
  if (g.x<g.y) s = e.x>0.?w+(k.y+h):w+2.*h+2.*w+(h-k.y); else s = e.y<0.?(k.x>=0.?k.x:P+k.x):w+2.*h+(w-k.x); return s/P; }
vec3 scene(vec2 p, float rough){ // всё, что над полом: стена, трубка и сама обложка
  vec2 e = p-box.xy; float gap = 24., d = sdB(e,box.zw+gap,rad+gap), ad = abs(d); float lit = smoothstep(prog+.004,prog-.004,per(e,box.zw+gap)); float ne = kn.z*2.*(.80+.45*bass);
  float wn = V(p*.9)*.35+V(p*.23)*.35+F(p*.012)*.5; vec3 wall = vec3(.020,.020,.025)*(.5+wn);
  float seam = smoothstep(1.6,.2,abs(fract(p.x/310.+.18)-.5)*310.)+smoothstep(1.6,.2,abs(fract((hz-p.y)/236.)-.5)*236.); wall *= 1.-.6*seam;
  float fall = exp(-ad/(120.+rough*60.))*.50+exp(-ad/34.)*.42; wall += mix(ac,ac2,.0)*fall*(.55+.45*prog)*ne*(.30+.62*wn)*.72; 
  float tb = smoothstep(4.6+rough*9.,2.6,ad); vec3 tube = mix(vec3(.085)+ac*.05,ac*1.05+vec3(.62)*smoothstep(3.,.4,ad),lit); wall = mix(wall,tube*mix(1.,ne,lit*.6),tb/(1.+rough*.5)); wall += ac*exp(-ad/9.)*lit*.42*ne;
  if (shown>.01){ float bd = sdB(e,box.zw,rad); vec3 a = textureLod(art,clamp(e/box.zw*.5+.5,.002,.998),rough*4.).rgb; wall = mix(wall,a*.92,smoothstep(1.+rough*16.,-1.,bd)*shown); }
  return wall; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float fl = mix(hz,box.y+box.w+46.,open); vec3 col;
  if (p.y<fl){ col = scene(p,0.); col *= mix(1.,.25,smoothstep(26.,0.,fl-p.y)*.8); }
  else { float dy = p.y-fl, z = dy/max(R.y-fl,1.); float persp = 1./(.10+z); vec2 g = vec2((p.x-R.x*.5)*persp*.0052,persp*2.1); 
    float pud = smoothstep(.62-.42*kn.x,.50-.42*kn.x+.18,F(g*vec2(.75,1.5)+4.)+.05*V(g*9.)); // лужи
    float gr = V(vec2(p.x*(.55+.5*persp*.12),dy*1.25)), gr2 = V(vec2(p.x*.23,dy*.52)+9.); vec2 w = vec2(0.);
    w += (vec2(F2(vec2(g.x*9.,g.y*7.-T*.35)),F2(vec2(g.x*9.+7.,g.y*7.+T*.30)))-.5)*(5.+16.*z)*(.35+kn.y*1.3);
    for (int i=0;i<3;i++){ vec2 c = g*vec2(2.1,1.6)+float(i)*3.3, id = floor(c); float t = T*.55+H(id+float(i))*9., ft = fract(t); vec2 rp = H2(id+floor(t)*3.1); vec2 v = (c-id-.25-.5*rp)*vec2(1.,1.35); float l = length(v), rg = sin((l-ft*.42)*70.)*exp(-abs(l-ft*.42)*26.)*(1.-ft); w += v/max(l,.02)*rg*13.*kn.y*(.4+z)*(.5+play); }
    float rough = mix(1.,.05,pud); vec2 m = vec2(p.x+w.x+(gr-.5)*rough*22.,fl-dy*1.02+w.y*2.+(gr2-.5)*rough*70.);
    vec3 rf = scene(m,rough*.85+z*.25); if (rough>.3) rf = (rf+scene(m+vec2(9.,-26.),1.)+scene(m-vec2(9.,-26.),1.))/3.;
    float fr = mix(.80,.46,z); col = rf*fr*mix(.36+.65*gr*gr2,.92,pud); col += vec3(.014,.014,.018)*(1.-pud)*(.4+gr)*(1.-z*.4); col += ac*step(.965,H(floor(p*.8)))*(1.-pud)*.10*exp(-abs(p.x-box.x)/420.)*(1.-z); col *= smoothstep(-2.,16.,dy)*.75+.25; col *= mix(1.,.55,smoothstep(.45,1.,z)*open); }
  // в окне вывеска горит за правым краем и освещает стену
  { vec2 v = (p-vec2(R.x*1.03,R.y*.16))/R.y; float wn = V(p*.9)*.35+V(p*.23)*.35+F(p*.012)*.5; col += (ac*exp(-length(v)*2.3)*.40+ac2*exp(-length(v-vec2(-.1,.75))*3.)*.16)*wn*kn.z*2.*(.85+.4*bass)*(1.-open)*step(p.y,fl); }
  col *= mix(.80,1.,open)*(1.-.35*smoothstep(R.x*.62,R.x*.92,p.x)*open);
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,

// Свет сквозь жалюзи на тёмной стене, дым в лучах
jalousie: `
float slat(vec2 q, float W, float sf, float op){ float y = q.y/W, f = abs(fract(y)-.5)*2.; float i = floor(y); float o0 = op*(.94+.10*H(vec2(i,2.))); return smoothstep(o0+sf,o0-sf,f); }
float win(vec2 q, vec2 c, vec2 b, float sf){ vec2 d = abs(q-c)-b; return smoothstep(sf,-sf,max(d.x,d.y)); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y, as = R.x/u; vec2 q = p/u; float pw = kn.x*2., W = mix(.030,.085,kn.y), hz0 = kn.z*2.;
  // штукатурка: едва заметный рельеф виден только на свету
  float b1 = F(q*7.), b2 = F(q*7.+vec2(.05,-.06)), fine = V(p*.75)-.5; float rel = .92+(b1-b2)*2.2+fine*.16;
  float sk = -.30+.05*sin(T*.07)-.05*prog; vec2 s = vec2(q.x,q.y+(q.x-as*.5)*sk); 
  float ca = mix(as*.40,as*.43,open); float sf = mix(.10,.34,clamp((as*.75-q.x)*.75+.1,0.,1.)); float op = .56+.05*sin(T*.19)+.10*bass*play;
  float mu = 1.-smoothstep(.010,.004,abs(s.x-ca-.03-.02*prog))*.85; // переплёт рамы
  float L = slat(s,W,sf,op)*win(s,vec2(ca,.42),vec2(as*.36,.40),.030)*mu; float cord = smoothstep(.0035,.0012,abs(s.x-ca+as*.19))+smoothstep(.0035,.0012,abs(s.x-ca-as*.24)); L *= 1.-.55*min(cord,1.);
  float fall = mix(.42,1.,smoothstep(0.,as*.85,q.x))*(1.-.35*q.y); vec3 lc = mix(ac,vec3(1.,.93,.84),.24); vec3 col = vec3(.011,.011,.015)*(.7+.6*b1);
  col += lc*L*fall*rel*.40*pw*(.90+.35*bass); col += ac*.030*exp(-length((q-vec2(ca,.42))*vec2(.9,1.2))*2.2)*pw;
  // раз в полминуты мимо проезжает машина: второй свет скользит по стене навстречу
  { float t = fract(T/31.+.62), x = mix(as*1.4,-as*.5,t); vec2 v = vec2(q.x,q.y-(q.x-as*.5)*(.16+.10*t)); float c = slat(v+vec2(0.,.013),W*1.25,.30,.50)*exp(-sq((q.x-x)*2.3))*smoothstep(.95,.35,q.y)*smoothstep(0.,.08,t)*smoothstep(1.,.92,t); col += mix(ac2,vec3(1.),.18)*c*rel*.27*pw*play; }
  // дым в лучах
  { vec2 a = vec2(q.x*.93+q.y*.36,q.y*.93-q.x*.36+.30*as); float bm = .5+.5*cos(a.y/W*PI*1.1); float sm = F(vec2(q.x*2.1-T*.018,q.y*3.0+T*.012)+F2(q*3.+T*.02)*.9); float reg = smoothstep(as*.12,as*1.0,q.x)*smoothstep(1.02,.25,q.y); col += lc*sq(sm)*(.30+.85*bm*bm)*reg*.21*hz0*(1.+.5*mid)*mix(.7,1.,pw*.5);
    vec2 g = p/46.+vec2(T*.05,-T*.03); vec2 id = floor(g), rr = H2(id); float b = H(id+6.); vec2 dd = (g-id-.2-.6*rr-.12*vec2(sin(T*.4+b*30.),cos(T*.3+b*20.)))*46.; col += lc*step(.72,b)*smoothstep(1.5,.2,length(dd))*reg*(.25+.75*bm)*.30*min(hz0,1.); }
  // тень обложки на стене
  { vec2 e = p-box.xy-vec2(-34.,40.); col *= 1.-.80*smoothstep(46.,-30.,sdB(e,box.zw,rad+10.))*open*shown; }
  col *= mix(.44,1.-.50*smoothstep(as*.60,as*.86,q.x),open); col *= mix(1.,.42,smoothstep(.72,1.,q.y));
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`,
};
