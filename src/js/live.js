// Glow для ПК — live.js (2.1): один разбор звука на всех. Свет по инструментам и визуализатор спрашивают кадр
// отсюда, поэтому считается он один раз, а чувства и смысл песни (soul.js) у них общие.

import { keyOf, bpmOf } from './bpmkey.js';
import { EAR, earOf } from './ear.js';
import { INST_ZERO, Instruments } from './instr.js';
import { Soul, songSoul } from './soul.js';
import { mapNow, songTime } from './songmap.js';
import { S, curTrack, engine, settings } from './state.js';

const FLAT = new Float32Array(128);
const V = { inst: null, soul: null, at: 0, id: null, key: '', f: { inst: INST_ZERO, soul: null, wave: FLAT, level: 0, play: 0, t: 0, dt: 0.016 } };

/** Всё, что известно о песне, для soul.js. */
export function songFacts(t) {
  const ly = S.lyrics && S.lyricsFor === (t && t.path) ? S.lyrics : null;
  return { title: t?.title || '', album: t?.album || '', genre: t?.genre || '', key: keyOf(t), bpm: bpmOf(t), ear: t ? earOf(t.path) : null, lines: ly ? ly.lines.map((l) => ({ t: ly.synced ? l.t : -1, end: l.end, text: l.text })) : [] };
}

function tune() {
  const t = curTrack(), m = mapNow();
  const key = `${t ? t.path : ''}|${S.lyrics && S.lyricsFor === (t && t.path) ? S.lyrics.lines.length : 0}|${m ? (m.hr ? 2 : 1) : 0}|${keyOf(t)}|${bpmOf(t)}|${EAR.ver}`;
  if (key === V.key) return;
  // Тот же трек, просто узнали о нём больше: плавно, без сброса слуха.
  const same = V.key.split('|')[0] === key.split('|')[0], s = V.soul, keep = same ? [s.hi, s.lo, s.fl, s.base, s.age, s.armed] : null;
  V.key = key;
  s.set(songSoul(songFacts(t)), m);
  if (keep) [s.hi, s.lo, s.fl, s.base, s.age, s.armed] = keep;
}

/** Кадр сейчас: { inst, soul, wave, level, play, t, dt }. Сколько бы раз ни спросили за кадр экрана — расчёт один. */
export function listen(now = performance.now()) {
  const f = V.f;
  if (now - V.at < 5) return f;
  if (!V.inst) { V.inst = new Instruments(); V.soul = new Soul(); }
  const dt = Math.min(0.1, (now - V.at) / 1000 || 0.016);
  V.at = now;
  tune();
  let r = engine.playing ? engine.raw() : null, t = songTime(now);
  // «Синхронизация вспышек»: у Bluetooth звук выходит позже, картинка ждёт его.
  const late = settings.beatDelay || 0;
  if (late > 0 && r) {
    const Q = V.q || (V.q = []);
    if (!r.id || !Q.length || Q[Q.length - 1].r.id !== r.id) Q.push({ at: now, r: r.id ? r : { ...r, db: Float32Array.from(r.db) } });
    while (Q.length > 1 && Q[1].at <= now - late) Q.shift();
    r = Q[0].at <= now - late ? Q[0].r : null; t = Math.max(0, t - late / 1000);
    if (r && !r.id) r.id = Q[0];
  } else V.q = null;
  f.t = t; f.dt = dt;
  // Ядро шлёт кадры реже экрана: один и тот же кадр второй раз — не новый удар.
  if (r) {
    V.sum = (V.sum || 0) + dt;
    if (!r.id || r.id !== V.id) { V.id = r.id; f.inst = V.inst.step(r.db, r.rate, V.sum, r.cen); f.level += (Math.min(1, r.rms * 2.6) - f.level) * Math.min(1, V.sum * 14); f.soul = V.soul.step({ t, dt: V.sum, db: r.db, rate: r.rate, level: f.level }); V.sum = 0; f.wave = r.wave; }
    else { f.inst.hits.kick = f.inst.hits.snare = f.inst.hits.hat = 0; f.soul.hit = 0; }
    f.play = Math.min(1, f.play + dt * 5);
  } else {
    f.inst = V.inst.rest(dt); f.wave = FLAT;
    f.play = Math.max(0, f.play - dt * 1.6); f.level *= Math.exp(-dt * 3);
    f.soul = V.soul.step({ t, dt, level: 0, play: 0 });
  }
  return f;
}
export const soulWords = () => (V.soul ? V.soul.words() : '');
export const liveState = () => V;
