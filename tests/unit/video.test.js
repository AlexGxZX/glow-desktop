// Видео (1.26): выбор звуковой дорожки и субтитров по запомненному языку, поиск субтитра по времени.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueAt, langKey, pickAudio, pickSub } from '../../src/js/pure.js';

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
