import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeLibraries, groupSyncItems, syncKey, fmtSize, pcDataDoc, applyDataDoc } from '../../src/js/pure.js';

const pc = (path, title, artist, duration = 200, extra = {}) => ({ path, title, artist, album: 'A', duration, format: path.split('.').pop().toUpperCase(), size: 100, ...extra });
const ph = (id, name, title, artist, duration = 200) => ({ id, name, title, artist, album: 'A', duration, format: name.split('.').pop().toUpperCase(), size: 100 });

test('синхронизация: один и тот же файл — «на обоих»', () => {
  const m = mergeLibraries([pc('C:\\M\\a.mp3', 'Свет', 'Mira')], [ph('1', 'a.mp3', 'Свет', 'Mira', 201.5)]);
  assert.equal(m.length, 1);
  assert.equal(m[0].where, 'both');
  assert.equal(m[0].phone.id, '1');
});

test('синхронизация: MP3 и FLAC одной песни — разные файлы', () => {
  const m = mergeLibraries([pc('C:\\M\\a.flac', 'Свет', 'Mira')], [ph('1', 'a.mp3', 'Свет', 'Mira')]);
  assert.deepEqual(m.map((x) => x.where).sort(), ['pc', 'phone']);
});

test('синхронизация: длительность больше чем на 2 с — разные треки', () => {
  const m = mergeLibraries([pc('C:\\M\\a.mp3', 'Свет', 'Mira', 200)], [ph('1', 'a.mp3', 'Свет', 'Mira', 260)]);
  assert.equal(m.length, 2);
});

test('синхронизация: регистр, «ё» и «(Remastered)» не мешают', () => {
  assert.equal(syncKey({ format: 'mp3', artist: 'Ёлка', title: 'Прованс (Remastered 2019)' }), syncKey({ format: 'MP3', artist: 'елка', title: 'прованс' }));
});

test('синхронизация: две копии на ПК — пара только у одной', () => {
  const m = mergeLibraries([pc('C:\\M\\a.mp3', 'X', 'Y'), pc('D:\\a.mp3', 'X', 'Y')], [ph('1', 'a.mp3', 'X', 'Y')]);
  assert.deepEqual(m.map((x) => x.where), ['both', 'pc']);
});

test('синхронизация: группировка и размер', () => {
  const m = mergeLibraries([pc('C:\\a.mp3', 'X', 'Y'), pc('C:\\b.flac', 'Z', 'Y')], [ph('1', 'c.mp3', 'Q', 'W')]);
  assert.deepEqual(groupSyncItems(m, 'artist').map((g) => [g.name, g.items.length]), [['Y', 2], ['W', 1]]);
  assert.deepEqual(groupSyncItems(m, 'format').map((g) => g.name), ['MP3', 'FLAC']);
  assert.equal(groupSyncItems(m, 'none')[0].items.length, 3);
  assert.equal(fmtSize(3.4 * 1024 * 1024), '3,4 МБ');
  assert.equal(fmtSize(1536, true), '1.5 KB');
  assert.equal(fmtSize(500), '500 Б');
});

test('синхронизация: без тегов и длительности тот же файл узнаётся по имени и размеру', () => {
  const m = mergeLibraries([pc('C:\\M\\01 Song.mp3', 'Песня', 'Группа', 200, { size: 5000 })], [{ id: '1', name: '01 song.mp3', title: '01 Song', artist: '', duration: 0, size: 5000, format: 'MP3' }]);
  assert.equal(m.length, 1);
  assert.equal(m[0].where, 'both');
});

test('синхронизация: неизвестная длительность не мешает совпадению по тегам', () => {
  const m = mergeLibraries([pc('C:\\M\\a.mp3', 'Свет', 'Mira', 200)], [ph('1', 'b.mp3', 'Свет', 'Mira', 0)]);
  assert.equal(m[0].where, 'both');
});

test('данные: документ ПК без путей, обмен только для треков на обоих', () => {
  const tracks = [pc('C:\\M\\a.mp3', 'Свет', 'Mira'), pc('C:\\M\\b.mp3', 'Тьма', 'Mira')];
  const meta = { ratings: { 'C:\\M\\a.mp3': 4 }, plays: {}, history: [{ p: 'C:\\M\\a.mp3', t: 1000 }], playlists: [{ name: 'Дорога', tracks: ['C:\\M\\a.mp3'] }] };
  const doc = pcDataDoc(tracks, meta, new Set(['C:\\M\\b.mp3']));
  assert.ok(!JSON.stringify(doc).includes('C:'));
  assert.equal(Object.keys(doc.tracks).length, 2);
  // Телефон: тот же «Свет», а «Тьмы» нет.
  const phoneDoc = {
    tracks: { 7: { title: 'Свет', artist: 'Mira', format: 'MP3', duration: 201, name: 'a.mp3', size: 100 }, 8: { title: 'Нет', artist: 'X', format: 'MP3', duration: 100, name: 'z.mp3' } },
    favorites: ['7', '8'], ratings: { 7: 5 }, history: [{ id: '7', t: 1000 }, { id: '7', t: 2000 }, { id: '8', t: 3000 }],
    playlists: [{ name: 'дорога', tracks: ['7', '8'] }, { name: 'Новый', tracks: ['7'] }],
  };
  const favs = new Set();
  const n = applyDataDoc(phoneDoc, tracks, meta, favs);
  assert.equal(n.matched, 1);
  assert.deepEqual([...favs], ['C:\\M\\a.mp3']);
  assert.equal(meta.ratings['C:\\M\\a.mp3'], 5);
  assert.equal(meta.history.length, 2);
  assert.equal(n.newPlaylists, 1);
  assert.equal(meta.playlists.length, 2);
  // Повторный обмен ничего не дублирует.
  const again = applyDataDoc(phoneDoc, tracks, meta, favs);
  assert.equal(again.history + again.favorites + again.newPlaylists + again.playlists, 0);
});
