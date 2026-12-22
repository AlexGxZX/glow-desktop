// 1.35: общая очередь, защита слуха.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAR_WEEK, hearAdd, hearDose, hearHours, hearLevel, hearLimit, hearWeek, partyOp, partyQueue } from '../../src/js/pure.js';

test('общая очередь: голоса, лимит, чужой трек', () => {
  let r = partyOp([], { op: 'add', path: 'a', guest: '1', at: 1 }, 2);
  r = partyOp(r.items, { op: 'add', path: 'b', guest: '2', at: 2 }, 2);
  assert.deepEqual(r.items.map((x) => x.path), ['a', 'b']);
  r = partyOp(r.items, { op: 'vote', path: 'b', guest: '1' }, 2);
  assert.deepEqual(r.items.map((x) => x.path), ['b', 'a']);
  assert.equal(partyOp(r.items, { op: 'vote', path: 'b', guest: '1' }, 2).items[0].votes.length, 2);
  assert.equal(partyOp(r.items, { op: 'remove', path: 'b', guest: '1' }, 2).error, 'foreign');
  assert.equal(partyOp(r.items, { op: 'vote', path: 'z', guest: '1' }, 2).error, 'gone');
  assert.equal(partyOp(r.items, { op: 'add', path: 'c', guest: '1', at: 3 }, 1).error, 'limit');
  assert.deepEqual(partyQueue(['x', 'y', 'a', 'z'], 1, r.items), ['x', 'y', 'b', 'a', 'z']);
});

test('защита слуха: норма ВОЗ', () => {
  assert.ok(Math.abs(hearDose(80, 40 * 3600) / HEAR_WEEK - 1) < 1e-9);
  assert.ok(Math.abs(hearHours(83) - 20) < 0.1); // +3 дБ — вдвое меньше времени
  assert.equal(hearDose(55, 3600), 0);
  assert.equal(hearLevel(0, 0, 106), 0);
  assert.ok(Math.abs(hearLevel(0.01, -6, 106) - 80) < 1e-9);
  const now = new Date(2026, 11, 22);
  let days = hearAdd({}, now, HEAR_WEEK / 2, 100);
  days = hearAdd(days, new Date(2026, 11, 10), HEAR_WEEK, 100); // старше недели — не в счёт
  assert.ok(Math.abs(hearWeek(days, now).pct - 50) < 1e-9);
  assert.equal(hearLimit(0.5, 80, 85), 0.5);
  const v = hearLimit(0.5, 91, 85);
  assert.ok(Math.abs(20 * Math.log10((v / 0.5) ** 2) + 6) < 1e-9);
});
