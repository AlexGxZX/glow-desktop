// Разбор текстов в формате LRC: [мм:сс.xx] строка. Поддерживаются несколько меток
// на строке и [offset:±мс]. Текст без меток показывается как обычный.

// Метки слов (расширенный LRC): <мм:сс.xx>слово
const WORD_RE = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>([^<]*)/g;
const stamp = (m, s, f) => parseInt(m, 10) * 60 + parseInt(s, 10) + (f ? parseInt(f, 10) / (f.length === 3 ? 1000 : 100) : 0);

export function parseLrc(text) {
  if (!text || !text.trim()) return null;
  const lines = [];
  let offset = 0;
  const plain = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\s*\]/i);
    if (off) { offset = parseInt(off[1], 10) / 1000; continue; }
    if (/^\[(ar|ti|al|by|au|length|re|ve|#):/i.test(raw)) continue;
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    const body = raw.replace(/\[[^\]]*\]/g, '');
    const content = body.replace(/<[^>]*>/g, '').trim();
    const words = [...body.matchAll(WORD_RE)].map((w) => ({ t: stamp(w[1], w[2], w[3]), text: w[4] }));
    if (tags.length) {
      for (const m of tags) {
        lines.push({ t: stamp(m[1], m[2], m[3]), text: content, words: words.length ? words : null });
      }
    } else if (raw.trim()) {
      plain.push(raw.trim());
    } else {
      plain.push('');
    }
  }
  if (lines.length) {
    lines.sort((a, b) => a.t - b.t);
    // Смещение из файла: положительное — текст раньше.
    for (const l of lines) {
      l.t = Math.max(0, l.t - offset);
      if (l.words) l.words = l.words.map((w) => ({ t: Math.max(0, w.t - offset), text: w.text }));
    }
    // Конец строки — начало следующей: по нему заполняется подсветка.
    lines.forEach((l, i) => { l.end = i + 1 < lines.length ? lines[i + 1].t : l.t + 4; });
    return { synced: true, lines };
  }
  return { synced: false, lines: plain.map((text) => ({ t: -1, text })) };
}

/** Индекс текущей строки для времени t. */
export function lineAt(lrc, t) {
  if (!lrc || !lrc.synced) return -1;
  let lo = 0, hi = lrc.lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lrc.lines[mid].t <= t + 0.15) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

// 1.34: караоке по словам и без меток на словах. Время строки делится между словами по числу
// слогов (гласных): длинное слово поётся дольше. Если до следующей строки долгий проигрыш,
// слова не растягиваются на него.
const VOWELS = /[aeiouyаеёиоуыэюяáéíóúàèìòùäöüåæøœ\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/gi;

export function estimateWords(line) {
  if (!line || line.t < 0 || !line.text) return null;
  const parts = line.text.match(/\S+\s*/g);
  if (!parts || !parts.length) return null;
  const w = parts.map((p) => Math.max(1, (p.match(VOWELS) || []).length) + 0.3);
  const sum = w.reduce((a, b) => a + b, 0);
  const natural = sum * 0.3 + 0.4;
  const room = Math.max(0.3, (line.end ?? line.t + 4) - line.t - 0.05);
  const dur = Math.min(room, Math.max(natural, room * 0.6, 0.3), natural * 2.2);
  let at = line.t;
  return parts.map((text, i) => {
    const d = (dur * w[i]) / sum;
    const word = { t: at, e: at + d, text };
    at += d;
    return word;
  });
}

/** Конец каждого слова для меток из .lrc: начало следующего, у последнего — конец строки. */
export function wordEnds(line) {
  if (!line || !line.words) return line && line.words;
  return line.words.map((w, i) => ({ ...w, e: i + 1 < line.words.length ? line.words[i + 1].t : Math.min(line.end ?? w.t + 1, w.t + 2.5) }));
}
