//! Автосубтитры (1.28): распознавание речи на самом ПК (whisper.cpp), без интернета.
//!
//! Модель скачивается один раз по кнопке в папку данных Glow (`models/`). Звук видео
//! декодирует ядро (та же дорожка, что играет), распознаётся кусками по 30 с впереди
//! места просмотра; готовые фразы уходят в окно событием `asr-cues`.

use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

/// (id, файл, примерный размер МБ). Модели whisper.cpp (MIT) с Hugging Face.
const MODELS: &[(&str, &str, u32)] = &[
    ("lite", "ggml-base-q5_1.bin", 60),
    ("fast", "ggml-small-q5_1.bin", 190),
    ("best", "ggml-large-v3-turbo-q5_0.bin", 574),
];
const BASE_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
const RATE: u32 = 16_000;
const CHUNK: usize = RATE as usize * 30;
/// 1.28.7: первый кусок короче — первые фразы появляются через секунды, а не через полминуты.
const FIRST: usize = RATE as usize * 8;

/// Поколение распознавания: новый запуск или стоп — старый поток бросает работу.
static GEN: AtomicU32 = AtomicU32::new(0);
static DOWNLOADING: AtomicU32 = AtomicU32::new(0);
/// Место просмотра (секунды, биты f64): кусок, который зритель уже прошёл, не распознаём.
static POS: AtomicU64 = AtomicU64::new(0);
/// Загруженная модель (путь, контекст) — повторно не грузим.
static CTX: Mutex<Option<(String, WhisperContext)>> = Mutex::new(None);
/// 1.38: видеокарта подвела (мало памяти, старый драйвер) — до перезапуска считаем на процессоре.
static GPU_BAD: AtomicBool = AtomicBool::new(false);
/// Окно Glow — для событий «asr-step» (1.30.1).
static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

fn models_dir(app: &AppHandle) -> PathBuf {
    let d = crate::data_dir(app).join("models");
    let _ = fs::create_dir_all(&d);
    d
}

fn model_file(id: &str) -> Option<&'static str> {
    MODELS.iter().find(|m| m.0 == id).map(|m| m.1)
}

/// Файл скачанной модели (голосовое управление пользуется теми же).
pub(crate) fn model_path(app: &AppHandle, id: &str) -> Option<PathBuf> {
    let p = models_dir(app).join(model_file(id)?);
    p.is_file().then_some(p)
}

#[derive(Serialize)]
pub struct ModelInfo {
    id: &'static str,
    have: bool,
    mb: u32,
}

#[tauri::command]
pub fn asr_models(app: AppHandle) -> Vec<ModelInfo> {
    let dir = models_dir(&app);
    MODELS
        .iter()
        .map(|(id, file, mb)| ModelInfo {
            id,
            have: dir.join(file).is_file(),
            mb: *mb,
        })
        .collect()
}

/// Скачать модель (событие `asr-progress` {id, done, total}). Только по нажатию.
#[tauri::command]
pub async fn asr_download(app: AppHandle, id: String) -> Result<(), String> {
    let file = model_file(&id).ok_or("нет такой модели")?;
    if DOWNLOADING.swap(1, Ordering::SeqCst) == 1 {
        return Err("модель уже скачивается".into());
    }
    let res = tauri::async_runtime::spawn_blocking(move || {
        let dir = models_dir(&app);
        let part = dir.join(format!("{file}.part"));
        let agent = crate::proxy::builder()
            .timeout_connect(Duration::from_secs(15))
            .timeout_read(Duration::from_secs(60))
            .build();
        let resp = agent
            .get(&format!("{BASE_URL}{file}"))
            .call()
            .map_err(|e| format!("не удалось скачать модель: {e}"))?;
        let total: u64 = resp
            .header("Content-Length")
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        let mut r = resp.into_reader();
        let mut out = fs::File::create(&part).map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; 1 << 16];
        let (mut done, mut last) = (0u64, 0u64);
        loop {
            let n = r.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            done += n as u64;
            if done - last > 2 << 20 {
                last = done;
                let _ = app.emit(
                    "asr-progress",
                    json!({ "id": id, "done": done, "total": total }),
                );
            }
        }
        drop(out);
        if total > 0 && done != total {
            let _ = fs::remove_file(&part);
            return Err("модель скачалась не до конца — попробуй ещё раз".to_string());
        }
        fs::rename(&part, dir.join(file)).map_err(|e| e.to_string())?;
        let _ = app.emit(
            "asr-progress",
            json!({ "id": id, "done": done, "total": done }),
        );
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?;
    DOWNLOADING.store(0, Ordering::SeqCst);
    res
}

#[tauri::command]
pub fn asr_delete(app: AppHandle, id: String) -> Result<(), String> {
    let file = model_file(&id).ok_or("нет такой модели")?;
    let p = models_dir(&app).join(file);
    if let Ok(mut c) = CTX.lock() {
        if c.as_ref().map_or(false, |(k, _)| k.ends_with(&*p.to_string_lossy())) {
            *c = None;
        }
    }
    fs::remove_file(p).map_err(|e| e.to_string())
}

/// Окно сообщает место просмотра (раз в секунду, пока включены автосубтитры).
#[tauri::command]
pub fn asr_pos(t: f64) {
    if t.is_finite() {
        POS.store(t.max(0.0).to_bits(), Ordering::Relaxed);
    }
}

fn pos() -> f64 {
    f64::from_bits(POS.load(Ordering::Relaxed))
}

#[tauri::command]
pub fn asr_stop() {
    let g = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    // 1.28.2: модель занимает в памяти 0,3–0,8 ГБ — автосубтитры выключили или видео закрыли,
    // освобождаем её, когда поток распознавания отпустит (повторный запуск загрузит за пару секунд).
    let _ = std::thread::Builder::new()
        .name("glow-asr-free".into())
        .spawn(move || {
            let mut c = match CTX.lock() {
                Ok(g) => g,
                Err(p) => p.into_inner(),
            };
            if GEN.load(Ordering::SeqCst) == g {
                *c = None;
            }
        });
}

#[derive(Serialize, Clone)]
struct Cue {
    s: f64,
    e: f64,
    text: String,
}

/// Остановить распознавание, если начался другой прогон (или стоп). `data` — номер прогона.
unsafe extern "C" fn abort_cb(data: *mut std::ffi::c_void) -> bool {
    GEN.load(Ordering::SeqCst) != data as usize as u32
}

/// Видеокарта для распознавания (1.38, Vulkan): название или None — считаем на процессоре.
#[cfg(feature = "gpu-asr")]
fn gpu_name() -> Option<String> {
    static NAME: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    NAME.get_or_init(|| {
        // Без драйвера Vulkan список пуст; llvmpipe и подобные — это процессор под видом карты.
        let d = whisper_rs::vulkan::list_devices().into_iter().next()?;
        let n = d.name.to_lowercase();
        let soft = ["llvmpipe", "swiftshader", "basic render"];
        if soft.iter().any(|s| n.contains(s)) && std::env::var("GLOW_ASR_ANY_GPU").is_err() {
            return None;
        }
        register_gpu().then_some(d.name)
    })
    .clone()
}

/// В сборках для Windows карта видна в списке, но whisper её не подключает и молча считает на
/// процессоре (whisper.cpp, #3750). Тогда подключаем сами. false — карта так и не подключилась.
#[cfg(feature = "gpu-asr")]
fn register_gpu() -> bool {
    use whisper_rs::whisper_rs_sys as ggml;
    // SAFETY: обычные функции ggml без аргументов-указателей от нас; вызываются один раз, до загрузки модели.
    unsafe {
        let ready = || {
            [
                ggml::ggml_backend_dev_type_GGML_BACKEND_DEVICE_TYPE_GPU,
                ggml::ggml_backend_dev_type_GGML_BACKEND_DEVICE_TYPE_IGPU,
            ]
            .into_iter()
            .any(|t| !ggml::ggml_backend_dev_by_type(t).is_null())
        };
        if !ready() {
            let reg = ggml::ggml_backend_vk_reg();
            if !reg.is_null() {
                ggml::ggml_backend_register(reg);
            }
        }
        ready()
    }
}

#[cfg(not(feature = "gpu-asr"))]
fn gpu_name() -> Option<String> {
    None
}

/// Чем распознаём: название видеокарты ('' — процессор). Для настроек.
#[tauri::command]
pub async fn asr_gpu() -> String {
    tauri::async_runtime::spawn_blocking(|| {
        if GPU_BAD.load(Ordering::Relaxed) {
            return String::new();
        }
        gpu_name().unwrap_or_default()
    })
    .await
    .unwrap_or_default()
}

pub(crate) fn load_model(path: &str, gpu: bool) -> Result<WhisperContext, String> {
    let mut p = WhisperContextParameters::default();
    p.use_gpu(gpu);
    WhisperContext::new_with_params(path, p).map_err(|e| e.to_string())
}

/// «asr-step»: стадия (model — загрузка модели, run — начало куска from…to).
fn step_ev(gen: u32, stage: &str, p: i32, from: f64, to: f64) {
    if let Some(app) = APP.get() {
        let _ = app.emit(
            "asr-step",
            json!({ "gen": gen, "stage": stage, "p": p, "from": from, "to": to }),
        );
    }
}

/// Частые «галлюцинации» whisper на тишине и музыке.
fn junk(s: &str) -> bool {
    let l = s.to_lowercase();
    let t = l.trim_matches(|c: char| !c.is_alphanumeric());
    t.is_empty()
        || [
            "dimatorzok",
            "субтитры сделал",
            "субтитры создавал",
            "редактор субтитров",
            "продолжение следует",
            "спасибо за просмотр",
            "подписывайтесь на канал",
            "thanks for watching",
            "please subscribe",
        ]
        .iter()
        .any(|j| l.contains(j))
}

/// Распознать звук `path` (путь как у ядра, с дорожкой) от `start` секунд.
/// Возвращает поколение — оно приходит в событиях `asr-cues` и `asr-state`.
#[tauri::command]
pub fn asr_start(
    app: AppHandle,
    path: String,
    start: f64,
    model: String,
    lang: String,
    cpu: Option<bool>,
) -> Result<u32, String> {
    let file = model_file(&model).ok_or("нет такой модели")?;
    let mpath = models_dir(&app).join(file);
    if !mpath.is_file() {
        return Err("модель не скачана".into());
    }
    let run_id = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = APP.set(app.clone());
    std::thread::Builder::new()
        .name("glow-asr".into())
        .spawn(move || {
            let alive = move || GEN.load(Ordering::SeqCst) == run_id;
            let state_ev = |at: f64, busy: bool, err: Option<String>| {
                let _ = app.emit(
                    "asr-state",
                    json!({ "gen": run_id, "at": at, "busy": busy, "error": err }),
                );
            };
            let file = mpath.to_string_lossy().into_owned();
            let mut gpu =
                cpu != Some(true) && !GPU_BAD.load(Ordering::Relaxed) && gpu_name().is_some();
            let key_of = |gpu: bool| format!("{}{file}", if gpu { "gpu:" } else { "" });
            let mut key = key_of(gpu);
            let mut guard = match CTX.lock() {
                Ok(g) => g,
                Err(p) => p.into_inner(),
            };
            if guard.as_ref().map_or(true, |(k, _)| *k != key) {
                *guard = None;
                step_ev(run_id, "model", 0, start, start);
                let mut r = load_model(&file, gpu);
                if gpu && r.is_err() {
                    GPU_BAD.store(true, Ordering::Relaxed);
                    gpu = false;
                    key = key_of(false);
                    r = load_model(&file, false);
                }
                match r {
                    Ok(c) => *guard = Some((key.clone(), c)),
                    Err(e) => {
                        state_ev(start, false, Some(format!("модель не загрузилась: {e}")));
                        return;
                    }
                }
            }
            // Память видеокарты занимает состояние: не хватило — переходим на процессор.
            let mut st = guard.as_ref().unwrap().1.create_state();
            if gpu && st.is_err() {
                GPU_BAD.store(true, Ordering::Relaxed);
                gpu = false;
                *guard = None;
                if let Ok(c) = load_model(&file, false) {
                    st = c.create_state();
                    *guard = Some((key_of(false), c));
                }
            }
            let mut state = match st {
                Ok(s) => s,
                Err(e) => {
                    state_ev(start, false, Some(e.to_string()));
                    return;
                }
            };
            // 1.28.2: половина ядер (2…6) — видео и окну остаётся процессор, картинка не дёргается.
            let threads = std::thread::available_parallelism()
                .map(|n| (n.get() / 2).clamp(2, 6))
                .unwrap_or(2) as i32;
            let mut buf: Vec<f32> = Vec::with_capacity(CHUNK);
            let mut buf_at = start.max(0.0);
            let mut first = true;
            let mut run = |pcm: &[f32], at: f64| -> bool {
                if !alive() {
                    return false;
                }
                state_ev(at, true, None);
                let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
                p.set_n_threads(threads);
                p.set_language(Some(if lang.is_empty() {
                    "auto"
                } else {
                    lang.as_str()
                }));
                p.set_print_progress(false);
                p.set_print_realtime(false);
                p.set_print_special(false);
                p.set_print_timestamps(false);
                p.set_no_context(true);
                p.set_suppress_blank(true);
                p.set_suppress_nst(true);
                // 1.30: фразы короче (до ~60 знаков, по словам) — по меткам времени слов.
                p.set_token_timestamps(true);
                p.set_max_len(60);
                p.set_split_on_word(true);
                // 1.28.7: короткий кусок — урезаем окно кодировщика (whisper всегда считает 30 с),
                // так 8 с распознаются примерно вчетверо быстрее.
                if pcm.len() < CHUNK {
                    let ctx = (pcm.len() as f64 / CHUNK as f64 * 1500.0).ceil() as i32 + 64;
                    p.set_audio_ctx(ctx.min(1500));
                }
                let t0 = std::time::Instant::now();
                // 1.28.5: set_abort_callback_safe в whisper-rs 0.16 передаёт в C указатель не на то
                // замыкание (Box<Box<dyn>> вместо F) — оно читало мусор и сразу просило остановку
                // («failed to encode», код -6). Свой колбэк: в user_data — номер прогона.
                // 1.30.1: начало куска — для полоски «Субтитры: распознаю…» (whisper считает
                // кусок одним окном, проценты внутри него не сообщает — их оценивает окно Glow).
                step_ev(run_id, "run", 0, at, at + pcm.len() as f64 / RATE as f64);
                unsafe {
                    p.set_abort_callback(Some(abort_cb));
                    p.set_abort_callback_user_data(run_id as usize as *mut std::ffi::c_void);
                }
                if let Err(e) = state.full(p, pcm) {
                    if alive() {
                        // 1.38: на видеокарте не вышло — окно запустит снова, уже на процессоре.
                        let gpu_failed = gpu && !GPU_BAD.swap(true, Ordering::Relaxed);
                        state_ev(
                            at,
                            false,
                            Some(if gpu_failed { "gpu".into() } else { e.to_string() }),
                        );
                    }
                    return false;
                }
                let mut cues = Vec::new();
                let vad = Vad::new(pcm);
                for i in 0..state.full_n_segments() {
                    let Some(seg) = state.get_segment(i) else {
                        continue;
                    };
                    // Тишину и музыку whisper отсекает сам (no_speech + logprob); своя
                    // отсечка только по no_speech выбрасывала речь под музыку целиком.
                    let text = seg
                        .to_str_lossy()
                        .map(|s| s.trim().to_string())
                        .unwrap_or_default();
                    if junk(&text) {
                        continue;
                    }
                    // 1.30: whisper склеивает фразы встык (начало фразы — сразу после конца
                    // прошлой, даже если её произносят через 5 с). Подрезаем по громкости.
                    let (s, e) = vad.trim(
                        seg.start_timestamp() as f64 / 100.0,
                        seg.end_timestamp() as f64 / 100.0,
                    );
                    cues.push(Cue {
                        s: at + s,
                        e: at + e,
                        text,
                    });
                }
                let end = at + pcm.len() as f64 / RATE as f64;
                // 1.28.7: во сколько раз медленнее реального времени и успели ли до зрителя.
                let rtf = t0.elapsed().as_secs_f64() / (pcm.len() as f64 / RATE as f64);
                let late = end < pos();
                let _ = app.emit(
                    "asr-cues",
                    json!({ "gen": run_id, "cues": cues, "to": end, "rtf": rtf, "late": late, "gpu": gpu }),
                );
                alive()
            };
            let res = crate::audio::pcm_mono(&path, start, RATE, |chunk, at| {
                if buf.is_empty() {
                    buf_at = at;
                }
                buf.extend_from_slice(&chunk);
                if buf.len() >= if first { FIRST } else { CHUNK } {
                    first = false;
                    // 1.28.2: зритель уже дальше конца куска — не тратим время, догоняем его.
                    let end = buf_at + buf.len() as f64 / RATE as f64;
                    let ok = if end < pos() + 2.0 {
                        alive()
                    } else {
                        run(&buf, buf_at)
                    };
                    buf.clear();
                    return ok;
                }
                alive()
            });
            if alive() && !buf.is_empty() {
                run(&buf, buf_at);
            }
            if let Err(e) = res {
                state_ev(buf_at, false, Some(e));
            } else if alive() {
                state_ev(buf_at, false, None);
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(run_id)
}

/// Громкость куска по 20 мс: где в окне фразы правда звучит голос (1.30).
struct Vad {
    rms: Vec<f32>,
    thr: f32,
}

impl Vad {
    const FRAME: usize = (RATE as usize) / 50;

    fn new(pcm: &[f32]) -> Vad {
        let rms: Vec<f32> = pcm
            .chunks(Self::FRAME)
            .map(|c| (c.iter().map(|x| x * x).sum::<f32>() / c.len() as f32).sqrt())
            .collect();
        let mut v = rms.clone();
        v.sort_by(|a, b| a.total_cmp(b));
        let at = |q: usize| v.get(v.len() * q / 100).copied().unwrap_or(0.0);
        // Порог от «пола» (тишина, фоновая музыка) и громких мест куска.
        let (floor, peak) = (at(20), at(95));
        Vad {
            rms,
            thr: (floor * 3.0).max(floor + (peak - floor) * 0.1),
        }
    }

    /// Сузить фразу [s, e] (секунды от начала куска) до звучащей части.
    fn trim(&self, s: f64, e: f64) -> (f64, f64) {
        let n = self.rms.len();
        let a = ((s * 50.0) as usize).min(n);
        let b = ((e * 50.0).ceil() as usize).min(n);
        let first = (a..b).find(|&i| self.rms[i] > self.thr);
        let last = (a..b).rev().find(|&i| self.rms[i] > self.thr);
        let (Some(f), Some(l)) = (first, last) else {
            return (s, e);
        };
        // Небольшой запас: строка появляется чуть раньше голоса и держится после.
        let ns = (f as f64 / 50.0 - 0.1).max(s);
        let ne = ((l + 1) as f64 / 50.0 + 0.3).min(e).max(ns + 0.8);
        if ne - ns < 0.3 {
            (s, e)
        } else {
            (ns, ne)
        }
    }
}

#[cfg(test)]
mod vad_tests {
    use super::*;

    #[test]
    fn trims_silence_around_speech() {
        let r = RATE as usize;
        let mut pcm = vec![0.001f32; r * 3];
        pcm.extend((0..r * 2).map(|i| (i as f32 * 0.05).sin() * 0.3));
        pcm.extend(vec![0.001f32; r * 4]);
        let (s, e) = Vad::new(&pcm).trim(0.0, 9.0);
        assert!((s - 2.9).abs() < 0.05, "{s}");
        assert!((e - 5.3).abs() < 0.05, "{e}");
    }

    /// Распознавание через Vulkan — тот же путь, что в Glow. Запуск вручную:
    /// GGML_VK_VISIBLE_DEVICES=0 GLOW_ASR_ANY_GPU=1 GLOW_WHISPER=ggml-tiny.bin GLOW_WAV=jfk.wav cargo test --features gpu-asr -- --ignored on_gpu
    #[cfg(feature = "gpu-asr")]
    #[test]
    #[ignore]
    fn on_gpu() {
        let name = gpu_name().expect("нет устройства Vulkan");
        let ctx = load_model(&std::env::var("GLOW_WHISPER").unwrap(), true).unwrap();
        let wav = std::fs::read(std::env::var("GLOW_WAV").unwrap()).unwrap();
        let pcm: Vec<f32> = wav[78..]
            .chunks_exact(2)
            .map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0)
            .collect();
        let mut st = ctx.create_state().unwrap();
        let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        p.set_language(Some("en"));
        p.set_n_threads(4);
        st.full(p, &pcm).unwrap();
        let text: String = st.as_iter().map(|x| x.to_string()).collect();
        println!("{name}: {text}");
        assert!(text.to_lowercase().contains("ask not what your country"), "{text}");
    }
}
