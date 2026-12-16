//! Запасной декодер (1.30): маленький ffmpeg.exe (LGPL, рядом с Glow в папке `ffmpeg`).
//! Читает то, что не умеют Symphonia и Windows: AC-3 (в Windows 11 24H2 его убрали из
//! Media Foundation), E-AC-3, DTS (и DTS-HD MA), TrueHD, Opus. ffmpeg запускается отдельным
//! процессом и отдаёт PCM float32 в WAV через stdout; перемотка — новый запуск с `-ss`.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::OnceLock;

use super::decode::{Source, UNSUPPORTED};

/// Кадров в одном куске.
const BLOCK: usize = 4096;

/// Где лежит ffmpeg: `GLOW_FFMPEG`, папка `ffmpeg` рядом с Glow (установщик), рядом с Glow,
/// иначе — из PATH (удобно при сборке у себя).
fn exe() -> &'static PathBuf {
    static EXE: OnceLock<PathBuf> = OnceLock::new();
    EXE.get_or_init(|| {
        if let Some(p) = std::env::var_os("GLOW_FFMPEG") {
            return PathBuf::from(p);
        }
        let name = if cfg!(windows) {
            "ffmpeg.exe"
        } else {
            "ffmpeg"
        };
        if let Some(dir) = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf))
        {
            for p in [dir.join("ffmpeg").join(name), dir.join(name)] {
                if p.is_file() {
                    return p;
                }
            }
        }
        PathBuf::from(name)
    })
}

#[cfg(windows)]
fn no_window(c: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    c.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn no_window(_c: &mut Command) {}

pub struct FfSource {
    path: PathBuf,
    /// Номер потока в файле (как у Media Foundation); None — первый звуковой.
    stream: Option<u32>,
    child: Option<Child>,
    out: Option<BufReader<ChildStdout>>,
    rate: u32,
    ch: usize,
    total: Option<u64>,
    codec: String,
    /// Кадр, с которого начнётся следующий кусок.
    pos: u64,
    /// Кадр, с которого запущен текущий процесс.
    start: u64,
}

/// Что ffmpeg рассказал о файле до начала звука.
struct Head {
    rate: u32,
    ch: usize,
    duration: Option<f64>,
    codec: String,
}

impl FfSource {
    pub fn open(path: &Path, stream: Option<u32>) -> Result<Self, String> {
        let mut s = FfSource {
            path: path.to_path_buf(),
            stream,
            child: None,
            out: None,
            rate: 0,
            ch: 0,
            total: None,
            codec: String::new(),
            pos: 0,
            start: 0,
        };
        let h = s.spawn(0)?;
        s.rate = h.rate;
        s.ch = h.ch;
        s.total = h.duration.map(|d| (d * h.rate as f64).round() as u64);
        s.codec = h.codec;
        Ok(s)
    }

    fn kill(&mut self) {
        self.out = None;
        if let Some(mut c) = self.child.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }

    /// Запустить ffmpeg с кадра `frame` и прочитать заголовок WAV.
    fn spawn(&mut self, frame: u64) -> Result<Head, String> {
        self.kill();
        let mut c = Command::new(exe());
        c.args(["-nostdin", "-hide_banner", "-nostats", "-v", "info"]);
        if frame > 0 && self.rate > 0 {
            c.arg("-ss")
                .arg(format!("{:.6}", frame as f64 / self.rate as f64));
        }
        c.arg("-i").arg(&self.path);
        let map = match self.stream {
            Some(i) => format!("0:{i}"),
            None => "0:a:0".into(),
        };
        c.args([
            "-map",
            &map,
            "-vn",
            "-sn",
            "-dn",
            "-c:a",
            "pcm_f32le",
            "-f",
            "wav",
            "-",
        ]);
        c.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        no_window(&mut c);
        // Нет ffmpeg — значит, формат не читаем (тогда пробуем Media Foundation).
        let mut child = c.spawn().map_err(|_| UNSUPPORTED.to_string())?;
        let mut err = BufReader::new(child.stderr.take().unwrap());
        // Сведения о файле ffmpeg пишет до начала звука, «Output #0» — последняя строка перед ним.
        let mut log = String::new();
        let mut line = String::new();
        let mut ok = false;
        loop {
            line.clear();
            match err.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            if line.starts_with("Output #0") {
                ok = true;
                break;
            }
            if log.len() < 16_000 {
                log.push_str(&line);
            }
        }
        if !ok {
            let _ = child.kill();
            let _ = child.wait();
            return Err(fail_reason(&log));
        }
        // Остальное читаем в фоне, чтобы ffmpeg не встал на полном канале.
        std::thread::spawn(move || {
            let mut sink = Vec::new();
            let _ = err.read_to_end(&mut sink);
        });
        let mut out = BufReader::with_capacity(1 << 16, child.stdout.take().unwrap());
        let (rate, ch) = match wav_head(&mut out) {
            Ok(v) => v,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e);
            }
        };
        self.child = Some(child);
        self.out = Some(out);
        self.pos = frame;
        self.start = frame;
        Ok(Head {
            rate,
            ch,
            duration: duration(&log),
            codec: codec(&log),
        })
    }
}

impl Drop for FfSource {
    fn drop(&mut self) {
        self.kill();
    }
}

impl Source for FfSource {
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
        let Some(out) = self.out.as_mut() else {
            return Ok(None);
        };
        let fb = self.ch * 4;
        let mut buf = vec![0u8; BLOCK * fb];
        let mut n = 0;
        while n < buf.len() {
            match out.read(&mut buf[n..]) {
                Ok(0) => break,
                Ok(k) => n += k,
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Err(e) => return Err(e.to_string()),
            }
        }
        n -= n % fb;
        if n == 0 {
            // Конец: если процесс упал, не выдав ни кадра, — это ошибка.
            let failed = self
                .child
                .as_mut()
                .and_then(|c| c.wait().ok())
                .map_or(false, |s| !s.success());
            let empty = self.pos == self.start;
            self.kill();
            return if failed && empty {
                Err("ffmpeg: ошибка чтения".into())
            } else {
                Ok(None)
            };
        }
        let v: Vec<f32> = buf[..n]
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect();
        self.pos += (n / fb) as u64;
        Ok(Some(v))
    }

    fn seek(&mut self, frame: u64) -> Result<(), String> {
        if frame == self.pos && self.out.is_some() {
            return Ok(());
        }
        self.spawn(frame).map(|_| ())
    }
}

/// Заголовок WAV от ffmpeg: каналы и частота; останавливаемся на начале данных.
fn wav_head<R: Read>(r: &mut R) -> Result<(u32, usize), String> {
    // Нет звука на выходе (выбран не звуковой поток и т.п.) — формат «не наш».
    let bad = || UNSUPPORTED.to_string();
    let mut riff = [0u8; 12];
    r.read_exact(&mut riff).map_err(|_| bad())?;
    if &riff[0..4] != b"RIFF" || &riff[8..12] != b"WAVE" {
        return Err(bad());
    }
    let mut fmt: Option<(u32, usize)> = None;
    loop {
        let mut h = [0u8; 8];
        r.read_exact(&mut h).map_err(|_| bad())?;
        let size = u32::from_le_bytes([h[4], h[5], h[6], h[7]]);
        match &h[0..4] {
            b"data" => break,
            b"fmt " => {
                let mut b = vec![0u8; size as usize];
                r.read_exact(&mut b).map_err(|_| bad())?;
                if b.len() < 8 {
                    return Err(bad());
                }
                let ch = u16::from_le_bytes([b[2], b[3]]) as usize;
                let rate = u32::from_le_bytes([b[4], b[5], b[6], b[7]]);
                fmt = Some((rate, ch));
            }
            _ => {
                // Прочие куски (LIST и т.п.) пропускаем; размер выравнивается до чётного.
                let skip = size as u64 + (size as u64 & 1);
                std::io::copy(&mut r.by_ref().take(skip), &mut std::io::sink())
                    .map_err(|_| bad())?;
            }
        }
    }
    match fmt {
        Some((rate, ch)) if rate > 0 && ch > 0 => Ok((rate, ch)),
        _ => Err(bad()),
    }
}

/// «Duration: 01:02:03.45» из сведений о входном файле.
fn duration(log: &str) -> Option<f64> {
    let s = log.split("Duration: ").nth(1)?;
    let t = s.split(',').next()?.trim();
    let mut it = t.split(':');
    let h: f64 = it.next()?.parse().ok()?;
    let m: f64 = it.next()?.parse().ok()?;
    let sec: f64 = it.next()?.parse().ok()?;
    Some(h * 3600.0 + m * 60.0 + sec)
}

/// Кодек выбранной дорожки из строки «Stream #0:1 -> #0:0 (ac3 (native) -> pcm_f32le …)».
fn codec(log: &str) -> String {
    let name = log
        .lines()
        .find(|l| l.contains("Stream #0:") && l.contains(" -> #"))
        .and_then(|l| l.split_once(" ("))
        .and_then(|(_, r)| r.split([' ', ')']).next())
        .unwrap_or("")
        .to_lowercase();
    match name.as_str() {
        "ac3" => "AC3".into(),
        "eac3" => "E-AC3".into(),
        "dts" | "dca" => "DTS".into(),
        "truehd" => "TrueHD".into(),
        "mlp" => "MLP".into(),
        "opus" => "OPUS".into(),
        "" => "FFMPEG".into(),
        n => n.to_uppercase(),
    }
}

/// Почему ffmpeg не открыл файл: «нет декодера/дорожки» — значит, формат не наш.
fn fail_reason(log: &str) -> String {
    let l = log.to_lowercase();
    if l.is_empty()
        || l.contains("decoder")
        || l.contains("matches no streams")
        || l.contains("invalid data found")
        || l.contains("no such file")
    {
        UNSUPPORTED.into()
    } else {
        let last = log
            .lines()
            .rev()
            .find(|s| !s.trim().is_empty())
            .unwrap_or("");
        format!("ffmpeg: {}", last.trim())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_log() {
        let log = "Input #0, matroska,webm, from 'a.mkv':\n  Duration: 01:02:03.50, start: 0.000000, bitrate: 707 kb/s\nStream mapping:\n  Stream #0:2 -> #0:0 (ac3 (native) -> pcm_f32le (native))\n";
        assert_eq!(duration(log), Some(3723.5));
        assert_eq!(codec(log), "AC3");
        let log = "  Stream #0:1 -> #0:0 (dts (dca) -> pcm_f32le (native))\n";
        assert_eq!(codec(log), "DTS");
        assert_eq!(duration("Duration: N/A, start"), None);
    }

    #[test]
    fn wav_header_with_list() {
        let mut b = b"RIFF\0\0\0\0WAVE".to_vec();
        b.extend(b"fmt \x12\0\0\0");
        b.extend([3, 0, 6, 0]);
        b.extend(48000u32.to_le_bytes());
        b.extend([0u8; 10]);
        b.extend(b"LIST\x03\0\0\0abc\0");
        b.extend(b"data\xff\xff\xff\xff");
        b.extend([1u8, 2, 3, 4]);
        let mut r = &b[..];
        assert_eq!(wav_head(&mut r).unwrap(), (48000, 6));
        assert_eq!(r, &[1u8, 2, 3, 4]);
    }
}
