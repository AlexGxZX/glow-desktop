//! Обработка звука после декодера: предусиление, параметрический эквалайзер
//! (свои полосы и профиль наушников AutoEQ), кроссфид, моно, баланс, ночной режим
//! (компрессор), лимитер.
//! Фильтры — классические биквады (RBJ Audio EQ Cookbook), как у BiquadFilterNode в браузере.

use super::place::{Places, Spatial, Verb};
use super::road::Road;
use serde::Deserialize;
use std::collections::VecDeque;
use std::f64::consts::PI;

/// Больше полос не нужно: у AutoEQ до 10, плюс свои.
pub const EQ_MAX: usize = 40;

/// Полоса эквалайзера из JS: тип (`peak`, `low`, `high`, `lp`, `hp`), частота, усиление, добротность.
#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct EqBand {
    pub t: String,
    pub f: f64,
    pub g: f64,
    pub q: f64,
}

fn kind_of(t: &str) -> u8 {
    match t {
        "low" => 0,
        "high" => 2,
        "lp" => 3,
        "hp" => 4,
        _ => 1,
    }
}

#[derive(Clone, Copy, Default)]
pub(super) struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    /// Состояние (транспонированная прямая форма II) для левого и правого канала.
    pub(super) z: [[f64; 2]; 2],
    pub(super) on: bool,
    kind: u8,
}

impl Biquad {
    /// kind: 0 — полка снизу, 1 — пик, 2 — полка сверху, 3 — срез высоких (lowpass),
    /// 4 — срез низких (highpass).
    pub(super) fn set(&mut self, kind: u8, f: f64, gain_db: f64, q: f64, rate: f64) {
        let cut = kind >= 3;
        if (!cut && gain_db.abs() < 1e-3) || f >= rate / 2.0 || f <= 0.0 {
            self.on = false;
            self.z = [[0.0; 2]; 2];
            return;
        }
        let q = q.clamp(0.1, 30.0);
        let a = 10f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * f / rate;
        let (sn, cs) = w0.sin_cos();
        let al = sn / (2.0 * q);
        let (b0, b1, b2, a0, a1, a2);
        match kind {
            0 => {
                // lowshelf; Q = 0,707 даёт тот же наклон S = 1, что был у 10 полос
                let sa = 2.0 * a.sqrt() * al;
                b0 = a * ((a + 1.0) - (a - 1.0) * cs + sa);
                b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cs);
                b2 = a * ((a + 1.0) - (a - 1.0) * cs - sa);
                a0 = (a + 1.0) + (a - 1.0) * cs + sa;
                a1 = -2.0 * ((a - 1.0) + (a + 1.0) * cs);
                a2 = (a + 1.0) + (a - 1.0) * cs - sa;
            }
            2 => {
                // highshelf
                let sa = 2.0 * a.sqrt() * al;
                b0 = a * ((a + 1.0) + (a - 1.0) * cs + sa);
                b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cs);
                b2 = a * ((a + 1.0) + (a - 1.0) * cs - sa);
                a0 = (a + 1.0) - (a - 1.0) * cs + sa;
                a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cs);
                a2 = (a + 1.0) - (a - 1.0) * cs - sa;
            }
            3 => {
                // lowpass
                b0 = (1.0 - cs) / 2.0;
                b1 = 1.0 - cs;
                b2 = (1.0 - cs) / 2.0;
                a0 = 1.0 + al;
                a1 = -2.0 * cs;
                a2 = 1.0 - al;
            }
            4 => {
                // highpass
                b0 = (1.0 + cs) / 2.0;
                b1 = -(1.0 + cs);
                b2 = (1.0 + cs) / 2.0;
                a0 = 1.0 + al;
                a1 = -2.0 * cs;
                a2 = 1.0 - al;
            }
            _ => {
                // peaking
                b0 = 1.0 + al * a;
                b1 = -2.0 * cs;
                b2 = 1.0 - al * a;
                a0 = 1.0 + al / a;
                a1 = -2.0 * cs;
                a2 = 1.0 - al / a;
            }
        }
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
        self.on = true;
    }

    #[inline]
    pub(super) fn run(&mut self, c: usize, x: f64) -> f64 {
        let z = &mut self.z[c];
        let y = self.b0 * x + z[0];
        z[0] = self.b1 * x - self.a1 * y + z[1];
        z[1] = self.b2 * x - self.a2 * y;
        y
    }
}

/// Кроссфид для наушников по схеме Бауэра (как bs2b): в каждое ухо подмешивается
/// задержанный и приглушённый низ другого канала — звук перестаёт «сидеть в голове».
#[derive(Default)]
struct Crossfeed {
    on: bool,
    a0_lo: f64,
    b1_lo: f64,
    a0_hi: f64,
    a1_hi: f64,
    b1_hi: f64,
    gain: f64,
    lo: [f64; 2],
    hi: [f64; 2],
    asis: [f64; 2],
}

impl Crossfeed {
    /// `fcut` — частота среза, Гц; `feed` — уровень подмешивания, дБ.
    fn set(&mut self, level: u8, rate: f64) {
        let (fcut, feed) = match level {
            1 => (700.0, 4.5),
            2 => (700.0, 6.0),
            3 => (650.0, 9.5),
            _ => {
                self.on = false;
                return;
            }
        };
        let gb_lo = feed * -5.0 / 6.0 - 3.0;
        let gb_hi = feed / 6.0 - 3.0;
        let g_lo = 10f64.powf(gb_lo / 20.0);
        let g_hi = 1.0 - 10f64.powf(gb_hi / 20.0);
        let fc_hi = fcut * 2f64.powf((gb_lo - 20.0 * g_hi.log10()) / 12.0);
        let x = (-2.0 * PI * fcut / rate).exp();
        self.b1_lo = x;
        self.a0_lo = g_lo * (1.0 - x);
        let x = (-2.0 * PI * fc_hi / rate).exp();
        self.b1_hi = x;
        self.a0_hi = 1.0 - g_hi * (1.0 - x);
        self.a1_hi = -x;
        self.gain = 1.0 / (1.0 - g_hi + g_lo);
        if !self.on {
            self.lo = [0.0; 2];
            self.hi = [0.0; 2];
            self.asis = [0.0; 2];
        }
        self.on = true;
    }

    #[inline]
    fn run(&mut self, l: f64, r: f64) -> (f64, f64) {
        let x = [l, r];
        for c in 0..2 {
            self.lo[c] = self.a0_lo * x[c] + self.b1_lo * self.lo[c];
            self.hi[c] = self.a0_hi * x[c] + self.a1_hi * self.asis[c] + self.b1_hi * self.hi[c];
            self.asis[c] = x[c];
        }
        (
            (self.hi[0] + self.lo[1]) * self.gain,
            (self.hi[1] + self.lo[0]) * self.gain,
        )
    }
}

/// Ночной режим: компрессор сжимает разницу между тихим и громким (порог −30 дБ, 4:1)
/// и поднимает тихое, чтобы шёпот было слышно, а взрывы не будили соседей.
struct Night {
    on: bool,
    env: f32,
    gain: f32,
    att: f32,
    rel: f32,
    g_att: f32,
    g_rel: f32,
}

const NIGHT_THR: f32 = -30.0;
const NIGHT_RATIO: f32 = 4.0;
const NIGHT_MAKEUP: f32 = 12.0;

impl Night {
    fn new() -> Self {
        Night {
            on: false,
            env: 0.0,
            gain: 1.0,
            att: 0.0,
            rel: 0.0,
            g_att: 0.0,
            g_rel: 0.0,
        }
    }

    fn set_rate(&mut self, r: f32) {
        self.att = (-1.0 / (0.005 * r)).exp();
        self.rel = (-1.0 / (0.08 * r)).exp();
        self.g_att = (-1.0 / (0.010 * r)).exp();
        self.g_rel = (-1.0 / (0.300 * r)).exp();
    }

    #[inline]
    fn run(&mut self, l: f32, r: f32) -> f32 {
        let peak = l.abs().max(r.abs());
        let k = if peak > self.env { self.att } else { self.rel };
        self.env = peak + k * (self.env - peak);
        let db = 20.0 * self.env.max(1e-6).log10();
        // Совсем тихое (паузы, шум) не тянем вверх.
        let target_db = if db < -50.0 {
            NIGHT_MAKEUP * ((db + 70.0) / 20.0).clamp(0.0, 1.0)
        } else if db > NIGHT_THR {
            NIGHT_MAKEUP - (db - NIGHT_THR) * (1.0 - 1.0 / NIGHT_RATIO)
        } else {
            NIGHT_MAKEUP
        };
        let target = 10f32.powf(target_db / 20.0);
        let k = if target < self.gain {
            self.g_att
        } else {
            self.g_rel
        };
        self.gain = target + k * (self.gain - target);
        self.gain
    }
}

/// Лимитер для большого усиления (1.38.1, от +12 до +45 дБ). Смотрит на 15 мс вперёд, поэтому
/// громкость опускается до удара, а не после, и ни один отсчёт не выходит за потолок. Держит
/// уровень дольше полупериода самого низкого баса — волна не сминается, и хрипа нет.
struct Wall {
    /// Доля в общем звуке, 0…1: включается и выключается плавно, без щелчка.
    mix: f32,
    len: usize,
    hold: u64,
    rel: f32,
    /// Задержанный звук и усиления за последние `len` отсчётов.
    wait: Vec<[f32; 2]>,
    gains: Vec<f64>,
    sum: f64,
    /// Пики окна удержания по убыванию: (номер отсчёта, пик).
    peaks: VecDeque<(u64, f32)>,
    env: f32,
    n: u64,
}

/// Потолок лимитера: −1 дБ.
const WALL: f32 = 0.891;
/// Усиление, выше которого он нужен: +12 дБ.
const WALL_FROM: f32 = 3.99;

impl Wall {
    fn new(rate: f32) -> Self {
        let len = ((rate * 0.015) as usize).max(1);
        let hold = len + (rate * 0.022) as usize;
        Wall {
            mix: 0.0,
            len,
            hold: hold as u64,
            rel: (-1.0 / (0.4 * rate)).exp(),
            wait: vec![[0.0; 2]; len],
            gains: vec![1.0; len],
            sum: len as f64,
            peaks: VecDeque::with_capacity(hold + 1),
            env: 0.0,
            n: 0,
        }
    }

    /// Начать с чистого листа: старый звук в задержке не должен прозвучать.
    fn clear(&mut self) {
        self.wait.fill([0.0; 2]);
        self.gains.fill(1.0);
        self.sum = self.len as f64;
        self.peaks.clear();
        self.env = 0.0;
        self.n = 0;
    }

    #[inline]
    fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let peak = l.abs().max(r.abs());
        while self.peaks.back().map_or(false, |p| p.1 <= peak) {
            self.peaks.pop_back();
        }
        self.peaks.push_back((self.n, peak));
        while self.peaks.front().map_or(false, |p| p.0 + self.hold <= self.n) {
            self.peaks.pop_front();
        }
        let top = self.peaks.front().map_or(peak, |p| p.1);
        self.env = top.max(self.env * self.rel);
        let g = (WALL / self.env.max(WALL)) as f64;
        let i = (self.n % self.len as u64) as usize;
        if i == 0 {
            // Ошибка округления не копится: раз в 15 мс сумма считается заново.
            self.gains[0] = g;
            self.sum = self.gains.iter().sum();
        } else {
            self.sum += g - self.gains[i];
            self.gains[i] = g;
        }
        self.wait[i] = [l, r];
        self.n += 1;
        let out = self.wait[(self.n % self.len as u64) as usize];
        let k = (self.sum / self.len as f64) as f32;
        (
            (out[0] * k).clamp(-WALL, WALL),
            (out[1] * k).clamp(-WALL, WALL),
        )
    }
}

/// Динамик старого телевизора (2.0, сцена VHS): моно, узкая полоса, лёгкий перегруз, плавание ленты.
struct Tv {
    on: bool,
    /// Доля «телевизора» в звуке: 0…1, меняется за 60 мс, чтобы включение не щёлкало.
    mix: f32,
    rate: f64,
    pre: [Biquad; 3],
    post: [Biquad; 2],
    line: Vec<f32>,
    at: usize,
    phase: f64,
}

impl Tv {
    fn new(rate: f64) -> Self {
        let mut t = Tv {
            on: false,
            mix: 0.0,
            rate,
            pre: [Biquad::default(); 3],
            post: [Biquad::default(); 2],
            line: vec![0.0; (rate * 0.02) as usize + 4],
            at: 0,
            phase: 0.0,
        };
        t.pre[0].set(4, 150.0, 0.0, 0.707, rate);
        t.pre[1].set(1, 330.0, 4.0, 1.1, rate);
        t.pre[2].set(1, 2300.0, 4.5, 1.0, rate);
        t.post[0].set(3, 5600.0, 0.0, 0.707, rate);
        t.post[1].set(3, 7200.0, 0.0, 0.707, rate);
        t
    }

    fn active(&self) -> bool {
        self.on || self.mix > 0.0
    }

    fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let up = 1.0 / (0.06 * self.rate as f32);
        self.mix = (self.mix + if self.on { up } else { -up }).clamp(0.0, 1.0);
        // Лента чуть плавает: задержка 8 мс ± 0,7 мс дважды в три секунды.
        let n = self.line.len();
        self.line[self.at] = (l + r) * 0.5;
        self.phase = (self.phase + 0.55 / self.rate).fract();
        let back = (0.008 + 0.0007 * (2.0 * PI * self.phase).sin()) * self.rate;
        let pos = (self.at as f64 - back).rem_euclid(n as f64);
        let (i, q) = (pos as usize % n, pos.fract() as f32);
        let mut x = (self.line[i] * (1.0 - q) + self.line[(i + 1) % n] * q) as f64;
        self.at = (self.at + 1) % n;
        for b in self.pre.iter_mut().filter(|b| b.on) {
            x = b.run(0, x);
        }
        x = (x * 0.8).tanh() / 1.6f64.tanh();
        for b in self.post.iter_mut().filter(|b| b.on) {
            x = b.run(0, x);
        }
        let (x, m) = (x as f32, self.mix);
        (l + (x - l) * m, r + (x - r) * m)
    }
}

pub struct Dsp {
    rate: f64,
    bands: Vec<Biquad>,
    eq: Vec<EqBand>,
    /// Поправка по тесту слуха (2.3): у каждого уха своя.
    ear: [Vec<Biquad>; 2],
    ear_eq: [Vec<EqBand>; 2],
    /// Места, объём в наушниках и эхо (2.3).
    place: Places,
    place_set: (u8, f32),
    space: Spatial,
    space_kind: u8,
    verb: Verb,
    /// Дорога в «Машине» (2.3.2): громкость, 0 — выключена.
    road: Road,
    road_k: f32,
    preamp: f32,
    /// Усиление сейчас: идёт к `preamp` за 10–20 мс, чтобы ползунок не щёлкал. NaN — звука ещё не было.
    pre_now: f32,
    balance: f32,
    limiter: bool,
    mono: bool,
    crossfeed: Crossfeed,
    crossfeed_level: u8,
    night: Night,
    tv: Tv,
    env: f32,
    att: f32,
    rel: f32,
    wall: Wall,
}

impl Dsp {
    pub fn new(rate: u32) -> Self {
        let mut d = Dsp {
            rate: rate as f64,
            bands: Vec::with_capacity(EQ_MAX),
            eq: Vec::new(),
            ear: [Vec::new(), Vec::new()],
            ear_eq: [Vec::new(), Vec::new()],
            place: Places::default(),
            place_set: (0, 1.0),
            space: Spatial::default(),
            space_kind: 0,
            verb: Verb::new(rate as f64),
            road: Road::new(rate as f64),
            road_k: 0.0,
            preamp: 1.0,
            pre_now: f32::NAN,
            balance: 0.0,
            limiter: true,
            mono: false,
            crossfeed: Crossfeed::default(),
            crossfeed_level: 0,
            night: Night::new(),
            tv: Tv::new(rate as f64),
            env: 0.0,
            att: 0.0,
            rel: 0.0,
            wall: Wall::new(rate as f32),
        };
        d.set_rate(rate);
        d
    }

    pub fn set_rate(&mut self, rate: u32) {
        self.rate = rate as f64;
        let r = rate as f32;
        self.att = (-1.0 / (0.003 * r)).exp();
        self.rel = (-1.0 / (0.12 * r)).exp();
        self.night.set_rate(r);
        self.tv = Tv {
            on: self.tv.on,
            mix: self.tv.mix,
            ..Tv::new(self.rate)
        };
        self.wall = Wall {
            mix: self.wall.mix,
            ..Wall::new(r)
        };
        let lv = self.crossfeed_level;
        self.crossfeed.set(lv, self.rate);
        let eq = std::mem::take(&mut self.eq);
        self.set_eq(&eq);
        let [l, r] = std::mem::take(&mut self.ear_eq);
        self.set_ear(&l, &r);
        let (kind, s) = self.place_set;
        self.place = Places::default();
        self.set_place(kind, s);
        self.space = Spatial::default();
        self.space.set(self.space_kind, self.rate);
        let v = self.verb.want();
        self.verb = Verb::new(self.rate);
        self.verb.set(v);
        self.road = Road::new(self.rate);
        self.road.set(self.road_k);
        self.place.settle();
        self.space.settle();
    }

    /// Поправка под слух: полосы левого и правого уха (пусто — выключена).
    pub fn set_ear(&mut self, l: &[EqBand], r: &[EqBand]) {
        for (c, list) in [l, r].into_iter().enumerate() {
            let n = list.len().min(EQ_MAX);
            self.ear[c].resize(n, Biquad::default());
            for (b, e) in self.ear[c].iter_mut().zip(list) {
                let z = b.z;
                b.set(kind_of(&e.t), e.f, e.g.clamp(-24.0, 24.0), if e.q > 0.0 { e.q } else { 0.707 }, self.rate);
                if b.on {
                    b.z = z;
                }
            }
            self.ear_eq[c] = list[..n].to_vec();
        }
    }

    /// Место: 0 — выключено, 1 — машина, 2 — вечеринка, 3 — радио, 4 — за стеной, 5 — зал.
    pub fn set_place(&mut self, kind: u8, s: f32) {
        self.place_set = (kind, s);
        self.place.set(kind, s, self.rate);
    }

    /// Объём в наушниках: 0 — выключен, 1 — комната, 2 — клуб, 3 — зал.
    pub fn set_space(&mut self, kind: u8) {
        self.space_kind = kind;
        self.space.set(kind, self.rate);
    }

    /// Эхо «slowed + reverb», 0…1.
    pub fn set_verb(&mut self, v: f32) {
        self.verb.set(v);
    }

    /// Дорога за окном «Машины», 0…1; 0 — выключена.
    pub fn set_road(&mut self, k: f32) {
        self.road_k = k;
        self.road.set(k);
    }

    pub fn road_settle(&mut self) {
        self.road.settle();
    }

    /// Последняя песня кончилась: дорога уходит плавно, а не обрывается.
    pub fn road_away(&mut self, out: &mut [f32], g: f32) {
        if self.road.active() {
            for f in out.chunks_exact_mut(2) {
                let (l, r) = self.road.run(true);
                f[0] += l * g;
                f[1] += r * g;
            }
        }
    }

    pub fn set_eq(&mut self, bands: &[EqBand]) {
        let n = bands.len().min(EQ_MAX);
        self.bands.resize(n, Biquad::default());
        for (i, b) in bands.iter().take(n).enumerate() {
            let kind = kind_of(&b.t);
            let was = self.bands[i];
            let q = if b.q > 0.0 { b.q } else { 0.707 };
            self.bands[i].set(kind, b.f, b.g.clamp(-24.0, 24.0), q, self.rate);
            self.bands[i].kind = kind;
            // Сохраняем состояние фильтра, чтобы движение точки на графике не щёлкало.
            if self.bands[i].on && was.on && was.kind == kind {
                self.bands[i].z = was.z;
            }
        }
        self.eq = bands[..n].to_vec();
    }

    pub fn set_preamp(&mut self, db: f64) {
        self.preamp = 10f32.powf(db as f32 / 20.0);
    }

    pub fn set_balance(&mut self, p: f64) {
        self.balance = p.clamp(-1.0, 1.0) as f32;
    }

    pub fn set_limiter(&mut self, on: bool) {
        self.limiter = on;
    }

    pub fn set_mono(&mut self, on: bool) {
        self.mono = on;
    }

    /// 0 — выключен, 1 — мягкий, 2 — средний, 3 — сильный.
    pub fn set_crossfeed(&mut self, level: u8) {
        self.crossfeed_level = level.min(3);
        let r = self.rate;
        self.crossfeed.set(self.crossfeed_level, r);
    }

    pub fn set_night(&mut self, on: bool) {
        if on && !self.night.on {
            self.night.env = 0.0;
            self.night.gain = 1.0;
        }
        self.night.on = on;
    }

    pub fn set_tv(&mut self, on: bool) {
        if on && !self.tv.active() {
            self.tv = Tv::new(self.rate);
        }
        self.tv.on = on;
    }

    pub fn night_on(&self) -> bool {
        self.night.on
    }

    /// Те же настройки, но с чистыми фильтрами — для ядра звука видео (1.28.2).
    pub fn copy_settings(&self, rate: u32) -> Dsp {
        let mut d = Dsp::new(rate);
        d.set_eq(&self.eq);
        d.preamp = self.preamp;
        d.balance = self.balance;
        d.limiter = self.limiter;
        d.mono = self.mono;
        d.set_crossfeed(self.crossfeed_level);
        d
    }

    /// Звук молчит: новое усиление вступит сразу, без плавного перехода.
    pub fn settle(&mut self) {
        if self.pre_now != self.preamp {
            self.pre_now = f32::NAN;
        }
        self.place.settle();
        self.space.settle();
    }

    /// Стерео-буфер (L, R, L, R…) на месте.
    pub fn process(&mut self, buf: &mut [f32]) {
        let any_eq = self.bands.iter().any(|b| b.on);
        let any_ear = self.ear.iter().flatten().any(|b| b.on);
        let pre = self.preamp;
        if self.pre_now.is_nan() {
            self.pre_now = pre;
            // Звук только начинается: переходить не от чего.
            self.wall.mix = if pre > WALL_FROM { 1.0 } else { 0.0 };
        }
        let glide = 1.0 - (-1.0 / (0.005 * self.rate as f32)).exp();
        let bal = self.balance;
        let (pl, pr) = if bal <= 0.0 {
            let x = (bal + 1.0) * std::f32::consts::FRAC_PI_2;
            (x.cos(), x.sin())
        } else {
            let x = bal * std::f32::consts::FRAC_PI_2;
            (x.cos(), x.sin())
        };
        let thr = 10f32.powf(-1.5 / 20.0);
        let wall = pre.max(self.pre_now) > WALL_FROM;
        if !wall && self.wall.mix == 0.0 && self.wall.n > 0 {
            self.wall.clear();
        }
        // Переход между лимитерами — 20 мс.
        let ramp = 1.0 / (0.02 * self.rate as f32);
        for fr in buf.chunks_exact_mut(2) {
            if self.pre_now != pre {
                self.pre_now += (pre - self.pre_now) * glide;
                if (self.pre_now - pre).abs() < pre * 1e-4 {
                    self.pre_now = pre;
                }
            }
            let mut l = fr[0] * self.pre_now;
            let mut r = fr[1] * self.pre_now;
            if any_eq {
                let (mut xl, mut xr) = (l as f64, r as f64);
                for b in self.bands.iter_mut() {
                    if b.on {
                        xl = b.run(0, xl);
                        xr = b.run(1, xr);
                    }
                }
                l = xl as f32;
                r = xr as f32;
            }
            if any_ear {
                let mut x = [l as f64, r as f64];
                for (c, x) in x.iter_mut().enumerate() {
                    for b in self.ear[c].iter_mut().filter(|b| b.on) {
                        *x = b.run(c, *x);
                    }
                }
                l = x[0] as f32;
                r = x[1] as f32;
            }
            if self.verb.active() {
                (l, r) = self.verb.run(l, r);
            }
            if self.place.active() {
                (l, r) = self.place.run(l, r);
            }
            if self.space.active() && !self.mono {
                (l, r) = self.space.run(l, r);
            } else if self.crossfeed.on && !self.mono {
                // Кроссфид — только для стерео; в моно он не нужен, а у объёмного звука свой.
                let (a, b) = self.crossfeed.run(l as f64, r as f64);
                l = a as f32;
                r = b as f32;
            }
            if self.road.active() {
                let (a, b) = self.road.run(false);
                l += a;
                r += b;
            }
            if self.mono {
                let m = (l + r) * 0.5;
                l = m;
                r = m;
            }
            if self.tv.active() {
                (l, r) = self.tv.run(l, r);
            }
            // Баланс как у StereoPannerNode: равная мощность.
            if bal != 0.0 {
                if bal < 0.0 {
                    let (nl, nr) = (l + r * pl, r * pr);
                    l = nl;
                    r = nr;
                } else {
                    let (nl, nr) = (l * pl, r + l * pr);
                    l = nl;
                    r = nr;
                }
            }
            if self.night.on {
                let g = self.night.run(l, r);
                l *= g;
                r *= g;
            }
            let loud = (l, r);
            // В ночном режиме тихое поднято — лимитер нужен всегда.
            if self.limiter || self.night.on {
                let peak = l.abs().max(r.abs());
                let k = if peak > self.env { self.att } else { self.rel };
                self.env = peak + k * (self.env - peak);
                if self.env > thr {
                    // Над порогом — сжатие 20:1.
                    let over = 20.0 * (self.env / thr).log10();
                    let g = 10f32.powf(-(over - over / 20.0) / 20.0);
                    l *= g;
                    r *= g;
                }
            }
            if wall || self.wall.mix > 0.0 {
                let (a, b) = self.wall.run(loud.0, loud.1);
                // Входит, только когда задержка уже полна звуком: иначе щелчок.
                if !wall || self.wall.n > self.wall.len as u64 {
                    self.wall.mix = (self.wall.mix + if wall { ramp } else { -ramp }).clamp(0.0, 1.0);
                }
                let m = self.wall.mix;
                // Пока лимитеры меняются, прежний может пропустить удар: срезаем.
                l = a * m + if m < 1.0 { l.clamp(-1.0, 1.0) * (1.0 - m) } else { 0.0 };
                r = b * m + if m < 1.0 { r.clamp(-1.0, 1.0) * (1.0 - m) } else { 0.0 };
            }
            fr[0] = l;
            fr[1] = r;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: f64 = 48000.0;
    fn play(db: f64, secs: f64, f: impl Fn(f64) -> f64) -> Vec<f32> {
        let mut d = Dsp::new(R as u32);
        d.set_preamp(db);
        let mut out = Vec::new();
        for c in 0..(secs * R / 512.0) as usize {
            let mut b: Vec<f32> = (0..512)
                .flat_map(|i| [f((c * 512 + i) as f64 / R) as f32; 2])
                .collect();
            d.process(&mut b);
            out.extend(b.chunks(2).map(|x| x[0]));
        }
        out
    }
    /// Динамик телевизора: басов и верхов нет, каналы одинаковы, включение не щёлкает.
    #[test]
    fn tv_speaker() {
        let level = |f: f64| {
            let mut d = Dsp::new(R as u32);
            d.set_tv(true);
            let mut b: Vec<f32> = (0..R as usize)
                .flat_map(|i| {
                    let x = (2.0 * PI * f * i as f64 / R).sin() as f32 * 0.2;
                    [x, x * 0.5]
                })
                .collect();
            d.process(&mut b);
            let tail = &b[b.len() / 2..];
            assert!(tail.chunks(2).all(|c| (c[0] - c[1]).abs() < 1e-6));
            (tail.iter().map(|x| x * x).sum::<f32>() / tail.len() as f32).sqrt()
        };
        let mid = level(1000.0);
        assert!(level(50.0) < mid * 0.25);
        assert!(level(12000.0) < mid * 0.2);
        // Громкость близка к прежней: моно от (1 + 0,5) / 2 при амплитуде 0,2.
        let was = 0.15 / 2f32.sqrt();
        assert!((mid / was - 1.0).abs() < 0.35, "{mid} {was}");

        let mut d = Dsp::new(R as u32);
        let tone = |i: usize| (2.0 * PI * 300.0 * i as f64 / R).sin() as f32 * 0.3;
        let (mut out, step) = (Vec::new(), 480);
        for c in 0..100 {
            if c == 30 || c == 60 {
                d.set_tv(c == 30);
            }
            let mut b: Vec<f32> = (0..step).flat_map(|i| [tone(c * step + i); 2]).collect();
            d.process(&mut b);
            out.extend(b.chunks(2).map(|x| x[0]));
        }
        let jump = out
            .windows(2)
            .map(|w| (w[1] - w[0]).abs())
            .fold(0.0, f32::max);
        assert!(jump < 0.03, "{jump}");
        assert!((out[out.len() - 1] - tone(out.len() - 1)).abs() < 1e-4);
    }
    /// Всё, что в последней секунде не относится к тонам `fs`, в процентах.
    fn dirt(out: &[f32], fs: &[f64]) -> f64 {
        let v = &out[out.len() - R as usize..];
        let all = v.iter().map(|x| (*x as f64).powi(2)).sum::<f64>();
        let mut own = 0.0;
        for f in fs {
            let (mut a, mut b) = (0.0, 0.0);
            for (i, x) in v.iter().enumerate() {
                let (s, c) = (2.0 * PI * f * i as f64 / R).sin_cos();
                a += *x as f64 * s;
                b += *x as f64 * c;
            }
            own += (a * a + b * b) * 2.0 / R;
        }
        100.0 * ((all - own).max(0.0) / all).sqrt()
    }

    #[test]
    fn huge_gain_has_no_rasp() {
        for db in [13.0, 20.0, 30.0, 45.0] {
            for f in [30.0, 50.0, 100.0, 440.0, 5000.0] {
                let d = dirt(&play(db, 3.0, |t| 0.5 * (2.0 * PI * f * t).sin()), &[f]);
                println!("+{db} дБ, {f} Гц: искажения {d:.3}%");
                assert!(d < 0.3, "+{db} дБ, {f} Гц: {d}%");
            }
            let two = |t: f64| 0.4 * (2.0 * PI * 50.0 * t).sin() + 0.2 * (2.0 * PI * 3000.0 * t).sin();
            let d = dirt(&play(db, 3.0, two), &[50.0, 3000.0]);
            println!("+{db} дБ, бас и верх вместе: {d:.3}%");
            assert!(d < 0.5, "+{db} дБ, бас и верх: {d}%");
        }
    }

    #[test]
    fn huge_gain_never_clips() {
        // Тишина, резкие удары, тихий фон: ни один отсчёт не выше потолка.
        let hits = |t: f64| {
            let k = t % 0.5;
            (2.0 * PI * 60.0 * t).sin() * (-k * 12.0).exp() * 0.9 + 0.003 * (2.0 * PI * 700.0 * t).sin()
        };
        for db in [12.5, 30.0, 45.0] {
            let out = play(db, 4.0, hits);
            // Самое начало — разгон задержки.
            let top = out[2400..].iter().fold(0f32, |m, x| m.max(x.abs()));
            assert!(top <= WALL + 1e-6, "+{db} дБ: пик {top}");
            assert!(out.iter().all(|x| x.abs() <= 1.0));
        }
        // Тихая запись становится громче ровно на +45 дБ, пока не упёрлась в потолок.
        let out = play(45.0, 2.0, |t| 0.002 * (2.0 * PI * 440.0 * t).sin());
        let top = out[48000..].iter().fold(0f32, |m, x| m.max(x.abs()));
        assert!((top / (0.002 * 10f32.powf(2.25)) - 1.0).abs() < 0.01, "{top}");
    }

    #[test]
    fn small_gain_sounds_as_before() {
        // До +12 дБ новый лимитер не участвует и ничего не задерживает.
        let out = play(6.0, 0.1, |t| 0.1 * (2.0 * PI * 440.0 * t).sin());
        for (i, x) in out.iter().enumerate() {
            let w = 0.1 * (2.0 * PI * 440.0 * i as f64 / R).sin() * 10f64.powf(0.3);
            assert!((*x as f64 - w).abs() < 1e-5);
        }
    }

    #[test]
    fn crossing_12_db_does_not_click() {
        let mut d = Dsp::new(48000);
        let (mut last, mut jump) = (0f32, 0f32);
        for c in 0..200 {
            d.set_preamp(if c / 20 % 2 == 0 { 11.5 } else { 12.5 });
            let mut b: Vec<f32> = (0..512)
                .flat_map(|i| [(0.05 * (2.0 * PI * 100.0 * (c * 512 + i) as f64 / R).sin()) as f32; 2])
                .collect();
            d.process(&mut b);
            for x in b.chunks(2) {
                jump = jump.max((x[0] - last).abs());
                last = x[0];
            }
        }
        assert!(jump < 0.006, "щелчок {jump}");
    }
}
