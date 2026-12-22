// Glow для ПК — экран «Синхронизация» (Glow 2.0): обе медиатеки, ПК и телефон, в одном списке.
// Устройства равны: пользователь сам выбирает, что куда скопировать и что где удалить.
// Ничего не копируется и не удаляется само. Протокол — docs/SYNC-PROTOCOL.md.

import { I } from './icons.js';
import { confirmModal } from './dialogs.js';
import { partyFromPhone, webLists } from './connect.js';
import { t } from './i18n.js';
import { scan, watchFolders } from './library.js';
import { applyDataDoc, fmtSize, groupSyncItems, mergeLibraries, pcDataDoc } from './pure.js';
import { renderSidebar } from './sidebar.js';
import { S, favs, meta, saveMeta, saveSettings, settings } from './state.js';
import { emptyHtml, viewHead } from './ui.js';
import { $, $$, LANG, TAURI, esc, fmt, invoke, norm, plural, toast } from './util.js';
import { videoPosFromPhone, videosForPhone } from './video.js';
import { render } from './views.js';

const EN = LANG === 'en';
const size = (b) => fmtSize(b, EN);
const LIMIT = 3000;
const FILTERS = { all: 'Все', pc: 'Только на ПК', phone: 'Только на телефоне', both: 'На обоих' };
const GROUPS = { artist: 'По исполнителям', album: 'По альбомам', format: 'По форматам', none: 'Без групп' };
const MARK = { pc: 'ПК', phone: 'Телефон', both: 'Оба' };

/** Состояние экрана. Меняет только этот модуль. */
const Y = {
  info: null, hello: null, lib: null, loading: false, err: '',
  filter: 'all', group: 'artist', q: '', sel: new Set(), last: -1,
  jobs: [], showQr: false, items: [], itemsFor: null, libFor: null, visible: [], dataBusy: false,
  shelf: [], shelfOpen: false, shelfSel: new Set(),
};

const uid = (it) => (it.pc ? `p:${it.pc.path}` : `r:${it.phone.id}`);
const fileName = (p) => String(p).split(/[\\/]/).pop();
const onView = () => S.view.name === 'sync';
const redraw = () => { if (onView()) render($('#content').scrollTop); };

// ================= Связь с Rust =================

async function refreshInfo() {
  try { Y.info = await invoke('sync_status'); } catch (e) { Y.info = { running: false, error: String(e) }; }
  try { Y.backups = await invoke('sync_backups'); } catch { Y.backups = null; }
  await loadShelf();
}

// ================= Отложенные (1.18) =================
// Файлы лежат в «Музыка/Glow/Отложенные», но в медиатеку Glow не попадают ни на ПК, ни на телефоне.

async function loadShelf() {
  try { Y.shelf = (await invoke('shelf_list')) || []; } catch { Y.shelf = []; }
  const alive = new Set(Y.shelf.map((x) => x.path));
  for (const k of [...Y.shelfSel]) if (!alive.has(k)) Y.shelfSel.delete(k);
}

/** Ключ «имя|размер»: так телефон узнаёт свои копии отложенного. */
const shelfKey = (name, sz) => `${String(name).toLowerCase()}|${sz || 0}`;

async function shelvePc(list) {
  if (!list.length) return;
  const ok = await confirmModal(t('Отложить треки?'),
    `${esc(plural(list.length, 'файл', 'файла', 'файлов'))} ${t('переедут в папку «Отложенные». Они останутся на диске, но пропадут из медиатеки Glow на ПК и на телефоне. Вернуть можно здесь же.')}`, t('Отложить'));
  if (!ok) return;
  try {
    const n = await invoke('shelf_put', { items: list.map((it) => ({ path: it.pc.path, artist: it.pc.album_artist || it.artist || '', album: it.album || '' })) });
    toast(`${t('Отложено')}: ${n}`);
  } catch (e) { toast(String(e)); }
  for (const it of list) Y.sel.delete(uid(it));
  await loadShelf();
  scan(true);
}

async function shelfBack(paths) {
  if (!paths.length) return;
  try {
    const n = await invoke('shelf_back', { paths });
    toast(`${t('Возвращено в медиатеку')}: ${n}`);
  } catch (e) { toast(String(e)); }
  Y.shelfSel.clear();
  await loadShelf();
  ensureGlowFolder();
  scan(true);
  redraw();
}

function shelfHtml() {
  const n = Y.shelf.length;
  const total = Y.shelf.reduce((a, x) => a + (x.size || 0), 0);
  const head = `<div class="sy-qhead"><span class="heading">${t('Отложенные')}</span>
    <span class="caption">${n ? `${plural(n, 'трек', 'трека', 'треков')} · ${size(total)}` : t('пусто')}</span><span class="spacer"></span>
    ${n ? `<button class="btn" data-sy="shelf-toggle">${t(Y.shelfOpen ? 'Свернуть' : 'Показать')}</button>` : ''}
    <button class="btn" data-sy="shelf-folder">${I.folder}${t('Папка')}</button></div>`;
  if (!n) return `<div class="sy-q">${head}<div class="caption">${t('Отметь треки ниже и нажми «Отложить»: файлы останутся на диске ПК, но не будут видны в медиатеке Glow ни на ПК, ни на телефоне.')}</div></div>`;
  if (!Y.shelfOpen) return `<div class="sy-q">${head}</div>`;
  const sel = Y.shelf.filter((x) => Y.shelfSel.has(x.path));
  const rows = Y.shelf.slice(0, LIMIT).map((x, i) => {
    const on = Y.shelfSel.has(x.path);
    return `<div class="sy-row${on ? ' on' : ''}" data-shi="${i}"><span class="sy-check">${on ? I.check : ''}</span>
      <div class="sy-main"><div class="sy-title" data-noi18n>${esc(x.title || fileName(x.path))}</div>
      <div class="sy-sub caption" data-noi18n>${esc(x.artist || '')}${x.album ? ` — ${esc(x.album)}` : ''}</div></div>
      <span class="sy-fmt mono">${esc(x.format || '')}</span><span class="sy-size caption">${size(x.size)}</span>
      <span class="sy-dur caption">${fmt(x.duration)}</span><span class="sy-mark sy-shelf">${t('Отложен')}</span></div>`;
  }).join('');
  return `<div class="sy-q">${head}<div class="sy-btns">
    <button class="btn primary" data-sy="shelf-back"${sel.length ? '' : ' disabled'}>${I.refresh}${t('Вернуть в медиатеку')} · ${sel.length}</button>
    <button class="btn" data-sy="shelf-all">${t(sel.length === n ? 'Снять выбор' : 'Выбрать все')}</button></div>
    <div class="sy-jobs">${rows}</div></div>`;
}

function drawShelf() {
  const host = $('#sy-shelf');
  if (host) host.innerHTML = shelfHtml();
}

/** Резервные копии телефона, которые он прислал на ПК. */
function backupsHtml() {
  const b = Y.backups;
  if (!b || !b.list || !b.list.length) return `<div class="caption">${t('Резервных копий телефона на ПК пока нет. Телефон присылает их сам раз в сутки.')}</div>`;
  const last = b.list[0];
  const when = new Date(last.time * 1000).toLocaleString(EN ? 'en-GB' : 'ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<div class="caption">${t('Резервных копий телефона')}: ${b.list.length} · ${t('последняя')} <span data-noi18n>${esc(when)}, ${size(last.size)}</span></div>`;
}

async function loadPhone() {
  if (!Y.info || !Y.info.running || !Y.info.peer || Y.loading) return;
  Y.loading = true;
  Y.err = '';
  redraw();
  try {
    const [hello, lib] = await Promise.all([invoke('sync_peer_hello'), invoke('sync_peer_library')]);
    Y.hello = hello;
    Y.lib = lib || [];
  } catch (e) {
    Y.err = String(e);
  } finally {
    Y.loading = false;
    redraw();
  }
}

// ================= История, оценки, избранное, плейлисты =================

/** Что пришло с другого устройства — одной строкой. */
function dataSummary(n) {
  const parts = [];
  if (n.history) parts.push(`${t('в историю')} +${n.history}`);
  if (n.favorites) parts.push(`${t('в избранное')} +${n.favorites}`);
  if (n.ratings) parts.push(`${t('оценок')} ${n.ratings}`);
  if (n.playlists || n.newPlaylists) parts.push(`${t('плейлистов')} ${n.playlists + n.newPlaylists}`);
  return parts.length ? parts.join(', ') : t('нового нет');
}

/** Слить чужие данные в свои и показать результат. */
function mergeData(doc) {
  const n = applyDataDoc(doc || {}, S.tracks, meta, favs);
  saveMeta();
  renderSidebar();
  if (onView()) redraw();
  return n;
}

/** Обмен в обе стороны: забрать данные телефона, слить, отдать свои. Только для треков, что есть на обоих. */
async function exchangeData() {
  if (Y.dataBusy) return;
  Y.dataBusy = true;
  redraw();
  try {
    const remote = await invoke('sync_peer_data', { doc: null });
    const n = mergeData(remote);
    const res = await invoke('sync_peer_data', { doc: pcDataDoc(S.tracks, meta, favs) });
    const phone = res && res.message ? res.message : '';
    toast(`${t('ПК')}: ${dataSummary(n)}. ${t('Телефон')}: ${phone || t('готово')}`, 7000);
  } catch (e) {
    toast(`${t('Не удалось обменяться данными')}: ${e}`, 5000);
  } finally {
    Y.dataBusy = false;
    redraw();
  }
}

async function turnOn() {
  Y.info = await invoke('sync_start').catch((e) => ({ running: false, error: String(e) }));
  if (Y.info.running) { settings.syncOn = true; saveSettings(); }
  else toast(`${t('Не удалось включить синхронизацию')}: ${Y.info.error || ''}`);
  redraw();
  loadPhone();
}

async function turnOff() {
  Y.info = await invoke('sync_stop').catch(() => Y.info);
  settings.syncOn = false;
  saveSettings();
  redraw();
}

async function forget() {
  const ok = await confirmModal(t('Забыть телефон?'), t('Ключ сопряжения сменится, телефон нужно будет снова связать по QR-коду.'), t('Забыть'));
  if (!ok) return;
  Y.info = await invoke('sync_forget');
  Y.hello = null; Y.lib = null; Y.sel.clear(); Y.showQr = true;
  redraw();
}

/** Скачанное кладётся в «Музыка/Glow». Если этой папки нет в медиатеке — добавляем её. */
function ensureGlowFolder() {
  const dir = Y.info && Y.info.glow_dir;
  if (!dir) return;
  const n = (p) => norm(p).replace(/\\/g, '/').replace(/\/$/, '');
  const d = n(dir);
  if (settings.folders.some((f) => d === n(f) || d.startsWith(`${n(f)}/`))) return;
  settings.folders.push(dir);
  saveSettings();
  watchFolders();
  toast(t('Папка Музыка/Glow добавлена в медиатеку'));
}

// ================= Действия со списком =================

function selected() {
  return Y.items.filter((it) => Y.sel.has(uid(it)));
}

function sendToPhone(list) {
  const need = list.reduce((s, it) => s + (it.pc.size || 0), 0);
  const free = Y.hello && Y.hello.free;
  if (free != null && need > free) { toast(`${t('На телефоне не хватит места')}: ${size(need)} / ${size(free)}`, 4000); return; }
  queue(list.map((it) => ({
    kind: 'send', title: it.title, artist: it.pc.album_artist || it.artist, album: it.album,
    name: fileName(it.pc.path), path: it.pc.path, size: it.pc.size || 0, duration: it.duration || 0,
  })));
}

function fetchToPc(list, shelf = false) {
  const need = list.reduce((s, it) => s + (it.phone.size || 0), 0);
  const free = Y.info && Y.info.free;
  if (free != null && need > free) { toast(`${t('На ПК не хватит места')}: ${size(need)} / ${size(free)}`, 4000); return; }
  queue(list.map((it) => ({
    kind: 'fetch', title: it.title, artist: it.phone.album_artist || it.artist, album: it.album,
    name: it.phone.name || `${it.title}.${it.format.toLowerCase()}`, rid: it.phone.id, size: it.phone.size || 0, shelf,
  })));
}

async function queue(jobs) {
  if (!jobs.length) return;
  try { Y.jobs = await invoke('sync_queue', { jobs }); } catch (e) { toast(String(e)); return; }
  Y.sel.clear();
  toast(`${t('В очереди')}: ${plural(jobs.length, 'файл', 'файла', 'файлов')}`);
  drawQueue(); drawList();
}

async function deleteOnPc(list) {
  const ok = await confirmModal(t('Удалить с ПК?'),
    `${esc(plural(list.length, 'файл', 'файла', 'файлов'))} ${t('уйдут в корзину Windows. Вернуть их можно из корзины.')}`, t('Удалить'));
  if (!ok) return;
  let fail = 0;
  for (const it of list) { try { await invoke('trash_file', { path: it.pc.path }); } catch { fail++; } }
  for (const it of list) Y.sel.delete(uid(it));
  toast(fail ? `${t('Не удалось удалить')}: ${fail}` : t('Перемещено в корзину'));
  scan(true);
}

async function deleteOnPhone(list) {
  const ok = await confirmModal(t('Удалить с телефона?'),
    `${esc(plural(list.length, 'файл', 'файла', 'файлов'))} ${t('будут удалены с телефона. Это нельзя отменить с ПК.')}`, t('Удалить'));
  if (!ok) return;
  try {
    const r = await invoke('sync_peer_delete', { ids: list.map((it) => it.phone.id) });
    for (const it of list) Y.sel.delete(uid(it));
    const pending = (r && r.pending || []).length, failed = (r && r.failed || []).length;
    if (pending) toast(t('Подтверди удаление на телефоне'), 4000);
    else if (failed) toast(`${t('Не удалось удалить')}: ${failed}`);
    else toast(t('Удалено с телефона'));
  } catch (e) { toast(String(e)); }
  Y.lib = null;
  loadPhone();
}

// ================= Отрисовка =================

function spaceHtml(free, total) {
  if (free == null || !total) return '';
  const used = Math.max(0, Math.min(1, 1 - free / total));
  return `<div class="sy-space"><div style="width:${(used * 100).toFixed(1)}%"></div></div>
    <div class="caption">${t('Свободно')} ${size(free)} ${t('из')} ${size(total)}</div>`;
}

function pcCard() {
  const i = Y.info || {};
  return `<div class="sy-dev"><div class="sy-dev-ico">${I.pc}</div><div class="sy-dev-body">
    <div class="overline">${t('Этот ПК')}</div>
    <div class="heading" data-noi18n>${esc(i.name || 'PC')}</div>
    <div class="caption">${plural(S.tracks.length, 'трек', 'трека', 'треков')}</div>
    ${spaceHtml(i.free, i.total)}
    ${i.glow_dir ? `<div class="caption sy-path" title="${esc(i.glow_dir)}">${t('Скачанное')}: <span data-noi18n>${esc(i.glow_dir)}</span></div>` : ''}
  </div></div>`;
}

function qrHtml() {
  const i = Y.info;
  return `<div class="sy-qr-wrap"><div class="sy-qr">${i.qr || ''}</div><div class="sy-qr-text">
    <div class="body-strong">${t('Свяжи телефон')}</div>
    <div class="caption">${t('Открой Glow на телефоне → Синхронизация → «Сканировать QR-код». Телефон и ПК должны быть в одной Wi-Fi сети.')}</div>
    <div class="caption">${t('Адрес')}: <span class="mono" data-noi18n>${esc(i.ip)}:${i.port}</span></div>
    <div class="sy-btns"><button class="btn" data-sy="copy">${I.check}${t('Скопировать ссылку')}</button>
    ${i.peer ? `<button class="btn" data-sy="hide-qr">${t('Скрыть')}</button>` : ''}</div></div></div>`;
}

function phoneCard() {
  const i = Y.info || {};
  const p = i.peer;
  let body;
  if (!i.running) {
    body = `<div class="overline">${t('Телефон')}</div>
      <div class="heading" data-noi18n>${esc(p ? p.name : '')}</div>
      <div class="caption">${t('Синхронизация выключена. Связь идёт только по домашней Wi-Fi сети, без интернета и облака. При первом включении Windows спросит разрешение для Glow в брандмауэре — разреши доступ для частных сетей.')}</div>
      ${i.error ? `<div class="caption sy-err" data-noi18n>${esc(i.error)}</div>` : ''}
      <div class="sy-btns"><button class="btn primary" data-sy="on">${I.refresh}${t('Включить синхронизацию')}</button></div>`;
  } else if (!p || Y.showQr) {
    body = qrHtml() + `<div class="sy-btns"><button class="btn" data-sy="off">${t('Выключить')}</button></div>`;
  } else {
    const h = Y.hello || {};
    const status = Y.loading ? t('Загружаю медиатеку телефона…')
      : Y.err ? `${t('Нет связи')}: <span data-noi18n>${esc(Y.err)}</span>`
        : Y.lib ? plural(Y.lib.length, 'трек', 'трека', 'треков') : '';
    body = `<div class="overline">${t('Телефон')}${p.platform ? ` · ${esc(p.platform)}` : ''}</div>
      <div class="heading" data-noi18n>${esc(h.name || p.name || '')}</div>
      <div class="caption${Y.err ? ' sy-err' : ''}">${status}</div>
      ${spaceHtml(h.free, h.total)}
      ${backupsHtml()}
      <div class="sy-btns"><button class="btn" data-sy="reload">${I.refresh}${t('Обновить')}</button>
        <button class="btn" data-sy="data"${Y.dataBusy ? ' disabled' : ''}>${I.refresh}${t(Y.dataBusy ? 'Обмен…' : 'История и плейлисты')}</button>
        ${Y.backups && Y.backups.list && Y.backups.list.length ? `<button class="btn" data-sy="backups">${t('Папка копий')}</button>` : ''}
        <button class="btn" data-sy="show-qr">${t('QR-код')}</button>
        <button class="btn" data-sy="forget">${t('Забыть телефон')}</button>
        <button class="btn" data-sy="off">${t('Выключить')}</button></div>`;
  }
  return `<div class="sy-dev"><div class="sy-dev-ico">${I.phone}</div><div class="sy-dev-body">${body}</div></div>`;
}

function filtered() {
  if (Y.itemsFor !== S.tracks || Y.libFor !== Y.lib || Y.shelfFor !== Y.shelf) {
    // Копии отложенного на телефоне не показываем: они «отложены» и там.
    const hidden = new Set(Y.shelf.map((x) => shelfKey(fileName(x.path), x.size)));
    const lib = Y.lib ? Y.lib.filter((r) => !hidden.has(shelfKey(r.name, r.size))) : null;
    Y.items = lib ? mergeLibraries(S.tracks, lib) : [];
    Y.itemsFor = S.tracks;
    Y.libFor = Y.lib;
    Y.shelfFor = Y.shelf;
    const alive = new Set(Y.items.map(uid));
    for (const k of [...Y.sel]) if (!alive.has(k)) Y.sel.delete(k);
  }
  const q = norm(Y.q.trim());
  return Y.items.filter((it) => (Y.filter === 'all' || it.where === Y.filter)
    && (!q || norm(`${it.title} ${it.artist} ${it.album}`).includes(q)));
}

function counts() {
  const c = { all: Y.items.length, pc: 0, phone: 0, both: 0 };
  for (const it of Y.items) c[it.where]++;
  return c;
}

function toolsHtml() {
  const c = counts();
  return `<div class="sy-tools">
    <div class="chips">${Object.entries(FILTERS).map(([k, n]) => `<button class="chip${Y.filter === k ? ' on' : ''}" data-syf="${k}">${t(n)} <span class="muted">${c[k]}</span></button>`).join('')}</div>
    <span class="spacer"></span>
    <select class="select" id="sy-group">${Object.entries(GROUPS).map(([k, n]) => `<option value="${k}"${Y.group === k ? ' selected' : ''}>${t(n)}</option>`).join('')}</select>
    <input class="field sy-search" id="sy-q" type="text" value="${esc(Y.q)}" placeholder="${t('Найти в списке')}" spellcheck="false" autocomplete="off">
  </div>`;
}

function rowHtml(it, idx) {
  const on = Y.sel.has(uid(it));
  return `<div class="sy-row${on ? ' on' : ''}" data-i="${idx}">
    <span class="sy-check">${on ? I.check : ''}</span>
    <div class="sy-main"><div class="sy-title" data-noi18n>${esc(it.title)}</div>
      <div class="sy-sub caption" data-noi18n>${esc(it.artist)}${it.album ? ` — ${esc(it.album)}` : ''}</div></div>
    <span class="sy-fmt mono">${esc(it.format)}</span>
    <span class="sy-size caption">${size(it.size)}</span>
    <span class="sy-dur caption">${fmt(it.duration)}</span>
    <span class="sy-mark sy-${it.where}">${t(MARK[it.where])}</span>
  </div>`;
}

function drawList() {
  const host = $('#sy-list');
  if (!host) return;
  const list = filtered();
  const groups = groupSyncItems(list, Y.group);
  Y.visible = [];
  let html = '';
  let shown = 0;
  for (const g of groups) {
    if (shown >= LIMIT) break;
    const start = Y.visible.length;
    const rows = [];
    for (const it of g.items) {
      if (shown >= LIMIT) break;
      rows.push(rowHtml(it, Y.visible.length));
      Y.visible.push(it);
      shown++;
    }
    const all = g.items.every((it) => Y.sel.has(uid(it)));
    html += `<div class="sy-group">${g.name ? `<div class="sy-ghead" data-g="${start}:${Y.visible.length}">
      <span class="sy-check">${all ? I.check : ''}</span><span class="body-strong" data-noi18n>${esc(g.name)}</span>
      <span class="caption">${g.items.length}</span></div>` : ''}${rows.join('')}</div>`;
  }
  if (list.length > LIMIT) html += `<div class="caption sy-more">${t('Показаны первые')} ${LIMIT}. ${t('Уточни поиск или фильтр.')}</div>`;
  if (!list.length) html = emptyHtml('search', t('Ничего не найдено'), t('Поменяй фильтр или строку поиска.'));
  const c = $('#content');
  const top = c ? c.scrollTop : 0;
  host.innerHTML = html;
  drawBar();
  if (c) c.scrollTop = top;
}

/** Перекрашивает отметки без перестройки списка: при выборе прокрутка не должна прыгать. */
function paintSel() {
  const host = $('#sy-list');
  if (!host) return;
  const c = $('#content');
  const top = c ? c.scrollTop : 0;
  for (const r of $$('.sy-row', host)) {
    const it = Y.visible[+r.dataset.i];
    const on = !!it && Y.sel.has(uid(it));
    if (r.classList.contains('on') === on) continue;
    r.classList.toggle('on', on);
    r.firstElementChild.innerHTML = on ? I.check : '';
  }
  for (const g of $$('.sy-ghead', host)) {
    const [a, z] = g.dataset.g.split(':').map(Number);
    const all = Y.visible.slice(a, z).every((it) => Y.sel.has(uid(it)));
    g.firstElementChild.innerHTML = all ? I.check : '';
  }
  drawBar();
  if (c) c.scrollTop = top;
}

function drawBar() {
  const bar = $('#sy-bar');
  if (!bar) return;
  const sel = selected();
  if (!sel.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
  const toPhone = sel.filter((it) => it.where === 'pc');
  const toPc = sel.filter((it) => it.where === 'phone');
  const delPc = sel.filter((it) => it.pc);
  const delPhone = sel.filter((it) => it.phone);
  const sum = (l, k) => l.reduce((s, it) => s + ((it[k] && it[k].size) || 0), 0);
  const b = (cmd, icon, label, list, cls = '', k = '') => `<button class="btn ${cls}" data-sy="${cmd}"${list.length ? '' : ' disabled'}>${icon}${t(label)} · ${list.length}${k && list.length ? ` · ${size(sum(list, k))}` : ''}</button>`;
  bar.classList.remove('hidden');
  bar.innerHTML = `<span class="body-strong">${t('Выбрано')}: ${sel.length}</span>
    ${b('to-phone', I.phone, 'На телефон', toPhone, 'primary', 'pc')}
    ${b('to-pc', I.pc, 'На ПК', toPc, 'primary', 'phone')}
    ${b('shelve', I.folder, 'Отложить', delPc, '', 'pc')}
    ${b('shelve-phone', I.folder, 'Отложить на ПК', toPc, '', 'phone')}
    ${b('del-pc', I.trash, 'Удалить с ПК', delPc, 'danger')}
    ${b('del-phone', I.trash, 'Удалить с телефона', delPhone, 'danger')}
    <span class="spacer"></span><button class="btn" data-sy="unselect">${t('Снять выбор')}</button>`;
}

const STATE = { wait: 'в очереди', ok: 'готово', skip: 'уже есть', err: 'ошибка', cancel: 'отменено' };

function drawQueue() {
  const host = $('#sy-queue');
  if (!host) return;
  const jobs = Y.jobs;
  if (!jobs.length) { host.innerHTML = ''; return; }
  const left = jobs.filter((j) => j.state === 'wait' || j.state === 'run').length;
  const finished = jobs.length - left;
  const rows = jobs.slice(-80).reverse().map((j) => {
    const pct = j.size ? Math.min(100, (j.done / j.size) * 100) : j.state === 'ok' ? 100 : 0;
    const st = j.state === 'run' ? `${Math.round(pct)}%` : `${t(STATE[j.state] || j.state)}${j.error ? `: ${j.error}` : ''}`;
    return `<div class="sy-job sy-j-${j.state}"><span class="sy-dir">${j.kind === 'send' ? I.phone : I.pc}</span>
      <div class="sy-main"><div class="sy-title" data-noi18n>${esc(j.title || j.name)}</div>
      <div class="sy-prog"><div style="width:${pct.toFixed(1)}%"></div></div></div>
      <span class="caption sy-jst">${esc(st)}</span>
      ${j.state === 'wait' || j.state === 'run' ? `<button class="icon-btn" data-syc="${j.id}" title="${t('Отменить')}">${I.close}</button>` : ''}</div>`;
  }).join('');
  host.innerHTML = `<div class="sy-q"><div class="sy-qhead"><span class="heading">${t('Передача')}</span>
    <span class="caption">${left ? `${t('осталось')} ${left}` : t('всё готово')}</span><span class="spacer"></span>
    ${left ? `<button class="btn" data-sy="cancel-all">${t('Отменить всё')}</button>` : ''}
    ${finished ? `<button class="btn" data-sy="clear-done">${t('Очистить')}</button>` : ''}</div>
    <div class="sy-jobs">${rows}</div></div>`;
}

export function renderSync(c) {
  if (!Y.info) {
    c.innerHTML = viewHead({ title: 'Синхронизация', noCover: true, actions: false });
    refreshInfo().then(() => { redraw(); loadPhone(); });
    return;
  }
  const i = Y.info;
  const ready = i.running && i.peer && Y.lib;
  const meta = i.running ? (i.peer ? `${t('Связан с')} <span data-noi18n>${esc(i.peer.name)}</span>` : t('Ждёт телефон')) : t('Выключена');
  c.innerHTML = `<div id="sy">${viewHead({ title: 'Синхронизация', metaText: meta, noCover: true, actions: false })}
    <div class="sy-top">${pcCard()}${phoneCard()}</div>
    <div id="sy-queue"></div>
    <div id="sy-shelf">${shelfHtml()}</div>
    ${ready ? `${toolsHtml()}<div id="sy-list"></div>` : `<div class="caption sy-hint">${t('Когда телефон будет на связи, здесь появятся обе медиатеки с пометками: ПК, телефон или оба. Отметь треки и выбери, куда их скопировать или где удалить.')}</div>`}
    <div id="sy-bar" class="sy-bar hidden"></div></div>`;
  drawQueue();
  if (ready) drawList();
  bind($('#sy'));
  if (i.running && i.peer && !Y.lib && !Y.loading && !Y.err) loadPhone();
}

function toggleRange(from, to, on) {
  for (let k = from; k < to; k++) { const id = uid(Y.visible[k]); if (on) Y.sel.add(id); else Y.sel.delete(id); }
}

function bind(root) {
  root.addEventListener('click', (e) => {
    const f = e.target.closest('[data-syf]');
    if (f) { Y.filter = f.dataset.syf; Y.last = -1; $$('[data-syf]', root).forEach((x) => x.classList.toggle('on', x === f)); drawList(); return; }
    const cj = e.target.closest('[data-syc]');
    if (cj) { invoke('sync_cancel', { id: +cj.dataset.syc }); return; }
    const gh = e.target.closest('.sy-ghead');
    if (gh) {
      const [a, z] = gh.dataset.g.split(':').map(Number);
      const all = Y.visible.slice(a, z).every((it) => Y.sel.has(uid(it)));
      toggleRange(a, z, !all);
      paintSel();
      return;
    }
    const sr = e.target.closest('[data-shi]');
    if (sr) {
      const x = Y.shelf[+sr.dataset.shi];
      if (x) { if (Y.shelfSel.has(x.path)) Y.shelfSel.delete(x.path); else Y.shelfSel.add(x.path); }
      drawShelf();
      return;
    }
    const r = e.target.closest('.sy-row');
    if (r) {
      const i = +r.dataset.i;
      const id = uid(Y.visible[i]);
      const on = !Y.sel.has(id);
      if (e.shiftKey && Y.last >= 0) toggleRange(Math.min(Y.last, i), Math.max(Y.last, i) + 1, on);
      else if (on) Y.sel.add(id); else Y.sel.delete(id);
      Y.last = i;
      paintSel();
      return;
    }
    const b = e.target.closest('[data-sy]');
    if (!b || b.disabled) return;
    const sel = selected();
    switch (b.dataset.sy) {
      case 'on': turnOn(); break;
      case 'off': turnOff(); break;
      case 'forget': forget(); break;
      case 'data': exchangeData(); break;
      case 'backups': if (Y.backups && Y.backups.dir) invoke('reveal', { path: Y.backups.dir }).catch(() => {}); break;
      case 'reload': Y.lib = null; Y.err = ''; refreshInfo().then(loadPhone); break;
      case 'show-qr': Y.showQr = true; redraw(); break;
      case 'hide-qr': Y.showQr = false; redraw(); break;
      case 'copy': navigator.clipboard.writeText(Y.info.link || '').then(() => toast(t('Ссылка скопирована'))).catch(() => {}); break;
      case 'to-phone': sendToPhone(sel.filter((it) => it.where === 'pc')); break;
      case 'to-pc': fetchToPc(sel.filter((it) => it.where === 'phone')); break;
      case 'shelve': shelvePc(sel.filter((it) => it.pc)); break;
      case 'shelve-phone': fetchToPc(sel.filter((it) => it.where === 'phone'), true); break;
      case 'shelf-toggle': Y.shelfOpen = !Y.shelfOpen; drawShelf(); break;
      case 'shelf-folder': invoke('shelf_open').catch(() => {}); break;
      case 'shelf-all': if (Y.shelfSel.size === Y.shelf.length) Y.shelfSel.clear(); else Y.shelf.forEach((x) => Y.shelfSel.add(x.path)); drawShelf(); break;
      case 'shelf-back': shelfBack([...Y.shelfSel]); break;
      case 'del-pc': deleteOnPc(sel.filter((it) => it.pc)); break;
      case 'del-phone': deleteOnPhone(sel.filter((it) => it.phone)); break;
      case 'unselect': Y.sel.clear(); paintSel(); break;
      case 'cancel-all': invoke('sync_cancel', { id: 0 }); break;
      case 'clear-done': invoke('sync_clear_done'); break;
      default: break;
    }
  });
  const g = $('#sy-group', root);
  if (g) g.addEventListener('change', () => { Y.group = g.value; Y.last = -1; drawList(); });
  const q = $('#sy-q', root);
  if (q) {
    let tm = 0;
    q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { Y.q = q.value; Y.last = -1; drawList(); }, 150); });
    q.addEventListener('keydown', (e) => e.stopPropagation());
  }
}

/** Запуск: события от Rust и включение сервера, если пользователь включил его раньше. */
export async function initSync() {
  if (!TAURI) return;
  TAURI.event.listen('sync-queue', (e) => { Y.jobs = e.payload || []; if (onView()) drawQueue(); });
  TAURI.event.listen('sync-queue-done', async (e) => {
    if (e.payload) { await refreshInfo(); ensureGlowFolder(); scan(true); if (onView()) drawShelf(); }
    Y.lib = null;
    loadPhone();
  });
  TAURI.event.listen('sync-paired', async (e) => {
    await refreshInfo();
    Y.showQr = false; Y.lib = null; Y.err = '';
    toast(`${t('Телефон на связи')}: ${(e.payload && e.payload.name) || ''}`);
    redraw();
    loadPhone();
  });
  // Телефон просит наши данные (get) или прислал свои (merge).
  TAURI.event.listen('sync-data', async (e) => {
    const { id, kind, body } = e.payload || {};
    let doc;
    try {
      if (kind === 'get') doc = pcDataDoc(S.tracks, meta, favs);
      // Видео (1.27): список с позициями и позиция, до которой досмотрели на телефоне.
      else if (kind === 'videos') doc = await videosForPhone();
      else if (kind === 'video-pos') doc = await videoPosFromPhone(body);
      // Телефон в браузере (1.35): плейлисты и общая очередь.
      else if (kind === 'web-lists') doc = webLists();
      else if (kind === 'party') doc = partyFromPhone(body);
      else {
        const n = mergeData(body);
        const msg = dataSummary(n);
        toast(`${t('Данные с телефона')}: ${msg}`, 6000);
        doc = { ok: true, message: msg, ...n };
      }
    } catch (err) {
      doc = { ok: false, error: String(err) };
    }
    invoke('sync_data_reply', { id, doc: JSON.stringify(doc) }).catch(() => {});
  });
  TAURI.event.listen('sync-backup', async (e) => {
    try { Y.backups = await invoke('sync_backups'); } catch { /* нет */ }
    toast(`${t('Резервная копия телефона сохранена на ПК')}: ${(e.payload) || ''}`, 5000);
    if (onView()) redraw();
  });
  TAURI.event.listen('sync-changed', (e) => { if (e.payload === 'received') ensureGlowFolder(); scan(true); });
  if (settings.syncOn) {
    Y.info = await invoke('sync_start').catch(() => null);
    if (Y.info && Y.info.running && Y.info.peer && onView()) loadPhone();
  }
}
