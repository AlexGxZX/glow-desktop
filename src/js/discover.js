// Glow для ПК — discover.js (1.34): режим «Открытия».
// Каждый день — своя подборка из медиатеки: треки, которые ни разу не играли (особенно у любимых
// исполнителей), и те, что давно не включал. Подбор — discoverPicks в pure.js (с тестами).

import { I } from './icons.js';
import { discoverPicks } from './pure.js';
import { LS, S, favs, meta } from './state.js';
import { emptyHtml, listMeta, mountList, viewHead } from './ui.js';
import { $, plural } from './util.js';
import { render } from './views.js';

const today = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

let cache = null; // { key, list }

/** Треки «Открытий» на сегодня (с учётом нажатий «Другие»). */
export function discoverList() {
  const day = today();
  const st = LS.get('discover', { day: 0, roll: 0 });
  const roll = st.day === day ? st.roll : 0;
  const key = `${day}:${roll}:${S.tracks.length}`;
  if (cache && cache.key === key) return cache.list;
  const picks = discoverPicks(S.tracks, { plays: meta.plays, last: meta.last, ratings: meta.ratings, favs }, { seed: day * 31 + roll, n: 30 });
  const list = [];
  for (const p of picks) {
    const t = S.byPath.get(p.path);
    if (!t) continue;
    t._why = p.why === 'artist' ? 'Ещё не слушал · любимый исполнитель' : p.why === 'never' ? 'Ещё не слушал' : `Не слушал ${ago(p.days)}`;
    list.push(t);
  }
  cache = { key, list };
  return list;
}

function ago(days) {
  if (days >= 365) return plural(Math.floor(days / 365), 'год', 'года', 'лет');
  if (days >= 60) return plural(Math.floor(days / 30), 'месяц', 'месяца', 'месяцев');
  return plural(days, 'день', 'дня', 'дней');
}

export function renderDiscover(c) {
  const list = discoverList();
  c.innerHTML = viewHead({
    title: 'Открытия', noCover: true,
    metaText: list.length ? `На сегодня · ${listMeta(list)} · завтра будут новые` : 'Подборка на каждый день',
    actions: list.length > 0,
    extra: list.length ? `<button class="btn" data-cmd="discover-more">${I.refresh}Другие</button>` : '',
  }) + '<div id="tl"></div>';
  if (!list.length) $('#tl').innerHTML = emptyHtml('compass', 'Открывать пока нечего', 'Здесь каждый день появляются треки из медиатеки, которые ты ещё не слушал или давно не включал.');
  else mountList($('#tl'), list, { third: 'why' });
}

/** «Другие»: новая подборка на сегодня. */
export function discoverMore() {
  const day = today();
  const st = LS.get('discover', { day: 0, roll: 0 });
  LS.set('discover', { day, roll: st.day === day ? st.roll + 1 : 1 });
  render(0);
}
