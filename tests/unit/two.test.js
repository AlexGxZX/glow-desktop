// 2.0: стороны пластинки, срок капсулы, совет по версии 3D-дома.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adviseLite, readyCapsules, sidesOf } from '../../src/js/pure.js';

const album = (n, sec) => Array.from({ length: n }, (_, i) => ({ path: `${i}`, duration: sec }));

test('пластинка: порядок не меняется, ни один трек не теряется, пустых сторон нет', () => {
  for (const n of [1, 2, 3, 5, 9, 17, 40]) for (const sec of [0, 30, 200, 1500, 4000]) {
    const a = album(n, sec), s = sidesOf(a);
    assert.deepEqual(s.flat(), a, `${n}×${sec}`);
    assert.ok(s.every((x) => x.length));
    assert.ok(n < 2 ? s.length === 1 : s.length >= 2);
  }
});

test('пластинка: обычный альбом на две равные стороны, длинный на четыре', () => {
  assert.deepEqual(sidesOf(album(10, 240)).map((x) => x.length), [5, 5]);
  assert.equal(sidesOf(album(20, 270)).length, 4);
});

test('капсула: приходит в срок, открытая больше не приходит, давняя первой', () => {
  const all = [{ path: 'a', open: 300 }, { path: 'b', open: 100 }, { path: 'c', open: 50, done: true }, { path: 'd', open: 900 }];
  assert.deepEqual(readyCapsules(all, 300).map((c) => c.path), ['b', 'a']);
  assert.deepEqual(readyCapsules(all, 99), []);
});

test('3D-дом: Lite советуем только по замеру', () => {
  assert.equal(adviseLite(null), false);
  assert.equal(adviseLite({ fps: 60, low: 55 }), false);
  assert.equal(adviseLite({ fps: 60, low: 30 }), true);
  assert.equal(adviseLite({ fps: 41, low: 35 }), true);
});
