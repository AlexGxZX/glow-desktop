import { test } from 'node:test';
import assert from 'node:assert/strict';
import { padAction, spatialPick } from '../../src/js/pure.js';

test('геймпад: сочетания с View работают и из игры', () => {
  assert.deepEqual(padAction({ b: 'A', held: 'View A', front: false }), { kind: 'combo', act: 'play' });
  assert.deepEqual(padAction({ b: 'RB', held: 'View RB', front: true }), { kind: 'combo', act: 'next' });
  assert.deepEqual(padAction({ b: 'Up', held: 'Up View', front: false, rep: true }), { kind: 'combo', act: 'volup' });
  assert.equal(padAction({ b: 'A', held: 'View A', front: false, rep: true }), null, 'повтор паузы не нужен');
  assert.equal(padAction({ b: 'View', held: 'View', front: false }), null);
  assert.equal(padAction({ b: 'A', held: 'A', front: false }), null, 'без View в игре ничего не делаем');
  assert.deepEqual(padAction({ b: 'A', held: 'L3 A', front: false }, { mod: 'L3' }), { kind: 'combo', act: 'play' });
});

test('геймпад: интерфейс Glow и меню поверх игры', () => {
  assert.deepEqual(padAction({ b: 'Down', held: 'Down', front: true }), { kind: 'nav', act: 'Down' });
  assert.deepEqual(padAction({ b: 'X', held: 'X', front: true }), { kind: 'ui', act: 'play' });
  assert.deepEqual(padAction({ b: 'RT', held: 'RT', front: true, rep: true }), { kind: 'ui', act: 'volup' });
  assert.deepEqual(padAction({ b: 'Down', held: 'Down', front: false }, { menu: true }), { kind: 'menu', act: 'Down' });
});

test('геймпад: пространственная навигация', () => {
  const from = { x: 100, y: 100, w: 50, h: 30 };
  const rects = [
    { x: 160, y: 100, w: 50, h: 30 }, // справа вплотную
    { x: 400, y: 100, w: 50, h: 30 }, // справа далеко
    { x: 170, y: 300, w: 50, h: 30 }, // справа внизу
    { x: 100, y: 140, w: 50, h: 30 }, // снизу
    { x: 20, y: 60, w: 50, h: 30 }, // слева вверху
  ];
  assert.equal(spatialPick(from, rects, 'Right'), 0);
  assert.equal(spatialPick(from, rects, 'Down'), 3);
  assert.equal(spatialPick(from, rects, 'Left'), 4);
  assert.equal(spatialPick(from, rects, 'Up'), 4);
  assert.equal(spatialPick(from, [], 'Up'), -1);
});
