// Glow для ПК — ui.js (часть интерфейса, вынесена из main.js).

import { flipBookDir, isBookDir } from './books.js';
import { bkText } from './bpmkey.js';
import { colHead, colText, colTime, colsOn, fitCols } from './cols.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { STYLES, applyTheme, extractPalette, mix } from './theme.js';
import { MOTIONS } from './visuals.js';
import { showMenu } from './dialogs.js';
import { addToQueue, next, playNext, playTracks, startMeters } from './player.js';
import { sel } from './settings.js';
import { pinToSidebar } from './sidebar.js';
import { QUALITY_PARTS } from './visuals.js';
import { setLavaQuality } from './scenes.js';
import { eqChain } from './peq.js';
import { S, isFav, ambient, curTrack, engine, favs, meta, saveMeta, settings, track, vis, visuals } from './state.js';
import { $, ROW, UNKNOWN_ARTIST, bigPic, esc, fmt, fmtLong, invoke, toast, tracksWord, picSrc } from './util.js';
import { go, render } from './views.js';
import { applyWeather } from './weather.js';
import { askRows, rowPrint } from './print.js';
import { dressTitle } from './letters.js';
import { placeScape, scapeOn } from './scapes.js';
import { placeStage } from './stage.js';
import { applyPlayerLook, normalizePlayer } from './playerlook.js';
import { nowLook } from './stylekit.js';
import { applyEra } from './eras.js';
import { applyAlive } from './alive.js';
import { earBands, rgBoost } from './pure.js';
import { glideTo } from './glide.js';
import { qualTag } from './quality.js';
import { filterItems, filterNone } from './filter.js';
import { drawPickbar } from './pickbar.js';
import { nearCmd, nearItems } from './pane.js';

// ================= Тема =================

export let themeReq = 0;
let stageT = 0;
/**
 * Свет, краска и стекло под новый стиль. В мастерской стиль меняется на каждом шаге ползунка, а пересчитать грани
 * всех обложек на экране долго: там ждём, пока ползунок остановится. Живая картина меняется сразу.
 */
function stageSoon() {
  clearTimeout(stageT); stageT = 0;
  if (!document.body.classList.contains('editing')) { placeStage(); return; }
  placeScape();
  stageT = setTimeout(placeStage, 200);
}

export async function refreshTheme() {
  const t = curTrack();
  const url = t && t.cover ? picSrc(t.cover, 512) : null;
  const req = ++themeReq;
  syncScene();
  const pal = url ? await extractPalette(url) : null;
  if (req !== themeReq) return;
  S.palette = pal;
  S.theme = applyTheme(settings, pal);
  S.onPush && S.onPush();
  applyEra(settings.style);
  applyAlive();
  const own = (STYLES[settings.style] || {}).user ? nowLook(STYLES[settings.style].layers) : null;
  // В мастерской виден плеер самого стиля. В остальное время свой плеер из Design Lab главнее.
  const look = document.body.classList.contains('editing') ? own || settings.playerLook : settings.playerLook || own;
  applyPlayerLook(look ? normalizePlayer(look) : null);
  visuals.setTheme(backgroundTheme(S.theme));
  ambient.set(S.theme.fx || (settings.styleMotifs !== false ? S.theme.motif : null), S.theme, settings.animations);
  applyWeather();
  stageSoon();
  // Яркая обложка — стекло темнее, чтобы кнопки и время читались (1.40): 0 — обычная, 1 — светлая и сочная.
  const lum = pal ? Math.min(1, Math.max(0, (pal.lightness - 0.38) * 2.2 + Math.max(0, pal.saturation - 0.45) * 0.9)) : 0;
  document.body.style.setProperty('--gdim', lum.toFixed(2));
  startMeters();
  dressTitle(); // голография красит название целиком, другие стили — по буквам
  const bgUrl = url ? `url("${url}")` : 'none';
  $('#bg-art').style.backgroundImage = bgUrl;
  $('#now-blur').style.backgroundImage = settings.nowBg === 'design' ? 'none' : bgUrl;
}

/**
 * Фон открытой песни: по настройке «Фон открытой песни» берёт цвета дизайна стиля, а не обложки.
 * Интерфейс (кнопки, прогресс) остаётся на цвете обложки — меняется только визуал.
 */
export function backgroundTheme(th) {
  if (settings.nowBg !== 'design') return th;
  const st = STYLES[settings.style] || STYLES.aura;
  const accent = st.accent || th.accent;
  return { ...th, accent, second: st.second || mix(accent, '#000000', 0.25) };
}

/** Сцене нужна обложка и треки альбома (луны у планеты). */
export function sceneTrack() {
  const t = curTrack();
  if (!visuals.scenes.active) return;
  const al = t && t._album ? S.albumByKey.get(t._album) : null;
  visuals.scenes.setTrack(t, t && t.cover ? picSrc(t.cover, bigPic()) : null, al ? al.tracks : []);
}

/** Сцена: своя у стиля (у своего стиля — у его основы) или выбранная в настройках. */
export function syncScene() {
  const v = vis();
  const st = STYLES[settings.style] || {};
  const own = st.scene || (st.base && STYLES[st.base] && STYLES[st.base].scene);
  const scene = v.scene && v.scene !== 'auto' ? v.scene : settings.scene && settings.scene !== 'auto' ? settings.scene : own || 'none';
  const was = visuals.scenes.kind;
  visuals.scenes.set(scene);
  const now = $('#now');
  now.classList.toggle('has-scene', visuals.scenes.active);
  now.dataset.scene = visuals.scenes.kind;
  if (was !== visuals.scenes.kind) visuals.scenes.imgSrc = undefined;
  sceneTrack();
}

export function applyVisualSettings() {
  const v = vis();
  visuals.setMode(scapeOn() ? 'none' : v.backdrop); // у этих стилей фон свой, на холсте только сцена
  visuals.particlesOn = v.particles;
  visuals.preset = settings.partPreset || 'style';
  visuals.partMul = (settings.partCount || 1) * (QUALITY_PARTS[settings.quality] || 1);
  setLavaQuality(settings.quality || 'medium');
  visuals.setQuality(settings.quality || 'medium');
  visuals.engine.setBeatSensitivity(settings.beatSens ?? 0.3);
  visuals.coverStrength = settings.coverStrength ?? 0.5;
  visuals.ringStrength = settings.ringStrength ?? 0.5;
  visuals.beatDelay = settings.beatDelay;
  visuals.animations = settings.animations;
  const now = $('#now');
  now.classList.toggle('mode-blur', v.backdrop === 'blur');
  syncScene();
  const c = $('#now-cover');
  for (const m of Object.keys(MOTIONS)) c.classList.toggle(`motion-${m}`, v.motion === m);
  c.style.setProperty('--pulse', 0);
}

/** Дорога за окном слышна только в «Машине». */
export const roadNow = () => (settings.place === 1 && settings.road !== false ? settings.roadK ?? 0.5 : 0);
export function applyAudio() {
  engine.setVolume(settings.volume);
  engine.setMuted(settings.muted);
  engine.gapless = settings.gapless;
  engine.crossfade = settings.crossfade || 0;
  engine.setReplayGain(settings.replayGain, (settings.rgPreamp || 0) + rgBoost(settings.rgTarget, settings.eq));
  const eq = settings.eq;
  const chain = eqChain(eq);
  engine.setEq(chain.bands);
  engine.setPreamp(chain.preamp);
  engine.setBalance(eq.balance || 0);
  engine.setLimiter(eq.limiter);
  engine.setTrimSilence(settings.trimSilence);
  engine.setMono(settings.mono);
  engine.setCrossfeed(+settings.crossfeed || 0);
  engine.setNight(settings.nightMode);
  engine.setPlace(settings.place, settings.placeK ?? 0.7);
  engine.setRoad(roadNow());
  engine.setSpace(+settings.space || 0);
  engine.setEarEq(...earBands(settings.earFix, settings.earFixK));
  engine.setRestore(settings.restoreHigh, settings.restorePunch);
  engine.setSmartCrossfade(settings.smartCrossfade !== false);
  engine.setWantWave(settings.seekLook !== 'line');
  engine.setDj && engine.setDj(settings.dj === true, +settings.djBars || 8);
  engine.setExclusive(settings.audioExclusive).catch((e) => console.warn('exclusive', e));
  engine.setSecond(settings.audioDevice2 || '', settings.audioVol2 ?? 1, Math.round(settings.audioShift2 || 0));
  if (engine.device !== (settings.audioDevice || '')) engine.setDevice(settings.audioDevice).catch((e) => console.warn('audio device', e));
  engine.setCore(settings.audioCore !== 'web');
}

// ================= Разметка общих элементов =================

export function coverHtml(path, eager = false, size = 512) {
  return path
    ? `<img src="${esc(picSrc(path, size))}" ${eager ? '' : 'loading="lazy"'} decoding="async" alt="" draggable="false">`
    : `<div class="ph">${I.music}</div>`;
}

export function starsHtml(r, cls = '') {
  let h = `<div class="stars${r ? ' has' : ''} ${cls}" data-act="rate">`;
  for (let n = 1; n <= 5; n++) h += `<button data-star="${n}" class="${n <= r ? 'on' : ''}" title="${n}">${I.star}</button>`;
  return h + '</div>';
}

export function techText(t, short = false) {
  if (!t || t.missing) return '';
  const k = t.sample_rate ? `${(t.sample_rate / 1000).toFixed(1).replace('.0', '')} кГц` : '';
  if (short) return [t.format, t.sample_rate ? `${(t.sample_rate / 1000).toFixed(1).replace('.0', '')}${t.bit_depth ? '/' + t.bit_depth : ''}` : ''].filter(Boolean).join(' ');
  return [t.format, k, t.bit_depth ? `${t.bit_depth} бит` : '', t.bitrate ? `${t.bitrate} кбит/с` : '', t.channels === 1 ? 'моно' : ''].filter(Boolean).join(' · ');
}
export const isStudio = () => settings.style === 'studio';

export function rowHtml(t, i, ctx) {
  const cur = curTrack();
  const playing = cur && cur.path === t.path;
  const num = playing
    ? `<span class="eqbars ${engine.playing ? '' : 'paused'}"><i></i><i></i><i></i></span>`
    : `<span class="r-n">${ctx.numbers === 'track' && t.track_no ? t.track_no : i + 1}</span><span class="r-playbtn">${I.play}</span>`;
  const r = meta.ratings[t.path] || 0;
  const fav = isFav(t.path);
  const cols = (ctx.cols || fitCols(900, colsOn(), !!ctx.third)).ids;
  const cell = {
    own: () => `<div class="r-album">${ctx.third === 'played' ? t._when || '' : esc(t._why || '')}</div>`,
    album: () => `<div class="r-album">${esc(t.album)}</div>`,
    format: () => `<div>${t.missing ? '' : qualTag(t) || `<span class="r-tech">${esc(techText(t, true))}</span>`}</div>`,
    rating: () => `<div>${t.missing ? '' : starsHtml(r)}</div>`,
    fav: () => `<button class="r-fav${fav ? ' on' : ''}" data-act="fav" title="Избранное">${fav ? I.heartFill : I.heart}</button>`,
    time: () => `<div class="r-dur time">${colTime(t)}</div>`,
  };
  // Темп и ключ в подписи не нужны, когда у них есть свои столбцы.
  const bk = settings.showBpm !== false && !t.missing && !cols.includes('bpm') && !cols.includes('key') ? bkText(t, true) : '';
  const ql = t.missing || cols.includes('format') ? '' : qualTag(t);
  return `<div class="row${playing ? ' playing' : ''}${S.pick.has(i) ? ' sel' : ''}${flashPath === t.path ? ' found' : ''}${t.missing ? ' missing' : ''}" data-i="${i}" style="top:${i * ROW}px">
    <div class="r-num">${num}</div>
    <div class="r-main"><div class="r-cover">${coverHtml(t.cover, false, 128)}</div>
      <div class="r-text"><div class="r-title">${esc(t.title)}</div><div class="r-sub">${esc(t.artist || UNKNOWN_ARTIST)}${bk ? `<span class="r-bk">${esc(bk)}</span>` : ''}${ql}</div></div>${t.missing ? '' : rowPrint(t)}</div>
    ${cols.map((id) => (cell[id] ? cell[id]() : t.missing ? '<div></div>' : colText(id, t))).join('\n    ')}
  </div>`;
}

/** Виртуальный список: рисуем только видимые строки, чтобы медиатека на 20 000 треков не тормозила. */
/** Окно видимых строк [a, b) → [start, end): при прокрутке меняются только края, при обновлении — только
 *  строки, у которых сменился текст разметки. Остальные вместе с обложками остаются как были. */
function slide(box, [first, last], [start, end], html, force, added = () => {}) {
  const make = (a, b, where) => {
    if (a >= b) return;
    const t = document.createElement('template');
    const list = [];
    for (let i = a; i < b; i++) list.push(html(i).trim());
    t.innerHTML = list.join('');
    [...t.content.children].forEach((el, k) => { el._h = list[k]; });
    box[where](t.content);
    added(a, b);
  };
  if (start >= last || end <= first || box.children.length !== last - first) {
    box.textContent = '';
    make(start, end, 'append');
    return;
  }
  for (let i = first; i < start; i++) box.firstElementChild.remove();
  for (let i = end; i < last; i++) box.lastElementChild.remove();
  if (force) {
    let i = Math.max(first, start);
    for (const el of [...box.children]) {
      const h = html(i).trim();
      if (h !== el._h) {
        const t = document.createElement('template');
        t.innerHTML = h;
        const now = t.content.firstElementChild;
        now._h = h;
        keepPics(el, now);
        el.replaceWith(now);
      } else if (el.matches('.row')) el.classList.toggle('sel', S.pick.has(i));
      i++;
    }
  }
  make(start, Math.min(first, end), 'prepend');
  make(Math.max(last, start), end, 'append');
}

/** Та же картинка остаётся тем же элементом: она уже раскодирована и не моргнёт. */
export function keepPics(from, to) {
  const had = new Map();
  for (const m of from.querySelectorAll('img')) if (m.complete && m.naturalWidth && !m.className) had.set(m.getAttribute('src'), [...(had.get(m.getAttribute('src')) || []), m]);
  if (!had.size) return;
  for (const m of to.querySelectorAll('img')) {
    const l = !m.className && had.get(m.getAttribute('src'));
    if (l && l.length) m.replaceWith(l.pop());
  }
}

/** Сетка карточек (1.39.4): в разметке только видимые ряды и запас вокруг, остальное место держат отступы. */
export function mountGrid(box, all, plain, text = (x) => `${x.name || folderName(x.path)} ${x.artist || ''}`) {
  const content = $('#content');
  // 2.2: Ctrl+F отбирает карточки; сетка при этом рисуется заново в чистом блоке.
  const f = filterItems(box, all, 'grid', () => {
    const next = box.cloneNode(false);
    next.style.padding = '';
    box.replaceWith(next);
    mountGrid(next, all, plain, text);
  }, text);
  const items = f.items;
  S.gsel = -1;
  if (f.none) { box.innerHTML = filterNone(); S.vl = { update() {}, refresh() {}, box, all }; return; }
  // Номер карточки — для стрелок (peek.js).
  const card = (x, i) => plain(x).replace(/class="([^"]*)"/, (_, c) => `class="${c}${i === S.gsel ? ' gsel' : ''}" data-gi="${i}"`);
  let first = 0, last = 0, cols = 1, pitch = 0, padT = 0, padB = 0, busy = false;
  const pads = (a, b) => { padT = a; padB = b; box.style.paddingTop = `${a}px`; box.style.paddingBottom = `${b}px`; };
  const measure = () => {
    if (!box.children.length) return;
    const st = getComputedStyle(box);
    const c = st.display === 'grid' ? st.gridTemplateColumns.split(' ').length : 1;
    const gap = parseFloat(st.rowGap) || 0;
    const rows = Math.ceil(box.children.length / c);
    cols = c;
    pitch = (box.offsetHeight ? box.getBoundingClientRect().height - padT - padB + gap : 0) / rows;
  };
  const update = (force) => {
    if (!box.isConnected || busy) return;
    busy = true;
    try {
      if (!last && items.length) { slide(box, [0, 0], [0, Math.min(items.length, 24)], (i) => card(items[i], i), false); last = Math.min(items.length, 24); }
      if (force) measure();
      if (!pitch) return;
      const vh = content.clientHeight, top = box.getBoundingClientRect().top - content.getBoundingClientRect().top;
      const rows = Math.ceil(items.length / cols), more = Math.max(2, Math.ceil(vh / pitch * 0.7));
      // Наклон фото у «Полароида» зависит от номера карточки: сдвигаем начало так, чтобы он не менялся.
      const step = document.body.dataset.cover === 'polaroid' ? (cols % 6 === 0 ? 1 : cols % 3 === 0 ? 2 : cols % 2 === 0 ? 3 : 6) : 1;
      let a = Math.max(0, Math.min(rows - 1, Math.floor(-top / pitch) - more));
      a -= a % step;
      const b = Math.max(a + 1, Math.min(rows, Math.ceil((vh - top) / pitch) + more));
      const start = a * cols, end = Math.min(items.length, b * cols);
      if (!force && start === first && end === last) return;
      slide(box, [first, last], [start, end], (i) => card(items[i], i), force);
      first = start; last = end;
      pads(a * pitch, Math.max(0, rows - b) * pitch);
    } finally { busy = false; }
  };
  // Сменилась ширина, стиль или шрифт: колонок и высота ряда другие. Верхняя карточка остаётся на месте.
  const ro = new ResizeObserver(() => {
    if (!box.isConnected) { ro.disconnect(); return; }
    const c0 = cols, p0 = pitch;
    if (!p0 || !box.offsetHeight) return;
    const off = content.scrollTop + box.getBoundingClientRect().top - content.getBoundingClientRect().top;
    const i = (content.scrollTop - off) / p0 * c0;
    measure();
    if (cols === c0 && Math.abs(pitch - p0) < 0.05) return;
    update(true);
    if (i > 0) { content.scrollTop = off + Math.floor(i / cols) * pitch + (c0 === cols ? (i / cols % 1) * pitch : 0); update(); }
  });
  // Для стрелок: где карточка на экране, сколько их в ряду и какая первой видна целиком.
  const grid = {
    items, cols: () => cols,
    place: (i) => ({ top: box.getBoundingClientRect().top + Math.floor(i / cols) * pitch, height: pitch - (parseFloat(getComputedStyle(box).rowGap) || 0) }),
    seen: () => Math.max(0, Math.ceil((content.getBoundingClientRect().top - box.getBoundingClientRect().top) / (pitch || 1))) * cols,
  };
  S.vl = { update, refresh: () => update(true), box, grid, all };
  update(true);
  ro.observe(box);
}

/** Строки ниже `from` съезжают на своё место: dir 1 — снизу (строку убрали), −1 — сверху (вернули). */
export function shiftRows(from, dir) {
  if (!S.vl || settings.animations === false) return;
  for (const r of S.vl.box.children) {
    if (+r.dataset.i >= from) r.animate([{ transform: `translateY(${dir * ROW}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    else if (dir < 0 && +r.dataset.i === from - 1) r.animate([{ opacity: 0 }, {}], { duration: 220 });
  }
}

export function mountList(host, all, ctx0 = {}) {
  // 2.2: кнопки-фильтры и Ctrl+F. Дальше список живёт с отобранными песнями, «Слушать» играет их же.
  const f = filterItems(host, all, 'list', () => mountList(host, all, ctx0));
  const items = f.items, ctx = { ...ctx0 };
  if (f.on) {
    const keep = new Set(items);
    if (ctx.idx) ctx.idx = ctx.idx.filter((_, i) => keep.has(all[i]));
    ctx.own = false;
  }
  if (host.id === 'tl' && host.parentElement) host.parentElement.classList.add('has-tl');
  S.viewList = items;
  S.viewCtx = ctx;
  S.sel = S.selFrom = -1;
  S.pick = new Set();
  // Показать только начало (песни в поиске): номера строк те же, играет и выделяется весь список.
  const count = Math.min(items.length, ctx.limit || Infinity);
  const width = () => host.clientWidth || $('#content').clientWidth || 900;
  const lay = () => { ctx.cols = fitCols(width(), colsOn(), !!ctx.third); host.style.setProperty('--cols', ctx.cols.tpl); return ctx.cols; };
  const head = () => `<div class="tl-n" title="${esc(tl('Выбрать столбцы'))}"><span>#</span><button class="tl-cols" data-cols>${I.columns}</button></div><div>Название</div>${ctx.cols.ids.map((id) => (id === 'own' ? `<div>${ctx.third === 'played' ? 'Когда' : 'Почему'}</div>` : `<div class="th-${id}">${colHead(id)}</div>`)).join('')}`;
  lay();
  drawPickbar();
  if (f.none) { host.innerHTML = filterNone(); S.vl = { update() {}, refresh() {}, box: host.firstElementChild, count: 0, all }; return; }
  host.innerHTML = `<div class="tl-head overline">${head()}</div>
    <div class="vlist" style="height:${count * ROW}px"></div>`;
  const box = host.querySelector('.vlist');
  const content = $('#content');
  let first = -1, last = -1;
  const update = (force) => {
    if (!box.isConnected) return;
    const top = box.getBoundingClientRect().top - content.getBoundingClientRect().top;
    const vh = content.clientHeight;
    const start = Math.max(0, Math.floor(-top / ROW) - 6);
    const end = Math.min(count, Math.ceil((vh - top) / ROW) + 6);
    if (!force && start === first && end === last) return;
    slide(box, [first, last], [start, end], (i) => rowHtml(items[i], i, ctx), force, (a, b) => askRows(items.slice(a, b)));
    first = start; last = end;
  };
  // Столбцы сменились или список стал другой ширины.
  const recols = () => { const was = ctx.cols.ids.join(); if (!box.isConnected || lay().ids.join() === was) return; host.querySelector('.tl-head').innerHTML = head(); update(true); };
  S.vl = { update, refresh: () => { recols(); update(true); }, recols, box, count, all };
  update(true);
  const ro = new ResizeObserver(() => { if (box.isConnected) recols(); else ro.disconnect(); });
  ro.observe(host);
}

// 1.27: файл из Проводника — список прокручивается к треку, строка подсвечивается.
let flashPath = null, flashT = 0;
export function revealTrack(path) {
  const i = S.viewList.findIndex((t) => t.path === path);
  if (i < 0 || !S.vl || i >= (S.vl.count ?? Infinity)) return;
  const content = $('#content');
  const box = S.vl.box;
  const top = box.getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop;
  glideTo(content, top + i * ROW - content.clientHeight / 2 + ROW / 2, { near: 1.2, tau: 110 });
  S.sel = S.selFrom = i;
  S.pick = new Set([i]);
  flashPath = path;
  clearTimeout(flashT);
  flashT = setTimeout(() => { flashPath = null; S.vl && S.vl.refresh(); }, 2600);
  S.vl.refresh();
}

export function viewHead({ title, metaText, cover, round = false, actions = true, extra = '', noCover = false }) {
  const coverPart = noCover ? '' : cover !== undefined ? `<div class="vh-cover${round ? ' round' : ''}">${coverHtml(cover, true)}</div>` : '';
  return `<div class="view-head">${coverPart}<div class="vh-text">
    <h1 class="display">${esc(title)}</h1>
    ${metaText ? `<div class="vh-meta">${metaText}</div>` : ''}
    ${actions || extra ? `<div class="actions">
      ${actions ? `<button class="btn primary" data-cmd="play-all">${I.play}Слушать</button><button class="btn" data-cmd="shuffle-all">${I.shuffle}Перемешать</button>` : ''}
      ${extra}
    </div>` : ''}</div></div>`;
}

export function listMeta(list) {
  const d = list.reduce((s, t) => s + (t.duration || 0), 0);
  return `${tracksWord(list.length)} · ${fmtLong(d, true)}`;
}

export const folderName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || p;

/** Обложки папки: своя картинка, иначе до четырёх разных обложек треков внутри. */
export function folderCovers(f) {
  const own = meta.folderCovers && meta.folderCovers[f.path];
  if (own) return [own];
  const seen = new Set();
  for (const t of f.tracks) {
    if (t.cover && !seen.has(t.cover)) { seen.add(t.cover); if (seen.size >= 4) break; }
  }
  return [...seen];
}

export function folderArt(f, small = false) {
  const cv = folderCovers(f);
  if (cv.length >= 4 && !small) return `<div class="mosaic">${cv.slice(0, 4).map((p) => coverHtml(p)).join('')}</div>`;
  if (cv.length) return coverHtml(cv[0]);
  return `<div class="ph">${I.folder}</div>`;
}

/** Общая длительность треков папки (1.19.1, как на телефоне). */
export const folderDur = (f) => f.tracks.reduce((s, t) => s + (t.duration || 0), 0);

export function folderCard(f) {
  const parent = f.path.replace(/[\\/][^\\/]*[\\/]?$/, '');
  return `<div class="card" data-go="folder" data-key="${esc(f.path)}" title="${esc(f.path)}">
    <div class="card-art">${folderArt(f)}<button class="card-play" data-cmd="play-folder" data-key="${esc(f.path)}">${I.play}</button></div>
    <div class="card-title">${esc(folderName(f.path))}</div><div class="card-sub">${tracksWord(f.tracks.length)} · ${fmtLong(folderDur(f), true)} · ${esc(folderName(parent))}</div></div>`;
}

export function folderMenu(path, x, y) {
  const f = S.folders.find((v) => v.path === path);
  if (!f) return;
  const paths = f.tracks.map((t) => t.path);
  const own = meta.folderCovers && meta.folderCovers[path];
  showMenu(`<button class="mi" data-m="play">${I.play}Слушать папку</button><button class="mi" data-m="shuffle">${I.shuffle}Перемешать</button>
    <button class="mi" data-m="next">${I.next}Играть следующим</button><button class="mi" data-m="queue">${I.queue}Добавить в очередь</button>
    <div class="mi-sep"></div>${nearItems('folder')}<button class="mi" data-m="pin">${I.pin}Закрепить в меню</button><button class="mi" data-m="cover">${I.album}Выбрать обложку…</button>
    ${own ? `<button class="mi" data-m="reset">${I.refresh}Вернуть обложку из треков</button>` : ''}
    ${folderCovers(f).length ? `<button class="mi" data-m="folderjpg">${I.check}Сохранить обложку в папку (folder.jpg)</button>` : ''}
    <button class="mi" data-m="book">${isBookDir(path) ? I.check : I.book}${isBookDir(path) ? 'Это не книги' : 'Это книги или подкасты'}</button>
    <button class="mi" data-m="reveal">${I.folder}Открыть в проводнике</button>`, x, y, async (cmd) => {
    if (nearCmd(cmd, 'folder', path)) return;
    if (cmd === 'book') flipBookDir(path);
    else if (cmd === 'play') playTracks(f.tracks, 0);
    else if (cmd === 'shuffle') playTracks(f.tracks, Math.floor(Math.random() * f.tracks.length), { shuffle: true });
    else if (cmd === 'next') playNext(paths);
    else if (cmd === 'queue') addToQueue(paths);
    else if (cmd === 'reveal') invoke('reveal', { path: f.tracks[0].path });
    else if (cmd === 'pin') pinToSidebar('folder', path, folderName(path));
    else if (cmd === 'folderjpg') {
      try {
        const dest = await invoke('write_folder_image', { src: folderCovers(f)[0], folder: path });
        toast(`Сохранено: ${dest}`, 3500);
      } catch (e) { toast(String(e), 4000); }
    }
    else if (cmd === 'cover') {
      const img = await invoke('pick_image').catch(() => null);
      if (!img) return;
      meta.folderCovers = meta.folderCovers || {};
      meta.folderCovers[path] = img;
      saveMeta(); render($('#content').scrollTop); toast('Обложка папки изменена');
    } else if (cmd === 'reset') {
      delete meta.folderCovers[path];
      saveMeta(); render($('#content').scrollTop);
    }
  });
}

export function albumCard(a) {
  return `<div class="card" data-go="album" data-key="${esc(a.key)}">
    <div class="card-art">${coverHtml(a.cover)}<button class="card-play" data-cmd="play-album" data-key="${esc(a.key)}">${I.play}</button></div>
    <div class="card-title">${esc(a.name)}</div><div class="card-sub">${esc(a.artist)}${a.year ? ' · ' + esc(a.year) : ''}</div></div>`;
}

export function artistCard(r) {
  return `<div class="card round" data-go="artist" data-key="${esc(r.name)}">
    <div class="card-art">${coverHtml(r.cover)}</div>
    <div class="card-title">${esc(r.name)}</div><div class="card-sub">${tracksWord(r.tracks.length)}</div></div>`;
}

export function emptyHtml(icon, title, text, button = '') {
  return `<div class="empty"><div class="big-ico">${I[icon]}</div><div class="heading">${esc(title)}</div><div>${text}</div>${button}</div>`;
}
