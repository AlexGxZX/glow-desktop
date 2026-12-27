// Glow для ПК — player.js (часть интерфейса, вынесена из main.js).

import { readWords } from './ear.js';
import { drawPanel, panelLine } from './panel.js';
import { genreTrack } from './genrestyle.js';
import { t as tl } from './i18n.js';
import { eqActive } from './peq.js';
import { I } from './icons.js';
import { parseLrc, lineAt, estimateWords, wordEnds } from './lyrics.js';
import { BK, analyzeTrack, bkText } from './bpmkey.js';
import { moveItems, smartOrder } from './pure.js';
import { findLrcInFolder, measureTrack } from './features.js';
import { fetchOnlineLyrics, onlineSeeked, onlineStateChanged, onlineTrackChanged, scrobbleTick } from './online.js';
import { updateMediaSession } from './main.js';
import { gameNotify, smtcSync } from './game.js';
import { toastGo } from './setpages.js';
import { LS, S, curTrack, engine, favs, isFav, meta, nowShown, saveMeta, saveSettings, settings, track, vis, visuals } from './state.js';
import { qualTag, qualWord } from './quality.js';
import { bookAt, isBook } from './books.js';
import { placesActive } from './places.js';
import { coverHtml, isStudio, refreshTheme, sceneTrack, starsHtml, techText } from './ui.js';
import { endShrink, growNow, motionOn, shrinkNow, swapCover } from './morph.js';
import { liveFrame, liveOff, turnFrame } from './livecover.js';
import { bigOn, toggleKino } from './kinetic.js';
import { milkOn, toggleMilk } from './milkshow.js';
import { directorFrame, directorOff } from './director.js';
import { dressTitle, lettersFrame } from './letters.js';
import { moodLyrics } from './mood.js';
import { seekEls, seekMarks, seekPrint } from './print.js';
import { placeWeather } from './weather.js';
import { placeScape } from './scapes.js';
import { placeStage } from './stage.js';
import { syncMotion } from './motion.js';
import { closeVideo, videoMedia, videoOpen } from './video.js';
import { isYmPath, ymExtend, ymLocalCover, ymToggleLike, ymTrackChanged } from './yandex.js';
import { $, $$, LANG, UNKNOWN_ARTIST, bigPic, clamp, esc, fmt, invoke, shuffleArr, toast, tracksWord } from './util.js';
import { fadeHide, glideTo, show } from './glide.js';
import { drawPane } from './pane.js';
import { drawQueue } from './queuelist.js';
import { toastUndo } from './undo.js';
import { vinylBlocks, vinylDraw, vinylEnded, vinylNext, vinylOn, vinylQueue, vinylStarted, vinylWaits } from './vinyl.js';

// ================= Воспроизведение =================

export function playTracks(list, index = 0, { shuffle = false } = {}) {
  let playable = list.filter((t) => !t.missing);
  if (!playable.length) return;
  S.ymWave = null; // «Моя волна» (1.29) кончается, когда включили другой список
  // Видео в режиме «Только звук» держит ядро — новая музыка его закрывает (1.27).
  if (videoOpen()) closeVideo(false);
  const target = list[index] && !list[index].missing ? list[index] : playable[0];
  // Книги (2.3) читают по порядку, а в перемешанную музыку они не попадают.
  const book = isBook(target), mix = (shuffle || S.shuffle) && !book;
  if (mix) playable = playable.filter((t) => !isBook(t));
  S.queue = playable.map((t) => t.path);
  S.qi = Math.max(0, S.queue.indexOf(target.path));
  S.orig = null;
  S.from = list === S.viewList ? { ...S.view } : null; // откуда играет: туда ведёт щелчок по названию (2.1.1)
  if (shuffle && !book) S.shuffle = true;
  if (mix) shuffleQueue();
  startCurrent(true);
}

export function shuffleQueue() {
  const cur = S.queue[S.qi];
  S.orig = S.queue.slice();
  const rest = S.queue.filter((_, i) => i !== S.qi);
  // 1.34: «Умный микс» — следующий трек ближе по темпу и тональности.
  S.queue = [cur, ...(settings.smartMix && !isYmPath(cur) ? smartOrder(cur, rest, (p) => BK.get(p)) : shuffleArr(rest))];
  S.qi = 0;
}

export function unshuffleQueue() {
  if (!S.orig) return;
  const cur = S.queue[S.qi];
  const inQueue = new Set(S.queue);
  const base = S.orig.filter((p) => inQueue.has(p));
  const baseSet = new Set(base);
  S.queue = [...base, ...S.queue.filter((p) => !baseSet.has(p))];
  S.qi = Math.max(0, S.queue.indexOf(cur));
  S.orig = null;
}

export function toggleShuffle() {
  if (vinylBlocks()) return;
  S.shuffle = !S.shuffle;
  if (S.queue.length) { if (S.shuffle) shuffleQueue(); else unshuffleQueue(); }
  afterQueueChange();
  updateButtons();
  toast(S.shuffle ? 'Перемешивание включено' : 'Перемешивание выключено', 1400);
}

export function toggleMute(say = false) {
  settings.muted = !settings.muted;
  engine.setMuted(settings.muted);
  saveSettings(); updateButtons();
  if (say) toast(settings.muted ? 'Звук выключен (M)' : 'Звук включён', 1400);
}

export function cycleRepeat() {
  if (vinylBlocks()) return;
  S.repeat = { off: 'all', all: 'one', one: 'off' }[S.repeat];
  engine.setLoop(S.repeat === 'one');
  afterQueueChange();
  updateButtons();
  toast({ off: 'Повтор выключен', all: 'Повтор очереди', one: 'Повтор трека' }[S.repeat], 1400);
}

export function startCurrent(autoplay, startAt = 0, quiet = false) {
  const t = curTrack();
  if (!t) return;
  if (t.missing) { toast(`Файл не найден: ${t.title}`); return; }
  if (!startAt) startAt = bookAt(t); // книга продолжается с места (2.3)
  vinylStarted();
  engine.setLoop(S.repeat === 'one');
  engine.load(t, { autoplay, startAt });
  onTrackChanged();
  if (autoplay && !quiet) gameNotify('track');
}

export function nextIndex() {
  if (vinylOn()) return vinylNext();
  if (S.qi + 1 < S.queue.length) return S.qi + 1;
  if (S.repeat === 'all' && S.queue.length) return 0;
  return -1;
}

export function prepareNext() {
  const i = nextIndex();
  const t = i >= 0 && S.repeat !== 'one' ? track(i) : null;
  engine.prepareNext(t && !t.missing ? t : null);
}

export function afterQueueChange() {
  vinylQueue();
  S.onPush && S.onPush();
  maybeExtend();
  prepareNext();
  renderQueue();
  if (S.nowOpen && settings.nowSide !== 'lyrics') renderNowRight();
  saveResume();
}

/** Треки листают подряд — текст и обложка меняются сразу, а цвета всего окна один раз, на последнем (1.40.4). */
let themeT = 0, themeAt = -1e4;
function themeSoon() {
  const now = performance.now(), quick = now - themeAt < 700;
  themeAt = now;
  clearTimeout(themeT);
  if (quick) themeT = setTimeout(refreshTheme, 320); else refreshTheme();
}

export function onTrackChanged() {
  // Ведущий, «Слух» и свежие теги ждут этого события (2.2.3: раньше его никто не отправлял).
  engine.dispatchEvent(new Event('trackchange'));
  genreTrack();
  ymTrackChanged(curTrack(), S.listened);
  S.listened = 0; S.counted = false; S.lastTime = 0;
  const ct = curTrack();
  invoke('set_tray_tip', { text: ct ? `${ct.title} — ${ct.artist || UNKNOWN_ARTIST}` : 'Glow' }).catch(() => {});
  onlineTrackChanged(ct);
  sceneTrack();
  // Обложка Яндекса копируется к себе, чтобы свечение взяло из неё цвет.
  if (ct && ct.ym && /^https:/.test(ct.cover || '')) ymLocalCover(ct).then((ok) => { if (ok && curTrack() === ct) { updateNowPlaying(); refreshTheme(); } });
  // 1.34: темп и тональность играющего трека, если фоновый анализ до него ещё не дошёл.
  if (ct && !ct.missing && !ct.ym && !BK.has(ct.path)) setTimeout(() => { if (curTrack() === ct) analyzeTrack(ct).then(() => { if (curTrack() === ct) updateNowPlaying(); }); }, 3000);
  if (settings.rgAuto && ct && !ct.missing && !ct.ym && !ct.rg_track && !ct.rg_album && meta.rgCalc[ct.path] === undefined) setTimeout(() => measureTrack(ct), 2500);
  maybeExtend();
  prepareNext();
  updateNowPlaying();
  themeSoon();
  loadLyrics();
  S.vl && S.vl.refresh();
  renderQueue();
  if (S.nowOpen) renderNowRight();
  updateMediaSession();
  smtcSync();
  saveResume();
}

export function next() {
  if (!S.queue.length || vinylBlocks()) return;
  maybeExtend();
  const i = nextIndex();
  if (i < 0) { engine.stop(); updateButtons(); return; }
  S.qi = i;
  startCurrent(true);
}

export function prev() {
  if (!S.queue.length || vinylBlocks()) return;
  if (engine.time > 3) { engine.seek(0); return; }
  if (S.qi > 0) S.qi--;
  else if (S.repeat === 'all') S.qi = S.queue.length - 1;
  else { engine.seek(0); return; }
  startCurrent(true);
}

export function togglePlay() {
  if (vinylWaits()) return;
  if (videoOpen()) { videoMedia('play'); return; } // «Только звук»: кнопка в панели — видео
  if (!engine.track) {
    if (S.queue.length) startCurrent(true);
    else if (S.viewList.length) playTracks(S.viewList, 0);
    else { const l = S.tracks.filter((t) => !isBook(t)); if (l.length) playTracks(l, Math.floor(Math.random() * l.length), { shuffle: true }); }
    return;
  }
  engine.toggle();
}

/** «Продолжать похожими»: когда очередь кончается, добавляем треки того же исполнителя, жанра и любимые. */
export function maybeExtend() {
  if (vinylOn()) return;
  // «Моя волна» подгружает свои треки; другие списки Яндекса не дополняются файлами с диска.
  if (ymExtend() || isYmPath(S.queue[S.qi])) return;
  if (!settings.autoContinue || S.repeat !== 'off' || !S.queue.length || S.qi < S.queue.length - 1 || S.tracks.length < 2) return;
  const cur = curTrack();
  if (!cur || isBook(cur)) return;
  const inQ = new Set(S.queue);
  const pool = S.tracks.filter((t) => !inQ.has(t.path) && !isBook(t));
  if (!pool.length) return;
  const pick = (arr, n) => {
    const out = [];
    const a = arr.slice();
    while (out.length < n && a.length) {
      const total = a.reduce((s, t) => s + 1 + (meta.ratings[t.path] || 0) * 1.5 + (favs.has(t.path) ? 3 : 0), 0);
      let r = Math.random() * total, k = 0;
      for (; k < a.length; k++) { r -= 1 + (meta.ratings[a[k].path] || 0) * 1.5 + (favs.has(a[k].path) ? 3 : 0); if (r <= 0) break; }
      out.push(a.splice(Math.min(k, a.length - 1), 1)[0]);
    }
    return out;
  };
  const same = pick(pool.filter((t) => t.artist && t.artist === cur.artist), 3);
  const used = new Set(same.map((t) => t.path));
  const genre = pick(pool.filter((t) => !used.has(t.path) && cur.genre && t.genre === cur.genre), 3);
  genre.forEach((t) => used.add(t.path));
  const rest = pick(pool.filter((t) => !used.has(t.path)), 10 - same.length - genre.length);
  const mixed = [...same, ...genre, ...rest].map((t) => t.path);
  const add = settings.smartMix ? smartOrder(cur.path, mixed, (p) => BK.get(p)) : shuffleArr(mixed);
  S.queue.push(...add);
  if (S.orig) S.orig.push(...add);
}

export function playNext(paths) {
  if (!S.queue.length) { playTracks(paths.map((p) => S.byPath.get(p)).filter(Boolean), 0); return; }
  S.queue.splice(S.qi + 1, 0, ...paths);
  afterQueueChange();
  toast(paths.length > 1 ? `Следующими: ${tracksWord(paths.length)}` : 'Будет следующим');
}

export function addToQueue(paths) {
  if (!S.queue.length) { playTracks(paths.map((p) => S.byPath.get(p)).filter(Boolean), 0); return; }
  S.queue.push(...paths);
  if (S.orig) S.orig.push(...paths);
  afterQueueChange();
  toast(`В очереди: +${tracksWord(paths.length)}`);
}

export function countPlay(t) {
  if (!t || t.missing) return;
  const now = Math.floor(Date.now() / 1000);
  meta.plays[t.path] = (meta.plays[t.path] || 0) + 1;
  meta.last[t.path] = now;
  meta.history.push({ p: t.path, t: now });
  if (meta.history.length > 5000) meta.history.splice(0, meta.history.length - 5000);
  saveMeta([t.path]);
}

export function toggleFav(path) {
  if (!path) return;
  if (isYmPath(path)) { ymToggleLike(path); updateButtons(); S.vl && S.vl.refresh(); return; }
  if (favs.has(path)) favs.delete(path); else favs.add(path);
  saveMeta([path]);
  updateButtons();
  S.vl && S.vl.refresh();
  drawPane();
}

export function setRating(path, n) {
  if (!path) return;
  if ((meta.ratings[path] || 0) === n) delete meta.ratings[path];
  else meta.ratings[path] = n;
  saveMeta([path]);
  S.vl && S.vl.refresh();
  updateStars();
}

export let lastResumeSave = 0;
export function saveResume() {
  lastResumeSave = Date.now();
  LS.set('resume', {
    queue: S.queue.slice(0, 5000), qi: S.qi, pos: engine.time, shuffle: S.shuffle, repeat: S.repeat,
    orig: S.orig ? S.orig.slice(0, 5000) : null,
  });
}

/** rv — что играло, если Glow сам открылся заново после сбоя окна (revive.rs). */
export function restoreResume(rv = null) {
  const r = LS.get('resume', null);
  if ((!settings.resume && !rv) || !r || !r.queue || !r.queue.length) return;
  const curPath = r.queue[r.qi];
  S.queue = r.queue.filter((p) => S.byPath.has(p));
  if (!S.queue.length) return;
  S.qi = Math.max(0, S.queue.indexOf(curPath));
  S.shuffle = !!r.shuffle;
  S.repeat = r.repeat || 'off';
  S.orig = r.orig ? r.orig.filter((p) => S.byPath.has(p)) : null;
  const pos = S.queue[S.qi] === curPath ? r.pos || 0 : 0;
  const at = rv && rv.path ? S.queue.indexOf(rv.path) : -1;
  if (at >= 0) { if (S.queue[S.qi] !== rv.path) S.qi = at; startCurrent(!!rv.playing, rv.t || 0, true); } else startCurrent(false, pos);
  updateButtons();
}

// ---------- События движка ----------

engine.addEventListener('statechange', () => {
  updateButtons();
  S.vl && S.vl.refresh();
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = engine.playing ? 'playing' : 'paused';
  smtcSync();
  if (!engine.playing && Date.now() - lastResumeSave > 1000) saveResume();
  if (S.thumbPlaying !== engine.playing) { S.thumbPlaying = engine.playing; invoke('set_thumb_playing', { playing: engine.playing }).catch(() => {}); }
  onlineStateChanged(curTrack());
});

engine.addEventListener('timeupdate', () => {
  const t = engine.time;
  const d = t - S.lastTime;
  S.lastTime = t;
  if (d < -2) { S.listened = 0; S.counted = false; S.scrobbled = false; } // повтор трека начался заново
  if (Math.abs(d) > 2) onlineSeeked(curTrack());
  if (engine.playing && d > 0 && d < 1.5) { S.listened += d; meta.listenSec = (meta.listenSec || 0) + d; }
  if (!S.counted && S.listened >= Math.min(30, (engine.duration || 60) * 0.5)) { S.counted = true; countPlay(curTrack()); }
  if (!S.scrobbled) scrobbleTick(curTrack());
  updateProgress();
  updateLyricsLine();
  if (Date.now() - lastResumeSave > 5000) saveResume();
  S.errors = 0;
});

engine.addEventListener('advanced', (e) => {
  const p = e.detail.path;
  let i = S.queue[S.qi + 1] === p ? S.qi + 1 : S.queue[0] === p ? 0 : S.queue.indexOf(p);
  if (i < 0) { S.queue.splice(S.qi + 1, 0, p); i = S.qi + 1; }
  S.qi = i;
  onTrackChanged();
  vinylDraw();
  gameNotify('track');
  checkSleepEndOfTrack();
});

engine.addEventListener('ended', () => {
  if (checkSleepEndOfTrack(true) || vinylEnded()) return;
  next();
});

engine.addEventListener('error', (e) => {
  const t = e.detail;
  S.errors++;
  toast(`Не удалось воспроизвести: ${t ? t.title : 'файл'}`);
  if (S.errors < 5 && nextIndex() >= 0) setTimeout(next, 600);
});

// ================= Интерфейс плеера =================

export function updateNowPlaying() {
  const t = curTrack();
  const title = t ? t.title : tl('Ничего не играет');
  const artist = t ? t.artist || UNKNOWN_ARTIST : '';
  $('#pb-title').textContent = title;
  $('#pb-artist').textContent = artist;
  swapCover($('#pb-cover'), t ? coverHtml(t.cover, true) : '');
  if ($('#now-title').textContent !== title || !$('#now-title').classList.contains('dance')) { $('#now-title').textContent = title; dressTitle(); }
  $('#now-artist').textContent = t ? [artist, t.album].filter(Boolean).join(' — ') : '';
  swapCover($('#now-cover'), t ? coverHtml(t.cover, true, bigPic()) : '');
  $('#now-src').textContent = t && t.album ? `Из альбома «${t.album}»` : 'Сейчас играет';
  $('#mini-title').textContent = title;
  $('#mini-artist').textContent = artist;
  $('#mini-cover').innerHTML = t ? coverHtml(t.cover, true) : '';
  // Метка качества (2.3): в Studio и своём плеере есть строка «MP3 · 44.1 кГц · 320 кбит/с», уровень встаёт в неё.
  $('#pb-q').innerHTML = t ? qualTag(t) : '';
  $('#now-q').innerHTML = $('#exp-q').innerHTML = t ? qualTag(t) : '';
  $('#pb-tech').textContent = [techText(t), qualWord(t)].filter(Boolean).join(' · ');
  $('#now-tech').textContent = [techText(t), qualWord(t), bkText(t)].filter(Boolean).join(' · ');
  if ($('#side-now-art')) {
    $('#side-now-art').innerHTML = t ? coverHtml(t.cover, true) : '';
    $('#side-now-title').textContent = t ? title : '';
    $('#side-now-artist').textContent = artist;
  }
  document.body.classList.toggle('has-track', !!t);
  document.title = t ? `${title} — ${artist}` : 'Glow';
  syncMotion();
  updateStars();
  updateButtons();
  updateProgress();
}

export function updateStars() {
  const t = curTrack();
  $('#now-stars').outerHTML = starsHtml(t ? meta.ratings[t.path] || 0 : 0).replace('class="stars', 'id="now-stars" class="stars');
}

export function setIcon(el, name) { if (el && el._ico !== name) { el.innerHTML = I[name]; el._ico = name; } }

export function updateButtons() {
  S.onPush && S.onPush(); // состояние для телефонов (1.35)
  const pl = engine.playing ? 'pause' : 'play';
  document.body.classList.toggle('playing', engine.playing);
  ['#c-play', '#n-play', '#m-play'].forEach((s) => setIcon($(s), pl));
  ['#c-shuffle', '#n-shuffle'].forEach((s) => $(s).classList.toggle('on', S.shuffle));
  ['#c-repeat', '#n-repeat'].forEach((s) => { setIcon($(s), S.repeat === 'one' ? 'repeatOne' : 'repeat'); $(s).classList.toggle('on', S.repeat !== 'off'); });
  const t = curTrack();
  const fav = t && isFav(t.path);
  ['#pb-fav', '#now-fav'].forEach((s) => { setIcon($(s), fav ? 'heartFill' : 'heart'); $(s).classList.toggle('on', !!fav); });
  setIcon($('#b-mute'), settings.muted || settings.volume === 0 ? 'mute' : settings.volume < 0.45 ? 'volumeLow' : 'volume');
  $('#b-queue').classList.toggle('on', S.queueOpen);
  $('#b-timer').classList.toggle('on', !!S.sleep);
  $('#b-eq').classList.toggle('on', eqActive(settings.eq));
  for (const b of $$('#b-place, #now-place')) b.classList.toggle('on', placesActive());
  $('#volume').style.setProperty('--p', settings.muted ? 0 : settings.volume);
  const nv = $('#n-volume');
  if (nv) nv.style.setProperty('--p', settings.muted ? 0 : settings.volume);
  if ($('#n-mute')) setIcon($('#n-mute'), settings.muted || settings.volume === 0 ? 'mute' : settings.volume < 0.45 ? 'volumeLow' : 'volume');
}

// ---------- Волна трека в полосе перемотки (1.22) ----------

let waveKey = '';

function waveMask(peaks) {
  const n = 160, src = peaks || [];
  let rects = '';
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * src.length) / n), b = Math.max(a + 1, Math.floor(((i + 1) * src.length) / n));
    let m = 0;
    for (let k = a; k < b; k++) m = Math.max(m, src[k] || 0);
    const h = Math.max(8, (m / 255) * 100);
    rects += `<rect x="${i * 10 + 2}" y="${((100 - h) / 2).toFixed(1)}" width="6" height="${h.toFixed(1)}" rx="2"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n * 10} 100" preserveAspectRatio="none">${rects}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function showWave(w) {
  for (const id of ['#progress', '#n-progress']) {
    const el = $(id);
    if (!el) continue;
    if (!w) { el.classList.remove('wave'); continue; }
    let layer = el.querySelector('.sl-wave');
    if (!layer) { layer = document.createElement('div'); layer.className = 'sl-wave'; el.prepend(layer); }
    layer.style.setProperty('--wave', w.mask || waveMask(w.peaks));
    el.classList.add('wave');
  }
}

/** Показать волну текущего трека (из кэша ядра или после расчёта в фоне). */
export function renderWave(force = false) {
  const t = curTrack();
  if (force) waveKey = null;
  const key = settings.seekLook !== 'line' && t ? t.path : '';
  if (key === waveKey) return;
  waveKey = key;
  // 1.39: карта трека готова — вместо волны его почерк и отметки дропов.
  const mask = key ? seekPrint() : null;
  const was = seekEls().some((el) => el.classList.contains('print'));
  seekEls().forEach((el) => { el.classList.toggle('print', !!mask); seekMarks(el); });
  if (mask) { showWave({ mask }); return; }
  if (!force || was) showWave(null);
  if (!key || !engine.wave) { showWave(null); return; }
  engine.wave(key).then((w) => { if (waveKey === key && w && w.peaks && w.peaks.length) showWave(w); });
}

export function updateProgress() {
  renderWave();
  const d = engine.duration, t = engine.time;
  // Время приходит 25 раз в секунду, а сдвиг меньше половины точки не виден: пишем только то, что изменилось,
  // и только на ту полосу, которую видно. Каждая лишняя запись — новая раскладка и перерисовка панели (2.3.4).
  const p = d ? Math.round(clamp(t / d, 0, 1) * 4000) / 4000 : 0, cur = fmt(t), all = fmt(d);
  const bar = $('#progress'), big = $('#n-progress'), held = bar.classList.contains('drag') || big.classList.contains('drag');
  for (const [el, seen, a, b] of [[bar, !S.nowOpen, '#t-cur', '#t-dur'], [big, nowShown(), '#n-cur', '#n-dur']]) {
    if (!seen) continue;
    if (!el.classList.contains('drag') && el.style.getPropertyValue('--p') !== String(p)) el.style.setProperty('--p', p);
    if (!held) setText($(a), cur);
    setText($(b), all);
  }
  const w = `${p * 100}%`, mini = $('#mini-bar');
  if (mini._w !== w) { mini._w = w; mini.style.width = w; }
}
function setText(el, s) { if (el.textContent !== s) el.textContent = s; }

export function makeSlider(el, { onInput, onCommit, vertical = false, wheel }) {
  let val = 0;
  const move = (e) => {
    const r = el.getBoundingClientRect();
    val = clamp(vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width, 0, 1);
    el.style.setProperty('--p', val);
    onInput && onInput(val);
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    move(e);
  });
  const end = () => {
    if (!el.classList.contains('drag')) return;
    el.classList.remove('drag');
    onCommit && onCommit(val);
  };
  // Кнопку мыши отпустили за окном (Alt+Tab, всплывшее окно) — отпускания не будет, и ползунок ехал бы за мышью сам (1.40.1).
  el.addEventListener('pointermove', (e) => { if (!el.classList.contains('drag')) return; if (e.buttons & 1) move(e); else end(); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, end);
  if (wheel) onWheelStep(el, wheel);
}

let wheelAt = 0, wheelEl = null; // где крутили колесо в последний раз
document.addEventListener('wheel', (e) => {
  const el = e.target.closest?.('[data-wheel]') || null, now = e.timeStamp; // время самого щелчка колеса, даже если окно подвисло
  // Один жест — одно место: список прокручивали, и мышь съехала на громкость — громкость не трогаем (1.40.1).
  if (now - wheelAt > 350) wheelEl = el;
  wheelAt = now;
}, { capture: true, passive: true });

/** Колесо над элементом: один щелчок — один шаг, мелкие сдвиги тачпада копятся. */
export function onWheelStep(el, step) {
  let acc = 0;
  el.dataset.wheel = '';
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (wheelEl !== el) return;
    if (Math.sign(acc) !== Math.sign(e.deltaY)) acc = 0;
    acc += e.deltaY;
    if (Math.abs(acc) < 40) return;
    acc = 0;
    step(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
}

/** Громкость клавишей, колесом или с телефона: число на экране, чтобы она не менялась незаметно. */
export function stepVolume(d) {
  setVolume(Math.round((settings.volume + d) * 100) / 100);
  toast(`Громкость ${Math.round(settings.volume * 100)}%`, 900);
}

export function setVolume(v) {
  settings.volume = clamp(v, 0, 1);
  if (settings.volume > 0) settings.muted = false;
  engine.setVolume(settings.volume);
  engine.setMuted(settings.muted);
  saveSettings();
  // Шаг колесом или клавишей: полоска доезжает, а не прыгает. Под мышью (drag) стоит точно под ней.
  for (const el of [$('#volume'), $('#n-volume')]) { el.classList.add('soft'); clearTimeout(el._soft); el._soft = setTimeout(() => el.classList.remove('soft'), 220); }
  updateButtons();
}

// ================= Индикаторы Studio =================

export let meterRun = false;
export const peaks = { l: 0, r: 0 };
export function startMeters() {
  if (meterRun || !isStudio()) return;
  meterRun = true;
  let last = 0;
  const cv = $('#pb-meter'), cx = cv.getContext('2d');
  const loop = (now) => {
    if (!isStudio() || document.hidden) { meterRun = false; return; }
    if (now - last > 33) {
      last = now;
      const W = cv.width, H = cv.height;
      cx.clearRect(0, 0, W, H);
      const cs = getComputedStyle(document.documentElement);
      const acc = cs.getPropertyValue('--accent').trim() || '#3ddc84';
      // Спектр: 32 полосы сверху.
      const sp = engine.spectrum(32), bw = W / 32;
      cx.fillStyle = acc;
      for (let i = 0; i < 32; i++) {
        const v = Math.pow(sp[i], 1.4) * (H - 22);
        cx.globalAlpha = 0.55 + sp[i] * 0.45;
        cx.fillRect(i * bw + 1, H - 22 - v, bw - 2, v);
      }
      cx.globalAlpha = 1;
      // Уровни L/R снизу: зелёный → жёлтый → красный, с удержанием пика.
      const m = engine.meters();
      const grad = cx.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, '#2fbf71'); grad.addColorStop(0.7, '#2fbf71'); grad.addColorStop(0.85, '#f2c94c'); grad.addColorStop(1, '#ff5a4f');
      [['l', m.l, m.pl, H - 18], ['r', m.r, m.pr, H - 8]].forEach(([k, v, p, y]) => {
        cx.fillStyle = 'rgba(127,127,127,.18)'; cx.fillRect(0, y, W, 6);
        cx.fillStyle = grad; cx.fillRect(0, y, W * v, 6);
        peaks[k] = Math.max(p, peaks[k] - 0.012);
        cx.fillStyle = '#ffffff'; cx.fillRect(Math.min(W - 2, W * peaks[k]), y, 2, 6);
      });
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) startMeters(); });

// ================= Экран воспроизведения =================

let leaveTimer = 0;
export function openNow(side) {
  if (side) { settings.nowSide = side; saveSettings(); }
  const opened = !S.nowOpen;
  if (opened) {
    S.nowOpen = true;
    S.nowLeaving = false;
    clearTimeout(leaveTimer);
    const n = $('#now');
    n.classList.remove('hidden', 'closing');
    document.body.classList.add('now-open');
    placeWeather();
    visuals.start();
    placeStage();
    updateProgress(); // пока экран был закрыт, его полоса стояла
  }
  renderNowRight();
  if (opened) growNow(); // 1.36: обложка вырастает из списка или нижней панели
}

export function closeNow() {
  if (!S.nowOpen) return;
  document.getElementById('lab-dock')?.remove(); // панель Design Lab живёт только поверх плеера
  toggleKino(false);
  const picture = milkOn(); // визуализатор гаснет сам, без обложки под ним
  directorOff();
  S.nowOpen = false;
  S.nowLeaving = true;
  const n = $('#now');
  const morph = picture ? 0 : shrinkNow();
  if (!morph) n.classList.add('closing');
  // Интерфейс под экраном плеера возвращаем сразу, чтобы он проступал во время закрытия.
  document.body.classList.remove('now-open');
  updateProgress(); // пока плеер был открыт, полоса нижней панели стояла
  placeScape(); // фон стиля провожает обложку до нижней панели
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    S.nowLeaving = false;
    n.classList.add('hidden');
    toggleMilk(false);
    endShrink(); visuals.stop(); liveOff(); placeWeather(); placeStage();
  }, morph || 240);
}

visuals.anchor = () => {
  // Кинотекст: обложки не видно, частицы летят из середины экрана.
  if (bigOn()) return { x: visuals.w / 2, y: visuals.h * 0.46, r: Math.min(visuals.w, visuals.h) * 0.24 };
  const c = $('#now-cover').getBoundingClientRect(), n = $('#now').getBoundingClientRect();
  return { x: c.left - n.left + c.width / 2, y: c.top - n.top + c.height / 2, r: c.width / 2 };
};
visuals.onPulse = (p, lv) => {
  if (!S.nowOpen) return; // обложка улетает: ни ударов, ни наклона
  if (bigOn()) liveOff(); else liveFrame(visuals.coverFx, lv, visuals.dt);
  turnFrame(visuals.dt);
  directorFrame(visuals.dt);
  lettersFrame(lv, visuals.dt);
  if (vis().motion !== 'beat') return;
  const el = $('#now-cover');
  const fx = visuals.coverFx;
  const put = (k, v) => { if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); };
  put('--pulse', p < 0.002 ? '0' : p.toFixed(3));
  put('--kick', fx.kick.toFixed(3));
  put('--jr', fx.jr.toFixed(2) + 'deg');
  // Обводка вспышки перерисовывает обложку вместе с её большой тенью: невидимый хвост не тянем.
  put('--flash', fx.flash < 0.02 ? '0' : fx.flash.toFixed(2));
};

/** Раскладки «По центру» и «Сцена» (1.40): открыт текст — обложка отъезжает влево, а словам достаётся половина экрана. */
let textT = 0;
function placeText() {
  const n = $('#now'), want = settings.nowSide === 'lyrics' && !!S.lyrics;
  clearTimeout(textT);
  if (n.classList.contains('with-text') === want) return;
  // Между треками текста мгновение нет: обложка не должна дёргаться туда-сюда. И перелёту обложки не мешаем.
  const wait = n.classList.contains('morph') ? 620 : !want && settings.nowSide === 'lyrics' ? 700 : 0;
  if (wait && S.nowOpen) { textT = setTimeout(placeText, wait); return; }
  const slides = S.nowOpen && motionOn() && !bigOn() && /^(center|stage)$/.test(document.body.dataset.layout || '');
  const list = slides ? [$('#now-cover'), ...n.querySelectorAll('.now-meta'), $('#now-right')] : [];
  // Считаем по раскладке, а не по экрану: наклон и удары баса в место не входят.
  const at = (el) => { let x = 0, y = 0; for (let e = el; e && e !== n; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return { x: x + el.offsetWidth / 2, y: y + el.offsetHeight / 2, w: el.offsetWidth }; };
  const was = list.map(at);
  n.classList.toggle('with-text', want);
  list.forEach((el, i) => {
    const a = was[i], b = at(el), how = { duration: 620, easing: 'cubic-bezier(.3,.7,.15,1)' };
    if (el.id === 'now-right') { el.animate([{ opacity: 0, translate: `${want ? 60 : -40}px 0` }, {}], { ...how, duration: 480, delay: 60, fill: 'backwards' }); return; }
    el.animate([{ translate: `${a.x - b.x}px ${a.y - b.y}px` }, { translate: '0px 0px' }], { ...how, composite: 'add' });
    if (el.id === 'now-cover' && b.w) el.animate([{ scale: String(a.w / b.w) }, { scale: '1' }], how);
  });
}

export function renderNowRight() {
  placeText();
  const box = $('#now-right');
  const t = curTrack();
  if (settings.nowSide === 'lyrics') {
    if (S.lyrics && S.lyricsFor === (t && t.path)) {
      const tr = S.lyTr && S.lyTr.for === t.path && settings.lyrTranslate ? S.lyTr : null;
      box.innerHTML = `<div class="lyrics${S.lyrics.synced ? '' : ' plain'}${tr && tr.lines ? ' has-tr' : ''}" id="ly">${S.lyrics.lines.map((l, i) => {
        const ws = lineWords(l);
        const trl = tr && tr.lines && tr.lines[i] && tr.lines[i] !== l.text ? `<div class="ly-tr">${esc(tr.lines[i])}</div>` : '';
        return `<div class="ly" data-li="${i}" data-t="${l.t}">${ws ? ws.map((w) => `<span class="kw">${esc(w.text)}</span>`).join('') : esc(l.text) || '♪'}${trl}</div>`;
      }).join('')}</div>`
        + `<div class="ly-source caption">${S.lyricsOnline ? `Текст: ${esc(S.lyricsOnline)} · <button class="btn-text" data-ncmd="lyrics-wrong">не тот текст</button> · <button class="btn-text" data-ncmd="lyrics-search">выбрать другой</button> · ` : ''}<button class="btn-text ly-tr-btn${settings.lyrTranslate ? ' on' : ''}" data-ncmd="lyrics-tr">${I.globe}${settings.lyrTranslate ? (tr && tr.busy ? 'Перевожу…' : 'Перевод включён') : 'Перевод'}</button>${tr && tr.source ? ` <span class="muted">· ${esc(tr.source)}</span>` : ''}</div>`;
      moodLyrics();
      S.lyIdx = -1;
      updateLyricsLine(true);
    } else if (S.lyricsSearching) {
      box.innerHTML = `<div class="lyrics-empty">${I.globe}<div>Ищу текст в интернете…</div></div>`;
    } else {
      box.innerHTML = `<div class="lyrics-empty">${I.lyrics}<div>Текста для этого трека нет</div>${triedHtml()}
        <div class="actions" style="justify-content:center;margin:0"><button class="btn" data-ncmd="lyrics-online">${I.globe}Найти в интернете</button><button class="btn" data-ncmd="lyrics-search">${I.search}Найти вручную</button><button class="btn" data-ncmd="lyrics-edit">${I.edit}Ввести вручную</button><button class="btn" data-ncmd="lyrics-pick">${I.folder}Выбрать .lrc</button></div>
        <div class="caption">Glow сам находит .lrc рядом с треком, текст в тегах${settings.onlineLyrics && !settings.offline ? ' и в открытых базах текстов' : ''}.</div></div>`;
    }
  } else {
    let html = '<div class="upnext"><div class="overline q-label">Далее в очереди</div>';
    for (let i = S.qi + 1; i < Math.min(S.queue.length, S.qi + 8); i++) {
      const q = track(i);
      html += `<div class="q-item" data-qi="${i}"><div class="r-cover">${coverHtml(q.cover, false, 128)}</div><div class="q-text"><div class="r-title">${esc(q.title)}</div><div class="r-sub">${esc(q.artist || UNKNOWN_ARTIST)}</div></div><span class="time">${fmt(q.duration)}</span></div>`;
    }
    if (S.qi + 1 >= S.queue.length) html += '<div class="muted" style="padding:8px">Очередь закончится на этом треке.</div>';
    box.innerHTML = html + '</div>';
  }
  $('#now-lyrics').classList.toggle('on', settings.nowSide === 'lyrics');
}

/** Что ответили источники, если текст не нашёлся (1.35): видно, где его нет, а где сбой. */
function triedHtml() {
  if (!S.lyricsTried) return '';
  return `<div class="ly-tried caption">${S.lyricsTried.map((x) => `<span${x.error ? ' class="err"' : ''}>${esc(x.source)}: ${x.error ? esc(x.error) : 'не нашёл'}</span>`).join('')}</div>`;
}

export let lyReq = 0;
export async function loadLyrics(force = false) {
  const t = curTrack();
  S.lyrics = null; S.lyricsFor = null; S.lyIdx = -1; S.lyricsOnline = false; S.lyricsSearching = false; S.lyricsTried = null;
  if (!t || t.missing) return;
  const req = ++lyReq;
  let text = meta.lyrics[t.path] || null;
  try {
    if (!text && meta.lrcFiles[t.path]) text = await invoke('read_text', { path: meta.lrcFiles[t.path] });
    if (!text) text = await invoke('read_lyrics', { path: t.path });
    if (!text) { const p = findLrcInFolder(t); if (p) text = await invoke('read_text', { path: p }); }
  } catch { text = null; }
  if (req !== lyReq) return;
  if (!text && settings.onlineLyrics && !settings.offline) {
    // Своего текста нет — спросим открытые базы (LRCLIB, NetEase, Genius…). Найденное сохраняется, второй раз в сеть не пойдём.
    S.lyricsSearching = true;
    if (S.nowOpen && settings.nowSide === 'lyrics') renderNowRight();
    const r = await fetchOnlineLyrics(t, force);
    if (req !== lyReq) return;
    S.lyricsSearching = false;
    if (r && !r.text) S.lyricsTried = r.tried;
    if (r && r.text) { text = r.text; S.lyricsOnline = r.source || 'LRCLIB'; }
  }
  S.lyrics = parseLrc(text || '');
  if (S.lyrics && S.lyrics.synced) for (const l of S.lyrics.lines) l.ws = l.words ? wordEnds(l) : estimateWords(l);
  S.lyricsFor = t.path;
  S.onPush && S.onPush();
  readWords();
  if (settings.lyrTranslate) translateLyrics();
  $('#b-lyrics').classList.toggle('on', !!S.lyrics);
  if (S.nowOpen && settings.nowSide === 'lyrics') renderNowRight();
  drawPanel();
}

export function updateLyricsLine(force = false) {
  panelLine();
  if (!S.nowOpen || !S.lyrics || !S.lyrics.synced) return;
  const box = $('#ly');
  if (!box) return;
  const i = lineAt(S.lyrics, engine.time);
  box.classList.toggle('nokara', settings.karaoke === false);
  if (i !== S.lyIdx || force) {
    const old = box.querySelector('.ly.cur');
    if (old) old.classList.remove('cur');
    S.lyIdx = i;
    const el = box.querySelector(`[data-li="${i}"]`);
    if (el) {
      el.classList.add('cur');
      // Положение строки считаем от самого окна текста: offsetTop отсчитывается от другого
      // предка, и в раскладках, где над текстом стоит название (Журнал), строка улетала из виду.
      const dy = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
      glideTo(box, box.scrollTop + dy - box.clientHeight / 2 + el.offsetHeight / 2, { tau: 140 });
    } else if (i < 0) glideTo(box, 0, { tau: 140 });
  }
  karaoke(box, i, engine.time);
}

/** Слова строки для караоке: метки из .lrc или (1.34) оценка по слогам. null — строка целиком. */
function lineWords(l) {
  if (l.words) return l.words;
  return settings.karaokeWords !== false && l.ws ? l.ws : null;
}

/** Караоке: слова подсвечиваются по меткам (или по оценке), текущее слово заполняется плавно. */
function karaoke(box, i, t) {
  const l = S.lyrics.lines[i];
  const el = l && box.querySelector(`[data-li="${i}"]`);
  if (!el || settings.karaoke === false) return;
  const ws = lineWords(l) ? l.ws : null;
  if (ws) {
    el.querySelectorAll('.kw').forEach((w, k) => {
      const wd = ws[k];
      if (!wd) return;
      const on = t >= wd.e - 0.02;
      const cur = !on && t >= wd.t - 0.05;
      if (on !== w.classList.contains('on')) w.classList.toggle('on', on);
      if (cur !== w.classList.contains('cur')) w.classList.toggle('cur', cur);
      if (cur) w.style.setProperty('--wp', Math.min(1, Math.max(0, (t - wd.t) / Math.max(0.05, wd.e - wd.t))).toFixed(3));
    });
  } else {
    el.style.setProperty('--kp', Math.min(1, Math.max(0, (t - l.t) / Math.max(0.1, l.end - l.t))).toFixed(3));
  }
}

// ================= Перевод текста (1.34) =================

/** Язык перевода: из настройки или язык интерфейса. */
export const transLang = () => (settings.lyrTransLang && settings.lyrTransLang !== 'auto' ? settings.lyrTransLang : LANG === 'en' ? 'en' : 'ru');

export async function translateLyrics() {
  const t = curTrack();
  if (!t || !S.lyrics || S.lyricsFor !== t.path) return;
  if (S.lyTr && S.lyTr.for === t.path && (S.lyTr.lines || S.lyTr.busy)) return;
  if (settings.offline) { S.lyTr = { for: t.path, err: true }; return; }
  const to = transLang();
  S.lyTr = { for: t.path, busy: true };
  if (S.nowOpen && settings.nowSide === 'lyrics') renderNowRight();
  try {
    const r = await invoke('lyrics_translate', { lines: S.lyrics.lines.map((l) => l.text || ''), to });
    if (curTrack() !== t) return;
    const same = r.from && r.from.split('-')[0] === to.split('-')[0];
    S.lyTr = { for: t.path, lines: same ? null : r.lines, source: same ? '' : r.source, same };
    if (same) toast('Текст уже на языке перевода', 1800);
  } catch (e) {
    S.lyTr = { for: t.path, err: true };
    if (curTrack() === t) toast(String(e), 4000);
  }
  if (S.nowOpen && settings.nowSide === 'lyrics' && curTrack() === t) renderNowRight();
}

export function toggleTranslate() {
  if (!settings.lyrTranslate && settings.offline) { toastGo('Включён режим без интернета', 'online'); return; }
  settings.lyrTranslate = !settings.lyrTranslate;
  saveSettings();
  if (settings.lyrTranslate) translateLyrics();
  renderNowRight();
}

// ================= Очередь =================

export function toggleQueue(force) {
  S.queueOpen = force !== undefined ? force : !S.queueOpen;
  const q = $('#queue');
  if (S.queueOpen) show(q);
  else if (!q.classList.contains('hidden')) {
    // Место освобождается сразу, а сама панель уезжает поверх.
    const r = q.getBoundingClientRect();
    q.style.setProperty('--qt', `${r.top}px`); q.style.setProperty('--qh', `${r.height}px`); q.style.setProperty('--qr', `${innerWidth - r.right}px`);
    fadeHide(q, 200);
  }
  renderQueue();
  drawPanel();
  updateButtons();
  setTimeout(() => S.vl && S.vl.update(true), 0);
}

export function qItem(i, cls = '') {
  const q = track(i);
  return `<div class="q-item ${cls}" data-qi="${i}" draggable="false">
    ${cls ? '' : `<span class="grip">${I.grip}</span>`}
    <div class="r-cover">${coverHtml(q.cover, false, 128)}</div>
    <div class="q-text"><div class="r-title">${esc(q.title)}</div><div class="r-sub">${esc(q.artist || UNKNOWN_ARTIST)}</div></div>
    ${cls ? '' : `<button class="icon-btn q-x" data-qx="${i}" title="Убрать">${I.close}</button>`}
  </div>`;
}

export function renderQueue() {
  drawPane();
  if (!S.queueOpen) return;
  const list = $('#queue-list');
  // 1.39.4: строки узнаём по треку (и номеру повтора) и переставляем, а не рисуем заново.
  const n = new Map(), items = [];
  const label = (key, text, cls = 'overline q-label', style = '') => items.push({ key, text, html: () => `<div class="${cls}" style="${style}">${text}</div>` });
  const row = (i, cls = '') => {
    const t = track(i), p = S.queue[i], k = n.get(p) || 0;
    n.set(p, k + 1);
    items.push({ i, move: `${p}\u0001${k}`, key: `${p}\u0001${k}\u0001${cls}\u0001${t.title}\u0001${t.artist}\u0001${t.cover}`, html: () => qItem(i, cls) });
  };
  if (!S.queue.length) label('empty', tl('Очередь пуста.'), 'muted', 'padding:16px');
  else {
    label('now', tl('Сейчас'));
    row(S.qi, 'current');
    const end = Math.min(S.queue.length, S.qi + 301);
    if (S.qi + 1 < end) label('next', tl(`Далее · ${S.queue.length - S.qi - 1}`));
    for (let i = S.qi + 1; i < end; i++) row(i);
    if (S.queue.length > end) label('more', tl(`И ещё ${S.queue.length - end}…`), 'caption', 'padding:8px');
  }
  drawQueue(list, items);
}

export function moveInQueue(from, to) {
  if (from === to || from <= S.qi || to <= S.qi) return;
  const [p] = S.queue.splice(from, 1);
  S.queue.splice(to, 0, p);
  afterQueueChange();
}

export function removeFromQueue(i) {
  if (i === S.qi) return;
  const q = S.queue, title = track(i).title, [p] = q.splice(i, 1);
  if (i < S.qi) S.qi--;
  let k = -1;
  if (S.orig) { k = S.orig.indexOf(p); if (k >= 0) S.orig.splice(k, 1); }
  afterQueueChange();
  toastUndo(`«${title}» убран из очереди`, () => {
    // Включили другую музыку: возвращать некуда.
    if (S.queue !== q) return false;
    const at = Math.min(i, q.length);
    q.splice(at, 0, p);
    if (at <= S.qi) S.qi++;
    if (S.orig && k >= 0) S.orig.splice(Math.min(k, S.orig.length), 0, p);
    afterQueueChange();
  });
}

/** Убрать из очереди сразу несколько (второе окно, 2.5). Играющая песня остаётся. */
export function dropFromQueue(idxs) {
  const at = idxs.filter((i) => i !== S.qi && S.queue[i] !== undefined);
  if (at.length < 2) { if (at.length) removeFromQueue(at[0]); return; }
  const drop = new Set(at), was = { q: S.queue, orig: S.orig }, gone = at.map((i) => S.queue[i]), now = S.queue.filter((_, i) => !drop.has(i));
  S.qi -= at.filter((i) => i < S.qi).length;
  S.queue = now;
  if (S.orig) { S.orig = S.orig.slice(); for (const p of gone) { const k = S.orig.indexOf(p); if (k >= 0) S.orig.splice(k, 1); } }
  const size = now.length;
  afterQueueChange();
  toastUndo(tl(`Убрано из очереди: ${tracksWord(at.length)}`), () => {
    // Очередь с тех пор меняли: возвращать некуда.
    if (S.queue !== now || now.length < size) return false;
    const cur = S.queue[S.qi], k = was.q.indexOf(cur);
    if (k < 0) return false;
    S.queue = [...was.q, ...now.slice(size)]; S.qi = k; S.orig = was.orig && [...was.orig, ...now.slice(size)];
    afterQueueChange();
  });
}

/** Перенести песни очереди перед номером `to`. Возвращает номер первой на новом месте. */
export function placeInQueue(idxs, to) {
  const at = idxs.filter((i) => i > S.qi && i < S.queue.length);
  if (!at.length) return -1;
  const r = moveItems(S.queue, at, Math.max(S.qi + 1, to));
  S.queue.splice(0, S.queue.length, ...r.list);
  afterQueueChange();
  return r.at;
}

export function clearQueue() {
  if (S.queue.length < 2) return;
  const was = { q: S.queue, qi: S.qi, orig: S.orig }, now = [S.queue[S.qi]];
  S.queue = now; S.qi = 0; S.orig = null;
  afterQueueChange();
  const auto = now.length; // автопродолжение могло сразу дописать похожее
  toastUndo('Очередь очищена', () => {
    if (S.queue !== now) return false;
    // Добавленное после очистки остаётся в конце. Уже слушаем дальше — остаётся и автопродолжение.
    const more = now.slice(S.qi ? 1 : auto);
    S.queue = [...was.q, ...more]; S.qi = S.qi ? was.q.length + S.qi - 1 : was.qi; S.orig = was.orig && [...was.orig, ...more];
    afterQueueChange();
  });
}

/** Вставить треки в очередь перед номером `i` (перетащили мышью). */
export function insertInQueue(paths, i) {
  if (!S.queue.length) { playTracks(paths.map((p) => S.byPath.get(p)).filter(Boolean), 0); return; }
  const at = Math.max(S.qi + 1, Math.min(i, S.queue.length));
  S.queue.splice(at, 0, ...paths);
  if (S.orig) S.orig.push(...paths);
  afterQueueChange();
  toast(paths.length > 1 ? `В очереди: +${tracksWord(paths.length)}` : 'Добавлено в очередь');
}

// ================= Таймер сна =================

export function setSleep(min) {
  if (S.sleep && S.sleep.timer) clearTimeout(S.sleep.timer);
  S.sleep = null;
  if (min === 'eot') { S.sleep = { eot: true }; toast('Остановлю после этого трека'); }
  else if (min > 0) {
    const ms = min * 60000;
    S.sleep = { at: Date.now() + ms, timer: setTimeout(() => { engine.fadeOutAndPause(15); S.sleep = null; updateButtons(); }, Math.max(0, ms - 15000)) };
    toast(`Таймер сна: ${min} мин`);
  } else toast('Таймер сна выключен');
  updateButtons();
}

export function checkSleepEndOfTrack(ended = false) {
  if (!S.sleep || !S.sleep.eot) return false;
  S.sleep = null;
  if (ended) { engine.stop(); }
  else { engine.pause(); engine.seek(0); }
  updateButtons();
  return true;
}

