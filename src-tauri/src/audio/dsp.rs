//! Обработка звука после декодера: предусиление, параметрический эквалайзер
//! (свои полосы и профиль наушников AutoEQ), кроссфид, моно, баланс, ночной режим
//! (компрессор), лимитер.
//! Фильтры — классические биквады (RBJ Audio EQ Cookbook), как у BiquadFilterNode в браузере.

use serde::Deserialize;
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

#[derive(Clone, Copy, Default)]
struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    /// Состояние (транспонированная прямая форма II) для левого и правого канала.
    z: [[f64; 2]; 2],
    on: bool,
    kind: u8,
}

impl Biquad {
    /// kind: 0 — полка снизу, 1 — пик, 2 — полка сверху, 3 — срез высоких (lowpass),
    /// 4 — срез низких (highpass).
    fn set(&mut self, kind: u8, f: f64, gain_db: f64, q: f64, rate: f64) {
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
    fn run(&mut self, c: usize, x: f64) -> f64 {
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

pub struct Dsp {
    rate: f64,
    bands: Vec<Biquad>,
    eq: Vec<EqBand>,
    preamp: f32,
    balance: f32,
    limiter: bool,
    mono: bool,
    crossfeed: Crossfeed,
    crossfeed_level: u8,
    night: Night,
    env: f32,
    att: f32,
    rel: f32,
}

impl Dsp {
    pub fn new(rate: u32) -> Self {
        let mut d = Dsp {
            rate: rate as f64,
            bands: Vec::with_capacity(EQ_MAX),
            eq: Vec::new(),
            preamp: 1.0,
            balance: 0.0,
            limiter: true,
            mono: false,
            crossfeed: Crossfeed::default(),
            crossfeed_level: 0,
            night: Night::new(),
            env: 0.0,
            att: 0.0,
            rel: 0.0,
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
        let lv = self.crossfeed_level;
        self.crossfeed.set(lv, self.rate);
        let eq = std::mem::take(&mut self.eq);
        self.set_eq(&eq);
    }

    pub fn set_eq(&mut self, bands: &[EqBand]) {
        let n = bands.len().min(EQ_MAX);
        self.bands.resize(n, Biquad::default());
        for (i, b) in bands.iter().take(n).enumerate() {
            let kind = match b.t.as_str() {
                "low" => 0,
                "high" => 2,
                "lp" => 3,
                "hp" => 4,
                _ => 1,
            };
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

    /// Стерео-буфер (L, R, L, R…) на месте.
    pub fn process(&mut self, buf: &mut [f32]) {
        let any_eq = self.bands.iter().any(|b| b.on);
        let pre = self.preamp;
        let bal = self.balance;
        let (pl, pr) = if bal <= 0.0 {
            let x = (bal + 1.0) * std::f32::consts::FRAC_PI_2;
            (x.cos(), x.sin())
        } else {
            let x = bal * std::f32::consts::FRAC_PI_2;
            (x.cos(), x.sin())
        };
        let thr = 10f32.powf(-1.5 / 20.0);
        for fr in buf.chunks_exact_mut(2) {
            let mut l = fr[0] * pre;
            let mut r = fr[1] * pre;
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
            // Кроссфид — только для стерео; в моно он не нужен.
            if self.crossfeed.on && !self.mono {
                let (a, b) = self.crossfeed.run(l as f64, r as f64);
                l = a as f32;
                r = b as f32;
            }
            if self.mono {
                let m = (l + r) * 0.5;
                l = m;
                r = m;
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
            fr[0] = l;
            fr[1] = r;
        }
    }
}
