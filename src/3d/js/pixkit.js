// Набор для пиксельных историй: палитра, шрифт, спрайты, звук, темнота, путь по щелчку и общий ход истории.
const { min, max, abs, floor, sin, random, hypot } = Math;
export const W = 160, H = 128, T = 8, P = { k: '#07060c', d: '#17131f', n: '#2a2438', p: '#4a3a5e', b: '#6b4a35', w: '#a87848', r: '#c23a3a', o: '#e8842c', y: '#ffd45a', c: '#fff3d0', g: '#3f8f5a', s: '#5a86a8', l: '#a8d8e8', x: '#0c0a14' };
// шрифт 5×7: строка буквы записана одной цифрой в системе из 32 знаков
const GL = 'Аehhvhhh Бvgguhhu Вuhhuhhu Гvgggggg Д6aaaavh Еvgguggv Ёvgguggv Жlle4ell Зeh161he Иhhjlphh Й4hjlphh Кhikokih Л799999h Мhrllhhh Нhhhvhhh Оehhhhhe Пvhhhhhh Рuhhuggg Сehggghe Тv444444 Уhhhf11e Ф4elle44 Хhha4ahh Цiiiiiv1 Чhhhf111 Шllllllv Щlllllv1 Ъo88e99e Ыhhhpllp Ьggguhhu Эeh171he Юilltlli Яfhhf59h 0ehjlphe 14c4444e 2eh1248v 3eh161he 426aiv22 5vgu11he 668guhhe 7v124444 8ehhehhe 9ehhf12c .00000cc ,0000c48 !4444404 ?eh12404 -000e000 :0cc0cc0 Aehhvhhh Evgguggv Duhhhhhu Whhhllla Sfgge11u /11248gg <0248420 >0842480'.split(' ').reduce((o, s) => (o[s[0]] = [...s.slice(1)].map(c => parseInt(c, 32)), o), {});
export const has = s => [...s.toUpperCase()].every(c => c === ' ' || GL[c]);
const SPR = {
  me: ['...yy...', '..yccy..', '.yccccy.', '.ykcckY.'.replace('Y', 'y'), '.yccccy.', '..yccy..', '..wwww..', '.wwwwww.', '.w.ww.w.', '..w..w..'],
  me2: ['...yy...', '..yccy..', '.yccccy.', '.ykccky.', '.yccccy.', '..yccy..', '..wwww..', '.wwwwww.', '.w.ww.w.', '...ww...'],
  her: ['...xxxx...', '..xxxxxx..', '..xcxxcx..', '..xcxxcx..', '..xxxxxx..', '...xxxx...', '..xxxxxx..', '.xxxxxxxx.', '.xxxxxxxx.', '.xxxxxxxx.', '.x.xxxx.x.', '.x.xxxx.x.', '...xxxx...', '...x..x...', '...x..x...'],
  sit: ['..........', '...xxxx...', '..xxxxxx..', '..xcxxcx..', '..xxxxxx..', '...xxxx...', '..xxxxxx..', '.xxxxxxxx.', '.xxxxxxxxx', '..xxxxxxxx'],
  disc: ['..kkkk..', '.kknnkk.', 'kknrrnkk', 'knryyrnk', 'knryyrnk', 'kknrrnkk', '.kknnkk.', '..kkkk..'],
  lampOff: ['..pppp..', '.pppppp.', 'pppppppp', '...nn...', '...nn...', '...nn...', '..nnnn..', '.nnnnnn.'], lampOn: ['..yyyy..', '.yccccy.', 'yccccccy', '...ww...', '...ww...', '...ww...', '..wwww..', '.wwwwww.'],
  desk: ['bbbbbbbbbbbbbbbb', 'wwwwwwwwwwwwwwww', 'bnnnbbbbbbbbnnnb', 'bnynbbbbbbbbnynb', 'bnnnbbbbbbbbnnnb', 'b..............b', 'b..............b', 'b..............b'],
  shelf: ['bbbbbbbbbbbbbbbb', 'brsgyorsgpyrsgob', 'brsgyorsgpyrsgob', 'bwwwwwwwwwwwwwwb', 'bgoyrsgposyrgosb', 'bgoyrsgposyrgosb', 'bwwwwwwwwwwwwwwb', 'bbbbbbbbbbbbbbbb'],
  rack: ['nnnnnnnn', 'nkrkgkkn', 'nnnnnnnn', 'nkkkkykn', 'nnnnnnnn', 'nklklkkn', 'nnnnnnnn', 'nkkkkkkn', 'nnnnnnnn', 'nkgkgkrn', 'nnnnnnnn', 'nkkkkkkn', 'nnnnnnnn', 'n......n', 'n......n', 'n......n'],
  box: ['wwwwwwww', 'wbbwwbbw', 'wwwwwwww', 'bwwwwwwb', 'bwwbbwwb', 'bwwwwwwb', 'bwwwwwwb', 'bbbbbbbb'], plant: ['.g...g..', '..g.g.g.', 'g.ggg.g.', '.ggggg..', '..ggg...', '..www...', '..www...', '..bbb...'],
  mast: ['...rr...', '...ll...', '...ss...', '..sssl..', '...ss...', '..sssl..', '...ss...', '.ssssll.', '...ss...', '.ssssll.', 's.ssss.l', '.ssssll.', 's.ssss.l', 'ssssslll', 's..ss..l', 's..ss..l'],
  deck: ['bbbbbbbbbbbbbbbb', 'bnnnnnnnnnnnnlnb', 'bnkkkkkknnnnlnnb', 'bkknrrnkknnlnnnb', 'bkkryyrkknlnnnnb', 'bkkryyrkklnnnynb', 'bkknrrnkknnnnynb', 'bnkkkkkknnnnnnnb', 'bbbbbbbbbbbbbbbb', 'bwwwwwwwwwwwwwwb', 'b..............b', 'b..............b'] };
export const hz = n => 440 * 2 ** ((n - 69) / 12);

export class Kit {
  constructor(G) {
    this.G = G; [this.c, this.g] = this.layer(); [this.lc, this.lg] = this.layer(); this.sp = {}; this.add(SPR);
    this.t = 0; this.k = [0, 0, 0, 0]; this.path = null; this.shake = 0;
  }
  layer() { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; }
  add(S) { for (const k in S) this.sp[k] ||= this.bake(S[k]); }
  bake(S) { const w = max(...S.map(s => s.length)), c = document.createElement('canvas'); c.width = w; c.height = S.length; const g = c.getContext('2d'); S.forEach((s, y) => [...s].forEach((q, x) => { if (P[q]) { g.fillStyle = P[q]; g.fillRect(x, y, 1, 1); } })); return c; }

  // ——— рисование ———
  text(s, x, y, col = P.c, mid = 1, k = 1) { const g = this.g; s = String(s).toUpperCase(); if (mid) x -= floor(s.length * 6 * k / 2); g.fillStyle = col; for (const q of s) { const m = GL[q]; if (m) m.forEach((r, j) => { for (let i = 0; i < 5; i++) if (r >> (4 - i) & 1) g.fillRect(x + i * k, y + j * k, k, k); }); x += 6 * k; } }
  typed(L, y, age, dy = 12, first = P.y) { let n = floor(age * 22); L.forEach((s, i) => { this.text(s.slice(0, max(0, n)), 80, y + i * dy + (i ? 5 : 0), i ? P.c : first); n -= s.length + 5; }); return n >= 0; }
  put(k, x, y, flip) { const g = this.g, c = this.sp[k]; x = Math.round(x); y = Math.round(y); if (flip) { g.save(); g.translate(x + c.width, y); g.scale(-1, 1); g.drawImage(c, 0, 0); g.restore(); } else g.drawImage(c, x, y); }
  rect(x, y, w, h, c) { this.g.fillStyle = c; this.g.fillRect(Math.round(x), Math.round(y), w, h); }
  // темнота ступенями; cuts: [x, y, радиус]
  dark(a, cuts, y0 = 16) { const L = this.lg; L.globalCompositeOperation = 'source-over'; L.clearRect(0, 0, W, H); L.fillStyle = `rgba(4,3,10,${a})`; L.fillRect(0, y0, W, H); L.globalCompositeOperation = 'destination-out'; for (const [x, y, R] of cuts) for (let i = 0; i < 4; i++) { L.fillStyle = `rgba(0,0,0,${[.35, .4, .5, .8][i]})`; L.beginPath(); L.arc(Math.round(x), Math.round(y), max(0, R * (1 - i * .2) + sin(this.t * 9 + i) * .6), 0, 7); L.fill(); } this.g.drawImage(this.lc, 0, 0); }
  // помехи: k от 0 до 1
  noise(k) { const g = this.g; for (let i = 0; i < k * 40; i++) { const v = 60 + random() * 120 | 0; g.fillStyle = `rgba(${v},${v},${v + 20},.7)`; g.fillRect(random() * W | 0, random() * H | 0, 3 + random() * 8 | 0, 1); } if (random() < .010 + k * .10) { const y = random() * 110 | 0, h = 3 + random() * 9 | 0; g.drawImage(this.c, 0, y, W, h, (random() * 8 | 0) - 4, y, W, h); } }
  bar(name, right) { this.rect(0, 0, W, 16, P.k); this.text(name, 4, 5, P.y, 0); if (right) this.text(right, 142 - right.length * 6, 5, P.c, 0); this.rect(150, 5, 2, 7, P.s); this.rect(154, 5, 2, 7, P.s); }
  // лицо крупно: у каждой твари своё
  face(kind, a) {
    const g = this.g, j = () => (random() - .5) * 3 | 0, z = 1 + min(1, a * 5) * .6, X = (x, w) => [80 + (x - w / 2) * z + j(), w * z], R = (x, y, w, h, c) => { const [u, v] = X(x, w); this.rect(u, 64 + y * z + j(), v, h * z, c); };
    this.rect(0, 0, W, H, '#050308'); for (let i = 0; i < 260; i++) { const v = random() * 70 | 0; this.rect(random() * W, random() * H, 2, 1, `rgb(${v + (kind === 'depth' ? 0 : 12)},${v},${v + 10})`); }
    if (kind === 'her') { for (let i = 0; i < 9; i++) R(0, -30 + i * 7, 26 + 14 * sin(i / 9 * 3.1), 8, i % 2 ? '#c9c3cf' : '#bdb6c6'); for (const s of [-1, 1]) { R(s * 9, -16, 9, 15, '#000'); R(s * 9, -2, 2, 26, '#1a0d12'); R(s * 9, -9, 2, 2, '#fff'); } R(0, 9, 11, 22, '#000'); for (let i = -2; i < 3; i++) R(i * 2.4, 8, 1, 24, '#8d8595'); R(0, -36, 48, 8, '#0a0710'); for (const s of [-1, 1]) R(s * 23, -34, 8, 74, '#0a0710'); }
    else if (kind === 'ctrl') { R(0, -44, 48, 12, '#141a2c'); R(0, -33, 58, 4, '#0a0e1a'); R(0, -38, 8, 5, P.y); for (let i = 0; i < 9; i++) R(0, -29 + i * 7, 36 - abs(i - 3) * 2, 8, '#a79c8e'); for (let i = 0; i < 7; i++) R(-15 + i * 5, 12 + abs(i - 3) * -1.5, 4, 9, i % 2 ? '#e9e2cf' : '#d8ceb4'); R(0, 9, 36, 2, '#1a0808'); R(0, 21, 34, 2, '#1a0808'); for (const s of [-1, 1]) { R(s * 9, -20, 11, 3, '#5a5048'); R(s * 9, -17, 9, 2, '#1a0808'); } }
    else if (kind === 'depth') { R(0, -14, 76, 22, '#07141c'); for (const s of [-1, 1]) { R(s * 20, -20, 20, 18, '#d9f2d0'); R(s * 20, -16, 5, 11, '#000'); } R(0, 12, 74, 30, '#02060a'); for (let i = -6; i < 7; i++) { R(i * 5.6, 10, 2, 7 + abs(i * 3 % 5), '#cfe0d2'); R(i * 5.6 + 2, 32 - abs(i * 7 % 4), 2, 9, '#cfe0d2'); } }
    else { for (let i = 0; i < 12; i++) R(j() * 2, -36 + i * 6, 40, 5, i % 3 ? '#7a2f35' : '#c9b8a8'); for (const s of [-1, 1]) { R(s * 10, -16, 14, 14, '#000'); R(s * 10, -11, 4, 4, '#fff'); } for (let i = 0; i < 8; i++) R(0, 10 + i * 3, 26 - i * 2 + j() * 2, 2, i % 2 ? '#000' : '#2a0a0e'); }
  }

  // ——— звук ———
  get ac() { const c = this.G.snd.ctx; return c && c.state === 'running' ? c : null; }
  beep(f, d, v = .05, ty = 'square', f1 = f, at = 0) { const c = this.ac; if (!c) return; const t = max(c.currentTime, at || 0), o = c.createOscillator(), g = c.createGain(); o.type = ty; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(max(20, f1), t + d); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(1e-4, t + d); o.connect(g).connect(this.G.snd.out); o.start(t); o.stop(t + d + .01); }
  notes(L, dt = .08, d = .1, v = .05, ty = 'square') { const n = this.ac?.currentTime || 0; L.forEach((f, i) => this.beep(f, d, v, ty, f, n + i * dt)); }
  hiss(d, v, f = 3000) { const c = this.ac; if (!c) return; if (!this.nb) { const n = c.sampleRate, b = this.nb = c.createBuffer(1, n, n), p = b.getChannelData(0); let h = 0; for (let i = 0; i < n; i++) { if (i % 6 === 0) h = random() * 2 - 1; p[i] = h; } } const o = c.createBufferSource(), g = c.createGain(), b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = .6; o.buffer = this.nb; o.loop = true; g.gain.setValueAtTime(v, c.currentTime); g.gain.exponentialRampToValueAtTime(1e-4, c.currentTime + d); o.connect(b).connect(g).connect(this.G.snd.out); o.start(0, random()); o.stop(c.currentTime + d); }
  scream(kind) { const f = { her: 620, ctrl: 240, depth: 90, tape: 900 }[kind] || 400; this.hiss(1.5, .20, f * 3); for (const q of [1, 1.06, 1.41, 1.5]) this.beep(f * q, 1.1, .055, 'sawtooth', f * q * .35); this.beep(55, 1.4, .14, 'sine', 28); }
  // гул под сценой: два расстроенных голоса; v = 0 гасит
  drone(v, f = 46) { const c = this.ac; if (!c) return; if (!this.dr) { if (!v) return; const g = c.createGain(), l = c.createBiquadFilter(), o = [1, 1.013, 1.498].map(() => c.createOscillator()); l.type = 'lowpass'; l.frequency.value = 220; g.gain.value = 0; o.forEach(q => { q.type = 'sawtooth'; q.connect(l); q.start(); }); l.connect(g).connect(this.G.snd.out); this.dr = { g, o }; } this.dr.g.gain.setTargetAtTime(v, c.currentTime, .4); this.dr.o.forEach((q, i) => q.frequency.setTargetAtTime(f * [1, 1.013, 1.498][i], c.currentTime, .5)); }
  silence() { const d = this.dr; this.dr = null; this.nx = 0; if (d) { const c = this.G.snd.ctx; try { d.g.gain.setTargetAtTime(0, c.currentTime, .05); d.o.forEach(o => o.stop(c.currentTime + .4)); } catch { } } }
  // мелодия по шагам; n слоёв из восьми, detune сползает вниз в страшных местах
  band(S, n, v = 1, sag = 0) { const c = this.ac; if (!c || !n) { this.nx = 0; return; } if (!this.nx || this.nx < c.currentTime - .3) { this.nx = c.currentTime + .05; this.bi ||= 0; } const h = q => hz(q - sag); while (this.nx < c.currentTime + .14) { const i = this.bi++, b = S.bass[floor(i / 8) % S.bass.length], a = this.nx; if (i % 2 === 0) this.beep(h(b), .22, .06 * v, 'triangle', h(b), a); if (n > 1 && i % 4 === 2) this.beep(1400, .03, .012 * v, 'square', 700, a); if (n > 2) { const f = h(b + 12 + S.arp[i % S.arp.length]); this.beep(f, .10, .016 * v, 'square', f, a); } if (n > 4 && i % 8 === 0) this.beep(150, .12, .09 * v, 'sine', 45, a); const L = S.lead[i % S.lead.length]; if (n > 5 && L) this.beep(h(L), .30, .030 * v, 'square', h(L), a); if (n > 7 && L) this.beep(h(L + 12), .22, .012 * v, 'triangle', h(L + 12), a); this.nx += S.step; } }

  // ——— управление: клавиши или путь, проложенный по щелчку ———
  stop() { this.path = null; this.k.fill(0); }
  // куда идти сейчас: [vx, vy] длиной до 1
  steer(x, y, dt) {
    const [l, d, u, r] = this.k, vx = r - l, vy = d - u; if (vx || vy) { this.path = null; const q = vx && vy ? .72 : 1; return [vx * q, vy * q]; }
    const p = this.path; if (!p) return [0, 0]; while (p.length && hypot(p[0][0] - x, p[0][1] - y) < 1.4) p.shift(); if (!p.length) { this.path = null; return [0, 0]; }
    if (hypot(x - p.x, y - p.y) < .05) { if ((p.st = (p.st || 0) + dt) > .5) { this.path = null; return [0, 0]; } } else p.st = 0; p.x = x; p.y = y; const a = p[0][0] - x, b = p[0][1] - y, L = hypot(a, b); return [a / L, b / L]; }
}
// путь по сетке в 4 точки: free(x, y) говорит, можно ли там стоять. Если в саму цель нельзя, ведёт к ближайшему месту
export function route(free, x0, y0, x1, y1) {
  const w = 41, id = (x, y) => y * w + x, sx = Math.round(x0 / 4), sy = Math.round(y0 / 4), from = new Int32Array(w * 33).fill(-1), Q = [[sx, sy]]; from[id(sx, sy)] = id(sx, sy); let best = Q[0], bd = 1e9;
  for (let i = 0; i < Q.length; i++) { const [x, y] = Q[i], d = hypot(x * 4 - x1, y * 4 - y1); if (d < bd) { bd = d; best = Q[i]; } if (d < 2.9) break; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + a, v = y + b; if (u < 0 || u > 40 || v < 4 || v > 32 || from[id(u, v)] >= 0 || !free(u * 4, v * 4)) continue; from[id(u, v)] = id(x, y); Q.push([u, v]); } }
  const p = []; let c = id(...best); while (from[c] !== c) { p.unshift([c % w * 4, floor(c / w) * 4]); c = from[c]; } return p;
}

// ——— общий ход любой истории: вступление, игра, испуг, победа, развязка ———
export class Story {
  constructor(K) { this.K = K; this.t = 0; this.st = 'intro'; this.t0 = 0; }
  get age() { return this.t - this.t0; }
  get C() { return this.CH[this.ch]; }
  go(s) { this.st = s; this.t0 = this.t; this.full = 0; this.K.path = null; }
  begin(ch) { this.ch = ch; this.falls = 0; this.K.stop(); this.setup(); this.go('intro'); this.K.beep(110, .6, .06, 'triangle', 55); }
  // тварь добралась: лицо, потом снова в игру
  scare() { if (this.st !== 'run') return; this.go('caught'); this.falls++; this.K.scream(this.FACE); this.K.drone(0); }
  win() { if (this.st !== 'run') return; this.go('won'); this.K.done(this.id, this.ch); this.K.notes([523, 659, 784, 1047], .09, .14, .05, 'triangle'); }
  act() { if (this.st === 'run') return this.doAct(); if (this.st === 'intro') { if (this.full || this.age > 9) this.go('run'); else if (this.age > .25) this.t0 = -99; return; } if (this.st === 'end' && this.age > 5) this.K.home(); }
  tap(x, y) { if (this.st === 'run') this.point(x, y); else this.act(); }
  step(dt) { this.t += dt; const a = this.age, s = this.st; if (s === 'run') this.run(dt); else if (s === 'intro') { if (this.full && this.K.k.some(Boolean) && a > 1) this.go('run'); } else if (s === 'caught') { if (a > 1.9) { this.recover(); this.go('run'); } } else if (s === 'won' && a > 2.8) { if (this.ch + 1 < this.CH.length) this.begin(this.ch + 1); else { this.go('end'); this.finale?.(); } } this.music?.(dt); }
  draw() {
    const K = this.K, s = this.st, a = this.age; if (s === 'intro') { this.full = K.typed(this.C.t, 26, a); if (this.full && floor(this.t * 2) % 2) K.text('E - ДАЛЬШЕ', 80, 116, P.s); K.noise(.02); return; }
    if (s === 'caught') { a < 1.05 ? K.face(this.FACE, a) : (K.rect(0, 0, W, H, P.k), K.noise(max(0, 1.6 - a)), a > 1.25 && K.text(this.LOST, 80, 60, P.r)); return; }
    if (s === 'end') return this.ending(a); this.scene(); if (s === 'won') { K.rect(0, 0, W, H, `rgba(7,6,12,${min(.86, a)})`); K.text(this.C.w, 80, 60, P.y); }
  }
  // последние строки: печатаются внизу поверх картины
  lines(L, a, y = 100) { const K = this.K; K.rect(0, y - 3, W, H, P.k); let n = floor(max(0, a - 1) * 14); L.forEach((s, i) => { K.text(s.slice(0, max(0, n)), 80, y + i * 9, i ? P.c : P.y); n -= s.length + 8; }); if (n > 0 && floor(this.t * 2) % 2) K.text('E', 154, 119, P.s); }
}
