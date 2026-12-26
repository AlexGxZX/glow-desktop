// Glow — audio/quality.rs (2.2): честное ли качество. Ищет «FLAC из MP3» по срезу верхних частот, дутый битрейт,
// оборванные и битые файлы. Файл читается целиком, но спектр берётся редкими кадрами — это быстро.

use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::AppHandle;

const N: usize = 8192;

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Quality {
    m: u64,
    s: u64,
    /// bad — не читается, cut — обрывается, holes — битые куски, fake — потери под видом «без потерь»,
    /// puffed — битрейт больше, чем звука, hires — «Hi-Res» без верхов, ok.
    pub v: String,
    /// Где обрывается верх, Гц (0 — среза нет).
    pub top: u32,
    /// Что было до пересохранения, кбит/с (примерно).
    pub was: u32,
    /// Сколько секунд прочиталось и сколько обещано.
    pub secs: f32,
    pub want: f32,
}

pub(super) fn lossless(codec: &str) -> bool {
    let c = codec.to_uppercase();
    ["FLAC", "ALAC", "PCM", "APE", "MONKEY", "WAV", "TTA", "WAVPACK"]
        .iter()
        .any(|k| c.contains(k))
}

/// Есть ли у MP3 заголовок с точной длиной: без него длина — догадка, и «обрыв» не проверить.
fn mp3_sure(path: &Path) -> bool {
    let mut b = vec![0u8; 400_000];
    let n = fs::File::open(path)
        .and_then(|mut f| f.read(&mut b))
        .unwrap_or(0);
    ["Xing", "Info", "VBRI"]
        .iter()
        .any(|k| b[..n].windows(4).any(|w| w == k.as_bytes()))
}

/// Средний спектр громких кадров по полосам 250 Гц, дБ.
struct Spectrum {
    sum: Vec<f64>,
    n: usize,
    hz: f32,
}

impl Spectrum {
    fn level(&self, from: f32, to: f32) -> f32 {
        let (a, b) = ((from / self.hz) as usize, (to / self.hz) as usize);
        let b = b.min(self.sum.len());
        if a >= b || self.n == 0 {
            return -200.0;
        }
        let p = self.sum[a..b].iter().sum::<f64>() / (b - a) as f64 / self.n as f64;
        10.0 * (p + 1e-20).log10() as f32
    }

    /// Срез: частота, выше которой звука нет, и насколько круто он обрывается.
    fn edge(&self, nyq: f32) -> Option<(f32, f32)> {
        let mut best: Option<(f32, f32)> = None;
        let mut f = 11_000.0;
        while f < nyq - 1200.0 {
            let drop = self.level(f - 700.0, f - 100.0) - self.level(f + 250.0, f + 1000.0);
            if best.map_or(true, |b| drop > b.1) {
                best = Some((f, drop));
            }
            f += 50.0;
        }
        let (f, drop) = best?;
        // Выше среза должна быть пустота до самого верха, а не просто провал.
        let above = self.level(f + 250.0, f + 1000.0);
        let rest = self.level(f + 1000.0, nyq * 0.985);
        if drop < 17.0 || rest > above + 5.0 || rest > self.level(1000.0, 5000.0) - 45.0 {
            return None;
        }
        Some((f, drop))
    }
}

/// Битрейт MP3, который обычно режет верх на этой частоте.
fn rate_of(top: f32) -> u32 {
    match top as u32 {
        0..=17_300 => 128,
        17_301..=18_100 => 160,
        18_101..=19_350 => 192,
        _ => 256,
    }
}

fn look(path: &str) -> Quality {
    let mut q = Quality {
        v: "bad".into(),
        ..Default::default()
    };
    let Ok(mut src) = super::decode::open(Path::new(path)) else {
        return q;
    };
    let (sr, codec) = (src.rate().max(1), src.codec());
    let total = src.total_frames().unwrap_or(0);
    let secs = total as f32 / sr as f32;
    // Около восьмидесяти кадров на песню, в начале и в конце тише — их не берём.
    let step = ((total as usize / 80).max(N * 2)).min(sr as usize * 8);
    let fft = RealFftPlanner::<f32>::new().plan_fft_forward(N);
    let win: Vec<f32> = (0..N)
        .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
        .collect();
    let mut buf: Vec<f32> = Vec::with_capacity(N);
    let mut skip = step / 2;
    let mut frames: Vec<(f32, Vec<f32>)> = Vec::new();
    let mut out = fft.make_output_vec();
    let mut n = 0u64;
    let mut failed = false;
    loop {
        match src.next_block() {
            Ok(Some(b)) => {
                let ch = src.channels().max(1);
                let len = b.len() / ch;
                n += len as u64;
                let mut i = 0;
                while i < len {
                    if skip > 0 {
                        let k = skip.min(len - i);
                        skip -= k;
                        i += k;
                        continue;
                    }
                    buf.push(b[i * ch..i * ch + ch].iter().sum::<f32>() / ch as f32);
                    i += 1;
                    if buf.len() == N {
                        let rms = (buf.iter().map(|x| x * x).sum::<f32>() / N as f32).sqrt();
                        for (x, w) in buf.iter_mut().zip(&win) {
                            *x *= w;
                        }
                        if fft.process(&mut buf, &mut out).is_ok() {
                            let k = 4.0 / (N as f32 * N as f32);
                            frames.push((rms, out.iter().map(|c| c.norm_sqr() * k).collect()));
                        }
                        buf.clear();
                        skip = step.saturating_sub(N);
                    }
                }
            }
            Ok(None) => break,
            Err(_) => {
                failed = true;
                break;
            }
        }
    }
    let got = n as f32 / sr as f32;
    q.secs = got;
    q.want = secs;
    if n == 0 {
        return q;
    }
    let mp3 = codec.to_uppercase().contains("MP3");
    let sure = total > 0 && (!mp3 || mp3_sure(Path::new(path)));
    let miss = secs - got;
    if (failed && miss > 1.0) || (sure && miss > if mp3 { 2.0_f32.max(secs * 0.02) } else { 0.3 }) {
        // Много потеряно в конце — обрыв; понемногу везде — битые куски. Отличаем по ошибке чтения.
        q.v = if failed || miss > secs * 0.1 { "cut" } else { "holes" }.into();
        return q;
    }
    q.v = "ok".into();
    frames.sort_by(|a, b| b.0.total_cmp(&a.0));
    frames.truncate((frames.len() / 2).max(4));
    if frames.first().map_or(true, |f| f.0 < 0.003) || frames.len() < 4 {
        return q;
    }
    let mut sp = Spectrum {
        sum: vec![0.0; N / 2 + 1],
        n: frames.len(),
        hz: sr as f32 / N as f32,
    };
    for (_, p) in &frames {
        for (a, b) in sp.sum.iter_mut().zip(p) {
            *a += *b as f64;
        }
    }
    let nyq = sr as f32 / 2.0;
    if sr < 44_000 {
        return q;
    }
    let full = lossless(&codec);
    if full && sr >= 88_200 {
        // Настоящий Hi-Res хоть что-то держит выше 24 кГц.
        if let Some((f, _)) = sp.edge(nyq) {
            if f < 24_500.0 {
                q.top = f as u32;
                q.v = if f < 19_900.0 { "fake" } else { "hires" }.into();
                q.was = if f < 19_900.0 { rate_of(f) } else { 0 };
            }
        }
        // Мягкий фильтр крутого среза не даёт, но выше 27 кГц нет даже шума записи.
        if q.v == "ok" && sp.level(27_000.0, nyq * 0.98) < -145.0 {
            q.v = "hires".into();
            q.top = 22_000;
        }
        return q;
    }
    if let Some((f, _)) = sp.edge(nyq) {
        q.top = f as u32;
        let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        let kbps = size as f32 * 8.0 / 1000.0 / got.max(1.0);
        if f < 19_900.0 {
            q.was = rate_of(f);
            if full {
                q.v = "fake".into();
            } else if mp3 && kbps > q.was as f32 * 1.6 && kbps > 240.0 {
                q.v = "puffed".into();
            }
        }
    }
    q
}

// ---------- Память ----------

#[derive(Default)]
struct Mem {
    file: PathBuf,
    all: HashMap<String, Quality>,
    dirty: usize,
}
static MEM: Mutex<Option<Mem>> = Mutex::new(None);

fn with<T>(dir: &Path, f: impl FnOnce(&mut Mem) -> T) -> T {
    let mut g = MEM.lock().unwrap_or_else(|e| e.into_inner());
    let m = g.get_or_insert_with(|| {
        let file = dir.join("quality.json");
        let all = fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        Mem {
            file,
            all,
            dirty: 0,
        }
    });
    f(m)
}

impl Mem {
    fn save(&mut self) {
        self.dirty = 0;
        if let Ok(b) = serde_json::to_vec(&self.all) {
            let _ = fs::write(&self.file, b);
        }
    }
}

pub fn moved(dir: &Path, pairs: &[(String, String)]) {
    with(dir, |x| {
        for (from, to) in pairs {
            if let Some(mut q) = x.all.remove(from) {
                (q.m, q.s) = super::bpmkey::file_stamp(to);
                x.all.insert(to.clone(), q);
            }
        }
        x.save();
    });
}

/// Проверить один файл; второй раз — из памяти. `last` — дальше проверять нечего, пора сохранить.
#[tauri::command]
pub async fn quality_check(app: AppHandle, path: String, last: bool) -> Result<Quality, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = crate::data_dir(&app);
        let (m, s) = super::bpmkey::file_stamp(&path);
        let have = with(&dir, |x| {
            x.all.get(&path).filter(|q| q.m == m && q.s == s).cloned()
        });
        let q = have.clone().unwrap_or_else(|| Quality {
            m,
            s,
            ..look(&path)
        });
        with(&dir, |x| {
            if have.is_none() {
                x.all.insert(path, q.clone());
                x.dirty += 1;
            }
            if x.dirty > 0 && (last || x.dirty >= 25) {
                x.save();
            }
        });
        q
    })
    .await
    .map_err(|e| e.to_string())
}

/// Что уже проверено (файлы, которые с тех пор не менялись).
#[tauri::command]
pub async fn quality_all(app: AppHandle, paths: Vec<String>) -> HashMap<String, Quality> {
    tauri::async_runtime::spawn_blocking(move || {
        with(&crate::data_dir(&app), |x| {
            paths
                .into_iter()
                .filter_map(|p| {
                    let q = x.all.get(&p)?;
                    let (m, s) = super::bpmkey::file_stamp(&p);
                    (q.m == m && q.s == s).then(|| (p, q.clone()))
                })
                .collect()
        })
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Настоящие файлы: GLOW_QUALITY=папка с именами вида «fake-….flac», «ok-….mp3».
    #[test]
    #[ignore]
    fn real_files() {
        let dir = std::env::var("GLOW_QUALITY").unwrap();
        let mut bad = 0;
        for f in fs::read_dir(dir).unwrap().flatten() {
            let name = f.file_name().to_string_lossy().to_string();
            let t = std::time::Instant::now();
            let q = look(&f.path().to_string_lossy());
            let ok = name.starts_with(&format!("{}-", q.v));
            bad += !ok as u32;
            println!("{} {name}: {q:?} {:?}", if ok { " " } else { "!" }, t.elapsed());
        }
        assert_eq!(bad, 0);
    }
}
