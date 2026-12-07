//! DSD (DSF и DFF) → PCM. Каждый байт DSD (8 однобитных сэмплов) даёт один сэмпл PCM
//! на частоте fs/8 (DSD64 → 352,8 кГц); фильтр нижних частот — FIR через таблицы по байтам.
//! Дальше частоту понижает общий ресемплер ядра.

use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

const DSD64: u32 = 2_822_400;
/// 0 дБ SACD — модуляция 50 %: поднимаем на 6 дБ, как делают конвертеры.
const GAIN: f32 = 2.0;

enum Layout {
    /// DSF: блоки по `block` байт на канал подряд, биты обычно от младшего.
    Dsf { block: usize, lsb: bool },
    /// DFF: байты каналов чередуются, биты от старшего.
    Dff,
}

pub struct DsdSource {
    r: BufReader<File>,
    layout: Layout,
    ch: usize,
    fs: u32,
    data_start: u64,
    /// Байт на канал (= кадров PCM на выходе).
    bytes: u64,
    pos: u64,
    filter: Vec<[f32; 256]>,
    hist: Vec<Vec<u8>>,
    hpos: usize,
    rev: [u8; 256],
    /// Сколько байт пропустить в первом блоке DSF после перемотки.
    pending_skip: usize,
}

fn rd<const N: usize>(r: &mut impl Read) -> std::io::Result<[u8; N]> {
    let mut b = [0u8; N];
    r.read_exact(&mut b)?;
    Ok(b)
}

impl DsdSource {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut r = BufReader::new(File::open(path).map_err(|e| e.to_string())?);
        let id = rd::<4>(&mut r).map_err(|e| e.to_string())?;
        let (layout, ch, fs, data_start, bytes) = match &id {
            b"DSD " => Self::parse_dsf(&mut r).map_err(|e| format!("DSF: {e}"))?,
            b"FRM8" => Self::parse_dff(&mut r).map_err(|e| format!("DFF: {e}"))?,
            _ => return Err(super::decode::UNSUPPORTED.into()),
        };
        if ch == 0 || fs < DSD64 / 2 {
            return Err(super::decode::UNSUPPORTED.into());
        }
        let mut rev = [0u8; 256];
        for (i, v) in rev.iter_mut().enumerate() {
            *v = (i as u8).reverse_bits();
        }
        let filter = make_filter(fs);
        let nb = filter.len();
        let mut s = DsdSource {
            r,
            layout,
            ch,
            fs,
            data_start,
            bytes,
            pos: 0,
            filter,
            hist: vec![vec![0x69; nb]; ch],
            hpos: 0,
            rev,
            pending_skip: 0,
        };
        s.seek_bytes(0).map_err(|e| e.to_string())?;
        Ok(s)
    }

    fn parse_dsf(r: &mut BufReader<File>) -> std::io::Result<(Layout, usize, u32, u64, u64)> {
        let _size = u64::from_le_bytes(rd::<8>(r)?);
        let _total = u64::from_le_bytes(rd::<8>(r)?);
        let _meta = u64::from_le_bytes(rd::<8>(r)?);
        let fmt = rd::<4>(r)?;
        if &fmt != b"fmt " {
            return Err(std::io::Error::other("нет fmt"));
        }
        let fmt_size = u64::from_le_bytes(rd::<8>(r)?);
        let _ver = u32::from_le_bytes(rd::<4>(r)?);
        let _id = u32::from_le_bytes(rd::<4>(r)?);
        let _ch_type = u32::from_le_bytes(rd::<4>(r)?);
        let ch = u32::from_le_bytes(rd::<4>(r)?) as usize;
        let fs = u32::from_le_bytes(rd::<4>(r)?);
        let bits = u32::from_le_bytes(rd::<4>(r)?);
        let samples = u64::from_le_bytes(rd::<8>(r)?);
        let block = u32::from_le_bytes(rd::<4>(r)?) as usize;
        // fmt-чанк: 12 байт заголовка + поля; переходим к data по размеру.
        let data_hdr = 28 + fmt_size;
        r.seek(SeekFrom::Start(data_hdr))?;
        let id = rd::<4>(r)?;
        if &id != b"data" {
            return Err(std::io::Error::other("нет data"));
        }
        let _dsize = u64::from_le_bytes(rd::<8>(r)?);
        let start = data_hdr + 12;
        if bits != 1 && bits != 8 {
            return Err(std::io::Error::other("bits"));
        }
        Ok((
            Layout::Dsf {
                block: block.max(1),
                lsb: bits == 1,
            },
            ch,
            fs,
            start,
            samples / 8,
        ))
    }

    fn parse_dff(r: &mut BufReader<File>) -> std::io::Result<(Layout, usize, u32, u64, u64)> {
        let _size = u64::from_be_bytes(rd::<8>(r)?);
        if &rd::<4>(r)? != b"DSD " {
            return Err(std::io::Error::other("не DSD"));
        }
        let (mut ch, mut fs) = (0usize, 0u32);
        let mut pos = 16u64;
        loop {
            r.seek(SeekFrom::Start(pos))?;
            let id = rd::<4>(r)?;
            let size = u64::from_be_bytes(rd::<8>(r)?);
            let body = pos + 12;
            match &id {
                b"PROP" => {
                    // Внутри: "SND " и подчанки FS, CHNL, CMPR.
                    let _snd = rd::<4>(r)?;
                    let end = body + size;
                    let mut p = body + 4;
                    while p + 12 <= end {
                        r.seek(SeekFrom::Start(p))?;
                        let sid = rd::<4>(r)?;
                        let ssize = u64::from_be_bytes(rd::<8>(r)?);
                        match &sid {
                            b"FS  " => fs = u32::from_be_bytes(rd::<4>(r)?),
                            b"CHNL" => ch = u16::from_be_bytes(rd::<2>(r)?) as usize,
                            b"CMPR" => {
                                if &rd::<4>(r)? != b"DSD " {
                                    // DST-сжатие пока не читаем.
                                    return Err(std::io::Error::other(super::decode::UNSUPPORTED));
                                }
                            }
                            _ => {}
                        }
                        p += 12 + ssize + (ssize & 1);
                    }
                }
                b"DSD " => {
                    let bytes = if ch > 0 { size / ch as u64 } else { 0 };
                    return Ok((Layout::Dff, ch, fs, body, bytes));
                }
                _ => {}
            }
            pos = body + size + (size & 1);
        }
    }

    fn seek_bytes(&mut self, byte: u64) -> std::io::Result<()> {
        let byte = byte.min(self.bytes);
        self.pos = byte;
        for h in self.hist.iter_mut() {
            h.iter_mut().for_each(|b| *b = 0x69);
        }
        let off = match self.layout {
            Layout::Dsf { block, .. } => {
                let b = block as u64;
                self.data_start + (byte / b) * b * self.ch as u64
            }
            Layout::Dff => self.data_start + byte * self.ch as u64,
        };
        self.r.seek(SeekFrom::Start(off))?;
        // В DSF внутри блока пропускаем лишнее после чтения.
        self.pending_skip = match self.layout {
            Layout::Dsf { block, .. } => (byte % block as u64) as usize,
            Layout::Dff => 0,
        };
        Ok(())
    }

    #[inline]
    fn push(&mut self, c: usize, b: u8) -> f32 {
        let nb = self.filter.len();
        let h = &mut self.hist[c];
        h[self.hpos] = b;
        let mut acc = 0.0f32;
        let mut i = self.hpos;
        for t in self.filter.iter() {
            acc += t[h[i] as usize];
            i = if i == 0 { nb - 1 } else { i - 1 };
        }
        acc * GAIN
    }
}

/// FIR нижних частот (окно Блэкмана), длина кратна 8; таблица на каждый байт истории.
fn make_filter(fs: u32) -> Vec<[f32; 256]> {
    let mult = (fs as f64 / DSD64 as f64).round().max(1.0) as usize;
    let nb = 64 * mult; // байт истории
    let n = nb * 8;
    let fc = 40_000.0 / fs as f64; // срез 40 кГц
    let mut h = vec![0f64; n];
    let m = (n - 1) as f64;
    for (i, v) in h.iter_mut().enumerate() {
        let x = i as f64 - m / 2.0;
        let sinc = if x == 0.0 {
            2.0 * fc
        } else {
            (2.0 * std::f64::consts::PI * fc * x).sin() / (std::f64::consts::PI * x)
        };
        let w = 0.42 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / m).cos()
            + 0.08 * (4.0 * std::f64::consts::PI * i as f64 / m).cos();
        *v = sinc * w;
    }
    let sum: f64 = h.iter().sum();
    h.iter_mut().for_each(|v| *v /= sum);
    let mut t = vec![[0f32; 256]; nb];
    for (k, tab) in t.iter_mut().enumerate() {
        for (byte, out) in tab.iter_mut().enumerate() {
            let mut acc = 0.0;
            // Старший бит — более ранний сэмпл; k = 0 — самый свежий байт.
            for bit in 0..8 {
                let tap = k * 8 + bit;
                let one = (byte >> bit) & 1 == 1;
                acc += if one { h[tap] } else { -h[tap] };
            }
            *out = acc as f32;
        }
    }
    t
}

impl super::decode::Source for DsdSource {
    fn rate(&self) -> u32 {
        self.fs / 8
    }
    fn channels(&self) -> usize {
        self.ch
    }
    fn total_frames(&self) -> Option<u64> {
        Some(self.bytes)
    }
    fn bits(&self) -> u32 {
        1
    }
    fn codec(&self) -> String {
        format!("DSD{}", self.fs / 44_100)
    }

    fn next_block(&mut self) -> Result<Option<Vec<f32>>, String> {
        if self.pos >= self.bytes {
            return Ok(None);
        }
        let ch = self.ch;
        let nb = self.filter.len();
        match self.layout {
            Layout::Dsf { block, lsb } => {
                let mut raw = vec![0u8; block * ch];
                if self.r.read_exact(&mut raw).is_err() {
                    return Ok(None);
                }
                let skip = std::mem::take(&mut self.pending_skip);
                let n = ((self.bytes - self.pos) as usize).min(block - skip);
                let mut out = Vec::with_capacity(n * ch);
                for i in skip..skip + n {
                    self.hpos = (self.hpos + 1) % nb;
                    for c in 0..ch {
                        let v = raw[c * block + i];
                        let b = if lsb { self.rev[v as usize] } else { v };
                        out.push(self.push(c, b));
                    }
                }
                self.pos += n as u64;
                Ok(Some(out))
            }
            Layout::Dff => {
                let n = ((self.bytes - self.pos) as usize).min(4096);
                let mut raw = vec![0u8; n * ch];
                if self.r.read_exact(&mut raw).is_err() {
                    return Ok(None);
                }
                let mut out = Vec::with_capacity(n * ch);
                for i in 0..n {
                    self.hpos = (self.hpos + 1) % nb;
                    for c in 0..ch {
                        out.push(self.push(c, raw[i * ch + c]));
                    }
                }
                self.pos += n as u64;
                Ok(Some(out))
            }
        }
    }

    fn seek(&mut self, frame: u64) -> Result<(), String> {
        self.seek_bytes(frame).map_err(|e| e.to_string())
    }
}
