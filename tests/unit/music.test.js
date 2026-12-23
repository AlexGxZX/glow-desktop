// 1.39: Glow понимает музыку — режиссёр, диджей, почерк трека, настроение строки.
import test from 'node:test';
import assert from 'node:assert/strict';
import { directorAt, djPlan, lineMood, mapLevel, signPath, printPath } from '../../src/js/pure.js';

const song = (bpm, dur = 200, extra = {}) => {
  const b = 60 / bpm, n = Math.floor((dur - 0.5) / b);
  return {
    dur, bpm, steady: 0.9, bar: 0, beats: Array.from({ length: n }, (_, i) => 0.4 + i * b),
    en: Array.from({ length: Math.ceil(dur * 2) }, () => 200), drops: [],
    sections: [{ s: 0, e: 16, k: 'intro', en: 0.4 }, { s: 16, e: dur - 20, k: 'chorus', en: 1 }, { s: dur - 20, e: dur, k: 'outro', en: 0.4 }], ...extra,
  };
};
const onBeat = (m, t) => Math.min(...m.beats.map((x) => Math.abs(x - t)));

test('режиссёр: тишина перед дропом, удар после, слабый дроп не трогает', () => {
  const m = song(120, 200, { drops: [{ t: 60, p: 1 }, { t: 120, p: 0.1 }] });
  assert.equal(directorAt(m, 50).hush, 0);
  let prev = 0;
  for (let t = 57.9; t < 60; t += 0.02) { const h = directorAt(m, t).hush; assert.ok(h >= prev - 1e-9 && h - prev < 0.08, `скачок света на ${t}`); prev = h; }
  assert.ok(prev > 0.9);
  const hit = directorAt(m, 60.01);
  assert.equal(hit.hush, 0); assert.equal(hit.drop, 0); assert.ok(hit.boom > 0.9);
  assert.ok(directorAt(m, 62).boom < 0.1);
  assert.equal(directorAt(m, 119).hush, 0); assert.equal(directorAt(m, 120.1).drop, -1);
  assert.equal(directorAt(null, 10).hush, 0);
});

test('громкость карты сглажена и не выходит за края', () => {
  const m = { en: [0, 255, 0] };
  assert.equal(mapLevel(m, -5), 0); assert.equal(mapLevel(m, 99), 0);
  assert.equal(mapLevel(m, 0.75), 1); assert.equal(mapLevel(null, 1), 0.7);
});

test('диджей: близкий темп — сведение по долям и целым тактам', () => {
  const a = song(124), b = song(126), p = djPlan(a, b, { now: 20, bars: 8 });
  assert.equal(p.kind, 'blend'); assert.equal(p.bars, 8);
  assert.ok(onBeat(a, p.at) < 1e-6 && onBeat(b, p.from) < 1e-6);
  assert.ok(Math.abs(p.len - 32 * 60 / 124) < 0.01);
  assert.ok(Math.abs(p.ratio - 124 / 126) < 0.003 || Math.abs(p.ratio - 126 / 124) < 0.003);
  assert.ok(p.at + p.len <= a.dur + 0.3);
});

test('диджей: далёкий темп — эхо, без ритма или в конце песни — обычный переход', () => {
  const p = djPlan(song(90), song(126), { now: 20 });
  assert.equal(p.kind, 'echo'); assert.equal(p.ratio, 1);
  assert.equal(djPlan(song(90), { ...song(126), steady: 0.1 }, { now: 20 }), null);
  assert.equal(djPlan(null, song(126)), null);
  assert.equal(djPlan(song(124), song(126), { now: 199 }), null);
  // Половинный темп — тоже в такт.
  assert.equal(djPlan(song(140), song(70), { now: 20 }).kind, 'blend');
});

test('почерк: у трека всегда один и тот же, у разных — разный, без мусора в числах', () => {
  const mk = (k) => Array.from({ length: 600 }, (_, i) => Math.round(127 + 120 * Math.sin(i * k)));
  const a = printPath(mk(0.11), 600, 44);
  assert.equal(a, printPath(mk(0.11), 600, 44));
  assert.notEqual(a, printPath(mk(0.17), 600, 44));
  assert.ok(a.startsWith('M') && !/NaN|Infinity/.test(a));
  for (const p of [new Array(600).fill(0), new Array(600).fill(255)]) assert.ok(!/NaN|Infinity/.test(printPath(p, 90, 24)));
  assert.equal(printPath([], 600, 44), ''); assert.equal(printPath(mk(0.1), 0, 44), '');
  const ys = [...a.matchAll(/[\d.-]+ ([\d.-]+)/g)].map((m) => +m[1]);
  assert.ok(Math.min(...ys) > -1 && Math.max(...ys) < 45, `вылезает: ${Math.min(...ys)}…${Math.max(...ys)}`);
});

test('настроение строки по словам и громкости', () => {
  assert.equal(lineMood('Мне так грустно, и слёзы льются', 0.4), 'sad');
  assert.equal(lineMood('Я ненавижу тебя, сгори в огне', 0.9), 'angry');
  assert.equal(lineMood('КРИЧИ СО МНОЙ!!', 0.9), 'scream');
  assert.equal(lineMood('КРИЧИ СО МНОЙ!!', 0.3), '');
  assert.equal(lineMood('Обними меня нежно, любимая', 0.5), 'tender');
  for (const s of ['', '♪', 'Просто строка про город', 'hello, warm evening']) assert.notEqual(lineMood(s, 0.9), 'angry', s);
});

test('подпись песни: своя у каждой, одна и та же каждый раз и целиком в своём поле (1.40)', () => {
  const song = (n) => Uint8Array.from({ length: 600 }, (_, i) => 120 + 80 * Math.sin((i % 200) / (9 + n * 2) + n * 1.7) + 30 * Math.sin(i * 1.3 + n));
  const seen = new Set();
  for (let n = 0; n < 24; n++) {
    const d = signPath(song(n), 300, 126);
    assert.equal(d, signPath(song(n), 300, 126));
    seen.add(d);
    const v = d.match(/-?[\d.]+ -?[\d.]+/g).map((s) => s.split(' ').map(Number));
    assert.ok(v.length > 500 && v.every(([x, y]) => x >= -2 && x <= 302 && y >= -2 && y <= 128), `подпись ${n} вылезла`);
  }
  assert.equal(seen.size, 24);
  assert.ok(signPath(new Uint8Array(600), 300, 126), 'тихий трек остался без подписи');
  assert.equal(signPath(null, 300, 126), null);
});
