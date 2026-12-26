import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FINE, KNOBS, knobsOf } from '../../src/js/fine.js';
import { FINE_FS } from '../../src/js/fineglsl.js';
import { STYLES, contrast, lampOf, lookOf } from '../../src/js/theme.js';

test('у каждого нуарного стиля есть описание, облик, рисунок и три ручки', () => {
  for (const id of FINE) {
    assert.ok(STYLES[id] && lookOf(id).layout && FINE_FS[id].includes('void main'), id);
    assert.equal(KNOBS[id].length, 3, id);
  }
});

test('ручки: свои значения в границах, испорченные заменяются обычными', () => {
  const d = knobsOf('tide', {});
  assert.deepEqual(knobsOf('tide', { styleKnobs: { tide: [2, 'x', -1] } }), [1, d[1], 0]);
  assert.deepEqual(knobsOf('aura', {}), []);
});

test('свет нуара виден на чёрном и у тёмной обложки', () => {
  for (const c of ['#120a2a', '#2b0f0f', '#444444', '#7a5a10']) assert.ok(contrast(lampOf(c, 5.5), '#050506') >= 5.4, c);
});
