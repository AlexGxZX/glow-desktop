// Вывод на Chromecast и DLNA (1.35). Тот же интерфейс, что у Engine из audio.js: пока подключено
// устройство, CoreEngine отдаёт ему все команды. Звук играет само устройство (src-tauri/src/cast.rs),
// поэтому эквалайзер, кроссфейд и визуал от ударов на него не действуют.
import { TAURI, invoke } from './util.js';

const ZERO = { bass: 0, mid: 0, high: 0, level: 0, beat: 0, bandBeat: { bass: 0, mid: 0, high: 0 } };

export class CastEngine extends EventTarget {
  constructor(name, volume) {
    super();
    this.name = name;
    this.volume = volume;
    this.muted = false;
    this.track = null;
    this.playing = false;
    this.duration = 0;
    this.loop = false;
    this._n = Math.floor(Date.now() / 1000) * 1000; // номера загрузок не повторяются между подключениями
    this._t = 0;
    this._at = 0;
    this._moving = false; // устройство правда играет (не буферизует)
    this._hold = 0; // после перемотки устройство ещё пару секунд сообщает старое время
    this._dead = false;
    if (TAURI && TAURI.event) TAURI.event.listen('cast-status', (e) => this._on(e.payload || {})).then((off) => { if (this._dead) off(); else this._off = off; });
    this._timer = setInterval(() => { if (this._moving) this.dispatchEvent(new Event('timeupdate')); }, 250);
  }

  /** Закончить: устройство отключили или оно пропало. */
  dispose() {
    this._dead = true;
    clearInterval(this._timer);
    this._off && this._off();
  }

  get time() {
    const t = this._t + (this._moving ? (performance.now() - this._at) / 1000 : 0);
    return this.duration ? Math.min(this.duration, t) : t;
  }

  _set(t) { this._t = t; this._at = performance.now(); }

  _on(s) {
    if (this._dead) return;
    if (s.state === 'gone') { this.dispatchEvent(new CustomEvent('gone', { detail: s.error || '' })); return; }
    if (Number.isFinite(s.volume) && !this.muted && performance.now() - (this._volAt || 0) > 1500 && Math.abs(s.volume - this.volume) > 0.005) {
      this.volume = s.volume;
      this.dispatchEvent(new CustomEvent('volume', { detail: s.volume }));
    }
    if (!this.track || s.n !== this._n) return;
    if (s.state === 'ended') {
      this._moving = false;
      this._set(this.duration);
      if (this.loop) { this.load(this.track, { autoplay: true }); return; }
      this.playing = false;
      this._over = true;
      this.dispatchEvent(new Event('statechange'));
      this.dispatchEvent(new Event('ended'));
      return;
    }
    if (s.state === 'error') {
      this._moving = this.playing = false;
      this.dispatchEvent(new CustomEvent('error', { detail: this.track }));
      return;
    }
    const was = this.playing;
    const here = this.time;
    this._moving = s.state === 'playing';
    if (s.state === 'playing') this.playing = true;
    if (s.state === 'paused') this.playing = false;
    this._set(performance.now() < this._hold && Math.abs(s.t - here) > 2 ? here : s.t);
    if (was !== this.playing) this.dispatchEvent(new Event('statechange'));
    this.dispatchEvent(new Event('timeupdate'));
  }

  load(track, { autoplay = true, startAt = 0 } = {}) {
    this.track = track;
    this.duration = track.duration || 0;
    this.playing = autoplay;
    this._moving = false;
    this._over = false;
    this._hold = 0;
    this._set(startAt);
    const n = ++this._n;
    invoke('cast_load', { load: {
      n, path: track.path, title: track.title || '', artist: track.artist || '', album: track.album || '',
      cover: track.cover || '', duration: track.duration || 0, start: startAt, play: autoplay,
    } }).catch((e) => {
      if (n !== this._n || this._dead) return;
      console.warn('cast', e);
      this.playing = false;
      this.dispatchEvent(new CustomEvent('error', { detail: track }));
    });
    this.dispatchEvent(new Event('statechange'));
  }

  _cmd(cmd, value) { if (!this._dead) invoke('cast_cmd', { cmd, value }).catch(() => {}); }
  prepareNext() { /* устройство берёт следующий трек, когда закончится этот */ }
  play() {
    if (!this.track) return;
    // Доигравший трек устройство уже забыло — загружаем его заново.
    if (this._over) { this.load(this.track, { autoplay: true }); return; }
    this.playing = true; this._cmd('play');
    this.dispatchEvent(new Event('statechange'));
  }
  pause() { this._set(this.time); this._moving = false; this.playing = false; this._cmd('pause'); this.dispatchEvent(new Event('statechange')); }
  stop() { this.pause(); this._set(0); }
  seek(sec) {
    const t = Math.max(0, this.duration ? Math.min(this.duration - 0.5, sec) : sec);
    if (this._over) { this.load(this.track, { autoplay: this.playing, startAt: t }); return; }
    this._set(t);
    this._hold = performance.now() + 2500;
    this._cmd('seek', t);
    this.dispatchEvent(new Event('timeupdate'));
  }
  setLoop(on) { this.loop = !!on; }

  _sendVolume() {
    // Ползунок шлёт десятки значений в секунду — устройству хватит восьми.
    this._volAt = performance.now();
    if (this._volT) return;
    this._volT = setTimeout(() => { this._volT = 0; this._cmd('volume', this.muted ? 0 : this.volume); }, 120);
  }
  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this._sendVolume(); }
  setMuted(m) { this.muted = !!m; this._sendVolume(); }
  fadeOutAndPause() { this.pause(); }

  setReplayGain() {}
  setEq() {}
  setPreamp() {}
  setBalance() {}
  setLimiter() {}
  setBeatSensitivity() {}
  levels() { return ZERO; }
  meters() { return { l: 0, r: 0, pl: 0, pr: 0 }; }
  scope(n) { return new Float32Array(n); }
  spectrum(n) { return new Array(n).fill(0); }
  raw() { return null; }
}
