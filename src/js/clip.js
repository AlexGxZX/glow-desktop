// Glow для ПК — clip.js (2.1): клип одной кнопкой. Отрезок песни 15–60 с с живой картинкой — готовый MP4 для
// Reels, TikTok, Shorts и чатов. Кадры рисует clipstage.js, сжимает видеокарта (WebCodecs), файл собирает mp4.js,
// пишет на диск src-tauri/src/clip.rs. Ничего никуда не отправляется.

import { CLIP_LOOKS, CLIP_SIZES, ClipStage, RATE, bestStart, snapBar } from './clipstage.js';
import { openModal } from './dialogs.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { songFacts } from './live.js';
import { mp4 } from './mp4.js';
import { mapNow, onMap } from './songmap.js';
import { S, curTrack, engine, saveSettings, settings } from './state.js';
import { $, $$, TAURI, UNKNOWN_ARTIST, esc, fmt, invoke, loadCover, picSrc, toast } from './util.js';

const LENS = [15, 30, 45, 60];
const PRE = 2.5; // столько секунд до начала картина «разгоняется», чтобы клип не начинался с черноты
let C = null;
export const clipBusy = () => !!(C && C.shoot);

/** Почему этот трек снять нельзя: '' — можно. */
function whyNot(t) {
  if (!t) return 'Сначала включи песню';
  if (t.ym) return 'Песни из Яндекс Музыки снимать нельзя: Glow не сохраняет их звук';
  if (t.missing) return 'Файл не найден';
  return '';
}

async function pcm(path, start, secs) {
  const from = Math.max(0, start - PRE), lead = start - from, b = await invoke('clip_pcm', { path, start: from, secs: secs + lead + 0.5 });
  const v = new Int16Array(b instanceof ArrayBuffer ? b : new Uint8Array(b).buffer), n = v.length >> 1, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = v[i * 2] / 32768; R[i] = v[i * 2 + 1] / 32768; }
  return { L, R, from, start, secs: Math.min(secs, Math.max(1, n / RATE - lead)) };
}

/** Плавное начало и конец звука — на месте, в копии для клипа. */
export function fades(L, R, a, n, rate = RATE) {
  const fi = Math.round(rate * 0.12), fo = Math.min(Math.round(rate * 1.4), n >> 1);
  const l = L.slice(a, a + n), r = R.slice(a, a + n);
  for (let i = 0; i < fi && i < l.length; i++) { const k = i / fi; l[i] *= k; r[i] *= k; }
  for (let i = 0; i < fo; i++) { const j = l.length - 1 - i; if (j < 0) break; const k = Math.sin(i / fo * Math.PI / 2); l[j] *= k; r[j] *= k; }
  return [l, r];
}
const dimAt = (t, secs) => Math.max(0, 1 - t / 0.25) + Math.max(0, 1 - (secs - t) / 0.7);

// ================= Окно =================

export async function openClipMaker(t = curTrack()) {
  const no = whyNot(t);
  if (no) { toast(no); return; }
  if (C) return;
  const cur = t === curTrack();
  if (!CLIP_LOOKS[settings.clipLook]) settings.clipLook = 'show';
  if (!CLIP_SIZES[settings.clipSize]) settings.clipSize = 'story';
  const dur = t.duration || engine.duration || 0, facts = songFacts(t);
  if (cur && S.lyrics && S.lyrics.synced && S.lyricsFor === t.path) facts.lines.forEach((l, i) => { l.ws = S.lyrics.lines[i].ws; });
  else facts.lines = [];
  C = { t, facts, dur, map: cur ? mapNow() : null, start: 0, len: Math.min(settings.clipLen || 30, Math.max(5, Math.floor(dur) || 30)), was: cur && engine.playing, my: 0, stage: null, shoot: null, off: null };
  if (engine.playing) engine.pause();
  const chips = (key, list, label) => `<div class="npc-row"><span class="caption">${esc(tl(label))}</span><div class="chips">${list.map(([k, n]) => `<button class="chip" data-clip="${key}" data-v="${k}">${esc(tl(n))}</button>`).join('')}</div></div>`;
  const words = facts.lines.some((l) => l.t >= 0 && l.text);
  const m = C.m = openModal(`<div class="modal-head"><div class="heading">Снять клип</div><button class="icon-btn" data-close title="Закрыть">${I.close}</button></div>
    <div class="npc clip"><div class="npc-prev"><canvas id="clip-cv"></canvas><div class="clip-wait"><i></i></div></div><div class="npc-side">
      ${chips('clipLook', Object.entries(CLIP_LOOKS).filter(([k]) => k !== 'words' || words), 'Картинка')}
      ${chips('clipSize', Object.entries(CLIP_SIZES).map(([k, v]) => [k, v[0]]), 'Размер')}
      ${chips('clipLen', LENS.filter((x) => x === 15 || x <= dur).map((x) => [x, `${x} с`]), 'Длина')}
      ${chips('clipFps', [[30, '30 кадров'], [60, '60 кадров']], 'Плавность')}
      ${words ? '<div class="npc-row"><span class="caption">Слова песни</span><button class="toggle" id="clip-words"></button></div>' : ''}
    </div></div>
    <div class="clip-strip" id="clip-strip" title="${esc(tl('Потяни окошко, чтобы выбрать место песни'))}"><canvas></canvas><div class="clip-win"><span></span></div></div>
    <div class="modal-foot clip-foot"><div class="clip-msg caption" id="clip-msg"></div><button class="btn" id="clip-best">${I.smart}Лучшее место</button><button class="btn primary" id="clip-go">${I.cam}Снять</button></div>`,
  { wide: true, onClose: close });
  C.words = words;
  C.img = t.cover ? await loadCover(picSrc(t.cover, 1280)) : null;
  if (!C || C.m !== m) return;
  C.start = bestStart(C.map, C.len, dur);
  m.el.addEventListener('click', onClick);
  $('#clip-best', m.el).onclick = () => { C.start = bestStart(C.map, C.len, C.dur); C.moved = false; strip(); preview(); };
  $('#clip-go', m.el).onclick = () => (C.shoot ? stopShoot() : shoot());
  drag($('#clip-strip', m.el));
  // Карта песни могла ещё не посчитаться: лучшее место найдётся, как только она придёт.
  if (cur && !C.map) C.off = onMap((mp) => { if (C && mp && !C.map && !C.shoot) { C.map = mp; if (!C.moved) C.start = bestStart(mp, C.len, C.dur); strip(); if (!C.moved) preview(); } });
  if (!C.map && TAURI) C.wait = invoke('audio_map', { path: t.path, fresh: true }).then((mp) => { if (C && C.m === m && mp && !C.shoot) { C.map = mp; if (!C.moved) { C.start = bestStart(mp, C.len, C.dur); preview(); } strip(); } }).catch(() => {});
  marks(); strip(); preview();
}

function close() {
  if (!C) return;
  const c = C; C = null;
  if (c.shoot) c.shoot.stop = true;
  c.my = -1;
  hush(c);
  if (c.off) c.off();
  if (c.stage) c.stage.free();
  if (c.ac) c.ac.close().catch(() => {});
  if (c.was && !engine.playing && curTrack() === c.t) engine.play();
}
const hush = (c) => { if (c.src) { try { c.src.stop(); } catch { /* уже остановлен */ } c.src = null; } cancelAnimationFrame(c.raf); };

function onClick(e) {
  const b = e.target.closest('[data-clip]');
  if (!C || C.shoot) return;
  if (b) {
    const k = b.dataset.clip, v = b.dataset.v;
    if (k === 'clipLen') { const mid = C.start + C.len * 0.28; settings.clipLen = C.len = +v; C.start = snapBar(C.map, Math.max(0, Math.min(C.dur - C.len, mid - C.len * 0.28)), Math.max(0, C.dur - C.len)); strip(); } else settings[k] = k === 'clipFps' ? +v : v;
  } else if (e.target.closest('#clip-words')) settings.clipWords = settings.clipWords === false;
  else return;
  saveSettings(); marks();
  if (!b || b.dataset.clip !== 'clipFps') preview();
}
function marks() {
  for (const b of $$('[data-clip]', C.m.el)) b.classList.toggle('on', String(b.dataset.clip === 'clipLen' ? C.len : settings[b.dataset.clip] ?? 30) === b.dataset.v);
  const w = $('#clip-words', C.m.el); if (w) w.classList.toggle('on', settings.clipWords !== false || settings.clipLook === 'words');
}

function strip() {
  const box = $('#clip-strip', C.m.el), cv = $('canvas', box), w = box.clientWidth || 700, h = 54, d = devicePixelRatio || 1, g = cv.getContext('2d'), m = C.map;
  cv.width = w * d; cv.height = h * d; g.scale(d, d); g.clearRect(0, 0, w, h);
  const n = Math.floor(w / 4), acc = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#7c5cff', dur = C.dur || 1;
  for (let i = 0; i < n; i++) {
    const t = i / n * dur, e = m && m.en && m.en.length ? m.en[Math.min(m.en.length - 1, Math.floor(t * 2))] / 255 : 0.4, on = t >= C.start && t < C.start + C.len, y = Math.max(3, e * (h - 8));
    g.fillStyle = on ? acc : 'rgba(140,140,155,.38)'; g.fillRect(i * 4, (h - y) / 2, 2.4, y);
  }
  const win = $('.clip-win', box);
  win.style.left = `${C.start / dur * 100}%`; win.style.width = `${Math.min(100, C.len / dur * 100)}%`;
  $('span', win).textContent = `${fmt(C.start)} – ${fmt(Math.min(dur, C.start + C.len))}`;
}

function drag(box) {
  box.addEventListener('pointerdown', (e) => {
    if (!C || C.shoot || !C.dur) return;
    const r = box.getBoundingClientRect(), at = (x) => (x - r.left) / r.width * C.dur, x0 = at(e.clientX), inside = x0 >= C.start && x0 <= C.start + C.len, s0 = inside ? C.start : x0 - C.len / 2, end = Math.max(0, C.dur - C.len);
    const mv = (ev) => { C.moved = true; C.start = Math.max(0, Math.min(end, s0 + at(ev.clientX) - x0)); strip(); };
    box.setPointerCapture(e.pointerId); mv(e);
    box.onpointermove = mv;
    box.onpointerup = box.onpointercancel = () => { box.onpointermove = box.onpointerup = box.onpointercancel = null; if (!C) return; C.start = snapBar(C.map, C.start, end); strip(); preview(); };
  });
}

const make = (cv, w, h, snd, prev) => new ClipStage({ cv, w, h, look: settings.clipLook, words: C.words && (settings.clipWords !== false || settings.clipLook === 'words'), img: C.img, font: getComputedStyle(document.body).getPropertyValue('--font-display') || 'sans-serif', facts: C.facts, map: C.map, title: C.t.title, artist: C.t.artist || UNKNOWN_ARTIST, L: snd.L, R: snd.R, from: snd.from, seed: 1 + Math.round(snd.start * 10), prev });

// ================= Просмотр =================

async function preview() {
  const c = C, my = ++c.my, wait = $('.clip-wait', c.m.el);
  hush(c);
  wait.classList.add('on');
  msg('');
  await new Promise((r) => setTimeout(r, 120));
  if (C !== c || my !== c.my) return;
  let snd;
  try { snd = await pcm(c.t.path, c.start, c.len); } catch (e) { if (C === c && my === c.my) { wait.classList.remove('on'); msg(tl(String(e))); } return; }
  if (C !== c || my !== c.my) return;
  const [, W, H] = CLIP_SIZES[settings.clipSize], k = 640 / Math.max(W, H), cv = $('#clip-cv', c.m.el);
  if (c.stage) c.stage.free();
  let st;
  try { st = c.stage = make(cv, Math.round(W * k), Math.round(H * k), snd, true); } catch (e) { console.warn('clip', e); wait.classList.remove('on'); msg(tl('Картинка не запустилась')); return; }
  c.snd = snd;
  // Разгон картины до начала клипа.
  for (let t = Math.max(snd.from, snd.start - 1.2); t < snd.start; t += 1 / 30) { st.draw(t, 1 / 30); if (performance.now() % 40 < 4) await new Promise((r) => setTimeout(r)); if (C !== c || my !== c.my) return; }
  const ac = c.ac || (c.ac = new AudioContext({ sampleRate: RATE })), a = Math.round((snd.start - snd.from) * RATE), n = Math.round(snd.secs * RATE), [l, r] = fades(snd.L, snd.R, a, n);
  const buf = ac.createBuffer(2, l.length, RATE); buf.copyToChannel(l, 0); buf.copyToChannel(r, 1);
  const src = c.src = ac.createBufferSource(), vol = ac.createGain();
  vol.gain.value = settings.muted ? 0 : (settings.volume ?? 0.8) ** 2; src.buffer = buf; src.loop = true; src.connect(vol).connect(ac.destination);
  await ac.resume().catch(() => {});
  if (C !== c || my !== c.my) return;
  src.start(); const t0 = ac.currentTime; let last = 0;
  wait.classList.remove('on');
  const loop = () => {
    if (C !== c || my !== c.my || c.shoot) return;
    c.raf = requestAnimationFrame(loop);
    const x = (ac.currentTime - t0) % snd.secs;
    if (x < last) { st.reset(snd.start); last = x; return; }
    const dt = x - last; if (dt < 0.012) return;
    last = x;
    st.draw(snd.start + x, Math.min(0.05, dt), x / snd.secs, dimAt(x, snd.secs));
  };
  c.raf = requestAnimationFrame(loop);
}
const msg = (s) => { const el = C && $('#clip-msg', C.m.el); if (el) el.textContent = s; };

// ================= Съёмка =================

async function pickVideo(w, h, fps) {
  const bitrate = Math.round(w * h * fps * 0.17 * (fps > 30 ? 0.75 : 1));
  for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) for (const codec of ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a']) {
    const c = { codec, width: w, height: h, framerate: fps, bitrate, bitrateMode: 'variable', latencyMode: 'quality', hardwareAcceleration, avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch { /* следующий вариант */ }
  }
  return null;
}
async function pickAudio() {
  for (const codec of ['mp4a.40.2', 'opus']) {
    const c = { codec, sampleRate: RATE, numberOfChannels: 2, bitrate: 192000 };
    try { if ((await AudioEncoder.isConfigSupported(c)).supported) return c; } catch { /* следующий вариант */ }
  }
  return null;
}
// Очередь сообщений не замирает в свёрнутом окне, в отличие от таймеров.
const pipe = new MessageChannel(); const waits = [];
pipe.port1.onmessage = () => { const f = waits.shift(); if (f) f(); };
const breathe = () => new Promise((r) => { waits.push(r); pipe.port2.postMessage(0); });

/** Снять клип: возвращает куски файла. onStep(доля) — ход работы; ctl.stop — прервать. */
export async function render({ stage, snd, w, h, fps, title = '', onStep = () => {}, ctl = {} }) {
  const vc = globalThis.VideoEncoder && await pickVideo(w, h, fps), au = globalThis.AudioEncoder && await pickAudio();
  if (!vc || !au) throw new Error('Эта система не умеет сжимать видео в H.264');
  const V = { kind: 'video', w, h, scale: 90000, samples: [] }, A = { kind: 'audio', codec: au.codec === 'opus' ? 'opus' : 'aac', ch: 2, rate: RATE, scale: RATE, bitrate: au.bitrate, samples: [] };
  let bad = null;
  const keep = (T) => (chunk, meta) => {
    const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
    if (meta && meta.decoderConfig && meta.decoderConfig.description && !T.config) { const x = meta.decoderConfig.description; T.config = new Uint8Array(x.buffer ? x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) : x.slice(0)); }
    T.samples.push({ data: d, ts: chunk.timestamp, dur: 0, key: chunk.type === 'key' });
  };
  const ve = new VideoEncoder({ output: keep(V), error: (e) => { bad = e; } }), ae = new AudioEncoder({ output: keep(A), error: (e) => { bad = e; } });
  try {
    ve.configure(vc); ae.configure(au);
    const n0 = Math.round((snd.start - snd.from) * RATE), n = Math.round(snd.secs * RATE), [l, r] = fades(snd.L, snd.R, n0, n);
    for (let i = 0; i < l.length; i += 4800) {
      const k = Math.min(4800, l.length - i), d = new Float32Array(k * 2); d.set(l.subarray(i, i + k)); d.set(r.subarray(i, i + k), k);
      const x = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(i / RATE * 1e6), data: d });
      ae.encode(x); x.close();
    }
    for (let t = Math.max(snd.from, snd.start - PRE); t < snd.start - 1e-6; t += 1 / fps) { stage.draw(t, 1 / fps); await breathe(); if (ctl.stop) return null; }
    const N = Math.round(snd.secs * fps);
    for (let i = 0; i < N; i++) {
      if (ctl.stop) return null;
      if (bad) throw bad;
      const x = i / fps;
      stage.draw(snd.start + x, 1 / fps, x / snd.secs, dimAt(x, snd.secs));
      const f = new VideoFrame(stage.cv, { timestamp: Math.round(i / fps * 1e6), duration: Math.round(1e6 / fps), alpha: 'discard' });
      ve.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
      onStep((i + 1) / N);
      await breathe();
      while (ve.encodeQueueSize > 8 && !bad && !ctl.stop) await new Promise((res) => { ve.addEventListener('dequeue', res, { once: true }); setTimeout(res, 200); });
    }
    await ve.flush(); await ae.flush();
    if (bad) throw bad;
  } finally { for (const e of [ve, ae]) if (e.state !== 'closed') e.close(); }
  if (!V.samples.length || !V.config || !A.samples.length || (A.codec === 'aac' && !A.config)) throw new Error('Видео не собралось');
  // Длительность кадра — до следующего; у звука AAC кадр всегда 1024 отсчёта, у Opus — по меткам времени.
  V.samples.forEach((s) => { s.dur = Math.round(90000 / fps); });
  A.samples.forEach((s, i, a) => { s.dur = A.codec === 'aac' ? 1024 : Math.round((i + 1 < a.length ? a[i + 1].ts - s.ts : 20000) * RATE / 1e6); });
  return mp4([V, A], title);
}

async function save(parts, name) {
  const id = await invoke('clip_open', { name });
  try {
    // По 4 МБ: одно огромное сообщение съело бы память дважды.
    let q = [], size = 0;
    const push = async () => { if (!size) return; const b = new Uint8Array(size); let p = 0; for (const x of q) { b.set(x, p); p += x.length; } q = []; size = 0; await TAURI.core.invoke('clip_write', b, { headers: { clip: String(id) } }); };
    for (const x of parts) { q.push(x); size += x.length; if (size > 4e6) await push(); }
    await push();
    return await invoke('clip_close', { id, keep: true });
  } catch (e) { await invoke('clip_close', { id, keep: false }).catch(() => {}); throw e; }
}

function stopShoot() { if (C && C.shoot) C.shoot.stop = true; }

async function shoot() {
  const c = C, go = $('#clip-go', c.m.el), ctl = c.shoot = { stop: false };
  c.my++; hush(c);
  c.m.el.classList.add('shooting');
  go.innerHTML = tl('Остановить');
  const [, W, H] = CLIP_SIZES[settings.clipSize], fps = settings.clipFps || 30, cv = $('#clip-cv', c.m.el), t0 = performance.now();
  let path = '', err = null, stage = null, seen = 0;
  msg(tl('Готовлю звук…'));
  try {
    // Карта песни ещё считается: подождём её, с ней крик и сцены ложатся точнее.
    if (!c.map && c.wait) await Promise.race([c.wait, new Promise((r) => setTimeout(r, 10000))]);
    const snd = await pcm(c.t.path, c.start, c.len);
    if (c.stage) { c.stage.free(); c.stage = null; }
    stage = c.stage = make(cv, W, H, snd, false);
    const parts = ctl.stop ? null : await render({ stage, snd, w: W, h: H, fps, title: c.t.title, ctl, onStep: (p) => {
      const now = performance.now();
      if (now - seen < 200 || C !== c) return;
      seen = now;
      c.m.el.style.setProperty('--clip', p.toFixed(3));
      const left = (now - t0) / 1000 * (1 - p) / Math.max(p, 0.02);
      msg(tl(`Снимаю: ${Math.round(p * 100)}%`) + (p > 0.06 ? ` · ${tl(`осталось ${fmt(left)}`)}` : ''));
    } });
    if (parts && !ctl.stop) { if (C === c) msg(tl('Сохраняю…')); path = await save(parts, `${c.t.artist ? `${c.t.artist} - ` : ''}${c.t.title}`); }
  } catch (e) { err = e; console.warn('clip', e); }
  if (stage && C !== c) stage.free();
  c.shoot = null;
  if (C !== c) return;
  c.m.el.classList.remove('shooting'); c.m.el.style.removeProperty('--clip');
  go.innerHTML = `${I.cam}${esc(tl(path ? 'Снять ещё' : 'Снять'))}`;
  if (path) {
    settings.clipMade = (settings.clipMade || 0) + 1; saveSettings();
    msg('');
    $('#clip-msg', c.m.el).innerHTML = `<b>${esc(tl('Готово'))}</b> <button class="btn-text" id="clip-show">${esc(tl('Показать в папке'))}</button>`;
    $('#clip-show', c.m.el).onclick = () => invoke('reveal', { path });
  } else msg(err ? `${tl('Не получилось')}: ${tl(String(err.message || err))}` : tl('Съёмка остановлена'));
  await previewKeep();
}
/** После съёмки снова крутим просмотр, а надпись о том, чем она кончилась, оставляем. */
async function previewKeep() { const el = $('#clip-msg', C.m.el), html = [...el.childNodes]; const p = preview(); el.replaceChildren(...html); await p; }
export const clipState = () => C;
