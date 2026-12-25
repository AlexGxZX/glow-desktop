// Glow для ПК — pickbar.js (2.2): выбрано несколько песен — над плеером панель с тем, что с ними можно сделать.

import { I } from './icons.js';
import { manyMenu, showMenu } from './dialogs.js';
import { picked, pickedPlaces, selectRow } from './handlers.js';
import { addToQueue, playNext, playTracks, setRating, toggleFav } from './player.js';
import { addToPlaylist, newPlaylist, removeFromPlaylist } from './sidebar.js';
import { S, favs, meta } from './state.js';
import { listMeta } from './ui.js';
import { $, esc, toast } from './util.js';

let el = null, sum = '';

export function drawPickbar() {
  const n = S.pick.size, on = n > 1 && !S.nowOpen && !S.mini && S.vl && S.vl.box.isConnected;
  if (!on) { if (el) { el.classList.remove('on'); sum = ''; } return; }
  const list = picked(), text = listMeta(list);
  if (!el) {
    el = document.createElement('div');
    el.id = 'pickbar';
    el.setAttribute('role', 'toolbar');
    $('#main-wrap').appendChild(el);
    el.addEventListener('click', press);
  }
  const all = list.length && list.every((t) => favs.has(t.path)), key = `${text}|${all}|${S.viewCtx.playlistId}`;
  if (key !== sum) {
    sum = key;
    el.innerHTML = `<span class="pkb-n">${text}</span>
      <button class="btn primary" data-pb="play" title="Слушать">${I.play}Слушать</button><button class="btn" data-pb="next" title="Следующими">${I.next}Следующими</button><button class="btn" data-pb="queue" title="В очередь">${I.queue}В очередь</button><button class="btn" data-pb="list" title="В плейлист">${I.playlist}В плейлист</button>
      <button class="icon-btn${all ? ' on' : ''}" data-pb="fav" title="${all ? 'Убрать из избранного' : 'В избранное'}">${all ? I.heartFill : I.heart}</button><button class="icon-btn" data-pb="rate" title="Оценка">${I.star}</button>
      ${S.viewCtx.playlistId !== undefined ? `<button class="icon-btn" data-pb="remove" title="Убрать из плейлиста (Del)">${I.trash}</button>` : ''}<button class="icon-btn" data-pb="more" title="Ещё">${I.more}</button><button class="icon-btn" data-pb="off" title="Снять выделение (Esc)">${I.close}</button>`;
  }
  // У стеклянной и парящей панели плеера список уходит под неё: встаём над самой панелью.
  el.style.setProperty('--pkb', `${Math.max(16, $('#main-wrap').getBoundingClientRect().bottom - $('#playerbar').getBoundingClientRect().top + 14)}px`);
  requestAnimationFrame(() => el.classList.toggle('on', S.pick.size > 1));
}

function press(e) {
  const b = e.target.closest('[data-pb]');
  if (!b) return;
  const cmd = b.dataset.pb, list = picked(), ok = list.filter((t) => !t.missing), paths = ok.map((t) => t.path), r = b.getBoundingClientRect();
  if (cmd === 'off') { selectRow(-1); return; }
  if (!ok.length && cmd !== 'remove') { toast('Файлы не найдены'); return; }
  if (cmd === 'play') playTracks(ok, 0);
  else if (cmd === 'next') playNext(paths);
  else if (cmd === 'queue') addToQueue(paths);
  else if (cmd === 'list') {
    const pls = meta.playlists.filter((p) => p.id !== S.viewCtx.playlistId).map((p) => `<button class="mi" data-m="${esc(p.id)}">${I.playlist}<span class="grow">${esc(p.name)}</span></button>`).join('');
    showMenu(`<button class="mi" data-m="new">${I.plus}Новый плейлист</button>${pls ? `<div class="mi-sep"></div><div class="flt-menu">${pls}</div>` : ''}`, r.left, r.top - 12 - Math.min(320, 48 + 34 * meta.playlists.length), (id) => (id === 'new' ? newPlaylist(paths) : addToPlaylist(id, paths)));
  } else if (cmd === 'fav') {
    const away = ok.filter((t) => !favs.has(t.path));
    for (const t of away.length ? away : ok) toggleFav(t.path);
    drawPickbar();
  } else if (cmd === 'rate') showMenu([5, 4, 3, 2, 1].map((n) => `<button class="mi" data-m="${n}">${'★'.repeat(n)}</button>`).join(''), r.left, r.top - 200, (n) => { for (const p of paths) if (meta.ratings[p] !== +n) setRating(p, +n); });
  else if (cmd === 'remove') removeFromPlaylist(S.viewCtx.playlistId, pickedPlaces());
  else if (cmd === 'more') manyMenu({ preventDefault() {}, clientX: r.left, clientY: r.top - 260 }, list, { playlistId: S.viewCtx.playlistId, idx: pickedPlaces() });
}
