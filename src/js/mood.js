// Glow для ПК — mood.js (1.39): текст с настроением. Грустная строка гаснет и стекает, злая
// трескается, крик занимает весь экран. Настроение — по словам строки и громкости песни в этом
// месте (lineMood в pure.js); работает без интернета.

import { emoOf, onEar } from './ear.js';
import { lineMood, mapLevel } from './pure.js';
import { mapNow, onMap } from './songmap.js';
import { S, curTrack, settings } from './state.js';
import { $$ } from './util.js';

const on = () => settings.lyrMood !== false && settings.animations !== false;

export function moodOf(line) {
  if (!on() || !line || !line.text) return '';
  const m = mapNow(), at = (line.t || 0) + Math.min(1.5, Math.max(0, ((line.end || line.t) - line.t) / 2));
  const en = m ? mapLevel(m, at) : 0.72, w = lineMood(line.text, en), e = emoOf(line.text);
  if (!e || w === 'scream') return w;
  // Слух прочитал фразу целиком; слова решают только там, где он сомневается.
  const v = { joy: Math.max(e[0], e[3] * 0.7), sad: e[1], angry: e[2] * (0.7 + en * 0.4) }, top = Object.keys(v).reduce((a, b) => (v[b] > v[a] ? b : a));
  if (v[top] >= 0.5) return top === 'joy' && w === 'tender' ? 'tender' : top;
  return w === 'tender' || v[w] > 0.25 ? w : '';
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
export function initMood() { onMap(moodLyrics); onEar(moodLyrics); }
