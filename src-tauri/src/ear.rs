//! «Слух» Glow (2.2): две небольшие нейросети, чтобы понимать настроение песни без интернета.
//!
//! - **звук** — CLAP (LAION, Apache-2.0; `larger_clap_music_and_speech`, ONNX int8, 78 МБ): 10 секунд
//!   музыки → 512 чисел смысла. Близость к описаниям («злая агрессивная музыка», «нежная песня»…)
//!   посчитана заранее и лежит в `models/ear-axes.bin`: на каждую ось направление, среднее и разброс;
//! - **слова** — rubert-tiny2 с эмоциями (Djacon, MIT; int8, 29 МБ): строка → радость, грусть, злость…
//!   Понимает русский и английский, строка занимает около миллисекунды.
//!
//! Модели скачиваются один раз по кнопке и лежат в `models`. Портрет песни хранится в `ears.json`,
//! настроение по времени (шаг 5 с) — отдельным файлом в папке `ears`. Без моделей Glow судит
//! о настроении по-старому.

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

const SR: u32 = 48_000;
const CLIP: usize = 480_000;
const WIN: usize = 1024;
const HOP: usize = 480;
const MEL: usize = 64;
const FRAMES: usize = CLIP / HOP + 1;
pub const DIM: usize = 512;
/// Порядок осей такой же, как в `EAR_AXES` (js/ear.js).
pub const AXES: usize = 22;
/// Первые семь — чувства, силы и покой, восьмая — крик: их храним и по времени.
const FEEL: usize = 8;
static AXIS_BIN: &[u8] = include_bytes!("../models/ear-axes.bin");
const VER: u32 = 1;

/// (файл, адрес, размер, sha256). Адреса привязаны к версии: файл на странице не подменится.
const FILES: [(&str, &str, u64, &str); 3] = [
    (
        "ear-audio.onnx",
        "https://huggingface.co/Xenova/larger_clap_music_and_speech/resolve/e9fd5ac1dbf3280936a7fc3ec8a020453ff184db/onnx/audio_model_quantized.onnx",
        78_155_433,
        "021dd4fb962b4ed20cc3a6730b09e0ccf9f9c49931047032118a3b64828513a6",
    ),
    (
        "ear-text.onnx",
        "https://huggingface.co/ttempaa/rubert-tiny2-russian-emotion-detection-ONNX/resolve/f33eec1e3abc910eb64804900fe4e08b4d5f4b6b/onnx/model_int8.onnx",
        29390049,
        "7998b23f7a9a2e43073cbfe812be6953b1d8b8c8b76cbac9b230fc57da2b1def",
    ),
    (
        "ear-vocab.txt",
        "https://huggingface.co/ttempaa/rubert-tiny2-russian-emotion-detection-ONNX/resolve/f33eec1e3abc910eb64804900fe4e08b4d5f4b6b/vocab.txt",
        1080667,
        "f056a69b097422652053bf87565c35543e5d81540ca4b7dddd28de4157a969e0",
    ),
];

fn models(dir: &Path) -> PathBuf {
    dir.join("models")
}
fn ready(dir: &Path) -> bool {
    FILES
        .iter()
        .all(|(f, _, size, _)| fs::metadata(models(dir).join(f)).is_ok_and(|m| m.len() == *size))
}

// ================= Мел-спектр, как при обучении CLAP =================

/// Шкала Слэни: до 1 кГц линейная, выше — логарифмическая.
fn mel_of(f: f64) -> f64 {
    if f < 1000.0 {
        f * 3.0 / 200.0
    } else {
        15.0 + (f / 1000.0).ln() * 27.0 / 6.4f64.ln()
    }
}
fn hz_of(m: f64) -> f64 {
    if m < 15.0 {
        m * 200.0 / 3.0
    } else {
        1000.0 * ((m - 15.0) * 6.4f64.ln() / 27.0).exp()
    }
}
fn bank() -> Vec<(usize, Vec<f32>)> {
    let (lo, hi) = (mel_of(50.0), mel_of(14_000.0));
    let at: Vec<f64> = (0..MEL + 2)
        .map(|i| hz_of(lo + (hi - lo) * i as f64 / (MEL + 1) as f64))
        .collect();
    let step = SR as f64 / WIN as f64;
    (0..MEL)
        .map(|i| {
            let (a, b, c) = (at[i], at[i + 1], at[i + 2]);
            let from = (a / step).ceil() as usize;
            let to = ((c / step).floor() as usize).min(WIN / 2);
            let w = (from..=to)
                .map(|k| {
                    let f = k as f64 * step;
                    (((f - a) / (b - a)).min((c - f) / (c - b)).max(0.0) * 2.0 / (c - a)) as f32
                })
                .collect();
            (from, w)
        })
        .collect()
}

struct MelMaker {
    bank: Vec<(usize, Vec<f32>)>,
    fft: std::sync::Arc<dyn realfft::RealToComplex<f32>>,
    win: Vec<f32>,
}
impl MelMaker {
    fn new() -> Self {
        MelMaker {
            bank: bank(),
            fft: RealFftPlanner::<f32>::new().plan_fft_forward(WIN),
            win: (0..WIN)
                .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / WIN as f32).cos())
                .collect(),
        }
    }
    /// Кусок ровно в 10 секунд (короче — повторяем) → 1001 × 64 в децибелах.
    fn make(&self, x: &[f32]) -> Vec<f32> {
        let at = |i: isize| -> f32 {
            // Края отражаются, как у автора.
            let n = CLIP as isize;
            let i = if i < 0 {
                -i
            } else if i >= n {
                2 * n - 2 - i
            } else {
                i
            } as usize;
            let whole = CLIP / x.len() * x.len();
            if x.len() >= CLIP {
                x[i]
            } else if i < whole {
                x[i % x.len()]
            } else {
                0.0
            }
        };
        let mut out = vec![0f32; FRAMES * MEL];
        let (mut buf, mut sp) = (self.fft.make_input_vec(), self.fft.make_output_vec());
        for f in 0..FRAMES {
            let s = (f * HOP) as isize - (WIN / 2) as isize;
            for (i, b) in buf.iter_mut().enumerate() {
                *b = at(s + i as isize) * self.win[i];
            }
            if self.fft.process(&mut buf, &mut sp).is_err() {
                break;
            }
            for (m, (from, w)) in self.bank.iter().enumerate() {
                let e: f32 = w
                    .iter()
                    .enumerate()
                    .map(|(k, v)| v * sp[from + k].norm_sqr())
                    .sum();
                out[f * MEL + m] = 10.0 * e.max(1e-10).log10();
            }
        }
        out
    }
}

// ================= Модели в памяти =================

struct Loaded {
    dir: PathBuf,
    mel: MelMaker,
    audio: Option<ort::session::Session>,
    text: Option<(ort::session::Session, HashMap<String, i64>)>,
    used: Instant,
}
static NET: Mutex<Option<Loaded>> = Mutex::new(None);
static WATCH: AtomicBool = AtomicBool::new(false);

pub(crate) fn session(file: &Path) -> Result<ort::session::Session, String> {
    let e = |e: ort::Error<ort::session::builder::SessionBuilder>| e.to_string();
    ort::session::Session::builder(crate::audio::stems::env()?)
        .map_err(|e| e.to_string())?
        // Работает в фоне: музыке, играм и окну остаются остальные ядра.
        .with_intra_threads(2)
        .map_err(e)?
        .with_intra_op_spinning(false)
        .map_err(e)?
        .commit_from_file(file)
        .map_err(|e| e.to_string())
}

fn net<R>(dir: &Path, f: impl FnOnce(&mut Loaded) -> Result<R, String>) -> Result<R, String> {
    if !ready(dir) {
        return Err("модель слуха не скачана".into());
    }
    let mut g = NET.lock().unwrap_or_else(|e| e.into_inner());
    if g.as_ref().is_none_or(|l| l.dir != dir) {
        *g = Some(Loaded {
            dir: dir.into(),
            mel: MelMaker::new(),
            audio: None,
            text: None,
            used: Instant::now(),
        });
        // Две минуты без дела — память возвращается.
        if !WATCH.swap(true, Ordering::SeqCst) {
            std::thread::spawn(|| loop {
                std::thread::sleep(Duration::from_secs(30));
                let mut g = NET.lock().unwrap_or_else(|e| e.into_inner());
                if g.as_ref().is_none_or(|l| l.used.elapsed().as_secs() > 120) {
                    *g = None;
                    WATCH.store(false, Ordering::SeqCst);
                    break;
                }
            });
        }
    }
    let l = g.as_mut().expect("только что положили");
    l.used = Instant::now();
    let r = f(l);
    l.used = Instant::now();
    r
}

impl Loaded {
    fn hear(&mut self, x: &[f32]) -> Result<Vec<f32>, String> {
        if self.audio.is_none() {
            self.audio = Some(session(&models(&self.dir).join(FILES[0].0))?);
        }
        let mel = self.mel.make(x);
        let t = ort::value::Tensor::from_array(([1usize, 1, FRAMES, MEL], mel))
            .map_err(|e| e.to_string())?;
        let s = self.audio.as_mut().expect("загружена выше");
        let out = s
            .run(ort::inputs!["input_features" => t])
            .map_err(|e| e.to_string())?;
        let (_, v) = out["audio_embeds"]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let n = v.iter().map(|a| a * a).sum::<f32>().sqrt().max(1e-6);
        if v.len() != DIM || !n.is_finite() {
            return Err("модель вернула не числа".into());
        }
        Ok(v.iter().map(|a| a / n).collect())
    }

    /// Эмоции строки: радость, грусть, злость, воодушевление, страх (0…255).
    fn read(&mut self, line: &str) -> Result<[u8; 5], String> {
        if self.text.is_none() {
            let d = models(&self.dir);
            let v = fs::read_to_string(d.join(FILES[2].0)).map_err(|e| e.to_string())?;
            let v = v
                .lines()
                .enumerate()
                .map(|(i, w)| (w.to_string(), i as i64))
                .collect();
            self.text = Some((session(&d.join(FILES[1].0))?, v));
        }
        let (s, vocab) = self.text.as_mut().expect("загружена выше");
        let ids = pieces(vocab, line);
        let n = ids.len();
        let t = |v: Vec<i64>| {
            ort::value::Tensor::from_array(([1usize, n], v)).map_err(|e| e.to_string())
        };
        let out = s
            .run(ort::inputs![
                "input_ids" => t(ids)?,
                "attention_mask" => t(vec![1; n])?,
                "token_type_ids" => t(vec![0; n])?
            ])
            .map_err(|e| e.to_string())?;
        let (_, v) = out[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        if v.len() < 8 {
            return Err("неожиданный ответ модели".into());
        }
        let p = |i: usize| (255.0 / (1.0 + (-v[i]).exp())) as u8;
        // Отвращение в песнях — та же злость.
        Ok([p(1), p(2), p(3).max((p(6) as f32 * 0.8) as u8), p(4), p(7)])
    }
}

/// Слова → номера кусочков (WordPiece). Регистр не меняем: модель его различает.
fn pieces(vocab: &HashMap<String, i64>, line: &str) -> Vec<i64> {
    let id = |s: &str| vocab.get(s).copied();
    let (cls, sep, unk) = (
        id("[CLS]").unwrap_or(2),
        id("[SEP]").unwrap_or(3),
        id("[UNK]").unwrap_or(1),
    );
    let mut words: Vec<String> = Vec::new();
    let mut cur = String::new();
    for c in line.chars() {
        let punct = c.is_ascii_punctuation() || "«»—–…“”‘’".contains(c);
        if c.is_whitespace() || c.is_control() || punct {
            if !cur.is_empty() {
                words.push(std::mem::take(&mut cur));
            }
            if punct {
                words.push(c.to_string());
            }
        } else {
            cur.push(c);
        }
    }
    if !cur.is_empty() {
        words.push(cur);
    }
    let mut out = vec![cls];
    for w in words {
        let ch: Vec<char> = w.chars().collect();
        let (mut at, mut got) = (0, Vec::new());
        while at < ch.len() {
            let hit = (at + 1..=ch.len()).rev().find_map(|e| {
                let s: String = ch[at..e].iter().collect();
                id(&if at > 0 { format!("##{s}") } else { s }).map(|i| (e, i))
            });
            match hit {
                Some((e, i)) => {
                    got.push(i);
                    at = e;
                }
                None => {
                    got = vec![unk];
                    break;
                }
            }
        }
        out.extend(got);
        if out.len() > 120 {
            out.truncate(120);
            break;
        }
    }
    out.push(sep);
    out
}

/// Оси описаний: 0…255, где 128 — «как у обычной песни».
fn axes(v: &[f32]) -> [u8; AXES] {
    let f = |i: usize| f32::from_le_bytes(AXIS_BIN[i * 4..i * 4 + 4].try_into().unwrap_or([0; 4]));
    let mut o = [0u8; AXES];
    for (a, slot) in o.iter_mut().enumerate() {
        let at = a * (DIM + 2);
        let s: f32 = v.iter().enumerate().map(|(i, x)| x * f(at + i)).sum();
        let z = (s - f(at + DIM)) / f(at + DIM + 1);
        *slot = (255.0 / (1.0 + (-1.6 * z).exp())).round() as u8;
    }
    o
}

// ================= Портреты песен =================

#[derive(Serialize, Deserialize, Clone)]
struct One {
    m: u64,
    s: u64,
    /// 512 чисел смысла, по байту на число (base64).
    v: String,
    /// Оси для песни целиком.
    a: Vec<u8>,
}
#[derive(Serialize, Deserialize, Default)]
struct Store {
    ver: u32,
    items: HashMap<String, One>,
}
struct Mem {
    file: PathBuf,
    store: Store,
    dirty: usize,
}
static MEM: Mutex<Option<Mem>> = Mutex::new(None);

fn with<R>(dir: &Path, f: impl FnOnce(&mut Mem) -> R) -> R {
    let mut g = MEM.lock().unwrap_or_else(|e| e.into_inner());
    let file = dir.join("ears.json");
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
            file,
            store,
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
            if fs::write(&tmp, b).is_ok() {
                let _ = fs::rename(&tmp, &self.file);
            }
        }
    }
}

fn stamp(path: &str) -> (u64, u64) {
    crate::audio::bpmkey::file_stamp(path)
}

/// Настроение по времени: через каждые `step` секунд по `FEEL` чисел.
#[derive(Serialize, Deserialize, Clone)]
pub struct Line {
    ver: u32,
    m: u64,
    s: u64,
    pub step: f32,
    pub n: usize,
    pub v: Vec<u8>,
}
fn line_file(dir: &Path, path: &str) -> PathBuf {
    dir.join("ears")
        .join(format!("{:x}.json", md5::compute(path.as_bytes())))
}

fn pcm(path: &str, start: f64, secs: f64) -> Result<Vec<f32>, String> {
    let want = (secs * SR as f64) as usize;
    let mut x = Vec::with_capacity(want + 8192);
    crate::audio::pcm_mono(path, start, SR, |c, _| {
        x.extend_from_slice(&c);
        x.len() < want
    })?;
    x.truncate(want);
    Ok(x)
}
fn loud(x: &[f32]) -> bool {
    !x.is_empty() && (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt() > 0.004
}

fn put(dir: &Path, path: &str, sum: &[f32]) -> Vec<u8> {
    let n = sum.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
    let v: Vec<f32> = sum.iter().map(|x| x / n).collect();
    let a = axes(&v).to_vec();
    // Самое большое число единичного вектора редко выше 0,25: такой шаг бережёт точность.
    let q: Vec<u8> = v
        .iter()
        .map(|x| ((x * 400.0).round().clamp(-127.0, 127.0) as i8) as u8)
        .collect();
    let (m, s) = stamp(path);
    with(dir, |x| {
        x.store.items.insert(
            path.into(),
            One {
                m,
                s,
                v: base64::engine::general_purpose::STANDARD.encode(q),
                a: a.clone(),
            },
        );
        x.dirty += 1;
        if x.dirty >= 15 {
            x.save();
        }
    });
    a
}

/// Песня целиком по трём отрывкам: для карты, похожих и поиска.
fn quick(dir: &Path, path: &str) -> Result<Vec<u8>, String> {
    let (m, s) = stamp(path);
    if let Some(a) = with(dir, |x| {
        x.store
            .items
            .get(path)
            .filter(|o| o.m == m && o.s == s)
            .map(|o| o.a.clone())
    }) {
        return Ok(a);
    }
    let len = crate::audio::track_len(path).unwrap_or(0.0);
    let starts = if len > 45.0 {
        vec![len * 0.25, len * 0.5, len * 0.75 - 5.0]
    } else {
        vec![(len / 2.0 - 5.0).max(0.0)]
    };
    let mut sum = vec![0f32; DIM];
    let mut n = 0;
    for st in starts {
        let x = pcm(path, st, 10.0)?;
        if x.len() < SR as usize || !loud(&x) {
            continue;
        }
        let e = net(dir, |l| l.hear(&x))?;
        sum.iter_mut().zip(e).for_each(|(a, b)| *a += b);
        n += 1;
    }
    if n == 0 {
        return Err("тишина".into());
    }
    Ok(put(dir, path, &sum))
}

/// Вся песня: окна по 10 секунд с шагом 5 (у длинных записей — реже, чтобы хватило 60 окон).
fn whole(dir: &Path, path: &str) -> Result<Line, String> {
    let (m, s) = stamp(path);
    let file = line_file(dir, path);
    if let Some(l) = fs::read(&file)
        .ok()
        .and_then(|b| serde_json::from_slice::<Line>(&b).ok())
        .filter(|l| l.ver == VER && l.m == m && l.s == s)
    {
        return Ok(l);
    }
    let len = crate::audio::track_len(path).unwrap_or(240.0);
    let step = (len / 60.0).max(5.0);
    let mut sum = vec![0f32; DIM];
    let mut v = Vec::new();
    let (mut buf, mut skip): (Vec<f32>, usize) = (Vec::new(), 0);
    let hop = (step * SR as f64) as usize;
    let mut err = None;
    let mut heard = false;
    let mut last = [128u8; FEEL];
    let mut one = |x: &[f32]| -> bool {
        if loud(x) {
            match net(dir, |l| l.hear(x)) {
                Ok(e) => {
                    last.copy_from_slice(&axes(&e)[..FEEL]);
                    sum.iter_mut().zip(e).for_each(|(a, b)| *a += b);
                }
                Err(e) => {
                    err = Some(e);
                    return false;
                }
            }
        }
        v.extend_from_slice(&last);
        true
    };
    crate::audio::pcm_mono(path, 0.0, SR, |c, _| {
        let c = if skip >= c.len() {
            skip -= c.len();
            return true;
        } else {
            let k = skip;
            skip = 0;
            &c[k..]
        };
        buf.extend_from_slice(c);
        while buf.len() >= CLIP {
            heard = true;
            if !one(&buf[..CLIP]) {
                return false;
            }
            if hop >= buf.len() {
                skip = hop - buf.len();
                buf.clear();
            } else {
                buf.drain(..hop);
            }
        }
        true
    })?;
    if !buf.is_empty() && (buf.len() > SR as usize * 3 || !heard) {
        one(&buf);
    }
    if let Some(e) = err {
        return Err(e);
    }
    if v.is_empty() || sum.iter().all(|x| *x == 0.0) {
        return Err("тишина".into());
    }
    put(dir, path, &sum);
    let l = Line {
        ver: VER,
        m,
        s,
        step: step as f32,
        n: FEEL,
        v,
    };
    let _ = fs::create_dir_all(dir.join("ears"));
    if let Ok(b) = serde_json::to_vec(&l) {
        let _ = fs::write(file, b);
    }
    Ok(l)
}

/// Числа смысла для похожих и карты. Среднее по медиатеке вычтено: иначе все песни «немного похожи».
pub fn vectors(dir: &Path) -> HashMap<String, Vec<f32>> {
    let mut all: HashMap<String, Vec<f32>> = with(dir, |m| {
        m.store
            .items
            .iter()
            .filter_map(|(p, o)| {
                let b = base64::engine::general_purpose::STANDARD.decode(&o.v).ok()?;
                (b.len() == DIM).then(|| (p.clone(), b.iter().map(|x| *x as i8 as f32).collect()))
            })
            .collect()
    });
    let n = all.len().max(1) as f32;
    let mut mean = vec![0f32; DIM];
    for v in all.values() {
        mean.iter_mut().zip(v).for_each(|(a, b)| *a += b / n);
    }
    for v in all.values_mut() {
        v.iter_mut().zip(&mean).for_each(|(a, b)| *a -= b * 0.9);
        let l = v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
        v.iter_mut().for_each(|x| *x /= l);
    }
    all
}

pub fn moved(dir: &Path, pairs: &[(String, String)]) {
    with(dir, |x| {
        for (from, to) in pairs {
            if let Some(mut o) = x.store.items.remove(from) {
                (o.m, o.s) = stamp(to);
                x.store.items.insert(to.clone(), o);
            }
            let _ = fs::remove_file(line_file(dir, from));
        }
        x.save();
    });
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
pub async fn ear_status(app: AppHandle) -> Result<serde_json::Value, String> {
    heavy(&app, |d| {
        let n = with(&d, |m| m.store.items.len());
        json!({ "ready": ready(&d), "mb": FILES.iter().map(|f| f.2).sum::<u64>() / 1_000_000, "have": n })
    })
    .await
}

static LOADING: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);

/// Скачать обе модели; ход — событие `ear-progress` {done, total}.
#[tauri::command]
pub async fn ear_download(app: AppHandle) -> Result<(), String> {
    if LOADING.swap(true, Ordering::SeqCst) {
        return Err("модель уже скачивается".into());
    }
    STOP.store(false, Ordering::SeqCst);
    let a = app.clone();
    let r = heavy(&app, move |d| fetch(&a, &models(&d), &FILES, "ear-progress", &STOP)).await;
    LOADING.store(false, Ordering::SeqCst);
    r?
}
#[tauri::command]
pub fn ear_cancel() {
    STOP.store(true, Ordering::SeqCst);
}

/// Скачать файлы модели со сверкой sha256; уже скачанные не трогает. Голос ведущего (tts.rs) качается так же.
pub(crate) fn fetch(
    app: &AppHandle,
    dir: &Path,
    files: &[(&str, &str, u64, &str)],
    event: &str,
    stop: &AtomicBool,
) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let total: u64 = files.iter().map(|f| f.2).sum();
    let agent = crate::proxy::builder()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(60))
        .build();
    let (mut done, mut told) = (0u64, 0u64);
    for &(file, url, size, sha) in files {
        let to = dir.join(file);
        if fs::metadata(&to).is_ok_and(|m| m.len() == size) {
            done += size;
            continue;
        }
        let part = dir.join(format!("{file}.part"));
        let mut r = agent
            .get(url)
            .call()
            .map_err(|e| format!("не удалось скачать модель: {e}"))?
            .into_reader();
        let mut out = fs::File::create(&part).map_err(|e| e.to_string())?;
        let (mut buf, mut hash) = (vec![0u8; 1 << 16], Sha256::new());
        loop {
            if stop.load(Ordering::SeqCst) {
                drop(out);
                let _ = fs::remove_file(&part);
                return Err("отменено".into());
            }
            let n = r.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            hash.update(&buf[..n]);
            done += n as u64;
            if done - told > 1 << 20 {
                told = done;
                let _ = app.emit(event, json!({ "done": done, "total": total }));
            }
        }
        drop(out);
        if format!("{:x}", hash.finalize()) != sha {
            let _ = fs::remove_file(&part);
            return Err("модель скачалась не до конца — попробуй ещё раз".into());
        }
        fs::rename(&part, &to).map_err(|e| e.to_string())?;
    }
    let _ = app.emit(event, json!({ "done": total, "total": total }));
    Ok(())
}

#[tauri::command]
pub async fn ear_delete(app: AppHandle) -> Result<(), String> {
    heavy(&app, |d| {
        *NET.lock().unwrap_or_else(|e| e.into_inner()) = None;
        for f in FILES {
            let _ = fs::remove_file(models(&d).join(f.0));
        }
    })
    .await
}

/// Уже известные песни: { путь: оси }.
#[tauri::command]
pub async fn ear_all(app: AppHandle) -> Result<HashMap<String, Vec<u8>>, String> {
    heavy(&app, |d| {
        with(&d, |m| {
            if m.dirty > 0 {
                m.save();
            }
            m.store
                .items
                .iter()
                .map(|(p, o)| (p.clone(), o.a.clone()))
                .collect()
        })
    })
    .await
}

#[tauri::command]
pub async fn ear_get(app: AppHandle, path: String) -> Result<Vec<u8>, String> {
    heavy(&app, move |d| quick(&d, &path)).await?
}

#[tauri::command]
pub async fn ear_line(app: AppHandle, path: String) -> Result<Line, String> {
    heavy(&app, move |d| whole(&d, &path)).await?
}

/// Эмоции строк текста: на строку пять чисел (радость, грусть, злость, воодушевление, страх).
#[tauri::command]
pub async fn ear_text(app: AppHandle, lines: Vec<String>) -> Result<Vec<[u8; 5]>, String> {
    heavy(&app, move |d| {
        net(&d, |l| {
            lines
                .iter()
                .take(600)
                .map(|s| {
                    if s.chars().any(|c| c.is_alphabetic()) {
                        l.read(s)
                    } else {
                        Ok([0; 5])
                    }
                })
                .collect()
        })
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sweep() -> Vec<f32> {
        (0..CLIP)
            .map(|i| {
                let t = i as f64 / SR as f64;
                (0.3 * (std::f64::consts::TAU * (200.0 + 300.0 * t) * t).sin()
                    + 0.1 * (std::f64::consts::TAU * 3000.0 * t).sin()) as f32
            })
            .collect()
    }

    #[test]
    fn mel_matches_the_reference() {
        // Числа посчитаны библиотекой, на которой CLAP учили.
        let m = MelMaker::new().make(&sweep());
        for (f, b, want) in [
            (0, 0, 15.5f32),
            (5, 10, -56.643),
            (100, 20, -58.148),
            (500, 31, -70.219),
            (900, 50, -60.531),
            (1000, 63, -30.309),
        ] {
            let got = m[f * MEL + b];
            assert!((got - want).abs() < 0.6, "кадр {f}, полоса {b}: {got}, а нужно {want}");
        }
    }

    #[test]
    fn axes_file_is_whole() {
        assert_eq!(AXIS_BIN.len(), AXES * (DIM + 2) * 4);
    }

    /// Настоящие модели: GLOW_EAR — папка данных с `models`, GLOW_ONNX — onnxruntime, GLOW_SONG — песня.
    #[test]
    #[ignore]
    fn real_ear() {
        let dir = PathBuf::from(std::env::var("GLOW_EAR").unwrap());
        assert!(ready(&dir));
        let e = net(&dir, |l| l.hear(&sweep())).unwrap();
        println!("оси развёртки {:?}", axes(&e));
        let t = Instant::now();
        for s in [
            "Я убью тебя, сука, твоя кровь на моих руках",
            "Улыбнись, сегодня самый лучший день",
            "I miss you every night, tears on my pillow",
        ] {
            println!("{s}: {:?}", net(&dir, |l| l.read(s)).unwrap());
        }
        println!("слова {:?}", t.elapsed());
        let song = std::env::var("GLOW_SONG").unwrap();
        let t = Instant::now();
        println!("песня {:?} за {:?}", quick(&dir, &song).unwrap(), t.elapsed());
        let t = Instant::now();
        let l = whole(&dir, &song).unwrap();
        println!("по времени, {:?}:", t.elapsed());
        for c in l.v.chunks(FEEL) {
            println!("  {c:?}");
        }
    }
}
