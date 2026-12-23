// Glow для ПК — «Подключения» (1.35): телефон как пульт и плеер, общая очередь гостей,
// вывод на Chromecast и DLNA. Сервер и страница для телефона — src-tauri/src/web.rs и src-tauri/web.
// Ничего не включается само: сервер работает, только пока включён пульт, очередь или вывод.

import { CastEngine } from './cast.js';
import { confirmModal, hideMenu, showMenu } from './dialogs.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { addToQueue, afterQueueChange, countPlay, cycleRepeat, next, playNext, playTracks, prev, removeFromQueue, stepVolume, startCurrent, toggleFav, toggleShuffle, togglePlay, updateButtons } from './player.js';
import { partyOp, partyQueue } from './pure.js';
import { tog } from './settings.js';
import { LS, S, curTrack, engine, favs, isFav, meta, saveSettings, settings, sortTracks } from './state.js';
import { coverHtml, viewHead } from './ui.js';
import { $, TAURI, esc, invoke, toast } from './util.js';
import { go, render } from './views.js';

/** Состояние раздела. Меняет только этот модуль. */
const C = {
  info: null, ip: 0, devices: null, finding: false, device: null, connecting: '',
  party: [], placed: new Set(), pushT: 0, sent: '', sentAt: 0, sentTime: 0,
};
const redraw = () => { if (S.view.name === 'connect') render($('#content').scrollTop); };

// ================= Состояние плеера → телефоны =================

const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim();
const brief = (t) => ({ p: t.path, t: t.title, a: t.artist || '', al: t.album || '', d: t.duration || 0, cover: t.cover || '' });

function stateDoc() {
  const cur = curTrack();
  const from = Math.max(0, S.qi - 20);
  const at = (p) => S.byPath.get(p);
  return {
    playing: engine.playing, t: engine.time, dur: engine.duration, vol: settings.volume, muted: !!settings.muted,
    shuffle: S.shuffle, repeat: S.repeat, fav: !!cur && isFav(cur.path), accent: accent(), out: C.device ? C.device.name : '',
    track: cur ? brief(cur) : null, qi: S.qi, qo: from,
    queue: S.queue.slice(from, from + 200).map((p) => at(p)).filter(Boolean).map(brief),
    party: partyOn() ? { items: C.party.map((x) => ({ ...brief(at(x.path) || { path: x.path, title: '…' }), by: x.by, name: x.name, votes: x.votes })) } : null,
  };
}

const listening = () => !!(C.info && (C.info.remote || C.info.party)) || settings.syncOn;

/** Отдать состояние телефонам: сразу после изменения, но не чаще 8 раз в секунду. */
export function webPush() {
  syncParty();
  if (!listening() || C.pushT) return;
  C.pushT = setTimeout(() => {
    C.pushT = 0;
    const doc = stateDoc();
    const now = performance.now();
    const same = JSON.stringify({ ...doc, t: 0 });
    // Время телефон досчитывает сам: шлём, только если оно ушло от ожидаемого.
    const guess = C.sentTime + (doc.playing ? (now - C.sentAt) / 1000 : 0);
    if (same === C.sent && Math.abs(guess - doc.t) < 1.2) return;
    C.sent = same; C.sentAt = now; C.sentTime = doc.t;
    invoke('web_state', { doc }).catch(() => {});
  }, 120);
}

/** Команды с телефона. Пути уже проверены на стороне Rust: id есть в медиатеке или в очереди. */
function onCmd(m) {
  const tracks = () => (m.paths || []).map((p) => S.byPath.get(p)).filter(Boolean);
  const place = () => (S.queue[m.index] === m.path ? m.index : S.queue.indexOf(m.path));
  switch (m.cmd) {
    case 'play': if (!engine.playing) togglePlay(); break;
    case 'pause': if (engine.playing) engine.pause(); break;
    case 'toggle': togglePlay(); break;
    case 'next': next(); break;
    case 'prev': prev(); break;
    case 'seek': if (Number.isFinite(m.value)) engine.seek(m.value); break;
    case 'volume': if (Number.isFinite(m.value)) stepVolume(m.value - settings.volume); break;
    case 'mute': settings.muted = !settings.muted; engine.setMuted(settings.muted); saveSettings(); updateButtons(); break;
    case 'shuffle': toggleShuffle(); break;
    case 'repeat': cycleRepeat(); break;
    case 'fav': { const p = m.path || (curTrack() && curTrack().path); if (p) toggleFav(p); break; }
    case 'tracks': {
      const list = tracks();
      const i = Math.max(0, list.findIndex((t) => t.path === m.paths[m.index || 0]));
      if (!list.length) break;
      if (m.value > 1) {
        // Возврат с телефона: та же очередь с того же места.
        S.queue = list.map((t) => t.path); S.qi = i; S.orig = null; S.shuffle = false;
        startCurrent(true, m.value);
      } else playTracks(list, i, { shuffle: !!m.shuffle });
      break;
    }
    case 'add': addToQueue(m.paths || []); break;
    case 'after': playNext(m.paths || []); break;
    case 'jump': { const i = place(); if (i >= 0) { S.qi = i; startCurrent(true); } break; }
    case 'remove': { const i = place(); if (i >= 0 && i !== S.qi) removeFromQueue(i); break; }
    case 'played': countPlay(S.byPath.get(m.path)); break;
    default: break;
  }
  webPush();
}

/** Списки для вкладки «Плейлисты» на телефоне. */
export function webLists() {
  const l = [];
  const put = (name, paths) => { if (paths.length) l.push({ name, paths }); };
  put(tl('Избранное'), [...favs].reverse());
  put(tl('Недавно добавленные'), sortTracks(S.tracks, 'added').slice(0, 300).map((t) => t.path));
  put(tl('Часто слушаю'), S.tracks.filter((t) => meta.plays[t.path]).sort((a, b) => meta.plays[b.path] - meta.plays[a.path]).slice(0, 200).map((t) => t.path));
  for (const p of meta.playlists) put(p.name, p.tracks);
  return { lists: l };
}

// ================= Общая очередь =================

const partyOn = () => !!(C.info && C.info.party);
let syncing = false;

/** Поставить треки гостей сразу после текущего и убрать из списка тот, что уже играет. */
function syncParty() {
  if (syncing || (!partyOn() && !C.placed.size)) return;
  const cur = S.queue[S.qi];
  if (C.party.some((x) => x.path === cur)) { C.party = C.party.filter((x) => x.path !== cur); C.placed.delete(cur); redraw(); }
  const live = new Set(C.party.map((x) => x.path));
  const base = S.queue.filter((p, i) => i <= S.qi || !C.placed.has(p) || live.has(p));
  const want = partyQueue(base, S.qi, C.party);
  if (S.orig) { const o = new Set(S.orig); S.orig = [...S.orig.filter((p) => !C.placed.has(p) || live.has(p)), ...[...live].filter((p) => !o.has(p))]; }
  C.placed = live;
  if (want.length === S.queue.length && want.every((p, i) => p === S.queue[i])) return;
  syncing = true;
  S.queue = want;
  try { afterQueueChange(); } finally { syncing = false; }
}

/** Действие гостя. Ответ уходит на телефон: { ok } или { error }. */
export function partyFromPhone(b) {
  if (!partyOn()) return { error: 'off' };
  const t = S.byPath.get(b.path);
  if (!t || t.missing) return { error: 'gone' };
  if (b.op === 'add' && S.queue[S.qi] === b.path && engine.playing) return { error: tl('Этот трек сейчас играет') };
  const had = C.party.length;
  const r = partyOp(C.party, { ...b, at: Date.now() }, +settings.partyLimit || 3);
  if (r.error) return { error: r.error };
  C.party = r.items;
  if (C.party.length > had) toast(`${b.name || tl('Гость')}: ${t.title}`, 2600);
  // Ничего не играло и очередь кончилась — гость запускает музыку.
  const idle = !engine.playing && (!S.queue.length || (S.qi === S.queue.length - 1 && engine.time < 0.5));
  if (idle && b.op === 'add') {
    if (!S.queue.length) { S.queue = [b.path]; S.qi = 0; startCurrent(true); } else { syncParty(); next(); }
  }
  webPush();
  redraw();
  return { ok: true, voted: !!r.voted };
}

function partyRemove(path) {
  C.party = C.party.filter((x) => x.path !== path);
  webPush(); redraw();
}

// ================= Включение =================

async function webSet(p) {
  try { C.info = await invoke('web_set', { remote: null, party: null, ...p }); } catch (e) { toast(String(e)); return; }
  if (C.info && C.info.error) toast(`${tl('Не удалось включить')}: ${C.info.error}`, 5000);
  C.sent = '';
  webPush();
  redraw();
}

async function setParty(on) {
  await webSet({ party: on });
  if (!on) { C.party = []; webPush(); }
  redraw();
}

// ================= Вывод на устройство =================

export const casting = () => C.device;

async function discover() {
  if (C.finding) return;
  C.finding = true; redraw();
  try { C.devices = (await invoke('cast_discover')) || []; } catch (e) { C.devices = []; toast(String(e)); }
  C.finding = false; redraw();
}

/** Вернуть звук на ПК. play — продолжить играть здесь. */
export function castStop(play = engine.playing) {
  const was = engine.casting;
  if (!was) return;
  C.device = null;
  was.dispose(); // дальше устройству ничего не уходит, и громкость ПК на него не попадёт
  const pc = LS.get('castPc', null);
  LS.set('castPc', null);
  if (pc !== null) { settings.volume = pc; engine.setVolume(pc); saveSettings(); }
  engine.setCast(null, play);
  invoke('cast_disconnect').catch(() => {});
  document.body.classList.remove('casting');
  updateButtons(); redraw();
}

async function castTo(id) {
  const d = (C.devices || []).find((x) => x.id === id);
  if (!d || C.connecting) return;
  C.connecting = id; redraw();
  const play = engine.playing;
  try {
    const r = await invoke('cast_connect', { id });
    if (engine.casting) engine.casting.dispose(); else LS.set('castPc', settings.volume);
    const e = new CastEngine(d.name, r.volume);
    e.addEventListener('gone', () => { if (engine.casting !== e) return; castStop(false); toast(tl('Устройство отключилось. Звук снова на ПК, на паузе'), 5000); });
    e.addEventListener('volume', (x) => { if (engine.casting !== e) return; settings.volume = engine.volume = x.detail; updateButtons(); });
    C.device = { id, name: d.name, kind: d.kind };
    settings.volume = engine.volume = r.volume;
    settings.muted = false;
    engine.setCast(e, play);
    document.body.classList.add('casting');
    toast(`${tl('Звук идёт на')} «${d.name}»`);
  } catch (e) {
    if (engine.casting) castStop(false); // прежнее устройство уже отключено
    toast(`${tl('Не удалось подключиться')}: ${e}`, 5000);
  }
  C.connecting = '';
  updateButtons(); redraw();
}

/** Кнопка «Устройства» в нижней панели. */
export async function castMenu(e) {
  const r = e.currentTarget.getBoundingClientRect();
  const draw = () => {
    const list = C.devices || [];
    const item = (d) => `<button class="mi" data-m="d:${esc(d.id)}">${C.device && C.device.id === d.id ? I.check : I[d.kind === 'cast' ? 'cast' : 'speaker']}<span class="grow" data-noi18n>${esc(d.name)}</span></button>`;
    showMenu(`<button class="mi" data-m="pc">${C.device ? I.pc : I.check}Этот ПК</button>${list.map(item).join('')}
      ${C.finding ? '<div class="mi-stars">Ищу устройства…</div>' : list.length ? '' : '<div class="mi-stars">Chromecast и DLNA не найдены</div>'}
      <div class="mi-sep"></div><button class="mi" data-m="find">${I.refresh}Искать ещё раз</button><button class="mi" data-m="more">${I.phone}Телефон и общая очередь…</button>`,
    r.left - 140, r.top - 190 - list.length * 34, (m) => {
      if (m === 'pc') castStop();
      else if (m === 'more') go('connect');
      else if (m === 'find') { C.devices = null; castMenu({ currentTarget: { getBoundingClientRect: () => r } }); }
      else if (m.startsWith('d:')) castTo(m.slice(2));
    });
  };
  if (C.devices) { draw(); return; }
  const p = discover();
  draw();
  await p;
  if (!$('#menu').classList.contains('hidden') && $('#menu [data-m="find"]')) { hideMenu(); draw(); }
}

// ================= Экран =================

function qrBlock(links, text, cmd) {
  const l = links[Math.min(C.ip, links.length - 1)];
  if (!l) return '<div class="caption">Компьютер не подключён к домашней сети.</div>';
  return `<div class="sy-qr-wrap"><div class="sy-qr">${l.qr}</div><div class="sy-qr-text"><div class="body-strong">Наведи камеру телефона</div>
    <div class="caption">${text}</div>
    <div class="caption">Адрес: <span class="mono" data-noi18n>${esc(l.ip)}:${C.info.port}</span></div>
    ${links.length > 1 ? `<div class="caption">Не открывается? <a class="link" data-con="ip">Попробуй другой адрес ПК</a> (${Math.min(C.ip, links.length - 1) + 1} из ${links.length})</div>` : ''}
    <div class="sy-btns"><button class="btn" data-con="copy" data-key="${esc(l.url)}">${I.copy}Скопировать ссылку</button>${cmd}</div></div></div>`;
}

const card = (icon, title, hint, control, body) => `<div class="con-card"><div class="con-head"><div class="con-ico">${I[icon]}</div><div class="grow"><div class="heading">${title}</div><div class="caption">${hint}</div></div>${control}</div>${body ? `<div class="con-body">${body}</div>` : ''}</div>`;

function devicesHtml() {
  const list = C.devices || [];
  const one = (d) => {
    const on = C.device && C.device.id === d.id;
    return `<button class="con-dev${on ? ' on' : ''}" data-con="${on ? 'cast-off' : 'cast'}" data-key="${esc(d.id)}">${I[d.kind === 'cast' ? 'cast' : 'speaker']}<span class="grow"><span class="body-strong" data-noi18n>${esc(d.name)}</span><span class="caption"><span data-noi18n>${esc(d.model || '')}</span>${d.model ? ' · ' : ''}<span data-noi18n>${d.kind === 'cast' ? 'Chromecast' : 'DLNA'}</span></span></span>
      <span class="caption">${C.connecting === d.id ? 'Подключаю…' : on ? 'Играет здесь' : ''}</span></button>`;
  };
  return `<div class="con-devs">${list.map(one).join('')}</div>
    ${C.finding ? '<div class="caption">Ищу устройства в домашней сети…</div>' : C.devices && !list.length ? '<div class="caption">Ничего не нашлось. Устройство должно быть включено и в той же сети, что и ПК. VPN на ПК может мешать поиску.</div>' : ''}
    ${C.device ? '<div class="caption">Музыку играет само устройство, поэтому эквалайзер, кроссфейд и визуализатор сейчас на неё не действуют.</div>' : ''}`;
}

function partyHtml() {
  if (!C.party.length) return '<div class="caption">Гости ещё ничего не добавили.</div>';
  return `<div class="con-party">${C.party.map((x) => {
    const t = S.byPath.get(x.path) || { title: '…' };
    return `<div class="con-pi"><div class="r-cover">${coverHtml(t.cover, false, 128)}</div><div class="grow"><div class="body-strong" data-noi18n>${esc(t.title)}</div><div class="caption" data-noi18n>${esc([t.artist, x.name].filter(Boolean).join(' · '))}</div></div>
      <span class="con-votes" title="Голосов">${I.up}${x.votes.length}</span><button class="icon-btn" data-con="party-del" data-key="${esc(x.path)}" title="Убрать">${I.close}</button></div>`;
  }).join('')}</div>`;
}

export function renderConnect(c) {
  const i = C.info || { links: [], guests: [] };
  c.innerHTML = `<div id="con">${viewHead({ title: 'Подключения', metaText: 'Всё работает внутри домашней сети Wi-Fi, без аккаунтов и интернета', noCover: true, actions: false })}
    ${card('phone', 'Телефон как пульт', 'Управляй музыкой на ПК с телефона или слушай медиатеку ПК прямо на нём, не копируя файлы. Нужен только браузер.', tog('webRemote', settings.webRemote),
    i.remote ? qrBlock(i.links, 'Откроется страница Glow. Добавь её на главный экран телефона, чтобы не сканировать код снова. По этой ссылке доступна вся медиатека — не давай её гостям.', `<button class="btn" data-con="forget">${I.refresh}Сменить ключ</button>`) : '')}
    ${card('users', 'Общая очередь', 'Гости сканируют код, ищут треки в твоей медиатеке и голосуют, что играть дальше. Файлы и управление плеером им недоступны.', `<button class="toggle${i.party ? ' on' : ''}" data-con="party"></button>`,
    i.party ? `${qrBlock(i.guests, 'Покажи этот код гостям. Они должны быть в твоей сети Wi-Fi. Код работает, пока очередь включена.', `<select class="select" data-con-limit title="Сколько треков одного гостя ждут сразу">${[1, 2, 3, 5, 10].map((n) => `<option value="${n}" ${n === (+settings.partyLimit || 3) ? 'selected' : ''}>Треков от гостя: ${n}</option>`).join('')}</select>`)}${partyHtml()}` : '')}
    ${card('cast', 'Вывод на колонки и телевизор', 'Chromecast, Google Nest, телевизоры и ресиверы с DLNA. Форматы, которых устройство не знает, Glow переводит в WAV на лету.', `<button class="btn${C.device ? '' : ' primary'}" data-con="${C.device ? 'cast-off' : 'find'}" ${C.finding ? 'disabled' : ''}>${C.device ? `${I.pc}Вернуть на ПК` : `${I.search}Найти устройства`}</button>`, C.devices || C.finding ? devicesHtml() : '')}
  </div>`;
  const root = $('#con');
  root.onclick = async (e) => {
    const b = e.target.closest('[data-con]');
    if (!b) return;
    e.stopPropagation();
    const k = b.dataset.con, key = b.dataset.key;
    if (k === 'copy') navigator.clipboard.writeText(key).then(() => toast('Ссылка скопирована'), () => toast('Не удалось скопировать'));
    else if (k === 'ip') { C.ip = (C.ip + 1) % Math.max(1, (i.links.length || i.guests.length)); redraw(); }
    else if (k === 'forget') {
      if (await confirmModal('Сменить ключ?', 'Старые ссылки и коды перестанут работать, телефон нужно будет подключить заново.', 'Сменить')) { try { C.info = await invoke('web_forget'); } catch (x) { toast(String(x)); } redraw(); }
    } else if (k === 'party') setParty(!i.party);
    else if (k === 'party-del') partyRemove(key);
    else if (k === 'find') { C.devices = null; discover(); }
    else if (k === 'cast') castTo(key);
    else if (k === 'cast-off') castStop();
  };
  root.onchange = (e) => { if (e.target.matches('[data-con-limit]')) { settings.partyLimit = +e.target.value; saveSettings(); } };
}

/** Настройка «Телефон как пульт» изменилась. */
export const applyRemote = () => webSet({ remote: !!settings.webRemote });

export function initConnect() {
  // Glow закрылся, пока звук шёл на устройство: возвращаем громкость ПК.
  const pc = LS.get('castPc', null);
  if (pc !== null) { settings.volume = pc; engine.setVolume(pc); LS.set('castPc', null); saveSettings(); }
  S.onPush = webPush;
  if (TAURI) TAURI.event.listen('web-cmd', (e) => onCmd(e.payload || {}));
  engine.addEventListener('timeupdate', () => {
    if (!listening()) return;
    // Перемотка или стык: время ушло от того, что знает телефон.
    const guess = C.sentTime + (engine.playing ? (performance.now() - C.sentAt) / 1000 : 0);
    if (Math.abs(guess - engine.time) > 1.2) webPush();
  });
  const b = $('#b-cast');
  if (b) b.onclick = castMenu;
  if (settings.webRemote) applyRemote();
}
