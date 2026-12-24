// подбор нагрузки под видеокарту: сначала число точек, а если это не помогает, то сложность сцены
export const LV = ['high', 'mid', 'low'];
export class Tune {
  constructor() { this.reset(); }
  // новая сцена начинает с того, что уже подошло этой видеокарте
  reset() { this.k = this.k || 1; this.l = Math.max(this.base || 0, this.l || 0); this.try = null; this.ok = 0; this.top = 1; this.wait = 3; this.rest = 0; this.low = 0; }
  // раз в секунду без рывков: кадры в секунду; true: пора пересчитать размеры
  tick(fps) {
    if (this.wait > 0) { this.wait--; return false; }
    if (this.rest > 0) { this.rest--; return false; }
    if (this.try) { const t = this.try; this.try = null;
      if (t.up) { if (fps < 50) { this.k = t.k; this.top = t.k; this.wait = 1; return true; } }
      else if (fps < t.fps * 1.06) { // упрощение не помогло: кадры держит не видеокарта (предел экрана, энергосбережение, процессор), картинку возвращаем
        this.k = t.k; this.l = t.l; if (t.k > .56 && t.l < 2 && !t.deep) { this.try = { fps, k: this.k, l: this.l, deep: 1 }; this.l++; this.wait = 1; return true; } this.rest = 40; this.wait = 1; return true; } }
    if (fps < 50) { this.ok = 0; if (++this.low < 3) return false; this.low = 0; const was = { fps, k: this.k, l: this.l };
      if (this.k > .56) { this.try = was; this.k = Math.max(.55, this.k * Math.min(.9, Math.max(.7, Math.sqrt(fps / 58)))); this.wait = 1; return true; }
      if (this.l < 2) { this.try = { ...was, deep: 1 }; this.l++; this.wait = 1; return true; } return false; }
    this.low = 0;
    if (fps > 57 && this.k < this.top && ++this.ok >= 8) { this.ok = 0; this.try = { up: 1, k: this.k }; this.k = Math.min(this.top, this.k * 1.12); this.wait = 1; return true; }
    return false;
  }
}
