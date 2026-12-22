//! Второе устройство вывода (1.38): тот же звук одновременно на колонках и наушниках.
//!
//! Микшер кладёт готовый звук (после эквалайзера, до громкости) в общий буфер, второе
//! устройство читает его в своей частоте. Часы у звуковых карт разные и расходятся на
//! миллисекунды в минуту — скорость чтения едва заметно (до 0,3 %) подстраивается, чтобы запас в
//! буфере держался ровно. Основной звук задерживается на такой же запас: оба звучат вместе.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::Serialize;

use super::emit;
use super::sinc::Sinc;

/// Запас второго устройства, мс.
const BASE_MS: i32 = 60;

static ON: AtomicBool = AtomicBool::new(false);
/// Громкость второго устройства (биты f32).
static VOL: AtomicU32 = AtomicU32::new(0x3f80_0000);
/// Сдвиг второго устройства, мс: больше нуля — звучит позже основного.
static SHIFT: AtomicI32 = AtomicI32::new(0);
static RING: Mutex<Ring> = Mutex::new(Ring {
    buf: VecDeque::new(),
    rate: 48_000,
    muted: false,
});

struct Ring {
    buf: VecDeque<f32>,
    rate: u32,
    muted: bool,
}

pub fn on() -> bool {
    ON.load(Ordering::Relaxed)
}

/// На сколько кадров задержать основное устройство.
pub fn main_delay(rate: u32) -> usize {
    if !on() {
        return 0;
    }
    let ms = BASE_MS + (-SHIFT.load(Ordering::Relaxed)).max(0);
    (ms as i64 * rate as i64 / 1000) as usize
}

/// Звук из микшера.
pub fn push(st: &[f32], rate: u32, muted: bool) {
    let Ok(mut r) = RING.lock() else { return };
    if r.rate != rate {
        r.buf.clear();
        r.rate = rate;
    }
    r.muted = muted;
    r.buf.extend(st);
    // Второе устройство не читает (отвалилось) — буфер не растёт бесконечно.
    let max = rate as usize * 2 * 2;
    if r.buf.len() > max {
        let n = r.buf.len() - max / 2;
        r.buf.drain(..n);
    }
}

/// Чтение буфера в частоте второго устройства.
struct Tap {
    out_rate: u32,
    in_rate: u32,
    sinc: Sinc,
    /// Окно входных кадров вокруг точки чтения.
    win: Vec<f32>,
    pos: f64,
    primed: bool,
    err: f64,
    vol: f32,
    k: f32,
}

impl Tap {
    fn new(out_rate: u32) -> Tap {
        Tap {
            out_rate,
            in_rate: 0,
            sinc: Sinc::new(48_000, 48_000, 12),
            win: Vec::new(),
            pos: 0.0,
            primed: false,
            err: 0.0,
            vol: 0.0,
            k: (-1.0 / (0.02 * out_rate.max(1) as f32)).exp(),
        }
    }

    fn fill(&mut self, out: &mut [f32], ring: &mut Ring, shift_ms: i32, vol: f32) {
        out.iter_mut().for_each(|v| *v = 0.0);
        if ring.rate != self.in_rate {
            self.in_rate = ring.rate;
            self.sinc = Sinc::new(self.in_rate, self.out_rate, 12);
            self.primed = false;
        }
        let rate = self.in_rate as f64;
        let target = (BASE_MS + shift_ms.max(0)) as f64 / 1000.0 * rate;
        let half = self.sinc.half();
        if !self.primed {
            if ((ring.buf.len() / 2) as f64) < target {
                return;
            }
            // Лишнее выбрасываем: начинаем ровно с нужным запасом.
            let extra = ring.buf.len() / 2 - target as usize;
            ring.buf.drain(..extra * 2);
            self.win = vec![0.0; half * 2];
            self.pos = half as f64;
            self.err = 0.0;
            self.vol = 0.0;
            self.primed = true;
        }
        let frames = out.len() / 2;
        let left = (ring.buf.len() / 2) as f64 + (self.win.len() / 2) as f64 - self.pos;
        let e = left - half as f64 - target;
        // Запас скачет на размер блока — смотрим на среднее примерно за две секунды.
        let a = (frames as f64 / self.out_rate as f64 / 2.0).min(1.0);
        self.err += (e - self.err) * a;
        if e.abs() > rate * 0.25 {
            self.primed = false;
            return;
        }
        let adj = (self.err / rate * 0.1).clamp(-0.003, 0.003);
        let step = rate / self.out_rate as f64 * (1.0 + adj);
        let need = (self.pos + step * frames as f64).ceil() as usize + half + 2;
        let have = self.win.len() / 2;
        if need > have {
            let n = ((need - have) * 2).min(ring.buf.len());
            self.win.extend(ring.buf.drain(..n));
        }
        if self.win.len() / 2 < need {
            // Основной звук остановился (пауза с отпущенным устройством) — ждём запас заново.
            self.primed = false;
            return;
        }
        let goal = if ring.muted { 0.0 } else { vol };
        for f in out.chunks_exact_mut(2) {
            self.vol = goal + self.k * (self.vol - goal);
            let [l, r] = self.sinc.at(&self.win, self.pos);
            f[0] = (l * self.vol).clamp(-1.0, 1.0);
            f[1] = (r * self.vol).clamp(-1.0, 1.0);
            self.pos += step;
        }
        let drop = (self.pos as usize).saturating_sub(half);
        self.win.drain(..drop * 2);
        self.pos -= drop as f64;
    }
}

#[derive(Serialize, Clone, Default)]
pub struct SecondEv {
    name: String,
    ok: bool,
    error: String,
}

fn build(name: &str, lost: &Arc<AtomicBool>) -> Result<cpal::Stream, String> {
    let host = cpal::default_host();
    // Точное имя: подменять пропавшие наушники устройством по умолчанию здесь нельзя.
    let dev = host
        .output_devices()
        .map_err(|e| e.to_string())?
        .find(|d| d.name().map_or(false, |n| n == name))
        .ok_or("устройство не подключено")?;
    let cfg = dev.default_output_config().map_err(|e| e.to_string())?;
    let ch = cfg.channels() as usize;
    let config: cpal::StreamConfig = cfg.clone().into();
    let l2 = lost.clone();
    let err = move |e: cpal::StreamError| {
        eprintln!("glow second output: {e}");
        l2.store(true, Ordering::Relaxed);
    };
    let mut tap = Tap::new(cfg.sample_rate().0);
    let mut st: Vec<f32> = Vec::new();
    let mut pull = move |frames: usize| -> Vec<f32> {
        st.resize(frames * 2, 0.0);
        if let Ok(mut r) = RING.lock() {
            let vol = f32::from_bits(VOL.load(Ordering::Relaxed));
            tap.fill(&mut st, &mut r, SHIFT.load(Ordering::Relaxed), vol);
        }
        std::mem::take(&mut st)
    };
    macro_rules! go {
        ($t:ty, $conv:expr) => {
            dev.build_output_stream(
                &config,
                move |data: &mut [$t], _| {
                    let buf = pull(data.len() / ch.max(1));
                    for (fr, s) in data.chunks_exact_mut(ch.max(1)).zip(buf.chunks_exact(2)) {
                        if ch == 1 {
                            fr[0] = $conv((s[0] + s[1]) * 0.5);
                        } else {
                            fr.iter_mut().for_each(|v| *v = $conv(0.0));
                            fr[0] = $conv(s[0]);
                            fr[1] = $conv(s[1]);
                        }
                    }
                },
                err,
                None,
            )
        };
    }
    let s = match cfg.sample_format() {
        cpal::SampleFormat::F32 => go!(f32, |v: f32| v),
        cpal::SampleFormat::I16 => go!(i16, |v: f32| (v * 32767.0) as i16),
        cpal::SampleFormat::U16 => go!(u16, |v: f32| ((v * 0.5 + 0.5) * 65535.0) as u16),
        cpal::SampleFormat::I32 => go!(i32, |v: f32| (v as f64 * 2147483647.0) as i32),
        f => return Err(format!("формат {f:?} не поддерживается")),
    }
    .map_err(|e| e.to_string())?;
    s.play().map_err(|e| e.to_string())?;
    Ok(s)
}

fn run(rx: mpsc::Receiver<String>) {
    let lost = Arc::new(AtomicBool::new(false));
    let mut stream: Option<cpal::Stream> = None;
    let mut want = String::new();
    let mut tried = Instant::now();
    let mut told = SecondEv::default();
    loop {
        let fresh = match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(n) => {
                want = n;
                stream = None;
                true
            }
            Err(mpsc::RecvTimeoutError::Timeout) => false,
            Err(_) => return,
        };
        if lost.swap(false, Ordering::Relaxed) {
            stream = None;
        }
        // Наушники выключили и включили снова — подключаемся сами.
        if stream.is_none() && !want.is_empty() && (fresh || tried.elapsed().as_secs() >= 3) {
            tried = Instant::now();
            let r = build(&want, &lost);
            let ev = SecondEv {
                name: want.clone(),
                ok: r.is_ok(),
                error: r.as_ref().err().cloned().unwrap_or_default(),
            };
            stream = r.ok();
            if fresh || ev.ok != told.ok {
                emit("audio-second", ev.clone());
                told = ev;
            }
        }
        ON.store(stream.is_some(), Ordering::Relaxed);
    }
}

/// Второе устройство: имя ('' — выключить), громкость 0…1, сдвиг в мс (−500…500).
#[tauri::command]
pub fn audio_second(device: Option<String>, volume: Option<f32>, shift: Option<i32>) {
    if let Some(v) = volume {
        VOL.store(v.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }
    if let Some(v) = shift {
        SHIFT.store(v.clamp(-500, 500), Ordering::Relaxed);
    }
    if let Some(d) = device {
        static TX: OnceLock<Mutex<mpsc::Sender<String>>> = OnceLock::new();
        if d.is_empty() && TX.get().is_none() {
            return;
        }
        let tx = TX.get_or_init(|| {
            let (tx, rx) = mpsc::channel();
            let _ = std::thread::Builder::new()
                .name("glow-second".into())
                .spawn(move || run(rx));
            Mutex::new(tx)
        });
        let _ = tx.lock().unwrap().send(d);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Часы второго устройства спешат на 0,02 % и частота другая: запас держится, щелчков нет.
    #[test]
    fn follows_the_other_clock() {
        for (ir, or) in [(44_100u32, 48_000u32), (48_000, 48_000), (48_000, 44_100)] {
            let mut ring = Ring {
                buf: VecDeque::new(),
                rate: ir,
                muted: false,
            };
            let mut t = Tap::new(or);
            let real_or = or as f64 * 1.0002;
            let (mut n_in, mut n_out) = (0u64, 0u64);
            let mut prev = 0f32;
            let mut quiet = 0;
            let mut out = vec![0f32; 480 * 2];
            for tick in 0..60_000u64 {
                let now = tick as f64 / 1000.0;
                while (n_in as f64) < now * ir as f64 {
                    let b: Vec<f32> = (0..441)
                        .flat_map(|i| {
                            let x = (n_in + i) as f64 / ir as f64 * 220.0;
                            let v = (x * std::f64::consts::TAU).sin() as f32 * 0.5;
                            [v, v]
                        })
                        .collect();
                    ring.buf.extend(b);
                    n_in += 441;
                }
                while (n_out as f64) < now * real_or {
                    t.fill(&mut out, &mut ring, 0, 1.0);
                    n_out += 480;
                    if now > 1.0 {
                        for f in out.chunks_exact(2) {
                            // Синус 220 Гц: соседние сэмплы не отличаются больше чем на 0,016.
                            assert!((f[0] - prev).abs() < 0.02, "{ir}->{or} {now}");
                            prev = f[0];
                        }
                        quiet += !t.primed as u32;
                    } else {
                        prev = out[958];
                    }
                }
            }
            assert_eq!(quiet, 0);
            let left = ring.buf.len() as f64 / 2.0 / ir as f64;
            assert!((left - 0.06).abs() < 0.025, "{ir}->{or}: {left}");
        }
    }
}
