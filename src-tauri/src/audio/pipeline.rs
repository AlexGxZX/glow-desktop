//! Путь звука в потоке декодера: пересчёт частоты и обрезка тишины.

use std::sync::atomic::{AtomicBool, Ordering};

/// Обрезка тишины в начале и в конце трека (настройка «Пропускать тишину»).
pub static TRIM: AtomicBool = AtomicBool::new(false);
/// Порог тишины: −60 дБFS.
const SILENT: f32 = 0.001;

/// Выбрасывает тишину в начале (пока `lead` включён) и придерживает тишину в конце:
/// если после неё снова звук — отдаёт её целиком, если файл кончился — выбрасывает.
pub struct Trim {
    /// Не обрезать (звук видео, 1.26: тишина в фильме — часть сцены).
    pub keep: bool,
    pub lead: bool,
    pub held: Vec<f32>,
    pub skipped: u64,
}

impl Trim {
    pub fn feed(&mut self, out: Vec<f32>, rate: u32) -> Vec<f32> {
        if !TRIM.load(Ordering::Relaxed) || self.keep {
            self.lead = false;
            if self.held.is_empty() {
                return out;
            }
            let mut v = std::mem::take(&mut self.held);
            v.extend(out);
            return v;
        }
        let loud = |f: &[f32]| f[0].abs() > SILENT || f[1].abs() > SILENT;
        let mut out = out;
        if self.lead {
            match out.chunks_exact(2).position(loud) {
                None => {
                    self.skipped += (out.len() / 2) as u64;
                    return Vec::new();
                }
                Some(i) => {
                    self.skipped += i as u64;
                    out.drain(..i * 2);
                    self.lead = false;
                }
            }
        }
        match out.chunks_exact(2).rposition(loud) {
            None => {
                self.held.extend(out);
                // Очень длинную тишину посреди трека не держим в памяти.
                if self.held.len() > rate as usize * 2 * 30 {
                    return std::mem::take(&mut self.held);
                }
                Vec::new()
            }
            Some(last) => {
                let tail = out.split_off((last + 1) * 2);
                let mut v = std::mem::take(&mut self.held);
                v.extend(out);
                self.held = tail;
                v
            }
        }
    }
}

/// Пересчёт частоты. Задержку фильтра срезаем, хвост дочитываем — длина трека сохраняется
/// до сэмпла, поэтому стык треков остаётся без щелчка и паузы.
pub struct Rs {
    inner: Option<rubato::FftFixedIn<f32>>,
    pending: [Vec<f32>; 2],
    trim: usize,
    in_total: u64,
    out_total: u64,
    ratio: f64,
}

impl Rs {
    pub fn new(from: u32, to: u32) -> Self {
        let inner = if from == to || from == 0 {
            None
        } else {
            rubato::FftFixedIn::<f32>::new(from as usize, to as usize, 1024, 2, 2).ok()
        };
        let trim = inner
            .as_ref()
            .map(|r| rubato::Resampler::output_delay(r))
            .unwrap_or(0);
        Rs {
            inner,
            pending: [Vec::new(), Vec::new()],
            trim,
            in_total: 0,
            out_total: 0,
            ratio: to as f64 / from.max(1) as f64,
        }
    }

    pub fn reset(&mut self) {
        if let Some(r) = self.inner.as_mut() {
            rubato::Resampler::reset(r);
            self.trim = rubato::Resampler::output_delay(r);
        }
        self.pending[0].clear();
        self.pending[1].clear();
        self.in_total = 0;
        self.out_total = 0;
    }

    fn emit(&mut self, out: Vec<Vec<f32>>, dst: &mut Vec<f32>, limit: Option<u64>) {
        let n = out.first().map_or(0, |c| c.len());
        let mut start = 0;
        if self.trim > 0 {
            start = self.trim.min(n);
            self.trim -= start;
        }
        for i in start..n {
            if let Some(l) = limit {
                if self.out_total >= l {
                    break;
                }
            }
            dst.push(out[0][i]);
            dst.push(out[1][i]);
            self.out_total += 1;
        }
    }

    pub fn process(&mut self, st: &[f32]) -> Vec<f32> {
        let Some(_) = self.inner.as_ref() else {
            return st.to_vec();
        };
        for f in st.chunks_exact(2) {
            self.pending[0].push(f[0]);
            self.pending[1].push(f[1]);
        }
        self.in_total += (st.len() / 2) as u64;
        let mut dst = Vec::new();
        loop {
            let r = self.inner.as_mut().unwrap();
            let need = rubato::Resampler::input_frames_next(r);
            if self.pending[0].len() < need {
                break;
            }
            let input = [&self.pending[0][..need], &self.pending[1][..need]];
            match rubato::Resampler::process(r, &input, None) {
                Ok(out) => {
                    self.pending[0].drain(..need);
                    self.pending[1].drain(..need);
                    self.emit(out, &mut dst, None);
                }
                Err(_) => break,
            }
        }
        dst
    }

    pub fn flush(&mut self) -> Vec<f32> {
        if self.inner.is_none() {
            return Vec::new();
        }
        let expected = (self.in_total as f64 * self.ratio).round() as u64;
        let mut dst = Vec::new();
        if !self.pending[0].is_empty() {
            let p = std::mem::take(&mut self.pending);
            let r = self.inner.as_mut().unwrap();
            if let Ok(out) = rubato::Resampler::process_partial(r, Some(&p[..]), None) {
                self.emit(out, &mut dst, Some(expected));
            }
        }
        for _ in 0..8 {
            if self.out_total >= expected {
                break;
            }
            let r = self.inner.as_mut().unwrap();
            match rubato::Resampler::process_partial(r, None::<&[Vec<f32>]>, None) {
                Ok(out) => self.emit(out, &mut dst, Some(expected)),
                Err(_) => break,
            }
        }
        dst
    }
}
