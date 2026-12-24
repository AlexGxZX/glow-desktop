// Ночные истории автомата: список, главы, пауза и сохранение. Сами истории лежат в pixair, pixtrain, pixlight и pixtape.
import { Kit, W, H, P } from './pixkit.js';
import { Air } from './pixair.js';
import { Train } from './pixtrain.js';
import { Light } from './pixlight.js';
import { Tape } from './pixtape.js';
const { min, max, abs, floor, sin, random } = Math, KEY = 'glow3d-pix';
// одно и то же действие с левой руки, с правой и с цифрового блока
const DIR = { KeyA: 0, ArrowLeft: 0, Numpad4: 0, KeyS: 1, ArrowDown: 1, Numpad2: 1, KeyW: 2, ArrowUp: 2, Numpad8: 2, KeyD: 3, ArrowRight: 3, Numpad6: 3 }, ACT = /^(KeyE|KeyF|Space|Enter|NumpadEnter)$/, BACK = /^(Escape|Backspace|KeyP)$/;
const PAUSE = ['ПРОДОЛЖИТЬ', 'ЗАНОВО', 'К ИСТОРИЯМ', 'ОТОЙТИ ОТ АВТОМАТА'];

export class Pixel {
  constructor(G) {
    this.G = G; const K = this.K = new Kit(G); K.done = (id, ch) => this.done(id, ch); K.home = () => this.list(); this.S = [Air, Train, Light, Tape].map(C => new C(K)); this.t = 0; this.sel = 0; this.st = 'list'; this.t0 = 0;
    try { this.save = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { this.save = {}; } this.ch = this.S.map(s => min(this.got(s), s.CH.length - 1));
  }
  // сколько глав истории пройдено
  got(s) { const n = this.save[s.id] | 0; return min(s.CH.length, max(0, n)); }
  get all() { return this.S.every(s => this.got(s) === s.CH.length); }
  done(id, ch) { if ((this.save[id] | 0) <= ch) { this.save[id] = ch + 1; try { localStorage.setItem(KEY, JSON.stringify(this.save)); } catch { } } }
  start() { this.list(); }
  list() { this.K.silence(); this.K.stop(); this.cur = null; this.go('list'); this.ch = this.S.map((s, i) => this.got(s) === s.CH.length ? this.ch[i] : this.got(s)); }
  leave() { this.K.silence(); this.K.stop(); this.cur = null; this.st = 'list'; }
  go(st) { this.st = st; this.t0 = this.t; }
  // окно потеряло фокус: клавиши отпущены, игра на паузе
  away() { this.K.stop(); if (this.st === 'play' && this.cur.st === 'run') this.pause(); }
  pause() { this.K.stop(); this.K.silence(); this.ps = 0; this.go('pause'); }
  open(i) { if (i === 4) { if (!this.all) return this.K.beep(90, .15, .05, 'square', 70); this.K.stop(); return this.go('all'); } this.cur = this.S[i]; this.K.beep(440, .12, .05, 'square', 880); this.cur.begin(this.ch[i]); this.go('play'); }
  // ——— ввод: код клавиши, кнопки корпуса, касание экрана (координаты 160×128) ———
  key(code, on) { const d = DIR[code]; if (d !== undefined) this.dir(d, on); else if (ACT.test(code)) { if (on) this.act(); } else if (BACK.test(code)) { if (on) this.back(); } else return false; return true; }
  press(i, on) { if (i < 4) this.dir(i, on); else if (on) this.act(); }
  dir(d, on) { this.K.k[d] = on ? 1 : 0; this.G.down[d] = on ? 1 : 0; if (!on || this.st === 'play') return; const v = d === 1 ? 1 : d === 2 ? -1 : 0, h = d === 3 ? 1 : d === 0 ? -1 : 0; if (this.st === 'pause') { if (v) this.ps = (this.ps + v + 4) % 4; } else if (this.st === 'list') { if (v) this.sel = (this.sel + v + 5) % 5; if (h) this.turn(h); } this.K.beep(300, .03, .03); }
  turn(h) { const s = this.S[this.sel]; if (s) this.ch[this.sel] = max(0, min(this.got(s), s.CH.length - 1, this.ch[this.sel] + h)); }
  act() { if (this.t - this.t0 < .25) return; if (this.st === 'list') this.open(this.sel); else if (this.st === 'play') this.cur.act(); else if (this.st === 'all') { if (this.t - this.t0 > 4) this.list(); } else this.pick(this.ps); }
  pick(i) { this.K.k.fill(0); if (i === 0) this.go('play'); else if (i === 1) { this.cur.begin(this.cur.ch); this.go('play'); } else if (i === 2) this.list(); else this.G.exit?.(); }
  back() { if (this.st === 'play') this.pause(); else if (this.st === 'pause') this.pick(0); else if (this.st === 'all') this.list(); else { this.G.quiet(0); this.G.go('menu'); } }
  tap(x, y) {
    if (this.st === 'play') return y < 15 && x > 138 ? this.pause() : this.cur.tap(x, y); if (this.st === 'all') return this.act(); if (this.t - this.t0 < .25) return;
    if (this.st === 'pause') { const i = floor((y - 40) / 16); if (i >= 0 && i < 4) this.pick(i); return; } if (y < 15 && x > 138) return this.back(); const i = floor((y - 24) / 19); if (i < 0 || i > 4) return; if (i !== this.sel) { this.sel = i; this.K.beep(300, .03, .03); return; } if (i < 4 && y - 24 - i * 19 > 8 && (x < 34 || x > 126)) return this.turn(x < 34 ? -1 : 1); this.open(i);
  }
  step(dt) { this.t += dt; this.K.t = this.t; dt = min(dt, .05); if (this.st === 'play') this.cur.step(dt); else if (this.st === 'all') this.S[0].K.band({ step: .165, bass: [45, 41, 48, 43], arp: [0, 7, 12, 15], lead: [69, 0, 72, 71, 69, 0, 64, 0, 65, 0, 69, 67, 64, 0, 0, 0] }, 9, 1); else if (this.st === 'list') this.K.drone(.02, 41); }
  // ——— картинка ———
  drawList() {
    const K = this.K, t = this.t; K.rect(0, 0, W, H, '#07060c'); K.text('НОЧНЫЕ ИСТОРИИ', 78, 6, P.y); K.text(':', 154, 6, P.s);
    this.S.forEach((s, i) => { const y = 24 + i * 19, on = i === this.sel, n = s.CH.length, g = this.got(s); if (on) { K.rect(4, y - 2, 152, 18, '#1c1630'); K.rect(4, y - 2, 2, 18, P.r); } K.text(s.name, 10, y, on ? P.c : '#8d8595', 0); for (let k = 0; k < n; k++) K.rect(151 - (n - k) * 4 + 2, y + 2, 3, 3, k < g ? P.y : '#3a3150'); if (on) { const c = this.ch[i]; K.text(s.part + ' ' + (c + 1) + ' ИЗ ' + n, 80, y + 9, P.s); if (c > 0) K.text('<', 20, y + 9, P.y); if (c < min(g, n - 1)) K.text('>', 138, y + 9, P.y); } else K.text(s.about, 10, y + 9, '#6e6490', 0); });
    const y = 100, on = this.sel === 4; if (on) { K.rect(4, y - 2, 152, 18, '#1c1630'); K.rect(4, y - 2, 2, 18, P.r); } K.text(this.all ? 'ЭФИР ДЛЯ ВСЕХ' : '? ? ?', 10, y, this.all ? on ? P.c : '#8d8595' : '#3a3150', 0); K.text(this.all ? 'ВСЕ УЖЕ СОБРАЛИСЬ' : 'ПРОЙДИ ЧЕТЫРЕ ИСТОРИИ', 10, y + 9, '#6e6490', 0);
    K.text('E - ИГРАТЬ', 80, 120, floor(t * 2) % 2 ? P.y : P.s); if (t % 11 < .16 && t > 11) K.put('her', 146, 108); K.noise(.02);
  }
  drawPause() { const K = this.K; K.rect(0, 0, W, H, 'rgba(7,6,12,.82)'); K.text('ПАУЗА', 80, 14, P.y, 1, 2); PAUSE.forEach((s, i) => { if (i === this.ps) K.rect(14, 41 + i * 16, 132, 13, '#2a2040'); K.text(s, 80, 44 + i * 16, i === this.ps ? P.y : P.c); }); K.text('WASD ИЛИ СТРЕЛКИ', 80, 108, P.s); K.text('ИЛИ ЩЕЛЧОК ПО ЭКРАНУ', 80, 118, P.s); }
  drawAll() { const K = this.K, t = this.t, a = t - this.t0; K.rect(0, 0, W, H, '#1a1014'); for (let i = 0; i < 12; i++) K.rect(0, 70 + i * 3, W, 1, i % 2 ? '#2a1a1c' : '#241618'); K.put('deck', 72, 50); K.put('shelf', 20, 46); K.put('shelf', 124, 46); const b = i => abs(sin(t * 4 + i)) * -2; K.put('me', 62, 72 + b(0)); K.put('sit', 46, 74); K.put('con', 94, 70 + b(1)); K.put('man', 110, 60); K.put('boy', 78, 76 + b(2)); K.put('old', 28, 74); K.put('tower', 140, 66); for (let i = 0; i < 7; i++) { const q = (t * .3 + i / 7) % 1; K.g.globalAlpha = 1 - q; K.text('.', 80 + sin(t + i * 2) * 22, 42 - q * 26, [P.y, P.o, P.l][i % 3]); K.g.globalAlpha = 1; } if (a > 9 && floor(a) % 6 === 3) for (const [x, y] of [[49, 77], [115, 65], [31, 76]]) K.rect(x, y, 3, 1, '#fff'); K.text(a > 9 ? 'ТЕПЕРЬ НЕ УЙДЕТ НИКТО' : 'ВСЕ ДОМА', 80, 10, a > 9 ? P.r : P.y); K.text('СПАСИБО, ЧТО СЛУШАЛ', 80, 112, P.c); }
  draw(out) {
    const K = this.K, st = this.st; K.g.globalAlpha = 1; K.rect(0, 0, W, H, P.k); if (st === 'list') this.drawList(); else if (st === 'all') this.drawAll(); else { this.cur.draw(); if (st === 'pause') this.drawPause(); }
    out.save(); out.imageSmoothingEnabled = false; out.drawImage(K.c, 0, 0, 640, 512); out.fillStyle = 'rgba(0,0,0,.28)'; for (let y = 0; y < 512; y += 4) out.fillRect(0, y + 3, 640, 1); out.restore();
  }
}
