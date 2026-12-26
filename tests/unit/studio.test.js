// Мастерская стилей (2.3.2): новые слои нейтральны, чужой файл стиля не может принести лишнего.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customToStyle, sanitizeImported, styleToLayers } from '../../src/js/editor.js';
import { kitCss } from '../../src/js/stylekit.js';
import { STYLES } from '../../src/js/theme.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

test('мастерская: новые слои сами по себе почти ничего не рисуют', () => {
  const css = kitCss(styleToLayers('aura', {}));
  for (const bad of ['font-size', 'kit-lamps', 'kit-blinds', 'display: none', 'undefined', 'NaN']) assert.ok(!css.includes(bad), `${bad} в ${css}`);
});

test('мастерская: слои любого готового стиля собираются без ошибок и переживают файл', () => {
  for (const id of Object.keys(STYLES)) {
    const layers = styleToLayers(id, {});
    assert.ok(!/undefined|NaN/.test(kitCss(layers)), id);
    layers.player.particle = 'dot'; // снег и светлячки бывают только у самих готовых стилей
    assert.deepEqual(sanitizeImported({ name: id, base: id, layers, css: '' }).layers, layers, id);
    assert.equal(customToStyle({ base: id, name: id, layers, css: '' }).user, true);
  }
});

test('мастерская: вредные значения из файла не попадают в CSS', () => {
  const layers = clone(styleToLayers('aura', {}));
  const evil = 'red; } body { background: url(https://evil.example/x) } a {';
  layers.accent.second = evil;
  layers.light.c1 = evil;
  layers.z_row.own = true;
  layers.z_row.fill = evil;
  layers.size.row = evil;
  layers.objs = { list: [{ id: evil, k: 'glow', c: evil, x: evil }, { id: 'a', k: 'нет такого' }, null, 5] };
  const css = kitCss(sanitizeImported({ name: 'x', base: 'aura', layers, css: '' }).layers);
  assert.ok(!css.includes('evil'), css);
});
