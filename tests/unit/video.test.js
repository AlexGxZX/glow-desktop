// Видео (1.26): выбор звуковой дорожки и субтитров по запомненному языку, поиск субтитра по времени.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueAt, findClip, langKey, mergeCues, pickAudio, pickSub, setlistCue } from '../../src/js/pure.js';
import { needUpscale } from '../../src/js/vupscale.js';

test('коды языков сводятся к двум буквам', () => {
  assert.equal(langKey('rus'), 'ru');
  assert.equal(langKey('ru-RU'), 'ru');
  assert.equal(langKey('ENG'), 'en');
  assert.equal(langKey('ger'), 'de');
  assert.equal(langKey(''), '');
});

test('звуковая дорожка: запомненный язык, иначе по умолчанию, иначе первая', () => {
  const a = [{ id: 1, lang: 'eng' }, { id: 2, lang: 'rus', default: true }, { id: 3, lang: 'jpn' }];
  assert.equal(pickAudio(a, 'ja').id, 3);
  assert.equal(pickAudio(a, 'fr').id, 2);
  assert.equal(pickAudio(a, '').id, 2);
  assert.equal(pickAudio([{ id: 7, lang: '' }], 'ru').id, 7);
  assert.equal(pickAudio([], 'ru'), null);
});

test('субтитры: выключены, по языку (не «только надписи»), по умолчанию', () => {
  const s = [{ src: 'a', lang: 'rus', forced: true }, { src: 'b', lang: 'rus' }, { src: 'c', lang: 'eng', default: true }];
  assert.equal(pickSub(s, 'off'), null);
  assert.equal(pickSub(s, 'ru').src, 'b');
  assert.equal(pickSub(s, 'en').src, 'c');
  assert.equal(pickSub(s, 'de'), null);
  assert.equal(pickSub(s, '').src, 'c');
  assert.equal(pickSub([{ src: 'f', lang: 'rus', forced: true }], 'ru').src, 'f');
});

test('субтитр на момент времени, в том числе наложенные', () => {
  const c = [{ s: 1, e: 3, text: 'раз' }, { s: 2, e: 4, text: 'два' }, { s: 5, e: 6, text: 'три' }];
  assert.equal(cueAt(c, 0.5), '');
  assert.equal(cueAt(c, 1.5), 'раз');
  assert.equal(cueAt(c, 2.5), 'раз\nдва');
  assert.equal(cueAt(c, 4.5), '');
  assert.equal(cueAt(c, 5.2), 'три');
  assert.equal(cueAt([], 1), '');
});

test('клип к треку: исполнитель и название в имени видео (1.27)', () => {
  const list = [{ name: 'Muse - Uprising (Official Video)', path: 'a' }, { name: 'Uprising live', path: 'b' }, { name: 'Кино — Группа крови [клип]', path: 'c' }];
  assert.equal(findClip({ title: 'Uprising', artist: 'Muse' }, list).path, 'a');
  assert.equal(findClip({ title: 'Группа крови', artist: 'Кино' }, list).path, 'c');
  assert.equal(findClip({ title: 'Up', artist: 'Muse' }, list), null);
  assert.equal(findClip({ title: 'Uprising', artist: '' }, [{ name: 'Uprising', path: 'd' }]).path, 'd');
});

test('сетлист концерта по главам → CUE (1.27)', () => {
  const cue = setlistCue({ name: 'Muse - Live at Rome', path: 'D:\\Video\\rome.mkv' }, [{ t: 12, title: 'Intro' }, { t: 95.5, title: 'Uprising "live"' }]);
  assert.match(cue, /^PERFORMER "Muse"\r\nTITLE "Live at Rome"\r\nFILE "rome.mkv" WAVE/);
  assert.match(cue, /TRACK 01 AUDIO\r\n {4}TITLE "Intro"[\s\S]*INDEX 01 00:00:00/);
  assert.match(cue, /TITLE "Uprising 'live'"[\s\S]*INDEX 01 01:35:38/);
});

test('автосубтитры: новые фразы заменяют старые в своём отрезке (1.28)', () => {
  const old = [{ s: 1, e: 2, text: 'a' }, { s: 31, e: 32, text: 'b' }, { s: 61, e: 62, text: 'c' }];
  const m = mergeCues(old, [{ s: 33, e: 35, text: 'B' }, { s: 40, e: 40, text: 'пусто' }], 30, 60);
  assert.deepEqual(m.map((c) => c.text), ['a', 'B', 'c']);
  assert.equal(cueAt(m, 34), 'B');
});

test('улучшение картинки включается, только когда кадр меньше экрана (1.28)', () => {
  assert.equal(needUpscale(640, 360, 1920, 1080), true);
  assert.equal(needUpscale(1920, 1080, 1920, 1080), false);
  assert.equal(needUpscale(1920, 1080, 1280, 720), false);
  assert.equal(needUpscale(0, 0, 1920, 1080), false);
});
