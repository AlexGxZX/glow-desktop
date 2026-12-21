import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildM3u, parseM3u, matchM3u, joinPath, findDuplicates, qualityScore, computeWrapped, historyYears, firstArtist, normTitle } from '../../src/js/pure.js';

const T = (path, title, artist, extra = {}) => ({ path, title, artist, album: '', duration: 200, ...extra });

test('m3u: сборка и обратный разбор', () => {
  const text = buildM3u([T('C:\\Music\\a.flac', 'Свет', 'Mira'), T('C:\\Music\\b.mp3', 'Ночь', '')]);
  assert.ok(text.startsWith('#EXTM3U'));
  const e = parseM3u(text);
  assert.equal(e.length, 2);
  assert.deepEqual(e[0], { path: 'C:\\Music\\a.flac', title: 'Свет', artist: 'Mira', duration: 200 });
  assert.equal(e[1].artist, '');
  assert.equal(e[1].title, 'Ночь');
});

test('m3u: относительные пути, file://, ссылки и BOM', () => {
  const e = parseM3u('\uFEFF#EXTM3U\n..\\Rock\\x.mp3\nsub/y.flac\nfile:///D:/Music/z%20z.mp3\nhttp://radio.example/stream\n', 'C:\\Music\\Lists');
  assert.deepEqual(e.map((x) => x.path), ['C:\\Music\\Rock\\x.mp3', 'C:\\Music\\Lists\\sub\\y.flac', 'D:\\Music\\z z.mp3']);
  assert.equal(joinPath('C:\\A\\B', '..\\..\\..\\c.mp3'), 'C:\\c.mp3');
});

test('m3u: сопоставление с медиатекой', () => {
  const lib = [T('C:\\Music\\A\\one.flac', 'One', 'Artist'), T('C:\\Music\\B\\two.mp3', 'Two (Remastered 2011)', 'Band feat. X', { duration: 180 })];
  const { found, missing } = matchM3u([
    { path: 'c:/music/a/ONE.flac', title: '', artist: '', duration: 0 }, // регистр и слеши
    { path: 'E:\\old\\two.mp3', title: '', artist: '', duration: 0 }, // по имени файла
    { path: 'E:\\x.mp3', title: 'Two', artist: 'Band', duration: 181 }, // по тегам
    { path: 'E:\\nope.mp3', title: 'Nope', artist: 'Nobody', duration: 100 },
  ], lib);
  assert.deepEqual(found.map((t) => t.title), ['One', 'Two (Remastered 2011)', 'Two (Remastered 2011)']);
  assert.equal(missing.length, 1);
});

test('нормализация имён для сравнения', () => {
  assert.equal(firstArtist('VELIAL SQUAD/Meep'), 'velial squad');
  assert.equal(firstArtist('Kairo feat. Nova'), 'kairo');
  assert.equal(normTitle('Ёлка (Remastered 2019)'), 'елка');
});

test('дубликаты: группы, качество, разные версии не склеиваются', () => {
  const lib = [
    T('a.mp3', 'Song', 'Band', { format: 'mp3', bitrate: 320, duration: 200 }),
    T('a.flac', 'Song', 'Band', { format: 'flac', bit_depth: 16, sample_rate: 44100, duration: 201 }),
    T('a128.mp3', 'song', 'band, guest', { format: 'mp3', bitrate: 128, duration: 199 }),
    T('live.mp3', 'Song', 'Band', { format: 'mp3', bitrate: 320, duration: 320 }), // другая версия
    T('other.mp3', 'Other', 'Band'),
  ];
  const g = findDuplicates(lib);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map((t) => t.path), ['a.flac', 'a.mp3', 'a128.mp3']);
  assert.ok(qualityScore(lib[1]) > qualityScore(lib[0]));
});

test('итоги года', () => {
  const byPath = new Map([
    ['a', T('a', 'A', 'X', { duration: 180, album: 'Al', genre: 'Rock' })],
    ['b', T('b', 'B', 'Y', { duration: 240, genre: 'Pop' })],
  ]);
  const at = (y, m, d, h = 12) => Math.floor(new Date(y, m, d, h).getTime() / 1000);
  const history = [
    { p: 'b', t: at(2025, 5, 1) },
    { p: 'a', t: at(2026, 0, 1, 9) }, { p: 'a', t: at(2026, 0, 2, 9) }, { p: 'a', t: at(2026, 0, 3, 21) },
    { p: 'b', t: at(2026, 2, 10, 21) }, { p: 'gone', t: at(2026, 2, 11, 21) },
  ];
  assert.deepEqual(historyYears(history), [2026, 2025]);
  const w = computeWrapped(history, byPath, 2026);
  assert.equal(w.plays, 5);
  assert.equal(w.minutes, 13); // 3×3 мин + 4 мин, у удалённого трека длительность неизвестна
  assert.equal(w.topTracks[0][0], 'a');
  assert.equal(w.topArtists[0][0], 'X');
  assert.equal(w.topGenre[0], 'Rock');
  assert.equal(w.streak, 3);
  assert.equal(w.days, 5);
  assert.equal(w.peakHour, 21);
  assert.equal(w.discovery[0], 'X'); // Y слушали ещё в 2025-м
  assert.equal(w.topAlbums[0].album, 'Al');
});

// ---------- 1.34: темп и тональность, умный микс, «Открытия» ----------
import { camelot, discoverPicks, keyCompat, normKey, smartOrder, tempoCompat } from '../../src/js/pure.js';

test('тональность из тегов и Camelot (1.34)', () => {
  assert.equal(normKey('A minor'), 'Am');
  assert.equal(normKey('8A'), 'Am');
  assert.equal(normKey('Ebmaj'), 'Eb');
  assert.equal(normKey('Dbm'), 'C#m');
  assert.equal(normKey('мусор'), '');
  assert.equal(camelot('Am'), '8A');
  assert.equal(camelot('C'), '8B');
  assert.equal(camelot('E'), '12B');
  assert.equal(keyCompat('Am', 'C'), 0.85); // параллельные
  assert.equal(keyCompat('Am', 'Em'), 0.85); // соседи по кругу
  assert.ok(keyCompat('Am', 'F#') < 0.2);
  assert.equal(tempoCompat(128, 64), 1); // двойной темп сводится
  assert.ok(tempoCompat(128, 126) > 0.9 && tempoCompat(128, 100) < 0.1);
});

test('умный микс: следующий трек ближе по темпу и тональности (1.34)', () => {
  const info = { a: { b: 120, k: 'Am' }, b: { b: 90, k: 'F#' }, c: { b: 121, k: 'Em' }, d: { b: 140, k: 'Bb' } };
  let n = 0;
  const rand = () => ((n = (n * 9301 + 49297) % 233280) / 233280) * 0.01; // почти всегда лучший
  const order = smartOrder('a', ['b', 'c', 'd'], (p) => info[p], () => 0);
  assert.equal(order[0], 'c');
  assert.equal(smartOrder('a', ['b', 'c', 'd'], (p) => info[p], rand).length, 3);
});

test('«Открытия»: давно не слушанные и новые, не больше 2 треков исполнителя (1.34)', () => {
  const now = 1_800_000_000;
  const tracks = [];
  for (let i = 0; i < 10; i++) tracks.push({ path: `/a${i}`, artist: 'A', album: `Al${i}`, added: now - 400 * 86400 });
  tracks.push({ path: '/b', artist: 'B', album: 'X', added: now - 400 * 86400 });
  tracks.push({ path: '/fresh', artist: 'C', album: 'Y', added: now - 86400 });
  tracks.push({ path: '/recent', artist: 'D', album: 'Z', added: now - 400 * 86400 });
  const last = { '/recent': now - 5 * 86400, '/b': now - 200 * 86400 };
  const plays = { '/recent': 3, '/b': 2 };
  const picks = discoverPicks(tracks, { plays, last }, { seed: 7, n: 30, now });
  const paths = picks.map((p) => p.path);
  assert.ok(!paths.includes('/fresh') && !paths.includes('/recent'));
  assert.equal(paths.filter((p) => p.startsWith('/a')).length, 2);
  assert.equal(picks.find((p) => p.path === '/b').why, 'forgot');
  assert.deepEqual(discoverPicks(tracks, { plays, last }, { seed: 7, n: 30, now }), picks); // тот же день — та же подборка
});
