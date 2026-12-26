// Glow для ПК — quality.js (2.3): формат и качество рядом с названием, в плеере и в списках.
// Итоги проверки «Качество файлов» лежат здесь же: у дутого файла вместо уровня честная цифра.

import { t as tl } from './i18n.js';
import { qualOf } from './pure.js';
import { S, settings } from './state.js';
import { TAURI, esc, invoke } from './util.js';

/** Путь → итог проверки из ядра. */
export const QUAL = new Map();
let asked = 0;
/** Что проверено раньше: спрашиваем один раз на медиатеку, в свободную минуту. */
export function loadQual(done = () => {}) {
  if (!TAURI || asked === S.tracks.length || !S.tracks.length) return;
  asked = S.tracks.length;
  invoke('quality_all', { paths: S.tracks.filter((t) => !t.missing && !t.ym && !t.cue).map((t) => t.path) })
    .then((r) => { let n = 0; for (const [p, q] of Object.entries(r || {})) { QUAL.set(p, q); n++; } if (n) done(); }).catch(() => {});
}

const of = (t) => qualOf(t, t && QUAL.get(t.path));
const words = (q) => (q.real ? `${tl('на деле около')} ${q.real}` : tl(q.level));
/** «MP3 320 · Высокое» или «MP3 320 · на деле около 128». */
export function qualText(t) {
  const q = settings.qualTag !== false && of(t);
  return q ? [q.name, words(q)].filter(Boolean).join(' · ') : '';
}
export const qualWord = (t) => { const q = settings.qualTag !== false && of(t); return q ? words(q) : ''; };
function hint(t, q) {
  const rows = [t.sample_rate ? `${+(t.sample_rate / 1000).toFixed(1)} ${tl('кГц')}` : '', t.bit_depth ? `${t.bit_depth} ${tl('бит')}` : '', t.bitrate ? `${t.bitrate} ${tl('кбит/с')}` : '', t.channels === 1 ? tl('моно') : ''].filter(Boolean).join(' · ');
  return [rows, q.real ? tl('Верх обрезан: файл пересжат из худшего, лишний размер ничего не даёт') : q.id === 'hires' ? tl('Лучше, чем на CD') : q.id === 'full' ? tl('Как на CD, ничего не потеряно') : ''].filter(Boolean).join('\n');
}
export function qualTag(t) {
  const q = settings.qualTag !== false && of(t);
  return q ? `<span class="q-tag q-${q.real ? 'real' : q.id}" title="${esc(hint(t, q))}" data-noi18n>${esc(qualText(t))}</span>` : '';
}
