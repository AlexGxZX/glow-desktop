// Glow для ПК — milk.js (2.1): движок визуализатора. Рисует на своём холсте и ничего не знает о плеере:
// ему дают шаг времени, звук (instr.js), цвета и обложку. Поэтому им пользуются и экран плеера, и съёмка клипа.

import { makeGl, program } from './glu.js';
import { FEEL, MILK, compSrc, warpSrc } from './milkglsl.js';

const VS = 'in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }';
const COPY = 'in vec2 v; out vec4 o; uniform sampler2D prev; uniform vec2 dir; void main(){ vec3 c = texture(prev,v).rgb*.227; c += (texture(prev,v+dir*1.385).rgb+texture(prev,v-dir*1.385).rgb)*.316; c += (texture(prev,v+dir*3.231).rgb+texture(prev,v-dir*3.231).rgb)*.0703; o = vec4(c,1.); }';
// Линии, кольца и точки: полоса с мягким краем. s — поперёк линии −1…1, для точек — квадрат −1…1.
const LVS = 'in vec4 a; in vec4 b; out vec2 s; out vec4 col; uniform float asp; void main(){ s = a.zw; col = b; gl_Position = vec4(a.x/asp,a.y,0.,1.); }';
const LFS = 'in vec2 s; in vec4 col; out vec4 o; void main(){ float d = s.y > 5. ? abs(s.x) : length(s); float g = max(0.,1.-d); o = vec4(col.rgb*(g*g*.55+smoothstep(.62,.2,d)*.75)*col.a, 0.); }';
const CVS = 'in vec4 a; in vec4 b; out vec2 s; out float al; uniform float asp; void main(){ s = a.zw; al = b.a; gl_Position = vec4(a.x/asp,a.y,0.,1.); }';
const CFS = 'in vec2 s; in float al; out vec4 o; uniform sampler2D cover; void main(){ vec2 d = min(s,1.-s); float e = smoothstep(0.,.03,min(d.x,d.y)); o = vec4(texture(cover,s).rgb*al*e, al*e); }';

const FIX = VS.replace('in vec2 p;', 'layout(location=0) in vec2 p;');
function begin(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const sh = gl.createShader(t); gl.shaderSource(sh, `#version 300 es\nprecision highp float;\n${src}`); gl.compileShader(sh); gl.attachShader(p, sh); gl.deleteShader(sh); }
  gl.linkProgram(p);
  return p;
}
function finish(gl, p) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || 'link');
  const loc = {};
  return { p, u: (n) => (n in loc ? loc[n] : (loc[n] = gl.getUniformLocation(p, n))) };
}

const MAXV = 9000;
/** Простой повторяемый случай: одинаковое зерно — одинаковая картина (нужно клипу). */
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 12), 0x297a2d39); return ((t ^ (t >>> 15)) >>> 0) / 4294967296; }; }

/** Цвета картины из пикселей обложки: до пяти разных оттенков, видимых в темноте. */
export function milkPalette(px, fallback = [124, 92, 255]) {
  const B = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  let col = 0, all = 0;
  if (px) for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
    all++;
    if (c < 22 || mx < 36) continue;
    let h = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
    h = Math.floor(h * 4) % 24;
    const w = (c / 255) ** 1.4 * (mx / 255);
    B[h][0] += w; B[h][1] += r * w; B[h][2] += g * w; B[h][3] += b * w; col += w;
  }
  const out = [], hues = [];
  if (all && col / all > 0.012) {
    const near = (a, b) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));
    for (const [h, x] of [...B.entries()].sort((a, b) => b[1][0] - a[1][0])) {
      if (x[0] < col * 0.03 || out.length >= 4 || hues.some((q) => near(q, h) < 3)) continue;
      hues.push(h); out.push([x[1] / x[0], x[2] / x[0], x[3] / x[0]]);
    }
  } else if (px && all) { // чёрно-белая обложка — холодный и тёплый белый, без выдуманных цветов
    return [[225, 232, 245], [150, 165, 190], [245, 236, 224], [120, 124, 138]];
  }
  if (!out.length) out.push(fallback);
  const vivid = ([r, g, b]) => { const mx = Math.max(r, g, b, 1), mn = Math.min(r, g, b), k = 245 / mx; return [r, g, b].map((v) => Math.round(Math.max(0, (v - mn * 0.55) * mx / Math.max(1, mx - mn * 0.55)) * k)); };
  const turn = ([r, g, b], d) => { // соседние оттенки, если обложка одноцветная
    const c = Math.cos(d), s = Math.sin(d), q = (1 - c) / 3, z = Math.sqrt(1 / 3) * s;
    return [r * (c + q) + g * (q - z) + b * (q + z), r * (q + z) + g * (c + q) + b * (q - z), r * (q - z) + g * (q + z) + b * (c + q)].map((v) => Math.max(0, Math.min(255, v)));
  };
  const base = out.length;
  for (let i = 0; out.length < 4; i++) out.push(turn(out[i % base], [0.55, -0.6, 1][i % 3]));
  return out.map(vivid);
}

export class Milk {
  constructor(canvas, { seed = Date.now(), glOpts = {} } = {}) {
    this.cv = canvas;
    const gl = this.gl = makeGl(canvas, { alpha: false, powerPreference: 'high-performance', ...glOpts });
    if (!gl) { this.dead = true; return; }
    this.half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.R = rng(seed);
    this.tri = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tri);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.vaoT = gl.createVertexArray(); gl.bindVertexArray(this.vaoT);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vb = new Float32Array(MAXV * 8); this.vn = 0;
    this.lin = gl.createBuffer(); this.vaoL = gl.createVertexArray(); gl.bindVertexArray(this.vaoL);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lin); gl.bufferData(gl.ARRAY_BUFFER, this.vb.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
    this.pr = {}; this.blur = this._prog(VS, COPY); this.post = this._prog(VS, FEEL); this.line = this._prog(LVS, LFS, ['a', 'b']); this.pic = this._prog(CVS, CFS, ['a', 'b']);
    this.lut = this._tex(gl.REPEAT); this.cov = this._tex(gl.CLAMP_TO_EDGE); this.hasCover = false;
    gl.bindTexture(gl.TEXTURE_2D, this.cov); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 80, 140, 255]));
    this.T = 0; this.S = 0; this.wv = new Float32Array(128); this.pk = 0.12; this.parts = [];
    this.lv = { kick: 0, bass: 0, snare: 0, hat: 0, voice: 0, keys: 0 };
    this.fe = { rage: 0, sad: 0, joy: 0, dark: 0 }; this.shock = 0;
    this.cols = this.goal = [[124, 92, 255], [255, 92, 200], [60, 200, 255], [255, 180, 90]]; this.colK = 1; this._lut();
    this.now = null; this.old = null; this.k = 1; this.frames = 0;
  }

  // Точка входа атрибутов фиксирована, иначе у каждой программы пришлось бы держать свой набор вершин.
  _prog(vs, fs, attrs = ['p']) {
    const gl = this.gl, P = program(gl, attrs.reduce((s, a, i) => s.replace(new RegExp(`in vec(\\d) ${a};`), `layout(location=${i}) in vec$1 ${a};`), vs), fs);
    return P;
  }

  _tex(wrap) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [p, v] of [[gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    return t;
  }

  _fbo(w, h, half = true) {
    const gl = this.gl, tex = this._tex(gl.CLAMP_TO_EDGE), fb = gl.createFramebuffer();
    const put = (half) => { gl.bindTexture(gl.TEXTURE_2D, tex); if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); };
    half = half && this.half;
    put(half);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (half && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { this.half = false; put(false); }
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fb, w, h };
  }

  /** Размер холста и внутренней картины (inner — доля точек холста). Прошлый кадр при этом не теряется. */
  resize(w, h, inner = 1) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    const iw = Math.max(2, Math.round(w * inner)), ih = Math.max(2, Math.round(h * inner)), key = `${w}|${h}|${iw}|${ih}`;
    if (key === this.key || this.dead) return;
    this.key = key; this.asp = w / h; this.w = iw; this.h = ih;
    const gl = this.gl, was = this.A;
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    const drop = [this.C, this.B, this.s1, this.s2, this.h1, this.h2];
    this.A = this._fbo(iw, ih); this.B = this._fbo(iw, ih); this.C = this._fbo(w, h, false);
    const s = [Math.max(2, iw >> 2), Math.max(2, ih >> 2)], z = [Math.max(2, iw >> 4), Math.max(2, ih >> 4)];
    this.s1 = this._fbo(...s); this.s2 = this._fbo(...s); this.h1 = this._fbo(...z); this.h2 = this._fbo(...z);
    if (was) { this._blurPass(was, this.A, 0, 0); drop.push(was); }
    for (const f of drop) if (f) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb); }
  }

  setCover(img) {
    if (this.dead || !img) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.cov);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); this.hasCover = true; } catch { /* чужая картинка без CORS */ }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  /** Новые цвета перетекают за пару секунд. */
  setColors(cols, fast = false) { this.from = this.cols.map((c) => c.slice()); this.goal = cols; this.colK = fast ? 1 : 0; if (fast) { this.cols = cols; this._lut(); } }

  _lut() {
    const gl = this.gl, W = 64, d = new Uint8Array(W * 4), n = this.cols.length;
    for (let i = 0; i < W; i++) {
      const x = i / W * n, a = this.cols[Math.floor(x) % n], b = this.cols[(Math.floor(x) + 1) % n], f = x % 1, k = f * f * (3 - 2 * f);
      for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.sqrt(a[c] * a[c] * (1 - k) + b[c] * b[c] * k);
      d[i * 4 + 3] = 255;
    }
    this.lutD = d;
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }
  _col(x) { const i = (Math.floor((((x % 1) + 1) % 1) * 64) % 64) * 4, d = this.lutD; return [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]; }

  /** Собрать программы картины. Делается заранее, чтобы смена не дёргала кадр. */
  warm(id) {
    if (this.dead || !MILK[id]) return false;
    if (!this.pr[id]) this.pr[id] = { warp: this._prog(VS, warpSrc(MILK[id])), comp: this._prog(VS, compSrc(MILK[id])) };
    return true;
  }

  /** То же без ожидания: видеокарта собирает программы сама, пока идёт показ. true — уже можно показывать. */
  prep(id) {
    if (this.dead || !MILK[id]) return false;
    if (this.pr[id]) return true;
    const gl = this.gl, W = this.wait || (this.wait = {});
    this.par ??= gl.getExtension('KHR_parallel_shader_compile') || false;
    if (!W[id]) W[id] = [warpSrc(MILK[id]), compSrc(MILK[id])].map((fs) => begin(gl, FIX, fs));
    if (this.par && W[id].some((p) => !gl.getProgramParameter(p, this.par.COMPLETION_STATUS_KHR))) return false;
    const [warp, comp] = W[id].map((p) => finish(gl, p));
    delete W[id];
    this.pr[id] = { warp, comp };
    return true;
  }

  /** Перейти к картине `id` за `secs` секунд. */
  show(id, secs = 2.6) {
    if (!this.warm(id)) return;
    const it = { id, P: MILK[id], q: [this.R(), this.R(), this.R(), this.R()], hue: this.R() };
    if (this.now && secs > 0) { this.old = this.now; this.k = 0; this.fade = secs; } else { this.old = null; this.k = 1; }
    this.now = it;
  }

  _u(P, it, keep) {
    const gl = this.gl, L = this.lv;
    gl.useProgram(P.p);
    const f = (n, x) => gl.uniform1f(P.u(n), x);
    let unit = 0;
    for (const [n, t] of [['prev', this.src], ['soft', this.s1.tex], ['haze', this.h1.tex], ['lut', this.lut], ['cover', this.cov]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(P.u(n), unit++); }
    f('asp', this.asp); f('K', this.K); f('T', this.T); f('S', this.S); f('k', it.m);
    for (const n in L) f(n, L[n]);
    for (const n in this.fe) f(n, this.fe[n]);
    f('level', this.level); f('build', this.build);
    gl.uniform4f(P.u('q'), ...it.q); gl.uniform2f(P.u('px'), 1 / this.w, 1 / this.h);
    if (keep !== undefined) f('keep', keep);
  }
  _tri(out) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null); gl.viewport(0, 0, out ? out.w : this.cv.width, out ? out.h : this.cv.height); gl.bindVertexArray(this.vaoT); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  _blurPass(src, dst, dx, dy) { const gl = this.gl, P = this.blur; gl.disable(gl.BLEND); gl.useProgram(P.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(P.u('prev'), 0); gl.uniform2f(P.u('dir'), dx / src.w, dy / src.h); this._tri(dst); }

  /**
   * Кадр. a: { inst, wave (128), level, build, play, feel: { rage, sad, joy, dark, hit } }.
   * Яркость от ударов почти не зависит: бьёт размер и движение, поэтому экран не мигает.
   */
  frame(dt, a) {
    if (this.dead || !this.now || !this.A) return;
    const gl = this.gl, L = this.lv, e = Math.exp;
    dt = Math.min(0.05, Math.max(0.001, dt));
    for (const n in L) L[n] += ((a.inst[n] || 0) - L[n]) * (1 - e(-dt * (a.inst[n] > L[n] ? 38 : 16)));
    this.level = a.level || 0; this.build = a.build || 0;
    const F = this.fe, fl = a.feel || {};
    for (const n in F) F[n] = Math.max(0, Math.min(1, fl[n] || 0));
    this.shock = fl.hit ? 1 : Math.max(0, this.shock - dt / 0.9);
    const go = (0.25 + 0.75 * (a.play ?? 1)) * (1 + 0.45 * F.rage - 0.28 * F.sad * (1 - F.rage));
    this.K = dt * 60 * go; this.T += dt; this.S += dt * go * (0.55 + 1.1 * this.level + 0.9 * L.bass + 0.6 * this.build);
    // Осциллограмма: громкость выравнивается, форма чуть сглажена.
    let pk = 0; for (const x of a.wave) pk = Math.max(pk, Math.abs(x));
    this.pk = Math.max(pk, this.pk * e(-dt * 0.9), 0.03);
    const W = a.wave, n = W.length;
    for (let i = 0; i < 128; i++) { const j = i * n / 128 | 0, x = ((W[j - 1] ?? W[j]) + 2 * W[j] + (W[j + 1] ?? W[j])) / 4 / this.pk; this.wv[i] += ((x || 0) - this.wv[i]) * (1 - e(-dt * 34)); }
    if (this.colK < 1) { this.colK = Math.min(1, this.colK + dt / 1.8); const q = this.colK; this.cols = this.goal.map((c, i) => c.map((v, j) => (this.from[i % this.from.length][j]) * (1 - q) + v * q)); this._lut(); }
    if (this.k < 1) { this.k = Math.min(1, this.k + dt / this.fade); if (this.k >= 1) this.old = null; }

    this.now.m = this.old ? this.k : 1; if (this.old) this.old.m = 1;
    const both = this.old ? [this.old, this.now] : [this.now];
    // 1. Прошлый кадр течёт. 2. Музыка рисует. 3. Размытие. 4. Показ.
    this.src = this.A.tex;
    gl.disable(gl.BLEND);
    for (const it of both) {
      if (it !== both[0]) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); }
      this._u(this.pr[it.id].warp, it, it.P.keep ** this.K);
      this._tri(this.B);
    }
    for (const it of both) this._draw(it, it === this.now ? this.k : 1 - this.k, dt, a);
    [this.A, this.B] = [this.B, this.A];
    this._blurPass(this.A, this.s2, 4 / 2, 0); this._blurPass(this.s2, this.s1, 0, 1); this._blurPass(this.s1, this.s2, 1, 0); this._blurPass(this.s2, this.s1, 0, 1.6);
    this._blurPass(this.s1, this.h2, 3, 0); this._blurPass(this.h2, this.h1, 0, 1.4); this._blurPass(this.h1, this.h2, 1.4, 0); this._blurPass(this.h2, this.h1, 0, 1.4);
    this.src = this.A.tex;
    gl.disable(gl.BLEND);
    for (const it of both) {
      if (it !== both[0]) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
      const P = this.pr[it.id].comp;
      this._u(P, it);
      gl.uniform1f(P.u('seed'), this.frames % 16); gl.uniform1f(P.u('bright'), (1 + 0.1 * L.kick) * (a.light ?? 1));
      this._tri(this.C);
    }
    gl.disable(gl.BLEND);
    const Z = this.post;
    gl.useProgram(Z.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.C.tex); gl.uniform1i(Z.u('prev'), 0);
    gl.uniform1f(Z.u('T'), this.T % 600); gl.uniform1f(Z.u('asp'), this.asp); gl.uniform1f(Z.u('kick'), L.kick); gl.uniform1f(Z.u('shock'), this.shock);
    for (const n in F) gl.uniform1f(Z.u(n), F[n]);
    this._tri(null);
    this.frames++;
  }

  // ---------- Что рисует музыка ----------

  _v(x, y, s, t, c, al) { if (this.vn >= MAXV) return; const i = this.vn++ * 8, b = this.vb; b[i] = x; b[i + 1] = y; b[i + 2] = s; b[i + 3] = t; b[i + 4] = c[0]; b[i + 5] = c[1]; b[i + 6] = c[2]; b[i + 7] = al; }
  /** Ломаная толщиной w с мягкими краями: f(i) → [x, y], color(i) → [цвет, сила]. */
  _path(n, f, w, color, closed) {
    const P = []; for (let i = 0; i < n; i++) P.push(f(i));
    const m = closed ? n : n - 1;
    const nr = (i) => { const a = P[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = P[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l * w, dx / l * w]; };
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n, a = P[i], b = P[j], na = nr(i), nb = nr(j), [c, ca] = color(i), [d, da] = color(j);
      const q = [[a[0] + na[0], a[1] + na[1], 1, c, ca], [a[0] - na[0], a[1] - na[1], -1, c, ca], [b[0] + nb[0], b[1] + nb[1], 1, d, da], [b[0] - nb[0], b[1] - nb[1], -1, d, da]];
      for (const k of [0, 1, 2, 2, 1, 3]) this._v(q[k][0], q[k][1], q[k][2], 9, q[k][3], q[k][4]);
    }
  }
  _dot(x, y, r, c, al) { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]) this._v(x + a * r, y + b * r, a, b, c, al); }

  _flush(P = this.line, over = false) {
    const gl = this.gl;
    if (!this.vn) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.B.fb); gl.viewport(0, 0, this.w, this.h);
    gl.enable(gl.BLEND); if (over) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); else gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.useProgram(P.p); gl.uniform1f(P.u('asp'), this.asp);
    if (over) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.cov); gl.uniform1i(P.u('cover'), 0); }
    gl.bindVertexArray(this.vaoL); gl.bindBuffer(gl.ARRAY_BUFFER, this.lin);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vb.subarray(0, this.vn * 8));
    gl.drawArrays(gl.TRIANGLES, 0, this.vn);
    this.vn = 0; gl.disable(gl.BLEND);
  }

  _draw(it, w, dt, a) {
    const L = this.lv, S = this.S, wv = this.wv, asp = this.asp, wide = Math.max(1, asp), tau = Math.PI * 2, fit = Math.min(1, asp * 1.15);
    const base = w * this.K * (0.16 + 0.95 * Math.min(1, this.level * 1.5)) * (a.play ?? 1), H = it.hue + S * 0.012;
    if (base < 0.002) return;
    for (const [kind, o] of it.P.draw) {
      const by = o.by ? 0.5 + 0.9 * L[o.by] : 1, c = (x) => this._col(H + (o.hue || 0) + x);
      if (kind === 'wave') {
        const n = 128, sp = (o.span || 0.9) * asp;
        this._path(n, (i) => { const u = i / (n - 1), x = o.rev ? wv[n - 1 - i] : wv[i], e = Math.sin(u * Math.PI) ** 0.6; return [(u * 2 - 1) * sp, o.y + (o.up ? Math.abs(x) : x) * o.amp * e * (0.6 + 0.6 * L.bass)]; },
          o.w * (1 + 1.1 * L.kick), (i) => [c(i / n * 0.3), base * 0.34 * by * Math.sin(i / (n - 1) * Math.PI) ** 0.5], false);
      } else if (kind === 'ring') {
        const n = 128, r0 = o.r * fit * (1 + 0.34 * L.kick + 0.12 * L.bass);
        // начало и конец волны сшиваются, иначе на кольце виден шов
        this._path(n, (i) => { const u = i / n, j = o.rev ? n - 1 - i : i, s = Math.min(1, Math.min(u, 1 - u) * 8), x = wv[j] * s + (wv[0] + wv[127]) / 2 * (1 - s), g = u * tau + S * (o.rev ? -0.22 : 0.17), r = r0 + x * o.amp * fit * 0.62; return [Math.cos(g) * r, Math.sin(g) * r]; },
          o.w * (1 + 0.9 * L.kick), (i) => [c(Math.abs(i / n - 0.5) * 0.6), base * 0.3 * by], true);
      } else if (kind === 'poly' || kind === 'star') {
        const st = kind === 'star', n = st ? o.n * 2 : o.n, r = o.r * fit * (1 + 0.5 * L.kick), t = S * o.spin;
        const pt = (i) => { const q = st && i % 2 ? r * (0.42 + 0.16 * L.bass) : r, g = i / n * tau + t + Math.PI / 2; return [Math.cos(g) * q, Math.sin(g) * q]; }, m = 14;
        this._path(n * m, (i) => { const j = Math.floor(i / m), f = (i % m) / m, A = pt(j), B = pt((j + 1) % n); return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f]; }, o.w * (1 + L.kick), (i) => [c(Math.floor(i / m) / n * 0.4), base * (0.22 + 0.4 * L.kick)], true);
      } else if (kind === 'blob') {
        for (let i = 0; i < o.n; i++) { const g = S * (0.23 + 0.07 * i) + i * 2.4, r = o.r * fit * (0.45 + 0.55 * Math.sin(S * 0.19 + i * 1.7)); this._dot(Math.cos(g) * r * wide ** 0.5, Math.sin(g * 1.31) * r, o.size * (0.7 + 0.7 * L.kick + 0.4 * L.keys), c(i / o.n * 0.5), base * (0.05 + 0.13 * L.bass + 0.16 * L.keys)); }
      } else if (kind === 'arms') {
        for (let i = 0; i < o.n; i++) { const u = (i + this.R()) / o.n, r = (0.06 + u * (o.far || 0.95)) * wide ** 0.4 * fit, g = (i % o.arms) / o.arms * tau + u * 3.1 + S * 0.32 + (this.R() - 0.5) * 0.24; this._dot(Math.cos(g) * r, Math.sin(g) * r, 0.006 + 0.012 * this.R() + 0.012 * L.kick, c(u * 0.5), base * (0.16 + 0.34 * L.bass) * (1.1 - u * 0.6)); }
      } else if (kind === 'dust') {
        for (let i = 0; i < o.n * (0.2 + L.keys + L.hat) * 0.5; i++) this._dot((this.R() * 2 - 1) * asp, this.R() * 2 - 1, 0.004 + 0.01 * this.R(), c(this.R() * 0.4), base * 0.6);
      } else if (kind === 'stars') { // искры — это тарелки
        const m = o.n * L.hat;
        for (let i = 0; i < m; i++) { const x = (this.R() * 2 - 1) * asp, y = o.top ? 0.1 + this.R() * 0.85 : this.R() * 2 - 1; this._dot(x, y, 0.005 + 0.011 * this.R(), [1, 1, 1], base * 0.9); }
      } else if (kind === 'burst') {
        if (a.inst.hits && a.inst.hits.kick > 0.3 && w > 0.5) for (let i = 0; i < o.n; i++) { const g = this.R() * tau, s = 0.35 + this.R() * 1.5; this.parts.push([0, 0, Math.cos(g) * s, Math.sin(g) * s, 0.7 + this.R() * 0.6, this.R() * 0.5]); }
        if (this.parts.length > 240) this.parts.splice(0, this.parts.length - 240);
        for (const p of this.parts) { p[0] += p[2] * dt; p[1] += p[3] * dt; p[4] -= dt; if (p[4] > 0) this._dot(p[0], p[1], 0.016 * p[4] + 0.004, c(p[5]), base * 0.8); }
        this.parts = this.parts.filter((p) => p[4] > 0);
      } else if (kind === 'lamps') { // огни за стеклом: крупные и размытые
        for (let i = 0; i < o.n; i++) { const g = i * 2.399, x = Math.sin(g * 1.7 + it.q[0] * 9 + S * 0.015) * asp * 0.95, y = -0.25 + 0.75 * Math.sin(g * 2.9 + it.q[1] * 9); this._dot(x, y, 0.09 + 0.08 * ((i * 0.37) % 1) + 0.03 * L.kick, c(i / o.n), base * (0.09 + 0.16 * L[['bass', 'keys', 'voice'][i % 3]])); }
      } else if (kind === 'heart') {
        const n = 96, r = o.r * fit * (1 + 0.22 * L.kick + 0.08 * L.bass) / 16;
        this._path(n, (i) => { const g = i / n * tau, s = Math.sin(g), z = 1 + 0.12 * wv[i] * Math.min(1, Math.min(i, n - i) / 10); return [16 * s * s * s * r * z, (13 * Math.cos(g) - 5 * Math.cos(2 * g) - 2 * Math.cos(3 * g) - Math.cos(4 * g) + 2.5) * r * z]; }, o.w * (1 + L.kick), (i) => [c(Math.abs(i / n - 0.5) * 0.5), base * (0.2 + 0.25 * L.kick + 0.15 * L.voice)], true);
      } else if (kind === 'embers') {
        for (let i = 0; i < o.n * (0.4 + L.hat + L.bass); i++) this._dot((this.R() * 2 - 1) * asp, -1 + this.R() * 0.9, 0.004 + 0.008 * this.R(), [1, 0.75, 0.4], base * 1.3);
      } else if (kind === 'spikes') { // рваное кольцо: каждый второй зуб тянется за звуком
        const n = o.n * 2;
        this._path(n, (i) => { const g = i / n * tau + S * 0.1, x = Math.abs(wv[(i * 5) % 128]), r = o.r * fit * (1 + 0.4 * L.kick) + (i % 2 ? x * o.amp * (0.45 + 0.75 * L.voice) : -0.03); return [Math.cos(g) * r, Math.sin(g) * r]; }, o.w, (i) => [i % 2 ? c(0.1) : [1, 0.35, 0.25], base * 0.42], true);
      } else if (kind === 'bolts') {
        for (let b = 0; b < o.n; b++) { if (this.R() > 0.25 + 0.75 * L.snare) continue; let y = (this.R() - 0.5) * 0.5; const n = 26, Y = []; for (let i = 0; i < n; i++) { Y.push(y); y += (this.R() - 0.5) * 0.3; } this._path(n, (i) => [(i / (n - 1) * 2 - 1) * asp, Y[i]], 0.008, (i) => [c(i / n * 0.2), base * 0.8 * Math.sin(i / (n - 1) * Math.PI)], false); }
      } else if (kind === 'cover') {
        this._flush();
        const n = 6, al = Math.min(0.85, w * this.K * (0.03 + 0.28 * L.kick + 0.06 * L.voice));
        const r = o.r * fit * (1 + 0.28 * L.kick), g = Math.sin(S * 0.21) * 0.35, co = Math.cos(g), si = Math.sin(g), z = [0, 0, 0];
        for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]].slice(0, n)) this._v((x * co - y * si) * r, (x * si + y * co) * r, x / 2 + 0.5, y / 2 + 0.5, z, al);
        this._flush(this.pic, true);
      }
    }
    this._flush();
  }

  /** Отдать видеопамять. */
  free() {
    if (this.dead) return;
    this.dead = true;
    const x = this.gl.getExtension('WEBGL_lose_context');
    if (x) x.loseContext();
  }
}
