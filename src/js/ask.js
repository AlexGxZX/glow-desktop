// Glow для ПК — ask.js (2.2): поиск своими словами. «Грустное из 90-х без рэпа», «для тренировки до 4 минут»,
// «похоже на Кино» — фразу разбирает askParse (pure.js), настроение знает «Слух» (ear.js). Интернет не нужен.

import { EAR, earMap, earStart } from './ear.js';
import { I } from './icons.js';
import { askParse, hash01 } from './pure.js';
import { similarTo } from './similar.js';
import { moodLevel, ruleMatch, saveSmart } from './smart.js';
import { S, meta } from './state.js';
import { emptyHtml, listMeta, mountList, viewHead } from './ui.js';
import { $, esc, invoke, toast } from './util.js';

export const askRead = (q) => askParse(q, { genres: S.genres.map((g) => g.name), artists: S.artists.map((a) => a.name) });

/** Песни под разобранную фразу. */
export async function askFind(a) {
  await earStart();
  let list = S.tracks.filter((t) => !t.missing);
  const at = new Map();
  if (a.like) {
    const r = S.artistByName.get(a.like), own = r ? (r.tracks.length ? r.tracks : [...r.albums].flatMap((k) => (S.albumByKey.get(k) || { tracks: [] }).tracks)) : [];
    // Похожее на исполнителя — на его самые любимые песни сразу.
    for (const t of [...own].sort((x, y) => (meta.plays[y.path] || 0) - (meta.plays[x.path] || 0)).slice(0, 4)) for (const x of await similarTo(t, 80, { each: 6 })) if (x.t.artist !== a.like) at.set(x.t, Math.max(at.get(x.t) || 0, x.s));
    list = [...at.keys()];
  }
  list = list.filter((t) => a.rules.every((r) => ruleMatch(t, r)));
  const rank = a.by ? (t) => moodLevel(t, a.by) : a.like ? (t) => at.get(t) || 0 : a.sort === 'plays' ? (t) => meta.plays[t.path] || 0 : a.sort === 'rating' ? (t) => meta.ratings[t.path] || 0 : a.sort === 'added' ? (t) => t.added || 0 : (t) => hash01(t.path);
  const v = new Map(list.map((t) => [t, rank(t)]));
  list.sort((x, y) => v.get(y) - v.get(x));
  return a.limit ? list.slice(0, a.limit) : list;
}

const mood = (a) => a.rules.some((r) => r.field.startsWith('m_'));

/** Экран «понял так». */
export function renderAsk(c, q, a) {
  S.askTried = true;
  c.innerHTML = viewHead({ title: `«${q}»`, noCover: true, actions: false }) + '<div id="tl"></div>';
  askFind(a).then((list) => {
    if (S.view.name !== 'search' || S.view.param !== q) return;
    const flt = S.view.flt;
    const save = !a.like && a.rules.length ? `<button class="btn" data-ask="save">${I.smart}Сохранить подборкой</button>` : '';
    c.innerHTML = viewHead({ title: `«${q}»`, metaText: listMeta(list), noCover: true, actions: list.length > 0, extra: `${save}<button class="btn" data-ask="plain">${I.search}Искать по названию</button>` });
    c.insertAdjacentHTML('beforeend', `<div class="ask-says"><span class="muted">Понял так:</span>${a.says.map((s) => `<span class="ask-tag">${esc(s)}</span>`).join('')}</div>
      ${mood(a) && earMap().size < S.tracks.length * 0.5 ? `<div class="caption ask-note">${EAR.ready ? 'Glow ещё слушает твою музыку. Чем больше послушает, тем точнее подбор.' : EAR.mb ? '<span>Сейчас настроение угадывается по темпу и тональности. Точнее подскажет «Слух».</span> <button class="btn-text" data-ask="ear">Скачать «Слух»</button>' : ''}</div>` : ''}<div id="tl"></div>`);
    S.view.flt = flt;
    if (list.length) mountList($('#tl'), list); else $('#tl').innerHTML = emptyHtml('search', 'Под такое описание ничего не подошло', 'Убери одно из условий или скажи иначе.');
    c.querySelectorAll('[data-ask]').forEach((b) => {
      b.onclick = async () => {
        const k = b.dataset.ask;
        if (k === 'save') { saveSmart({ name: q[0].toUpperCase() + q.slice(1), match: 'all', rules: a.rules.map((r) => ({ ...r })), sort: a.sort || 'random', limit: a.limit || 0 }); toast('Подборка сохранена: она обновляется сама'); }
        else if (k === 'plain') { S.askOff = q; (await import('./views.js')).render(0); }
        else (await import('./setpages.js')).showSetting('extra', 'Понимать настроение', 'ear');
      };
    });
  });
}

// ---------- Строка из песни ----------

/** Песни, где поют эти слова: ядро ищет по текстам в файлах и рядом с ними. */
export async function byLyrics(q) {
  if (q.trim().length < 6) return [];
  const r = await invoke('lyrics_find', { q, paths: S.tracks.filter((t) => !t.missing && !t.ym).map((t) => t.path) }).catch(() => null);
  return (Array.isArray(r) ? r : []).map(([p, line]) => [S.byPath.get(p), line]).filter((x) => x[0]);
}
