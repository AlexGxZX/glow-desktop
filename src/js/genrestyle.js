// Glow для ПК — genrestyle.js (1.40.1): стиль под жанр альбома. Заиграл джаз — Glow одет под джаз,
// жанр кончился — вернулся прежний стиль. Стиль, выбранный руками, держится до следующего альбома.

import { t as tl } from './i18n.js';
import { GENRES, albumFamily, genreFamily, genreStep } from './pure.js';
import { afterSetting } from './settings.js';
import { S, curTrack, settings } from './state.js';
import { STYLES } from './theme.js';
import { inTimeWindow } from './timestyle.js';

let timer = 0, lastKey = '';

const familyOf = (t) => {
  const al = t._album ? S.albumByKey.get(t._album) : null;
  return (al && albumFamily(al.tracks)) || genreFamily(t.genre);
};
const keyOf = (t) => (t._album && S.albumByKey.has(t._album) ? t._album : `${genreFamily(t.genre)}|${t.artist}`);

/** Стиль для семейства: свой выбор или тот, что Glow подобрал сам. '' — для этого жанра стиль не менять. */
export function genreStyleOf(fam) {
  const own = (settings.genreMap || {})[fam];
  const id = own === undefined ? (GENRES.find((g) => g[0] === fam) || [])[2] : own;
  return id && STYLES[id] ? id : '';
}

/** Строка в настройках: что Glow понял про играющий альбом. */
export function genreNote() {
  const t = curTrack();
  if (!t) return tl('Включи музыку — и Glow покажет, какой жанр он услышал');
  const g = GENRES.find((x) => x[0] === familyOf(t));
  if (!g) return tl('У этого альбома нет понятного жанра в тегах, поэтому стиль остаётся твоим');
  const st = STYLES[genreStyleOf(g[0])];
  return `${tl('Сейчас играет')}: ${tl(g[1]).toLowerCase()} → ${st ? tl(st.name) : tl('Не менять')}`;
}

function put(want) {
  const cur = { style: settings.style, now: settings.genreNow || '', home: settings.genreHome || '' };
  const n = genreStep(cur, want);
  if (!STYLES[n.style]) n.style = cur.style;
  settings.genreNow = n.now; settings.genreHome = n.home;
  if (n.style !== cur.style) { settings.style = n.style; afterSetting('style'); }
}

/** force — правила поменяли в настройках: решаем заново и для того же альбома. */
export function checkGenreStyle(force = false) {
  clearTimeout(timer);
  if (settings.style === '__edit') return; // открыт редактор стиля
  if (!settings.genreOn) { lastKey = ''; if (settings.genreNow) put(''); return; }
  // В часы «стиля по времени суток» главный он.
  if (settings.todOn && inTimeWindow(new Date().getHours(), Number(settings.todFrom), Number(settings.todTo))) return;
  const t = curTrack();
  if (!t) return;
  const key = keyOf(t);
  if (key === lastKey && !force) return;
  lastKey = key;
  put(genreStyleOf(familyOf(t)));
}

/** Трек сменился. Ждём немного: пока листают песни, стиль не мечется. */
export function genreTrack() {
  if (!settings.genreOn) return;
  clearTimeout(timer);
  timer = setTimeout(checkGenreStyle, 1500);
}
