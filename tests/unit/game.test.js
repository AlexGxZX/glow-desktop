import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comboFromEvent, comboLabel, hotkeyMap, hotkeyClashes, HOTKEY_DEFAULTS } from '../../src/js/pure.js';

const ev = (code, m = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });

test('игровой режим: сочетание из нажатия', () => {
  assert.equal(comboFromEvent(ev('KeyL', { ctrlKey: true, altKey: true })), 'Ctrl+Alt+KeyL');
  assert.equal(comboFromEvent(ev('ArrowRight', { shiftKey: true, metaKey: true })), 'Shift+Super+ArrowRight');
  assert.equal(comboFromEvent(ev('F9')), 'F9');
  assert.equal(comboFromEvent(ev('Numpad5')), 'Numpad5');
  assert.equal(comboFromEvent(ev('KeyW')), null, 'одна буква без модификатора сломала бы игру');
  assert.equal(comboFromEvent(ev('ControlLeft', { ctrlKey: true })), null);
  assert.equal(comboFromEvent(ev('IntlBackslash', { ctrlKey: true })), null);
});

test('игровой режим: подписи и карта клавиш', () => {
  assert.equal(comboLabel('Ctrl+Alt+KeyL'), 'Ctrl+Alt+L');
  assert.equal(comboLabel('Ctrl+Alt+ArrowRight'), 'Ctrl+Alt+→');
  assert.equal(comboLabel('Numpad5'), 'Num 5');
  assert.equal(comboLabel('Super+Digit1'), 'Win+1');
  const m = hotkeyMap({ play: 'F9', like: '', junk: 'F1' });
  assert.equal(m.play, 'F9');
  assert.equal(m.like, '');
  assert.equal(m.next, HOTKEY_DEFAULTS.next);
  assert.ok(!('junk' in m));
  assert.deepEqual([...hotkeyClashes({ ...m, show: 'F9' })].sort(), ['play', 'show']);
  assert.equal(hotkeyClashes(hotkeyMap({})).size, 0);
});
