//! Точная интерполяция звука между сэмплами (1.38): окно Кайзера × sinc, без задержки.
//! Нужна караоке (голос хранится в 44,1 кГц, трек бывает в любой частоте — вычитать надо
//! точно в ту же точку) и второму устройству (подстройка под его часы).

const PHASES: usize = 512;

pub struct Sinc {
    half: usize,
    table: Vec<f32>,
}

fn bessel(x: f64) -> f64 {
    let (mut s, mut t, mut k) = (1.0, 1.0, 1.0);
    while t > 1e-12 * s {
        t *= (x / (2.0 * k)) * (x / (2.0 * k));
        s += t;
        k += 1.0;
    }
    s
}

impl Sinc {
    /// `from` → `to` Гц: при понижении частоты срез опускается, чтобы не было зеркал.
    pub fn new(from: u32, to: u32, zeros: usize) -> Sinc {
        let cut = (to as f64 / from.max(1) as f64).min(1.0);
        // Запас на спад фильтра: выше среза ничего не остаётся.
        let cut = if cut < 1.0 { cut * 0.97 } else { 1.0 };
        let half = (zeros as f64 / cut).ceil() as usize;
        let n = half * 2;
        let (beta, i0) = (9.0, bessel(9.0));
        let mut table = vec![0f32; (PHASES + 1) * n];
        for p in 0..=PHASES {
            let frac = p as f64 / PHASES as f64;
            let row = &mut table[p * n..(p + 1) * n];
            let mut sum = 0.0;
            let mut tmp = vec![0f64; n];
            for (j, v) in tmp.iter_mut().enumerate() {
                let x = j as f64 - (half as f64 - 1.0) - frac;
                let w = x / half as f64;
                if w.abs() >= 1.0 {
                    continue;
                }
                let a = std::f64::consts::PI * x * cut;
                let s = if a.abs() < 1e-9 { 1.0 } else { a.sin() / a };
                *v = s * cut * bessel(beta * (1.0 - w * w).sqrt()) / i0;
                sum += *v;
            }
            for (r, v) in row.iter_mut().zip(&tmp) {
                *r = (v / sum) as f32;
            }
        }
        Sinc { half, table }
    }

    /// Сколько сэмплов нужно слева и справа от точки.
    pub fn half(&self) -> usize {
        self.half
    }

    /// Стерео-кадр в точке `pos` буфера `buf` (кадры чередуются); за краями — тишина.
    pub fn at(&self, buf: &[f32], pos: f64) -> [f32; 2] {
        let base = pos.floor();
        let ph = (pos - base) * PHASES as f64;
        let p = ph as usize;
        let k = (ph - p as f64) as f32;
        let n = self.half * 2;
        let (a, b) = (
            &self.table[p * n..(p + 1) * n],
            &self.table[(p + 1).min(PHASES) * n..][..n],
        );
        let first = base as i64 - (self.half as i64 - 1);
        let frames = (buf.len() / 2) as i64;
        let from = (-first).clamp(0, n as i64) as usize;
        let to = (frames - first).clamp(from as i64, n as i64) as usize;
        let (mut l, mut r) = (0f32, 0f32);
        if from < to {
            let s = &buf[(first + from as i64) as usize * 2..(first + to as i64) as usize * 2];
            for (f, (x, y)) in s.chunks_exact(2).zip(a[from..to].iter().zip(&b[from..to])) {
                let w = x + (y - x) * k;
                l += f[0] * w;
                r += f[1] * w;
            }
        }
        [l, r]
    }

    /// Весь буфер из `from` Гц в `to` Гц; сэмпл j результата — ровно точка j·from/to.
    pub fn convert(buf: Vec<f32>, from: u32, to: u32) -> Vec<f32> {
        if from == to || from == 0 {
            return buf;
        }
        let s = Sinc::new(from, to, 24);
        let step = from as f64 / to as f64;
        let n = ((buf.len() / 2) as f64 / step).ceil() as usize;
        let mut out = Vec::with_capacity(n * 2);
        for j in 0..n {
            out.extend(s.at(&buf, j as f64 * step));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_place_and_level() {
        for (a, b) in [(48000u32, 44100u32), (44100, 48000), (96000, 44100)] {
            let f = |t: f64| (t * 3000.0 * std::f64::consts::TAU).sin() as f32 * 0.5;
            let src: Vec<f32> = (0..a / 4)
                .flat_map(|i| [f(i as f64 / a as f64), 0.0])
                .collect();
            let out = Sinc::convert(src, a, b);
            let n = out.len() / 2;
            for j in 200..n - 200 {
                let want = f(j as f64 / b as f64);
                assert!((out[j * 2] - want).abs() < 2e-4, "{a}->{b} {j}");
                assert_eq!(out[j * 2 + 1], 0.0);
            }
        }
    }
}
