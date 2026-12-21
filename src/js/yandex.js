// Glow для ПК — yandex.js (1.29): Яндекс Музыка как онлайн-дополнение.
// Вход по коду на ya.ru/device, «Моя волна», «Мне нравится» и плейлисты. Треки играет
// звуковое ядро потоком (путь «ym:<id>:<альбом>»), на диск музыка не сохраняется.
// API неофициальный: если Яндекс его поменяет, раздел покажет ошибку, остальной Glow работает.

import { I } from './icons.js';
import { openModal } from './dialogs.js';
import { afterQueueChange, playTracks, updateButtons } from './player.js';
import { renderSidebar } from './sidebar.js';
import { LS, S, saveSettings, settings, ymLiked } from './state.js';
import { coverHtml, emptyHtml, listMeta, mountList, viewHead } from './ui.js';
import { $, esc, invoke, plural, toast } from './util.js';
import { go, render } from './views.js';

export const isYmPath = (p) => String(p || '').startsWith('ym:');
export const isYm = (t) => !!t && isYmPath(t.path);
/** «id:альбом» из пути трека — так Яндекс называет трек в лайках и волне. */
const ymId = (p) => String(p).slice(3);

const Y = {
  status: null, // { on, login, name, plus }
  likes: null, // список треков «Мне нравится»
  playlists: null,
  lists: new Map(), // 'uid:kind' → треки
  // 1.34: поиск, альбомы и исполнители каталога.
  search: new Map(), // запрос → { best, tracks, albums, artists }
  albums: new Map(), // id → { info, tracks }
  artists: new Map(), // id → { info, tracks, albums }
  err: '',
  busy: false,
};

// ---------- Треки Яндекса в медиатеке Glow ----------

const STORE_MAX = 3000;
// Читается при запуске (initYandex): на уровне модуля state.js может быть ещё не готов.
let store = {};

/** Треки Яндекса живут рядом с медиатекой (как перетащенные файлы): их видят очередь, история и поиск по пути. */
function reg(list) {
  let changed = false;
  for (const t of list) {
    t.ym = true;
    t._s = `${t.title} ${t.artist} ${t.album}`.toLowerCase();
    S.external.set(t.path, t);
    S.byPath.set(t.path, t);
    if (!store[t.path]) changed = true;
    const { _s, _album, ...keep } = t;
    store[t.path] = keep;
  }
  if (changed) {
    const keys = Object.keys(store);
    if (keys.length > STORE_MAX) for (const k of keys.slice(0, keys.length - STORE_MAX)) delete store[k];
  }
  saveStore();
  return list;
}
let storeT = 0;
function saveStore() { clearTimeout(storeT); storeT = setTimeout(() => LS.set('ymTracks', store), 1500); }

/** При запуске: треки Яндекса из очереди и истории снова известны Glow (до восстановления очереди). */
export function initYandex() {
  store = LS.get('ymTracks', {});
  for (const t of Object.values(store)) { const c = { ...t }; S.external.set(c.path, c); }
  invoke('ym_config', { quality: settings.ymQuality || 'lossless' }).catch(() => {});
  if (settings.ymOn) refreshStatus();
}

async function refreshStatus() {
  try { Y.status = await invoke('ym_status'); } catch { Y.status = { on: false }; }
  // Лайки нужны сразу: сердечки на треках Яндекса в очереди и плеере.
  if (Y.status.on && !Y.likes && !settings.offline) load('likes');
  return Y.status;
}

// ---------- Вход ----------

export async function ymLogin() {
  let code;
  try { code = await invoke('ym_login_start'); } catch (e) { toast(String(e), 5000); return; }
  let closed = false, timer = 0;
  const m = openModal(`<div class="modal-head"><div class="heading">Вход в Яндекс Музыку</div><button class="icon-btn" data-close>${I.close}</button></div>
    <div class="ym-login">
      <div class="caption">Открой страницу Яндекса, войди в свой аккаунт и введи этот код. Glow получит доступ только к музыке, пароль сюда не попадает.</div>
      <div class="ym-code display" data-noi18n>${esc(code.user_code)}</div>
      <div class="ym-login-btns"><button class="btn primary" id="ym-open">${I.globe}Открыть ${esc(code.url.replace(/^https?:\/\//, ''))}</button><button class="btn" id="ym-copy">Скопировать код</button></div>
      <div class="caption" id="ym-wait">Жду подтверждения…</div>
    </div>`, { onClose: () => { closed = true; clearTimeout(timer); } });
  const open = () => invoke('open_url', { url: code.url }).catch(() => {});
  $('#ym-open', m.el).onclick = open;
  $('#ym-copy', m.el).onclick = () => navigator.clipboard.writeText(code.user_code).then(() => toast('Код скопирован', 1400)).catch(() => {});
  navigator.clipboard?.writeText(code.user_code).catch(() => {});
  open();
  const until = Date.now() + code.expires_in * 1000;
  const poll = async () => {
    if (closed) return;
    if (Date.now() > until) { $('#ym-wait', m.el).textContent = 'Код устарел — закрой окно и попробуй ещё раз'; return; }
    try {
      const st = await invoke('ym_login_poll', { deviceCode: code.device_code });
      if (closed) return;
      if (st) {
        Y.status = st; Y.likes = null; Y.playlists = null; Y.lists.clear();
        m.close();
        toast(`Яндекс Музыка: вошёл как ${st.name || st.login}`);
        if (['yandex', 'settings'].includes(S.view.name)) render($('#content').scrollTop);
        return;
      }
    } catch (e) {
      if (!closed) $('#ym-wait', m.el).textContent = String(e);
      return;
    }
    timer = setTimeout(poll, code.interval * 1000);
  };
  timer = setTimeout(poll, code.interval * 1000);
}

export async function ymLogout() {
  await invoke('ym_logout').catch(() => {});
  Y.status = { on: false }; Y.likes = null; Y.playlists = null; Y.lists.clear(); ymLiked.clear();
  S.ymWave = null;
  toast('Вышел из Яндекс Музыки', 1600);
}

export function ymAccountText() {
  const s = Y.status;
  if (!s) { refreshStatus().then(() => { if (S.view.name === 'settings') render($('#content').scrollTop); }); return 'Проверяю вход…'; }
  return s.on ? `Вход выполнен: ${s.name || s.login}${s.plus ? ' · Плюс' : ' · без Плюса слышны только отрывки'}` : 'Вход по коду на странице Яндекса — пароль Glow не видит';
}
export const ymSignedIn = () => !!(Y.status && Y.status.on);

// ---------- Загрузка списков ----------

async function load(what, key) {
  if (Y.busy) return;
  Y.busy = true; Y.err = '';
  try {
    if (what === 'likes') {
      Y.likes = reg(await invoke('ym_likes'));
      ymLiked.clear();
      for (const t of Y.likes) ymLiked.add(t.path);
    } else if (what === 'playlists') Y.playlists = await invoke('ym_playlists');
    else if (what === 'list') { const [uid, kind] = key.split(':').map(Number); Y.lists.set(key, reg(await invoke('ym_playlist', { uid, kind }))); }
    else if (what === 'search') {
      const r = await invoke('ym_search', { text: key });
      reg(r.tracks || []);
      if (r.best && r.best.type === 'track') reg([r.best.item]);
      Y.search.set(key, r);
      if (Y.search.size > 20) Y.search.delete(Y.search.keys().next().value);
    } else if (what === 'album') { const r = await invoke('ym_album', { id: key }); reg(r.tracks || []); Y.albums.set(key, r); }
    else if (what === 'artist') { const r = await invoke('ym_artist', { id: key }); reg(r.tracks || []); Y.artists.set(key, r); }
  } catch (e) { Y.err = String(e); }
  Y.busy = false;
  if (S.view.name === 'yandex') render($('#content').scrollTop);
}

// ---------- Экран ----------

const loading = (text) => emptyHtml('refresh', text, 'Загружаю из Яндекс Музыки…');
const errHtml = () => emptyHtml('globe', 'Яндекс Музыка не ответила', esc(Y.err), `<button class="btn" data-ycmd="retry">${I.refresh}Ещё раз</button>`);

export function renderYandex(c, param) {
  if (!settings.ymOn) {
    c.innerHTML = emptyHtml('globe', 'Яндекс Музыка выключена', 'Онлайн-дополнение: «Моя волна», лайки и плейлисты из твоего аккаунта. API неофициальный и может перестать работать.',
      `<button class="btn primary" data-ycmd="enable">${I.check}Включить</button>`);
    return;
  }
  if (settings.offline) { c.innerHTML = emptyHtml('globe', 'Включён режим «Без интернета»', 'Яндекс Музыка работает только с интернетом. Режим выключается в Настройки → Онлайн.'); return; }
  if (!Y.status) { c.innerHTML = loading('Яндекс Музыка'); refreshStatus().then(() => { if (S.view.name === 'yandex') render(); }); return; }
  if (!Y.status.on) {
    c.innerHTML = emptyHtml('globe', 'Войди в Яндекс Музыку', 'Glow покажет код, а ты подтвердишь его на странице Яндекса своим аккаунтом. Слушать целиком можно с подпиской Плюс.',
      `<button class="btn primary" data-ycmd="login">${I.globe}Войти в Яндекс</button>`);
    return;
  }
  if (param === 'likes') {
    if (!Y.likes) { c.innerHTML = Y.err ? errHtml() : loading('Мне нравится'); if (!Y.err) load('likes'); return; }
    c.innerHTML = viewHead({ title: 'Мне нравится', metaText: `Яндекс Музыка · ${listMeta(Y.likes)}`, noCover: true }) + '<div id="tl"></div>';
    mountList($('#tl'), Y.likes);
    return;
  }
  if (param && param.startsWith('pl:')) {
    const key = param.slice(3);
    const info = (Y.playlists || []).find((p) => `${p.uid}:${p.kind}` === key);
    const list = Y.lists.get(key);
    if (!list) { c.innerHTML = Y.err ? errHtml() : loading(info ? info.title : 'Плейлист'); if (!Y.err) load('list', key); return; }
    c.innerHTML = viewHead({ title: info ? info.title : 'Плейлист', metaText: `Яндекс Музыка · ${listMeta(list)}`, cover: info ? info.cover : undefined }) + '<div id="tl"></div>';
    mountList($('#tl'), list);
    return;
  }
  if (param && param.startsWith('q:')) { renderSearch(c, param.slice(2)); return; }
  if (param && param.startsWith('al:')) { renderAlbum(c, param.slice(3)); return; }
  if (param && param.startsWith('ar:')) { renderArtist(c, param.slice(3)); return; }
  // Главная раздела: поиск, волна, лайки, плейлисты.
  if (!Y.playlists && !Y.err) load('playlists');
  const s = Y.status;
  const pls = Y.playlists || [];
  c.innerHTML = viewHead({ title: 'Яндекс Музыка', metaText: `${esc(s.name || s.login)}${s.plus ? ' · Плюс' : ''}`, noCover: true, actions: false })
    + searchBox('')
    + `<div class="ym-wave${S.ymWave ? ' on' : ''}" data-ycmd="wave">
        <div class="ym-wave-rings"><i></i><i></i><i></i></div>
        <div class="ym-wave-text"><div class="display">Моя волна</div><div class="caption">Бесконечный поток под твой вкус. Пропуски и лайки её настраивают</div></div>
        <button class="btn primary">${S.ymWave ? I.refresh : I.play}${S.ymWave ? 'Заново' : 'Слушать'}</button></div>`
    + `<div class="section-title heading">Коллекция</div><div class="grid">
        <div class="card" data-go="yandex" data-key="likes"><div class="card-art ym-likes-art">${I.heartFill}</div>
          <div class="card-title">Мне нравится</div><div class="card-sub">${Y.likes ? plural(Y.likes.length, 'трек', 'трека', 'треков') : 'Лайки из Яндекса'}</div></div>
        ${pls.map((p) => `<div class="card" data-go="yandex" data-key="pl:${p.uid}:${p.kind}"><div class="card-art">${coverHtml(p.cover)}</div>
          <div class="card-title">${esc(p.title)}</div><div class="card-sub">${plural(p.count, 'трек', 'трека', 'треков')}</div></div>`).join('')}
      </div>`
    + (Y.err ? `<div class="caption ym-err">${esc(Y.err)} <button class="btn" data-ycmd="retry">${I.refresh}Ещё раз</button></div>` : '')
    + (!Y.playlists && !Y.err ? '<div class="caption ym-err">Загружаю плейлисты…</div>' : '');
}

// ---------- Поиск, альбомы, исполнители (1.34) ----------

function searchBox(q) {
  setTimeout(() => {
    const inp = $('#ym-q');
    if (!inp) return;
    inp.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      const v = inp.value.trim();
      if (v) go('yandex', `q:${v}`);
    };
    if (!q) return;
    inp.value = q;
  }, 0);
  return `<div class="ym-search">${I.search}<input class="field" id="ym-q" placeholder="Поиск в Яндекс Музыке: трек, альбом, исполнитель" spellcheck="false" data-noi18n></div>`;
}

const ymAlbumCard = (a) => `<div class="card" data-go="yandex" data-key="al:${esc(a.id)}"><div class="card-art">${coverHtml(a.cover)}</div>
  <div class="card-title">${esc(a.title)}</div><div class="card-sub">${esc([a.artist, a.year || ''].filter(Boolean).join(' · '))}</div></div>`;
const ymArtistCard = (r) => `<div class="card round" data-go="yandex" data-key="ar:${esc(r.id)}"><div class="card-art">${coverHtml(r.cover)}</div>
  <div class="card-title">${esc(r.name)}</div><div class="card-sub">${esc(r.genres || 'Исполнитель')}</div></div>`;
const grid = (title, items, card) => (items && items.length ? `<div class="section-title heading">${title}</div><div class="grid">${items.map(card).join('')}</div>` : '');

function renderSearch(c, q) {
  const r = Y.search.get(q);
  if (!r) { c.innerHTML = searchBox(q) + (Y.err ? errHtml() : loading(`«${q}»`)); if (!Y.err) load('search', q); return; }
  const tracks = (r.tracks || []).map((t) => S.external.get(t.path) || t);
  const best = r.best;
  let bestHtml = '';
  if (best && best.type === 'artist') bestHtml = grid('Лучший результат', [best.item], ymArtistCard);
  else if (best && best.type === 'album') bestHtml = grid('Лучший результат', [best.item], ymAlbumCard);
  const artists = (r.artists || []).filter((a) => !(best && best.type === 'artist' && best.item.id === a.id));
  const albums = (r.albums || []).filter((a) => !(best && best.type === 'album' && best.item.id === a.id));
  c.innerHTML = searchBox(q)
    + viewHead({ title: `«${q}»`, metaText: `Яндекс Музыка${r.fixed ? ` · показаны результаты для «${esc(r.fixed)}»` : ''}`, noCover: true, actions: tracks.length > 0 })
    + bestHtml + grid('Исполнители', artists.slice(0, 8), ymArtistCard) + grid('Альбомы', albums.slice(0, 8), ymAlbumCard)
    + (tracks.length ? '<div class="section-title heading">Треки</div><div id="tl"></div>' : '');
  if (tracks.length) mountList($('#tl'), tracks);
  else if (!artists.length && !albums.length && !bestHtml) c.insertAdjacentHTML('beforeend', emptyHtml('search', 'Ничего не нашлось', 'Попробуй написать иначе.'));
}

function renderAlbum(c, id) {
  const r = Y.albums.get(id);
  if (!r) { c.innerHTML = Y.err ? errHtml() : loading('Альбом'); if (!Y.err) load('album', id); return; }
  const a = r.info || {};
  const tracks = (r.tracks || []).map((t) => S.external.get(t.path) || t);
  const first = tracks[0];
  const arId = first && first.ym_artists && first.ym_artists[0] ? first.ym_artists[0][0] : null;
  const who = arId ? `<a class="pb-artist" data-go="yandex" data-key="ar:${esc(arId)}">${esc(a.artist || '')}</a>` : esc(a.artist || '');
  c.innerHTML = viewHead({ title: a.title || 'Альбом', cover: a.cover, metaText: `${who}${a.year ? ' · ' + a.year : ''} · Яндекс Музыка · ${listMeta(tracks)}` }) + '<div id="tl"></div>';
  if (tracks.length) mountList($('#tl'), tracks, { numbers: 'track' });
  else $('#tl').innerHTML = emptyHtml('album', 'Треки недоступны', 'Яндекс не даёт слушать этот альбом.');
}

function renderArtist(c, id) {
  const r = Y.artists.get(id);
  if (!r) { c.innerHTML = Y.err ? errHtml() : loading('Исполнитель'); if (!Y.err) load('artist', id); return; }
  const a = r.info || {};
  const tracks = (r.tracks || []).map((t) => S.external.get(t.path) || t);
  c.innerHTML = viewHead({ title: a.name || 'Исполнитель', cover: a.cover, round: true, metaText: `${esc(a.genres || '')}${a.genres ? ' · ' : ''}Яндекс Музыка`, actions: tracks.length > 0,
    extra: `<button class="btn" data-ycmd="wave-artist:${esc(id)}">${I.ymwave}Волна по исполнителю</button>` })
    + (tracks.length ? '<div class="section-title heading">Популярное</div><div id="tl"></div>' : '')
    + grid('Альбомы', r.albums, ymAlbumCard);
  if (tracks.length) mountList($('#tl'), tracks);
}

/** Меню трека Яндекса (1.34): волна по треку, альбом и исполнитель в каталоге. */
export function ymTrackMenuItems(t) {
  const [, album] = ymId(t.path).split(':');
  const ar = t.ym_artists && t.ym_artists[0];
  return `<button class="mi" data-m="ym-wave">${I.ymwave}Моя волна по треку</button>
    ${t.ym_album || album ? `<button class="mi" data-m="ym-album">${I.album}Перейти к альбому</button>` : ''}
    ${ar ? `<button class="mi" data-m="ym-artist">${I.artist}Перейти к исполнителю</button>` : ''}`;
}

export function ymTrackMenuCmd(cmd, t) {
  const [id, album] = ymId(t.path).split(':');
  if (cmd === 'ym-wave') startWave(`track:${id}`, `Волна по треку «${t.title}»`);
  else if (cmd === 'ym-album') go('yandex', `al:${t.ym_album || album}`);
  else if (cmd === 'ym-artist' && t.ym_artists && t.ym_artists[0]) go('yandex', `ar:${t.ym_artists[0][0]}`);
  else return false;
  return true;
}

/** «Найти в Яндекс Музыке» для своего трека. */
export function ymFind(t) { go('yandex', `q:${[t.artist, t.title].filter(Boolean).join(' ')}`); }

export async function yandexCmd(cmd) {
  if (cmd.startsWith('wave-artist:')) {
    const id = cmd.slice(12);
    const a = Y.artists.get(id);
    startWave(`artist:${id}`, `Волна по исполнителю ${a && a.info ? a.info.name : ''}`.trim());
    return;
  }
  if (cmd === 'enable') { settings.ymOn = true; saveSettings(); renderSidebar(); render(); return; }
  if (cmd === 'login') { ymLogin(); return; }
  if (cmd === 'retry') { Y.err = ''; Y.status = null; render(); return; }
  if (cmd === 'wave') startWave();
}

// ---------- «Моя волна» ----------

function fb(kind, t, played) {
  const w = S.ymWave;
  if (!w) return;
  invoke('ym_wave_feedback', { session: w.session, batch: w.batch, kind, track: t ? ymId(t.path) : null, played: played ?? null }).catch(() => {});
}

export async function startWave(seed = null, label = '') {
  if (Y.waveBusy) return;
  Y.waveBusy = true;
  toast(label ? `Запускаю: ${label}…` : 'Запускаю «Мою волну»…', 1600);
  try {
    const b = await invoke('ym_wave_start', { seed });
    const list = reg(b.tracks || []);
    if (!list.length) { toast('Волна пока пустая — попробуй позже', 3000); return; }
    playTracks(list, 0);
    // playTracks сбрасывает волну; новая — с этого места.
    S.ymWave = { session: b.session, batch: b.batch, ids: new Set(list.map((t) => t.path)), seed };
    fb('radioStarted');
    prevWave = null;
    ymTrackChanged(list[0], 0);
    if (S.view.name === 'yandex') render($('#content').scrollTop);
  } catch (e) { toast(String(e), 5000); }
  finally { Y.waveBusy = false; }
}

/** Конец очереди волны близко — подгрузить следующую партию. true — очередь волны (обычное продолжение не нужно). */
export function ymExtend() {
  const w = S.ymWave;
  if (!w) return false;
  if (S.qi < S.queue.length - 2 || w.loading) return true;
  w.loading = true;
  const queue = S.queue.slice(-20).filter(isYmPath).map(ymId);
  invoke('ym_wave_more', { session: w.session, queue })
    .then((b) => {
      if (S.ymWave !== w) return;
      if (b.batch) w.batch = b.batch;
      const have = new Set(S.queue);
      const add = reg(b.tracks || []).filter((t) => !have.has(t.path));
      for (const t of add) w.ids.add(t.path);
      S.queue.push(...add.map((t) => t.path));
      if (S.orig) S.orig.push(...add.map((t) => t.path));
      w.loading = false;
      if (add.length) afterQueueChange();
    })
    .catch((e) => { w.loading = false; console.warn('ym wave', e); });
  return true;
}

let prevWave = null;
/** Смена трека: волна узнаёт, что дослушали, а что пропустили. */
export function ymTrackChanged(ct, listened) {
  const w = S.ymWave;
  if (!w) { prevWave = null; return; }
  if (prevWave && prevWave !== ct) {
    const done = listened >= (prevWave.duration || 0) - 10;
    fb(done ? 'trackFinished' : 'skip', prevWave, Math.round(listened));
  }
  if (ct && w.ids.has(ct.path) && prevWave !== ct) { fb('trackStarted', ct); prevWave = ct; }
  else if (!ct || !w.ids.has(ct.path)) prevWave = null;
}

// ---------- Лайки ----------

/** Сердечко на треке Яндекса — лайк в аккаунте (в «Избранное» Glow такие треки не попадают). */
export function ymToggleLike(path) {
  const on = !ymLiked.has(path);
  if (on) ymLiked.add(path); else ymLiked.delete(path);
  const t = S.byPath.get(path);
  if (Y.likes && t) Y.likes = on ? [t, ...Y.likes.filter((x) => x.path !== path)] : Y.likes.filter((x) => x.path !== path);
  invoke('ym_like', { id: ymId(path), on }).catch((e) => {
    if (on) ymLiked.delete(path); else ymLiked.add(path);
    toast(String(e), 4000);
    updateButtons();
    S.vl && S.vl.refresh();
  });
  if (S.ymWave && S.ymWave.ids.has(path)) fb(on ? 'like' : 'unlike', t);
  toast(on ? 'Лайк в Яндекс Музыке' : 'Лайк в Яндекс Музыке убран', 1400);
}

/** Обложка для свечения: картинка Яндекса копируется к себе, иначе цвет из неё не взять. */
export async function ymLocalCover(t) {
  if (!isYm(t) || !t.cover || !/^https:/.test(t.cover)) return false;
  try {
    t.cover = await invoke('ym_cover', { url: t.cover });
    if (store[t.path]) { store[t.path].cover = t.cover; saveStore(); }
    return true;
  } catch { return false; }
}
