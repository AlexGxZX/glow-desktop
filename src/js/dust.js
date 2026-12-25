// Glow для ПК — dust.js (1.37): обложка из частиц. При смене трека картинка рассыпается на тысячи
// точек, они закручиваются в вихре и собираются в новую: светлые точки летят на светлые места.

import { S, settings } from './state.js';
import { loadImg, makeGl, program, square, texture } from './glu.js';
import { lumaOrder } from './pure.js';

const VS = `
in vec2 a, b; in vec4 r; // a — cell in the old cover, b — cell in the new one, r — random
uniform sampler2D A, B; uniform float q, n, dpr, side, rad, circle; uniform vec2 view;
out vec4 c; flat out float sq;
float cut(vec2 u){ vec2 e=abs(u-.5)-(.5-rad); float s=length(max(e,0.))+min(max(e.x,e.y),0.)-rad; return mix(1.-step(0.,s), 1.-step(.5,length(u-.5)), circle); }
void main(){
  vec2 ua=(a+.5)/n, ub=(b+.5)/n;
  // every point leaves and lands at its own moment; the wave goes from the corner
  float d=(ua.x*.55+ua.y*.45)*.22+r.x*.13, t=clamp((q-d)/(.64+r.y*.06),0.,1.);
  float e=t*t*t*(t*(t*6.-15.)+10.);
  vec2 p=mix(ua,ub,e)-.5; float fly=sin(3.14159*e), z=(r.z-.35)*fly;
  float an=(1.5+r.w*1.4)*fly*(r.x>.5?1.:.72);
  float s1=sin(an*.55), c1=cos(an*.55);
  p=mat2(c1,s1,-s1,c1)*p*(1.+fly*(.16+r.y*.5));
  p+=fly*.085*vec2(sin(ub.y*13.+q*7.+r.x*4.),cos(ua.x*11.-q*6.+r.w*4.));
  float persp=1./(1.-z*.75);
  p*=persp;
  gl_Position=vec4(p*2.*side/view*vec2(1.,-1.),0.,1.);
  vec3 ca=texture(A,ua).rgb, cb=texture(B,ub).rgb;
  vec3 col=mix(ca,cb,smoothstep(.25,.8,e));
  col+=col*fly*.45+fly*.05;
  float vis=mix(cut(ua),cut(ub),step(.5,e));
  float al=vis*mix(1.,.55+.45*r.z,fly);
  c=vec4(col*al,al*mix(1.,.8,fly));
  gl_PointSize=dpr*side/n*mix(1.06,(.5+r.y*.75)*persp,smoothstep(0.,.18,fly));
  sq=smoothstep(.0,.16,fly);
}`;
const FS = `
in vec4 c; flat in float sq; out vec4 o;
void main(){ vec2 p=gl_PointCoord*2.-1.; float d=dot(p,p); float k=mix(1.,smoothstep(1.,.55,d),sq); if(k<.01) discard; o=c*k; }`;

const D = { cv: null, gl: null, prog: null, dead: false, raf: 0, n: 0, buf: {}, job: 0, end: null };

export const dustWanted = (box) => !D.dead && settings.coverDust !== false && settings.quality !== 'low' && box.offsetWidth >= 40
  && (box.id === 'now-cover' ? S.nowOpen && !document.getElementById('now').matches('.has-scene, .morph, .kino, .milk') : box.id === 'pb-cover' && !S.nowOpen);

function build() {
  D.cv = document.createElement('canvas');
  D.cv.className = 'cv-dust';
  D.cv.setAttribute('aria-hidden', 'true');
  const gl = D.gl = makeGl(D.cv);
  if (!gl) { D.dead = true; return false; }
  D.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); Object.assign(D, { cv: null, gl: null, prog: null, n: 0, buf: {} }); });
  try { D.prog = program(gl, VS, FS); } catch (e) { console.warn('dust', e); D.dead = true; return false; }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return true;
}

function upload(name, data, size) {
  const gl = D.gl, at = gl.getAttribLocation(D.prog.p, name);
  D.buf[name] = D.buf[name] || gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, D.buf[name]);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
}

function stop() {
  cancelAnimationFrame(D.raf); D.raf = 0;
  const f = D.end; D.end = null;
  if (D.cv) D.cv.remove();
  if (f) f();
}

/**
 * Старая картинка рассыпается, новая собирается в box; done — когда полёт кончился.
 * Возвращает false, если эффект не запустить.
 */
export function dust(box, oldImg, newImg, done) {
  if (!dustWanted(box) || (!D.cv && !build())) return false;
  stop();
  const job = ++D.job;
  D.end = done;
  Promise.all([loadImg(oldImg.src), loadImg(newImg.src)]).then(([ia, ib]) => {
    if (job !== D.job) return;
    if (!ia || !ib || !box.isConnected || !newImg.isConnected) { stop(); return; }
    try { start(box, newImg, ia, ib); oldImg.style.visibility = 'hidden'; } catch (e) { console.warn('dust', e); stop(); }
  });
  return true;
}

function start(box, img, ia, ib) {
  const gl = D.gl, big = img.offsetWidth > 120, n = big ? (settings.quality === 'high' ? 170 : 112) : 40;
  if (D.n !== n) {
    D.n = n;
    const r = new Float32Array(n * n * 4).map(() => Math.random());
    upload('r', r, 4);
  }
  const pa = square(ia, n), pb = square(ib, n), read = (c) => c.getContext('2d').getImageData(0, 0, n, n).data;
  const oa = lumaOrder(read(pa), n), ob = lumaOrder(read(pb), n), A = new Float32Array(n * n * 2), B = new Float32Array(n * n * 2);
  for (let i = 0; i < oa.length; i++) { A[i * 2] = oa[i] % n; A[i * 2 + 1] = (oa[i] / n) | 0; B[i * 2] = ob[i] % n; B[i * 2 + 1] = (ob[i] / n) | 0; }
  upload('a', A, 2); upload('b', B, 2);
  for (const t of D.tex || []) gl.deleteTexture(t);
  D.tex = [texture(gl, pa), texture(gl, pb)];
  const host = big ? document.getElementById('now') : document.body;
  host.appendChild(D.cv);
  const cs = getComputedStyle(img), rad = Math.min(0.5, (parseFloat(cs.borderTopLeftRadius) || parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0) / img.offsetWidth);
  const round = ['circle', 'flower', 'cookie'].includes(document.body.dataset.cover) && big ? 1 : 0;
  const T = big ? 1500 : 1100, t0 = performance.now(), dpr = Math.min(2, devicePixelRatio || 1);
  img.classList.add('cv-wait');
  const frame = (now) => {
    if (!img.isConnected) { stop(); return; }
    const q = D.hold ?? Math.max(0, Math.min(1, (now - t0) / T)), r = img.getBoundingClientRect(), side = r.width, pad = big ? 0.75 : 1.1;
    const w = side * (1 + pad * 2);
    Object.assign(D.cv.style, { left: `${r.left - side * pad}px`, top: `${r.top - side * pad}px`, width: `${w}px`, height: `${w}px`, opacity: q > 0.93 ? String((1 - q) / 0.07) : '1' });
    const W = Math.round(w * dpr);
    if (D.cv.width !== W) { D.cv.width = W; D.cv.height = W; }
    // Картинку проявляет сам полёт, а не CSS: на медленном ПК частицы не исчезнут раньше, чем она видна.
    img.style.setProperty('--wait', Math.max(0, Math.min(1, (q - 0.86) / 0.07)).toFixed(3));
    gl.viewport(0, 0, W, W);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const P = D.prog;
    gl.useProgram(P.p);
    D.tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.uniform1i(P.u('A'), 0); gl.uniform1i(P.u('B'), 1);
    for (const [k, v] of Object.entries({ q, n, dpr, side, rad, circle: round })) gl.uniform1f(P.u(k), v);
    gl.uniform2f(P.u('view'), w, w);
    gl.drawArrays(gl.POINTS, 0, n * n);
    if (q < 1) D.raf = requestAnimationFrame(frame);
    else stop();
  };
  D.end = ((f) => () => { img.classList.remove('cv-wait'); img.style.removeProperty('--wait'); f && f(); })(D.end);
  frame(t0);
}
export const dustBusy = () => !!D.raf;
export const dustState = () => D;
