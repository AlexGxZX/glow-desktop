// Настройки графики: готовые наборы, отдельные переключатели и загрузка текстур выбранного размера.
import { jobs, surface, KEYS, drop, put } from './hd.js';
import { woodTexture } from './mats.js';

// out: размер готового кадра к экрану, full: считать все точки сразу или собирать из соседних кадров, s: сглаживание краёв,
// sh: тени, mir: отражения, air: дым и лучи, ppl: толпа, bl: сияние вокруг ярких мест
export const SETS = {
  low: { tex: 0, out: .85, full: 0, s: 0, sh: 0, mir: 0, air: .34, ppl: .4, bl: 1 },
  mid: { tex: 1, out: 1, full: 0, s: 0, sh: 0, mir: 1, air: .5, ppl: .7, bl: 1 },
  high: { tex: 1, out: 1, full: 0, s: 4, sh: 1, mir: 2, air: .5, ppl: 1, bl: 1 },
  max: { tex: 3, out: 1.5, full: 0, s: 4, sh: 1, mir: 2, air: .5, ppl: 1.5, bl: 1 } };
export const ROWS = [
  ['tex', 'Текстуры', [[0, 'Обычные'], [1, 'Высокие'], [2, 'Ультра'], [3, 'Максимальные']]],
  ['out', 'Чёткость кадра', [[.75, '75 %'], [1, '100 %'], [1.5, '150 %'], [2, '200 %']]],
  ['full', 'Как считать чёткость выше 100 %', [[0, 'Экономно'], [1, 'Каждую точку']]],
  ['s', 'Сглаживание краёв', [[0, 'Нет'], [2, '2×'], [4, '4×'], [8, '8×']]],
  ['sh', 'Тени', [[0, 'Простые'], [1, 'Мягкие'], [2, 'Мягкие, крупные']]],
  ['mir', 'Отражения', [[0, 'Нет'], [1, 'Простые'], [2, 'Чёткие'], [3, 'Полные']]],
  ['air', 'Дым и лучи', [[.34, 'Простые'], [.5, 'Обычные'], [1, 'Подробные']], 'oa'],
  ['ppl', 'Толпа и растения', [[.4, 'Реже'], [1, 'Обычно'], [1.5, 'Подробно']], 'op'],
  ['bl', 'Сияние', [[0, 'Нет'], [1, 'Есть']]],
  ['cap', 'Предел кадров', [[0, 'Нет'], [30, '30'], [60, '60']]]];
// размер карт поверхностей, дерева и узелков ковра; во сколько раз крупнее рисовать надписи и обложки
const TX = [{ s: 0, w: 2048, k: 1, r: 2048 }, { s: 2048, w: 4096, k: 1.5, r: 4096 }, { s: 4096, w: 8192, k: 2, r: 4096 }, { s: 8192, w: 8192, k: 4, r: 8192 }];

export class Textures {
  constructor(R, U, woods, note) { Object.assign(this, { R, U, woods, note, lv: 0, sz: {}, q: [], n: 0, rugs: [], onK: null }); this.cap = Math.min(8192, R.capabilities.maxTextureSize); this.on = new Set(['base']); this.b = 1; this.acc = 0; }
  get k() { return TX[this.lv].k; }
  // после выбора ступени или появления новой сцены: дописать недостающее
  want(lv = this.lv) {
    const up = lv !== this.lv; if (!up && (this.cur || this.q.length)) { this.more = true; return; } this.more = false; this.lv = lv; const t = TX[lv], c = this.cap, { R, U, sz } = this, q = this.q = [], S = Math.min(t.s, c); this.cur = null;
    if (!S) { U.uTx.value = 0; for (const k of KEYS) { U[k].rt?.dispose(); U[k].rt = U[k].value = null; sz[k] = 0; } } else for (const k of KEYS) if (sz[k] !== S) q.push(() => surface(R, k, S, U), () => { sz[k] = S; });
    if (S) q.push(() => { U.uTx.value = 1; });
    for (const [k, p] of Object.entries(this.woods)) { const w = Math.min(t.w, c); if ((sz[k] || 2048) !== w) { let n; q.push(() => (n = woodTexture(R, w, p, true)).run, () => { const old = U[k].value; U[k].value = n.rt.texture; n.rt.texture.own = n.rt; old.own ? old.own.dispose() : old.dispose(); sz[k] = w; }); } }
    for (const g of this.rugs) { const w = this.on.has('reel') ? Math.min(t.r, c) : 2048; if (g.size !== w) q.push(() => g.make(w)); }
    q.push(...jobs(R, t.k, c, this.on)); if (up) q.push(() => this.onK?.()); this.n = q.length;
  }
  // сколько успеть за этот кадр: если кадр затянулся, порция меньше, если есть запас, больше
  tick(real, avg) { this.on_ = false; if (this.hold || !this.n && !this.cur && !this.q.length) return; this.on_ = true; this.b = real > Math.max(.019, avg * 1.25) ? Math.max(.2, this.b * .6) : Math.min(1.5, this.b * 1.04); this.acc += this.b; const n = Math.floor(this.acc); if (n) { this.acc -= n; this.step(n); } }
  // небольшой кусок работы за кадр
  step(tiles = 2) {
    const gl = this.R.getContext();
    while (tiles > 0) {
      if (this.cur) { if (this.cur.next().done) this.cur = null; else tiles--; continue; }
      const f = this.q.shift(); if (!f) { if (this.more) { this.want(); if (this.q.length) continue; } if (this.n) { this.n = 0; this.note(''); if (this.check && gl.getError() === gl.OUT_OF_MEMORY) this.check(); } return false; }
      const g = f(); if (g?.next) this.cur = g; else tiles--;
    }
    this.note(`Загружаю текстуры, ${Math.round((1 - this.q.length / Math.max(1, this.n)) * 100)} %`); return true;
  }
  all() { while (this.step(64)); }
}
