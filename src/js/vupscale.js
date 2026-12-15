// Улучшение картинки видео (1.28): апскейл до размера экрана на видеокарте (WebGL).
// Два прохода, как в AMD FSR 1: увеличение Catmull-Rom (резче билинейного, без «лесенки»)
// и RCAS — адаптивная резкость, которая не пересвечивает края и не усиливает шум.
// Это не нейросеть: 360p не станет настоящим 4K, но станет заметно чётче на большом экране.

// crop — видимая часть кадра (x, y, ширина, высота в долях): в «Заполнить» края за экраном не считаем.
const VS = `attribute vec2 p; varying vec2 uv; uniform vec4 crop;
void main() { uv = p * 0.5 + 0.5; uv.y = 1.0 - uv.y; uv = crop.xy + uv * crop.zw; gl_Position = vec4(p, 0.0, 1.0); }`;
// Второй проход читает промежуточную текстуру — она уже в порядке строк экрана.
const VS2 = `attribute vec2 p; varying vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// Catmull-Rom за 9 выборок с билинейной фильтрацией (вместо 16).
const FS_UP = `precision highp float; varying vec2 uv; uniform sampler2D t; uniform vec2 src;
void main() {
  vec2 pos = uv * src; vec2 c = floor(pos - 0.5) + 0.5; vec2 f = pos - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)); vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)); vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2; vec2 o12 = w2 / w12;
  vec2 t0 = (c - 1.0) / src, t3 = (c + 2.0) / src, t12 = (c + o12) / src;
  vec3 r = texture2D(t, vec2(t0.x, t0.y)).rgb * w0.x * w0.y + texture2D(t, vec2(t12.x, t0.y)).rgb * w12.x * w0.y + texture2D(t, vec2(t3.x, t0.y)).rgb * w3.x * w0.y
    + texture2D(t, vec2(t0.x, t12.y)).rgb * w0.x * w12.y + texture2D(t, vec2(t12.x, t12.y)).rgb * w12.x * w12.y + texture2D(t, vec2(t3.x, t12.y)).rgb * w3.x * w12.y
    + texture2D(t, vec2(t0.x, t3.y)).rgb * w0.x * w3.y + texture2D(t, vec2(t12.x, t3.y)).rgb * w12.x * w3.y + texture2D(t, vec2(t3.x, t3.y)).rgb * w3.x * w3.y;
  gl_FragColor = vec4(clamp(r, 0.0, 1.0), 1.0);
}`;

// RCAS (Robust Contrast Adaptive Sharpening) из FSR 1, без шумоподавления.
const FS_SHARP = `precision highp float; varying vec2 uv; uniform sampler2D t; uniform vec2 px; uniform float sharp;
void main() {
  vec3 b = texture2D(t, uv + vec2(0.0, -px.y)).rgb, d = texture2D(t, uv + vec2(-px.x, 0.0)).rgb, e = texture2D(t, uv).rgb;
  vec3 f = texture2D(t, uv + vec2(px.x, 0.0)).rgb, h = texture2D(t, uv + vec2(0.0, px.y)).rgb;
  vec3 mn = min(min(min(b, d), min(f, h)), e), mx = max(max(max(b, d), max(f, h)), e);
  vec3 hitMin = mn / (4.0 * mx + 1e-4), hitMax = (1.0 - mx) / (4.0 * mn - 4.0 - 1e-4);
  vec3 l = max(-hitMin, hitMax);
  float lobe = max(-0.1875, min(max(l.r, max(l.g, l.b)), 0.0)) * sharp;
  gl_FragColor = vec4(clamp((lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0), 0.0, 1.0), 1.0);
}`;

/** Нужен ли апскейл: кадр заметно меньше места на экране. */
export const needUpscale = (vw, vh, w, h) => vw > 0 && vh > 0 && (w > vw * 1.15 || h > vh * 1.15);

export class Upscaler {
  constructor(canvas) {
    this.cv = canvas;
    this.ok = false;
    this.sharp = 0.8;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) return;
    this.gl = gl;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = (fs, vs = VS) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); return p; };
    try {
      this.pUp = prog(FS_UP);
      this.pSharp = prog(FS_SHARP, VS2);
    } catch (e) { console.warn('upscale', e); return; }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = () => {
      const x = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, x);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return x;
    };
    this.tSrc = tex();
    this.tMid = tex();
    this.fb = gl.createFramebuffer();
    this.ok = true;
  }

  /** Нарисовать кадр `video` (его часть `crop`) в холст размера w×h (пиксели экрана). false — не вышло. */
  draw(video, w, h, crop = [0, 0, 1, 1]) {
    if (!this.ok) return false;
    const gl = this.gl, cv = this.cv;
    if (cv.width !== w || cv.height !== h) {
      cv.width = w; cv.height = h;
      gl.bindTexture(gl.TEXTURE_2D, this.tMid);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tMid, 0);
    }
    try {
      gl.bindTexture(gl.TEXTURE_2D, this.tSrc);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    } catch (e) { console.warn('upscale frame', e); this.ok = false; return false; }
    // 1) увеличение в промежуточную текстуру
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.pUp);
    gl.uniform1i(gl.getUniformLocation(this.pUp, 't'), 0);
    gl.uniform2f(gl.getUniformLocation(this.pUp, 'src'), video.videoWidth, video.videoHeight);
    gl.uniform4f(gl.getUniformLocation(this.pUp, 'crop'), crop[0], crop[1], crop[2], crop[3]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // 2) резкость на экран
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.tMid);
    gl.useProgram(this.pSharp);
    gl.uniform1i(gl.getUniformLocation(this.pSharp, 't'), 0);
    gl.uniform2f(gl.getUniformLocation(this.pSharp, 'px'), 1 / w, 1 / h);
    gl.uniform1f(gl.getUniformLocation(this.pSharp, 'sharp'), this.sharp);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}
