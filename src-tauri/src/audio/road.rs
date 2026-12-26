//! Дорога за окном (2.3.2): в «Машине» слышно, что она едет по ночной трассе. Впереди ровный гул кузова
//! и шин, дальше ветер; мотор, стыки асфальта и машины слева — изредка и тихо. Всё считается на ходу, без записей, и не повторяется.

use super::dsp::Biquad;
use std::f32::consts::{FRAC_PI_2, TAU};

/// Громкость гула при полной силе (подобрана тестом `hum_stays_under_the_music`).
const LOUD: f32 = 0.33;

/// Удар колеса о стык: глухой толчок кузова.
#[derive(Default)]
struct Bump {
    /// Сам удар и его сглаженная громкость: вторая ось не щёлкает поверх первой.
    hit: f32,
    env: f32,
    phase: f32,
    /// Кадров до задней оси; 0 — её удар уже был.
    rear: u32,
    pan: f32,
}

pub struct Road {
    rate: f32,
    /// Сила: куда идёт и где сейчас.
    want: f32,
    now: f32,
    seed: u32,
    /// Скорость машины, 0…1: сама плавно меняется.
    speed: f32,
    goal: f32,
    turn: u32,
    body: [Biquad; 2],
    tyre: [Biquad; 2],
    wind: [Biquad; 2],
    gust: f32,
    engine: f32,
    bump: Bump,
    next_bump: u32,
    /// Машина рядом: место на пути −1…1, больше 1 — дорога пуста.
    pass: f32,
    pass_step: f32,
    pass_lp: [f32; 2],
    next_pass: u32,
}

fn band(low: f64, high: f64, rate: f32) -> [Biquad; 2] {
    let (mut a, mut b) = (Biquad::default(), Biquad::default());
    a.set(4, low, 0.0, 0.707, rate as f64);
    b.set(3, high, 0.0, 0.707, rate as f64);
    [a, b]
}

#[inline]
fn through(b: &mut [Biquad; 2], x: [f32; 2]) -> [f32; 2] {
    let [hp, lp] = b;
    [0, 1].map(|c| lp.run(c, hp.run(c, x[c] as f64)) as f32)
}

impl Road {
    pub fn new(rate: f64) -> Road {
        let r = rate as f32;
        Road {
            rate: r,
            want: 0.0,
            now: 0.0,
            seed: 0x2545_f491,
            speed: 0.82,
            goal: 0.88,
            turn: (r * 10.0) as u32,
            body: band(32.0, 95.0, r),
            tyre: band(105.0, 390.0, r),
            wind: band(400.0, 1300.0, r),
            gust: 0.5,
            engine: 0.0,
            bump: Bump::default(),
            next_bump: (r * 3.0) as u32,
            pass: 2.0,
            pass_step: 0.0,
            pass_lp: [0.0; 2],
            next_pass: (r * 9.0) as u32,
        }
    }

    /// Громкость, 0…1; 0 — стоим с заглушенным мотором.
    pub fn set(&mut self, k: f32) {
        // Ползунок по-человечески: середина звучит вдвое тише края.
        self.want = k.clamp(0.0, 1.0).powf(1.5) * LOUD;
    }

    pub fn active(&self) -> bool {
        self.want > 0.0 || self.now > 0.0
    }

    /// Музыка стоит: следующий запуск снова начнётся с тишины.
    pub fn settle(&mut self) {
        self.now = 0.0;
    }

    #[inline]
    fn rnd(&mut self) -> f32 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        self.seed as f32 / u32::MAX as f32 * 2.0 - 1.0
    }

    /// Случайная пауза от `a` до `b` секунд, в кадрах.
    fn wait(&mut self, a: f32, b: f32) -> u32 {
        ((a + (b - a) * (self.rnd() * 0.5 + 0.5)) * self.rate) as u32
    }

    /// Дорога поверх музыки; `quiet` — музыка кончилась, гул уходит вместе с ней.
    #[inline]
    pub fn run(&mut self, quiet: bool) -> (f32, f32) {
        let r = self.rate;
        let want = if quiet { 0.0 } else { self.want };
        self.now += (want - self.now) / (0.35 * r);
        if want == 0.0 && self.now < 1e-5 {
            self.now = 0.0;
            return (0.0, 0.0);
        }
        self.turn = self.turn.saturating_sub(1);
        if self.turn == 0 {
            self.turn = self.wait(12.0, 30.0);
            // Трасса: скорость почти не меняется.
            self.goal = 0.88 + self.rnd() * 0.12;
        }
        self.speed += (self.goal - self.speed) / (5.0 * r);
        let v = self.speed;

        // Низ кузова общий, шины и ветер у каждого борта свои.
        let (m, a, b) = (self.rnd(), self.rnd(), self.rnd());
        let side = [m * 0.5 + a * 0.85, m * 0.5 + b * 0.85];
        self.gust += (m * 60.0 - self.gust + 0.5) / (0.9 * r);
        let body = through(&mut self.body, [m * 0.9 + a * 0.4, m * 0.9 + b * 0.4]);
        let tyre = through(&mut self.tyre, side);
        let wind = through(&mut self.wind, side);
        let g = [4.2 * (0.6 + 0.4 * v), 1.5 * v, 0.17 * v * v * (0.5 + self.gust.clamp(0.0, 1.5))];
        let mut o = [0, 1].map(|c| body[c] * g[0] + tyre[c] * g[1] + wind[c] * g[2]);

        // Мотор: ровный тихий тон, выше на разгоне.
        self.engine = (self.engine + (34.0 + 26.0 * v) / r).fract();
        let p = TAU * self.engine;
        let hum = (p.sin() * 0.5 + (p * 2.0).sin() + (p * 3.0).sin() * 0.28 + (p * 4.0).sin() * 0.2) * 0.022;

        // Стык: передняя ось и сразу задняя.
        self.next_bump = self.next_bump.saturating_sub(1);
        if self.next_bump == 0 {
            self.next_bump = self.wait(4.0, 16.0);
            self.bump = Bump {
                hit: 0.36 + self.rnd() * 0.2,
                env: self.bump.env,
                phase: self.bump.phase,
                rear: (r * 0.1 / v.max(0.3)) as u32,
                pan: self.rnd() * 0.3,
            };
        }
        let mut thud = 0.0;
        if self.bump.hit > 1e-4 {
            let k = &mut self.bump;
            k.env += (k.hit - k.env) / (0.005 * r);
            k.phase = (k.phase + 46.0 / r).fract();
            thud = (TAU * k.phase).sin() * k.env;
            k.hit *= 1.0 - 1.0 / (0.055 * r);
            if k.rear > 0 {
                k.rear -= 1;
                if k.rear == 0 {
                    k.hit = 0.26;
                }
            }
        }

        // Машина на соседней полосе: шум нарастает, проходит слева и садится по тону.
        let mut pass = 0.0;
        if self.pass <= 1.0 {
            let x = self.pass;
            self.pass += self.pass_step;
            let near = 1.0 / (1.0 + (x * 3.6).powi(2));
            let edge = (1.0 - x * x).max(0.0);
            let hz = 620.0 - 260.0 * (x * 6.0).tanh();
            let k = 1.0 - (-TAU * hz / r).exp();
            self.pass_lp[0] += (a - self.pass_lp[0]) * k;
            self.pass_lp[1] += (self.pass_lp[0] - self.pass_lp[1]) * k;
            pass = self.pass_lp[1] * near * edge * 1.1;
        } else {
            self.next_pass = self.next_pass.saturating_sub(1);
            if self.next_pass == 0 {
                self.next_pass = self.wait(14.0, 45.0);
                self.pass = -1.0;
                self.pass_step = 2.0 / self.wait(4.0, 7.0) as f32;
            }
        }
        // Слева — ближе к водителю.
        let (pl, pr) = ((0.28 * FRAC_PI_2).cos(), (0.28 * FRAC_PI_2).sin());
        o[0] += hum + thud * (1.0 - self.bump.pan) + pass * pl;
        o[1] += hum + thud * (1.0 + self.bump.pan) + pass * pr;
        (o[0] * self.now, o[1] * self.now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const R: usize = 48_000;

    fn drive(k: f32, secs: usize) -> Vec<[f32; 2]> {
        let mut d = Road::new(R as f64);
        d.set(k);
        (0..R * secs).map(|_| d.run(false)).map(|(a, b)| [a, b]).collect()
    }

    fn rms(v: &[[f32; 2]]) -> f32 {
        let e = v.iter().flatten().map(|x| x * x).sum::<f32>() / (v.len() * 2) as f32;
        10.0 * e.max(1e-12).log10()
    }

    /// Гул слышен в тихих местах, но музыку (около −14 LUFS) не перекрывает.
    #[test]
    fn hum_stays_under_the_music() {
        let lufs = |v: &[[f32; 2]]| {
            let mut m = ebur128::EbuR128::new(2, R as u32, ebur128::Mode::I).unwrap();
            m.add_frames_f32(&v.concat()).unwrap();
            m.loudness_global().unwrap()
        };
        for (k, lo, hi) in [(0.5, -40.0, -34.0), (1.0, -31.0, -25.0)] {
            let x = drive(k, 60);
            let top = x.iter().flatten().fold(0f32, |m, v| m.max(v.abs()));
            println!("сила {k}: {:.1} LUFS, {:.1} дБ, пик {top:.2}", lufs(&x), rms(&x));
            assert!((lo..hi).contains(&lufs(&x)), "сила {k}: {}", lufs(&x));
            assert!(top < 0.5, "сила {k}: пик {top}");
        }
    }

    /// Плавный вход, живой фон без провалов и уход вместе с концом музыки.
    #[test]
    fn drives_in_and_away() {
        let x = drive(1.0, 40);
        assert!(rms(&x[..R / 100]) < rms(&x[R * 2..R * 4]) - 20.0);
        let sec: Vec<f32> = x[R * 2..].chunks(R).map(rms).collect();
        let (lo, hi) = sec.iter().fold((0f32, -99f32), |m, v| (m.0.min(*v), m.1.max(*v)));
        assert!(hi - lo < 9.0 && hi - lo > 1.0, "{lo} {hi}");
        let mut d = Road::new(R as f64);
        d.set(1.0);
        for _ in 0..R * 3 {
            d.run(false);
        }
        for _ in 0..R * 5 {
            d.run(true);
        }
        assert_eq!(d.run(true), (0.0, 0.0));
        d.set(0.0);
        assert!(!d.active() && d.run(false) == (0.0, 0.0));
    }

    /// GLOW_ROAD=файл.f32 — послушать минуту дороги.
    #[test]
    #[ignore]
    fn listen() {
        let b: Vec<u8> = drive(1.0, 60).concat().iter().flat_map(|v| v.to_le_bytes()).collect();
        std::fs::write(std::env::var("GLOW_ROAD").unwrap(), b).unwrap();
    }
}
