// Glow для ПК — lux.js (1.37): единый свет. Обложка — настоящая лампа: каждый её край светит своим
// цветом на панель и экран плеера, кнопки отбрасывают от неё длинные мягкие тени. Соседние карточки и
// кнопки получают цветную грань со стороны обложки и тень с другой стороны (класс .lt и переменные).

import { directorLight } from './director.js';
import { S, engine, listMoving, nowShown, settings, visuals } from './state.js';
import { makeGl, program } from './glu.js';
import { art, artAt, artTexture, lift } from './art.js';
import { lightOn } from './pure.js';
import { $ } from './util.js';

const VS = 'in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }';
const NB = 26;
const FS = `
in vec2 v; out vec4 o;
uniform sampler2D art; uniform vec2 size; uniform vec4 src; uniform float reach, power, light, seed, top, rad, cut, open; uniform vec4 box[${NB}]; uniform vec2 kind[${NB}]; uniform int n;
const int RAYS = 7;
float hash(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  vec2 p = vec2(v.x,1.-v.y)*size;
  vec2 c = src.xy, h = src.zw, e = p-c, q = abs(e)-h;
  float d = length(max(q,0.))+min(max(q.x,q.y),0.);
  // the cover itself is cut out by its real rounded corners; while it flies as particles, light fills the hole
  // light goes a little under the edge: the cover turns with the mouse, and its corners must not leave a dark frame behind
  vec2 qr = q+rad+min(h.x,h.y)*cut; float dr = length(max(qr,0.))+min(max(qr.x,qr.y),0.)-rad;
  float outside = max(smoothstep(-3.,1.,dr), min(1.,open*.55));
  // colour of the nearest edge, mixed with the whole cover further away
  vec2 uv = clamp(e/(h+max(d,0.)*.75)*.5+.5,.06,.94);
  float far = clamp(d/reach*2.2,0.,1.);
  vec3 col = mix(textureLod(art,uv,2.4).rgb, textureLod(art,mix(uv,vec2(.5),.35),3.).rgb, far);
  float m = max(col.r,max(col.g,col.b)); col *= min(3.2,1./max(m,.16));
  float hs = max(h.x,h.y), x = max(d,0.)/reach;
  float I = pow(max(0.,1.-x),2.)/(1.+x*5.);
  // soft shadows: rays go to different points of the cover
  float j = hash(gl_FragCoord.xy+seed*61.), sum = 0.;
  vec2 dir = normalize(e+1e-4), side = vec2(-dir.y,dir.x);
  for (int r=0;r<RAYS;r++){
    float a = ((float(r)+j)/float(RAYS)-.5)*2.;
    vec2 s = c+side*a*hs*.8, dv = s-p; float len = length(dv); vec2 w = dv/len; float vis = 1.;
    for (int i=0;i<n;i++){
      vec2 bc = box[i].xy-p; float along = dot(bc,w);
      if (along < 0. || along > len) continue;
      float rad = kind[i].x, off = abs(dot(bc,vec2(-w.y,w.x)));
      float half_ = abs(w.y)*box[i].z+abs(w.x)*box[i].w; half_ = mix(half_, rad, step(.5,rad));
      float hit = 1.-smoothstep(half_-1.5,half_+1.5,off);
      vis *= 1.-hit*kind[i].y*exp(-max(0.,along-half_)/ (70.+hs*.9));
    }
    sum += vis;
  }
  float V = sum/float(RAYS), fade = mix(1.,smoothstep(0.,150.,p.y),top);
  I *= fade; 
  float amt = I*V*outside*power;
  float dn = (hash(gl_FragCoord.xy+17.)-.5)/255.;
  // dark theme: light is added; light theme: paper takes the tint, shadow darkens it
  if (light > .5) { float a = amt*.5; float sh = I*(1.-V)*outside*power*.28; o = vec4(col*a, a+sh); }
  else { float sh = I*(1.-V)*outside*power*.5; o = vec4(max(vec3(0.),col*amt*.62+dn*step(.004,amt)), sh); }
}`;

const L = { cv: null, gl: null, prog: null, slot: {}, dead: false, raf: 0, last: 0, on: false, k: 0, beat: 0, ver: -1, still: 0, src: null, boxes: [], boxAt: 0, scanT: 0, frames: 0, open: 0, until: 0 };

// У стилей из scapes.js свет обложки уже есть в самом фоне.
export const luxOn = () => settings.unilight !== false && !document.body.classList.contains('scape') && !S.mini && !!S.theme && !document.body.classList.contains('vid-open') && document.body.classList.contains('has-track');
const strength = () => (settings.luxPower ?? 0.7) * 1.35 * (settings.style === 'swiss' ? 0.55 : 1);

function build() {
  L.cv = document.createElement('canvas');
  L.cv.id = 'lux';
  L.cv.setAttribute('aria-hidden', 'true');
  L.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); L.cv.remove(); Object.assign(L, { cv: null, gl: null, prog: null, slot: {} }); });
  const gl = L.gl = makeGl(L.cv);
  if (!gl) { L.dead = true; return false; }
  try { L.prog = program(gl, VS, FS); } catch (e) { console.warn('lux', e); L.dead = true; return false; }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(L.prog.p, 'p');
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  return true;
}

const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

/** Что загораживает свет: круглые кнопки, значки, ползунки, строка перемотки. */
function occluders(host, r0) {
  const out = [];
  for (const el of host.querySelectorAll('.play-btn, .icon-btn, .progress-row .time, .sl-thumb')) {
    if (!el.offsetWidth || out.length >= NB) continue;
    const r = rect(el), x = r.x + r.w / 2 - r0.x, y = r.y + r.h / 2 - r0.y;
    // Фигура Material You меньше самой кнопки: тень прячется под ней целиком, а не торчит квадратом.
    if (el.classList.contains('play-btn') && document.body.classList.contains('md3')) { const m = Math.min(r.w, r.h) * 0.36; out.push([x, y, m, m, m, 0.6]); }
    else if (el.classList.contains('play-btn')) out.push([x, y, r.w / 2, r.h / 2, document.body.classList.contains('square') ? 0 : r.w / 2, 0.95]);
    else if (el.classList.contains('time')) out.push([x, y, r.w * 0.36, 4, 0, 0.4]);
    else if (el.classList.contains('sl-thumb')) out.push([x, y, 6, 6, 6, 0.6]);
    else out.push([x, y, 8, 8, r.w * 0.22, 0.5]);
  }
  return out;
}

const kick = () => { L.still = 0; if (L.on && !L.raf && !document.hidden) L.raf = requestAnimationFrame(loop); };

function loop(now) {
  L.raf = 0;
  if (!L.on || document.hidden || !L.cv) return;
  L.raf = requestAnimationFrame(loop);
  if (listMoving()) { L.last = now; return; }
  if (now - L.last < 30 && !S.nowLeaving) return; // за улетающей обложкой свет идёт каждый кадр
  const dt = Math.min(0.06, (now - L.last) / 1000);
  L.last = now;
  const lv = engine.levels(), play = engine.playing;
  L.beat = Math.min(1, L.beat * Math.exp(-dt * 6) + (lv.beat || 0) * 0.9);
  const goal = play ? 0.82 + (lv.level || 0) * 0.35 : 0.45, was = L.k;
  L.k += (goal - L.k) * Math.min(1, dt * 4);
  // Пауза и ничего не меняется — не рисуем.
  if (!play && now > L.until && Math.abs(L.k - was) < 0.002 && L.ver === art.ver && !nowShown()) { if (++L.still > 12) { cancelAnimationFrame(L.raf); L.raf = 0; } return; }
  L.still = 0;
  draw(now);
}

function draw(now) {
  const gl = L.gl, host = L.cv.parentNode, cover = $(nowShown() ? '#now-cover' : '#pb-cover');
  if (!host || !cover || !cover.offsetWidth) return;
  // Экран плеера открывается или закрывается: кнопки едут, тени идут за ними, а не остаются на старом месте.
  const every = now < L.until ? 0 : 400;
  if (!L.src || now - L.boxAt > every || nowShown()) {
    // У плавающей панели есть отступы: холст растягиваем до краёв окна, чтобы свет не обрывался.
    const hr = nowShown() ? null : rect(host), pad = hr ? `0 ${Math.round(hr.x + hr.w - innerWidth)}px ${Math.round(hr.y + hr.h - innerHeight)}px ${Math.round(-hr.x)}px` : '';
    if (L.pad !== pad) { L.pad = pad; L.cv.style.inset = pad && `auto ${pad.slice(2)}`; L.cv.style.width = pad && `${innerWidth}px`; L.cv.style.height = pad && `${Math.round(innerHeight - hr.y + 300)}px`; }
    const r0 = rect(L.cv), r = rect(cover);
    if (!L.src || now - L.boxAt > every) { L.boxes = occluders(host, r0); L.boxAt = now; }
    const cs = getComputedStyle(cover), cr = cs.borderTopLeftRadius, half = Math.min(r.w, r.h) / 2;
    // Обложка вырезана фигурой (восьмиугольник, цветок, печенье): радиуса у неё нет, и вырез под неё — круг поменьше, иначе из-за углов торчит тёмный квадрат.
    const shaped = cs.clipPath !== 'none' || (cs.maskImage || cs.webkitMaskImage || 'none') !== 'none';
    L.src = { cut: shaped ? 0.26 : 0.13, r: shaped ? half : Math.min(half, cr.endsWith('%') ? parseFloat(cr) / 50 * half : parseFloat(cr) || 0), x: r.x + r.w / 2 - r0.x, y: r.y + r.h / 2 - r0.y, w: r.w / 2, h: r.h / 2, W: r0.w, H: r0.h };
    const k = settings.quality === 'low' ? 0.25 : settings.quality === 'high' ? 0.6 : 0.4;
    const w = Math.max(1, Math.round(r0.w * k)), h = Math.max(1, Math.round(r0.h * k));
    if (L.cv.width !== w || L.cv.height !== h) { L.cv.width = w; L.cv.height = h; }
  }
  const s = L.src, P = L.prog, n = L.boxes.length;
  L.ver = art.ver;
  gl.viewport(0, 0, L.cv.width, L.cv.height);
  gl.useProgram(P.p);
  gl.activeTexture(gl.TEXTURE0); artTexture(gl, L.slot); gl.uniform1i(P.u('art'), 0);
  gl.uniform2f(P.u('size'), s.W, s.H);
  gl.uniform4f(P.u('src'), s.x, s.y, s.w, s.h);
  gl.uniform1f(P.u('reach'), nowShown() ? Math.max(s.W * 0.62, 620) : Math.min(760, s.W * 0.6));
  gl.uniform1f(P.u('power'), strength() * L.k * (1 + L.beat * 0.45) * directorLight() * (nowShown() ? 0.62 : 0.55));
  gl.uniform1f(P.u('light'), S.theme.light ? 1 : 0);
  gl.uniform1f(P.u('seed'), (L.frames++ % 16) / 16);
  gl.uniform1f(P.u('top'), nowShown() ? 0 : 1);
  L.open += ((cover.querySelector('.cv-wait') ? 1 : 0) - L.open) * 0.2;
  gl.uniform1f(P.u('rad'), s.r); gl.uniform1f(P.u('cut'), s.cut);
  gl.uniform1f(P.u('open'), S.nowLeaving ? 2 : L.open); // обложка улетает: вырез под неё закрыт светом
  gl.uniform1i(P.u('n'), n);
  if (n) {
    gl.uniform4fv(P.u('box'), L.boxes.flatMap((b) => b.slice(0, 4)));
    gl.uniform2fv(P.u('kind'), L.boxes.flatMap((b) => b.slice(4)));
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ---------- Грани и тени у кнопок и карточек ----------

const LIT = '.btn, .chip, .card-art, .set-card, .stat, .nav.active, body:not(.md3) .play-btn, .search input, .select, .style-card, .row.playing, .row.sel, .queue .q-item.current, .vh-cover, .tb-btn.on, .brand-dot';
const LIT_VARS = ['--lx', '--ly', '--li', '--lc', '--la', '--lb'];
const base = new Map(); // собственная тень элемента: её сохраняем под светом
let mo = null;

function baseShadow(el) {
  const key = `${settings.style}|${el.className.replace(/\s*\bl[tk]\b/g, '')}|${el.tagName}|${el.closest('.now') ? 1 : 0}`;
  if (!base.has(key)) {
    // Под мышью у элемента чужая, «наведённая» тень: запоминать её нельзя, спросим позже.
    if (el.matches(':hover')) { litSoon(500); return '0 0 0 transparent'; }
    const had = el.classList.contains('lt');
    el.classList.remove('lt');
    const s = getComputedStyle(el).boxShadow;
    if (had) el.classList.add('lt');
    if (base.size > 300) base.clear();
    base.set(key, s && s !== 'none' ? s : '0 0 0 transparent');
  }
  return base.get(key);
}

/** Элемент больше не из тех, кого освещаем (пункт меню перестал быть активным): грань гаснет. */
function unlight(el) {
  el.classList.remove('lt', 'lk');
  for (const v of LIT_VARS) el.style.removeProperty(v);
  el._lit = el._lb = null;
}

/** Раздать свет элементам, которые сейчас видны. */
export function litScan() {
  clearTimeout(L.scanT); L.scanT = 0;
  const on = luxOn(), root = S.nowOpen ? $('#now') : $('#app');
  document.body.classList.toggle('lit', on);
  for (const el of document.querySelectorAll('.lt')) if (!on || !el.matches(LIT)) unlight(el);
  if (!on || !root) return;
  const cover = $(S.nowOpen ? '#now-cover' : '#pb-cover');
  if (!cover || !cover.offsetWidth) return;
  const src = rect(cover), reach = S.nowOpen ? Math.max(700, innerWidth * 0.6) : Math.hypot(innerWidth, innerHeight) * 0.85;
  const els = [...root.querySelectorAll(LIT)], todo = [];
  for (const el of els) {
    if (el === cover) continue;
    const r = rect(el);
    if (!r.w || r.y > innerHeight || r.y + r.h < 0) continue;
    todo.push([el, lightOn(src, r, reach)]);
  }
  for (const [el] of todo) el._lb = baseShadow(el);
  const pow = strength();
  for (const [el, l] of todo) {
    const k = Math.min(1, l.k * pow * 1.15), [r, g, b] = lift(artAt(l.u, l.v), S.theme.light ? 150 : 225);
    const sig = `${l.x.toFixed(1)}${l.y.toFixed(1)}${k.toFixed(2)}${r >> 4}${g >> 4}${b >> 4}`;
    if (el._lit === sig && el.classList.contains('lt')) continue;
    el.classList.toggle('lk', el.classList.contains('lt') && !!el._lit);
    el._lit = sig;
    const st = el.style;
    st.setProperty('--lx', l.x.toFixed(2)); st.setProperty('--ly', l.y.toFixed(2)); st.setProperty('--li', k.toFixed(3));
    st.setProperty('--lc', `${r | 0} ${g | 0} ${b | 0}`);
    st.setProperty('--la', `${(Math.atan2(l.x, -l.y) * 180 / Math.PI).toFixed(0)}deg`);
    st.setProperty('--lb', el._lb);
    el.classList.add('lt');
  }
}
export const litSoon = (ms = 90) => { if (!L.scanT) L.scanT = setTimeout(litScan, ms); };

export function initLux() {
  mo = new MutationObserver(() => litSoon(40));
  for (const q of ['#content', '#sidebar', '#queue', '#now-right']) { const el = $(q); if (el) mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); }
  $('#content').addEventListener('scroll', () => litSoon(110), { passive: true });
  window.addEventListener('resize', () => { L.src = null; litSoon(); kick(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  engine.addEventListener('statechange', kick);
}

/** Свет в окне лежит на нижней панели и выходит за неё; на экране плеера — под обложкой. */
export function placeLux() {
  base.clear();
  const on = luxOn();
  if (on && !L.dead && !L.cv && !build() && L.cv) L.cv.remove();
  L.on = on && !!L.cv && !L.dead;
  visuals.lux = L.on;
  if (L.cv && !L.on) L.cv.remove();
  if (L.on) {
    const host = $(nowShown() ? '#now' : '#playerbar');
    if (L.cv.parentNode !== host) {
      if (nowShown()) $('#fx').after(L.cv); else host.prepend(L.cv);
      // На новом месте свет загорается заново: старый кадр с вырезом под обложку остался бы тёмным пятном.
      L.cv.width = L.cv.width;
      L.last = 0;
      if (settings.animations !== false) L.cv.animate({ opacity: [0, 1] }, { duration: 420, easing: 'ease-out' });
    }
    L.src = null; L.until = performance.now() + 1200;
    kick();
  }
  // Цвета доезжают плавно: пересчитываем грани в начале и в конце.
  litScan(); setTimeout(litScan, 550); setTimeout(litScan, 1250);
}
export const luxState = () => L;
