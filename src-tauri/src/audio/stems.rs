//! Караоке (1.38): голос отдельно от музыки — нейросеть Kim Mel-Band RoFormer.
//!
//! Веса (0,9 ГБ, MIT) скачиваются по кнопке с исходной страницы автора и не переделываются:
//! граф модели (`models/kim-melband.onnx`, строит `scripts/kim-onnx.py`) ссылается прямо на
//! числа внутри скачанного `.ckpt`, полная точность сохраняется. Считает ONNX Runtime:
//! на видеокарте через DirectML, без неё — на процессоре.
//!
//! Трек режется на куски по 8 с внахлёст наполовину. Готовые участки по 4 с сразу доступны
//! потоку декодера (`Stem::read`), поэтому слушать можно, не дожидаясь всего трека: считаем
//! с места воспроизведения. Готовый голос хранится в кэше (FLAC 24 бита).
//! Музыка = трек − голос, поэтому при голосе 100 % звучит ровно исходный трек.
//!
//! Вторая модель, быстрая (2.5.1), — в fast.rs; очередь, участки и кэш у них общие.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, RwLock};
use std::time::{Duration, Instant};

use realfft::num_complex::Complex32;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::AppHandle;

use super::sinc::Sinc;
use super::{decode, emit, fast};

/// Частота модели.
pub const RATE: u32 = 44_100;
/// Кусок модели — 8 с, шаг — половина (как у автора: каждый сэмпл считается дважды).
pub(super) const CHUNK: usize = 352_800;
const STEP: usize = CHUNK / 2;
const NFFT: usize = 2048;
const HOP: usize = 441;
const BINS: usize = NFFT / 2 + 1;
const FRAMES: usize = CHUNK / HOP + 1;
/// Длиннее не делим: нужен весь трек в памяти (30 мин ≈ 0,6 ГБ).
const MAX_SEC: usize = 30 * 60;
/// Столько треков с голосом держим в памяти (текущий, следующий, предыдущий).
const KEEP: usize = 3;

/// Полосы модели: (первая частота, сколько частот) — мел-шкала librosa, 60 полос.
#[rustfmt::skip]
const BANDS: [(usize, usize); 60] = [
    (0, 7), (4, 6), (7, 6), (10, 6), (13, 6), (16, 6), (19, 6), (22, 6), (25, 6), (28, 6),
    (31, 6), (34, 6), (37, 6), (40, 6), (43, 6), (46, 7), (49, 7), (53, 7), (56, 9), (60, 9),
    (65, 9), (69, 10), (74, 10), (79, 11), (84, 13), (90, 13), (97, 13), (103, 15), (110, 16),
    (118, 17), (126, 19), (135, 20), (145, 20), (155, 22), (165, 24), (177, 26), (189, 28),
    (203, 29), (217, 31), (232, 33), (248, 36), (265, 39), (284, 41), (304, 44), (325, 47),
    (348, 50), (372, 54), (398, 57), (426, 61), (455, 66), (487, 71), (521, 76), (558, 80),
    (597, 86), (638, 93), (683, 99), (731, 105), (782, 113), (836, 122), (895, 130),
];

const MODEL_URL: &str =
    "https://huggingface.co/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt";
const MODEL_FILE: &str = "MelBandRoformer.ckpt";
const MODEL_SIZE: u64 = 913_106_900;
const MODEL_SHA: &str = "87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e";
/// Граф модели; номер в имени меняется вместе с графом.
const GRAPH_FILE: &str = "kim-melband-3.onnx";
const GRAPH: &[u8] = include_bytes!("../../models/kim-melband.onnx");

// ---------------- Громкость голоса ----------------

/// Караоке включено: декодер подмешивает голос к кускам.
static ON: AtomicBool = AtomicBool::new(false);
/// Доли музыки и голоса на выходе (биты f32). 1 и 1 — исходный трек.
static MUSIC: AtomicU32 = AtomicU32::new(0x3f80_0000);
static VOICE: AtomicU32 = AtomicU32::new(0x3f80_0000);

pub fn on() -> bool {
    ON.load(Ordering::Relaxed)
}

/// (музыка, голос) — куда плавно идёт громкость.
pub fn levels() -> (f32, f32) {
    if !on() {
        return (1.0, 1.0);
    }
    (
        f32::from_bits(MUSIC.load(Ordering::Relaxed)),
        f32::from_bits(VOICE.load(Ordering::Relaxed)),
    )
}

/// Состояние караоке у одного трека в микшере.
pub struct Fader {
    a: f32,
    b: f32,
    /// 0 — грубое подавление центра, 1 — голос от нейросети.
    w: f32,
    k: f32,
    dw: f32,
    lp: [f32; 5],
    z: [f32; 4],
}

impl Fader {
    pub fn new(rate: u32) -> Fader {
        let (a, b) = levels();
        // Фильтр низких частот 160 Гц: бас и бочка в центре остаются в музыке.
        let w0 = std::f32::consts::TAU * 160.0 / rate.max(1) as f32;
        let al = w0.sin() / 2f32.sqrt();
        let (c, a0) = (w0.cos(), 1.0 + al);
        Fader {
            a,
            b,
            w: -1.0,
            k: (-1.0 / (0.02 * rate.max(1) as f32)).exp(),
            dw: 1.0 / (0.05 * rate.max(1) as f32),
            lp: [
                (1.0 - c) / 2.0 / a0,
                (1.0 - c) / a0,
                (1.0 - c) / 2.0 / a0,
                -2.0 * c / a0,
                (1.0 - al) / a0,
            ],
            z: [0.0; 4],
        }
    }

    /// Обработать кадры `buf`; `voc` — голос тех же кадров, если он уже посчитан.
    pub fn run(&mut self, buf: &mut [f32], voc: Option<&[f32]>) {
        let (ta, tb) = levels();
        if ta == 1.0 && tb == 1.0 && (self.a - 1.0).abs() < 1e-4 && (self.b - 1.0).abs() < 1e-4 {
            // Исходный трек без единого изменённого бита.
            self.a = 1.0;
            self.b = 1.0;
            self.w = -1.0;
            return;
        }
        let goal = if voc.is_some() { 1.0 } else { 0.0 };
        if self.w < 0.0 {
            self.w = goal;
        }
        let [b0, b1, b2, a1, a2] = self.lp;
        for (i, f) in buf.chunks_exact_mut(2).enumerate() {
            self.a = ta + self.k * (self.a - ta);
            self.b = tb + self.k * (self.b - tb);
            self.w += (goal - self.w).clamp(-self.dw, self.dw);
            let mid = (f[0] + f[1]) * 0.5;
            let z = &mut self.z;
            let low = b0 * mid + b1 * z[0] + b2 * z[1] - a1 * z[2] - a2 * z[3];
            *z = [mid, z[0], low, z[2]];
            let rough = (mid - low) * (1.0 - self.w);
            let (vl, vr) = match voc {
                Some(v) => (rough + v[i * 2] * self.w, rough + v[i * 2 + 1] * self.w),
                None => (rough, rough),
            };
            f[0] = (f[0] - vl) * self.a + vl * self.b;
            f[1] = (f[1] - vr) * self.a + vr * self.b;
        }
        if !self.z[3].is_finite() || self.z[3].abs() < 1e-20 {
            self.z = [0.0; 4];
        }
    }
}

// ---------------- Голос трека ----------------

/// Голос трека в 44,1 кГц: участки по 4 с появляются по мере готовности.
pub struct Stem {
    frames: usize,
    regions: RwLock<Vec<Option<Arc<Vec<f32>>>>>,
}

impl Stem {
    fn new(frames: usize) -> Stem {
        Stem {
            frames,
            regions: RwLock::new(vec![None; frames.div_ceil(STEP)]),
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

    /// Кадры [from, from + n) в `out`; за краями трека — тишина. false — участок ещё не готов.
    fn read(&self, from: i64, n: usize, out: &mut Vec<f32>) -> bool {
        out.clear();
        out.resize(n * 2, 0.0);
        let regs = self.regions.read().unwrap();
        let end = (from + n as i64).min(self.frames as i64);
        let mut at = from.max(0);
        while at < end {
            let r = at as usize / STEP;
            let Some(Some(d)) = regs.get(r) else {
                return false;
            };
            let off = at as usize - r * STEP;
            let m = (d.len() / 2 - off).min((end - at) as usize);
            let o = (at - from) as usize;
            out[o * 2..(o + m) * 2].copy_from_slice(&d[off * 2..(off + m) * 2]);
            at += m as i64;
        }
        true
    }

    fn whole(&self) -> Vec<f32> {
        let mut v = Vec::new();
        self.read(0, self.frames, &mut v);
        v
    }
}

/// Быстрая модель вместо точной (2.5.1).
static FAST: AtomicBool = AtomicBool::new(false);
/// Номер выбора модели: сменился — голоса в памяти уже не те.
static PICK: AtomicU32 = AtomicU32::new(0);

/// Готовые и считающиеся сейчас голоса: (путь, голос), свежие в конце.
static STEMS: Mutex<Vec<(String, Arc<Stem>)>> = Mutex::new(Vec::new());

pub(super) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn stem_of(path: &str) -> Option<Arc<Stem>> {
    lock(&STEMS)
        .iter()
        .find(|(p, _)| p == path)
        .map(|(_, s)| s.clone())
}

fn put_stem(path: &str, s: Arc<Stem>) {
    // Играющий и следующий треки не вытесняем подготовкой заранее.
    let now = lock(&QUEUE).now.clone();
    let mut v = lock(&STEMS);
    v.retain(|(p, _)| p != path);
    v.push((path.to_string(), s));
    while v.len() > KEEP {
        let i = v.iter().position(|(p, _)| !now.contains(p)).unwrap_or(0);
        v.remove(i);
    }
}

/// Чтение голоса потоком декодера: кадры трека в его родной частоте.
pub struct Reader {
    path: String,
    rate: u32,
    pick: u32,
    stem: Option<Arc<Stem>>,
    sinc: Option<Sinc>,
    tmp: Vec<f32>,
}

impl Reader {
    pub fn new(path: &str, rate: u32) -> Reader {
        Reader {
            path: path.to_string(),
            rate,
            pick: 0,
            stem: None,
            sinc: None,
            tmp: Vec::new(),
        }
    }

    /// Голос для `n` кадров трека, начиная с `at`; None — караоке выключено или ещё не готово.
    pub fn block(&mut self, at: u64, n: usize) -> Option<Vec<f32>> {
        if !on() {
            self.stem = None;
            return None;
        }
        let pick = PICK.load(Ordering::Relaxed);
        if self.stem.is_none() || self.pick != pick {
            self.pick = pick;
            self.stem = stem_of(&self.path);
        }
        let stem = self.stem.as_ref()?;
        if self.rate == RATE {
            let mut out = Vec::new();
            return stem.read(at as i64, n, &mut out).then_some(out);
        }
        let rate = self.rate;
        let s = self.sinc.get_or_insert_with(|| Sinc::new(RATE, rate, 16));
        let k = RATE as f64 / rate.max(1) as f64;
        let first = (at as f64 * k).floor() as i64 - s.half() as i64;
        let len = (n as f64 * k).ceil() as usize + s.half() * 2 + 2;
        if !stem.read(first, len, &mut self.tmp) {
            return None;
        }
        let mut out = Vec::with_capacity(n * 2);
        for i in 0..n {
            out.extend(s.at(&self.tmp, (at + i as u64) as f64 * k - first as f64));
        }
        Some(out)
    }
}

// ---------------- Преобразование Фурье ----------------

struct Stft {
    fwd: Arc<dyn RealToComplex<f32>>,
    inv: Arc<dyn ComplexToReal<f32>>,
    win: Vec<f32>,
    /// Сумма квадратов окон в каждой точке (для обратного преобразования).
    norm: Vec<f32>,
}

impl Stft {
    fn new() -> Stft {
        let mut p = RealFftPlanner::<f32>::new();
        let win: Vec<f32> = (0..NFFT)
            .map(|i| {
                (0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / NFFT as f64).cos()) as f32
            })
            .collect();
        let mut norm = vec![0f32; CHUNK + NFFT];
        for t in 0..FRAMES {
            for (n, w) in norm[t * HOP..].iter_mut().zip(&win) {
                *n += w * w;
            }
        }
        Stft {
            fwd: p.plan_fft_forward(NFFT),
            inv: p.plan_fft_inverse(NFFT),
            win,
            norm,
        }
    }

    /// Стерео-кусок → [кадр][частота][канал][re, im].
    fn forward(&self, st: &[f32]) -> Vec<f32> {
        let mut spec = vec![0f32; FRAMES * BINS * 4];
        let half = NFFT / 2;
        let mut buf = vec![0f32; NFFT];
        let mut out = self.fwd.make_output_vec();
        for c in 0..2 {
            for t in 0..FRAMES {
                for (i, b) in buf.iter_mut().enumerate() {
                    // Края отражаются, как в torch.stft(center=True).
                    let mut j = (t * HOP + i) as i64 - half as i64;
                    if j < 0 {
                        j = -j;
                    }
                    if j >= CHUNK as i64 {
                        j = 2 * (CHUNK as i64 - 1) - j;
                    }
                    *b = st[j as usize * 2 + c] * self.win[i];
                }
                let _ = self.fwd.process(&mut buf, &mut out);
                for (f, v) in out.iter().enumerate() {
                    let k = (t * BINS + f) * 4 + c * 2;
                    spec[k] = v.re;
                    spec[k + 1] = v.im;
                }
            }
        }
        spec
    }

    /// Маска модели × спектр → стерео-кусок голоса.
    fn masked(&self, spec: &[f32], mask: &[f32]) -> Vec<f32> {
        let mut cnt = [0f32; BINS];
        for (s, n) in BANDS {
            cnt[s..s + n].iter_mut().for_each(|c| *c += 1.0);
        }
        let per: usize = BANDS.iter().map(|b| b.1 * 4).sum();
        let mut out = vec![0f32; CHUNK * 2];
        let mut acc = vec![0f32; CHUNK + NFFT];
        let mut freq = self.inv.make_input_vec();
        let mut time = self.inv.make_output_vec();
        for c in 0..2 {
            acc.iter_mut().for_each(|v| *v = 0.0);
            for t in 0..FRAMES {
                freq.iter_mut().for_each(|v| *v = Complex32::default());
                let row = &mask[t * per..(t + 1) * per];
                let mut at = 0;
                for (s, n) in BANDS {
                    for f in 0..n {
                        let k = at + f * 4 + c * 2;
                        freq[s + f] += Complex32::new(row[k], row[k + 1]);
                    }
                    at += n * 4;
                }
                for (f, v) in freq.iter_mut().enumerate() {
                    let k = (t * BINS + f) * 4 + c * 2;
                    *v = *v * Complex32::new(spec[k], spec[k + 1]) / cnt[f];
                }
                freq[0] = Complex32::default();
                freq[BINS - 1].im = 0.0;
                let _ = self.inv.process(&mut freq, &mut time);
                for (a, (x, w)) in acc[t * HOP..].iter_mut().zip(time.iter().zip(&self.win)) {
                    *a += x * w / NFFT as f32;
                }
            }
            for i in 0..CHUNK {
                let j = i + NFFT / 2;
                out[i * 2 + c] = acc[j] / self.norm[j].max(1e-8);
            }
        }
        out
    }
}

/// Кусок номер `c` (с кадра (c − 1)·STEP) из трека; за краями — отражение.
fn cut(audio: &[f32], c: usize) -> Vec<f32> {
    let n = (audio.len() / 2) as i64;
    let start = (c as i64 - 1) * STEP as i64;
    let mut v = Vec::with_capacity(CHUNK * 2);
    for i in 0..CHUNK as i64 {
        let mut j = start + i;
        if j < 0 {
            j = -j;
        }
        if j >= n {
            j = 2 * (n - 1) - j;
        }
        if (0..n).contains(&j) {
            v.extend_from_slice(&audio[j as usize * 2..j as usize * 2 + 2]);
        } else {
            v.extend([0.0, 0.0]);
        }
    }
    v
}

/// Вес сэмпла куска: к краям (10 %) спадает.
fn weight(i: usize) -> f32 {
    let f = CHUNK / 10;
    let d = i.min(CHUNK - 1 - i);
    if d < f {
        (d as f32 + 0.5) / f as f32
    } else {
        1.0
    }
}

/// Участок `r` из двух соседних кусков: вторая половина куска r и первая — куска r + 1.
fn join(a: &[f32], b: &[f32], frames: usize, weight: fn(usize) -> f32) -> Vec<f32> {
    let mut v = Vec::with_capacity(frames * 2);
    for i in 0..frames {
        let (wa, wb) = (weight(STEP + i), weight(i));
        for c in 0..2 {
            v.push((a[(STEP + i) * 2 + c] * wa + b[i * 2 + c] * wb) / (wa + wb));
        }
    }
    v
}

// ---------------- Модель ----------------

/// Преобразования обеих моделей: таблицы лёгкие, строим сразу.
struct Ffts {
    kim: Stft,
    fast: fast::Stft,
}

impl Ffts {
    fn new() -> Ffts {
        Ffts { kim: Stft::new(), fast: fast::Stft::new() }
    }
}

struct Model {
    session: ort::session::Session,
    gpu: bool,
    fast: bool,
}

/// Библиотека ONNX Runtime лежит рядом с Glow (папка `onnx`); `GLOW_ONNX` — свой путь.
pub(super) fn runtime_lib() -> Option<PathBuf> {
    let name = if cfg!(windows) {
        "onnxruntime.dll"
    } else {
        "libonnxruntime.so"
    };
    if let Ok(p) = std::env::var("GLOW_ONNX") {
        let p = PathBuf::from(p);
        return Some(if p.is_dir() { p.join(name) } else { p });
    }
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    [dir.join("onnx").join(name), dir.join(name)]
        .into_iter()
        .find(|p| p.is_file())
}

/// DirectML.dll из нашей папки грузим первой: в System32 лежит старая, и ядро взяло бы её.
/// Само ядро — тоже заранее: так оно находит рядом библиотеки Visual C++, если их нет в Windows.
#[cfg(windows)]
fn preload(lib: &Path) {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::LibraryLoader::{LoadLibraryExW, LOAD_WITH_ALTERED_SEARCH_PATH};
    for p in [lib.with_file_name("DirectML.dll"), lib.to_path_buf()] {
        if p.is_file() {
            unsafe {
                let _ = LoadLibraryExW(
                    &HSTRING::from(p.as_os_str()),
                    HANDLE::default(),
                    LOAD_WITH_ALTERED_SEARCH_PATH,
                );
            }
        }
    }
}

pub(crate) fn env() -> Result<&'static ort::environment::Environment, String> {
    static ENV: OnceLock<Result<ort::environment::Environment, String>> = OnceLock::new();
    ENV.get_or_init(|| {
        let lib = runtime_lib().ok_or("в этой сборке Glow нет ONNX Runtime (папка onnx)")?;
        #[cfg(windows)]
        preload(&lib);
        ort::init_from(&lib)
            .map_err(|e| e.to_string())?
            .with_name("glow")
            .build()
            .map_err(|e| e.to_string())
    })
    .as_ref()
    .map_err(|e| e.clone())
}

/// Сбои видеокарты (1.38.2). После первого пробуем сразу ещё раз, потом — с паузами: видеопамять
/// могла занимать игра. Причину видно в настройках.
#[derive(Default)]
pub(super) struct Gpu {
    fails: u32,
    err: String,
    until: Option<Instant>,
    /// Удачных кусков подряд после сбоя.
    good: u32,
}

pub(super) static GPU: Mutex<Gpu> = Mutex::new(Gpu {
    fails: 0,
    err: String::new(),
    until: None,
    good: 0,
});

impl Gpu {
    pub(super) fn failed(&mut self, e: &str) {
        eprintln!("glow karaoke gpu: {e}");
        self.fails += 1;
        self.good = 0;
        self.err = e.to_string();
        let wait = match self.fails {
            1 => 0,
            2 => 3 * 60,
            _ => 15 * 60,
        };
        self.until = Some(Instant::now() + Duration::from_secs(wait));
    }

    /// Кусок посчитан. Сбои забываем не сразу: иначе карта, которая падает через раз, перезагружала
    /// бы модель без конца и до паузы дело не доходило (1.39.2).
    pub(super) fn worked(&mut self) {
        self.good += 1;
        if self.fails > 0 && self.good >= 8 {
            *self = Gpu::default();
        }
    }

    /// Пора вернуться на видеокарту: сбой был, пауза прошла.
    pub(super) fn retry(&self) -> bool {
        self.fails > 0 && self.ready()
    }

    /// Можно считать на видеокарте: сбоев не было или пауза прошла.
    pub(super) fn ready(&self) -> bool {
        self.until.map_or(true, |t| Instant::now() >= t)
    }

    /// Причина, если сейчас из-за неё считает процессор.
    pub(super) fn trouble(&self) -> Option<String> {
        (!self.ready()).then(|| gpu_reason(&self.err))
    }
}

/// Понятная причина и текст ошибки для разбора.
fn gpu_reason(e: &str) -> String {
    let up = e.to_uppercase();
    let has = |v: &[&str]| v.iter().any(|x| up.contains(x));
    let why = if has(&["8007000E", "OUTOFMEMORY", "NOT ENOUGH MEMORY", "887A0026"]) {
        "не хватило видеопамяти"
    } else if has(&["887A0005", "887A0006", "887A0007", "887A0020"]) {
        "драйвер видеокарты перезапустился"
    } else if has(&["NO DEVICES", "887A0004", "887A0002"]) {
        "нет видеокарты с DirectX 12"
    } else {
        "ошибка DirectML"
    };
    // Самое важное ORT пишет в конце, путь к исходнику — в начале.
    let flat = e.split_whitespace().collect::<Vec<_>>().join(" ");
    let skip = flat.chars().count().saturating_sub(180);
    let tail: String = flat.chars().skip(skip).collect();
    format!("{why} ({}{tail})", if skip > 0 { "…" } else { "" })
}

/// `gpu`: Some(true) — самая быстрая видеокарта, Some(false) — основная, None — процессор.
pub(super) fn build(graph: &Path, gpu: Option<bool>) -> Result<ort::session::Session, String> {
    let e = |e: ort::Error<ort::session::builder::SessionBuilder>| e.to_string();
    // У быстрой модели караоке размер пачки свободный: с точными размерами DirectML готовит всё заранее.
    let mut b = ort::session::Session::builder(env()?)
        .map_err(|e| e.to_string())?
        .with_dimension_override("batch_size", 1)
        .map_err(e)?;
    if let Some(best) = gpu {
        use ort::ep::directml::{DirectML, PerformancePreference};
        let dml = DirectML::default();
        let dml = if best {
            dml.with_performance_preference(PerformancePreference::HighPerformance)
        } else {
            dml.with_device_id(0)
        };
        // Требования DirectML: без шаблонов памяти, по одному узлу за раз. Склейка графа в один
        // расчёт выключена: с ней все промежуточные данные лежат в видеопамяти сразу, и 8 ГБ мало.
        b = b
            .with_memory_pattern(false)
            .map_err(e)?
            .with_parallel_execution(false)
            .map_err(e)?
            .with_config_entry("ep.dml.disable_graph_fusion", "1")
            .map_err(e)?
            // Считает карта: процессору незачем крутиться в ожидании.
            .with_intra_threads(2)
            .map_err(e)?
            .with_intra_op_spinning(false)
            .map_err(e)?
            .with_execution_providers([dml.build().error_on_failure()])
            .map_err(e)?;
    } else {
        // Половина потоков: музыка, окно и видео не дёргаются.
        let n = std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).max(2));
        b = b
            .with_intra_threads(n)
            .map_err(e)?
            .with_intra_op_spinning(false)
            .map_err(e)?
            // Веса читаются прямо из файла, без второй копии в памяти (−0,9 ГБ, скорость та же).
            .with_prepacking(false)
            .map_err(e)?
            .with_memory_pattern(false)
            .map_err(e)?
            .with_execution_providers([ort::ep::CPU::default()
                .with_arena_allocator(false)
                .build()])
            .map_err(e)?;
    }
    b.commit_from_file(graph).map_err(|e| e.to_string())
}

impl Model {
    fn load(dir: &Path, want_gpu: bool, fast: bool) -> Result<Model, String> {
        let graph = dir.join(if fast { fast::PACK.file } else { GRAPH_FILE });
        if !fast && fs::metadata(&graph).map_or(true, |m| m.len() != GRAPH.len() as u64) {
            fs::write(&graph, GRAPH).map_err(|e| e.to_string())?;
            for old in ["kim-melband-1.onnx", "kim-melband-2.onnx"] {
                let _ = fs::remove_file(dir.join(old));
            }
        }
        while want_gpu && cfg!(windows) && lock(&GPU).ready() {
            // Выбор самой быстрой карты есть не во всякой Windows — тогда берём основную.
            let r = build(&graph, Some(true))
                .or_else(|a| build(&graph, Some(false)).map_err(|b| format!("{a}; {b}")));
            match r {
                Ok(session) => return Ok(Model { session, gpu: true, fast }),
                Err(e) => lock(&GPU).failed(&e),
            }
        }
        build(&graph, None).map(|session| Model {
            session,
            gpu: false,
            fast,
        })
    }

    /// Голос одного куска (CHUNK кадров стерео).
    fn voice(&mut self, stft: &Ffts, chunk: &[f32]) -> Result<Vec<f32>, String> {
        if !self.fast {
            let spec = stft.kim.forward(chunk);
            let mask = self.mask(spec.clone())?;
            return Ok(stft.kim.masked(&spec, &mask));
        }
        let spec = stft.fast.forward(chunk);
        let x = ort::value::Tensor::from_array((fast::SHAPE, stft.fast.input(&spec)))
            .map_err(|e| e.to_string())?;
        let out = self
            .session
            .run(ort::inputs!["input" => x])
            .map_err(|e| e.to_string())?;
        let (_, music) = out["output"]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        if music.iter().any(|v| !v.is_finite()) {
            return Err("модель вернула не числа".into());
        }
        Ok(stft.fast.voice(&spec, music))
    }

    fn mask(&mut self, spec: Vec<f32>) -> Result<Vec<f32>, String> {
        let x = ort::value::Tensor::from_array(([FRAMES, BINS, 2, 2], spec))
            .map_err(|e| e.to_string())?;
        let out = self
            .session
            .run(ort::inputs!["spec" => x])
            .map_err(|e| e.to_string())?;
        let (_, m) = out["mask"]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        if m.iter().any(|v| !v.is_finite()) {
            return Err("модель вернула не числа".into());
        }
        Ok(m.to_vec())
    }
}

// ---------------- Очередь и рабочий поток ----------------

#[derive(Default)]
struct Queue {
    /// Первый — играющий трек, дальше — следующие и отложенные «подготовить заранее».
    now: Vec<String>,
    later: Vec<String>,
    running: bool,
}

static QUEUE: Mutex<Queue> = Mutex::new(Queue {
    now: Vec::new(),
    later: Vec::new(),
    running: false,
});
static WAKE: Condvar = Condvar::new();
/// Место воспроизведения первого трека, с (биты f64).
static POS: AtomicU64 = AtomicU64::new(0);
/// 0 — авто (видеокарта, если есть), 1 — только процессор.
pub(super) static CPU_ONLY: AtomicBool = AtomicBool::new(false);
/// «Попробовать снова»: пересоздать модель на видеокарте.
static RETRY: AtomicBool = AtomicBool::new(false);
/// Предел кэша, МБ.
pub(super) static CACHE_MB: AtomicU32 = AtomicU32::new(5 * 1024);

fn model_dir(app: &AppHandle) -> PathBuf {
    let d = crate::data_dir(app).join("models").join("karaoke");
    let _ = fs::create_dir_all(&d);
    d
}

fn pack(fast: bool) -> &'static Pack {
    if fast { &fast::PACK } else { &KIM }
}

fn have_model(dir: &Path, fast: bool) -> bool {
    let m = pack(fast);
    fs::metadata(dir.join(m.file)).map_or(false, |f| f.len() == m.size)
}

struct Job {
    path: String,
    fast: bool,
    audio: Vec<f32>,
    stem: Arc<Stem>,
    /// Последние посчитанные куски: сосед участка обычно уже здесь.
    chunks: Vec<(usize, Vec<f32>)>,
    /// Начатый участок: доводим до конца, даже если песня уже ушла дальше.
    target: Option<usize>,
}

pub(super) fn decode_all(path: &str) -> Result<Vec<f32>, String> {
    decode_while(path, || true).map(|v| v.unwrap_or_default())
}

/// То же, но бросает на полпути, когда трек стал не нужен: None.
pub(super) fn decode_while(path: &str, live: impl Fn() -> bool) -> Result<Option<Vec<f32>>, String> {
    let mut src = decode::open(Path::new(path))?;
    let sr = src.rate().max(1);
    let mut v = Vec::new();
    while let Some(b) = src.next_block()? {
        if !live() {
            return Ok(None);
        }
        v.extend(decode::to_stereo(&b, src.channels()));
        if v.len() / 2 > sr as usize * MAX_SEC {
            return Err("трек длиннее 30 минут — на голос и инструменты он не делится".into());
        }
    }
    if v.len() < 4 {
        return Err("пустой трек".into());
    }
    Ok(Some(Sinc::convert(v, sr, RATE)))
}

/// Следующий участок: от места воспроизведения вперёд, потом — пропущенное в начале.
fn next_region(stem: &Stem, from: usize) -> Option<usize> {
    let r = stem.regions.read().unwrap();
    let n = r.len();
    let from = from.min(n.saturating_sub(1));
    (from..n).chain(0..from).find(|&i| r[i].is_none())
}

/// Участок для играющей песни (1.39.2): первый, который успеет до того, как его доиграют.
/// `pos` — место, с; `pace` — секунд на кусок (0 — ещё не знаем); `have` — посчитан ли кусок.
/// Раньше брали участок под местом воспроизведения. Если кусок считался дольше 4 секунд, песня
/// уходила вперёд, начатое бросалось, и готовых участков не было вовсе: «0%» до конца песни.
fn useful_region(stem: &Stem, pos: f64, pace: f64, have: impl Fn(usize) -> bool) -> Option<usize> {
    let step = STEP as f64 / RATE as f64;
    let from = (pos / step) as usize;
    let r = stem.regions.read().unwrap();
    (from..r.len())
        .filter(|&i| r[i].is_none())
        .find(|&i| {
            let need = [i, i + 1].into_iter().filter(|c| !have(*c)).count();
            (i + 1) as f64 * step - pos > pace * need as f64
        })
}

fn tell(path: &str, stem: &Stem, gpu: bool, speed: f64, part: bool) {
    let (done, total) = stem.progress();
    emit(
        "karaoke-progress",
        json!({ "path": path, "done": done, "total": total, "gpu": gpu, "speed": speed, "part": part }),
    );
}

fn fail(path: &str, e: &str) {
    eprintln!("glow karaoke: {path}: {e}");
    let mut q = lock(&QUEUE);
    q.now.retain(|p| p != path);
    q.later.retain(|p| p != path);
    drop(q);
    emit("karaoke-progress", json!({ "path": path, "error": e }));
}

fn pick() -> Option<(String, bool)> {
    let q = lock(&QUEUE);
    let ready = |p: &String| stem_of(p).map_or(false, |s| s.done());
    q.now
        .iter()
        .enumerate()
        .find(|(_, p)| !ready(p))
        .map(|(i, p)| (p.clone(), i == 0))
        .or_else(|| q.later.first().map(|p| (p.clone(), false)))
}

/// Очередь к видеокарте: пока нейросеть считает, наш процесс уступает (1.40.2). Окно Glow рисует
/// отдельный процесс WebView2, его кадры проходят первыми и не ждут модель. Видео через libmpv
/// живёт в нашем процессе, поэтому без работы приоритет сразу обычный.
/// 2.2.3: когда голоса впереди хватает или считается следующая песня, уступаем полностью. Иначе видеокарта занята
/// нейросетью на 100 %, и всё окно идёт рывками.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Yield {
    No = 2,
    Some = 1,
    Full = 0,
}

#[cfg(windows)]
pub(super) fn gpu_yield(way: Yield) {
    use windows::core::{s, w};
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    use windows::Win32::System::Threading::GetCurrentProcess;
    static NOW: AtomicU32 = AtomicU32::new(Yield::No as u32);
    if NOW.swap(way as u32, Ordering::Relaxed) == way as u32 {
        return;
    }
    // D3DKMT_SCHEDULINGPRIORITYCLASS: 0 — IDLE, 1 — BELOW_NORMAL, 2 — NORMAL.
    type SetClass = unsafe extern "system" fn(HANDLE, i32) -> i32;
    unsafe {
        let Ok(m) = LoadLibraryW(w!("gdi32.dll")) else { return };
        if let Some(f) = GetProcAddress(m, s!("D3DKMTSetProcessSchedulingPriorityClass")) {
            let f: SetClass = std::mem::transmute(f);
            let st = f(GetCurrentProcess(), way as i32);
            if st < 0 {
                eprintln!("glow karaoke: gpu priority {st:#x}");
            }
        }
    }
}
#[cfg(not(windows))]
pub(super) fn gpu_yield(_way: Yield) {}

/// Сколько секунд голоса готово подряд после места воспроизведения.
fn ready_ahead(stem: &Stem, pos: f64) -> f64 {
    let step = STEP as f64 / RATE as f64;
    let r = stem.regions.read().unwrap();
    let from = (pos / step) as usize;
    let n = r.iter().skip(from).take_while(|x| x.is_some()).count();
    if from + n >= r.len() {
        return f64::INFINITY; // до конца трека всё есть
    }
    ((from + n) as f64 * step - pos).max(0.0)
}

/// Передышка видеокарты после куска, с. Пока запас маленький — считаем без остановки; дальше карта отдыхает
/// вдвое дольше, чем работала: в эти промежутки окно успевает рисовать. Медленная отдыхает, только накопив
/// 40 с запаса.
fn rest_for(secs: f64, ahead: f64) -> f64 {
    let step = STEP as f64 / RATE as f64;
    if ahead < 24.0 {
        0.0
    } else if secs * 3.0 <= step * 0.7 {
        secs * 2.0
    } else if secs * 2.0 <= step * 0.7 || ahead > 40.0 {
        secs.min(4.0)
    } else {
        0.0
    }
}

/// Насколько уступать: `ahead` — запас голоса играющей песни, с; None — считается не она.
pub(super) fn yield_for(gpu: bool, ahead: Option<f64>) -> Yield {
    match ahead {
        _ if !gpu => Yield::No,
        Some(a) if a < 12.0 => Yield::Some,
        _ => Yield::Full,
    }
}

/// Поток нейросети уступает процессор звуку и окну (2.3.1).
#[cfg(windows)]
pub(super) fn calm_thread() {
    use windows::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL};
    unsafe {
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
}

#[cfg(not(windows))]
pub(super) fn calm_thread() {}

fn worker(dir: PathBuf, cache: PathBuf) {
    calm_thread();
    worker_loop(dir, cache);
    gpu_yield(Yield::No);
}

fn worker_loop(dir: PathBuf, cache: PathBuf) {
    let stft = Ffts::new();
    let mut model: Option<Model> = None;
    let mut job: Option<Job> = None;
    let mut idle = Instant::now();
    // Секунд на кусок. Первый кусок после загрузки модели не в счёт: карта готовит шейдеры.
    let (mut pace, mut warm) = (0f64, false);
    loop {
        let Some((path, current)) = pick() else {
            job = None;
            gpu_yield(Yield::No);
            let q = lock(&QUEUE);
            let (mut q, _) = WAKE
                .wait_timeout(q, Duration::from_secs(5))
                .unwrap_or_else(|e| e.into_inner());
            // Минуту без дела — отдаём память (модель занимает около гигабайта) и выходим.
            if q.now.is_empty() && q.later.is_empty() && idle.elapsed() > Duration::from_secs(60) {
                q.running = false;
                return;
            }
            if model.is_some() && idle.elapsed() > Duration::from_secs(60) {
                drop(q);
                model = None;
            }
            continue;
        };
        idle = Instant::now();
        // Модель выбрали другую: начатое прежней бросаем.
        let fast = FAST.load(Ordering::Relaxed);
        if model.as_ref().map_or(false, |m| m.fast != fast) {
            model = None;
        }
        if job.as_ref().map_or(true, |j| j.path != path || j.fast != fast) {
            job = None;
            let finish = |p: &str| lock(&QUEUE).later.retain(|x| x != p);
            if let Some(s) = stem_of(&path).filter(|s| s.done()) {
                tell(&path, &s, false, 0.0, false);
                finish(&path);
                continue;
            }
            if let Some(s) = load_voice(&cache, &path, fast) {
                // Из «заранее» в памяти держать незачем: файл уже в кэше.
                if lock(&QUEUE).now.contains(&path) {
                    put_stem(&path, Arc::new(s));
                } else {
                    tell(&path, &s, false, 0.0, false);
                }
                if let Some(s) = stem_of(&path) {
                    tell(&path, &s, false, 0.0, false);
                }
                finish(&path);
                continue;
            }
            if !have_model(&dir, fast) {
                fail(&path, "no-model");
                continue;
            }
            match decode_all(&path) {
                Ok(audio) => {
                    let n = audio.len() / 2;
                    // Трек уже начинали: считаем только недостающие участки.
                    let stem = stem_of(&path)
                        .filter(|s| s.frames == n)
                        .unwrap_or_else(|| Arc::new(Stem::new(n)));
                    put_stem(&path, stem.clone());
                    job = Some(Job {
                        path,
                        fast,
                        audio,
                        stem,
                        chunks: Vec::new(),
                        target: None,
                    });
                }
                Err(e) => fail(&path, &e),
            }
            continue;
        }
        if model.is_none() {
            emit(
                "karaoke-progress",
                json!({ "path": path, "loading": true }),
            );
            (pace, warm) = (0.0, false);
            match Model::load(&dir, !CPU_ONLY.load(Ordering::Relaxed), fast) {
                Ok(m) => model = Some(m),
                Err(e) => {
                    job = None;
                    fail(&path, &e);
                    continue;
                }
            }
        }
        let (Some(j), Some(m)) = (job.as_mut(), model.as_mut()) else {
            job = None;
            continue;
        };
        let cpu = CPU_ONLY.load(Ordering::Relaxed);
        // Выбрали процессор — или пауза после сбоя прошла, и видеокарту пора пробовать снова.
        if (m.gpu && cpu) || (!m.gpu && !cpu && RETRY.swap(false, Ordering::Relaxed)) || {
            let g = lock(&GPU);
            !m.gpu && !cpu && g.fails > 0 && g.ready()
        } {
            model = None;
            continue;
        }
        let r = match j.target {
            Some(r) => r,
            None => {
                let pos = if current {
                    f64::from_bits(POS.load(Ordering::Relaxed))
                } else {
                    0.0
                };
                let have = |c: usize| j.chunks.iter().any(|x| x.0 == c);
                let ahead = current
                    .then(|| useful_region(&j.stem, pos, pace, have))
                    .flatten();
                let from = (pos * RATE as f64) as usize / STEP;
                let Some(r) = ahead.or_else(|| next_region(&j.stem, from)) else {
                    job = None;
                    continue;
                };
                j.target = Some(r);
                r
            }
        };
        let t0 = Instant::now();
        let Some(c) = [r, r + 1]
            .into_iter()
            .find(|c| !j.chunks.iter().any(|x| x.0 == *c))
        else {
            let get = |c: usize| &j.chunks.iter().find(|x| x.0 == c).unwrap().1;
            let len = STEP.min(j.stem.frames - r * STEP);
            let d = join(get(r), get(r + 1), len, if fast { fast::weight } else { weight });
            j.stem.regions.write().unwrap()[r] = Some(Arc::new(d));
            j.target = None;
            if j.stem.done() {
                lock(&QUEUE).later.retain(|p| *p != j.path);
                // Поток Яндекс Музыки на диск не сохраняем, голос из него — тоже.
                if !crate::yandex::is_ym(&j.path) {
                    if let Err(e) = save_cache(&cache, &j.path, &j.stem, fast) {
                        eprintln!("glow karaoke cache: {e}");
                    }
                }
                tell(&j.path, &j.stem, m.gpu, 0.0, false);
                job = None;
            } else {
                let speed = STEP as f64 / RATE as f64 / pace.max(1e-3);
                tell(&j.path, &j.stem, m.gpu, if pace > 0.0 { speed } else { 0.0 }, false);
            }
            continue;
        };
        let chunk = cut(&j.audio, c);
        gpu_yield(yield_for(
            m.gpu,
            current.then(|| ready_ahead(&j.stem, f64::from_bits(POS.load(Ordering::Relaxed)))),
        ));
        match m.voice(&stft, &chunk) {
            Ok(v) => {
                while j.chunks.len() > 2 {
                    j.chunks.remove(0);
                }
                j.chunks.push((c, v));
                if m.gpu {
                    lock(&GPU).worked();
                }
                let secs = t0.elapsed().as_secs_f64().max(1e-3);
                eprintln!("glow karaoke: chunk {c}, {secs:.2} s, gpu {}", m.gpu);
                if warm {
                    pace = if pace > 0.0 { (pace + secs) / 2.0 } else { secs };
                }
                warm = true;
                // Во сколько раз быстрее музыки: кусок двигает готовое на STEP.
                let speed = if pace > 0.0 { STEP as f64 / RATE as f64 / pace } else { 0.0 };
                tell(&j.path, &j.stem, m.gpu, speed, true);
                if m.gpu && warm && pace > 0.0 {
                    // Спим на очереди: перемотка или другой трек разбудят сразу.
                    let ahead = if current {
                        ready_ahead(&j.stem, f64::from_bits(POS.load(Ordering::Relaxed)))
                    } else {
                        f64::INFINITY
                    };
                    let rest = rest_for(secs, ahead);
                    if rest > 0.0 {
                        let q = lock(&QUEUE);
                        drop(WAKE.wait_timeout(q, Duration::from_secs_f64(rest)));
                    }
                }
            }
            Err(e) if m.gpu => {
                // Готовые куски остаются: после перезагрузки модели продолжим с того же места.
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

/// Голос в файле тише вдвое: пики выше 0 дБ не срезаются.
const HEAD: f32 = 0.5;

fn cache_name(path: &str, fast: bool) -> String {
    let (mtime, size) = super::wave::file_stamp(path);
    let kind = if fast { "hq5" } else { "1" };
    format!(
        "{:x}.flac",
        md5::compute(format!("{kind}|{path}|{mtime}|{size}"))
    )
}

/// Готовый голос с диска. Быстрой модели годится и точный: он чище, и считать не надо.
fn load_voice(dir: &Path, path: &str, fast: bool) -> Option<Stem> {
    load_cache(dir, path, false).or_else(|| fast.then(|| load_cache(dir, path, true)).flatten())
}

fn load_cache(dir: &Path, path: &str, fast: bool) -> Option<Stem> {
    let p = dir.join(cache_name(path, fast));
    if !p.is_file() {
        return None;
    }
    let read = || -> Result<Vec<f32>, String> {
        let mut src = decode::open(&p)?;
        let mut v = Vec::new();
        while let Some(b) = src.next_block()? {
            v.extend(b.iter().map(|x| x / HEAD));
        }
        Ok(v)
    };
    match read() {
        Ok(v) if v.len() > 1 => {
            // Свежесть файла — для очистки старого.
            if let Ok(f) = fs::File::options().append(true).open(&p) {
                let _ = f.set_modified(std::time::SystemTime::now());
            }
            let s = Stem::new(v.len() / 2);
            for (r, d) in s
                .regions
                .write()
                .unwrap()
                .iter_mut()
                .zip(v.chunks(STEP * 2))
            {
                *r = Some(Arc::new(d.to_vec()));
            }
            Some(s)
        }
        _ => {
            let _ = fs::remove_file(&p);
            None
        }
    }
}

fn save_cache(dir: &Path, path: &str, s: &Stem, fast: bool) -> Result<(), String> {
    use flacenc::component::BitRepr;
    use flacenc::error::Verify;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let q: Vec<i32> = s
        .whole()
        .iter()
        .map(|x| (x * HEAD * 8_388_608.0).round().clamp(-8_388_608.0, 8_388_607.0) as i32)
        .collect();
    let cfg = flacenc::config::Encoder::default()
        .into_verified()
        .map_err(|_| "flac".to_string())?;
    let src = flacenc::source::MemSource::from_samples(&q, 2, 24, RATE as usize);
    let stream = flacenc::encode_with_fixed_block_size(&cfg, src, cfg.block_size)
        .map_err(|e| format!("{e:?}"))?;
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).map_err(|e| format!("{e:?}"))?;
    let p = dir.join(cache_name(path, fast));
    let part = p.with_extension("part");
    fs::write(&part, sink.as_slice()).map_err(|e| e.to_string())?;
    fs::rename(&part, &p).map_err(|e| e.to_string())?;
    prune(dir, CACHE_MB.load(Ordering::Relaxed) as u64 * 1_048_576);
    Ok(())
}

/// Файлы кэша: (когда слушали, размер, путь).
pub(super) fn cached(dir: &Path) -> Vec<(std::time::SystemTime, u64, PathBuf)> {
    fs::read_dir(dir)
        .map(|it| {
            it.flatten()
                .filter(|e| e.path().extension().map_or(false, |x| x == "flac"))
                .filter_map(|e| {
                    let m = e.metadata().ok()?;
                    Some((m.modified().ok()?, m.len(), e.path()))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Кэш больше предела — удаляем то, что дольше всего не слушали.
pub(super) fn prune(dir: &Path, limit: u64) {
    let mut v = cached(dir);
    v.sort();
    let mut sum: u64 = v.iter().map(|x| x.1).sum();
    for (_, size, p) in v {
        if sum <= limit {
            break;
        }
        if fs::remove_file(p).is_ok() {
            sum -= size;
        }
    }
}

// ---------------- Команды ----------------

fn cache_dir(app: &AppHandle) -> PathBuf {
    crate::data_dir(app).join("karaoke")
}

#[derive(Serialize)]
struct ModelState {
    /// Модель скачана.
    have: bool,
    mb: u32,
    /// Скачано раньше, байт (докачка).
    part: u64,
}

#[derive(Serialize)]
pub struct Status {
    /// Точная и быстрая модели.
    kim: ModelState,
    fast: ModelState,
    downloading: bool,
    /// В сборке есть ONNX Runtime.
    runtime: bool,
    /// Почему вместо видеокарты считает процессор.
    gpu_err: Option<String>,
    cache_mb: u64,
    cached: usize,
}

#[tauri::command]
pub async fn karaoke_status(app: AppHandle) -> Status {
    let dir = model_dir(&app);
    let files = cached(&cache_dir(&app));
    let state = |fast: bool| {
        let m = pack(fast);
        ModelState {
            have: have_model(&dir, fast),
            mb: (m.size / 1_000_000) as u32,
            part: fs::metadata(dir.join(format!("{}.part", m.file))).map_or(0, |f| f.len()),
        }
    };
    Status {
        kim: state(false),
        fast: state(true),
        downloading: DOWNLOADING.load(Ordering::Relaxed),
        runtime: runtime_lib().is_some(),
        gpu_err: lock(&GPU).trouble(),
        cache_mb: files.iter().map(|x| x.1).sum::<u64>() / 1_048_576,
        cached: files.len(),
    }
}

static DOWNLOADING: AtomicBool = AtomicBool::new(false);
pub(super) static CANCEL: AtomicBool = AtomicBool::new(false);

/// Файл модели, который Glow качает у автора по нажатию.
pub(super) struct Pack {
    pub url: &'static str,
    pub file: &'static str,
    pub size: u64,
    pub sha: &'static str,
    /// Событие с ходом загрузки.
    pub event: &'static str,
    pub stop: &'static AtomicBool,
}

static KIM: Pack = Pack {
    url: MODEL_URL,
    file: MODEL_FILE,
    size: MODEL_SIZE,
    sha: MODEL_SHA,
    event: "karaoke-download",
    stop: &CANCEL,
};

fn sha_of(p: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut f = fs::File::open(p).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            return Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect());
        }
        h.update(&buf[..n]);
    }
}

pub(super) fn download(dir: &Path, m: &Pack) -> Result<(), String> {
    let part = dir.join(format!("{}.part", m.file));
    let mut done = fs::metadata(&part).map_or(0, |m| m.len());
    if done > m.size {
        let _ = fs::remove_file(&part);
        done = 0;
    }
    if done < m.size {
        let agent = crate::proxy::builder()
            .timeout_connect(Duration::from_secs(15))
            .timeout_read(Duration::from_secs(60))
            .build();
        let mut req = agent.get(m.url);
        if done > 0 {
            req = req.set("Range", &format!("bytes={done}-"));
        }
        let resp = req
            .call()
            .map_err(|e| format!("не удалось скачать модель: {e}"))?;
        // Сервер не умеет продолжать — начинаем сначала.
        let resume = done > 0 && resp.status() == 206;
        if !resume {
            done = 0;
        }
        let mut out = fs::File::options()
            .create(true)
            .write(true)
            .append(resume)
            .truncate(!resume)
            .open(&part)
            .map_err(|e| e.to_string())?;
        let mut r = resp.into_reader();
        let mut buf = vec![0u8; 1 << 17];
        let mut last = Instant::now();
        loop {
            if m.stop.load(Ordering::Relaxed) {
                return Err("cancel".into());
            }
            let n = r
                .read(&mut buf)
                .map_err(|e| format!("связь прервалась: {e}"))?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            done += n as u64;
            if last.elapsed() > Duration::from_millis(250) {
                last = Instant::now();
                emit(
                    m.event,
                    json!({ "done": done, "total": m.size }),
                );
            }
        }
    }
    if done != m.size {
        return Err("модель скачалась не до конца — нажми ещё раз, продолжу с этого места".into());
    }
    emit(
        m.event,
        json!({ "done": done, "total": m.size, "check": true }),
    );
    if sha_of(&part)? != m.sha {
        let _ = fs::remove_file(&part);
        return Err("файл модели повреждён — скачай ещё раз".into());
    }
    fs::rename(&part, dir.join(m.file)).map_err(|e| e.to_string())
}

/// Скачать модель (событие `karaoke-download` {done, total}); обрыв — продолжит с места.
#[tauri::command]
pub async fn karaoke_download(app: AppHandle, fast: bool) -> Result<(), String> {
    if DOWNLOADING.swap(true, Ordering::SeqCst) {
        return Err("модель уже скачивается".into());
    }
    CANCEL.store(false, Ordering::Relaxed);
    let dir = model_dir(&app);
    let r = tauri::async_runtime::spawn_blocking(move || download(&dir, pack(fast)))
        .await
        .map_err(|e| e.to_string());
    DOWNLOADING.store(false, Ordering::SeqCst);
    r?
}

#[tauri::command]
pub fn karaoke_cancel() {
    CANCEL.store(true, Ordering::Relaxed);
}

/// Удалить точную модель (what = "kim"), быструю ("fast") или готовые голоса ("cache").
#[tauri::command]
pub async fn karaoke_delete(app: AppHandle, what: String) -> Result<(), String> {
    if what == "cache" {
        for (_, _, p) in cached(&cache_dir(&app)) {
            fs::remove_file(p).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    let fast = what == "fast";
    // Останавливаем счёт, только если он идёт на удаляемой модели.
    if fast == FAST.load(Ordering::Relaxed) {
        let mut q = lock(&QUEUE);
        q.now.clear();
        q.later.clear();
    }
    let dir = model_dir(&app);
    let m = pack(fast);
    let _ = fs::remove_file(dir.join(format!("{}.part", m.file)));
    match fs::remove_file(dir.join(m.file)) {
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
    /// Громкость голоса 0…1.
    voice: Option<f32>,
    /// Только голос, без музыки.
    solo: Option<bool>,
    cpu: Option<bool>,
    /// Быстрая модель вместо точной.
    fast: Option<bool>,
    cache_gb: Option<f32>,
}

#[tauri::command]
pub fn karaoke_set(p: Params) {
    if let Some(v) = p.voice {
        VOICE.store(v.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }
    if let Some(solo) = p.solo {
        MUSIC.store(if solo { 0.0f32 } else { 1.0 }.to_bits(), Ordering::Relaxed);
        if solo {
            VOICE.store(1f32.to_bits(), Ordering::Relaxed);
        }
    }
    if let Some(v) = p.cpu {
        CPU_ONLY.store(v, Ordering::Relaxed);
    }
    if let Some(v) = p.fast {
        if FAST.swap(v, Ordering::Relaxed) != v {
            lock(&STEMS).clear();
            PICK.fetch_add(1, Ordering::Relaxed);
            WAKE.notify_all();
        }
    }
    if let Some(v) = p.cache_gb {
        CACHE_MB.store((v.clamp(0.5, 500.0) * 1024.0) as u32, Ordering::Relaxed);
    }
    if let Some(v) = p.on {
        ON.store(v, Ordering::Relaxed);
        if !v {
            lock(&QUEUE).now.clear();
            lock(&STEMS).clear();
        }
    }
}

/// Какие треки нужны: первый играет сейчас с места `pos`, остальные — следующие.
/// `later` — подготовить заранее, когда будет время (добавляется к очереди).
#[tauri::command]
pub fn karaoke_want(app: AppHandle, paths: Vec<String>, pos: f64, later: Vec<String>) -> usize {
    if pos.is_finite() {
        POS.store(pos.max(0.0).to_bits(), Ordering::Relaxed);
    }
    let mut q = lock(&QUEUE);
    q.now = paths;
    for p in later {
        if !q.later.contains(&p) {
            q.later.push(p);
        }
    }
    let left = q.later.len();
    if !q.running && !(q.now.is_empty() && q.later.is_empty()) {
        q.running = true;
        let (d, c) = (model_dir(&app), cache_dir(&app));
        let spawned = std::thread::Builder::new()
            .name("glow-karaoke".into())
            .spawn(move || {
                let r = std::panic::catch_unwind(|| worker(d, c));
                if r.is_err() {
                    gpu_yield(Yield::No);
                    lock(&QUEUE).running = false;
                }
            });
        q.running = spawned.is_ok();
    }
    WAKE.notify_all();
    left
}

/// Забыть сбои видеокарты и попробовать её снова.
#[tauri::command]
pub fn karaoke_gpu_retry() {
    *lock(&GPU) = Gpu::default();
    RETRY.store(true, Ordering::Relaxed);
    WAKE.notify_all();
}

/// Отменить подготовку заранее.
#[tauri::command]
pub fn karaoke_later_stop() {
    lock(&QUEUE).later.clear();
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// Голос «как весь трек» — для проверки, что вычитание попадает сэмпл в сэмпл.
    pub fn fake(path: &str) {
        let a = decode_all(path).unwrap();
        let s = Stem::new(a.len() / 2);
        for (r, d) in s.regions.write().unwrap().iter_mut().zip(a.chunks(STEP * 2)) {
            *r = Some(Arc::new(d.to_vec()));
        }
        put_stem(path, Arc::new(s));
    }

    pub fn set(on: Option<bool>, music: f32, voice: f32) {
        ON.store(on.unwrap_or(false), Ordering::Relaxed);
        MUSIC.store(music.to_bits(), Ordering::Relaxed);
        VOICE.store(voice.to_bits(), Ordering::Relaxed);
    }

    /// Единичная маска возвращает исходный звук: преобразование, нарезка и склейка без потерь.
    #[test]
    fn gpu_gets_another_chance() {
        let mut g = Gpu::default();
        assert!(g.ready() && g.trouble().is_none());
        g.failed("x.cpp(1) DmlFusedNode 8007000E Not enough memory resources");
        assert!(g.ready(), "после первого сбоя — сразу ещё раз");
        g.failed("x.cpp(1) DmlFusedNode 8007000E Not enough memory resources");
        assert!(g.trouble().unwrap().starts_with("не хватило видеопамяти"));
        g.until = Some(Instant::now());
        assert!(g.ready() && g.trouble().is_none(), "пауза прошла");
        assert!(gpu_reason("887A0006 device hung").starts_with("драйвер"));
        assert!(gpu_reason(&"ы".repeat(900)).chars().count() < 230);
    }

    #[test]
    fn unity_mask_is_lossless() {
        let n = STEP * 2 + 5000;
        let audio: Vec<f32> = (0..n * 2)
            .map(|i| ((i as f32 * 0.23).sin() + (i as f32 * 0.41).sin()) * 0.3)
            .collect();
        let st = Stft::new();
        let per: usize = BANDS.iter().map(|b| b.1 * 4).sum();
        assert_eq!(per, 7916);
        let mask: Vec<f32> = (0..FRAMES * per).map(|i| if i % 2 == 0 { 1.0 } else { 0.0 }).collect();
        let c: Vec<Vec<f32>> = (0..4)
            .map(|c| st.masked(&st.forward(&cut(&audio, c)), &mask))
            .collect();
        for r in 0..3 {
            let len = STEP.min(n - r * STEP);
            let d = join(&c[r], &c[r + 1], len, weight);
            for i in 0..len * 2 {
                let want = audio[r * STEP * 2 + i];
                assert!((d[i] - want).abs() < 2e-3, "{r} {i}: {} {want}", d[i]);
            }
        }
    }

    #[test]
    fn cache_round_trip_and_prune() {
        let dir = std::env::temp_dir().join(format!("glow-kar-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let n = STEP + 777;
        let s = Stem::new(n);
        for (r, slot) in s.regions.write().unwrap().iter_mut().enumerate() {
            let len = STEP.min(n - r * STEP);
            // Пик 1,5 — выше 0 дБ: кэш его не срезает.
            let v = (0..len * 2).map(|i| ((i + r) as f32 * 0.01).sin() * 1.5).collect();
            *slot = Some(Arc::new(v));
        }
        save_cache(&dir, "нет/файла.mp3", &s, false).unwrap();
        let b = load_cache(&dir, "нет/файла.mp3", false).unwrap();
        // Быстрой модели точный голос годится, точной быстрый — нет.
        assert!(load_voice(&dir, "нет/файла.mp3", true).is_some());
        save_cache(&dir, "другой.mp3", &s, true).unwrap();
        assert!(load_voice(&dir, "другой.mp3", true).is_some());
        assert!(load_voice(&dir, "другой.mp3", false).is_none());
        assert_eq!(b.frames, n);
        for (x, y) in s.whole().iter().zip(b.whole()) {
            assert!((x - y).abs() < 1e-6);
        }
        prune(&dir, 0);
        assert!(cached(&dir).is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn nearest_first() {
        let s = Stem::new(STEP * 5);
        assert_eq!(next_region(&s, 3), Some(3));
        s.regions.write().unwrap()[3] = Some(Arc::new(vec![]));
        s.regions.write().unwrap()[4] = Some(Arc::new(vec![]));
        assert_eq!(next_region(&s, 3), Some(0));
        assert_eq!(next_region(&s, 99), Some(0));
    }

    #[test]
    fn slow_card_still_finishes_regions() {
        // Песня идёт, кусок считается дольше, чем звучит: участки всё равно появляются и успевают.
        for pace in [0.3, 3.0, 5.0, 9.0, 20.0] {
            let s = Stem::new(STEP * 60);
            let (mut pos, mut have, mut known, mut in_time) = (0.0f64, Vec::<usize>::new(), 0.0, 0);
            while pos < 220.0 {
                let Some(r) = useful_region(&s, pos, known, |c| have.contains(&c)) else {
                    break;
                };
                for c in [r, r + 1] {
                    if !have.contains(&c) {
                        pos += pace;
                        known = pace;
                        have.push(c);
                    }
                }
                s.regions.write().unwrap()[r] = Some(Arc::new(vec![]));
                in_time += (pos < (r + 1) as f64 * 4.0) as usize;
            }
            let (done, _) = s.progress();
            assert!(done >= (200.0 / pace / 2.0) as usize || done > 50, "{pace}: {done}");
            assert!(in_time + 1 >= done, "{pace}: вовремя {in_time} из {done}");
        }
    }

    #[test]
    fn flaky_gpu_gets_a_pause() {
        let mut g = Gpu::default();
        for _ in 0..3 {
            g.failed("887A0006");
            g.worked();
        }
        assert!(!g.ready(), "падает через раз — нужна пауза");
        for _ in 0..8 {
            g.worked();
        }
        assert!(g.ready() && g.fails == 0);
    }

    /// Настоящая модель: GLOW_KIM — папка с .ckpt, GLOW_ONNX — onnxruntime, GLOW_SONG — wav 44,1 кГц.
    /// cargo test --release --lib real_model -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_model() {
        let dir = PathBuf::from(std::env::var("GLOW_KIM").unwrap());
        let a = decode_all(&std::env::var("GLOW_SONG").unwrap()).unwrap();
        let t = Instant::now();
        let mut m = Model::load(&dir, false, false).unwrap();
        println!("load {:?}", t.elapsed());
        let st = Stft::new();
        // Кусок с 20-й секунды: на нём граф сверялся с исходной моделью на PyTorch.
        let at = 20 * RATE as usize * 2;
        let spec = st.forward(&a[at..at + CHUNK * 2]);
        let t = Instant::now();
        let mask = m.mask(spec.clone()).unwrap();
        println!("chunk {:?}", t.elapsed());
        let v = st.masked(&spec, &mask);
        let b: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
        fs::write(dir.join("rust.f32"), b).unwrap();
    }

    /// Весь путь с настоящей моделью: очередь → нейросеть → голос в памяти → кэш → чтение из кэша.
    /// Переменные те же, что у `real_model`; песня короче 20 секунд, иначе на процессоре долго.
    /// GLOW_FAST=1 — быстрая модель (её .onnx в той же папке).
    #[test]
    #[ignore]
    fn real_queue() {
        let dir = PathBuf::from(std::env::var("GLOW_KIM").unwrap());
        let song = std::env::var("GLOW_SONG").unwrap();
        let cache = std::env::temp_dir().join(format!("glow-kar-{}", std::process::id()));
        fs::create_dir_all(&cache).unwrap();
        CPU_ONLY.store(true, Ordering::Relaxed);
        let fast = std::env::var("GLOW_FAST").is_ok();
        FAST.store(fast, Ordering::Relaxed);
        lock(&QUEUE).now = vec![song.clone()];
        lock(&QUEUE).running = true;
        let c = cache.clone();
        std::thread::spawn(move || worker(dir, c));
        let t = Instant::now();
        while !stem_of(&song).map_or(false, |s| s.done()) {
            assert!(t.elapsed().as_secs() < 500, "не успели");
            std::thread::sleep(Duration::from_millis(200));
        }
        println!("готово за {:?}", t.elapsed());
        // Голос готов раньше, чем записан кэш: без оптимизаций FLAC сжимается долго.
        let t = Instant::now();
        while cached(&cache).is_empty() {
            assert!(t.elapsed().as_secs() < 60, "кэш не записан");
            std::thread::sleep(Duration::from_millis(100));
        }
        println!("кэш записан за {:?}", t.elapsed());
        let a = stem_of(&song).unwrap();
        let b = load_cache(&cache, &song, fast).unwrap();
        let (mut x, mut y) = (Vec::new(), Vec::new());
        assert!(a.read(0, a.frames, &mut x) && b.read(0, a.frames, &mut y));
        let d = x.iter().zip(&y).fold(0f32, |m, (p, q)| m.max((p - q).abs()));
        let voice = x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32;
        println!("кэш отличается на {d}, громкость голоса {}", voice.sqrt());
        assert!(d < 1e-6 && voice > 0.0);
        // GLOW_OUT — куда положить голос (f32, стерео), чтобы сравнить с настоящим.
        if let Ok(p) = std::env::var("GLOW_OUT") {
            fs::write(p, x.iter().flat_map(|v| v.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        }
        let _ = fs::remove_dir_all(&cache);
    }

    #[test]
    fn card_yields_when_there_is_a_reserve() {
        assert_eq!(yield_for(true, Some(3.0)), Yield::Some);
        assert_eq!(yield_for(true, Some(40.0)), Yield::Full);
        assert_eq!(yield_for(true, None), Yield::Full);
        assert_eq!(yield_for(false, None), Yield::No);
    }

    #[test]
    fn card_rests_only_with_a_reserve() {
        assert_eq!(rest_for(0.5, 8.0), 0.0); // запас мал — считаем
        assert_eq!(rest_for(0.5, 60.0), 1.0);
        assert_eq!(rest_for(STEP as f64 / RATE as f64, 30.0), 0.0); // медленная карта не отстаёт от музыки
        assert!(rest_for(STEP as f64 / RATE as f64, 60.0) > 0.0);
        let s = Stem::new(STEP * 10);
        for i in 0..5 {
            s.regions.write().unwrap()[i] = Some(Arc::new(Vec::new()));
        }
        let step = STEP as f64 / RATE as f64;
        assert!((ready_ahead(&s, step) - step * 4.0).abs() < 1e-9);
        assert_eq!(ready_ahead(&s, step * 6.0), 0.0);
        for r in s.regions.write().unwrap().iter_mut() {
            *r = Some(Arc::new(Vec::new()));
        }
        assert!(ready_ahead(&s, 0.0).is_infinite());
    }

}
