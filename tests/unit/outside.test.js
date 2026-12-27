// 2.4: за окном — картины, строка песни, коды обмена, свои ударения.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PICS, drift, lineAt, mmss, picOf, placeNow } from '../../src/js/outkit.js';
import { packCode, readCode } from '../../src/js/share.js';
import { LINES, hostLine, soften, stresses } from '../../src/js/radiotext.js';

test('картина: своя сцена стиля или цвета обложки', () => {
  assert.equal(picOf('auto', 'tide'), 'tide');
  assert.equal(picOf('auto', 'aura'), 'flow');
  assert.equal(picOf('auto', 'u123', 'orbit'), 'orbit');
  assert.equal(picOf('auto', 'aura', 'milk'), 'milk');
  assert.equal(picOf('milk', 'tide'), 'milk');
  assert.equal(picOf('нет такой', 'tide'), 'flow');
  assert.ok(!Object.keys(PICS).includes('constructor'));
});

test('место песни досчитывается и не убегает за конец', () => {
  const d = { path: 'a', t: 10, playing: true, rate: 2, dur: 20, age: 500 };
  assert.equal(placeNow(d, 1000, 2000), 13);
  assert.equal(placeNow(d, 0, 60000), 20);
  assert.equal(placeNow({ ...d, playing: false }, 0, 60000), 10);
  assert.equal(placeNow(null, 0, 1), 0);
});

test('строка песни: не висит весь проигрыш', () => {
  const l = [{ t: 5, end: 8, text: 'раз' }, { t: 9, end: 10, text: 'два' }];
  assert.deepEqual([1, 5, 9, 13, 20].map((t) => lineAt(l, t)), ['', 'раз', 'два', 'два', '']);
  assert.equal(lineAt([{ t: -1, end: 0, text: 'без времени' }], 5), '');
  for (let t = 0; t < 5000; t += 7) assert.ok(drift(t).every((x) => Math.abs(x) < 0.03));
  assert.equal(mmss(3723), '1:02:03');
});

test('код обмена: туда и обратно, внутри сообщения и по строкам', async () => {
  const items = JSON.parse(fs.readFileSync(new URL('../../src/data/catalog.json', import.meta.url))).items;
  for (const x of items) {
    const code = await packCode(x);
    assert.match(code, /^glow1:[\w-]+\.$/);
    assert.ok(code.length < 4000, x.id);
    assert.deepEqual((await readCode(`Смотри: ${code.replace(/(.{61})/g, '$1\n')}\nкак тебе?`)).data, x.data);
    assert.equal((await readCode(code.slice(0, -1))).name, x.name); // точку мог съесть мессенджер
  }
  assert.equal(await readCode('просто текст'), null);
  await assert.rejects(readCode('glow1:abcdef.'));
  await assert.rejects(readCode((await packCode(items[0])).slice(0, 90)));
});

test('код обмена: бомба из нулей не разворачивается', async () => {
  const code = await packCode({ kind: 'style', name: 'x', data: '0'.repeat(13e6) });
  assert.ok(code.length < 40000);
  await assert.rejects(readCode(code));
});

test('свои ударения ведущего', () => {
  assert.equal(stresses('Играет Земфира, а не Земфирами', 'Земф+ира'), 'Играет Земф+ира, а не Земфирами');
  assert.equal(stresses('замок, ЗАМОК', 'зам+ок; $&+а'), 'зам+ок, зам+ок');
  assert.equal(stresses('C++ (live)', 'C++, +'), 'C++ (live)');
  assert.equal(stresses('ничего', ''), 'ничего');
});

test('спокойная манера: без шуток, восклицаний и спешки', () => {
  const r = soften({ text: 'Мы — нет! Ура…', say: 'Спят… Мы, нет! Файл пылится… обижается. Ура…', pace: 1.12, line: 'x' });
  assert.equal(r.say, 'Спят. Мы, нет. Файл пылится, обижается. Ура.');
  assert.equal(r.text, 'Мы — нет! Ура…');
  assert.ok(r.pace <= 1);
  for (let i = 0; i < 400; i++) assert.ok(!LINES.ru.joke.includes(hostLine('now', { t: 'А', a: 'Б', hour: 14, calm: true, rnd: () => (i + 0.5) / 400 }).line));
});
