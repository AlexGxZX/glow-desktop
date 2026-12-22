//! Любой трек как обычный WAV (1.35): для браузера телефона, Chromecast и DLNA, которые не
//! читают APE, DSD, ALAC, WMA, куски CUE и потоки Яндекса. Длина известна заранее, поэтому
//! работает перемотка по байтам (Range): позиция в файле ↔ кадр трека.

use std::io::{self, Read};
use std::path::Path;

use super::decode::{self, Source};
use super::pipeline::Rs;

const HEAD: u64 = 44;

pub struct WavOut {
    src: Box<dyn Source>,
    rs: Rs,
    rate: u32,
    /// Весь «файл» в байтах вместе с заголовком.
    total: u64,
    pos: u64,
    buf: Vec<u8>,
    at: usize,
    eof: bool,
}

/// Частота на выходе: до 48 кГц — как в файле, выше — 48 или 44,1 кГц.
fn out_rate(r: u32) -> u32 {
    match r {
        8000..=48000 => r,
        r if r % 44100 == 0 => 44100,
        _ => 48000,
    }
}

fn header(rate: u32, data: u32) -> [u8; HEAD as usize] {
    let mut h = [0u8; HEAD as usize];
    h[0..4].copy_from_slice(b"RIFF");
    h[4..8].copy_from_slice(&(36 + data).to_le_bytes());
    h[8..16].copy_from_slice(b"WAVEfmt ");
    h[16..20].copy_from_slice(&16u32.to_le_bytes());
    h[20..22].copy_from_slice(&1u16.to_le_bytes());
    h[22..24].copy_from_slice(&2u16.to_le_bytes());
    h[24..28].copy_from_slice(&rate.to_le_bytes());
    h[28..32].copy_from_slice(&(rate * 4).to_le_bytes());
    h[32..34].copy_from_slice(&4u16.to_le_bytes());
    h[34..36].copy_from_slice(&16u16.to_le_bytes());
    h[36..40].copy_from_slice(b"data");
    h[40..44].copy_from_slice(&data.to_le_bytes());
    h
}

impl WavOut {
    /// `duration` — длина из тегов на случай, если декодер её не знает.
    pub fn open(path: &str, duration: f64) -> Result<Self, String> {
        let src = decode::open(Path::new(path))?;
        Self::from_source(src, duration)
    }

    fn from_source(src: Box<dyn Source>, duration: f64) -> Result<Self, String> {
        let sr = src.rate().max(1);
        let rate = out_rate(sr);
        let frames = match src.total_frames() {
            Some(n) if n > 0 => (n as f64 * rate as f64 / sr as f64).round() as u64,
            _ if duration > 0.0 => (duration * rate as f64) as u64,
            _ => return Err("неизвестна длина трека".into()),
        };
        // WAV хранит длину в 32 битах: около 6 часов, больше обрезаем.
        let data = (frames * 4).min((u32::MAX - 64) as u64 / 4 * 4);
        Ok(WavOut {
            rs: Rs::new(sr, rate),
            src,
            rate,
            total: HEAD + data,
            pos: 0,
            buf: header(rate, data as u32).to_vec(),
            at: 0,
            eof: false,
        })
    }

    pub fn total(&self) -> u64 {
        self.total
    }

    /// Перейти к байту «файла».
    pub fn seek_byte(&mut self, byte: u64) -> Result<(), String> {
        let byte = byte.min(self.total);
        if byte < HEAD {
            self.at = byte as usize;
        } else {
            let off = byte - HEAD;
            let frame = off / 4;
            self.src
                .seek((frame as f64 * self.src.rate() as f64 / self.rate as f64).round() as u64)?;
            self.rs.reset();
            self.buf.clear();
            // Диапазон может начаться посреди кадра.
            self.at = (off % 4) as usize;
        }
        self.pos = byte;
        Ok(())
    }

    fn fill(&mut self) {
        let skip = self.at.saturating_sub(self.buf.len());
        self.buf.clear();
        self.at = skip;
        while self.buf.len() <= self.at && !self.eof {
            let st = match self.src.next_block() {
                Ok(Some(b)) => self
                    .rs
                    .process(&decode::to_stereo(&b, self.src.channels())),
                _ => {
                    self.eof = true;
                    self.rs.flush()
                }
            };
            self.buf.reserve(st.len() * 2);
            for v in st {
                let s = (v.clamp(-1.0, 1.0) * 32767.0).round() as i16;
                self.buf.extend_from_slice(&s.to_le_bytes());
            }
        }
    }
}

impl Read for WavOut {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        let left = self.total - self.pos;
        if left == 0 || out.is_empty() {
            return Ok(0);
        }
        if self.at >= self.buf.len() && !self.eof {
            self.fill();
        }
        let max = (left.min(out.len() as u64)) as usize;
        let n = if self.at < self.buf.len() {
            let n = max.min(self.buf.len() - self.at);
            out[..n].copy_from_slice(&self.buf[self.at..self.at + n]);
            self.at += n;
            n
        } else {
            // Трек оказался короче обещанного — добиваем тишиной до заявленной длины.
            out[..max].iter_mut().for_each(|v| *v = 0);
            max
        };
        self.pos += n as u64;
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Пила: значение кадра = его номер.
    struct Ramp {
        at: u64,
        n: u64,
    }
    impl Source for Ramp {
        fn rate(&self) -> u32 {
            44100
        }
        fn channels(&self) -> usize {
            1
        }
        fn total_frames(&self) -> Option<u64> {
            Some(self.n)
        }
        fn codec(&self) -> String {
            String::new()
        }
        fn next_block(&mut self) -> Result<Option<Vec<f32>>, String> {
            if self.at >= self.n {
                return Ok(None);
            }
            let e = (self.at + 100).min(self.n);
            let v = (self.at..e).map(|i| i as f32 / 32767.0).collect();
            self.at = e;
            Ok(Some(v))
        }
        fn seek(&mut self, f: u64) -> Result<(), String> {
            self.at = f;
            Ok(())
        }
    }

    #[test]
    fn ranges_match_whole() {
        let mk = || WavOut::from_source(Box::new(Ramp { at: 0, n: 1000 }), 0.0).unwrap();
        let mut all = Vec::new();
        mk().read_to_end(&mut all).unwrap();
        assert_eq!(all.len() as u64, mk().total());
        assert_eq!(all.len(), 44 + 4000);
        assert_eq!(i16::from_le_bytes([all[44 + 40], all[44 + 41]]), 10);
        for start in [0u64, 10, 43, 44, 45, 47, 48, 1234, 4043, 4044] {
            let mut w = mk();
            w.seek_byte(start).unwrap();
            let mut part = Vec::new();
            w.read_to_end(&mut part).unwrap();
            assert_eq!(part, all[start as usize..], "с байта {start}");
        }
    }
}
