// Данные пользователя пишутся правками (2.2.1): правки обязаны давать ровно то же, что запись целиком.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MetaSaver, Tracker, digest, digestDiff } from '../../src/js/store.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
/** То же, что store.rs. Rust проверяет себя сам на этих же правках (fixtures/store.json). */
function apply(o, p) {
  for (const k of p.drop || []) delete o[k];
  Object.assign(o, p.all);
  for (const [k, l] of Object.entries(p.del || {})) for (const x of l) delete (o[k] ||= {})[x];
  for (const [k, m] of Object.entries(p.set || {})) Object.assign(o[k] ||= {}, m);
  for (const [k, l] of Object.entries(p.cut || {})) o[k] = o[k].filter((x) => !l.includes(x));
  for (const [k, l] of Object.entries(p.push || {})) { o[k] = [...(o[k] || []), ...l]; const n = (p.keep || {})[k]; if (n !== undefined) o[k] = o[k].slice(Math.max(0, o[k].length - n)); }
  return o;
}
function random(seed) { let s = seed; return (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return Math.floor((s / 4294967296) * n); }; }
const P = (i) => `D:\\Музыка\\Ёлка "${i}"\\0${i} — 夜.flac`;

/** Случайная жизнь: оценки, лайки, прослушивания, переезды файлов, синхронизация, плейлисты. Возвращает затронутые пути или null. */
function live(m, R, now) {
  const p = P(R(40)), q = P(R(40));
  switch (R(14)) {
    case 0: m.ratings[p] = 1 + R(5); return [p];
    case 1: delete m.ratings[p]; return [p];
    case 2: case 3: m.plays[p] = (m.plays[p] || 0) + 1; m.last[p] = now; m.history.push({ p, t: now }); if (m.history.length > 30) m.history.splice(0, m.history.length - 30); m.listenSec += 0.25; return [p];
    case 4: if (!m.favorites.includes(p)) m.favorites.push(p); return [p];
    case 5: m.favorites = m.favorites.filter((x) => x !== p); return [p];
    case 6: m.playlists.push({ id: `p${now}`, name: 'Ночь', tracks: [p, q] }); return null;
    case 7: if (m.playlists.length) m.playlists[R(m.playlists.length)].tracks.push(q); return null;
    case 8: // файл переехал (applyRelinks)
      for (const k of ['ratings', 'plays', 'last', 'known']) if (m[k][p] !== undefined && p !== q) { m[k][q] = m[k][p]; delete m[k][p]; }
      for (const h of m.history) if (h.p === p) h.p = q;
      m.favorites = [...new Set(m.favorites.map((x) => (x === p ? q : x)))];
      return null;
    case 9: m.history.push({ p, t: now - 500 }, { p: q, t: now - 900 }); m.history.sort((a, b) => a.t - b.t); return null; // синхронизация
    case 10: if (R(4) === 0) m.history = []; return null;
    case 11: m.known[p] = { title: `Песня\n${now}`, artist: 'Кино', duration: 200 }; return [p];
    case 12: if (m.motion) delete m.motion; else m.motion = { [p]: { v: 1 } }; return null;
    default: m.lyrics = m.lyrics || {}; if (m.lyrics[p]) delete m.lyrics[p]; else m.lyrics[p] = '[00:01.00]строка\r\nещё "одна"'; return R(2) ? [p] : null;
  }
}
const START = { favorites: [P(1), P(2)], ratings: { [P(1)]: 5, [P(3)]: 2 }, plays: { [P(1)]: 7 }, last: { [P(1)]: 100 }, history: [{ p: P(1), t: 100 }], playlists: [], known: {}, listenSec: 0 };

test('хранилище: 60 случайных жизней по 200 правок — правки равны записи целиком', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const R = random(seed), m = clone(START), tr = new Tracker(m);
    let disk = clone(m);
    for (let i = 0; i < 200; i++) {
      let paths = [];
      for (let k = 1 + R(3); k > 0; k--) { const t = live(m, R, 1000 + i * 10 + k); paths = paths && t ? [...paths, ...t] : null; }
      const patch = tr.diff(m, paths);
      if (patch) disk = apply(disk, JSON.parse(JSON.stringify(patch)));
      assert.deepEqual(disk, clone(m), `жизнь ${seed}, шаг ${i}`);
      assert.deepEqual(digestDiff(digest(m), digest(disk)), []);
      assert.equal(tr.diff(m), null, 'повтор без изменений');
    }
  }
});

test('хранилище: образец для Rust-проверки свежий', () => {
  const R = random(77), m = clone(START), tr = new Tracker(m), steps = [];
  for (let i = 0; steps.length < 35; i++) { const t = live(m, R, 5000 + i * 10), patch = tr.diff(m, t); if (patch) steps.push(clone({ patch, meta: m })); }
  const file = new URL('./fixtures/store.json', import.meta.url), text = JSON.stringify({ start: START, steps });
  if (process.env.GLOW_WRITE) fs.writeFileSync(file, text);
  assert.equal(fs.readFileSync(file, 'utf8').trim(), text, 'обнови: GLOW_WRITE=1 npm test');
});

test('хранилище: одна оценка — короткая правка, даже если песен тысячи', () => {
  const m = clone(START);
  for (let i = 0; i < 20000; i++) { m.plays[`p${i}`] = i; m.ratings[`p${i}`] = 3; }
  const tr = new Tracker(m);
  m.ratings.p7 = 5;
  assert.deepEqual(tr.diff(m, ['p7']), { set: { ratings: { p7: 5 } } });
});

const core = (over = {}) => {
  const c = { disk: clone(START), log: [] };
  c.send = async (cmd, a) => {
    c.log.push(cmd);
    if (over[cmd]) return over[cmd](c, a);
    if (cmd === 'store_patch') c.disk = apply(c.disk, JSON.parse(a.patch));
    else if (cmd === 'store_write') c.disk = JSON.parse(a.content);
    else return digest(c.disk);
    return null;
  };
  return c;
};
const settle = () => new Promise((r) => setTimeout(r, 5));

test('хранилище: правка не записалась — данные уходят целиком', async () => {
  const c = core({ store_patch: () => { throw new Error('диск полон'); } }), m = clone(START), s = new MetaSaver(m, c.send);
  m.ratings.x = 4; s.save(['x']);
  await settle();
  assert.deepEqual(c.disk, m);
  m.ratings.x = 5; s.save(['x']);
  await settle();
  assert.equal(c.disk.ratings.x, 5);
  assert.equal(c.log.at(-1), 'store_write');
});

test('хранилище: файл разошёлся с экраном — это замечено и исправлено', async () => {
  const c = core({ store_patch: () => null }), m = clone(START), s = new MetaSaver(m, c.send);
  m.ratings.x = 4; s.save(['x']);
  await settle();
  assert.deepEqual(c.disk, m);
  assert.equal(s.journal, false);
});

test('хранилище: без журнала пишем целиком, после остановки не пишем', async () => {
  const c = core(), m = clone(START), s = new MetaSaver(m, c.send, { journal: false });
  m.ratings.x = 4; s.save(['x']);
  await settle();
  assert.deepEqual(c.log, ['store_write']);
  s.stop = true; m.ratings.x = 1; s.save();
  await settle();
  assert.equal(c.disk.ratings.x, 4);
});
