//! Карта трека (1.39): Glow «понимает» музыку заранее. Одно прослушивание файла в фоне даёт:
//! - доли (`beats`) и первую долю такта (`bar`) — по ним диджей сводит треки, а режиссёр ставит свет;
//! - части (`sections`): вступление, куплет, припев, затишье, нарастание, концовка;
//! - дропы (`drops`): точное время и сила;
//! - громкость по времени (`en`) — для текста с настроением;
//! - почерк (`print`): низ, середина и верх по 200 столбцам.
//! Хранится в кэше (`maps` в папке данных).
//!
//! Как считается. Спектр 1024 точки при 22 050 Гц, 86 кадров/с. Доли: огибающая атак → темп
//! (автокорреляция) → динамическое программирование (Ellis, 2007) → сглаживание по соседним
//! долям, поэтому точность выше шага кадра. Части: признаки по тактам (10 полос, 12 нот) → мера
//! новизны «шахматным» ядром → границы. Дроп — граница, на которой сразу прибавились бас и громкость.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};

pub const SR: u32 = 22050;
const N: usize = 1024;
const HOP: usize = 256;
const FPS: f32 = SR as f32 / HOP as f32;
/// Столбцов в почерке.
pub const PRINT: usize = 200;
/// Полос в признаках тембра.
const NB: usize = 10;
/// Дольше 40 минут (миксы, записи концертов) — только почерк и громкость.
const LONG: usize = (40.0 * 60.0 * FPS) as usize;
/// 2 — добавилась резкость (`hr`). Карта прошлой версии годится для почерка, а при следующем прослушивании обновится.
const VER: u32 = 2;

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Section {
    pub s: f32,
    pub e: f32,
    /// intro | verse | chorus | break | build | outro
    pub k: String,
    /// Громкость части, 0…1.
    pub en: f32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Drop {
    pub t: f32,
    /// Сила 0…1: насколько громче и басистее стало.
    pub p: f32,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct SongMap {
    #[serde(default)]
    ver: u32,
    #[serde(default)]
    mtime: u64,
    #[serde(default)]
    size: u64,
    pub dur: f32,
    pub bpm: f32,
    /// Насколько ровный ритм, 0…1: по неровному диджей не сводит.
    pub steady: f32,
    pub beats: Vec<f32>,
    /// Номер первой сильной доли среди `beats` (0…3).
    pub bar: u8,
    pub sections: Vec<Section>,
    pub drops: Vec<Drop>,
    /// Громкость через каждые 0,5 с, 0…255.
    pub en: Vec<u8>,
    /// Резкость через каждые 0,5 с (2.1): ровный шум 2,5–6 кГц против 260–1000 Гц, −60…0 дБ → 0…255.
    /// Крик и дисторшн поднимают её надолго, тарелки — на миг.
    #[serde(default)]
    pub hr: Vec<u8>,
    /// Почерк: низ, середина, верх подряд, по 200 значений.
    pub print: Vec<u8>,
}

static BUSY: Mutex<()> = Mutex::new(());

fn cache_file(dir: &Path, path: &str) -> PathBuf {
    dir.join(format!("{:x}.json", md5::compute(path.as_bytes())))
}

/// Готовая карта из кэша, если файл с тех пор не менялся.
pub fn cached(dir: &Path, path: &str, stamp: (u64, u64)) -> Option<SongMap> {
    let w: SongMap = serde_json::from_slice(&fs::read(cache_file(dir, path)).ok()?).ok()?;
    ((1..=VER).contains(&w.ver) && (w.mtime, w.size) == stamp).then_some(w)
}

/// Из кэша или послушать файл.
pub fn get(
    dir: &Path,
    path: &str,
    stamp: (u64, u64),
    read: impl FnOnce(&mut Listener) -> Result<(), String>,
) -> Result<SongMap, String> {
    if let Some(m) = cached(dir, path, stamp).filter(|m| m.ver == VER) {
        return Ok(m);
    }
    // Один трек за раз: декодирование целиком нагружает процессор.
    let _g = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(m) = cached(dir, path, stamp).filter(|m| m.ver == VER) {
        return Ok(m);
    }
    let mut l = Listener::new();
    read(&mut l)?;
    let mut m = l.finish();
    m.ver = VER;
    (m.mtime, m.size) = stamp;
    let _ = fs::create_dir_all(dir);
    if let Ok(b) = serde_json::to_vec(&m) {
        let _ = fs::write(cache_file(dir, path), b);
    }
    Ok(m)
}

// ---------------- Слушатель: признаки по кадрам ----------------

#[derive(Default)]
struct Frames {
    flux: Vec<f32>,
    lflux: Vec<f32>,
    /// Мощность низа, середины и верха.
    pow: Vec<[f32; 3]>,
    /// Мощность на полоску спектра: 260–1000 Гц и 2,5–6 кГц.
    edge: Vec<[f32; 2]>,
    /// Полосы тембра и ноты (первые 40 минут).
    timbre: Vec<[f32; NB]>,
    chroma: Vec<[f32; 12]>,
}

pub struct Listener {
    fft: std::sync::Arc<dyn realfft::RealToComplex<f32>>,
    win: Vec<f32>,
    buf: Vec<f32>,
    inp: Vec<f32>,
    out: Vec<realfft::num_complex::Complex<f32>>,
    prev: Vec<f32>,
    band: Vec<Option<usize>>,
    note: Vec<Option<usize>>,
    total: usize,
    f: Frames,
}

impl Listener {
    pub fn new() -> Self {
        let fft = RealFftPlanner::<f32>::new().plan_fft_forward(N);
        let hz = |k: usize| k as f32 * SR as f32 / N as f32;
        let win = (0..N)
            .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
            .collect();
        Listener {
            inp: fft.make_input_vec(),
            out: fft.make_output_vec(),
            fft,
            win,
            buf: Vec::new(),
            prev: vec![0.0; N / 2 + 1],
            // Полосы 40…10 500 Гц, равные по высоте звука.
            band: (0..=N / 2)
                .map(|k| {
                    let x = (hz(k) / 40.0).log2() / (10500.0f32 / 40.0).log2();
                    (0.0..1.0).contains(&x).then(|| (x * NB as f32) as usize)
                })
                .collect(),
            note: (0..=N / 2)
                .map(|k| {
                    (300.0..=2600.0).contains(&hz(k)).then(|| {
                        ((69.0 + 12.0 * (hz(k) / 440.0).log2()).round() as i32).rem_euclid(12)
                            as usize
                    })
                })
                .collect(),
            total: 0,
            f: Frames::default(),
        }
    }

    /// Кусок моно-звука с частотой `SR`.
    pub fn feed(&mut self, x: &[f32]) {
        self.total += x.len();
        self.buf.extend_from_slice(x);
        let mut at = 0;
        while at + N <= self.buf.len() {
            for k in 0..N {
                self.inp[k] = self.buf[at + k] * self.win[k];
            }
            if self.fft.process(&mut self.inp, &mut self.out).is_ok() {
                self.frame();
            }
            at += HOP;
        }
        self.buf.drain(..at);
    }

    fn frame(&mut self) {
        let (mut flux, mut lflux) = (0f32, 0f32);
        let mut pow = [0f32; 3];
        let mut edge = [0f32; 2];
        let mut tb = [1e-9f32; NB];
        let mut ch = [0f32; 12];
        for k in 1..=N / 2 {
            let m = self.out[k].norm() * (2.0 / N as f32);
            let l = (1.0 + 400.0 * m).ln();
            let d = (l - self.prev[k]).max(0.0);
            self.prev[k] = l;
            flux += d;
            if k <= 7 {
                lflux += d;
            }
            let p = m * m;
            match k {
                2..=7 => pow[0] += p,
                8..=116 => pow[1] += p,
                186..=488 => pow[2] += p,
                _ => {}
            }
            match k {
                12..=46 => edge[0] += p / 35.0,
                116..=279 => edge[1] += p / 164.0,
                _ => {}
            }
            if let Some(b) = self.band[k] {
                tb[b] += p;
            }
            if let Some(n) = self.note[k] {
                ch[n] += m;
            }
        }
        let f = &mut self.f;
        let first = f.flux.is_empty();
        f.flux.push(if first { 0.0 } else { flux });
        f.lflux.push(if first { 0.0 } else { lflux });
        f.pow.push(pow);
        f.edge.push(edge);
        if f.timbre.len() < LONG {
            f.timbre.push(tb);
            f.chroma.push(ch);
        }
    }

    pub fn finish(self) -> SongMap {
        let dur = self.total as f32 / SR as f32;
        let f = self.f;
        let mut m = SongMap {
            dur: r3(dur),
            print: print(&f.pow),
            en: energy(&f.pow),
            hr: harsh(&f.edge),
            ..Default::default()
        };
        if f.flux.len() <= LONG && dur >= 8.0 {
            // Бочка узкая, тарелки широкие: без прибавки баса доли садились бы на тарелки между ударами.
            let (a, b) = (mean(f.flux.iter().copied()), mean(f.lflux.iter().copied()));
            let env: Vec<f32> = f
                .flux
                .iter()
                .zip(&f.lflux)
                .map(|(x, l)| x / a.max(1e-6) + 1.5 * l / b.max(1e-6))
                .collect();
            let (beats, steady) = track(&env);
            let (sections, drops, bar) = parts(&f, &beats, steady, dur);
            if beats.len() >= 16 {
                m.bpm = local_bpm(&beats);
                m.steady = r3(steady);
                m.beats = beats.iter().map(|t| r3(*t)).collect();
                m.bar = bar;
            }
            m.sections = sections;
            m.drops = drops;
        }
        m
    }
}

fn r3(x: f32) -> f32 {
    (x * 1000.0).round() / 1000.0
}

fn db(p: f32) -> f32 {
    10.0 * p.max(1e-10).log10()
}

/// Середина кадра `i`, с. Поток растёт, когда удар входит в окно, — раньше его середины.
fn at(i: f32) -> f32 {
    (i * HOP as f32 + N as f32 / 2.0) / SR as f32 + ONSET
}
/// Поправка: измерена на щелчках (тест `hears_beats_parts_and_drop`).
const ONSET: f32 = 0.0;

fn frame_of(t: f32, len: usize) -> usize {
    ((((t - ONSET) * SR as f32 - N as f32 / 2.0) / HOP as f32).round().max(0.0) as usize)
        .min(len.saturating_sub(1))
}

fn pct(v: &[f32], q: f32) -> f32 {
    if v.is_empty() {
        return 0.0;
    }
    let mut s = v.to_vec();
    s.sort_by(|a, b| a.total_cmp(b));
    s[((s.len() - 1) as f32 * q) as usize]
}

fn mean(v: impl Iterator<Item = f32>) -> f32 {
    let (mut s, mut n) = (0f64, 0usize);
    for x in v {
        s += x as f64;
        n += 1;
    }
    if n == 0 {
        0.0
    } else {
        (s / n as f64) as f32
    }
}

// ---------------- Почерк и громкость ----------------

fn print(pow: &[[f32; 3]]) -> Vec<u8> {
    let n = pow.len();
    let mut out = Vec::with_capacity(PRINT * 3);
    for b in 0..3 {
        let col: Vec<f32> = (0..PRINT)
            .map(|i| {
                let a = (i * n / PRINT).min(n.saturating_sub(1));
                let e = ((i + 1) * n / PRINT).max(a + 1).min(n.max(1));
                if n == 0 {
                    0.0
                } else {
                    mean(pow[a..e].iter().map(|p| p[b])).sqrt()
                }
            })
            .collect();
        let top = pct(&col, 0.97).max(1e-6);
        out.extend(
            col.iter()
                .map(|v| ((v / top).min(1.0).powf(0.8) * 255.0).round() as u8),
        );
    }
    out
}

/// Громкость кадра: бас слышен тише, чем весит.
fn loud(p: &[f32; 3]) -> f32 {
    p[0] * 0.35 + p[1] + p[2] * 2.0
}

fn energy(pow: &[[f32; 3]]) -> Vec<u8> {
    let step = FPS * 0.5;
    let n = (pow.len() as f32 / step).ceil() as usize;
    let v: Vec<f32> = (0..n)
        .map(|i| {
            let a = (i as f32 * step) as usize;
            let e = (((i + 1) as f32 * step) as usize).min(pow.len());
            db(mean(pow[a.min(e)..e].iter().map(loud)))
        })
        .collect();
    let top = pct(&v, 0.9);
    v.iter()
        .map(|d| ((1.0 + (d - top) / 18.0).clamp(0.0, 1.0) * 255.0) as u8)
        .collect()
}

/// Резкость по половинам секунды: берём нижнюю треть кадров, поэтому короткие удары не считаются.
fn harsh(edge: &[[f32; 2]]) -> Vec<u8> {
    let step = FPS * 0.5;
    let n = (edge.len() as f32 / step).ceil() as usize;
    (0..n)
        .map(|i| {
            let a = (i as f32 * step) as usize;
            let e = (((i + 1) as f32 * step) as usize).min(edge.len());
            let x = &edge[a.min(e)..e];
            let hi: Vec<f32> = x.iter().map(|p| db(p[1] + 1e-10)).collect();
            let lo = db(mean(x.iter().map(|p| p[0])) + 1e-10);
            (((pct(&hi, 0.35) - lo + 60.0) / 60.0).clamp(0.0, 1.0) * 255.0) as u8
        })
        .collect()
}

// ---------------- Темп и доли ----------------

/// Темп по огибающей атак, 70…180 ударов в минуту; 0 — ритма не слышно.
pub fn tempo_env(env: &[f32], fps: f32) -> f32 {
    if env.len() < (fps * 8.0) as usize {
        return 0.0;
    }
    // Убрать медленный уровень: вычесть скользящее среднее за ~0,5 с.
    let o = detrend(env, (fps * 0.25) as usize);
    // Автокорреляция для периодов 50…220 BPM и вчетверо длиннее (для проверки).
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
    let mut bpm = 60.0 * fps / lag;
    while bpm < 70.0 {
        bpm *= 2.0;
    }
    while bpm > 180.0 {
        bpm /= 2.0;
    }
    (bpm * 10.0).round() / 10.0
}

/// Огибающая без медленного уровня: минус среднее за `2w + 1` кадров, только вверх.
fn detrend(env: &[f32], w: usize) -> Vec<f32> {
    let mut pre = vec![0f64; env.len() + 1];
    for (i, v) in env.iter().enumerate() {
        pre[i + 1] = pre[i] + *v as f64;
    }
    (0..env.len())
        .map(|i| {
            let a = i.saturating_sub(w);
            let b = (i + w + 1).min(env.len());
            let mean = (pre[b] - pre[a]) / (b - a) as f64;
            (env[i] as f64 - mean).max(0.0) as f32
        })
        .collect()
}

/// Доли в секундах и ровность ритма, 0…1. Автокорреляция часто принимает за долю 5/4 или 3/2 от неё
/// (шестнадцатые), поэтому проверяем несколько темпов и берём тот, чья сетка ложится на удары ровнее.
fn track(flux: &[f32]) -> (Vec<f32>, f32) {
    let main = tempo_env(flux, FPS);
    if main <= 0.0 {
        return (Vec::new(), 0.0);
    }
    let env = detrend(flux, (FPS * 0.25) as usize);
    let norm = level(&env);
    let mut cand: Vec<f32> = Vec::new();
    for r in [1.0, 2.0 / 3.0, 0.75, 0.8, 1.25, 4.0 / 3.0, 1.5, 0.5, 2.0, 0.6, 5.0 / 3.0] {
        let b = main * r;
        if (68.0..=185.0).contains(&b) && cand.iter().all(|c| (c / b - 1.0).abs() > 0.03) {
            cand.push(b);
        }
    }
    let mut best: (f32, Vec<f32>, f32) = (f32::MIN, Vec::new(), 0.0);
    for bpm in cand {
        let (bt, grid, hit) = follow(&norm, 60.0 * FPS / bpm);
        if bt.len() < 8 {
            continue;
        }
        let oct = (bpm / 112.0).log2();
        let v = (0.25 + grid) * (hit - 0.8).clamp(0.1, 6.0) * (-0.5 * (oct / 0.5).powi(2)).exp();
        if v > best.0 {
            let steady = grid * ((hit - 1.2) / 1.6).clamp(0.0, 1.0);
            best = (v, bt, steady);
        }
    }
    let mut bt = best.1;
    for b in bt.iter_mut() {
        *b = at(*b).max(0.0);
    }
    (bt, best.2)
}

/// Громкие места не должны перевешивать тихие: делим на средний уровень за 8 с.
fn level(env: &[f32]) -> Vec<f32> {
    let n = env.len();
    let w = (FPS * 4.0) as usize;
    let mut pre = vec![0f64; n + 1];
    for i in 0..n {
        pre[i + 1] = pre[i] + (env[i] as f64).powi(2);
    }
    let all = (pre[n] / n.max(1) as f64).sqrt().max(1e-6);
    (0..n)
        .map(|i| {
            let (a, b) = (i.saturating_sub(w), (i + w).min(n));
            let r = ((pre[b] - pre[a]) / (b - a).max(1) as f64).sqrt();
            env[i] / r.max(all * 0.1) as f32
        })
        .collect()
}

/// Доли (в кадрах) при заданном периоде: динамическое программирование (Ellis).
/// Ещё — насколько ровно они стоят (0…1) и во сколько раз удары на сетке сильнее среднего.
fn follow(norm: &[f32], per: f32) -> (Vec<f32>, f32, f32) {
    let n = norm.len();
    // Чуть размыть: удар редко попадает ровно в кадр.
    let sd = 1.4f32;
    let kr = 4i32;
    let ker: Vec<f32> = (-kr..=kr)
        .map(|k| (-0.5 * (k as f32 / sd).powi(2)).exp())
        .collect();
    let ls: Vec<f32> = (0..n as i32)
        .map(|i| {
            (0..ker.len() as i32)
                .filter_map(|j| norm.get((i + j - kr) as usize).map(|v| v * ker[j as usize]))
                .sum()
        })
        .collect();
    let (lo, hi) = ((per * 0.5) as usize, (per * 2.0) as usize);
    let cost: Vec<f32> = (0..=hi)
        .map(|d| -400.0 * ((d.max(1) as f32 / per).ln()).powi(2))
        .collect();
    let mut sc = vec![0f32; n];
    let mut from = vec![usize::MAX; n];
    for i in 0..n {
        let mut best = (0f32, usize::MAX);
        for d in lo.max(1)..=hi.min(i) {
            let v = sc[i - d] + cost[d];
            if v > best.0 {
                best = (v, i - d);
            }
        }
        sc[i] = ls[i] + best.0;
        from[i] = best.1;
    }
    let tail = n.saturating_sub((per * 2.0) as usize);
    let Some(mut i) = (tail..n).max_by(|a, b| sc[*a].total_cmp(&sc[*b])) else {
        return (Vec::new(), 0.0, 0.0);
    };
    let mut fr = vec![i];
    while from[i] != usize::MAX {
        i = from[i];
        fr.push(i);
    }
    fr.reverse();
    // Вершина между кадрами: парабола по трём точкам.
    let raw: Vec<f32> = fr
        .iter()
        .map(|&i| {
            if i == 0 || i + 1 >= n {
                return i as f32;
            }
            let (a, b, c) = (ls[i - 1], ls[i], ls[i + 1]);
            let q = a - 2.0 * b + c;
            if q.abs() < 1e-6 {
                i as f32
            } else {
                i as f32 + (0.5 * (a - c) / q).clamp(-0.5, 0.5)
            }
        })
        .collect();
    let (bt, off) = smooth(&raw);
    let grid = 1.0 - (pct(&off, 0.7) / (0.05 * FPS)).min(1.0);
    let on = mean(bt.iter().map(|b| ls[(b.round().max(0.0) as usize).min(n - 1)]));
    (bt, grid, on / mean(ls.iter().copied()).max(1e-6))
}

/// Прямая по 12 соседям с каждой стороны: убирает дрожание кадра. Живой, плавающий темп не трогает.
/// Второе — отклонения исходных долей от прямой, в кадрах.
fn smooth(b: &[f32]) -> (Vec<f32>, Vec<f32>) {
    let n = b.len();
    let mut off = Vec::with_capacity(n);
    let out = (0..n)
        .map(|i| {
            let (a, e) = (i.saturating_sub(12), (i + 13).min(n));
            let m = (e - a) as f32;
            if m < 6.0 {
                off.push(0.0);
                return b[i];
            }
            let mx = (a..e).map(|j| j as f32).sum::<f32>() / m;
            let my = b[a..e].iter().sum::<f32>() / m;
            let (mut sxy, mut sxx) = (0f32, 0f32);
            for j in a..e {
                sxy += (j as f32 - mx) * (b[j] - my);
                sxx += (j as f32 - mx).powi(2);
            }
            let y = my + sxy / sxx * (i as f32 - mx);
            off.push((y - b[i]).abs());
            if (y - b[i]).abs() < 0.03 * FPS {
                y
            } else {
                b[i]
            }
        })
        .collect();
    (out, off)
}

fn local_bpm(b: &[f32]) -> f32 {
    let d: Vec<f32> = b.windows(2).map(|w| w[1] - w[0]).collect();
    let m = pct(&d, 0.5);
    // Среднее по обычным промежуткам точнее середины.
    let a = mean(d.iter().copied().filter(|x| (x / m - 1.0).abs() < 0.08));
    if a <= 0.0 {
        0.0
    } else {
        (6000.0 / a).round() / 100.0
    }
}

// ---------------- Части и дропы ----------------

struct Bar {
    t: f32,
    loud: f32,
    low: f32,
    v: Vec<f32>,
}

fn cut(f: &Frames, a: usize, b: usize) -> (Vec<f32>, f32, f32) {
    let b = b.max(a + 1).min(f.pow.len());
    let a = a.min(b - 1);
    let mut v = Vec::with_capacity(NB + 12);
    for k in 0..NB {
        v.push(db(mean(f.timbre[a..b].iter().map(|x| x[k]))) / 9.0);
    }
    let mut c = [0f32; 12];
    for x in &f.chroma[a..b] {
        for k in 0..12 {
            c[k] += x[k];
        }
    }
    let l = c.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
    v.extend(c.iter().map(|x| x / l * 1.6));
    (
        v,
        db(mean(f.pow[a..b].iter().map(loud))),
        db(mean(f.pow[a..b].iter().map(|p| p[0]))),
    )
}

fn dist(a: &[f32], b: &[f32]) -> f32 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y) * (x - y))
        .sum::<f32>()
        .sqrt()
}

/// Новизна: насколько `w` соседей слева похожи между собой и не похожи на соседей справа.
fn novelty(v: &[Vec<f32>], w: usize) -> Vec<f32> {
    let n = v.len();
    let mut out = vec![0f32; n];
    for i in 2..n.saturating_sub(1) {
        let w = w.min(i).min(n - i);
        let (mut same, mut diff, mut ws, mut wd) = (0f32, 0f32, 0f32, 0f32);
        for a in 0..w {
            for b in 0..w {
                let g = (-(((a * a + b * b) as f32) / (w * w) as f32) * 1.5).exp();
                diff += g * dist(&v[i - 1 - a], &v[i + b]);
                wd += g;
                if a != b {
                    same += g * (dist(&v[i - 1 - a], &v[i - 1 - b]) + dist(&v[i + a], &v[i + b])) * 0.5;
                    ws += g;
                }
            }
        }
        out[i] = (diff / wd - if ws > 0.0 { same / ws } else { 0.0 }).max(0.0);
    }
    out
}

fn zscore(v: &[f32]) -> Vec<f32> {
    let m = mean(v.iter().copied());
    let s = mean(v.iter().map(|x| (x - m) * (x - m))).sqrt().max(1e-6);
    v.iter().map(|x| (x - m) / s).collect()
}

/// Первая доля такта: на неё чаще приходятся бас, смена аккорда и начало частей.
fn downbeat(f: &Frames, beats: &[f32]) -> usize {
    let n = beats.len();
    if n < 16 {
        return 0;
    }
    let len = f.flux.len();
    let fr: Vec<usize> = beats.iter().map(|t| frame_of(*t, len)).collect();
    let mut kick = Vec::with_capacity(n);
    let mut seg = Vec::with_capacity(n);
    for i in 0..n {
        let (a, b) = (fr[i].saturating_sub(3), (fr[i] + 4).min(len));
        kick.push(f.lflux[a..b].iter().copied().fold(0f32, f32::max));
        let e = if i + 1 < n { fr[i + 1] } else { len };
        seg.push(cut(f, fr[i], e).0);
    }
    let chord: Vec<f32> = (0..n)
        .map(|i| {
            if i == 0 {
                0.0
            } else {
                dist(&seg[i - 1][NB..], &seg[i][NB..])
            }
        })
        .collect();
    let (k, c, nv) = (zscore(&kick), zscore(&chord), zscore(&novelty(&seg, 16)));
    (0..4)
        .max_by(|p, q| {
            let s = |p: usize| mean((p..n).step_by(4).map(|i| k[i] * 0.7 + c[i] + nv[i] * 1.2));
            s(*p).total_cmp(&s(*q))
        })
        .unwrap_or(0)
}

fn parts(f: &Frames, beats: &[f32], steady: f32, dur: f32) -> (Vec<Section>, Vec<Drop>, u8) {
    let len = f.flux.len();
    let down = downbeat(f, beats);
    // Границы тактов; без ритма — ровные куски по 2 с.
    let mut ts: Vec<f32> = if steady > 0.12 && beats.len() >= 32 {
        beats[down..].iter().step_by(4).copied().collect()
    } else {
        (0..(dur / 2.0) as usize).map(|i| i as f32 * 2.0).collect()
    };
    if ts.first().map_or(true, |t| *t > 0.3) {
        ts.insert(0, 0.0);
    }
    ts.retain(|t| *t < dur - 0.4);
    let nb = ts.len();
    if nb < 8 {
        return (Vec::new(), Vec::new(), down as u8);
    }
    let bars: Vec<Bar> = (0..nb)
        .map(|i| {
            let e = if i + 1 < nb { ts[i + 1] } else { dur };
            let (v, loud, low) = cut(f, frame_of(ts[i], len), frame_of(e, len));
            Bar { t: ts[i], loud, low, v }
        })
        .collect();
    let vs: Vec<Vec<f32>> = bars.iter().map(|b| b.v.clone()).collect();
    let (n8, n4) = (zscore(&novelty(&vs, 8)), zscore(&novelty(&vs, 4)));
    let nov: Vec<f32> = n8.iter().zip(&n4).map(|(a, b)| a + b * 0.6).collect();
    let mut cuts: Vec<usize> = (3..nb.saturating_sub(2))
        .filter(|&i| {
            let (a, b) = (i.saturating_sub(3), (i + 4).min(nb));
            nov[i] > 0.7 && (a..b).all(|j| nov[j] < nov[i] || j == i)
        })
        .collect();

    // Дропы: насколько после такта громче и басистее, чем до него.
    let louds: Vec<f32> = bars.iter().map(|b| b.loud).collect();
    let lows: Vec<f32> = bars.iter().map(|b| b.low.max(-70.0)).collect();
    let (top, ltop) = (pct(&louds, 0.9), pct(&lows, 0.85));
    let avg = |v: &[f32], a: usize, b: usize| mean(v[a.min(v.len())..b.min(v.len())].iter().copied());
    let power = |i: usize| -> f32 {
        if i < 2 || i + 2 > nb || bars[i].t < 7.0 {
            return 0.0;
        }
        let after = avg(&louds, i, i + 4);
        if after < top - 4.0 {
            return 0.0;
        }
        let jump = |v: &[f32], cap: f32, w: usize| {
            (avg(v, i, i + 4) - avg(v, i.saturating_sub(w), i)).clamp(-6.0, cap)
        };
        let long = jump(&louds, 14.0, 4) + jump(&lows, 16.0, 4) * 0.6;
        // Короткая пауза перед дропом после громкого нарастания.
        let short = jump(&louds, 14.0, 1) + jump(&lows, 16.0, 1) * 0.6;
        ((long.max(short * 0.75) - 3.5) / 13.0).clamp(0.0, 1.0)
    };
    let pw: Vec<f32> = (0..nb).map(power).collect();
    let mut drops: Vec<(usize, f32)> = Vec::new();
    for i in 2..nb.saturating_sub(1) {
        let near = (i.saturating_sub(4))..(i + 5).min(nb);
        if pw[i] >= 0.16 && near.clone().all(|j| pw[j] < pw[i] || j >= i) {
            // Слабые скачки считаем, только если там и так граница частей.
            if pw[i] >= 0.4 || cuts.iter().any(|c| c.abs_diff(i) <= 1) {
                drops.push((i, pw[i]));
            }
        }
    }
    // Граница части переезжает на дроп.
    for (i, _) in &drops {
        cuts.retain(|c| c.abs_diff(*i) > 2);
        cuts.push(*i);
    }
    cuts.sort_unstable();
    cuts.dedup();

    let mut edge = vec![0];
    edge.extend(cuts);
    edge.push(nb);
    let mut sec: Vec<(usize, usize, f32, f32, &'static str)> = edge
        .windows(2)
        .map(|w| {
            let e = (1.0 + (avg(&louds, w[0], w[1]) - top) / 16.0).clamp(0.0, 1.0);
            (w[0], w[1], e, avg(&lows, w[0], w[1]) - ltop, "verse")
        })
        .collect();
    let m = sec.len();
    let best = sec.iter().map(|s| s.2).fold(0f32, f32::max);
    let is_drop = |i: usize| drops.iter().any(|d| d.0 == i);
    for k in 0..m {
        let (a, b, e, low, _) = sec[k];
        let prev = if k > 0 { sec[k - 1].2 } else { 0.0 };
        let share = (b - a) as f32 / nb as f32;
        sec[k].4 = if k == 0 && m > 1 && share < 0.3 && (e < best - 0.08 || low < -6.0) {
            "intro"
        } else if k == m - 1 && m > 1 && share < 0.3 && (e < best - 0.08 || low < -6.0) {
            "outro"
        } else if k > 0 && ((e < 0.66 && prev - e > 0.12) || (low < -9.0 && e < best - 0.05)) {
            "break"
        } else if e >= best - 0.09 && (is_drop(a) || low > -5.0) {
            "chorus"
        } else {
            "verse"
        };
    }
    // Последние такты перед дропом — нарастание.
    let mut out: Vec<Section> = Vec::new();
    let time = |i: usize| if i >= nb { dur } else { bars[i].t };
    for (k, s) in sec.iter().enumerate() {
        let up = k + 1 < m && drops.iter().any(|d| d.0 == s.1 && d.1 >= 0.3);
        let n = (s.1 - s.0).min(8);
        let mut push = |a: usize, b: usize, k: &str| {
            if b > a {
                out.push(Section {
                    s: r3(if a == 0 { 0.0 } else { time(a) }),
                    e: r3(time(b)),
                    k: k.into(),
                    en: r3((1.0 + (avg(&louds, a, b) - top) / 16.0).clamp(0.0, 1.0)),
                });
            }
        };
        if up && n >= 2 && s.4 != "chorus" && (k > 0 || s.1 - n > 0) {
            push(s.0, s.1 - n, s.4);
            push(s.1 - n, s.1, "build");
        } else {
            push(s.0, s.1, s.4);
        }
    }
    let drops: Vec<Drop> = drops
        .iter()
        .map(|(i, p)| Drop {
            t: r3(exact(f, beats, bars[*i].t, bars.get(i + 1).map_or(2.0, |b| b.t - bars[*i].t))),
            p: r3(*p),
        })
        .collect();
    // Часть начинается ровно с дропа.
    for d in &drops {
        for k in 1..out.len() {
            if (out[k].s - d.t).abs() < 3.0 && d.t > out[k - 1].s && d.t < out[k].e {
                out[k].s = d.t;
                out[k - 1].e = d.t;
            }
        }
    }
    (out, drops, down as u8)
}

/// Точное время дропа: рядом с границей такта ищем самый резкий скачок громкости и баса.
fn exact(f: &Frames, beats: &[f32], t: f32, bar: f32) -> f32 {
    let len = f.pow.len();
    let w = (FPS * 0.3) as usize;
    let (a, b) = (frame_of(t - bar * 1.1, len).max(w), frame_of(t + bar * 1.1, len));
    let side = |r: std::ops::Range<usize>| {
        let s = &f.pow[r];
        db(mean(s.iter().map(loud))) + 0.6 * db(mean(s.iter().map(|p| p[0]))).max(-60.0)
    };
    let mut best = (f32::MIN, frame_of(t, len));
    for i in a..b.min(len.saturating_sub(w)) {
        // Чем дальше от границы такта, тем скачок должен быть резче.
        let far = ((at(i as f32) - t) / bar).abs();
        let v = side(i..i + w) - side(i - w..i) - far * 4.0;
        if v > best.0 {
            best = (v, i);
        }
    }
    let x = at(best.1 as f32);
    beats
        .iter()
        .copied()
        .filter(|b| (b - x).abs() < 0.09)
        .min_by(|p, q| (p - x).abs().total_cmp(&(q - x).abs()))
        .unwrap_or(x)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Вступление, куплет, затишье, нарастание, дроп: 126 BPM, начало на 0,4 с.
    fn song() -> Vec<f32> {
        let (sr, beat, lead) = (SR as f32, 60.0 / 126.0, 0.4f32);
        let plan = [(8, 1), (16, 2), (8, 0), (8, 3), (16, 4), (8, 1)];
        let bars: usize = plan.iter().map(|p| p.0).sum();
        let kinds: Vec<u8> = plan
            .iter()
            .flat_map(|p| std::iter::repeat(p.1).take(p.0))
            .collect();
        let mut seed = 7u32;
        (0..((lead + bars as f32 * 4.0 * beat) * sr) as usize)
            .map(|i| {
                let t = i as f32 / sr - lead;
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                let noise = (seed >> 16) as f32 / 32768.0 - 1.0;
                if t < 0.0 {
                    return 0.0;
                }
                let bar = (t / beat / 4.0) as usize;
                let k = kinds[bar.min(bars - 1)];
                let ph = t % beat;
                let tau = std::f32::consts::TAU;
                let f = [55.0, 82.4, 65.4, 73.4][(bar / 2) % 4];
                let pad = (tau * f * 4.0 * t).sin() * 0.08 + (tau * f * 6.0 * t).sin() * 0.06;
                let kick = (tau * (50.0 * ph + 3.0 * (1.0 - (-ph * 30.0).exp()))).sin() * (-ph * 9.0).exp();
                let hat = noise * (-((t + beat / 2.0) % beat) * 70.0).exp() * 0.12;
                match k {
                    0 => pad,
                    1 => kick * 0.5 + hat,
                    2 => pad + kick * 0.6 + hat + (tau * f * t).sin() * 0.2,
                    3 => pad + noise * (-(t % (beat / 2.0)) * 30.0).exp() * 0.12,
                    _ => pad * 1.6 + kick * 0.8 + hat * 2.0 + (tau * f * t).sin() * 0.3,
                }
            })
            .collect()
    }

    #[test]
    fn hears_beats_parts_and_drop() {
        let x = song();
        let mut l = Listener::new();
        for c in x.chunks(3000) {
            l.feed(c);
        }
        let m = l.finish();
        let beat = 60.0 / 126.0;
        assert!((m.bpm - 126.0).abs() < 0.2, "темп {}", m.bpm);
        assert!(m.steady > 0.7, "ровность {}", m.steady);
        // Доли — с точностью до 12 мс.
        let off = |t: f32| ((t - 0.4) / beat - ((t - 0.4) / beat).round()).abs() * beat;
        let good = m.beats.iter().filter(|t| off(**t) < 0.012).count();
        assert!(good * 10 > m.beats.len() * 9, "{good} из {}", m.beats.len());
        // Дроп — на 40-м такте, и часть перед ним — нарастание или затишье.
        let want = 0.4 + 40.0 * 4.0 * beat;
        let d = m.drops.iter().max_by(|a, b| a.p.total_cmp(&b.p)).unwrap();
        assert!((d.t - want).abs() < 0.03 && d.p > 0.6, "{:?}, ждали {want}", m.drops);
        assert!(m.sections.iter().any(|s| s.k == "build" && (s.e - want).abs() < 0.1), "{:?}", m.sections);
        assert!(m.sections.iter().any(|s| s.k == "break"));
        // Сильная доля.
        let b = m.beats[m.bar as usize];
        let bars = (b - 0.4) / beat / 4.0;
        assert!((bars - bars.round()).abs() < 0.05, "такт {b}");
        assert_eq!(m.print.len(), PRINT * 3);
        // Кэш: читается, а после правки файла — нет.
        let dir = std::env::temp_dir().join(format!("glow-map-{}", std::process::id()));
        let r = get(&dir, "x", (1, 2), |l| {
            l.feed(&x[..SR as usize * 20]);
            Ok(())
        });
        assert!(r.is_ok() && cached(&dir, "x", (1, 2)).is_some() && cached(&dir, "x", (1, 3)).is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn short_and_silent_are_safe() {
        for n in [0, 500, 30_000, 400_000] {
            let mut l = Listener::new();
            l.feed(&vec![0.0; n]);
            let m = l.finish();
            assert!(m.drops.is_empty() && m.beats.is_empty());
        }
    }
}
