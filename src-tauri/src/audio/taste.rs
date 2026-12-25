//! «Вкус» песни (2.2): короткий портрет её звука для похожих треков и карты музыки, без интернета.
//!
//! Слушаем три отрывка по 12 секунд (25, 50 и 75 % длины) в моно 22 кГц. Из каждого кадра берём
//! полосы Мела → 13 мел-кепстров, яркость, шумность и громкость; портрет — их средние и разброс
//! плюс частота атак. Портреты лежат одним файлом `taste.json` в папке данных. Перед сравнением
//! каждый признак приводится к общей шкале медиатеки, поэтому близость считается относительно неё.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

const SR: u32 = 22050;
const WIN: usize = 1024;
const HOP: usize = 512;
const MEL: usize = 32;
const CEP: usize = 13;
/// 13 средних + 13 разбросов + яркость (2) + шумность (2) + громкость (2) + атаки.
pub const DIM: usize = CEP * 2 + 7;
const PART: f64 = 12.0;
const VER: u32 = 1;

#[derive(Serialize, Deserialize, Clone)]
struct One {
    /// Время изменения и размер файла: сменились — слушаем заново.
    m: u64,
    s: u64,
    /// Пусто — файл не прочитался, снова не пробуем.
    v: Vec<f32>,
}

#[derive(Serialize, Deserialize, Default)]
struct Store {
    ver: u32,
    items: HashMap<String, One>,
}

struct Mem {
    store: Store,
    file: PathBuf,
    dirty: usize,
}

static MEM: Mutex<Option<Mem>> = Mutex::new(None);
static BUSY: Mutex<()> = Mutex::new(());

fn with<R>(dir: &Path, f: impl FnOnce(&mut Mem) -> R) -> R {
    let mut g = MEM.lock().unwrap_or_else(|e| e.into_inner());
    let file = dir.join("taste.json");
    if g.as_ref().is_none_or(|m| m.file != file) {
        let store = fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice::<Store>(&b).ok())
            .filter(|s| s.ver == VER)
            .unwrap_or(Store {
                ver: VER,
                ..Default::default()
            });
        *g = Some(Mem {
            store,
            file,
            dirty: 0,
        });
    }
    f(g.as_mut().expect("только что положили"))
}

impl Mem {
    fn save(&mut self) {
        self.dirty = 0;
        if let Ok(b) = serde_json::to_vec(&self.store) {
            let tmp = self.file.with_extension("tmp");
            let _ = fs::create_dir_all(self.file.parent().unwrap_or(Path::new(".")));
            if fs::write(&tmp, b).is_ok() {
                let _ = fs::rename(&tmp, &self.file);
            }
        }
    }
}

fn stamp(path: &str) -> (u64, u64) {
    super::bpmkey::file_stamp(path)
}

/// Каких песен ещё нет (или файл с тех пор изменился).
pub fn todo(dir: &Path, paths: Vec<String>) -> Vec<String> {
    with(dir, |m| {
        paths
            .into_iter()
            .filter(|p| match m.store.items.get(p) {
                Some(o) => {
                    let (t, s) = stamp(p);
                    o.m != t || o.s != s
                }
                None => true,
            })
            .collect()
    })
}

pub fn get(dir: &Path, path: &str) -> bool {
    let (m, s) = stamp(path);
    let have = with(dir, |x| {
        x.store
            .items
            .get(path)
            .filter(|o| o.m == m && o.s == s)
            .map(|o| !o.v.is_empty())
    });
    if let Some(h) = have {
        return h;
    }
    let _g = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let v = listen(path).unwrap_or_default();
    let ok = !v.is_empty();
    with(dir, |x| {
        x.store.items.insert(path.to_string(), One { m, s, v });
        x.dirty += 1;
        if x.dirty >= 20 {
            x.save();
        }
    });
    ok
}

/// Файлы переехали (раскладка по папкам): портреты едут за ними.
pub fn moved(dir: &Path, pairs: &[(String, String)]) {
    with(dir, |x| {
        for (from, to) in pairs {
            if let Some(mut o) = x.store.items.remove(from) {
                (o.m, o.s) = stamp(to);
                x.store.items.insert(to.clone(), o);
            }
        }
        x.save();
    });
}

fn listen(path: &str) -> Result<Vec<f32>, String> {
    let len = super::track_len(path).unwrap_or(0.0);
    let starts: Vec<f64> = if len > PART * 4.0 {
        [0.25, 0.5, 0.75]
            .iter()
            .map(|k| len * k - PART / 2.0)
            .collect()
    } else {
        vec![0.0]
    };
    let mut fr = Frames::new();
    for st in starts {
        let want = ((if len > PART * 4.0 { PART } else { 40.0 }) * SR as f64) as usize;
        let mut pcm = Vec::with_capacity(want + 4096);
        super::pcm_mono(path, st, SR, |c, _| {
            pcm.extend_from_slice(&c);
            pcm.len() < want
        })?;
        fr.add(&pcm);
    }
    fr.done().ok_or_else(|| "тишина".into())
}

/// Копилка кадров: по кадру на 23 мс.
struct Frames {
    bank: Vec<(usize, Vec<f32>)>,
    rows: Vec<[f32; CEP + 3]>,
    hits: usize,
    secs: f32,
}

impl Frames {
    fn new() -> Self {
        let mel = |f: f32| 2595.0 * (1.0 + f / 700.0).log10();
        let hz = |m: f32| 700.0 * (10f32.powf(m / 2595.0) - 1.0);
        let (lo, hi) = (mel(40.0), mel(10000.0));
        let at = |i: usize| {
            hz(lo + (hi - lo) * i as f32 / (MEL + 1) as f32) * WIN as f32 / SR as f32
        };
        let bank = (0..MEL)
            .map(|i| {
                let (a, b, c) = (at(i), at(i + 1), at(i + 2));
                let from = a.floor().max(0.0) as usize;
                let to = (c.ceil() as usize).min(WIN / 2);
                let w = (from..=to)
                    .map(|k| {
                        let k = k as f32;
                        ((k - a) / (b - a).max(0.5))
                            .min((c - k) / (c - b).max(0.5))
                            .max(0.0)
                    })
                    .collect();
                (from, w)
            })
            .collect();
        Frames {
            bank,
            rows: Vec::new(),
            hits: 0,
            secs: 0.0,
        }
    }

    fn add(&mut self, x: &[f32]) {
        if x.len() < WIN {
            return;
        }
        let fft = RealFftPlanner::<f32>::new().plan_fft_forward(WIN);
        let win: Vec<f32> = (0..WIN)
            .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / WIN as f32).cos())
            .collect();
        let (mut buf, mut out) = (fft.make_input_vec(), fft.make_output_vec());
        let mut prev = [0f32; MEL];
        let mut flux: Vec<f32> = Vec::new();
        for (n, ch) in x.windows(WIN).step_by(HOP).enumerate() {
            for i in 0..WIN {
                buf[i] = ch[i] * win[i];
            }
            if fft.process(&mut buf, &mut out).is_err() {
                return;
            }
            let p: Vec<f32> = out.iter().map(|c| c.norm_sqr()).collect();
            let sum: f32 = p.iter().sum::<f32>() + 1e-9;
            let rms = (ch.iter().map(|v| v * v).sum::<f32>() / WIN as f32).sqrt();
            let mut lg = [0f32; MEL];
            for (m, (from, w)) in self.bank.iter().enumerate() {
                let e: f32 = w.iter().enumerate().map(|(k, v)| v * p[from + k]).sum();
                lg[m] = (e + 1e-6).ln();
            }
            let up: f32 = (0..MEL).map(|i| (lg[i] - prev[i]).max(0.0)).sum();
            flux.push(if n == 0 { 0.0 } else { up });
            prev = lg;
            // Тишина между фразами портрет не меняет.
            if rms < 0.002 {
                continue;
            }
            let mut row = [0f32; CEP + 3];
            for (c, r) in row.iter_mut().take(CEP).enumerate() {
                // Нулевой кепстр — громкость, она уже есть отдельно: берём с первого.
                *r = lg
                    .iter()
                    .enumerate()
                    .map(|(i, v)| {
                        v * (std::f32::consts::PI * (c + 1) as f32 * (i as f32 + 0.5) / MEL as f32)
                            .cos()
                    })
                    .sum::<f32>()
                    / MEL as f32;
            }
            let cen: f32 = p.iter().enumerate().map(|(i, v)| i as f32 * v).sum::<f32>() / sum;
            row[CEP] = (cen + 1.0).ln();
            // Шумность: геометрическое среднее спектра против обычного.
            let geo = p[4..].iter().map(|v| (v + 1e-9).ln()).sum::<f32>() / (p.len() - 4) as f32;
            row[CEP + 1] = geo - (sum / p.len() as f32).ln();
            row[CEP + 2] = (rms + 1e-5).ln();
            self.rows.push(row);
        }
        let mean = flux.iter().sum::<f32>() / flux.len().max(1) as f32;
        for i in 2..flux.len().saturating_sub(2) {
            let v = flux[i];
            if v > mean * 1.8 && v >= flux[i - 1] && v > flux[i + 1] && v >= flux[i - 2] {
                self.hits += 1;
            }
        }
        self.secs += x.len() as f32 / SR as f32;
    }

    fn done(self) -> Option<Vec<f32>> {
        let n = self.rows.len() as f32;
        if n < 40.0 {
            return None;
        }
        let stat = |k: usize| {
            let m = self.rows.iter().map(|r| r[k]).sum::<f32>() / n;
            let d = (self.rows.iter().map(|r| (r[k] - m).powi(2)).sum::<f32>() / n).sqrt();
            (m, d)
        };
        let all: Vec<(f32, f32)> = (0..CEP + 3).map(stat).collect();
        let mut v: Vec<f32> = all[..CEP].iter().map(|x| x.0).collect();
        v.extend(all[..CEP].iter().map(|x| x.1));
        for x in &all[CEP..] {
            v.extend([x.0, x.1]);
        }
        v.push(self.hits as f32 / self.secs.max(1.0));
        Some(
            v.into_iter()
                .map(|x| (x * 1000.0).round() / 1000.0)
                .collect(),
        )
    }
}

/// Признаки в общей шкале медиатеки: среднее 0, разброс 1, с весами групп.
fn scaled(all: &[&Vec<f32>]) -> Vec<Vec<f32>> {
    let n = all.len().max(1) as f32;
    let mut out = vec![vec![0f32; DIM]; all.len()];
    for k in 0..DIM {
        let m = all.iter().map(|v| v[k]).sum::<f32>() / n;
        let d = (all.iter().map(|v| (v[k] - m).powi(2)).sum::<f32>() / n).sqrt();
        // Кепстры задают тембр, их разброс — характер; яркость, шум, громкость и атаки весят больше поодиночке.
        let w = if k < CEP {
            1.0
        } else if k < CEP * 2 {
            0.55
        } else {
            1.35
        };
        for (i, v) in all.iter().enumerate() {
            out[i][k] = if d > 1e-5 {
                ((v[k] - m) / d).clamp(-4.0, 4.0) * w
            } else {
                0.0
            };
        }
    }
    out
}

fn dist(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| (x - y) * (x - y)).sum()
}

/// Портреты для сравнения: смысл от нейросети (ear.rs), если его знает большинство песен, иначе тембр.
/// Второе — «обычное» расстояние между двумя случайными песнями.
fn faces(dir: &Path) -> (HashMap<String, Vec<f32>>, f32) {
    let deep = crate::ear::vectors(dir);
    let (names, vals): (Vec<String>, Vec<Vec<f32>>) = with(dir, |m| {
        m.store
            .items
            .iter()
            .filter(|(_, o)| o.v.len() == DIM)
            .map(|(p, o)| (p.clone(), o.v.clone()))
            .unzip()
    });
    if deep.len() >= 30 && deep.len() * 10 >= names.len() * 6 {
        return (deep, 1.41);
    }
    let v = scaled(&vals.iter().collect::<Vec<_>>());
    (names.into_iter().zip(v).collect(), 7.6)
}

/// Ближайшие по звуку: (путь, близость 0…1).
pub fn near(dir: &Path, path: &str, n: usize) -> Option<Vec<(String, f32)>> {
    let (all, typical) = faces(dir);
    let me = all.get(path)?;
    if all.len() < 8 {
        return None;
    }
    let mut d: Vec<(&String, f32)> = all
        .iter()
        .filter(|(p, _)| *p != path)
        .map(|(p, v)| (p, dist(me, v).sqrt()))
        .collect();
    d.sort_by(|a, b| a.1.total_cmp(&b.1));
    d.truncate(n);
    Some(
        d.into_iter()
            .map(|(p, x)| (p.clone(), (1.0 - x / typical / 1.25).clamp(0.0, 1.0)))
            .collect(),
    )
}

/// 512 чисел → 48 случайными, но постоянными направлениями: карте этого хватает, а считается в десять раз быстрее.
fn slim(v: &[f32]) -> Vec<f32> {
    const TO: usize = 48;
    if v.len() <= TO {
        return v.to_vec();
    }
    let mut s = 0x2545_F491u32;
    let mut out = vec![0f32; TO];
    for x in v {
        for o in out.iter_mut() {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            *o += if s & 1 == 0 { *x } else { -*x };
        }
    }
    out
}

// ================= Карта музыки =================

/// Раскладка песен на плоскости: похожие рядом. `init` — черновик по жанрам и исполнителям (pure.js),
/// из него и растёт карта, поэтому она одинакова от запуска к запуску. Песни без портрета держатся
/// своих соседей по черновику.
pub fn layout(dir: &Path, paths: &[String], init: &[[f32; 2]]) -> Option<Vec<[f32; 2]>> {
    let (all, _) = faces(dir);
    let (idx, v): (Vec<usize>, Vec<Vec<f32>>) = paths
        .iter()
        .enumerate()
        .filter_map(|(i, p)| Some((i, slim(all.get(p)?))))
        .unzip();
    if paths.len() != init.len() || idx.len() < 30 {
        return None;
    }
    let near = neighbours(&v, 12);
    let mut p: Vec<[f32; 2]> = idx.iter().map(|&i| init[i]).collect();
    spread(&mut p, &near);
    // Песни без портрета едут вместе с ближайшими по черновику.
    let mut out = init.to_vec();
    for (k, &i) in idx.iter().enumerate() {
        out[i] = p[k];
    }
    let known: std::collections::HashSet<usize> = idx.iter().copied().collect();
    for i in 0..init.len() {
        if known.contains(&i) {
            continue;
        }
        let mut best: Vec<(f32, usize)> = idx
            .iter()
            .enumerate()
            .map(|(k, &j)| (dist(&init[i], &init[j]), k))
            .collect();
        let m = best.len().min(4);
        best.select_nth_unstable_by(m - 1, |a, b| a.0.total_cmp(&b.0));
        let (mut dx, mut dy) = (0.0, 0.0);
        for &(_, k) in &best[..m] {
            dx += p[k][0] - init[idx[k]][0];
            dy += p[k][1] - init[idx[k]][1];
        }
        out[i] = [init[i][0] + dx / m as f32, init[i][1] + dy / m as f32];
    }
    Some(out)
}

/// Ближайшие соседи перебором, на всех ядрах, кроме одного.
fn neighbours(v: &[Vec<f32>], k: usize) -> Vec<Vec<(usize, f32)>> {
    let n = v.len();
    let cores = std::thread::available_parallelism()
        .map_or(2, |c| c.get())
        .saturating_sub(1)
        .max(1);
    let step = n.div_ceil(cores);
    let mut out = vec![Vec::new(); n];
    std::thread::scope(|s| {
        for (c, part) in out.chunks_mut(step).enumerate() {
            s.spawn(move || {
                for (o, slot) in part.iter_mut().enumerate() {
                    let i = c * step + o;
                    let mut d: Vec<(usize, f32)> = (0..n)
                        .filter(|j| *j != i)
                        .map(|j| (j, dist(&v[i], &v[j])))
                        .collect();
                    let m = k.min(d.len());
                    d.select_nth_unstable_by(m - 1, |a, b| a.1.total_cmp(&b.1));
                    d.truncate(m);
                    d.sort_by(|a, b| a.1.total_cmp(&b.1));
                    // Вес связи: 1 у самого близкого, дальше спадает (как в UMAP).
                    let (near, far) = (d[0].1.sqrt(), d[m - 1].1.sqrt());
                    for x in &mut d {
                        x.1 = (-(x.1.sqrt() - near) / (far - near).max(1e-4) * 1.6).exp();
                    }
                    *slot = d;
                }
            });
        }
    });
    out
}

/// Притяжение соседей и отталкивание случайных пар: раскладка в духе UMAP.
fn spread(p: &mut [[f32; 2]], near: &[Vec<(usize, f32)>]) {
    let n = p.len();
    let scale = 10.0;
    for q in p.iter_mut() {
        q[0] *= scale;
        q[1] *= scale;
    }
    let mut seed = 0x9E37_79B9u32;
    let mut rnd = move || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        seed as usize
    };
    let epochs = if n > 8000 { 120 } else { 220 };
    for e in 0..epochs {
        let a = 0.7 * (1.0 - e as f32 / epochs as f32);
        for i in 0..n {
            for &(j, w) in &near[i] {
                let (dx, dy) = (p[j][0] - p[i][0], p[j][1] - p[i][1]);
                let d2 = dx * dx + dy * dy;
                let g = (2.0 * w / (1.0 + d2) * a * 0.5).min(0.25);
                p[i][0] += dx * g;
                p[i][1] += dy * g;
                p[j][0] -= dx * g;
                p[j][1] -= dy * g;
            }
            for _ in 0..5 {
                let j = rnd() % n;
                if j == i {
                    continue;
                }
                let (dx, dy) = (p[j][0] - p[i][0], p[j][1] - p[i][1]);
                let d2 = dx * dx + dy * dy + 0.01;
                let g = (2.0 / (d2 * (1.0 + d2)) * a).min(4.0 / d2.sqrt()) * 0.35;
                p[i][0] -= (dx * g).clamp(-0.6, 0.6);
                p[i][1] -= (dy * g).clamp(-0.6, 0.6);
            }
        }
    }
    // Обратно в −1…1, с одинаковым масштабом по осям.
    let (mut lo, mut hi) = ([f32::MAX; 2], [f32::MIN; 2]);
    for q in p.iter() {
        for c in 0..2 {
            lo[c] = lo[c].min(q[c]);
            hi[c] = hi[c].max(q[c]);
        }
    }
    let half = ((hi[0] - lo[0]).max(hi[1] - lo[1]) / 2.0).max(1e-3);
    for q in p.iter_mut() {
        for c in 0..2 {
            q[c] = (q[c] - (lo[c] + hi[c]) / 2.0) / half;
        }
    }
}

// ================= Команды =================

async fn heavy<R: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce(PathBuf) -> R + Send + 'static,
) -> Result<R, String> {
    let dir = crate::data_dir(app);
    tauri::async_runtime::spawn_blocking(move || f(dir))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn taste_todo(app: AppHandle, paths: Vec<String>) -> Result<Vec<String>, String> {
    heavy(&app, move |d| {
        let left = todo(&d, paths);
        if left.is_empty() {
            with(&d, |m| {
                if m.dirty > 0 {
                    m.save();
                }
            });
        }
        left
    })
    .await
}

#[tauri::command]
pub async fn taste_get(app: AppHandle, path: String) -> Result<bool, String> {
    heavy(&app, move |d| get(&d, &path)).await
}

#[tauri::command]
pub async fn taste_near(
    app: AppHandle,
    path: String,
    n: usize,
) -> Result<Option<Vec<(String, f32)>>, String> {
    heavy(&app, move |d| {
        get(&d, &path);
        near(&d, &path, n.min(5000))
    })
    .await
}

#[tauri::command]
pub async fn taste_map(
    app: AppHandle,
    paths: Vec<String>,
    init: Vec<[f32; 2]>,
) -> Result<Option<Vec<[f32; 2]>>, String> {
    heavy(&app, move |d| layout(&d, &paths, &init)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(f: f32, noise: f32, secs: f32) -> Vec<f32> {
        let mut s = 7u32;
        (0..(secs * SR as f32) as usize)
            .map(|i| {
                s = s.wrapping_mul(1664525).wrapping_add(1013904223);
                let r = s as f32 / u32::MAX as f32 * 2.0 - 1.0;
                let t = i as f32 / SR as f32;
                let beat = if (t * 2.0).fract() < 0.2 { 1.0 } else { 0.4 };
                ((std::f32::consts::TAU * f * t).sin() * (1.0 - noise) + r * noise) * 0.4 * beat
            })
            .collect()
    }
    fn face(x: &[f32]) -> Vec<f32> {
        let mut f = Frames::new();
        f.add(x);
        f.done().unwrap()
    }

    #[test]
    fn close_sounds_are_closer() {
        // Три похожих тона, три шума: свои ближе, чем чужие.
        let all = [
            face(&tone(220.0, 0.02, 6.0)),
            face(&tone(233.0, 0.03, 6.0)),
            face(&tone(246.0, 0.02, 6.0)),
            face(&tone(220.0, 0.8, 6.0)),
            face(&tone(250.0, 0.85, 6.0)),
            face(&tone(300.0, 0.9, 6.0)),
        ];
        assert!(all.iter().all(|v| v.len() == DIM && v.iter().all(|x| x.is_finite())));
        let v = scaled(&all.iter().collect::<Vec<_>>());
        assert!(dist(&v[0], &v[1]) < dist(&v[0], &v[3]));
        assert!(dist(&v[4], &v[5]) < dist(&v[4], &v[1]));
    }

    #[test]
    fn silence_has_no_face() {
        let mut f = Frames::new();
        f.add(&vec![0.0; SR as usize * 5]);
        assert!(f.done().is_none());
    }

    #[test]
    fn map_keeps_neighbours_together() {
        // Две кучки портретов, черновик перемешан: на карте кучки расходятся.
        let dir = std::env::temp_dir().join(format!("glow-taste-{}", std::process::id()));
        let mut store = Store {
            ver: VER,
            ..Default::default()
        };
        let mut paths = Vec::new();
        for i in 0..80usize {
            let side = if i % 2 == 0 { -3.0 } else { 3.0 };
            let v = (0..DIM)
                .map(|k| side + ((i * 31 + k * 17) % 11) as f32 * 0.1)
                .collect();
            let p = format!("/нет/{i}");
            store.items.insert(p.clone(), One { m: 0, s: 0, v });
            paths.push(p);
        }
        paths.push("/нет/без портрета".into());
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("taste.json"), serde_json::to_vec(&store).unwrap()).unwrap();
        let init: Vec<[f32; 2]> = (0..81)
            .map(|i| {
                let a = i as f32 * 2.399;
                let r = (i as f32 / 81.0).sqrt();
                [a.cos() * r, a.sin() * r]
            })
            .collect();
        let m = layout(&dir, &paths, &init).unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(m.len(), 81);
        assert!(m.iter().all(|p| p[0].is_finite() && p[1].is_finite()));
        let mid = |odd: usize| {
            let l: Vec<_> = (0..80).filter(|i| i % 2 == odd).map(|i| m[i]).collect();
            let n = l.len() as f32;
            [l.iter().map(|p| p[0]).sum::<f32>() / n, l.iter().map(|p| p[1]).sum::<f32>() / n]
        };
        let (a, b) = (mid(0), mid(1));
        let own = (0..80).filter(|&i| {
            let (x, y) = if i % 2 == 0 { (a, b) } else { (b, a) };
            dist(&m[i], &x) < dist(&m[i], &y)
        });
        assert!(own.count() >= 76, "кучки перемешались");
    }
}
