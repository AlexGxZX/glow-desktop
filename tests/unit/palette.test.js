// Быстрый поиск Ctrl+K (1.38): раскладка, оценка совпадений, подсветка.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMarks, findScore, swapLayout } from '../../src/js/pure.js';

test('swapLayout: текст, набранный не в той раскладке', () => {
  assert.equal(swapLayout('yfcnhjqrb'), 'настройки');
  assert.equal(swapLayout('тшпре вкшму'), 'night drive');
  assert.equal(swapLayout('Fkmnthyfnbdf 2'), 'альтернатива 2');
});

test('findScore: нужны все слова, название важнее пояснения', () => {
  const s = (q, t, e = '') => findScore(q.split(' '), t, e);
  assert.equal(s('ночь зима', 'ночь', 'лето'), 0);
  assert.ok(s('ноч', 'ночной режим') > s('ноч', 'режим', 'ночной'));
  assert.ok(s('моно', 'моно') > s('моно', 'монолог'));
  assert.ok(s('drive', 'night drive') > s('drive', 'overdrive'));
  assert.ok(s('night drive', 'night drive') > s('drive night', 'night drive'));
  assert.ok(s('пульс mira', 'пульс', 'mira vale') > 0);
});

test('findMarks: куски не накладываются', () => {
  assert.deepEqual(findMarks(['ноч', 'ночной', 'реж'], 'ночной режим'), [[0, 6], [7, 10]]);
  assert.deepEqual(findMarks(['нет'], 'ночь'), []);
});
