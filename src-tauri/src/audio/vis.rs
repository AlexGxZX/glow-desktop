//! Анализ для визуала: спектр как у AnalyserNode браузера (окно Блэкмана, 1024 точки,
//! байты от −100 до −30 дБ со сглаживанием 0,55) и уровни L/R. Данные берутся из отвода
//! сразу после декодера — звук они не меняют.

use serde::Serialize;

pub const N: usize = 1024;

#[derive(Serialize, Default)]
pub struct VisFrame {
    /// 512 байт: сглаженный спектр, как getByteFrequencyData.
    pub spec: Vec<u8>,
    /// 512 значений дБ без сглаживания, как getFloatFrequencyData (для ударов).
    pub db: Vec<f32>,
    /// RMS и пик L/R, 0…1 (линейно).
    pub meters: [f32; 4],
    /// 1.32: 128 точек моно (каждый 4-й кадр последних 512) — осциллограф в скинах мини-плеера.
    pub wave: Vec<f32>,
    /// 2.1: насколько середина стерео громче краёв в полосе голоса, 0…1. Голос почти всегда по центру.
    pub cen: f32,
    pub rate: u32,
    pub playing: bool,
}

pub struct Analyzer {
    win: Vec<f32>,
    smooth: Vec<f32>,
}

impl Analyzer {
    pub fn new() -> Self {
        let win = (0..N)
            .map(|i| {
                let x = i as f32 / N as f32;
                let a = 0.16f32;
                (1.0 - a) / 2.0 - 0.5 * (2.0 * std::f32::consts::PI * x).cos()
                    + a / 2.0 * (4.0 * std::f32::consts::PI * x).cos()
            })
            .collect();
        Analyzer {
            win,
            smooth: vec![0.0; N / 2],
        }
    }

    pub fn reset(&mut self) {
        self.smooth.iter_mut().for_each(|v| *v = 0.0);
    }

    /// Доля середины в 260–3600 Гц. Каналы считаются одним БПФ: левый — вещественная часть, правый — мнимая.
    fn center(&self, stereo: &[f32], rate: u32) -> f32 {
        let at = |i: usize| stereo.get(i).copied().filter(|v| v.is_finite()).unwrap_or(0.0);
        let mut re: Vec<f32> = (0..N).map(|i| at(i * 2) * self.win[i]).collect();
        let mut im: Vec<f32> = (0..N).map(|i| at(i * 2 + 1) * self.win[i]).collect();
        fft(&mut re, &mut im);
        let hz = rate.max(1) as f32 / N as f32;
        let (a, z) = ((260.0 / hz).round().max(1.0) as usize, ((3600.0 / hz).round() as usize).min(N / 2));
        let (mut mid, mut side) = (0f32, 0f32);
        for k in a..z {
            let p = N - k;
            let (lr, li) = ((re[k] + re[p]) / 2.0, (im[k] - im[p]) / 2.0);
            let (rr, ri) = ((im[k] + im[p]) / 2.0, (re[p] - re[k]) / 2.0);
            mid += (lr + rr).powi(2) + (li + ri).powi(2);
            side += (lr - rr).powi(2) + (li - ri).powi(2);
        }
        if mid + side > 1e-3 {
            mid / (mid + side)
        } else {
            0.6
        }
    }

    /// `stereo` — последние N кадров (L, R…).
    pub fn frame(&mut self, stereo: &[f32], rate: u32) -> VisFrame {
        let mut re = vec![0f32; N];
        let mut im = vec![0f32; N];
        let (mut sl, mut sr, mut pl, mut pr) = (0f32, 0f32, 0f32, 0f32);
        for i in 0..N {
            let l = stereo.get(i * 2).copied().unwrap_or(0.0);
            let r = stereo.get(i * 2 + 1).copied().unwrap_or(0.0);
            re[i] = (l + r) * 0.5 * self.win[i];
            sl += l * l;
            sr += r * r;
            pl = pl.max(l.abs());
            pr = pr.max(r.abs());
        }
        fft(&mut re, &mut im);
        let mut spec = Vec::with_capacity(N / 2);
        let mut db = Vec::with_capacity(N / 2);
        for k in 0..N / 2 {
            let mag = (re[k] * re[k] + im[k] * im[k]).sqrt() / N as f32;
            let s = 0.55 * self.smooth[k] + 0.45 * mag;
            self.smooth[k] = if s.is_finite() { s } else { 0.0 };
            let d = 20.0 * self.smooth[k].max(1e-12).log10();
            spec.push((255.0 * (d + 100.0) / 70.0).clamp(0.0, 255.0) as u8);
            let raw = 20.0 * mag.max(1e-12).log10();
            db.push((raw.max(-200.0) * 10.0).round() / 10.0);
        }
        let wave = (0..128)
            .map(|i| {
                let j = N - 512 + i * 4;
                let l = stereo.get(j * 2).copied().unwrap_or(0.0);
                let r = stereo.get(j * 2 + 1).copied().unwrap_or(0.0);
                let v = (l + r) * 0.5;
                if v.is_finite() {
                    v
                } else {
                    0.0
                }
            })
            .collect();
        VisFrame {
            spec,
            db,
            wave,
            cen: self.center(stereo, rate),
            meters: [(sl / N as f32).sqrt(), (sr / N as f32).sqrt(), pl, pr],
            rate,
            playing: true,
        }
    }
}

/// Простое БПФ по основанию 2 на месте.
fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let ang = -2.0 * std::f32::consts::PI / len as f32;
        let (wr, wi) = (ang.cos(), ang.sin());
        let mut i = 0;
        while i < n {
            let (mut cr, mut ci) = (1f32, 0f32);
            for k in 0..len / 2 {
                let (ar, ai) = (re[i + k], im[i + k]);
                let (br, bi) = (re[i + k + len / 2], im[i + k + len / 2]);
                let (tr, ti) = (br * cr - bi * ci, br * ci + bi * cr);
                re[i + k] = ar + tr;
                im[i + k] = ai + ti;
                re[i + k + len / 2] = ar - tr;
                im[i + k + len / 2] = ai - ti;
                let ncr = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = ncr;
            }
            i += len;
        }
        len <<= 1;
    }
}
