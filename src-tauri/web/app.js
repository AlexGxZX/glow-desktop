// Страница Glow для телефона (1.35): пульт, медиатека ПК и общая очередь.
// Открывается по QR из Glow на ПК, ставить ничего не нужно. Протокол — docs/SYNC-PROTOCOL.md.

const RU = /^(ru|uk|be|kk)/i.test(navigator.language || '');
const T = (ru, en) => (RU ? ru : en);
document.documentElement.lang = RU ? 'ru' : 'en';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
const coll = new Intl.Collator(['ru', 'en'], { sensitivity: 'base', numeric: true });

const ln = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const fl = (d) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`;
const I = {
  play: fl('<path d="M8 5.5v13l11-6.5z"/>'), pause: fl('<rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/>'),
  next: fl('<path d="M6 6v12l9-6z"/><rect x="16" y="6" width="2.4" height="12" rx="1"/>'), prev: fl('<path d="M18 6v12l-9-6z"/><rect x="5.6" y="6" width="2.4" height="12" rx="1"/>'),
  shuffle: ln('<path d="M4 7h3l9 10h4M4 17h3l2.5-2.8M13.5 9.8 16 7h4M18 5l2 2-2 2M18 15l2 2-2 2"/>'), repeat: ln('<path d="M5 11V9a3 3 0 0 1 3-3h11M16 3l3 3-3 3M19 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>'),
  one: ln('<path d="M5 11V9a3 3 0 0 1 3-3h11M16 3l3 3-3 3M19 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3M11.5 10.5l1.2-.8V14"/>'),
  heart: ln('<path d="M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.2C20 15 12 20 12 20z"/>'), heartF: fl('<path d="M12 20.5S3.5 15.3 3.5 9.2A4.7 4.7 0 0 1 12 6.3a4.7 4.7 0 0 1 8.5 2.9c0 6.100-8.500 11.300-8.500 11.300z"/>'),
  vol: ln('<path d="M4 10v4h3l4 3.500v-11L7 10zM15 9.500a4 4 0 0 1 0 5M17.500 7a7.500 7.500 0 0 1 0 10"/>'), note: ln('<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>'),
  more: fl('<circle cx="12" cy="5.500" r="1.700"/><circle cx="12" cy="12" r="1.700"/><circle cx="12" cy="18.500" r="1.700"/>'), up: ln('<path d="M12 19V6M6.500 11 12 5.500l5.500 5.500"/>'),
  now: ln('<circle cx="12" cy="12" r="8.500"/><path d="M10.500 9v6l4.500-3z"/>'), party: ln('<circle cx="8.500" cy="9" r="3"/><circle cx="16.500" cy="10" r="2.300"/><path d="M3 19c.500-3.500 2.700-5 5.500-5s5 1.500 5.500 5M15.500 14.500c2.800-.300 4.800 1 5.200 4"/>'),
  back: ln('<path d="M15 5l-7 7 7 7"/>'), x: ln('<path d="M6 6l12 12M18 6 6 18"/>'), add: ln('<path d="M12 5v14M5 12h14"/>'),
};

// ---------- Ключ ----------

const store = { get(k) { try { return localStorage.getItem('glow.' + k) || ''; } catch { return ''; } }, set(k, v) { try { localStorage.setItem('glow.' + k, v); } catch { /* приватный режим */ } } };
const hash = new URLSearchParams(location.hash.slice(1));
const key = hash.get('k') || hash.get('p') || store.get('key');
if (hash.get('k') || hash.get('p')) store.set('key', key);
let guest = store.get('guest');
if (guest.length < 16) { guest = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); store.set('guest', guest); }

const api = async (path, body, signal) => {
  const r = await fetch(`/glow/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal });
  if (r.status === 401 || r.status === 404) { const e = new Error('auth'); e.status = r.status; throw e; }
  const v = await r.json();
  if (!r.ok) { const e = new Error(v.error || r.status); e.status = r.status; throw e; }
  return v;
};
const cmd = (c, more = {}) => api('player', { cmd: c, ...more }).catch(() => toast(T('ПК не ответил', 'The PC did not answer')));
const coverUrl = (id) => `/glow/v1/cover/${id}?k=${encodeURIComponent(key)}`;
const cover = (t, cls = '') => `<div class="cover ${cls}">${t && t.c ? `<img src="${coverUrl(t.id)}" alt="" loading="lazy">` : I.note}</div>`;

let toastT;
function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200); }
function message(h, p) { $('#app').hidden = true; $('#msg').innerHTML = `<h1>${esc(h)}</h1><div class="mut">${esc(p)}</div>`; }

// ---------- Состояние ----------

const A = { role: 'guest', name: '', tab: 'now', st: null, at: 0, online: true, lib: null, byId: new Map(), lists: null, sub: 'tracks', open: null, q: '', pq: '' };
/** Плеер на этом телефоне: своя очередь из id и положение в ней. */
const L = { on: false, ids: [], i: 0, wav: false, counted: false, heard: 0, last: 0 };
const au = $('#au');
const owner = () => A.role === 'owner';
const info = (id) => A.byId.get(id) || (A.st && A.st.queue || []).find((x) => x.id === id) || { id, t: '…', a: '' };

function view() {
  if (L.on) {
    const t = info(L.ids[L.i]);
    return { track: t, playing: !au.paused, t: au.currentTime || 0, dur: Number.isFinite(au.duration) && au.duration > 0 ? au.duration : t.d || 0, me: true };
  }
  const s = A.st || {};
  const t = (s.t || 0) + (s.playing ? (performance.now() - A.at) / 1000 : 0);
  return { ...s, track: s.track, t: s.dur ? Math.min(s.dur, t) : t, dur: s.dur || 0 };
}

let aborter = null;
async function poll() {
  let since = null;
  for (;;) {
    try {
      aborter = new AbortController();
      const s = await api(`player?guest=${guest}${since === null ? '' : `&since=${since}`}`, null, aborter.signal);
      const first = !A.st;
      since = s.v;
      if (s.v) { A.at = performance.now() - (s.age || 0); setState(s, first); }
      if (!A.online) { A.online = true; paintHead(); }
    } catch (e) {
      if (e.name === 'AbortError') { since = null; continue; }
      if (e.message === 'auth') { message(T('Ссылка больше не работает', 'This link no longer works'), T('Открой Glow на ПК → «Подключения» и отсканируй новый код.', 'Open Glow on the PC → Connections and scan the new code.')); return; }
      A.online = false; paintHead();
      await new Promise((r) => setTimeout(r, 2000));
      since = null;
    }
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && aborter) aborter.abort(); });

function setState(s, first) {
  const was = A.st || {};
  A.st = s;
  if (/^\d{1,3} \d{1,3} \d{1,3}$/.test(s.accent || '')) document.documentElement.style.setProperty('--acc', s.accent);
  paintHead();
  if (!owner() && !s.party) { message(T('Общая очередь закончилась', 'The shared queue has ended'), T('Попроси хозяина включить её снова.', 'Ask the host to turn it on again.')); }
  else if ($('#app').hidden) { $('#msg').innerHTML = ''; $('#app').hidden = false; }
  const strip = (x) => JSON.stringify([x.track, x.queue, x.qi, x.party, x.me]);
  if (first || strip(was) !== strip(s)) { paintTabs(); if (A.tab !== 'music') paint(); else paintBar(); }
  tick(true);
}

// ---------- Плеер на телефоне ----------

function localPlay(ids, i, at = 0) {
  L.ids = ids.slice(); L.i = Math.max(0, i); L.on = true;
  localLoad(at);
}
function localLoad(at = 0, wav = false) {
  const id = L.ids[L.i];
  if (!id) return;
  L.wav = wav; L.counted = false; L.heard = 0; L.last = 0;
  au.src = `/glow/v1/stream/${id}?k=${encodeURIComponent(key)}${wav ? '&wav=1' : ''}`;
  if (at > 1) au.addEventListener('loadedmetadata', () => { au.currentTime = at; }, { once: true });
  au.play().catch(() => {});
  mediaInfo(); paint(); paintHead(); paintBar();
}
function localStep(d) {
  if (d < 0 && au.currentTime > 3) { au.currentTime = 0; return; }
  if (!L.ids[L.i + d]) { if (d > 0) au.pause(); return; }
  L.i += d; localLoad();
}
au.addEventListener('ended', () => localStep(1));
au.addEventListener('error', () => {
  if (!L.on || !au.src) return;
  // Формат не по зубам браузеру (ALAC, редкий кодек) — ПК пересчитает его в WAV.
  if (!L.wav) { localLoad(au.currentTime, true); return; }
  toast(T('Этот трек не открылся', 'This track did not open'));
  if (A.online) localStep(1);
});
for (const e of ['play', 'pause', 'durationchange']) au.addEventListener(e, () => tick(true));
au.addEventListener('timeupdate', () => {
  const d = au.currentTime - L.last; L.last = au.currentTime;
  if (d > 0 && d < 1.500) L.heard += d;
  if (!L.counted && L.heard >= Math.min(30, (au.duration || 60) / 2)) { L.counted = true; api('player', { cmd: 'played', id: L.ids[L.i] }).catch(() => {}); }
});
function mediaInfo() {
  if (!('mediaSession' in navigator)) return;
  const t = info(L.ids[L.i]);
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.t, artist: t.a || '', album: t.al || '', artwork: t.c ? [{ src: coverUrl(t.id), sizes: '512x512' }] : [] });
    const h = { play: () => au.play(), pause: () => au.pause(), nexttrack: () => localStep(1), previoustrack: () => localStep(-1), seekto: (d) => { au.currentTime = d.seekTime; } };
    for (const [k, f] of Object.entries(h)) navigator.mediaSession.setActionHandler(k, f);
  } catch { /* старый браузер */ }
}

/** Перенести музыку: ПК → телефон или обратно, с того же места. */
function setWhere(me) {
  if (me === L.on) return;
  const v = view();
  if (me) {
    const s = A.st || {}, q = (s.queue || []).map((x) => x.id), i = (s.qi || 0) - (s.qo || 0);
    L.on = true;
    if (q.length) { localPlay(q, i, v.t); cmd('pause'); } else { L.ids = []; paint(); }
  } else {
    au.pause(); L.on = false;
    if (L.ids.length) cmd('tracks', { ids: L.ids, index: L.i, value: v.t });
  }
  paintHead(); paint(); paintBar();
}

function playList(list, i, shuffle = false) {
  // Очень длинный список — окно вокруг выбранного трека.
  const from = Math.max(0, i - 500), part = list.slice(from, from + 5000).map((t) => t.id);
  if (L.on) {
    let ids = part, at = i - from;
    if (shuffle) { ids = part.slice(); for (let k = ids.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [ids[k], ids[j]] = [ids[j], ids[k]]; } at = 0; }
    localPlay(ids, at);
  } else cmd('tracks', { ids: part, index: i - from, shuffle });
}

const ctl = {
  play: () => (L.on ? (au.paused ? au.play().catch(() => {}) : au.pause()) : cmd('toggle')),
  next: () => (L.on ? localStep(1) : cmd('next')),
  prev: () => (L.on ? localStep(-1) : cmd('prev')),
  seek: (t) => { if (L.on) au.currentTime = t; else { if (A.st) { A.st.t = t; A.at = performance.now(); } cmd('seek', { value: t }); } },
};

// ---------- Отрисовка ----------

function paintHead() {
  const p = $('#pc');
  p.textContent = A.online ? A.name : T('Нет связи с ПК…', 'No connection to the PC…');
  p.classList.toggle('off', !A.online);
  const w = $('#where');
  w.hidden = !owner();
  const [a, b] = w.children;
  a.textContent = (A.st && A.st.out) || T('ПК', 'PC'); b.textContent = T('Этот телефон', 'This phone');
  a.classList.toggle('on', !L.on); b.classList.toggle('on', L.on);
}
function paintTabs() {
  const party = !!(A.st && A.st.party);
  const t = owner() ? [['now', T('Сейчас', 'Now'), I.now], ['music', T('Музыка', 'Music'), I.note], ...(party ? [['party', T('Общая очередь', 'Shared queue'), I.party]] : [])]
    : [['party', T('Общая очередь', 'Shared queue'), I.party], ['music', T('Добавить', 'Add'), I.add]];
  if (!t.some((x) => x[0] === A.tab)) A.tab = t[0][0];
  $('#tabs').innerHTML = t.map(([id, n, i]) => `<button data-tab="${id}" class="${A.tab === id ? 'on' : ''}">${i}<span>${n}</span></button>`).join('');
}
function paint() {
  const m = $('#main');
  if (A.tab === 'now') m.innerHTML = nowHtml();
  else if (A.tab === 'party') m.innerHTML = partyHtml();
  else { paintMusic(); }
  paintBar(); tick(true);
}
function nowHtml() {
  const v = view(), t = v.track;
  if (!t) return `${cover(null, 'big')}<div class="empty">${T('Ничего не играет. Выбери трек во вкладке «Музыка».', 'Nothing is playing. Pick a track in the Music tab.')}</div>`;
  const q = L.on ? L.ids.map(info) : (v.queue || []);
  const cur = L.on ? L.i : (v.qi || 0) - (v.qo || 0);
  const rows = q.map((x, i) => [x, i]).slice(cur + 1, cur + 41);
  return `${cover(t, 'big')}
    <div class="ttl"><div><h1>${esc(t.t)}</h1><div class="mut one">${esc([t.a, t.al].filter(Boolean).join(' — '))}</div></div>${L.on ? '' : `<button class="ic${v.fav ? ' on' : ''}" data-c="fav" aria-label="${T('В избранное', 'Favorite')}">${v.fav ? I.heartF : I.heart}</button>`}</div>
    <input type="range" id="seek" min="0" max="1000" value="0" aria-label="${T('Перемотка', 'Seek')}"><div class="time"><span id="cur"></span><span id="dur"></span></div>
    <div class="ctl">
      ${L.on ? '<span class="ic sm"></span>' : `<button class="ic sm${v.shuffle ? ' on' : ''}" data-c="shuffle" aria-label="${T('Перемешать', 'Shuffle')}">${I.shuffle}</button>`}
      <button class="ic" data-c="prev" aria-label="${T('Назад', 'Previous')}">${I.prev}</button>
      <button class="ic play" data-c="play" aria-label="${T('Пауза', 'Pause')}"></button>
      <button class="ic" data-c="next" aria-label="${T('Дальше', 'Next')}">${I.next}</button>
      ${L.on ? '<span class="ic sm"></span>' : `<button class="ic sm${v.repeat && v.repeat !== 'off' ? ' on' : ''}" data-c="repeat" aria-label="${T('Повтор', 'Repeat')}">${v.repeat === 'one' ? I.one : I.repeat}</button>`}
    </div>
    ${L.on ? '' : `<div class="vol">${I.vol}<input type="range" id="vol" min="0" max="100" value="${Math.round((v.vol || 0) * 100)}" aria-label="${T('Громкость', 'Volume')}"></div>`}
    ${rows.length ? `<h2>${T('Дальше', 'Up next')}</h2>${rows.map(([x, i]) => `<button class="row" data-jump="${i}">${cover(x)}<div class="mid"><div class="one">${esc(x.t)}</div><div class="mut one">${esc(x.a)}</div></div></button>`).join('')}` : ''}`;
}
function partyHtml() {
  const s = A.st || {}, p = s.party || { items: [] };
  const n = s.track;
  return `${n ? `<div class="row cur">${cover(n)}<div class="mid"><div class="one">${esc(n.t)}</div><div class="mut one">${T('Сейчас играет', 'Now playing')} · ${esc(n.a)}</div></div></div>` : ''}
    <h2>${T('Общая очередь', 'Shared queue')}</h2>
    ${p.items.length ? p.items.map((x) => {
      const mine = x.by === s.me, on = x.votes.includes(s.me);
      return `<div class="row">${cover(x)}<div class="mid"><div class="one">${esc(x.t)}</div><div class="mut one">${esc([x.a, x.name].filter(Boolean).join(' · '))}</div></div>
        ${mine ? `<button class="ic" data-pdel="${x.id}" aria-label="${T('Убрать', 'Remove')}">${I.x}</button>` : ''}
        <button class="vote${on ? ' on' : ''}" data-vote="${x.id}" data-on="${on ? 1 : ''}" aria-label="${T('Голос', 'Vote')}">${I.up}${x.votes.length}</button></div>`;
    }).join('') : `<div class="empty">${T('Пока пусто. Добавь трек — он сыграет следующим.', 'Empty so far. Add a track and it will play next.')}</div>`}
    <div class="btns"><button class="btn pri" data-tab="music">${I.add}${T('Добавить трек', 'Add a track')}</button></div>
    <div class="mut">${T('Чем больше голосов, тем раньше играет трек.', 'The more votes, the sooner a track plays.')}</div>
    ${owner() ? '' : `<h2>${T('Как тебя зовут', 'Your name')}</h2><input class="field" id="name" maxlength="24" value="${esc(store.get('name'))}" placeholder="${T('Имя увидят все', 'Everyone will see it')}">`}`;
}

function group(by) {
  const m = new Map();
  for (const t of A.lib) {
    const k = by === 'al' ? (t.al ? `${t.al}\u0001${t.aa || t.a}` : '') : (t.a || '');
    if (!k) continue;
    let g = m.get(k);
    if (!g) m.set(k, g = { key: k, name: by === 'al' ? t.al : t.a, sub: by === 'al' ? t.aa || t.a : '', list: [], cov: t });
    if (!g.cov.c && t.c) g.cov = t;
    g.list.push(t);
  }
  const out = [...m.values()].sort((a, b) => coll.compare(a.name, b.name));
  for (const g of out) if (by === 'al') g.list.sort((a, b) => (a.ds - b.ds) || (a.n - b.n) || coll.compare(a.t, b.t)); else g.sub = `${g.list.length} ♪`;
  return out;
}

/** Длинные списки дорисовываются по мере прокрутки. */
let obs = null;
function chunked(box, items, html, size = 80) {
  let n = 0;
  if (obs) obs.disconnect();
  const mark = document.createElement('div');
  const more = () => {
    box.insertAdjacentHTML('beforeend', items.slice(n, n + size).map((x, i) => html(x, n + i)).join(''));
    n += size;
    if (n >= items.length) { obs.disconnect(); mark.remove(); }
  };
  obs = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) more(); }, { root: $('#main'), rootMargin: '900px' });
  box.after(mark); more();
  if (n < items.length) obs.observe(mark);
}

const trackRow = (t, i) => `<div class="row"><button class="row" style="padding:0" data-t="${i}">${cover(t)}<div class="mid"><div class="one">${esc(t.t)}</div><div class="mut one">${esc(t.a)}</div></div></button>
  ${owner() ? `<button class="ic" data-more="${i}" aria-label="${T('Ещё', 'More')}">${I.more}</button>` : `<button class="ic" data-padd="${t.id}" aria-label="${T('Добавить', 'Add')}">${I.add}</button>`}</div>`;
let shown = [];

async function paintMusic() {
  const m = $('#main');
  if (!A.lib) {
    m.innerHTML = `<div class="empty">${T('Загружаю медиатеку…', 'Loading the library…')}</div>`;
    try {
      const r = await api('tracks');
      A.lib = r.tracks.sort((a, b) => coll.compare(a.t, b.t));
      A.byId = new Map(A.lib.map((t) => [t.id, t]));
      if (owner()) A.lists = (await api('lists').catch(() => ({ lists: [] }))).lists || [];
    } catch { m.innerHTML = `<div class="empty">${T('Не удалось загрузить медиатеку', 'Could not load the library')}</div>`; return; }
    if (A.tab !== 'music') return;
  }
  const chips = [['tracks', T('Треки', 'Tracks')], ['al', T('Альбомы', 'Albums')], ['a', T('Исполнители', 'Artists')], ...(owner() && A.lists && A.lists.length ? [['lists', T('Плейлисты', 'Playlists')]] : [])];
  m.innerHTML = `<input class="field" id="q" type="search" value="${esc(A.q)}" placeholder="${T('Поиск по медиатеке', 'Search the library')}" autocomplete="off">
    <div class="chips">${chips.map(([k, n]) => `<button data-sub="${k}" class="${A.sub === k ? 'on' : ''}">${n}</button>`).join('')}</div><div id="res"></div>`;
  results();
}
function results() {
  const box = $('#res');
  if (!box) return;
  const words = norm(A.q).split(/\s+/).filter(Boolean);
  const hit = (s) => { const n = norm(s); return words.every((w) => n.includes(w)); };
  const rows = (list, head = '') => {
    shown = list;
    box.innerHTML = `${head}<div id="rows"></div>${list.length ? '' : `<div class="empty">${T('Ничего не нашлось', 'Nothing found')}</div>`}`;
    chunked($('#rows'), list, trackRow);
  };
  if (A.open) {
    const g = A.open;
    rows(words.length ? g.list.filter((t) => hit(`${t.t} ${t.a}`)) : g.list, `<div class="ttl"><button class="ic" data-back aria-label="${T('Назад', 'Back')}">${I.back}</button><div><h1>${esc(g.name)}</h1><div class="mut one">${esc(g.sub || '')}</div></div></div>
      ${owner() ? `<div class="btns"><button class="btn pri" data-all>${I.play}${T('Слушать', 'Play')}</button><button class="btn" data-all="mix">${I.shuffle}${T('Перемешать', 'Shuffle')}</button></div>` : ''}`);
    return;
  }
  if (A.sub === 'tracks') { rows(words.length ? A.lib.filter((t) => hit(`${t.t} ${t.a} ${t.al}`)) : A.lib); return; }
  const gs = (A.sub === 'lists' ? A.lists.map((l) => { const list = l.ids.map((id) => A.byId.get(id)).filter(Boolean); return { name: l.name, sub: `${list.length} ♪`, list, cov: list.find((t) => t.c) || list[0] }; }) : group(A.sub)).filter((g) => !words.length || hit(`${g.name} ${g.sub}`));
  A.gs = gs;
  box.innerHTML = `<div class="grid" id="rows"></div>${gs.length ? '' : `<div class="empty">${T('Ничего не нашлось', 'Nothing found')}</div>`}`;
  chunked($('#rows'), gs, (g, i) => `<button data-g="${i}">${cover(g.cov)}<div class="one">${esc(g.name)}</div><div class="mut one">${esc(g.sub)}</div></button>`, 60);
}

function paintBar() {
  const b = $('#bar'), v = view(), t = v.track;
  b.hidden = !owner() || A.tab === 'now' || !t;
  if (b.hidden) return;
  b.innerHTML = `<button data-tab="now" class="row" style="padding:0;min-height:0">${cover(t)}<div class="mid"><div class="one">${esc(t.t)}</div><div class="mut one">${esc(t.a)}</div></div></button><button class="ic" data-c="play" aria-label="${T('Пауза', 'Pause')}"></button><button class="ic" data-c="next" aria-label="${T('Дальше', 'Next')}">${I.next}</button>`;
}

let drag = false, volAt = -1e4;
function tick(force) {
  const v = view();
  for (const p of document.querySelectorAll('[data-c="play"]')) { const k = v.playing ? 'pause' : 'play'; if (p.dataset.i !== k) { p.dataset.i = k; p.innerHTML = I[k]; } }
  const s = $('#seek');
  if (s) {
    if (!drag) { const p = v.dur ? v.t / v.dur : 0; s.value = p * 1000; s.style.setProperty('--p', `${p * 100}%`); $('#cur').textContent = fmt(v.t); }
    $('#dur').textContent = fmt(v.dur);
  }
  if (force) {
    const vo = $('#vol');
    if (vo && performance.now() - volAt > 700) { const p = Math.round((v.muted ? 0 : v.vol || 0) * 100); vo.value = p; vo.style.setProperty('--p', `${p}%`); }
    const set = (k, on, ic) => { const e = document.querySelector(`#main [data-c="${k}"]`); if (e) { e.classList.toggle('on', on); e.innerHTML = ic; } };
    if (!L.on) { set('fav', !!v.fav, v.fav ? I.heartF : I.heart); set('shuffle', !!v.shuffle, I.shuffle); set('repeat', v.repeat && v.repeat !== 'off', v.repeat === 'one' ? I.one : I.repeat); }
  }
}
setInterval(() => { if (!document.hidden) tick(false); }, 250);

// ---------- Действия ----------

async function party(op, id) {
  try {
    const r = await api('party', { op, id, guest, name: store.get('name') });
    if (r.error) toast({ limit: T('Уже есть твои треки в очереди — подожди, пока сыграют', 'You already have tracks queued. Wait until they play'), off: T('Общая очередь выключена', 'The shared queue is off'), gone: T('Этого трека больше нет', 'This track is gone') }[r.error] || r.error);
    else if (op === 'add') toast(r.voted ? T('Уже в очереди — твой голос засчитан', 'Already queued. Your vote counts') : T('Добавлено в очередь', 'Added to the queue'));
  } catch (e) { toast(e.status === 429 ? T('Не так быстро', 'Slow down') : T('ПК не ответил', 'The PC did not answer')); }
}
function sheet(t) {
  const s = $('#sheet');
  const items = [['after', T('Играть следующим', 'Play next')], ['add', T('Добавить в очередь', 'Add to queue')], ['fav', T('В избранное или убрать', 'Toggle favorite')]];
  s.innerHTML = `<div><div class="row">${cover(t)}<div class="mid"><div class="one">${esc(t.t)}</div><div class="mut one">${esc(t.a)}</div></div></div>${items.map(([k, n]) => `<button class="row" data-act="${k}">${n}</button>`).join('')}</div>`;
  s.hidden = false;
  s.onclick = (e) => {
    const a = e.target.closest('[data-act]');
    if (a || e.target === s) s.hidden = true;
    if (!a) return;
    const k = a.dataset.act;
    if (k === 'fav') cmd('fav', { id: t.id });
    else if (L.on) { L.ids.splice(k === 'after' ? L.i + 1 : L.ids.length, 0, t.id); toast(T('В очереди телефона', 'In the phone queue')); if (!L.ids[1]) localLoad(); }
    else cmd(k, { ids: [t.id] }).then((r) => r && toast(T('Готово', 'Done')));
  };
}

document.addEventListener('click', (e) => {
  const at = (s) => e.target.closest(s);
  let b;
  if ((b = at('[data-where]'))) setWhere(b.dataset.where === 'me');
  else if ((b = at('[data-tab]'))) { A.tab = b.dataset.tab; A.open = null; paintTabs(); paint(); $('#main').scrollTop = 0; }
  else if ((b = at('[data-c]'))) { const c = b.dataset.c; if (ctl[c]) ctl[c](); else cmd(c); }
  else if ((b = at('[data-jump]'))) { const i = +b.dataset.jump; if (L.on) { L.i = i; localLoad(); } else { const x = A.st.queue[i]; cmd('jump', { index: i + (A.st.qo || 0), id: x.id }); } }
  else if ((b = at('[data-vote]'))) party(b.dataset.on ? 'unvote' : 'vote', b.dataset.vote);
  else if ((b = at('[data-pdel]'))) party('remove', b.dataset.pdel);
  else if ((b = at('[data-padd]'))) party('add', b.dataset.padd);
  else if ((b = at('[data-more]'))) sheet(shown[+b.dataset.more]);
  else if ((b = at('[data-t]'))) { const i = +b.dataset.t; if (owner()) playList(shown, i); else party('add', shown[i].id); }
  else if ((b = at('[data-sub]'))) { A.sub = b.dataset.sub; A.open = null; paintMusic(); }
  else if ((b = at('[data-g]'))) { A.open = A.gs[+b.dataset.g]; A.q = ''; paintMusic(); $('#main').scrollTop = 0; }
  else if (at('[data-back]')) { A.open = null; paintMusic(); }
  else if ((b = at('[data-all]'))) { const mix = b.dataset.all === 'mix'; if (shown.length) playList(shown, mix ? Math.floor(Math.random() * shown.length) : 0, mix); }
});
let qT, volT;
document.addEventListener('input', (e) => {
  const x = e.target;
  if (x.id === 'seek') { drag = true; x.style.setProperty('--p', `${x.value / 10}%`); $('#cur').textContent = fmt((x.value / 1000) * view().dur); }
  else if (x.id === 'vol') {
    x.style.setProperty('--p', `${x.value}%`); volAt = performance.now();
    // Не чаще 10 команд в секунду, последняя — всегда.
    if (!volT) volT = setTimeout(() => { volT = 0; const y = $('#vol'); if (y) cmd('volume', { value: y.value / 100 }); }, 100);
  } else if (x.id === 'q') { clearTimeout(qT); qT = setTimeout(() => { A.q = x.value; results(); }, 180); }
  else if (x.id === 'name') store.set('name', x.value.trim());
});
document.addEventListener('change', (e) => { if (e.target.id === 'seek') { const t = (e.target.value / 1000) * view().dur; drag = false; ctl.seek(t); } });
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.parentNode.innerHTML = I.note; }, true);

// ---------- Запуск ----------

(async () => {
  if (!key) { message('Glow', T('Отсканируй QR-код в Glow на ПК: «Подключения».', 'Scan the QR code in Glow on the PC: Connections.')); return; }
  try {
    const m = await api('me');
    A.role = m.role; A.name = m.name;
  } catch (e) {
    if (e.message !== 'auth') { message(T('ПК не отвечает', 'The PC does not answer'), T('Проверь, что Glow открыт и телефон в той же сети Wi‑Fi. Страница попробует ещё раз.', 'Check that Glow is open and the phone is on the same Wi‑Fi. The page will retry.')); setTimeout(() => location.reload(), 4000); return; }
    message(T('Ссылка больше не работает', 'This link no longer works'), T('Открой Glow на ПК → «Подключения» и отсканируй новый код.', 'Open Glow on the PC → Connections and scan the new code.'));
    return;
  }
  A.tab = owner() ? 'now' : 'party';
  $('#app').hidden = false;
  paintHead(); paintTabs(); paint();
  poll();
})();
window.addEventListener('hashchange', () => location.reload());
