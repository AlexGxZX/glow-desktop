//! Быстрое караоке (2.5.1): UVR-MDX-NET Inst HQ 5 — 59 МБ вместо 913 и в несколько раз меньше счёта.
//!
//! Модель выдаёт музыку без голоса, а нам нужен голос: голос = кусок − музыка. Кусок модели короче,
//! чем у RoFormer (5,9 с), поэтому он лежит в середине общего 8-секундного: очередь, участки по 4 с
//! и кэш в stems.rs у обеих моделей одни и те же.

use std::sync::Arc;

use realfft::num_complex::Complex32;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};

use super::stems::{Pack, CANCEL, CHUNK};

/// Параметры модели из её описания в UVR.
const NFFT: usize = 5120;
const HOP: usize = 1024;
const BINS: usize = NFFT / 2 + 1;
/// Самую верхнюю частоту (22 050 Гц) модель не видит.
const DIM_F: usize = NFFT / 2;
const FRAMES: usize = 256;
const LEN: usize = HOP * (FRAMES - 1);
/// Поправка громкости музыки, тоже из описания.
const GAIN: f32 = 1.01;
/// Ниже 26 Гц голоса нет: модель эти частоты не считает, они целиком остаются в музыке.
const LOW: usize = 3;
/// С какого сэмпла общего куска начинается кусок модели.
const OFF: usize = (CHUNK - LEN) / 2;
/// Края куска модель слышит хуже: полокна выбрасываем.
const EDGE: usize = OFF + NFFT / 2;

pub(super) static PACK: Pack = Pack {
    url: "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Inst_HQ_5.onnx",
    file: "UVR-MDX-NET-Inst_HQ_5.onnx",
    size: 59_074_342,
    sha: "811cb24095d865763752310848b7ec86aeede0626cb05749ab35350e46897000",
    event: "karaoke-download",
    stop: &CANCEL,
};

/// Вес сэмпла общего куска: за пределами модели — ноль, соседние куски плавно сменяют друг друга.
pub(super) fn weight(i: usize) -> f32 {
    let d = i.min(CHUNK - 1 - i);
    if d < EDGE {
        return 0.0;
    }
    // Соседние куски сдвинуты на половину CHUNK: столько их общая часть.
    let fade = CHUNK / 2 - EDGE * 2;
    ((d - EDGE) as f32 + 0.5).min(fade as f32) / fade as f32
}

pub(super) struct Stft {
    fwd: Arc<dyn RealToComplex<f32>>,
    inv: Arc<dyn ComplexToReal<f32>>,
    win: Vec<f32>,
    norm: Vec<f32>,
}

impl Stft {
    pub fn new() -> Stft {
        let mut p = RealFftPlanner::<f32>::new();
        let win: Vec<f32> = (0..NFFT)
            .map(|i| (0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / NFFT as f64).cos()) as f32)
            .collect();
        let mut norm = vec![0f32; LEN + NFFT];
        for t in 0..FRAMES {
            for (n, w) in norm[t * HOP..].iter_mut().zip(&win) {
                *n += w * w;
            }
        }
        Stft {
            fwd: p.plan_fft_forward(NFFT),
            inv: p.plan_fft_inverse(NFFT),
            win,
            norm,
        }
    }

    /// Общий кусок (CHUNK кадров стерео) → спектр [канал][кадр][частота].
    pub fn forward(&self, st: &[f32]) -> Vec<Complex32> {
        let mut spec = vec![Complex32::default(); 2 * FRAMES * BINS];
        let mut buf = vec![0f32; NFFT];
        for (k, out) in spec.chunks_exact_mut(BINS).enumerate() {
            let (c, t) = (k / FRAMES, k % FRAMES);
            for (i, b) in buf.iter_mut().enumerate() {
                // Края отражаются, как в torch.stft(center=True).
                let mut j = (t * HOP + i) as i64 - (NFFT / 2) as i64;
                if j < 0 {
                    j = -j;
                }
                if j >= LEN as i64 {
                    j = 2 * (LEN as i64 - 1) - j;
                }
                *b = st[(OFF + j as usize) * 2 + c] * self.win[i];
            }
            let _ = self.fwd.process(&mut buf, out);
        }
        spec
    }

    /// Вход модели: [L re, L im, R re, R im][частота][кадр].
    pub fn input(&self, spec: &[Complex32]) -> Vec<f32> {
        let mut x = vec![0f32; 4 * DIM_F * FRAMES];
        for (k, row) in spec.chunks_exact(BINS).enumerate() {
            let (c, t) = (k / FRAMES, k % FRAMES);
            for f in LOW..DIM_F {
                x[(c * 2 * DIM_F + f) * FRAMES + t] = row[f].re;
                x[((c * 2 + 1) * DIM_F + f) * FRAMES + t] = row[f].im;
            }
        }
        x
    }

    /// Спектр куска − музыка от модели → голос в общем куске (за краями модели — тишина).
    pub fn voice(&self, spec: &[Complex32], music: &[f32]) -> Vec<f32> {
        let mut out = vec![0f32; CHUNK * 2];
        let mut freq = self.inv.make_input_vec();
        let mut time = self.inv.make_output_vec();
        for c in 0..2 {
            let mut acc = vec![0f32; LEN + NFFT];
            for t in 0..FRAMES {
                let row = &spec[(c * FRAMES + t) * BINS..][..BINS];
                freq.iter_mut().for_each(|v| *v = Complex32::default());
                for f in LOW..DIM_F {
                    let m = Complex32::new(
                        music[(c * 2 * DIM_F + f) * FRAMES + t],
                        music[((c * 2 + 1) * DIM_F + f) * FRAMES + t],
                    );
                    freq[f] = row[f] - m * GAIN;
                }
                let _ = self.inv.process(&mut freq, &mut time);
                for (a, (x, w)) in acc[t * HOP..].iter_mut().zip(time.iter().zip(&self.win)) {
                    *a += x * w / NFFT as f32;
                }
            }
            for i in 0..LEN {
                let j = i + NFFT / 2;
                out[(OFF + i) * 2 + c] = acc[j] / self.norm[j].max(1e-8);
            }
        }
        out
    }
}

pub(super) const SHAPE: [usize; 4] = [1, 4, DIM_F, FRAMES];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neighbours_add_up_to_one() {
        for i in 0..CHUNK / 2 {
            let s = weight(CHUNK / 2 + i) + weight(i);
            assert!((s - 1.0).abs() < 1e-3, "{i}: {s}");
        }
        assert_eq!(weight(EDGE - 1), 0.0);
    }

    /// Музыки нет — голос равен куску; вся музыка — голоса нет.
    #[test]
    fn voice_is_chunk_minus_music() {
        let st: Vec<f32> = (0..CHUNK * 2).map(|i| (i as f32 * 0.05).sin() * 0.4).collect();
        let s = Stft::new();
        let spec = s.forward(&st);
        let all = s.voice(&spec, &vec![0.0; 4 * DIM_F * FRAMES]);
        for i in EDGE * 2..(CHUNK - EDGE) * 2 {
            assert!((all[i] - st[i]).abs() < 2e-3, "{i}: {} {}", all[i], st[i]);
        }
        let full: Vec<f32> = s.input(&spec).iter().map(|v| v / GAIN).collect();
        let none = s.voice(&spec, &full);
        assert!(none.iter().all(|v| v.abs() < 1e-3));
    }
}
