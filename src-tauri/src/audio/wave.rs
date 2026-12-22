//! Волна трека для полосы перемотки и разметка конца трека для умного кроссфейда (1.22).
//! Считается в фоне по одному треку за раз и хранится в кэше (`waves` в папке данных).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::decode;

/// Столбиков волны на трек.
pub const BARS: usize = 600;
/// Окно анализа — 50 мс.
const WIN: f64 = 0.05;
/// Версия расчёта: при изменении формулы старый кэш пересчитывается.
const VER: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Wave {
    ver: u32,
    mtime: u64,
    size: u64,
    /// Высота столбиков 0…255.
    pub peaks: Vec<u8>,
    /// Длина трека, с.
    pub duration: f64,
    /// Где кончается звук (дальше тишина), с.
    pub end: f64,
    /// Длина затухания перед концом, с: от места, где трек начал стихать, до `end`.
    pub fade: f64,
}

static BUSY: Mutex<()> = Mutex::new(());

pub(super) fn file_stamp(path: &str) -> (u64, u64) {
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

/// Из кэша или посчитать заново.
pub fn get(dir: &Path, path: &str) -> Result<Wave, String> {
    let (mtime, size) = file_stamp(path);
    let cf = cache_file(dir, path);
    let cached = || -> Option<Wave> {
        let w: Wave = serde_json::from_slice(&fs::read(&cf).ok()?).ok()?;
        (w.ver == VER && w.mtime == mtime && w.size == size).then_some(w)
    };
    if let Some(w) = cached() {
        return Ok(w);
    }
    // Один расчёт за раз: декодирование целиком нагружает процессор.
    let _g = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(w) = cached() {
        return Ok(w);
    }
    let mut w = analyze(path)?;
    w.ver = VER;
    w.mtime = mtime;
    w.size = size;
    let _ = fs::create_dir_all(dir);
    if let Ok(b) = serde_json::to_vec(&w) {
        let _ = fs::write(&cf, b);
    }
    Ok(w)
}

fn analyze(path: &str) -> Result<Wave, String> {
    let mut src = decode::open(Path::new(path))?;
    let rate = src.rate().max(1);
    let win = ((rate as f64 * WIN) as usize).max(1);
    // По окну: пик и среднеквадратичное.
    let mut peak: Vec<f32> = Vec::new();
    let mut rms: Vec<f32> = Vec::new();
    let (mut pk, mut sq, mut n) = (0f32, 0f64, 0usize);
    while let Some(b) = src.next_block()? {
        let st = decode::to_stereo(&b, src.channels());
        for f in st.chunks_exact(2) {
            let v = f[0].abs().max(f[1].abs());
            pk = pk.max(v);
            sq += (v as f64) * (v as f64);
            n += 1;
            if n == win {
                peak.push(pk);
                rms.push((sq / n as f64).sqrt() as f32);
                pk = 0.0;
                sq = 0.0;
                n = 0;
            }
        }
    }
    if n > 0 {
        peak.push(pk);
        rms.push((sq / n as f64).sqrt() as f32);
    }
    let frames = peak.len();
    let duration = frames as f64 * WIN;
    if frames == 0 {
        return Ok(Wave::default());
    }

    // Столбики: максимум RMS в своём отрезке, нормированный по самому громкому месту.
    let top = rms.iter().cloned().fold(1e-6f32, f32::max);
    let mut peaks = Vec::with_capacity(BARS);
    for i in 0..BARS {
        let a = i * frames / BARS;
        let b = ((i + 1) * frames / BARS).max(a + 1).min(frames);
        let m = rms[a.min(frames - 1)..b]
            .iter()
            .cloned()
            .fold(0f32, f32::max);
        // Корень делает тихие места заметнее, как привычно глазу.
        peaks.push(((m / top).sqrt() * 255.0).round().min(255.0) as u8);
    }

    // Конец звука: последнее окно громче −60 дБ.
    let last = peak.iter().rposition(|&p| p > 0.001).unwrap_or(frames - 1);
    let end = (last + 1) as f64 * WIN;

    // Затухание: громкость за секунду (20 окон) сравниваем с обычной громкостью трека
    // (70-й перцентиль). Где трек в последний раз был не тише на 8 дБ — там начало затухания.
    let db = |x: f32| 20.0 * x.max(1e-6).log10();
    let mut sorted: Vec<f32> = rms[..=last].to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let reference = db(sorted[(sorted.len() * 7 / 10).min(sorted.len() - 1)]);
    let smooth = |i: usize| {
        let a = i.saturating_sub(10);
        let b = (i + 10).min(last + 1);
        let s: f64 = rms[a..b].iter().map(|&v| (v as f64) * (v as f64)).sum();
        (s / (b - a).max(1) as f64).sqrt() as f32
    };
    let mut fade_start = last;
    let limit = (20.0 / WIN) as usize; // дальше 20 с от конца не ищем
    let mut i = last;
    while i > 0 && last - i < limit {
        if db(smooth(i)) >= reference - 8.0 {
            fade_start = i;
            break;
        }
        i -= 1;
    }
    if last - i >= limit {
        fade_start = last.saturating_sub(limit);
    }
    let fade = ((last - fade_start) as f64 * WIN).max(0.0);

    Ok(Wave {
        peaks,
        duration,
        end,
        fade,
        ..Default::default()
    })
}
