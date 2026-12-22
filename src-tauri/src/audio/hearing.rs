//! Защита слуха (1.35): сколько звука дошло до ушей.
//!
//! Здесь только измерение: мощность с А-взвешиванием (IEC 61672) уже после эквалайзера и
//! громкости Glow. Интерфейс раз в несколько секунд забирает накопленное (`audio_dose`),
//! добавляет громкость Windows и чувствительность наушников и считает недельную дозу
//! (`pure.js`, норма ВОЗ/МСЭ H.870: 80 дБА × 40 часов).

use serde::Serialize;
use std::sync::Mutex;

/// Звено фильтра второго порядка (прямая форма II, транспонированная), два канала.
#[derive(Clone, Copy, Default)]
struct Sec {
    b: [f64; 3],
    a: [f64; 2],
    z: [[f64; 2]; 2],
}

impl Sec {
    /// Билинейное преобразование (B0·s² + B1·s + B2) / (s² + A1·s + A2).
    fn bilinear(bs: [f64; 3], a1: f64, a2: f64, rate: f64) -> Self {
        let k = 2.0 * rate;
        let n = k * k + a1 * k + a2;
        Sec {
            b: [
                (bs[0] * k * k + bs[1] * k + bs[2]) / n,
                (2.0 * bs[2] - 2.0 * bs[0] * k * k) / n,
                (bs[0] * k * k - bs[1] * k + bs[2]) / n,
            ],
            a: [(2.0 * a2 - 2.0 * k * k) / n, (k * k - a1 * k + a2) / n],
            z: [[0.0; 2]; 2],
        }
    }

    fn run(&mut self, ch: usize, x: f64) -> f64 {
        let z = &mut self.z[ch];
        let y = self.b[0] * x + z[0];
        z[0] = self.b[1] * x - self.a[0] * y + z[1];
        z[1] = self.b[2] * x - self.a[1] * y;
        y
    }
}

/// А-взвешивание и сумма квадратов. Живёт в микшере, копится в общий счётчик.
pub struct Meter {
    rate: u32,
    s: [Sec; 3],
    gain: f64,
    sum: f64,
    n: u64,
}

#[derive(Default)]
struct Total {
    sum: f64,
    secs: f64,
}

static TOTAL: Mutex<Total> = Mutex::new(Total {
    sum: 0.0,
    secs: 0.0,
});

impl Meter {
    pub fn new(rate: u32) -> Self {
        let r = rate.max(8000) as f64;
        let w = |f: f64| 2.0 * std::f64::consts::PI * f;
        let (w1, w2, w3, w4) = (w(20.598997), w(107.65265), w(737.86223), w(12194.217));
        let s = [
            Sec::bilinear([1.0, 0.0, 0.0], 2.0 * w1, w1 * w1, r),
            Sec::bilinear([1.0, 0.0, 0.0], w2 + w3, w2 * w3, r),
            Sec::bilinear([0.0, 0.0, w4 * w4], 2.0 * w4, w4 * w4, r),
        ];
        let mut m = Meter {
            rate,
            s,
            gain: 1.0,
            sum: 0.0,
            n: 0,
        };
        m.gain = 1.0 / m.response(1000.0);
        m
    }

    /// Усиление цепочки на частоте `f` (для нормировки: на 1 кГц — ровно 0 дБ).
    fn response(&self, f: f64) -> f64 {
        let w = 2.0 * std::f64::consts::PI * f / self.rate.max(8000) as f64;
        let (c1, s1, c2, s2) = (w.cos(), w.sin(), (2.0 * w).cos(), (2.0 * w).sin());
        self.s
            .iter()
            .map(|q| {
                let nr = q.b[0] + q.b[1] * c1 + q.b[2] * c2;
                let ni = -(q.b[1] * s1 + q.b[2] * s2);
                let dr = 1.0 + q.a[0] * c1 + q.a[1] * c2;
                let di = -(q.a[0] * s1 + q.a[1] * s2);
                ((nr * nr + ni * ni) / (dr * dr + di * di)).sqrt()
            })
            .product()
    }

    pub fn feed(&mut self, st: &[f32]) {
        for f in st.chunks_exact(2) {
            for ch in 0..2 {
                let mut x = f[ch] as f64;
                for s in self.s.iter_mut() {
                    x = s.run(ch, x);
                }
                x *= self.gain;
                self.sum += x * x;
            }
        }
        self.n += (st.len() / 2) as u64;
        // Раз в полсекунды — в общий счётчик; занят — в следующий раз (звук не ждёт).
        if self.n * 2 >= self.rate as u64 {
            if let Ok(mut t) = TOTAL.try_lock() {
                let secs = self.n as f64 / self.rate.max(1) as f64;
                // Среднее двух ушей, умноженное на время.
                t.sum += self.sum / 2.0 / self.n as f64 * secs;
                t.secs += secs;
                self.sum = 0.0;
                self.n = 0;
            }
        }
    }
}

#[derive(Serialize, Default)]
pub struct Dose {
    /// Сколько секунд звучало с прошлого запроса.
    secs: f64,
    /// Средний квадрат сигнала с А-взвешиванием (1.0 — квадрат полной шкалы).
    ms: f64,
    /// Громкость Windows, дБ (0 — максимум). None — не узнать.
    sys_db: Option<f64>,
    /// Наушники это или колонки. None — не узнать.
    headphones: Option<bool>,
    device: String,
}

/// Забрать накопленное и начать считать заново.
#[tauri::command]
pub async fn audio_dose() -> Dose {
    let (sum, secs) = {
        let mut t = TOTAL.lock().unwrap_or_else(|e| e.into_inner());
        let r = (t.sum, t.secs);
        *t = Total::default();
        r
    };
    let name = super::device_name();
    let (device, sys_db, headphones) =
        tauri::async_runtime::spawn_blocking(move || endpoint(&name))
            .await
            .unwrap_or_default();
    Dose {
        secs,
        ms: if secs > 0.0 { sum / secs } else { 0.0 },
        sys_db,
        headphones,
        device,
    }
}

/// Имя устройства, громкость Windows в дБ и «это наушники».
#[cfg(windows)]
fn endpoint(want: &str) -> (String, Option<f64>, Option<bool>) {
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator,
        PKEY_AudioEndpoint_FormFactor, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ,
    };
    unsafe fn name_of(d: &IMMDevice) -> String {
        d.OpenPropertyStore(STGM_READ)
            .and_then(|p| p.GetValue(&PKEY_Device_FriendlyName))
            .map(|v| v.to_string())
            .unwrap_or_default()
    }
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(en): Result<IMMDeviceEnumerator, _> =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
        else {
            return Default::default();
        };
        let mut dev: Option<IMMDevice> = None;
        if !want.is_empty() {
            if let Ok(list) = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) {
                for i in 0..list.GetCount().unwrap_or(0) {
                    if let Ok(d) = list.Item(i) {
                        if name_of(&d) == want {
                            dev = Some(d);
                            break;
                        }
                    }
                }
            }
        }
        let Some(dev) = dev.or_else(|| en.GetDefaultAudioEndpoint(eRender, eConsole).ok()) else {
            return Default::default();
        };
        let db = dev
            .Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
            .ok()
            .and_then(|v| {
                if v.GetMute().map(|m| m.as_bool()).unwrap_or(false) {
                    return Some(-120.0);
                }
                v.GetMasterVolumeLevel().ok().map(|x| x as f64)
            });
        let name = name_of(&dev);
        // 3 — наушники, 5 — гарнитура (EndpointFormFactor).
        let form = dev
            .OpenPropertyStore(STGM_READ)
            .and_then(|p| p.GetValue(&PKEY_AudioEndpoint_FormFactor))
            .ok()
            .and_then(|v| u32::try_from(&v).ok());
        let head = form.map(|f| f == 3 || f == 5 || named_headphones(&name));
        (name, db, head)
    }
}

#[cfg(not(windows))]
fn endpoint(want: &str) -> (String, Option<f64>, Option<bool>) {
    let h = named_headphones(want);
    (want.to_string(), None, h.then_some(true))
}

/// Многие USB-ЦАП и Bluetooth-наушники называют себя «динамиками» — смотрим и на имя.
fn named_headphones(n: &str) -> bool {
    let n = n.to_lowercase();
    ["наушник", "гарнитур", "headphone", "headset", "earphone", "buds", "airpods", "wh-1000", "wf-1000"]
        .iter()
        .any(|k| n.contains(k))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_weighting() {
        for rate in [44100, 48000, 96000] {
            let m = Meter::new(rate);
            let db = |f: f64| 20.0 * (m.gain * m.response(f)).log10();
            assert!(db(1000.0).abs() < 0.01);
            assert!((db(100.0) + 19.1).abs() < 0.3, "{}", db(100.0));
            assert!((db(4000.0) - 1.0).abs() < 0.5, "{}", db(4000.0));
        }
    }

    #[test]
    fn sine_power() {
        let mut m = Meter::new(48000);
        let st: Vec<f32> = (0..23000)
            .flat_map(|i| {
                let v = (i as f32 * 1000.0 * std::f32::consts::TAU / 48000.0).sin();
                [v, v]
            })
            .collect();
        m.feed(&st);
        let ms = m.sum / 2.0 / m.n as f64;
        assert!((10.0 * ms.log10() + 3.01).abs() < 0.1, "{ms}");
    }
}
