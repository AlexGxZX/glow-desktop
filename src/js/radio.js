// Glow для ПК — radio.js (2.2): «Радио Glow». Ведущий без интернета говорит поверх вступления: что играет, давно ли ты это
// слушал, иногда шутит. Голос — Supertonic (tts.rs), а пока он не скачан, говорит голос Windows. Музыка на это время тише.

import { EAR, earAt } from './ear.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { DUCK, duckCurve } from './pure.js';
import { hostLine, soften, stresses } from './radiotext.js';
import { S, curTrack, engine, meta, saveSettings, settings } from './state.js';
import { $, LANG, TAURI, clamp, invoke, toast } from './util.js';

export const TTS = { ready: false, old: false, mb: 0, busy: false, done: 0, total: 0 };
const R = { ctx: null, src: null, an: null, on: false, seq: 0, used: [], prev: null, n: 0, path: '', raf: 0, hi: false, utt: null, due: null };
const subs = new Set();
export const onTts = (f) => { subs.add(f); };
const tell = () => { for (const f of subs) f(); };

// ---------- Музыка тише, пока говорят ----------

/** Речь неизвестной длины (команда голосом, голос Windows): держим музыку тише, пока не отпустят. Полминуты — запас
 *  на случай, если отпустить будет некому. */
export const duckHold = (db = DUCK.deep, ms = 450) => { if (!engine.casting) engine.duck([[ms, db], [30000, db], [31500, 0]]); };
export const duckOff = (ms = 900) => engine.duck([[ms, 0]]);

/** Громкость голоса кусочками по 20 мс. */
function envelope(a) {
  const d = a.getChannelData(0), n = Math.max(1, Math.round(a.sampleRate * 0.02)), out = [];
  for (let i = 0; i < d.length; i += n) { let s = 0; const e = Math.min(d.length, i + n); for (let k = i; k < e; k++) s += d[k] * d[k]; out.push(Math.sqrt(s / (e - i))); }
  return out;
}

// ---------- Голос ----------

const winVoice = () => {
  const l = window.speechSynthesis ? speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(LANG === 'en' ? 'en' : 'ru')) : [];
  // Только голоса самого компьютера: сетевые отправили бы текст наружу.
  return l.find((v) => v.localService) || null;
};
export const voiceKind = () => (TTS.ready ? 'glow' : winVoice() ? 'win' : '');

/** Сказать фразу. Обещание — когда договорил (или не вышло). */
export async function speak(line, { chime = false } = {}) {
  if (settings.radioBell === false) chime = false;
  const { text, say: as = text, pace = 1.05 } = typeof line === 'string' ? { text: line } : line, say = stresses(as, settings.radioSay);
  hush();
  const id = ++R.seq;
  if (settings.audioExclusive) return false; // устройство целиком отдано музыке
  if (TTS.ready) {
    let buf;
    try { buf = await invoke('tts_say', { text: say, pace, lang: LANG === 'en' ? 'en' : 'ru', voice: settings.radioVoice || 'M1', free: false }); } catch (e) { console.warn('radio', e); return false; }
    if (id !== R.seq) return false;
    if (!R.ctx) R.ctx = new AudioContext();
    const c = R.ctx;
    await c.resume();
    const a = await c.decodeAudioData(buf instanceof ArrayBuffer ? buf : new Uint8Array(buf).buffer);
    if (id !== R.seq) return false;
    show(text);
    // Сначала музыка плавно уходит вниз, потом слышны первые слова.
    const lead = chime ? 1.05 : 0.75, at = c.currentTime + lead;
    if (chime) bell(c, at - 0.75);
    if (!engine.casting) engine.duck(duckCurve(envelope(a), { lead: lead * 1000 }));
    // Чуть тёплого «эфира»: срез низа, лёгкий подъём середины и сжатие, как в студии.
    const s = c.createBufferSource(), lo = c.createBiquadFilter(), mid = c.createBiquadFilter(), cmp = c.createDynamicsCompressor(), g = c.createGain(), an = c.createAnalyser();
    lo.type = 'highpass'; lo.frequency.value = 95; mid.type = 'peaking'; mid.frequency.value = 2600; mid.gain.value = 2.5; cmp.threshold.value = -20; cmp.ratio.value = 3.5; an.fftSize = 512;
    g.gain.value = (settings.muted ? 0 : clamp(settings.volume * settings.volume * 1.5, 0.05, 1)) * (settings.radioVol || 1);
    s.buffer = a; s.connect(lo).connect(mid).connect(cmp).connect(g).connect(c.destination); cmp.connect(an);
    R.src = s; R.an = an; s.start(at); meter();
    await new Promise((done) => { s.onended = done; });
  } else {
    const v = winVoice();
    if (!v) return false;
    duckHold(DUCK.deep, 650); show(text);
    await new Promise((r) => setTimeout(r, 500));
    if (id !== R.seq) return true;
    await new Promise((done) => {
      const u = new SpeechSynthesisUtterance(say.replace(/\+(?=\p{L})/gu, ''));
      u.voice = v; u.lang = v.lang; u.rate = pace; u.volume = settings.muted ? 0 : clamp(clamp(settings.volume * 1.3, 0.1, 1) * (settings.radioVol || 1), 0, 1);
      u.onend = u.onerror = done; R.utt = u; speechSynthesis.speak(u);
    });
  }
  if (id !== R.seq) return true;
  if (R.utt) duckOff(1700); // у живого голоса возврат уже есть в кривой
  R.src = null; R.utt = null; show('');
  return true;
}
/** Замолчать сразу. */
export function hush() {
  R.seq++;
  const on = $('#onair')?.classList.contains('on');
  if (R.src) { try { R.src.onended = null; R.src.stop(); } catch { /* уже договорил */ } R.src = null; }
  if (R.utt) { speechSynthesis.cancel(); R.utt = null; }
  if (on) { duckOff(); show(''); }
}
/** Позывные: три мягкие ноты. */
function bell(c, at) {
  [659.3, 830.6, 987.8].forEach((f, i) => {
    const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), t = at + i * 0.13;
    o.frequency.value = f; o2.frequency.value = f * 2.01; o2.type = 'sine';
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.11 * clamp(settings.muted ? 0 : settings.volume * 1.4, 0, 1), t + 0.012); g.gain.exponentialRampToValueAtTime(0.0004, t + 0.9);
    o.connect(g); o2.connect(g); g.connect(c.destination); o.start(t); o2.start(t); o.stop(t + 1); o2.stop(t + 1);
  });
}

// ---------- Табличка «В эфире» ----------

function show(text) {
  let e = $('#onair');
  if (!text) { if (e) e.classList.remove('on'); cancelAnimationFrame(R.raf); return; }
  if (!e) {
    e = document.createElement('div'); e.id = 'onair';
    e.innerHTML = `<span class="oa-lamp">${tl('В эфире')}</span><span class="oa-bars">${'<i></i>'.repeat(5)}</span><span class="oa-t" data-noi18n></span><button class="icon-btn" title="Замолчать">${I.close}</button>`;
    e.querySelector('button').onclick = hush;
    document.body.append(e);
    void e.offsetWidth;
  }
  e.querySelector('.oa-t').textContent = text;
  e.classList.add('on');
}
function meter() {
  const bars = document.querySelectorAll('#onair .oa-bars i'), d = new Uint8Array(256);
  const step = () => {
    if (!R.src || !R.an) return;
    R.an.getByteFrequencyData(d);
    bars.forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.14, d[3 + i * 5] / 235)})`; });
    R.raf = requestAnimationFrame(step);
  };
  cancelAnimationFrame(R.raf); step();
}

// ---------- Ведущий ----------

const facts = (t) => {
  const now = new Date(), at = (k) => (EAR.ready ? earAt(t.path, k) || 0 : 0), l = meta.last[t.path], p = R.prev;
  const mood = [['angry', 'angry', 0.72], ['sad', 'sad', 0.7], ['dance', 'dance', 0.75], ['calm', 'calm', 0.75]].map(([m, k, lim]) => [m, at(k) - lim]).sort((a, b) => b[1] - a[1])[0];
  return { t: t.title, a: t.artist, pt: p && p.title, pa: p && p.artist, plays: Math.max(0, (meta.plays[t.path] || 0)), lastDays: R.last && R.last.p === t.path ? R.last.d : l ? (now / 1000 - l) / 86400 : 0,
    year: parseInt(t.year, 10) || 0, now: now.getFullYear(), secs: t.duration || 0, hour: now.getHours(), wday: now.getDay(), mood: mood[1] > 0 ? mood[0] : '', used: R.used };
};
function compose(kind, t) {
  const calm = settings.radioMood === 'calm', r = hostLine(kind, { ...(t ? facts(t) : { used: R.used }), calm }, LANG === 'en' ? 'en' : 'ru');
  R.used = [...R.used, r.line].slice(-14);
  return calm ? soften(r) : r;
}

/** Объявить песню, как только она заиграет. На паузе объявление ждёт: после запуска Glow песня стоит, пока её не включат. */
function announce() {
  const due = R.due;
  if (!due) return;
  setTimeout(() => {
    if (R.due !== due || !engine.playing || R.path !== due.t.path) return;
    R.due = null;
    if (!settings.radio) return;
    const kind = R.hi ? 'hello' : 'now';
    R.hi = false;
    R.prev = due.prev; const line = compose(kind, due.t); R.prev = due.t;
    speak(line, { chime: kind === 'hello' || Math.random() < 0.35 });
  }, 900);
}

function onSong() {
  const t = curTrack();
  if (!t || t.path === R.path) return;
  R.path = t.path; R.due = null;
  hush();
  const prev = R.prev;
  if (settings.radio && !S.mini) {
    R.n--;
    // Между делом ведущий молчит: на альбоме подряд, на коротких вставках и под видео он лишний.
    if ((R.n <= 0 || R.hi) && t.duration > 45 && !document.body.classList.contains('vid-open') && !engine.casting) {
      R.due = { t, prev }; R.n = +settings.radioEvery || 2;
      announce();
    }
  }
  R.prev = t;
}

export function radioOn(on = !settings.radio) {
  if (on && !voiceKind()) { toast(tl('Скачай голос ведущего: Настройки, Доп. контент, Радио Glow'), 5000); return; }
  if (on && settings.audioExclusive) { toast(tl('В эксклюзивном режиме звука ведущему негде говорить. Выключи его в настройках звука'), 5000); return; }
  settings.radio = on; R.due = null; saveSettings(); tell();
  if (on) { R.hi = true; R.n = 0; const t = curTrack(); toast(tl('Радио Glow в эфире')); if (t && engine.playing) { R.hi = false; R.n = +settings.radioEvery || 2; speak(compose('hello', t), { chime: true }); } }
  else { hush(); speak(compose('bye')); setTimeout(freeVoice, 15000); }
}
export const radioTest = () => speak(compose('test'), { chime: true }).then((ok) => { if (!ok) toast(tl('Голос не заговорил. Проверь, что он скачан и звук не в эксклюзивном режиме'), 5000); });
export const sayWhat = () => { const t = curTrack(); if (t) speak(compose('what', t)); };
/** Память под голос держим, только пока ведущий работает. */
const freeVoice = () => { if (!settings.radio && !R.src && TTS.ready) invoke('tts_say', { text: '', lang: 'ru', voice: 'M1', free: true }).catch(() => {}); };

// ---------- Модель ----------

export async function ttsStatus() {
  const s = TAURI ? await invoke('tts_status').catch(() => null) : null;
  if (s && typeof s === 'object') { TTS.ready = !!s.ready; TTS.old = !!s.old; TTS.mb = s.mb || 0; }
  tell();
}
export async function ttsLoad() {
  if (TTS.busy) { invoke('tts_cancel').catch(() => {}); return; }
  TTS.busy = true; TTS.done = TTS.total = 0; tell();
  try { await invoke('tts_download'); toast(tl('Голос ведущего готов')); } catch (e) { toast(String(e), 5000); }
  TTS.busy = false; ttsStatus();
}
export async function ttsDrop() { hush(); await invoke('tts_delete').catch((e) => toast(String(e), 5000)); ttsStatus(); }

export function initRadio() {
  if (TAURI && TAURI.event) TAURI.event.listen('tts-progress', (e) => { const p = e.payload || {}; TTS.done = p.done || 0; TTS.total = p.total || 0; tell(); });
  if (window.speechSynthesis) speechSynthesis.getVoices();
  // Когда слушали в прошлый раз, узнаём до того, как песня запишется в историю.
  engine.addEventListener('trackchange', () => { const t = curTrack(); if (t && t.path !== R.path) { const l = meta.last[t.path]; R.last = { p: t.path, d: l ? (Date.now() / 1000 - l) / 86400 : 0 }; } onSong(); });
  engine.addEventListener('statechange', () => { if (engine.playing) announce(); else if (R.path) hush(); });
  R.hi = true;
  setTimeout(ttsStatus, 1500);
}
