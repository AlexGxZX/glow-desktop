//! Скорость и тон музыки (2.3.1): фазовый вокодер Signalsmith Stretch (MIT, native/stretch).
//! Куски WSOLA (pipeline.rs) хорошо режут речь, а песню — нет: сдвиг подходит басу и не подходит голосу,
//! и тот хрипит. Вокодер ведёт каждую частоту отдельно, а окраску голоса оставляет на месте.

use std::ffi::c_void;

extern "C" {
    fn glow_stretch_new(channels: i32, block: i32, interval: i32, pitch: f32, tonality: f32, voice_base: f32) -> *mut c_void;
    fn glow_stretch_free(p: *mut c_void);
    fn glow_stretch_lag_in(p: *mut c_void) -> i32;
    fn glow_stretch_lag_out(p: *mut c_void) -> i32;
    fn glow_stretch_run(p: *mut c_void, input: *mut f32, n: i32, out: *mut f32, m: i32);
}

/// Кадров за один вызов.
const HOP: usize = 1024;
/// По этой высоте отделяется окраска голоса от самой ноты, Гц.
const VOICE: f32 = 250.0;

pub struct Tone {
    raw: *mut c_void,
    ch: usize,
    speed: f64,
    pending: Vec<f32>,
    /// Задержка вокодера: столько кадров в начале выбрасываем.
    skip: usize,
    owed: f64,
    fed: u64,
    made: u64,
}

// Объект целиком принадлежит одному потоку декодера и только переезжает в него.
unsafe impl Send for Tone {}

impl Drop for Tone {
    fn drop(&mut self) {
        unsafe { glow_stretch_free(self.raw) }
    }
}

impl Tone {
    /// `ch` каналов вперемежку: трек и его дорожки сдвигаются по фазе одинаково, вычитание остаётся чистым.
    pub fn new(rate: u32, ch: usize, speed: f64, pitch: f64) -> Tone {
        let r = rate.max(8_000) as f32;
        let raw = unsafe {
            glow_stretch_new(ch as i32, (r * 0.14) as i32, (r * 0.035) as i32, pitch as f32, 8_000.0 / r, VOICE / r)
        };
        let lag = unsafe { (glow_stretch_lag_in(raw) as f64 / speed + glow_stretch_lag_out(raw) as f64).round() };
        Tone {
            raw,
            ch,
            speed,
            pending: Vec::new(),
            skip: lag as usize,
            owed: 0.0,
            fed: 0,
            made: 0,
        }
    }

    fn step(&mut self, x: &mut [f32], out: &mut Vec<f32>) {
        let n = x.len() / self.ch;
        self.owed += n as f64 / self.speed;
        let m = self.owed as usize;
        self.owed -= m as f64;
        let at = out.len();
        out.resize(at + m * self.ch, 0.0);
        unsafe { glow_stretch_run(self.raw, x.as_mut_ptr(), n as i32, out[at..].as_mut_ptr(), m as i32) };
        let drop = self.skip.min(m);
        if drop > 0 {
            self.skip -= drop;
            out.drain(at..at + drop * self.ch);
        }
        self.made += (m - drop) as u64;
    }

    pub fn process(&mut self, x: &[f32]) -> Vec<f32> {
        self.fed += (x.len() / self.ch) as u64;
        self.pending.extend_from_slice(x);
        let mut p = std::mem::take(&mut self.pending);
        let whole = p.len() / (HOP * self.ch) * HOP * self.ch;
        let mut out = Vec::with_capacity((whole as f64 / self.speed) as usize + self.ch);
        for c in p[..whole].chunks_exact_mut(HOP * self.ch) {
            self.step(c, &mut out);
        }
        p.drain(..whole);
        self.pending = p;
        out
    }

    /// Хвост в конце файла: длина получается ровно «трек / скорость».
    pub fn flush(&mut self) -> Vec<f32> {
        let want = (self.fed as f64 / self.speed).round() as u64;
        let mut out = Vec::new();
        let mut x = std::mem::take(&mut self.pending);
        while self.made < want {
            x.resize(HOP * self.ch, 0.0);
            self.step(&mut x, &mut out);
            x.clear();
        }
        let extra = (self.made - want) as usize * self.ch;
        out.truncate(out.len().saturating_sub(extra));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    /// Нота голоса с обертонами поверх баса и аккорда.
    const BAND: [(f64, usize); 4] = [(220.0, 12), (61.0, 2), (277.2, 2), (329.6, 2)];

    fn band(rate: f64, secs: f64) -> Vec<f32> {
        (0..(rate * secs) as usize)
            .flat_map(|i| {
                let t = i as f64 / rate * TAU;
                let v: f64 = BAND.iter().map(|&(f, n)| (1..=n).map(|k| (t * f * k as f64).sin() / k as f64).sum::<f64>()).sum();
                [(v * 0.12) as f32; 2]
            })
            .collect()
    }

    /// Доля звука не на своих нотах, дБ: это и есть хрип.
    fn rough(x: &[f32], rate: f64, pitch: f64) -> f64 {
        const N: usize = 65_536;
        let mid = x.len() / 4 - N / 2;
        let mut w: Vec<f32> = (0..N)
            .map(|i| x[(mid + i) * 2] * (0.5 - 0.5 * (TAU * i as f64 / N as f64).cos()) as f32)
            .collect();
        let f = realfft::RealFftPlanner::<f32>::new().plan_fft_forward(N);
        let mut z = f.make_output_vec();
        f.process(&mut w, &mut z).unwrap();
        let (mut off, mut all) = (0.0, 0.0);
        for (i, v) in z.iter().enumerate() {
            let hz = i as f64 * rate / N as f64;
            let e = v.norm_sqr() as f64;
            all += e;
            let near = BAND.iter().any(|&(b, n)| (1..=n).any(|k| (hz - b * k as f64 * pitch).abs() < 6.0 * pitch));
            if !near {
                off += e;
            }
        }
        10.0 * (off / all).log10()
    }

    #[test]
    fn song_stays_clean_and_length_exact() {
        for (speed, pitch) in [(1.0, 1.189), (1.0, 0.794), (1.3, 1.0), (0.7, 1.12)] {
            let x = band(48_000.0, 5.0);
            let mut t = Tone::new(48_000, 2, speed, pitch);
            let mut y = Vec::new();
            for c in x.chunks(3_000) {
                y.extend(t.process(c));
            }
            y.extend(t.flush());
            assert_eq!(y.len() / 2, (240_000.0 / speed).round() as usize, "{speed}×{pitch}");
            let new = rough(&y, 48_000.0, pitch);
            // Тот же темп кусками, как было до 2.3.1.
            let mut s = super::super::pipeline::Stretch::with(48_000, 2, 12);
            s.set_tempo(speed / pitch);
            let old = rough(&s.process(&x), 48_000.0, 1.0);
            println!("{speed}×{pitch}: было {old:.1} дБ, стало {new:.1}");
            assert!(new < old - 10.0 && new < -25.0, "{speed}×{pitch}: {old:.1} → {new:.1}");
        }
    }

    /// cargo test --release --lib tone::tests::cost -- --ignored --nocapture
    #[test]
    #[ignore]
    fn cost() {
        let x: Vec<f32> = band(48_000.0, 20.0).chunks_exact(2).flat_map(|f| [f[0]; 8]).collect();
        for ch in [4, 8] {
            let mut t = Tone::new(48_000, ch, 1.0, 1.189);
            let t0 = std::time::Instant::now();
            for c in x[..20 * 48_000 * ch].chunks(4_096 * ch) {
                t.process(c);
            }
            println!("{ch} каналов: в {:.0} раз быстрее музыки", 20.0 / t0.elapsed().as_secs_f64());
        }
    }
}
