//! Декодеры: Symphonia (MP3, FLAC, ALAC, AAC, WAV, AIFF, OGG Vorbis, CAF), APE,
//! DSD (DSF/DFF, свой перевод в PCM), WMA через Media Foundation Windows и (1.30)
//! AC-3, E-AC-3, DTS, TrueHD, Opus через ffmpeg.exe.

use std::fs::File;
use std::io::BufReader;
use std::path::Path;

use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

/// Источник PCM в родной частоте файла. Сэмплы чередуются по каналам.
pub trait Source: Send {
    fn rate(&self) -> u32;
    fn channels(&self) -> usize;
    /// Длина в кадрах (сэмплах на канал), если известна.
    fn total_frames(&self) -> Option<u64>;
    fn bits(&self) -> u32 {
        0
    }
    fn codec(&self) -> String;
    /// Следующий кусок; None — конец файла.
    fn next_block(&mut self) -> Result<Option<Vec<f32>>, String>;
    /// Перейти к кадру. После перехода первый кусок начинается ровно с него.
    fn seek(&mut self, frame: u64) -> Result<(), String>;
}

/// Ошибка «этот формат ядро не читает» — интерфейс тогда играет трек старым движком.
pub const UNSUPPORTED: &str = "unsupported";

pub fn open(path: &Path) -> Result<Box<dyn Source>, String> {
    // Трек из CUE (1.22): кусок большого файла.
    let ps = path.to_string_lossy();
    if crate::cue::is_cue_path(&ps) {
        let seg = crate::cue::resolve(&ps)?;
        let inner = open_file(&seg.file)?;
        return Ok(Box::new(CueSource::new(inner, seg.start, seg.end)?));
    }
    // Трек Яндекс Музыки (1.29): поток из сети в память, без файла на диске.
    if crate::yandex::is_ym(&ps) {
        let (stream, ext) = crate::yandex::open(&ps)?;
        let mss = MediaSourceStream::new(Box::new(stream), Default::default());
        return Ok(Box::new(SymSource::from_stream(mss, ext, None)?));
    }
    // Звуковая дорожка видео (1.26): «файл*id:поток».
    if let Some((file, sel)) = crate::video::split_track(&ps) {
        return open_sel(Path::new(file), Some(sel));
    }
    open_file(path)
}

fn open_file(path: &Path) -> Result<Box<dyn Source>, String> {
    open_sel(path, None)
}

/// `sel` — выбранная дорожка видео: (номер для Symphonia, номер потока для Media Foundation).
fn open_sel(path: &Path, sel: Option<(u32, u32)>) -> Result<Box<dyn Source>, String> {
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "ape" => Ok(Box::new(ApeSource::open(path)?)),
        "dsf" | "dff" => Ok(Box::new(super::dsd::DsdSource::open(path)?)),
        "wma" | "asf" | "wmv" => {
            open_mf(path, None).or_else(|e| open_ff(path, None).map_err(|_| e))
        }
        _ => match SymSource::open(path, &ext, sel.map(|s| s.0)) {
            Ok(s) => Ok(Box::new(s)),
            // AC-3, E-AC-3, DTS, TrueHD, Opus — через ffmpeg (1.30): в Windows 11 24H2
            // AC-3 из Media Foundation убран. Media Foundation — последний запасной путь.
            Err(e) => open_ff(path, sel.map(|s| s.1))
                .or_else(|_| open_mf(path, sel.map(|s| s.1)))
                .map_err(|_| e),
        },
    }
}

/// Кусок файла от `start` до `end` (трек из CUE): время и длина считаются от начала куска.
pub struct CueSource {
    inner: Box<dyn Source>,
    start: u64,
    end: Option<u64>,
    /// Текущий кадр внутри файла.
    at: u64,
}

impl CueSource {
    fn new(mut inner: Box<dyn Source>, start: f64, end: Option<f64>) -> Result<Self, String> {
        let r = inner.rate().max(1) as f64;
        let start = (start * r).round() as u64;
        let mut end = end.map(|e| (e * r).round() as u64);
        if let (Some(e), Some(t)) = (end, inner.total_frames()) {
            end = Some(e.min(t));
        }
        if start > 0 {
            inner.seek(start)?;
        }
        Ok(CueSource {
            inner,
            start,
            end,
            at: start,
        })
    }
}

impl Source for CueSource {
    fn rate(&self) -> u32 {
        self.inner.rate()
    }
    fn channels(&self) -> usize {
        self.inner.channels()
    }
    fn total_frames(&self) -> Option<u64> {
        match self.end {
            Some(e) => Some(e.saturating_sub(self.start)),
            None => self
                .inner
                .total_frames()
                .map(|t| t.saturating_sub(self.start)),
        }
    }
    fn bits(&self) -> u32 {
        self.inner.bits()
    }
    fn codec(&self) -> String {
        self.inner.codec()
    }
    fn next_block(&mut self) -> Result<Option<Vec<f32>>, String> {
        if let Some(e) = self.end {
            if self.at >= e {
                return Ok(None);
            }
        }
        let Some(mut b) = self.inner.next_block()? else {
            return Ok(None);
        };
        let ch = self.channels().max(1);
        let n = (b.len() / ch) as u64;
        if let Some(e) = self.end {
            if self.at + n > e {
                b.truncate(((e - self.at) as usize) * ch);
            }
        }
        self.at += (b.len() / ch) as u64;
        Ok(Some(b))
    }
    fn seek(&mut self, frame: u64) -> Result<(), String> {
        let mut f = self.start + frame;
        if let Some(e) = self.end {
            f = f.min(e);
        }
        self.at = f;
        self.inner.seek(f)
    }
}

#[cfg(windows)]
fn open_mf(path: &Path, stream: Option<u32>) -> Result<Box<dyn Source>, String> {
    Ok(Box::new(super::mf::MfSource::open(path, stream)?))
}

#[cfg(not(windows))]
fn open_mf(_path: &Path, _stream: Option<u32>) -> Result<Box<dyn Source>, String> {
    Err(UNSUPPORTED.into())
}

fn open_ff(path: &Path, stream: Option<u32>) -> Result<Box<dyn Source>, String> {
    Ok(Box::new(super::ffmpeg::FfSource::open(path, stream)?))
}

// ---------------- Symphonia ----------------

pub struct SymSource {
    format: Box<dyn FormatReader>,
    dec: Box<dyn symphonia::core::codecs::Decoder>,
    track_id: u32,
    rate: u32,
    ch: usize,
    bits: u32,
    total: Option<u64>,
    codec: String,
    buf: Option<SampleBuffer<f32>>,
    /// Кадр, с которого должен начаться звук после перехода (точная перемотка).
    target: Option<u64>,
}

/// Разгон перед местом перехода: MP3, AAC и Vorbis восстанавливают кадр по предыдущим, и без них первые доли
/// секунды звучат иначе, чем при обычной игре. Разгон декодируем и выбрасываем.
const WARM: u64 = 9216;

impl SymSource {
    /// Метка времени дорожки в кадрах.
    fn frame_of(&self, ts: u64) -> u64 {
        let tb = self
            .format
            .tracks()
            .iter()
            .find(|t| t.id == self.track_id)
            .and_then(|t| t.codec_params.time_base);
        match tb {
            Some(tb) if tb.numer != 1 || tb.denom != self.rate => {
                (ts as f64 * tb.numer as f64 / tb.denom as f64 * self.rate as f64).round() as u64
            }
            _ => ts,
        }
    }

    fn open(path: &Path, ext: &str, want: Option<u32>) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| e.to_string())?;
        let mss = MediaSourceStream::new(Box::new(file), Default::default());
        Self::from_stream(mss, ext, want)
    }

    fn from_stream(mss: MediaSourceStream, ext: &str, want: Option<u32>) -> Result<Self, String> {
        let mut hint = Hint::new();
        if !ext.is_empty() {
            hint.with_extension(ext);
        }
        let fmt_opts = FormatOptions {
            enable_gapless: true,
            ..Default::default()
        };
        let probed = symphonia::default::get_probe()
            .format(&hint, mss, &fmt_opts, &MetadataOptions::default())
            .map_err(|e| match e {
                SymError::Unsupported(_) => UNSUPPORTED.to_string(),
                e => e.to_string(),
            })?;
        let format = probed.format;
        // В видео первая дорожка обычно картинка: берём выбранную звуковую или первую,
        // для которой есть кодек.
        let track = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL && want.map_or(true, |w| t.id == w))
            .ok_or_else(|| UNSUPPORTED.to_string())?;
        let cp = track.codec_params.clone();
        let dec = symphonia::default::get_codecs()
            .make(&cp, &DecoderOptions::default())
            .map_err(|_| UNSUPPORTED.to_string())?;
        let codec = symphonia::default::get_codecs()
            .get_codec(cp.codec)
            .map(|d| d.short_name.to_uppercase())
            .unwrap_or_default();
        Ok(SymSource {
            track_id: track.id,
            rate: cp.sample_rate.unwrap_or(44100),
            ch: cp.channels.map(|c| c.count()).unwrap_or(2).max(1),
            bits: cp.bits_per_sample.unwrap_or(0),
            total: cp.n_frames,
            codec,
            format,
            dec,
            buf: None,
            target: None,
        })
    }
}

impl Source for SymSource {
    fn rate(&self) -> u32 {
        self.rate
    }
    fn channels(&self) -> usize {
        self.ch
    }
    fn total_frames(&self) -> Option<u64> {
        self.total
    }
    fn bits(&self) -> u32 {
        self.bits
    }
    fn codec(&self) -> String {
        self.codec.clone()
    }

    fn next_block(&mut self) -> Result<Option<Vec<f32>>, String> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(p) => p,
                Err(SymError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => {
                    return Ok(None)
                }
                Err(SymError::ResetRequired) => return Ok(None),
                Err(e) => return Err(e.to_string()),
            };
            if packet.track_id() != self.track_id {
                continue;
            }
            let audio = match self.dec.decode(&packet) {
                Ok(a) => a,
                // Битый кадр пропускаем, как делают все плееры.
                Err(SymError::DecodeError(_)) | Err(SymError::IoError(_)) => continue,
                Err(e) => return Err(e.to_string()),
            };
            let spec = *audio.spec();
            let frames = audio.frames();
            if frames == 0 {
                continue;
            }
            let need = audio.capacity() as u64;
            if self.buf.as_ref().map_or(true, |b| {
                b.capacity() < need as usize * spec.channels.count()
            }) {
                self.buf = Some(SampleBuffer::<f32>::new(need, spec));
            }
            let buf = self.buf.as_mut().unwrap();
            buf.copy_interleaved_ref(audio);
            let ch = spec.channels.count().max(1);
            self.ch = ch;
            let mut s = buf.samples().to_vec();
            if let Some(to) = self.target {
                // Место куска берём из файла, а не считаем от начала: битый или пустой кадр не сдвинет звук.
                let at = self.frame_of(packet.ts());
                if at + frames as u64 <= to {
                    continue;
                }
                self.target = None;
                if at < to {
                    s.drain(..(to - at) as usize * ch);
                } else if at - to <= self.rate as u64 {
                    s.splice(0..0, std::iter::repeat_n(0.0, (at - to) as usize * ch));
                }
            }
            return Ok(Some(s));
        }
    }

    fn seek(&mut self, frame: u64) -> Result<(), String> {
        // Полкадра сверху: 3,3 с × 44 100 в дробных числах чуть меньше целого, и переход попадал на кадр раньше.
        let from = frame.saturating_sub(WARM) as f64 + 0.5;
        let to = SeekTo::Time {
            time: Time::from(from / self.rate as f64),
            track_id: Some(self.track_id),
        };
        self.format
            .seek(SeekMode::Accurate, to)
            .map_err(|e| e.to_string())?;
        self.dec.reset();
        self.target = Some(frame);
        Ok(())
    }
}

// ---------------- APE (Monkey's Audio) ----------------

pub struct ApeSource {
    dec: ape_decoder::ApeDecoder<BufReader<File>>,
    rate: u32,
    ch: usize,
    bits: u32,
    total: u64,
    frames: u32,
    float: bool,
    frame: u32,
    skip: usize,
}

impl ApeSource {
    fn open(path: &Path) -> Result<Self, String> {
        let f = File::open(path).map_err(|e| e.to_string())?;
        let dec = ape_decoder::ApeDecoder::new(BufReader::new(f)).map_err(|e| e.to_string())?;
        let i = dec.info().clone();
        Ok(ApeSource {
            rate: i.sample_rate,
            ch: i.channels.max(1) as usize,
            bits: i.bits_per_sample as u32,
            total: i.total_samples,
            frames: i.total_frames,
            float: i.is_floating_point,
            dec,
            frame: 0,
            skip: 0,
        })
    }
}

impl Source for ApeSource {
    fn rate(&self) -> u32 {
        self.rate
    }
    fn channels(&self) -> usize {
        self.ch
    }
    fn total_frames(&self) -> Option<u64> {
        Some(self.total)
    }
    fn bits(&self) -> u32 {
        self.bits
    }
    fn codec(&self) -> String {
        "APE".into()
    }

    fn next_block(&mut self) -> Result<Option<Vec<f32>>, String> {
        if self.frame >= self.frames {
            return Ok(None);
        }
        let pcm = self
            .dec
            .decode_frame(self.frame)
            .map_err(|e| e.to_string())?;
        self.frame += 1;
        let mut out = pcm_to_f32(&pcm, self.bits, self.float);
        if self.skip > 0 {
            let n = (self.skip * self.ch).min(out.len());
            out.drain(..n);
            self.skip = 0;
        }
        Ok(Some(out))
    }

    fn seek(&mut self, frame: u64) -> Result<(), String> {
        let r = self.dec.seek(frame).map_err(|e| e.to_string())?;
        self.frame = r.frame_index;
        self.skip = r.skip_samples as usize;
        Ok(())
    }
}

/// Целые PCM (little-endian) в float.
pub fn pcm_to_f32(b: &[u8], bits: u32, float: bool) -> Vec<f32> {
    match bits {
        8 => b.iter().map(|&v| (v as f32 - 128.0) / 128.0).collect(),
        16 => b
            .chunks_exact(2)
            .map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0)
            .collect(),
        24 => b
            .chunks_exact(3)
            .map(|c| (i32::from_le_bytes([0, c[0], c[1], c[2]]) >> 8) as f32 / 8_388_608.0)
            .collect(),
        32 if float => b
            .chunks_exact(4)
            .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
            .collect(),
        32 => b
            .chunks_exact(4)
            .map(|c| i32::from_le_bytes([c[0], c[1], c[2], c[3]]) as f32 / 2_147_483_648.0)
            .collect(),
        _ => Vec::new(),
    }
}

/// Свести любое число каналов в стерео.
/// «Чёткие диалоги» (1.27, видео): при сведении 5.1/7.1 центр (речь) громче, тылы тише;
/// в стерео середина чуть вперёд, края назад. Вместе с ночным компрессором.
pub static DIALOG: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn to_stereo(s: &[f32], ch: usize) -> Vec<f32> {
    to_stereo_d(s, ch, false)
}

/// То же с «Чёткими диалогами» (1.28.2: только для звука видео, волна и громкость — без них).
pub fn to_stereo_d(s: &[f32], ch: usize, dialog: bool) -> Vec<f32> {
    match ch {
        2 if dialog => s
            .chunks_exact(2)
            .flat_map(|f| {
                let (m, d) = ((f[0] + f[1]) * 0.5, (f[0] - f[1]) * 0.5);
                let (m, d) = (m * 1.15, d * 0.6);
                [m + d, m - d]
            })
            .collect(),
        2 => s.to_vec(),
        1 => s.iter().flat_map(|&v| [v, v]).collect(),
        _ => {
            const K: f32 = std::f32::consts::FRAC_1_SQRT_2;
            // Центр ×2 (+6 дБ), тылы ×0,5 — речь не тонет в музыке и эффектах.
            let (c, sur) = if dialog { (2.0 * K, 0.5 * K) } else { (K, K) };
            let norm = 1.0 / (1.0 + c + sur);
            let mut out = Vec::with_capacity(s.len() / ch * 2);
            for f in s.chunks_exact(ch) {
                // Порядок WAV: FL FR FC LFE BL BR SL SR.
                let g = |i: usize| f.get(i).copied().unwrap_or(0.0);
                let l = g(0) + c * g(2) + sur * g(4) + sur * g(6);
                let r = g(1) + c * g(2) + sur * g(5) + sur * g(7);
                out.push(l * norm * 1.4);
                out.push(r * norm * 1.4);
            }
            out
        }
    }
}
