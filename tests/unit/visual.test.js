import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeRows, seasonKind, wallIndex, weatherKind } from '../../src/js/pure.js';
import { depthMap } from '../../src/js/depth.js';

test('стена обложек: каждый альбом есть в каждом блоке, рядом нет одинаковых', () => {
  for (const n of [6, 7, 40, 233]) {
    const cols = Math.ceil(Math.sqrt(n * 1.6)), rows = Math.ceil(n / cols), seen = new Set();
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) seen.add(wallIndex(i, j, cols, rows, n));
    assert.equal(seen.size, n, `n=${n}`);
    for (let j = -9; j < 9; j++) for (let i = -30; i < 30; i++) {
      const k = wallIndex(i, j, cols, rows, n);
      assert.ok(k >= 0 && k < n);
      assert.notEqual(k, wallIndex(i + 1, j, cols, rows, n), `n=${n}: одинаковые рядом ${i},${j}`);
    }
  }
  assert.equal(wallIndex(-5, 3, 2, 1, 1), 0);
});

test('кинотекст: строка влезает в экран, слова по порядку', () => {
  const words = [0.6, 2.8, 1.4, 3.6, 0.5, 2.2, 1.9];
  for (const just of [false, true]) for (const [W, H] of [[1500, 600], [700, 500], [3000, 300]]) {
    const { rows, sizes } = composeRows(words, 0.27, W, H, { just, lead: 1.1, maxSize: 260 });
    assert.deepEqual(rows.flat(), [0, 1, 2, 3, 4, 5, 6]);
    rows.forEach((r, i) => {
      const w = r.reduce((s, k) => s + words[k], 0) + 0.27 * (r.length - 1);
      assert.ok(w * sizes[i] <= W + 0.01 && sizes[i] <= 260, `${just} ${W}×${H}`);
    });
    assert.ok(sizes.reduce((s, x) => s + x * 1.1, 0) <= H + 0.01);
  }
  assert.deepEqual(composeRows([], 0.3, 100, 100), { rows: [], sizes: [] });
});

test('погода: коды WMO и времена года', () => {
  assert.equal(weatherKind(0), null);
  assert.equal(weatherKind(3), null);
  assert.equal(weatherKind(45).kind, 'fog');
  assert.equal(weatherKind(61).kind, 'rain');
  assert.equal(weatherKind(82).kind, 'rain');
  assert.equal(weatherKind(86).kind, 'snow');
  assert.equal(weatherKind(99).kind, 'storm');
  assert.ok(weatherKind(65).power > weatherKind(51).power);
  assert.deepEqual([0, 3, 6, 9, 11].map((m) => seasonKind(m)), ['snow', 'petals', 'summer', 'leaves', 'snow']);
  assert.equal(seasonKind(6, -34), 'snow');
});

test('живая обложка: предмет в середине ближе фона', () => {
  const N = 48, px = new Uint8ClampedArray(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const x = i % N, y = Math.floor(i / N), on = Math.hypot(x - 24, y - 24) < 11;
    px.set(on ? [240, 200, 60, 255] : [20, 40 + y, 90 + y, 255], i * 4);
  }
  const d = depthMap(px, N);
  assert.equal(d.length, N * N);
  assert.ok(d.every((v) => v >= 0 && v <= 1));
  assert.ok(d[24 * N + 24] > d[2 * N + 2] + 0.3, `${d[24 * N + 24]} и ${d[2 * N + 2]}`);
});
