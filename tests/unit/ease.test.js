// 2.1.1: порядок в плейлисте, слабая графика, порядок альбомов.
import test from 'node:test';
import assert from 'node:assert/strict';
import { moveItems, weakGpu } from '../../src/js/pure.js';

test('перенос в плейлисте: вниз, вверх, несколько сразу, на месте', () => {
  const a = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(moveItems(a, [0], 3), { list: ['b', 'c', 'a', 'd', 'e'], at: 2 });
  assert.deepEqual(moveItems(a, [4], 0), { list: ['e', 'a', 'b', 'c', 'd'], at: 0 });
  assert.deepEqual(moveItems(a, [1, 3], 5), { list: ['a', 'c', 'e', 'b', 'd'], at: 3 });
  assert.deepEqual(moveItems(a, [1, 3], 2), { list: ['a', 'b', 'd', 'c', 'e'], at: 1 });
  assert.deepEqual(moveItems(a, [2], 2).list, a);
  assert.deepEqual(moveItems(a, [2], 3).list, a);
  assert.deepEqual(moveItems(['x', 'y', 'x'], [2], 0), { list: ['x', 'x', 'y'], at: 0 });
});

test('встроенная графика узнаётся, отдельная — нет', () => {
  for (const n of ['Intel(R) UHD Graphics 620', 'Intel(R) Iris(R) Xe Graphics', 'AMD Radeon(TM) Graphics', 'AMD Radeon(TM) Vega 8 Graphics', 'Microsoft Basic Render Driver', 'NVIDIA GeForce MX150', 'NVIDIA GeForce GT 1030']) assert.ok(weakGpu(n), n);
  for (const n of ['NVIDIA GeForce RTX 4060 Laptop GPU', 'Radeon RX 580 Series', 'NVIDIA GeForce GTX 1060 6GB', 'Intel(R) Arc(TM) A770 Graphics', 'Radeon RX Vega 56', '']) assert.ok(!weakGpu(n), n);
});
