// «Маяк»: лампа маяка ведёт корабли между скал. В темноте они идут на камни, а снизу на них смотрит то, что живёт в воде.
import { W, H, P, Story } from './pixkit.js';
const { min, max, abs, floor, sin, cos, random, hypot, atan2, sign, PI, round } = Math;
const SPR = {
  ship: ['....w....', '....wc...', '....wcc..', '....wccc.', '....w....', 'bbbbbbbbb', '.wwwwwww.', '..bbbbb..'],
  boat: ['...nn....', '...cc....', '..nnnn...', 'b.nnnn..b', 'bbbbbbbbb', '.wwwwwww.'],
  rock: ['....pp....', '..ppppp...', '.pppnppp..', '.ppnnnppp.', 'ppnnnnnppp', 'pnnndnnnnp', 'nnddddnnnn', '.ssssssss.'],
  tower: ['....rr....', '...rrrr...', '...yyyy...', '...yccy...', '...yyyy...', '..kkkkkk..', '...cccc...', '...rrrr...', '..cccccc..', '..rrrrrr..', '..cccccc..', '.rrrrrrrr.', '.cccccccc.', '.ccckkccc.'],
  hut: ['....bb....', '...bbbb...', '..bbbbbb..', '.bbbbbbbb.', '..wwwwww..', '..wyyww...', '..wyywww..', '..wwwwww..'],
};
const LX = 80, LY = 108, ROCKS = [[38, 66], [66, 48], [98, 60], [126, 74], [52, 88], [112, 92]], SONG = { step: .24, bass: [45, 40, 41, 36], arp: [0, 12, 7, 12], lead: [0, 0, 76, 0, 72, 0, 69, 0, 0, 0, 71, 0, 67, 0, 64, 0, 0, 0, 72, 0, 69, 0, 65, 0, 64, 0, 0, 0, 62, 0, 59, 0] };

export class Light extends Story {
  id = 'light'; name = 'МАЯК'; part = 'ВАХТА'; about = 'СВЕТИ. ОНО БОИТСЯ СВЕТА'; FACE = 'depth'; LOST = 'ГЛУБИНА СЫТА';
  // n: сколько спасти, gap: пауза между кораблями
  CH = [
    { t: ['ВАХТА 1', 'СМОТРИТЕЛЬ УШЕЛ', 'В МОРЕ И НЕ ВЕРНУЛСЯ.', 'ПОВОРАЧИВАЙ ЛУЧ,', 'ВЕДИ КОРАБЛИ.'], w: 'ВСЕ В ГАВАНИ', n: 5, gap: 7 },
    { t: ['ВАХТА 2', 'ТУМАН ЕСТ СВЕТ.', 'ДЕРЖИ НА НЕМ ЛУЧ,', 'И ОН РАСТАЕТ.', 'E - ГУДОК.'], w: 'ТУМАН УШЕЛ', n: 6, gap: 6.5, fog: 3 },
    { t: ['ВАХТА 3', 'ПОД ВОДОЙ', 'ЧТО-ТО БОЛЬШОЕ.', 'ОНО ВИДИТ ТЕХ,', 'КОГО НЕ ВИДИШЬ ТЫ.'], w: 'ОНО УШЛО ГЛУБЖЕ', n: 6, gap: 7, deep: 1 },
    { t: ['ВАХТА 4', 'НА СКАЛЕ ЗАЖЕГСЯ', 'ВТОРОЙ МАЯК.', 'ТАМ НИКТО НЕ ЖИВЕТ.', 'ОСЛЕПИ ЕГО ЛУЧОМ.'], w: 'ВТОРОЙ МАЯК МОЛЧИТ', n: 7, gap: 6.5, fog: 1, deep: 1, lure: 1 },
    { t: ['ВАХТА 5', 'МАСЛО КОНЧАЕТСЯ.', 'ИДЕТ ОДНА ЛОДКА', 'И СВЕТА НЕ ВИДИТ.', 'ЗОВИ ЕЕ ГУДКОМ.'], w: 'ЛОДКА У ПРИЧАЛА', n: 1, gap: 2, deep: 1, boat: 1 }];
  constructor(K) { super(K); K.add(SPR); }
  setup() { this.a = 0; this.to = null; this.ships = []; this.saved = 0; this.lost = 0; this.next = 1.5; this.horn = 0; this.call = 0; this.fogs = Array.from({ length: this.C.fog || 0 }, (_, i) => ({ x: 34 + i * 46, y: 46 + i % 2 * 26, r: 17, u: i % 2 ? 2.4 : -2.4 })); this.deep = this.C.deep ? { x: 20, y: 30, w: 6, f: 0, s: 0 } : null; this.lure = this.C.lure ? { off: 0, h: 0, x: 146, y: 40 } : null; this.seen = 0; }
  recover() { this.setup(); this.K.stop(); }
  // точка в луче? туман на пути луч съедает
  lit(x, y, wide = 0) { const w = (this.C.boat ? .11 : .155) + wide, a = atan2(x - LX, LY - y); if (abs(a - this.a) > w + 3 / max(12, hypot(x - LX, y - LY))) return false; const d = hypot(x - LX, y - LY); for (const f of this.fogs) { if (f.r < 5) continue; const k = ((f.x - LX) * sin(this.a) + (LY - f.y) * cos(this.a)); if (k > 0 && k < d - 2 && hypot(LX + sin(this.a) * k - f.x, LY - cos(this.a) * k - f.y) < f.r * .7) return false; } return true; }
  doAct() { if (this.horn > 0) return; const K = this.K; this.horn = this.C.boat ? 2.2 : 7; this.call = this.C.boat ? .9 : 2.4; for (const f of [98, 147, 99]) K.beep(f, 1.1, .07, 'sawtooth', f * .97); if (this.deep && !this.C.boat) { this.deep.s = 3; } }
  point(x, y) { if (y > 100 && abs(x - LX) < 16) return this.doAct(); this.to = max(-1.45, min(1.45, atan2(x - LX, max(4, LY - y)))); }
  crash(s, by) { this.ships.splice(this.ships.indexOf(s), 1); this.lost++; const K = this.K; K.hiss(.7, .12, by ? 400 : 1200); K.beep(120, .5, .1, 'sawtooth', 40); this.splash = { x: s.x, y: s.y, t: 1 }; if (by || this.lost > 2 || this.C.boat) this.lost > 2 || this.C.boat ? this.scare() : (this.seen = 1.6); }
  run(dt) {
    const K = this.K, C = this.C, v = K.k[3] - K.k[0]; if (v) { this.to = null; this.a += v * 1.5 * dt; } else if (this.to !== null) { const d = this.to - this.a; this.a += sign(d) * min(abs(d), 2.6 * dt); if (abs(d) < .01) this.to = null; } this.a = max(-1.45, min(1.45, this.a)); this.horn = max(0, this.horn - dt); this.call = max(0, this.call - dt); this.seen = max(0, this.seen - dt); if (this.splash && (this.splash.t -= dt) < 0) this.splash = null;
    for (const f of this.fogs) { f.x += f.u * dt; if (f.x < 24 || f.x > 136) f.u = abs(f.u) * (f.x < 24 ? 1 : -1); const d = hypot(f.x - LX, f.y - LY), on = abs(atan2(f.x - LX, LY - f.y) - this.a) < f.r / d; f.r = on ? max(0, f.r - 8 * dt) : min(18, f.r + 1.1 * dt); }
    const L = this.lure; if (L) { L.off = max(0, L.off - dt); if (!L.off && abs(atan2(L.x - LX, LY - L.y) - this.a) < .17) { if ((L.h += dt) > .9) { L.off = 13; L.h = 0; K.beep(700, .4, .05, 'square', 90); } } else L.h = max(0, L.h - dt); }
    const done = this.saved + this.ships.length; this.next -= dt; if (this.next < 0 && done < C.n) { this.next = C.gap; const r = ROCKS[random() * 4 | 0]; this.ships.push({ x: C.boat ? 30 + random() * 100 : r[0] + (random() * 10 - 5), y: 18, v: C.boat ? 4.2 : 7.4 - random(), dk: 0, h: 0 }); K.notes([220, 165], .3, .5, .025, 'triangle'); }
    for (const s of this.ships.slice()) {
      s.on = this.lit(s.x, s.y); const hears = this.call > 0, sees = C.boat ? hears : s.on || hears; s.dk = s.on ? 0 : s.dk + dt; let u = 0;
      const ahead = ROCKS.filter(r => r[1] > s.y - 5 && r[1] < s.y + 34 && abs(r[0] - s.x) < 15).sort((a, b) => a[1] - b[1])[0];
      if (sees) { u = ahead ? (s.x === ahead[0] ? 1 : sign(s.x - ahead[0])) * 13 : sign(LX - s.x) * min(6, abs(LX - s.x)); if (s.x < 14) u = 12; if (s.x > 146) u = -12; } else if (L && !L.off) u = sign(L.x - s.x) * 5.5; else { const r = ROCKS.filter(q => q[1] > s.y + 2).sort((a, b) => abs(a[0] - s.x) - abs(b[0] - s.x))[0]; if (r) u = sign(r[0] - s.x) * min(3.2, abs(r[0] - s.x)); }
      s.h += (u - s.h) * min(1, dt * (sees ? 5 : 1.2)); s.x += s.h * dt; s.y += s.v * (sees && ahead ? .8 : 1) * dt; if (ROCKS.some(r => abs(r[0] - s.x) < 7 && abs(r[1] - s.y) < 5) || s.x > 150 || s.x < 8) { this.crash(s); if (this.st !== 'run') return; continue; }
      if (s.y > 99) { this.ships.splice(this.ships.indexOf(s), 1); this.saved++; K.notes([392, 494, 587], .1, .2, .05, 'triangle'); if (this.saved >= C.n) return this.win(); }
    }
    const e = this.deep; if (e) { e.s = max(0, e.s - dt); if (this.lit(e.x, e.y, .03) && e.w <= 0) { if ((e.f += dt * 1.7) >= 1) { e.w = 4 + random() * 3; e.x = random() < .5 ? 14 : 146; e.y = 26 + random() * 20; e.f = 0; K.beep(70, .9, .10, 'sine', 30); } } else { e.f = max(0, e.f - dt); e.w -= dt; if (e.w <= 0 && !e.s) { const s = this.ships.filter(q => q.dk > (C.boat ? 3 : 2.5)).sort((a, b) => hypot(a.x - e.x, a.y - e.y) - hypot(b.x - e.x, b.y - e.y))[0], [x, y] = s ? [s.x, s.y] : [LX, LY - 4], d = hypot(x - e.x, y - e.y) || 1, sp = s ? 13 : 5.5; e.x += (x - e.x) / d * sp * dt; e.y += (y - e.y) / d * sp * dt; if (d < 5) { if (!s) return this.scare(); e.w = 6; this.crash(s, 1); if (this.st !== 'run') return; } } } this.hs = (this.hs || 0) - dt; if (e.w <= 0 && this.hs < 0) { this.hs = 1.1; K.beep(48, .4, .11, 'sine', 34); } K.drone(e.w <= 0 ? .09 : .03, 34); } else K.drone(.025, 41);
    this.wv = (this.wv || 0) - dt; if (this.wv < 0) { this.wv = 3.4; K.hiss(2.6, .014, 500); }
  }
  music() { if (this.st === 'run' || this.st === 'won' || this.st === 'end') this.K.band(SONG, this.st === 'end' ? 8 : 6, .5, this.ch > 1 ? 1 + sin(this.t * .7) * .4 : 0); }
  sea() { const K = this.K, t = this.t; K.rect(0, 0, W, H, '#050b16'); for (let i = 0; i < 46; i++) K.rect((i * 37 + sin(t * .5 + i) * 6 + 160) % 160, 20 + i * 1.9, 3 + i % 4, 1, i % 3 ? '#0a1830' : '#10264a'); }
  shore() { const K = this.K; K.rect(0, 118, W, 10, '#1a1712'); K.rect(20, 114, 120, 14, '#221d16'); K.rect(56, 111, 48, 8, '#2a241b'); K.put('tower', LX - 5, 101); K.put('hut', 34, 107); }
  scene() {
    const K = this.K, g = K.g, t = this.t, C = this.C, w = C.boat ? .11 : .155, dim = C.boat ? .16 + .08 * (sin(t * 13) > -.5) : .30, L = this.lure; this.sea();
    const e = this.deep; if (e && e.w <= 0) { const q = 1 - e.f; g.globalAlpha = .75 * q; K.rect(e.x - 17, e.y - 2, 34, 9, '#010306'); K.rect(e.x - 11, e.y - 5, 22, 15, '#010306'); g.globalAlpha = 1; }
    for (const [k, al] of [[1.25, .35], [.8, .6], [.42, 1]]) { g.fillStyle = `rgba(255,232,160,${dim * al})`; g.beginPath(); g.moveTo(LX, LY - 3); g.lineTo(LX + sin(this.a - w * k) * 150, LY - cos(this.a - w * k) * 150); g.lineTo(LX + sin(this.a + w * k) * 150, LY - cos(this.a + w * k) * 150); g.fill(); }
    for (const [x, y] of ROCKS) K.put('rock', x - 5, y - 4); for (const s of this.ships) { K.put(C.boat ? 'boat' : 'ship', s.x - 4, s.y - 5 + sin(t * 3 + s.x) * .8, s.h < -1); if (!s.on && s.dk > 2 && floor(t * 4) % 2) K.text('!', s.x, s.y - 14, P.r); }
    if (e && e.w <= 0 && random() > .04) { const q = 1 - e.f, b = sin(t * .9) > -.95; for (const s of [-1, 1]) if (b) { K.rect(e.x + s * 6 - 1, e.y - 1, 3, round(1 + 2 * q), '#d9f2d0'); K.rect(e.x + s * 6, e.y, 1, 1, '#000'); } }
    if (L) { K.rect(L.x - 6, L.y + 6, 24, 90, '#0a0a10'); K.rect(L.x - 2, L.y, 5, 8, '#141420'); if (!L.off) { K.rect(L.x - 1, L.y + 1, 3, 3, sin(t * 5) > 0 ? '#ff5a4a' : '#c23a3a'); g.fillStyle = 'rgba(255,70,50,.13)'; g.beginPath(); g.arc(L.x, L.y + 2, 13 + sin(t * 5) * 2, 0, 7); g.fill(); } }
    for (const f of this.fogs) for (let i = 0; i < 7; i++) { g.fillStyle = 'rgba(150,165,185,.17)'; g.beginPath(); g.arc(round(f.x + cos(i * 2.4 + t * .2) * f.r * .6), round(f.y + sin(i * 2.4) * f.r * .35), f.r * .62, 0, 7); g.fill(); }
    if (this.splash) { const q = 1 - this.splash.t; for (let i = 0; i < 8; i++) K.rect(this.splash.x + cos(i * .8) * q * 14, this.splash.y + sin(i * .8) * q * 7 - q * 5, 2, 2, P.l); } if (this.call) { g.strokeStyle = 'rgba(255,212,90,.4)'; g.beginPath(); g.arc(LX, LY, (1 - this.call % 1) * 90, PI, 2 * PI); g.stroke(); }
    this.shore(); K.bar(this.seen ? 'ОНО СЪЕЛО ЕГО' : e && e.w <= 0 && !this.ships.length ? 'ОНО ПЛЫВЕТ К ТЕБЕ' : 'ВАХТА ' + (this.ch + 1), this.seen || e && e.w <= 0 && !this.ships.length ? '' : this.saved + '/' + C.n + ' !' + (C.boat ? 1 : 3 - this.lost)); if (this.age < 8 && this.ch === 0) K.text('A D - ЛУЧ. МЫШЬ - ТУДА', 80, 119, P.s); else if (this.ch) K.text(this.horn ? '' : 'E - ГУДОК', 128, 119, this.horn ? P.n : P.y); K.noise(e && e.w <= 0 && hypot(e.x - LX, e.y - LY) < 45 ? .5 : 0);
  }
  ending(a) { const K = this.K, g = K.g; this.sea(); g.fillStyle = 'rgba(255,232,160,.22)'; g.beginPath(); g.moveTo(LX, LY - 24); g.lineTo(0, 10); g.lineTo(44, 0); g.fill(); K.g.save(); K.g.translate(0, -20); this.shore(); K.g.restore(); K.put('boat', min(104, 40 + a * 9), 82 - min(1, a / 7) * 0); if (a > 7) { K.put('me2', 200, 200); K.rect(110, 74, 5, 9, '#0a1a20'); K.rect(111, 71, 3, 3, '#0a1a20'); if (a > 8) { K.rect(111, 72, 1, 1, '#d9f2d0'); K.rect(113, 72, 1, 1, '#d9f2d0'); } } this.lines(['СМОТРИТЕЛЬ ВЕРНУЛСЯ.', 'ОН ПРИНЕС МАСЛО', 'ДЛЯ ЛАМПЫ.'], a); if (a > 10) K.text('ВОДА С НЕГО ВСЕ ТЕЧЕТ', 80, 8, P.r); }
}
