// Glow для ПК — views.js (часть интерфейса, вынесена из main.js).

import { askRead, byLyrics, renderAsk } from './ask.js';
import { I } from './icons.js';
import { playTracks, closeNow } from './player.js';
import { afterView, beforeView } from './morph.js';
import { renderWall } from './wall.js';
import { renderSettings, row } from './settings.js';
import { evalSmart, ruleText } from './smart.js';
import { findScore, swapLayout } from './pure.js';
import { S, SORTS, curTrack, favs, meta, settings, sortGroups, sortOf, sortTracks, stub, track } from './state.js';
import { coverHtml, albumCard, artistCard, emptyHtml, folderArt, folderCard, folderDur, folderName, listMeta, mountGrid, mountList, revealTrack, viewHead } from './ui.js';
import { $, $$, LOCALE, UNKNOWN_ARTIST, esc, fmtLong, norm, plural, tracksWord } from './util.js';
import { renderDupes, renderWrapped } from './collection.js';
import { renderSync } from './sync.js';
import { renderLab } from './lab.js';
import { renderFlow } from './flow.js';
import { renderVideos } from './video.js';
import { renderYandex } from './yandex.js';
import { renderConnect } from './connect.js';
import { renderCatalog } from './catalog.js';
import { hearingCard } from './hearing.js';
import { renderDiscover } from './discover.js';
import { capsuleHides } from './capsule.js';
import { renderKnow } from './know.js';
import { renderHome3d } from './world3d.js';
import { forgetFilter } from './filter.js';
import { closePeek } from './peek.js';
import { drawPickbar } from './pickbar.js';
import { renderSimilar } from './similar.js';
import { renderTidy } from './tidy.js';
import { renderSky } from './starmap.js';
import { renderDiary } from './diary.js';
import { renderBooks } from './books.js';
import { drawTabs } from './tabs.js';
import { albumMag, artistMag, magBtn, magOn } from './mags.js';

// ================= Навигация =================

export const VIEW_TITLES = {
  tracks: 'Треки', books: 'Книги и подкасты', similar: 'Похожие песни', sky: 'Карта музыки', diary: 'Дневник', tidy: 'Порядок в файлах', albums: 'Альбомы', artists: 'Исполнители', genres: 'Жанры', folders: 'Папки',
  favorites: 'Избранное', history: 'История', stats: 'Статистика', settings: 'Настройки', dupes: 'Дубликаты', wrapped: 'Итоги года', sync: 'Синхронизация', lab: 'Design Lab', flow: 'Glow Flow', video: 'Видео', yandex: 'Яндекс Музыка', discover: 'Открытия', connect: 'Подключения', catalog: 'Каталог', wall: 'Стена обложек',
};
export const SMART = {
  recent: 'Недавно добавленные', most: 'Часто слушаю', rated: 'Лучшие по оценкам', forgotten: 'Давно не слушал',
};

/** Поле поиска повторяет экран (2.1.1): ушли из результатов — пустое, вернулись — снова с запросом. */
export function syncSearch() {
  const q = $('#search'), v = S.view.name === 'search' ? String(S.view.param || '') : '';
  clearTimeout(S.searchT);
  // Пишет прямо сейчас — не трогаем: в поле уже больше букв, чем в запросе.
  if (!(S.view.name === 'search' && document.activeElement === q) && q.value.trim() !== v) q.value = v;
  $('#btn-back').disabled = !S.back.length;
}

export function go(name, param = null, { replace = false } = {}) {
  if (!replace && (S.view.name !== name || S.view.param !== param)) S.back.push({ ...S.view, scroll: $('#content').scrollTop });
  forgetFilter();
  if (S.back.length > 50) S.back.shift();
  const m = S.nowOpen ? null : beforeView(S.view, { name, param });
  if (name === 'settings') { S.setFold = new Set(); if (S.setGo) { S.setTab = S.setGo[0]; if (S.setGo[1]) S.setFold.add(S.setGo[1]); } S.setGo = null; } // заново вошли — блоки свёрнуты
  S.view = { name, param };
  syncSearch();
  if (S.nowOpen) closeNow();
  render(0);
  afterView(m);
}

export function goBack() {
  const v = S.back.pop();
  if (!v) return;
  const m = beforeView(S.view, v);
  S.view = { name: v.name, param: v.param, flt: v.flt };
  syncSearch();
  render(v.scroll || 0);
  afterView(m);
}

/** Страницы «внутри» раздела: с них Esc уходит назад, а если возвращаться некуда — в сам раздел. */
const INSIDE = { album: 'albums', artist: 'artists', genre: 'genres', folder: 'folders', search: 'tracks', similar: 'tracks' };
export function leaveInside() {
  if (!INSIDE[S.view.name]) return false;
  if (S.back.length) goBack(); else go(INSIDE[S.view.name], null, { replace: true });
  return true;
}

/** К играющей песне: сначала в том списке, откуда её включили, иначе в альбоме или во всех треках. */
export function showPlaying() {
  const t = curTrack();
  if (!t) return;
  const here = () => S.viewList.some((x) => x.path === t.path);
  if (S.nowOpen) closeNow();
  if (!here()) {
    let moved = false;
    const visit = (name, param = null) => { if (!here()) { go(name, param, { replace: moved }); moved = true; } };
    if (S.from) visit(S.from.name, S.from.param);
    if (t.ym) return; // список Яндекса приходит из сети
    if (t._album && S.albumByKey.has(t._album) && S.queue.every((p) => (S.byPath.get(p) || {})._album === t._album)) visit('album', t._album);
    if (S.external.has(t.path)) visit('folder', t.folder); else visit('tracks');
  }
  if (S.view.name === 'search' && S.vl && S.viewList.findIndex((x) => x.path === t.path) >= S.vl.count) { S.searchAll = S.view.param; render(0); }
  requestAnimationFrame(() => revealTrack(t.path));
}

/** Выбор порядка в шапке раздела. */
const sortSel = (key, opts, now) => `<select class="select" data-sorts="${esc(key)}" title="Порядок">${Object.entries(opts).map(([k, n]) => `<option value="${k}"${now === k ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
const listSort = (key, own) => sortSel(key, { own, ...SORTS }, sortOf(key));

export function markSidebar() {
  for (const b of $$('.nav')) {
    const on = b.dataset.view === S.view.name && (!b.dataset.param || b.dataset.param === String(S.view.param));
    b.classList.toggle('active', on);
  }
  drawTabs();
}

export function render(scroll = 0) {
  const c = $('#content');
  S.vl = null;
  S.viewList = [];
  S.pick = new Set();
  closePeek(true);
  // Экран обновился сам (досканировали папку), пока человек пишет в фильтре: курсор остаётся в поле.
  const inp = document.activeElement, caret = inp && inp.classList.contains('flt-in') ? inp.selectionStart : -1;
  const v = S.view;
  const libEmpty = !S.tracks.length;
  c.classList.remove('has-tl');
  c.classList.toggle('wall-on', (v.name === 'wall' || v.name === 'sky') && !libEmpty);
  if (libEmpty && !['settings', 'playlist', 'stats', 'sync', 'lab', 'flow', 'video', 'yandex', 'connect', 'catalog', 'home3d', 'know', 'diary'].includes(v.name)) {
    c.innerHTML = S.scanning
      ? emptyHtml('refresh', 'Сканирую музыку…', 'Это первое сканирование, дальше будет быстрее.')
      : emptyHtml('folder', 'Добавь папку с музыкой', 'Glow найдёт треки, обложки и теги во всех вложенных папках.',
        `<button class="btn primary" data-cmd="add-folder">${I.plus}Выбрать папку</button>`);
  } else {
    const fn = VIEWS[v.name] || VIEWS.tracks;
    fn(c, v.param);
  }
  if ([...c.children].some((x) => x.id === 'tl')) c.classList.add('has-tl');
  const inp2 = caret >= 0 && $('.flt-in', c);
  if (inp2) { inp2.focus({ preventScroll: true }); inp2.setSelectionRange(caret, caret); }
  markSidebar();
  c.scrollTop = scroll;
  drawPickbar();
  S.vl && S.vl.update(true);
}

/** Песни готовой подборки. */
export function smartTracks(kind) {
  const now = Date.now() / 1000;
  if (kind === 'recent') return sortTracks(S.tracks, 'added').slice(0, 300);
  if (kind === 'most') return S.tracks.filter((t) => meta.plays[t.path]).sort((a, b) => meta.plays[b.path] - meta.plays[a.path]).slice(0, 200);
  if (kind === 'rated') return S.tracks.filter((t) => (meta.ratings[t.path] || 0) >= 4).sort((a, b) => meta.ratings[b.path] - meta.ratings[a.path] || (meta.plays[b.path] || 0) - (meta.plays[a.path] || 0));
  if (kind === 'forgotten') return S.tracks.filter((t) => (meta.plays[t.path] || 0) >= 2 && now - (meta.last[t.path] || 0) > 30 * 86400).sort((a, b) => (meta.last[a.path] || 0) - (meta.last[b.path] || 0)).slice(0, 200);
  return [];
}

export const VIEWS = {
  lab(c) { renderLab(c); },
  flow(c) { renderFlow(c); },
  video(c) { renderVideos(c); },
  yandex(c, p) { renderYandex(c, p); },
  discover(c) { renderDiscover(c); },
  connect(c) { renderConnect(c); },
  catalog(c) { renderCatalog(c); },
  wall(c) { renderWall(c); },
  home3d(c) { renderHome3d(c); },
  know(c, id) { renderKnow(c, id); },
  sky(c) { renderSky(c); },
  diary(c, day) { renderDiary(c, day); },
  tidy(c) { renderTidy(c); },
  books(c, key) { renderBooks(c, key); },
  similar(c, path) { renderSimilar(c, path); },
  tracks(c) {
    const list = sortTracks(S.tracks, settings.sort);
    c.innerHTML = viewHead({
      title: 'Треки', metaText: listMeta(list), noCover: true,
      extra: `<span class="spacer"></span><select class="select" data-set="sort">${Object.entries(SORTS).map(([k, n]) => `<option value="${k}" ${settings.sort === k ? 'selected' : ''}>${n}</option>`).join('')}</select>`,
    }) + '<div id="tl"></div>';
    mountList($('#tl'), list);
  },

  albums(c) {
    c.innerHTML = viewHead({ title: 'Альбомы', metaText: plural(S.albums.length, 'альбом', 'альбома', 'альбомов'), noCover: true, actions: false,
      extra: `<button class="btn" data-go="wall">${I.wall}Стена обложек</button><span class="spacer"></span>${sortSel('albums', { name: 'По названию', artist: 'По исполнителю', year: 'По году', added: 'Недавно добавленные', plays: 'По прослушиваниям' }, sortOf('albums', 'name'))}` })
      + '<div class="grid"></div>';
    mountGrid($('.grid', c), sortGroups(S.albums, sortOf('albums', 'name')), albumCard);
  },

  album(c, key) {
    const a = S.albumByKey.get(key);
    if (!a) return VIEWS.albums(c);
    const vinyl = `<button class="btn" data-cmd="vinyl" data-key="${esc(key)}" title="Альбом целиком, без перемоток и пропусков, со сменой сторон">${I.album}Как пластинку</button>${magBtn()}`;
    if (magOn()) { albumMag(c, a, vinyl); return; }
    const metaText = `<a class="pb-artist" data-go="artist" data-key="${esc(a.artist)}">${esc(a.artist)}</a>${a.year ? ' · ' + esc(a.year) : ''} · ${listMeta(a.tracks)}`;
    c.innerHTML = viewHead({ title: a.name, metaText, cover: a.cover, extra: vinyl }) + '<div id="tl"></div>';
    mountList($('#tl'), a.tracks, { numbers: 'track' });
  },

  artists(c) {
    c.innerHTML = viewHead({ title: 'Исполнители', metaText: plural(S.artists.length, 'исполнитель', 'исполнителя', 'исполнителей'), noCover: true, actions: false })
      + '<div class="grid"></div>';
    mountGrid($('.grid', c), S.artists, artistCard);
  },

  artist(c, name) {
    const r = S.artistByName.get(name);
    if (!r) return VIEWS.artists(c);
    const albums = [...r.albums].map((k) => S.albumByKey.get(k)).filter(Boolean).sort((x, y) => (y.year || '').localeCompare(x.year || ''));
    const list = r.tracks.length ? r.tracks : albums.flatMap((a) => a.tracks);
    if (magOn()) { artistMag(c, r, albums, list, magBtn()); return; }
    c.innerHTML = viewHead({ title: r.name, metaText: `${plural(albums.length, 'альбом', 'альбома', 'альбомов')} · ${listMeta(list)}`, cover: r.cover, round: true, extra: magBtn() })
      + (albums.length ? `<div class="section-title heading">Альбомы</div><div class="grid">${albums.map(albumCard).join('')}</div>` : '')
      + '<div class="section-title heading">Треки</div><div id="tl"></div>';
    mountList($('#tl'), list);
  },

  genres(c) {
    c.innerHTML = viewHead({ title: 'Жанры', metaText: plural(S.genres.length, 'жанр', 'жанра', 'жанров'), noCover: true, actions: false })
      + (S.genres.length
        ? `<div class="chips">${S.genres.map((g) => `<button class="chip" data-go="genre" data-key="${esc(g.name)}">${esc(g.name)} <span class="muted">${g.tracks.length}</span></button>`).join('')}</div>`
        : emptyHtml('genre', 'Жанров нет', 'В тегах треков не указан жанр.'));
  },

  genre(c, name) {
    const g = S.genres.find((x) => x.name === name);
    const list = g ? sortTracks(g.tracks, 'artist') : [];
    c.innerHTML = viewHead({ title: name, metaText: listMeta(list), noCover: true }) + '<div id="tl"></div>';
    mountList($('#tl'), list);
  },

  folders(c) {
    const grid = settings.folderView !== 'list';
    // Папки с одинаковым названием (CD1, CD2) различаем по папке, в которой они лежат.
    const names = new Map();
    for (const f of S.folders) { const n = norm(folderName(f.path)); names.set(n, (names.get(n) || 0) + 1); }
    const twins = (f) => (names.get(norm(folderName(f.path))) > 1 ? ` <span class="caption">${esc(folderName(f.path.replace(/[\\/][^\\/]*[\\/]?$/, '')))}</span>` : '');
    const toggle = `<span class="spacer"></span>${sortSel('folders', { name: 'По названию', added: 'Недавно добавленные', count: 'По числу треков', plays: 'По прослушиваниям' }, sortOf('folders', 'name'))}<div class="chips"><button class="chip${grid ? ' on' : ''}" data-cmd="folder-view" data-key="grid">Плитка</button><button class="chip${grid ? '' : ' on'}" data-cmd="folder-view" data-key="list">Список</button></div>`;
    c.innerHTML = viewHead({ title: 'Папки', metaText: `${plural(S.folders.length, 'папка', 'папки', 'папок')} · ${fmtLong(S.folders.reduce((s, f) => s + folderDur(f), 0), true)}`, noCover: true, actions: false, extra: toggle })
      + (grid
        ? '<div class="grid"></div>'
        : '<div class="list-rows"></div>');
    mountGrid($(grid ? '.grid' : '.list-rows', c), sortGroups(S.folders, sortOf('folders', 'name')), grid ? folderCard : (f) => `<div class="lrow" data-go="folder" data-key="${esc(f.path)}" title="${esc(f.path)}"><div class="r-cover">${folderArt(f, true)}</div><div class="grow">${esc(folderName(f.path))}${twins(f)}</div><span class="caption">${tracksWord(f.tracks.length)} · ${fmtLong(folderDur(f), true)}</span></div>`);
  },

  folder(c, path) {
    const f = S.folders.find((x) => x.path === path);
    // 1.26.1: папка файла, открытого из Проводника не из медиатеки, — его треки из S.external.
    const own = f ? f.tracks : [...S.external.values()].filter((t) => t.folder === path), by = sortOf('folder');
    const list = by === 'own' ? own : sortTracks(own, by);
    c.innerHTML = `<div class="view-head"><div class="vh-cover" data-folder-cover="${esc(path)}" title="Правый клик — сменить обложку">${f ? folderArt(f) : ''}</div><div class="vh-text">
        <h1 class="display">${esc(folderName(path))}</h1><div class="vh-meta">${esc(path)} · ${listMeta(list)}</div>
        <div class="actions"><button class="btn primary" data-cmd="play-all">${I.play}Слушать</button><button class="btn" data-cmd="shuffle-all">${I.shuffle}Перемешать</button>
        <button class="btn" data-cmd="reveal-folder" data-key="${esc(path)}">${I.folder}Открыть папку</button><span class="spacer"></span>${listSort('folder', 'По номеру трека')}</div></div></div><div id="tl"></div>`;
    mountList($('#tl'), list);
  },

  favorites(c) {
    const away = capsuleHides(), by = sortOf('favorites');
    let list = [...favs].reverse().filter((p) => !away.has(p)).map((p) => S.byPath.get(p) || stub(p));
    if (by !== 'own') list = sortTracks(list, by);
    c.innerHTML = viewHead({ title: 'Избранное', metaText: listMeta(list), noCover: true, extra: list.length > 1 ? `<span class="spacer"></span>${listSort('favorites', 'Сначала новые')}` : '' }) + '<div id="tl"></div>';
    if (!list.length) $('#tl').innerHTML = emptyHtml('heart', 'Пока пусто', 'Нажми на сердечко у трека, и он появится здесь.');
    else mountList($('#tl'), list);
  },

  history(c) {
    const seen = new Set(), list = [];
    for (let i = meta.history.length - 1; i >= 0 && list.length < 500; i--) {
      const h = meta.history[i];
      if (seen.has(h.p)) continue;
      seen.add(h.p);
      const t = S.byPath.get(h.p);
      if (!t) continue;
      list.push(Object.assign(Object.create(t), { _when: whenText(h.t) }));
    }
    c.innerHTML = viewHead({ title: 'История', metaText: `${plural(meta.history.length, 'прослушивание', 'прослушивания', 'прослушиваний')}`, noCover: true,
      extra: meta.history.length ? `<button class="btn danger" data-cmd="clear-history">${I.trash}Очистить</button>` : '' }) + '<div id="tl"></div>';
    if (!list.length) $('#tl').innerHTML = emptyHtml('history', 'История пуста', 'Здесь появятся треки, которые ты дослушал хотя бы до половины.');
    else mountList($('#tl'), list, { third: 'played' });
  },

  stats(c) {
    const plays = Object.values(meta.plays).reduce((a, b) => a + b, 0);
    const topTracks = Object.entries(meta.plays).filter(([p]) => S.byPath.has(p)).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const byArtist = new Map();
    for (const [p, n] of Object.entries(meta.plays)) {
      const t = S.byPath.get(p);
      if (!t) continue;
      const a = t.artist || UNKNOWN_ARTIST;
      byArtist.set(a, (byArtist.get(a) || 0) + n);
    }
    const topArtists = [...byArtist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const maxA = topArtists[0] ? topArtists[0][1] : 1;
    const libTime = S.tracks.reduce((s, t) => s + (t.duration || 0), 0);
    c.innerHTML = viewHead({ title: 'Статистика', noCover: true, actions: false, extra: `<button class="btn primary" data-go="wrapped">${I.star}Итоги года</button>` })
      + `<div class="stat-cards">
        <div class="stat"><div class="overline">Прослушиваний</div><div class="v">${plays}</div></div>
        <div class="stat"><div class="overline">Время в музыке</div><div class="v">${fmtLong(meta.listenSec || 0)}</div></div>
        <div class="stat"><div class="overline">Треков</div><div class="v">${S.tracks.length}</div></div>
        <div class="stat"><div class="overline">Альбомов</div><div class="v">${S.albums.length}</div></div>
        <div class="stat"><div class="overline">Исполнителей</div><div class="v">${S.artists.length}</div></div>
        <div class="stat"><div class="overline">Вся медиатека</div><div class="v">${fmtLong(libTime)}</div></div>
      </div>
      ${hearingCard()}
      <div class="section-title heading">Топ исполнителей</div>
      ${topArtists.length ? `<div class="bars">${topArtists.map(([a, n]) => `<div class="bar-row"><div class="name lrow" style="height:auto;padding:0" data-go="artist" data-key="${esc(a)}">${esc(a)}</div><div class="bar-track"><div style="width:${(n / maxA) * 100}%"></div></div><div class="caption">${n}</div></div>`).join('')}</div>` : '<div class="muted">Пока нет прослушиваний.</div>'}
      <div class="section-title heading">Топ треков</div><div id="tl"></div>`;
    if (topTracks.length) mountList($('#tl'), topTracks.map(([p]) => S.byPath.get(p)));
  },

  smartx(c, id) {
    const sl = (meta.smartLists || []).find((x) => x.id === id);
    if (!sl) return VIEWS.tracks(c);
    const list = evalSmart(sl);
    const rules = sl.rules.map(ruleText).join(sl.match === 'any' ? ' или ' : ' и ');
    c.innerHTML = viewHead({ title: sl.name, metaText: `${listMeta(list)}${rules ? ' · ' + esc(rules) : ''}`, noCover: true,
      extra: `<button class="btn" data-cmd="smart-edit" data-key="${esc(id)}">${I.edit}Изменить</button><button class="btn danger" data-cmd="smart-del" data-key="${esc(id)}">${I.trash}Удалить</button>` }) + '<div id="tl"></div>';
    if (!list.length) $('#tl').innerHTML = emptyHtml('smart', 'Под эти условия ничего не подходит', 'Измени правила подборки.');
    else mountList($('#tl'), list);
  },

  smart(c, kind) {
    const list = smartTracks(kind);
    c.innerHTML = viewHead({ title: SMART[kind] || 'Подборка', metaText: listMeta(list), noCover: true }) + '<div id="tl"></div>';
    if (!list.length) {
      const hint = { most: 'Послушай что-нибудь, и здесь появятся любимые треки.', rated: 'Поставь трекам 4–5 звёзд.', forgotten: 'Здесь будут треки, которые ты слушал, но давно не включал.' }[kind] || '';
      $('#tl').innerHTML = emptyHtml('smart', 'Пока пусто', hint);
    } else mountList($('#tl'), list);
  },

  playlist(c, id) {
    const pl = meta.playlists.find((p) => p.id === id);
    if (!pl) return VIEWS.tracks(c);
    const away = capsuleHides(), by = sortOf(`pl:${id}`);
    // idx — номер строки в самом плейлисте: на экране порядок может быть другим, а часть песен спрятана в капсулах.
    const places = new Map(), shown = [];
    pl.tracks.forEach((p, i) => { if (away.has(p)) return; shown.push(p); places.set(p, [...(places.get(p) || []), i]); });
    let list = shown.map((p) => S.byPath.get(p) || stub(p));
    if (by !== 'own') list = sortTracks(list, by);
    const idx = list.map((t) => places.get(t.path).shift());
    const missing = list.filter((t) => t.missing).length;
    c.innerHTML = viewHead({
      title: pl.name, metaText: listMeta(list) + (missing ? ` · <span style="color:#ff8a8a">не найдено: ${missing}</span>` : ''), noCover: true,
      extra: `<button class="btn" data-cmd="pl-export" data-key="${esc(id)}">${I.down}Экспорт .m3u</button><button class="btn" data-cmd="pl-rename" data-key="${esc(id)}">${I.edit}Переименовать</button><button class="btn danger" data-cmd="pl-delete" data-key="${esc(id)}">${I.trash}Удалить</button>${list.length > 1 ? `<span class="spacer"></span>${listSort(`pl:${id}`, 'Свой порядок')}` : ''}`,
    }) + '<div id="tl"></div>';
    if (!list.length) $('#tl').innerHTML = emptyHtml('playlist', 'Плейлист пуст', 'Добавляй треки через правый клик → «В плейлист».');
    else mountList($('#tl'), list, { playlistId: id, idx, own: by === 'own' });
  },

  search(c, q) {
    // 2.2: «грустное из 90-х без рэпа» — это описание, а не название.
    const ask = S.askOff === q ? null : askRead(q);
    if (ask) { renderAsk(c, q, ask); return; }
    const find = (text) => {
      const words = norm(text).split(/\s+/).filter(Boolean), match = (s) => words.every((w) => s.includes(w));
      // Сначала то, что совпало в названии, потом по исполнителю и альбому.
      const tracks = S.tracks.filter((t) => match(t._s)).map((t) => [findScore(words, norm(t.title), t._s), t]).sort((x, y) => y[0] - x[0]).slice(0, 2000).map((x) => x[1]);
      return { q: text, tracks, albums: S.albums.filter((a) => match(norm(`${a.name} ${a.artist}`))).slice(0, 12), artists: S.artists.filter((r) => match(norm(r.name))).slice(0, 12) };
    };
    const none = (r) => !r.tracks.length && !r.albums.length && !r.artists.length;
    let r = find(q);
    // Забыли переключить раскладку: «yjxm» — это «ночь».
    if (none(r)) { const other = find(swapLayout(q)); if (!none(other)) r = other; }
    const { tracks, albums, artists } = r, swapped = r.q !== q;
    // Песни сверху, но исполнители и альбомы должны быть видны: длинный список сначала свёрнут.
    const TOP = 8, more = (albums.length || artists.length) && tracks.length > TOP + 2 && S.searchAll !== q;
    c.innerHTML = viewHead({ title: `«${r.q}»`, metaText: `${tracksWord(tracks.length)}${swapped ? ` · <span>набрано в другой раскладке</span>: ${esc(q)}` : ''}`, noCover: true, actions: tracks.length > 0 })
      + (tracks.length ? `<div class="section-title heading">Треки</div><div id="tl"></div>${more ? `<button class="btn more-tracks" data-cmd="search-all" data-key="${esc(q)}">Показать все: ${tracks.length}</button>` : ''}` : '')
      + (artists.length ? `<div class="section-title heading">Исполнители</div><div class="grid">${artists.map(artistCard).join('')}</div>` : '')
      + (albums.length ? `<div class="section-title heading">Альбомы</div><div class="grid">${albums.map(albumCard).join('')}</div>` : '');
    if (tracks.length) mountList($('#tl'), tracks, more ? { limit: TOP } : {});
    else if (none(r)) c.insertAdjacentHTML('beforeend', emptyHtml('search', 'Ничего не нашлось', 'Попробуй другое слово или опиши музыку: «грустное из 90-х без рэпа», «для тренировки до 4 минут».'));
    // Слова из самой песни ищем следом: на большой медиатеке это не мгновенно.
    byLyrics(q).then((hit) => {
      if (S.view.name !== 'search' || S.view.param !== q) return;
      const has = new Set(tracks), list = hit.filter((x) => !has.has(x[0])).slice(0, 12);
      if (!list.length) return;
      const e = c.querySelector('.empty'); if (e) e.remove();
      c.insertAdjacentHTML('beforeend', `<div class="section-title heading">Поётся в песне</div><div class="ask-lines">${list.map(([t, line]) => `<button data-askp="${esc(t.path)}">${coverHtml(t.cover)}<span><b data-noi18n>${esc(t.title)}</b><small data-noi18n>${esc(t.artist)}</small></span><q data-noi18n>${esc(line)}</q></button>`).join('')}</div>`);
      c.querySelectorAll('[data-askp]').forEach((b) => { b.onclick = () => { const l = list.map((x) => x[0]); playTracks(l, l.findIndex((t) => t.path === b.dataset.askp)); }; });
    });
  },

  settings(c) { renderSettings(c); },
  dupes(c) { renderDupes(c); },
  wrapped(c, year) { renderWrapped(c, year); },
  sync(c) { renderSync(c); },
};

export function whenText(ts) {
  const d = new Date(ts * 1000), now = new Date();
  const time = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Сегодня, ${time}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Вчера, ${time}`;
  return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) + `, ${time}`;
}
