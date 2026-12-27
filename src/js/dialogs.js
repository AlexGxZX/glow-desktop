// Glow для ПК — dialogs.js (часть интерфейса, вынесена из main.js).

import { I } from './icons.js';
import { addToQueue, loadLyrics, next, playNext, playTracks, renderQueue, setRating, toggleFav, updateNowPlaying } from './player.js';
import { row } from './settings.js';
import { addToPlaylist, newPlaylist } from './sidebar.js';
import { sealDialog } from './capsule.js';
import { S, curTrack, favs, isFav, meta, saveMeta, saveSettings, setLibrary, settings, track } from './state.js';
import { coverHtml, refreshTheme, starsHtml } from './ui.js';
import { $, $$, UNKNOWN_ARTIST, clamp, esc, fmt, invoke, toast, tracksWord } from './util.js';
import { go, render } from './views.js';
import { openCard } from './npcard.js';
import { openClipMaker } from './clip.js';
import { clipFor, openClip } from './video.js';
import { dropMotion, motionOf, pickMotion } from './motion.js';
import { pickOnlineCover } from './online.js';
import { karaokeBusy, karaokeStop, prepareKaraoke } from './karaoke.js';
import { ymFind, ymSignedIn, ymTrackMenuCmd, ymTrackMenuItems } from './yandex.js';
import { bye, fadeHide, show } from './glide.js';
import { removeFromPlaylist } from './sidebar.js';
import { COLS, colName, colsOn, flipCol } from './cols.js';

// ================= Меню =================

/** Подменю «Анимированная обложка» (1.37): для трека t или для всего альбома. */
export const motionMenu = (t, albumOnly) => `<div class="submenu"><button class="mi">${I.clip}<span class="grow">Анимированная обложка</span>${I.right}</button>
      <div class="menu">${albumOnly ? '' : `<button class="mi" data-m="mo-track">${I.plus}Выбрать для трека…</button>`}
      ${t._album ? `<button class="mi" data-m="mo-album">${I.album}Выбрать для альбома…</button>` : ''}
      ${motionOf(t) ? `<div class="mi-sep"></div><button class="mi" data-m="mo-off">${I.trash}Вернуть обычную</button>` : ''}</div></div>`;
export function motionCmd(cmd, t) {
  if (cmd === 'mo-off') dropMotion(t);
  else pickMotion(t, cmd === 'mo-album');
}

export let menuHandler = null;
export function showMenu(html, x, y, handler) {
  const m = $('#menu');
  m.innerHTML = html;
  show(m);
  menuHandler = handler;
  // offsetWidth/Height — без учёта анимации появления (она чуть уменьшает меню).
  const r = { width: m.offsetWidth, height: m.offsetHeight };
  m.style.left = `${clamp(x, 6, window.innerWidth - r.width - 6)}px`;
  m.style.top = `${clamp(y, 6, window.innerHeight - r.height - 6)}px`;
  // Подменю открываем влево, если справа не хватает места.
  const flip = x + r.width * 2 + 10 > window.innerWidth;
  for (const sm of $$('.submenu > .menu', m)) { sm.style.left = flip ? 'auto' : ''; sm.style.right = flip ? '100%' : ''; }
}
/** Какие столбцы показывать в списке треков (2.1). Меню остаётся открытым: столбцы выбирают по нескольку сразу. */
export function colsMenu(x, y) {
  const on = colsOn(), html = `<div class="mi-cap overline">Столбцы</div>${COLS.map(([id]) => `<button class="mi" data-m="${id}" data-keep><span class="mi-ck">${on.includes(id) ? I.check : ''}</span><span class="grow">${colName(id)}</span></button>`).join('')}<div class="mi-sep"></div><button class="mi" data-m="reset">${I.refresh}Как было</button>`;
  showMenu(html, x, y, (cmd, it) => {
    if (it) { flipCol(cmd); $('.mi-ck', it).innerHTML = colsOn().includes(cmd) ? I.check : ''; } else settings.trackCols = null;
    saveSettings(); S.vl && S.vl.refresh();
  });
}
export function hideMenu() { fadeHide($('#menu')); menuHandler = null; }

$('#menu').addEventListener('click', (e) => {
  const star = e.target.closest('[data-star]');
  const it = e.target.closest('[data-m]');
  if (!star && !it) return;
  const h = menuHandler;
  // Пункты с галочками меню не закрывают: их нажимают по нескольку подряд.
  if (it && it.dataset.keep !== undefined) { h(it.dataset.m, it); return; }
  hideMenu();
  if (h) h(star ? `rate:${star.dataset.star}` : it.dataset.m);
});

export function trackMenu(e, t, ctx = {}) {
  e.preventDefault();
  if (t.missing && ctx.playlistId === undefined) return;
  const fav = isFav(t.path);
  const pls = meta.playlists.map((p) => `<button class="mi" data-m="pl:${esc(p.id)}">${I.playlist}<span class="grow">${esc(p.name)}</span></button>`).join('');
  const html = `
    ${t.missing ? '' : `<button class="mi" data-m="play">${I.play}Воспроизвести</button>
    <button class="mi" data-m="next">${I.next}Играть следующим</button>
    <button class="mi" data-m="queue">${I.queue}Добавить в очередь</button>
    <div class="submenu"><button class="mi">${I.playlist}<span class="grow">В плейлист</span>${I.right}</button>
      <div class="menu"><button class="mi" data-m="pl-new">${I.plus}Новый плейлист</button>${pls ? '<div class="mi-sep"></div>' + pls : ''}</div></div>
    <button class="mi" data-m="fav">${fav ? I.heartFill : I.heart}${t.ym ? (fav ? 'Убрать лайк в Яндексе' : 'Лайк в Яндексе') : fav ? 'Убрать из избранного' : 'В избранное'}</button>
    <div class="mi-stars">Оценка ${starsHtml(meta.ratings[t.path] || 0)}</div>
    <div class="mi-sep"></div>
    ${karaokeBusy() ? `<button class="mi" data-m="kar-off">${I.mic}Выключить караоке</button>` : ''}
    ${t.ym ? ymTrackMenuItems(t) : `${t._album ? `<button class="mi" data-m="album">${I.album}Перейти к альбому</button>` : ''}
    <button class="mi" data-m="artist">${I.artist}Перейти к исполнителю</button>
    ${settings.ymOn && ymSignedIn() ? `<button class="mi" data-m="ym-find">${I.ymwave}Найти в Яндекс Музыке</button>` : ''}`}
    ${t.ym || t.missing || !S.byPath.has(t.path) ? '' : `<button class="mi" data-m="similar">${I.smart}Похожие песни</button>${t.cue ? '' : `<button class="mi" data-m="guess">${I.mag}Узнать песню по звуку</button>`}`}
    ${t.ym ? '' : `<button class="mi" data-m="tags">${I.edit}Изменить название и обложку…</button>${t.missing ? '' : `${motionMenu(t)}<button class="mi" data-m="kar-prep">${I.mic}Подготовить для караоке</button>`}`}
    <button class="mi" data-m="lyrics">${I.lyrics}Текст песни…</button>
    ${t.ym || t.missing || !S.byPath.has(t.path) || S.external.has(t.path) ? '' : `<button class="mi" data-m="capsule">${I.timer}В капсулу времени…</button>`}
    ${t.missing ? '' : `<button class="mi" data-m="card">${I.postcard}Карточка для сторис…</button>`}
    ${t.missing || t.ym ? '' : `<button class="mi" data-m="shoot">${I.cam}Снять клип…</button>`}
    ${clipFor(t) ? `<button class="mi" data-m="clip">${I.clip}Смотреть клип</button>` : ''}
    ${t.ym ? '' : `<button class="mi" data-m="info">${I.info}Информация о файле</button>
    <button class="mi" data-m="reveal">${I.folder}Показать в папке</button>`}`}
    ${ctx.playlistId !== undefined ? `<div class="mi-sep"></div><button class="mi" data-m="pl-remove">${I.trash}Убрать из плейлиста</button>` : ''}`;
  showMenu(html, e.clientX, e.clientY, async (cmd) => {
    if (cmd === 'play' && ctx.play) ctx.play();
    else if (cmd === 'play') {
      const i = S.viewList.indexOf(ctx.viewItem || t);
      playTracks(S.viewList.length && i >= 0 ? S.viewList : [t], Math.max(0, i));
    } else if (cmd === 'clip') openClip(t);
    else if (cmd.startsWith('ym-') && t.ym && ymTrackMenuCmd(cmd, t)) { /* 1.34: волна, альбом, исполнитель */ }
    else if (cmd === 'ym-find') ymFind(t);
    else if (cmd === 'next') playNext([t.path]);
    else if (cmd === 'queue') addToQueue([t.path]);
    else if (cmd === 'pl-new') await newPlaylist([t.path]);
    else if (cmd.startsWith('pl:')) addToPlaylist(cmd.slice(3), [t.path]);
    else if (cmd === 'fav') toggleFav(t.path);
    else if (cmd.startsWith('rate:')) setRating(t.path, +cmd.slice(5));
    else if (cmd === 'album') go('album', t._album);
    else if (cmd === 'artist') go('artist', t.artist || UNKNOWN_ARTIST);
    else if (cmd === 'similar') go('similar', t.path);
    else if (cmd === 'guess') import('./tidy.js').then((m) => m.guessOne(t));
    else if (cmd === 'lyrics') lyricsEditor(t);
    else if (cmd === 'card') openCard(t);
    else if (cmd === 'shoot') openClipMaker(t);
    else if (cmd === 'capsule') sealDialog(t);
    else if (cmd === 'kar-prep') prepareKaraoke([t]);
    else if (cmd === 'kar-off') karaokeStop();
    else if (cmd.startsWith('mo-')) motionCmd(cmd, t);
    else if (cmd === 'tags') tagEditor([t]);
    else if (cmd === 'info') fileInfo(t);
    else if (cmd === 'reveal') invoke('reveal', { path: t.path });
    else if (cmd === 'pl-remove') {
      if (ctx.index !== undefined) removeFromPlaylist(ctx.playlistId, ctx.index);
    }
  });
}

/** Меню для нескольких выделенных треков (2.1.1). */
export function manyMenu(e, list, ctx = {}) {
  e.preventDefault();
  const ok = list.filter((t) => !t.missing), paths = ok.map((t) => t.path), away = ok.filter((t) => !isFav(t.path));
  const pls = meta.playlists.filter((p) => p.id !== ctx.playlistId).map((p) => `<button class="mi" data-m="pl:${esc(p.id)}">${I.playlist}<span class="grow">${esc(p.name)}</span></button>`).join('');
  showMenu(`<div class="mi-cap overline">${tracksWord(list.length)}</div>
    ${ok.length ? `<button class="mi" data-m="play">${I.play}Воспроизвести</button><button class="mi" data-m="next">${I.next}Играть следующим</button>
    <button class="mi" data-m="queue">${I.queue}Добавить в очередь</button>
    <div class="submenu"><button class="mi">${I.playlist}<span class="grow">В плейлист</span>${I.right}</button>
      <div class="menu"><button class="mi" data-m="pl-new">${I.plus}Новый плейлист</button>${pls ? '<div class="mi-sep"></div>' + pls : ''}</div></div>
    <button class="mi" data-m="fav">${away.length ? I.heart : I.heartFill}${away.length ? 'В избранное' : 'Убрать из избранного'}</button>` : ''}
    ${ctx.playlistId !== undefined ? `<div class="mi-sep"></div><button class="mi" data-m="pl-remove">${I.trash}Убрать из плейлиста</button>` : ''}`, e.clientX, e.clientY, (cmd) => {
    if (cmd === 'play') playTracks(ok, 0);
    else if (cmd === 'next') playNext(paths);
    else if (cmd === 'queue') addToQueue(paths);
    else if (cmd === 'pl-new') newPlaylist(paths);
    else if (cmd.startsWith('pl:')) addToPlaylist(cmd.slice(3), paths);
    else if (cmd === 'fav') for (const t of away.length ? away : ok) toggleFav(t.path);
    else if (cmd === 'pl-remove') removeFromPlaylist(ctx.playlistId, ctx.idx);
  });
}

// ================= Модальные окна =================

export function openModal(html, { wide = false, onClose } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal${wide ? ' wide' : ''}">${html}</div>`;
  // Гаснущее окно остаётся последним: поиск по id находит сначала новое.
  $('#modal-root').insertBefore(back, $('#modal-root > .out'));
  const close = () => {
    if (back.classList.contains('out')) return;
    back.classList.add('out');
    bye(back, 140, { opacity: 0 });
    onClose && onClose();
  };
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  back._close = close;
  $$('[data-close]', back).forEach((b) => b.addEventListener('click', close));
  return { el: back.firstElementChild, close };
}
export function topModal() { const all = $$('.modal-back:not(.out)'); return all[all.length - 1]; }

export function promptModal(title, value = '', placeholder = '') {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal(`<div class="modal-head"><div class="heading">${esc(title)}</div></div>
      <input class="field" id="pm-in" value="${esc(value)}" placeholder="${esc(placeholder)}" spellcheck="false">
      <div class="modal-foot"><button class="btn" data-close>Отмена</button><button class="btn primary" id="pm-ok">Готово</button></div>`,
    { onClose: () => { if (!done) resolve(null); } });
    const inp = $('#pm-in', m.el);
    inp.focus(); inp.select();
    const ok = () => { const v = inp.value.trim(); if (!v) return; done = true; m.close(); resolve(v); };
    $('#pm-ok', m.el).addEventListener('click', ok);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
  });
}

export function confirmModal(title, text, okText = 'Удалить') {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal(`<div class="modal-head"><div class="heading">${esc(title)}</div></div><div class="muted">${text}</div>
      <div class="modal-foot"><button class="btn" data-close>Отмена</button><button class="btn primary" id="cm-ok">${esc(okText)}</button></div>`,
    { onClose: () => { if (!done) resolve(false); } });
    $('#cm-ok', m.el).addEventListener('click', () => { done = true; m.close(); resolve(true); });
  });
}

export function fileInfo(t) {
  const rows = [
    ['Название', t.title], ['Исполнитель', t.artist], ['Альбом', t.album], ['Исполнитель альбома', t.album_artist],
    ['Жанр', t.genre], ['Год', t.year], ['Номер', t.track_no ? `${t.disc_no ? t.disc_no + '-' : ''}${t.track_no}` : ''],
    ['Длительность', fmt(t.duration)], ['Формат', t.format],
    ['Частота', t.sample_rate ? `${(t.sample_rate / 1000).toFixed(1)} кГц` : ''],
    ['Разрядность', t.bit_depth ? `${t.bit_depth} бит` : ''],
    ['Каналы', t.channels ? (t.channels === 1 ? 'Моно' : t.channels === 2 ? 'Стерео' : t.channels) : ''],
    ['Битрейт', t.bitrate ? `${t.bitrate} кбит/с` : ''], ['Размер', t.size ? `${(t.size / 1048576).toFixed(1)} МБ` : ''],
    ['ReplayGain трека', t.rg_track], ['ReplayGain альбома', t.rg_album],
    ['Прослушиваний', meta.plays[t.path] || 0], ['Путь', t.path],
  ].filter(([, v]) => v !== '' && v !== undefined && v !== null);
  const m = openModal(`<div class="modal-head"><div class="heading">Информация о файле</div><button class="icon-btn" data-close>${I.close}</button></div>
    <div class="kv">${rows.map(([k, v]) => `<div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>`).join('')}</div>
    <div class="modal-foot"><button class="btn" id="fi-reveal">${I.folder}Показать в папке</button></div>`);
  $('#fi-reveal', m.el).addEventListener('click', () => invoke('reveal', { path: t.path }));
  freshTags(t);
}

/** Теги поменяли в другой программе, а дата файла прежняя: сканирование этого не видит. Спрашиваем сам файл (2.2). */
export async function freshTags(t) {
  if (!t || t.ym || t.missing || t.path.includes('|')) return;
  const upd = await invoke('reread_track', { path: t.path }).catch(() => null);
  if (!upd || !upd.path) return;
  const all = S.full || S.tracks, i = all.findIndex((x) => x.path === upd.path);
  if (i < 0) return;
  all[i] = upd;
  setLibrary(all);
  updateNowPlaying();
  if (S.vl) render($('#content').scrollTop);
}

/**
 * Редактор тегов. Для одного трека — название, исполнитель, альбом и т. д.;
 * для альбома — общие поля, которые записываются во все его треки.
 * Всё пишется прямо в файлы, поэтому видно и в других плеерах.
 */
// Буфер обложек внутри Glow: путь к картинке, скопированной в окне «Название и обложка».
let coverClip = null;

/** Картинка из буфера Windows → JPEG до 1500 px в папке обложек. Возвращает путь или null. */
async function saveClipboardImage(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1500 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close && bmp.close();
  const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  if (!out) return null;
  const data = Array.from(new Uint8Array(await out.arrayBuffer()));
  return invoke('save_cover_bytes', { data });
}

/** Прочитать картинку из буфера Windows (без Ctrl+V). null — картинки нет или нет доступа. */
async function systemClipboardImage() {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((x) => x.startsWith('image/'));
      if (type) return await saveClipboardImage(await item.getType(type));
    }
  } catch { /* нет доступа к буферу */ }
  return null;
}

export function tagEditor(tracks, album = false) {
  tracks = tracks.filter((t) => !t.missing);
  if (!tracks.length) return;
  const t = tracks[0];
  let newCover = null, removeCover = false;
  const field = (key, label, val, type = 'text') => `<label class="tg-field"><span class="caption">${label}</span><input class="field" data-tag="${key}" type="${type}" value="${esc(val ?? '')}" spellcheck="false"></label>`;
  const fields = album
    ? field('album', 'Альбом', t.album) + field('album_artist', 'Исполнитель альбома', t.album_artist || t.artist)
      + `<div class="tg-two">${field('year', 'Год', t.year)}${field('genre', 'Жанр', t.genre)}</div>`
    : field('title', 'Название', t.title) + field('artist', 'Исполнитель', t.artist) + field('album', 'Альбом', t.album)
      + field('album_artist', 'Исполнитель альбома', t.album_artist)
      + `<div class="tg-three">${field('genre', 'Жанр', t.genre)}${field('year', 'Год', t.year)}${field('track_no', 'Номер', t.track_no || '', 'number')}</div>`;
  const m = openModal(`<div class="modal-head"><div class="heading">${album ? `Альбом · ${tracksWord(tracks.length)}` : 'Название и обложка'}</div><button class="icon-btn" data-close>${I.close}</button></div>
    <div class="tg-wrap">
      <div class="tg-cover-col">
        <button class="tg-cover" id="tg-cover" title="Выбрать картинку">${coverHtml(t.cover, true)}<span class="tg-cover-hint">${I.edit}Сменить</span></button>
        <button class="btn-text" id="tg-online">${I.globe}Найти в интернете</button>
        <div class="tg-clip">
          <button class="btn-text" id="tg-copy" title="Запомнить обложку, чтобы вставить её в другой трек">Копировать</button>
          <button class="btn-text" id="tg-paste" title="Вставить обложку, скопированную в Glow. Картинку из буфера Windows — Ctrl+V">Вставить</button>
        </div>
        <button class="btn-text" id="tg-nocover">Убрать обложку</button>
      </div>
      <div class="tg-fields">${fields}</div>
    </div>
    <div class="caption" style="margin-top:14px">Изменения записываются в теги ${album ? 'всех файлов альбома' : 'файла'}: новое название и обложку увидят Проводник, телефон и другие плееры.</div>
    <div class="modal-foot"><button class="btn" data-close>Отмена</button><button class="btn primary" id="tg-save">${I.check}Сохранить</button></div>`, { wide: true });
  const el = m.el;
  const showCover = (p) => {
    newCover = p; removeCover = false;
    $('#tg-cover', el).innerHTML = `${coverHtml(p, true)}<span class="tg-cover-hint">${I.edit}Сменить</span>`;
  };
  $('#tg-copy', el).addEventListener('click', () => {
    const cur = removeCover ? null : (newCover || t.cover);
    if (!cur) { toast('Здесь нет обложки — копировать нечего'); return; }
    coverClip = cur;
    toast('Обложка скопирована. Открой другой трек и нажми «Вставить»');
  });
  $('#tg-paste', el).addEventListener('click', async () => {
    if (coverClip) { showCover(coverClip); return; }
    const p = await systemClipboardImage();
    if (p) showCover(p);
    else toast('Буфер пуст: нажми «Копировать» у другого трека или скопируй картинку и нажми Ctrl+V', 5000);
  });
  // Ctrl+V в окне: картинка из буфера Windows. Текст в поля вставляется как обычно.
  const onPaste = async (ev) => {
    if (!document.contains(el)) { document.removeEventListener('paste', onPaste); return; }
    const item = [...(ev.clipboardData?.items || [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
    if (!item) return;
    ev.preventDefault();
    const p = await saveClipboardImage(item.getAsFile()).catch(() => null);
    if (p) showCover(p); else toast('Не удалось вставить картинку');
  };
  document.addEventListener('paste', onPaste);
  $('#tg-cover', el).addEventListener('click', async () => {
    const p = await invoke('pick_cover').catch(() => null);
    if (!p) return;
    newCover = p; removeCover = false;
    $('#tg-cover', el).innerHTML = `${coverHtml(p, true)}<span class="tg-cover-hint">${I.edit}Сменить</span>`;
  });
  $('#tg-online', el).addEventListener('click', async () => {
    const p = await pickOnlineCover(t.album_artist || t.artist, t.album || (album ? '' : t.title));
    if (!p) return;
    newCover = p; removeCover = false;
    $('#tg-cover', el).innerHTML = `${coverHtml(p, true)}<span class="tg-cover-hint">${I.edit}Сменить</span>`;
  });
  $('#tg-nocover', el).addEventListener('click', () => {
    newCover = null; removeCover = true;
    $('#tg-cover', el).innerHTML = `<div class="ph">${I.music}</div><span class="tg-cover-hint">${I.edit}Выбрать</span>`;
  });
  $('#tg-save', el).addEventListener('click', async () => {
    const edit = { cover: newCover, remove_cover: removeCover };
    for (const inp of $$('[data-tag]', el)) {
      const k = inp.dataset.tag;
      const orig = k === 'track_no' ? String(t.track_no || '') : String(t[k] ?? '');
      if (album || inp.value !== orig) edit[k] = k === 'track_no' ? (parseInt(inp.value, 10) || 0) : inp.value;
    }
    const btn = $('#tg-save', el);
    btn.disabled = true;
    let done = 0, failed = 0, lastErr = '';
    for (const tr of tracks) {
      btn.textContent = tracks.length > 1 ? `Записываю ${done + 1} / ${tracks.length}…` : 'Записываю…';
      try {
        const upd = await invoke('write_tags', { path: tr.path, edit });
        const i = S.tracks.findIndex((x) => x.path === tr.path);
        if (i >= 0) S.tracks[i] = upd;
        done++;
      } catch (e) { failed++; lastErr = String(e); }
    }
    m.close();
    setLibrary(S.full || S.tracks);
    render($('#content').scrollTop);
    updateNowPlaying();
    refreshTheme();
    renderQueue();
    if (failed) toast(`Не удалось записать ${failed} из ${tracks.length}: ${lastErr}`, 5000);
    else toast(album ? `Альбом обновлён: ${tracksWord(done)}` : 'Теги записаны в файл');
  });
}

export async function lyricsEditor(t) {
  let current = meta.lyrics[t.path] || '';
  if (!current) {
    try {
      current = (meta.lrcFiles[t.path] ? await invoke('read_text', { path: meta.lrcFiles[t.path] }) : await invoke('read_lyrics', { path: t.path })) || '';
    } catch { current = ''; }
  }
  const m = openModal(`<div class="modal-head"><div class="heading">Текст: ${esc(t.title)}</div><button class="icon-btn" data-close>${I.close}</button></div>
    <textarea class="field" id="ly-text" spellcheck="false" placeholder="Вставь текст. Для синхронизации используй формат LRC: [01:23.45] строка">${esc(current)}</textarea>
    <div class="caption" style="margin-top:8px">${meta.lrcFiles[t.path] ? 'Сейчас используется файл: ' + esc(meta.lrcFiles[t.path]) : 'Строки с метками времени [мм:сс.xx] будут подсвечиваться под музыку.'}</div>
    <div class="modal-foot">
      ${meta.lyrics[t.path] || meta.lrcFiles[t.path] ? `<button class="btn danger" id="ly-reset">${I.trash}Сбросить своё</button>` : ''}
      <span class="spacer"></span>
      <button class="btn" id="ly-pick">${I.folder}Выбрать .lrc</button>
      <button class="btn primary" id="ly-save">Сохранить</button></div>`, { wide: true });
  $('#ly-save', m.el).addEventListener('click', () => {
    const v = $('#ly-text', m.el).value;
    if (v.trim()) meta.lyrics[t.path] = v; else delete meta.lyrics[t.path];
    saveMeta(); m.close();
    if (curTrack() && curTrack().path === t.path) loadLyrics();
  });
  $('#ly-pick', m.el).addEventListener('click', async () => {
    const p = await invoke('pick_lrc').catch(() => null);
    if (!p) return;
    meta.lrcFiles[t.path] = p; delete meta.lyrics[t.path];
    saveMeta(); m.close();
    if (curTrack() && curTrack().path === t.path) loadLyrics();
    toast('Файл текста привязан к треку');
  });
  const reset = $('#ly-reset', m.el);
  if (reset) reset.addEventListener('click', () => {
    delete meta.lyrics[t.path]; delete meta.lrcFiles[t.path];
    saveMeta(); m.close();
    if (curTrack() && curTrack().path === t.path) loadLyrics();
  });
}


