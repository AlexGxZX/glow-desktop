//! Пульт по инструментам (2.3): нейросеть HTDemucs (Alexandre Défossez) делит трек на ударные, бас,
//! голос и остальное. У каждой дорожки свой ползунок. «Остальное» — это трек минус три дорожки,
//! поэтому с ползунками на 100 % звучит сам файл, бит в бит.
//! Веса (84 МБ) скачиваются по нажатию с Hugging Face автора и читаются прямо из его файла:
//! граф ONNX в сборке ссылается на них (scripts/demucs-onnx.py).

use super::sinc::Sinc;
use super::stems::{self, lock, Pack, Yield, GPU};
use super::{decode, emit};
use realfft::num_complex::Complex32;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::AppHandle;

/// Дорожек из нейросети: ударные, бас, голос. Четвёртая получается вычитанием.
pub const N: usize = 3;
const RATE: u32 = stems::RATE;
/// Кусок модели — 7,8 с. Берём его середину: у краёв сеть слышит меньше и ошибается чаще.
const CHUNK: usize = 343_980;
const STEP: usize = 257_984;
const EDGE: usize = (CHUNK - STEP) / 2;
/// Соседние участки перетекают друг в друга за четверть секунды.
const FADE: usize = 11_025;
const NFFT: usize = 4096;
const HOP: usize = 1024;
const BINS: usize = NFFT / 2;
const FRAMES: usize = 336;
/// Первый кадр преобразования начинается раньше куска.
const LEAD: usize = HOP / 2 * 3;
/// Треков с дорожками в памяти: играющий и следующий (около 30 МБ на минуту).
const KEEP: usize = 2;
/// Дорожки хранятся вдвое тише: пики выше 0 дБ не срезаются.
const HEAD: f32 = 0.5;

const GRAPH_FILE: &str = "htdemucs-1.onnx";
const GRAPH: &[u8] = include_bytes!("../../models/htdemucs.onnx");

static CANCEL: AtomicBool = AtomicBool::new(false);
static MODEL: Pack = Pack {
    url: "https://huggingface.co/adefossez/HTDemucs/resolve/main/955717e8.safetensors",
    file: "955717e8.safetensors",
    size: 84_025_440,
    sha: "d9fa14133cfcc034a6758923bb3a8ca9f8dfd0b582134643bbf83f72c17576dd",
    event: "parts-download",
    stop: &CANCEL,
};

// ---------------- Ползунки ----------------

static ON: AtomicBool = AtomicBool::new(false);
/// Ударные, бас, голос, остальное (биты f32).
static LEVELS: [AtomicU32; N + 1] = [const { AtomicU32::new(0x3f80_0000) }; N + 1];

pub fn on() -> bool {
    ON.load(Ordering::Relaxed)
}

/// Сколько дорожек вести рядом с треком: три для пульта, одна для караоке.
pub fn sides() -> usize {
    if on() {
        N
    } else {
        1
    }
}

fn levels() -> [f32; N + 1] {
    if !on() {
        return [1.0; N + 1];
    }
    std::array::from_fn(|i| f32::from_bits(LEVELS[i].load(Ordering::Relaxed)))
}

/// Пульт одного трека в микшере.
pub struct Fader {
    now: [f32; N + 1],
    /// 0 — исходный трек (дорожек ещё нет), 1 — с ползунками.
    w: f32,
    k: f32,
    dw: f32,
}

impl Fader {
    pub fn new(rate: u32) -> Fader {
        Fader {
            now: levels(),
            w: -1.0,
            k: (-1.0 / (0.02 * rate.max(1) as f32)).exp(),
            dw: 1.0 / (0.05 * rate.max(1) as f32),
        }
    }

    /// `side` — дорожки тех же кадров, если они посчитаны.
    pub fn run(&mut self, buf: &mut [f32], side: Option<[&[f32]; N]>) {
        let want = levels();
        let flat = want.iter().chain(&self.now).all(|v| (v - 1.0).abs() < 1e-4);
        let Some(side) = side.filter(|_| !flat) else {
            // Трек как есть: ползунки на месте или дорожек ещё нет.
            self.now = want;
            self.w = if flat { -1.0 } else { 0.0 };
            return;
        };
        if self.w < 0.0 {
            self.w = 1.0;
        }
        for (i, f) in buf.chunks_exact_mut(2).enumerate() {
            for (n, w) in self.now.iter_mut().zip(&want) {
                *n = w + self.k * (*n - w);
            }
            self.w = (self.w + self.dw).min(1.0);
            let rest = self.now[N];
            for c in 0..2 {
                let mut y = f[c] * rest;
                for (s, g) in side.iter().zip(&self.now) {
                    y += s[i * 2 + c] * (g - rest);
                }
                f[c] += (y - f[c]) * self.w;
            }
        }
    }
}

// ---------------- Дорожки трека ----------------

/// Участок: FADE кадров запаса впереди, STEP кадров звука, по шесть чисел на кадр.
type Region = Arc<Vec<i16>>;

pub struct Set {
    frames: usize,
    regions: RwLock<Vec<Option<Region>>>,
}

impl Set {
    fn new(frames: usize) -> Set {
        Set {
            frames,
            regions: RwLock::new(vec![None; frames.div_ceil(STEP).max(1)]),
        }
    }

    fn progress(&self) -> (usize, usize) {
        let r = self.regions.read().unwrap();
        (r.iter().filter(|x| x.is_some()).count(), r.len())
    }

    fn done(&self) -> bool {
        let (a, b) = self.progress();
        a == b
    }

    /// Кадры [from, from + n) всех дорожек подряд, по шесть чисел; за краями — тишина.
    fn read(&self, from: i64, n: usize, out: &mut Vec<f32>) -> bool {
        const W: usize = N * 2;
        out.clear();
        out.resize(n * W, 0.0);
        let regs = self.regions.read().unwrap();
        let end = (from + n as i64).min(self.frames as i64);
        let q = 1.0 / (HEAD * 32768.0);
        let mut at = from.max(0);
        while at < end {
            let r = at as usize / STEP;
            let Some(Some(d)) = regs.get(r) else {
                return false;
            };
            let off = at as usize - r * STEP;
            let m = (STEP - off).min((end - at) as usize);
            let o = (at - from) as usize;
            let src = &d[(FADE + off) * W..(FADE + off + m) * W];
            for (x, y) in out[o * W..(o + m) * W].iter_mut().zip(src) {
                *x = *y as f32 * q;
            }
            // Хвост участка: следующий сосед, если он готов, уже звучит понемногу.
            if let Some(Some(nx)) = regs.get(r + 1) {
                for i in (STEP - FADE).max(off)..off + m {
                    let k = i - (STEP - FADE);
                    let g = (k as f32 + 0.5) / FADE as f32;
                    for c in 0..W {
                        let x = &mut out[(o + i - off) * W + c];
                        *x += (nx[k * W + c] as f32 * q - *x) * g;
                    }
                }
            }
            at += m as i64;
        }
        true
    }
}

static SETS: Mutex<Vec<(String, Arc<Set>)>> = Mutex::new(Vec::new());

fn set_of(path: &str) -> Option<Arc<Set>> {
    lock(&SETS)
        .iter()
        .find(|(p, _)| p == path)
        .map(|(_, s)| s.clone())
}

fn put_set(path: &str, s: Arc<Set>) {
    let now = lock(&QUEUE).now.clone();
    let mut v = lock(&SETS);
    v.retain(|(p, _)| p != path);
    v.push((path.to_string(), s));
    while v.len() > KEEP {
        let i = v.iter().position(|(p, _)| !now.contains(p)).unwrap_or(0);
        v.remove(i);
    }
}

/// Чтение дорожек потоком декодера: кадры трека в его родной частоте.
pub struct Reader {
    path: String,
    rate: u32,
    set: Option<Arc<Set>>,
    sinc: Option<Sinc>,
    tmp: Vec<f32>,
}

impl Reader {
    pub fn new(path: &str, rate: u32) -> Reader {
        Reader {
            path: path.to_string(),
            rate,
            set: None,
            sinc: None,
            tmp: Vec::new(),
        }
    }

    /// Три дорожки для `n` кадров трека с места `at`; пусто — ещё не готовы.
    pub fn block(&mut self, at: u64, n: usize) -> Vec<Vec<f32>> {
        if !on() {
            self.set = None;
            return Vec::new();
        }
        if self.set.is_none() {
            self.set = set_of(&self.path);
        }
        let Some(set) = self.set.as_ref() else {
            return Vec::new();
        };
        let split = |v: &[f32]| -> Vec<Vec<f32>> {
            (0..N)
                .map(|s| v.chunks_exact(N * 2).flat_map(|f| [f[s * 2], f[s * 2 + 1]]).collect())
                .collect()
        };
        if self.rate == RATE {
            if !set.read(at as i64, n, &mut self.tmp) {
                return Vec::new();
            }
            return split(&self.tmp);
        }
        let rate = self.rate;
        let s = self.sinc.get_or_insert_with(|| Sinc::new(RATE, rate, 16));
        let k = RATE as f64 / rate.max(1) as f64;
        let first = (at as f64 * k).floor() as i64 - s.half() as i64;
        let len = (n as f64 * k).ceil() as usize + s.half() * 2 + 2;
        if !set.read(first, len, &mut self.tmp) {
            return Vec::new();
        }
        split(&self.tmp)
            .iter()
            .map(|v| {
                (0..n)
                    .flat_map(|i| s.at(v, (at + i as u64) as f64 * k - first as f64))
                    .collect()
            })
            .collect()
    }
}

// ---------------- Преобразование Фурье ----------------

struct Stft {
    fwd: Arc<dyn RealToComplex<f32>>,
    inv: Arc<dyn ComplexToReal<f32>>,
    win: Vec<f32>,
}

impl Stft {
    fn new() -> Stft {
        let mut p = RealFftPlanner::<f32>::new();
        Stft {
            fwd: p.plan_fft_forward(NFFT),
            inv: p.plan_fft_inverse(NFFT),
            win: (0..NFFT)
                .map(|i| (0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / NFFT as f64).cos()) as f32)
                .collect(),
        }
    }

    /// Кусок [канал][кадр] → [L re, L im, R re, R im][частота][время].
    fn forward(&self, x: &[f32]) -> Vec<f32> {
        let mut out = vec![0f32; 4 * BINS * FRAMES];
        let mut buf = vec![0f32; NFFT];
        let mut z = self.fwd.make_output_vec();
        let q = 1.0 / (NFFT as f32).sqrt();
        for c in 0..2 {
            let x = &x[c * CHUNK..(c + 1) * CHUNK];
            for t in 0..FRAMES {
                for (i, b) in buf.iter_mut().enumerate() {
                    // Края отражаются.
                    let mut j = (t * HOP + i) as i64 - LEAD as i64;
                    if j < 0 {
                        j = -j;
                    }
                    if j >= CHUNK as i64 {
                        j = 2 * (CHUNK as i64 - 1) - j;
                    }
                    *b = x[j as usize] * self.win[i] * q;
                }
                let _ = self.fwd.process(&mut buf, &mut z);
                for (f, v) in z[..BINS].iter().enumerate() {
                    out[(c * 2 * BINS + f) * FRAMES + t] = v.re;
                    out[((c * 2 + 1) * BINS + f) * FRAMES + t] = v.im;
                }
            }
        }
        out
    }

    /// Спектр одной дорожки прибавить к её волне [канал][кадр].
    fn add(&self, spec: &[f32], wave: &mut [f32]) {
        let mut z = self.inv.make_input_vec();
        let mut buf = self.inv.make_output_vec();
        // Сумма квадратов окон с шагом в четверть — ровно 1,5.
        let q = 1.0 / (NFFT as f32).sqrt() / 1.5;
        for c in 0..2 {
            let wave = &mut wave[c * CHUNK..(c + 1) * CHUNK];
            for t in 0..FRAMES {
                z.iter_mut().for_each(|v| *v = Complex32::default());
                for (f, v) in z[..BINS].iter_mut().enumerate() {
                    *v = Complex32::new(
                        spec[(c * 2 * BINS + f) * FRAMES + t],
                        spec[((c * 2 + 1) * BINS + f) * FRAMES + t],
                    );
                }
                z[0].im = 0.0;
                let _ = self.inv.process(&mut z, &mut buf);
                let at = (t * HOP) as i64 - LEAD as i64;
                for (i, v) in buf.iter().enumerate() {
                    let j = at + i as i64;
                    if (0..CHUNK as i64).contains(&j) {
                        wave[j as usize] += v * self.win[i] * q;
                    }
                }
            }
        }
    }
}

// ---------------- Модель ----------------

struct Model {
    session: ort::session::Session,
    gpu: bool,
}

impl Model {
    fn load(dir: &Path, want_gpu: bool) -> Result<Model, String> {
        let graph = dir.join(GRAPH_FILE);
        if fs::metadata(&graph).map_or(true, |m| m.len() != GRAPH.len() as u64) {
            fs::write(&graph, GRAPH).map_err(|e| e.to_string())?;
        }
        let build = |g| stems::build(&graph, g);
        while want_gpu && cfg!(windows) && lock(&GPU).ready() {
            match build(Some(true)).or_else(|a| build(Some(false)).map_err(|b| format!("{a}; {b}"))) {
                Ok(session) => return Ok(Model { session, gpu: true }),
                Err(e) => lock(&GPU).failed(&e),
            }
        }
        build(None).map(|session| Model {
            session,
            gpu: false,
        })
    }

    /// Кусок [канал][кадр] → три дорожки [дорожка][канал][кадр].
    fn run(&mut self, st: &Stft, mix: &[f32]) -> Result<Vec<f32>, String> {
        let e = |e: ort::Error| e.to_string();
        let mag = ort::value::Tensor::from_array(([1, 4, BINS, FRAMES], st.forward(mix))).map_err(e)?;
        let x = ort::value::Tensor::from_array(([1, 2, CHUNK], mix.to_vec())).map_err(e)?;
        let out = self
            .session
            .run(ort::inputs!["mix" => x, "mag" => mag])
            .map_err(e)?;
        let (_, spec) = out["x"].try_extract_tensor::<f32>().map_err(e)?;
        let (_, wave) = out["xt"].try_extract_tensor::<f32>().map_err(e)?;
        if spec.iter().chain(wave).any(|v| !v.is_finite()) {
            return Err("модель вернула не числа".into());
        }
        let mut wave = wave.to_vec();
        for (s, w) in spec
            .chunks_exact(4 * BINS * FRAMES)
            .zip(wave.chunks_exact_mut(2 * CHUNK))
        {
            st.add(s, w);
        }
        Ok(wave)
    }
}

/// Средняя линия и размах трека: сеть училась на выровненных.
fn scale(audio: &[f32]) -> (f32, f32) {
    let n = (audio.len() / 2).max(1) as f64;
    let mono = || audio.chunks_exact(2).map(|f| (f[0] + f[1]) as f64 / 2.0);
    let mean = mono().sum::<f64>() / n;
    let var = mono().map(|x| (x - mean).powi(2)).sum::<f64>() / n;
    (mean as f32, (var.sqrt() as f32).max(1e-5))
}

/// Кусок модели вокруг участка `r`: [канал][кадр]; за краями трека — отражение.
fn cut(audio: &[f32], r: usize, (mean, std): (f32, f32)) -> Vec<f32> {
    let n = (audio.len() / 2) as i64;
    let start = (r * STEP) as i64 - EDGE as i64;
    let mut v = vec![0f32; CHUNK * 2];
    for i in 0..CHUNK {
        let mut j = start + i as i64;
        if j < 0 {
            j = -j;
        }
        if j >= n {
            j = 2 * (n - 1) - j;
        }
        if (0..n).contains(&j) {
            for c in 0..2 {
                v[c * CHUNK + i] = (audio[j as usize * 2 + c] - mean) / std;
            }
        }
    }
    v
}

/// Ответ модели → участок: запас на переход и сам звук. Постоянная составляющая остаётся в «остальном».
fn region(w: &[f32], std: f32) -> Vec<i16> {
    let mut v = Vec::with_capacity((FADE + STEP) * N * 2);
    for i in EDGE - FADE..EDGE + STEP {
        for s in 0..N {
            for c in 0..2 {
                let x = w[(s * 2 + c) * CHUNK + i] * std * HEAD * 32768.0;
                v.push(x.round().clamp(-32768.0, 32767.0) as i16);
            }
        }
    }
    v
}

// ---------------- Очередь и рабочий поток ----------------

struct Queue {
    /// Играющий трек и следующий.
    now: Vec<String>,
    running: bool,
    /// Когда сменили трек или перемотали.
    moved: Option<Instant>,
}

static QUEUE: Mutex<Queue> = Mutex::new(Queue {
    now: Vec::new(),
    running: false,
    moved: None,
});
static WAKE: Condvar = Condvar::new();
static POS: AtomicU64 = AtomicU64::new(0);

/// Столько ждём после смены трека или перемотки (2.3.1): пролистанные песни нейросеть не трогает.
const SETTLE: Duration = Duration::from_millis(500);
/// Без работы модель остаётся в памяти: загрузить её заново — это подвисание на стыке треков.
const MODEL_REST: Duration = Duration::from_secs(600);

fn unsettled(q: &Queue) -> Option<Duration> {
    q.moved.and_then(|t| SETTLE.checked_sub(t.elapsed())).filter(|d| !d.is_zero())
}

/// Втрое быстрее музыки: такой карте можно уступать окну всегда.
fn fast(secs: f64) -> bool {
    secs > 0.0 && secs * 3.0 <= STEP as f64 / RATE as f64 * 0.7
}

/// Передышка после участка, с: `secs` — сколько он считался, `ready` — сколько секунд дорожек впереди.
fn rest_for(secs: f64, ready: f64) -> f64 {
    let step = STEP as f64 / RATE as f64;
    if fast(secs) {
        secs * if ready < step { 0.5 } else { 2.0 }
    } else if (secs * 2.0 <= step * 0.7 && ready > 24.0) || ready > 40.0 {
        secs.min(4.0)
    } else {
        0.0
    }
}

struct Job {
    path: String,
    audio: Vec<f32>,
    scale: (f32, f32),
    set: Arc<Set>,
}

fn model_dir(app: &AppHandle) -> PathBuf {
    let d = crate::data_dir(app).join("models").join("parts");
    let _ = fs::create_dir_all(&d);
    d
}

fn cache_dir(app: &AppHandle) -> PathBuf {
    crate::data_dir(app).join("parts")
}

fn have_model(dir: &Path) -> bool {
    fs::metadata(dir.join(MODEL.file)).map_or(false, |m| m.len() == MODEL.size)
}

fn tell(path: &str, set: &Set, gpu: bool, speed: f64) {
    let (done, total) = set.progress();
    emit(
        "parts-progress",
        json!({ "path": path, "done": done, "total": total, "gpu": gpu, "speed": speed }),
    );
}

fn fail(path: &str, e: &str) {
    eprintln!("glow parts: {path}: {e}");
    lock(&QUEUE).now.retain(|p| p != path);
    emit("parts-progress", json!({ "path": path, "error": e }));
}

/// Участок, который успеет к своему времени; `pace` — секунд на участок.
fn next_region(set: &Set, pos: f64, pace: f64) -> Option<usize> {
    let step = STEP as f64 / RATE as f64;
    let r = set.regions.read().unwrap();
    let from = ((pos / step) as usize).min(r.len() - 1);
    (from..r.len())
        .filter(|&i| r[i].is_none())
        .find(|&i| (i + 1) as f64 * step - pos > pace)
        .or_else(|| (from..r.len()).chain(0..from).find(|&i| r[i].is_none()))
}

/// Секунд дорожек, готовых подряд после места воспроизведения.
fn ahead(set: &Set, pos: f64) -> f64 {
    let step = STEP as f64 / RATE as f64;
    let r = set.regions.read().unwrap();
    let from = (pos / step) as usize;
    let n = r.iter().skip(from).take_while(|x| x.is_some()).count();
    if from + n >= r.len() {
        f64::INFINITY
    } else {
        ((from + n) as f64 * step - pos).max(0.0)
    }
}

fn worker(dir: PathBuf, cache: PathBuf) {
    stems::calm_thread();
    let st = Stft::new();
    let mut model: Option<Model> = None;
    let mut job: Option<Job> = None;
    let mut idle = Instant::now();
    let (mut pace, mut warm) = (0f64, false);
    loop {
        let next = {
            let q = lock(&QUEUE);
            q.now
                .iter()
                .enumerate()
                .find(|(_, p)| !set_of(p).map_or(false, |s| s.done()))
                .map(|(i, p)| (p.clone(), i == 0))
        };
        let Some((path, current)) = next else {
            job = None;
            stems::gpu_yield(Yield::No);
            let q = lock(&QUEUE);
            let (mut q, _) = WAKE
                .wait_timeout(q, Duration::from_secs(5))
                .unwrap_or_else(|e| e.into_inner());
            if q.now.is_empty() && idle.elapsed() > Duration::from_secs(60) {
                q.running = false;
                return;
            }
            drop(q);
            if idle.elapsed() > MODEL_REST {
                model = None;
            }
            continue;
        };
        idle = Instant::now();
        {
            let q = lock(&QUEUE);
            if let Some(d) = unsettled(&q) {
                stems::gpu_yield(Yield::No);
                drop(WAKE.wait_timeout(q, d));
                continue;
            }
        }
        if job.as_ref().map_or(true, |j| j.path != path) {
            job = None;
            if let Some(s) = load_cache(&cache, &path) {
                let s = Arc::new(s);
                put_set(&path, s.clone());
                tell(&path, &s, false, 0.0);
                continue;
            }
            if !have_model(&dir) {
                fail(&path, "no-model");
                continue;
            }
            match stems::decode_while(&path, || lock(&QUEUE).now.contains(&path)) {
                Ok(None) => {}
                Ok(Some(audio)) => {
                    let n = audio.len() / 2;
                    let set = set_of(&path)
                        .filter(|s| s.frames == n)
                        .unwrap_or_else(|| Arc::new(Set::new(n)));
                    put_set(&path, set.clone());
                    job = Some(Job {
                        path,
                        scale: scale(&audio),
                        audio,
                        set,
                    });
                }
                Err(e) => fail(&path, &e),
            }
            continue;
        }
        let cpu = stems::CPU_ONLY.load(Ordering::Relaxed);
        if model.as_ref().map_or(false, |m| {
            (m.gpu && cpu) || (!m.gpu && !cpu && lock(&GPU).retry())
        }) {
            model = None;
        }
        if model.is_none() {
            emit("parts-progress", json!({ "path": path, "loading": true }));
            (pace, warm) = (0.0, false);
            match Model::load(&dir, !cpu) {
                Ok(m) => model = Some(m),
                Err(e) => {
                    job = None;
                    fail(&path, &e);
                    continue;
                }
            }
        }
        let (Some(j), Some(m)) = (job.as_ref(), model.as_mut()) else {
            continue;
        };
        let pos = || {
            if current {
                f64::from_bits(POS.load(Ordering::Relaxed))
            } else {
                0.0
            }
        };
        let Some(r) = next_region(&j.set, pos(), pace) else {
            job = None;
            continue;
        };
        let t0 = Instant::now();
        let near = current.then(|| ahead(&j.set, pos())).filter(|_| !fast(pace));
        stems::gpu_yield(stems::yield_for(m.gpu, near));
        match m.run(&st, &cut(&j.audio, r, j.scale)) {
            Ok(w) => {
                j.set.regions.write().unwrap()[r] = Some(Arc::new(region(&w, j.scale.1)));
                if m.gpu {
                    lock(&GPU).worked();
                }
                let secs = t0.elapsed().as_secs_f64().max(1e-3);
                eprintln!("glow parts: region {r}, {secs:.2} s, gpu {}", m.gpu);
                if warm {
                    pace = if pace > 0.0 { (pace + secs) / 2.0 } else { secs };
                }
                warm = true;
                let step = STEP as f64 / RATE as f64;
                tell(&j.path, &j.set, m.gpu, if pace > 0.0 { step / pace } else { 0.0 });
                if j.set.done() {
                    // Поток Яндекс Музыки на диск не сохраняем, дорожки из него — тоже.
                    if !crate::yandex::is_ym(&j.path) {
                        if let Err(e) = save_cache(&cache, &j.path, &j.set) {
                            eprintln!("glow parts cache: {e}");
                        }
                    }
                    job = None;
                    continue;
                }
                // Запас есть — видеокарта и процессор отдыхают, окно рисуется плавно.
                let ready = if current { ahead(&j.set, pos()) } else { f64::INFINITY };
                let rest = rest_for(secs, ready);
                if rest > 0.0 {
                    let q = lock(&QUEUE);
                    drop(WAKE.wait_timeout(q, Duration::from_secs_f64(rest)));
                }
            }
            Err(e) if m.gpu => {
                lock(&GPU).failed(&e);
                model = None;
            }
            Err(e) => {
                let p = j.path.clone();
                job = None;
                fail(&p, &e);
            }
        }
    }
}

// ---------------- Кэш ----------------

fn cache_name(path: &str) -> String {
    let (mtime, size) = super::wave::file_stamp(path);
    format!("{:x}.flac", md5::compute(format!("p1|{path}|{mtime}|{size}")))
}

fn load_cache(dir: &Path, path: &str) -> Option<Set> {
    const W: usize = N * 2;
    let p = dir.join(cache_name(path));
    if !p.is_file() {
        return None;
    }
    let read = || -> Result<Vec<i16>, String> {
        let mut src = decode::open(&p)?;
        if src.channels() != W {
            return Err("дорожек не три".into());
        }
        let mut v = Vec::new();
        while let Some(b) = src.next_block()? {
            v.extend(b.iter().map(|x| (x * 32768.0).round().clamp(-32768.0, 32767.0) as i16));
        }
        Ok(v)
    };
    match read() {
        Ok(v) if v.len() >= W => {
            if let Ok(f) = fs::File::options().append(true).open(&p) {
                let _ = f.set_modified(std::time::SystemTime::now());
            }
            let s = Set::new(v.len() / W);
            for (r, slot) in s.regions.write().unwrap().iter_mut().enumerate() {
                // В файле переходы уже сделаны: запас участка — это конец предыдущего.
                let mut d = vec![0i16; (FADE + STEP) * W];
                let from = (r * STEP) as i64 - FADE as i64;
                let skip = (-from).max(0) as usize;
                let a = from.max(0) as usize * W;
                let b = (((r + 1) * STEP) * W).min(v.len());
                d[skip * W..skip * W + b - a].copy_from_slice(&v[a..b]);
                *slot = Some(Arc::new(d));
            }
            Some(s)
        }
        _ => {
            let _ = fs::remove_file(&p);
            None
        }
    }
}

fn save_cache(dir: &Path, path: &str, s: &Set) -> Result<(), String> {
    use flacenc::component::BitRepr;
    use flacenc::error::Verify;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut all = Vec::new();
    s.read(0, s.frames, &mut all);
    let q: Vec<i32> = all
        .iter()
        .map(|x| (x * HEAD * 32768.0).round().clamp(-32768.0, 32767.0) as i32)
        .collect();
    drop(all);
    let cfg = flacenc::config::Encoder::default()
        .into_verified()
        .map_err(|_| "flac".to_string())?;
    let src = flacenc::source::MemSource::from_samples(&q, N * 2, 16, RATE as usize);
    let stream = flacenc::encode_with_fixed_block_size(&cfg, src, cfg.block_size)
        .map_err(|e| format!("{e:?}"))?;
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).map_err(|e| format!("{e:?}"))?;
    let p = dir.join(cache_name(path));
    let part = p.with_extension("part");
    fs::write(&part, sink.as_slice()).map_err(|e| e.to_string())?;
    fs::rename(&part, &p).map_err(|e| e.to_string())?;
    stems::prune(dir, stems::CACHE_MB.load(Ordering::Relaxed) as u64 * 1_048_576);
    Ok(())
}

// ---------------- Команды ----------------

#[derive(Serialize)]
pub struct Status {
    have: bool,
    mb: u32,
    part: u64,
    downloading: bool,
    runtime: bool,
    gpu_err: Option<String>,
    cache_mb: u64,
    cached: usize,
}

static DOWNLOADING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub async fn parts_status(app: AppHandle) -> Status {
    let dir = model_dir(&app);
    let files = stems::cached(&cache_dir(&app));
    Status {
        have: have_model(&dir),
        mb: (MODEL.size / 1_000_000) as u32,
        part: fs::metadata(dir.join(format!("{}.part", MODEL.file))).map_or(0, |m| m.len()),
        downloading: DOWNLOADING.load(Ordering::Relaxed),
        runtime: stems::runtime_lib().is_some(),
        gpu_err: lock(&GPU).trouble(),
        cache_mb: files.iter().map(|x| x.1).sum::<u64>() / 1_048_576,
        cached: files.len(),
    }
}

/// Скачать модель (событие `parts-download` {done, total}); обрыв — продолжит с места.
#[tauri::command]
pub async fn parts_download(app: AppHandle) -> Result<(), String> {
    if DOWNLOADING.swap(true, Ordering::SeqCst) {
        return Err("модель уже скачивается".into());
    }
    CANCEL.store(false, Ordering::Relaxed);
    let dir = model_dir(&app);
    let r = tauri::async_runtime::spawn_blocking(move || stems::download(&dir, &MODEL))
        .await
        .map_err(|e| e.to_string());
    DOWNLOADING.store(false, Ordering::SeqCst);
    r?
}

#[tauri::command]
pub fn parts_cancel() {
    CANCEL.store(true, Ordering::Relaxed);
}

/// Удалить модель (what = "model") или готовые дорожки ("cache").
#[tauri::command]
pub async fn parts_delete(app: AppHandle, what: String) -> Result<(), String> {
    if what == "cache" {
        for (_, _, p) in stems::cached(&cache_dir(&app)) {
            fs::remove_file(p).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    lock(&QUEUE).now.clear();
    let dir = model_dir(&app);
    let _ = fs::remove_file(dir.join(format!("{}.part", MODEL.file)));
    match fs::remove_file(dir.join(MODEL.file)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err("модель сейчас занята — попробуй через минуту".into())
        }
        _ => Ok(()),
    }
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Params {
    on: Option<bool>,
    /// Ударные, бас, голос, остальное: 0…1,5.
    levels: Option<Vec<f32>>,
}

/// Включение и выключение вступают в силу с перемотки: её делает интерфейс.
#[tauri::command]
pub fn parts_set(p: Params) {
    if let Some(v) = p.levels {
        for (a, x) in LEVELS.iter().zip(v) {
            if x.is_finite() {
                a.store(x.clamp(0.0, 1.5).to_bits(), Ordering::Relaxed);
            }
        }
    }
    if let Some(v) = p.on {
        ON.store(v, Ordering::Relaxed);
        if !v {
            lock(&QUEUE).now.clear();
            lock(&SETS).clear();
        }
    }
}

/// Какие треки нужны: первый играет сейчас с места `pos`, второй — следующий.
#[tauri::command]
pub fn parts_want(app: AppHandle, paths: Vec<String>, pos: f64) {
    let mut q = lock(&QUEUE);
    let was = f64::from_bits(POS.load(Ordering::Relaxed));
    // Место приходит раз в несколько секунд: вперёд на столько песня ушла сама, остальное — перемотка.
    let jumped = pos.is_finite() && !(-1.0..10.0).contains(&(pos - was));
    if jumped || q.now.first() != paths.first() {
        q.moved = Some(Instant::now());
    }
    if pos.is_finite() {
        POS.store(pos.max(0.0).to_bits(), Ordering::Relaxed);
    }
    q.now = paths;
    q.now.truncate(KEEP);
    if !q.running && !q.now.is_empty() {
        let (d, c) = (model_dir(&app), cache_dir(&app));
        q.running = std::thread::Builder::new()
            .name("glow-parts".into())
            .spawn(move || {
                if std::panic::catch_unwind(|| worker(d, c)).is_err() {
                    lock(&QUEUE).running = false;
                }
                stems::gpu_yield(Yield::No);
            })
            .is_ok();
    }
    WAKE.notify_all();
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// Дорожки с понятным содержимым: каждая — доля самого трека.
    pub fn fake(path: &str, share: [f32; N]) {
        let a = stems::decode_all(path).unwrap();
        let set = Set::new(a.len() / 2);
        for (r, slot) in set.regions.write().unwrap().iter_mut().enumerate() {
            let mut v = Vec::new();
            for i in 0..FADE + STEP {
                let j = (r * STEP + i) as i64 - FADE as i64;
                for g in share {
                    for c in 0..2 {
                        let x = a.get((j.max(0) as usize) * 2 + c).copied().unwrap_or(0.0);
                        v.push((x * g * HEAD * 32768.0).round() as i16);
                    }
                }
            }
            *slot = Some(Arc::new(v));
        }
        put_set(path, Arc::new(set));
    }

    pub fn set(on: bool, levels: [f32; N + 1]) {
        parts_set(Params {
            on: None,
            levels: Some(levels.to_vec()),
        });
        ON.store(on, Ordering::Relaxed);
    }

    #[test]
    fn network_makes_room() {
        let step = STEP as f64 / RATE as f64;
        assert!(rest_for(0.4, 0.0) > 0.0 && rest_for(0.4, 0.0) < 0.4); // быстрая карта отдыхает даже без запаса
        assert_eq!(rest_for(0.4, 12.0), 0.8);
        assert_eq!(rest_for(step * 0.6, 30.0), 0.0); // медленная не отстаёт от музыки
        assert!(rest_for(step * 0.6, 60.0) > 0.0);
        let q = |ms| Queue {
            now: Vec::new(),
            running: false,
            moved: Instant::now().checked_sub(Duration::from_millis(ms)),
        };
        assert!(unsettled(&q(50)).is_some() && unsettled(&q(2_000)).is_none());
    }

    /// Туда и обратно без потерь: спектр куска, прибавленный к пустой волне, — сам кусок.
    #[test]
    fn fourier_is_exact() {
        let x: Vec<f32> = (0..CHUNK * 2)
            .map(|i| ((i as f32 * 0.031).sin() + (i as f32 * 0.57).sin()) * 0.3)
            .collect();
        let st = Stft::new();
        let mut y = vec![0f32; CHUNK * 2];
        st.add(&st.forward(&x), &mut y);
        // У самых краёв куска не хватает кадров, но берётся только середина.
        for i in EDGE - FADE..EDGE + STEP {
            assert!((x[i] - y[i]).abs() < 2e-3, "{i}: {} {}", x[i], y[i]);
        }
    }

    #[test]
    fn regions_join_and_cache_returns() {
        let n = STEP * 2 + 9_000;
        let set = Set::new(n);
        assert_eq!(set.progress(), (0, 3));
        let wave = |i: usize, c: usize| ((i as f32 * 0.02).sin() * 9000.0) as i16 / (c as i16 + 1);
        for r in 0..3 {
            let v: Vec<i16> = (0..FADE + STEP)
                .flat_map(|i| {
                    let j = (r * STEP + i).saturating_sub(FADE);
                    (0..N * 2).map(move |c| if j < n { wave(j, c) } else { 0 })
                })
                .collect();
            set.regions.write().unwrap()[r] = Some(Arc::new(v));
        }
        let mut a = Vec::new();
        assert!(set.read(0, n, &mut a));
        for i in (0..n).step_by(97) {
            for c in 0..N * 2 {
                let want = wave(i, c) as f32 / (HEAD * 32768.0);
                assert!((a[i * N * 2 + c] - want).abs() < 1e-4, "{i} {c}");
            }
        }
        let dir = std::env::temp_dir().join(format!("glow-parts-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        save_cache(&dir, "нет/файла.mp3", &set).unwrap();
        let b = load_cache(&dir, "нет/файла.mp3").unwrap();
        let mut c = Vec::new();
        assert!(b.frames == n && b.read(0, n, &mut c));
        assert!(a.iter().zip(&c).all(|(x, y)| (x - y).abs() < 1e-4));
        let _ = fs::remove_dir_all(&dir);
    }

    /// Настоящая модель: GLOW_PARTS — папка с весами, GLOW_ONNX — onnxruntime, рядом с весами
    /// chunk.f32 (кусок [канал][кадр]) и want.f32 (ответ PyTorch: ударные, бас, голос).
    /// cargo test --release --lib parts::tests::real_model -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_model() {
        let dir = PathBuf::from(std::env::var("GLOW_PARTS").unwrap());
        let read = |n: &str| -> Vec<f32> {
            fs::read(dir.join(n))
                .unwrap()
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
                .collect()
        };
        let (x, want) = (read("chunk.f32"), read("want.f32"));
        let mut m = Model::load(&dir, false).unwrap();
        let st = Stft::new();
        let t = Instant::now();
        let got = m.run(&st, &x).unwrap();
        println!("кусок {:?}", t.elapsed());
        let err = got.iter().zip(&want).fold(0f32, |m, (a, b)| m.max((a - b).abs()));
        let top = want.iter().fold(0f32, |m, a| m.max(a.abs()));
        println!("расхождение {err}, пик {top}");
        assert!(got.len() == want.len() && err < top * 2e-3);
    }
}
