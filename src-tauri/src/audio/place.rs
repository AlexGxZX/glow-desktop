//! «Места» (2.3): музыка звучит так, будто играет в машине, на вечеринке, из старого радио, за стеной
//! или в концертном зале. Здесь же объёмный звук для наушников (колонки перед слушателем в комнате,
//! клубе или зале) и простое эхо для «slowed + reverb».
//!
//! Место — это фильтры (что пропускают стены, динамик, кузов), ранние отражения и хвост эха.
//! Сила меняет сами настройки, а не долю готового звука: при сложении прямого и обработанного
//! звука получился бы гребёнчатый фильтр. Громкость у всех мест выровнена (`LOUD`).

use super::dsp::Biquad;
use std::f32::consts::{FRAC_PI_2, TAU};

pub const PLACES: usize = 5;

struct Spec {
    /// (вид фильтра как в `Biquad::set`, частота, дБ, добротность).
    bands: &'static [(u8, f64, f64, f64)],
    /// Перегруз динамика, 0…1.
    drive: f32,
    /// Насколько сведено в моно, 0…1.
    mono: f32,
    /// Ранние отражения: (мс, усиление, доля чужого канала).
    early: &'static [(f32, f32, f32)],
    /// Хвост: доля, секунд до −60 дБ, размер, Гц затухания верхов, мс до начала.
    wet: f32,
    rt: f32,
    size: f32,
    damp: f32,
    pre: f32,
    /// Шорох эфира и треск.
    hiss: f32,
    /// Правый динамик дальше: мс и доля громкости (водитель сидит слева).
    off: (f32, f32),
}

/// Поправка громкости мест при полной силе, дБ (подобрана тестом `places_are_equally_loud`).
const LOUD: [f32; PLACES] = [-0.9, -1.8, 0.4, 3.3, -1.7];

static SPECS: [Spec; PLACES] = [
    // Машина: гулкий низ салона, близкие стёкла, обивка съедает верх.
    Spec {
        bands: &[
            (4, 38.0, 0.0, 0.7),
            (0, 95.0, 6.5, 0.8),
            (1, 170.0, 2.5, 1.2),
            (1, 420.0, -3.5, 1.0),
            (1, 2600.0, 1.8, 1.4),
            (2, 7000.0, -4.0, 0.7),
        ],
        drive: 0.10,
        mono: 0.18,
        early: &[(2.3, 0.34, 0.2), (3.9, 0.27, 0.7), (5.7, 0.22, 0.3), (8.1, 0.16, 0.8), (11.6, 0.1, 0.5)],
        wet: 0.10,
        rt: 0.16,
        size: 0.16,
        damp: 3200.0,
        pre: 2.0,
        hiss: 0.0,
        off: (1.1, 0.86),
    },
    // Вечеринка: стена колонок, удар сабвуфера, большой зал с людьми.
    Spec {
        bands: &[
            (0, 72.0, 7.5, 0.9),
            (1, 52.0, 3.0, 1.4),
            (1, 300.0, -2.5, 0.8),
            (1, 3100.0, 2.4, 1.0),
            (2, 9500.0, -3.0, 0.7),
        ],
        drive: 0.42,
        mono: 0.30,
        early: &[(11.0, 0.22, 0.4), (17.0, 0.2, 0.7), (26.0, 0.17, 0.3), (37.0, 0.14, 0.8), (52.0, 0.11, 0.5)],
        wet: 0.27,
        rt: 1.15,
        size: 0.9,
        damp: 3000.0,
        pre: 16.0,
        hiss: 0.0,
        off: (0.0, 1.0),
    },
    // Старое радио: один бумажный динамик в деревянном корпусе.
    Spec {
        bands: &[
            (4, 210.0, 0.0, 0.8),
            (4, 150.0, 0.0, 0.7),
            (1, 480.0, 3.5, 1.3),
            (1, 1500.0, 4.5, 1.1),
            (1, 2700.0, 3.0, 1.8),
            (3, 4300.0, 0.0, 0.8),
            (3, 5200.0, 0.0, 0.7),
        ],
        drive: 0.5,
        mono: 1.0,
        early: &[(1.4, 0.2, 0.5), (3.2, 0.12, 0.5)],
        wet: 0.05,
        rt: 0.3,
        size: 0.3,
        damp: 3000.0,
        pre: 4.0,
        hiss: 1.0,
        off: (0.0, 1.0),
    },
    // Соседняя комната: стена пропускает низ, остальное — гул из-под двери.
    Spec {
        bands: &[
            (0, 90.0, 3.0, 0.8),
            (1, 125.0, 3.0, 2.0),
            (1, 260.0, -2.0, 1.4),
            (3, 420.0, 0.0, 0.6),
            (3, 900.0, 0.0, 0.6),
        ],
        drive: 0.0,
        mono: 0.85,
        early: &[(6.0, 0.3, 0.6), (13.0, 0.24, 0.4), (21.0, 0.2, 0.7)],
        wet: 0.34,
        rt: 0.65,
        size: 0.55,
        damp: 1200.0,
        pre: 8.0,
        hiss: 0.0,
        off: (0.0, 1.0),
    },
    // Концертный зал: сцена впереди, длинный тёплый хвост со всех сторон.
    Spec {
        bands: &[
            (0, 140.0, 1.5, 0.7),
            (1, 3200.0, -1.2, 0.8),
            (2, 8500.0, -2.6, 0.7),
        ],
        drive: 0.0,
        mono: 0.12,
        early: &[(19.0, 0.26, 0.8), (27.0, 0.22, 0.2), (36.0, 0.2, 0.7), (49.0, 0.17, 0.3), (63.0, 0.14, 0.8), (81.0, 0.11, 0.4)],
        wet: 0.36,
        rt: 2.3,
        size: 1.35,
        damp: 4600.0,
        pre: 28.0,
        hiss: 0.0,
        off: (0.0, 1.0),
    },
];

/// Линия задержки с дробным чтением.
struct Line {
    buf: Vec<f32>,
    at: usize,
}

impl Line {
    fn new(len: usize) -> Self {
        Line {
            buf: vec![0.0; len.max(4)],
            at: 0,
        }
    }
    #[inline]
    fn push(&mut self, x: f32) {
        self.at = if self.at + 1 == self.buf.len() { 0 } else { self.at + 1 };
        self.buf[self.at] = x;
    }
    /// Отсчёт `d` кадров назад (0 — только что записанный).
    #[inline]
    fn back(&self, d: usize) -> f32 {
        let n = self.buf.len();
        self.buf[(self.at + n - d.min(n - 1)) % n]
    }
    #[inline]
    fn frac(&self, d: f32) -> f32 {
        let i = d as usize;
        let q = d - i as f32;
        self.back(i) * (1.0 - q) + self.back(i + 1) * q
    }
}

/// Хвост эха: восемь линий задержки, связанных матрицей Хаусхолдера. Верх гаснет быстрее низа.
struct Tail {
    lines: Vec<Line>,
    len: [f32; 8],
    fb: [f32; 8],
    lp: [f32; 8],
    k: f32,
    /// Линии чуть плавают: металлического звона нет.
    phase: f32,
    step: f32,
    depth: f32,
}

const TAIL_MS: [f32; 8] = [29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.1, 73.3];

impl Tail {
    fn new(rate: f32, rt: f32, size: f32, damp: f32) -> Self {
        let len = TAIL_MS.map(|ms| (ms * size * rate / 1000.0).max(8.0));
        let depth = (0.00025 * rate * size.min(1.0)).min(len[0] * 0.2);
        Tail {
            lines: len.iter().map(|l| Line::new((l + depth) as usize + 4)).collect(),
            len,
            fb: len.map(|l| 10f32.powf(-3.0 * l / (rt.max(0.05) * rate))),
            lp: [0.0; 8],
            k: 1.0 - (-TAU * damp / rate).exp(),
            phase: 0.0,
            step: 0.7 / rate,
            depth,
        }
    }

    #[inline]
    fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        self.phase = (self.phase + self.step).fract();
        let a = (TAU * self.phase).sin() * 0.5 + 0.5;
        let mut o = [0f32; 8];
        let mut sum = 0.0;
        for i in 0..8 {
            let m = if i % 2 == 0 { a } else { 1.0 - a };
            let x = self.lines[i].frac(self.len[i] - 1.0 + m * self.depth);
            // 1e-20 — чтобы затухающий хвост не ушёл в денормальные числа и не нагрузил процессор.
            self.lp[i] += (x - self.lp[i]) * self.k + 1e-20;
            o[i] = self.lp[i] * self.fb[i];
            sum += o[i];
        }
        sum *= 0.25;
        for (i, x) in o.iter().enumerate() {
            self.lines[i].push(x - sum + if i % 2 == 0 { l } else { r });
        }
        (
            (o[0] - o[2] + o[4] - o[6] + (o[1] - o[5]) * 0.4) * 0.5,
            (o[1] - o[3] + o[5] - o[7] + (o[2] - o[6]) * 0.4) * 0.5,
        )
    }
}

/// Одно включённое место.
struct Run {
    kind: usize,
    rate: f32,
    /// Сила: куда идёт и где сейчас (доезжает за 20 мс).
    s: f32,
    now: f32,
    ease: f32,
    bands: Vec<Biquad>,
    gain: f32,
    past: [Line; 2],
    tail: Tail,
    noise: u32,
    /// Уровень музыки: шорох эфира слышен, только пока играет звук.
    env: f32,
    hp: f32,
    crack: f32,
}

impl Run {
    fn new(kind: usize, s: f32, rate: f32) -> Self {
        let p = &SPECS[kind];
        let far = p.early.iter().fold(p.pre, |m, e| m.max(e.0)).max(p.off.0);
        let line = || Line::new((far * rate / 1000.0) as usize + 4);
        let mut r = Run {
            kind,
            rate,
            s: -1.0,
            now: s.clamp(0.0, 1.0),
            ease: 1.0 - (-1.0 / (0.02 * rate)).exp(),
            bands: vec![Biquad::default(); p.bands.len()],
            gain: 1.0,
            past: [line(), line()],
            tail: Tail::new(rate, p.rt, p.size, p.damp),
            noise: 0x1234_5678,
            env: 0.0,
            hp: 0.0,
            crack: 0.0,
        };
        r.power(s);
        r.gain = r.level();
        r
    }

    fn power(&mut self, s: f32) {
        let s = s.clamp(0.0, 1.0);
        if s == self.s {
            return;
        }
        self.s = s;
        let k = s as f64;
        for (b, &(kind, f, g, q)) in self.bands.iter_mut().zip(SPECS[self.kind].bands) {
            // Срезы сдвигаются от края слышимого к своей частоте, остальные набирают усиление.
            let f = match kind {
                3 => 20_000.0 * (f / 20_000.0f64).powf(k),
                4 => 12.0 * (f / 12.0f64).powf(k),
                _ => f,
            };
            let z = b.z;
            b.set(kind, f, g * k, q, self.rate as f64);
            if b.on {
                b.z = z;
            }
        }
    }

    fn level(&self) -> f32 {
        10f32.powf(LOUD[self.kind] * self.s / 20.0)
    }

    #[inline]
    fn rnd(&mut self) -> f32 {
        self.noise ^= self.noise << 13;
        self.noise ^= self.noise >> 17;
        self.noise ^= self.noise << 5;
        self.noise as f32 / u32::MAX as f32 * 2.0 - 1.0
    }

}

impl Fx for Run {
    #[inline]
    fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let p = &SPECS[self.kind];
        if self.now != self.s {
            self.now += (self.s - self.now) * self.ease;
            if (self.s - self.now).abs() < 1e-4 {
                self.now = self.s;
            }
            self.gain += (self.level() - self.gain) * self.ease;
        }
        let s = self.now;
        let m = (l + r) * 0.5;
        let mono = p.mono * s;
        let (mut l, mut r) = (l + (m - l) * mono, r + (m - r) * mono);
        if p.hiss > 0.0 {
            // Шорох и редкий треск: тише музыки на 40 дБ и пропадают вместе с ней.
            let up = m.abs();
            self.env += (up - self.env) * if up > self.env { 0.002 } else { 0.00002 };
            let n = self.rnd();
            self.hp += (n - self.hp) * 0.3;
            if n > 0.99996 {
                self.crack = 1.0;
            }
            self.crack *= 0.985;
            let x = (n - self.hp) * (0.012 + self.crack * 0.3) * self.env.min(0.35) * s * p.hiss;
            l += x;
            r += x;
        }
        let (mut xl, mut xr) = (l as f64, r as f64);
        for b in self.bands.iter_mut().filter(|b| b.on) {
            xl = b.run(0, xl);
            xr = b.run(1, xr);
        }
        l = xl as f32;
        r = xr as f32;
        if p.drive > 0.0 {
            // Мягкий перегруз: тихое остаётся как было, громкое скругляется.
            let k = 1.0 + p.drive * s * 2.2;
            let d = p.drive * s;
            l += ((l * k).tanh() / k - l) * d.min(1.0);
            r += ((r * k).tanh() / k - r) * d.min(1.0);
        }
        self.past[0].push(l);
        self.past[1].push(r);
        let ms = self.rate / 1000.0;
        let mut o = (l, r);
        if p.off.0 > 0.0 {
            o.1 = self.past[1].frac(p.off.0 * ms * s) * (1.0 - (1.0 - p.off.1) * s);
        }
        for (i, &(t, g, x)) in p.early.iter().enumerate() {
            let d = (t * ms) as usize;
            // Каналы слышат стены чуть по-разному: отражение второго приходит позже.
            let e = d + (t * 0.09 * ms) as usize * (i % 2);
            let (a, b) = (self.past[0].back(d), self.past[1].back(e));
            let g = g * s;
            o.0 += (a * (1.0 - x) + b * x) * g;
            o.1 += (b * (1.0 - x) + a * x) * g;
        }
        let d = (p.pre * ms) as usize;
        let (a, b) = self.tail.run(self.past[0].back(d), self.past[1].back(d));
        let w = p.wet * s;
        ((o.0 + a * w) * self.gain, (o.1 + b * w) * self.gain)
    }
}

trait Fx {
    fn run(&mut self, l: f32, r: f32) -> (f32, f32);
}

/// Переключатель: прежний звук плавно уступает новому, без щелчка. None — звук как есть.
struct Swap<T> {
    cur: Option<Box<T>>,
    old: Option<Box<T>>,
    /// Доля нового, 0…1; 1 — переход закончен.
    t: f32,
    step: f32,
}

impl<T> Default for Swap<T> {
    fn default() -> Self {
        Swap {
            cur: None,
            old: None,
            t: 1.0,
            step: 1.0,
        }
    }
}

impl<T: Fx> Swap<T> {
    fn put(&mut self, new: Option<T>, rate: f64) {
        if new.is_none() && self.cur.is_none() {
            return;
        }
        // Переключили посреди перехода: уходящим остаётся тот, кого сейчас слышно сильнее.
        if self.t > 0.5 || self.old.is_none() {
            self.old = self.cur.take();
        }
        self.cur = new.map(Box::new);
        self.t = 0.0;
        self.step = 1.0 / (0.25 * rate as f32);
    }

    fn settle(&mut self) {
        self.t = 1.0;
        self.old = None;
    }

    fn active(&self) -> bool {
        self.cur.is_some() || self.old.is_some()
    }

    #[inline]
    fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let a = self.cur.as_mut().map_or((l, r), |p| p.run(l, r));
        if self.t >= 1.0 {
            return a;
        }
        let b = self.old.as_mut().map_or((l, r), |p| p.run(l, r));
        self.t += self.step;
        if self.t >= 1.0 {
            self.old = None;
            return a;
        }
        let k = (self.t * FRAC_PI_2).sin().powi(2);
        (b.0 + (a.0 - b.0) * k, b.1 + (a.1 - b.1) * k)
    }
}

#[derive(Default)]
pub struct Places(Swap<Run>);

impl Places {
    /// kind: 0 — выключено, 1…5 — место; `s` — сила 0…1.
    pub fn set(&mut self, kind: u8, s: f32, rate: f64) {
        let want = (1..=PLACES as u8).contains(&kind).then(|| kind as usize - 1);
        if let (Some(r), Some(k)) = (self.0.cur.as_mut(), want) {
            if r.kind == k && r.rate == rate as f32 {
                r.power(s);
                return;
            }
        }
        self.0.put(want.map(|k| Run::new(k, s, rate as f32)), rate);
    }
    /// Звук молчит: переходить не от чего.
    pub fn settle(&mut self) {
        self.0.settle();
    }
    pub fn active(&self) -> bool {
        self.0.active()
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        self.0.run(l, r)
    }
}

// ---------------- Объёмный звук в наушниках ----------------

/// Источник вокруг головы: какое ухо слышит раньше и ярче (модель Брауна — Дуды).
struct Ray {
    /// Канал, который играет этот источник.
    ch: usize,
    gain: f32,
    /// Задержка до левого и правого уха, отсчётов.
    d: [f32; 2],
    /// Тень головы: два коэффициента на ухо и общий полюс.
    b: [[f32; 2]; 2],
    a1: f32,
    x1: [f32; 2],
    y1: [f32; 2],
}

impl Ray {
    /// `az` — угол от носа, градусы, вправо «+»; `ms` — путь от динамика.
    fn new(ch: usize, az: f32, ms: f32, gain: f32, rate: f32) -> Self {
        let head = 0.000255f32; // радиус головы / скорость звука, с
        let beta = 2.0 / head;
        let t = 2.0 * rate;
        let mut r = Ray {
            ch,
            gain,
            d: [0.0; 2],
            b: [[0.0; 2]; 2],
            a1: (beta - t) / (beta + t),
            x1: [0.0; 2],
            y1: [0.0; 2],
        };
        for ear in 0..2 {
            let side = if ear == 0 { -90.0 } else { 90.0 };
            let mut th = (az - side).abs() % 360.0;
            if th > 180.0 {
                th = 360.0 - th;
            }
            let rad = th.to_radians();
            let itd = if th < 90.0 { -head * rad.cos() } else { head * (rad - FRAC_PI_2) };
            r.d[ear] = (ms / 1000.0 + itd + head) * rate;
            let alpha = 1.05 + 0.95 * (th / 150.0 * 180.0).to_radians().cos();
            r.b[ear] = [(beta + alpha * t) / (beta + t), (beta - alpha * t) / (beta + t)];
        }
        r
    }

    #[inline]
    fn run(&mut self, past: &[Line; 2], out: &mut [f32; 2]) {
        for ear in 0..2 {
            let x = past[self.ch].frac(self.d[ear]);
            let y = self.b[ear][0] * x + self.b[ear][1] * self.x1[ear] - self.a1 * self.y1[ear];
            self.x1[ear] = x;
            self.y1[ear] = y;
            out[ear] += y * self.gain;
        }
    }
}

/// Колонки перед слушателем: прямой звук, отражения стен с их сторон и хвост помещения.
struct Space {
    kind: u8,
    rate: f64,
    past: [Line; 2],
    rays: Vec<Ray>,
    tail: Tail,
    pre: usize,
    wet: f32,
    gain: f32,
}

impl Space {
    fn new(kind: u8, rate: f64) -> Self {
        let r = rate as f32;
        // Угол колонок, отражения (угол, мс, усиление), хвост: доля, с, размер, Гц, мс; громкость, дБ.
        type Room = (f32, &'static [(f32, f32, f32)], (f32, f32, f32, f32, f32), f32);
        let (az, walls, (wet, rt, size, damp, pre), db): Room = match kind {
            2 => (
                38.0,
                &[(75.0, 7.0, 0.3), (-62.0, 11.0, 0.24), (140.0, 16.0, 0.2), (-155.0, 21.0, 0.17)],
                (0.16, 0.8, 0.7, 2800.0, 14.0),
                -4.2,
            ),
            3 => (
                28.0,
                &[(70.0, 18.0, 0.24), (-80.0, 27.0, 0.2), (120.0, 39.0, 0.17), (-140.0, 55.0, 0.14)],
                (0.24, 1.9, 1.25, 4200.0, 24.0),
                -4.2,
            ),
            _ => (
                30.0,
                &[(65.0, 3.4, 0.27), (-70.0, 5.6, 0.2), (150.0, 8.7, 0.15), (28.0, 2.1, 0.16)],
                (0.07, 0.35, 0.35, 4500.0, 6.0),
                -4.0,
            ),
        };
        let mut rays = vec![Ray::new(0, -az, 0.0, 1.0, r), Ray::new(1, az, 0.0, 1.0, r)];
        for &(a, ms, g) in walls {
            rays.push(Ray::new(1, a, ms, g, r));
            rays.push(Ray::new(0, -a, ms * 1.04, g, r));
        }
        let far = walls.iter().fold(pre, |m, w| m.max(w.1 * 1.04)) + 1.0;
        let line = || Line::new((far * r / 1000.0) as usize + 4);
        Space {
            kind,
            rate,
            past: [line(), line()],
            rays,
            tail: Tail::new(r, rt, size, damp),
            pre: (pre * r / 1000.0) as usize,
            wet,
            gain: 10f32.powf(db / 20.0),
        }
    }
}

impl Fx for Space {
    #[inline]
    fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        self.past[0].push(l);
        self.past[1].push(r);
        let mut o = [0f32; 2];
        for ray in &mut self.rays {
            ray.run(&self.past, &mut o);
        }
        let (a, b) = self.tail.run(self.past[0].back(self.pre), self.past[1].back(self.pre));
        ((o[0] + a * self.wet) * self.gain, (o[1] + b * self.wet) * self.gain)
    }
}

/// Объёмный звук: 0 — выключен, 1 — комната, 2 — клуб, 3 — зал.
#[derive(Default)]
pub struct Spatial(Swap<Space>);

impl Spatial {
    pub fn set(&mut self, kind: u8, rate: f64) {
        let kind = if kind > 3 { 0 } else { kind };
        let now = self.0.cur.as_ref().map_or(0, |s| s.kind);
        if now != kind || self.0.cur.as_ref().is_some_and(|s| s.rate != rate) {
            self.0.put((kind > 0).then(|| Space::new(kind, rate)), rate);
        }
    }
    pub fn settle(&mut self) {
        self.0.settle();
    }
    pub fn active(&self) -> bool {
        self.0.active()
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        self.0.run(l, r)
    }
}

// ---------------- Эхо для «slowed + reverb» ----------------

pub struct Verb {
    want: f32,
    now: f32,
    k: f32,
    tail: Tail,
    past: [Line; 2],
    pre: usize,
}

impl Verb {
    pub fn new(rate: f64) -> Self {
        let r = rate as f32;
        let pre = (0.022 * r) as usize;
        Verb {
            want: 0.0,
            now: 0.0,
            k: 1.0 - (-1.0 / (0.12 * r)).exp(),
            tail: Tail::new(r, 3.4, 1.5, 3600.0),
            past: [Line::new(pre + 4), Line::new(pre + 4)],
            pre,
        }
    }

    pub fn set(&mut self, v: f32) {
        self.want = v.clamp(0.0, 1.0);
    }

    pub fn want(&self) -> f32 {
        self.want
    }

    pub fn active(&self) -> bool {
        self.want > 0.0 || self.now > 1e-4
    }

    #[inline]
    pub fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        self.now += (self.want - self.now) * self.k;
        self.past[0].push(l);
        self.past[1].push(r);
        let (a, b) = self.tail.run(self.past[0].back(self.pre), self.past[1].back(self.pre));
        let dry = 1.0 - self.now * 0.28;
        (l * dry + a * self.now * 0.62, r * dry + b * self.now * 0.62)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: f64 = 48_000.0;

    /// Шум с наклоном как у музыки (−4,5 дБ на октаву), две слабо связанные дорожки.
    fn music(n: usize) -> Vec<[f32; 2]> {
        let mut s = 7u32;
        let mut rnd = || {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            s as f32 / u32::MAX as f32 * 2.0 - 1.0
        };
        let mut z = [[0f32; 4]; 3];
        let ks = [0.004f32, 0.03, 0.2, 0.7];
        (0..n)
            .map(|_| {
                let mut v = [0f32; 3];
                for (c, z) in z.iter_mut().enumerate() {
                    let w = rnd();
                    for (i, k) in ks.iter().enumerate() {
                        z[i] += (w - z[i]) * k;
                    }
                    v[c] = z[0] * 2.6 + z[1] * 0.6 + z[2] * 0.12 + z[3] * 0.035;
                }
                [(v[0] * 0.8 + v[1] * 0.4) * 0.9, (v[0] * 0.8 + v[2] * 0.4) * 0.9]
            })
            .collect()
    }

    fn lufs(v: &[[f32; 2]]) -> f64 {
        let mut m = ebur128::EbuR128::new(2, R as u32, ebur128::Mode::I).unwrap();
        m.add_frames_f32(&v.concat()).unwrap();
        m.loudness_global().unwrap()
    }

    fn through(kind: u8, s: f32, x: &[[f32; 2]]) -> Vec<[f32; 2]> {
        let mut p = Places::default();
        p.set(kind, s, R);
        p.settle();
        x.iter().map(|f| p.run(f[0], f[1])).map(|(a, b)| [a, b]).collect()
    }

    #[test]
    fn places_are_equally_loud() {
        let x = music(R as usize * 4);
        let was = lufs(&x);
        for k in 1..=PLACES as u8 {
            for s in [0.5, 1.0] {
                let d = lufs(&through(k, s, &x)) - was;
                println!("место {k}, сила {s}: {d:+.2} дБ");
                assert!(d.abs() < 1.6, "место {k}, сила {s}: {d:+.2} дБ");
            }
        }
        for k in 1..=3 {
            let mut p = Spatial::default();
            p.set(k, R);
            p.settle();
            let y: Vec<_> = x.iter().map(|f| p.run(f[0], f[1])).map(|(a, b)| [a, b]).collect();
            let d = lufs(&y) - was;
            println!("объём {k}: {d:+.2} дБ");
            assert!(d.abs() < 1.2, "объём {k}: {d:+.2} дБ");
        }
    }

    /// Уровень тона `f` после места, дБ к исходному.
    fn at(kind: u8, f: f64) -> f64 {
        let x: Vec<[f32; 2]> = (0..R as usize * 2)
            .map(|i| [((std::f64::consts::TAU * f * i as f64 / R).sin() * 0.05) as f32; 2])
            .collect();
        let y = through(kind, 1.0, &x);
        let e = |v: &[[f32; 2]]| v[R as usize..].iter().map(|s| (s[0] * s[0] + s[1] * s[1]) as f64).sum::<f64>();
        10.0 * (e(&y) / e(&x)).log10()
    }

    #[test]
    fn places_have_character() {
        // Радио: ни баса, ни верха. За стеной: только низ. Вечеринка: низ впереди.
        assert!(at(3, 60.0) < at(3, 1200.0) - 25.0 && at(3, 10_000.0) < at(3, 1200.0) - 20.0);
        assert!(at(4, 4000.0) < at(4, 100.0) - 30.0);
        assert!(at(2, 60.0) > at(2, 1000.0) + 5.0);
        // Радио — один динамик.
        let x: Vec<[f32; 2]> = music(20_000).iter().map(|f| [f[0], 0.0]).collect();
        let y = through(3, 1.0, &x);
        let (l, r) = y.iter().fold((0.0, 0.0), |m, f| (m.0 + f[0].powi(2), m.1 + f[1].powi(2)));
        assert!((l / r - 1.0f32).abs() < 0.25, "{l} {r}");
    }

    /// Хвост зала гаснет за положенное время и не разгоняется; тишина остаётся тишиной.
    #[test]
    fn tails_decay() {
        for k in 1..=PLACES as u8 {
            let mut x = music(R as usize);
            x.resize(R as usize * 5, [0.0; 2]);
            let y = through(k, 1.0, &x);
            assert!(y.iter().flatten().all(|v| v.is_finite() && v.abs() < 4.0));
            let top = |v: &[[f32; 2]]| v.iter().flatten().fold(0f32, |m, x| m.max(x.abs()));
            assert!(top(&y[R as usize * 4..]) < top(&y[..R as usize]) * 0.004, "место {k}");
        }
        let y = through(5, 1.0, &vec![[0.0; 2]; 48_000]);
        assert!(y.iter().flatten().all(|v| v.abs() < 1e-6));
    }

    /// Смена места, силы и объёма посреди тона: без скачков.
    #[test]
    fn switching_does_not_click() {
        let tone = |i: usize| (TAU * 220.0 * i as f32 / R as f32).sin() * 0.3;
        let mut p = Places::default();
        let mut s = Spatial::default();
        let (mut last, mut worst) = ((0f32, 0f32), 0f32);
        for i in 0..R as usize * 8 {
            if i % 24_000 == 0 {
                let n = i / 24_000;
                p.set((n % 6) as u8, if n % 2 == 0 { 1.0 } else { 0.6 }, R);
                s.set((n / 2 % 4) as u8, R);
            }
            if i % 24_000 == 15_000 {
                p.set((i / 24_000 % 6) as u8, 0.7, R);
            }
            let (l, r) = p.run(tone(i), tone(i));
            let (l, r) = s.run(l, r);
            if i > 100 {
                worst = worst.max((l - last.0).abs()).max((r - last.1).abs());
            }
            last = (l, r);
        }
        assert!(worst < 0.06, "скачок {worst}");
    }

    /// Левая колонка слышна левому уху раньше и ярче, но слышна и правому.
    #[test]
    fn spatial_puts_speakers_in_front() {
        let mut p = Spatial::default();
        p.set(1, R);
        p.settle();
        let mut e = [0f32; 2];
        let mut first = [None; 2];
        for i in 0..4800 {
            let (l, r) = p.run(if i == 10 { 1.0 } else { 0.0 }, 0.0);
            for (c, v) in [l, r].into_iter().enumerate() {
                e[c] += v * v;
                if v.abs() > 0.08 && first[c].is_none() {
                    first[c] = Some(i);
                }
            }
        }
        let lag = first[1].unwrap() as f64 - first[0].unwrap() as f64;
        assert!((6.0..20.0).contains(&lag), "разница прихода {lag}");
        assert!(e[0] > e[1] * 3.0 && e[1] > e[0] * 0.01, "{e:?}");
    }
}
