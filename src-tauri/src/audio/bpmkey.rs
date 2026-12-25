//! Темп (BPM) и тональность трека (1.34). Считается в фоне по одному треку за раз и хранится
//! в кэше (`bpmkey` в папке данных). Если в тегах уже есть BPM и тональность (их пишут
//! DJ-программы), берём их.
//!
//! Темп: огибающая атак (спектральный поток, 86 кадров/с) → автокорреляция → лучший период
//! с весом около 120 BPM и проверкой удвоенного периода; итог приводится к 70–180 BPM.
//! Тональность: хрома (12 нот) по спектру 80–2000 Гц → корреляция с профилями
//! Крумхансла–Кесслер для 24 тональностей.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

/// Частота анализа: до 5,5 кГц хватает и атакам, и нотам.
const SR: u32 = 11025;
/// Сколько секунд трека слушаем (с 10-й секунды, если трек длинный).
const LISTEN: f64 = 150.0;
const VER: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct BpmKey {
    #[serde(default)]
    ver: u32,
    #[serde(default)]
    mtime: u64,
    #[serde(default)]
    size: u64,
    /// Темп, удары в минуту (0 — не определён).
    pub bpm: f32,
    /// Тональность: «Am», «C», «F#m»… (пусто — не определена).
    pub key: String,
    /// Откуда: «tag» — из тегов файла, «calc» — посчитано.
    pub src: String,
}

static BUSY: Mutex<()> = Mutex::new(());

pub(crate) fn file_stamp(path: &str) -> (u64, u64) {
    let p = Path::new(crate::cue::file_part(path));
    let m = fs::metadata(p).ok();
    let mtime = m
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs());
    (mtime, m.map_or(0, |m| m.len()))
}

fn cache_file(dir: &Path, path: &str) -> PathBuf {
    dir.join(format!("{:x}.json", md5::compute(path.as_bytes())))
}

/// Темп и тональность из тегов (TBPM / TKEY и аналоги).
fn from_tags(path: &str) -> Option<BpmKey> {
    use lofty::prelude::*;
    use lofty::tag::ItemKey;
    if path.contains('|') {
        return None; // трек из CUE: теги у всего файла
    }
    let f = crate::read_tagged(Path::new(path)).ok()?;
    let tag = f.primary_tag().or_else(|| f.first_tag())?;
    let bpm = tag
        .get_string(&ItemKey::Bpm)
        .or_else(|| tag.get_string(&ItemKey::IntegerBpm))
        .and_then(|s| s.trim().replace(',', ".").parse::<f32>().ok())
        .filter(|b| (30.0..=300.0).contains(b))?;
    let key = tag
        .get_string(&ItemKey::InitialKey)
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if key.is_empty() {
        return None; // одного BPM мало для умного микса — досчитаем тональность сами
    }
    Some(BpmKey {
        bpm,
        key,
        src: "tag".into(),
        ..Default::default()
    })
}

pub fn get(dir: &Path, path: &str) -> Result<BpmKey, String> {
    let (mtime, size) = file_stamp(path);
    let cf = cache_file(dir, path);
    let cached = || -> Option<BpmKey> {
        let w: BpmKey = serde_json::from_slice(&fs::read(&cf).ok()?).ok()?;
        (w.ver == VER && w.mtime == mtime && w.size == size).then_some(w)
    };
    if let Some(w) = cached() {
        return Ok(w);
    }
    let mut r = match from_tags(path) {
        Some(r) => r,
        None => {
            // Один расчёт за раз: декодирование нагружает процессор.
            let _g = BUSY.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(w) = cached() {
                return Ok(w);
            }
            analyze_file(path)?
        }
    };
    r.ver = VER;
    r.mtime = mtime;
    r.size = size;
    let _ = fs::create_dir_all(dir);
    if let Ok(b) = serde_json::to_vec(&r) {
        let _ = fs::write(&cf, b);
    }
    Ok(r)
}

fn analyze_file(path: &str) -> Result<BpmKey, String> {
    let want = ((LISTEN + 10.0) * SR as f64) as usize;
    let mut pcm: Vec<f32> = Vec::with_capacity(want);
    super::pcm_mono(path, 0.0, SR, |chunk, _| {
        pcm.extend_from_slice(&chunk);
        pcm.len() < want
    })?;
    // Вступление часто без ритма: длинный трек слушаем с 10-й секунды.
    let skip = if pcm.len() > 40 * SR as usize {
        10 * SR as usize
    } else {
        0
    };
    Ok(analyze(&pcm[skip.min(pcm.len())..]))
}

/// Анализ моно-сигнала с частотой `SR`.
pub fn analyze(x: &[f32]) -> BpmKey {
    let (bpm, key) = (tempo(x), key(x));
    BpmKey {
        bpm,
        key,
        src: "calc".into(),
        ..Default::default()
    }
}

fn hann(n: usize) -> Vec<f32> {
    (0..n)
        .map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / n as f32).cos())
        .collect()
}

/// Спектры кадров: `f(номер, модули)`.
fn frames(x: &[f32], n: usize, hop: usize, mut f: impl FnMut(&[f32])) {
    if x.len() < n {
        return;
    }
    let mut planner = RealFftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(n);
    let win = hann(n);
    let mut inp = fft.make_input_vec();
    let mut out = fft.make_output_vec();
    let mut mag = vec![0f32; n / 2 + 1];
    let mut i = 0;
    while i + n <= x.len() {
        for k in 0..n {
            inp[k] = x[i + k] * win[k];
        }
        if fft.process(&mut inp, &mut out).is_ok() {
            for (m, c) in mag.iter_mut().zip(out.iter()) {
                *m = c.norm();
            }
            f(&mag);
        }
        i += hop;
    }
}

fn tempo(x: &[f32]) -> f32 {
    const N: usize = 1024;
    const HOP: usize = 128;
    let fps = SR as f32 / HOP as f32;
    // Огибающая атак: рост логарифма спектра (только вверх), до 5 кГц.
    let mut prev: Vec<f32> = Vec::new();
    let mut env: Vec<f32> = Vec::new();
    frames(x, N, HOP, |mag| {
        let cur: Vec<f32> = mag.iter().map(|m| (1.0 + 100.0 * m).ln()).collect();
        let flux = if prev.is_empty() {
            0.0
        } else {
            cur.iter().zip(&prev).map(|(c, p)| (c - p).max(0.0)).sum()
        };
        env.push(flux);
        prev = cur;
    });
    if env.len() < (fps * 8.0) as usize {
        return 0.0;
    }
    // Убрать медленный уровень: вычесть скользящее среднее за ~0,5 с.
    let w = (fps * 0.25) as usize;
    let mut pre = vec![0f64; env.len() + 1];
    for (i, v) in env.iter().enumerate() {
        pre[i + 1] = pre[i] + *v as f64;
    }
    let o: Vec<f32> = (0..env.len())
        .map(|i| {
            let a = i.saturating_sub(w);
            let b = (i + w + 1).min(env.len());
            let mean = (pre[b] - pre[a]) / (b - a) as f64;
            (env[i] as f64 - mean).max(0.0) as f32
        })
        .collect();
    // Автокорреляция для периодов 50…220 BPM и вдвое длиннее (для проверки).
    let lag_min = (60.0 * fps / 220.0).floor() as usize;
    let lag_max = (60.0 * fps / 50.0).ceil() as usize;
    let ac = |l: usize| -> f32 {
        if l >= o.len() {
            return 0.0;
        }
        let n = o.len() - l;
        let s: f32 = o[..n].iter().zip(&o[l..]).map(|(a, b)| a * b).sum();
        s / n as f32
    };
    let acs: Vec<f32> = (0..=4 * lag_max + 8).map(ac).collect();
    let zero = acs[0].max(1e-9);
    let score = |l: usize| -> f32 {
        let bpm = 60.0 * fps / l as f32;
        // Предпочтение темпов около 120 BPM (ширина — около октавы).
        let oct = (bpm / 120.0).log2();
        let wgt = (-0.5 * (oct / 0.9).powi(2)).exp();
        wgt * (acs[l] + 0.5 * acs.get(2 * l).copied().unwrap_or(0.0)) / zero
    };
    let best = (lag_min..=lag_max)
        .max_by(|a, b| score(*a).total_cmp(&score(*b)))
        .unwrap_or(lag_min);
    if acs[best] <= 0.0 {
        return 0.0;
    }
    // Уточнение: дробный период, при котором сумма автокорреляции на 1–4 периодах наибольшая.
    let interp = |l: f32| -> f32 {
        let i = l.floor() as usize;
        let fr = l - i as f32;
        if i + 1 >= acs.len() {
            return 0.0;
        }
        acs[i] * (1.0 - fr) + acs[i + 1] * fr
    };
    let comb = |l: f32| -> f32 { (1..=4).map(|k| interp(k as f32 * l)).sum() };
    let mut lag = best as f32;
    let mut top = f32::MIN;
    let mut l = best as f32 - 1.0;
    while l <= best as f32 + 1.0 {
        let v = comb(l);
        if v > top {
            top = v;
            lag = l;
        }
        l += 0.02;
    }
    let shift = lag - best as f32;
    let mut bpm = 60.0 * fps / (best as f32 + shift);
    while bpm < 70.0 {
        bpm *= 2.0;
    }
    while bpm > 180.0 {
        bpm /= 2.0;
    }
    (bpm * 10.0).round() / 10.0
}

const NOTES: [&str; 12] = [
    "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B",
];
const MAJOR: [f32; 12] = [
    6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const MINOR: [f32; 12] = [
    6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

fn pearson(a: &[f32; 12], b: &[f32; 12]) -> f32 {
    let ma = a.iter().sum::<f32>() / 12.0;
    let mb = b.iter().sum::<f32>() / 12.0;
    let (mut num, mut da, mut db) = (0.0, 0.0, 0.0);
    for i in 0..12 {
        let (x, y) = (a[i] - ma, b[i] - mb);
        num += x * y;
        da += x * x;
        db += y * y;
    }
    num / (da.sqrt() * db.sqrt()).max(1e-9)
}

fn key(x: &[f32]) -> String {
    const N: usize = 8192;
    const HOP: usize = 4096;
    // Номер ноты для каждого бина 80…2000 Гц.
    let pcs: Vec<Option<usize>> = (0..=N / 2)
        .map(|k| {
            let f = k as f32 * SR as f32 / N as f32;
            (80.0..=2000.0).contains(&f).then(|| {
                let midi = 69.0 + 12.0 * (f / 440.0).log2();
                (midi.round() as i32).rem_euclid(12) as usize
            })
        })
        .collect();
    let mut chroma = [0f32; 12];
    let mut used = 0;
    frames(x, N, HOP, |mag| {
        let mut c = [0f32; 12];
        for (k, pc) in pcs.iter().enumerate() {
            if let Some(pc) = pc {
                c[*pc] += mag[k].sqrt();
            }
        }
        let top = c.iter().cloned().fold(0f32, f32::max);
        if top > 1e-3 {
            // Каждый кадр с одинаковым весом: громкий припев не перекрывает куплет.
            for i in 0..12 {
                chroma[i] += c[i] / top;
            }
            used += 1;
        }
    });
    if used < 8 {
        return String::new();
    }
    let mut best = (f32::MIN, String::new());
    for tonic in 0..12 {
        for (prof, minor) in [(&MAJOR, false), (&MINOR, true)] {
            let mut p = [0f32; 12];
            for i in 0..12 {
                p[(i + tonic) % 12] = prof[i];
            }
            let r = pearson(&chroma, &p);
            if r > best.0 {
                best = (
                    r,
                    format!("{}{}", NOTES[tonic], if minor { "m" } else { "" }),
                );
            }
        }
    }
    best.1
}

/// Темп и тональность трека: из кэша, тегов или посчитать.
#[tauri::command]
pub async fn audio_bpmkey(app: AppHandle, path: String) -> Result<BpmKey, String> {
    if crate::yandex::is_ym(&path) {
        return Err("Трек Яндекса не анализируется".into());
    }
    let dir = crate::data_dir(&app).join("bpmkey");
    tauri::async_runtime::spawn_blocking(move || get(&dir, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Щелчки 128 BPM поверх аккорда ля минор.
    #[test]
    fn clicks_and_chord() {
        let secs = 30.0;
        let n = (secs * SR as f32) as usize;
        let beat = 60.0 / 128.0;
        let notes = [220.0f32, 261.63, 329.63, 440.0];
        let x: Vec<f32> = (0..n)
            .map(|i| {
                let t = i as f32 / SR as f32;
                let ph = t % beat;
                let click = if ph < 0.03 {
                    (1.0 - ph / 0.03) * ((t * 2000.0).sin())
                } else {
                    0.0
                };
                let chord: f32 = notes
                    .iter()
                    .map(|f| (2.0 * std::f32::consts::PI * f * t).sin())
                    .sum::<f32>()
                    * 0.1;
                click * 0.8 + chord
            })
            .collect();
        let r = analyze(&x);
        assert!((r.bpm - 128.0).abs() < 1.0, "bpm {}", r.bpm);
        assert_eq!(r.key, "Am");
    }
}
