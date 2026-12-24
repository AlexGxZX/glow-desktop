// «Плёнка»: перемотка возвращает тебя в начало, а прошлая запись ходит рядом и держит двери. Но одну запись делал не ты.
import { W, H, P, Story } from './pixkit.js';
const { min, max, abs, floor, sin, random, sign, round } = Math;
const SPR = {
  boy: ['.kkkkkk.', 'kwwkkwwk', 'kwkkkkwk', 'kwwkkwwk', '.krrrrk.', '..cccc..', '.cccccc.', '..cccc..', '..c..c..'],
  boy2: ['.kkkkkk.', 'kwwkkwwk', 'kwkkkkwk', 'kwwkkwwk', '.krrrrk.', '..cccc..', '.cccccc.', '..cccc..', '...cc...'],
  old: ['..xxxx..', '.xxxxxx.', '.xcxxcx.', '.xxxxxx.', '..xccx..', '.xxxxxx.', 'xxxxxxxx', 'xxxxxxxx', '.xx..xx.'],
};
const SONG = { step: .20, bass: [43, 43, 39, 41], arp: [0, 3, 7, 3], lead: [67, 0, 63, 0, 62, 0, 0, 0, 67, 0, 63, 0, 60, 0, 0, 0, 65, 0, 63, 0, 58, 0, 0, 0, 62, 0, 60, 0, 55, 0, 0, 0] };
const V = 7, E_ = '####################', side = (n, s) => Array(n).fill(s);
// # стена, a b c плиты, A B C их двери, d кнопка на три секунды, D её дверь, o провал, S начало, X выход
const LV = [
  [E_, ...side(3, '#.......#..........#'), '#..S....A.......X..#', ...side(3, '#.......#..........#'), '#...a...#..........#', ...side(3, '#.......#..........#'), E_],
  [E_, ...side(2, '#.....#......#.....#'), '#..S..#..b...#.....#', '#.....A......B..X..#', ...side(3, '#.....#......#.....#'), '#..a..#......#.....#', ...side(3, '#.....#......#.....#'), E_],
  [E_, '#......##########..#', '#......##########..#', '#..d...##########..#', '#......##########..#', '#..................#', '##########S........#', '#..................#', '#......#########D###', '#......#########...#', '#......#########.X.#', '#......#########...#', E_],
  [E_, '#......#...........#', '#......#...........#', '#..S...#.....a.....#', '#......#...........#', '#......#############', '#......A...........#', '#......#...........#', '#......#.......X...#', ...side(3, '#......#...........#'), E_],
  [E_, '#..a.#.......#..b..#', '#....#.......#.....#', '#....#.......#.....#', '##.###########.#####', '#..................#', '#..................#', '#........S.........#', '####A###############', '#......#...........#', '#......B........X..#', '#......#...........#', E_],
  [E_, '#....#....#....#...#', '#....#....#....#...#', '#.S..A..b.B..c.C.X.#', '#....#....#....#...#', '#....#....#....#...#', '#.a..#....#....#...#', ...side(5, '#....#....#....#...#'), E_],
  [E_, '#...d.#......#.....#', '#.....#......#..a..#', '#.....#......D.....#', '#.....#......#.....#', '#.#########.########', '#..............#...#', '#..................#', '#.....S............#', '#..................#', '###A################', '#........X.........#', E_],
  [E_, '#S..ooooooooooooooo#', '#oo......ooooooooo##', '#ooooooo.oooo....oo#', '#ooooooo.oooo.oo.oo#', '#ooooooo......oo.oo#', '#oooooooooooooo..oo#', '#ooooooooooooo..ooo#', '#oooo..........oooo#', '#oooo.ooooooooooooo#', '#oooo.........ooooo#', '#oooooooooooo...X.o#', E_],
];
// чужая запись: точки по порядку; третье число: сколько стоять
const OLD = { 3: { v: 4, p: [[17, 3], [13, 3, 3.5], [17, 3, 9]] }, 4: { v: 3.6, p: [[17, 5], [2, 5], [2, 6], [17, 6], [17, 5], [2, 5]] }, 6: { v: 3.4, p: [[16, 9], [16, 7], [2, 7], [2, 9], [16, 9], [16, 7], [2, 7]] }, 7: { v: 4.1, p: [[2, 1], [2, 1, 1], [3, 1], [3, 2], [7, 2], [8, 2], [8, 5], [13, 5], [13, 3], [16, 3], [16, 6], [15, 6], [15, 7], [14, 7], [14, 8], [5, 8], [5, 10], [13, 10], [13, 11], [15, 11], [17, 11]] } };

export class Tape extends Story {
  id = 'tape'; name = 'ПЛЕНКА'; part = 'ЗАПИСЬ'; about = 'ОДНА ЗАПИСЬ НЕ ТВОЯ'; FACE = 'tape'; LOST = 'ПЛЕНКУ ЗАЖЕВАЛО';
  CH = [
    { t: ['ЗАПИСЬ 1', 'ВСТАНЬ НА ПЛИТУ', 'И ПЕРЕМОТАЙ: E.', 'ПРОШЛЫЙ ТЫ ПОСТОИТ', 'ТАМ ЗА ТЕБЯ.'], w: 'ЗАПИСАНО', n: 1, T: 14 },
    { t: ['ЗАПИСЬ 2', 'ТЕПЕРЬ ВАС ТРОЕ.', 'НЕ ЗАБУДЬ,', 'КТО ИЗ НИХ ТЫ.'], w: 'ЗАПИСАНО', n: 2, T: 14 },
    { t: ['ЗАПИСЬ 3', 'КНОПКА ДЕРЖИТ ДВЕРЬ', 'ТРИ СЕКУНДЫ.', 'ОДНОМУ НЕ УСПЕТЬ.'], w: 'ЗАПИСАНО', n: 1, T: 14 },
    { t: ['ЗАПИСЬ 4', 'НА ПЛЕНКЕ КТО-ТО ЕЩЕ.', 'ЭТОГО ТЫ', 'НЕ ЗАПИСЫВАЛ.', 'НЕ ТРОГАЙ ЕГО.'], w: 'ОН ОБЕРНУЛСЯ', n: 1, T: 16 },
    { t: ['ЗАПИСЬ 5', 'ОН ХОДИТ КРУГАМИ.', 'ОН ЧТО-ТО ИЩЕТ.', 'ИЛИ КОГО-ТО.'], w: 'ШАГИ СТАЛИ БЛИЖЕ', n: 2, T: 18 },
    { t: ['ЗАПИСЬ 6', 'ЧЕТЫРЕ КОПИИ.', 'СОСЧИТАЙ ИХ', 'ЕЩЕ РАЗ.'], w: 'ИХ БЫЛО ПЯТЬ', n: 3, T: 16 },
    { t: ['ЗАПИСЬ 7', 'ОН ЗНАЕТ,', 'ГДЕ ТЫ БУДЕШЬ.', 'ОН ЭТО УЖЕ ВИДЕЛ.'], w: 'НЕ ПЕРЕМАТЫВАЙ', n: 2, T: 18 },
    { t: ['ЗАПИСЬ 8', 'СВЕТА НЕТ. ПОЛА ТОЖЕ.', 'ИДИ ПО ЕГО СЛЕДАМ.', 'НЕ ОТСТАВАЙ', 'И НЕ ДОГОНЯЙ.'], w: 'КОНЕЦ СТОРОНЫ А', n: 0, T: 26 }];
  constructor(K) { super(K); K.add(SPR); }
  setup() { this.M = LV[this.ch]; this.takes = []; this.M.forEach((r, y) => { const x = r.indexOf('S'); if (x >= 0) this.s = [x, y]; }); this.take(); }
  take() { [this.x, this.y] = this.s; this.to = null; this.dir = [0, 0]; this.way = []; this.time = 0; this.rec = [[0, this.x, this.y]]; this.open = 0; this.was = 0; this.face = 1; this.rew = .55; this.press = {}; }
  recover() { this.K.stop(); this.take(); }
  rewind() { if (this.rew > 0) return; const n = this.C.n; if (n && this.time > .2) { this.takes.push(this.rec); while (this.takes.length > n) this.takes.shift(); } this.take(); this.K.beep(300, .5, .05, 'sawtooth', 1500); this.K.hiss(.5, .04, 2500); }
  doAct() { this.rewind(); }
  at(rec, t) { let i = rec.length - 1; if (rec[i][0] > t) { let a = 0; while (a < i) { const m = (a + i + 1) >> 1; rec[m][0] <= t ? a = m : i = m - 1; } } return rec[i]; }
  // где чужая запись в момент t
  old(t) { const o = OLD[this.ch]; if (!o) return null; let [x, y] = o.p[0]; for (let i = 0; i < o.p.length; i++) { const [u, v, w = 0] = o.p[i], d = (abs(u - x) + abs(v - y)) / o.v; if (t < d) { const k = d ? t / d : 0; return [x + (u - x) * k, y + (v - y) * k, sign(u - x)]; } t -= d; x = u; y = v; if (t < w) return [x, y, 0]; t -= w; } return [x, y, 0]; }
  tile(x, y) { return this.M[y]?.[x] ?? '#'; }
  shut(c) { return c === 'D' ? this.open <= 0 : /[ABC]/.test(c) && !this.press[c.toLowerCase()]; }
  ok(x, y) { const c = this.tile(x, y); return c !== '#' && !this.shut(c); }
  point(x, y) { const u = floor(x / 8), v = floor((y - 16) / 8); if (y > 119 || u === round(this.x) && v === round(this.y)) return this.rewind(); const s = this.to || [round(this.x), round(this.y)], id = (a, b) => b * 20 + a, F = new Map([[id(...s), null]]), Q = [s]; /* в темноте щелчок ведёт только туда, куда достаёт свет */ let best = s, bd = 1e9; for (let i = 0; i < Q.length; i++) { const q = Q[i], d = abs(q[0] - u) + abs(q[1] - v); if (d < bd) { bd = d; best = q; } for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [q[0] + a, q[1] + b]; if (F.has(id(...n)) || !this.ok(...n) || this.ch === 7 && (this.tile(...n) === 'o' || abs(n[0] - s[0]) + abs(n[1] - s[1]) > 3)) continue; F.set(id(...n), q); Q.push(n); } } this.way = []; for (let q = best; q && q !== s; q = F.get(id(...q))) this.way.unshift(q); }
  run(dt) {
    const K = this.K; if (this.rew > 0) { this.rew -= dt; return; } this.time += dt; if (this.time > this.C.T) return this.rewind(); const t = this.time;
    // плиты: кто на них стоит
    const G = this.takes.map(r => this.at(r, t)), o = this.old(t), was = this.press, on = this.press = {}; let btn = 0; for (const q of [...G.map(g => [g[1], g[2]]), o, [this.x, this.y]]) { if (!q) continue; const c = this.tile(round(q[0]), round(q[1])); if (/[abc]/.test(c)) on[c] = 1; if (c === 'd') btn = 1; } for (const c of 'abc') if (!on[c] !== !was[c]) K.beep(on[c] ? 330 : 196, .12, .05, 'square', on[c] ? 440 : 147); if (btn && !this.was) { this.open = 3; K.notes([440, 550], .06); } this.was = btn; if (this.open > 0) { const n = this.open; this.open -= dt; if (floor(n * 2) !== floor(this.open * 2)) K.beep(900, .03, .02); }
    let left = V * dt; while (left > 1e-6) {
      if (!this.to) { const [l, d, u, r] = K.k, H_ = r - l, V_ = d - u, x = round(this.x), y = round(this.y); let n = null; if (H_ || V_) { this.way = []; const c = [[H_, 0], [0, V_]].filter(q => q[0] || q[1]); if (c.length > 1 && this.dir[0]) c.reverse(); const g = c.find(q => this.ok(x + q[0], y + q[1])); if (g) n = [x + g[0], y + g[1]]; } else if (this.way.length) { const q = this.way.shift(); if (abs(q[0] - x) + abs(q[1] - y) === 1 && this.ok(...q)) n = q; else this.way = []; } if (!n) break; this.to = n; this.dir = [n[0] - x, n[1] - y]; if (this.dir[0]) this.face = this.dir[0]; if ((this.sn = !this.sn)) K.beep(170, .03, .014); }
      const a = this.to[0] - this.x, b = this.to[1] - this.y, d = abs(a) + abs(b), m = min(d, left); this.x += sign(a) * m; this.y += sign(b) * m; left -= m; if (d - m < 1e-6) { [this.x, this.y] = this.to; this.to = null; }
    }
    this.rec.push([t, this.x, this.y]); const c = this.tile(round(this.x), round(this.y)); if (c === 'o' && abs(this.x - round(this.x)) + abs(this.y - round(this.y)) < .3) return this.scare(); if (o && abs(o[0] - this.x) + abs(o[1] - this.y) < .75) return this.scare(); if (c === 'X' && abs(this.x - round(this.x)) + abs(this.y - round(this.y)) < .3) return this.win();
    const near = o ? abs(o[0] - this.x) + abs(o[1] - this.y) : 99; K.drone(this.ch > 2 ? .03 + .09 * max(0, 1 - near / 8) : .015, 39); this.near = near;
  }
  music() { if (this.st === 'run' || this.st === 'won' || this.st === 'end') this.rew > 0 && this.st === 'run' ? this.K.nx = 0 : this.K.band(SONG, this.st === 'end' ? 8 : min(8, 3 + this.takes.length * 2), .4, this.ch > 2 ? 1 + sin(this.t * 1.3) : 0); }
  scene() {
    const K = this.K, g = K.g, t = this.t, C = this.C, dk = this.ch === 7; if (this.pcM !== this.M) { this.pcM = this.M; const [c, q] = K.layer(); this.pc = c; const R = (x, y, w, h, f) => { q.fillStyle = f; q.fillRect(x, y, w, h); }, warm = this.ch < 3; R(0, 0, W, H, P.k); this.M.forEach((r, y) => [...r].forEach((z, x) => { const X = x * 8, Y = 16 + y * 8; if (z === '#') { R(X, Y, 8, 8, warm ? '#4a3228' : '#33283a'); R(X, Y, 8, 1, warm ? '#6b4a35' : '#4a3a5e'); R(X, Y + 7, 8, 1, '#120c10'); } else { R(X, Y, 8, 8, (x + y) % 2 ? warm ? '#231a1a' : '#181420' : warm ? '#1e1616' : '#14101b'); if (z === 'o') { R(X + 2, Y + 3, 3, 1, '#54406c'); R(X + 4, Y + 4, 2, 1, '#54406c'); } } })); }
    g.drawImage(this.pc, 0, 0); const CL = { a: P.r, b: P.s, c: P.g, d: P.y };
    this.M.forEach((r, y) => [...r].forEach((z, x) => { const X = x * 8, Y = 16 + y * 8, q = z.toLowerCase(); if (z === 'X') { K.put('disc', X, Y + floor(sin(t * 4) * 1.4)); } else if (/[abcd]/.test(z)) { const on = z === 'd' ? this.open > 0 : this.press[z]; K.rect(X, Y, 8, 8, '#0a0810'); K.rect(X + 1, Y + (on ? 2 : 1), 6, on ? 5 : 6, CL[z]); if (!on) K.rect(X + 1, Y + 1, 6, 1, P.c); } else if (/[ABCD]/.test(z)) { if (this.shut(z)) { K.rect(X, Y, 8, 8, CL[q]); K.rect(X + 1, Y + 1, 6, 6, '#1a1218'); K.rect(X + 3, Y + 2, 2, 4, CL[q]); } else { K.rect(X, Y, 1, 8, CL[q]); K.rect(X + 7, Y, 1, 8, CL[q]); if (z === 'D') K.rect(X, Y + 7, round(8 * this.open / 3), 1, P.y); } } }));
    const tm = this.time, D = []; this.takes.forEach((r, i) => { const [, x, y] = this.at(r, tm); D.push([y, () => { g.globalAlpha = .55; K.put(floor(tm * 7) % 2 ? 'boy' : 'boy2', x * 8, y * 8 + 14); g.globalAlpha = 1; if (this.ch > 4 && i === 0) { K.rect(x * 8 + 2, y * 8 + 15, 1, 2, '#000'); K.rect(x * 8 + 5, y * 8 + 15, 1, 2, '#000'); } }]); });
    const o = this.old(tm); if (o) D.push([o[1], () => { const j = random() < .12 ? round(random() * 4 - 2) : 0; K.put('old', o[0] * 8 + j, o[1] * 8 + 14, this.near < 5 ? this.x < o[0] : o[2] < 0); if (this.near < 4) K.rect(o[0] * 8 + 2, o[1] * 8 + 18, 4, 3, '#c23a3a'); }]); const mv = this.to || this.way.length; D.push([this.y, () => K.put(mv && floor(t * 8) % 2 ? 'boy2' : 'boy', this.x * 8, this.y * 8 + 14, this.face < 0)]); D.sort((a, b) => a[0] - b[0]).forEach(q => q[1]());
    const cuts = [[this.x * 8 + 4, this.y * 8 + 20, dk ? 20 : 46]]; if (o) cuts.push([o[0] * 8 + 4, o[1] * 8 + 20, dk ? 16 : 20]); if (!dk) { this.takes.forEach(r => { const [, x, y] = this.at(r, tm); cuts.push([x * 8 + 4, y * 8 + 20, 18]); }); this.M.forEach((r, y) => [...r].forEach((z, x) => /[abcdABCDX]/.test(z) && cuts.push([x * 8 + 4, y * 8 + 20, 12]))); } K.dark(dk ? .97 : [.30, .30, .30, .62, .66, .60, .70][this.ch], cuts);
    K.bar(this.near < 4 ? 'НЕ СМОТРИ НАЗАД' : 'ЗАПИСЬ ' + (this.ch + 1), this.near < 4 ? '' : C.n ? 'КОПИИ ' + this.takes.length + '/' + C.n : ''); K.rect(0, 120, W, 8, P.k); K.rect(2, 123, 86, 2, '#2a2438'); K.rect(2, 123, round(86 * tm / C.T), 2, tm > C.T - 3 ? P.r : P.y); if (floor(t * 2) % 2 || this.time > 1.5) K.text('E НАЗАД', 125, 120, this.time > 3 ? P.y : P.s);
    if (this.rew > 0) { for (let i = 0; i < 26; i++) K.rect(0, 16 + random() * 104, W, 1, `rgba(200,200,220,${random() * .3})`); K.text(this.ch > 4 && this.takes.length > 1 ? 'НЕ НАДО' : 'НАЗАД', 80, 60, this.ch > 4 ? P.r : P.c, 1, 2); } K.noise(this.ch > 2 ? max(.03, .7 - this.near / 6) : .01);
  }
  ending(a) { const K = this.K, t = this.t; K.rect(0, 0, W, H, '#0a0810'); K.rect(20, 24, 120, 66, '#1e1616'); K.rect(20, 24, 120, 2, '#6b4a35'); K.put('deck', 72, 44); K.put('disc', 76, 47); if (a > 1.5) K.put('boy', min(58, 24 + (a - 1.5) * 12), 60); K.put('old', 98, 60, true); if (a > 5) { K.rect(100, 62, 1, 2, P.c); K.rect(103, 62, 1, 2, P.c); } if (a > 11) { K.g.globalAlpha = .5; K.put('old', min(58, 24 + (a - 1.5) * 12), 60); K.g.globalAlpha = 1; } this.lines(['ЭТО БЫЛА ПЕРВАЯ', 'ЗАПИСЬ. ОНА ПОМНИЛА,', 'ГДЕ ВЫХОД.'], a); if (a > 9) K.text('ТЫ ВСЕГО ЛИШЬ КОПИЯ', 80, 8, P.r); }
}
