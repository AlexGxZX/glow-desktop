// «Ночной эфир»: Лампик возвращает пластинки на заброшенную радиостанцию, а по комнатам ходит Тишина.
import { W, H, T, P, Story, route } from './pixkit.js';
const { min, max, abs, floor, sin, random, hypot, sign } = Math;
const SPR = {
  gen: ['nnnnnnnnnnnnnnnn', 'nssssssssssssssn', 'nsnnnnnnnnnnrrsn', 'nsnkkknkkknnrrsn', 'nsnkkknkkknnnnsn', 'nsnkkknkkknnyysn', 'nsnnnnnnnnnnnnsn', 'nssssssssssssssn', 'nnnnnnnnnnnnnnnn', '.nn..........nn.'],
  car: ['....ssssssss....', '...sllllsllls...', '..slllllslllls..', 'ssssssssssssssss', 'syssssssssssssrs', 'ssssssssssssssss', '.kkk........kkk.', '..k..........k..'],
  fuel: ['..nnn...', '..n.nn..', '.rrrrrr.', '.rorrrr.', '.rrorrr.', '.rrrorr.', '.rrrrrr.', '.rrrrrr.'],
  page: ['cccccc..', 'cnnnnc..', 'cccccc..', 'cnnncc..', 'cccccc..', 'cnnnnc..', 'cccccc..', '........'],
  bolt: ['...yy...', '..yy....', '.yyyyy..', '...yy...', '..yy....', '.yy.....'],
};
// комнаты: два верхних ряда и подвал. o: вещи, l: лампа, d: где лежит находка
const ROOMS = [
  { n: 'ФОНОТЕКА', f: ['#1c1626', '#201a2c'], o: [['shelf', 2, 3], ['shelf', 5, 3], ['shelf', 13, 3], ['shelf', 2, 7], ['shelf', 5, 7], ['shelf', 13, 7], ['shelf', 2, 11], ['shelf', 13, 11], ['plant', 17, 4]], l: [17, 9], d: [16, 12] },
  { n: 'СТУДИЯ', f: ['#2a1a1c', '#301e20'], o: [['deck', 9, 4], ['plant', 2, 3], ['plant', 17, 3], ['desk', 3, 10], ['desk', 14, 10]], l: [4, 5], d: [15, 6] },
  { n: 'АППАРАТНАЯ', f: ['#141c22', '#18222a'], o: [['rack', 2, 3], ['rack', 4, 3], ['rack', 6, 3], ['rack', 12, 3], ['rack', 14, 3], ['rack', 16, 3], ['desk', 4, 11], ['desk', 12, 11]], l: [17, 7], d: [15, 7] },
  { n: 'СКЛАД', f: ['#1e1a14', '#241f18'], o: [['box', 2, 3], ['box', 3, 3], ['box', 2, 4], ['box', 6, 5], ['box', 7, 5], ['box', 13, 4], ['box', 14, 4], ['box', 14, 3], ['box', 4, 11], ['box', 5, 11], ['box', 5, 10], ['box', 15, 11], ['box', 16, 11]], l: [16, 6], d: [3, 7] },
  { n: 'ВХОД', f: ['#1a1c20', '#1f2126'], o: [['desk', 3, 4], ['plant', 16, 3], ['plant', 2, 11], ['plant', 17, 11]], l: [6, 4], d: [15, 10] },
  { n: 'КРЫША', f: ['#0c1220', '#0e1526'], o: [['mast', 9, 4], ['box', 3, 11], ['rack', 16, 3]], l: [5, 5], d: [14, 10] },
  { n: 'АРХИВ', f: ['#16120f', '#1b1612'], o: [['shelf', 2, 4], ['shelf', 5, 4], ['shelf', 12, 4], ['shelf', 15, 4], ['shelf', 2, 9], ['shelf', 5, 9], ['shelf', 12, 9]], l: [16, 10], d: [3, 6] },
  { n: 'КОТЕЛЬНАЯ', f: ['#1c100c', '#22140f'], o: [['gen', 9, 7], ['rack', 2, 3], ['rack', 4, 3], ['rack', 15, 3], ['box', 16, 11], ['box', 3, 11]], l: [13, 4], d: [16, 9] },
  { n: 'ГАРАЖ', f: ['#121316', '#16181c'], o: [['car', 6, 5], ['car', 12, 9], ['box', 2, 3], ['box', 3, 3], ['box', 16, 3], ['box', 2, 11]], l: [5, 10], d: [16, 5] }];
const SONG = { step: .165, bass: [45, 41, 48, 43], arp: [0, 7, 12, 15], lead: [69, 0, 72, 71, 69, 0, 64, 0, 65, 0, 69, 67, 64, 0, 0, 0, 72, 0, 76, 74, 72, 0, 67, 0, 71, 0, 67, 69, 71, 0, 74, 0] };
const PAGES = [['ДЕНЬ 1.', 'НОВАЯ ДИКТОРША.', 'ГОЛОС СЛЫШНО', 'ДО САМОГО МОРЯ.'], ['ДЕНЬ 112.', 'СТАНЦИЮ ЗАКРЫВАЮТ.', 'ВСЕ УШЛИ.', 'ОНА ПРОСИЛА', 'ОДНУ НОЧЬ ЭФИРА.'], ['ДЕНЬ 113.', 'ДВЕРИ ЗАПЕРЛИ', 'СНАРУЖИ.', 'НИКТО НЕ ПРОВЕРИЛ,', 'ЕСТЬ ЛИ КТО ВНУТРИ.'], ['ДНЯ НЕТ.', 'ОНА ДО СИХ ПОР', 'ГОВОРИТ В МИКРОФОН.', 'ПРОСТО ЗВУКА', 'БОЛЬШЕ НЕТ.']];
const SPEED = 46;

export class Air extends Story {
  id = 'air'; name = 'НОЧНОЙ ЭФИР'; part = 'НОЧЬ'; about = 'НЕ СТОЙ В ТЕМНОТЕ'; FACE = 'her'; LOST = 'ТИШИНА';
  // v: скорость Тишины, at: пластинки, rec: сколько голосов уже вернулось в мелодию
  CH = [
    { t: ['НОЧЬ 1', 'СТАНЦИЯ МОЛЧИТ', 'УЖЕ СОРОК ЛЕТ.', 'НАЙДИ ПЛАСТИНКИ', 'И ОТНЕСИ В СТУДИЮ.'], w: 'В ЭФИРЕ СНОВА ЗВУК', at: [3, 2], v: 0, rec: 0 },
    { t: ['НОЧЬ 2', 'ТЫ ЗДЕСЬ НЕ ОДИН.', 'ОНА ПРИХОДИТ', 'ТУДА, ГДЕ ТЕМНО.', 'ЗАЖИГАЙ ЛАМПЫ.'], w: 'МУЗЫКА ГРОМЧЕ', at: [0, 5, 2], v: 19, rec: 2 },
    { t: ['НОЧЬ 3', 'ОНА ИДЕТ', 'НА МУЗЫКУ.', 'ЧЕМ ГРОМЧЕ ЭФИР,', 'ТЕМ ОНА БЫСТРЕЕ.'], w: 'ПОЛКА СНОВА ПОЛНА', at: [3, 0, 5], v: 22, rec: 5 },
    { t: ['НОЧЬ 4', 'СВЕТ ПОГАС.', 'ГЕНЕРАТОР В ПОДВАЛЕ.', 'НАЙДИ ДВЕ КАНИСТРЫ.', 'НЕ ОСТАНАВЛИВАЙСЯ.'], w: 'ЛАМПЫ ГОРЯТ', at: [6], fuel: [3, 8], v: 22, rec: 8 },
    { t: ['НОЧЬ 5', 'НАЙДИ ЧЕТЫРЕ ЛИСТА', 'ИЗ ЖУРНАЛА.', 'КТО-ТО ПОВТОРЯЕТ', 'КАЖДЫЙ ТВОЙ ШАГ.'], w: 'ТЕПЕРЬ ТЫ ЗНАЕШЬ', at: [], pages: [0, 2, 8, 6], v: 20, rec: 9 },
    { t: ['НОЧЬ 6', 'ОНА СИДИТ В АРХИВЕ', 'И БОЛЬШЕ НЕ ГОНИТСЯ.', 'ОТВЕДИ ЕЕ В СТУДИЮ.', 'БЕРЕГИСЬ ПОМЕХ.'], w: 'ОНА ДОШЛА', at: [], lead: 1, v: 0, rec: 9 }];
  constructor(K) { super(K); K.add(SPR); this.pics = {}; }
  setup() {
    const C = this.C; this.x = 80; this.y = 96; this.room = 4; this.face = 1; this.ph = 0; this.has = null; this.voices = C.rec; this.power = !C.fuel; this.lamp = ROOMS.map(() => 0); this.read = 0; this.note = null; this.fuelIn = 0; this.trail = []; this.pic = null; this.ghost = 0;
    this.items = C.fuel ? C.fuel.map(r => this.item('fuel', r)) : C.pages ? C.pages.map(r => this.item('page', r)) : C.at.map(r => this.item('disc', r)); this.total = C.pages ? 4 : C.at.length;
    this.her = { room: C.lead ? 6 : this.ch === 2 ? 0 : 5, x: C.lead ? 128 : 80, y: C.lead ? 84 : 50, wait: C.v ? 5 : 1e9, on: 0, fade: 0, with: 0 };
    this.blobs = C.lead ? [0, 3, 4, 7, 2, 5, 8].flatMap(r => [0, 1].map(i => ({ r, x: 50 + i * 60, y: 50 + i * 44, u: (i ? -1 : 1) * 19, v: 15 }))) : [];
  }
  item(k, r) { const d = ROOMS[r].d; return { k, r, x: d[0] * T + 4, y: d[1] * T + 20 }; }
  recover() { const C = this.C, e = this.her; this.x = 80; this.y = 96; this.room = 4; this.trail = []; this.K.stop(); if (C.lead) { e.room = 6; e.x = 128; e.y = 84; e.with = 0; } else { e.room = random() < .5 ? 5 : 0; e.on = 0; e.fade = 0; e.wait = 6; } }
  // ——— стены: проём есть, если за ним комната; подвал открыт с четвёртой ночи ———
  door(r, d) { const c = r % 3, w = floor(r / 3); return d === 'l' ? c > 0 : d === 'r' ? c < 2 : d === 'u' ? w > 0 : w < (this.ch > 2 ? 2 : 1); }
  solid(x, y, r = this.room) { const cx = x / T, cy = (y - 16) / T, gx = abs(x - 80) < 11, gy = abs(y - 72) < 11; if (x < 8) return !(gy && this.door(r, 'l')); if (x > 152) return !(gy && this.door(r, 'r')); if (y < 28) return !(gx && this.door(r, 'u')); if (y > 120) return !(gx && this.door(r, 'd')); for (const [k, a, b] of ROOMS[r].o) { const s = this.K.sp[k], w = s.width / T, h = s.height / T; if (cx > a - .05 && cx < a + w + .05 && cy > b + h * .35 - 1 && cy < b + h - .05) return true; } return false; }
  free(x, y, r = this.room) { return !this.solid(x - 3, y + 3, r) && !this.solid(x + 3, y + 3, r) && !this.solid(x - 3, y, r) && !this.solid(x + 3, y, r); }
  move(o, dx, dy, r) { const ok = (x, y) => this.free(x, y, r); if (ok(o.x + dx, o.y)) o.x += dx; else if (dx && ok(o.x + dx, o.y - 1.6)) o.y -= .6; else if (dx && ok(o.x + dx, o.y + 1.6)) o.y += .6; if (ok(o.x, o.y + dy)) o.y += dy; else if (dy && ok(o.x - 1.6, o.y + dy)) o.x -= .6; else if (dy && ok(o.x + 1.6, o.y + dy)) o.x += .6; }
  cross(o, r) { if (o.x < 4) { o.x = 153; return r - 1; } if (o.x > 156) { o.x = 7; return r + 1; } if (o.y < 20) { o.y = 116; return r - 3; } if (o.y > 123) { o.y = 26; return r + 3; } return r; }
  point(x, y) { if (this.note) return this.doAct(); const r = this.room, K = this.K; if (x < 12 && abs(y - 72) < 24 && this.door(r, 'l')) [x, y] = [0, 72]; else if (x > 148 && abs(y - 72) < 24 && this.door(r, 'r')) [x, y] = [160, 72]; else if (y < 30 && abs(x - 80) < 24 && this.door(r, 'u')) [x, y] = [80, 16]; else if (y > 114 && abs(x - 80) < 24 && this.door(r, 'd')) [x, y] = [80, 128]; K.path = route((a, b) => this.free(a, b), this.x, this.y, x, y); }
  doAct() { if (this.note && this.note.t > .5) { this.note = null; if (this.read > 3) this.win(); } }
  near(x, y, k) { return hypot(this.x - x, this.y - y) < k; }

  run(dt) {
    const K = this.K, C = this.C, e = this.her; if (this.note) { this.note.t += dt; return; }
    const [vx, vy] = K.steer(this.x, this.y, dt), sp = SPEED * (this.has ? .88 : 1) * dt; if (vx) this.face = sign(vx);
    if (vx || vy) { this.move(this, vx * sp, vy * sp, this.room); this.ph += dt * 8; if (floor(this.ph) !== this.pf) { this.pf = floor(this.ph); K.beep(this.pf % 2 ? 190 : 160, .03, .018); } }
    const nr = this.cross(this, this.room); if (nr !== this.room) { this.room = nr; K.path = null; K.beep(80, .08, .04, 'triangle', 60); this.ghost = C.v && random() < .16 ? .28 : 0; if (this.ghost) K.hiss(.25, .06, 700); }
    this.ghost = max(0, this.ghost - dt); const r = this.room, R = ROOMS[r]; for (let i = 0; i < 9; i++) this.lamp[i] = max(0, this.lamp[i] - dt);
    if (this.power && !C.lead && this.near(R.l[0] * T + 4, R.l[1] * T + 20, 13) && this.lamp[r] < 11) { if (!this.lamp[r]) K.notes([880, 1320], .07, .1, .045); this.lamp[r] = this.ch > 3 ? 11.5 : 14; }
    const it = !this.has && this.items.find(q => q.r === r && this.near(q.x, q.y, 11)); if (it) { this.items.splice(this.items.indexOf(it), 1); K.notes([523, 659, 784]); if (it.k === 'page') { this.note = { L: PAGES[this.read++], t: 0 }; K.stop(); } else { this.has = it; } }
    if (this.has?.k === 'fuel' && r === 7 && abs(this.x - 80) < 20 && abs(this.y - 82) < 24) { this.has = null; K.notes([110, 147, 196], .12, .2, .07, 'sawtooth'); if (++this.fuelIn > 1) { this.power = true; this.items = C.at.map(q => this.item('disc', q)); for (let i = 0; i < 9; i++) this.lamp[i] = 5; K.notes([196, 262, 330, 392], .1, .3, .05, 'triangle'); } }
    if (this.has?.k === 'disc' && r === 1 && abs(this.x - 80) < 18 && this.y < 84) { this.has = null; this.voices++; K.notes([392, 523, 659, 784], .1, .16, .05, 'triangle'); if (!this.items.length) return this.win(); }
    this.trail.push({ t: this.t, r, x: this.x, y: this.y }); while (this.trail[0].t < this.t - 6) this.trail.shift();
    if (C.pages && this.read && !(this.lamp[r] > 0)) { const q = this.echo(); if (q && q.r === r && this.near(q.x, q.y, 7)) return this.lose(); }
    if (C.lead) return this.guide(dt); if (!C.v) return; e.wait -= dt; if (e.wait <= 0) this.hunt(dt);
    const near = e.room === r && e.wait <= 0; K.drone(near ? .11 : .035, near ? 38 : 46);
  }
  // чужие шаги: ровно твой путь три секунды назад
  echo(d = 3.2) { const t = this.t - d; for (let i = this.trail.length - 1; i >= 0; i--) if (this.trail[i].t <= t) return this.trail[i]; return null; }
  lose() { if (this.has) { this.items.push(this.item(this.has.k, this.has.r)); this.has = null; } this.scare(); }
  hunt(dt) {
    const e = this.her, K = this.K, r = this.room, v = this.C.v + max(0, this.voices - this.C.rec) * 1.1;
    if (e.room === r) {
      if (!e.on) { e.on = 1; K.hiss(.5, .05, 900); } const a = hypot(e.x - this.x, e.y - this.y) || 1;
      if (this.lamp[r] > 0) { if (a < 60) this.move(e, (e.x - this.x) / a * 26 * dt, (e.y - this.y) / a * 26 * dt, r); e.fade = min(1, e.fade + dt * 1.5); if (e.fade >= 1) { const far = [5, 3, 2, 0, ...(this.ch > 2 ? [6, 8] : [])].filter(k => abs(k % 3 - r % 3) + abs(floor(k / 3) - floor(r / 3)) > 1); e.room = far[random() * far.length | 0] ?? 5; e.x = 80; e.y = 74; e.on = 0; e.wait = 5; e.fade = 0; } }
      else { e.fade = max(0, e.fade - dt); this.move(e, (this.x - e.x) / a * v * dt, (this.y - e.y) / a * v * dt, r); this.hs = (this.hs || 0) - dt; if (this.hs < 0) { this.hs = .35 + a / 90; K.beep(58, .16, .10, 'sine', 40); } if (a < 8) this.lose(); }
      return;
    }
    e.on = 0; this.hs2 = (this.hs2 ?? 4) - dt; if (this.hs2 > 0) return; this.hs2 = max(1.9, 4.2 - this.ch * .6) + random() * 2; const dx = r % 3 - e.room % 3, dy = floor(r / 3) - floor(e.room / 3), h = dx && (!dy || random() < .5), nr = e.room + (h ? sign(dx) : sign(dy) * 3); if (nr === r && this.lamp[r] > 0) return;
    const nx = h ? (dx > 0 ? 10 : 150) : 80, ny = h ? 74 : dy > 0 ? 30 : 116; if (nr === r && this.near(nx, ny, 40)) return; e.room = nr; e.x = nx; e.y = ny; e.fade = 0;
  }
  // последняя ночь: она идёт следом, шаг в шаг
  guide(dt) {
    const e = this.her, K = this.K, r = this.room; for (const b of this.blobs) { if (b.r !== r) continue; b.x += b.u * dt; b.y += b.v * dt; if (b.x < 20 || b.x > 140) b.u = abs(b.u) * (b.x < 20 ? 1 : -1); if (b.y < 38 || b.y > 110) b.v = abs(b.v) * (b.y < 38 ? 1 : -1); if (this.near(b.x, b.y, 9)) { this.K.hiss(.8, .1); return this.scare(); } }
    if (!e.with) { if (e.room === r && this.near(e.x, e.y, 18)) { e.with = 1; e.t = this.t; K.notes([330, 392, 494], .16, .3, .04, 'triangle'); } K.drone(.03, 41); return; }
    const q = this.t - e.t > 1.2 ? this.echo(1.2) : null; if (q) { e.x += (q.x - e.x) * (e.room === q.r ? min(1, dt * 8) : 1); e.y += (q.y - e.y) * (e.room === q.r ? min(1, dt * 8) : 1); e.room = q.r; } if (r === 1 && e.room === 1 && this.near(80, 72, 26)) this.win();
  }
  music() { const s = this.st, near = s === 'run' && this.her.room === this.room && this.C.v && this.her.wait <= 0; if (s === 'caught' || s === 'intro') return; this.K.band(SONG, this.voices, s === 'end' ? 1 : this.room === 1 ? .8 : .28, near ? 2 + sin(this.t * 2) * .5 : 0); }
  finale() { this.K.drone(0); this.voices = 9; }

  // ——— картинка ———
  roomPic(r) { const key = r + (this.ch > 2 ? 'b' : ''); if (!this.pics[key]) { const [c, g] = this.K.layer(), wl = (x, y, w, h) => { g.fillStyle = P.p; g.fillRect(x, y, w, h); g.fillStyle = P.n; for (let j = 0; j < h; j += 4) for (let i = (j / 4 % 2) * 4; i < w; i += 8) g.fillRect(x + i, y + j, 7, 3); }, R = ROOMS[r];
    for (let y = 0; y < 14; y++) for (let x = 0; x < 20; x++) { g.fillStyle = R.f[(x + y) % 2]; g.fillRect(x * T, 16 + y * T, T, T); } if (r === 5) { g.fillStyle = P.l; for (let i = 0; i < 24; i++) g.fillRect((i * 47) % 160, 18 + (i * 29) % 100, 1, 1); } if (r > 5) { g.fillStyle = '#5a1418'; for (let i = 0; i < 7; i++) g.fillRect(20 + i * 17 % 118, 40 + i * 31 % 72, 2 + i % 3, 1 + i % 2); }
    if (this.door(r, 'u')) { wl(0, 16, 68, 10); wl(92, 16, 68, 10); } else wl(0, 16, W, 10); if (this.door(r, 'd')) { wl(0, 122, 68, 6); wl(92, 122, 68, 6); } else wl(0, 122, W, 6); for (const [d, x] of [['l', 0], ['r', 154]]) if (this.door(r, d)) { wl(x, 16, 6, 44); wl(x, 84, 6, 44); } else wl(x, 16, 6, H); this.pics[key] = c; }
    this.K.g.drawImage(this.pics[key], 0, 0); }
  goal() { const C = this.C; if (this.has) return this.has.k === 'fuel' ? 'В КОТЕЛЬНУЮ' : 'В СТУДИЮ'; if (C.fuel && !this.power) return 'КАНИСТРЫ ' + this.fuelIn + '/2'; if (C.pages) return 'ЛИСТЫ ' + this.read + '/4'; if (C.lead) return this.her.with ? 'В СТУДИЮ' : 'В АРХИВ'; return 'ПЛАСТИНКИ ' + (this.total - this.items.length) + '/' + this.total; }
  scene() {
    const K = this.K, g = K.g, t = this.t, r = this.room, R = ROOMS[r], e = this.her, C = this.C, lit = this.lamp[r] > 0; this.roomPic(r);
    const D = R.o.map(([k, x, y]) => [y * T + 16 + K.sp[k].height, () => K.put(k, x * T + (k === 'gen' && this.power ? sin(t * 40) * .6 : 0), 16 + y * T)]); D.push([R.l[1] * T + 24, () => K.put(lit ? 'lampOn' : 'lampOff', R.l[0] * T, R.l[1] * T + 16)]);
    const mine = this.items.filter(q => q.r === r); for (const q of mine) D.push([q.y + 4, () => K.put(q.k, q.x - 4, q.y - 4 + floor(sin(t * 4) * 1.4))]); D.push([this.y + 6, () => { K.put(floor(this.ph) % 2 ? 'me' : 'me2', this.x - 4, this.y - 6, this.face < 0); if (this.has) K.put(this.has.k, this.x - 4, this.y - 14); }]);
    const show = e.room === r && (C.lead || C.v && e.wait <= 0), dark = !lit && !C.lead; if (show) D.push([e.y + 6, () => { g.globalAlpha = 1 - e.fade; K.put(C.lead && !e.with ? 'sit' : 'her', e.x - 5 + (random() < .08 ? 1 : 0), e.y - (C.lead && !e.with ? 6 : 10), e.x > this.x); g.globalAlpha = 1; }]);
    const q = C.pages && this.read ? this.echo() : null; if (q && q.r === r) D.push([q.y + 6, () => { g.globalAlpha = lit ? .15 : .8; K.put('her', q.x - 5 + (random() * 3 | 0) - 1, q.y - 10); g.globalAlpha = 1; }]); D.sort((a, b) => a[0] - b[0]).forEach(z => z[1]());
    if (this.ghost) K.put('her', 75, 34); for (const b of this.blobs) if (b.r === r) for (let i = 0; i < 34; i++) { const v = 90 + random() * 160 | 0; K.rect(b.x - 8 + random() * 15, b.y - 8 + random() * 15, 2, 1, `rgb(${v},${v},${v})`); }
    const cuts = [[this.x, this.y - 2, 38]]; if (r === 1) cuts.push([80, 62, 14 + min(9, this.voices) * 3]); if (r === 7 && this.power) cuts.push([80, 80, 26]); for (const z of mine) cuts.push([z.x, z.y, 11]); for (const b of this.blobs) if (b.r === r) cuts.push([b.x, b.y, 14]); if (C.lead && show) cuts.push([e.x, e.y - 2, 16]); if (this.ghost) cuts.push([80, 42, 18]);
    K.dark(lit ? min(.86, .10 + max(0, 2 - this.lamp[r]) * .4) : .82, cuts); if (dark) for (const z of [show && [e.x, e.y, e.fade], q && q.r === r && [q.x, q.y, .3]]) if (z && random() > .06) { g.globalAlpha = 1 - z[2]; K.rect(z[0] - 2, z[1] - 8, 1, 2, P.c); K.rect(z[0] + 1, z[1] - 8, 1, 2, P.c); g.globalAlpha = 1; }
    const close = show && dark ? max(0, 1 - hypot(e.x - this.x, e.y - this.y) / 70) : 0; K.bar(close > .3 && random() < .5 ? 'ОНА ЗДЕСЬ' : R.n, this.goal()); if (this.ch === 0 && this.age < 6) K.text('ИЩИ СВЕТЯЩИЕСЯ ПЛАСТИНКИ', 80, 113, P.s); if (this.ch === 1 && this.age < 6) K.text('ПОДОЙДИ К ЛАМПЕ: ЗАЖЖЕТСЯ', 80, 113, P.s); K.noise(close);
    if (this.note) { K.rect(14, 24, 132, 90, '#d9cfb4'); K.rect(16, 26, 128, 86, '#efe6cc'); let n = floor(this.note.t * 26); this.note.L.forEach((s, i) => { K.text(s.slice(0, max(0, n)), 80, 34 + i * 13, i ? '#3a2f2a' : '#8a1f24'); n -= s.length; }); if (n > 0 && floor(t * 2) % 2) K.text('E', 136, 102, '#8a1f24'); }
  }
  ending(a) { const K = this.K, t = this.t; this.roomPic(1); for (const [k, x, y] of ROOMS[1].o) K.put(k, x * T, 16 + y * T); K.put('sit', 62, 74); K.put(floor(t * 3) % 2 ? 'me' : 'me2', 84, 74); for (let i = 0; i < 6; i++) { const q = (t * .35 + i / 6) % 1; K.g.globalAlpha = 1 - q; K.text('.', 78 + sin(t * 2 + i * 2) * 16, 56 - q * 26, [P.y, P.o, P.l][i % 3]); K.g.globalAlpha = 1; } K.rect(0, 0, W, 17, P.k); this.lines(['ОНА НЕ ОХОТИЛАСЬ.', 'ОНА ЖДАЛА, КОГДА РАДИО', 'СНОВА ВКЛЮЧАТ.'], a, 101); if (a > 9) K.text('ТЕПЕРЬ СЛЫШНО ДО МОРЯ', 80, 5, P.y); if (a > 13 && a < 13.2) { K.put('her', 130, 40); K.put('her', 20, 44); } }
}
