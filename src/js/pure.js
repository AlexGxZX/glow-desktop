// Glow для ПК — чистые функции без DOM и Tauri: плейлисты .m3u, дубликаты, «Итоги года».
// Их проверяют юнит-тесты (tests/unit/pure.test.js).

const fold = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').normalize('NFKC');
/** Название или исполнитель для сравнения: без регистра, скобок «(Remastered)», лишних знаков. */
export const normTitle = (s) => fold(s).replace(/\s*[([][^)\]]*(remaster|version|edit|mix|live|mono|stereo|deluxe|bonus|explicit)[^)\]]*[)\]]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Первый исполнитель: «A feat. B», «A, B», «A/B», «A; B», «A & B» → «a». */
export const firstArtist = (s) => normTitle(String(s || '').split(/\s*(?:[,;/&×]|\bfeat\.?|\bft\.?|\bvs\.?|\bx\b)\s*/i)[0]);

// ================= .m3u =================

/** Текст .m3u8 для списка треков. Пути абсолютные — так плейлист откроют и другие плееры. */
export function buildM3u(tracks) {
  const lines = ['#EXTM3U'];
  for (const t of tracks) {
    if (!t || !t.path) continue;
    lines.push(`#EXTINF:${Math.round(t.duration || 0)},${t.artist ? `${t.artist} - ` : ''}${t.title || ''}`);
    lines.push(t.path);
  }
  return lines.join('\r\n') + '\r\n';
}

const isAbs = (p) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/');

/** Склеить папку плейлиста и относительный путь, убрать «.» и «..». */
export function joinPath(dir, rel) {
  const sep = dir.includes('\\') || /^[a-zA-Z]:/.test(dir) ? '\\' : '/';
  const parts = `${dir}${sep}${rel}`.split(/[\\/]+/);
  const out = [];
  for (const p of parts) {
    if (p === '.' || p === '') { if (!out.length) out.push(p); continue; }
    if (p === '..') { if (out.length > 1) out.pop(); continue; }
    out.push(p);
  }
  return out.join(sep);
}

/**
 * Разобрать .m3u / .m3u8. Возвращает записи { path, title, artist, duration }.
 * base — папка, где лежит плейлист (для относительных путей).
 */
export function parseM3u(text, base = '') {
  const out = [];
  let info = null;
  for (let line of String(text || '').replace(/^﻿/, '').split(/\r?\n/)) {
    line = line.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const m = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/.exec(line);
      if (m) {
        const name = m[2].trim();
        const dash = name.indexOf(' - ');
        info = { duration: Math.max(0, parseFloat(m[1]) || 0), artist: dash > 0 ? name.slice(0, dash).trim() : '', title: dash > 0 ? name.slice(dash + 3).trim() : name };
      }
      continue;
    }
    if (line.startsWith('#')) continue;
    let p = line;
    if (/^file:\/\//i.test(p)) p = decodeURIComponent(p.replace(/^file:\/\/\/?/i, '')).replace(/\//g, '\\');
    if (/^[a-z]+:\/\//i.test(p)) { info = null; continue; } // интернет-радио и ссылки пропускаем
    if (!isAbs(p) && base) p = joinPath(base, p);
    out.push({ path: p, title: info ? info.title : '', artist: info ? info.artist : '', duration: info ? info.duration : 0 });
    info = null;
  }
  return out;
}

/**
 * Найти треки медиатеки для записей плейлиста: точный путь → путь без учёта регистра →
 * имя файла (если оно одно такое) → «исполнитель - название» с длительностью.
 */
export function matchM3u(entries, tracks) {
  const byLower = new Map(), byName = new Map(), byKey = new Map();
  const fname = (p) => p.split(/[\\/]/).pop().toLowerCase();
  for (const t of tracks) {
    byLower.set(t.path.toLowerCase().replace(/\//g, '\\'), t);
    const n = fname(t.path);
    byName.set(n, byName.has(n) ? null : t);
    const k = `${firstArtist(t.artist)}|${normTitle(t.title)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(t);
  }
  const found = [], missing = [];
  for (const e of entries) {
    let t = byLower.get(e.path.toLowerCase().replace(/\//g, '\\')) || byName.get(fname(e.path)) || null;
    if (!t && e.title) {
      const c = byKey.get(`${firstArtist(e.artist)}|${normTitle(e.title)}`) || [];
      t = c.find((x) => !e.duration || Math.abs((x.duration || 0) - e.duration) <= 3) || null;
    }
    if (t) found.push(t); else missing.push(e);
  }
  return { found, missing };
}

// ================= Дубликаты =================

const LOSSLESS = new Set(['flac', 'wav', 'alac', 'ape', 'wv', 'aiff', 'aif']);

/** Чем больше, тем лучше качество файла. */
export function qualityScore(t) {
  const fmt = String(t.format || t.path.split('.').pop() || '').toLowerCase();
  const lossless = LOSSLESS.has(fmt) || (fmt === 'm4a' && (t.bit_depth || 0) > 0);
  return (lossless ? 1e7 : 0) + (t.bit_depth || 0) * 1e5 + Math.min(t.sample_rate || 0, 192000) / 10 + (t.bitrate || 0) + (t.size || 0) / 1e9;
}

/**
 * Группы одинаковых треков: одно название, тот же первый исполнитель, длительность ±3 с.
 * Внутри группы файлы отсортированы от лучшего качества к худшему.
 */
export function findDuplicates(tracks) {
  const byKey = new Map();
  for (const t of tracks) {
    if (t.missing || !t.title) continue;
    const k = `${firstArtist(t.artist)}|${normTitle(t.title)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(t);
  }
  const groups = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => (a.duration || 0) - (b.duration || 0));
    let cur = [list[0]];
    const flush = () => { if (cur.length > 1) groups.push(cur.sort((a, b) => qualityScore(b) - qualityScore(a))); };
    for (let i = 1; i < list.length; i++) {
      if (Math.abs((list[i].duration || 0) - (cur[cur.length - 1].duration || 0)) <= 3) cur.push(list[i]);
      else { flush(); cur = [list[i]]; }
    }
    flush();
  }
  return groups.sort((a, b) => (a[0].artist || '').localeCompare(b[0].artist || '') || (a[0].title || '').localeCompare(b[0].title || ''));
}

// ================= Итоги года =================

/** Годы, за которые есть прослушивания (новые первыми). history: [{ p, t }] с секундами. */
export function historyYears(history) {
  const ys = new Set();
  for (const h of history) ys.add(new Date(h.t * 1000).getFullYear());
  return [...ys].sort((a, b) => b - a);
}

/**
 * Итоги года по истории прослушиваний.
 * byPath — Map путь → трек (для длительности, исполнителя, альбома, жанра).
 */
export function computeWrapped(history, byPath, year) {
  const list = history.filter((h) => new Date(h.t * 1000).getFullYear() === year).sort((a, b) => a.t - b.t);
  const count = (map, key, n = 1) => { if (key) map.set(key, (map.get(key) || 0) + n); };
  const tracks = new Map(), artists = new Map(), albums = new Map(), genres = new Map(), artistFirst = new Map();
  const months = new Array(12).fill(0), hours = new Array(24).fill(0), days = new Set();
  let seconds = 0;
  for (const h of list) {
    const d = new Date(h.t * 1000);
    const t = byPath.get(h.p);
    const dur = t ? Math.min(t.duration || 0, 20 * 60) : 0;
    seconds += dur;
    months[d.getMonth()] += dur / 60;
    hours[d.getHours()] += 1;
    days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    count(tracks, h.p);
    if (!t) continue;
    const artist = t.artist || '';
    count(artists, artist);
    if (artist && !artistFirst.has(artist)) artistFirst.set(artist, h.t);
    if (t.album) count(albums, `${t.album_artist || artist}\u0001${t.album}`);
    count(genres, t.genre);
  }
  // Самая длинная серия дней подряд с музыкой.
  const dayNums = [...days].map((s) => { const [y, m, dd] = s.split('-').map(Number); return Math.round(new Date(y, m, dd).getTime() / 86400000); }).sort((a, b) => a - b);
  let streak = dayNums.length ? 1 : 0, run = 1;
  for (let i = 1; i < dayNums.length; i++) { run = dayNums[i] === dayNums[i - 1] + 1 ? run + 1 : 1; streak = Math.max(streak, run); }
  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  // «Открытие года» — исполнитель, которого до этого года не слушали, с наибольшим числом прослушиваний.
  const before = new Set(history.filter((h) => h.t < new Date(year, 0, 1).getTime() / 1000).map((h) => (byPath.get(h.p) || {}).artist).filter(Boolean));
  const discovery = top(new Map([...artists].filter(([a]) => a && !before.has(a))), 1)[0] || null;
  return {
    year,
    plays: list.length,
    minutes: Math.round(seconds / 60),
    uniqueTracks: tracks.size,
    uniqueArtists: artists.size,
    days: days.size,
    streak,
    topTracks: top(tracks, 5),
    topArtists: top(artists, 5),
    topAlbums: top(albums, 5).map(([k, n]) => { const [artist, album] = k.split('\u0001'); return { artist, album, plays: n }; }),
    topGenre: top(genres, 1)[0] || null,
    months: months.map((m) => Math.round(m)),
    hours,
    peakHour: hours.indexOf(Math.max(...hours)),
    first: list[0] || null,
    discovery,
  };
}

// ================= Синхронизация с телефоном =================

/** Формат по расширению или полю format: «FLAC», «MP3». */
export const syncFormat = (t) => String(t.format || String(t.name || t.path || '').split('.').pop() || '').toUpperCase();

/** Ключ сверки: формат + исполнитель + название. MP3 и FLAC одной песни — разные ключи. */
export function syncKey(t) {
  return `${syncFormat(t)}|${normTitle(t.artist)}|${normTitle(t.title || String(t.name || t.path || '').replace(/^.*[\\/]/, ''))}`;
}

/**
 * Свести медиатеки ПК и телефона в один список.
 * «На обоих» — тот же формат, теги и длительность (±2 с). Остальное — только там, где лежит.
 * Возвращает [{ key, title, artist, album, format, duration, size, pc, phone, where }].
 */
export function mergeLibraries(pcTracks, phoneTracks) {
  const byKey = new Map();
  for (const p of phoneTracks || []) {
    const k = syncKey(p);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(p);
  }
  const out = [];
  const used = new Set();
  const item = (pc, phone) => {
    const t = pc || phone;
    const where = pc && phone ? 'both' : pc ? 'pc' : 'phone';
    return {
      key: syncKey(t), title: t.title || t.name || '', artist: t.artist || '', album: t.album || '',
      format: syncFormat(t), duration: t.duration || 0, size: t.size || 0, pc: pc || null, phone: phone || null, where,
    };
  };
  // Запасной признак того же файла: имя и размер совпадают байт в байт (если тегов или длительности нет).
  const fname = (x) => String(x.name || x.path || '').replace(/^.*[\\/]/, '').toLowerCase();
  const byFile = new Map();
  for (const p of phoneTracks || []) if (p.size) byFile.set(`${fname(p)}|${p.size}`, p);
  // Длительность 0 — неизвестна, по ней не отсекаем.
  const close = (a, b) => !a || !b || Math.abs(a - b) <= 2;
  for (const t of pcTracks || []) {
    const cands = byKey.get(syncKey(t)) || [];
    let m = cands.find((p) => !used.has(p) && close(p.duration, t.duration));
    if (!m && t.size) { const f = byFile.get(`${fname(t)}|${t.size}`); if (f && !used.has(f) && close(f.duration, t.duration)) m = f; }
    if (m) used.add(m);
    out.push(item(t, m || null));
  }
  for (const p of phoneTracks || []) if (!used.has(p)) out.push(item(null, p));
  return out;
}

/** Группы для экрана синхронизации: by = artist | album | format | none. */
export function groupSyncItems(items, by) {
  if (by === 'none') return [{ name: '', items }];
  const m = new Map();
  for (const it of items) {
    const k = by === 'album' ? `${it.album || '—'}${it.artist ? ` · ${it.artist}` : ''}` : by === 'format' ? it.format || '—' : it.artist || '—';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return [...m.entries()].map(([name, list]) => ({ name, items: list }));
}

/** Размер файла для людей: 3,4 МБ / 1,2 ГБ. */
export function fmtSize(b, en = false) {
  const u = en ? ['B', 'KB', 'MB', 'GB', 'TB'] : ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let v = Math.max(0, +b || 0), i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  const n = i === 0 ? String(Math.round(v)) : v.toFixed(v < 10 ? 1 : 0);
  return `${en ? n : n.replace('.', ',')} ${u[i]}`;
}

// ================= Обмен данными с телефоном (/glow/v1/data) =================

const baseName = (p) => String(p || '').split(/[\\/]/).pop();

/**
 * Документ данных ПК: история, оценки, избранное, счётчики и плейлисты.
 * Треки — по короткому id документа со ссылкой (название, исполнитель, формат, длительность, имя, размер),
 * получатель сам находит у себя тот же файл. Пути ПК наружу не уходят.
 */
export function pcDataDoc(tracks, meta, favs) {
  const byPath = new Map((tracks || []).map((t) => [t.path, t]));
  const ids = new Map();
  const refs = {};
  const id = (p) => {
    let k = ids.get(p);
    if (k) return k;
    const t = byPath.get(p);
    if (!t) return null;
    k = String(ids.size + 1);
    ids.set(p, k);
    refs[k] = { title: t.title || '', artist: t.artist || '', album: t.album || '', duration: Math.round(t.duration || 0), size: t.size || 0, format: syncFormat(t), name: baseName(t.path) };
    return k;
  };
  const obj = (o) => { const r = {}; for (const [p, v] of Object.entries(o || {})) { const k = id(p); if (k && v) r[k] = v; } return r; };
  return {
    api: 1, kind: 'glow-data', platform: 'pc',
    favorites: [...(favs || [])].map(id).filter(Boolean),
    ratings: obj(meta.ratings),
    plays: obj(meta.plays),
    history: (meta.history || []).slice(-3000).map((h) => ({ id: id(h.p), t: Math.floor(h.t) })).filter((h) => h.id),
    playlists: (meta.playlists || []).map((p) => ({ name: p.name, tracks: (p.tracks || []).map(id).filter(Boolean) })),
    tracks: refs,
  };
}

/** Какие треки документа есть здесь: Map(id документа → свой трек). Правила — как у mergeLibraries. */
export function matchDataDoc(doc, localTracks) {
  const refs = Object.entries((doc && doc.tracks) || {}).map(([id, r]) => ({ ...r, id }));
  const out = new Map();
  for (const it of mergeLibraries(refs, localTracks || [])) if (it.pc && it.phone) out.set(String(it.pc.id), it.phone);
  return out;
}

/**
 * Слить документ телефона в данные ПК. Ничего не удаляется: избранное и плейлисты дополняются,
 * оценки и счётчики — большее из двух, история — без повторов. Только для треков, что есть на обоих.
 */
export function applyDataDoc(doc, tracks, meta, favs) {
  const m = matchDataDoc(doc, tracks);
  const P = (id) => { const t = m.get(String(id)); return t ? t.path : null; };
  const n = { matched: m.size, favorites: 0, ratings: 0, history: 0, playlists: 0, newPlaylists: 0 };
  for (const id of doc.favorites || []) { const p = P(id); if (p && !favs.has(p)) { favs.add(p); n.favorites++; } }
  meta.ratings = meta.ratings || {};
  meta.plays = meta.plays || {};
  for (const [id, v] of Object.entries(doc.ratings || {})) { const p = P(id); if (p && +v > (meta.ratings[p] || 0)) { meta.ratings[p] = Math.min(5, +v); n.ratings++; } }
  for (const [id, v] of Object.entries(doc.plays || {})) { const p = P(id); if (p && +v > (meta.plays[p] || 0)) meta.plays[p] = +v; }
  meta.history = meta.history || [];
  const have = new Set(meta.history.map((h) => `${h.p}|${Math.floor(h.t)}`));
  for (const h of doc.history || []) {
    const p = P(h.id);
    const t = Math.floor(+h.t || 0);
    if (!p || !t || have.has(`${p}|${t}`)) continue;
    have.add(`${p}|${t}`);
    meta.history.push({ p, t });
    n.history++;
  }
  meta.history.sort((a, b) => a.t - b.t);
  if (meta.history.length > 5000) meta.history.splice(0, meta.history.length - 5000);
  meta.playlists = meta.playlists || [];
  for (const pl of doc.playlists || []) {
    const name = String(pl.name || '').trim();
    if (!name) continue;
    const paths = (pl.tracks || []).map(P).filter(Boolean);
    if (!paths.length) continue;
    let mine = meta.playlists.find((x) => String(x.name).trim().toLowerCase() === name.toLowerCase());
    if (!mine) { mine = { id: 'p' + Date.now().toString(36) + n.newPlaylists, name, tracks: [], created: Date.now() }; meta.playlists.push(mine); n.newPlaylists++; }
    const hs = new Set(mine.tracks);
    let added = false;
    for (const p of paths) if (!hs.has(p)) { mine.tracks.push(p); hs.add(p); added = true; }
    if (added) n.playlists++;
  }
  return n;
}

// ================= Игровой режим (1.24): свои глобальные клавиши =================

/** Клавиши по умолчанию — те же, что в desktop.rs (DEFAULT_KEYS). */
export const HOTKEY_DEFAULTS = {
  play: 'Ctrl+Alt+Space', next: 'Ctrl+Alt+ArrowRight', prev: 'Ctrl+Alt+ArrowLeft',
  volup: 'Ctrl+Alt+ArrowUp', voldown: 'Ctrl+Alt+ArrowDown', like: 'Ctrl+Alt+KeyL', show: '', mute: '', voice: '',
};

const MOD_CODES = new Set(['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);
// Клавиши, которые понимает разбор сочетаний в global-hotkey (имена KeyboardEvent.code).
const HOTKEY_CODE = /^(Key[A-Z]|Digit\d|F([1-9]|1\d|2[0-4])|Numpad(\d|Add|Subtract|Multiply|Divide|Decimal|Enter|Equal)|Arrow(Up|Down|Left|Right)|Space|Enter|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Pause|ScrollLock|PrintScreen|Backquote|Backslash|BracketLeft|BracketRight|Comma|Period|Quote|Semicolon|Slash|Equal|Minus)$/;

/**
 * Сочетание из события клавиатуры: "Ctrl+Alt+KeyL". null — нажат только модификатор
 * или клавиша, которую нельзя сделать глобальной. Без модификаторов можно только F1–F24
 * и цифровой блок: иначе клавиша перестанет работать в играх и других программах.
 */
export function comboFromEvent(e) {
  if (!e || !e.code || MOD_CODES.has(e.code) || !HOTKEY_CODE.test(e.code)) return null;
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
  if (!mods.length && !/^(F\d+|Numpad)/.test(e.code)) return null;
  return [...mods, e.code].join('+');
}

const KEY_NAMES = { Space: 'Пробел', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Super: 'Win', Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', PageUp: 'PgUp', PageDown: 'PgDn', Delete: 'Del', Insert: 'Ins' };

/** Подпись для экрана: "Ctrl+Alt+KeyL" → "Ctrl+Alt+L", "Numpad5" → "Num 5". */
export function comboLabel(combo) {
  if (!combo) return '';
  return combo.split('+').map((k) => KEY_NAMES[k]
    || k.replace(/^Key([A-Z])$/, '$1').replace(/^Digit(\d)$/, '$1').replace(/^Numpad(.+)$/, 'Num $1')).join('+');
}

/** Свои клавиши поверх стандартных; "" — действие без клавиши. */
export function hotkeyMap(custom) {
  const out = { ...HOTKEY_DEFAULTS };
  for (const [k, v] of Object.entries(custom || {})) if (k in out && typeof v === 'string') out[k] = v;
  return out;
}

/** Действия, у которых одинаковые клавиши (вторая не зарегистрируется). */
export function hotkeyClashes(map) {
  const seen = new Map();
  const bad = new Set();
  for (const [a, k] of Object.entries(map)) {
    if (!k) continue;
    if (seen.has(k)) { bad.add(a); bad.add(seen.get(k)); } else seen.set(k, a);
  }
  return bad;
}

// ---------- Геймпад (1.25) ----------

/** Сочетания «модификатор + кнопка»: работают везде, в том числе из игры. */
export const PAD_COMBOS = { A: 'play', RB: 'next', LB: 'prev', Up: 'volup', Down: 'voldown', Y: 'like', X: 'mute', B: 'show', Menu: 'menu' };
/** Кнопки в окне Glow (без модификатора). Стрелки, A и B — навигация. */
export const PAD_UI = { X: 'play', Y: 'like', LB: 'prev', RB: 'next', LT: 'voldown', RT: 'volup' };
const PAD_REPEAT_OK = new Set(['volup', 'voldown']);

/**
 * Что делать с нажатием. p = { b, held, front, rep } из Rust (pad.rs).
 * Возвращает { kind: 'combo'|'ui'|'nav'|'menu', act } или null.
 */
export function padAction(p, { mod = 'View', menu = false } = {}) {
  const held = (p.held || '').split(' ');
  if (p.b !== mod && held.includes(mod)) {
    const act = PAD_COMBOS[p.b];
    if (!act || (p.rep && !PAD_REPEAT_OK.has(act))) return null;
    return { kind: 'combo', act };
  }
  if (p.b === mod) return null;
  if (menu && !p.front) return { kind: 'menu', act: p.b };
  if (!p.front) return null;
  const act = PAD_UI[p.b];
  if (act) return p.rep && !PAD_REPEAT_OK.has(act) ? null : { kind: 'ui', act };
  return { kind: 'nav', act: p.b };
}

/**
 * Пространственная навигация: какой прямоугольник ближе всего в направлении dir (Up/Down/Left/Right).
 * from и rects — { x, y, w, h }. Возвращает индекс или -1.
 */
export function spatialPick(from, rects, dir) {
  const fx = from.x + from.w / 2;
  const fy = from.y + from.h / 2;
  const horiz = dir === 'Left' || dir === 'Right';
  const sign = dir === 'Right' || dir === 'Down' ? 1 : -1;
  let best = -1;
  let bestScore = Infinity;
  rects.forEach((r, i) => {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const d = horiz ? (cx - fx) * sign : (cy - fy) * sign;
    if (d <= 1) return;
    // Расстояние по краям: соседняя кнопка вплотную ближе, чем большая карточка с далёким центром.
    const gap = horiz
      ? Math.max(0, sign > 0 ? r.x - (from.x + from.w) : from.x - (r.x + r.w))
      : Math.max(0, sign > 0 ? r.y - (from.y + from.h) : from.y - (r.y + r.h));
    const overlap = horiz
      ? Math.min(r.y + r.h, from.y + from.h) - Math.max(r.y, from.y)
      : Math.min(r.x + r.w, from.x + from.w) - Math.max(r.x, from.x);
    const side = overlap > 0 ? 0 : horiz ? Math.abs(cy - fy) : Math.abs(cx - fx);
    const score = gap + side * 2.5 + (overlap > 0 ? 0 : 40);
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}

// ---------- Видео (1.26): языки дорожек, выбор субтитров ----------

const LANG3 = {
  rus: 'ru', eng: 'en', ukr: 'uk', bel: 'be', kaz: 'kk', ger: 'de', deu: 'de', fre: 'fr', fra: 'fr', spa: 'es', ita: 'it', por: 'pt', pol: 'pl', cze: 'cs', ces: 'cs',
  jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', tur: 'tr', ara: 'ar', hin: 'hi', dut: 'nl', nld: 'nl', swe: 'sv', fin: 'fi', nor: 'no', dan: 'da', hun: 'hu',
  gre: 'el', ell: 'el', heb: 'he', tha: 'th', vie: 'vi', ind: 'id', rum: 'ro', ron: 'ro', bul: 'bg', srp: 'sr', hrv: 'hr', slo: 'sk', slk: 'sk', geo: 'ka', kat: 'ka', arm: 'hy', hye: 'hy', uzb: 'uz', aze: 'az', est: 'et', lav: 'lv', lit: 'lt',
};
/** «rus», «ru-RU», «RU» → «ru». */
export const langKey = (l) => { const x = String(l || '').toLowerCase().split(/[-_]/)[0]; return LANG3[x] || x; };
/** Дорожка по запомненному языку, иначе по умолчанию, иначе первая. */
export function pickAudio(list, lang) {
  if (!list || !list.length) return null;
  const k = langKey(lang);
  return (k && list.find((a) => langKey(a.lang) === k)) || list.find((a) => a.default) || list[0];
}
/** Субтитры: «off» — выключены; язык — первые не «forced» на этом языке; без выбора — помеченные по умолчанию. */
export function pickSub(list, pref) {
  if (!list || !list.length || pref === 'off') return null;
  const k = langKey(pref);
  if (k) return list.find((s) => langKey(s.lang) === k && !s.forced) || list.find((s) => langKey(s.lang) === k) || null;
  return list.find((s) => s.default && !s.forced) || null;
}
/** Субтитр на момент t (cues отсортированы по началу). */
export function cueAt(cues, t) {
  let lo = 0, hi = cues.length - 1, best = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (cues[m].s <= t) { best = m; lo = m + 1; } else hi = m - 1; }
  const out = [];
  for (let i = best; i >= 0 && i > best - 6; i--) if (cues[i].e > t) out.unshift(cues[i].text);
  return out.join('\n');
}

// ---------- Видео 1.27: клип к треку и концерт по главам ----------

const normName = (x) => String(x || '').toLowerCase().replace(/ё/g, 'е')
  .replace(/[([].*?[)\]]/g, ' ')
  .replace(/(^|[^\p{L}\p{N}])(official|video|music|clip|lyrics?|hd|hq|4k|клип|официальный)(?=$|[^\p{L}\p{N}])/gu, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Видео-клип к треку: в названии есть название трека и исполнитель (или только название). */
export function findClip(track, list) {
  if (!track || !list || !list.length) return null;
  const title = normName(track.title), artist = normName(track.artist);
  if (title.length < 2) return null;
  let best = null;
  for (const v of list) {
    const n = normName(v.name);
    if (!` ${n} `.includes(` ${title} `)) continue;
    const score = artist && ` ${n} `.includes(` ${artist} `) ? 2 : n === title ? 1 : 0;
    if (score && (!best || score > best.s)) best = { v, s: score };
  }
  return best ? best.v : null;
}

/** Главы → «видео.cue» рядом с файлом: медиатека покажет концерт альбомом, песни — треками. */
export function setlistCue(item, chapters) {
  const q = (x) => String(x || '').replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim();
  const msf = (t) => {
    const f = Math.max(0, Math.round(t * 75));
    return [Math.floor(f / 4500), Math.floor(f / 75) % 60, f % 75].map((x) => String(x).padStart(2, '0')).join(':');
  };
  const parts = String(item.name).split(/\s+[-–—]\s+/);
  const artist = parts.length > 1 ? parts[0] : item.name;
  const album = parts.length > 1 ? parts.slice(1).join(' - ') : item.name;
  const file = String(item.path).split(/[\\/]/).pop();
  let out = `PERFORMER "${q(artist)}"\r\nTITLE "${q(album)}"\r\nFILE "${q(file)}" WAVE\r\n`;
  chapters.forEach((c, i) => {
    out += `  TRACK ${String(i + 1).padStart(2, '0')} AUDIO\r\n    TITLE "${q(c.title) || `Песня ${i + 1}`}"\r\n    PERFORMER "${q(artist)}"\r\n    INDEX 01 ${msf(i === 0 ? 0 : c.t)}\r\n`;
  });
  return out;
}

// ---------- Видео 1.28: автосубтитры ----------

/** Новые фразы распознавания за [from, to): старые фразы в этом отрезке заменяются. */
export function mergeCues(old, add, from, to) {
  const keep = (old || []).filter((c) => c.s < from - 0.01 || c.s >= to);
  return keep.concat((add || []).filter((c) => c && c.text && c.e > c.s)).sort((a, b) => a.s - b.s);
}

// ================= Темп и тональность, умный микс (1.34) =================

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_INDEX = { C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, FB: 4, 'E#': 5, F: 5, 'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10, B: 11, CB: 11, 'B#': 0 };
// Колесо Camelot: номер для минора (A) и мажора (B) по ноте тоники.
const CAMELOT_MINOR = { 8: 1, 3: 2, 10: 3, 5: 4, 0: 5, 7: 6, 2: 7, 9: 8, 4: 9, 11: 10, 6: 11, 1: 12 };
const CAMELOT_MAJOR = { 11: 1, 6: 2, 1: 3, 8: 4, 3: 5, 10: 6, 5: 7, 0: 8, 7: 9, 2: 10, 9: 11, 4: 12 };

/** Тональность из тега или анализа → «Am», «C#», «Eb»… («8A», «A minor», «Ebmaj», «F#min» тоже понимаем). Пусто — не разобрали. */
export function normKey(s) {
  const v = String(s || '').trim();
  if (!v) return '';
  const cam = v.match(/^0?(\d{1,2})\s*([ABab])$/);
  if (cam) {
    const n = +cam[1];
    if (n < 1 || n > 12) return '';
    const table = /[Aa]/.test(cam[2]) ? CAMELOT_MINOR : CAMELOT_MAJOR;
    const pc = Object.keys(table).find((k) => table[k] === n);
    return NOTE_NAMES[+pc] + (/[Aa]/.test(cam[2]) ? 'm' : '');
  }
  const m = v.replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-Ga-g])\s*([#b]?)\s*(.*)$/);
  if (!m) return '';
  const pc = NOTE_INDEX[(m[1] + m[2]).toUpperCase().replace(/^([A-G])B$/, '$1B')] ?? NOTE_INDEX[m[1].toUpperCase() + (m[2] === 'b' ? 'B' : m[2])];
  if (pc === undefined) return '';
  const rest = m[3].trim().toLowerCase();
  const minor = /^(m|min|minor|moll|-)$/.test(rest) || /^m(?!aj)/.test(rest);
  if (rest && !minor && !/^(maj|major|dur)?$/.test(rest)) return '';
  return NOTE_NAMES[pc] + (minor ? 'm' : '');
}

/** «Am» → «8A»; пусто, если тональность неизвестна. */
export function camelot(key) {
  const k = normKey(key);
  if (!k) return '';
  const minor = k.endsWith('m');
  const pc = NOTE_NAMES.indexOf(minor ? k.slice(0, -1) : k);
  return pc < 0 ? '' : `${(minor ? CAMELOT_MINOR : CAMELOT_MAJOR)[pc]}${minor ? 'A' : 'B'}`;
}

/** Насколько тональности сочетаются при сведении (0…1): та же, соседние по кругу, параллельная. */
export function keyCompat(a, b) {
  const x = camelot(a), y = camelot(b);
  if (!x || !y) return 0.4;
  const nx = parseInt(x, 10), ny = parseInt(y, 10);
  const d = Math.min((nx - ny + 12) % 12, (ny - nx + 12) % 12);
  const same = x.slice(-1) === y.slice(-1);
  if (d === 0) return same ? 1 : 0.85;
  if (d === 1 && same) return 0.85;
  if (d === 2 && same) return 0.45;
  if (d === 1) return 0.35;
  return 0.1;
}

/** Насколько темпы близки (0…1), с учётом половинного и двойного темпа. */
export function tempoCompat(a, b) {
  if (!(a > 0) || !(b > 0)) return 0.4;
  const d = Math.min(Math.abs(Math.log(a / b)), Math.abs(Math.log((2 * a) / b)), Math.abs(Math.log(a / (2 * b))));
  return Math.exp(-((d / 0.06) ** 2));
}

/** Оценка перехода от трека a к b: {b: bpm, k: key} — темп важнее. */
export const mixScore = (a, b) => 0.55 * tempoCompat(a && a.b, b && b.b) + 0.45 * keyCompat(a && a.k, b && b.k);

/**
 * Умный микс: порядок путей, где каждый следующий трек ближе всего к предыдущему по темпу и
 * тональности. Чтобы порядок не был одинаковым, берём случайный из трёх лучших.
 * Первые `limit` подбираются так, остальные идут после в случайном порядке.
 */
export function smartOrder(start, paths, info, rand = Math.random, limit = 300) {
  const left = paths.slice();
  const out = [];
  let cur = info(start);
  while (left.length && out.length < limit) {
    const best = [];
    for (let i = 0; i < left.length; i++) {
      const s = mixScore(cur, info(left[i])) + rand() * 0.02;
      if (best.length < 3 || s > best[best.length - 1].s) {
        best.push({ i, s });
        best.sort((x, y) => y.s - x.s);
        if (best.length > 3) best.pop();
      }
    }
    const pick = best[Math.floor(rand() * best.length)];
    const p = left.splice(pick.i, 1)[0];
    out.push(p);
    cur = info(p);
  }
  for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  return out.concat(left);
}

// ================= Открытия (1.34) =================

/** Генератор случайных чисел от числа: один и тот же день — одни и те же открытия. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * «Открытия»: треки медиатеки, которые давно не играли или не играли никогда.
 * Ответ — [{ path, why: 'never' | 'artist' | 'forgot', days }]. Не больше 2 треков исполнителя
 * и 1 с альбома, свежие (меньше `fresh` дней) и недавно слушанные не попадают.
 */
export function discoverPicks(tracks, { plays = {}, last = {}, ratings = {}, favs = new Set() } = {}, { seed = 1, n = 30, now = Date.now() / 1000, gap = 60, fresh = 7 } = {}) {
  const rand = seeded(seed);
  // Любимые исполнители: сумма прослушиваний, оценок и избранного.
  const love = new Map();
  for (const t of tracks) {
    const a = firstArtist(t.artist);
    if (!a) continue;
    const v = (plays[t.path] || 0) + (ratings[t.path] || 0) * 2 + (favs.has(t.path) ? 4 : 0);
    if (v) love.set(a, (love.get(a) || 0) + v);
  }
  const top = Math.max(1, ...love.values());
  const pool = [];
  for (const t of tracks) {
    if (t.missing || t.ym || String(t.path).startsWith('ym:')) continue;
    const p = plays[t.path] || 0;
    const seen = last[t.path] || 0;
    const days = seen ? (now - seen) / 86400 : Infinity;
    if (days < gap) continue;
    if (!p && t.added && (now - t.added) / 86400 < fresh) continue;
    const aff = (love.get(firstArtist(t.artist)) || 0) / top;
    let w, why;
    if (!p) { why = aff > 0.15 ? 'artist' : 'never'; w = 1 + aff * 2; }
    else { why = 'forgot'; w = 0.7 + (ratings[t.path] || 0) / 4 + (favs.has(t.path) ? 0.6 : 0) + aff; }
    pool.push({ t, w, why, days: Number.isFinite(days) ? Math.round(days) : 0 });
  }
  const out = [];
  const perArtist = new Map(), perAlbum = new Set();
  let total = pool.reduce((s, x) => s + x.w, 0);
  while (out.length < n && pool.length) {
    let r = rand() * total, k = 0;
    for (; k < pool.length - 1; k++) { r -= pool[k].w; if (r <= 0) break; }
    const x = pool.splice(k, 1)[0];
    total -= x.w;
    const a = firstArtist(x.t.artist) || '?';
    const al = `${a}\u0001${fold(x.t.album)}`;
    if ((perArtist.get(a) || 0) >= 2 || (x.t.album && perAlbum.has(al))) continue;
    perArtist.set(a, (perArtist.get(a) || 0) + 1);
    if (x.t.album) perAlbum.add(al);
    out.push({ path: x.t.path, why: x.why, days: x.days });
  }
  return out;
}

// ================= Общая очередь (1.35) =================

/** Порядок общей очереди: больше голосов — раньше, при равенстве — кто раньше добавлен. */
export const partySort = (items) => items.slice().sort((a, b) => b.votes.length - a.votes.length || a.at - b.at);

/**
 * Действие гостя: добавить трек, проголосовать, снять голос, убрать свой трек.
 * items — [{ path, by, name, votes: [гость], at }]. limit — сколько треков одного гостя ждут сразу.
 * Возвращает { items, error?, voted? }; исходный список не меняется.
 */
export function partyOp(items, { op, path, guest, name = '', at = 0 }, limit = 3) {
  const i = items.findIndex((x) => x.path === path);
  const it = items[i];
  const put = (votes) => partySort(items.map((x) => (x === it ? { ...x, votes } : x)));
  if (op === 'add' && !it) {
    if (items.filter((x) => x.by === guest).length >= limit) return { items, error: 'limit' };
    return { items: partySort([...items, { path, by: guest, name, votes: [guest], at }]) };
  }
  if (!it) return { items, error: 'gone' };
  if (op === 'add' || op === 'vote') return it.votes.includes(guest) ? { items, voted: true } : { items: put([...it.votes, guest]), voted: true };
  if (op === 'unvote') return { items: put(it.votes.filter((g) => g !== guest)) };
  if (op === 'remove') return it.by === guest ? { items: items.filter((x) => x !== it) } : { items, error: 'foreign' };
  return { items, error: 'op' };
}

/** Очередь плеера, где сразу после текущего трека идут треки гостей в их порядке. */
export function partyQueue(queue, qi, items) {
  const paths = items.map((x) => x.path);
  const own = new Set(paths);
  return [...queue.slice(0, qi + 1), ...paths, ...queue.slice(qi + 1).filter((p) => !own.has(p))];
}

// ================= Защита слуха (1.35) =================

/** Норма ВОЗ/МСЭ H.870 для взрослых: 80 дБА 40 часов в неделю, в Па²·ч: 0,04 Па² × 40 = 1,6 (0 дБ — 20 мкПа). */
export const HEAR_WEEK = 40 * Math.pow(10, 80 / 10) * 4e-10;

/** Уровень у уха, дБА: средний квадрат сигнала, громкость Windows (дБ) и предел наушников (дБ при полной шкале). */
export const hearLevel = (ms, sysDb, maxDb) => (ms > 0 ? 10 * Math.log10(ms) + (sysDb || 0) + maxDb : 0);

/** Доза в Па²·ч за secs секунд на уровне db. Тише 60 дБА слуху не вредит — не считаем. */
export const hearDose = (db, secs) => (db < 60 ? 0 : 4e-10 * Math.pow(10, db / 10) * (secs / 3600));

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Добавить дозу к дню. days — { 'ГГГГ-ММ-ДД': { e: доза, s: секунды } }, хранятся последние 60 дней. */
export function hearAdd(days, now, e, s) {
  const k = dayKey(now), d = days[k] || { e: 0, s: 0 };
  const out = { ...days, [k]: { e: d.e + e, s: d.s + s } };
  for (const x of Object.keys(out).sort().slice(0, -60)) delete out[x];
  return out;
}

/** Итог за последние 7 дней: { pct, secs, db, days: [{ key, date, pct, secs }] }, старый день — первый. */
export function hearWeek(days, now) {
  const list = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const d = days[dayKey(date)] || { e: 0, s: 0 };
    list.push({ key: dayKey(date), date, e: d.e, pct: d.e / HEAR_WEEK * 100, secs: d.s });
  }
  const e = list.reduce((a, d) => a + d.e, 0), secs = list.reduce((a, d) => a + d.secs, 0);
  return { pct: e / HEAR_WEEK * 100, secs, db: e > 0 && secs > 0 ? 10 * Math.log10(e / (secs / 3600) / 4e-10) : 0, days: list };
}

/** Сколько часов в неделю безопасно на уровне db. */
export const hearHours = (db) => HEAR_WEEK / (4e-10 * Math.pow(10, db / 10));

/** Громкость Glow (0…1, усиление = v²), при которой уровень упадёт с db до want. Громче не делаем. */
export const hearLimit = (v, db, want) => (db > want ? v * Math.pow(10, (want - db) / 40) : v);

// ---------- 1.36: стена обложек, кинотекст, погода ----------

/** Какой альбом стоит в клетке (i, j) бесконечного полотна cols×rows. Соседние повторы сдвинуты. */
export function wallIndex(i, j, cols, rows, n) {
  const m = (a, b) => ((a % b) + b) % b;
  const block = Math.floor(i / cols);
  const row = m(j + block * Math.floor(rows / 2 + 1), rows);
  // Последний ряд обычно неполный: пустые клетки занимает начало списка.
  return (row * cols + m(i, cols)) % n;
}

/**
 * Разбить слова на ряды для крупной строки. widths — ширины слов при кегле 1, space — пробела.
 * just: каждый ряд растягивается на всю ширину своим кеглем; иначе кегль общий.
 * Возвращает { rows: [[i…]…], sizes: [кегль ряда…] } — самый крупный вариант, который влезает в W×H.
 */
export function composeRows(widths, space, W, H, { just = false, lead = 1.08, maxRows = 5, maxSize = Infinity } = {}) {
  const n = widths.length;
  if (!n) return { rows: [], sizes: [] };
  let best = null;
  for (let r = 1; r <= Math.min(maxRows, n); r++) {
    // Самый широкий ряд должен быть как можно уже: линейная разбивка динамикой.
    const w = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += widths[i]; return s + space * (b - a - 1); };
    const dp = Array.from({ length: r + 1 }, () => new Array(n + 1).fill(Infinity));
    const cut = Array.from({ length: r + 1 }, () => new Array(n + 1).fill(0));
    dp[0][0] = 0;
    for (let k = 1; k <= r; k++) for (let e = k; e <= n; e++) for (let a = k - 1; a < e; a++) {
      const v = Math.max(dp[k - 1][a], w(a, e));
      if (v < dp[k][e]) { dp[k][e] = v; cut[k][e] = a; }
    }
    const rows = [];
    for (let k = r, e = n; k > 0; k--) { const a = cut[k][e]; rows.unshift(Array.from({ length: e - a }, (_, i) => a + i)); e = a; }
    const ww = rows.map((x) => w(x[0], x[x.length - 1] + 1));
    let sizes;
    if (just) {
      const base = W / Math.max(...ww);
      sizes = ww.map((x) => Math.min(W / x, base * 2.4, maxSize));
      const h = sizes.reduce((a, b) => a + b * lead, 0);
      if (h > H) sizes = sizes.map((x) => (x * H) / h);
    } else sizes = ww.map(() => Math.min(W / Math.max(...ww), H / (r * lead), maxSize));
    const score = sizes.reduce((a, s, i) => a + s * ww[i] * s, 0);
    if (!best || score > best.score * 1.02) best = { rows, sizes, score };
  }
  return { rows: best.rows, sizes: best.sizes };
}

/** Код погоды WMO → что рисовать. null — ясно или облачно. */
export function weatherKind(code) {
  if (code === 45 || code === 48) return { kind: 'fog', power: 1 };
  if (code >= 95) return { kind: 'storm', power: 1.2 };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: 'snow', power: { 71: 0.6, 73: 1, 75: 1.5, 77: 0.6, 85: 0.9, 86: 1.5 }[code] || 1 };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { kind: 'rain', power: { 51: 0.4, 53: 0.5, 55: 0.7, 56: 0.5, 57: 0.7, 61: 0.7, 63: 1, 65: 1.5, 66: 0.7, 67: 1.3, 80: 0.8, 81: 1.1, 82: 1.6 }[code] || 1 };
  return null;
}

/** Время года для месяца 0…11; в южном полушарии — наоборот. */
export function seasonKind(month, lat = 50) {
  const m = lat < 0 ? (month + 6) % 12 : month;
  return m === 11 || m < 2 ? 'snow' : m < 5 ? 'petals' : m < 8 ? 'summer' : 'leaves';
}

/** Новогодние дни: с 20 декабря по 14 января. */
export function newYearSeason(d) {
  const m = d.getMonth(), n = d.getDate();
  return (m === 11 && n >= 20) || (m === 0 && n <= 14);
}
/** Год, с которым пора поздравить (1–7 января), иначе 0. */
export const newYearOf = (d) => (d.getMonth() === 0 && d.getDate() <= 7 ? d.getFullYear() : 0);

/**
 * Свет от прямоугольника src на прямоугольник el: куда он падает и насколько сильно.
 * x, y — направление от источника (−1…1), k — сила 0…1, u, v — ближайшая точка на обложке (0…1).
 */
export function lightOn(src, el, reach) {
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2;
  const nx = Math.max(src.x, Math.min(src.x + src.w, cx)), ny = Math.max(src.y, Math.min(src.y + src.h, cy));
  const ex = Math.max(el.x, Math.min(el.x + el.w, nx)), ey = Math.max(el.y, Math.min(el.y + el.h, ny));
  const gap = Math.hypot(ex - nx, ey - ny);
  const dx = cx - (src.x + src.w / 2), dy = cy - (src.y + src.h / 2), d = Math.hypot(dx, dy) || 1;
  const fall = Math.max(0, 1 - gap / reach);
  return { x: dx / d, y: dy / d, k: fall * fall / (1 + (gap / reach) * 1.5), u: (nx - src.x) / (src.w || 1), v: (ny - src.y) / (src.h || 1) };
}

/** Порядок точек обложки по яркости и оттенку: частицы летят туда, где похожий цвет. px — RGBA n×n. */
export function lumaOrder(px, n) {
  const key = new Float32Array(n * n), idx = new Uint32Array(n * n);
  for (let i = 0; i < idx.length; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    key[i] = 0.3 * r + 0.59 * g + 0.11 * b + (r - b) * 0.18 + ((i * 7919) % 97) * 0.12;
    idx[i] = i;
  }
  return idx.sort((a, b) => key[a] - key[b]);
}

/** Смещение луча под фаской: t — 0 у самого края … 1 там, где стекло плоское. */
export function bend(t, n = 1.5) {
  const y = (x) => Math.pow(1 - Math.pow(1 - x, 4), 0.25), e = 0.002;
  const a = Math.min(1 - e, Math.max(e, t));
  const slope = (y(a + e) - y(a - e)) / (2 * e), i = Math.atan(slope), r = Math.asin(Math.sin(i) / n);
  return Math.tan(i - r) * (y(a) + 0.35);
}

// ================= Быстрый поиск Ctrl+K (1.38) =================

const LAT = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`", RUS = 'йцукенгшщзхъфывапролджэячсмитьбюё';

/** Та же строка, набранная в другой раскладке: «yfcnhjqrb» → «настройки», «сдуфт» → «clean». */
export function swapLayout(s) {
  const src = String(s || '').toLowerCase();
  const ru = /[а-яё]/.test(src);
  const [a, b] = ru ? [RUS, LAT] : [LAT, RUS];
  return [...src].map((c) => { const i = a.indexOf(c); return i < 0 ? c : b[i]; }).join('');
}

/**
 * Насколько строка подходит запросу: 0 — не подходит. Каждое слово запроса должно найтись
 * в названии или в дополнительном тексте (исполнитель, пояснение); название важнее.
 */
export function findScore(words, title, extra = '') {
  if (!words.length) return 0;
  let sum = 0;
  for (const w of words) {
    const at = (s) => {
      const i = s.indexOf(w);
      if (i < 0) return 0;
      if (i === 0) return s.length === w.length ? 1.3 : 1;
      if (!/[\p{L}\p{N}]/u.test(s[i - 1]) || s.includes(' ' + w)) return 0.8;
      return w.length > 2 ? 0.4 : 0.15;
    };
    const k = Math.max(at(title), at(extra) * 0.5);
    if (!k) return 0;
    sum += k;
  }
  // Запрос подряд, как набран, и короткие названия — выше.
  const whole = words.join(' ');
  return sum / words.length + (words.length > 1 && title.includes(whole) ? 0.4 : 0) + 0.15 * Math.min(1, whole.length / Math.max(1, title.length));
}

/** Куски строки, где нашлись слова запроса: [[начало, конец], …] без наложений. */
export function findMarks(words, title) {
  const r = [];
  for (const w of words) { const i = title.indexOf(w); if (i >= 0 && w) r.push([i, i + w.length]); }
  r.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const x of r) { const l = out[out.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else out.push(x); }
  return out;
}

/** Другие слова, по которым ищут действие или раздел (на экране не показываются). */
export const FIND_WORDS = {
  voice: 'голос микрофон команда voice microphone command',
  radio: 'ведущий диджей эфир host radio dj',
  tidy: 'распознать shazam узнать качество fake flac битые переименовать организовать organize rename identify',
  'dk-main': 'рабочее место обычное workspace default',
  'dk-listen': 'рабочее место слушать workspace listen',
  'dk-sort': 'рабочее место порядок разобрать workspace sort organize',
  'dk-game': 'рабочее место игра workspace game',
  tabnew: 'вкладка tab new',
  tabback: 'вкладка закрытая tab reopen',
  pane: 'два окна разделить рядом панель split pane two',
  'do-work': 'режим работа учёба фокус work focus study',
  'do-game': 'режим игра game gaming',
  'do-party': 'режим вечеринка тусовка танцы party dance',
  'do-sleep': 'режим сон ночь спать sleep night',
  play: 'стоп play pause stop',
  next: 'дальше вперёд next skip',
  prev: 'назад back previous',
  fav: 'лайк нравится like favorite',
  shuffle: 'случайно shuffle random',
  repeat: 'repeat loop',
  all: 'случайный трек shuffle all random',
  mute: 'без звука тишина mute',
  kar: 'голос вокал минус минусовка karaoke vocal instrumental',
  solo: 'акапелла вокал acapella vocals',
  kino: 'текст песни lyrics',
  milk: 'milkdrop милкдроп визуал сцены эквалайзер visualizer',
  clip: 'видео рилс тикток шортс сторис запись reels tiktok shorts video record',
  inst: 'светомузыка прожектор барабаны бас вокал lights instruments drums',
  dj: 'сведение микс кроссфейд бит dj mix beatmatch',
  lyrics: 'слова lyrics',
  now: 'плеер обложка now playing',
  queue: 'список queue',
  eq: 'бас звук наушники autoeq equalizer bass',
  s30: 'sleep timer',
  eot: 'sleep timer',
  s0: 'sleep timer off',
  mini: 'маленькое окно mini',
  nav: 'панель sidebar',
  scan: 'обновить папки rescan',
  folder: 'add folder',
  reveal: 'проводник explorer',
  update: 'версия update',
  tour: 'помощь help tour',
  w3d: 'комната сцена проигрыватель машина концерт 3д room turntable scene lite',
  caps: 'сюрприз спрятать трек time capsule',
  pic: 'фото картинка обои палитра тема photo image wallpaper theme style from picture',
  fine: 'простые тонкие расширенные настройки simple advanced settings',
  mode: 'слабый компьютер память эффекты графика performance memory effects mode',
  settings: 'настройки settings',
  style: 'стиль style тема',
  playlist: 'плейлист playlist',
  smart: 'подборка smart',
};

// ---------- Карта трека (1.39): режиссёр, диджей, почерк ----------

const smooth = (x) => { const v = Math.max(0, Math.min(1, x)); return v * v * (3 - 2 * v); };

/** Громкость места `t` по карте, 0…1. */
export function mapLevel(m, t) {
  const en = m && m.en;
  if (!en || !en.length) return 0.7;
  const x = Math.max(0, Math.min(en.length - 1, t * 2 - 0.5)), i = Math.floor(x), f = x - i;
  return (en[i] * (1 - f) + en[Math.min(en.length - 1, i + 1)] * f) / 255;
}

/**
 * Режиссёр: что происходит в песне в момент `t`.
 * hush — затишье перед дропом 0…1, boom — удар после него, build — насколько набралось нарастание,
 * k — часть песни, en — её громкость, drop — номер дропа, который только что случился (-1 — нет).
 */
export function directorAt(m, t) {
  const o = { k: 'verse', en: 0.8, hush: 0, boom: 0, build: 0, since: 99, p: 0, drop: -1, next: Infinity };
  if (!m) return o;
  const s = (m.sections || []).find((x) => t >= x.s && t < x.e);
  if (s) {
    o.k = s.k; o.en = s.en;
    if (s.k === 'build') o.build = Math.min(1, (t - s.s) / Math.max(1, s.e - s.s));
  }
  // Затишье — четыре доли перед дропом, но не дольше 2,6 с.
  const w = Math.max(1.2, Math.min(2.6, m.bpm > 0 ? 240 / m.bpm : 2));
  (m.drops || []).forEach((d, i) => {
    if (!(d.p >= 0.22)) return;
    const left = d.t - t;
    if (left > 0) {
      o.next = Math.min(o.next, left);
      if (left < w) { o.hush = smooth((w - left) / (w * 0.65)) * (0.55 + 0.45 * d.p); o.p = d.p; }
    } else if (-left < 4 && -left < o.since) {
      o.since = -left; o.drop = i; o.p = d.p;
      o.boom = Math.exp(left * 1.5) * (0.5 + 0.5 * d.p);
    }
  });
  return o;
}

/** Доли около `i`: средний период, с. */
function period(b, i, n) {
  const a = Math.max(0, Math.min(i, b.length - 9)), e = Math.min(b.length - 1, a + n);
  return e > a ? (b[e] - b[a]) / (e - a) : 0;
}

/**
 * Диджей: как свести трек `a` с треком `b`. Возвращает план для ядра (время в секундах) или null —
 * тогда обычный кроссфейд. bars — длина сведения в тактах, end — где кончается звук `a`.
 *
 * Уходящий трек отдаёт место в начале концовки или последней фразы, новый входит так, чтобы его
 * первая полная часть началась ровно в момент смены.
 */
export function djPlan(a, b, { now = 0, bars = 8, end = 0, stretch = 0.08 } = {}) {
  if (!a || !b || !(a.beats || []).length || !(b.beats || []).length) return null;
  if (!(a.steady >= 0.3) || !(b.steady >= 0.3) || a.dur < 45 || b.dur < 45) return null;
  const A = a.beats, B = b.beats;
  // Где трек `a` на самом деле кончается: дальше только затухание.
  let stop = Math.min(a.dur, end > 0 ? end : a.dur);
  for (let i = (a.en || []).length - 1; i >= 0; i--) if (a.en[i] >= 70) { stop = Math.min(stop, (i + 1) / 2); break; }
  const down = (arr, bar) => arr.map((_, i) => i).filter((i) => i % 4 === (bar || 0) % 4);
  const da = down(A, a.bar), db = down(B, b.bar);
  if (da.length < 12 || db.length < 12) return null;
  const pa = period(A, da[da.length - 6], 24), pb = period(B, db[0], 32);
  if (!pa || !pb) return null;
  // Половинный и двойной темп — тоже в такт.
  const r = [pb / pa, (2 * pb) / pa, pb / (2 * pa)].reduce((x, y) => (Math.abs(Math.log(y)) < Math.abs(Math.log(x)) ? y : x));
  const bpm = (m, p) => Math.round(60 / p) || Math.round(m.bpm);
  const info = { bpmA: bpm(a, pa), bpmB: bpm(b, pb) };
  // Граница, у которой удобно уйти: концовка или начало последней фразы.
  const secs = a.sections || [], last = secs[secs.length - 1];
  const out = last && last.k === 'outro' ? last.s : 0;
  const near = (arr, list, t) => list.reduce((x, i) => (Math.abs(arr[i] - t) < Math.abs(arr[x] - t) ? i : x), list[0]);
  // Первая полная часть нового трека.
  const main = (b.sections || []).find((s) => s.s > 0 && s.en >= 0.6 && s.k !== 'build' && s.k !== 'intro');
  const first = main && main.s < 50 ? near(B, db, main.s) : db[0];

  if (Math.abs(r - 1) > stretch) {
    // Темпы далеки: такт — уход в эхо, следующий — уже новый трек.
    const bar = 4 * pa, cand = da.filter((i) => A[i] > now + 6 && A[i] + bar <= stop + 0.2 && A[i] > a.dur * 0.5);
    if (!cand.length) return null;
    const want = out && stop - out < 40 ? out - bar : stop - bar;
    const i = near(A, cand, want);
    return { ...info, kind: 'echo', echo: true, bars: 1, at: A[i], len: 2 * bar, swap: bar, beat: pa, from: B[B[first] <= 16 ? first : db[0]], ratio: 1, hold: 0, ramp: 0 };
  }
  for (const n of [...new Set([bars, bars / 2, 4])].filter((x) => x >= 4 && x <= bars)) {
    const len = n * 4 * pa;
    if (len > a.dur * 0.3) continue;
    const half = n / 2;
    // Фразы — по 4 такта от последней границы частей.
    const edge = near(A, da, out || (last ? last.s : 0));
    const at = da.filter((i) => ((i - edge) / 4 + half) % 4 === 0 && A[i] > now + 6 && A[i] + len <= stop + 0.3 && A[i] > a.dur * 0.5);
    if (!at.length) continue;
    // Уходим у концовки, если до конца не больше 40 с; иначе — в последней возможной фразе.
    const want = out && stop - out < 40 ? out - len / 2 : stop - len;
    const i = near(A, at, want);
    const k = first - half * 4;
    const from = B[k >= db[0] && B[k] <= 32 ? k : db[0]];
    const ratio = Math.abs(r - 1) * len < 0.004 ? 1 : r;
    return { ...info, kind: 'blend', echo: false, bars: n, at: A[i], len, swap: len / 2, beat: pa, from, ratio, hold: from + len * ratio, ramp: ratio === 1 ? 0 : 16 * pa };
  }
  return null;
}

/** Буквы подписи: ход пера в своей клетке, x вправо, y вверх от строки. */
const PEN = {
  caps: [
    [[-0.1, 0.75], [0.35, 1.25], [1.15, 1.5], [0.95, 0.75], [0.45, -0.05], [-0.1, -0.15], [-0.15, 0.2], [0.5, 0.35], [1.2, 0.05]],
    [[0.1, 1.05], [-0.15, 1.3], [0.1, 1.55], [0.35, 1], [0.1, 0], [0.05, 0.1], [0.75, 1.5], [0.8, 0.9], [0.7, 0.02], [1.25, 0.08]],
    [[1, 1.2], [0.75, 1.5], [0.3, 1.25], [0.6, 0.8], [0.9, 0.45], [0.55, 0], [-0.1, 0.1], [-0.05, 0.35], [1.25, 0.1]],
    [[0.2, 0.9], [0.05, 1.35], [0.8, 1.55], [1.3, 1], [0.95, 0.15], [0.15, -0.1], [-0.2, 0.55], [0.35, 1.05], [0.75, 0.4], [1.35, 0.06]],
  ],
  tall: [[0.45, 0.5], [0.72, 1.02], [0.42, 1.08], [0.32, 0.5], [0.45, 0.02], [0.9, 0.08]],
  deep: [[0.5, 0.48], [0.2, 0.4], [0.25, 0.06], [0.58, 0.45], [0.55, -0.45], [0.25, -0.82], [0.1, -0.5], [0.95, 0.1]],
  loop: [[0.55, 0.28], [0.6, 0.52], [0.32, 0.5], [0.25, 0.18], [0.5, 0], [0.95, 0.1]],
  hump: [[0.14, 0.46], [0.2, 0.03], [0.44, 0.48], [0.58, 0.42], [0.62, 0.04], [1, 0.1]],
  wave: [[0.35, 0.42], [0.45, 0.08], [0.7, 0.1], [1, 0.16]],
};

/**
 * Подпись песни (1.40) для карточки: размашистый автограф, где каждая буква — кусок песни. Громкий бас даёт
 * петли вниз, вокал — высокие петли, ровная середина — округлые буквы, тихое место — просто волна. Рисуется
 * одним движением вместе с росчерком под строкой. Возвращает контур в поле w × h или null.
 */
export function signPath(p, w, h) {
  if (!p || p.length < 600 || !(w > 4)) return null;
  const N = 7, seg = (b, i) => { let s = 0; const a = Math.floor((i * 200) / N), z = Math.floor(((i + 1) * 200) / N); for (let k = a; k < z; k++) s += p[b * 200 + k]; return s / (z - a) / 255; };
  // Полосы сравниваем с самой песней: и ровный трек должен получить разные буквы.
  const band = [0, 1, 2].map((b) => { const v = Array.from({ length: N }, (_, i) => seg(b, i)), lo = Math.min(...v), hi = Math.max(...v); return v.map((x) => (hi - lo < 0.01 ? 0.5 : (x - lo) / (hi - lo))); });
  let seed = 7;
  for (let i = 0; i < 600; i += 7) seed = (Math.imul(seed, 31) + p[i]) >>> 0;
  const rnd = (i) => { const x = Math.sin((seed % 9973) * 0.13 + i * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const key = [], put = (list, x, wide, high) => { for (const [a, b] of list) key.push([x + a * wide, b * high]); };
  const slant = 0.28 + rnd(2) * 0.22, tight = 0.86 + rnd(3) * 0.3;
  put(PEN.caps[seed % 4], 0, 0.95, 1);
  let x = 1.05, prev = '';
  for (let i = 1; i < N; i++) {
    const lo = band[0][i], md = band[1][i], hi = band[2][i], calm = lo + md + hi;
    let kind = calm < 0.7 ? 'wave' : md + rnd(i) * 0.5 > 1.02 ? 'tall' : lo + rnd(i + 9) * 0.4 > 1.02 ? 'deep' : hi > 0.5 ? 'loop' : 'hump';
    if (kind === prev && kind !== 'loop') kind = kind === 'hump' ? 'loop' : 'hump';
    prev = kind;
    // К концу буквы торопятся: ниже и шире.
    const run = i / N, wide = (kind === 'wave' ? 0.85 : 0.52 + 0.2 * md) * tight * (1 + run * 0.35);
    put(PEN[kind], x, wide, (kind === 'tall' ? 1.12 : 0.95) * (1 - run * 0.38));
    x += wide;
  }
  // Росчерк тем же движением: хвост вверх, петля назад под всю строку и резкий уход вправо.
  const f1 = 0.5 + rnd(5) * 0.35, back = 0.05 + rnd(6) * 0.3;
  key.push([x + 0.35, 0.34], [x + 0.62, f1], [x + 0.35, f1 * 0.62], [x - 0.7, -0.38], [x * 0.5, -0.62], [x * back, -0.72], [x * back + 0.12, -0.92], [x * 0.55, -0.84], [x + 0.75, -0.42]);
  // Плавная кривая через все точки.
  const pts = [], at = (i) => key[Math.max(0, Math.min(key.length - 1, i))];
  for (let i = 0; i + 1 < key.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 14; k++) {
      const t = k / 14, q = (m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t * t * t);
      const y = q(1);
      pts.push([q(0) + y * slant, -y]);
    }
  }
  const box = (m) => { let lo = 1e9, hi = -1e9; for (const q of pts) { lo = Math.min(lo, q[m]); hi = Math.max(hi, q[m]); } return [lo, hi]; };
  const [x0, x1] = box(0), [y0, y1] = box(1), pad = h * 0.03, k = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0));
  const ox = (w - (x1 - x0) * k) / 2, oy = (h - (y1 - y0) * k) / 2;
  for (const q of pts) { q[0] = ox + (q[0] - x0) * k; q[1] = oy + (q[1] - y0) * k; }
  // Нажим: вниз — жирно, вверх — волосок; начало и конец сходят на остриё.
  const M = pts.length - 1, T = pts.map((q, i) => { const a = pts[Math.max(0, i - 1)], c = pts[Math.min(M, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1; return k * (0.016 + 0.034 * Math.max(0, dy / l) + 0.014 * Math.max(0, dx / l)); });
  for (let r = 0; r < 4; r++) for (let i = 1; i < M; i++) T[i] = (T[i - 1] + T[i] * 2 + T[i + 1]) / 4;
  const end = (i) => Math.min(1, 0.25 + i / 14, 0.04 + (M - i) / 34), f = (v) => v.toFixed(1), L = [], R = [];
  pts.forEach((q, i) => {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(M, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1, t = T[i] * end(i);
    L.push(`${f(q[0] - (dy / l) * t)} ${f(q[1] + (dx / l) * t)}`); R.push(`${f(q[0] + (dy / l) * t)} ${f(q[1] - (dx / l) * t)}`);
  });
  // Кусками: петли пересекают сами себя, и в одном контуре заливка бы вычиталась.
  const out = [];
  for (let i = 0; i < M; i += 5) { const e = Math.min(M, i + 6); out.push(`M${L.slice(i, e + 1).join('L')}L${R.slice(i, e + 1).reverse().join('L')}Z`); }
  return out.join('');
}

/**
 * Почерк трека: непрерывная рукописная строка из его звука. `p` — 600 чисел 0…255 (низ, середина,
 * верх по 200). Каждая «буква» — петля: середина спектра задаёт её рост, бас — ширину и нажим пера,
 * много верхов — вместо петли острый зубец. Тихие места — тонкая черта между словами. Наклон, шаг и
 * чередование высоких букв у каждого трека свои. Возвращает контур SVG (заливка).
 */
export function printPath(p, w, h, { pitch = 0, fine = 14 } = {}) {
  if (!p || p.length < 600 || !(w > 4)) return '';
  const n = 200, at = (b, x) => {
    const v = Math.max(0, Math.min(n - 1.001, x * n)), i = Math.floor(v), f = v - i;
    return (p[b * n + i] * (1 - f) + p[b * n + i + 1] * f) / 255;
  };
  let seed = 7;
  for (let i = 0; i < 600; i += 7) seed = (Math.imul(seed, 31) + p[i]) >>> 0;
  const rnd = (i) => { const x = Math.sin((seed % 9973) * 0.13 + i * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const step = pitch || h * (0.24 + rnd(1) * 0.09), slant = 0.18 + rnd(2) * 0.4, round = 0.85 + rnd(3) * 0.5, every = 3 + Math.floor(rnd(4) * 4);
  const base = h * 0.66, pts = [];
  // Буквы: где стоит, какого роста и насколько петлистая.
  const L = [];
  for (let x = step * 0.6, i = 0; x < w - step * 0.4; i++) {
    const u = x / w, lo = at(0, u), md = at(1, u), hi = at(2, u);
    const loud = Math.min(1, md * 0.75 + lo * 0.35);
    // Каждая третья–шестая буква высокая, часть уходит под строку — как «l» и «у».
    const tall = i % every === 0 ? 1 : 0.5 + 0.28 * rnd(i + 20), under = rnd(i + 70) < 0.16;
    const wide = step * (0.78 + lo * 0.55 + rnd(i + 40) * 0.25);
    L.push({ x, wide, h: loud < 0.14 ? 0 : h * 0.56 * tall * (0.3 + 0.7 * Math.pow(loud, 1.15)), under, loop: Math.max(0, 1 - Math.max(0, hi - md * 0.55) * 1.5) * round, lo, press: 0.3 + lo * 0.95 });
    x += wide;
  }
  if (!L.length) return '';
  for (const q of L) {
    for (let k = 0; k < fine; k++) {
      const a = (k / fine) * Math.PI * 2, c = (1 - Math.cos(a)) / 2;
      const up = q.under ? -0.55 : 1, y = c * q.h * up;
      const x = q.x + (k / fine) * q.wide - Math.sin(a) * q.wide * 0.52 * q.loop * (q.h ? 1 : 0) + y * slant * 0.6;
      // Нажим — на движении вниз.
      const dn = Math.max(0, Math.sin(a) * -1) * (q.under ? -0.4 : 1);
      pts.push([x, base - y, (0.34 + q.press * (0.3 + 0.75 * Math.max(0, dn))) * (h / 40) ** 0.6]);
    }
  }
  const f = (v) => v.toFixed(1), up = [], dn = [];
  // Нажим меняется плавно, иначе контур выходит рубленым.
  for (let r = 0; r < 2; r++) for (let i = 1; i < pts.length - 1; i++) pts[i][2] = (pts[i - 1][2] + pts[i][2] * 2 + pts[i + 1][2]) / 4;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)], q = pts[i];
    const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1, t = q[2];
    up.push(`${f(q[0] - (dy / l) * t)} ${f(q[1] + (dx / l) * t)}`);
    dn.push(`${f(q[0] + (dy / l) * t)} ${f(q[1] - (dx / l) * t)}`);
  }
  // Кусками, а не одним контуром: там, где петля пересекает себя, заливка не вычитается.
  const out = [];
  for (let i = 0; i + 1 < pts.length; i += fine) {
    const e = Math.min(pts.length, i + fine + 1);
    out.push(`M${up.slice(i, e).join('L')}L${dn.slice(i, e).reverse().join('L')}Z`);
  }
  return out.join('');
}

// ---------- Настроение строки (1.39) ----------

const MOOD = {
  sad: 'груст|печал|слез|слёз|плач|плак|боль|больно|одинок|один |одна |прощай|прости|тоск|холод|пуст|потер|уход|ушла|ушёл|ушел|умира|умер|смерт|дожд|осен|без тебя|разбит|скуча|cry|tear|lonely|alone|goodbye|pain |hurt|sorrow|sad |lost |empty|cold |rain |die |dying|death|gone|broken|miss you|without you|grave|fade',
  angry: 'ненави|злост|злой|злая|ярост|гнев|убь|убив|кров|война|войн|враг|сдохн|бей|бить|разнес|разруш|ломай|сломай|драк|бешен|ад |в аду|hate|kill|blood|war |rage|fight|burn|destroy|hell |enemy|fuck|damn|smash|crush|bastard|bitch|angry|scream|violence|weapon|revenge',
  tender: 'любл|любов|нежн|целу|поцелу|обним|мила|милый|сердц|рядом|навсегда|душа моя|тепл|тёпл|love |loving|kiss|tender|gentle|baby|darling|sweet|hold me|heart |forever|embrace|beautiful',
  joy: 'счаст|радост|танц|праздн|весел|смех|смей|смея|ура|солнц|лето|летим|свобод|happy|joy|dance|dancing|party|sunshine|smile|laugh|celebrate|summer|free |freedom|alive|tonight',
};
const MOOD_RE = Object.fromEntries(Object.entries(MOOD).map(([k, v]) => [k, new RegExp(`(?:^|[^\\p{L}])(?:${v.split('|').map((x) => x.replace(/ $/, '(?!\\p{L})')).join('|')})`, 'giu')]));

/**
 * Настроение строки: 'scream' | 'angry' | 'sad' | 'tender' | 'joy' | ''. Судим по словам, знакам
 * и по громкости песни в этом месте (en 0…1): «кричит» только то, что и звучит громко.
 */
export function lineMood(text, en = 0.7) {
  const s = String(text || '').trim();
  if (!s) return '';
  const letters = s.replace(/[^\p{L}]/gu, '');
  if (!letters) return '';
  const back = /^\(.*\)$/.test(s);
  const caps = letters.length > 3 && letters === letters.toLocaleUpperCase() && letters !== letters.toLocaleLowerCase();
  const loud = (s.match(/!/g) || []).length, drawn = /([аеёиоуыэюяaeiouy])\1{2,}/iu.test(s);
  if (!back && letters.length <= 40 && en > 0.6 && ((caps && loud) || loud >= 2 || (drawn && en > 0.75) || (loud && drawn))) return 'scream';
  const n = {};
  for (const k in MOOD_RE) n[k] = (s.match(MOOD_RE[k]) || []).length;
  // Громкая музыка злее, тихая — грустнее.
  const v = { sad: n.sad * (1.25 - en * 0.45), angry: n.angry * (0.55 + en * 0.7), tender: n.tender * 0.95, joy: n.joy * (0.6 + en * 0.45) };
  const best = Object.keys(v).reduce((x, y) => (v[y] > v[x] ? y : x));
  return v[best] >= 0.7 ? best : '';
}

// ================= Стиль под жанр (1.40.1) =================

/** Семейства жанров: [id, название, стиль по умолчанию, слова в теге]. Порядок важен: частное раньше общего. */
export const GENRES = [
  ['chip', 'Чиптюн и 8 бит', 'term', /chip ?-?tune|8-?bit|чиптюн|8 бит|video ?game|game music|игров/],
  ['synthwave', 'Синтвейв и ретро', 'noir', /synth ?-?wave|retro ?-?wave|vapor ?-?wave|outrun|dark ?-?wave|cold ?-?wave|synth-?pop|new wave|ретровейв|синтвейв|синти-?поп|80s|80-е/],
  ['anime', 'Аниме и J-pop', 'anime', /anime|аниме|j-?pop|j-?rock|vocaloid|city pop|k-?pop/],
  ['metal', 'Метал', 'obsidian', /metal|метал|djent|grindcore|deathcore|doom/],
  ['punk', 'Панк', 'swiss', /punk|панк|hardcore|хардкор|emo\b|эмо\b|\bska\b/],
  ['jazz', 'Джаз и блюз', 'premium', /jazz|джаз|blues|блюз|swing|свинг|bossa|bebop/],
  ['classical', 'Классика', 'paper', /classic(?!.*rock)|классик|классич|orchestr|оркестр|symphon|симфон|opera|опера|baroque|барокко|chamber|piano|фортепиано/],
  ['disco', 'Диско и фанк', 'mag70', /disco|диско|funk|фанк|motown|70s|70-е/],
  ['hiphop', 'Хип-хоп и рэп', 'graphite', /hip ?-?hop|хип ?-?хоп|\brap\b|рэп|trap|трэп|grime|drill|phonk|фонк/],
  ['soul', 'Соул и R&B', 'burgundy', /soul|соул|r ?[&n'’] ?b\b|rnb|gospel|госпел/],
  ['ambient', 'Эмбиент и чилаут', 'space', /ambient|эмбиент|trip ?-?hop|трип-?хоп|chill|чил|lo-?fi|лоу-?фай|down ?tempo|new age|нью-?эйдж|meditat|медитат|drone|post-?rock|пост-?рок/],
  ['electronic', 'Электроника', 'aurora', /electro|электро|edm|techno|техно|house|хаус|trance|транс|drum ?(&|and|n|'n') ?bass|dnb|dub ?step|дабстеп|breakbeat|\bidm\b|garage|dance|танцев|rave|club/],
  ['ost', 'Саундтреки', 'ambient', /soundtrack|саундтрек|\bost\b|score|film|фильм|movie|кино|theme/],
  ['folk', 'Фолк и авторская', 'forest', /folk|фолк|country|кантри|acoustic|акуст|bard|бард|авторск|singer|celtic|кельт|народн|world|этно|ethnic/],
  ['rock', 'Рок', 'studio', /rock|рок|grunge|гранж|indie|инди|alternative|альтернатив|shoegaze|britpop|psychedel/],
  ['pop', 'Поп', 'dynamic', /pop|поп|эстрада|шансон|chanson|reggae|регги|latin|латин|hits/],
];

/** Тег жанра → id семейства или ''. В теге бывает несколько жанров: берём первый узнанный. */
export function genreFamily(tag) {
  for (const part of String(tag || '').toLowerCase().replace(/ё/g, 'е').split(/[;,/|\\]+/)) {
    const p = part.trim();
    if (!p) continue;
    for (const [id, , , re] of GENRES) if (re.test(p)) return id;
  }
  return '';
}

/** Жанр альбома — тот, что у большинства его треков. */
export function albumFamily(tracks) {
  const n = new Map();
  for (const t of tracks) { const f = genreFamily(t.genre); if (f) n.set(f, (n.get(f) || 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/**
 * Что сделать со стилем. st: { style, now, home } — включённый стиль, стиль, который включил жанр, и стиль, к которому вернуться.
 * want — стиль для жанра ('' — такого нет). Возвращает новые { style, now, home }.
 */
export function genreStep({ style, now, home }, want) {
  if (now && style !== now) { now = ''; home = ''; } // стиль сменили руками — теперь он и есть основной
  if (!want) return { style: now ? home || style : style, now: '', home: '' };
  if (style === want) return { style, now, home };
  return { style: want, now: want, home: now ? home : style };
}

/**
 * ReplayGain считает от −18 LUFS, это тише, чем в стриминге. Насколько поднять до выбранного уровня, в дБ (1.40.1).
 * Без лимитера не поднимаем: тихие треки с плюсовой поправкой начали бы хрипеть.
 */
export function rgBoost(target, eq) {
  if (eq && eq.limiter === false) return 0;
  const t = Number(target);
  return t >= -18 && t <= -9 ? t + 18 : 0;
}

// ================= Редкие дни (1.40.1) =================

const SYNODIC = 29.530588853;
/** Фаза Луны: 0 — новолуние, 0.5 — полнолуние. Средняя луна ошибается до 14 часов, поэтому добавлены главные поправки (Meeus). */
export function moonPhase(d) {
  const jd = d.getTime() / 86400000 + 2440587.5, T = (jd - 2451545) / 36525, r = Math.PI / 180;
  const D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T, A = 134.9633964 + 477198.8675055 * T;
  const e = D + 6.289 * Math.sin(A * r) - 2.1 * Math.sin(M * r) + 1.274 * Math.sin((2 * D - A) * r) + 0.658 * Math.sin(2 * D * r) + 0.214 * Math.sin(2 * A * r);
  return (((e % 360) + 360) % 360) / 360;
}
/** Сколько суток до ближайшего полнолуния (отрицательное — уже прошло). */
export const fullMoonIn = (d) => { const p = moonPhase(d); return (0.5 - p) * SYNODIC; };

/** Особый день: moon | stars | bats | cat | orbit | notes | ''. */
export function rareDay(d) {
  const m = d.getMonth() + 1, n = d.getDate(), h = d.getHours(), at = m * 100 + n;
  if (at === 1031 || (at === 1101 && h < 6)) return 'bats';
  if (n === 13 && d.getDay() === 5) return 'cat';
  if (at === 412) return 'orbit';
  if (at === 1001) return 'notes';
  // Ночь персеид (12–13 августа) и геминид (13–14 декабря): звездопад виден вечером и ночью.
  if (([812, 1213].includes(at) && h >= 18) || ([813, 1214].includes(at) && (h < 6 || h >= 18))) return 'stars';
  if (Math.abs(fullMoonIn(d)) < 0.75 && (h >= 17 || h < 8)) return 'moon';
  return '';
}

// ================= 2.0: пластинка, капсула, 3D-дом =================

const SIDE = 26 * 60; // больше на сторону обычной пластинки не помещается
/** Разложить альбом по сторонам: число сторон чётное, стороны примерно равны, порядок не меняется. */
export function sidesOf(tracks) {
  const d = tracks.map((t) => t.duration || 210), total = d.reduce((a, b) => a + b, 0);
  if (tracks.length < 2) return [tracks.slice()];
  const n = Math.min(tracks.length, 2 * Math.max(1, Math.ceil(total / (2 * SIDE))));
  const out = [];
  let i = 0, left = total;
  for (let s = 0; s < n; s++) {
    const want = left / (n - s), side = [];
    let len = 0;
    // Последней стороне — всё, что осталось; остальным хотя бы по треку, и столько же оставить дальше.
    while (i < tracks.length && (s === n - 1 || (tracks.length - i > n - s - 1 && (!side.length || len + d[i] / 2 <= want)))) { len += d[i]; side.push(tracks[i++]); }
    left -= len;
    out.push(side);
  }
  return out.filter((x) => x.length);
}

/** Капсулы, чей срок вышел, самые давние первыми. */
export const readyCapsules = (all, now = Date.now()) => all.filter((c) => !c.done && c.open <= now).sort((a, b) => a.open - b.open);

/** Ровные 60 кадров — полная версия, меньше — Lite. 57: у экрана на 60 Гц счётчик всегда чуть ниже. */
export const adviseLite = (r) => !!r && !(r.fps >= 57 && r.low >= 45);

// ================= Порядок в плейлисте (2.1.1) =================

/** Переносит элементы с номерами `idxs` к месту `to` (перед каким элементом встать, считая по старому списку). */
export function moveItems(list, idxs, to) {
  const set = new Set(idxs), moved = list.filter((_, i) => set.has(i)), rest = list.filter((_, i) => !set.has(i));
  let at = 0;
  for (let i = 0; i < Math.min(to, list.length); i++) if (!set.has(i)) at++;
  return { list: [...rest.slice(0, at), ...moved, ...rest.slice(at)], at };
}

/** Вкладки (2.5): какая откроется, когда закрыли `gone`, а открыта была `at`; n — сколько осталось. */
export const afterClose = (at, gone, n) => Math.max(0, Math.min(n - 1, gone < at ? at - 1 : at));
/** Один элемент на другое место. */
export function moveAt(list, from, to) { const l = list.slice(); l.splice(to, 0, l.splice(from, 1)[0]); return l; }

/** Встроенная или программная графика по имени из WebGL: такой полной версии 3D-дома не потянуть. */
export const weakGpu = (name) => /swiftshader|llvmpipe|basic render|intel(?!.*\barc\b.*\b[ab]\d{3})|radeon(\(tm\))? graphics|vega \d{1,2} graphics|geforce (mx|gt |9\d{2}m)/i.test(String(name || ''));

// ================= Медиатека (2.2) =================

/** Файл без потерь: по формату, а M4A — ещё и по битрейту (внутри бывает ALAC). */
export function losslessTrack(t) {
  const f = String((t && t.format) || '').toUpperCase();
  if (/FLAC|ALAC|WAV|AIFF|APE|WV|WAVPACK|DSD|DSF|DFF|TTA/.test(f)) return true;
  return /M4A|MP4/.test(f) && (t.bitrate || 0) > 500;
}

// ================= Похожие песни (2.2) =================

const splitArtists = (s) => String(s || '').toLocaleLowerCase().split(/\s*(?:,|;|&|\/|\bfeat\.?|\bft\.?|\bx\b)\s*/).filter(Boolean);

/**
 * Похожесть двух песен по тегам, темпу и тональности: { s: 0…1, why }. bkA и bkB — { b: темп, k: тональность } из разбора или undefined.
 * why — самая весомая причина словами.
 */
export function metaNear(a, b, bkA, bkB) {
  const list = [];
  const A = splitArtists(a.artist), B = splitArtists(b.artist);
  if (A.length && A.some((x) => B.includes(x))) list.push([0.3, 'Тот же исполнитель']);
  const ga = String(a.genre || '').trim().toLocaleLowerCase(), gb = String(b.genre || '').trim().toLocaleLowerCase();
  const fa = genreFamily(ga);
  if (ga && ga === gb) list.push([0.34, 'Тот же жанр']);
  else if (fa && fa === genreFamily(gb)) list.push([0.22, 'Близкий жанр']);
  const ta = (bkA && bkA.b) || 0, tb = (bkB && bkB.b) || 0;
  if (ta > 0 && tb > 0) {
    // 70 и 140 ударов — один и тот же шаг.
    const d = Math.min(...[0.5, 1, 2].map((k) => Math.abs(Math.log2(ta * k / tb))));
    if (d < 0.12) list.push([0.2 * (1 - d / 0.12), 'Близкий темп']);
  }
  const ka = bkA && bkA.k, kb = bkB && bkB.k;
  if (ka && kb && keyCompat(ka, kb) >= 0.85) list.push([0.1, 'Подходит по тональности']);
  const ya = +a.year || 0, yb = +b.year || 0;
  if (ya && yb && Math.abs(ya - yb) < 9) list.push([0.12 * (1 - Math.abs(ya - yb) / 9), 'Те же годы']);
  list.sort((x, y) => y[0] - x[0]);
  return { s: Math.min(1, list.reduce((x, y) => x + y[0], 0)), why: list.length ? list[0][1] : '' };
}

// ================= Карта музыки (2.2) =================

/** Число 0…1 из строки: одно и то же для той же песни. */
export const hash01 = (s, salt = 7) => { let h = salt >>> 0; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

/**
 * Черновик карты по тегам: семейства жанров — туманности, в них исполнители — скопления, песни одного альбома рядом.
 * Возвращает [[x, y]…] в том же порядке; единица — примерно расстояние между соседними звёздами.
 */
export function skyInit(tracks) {
  const fams = new Map();
  tracks.forEach((t, i) => {
    const f = genreFamily(t.genre) || 'other', a = String(t.artist || '').toLowerCase();
    if (!fams.has(f)) fams.set(f, new Map());
    const m = fams.get(f);
    if (!m.has(a)) m.set(a, []);
    m.get(a).push(i);
  });
  const out = new Array(tracks.length), GA = 2.39996323;
  const size = (m) => [...m.values()].reduce((n, l) => n + l.length, 0);
  // Круги разной площади по спирали: крупные ближе к середине и друг друга почти не задевают.
  const pack = (list, area, put, turn, gap) => { let c = 0; list.forEach((x, i) => { const n = area(x), r = i ? Math.sqrt(c + n * 0.7) * gap : 0, w = turn + i * GA; put(x, Math.cos(w) * r, Math.sin(w) * r, i); c += n; }); };
  pack([...fams].sort((a, b) => size(b[1]) - size(a[1])), (x) => size(x[1]) + 6, ([f, m], fx, fy) => {
    pack([...m].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)), (x) => x[1].length + 1, ([a, l], ax, ay) => {
      l.sort((x, y) => { const p = tracks[x], q = tracks[y], k = String(p.album || '').localeCompare(String(q.album || '')); return k || (p.track_no || 0) - (q.track_no || 0); });
      const w = hash01(a) * 6.28;
      l.forEach((i, k) => { const p = tracks[i].path || String(i), r = Math.sqrt(k + 0.4) * 0.62 * (0.9 + hash01(p) * 0.25), g = w + k * GA + hash01(p, 91) * 0.3; out[i] = [fx + ax + Math.cos(g) * r, fy + ay + Math.sin(g) * r]; });
    }, hash01(f) * 6.28, 0.68);
  }, 0.4, 0.82);
  return out;
}

/** Цепочка «от песни к ближайшей ещё не взятой»: номера, начиная с from. pts — [[x, y]…]. */
export function skyWalk(pts, from, n) {
  const used = new Uint8Array(pts.length), out = [from];
  used[from] = 1;
  while (out.length < Math.min(n, pts.length)) {
    const [x, y] = pts[out[out.length - 1]];
    let best = -1, d = Infinity;
    for (let i = 0; i < pts.length; i++) if (!used[i]) { const k = (pts[i][0] - x) ** 2 + (pts[i][1] - y) ** 2; if (k < d) { d = k; best = i; } }
    if (best < 0) break;
    used[best] = 1; out.push(best);
  }
  return out;
}

/** Песни вдоль нарисованной линии: line — [[x, y]…], r — как далеко от неё ещё «на пути». Номера в порядке пути. */
export function skyAlong(pts, line, r) {
  const hit = [];
  let len = 0;
  const seg = line.slice(1).map((b, i) => { const a = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), s = { a, b, l, at: len }; len += l; return s; }).filter((s) => s.l > 0);
  for (let i = 0; i < pts.length; i++) {
    let best = Infinity, at = 0;
    for (const { a, b, l, at: from } of seg) {
      const k = Math.max(0, Math.min(1, ((pts[i][0] - a[0]) * (b[0] - a[0]) + (pts[i][1] - a[1]) * (b[1] - a[1])) / (l * l)));
      const d = Math.hypot(pts[i][0] - a[0] - (b[0] - a[0]) * k, pts[i][1] - a[1] - (b[1] - a[1]) * k);
      if (d < best) { best = d; at = from + l * k; }
    }
    if (best <= r) hit.push([at, i]);
  }
  return hit.sort((x, y) => x[0] - y[0]).map((x) => x[1]);
}

// ================= Журналы и дневник (2.2) =================

/** Строка для цитаты: та, что повторяется в песне чаще других, — обычно припев. '' — цитировать нечего. */
export function quoteOf(text) {
  const n = new Map();
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (/^\s*\[[a-z]+:/i.test(raw)) continue;
    const s = raw.replace(/\[[^\]]*\]|<[^>]*>/g, '').trim(), k = s.toLowerCase();
    if (s.length < 14 || s.length > 90 || !/\p{L}/u.test(s) || /^\(.*\)$|https?:|©/.test(s)) continue;
    const o = n.get(k) || { s, n: 0 };
    o.n++; n.set(k, o);
  }
  let best = null, bs = 0;
  // При равном числе повторов — строка средней длины: короткие обрывки цитатой не смотрятся.
  for (const o of n.values()) { const w = o.n + 1 - Math.abs(o.s.length - 38) / 60; if (w > bs) { bs = w; best = o; } }
  return best ? best.s : '';
}

/** День по-местному: «2026-12-25». */
export const dayId = (d) => { const x = d instanceof Date ? d : new Date(d * 1000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

/**
 * История → дни: { день: { n, s, top: [[путь, раз]…] } }. Прежние записи (old) не теряются: история хранит только
 * последние тысячи прослушиваний, а дневник — всё. dur(path) — длина песни в секундах.
 */
export function diaryFold(history, old = {}, dur = () => 0) {
  const days = new Map();
  for (const h of history) {
    const k = dayId(h.t);
    if (!days.has(k)) days.set(k, new Map());
    const m = days.get(k);
    m.set(h.p, (m.get(h.p) || 0) + 1);
  }
  const out = { ...old };
  for (const [k, m] of days) {
    let n = 0, s = 0;
    for (const [p, c] of m) { n += c; s += (dur(p) || 0) * c; }
    // От старого дня в истории мог остаться только хвост: запись, сделанная раньше, полнее.
    if (old[k] && old[k].n > n) continue;
    out[k] = { ...(old[k] || {}), n, s: Math.round(s), top: [...m].sort((a, b) => b[1] - a[1]).slice(0, 8) };
  }
  return out;
}

/** Итог дней: сколько, чего больше, самый музыкальный день. list — [[день, запись]…], artist(path) — имя. */
export function diarySum(list, artist = () => '') {
  const songs = new Map(), arts = new Map();
  let n = 0, s = 0, best = null;
  for (const [k, d] of list) {
    if (!d.n) continue;
    n += d.n; s += d.s || 0;
    if (!best || d.n > best[1]) best = [k, d.n];
    for (const [p, c] of d.top || []) { songs.set(p, (songs.get(p) || 0) + c); const a = artist(p); if (a) arts.set(a, (arts.get(a) || 0) + c); }
  }
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]);
  return { n, s, days: list.filter((x) => x[1].n).length, best, songs: top(songs), artists: top(arts) };
}

// ================= Поиск словами (2.2) =================

/** Что слышит нейросеть: ось → [как спросить, как назвать в ответе]. */
const ASK_MOOD = [
  ['sad', /груст\p{L}*|печальн\p{L}*|тоскли\p{L}*|меланхол\p{L}*|для слез|поплакать|sad|melanchol\p{L}*|heartbreak/u, 'грустное'],
  ['angry', /зл(?:ое|ая|ой|ые|ую|ого|ых)|агрессив\p{L}*|ярост\p{L}*|жестк\p{L}*|жесть|angry|aggressive/u, 'злое'],
  ['joy', /весел\p{L}*|радост\p{L}*|счастлив\p{L}*|позитив\p{L}*|happy|cheerful|fun(?!\p{L})/u, 'весёлое'],
  ['tender', /нежн\p{L}*|романти\p{L}*|про любовь|о любви|ласков\p{L}*|tender|romantic|love songs?/u, 'нежное'],
  ['dark', /мрачн\p{L}*|темн(?:ое|ая|ые|ую|ого|ых)|зловещ\p{L}*|dark|gloomy/u, 'мрачное'],
  ['calm', /спокойн\p{L}*|тих(?:ое|ая|ие|ую|ого|их)|расслаб\p{L}*|чил\p{L}*|для сна|уснуть|засыпа\p{L}*|на ночь|calm|quiet|chill|relax\p{L}*|for sleep/u, 'спокойное'],
  ['energy', /энерги\p{L}*|бодр\p{L}*|заводн\p{L}*|драйв\p{L}*|для (?:тренировки|спорта|бега|зала)|в зал|на пробежку|energetic|workout|gym|running/u, 'энергичное'],
  ['dance', /танцев\p{L}*|потанцевать|для (?:вечеринки|тусовки|танцев)|на (?:вечеринку|тусовку)|dance|party/u, 'танцевальное'],
  ['scream', /с криком|крич\p{L}*|скрим\p{L}*|гроул\p{L}*|scream\p{L}*/u, 'с криком'],
  ['inst', /без слов|без вокала|без голоса|инструментал\p{L}*|instrumental|no (?:vocals|words)/u, 'без слов'],
  ['female', /(?:с )?женск\p{L}*(?: (?:голос|вокал)\p{L}*)?|поет девушка|female(?: vocals?)?/u, 'женский голос'],
  ['male', /(?:с )?мужск\p{L}*(?: (?:голос|вокал)\p{L}*)?|male(?: vocals?)?/u, 'мужской голос'],
  ['guitar', /(?:с |под )?гитар\p{L}*|guitars?/u, 'гитары'],
  ['piano', /(?:с |под |на )?(?:пианино|фортепиано|роял\p{L}*)|piano/u, 'фортепиано'],
  ['orchestra', /(?:с )?оркестр\p{L}*|симфоническ\p{L}*|orchestr\p{L}*/u, 'оркестр'],
  ['acoustic', /акусти\p{L}*|acoustic/u, 'акустика'],
  ['epic', /эпич\p{L}*|пафосн\p{L}*|epic/u, 'эпичное'],
  ['dreamy', /мечтательн\p{L}*|воздушн\p{L}*|атмосферн\p{L}*|dreamy|atmospheric/u, 'мечтательное'],
];
export const ASK_AXES = Object.fromEntries(ASK_MOOD.map(([k, , n]) => [k, n]));
const ASK_GENRE = [['rock', /рок(?!\p{L})|rock/u, 'рок', 'rock'], ['metal', /метал(?:л|а)?(?!\p{L})|metal/u, 'метал', 'metal'], ['hiphop', /рэп\p{L}*|хип ?-?хоп\p{L}*|\brap\b|hip ?-?hop/u, 'рэп', 'hip hop'], ['pop', /поп(?!\p{L})|попс\p{L}*|\bpop\b/u, 'поп', 'pop'], ['electronic', /электрон\p{L}*|техно|хаус|транс(?!\p{L})|electronic|techno|house|trance/u, 'электроника', 'electronic'], ['jazz', /джаз\p{L}*|блюз\p{L}*|jazz|blues/u, 'джаз', 'jazz'], ['classical', /классик\p{L}*|классическ\p{L}*|classical/u, 'классика', 'classical'], ['punk', /панк\p{L}*|punk/u, 'панк', 'punk'], ['synthwave', /синтвейв\p{L}*|ретровейв\p{L}*|synthwave|retrowave/u, 'синтвейв', 'synthwave'], ['folk', /фолк\p{L}*|\bfolk\b/u, 'фолк', 'folk'], ['ost', /саундтрек\p{L}*|из (?:фильма|кино|игры|игр)|soundtrack/u, 'саундтреки', 'soundtrack'], ['ambient', /эмбиент\p{L}*|ambient/u, 'эмбиент', 'ambient']];
const ASK_STOP = /^(?:мне|хочу|включи|поставь|найди|покажи|дай|подбери|что|чтото|чтонибудь|какойнибудь|какуюнибудь|то|нибудь|какое|какие|какую|музык\p{L}*|песн\p{L}*|песен|трек\p{L}*|и|а|но|с|со|в|во|на|под|для|из|от|до|про|о|об|у|я|который|которые|которую|которых|очень|самые|самое|все|всю|мои|мою|моя|мое|было|были|не|без|или|чтобы|годов|года|год|the|a|an|some|me|play|find|show|music|songs?|tracks?|with|for|and|of|to|that|my|i|something|from|in|is)$/u;

/**
 * Фраза → условия. ctx: { genres: [названия], artists: [имена] } из медиатеки. Возвращает null, если фраза похожа на обычный
 * поиск по названию, иначе { rules, by (ось, по которой располагать), like (исполнитель для «похоже на»), limit, says: [слова] }.
 * rules — те же, что у умных подборок; оси нейросети — поля «m_…» в процентах.
 */
export function askParse(text, ctx = {}) {
  let s = ` ${String(text || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"“”!?.,;:()]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const total = s.trim().split(' ').length, rules = [], says = [];
  let by = '', like = '', limit = 0, sort = '';
  const add = (field, op, value, say) => { rules.push({ field, op, value: String(value) }); if (say) says.push(say); };
  /** Вырезать кусок фразы; перед ним «не» или «без» — смысл обратный. */
  const take = (re, f) => { const m = new RegExp(`(?<= )((?:не|без|кроме|not|no|without) (?:очень |слишком |too )?)?(?:${re.source})(?= )`, 'u').exec(s); if (!m) return false; f(m, !!m[1]); s = `${s.slice(0, m.index)}${s.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ') || ' '; if (s[0] !== ' ') s = ` ${s}`; return true; };
  const num = (x) => parseFloat(String(x).replace(',', '.'));

  // «Похоже на Кино», «как у Muse».
  const names = [...(ctx.artists || [])].map((a) => [String(a).toLowerCase().replace(/ё/g, 'е'), a]).filter((x) => x[0].length > 1).sort((a, b) => b[0].length - a[0].length);
  const lk = /(?<= )(?:похож\p{L}* на|вроде|типа|в стиле|как у|like|similar to) (.+?)(?= $| без | и | но )/u.exec(s);
  if (lk) { const n = names.find((x) => lk[1] === x[0]) || names.find((x) => lk[1].length > 3 && x[0].startsWith(lk[1].slice(0, -1))); if (n) { like = n[1]; says.push(`похоже на ${n[1]}`); s = s.replace(lk[0].trim(), ' ').replace(/\s+/g, ' '); } }

  // Годы.
  take(/(?:с |от )?(\d{4}) ?(?:-|–|по|до|to) ?(\d{4})(?: г\p{L}*)?/u, (m) => { add('year', 'gt', +m[2] - 1); add('year', 'lt', +m[3] + 1, `${m[2]}–${m[3]}`); });
  take(/(?:до|раньше|старше|before) (\d{4})(?: г\p{L}*)?/u, (m) => { add('year', 'lt', m[2], `до ${m[2]} года`); add('year', 'gt', 0); });
  take(/(?:после|позже|новее|since|after) (\d{4})(?: г\p{L}*)?/u, (m) => add('year', 'gt', m[2], `после ${m[2]} года`));
  take(/(?:из )?(\d{4}|\d0) ?-? ?(?:х|е|ые|ых|s)(?: годов)?/u, (m) => { let y = +m[2]; if (y < 100) y += y < 30 ? 2000 : 1900; add('year', 'gt', y - 1); add('year', 'lt', y + 10, `${y}-е`); });
  take(/нулевы\p{L}*/u, () => { add('year', 'gt', 1999); add('year', 'lt', 2010, '2000-е'); });
  take(/((?:19|20)\d\d)(?: год\p{L}*| г)?/u, (m) => add('year', 'eq', m[2], `${m[2]} год`));
  // Темп и длина — раньше прочих чисел.
  take(/(?:около )?(\d{2,3}) ?(?:bpm|бпм|уд\p{L}*(?: в минуту)?)/u, (m) => { add('bpm', 'gt', +m[2] - 6); add('bpm', 'lt', +m[2] + 6, `${m[2]} BPM`); });
  take(/(?:короче|меньше|до|не длиннее|under|shorter than) (\d+(?:[.,]\d+)?) ?(?:мин\p{L}*|min\p{L}*)/u, (m) => add('duration', 'lt', num(m[2]), `до ${m[2]} мин`));
  take(/(?:длиннее|больше|дольше|от|over|longer than) (\d+(?:[.,]\d+)?) ?(?:мин\p{L}*|min\p{L}*)/u, (m) => add('duration', 'gt', num(m[2]), `от ${m[2]} мин`));
  take(/коротк\p{L}*|short/u, (m, no) => add('duration', no ? 'gt' : 'lt', 3, 'короткие'));
  take(/длинн\p{L}*|long(?!\p{L})/u, (m, no) => add('duration', no ? 'lt' : 'gt', 6, 'длинные'));
  take(/медленн\p{L}*|slow/u, (m, no) => add('bpm', no ? 'gt' : 'lt', 95, 'медленные'));
  take(/быстр\p{L}*|fast/u, (m, no) => add('bpm', no ? 'lt' : 'gt', 125, 'быстрые'));
  // Что ты с этим делал.
  take(/(?:ни разу не слуша\p{L}*|не слушал\p{L}* ни разу|еще не слушал\p{L}*|never (?:played|heard))/u, () => add('plays', 'lt', 1, 'ни разу не слушал'));
  take(/давно не (?:слуша|включа|звуча|игра)\p{L}*|забыт\p{L}*|not (?:played|heard) (?:in a while|for long)|forgotten/u, () => { add('last', 'gt', 90); add('plays', 'gt', 0, 'давно не слушал'); });
  take(/часто слуша\p{L}*|заслушан\p{L}*|most played/u, () => { add('plays', 'gt', 4, 'часто слушаю'); sort = 'plays'; });
  take(/(?:недавно добавл\p{L}*|свеж\p{L}*|recently added|новинки)/u, () => { add('added', 'lt', 30, 'недавно добавленное'); sort = 'added'; });
  take(/люби(?:м\p{L}*)|избранн\p{L}*|favou?rites?/u, (m, no) => add('favorite', no ? 'no' : 'yes', '', no ? 'не из избранного' : 'из избранного'));
  take(/лучш\p{L}*|с высокой оценкой|top rated|best/u, () => { add('rating', 'gt', 3, 'с высокой оценкой'); sort = 'rating'; });
  take(/без потерь|flac|флак|lossless|в хорошем качестве/u, () => add('lossless', 'yes', '', 'без потерь'));
  take(/стар(?:ое|ая|ые|ую|ого|ых)|old/u, () => { add('year', 'lt', 1996); add('year', 'gt', 0, 'старое'); });
  // Настроение и звучание. «Без рэпа», «не грустное» — наоборот.
  for (const [k, re, say] of ASK_MOOD) take(re, (m, no) => { add(`m_${k}`, no ? 'lt' : 'gt', no ? 52 : 56, no ? `не ${say}` : say); if (!no && !by) by = k; });
  for (const [, re, say, tag] of ASK_GENRE) take(re, (m, no) => add('fam', no ? 'not' : 'eq', genreFamily(tag), no ? `кроме: ${say}` : say));
  for (const g of [...(ctx.genres || [])].sort((a, b) => b.length - a.length)) { const n = String(g).toLowerCase().replace(/ё/g, 'е'); if (n.length > 2 && s.includes(` ${n} `)) take(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u'), (m, no) => add('genre', no ? 'not' : 'eq', g, no ? `кроме: ${g}` : g)); }

  take(/(\d{1,3}) (?:песен|песни|песню|треков|трека|songs|tracks)/u, (m) => { limit = Math.min(500, +m[2]); says.push(`не больше ${limit}`); });

  const rest = s.trim().split(' ').filter((w) => w && !ASK_STOP.test(w.replace(/-/g, '')));
  if (!rules.length && !like && !limit) return null;
  // Лишние слова — часть названия или имени: ищем и по ним. Но если непонятого больше половины, это обычный поиск.
  if (rest.length > Math.max(1, total / 3)) return null;
  for (const w of rest) add('any', 'has', w, `«${w}»`);
  return { rules, by, like, limit, sort, says };
}

// ================= Раскладка файлов по папкам (2.2) =================

export const TIDY_TPL = {
  album: ['Исполнитель › Альбом › 01 Песня', ['artist', 'album', 'file']],
  year: ['Исполнитель › 2001 - Альбом › 01 Песня', ['artist', 'yalbum', 'file']],
  genre: ['Жанр › Исполнитель › Альбом › 01 Песня', ['genre', 'artist', 'album', 'file']],
  flat: ['Исполнитель › Исполнитель - Песня', ['artist', 'full']],
};
/** Имя, которое примет Windows: без запретных знаков, точки в конце и служебных слов, не длиннее max. */
export function safeName(s, max = 90) {
  let r = String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s*[:|]\s*/g, ' - ').replace(/["“”]/g, "'").replace(/[<>/\\]/g, '-').replace(/[?*]/g, '').replace(/\s+/g, ' ').trim();
  r = [...r].slice(0, max).join('').replace(/[. ]+$/, '');
  if (/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(r)) r = `_${r}`;
  return r;
}
/** Главный исполнитель: «A feat. B» лежит в папке «A». */
export const mainArtist = (s) => String(s || '').split(/\s+(?:feat|ft|featuring|при уч)\.?\s+|;/i)[0].replace(/\s*[([](?:feat|ft)\..*$/i, '').trim();

/**
 * Что куда переедет. tracks — песни из папки root; ничего не трогает, только считает.
 * → { moves: [[откуда, куда, песня]], stay: { cue, tags, long }, same }
 */
export function tidyPlan(tracks, root, tpl = 'album', various = 'Сборники') {
  const sep = root.includes('\\') ? '\\' : '/', base = root.replace(/[\\/]+$/, ''), low = (s) => s.toLowerCase();
  const mine = tracks.filter((t) => low(t.path).startsWith(low(base + sep))), stay = { cue: 0, tags: 0, long: 0 };
  const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));
  const cues = new Set(mine.filter((t) => t.cue).map((t) => dirOf(t.path.split('|')[0])));
  const parts = TIDY_TPL[tpl][1], list = [];
  for (const t of mine) {
    if (t.cue || cues.has(dirOf(t.path))) { stay.cue++; continue; }
    if (!t.title || !t.artist || (parts.some((k) => k.endsWith('album')) && !t.album)) { stay.tags++; continue; }
    list.push(t);
  }
  // Альбом, где у каждой песни свой исполнитель, — сборник: ему одна папка, а не двадцать.
  const alb = new Map();
  for (const t of list) { const k = `${dirOf(t.path)}|${low(t.album || '')}`; if (!alb.has(k)) alb.set(k, new Map()); const a = low(mainArtist(t.artist)); alb.get(k).set(a, (alb.get(k).get(a) || 0) + 1); }
  const home = (t) => {
    if (t.album_artist) return mainArtist(t.album_artist);
    const m = alb.get(`${dirOf(t.path)}|${low(t.album || '')}`), n = [...m.values()].reduce((a, b) => a + b, 0);
    return t.album && tpl !== 'flat' && m.size > 3 && Math.max(...m.values()) < n / 2 ? various : mainArtist(t.artist);
  };
  const discs = new Set(list.filter((t) => t.disc_no > 1).map((t) => `${low(home(t))}|${low(t.album)}`));
  const plan = [];
  let same = 0;
  for (const t of list) {
    const ext = /\.[^.\\/]+$/.exec(t.path)[0], who = home(t), y = /\d{4}/.exec(t.year || '');
    const no = t.track_no ? `${discs.has(`${low(who)}|${low(t.album)}`) ? `${t.disc_no || 1}-` : ''}${String(t.track_no).padStart(2, '0')} ` : '';
    const get = { artist: who, album: t.album, yalbum: `${y ? `${y[0]} - ` : ''}${t.album}`, genre: String(t.genre || '').split(/[;,/]/)[0].trim() || 'Без жанра', file: no + t.title, full: `${mainArtist(t.artist)} - ${t.title}` };
    const p = parts.map((k) => safeName(get[k], k === 'file' || k === 'full' ? 110 : 70));
    if (p.some((x) => !x)) { stay.tags++; continue; }
    const to = [base, ...p].join(sep) + ext;
    if (to.length > 245) { stay.long++; continue; }
    if (to === t.path) { same++; continue; }
    plan.push([t.path, to, t]);
  }
  // Места, занятые теми, кто остаётся; двое на одно место — второму «(2)».
  const going = new Set(plan.map((x) => low(x[0]))), busy = new Set(mine.map((t) => low(t.path)).filter((p) => !going.has(p))), moves = [];
  for (const x of plan) {
    let to = x[1];
    for (let i = 2; busy.has(low(to)); i++) to = x[1].replace(/(\.[^.\\/]+)$/, ` (${i})$1`);
    busy.add(low(to));
    if (to !== x[0]) moves.push([x[0], to, x[2]]); else same++;
  }
  return { moves: tidyOrder(moves), stay, same };
}
/** Кто-то едет на место, которое ещё не освободили: сначала уезжает тот, кто его занимает. */
function tidyOrder(moves) {
  const from = new Map(moves.map((m) => [m[0].toLowerCase(), m])), done = new Set(), out = [];
  const go = (m, way) => {
    if (done.has(m)) return;
    done.add(m);
    const n = from.get(m[1].toLowerCase());
    if (n && n !== m && !way.has(n)) go(n, new Set(way).add(m));
    out.push(m);
  };
  for (const m of moves) go(m, new Set());
  return out;
}

/** Песни, которым нужно имя: нет исполнителя или название — просто номер или имя файла. */
export const nameless = (t) => !t.cue && !t.missing && !t.ym && (!t.artist || /^(?:track|трек|дорожка|audio ?track|unknown|без названия|untitled)?[ _\d.-]*$/i.test(t.title || '') || /^(?:unknown|неизвест)/i.test(t.artist));

// ================= Голосовое управление (2.2) =================

const RU_LAT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 's', ч: 'c', ш: 's', щ: 's', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'u', я: 'a', ё: 'o' };
/** Как слово слышится: «Найт Драйв» и «Night Drive» дают почти одно и то же. */
export function soundsLike(s) {
  let r = String(s || '').toLowerCase().normalize('NFKC').replace(/[а-яё]/g, (c) => RU_LAT[c]);
  r = r.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ');
  return r.replace(/igh/g, 'ai').replace(/ph/g, 'f').replace(/th/g, 't').replace(/sch|sh|ch|tch/g, 's').replace(/ck|qu|q/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/x/g, 'ks').replace(/w/g, 'v')
    .replace(/oo|ou/g, 'u').replace(/ee|ea|y/g, 'i').replace(/([bdfgklmnprstvz])i([bdfgklmnprstvz])e\b/g, '$1ai$2').replace(/([a-z])e\b/g, '$1').replace(/(.)\1+/g, '$1').replace(/\s+/g, ' ').trim();
}
/** Насколько два коротких текста похожи: 0…1 (расстояние Левенштейна). */
export function nearText(a, b) {
  if (a === b) return 1;
  const n = a.length, m = b.length;
  if (!n || !m) return 0;
  let p = Array.from({ length: m + 1 }, (_, i) => i);
  for (let i = 1; i <= n; i++) {
    const c = [i];
    for (let j = 1; j <= m; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return 1 - p[m] / Math.max(n, m);
}
/** Лучшее совпадение на слух: [индекс, оценка]. names — готовые soundsLike(). */
export function hearName(said, names) {
  const q = soundsLike(said);
  let best = -1, sc = 0;
  names.forEach((n, i) => {
    if (!n) return;
    let s = nearText(q, n);
    // Сказали часть длинного названия: «включи трамвай».
    if (s < 0.9 && q.length > 3 && ` ${n} `.includes(` ${q} `)) s = Math.max(s, 0.8 + 0.15 * (q.length / n.length));
    if (s > sc) { sc = s; best = i; }
  });
  return [best, sc];
}

const NUM = { ноль: 0, один: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, пятнадцать: 15, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90, сто: 100,
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
/** Число из фразы: «30», «тридцать пять». null — числа нет. */
export function saidNumber(s) {
  const d = /\d+/.exec(s);
  if (d) return +d[0];
  let sum = 0, any = false;
  for (const w of s.split(' ')) if (w in NUM) { sum += NUM[w]; any = true; }
  return any ? sum : null;
}
const mins = (s) => (/полчаса|half an hour/.test(s) ? 30 : /полтора часа/.test(s) ? 90 : /час|hour/.test(s) ? (saidNumber(s) || 1) * 60 : saidNumber(s));

/** Короткие команды. Слова сверяются на слух с запасом: «бауза» — это «пауза». */
const SAY = [
  ['pause', ['пауза', 'стоп', 'останови', 'останови музыку', 'поставь на паузу', 'хватит', 'тишина', 'pause', 'stop', 'stop the music']],
  ['play', ['играй', 'продолжай', 'продолжи', 'включи музыку', 'поехали', 'play', 'resume', 'continue', 'play music']],
  ['next', ['дальше', 'следующая', 'следующую', 'следующий трек', 'следующая песня', 'включи следующую песню', 'включи следующую', 'переключи', 'переключи песню', 'пропусти', 'next', 'next song', 'skip', 'play the next song']],
  ['prev', ['назад', 'предыдущая', 'предыдущую', 'предыдущая песня', 'включи предыдущую', 'включи предыдущую песню', 'верни прошлую песню', 'previous', 'previous song', 'go back']],
  ['again', ['сначала', 'с начала', 'заново', 'включи сначала', 'ещё раз', 'start over', 'again']],
  ['up', ['громче', 'сделай громче', 'сделай погромче', 'погромче', 'прибавь', 'louder', 'volume up', 'turn it up']],
  ['down', ['тише', 'сделай тише', 'сделай потише', 'потише', 'убавь', 'quieter', 'volume down', 'turn it down']],
  ['mute', ['выключи звук', 'без звука', 'mute']],
  ['unmute', ['включи звук', 'верни звук', 'unmute']],
  ['like', ['нравится', 'мне нравится', 'лайк', 'в избранное', 'добавь в избранное', 'поставь лайк', 'like', 'like this', 'add to favorites']],
  ['shuffle', ['перемешай', 'вперемешку', 'включи всё вперемешку', 'случайный порядок', 'shuffle', 'shuffle everything']],
  ['repeat', ['повторяй', 'повтори', 'повтор', 'repeat']],
  ['what', ['что играет', 'что это играет', 'что за песня', 'кто поёт', 'кто это поёт', 'кто это', 'как называется', 'как называется песня', 'what is playing', "what's playing", 'who is this', 'what song is this']],
  ['similar', ['похожее', 'включи похожее', 'ещё такого', 'ещё такое', 'включи что-нибудь похожее', 'что-то похожее', 'more like this', 'play something similar']],
  ['milk', ['визуализатор', 'включи визуализатор', 'открой визуализатор', 'visualizer']],
  ['lyrics', ['текст', 'текст песни', 'покажи текст', 'открой текст', 'lyrics', 'show lyrics']],
  ['karaoke', ['караоке', 'включи караоке', 'выключи караоке', 'karaoke']],
  ['close', ['закрой', 'закрой плеер', 'сверни плеер', 'close']],
  ['favs', ['избранное', 'включи избранное', 'включи любимое', 'любимые песни', 'play my favorites', 'favorites']],
  ['radio', ['радио', 'включи радио', 'радио глоу', 'radio']],
  ['radiooff', ['выключи радио', 'radio off']],
  ['work', ['режим работа', 'режим работы', 'я работаю', 'work mode']], ['game', ['режим игра', 'режим игры', 'игровой режим', 'game mode']],
  ['party', ['вечеринка', 'режим вечеринка', 'режим вечеринки', 'устрой вечеринку', 'party mode']], ['sleep', ['режим сон', 'режим сна', 'я спать', 'спокойной ночи', 'sleep mode', 'good night']],
  ['modeoff', ['выключи режим', 'обычный режим', 'turn off mode']],
];
const SAY_S = SAY.flatMap(([id, l]) => l.map((w) => [id, w.replace(/ё/g, 'е'), soundsLike(w)]));
const WAKE = /^(?:эй |ей |hey |ok |окей )?(?:глоу|глоо|глов|гло|глау|глю|клоу|flow|флоу|gloo|glow|glo|glou|slow)(?: |$)/;

/**
 * Что сказали → что сделать: { do, n?, text? } или null. wake — фраза обязана начинаться с «Глоу».
 * do: команды из SAY, vol (n), sleep (n минут, 0 — выключить), seek (n секунд), play (text), playx.
 */
/** Насколько уходит музыка под ведущего, дБ: под словами, в паузах между фразами. */
/**
 * Пора ли отделять голос у следующей песни (2.2.3). Нейросеть занимает видеокарту целиком, поэтому заранее, на всю
 * текущую песню, её не гоняем: начинаем так, чтобы успеть с тройным запасом: между кусками карта отдыхает. `speed` — во сколько раз счёт быстрее музыки.
 */
export const stemsSoon = (left, next, speed) => left <= 30 + (3 * (next || 240)) / Math.max(0.1, speed || 2);

export const DUCK = { deep: -15, rest: -8 };
/**
 * Кривая приглушения под готовую речь (2.2.2). env — громкость голоса кусочками по `step` мс, lead — через сколько мс
 * он начнётся. К первому слову музыка уже внизу, в паузах от полусекунды приподнимается, после последнего
 * слова возвращается не спеша. → [[мс от начала, дБ], …], последняя точка всегда 0.
 */
export function duckCurve(env, { step = 20, lead = 700, deep = DUCK.deep, rest = DUCK.rest, back = 1700 } = {}) {
  let peak = 0;
  for (const v of env) peak = Math.max(peak, v);
  const said = []; // куски речи [начало, конец], мс
  env.forEach((v, i) => {
    if (!peak || v < peak * 0.06) return;
    const a = i * step, b = a + step, l = said[said.length - 1];
    if (l && a - l[1] < 500) l[1] = b; else said.push([a, b]);
  });
  if (!said.length) return [[300, 0]];
  const out = [[Math.max(150, lead + said[0][0] - 60), deep]];
  said.forEach(([, end], i) => {
    out.push([lead + end + 80, deep]);
    const nx = said[i + 1];
    if (!nx) { out.push([lead + end + 80 + back, 0]); return; }
    const up = lead + end + 80, down = lead + nx[0] - 40, half = Math.min(420, (down - up) / 2);
    // Короткая пауза — едва заметный вдох, длинная — музыка слышна по-настоящему. Иначе она качалась бы на каждой точке.
    const top = deep + (rest - deep) * Math.min(1, Math.max(0, (nx[0] - end - 400) / 700));
    out.push([up + half, top], [Math.max(up + half, down - 280), top], [down, deep]);
  });
  return out;
}

export function voiceParse(said, { wake = false } = {}) {
  let s = String(said || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}%' -]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const w = WAKE.exec(`${s} `);
  if (w && (wake || s.length > w[0].length)) s = s.slice(w[0].length).trim(); else if (wake) return null;
  s = s.replace(/^(?:пожалуйста|please|ну|давай|слушай|а|и) /, '').replace(/ (?:пожалуйста|please)$/, '');
  if (!s) return wake ? { do: 'hello' } : null;
  if (/громкость|volume/.test(s)) { const n = saidNumber(s); if (n !== null) return { do: 'vol', n: Math.min(100, n) }; if (/макс|full|max/.test(s)) return { do: 'vol', n: 100 }; }
  if (/таймер|усни|timer|(?:выключи(?:сь)?|останови(?:сь)?) через|stop in/.test(s)) { if (/выключи таймер|отмени|убери|cancel|off/.test(s) && !/через/.test(s)) return { do: 'sleep-t', n: 0 }; return { do: 'sleep-t', n: mins(s) || 30 }; }
  if (/перемотай|промотай|отмотай|вперед на|назад на|rewind|forward/.test(s)) { const n = (/минут|minute/.test(s) ? (saidNumber(s) || 1) * 60 : saidNumber(s) || 10); return { do: 'seek', n: /назад|отмотай|rewind|back/.test(s) ? -n : n }; }
  const q = soundsLike(s);
  let best = null, sc = 0;
  for (const [id, , f] of SAY_S) { const k = nearText(q, f); if (k > sc) { sc = k; best = id; } }
  // Чем короче слово, тем меньше ошибок прощаем.
  if (sc >= (q.length > 9 ? 0.78 : 0.75)) return { do: best };
  const m = /^(?:включи|включить|поставь|запусти|сыграй|найди|хочу(?: послушать)?|давай|открой|play|put on|start|find)(?: мне)? (.+)$/.exec(s);
  if (m) {
    const t = m[1].replace(/^(?:песню|трек|группу|исполнителя|альбом|плейлист|музыку|the song|the album|song|album|artist|playlist) /, (x) => { best = x.trim(); return ''; });
    const kind = /альбом|album/.test(best) ? 'album' : /плейлист|playlist/.test(best) ? 'playlist' : /групп|исполн|artist/.test(best) ? 'artist' : /песн|трек|song/.test(best) ? 'track' : '';
    return { do: 'play-x', text: t, kind: t === m[1] ? '' : kind };
  }
  return s.length > 2 ? { do: 'maybe', text: s } : null;
}

// ================= Качество файла (2.3) =================

const FULL = new Set(['FLAC', 'ALAC', 'WAV', 'WAVE', 'AIFF', 'AIF', 'APE', 'WV', 'TTA', 'PCM']);
/**
 * Формат и уровень для подписи рядом с названием: { name, level, id, real } или null, если о файле ничего не известно.
 * q — итог проверки «Качество файлов»: у дутого файла вместо уровня честная цифра.
 */
export function qualOf(t, q = null) {
  if (!t || t.missing) return null;
  const ext = String(t.format || '').toUpperCase(), kbps = +t.bitrate || 0, rate = +t.sample_rate || 0, bits = +t.bit_depth || 0;
  if (!ext) return null;
  const mp4 = ['M4A', 'MP4', 'M4B', 'AAC', 'CAF', 'MOV'].includes(ext);
  const f = mp4 ? (bits || kbps > 512 ? 'ALAC' : 'AAC') : ext === 'OGG' || ext === 'OGA' ? 'Vorbis' : ext === 'OPUS' ? 'Opus' : ext;
  const real = q && (q.v === 'puffed' || q.v === 'fake') && q.was ? +q.was : 0;
  if (ext === 'DSF' || ext === 'DFF') return { name: 'DSD', level: 'Hi-Res', id: 'hires', real: 0 };
  if (FULL.has(f)) {
    const hi = (bits > 16 || rate > 48000) && !(q && q.v === 'hires');
    return { name: hi ? `${f} ${bits || 16}/${+(rate / 1000).toFixed(1)}` : f, level: hi ? 'Hi-Res' : 'Без потерь', id: hi ? 'hires' : 'full', real };
  }
  if (!kbps) return { name: f, level: '', id: '', real };
  const [hi, mid] = ['AAC', 'Vorbis', 'Opus'].includes(f) ? [192, 96] : [256, 160];
  const lv = kbps >= hi ? ['Высокое', 'high'] : kbps >= mid ? ['Среднее', 'mid'] : ['Низкое', 'low'];
  return { name: `${f} ${Math.round(kbps)}`, level: lv[0], id: lv[1], real };
}

// ================= Проверка слуха (2.3) =================

export const EAR_HZ = [500, 1000, 2000, 4000, 8000, 12000];
/** Насколько тише или громче, чем на 1 кГц, здоровое ухо начинает слышать тон в наушниках, дБ (ISO 389). */
const EAR_NORM = [5, 0, -1, 4, 11, 19];
/**
 * Пороги обоих ушей → полосы эквалайзера для каждого: [левое, правое]. fix: { l: [дБ…], r: [дБ…], on }.
 * Возвращаем около половины потери: полностью поднимать нельзя, громкие звуки стали бы резать.
 */
export function earBands(fix, k = 1) {
  if (!fix || !fix.on || !Array.isArray(fix.l) || !Array.isArray(fix.r)) return [[], []];
  return earGains(fix).map((g) => g.map((v, i) => ({
    t: i === EAR_HZ.length - 1 ? 'high' : 'peak', f: i === EAR_HZ.length - 1 ? 10000 : EAR_HZ[i], g: Math.round(v * k * 10) / 10, q: i === EAR_HZ.length - 1 ? 0.7 : 1.2, on: true,
  })).filter((b) => Math.abs(b.g) >= 0.5));
}
/** Потеря слуха по частотам, дБ: сколько не хватает до обычного уха. Точка отсчёта — середина обоих ушей. */
export function earLoss(fix) {
  const raw = [fix.l, fix.r].map((e) => EAR_HZ.map((_, i) => (Number.isFinite(e[i]) ? e[i] - EAR_NORM[i] : NaN)));
  const all = raw.flat().filter(Number.isFinite).sort((a, b) => a - b);
  // Лучшая треть точек — «слышу как все»: громкость наушников мы не знаем.
  const zero = all.length ? all[Math.floor(all.length / 3)] : 0;
  return raw.map((e) => e.map((v) => (Number.isFinite(v) ? v - zero : 0)));
}
export function earGains(fix) {
  return earLoss(fix).map((e) => {
    // Сосед с соседом: одна ошибка нажатия не делает горб.
    const s = e.map((v, i) => (v * 2 + (e[i - 1] ?? v) + (e[i + 1] ?? v)) / 4);
    return s.map((v) => Math.max(-4, Math.min(12, Math.abs(v) < 5 ? 0 : (v - 5 * Math.sign(v)) * 0.5)));
  });
}
/**
 * Поиск порога: услышал — на 10 дБ тише, не услышал — на 5 громче; порог — тише всего, что услышали дважды.
 * st: { db, hits: {дБ: раз}, n }. Возвращает следующее состояние; done — порог найден.
 */
export function earStep(st, heard, { lo = -100, hi = -20 } = {}) {
  const hits = { ...st.hits }, n = st.n + 1;
  if (heard) {
    // Первый спуск не считаем: он только нащупывает.
    if (st.up) hits[st.db] = (hits[st.db] || 0) + 1;
    if (hits[st.db] >= 2 || st.db <= lo) return { ...st, hits, n, done: true, at: st.db };
    return { db: Math.max(lo, st.db - 10), hits, n, up: false };
  }
  if (st.db >= hi) return { ...st, hits, n, done: true, at: hi + 5 };
  if (n > 24) return { ...st, hits, n, done: true, at: st.db };
  return { db: Math.min(hi, st.db + 5), hits, n, up: true };
}

/** Сектор кругового меню под мышью: 0 — сверху, дальше по часовой. В середине −1. */
export const radialAt = (dx, dy, n) => (Math.hypot(dx, dy) < 30 ? -1 : Math.round((Math.atan2(dx, -dy) / (2 * Math.PI) + 1) * n) % n);

/** Слепой тест: сколько шансов угадать столько же наугад, 0…1. */
export function luck(right, total) {
  let p = 0;
  for (let k = right; k <= total; k++) { let c = 1; for (let i = 0; i < k; i++) c = (c * (total - i)) / (i + 1); p += c; }
  return total ? p / 2 ** total : 1;
}

/** Полутоны → во сколько раз выше. */
export const semis = (n) => 2 ** (n / 12);

/**
 * Та же песня в лучшем виде: из медиатеки (tracks) для дутого файла t. real(track) — честный битрейт после проверки
 * или 0. Берём без потерь, а если нет — честный файл хотя бы в полтора раза лучше.
 */
export function betterCopy(t, tracks, qual) {
  const k = `${firstArtist(t.artist)}|${normTitle(t.title)}`, was = (qual(t) || {}).was || 0;
  const fake = (x) => { const q = qual(x); return q && ['puffed', 'fake', 'bad', 'cut', 'holes'].includes(q.v); };
  const list = tracks.filter((x) => x !== t && !x.missing && !x.ym && x.title && `${firstArtist(x.artist)}|${normTitle(x.title)}` === k
    && Math.abs((x.duration || 0) - (t.duration || 0)) <= 3 && !fake(x) && (qualityScore(x) >= 1e7 || (x.bitrate || 0) >= was * 1.5));
  return list.sort((a, b) => qualityScore(b) - qualityScore(a))[0] || null;
}
