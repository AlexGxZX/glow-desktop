// Glow для ПК — weather.js (1.36): Glow под погоду и сезон. Дождь стекает по стеклу и преломляет
// обложку, снег ложится сугробом на панель, листья и лепестки качаются на ветру. Слой лежит под
// интерфейсом, а на экране плеера — под обложкой. Погода — Open-Meteo, только для выбранного города.

import { loadImg, makeGl, program, texture } from './glu.js';
import { hexToRgb, mix, rgba } from './theme.js';
import { seasonKind, weatherKind } from './pure.js';
import { toastGo } from './setpages.js';
import { S, curTrack, engine, saveSettings, settings } from './state.js';
import { $, LANG, clamp, esc, invoke, toast, picSrc } from './util.js';
import { t as tl } from './i18n.js';
import { showMenu } from './dialogs.js';

export const WEATHER = {
  off: 'Выключено', auto: 'Как за окном', season: 'По времени года', rain: 'Дождь по стеклу', storm: 'Гроза',
  snow: 'Снег', leaves: 'Листопад', petals: 'Лепестки', summer: 'Летний пух', fog: 'Туман',
};

const X = { box: null, cv: null, cx: null, gcv: null, gl: null, prog: null, tex: null, texKey: '', kind: null, power: 1, parts: [], drift: null, wind: 0, gust: 0, flash: 0, nextFlash: 0, fade: 0, raf: 0, last: 0, t: 0, w: 0, h: 0, noGl: false, real: null, wet: 0 };

// ---------- Что рисовать ----------

function want() {
  const m = settings.weather || 'off';
  if (m === 'off' || settings.animations === false) return null;
  const lat = settings.weatherPlace ? settings.weatherPlace.lat : 50;
  const season = { kind: seasonKind(new Date().getMonth(), lat), power: 1 };
  if (m === 'season') return season;
  if (m === 'auto') return (X.real && X.real.kind) || (settings.weatherPlace ? season : null);
  return WEATHER[m] ? { kind: m, power: 1 } : null;
}

export function applyWeather() {
  const w = want();
  const kind = w ? w.kind : null;
  if (kind && !X.box) build();
  if (kind !== X.kind) { X.parts = []; X.drift = null; X.fade = 0; X.wet = 0; X.nextFlash = 0; }
  X.kind = kind;
  X.power = w ? w.power * (settings.weatherPower ?? 1) : 0;
  if (!X.box) return;
  X.box.style.display = kind ? '' : 'none';
  X.gcv.style.display = kind === 'rain' || kind === 'storm' ? '' : 'none';
  if (kind) { placeWeather(); kick(); }
}

/** Слой живёт под интерфейсом, а на экране плеера — внутри него, под обложкой. */
export function placeWeather() {
  if (!X.box) return;
  const now = $('#now');
  if (S.nowOpen) { if (X.box.parentNode !== now) now.insertBefore(X.box, $('#fx')); }
  else if (X.box.parentNode !== document.body) document.body.insertBefore(X.box, $('#app'));
  X.drift = null;
}

function build() {
  X.box = document.createElement('div');
  X.box.id = 'wx'; X.box.setAttribute('aria-hidden', 'true');
  X.gcv = document.createElement('canvas'); X.cv = document.createElement('canvas');
  X.box.append(X.gcv, X.cv);
  X.cx = X.cv.getContext('2d');
  new ResizeObserver(size).observe(X.box);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  X.gcv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); X.gl = null; X.tex = null; X.texKey = ''; });
  X.gcv.addEventListener('webglcontextrestored', () => { X.prog = null; });
}

function size() {
  X.w = X.box.clientWidth; X.h = X.box.clientHeight;
  const k = settings.quality === 'low' ? 0.6 : settings.quality === 'high' ? Math.min(1.5, devicePixelRatio || 1) : 0.85;
  X.cv.width = Math.max(1, Math.round(X.w * k)); X.cv.height = Math.max(1, Math.round(X.h * k));
  X.k = k;
  const g = settings.quality === 'low' ? 0.4 : settings.quality === 'high' ? 1 : 0.65;
  X.gcv.width = Math.max(1, Math.round(X.w * g)); X.gcv.height = Math.max(1, Math.round(X.h * g));
  X.drift = null;
}

function kick() { if (!X.raf && X.kind && !document.hidden) { X.last = 0; X.raf = requestAnimationFrame(loop); } }

function loop(now) {
  X.raf = 0;
  if (!X.kind || document.hidden || S.mini) return;
  X.raf = requestAnimationFrame(loop);
  if (document.body.classList.contains('vid-open') || (S.view.name === 'wall' && !S.nowOpen && X.kind === 'fog')) return;
  if (X.last && now - X.last < (settings.quality === 'high' ? 15 : 30)) return;
  const dt = Math.min(0.06, X.last ? (now - X.last) / 1000 : 0.016);
  X.last = now; X.t += dt;
  if (!X.w) { size(); return; }
  X.fade = Math.min(1, X.fade + dt / 1.6);
  const lv = engine.levels();
  // Порывы: ветер меняется плавно, удар баса подталкивает.
  X.gust = X.gust * Math.exp(-dt * 1.4) + (lv.beat || 0) * 0.55;
  X.wind = Math.sin(X.t * 0.21) * 0.6 + Math.sin(X.t * 0.077 + 2) * 0.5 + X.gust * Math.sign(Math.sin(X.t * 0.13) || 1);
  const g = X.cx;
  g.setTransform(X.k, 0, 0, X.k, 0, 0);
  g.clearRect(0, 0, X.w, X.h);
  g.globalAlpha = 1;
  if (X.kind === 'rain' || X.kind === 'storm') { rain(dt, lv); streaks(g, dt); if (X.kind === 'storm') storm(g, now); }
  else if (X.kind === 'snow') snow(g, dt);
  else if (X.kind === 'fog') fog(g);
  else leaves(g, dt);
}

const theme = () => S.theme || { bg: '#0b0b0f', accent: '#7c5cff', second: '#7c5cff', light: false };
const solid = (c, d) => (/^#/.test(String(c)) ? c : d);

// ---------- Дождь по стеклу ----------

const VS = 'in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }';
const FS = `
in vec2 v; out vec4 o;
uniform sampler2D img; uniform vec2 res; uniform float t, power, fade, light, film; uniform vec3 acc;
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
vec3 h3(vec2 p){ vec3 q = vec3(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3)), dot(p,vec2(419.2,371.9))); return fract(sin(q)*43758.5453); }
float cap(float d, float r){ float x = clamp(1.-d*d/(r*r),0.,1.); return sqrt(x)*r; } // height of a convex drop
// drizzle: stays, grows and dries
float still(vec2 u, float s, float seed){
  u *= s; vec2 id = floor(u); vec2 f = fract(u)-.5; vec3 n = h3(id+seed);
  float life = fract(t*.045*(.5+n.z)+n.x), r = (.09+.24*n.z*n.z)*smoothstep(0.,.15,life)*(1.-smoothstep(.7,1.,life));
  if (n.y > .22*power+.06) return 0.;
  return cap(length((f-(n.xy-.5)*.5)*vec2(1.,.88)), r+1e-4)/s;
}
// running drops: x is height, y is the wiped trail
vec2 run(vec2 u, float s, float seed){
  u.x *= s; float col = floor(u.x); vec3 c = h3(vec2(col, seed));
  if (c.x > .22+.45*power) return vec2(0.);
  float fx = fract(u.x)-.5;
  float sp = .05+.13*c.y, len = 1.5+c.z;
  float ph = t*sp + c.z*7.;
  ph += .22*sin(ph*6.2831*1.7)*.5; // stick and slip
  float cyc = floor(ph), y = 1.25 - fract(ph)*1.55;
  float side = (h1(col*7.3+cyc*3.1+seed)-.5)*.42;
  float wig = side + .07*sin(u.y*17.+c.x*9.) + .05*sin(u.y*39.+c.y*5.);
  float yy = u.y - y;
  vec2 d = vec2((fx-(side+.07*sin(y*17.+c.x*9.)+.05*sin(y*39.+c.y*5.)))/s, yy);
  float r = (.16+.14*c.y)/s;
  d.y *= d.y > 0. ? .62 : 1.; // tail
  float h = cap(length(d), r);
  float above = step(0., yy)*(1.-smoothstep(0., max(.001,.375*len), yy));
  float dx = abs(fx-wig);
  float trail = above*(1.-smoothstep(.05,.17,dx));
  float by = u.y*26.; float bi = floor(by); vec3 bn = h3(vec2(bi,col+seed));
  vec2 b = vec2((fx-wig-(bn.x-.5)*.08)/s, (fract(by)-.5)/26.);
  h = max(h, cap(length(b), (.012+.055*bn.y*bn.y)/s)*above*step(.35,bn.z));
  return vec2(h, trail);
}
vec2 field(vec2 u){
  vec2 a = run(u, 11., 1.), b = run(u*1.37+3.3, 13., 5.), c = run(u*.8+9.1, 7., 9.);
  b.x /= 1.37; c.x /= .8;
  float s = max(still(u,34.,2.), still(u+.37,58.,4.)*.9);
  float tr = max(a.y, max(b.y,c.y));
  return vec2(max(max(a.x,b.x), max(c.x, s*(1.-tr))), tr);
}
void main(){
  vec2 u = (gl_FragCoord.xy-.5*res)/res.y; u.y += .5;
  vec2 f = field(u);
  vec2 e = vec2(1.4/res.y,0.);
  vec2 n = vec2(field(u+e.xy).x-f.x, field(u+e.yx).x-f.x)/e.x;
  float d = smoothstep(0., .0035, f.x);
  vec3 N = normalize(vec3(-n, 1.15));
  // a drop shows the world upside down
  vec2 q = clamp(v - n*.34, 0., 1.);
  vec3 c = texture(img, vec2(q.x, 1.-q.y)).rgb;
  float up = N.y*.5+.5;
  c = c*(.10+1.05*(1.-up)*(1.-up)) + acc*.05;
  float sp = pow(max(dot(N, normalize(vec3(-.45,.62,.65))),0.), 26.);
  float rim = pow(1.-N.z, 2.2);
  c += sp*.95 + rim*.16*(1.-light);
  c *= 1. - .45*rim*(1.-smoothstep(-.6,.2,N.y));
  float a = d*mix(.78,.5,light)*(.35+.65*clamp(rim*2.+sp+(1.-up)*.8,0.,1.));
  // misted glass, wiped by the drops
  vec3 fg = texture(img, vec2(v.x,1.-v.y)).rgb*.55 + mix(.10,.55,light);
  float fa = film*(1.-f.y*.85)*(1.-d);
  vec3 col = c*a + fg*fa;
  o = vec4(col, a + fa)*fade;
}`;

async function rainTex() {
  const t = curTrack(), th = theme();
  const url = t && t.cover ? picSrc(t.cover, 512) : '';
  const key = `${url}|${th.accent}|${th.bg}`;
  if (key === X.texKey) return;
  X.texKey = key;
  const im = await loadImg(url);
  if (key !== X.texKey || !X.gl) return;
  // Обложка сильно уменьшена и размыта: в капле видны её пятна, а не картинка.
  const c = document.createElement('canvas');
  c.width = 64; c.height = 40;
  const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 64, 40);
  lg.addColorStop(0, mix(th.accent, '#ffffff', 0.15)); lg.addColorStop(1, solid(th.second, th.accent));
  g.fillStyle = lg; g.fillRect(0, 0, 64, 40);
  if (im) { g.filter = 'blur(3px) saturate(1.25)'; g.globalAlpha = 0.9; g.drawImage(im, -4, -14, 72, 72); }
  if (X.tex) X.gl.deleteTexture(X.tex);
  X.tex = texture(X.gl, c);
}

function rain(dt, lv) {
  if (X.noGl) return;
  if (!X.gl) {
    X.gl = makeGl(X.gcv);
    if (!X.gl || X.gl.isContextLost()) { if (!X.gl) X.noGl = true; X.gl = null; return; }
    X.prog = null;
  }
  const gl = X.gl;
  if (!X.prog) {
    try { X.prog = program(gl, VS, FS); } catch (e) { console.warn('rain', e); X.noGl = true; return; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(X.prog.p, 'p');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  }
  rainTex();
  if (!X.tex) return;
  X.wet += dt * (0.8 + X.power * 0.5 + (lv.level || 0) * 0.5);
  const u = X.prog.u, a = hexToRgb(theme().accent);
  gl.viewport(0, 0, X.gcv.width, X.gcv.height);
  gl.useProgram(X.prog.p);
  gl.bindTexture(gl.TEXTURE_2D, X.tex);
  gl.uniform2f(u('res'), X.gcv.width, X.gcv.height);
  gl.uniform1f(u('t'), X.wet); gl.uniform1f(u('power'), clamp(X.power * (S.nowOpen ? 1 : 0.7), 0.2, 1.6)); gl.uniform1f(u('fade'), X.fade * (S.nowOpen ? 1 : 0.6)); // под списками дождь тише: текст важнее
  gl.uniform1f(u('light'), theme().light ? 1 : 0); gl.uniform1f(u('film'), S.nowOpen ? 0.2 : 0.07);
  gl.uniform3f(u('acc'), a[0] / 255, a[1] / 255, a[2] / 255);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Струи за стеклом: еле заметные, размытые скоростью. */
function streaks(g, dt) {
  const n = Math.round(46 * X.power);
  while (X.parts.length < n) X.parts.push({ x: Math.random() * 1.2 - 0.1, y: Math.random(), v: 1.1 + Math.random() * 0.9, l: 0.05 + Math.random() * 0.08, a: 0.05 + Math.random() * 0.1 });
  X.parts.length = Math.min(X.parts.length, n);
  const slope = X.wind * 0.06 + 0.05;
  g.strokeStyle = theme().light ? '#5b7288' : mix(theme().accent, '#ffffff', 0.7);
  g.lineWidth = 1;
  for (const p of X.parts) {
    p.y += p.v * dt; p.x += p.v * slope * dt;
    if (p.y > 1.1) { p.y = -0.15; p.x = Math.random() * 1.2 - 0.1; }
    g.globalAlpha = p.a * X.fade;
    g.beginPath(); g.moveTo(p.x * X.w, p.y * X.h); g.lineTo((p.x - p.l * slope) * X.w, (p.y - p.l) * X.h); g.stroke();
  }
}

function storm(g, now) {
  // Зарница мягкая и не чаще раза в 7 секунд: резкие вспышки опасны для глаз.
  if (!X.nextFlash) X.nextFlash = now + 3000 + Math.random() * 6000;
  if (now > X.nextFlash) { X.flashAt = now; X.fx = 0.15 + Math.random() * 0.7; X.nextFlash = now + 7000 + Math.random() * 13000; X.bolt = Math.random() < 0.6 ? bolt() : null; }
  const q = (now - (X.flashAt || -1e9)) / 1000;
  if (q > 1.4) return;
  const k = Math.min(1, q / 0.09) * Math.exp(-q * 3.4);
  const c = mix(theme().accent, '#dfe8ff', 0.75);
  const r = g.createRadialGradient(X.fx * X.w, -X.h * 0.1, 0, X.fx * X.w, -X.h * 0.1, X.h * 1.3);
  r.addColorStop(0, rgba(c, 0.42 * k)); r.addColorStop(1, rgba(c, 0));
  g.globalAlpha = X.fade; g.fillStyle = r; g.fillRect(0, 0, X.w, X.h);
  if (X.bolt) {
    g.lineJoin = 'round'; g.lineCap = 'round'; g.shadowColor = c; g.shadowBlur = 18;
    for (const [pts, w] of X.bolt) {
      g.strokeStyle = rgba('#ffffff', 0.75 * k); g.lineWidth = w;
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * X.w, y * X.h) : g.moveTo(x * X.w, y * X.h))); g.stroke();
    }
    g.shadowBlur = 0;
  }
}

function bolt() {
  const out = [];
  const go = (x, y, end, w, d) => {
    const pts = [[x, y]];
    while (y < end) {
      y += 0.02 + Math.random() * 0.035; x += (Math.random() - 0.5) * 0.045;
      pts.push([x, y]);
      if (d && Math.random() < 0.16) go(x, y, y + 0.12 + Math.random() * 0.14, w * 0.5, 0);
    }
    out.push([pts, w]);
  };
  go(X.fx, -0.02, 0.4 + Math.random() * 0.25, 2.2, 1);
  return out;
}

// ---------- Снег ----------

const sprites = new Map();
function sprite(key, w, h, draw) {
  let s = sprites.get(key);
  if (!s) {
    if (sprites.size > 60) sprites.clear();
    s = document.createElement('canvas'); s.width = w; s.height = h;
    const g = s.getContext('2d'); g.translate(w / 2, h / 2); draw(g, w, h);
    sprites.set(key, s);
  }
  return s;
}

function flake(kind, col) {
  return sprite(`f${kind}${col}`, 64, 64, (g) => {
    if (kind === 0) { // пушинка вне фокуса
      const r = g.createRadialGradient(0, 0, 0, 0, 0, 30);
      r.addColorStop(0, rgba(col, 0.95)); r.addColorStop(0.35, rgba(col, 0.6)); r.addColorStop(1, rgba(col, 0));
      g.fillStyle = r; g.fillRect(-32, -32, 64, 64); return;
    }
    g.strokeStyle = rgba(col, 0.95); g.lineCap = 'round'; g.shadowColor = rgba(col, 0.9); g.shadowBlur = 4;
    for (let i = 0; i < 6; i++) {
      g.save(); g.rotate((i * Math.PI) / 3);
      g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -26); g.stroke();
      g.lineWidth = 1.6;
      for (const [y, l] of kind === 1 ? [[-10, 6], [-17, 8], [-23, 4]] : [[-14, 9], [-21, 5]]) { g.beginPath(); g.moveTo(-l, y - l * 0.7); g.lineTo(0, y); g.lineTo(l, y - l * 0.7); g.stroke(); }
      g.restore();
    }
    if (kind === 2) { g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; g.lineTo(Math.sin(a) * 9, Math.cos(a) * 9); } g.closePath(); g.stroke(); }
  });
}

/** Линия, на которую ложится снег: верх панели плеера, а на экране плеера — низ окна. */
function ground() {
  if (S.nowOpen) return { y: X.h + 2, x0: 0, x1: X.w, max: 34 };
  const r = $('#playerbar').getBoundingClientRect();
  return { y: r.top + 5, x0: r.left + 8, x1: r.right - 8, max: 13 };
}

function snow(g, dt) {
  const n = Math.round(150 * X.power * (settings.quality === 'low' ? 0.6 : 1)), th = theme();
  const col = th.light ? mix('#7f97b2', solid(th.accent, '#7f97b2'), 0.15) : '#ffffff';
  while (X.parts.length < n) X.parts.push({ x: Math.random(), y: Math.random() * 1.1 - 0.1, z: Math.random() ** 1.7, p: Math.random() * 6.28, r: Math.random() * 6.28, k: Math.random() < 0.5 ? 1 : 2 });
  X.parts.length = Math.min(X.parts.length, n);
  const G = ground(), step = 8;
  if (!X.drift) X.drift = { h: new Float32Array(Math.max(4, Math.ceil((G.x1 - G.x0) / step) + 1)) };
  const H = X.drift.h;
  for (const p of X.parts) {
    const v = 0.035 + p.z * 0.11;
    p.y += v * dt; p.p += dt; p.r += dt * (0.3 + p.z * 0.6) * (p.k === 1 ? 1 : -1);
    p.x += (Math.sin(p.p * 0.9) * 0.012 + X.wind * 0.03 * (0.4 + p.z)) * dt;
    if (p.x < -0.05) p.x += 1.1; if (p.x > 1.05) p.x -= 1.1;
    const x = p.x * X.w, y = p.y * X.h, s = 3 + p.z * 20;
    const i = Math.round((x - G.x0) / step);
    const on = x > G.x0 && x < G.x1, top = on ? G.y - (H[i] || 0) : X.h + 30;
    if (y > top) {
      if (on && p.z > 0.12) for (let q = -3; q <= 3; q++) if (H[i + q] !== undefined) H[i + q] = Math.min(G.max * edge((i + q) / (H.length - 1)), H[i + q] + s * 0.02 * (1 - Math.abs(q) / 4));
      p.y = -0.06; p.x = Math.random(); continue;
    }
    const sharp = p.z > 0.3 && p.z < 0.8;
    g.globalAlpha = X.fade * (th.light ? 0.85 : 1) * (sharp ? 0.85 : p.z >= 0.8 ? 0.34 : 0.3 + p.z);
    const d = p.z >= 0.8 ? s * 1.5 : s;
    g.setTransform(X.k, 0, 0, X.k, x * X.k, y * X.k);
    if (sharp) g.rotate(p.r);
    g.drawImage(flake(sharp ? p.k : 0, col), -d / 2, -d / 2, d, d);
  }
  g.setTransform(X.k, 0, 0, X.k, 0, 0);
  // Сугроб: сглаживаем, подтаивает от громких мест.
  for (let i = 1; i < H.length - 1; i++) H[i] += ((H[i - 1] + H[i + 1]) / 2 - H[i]) * 0.02;
  g.globalAlpha = X.fade * 0.95;
  const gr = g.createLinearGradient(0, G.y - G.max, 0, G.y + 6);
  gr.addColorStop(0, th.light ? '#ffffff' : '#f7fbff'); gr.addColorStop(1, th.light ? '#cdd9e6' : mix(solid(th.accent, '#9fb8d8'), '#dfe9f7', 0.6));
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(G.x0, G.y + 6);
  for (let i = 0; i < H.length; i++) { const x = G.x0 + i * step; g.quadraticCurveTo(x - step / 2, G.y - H[i], x, G.y - H[i]); }
  g.lineTo(G.x1, G.y + 6); g.closePath();
  if (Math.max(...H) > 0.6) g.fill();
}
const edge = (q) => Math.min(1, Math.sin(Math.PI * clamp(q, 0, 1)) * 3) * (0.72 + 0.28 * Math.sin(q * 23) * Math.sin(q * 9.3 + 1));

// ---------- Листья, лепестки, пух ----------

const LEAF = ['#d9582b', '#e8a02e', '#b8341f', '#c97b2a', '#8d5a24', '#e2c044'];
const PETAL = ['#ffd3e0', '#ffb7cd', '#fff0f4', '#f79ab8'];

function leafSprite(k, col) {
  return sprite(`l${k}${col}`, 96, 96, (g) => {
    const lg = g.createLinearGradient(-30, -36, 26, 36);
    lg.addColorStop(0, mix(col, '#ffffff', 0.28)); lg.addColorStop(0.55, col); lg.addColorStop(1, mix(col, '#2a0d04', 0.42));
    g.fillStyle = lg;
    g.beginPath();
    if (k === 0) { // клён
      const P = [[0, -42], [7, -27], [17, -31], [15, -17], [33, -21], [29, -10], [40, -3], [24, 5], [27, 13], [8, 13], [2, 20], [-2, 20], [-8, 13], [-27, 13], [-24, 5], [-40, -3], [-29, -10], [-33, -21], [-15, -17], [-17, -31], [-7, -27]];
      P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
      g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = lg; g.stroke(); g.fill();
      g.strokeStyle = rgba(mix(col, '#2a0d04', 0.55), 0.7); g.lineWidth = 1.6;
      for (const [x, y] of [[0, -34], [26, -15], [-26, -15], [20, 8], [-20, 8]]) { g.beginPath(); g.moveTo(0, 14); g.quadraticCurveTo(x * 0.3, y * 0.2, x, y); g.stroke(); }
      g.lineWidth = 2.6; g.beginPath(); g.moveTo(0, 14); g.quadraticCurveTo(2, 28, 7, 42); g.stroke();
    } else if (k === 1) { // берёза
      g.moveTo(0, -36); g.bezierCurveTo(26, -20, 28, 10, 0, 28); g.bezierCurveTo(-28, 10, -26, -20, 0, -36); g.fill();
      g.strokeStyle = rgba(mix(col, '#2a0d04', 0.55), 0.65); g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(0, -32); g.lineTo(0, 42); g.stroke();
      g.lineWidth = 1.1;
      for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, 18 - i * 10); g.quadraticCurveTo(s * 8, 12 - i * 10, s * (17 - Math.abs(i - 1.5) * 3), 5 - i * 9); g.stroke(); }
    } else { // лепесток вишни
      g.moveTo(0, 30); g.bezierCurveTo(-30, 12, -24, -26, -6, -30); g.quadraticCurveTo(-2, -26, 0, -21); g.quadraticCurveTo(2, -26, 6, -30); g.bezierCurveTo(24, -26, 30, 12, 0, 30); g.fill();
      g.strokeStyle = 'rgba(214,80,124,.28)'; g.lineWidth = 1.2;
      for (const x of [-9, 0, 9]) { g.beginPath(); g.moveTo(0, 26); g.quadraticCurveTo(x * 0.9, 0, x, -15); g.stroke(); }
    }
  });
}

function fluff(col) {
  return sprite(`p${col}`, 64, 64, (g) => {
    g.strokeStyle = rgba(col, 0.55); g.lineWidth = 0.8;
    for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283, r = 20 + ((i * 7) % 9); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(Math.cos(a + 0.3) * r * 0.5, Math.sin(a + 0.3) * r * 0.5, Math.cos(a) * r, Math.sin(a) * r); g.stroke(); }
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 26);
    r.addColorStop(0, rgba(col, 0.85)); r.addColorStop(1, rgba(col, 0));
    g.fillStyle = r; g.fillRect(-32, -32, 64, 64);
  });
}

function leaves(g, dt) {
  const k = X.kind, th = theme();
  const n = Math.round({ leaves: 34, petals: 60, summer: 42 }[k] * X.power * (settings.quality === 'low' ? 0.6 : 1));
  const pal = k === 'leaves' ? LEAF : PETAL;
  if (k === 'summer') sun(g, th);
  while (X.parts.length < n) X.parts.push({ x: Math.random() * 1.1, y: Math.random() * 1.15 - 0.1, z: Math.random(), p: Math.random() * 6.28, r: Math.random() * 6.28, f: 0.7 + Math.random() * 0.9, c: pal[Math.floor(Math.random() * pal.length)], k: Math.random() < 0.55 ? 0 : 1, lie: 0 });
  X.parts.length = Math.min(X.parts.length, n);
  X.parts.sort((a, b) => a.z - b.z);
  const floor = ground();
  for (const p of X.parts) {
    p.p += dt * p.f * (k === 'summer' ? 0.6 : 2);
    const sway = Math.sin(p.p), v = k === 'summer' ? 0.006 + 0.012 * Math.sin(p.p * 0.7) : (k === 'leaves' ? 0.055 : 0.04) * (0.6 + p.z * 0.8);
    if (p.lie > 0) { p.lie -= dt; if (Math.abs(X.gust) > 0.75 && Math.random() < 0.05) { p.lie = 0; p.y -= 0.03; } }
    else {
      // Лист качается: проскальзывает вбок и ныряет в конце каждого маха.
      p.y += v * (0.55 + 0.9 * Math.cos(p.p) ** 2) * dt;
      p.x += (sway * 0.06 * p.f + X.wind * (k === 'summer' ? 0.018 : 0.035)) * dt;
      p.r += (sway * 1.3 + X.wind * 0.35) * dt;
    }
    if (p.x < -0.08) p.x += 1.16; if (p.x > 1.08) p.x -= 1.16;
    if (p.y < -0.12) p.y = 1.05;
    const s = (k === 'leaves' ? 20 + p.z * 34 : k === 'petals' ? 11 + p.z * 17 : 8 + p.z * 22);
    const x = p.x * X.w, y = p.y * X.h;
    if (k !== 'summer' && !p.lie && y > floor.y - s * 0.15 && x > floor.x0 && x < floor.x1 && p.z > 0.35 && p.z < 0.75 && y < floor.y + s) { p.lie = 6 + Math.random() * 12; p.y = (floor.y - s * 0.12) / X.h; }
    if (y > X.h + 50) { p.y = -0.1; p.x = Math.random() * 1.1; continue; }
    if (p.lie < 0) { p.lie = 0; p.y = -0.1; p.x = Math.random(); continue; }
    const tilt = p.lie ? 0.42 : 0.35 + 0.65 * Math.abs(Math.cos(p.p * 1.1 + p.r)); // разворот плоскости листа
    g.globalAlpha = X.fade * (k === 'summer' ? 0.35 + p.z * 0.5 : 0.45 + p.z * 0.5) * (p.lie ? Math.min(1, p.lie) : 1);
    g.setTransform(X.k, 0, 0, X.k, x * X.k, y * X.k);
    if (k !== 'summer') { g.rotate(p.lie ? Math.sin(p.r) * 0.3 : p.r); g.scale(p.lie ? 1 : tilt, p.lie ? tilt : 1); } else g.rotate(p.r * 0.4);
    const im = k === 'summer' ? fluff(th.light ? '#a59a80' : '#fff6e0') : leafSprite(k === 'petals' ? 2 : p.k, p.c);
    g.drawImage(im, -s / 2, -s / 2, s, s);
  }
  g.setTransform(X.k, 0, 0, X.k, 0, 0);
}

/** Летний свет: тёплые лучи из угла медленно ходят. */
function sun(g, th) {
  const c = mix(th.accent, '#ffd98a', 0.75);
  g.save();
  g.globalCompositeOperation = th.light ? 'multiply' : 'lighter';
  g.translate(X.w * 0.86, -X.h * 0.12);
  for (let i = 0; i < 6; i++) {
    const a = 1.75 + i * 0.17 + Math.sin(X.t * 0.11 + i * 1.9) * 0.05, w = 0.035 + 0.025 * Math.sin(X.t * 0.17 + i * 2.7) ** 2, L = X.h * 1.7;
    const r = g.createRadialGradient(0, 0, 0, 0, 0, L);
    r.addColorStop(0, rgba(c, (th.light ? 0.2 : 0.13) * X.fade * (0.6 + 0.4 * Math.sin(X.t * 0.23 + i)))); r.addColorStop(1, rgba(c, 0));
    g.fillStyle = r; g.globalAlpha = 1;
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, L, a - w, a + w); g.closePath(); g.fill();
  }
  g.restore();
}

function fog(g) {
  const th = theme(), c = th.light ? '#ffffff' : mix(solid(th.accent, '#8fa3b8'), '#cfd8e2', 0.72);
  for (let i = 0; i < 9; i++) {
    const r = X.h * (0.34 + 0.05 * (i % 4)), sp = (0.006 + 0.004 * (i % 3)) * (i % 2 ? 1 : -1);
    const x = ((((i * 0.37 + X.t * sp + X.wind * 0.004) % 1.5) + 1.5) % 1.5 - 0.25) * X.w, y = X.h * (0.42 + 0.09 * (i % 6) + 0.03 * Math.sin(X.t * 0.12 + i));
    g.setTransform(X.k * 2.3, 0, 0, X.k, x * X.k, y * X.k);
    const q = g.createRadialGradient(0, 0, 0, 0, 0, r);
    q.addColorStop(0, rgba(c, 0.15 * Math.min(1.6, X.power) * X.fade)); q.addColorStop(1, rgba(c, 0));
    g.fillStyle = q; g.fillRect(-r, -r, r * 2, r * 2);
  }
  g.setTransform(X.k, 0, 0, X.k, 0, 0);
}

// ---------- Погода за окном ----------

export async function fetchWeather(force = false) {
  const p = settings.weatherPlace;
  if (settings.weather !== 'auto' || !p || settings.offline) { if (settings.offline) X.real = null; applyWeather(); return; }
  if (!force && X.real && X.real.key === `${p.lat},${p.lon}` && Date.now() - X.real.at < 25 * 60e3) return;
  try {
    const r = await invoke('weather_now', { lat: p.lat, lon: p.lon });
    X.real = { key: `${p.lat},${p.lon}`, at: Date.now(), code: r.code, temp: r.temp, kind: weatherKind(r.code) };
  } catch (e) {
    if (force) toast(`Погода не ответила: ${e}`);
    // Старую погоду дольше двух часов не показываем: будет сезон.
    if (X.real && Date.now() - X.real.at > 2 * 3600e3) X.real = null;
  }
  applyWeather();
  const el = $('#wx-state');
  if (el) el.textContent = weatherText();
}

export function weatherText() {
  const p = settings.weatherPlace;
  if (!p) return tl('Город пока не выбран');
  if (!X.real) return p.name;
  const c = X.real.code;
  const w = c < 1 ? 'ясно' : c < 4 ? 'облачно' : c < 50 ? 'туман' : c >= 95 ? 'гроза' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'снег' : 'дождь';
  return `${p.name}: ${tl(w)}, ${Math.round(X.real.temp)}°`;
}

/** Поиск города: из нескольких одноимённых выбирает человек. */
export async function pickCity(q, x, y, done) {
  if (!q) return;
  if (settings.offline) { toastGo('Включён режим без интернета', 'online'); return; }
  let list = [];
  try { list = await invoke('weather_city', { name: q, lang: LANG }); } catch (e) { toast(`Погода не ответила: ${e}`); return; }
  if (!list || !list.length) { toast('Такой город не нашёлся'); return; }
  const set = (c) => { settings.weatherPlace = { name: c.name, lat: c.lat, lon: c.lon }; X.real = null; saveSettings(); fetchWeather(true).then(done); };
  if (list.length === 1) { set(list[0]); return; }
  showMenu(list.map((c, i) => `<button class="mi" data-m="${i}" data-noi18n>${esc([c.name, c.area, c.country].filter(Boolean).join(', '))}</button>`).join(''), x, y, (m) => set(list[+m]));
}

export function initWeather() {
  applyWeather();
  fetchWeather();
  setInterval(() => { fetchWeather(); applyWeather(); }, 30 * 60e3);
}
export const weatherState = () => X;
