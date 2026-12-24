// Glow для ПК — exp/tvsound.js (2.0): звуки телевизора и магнитофона в сцене VHS.
// Щелчки, шипение и мотор считаются на лету (Web Audio), готовых записей нет. Тембр динамика
// песне даёт звуковое ядро (audio_set { tv }), видео — такая же цепочка фильтров здесь.

import { engine, saveSettings, settings } from '../state.js';
import { VV } from './tv.js';
import { G, H } from './world.js';

let actx = null, n = null;
const gain = (v) => { const g = actx.createGain(); g.gain.value = v; return g; };
const filter = (type, f, q = 0.7, db = 0) => { const b = actx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = db; return b; };
const chain = (...a) => { a.reduce((x, y) => (x.connect(y), y)); return a[a.length - 1]; };
const osc = (f, type = 'sine') => { const o = actx.createOscillator(); o.type = type; o.frequency.value = f; return o; };

function build() {
  if (n) return n;
  try { actx = new AudioContext(); } catch { return null; }
  n = { in: gain(1), dry: gain(1), wet: gain(0), bed: gain(0), fx: gain(1) };
  chain(n.in, n.dry, actx.destination);
  // Динамик: маленький бумажный диффузор в деревянном ящике — моно, узкая полоса, лёгкий перегруз.
  const mono = gain(1);
  mono.channelCount = 1;
  mono.channelCountMode = 'explicit';
  const sh = actx.createWaveShaper();
  sh.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.6) / Math.tanh(1.6));
  sh.oversample = '2x';
  chain(n.in, mono, filter('highpass', 150), filter('peaking', 330, 1.1, 4), filter('peaking', 2300, 1, 4.5), gain(0.5), sh, filter('lowpass', 5600), filter('lowpass', 7200), n.wet, actx.destination);
  // Шум — одна петля на всё.
  const b = (n.noise = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate)), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // Фон: шипение ленты и сетевой гул.
  const s = actx.createBufferSource();
  s.buffer = b;
  s.loop = true;
  chain(s, filter('highpass', 1800), filter('lowpass', 6500), gain(0.01), n.bed);
  s.start();
  for (const [f, a] of [[50, 0.01], [100, 0.007], [150, 0.002]]) { const o = osc(f); chain(o, gain(a), n.bed); o.start(); }
  n.bed.connect(actx.destination);
  n.fx.connect(actx.destination);
  return n;
}

/** Громкость звука: мгновенная атака и спад до нуля за d секунд. */
const env = (t, a, d, up = 0.0015) => { const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + up); g.gain.exponentialRampToValueAtTime(0.0001, t + d); return g; };

/** Шумовой удар: полоса f, резонанс q, громкость a, длина d. */
function hit(at, f, q, a, d, to) {
  const t = actx.currentTime + at, s = actx.createBufferSource(), b = filter('bandpass', f, q);
  s.buffer = n.noise;
  if (to) b.frequency.exponentialRampToValueAtTime(to, t + d);
  chain(s, b, env(t, a, d), n.fx);
  s.start(t, Math.random() * 1.2, d + 0.05);
}
/** Глухой тон: корпус отзывается на удар. */
function thud(at, f, a, d) {
  const t = actx.currentTime + at, o = osc(f);
  o.frequency.setValueAtTime(f * 1.5, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
  chain(o, env(t, a, d, 0.003), n.fx);
  o.start(t);
  o.stop(t + d + 0.02);
}
/** Мотор: набирает и сбрасывает обороты. */
function motor(at, d, f, a) {
  const t = actx.currentTime + at, o = osc(f, 'sawtooth'), g = gain(0);
  o.frequency.setValueAtTime(f * 0.4, t);
  o.frequency.exponentialRampToValueAtTime(f, t + d * 0.35);
  o.frequency.setValueAtTime(f, t + d * 0.75);
  o.frequency.exponentialRampToValueAtTime(f * 0.35, t + d);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(a, t + 0.05);
  g.gain.setValueAtTime(a, t + d * 0.8);
  g.gain.linearRampToValueAtTime(0, t + d);
  chain(o, filter('bandpass', f * 5, 1.2), g, n.fx);
  o.start(t);
  o.stop(t + d + 0.02);
  hit(at, 2600, 0.8, a * 0.35, d);
}

const SOUNDS = {
  click() { hit(0, 3200, 3, 0.5, 0.018); hit(0.004, 900, 4, 0.4, 0.035); thud(0, 170, 0.1, 0.06); },
  key() { hit(0, 1500, 2.5, 0.4, 0.025); thud(0.002, 110, 0.16, 0.09); hit(0.07, 2100, 3, 0.14, 0.02); },
  fizz() { hit(0, 3000, 0.3, 0.26, 0.42, 4600); thud(0, 70, 0.14, 0.12); },
  tape(dir) {
    hit(0, 700, 2, 0.45, 0.05); thud(0, 85, 0.24, 0.14); motor(0.06, 0.5, dir < 0 ? 96 : 112, 0.12);
    hit(0.62, 1100, 2.5, 0.36, 0.04); thud(0.62, 95, 0.2, 0.12); motor(0.68, 0.42, 78, 0.09);
  },
  /** Включение: реле, хлопок кинескопа и тающий треск статики. */
  power() {
    hit(0, 1900, 3, 0.4, 0.03); thud(0.05, 52, 0.36, 0.42); hit(0.1, 4200, 0.5, 0.05, 0.9);
    for (let i = 0; i < 9; i++) hit(0.12 + Math.random() * 0.6, 5200, 2, 0.1 * Math.random(), 0.012);
  },
};

let was = null, timer = 0;
const play = (name, arg) => { TVS.log = name; SOUNDS[name](arg); };

export const TVS = {
  get on() { return settings.tvSound !== false; },
  toggle() { settings.tvSound = !TVS.on; saveSettings(); TVS.set(); },

  /** Звук видео — через динамик телевизора. */
  plug(v) {
    if (!build()) return;
    try {
      const s = actx.createMediaElementSource(v.el);
      v.an = actx.createAnalyser();
      v.an.fftSize = 1024;
      v.buf = new Float32Array(1024);
      chain(s, v.an, n.in);
    } catch (e) { console.warn('tv sound', e); }
  },

  /** Каждый кадр сцены: по изменениям понимает, что должно прозвучать. f — лицо сцены (песня или видео). */
  tick(f) {
    const p = was, loud = G.vol > 0 && (G.playing || VV.on());
    const q = (was = { m: VV.m, tm: VV.tm ?? VV.m, tk: f.tk.id, on: f.playing, sh: G.shuf, rep: G.rep, lk: G.on('like'), spk: TVS.on, loud: loud || !!p?.loud });
    if (!q.loud || !build()) return;
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    if (!p || !p.loud) { if (TVS.on) play('power'); return; }
    if (p.spk !== q.spk) { play('click'); return; }
    if (!TVS.on) return;
    if (p.tm !== q.tm) play('click');
    if (p.m !== q.m) play('fizz');
    else if (p.tk !== q.tk) play('tape', f.dir);
    else if (p.on !== q.on) play('key');
    if (p.sh !== q.sh || p.rep !== q.rep || (p.lk !== q.lk && p.tk === q.tk)) play('key');
  },

  /** Динамик и фон слышны только в открытой сцене VHS. */
  set() {
    const here = H.live && H.id === 'vhs' && TVS.on;
    engine.setTv(here && !VV.solo);
    if (!n) return;
    const v = G.vol * G.vol, to = (a, x) => a.setTargetAtTime(x, actx.currentTime, 0.05);
    to(n.dry.gain, here ? 0 : 1);
    to(n.wet.gain, here ? 1 : 0);
    to(n.fx.gain, H.live ? v : 0);
    to(n.bed.gain, here && !document.hidden && (VV.on() ? !VV.paused : G.playing) ? v : 0);
  },

  open() { was = null; clearInterval(timer); timer = setInterval(TVS.set, 200); TVS.set(); },
  /** Сцена закрылась: ядро играет чисто, аудиоустройство отпускаем. */
  close() {
    clearInterval(timer);
    TVS.set();
    const c = actx;
    actx = n = null;
    if (c) setTimeout(() => c.close().catch(() => {}), 200);
  },
};
