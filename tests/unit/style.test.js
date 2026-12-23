import { test } from 'node:test';
import assert from 'node:assert/strict';
import { albumFamily, fullMoonIn, genreFamily, genreStep, GENRES, rareDay, rgBoost } from '../../src/js/pure.js';
import { STYLES, contrast } from '../../src/js/theme.js';
import { CHARS, pictureStyle, readPicture } from '../../src/js/picstyle.js';
import { sanitizeImported } from '../../src/js/editor.js';

const paint = (f) => { const n = 48, d = new Uint8ClampedArray(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([...f(x / n, y / n, x, y), 255], (y * n + x) * 4); return readPicture(d, n, n); };
const PICS = {
  sunset: paint((x, y) => [255 - 60 * y, 120 - 80 * y + 30 * x, 60 + 90 * y]),
  neon: paint((x, y, i, j) => ((i * 7 + j * 13) % 61 === 0 ? [255, 60, 180] : [10, 8, 30])),
  bw: paint((x, y, i) => ((i >> 3) % 2 ? [230, 230, 230] : [20, 20, 20])),
  paper: paint((x, y, i) => [225 - (i % 9), 214 - (i % 9), 190 - (i % 9)]),
  white: paint(() => [255, 255, 255]), black: paint(() => [0, 0, 0]),
  yellow: paint((x) => (x > 0.7 ? [255, 230, 0] : [250, 250, 245])),
};

test('стиль из картинки: текст читается на любой картинке, в любом тоне и характере', () => {
  for (const [name, p] of Object.entries(PICS)) for (const light of [undefined, true, false]) for (const char of [undefined, ...Object.keys(CHARS)]) {
    const s = pictureStyle(p, { light, char }), t = s.layers.theme, id = `${name} ${light} ${char}`;
    assert.ok(contrast(t.text, t.bg) >= 12, `${id}: текст`);
    assert.ok(contrast(t.muted, t.bg) >= 4.5, `${id}: второй текст ${contrast(t.muted, t.bg)}`);
    assert.ok(contrast(s.layers.accent.color, t.bg) >= 3, `${id}: акцент`);
    // Стиль проходит проверку файла .glowtheme без потерь: его можно сохранить, отдать другу и открыть в редакторе.
    assert.deepEqual(sanitizeImported({ name, base: 'aura', layers: s.layers, css: s.css }).layers, s.layers, id);
  }
});

test('стиль из картинки: характер угадан', () => {
  const char = (k) => pictureStyle(PICS[k]).char;
  assert.deepEqual([char('sunset'), char('neon'), char('bw'), char('paper')], ['haze', 'night', 'graphic', 'paper']);
  assert.equal(pictureStyle(PICS.neon).light, false);
  assert.equal(pictureStyle(PICS.paper).light, true);
});

test('жанр в теге узнаётся по-русски и по-английски', () => {
  const want = { 'Alternative Rock': 'rock', 'Русский рок': 'rock', 'Post-Punk; Rock': 'punk', 'Hip-Hop/Rap': 'hiphop', 'R&B': 'soul', 'Drum & Bass': 'electronic', Synthwave: 'synthwave', 'Heavy Metal': 'metal', Классика: 'classical', 'Classic Rock': 'rock', 'Trip-Hop': 'ambient', 'K-Pop': 'anime', Джаз: 'jazz', Другое: '', '': '' };
  for (const [tag, id] of Object.entries(want)) assert.equal(genreFamily(tag), id, tag);
  for (const g of GENRES) assert.ok(STYLES[g[2]], `нет стиля ${g[2]}`);
  assert.equal(albumFamily([{ genre: 'Rock' }, { genre: 'Jazz' }, { genre: 'Джаз' }]), 'jazz');
});

test('стиль под жанр: возвращает прежний и уважает ручной выбор', () => {
  let s = { style: 'aura', now: '', home: '' };
  s = genreStep(s, 'premium'); assert.deepEqual(s, { style: 'premium', now: 'premium', home: 'aura' });
  s = genreStep(s, 'studio'); assert.deepEqual(s, { style: 'studio', now: 'studio', home: 'aura' });
  assert.deepEqual(genreStep(s, ''), { style: 'aura', now: '', home: '' });
  // Во время джаза человек сам выбрал бумагу: теперь домом стала она.
  s = genreStep({ ...s, style: 'paper' }, 'noir'); assert.deepEqual(s, { style: 'noir', now: 'noir', home: 'paper' });
  assert.deepEqual(genreStep({ style: 'paper', now: 'noir', home: 'aura' }, ''), { style: 'paper', now: '', home: '' });
  assert.deepEqual(genreStep({ style: 'noir', now: '', home: '' }, 'noir'), { style: 'noir', now: '', home: '' });
});

test('редкие дни приходят в свою дату', () => {
  for (const iso of ['2026-12-24T01:28Z', '2024-01-25T17:54Z', '2025-10-07T03:48Z', '2023-08-31T01:36Z']) assert.ok(Math.abs(fullMoonIn(new Date(iso))) < 0.05, iso);
  assert.equal(rareDay(new Date(2026, 9, 31, 12)), 'bats');
  assert.equal(rareDay(new Date(2026, 10, 13, 12)), 'cat');
  assert.equal(rareDay(new Date(2026, 3, 12, 12)), 'orbit');
  assert.equal(rareDay(new Date(2026, 9, 1, 12)), 'notes');
  assert.equal(rareDay(new Date(2026, 11, 13, 22)), 'stars');
  assert.equal(rareDay(new Date(2026, 5, 10, 12)), '');
  let nights = 0; // за год полнолуние видно около 13 раз по одной-две ночи
  for (let d = 0; d < 365; d++) if (rareDay(new Date(2027, 0, 1 + d, 23)) === 'moon') nights++;
  assert.ok(nights >= 12 && nights <= 26, String(nights));
});

test('уровень выравнивания: поправка к ReplayGain, без лимитера не поднимаем', () => {
  assert.deepEqual([rgBoost('-18'), rgBoost('-14'), rgBoost('-11'), rgBoost(undefined)], [0, 4, 7, 0]);
  assert.equal(rgBoost('-11', { limiter: false }), 0);
});
