// Glow для ПК — ink.js (1.37): живая краска. Цвета обложки текут как чернила в воде: настоящая
// жидкость (скорость, давление, завихрения) считается на видеокарте. Обложка сочится краской по краям,
// бас толкает кольцевую волну, мышь оставляет след. Холст переезжает между окном и экраном плеера.

import { directorLight } from './director.js';
import { S, engine, listMoving, nowShown, settings, vis, visuals } from './state.js';
import { makeGl, program } from './glu.js';
import { art, artTexture, artAt, lift } from './art.js';
import { $, clamp } from './util.js';

const VS = 'in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }';
const HEAD = 'in vec2 v; out vec4 o; uniform vec2 px; uniform float asp;\n';
// v — доля окна (низ слева), скорость — в высотах окна за секунду.
const SRC = {
  advect: `uniform sampler2D vel, src; uniform float dt, keep;
void main(){ vec2 q = v - dt*texture(vel,v).xy/vec2(asp,1.); o = texture(src,q)*keep; }`,
  force: `uniform sampler2D vel; uniform vec4 box; uniform vec4 mouse; uniform vec4 ring; uniform vec4 drop; uniform float t, dt, rise, rad;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
vec2 curl(vec2 p){ float e=.08; return vec2(n2(p+vec2(0,e))-n2(p-vec2(0,e)), n2(p-vec2(e,0))-n2(p+vec2(e,0)))/(2.*e); }
void main(){
  vec2 a = vec2(asp,1.), u = texture(vel,v).xy, w = v*a;
  vec2 c = box.xy*a, d = w-c, q = abs(d)-box.zw*a+rad; float s = length(max(q,0.))+min(max(q.x,q.y),0.)-rad;
  vec2 n = normalize(d+1e-5);
  // slow currents of the water itself
  u += dt*(curl(w*2.3+vec2(t*.05,-t*.03))*.16 + curl(w*5.1-vec2(t*.09,t*.04))*.05);
  // ink leaves the cover and rises
  u += dt*n*rise*exp(-max(s,0.)*max(s,0.)*260.)*smoothstep(-.06,-.01,s);
  u.y += dt*.05*rise*exp(-abs(s)*7.);
  // bass: ring wave
  float r = s-ring.x; u += n*ring.y*exp(-r*r*900.);
  // mouse
  vec2 m = w-mouse.xy*a; u += mouse.zw*exp(-dot(m,m)*900.);
  // drop falls into the water
  vec2 k = w-drop.xy*a; float kd = length(k); u += normalize(k+1e-5)*drop.z*exp(-pow(kd-.035,2.)*2200.);
  o = vec4(u*exp(-dt*.55),0.,1.);
}`,
  curl: `uniform sampler2D vel; void main(){ float l=texture(vel,v-vec2(px.x,0)).y, r=texture(vel,v+vec2(px.x,0)).y, b=texture(vel,v-vec2(0,px.y)).x, t=texture(vel,v+vec2(0,px.y)).x; o=vec4(.5*(r-l-t+b),0,0,1); }`,
  vort: `uniform sampler2D vel, cur; uniform float dt, k; void main(){
  float l=texture(cur,v-vec2(px.x,0)).x, r=texture(cur,v+vec2(px.x,0)).x, b=texture(cur,v-vec2(0,px.y)).x, t=texture(cur,v+vec2(0,px.y)).x, c=texture(cur,v).x;
  vec2 f=.5*vec2(abs(t)-abs(b), abs(r)-abs(l)); f/=length(f)+1e-4; f*=k*c*vec2(1.,-1.); o=vec4(clamp(texture(vel,v).xy+f*dt,-3.,3.),0,1); }`,
  div: `uniform sampler2D vel; void main(){ vec2 c=texture(vel,v).xy; float l=texture(vel,v-vec2(px.x,0)).x, r=texture(vel,v+vec2(px.x,0)).x, b=texture(vel,v-vec2(0,px.y)).y, t=texture(vel,v+vec2(0,px.y)).y;
  if(v.x<px.x) l=-c.x; if(v.x>1.-px.x) r=-c.x; if(v.y<px.y) b=-c.y; if(v.y>1.-px.y) t=-c.y; o=vec4(.5*(r-l+t-b),0,0,1); }`,
  pres: `uniform sampler2D prs, dvg; void main(){ o=vec4((texture(prs,v-vec2(px.x,0)).x+texture(prs,v+vec2(px.x,0)).x+texture(prs,v-vec2(0,px.y)).x+texture(prs,v+vec2(0,px.y)).x-texture(dvg,v).x)*.25,0,0,1); }`,
  grad: `uniform sampler2D prs, vel; void main(){ vec2 g=vec2(texture(prs,v+vec2(px.x,0)).x-texture(prs,v-vec2(px.x,0)).x, texture(prs,v+vec2(0,px.y)).x-texture(prs,v-vec2(0,px.y)).x)*.5; o=vec4(texture(vel,v).xy-g,0,1); }`,
  // rgb is colour times density, a is density
  pour: `uniform sampler2D dye, art; uniform vec4 box, mouse, drop; uniform vec3 mcol, dcol; uniform float t, dt, flow, rad;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec4 d = texture(dye,v); vec2 a=vec2(asp,1.), w=v*a, c=box.xy*a, e=w-c, q=abs(e)-box.zw*a+rad;
  float s=length(max(q,0.))+min(max(q.x,q.y),0.)-rad;
  vec2 uv=clamp((v-box.xy)/box.zw*.5+.5,.04,.96); vec3 col=textureLod(art,vec2(uv.x,1.-uv.y),1.).rgb;
  float ang=atan(e.y,e.x);
  float jet=smoothstep(.42,.86,n2(vec2(ang*2.6+3.,t*.23))*.62+n2(vec2(ang*7.-t*.1,t*.5+9.))*.46);
  // ink also lies under the cover: it is not always a square, and an empty middle looked like a dark square behind it
  jet=mix(jet,.55,smoothstep(-.02,-.07,s));
  float f=flow*dt*jet*exp(-max(s,0.)*max(s,0.)*2600.);
  vec2 m=w-mouse.xy*a; float fm=mouse.z*exp(-dot(m,m)*2600.);
  vec2 k=w-drop.xy*a; float fd=drop.w*exp(-dot(k,k)*1500.);
  d+=vec4(col,1.)*f + vec4(mcol,1.)*fm + vec4(dcol,1.)*fd;
  o=d/max(1.,d.a/2.6);
}`,
  show: `uniform sampler2D dye; uniform float power, light, cap, seed, rad; uniform vec4 box, calm; uniform vec4 rip[4];
void main(){
  vec2 a=vec2(asp,1.), w=v*a, off=vec2(0.); float crest=0.;
  vec2 e=w-box.xy*a, q=abs(e)-box.zw*a+rad; float s=length(max(q,0.))+min(max(q.x,q.y),0.)-rad; vec2 n=normalize(e+1e-5);
  // the bass wave bends everything behind it
  for(int i=0;i<4;i++){ float x=(s-rip[i].x)*rip[i].z; float g=exp(-x*x)*rip[i].y; off+=n*x*g*.05; crest+=(1.-2.*x*x)*g; }
  vec2 u=v-off/a; vec2 p=px*1.5;
  vec4 d=texture(dye,u);
  float L=texture(dye,u-vec2(p.x,0)).a, R=texture(dye,u+vec2(p.x,0)).a, B=texture(dye,u-vec2(0,p.y)).a, T=texture(dye,u+vec2(0,p.y)).a;
  vec3 c=d.rgb/max(d.a,.002);
  float dens=1.-exp(-d.a*1.25);
  vec2 g=vec2(L-R,B-T); vec3 N=normalize(vec3(g*2.2,1.));
  float shade=dot(N,normalize(vec3(-.45,.65,.75)));
  float edge=smoothstep(.02,.5,length(g));
  vec3 col;
  if(light>.5){ // watercolour: pigment gathers at the edges of the stain
    col=mix(c,c*c,.35+edge*.5); dens*=.62+edge*.5;
  } else {
    col=c*(.55+.62*shade)+pow(max(shade,0.),28.)*.10*dens+c*edge*.22;
    col*=1.+crest*.8;
    float lum=dot(col,vec3(.3,.59,.11)); col*=min(1.,cap/max(lum,.001));
  }
  // water stays clear behind the title, so the text is always readable
  vec2 k=max(abs(v-calm.xy)-calm.zw,0.)*a; float quiet=calm.z>0.?1.-smoothstep(0.,.11,length(k)):0.;
  dens*=1.-quiet*(light>.5?.8:.5);
  float al=clamp(dens*power*(light>.5?.78:1.),0.,1.);
  float dn=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))+seed));
  o=vec4(col*al+(dn-.5)/200.*step(.003,al),al);
}`,
};

const I = { cv: null, gl: null, prog: {}, vel: null, dye: null, prs: null, cur: null, dvg: null, slot: {}, dead: false, raf: 0, last: 0, t: 0, on: false, idle: 0, fade: 0,
  m: { x: 0.5, y: 0.5, vx: 0, vy: 0, k: 0 }, rip: [], ring: [9, 0], drop: null, nextDrop: 4, slow: 0, lvl: 0, weak: false, born: 9, home: '', box: [0.5, 0.5, 0.1, 0.1], frames: 0 };

/** Сколько краски подходит стилю в окне: у строгих её нет, у Aurora и Deep Space свой живой фон. */
// Эпохи, которым чернила в воде не подходят даже на экране плеера.
const STYLES0 = new Set(['xp', 'term', 'mag70', 'gazette', 'notebook', 'graffiti', 'kintsugi', 'vhs', 'haze', 'halo', 'sunset', 'orbit', 'horizon', 'tide', 'afterglow']);
const STYLE = { swiss: 0, studio: 0, aurora: 0.45, space: 0.5, ambient: 0.8, holo: 0.6, glass: 1.15, mglass: 1, aura: 0.85, dynamic: 0.8, mono: 0.7, noir: 0.6, fluent: 0.6, light: 0.8, soft: 0.7, nordic: 0.55, paper: 0.8, graphite: 0.5, obsidian: 0.5, softdark: 0.5, xp: 0, aero: 0.45, term: 0, mag70: 0, anime: 0.35, gazette: 0 };

export function inkPower() {
  const m = settings.ink || 'all';
  if (I.dead || m === 'off' || settings.animations === false || S.mini || document.body.classList.contains('vid-open')) return 0;
  const k = (STYLE[settings.style] ?? 0.65) * (settings.inkPower ?? 0.7) * 1.35;
  if (STYLES0.has(settings.style)) return 0;
  if (nowShown()) return ['gradient', 'lights', 'waves', 'milk'].includes(vis().backdrop) || $('#now').matches('.kino, .milk') ? 0 : Math.max(0.35, k);
  return m === 'now' || I.weak || S.view.name === 'wall' || S.view.name === 'sky' ? 0 : k * 0.78;
}

function build() {
  I.cv = document.createElement('canvas');
  I.cv.id = 'ink';
  I.cv.setAttribute('aria-hidden', 'true');
  I.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); I.cv.remove(); Object.assign(I, { cv: null, gl: null, prog: {}, slot: {}, vel: null }); });
  const gl = I.gl = makeGl(I.cv, { powerPreference: 'high-performance' });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) { I.dead = true; return false; }
  try {
    for (const [k, s] of Object.entries(SRC)) I.prog[k] = program(gl, VS, HEAD + s);
  } catch (e) { console.warn('ink', e); I.dead = true; return false; }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  for (const p of Object.values(I.prog)) gl.bindAttribLocation(p.p, 0, 'p');
  for (const p of Object.values(I.prog)) gl.linkProgram(p.p);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  size();
  return true;
}

function fbo(w, h) {
  const gl = I.gl, tex = gl.createTexture(), fb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  for (const [p, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  return { tex, fb, w, h };
}
const pair = (w, h) => ({ a: fbo(w, h), b: fbo(w, h), swap() { [this.a, this.b] = [this.b, this.a]; } });

/** Разрешение: по «Качеству графики» и по тому, успевает ли видеокарта (I.lvl). */
function size() {
  const gl = I.gl, w = innerWidth, h = innerHeight, asp = w / h;
  const q = settings.quality === 'high' ? 2 : settings.quality === 'low' ? 0 : 1, l = Math.max(0, q - I.lvl);
  const k = [0.4, 0.6, 1][l];
  I.cv.width = Math.round(w * k); I.cv.height = Math.round(h * k);
  const sh = [80, 128, 176][l], dh = [256, 480, 800][l];
  const key = `${sh}|${asp.toFixed(2)}`;
  if (I.key === key && I.vel) return;
  I.key = key;
  const old = I.dye;
  for (const x of [I.vel, I.prs]) if (x) for (const f of [x.a, x.b]) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb); }
  for (const f of [I.cur, I.dvg]) if (f) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb); }
  I.asp = asp;
  I.vel = pair(Math.round(sh * asp), sh); I.prs = pair(Math.round(sh * asp), sh);
  I.cur = fbo(Math.round(sh * asp), sh); I.dvg = fbo(Math.round(sh * asp), sh);
  I.dye = pair(Math.round(dh * asp), dh);
  if (old) { // краска не пропадает, когда окно меняет размер
    pass('advect', I.dye.a, { vel: I.vel.a, src: old.a, dt: 0, keep: 1 });
    for (const f of [old.a, old.b]) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb); }
  }
}

function pass(name, out, u) {
  const gl = I.gl, P = I.prog[name];
  gl.useProgram(P.p);
  let unit = 0, first = null;
  for (const [k, x] of Object.entries(u)) {
    if (typeof x === 'number') gl.uniform1f(P.u(k), x);
    else if (Array.isArray(x)) { if (Array.isArray(x[0])) gl.uniform4fv(P.u(k), x.flat()); else gl[`uniform${x.length}f`](P.u(k), ...x); }
    else { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, x.tex); gl.uniform1i(P.u(k), unit++); first = first || x; }
  }
  const s = first && first.w ? first : out;
  gl.uniform2f(P.u('px'), 1 / s.w, 1 / s.h);
  gl.uniform1f(P.u('asp'), I.asp);
  gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null);
  gl.viewport(0, 0, out ? out.w : I.cv.width, out ? out.h : I.cv.height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Чистая вода: ни краски, ни течений, ни волн. */
function clear() {
  const gl = I.gl;
  gl.clearColor(0, 0, 0, 0);
  for (const x of [I.vel, I.prs, I.dye]) if (x) for (const f of [x.a, x.b]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb); gl.clear(gl.COLOR_BUFFER_BIT); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clear(gl.COLOR_BUFFER_BIT);
  I.rip = []; I.fade = 0; I.born = 0; I.calm = null;
}

/** Откуда сочится краска: большая обложка, а в окне — обложка нижней панели. */
function anchor() {
  const el = $(nowShown() ? '#now-cover' : '#pb-cover');
  const r = el && el.offsetWidth ? el.getBoundingClientRect() : { left: innerWidth / 2 - 80, top: innerHeight / 2 - 80, width: 160, height: 160 };
  // Краска идёт по форме обложки: круг, скруглённый угол, вырезанная фигура.
  I.rad = 0;
  if (el && el.offsetWidth) {
    const cs = getComputedStyle(el), half = Math.min(r.width, r.height) / 2, cr = cs.borderTopLeftRadius;
    I.rad = (cs.clipPath !== 'none' || cs.maskImage !== 'none' || $('#now').classList.contains('has-scene') && nowShown() ? half : Math.min(half, cr.endsWith('%') ? parseFloat(cr) / 50 * half : parseFloat(cr) || 0)) / innerHeight;
  }
  return [(r.left + r.width / 2) / innerWidth, 1 - (r.top + r.height / 2) / innerHeight, r.width / 2 / innerWidth, r.height / 2 / innerHeight];
}

/** Название и исполнитель на экране плеера: здесь краска редеет, чтобы текст читался. */
function calm() {
  if (!nowShown()) return [0, 0, 0, 0];
  if (I.frames % 20 === 1 || !I.calm) {
    const rs = [$('#now-title'), $('#now-artist')].filter((e) => e && e.offsetWidth).map((e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); });
    if (!rs.length) return (I.calm = [0, 0, 0, 0]);
    const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top)), r = Math.max(...rs.map((x) => x.right)), b = Math.max(...rs.map((x) => x.bottom));
    I.calm = [(l + r) / 2 / innerWidth, 1 - (t + b) / 2 / innerHeight, Math.max(0.001, (r - l) / 2 / innerWidth), (b - t) / 2 / innerHeight];
  }
  return I.calm;
}

const wake = () => { I.idle = 0; if (I.on && !I.raf && !document.hidden) { I.last = 0; I.raf = requestAnimationFrame(loop); } };

function loop(now) {
  I.raf = 0;
  if (!I.on || document.hidden || !I.cv) return;
  // Музыка на паузе и мышь стоит: вода успокаивается, и считать нечего.
  if (I.idle > 7) return;
  I.raf = requestAnimationFrame(loop);
  // Пока список едет, краска идёт с той же скоростью (2.2.3): замедление на каждой прокрутке было видно глазом.
  // Кадры прокрутки только не считаем поводом уменьшить картинку.
  // На качестве «Низкое» краска ждёт: там видеокарта нужна самой прокрутке.
  const gap = now - I.last, ride = listMoving();
  if (ride && settings.quality === 'low') { I.last = 0; return; }
  if (I.last && gap < (nowShown() && settings.quality === 'high' ? 14 : 30)) return;
  // Кадры не успевают — уменьшаем разрешение, в крайнем случае краска остаётся только на экране плеера.
  if (I.last && gap < 400 && !ride) I.slow = I.slow * 0.97 + (gap > 58 ? 0.03 : 0);
  if (I.slow > 0.72) { I.slow = 0; if (I.lvl < 2) { I.lvl++; size(); } else if (!nowShown()) { I.weak = true; place(); return; } }
  const dt = Math.min(0.033, I.last ? gap / 1000 : 0.016);
  I.last = now; I.t += dt; I.frames++;
  step(dt, engine.levels(), engine.playing);
}

/** Дроп (1.39): краска разлетается из-под обложки. */
export function inkSplash(k) {
  if (!I.on && !I.gl) return;
  I.rip.push({ x: 0, k: Math.min(1.6, 0.9 + k) });
  while (I.rip.length > 4) I.rip.shift();
  I.nextDrop = 0;
}

function step(dt, lv, play) {
  dt *= 0.12 + 0.88 * (visuals.calm ?? 1); // перед дропом краска замирает
  const pw = inkPower();
  if (!pw) { place(); return; }
  const flow = play || I.born < 1.6; // свежая вода быстро наполняется даже на паузе
  I.born += dt;
  I.idle = play || I.m.k > 0.01 ? 0 : I.idle + dt;
  I.fade += ((play ? 1 : 0.62) - I.fade) * Math.min(1, dt * 1.5);
  const bb = lv.bandBeat || {}, bass = Math.max(bb.bass || 0, (lv.beat || 0) * 0.7);
  if (play && bass > 0.12 && (!I.rip.length || I.rip[I.rip.length - 1].x > 0.1)) { I.rip.push({ x: 0, k: Math.min(1, 0.45 + bass) }); if (I.rip.length > 4) I.rip.shift(); }
  for (const r of I.rip) { r.x += dt * (0.75 - r.x * 0.18); r.k *= Math.exp(-dt * 1.9); }
  I.rip = I.rip.filter((r) => r.k > 0.02);
  I.nextDrop -= dt * (play ? 1 : 0);
  let drop = [0, 0, 0, 0], dcol = [0, 0, 0];
  if (I.nextDrop <= 0) { // капля падает в воду сама, цвет — из случайного места обложки
    I.nextDrop = 2.2 + Math.random() * 3.5;
    drop = [Math.random(), 0.2 + Math.random() * 0.75, 0.5, 0.75];
    dcol = lift(artAt(Math.random(), Math.random()), 170).map((x) => x / 255);
  }
  const top = I.rip[I.rip.length - 1], box = I.box = anchor(), big = nowShown() ? 1 : 0.8, m = I.m;
  const mcol = lift(artAt(m.x, 1 - m.y), 200).map((x) => x / 255);
  const V = I.vel;
  pass('advect', V.b, { vel: V.a, src: V.a, dt, keep: 1 }); V.swap();
  pass('force', V.b, { vel: V.a, box, mouse: [m.x, m.y, m.vx * 0.22, m.vy * 0.22], ring: [top ? top.x * 0.5 : 9, top ? top.k * dt * 5.5 : 0, 0, 0], drop, t: I.t, dt, rad: I.rad, rise: (0.45 + (lv.level || 0) * 1.6) * big * (flow ? 1 : 0.25) }); V.swap();
  pass('curl', I.cur, { vel: V.a });
  pass('vort', V.b, { vel: V.a, cur: I.cur, dt, k: 11 }); V.swap();
  pass('div', I.dvg, { vel: V.a });
  for (let i = 0; i < 14; i++) { pass('pres', I.prs.b, { prs: I.prs.a, dvg: I.dvg }); I.prs.swap(); }
  pass('grad', V.b, { prs: I.prs.a, vel: V.a }); V.swap();
  const D = I.dye;
  pass('advect', D.b, { vel: V.a, src: D.a, dt, keep: Math.exp(-dt * (play ? 0.16 : 0.07)) }); D.swap();
  artTexture(I.gl, I.slot);
  pass('pour', D.b, { dye: D.a, art: I.slot, box, mouse: [m.x, m.y, m.k * dt * 2.2, 0], drop, mcol, dcol, t: I.t, dt, rad: I.rad, flow: flow ? 4.2 + (lv.level || 0) * 5 : 0.5 }); D.swap();
  m.k *= Math.exp(-dt * 7); m.vx *= Math.exp(-dt * 9); m.vy *= Math.exp(-dt * 9);
  const rip = Array.from({ length: 4 }, (_, i) => { const r = I.rip[i]; return r ? [r.x, r.k * (nowShown() ? 1 : 0.6), 17 / (1 + r.x * 1.2), 0] : [0, 0, 1, 0]; });
  const light = !!(S.theme && S.theme.light);
  pass('show', null, { dye: D.a, power: Math.min(1, pw * I.fade * directorLight()), light: light ? 1 : 0, cap: nowShown() ? 0.42 : 0.3, rad: I.rad, box, calm: calm(), rip, seed: (I.frames % 8) / 8 });
}

export function initInk() {
  window.addEventListener('pointermove', (e) => {
    if (!I.on) return;
    const m = I.m, x = e.clientX / innerWidth, y = 1 - e.clientY / innerHeight, now = performance.now(), dt = Math.max(0.008, Math.min(0.1, (now - (m.at || 0)) / 1000));
    const vx = clamp(((x - m.x) * innerWidth) / innerHeight / dt, -3, 3), vy = clamp((y - m.y) / dt, -3, 3);
    if (now - (m.at || 0) < 200) { m.vx += (vx - m.vx) * 0.5; m.vy += (vy - m.vy) * 0.5; m.k = Math.min(1, m.k + Math.hypot(vx, vy) * 0.12); }
    m.x = x; m.y = y; m.at = now;
    if (m.k > 0.08) wake();
  }, { passive: true });
  window.addEventListener('resize', () => { if (I.gl && I.on) { size(); wake(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  engine.addEventListener('statechange', wake);
}

/** Поставить холст на место: под интерфейс окна или под обложку на экране плеера. */
export function place() {
  const on = inkPower() > 0;
  if (on && !I.cv && !build()) { if (I.cv) I.cv.remove(); return; }
  if (!I.cv) return;
  I.on = on;
  if (!on) { I.cv.remove(); return; }
  // У окна и у экрана плеера своя вода: иначе в списке остаётся силуэт большой обложки.
  const home = nowShown() ? 'now' : 'win';
  if (I.home !== home) { I.home = home; clear(); }
  if (nowShown()) { if (I.cv.parentNode !== $('#now')) $('#now-blur').after(I.cv); }
  else if (I.cv.parentNode !== document.body) $('#bg-fx').after(I.cv);
  size();
  wake();
}
export const inkState = () => ({ I, step, on: I.on, dead: I.dead });
