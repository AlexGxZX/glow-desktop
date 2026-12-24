// Звук: демо-трек синтезируется на месте, скорость следует за диском. Без внешних файлов.
export class Sound {
  constructor() { this.rate = 0; this.vol = .8; this.dur = 1; this.env = new Float32Array(1); this.bands = new Float32Array(1); }
  async demo() {
    const SR = 44100, bpm = 88, b = 60 / bpm, bars = 32, D = bars * 4 * b + 2.5, C = new OfflineAudioContext(2, Math.ceil(SR * D), SR), T = (bar, beat) => (bar * 4 + beat) * b;
    const master = C.createDynamicsCompressor(); master.threshold.value = -14; master.ratio.value = 3; const mg = C.createGain(); mg.gain.value = .82; master.connect(mg).connect(C.destination);
    const noise = C.createBuffer(1, SR, SR), nd = noise.getChannelData(0); let s = 1; for (let i = 0; i < SR; i++) { s = (s * 16807) % 2147483647; nd[i] = s / 1073741823 - 1; }
    const rv = C.createConvolver(), ir = C.createBuffer(2, SR * 2.2, SR); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 1073741823 - 1) * Math.exp(-i / SR * 2.6) * .5; } } rv.buffer = ir; const rg = C.createGain(); rg.gain.value = .32; rv.connect(rg).connect(master);
    const duck = C.createGain(); duck.connect(master); duck.connect(rv); const f = m => 440 * 2 ** ((m - 69) / 12);
    const osc = (type, fr, t, d, g, a, r, out, det = 0, cut = 0) => { const o = C.createOscillator(), G = C.createGain(); o.type = type; o.frequency.value = fr; o.detune.value = det; G.gain.setValueAtTime(0, t); G.gain.linearRampToValueAtTime(g, t + a); G.gain.setValueAtTime(g, t + Math.max(a, d - r)); G.gain.linearRampToValueAtTime(0, t + d); let n = o; if (cut) { const q = C.createBiquadFilter(); q.type = 'lowpass'; q.frequency.setValueAtTime(cut, t); q.frequency.exponentialRampToValueAtTime(cut * .45, t + d); q.Q.value = 1.2; o.connect(q); n = q; } n.connect(G).connect(out); o.start(t); o.stop(t + d + .02); return o; };
    const hit = (t, g, d, hp, out = master) => { const n = C.createBufferSource(), q = C.createBiquadFilter(), G = C.createGain(); n.buffer = noise; n.loop = true; q.type = 'highpass'; q.frequency.value = hp; G.gain.setValueAtTime(g, t); G.gain.exponentialRampToValueAtTime(.0008, t + d); n.connect(q).connect(G).connect(out); n.start(t, t % .7); n.stop(t + d); };
    const ch = [[50, 57, 60, 64, 67], [43, 58, 62, 65, 69], [48, 55, 59, 62, 67], [45, 55, 60, 61, 64]], mel = [[0, 76], [1.5, 74], [2.5, 72], [3.5, 69], [4.5, 67], [6, 69], [8, 72], [9.5, 71], [10.5, 67], [12, 64], [13.5, 65], [14.5, 69]];
    for (let bar = 0; bar < bars; bar++) { const c = ch[bar % 4], t = T(bar, 0), full = bar >= 4 && bar < 30 && !(bar >= 16 && bar < 18);
      for (const n of c.slice(1)) for (const d of [-7, 6]) osc('sawtooth', f(n), t, 4 * b + .25, .032, .35, .5, duck, d, bar < 4 ? 500 + bar * 180 : 1300);
      for (const [q, l, o] of [[0, 1.4, 0], [1.75, .6, 0], [2.5, 1.2, 0], [3.5, .45, 12]]) if (bar > 1) { osc('sine', f(c[0] - 12 + o), t + q * b, l * b, .34, .012, .08, duck); osc('triangle', f(c[0] - 12 + o), t + q * b, l * b, .10, .01, .08, duck, 0, 420); }
      if (full) { for (const q of bar % 4 === 3 ? [0, 1.75, 2.5, 3.5] : [0, 1.75, 2.5]) { const k = t + q * b, o = C.createOscillator(), G = C.createGain(); o.frequency.setValueAtTime(150, k); o.frequency.exponentialRampToValueAtTime(44, k + .11); G.gain.setValueAtTime(.95, k); G.gain.exponentialRampToValueAtTime(.001, k + .34); o.connect(G).connect(master); o.start(k); o.stop(k + .36); hit(k, .10, .012, 2500); duck.gain.setValueAtTime(.45, k); duck.gain.linearRampToValueAtTime(1, k + .26); }
        for (const q of [1, 3]) { hit(t + q * b + .008, .34, .19, 1400); hit(t + q * b + .008, .12, .4, 3200, rv); osc('triangle', 190, t + q * b, .09, .22, .002, .07, master); }
        for (let i = 0; i < 8; i++) hit(t + (i * .5 + (i % 2 ? .06 : 0)) * b, i % 2 ? .10 : .055, i % 4 === 3 ? .16 : .045, 7500); }
      if (bar >= 8 && bar < 30 && bar % 4 === 0) for (const [q, n] of mel) if (!(bar === 16 && q > 8)) { const k = t + q * b; osc('sine', f(n), k, 1.5, .11, .006, 1.4, duck); osc('sine', f(n) * 3.01, k, .4, .022, .003, .38, duck); osc('sine', f(n), k + .75 * b, 1, .035, .006, .9, duck); } }
    return C.startRendering();
  }
  setBuffer(buf) { // огибающая баса (60 точек/с) и громкость для рисунка дорожек
    this.buf = buf; this.dur = buf.duration; const d = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.round(sr / 60), n = Math.ceil(d.length / hop), E = new Float32Array(n), F = new Float32Array(n), k = 1 - Math.exp(-2 * Math.PI * 130 / sr); let lp = 0, lp2 = 0;
    for (let i = 0; i < n; i++) { let a = 0, r = 0; for (let j = i * hop, e = Math.min(d.length, j + hop); j < e; j++) { lp += (d[j] - lp) * k; lp2 += (lp - lp2) * k; a += lp2 * lp2; r += d[j] * d[j]; } E[i] = Math.sqrt(a / hop); F[i] = Math.sqrt(r / hop); }
    const top = q => { const s = Float32Array.from(q).sort(); return s[Math.floor(s.length * .985)] || 1; }, te = top(E), tf = top(F); for (let i = 0; i < n; i++) { E[i] = Math.min(1, E[i] / te); F[i] = Math.min(1, F[i] / tf); } this.env = E; this.loud = F;
    const G = this.groove = new Uint8Array(2048 * 4); for (let i = 0; i < 2048; i++) { const a = Math.floor(i / 2048 * n), z = Math.max(a + 1, Math.floor((i + 1) / 2048 * n)); let v = 0; for (let j = a; j < z; j++) v += F[j] || 0; v = Math.min(255, v / (z - a) * 255); G.set([v, v, v, 255], i * 4); }
    if (this.src) { this.stopAt(); } return this;
  }
  bass(t) { const x = t * 60, i = Math.floor(x), f = x - i; return (this.env[i] || 0) * (1 - f) + (this.env[i + 1] || 0) * f; }
  enable() {
    if (!this.ctx) { const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.out = c.createGain(); this.out.gain.value = this.vol; this.out.connect(c.destination); this.music = c.createGain(); this.music.gain.value = 0; this.bs = c.createBiquadFilter(); this.bs.type = 'lowshelf'; this.bs.frequency.value = 130; this.tr = c.createBiquadFilter(); this.tr.type = 'highshelf'; this.tr.frequency.value = 5500; this.music.connect(this.bs).connect(this.tr); { const l = this.lp = c.createBiquadFilter(), p = this.pan = c.createStereoPanner(), d = this.dry = c.createGain(), w = this.send = c.createGain(), v = c.createConvolver(), n = c.sampleRate * 1.4 | 0, ir = c.createBuffer(2, n, c.sampleRate); l.type = 'lowpass'; l.frequency.value = 20000; w.gain.value = 0; for (let k = 0; k < 2; k++) { const a = ir.getChannelData(k); let q = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate; q += ((Math.random() * 2 - 1) - q) * (.75 - Math.min(.6, t * .9)); a[i] = q * Math.exp(-t * 5.2) * (i < 300 ? i / 300 : 1) * .32; } } v.buffer = ir; this.tr.connect(l).connect(p).connect(d).connect(this.out); this.tr.connect(w).connect(v).connect(this.out); this.at = {}; } this.setEq(this.eb || 0, this.et || 0);
      const len = c.sampleRate * 7, cb = c.createBuffer(1, len, c.sampleRate), d = cb.getChannelData(0); let q = 0; for (let i = 0; i < len; i++) { q += ((Math.random() * 2 - 1) - q) * .12; d[i] = q * .014; } for (let i = 0; i < 90; i++) { const p = Math.random() * (len - 200) | 0, a = (Math.random() ** 4) * .35 + .02; for (let j = 0; j < 60; j++) d[p + j] += a * Math.exp(-j / 7) * (Math.random() * 2 - 1); }
      this.crk = c.createGain(); this.crk.gain.value = 0; const s = c.createBufferSource(); s.buffer = cb; s.loop = true; s.connect(this.crk).connect(this.out); s.start(); this.crs = s; }
    this.on = true; return this.ctx.resume();
  }
  // звук места: громкость по расстоянию, сторона, глухота за спиной, отзвук комнаты
  place(gain, pan, lp, wet) { if (!this.ctx) return; const t = this.ctx.currentTime, a = this.at, f = (n, p, v, e) => { if (Math.abs((a[n] ?? 1e9) - v) > e) { a[n] = v; p.setTargetAtTime(v, t, .09); } }; f('g', this.dry.gain, gain, .01); f('p', this.pan.pan, pan, .01); f('l', this.lp.frequency, lp, 60); f('w', this.send.gain, wet, .005); }
  // где сейчас запись на самом деле, даже если кадры задержались
  now(pos) { return this.src && this.on ? Math.min(this.dur, this.est + (this.ctx.currentTime - this.lt) * this.rate) : pos; }
  mute() { this.on = false; this.stopAt(); if (this.ctx) this.crk.gain.value = 0; }
  stopAt() { if (this.src) { const s = this.src; this.src = null; this.music.gain.setTargetAtTime(0, this.ctx.currentTime, .012); setTimeout(() => { try { s.stop(); } catch { } }, 90); } }
  // вызывается каждый кадр: опущена ли игла, место и скорость
  sync(down, pos, rate, dust = 1) {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return; const c = this.ctx, t = c.currentTime;
    this.crk.gain.setTargetAtTime(down ? Math.min(1, rate) * .55 * dust : 0, t, .02); this.crs.playbackRate.setTargetAtTime(Math.max(.05, rate), t, .03);
    if (!down) return this.stopAt(); const dt = t - (this.lt || t); this.lt = t; if (this.src) this.est += dt * this.rate;
    if (this.src && Math.abs(this.est - pos) > .18) this.stopAt();
    if (!this.src) { const s = this.src = c.createBufferSource(); s.buffer = this.buf; s.connect(this.music); s.start(t, Math.min(pos, this.dur - .01)); this.est = pos; }
    this.rate = rate; this.src.playbackRate.setTargetAtTime(Math.max(.0001, rate), t, .012); this.music.gain.setTargetAtTime(Math.min(1, rate * 4) * (this.duck ?? 1), t, .015);
  }
  setEq(b, t) { this.eb = b; this.et = t; if (this.bs) { this.bs.gain.value = b; this.tr.gain.value = t; } }
  // настоящий спектр текущего места трека: БПФ 2048, 26 полос от 40 Гц до 16 кГц
  spectrum(t) {
    const N = 2048, o = this._s ||= { re: new Float32Array(N), im: new Float32Array(N), out: new Float32Array(26), t: -1 }; if (o.t === t) return o.out; o.t = t; const { re, im, out } = o, d = this.buf.getChannelData(0), sr = this.buf.sampleRate, p = Math.max(0, Math.floor(t * sr) - N / 2);
    for (let i = 0, j = 0; i < N; i++) { re[j] = (d[p + i] || 0) * (.5 - .5 * Math.cos(6.28318 * i / N)); im[j] = 0; let m = N >> 1; while (m && j & m) { j ^= m; m >>= 1; } j |= m; }
    for (let L = 2; L <= N; L <<= 1) { const a = -6.283185 / L, H = L >> 1, cr = Math.cos(a), ci = Math.sin(a); for (let i = 0; i < N; i += L) { let wr = 1, wi = 0; for (let k = i; k < i + H; k++) { const q = k + H, x = re[q] * wr - im[q] * wi, y = re[q] * wi + im[q] * wr; re[q] = re[k] - x; im[q] = im[k] - y; re[k] += x; im[k] += y; const w = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = w; } } }
    for (let b = 0; b < 26; b++) { const f0 = 40 * 400 ** (b / 26), f1 = 40 * 400 ** ((b + 1) / 26), i0 = Math.max(1, Math.floor(f0 / sr * N)), i1 = Math.max(i0 + 1, Math.ceil(f1 / sr * N)); let m = 0; for (let i = i0; i < i1; i++) m = Math.max(m, re[i] * re[i] + im[i] * im[i]); out[b] = Math.min(1, Math.max(0, (10 * Math.log10(m + 1e-9) + 12 + b * .75) / 56)); } return out;
  }
  loudAt(t) { return this.loud[Math.floor(t * 60)] || 0; }
  setVol(v) { this.vol = v; if (this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, .02); }
}
