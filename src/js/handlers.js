// Glow для ПК — handlers.js (часть интерфейса, вынесена из main.js).

import { voiceListen } from './voice.js';
import { openPicture } from './picdialog.js';
import { previewRare } from './rare.js';
import { I } from './icons.js';
import { STYLES } from './theme.js';
import { knobsOf } from './fine.js';
import { colsMenu, confirmModal, hideMenu, lyricsEditor, motionCmd, motionMenu, promptModal, showMenu, manyMenu, tagEditor, topModal, trackMenu } from './dialogs.js';
import { openEq } from './eqdialog.js';
import { exportSync, importSync, indexLrcFolder, relinkDialog, rgScanAll } from './features.js';
import { addFolder, scan, watchFolders } from './library.js';
import { setMini } from './main.js';
import { toggleTranslate } from './player.js';
import { addToQueue, clearQueue, closeNow, cycleRepeat, loadLyrics, makeSlider, onWheelStep, stepVolume, moveInQueue, next, openNow, playNext, playTracks, prev, removeFromQueue, renderNowRight, setRating, setSleep, setVolume, startCurrent, toggleFav, toggleMute, togglePlay, toggleQueue, toggleShuffle, updateButtons } from './player.js';
import { capsulesDialog } from './capsule.js';
import { startVinyl } from './vinyl.js';
import { afterSetting, importStyle, useStyle, range, sel, setAppIcon, userStyleMenu } from './settings.js';
import { applyProfile, exportProfile, importProfile, removeProfile, saveCurrent } from './vprofiles.js';
import { addToPlaylist, bindSidebar, newPlaylist, pinToSidebar, renderPlaylists, saveSidebar, setNavMode, startNavEdit, toggleNav, toggleShortNav } from './sidebar.js';
import { smartEditor } from './smart.js';
import { checkUpdates } from './updates.js';
import { captureHotkey, gameNotify } from './game.js';
import { t as tl } from './i18n.js';
import { exportPlaylistM3u, importM3u } from './collection.js';
import { connectLastfm, connectListenBrainz, disconnectLastfm, disconnectListenBrainz, flushScrobbles, forgetOnlineLyrics, pendingScrobbles } from './online.js';
import { DEFAULTS, S, curTrack, editor, engine, flushNow, meta, saveMeta, saveSettings, saver, settings, track, vis } from './state.js';
import { folderMenu } from './ui.js';
import { $, $$, ROW, UNKNOWN_ARTIST, clamp, esc, fmt, invoke, toast } from './util.js';
import { go, goBack, leaveInside, render, showPlaying } from './views.js';
import { setSettingsMode, settingsBack, toastGo } from './setpages.js';
import { yandexCmd, ymLogin, ymLogout } from './yandex.js';
import { discoverMore } from './discover.js';
import { BKQ, scheduleBk, stopBk } from './bpmkey.js';
import { applyProxy, lyricsSearchDialog, mxmCheck } from './online.js';
import { openClip, videoKey } from './video.js';
import { bindMiniSkins, miniMenu } from './miniskins.js';
import { startTour } from './tips.js';
import { setOrigin } from './morph.js';
import { toggleScene } from './expstage.js';
import { bigOn, initKino, kinoFs, kinoOn, toggleKino } from './kinetic.js';
import { openClipMaker } from './clip.js';
import { flipCol } from './cols.js';
import { MILK_IDS } from './milkglsl.js';
import { initMilk, lockMilk, milkOffList, milkOn, milkStep, toggleMilk } from './milkshow.js';
import { pickCity } from './weather.js';
import { flipNoise, openBlind, openEarTest } from './eartest.js';
import { closePlaces, placesOpen } from './places.js';
import { closeKaraoke, karaokeCmd, karaokeOn, karaokeOpen, prepareKaraoke, setKaraoke } from './karaoke.js';
import { togglePalette } from './palette.js';
import { bindQueueDrag } from './queuelist.js';
import { initDrag } from './drag.js';
import { undoLast } from './undo.js';
import { setGlowMode } from './start.js';
import { glideBy, glideGoal, glideTo } from './glide.js';
import { deletePlaylist, removeFromPlaylist } from './sidebar.js';
import { initFilter, openFilter } from './filter.js';
import { closePeek, gridPicked, openPeek, peekKey, selectCard } from './peek.js';
import { drawPickbar } from './pickbar.js';
import { initPanel, panelTab } from './panel.js';
import { initPane, nearCmd, nearItems, paneKey } from './pane.js';
import { initTabs, tabKey } from './tabs.js';
import { deskKey, toDesk } from './desks.js';

/** Мини-плеер из быстрого поиска (1.38). */
export const openMiniPlayer = () => setMini(true);

// ================= Обработчики =================

export function bindUi() {
  for (const el of $$('[data-icon]')) { el.innerHTML = I[el.dataset.icon] || ''; el._ico = el.dataset.icon; }

  // Окно
  $('#win-min').onclick = () => invoke('win_minimize');
  $('#win-max').onclick = () => invoke('win_toggle_max');
  $('#win-close').onclick = async () => {
    // Сначала дописываем всё на диск, потом закрываем окно.
    flushNow();
    try { await Promise.race([window.__glowFlush ? window.__glowFlush() : null, new Promise((r) => setTimeout(r, 1500))]); } catch { /* ignore */ }
    invoke('win_close');
  };
  $('#btn-mini').onclick = () => setMini(true);
  $('#m-expand').onclick = () => setMini(false);

  // Сайдбар
  bindSidebar();
  $('#btn-nav').onclick = toggleNav;
  $('#btn-back').onclick = goBack;

  // Поиск
  $('#btn-pal').onclick = togglePalette;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(S.searchT);
    const q = e.target.value.trim();
    S.searchT = setTimeout(() => {
      if (q) go('search', q, { replace: S.view.name === 'search' });
      else if (S.view.name === 'search') goBack();
    }, 160);
  });
  $('#search').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { clearTimeout(S.searchT); e.target.value = ''; e.target.blur(); e.stopPropagation(); if (S.view.name === 'search') goBack(); }
    if (e.key === 'Enter' && S.view.name === 'search' && S.viewList.length) playTracks(S.viewList, 0);
  });

  initFilter();
  // Enter или ↓ в поле фильтра: дальше стрелками по списку.
  S.onFilterDown = () => { if (S.vl && S.vl.grid) selectCard(0); else walkList(1); };

  // Контент
  const content = $('#content');
  content.addEventListener('scroll', () => S.vl && S.vl.update(), { passive: true });
  window.addEventListener('resize', () => S.vl && S.vl.update(true));
  content.addEventListener('click', onContentClick);
  // Щёлкнули мимо списка — стрелки снова меняют громкость.
  content.addEventListener('dblclick', (e) => {
    const r = e.target.closest('.row');
    if (r && !e.ctrlKey && !e.shiftKey && !e.target.closest('[data-act]')) playTracks(S.viewList, +r.dataset.i);
  });
  content.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.tl-head')) { e.preventDefault(); colsMenu(e.clientX, e.clientY); return; }
    const r = e.target.closest('.row');
    if (r) {
      const i = +r.dataset.i;
      const t = S.viewList[i];
      // Правый щелчок по выделенным — меню для всех сразу, по остальным — для одной строки.
      if (S.pick.size > 1 && S.pick.has(i)) { manyMenu(e, picked(), { playlistId: S.viewCtx.playlistId, idx: pickedPlaces() }); return; }
      selectRow(i);
      trackMenu(e, t, { viewItem: t, playlistId: S.viewCtx.playlistId, index: S.viewCtx.idx ? S.viewCtx.idx[i] : i });
      return;
    }
    const ag = e.target.closest('[data-go="artist"], [data-go="genre"]');
    if (ag) {
      e.preventDefault();
      const kind = ag.dataset.go, key = ag.dataset.key;
      const list = kind === 'artist' ? (S.artistByName.get(key) || { tracks: [] }).tracks : ((S.genres.find((g) => g.name === key) || { tracks: [] }).tracks);
      showMenu(`<button class="mi" data-m="play">${I.play}Слушать</button><button class="mi" data-m="shuffle">${I.shuffle}Перемешать</button>
        <button class="mi" data-m="queue">${I.queue}Добавить в очередь</button><div class="mi-sep"></div>${nearItems(kind)}<button class="mi" data-m="pin">${I.pin}Закрепить в меню</button>`,
      e.clientX, e.clientY, (cmd) => {
        if (nearCmd(cmd, kind, key)) return;
        if (cmd === 'play') playTracks(list, 0);
        else if (cmd === 'shuffle' && list.length) playTracks(list, Math.floor(Math.random() * list.length), { shuffle: true });
        else if (cmd === 'queue') addToQueue(list.map((x) => x.path));
        else if (cmd === 'pin') pinToSidebar(kind, key, key);
      });
      return;
    }
    const fo = e.target.closest('[data-go="folder"], [data-folder-cover]');
    if (fo) { e.preventDefault(); folderMenu(fo.dataset.key || fo.dataset.folderCover, e.clientX, e.clientY); return; }
    const sc = e.target.closest('[data-style]');
    if (sc) {
      e.preventDefault();
      const id = sc.dataset.style;
      if (STYLES[id] && STYLES[id].user) { userStyleMenu(id, e.clientX, e.clientY); return; }
      showMenu(`<button class="mi" data-m="use">${I.check}Применить</button><button class="mi" data-m="new">${I.edit}Создать свой стиль на основе «${esc(STYLES[id].name)}»</button>`,
        e.clientX, e.clientY, (cmd) => { if (cmd === 'use') useStyle(id); else editor.open({ base: id }); });
      return;
    }
    const card = e.target.closest('[data-go="album"]');
    if (card) {
      e.preventDefault();
      const a = S.albumByKey.get(card.dataset.key);
      if (!a) return;
      const paths = a.tracks.map((t) => t.path);
      const pls = meta.playlists.map((p) => `<button class="mi" data-m="pl:${esc(p.id)}">${I.playlist}<span class="grow">${esc(p.name)}</span></button>`).join('');
      showMenu(`<button class="mi" data-m="play">${I.play}Слушать альбом</button>${card.dataset.gi !== undefined ? `<button class="mi" data-m="peek">${I.eye}Быстрый взгляд</button>` : ''}<button class="mi" data-m="next">${I.next}Играть следующим</button><button class="mi" data-m="queue">${I.queue}Добавить в очередь</button>
        <div class="submenu"><button class="mi">${I.playlist}<span class="grow">В плейлист</span>${I.right}</button><div class="menu"><button class="mi" data-m="pl-new">${I.plus}Новый плейлист</button>${pls}</div></div>
        <div class="mi-sep"></div>${nearItems('album')}<button class="mi" data-m="pin">${I.pin}Закрепить в меню</button><button class="mi" data-m="tags">${I.edit}Изменить альбом и обложку…</button>${a.tracks[0].ym ? '' : `${motionMenu(a.tracks[0], true)}<button class="mi" data-m="kar-prep">${I.mic}Подготовить для караоке</button>`}`,
      e.clientX, e.clientY, (cmd) => {
        if (nearCmd(cmd, 'album', a.key)) return;
        if (cmd === 'pin') pinToSidebar('album', a.key, a.name);
        else if (cmd === 'tags') tagEditor(a.tracks, true);
        else if (cmd === 'kar-prep') prepareKaraoke(a.tracks);
        else if (cmd.startsWith('mo-')) motionCmd(cmd, a.tracks[0]);
        else if (cmd === 'peek') openPeek(+card.dataset.gi);
        else if (cmd === 'play') playTracks(a.tracks, 0);
        else if (cmd === 'next') playNext(paths);
        else if (cmd === 'queue') addToQueue(paths);
        else if (cmd === 'pl-new') newPlaylist(paths);
        else if (cmd.startsWith('pl:')) addToPlaylist(cmd.slice(3), paths);
      });
    }
  });
  content.addEventListener('change', (e) => {
    const gs = e.target.closest('[data-genre]');
    if (gs) { settings.genreMap = { ...settings.genreMap, [gs.dataset.genre]: gs.value }; afterSetting('genreMap'); return; }
    const so = e.target.closest('[data-sorts]');
    if (so) { settings.sorts = { ...settings.sorts, [so.dataset.sorts]: so.value }; saveSettings(); render(0); return; }
    const s = e.target.closest('[data-set]');
    if (s) { settings[s.dataset.set] = s.value; afterSetting(s.dataset.set); }
    if (e.target.id === 'md3hex') {
      const v = e.target.value.trim();
      if (/^#?[0-9a-f]{6}$/i.test(v)) { settings.md3Seed = (v.startsWith('#') ? v : '#' + v).toLowerCase(); afterSetting('md3Seed'); }
      else toast('Нужен цвет в формате #RRGGBB');
    }
    if (e.target.id === 'hex') {
      const v = e.target.value.trim();
      if (/^#?[0-9a-f]{6}$/i.test(v)) { settings.customAccent = v.startsWith('#') ? v.toLowerCase() : '#' + v.toLowerCase(); if (settings.accentMode === 'cover') settings.accentMode = 'custom'; afterSetting('customAccent'); }
      else toast('Нужен цвет в формате #RRGGBB');
    }
  });
  content.addEventListener('input', (e) => {
    const kn = e.target.closest('[data-knob]');
    if (kn) {
      const v = knobsOf(settings.style, settings);
      v[+kn.dataset.knob] = kn.value / 100;
      settings.styleKnobs = { ...settings.styleKnobs, [settings.style]: v };
      kn.nextElementSibling.textContent = kn.value + '%';
      afterSetting('styleKnobs', false);
      return;
    }
    const r = e.target.closest('[data-range]');
    if (!r) return;
    const key = r.dataset.range;
    settings[key] = parseFloat(r.value);
    const lbl = $(`[data-range-v="${key}"]`, content);
    const fmtR = { noiseMax: (v) => `+${v} ${tl('дБ')}`, audioVol2: (v) => Math.round(v * 100) + '%', audioShift2: (v) => `${v > 0 ? '+' : ''}${v} мс`, luxPower: (v) => Math.round(v * 100) + '%', inkPower: (v) => Math.round(v * 100) + '%', weatherPower: (v) => Math.round(v * 100) + '%', livePower: (v) => Math.round(v * 100) + '%', glow: (v) => Math.round(v * 100) + '%', glassAlpha: (v) => Math.round(v * 100) + '%', glassBlur: (v) => v + ' px', crossfade: (v) => (v ? v + ' с' : 'выкл'), partCount: (v) => Math.round(v * 100) + '%', beatSens: (v) => Math.round(v * 100) + '%', coverStrength: (v) => Math.round(v * 100) + '%', ringStrength: (v) => Math.round(v * 100) + '%', lightBright: (v) => Math.round(v * 100) + '%', wallDim: (v) => Math.round(v * 100) + '%', radioVol: (v) => Math.round(v * 100) + '%' };
    if (lbl) lbl.textContent = fmtR[key] ? fmtR[key](settings[key]) : settings[key] + ' мс';
    afterSetting(key, false);
  });

  // Нижняя панель
  $('#c-play').onclick = $('#n-play').onclick = $('#m-play').onclick = togglePlay;
  $('#c-next').onclick = $('#n-next').onclick = $('#m-next').onclick = next;
  $('#c-prev').onclick = $('#n-prev').onclick = $('#m-prev').onclick = prev;
  $('#c-shuffle').onclick = $('#n-shuffle').onclick = toggleShuffle;
  $('#c-repeat').onclick = $('#n-repeat').onclick = cycleRepeat;
  $('#pb-fav').onclick = $('#now-fav').onclick = () => toggleFav(curTrack() && curTrack().path);
  $('#pb-cover').onclick = () => { if (curTrack()) openNow(); };
  $('#pb-title').onclick = showPlaying;
  $('#pb-artist').onclick = () => { const t = curTrack(); if (t && !t.missing) go('artist', t.artist || UNKNOWN_ARTIST); };
  $('#b-queue').onclick = () => toggleQueue();
  $('#queue-close').onclick = () => toggleQueue(false);
  $('#queue-clear').onclick = clearQueue;
  $('#queue').addEventListener('click', (e) => { const b = e.target.closest('[data-ptab]'); if (b) panelTab(b.dataset.ptab); });
  $('#b-eq').onclick = openEq;
  $('#b-lyrics').onclick = () => { if (curTrack()) openNow('lyrics'); };
  $('#b-mute').onclick = () => toggleMute();
  $('#n-mute').onclick = () => $('#b-mute').click();
  $('#b-timer').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const left = S.sleep && S.sleep.at ? `<div class="mi-stars">Осталось ${fmt((S.sleep.at - Date.now()) / 1000)}</div><div class="mi-sep"></div>` : '';
    showMenu(`${left}${[15, 30, 45, 60, 90].map((m) => `<button class="mi" data-m="${m}">${I.timer}${m} минут</button>`).join('')}
      <button class="mi" data-m="eot">${I.music}До конца трека</button>${S.sleep ? `<div class="mi-sep"></div><button class="mi" data-m="0">${I.close}Выключить</button>` : ''}`,
    r.left - 120, r.top - 300, (cmd) => setSleep(cmd === 'eot' ? 'eot' : +cmd));
  };

  makeSlider($('#progress'), {
    onInput: (p) => { $('#t-cur').textContent = fmt(p * engine.duration); },
    onCommit: (p) => engine.seek(p * engine.duration),
  });
  makeSlider($('#n-progress'), {
    onInput: (p) => { $('#n-cur').textContent = fmt(p * engine.duration); },
    onCommit: (p) => engine.seek(p * engine.duration),
  });
  makeSlider($('#volume'), { onInput: setVolume, wheel: (d) => stepVolume(d * 0.05) });
  makeSlider($('#n-volume'), { onInput: setVolume, wheel: (d) => stepVolume(d * 0.05) });
  // Раньше колесо меняло громкость над всеми кнопками справа, и она уезжала незаметно. Теперь — только над ползунком и динамиком.
  onWheelStep($('#b-mute'), (d) => stepVolume(d * 0.05));
  $('#pb-cover').addEventListener('contextmenu', (e) => { const t = curTrack(); if (t) trackMenu(e, t); });

  // Очередь
  const ql = $('#queue-list');
  ql.addEventListener('click', (e) => {
    const x = e.target.closest('[data-qx]');
    if (x) { removeFromQueue(+x.dataset.qx); return; }
    const it = e.target.closest('[data-qi]');
    if (it && +it.dataset.qi !== S.qi) { S.qi = +it.dataset.qi; startCurrent(true); }
  });
  ql.addEventListener('contextmenu', (e) => {
    const it = e.target.closest('[data-qi]');
    if (!it) return;
    const t = track(+it.dataset.qi);
    if (t) trackMenu(e, t);
  });
  bindQueueDrag(ql, moveInQueue);
  initDrag();

  // Экран воспроизведения
  $('#now-close').onclick = closeNow;
  $('#now-scene').onclick = toggleScene;
  $('#now-lyrics').onclick = () => { settings.nowSide = settings.nowSide === 'lyrics' ? 'queue' : 'lyrics'; saveSettings(); renderNowRight(); };
  $('#now-more').onclick = (e) => { const t = curTrack(); if (t) trackMenu(e, t); };
  $('#now-cover').addEventListener('contextmenu', (e) => { const t = curTrack(); if (t) trackMenu(e, t); });
  $('#now').addEventListener('click', (e) => {
    const st = e.target.closest('#now-stars [data-star]');
    if (st) { setRating(curTrack() && curTrack().path, +st.dataset.star); return; }
    const ly = e.target.closest('.ly');
    if (ly && S.lyrics && S.lyrics.synced) { engine.seek(parseFloat(ly.dataset.t)); return; }
    const q = e.target.closest('#now-right [data-qi]');
    if (q) { S.qi = +q.dataset.qi; startCurrent(true); return; }
    const c = e.target.closest('[data-ncmd]');
    if (c && curTrack()) {
      if (c.dataset.ncmd === 'lyrics-edit') lyricsEditor(curTrack());
      else if (c.dataset.ncmd === 'lyrics-online') { if (settings.offline) toastGo('Включён режим без интернета', 'online'); else loadLyrics(true); }
      else if (c.dataset.ncmd === 'lyrics-wrong') { forgetOnlineLyrics(curTrack()).then(() => { toast('Этот текст больше не покажется. Можно ввести свой.'); loadLyrics(); }); }
      else if (c.dataset.ncmd === 'lyrics-tr') toggleTranslate();
      else if (c.dataset.ncmd === 'lyrics-search') lyricsSearchDialog(curTrack(), () => loadLyrics());
      else if (c.dataset.ncmd === 'lyrics-pick') invoke('pick_lrc').then((p) => { if (p) { meta.lrcFiles[curTrack().path] = p; saveMeta(); loadLyrics(); } });
    }
  });
  $('#now-cover').addEventListener('wheel', (e) => { e.preventDefault(); e.deltaY > 0 ? next() : prev(); }, { passive: false });

  initKino(); initMilk(); initPanel(); initTabs(); initPane();
  $('#now-clip').onclick = () => openClipMaker();

  // Мини-плеер: клик по обложке — открыть обычное окно с экраном воспроизведения.
  $('#mini-cover').addEventListener('dblclick', () => { setMini(false); openNow(); });
  // 1.32: ПКМ — скин, масштаб, «поверх окон»; кнопки и ручки скинов.
  $('#mini').addEventListener('contextmenu', (e) => miniMenu(e, setMini));
  bindMiniSkins(setMini);

  // Клавиатура
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#menu')) hideMenu(); }, true);
  window.addEventListener('blur', hideMenu);
  window.addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); if (S.nowOpen) closeNow(); else goBack(); } });
  window.addEventListener('beforeunload', flushNow);
  document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  // Чтобы пробел не «нажимал» последнюю кнопку повторно, снимаем с неё фокус после клика.
  document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) b.blur(); });
}

export async function playlistCmd(cmd, id) {
  const pl = meta.playlists.find((p) => p.id === id);
  if (!pl) return;
  if (cmd === 'play') playTracks(pl.tracks.map((p) => S.byPath.get(p)).filter(Boolean), 0);
  else if (cmd === 'rename') {
    const n = await promptModal('Переименовать плейлист', pl.name);
    if (n) { pl.name = n; saveMeta(); renderPlaylists(); if (S.view.name === 'playlist') render($('#content').scrollTop); }
  } else if (cmd === 'delete') {
    if (!(await confirmModal('Удалить плейлист?', `«${esc(pl.name)}» будет удалён. Сами треки останутся.`))) return;
    deletePlaylist(id);
    if (S.view.name === 'playlist' && S.view.param === id) go('tracks', null, { replace: true });
  }
}

/**
 * Выделение строк (2.1.1). Обычный щелчок — одна строка; add (Ctrl) — добавить или убрать; range (Shift) — всё от
 * прошлой отмеченной. S.sel — строка под стрелками, S.pick — все выделенные.
 */
export function selectRow(i, { add = false, range = false } = {}) {
  if (range && S.selFrom >= 0 && i >= 0) {
    S.pick = new Set();
    for (let k = Math.min(S.selFrom, i); k <= Math.max(S.selFrom, i); k++) S.pick.add(k);
    S.sel = i;
  } else if (add && i >= 0) {
    if (!S.pick.delete(i)) S.pick.add(i);
    S.sel = S.pick.has(i) ? i : [...S.pick].pop() ?? -1;
    S.selFrom = i;
  } else { S.sel = S.selFrom = i; S.pick = new Set(i >= 0 ? [i] : []); }
  for (const r of $$('.vlist > .row', $('#content'))) r.classList.toggle('sel', S.pick.has(+r.dataset.i));
  drawPickbar();
}
/** Выделенные треки по порядку на экране; без выделения — пусто. */
const pickedRows = () => [...S.pick].filter((i) => S.viewList[i]).sort((a, b) => a - b);
export const picked = () => pickedRows().map((i) => S.viewList[i]);
/** Их номера в самом плейлисте. */
export const pickedPlaces = () => pickedRows().map((i) => (S.viewCtx.idx ? S.viewCtx.idx[i] : i));

/** Delete: убрать выделенное из плейлиста, следующая строка остаётся под рукой. */
function deletePicked() {
  if (S.viewCtx.playlistId === undefined || !S.pick.size) return false;
  const at = removeFromPlaylist(S.viewCtx.playlistId, pickedPlaces());
  if (at >= 0 && S.viewList.length) selectRow(Math.min(at, S.viewList.length - 1));
  return true;
}

/**
 * ↑↓ (1.40.1): громкость — на экране плеера, в мини-плеере и с Ctrl. В списке стрелки ходят по трекам,
 * на остальных страницах прокручивают: раньше они там молча убавляли звук.
 */
function arrows(up, ctrl, shift) {
  if (ctrl || S.nowOpen || S.mini) stepVolume(up * 0.05);
  else if (!walkList(-up, false, shift)) glideBy($('#content'), -up * 90);
}

/** Стрелки в списке (1.40): выбранная строка едет, список прокручивается за ней. false — списка нет. */
export function walkList(step, edge = false, range = false) {
  const vl = S.vl, n = Math.min(S.viewList.length, vl ? vl.count ?? Infinity : 0);
  if (S.nowOpen || !n || !vl || !vl.box.isConnected || !vl.box.matches('.vlist')) return false;
  const c = $('#content'), b = c.getBoundingClientRect(), top = vl.box.getBoundingClientRect().top - b.top;
  // Ничего не выбрано — начинаем с первой строки, которая видна на экране.
  const first = Math.max(0, Math.ceil(((($('.tl-head', c) || {}).offsetHeight || 0) - top) / ROW));
  const i = edge ? (step < 0 ? 0 : n - 1) : clamp(S.sel < 0 ? first : S.sel + step, 0, n - 1);
  if (range && S.selFrom < 0) S.selFrom = i;
  selectRow(i, { range });
  // Сверху строку закрывает шапка списка, снизу у стеклянной панели — сама панель.
  const head = $('.tl-head', c), bar0 = $('.flt:is(.on, .find)', c), up = (head ? head.offsetHeight : 0) + (bar0 ? bar0.offsetHeight : 0) + 6, bar = $('#playerbar').getBoundingClientRect().top;
  const low = Math.min(c.clientHeight, bar - b.top) - 8, left = c.scrollTop;
  const from = glideGoal(c) - left, y = top + i * ROW - from;
  if (y < up) glideTo(c, left + from + y - up, { near: 1.5 });
  else if (y + ROW > low) glideTo(c, left + from + y + ROW - low, { near: 1.5 });
  return true;
}

export async function onContentClick(e) {
  const t = e.target;
  const rowEl = t.closest('.row');
  if (rowEl) {
    const i = +rowEl.dataset.i;
    const tr = S.viewList[i];
    if (e.shiftKey || e.ctrlKey) { selectRow(i, { range: e.shiftKey, add: e.ctrlKey && !e.shiftKey }); return; }
    const star = t.closest('[data-star]');
    if (star) { setRating(tr.path, +star.dataset.star); return; }
    if (t.closest('[data-act="fav"]')) { toggleFav(tr.path); return; }
    if (t.closest('.r-playbtn')) { playTracks(S.viewList, i); return; }
    // 1.36: щелчок по обложке в строке — трек играет, а обложка вырастает в экран плеера.
    const rc = t.closest('.r-cover');
    if (rc && !tr.missing) {
      setOrigin(rc);
      const cur = curTrack();
      if (cur && cur.path === tr.path) { if (!engine.playing) togglePlay(); } else playTracks(S.viewList, i);
      openNow();
      return;
    }
    selectRow(i);
    return;
  }

  const ycmd = t.closest('[data-ycmd]');
  if (ycmd) { yandexCmd(ycmd.dataset.ycmd); return; }
  const mp = t.closest('[data-magplay]');
  if (mp) { const x = S.byPath.get(mp.dataset.magplay), l = S.viewList.includes(x) ? S.viewList : [x]; if (x) playTracks(l, l.indexOf(x)); return; }
  const go_ = t.closest('[data-go]');
  const cmdEl = t.closest('[data-cmd]');
  if (cmdEl) {
    e.stopPropagation();
    const cmd = cmdEl.dataset.cmd, key = cmdEl.dataset.key;
    switch (cmd) {
      case 'play-all': playTracks(S.viewList, 0); break;
      case 'shuffle-all': if (S.viewList.length) playTracks(S.viewList, Math.floor(Math.random() * S.viewList.length), { shuffle: true }); break;
      case 'vinyl': { const a = S.albumByKey.get(key); if (a) startVinyl(a); break; }
      case 'mag': settings.magView = !settings.magView; saveSettings(); render(0); break;
      case 'capsules': capsulesDialog(); break;
      case 'search-all': S.searchAll = key; render($('#content').scrollTop); break;
      case 'play-album': { const a = S.albumByKey.get(key); if (a) playTracks(a.tracks, 0); break; }
      case 'smart-edit': smartEditor(key); break;
      case 'discover-more': discoverMore(); break;
      case 'proxy-apply': applyProxy(true); break;
      case 'mxm-check': mxmCheck(); break;
      case 'bpm-scan': if (BKQ.running) stopBk(); else { settings.bpmAuto = true; saveSettings(); scheduleBk(0); } setTimeout(() => render($('#content').scrollTop), 50); break;
      case 'smart-del': {
        const sl = meta.smartLists.find((x) => x.id === key);
        if (sl && await confirmModal('Удалить подборку?', `«${esc(sl.name)}» будет удалена. Треки останутся.`)) {
          meta.smartLists = meta.smartLists.filter((x) => x.id !== key);
          for (const g of settings.sidebar.groups) g.items = g.items.filter((it) => !(it.view === 'smartx' && it.param === key));
          saveMeta(); saveSidebar(); go('tracks', null, { replace: true });
        }
        break;
      }
      case 'relink': relinkDialog(true); break;
      case 'update-check': checkUpdates(true); break;
      case 'knobs-reset': { const { [settings.style]: _, ...rest } = settings.styleKnobs || {}; settings.styleKnobs = rest; afterSetting('styleKnobs'); break; }
      case 'tv-clear': settings.tvVideos = []; settings.tvMode = 0; afterSetting('tvVideos'); break;
      case 'hk-set': {
        cmdEl.textContent = tl('Нажми сочетание…');
        cmdEl.classList.add('rec');
        captureHotkey((v) => {
          if (v !== null) settings.hotkeys = { ...(settings.hotkeys || {}), [key]: v };
          afterSetting('hotkeys');
        });
        break;
      }
      case 'milk': if (curTrack()) { openNow(); toggleMilk(true); } else toast('Сначала включи песню'); break;
      case 'hk-reset': settings.hotkeys = {}; afterSetting('hotkeys'); break;
      case 'game-test': gameNotify(curTrack() ? 'track' : 'volume', true); break;
      case 'm3u-import': importM3u(); break;
      case 'pl-export': exportPlaylistM3u(key); break;
      case 'lfm-connect': connectLastfm(() => render($('#content').scrollTop)); break;
      case 'lfm-disconnect': disconnectLastfm(); render($('#content').scrollTop); break;
      case 'lb-connect': connectListenBrainz($('#lb-token') && $('#lb-token').value, () => render($('#content').scrollTop)); break;
      case 'ym-login': ymLogin(); break;
      case 'ym-logout': await ymLogout(); render($('#content').scrollTop); break;
      case 'lb-disconnect': disconnectListenBrainz(); render($('#content').scrollTop); break;
      case 'scrobble-flush': {
        const n = pendingScrobbles();
        await flushScrobbles();
        const left = pendingScrobbles();
        toast(left ? `Не отправлено: ${left}. Попробую позже.` : `Отправлено: ${n}`);
        render($('#content').scrollTop);
        break;
      }
      case 'lrc-folder': {
        const p = await invoke('pick_folder').catch(() => null);
        if (p) { settings.lyricsFolder = p; saveSettings(); await indexLrcFolder(); render($('#content').scrollTop); toast(`Найдено текстов: ${S.lrcIndex ? S.lrcIndex.size : 0}`); }
        break;
      }
      case 'lrc-folder-clear': settings.lyricsFolder = ''; S.lrcIndex = null; saveSettings(); render($('#content').scrollTop); break;
      case 'sync-export': exportSync(); break;
      case 'sync-import': importSync(); break;
      case 'rg-scan': rgScanAll(); break;
      case 'play-folder': { const f = S.folders.find((x) => x.path === key); if (f) playTracks(f.tracks, 0); break; }
      case 'folder-view': settings.folderView = key; saveSettings(); render(); break;
      case 'add-folder': addFolder(); break;
      case 'rescan': scan(); break;
      case 'rm-folder': settings.folders.splice(+cmdEl.dataset.i, 1); saveSettings(); watchFolders(); render($('#content').scrollTop); scan(); break;
      case 'add-excl': {
        const p = await invoke('pick_folder').catch(() => null);
        if (p && !settings.excluded.includes(p)) { settings.excluded.push(p); saveSettings(); render($('#content').scrollTop); scan(); }
        break;
      }
      case 'rm-excl': settings.excluded.splice(+cmdEl.dataset.i, 1); saveSettings(); render($('#content').scrollTop); scan(); break;
      case 'open-eq': openEq(); break;
      case 'ear-test': openEarTest(); break;
      case 'blind-test': openBlind(); break;
      case 'noise': flipNoise(); break;
      case 'short-nav': toggleShortNav(); render($('#content').scrollTop); break;
      case 'kar-kim': case 'kar-fast': case 'kar-clear': case 'kar-gpu': karaokeCmd(cmd); break;
      case 'backup-save':
        flushNow();
        try { await (window.__glowFlush && window.__glowFlush()); if (await invoke('backup_save')) toast('Резервная копия сохранена'); } catch (e2) { toast(`Не удалось сохранить: ${e2}`); }
        break;
      case 'backup-restore':
        if (!(await confirmModal('Восстановить из копии?', 'Текущие настройки, плейлисты, избранное и свои стили заменятся данными из файла. Прежние останутся в .bak-файлах.', 'Выбрать файл'))) break;
        try {
          if (await invoke('backup_restore', { auto: key === 'auto' })) { window.__glowStop = true; saver.stop = true; toast('Восстановлено, перезапускаю…'); setTimeout(() => location.reload(), 600); }
        } catch (e2) { toast(`Не удалось восстановить: ${e2}`); }
        break;
      case 'tips-tour': startTour(); break;
      case 'wx-city': {
        const r = cmdEl.getBoundingClientRect();
        pickCity($('#wx-city').value.trim(), r.left - 160, r.bottom + 6, () => { if (S.view.name === 'settings') render($('#content').scrollTop); });
        break;
      }
      case 'nav-edit': if (settings.sidebar.mode === 'hidden') settings.sidebar.mode = 'full'; startNavEdit(); break;
      case 'style-new': editor.open({ base: settings.style }); break;
      case 'style-import': importStyle(); break;
      case 'style-pic': openPicture(); break;
      case 'genre-reset': settings.genreMap = {}; afterSetting('genreMap'); break;
      case 'vprof-apply': applyProfile(key); render($('#content').scrollTop); break;
      case 'vprof-save': await saveCurrent(); render($('#content').scrollTop); break;
      case 'vprof-import': await importProfile(); render($('#content').scrollTop); break;
      case 'vprof-export': exportProfile(key); break;
      case 'vprof-del': await removeProfile(key); render($('#content').scrollTop); break;
      case 'reveal-folder': {
        const f = S.folders.find((x) => x.path === key);
        if (f && f.tracks[0]) invoke('reveal', { path: f.tracks[0].path });
        break;
      }
      case 'clear-history':
        if (await confirmModal('Очистить историю?', 'Счётчики прослушиваний и статистика останутся.', 'Очистить')) { meta.history = []; saveMeta(); render(); }
        break;
      case 'pl-rename': playlistCmd('rename', key); break;
      case 'pl-delete': playlistCmd('delete', key); break;
      default: break;
    }
    return;
  }
  if (go_) { go(go_.dataset.go, go_.dataset.key); return; }

  const sty = t.closest('[data-style]');
  if (sty) { useStyle(sty.dataset.style); return; }
  const rare = e.target.closest('[data-rare]');
  if (rare) { previewRare(rare.dataset.rare); return; }
  const gm = t.closest('[data-glowmode]');
  if (gm) { setGlowMode(gm.dataset.glowmode); return; }
  const sm = t.closest('[data-setmode]');
  if (sm) { setSettingsMode(sm.dataset.setmode); return; }
  const am = t.closest('[data-accent-mode]');
  if (am) { settings.accentMode = am.dataset.accentMode; afterSetting('accentMode'); return; }
  const nm = t.closest('[data-navmode]');
  if (nm) { setNavMode(nm.dataset.navmode); render($('#content').scrollTop); return; }
  const um = t.closest('[data-umore]');
  if (um) { const r = um.getBoundingClientRect(); userStyleMenu(um.dataset.umore, r.left, r.bottom + 4); return; }
  const ai = t.closest('[data-appicon]');
  if (ai) {
    settings.appIcon = ai.dataset.appicon;
    saveSettings();
    setAppIcon(settings.appIcon, true);
    render($('#content').scrollTop);
    return;
  }
  const ms = t.closest('[data-md3seed]');
  if (ms) { settings.md3Seed = ms.dataset.md3seed; afterSetting('md3Seed'); return; }
  const cb = t.closest('[data-cols]');
  if (cb) { const r = cb.getBoundingClientRect(); colsMenu(r.left, r.bottom + 6); return; }
  const co = t.closest('[data-col]');
  const dk = t.closest('[data-desk]');
  if (dk) { toDesk(dk.dataset.desk); return; }
  if (co) { if (co.dataset.col) flipCol(co.dataset.col); else settings.trackCols = null; afterSetting('trackCols'); return; }
  const il = t.closest('.inst-lamps [data-inst]');
  if (il) { const k = il.dataset.inst, off = settings.instOff || []; settings.instOff = off.includes(k) ? off.filter((x) => x !== k) : [...off, k]; afterSetting('instOff'); return; }
  const mk = t.closest('[data-milkid]');
  if (mk) {
    const k = mk.dataset.milkid, off = settings.milkOff || [], now = off.includes(k) ? off.filter((x) => x !== k) : [...off, k];
    if (now.length >= MILK_IDS.length) toast('Хотя бы одна сцена нужна'); else { milkOffList(now); afterSetting('milkOff'); }
    return;
  }
  const ac = t.closest('[data-accent]');
  if (ac) { settings.customAccent = ac.dataset.accent; if (settings.accentMode === 'cover') settings.accentMode = 'custom'; afterSetting('customAccent'); return; }
  const tg = t.closest('[data-toggle]');
  if (tg && tg.dataset.toggle === 'milkBack') { settings.backdrop = settings.backdrop === 'milk' ? DEFAULTS.backdrop : 'milk'; afterSetting('backdrop'); return; }
  if (tg) { const k = tg.dataset.toggle; settings[k] = !settings[k]; afterSetting(k); }
}

export function onKey(e) {
  const typing = e.target.matches('input, textarea, select');
  // Экран видео (1.26) — свои клавиши, пока не открыто меню или окно.
  if (!typing && $('#menu').classList.contains('hidden') && !topModal() && videoKey(e)) return;
  // Быстрый поиск (1.38): из любого места, даже когда курсор в поле ввода.
  if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'Space' && settings.voice) { e.preventDefault(); voiceListen(); return; }
  if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyK') { e.preventDefault(); togglePalette(); return; }
  // Вкладки, второе окно и рабочие места (2.5) — тоже отовсюду, но не поверх открытого окна.
  if (!S.mini && !topModal() && !S.navEdit && (tabKey(e) || deskKey(e))) { e.preventDefault(); hideMenu(); return; }
  if (e.key === 'Escape') {
    if (!$('#menu').classList.contains('hidden')) { hideMenu(); return; }
    const m = topModal();
    if (m) { m._close(); return; }
    if (karaokeOpen()) { closeKaraoke(); return; }
    if (placesOpen()) { closePlaces(); return; }
    if (kinoOn()) { toggleKino(false); return; }
    if (milkOn()) { toggleMilk(false); return; }
    if (S.nowOpen) { closeNow(); return; }
    if (S.mini) return;
    if (typing) e.target.blur();
    else if (paneKey(e)) return;
    else if (closePeek()) return;
    else if (S.sel >= 0 || S.pick.size) selectRow(-1);
    else if (gridPicked()) selectCard(-1);
    else if (!settingsBack()) leaveInside();
    return;
  }
  const ctrlF = e.ctrlKey && !e.altKey && e.code === 'KeyF';
  if ((typing && !(ctrlF && e.target.classList.contains('flt-in'))) || topModal()) return;
  if (paneKey(e)) { e.preventDefault(); return; }
  if (peekKey(e)) return;
  if (e.altKey && (e.code === 'ArrowLeft' || e.code === 'Backspace')) { e.preventDefault(); if (S.nowOpen) closeNow(); else goBack(); return; }
  const k = e.key.toLowerCase();
  // Ctrl+F — по открытому списку, а на страницах без списка или ещё раз из поля — общий поиск.
  if (e.ctrlKey && (k === 'f' || k === 'а')) { e.preventDefault(); if (!e.shiftKey && openFilter()) return; $('#search').focus(); $('#search').select(); return; }
  if (e.ctrlKey && !e.shiftKey && e.code === 'KeyZ') { e.preventDefault(); undoLast(); return; }
  if (e.ctrlKey && (k === 'b' || k === 'и')) { e.preventDefault(); toggleNav(); return; }
  // Выделить весь список.
  if (e.ctrlKey && e.code === 'KeyA') {
    const n = S.vl && !S.nowOpen && S.vl.box.matches('.vlist') ? Math.min(S.viewList.length, S.vl.count) : 0;
    e.preventDefault();
    if (n) { S.selFrom = 0; selectRow(n - 1, { range: true }); }
    return;
  }
  switch (e.code) {
    case 'Space': e.preventDefault(); togglePlay(); break;
    case 'ArrowRight': e.preventDefault(); e.ctrlKey ? next() : engine.seek(engine.time + 5); break;
    case 'ArrowLeft': e.preventDefault(); e.ctrlKey ? prev() : engine.seek(engine.time - 5); break;
    case 'ArrowUp': case 'ArrowDown': { e.preventDefault(); arrows(e.code === 'ArrowUp' ? 1 : -1, e.ctrlKey, e.shiftKey); break; }
    case 'KeyM': toggleMute(true); break;
    case 'KeyL': toggleFav(curTrack() && curTrack().path); break;
    case 'KeyS': toggleShuffle(); break;
    case 'KeyR': cycleRepeat(); break;
    case 'KeyQ': toggleQueue(); break;
    case 'KeyN': if (S.nowOpen) closeNow(); else if (curTrack()) openNow(); break;
    case 'KeyT': if (kinoOn()) toggleKino(false); else if (curTrack()) { if (!S.nowOpen) openNow(); toggleKino(true); } break;
    case 'KeyF': if (bigOn()) kinoFs(); break;
    case 'KeyG': if (milkOn()) toggleMilk(false); else if (curTrack()) { if (!S.nowOpen) openNow(); toggleMilk(true); } break;
    case 'KeyC': if (!e.ctrlKey && curTrack()) openClipMaker(); break;
    case 'BracketLeft': case 'BracketRight': if (milkOn()) milkStep(e.code === 'BracketLeft' ? -1 : 1); break;
    case 'KeyP': if (milkOn()) lockMilk(); break;
    case 'KeyK': setKaraoke(!karaokeOn(), true); break;
    case 'KeyV': if (curTrack()) openClip(curTrack()); break;
    case 'PageUp': case 'PageDown': if (walkList((e.code === 'PageUp' ? -1 : 1) * 8, false, e.shiftKey)) e.preventDefault(); break;
    case 'Home': case 'End': if (walkList(e.code === 'Home' ? -1 : 1, true, e.shiftKey)) e.preventDefault(); break;
    case 'Enter': if (S.nowOpen) break; if (S.pick.size > 1) playTracks(picked(), 0); else if (S.sel >= 0 && S.viewList[S.sel]) playTracks(S.viewList, S.sel); break;
    case 'Delete': if (!S.nowOpen && deletePicked()) e.preventDefault(); break;
    case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5':
      if (curTrack()) { setRating(curTrack().path, +e.code.slice(5)); toast(`Оценка: ${'★'.repeat(meta.ratings[curTrack().path] || 0) || 'снята'}`, 1200); }
      break;
    default: break;
  }
}

