//! Путь звука в потоке декодера: пересчёт частоты, скорость (1.27) и обрезка тишины.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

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

/// Скорость без смены высоты тона (1.27: видео на 0,5–3× со звуком из ядра — EQ и ночной
/// режим работают). Множитель × 1000; 1000 — как есть.
pub static TEMPO: AtomicU32 = AtomicU32::new(1000);

/// WSOLA: куски по 40 мс берутся из исходника с шагом `скорость × 20 мс` и складываются
/// внахлёст с шагом 20 мс; каждый кусок сдвигается (±12 мс) туда, где он лучше всего
/// продолжает предыдущий, — так нет «булькания» и щелчков.
pub struct Stretch {
    tempo: f64,
    /// Каналов: стерео или четыре (диджей, 1.39: трек и голос караоке режутся одинаково).
    ch: usize,
    hs: usize,
    tol: usize,
    inp: Vec<f32>,
    /// Вторая половина прошлого куска (уже умножена на спадающее окно).
    tail: Vec<f32>,
    /// Где в `inp` естественное продолжение прошлого куска (в кадрах).
    nat: usize,
    /// Номинальная позиция следующего куска (в кадрах).
    nom: f64,
    started: bool,
    win: Vec<f32>,
}

impl Stretch {
    pub fn new(rate: u32) -> Self {
        Self::with(rate, 2, 12)
    }

    /// `ch` — каналов, `tol` — допуск сдвига куска, мс: у диджея меньше, чтобы доли не плавали.
    pub fn with(rate: u32, ch: usize, tol: usize) -> Self {
        let hs = (rate as usize / 50).max(64);
        let win = Self::rise(hs);
        Stretch {
            tempo: 1.0,
            ch,
            hs,
            tol: (rate as usize * tol / 1000).max(16),
            inp: Vec::new(),
            tail: vec![0.0; hs * ch],
            nat: 0,
            nom: 0.0,
            started: false,
            win,
        }
    }

    /// Музыка (2.3): куски по 60 мс — ноты и басы не дрожат, как на коротких речевых.
    pub fn song(rate: u32, ch: usize) -> Self {
        let mut s = Self::with(rate, ch, 15);
        s.hs = (rate as usize * 3 / 100).max(64);
        s.win = Self::rise(s.hs);
        s.tail = vec![0.0; s.hs * ch];
        s
    }

    fn rise(hs: usize) -> Vec<f32> {
        (0..hs)
            .map(|i| {
                let x = (i as f64 + 0.5) / hs as f64 * std::f64::consts::FRAC_PI_2;
                (x.sin() * x.sin()) as f32
            })
            .collect()
    }

    pub fn tempo(&self) -> f64 {
        self.tempo
    }

    pub fn set_tempo(&mut self, t: f64) {
        let t = t.clamp(0.25, 4.0);
        if (t - self.tempo).abs() > 1e-6 {
            self.tempo = t;
            self.reset();
        }
    }

    /// Сменить скорость на ходу, без разрыва (плавный возврат темпа у диджея).
    pub fn glide(&mut self, t: f64) {
        self.tempo = t.clamp(0.25, 4.0);
    }

    /// Дальше — без обработки: вернуть непрочитанное ровно с того места, где кончился звук.
    /// Продолжение прошлого куска в сумме с его хвостом и есть исходник, поэтому стык чистый.
    pub fn release(&mut self) -> Vec<f32> {
        let at = (self.nat * self.ch).min(self.inp.len());
        let rest = if self.started {
            self.inp[at..].to_vec()
        } else {
            std::mem::take(&mut self.inp)
        };
        self.reset();
        self.tempo = 1.0;
        rest
    }

    pub fn reset(&mut self) {
        self.inp.clear();
        self.tail.iter_mut().for_each(|x| *x = 0.0);
        self.nat = 0;
        self.nom = 0.0;
        self.started = false;
    }

    /// Насколько кусок из `inp` с кадра `c` похож на продолжение `nat` (грубо, по моно).
    fn score(&self, c: usize, step: usize) -> f32 {
        let (a, b) = (&self.inp[self.nat * self.ch..], &self.inp[c * self.ch..]);
        let ch = self.ch;
        let mut s = 0.0f32;
        let mut i = 0;
        while i < self.hs {
            s += (a[i * ch] + a[i * ch + 1]) * (b[i * ch] + b[i * ch + 1]);
            i += step;
        }
        s
    }

    pub fn process(&mut self, st: &[f32]) -> Vec<f32> {
        if !self.started && (self.tempo - 1.0).abs() < 1e-6 {
            return st.to_vec();
        }
        self.inp.extend_from_slice(st);
        let (hs, ch) = (self.hs, self.ch);
        let mut out = Vec::with_capacity(((st.len() as f64 / self.tempo) as usize) + hs * ch);
        loop {
            let frames = self.inp.len() / ch;
            let pos = if !self.started {
                if frames < hs * 2 {
                    break;
                }
                0
            } else {
                let lo = (self.nom as usize).saturating_sub(self.tol);
                let hi = self.nom as usize + self.tol;
                if hi + hs * 2 > frames || self.nat + hs > frames {
                    break;
                }
                // Грубый поиск с шагом 4, потом уточнение рядом с лучшим.
                let mut best = (f32::MIN, lo);
                let mut c = lo;
                while c <= hi {
                    let v = self.score(c, 4);
                    if v > best.0 {
                        best = (v, c);
                    }
                    c += 4;
                }
                let (from, to) = (best.1.saturating_sub(3).max(lo), (best.1 + 3).min(hi));
                for c in from..=to {
                    let v = self.score(c, 1);
                    if v > best.0 {
                        best = (v, c);
                    }
                }
                best.1
            };
            let seg = &self.inp[pos * ch..(pos + hs * 2) * ch];
            for i in 0..hs {
                let w = self.win[i];
                for c in i * ch..(i + 1) * ch {
                    out.push(self.tail[c] + seg[c] * w);
                }
            }
            for i in 0..hs {
                let w = 1.0 - self.win[i];
                for c in 0..ch {
                    self.tail[i * ch + c] = seg[(hs + i) * ch + c] * w;
                }
            }
            let first = !self.started;
            self.started = true;
            self.nat = pos + hs;
            self.nom = if first {
                hs as f64 * self.tempo
            } else {
                self.nom + hs as f64 * self.tempo
            };
            // Прочитанное выбрасываем.
            let keep_from = self.nat.min((self.nom as usize).saturating_sub(self.tol));
            if keep_from > hs * 4 {
                self.inp.drain(..keep_from * ch);
                self.nat -= keep_from;
                self.nom -= keep_from as f64;
            }
        }
        out
    }

    /// Хвост в конце файла.
    pub fn flush(&mut self) -> Vec<f32> {
        if (self.tempo - 1.0).abs() < 1e-6 {
            return Vec::new();
        }
        let mut out: Vec<f32> = self.tail.clone();
        let ch = self.ch;
        let rest = (self.nom as usize * ch).min(self.inp.len());
        let left = (self.inp.len() - rest) / ch;
        let n = (left as f64 / self.tempo) as usize;
        for i in 0..n {
            let j = rest / ch + (i as f64 * self.tempo) as usize;
            if (j + 1) * ch <= self.inp.len() {
                out.extend_from_slice(&self.inp[j * ch..(j + 1) * ch]);
            }
        }
        self.reset();
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stretch_keeps_length_ratio() {
        let rate = 48000;
        let sine: Vec<f32> = (0..rate * 4)
            .flat_map(|i| {
                let v = (i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5;
                [v, v]
            })
            .collect();
        for t in [0.5, 1.5, 2.0, 3.0] {
            let mut s = Stretch::new(rate as u32);
            s.set_tempo(t);
            let mut out = Vec::new();
            for ch in sine.chunks(4096) {
                out.extend(s.process(ch));
            }
            out.extend(s.flush());
            let want = sine.len() as f64 / t;
            let got = out.len() as f64;
            assert!(
                (got / want - 1.0).abs() < 0.03,
                "tempo {t}: {got} vs {want}"
            );
            assert!(out.iter().all(|x| x.abs() < 0.8), "no clipping/garbage");
        }
    }
    /// Диджей (1.39): скорость плавно вернулась к обычной, обработка снята — ни щелчка, ни скачка.
    #[test]
    fn glide_and_release_are_seamless() {
        let rate = 48000;
        let x: Vec<f32> = (0..rate * 6)
            .flat_map(|i| {
                let v = (i as f32 * 220.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5;
                [v, v]
            })
            .collect();
        let mut s = Stretch::with(rate as u32, 2, 8);
        s.set_tempo(1.05);
        let mut out = Vec::new();
        for (i, ch) in x.chunks(4096).enumerate() {
            if i == 100 {
                out.extend(s.release());
            } else if i > 60 {
                s.glide((1.05 - (i - 60) as f64 * 0.002).max(1.0));
            }
            out.extend(s.process(ch));
        }
        let step = 220.0 * std::f32::consts::TAU / rate as f32 * 0.5;
        let (worst, at) = out
            .chunks_exact(2)
            .zip(out.chunks_exact(2).skip(1))
            .enumerate()
            .map(|(i, (a, b))| ((a[0] - b[0]).abs(), i))
            .fold((0f32, 0), |m, x| if x.0 > m.0 { x } else { m });
        assert!(worst < step * 1.5, "скачок {worst} на кадре {at} при шаге {step}");
    }
}
