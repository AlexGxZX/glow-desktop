//! Обработка звука после декодера: предусиление, 10 полос эквалайзера, баланс, лимитер.
//! Формулы фильтров те же, что у BiquadFilterNode в браузере, — звук эквалайзера не меняется
//! при переходе со старого движка.

use std::f64::consts::PI;

pub const EQ_FREQS: [f64; 10] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];
const EQ_Q: f64 = 1.3;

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
}

impl Biquad {
    fn set(&mut self, kind: usize, f: f64, gain_db: f64, rate: f64) {
        if gain_db.abs() < 1e-3 || f >= rate / 2.0 {
            self.on = false;
            self.z = [[0.0; 2]; 2];
            return;
        }
        let a = 10f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * f / rate;
        let (sn, cs) = w0.sin_cos();
        let (b0, b1, b2, a0, a1, a2);
        match kind {
            0 => {
                // lowshelf, наклон S = 1
                let al = sn / 2.0 * 2f64.sqrt();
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
                let al = sn / 2.0 * 2f64.sqrt();
                let sa = 2.0 * a.sqrt() * al;
                b0 = a * ((a + 1.0) + (a - 1.0) * cs + sa);
                b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cs);
                b2 = a * ((a + 1.0) + (a - 1.0) * cs - sa);
                a0 = (a + 1.0) - (a - 1.0) * cs + sa;
                a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cs);
                a2 = (a + 1.0) - (a - 1.0) * cs - sa;
            }
            _ => {
                // peaking
                let al = sn / (2.0 * EQ_Q);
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

pub struct Dsp {
    rate: f64,
    bands: [Biquad; 10],
    gains: [f64; 10],
    preamp: f32,
    balance: f32,
    limiter: bool,
    env: f32,
    att: f32,
    rel: f32,
}

impl Dsp {
    pub fn new(rate: u32) -> Self {
        let mut d = Dsp {
            rate: rate as f64,
            bands: [Biquad::default(); 10],
            gains: [0.0; 10],
            preamp: 1.0,
            balance: 0.0,
            limiter: true,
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
        let g = self.gains;
        self.set_eq(&g);
    }

    pub fn set_eq(&mut self, gains: &[f64]) {
        for i in 0..10 {
            let g = gains.get(i).copied().unwrap_or(0.0).clamp(-24.0, 24.0);
            self.gains[i] = g;
            let kind = if i == 0 {
                0
            } else if i == 9 {
                2
            } else {
                1
            };
            let was = self.bands[i].z;
            self.bands[i].set(kind, EQ_FREQS[i], g, self.rate);
            // Сохраняем состояние фильтра, чтобы движение ползунка не щёлкало.
            if self.bands[i].on {
                self.bands[i].z = was;
            }
        }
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
            if self.limiter {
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
