// Glow для ПК — mood.js (1.39): текст с настроением. Грустная строка гаснет и стекает, злая
// трескается, крик занимает весь экран. Настроение — по словам строки и громкости песни в этом
// месте (lineMood в pure.js); работает без интернета.

import { lineMood, mapLevel } from './pure.js';
import { mapNow, onMap } from './songmap.js';
import { S, curTrack, settings } from './state.js';
import { $$ } from './util.js';

const on = () => settings.lyrMood !== false && settings.animations !== false;

export function moodOf(line) {
  if (!on() || !line || !line.text) return '';
  const m = mapNow(), at = (line.t || 0) + Math.min(1.5, Math.max(0, ((line.end || line.t) - line.t) / 2));
  return lineMood(line.text, m ? mapLevel(m, at) : 0.72);
}

/** Обычный текст рядом с обложкой: те же настроения, но тише. */
export function moodLyrics() {
  const t = curTrack(), ly = S.lyrics && S.lyrics.synced && S.lyricsFor === (t && t.path) ? S.lyrics : null;
  if (!ly) return;
  for (const el of $$('#ly .ly')) {
    const m = moodOf(ly.lines[+el.dataset.li]);
    if ((el.dataset.mood || '') !== m) { if (m) el.dataset.mood = m; else delete el.dataset.mood; }
  }
}
export function initMood() { onMap(moodLyrics); }
