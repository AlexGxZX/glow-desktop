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

// ---------- 2.2: понимание настроения ----------
const EAR = (o) => ['angry', 'sad', 'joy', 'tender', 'dark', 'calm', 'energy', 'scream'].map((k) => Math.round((o[k] ?? 0.5) * 255));
const run = (song, map = null, secs = 12, level = 0.8, t0 = 60) => { const s = new Soul().set(song, map); for (let t = 0; t < secs; t += 0.05) s.step({ t: t0 + t, dt: 0.05, level, play: 1 }); return s; };
const loudMap = { en: Array(400).fill(230), hr: Array(400).fill(205), sections: [], drops: [] };

test('фонк злой, а не грустный — и со «Слухом», и без него', () => {
  const a = run(songSoul({ title: 'Demon pump', genre: 'Phonk', key: 'Cm', bpm: 130 }), loudMap);
  assert.ok(a.out.angry > 0.45 && a.out.sad < 0.2, JSON.stringify(a.out));
  assert.match(a.words(), /злость|ярость/);
  const e = EAR({ angry: 0.82, sad: 0.15, joy: 0.35, dark: 0.7, energy: 0.8, calm: 0.2, scream: 0.6 });
  const b = run(songSoul({ title: 'x', key: 'Cm', ear: { all: [...e, ...Array(14).fill(128)], line: { step: 5, n: 8, v: [].concat(...Array(40).fill(e)) } } }), loudMap);
  assert.ok(b.out.angry > 0.5 && b.out.sad < 0.15, JSON.stringify(b.out));
});
test('подпись настроения не бывает пустой', () => {
  for (const level of [0.1, 0.5, 0.95]) assert.ok(run(songSoul({ title: 'x' }), null, 6, level).words().length > 3);
});
test('спокойный минор грустит, громкий — нет', () => {
  const q = { en: Array(400).fill(60), hr: Array(400).fill(90) }, x = songSoul({ title: 'x', key: 'Am', bpm: 72 });
  assert.ok(run(x, q, 12, 0.3).out.sad > run(x, loudMap).out.sad + 0.12);
});
test('слух слышит, где песня сорвалась в крик', () => {
  const calm = EAR({ angry: 0.45, sad: 0.7, energy: 0.4, calm: 0.6, scream: 0.3 }), wild = EAR({ angry: 0.9, sad: 0.2, energy: 0.9, calm: 0.1, scream: 0.92 });
  const song = songSoul({ title: 'x', ear: { all: null, line: { step: 5, n: 8, v: [].concat(...Array(20).fill(calm), ...Array(20).fill(wild)) } } });
  assert.ok(run(song, null, 8, 0.8, 30).out.rage < 0.15);
  assert.ok(run(song, null, 8, 0.8, 140).out.rage > 0.6);
});
test('строка понимается целиком: эмоции важнее отдельных слов', () => {
  const lines = [{ t: 60, end: 64, text: 'Не плачь, всё будет хорошо' }], emo = new Map([['Не плачь, всё будет хорошо', [0.8, 0.1, 0, 0.3, 0]]]);
  const a = run(songSoul({ title: 'x', lines }), null, 2), b = run(songSoul({ title: 'x', lines, ear: { all: null, line: null, emo } }), null, 2);
  assert.ok(b.out.joy > a.out.joy && b.out.sad < a.out.sad, JSON.stringify([a.out, b.out]));
});
test('под злую песню не выпадают нежные картины', () => {
  let x = 5; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647, plan = new ScenePlan(MILK, rnd), seen = {};
  const st = { rage: 0.3, sad: 0.05, angry: 0.8, tender: 0, joy: 0.1, dark: 0.5, energy: 0.8, hit: 0, themes: {} };
  for (let i = 0; i < 60; i++) { const id = plan.pick(st); plan.go(id, 0); seen[id] = (seen[id] || 0) + 1; }
  assert.ok(!['heart', 'jelly', 'aurora', 'snow'].some((k) => seen[k]), JSON.stringify(seen));
  assert.ok(Object.keys(seen).length >= 5, JSON.stringify(seen));
});
