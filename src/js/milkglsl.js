// Glow для ПК — milkglsl.js (2.1): картины визуализатора. Идея из MilkDrop: кадр подаётся сам себе на вход,
// чуть сдвинутый и повёрнутый, а музыка каждый раз подмешивает в него новые линии. Картины свои, цвета — из обложки.
//
// Что описывает картина:
//   mood  — когда уместна: calm (тихие места), mid, loud (припев, дроп), rage (только крик и ярость);
//   tags  — о чём она: образы и чувства из soul.js с весом; по ним картина подбирается под смысл песни;
//   keep  — сколько прошлого кадра остаётся за 1/60 с;
//   flow  — GLSL: откуда взять точку p прошлого кадра (p: середина экрана 0, по высоте −1…1);
//   comp  — GLSL: как показать готовый кадр (c — цвет в точке p), необязательно;
//   draw  — что рисует музыка: список [вид, параметры] для Milk._draw.
// U.. в тексте: K — шаг времени в кадрах 1/60, T — время, S — пройденный «путь» (растёт быстрее, когда громко).

export const MILK_HEAD = `
in vec2 v; out vec4 o;
uniform sampler2D prev, soft, haze, lut, cover;
uniform vec2 px; uniform vec4 q; uniform float asp, K, T, S, k;
uniform float kick, bass, snare, hat, voice, keys, level, build, rage, sad, joy, dark;
#define PI 3.14159265
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i=0;i<4;i++){ s += a*vn(p); p = p*2.03+17.1; a *= .5; } return s; }
vec2 curl(vec2 p){ float e = .06; return vec2(fbm(p+vec2(0,e))-fbm(p-vec2(0,e)), fbm(p-vec2(e,0))-fbm(p+vec2(e,0)))/(2.*e); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c,-s,s,c); }
vec2 cmul(vec2 a, vec2 b){ return vec2(a.x*b.x-a.y*b.y, a.x*b.y+a.y*b.x); }
vec2 uvOf(vec2 p){ return p/vec2(asp,1.)*.5+.5; }
vec3 pal(float x){ return textureLod(lut, vec2(fract(x),.5), 0.).rgb; }
float lum(vec3 c){ return dot(c, vec3(.3,.55,.15)); }
// край кадра мягко уходит в темноту, чтобы не тянулись полосы
float edge(vec2 u){ vec2 d = min(u, 1.-u); return smoothstep(-.004,.012,min(d.x,d.y)); }
vec3 was(vec2 p){ vec2 u = uvOf(p); return textureLod(prev,u,0.).rgb*edge(u); }
vec3 glow(vec2 p){ return textureLod(soft, uvOf(p), 0.).rgb; }
vec3 fog(vec2 p){ return textureLod(haze, uvOf(p), 0.).rgb; }
// переход между картинами: новая проступает пятнами, а не растворяется
float mask(vec2 p){ return k >= 1. ? 1. : smoothstep(0.,.22, k*1.22-(.55*vn(p*2.6+q.xy*9.)+.45*vn(p*7.+q.zw*5.))); }
`;

export const MILK = {
  smoke: {
    name: 'Дым', mood: 'calm', tags: { dark: 0.5, alone: 0.7, sad: 0.4, dream: 0.4 }, keep: 0.987,
    flow: 'p = p*(1.-.0018*K) + curl(p*1.25+vec2(q.x*9.,S*.16))*.0062*K*(.6+.9*bass) - vec2(0.,.0016*K);',
    comp: 'c = c*.8+glow(p)*.55; c += fog(p)*.35;',
    draw: [['wave', { amp: 0.34, w: 0.016, y: -0.12, hue: 0, by: 'voice' }], ['dust', { n: 26, hue: 0.4 }]],
  },
  aurora: {
    name: 'Сияние', mood: 'calm', tags: { winter: 0.7, sky: 0.7, tender: 0.4, dream: 0.5, night: 0.4 }, keep: 0.984,
    flow: 'float n = fbm(vec2(p.x*1.5+q.x*7.,S*.12)); p.y -= .0085*K*(.55+.9*n+.5*bass); p.x += (vn(vec2(p.x*2.1+q.y*5.,p.y*.7+S*.2))-.5)*.009*K; p.x *= 1.-.0008*K;',
    comp: 'float g = lum(glow(p)); c = c*.75+glow(p)*.5; c += pal(.1+p.y*.16+p.x*.05)*g*.28; c *= 1.-.35*smoothstep(-.2,1.1,p.y); c += pal(.55)*.035*(1.-smoothstep(-1.,.4,p.y));',
    draw: [['wave', { amp: 0.16, w: 0.02, y: -0.66, hue: 0.05, span: 1.15 }], ['wave', { amp: 0.12, w: 0.012, y: -0.78, hue: 0.45, span: 1.15, rev: true }], ['stars', { n: 18 }]],
  },
  jelly: {
    name: 'Медуза', mood: 'calm', tags: { sea: 0.8, dream: 0.6, tender: 0.3 }, keep: 0.982,
    flow: 'float r = length(p), a = atan(p.y,p.x); r *= 1.-K*(.0052+.006*sin(r*7.-S*1.4+3.*sin(a*(2.+floor(q.x*4.))+S*.3))*(.5+bass)); a += .0026*K*sin(S*.23+r*2.); p = vec2(cos(a),sin(a))*r;',
    comp: 'c = c*.85+glow(p)*.6;',
    draw: [['ring', { r: 0.34, amp: 0.2, w: 0.013, hue: 0.1, by: 'voice' }], ['ring', { r: 0.2, amp: 0.1, w: 0.008, hue: 0.5, rev: true }]],
  },
  mercury: {
    name: 'Ртуть', mood: 'calm', tags: { night: 0.4, dark: 0.3, broken: 0.3 }, keep: 0.988,
    flow: 'p = rot(.0011*K*sin(S*.2))*p*(1.-.0026*K) + curl(p*1.7+q.yz*8.+S*.07)*.0052*K*(.5+bass);',
    // яркость — это высота: считаем наклон и освещаем, как каплю металла
    comp: `vec2 e = vec2(.011,0.); float hL = lum(glow(p-e.xy)), hR = lum(glow(p+e.xy)), hD = lum(glow(p-e.yx)), hU = lum(glow(p+e.yx)), h = lum(glow(p));
      vec3 n = normalize(vec3((hL-hR)*3.4,(hD-hU)*3.4,.62)); vec3 l = normalize(vec3(cos(S*.2)*.6,.7,.75));
      float sp = pow(max(0.,dot(reflect(-l,n),vec3(0,0,1))),26.), f = pow(1.-n.z,2.);
      c = pal(.08+n.x*.22+n.y*.16+S*.01)*(.05+.62*max(0.,dot(n,l)))*smoothstep(.0,.35,h+.05) + pal(.6+n.y*.3)*f*.9 + vec3(1.,.97,.93)*sp*(.55+.4*voice);`,
    draw: [['ring', { r: 0.42, amp: 0.24, w: 0.03, hue: 0.2 }], ['blob', { n: 5, r: 0.5, size: 0.1, hue: 0.3 }]],
  },
  galaxy: {
    name: 'Галактика', mood: 'mid', tags: { sky: 1, night: 0.4, alone: 0.3, dream: 0.4 }, keep: 0.985,
    flow: 'float r = length(p); p = rot(K*(.004+.013/(.35+r*2.2))*(.7+.6*bass))*p*(1.-.0034*K);',
    comp: 'float r = length(p); c = c*1.02+glow(p)*.45+fog(p)*.35; c += mix(pal(.05),vec3(1.),.55)*exp(-r*r*46.)*(.5+.5*bass);',
    draw: [['arms', { n: 44, arms: 3, hue: 0 }], ['ring', { r: 0.13, amp: 0.1, w: 0.008, hue: 0.65 }], ['stars', { n: 8 }]],
  },
  threads: {
    name: 'Нити', mood: 'mid', tags: { city: 0.3, joy: 0.2, angry: 0.2 }, keep: 0.962,
    flow: 'p.y = p.y*(1.-.004*K) - .0065*K*sign(p.y)*(.35+.9*bass); p.x *= 1.-.0012*K;',
    comp: 'c = c+glow(p)*.7;',
    draw: [['wave', { amp: 0.62, w: 0.006, y: 0, hue: 0, span: 1.05 }], ['wave', { amp: 0.42, w: 0.005, y: 0, hue: 0.33, span: 1.05, rev: true }], ['wave', { amp: 0.24, w: 0.005, y: 0, hue: 0.66, span: 1.05 }]],
  },
  petals: {
    name: 'Калейдоскоп', mood: 'mid', tags: { love: 0.5, summer: 0.8, tender: 0.5, joy: 0.4, dream: 0.3 }, keep: 0.978,
    flow: 'p = rot(.0042*K*(q.x>.5?1.:-1.))*p*(1.-.0085*K*(.6+.8*bass)) + curl(p*1.6+q.zw*6.)*.0026*K;',
    comp: `float n = 5.+floor(q.y*4.), a = atan(p.y,p.x)+S*.05, r = length(p); a = abs(mod(a,2.*PI/n)-PI/n);
      vec2 u = rot(S*.09)*(vec2(cos(a),sin(a))*r)*.86; c = was(u)*.95+glow(u)*.6; c *= 1.-.25*smoothstep(.7,1.7,r);`,
    draw: [['wave', { amp: 0.4, w: 0.012, y: 0.1, hue: 0, span: 0.8 }], ['poly', { n: 3, r: 0.3, w: 0.012, hue: 0.4, spin: 0.7 }], ['blob', { n: 4, r: 0.55, size: 0.05, hue: 0.7 }]],
  },
  honey: {
    name: 'Соты', mood: 'mid', tags: { summer: 0.6, joy: 0.4, city: 0.2 }, keep: 0.98,
    flow: 'p = rot(-.0022*K)*p*(1.-.0062*K*(.5+bass)) + curl(p*1.1+S*.1+q.xy*6.)*.0036*K;',
    comp: `float sc = 8.5; vec2 s = vec2(1.,1.7320508), g = p*sc+q.zw*4., a = mod(g,s)-s*.5, b = mod(g-s*.5,s)-s*.5, d = dot(a,a)<dot(b,b)?a:b, id = (g-d-q.zw*4.)/sc;
      vec2 ad = abs(d); float e = max(ad.x,dot(ad,s*.5)), hh = lum(glow(id)); vec3 base = glow(id)*1.25+was(id)*.35;
      float rim = smoothstep(.5,.44,e), bev = smoothstep(.32,.49,e); vec2 n = d/max(e,.01);
      c = base*rim*(1.-.55*bev) + base*bev*rim*max(0.,dot(normalize(n+1e-4),vec2(-.5,.86)))*1.5 + fog(p)*.12*(1.-rim); c += vec3(1.)*pow(hh,3.)*.3*rim;`,
    draw: [['ring', { r: 0.4, amp: 0.3, w: 0.03, hue: 0 }], ['blob', { n: 6, r: 0.8, size: 0.09, hue: 0.35 }]],
  },
  shards: {
    name: 'Осколки обложки', mood: 'mid', tags: { broken: 1, love: 0.1, angry: 0.4 }, keep: 0.976,
    flow: 'float a = atan(p.y,p.x), r = length(p); float n = 6.; float w = floor(a/(2.*PI)*n+.5)/n*2.*PI; p -= vec2(cos(w),sin(w))*.0072*K*(.5+1.1*bass); p = rot(.0016*K)*p*(1.-.003*K);',
    comp: 'c = c*.95+glow(p)*.3;',
    draw: [['cover', { r: 0.34, hue: 0 }], ['ring', { r: 0.5, amp: 0.1, w: 0.006, hue: 0.4 }]],
  },
  hole: {
    name: 'Чёрная дыра', mood: 'mid', tags: { death: 1, dark: 0.8, alone: 0.5, sky: 0.3 }, keep: 0.984,
    flow: 'float r = length(p*vec2(1.,1.)); p = rot(-K*.0105/(.12+r*r*2.4)*(.6+.6*bass))*p*(1.+.0052*K/(.35+r));',
    comp: `float r = length(p), R = .235+.012*bass; vec2 d = p/max(r,.001); float bend = R*R*.62/max(r-R*.55,.02);
      vec2 u = p-d*bend; c = was(u)*1.05+glow(u)*.55; float ring = exp(-pow((r-R*1.07)/.012,2.))+.35*exp(-pow((r-R*1.22)/.03,2.));
      c *= smoothstep(R*.97,R*1.05,r); c += mix(pal(.1),vec3(1.),.6)*ring*(.55+.6*voice)*(.75+.35*d.x);`,
    draw: [['arms', { n: 30, arms: 2, hue: 0.1, far: 1.25 }], ['wave', { amp: 0.14, w: 0.01, y: 0, hue: 0.55, span: 1.1 }]],
  },
  tunnel: {
    name: 'Тоннель', mood: 'loud', tags: { road: 0.6, dark: 0.4, night: 0.3, city: 0.3, angry: 0.6 }, keep: 0.972,
    flow: 'float r = length(p); p = rot(.006*K*sin(S*.31+r*1.5))*p*(1.-K*(.013+.016*bass)) ; p += vec2(sin(S*.4),cos(S*.33))*.0022*K;',
    comp: 'float r = length(p); c = c*1.02+glow(p)*.5; c *= smoothstep(.0,.16,r)*.85+.15;',
    draw: [['ring', { r: 0.13, amp: 0.13, w: 0.009, hue: 0, by: 'kick' }], ['poly', { n: 4, r: 0.2, w: 0.007, hue: 0.5, spin: 1.1 }]],
  },
  nova: {
    name: 'Сверхновая', mood: 'loud', tags: { sky: 0.7, joy: 0.4, fire: 0.4, summer: 0.4 }, keep: 0.966,
    flow: 'float a = atan(p.y,p.x), n = vn(vec2(a*3.5+q.x*20.,S*.25))+.5*vn(vec2(a*11.,S*.4)); p *= 1.-K*(.011+.026*n*(.35+.9*bass));',
    comp: 'float r = length(p); c = c*1.02+glow(p)*.55+fog(p)*.4; c += mix(pal(.02),vec3(1.),.6)*exp(-r*r*(30.-12.*bass))*(.35+.5*bass);',
    draw: [['burst', { n: 46, hue: 0 }], ['ring', { r: 0.15, amp: 0.2, w: 0.01, hue: 0.3 }]],
  },
  star: {
    name: 'Неоновая звезда', mood: 'loud', tags: { party: 0.8, sky: 0.4, joy: 0.6, angry: 0.15 }, keep: 0.968,
    flow: 'p = rot(K*.0052*sin(S*.27))*p*(1.-K*(.0095+.014*bass));',
    comp: 'c = c+glow(p)*.75;',
    draw: [['star', { n: 5, r: 0.4, w: 0.012, hue: 0, spin: 0.5 }], ['star', { n: 5, r: 0.22, w: 0.008, hue: 0.45, spin: -0.8 }], ['stars', { n: 10 }]],
  },
  grid: {
    name: 'Ночная трасса', mood: 'loud', tags: { road: 1, city: 0.8, night: 0.6 }, keep: 0.93,
    flow: 'p = p*(1.-.002*K);',
    comp: `float hz = .06, y = hz-p.y; vec3 sky = c*.95+glow(p)*.6+fog(p)*.25; float sun = length((p-vec2(0.,.30))*vec2(1.,1.)), R = .33+.02*bass;
      float cut = step(.0,sin((p.y-.02)*62.)+(p.y-.02)*5.5); vec3 sc = mix(pal(.5),pal(.08),smoothstep(0.,.62,p.y));
      sky += sc*smoothstep(R,R-.008,sun)*cut*1.05 + sc*exp(-max(0.,sun-R)*7.)*.32; sky += pal(.7)*.05;
      float z = .24/max(y,.004), fade = exp(-z*.16); vec2 g = vec2(p.x*z*2.2, z*1.4+S*1.5); vec2 w = fwidth(g)*1.1; vec2 ln = smoothstep(w+.03,vec2(0.),abs(fract(g)-.5));
      float road = max(ln.x,ln.y); vec3 fl = pal(.35+.1*sin(z))*road*fade*(.55+.9*kick) + pal(.35)*fade*.07 + sc*exp(-abs(p.x)*3.2)*exp(-y*3.)*.25;
      c = y > 0. ? fl : sky; c += pal(.1)*exp(-abs(y)*46.)*(.5+.5*voice);`,
    draw: [['wave', { amp: 0.34, w: 0.007, y: 0.14, hue: 0.7, span: 1.1, up: true }], ['stars', { n: 6, top: true }]],
  },
  coral: {
    name: 'Коралл', mood: 'loud', tags: { sea: 0.6, war: 0.2, angry: 0.5 }, keep: 0.99,
    // картинка сама отталкивается от своего размытия — растут узоры, как у коралла
    flow: 'p = rot(.0013*K)*p*(1.-.0038*K*(.6+.9*bass));',
    paint: 'vec3 g = glow(p); float a0 = lum(c), g0 = lum(g); c += (g/max(g0,.02))*clamp(a0-g0,-.5,.5)*(.055+.035*kick)*K; c -= .006*K; c = max(c,0.); c *= min(1.,.72/max(lum(c),.001));',
    comp: 'vec2 e = vec2(.004,0.); float dx = lum(was(p+e.xy))-lum(was(p-e.xy)), dy = lum(was(p+e.yx))-lum(was(p-e.yx)); c = c*.8+glow(p)*.3+vec3(1.)*max(0.,dx*.4+dy*.9)*.4;',
    draw: [['wave', { amp: 0.34, w: 0.014, y: 0, hue: 0, span: 0.9 }], ['ring', { r: 0.55, amp: 0.2, w: 0.012, hue: 0.4 }], ['blob', { n: 4, r: 0.7, size: 0.05, hue: 0.7 }]],
  },
  julia: {
    name: 'Фрактал', mood: 'loud', tags: { dream: 0.6, dark: 0.2, party: 0.3 }, keep: 0.955,
    flow: `vec2 z = p*.98, s = vec2(-.42+.13*sin(S*.11+q.x*6.),.56+.09*cos(S*.13+q.y*6.)); vec2 w = cmul(z,z)*1.02+s; float t = 1.-pow(.93,K); p = mix(p*(1.-.004*K), w, .52*t+.0*T);
      `,
    comp: 'c = c*1.05+glow(p)*.55; ',
    draw: [['ring', { r: 0.62, amp: 0.24, w: 0.014, hue: 0 }], ['ring', { r: 0.3, amp: 0.16, w: 0.01, hue: 0.45, rev: true }], ['blob', { n: 3, r: 0.4, size: 0.05, hue: 0.7 }]],
  },
  rain: {
    name: 'Дождь по стеклу', mood: 'calm', keep: 0.972, tags: { rain: 1.2, sad: 0.9, alone: 0.5, night: 0.3, city: 0.3 },
    // цветные огни за мокрым стеклом стекают вниз
    flow: 'float col = floor(p.x*17.+q.x*9.), sp = .35+h21(vec2(col,q.y*31.)); p.y += K*.0052*sp*(.6+.7*bass); p.x += (vn(vec2(p.x*7.,p.y*3.+S*.1))-.5)*.0022*K;',
    comp: `vec2 off = vec2(0.); float wet = 0.; for (int i=0;i<3;i++){ float z = 4.5+float(i)*4.; vec2 g = vec2(p.x*z, p.y*z*.42); float cx = floor(g.x), rn = h21(vec2(cx,float(i)*7.+q.z*50.)); g.y += S*(.22+.5*rn)+rn*20.;
        vec2 cell = floor(g), f = fract(g)-.5; float r = h21(cell+float(i)*3.7); vec2 d = f-vec2((r-.5)*.5,-.15+.2*r); d.y *= 2.38*(d.y>0.?.75:1.); float R = .16+.17*r, dr = smoothstep(R,R*.35,length(d))*step(.35,r);
        float tr = .35*smoothstep(R*.8,R*.3,abs(d.x))*smoothstep(0.,.1,d.y)*smoothstep(1.7,.1,d.y)*step(.35,r); off += d*dr*.75+vec2(d.x*tr*.8,0.); wet = max(wet,max(dr,tr*.55)); }
      vec3 far = fog(p)*2.6+glow(p)*.8; c = mix(far, fog(p-off*2.2)*3.6+glow(p-off*1.6)*1.8, wet); c += wet*vec3(.75,.85,1.)*.09+fog(p-off)*wet*.45*step(.1,off.y+.12); c += pal(.55)*.02;`,
    draw: [['lamps', { n: 13, hue: 0 }], ['wave', { amp: 0.2, w: 0.012, y: -0.35, hue: 0.5, span: 1, by: 'voice' }]],
  },
  snow: {
    name: 'Метель', mood: 'calm', keep: 0.965, tags: { winter: 1.3, alone: 0.4, tender: 0.3, sad: 0.2 },
    flow: 'p += curl(p*.9+vec2(S*.09,q.x*7.))*.0036*K; p.y += .0026*K; p.x -= .0021*K*(1.+bass);',
    comp: `c = c*.7+glow(p)*.55+fog(p)*.4; float hz = -.52+.1*vn(vec2(p.x*1.3+q.x*9.,1.))+.05*vn(vec2(p.x*3.7,q.y*9.)); float land = smoothstep(hz+.012,hz-.012,p.y); c += pal(.55)*.05*(1.-land)*(1.-p.y*.4);
      c = mix(c, mix(pal(.5),vec3(.8,.88,1.),.6)*(.10+.30*exp(-(hz-p.y)*3.5))+fog(vec2(p.x,2.*hz-p.y))*.5, land);
      for (int i=0;i<4;i++){ float z = 3.5+float(i)*3.4; vec2 g = p*z+vec2(S*(.5+.12*float(i))+q.x*20., S*(.7+.1*float(i))+3.*vn(vec2(p.x*2.+float(i),S*.2))*.2); vec2 id = floor(g); float r = h21(id+float(i)*17.); vec2 d = fract(g)-.5-(vec2(r,h21(id+9.))-.5)*.7; c += vec3(.9,.95,1.)*smoothstep(.10+.05*r,.0,length(d))*step(.45,r)*(.65-.11*float(i))*(.75+.5*hat); }`,
    draw: [['wave', { amp: 0.26, w: 0.016, y: 0.18, hue: 0, by: 'voice' }], ['dust', { n: 18, hue: 0.4 }]],
  },
  waves: {
    name: 'Ночное море', mood: 'mid', keep: 0.95, tags: { sea: 1.4, night: 0.4, tender: 0.4, sad: 0.2, love: 0.2 },
    flow: 'p = p*(1.-.0016*K); p.x += .0012*K*sin(S*.2);',
    comp: `float hz = .08, y = hz-p.y; vec2 mo = vec2(.42*sin(q.x*6.3),.5); float md = length(p-mo); vec3 mc = mix(pal(.12),vec3(1.),.55);
      vec3 sky = c*.8+glow(p)*.4+pal(.55)*.05*(1.2-p.y)+mc*(smoothstep(.13,.122,md)*.95+exp(-md*4.2)*.3);
      float z = .3/max(y,.01), hgt = 0.; vec2 w = vec2(p.x*z*3.4,z*3.4+S*.75); hgt = fbm(w*.9)+.55*fbm(w*2.1+S*.3); float sw = .5+.9*bass; vec2 u = vec2(p.x+(hgt-.75)*.16*sw*min(1.,y*3.), hz+y*.85+(hgt-.75)*.12*sw);
      vec3 sea = (was(u)*.35+glow(u)*.65+fog(u)*.5)*.75+pal(.55)*.035; float path = exp(-pow((p.x-mo.x)/(.05+y*.42),2.)); float cr = smoothstep(.72,1.12,hgt+.18*kick); sea += mc*path*cr*.95+pal(.35)*cr*.10*(.5+voice); sea *= .55+.45*exp(-y*.8);
      c = y > 0. ? sea : sky; c += mc*exp(-abs(y)*60.)*.12;`,
    draw: [['wave', { amp: 0.3, w: 0.009, y: 0.26, hue: 0.1, span: 1.1 }], ['stars', { n: 7, top: true }], ['wave', { amp: 0.16, w: 0.006, y: 0.2, hue: 0.5, span: 1.1, rev: true }]],
  },
  heart: {
    name: 'Сердце', mood: 'mid', keep: 0.972, tags: { love: 1.5, tender: 1, sad: 0.15 },
    flow: 'float a = atan(p.y+.1,p.x); p = (p+vec2(0.,.06))*(1.-K*(.0075+.012*bass+.004*sin(a*3.+S)))-vec2(0.,.06); p += curl(p*1.4+q.xy*5.+S*.05)*.0022*K;',
    comp: 'c = c*.95+glow(p)*.7+fog(p)*.3;',
    draw: [['heart', { r: 0.36, w: 0.015, hue: 0 }], ['heart', { r: 0.2, w: 0.009, hue: 0.35 }], ['dust', { n: 8, hue: 0.6 }]],
  },
  flame: {
    name: 'Пламя', mood: 'loud', keep: 0.968, tags: { fire: 1.4, angry: 0.7, war: 0.5, rage: 0.5 },
    flow: 'float h = p.y+1.; p.y -= K*(.012+.013*bass+.012*rage)*(.55+.7*vn(vec2(p.x*3.+q.x*9.,S*.7))); p.x += (fbm(vec2(p.x*2.6,p.y*1.9-S*1.3)+q.xy*9.)-.47)*.034*K*(.35+h*.5); p.x *= 1.+.0022*K*h;',
    comp: `float h = lum(c)*.8+lum(glow(p))*.9; vec3 hot = mix(pal(.0),vec3(1.,.42,.08),.55); c = hot*smoothstep(.02,.75,h)*1.1+mix(pal(.12),vec3(1.,.78,.35),.6)*smoothstep(.45,1.3,h)*.9+vec3(1.,.95,.85)*smoothstep(1.1,2.1,h)*.7; c += hot*lum(fog(p))*.4;`,
    draw: [['wave', { amp: 0.16, w: 0.05, y: -0.93, hue: 0, span: 1.1, up: true }], ['embers', { n: 7 }]],
  },
  scream: {
    name: 'Крик', mood: 'rage', keep: 0.955, tags: { rage: 1.5, death: 0.3, angry: 0.3 },
    // рваная пасть: звук рвёт её края, всё вокруг разлетается от неё
    flow: 'float a = atan(p.y,p.x), n = vn(vec2(a*6.+q.x*20.,T*3.)); p *= 1.-K*(.018+.03*n*(.4+bass)); p = rot((n-.5)*.012*K)*p; p += (vec2(h21(vec2(floor(T*24.),1.)),h21(vec2(floor(T*24.),2.)))-.5)*.012*rage*K;',
    comp: `float a = atan(p.y,p.x), r = length(p*vec2(1.12,.82)), j = vn(vec2(a*5.+3.*sin(T*2.),T*7.))*.5+vn(vec2(a*17.,T*13.))*.35, R = .19+.10*voice+.05*kick+(j-.4)*.17;
      c = c*1.1+glow(p)*.55+fog(p)*.35; float hole = smoothstep(R-.015,R+.03,r); vec3 hot = mix(pal(.02),vec3(1.,.12,.06),.6); c = c*hole+hot*exp(-abs(r-R)*26.)*1.25+vec3(1.,.9,.85)*exp(-abs(r-R)*85.)*.9;`,
    draw: [['spikes', { n: 72, r: 0.26, amp: 0.55, w: 0.011, hue: 0 }], ['burst', { n: 30, hue: 0.1 }]],
  },
  rift: {
    name: 'Разлом', mood: 'rage', keep: 0.95, tags: { rage: 1.4, broken: 0.6, war: 0.5 },
    flow: 'float s = sign(p.y+.2*sin(p.x*3.+q.x*6.)); p.y -= s*K*(.011+.022*bass); p.x += (vn(vec2(p.y*9.,T*4.))-.5)*.03*K; float b = floor(p.y*9.+T*5.); p.x += (h21(vec2(b,floor(T*14.)))-.5)*.02*K*rage;',
    comp: `float y = p.y+.16*sin(p.x*2.3+q.x*6.)+(fbm(vec2(p.x*4.+q.y*9.,T*.9))-.47)*.5; float th = .012+.045*kick+.03*voice; vec3 hot = mix(pal(.05),vec3(1.,.16,.05),.55);
      vec2 u = p+vec2(0.,sign(y)*.05*kick); c = was(u)*1.05+glow(u)*.6; float br = abs(fbm(p*3.2+q.zw*8.)-.47); c += hot*smoothstep(.022,.0,br)*exp(-abs(y)*2.6)*(.35+.8*snare);
      c += hot*exp(-abs(y)/th*.35)*1.1+vec3(1.,.93,.88)*exp(-pow(y/th,2.))*1.3; c *= .75+.25*smoothstep(1.1,.2,abs(p.y));`,
    draw: [['bolts', { n: 4, hue: 0 }], ['wave', { amp: 0.7, w: 0.008, y: 0, hue: 0.1, span: 1.1 }]],
  },
  cage: {
    name: 'Помехи', mood: 'rage', keep: 0.93, tags: { rage: 1.3, city: 0.3, alone: 0.2, war: 0.2 },
    flow: 'float b = floor(p.y*7.+vn(vec2(floor(T*9.),2.))*6.), x = h21(vec2(b,floor(T*11.)))-.5; p.x += x*.07*K*(.3+rage)*step(.24,abs(x)); p *= 1.-.010*K*(1.+bass);',
    comp: `vec2 bl = floor(p*vec2(5.,9.)); float on = step(.80-.12*kick,h21(bl+floor(T*10.))); vec2 u = p+vec2((h21(bl+3.)-.5)*.5,0.)*on; vec3 g0 = texture(cover, clamp(uvOf(u*1.1),0.,1.)).rgb;
      c = was(u)*1.1+glow(u)*.6; float l = lum(g0); c += mix(pal(.05)*l*1.3,vec3(l),.25)*(.5+.6*on*rage)*(.7+.3*sin(gl_FragCoord.y*1.6)); c *= .86+.14*sin(p.y*260.);`,
    draw: [['wave', { amp: 1.0, w: 0.012, y: 0, hue: 0, span: 1.1 }], ['wave', { amp: 0.8, w: 0.007, y: 0, hue: 0.5, span: 1.1, rev: true }]],
  },
};
export const MILK_IDS = Object.keys(MILK);

export const warpSrc = (P) => `${MILK_HEAD}uniform float keep;
void main(){ vec2 p0 = (v-.5)*2.*vec2(asp,1.), p = p0;
  p.y += K*sad*.0034*(.3+1.4*vn(vec2(p0.x*6.,q.x*30.))); p.y -= K*joy*.0016;
  if (rage > .02) { float b = floor(p0.y*11.+q.y*7.), x = h21(vec2(b,floor(T*13.)))-.5; p.x += x*step(.3,abs(x))*.05*rage*rage*K; p *= 1.-.007*rage*K*(.5+kick); }
  ${P.flow} vec3 c = was(p); ${P.paint || ''}
  c = max(vec3(0.), c*keep-.00045*K); float m = mask(p0); o = vec4(c, m); }`;
export const compSrc = (P) => `${MILK_HEAD}uniform float seed, bright;
void main(){ vec2 p = (v-.5)*2.*vec2(asp,1.); vec3 c = was(p); float m = mask(p); { ${P.comp || ''} }
  vec2 vg = v-.5; c *= 1.-dot(vg,vg)*.62; c *= bright;
  c = c/(1.+.42*max(c.r,max(c.g,c.b))); c = pow(max(c,0.),vec3(.88)); c += (h21(gl_FragCoord.xy+seed)-.5)/255.; o = vec4(c*m, m); }`;

/** Последний проход: характер кадра. Общий для всех картин, поэтому крик виден на любой. */
export const FEEL = `in vec2 v; out vec4 o; uniform sampler2D prev; uniform float T, asp, rage, sad, joy, dark, kick, shock;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float lum(vec3 c){ return dot(c, vec3(.3,.55,.15)); }
void main(){ vec2 u = v, d = v-.5; float r2 = rage*rage;
  if (rage > .02) {
    float tk = floor(T*18.); u += (vec2(h21(vec2(tk,1.)),h21(vec2(tk,2.)))-.5)*(.010+.022*kick)*rage;
    float b = floor(v.y*(9.+13.*h21(vec2(floor(T*7.),5.)))), x = h21(vec2(b,floor(T*15.)))-.5; u.x += x*step(.36,abs(x))*.13*r2;
    u = .5+(u-.5)*(1.-.035*rage*kick);
  }
  if (shock > 0.) { float r = length(d*vec2(asp,1.)), w = (1.-shock)*1.5; u -= normalize(d+1e-4)*exp(-pow((r-w)*9.,2.))*.07*shock*smoothstep(0.,.2,r); }
  float ca = .0016*rage+.011*r2*(.35+kick); vec2 e = (u-.5)*ca*2.+vec2(ca,0.);
  vec3 c = rage > .02 ? vec3(texture(prev,u+e).r, texture(prev,u).g, texture(prev,u-e).b) : texture(prev,u).rgb;
  float l = lum(c);
  c = mix(c, vec3(l)*vec3(.80,.93,1.16), .46*sad*(1.-rage)); c *= 1.-.14*sad*(1.-rage);
  c = mix(vec3(l), c, 1.+.28*joy); c *= mix(vec3(1.), vec3(1.06,1.01,.92), joy);
  vec3 hot = vec3(smoothstep(.06,.55,l), smoothstep(.42,1.,l), smoothstep(.62,1.12,l))*1.08; c = mix(c, hot, .62*rage); c = mix(c, c*c*(3.-2.*c), .7*rage);
  c *= 1.-dot(d,d)*(.9*dark+.9*rage); c += (h21(gl_FragCoord.xy+fract(T)*91.)-.5)*(1./255.+.075*r2*(.3+l)); o = vec4(max(c,0.),1.); }`;
