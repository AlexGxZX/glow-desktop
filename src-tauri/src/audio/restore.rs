//! Реставрация (2.3, эксперимент): старым MP3 возвращаются верхние частоты, пережатым записям — удары.
//!
//! Верх: по спектру находим, где файл обрезан (MP3 128 — около 16 кГц), и достраиваем то, что выше,
//! из соседней полосы с её же наклоном. Исходный звук не меняется ни на бит — новое добавляется к нему.
//! Запись с целым верхом срезa не имеет, и к ней не добавляется ничего.
//!
//! Удары: срезанные верхушки волны дорисовываются по наклону краёв, начало удара чуть громче.
//! Это догадка, а не потерянный звук: вернуть его точно нельзя.

use realfft::{num_complex::Complex32, ComplexToReal, RealFftPlanner, RealToComplex};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;

const N: usize = 2048;
const H: usize = N / 4;
/// Бит 1 — верх, бит 2 — удары.
static MODE: AtomicU8 = AtomicU8::new(0);

pub fn set(high: Option<bool>, punch: Option<bool>) {
    let mut m = MODE.load(Ordering::Relaxed);
    for (bit, v) in [(1u8, high), (2, punch)] {
        match v {
            Some(true) => m |= bit,
            Some(false) => m &= !bit,
            None => {}
        }
    }
    MODE.store(m, Ordering::Relaxed);
}

pub struct Restore {
    high: bool,
    punch: Option<Punch>,
    hz: f32,
    nyq: f32,
    fwd: Arc<dyn RealToComplex<f32>>,
    inv: Arc<dyn ComplexToReal<f32>>,
    win: Vec<f32>,
    /// Вход, который ещё нужен анализу, и сколько его уже отдано.
    inp: VecDeque<f32>,
    acc: [Vec<f32>; 2],
    /// Средний спектр и найденный срез.
    pow: Vec<f32>,
    seen: u32,
    sure: i32,
    cut: usize,
    slope: f32,
    amt: f32,
    /// Кадров, которые надо выбросить в начале: задержка анализа.
    lag: usize,
    left: usize,
}

impl Restore {
    /// None — реставрация выключена: звук идёт мимо.
    pub fn new(rate: u32) -> Option<Self> {
        let m = MODE.load(Ordering::Relaxed);
        (m != 0 && rate >= 32_000).then(|| Self::with(rate, m & 1 != 0, m & 2 != 0))
    }

    fn with(rate: u32, high: bool, punch: bool) -> Self {
        let mut p = RealFftPlanner::<f32>::new();
        Restore {
            high,
            punch: punch.then(|| Punch::new(rate as f32)),
            hz: rate as f32 / N as f32,
            nyq: rate as f32 / 2.0,
            fwd: p.plan_fft_forward(N),
            inv: p.plan_fft_inverse(N),
            win: (0..N)
                .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
                .collect(),
            inp: std::iter::repeat(0.0).take((N - H) * 2).collect(),
            acc: [vec![0.0; N], vec![0.0; N]],
            pow: vec![0.0; N / 2 + 1],
            seen: 0,
            sure: 0,
            cut: 0,
            slope: -3.0,
            amt: 0.0,
            lag: N - H,
            left: 0,
        }
    }

    pub fn process(&mut self, st: &[f32]) -> Vec<f32> {
        self.left += st.len() / 2;
        let mut v = st.to_vec();
        if let Some(p) = self.punch.as_mut() {
            p.run(&mut v);
        }
        self.inp.extend(v);
        let mut out = Vec::with_capacity(st.len() + H * 2);
        while self.inp.len() >= N * 2 {
            self.frame(&mut out);
        }
        self.trim(out)
    }

    /// Хвост в конце файла: длина трека не меняется.
    pub fn flush(&mut self) -> Vec<f32> {
        let mut out = Vec::new();
        let need = self.left;
        while (out.len() / 2).saturating_sub(self.lag) < need && self.left > 0 {
            self.inp.extend(std::iter::repeat(0.0).take(H * 2));
            while self.inp.len() >= N * 2 {
                self.frame(&mut out);
            }
        }
        self.trim(out)
    }

    fn trim(&mut self, mut out: Vec<f32>) -> Vec<f32> {
        let cut = self.lag.min(out.len() / 2);
        self.lag -= cut;
        out.drain(..cut * 2);
        out.truncate(self.left * 2);
        self.left -= out.len() / 2;
        out
    }

    /// Один шаг анализа: H кадров исходного звука плюс достроенный верх.
    fn frame(&mut self, out: &mut Vec<f32>) {
        if self.high {
            let mut sp = [self.fwd.make_output_vec(), self.fwd.make_output_vec()];
            let mut buf = vec![0f32; N];
            let mut loud = 0f32;
            for (c, s) in sp.iter_mut().enumerate() {
                for (i, b) in buf.iter_mut().enumerate() {
                    let x = self.inp[i * 2 + c];
                    loud += x * x;
                    *b = x * self.win[i];
                }
                let _ = self.fwd.process(&mut buf, s);
            }
            if loud / N as f32 > 2e-4 {
                self.learn(&sp);
            }
            let goal = if self.sure >= 3 { 1.0 } else { 0.0 };
            self.amt += (goal - self.amt).clamp(-0.02, 0.02);
            if self.amt > 0.0 && self.cut > 0 {
                for (c, s) in sp.iter().enumerate() {
                    let mut f = self.extend(s);
                    let mut t = self.inv.make_output_vec();
                    let _ = self.inv.process(&mut f, &mut t);
                    // Сумма квадратов окон Ханна с шагом N/4 — ровно 1,5.
                    for ((a, x), w) in self.acc[c].iter_mut().zip(&t).zip(&self.win) {
                        *a += x * w / (N as f32 * 1.5);
                    }
                }
            }
        }
        for i in 0..H {
            for c in 0..2 {
                out.push(self.inp[i * 2 + c] + self.acc[c][i]);
            }
        }
        self.inp.drain(..H * 2);
        for a in &mut self.acc {
            a.copy_within(H.., 0);
            a[N - H..].fill(0.0);
        }
    }

    fn level(&self, from: f32, to: f32) -> f32 {
        let (a, b) = ((from / self.hz) as usize, ((to / self.hz) as usize).min(self.pow.len()));
        if a >= b {
            return -200.0;
        }
        10.0 * (self.pow[a..b].iter().sum::<f32>() / (b - a) as f32 + 1e-20).log10()
    }

    /// Средний спектр последних секунд и поиск среза.
    fn learn(&mut self, sp: &[Vec<Complex32>; 2]) {
        let k = if self.seen < 60 { 1.0 / (self.seen + 1) as f32 } else { 1.0 / 60.0 };
        for (i, p) in self.pow.iter_mut().enumerate() {
            let e = (sp[0][i].norm_sqr() + sp[1][i].norm_sqr()) / (N * N) as f32;
            *p += (e - *p) * k;
        }
        self.seen += 1;
        if self.seen < 30 || self.seen % 15 != 0 {
            return;
        }
        let (mut best, mut at) = (0f32, 0f32);
        let mut f = 10_000.0;
        while f < (self.nyq - 1200.0).min(19_800.0) {
            let d = self.level(f - 700.0, f - 100.0) - self.level(f + 250.0, f + 1000.0);
            if d > best {
                (best, at) = (d, f);
            }
            f += 100.0;
        }
        // Настоящий срез крут, и выше него пусто до самого конца.
        let hole = self.level(at - 700.0, at - 100.0) - self.level(at + 1000.0, self.nyq * 0.98);
        if best > 17.0 && hole > 20.0 {
            self.sure = (self.sure + 1).min(6);
            let cut = ((at - 60.0) / self.hz) as usize;
            // Мелкая дрожь оценки не должна двигать границу.
            if self.cut.abs_diff(cut) > 12 {
                self.cut = cut;
            }
            let (a, b) = (self.level(at - 5000.0, at - 3200.0), self.level(at - 2200.0, at - 300.0));
            self.slope = ((b - a) / 2.85).clamp(-7.0, -1.2);
        } else {
            self.sure = (self.sure - 1).max(0);
        }
    }

    /// Полоса под срезом, сдвинутая вверх раз за разом с тем же наклоном.
    fn extend(&self, s: &[Complex32]) -> Vec<Complex32> {
        let mut f = vec![Complex32::default(); s.len()];
        // Сдвиг кратен 4 корзинам: при шаге N/4 фаза соседних кадров сходится сама.
        let band = ((3600.0 / self.hz) as usize / 4 * 4).max(4);
        let top = ((20_500.0 / self.hz) as usize).min(s.len() - 1);
        for k in self.cut..top {
            let m = (k - self.cut) / band + 1;
            let db = self.slope * (m * band) as f32 * self.hz / 1000.0 - 1.5;
            let edge = ((top - k) as f32 / 30.0).min(1.0);
            f[k] = s[k - m * band] * (10f32.powf(db / 20.0) * self.amt * edge);
        }
        f
    }
}

/// Удары: верхушки и атака.
struct Punch {
    peak: f32,
    fast: f32,
    slow: f32,
    g: f32,
    k: [f32; 5],
}

/// Запас под вернувшиеся верхушки, −2,5 дБ.
const ROOM: f32 = 0.75;

impl Punch {
    fn new(rate: f32) -> Self {
        let k = |ms: f32| 1.0 - (-1000.0 / (ms * rate)).exp();
        Punch {
            peak: 0.0,
            fast: 0.0,
            slow: 0.0,
            g: 1.0,
            k: [k(0.8), k(45.0), k(28.0), k(260.0), k(1.5)],
        }
    }

    fn run(&mut self, v: &mut [f32]) {
        let n = v.len() / 2;
        let top = v.iter().fold(0f32, |m, x| m.max(x.abs()));
        self.peak = top.max(self.peak * 0.995);
        if self.peak > 0.5 {
            for c in 0..2 {
                let mut i = 1;
                while i + 1 < n {
                    let x = v[i * 2 + c];
                    if x.abs() < self.peak * 0.985 {
                        i += 1;
                        continue;
                    }
                    let mut e = i;
                    while e + 1 < n && v[(e + 1) * 2 + c] * x > 0.0 && v[(e + 1) * 2 + c].abs() >= self.peak * 0.985 {
                        e += 1;
                    }
                    let len = e - i + 1;
                    if (3..60).contains(&len) && e + 1 < n {
                        // Плоская верхушка: дуга высотой по наклону краёв.
                        let s = ((x - v[(i - 1) * 2 + c]).abs() + (v[e * 2 + c] - v[(e + 1) * 2 + c]).abs()) * 0.5;
                        let rise = (s * len as f32 * 0.25).min(self.peak * 0.5) * x.signum();
                        for (j, q) in (i..=e).enumerate() {
                            let t = (j as f32 + 1.0) / (len as f32 + 1.0);
                            v[q * 2 + c] += rise * 4.0 * t * (1.0 - t);
                        }
                    }
                    i = e + 1;
                }
            }
        }
        let [fa, fr, sa, sr, gk] = self.k;
        for f in v.chunks_exact_mut(2) {
            let x = f[0].abs().max(f[1].abs());
            self.fast += (x - self.fast) * if x > self.fast { fa } else { fr };
            self.slow += (x - self.slow) * if x > self.slow { sa } else { sr };
            let want = ((self.fast + 1e-4) / (self.slow + 1e-4)).sqrt().clamp(1.0, 1.55);
            self.g += (want - self.g) * gk;
            f[0] *= self.g * ROOM;
            f[1] *= self.g * ROOM;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: u32 = 44_100;

    fn noise(n: usize, cut: Option<f32>) -> Vec<f32> {
        let mut s = 99u32;
        let white: Vec<f32> = (0..n)
            .map(|_| {
                s ^= s << 13;
                s ^= s >> 17;
                s ^= s << 5;
                (s as f32 / u32::MAX as f32 - 0.5) * 0.5
            })
            .collect();
        let Some(f) = cut else {
            return white.iter().flat_map(|x| [*x, *x]).collect();
        };
        // Крутой срез, как у кодировщика MP3.
        let m = 255i32;
        let w = 2.0 * f / R as f32;
        let ir: Vec<f32> = (-m..=m)
            .map(|i| {
                let t = i as f32 * std::f32::consts::PI;
                let sinc = if i == 0 { w } else { (t * w).sin() / t };
                sinc * (0.5 + 0.5 * (t / m as f32).cos())
            })
            .collect();
        (0..n)
            .flat_map(|i| {
                let y: f32 = ir.iter().enumerate().filter(|(j, _)| i >= *j).map(|(j, h)| white[i - j] * h).sum();
                [y, y]
            })
            .collect()
    }

    fn band(v: &[f32], from: f32, to: f32) -> f32 {
        let mut p = RealFftPlanner::<f32>::new();
        let f = p.plan_fft_forward(8192);
        let mut e = 0.0;
        for c in v.chunks_exact(16_384).skip(8) {
            let mut b: Vec<f32> = c
                .chunks(2)
                .enumerate()
                .map(|(i, x)| x[0] * (0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / 8192.0).cos()))
                .collect();
            let mut o = f.make_output_vec();
            f.process(&mut b, &mut o).unwrap();
            let hz = R as f32 / 8192.0;
            e += o[(from / hz) as usize..(to / hz) as usize].iter().map(|x| x.norm_sqr()).sum::<f32>();
        }
        10.0 * (e + 1e-12).log10()
    }

    fn run(high: bool, punch: bool, x: &[f32]) -> Vec<f32> {
        let mut r = Restore::with(R, high, punch);
        let mut y = Vec::new();
        for c in x.chunks(2 * 1152) {
            y.extend(r.process(c));
        }
        y.extend(r.flush());
        y
    }

    #[test]
    fn top_comes_back_only_where_it_was_cut() {
        let x = noise(R as usize * 6, Some(16_000.0));
        let y = run(true, false, &x);
        assert_eq!(x.len(), y.len(), "длина трека не меняется");
        let (was, now) = (band(&x, 16_800.0, 19_500.0), band(&y, 16_800.0, 19_500.0));
        let near = band(&x, 13_000.0, 15_500.0);
        println!("верх был {was:.0}, стал {now:.0}, рядом {near:.0}");
        assert!(now > was + 25.0 && now < near);
        // Ниже среза ничего не изменилось.
        assert!((band(&x, 200.0, 15_000.0) - band(&y, 200.0, 15_000.0)).abs() < 0.05);
        // Целая запись остаётся собой до последнего бита.
        let full = noise(R as usize * 3, None);
        assert!(run(true, false, &full) == full);
    }

    #[test]
    fn clipped_tops_grow_back() {
        let x: Vec<f32> = (0..R as usize)
            .flat_map(|i| [((i as f32 * 110.0 * std::f32::consts::TAU / R as f32).sin() * 1.5).clamp(-0.98, 0.98); 2])
            .collect();
        let y = run(false, true, &x);
        assert_eq!(x.len(), y.len());
        let top = y[R as usize..].iter().fold(0f32, |m, v| m.max(v.abs())) / ROOM;
        assert!(top > 1.05 && top < 1.7, "{top}");
        assert!(y.iter().all(|v| v.is_finite()));
    }
}
