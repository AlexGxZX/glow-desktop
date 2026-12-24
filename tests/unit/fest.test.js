// Праздники 3D-дома: дни совпадают с гирляндой в самом Glow, выбор человека важнее календаря,
// а список праздников в настройках не расходится со сценой.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FESTS, festNow, festOf } from '../../src/3d/js/fest.js';
import { newYearSeason } from '../../src/js/pure.js';

test('праздник в доме: те же дни, что у гирлянды в Glow', () => {
  for (let i = 0; i < 366; i++) {
    const d = new Date(2028, 0, 1 + i, 12);
    assert.equal(festOf(d) === 'ny', !!newYearSeason(d), d.toDateString());
  }
});

test('праздник в доме: выбор человека и общий выключатель', () => {
  const ny = new Date(2026, 11, 31), may = new Date(2026, 4, 9);
  assert.equal(festNow('auto', true, ny), 'ny');
  assert.equal(festNow('auto', true, may), '');
  assert.equal(festNow('auto', false, ny), '');
  assert.equal(festNow('off', true, ny), '');
  assert.equal(festNow('ny', false, may), 'ny');
});

test('праздник в доме: настройки Glow и меню сцены знают одни и те же праздники', () => {
  const keys = ['auto', ...Object.keys(FESTS), 'off'].sort();
  const w = fs.readFileSync(new URL('../../src/js/world3d.js', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../../src/3d/index.html', import.meta.url), 'utf8');
  const inGlow = [...w.match(/export const FESTS = \{([^}]*)\}/)[1].matchAll(/(\w+):/g)].map((m) => m[1]).sort();
  const inScene = [...html.matchAll(/data-fest="(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(inGlow, keys);
  assert.deepEqual(inScene, keys);
});
