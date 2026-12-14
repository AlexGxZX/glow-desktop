//! WMA и прочие форматы, которые умеет сама Windows, — через Media Foundation.

use std::path::Path;
use std::sync::Once;

use windows::core::{GUID, HSTRING, PROPVARIANT};
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

static START: Once = Once::new();

const AUDIO: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;

pub struct MfSource {
    reader: IMFSourceReader,
    /// Поток звука: первый звуковой или выбранная дорожка видео (1.26).
    stream: u32,
    rate: u32,
    ch: usize,
    total: Option<u64>,
    skip: u64,
    /// После перемотки: кадр, с которого должен начаться звук. В видео Media Foundation
    /// встаёт на ключевой кадр картинки — лишнее до цели выбрасываем по меткам времени.
    want: Option<u64>,
    codec: String,
}

// Source reader работает в многопоточной квартире COM: его можно передать в поток декодера.
unsafe impl Send for MfSource {}

impl MfSource {
    pub fn open(path: &Path, stream: Option<u32>) -> Result<Self, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            START.call_once(|| {
                let _ = MFStartup(MF_VERSION, MFSTARTUP_FULL);
            });
            let url = HSTRING::from(path.as_os_str());
            let reader = MFCreateSourceReaderFromURL(&url, None)
                .map_err(|_| super::decode::UNSUPPORTED.to_string())?;
            // Выбранная дорожка видео — только если это правда звук.
            let is_audio = |i: u32| {
                reader
                    .GetNativeMediaType(i, 0)
                    .and_then(|t| t.GetGUID(&MF_MT_MAJOR_TYPE))
                    .map_or(false, |g| g == MFMediaType_Audio)
            };
            let stream = match stream {
                Some(i) if is_audio(i) => i,
                _ => AUDIO,
            };
            let native = reader
                .GetNativeMediaType(stream, 0)
                .and_then(|t| t.GetGUID(&MF_MT_SUBTYPE))
                .ok();
            let codec = match native {
                Some(g) if g == MFAudioFormat_AAC => "AAC",
                Some(g) if g == MFAudioFormat_Dolby_AC3 => "AC3",
                Some(g) if g == MFAudioFormat_Dolby_DDPlus => "E-AC3",
                Some(g) if g == MFAudioFormat_MP3 => "MP3",
                Some(g) if g == MFAudioFormat_Opus => "Opus",
                _ => "WMA",
            }
            .to_string();
            let _ = reader.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false);
            reader
                .SetStreamSelection(stream, true)
                .map_err(|_| super::decode::UNSUPPORTED.to_string())?;
            let mt = MFCreateMediaType().map_err(|e| e.to_string())?;
            mt.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)
                .map_err(|e| e.to_string())?;
            mt.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_Float)
                .map_err(|e| e.to_string())?;
            reader
                .SetCurrentMediaType(stream, None, &mt)
                .map_err(|_| super::decode::UNSUPPORTED.to_string())?;
            let cur = reader
                .GetCurrentMediaType(stream)
                .map_err(|e| e.to_string())?;
            let rate = cur
                .GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND)
                .unwrap_or(44100);
            let ch = cur.GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS).unwrap_or(2).max(1) as usize;
            let total = reader
                .GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE.0 as u32, &MF_PD_DURATION)
                .ok()
                .and_then(|v| u64::try_from(&v).ok())
                .map(|hns| (hns as f64 / 1e7 * rate as f64) as u64);
            Ok(MfSource {
                reader,
                stream,
                rate,
                ch,
                total,
                skip: 0,
                want: None,
                codec,
            })
        }
    }
}

impl super::decode::Source for MfSource {
    fn rate(&self) -> u32 {
        self.rate
    }
    fn channels(&self) -> usize {
        self.ch
    }
    fn total_frames(&self) -> Option<u64> {
        self.total
    }
    fn codec(&self) -> String {
        self.codec.clone()
    }

    fn next_block(&mut self) -> Result<Option<Vec<f32>>, String> {
        unsafe {
            loop {
                let mut flags = 0u32;
                let mut ts = 0i64;
                let mut sample: Option<IMFSample> = None;
                self.reader
                    .ReadSample(
                        self.stream,
                        0,
                        None,
                        Some(&mut flags),
                        Some(&mut ts),
                        Some(&mut sample),
                    )
                    .map_err(|e| e.to_string())?;
                if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                    return Ok(None);
                }
                let Some(s) = sample else { continue };
                let buf = s.ConvertToContiguousBuffer().map_err(|e| e.to_string())?;
                let mut ptr: *mut u8 = std::ptr::null_mut();
                let mut len = 0u32;
                buf.Lock(&mut ptr, None, Some(&mut len))
                    .map_err(|e| e.to_string())?;
                let n = len as usize / 4;
                let mut out = std::slice::from_raw_parts(ptr as *const f32, n).to_vec();
                let _ = buf.Unlock();
                if let Some(want) = self.want.take() {
                    let at = (ts.max(0) as f64 / 1e7 * self.rate as f64).round() as u64;
                    self.skip = want.saturating_sub(at);
                }
                if self.skip > 0 {
                    let drop = (self.skip as usize * self.ch).min(out.len());
                    self.skip -= (drop / self.ch) as u64;
                    out.drain(..drop);
                    if out.is_empty() {
                        continue;
                    }
                }
                return Ok(Some(out));
            }
        }
    }

    fn seek(&mut self, frame: u64) -> Result<(), String> {
        let hns = (frame as f64 / self.rate as f64 * 1e7) as i64;
        let pv = PROPVARIANT::from(hns);
        unsafe {
            self.reader
                .SetCurrentPosition(&GUID::zeroed(), &pv)
                .map_err(|e| e.to_string())?;
        }
        self.skip = 0;
        self.want = Some(frame);
        Ok(())
    }
}
