//! Измерения (2.3): слепой тест «оригинал против MP3», тон для проверки слуха и громкость под шум
//! комнаты. Всё считается на ПК: звук микрофона не записывается и никуда не уходит, от него остаётся
//! одно число — уровень шума.

use super::sinc::Sinc;
use super::{decode, emit, mixer, rate_now, unpark};
use mp3lame_encoder::{Bitrate, Builder, DualPcm, FlushNoGap, Quality};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::VecDeque;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc;
use std::time::Duration;

// ---------------- Слепой тест ----------------

/// Секунд в отрывке: он играет по кругу.
const PIECE: f64 = 12.0;

/// Отрывок в двух видах, уже в частоте устройства; переключение — за 8 мс, без щелчка.
pub struct Blind {
    pair: [Vec<f32>; 2],
    at: usize,
    which: usize,
    w: f32,
    dw: f32,
    pub paused: bool,
}

impl Blind {
    fn new(a: Vec<f32>, b: Vec<f32>, rate: u32) -> Blind {
        let n = a.len().min(b.len()) / 2 * 2;
        let cut = |mut v: Vec<f32>| {
            v.truncate(n);
            // Стык круга — через тишину.
            let k = (rate as usize / 50).min(n / 2);
            for i in 0..k {
                let g = i as f32 / k as f32;
                for c in 0..2 {
                    v[i * 2 + c] *= g;
                    v[n - 2 - i * 2 + c] *= g;
                }
            }
            v
        };
        Blind {
            pair: [cut(a), cut(b)],
            at: 0,
            which: 0,
            w: 0.0,
            dw: 1.0 / (0.008 * rate as f32),
            paused: true,
        }
    }

    pub fn pull(&mut self, out: &mut [f32]) {
        let n = self.pair[0].len() / 2;
        if self.paused || n == 0 {
            out.iter_mut().for_each(|v| *v = 0.0);
            return;
        }
        for f in out.chunks_exact_mut(2) {
            let goal = self.which as f32;
            self.w += (goal - self.w).clamp(-self.dw, self.dw);
            for (c, y) in f.iter_mut().enumerate() {
                let (a, b) = (self.pair[0][self.at * 2 + c], self.pair[1][self.at * 2 + c]);
                *y = if self.w == 0.0 { a } else { a + (b - a) * self.w };
            }
            self.at = (self.at + 1) % n;
        }
    }
}

/// Отрывок файла: стерео в его частоте.
fn piece(path: &str, start: f64) -> Result<(Vec<f32>, u32, bool), String> {
    let mut src = decode::open(Path::new(path))?;
    let sr = src.rate().max(1);
    if start > 0.0 {
        src.seek((start * sr as f64) as u64)?;
    }
    let need = (PIECE * sr as f64) as usize * 2;
    let mut v = Vec::with_capacity(need);
    while v.len() < need {
        match src.next_block()? {
            Some(b) => v.extend(decode::to_stereo(&b, src.channels())),
            None => break,
        }
    }
    v.truncate(need);
    if v.len() < sr as usize * 4 {
        return Err("отрывок слишком короткий".into());
    }
    Ok((v, sr, super::quality::lossless(&src.codec())))
}

fn mp3(v: &[f32], sr: u32, kbps: u32) -> Result<Vec<u8>, String> {
    let e = |e: mp3lame_encoder::BuildError| format!("кодер MP3: {e:?}");
    let rate = match kbps {
        0..=96 => Bitrate::Kbps96,
        97..=128 => Bitrate::Kbps128,
        129..=192 => Bitrate::Kbps192,
        193..=256 => Bitrate::Kbps256,
        _ => Bitrate::Kbps320,
    };
    let mut b = Builder::new().ok_or("кодер MP3 не запустился")?;
    b.set_num_channels(2).map_err(e)?;
    b.set_sample_rate(sr).map_err(e)?;
    b.set_brate(rate).map_err(e)?;
    b.set_quality(Quality::NearBest).map_err(e)?;
    b.set_to_write_vbr_tag(false).map_err(e)?;
    let mut enc = b.build().map_err(e)?;
    let (l, r): (Vec<f32>, Vec<f32>) = v.chunks_exact(2).map(|f| (f[0], f[1])).unzip();
    let mut out: Vec<u8> = Vec::with_capacity(mp3lame_encoder::max_required_buffer_size(l.len()) + 8192);
    let n = enc
        .encode(DualPcm { left: &l, right: &r }, out.spare_capacity_mut())
        .map_err(|e| format!("кодер MP3: {e:?}"))?;
    // Кодер записал ровно `n` байт.
    unsafe { out.set_len(out.len() + n) };
    out.reserve(8192);
    let n = enc
        .flush::<FlushNoGap>(out.spare_capacity_mut())
        .map_err(|e| format!("кодер MP3: {e:?}"))?;
    unsafe { out.set_len(out.len() + n) };
    Ok(out)
}

/// На сколько кадров `b` опаздывает за `a` (кодер добавляет задержку), и `b` без неё.
fn align(a: &[f32], b: Vec<f32>) -> Vec<f32> {
    const LAG: usize = 4000;
    let mono = |v: &[f32]| -> Vec<f32> { v.chunks_exact(2).map(|f| f[0] + f[1]).collect() };
    let (x, y) = (mono(a), mono(&b));
    // Самое громкое место: по тишине не сравнить.
    let len = 8192.min(x.len() / 2);
    let from = (0..x.len().saturating_sub(len + LAG))
        .step_by(4096)
        .max_by(|&i, &j| {
            let p = |i: usize| x[i..i + len].iter().map(|v| v * v).sum::<f32>();
            p(i).total_cmp(&p(j))
        })
        .unwrap_or(0);
    let best = (0..LAG)
        .filter(|d| from + d + len <= y.len())
        .max_by(|&p, &q| {
            let c = |d: usize| -> f32 {
                x[from..from + len].iter().zip(&y[from + d..]).map(|(a, b)| a * b).sum()
            };
            c(p).total_cmp(&c(q))
        })
        .unwrap_or(0);
    b[best * 2..].to_vec()
}

fn pair(path: &str, start: f64, kbps: u32) -> Result<(Vec<f32>, Vec<f32>, u32, bool), String> {
    let (v, sr, clean) = piece(path, start)?;
    // MP3 бывает до 48 кГц: запись выше пересчитываем так же, как это сделал бы любой кодер.
    let msr = if sr == 44_100 || sr == 48_000 { sr } else { 44_100 };
    let small = Sinc::convert(v.clone(), sr, msr);
    let bytes = mp3(&small, msr, kbps)?;
    let file = std::env::temp_dir().join(format!("glow-blind-{}.mp3", std::process::id()));
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    let back = || -> Result<Vec<f32>, String> {
        let mut src = decode::open(&file)?;
        let mut out = Vec::new();
        while let Some(b) = src.next_block()? {
            out.extend(decode::to_stereo(&b, src.channels()));
        }
        Ok(out)
    };
    let r = back();
    let _ = std::fs::remove_file(&file);
    let b = Sinc::convert(align(&small, r?), msr, sr);
    Ok((v, b, sr, clean))
}

#[derive(Serialize)]
pub struct Ready {
    /// Сам файл без потерь: иначе сравнивается MP3 с тем, что уже сжато.
    lossless: bool,
}

/// Приготовить отрывок трека и его же в MP3. Обычная музыка на это время замолкает.
#[tauri::command]
pub async fn blind_load(path: String, start: f64, kbps: u32) -> Result<Ready, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (a, b, sr, lossless) = pair(&path, start, kbps)?;
        let dev = rate_now();
        let blind = Blind::new(Sinc::convert(a, sr, dev), Sinc::convert(b, sr, dev), dev);
        mixer().blind = Some(blind);
        Ok(Ready { lossless })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Что слышно: 0 — оригинал, 1 — MP3; None — пауза.
#[tauri::command]
pub fn blind_play(which: Option<usize>) {
    if let Some(b) = mixer().blind.as_mut() {
        b.paused = which.is_none();
        if let Some(w) = which {
            b.which = w.min(1);
        }
    }
    if which.is_some() {
        unpark();
    }
}

#[tauri::command]
pub fn blind_stop() {
    mixer().blind = None;
}

// ---------------- Тон для проверки слуха ----------------

/// Прерывистый тон в одно ухо: так его легче отличить от шума в голове.
pub struct Tone {
    want: Option<ToneSpec>,
    now: Option<ToneSpec>,
    phase: f64,
    t: u64,
    env: f32,
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
pub struct ToneSpec {
    hz: f64,
    /// Уровень относительно полной шкалы, дБ.
    db: f32,
    /// 0 — левое, 1 — правое.
    ear: usize,
}

impl Tone {
    fn new() -> Tone {
        Tone {
            want: None,
            now: None,
            phase: 0.0,
            t: 0,
            env: 0.0,
        }
    }

    /// Поверх всего: эквалайзер, места и громкость Glow на тон не действуют.
    pub fn render(&mut self, out: &mut [f32], rate: u32) {
        let step = 1.0 / (0.03 * rate as f32);
        let (on, all) = (rate as u64 * 28 / 100, rate as u64 / 2);
        for f in out.chunks_exact_mut(2) {
            // Новый тон вступает, когда старый стих.
            if self.env == 0.0 && self.now != self.want {
                self.now = self.want;
                self.t = 0;
                self.phase = 0.0;
            }
            let live = self.now == self.want && self.now.is_some() && self.t % all < on;
            self.env = (self.env + if live { step } else { -step }).clamp(0.0, 1.0);
            self.t += 1;
            f.fill(0.0);
            if let Some(s) = self.now {
                let g = 10f32.powf(s.db.clamp(-110.0, -12.0) / 20.0);
                let e = self.env * self.env * (3.0 - 2.0 * self.env);
                f[s.ear.min(1)] = (self.phase * std::f64::consts::TAU).sin() as f32 * g * e;
                self.phase = (self.phase + s.hz.clamp(20.0, 20_000.0) / rate as f64).fract();
            }
        }
    }
}

/// Включить тон, сменить его или замолчать (None). `on: false` — проверка закончена.
#[tauri::command]
pub fn tone_set(on: bool, tone: Option<ToneSpec>) {
    {
        let mut m = mixer();
        if !on {
            m.tone = None;
            return;
        }
        m.tone.get_or_insert_with(Tone::new).want = tone;
    }
    unpark();
}

// ---------------- Громкость под шум комнаты ----------------

/// Поправка громкости, дБ (биты f32): её плавно берёт микшер.
static BOOST: AtomicU32 = AtomicU32::new(0);

pub fn boost() -> f32 {
    f32::from_bits(BOOST.load(Ordering::Relaxed))
}

static NOISE: std::sync::Mutex<Option<mpsc::Sender<()>>> = std::sync::Mutex::new(None);

/// Отделяет шум комнаты от музыки из колонок: громкость микрофона = шум + k · громкость музыки.
/// Прямую через эти точки проводим за последние полминуты; где музыки нет, остаётся шум.
#[derive(Default)]
pub struct Room {
    pts: VecDeque<(f64, f64)>,
}

impl Room {
    const WIN: usize = 120;

    /// Очередная четверть секунды: энергия микрофона и сыгранной музыки. Ответ — шум, дБ.
    pub fn feed(&mut self, mic: f64, own: f64) -> Option<f64> {
        self.pts.push_back((mic, own));
        while self.pts.len() > Self::WIN {
            self.pts.pop_front();
        }
        if self.pts.len() < 12 {
            return None;
        }
        // Хлопок двери и разговор рядом — не шум комнаты: самые громкие четверти не берём.
        let mut v: Vec<_> = self.pts.iter().copied().collect();
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        let low = v[v.len() / 5].0;
        v.truncate(v.len() * 9 / 10);
        let n = v.len() as f64;
        let (mx, my) = (
            v.iter().map(|p| p.1).sum::<f64>() / n,
            v.iter().map(|p| p.0).sum::<f64>() / n,
        );
        let sxx = v.iter().map(|p| (p.1 - mx).powi(2)).sum::<f64>();
        let sxy = v.iter().map(|p| (p.1 - mx) * (p.0 - my)).sum::<f64>();
        let k = if sxx > 1e-18 { (sxy / sxx).max(0.0) } else { 0.0 };
        // Ошибка прямой не должна увести шум в ноль или выше самых тихих мест.
        let noise = (my - k * mx).clamp(low * 0.002, low.max(1e-12));
        Some(10.0 * noise.max(1e-12).log10())
    }
}

/// Поправка: каждые 10 дБ шума — 5 дБ громкости, не больше `max` и не меньше −6.
pub fn lift(noise: f64, base: f64, max: f64) -> f64 {
    let d = noise - base;
    let d = if d.abs() < 2.0 { 0.0 } else { d - 2.0 * d.signum() };
    (d * 0.5).clamp(-6.0, max)
}

/// Включить: первые секунды — «обычный» шум, дальше громкость следует за ним. Событие `noise` {db, gain}.
#[tauri::command]
pub async fn noise_start(max: f64) -> Result<(), String> {
    noise_stop();
    let (tx, rx) = mpsc::channel::<()>();
    let (ready, wait) = mpsc::channel::<Result<(), String>>();
    std::thread::Builder::new()
        .name("glow-noise".into())
        .spawn(move || {
            let (atx, arx) = mpsc::channel::<Vec<f32>>();
            let _mic = match crate::voice::open_mic(atx) {
                Ok(s) => s,
                Err(e) => {
                    let _ = ready.send(Err(e));
                    return;
                }
            };
            let _ = ready.send(Ok(()));
            let max = max.clamp(0.0, 12.0);
            let mut room = Room::default();
            let (mut base, mut gain, mut n) = (None, 0f64, 0u32);
            // Четверть секунды: микрофон успевает прислать несколько кусков.
            while let Err(mpsc::RecvTimeoutError::Timeout) = rx.recv_timeout(Duration::from_millis(250)) {
                let v: Vec<f32> = arx.try_iter().flatten().collect();
                let own = mixer().take_power();
                if v.is_empty() {
                    continue;
                }
                let mic = v.iter().map(|x| (x * x) as f64).sum::<f64>() / v.len() as f64;
                n += 1;
                let Some(db) = room.feed(mic, own) else { continue };
                // «Обычный» шум — первые пять секунд.
                let b = *base.get_or_insert(db);
                if n < 20 {
                    base = Some(b + (db - b) * 0.2);
                }
                let want = lift(db, base.unwrap(), max);
                // Не быстрее 1 дБ в секунду: изменение не слышно как изменение.
                gain += (want - gain).clamp(-0.25, 0.25);
                BOOST.store((gain as f32).to_bits(), Ordering::Relaxed);
                if n % 4 == 0 {
                    emit("noise", json!({ "db": db, "gain": gain }));
                }
            }
            BOOST.store(0, Ordering::Relaxed);
        })
        .map_err(|e| e.to_string())?;
    let r = tauri::async_runtime::spawn_blocking(move || {
        wait.recv_timeout(Duration::from_secs(8))
            .unwrap_or_else(|_| Err("Микрофон не ответил".into()))
    })
    .await
    .map_err(|e| e.to_string())?;
    if r.is_ok() {
        *NOISE.lock().unwrap() = Some(tx);
    }
    r
}

#[tauri::command]
pub fn noise_stop() {
    // Поток видит закрытый канал и отпускает микрофон.
    *NOISE.lock().unwrap() = None;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mp3_twin_is_aligned_and_loses_treble() {
        let sr = 44_100;
        let mut s = 7u32;
        let v: Vec<f32> = (0..sr as usize * 4)
            .flat_map(|i| {
                s = s.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let n = (s >> 8) as f32 / 8_388_608.0 - 1.0;
                let t = i as f32 / sr as f32;
                let x = (t * 440.0 * std::f32::consts::TAU).sin() * 0.3 * (1.0 + (t * 9.0).sin()) + n * 0.03;
                [x, x * 0.7]
            })
            .collect();
        let file = std::env::temp_dir().join(format!("glow-blindsrc-{}.wav", std::process::id()));
        crate::audio::wave_file(&file, &v, sr);
        let (a, b, r, clean) = pair(file.to_str().unwrap(), 0.0, 128).unwrap();
        let _ = std::fs::remove_file(&file);
        assert!(r == sr && clean);
        let mid = sr as usize * 2;
        let (mut e, mut p) = (0f64, 0f64);
        for i in mid..mid + 40_000 {
            e += ((a[i] - b[i]) as f64).powi(2);
            p += (a[i] as f64).powi(2);
        }
        let snr = 10.0 * (p / e).log10();
        assert!(snr > 12.0 && snr < 60.0, "MP3 рядом с оригиналом: {snr}");
    }

    #[test]
    fn blind_switch_has_no_click() {
        let v: Vec<f32> = (0..48_000).flat_map(|i| [(i as f32 * 0.02).sin() * 0.5; 2]).collect();
        let mut b = Blind::new(v.clone(), v.iter().map(|x| x * -1.0).collect(), 48_000);
        b.paused = false;
        let mut out = vec![0f32; 48_000];
        b.pull(&mut out[..24_000]);
        b.which = 1;
        b.pull(&mut out[24_000..]);
        assert!((0..23_999).all(|i| (out[i * 2 + 2] - out[i * 2]).abs() < 0.03));
        assert_eq!(b.w, 1.0);
    }

    #[test]
    fn tone_goes_to_one_ear() {
        let mut t = Tone::new();
        t.want = Some(ToneSpec { hz: 1000.0, db: -20.0, ear: 1 });
        let mut out = vec![0f32; 48_000];
        t.render(&mut out, 48_000);
        let top = |out: &[f32], c: usize| out.iter().skip(c).step_by(2).fold(0f32, |m, v| m.max(v.abs()));
        assert_eq!(top(&out, 0), 0.0);
        assert!((top(&out, 1) - 0.1).abs() < 1e-3, "{}", top(&out, 1));
        t.want = None;
        t.render(&mut out, 48_000);
        t.render(&mut out, 48_000);
        assert!(out.iter().all(|v| *v == 0.0));
    }

    #[test]
    fn noise_is_told_from_music() {
        let run = |noise: f64, leak: f64| {
            let mut r = Room::default();
            let mut last = None;
            for i in 0..200 {
                let own = 0.02 * (1.0 + (i as f64 * 0.9).sin()) + 0.001;
                last = r.feed(noise * (1.0 + 0.1 * (i as f64 * 2.3).cos()) + leak * own, own);
            }
            last.unwrap()
        };
        let quiet = run(1e-6, 0.01);
        assert!((quiet + 60.0).abs() < 3.0, "тихо: {quiet}");
        // Та же комната, колонки громче: музыка не принята за шум.
        assert!((run(1e-6, 0.03) - quiet).abs() < 3.0);
        let loud = run(1e-4, 0.01);
        assert!((loud + 40.0).abs() < 2.0, "шумно: {loud}");
        assert_eq!(lift(-60.0, -60.0, 8.0), 0.0);
        assert_eq!(lift(-40.0, -60.0, 8.0), 8.0);
        assert!((lift(-50.0, -60.0, 8.0) - 4.0).abs() < 1e-9);
        assert_eq!(lift(-90.0, -60.0, 8.0), -6.0);
    }
}
