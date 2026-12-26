//! Голосовое управление (2.2): микрофон → фраза → слова. Всё на этом компьютере, без интернета.
//!
//! По кнопке: слушаем одну фразу и останавливаемся сами, когда человек замолчал. С включённым «Глоу» микрофон
//! открыт всё время, но распознаются только короткие отдельные фразы; остальное сразу забывается, на диск не
//! пишется ничего. Понимает фразу интерфейс (`voiceParse` в pure.js).

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde_json::json;
use tauri::{AppHandle, Emitter};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext};

const RATE: usize = 16_000;
/// Кадр в 30 мс.
const FRAME: usize = RATE * 30 / 1000;
static GEN: AtomicU32 = AtomicU32::new(0);
static CTX: Mutex<Option<(String, WhisperContext)>> = Mutex::new(None);

/// Моно любой частоты → 16 кГц: среднее по окну, чтобы высокие не превращались в шорох.
struct Down {
    step: f64,
    at: f64,
    sum: f32,
    n: f32,
}
impl Down {
    fn new(rate: u32) -> Self {
        Down {
            step: rate as f64 / RATE as f64,
            at: 0.0,
            sum: 0.0,
            n: 0.0,
        }
    }
    fn push(&mut self, x: f32, out: &mut Vec<f32>) {
        self.sum += x;
        self.n += 1.0;
        self.at += 1.0;
        while self.at >= self.step {
            self.at -= self.step;
            out.push(if self.n > 0.0 { self.sum / self.n } else { x });
            if self.step >= 1.0 {
                self.sum = 0.0;
                self.n = 0.0;
            }
        }
        if self.step < 1.0 {
            self.sum = 0.0;
            self.n = 0.0;
        }
    }
}

enum Heard {
    Nothing,
    Phrase(Vec<f32>),
    /// Фраза слишком длинная: это разговор или музыка, а не команда.
    Long,
}

/// Находит в потоке отдельные фразы по громкости.
struct Phrases {
    rest: Vec<f32>,
    pre: Vec<f32>,
    buf: Vec<f32>,
    floor: f32,
    loud: usize,
    quiet: usize,
    frames: usize,
    skip: bool,
    max: usize,
    level: f32,
}
impl Phrases {
    fn new(max_secs: f32) -> Self {
        Phrases {
            rest: Vec::new(),
            pre: Vec::new(),
            buf: Vec::new(),
            floor: 0.0,
            loud: 0,
            quiet: 0,
            frames: 0,
            skip: false,
            max: (max_secs * RATE as f32) as usize,
            level: 0.0,
        }
    }
    fn push(&mut self, pcm: &[f32]) -> Heard {
        self.rest.extend_from_slice(pcm);
        let mut got = Heard::Nothing;
        while self.rest.len() >= FRAME {
            let f: Vec<f32> = self.rest.drain(..FRAME).collect();
            if let Some(h) = self.frame(&f) {
                got = h;
            }
        }
        got
    }
    fn frame(&mut self, f: &[f32]) -> Option<Heard> {
        let rms = (f.iter().map(|x| x * x).sum::<f32>() / f.len() as f32).sqrt();
        self.level = rms;
        self.frames += 1;
        // Пол шума: вниз — сразу, вверх — медленно, чтобы голос сам себя не заглушил.
        self.floor = if self.frames == 1 || rms < self.floor {
            rms
        } else {
            self.floor + (rms - self.floor) * if self.buf.is_empty() { 0.02 } else { 0.004 }
        };
        let loud = rms > (self.floor * 2.4).max(0.0045);
        if self.buf.is_empty() {
            self.pre.extend_from_slice(f);
            let keep = RATE * 2 / 5;
            if self.pre.len() > keep {
                self.pre.drain(..self.pre.len() - keep);
            }
            self.loud = if loud { self.loud + 1 } else { 0 };
            if self.loud >= 3 {
                self.buf = std::mem::take(&mut self.pre);
                self.quiet = 0;
            }
            return None;
        }
        self.quiet = if loud { 0 } else { self.quiet + 1 };
        if !self.skip {
            self.buf.extend_from_slice(f);
        }
        if self.quiet >= 24 {
            let b = std::mem::take(&mut self.buf);
            self.loud = 0;
            let was = std::mem::take(&mut self.skip);
            // Щелчок или стук короче четверти секунды — не слова.
            let voice = b.len().saturating_sub(self.quiet * FRAME + RATE * 2 / 5);
            return (!was && voice > RATE / 10).then_some(Heard::Phrase(b));
        }
        if !self.skip && self.buf.len() > self.max {
            self.skip = true;
            self.buf.truncate(1);
            return Some(Heard::Long);
        }
        None
    }
}

/// Фраза → текст. prompt — слова, которых ждём: команды и имена из медиатеки.
fn words(ctx: &WhisperContext, pcm: &[f32], lang: &str, prompt: &str) -> Result<String, String> {
    let mut state = ctx.create_state().map_err(|e| e.to_string())?;
    let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    p.set_language(Some(lang));
    p.set_print_progress(false);
    p.set_print_realtime(false);
    p.set_print_special(false);
    p.set_print_timestamps(false);
    p.set_no_context(true);
    p.set_single_segment(true);
    p.set_suppress_blank(true);
    p.set_temperature_inc(0.0);
    p.set_initial_prompt(prompt);
    let n = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    p.set_n_threads(n.saturating_sub(1).clamp(2, 6) as i32);
    // Фраза короткая: смотреть на все 30 секунд незачем, так в несколько раз быстрее.
    let secs = pcm.len() as f32 / RATE as f32;
    p.set_audio_ctx(((secs + 1.5) * 50.0).clamp(384.0, 1500.0) as i32);
    let mut pcm = pcm.to_vec();
    // Тихий микрофон — не повод не понять.
    let peak = pcm.iter().fold(0f32, |a, x| a.max(x.abs()));
    if peak > 0.001 {
        let g = (0.7 / peak).min(20.0);
        pcm.iter_mut().for_each(|x| *x *= g);
    }
    pcm.resize(pcm.len().max(RATE) + RATE / 2, 0.0);
    state.full(p, &pcm).map_err(|e| e.to_string())?;
    let mut out = String::new();
    for i in 0..state.full_n_segments() {
        if let Some(s) = state.get_segment(i) {
            out.push_str(&s.to_str_lossy().unwrap_or_default());
        }
    }
    Ok(out.trim().to_string())
}

fn model(app: &AppHandle) -> Option<String> {
    ["lite", "fast", "best"]
        .iter()
        .find_map(|id| crate::asr::model_path(app, id))
        .map(|p| p.to_string_lossy().to_string())
}

fn mic_err(e: impl std::fmt::Display) -> String {
    let e = e.to_string();
    if e.contains("0x80070005") || e.to_lowercase().contains("denied") {
        return "Windows не пускает Glow к микрофону. Разреши: Параметры, Конфиденциальность, Микрофон"
            .into();
    }
    format!("Микрофон не включился: {e}")
}

/// Открыть микрофон. Поток живёт, пока жив возвращённый объект.
pub(crate) fn open_mic(tx: mpsc::Sender<Vec<f32>>) -> Result<cpal::Stream, String> {
    let dev = cpal::default_host()
        .default_input_device()
        .ok_or("Микрофон не найден. Подключи его и попробуй ещё раз")?;
    let cfg = dev.default_input_config().map_err(mic_err)?;
    let (ch, rate) = (cfg.channels().max(1) as usize, cfg.sample_rate().0);
    let mut down = Down::new(rate);
    let mut feed = move |it: &mut dyn Iterator<Item = f32>| {
        let mut out = Vec::new();
        let (mut sum, mut k) = (0.0, 0);
        for x in it {
            sum += x;
            k += 1;
            if k == ch {
                down.push(sum / ch as f32, &mut out);
                sum = 0.0;
                k = 0;
            }
        }
        let _ = tx.send(out);
    };
    let err = |_| {};
    let conf = cfg.config();
    let s = match cfg.sample_format() {
        cpal::SampleFormat::F32 => dev.build_input_stream(
            &conf,
            move |d: &[f32], _: &_| feed(&mut d.iter().copied()),
            err,
            None,
        ),
        cpal::SampleFormat::I16 => dev.build_input_stream(
            &conf,
            move |d: &[i16], _: &_| feed(&mut d.iter().map(|&x| x as f32 / 32768.0)),
            err,
            None,
        ),
        cpal::SampleFormat::I32 => dev.build_input_stream(
            &conf,
            move |d: &[i32], _: &_| feed(&mut d.iter().map(|&x| x as f32 / 2147483648.0)),
            err,
            None,
        ),
        f => return Err(format!("Микрофон отдаёт звук в незнакомом виде ({f})")),
    }
    .map_err(mic_err)?;
    s.play().map_err(mic_err)?;
    Ok(s)
}

/// Слушать: `wake` — всё время (ждём «Глоу»), иначе одну фразу. События `voice` {gen, stage, …}:
/// listen, level (громкость 0…1), think, text, none (тишина), error.
#[tauri::command]
pub async fn voice_start(
    app: AppHandle,
    wake: bool,
    lang: String,
    prompt: String,
) -> Result<u32, String> {
    let path = model(&app).ok_or("нужна модель распознавания речи")?;
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::Builder::new()
        .name("glow-voice".into())
        .spawn(move || {
            let alive = || GEN.load(Ordering::SeqCst) == gen;
            let say = |v: serde_json::Value| {
                let mut v = v;
                v["gen"] = json!(gen);
                v["wake"] = json!(wake);
                let _ = app.emit("voice", v);
            };
            let (tx, rx) = mpsc::channel();
            let mut mic = match open_mic(tx.clone()) {
                Ok(s) => Some(s),
                Err(e) => return say(json!({ "stage": "error", "text": e })),
            };
            say(json!({ "stage": "listen" }));
            // Модель грузим, пока человек говорит: к концу фразы она уже готова.
            let load = {
                let path = path.clone();
                std::thread::spawn(move || {
                    let mut g = CTX.lock().unwrap_or_else(|e| e.into_inner());
                    if g.as_ref().map_or(true, |x| x.0 != path) {
                        *g = crate::asr::load_model(&path, false).ok().map(|c| (path, c));
                    }
                    g.is_some()
                })
            };
            let mut load = Some(load);
            let mut ph = Phrases::new(if wake { 6.0 } else { 9.0 });
            let mut wait = 0f32;
            let mut n = 0;
            while alive() {
                let pcm = match rx.recv_timeout(Duration::from_millis(400)) {
                    Ok(p) => p,
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        wait += 0.4;
                        if !wake && wait > 6.0 {
                            break;
                        }
                        continue;
                    }
                    Err(_) => break,
                };
                wait += pcm.len() as f32 / RATE as f32;
                let mut h = ph.push(&pcm);
                n += 1;
                if !wake && n % 3 == 0 {
                    say(json!({ "stage": "level", "level": (ph.level * 9.0).min(1.0) }));
                }
                if !wake && ph.buf.is_empty() && wait > 6.0 && matches!(h, Heard::Nothing) {
                    break;
                }
                if !wake && matches!(h, Heard::Long) {
                    break;
                }
                let Heard::Phrase(b) = std::mem::replace(&mut h, Heard::Nothing) else {
                    continue;
                };
                if !wake {
                    mic = None;
                    say(json!({ "stage": "think" }));
                }
                if let Some(l) = load.take() {
                    if !l.join().unwrap_or(false) {
                        return say(json!({ "stage": "error", "text": "Модель распознавания не открылась. Удали её и скачай заново" }));
                    }
                }
                let r = {
                    let g = CTX.lock().unwrap_or_else(|e| e.into_inner());
                    g.as_ref()
                        .map(|c| words(&c.1, &b, &lang, &prompt))
                        .unwrap_or_else(|| Err("модель закрыта".into()))
                };
                if !alive() {
                    return;
                }
                match r {
                    Ok(t) if !t.is_empty() => say(json!({ "stage": "text", "text": t })),
                    Ok(_) if !wake => say(json!({ "stage": "none" })),
                    Err(e) if !wake => say(json!({ "stage": "error", "text": e })),
                    _ => {}
                }
                if !wake {
                    return;
                }
                // Пока думали, накопилось старое: эхо собственной команды не слушаем.
                while rx.try_recv().is_ok() {}
                ph = Phrases::new(6.0);
            }
            drop(mic);
            if alive() && !wake {
                say(json!({ "stage": "none" }));
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(gen)
}

/// Выключить микрофон.
#[tauri::command]
pub fn voice_stop() {
    GEN.fetch_add(1, Ordering::SeqCst);
}

/// Освободить память модели (голосовое управление выключили).
#[tauri::command]
pub async fn voice_free() {
    GEN.fetch_add(1, Ordering::SeqCst);
    let _ = tauri::async_runtime::spawn_blocking(|| {
        *CTX.lock().unwrap_or_else(|e| e.into_inner()) = None;
    })
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_phrases() {
        let tone = |secs: f32, amp: f32| -> Vec<f32> {
            (0..(secs * RATE as f32) as usize)
                .map(|i| (i as f32 * 0.2).sin() * amp + ((i * 7919) % 97) as f32 * 1e-5)
                .collect()
        };
        let mut p = Phrases::new(4.0);
        let mut got = Vec::new();
        for part in [tone(1.0, 0.0), tone(1.2, 0.2), tone(1.0, 0.0), tone(0.06, 0.4), tone(1.0, 0.0), tone(7.0, 0.2), tone(1.0, 0.0), tone(0.8, 0.1), tone(1.0, 0.0)] {
            for c in part.chunks(700) {
                match p.push(c) {
                    Heard::Phrase(b) => got.push(b.len() as f32 / RATE as f32),
                    Heard::Long => got.push(-1.0),
                    Heard::Nothing => {}
                }
            }
        }
        // Фраза, щелчок пропущен, длинное отброшено, снова фраза.
        assert_eq!(got.len(), 3, "{got:?}");
        assert!(got[0] > 1.2 && got[0] < 2.6 && got[1] == -1.0 && got[2] > 0.8, "{got:?}");
    }

    /// GLOW_VOICE — папка с .wav, GLOW_WHISPER — модель.
    #[test]
    #[ignore]
    fn real_words() {
        let ctx = crate::asr::load_model(&std::env::var("GLOW_WHISPER").unwrap(), false).unwrap();
        let prompt = std::env::var("GLOW_PROMPT").unwrap_or_default();
        let mut l: Vec<_> = std::fs::read_dir(std::env::var("GLOW_VOICE").unwrap())
            .unwrap()
            .flatten()
            .map(|f| f.path())
            .filter(|p| p.extension().map_or(false, |e| e == "wav"))
            .collect();
        l.sort();
        for f in l {
            let mut pcm = vec![0.0; RATE / 2];
            crate::audio::pcm_mono(&f.to_string_lossy(), 0.0, RATE as u32, |c, _| {
                pcm.extend(c);
                true
            })
            .unwrap();
            pcm.resize(pcm.len() + RATE, 0.0);
            let mut p = Phrases::new(9.0);
            let t = std::time::Instant::now();
            match p.push(&pcm) {
                Heard::Phrase(b) => println!("{}: {:?} за {:?}", f.file_name().unwrap().to_string_lossy(), words(&ctx, &b, "ru", &prompt), t.elapsed()),
                _ => println!("{}: фраза не найдена", f.display()),
            }
        }
    }
}
