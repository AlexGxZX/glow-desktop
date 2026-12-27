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
//!   по затуханию трека из волны (`wave.rs`) или 0 внутри альбома;
//! - диджей (1.39): переход по долям и фразам — `dj.rs`, по картам треков из `structure.rs`.
//!
//! Интерфейс управляет ядром командами `audio_*` и получает события
//! `audio-time`, `audio-advanced`, `audio-ended`, `audio-device`.

pub mod bpmkey;
pub mod decode;
mod dj;
mod dsd;
mod dsp;
pub mod duck;
#[cfg_attr(not(windows), allow(dead_code))]
mod exclusive;
mod ffmpeg;
pub mod hearing;
#[cfg(windows)]
mod mf;
mod pipeline;
pub mod parts;
mod place;
mod road;
pub mod lab;
mod restore;
pub mod second;
mod sinc;
mod fast;
pub mod stems;
pub mod structure;
pub mod quality;
pub mod taste;
pub mod vcore;
mod tone;
pub(crate) mod vis;
mod wave;
pub mod wavout;

use std::collections::VecDeque;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};
use serde_json::json;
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
    /// Дорожки тех же кадров, если они уже посчитаны: голос (караоке, 1.38) или три дорожки
    /// пульта — ударные, бас, голос (2.3). Пусто — их нет.
    voc: Vec<Vec<f32>>,
    /// Петля A–B (2.3): с этого куска трек играет с другого места, с.
    jump: Option<f64>,
}

#[derive(Default)]
struct Ctl {
    stop: AtomicBool,
    /// Запрос перемотки: (секунды, поколение). Куски старых поколений микшер выбрасывает.
    seek: Mutex<Option<(f64, u32)>>,
    /// Скорость и тон (2.3): вступают с началом трека или с перемоткой.
    pace: Mutex<Pace>,
    /// Петля A–B: секунды трека.
    ab: Mutex<Option<(f64, f64)>>,
    looped: AtomicBool,
}

/// Во сколько раз быстрее и во сколько раз выше играет трек. Равные числа — как пластинка
/// на других оборотах: только пересчёт частоты, без нарезки звука.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Pace {
    speed: f64,
    pitch: f64,
    /// Книга или подкаст: речь чище режется кусками.
    talk: bool,
}

impl Default for Pace {
    fn default() -> Self {
        Pace {
            speed: 1.0,
            pitch: 1.0,
            talk: false,
        }
    }
}

impl Pace {
    fn new(speed: Option<f64>, pitch: Option<f64>, talk: bool) -> Pace {
        let ok = |v: Option<f64>, a: f64, b: f64| v.filter(|x| x.is_finite()).unwrap_or(1.0).clamp(a, b);
        Pace {
            speed: ok(speed, 0.25, 4.0),
            pitch: ok(pitch, 0.5, 2.0),
            talk,
        }
    }

    /// Тон вместе со скоростью — как пластинка на других оборотах, хватает пересчёта частоты: файл как будто
    /// записан на другой. Она кратна 50 Гц, чтобы преобразование Фурье оставалось коротким.
    fn rate(&self, sr: u32) -> u32 {
        if self.vinyl() {
            ((sr as f64 * self.speed / 50.0).round() * 50.0) as u32
        } else {
            sr
        }
    }

    fn vinyl(&self) -> bool {
        (self.speed / self.pitch - 1.0).abs() < 1e-3
    }

    fn cut(&self, dev: u32, ch: usize) -> Cut {
        if self.vinyl() {
            Cut::None
        } else if self.talk && self.pitch == 1.0 {
            let mut s = Stretch::with(dev, ch, 12);
            s.set_tempo(self.speed);
            Cut::Talk(s)
        } else {
            Cut::Song(tone::Tone::new(dev, ch, self.speed, self.pitch))
        }
    }
}

/// Чем меняется скорость и тон. Диджею нужна плавная смена темпа, поэтому у него свой.
enum Cut {
    None,
    Dj(Stretch),
    Talk(Stretch),
    Song(tone::Tone),
}

impl Cut {
    fn process(&mut self, x: Vec<f32>) -> Vec<f32> {
        match self {
            Cut::None => x,
            Cut::Dj(s) | Cut::Talk(s) => s.process(&x),
            Cut::Song(t) => t.process(&x),
        }
    }

    fn flush(&mut self) -> Vec<f32> {
        match self {
            Cut::None => Vec::new(),
            // Диджей к концу трека обычно уже отпустил темп: остаток — как есть.
            Cut::Dj(s) => s.release(),
            Cut::Talk(s) => s.flush(),
            Cut::Song(t) => t.flush(),
        }
    }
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

/// Дорожки к куску, который отдаёт обрезка тишины: столько же кадров с того же места.
fn beside(qs: &mut [VecDeque<f32>], lead: u64, len: usize, sung: bool) -> Vec<Vec<f32>> {
    let mut out = Vec::new();
    for q in qs {
        let skip = (lead as usize * 2).min(q.len());
        q.drain(..skip);
        let n = len.min(q.len());
        let mut v: Vec<f32> = q.drain(..n).collect();
        if sung {
            v.resize(len, 0.0);
            out.push(v);
        }
    }
    out
}

/// Трек и дорожки рядом: два канала на каждую.
fn weave(a: &[f32], side: &[Vec<f32>]) -> Vec<f32> {
    let mut out = Vec::with_capacity(a.len() * (1 + side.len()));
    for (i, x) in a.chunks_exact(2).enumerate() {
        out.extend_from_slice(x);
        for s in side {
            match s.get(i * 2..i * 2 + 2) {
                Some(v) => out.extend_from_slice(v),
                None => out.extend([0.0, 0.0]),
            }
        }
    }
    out
}

fn unweave(x: &[f32], n: usize) -> (Vec<f32>, Vec<Vec<f32>>) {
    let mut a = Vec::with_capacity(x.len() / (1 + n));
    let mut side = vec![Vec::with_capacity(x.len() / (1 + n)); n];
    for c in x.chunks_exact(2 + n * 2) {
        a.extend_from_slice(&c[..2]);
        for (i, s) in side.iter_mut().enumerate() {
            s.extend_from_slice(&c[2 + i * 2..4 + i * 2]);
        }
    }
    (a, side)
}

/// Две миллисекунды тишины на шве петли: `end` — в конце куска, иначе в начале.
fn seam(v: &mut [f32], sr: u32, end: bool) {
    let n = v.len() / 2;
    let len = (sr as usize / 500).min(n);
    for i in 0..len {
        let g = i as f32 / len as f32;
        let f = if end { n - 1 - i } else { i };
        v[f * 2] *= g;
        v[f * 2 + 1] *= g;
    }
}

/// Всё, что стоит между файлом и очередью кусков, кроме декодера.
struct Chain {
    pace: Pace,
    rs: Rs,
    video: Stretch,
    /// Диджей (1.39) или скорость (2.3): трек и дорожки режутся одинаково.
    cut: Cut,
    /// Дорожки (голос или пульт): свои ресемплеры — кадр в кадр с треком.
    side: Vec<Rs>,
    /// Пересчитанные дорожки, которые ждут свой трек (реставрация его придерживает).
    ahead: Vec<VecDeque<f32>>,
    vq: Vec<VecDeque<f32>>,
    fix: Option<restore::Restore>,
    trim: Trim,
}

impl Chain {
    fn new(sr: u32, dev: u32, keep: bool, lead: bool, pace: Pace, cue: Option<dj::Cue>) -> Chain {
        let n = if keep { 0 } else { parts::sides() };
        let from = pace.rate(sr);
        let ch = 2 + n * 2;
        let cut = match cue {
            Some(c) => {
                // Диджей (1.39): темп подогнан под уходящий трек.
                let mut s = Stretch::with(dev, ch, 8);
                s.set_tempo(c.ratio);
                Cut::Dj(s)
            }
            None => pace.cut(dev, ch),
        };
        Chain {
            pace,
            rs: Rs::new(from, dev),
            video: Stretch::new(dev),
            cut,
            side: (0..n).map(|_| Rs::new(from, dev)).collect(),
            ahead: vec![VecDeque::new(); n],
            vq: vec![VecDeque::new(); n],
            fix: if keep { None } else { restore::Restore::new(sr) },
            trim: Trim {
                keep,
                lead,
                held: Vec::new(),
                skipped: 0,
            },
        }
    }

    /// Дорожки того же числа кадров, что и трек.
    fn level(&mut self, len: usize) -> Vec<Vec<f32>> {
        self.ahead
            .iter_mut()
            .map(|q| {
                let n = len.min(q.len());
                let mut v: Vec<f32> = q.drain(..n).collect();
                v.resize(len, 0.0);
                v
            })
            .collect()
    }

    /// Кадр устройства — столько кадров трека.
    fn tempo(&self) -> f64 {
        self.pace.speed
    }
}

fn decode_loop(
    path: String,
    dev_rate: u32,
    tx: SyncSender<Chunk>,
    ctl: Arc<Ctl>,
    otx: mpsc::Sender<Result<Info, String>>,
    mut cue: Option<dj::Cue>,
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
    // Караоке (1.38) и пульт (2.3): готовые дорожки идут рядом с треком.
    let mut stem = stems::Reader::new(&path, sr);
    let mut desk = parts::Reader::new(&path, sr);
    let mut src_at = 0u64;
    let mut gen = 0u32;
    let mut eof = false;
    let mut jump: Option<f64> = None;
    // У диджея место начала — доля: тишину не режем, иначе она уехала бы.
    let from_start = ctl.seek.lock().unwrap().is_none() && cue.is_none();
    let keep = crate::video::is_video_str(&path);
    let pace = |c: &Ctl| if keep { Pace::default() } else { *c.pace.lock().unwrap() };
    let mut p = Chain::new(sr, dev_rate, keep, from_start, pace(&ctl), cue);
    loop {
        if ctl.stop.load(Ordering::Relaxed) {
            return;
        }
        let req = ctl.seek.lock().unwrap().take();
        if let Some((secs, g)) = req {
            src_at = (secs.max(0.0) * sr as f64) as u64;
            let _ = src.seek(src_at);
            // Подгонка темпа нужна только первому запуску: перемотали — переход уже не важен.
            if g != 0 {
                cue = None;
            }
            p = Chain::new(sr, dev_rate, keep, false, pace(&ctl), cue);
            gen = g;
            eof = false;
            jump = None;
        }
        if eof {
            thread::sleep(Duration::from_millis(15));
            continue;
        }
        // Скорость и «Чёткие диалоги» — у звука видео свои (1.28.2: у него своё ядро).
        let want = if keep {
            TEMPO.load(Ordering::Relaxed) as f64 / 1000.0
        } else {
            1.0
        };
        if (want - p.video.tempo()).abs() > 1e-6 {
            p.video.set_tempo(want);
        }
        let mut tempo = if keep { p.video.tempo() } else { p.tempo() };
        let ab = if keep { None } else { *ctl.ab.lock().unwrap() };
        let ab = ab.map(|(a, b)| ((a * sr as f64) as u64, (b * sr as f64) as u64));
        // Кусок одного прохода: данные, дорожки, выброшенная тишина.
        let put = |p: &mut Chain, data: Vec<f32>, sung: bool, tempo: f64, jump: &mut Option<f64>| -> bool {
            let lead = std::mem::take(&mut p.trim.skipped);
            let voc = beside(&mut p.vq, lead, data.len(), sung);
            if data.is_empty() && lead == 0 {
                return true;
            }
            send(
                &tx,
                &ctl,
                Chunk {
                    gen,
                    data,
                    end: false,
                    lead,
                    tempo,
                    voc,
                    jump: jump.take(),
                },
            )
        };
        let next = src.next_block();
        // Петля: файл кончился раньше точки B — возвращаемся так же, как с неё.
        let back = matches!((&next, ab), (Ok(None), Some((a, b))) if src_at > a && src_at <= b);
        match next {
            Ok(Some(block)) => {
                let mut st = decode::to_stereo_d(
                    &block,
                    src.channels(),
                    keep && decode::DIALOG.load(Ordering::Relaxed),
                );
                let at = src_at;
                let mut wrap = None;
                if let Some((a, b)) = ab {
                    if at < b && at + (st.len() / 2) as u64 >= b && b > a {
                        st.truncate((b - at) as usize * 2);
                        wrap = Some(a);
                    }
                }
                let n = st.len() / 2;
                let voc = if keep {
                    Vec::new()
                } else if p.side.len() == parts::N {
                    desk.block(at, n)
                } else {
                    stem.block(at, n).into_iter().collect()
                };
                src_at += n as u64;
                let sung = !voc.is_empty();
                let mut voc = voc;
                if voc.len() != p.side.len() {
                    voc = vec![vec![0.0; n * 2]; p.side.len()];
                }
                for v in std::iter::once(&mut st).chain(voc.iter_mut()) {
                    if jump.is_some() {
                        seam(v, sr, false);
                    }
                    if wrap.is_some() {
                        seam(v, sr, true);
                    }
                }
                if let Some(f) = p.fix.as_mut() {
                    st = f.process(&st);
                }
                let mut st = p.rs.process(&st);
                for ((r, q), v) in p.side.iter_mut().zip(&mut p.ahead).zip(&voc) {
                    q.extend(r.process(v));
                }
                if !keep {
                    let v = p.level(st.len());
                    let sides = v.len();
                    let x = match (cue, &mut p.cut) {
                        (Some(c), Cut::Dj(s)) => {
                            let t = c.tempo(src_at as f64 / sr.max(1) as f64);
                            tempo = s.tempo();
                            let mut x = s.process(&weave(&st, &v));
                            if t == 1.0 {
                                x.extend(s.release());
                                cue = None;
                                p.cut = Cut::None;
                            } else {
                                s.glide(t);
                            }
                            Some(x)
                        }
                        (_, Cut::None) => None,
                        (_, cut) => Some(cut.process(weave(&st, &v))),
                    };
                    match x {
                        Some(x) => {
                            let (a, b) = unweave(&x, sides);
                            st = a;
                            p.vq.iter_mut().zip(b).for_each(|(q, b)| q.extend(b));
                        }
                        None => p.vq.iter_mut().zip(v).for_each(|(q, b)| q.extend(b)),
                    }
                }
                let out = p.video.process(&st);
                let out = p.trim.feed(out, dev_rate);
                if !put(&mut p, out, sung, tempo, &mut jump) {
                    return;
                }
                if let Some(a) = wrap {
                    src_at = a;
                    let _ = src.seek(a);
                    jump = Some(a as f64 / sr.max(1) as f64);
                }
            }
            _ if back => {
                let a = ab.unwrap().0;
                src_at = a;
                let _ = src.seek(a);
                jump = Some(a as f64 / sr.max(1) as f64);
            }
            other => {
                if let Err(e) = other {
                    eprintln!("glow audio: {path}: {e}");
                }
                let rest = p.fix.as_mut().map(|f| f.flush()).unwrap_or_default();
                let mut tail = if rest.is_empty() { Vec::new() } else { p.rs.process(&rest) };
                tail.extend(p.rs.flush());
                for (r, q) in p.side.iter_mut().zip(&mut p.ahead) {
                    q.extend(r.flush());
                }
                if !keep {
                    let v = p.level(tail.len());
                    let sides = v.len();
                    cue = None;
                    let mut x = if let Cut::Dj(s) = &mut p.cut { s.release() } else { Vec::new() };
                    if x.is_empty() {
                        x = p.cut.process(weave(&tail, &v));
                        x.extend(p.cut.flush());
                    } else {
                        x.extend(weave(&tail, &v));
                    }
                    let (a, b) = unweave(&x, sides);
                    tail = a;
                    p.vq.iter_mut().zip(b).for_each(|(q, b)| q.extend(b));
                } else {
                    tail = p.video.process(&tail);
                    tail.extend(p.video.flush());
                }
                let last = src_at.saturating_sub(1);
                let sung = !keep
                    && if p.side.len() == parts::N {
                        !desk.block(last, 1).is_empty()
                    } else {
                        stem.block(last, 1).is_some()
                    };
                let tail = p.trim.feed(tail, dev_rate);
                if !put(&mut p, tail, sung, tempo, &mut jump) {
                    return;
                }
                // Тишину в конце файла выбрасываем.
                if (!TRIM.load(Ordering::Relaxed) || keep) && !p.trim.held.is_empty() {
                    let h = std::mem::take(&mut p.trim.held);
                    if !put(&mut p, h, sung, tempo, &mut jump) {
                        return;
                    }
                }
                p.trim.held.clear();
                if !send(
                    &tx,
                    &ctl,
                    Chunk {
                        gen,
                        data: Vec::new(),
                        end: true,
                        lead: 0,
                        tempo,
                        voc: Vec::new(),
                        jump: None,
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

/// Общие переключатели звука (караоке, тишина) у тестов одни: кто их трогает или слушает — по очереди.
#[cfg(test)]
static SOLO: Mutex<()> = Mutex::new(());

#[cfg(test)]
thread_local! {
    /// Тест играет быстрее музыки: пусть ждёт декодер, а не теряет звук на занятом процессоре.
    static WAIT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
fn tests_wait(rx: &Receiver<Chunk>) -> Result<Chunk, mpsc::TryRecvError> {
    if !WAIT.get() {
        return rx.try_recv();
    }
    rx.recv_timeout(Duration::from_secs(5)).map_err(|e| match e {
        mpsc::RecvTimeoutError::Timeout => mpsc::TryRecvError::Empty,
        mpsc::RecvTimeoutError::Disconnected => mpsc::TryRecvError::Disconnected,
    })
}

struct Voice {
    id: u64,
    path: String,
    rx: Receiver<Chunk>,
    ctl: Arc<Ctl>,
    buf: Vec<f32>,
    voc: Vec<Vec<f32>>,
    /// Караоке и пульт; у звука видео их нет.
    fader: Option<(stems::Fader, parts::Fader)>,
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
        Self::spawn_cue(id, path, start, gain, dev_rate, None, Pace::default())
    }

    fn spawn_cue(
        id: u64,
        path: String,
        start: f64,
        gain: f32,
        dev_rate: u32,
        cue: Option<dj::Cue>,
        pace: Pace,
    ) -> Result<(Voice, Info), String> {
        let (tx, rx) = mpsc::sync_channel::<Chunk>(64);
        let name = path.clone();
        let ctl = Arc::new(Ctl::default());
        *ctl.pace.lock().unwrap() = pace;
        if start > 0.0 {
            *ctl.seek.lock().unwrap() = Some((start, 0));
        }
        let (otx, orx) = mpsc::channel();
        let c2 = ctl.clone();
        let fader = (!crate::video::is_video_str(&path)).then(|| (stems::Fader::new(dev_rate), parts::Fader::new(dev_rate)));
        thread::Builder::new()
            .name("glow-decode".into())
            .spawn(move || decode_loop(path, dev_rate, tx, c2, otx, cue))
            .map_err(|e| e.to_string())?;
        let info = orx
            .recv_timeout(Duration::from_secs(15))
            .map_err(|_| "декодер не ответил".to_string())??;
        Ok((
            Voice {
                id,
                path: name,
                rx,
                ctl,
                buf: Vec::new(),
                voc: Vec::new(),
                fader,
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

    /// Петля A–B: [начало, конец] в секундах трека; короче пятой доли секунды — петли нет.
    fn set_ab(&self, v: &[f64]) {
        let ab = match v {
            [a, b] if a.is_finite() && b.is_finite() && *a >= 0.0 && b - a >= 0.2 => Some((*a, *b)),
            _ => None,
        };
        self.ctl.looped.store(ab.is_some(), Ordering::Relaxed);
        *self.ctl.ab.lock().unwrap() = ab;
    }

    fn seek(&mut self, secs: f64) {
        self.gen = self.gen.wrapping_add(1);
        *self.ctl.seek.lock().unwrap() = Some((secs, self.gen));
        self.buf.clear();
        self.voc.clear();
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
                #[cfg(not(test))]
                let got = self.rx.try_recv();
                #[cfg(test)]
                let got = tests_wait(&self.rx);
                match got {
                    Ok(c) => {
                        if c.gen != self.gen {
                            continue;
                        }
                        if c.end {
                            self.ended = true;
                            break;
                        }
                        if let Some(a) = c.jump {
                            self.base = a;
                            self.played = 0.0;
                        }
                        self.played += c.lead as f64 * c.tempo;
                        self.tempo = c.tempo;
                        self.buf = c.data;
                        self.voc = c.voc;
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
            let out = &mut out[w * 2..w * 2 + n * 2];
            out.copy_from_slice(src);
            if let Some((kar, desk)) = self.fader.as_mut() {
                let (a, b) = (self.at, self.at + n * 2);
                match self.voc.as_slice() {
                    [d, s, v] => desk.run(out, Some([&d[a..b], &s[a..b], &v[a..b]])),
                    other => {
                        desk.run(out, None);
                        kar.run(out, other.first().map(|v| &v[a..b]));
                    }
                }
            }
            if g != 1.0 {
                out.iter_mut().for_each(|o| *o *= g);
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
    /// Диджей (1.39): "start" — сводит, "end" — свёл, "miss" — план сорвался (перемотали).
    Dj(u64, &'static str),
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
    /// Диджей: план перехода к `next` и сам переход.
    cue: Option<dj::Cue>,
    dj: Option<dj::Dj>,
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
    /// Под голос ведущего (2.2.2).
    duck: duck::Duck,
    /// Слепой тест и тон проверки слуха (2.3) звучат вместо музыки.
    pub blind: Option<lab::Blind>,
    pub tone: Option<lab::Tone>,
    /// Поправка на шум комнаты, дБ, и сколько энергии ушло в колонки с прошлого вопроса.
    lift: f32,
    power: (f64, u64),
    dsp: dsp::Dsp,
    /// Защита слуха (1.35): громкость на выходе.
    ear: hearing::Meter,
    tap: Vec<f32>,
    tap_at: usize,
    tmp: Vec<f32>,
    /// Задержка основного устройства, пока играет второе (1.38): звучат вместе.
    late: VecDeque<f32>,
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
            cue: None,
            dj: None,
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
            duck: duck::Duck::new(48000),
            blind: None,
            tone: None,
            lift: 0.0,
            power: (0.0, 0),
            dsp: dsp::Dsp::new(48000),
            ear: hearing::Meter::new(48000),
            tap: vec![0.0; TAP * 2],
            tap_at: 0,
            tmp: Vec::new(),
            late: VecDeque::new(),
            ev,
        };
        m.set_rate(48000);
        m
    }

    fn set_rate(&mut self, rate: u32) {
        self.rate = rate;
        self.dsp.set_rate(rate);
        self.duck.set_rate(rate);
        self.ear = hearing::Meter::new(rate);
        self.vol_k = (-1.0 / (0.015 * rate as f32)).exp();
    }

    fn playing(&self) -> bool {
        !self.paused && !self.finished && self.cur.is_some()
    }

    /// Пока тихо, громкость и усиление встают на место сразу (1.40.3). Раньше они доезжали уже
    /// по звуку, и после запуска первые миллисекунды трека звучали на громкости по умолчанию.
    fn settle(&mut self) {
        self.vol_now = if self.muted { 0.0 } else { self.volume };
        self.dsp.settle();
    }

    fn maybe_crossfade(&mut self) {
        if self.xf.is_some()
            || self.cue.is_some()
            || self.looping || self.crossfade <= 0.2 || self.next.is_none() {
            return;
        }
        let Some(cur) = self.cur.as_ref() else { return };
        // Петля A–B держит трек: дальше он не уйдёт.
        if cur.ctl.looped.load(Ordering::Relaxed) {
            return;
        }
        let tempo = cur.tempo.max(0.1);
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
                len: (left / tempo * self.rate as f64) as u64,
                i: 0,
            });
        }
    }

    /// Диджей: пора ли начинать переход внутри буфера из `frames` кадров.
    fn maybe_dj(&mut self, frames: usize) {
        if self.dj.is_some() || self.looping {
            return;
        }
        let (Some(c), Some(cur)) = (self.cue, self.cur.as_ref()) else {
            return;
        };
        if self.next.is_none() {
            self.cue = None;
            return;
        }
        let wait = ((c.at - cur.pos(self.rate)) * self.rate as f64).round();
        if wait >= frames as f64 {
            return;
        }
        self.cue = None;
        let nx = self.next.take().unwrap();
        if wait < 0.0 {
            // Перемотали мимо: на доли уже не попасть, интерфейс подготовит трек заново.
            let _ = self.ev.send(Ev::Dj(nx.id, "miss"));
            return;
        }
        let _ = self.ev.send(Ev::Dj(nx.id, "start"));
        self.xf = None;
        self.dj = Some(dj::Dj::new(nx, &c, self.rate, wait as u64));
    }

    /// Смена треков: новый становится текущим.
    fn dj_swap(&mut self) {
        if let (Some(d), Some(cur)) = (self.dj.as_mut(), self.cur.as_mut()) {
            if !d.swapped {
                d.swapped = true;
                d.hurry();
                std::mem::swap(cur, &mut d.other);
                let _ = self.ev.send(Ev::Advanced(cur.id));
            }
        }
    }

    /// Прервать переход: перемотка, стоп.
    fn dj_cancel(&mut self) {
        if let Some(d) = self.dj.take() {
            let _ = self
                .ev
                .send(Ev::Dj(d.other.id, if d.swapped { "end" } else { "miss" }));
        }
    }

    fn dj_mix(&mut self, out: &mut [f32]) {
        let (Some(d), Some(cur)) = (self.dj.as_mut(), self.cur.as_mut()) else {
            return;
        };
        d.mix(cur, out);
        let (due, done) = (d.due(), d.done());
        if due {
            self.dj_swap();
        }
        if done {
            self.dj = None;
            let id = self.cur.as_ref().map_or(0, |c| c.id);
            let _ = self.ev.send(Ev::Dj(id, "end"));
        }
    }

    fn render(&mut self, out: &mut [f32]) {
        let second = second::on();
        if self.tone.is_some() || self.blind.is_some() {
            self.lab(out);
            if second {
                second::push(out, self.rate, true);
            }
        } else {
            self.mix(out, second);
        }
        let d = second::main_delay(self.rate) * 2;
        if d > 0 || !self.late.is_empty() {
            self.late.extend(out.iter());
            // Задержка только что включилась — первые миллисекунды тишины.
            while self.late.len() < d + out.len() {
                self.late.push_front(0.0);
            }
            let extra = self.late.len() - d - out.len();
            self.late.drain(..extra);
            for o in out.iter_mut() {
                *o = self.late.pop_front().unwrap_or(0.0);
            }
        }
    }

    /// Проверка слуха и слепой тест: мимо эквалайзера, мест и кроссфейда. Музыка стоит на месте.
    fn lab(&mut self, out: &mut [f32]) {
        self.settle();
        self.tap.iter_mut().for_each(|v| *v = 0.0);
        if let Some(t) = self.tone.as_mut() {
            t.render(out, self.rate);
            return;
        }
        if let Some(b) = self.blind.as_mut() {
            b.pull(out);
        }
        let g = self.vol_now;
        out.iter_mut().for_each(|v| *v = (*v * g).clamp(-1.0, 1.0));
        self.ear.feed(out);
    }

    /// Средняя энергия того, что сыграно с прошлого вопроса.
    pub fn take_power(&mut self) -> f64 {
        let (e, n) = std::mem::take(&mut self.power);
        e / n.max(1) as f64
    }

    fn mix(&mut self, out: &mut [f32], second: bool) {
        out.iter_mut().for_each(|v| *v = 0.0);
        if !self.playing() {
            self.settle();
            if self.finished && !self.paused {
                self.dsp.road_away(out, self.vol_now);
            } else {
                self.dsp.road_settle();
            }
            self.tap.iter_mut().for_each(|v| *v = 0.0);
            if second {
                second::push(out, self.rate, self.muted);
            }
            return;
        }
        let frames = out.len() / 2;
        self.maybe_dj(frames);
        self.maybe_crossfade();
        let mut done = 0;
        if self.dj.is_some() {
            self.dj_mix(out);
            done = frames;
        }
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
                self.cue = None;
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
        if second {
            // Второе устройство — со своей громкостью, но с тем же плавным затиханием.
            match self.fade {
                Some((left, total)) => {
                    let g = left as f32 / total.max(1) as f32;
                    let v: Vec<f32> = out.iter().map(|x| x * g).collect();
                    second::push(&v, self.rate, self.muted);
                }
                None => second::push(out, self.rate, self.muted),
            }
        }
        let target = if self.muted { 0.0 } else { self.volume };
        let k = self.vol_k;
        let ducking = !self.duck.idle();
        // Шум комнаты: не быстрее 6 дБ в секунду и не громче полной шкалы.
        let step = 6.0 * frames as f32 / self.rate.max(1) as f32;
        let was = self.lift;
        self.lift += (lab::boost() - was).clamp(-step, step);
        let (l0, l1) = (10f32.powf(was / 20.0), 10f32.powf(self.lift / 20.0));
        let lifted = l0 != 1.0 || l1 != 1.0;
        let mut at = 0f32;
        for f in out.chunks_exact_mut(2) {
            self.vol_now = target + k * (self.vol_now - target);
            // Ровно 100 % — без умножения на 0,99999: биты файла остаются как есть (1.38).
            if (self.vol_now - target).abs() < 1e-5 {
                self.vol_now = target;
            }
            let mut g = self.vol_now;
            if lifted {
                g = (g * (l0 + (l1 - l0) * at / frames as f32)).min(1.0);
                at += 1.0;
            }
            if ducking {
                g *= self.duck.step(f[0], f[1]);
            }
            if let Some((left, total)) = self.fade.as_mut() {
                g *= *left as f32 / (*total).max(1) as f32;
                *left = left.saturating_sub(1);
            }
            f[0] = (f[0] * g).clamp(-1.0, 1.0);
            f[1] = (f[1] * g).clamp(-1.0, 1.0);
        }
        self.ear.feed(out);
        self.power.0 += out.iter().map(|x| (x * x) as f64).sum::<f64>() / 2.0;
        self.power.1 += frames as u64;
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
    /// Имя устройства, желаемая частота (для эксклюзивного режима; 0 — как сейчас).
    Open(String, u32, mpsc::Sender<Result<DeviceInfo, String>>),
    /// Отпустить устройство, занятое эксклюзивно (открывают видео).
    Park(mpsc::Sender<()>),
    /// Музыка снова играет — вернуть устройство.
    Resume,
}

#[derive(Serialize, Clone, Default)]
pub struct DeviceInfo {
    name: String,
    rate: u32,
    channels: u16,
    lost: bool,
    /// Эксклюзивный режим (1.38): включился ли, сколько бит и почему нет.
    exclusive: bool,
    bits: u16,
    note: String,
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
            Ok(Ev::Dj(id, s)) => emit("audio-dj", json!({ "id": id, "s": s })),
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

/// Эксклюзивный режим WASAPI (настройка).
static EXCLUSIVE: AtomicBool = AtomicBool::new(false);
/// Устройство отпущено на паузе.
static PARKED: AtomicBool = AtomicBool::new(false);
/// Частоты, которые устройство умеет в эксклюзивном режиме; пусто — режим общий.
static RATES: Mutex<Vec<u32>> = Mutex::new(Vec::new());

enum Out {
    Shared(#[allow(dead_code)] cpal::Stream),
    #[cfg(windows)]
    Exclusive(#[allow(dead_code)] exclusive::win::Stream),
}

impl Out {
    fn exclusive(&self) -> bool {
        !matches!(self, Out::Shared(_))
    }
}

/// Частота, на которой эксклюзивный режим играл бы трек `rate`; None — режим общий.
fn wanted_rate(rate: u32) -> Option<u32> {
    exclusive::best_rate(&RATES.lock().unwrap(), rate)
}

/// Устройство отпущено, а музыка заиграла.
fn unpark() {
    if PARKED.swap(false, Ordering::Relaxed) {
        if let Some(e) = ENGINE.get() {
            let _ = e.host.lock().unwrap().send(HostCmd::Resume);
        }
    }
}

/// Открывают видео: эксклюзивный режим не пустил бы его звук.
fn yield_device() {
    if RATES.lock().unwrap().is_empty() {
        return;
    }
    if let Some(e) = ENGINE.get() {
        let (tx, rx) = mpsc::channel();
        let _ = e.host.lock().unwrap().send(HostCmd::Park(tx));
        let _ = rx.recv_timeout(Duration::from_secs(3));
    }
}

/// Эксклюзивно, если включено и устройство согласно; иначе — общий режим с причиной.
fn build_out(
    name: &str,
    want: u32,
    mixer: &Arc<Mutex<Mixer>>,
    lost: &Arc<AtomicBool>,
) -> Result<(Out, DeviceInfo), String> {
    RATES.lock().unwrap().clear();
    #[allow(unused_mut)]
    let mut note = String::new();
    if EXCLUSIVE.load(Ordering::Relaxed) {
        #[cfg(windows)]
        {
            let want = if want > 0 {
                want
            } else {
                mixer.lock().unwrap().rate
            };
            let set = |rate| {
                let mut m = mixer.lock().unwrap();
                if m.rate != rate {
                    m.cur = None;
                    m.next = None;
                    m.xf = None;
                    m.dj = None;
                    m.set_rate(rate);
                }
            };
            match exclusive::open(name, want, mixer, lost, set) {
                Ok(o) => {
                    *RATES.lock().unwrap() = o.rates;
                    let info = DeviceInfo {
                        name: o.name,
                        rate: o.rate,
                        channels: o.channels,
                        exclusive: true,
                        bits: o.bits,
                        ..Default::default()
                    };
                    return Ok((Out::Exclusive(o.stream), info));
                }
                Err(e) => note = e,
            }
        }
        #[cfg(not(windows))]
        {
            let _ = want;
            note = "только в Windows".into();
        }
    }
    let (s, mut info) = build_stream(name, mixer, lost)?;
    info.note = note;
    Ok((Out::Shared(s), info))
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
        m.dj = None;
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
        ..Default::default()
    };
    Ok((stream, info))
}

fn host_loop(rx: Receiver<HostCmd>, mixer: Arc<Mutex<Mixer>>, lost: Arc<AtomicBool>) {
    let mut stream: Option<Out> = None;
    let mut want = String::new();
    // Сколько тиков подряд (по 0,5 с) музыка на паузе.
    let mut quiet = 0;
    loop {
        match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(HostCmd::Open(name, rate, reply)) => {
                drop(stream.take());
                want = name;
                quiet = 0;
                PARKED.store(false, Ordering::Relaxed);
                lost.store(false, Ordering::Relaxed);
                let r = build_out(&want, rate, &mixer, &lost).map(|(s, info)| {
                    stream = Some(s);
                    info
                });
                let _ = reply.send(r);
            }
            Ok(HostCmd::Park(reply)) => {
                if stream.as_ref().map_or(false, |s| s.exclusive()) {
                    stream = None;
                    PARKED.store(true, Ordering::Relaxed);
                }
                let _ = reply.send(());
            }
            Ok(HostCmd::Resume) => {
                quiet = 0;
                if stream.is_none() {
                    match build_out(&want, 0, &mixer, &lost) {
                        Ok((s, info)) => {
                            // Частота сменилась или устройство занято (открылось общим) —
                            // голос сброшен, интерфейс загрузит трек с того же места.
                            let reload = mixer.lock().unwrap().cur.is_none();
                            stream = Some(s);
                            emit(if reload { "audio-device" } else { "audio-out" }, info);
                        }
                        Err(e) => {
                            eprintln!("glow audio resume: {e}");
                            PARKED.store(true, Ordering::Relaxed);
                        }
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                // Устройство пропало (наушники выдернули) — открываем снова, по умолчанию.
                if stream.is_some() && lost.swap(false, Ordering::Relaxed) {
                    drop(stream.take());
                    if let Ok((s, mut info)) = build_out(&want, 0, &mixer, &lost) {
                        // Интерфейс загрузит трек заново в любом случае.
                        mixer.lock().unwrap().cur = None;
                        stream = Some(s);
                        info.lost = true;
                        emit("audio-device", info);
                    }
                }
                // Пауза дольше 5 с — отпускаем устройство, чтобы зазвучали другие программы.
                if stream.as_ref().map_or(false, |s| s.exclusive()) {
                    let m = mixer.lock().unwrap();
                    quiet = if m.playing() { 0 } else { quiet + 1 };
                    if quiet >= 10 {
                        // Под замком микшера: «играть» придёт уже после отметки.
                        PARKED.store(true, Ordering::Relaxed);
                        drop(m);
                        stream = None;
                        quiet = 0;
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
    open_at(name, 0)
}

fn open_at(name: &str, rate: u32) -> Result<DeviceInfo, String> {
    let (tx, rx) = mpsc::channel();
    engine()
        .host
        .lock()
        .unwrap()
        .send(HostCmd::Open(name.to_string(), rate, tx))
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
            if m.dj.as_ref().map_or(false, |d| !d.swapped) {
                // Диджей уже сводит — новый трек сразу выходит вперёд.
                m.dj_swap();
                m.dj_cancel();
                m.fade = None;
                m.paused = false;
                let _ = m.ev.send(Ev::State);
                drop(m);
                unpark();
                return Some("did-next".into());
            }
            let mut nx = m.next.take()?;
            if m.cue.take().is_some() {
                // Готов был вход с середины вступления, а трек включили сами — с начала.
                nx.seek(0.0);
            }
            m.dj = None;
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
    let play = !m.paused;
    drop(m);
    if play {
        unpark();
    }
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
pub async fn audio_open(device: String, exclusive: Option<bool>) -> Result<DeviceInfo, String> {
    EXCLUSIVE.store(exclusive.unwrap_or(false), Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(move || open_device(&device))
        .await
        .map_err(|e| e.to_string())?
}

/// Что играет ядро прямо сейчас: путь, секунда, играет ли (2.2.3). None — играет браузер или ничего.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn now_playing() -> Option<(String, f64, bool)> {
    if !OWNER.load(Ordering::Relaxed) {
        return None;
    }
    let m = ENGINE.get()?.mixer.lock().ok()?;
    let c = m.cur.as_ref()?;
    Some((c.path.clone(), c.pos(m.rate), m.playing()))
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
    speed: Option<f64>,
    pitch: Option<f64>,
    talk: Option<bool>,
) -> Result<Info, String> {
    let pace = Pace::new(speed, pitch, talk.unwrap_or(false));
    tauri::async_runtime::spawn_blocking(move || {
        let (mut v, info) = Voice::spawn_cue(id, path.clone(), start, gain, rate_now(), None, pace)?;
        // Эксклюзивный режим (1.38): частота устройства — как у трека.
        if let Some(r) = wanted_rate(info.rate).filter(|r| *r != rate_now()) {
            let dev = open_at(&device_name(), r)?;
            emit("audio-out", dev);
            v = Voice::spawn_cue(id, path, start, gain, rate_now(), None, pace)?.0;
        }
        // Длина из медиатеки, если сам файл её не сообщает (MP3 без заголовка Xing) — нужна кроссфейду.
        if v.duration <= 0.0 {
            v.duration = duration.unwrap_or(0.0);
        }
        let mut m = mixer();
        m.blind = None;
        m.xf = None;
        m.dj = None;
        m.cue = None;
        m.next = None;
        m.xf_plan = None;
        m.cur = Some(v);
        m.finished = false;
        m.fade = None;
        m.paused = !play;
        let _ = m.ev.send(Ev::State);
        OWNER.store(true, Ordering::Relaxed);
        drop(m);
        if play {
            unpark();
        }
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
    cue: Option<dj::Cue>,
    speed: Option<f64>,
    pitch: Option<f64>,
    talk: Option<bool>,
) -> Result<Option<Info>, String> {
    let pace = Pace::new(speed, pitch, talk.unwrap_or(false));
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = path else {
            let mut m = mixer();
            m.next = None;
            m.cue = None;
            m.xf_plan = None;
            return Ok(None);
        };
        if mixer().next.as_ref().map_or(false, |n| n.id == id) {
            return Ok(None);
        }
        let cue = cue.filter(|c| c.ok());
        let from = cue.map_or(0.0, |c| c.from);
        let (mut v, info) = Voice::spawn_cue(id, path, from, gain, rate_now(), cue, pace)?;
        if wanted_rate(info.rate).map_or(false, |r| r != rate_now()) {
            // Другая частота — устройство надо переоткрыть, без паузы не выйдет.
            return Err("rate".into());
        }
        if v.duration <= 0.0 {
            v.duration = duration.unwrap_or(0.0);
        }
        let mut m = mixer();
        m.next = Some(v);
        m.cue = cue;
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
    drop(m);
    unpark();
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
    m.dj_cancel();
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
    m.dj_cancel();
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
    /// Динамик старого телевизора: сцена VHS (2.0). Только музыка, видео Glow не трогает.
    tv: Option<bool>,
    /// Умный кроссфейд к подготовленному треку: [начало, длина] в секундах, [] — по таймеру.
    xf_plan: Option<Vec<f64>>,
    /// Громкость ReplayGain текущего трека (множитель).
    gain: Option<f32>,
    /// Скорость без смены тона, 0.25…4 (1.27, видео). Интерфейс после смены делает seek.
    tempo: Option<f64>,
    /// «Место» (2.3): [какое, сила 0…1]; 0 — нет.
    place: Option<(u8, f32)>,
    /// Дорога в «Машине»: громкость, 0 — выключена.
    road: Option<f32>,
    /// Объёмный звук в наушниках: 0 — нет, 1 — комната, 2 — клуб, 3 — зал.
    space: Option<u8>,
    /// Эхо для «медленно и с эхом», 0…1.
    verb: Option<f32>,
    /// Личная коррекция по проверке слуха: полосы левого и правого уха.
    ear_eq: Option<(Vec<dsp::EqBand>, Vec<dsp::EqBand>)>,
    /// Скорость и тон текущего трека. Интерфейс после смены делает seek.
    /// Скорость, тон и «это речь».
    pace: Option<(f64, f64, bool)>,
    /// Петля A–B текущего трека, с; [] — убрать.
    ab: Option<Vec<f64>>,
    /// Реставрация: [верхние частоты, удары]. Действует с перемотки.
    restore: Option<(bool, bool)>,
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
    if let Some(v) = p.tv {
        m.dsp.set_tv(v);
    }
    if let Some((kind, k)) = p.place {
        m.dsp.set_place(kind, k);
    }
    if let Some(v) = p.road {
        m.dsp.set_road(v);
    }
    if let Some(v) = p.space {
        m.dsp.set_space(v);
    }
    if let Some(v) = p.verb {
        m.dsp.set_verb(v);
    }
    if let Some((l, r)) = p.ear_eq {
        m.dsp.set_ear(&l, &r);
    }
    if let Some((h, k)) = p.restore {
        restore::set(Some(h), Some(k));
    }
    if let Some(c) = m.cur.as_ref() {
        if let Some((s, t, talk)) = p.pace {
            *c.ctl.pace.lock().unwrap() = Pace::new(Some(s), Some(t), talk);
        }
        if let Some(v) = p.ab {
            c.set_ab(&v);
        }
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
    // Устройство на паузе может спать и не спрашивать звук: не ждём его.
    if !m.playing() {
        m.settle();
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

/// Отвод звука для тех, кто смотрит на музыку сам: подсветка, обои, OBS (2.4). None — тишина или пауза.
pub(crate) fn tap() -> Option<(Vec<f32>, u32)> {
    let m = engine().mixer.lock().unwrap_or_else(|e| e.into_inner());
    m.playing().then(|| (m.tap_snapshot(), m.rate))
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

/// Моно-копия трека для 3D-дома (2.0): i16, частота `rate`. По ней сцена двигает стрелки, свет и рисунок дорожек.
#[tauri::command]
pub async fn audio_pcm(path: String, rate: u32) -> Result<tauri::ipc::Response, String> {
    if crate::yandex::is_ym(&path) || crate::video::is_video_str(&path) {
        return Err("Этот трек играет из сети".into());
    }
    let rate = rate.clamp(3000, 24000);
    tauri::async_runtime::spawn_blocking(move || pcm_bytes(&path, rate))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

/// Не больше 200 МБ: многочасовая запись не должна съесть память.
fn pcm_bytes(path: &str, rate: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    pcm_mono(path, 0.0, rate, |x, _| {
        out.extend(x.iter().flat_map(|v| ((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()));
        out.len() < 200_000_000
    })?;
    Ok(out)
}

/// Карта трека (1.39): доли, части, дропы, почерк — из кэша или послушать в фоне.
/// `fresh` = false — только из кэша (null — ещё не слушали).
#[tauri::command]
pub async fn audio_map(
    app: AppHandle,
    path: String,
    fresh: bool,
) -> Result<Option<structure::SongMap>, String> {
    if crate::yandex::is_ym(&path) || crate::video::is_video_str(&path) {
        return Ok(None);
    }
    let dir = crate::data_dir(&app).join("maps");
    tauri::async_runtime::spawn_blocking(move || {
        let stamp = wave::file_stamp(&path);
        if !fresh {
            return Ok(structure::cached(&dir, &path, stamp));
        }
        structure::get(&dir, &path, stamp, |l| {
            pcm_mono(&path, 0.0, structure::SR, |x, _| {
                l.feed(&x);
                true
            })
        })
        .map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Почерк треков, которые уже послушаны: null — ещё нет. Для списков.
#[tauri::command]
pub async fn audio_prints(app: AppHandle, paths: Vec<String>) -> Vec<Option<Vec<u8>>> {
    let dir = crate::data_dir(&app).join("maps");
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .iter()
            .map(|p| structure::cached(&dir, p, wave::file_stamp(p)).map(|m| m.print))
            .collect()
    })
    .await
    .unwrap_or_default()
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

/// Длина файла в секундах, если контейнер её знает.
pub fn track_len(path: &str) -> Option<f64> {
    let src = decode::open(Path::new(path)).ok()?;
    Some(src.total_frames()? as f64 / src.rate() as f64)
}

/// Звук файла моно с частотой `rate_out` от `start` секунд, кусками (1.28, распознавание речи).
/// `f` получает кусок и позицию его начала в секундах; false — хватит.
pub fn pcm_mono(
    path: &str,
    start: f64,
    rate_out: u32,
    mut f: impl FnMut(Vec<f32>, f64) -> bool,
) -> Result<(), String> {
    let mut at = start.max(0.0);
    pcm_stereo(path, start, rate_out, |st| {
        let mono: Vec<f32> = st.chunks_exact(2).map(|c| (c[0] + c[1]) * 0.5).collect();
        let n = mono.len();
        let go = f(mono, at);
        at += n as f64 / rate_out as f64;
        go
    })
}

/// То же в стерео: L R подряд (2.1, съёмка клипа).
pub fn pcm_stereo(
    path: &str,
    start: f64,
    rate_out: u32,
    mut f: impl FnMut(&[f32]) -> bool,
) -> Result<(), String> {
    let mut src = decode::open(Path::new(path))?;
    let sr = src.rate();
    if start > 0.0 {
        src.seek((start * sr as f64) as u64)?;
    }
    let mut rs = Rs::new(sr, rate_out);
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
        if !st.is_empty() && !f(&st) {
            return Ok(());
        }
        if done {
            return Ok(());
        }
    }
}

/// Для проверок: стерео 16 бит в файл.
#[cfg(test)]
pub(crate) fn wave_file(path: &Path, st: &[f32], rate: u32) {
    let size = st.len() as u32 * 2;
    let mut b = Vec::new();
    b.extend(b"RIFF");
    b.extend((36 + size).to_le_bytes());
    b.extend(b"WAVEfmt ");
    b.extend(16u32.to_le_bytes());
    b.extend(1u16.to_le_bytes());
    b.extend(2u16.to_le_bytes());
    b.extend(rate.to_le_bytes());
    b.extend((rate * 4).to_le_bytes());
    b.extend(4u16.to_le_bytes());
    b.extend(16u16.to_le_bytes());
    b.extend(b"data");
    b.extend(size.to_le_bytes());
    for x in st {
        b.extend(((x * 32000.0) as i16).to_le_bytes());
    }
    std::fs::write(path, b).unwrap();
}

/// Скорость, тон, петля и пульт (2.3).
#[cfg(test)]
mod pace_tests {
    use super::*;
    use std::f64::consts::TAU;

    fn file(name: &str, rate: u32, secs: f64, f: impl Fn(f64) -> f64) -> String {
        let p = std::env::temp_dir().join(format!("glow-{name}-{}.wav", std::process::id()));
        let v: Vec<f32> = (0..(rate as f64 * secs) as usize)
            .flat_map(|i| [f(i as f64 / rate as f64) as f32; 2])
            .collect();
        wave_file(&p, &v, rate);
        p.to_string_lossy().into_owned()
    }

    /// Сыграть всё, что даст голос (не больше `secs`); ответ — левый канал и место в конце.
    fn play(v: &mut Voice, dev: u32, secs: f64) -> Vec<f32> {
        let mut out = vec![0f32; (dev as f64 * secs) as usize * 2];
        let (mut at, t) = (0, std::time::Instant::now());
        while at < out.len() / 2 && !v.ended && t.elapsed().as_secs() < 20 {
            let n = 480.min(out.len() / 2 - at);
            let w = v.pull(&mut out[at * 2..(at + n) * 2]);
            at += w;
            if w < n {
                thread::sleep(Duration::from_millis(1));
            }
        }
        out[..at * 2].iter().step_by(2).copied().collect()
    }

    /// Высота тона: переходы через ноль.
    fn hz(x: &[f32], rate: u32) -> f64 {
        let n = x.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count();
        n as f64 * rate as f64 / x.len() as f64
    }

    #[test]
    fn speed_and_pitch_are_independent() {
        let _one = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        TRIM.store(false, Ordering::Relaxed);
        let p = file("pace", 44_100, 6.0, |t| (t * 440.0 * TAU).sin() * 0.4);
        for (speed, pitch) in [(1.0, 1.0), (1.5, 1.0), (0.5, 1.0), (1.0, 1.25), (0.85, 0.85), (1.25, 1.25), (3.0, 1.0)] {
            let pace = Pace::new(Some(speed), Some(pitch), false);
            let mut v = Voice::spawn_cue(1, p.clone(), 0.0, 1.0, 48_000, None, pace).unwrap().0;
            let x = play(&mut v, 48_000, 20.0);
            let secs = x.len() as f64 / 48_000.0;
            assert!((secs - 6.0 / speed).abs() < 0.12, "{speed}×{pitch}: {secs} с");
            let f = hz(&x[4_800..x.len() - 9_600], 48_000);
            assert!((f / (440.0 * pitch) - 1.0).abs() < 0.012, "{speed}×{pitch}: {f} Гц");
            assert!((v.pos(48_000) - 6.0).abs() < 0.15, "{speed}×{pitch}: место {}", v.pos(48_000));
            // Резка звука не щёлкает: соседние отсчёты синуса рядом.
            let top = 440.0 * pitch * TAU / 48_000.0 * 0.4 * 1.6;
            let jump = x[2_000..x.len() - 6_000].windows(2).fold(0f32, |m, w| m.max((w[1] - w[0]).abs()));
            assert!((jump as f64) < top, "{speed}×{pitch}: скачок {jump}");
        }
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn loop_returns_to_a() {
        let _one = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        TRIM.store(false, Ordering::Relaxed);
        // Громкость растёт со временем: по ней видно, какое место звучит.
        let p = file("loop", 48_000, 5.0, |t| (t * 1000.0 * TAU).sin() * (0.1 + t * 0.15));
        for (b, back) in [(2.0, 2.0), (99.0, 5.0)] {
            let mut v = Voice::spawn_cue(1, p.clone(), 0.0, 1.0, 48_000, None, Pace::default()).unwrap().0;
            v.set_ab(&[1.0, b]);
            v.seek(1.0);
            let x = play(&mut v, 48_000, 9.0);
            assert_eq!(x.len(), 48_000 * 9, "петля не кончается");
            let len = back - 1.0;
            for k in 0..20 {
                let t = 0.2 + k as f64 * 0.43;
                let i = (t * 48_000.0) as usize;
                let top = x[i..i + 480].iter().fold(0f32, |m, v| m.max(v.abs())) as f64;
                let at = 1.0 + t % len;
                if (t % len) < 0.05 || len - t % len < 0.05 {
                    continue;
                }
                let want = (0.1 + at * 0.15) * 32_000.0 / 32_768.0;
                assert!((top - want).abs() < 0.01, "{t}: {top} {want}");
            }
            let at = 1.0 + 9.0 % len;
            let d = (v.pos(48_000) - at).abs();
            assert!(d < 0.1 || (d - len).abs() < 0.1, "место {}", v.pos(48_000));
            // Убрали петлю — трек доигрывает до конца.
            v.set_ab(&[]);
            v.seek(4.0);
            assert_eq!((play(&mut v, 48_000, 3.0).len() as f64 / 4_800.0).round(), 10.0);
        }
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn mixer_board_cuts_exactly() {
        let _one = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        TRIM.store(false, Ordering::Relaxed);
        for rate in [44_100u32, 48_000] {
            let p = file(&format!("desk{rate}"), rate, 4.0, |t| (t * 700.0 * TAU).sin() * 0.4);
            let share = [0.2, 0.3, 0.1];
            let run = |lv: [f32; 4], pace: Pace| {
                parts::tests::set(true, lv);
                let mut v = Voice::spawn_cue(1, p.clone(), 1.0, 1.0, 48_000, None, pace).unwrap().0;
                parts::tests::fake(&p, share);
                v.seek(1.0);
                play(&mut v, 48_000, 1.5)
            };
            let one = Pace::default();
            let full = run([1.0; 4], one);
            for (lv, want) in [
                ([0.0, 1.0, 1.0, 1.0], 0.8),
                ([1.0, 1.0, 1.0, 0.0], 0.6),
                ([0.0, 0.0, 0.0, 1.0], 0.4),
                ([1.5, 1.0, 1.0, 1.0], 1.1),
            ] {
                let x = run(lv, one);
                let e = x[9_600..].iter().zip(&full[9_600..]).fold(0f32, |m, (a, b)| m.max((a - b * want).abs()));
                assert!(e < 3e-3, "{rate} {lv:?}: {e}");
            }
            // Со сменой скорости дорожки режутся там же, где трек: вычитание точное.
            let x = run([0.0, 0.0, 0.0, 0.0], Pace::new(Some(1.3), Some(1.0), false));
            assert!(x[9_600..].iter().all(|v| v.abs() < 1e-3));
            let deep = Pace::new(Some(0.8), Some(0.9), false);
            let x = run([0.0, 0.0, 0.0, 0.0], deep);
            assert!(x[9_600..].iter().all(|v| v.abs() < 1e-3));
            // Вокодер чуть меняет громкость чистого тона, поэтому сравниваем с целым треком на той же скорости.
            let top = |v: &[f32]| v[9_600..].iter().fold(0f32, |m, x| m.max(x.abs()));
            let k = top(&run([0.0, 0.0, 0.0, 1.0], deep)) / top(&run([1.0; 4], deep));
            assert!((k - 0.4).abs() < 0.01, "{k}");
            parts::tests::set(false, [1.0; 4]);
            let _ = std::fs::remove_file(p);
        }
    }
}

#[cfg(test)]
mod karaoke_tests {
    use super::*;

    fn wav(path: &Path, rate: u32, secs: f32) {
        let n = (rate as f32 * secs) as u32;
        let mut b = Vec::new();
        b.extend(b"RIFF");
        b.extend((36 + n * 4).to_le_bytes());
        b.extend(b"WAVEfmt ");
        b.extend(16u32.to_le_bytes());
        b.extend(1u16.to_le_bytes());
        b.extend(2u16.to_le_bytes());
        b.extend(rate.to_le_bytes());
        b.extend((rate * 4).to_le_bytes());
        b.extend(4u16.to_le_bytes());
        b.extend(16u16.to_le_bytes());
        b.extend(b"data");
        b.extend((n * 4).to_le_bytes());
        for i in 0..n {
            // f64: в f32 фаза к концу файла шумит, и этот шум выше 22 кГц голос не повторит.
            let t = i as f64 / rate as f64;
            // Полсекунды тишины в начале: обрезка тишины не должна сдвинуть голос.
            let on = ((t - 0.5) * 20.0).clamp(0.0, 1.0) * 0.4;
            let l = ((t * 523.0 * std::f64::consts::TAU).sin() + (t * 6100.0 * std::f64::consts::TAU).sin()) * on;
            let r = ((t * 311.0 * std::f64::consts::TAU).sin() + (t * 9000.0 * std::f64::consts::TAU).sin()) * on;
            b.extend(((l * 32000.0) as i16).to_le_bytes());
            b.extend(((r * 32000.0) as i16).to_le_bytes());
        }
        std::fs::write(path, b).unwrap();
    }

    fn play(path: &str, dev: u32, start: f64, secs: f64) -> Vec<f32> {
        let (mut v, _) = Voice::spawn(1, path.into(), start, 1.0, dev).unwrap();
        let mut out = vec![0f32; (dev as f64 * secs) as usize * 2];
        let mut at = 0;
        let t = std::time::Instant::now();
        while at < out.len() && !v.ended && t.elapsed().as_secs() < 20 {
            let end = (at + 960).min(out.len());
            let w = v.pull(&mut out[at..end]);
            at += w * 2;
            if w == 0 {
                thread::sleep(Duration::from_millis(1));
            }
        }
        out.truncate(at);
        out
    }

    /// GLOW_KAR — папка с песнями разных форматов: после перемотки голос не должен съезжать с музыки.
    #[test]
    #[ignore]
    fn real_seek_keeps_voice_in_place() {
        let _one = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        let dir = std::env::var("GLOW_KAR").unwrap();
        let mut files: Vec<_> = std::fs::read_dir(dir).unwrap().map(|f| f.unwrap().path()).collect();
        files.sort();
        for p in files {
            let path = p.to_string_lossy().into_owned();
            stems::tests::set(None, 1.0, 1.0);
            stems::tests::fake(&path);
            let mut line = String::new();
            for start in [0.0, 0.05, 1.0, 3.3, 12.345, 33.7] {
                stems::tests::set(Some(false), 1.0, 1.0);
                let plain = play(&path, 44_100, start, 3.0);
                stems::tests::set(Some(true), 1.0, 0.0);
                let v = play(&path, 44_100, start, 3.0);
                let rms = |v: &[f32]| (v.iter().map(|x| x * x).sum::<f32>() / v.len().max(1) as f32).sqrt();
                let cut = 44_100.min(v.len());
                let db = |a: f32, b: f32| 20.0 * (a.max(1e-7) / b.max(1e-7)).log10();
                line += &format!(" | {start}: {:.0} dB, позже {:.0}", db(rms(&v[..cut]), rms(&plain[..cut.min(plain.len())])), db(rms(&v[cut..]), rms(&plain[cut.min(plain.len())..])));
            }
            println!("{:<12}{line}", p.file_name().unwrap().to_string_lossy());
        }
        stems::tests::set(Some(false), 1.0, 1.0);
    }

    /// «Голос» равен всему треку: музыка = трек − голос = тишина. Любой сдвиг хоть на сэмпл
    /// (частота, перемотка, обрезка тишины) дал бы звук.
    #[test]
    fn voice_is_subtracted_sample_exact() {
        let _one = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        let peak = |v: &[f32]| v.iter().fold(0f32, |m, x| m.max(x.abs()));
        TRIM.store(true, Ordering::Relaxed);
        for rate in [44_100u32, 48_000, 96_000] {
            let p = std::env::temp_dir().join(format!("glow-kt-{}-{rate}.wav", std::process::id()));
            wav(&p, rate, 9.0);
            let path = p.to_string_lossy().into_owned();
            stems::tests::set(None, 1.0, 1.0);
            let plain = play(&path, 48_000, 0.0, 4.0);
            assert!(peak(&plain) > 0.5);
            stems::tests::fake(&path);
            // Голос 100 % — исходный трек без единого изменённого бита.
            stems::tests::set(Some(true), 1.0, 1.0);
            assert!(play(&path, 48_000, 0.0, 4.0) == plain, "{rate}: 100 %");
            stems::tests::set(Some(true), 1.0, 0.0);
            for (dev, start) in [(48_000, 0.0), (44_100, 0.0), (48_000, 5.123), (rate, 2.0), (rate, 3.3), (44_100, 4.7)] {
                let v = play(&path, dev, start, 3.0);
                assert!(v.len() > 48_000);
                assert!(peak(&v) < 1e-3, "{rate}->{dev} с {start}: {}", peak(&v));
            }
            // Только голос.
            stems::tests::set(Some(true), 0.0, 1.0);
            let solo = play(&path, 48_000, 0.0, 4.0);
            let d = solo.iter().zip(&plain).fold(0f32, |m, (a, b)| m.max((a - b).abs()));
            assert!(d < 3e-3, "{rate}: solo {d}");
            let _ = std::fs::remove_file(&p);
        }
        stems::tests::set(Some(false), 1.0, 1.0);
        TRIM.store(false, Ordering::Relaxed);
    }

    /// 3D-дому (2.0) нужен весь трек целиком: 16 бит, одна дорожка, длина без потерь.
    #[test]
    fn pcm_bytes_whole_track() {
        let _one = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        let p = std::env::temp_dir().join(format!("glow-pcm-{}.wav", std::process::id()));
        wav(&p, 44_100, 2.0);
        let b = pcm_bytes(p.to_str().unwrap(), 11_025).unwrap();
        let _ = std::fs::remove_file(&p);
        let secs = b.len() as f32 / 2.0 / 11_025.0;
        assert!((secs - 2.0).abs() < 0.1, "{secs}");
        assert!(b.chunks_exact(2).any(|c| i16::from_le_bytes([c[0], c[1]]).abs() > 1000));
    }
}
