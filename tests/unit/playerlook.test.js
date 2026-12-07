// Конструктор плеера (1.19): формат .glowplayer v2, общий с Android.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builtinPresets, normalizePlayer, playerFromStyle, visualFromPlayer } from '../../src/js/playerlook.js';

test('.glowplayer: неизвестное → по умолчанию, числа — в границы, v1 читается', () => {
  const p = normalizePlayer({ v: 1, cs: 'WHAT', csz: 500, blocks: 'TITLE,-COVER,BOGUS', layout: { progress: { thick: 99 } } });
  assert.equal(p.v, 2);
  assert.equal(p.cs, 'ROUNDED');
  assert.equal(p.csz, 100);
  assert.equal(p.layout.progress.thick, 14);
  assert.ok(p.blocks.startsWith('TITLE,-COVER,'));
  assert.ok(p.blocks.includes('-PROGRESS'), 'отсутствующие блоки добавляются скрытыми');
  assert.equal(normalizePlayer({ pbg: 'IMAGE' }).pbg, 'STYLE');
});

test('.glowplayer: раздел pc и незнакомые поля телефона сохраняются', () => {
  const p = normalizePlayer({ pc: { size: 55, future: 1 }, phoneOnly: { a: 1 }, layout: { cover: { frame: 'DOTS', extra: 2 } } });
  assert.equal(p.pc.size, 55);
  assert.equal(p.pc.future, 1);
  assert.deepEqual(p.phoneOnly, { a: 1 });
  assert.equal(p.layout.cover.extra, 2);
  assert.deepEqual(normalizePlayer(JSON.parse(JSON.stringify(p))), p, 'повторная нормализация ничего не меняет');
});

test('пресеты: облик каждого стиля и свои', () => {
  const { own, styles } = builtinPresets();
  assert.ok(own.length >= 5 && styles.length >= 10);
  assert.equal(playerFromStyle('swiss').pc.layout, 'magazine');
  assert.equal(visualFromPlayer(normalizePlayer({ pbg: 'LIGHTS', layout: { cover: { motion: 'TILT' } } })).backdrop, 'lights');
});
