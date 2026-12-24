// Мост между 3D-домом и плеером Glow (2.0). Играет всегда сам Glow: его ядро, эквалайзер, очередь.
// Сцена только показывает и нажимает кнопки: опустилась игла, значит «играй», подняли, значит «пауза».
// Чтобы свет и стрелки жили под музыку, сцена получает от ядра копию трека в моно.
import { Sound } from './sound.js';

const T = window.__TAURI__, flag = location.hash.includes('glow');
export const LITE = location.hash.includes('lite');
export const inGlow = !!(flag && T?.event && T?.core);
const invoke = (n, a) => T.core.invoke(n, a);
const NAME = 'world3d';
export const cmd = (k, v) => { T.event.emit('w3d-cmd', { k, ...v }).catch(() => { }); };

/** Частота копии: чем длиннее запись, тем грубее, иначе двухчасовой сет занял бы сотни мегабайт. */
export const pcmRate = dur => dur < 900 ? 24000 : dur < 2400 ? 12000 : dur < 7200 ? 6000 : 3000;
export const silence = dur => new AudioBuffer({ length: Math.max(3000, Math.round((dur || 1) * 3000)), sampleRate: 3000 });
/** Моно-копия трека из ядра. null: трек из сети или файл не читается, сцена играет без огибающей. */
export async function pcm(path, dur) {
  const rate = pcmRate(dur); let d; try { d = await invoke('audio_pcm', { path, rate }); } catch (e) { console.warn('3D: копия трека', e); return null; }
  const s = new Int16Array(d instanceof ArrayBuffer ? d : new Uint8Array(d).buffer); if (s.length < rate / 2) return null;
  const b = new AudioBuffer({ length: s.length, sampleRate: rate }), o = b.getChannelData(0); for (let i = 0; i < s.length; i++) o[i] = s[i] / 32768; return b;
}

export class GlowSound extends Sound {
  constructor() { super(); this.st = { path: '', playing: false, t: 0, dur: 0 }; this.stT = 0; this.path = ''; this.follow = true; this.was = false; this.pos1 = 0; this.hold = 0; this.quietTill = 0; this.pend = 0; this.pick = null; }
  time() { return this.st.playing ? Math.min(this.st.dur || 1e9, this.st.t + (performance.now() - this.stT) / 1000) : this.st.t; }
  /** Запись выбрали в самой сцене: поставили диск, кассету или катушку. Пока Glow её не заиграл, прежняя песня плеера сцену назад не тянет. */
  choose(path) { this.path = path; this.other = this.ext = this.follow = false; this.pend = 0; this.pick = path && path !== this.st.path ? { path, from: this.st.path } : null; }
  mine() { return !!this.path && this.st.path === this.path; }
  /** Glow сообщил, что у него играет. Свои же только что нажатые кнопки эхом не считаются. */
  told(s) {
    const now = performance.now(); if (this.pend && s.path !== this.pend && now < this.pendT) return false; 
    if (this.pick && (s.path !== this.pick.from || this.pend)) this.pick = null; // заиграла выбранная, Glow сменил песню сам или не смог открыть файл
    this.pend = 0; const old = this.st; this.st = { ...s, playing: now < this.quietTill && s.path === old.path ? old.playing : s.playing }; this.stT = now;
    if (s.path !== old.path) this.other = s.path !== this.path; if (s.path === this.path) this.other = false; if (old.playing && !this.st.playing) this.ext = true; else if (this.st.playing) { this.ext = false; if (!old.playing) this.follow = true; } // остановил сам плеер: сцена не спорит, а повторяет
    if (s.vol !== undefined && now > (this.volT || 0)) { this.vol = s.vol; if (this.out) this.out.gain.value = Math.max(.25, s.vol); } return true;
  }
  now(pos) { return this.mine() && this.st.playing ? this.time() : pos; }
  ask(k, v) { this.quietTill = performance.now() + 900; cmd(k, v); }
  /** Каждый кадр. Возвращает место в треке, которому верит сцена: пока Glow играет, часы его. */
  sync(down, pos, rate, dust = 1) {
    const now = performance.now(), want = down && rate > .35 && !!this.path; if (this.on && this.ctx?.state === 'running') { const t = this.ctx.currentTime; this.crk.gain.setTargetAtTime(down ? Math.min(1, rate) * .55 * dust : 0, t, .02); this.crs.playbackRate.setTargetAtTime(Math.max(.05, rate), t, .03); }
    this.rate = rate; const jump = Math.abs(pos - this.pos1) > .35 + rate * .2; let out = pos;
    if (!want) this.ext = false; if (this.other || this.ext && this.mine()) { this.was = want; this.pos1 = pos; if (this.ext && this.mine()) out = this.pos1 = this.time(); return out; }
    if (want) {
      if (!this.mine()) { if (this.pend !== this.path) { this.pend = this.path; this.pendT = now + 4000; const l = this.list?.() || [this.path]; this.st = { ...this.st, path: this.path, playing: true, t: pos, dur: this.dur }; this.stT = now; this.ask('play', { path: this.path, list: l, at: pos > 1 ? pos : 0 }); } }
      else {
        if (!this.st.playing) { this.st.t = this.time(); this.st.playing = true; this.stT = now; if (!this.follow && Math.abs(pos - this.st.t) > .7) this.seek(pos); this.ask('resume'); }
        else if (!this.follow && (jump || !this.was) && Math.abs(pos - this.time()) > .7) this.seek(pos);
        out = this.time();
      } this.follow = false;
    } else if (this.st.playing && !this.follow && this.path) { this.st.t = this.time(); this.st.playing = false; this.ask('pause'); }
    else if (this.follow && !this.st.playing && this.st.path) this.follow = false;
    this.was = want; this.pos1 = out; return out;
  }
  seek(pos) { this.st.t = pos; this.stT = performance.now(); this.ask('seek', { t: pos }); }
  stopAt() { }
  setVol(v) { this.vol = v; this.volT = performance.now() + 600; if (this.out) this.out.gain.value = Math.max(.25, v); clearTimeout(this.vt); this.vt = setTimeout(() => cmd('vol', { v }), 60); }
}

/** Связь: первое сообщение от плеера (трек, библиотека), дальше обновления. */
export async function link(on) {
  let first; const got = new Promise(r => first = r);
  await T.event.listen('w3d', e => { const p = e.payload || {}; if (p.hello) first(p); else on(p); }, { target: { kind: 'WebviewWindow', label: NAME } }).catch(() => T.event.listen('w3d', e => { const p = e.payload || {}; if (p.hello) first(p); else on(p); }));
  for (let i = 0; i < 4; i++) { cmd('hello'); const r = await Promise.race([got, new Promise(q => setTimeout(q, 1500))]); if (r) return r; } return null;
}
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0) % 2147483000 + 1; };
/** Альбомы Glow → пластинки для полки. [название, исполнитель, год, жанр, обложка, [[путь, название, исполнитель, длина], …]] */
export const albums = l => (l || []).map(([t, a, y, g, cover, tr], i) => { const sd = hash(a + t); return { id: 'g' + i, t, a, y: y || 0, g: g || '', cover, sd, w: Math.min(.12, .056 + sd % 13 * .001 + tr.length * .0012), tracks: tr.map(([path, t, a, dur]) => ({ path, t, a, dur })) }; });
