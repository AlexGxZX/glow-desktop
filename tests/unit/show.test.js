// 2.1: слух по инструментам, чувства и смысл песни, файл клипа, столбцы.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INST, Instruments, analyseAt } from '../../src/js/instr.js';
import { ScenePlan, Soul, songSoul, themesOf, usualHarsh } from '../../src/js/soul.js';
import { MILK, MILK_IDS } from '../../src/js/milkglsl.js';
import { mp4 } from '../../src/js/mp4.js';

const RATE = 48000;
/** Прослушать придуманный звук: f(t) — отсчёт; возвращает наибольшие значения по инструментам. */
function hear(f, secs = 2) {
  const n = secs * RATE, L = Float32Array.from({ length: n }, (_, i) => f(i / RATE)), ins = new Instruments(), top = Object.fromEntries(INST.map((k) => [k, 0]));
  for (let t = 0.05; t < secs; t += 1 / 60) { const a = analyseAt(L, L, t * RATE, RATE), o = ins.step(a.db, RATE, 1 / 60, a.cen); if (t > 0.4) for (const k of INST) top[k] = Math.max(top[k], o[k]); }
  return top;
}
test('бочка зажигает бочку, а не тарелки', () => {
  const t = hear((x) => { const p = x % 0.5; return Math.sin(2 * Math.PI * 55 * p) * Math.exp(-p * 18) * 0.8; });
  assert.ok(t.kick > 0.4 && t.kick > t.hat * 2 && t.kick > t.voice, JSON.stringify(t));
});
test('в тишине прожекторы гаснут', () => {
  const t = hear(() => 0);
  for (const k of INST) assert.ok(t[k] < 0.05, `${k} ${t[k]}`);
});

test('смысл песни: образы находятся по словам целиком', () => {
  assert.ok(themesOf('Ночь, дождь стучит по крыше').night && themesOf('Ночь, дождь стучит по крыше').rain);
  assert.ok(!themesOf('Адрес и радио').death, '«ад» нашёлся внутри слова');
  assert.ok(themesOf('Still Dead').death);
  const s = songSoul({ title: 'Still Dead', key: 'Am', bpm: 140 });
  assert.ok(s, 'нет чувств');
});
test('обычная резкость песни — по всей карте', () => {
  assert.ok(Math.abs(usualHarsh({ hr: Array(100).fill(120).concat(Array(20).fill(230)) }) - usualHarsh({ hr: Array(100).fill(120) })) < 0.5);
});
test('у каждой сцены есть имя и настроение, выключенная не показывается', () => {
  for (const id of MILK_IDS) assert.ok(MILK[id].name && /^(calm|mid|loud|rage)$/.test(MILK[id].mood), id);
  let x = 1; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const plan = new ScenePlan(MILK, rnd); plan.off = MILK_IDS.filter((k) => k !== 'smoke' && k !== MILK_IDS[1]);
  const s = new Soul().set(songSoul({ title: 'x' }), null), seen = new Set();
  for (let t = 0; t < 200; t += 0.1) { const go = plan.step(t, 0.1, { ...s.out }, null); if (go) seen.add(go.id); }
  assert.ok(seen.size && [...seen].every((k) => !plan.off.includes(k)), [...seen].join());
});

/** Разобрать коробки MP4 верхнего уровня. */
const boxes = (b, a = 0, e = b.length) => { const o = []; const d = new DataView(b.buffer, b.byteOffset); while (a < e) { const n = d.getUint32(a), t = String.fromCharCode(...b.subarray(a + 4, a + 8)); o.push([t, a + 8, a + n]); a += n; } return o; };
test('MP4: коробки сходятся, кадры лежат там, куда показывают адреса', () => {
  const v = Array.from({ length: 5 }, (_, i) => ({ data: new Uint8Array(100 + i).fill(i + 1), ts: i * 33333, dur: 3000, key: i === 0 }));
  const a = Array.from({ length: 8 }, (_, i) => ({ data: new Uint8Array(20).fill(100 + i), ts: i * 21333, dur: 1024, key: true }));
  const parts = mp4([{ kind: 'video', w: 1080, h: 1920, scale: 90000, samples: v, config: new Uint8Array([1, 100, 0, 42]) }, { kind: 'audio', codec: 'aac', ch: 2, rate: 48000, scale: 48000, bitrate: 192000, samples: a, config: new Uint8Array([0x11, 0x90]) }], 'Проба');
  const n = parts.reduce((s, x) => s + x.length, 0), f = new Uint8Array(n); let p = 0; for (const x of parts) { f.set(x, p); p += x.length; }
  const top = boxes(f);
  assert.deepEqual(top.map((x) => x[0]), ['ftyp', 'moov', 'mdat']);
  assert.equal(top.at(-1)[2], n);
  const d = new DataView(f.buffer), find = (path, a, e) => { for (const [t, x, y] of boxes(f, a, e)) if (t === path[0]) return path.length > 1 ? find(path.slice(1), x, y) : [x, y]; return null; };
  const traks = boxes(f, top[1][1], top[1][2]).filter((x) => x[0] === 'trak');
  assert.equal(traks.length, 2);
  traks.forEach(([, x, y], i) => {
    const stbl = find(['mdia', 'minf', 'stbl'], x, y), co = find(['stco'], ...stbl);
    assert.equal(f[d.getUint32(co[0] + 8)], i ? 100 : 1);
  });
});
