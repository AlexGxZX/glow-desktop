// Glow Flow (1.20): формат .glowflow v2, общий с Android.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoLayout, flowForPhone, normalizeFlow, problems, simulate } from '../../src/js/flowgraph.js';

const doc = {
  glow: 'flow', v: 2, rules: [{ id: 'r', when: 'BT_ON' }],
  graphs: [{
    id: 'g1', name: 'Утро', nodes: [
      { id: 'n1', k: 'when', t: 'BT_ON', a: 'Car' }, { id: 'n2', k: 'if', t: 'TIME_BETWEEN', a: '07:00-11:00' },
      { id: 'n3', k: 'do', t: 'VOLUME', a: '60' }, { id: 'n5', k: 'wait', t: 'DELAY', a: '10' }, { id: 'n6', k: 'do', t: 'RESUME', a: '' },
    ],
    edges: [['n1', 'n2'], ['n2', 'n3', 'yes'], ['n2', 'n5', 'no'], ['n5', 'n6'], ['n3', 'missing'], ['n3', 'n3']],
    pc: { n1: { x: 40, y: 80 } }, extra: 1,
  }],
};

test('.glowflow: битые рёбра отбрасываются, уровень и src считаются, лишнее сохраняется', () => {
  const g = normalizeFlow(doc).graphs[0];
  assert.equal(g.edges.length, 4);
  assert.equal(g.min, 2);
  assert.equal(g.src, 'pc');
  assert.equal(g.extra, 1);
  assert.deepEqual(problems(g), []);
  const ph = flowForPhone(doc);
  assert.equal(ph.rules, undefined, 'правила телефона ПК не отправляет');
});

test('незнакомый узел: уровень выше, схема с замечанием', () => {
  const g = normalizeFlow({ graphs: [{ nodes: [{ id: 'a', k: 'when', t: 'NFC' }] }] }).graphs[0];
  assert.ok(g.min > 2);
  assert.ok(problems(g).some((p) => p.includes('Незнакомый')));
});

test('пробный прогон идёт по «да» или «нет» и не зацикливается', () => {
  const g = normalizeFlow(doc).graphs[0];
  assert.deepEqual(simulate(g, 'n1', () => true), ['n1', 'n2', 'n3']);
  assert.deepEqual(simulate(g, 'n1', () => false), ['n1', 'n2', 'n5', 'n6']);
  g.edges.push(['n6', 'n2']);
  assert.ok(simulate(g, 'n1', () => false).length <= g.nodes.length);
  autoLayout(g);
  assert.ok(g.nodes.every((n) => Number.isFinite(g.pc[n.id].x)));
  assert.equal(g.pc.n1.x, 40, 'заданные координаты не трогаем');
});
