//! Эксклюзивный режим WASAPI (1.38): Glow выводит звук прямо в драйвер, мимо микшера Windows.
//! Частота устройства — как у трека, без пересчёта; другие программы в это время молчат,
//! поэтому на паузе и при открытом видео устройство отпускается (см. `host_loop`).

/// Формат сэмплов, который принял драйвер.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Fmt {
    /// 32 бита, из них значащих 32 или 24.
    I32,
    /// 24 бита в трёх байтах.
    I24,
    I16,
    F32,
}

impl Fmt {
    pub fn bytes(self) -> usize {
        match self {
            Fmt::I32 | Fmt::F32 => 4,
            Fmt::I24 => 3,
            Fmt::I16 => 2,
        }
    }
    pub fn bits(self) -> u16 {
        self.bytes() as u16 * 8
    }
}

/// Стерео f32 → байты драйвера. Шкала 2ⁿ⁻¹ — как у декодеров: 16 и 24 бита из файла
/// возвращаются в те же числа до бита (при громкости 100 % и без обработки).
pub fn pack(st: &[f32], ch: usize, fmt: Fmt, out: &mut [u8]) {
    let b = fmt.bytes();
    for (f, o) in st.chunks_exact(2).zip(out.chunks_exact_mut(b * ch.max(1))) {
        o.iter_mut().for_each(|v| *v = 0);
        for c in 0..ch.clamp(1, 2) {
            let v = if ch == 1 { (f[0] + f[1]) * 0.5 } else { f[c] };
            let o = &mut o[c * b..(c + 1) * b];
            let int = |k: f64| (v as f64 * k).round().clamp(-k, k - 1.0) as i32;
            match fmt {
                Fmt::F32 => o.copy_from_slice(&v.to_le_bytes()),
                Fmt::I32 => o.copy_from_slice(&int(2147483648.0).to_le_bytes()),
                Fmt::I24 => o.copy_from_slice(&int(8388608.0).to_le_bytes()[..3]),
                Fmt::I16 => o.copy_from_slice(&int(32768.0).to_le_bytes()[..2]),
            }
        }
    }
}

/// Частота для трека `want` из тех, что умеет устройство: та же, иначе кратная, иначе 48/44,1 кГц.
pub fn best_rate(rates: &[u32], want: u32) -> Option<u32> {
    if rates.contains(&want) {
        return Some(want);
    }
    let family = |r: &&u32| want > 0 && (**r % want == 0 || want % **r == 0);
    rates
        .iter()
        .filter(family)
        .max()
        .or_else(|| rates.iter().find(|r| **r == 48_000))
        .or_else(|| rates.iter().max())
        .copied()
}

#[cfg(windows)]
pub use win::open;

#[cfg(windows)]
pub mod win {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{mpsc, Arc, Mutex};
    use std::thread::JoinHandle;
    use std::time::Duration;

    use windows::core::{w, GUID, HRESULT};
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioClient, IAudioRenderClient, IMMDevice, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_E_BUFFER_SIZE_NOT_ALIGNED, AUDCLNT_SHAREMODE_EXCLUSIVE,
        AUDCLNT_STREAMFLAGS_EVENTCALLBACK, DEVICE_STATE_ACTIVE, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
        WAVEFORMATEXTENSIBLE_0,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ,
    };
    use windows::Win32::System::Threading::{
        AvRevertMmThreadCharacteristics, AvSetMmThreadCharacteristicsW, CreateEventW,
        WaitForSingleObject,
    };

    use super::super::Mixer;
    use super::{best_rate, pack, Fmt};

    const PCM: GUID = GUID::from_u128(0x00000001_0000_0010_8000_00aa00389b71);
    const FLOAT: GUID = GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);
    const RATES: [u32; 8] = [
        44_100, 48_000, 88_200, 96_000, 176_400, 192_000, 352_800, 384_000,
    ];

    pub struct Opened {
        pub name: String,
        pub rate: u32,
        pub channels: u16,
        pub bits: u16,
        pub rates: Vec<u32>,
        pub stream: Stream,
    }

    pub struct Stream {
        stop: Arc<AtomicBool>,
        th: Option<JoinHandle<()>>,
    }

    impl Drop for Stream {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::Relaxed);
            if let Some(t) = self.th.take() {
                let _ = t.join();
            }
        }
    }

    fn wave(rate: u32, ch: u16, fmt: Fmt, valid: u16) -> WAVEFORMATEXTENSIBLE {
        let align = ch * fmt.bytes() as u16;
        WAVEFORMATEXTENSIBLE {
            Format: WAVEFORMATEX {
                wFormatTag: 0xFFFE,
                nChannels: ch,
                nSamplesPerSec: rate,
                nAvgBytesPerSec: rate * align as u32,
                nBlockAlign: align,
                wBitsPerSample: fmt.bits(),
                cbSize: 22,
            },
            Samples: WAVEFORMATEXTENSIBLE_0 {
                wValidBitsPerSample: valid,
            },
            dwChannelMask: match ch {
                1 => 0x4,
                2 => 0x3,
                6 => 0x3F,
                8 => 0x63F,
                _ => 0,
            },
            SubFormat: if fmt == Fmt::F32 { FLOAT } else { PCM },
        }
    }

    unsafe fn supported(c: &IAudioClient, rate: u32, ch: u16) -> Option<(Fmt, u16)> {
        [
            (Fmt::I32, 32),
            (Fmt::I32, 24),
            (Fmt::I24, 24),
            (Fmt::F32, 32),
            (Fmt::I16, 16),
        ]
        .into_iter()
        .find(|(f, v)| {
            let w = wave(rate, ch, *f, *v);
            c.IsFormatSupported(AUDCLNT_SHAREMODE_EXCLUSIVE, &w.Format, None) == HRESULT(0)
        })
    }

    unsafe fn name_of(d: &IMMDevice) -> String {
        d.OpenPropertyStore(STGM_READ)
            .and_then(|p| p.GetValue(&PKEY_Device_FriendlyName))
            .map(|v| v.to_string())
            .unwrap_or_default()
    }

    unsafe fn device(want: &str) -> windows::core::Result<IMMDevice> {
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        if !want.is_empty() {
            let list = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            for i in 0..list.GetCount()? {
                let d = list.Item(i)?;
                if name_of(&d) == want {
                    return Ok(d);
                }
            }
        }
        en.GetDefaultAudioEndpoint(eRender, eConsole)
    }

    struct Ready {
        client: IAudioClient,
        render: IAudioRenderClient,
        event: HANDLE,
        frames: u32,
        fmt: Fmt,
        ch: u16,
    }

    type Info = (String, u32, u16, u16, Vec<u32>);

    unsafe fn setup(name: &str, want: u32) -> Result<(Ready, Info), String> {
        let e = |e: windows::core::Error| e.message();
        let dev = device(name).map_err(e)?;
        let mut client: IAudioClient = dev.Activate(CLSCTX_ALL, None).map_err(e)?;
        let mix = client.GetMixFormat().map_err(e)?;
        let mix_ch = (*mix).nChannels;
        windows::Win32::System::Com::CoTaskMemFree(Some(mix as *const _));
        // Стерео, а если драйвер берёт только «родное» число каналов (7.1) — его.
        let pick = |c: &IAudioClient, ch: u16| -> Vec<u32> {
            RATES
                .into_iter()
                .filter(|r| supported(c, *r, ch).is_some())
                .collect()
        };
        let (mut ch, mut rates) = (2, pick(&client, 2));
        if rates.is_empty() && mix_ch != 2 {
            ch = mix_ch;
            rates = pick(&client, mix_ch);
        }
        let rate = best_rate(&rates, want)
            .ok_or("устройство не поддерживает эксклюзивный режим")?;
        let (fmt, valid) = supported(&client, rate, ch).ok_or("формат не поддерживается")?;
        let wf = wave(rate, ch, fmt, valid);
        let mut period = 0i64;
        client
            .GetDevicePeriod(Some(&mut period), None)
            .map_err(e)?;
        // 10 мс и больше: меньше запас — риск щелчков под нагрузкой, а задержка плееру не важна.
        let mut dur = period.max(100_000);
        let init = |c: &IAudioClient, dur: i64| {
            c.Initialize(
                AUDCLNT_SHAREMODE_EXCLUSIVE,
                AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
                dur,
                dur,
                &wf.Format,
                None,
            )
        };
        if let Err(x) = init(&client, dur) {
            if x.code() != AUDCLNT_E_BUFFER_SIZE_NOT_ALIGNED {
                return Err(e(x));
            }
            // Драйвер просит буфер кратного размера: берём ближайший и открываем заново.
            let n = client.GetBufferSize().map_err(e)?;
            dur = (10_000_000.0 * n as f64 / rate as f64).round() as i64;
            client = dev.Activate(CLSCTX_ALL, None).map_err(e)?;
            init(&client, dur).map_err(e)?;
        }
        let event = CreateEventW(None, false, false, None).map_err(e)?;
        let rest = || -> windows::core::Result<(u32, IAudioRenderClient)> {
            client.SetEventHandle(event)?;
            Ok((client.GetBufferSize()?, client.GetService()?))
        };
        let (frames, render) = match rest() {
            Ok(v) => v,
            Err(x) => {
                let _ = CloseHandle(event);
                return Err(e(x));
            }
        };
        Ok((
            Ready {
                client,
                render,
                event,
                frames,
                fmt,
                ch,
            },
            (name_of(&dev), rate, ch, valid, rates),
        ))
    }

    unsafe fn play(r: &Ready, mixer: &Mutex<Mixer>, stop: &AtomicBool) -> windows::core::Result<()> {
        let mut st = vec![0f32; r.frames as usize * 2];
        let bytes = r.frames as usize * r.ch as usize * r.fmt.bytes();
        let mut feed = |silent: bool| -> windows::core::Result<()> {
            if silent {
                st.iter_mut().for_each(|v| *v = 0.0);
            } else {
                match mixer.lock() {
                    Ok(mut m) => m.render(&mut st),
                    Err(_) => st.iter_mut().for_each(|v| *v = 0.0),
                }
            }
            let p = r.render.GetBuffer(r.frames)?;
            pack(
                &st,
                r.ch as usize,
                r.fmt,
                std::slice::from_raw_parts_mut(p, bytes),
            );
            r.render.ReleaseBuffer(r.frames, 0)
        };
        feed(true)?;
        r.client.Start()?;
        while !stop.load(Ordering::Relaxed) {
            if WaitForSingleObject(r.event, 2000) != WAIT_OBJECT_0 {
                return Err(windows::core::Error::from_win32());
            }
            feed(false)?;
        }
        r.client.Stop()
    }

    /// Открыть устройство только для Glow; `want` — желаемая частота. `ready` вызывается
    /// до начала звука, когда частота уже известна.
    pub fn open(
        name: &str,
        want: u32,
        mixer: &Arc<Mutex<Mixer>>,
        lost: &Arc<AtomicBool>,
        ready: impl FnOnce(u32),
    ) -> Result<Opened, String> {
        let (tx, rx) = mpsc::channel::<Result<Info, String>>();
        let (go_tx, go_rx) = mpsc::channel::<()>();
        let stop = Arc::new(AtomicBool::new(false));
        let (name, m, l, s) = (
            name.to_string(),
            mixer.clone(),
            lost.clone(),
            stop.clone(),
        );
        let th = std::thread::Builder::new()
            .name("glow-exclusive".into())
            .spawn(move || unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let r = match setup(&name, want) {
                    Ok((r, info)) => {
                        let _ = tx.send(Ok(info));
                        r
                    }
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        return;
                    }
                };
                if go_rx.recv().is_ok() {
                    let mut idx = 0u32;
                    let mm = AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut idx);
                    if let Err(e) = play(&r, &m, &s) {
                        eprintln!("glow exclusive: {e}");
                        if !s.load(Ordering::Relaxed) {
                            l.store(true, Ordering::Relaxed);
                        }
                    }
                    if let Ok(h) = mm {
                        let _ = AvRevertMmThreadCharacteristics(h);
                    }
                }
                let _ = CloseHandle(r.event);
            })
            .map_err(|e| e.to_string())?;
        let stream = Stream { stop, th: Some(th) };
        let (name, rate, channels, bits, rates) = rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "устройство не ответило".to_string())??;
        ready(rate);
        let _ = go_tx.send(());
        Ok(Opened {
            name,
            rate,
            channels,
            bits,
            rates,
            stream,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bit_perfect() {
        let ints: Vec<i32> = vec![-32768, -32767, -1, 0, 1, 2, 12345, 32767];
        let st: Vec<f32> = ints.iter().map(|v| *v as f32 / 32768.0).collect();
        let mut out = vec![0u8; ints.len() * 2];
        pack(&st, 2, Fmt::I16, &mut out);
        for (o, v) in out.chunks(2).zip(&ints) {
            assert_eq!(i16::from_le_bytes([o[0], o[1]]) as i32, *v);
        }
        let ints: Vec<i32> = vec![-8388608, -8388607, -1, 1, 7654321, 8388607];
        let st: Vec<f32> = ints.iter().map(|v| *v as f32 / 8388608.0).collect();
        let mut o4 = vec![0u8; ints.len() * 4];
        pack(&st, 2, Fmt::I32, &mut o4);
        let mut o3 = vec![0u8; ints.len() * 3];
        pack(&st, 2, Fmt::I24, &mut o3);
        for (i, v) in ints.iter().enumerate() {
            let a = i32::from_le_bytes(o4[i * 4..i * 4 + 4].try_into().unwrap());
            assert_eq!(a, v << 8);
            let b = &o3[i * 3..i * 3 + 3];
            assert_eq!(i32::from_le_bytes([0, b[0], b[1], b[2]]) >> 8, *v);
        }
    }

    #[test]
    fn rates() {
        let r = [44_100, 48_000, 96_000];
        assert_eq!(best_rate(&r, 44_100), Some(44_100));
        assert_eq!(best_rate(&r, 192_000), Some(96_000));
        assert_eq!(best_rate(&r, 88_200), Some(44_100));
        assert_eq!(best_rate(&r, 32_000), Some(96_000).or(Some(48_000)));
        assert_eq!(best_rate(&[], 44_100), None);
    }
}
