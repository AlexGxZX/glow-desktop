// Glow для ПК — instlight.js (2.1): свет по инструментам. У каждого инструмента свой прожектор на экране плеера:
// бочка бьёт светом снизу, бас держит зарево по углам, малый режет лучами с боков, тарелки искрят сверху,
// голос горит кольцом вокруг обложки, мелодия ведёт два медленных луча. Цвета — из разных мест обложки.

import { art, artAt, lift } from './art.js';
import { makeGl, program } from './glu.js';
import { INST } from './instr.js';
import { bigOn } from './kinetic.js';
import { listen } from './live.js';
import { S, engine, nowShown, settings } from './state.js';
import { $ } from './util.js';

const VS = 'in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }';
// Слои сверху вниз: бочка — купол света от пола; бас — зарево из нижних углов; малый — косые лучи с двух сторон;
// тарелки — огоньки под верхним краем, каждый раз другие; голос — ореол по форме обложки; мелодия — два луча с потолка.
export const LIGHT_FS = `in vec2 v; out vec4 o;
uniform vec2 size; uniform vec4 src; uniform float round_, T, light, power, a[6]; uniform vec3 c[6];
float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
float beam(vec2 p, vec2 s, float ang, float wide){ vec2 d = p-s; float l = length(d), g = atan(d.x,-d.y)-ang; g = atan(sin(g),cos(g)); return exp(-g*g/(wide*wide))*exp(-l*.95)*smoothstep(0.,.05,l); }
void main(){
  vec2 px = vec2(v.x,1.-v.y)*size; float H = size.y; vec2 p = px/H, e = size/H; p.y = 1.-p.y; float cx = e.x*.5;
  vec3 s = vec3(0.);
  { vec2 d = vec2((p.x-src.x)/(.62+.20*a[0]), p.y/(.30+.34*a[0])); s += c[0]*exp(-dot(d,d)*2.1)*a[0]*1.05; s += c[0]*exp(-p.y*70.)*a[0]*.55*exp(-pow((p.x-src.x)*1.1,2.)); }
  { float w = .5+.10*sin(T*.6); vec2 l = vec2(p.x,p.y)/w, r = vec2(e.x-p.x,p.y)/w; s += c[1]*(exp(-dot(l,l)*2.4)+exp(-dot(r,r)*2.4))*a[1]*.85; }
  { float y = .60; s += c[2]*(beam(p,vec2(-.04,y),1.86,.085)+beam(p,vec2(-.04,y+.06),1.36,.06)+beam(p,vec2(e.x+.04,y),-1.86,.085)+beam(p,vec2(e.x+.04,y+.06),-1.36,.06))*a[2]*1.5; }
  { float n = floor(e.x*13.), k = p.x/e.x*n, id = floor(k), f = floor(T*9.); float on = step(.52,h11(id*1.7+f*3.1)); vec2 d = vec2((fract(k)-.5)*e.x/n, p.y-.945-.018*sin(id*1.9)); float l = length(d); s += mix(c[3],vec3(1.),.45)*(smoothstep(.0055,.002,l)*1.2+exp(-l*l*2600.)*.42)*a[3]*on; }
  { vec2 q = abs(p-src.xy)-src.zw*(1.-round_); float d = length(max(q,0.))+min(max(q.x,q.y),0.)-src.z*round_; float w = .03+.085*a[4]; s += c[4]*(exp(-max(d,0.)/w)*.62+exp(-abs(d-.012)*120.)*.5)*step(-.004,d)*a[4]; }
  { float q = .34*sin(T*.37), q2 = .34*sin(T*.31+2.); s += c[5]*(beam(p,vec2(e.x*.22,1.06),q+.28,.12)+beam(p,vec2(e.x*.78,1.06),q2-.28,.12))*a[5]*.95; }
  s *= power; s += (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.*step(.003,s.r+s.g+s.b);
  if (light > .5) { float m = clamp(max(s.r,max(s.g,s.b)),0.,1.); o = vec4(s/max(m,.001)*.82*m*.55, m*.55); }
  else o = vec4(1.-exp(-max(s,0.)*1.15), 0.);
}`;

const L = { cv: null, gl: null, P: null, raf: 0, on: false, dead: false, last: 0, cols: null, ver: -1, src: null, at: 0, hi: {} };

const lampOn = (k) => !(settings.instOff || []).includes(k);
export const instOn = () => settings.instLight === true && nowShown() && !S.mini && !bigOn() && !L.dead && !$('#now').classList.contains('exp') && !document.body.classList.contains('vid-open');

/** Программа и цвета нужны и съёмке клипа: она рисует тот же свет в свой холст. */
export function lightProgram(gl) {
  const P = program(gl, VS.replace('in vec2 p;', 'layout(location=0) in vec2 p;'), LIGHT_FS);
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return P;
}
/** Шесть цветов из разных мест обложки; одинаковые разводятся, чтобы инструменты различались. */
export function lightColors(at = artAt) {
  const spots = [[0.5, 0.86], [0.14, 0.7], [0.86, 0.5], [0.5, 0.1], [0.3, 0.35], [0.76, 0.18]], out = [];
  for (const [u, v] of spots) {
    let c = lift(at(u, v), 235);
    for (let k = 0; k < 3 && out.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < 46); k++) c = turn(c, 0.55);
    out.push(c);
  }
  return out;
}
/** На крике свет багровеет: цвета уходят в красный по силе ярости. */
const HOT = [[255, 26, 34], [214, 8, 40], [255, 236, 226], [255, 96, 60], [255, 40, 52], [255, 120, 40]];
export const heat = (cols, k) => (k < 0.02 ? cols : cols.map((c, i) => c.map((v, j) => v + (HOT[i][j] - v) * Math.min(1, k) * 0.86)));
const turn = ([r, g, b], d) => { const c = Math.cos(d), s = Math.sin(d), q = (1 - c) / 3, z = Math.sqrt(1 / 3) * s; return [r * (c + q) + g * (q - z) + b * (q + z), r * (q + z) + g * (c + q) + b * (q - z), r * (q - z) + g * (q + z) + b * (c + q)].map((v) => Math.max(0, Math.min(255, v))); };

/** Кадр света. x: { w, h, src: [cx, cy, полуширина, полувысота] в долях высоты (снизу вверх), round, t, light, power, inst, cols }. */
export function drawLight(gl, P, x) {
  gl.viewport(0, 0, x.w, x.h);
  gl.disable(gl.BLEND); gl.useProgram(P.p);
  gl.uniform2f(P.u('size'), x.w, x.h); gl.uniform4f(P.u('src'), ...x.src); gl.uniform1f(P.u('round_'), x.round);
  gl.uniform1f(P.u('T'), x.t % 1000); gl.uniform1f(P.u('light'), x.light ? 1 : 0); gl.uniform1f(P.u('power'), x.power);
  gl.uniform1fv(P.u('a[0]'), INST.map((k) => (x.off && x.off.includes(k) ? 0 : x.inst[k] || 0)));
  gl.uniform3fv(P.u('c[0]'), x.cols.flatMap((c) => c.map((v) => v / 255)));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function build() {
  L.cv = document.createElement('canvas');
  L.cv.id = 'ilight'; L.cv.setAttribute('aria-hidden', 'true');
  L.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!L.cv) return; L.cv.remove(); L.cv = L.gl = L.P = null; L.on = false; });
  const gl = L.gl = makeGl(L.cv);
  if (!gl) { L.dead = true; return false; }
  try { L.P = lightProgram(gl); } catch (e) { console.warn('ilight', e); L.dead = true; return false; }
  return true;
}

export function placeInst() {
  const on = instOn();
  if (on && !L.cv && !build()) return;
  L.on = on;
  if (!L.cv) return;
  if (!on) {
    // Экран улетает — свет гаснет вместе с ним; выключили — холст убираем и отдаём память.
    if (S.nowLeaving) return;
    // Экран плеера остался (кинотекст, визуализатор) — свет уходит плавно.
    if (S.nowOpen && settings.instLight === true && L.cv.isConnected && settings.animations !== false) {
      const cv = L.cv, a = cv.animate({ opacity: [1, 0] }, { duration: 450, fill: 'forwards' });
      a.onfinish = () => { a.cancel(); if (!L.on) cv.remove(); };
      return;
    }
    L.cv.remove();
    if (settings.instLight !== true) { L.gl.getExtension('WEBGL_lose_context')?.loseContext(); L.cv = L.gl = L.P = null; }
    return;
  }
  const n = $('#now');
  if (L.cv.parentNode !== n) { ($('#now > #lux') || $('#fx')).after(L.cv); if (settings.animations !== false) L.cv.animate({ opacity: [0, 1] }, { duration: 500 }); }
  wake();
}
const wake = () => { if (L.on && !L.raf) L.raf = requestAnimationFrame(loop); };

function loop(now) {
  L.raf = 0;
  if (!L.on || !L.cv || document.hidden) return;
  L.raf = requestAnimationFrame(loop);
  if (now - L.last < 14) return;
  L.last = now;
  const f = listen(now), sum = INST.reduce((s, k) => s + f.inst[k], 0);
  // Пауза: огни догорели — не рисуем.
  if (!engine.playing && sum < 0.004) { if (L.lit) { L.lit = false; L.gl.viewport(0, 0, L.cv.width, L.cv.height); L.gl.clearColor(0, 0, 0, 0); L.gl.clear(L.gl.COLOR_BUFFER_BIT); } cancelAnimationFrame(L.raf); L.raf = 0; return; }
  L.lit = true;
  const r0 = $('#now').getBoundingClientRect(), cover = $('#now-cover'), r = cover.getBoundingClientRect(), H = r0.height || 1;
  if (!r.width) return;
  const q = settings.quality === 'low' ? 0.3 : settings.quality === 'high' ? 0.75 : 0.5, w = Math.max(2, Math.round(r0.width * q)), h = Math.max(2, Math.round(H * q));
  if (L.cv.width !== w || L.cv.height !== h) { L.cv.width = w; L.cv.height = h; }
  if (L.ver !== art.ver || !L.cols) { L.ver = art.ver; L.cols = lightColors(); }
  if (now - L.at > 600) { L.at = now; L.round = Math.min(1, (parseFloat(getComputedStyle(cover).borderTopLeftRadius) || 0) / Math.max(1, r.width / 2)); if (/%$/.test(getComputedStyle(cover).borderTopLeftRadius)) L.round = Math.min(1, parseFloat(getComputedStyle(cover).borderTopLeftRadius) / 50); }
  drawLight(L.gl, L.P, { w, h, src: [(r.left - r0.left + r.width / 2) / H, 1 - (r.top - r0.top + r.height / 2) / H, r.width / 2 / H, r.height / 2 / H], round: L.round || 0, t: now / 1000, light: S.theme && S.theme.light, power: settings.instPower ?? 0.8, inst: f.inst, cols: heat(L.cols, f.soul.rage || 0), off: settings.instOff });
}
export function initInst() {
  engine.addEventListener('statechange', wake);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  setInterval(lamps, 70);
}

/** Живые лампочки в настройках: видно, что Glow слышит прямо сейчас. */
function lamps() {
  const box = document.querySelector('.inst-lamps');
  if (!box || document.hidden || !box.offsetWidth) return;
  const f = listen(), col = L.cols || (L.cols = lightColors());
  box.querySelectorAll('[data-inst]').forEach((b, i) => { b.style.setProperty('--v', lampOn(b.dataset.inst) ? f.inst[b.dataset.inst].toFixed(2) : 0); b.style.setProperty('--c', col[i].map(Math.round).join(' ')); });
}
export const instState = () => L;
