// Праздники в доме: один механизм на все. Какой день сегодня, что выбрал человек, когда украсить и когда убрать.
// Сами украшения лежат в своём файле и загружаются, только если праздник идёт. Новый праздник — новая строка в FESTS.
const md = d => (d.getMonth() + 1) * 100 + d.getDate();
export const FESTS = {
  // те же дни, что у гирлянды в самом Glow: с 20 декабря по 14 января
  ny: { n: 'Новый год', mood: 'ny', day: d => md(d) >= 1220 || md(d) <= 114, load: () => import('./ny.js') },
};
/** Какой праздник сегодня по календарю, '' — обычный день. */
export const festOf = d => Object.keys(FESTS).find(k => FESTS[k].day(d)) || '';
/** Что показывать: pref — 'auto' (по календарю), 'off' или имя праздника; on — общий выключатель «Праздники» в Glow. */
export const festNow = (pref, on, d) => pref in FESTS ? pref : pref === 'off' || on === false ? '' : festOf(d);

export class Fest {
  // c: { raise(root), house, room, cat, acts, snow, mood, save, note, ui } — чем праздник пользуется в сцене
  constructor(c) { this.c = c; this.pref = 'auto'; this.all = true; this.made = {}; this.kind = ''; this.want = ''; this.job = Promise.resolve(); this.time = 0; }
  read(p) { if (!p) return; this.pref = p.pref in FESTS || p.pref === 'off' ? p.pref : 'auto'; this.all = p.on !== false; }
  get now() { return location.hash.includes('nofest') ? '' : festNow(this.pref, this.all, new Date()); }
  get mood() { return FESTS[this.now]?.mood; }
  // комната собирается впервые: украшения ставятся вместе с ней и прогреваются вместе с ней
  async first() { this.want = this.now; await this.dress(this.want, false); }
  /** Человек выбрал в меню или в настройках Glow. */
  set(pref, save = true) { this.read({ pref, on: this.all }); if (save) this.c.save(this.pref); this.c.ui(); return this.sync(); }
  told(p) { this.read(p); this.c.ui(); return this.sync(); }
  // смены идут по очереди, лишние промежуточные пропускаются
  sync() { this.want = this.now; return this.job = this.job.then(async () => { const k = this.want; if (k === this.kind || !this.c.house()) return; await this.dress(k, true); }).catch(e => console.error(e)); }
  async dress(k, live) {
    if (k && !this.made[k]) { if (live) this.c.note('Украшаю дом…'); const root = await (await FESTS[k].load()).build(this.c); this.made[k] = root; root.show(false); if (live) await this.c.warm(root.root); }
    if (this.want !== k) return; this.made[this.kind]?.show(false); this.kind = k; this.made[k]?.show(true); if (live) { this.c.note(''); await this.c.mood(FESTS[k]?.mood || 'dusk'); }
  }
  get on() { return this.made[this.kind]; }
  // корни, которые не участвуют в расчёте теней под мебелью: у них свои
  get roots() { return Object.values(this.made).map(m => m.root); }
  step(dt, o) { this.time += dt; this.on?.step(dt, this.time, o); }
}
