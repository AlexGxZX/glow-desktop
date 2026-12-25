//! Голос ведущего «Радио Glow» (2.2): Supertonic 3 (Supertone, OpenRAIL-M) прямо на компьютере.
//! Скачивается по нажатию, дальше интернет не нужен. Без модели говорит голос Windows — это делает интерфейс.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use ort::session::Session;
use ort::value::Tensor;
use serde_json::{json, Value};
use tauri::AppHandle;
use unicode_normalization::UnicodeNormalization;

const SR: u32 = 44_100;
/// Отсчётов звука в одном кадре скрытого слоя и его ширина.
const HOP: usize = 512 * 6;
const DIM: usize = 24 * 6;
const STEPS: usize = 8;
/// Обычный темп; ведущий меняет его под настроение реплики.
const SPEED: f32 = 1.05;

macro_rules! at {
    ($f:literal) => {
        concat!(
            "https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/",
            $f
        )
    };
}
const FILES: [(&str, &str, u64, &str); 7] = [
    (
        "duration_predictor.onnx",
        at!("onnx/duration_predictor.onnx"),
        3_700_147,
        "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
    ),
    (
        "text_encoder.onnx",
        at!("onnx/text_encoder.onnx"),
        36_416_150,
        "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
    ),
    (
        "vector_estimator.onnx",
        at!("onnx/vector_estimator.onnx"),
        256_534_781,
        "883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c",
    ),
    (
        "vocoder.onnx",
        at!("onnx/vocoder.onnx"),
        101_424_195,
        "085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba",
    ),
    (
        "unicode_indexer.json",
        at!("onnx/unicode_indexer.json"),
        277_676,
        "9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f",
    ),
    (
        "M1.json",
        at!("voice_styles/M1.json"),
        291_748,
        "e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b",
    ),
    (
        "F1.json",
        at!("voice_styles/F1.json"),
        292_046,
        "bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2",
    ),
];

type Part = (Vec<usize>, Vec<f32>);
struct Voice {
    length: Session,
    text: Session,
    flow: Session,
    wave: Session,
    index: Vec<i64>,
    styles: HashMap<String, (Part, Part)>,
}
static NET: Mutex<Option<Voice>> = Mutex::new(None);
static LOADING: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);

fn dir(data: &Path) -> PathBuf {
    data.join("models").join("supertonic3")
}
fn ready(d: &Path) -> bool {
    FILES
        .iter()
        .all(|f| fs::metadata(d.join(f.0)).is_ok_and(|m| m.len() == f.2))
}

fn style(file: &Path) -> Result<(Part, Part), String> {
    let v: Value = serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    fn flat(v: &Value, out: &mut Vec<f32>) {
        match v {
            Value::Array(a) => a.iter().for_each(|x| flat(x, out)),
            v => out.push(v.as_f64().unwrap_or(0.0) as f32),
        }
    }
    let part = |k: &str| {
        let dims: Vec<usize> = v[k]["dims"]
            .as_array()
            .map(|a| a.iter().map(|x| x.as_u64().unwrap_or(0) as usize).collect())
            .unwrap_or_default();
        let mut d = Vec::new();
        flat(&v[k]["data"], &mut d);
        (dims, d)
    };
    Ok((part("style_ttl"), part("style_dp")))
}

/// Текст в том виде, в каком его ждёт модель.
fn prepare(text: &str, lang: &str) -> String {
    let mut s = String::new();
    for c in text.nfkd() {
        let c = match c {
            '–' | '‑' | '—' => '-',
            '“' | '”' | '«' | '»' | '„' => '"',
            '‘' | '’' | '´' | '`' => '\'',
            '_' | '[' | ']' | '|' | '/' | '#' | '\\' | '\n' | '\t' => ' ',
            '♥' | '☆' | '♡' | '©' => continue,
            c if (c as u32) >= 0x1F000 || (0x2600..0x27C0).contains(&(c as u32)) => continue,
            c => c,
        };
        if c == ' ' && (s.is_empty() || s.ends_with(' ')) {
            continue;
        }
        if ",.!?;:".contains(c) && s.ends_with(' ') {
            s.pop();
        }
        s.push(c);
    }
    let s = s.trim().to_string();
    let dot = if s.ends_with(|c: char| ".!?;:,'\")…".contains(c)) {
        ""
    } else {
        "."
    };
    format!("<{lang}>{s}{dot}</{lang}>")
}

fn t<T: ort::value::PrimitiveTensorElementType + std::fmt::Debug + Clone + 'static>(
    dims: Vec<usize>,
    v: Vec<T>,
) -> Result<Tensor<T>, String> {
    Tensor::from_array((dims, v)).map_err(|e| e.to_string())
}

impl Voice {
    fn open(d: &Path) -> Result<Voice, String> {
        let s = |f: &str| crate::ear::session(&d.join(f));
        Ok(Voice {
            length: s(FILES[0].0)?,
            text: s(FILES[1].0)?,
            flow: s(FILES[2].0)?,
            wave: s(FILES[3].0)?,
            index: serde_json::from_slice(
                &fs::read(d.join(FILES[4].0)).map_err(|e| e.to_string())?,
            )
            .map_err(|e| e.to_string())?,
            styles: HashMap::new(),
        })
    }

    fn say(
        &mut self,
        d: &Path,
        text: &str,
        lang: &str,
        who: &str,
        pace: f32,
    ) -> Result<Vec<f32>, String> {
        let bad = |e: ort::Error| e.to_string();
        if !self.styles.contains_key(who) {
            self.styles
                .insert(who.into(), style(&d.join(format!("{who}.json")))?);
        }
        let (ttl, dp) = self.styles[who].clone();
        let ids: Vec<i64> = prepare(text, lang)
            .chars()
            .map(|c| self.index.get(c as usize).copied().unwrap_or(-1))
            // Знак, которого модель не знает, просто пропускаем.
            .filter(|i| *i >= 0)
            .collect();
        let n = ids.len();
        let ids = t(vec![1, n], ids)?;
        let mask = t(vec![1, 1, n], vec![1f32; n])?;
        let ttl = t(ttl.0, ttl.1)?;
        let secs = {
            let dp = t(dp.0, dp.1)?;
            let o = self
                .length
                .run(ort::inputs!["text_ids" => &ids, "style_dp" => &dp, "text_mask" => &mask])
                .map_err(bad)?;
            let (_, v) = o["duration"].try_extract_tensor::<f32>().map_err(bad)?;
            v.first().copied().unwrap_or(0.0) / pace
        };
        if !(0.2..60.0).contains(&secs) {
            return Err("голос не справился с этой фразой".into());
        }
        let (dims, emb) = {
            let o = self
                .text
                .run(ort::inputs!["text_ids" => &ids, "style_ttl" => &ttl, "text_mask" => &mask])
                .map_err(bad)?;
            let (s, v) = o["text_emb"].try_extract_tensor::<f32>().map_err(bad)?;
            (
                s.iter().map(|x| *x as usize).collect::<Vec<_>>(),
                v.to_vec(),
            )
        };
        let emb = t(dims, emb)?;
        let len = (secs * SR as f32) as usize;
        let frames = len.div_ceil(HOP);
        let mut x = noise(DIM * frames);
        let lat = t(vec![1, 1, frames], vec![1f32; frames])?;
        let total = t(vec![1], vec![STEPS as f32])?;
        for i in 0..STEPS {
            let now = t(vec![1], vec![i as f32])?;
            let xt = t(vec![1, DIM, frames], x)?;
            let o = self
                .flow
                .run(ort::inputs![
                    "noisy_latent" => &xt, "text_emb" => &emb, "style_ttl" => &ttl, "latent_mask" => &lat,
                    "text_mask" => &mask, "current_step" => &now, "total_step" => &total
                ])
                .map_err(bad)?;
            x = o["denoised_latent"]
                .try_extract_tensor::<f32>()
                .map_err(bad)?
                .1
                .to_vec();
        }
        let xt = t(vec![1, DIM, frames], x)?;
        let o = self.wave.run(ort::inputs!["latent" => &xt]).map_err(bad)?;
        let (_, w) = o["wav_tts"].try_extract_tensor::<f32>().map_err(bad)?;
        let mut w = w[..len.min(w.len())].to_vec();
        let peak = w.iter().fold(0f32, |a, x| a.max(x.abs()));
        if !peak.is_finite() || peak < 1e-4 {
            return Err("голос промолчал".into());
        }
        let g = 0.89 / peak;
        // Края сводим к нулю, чтобы не щёлкало.
        let (n, edge) = (w.len(), 400.min(w.len() / 2));
        for (i, x) in w.iter_mut().enumerate() {
            let k = (i.min(n - 1 - i) as f32 / edge as f32).min(1.0);
            *x *= g * k;
        }
        Ok(w)
    }
}

/// Нормальный шум: каждый раз новый, поэтому одна фраза звучит чуть по-разному.
fn noise(n: usize) -> Vec<f32> {
    let mut s = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(1, |d| d.as_nanos() as u64)
        | 1;
    let mut u = move || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        ((s >> 11) as f64 / (1u64 << 53) as f64).max(1e-12)
    };
    (0..n)
        .map(|_| ((-2.0 * u().ln()).sqrt() * (std::f64::consts::TAU * u()).cos()) as f32)
        .collect()
}

fn wav(x: &[f32]) -> Vec<u8> {
    let len = x.len() as u32 * 2;
    let mut b = Vec::with_capacity(44 + len as usize);
    b.extend(b"RIFF");
    b.extend((36 + len).to_le_bytes());
    b.extend(b"WAVEfmt ");
    b.extend(16u32.to_le_bytes());
    b.extend(1u16.to_le_bytes());
    b.extend(1u16.to_le_bytes());
    b.extend(SR.to_le_bytes());
    b.extend((SR * 2).to_le_bytes());
    b.extend(2u16.to_le_bytes());
    b.extend(16u16.to_le_bytes());
    b.extend(b"data");
    b.extend(len.to_le_bytes());
    for v in x {
        b.extend(((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    b
}

// ================= Команды =================

#[tauri::command]
pub fn tts_status(app: AppHandle) -> Value {
    let d = dir(&crate::data_dir(&app));
    json!({ "ready": ready(&d), "mb": FILES.iter().map(|f| f.2).sum::<u64>() / 1_000_000 })
}

/// Скачать голос; ход — событие `tts-progress` {done, total}.
#[tauri::command]
pub async fn tts_download(app: AppHandle) -> Result<(), String> {
    if LOADING.swap(true, Ordering::SeqCst) {
        return Err("голос уже скачивается".into());
    }
    STOP.store(false, Ordering::SeqCst);
    let r = tauri::async_runtime::spawn_blocking(move || {
        let d = dir(&crate::data_dir(&app));
        crate::ear::fetch(&app, &d, &FILES, "tts-progress", &STOP)
    })
    .await
    .map_err(|e| e.to_string());
    LOADING.store(false, Ordering::SeqCst);
    r?
}

#[tauri::command]
pub fn tts_cancel() {
    STOP.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn tts_delete(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        *NET.lock().unwrap_or_else(|e| e.into_inner()) = None;
        fs::remove_dir_all(dir(&crate::data_dir(&app))).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Сказать фразу: WAV 44,1 кГц. `free` — больше говорить не придётся, память модели можно отдать.
#[tauri::command]
pub async fn tts_say(
    app: AppHandle,
    text: String,
    lang: String,
    voice: String,
    free: bool,
    pace: Option<f32>,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut g = NET.lock().unwrap_or_else(|e| e.into_inner());
        if free {
            *g = None;
            return Ok(tauri::ipc::Response::new(Vec::new()));
        }
        let d = dir(&crate::data_dir(&app));
        if !ready(&d) {
            return Err("голос не скачан".to_string());
        }
        if !["M1", "F1"].contains(&voice.as_str()) || !["ru", "en"].contains(&lang.as_str()) {
            return Err("нет такого голоса".into());
        }
        if g.is_none() {
            *g = Some(Voice::open(&d)?);
        }
        let text: String = text.chars().take(400).collect();
        let pace = pace.unwrap_or(SPEED).clamp(0.8, 1.3);
        let w = g.as_mut().unwrap().say(&d, &text, &lang, &voice, pace)?;
        Ok(tauri::ipc::Response::new(wav(&w)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_for_voice() {
        assert_eq!(
            prepare("«Ночь»  — моя 🎵 , да", "ru"),
            "<ru>\"Ночь\" - моя, да.</ru>"
        );
        assert_eq!(prepare("Hey!", "en"), "<en>Hey!</en>");
        assert_eq!(prepare("й", "ru").chars().count(), 4 + 2 + 1 + 5);
        assert_eq!(wav(&[0.0, 1.0]).len(), 48);
    }

    /// GLOW_TTS — папка с файлами модели, GLOW_ONNX — библиотека ONNX Runtime, результат — /tmp/tts-*.wav.
    #[test]
    #[ignore]
    fn real_voice() {
        let d = PathBuf::from(std::env::var("GLOW_TTS").unwrap());
        assert!(ready(&d));
        let mut v = Voice::open(&d).unwrap();
        for (i, (who, lang, text)) in [
            (
                "M1",
                "ru",
                "Ты на волне Радио Glow. Это была «Последний трамвай», а сейчас — Night Drive.",
            ),
            ("F1", "ru", "Йод, ёлка и ещё немного музыки. Поехали!"),
            (
                "F1",
                "en",
                "You are listening to Glow Radio. Next up: Neon Coast.",
            ),
        ]
        .into_iter()
        .enumerate()
        {
            let t = std::time::Instant::now();
            let w = v.say(&d, text, lang, who, SPEED).unwrap();
            println!(
                "{i}: {:.1} с за {:?}",
                w.len() as f32 / SR as f32,
                t.elapsed()
            );
            fs::write(format!("/tmp/voicew/tts-{i}.wav"), wav(&w)).unwrap();
        }
    }
}
