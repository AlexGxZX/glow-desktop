//! Звуковое ядро Glow (1.21): декодирование и вывод звука в Rust вместо движка браузера.
//!
//! Устройство:
//! - на каждый трек — свой поток декодера: файл → PCM → стерео → частота устройства,
//!   куски уходят в ограниченную очередь (около секунды вперёд);
//! - микшер в обратном вызове звуковой карты берёт куски текущего трека; кончился трек —
//!   в том же буфере продолжает следующий (переход без пауз до сэмпла) или смешивает их
//!   (кроссфейд);
//! - отвод для визуала — сразу после декодера, до эквалайзера; звук он не трогает;
//! - дальше эквалайзер, кроссфид, моно, баланс, ночной режим, лимитер, громкость (`dsp.rs`);
//! - умный кроссфейд (1.22): интерфейс передаёт, где начать переход (`xf_plan`) —
//!   по затуханию трека из волны (`wave.rs`) или 0 внутри альбома.
//!
//! Интерфейс управляет ядром командами `audio_*` и получает события
//! `audio-time`, `audio-advanced`, `audio-ended`, `audio-device`.

pub mod bpmkey;
mod decode;
mod dsd;
mod dsp;
mod ffmpeg;
pub mod hearing;
#[cfg(windows)]
mod mf;
mod pipeline;
pub mod vcore;
mod vis;
mod wave;
pub mod wavout;

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use pipeline::{Rs, Stretch, Trim, TEMPO, TRIM};

// ---------------- Поток декодера ----------------

struct Chunk {
    gen: u32,
    data: Vec<f32>,
    end: bool,
    /// Сколько кадров тишины в начале выброшено перед этим куском: время трека
    /// сдвигается на них, поэтому синхронный текст не съезжает.
    lead: u64,
    /// Скорость, с которой сделан кусок (1.27): кадр устройства = `tempo` кадров трека.
    tempo: f64,
}

#[derive(Default)]
struct Ctl {
    stop: AtomicBool,
    /// Запрос перемотки: (секунды, поколение). Куски старых поколений микшер выбрасывает.
    seek: Mutex<Option<(f64, u32)>>,
}

#[derive(Serialize, Clone, Default)]
pub struct Info {
    duration: f64,
    rate: u32,
    channels: usize,
    bits: u32,
    codec: String,
}

fn send(tx: &SyncSender<Chunk>, ctl: &Ctl, mut c: Chunk) -> bool {
    loop {
        match tx.try_send(c) {
            Ok(()) => return true,
            Err(TrySendError::Full(back)) => {
                if ctl.stop.load(Ordering::Relaxed) {
                    return false;
                }
                if ctl.seek.lock().unwrap().is_some() {
                    return true; // кусок устарел, перемотка разберётся
                }
                c = back;
                thread::sleep(Duration::from_millis(5));
            }
            Err(TrySendError::Disconnected(_)) => return false,
        }
    }
}

fn decode_loop(
    path: String,
    dev_rate: u32,
    tx: SyncSender<Chunk>,
    ctl: Arc<Ctl>,
    otx: mpsc::Sender<Result<Info, String>>,
) {
    let mut src = match decode::open(Path::new(&path)) {
        Ok(s) => s,
        Err(e) => {
            let _ = otx.send(Err(e));
            return;
        }
    };
    let sr = src.rate();
    let _ = otx.send(Ok(Info {
        duration: src
            .total_frames()
            .map_or(0.0, |t| t as f64 / sr.max(1) as f64),
        rate: sr,
        channels: src.channels(),
        bits: src.bits(),
        codec: src.codec(),
    }));
    let mut rs = Rs::new(sr, dev_rate);
    let mut stretch = Stretch::new(dev_rate);
    let mut gen = 0u32;
    let mut eof = false;
    let from_start = ctl.seek.lock().unwrap().is_none();
    let keep = crate::video::is_video_str(&path);
    let mut trim = Trim {
        keep,
        lead: from_start,
        held: Vec::new(),
        skipped: 0,
    };
    loop {
        if ctl.stop.load(Ordering::Relaxed) {
            return;
        }
        let req = ctl.seek.lock().unwrap().take();
        if let Some((secs, g)) = req {
            let _ = src.seek((secs.max(0.0) * sr as f64) as u64);
            rs.reset();
            stretch.reset();
            gen = g;
            eof = false;
            trim = Trim {
                keep,
                lead: false,
                held: Vec::new(),
                skipped: 0,
            };
        }
        if eof {
            thread::sleep(Duration::from_millis(15));
            continue;
        }
        // Скорость и «Чёткие диалоги» — только у звука видео (1.28.2: у него своё ядро).
        let want = if keep {
            TEMPO.load(Ordering::Relaxed) as f64 / 1000.0
        } else {
            1.0
        };
        if (want - stretch.tempo()).abs() > 1e-6 {
            stretch.set_tempo(want);
        }
        let tempo = stretch.tempo();
        match src.next_block() {
            Ok(Some(block)) => {
                let st = decode::to_stereo_d(
                    &block,
                    src.channels(),
                    keep && decode::DIALOG.load(Ordering::Relaxed),
                );
                let out = trim.feed(stretch.process(&rs.process(&st)), dev_rate);
                let lead = std::mem::take(&mut trim.skipped);
                if (!out.is_empty() || lead > 0)
                    && !send(
                        &tx,
                        &ctl,
                        Chunk {
                            gen,
                            data: out,
                            end: false,
                            lead,
                            tempo,
                        },
                    )
                {
                    return;
                }
            }
            other => {
                if let Err(e) = other {
                    eprintln!("glow audio: {path}: {e}");
                }
                let mut tail = stretch.process(&rs.flush());
                tail.extend(stretch.flush());
                let tail = trim.feed(tail, dev_rate);
                let lead = std::mem::take(&mut trim.skipped);
                if (!tail.is_empty() || lead > 0)
                    && !send(
                        &tx,
                        &ctl,
                        Chunk {
                            gen,
                            data: tail,
                            end: false,
                            lead,
                            tempo,
                        },
                    )
                {
                    return;
                }
                // Тишину в конце файла выбрасываем.
                if (!TRIM.load(Ordering::Relaxed) || keep) && !trim.held.is_empty() {
                    let h = std::mem::take(&mut trim.held);
                    if !send(
                        &tx,
                        &ctl,
                        Chunk {
                            gen,
                            data: h,
                            end: false,
                            lead: 0,
                            tempo,
                        },
                    ) {
                        return;
                    }
                }
                trim.held.clear();
                if !send(
                    &tx,
                    &ctl,
                    Chunk {
                        gen,
                        data: Vec::new(),
                        end: true,
                        lead: 0,
                        tempo,
                    },
                ) {
                    return;
                }
                eof = true;
            }
        }
    }
}

// ---------------- Голос (трек в микшере) ----------------

struct Voice {
    id: u64,
    rx: Receiver<Chunk>,
    ctl: Arc<Ctl>,
    buf: Vec<f32>,
    at: usize,
    gen: u32,
    /// Сколько кадров трека (в частоте устройства) уже сыграно; с 1.27 дробное — скорость.
    played: f64,
    /// Скорость текущего куска.
    tempo: f64,
    base: f64,
    ended: bool,
    gain: f32,
    duration: f64,
}

impl Drop for Voice {
    fn drop(&mut self) {
        self.ctl.stop.store(true, Ordering::Relaxed);
    }
}

impl Voice {
    fn spawn(
        id: u64,
        path: String,
        start: f64,
        gain: f32,
        dev_rate: u32,
    ) -> Result<(Voice, Info), String> {
        let (tx, rx) = mpsc::sync_channel::<Chunk>(64);
        let ctl = Arc::new(Ctl::default());
        if start > 0.0 {
            *ctl.seek.lock().unwrap() = Some((start, 0));
        }
        let (otx, orx) = mpsc::channel();
        let c2 = ctl.clone();
        thread::Builder::new()
            .name("glow-decode".into())
            .spawn(move || decode_loop(path, dev_rate, tx, c2, otx))
            .map_err(|e| e.to_string())?;
        let info = orx
            .recv_timeout(Duration::from_secs(15))
            .map_err(|_| "декодер не ответил".to_string())??;
        Ok((
            Voice {
                id,
                rx,
                ctl,
                buf: Vec::new(),
                at: 0,
                gen: 0,
                played: 0.0,
                tempo: 1.0,
                base: start.max(0.0),
                ended: false,
                gain,
                duration: info.duration,
            },
            info,
        ))
    }

    fn pos(&self, rate: u32) -> f64 {
        self.base + self.played / rate.max(1) as f64
    }

    fn seek(&mut self, secs: f64) {
        self.gen = self.gen.wrapping_add(1);
        *self.ctl.seek.lock().unwrap() = Some((secs, self.gen));
        self.buf.clear();
        self.at = 0;
        self.ended = false;
        self.played = 0.0;
        self.base = secs.max(0.0);
    }

    /// Пишет стерео-кадры в `out` (поверх). Возвращает число кадров; меньше — конец или
    /// данные ещё не готовы (тогда `ended` = false).
    fn pull(&mut self, out: &mut [f32]) -> usize {
        let frames = out.len() / 2;
        let mut w = 0;
        while w < frames {
            if self.at >= self.buf.len() {
                if self.ended {
                    break;
                }
                match self.rx.try_recv() {
                    Ok(c) => {
                        if c.gen != self.gen {
                            continue;
                        }
                        if c.end {
                            self.ended = true;
                            break;
                        }
                        self.played += c.lead as f64 * c.tempo;
                        self.tempo = c.tempo;
                        self.buf = c.data;
                        self.at = 0;
                    }
                    Err(mpsc::TryRecvError::Empty) => break,
                    Err(mpsc::TryRecvError::Disconnected) => {
                        self.ended = true;
                        break;
                    }
                }
                continue;
            }
            let n = ((self.buf.len() - self.at) / 2).min(frames - w);
            let g = self.gain;
            let src = &self.buf[self.at..self.at + n * 2];
            for (o, s) in out[w * 2..w * 2 + n * 2].iter_mut().zip(src) {
                *o = s * g;
            }
            self.at += n * 2;
            w += n;
            self.played += n as f64 * self.tempo;
        }
        w
    }
}

// ---------------- Микшер ----------------

enum Ev {
    Advanced(u64),
    Ended(u64),
    State,
}

struct Xf {
    old: Voice,
    len: u64,
    i: u64,
}

struct Mixer {
    rate: u32,
    cur: Option<Voice>,
    next: Option<Voice>,
    xf: Option<Xf>,
    paused: bool,
    finished: bool,
    looping: bool,
    crossfade: f64,
    /// Умный кроссфейд для перехода к `next`: (начало, длина) в секундах трека;
    /// длина 0 — без кроссфейда. None — по таймеру, за `crossfade` секунд до конца.
    xf_plan: Option<(f64, f64)>,
    volume: f32,
    vol_now: f32,
    vol_k: f32,
    muted: bool,
    fade: Option<(u64, u64)>,
    dsp: dsp::Dsp,
    /// Защита слуха (1.35): громкость на выходе.
    ear: hearing::Meter,
    tap: Vec<f32>,
    tap_at: usize,
    tmp: Vec<f32>,
    ev: mpsc::Sender<Ev>,
}

const TAP: usize = vis::N;

impl Mixer {
    fn new(ev: mpsc::Sender<Ev>) -> Self {
        let mut m = Mixer {
            rate: 48000,
            cur: None,
            next: None,
            xf: None,
            paused: true,
            finished: false,
            looping: false,
            crossfade: 0.0,
            xf_plan: None,
            volume: 0.64,
            vol_now: 0.64,
            vol_k: 0.0,
            muted: false,
            fade: None,
            dsp: dsp::Dsp::new(48000),
            ear: hearing::Meter::new(48000),
            tap: vec![0.0; TAP * 2],
            tap_at: 0,
            tmp: Vec::new(),
            ev,
        };
        m.set_rate(48000);
        m
    }

    fn set_rate(&mut self, rate: u32) {
        self.rate = rate;
        self.dsp.set_rate(rate);
        self.ear = hearing::Meter::new(rate);
        self.vol_k = (-1.0 / (0.015 * rate as f32)).exp();
    }

    fn playing(&self) -> bool {
        !self.paused && !self.finished && self.cur.is_some()
    }

    fn maybe_crossfade(&mut self) {
        if self.xf.is_some() || self.looping || self.crossfade <= 0.2 || self.next.is_none() {
            return;
        }
        let Some(cur) = self.cur.as_ref() else { return };
        let (start, end) = match self.xf_plan {
            // Внутри альбома или трек обрывается без затухания — стык без паузы.
            Some((_, len)) if len <= 0.2 => return,
            Some((s, len)) => (s, s + len),
            None => {
                if cur.duration <= 0.0 {
                    return;
                }
                let cf = self.crossfade.min(cur.duration / 3.0);
                if cf <= 0.2 {
                    return;
                }
                (cur.duration - cf, cur.duration)
            }
        };
        let pos = cur.pos(self.rate);
        let left = end - pos;
        if pos >= start && left > 0.05 {
            let old = self.cur.take().unwrap();
            let nx = self.next.take().unwrap();
            let _ = self.ev.send(Ev::Advanced(nx.id));
            self.cur = Some(nx);
            self.xf_plan = None;
            self.xf = Some(Xf {
                old,
                len: (left * self.rate as f64) as u64,
                i: 0,
            });
        }
    }

    fn render(&mut self, out: &mut [f32]) {
        out.iter_mut().for_each(|v| *v = 0.0);
        if !self.playing() {
            self.tap.iter_mut().for_each(|v| *v = 0.0);
            return;
        }
        self.maybe_crossfade();
        let frames = out.len() / 2;
        let mut done = 0;
        while done < frames {
            let Some(cur) = self.cur.as_mut() else { break };
            let w = cur.pull(&mut out[done * 2..]);
            done += w;
            if done >= frames {
                break;
            }
            if !cur.ended {
                break; // данные ещё не готовы — тишина до конца буфера
            }
            if self.looping {
                cur.seek(0.0);
                break;
            }
            if let Some(nx) = self.next.take() {
                // Без паузы: следующий трек продолжает этот же буфер.
                let _ = self.ev.send(Ev::Advanced(nx.id));
                self.cur = Some(nx);
                self.xf_plan = None;
                continue;
            }
            self.finished = true;
            let _ = self.ev.send(Ev::Ended(cur.id));
            break;
        }
        if let Some(xf) = self.xf.as_mut() {
            if self.tmp.len() < out.len() {
                self.tmp.resize(out.len(), 0.0);
            }
            let tmp = &mut self.tmp[..out.len()];
            tmp.iter_mut().for_each(|v| *v = 0.0);
            let w = xf.old.pull(tmp);
            for k in 0..frames {
                let g = ((xf.i + k as u64) as f32 / xf.len.max(1) as f32).min(1.0);
                out[k * 2] = out[k * 2] * g + tmp[k * 2] * (1.0 - g);
                out[k * 2 + 1] = out[k * 2 + 1] * g + tmp[k * 2 + 1] * (1.0 - g);
            }
            xf.i += frames as u64;
            if xf.i >= xf.len || (w < frames && xf.old.ended) {
                self.xf = None;
            }
        }
        // Отвод для визуала: сразу после декодера, до эквалайзера.
        for f in out.chunks_exact(2) {
            self.tap[self.tap_at * 2] = f[0];
            self.tap[self.tap_at * 2 + 1] = f[1];
            self.tap_at = (self.tap_at + 1) % TAP;
        }
        self.dsp.process(out);
        let target = if self.muted { 0.0 } else { self.volume };
        let k = self.vol_k;
        for f in out.chunks_exact_mut(2) {
            self.vol_now = target + k * (self.vol_now - target);
            let mut g = self.vol_now;
            if let Some((left, total)) = self.fade.as_mut() {
                g *= *left as f32 / (*total).max(1) as f32;
                *left = left.saturating_sub(1);
            }
            f[0] = (f[0] * g).clamp(-1.0, 1.0);
            f[1] = (f[1] * g).clamp(-1.0, 1.0);
        }
        self.ear.feed(out);
        if let Some((0, _)) = self.fade {
            self.fade = None;
            self.paused = true;
            let _ = self.ev.send(Ev::State);
        }
    }

    fn tap_snapshot(&self) -> Vec<f32> {
        let mut v = Vec::with_capacity(TAP * 2);
        for i in 0..TAP {
            let j = (self.tap_at + i) % TAP;
            v.push(self.tap[j * 2]);
            v.push(self.tap[j * 2 + 1]);
        }
        v
    }
}

// ---------------- Устройство вывода ----------------

enum HostCmd {
    Open(String, mpsc::Sender<Result<DeviceInfo, String>>),
}

#[derive(Serialize, Clone, Default)]
pub struct DeviceInfo {
    name: String,
    rate: u32,
    channels: u16,
    lost: bool,
}

struct Engine {
    mixer: Arc<Mutex<Mixer>>,
    host: Mutex<mpsc::Sender<HostCmd>>,
    vis: Mutex<vis::Analyzer>,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static ENGINE: OnceLock<Engine> = OnceLock::new();

pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

fn emit<S: Serialize + Clone>(name: &str, payload: S) {
    if let Some(app) = APP.get() {
        let _ = app.emit(name, payload);
    }
}

fn engine() -> &'static Engine {
    ENGINE.get_or_init(|| {
        let (ev_tx, ev_rx) = mpsc::channel::<Ev>();
        let mixer = Arc::new(Mutex::new(Mixer::new(ev_tx)));
        let lost = Arc::new(AtomicBool::new(false));
        let (htx, hrx) = mpsc::channel::<HostCmd>();
        let (m2, l2) = (mixer.clone(), lost.clone());
        thread::Builder::new()
            .name("glow-audio-host".into())
            .spawn(move || host_loop(hrx, m2, l2))
            .expect("audio host");
        let m3 = mixer.clone();
        thread::Builder::new()
            .name("glow-audio-events".into())
            .spawn(move || event_loop(ev_rx, m3))
            .expect("audio events");
        Engine {
            mixer,
            host: Mutex::new(htx),
            vis: Mutex::new(vis::Analyzer::new()),
        }
    })
}

#[derive(Serialize, Clone)]
struct TimeEv {
    id: u64,
    t: f64,
    playing: bool,
}

#[derive(Serialize, Clone)]
struct IdEv {
    id: u64,
}

fn event_loop(rx: Receiver<Ev>, mixer: Arc<Mutex<Mixer>>) {
    let mut last_playing = false;
    loop {
        match rx.recv_timeout(Duration::from_millis(40)) {
            Ok(Ev::Advanced(id)) => emit("audio-advanced", IdEv { id }),
            Ok(Ev::Ended(id)) => emit("audio-ended", IdEv { id }),
            Ok(Ev::State) => emit("audio-state", ()),
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
        let snap = {
            let m = mixer.lock().unwrap();
            m.cur.as_ref().map(|c| (c.id, c.pos(m.rate), m.playing()))
        };
        if let Some((id, t, playing)) = snap {
            if playing || last_playing {
                emit("audio-time", TimeEv { id, t, playing });
            }
            last_playing = playing;
        }
    }
}

fn find_device(host: &cpal::Host, name: &str) -> Option<cpal::Device> {
    if !name.is_empty() {
        if let Ok(mut it) = host.output_devices() {
            if let Some(d) = it.find(|d| d.name().map_or(false, |n| n == name)) {
                return Some(d);
            }
        }
    }
    host.default_output_device()
}

fn build_stream(
    name: &str,
    mixer: &Arc<Mutex<Mixer>>,
    lost: &Arc<AtomicBool>,
) -> Result<(cpal::Stream, DeviceInfo), String> {
    let host = cpal::default_host();
    let dev = find_device(&host, name).ok_or("нет устройства вывода")?;
    let cfg = dev.default_output_config().map_err(|e| e.to_string())?;
    let rate = cfg.sample_rate().0;
    let ch = cfg.channels() as usize;
    {
        let mut m = mixer.lock().unwrap();
        // Голоса декодированы под прежнюю частоту — интерфейс перезапустит трек с того же места.
        m.cur = None;
        m.next = None;
        m.xf = None;
        m.set_rate(rate);
    }
    let config: cpal::StreamConfig = cfg.clone().into();
    let l2 = lost.clone();
    let err = move |e: cpal::StreamError| {
        eprintln!("glow audio stream: {e}");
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
    let info = DeviceInfo {
        name: dev.name().unwrap_or_default(),
        rate,
        channels: ch as u16,
        lost: false,
    };
    Ok((stream, info))
}

fn host_loop(rx: Receiver<HostCmd>, mixer: Arc<Mutex<Mixer>>, lost: Arc<AtomicBool>) {
    let mut stream: Option<cpal::Stream> = None;
    let mut want = String::new();
    loop {
        match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(HostCmd::Open(name, reply)) => {
                stream = None;
                want = name;
                lost.store(false, Ordering::Relaxed);
                let r = build_stream(&want, &mixer, &lost).map(|(s, info)| {
                    stream = Some(s);
                    info
                });
                let _ = reply.send(r);
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                // Устройство пропало (наушники выдернули) — открываем снова, по умолчанию.
                if stream.is_some() && lost.swap(false, Ordering::Relaxed) {
                    stream = None;
                    if let Ok((s, mut info)) = build_stream(&want, &mixer, &lost) {
                        stream = Some(s);
                        info.lost = true;
                        emit("audio-device", info);
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// Устройство, которое выбрала музыка ('' — по умолчанию): ядро видео выводит туда же.
static DEVICE: Mutex<String> = Mutex::new(String::new());

fn device_name() -> String {
    DEVICE.lock().unwrap().clone()
}

fn open_device(name: &str) -> Result<DeviceInfo, String> {
    *DEVICE.lock().unwrap() = name.to_string();
    vcore::reopen();
    let (tx, rx) = mpsc::channel();
    engine()
        .host
        .lock()
        .unwrap()
        .send(HostCmd::Open(name.to_string(), tx))
        .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(10))
        .map_err(|_| "устройство не ответило".to_string())?
}

/// Трек играет ядро (а не старый движок браузера): только тогда быстрые действия трогают ядро.
static OWNER: AtomicBool = AtomicBool::new(false);

/// Окно перевело трек на старый движок (Opus/WebM, настройка «Браузер»).
#[tauri::command]
pub fn audio_owner(rust: bool) {
    OWNER.store(rust, Ordering::Relaxed);
}

/// Быстрые действия (1.25.1) с клавиш, геймпада и кнопок Windows — сразу в ядре, не дожидаясь окна.
/// Окно Glow за игрой Windows и WebView2 притормаживают, и пауза могла приходить с опозданием
/// или теряться. Возвращает, что сделано (`did-…` для окна: всплывашка, кнопки, настройки),
/// или None — тогда действие выполняет окно, как раньше.
pub fn quick(action: &str) -> Option<String> {
    if !OWNER.load(Ordering::Relaxed) {
        return None;
    }
    let e = ENGINE.get()?;
    let mut m = e.mixer.lock().ok()?;
    m.cur.as_ref()?;
    if m.finished {
        return None;
    }
    let did = match action {
        "play" | "resume" | "pause" => {
            let pause = match action {
                "play" => !m.paused,
                "pause" => true,
                _ => false,
            };
            if pause == m.paused {
                return Some(if pause { "did-pause" } else { "did-play" }.into());
            }
            m.paused = pause;
            m.xf = None;
            m.fade = None;
            if pause { "did-pause" } else { "did-play" }.to_string()
        }
        "next" => {
            // Только если следующий трек уже подготовлен (gapless/кроссфейд) и нет повтора трека.
            if m.looping {
                return None;
            }
            let nx = m.next.take()?;
            let _ = m.ev.send(Ev::Advanced(nx.id));
            m.cur = Some(nx);
            m.xf = None;
            m.xf_plan = None;
            m.fade = None;
            m.paused = false;
            "did-next".into()
        }
        "volup" | "voldown" => {
            let ui = m.volume.max(0.0).sqrt();
            let d = if action == "volup" { 0.05 } else { -0.05 };
            let v = ((ui + d) * 100.0).round().clamp(0.0, 100.0) / 100.0;
            m.volume = v * v;
            if v > 0.0 {
                m.muted = false;
            }
            format!("did-vol:{v}")
        }
        "mute" => {
            m.muted = !m.muted;
            format!("did-mute:{}", if m.muted { 1 } else { 0 })
        }
        _ => return None,
    };
    let _ = m.ev.send(Ev::State);
    Some(did)
}

fn mixer() -> std::sync::MutexGuard<'static, Mixer> {
    engine().mixer.lock().unwrap()
}

// ---------------- Команды ----------------

#[derive(Serialize)]
pub struct Devices {
    list: Vec<String>,
    default: String,
}

#[tauri::command]
pub async fn audio_devices() -> Devices {
    tauri::async_runtime::spawn_blocking(|| {
        let host = cpal::default_host();
        let list = host
            .output_devices()
            .map(|it| it.filter_map(|d| d.name().ok()).collect())
            .unwrap_or_default();
        let default = host
            .default_output_device()
            .and_then(|d| d.name().ok())
            .unwrap_or_default();
        Devices { list, default }
    })
    .await
    .unwrap_or(Devices {
        list: Vec::new(),
        default: String::new(),
    })
}

/// Открыть устройство ('' — системное по умолчанию). Текущий трек после этого надо загрузить заново.
#[tauri::command]
pub async fn audio_open(device: String) -> Result<DeviceInfo, String> {
    tauri::async_runtime::spawn_blocking(move || open_device(&device))
        .await
        .map_err(|e| e.to_string())?
}

fn rate_now() -> u32 {
    mixer().rate
}

#[tauri::command]
pub async fn audio_load(
    id: u64,
    path: String,
    start: f64,
    play: bool,
    gain: f32,
    duration: Option<f64>,
) -> Result<Info, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (mut v, info) = Voice::spawn(id, path, start, gain, rate_now())?;
        // Длина из медиатеки, если сам файл её не сообщает (MP3 без заголовка Xing) — нужна кроссфейду.
        if v.duration <= 0.0 {
            v.duration = duration.unwrap_or(0.0);
        }
        let mut m = mixer();
        m.xf = None;
        m.next = None;
        m.xf_plan = None;
        m.cur = Some(v);
        m.finished = false;
        m.fade = None;
        m.paused = !play;
        let _ = m.ev.send(Ev::State);
        OWNER.store(true, Ordering::Relaxed);
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Подготовить следующий трек: он декодируется заранее и начнётся без паузы.
#[tauri::command]
pub async fn audio_prepare(
    id: u64,
    path: Option<String>,
    gain: f32,
    duration: Option<f64>,
) -> Result<Option<Info>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = path else {
            let mut m = mixer();
            m.next = None;
            m.xf_plan = None;
            return Ok(None);
        };
        if mixer().next.as_ref().map_or(false, |n| n.id == id) {
            return Ok(None);
        }
        let (mut v, info) = Voice::spawn(id, path, 0.0, gain, rate_now())?;
        if v.duration <= 0.0 {
            v.duration = duration.unwrap_or(0.0);
        }
        let mut m = mixer();
        m.next = Some(v);
        m.xf_plan = None;
        Ok(Some(info))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn audio_play() {
    let mut m = mixer();
    if m.finished {
        if let Some(c) = m.cur.as_mut() {
            c.seek(0.0);
        }
        m.finished = false;
    }
    m.paused = false;
    m.fade = None;
    let _ = m.ev.send(Ev::State);
}

#[tauri::command]
pub fn audio_pause() {
    let mut m = mixer();
    m.paused = true;
    m.xf = None;
    m.fade = None;
    let _ = m.ev.send(Ev::State);
}

#[tauri::command]
pub fn audio_seek(sec: f64) {
    let mut m = mixer();
    m.xf = None;
    m.finished = false;
    if let Some(c) = m.cur.as_mut() {
        c.seek(sec.max(0.0));
    }
}

#[tauri::command]
pub fn audio_stop() {
    let mut m = mixer();
    m.paused = true;
    m.xf = None;
    m.fade = None;
    if let Some(c) = m.cur.as_mut() {
        c.seek(0.0);
    }
    let _ = m.ev.send(Ev::State);
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct AudioParams {
    volume: Option<f32>,
    muted: Option<bool>,
    /// Параметрический эквалайзер: все полосы (профиль наушников + свои) по порядку.
    eq: Option<Vec<dsp::EqBand>>,
    preamp: Option<f64>,
    balance: Option<f64>,
    limiter: Option<bool>,
    crossfade: Option<f64>,
    looping: Option<bool>,
    trim_silence: Option<bool>,
    mono: Option<bool>,
    /// Кроссфид: 0 — выкл, 1…3 — сила.
    crossfeed: Option<u8>,
    night: Option<bool>,
    /// Умный кроссфейд к подготовленному треку: [начало, длина] в секундах, [] — по таймеру.
    xf_plan: Option<Vec<f64>>,
    /// Громкость ReplayGain текущего трека (множитель).
    gain: Option<f32>,
    /// Скорость без смены тона, 0.25…4 (1.27, видео). Интерфейс после смены делает seek.
    tempo: Option<f64>,
    /// «Чёткие диалоги» (1.27): центр громче при сведении 5.1, речь вперёд в стерео.
    dialog: Option<bool>,
}

#[tauri::command]
pub fn audio_set(p: AudioParams) {
    vcore::mirror(&p);
    let mut m = mixer();
    if let Some(v) = p.volume {
        m.volume = v.clamp(0.0, 1.0);
    }
    if let Some(v) = p.muted {
        m.muted = v;
    }
    if let Some(v) = p.eq {
        m.dsp.set_eq(&v);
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
    if let Some(v) = p.crossfade {
        m.crossfade = v.max(0.0);
    }
    if let Some(v) = p.looping {
        m.looping = v;
    }
    if let Some(v) = p.mono {
        m.dsp.set_mono(v);
    }
    if let Some(v) = p.crossfeed {
        m.dsp.set_crossfeed(v);
    }
    if let Some(v) = p.night {
        m.dsp.set_night(v);
    }
    if let Some(v) = p.xf_plan {
        m.xf_plan = match v.as_slice() {
            [s, l] if s.is_finite() && l.is_finite() => Some((s.max(0.0), l.max(0.0))),
            _ => None,
        };
    }
    if let Some(v) = p.trim_silence {
        TRIM.store(v, Ordering::Relaxed);
    }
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
    }
    if let Some(v) = p.gain {
        if let Some(c) = m.cur.as_mut() {
            c.gain = v;
        }
    }
}

/// Плавно затихнуть за `secs` и встать на паузу (таймер сна).
#[tauri::command]
pub fn audio_fade_out(secs: f64) {
    let mut m = mixer();
    let n = (secs.max(0.1) * m.rate as f64) as u64;
    m.fade = Some((n, n));
}

#[tauri::command]
pub fn audio_vis() -> vis::VisFrame {
    let e = engine();
    let (snap, rate, playing) = {
        let m = e.mixer.lock().unwrap();
        (m.tap_snapshot(), m.rate, m.playing())
    };
    let mut a = e.vis.lock().unwrap();
    if !playing {
        a.reset();
        return vis::VisFrame {
            rate,
            ..Default::default()
        };
    }
    a.frame(&snap, rate)
}

/// Громкость трека по EBU R128 (как ReplayGain 2: цель −18 LUFS). Считается в фоне,
/// читает все форматы ядра. Возвращает поправку в дБ.
#[tauri::command]
pub async fn audio_loudness(path: String) -> Result<Option<f64>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut src = decode::open(Path::new(&path))?;
        let rate = src.rate();
        let mut m = ebur128::EbuR128::new(2, rate, ebur128::Mode::I).map_err(|e| e.to_string())?;
        while let Some(b) = src.next_block()? {
            let st = decode::to_stereo(&b, src.channels());
            m.add_frames_f32(&st).map_err(|e| e.to_string())?;
        }
        let l = m.loudness_global().map_err(|e| e.to_string())?;
        if !l.is_finite() || l < -70.0 {
            return Ok(None);
        }
        Ok(Some(((-18.0 - l) * 100.0).round() / 100.0))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Волна трека для полосы перемотки и разметка конца для умного кроссфейда (из кэша или
/// посчитать в фоне).
#[tauri::command]
pub async fn audio_wave(app: AppHandle, path: String) -> Result<wave::Wave, String> {
    let dir = crate::data_dir(&app).join("waves");
    tauri::async_runtime::spawn_blocking(move || wave::get(&dir, &path))
        .await
        .map_err(|e| e.to_string())?
}

/// Длительность и параметры файла, если теги его не описали (DSD, WMA).
pub fn probe(path: &Path) -> Option<Info> {
    let s = decode::open(path).ok()?;
    let rate = s.rate();
    Some(Info {
        duration: s
            .total_frames()
            .map_or(0.0, |t| t as f64 / rate.max(1) as f64),
        rate: if s.bits() == 1 { rate * 8 } else { rate },
        channels: s.channels(),
        bits: s.bits(),
        codec: s.codec(),
    })
}

impl Info {
    pub fn duration(&self) -> f64 {
        self.duration
    }
    pub fn rate(&self) -> u32 {
        self.rate
    }
    pub fn channels(&self) -> usize {
        self.channels
    }
    pub fn bits(&self) -> u32 {
        self.bits
    }
    pub fn codec(&self) -> &str {
        &self.codec
    }
}

/// Звук файла моно с частотой `rate_out` от `start` секунд, кусками (1.28, распознавание речи).
/// `f` получает кусок и позицию его начала в секундах; false — хватит.
pub fn pcm_mono(
    path: &str,
    start: f64,
    rate_out: u32,
    mut f: impl FnMut(Vec<f32>, f64) -> bool,
) -> Result<(), String> {
    let mut src = decode::open(Path::new(path))?;
    let sr = src.rate();
    if start > 0.0 {
        src.seek((start * sr as f64) as u64)?;
    }
    let mut rs = Rs::new(sr, rate_out);
    let mut at = start.max(0.0);
    loop {
        // 1.28.2: конец файла — только когда декодер сказал «всё». Пустой выход ресемплера
        // (он копит вход и в начале отдаёт задержку) раньше принимался за конец: распознавание
        // останавливалось на первом куске, и субтитров не было.
        let (st, done) = match src.next_block()? {
            Some(block) => (
                rs.process(&decode::to_stereo(&block, src.channels())),
                false,
            ),
            None => (rs.flush(), true),
        };
        if !st.is_empty() {
            let mono: Vec<f32> = st.chunks_exact(2).map(|c| (c[0] + c[1]) * 0.5).collect();
            let n = mono.len();
            if !f(mono, at) {
                return Ok(());
            }
            at += n as f64 / rate_out as f64;
        }
        if done {
            return Ok(());
        }
    }
}
