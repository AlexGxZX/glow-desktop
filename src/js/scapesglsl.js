// Glow для ПК — scapesglsl.js: рисунок стилей Morning Haze, Halo и Sunset. p — точка окна в пикселях CSS, y вниз.
// box — обложка (центр и половины сторон), wa/ws — возраст и сила последних четырёх волн от ударов, hz — высота горизонта,
// shown — видна ли обложка: без неё (текст на весь экран) свет вокруг её места гаснет.

export const SCAPE_HEAD = `
out vec4 o;
uniform vec2 R, ms; uniform vec4 box, wa, ws; uniform float px, rad, T, bass, mid, high, prog, play, open, shown, hz, sp[16];
uniform vec3 ac, ac2, kn; uniform sampler2D art, trail;
const float PI = 3.14159265;
float H(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 H2(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float V(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.); return mix(mix(H(i),H(i+vec2(1,0)),f.x),mix(H(i+vec2(0,1)),H(i+vec2(1,1)),f.x),f.y); }
const mat2 M = mat2(.8,.6,-.6,.8);
float F(vec2 p){ float s = 0., a = .5; for (int i=0;i<4;i++){ s += a*V(p); p = M*p*2.03+7.1; a *= .5; } return s/.9375; }
float F2(vec2 p){ return (V(p)*.66+V(M*p*2.1+3.)*.34); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c,s,-s,c); }
float sdB(vec2 p, vec2 b, float r){ vec2 q = abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float sq(float x){ return x*x; }
float lum(vec3 c){ return dot(c,vec3(.3,.55,.15)); }
vec3 sat(vec3 c, float k){ return max(mix(vec3(lum(c)),c,k),0.); }
vec3 up(vec3 c, float t){ float m = max(c.r,max(c.g,c.b)); return c*min(4.,t/max(m,.12)); }
// цвет того края обложки, который ближе к точке; дальше — цвет обложки в целом
vec3 glowOf(vec2 p, out float d){
  vec2 e = p-box.xy, h = box.zw; d = max(sdB(e,h,rad),0.);
  vec2 uv = clamp(e/(h+d*.7)*.5+.5,.05,.95);
  return mix(textureLod(art,uv,2.).rgb, textureLod(art,vec2(.5),4.).rgb, max(clamp(d/900.,0.,.6),1.-shown));
}
vec3 dn(vec2 fc){ return vec3((fract(52.9829189*fract(dot(fc,vec2(.06711056,.00583715))))-.5)/220.); }
`;

export const SCAPE_FS = {

haze: `
float ridge(float x, float s){ return V(vec2(x*1.1,s))*.55+V(vec2(x*2.9,s+4.))*.28+V(vec2(x*7.3,s+9.))*.12+V(vec2(x*19.,s))*.05; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px, uv = p/R; float as = R.x/R.y, x = uv.x*as;
  float d; vec3 l = up(sat(glowOf(p,d),.9),1.);
  vec3 tnt = up(sat(textureLod(art,vec2(.5),4.).rgb,.9),1.);
  float br = .5+.5*sin(T*.22);
  vec3 blue = mix(vec3(.70,.815,.915),tnt,.08), peach = mix(vec3(1.,.835,.735),tnt,.10), cream = vec3(1.,.955,.90);
  float g = uv.y+.16*(F2(vec2(x*.8-T*.012,uv.y*1.4))-.5);
  vec3 sky = mix(blue, peach, smoothstep(.02,.56,g)); sky = mix(sky, cream, smoothstep(.36,.78,g)*.75);
  // солнце поднимается вместе с песней
  vec2 sn = mix(vec2(.80*as,mix(.40,.15,prog)), vec2(.80*as,mix(.44,.15,prog)), open); float sd = length(vec2(x,uv.y)-sn), sr = .058;
  sky += vec3(1.,.80,.58)*(exp(-sd*3.6)*(.24+.10*bass)+exp(-sd*11.)*.24);
  sky = min(sky,vec3(1.,.985,.955)); vec3 col = mix(sky, vec3(1.,.995,.97), smoothstep(sr+.012,sr-.008,sd)*.92);
  // перистые облака
  float ci = smoothstep(.52,.86,F(vec2(x*1.1+T*.01,uv.y*5.2)+2.)); col = mix(col, vec3(1.), ci*.42*smoothstep(.55,.05,uv.y));
  // пять гряд: дальние растворены, у подножия каждой лежит туман
  for (int i=0;i<5;i++){
    float fi = float(i), dp = fi/4., base = mix(.50,.97,dp)+.02*open, amp = mix(.13,.24,dp);
    float xx = x*mix(1.5,.75,dp)+fi*5.3+ms.x*(.01+.05*dp);
    float y = base-ridge(xx,fi*3.7)*amp;
    float cr = V(vec2(xx*46.,fi)); y -= (cr*cr*.006+V(vec2(xx*118.,fi+3.))*.0036+V(vec2(xx*290.,fi+5.))*.0022)*(.35+dp);
    float m = smoothstep(-.0016,.0016,uv.y-y), dw = max(uv.y-y,0.);
    vec3 hc = mix(vec3(.72,.79,.88),vec3(.31,.41,.52),dp); hc = mix(hc, peach*.92, .30*(1.-dp)); hc = mix(hc,hc*(tnt*.4+.66),.25);
    // склон: рёбра и осыпи видны, пока их не закрыл туман
    vec2 rk = vec2(xx*9.+dw*14.,dw*34.+fi*3.); float r1 = F(rk), r2 = F(rk+vec2(.12,-.06)); float shd = clamp((r1-r2)*3.2+.5,0.,1.); hc *= mix(1.,mix(.84,1.13,shd),exp(-dw*13.)*(.35+.65*dp)); hc += vec3(1.,.82,.64)*smoothstep(.0035,0.,dw)*.10*(1.-dp);
    float fog = 1.-exp(-dw*mix(17.,6.5,dp)); fog = clamp(fog+(F2(vec2(xx*1.3-T*(.02+.03*dp),uv.y*3.4+fi))-.5)*.55*(1.+.5*mid),0.,1.);
    hc = mix(hc, mix(cream,vec3(.93,.95,.975),.45), fog*.93);
    hc = mix(hc, vec3(.95,.955,.955), .42*(1.-open)*dp); col = mix(col, hc, m*mix(.86,.98,dp));
  }
  // пелена дышит вместе с голосом, курсор её разгоняет
  float v = F(vec2(x*1.5-T*.022,uv.y*2.6+T*.006)); float tr = texture(trail,uv).r;
  float veil = smoothstep(.30,.82,v+.10*(mid-.3)*play)*smoothstep(.20,.62,uv.y)*.62*(1.-.8*tr);
  col = mix(col, vec3(1.,.985,.965), veil);
  col = mix(col, mix(vec3(1.),l,.45), exp(-d/170.)*(.34+.25*bass)*mix(.4,1.,open)*shown);
  o = vec4(col+dn(gl_FragCoord.xy),1.);
}`,

halo: `
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px, e = p-box.xy; float an = atan(e.y,e.x), t = an/(2.*PI)+.5;
  float d0; vec3 l = up(sat(glowOf(p,d0),1.35),1.); l = mix(l,vec3(1.),.10);
  vec3 col = vec3(.012,.012,.016); float aa = .75/px, sm = max(rad,box.z*.12);
  // контуры света вокруг обложки: каждый слушает свою полосу звука
  float gap = mix(46.,15.,open), first = mix(60.,34.,open);
  float sum = 0., soft = 0.;
  for (int i=0;i<22;i++){
    float fi = float(i), k = fi/21.; float r = first+gap*fi*(1.+fi*mix(.05,.045,open));
    float s = sp[i%16], bend = (sin(an*3.+fi*.55+T*.35)*.55+sin(an*5.-fi*.8-T*.5)*.45)*s*mix(12.,8.,open)*(.35+k);
    float d = sdB(e,box.zw+r,sm+r)-bend-s*8.;
    float w = .9-.25*k, ln = smoothstep(w*.5+aa,w*.5-aa*.2,abs(d));
    float run = fract(t*(mod(fi,2.)<1.?1.:-1.)+T*(.030+.012*H(vec2(fi,1.)))+H(vec2(fi,3.))); // огонёк бежит по линии
    float comet = pow(max(run,0.),18.)*(.45+1.5*s)+smoothstep(.995,1.,run)*.4;
    float b = (.17+.60*s)*pow(max(1.-k,0.),1.9)+comet*(1.-k*.7)*(.35+.65*play);
    sum += ln*b; soft += exp(-abs(d)/(5.+12.*s))*b*.13;
  }
  for (int i=0;i<4;i++){ float d = d0-wa[i]*430.; float b = ws[i]*exp(-wa[i]*1.5); sum += smoothstep(1.+aa,.4,abs(d))*b*.7; soft += exp(-abs(d)/16.)*b*.10; }
  float far = mix(exp(-d0/900.)*.36, 1.-.62*smoothstep(box.x+box.z+140.,box.x+box.z+330.,p.x), open); far *= 1.-.90*open*smoothstep(box.z+44.,box.z+70.,e.y)*smoothstep(box.z*1.12,box.z*.8,abs(e.x))*smoothstep(box.z+230.,box.z+170.,e.y);
  sum = max(sum,0.); soft = max(soft,0.); col += l*(sum*far+soft*far); col += l*exp(-d0/(60.+80.*bass))*(.05+.10*bass)*open*shown;
  // min и max заодно отсекают «не число»: видеокарта показала бы его белым
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy)*.7,1.);
}`,

sunset: `
vec3 key(int i, int j){ // зенит, середина, горизонт, солнце
  if (j==0) return i==0?vec3(.300,.245,.480):i==1?vec3(.215,.170,.400):i==2?vec3(.135,.112,.315):i==3?vec3(.068,.080,.230):vec3(.022,.038,.115);
  if (j==1) return i==0?vec3(.730,.370,.440):i==1?vec3(.660,.270,.410):i==2?vec3(.470,.200,.400):i==3?vec3(.250,.150,.355):vec3(.070,.095,.235);
  if (j==2) return i==0?vec3(.930,.545,.300):i==1?vec3(.910,.420,.260):i==2?vec3(.880,.360,.290):i==3?vec3(.600,.260,.380):vec3(.185,.190,.370);
  return i==0?vec3(1.,.93,.74):i==1?vec3(1.,.84,.56):i==2?vec3(1.,.66,.42):i==3?vec3(1.,.50,.42):vec3(.60,.62,.80); }
vec3 K(int j){ float s = prog<.30?prog/.30:prog<.55?1.+(prog-.30)/.25:prog<.75?2.+(prog-.55)/.20:3.+(prog-.75)/.25; int i = int(min(floor(s),3.)); return mix(key(i,j),key(i+1,j),smoothstep(0.,1.,clamp(s-float(i),0.,1.))); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px; float u = R.y, hy = hz, x = p.x/u;
  vec3 z = K(0), m = K(1), h = K(2), s = K(3); vec3 t = up(sat(textureLod(art,vec2(.5),4.).rgb,1.3),1.); z = mix(z,z*(t*1.1+.25),.30); m = mix(m,m*(t*.9+.35),.34); h = mix(h,h*(t*.6+.55),.22);
  float night = smoothstep(.62,1.,prog), sink = clamp(prog/.74,0.,1.);
  bool sea = p.y>hy; float yy = sea?2.*hy-p.y:p.y; float rp = 0.;
  if (sea){ float dp = (p.y-hy)/max(R.y-hy,1.); float fr = mix(260.,34.,sqrt(max(dp,0.))); rp = (F2(vec2(x*fr*.35/(.3+dp),(p.y-hy)/(3.+dp*13.)-T*(.9+.6*bass)))-.5); yy += rp*(10.+60.*dp); }
  float v = clamp(yy/max(hy,1.),0.,1.);
  vec2 sc = vec2(mix(.72,.615,open)*R.x/u, (hy-mix(mix(.40,.62,open),-.075,sink)*hy)/u); float sr = .050; vec2 sp_ = vec2(x+rp*.05,yy/u)-sc; float sd = length(sp_);
  vec3 col = mix(z,m,smoothstep(0.,.62,v)); col = mix(col,h,smoothstep(.42,1.,v)); col = mix(col,s,pow(max(v,0.),9.)*.35*(1.-night));
  float day = 1.-smoothstep(.66,.86,prog);
  col += s*(exp(-sd*2.8)*(.20+.12*bass)+exp(-sd*9.)*.30+exp(-max(sd-sr,0.)*34.)*.42)*day*mix(.35,1.,open);
  // звёзды: проступают по одной
  if (!sea && night>0.){ vec2 g = p/38.; vec2 id = floor(g), r = H2(id), f = (g-id-.2-.6*r)*38.; float b = H(id+3.); float on = smoothstep(b*.9,b*.9+.12,night)*step(.45,H(id+8.)); float tw = .65+.35*sin(T*(1.+3.*b)+b*40.)+.4*high; float r0 = mix(.55,1.35,pow(max(b,0.),6.)); col += vec3(.90,.93,1.)*on*tw*smoothstep(r0+.75,r0-.3,length(f))*(1.-smoothstep(.60,.98,v))*(.35+.65*b);
    vec2 mw = rot(-.6)*vec2(x-.9,p.y/u-.25); col += vec3(.20,.22,.38)*exp(-mw.y*mw.y*42.)*F(mw*vec2(3.,9.)+3.)*.40*night; }
  // диск садится за горизонт; ночью на его месте встаёт месяц
  float disc = smoothstep(sr+.0030,sr-.0030,sd); col = min(col,vec3(1.)); float lb = sqrt(max(1.-sd*sd/(sr*sr),0.)); vec3 dc = mix(min(s*1.10+.04,1.),vec3(1.,.985,.94),(.55+.45*lb)*mix(.95,.40,sink)); dc = mix(dc,mix(h,s,.6)*1.12,smoothstep(-.2,1.1,sp_.y/sr)*.65*sink); if (!sea) col = mix(col, dc, disc*day*step(p.y,hy)*open);
  vec2 mc = vec2(mix(.86,.52,open)*R.x/u,mix(1.1,.19,smoothstep(.80,1.02,prog))*hy/u); float md = length(vec2(x,yy/u)-mc), mo; { vec2 mq = (vec2(x,yy/u)-mc)/.0225; float mz = sqrt(max(1.-dot(mq,mq),0.)); vec3 mn = vec3(mq,mz); float ma = .72+.42*smoothstep(.62,.38,F(mn.xy*1.7+3.))+.16*(F(mn.xy*6.)-.5); mo = smoothstep(1.03,.97,length(mq))*ma*(.10+.90*smoothstep(-.12,.45,dot(mn,normalize(vec3(.75,-.25,.42)))))*.92; } col += vec3(.92,.94,1.)*mo*night*(sea?.25:1.); col += vec3(.50,.56,.85)*exp(-md*11.)*.22*night;
  // облака грядами: снизу их греет солнце, сверху они уже в тени
  for (int i=0;i<3;i++){ float fi = float(i), cy = mix(.30,.80,fi/2.); vec2 c = vec2(x*mix(1.0,2.4,fi/2.)+T*.0045*(1.+fi)+fi*9., (v-cy)*mix(7.,20.,fi/2.)); c += .16*vec2(F2(c*3.1),F2(c*3.1+5.)); float n = F(c+vec2(0.,fi))*.90+.10*V(c*vec2(17.,11.)), n2 = F(c+vec2(.05,.34)); float env = exp(-sq((v-cy)*mix(5.,9.,fi/2.))); float k = smoothstep(.50,.74,n*(.55+.55*env)); float litc = clamp((n-n2)*3.2+.42,0.,1.);
    vec3 cc = mix(mix(z,m,.55)*.80, mix(h,s,.42)*1.05, litc*mix(1.,.16,night)); cc += s*exp(-sd*4.5)*.35*litc*day; col = mix(col,cc,k*(1.-.80*disc*day*open)*mix(.42,.78,fi/2.)*(sea?.55:1.)); }
  if (sea){ float dp = (p.y-hy)/max(R.y-hy,1.); col *= mix(.80,.34,pow(max(dp,0.),.7)); col = mix(col,z*.55,.30*dp);
    float w = .018+.17*dp, gx = abs(x-sc.x)/w; float gls = exp(-gx*gx*.8)*smoothstep(.06,.42,rp+.10+.18*high); col += s*gls*(.62-.35*dp)*day*(1.+.7*bass);
    float mg = exp(-sq((x-mc.x)/(.012+.09*dp)))*smoothstep(.10,.42,rp+.06); col += vec3(.72,.78,1.)*mg*.42*night;
    col += h*exp(-(p.y-hy)/3.)*.35; }
  else col = mix(col, h*1.05, exp(-(hy-p.y)/(u*.030))*.40);
  // берег с огоньками: зажигаются к ночи
  float ry = hy-u*(.010+.034*V(vec2(x*3.1,1.))*V(vec2(x*9.,3.))+.004*V(vec2(x*60.,3.)))*smoothstep(.62,.05,p.x/R.x); 
  if (p.y>ry && p.y<=hy){ col = mix(z*.42,m*.34,.3); vec2 g = vec2(p.x/11.,p.y/6.); vec2 id = floor(g); float on = step(.80,H(id))*step(ry+4.,p.y); col += vec3(1.,.72,.36)*on*smoothstep(.32,.10,length(fract(g)-.5))*smoothstep(.55,.90,prog+H(id+4.)*.2-.1); }
  col *= mix(.72,1.-.30*smoothstep(.62,.86,p.x/R.x)*(1.-night)-.20*smoothstep(.45,.0,p.x/R.x)*smoothstep(.35,.75,v)*(1.-night),open);
  o = vec4(col+dn(gl_FragCoord.xy),1.);
}`,
};
