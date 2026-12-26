// 2.3: метка качества, проверка слуха, слепой тест, круговое меню, замена дутому файлу.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EAR_HZ, betterCopy, earBands, earGains, earStep, luck, qualOf, radialAt } from '../../src/js/pure.js';

test('метка качества: формат, уровень и честная цифра у дутого файла (2.3)', () => {
  const q = (t, r) => { const x = qualOf(t, r); return [x.name, x.level, x.real]; };
  assert.deepEqual(q({ format: 'MP3', bitrate: 320 }), ['MP3 320', 'Высокое', 0]);
  assert.deepEqual(q({ format: 'MP3', bitrate: 320 }, { v: 'puffed', was: 128 }), ['MP3 320', 'Высокое', 128]);
  assert.equal(q({ format: 'MP3', bitrate: 160 })[1], 'Среднее');
  assert.equal(q({ format: 'MP3', bitrate: 128 })[1], 'Низкое');
  assert.deepEqual(q({ format: 'M4A', bitrate: 192 }), ['AAC 192', 'Высокое', 0]);
  assert.equal(q({ format: 'FLAC', bit_depth: 16, sample_rate: 44100 })[1], 'Без потерь');
  assert.equal(q({ format: 'FLAC', bit_depth: 24, sample_rate: 96000 })[1], 'Hi-Res');
  assert.equal(qualOf({ missing: true }), null);
});

test('проверка слуха находит порог и поднимает только потерянное (2.3)', () => {
  // Ухо слышит от −62 дБ: порог должен найтись рядом.
  for (const real of [-83, -62, -41]) {
    let st = { db: -45, hits: {}, n: 0, up: false };
    while (!st.done) st = earStep(st, st.db >= real);
    assert.ok(st.at >= real && st.at < real + 5, `${real}: ${st.at}`);
  }
  let deaf = { db: -45, hits: {}, n: 0, up: false };
  while (!deaf.done) deaf = earStep(deaf, false);
  assert.ok(deaf.n < 12);
  const norm = [-55, -60, -61, -56, -49, -41], bad = norm.map((v, i) => v + [0, 0, 0, 10, 25, 30][i]);
  const g = earGains({ l: norm, r: bad });
  assert.deepEqual(g[0].map(Math.abs), EAR_HZ.map(() => 0));
  assert.ok(g[1][4] > 5 && g[1][4] <= 12 && g[1][0] === 0, String(g[1]));
  assert.deepEqual(earBands({ l: norm, r: bad, on: false }), [[], []]);
});

test('слепой тест: удача и сектор кругового меню (2.3)', () => {
  assert.equal(luck(0, 10), 1);
  assert.ok(Math.abs(luck(10, 10) - 1 / 1024) < 1e-9);
  assert.ok(luck(8, 10) < 0.06 && luck(7, 10) > 0.06);
  assert.deepEqual([radialAt(5, 5, 7), radialAt(0, -90, 7), radialAt(90, 0, 4), radialAt(0, 90, 4), radialAt(-90, 0, 4), radialAt(-5, -90, 7)], [-1, 0, 1, 2, 3, 0]);
});

test('дутому файлу находится честная копия (2.3)', () => {
  const t = { path: 'a', title: 'Night Drive', artist: 'Neon', duration: 200, format: 'MP3', bitrate: 320 };
  const flac = { ...t, path: 'b', format: 'FLAC', bit_depth: 16, bitrate: 900 }, fake = { ...flac, path: 'c' }, other = { ...flac, path: 'd', duration: 260 };
  const q = (x) => ({ a: { v: 'puffed', was: 128 }, c: { v: 'fake', was: 128 } }[x.path]);
  assert.equal(betterCopy(t, [t, fake, other], q), null);
  assert.equal(betterCopy(t, [t, fake, other, flac], q), flac);
});
