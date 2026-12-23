//! Отдельное ядро для звука видео (1.28.2).
//!
//! Свой поток вывода на то же устройство, что и музыка, свой маленький микшер (один голос,
//! без кроссфейда и следующего трека) и свои события `vaudio-time`, `vaudio-ended`,
//! `vaudio-device`. Музыкальный микшер видео не трогает вовсе: музыка остаётся на своём
//! месте (на паузе), а Windows сама смешивает два потока.
//! Эквалайзер, громкость, моно, кроссфид и ночной режим берутся из настроек музыки
//! (`mirror` из `audio_set`), «Чёткие диалоги» и скорость — только для видео.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use cpal::traits::{DeviceTrait, StreamTrait};
use serde::{Deserialize, Serialize};

use super::pipeline::TEMPO;
use super::{decode, dsp, emit, find_device, AudioParams, IdEv, Info, TimeEv, Voice};

struct VMixer {
    rate: u32,
    cur: Option<Voice>,
    paused: bool,
    finished: bool,
    ended_sent: bool,
    volume: f32,
    vol_now: f32,
    vol_k: f32,
    muted: bool,
    dsp: dsp::Dsp,
    ear: super::hearing::Meter,
    /// Ночной режим из настроек музыки; «Чёткие диалоги» включают его и без них.
    night_user: bool,
    dialog: bool,
}

impl VMixer {
    fn set_rate(&mut self, rate: u32) {
        self.rate = rate;
        self.dsp.set_rate(rate);
        self.ear = super::hearing::Meter::new(rate);
        self.vol_k = (-1.0 / (0.015 * rate as f32)).exp();
    }

    fn playing(&self) -> bool {
        !self.paused && !self.finished && self.cur.is_some()
    }

    fn render(&mut self, out: &mut [f32]) {
        out.iter_mut().for_each(|v| *v = 0.0);
        if !self.playing() {
            // Как у музыки: громкость, сменённая на паузе, не доезжает по звуку (1.40.3).
            self.vol_now = if self.muted { 0.0 } else { self.volume };
            self.dsp.settle();
            return;
        }
        let frames = out.len() / 2;
        if let Some(cur) = self.cur.as_mut() {
            let w = cur.pull(out);
            if w < frames && cur.ended {
                self.finished = true;
            }
        }
        self.dsp.process(out);
        let target = if self.muted { 0.0 } else { self.volume };
        let k = self.vol_k;
        for f in out.chunks_exact_mut(2) {
            self.vol_now = target + k * (self.vol_now - target);
            let g = self.vol_now;
            f[0] = (f[0] * g).clamp(-1.0, 1.0);
            f[1] = (f[1] * g).clamp(-1.0, 1.0);
        }
        self.ear.feed(out);
    }
}

struct VCore {
    mixer: Arc<Mutex<VMixer>>,
    stop: Arc<AtomicBool>,
}

static VC: Mutex<Option<VCore>> = Mutex::new(None);
/// Музыка сменила устройство вывода — видео переходит на него же.
static REOPEN: AtomicBool = AtomicBool::new(false);

fn build(
    name: &str,
    mixer: &Arc<Mutex<VMixer>>,
    lost: &Arc<AtomicBool>,
) -> Result<(cpal::Stream, u32), String> {
    let host = cpal::default_host();
    let dev = find_device(&host, name).ok_or("нет устройства вывода")?;
    let cfg = dev.default_output_config().map_err(|e| e.to_string())?;
    let rate = cfg.sample_rate().0;
    let ch = cfg.channels() as usize;
    {
        let mut m = mixer.lock().unwrap();
        if m.rate != rate {
            // Голос декодирован под прежнюю частоту — интерфейс загрузит звук видео заново.
            m.cur = None;
        }
        m.set_rate(rate);
    }
    let config: cpal::StreamConfig = cfg.clone().into();
    let l2 = lost.clone();
    let err = move |e: cpal::StreamError| {
        eprintln!("glow video audio stream: {e}");
        l2.store(true, Ordering::Relaxed);
    };
    macro_rules! build {
        ($t:ty, $conv:expr) => {{
            let m = mixer.clone();
            let mut st: Vec<f32> = Vec::new();
            dev.build_output_stream(
                &config,
                move |data: &mut [$t], _| {
                    let frames = data.len() / ch.max(1);
                    if st.len() < frames * 2 {
                        st.resize(frames * 2, 0.0);
                    }
                    let buf = &mut st[..frames * 2];
                    match m.lock() {
                        Ok(mut mx) => mx.render(buf),
                        Err(_) => buf.iter_mut().for_each(|v| *v = 0.0),
                    }
                    for (i, fr) in data.chunks_exact_mut(ch.max(1)).enumerate() {
                        let (l, r) = (buf[i * 2], buf[i * 2 + 1]);
                        if ch == 1 {
                            fr[0] = $conv((l + r) * 0.5);
                        } else {
                            fr[0] = $conv(l);
                            fr[1] = $conv(r);
                            for v in fr.iter_mut().skip(2) {
                                *v = $conv(0.0);
                            }
                        }
                    }
                },
                err,
                None,
            )
        }};
    }
    let stream = match cfg.sample_format() {
        cpal::SampleFormat::F32 => build!(f32, |v: f32| v),
        cpal::SampleFormat::I16 => build!(i16, |v: f32| (v * 32767.0) as i16),
        cpal::SampleFormat::U16 => build!(u16, |v: f32| ((v * 0.5 + 0.5) * 65535.0) as u16),
        cpal::SampleFormat::I32 => build!(i32, |v: f32| (v as f64 * 2147483647.0) as i32),
        f => return Err(format!("формат {f:?} не поддерживается")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok((stream, rate))
}

#[derive(Serialize, Clone)]
struct DevEv {
    rate: u32,
}

/// Поток ядра видео: держит поток вывода, раз в 40 мс шлёт время, следит за устройством.
fn run(
    mixer: Arc<Mutex<VMixer>>,
    stop: Arc<AtomicBool>,
    ready: std::sync::mpsc::Sender<Result<u32, String>>,
) {
    let lost = Arc::new(AtomicBool::new(false));
    let mut stream = match build(&super::device_name(), &mixer, &lost) {
        Ok((s, rate)) => {
            let _ = ready.send(Ok(rate));
            Some(s)
        }
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };
    let mut last_playing = false;
    while !stop.load(Ordering::Relaxed) {
        thread::sleep(Duration::from_millis(40));
        if lost.swap(false, Ordering::Relaxed) || REOPEN.swap(false, Ordering::Relaxed) {
            stream = None;
            let had = mixer.lock().unwrap().cur.is_some();
            if let Ok((s, rate)) = build(&super::device_name(), &mixer, &lost) {
                stream = Some(s);
                if had && mixer.lock().unwrap().cur.is_none() {
                    emit("vaudio-device", DevEv { rate });
                }
            }
        }
        let (snap, ended) = {
            let mut m = mixer.lock().unwrap();
            let snap = m.cur.as_ref().map(|c| (c.id, c.pos(m.rate), m.playing()));
            let ended = if m.finished && !m.ended_sent {
                m.ended_sent = true;
                m.cur.as_ref().map(|c| c.id)
            } else {
                None
            };
            (snap, ended)
        };
        if let Some((id, t, playing)) = snap {
            if playing || last_playing {
                emit("vaudio-time", TimeEv { id, t, playing });
            }
            last_playing = playing;
        }
        if let Some(id) = ended {
            emit("vaudio-ended", IdEv { id });
        }
    }
    drop(stream);
}

/// Открыть ядро видео (если ещё не открыто) с настройками звука музыки.
fn open() -> Result<(Arc<Mutex<VMixer>>, u32), String> {
    let mut vc = VC.lock().unwrap();
    if let Some(c) = vc.as_ref() {
        let rate = c.mixer.lock().unwrap().rate;
        return Ok((c.mixer.clone(), rate));
    }
    let mixer = {
        let m = super::mixer();
        let night_user = m.dsp.night_on();
        let mut d = m.dsp.copy_settings(m.rate);
        d.set_night(night_user);
        let mut v = VMixer {
            rate: m.rate,
            cur: None,
            paused: true,
            finished: false,
            ended_sent: false,
            volume: m.volume,
            vol_now: if m.muted { 0.0 } else { m.volume },
            vol_k: 0.0,
            muted: m.muted,
            dsp: d,
            ear: super::hearing::Meter::new(m.rate),
            night_user,
            dialog: false,
        };
        v.set_rate(m.rate);
        Arc::new(Mutex::new(v))
    };
    super::yield_device();
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = std::sync::mpsc::channel();
    let (m2, s2) = (mixer.clone(), stop.clone());
    REOPEN.store(false, Ordering::Relaxed);
    thread::Builder::new()
        .name("glow-video-audio".into())
        .spawn(move || run(m2, s2, tx))
        .map_err(|e| e.to_string())?;
    let rate = rx
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| "устройство не ответило".to_string())??;
    *vc = Some(VCore {
        mixer: mixer.clone(),
        stop,
    });
    Ok((mixer, rate))
}

fn with<R>(f: impl FnOnce(&mut VMixer) -> R) -> Option<R> {
    let vc = VC.lock().unwrap();
    let c = vc.as_ref()?;
    let mut m = c.mixer.lock().unwrap();
    Some(f(&mut m))
}

/// Настройки звука музыки (громкость, эквалайзер, моно, кроссфид, ночь) — и для видео.
pub(super) fn mirror(p: &AudioParams) {
    with(|m| {
        if let Some(v) = p.volume {
            m.volume = v.clamp(0.0, 1.0);
        }
        if let Some(v) = p.muted {
            m.muted = v;
        }
        if let Some(v) = p.eq.as_ref() {
            m.dsp.set_eq(v);
        }
        if let Some(v) = p.preamp {
            m.dsp.set_preamp(v);
        }
        if let Some(v) = p.balance {
            m.dsp.set_balance(v);
        }
        if let Some(v) = p.limiter {
            m.dsp.set_limiter(v);
        }
        if let Some(v) = p.mono {
            m.dsp.set_mono(v);
        }
        if let Some(v) = p.crossfeed {
            m.dsp.set_crossfeed(v);
        }
        if let Some(v) = p.night {
            m.night_user = v;
            let on = v || m.dialog;
            m.dsp.set_night(on);
        }
    });
}

/// Музыка перешла на другое устройство — видео тоже.
pub(super) fn reopen() {
    if VC.lock().unwrap().is_some() {
        REOPEN.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn vaudio_load(
    id: u64,
    path: String,
    start: f64,
    duration: Option<f64>,
) -> Result<Info, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (mixer, rate) = open()?;
        let (mut v, info) = Voice::spawn(id, path, start, 1.0, rate)?;
        if v.duration <= 0.0 {
            v.duration = duration.unwrap_or(0.0);
        }
        let mut m = mixer.lock().unwrap();
        m.cur = Some(v);
        m.paused = true;
        m.finished = false;
        m.ended_sent = false;
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn vaudio_play() {
    with(|m| {
        if m.finished {
            if let Some(c) = m.cur.as_mut() {
                c.seek(0.0);
            }
            m.finished = false;
            m.ended_sent = false;
        }
        m.paused = false;
    });
}

#[tauri::command]
pub fn vaudio_pause() {
    with(|m| m.paused = true);
}

#[tauri::command]
pub fn vaudio_seek(sec: f64) {
    with(|m| {
        m.finished = false;
        m.ended_sent = false;
        if let Some(c) = m.cur.as_mut() {
            c.seek(sec.max(0.0));
        }
    });
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct VParams {
    /// Скорость без смены тона, 0.25…4. Интерфейс после смены делает seek.
    tempo: Option<f64>,
    /// «Чёткие диалоги»: центр 5.1 громче, речь вперёд + ночной компрессор.
    dialog: Option<bool>,
}

#[tauri::command]
pub fn vaudio_set(p: VParams) {
    if let Some(v) = p.tempo {
        if v.is_finite() {
            TEMPO.store(
                (v.clamp(0.25, 4.0) * 1000.0).round() as u32,
                Ordering::Relaxed,
            );
        }
    }
    if let Some(v) = p.dialog {
        decode::DIALOG.store(v, Ordering::Relaxed);
        with(|m| {
            m.dialog = v;
            let on = v || m.night_user;
            m.dsp.set_night(on);
        });
    }
}

/// Видео закрыто: голос и поток вывода уходят, музыка остаётся как была.
#[tauri::command]
pub fn vaudio_close() {
    if let Some(c) = VC.lock().unwrap().take() {
        c.stop.store(true, Ordering::Relaxed);
        c.mixer.lock().unwrap().cur = None;
    }
    TEMPO.store(1000, Ordering::Relaxed);
    decode::DIALOG.store(false, Ordering::Relaxed);
}
