// Звуковое ядро на Rust (1.21): декодирование и вывод звука в src-tauri/src/audio.
// Тот же интерфейс, что у Engine из audio.js, поэтому остальной код не знает, кто играет.
// Форматы, которые ядро не читает (Opus, WebM), и режим «Браузер» играет старый движок.
import { Engine } from './audio.js';
import { binRanges, bandFluxDb, createOnsetDetector } from './beat.js';
import { djPlan } from './pure.js';
import { TAURI, invoke } from './util.js';

const dbToGain = (db) => Math.pow(10, db / 20);
const parseGain = (s) => {
  if (!s) return null;
  const m = String(s).match(/-?\d+(?:[.,]\d+)?/);
  return m ? parseFloat(m[0].replace(',', '.')) : null;
};
/** Трек из CUE: путь «файл.cue|номер». */
export const isCue = (t) => !!t && (t.cue || String(t.path || '').includes('|'));
/** Играет только ядро: трек из CUE или поток Яндекс Музыки (1.29). */
export const coreOnly = (t) => isCue(t) || String(t?.path || '').startsWith('ym:');

/** Треки одного альбома: тот же альбом и исполнитель альбома (или та же папка). */
export function sameAlbum(a, b) {
  if (!a || !b || !a.album || a.album !== b.album) return false;
  if (a.album_artist || b.album_artist) return a.album_artist === b.album_artist;
  return a.folder === b.folder || a.artist === b.artist;
}

/** План перехода по волне: [начало, длина]. Без затухания — [конец, 0] (стык без паузы); волны нет — [] (по таймеру). */
export function xfPlan(w, maxLen) {
  if (!w || !(w.end > 0)) return [];
  if (!(w.fade >= 0.5)) return [w.end, 0];
  const len = Math.min(w.fade, maxLen);
  return [Math.max(0, w.end - len), len];
}

const ZERO = { bass: 0, mid: 0, high: 0, level: 0, beat: 0, bandBeat: { bass: 0, mid: 0, high: 0 } };

export class CoreEngine extends EventTarget {
  constructor(srcOf) {
    super();
    this.web = new Engine(srcOf);
    this.casting = null; // CastEngine, пока звук идёт на Chromecast или DLNA (1.35)
    this.useRust = true; // настройка «Звуковое ядро»
    this.mode = 'rust'; // кто играет текущий трек: 'rust' или 'web'
    this.device = '';
    this.exclusive = false; // WASAPI без микшера Windows (1.38)
    this.second = null; // второе устройство: { device, volume, shift } (1.38)
    this.trimSilence = false;
    this.mono = false;
    this.crossfeed = 0; // 0 — выкл, 1…3 — сила
    this.night = false;
    this.tv = false; // звук как из динамика телевизора (2.0)
    // 2.3: место (0 — нет, 1…5) и его сила, объём в наушниках (0…3), эхо, коррекция по проверке слуха, реставрация.
    this.place = [0, 0.7]; this.road = 0; this.space = 0; this.verb = 0; this.earEq = [[], []]; this.restore = [false, false];
    this.paceOf = () => [1, 1]; // скорость и тон трека: у книг своя, у музыки общая
    this.solid = () => false; // книга или подкаст: без кроссфейда и диджея
    this.ab = null; // петля [A, B], с
    this.smartXf = true; // умный кроссфейд (1.22)
    this.wantWave = false; // считать волну трека (полоса перемотки, умный кроссфейд)
    this._waves = new Map(); // путь → обещание волны
    this.dj = false; // диджей: сводить треки по долям (1.39)
    this.djBars = 8;
    this.djLive = null; // план, который ядро играет прямо сейчас
    this._maps = new Map(); // путь → обещание карты трека
    this._plan2 = null; // план диджея к подготовленному треку
    this._alt = 0; // прежний номер того же следующего трека, пока ядро готовит вход по долям
    this.track = null;
    this.nextTrack = null;
    this.info = null;
    this.rgMode = 'track';
    this.rgPreamp = 0;
    this.volume = 0.8;
    this.muted = false;
    this.loop = false;
    this._gapless = true;
    this._crossfade = 0;
    this._id = 0;
    this._cur = 0;
    this._next = 0;
    this._t = 0;
    this._dur = 0;
    this._playing = false;
    this._open = null; // обещание открытия устройства; null — ещё не открывали
    this._ok = !!TAURI;
    this._q = Promise.resolve();
    this._onsets = { all: createOnsetDetector(), bass: createOnsetDetector(), mid: createOnsetDetector(), high: createOnsetDetector() };
    this._vf = null;
    this._visAt = 0;
    this._visBusy = false;

    // События старого движка пропускаем наружу, только когда играет он.
    this._forward(this.web);
    if (TAURI && TAURI.event) {
      TAURI.event.listen('audio-time', (e) => this._onTime(e.payload || {}));
      TAURI.event.listen('audio-advanced', (e) => this._onAdvanced(e.payload || {}));
      TAURI.event.listen('audio-dj', (e) => this._onDj(e.payload || {}));
      TAURI.event.listen('audio-ended', (e) => this._onEnded(e.payload || {}));
      TAURI.event.listen('audio-state', () => this.dispatchEvent(new Event('statechange')));
      TAURI.event.listen('audio-device', () => this._reload());
      TAURI.event.listen('audio-out', (e) => this._out(e.payload)); // частота устройства пошла за треком
    }
  }

  /** События движка-исполнителя (браузер или устройство в сети) — наружу, только пока играет он. */
  _forward(web) {
    for (const type of ['statechange', 'timeupdate', 'advanced', 'ended', 'error']) {
      web.addEventListener(type, (e) => {
        if (this.mode !== 'web' || this.web !== web) return;
        if (type === 'advanced') this.track = e.detail;
        this.dispatchEvent(e.detail !== undefined && e.detail !== null && e instanceof CustomEvent ? new CustomEvent(type, { detail: e.detail }) : new Event(type));
      });
    }
  }

  /**
   * Вывод на устройство в сети (1.35): cast — CastEngine или null (вернуть звук на ПК).
   * Текущий трек продолжается с того же места; `play` — играть ли после возврата.
   */
  setCast(cast, play = this.playing) {
    const t = this.track, at = this.time;
    if (cast) {
      if (this.mode === 'rust') { if (this._open) this._cmd('audio_pause').catch(() => {}); } else this.web.pause();
      this._playing = false;
      this._next = 0;
      this.nextTrack = null;
      if (!this.casting) this._local = this.web;
      this.casting = cast;
      this.web = cast;
      this._forward(cast);
      cast.setLoop(this.loop);
    } else if (this.casting) {
      this.casting = null;
      this.web = this._local;
      this.mode = 'rust';
      this._playing = false;
    } else return;
    if (t) this.load(t, { autoplay: play, startAt: at });
    else this.dispatchEvent(new Event('statechange'));
  }

  get rust() { return this.mode === 'rust'; }
  get playing() { return this.rust ? this._playing && !!this.track : this.web.playing; }
  get time() { return this.rust ? this._t : this.web.time; }
  get duration() { return this.rust ? (this._dur || this.track?.duration || 0) : this.web.duration; }
  get gapless() { return this._gapless; }
  set gapless(v) { this._gapless = !!v; this.web.gapless = !!v; }
  get crossfade() { return this._crossfade; }
  set crossfade(v) { this._crossfade = v || 0; this.web.crossfade = v || 0; this._set({ crossfade: this._crossfade }); }

  // ---------- Связь с ядром ----------

  /** Команды идут строго по очереди: пауза не обгонит загрузку трека. */
  _cmd(name, args) {
    const p = this._q.then(() => invoke(name, args));
    this._q = p.catch(() => {});
    return p;
  }

  /** Увести музыку под голос: кривая [[мс, дБ], …]. Громкость и ползунок не меняются (2.2.2). */
  duck(curve) {
    if (this.rust) { this._cmd('audio_duck', { curve }).catch(() => {}); return; }
    // Без ядра ведём громкость сами.
    clearInterval(this._dk);
    const t0 = performance.now(), from = this._dkDb || 0;
    this._dk = setInterval(() => {
      const t = performance.now() - t0, i = curve.findIndex((p) => p[0] > t);
      const [a, b] = i < 0 ? [0, 0] : [i ? curve[i - 1] : [0, from], curve[i]];
      const p = i < 0 ? 1 : (t - a[0]) / Math.max(1, b[0] - a[0]);
      this._dkDb = i < 0 ? curve[curve.length - 1][1] : a[1] + (b[1] - a[1]) * p * p * (3 - 2 * p);
      this.web.setVolume(this.volume * 10 ** (this._dkDb / 40));
      if (i < 0) clearInterval(this._dk);
    }, 25);
  }

  _set(p) { if (this._open) this._cmd('audio_set', { p }).catch(() => {}); }

  /** Открыть устройство вывода один раз. false — ядра нет (не Tauri или тесты). */
  _ensure(force = false) {
    if (!this._ok || (!this.useRust && !force)) return Promise.resolve(false);
    if (!this._open) {
      this._open = this._cmd('audio_open', { device: this.device, exclusive: this.exclusive })
        .then((info) => {
          if (!info || typeof info !== 'object') { this._ok = false; return false; }
          this._out(info);
          this._sendAll();
          return true;
        })
        .catch((e) => { console.warn('audio core', e); this._ok = false; return false; });
    }
    return this._open;
  }

  /** Как открыто устройство: частота, биты, эксклюзивно ли. Интерфейс узнаёт событием «out». */
  _out(info) {
    if (!info || typeof info !== 'object') return;
    this.deviceInfo = info;
    this.dispatchEvent(new CustomEvent('out', { detail: info }));
  }

  _sendAll() {
    if (this.second && this.second.device) this._cmd('audio_second', this.second).catch(() => {});
    const p = this._pending || {};
    this._cmd('audio_set', { p: {
      volume: this.muted ? 0 : this.volume * this.volume, muted: this.muted, crossfade: this._crossfade, looping: this.loop,
      eq: p.eq || [], preamp: p.preampDb || 0, balance: p.balance || 0, limiter: p.limiter !== false,
      trim_silence: this.trimSilence, mono: this.mono, crossfeed: this.crossfeed, night: this.night, tv: this.tv,
      place: this.place, road: this.road, space: this.space, verb: this.verb, ear_eq: this.earEq, restore: this.restore,
    } }).catch(() => {});
  }

  // ---------- Места, скорость и петля (2.3) ----------

  setPlace(kind, k) { const v = [kind | 0, Math.max(0, Math.min(1, k))]; if (String(v) === String(this.place)) return; this.place = v; this._set({ place: v }); }
  /** Дорога за окном «Машины»: 0 — выключена. */
  setRoad(k) { if (k === this.road) return; this.road = k; this._set({ road: k }); }
  setSpace(n) { if (this.space === (n | 0)) return; this.space = n | 0; this._set({ space: this.space }); }
  setVerb(v) { if (this.verb === v) return; this.verb = v; this._set({ verb: v }); }
  setEarEq(l, r) { const v = [l, r]; if (JSON.stringify(v) === JSON.stringify(this.earEq)) return; this.earEq = v; this._set({ ear_eq: v }); }
  /** Реставрация слышна с перемотки: ядро собирает цепочку заново. */
  setRestore(high, punch) {
    const v = [!!high, !!punch];
    if (String(v) === String(this.restore)) return;
    this.restore = v;
    this._set({ restore: v });
    this.rechain();
  }

  /** Скорость, тон и «это речь» (книгу ядро режет иначе, чем песню). */
  _pace(track) { const [a, b, talk] = (track && this.paceOf(track)) || [1, 1]; return [a || 1, b || 1, !!talk]; }
  /** Обычная ли скорость у текущего и следующего трека: диджей сводит только такие. */
  get plain() { return [this.track, this.nextTrack].every((t) => !t || (this._pace(t).slice(0, 2).every((v) => v === 1) && !this.solid(t))) && !this.ab; }

  /** Скорость или тон сменились: играющий трек продолжает с того же места, следующий готовится заново. */
  applyPace() {
    if (!this.track || this.casting) return;
    const [speed, pitch, talk] = this._pace(this.track);
    if (!this.rust) { this.web.setRate(speed, pitch); return; }
    this._set({ pace: [speed, pitch, talk] });
    this.rechain();
  }

  /** Собрать цепочку заново с этого же места: скорость, реставрация и пульт вступают только так. */
  rechain() {
    if (!this.rust || !this.track || !this._open) return;
    this._cmd('audio_seek', { sec: this._t }).catch(() => {});
    if (this.nextTrack && !(this.djLive && !this.djLive.done)) this._again();
  }

  /** Петля [A, B] в секундах, null — убрать. Место сохраняется, если оно внутри петли. */
  setAb(ab) {
    this.ab = ab && ab[1] - ab[0] >= 0.2 ? ab : null;
    if (this.rust) {
      this._set({ ab: this.ab || [] });
      this._cmd('audio_seek', { sec: this.ab && (this._t < this.ab[0] || this._t > this.ab[1]) ? this.ab[0] : this._t }).catch(() => {});
      if (!this.ab && this.nextTrack) this._again();
    }
    this.dispatchEvent(new CustomEvent('ab', { detail: this.ab }));
  }
  _abOff() { if (this.ab) { this.ab = null; this.dispatchEvent(new CustomEvent('ab', { detail: null })); } }

  _onTime({ id, t, playing }) {
    if (!this.rust || id !== this._cur) return;
    this._t = t;
    const was = this._playing;
    this._playing = !!playing;
    if (was !== this._playing) this.dispatchEvent(new Event('statechange'));
    this.dispatchEvent(new Event('timeupdate'));
  }

  _onAdvanced({ id }) {
    if (!this.rust || !id || (id !== this._next && id !== this._alt)) return;
    const dj = this.djLive;
    this._cur = id;
    this._next = 0;
    this._alt = 0;
    this._plan2 = null;
    this._abOff();
    this.track = this.nextTrack;
    this.info = this._nextInfo || null;
    this._dur = this.info?.duration || this.track?.duration || 0;
    this.nextTrack = null;
    // Диджей вводит трек не с нуля: время сразу верное, полоса не прыгает.
    this._t = dj ? dj.from + (dj.echo ? 0 : dj.swap * dj.ratio) : 0;
    if (dj) dj.done = true;
    this.dispatchEvent(new CustomEvent('advanced', { detail: this.track }));
    this._needWave(this.track);
  }

  _onEnded({ id }) {
    if (!this.rust || id !== this._cur) return;
    this._playing = false;
    this.dispatchEvent(new Event('statechange'));
    this.dispatchEvent(new Event('ended'));
  }

  /** Устройство сменилось или пропало — тот же трек с того же места. */
  _reload() {
    if (!this.rust || !this.track) return;
    const t = this.track, at = this._t, play = this._playing, next = this.nextTrack;
    this.nextTrack = null;
    this.load(t, { autoplay: play, startAt: at });
    if (next) this.prepareNext(next);
  }

  // ---------- Загрузка и управление ----------

  load(track, { autoplay = true, startAt = 0 } = {}) {
    const id = ++this._id;
    this._cur = id;
    this._next = 0;
    this._alt = 0;
    this._plan2 = null;
    this._djEnd();
    if (!this.track || this.track.path !== track.path) this._abOff();
    this.track = track;
    this.nextTrack = null;
    this.info = null;
    this._t = startAt;
    this._dur = track.duration || 0;
    this._resetBeats();
    this._needWave(track);
    if (this.casting) { this._toWeb(track, autoplay, startAt); return; }
    // Трек из CUE — кусок общего файла, трек Яндекса — поток: их играет только ядро.
    this._ensure(coreOnly(track)).then((ok) => {
      if (id !== this._cur) return;
      if (!ok) { this._toWeb(track, autoplay, startAt); return; }
      if (this.mode === 'web') this.web.pause();
      this.mode = 'rust';
      this._playing = autoplay;
      this.dispatchEvent(new Event('statechange'));
      const [speed, pitch, talk] = this._pace(track);
      this._cmd('audio_load', { id, path: track.path, start: startAt, play: autoplay, gain: this._rgGain(track), duration: track.duration || 0, speed, pitch, talk })
        .then((info) => {
          if (id !== this._cur) return;
          if (this.ab) this.setAb(this.ab);
          this.info = info;
          if (info && info.duration > 0) this._dur = info.duration;
          this.dispatchEvent(new Event('statechange'));
        })
        .catch((err) => {
          if (id !== this._cur) return;
          if (String(err).includes('unsupported')) { this._toWeb(track, autoplay, startAt); return; }
          console.warn('audio core load', track.path, err);
          this._playing = false;
          this.dispatchEvent(new CustomEvent('error', { detail: track }));
        });
    });
  }

  _toWeb(track, autoplay, startAt) {
    if (this.mode === 'rust' && this._open) this._cmd('audio_pause').catch(() => {});
    // Быстрые действия с клавиш и геймпада (1.25.1) больше не трогают ядро: играет браузер.
    if (TAURI) invoke('audio_owner', { rust: false }).catch(() => {});
    this.mode = 'web';
    this.info = null;
    this.web.setLoop(this.loop);
    this.web.load(track, { autoplay, startAt });
    if (!this.casting) this.web.setRate(...this._pace(track));
    this.dispatchEvent(new Event('statechange'));
  }

  /** Подготовить следующий трек: ядро декодирует его заранее, стык — без паузы, до сэмпла. */
  prepareNext(track) {
    // Диджей уже сводит со следующим треком: очередь поменяли поздно, доиграем переход.
    if (this.djLive && !this.djLive.done) return;
    if (!this.rust) {
      // Старый движок доигрывает свой трек; следующий запустит ядро обычным образом.
      this.web.prepareNext(null);
      this.nextTrack = null;
      return;
    }
    if ((!this._gapless && !(this._crossfade > 0) && !this.dj) || !track) {
      if (this._next) this._cmd('audio_prepare', { id: 0, path: null, gain: 1, duration: 0 }).catch(() => {});
      this.nextTrack = null;
      this._next = 0;
      this._alt = 0;
      this._plan2 = null;
      return;
    }
    if (this.nextTrack && this.nextTrack.path === track.path) return;
    const id = ++this._id;
    this._next = id;
    this._alt = 0;
    this._plan2 = null;
    this.nextTrack = track;
    this._nextInfo = null;
    this._ensure().then((ok) => {
      if (!ok || id !== this._next) return;
      const [speed, pitch, talk] = this._pace(track);
      this._cmd('audio_prepare', { id, path: track.path, gain: this._rgGain(track), duration: track.duration || 0, speed, pitch, talk })
        .then((info) => { if (id === this._next) { this._nextInfo = info; this._plan(); this._mix(); } })
        .catch(() => {
          // Ядро этот файл не читает — следующий трек запустится обычной загрузкой.
          if (id === this._next) { this._next = 0; this.nextTrack = null; }
        });
    });
  }

  play() {
    if (!this.rust) { this.web.play(); return; }
    if (!this.track) return;
    this._playing = true;
    this._cmd('audio_play').catch(() => {});
    this.dispatchEvent(new Event('statechange'));
  }

  pause() {
    if (!this.rust) { this.web.pause(); return; }
    this._playing = false;
    this._cmd('audio_pause').catch(() => {});
    this.dispatchEvent(new Event('statechange'));
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  /** lock — режим винила (2.0): перемотки нет. */
  seek(sec) {
    if (this.lock && this.lock()) return;
    if (!this.rust) { this.web.seek(sec); return; }
    const d = this.duration;
    if (!d) return;
    this._t = Math.max(0, Math.min(d - 0.05, sec));
    this._resetBeats();
    this._cmd('audio_seek', { sec: this._t }).catch(() => {});
    this.dispatchEvent(new Event('timeupdate'));
  }

  stop() {
    if (!this.rust) { this.web.stop(); return; }
    this._playing = false;
    this._t = 0;
    this._cmd('audio_stop').catch(() => {});
    this.dispatchEvent(new Event('statechange'));
  }

  setLoop(on) {
    this.loop = !!on;
    this.web.setLoop(on);
    this._set({ looping: this.loop });
  }

  // ---------- Настройки ядра ----------

  /** «Звуковое ядро»: true — Rust, false — движок браузера. Текущий трек перезапускается с того же места. */
  setCore(rust) {
    rust = !!rust;
    if (rust === this.useRust) return;
    this.useRust = rust;
    if (this.casting) return; // играет устройство в сети; настройка сработает после отключения
    const t = this.track, at = this.time, play = this.playing;
    if (!rust) {
      if (t && coreOnly(t)) return; // трек из CUE или Яндекса доиграет ядро
      if (this._open) this._cmd('audio_pause').catch(() => {});
      if (TAURI) invoke('audio_owner', { rust: false }).catch(() => {});
      if (t && this.mode === 'rust') { this.mode = 'web'; this.web.setLoop(this.loop); this.web.load(t, { autoplay: play, startAt: at }); }
    } else if (t) {
      this.web.pause();
      this.load(t, { autoplay: play, startAt: at });
    }
  }

  /** Устройство вывода по имени ('' — системное). */
  async setDevice(name) {
    this.device = name || '';
    if (!this._open) return null;
    const info = await this._cmd('audio_open', { device: this.device, exclusive: this.exclusive });
    this._out(info);
    this._sendAll();
    this._reload();
    return info;
  }

  /** Эксклюзивный режим: Glow открывает устройство один, частота — как у трека (1.38). */
  setExclusive(on) {
    if (this.exclusive === !!on) return Promise.resolve(null);
    this.exclusive = !!on;
    return this.setDevice(this.device);
  }

  /** Второе устройство (1.38): имя ('' — выключить), громкость 0…1, сдвиг в мс. */
  setSecond(device, volume, shift) {
    const p = { device: device || '', volume, shift }, was = this.second || { device: '' };
    this.second = p;
    if (!this._open || (was.device === p.device && was.volume === p.volume && was.shift === p.shift)) return;
    // Имя шлём, только когда оно сменилось: иначе устройство открывалось бы заново от движения ползунка.
    this._cmd('audio_second', { volume, shift, ...(was.device === p.device ? {} : { device: p.device }) }).catch(() => {});
  }

  async devices() {
    if (!this._ok) return { list: [], default: '' };
    try { return (await invoke('audio_devices')) || { list: [], default: '' }; } catch { return { list: [], default: '' }; }
  }

  setMono(on) { this.mono = !!on; this._set({ mono: this.mono }); }
  setCrossfeed(level) { this.crossfeed = Math.max(0, Math.min(3, level | 0)); this._set({ crossfeed: this.crossfeed }); }
  /** Динамик старого телевизора: сцена VHS (2.0). */
  setTv(on) { if (this.tv === !!on) return; this.tv = !!on; this._set({ tv: this.tv }); }
  setNight(on) { this.night = !!on; this._set({ night: this.night }); }
  setSmartCrossfade(on) { this.smartXf = !!on; this._plan(); }
  setWantWave(on) { this.wantWave = !!on; if (on && this.track) this._needWave(this.track); }

  // ---------- Волна трека и умный кроссфейд (1.22) ----------

  /** Волна трека: { peaks: 0…255 × 600, duration, end, fade } или null. Считается в ядре в фоне, хранится в кэше. */
  wave(path) {
    if (!this._ok || !path) return Promise.resolve(null);
    let p = this._waves.get(path);
    if (!p) {
      p = invoke('audio_wave', { path }).catch(() => null);
      this._waves.set(path, p);
      if (this._waves.size > 40) this._waves.delete(this._waves.keys().next().value);
    }
    return p;
  }

  _needWave(track) {
    if (!track || !(this.wantWave || (this.smartXf && this._crossfade > 0))) return;
    this.wave(track.path).then((w) => {
      if (!w || this.track !== track) return;
      this.dispatchEvent(new CustomEvent('wave', { detail: { path: track.path, wave: w } }));
      this._plan();
    });
  }

  /**
   * Умный кроссфейд: внутри альбома — без кроссфейда (стык без паузы); между альбомами
   * переход начинается, когда трек затихает (по волне), а не за N секунд до конца.
   */
  _plan() {
    if (!this.rust || !this._next || !this.track || !this.nextTrack || !(this._crossfade > 0)) return;
    const cur = this.track, nx = this.nextTrack, next = this._next;
    if (!this.smartXf && !this.solid(cur) && !this.solid(nx)) { this._set({ xf_plan: [] }); return; }
    if (sameAlbum(cur, nx) || this.solid(cur) || this.solid(nx)) { this._set({ xf_plan: [0, 0] }); return; }
    const p = this._waves.get(cur.path);
    if (!p) { this._set({ xf_plan: [] }); return; }
    p.then((w) => {
      if (next !== this._next || cur !== this.track) return;
      this._set({ xf_plan: xfPlan(w, this._crossfade) });
    });
  }

  // ---------- Карта трека и диджей (1.39) ----------

  /** Карта трека: доли, части, дропы, почерк. Считается в ядре в фоне, хранится в кэше. */
  map(path) {
    if (!this._ok || !path || path.startsWith('ym:')) return Promise.resolve(null);
    let p = this._maps.get(path);
    if (!p) {
      p = invoke('audio_map', { path, fresh: true }).then((m) => (m && m.print ? m : null)).catch(() => null);
      this._maps.set(path, p);
      if (this._maps.size > 24) this._maps.delete(this._maps.keys().next().value);
    }
    return p;
  }

  setDj(on, bars = 8) {
    const was = this.dj;
    this.dj = !!on; this.djBars = bars;
    if (!this.rust || !this.nextTrack || (this.djLive && !this.djLive.done)) return;
    if (this._plan2 || (was && !on)) this._again(); else this._mix();
  }

  /** Подготовить следующий трек заново — обычным образом, а потом снова прикинуть сведение. */
  _again() {
    const t = this.nextTrack;
    this.nextTrack = null;
    this._next = 0; this._alt = 0; this._plan2 = null;
    if (t) this.prepareNext(t);
  }

  /**
   * Диджей: карты обоих треков готовы — готовим следующий ещё раз, уже с нужной доли и в темпе
   * играющего. Не вышло (темп не слышен, альбом, повтор) — остаётся обычный переход.
   */
  _mix() {
    const cur = this.track, nx = this.nextTrack, next = this._next;
    if (!this.dj || this.loop || !this.plain || !this.rust || !next || !cur || !nx || this._plan2 || cur.path === nx.path || sameAlbum(cur, nx)) return;
    const same = () => this.dj && next === this._next && cur === this.track && nx === this.nextTrack && !this.djLive;
    Promise.all([this.map(cur.path), this.map(nx.path), this.trimSilence ? this.wave(cur.path) : null]).then(([a, b, w]) => {
      if (!same()) return;
      const p = djPlan(a, b, { now: this._t, bars: this.djBars, end: w ? w.end : 0 });
      if (!p) return;
      const id = ++this._id;
      this._cmd('audio_prepare', { id, path: nx.path, gain: this._rgGain(nx), duration: nx.duration || 0, cue: { from: p.from, at: p.at, len: p.len, swap: p.swap, echo: p.echo, beat: p.beat, ratio: p.ratio, hold: p.hold, ramp: p.ramp } })
        .then(() => {
          if (!same()) {
            // Пока готовили, очередь сменилась: в ядре остался не тот трек.
            if (this.rust && this.track === cur && this.nextTrack && this._next !== id) this._again();
            return;
          }
          this._alt = next;
          this._next = id;
          this._plan2 = p;
          this.dispatchEvent(new CustomEvent('djplan', { detail: p }));
        })
        .catch(() => {});
    });
  }

  _onDj({ id, s }) {
    if (!this.rust) return;
    if (s === 'start' && id === this._next && this._plan2) {
      this.djLive = this._plan2;
      this.dispatchEvent(new CustomEvent('dj', { detail: { on: true, plan: this.djLive, track: this.nextTrack } }));
    } else if (s === 'miss') {
      // Перемотали мимо перехода: следующий трек готовим заново.
      this._djEnd();
      if (id === this._next) this._again();
    } else if (s === 'end') this._djEnd();
  }

  _djEnd() {
    if (!this.djLive) return;
    this.djLive = null;
    this.dispatchEvent(new CustomEvent('dj', { detail: { on: false } }));
  }

  setTrimSilence(on) { this.trimSilence = !!on; this._set({ trim_silence: this.trimSilence }); }

  /** Громкость файла по EBU R128 в ядре (все форматы). null — ядра нет. */
  async loudness(path) {
    if (!(await this._ensure())) return undefined;
    return invoke('audio_loudness', { path });
  }

  // ---------- Громкость, ReplayGain, эквалайзер ----------

  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this.web.setVolume(v); this._set({ volume: this.volume * this.volume }); }
  setMuted(m) { this.muted = !!m; this.web.setMuted(m); this._set({ muted: this.muted }); }

  setReplayGain(mode, preampDb = 0) {
    this.rgMode = mode;
    this.rgPreamp = preampDb;
    this.web.setReplayGain(mode, preampDb);
    if (this.track) this._set({ gain: this._rgGain(this.track) });
  }

  _rgGain(track) {
    if (!track || this.rgMode === 'off') return 1;
    const tg = parseGain(track.rg_track), ag = parseGain(track.rg_album);
    const db = this.rgMode === 'album' ? (ag ?? tg) : (tg ?? ag);
    if (db === null || db === undefined) return 1;
    return dbToGain(db + this.rgPreamp);
  }

  _store(k, v) { this._pending = { ...(this._pending || {}), [k]: v }; }
  setEq(bands) { this._store('eq', bands); this.web.setEq(bands); this._set({ eq: bands }); }
  setPreamp(db) { this._store('preampDb', db); this.web.setPreamp(db); this._set({ preamp: db || 0 }); }
  setBalance(p) { this._store('balance', p); this.web.setBalance(p); this._set({ balance: p || 0 }); }
  setLimiter(on) { this._store('limiter', on); this.web.setLimiter(on); this._set({ limiter: on !== false }); }

  // ---------- Анализ для визуала (отвод сразу после декодера) ----------

  _frame() {
    const now = performance.now();
    if (!this._visBusy && now - this._visAt > 15) {
      this._visBusy = true;
      this._visAt = now;
      invoke('audio_vis').then((f) => { this._vf = f; }).catch(() => {}).finally(() => { this._visBusy = false; });
    }
    return this._vf && this._vf.playing ? this._vf : null;
  }

  levels() {
    if (!this.rust) return this.web.levels();
    const t = performance.now();
    if (this._lv && t - this._lvAt < 12) return this._lv;
    this._lvAt = t;
    try { this._lv = this._levels(); } catch (err) { console.warn('beat detector error', err); this._lv = ZERO; }
    return this._lv;
  }

  _levels() {
    const f = this.playing ? this._frame() : null;
    if (!f) { this._resetBeats(); return ZERO; }
    const spec = f.spec, binHz = f.rate / 1024;
    const avg = (a, b) => {
      const i0 = Math.max(1, Math.floor(a / binHz)), i1 = Math.max(i0 + 1, Math.floor(b / binHz));
      let s = 0;
      for (let i = i0; i < i1; i++) s += spec[i] || 0;
      return s / (i1 - i0) / 255;
    };
    const bass = avg(35, 160), mid = avg(250, 2000), high = avg(4000, 12000);
    const level = bass * 0.5 + mid * 0.35 + high * 0.15;
    // Один кадр анализа не считаем дважды, иначе удары «пропадают».
    if (f === this._lastF) return { ...(this._lv || ZERO), bass, mid, high, level, beat: 0, bandBeat: { bass: 0, mid: 0, high: 0 } };
    this._lastF = f;
    const db = Float32Array.from(f.db);
    const ranges = binRanges([[40, 12000], [35, 160], [250, 2000], [4000, 12000]], binHz, db.length);
    const flux = bandFluxDb(this._prevDb, db, ranges);
    this._prevDb = db;
    const now = performance.now(), o = this._onsets;
    const beat = o.all.step(flux[0], now);
    const bandBeat = { bass: o.bass.step(flux[1], now), mid: o.mid.step(flux[2], now), high: o.high.step(flux[3], now) };
    return { bass, mid, high, level, beat, bandBeat };
  }

  _resetBeats() {
    this._prevDb = null;
    for (const k in this._onsets) this._onsets[k].reset();
  }

  setBeatSensitivity(k) {
    this.web.setBeatSensitivity(k);
    const ratio = 2 - Math.max(0, Math.min(1, k));
    for (const key in this._onsets) this._onsets[key].setRatio(ratio);
  }

  meters() {
    if (!this.rust) return this.web.meters();
    const f = this.playing ? this._frame() : null;
    if (!f) return { l: 0, r: 0, pl: 0, pr: 0 };
    const toK = (x) => Math.max(0, Math.min(1, (20 * Math.log10(x || 1e-6) + 48) / 48));
    const [l, r, pl, pr] = f.meters;
    return { l: toK(l), r: toK(r), pl: toK(pl), pr: toK(pr) };
  }

  /** Кадр анализа как есть (2.1): спектр в дБ, осциллограмма, громкость, «середина» голоса. null — тишина. */
  raw() {
    if (!this.rust) return this.web.raw();
    const f = this.playing ? this._frame() : null;
    if (!f || !f.db || !f.db.length) return null;
    const [l, r] = f.meters || [0, 0];
    return { db: f.db, wave: f.wave && f.wave.length ? f.wave : new Float32Array(128), rate: f.rate, rms: Math.sqrt((l * l + r * r) / 2), cen: f.cen ?? 0.6, id: f };
  }

  /** Осциллограмма для скинов мини-плеера (1.32): n точек моно, примерно −1…1. */
  scope(n) {
    if (!this.rust) return this.web.scope(n);
    const out = new Float32Array(n);
    const f = this.playing ? this._frame() : null;
    const w = f && f.wave;
    if (!w || !w.length) return out;
    for (let i = 0; i < n; i++) out[i] = w[Math.floor(i * w.length / n)] || 0;
    return out;
  }

  spectrum(n) {
    if (!this.rust) return this.web.spectrum(n);
    const out = new Array(n).fill(0);
    const f = this.playing ? this._frame() : null;
    if (!f) return out;
    const spec = f.spec, binHz = f.rate / 1024;
    for (let i = 0; i < n; i++) {
      const f0 = 40 * Math.pow(400, i / n), f1 = 40 * Math.pow(400, (i + 1) / n);
      const a = Math.max(1, Math.floor(f0 / binHz)), b = Math.max(a + 1, Math.ceil(f1 / binHz));
      let m = 0;
      for (let k = a; k < b && k < spec.length; k++) m = Math.max(m, spec[k]);
      out[i] = m / 255;
    }
    return out;
  }

  // ---------- Таймер сна ----------

  fadeOutAndPause(seconds = 12) {
    if (!this.rust) { this.web.fadeOutAndPause(seconds); return; }
    this._cmd('audio_fade_out', { secs: seconds }).catch(() => {});
  }
}
