// 1.31: libmpv — видео, которые WebView2 не показывает (AVI, HEVC, WMV, MPEG, старые MKV).
// Кадр рисует mpv в своём окне под прозрачной страницей (src-tauri/src/mpv.rs).
// MpvVideo повторяет ту часть <video>, которой пользуется video.js: время, длительность,
// пауза, скорость, громкость и события — поэтому весь экран видео работает как раньше.

import { TAURI, invoke } from './util.js';

/** Эти форматы WebView2 точно не откроет — сразу в mpv. */
export const MPV_ONLY = /\.(avi|wmv|flv|ts|m2ts|mts|mpg|mpeg|vob|3gp|ogv|divx|rmvb|rm)$/i;

let avail = null;
/** Есть ли libmpv-2.dll (ставится вместе с Glow). */
export async function mpvAvailable() {
  if (!TAURI) return false;
  if (avail === null) avail = await invoke('mpv_check').then(() => true, (e) => { console.warn('libmpv:', e); return false; });
  return avail;
}

/** Обложка видео из mpv (без окна). Путь в кэше обложек или null. */
export async function mpvThumb(path, width = 480) {
  if (!(await mpvAvailable())) return null;
  const r = await invoke('mpv_thumb', { path, width }).catch((e) => { console.warn('mpv thumb', e); return null; });
  if (!r || !r.jpg?.length) return null;
  const p = await invoke('save_cover_bytes', { data: r.jpg }).catch(() => null);
  return p ? { p, duration: r.duration || 0 } : null;
}

const live = new Map(); // номер сеанса → MpvVideo
let bound = false;
function bind() {
  if (bound || !TAURI?.event) return;
  bound = true;
  TAURI.event.listen('mpv-ev', (e) => { const p = e.payload || {}; live.get(p.gen)?._ev(p); });
}

export class MpvVideo extends EventTarget {
  constructor() {
    super();
    this.isMpv = true;
    this.gen = 0;
    this.duration = NaN;
    this.videoWidth = 0; this.videoHeight = 0; this.fps = 0; this.codec = '';
    this.paused = true; this.seeking = false; this.ended = false; this.error = null; this.readyState = 0;
    this.preservesPitch = true;
    this.bitmap = null; // последний снимок кадра — для свечения, обложки и открытки
    this._muted = true; this._vol = 1; this._volSent = -1;
    this._rate = 1; this._sent = 1; this._rateAt = 0; this._rateT = 0;
    this._t = 0; this._tAt = performance.now();
    this._seekBusy = false; this._seekNext = null; this._seekT = 0;
    this._loaded = false; this._closed = false; this._placeKey = '';
  }

  _fire(type) { this.dispatchEvent(new Event(type)); }
  _set(props) { if (this.gen && !this._closed) invoke('mpv_set', { gen: this.gen, props }).catch(() => {}); }
  _cmd(args) { return this.gen && !this._closed ? invoke('mpv_cmd', { gen: this.gen, args }) : Promise.resolve(); }

  /** Открыть файл (картинка без звука; звук включается через muted = false). true — загрузился. */
  async open(path, { start = 0, opts = [] } = {}) {
    bind();
    this._t = start;
    let gen;
    try {
      gen = await invoke('mpv_open', { path, start, audio: false, volume: this._vol, opts });
    } catch (e) {
      this.error = { message: String(e) };
      return false;
    }
    if (this._closed) { invoke('mpv_close', { gen }).catch(() => {}); return false; }
    this.gen = gen;
    live.set(gen, this);
    return new Promise((res) => {
      const done = (ok) => () => { clearTimeout(to); this.removeEventListener('loadedmetadata', yes); this.removeEventListener('error', no); res(ok); };
      const yes = done(true), no = done(false);
      const to = setTimeout(() => { this.error = this.error || { message: 'mpv не открыл файл за 20 с' }; no(); }, 20000);
      this.addEventListener('loadedmetadata', yes);
      this.addEventListener('error', no);
    });
  }

  _ev(p) {
    const now = performance.now();
    switch (p.k) {
      case 'loaded':
        if (p.duration > 0) this.duration = p.duration;
        this._loaded = true;
        this._meta();
        // Файл без картинки (или размер ещё не пришёл) — всё равно готовы.
        setTimeout(() => this._meta(true), 1500);
        break;
      case 'vconf': this._meta(); break;
      case 'restart':
        clearTimeout(this._seekT);
        this.seeking = false; this._tAt = now;
        this._fire('seeked');
        if (!this.paused) this._fire('playing');
        break;
      case 'ended':
        if (!this.ended) { this.ended = true; this.paused = true; this._fire('ended'); }
        break;
      case 'error':
        this.error = { message: p.error || 'ошибка mpv' };
        this._fire('error');
        break;
      case 'p': this._prop(p.n, p.v, now); break;
      default: break;
    }
  }

  _prop(n, v, now) {
    switch (n) {
      case 'time-pos':
        if (typeof v === 'number' && !this.seeking) { this._t = v; this._tAt = now; this.ended = this.ended && v >= (this.duration || 0) - 0.3; }
        break;
      case 'duration': if (v > 0) this.duration = v; break;
      case 'pause': if (v && !this.paused) { this._t = this.currentTime; this.paused = true; } break;
      case 'dwidth': this.videoWidth = v || 0; this._meta(); break;
      case 'dheight': this.videoHeight = v || 0; this._meta(); break;
      case 'eof-reached':
        if (v && !this.ended) { this.ended = true; this.paused = true; this._fire('ended'); } else if (!v) this.ended = false;
        break;
      case 'paused-for-cache': this._fire(v ? 'waiting' : 'playing'); break;
      case 'container-fps': this.fps = v || 0; break;
      case 'video-codec': this.codec = v || ''; break;
      default: break;
    }
  }

  _meta(force = false) {
    if (this.readyState >= 1 || !this._loaded) return;
    if (!(this.videoWidth && this.videoHeight) && !force) return;
    this.readyState = 4;
    this._fire('loadedmetadata');
    this._fire('loadeddata');
  }

  get currentTime() {
    if (this.paused || this.seeking || this.readyState < 1) return this._t;
    // mpv присылает время 10 раз в секунду — между ними считаем сами.
    return this._t + Math.min(0.5, (performance.now() - this._tAt) / 1000) * this._sent;
  }
  set currentTime(t) {
    t = Math.max(0, +t || 0);
    this._t = t; this._tAt = performance.now();
    this.seeking = true; this.ended = false;
    clearTimeout(this._seekT);
    this._seekT = setTimeout(() => { this.seeking = false; }, 3000);
    // Перемотки не копятся: пока идёт одна, запоминаем только последнюю.
    if (this._seekBusy) { this._seekNext = t; return; }
    const go = (x) => {
      this._seekBusy = true;
      this._cmd(['seek', x.toFixed(3), 'absolute+exact']).catch(() => {}).finally(() => {
        this._seekBusy = false;
        if (this._seekNext !== null) { const n = this._seekNext; this._seekNext = null; go(n); }
      });
    };
    go(t);
  }

  play() {
    if (this.ended) this.currentTime = 0;
    if (this.paused) { this._t = this.currentTime; this._tAt = performance.now(); }
    this.paused = false;
    this._set([['pause', 'no']]);
    return Promise.resolve();
  }
  pause() {
    if (!this.paused) this._t = this.currentTime;
    this.paused = true;
    this._set([['pause', 'yes']]);
  }

  get playbackRate() { return this._rate; }
  set playbackRate(r) { this._rate = +r || 1; this._flushRate(); }
  /** Подстройка скорости приходит каждый кадр — в mpv уходит не чаще 5 раз в секунду. */
  _flushRate() {
    if (Math.abs(this._rate - this._sent) < 0.004) return;
    const now = performance.now(), wait = 200 - (now - this._rateAt);
    if (wait > 0) {
      if (!this._rateT) this._rateT = setTimeout(() => { this._rateT = 0; this._flushRate(); }, wait);
      return;
    }
    this._t = this.currentTime; this._tAt = now;
    this._sent = this._rate; this._rateAt = now;
    this._set([['speed', this._rate.toFixed(4)]]);
  }

  get volume() { return this._vol; }
  set volume(x) {
    this._vol = Math.max(0, Math.min(1, +x || 0));
    const v = Math.round(this._vol * 1000) / 10;
    if (v !== this._volSent && !this._muted) { this._volSent = v; this._set([['volume', String(v)]]); }
  }
  get muted() { return this._muted; }
  /** false — звук из mpv (ядро Glow эту дорожку не читает), true — только картинка. */
  set muted(m) {
    m = !!m;
    if (m === this._muted) return;
    this._muted = m;
    this._volSent = Math.round(this._vol * 1000) / 10;
    this._set(m ? [['aid', 'no']] : [['aid', 'auto'], ['volume', String(this._volSent)]]);
  }

  /** Снимок текущего кадра (ImageBitmap) или null. */
  async snap() {
    if (!this.gen || this._closed) return null;
    const b = await invoke('mpv_shot', { gen: this.gen }).catch(() => null);
    if (!b || !b.length) return null;
    try { this.bitmap = await createImageBitmap(new Blob([new Uint8Array(b)], { type: 'image/jpeg' })); } catch { return null; }
    return this.bitmap;
  }

  /** Где кадр: прямоугольник сцены в окне и масштаб (contain / cover / fill). */
  place(r, W, H, fit) {
    if (!r || !W || !H) return;
    const m = (x) => Math.max(0, Math.min(0.45, x)).toFixed(4);
    const props = [
      ['video-margin-ratio-left', m(r.left / W)], ['video-margin-ratio-right', m((W - r.right) / W)],
      ['video-margin-ratio-top', m(r.top / H)], ['video-margin-ratio-bottom', m((H - r.bottom) / H)],
      ['keepaspect', fit === 'fill' ? 'no' : 'yes'], ['panscan', fit === 'cover' ? '1.0' : '0.0'],
    ];
    const key = props.map((p) => p[1]).join('|');
    if (key === this._placeKey) return;
    this._placeKey = key;
    this._set(props);
  }

  removeAttribute() {}
  /** Как у <video> после removeAttribute('src'): освободить плеер. */
  load() { this.close(); }
  close() {
    if (this._closed) return;
    this._closed = true;
    clearTimeout(this._rateT); clearTimeout(this._seekT);
    live.delete(this.gen);
    this.bitmap = null;
    if (this.gen) invoke('mpv_close', { gen: this.gen }).catch(() => {});
  }
}
