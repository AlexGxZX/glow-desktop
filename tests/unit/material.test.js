// 1.37 «Свет и материал»: свет, порядок частиц, преломление, праздничные дни.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bend, lightOn, lumaOrder, newYearOf, newYearSeason } from '../../src/js/pure.js';

test('единый свет: ближние ярче, сторона света верная', () => {
  const src = { x: 0, y: 700, w: 60, h: 60 };
  const near = lightOn(src, { x: 100, y: 700, w: 60, h: 60 }, 900), far = lightOn(src, { x: 700, y: 100, w: 60, h: 60 }, 900);
  assert.ok(near.k > far.k && far.k >= 0 && near.k <= 1);
  assert.ok(near.x > 0.99 && Math.abs(near.y) < 0.01, 'карточка справа от обложки');
  assert.ok(far.y < 0, 'карточка выше обложки');
  assert.equal(near.u, 1, 'светит ближний, правый край обложки');
  assert.equal(lightOn(src, { x: 5000, y: 0, w: 10, h: 10 }, 900).k, 0);
});

test('обложка из частиц: каждая точка ровно один раз, от тёмных к светлым', () => {
  const n = 16, px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) px.fill((i * 37) % 256, i * 4, i * 4 + 3);
  const o = lumaOrder(px, n);
  assert.equal(new Set(o).size, n * n);
  assert.ok(px[o[0] * 4] < 30 && px[o[n * n - 1] * 4] > 225);
});

test('стекло: у кромки фон гнётся сильно, в середине не гнётся', () => {
  assert.ok(bend(0.06) > bend(0.3) && bend(0.3) > bend(0.7));
  assert.ok(Math.abs(bend(1)) < 0.01);
  for (let t = 0; t <= 1; t += 0.05) assert.ok(Number.isFinite(bend(t)));
});

test('праздничные дни', () => {
  const d = (m, n) => new Date(2026, m, n);
  assert.ok(newYearSeason(d(11, 20)) && newYearSeason(d(11, 31)) && newYearSeason(d(0, 14)));
  assert.ok(!newYearSeason(d(11, 19)) && !newYearSeason(d(0, 15)) && !newYearSeason(d(6, 1)));
  assert.equal(newYearOf(d(0, 1)), 2026);
  assert.equal(newYearOf(d(11, 31)), 0);
  assert.equal(newYearOf(d(0, 8)), 0);
});
