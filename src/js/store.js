// Glow для ПК — store.js (2.2.1): что изменилось в данных пользователя с прошлой записи.
// Раньше каждая оценка переписывала все данные целиком. Теперь ядру уходит только правка (store.rs дописывает её
// в журнал). Копия прошлого состояния здесь — это ссылки на те же строки и числа, памяти она почти не занимает.

/** Разделы «путь → значение»: сравниваются по ключам. Остальные небольшие, уходят целиком. */
const KEYED = ['plays', 'last', 'ratings', 'known', 'rgCalc', 'lyrics', 'lrcFiles', 'folderCovers'];
const HISTORY_MAX = 5000;
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const empty = (o) => { for (const k in o) if (has(o, k)) return false; return true; };

export class Tracker {
  /** `meta` — то, что сейчас лежит на диске. */
  constructor(meta) { this.reset(meta); }

  reset(meta) {
    this.keyed = {}; this.text = {}; this.favs = null; this.hist = null;
    for (const k of Object.keys(meta)) this.#keep(k, meta[k]);
  }

  #keep(k, v) {
    delete this.keyed[k]; delete this.text[k];
    if (k === 'favorites') this.favs = null;
    if (k === 'history') this.hist = null;
    if (v === undefined) return;
    if (KEYED.includes(k) && isObj(v)) this.keyed[k] = new Map(Object.entries(v).filter((x) => x[1] !== undefined));
    else if (k === 'favorites' && Array.isArray(v)) this.favs = v.slice();
    else if (k === 'history' && Array.isArray(v)) this.hist = v.map((h) => ({ p: h.p, t: h.t }));
    else this.text[k] = JSON.stringify(v);
  }

  #known(k) { return k in this.keyed || k in this.text || (k === 'favorites' && !!this.favs) || (k === 'history' && !!this.hist); }

  /**
   * Правка от прошлого вызова до `meta` или null, если всё по-прежнему.
   * paths — менялись только эти треки: большие разделы не просматриваются целиком.
   */
  diff(meta, paths = null) {
    const p = { drop: [], all: {}, del: {}, set: {}, cut: {}, push: {}, keep: {} };
    const whole = (k) => { p.all[k] = meta[k]; this.#keep(k, meta[k]); };
    for (const k of Object.keys(meta)) {
      const v = meta[k];
      if (v === undefined) continue;
      if (KEYED.includes(k) && isObj(v) && this.keyed[k]) this.#map(p, k, v, paths);
      else if (k === 'favorites' && Array.isArray(v) && this.favs) this.#favs(p, v, whole);
      else if (k === 'history' && Array.isArray(v) && this.hist) this.#history(p, v, whole);
      else if (!paths || typeof v !== 'object' || !this.#known(k)) { const s = JSON.stringify(v); if (s !== undefined && s !== this.text[k]) whole(k); }
    }
    for (const k of [...Object.keys(this.keyed), ...Object.keys(this.text), this.favs && 'favorites', this.hist && 'history']) {
      if (k && (!has(meta, k) || meta[k] === undefined)) { p.drop.push(k); this.#keep(k, undefined); }
    }
    for (const k of Object.keys(p)) if (Array.isArray(p[k]) ? !p[k].length : empty(p[k])) delete p[k];
    return empty(p) ? null : p;
  }

  #map(p, k, now, paths) {
    const was = this.keyed[k], set = {}, del = [];
    let n = 0;
    const look = (x) => {
      const v = has(now, x) ? now[x] : undefined;
      if (v === undefined) { if (was.has(x)) { del.push(x); was.delete(x); } } else if (!was.has(x) || !Object.is(was.get(x), v)) { set[x] = v; was.set(x, v); n++; }
    };
    if (paths) paths.forEach(look);
    else {
      let live = 0;
      for (const x in now) if (has(now, x)) { if (now[x] !== undefined) live++; look(x); }
      if (was.size !== live) for (const x of [...was.keys()]) if (!has(now, x)) look(x);
    }
    if (del.length) p.del[k] = del;
    if (n) p.set[k] = set;
  }

  #favs(p, now, whole) {
    const was = this.favs;
    if (now.length === was.length && now.every((x, i) => x === was[i])) return;
    const a = new Set(now), b = new Set(was), cut = was.filter((x) => !a.has(x)), add = now.filter((x) => !b.has(x));
    const next = [...was.filter((x) => a.has(x)), ...add];
    if (next.length !== now.length || next.some((x, i) => x !== now[i])) { whole('favorites'); return; }
    if (cut.length) p.cut.favorites = cut;
    if (add.length) p.push.favorites = add;
    this.favs = now.slice();
  }

  #history(p, now, whole) {
    const was = this.hist, same = (a, b) => a.p === b.p && a.t === b.t;
    // Обычный случай: в конец дописали, с начала отрезали лишнее.
    let from = 0;
    if (now.length) while (from < was.length && !same(was[from], now[0])) from++;
    else from = was.length;
    const kept = was.length - from;
    if (kept > now.length || (from && !kept && now.length)) { whole('history'); return; }
    for (let i = 0; i < kept; i++) if (!same(was[from + i], now[i])) { whole('history'); return; }
    const add = now.slice(kept);
    if (!add.length && !from) return;
    p.push.history = add;
    if (from) p.keep.history = now.length;
    this.hist = was.slice(from).concat(add.map((h) => ({ p: h.p, t: h.t })));
  }
}

/** Сколько чего в данных: ядро считает то же самое по файлу, и числа должны совпасть. */
export function digest(meta) {
  const out = {};
  for (const [k, v] of Object.entries(meta)) {
    if (Array.isArray(v)) out[k] = [v.length, k === 'history' ? v.reduce((s, h) => s + (+h.t || 0), 0) : 0];
    else if (isObj(v)) {
      let n = 0, s = 0;
      const sum = k === 'plays' || k === 'last' || k === 'ratings';
      for (const x in v) if (has(v, x) && v[x] !== undefined) { n++; if (sum) s += +v[x] || 0; }
      out[k] = [n, s];
    }
  }
  return out;
}
/** Названия разделов, которые разошлись. */
export function digestDiff(mine, disk) {
  if (!disk) return Object.keys(mine).filter((k) => mine[k][0]);
  return [...new Set([...Object.keys(mine), ...Object.keys(disk)])].filter((k) => {
    const a = mine[k] || [0, 0], b = disk[k] || [0, 0];
    return a[0] !== b[0] || Math.abs(a[1] - b[1]) > 0.5;
  });
}

/**
 * Запись данных: по правкам, а если что-то пошло не так — целиком, как раньше.
 * send(cmd, args) ставит команду ядра в очередь; journal: false — сразу писать целиком.
 */
export class MetaSaver {
  constructor(meta, send, { journal = true, saved = true, warn = () => {}, every = 50 } = {}) {
    Object.assign(this, { meta, send, journal, warn, every, n: 0, stop: false });
    this.tr = journal ? new Tracker(saved ? meta : {}) : null;
  }

  save(paths = null) {
    if (this.stop) return;
    if (!this.journal) { this.whole(); return; }
    const patch = this.tr.diff(this.meta, paths);
    if (!patch) return;
    this.send('store_patch', { patch: JSON.stringify(patch) }).catch((e) => this.#fail('patch failed', e));
    // Первая правка за запуск и каждая пятидесятая: сверяем файл с тем, что на экране.
    if (this.n++ % this.every === 0) this.check();
  }

  whole() { return this.send('store_write', { key: 'meta', content: JSON.stringify(this.meta) }).catch((e) => this.warn('write failed', e)); }

  check() {
    const mine = digest(this.meta);
    return this.send('store_digest', {}).then((disk) => {
      const bad = digestDiff(mine, disk);
      if (bad.length) this.#fail(`file differs from memory: ${bad.join(', ')}`);
    }).catch((e) => this.warn('check', e));
  }

  /** До конца этого запуска пишем целиком; при следующем журнал начнётся заново. */
  #fail(why, e) {
    if (!this.journal) return;
    this.warn(why, e);
    this.journal = false;
    this.tr = null;
    if (!this.stop) this.whole();
  }
}
