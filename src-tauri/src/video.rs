//! Видео (1.26): видеофайлы в папках медиатеки, дорожки звука и субтитров, главы.
//!
//! Картинку показывает видеоэлемент WebView2 (без звука), звук играет звуковое ядро —
//! поэтому работают эквалайзер, AutoEQ, ночной режим и громкость R128.
//! Нужная звуковая дорожка передаётся ядру путём «файл*id:поток» (`split_track`):
//! id — номер дорожки для Symphonia, поток — её место в файле для Media Foundation.
//!
//! Здесь же свой разбор MKV/WebM (EBML) и MP4/MOV (атомы): языки дорожек, главы
//! и встроенные текстовые субтитры (SRT/ASS в MKV, tx3g в MP4), плюс файлы субтитров рядом.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

pub const VIDEO_EXT: &[&str] = &[
    "mp4", "m4v", "mov", "mkv", "webm",
    // 1.31: их показывает только libmpv (WebView2 не открывает).
    "avi", "wmv", "flv", "ts", "m2ts", "mts", "mpg", "mpeg", "vob", "3gp", "ogv", "divx", "rmvb",
    "rm",
];
const SUB_EXT: &[&str] = &["srt", "vtt", "ass", "ssa"];
pub const TRACK_SEP: char = '*';

fn ext_of(p: &Path) -> Option<String> {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
}

pub fn is_video(p: &Path) -> bool {
    ext_of(p).map_or(false, |e| VIDEO_EXT.contains(&e.as_str()))
}

/// «файл*id:поток» → (файл, (id, поток)).
pub fn split_track(p: &str) -> Option<(&str, (u32, u32))> {
    let (file, sel) = p.rsplit_once(TRACK_SEP)?;
    let (a, b) = sel.split_once(':')?;
    Some((file, (a.parse().ok()?, b.parse().ok()?)))
}

/// Путь (в том числе с выбранной дорожкой) ведёт к видеофайлу.
pub fn is_video_str(p: &str) -> bool {
    is_video(Path::new(split_track(p).map_or(p, |s| s.0)))
}

// ---------------- Сетлист и открытка (1.27) ----------------

/// Концерт по главам → «имя видео.cue» рядом с видео: медиатека покажет его альбомом.
/// Готовый .cue не перезаписываем. Возвращает путь.
#[tauri::command]
pub fn video_save_cue(path: String, content: String) -> Result<String, String> {
    let p = Path::new(&path);
    if !is_video(p) || !p.is_file() {
        return Err("видео не найдено".into());
    }
    let cue = p.with_extension("cue");
    if cue.exists() {
        return Err(format!("уже есть {}", cue.display()));
    }
    // UTF-8 с BOM: так CUE с русскими названиями читают и другие плееры.
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice(content.as_bytes());
    fs::write(&cue, bytes).map_err(|e| e.to_string())?;
    Ok(cue.to_string_lossy().into_owned())
}

/// Картинка (PNG) через диалог «Сохранить». false — отменено.
#[tauri::command]
pub async fn save_image(
    app: tauri::AppHandle,
    name: String,
    data: Vec<u8>,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app
        .dialog()
        .file()
        .add_filter("PNG", &["png"])
        .set_file_name(&name)
        .blocking_save_file();
    let Some(fp) = picked else {
        return Ok(false);
    };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(true)
}

// ---------------- Список видео ----------------

#[derive(Serialize, Clone)]
pub struct VideoFile {
    path: String,
    name: String,
    folder: String,
    size: u64,
    mtime: u64,
}

fn norm(s: &str) -> String {
    s.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

/// Видео во всех папках медиатеки (с подпапками), кроме исключённых.
#[tauri::command]
pub async fn video_scan(folders: Vec<String>, excluded: Vec<String>) -> Vec<VideoFile> {
    tauri::async_runtime::spawn_blocking(move || {
        let excl: Vec<String> = excluded.iter().map(|e| norm(e)).collect();
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for f in &folders {
            for e in walkdir::WalkDir::new(f)
                .follow_links(true)
                .into_iter()
                .filter_map(|e| e.ok())
            {
                let p = e.path();
                if !e.file_type().is_file() || !is_video(p) || crate::motion::is_motion_cover(p) {
                    continue;
                }
                // WebM бывает и просто музыкой — такие оставляем медиатеке.
                if ext_of(p).as_deref() == Some("webm") && !mkv::has_video(p) {
                    continue;
                }
                let n = norm(&p.to_string_lossy());
                if excl
                    .iter()
                    .any(|x| !x.is_empty() && (n == *x || n.starts_with(&format!("{x}/"))))
                    || !seen.insert(n)
                {
                    continue;
                }
                let m = e.metadata().ok();
                out.push(VideoFile {
                    path: p.to_string_lossy().into_owned(),
                    name: p
                        .file_stem()
                        .map(|s| s.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                    folder: p
                        .parent()
                        .map(|s| s.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                    size: m.as_ref().map_or(0, |m| m.len()),
                    mtime: m
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map_or(0, |d| d.as_secs()),
                });
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

// ---------------- Сведения о файле ----------------

#[derive(Serialize, Clone, Default)]
pub struct AudioTrack {
    /// Номер дорожки для Symphonia (MKV — TrackNumber, MP4 — порядковый номер trak).
    id: u32,
    /// Место дорожки среди всех потоков файла (для Media Foundation).
    stream: u32,
    lang: String,
    name: String,
    codec: String,
    channels: u32,
    default: bool,
}

#[derive(Serialize, Clone, Default)]
pub struct SubSource {
    /// «file:путь», «mkv:номер» или «mp4:номер».
    src: String,
    lang: String,
    name: String,
    codec: String,
    default: bool,
    forced: bool,
}

#[derive(Serialize, Clone, Default)]
pub struct Chapter {
    pub t: f64,
    pub title: String,
}

#[derive(Serialize, Clone, Default)]
pub struct VideoInfo {
    duration: f64,
    fps: f64,
    width: u32,
    height: u32,
    audio: Vec<AudioTrack>,
    subs: Vec<SubSource>,
    pub chapters: Vec<Chapter>,
}

#[derive(Serialize, Clone, Default)]
pub struct Cue {
    s: f64,
    e: f64,
    text: String,
}

#[tauri::command]
pub async fn video_info(path: String) -> Result<VideoInfo, String> {
    tauri::async_runtime::spawn_blocking(move || info(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

/// Субтитры одного источника из `VideoInfo.subs`.
#[tauri::command]
pub async fn video_subs(path: String, src: String) -> Result<Vec<Cue>, String> {
    tauri::async_runtime::spawn_blocking(move || subs(Path::new(&path), &src))
        .await
        .map_err(|e| e.to_string())?
}

pub fn info(path: &Path) -> Result<VideoInfo, String> {
    let ext = ext_of(path).unwrap_or_default();
    let mut vi = match ext.as_str() {
        "mkv" | "webm" => mkv::read(path)?.info(),
        "mp4" | "m4v" | "mov" => mp4::read(path)?.info(),
        // 1.31: AVI, MPEG и прочее разбирает mpv; отсюда — только субтитры рядом с файлом.
        _ => VideoInfo::default(),
    };
    vi.subs.extend(side_subs(path));
    Ok(vi)
}

fn subs(path: &Path, src: &str) -> Result<Vec<Cue>, String> {
    if let Some(f) = src.strip_prefix("file:") {
        let raw = fs::read(f).map_err(|e| e.to_string())?;
        let text = decode_text(&raw);
        let mut cues = match ext_of(Path::new(f)).as_deref() {
            Some("ass") | Some("ssa") => parse_ass(&text),
            _ => parse_srt(&text),
        };
        cues.sort_by(|a, b| a.s.total_cmp(&b.s));
        return Ok(cues);
    }
    let key = path.to_string_lossy().into_owned();
    if let Some(c) = SUBS_CACHE
        .lock()
        .unwrap()
        .as_ref()
        .filter(|(k, _)| *k == key)
        .and_then(|(_, m)| m.get(src).cloned())
    {
        return Ok(c);
    }
    let all = if src.starts_with("mkv:") {
        mkv::read(path)?.subtitles(path)?
    } else if src.starts_with("mp4:") {
        mp4::read(path)?.subtitles(path)?
    } else {
        return Err("unknown".into());
    };
    let res = all.get(src).cloned().unwrap_or_default();
    *SUBS_CACHE.lock().unwrap() = Some((key, all));
    Ok(res)
}

/// Субтитры последнего файла: все встроенные дорожки читаются за один проход.
static SUBS_CACHE: Mutex<Option<(String, HashMap<String, Vec<Cue>>)>> = Mutex::new(None);

/// Файлы субтитров рядом: «Фильм.srt», «Фильм.ru.srt», «Фильм.eng.forced.ass», папка Subs.
fn side_subs(path: &Path) -> Vec<SubSource> {
    let Some(stem) = path.file_stem().map(|s| s.to_string_lossy().to_lowercase()) else {
        return Vec::new();
    };
    let dir = path.parent().map(Path::to_path_buf).unwrap_or_default();
    let mut dirs = vec![dir.clone()];
    for d in ["Subs", "subs", "Subtitles", "subtitles"] {
        let p = dir.join(d);
        if p.is_dir() {
            dirs.push(p.clone());
            dirs.push(p.join(path.file_stem().unwrap_or_default()));
        }
    }
    let mut out = Vec::new();
    for d in dirs {
        let Ok(rd) = fs::read_dir(&d) else { continue };
        let in_sub = d != dir;
        let mut files: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path())).collect();
        files.sort();
        for f in files {
            let Some(ext) = ext_of(&f) else { continue };
            if !SUB_EXT.contains(&ext.as_str()) || !f.is_file() {
                continue;
            }
            let fs_stem = f
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            let low = fs_stem.to_lowercase();
            let rest = if low == stem {
                String::new()
            } else if let Some(r) = low.strip_prefix(&format!("{stem}.")) {
                r.to_string()
            } else if in_sub {
                low.clone()
            } else {
                continue;
            };
            let parts: Vec<&str> = rest
                .split(['.', '_', ' '])
                .filter(|s| !s.is_empty())
                .collect();
            let forced = parts.iter().any(|p| *p == "forced");
            let lang = parts
                .iter()
                .find(|p| (2..=3).contains(&p.len()) && p.chars().all(|c| c.is_ascii_alphabetic()))
                .map(|s| s.to_string())
                .unwrap_or_default();
            out.push(SubSource {
                src: format!("file:{}", f.to_string_lossy()),
                lang,
                name: fs_stem,
                codec: ext.to_uppercase(),
                default: false,
                forced,
            });
        }
    }
    out
}

// ---------------- Текст субтитров ----------------

const CP1251: [u16; 64] = [
    0x0402, 0x0403, 0x201A, 0x0453, 0x201E, 0x2026, 0x2020, 0x2021, 0x20AC, 0x2030, 0x0409, 0x2039,
    0x040A, 0x040C, 0x040B, 0x040F, 0x0452, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014,
    0xFFFD, 0x2122, 0x0459, 0x203A, 0x045A, 0x045C, 0x045B, 0x045F, 0x00A0, 0x040E, 0x045E, 0x0408,
    0x00A4, 0x0490, 0x00A6, 0x00A7, 0x0401, 0x00A9, 0x0404, 0x00AB, 0x00AC, 0x00AD, 0x00AE, 0x0407,
    0x00B0, 0x00B1, 0x0406, 0x0456, 0x0491, 0x00B5, 0x00B6, 0x00B7, 0x0451, 0x2116, 0x0454, 0x00BB,
    0x0458, 0x0405, 0x0455, 0x0457,
];

/// UTF-8 (с BOM или без), UTF-16 по BOM, иначе Windows-1251 — так обычно сохранены русские .srt.
pub fn decode_text(b: &[u8]) -> String {
    if let Some(r) = b.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(r).into_owned();
    }
    let utf16 = |r: &[u8], le: bool| {
        let u: Vec<u16> = r
            .chunks_exact(2)
            .map(|c| {
                if le {
                    u16::from_le_bytes([c[0], c[1]])
                } else {
                    u16::from_be_bytes([c[0], c[1]])
                }
            })
            .collect();
        String::from_utf16_lossy(&u)
    };
    if let Some(r) = b.strip_prefix(&[0xFF, 0xFE]) {
        return utf16(r, true);
    }
    if let Some(r) = b.strip_prefix(&[0xFE, 0xFF]) {
        return utf16(r, false);
    }
    if let Ok(s) = std::str::from_utf8(b) {
        return s.to_string();
    }
    b.iter()
        .map(|&c| match c {
            0..=0x7F => c as char,
            0x80..=0xBF => char::from_u32(CP1251[(c - 0x80) as usize] as u32).unwrap_or('\u{FFFD}'),
            _ => char::from_u32(0x0410 + (c - 0xC0) as u32).unwrap_or('\u{FFFD}'),
        })
        .collect()
}

/// «01:02:03,456», «02:03.456», «1:02:03.45» → секунды.
fn parse_time(s: &str) -> Option<f64> {
    let s = s.trim();
    let mut parts: Vec<&str> = s.split(':').collect();
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    let last = parts.pop()?.replace(',', ".");
    let mut t: f64 = last.trim().parse().ok()?;
    let mut mul = 60.0;
    for p in parts.iter().rev() {
        t += p.trim().parse::<f64>().ok()? * mul;
        mul *= 60.0;
    }
    Some(t)
}

/// Убрать разметку: теги <i>, {\an8}, переносы ASS.
pub fn clean_text(s: &str) -> String {
    let s = s
        .replace("\\N", "\n")
        .replace("\\n", "\n")
        .replace("\\h", " ");
    let mut out = String::with_capacity(s.len());
    let mut depth_angle = false;
    let mut depth_brace = false;
    for c in s.chars() {
        match c {
            '<' => depth_angle = true,
            '>' if depth_angle => depth_angle = false,
            '{' => depth_brace = true,
            '}' if depth_brace => depth_brace = false,
            _ if depth_angle || depth_brace => {}
            _ => out.push(c),
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

/// SRT и WebVTT: блоки через пустую строку, строка времени «a --> b».
pub fn parse_srt(text: &str) -> Vec<Cue> {
    let mut out = Vec::new();
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    for block in text.split("\n\n") {
        let lines: Vec<&str> = block.lines().collect();
        let Some(i) = lines.iter().position(|l| l.contains("-->")) else {
            continue;
        };
        let (a, b) = lines[i].split_once("-->").unwrap();
        // В WebVTT после времени могут идти настройки строки.
        let b = b.trim().split_whitespace().next().unwrap_or("");
        let (Some(s), Some(e)) = (parse_time(a), parse_time(b)) else {
            continue;
        };
        let t = clean_text(&lines[i + 1..].join("\n"));
        if !t.is_empty() {
            out.push(Cue { s, e, text: t });
        }
    }
    out
}

/// ASS/SSA: строки Dialogue в разделе [Events].
pub fn parse_ass(text: &str) -> Vec<Cue> {
    let mut out = Vec::new();
    let mut fmt: Vec<String> = Vec::new();
    for line in text.lines() {
        let l = line.trim();
        if let Some(f) = l.strip_prefix("Format:") {
            fmt = f.split(',').map(|x| x.trim().to_lowercase()).collect();
            continue;
        }
        let Some(d) = l.strip_prefix("Dialogue:") else {
            continue;
        };
        if fmt.is_empty() {
            fmt = "layer,start,end,style,name,marginl,marginr,marginv,effect,text"
                .split(',')
                .map(String::from)
                .collect();
        }
        let f: Vec<&str> = d.splitn(fmt.len(), ',').collect();
        let get = |k: &str| {
            fmt.iter()
                .position(|x| x == k)
                .and_then(|i| f.get(i))
                .copied()
        };
        let (Some(s), Some(e), Some(t)) = (
            get("start").and_then(parse_time),
            get("end").and_then(parse_time),
            get("text"),
        ) else {
            continue;
        };
        let t = clean_text(t);
        if !t.is_empty() {
            out.push(Cue { s, e, text: t });
        }
    }
    out
}

/// Текст одного блока встроенных субтитров MKV.
fn mkv_block_text(codec: &str, data: &[u8]) -> String {
    let s = String::from_utf8_lossy(data);
    if codec.contains("ASS") || codec.contains("SSA") {
        // ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text
        return clean_text(s.splitn(9, ',').nth(8).unwrap_or(""));
    }
    clean_text(&s)
}

fn text_sub_codec(codec: &str) -> bool {
    matches!(
        codec,
        "S_TEXT/UTF8" | "S_TEXT/ASS" | "S_TEXT/SSA" | "S_TEXT/WEBVTT" | "S_ASS" | "S_SSA"
    )
}

/// Субтитры без длительности тянутся до следующих (но не дольше 6 с).
fn close_cues(v: &mut [Cue]) {
    v.sort_by(|a, b| a.s.total_cmp(&b.s));
    for i in 0..v.len() {
        if v[i].e <= v[i].s {
            let next = v.get(i + 1).map_or(f64::MAX, |n| n.s);
            v[i].e = (v[i].s + 6.0).min(next);
        }
    }
}

// ---------------- Чтение файла ----------------

struct Rd {
    r: BufReader<File>,
    pos: u64,
    len: u64,
}

impl Rd {
    fn open(p: &Path) -> Result<Rd, String> {
        let f = File::open(p).map_err(|e| e.to_string())?;
        let len = f.metadata().map(|m| m.len()).unwrap_or(0);
        Ok(Rd {
            r: BufReader::with_capacity(64 * 1024, f),
            pos: 0,
            len,
        })
    }
    fn bytes(&mut self, n: usize) -> std::io::Result<Vec<u8>> {
        if self.pos + n as u64 > self.len {
            return Err(std::io::ErrorKind::UnexpectedEof.into());
        }
        let mut b = vec![0u8; n];
        self.r.read_exact(&mut b)?;
        self.pos += n as u64;
        Ok(b)
    }
    fn u8(&mut self) -> std::io::Result<u8> {
        let mut b = [0u8; 1];
        self.r.read_exact(&mut b)?;
        self.pos += 1;
        Ok(b[0])
    }
    fn uint(&mut self, n: usize) -> std::io::Result<u64> {
        let mut v = 0u64;
        for _ in 0..n.min(8) {
            v = (v << 8) | self.u8()? as u64;
        }
        if n > 8 {
            self.skip(n as u64 - 8)?;
        }
        Ok(v)
    }
    fn skip(&mut self, n: u64) -> std::io::Result<()> {
        if n == 0 {
            return Ok(());
        }
        self.r.seek_relative(n as i64)?;
        self.pos += n;
        Ok(())
    }
    fn goto(&mut self, p: u64) -> std::io::Result<()> {
        self.r.seek(SeekFrom::Start(p))?;
        self.pos = p;
        Ok(())
    }
}

// ---------------- MKV / WebM ----------------

mod mkv {
    use super::*;

    const SEGMENT: u64 = 0x18538067;
    const SEEKHEAD: u64 = 0x114D9B74;
    const INFO: u64 = 0x1549A966;
    const TRACKS: u64 = 0x1654AE6B;
    const CHAPTERS: u64 = 0x1043A770;
    const CLUSTER: u64 = 0x1F43B675;
    const LEVEL1: [u64; 8] = [
        SEEKHEAD, INFO, TRACKS, CHAPTERS, CLUSTER, 0x1C53BB6B, 0x1254C367, 0x1941A469,
    ];

    #[derive(Default)]
    pub struct Track {
        num: u32,
        kind: u64,
        codec: String,
        lang: String,
        name: String,
        default: bool,
        forced: bool,
        channels: u32,
        frame_ns: u64,
        w: u32,
        h: u32,
    }

    #[derive(Default)]
    pub struct Mkv {
        scale: u64,
        duration: f64,
        tracks: Vec<Track>,
        chapters: Vec<Chapter>,
        first_cluster: Option<u64>,
    }

    /// Число переменной длины EBML. `id` — оставить бит длины (так записаны ID).
    /// Второе значение — «размер неизвестен».
    fn vint(r: &mut Rd, id: bool) -> std::io::Result<(u64, bool)> {
        let first = r.u8()?;
        if first == 0 {
            return Err(std::io::ErrorKind::InvalidData.into());
        }
        let len = first.leading_zeros() as usize + 1;
        let mut v = if id {
            first as u64
        } else {
            (first & (0xFFu16 >> len) as u8) as u64
        };
        for _ in 1..len {
            v = (v << 8) | r.u8()? as u64;
        }
        let unknown = !id && v == (1u64 << (7 * len)) - 1;
        Ok((v, unknown))
    }

    fn head(r: &mut Rd) -> std::io::Result<(u64, Option<u64>)> {
        let (id, _) = vint(r, true)?;
        let (size, unknown) = vint(r, false)?;
        Ok((id, (!unknown).then_some(size)))
    }

    fn string(r: &mut Rd, n: u64) -> std::io::Result<String> {
        let b = r.bytes(n.min(1 << 16) as usize)?;
        if n > 1 << 16 {
            r.skip(n - (1 << 16))?;
        }
        Ok(String::from_utf8_lossy(&b)
            .trim_end_matches('\0')
            .to_string())
    }

    fn float(r: &mut Rd, n: u64) -> std::io::Result<f64> {
        Ok(match n {
            4 => f32::from_bits(r.uint(4)? as u32) as f64,
            8 => f64::from_bits(r.uint(8)?),
            _ => {
                r.skip(n)?;
                0.0
            }
        })
    }

    /// Обойти детей элемента, который кончается на `end`.
    fn children(
        r: &mut Rd,
        end: u64,
        mut f: impl FnMut(&mut Rd, u64, u64) -> std::io::Result<()>,
    ) -> std::io::Result<()> {
        while r.pos < end {
            let (id, size) = head(r)?;
            let size = size.unwrap_or(end.saturating_sub(r.pos));
            let stop = r.pos + size;
            f(r, id, size)?;
            if r.pos < stop {
                r.skip(stop - r.pos)?;
            } else if r.pos > stop {
                r.goto(stop)?;
            }
        }
        Ok(())
    }

    pub fn has_video(path: &Path) -> bool {
        read(path).map_or(false, |m| m.tracks.iter().any(|t| t.kind == 1))
    }

    pub fn read(path: &Path) -> Result<Mkv, String> {
        let mut r = Rd::open(path)?;
        parse(&mut r).map_err(|e| format!("mkv: {e}"))
    }

    fn parse(r: &mut Rd) -> std::io::Result<Mkv> {
        let mut m = Mkv {
            scale: 1_000_000,
            ..Default::default()
        };
        // Заголовок EBML и сегмент.
        let seg_start;
        let seg_end;
        loop {
            let (id, size) = head(r)?;
            if id == SEGMENT {
                seg_start = r.pos;
                seg_end = size.map_or(r.len, |s| seg_start + s);
                break;
            }
            r.skip(size.unwrap_or(0))?;
        }
        let mut seeks: Vec<(u64, u64)> = Vec::new();
        let mut done: Vec<u64> = Vec::new();
        while r.pos < seg_end {
            let start = r.pos;
            let Ok((id, size)) = head(r) else { break };
            if id == CLUSTER {
                m.first_cluster = Some(start);
                break;
            }
            let Some(size) = size else { break };
            let end = r.pos + size;
            match id {
                SEEKHEAD => seekhead(r, end, &mut seeks)?,
                INFO | TRACKS | CHAPTERS => {
                    element(r, &mut m, id, end)?;
                    done.push(id);
                }
                _ => {}
            }
            if r.pos != end {
                r.goto(end)?;
            }
        }
        // Дорожки и главы могут лежать после кластеров — тогда идём по SeekHead.
        for (id, at) in seeks {
            if [INFO, TRACKS, CHAPTERS].contains(&id) && !done.contains(&id) {
                if r.goto(seg_start + at).is_err() {
                    continue;
                }
                if let Ok((rid, Some(size))) = head(r) {
                    if rid == id {
                        let end = r.pos + size;
                        let _ = element(r, &mut m, id, end);
                        done.push(id);
                    }
                }
            }
        }
        if m.first_cluster.is_none() {
            m.first_cluster = Some(seg_start);
        }
        Ok(m)
    }

    fn seekhead(r: &mut Rd, end: u64, out: &mut Vec<(u64, u64)>) -> std::io::Result<()> {
        children(r, end, |r, id, size| {
            if id == 0x4DBB {
                let (mut sid, mut pos) = (0u64, 0u64);
                children(r, r.pos + size, |r, id, size| {
                    match id {
                        0x53AB => sid = r.uint(size as usize)?,
                        0x53AC => pos = r.uint(size as usize)?,
                        _ => {}
                    }
                    Ok(())
                })?;
                out.push((sid, pos));
            }
            Ok(())
        })
    }

    fn element(r: &mut Rd, m: &mut Mkv, id: u64, end: u64) -> std::io::Result<()> {
        match id {
            INFO => {
                let mut dur = 0.0;
                children(r, end, |r, id, size| {
                    match id {
                        0x2AD7B1 => m.scale = r.uint(size as usize)?.max(1),
                        0x4489 => dur = float(r, size)?,
                        _ => {}
                    }
                    Ok(())
                })?;
                m.duration = dur * m.scale as f64 / 1e9;
            }
            TRACKS => children(r, end, |r, id, size| {
                if id == 0xAE {
                    let mut t = Track {
                        default: true,
                        channels: 1,
                        lang: "eng".into(),
                        ..Default::default()
                    };
                    let mut ietf = String::new();
                    children(r, r.pos + size, |r, id, size| {
                        match id {
                            0xD7 => t.num = r.uint(size as usize)? as u32,
                            0x83 => t.kind = r.uint(size as usize)?,
                            0x86 => t.codec = string(r, size)?,
                            0x22B59C => t.lang = string(r, size)?,
                            0x22B59D => ietf = string(r, size)?,
                            0x536E => t.name = string(r, size)?,
                            0x88 => t.default = r.uint(size as usize)? != 0,
                            0x55AA => t.forced = r.uint(size as usize)? != 0,
                            0x23E383 => t.frame_ns = r.uint(size as usize)?,
                            0xE0 => children(r, r.pos + size, |r, id, size| {
                                match id {
                                    0xB0 => t.w = r.uint(size as usize)? as u32,
                                    0xBA => t.h = r.uint(size as usize)? as u32,
                                    _ => {}
                                }
                                Ok(())
                            })?,
                            0xE1 => children(r, r.pos + size, |r, id, size| {
                                if id == 0x9F {
                                    t.channels = r.uint(size as usize)? as u32;
                                }
                                Ok(())
                            })?,
                            _ => {}
                        }
                        Ok(())
                    })?;
                    if !ietf.is_empty() {
                        t.lang = ietf;
                    }
                    m.tracks.push(t);
                }
                Ok(())
            })?,
            CHAPTERS => children(r, end, |r, id, size| {
                // Первая редакция с главами.
                if id == 0x45B9 && m.chapters.is_empty() {
                    children(r, r.pos + size, |r, id, size| {
                        if id == 0xB6 {
                            let (mut t, mut title, mut hidden) = (0u64, String::new(), false);
                            children(r, r.pos + size, |r, id, size| {
                                match id {
                                    0x91 => t = r.uint(size as usize)?,
                                    0x98 => hidden = r.uint(size as usize)? != 0,
                                    0x80 => children(r, r.pos + size, |r, id, size| {
                                        if id == 0x85 && title.is_empty() {
                                            title = string(r, size)?;
                                        }
                                        Ok(())
                                    })?,
                                    _ => {}
                                }
                                Ok(())
                            })?;
                            if !hidden {
                                m.chapters.push(Chapter {
                                    t: t as f64 / 1e9,
                                    title,
                                });
                            }
                        }
                        Ok(())
                    })?;
                }
                Ok(())
            })?,
            _ => {}
        }
        Ok(())
    }

    fn short_codec(c: &str) -> String {
        let c = c
            .trim_start_matches("A_")
            .trim_start_matches("S_TEXT/")
            .trim_start_matches("S_");
        match c.split('/').next().unwrap_or(c) {
            "EAC3" => "E-AC3".into(),
            "MPEG" if c.contains("L3") => "MP3".into(),
            "OPUS" => "Opus".into(),
            "UTF8" => "SRT".into(),
            x => x.to_string(),
        }
    }

    impl Mkv {
        pub fn info(&self) -> VideoInfo {
            let mut vi = VideoInfo {
                duration: self.duration,
                chapters: self.chapters.clone(),
                ..Default::default()
            };
            vi.chapters.sort_by(|a, b| a.t.total_cmp(&b.t));
            for (i, t) in self.tracks.iter().enumerate() {
                match t.kind {
                    1 if vi.width == 0 => {
                        vi.width = t.w;
                        vi.height = t.h;
                        if t.frame_ns > 0 {
                            vi.fps = 1e9 / t.frame_ns as f64;
                        }
                    }
                    2 => vi.audio.push(AudioTrack {
                        id: t.num,
                        stream: i as u32,
                        lang: lang(&t.lang),
                        name: t.name.clone(),
                        codec: short_codec(&t.codec),
                        channels: t.channels,
                        default: t.default,
                    }),
                    0x11 if text_sub_codec(&t.codec) => vi.subs.push(SubSource {
                        src: format!("mkv:{}", t.num),
                        lang: lang(&t.lang),
                        name: t.name.clone(),
                        codec: short_codec(&t.codec),
                        default: t.default,
                        forced: t.forced,
                    }),
                    _ => {}
                }
            }
            vi
        }

        /// Все текстовые субтитры файла за один проход по кластерам (видео и звук пропускаются).
        pub fn subtitles(&self, path: &Path) -> Result<HashMap<String, Vec<Cue>>, String> {
            let want: HashMap<u64, &Track> = self
                .tracks
                .iter()
                .filter(|t| t.kind == 0x11 && text_sub_codec(&t.codec))
                .map(|t| (t.num as u64, t))
                .collect();
            let mut out: HashMap<String, Vec<Cue>> = HashMap::new();
            if want.is_empty() {
                return Ok(out);
            }
            let mut r = Rd::open(path)?;
            let Some(start) = self.first_cluster else {
                return Ok(out);
            };
            r.goto(start).map_err(|e| e.to_string())?;
            let sc = self.scale as f64 / 1e9;
            let mut cluster_tc = 0u64;
            let mut take =
                |r: &mut Rd, size: u64, dur: Option<u64>, ctc: u64| -> std::io::Result<()> {
                    let start = r.pos;
                    let (num, _) = vint(r, false)?;
                    let Some(t) = want.get(&num) else {
                        return Ok(());
                    };
                    let rel = r.uint(2)? as u16 as i16;
                    let _flags = r.u8()?;
                    let used = r.pos - start;
                    let data = r.bytes(size.saturating_sub(used) as usize)?;
                    let s = (ctc as i64 + rel as i64).max(0) as f64 * sc;
                    let e = dur.map_or(0.0, |d| s + d as f64 * sc);
                    let text = mkv_block_text(&t.codec, &data);
                    if !text.is_empty() {
                        out.entry(format!("mkv:{num}"))
                            .or_default()
                            .push(Cue { s, e, text });
                    }
                    Ok(())
                };
            // Кластеры проходим «плоско»: так работают и кластеры неизвестного размера.
            loop {
                let Ok((id, size)) = head(&mut r) else { break };
                match id {
                    CLUSTER => continue,
                    0xE7 => cluster_tc = r.uint(size.unwrap_or(0) as usize).unwrap_or(0),
                    0xA3 => {
                        let size = size.unwrap_or(0);
                        let end = r.pos + size;
                        if take(&mut r, size, None, cluster_tc).is_err() {
                            break;
                        }
                        if r.pos != end && r.goto(end).is_err() {
                            break;
                        }
                    }
                    0xA0 => {
                        let size = size.unwrap_or(0);
                        let end = r.pos + size;
                        // Сначала длительность (она может идти после блока), потом сам блок.
                        let mut block: Option<(u64, u64)> = None;
                        let mut dur = None;
                        let ok = children(&mut r, end, |_r, id, size| {
                            match id {
                                0xA1 => block = Some((_r.pos, size)),
                                0x9B => dur = Some(_r.uint(size as usize)?),
                                _ => {}
                            }
                            Ok(())
                        });
                        if ok.is_err() {
                            break;
                        }
                        if let Some((at, bs)) = block {
                            if r.goto(at).is_err() || take(&mut r, bs, dur, cluster_tc).is_err() {
                                break;
                            }
                        }
                        if r.goto(end).is_err() {
                            break;
                        }
                    }
                    _ => {
                        let Some(size) = size else { break };
                        if !LEVEL1.contains(&id) && r.pos + size > r.len {
                            break;
                        }
                        if r.skip(size).is_err() {
                            break;
                        }
                    }
                }
                if r.pos >= r.len {
                    break;
                }
            }
            for v in out.values_mut() {
                close_cues(v);
            }
            Ok(out)
        }
    }
}

/// «rus», «ru», «ru-RU», «und» → короткий код (пусто — неизвестно).
fn lang(l: &str) -> String {
    let l = l.trim().to_lowercase();
    if l.is_empty() || l == "und" || l == "zxx" || l == "mis" {
        return String::new();
    }
    l
}

// ---------------- MP4 / MOV ----------------

mod mp4 {
    use super::*;

    #[derive(Default)]
    pub struct Trak {
        idx: u32,
        id: u32,
        handler: [u8; 4],
        lang: String,
        name: String,
        fourcc: [u8; 4],
        channels: u16,
        timescale: u32,
        enabled: bool,
        w: u32,
        h: u32,
        stts: Vec<(u32, u32)>,
        stsz_fixed: u32,
        stsz: Vec<u32>,
        stsc: Vec<(u32, u32)>,
        offsets: Vec<u64>,
        chap: Vec<u32>,
    }

    #[derive(Default)]
    pub struct Mp4 {
        path: PathBuf,
        duration: f64,
        traks: Vec<Trak>,
        chpl: Vec<Chapter>,
    }

    fn boxes(
        r: &mut Rd,
        end: u64,
        mut f: impl FnMut(&mut Rd, [u8; 4], u64) -> std::io::Result<()>,
    ) -> std::io::Result<()> {
        while r.pos + 8 <= end {
            let start = r.pos;
            let size = r.uint(4)?;
            let mut t = [0u8; 4];
            t.copy_from_slice(&r.bytes(4)?);
            let size = match size {
                1 => r.uint(8)?,
                0 => end - start,
                s => s,
            };
            if size < 8 {
                break;
            }
            let stop = (start + size).min(end);
            f(r, t, stop)?;
            if r.pos != stop {
                r.goto(stop)?;
            }
        }
        Ok(())
    }

    pub fn read(path: &Path) -> Result<Mp4, String> {
        let mut r = Rd::open(path)?;
        let mut m = Mp4 {
            path: path.to_path_buf(),
            ..Default::default()
        };
        let len = r.len;
        boxes(&mut r, len, |r, t, end| {
            if &t == b"moov" {
                moov(r, end, &mut m)?;
            }
            Ok(())
        })
        .map_err(|e| format!("mp4: {e}"))?;
        Ok(m)
    }

    fn moov(r: &mut Rd, end: u64, m: &mut Mp4) -> std::io::Result<()> {
        let mut idx = 0u32;
        boxes(r, end, |r, t, end| {
            match &t {
                b"mvhd" => {
                    let v = r.u8()?;
                    r.skip(3)?;
                    let (ts, dur) = if v == 1 {
                        r.skip(16)?;
                        (r.uint(4)?, r.uint(8)?)
                    } else {
                        r.skip(8)?;
                        (r.uint(4)?, r.uint(4)?)
                    };
                    if ts > 0 {
                        m.duration = dur as f64 / ts as f64;
                    }
                }
                b"trak" => {
                    let mut tr = Trak {
                        idx,
                        ..Default::default()
                    };
                    trak(r, end, &mut tr)?;
                    m.traks.push(tr);
                    idx += 1;
                }
                b"udta" => boxes(r, end, |r, t, _end| {
                    if &t == b"chpl" {
                        let v = r.u8()?;
                        r.skip(3)?;
                        if v > 0 {
                            r.skip(4)?;
                        }
                        let n = r.u8()?;
                        for _ in 0..n {
                            let t = r.uint(8)?;
                            let l = r.u8()? as usize;
                            let title = String::from_utf8_lossy(&r.bytes(l)?).into_owned();
                            m.chpl.push(Chapter {
                                t: t as f64 / 1e7,
                                title,
                            });
                        }
                    }
                    Ok(())
                })?,
                _ => {}
            }
            Ok(())
        })
    }

    fn trak(r: &mut Rd, end: u64, tr: &mut Trak) -> std::io::Result<()> {
        boxes(r, end, |r, t, end| {
            match &t {
                b"tkhd" => {
                    let v = r.u8()?;
                    let flags = r.uint(3)?;
                    tr.enabled = flags & 1 != 0;
                    r.skip(if v == 1 { 16 } else { 8 })?;
                    tr.id = r.uint(4)? as u32;
                    // Ширина и высота — в конце, числа 16.16.
                    r.goto(end - 8)?;
                    tr.w = (r.uint(4)? >> 16) as u32;
                    tr.h = (r.uint(4)? >> 16) as u32;
                }
                b"tref" => boxes(r, end, |r, t, end| {
                    if &t == b"chap" {
                        while r.pos + 4 <= end {
                            tr.chap.push(r.uint(4)? as u32);
                        }
                    }
                    Ok(())
                })?,
                b"mdia" => mdia(r, end, tr)?,
                _ => {}
            }
            Ok(())
        })
    }

    fn mdia(r: &mut Rd, end: u64, tr: &mut Trak) -> std::io::Result<()> {
        boxes(r, end, |r, t, end| {
            match &t {
                b"mdhd" => {
                    let v = r.u8()?;
                    r.skip(3)?;
                    if v == 1 {
                        r.skip(16)?;
                        tr.timescale = r.uint(4)? as u32;
                        r.skip(8)?;
                    } else {
                        r.skip(8)?;
                        tr.timescale = r.uint(4)? as u32;
                        r.skip(4)?;
                    }
                    let code = r.uint(2)? as u16;
                    let ch = |s: u16| (((code >> s) & 0x1F) as u8 + 0x60) as char;
                    tr.lang = if code == 0 || code == 0x7FFF {
                        String::new()
                    } else {
                        [ch(10), ch(5), ch(0)].iter().collect()
                    };
                }
                b"hdlr" => {
                    r.skip(8)?;
                    tr.handler.copy_from_slice(&r.bytes(4)?);
                    r.skip(12)?;
                    let n = end.saturating_sub(r.pos).min(256) as usize;
                    let b = r.bytes(n)?;
                    // У QuickTime имя начинается с байта длины.
                    let b = if !b.is_empty() && b[0] as usize == b.len() - 1 {
                        &b[1..]
                    } else {
                        &b[..]
                    };
                    let s = String::from_utf8_lossy(b)
                        .trim_matches('\0')
                        .trim()
                        .to_string();
                    let generic = [
                        "SoundHandler",
                        "VideoHandler",
                        "SubtitleHandler",
                        "TextHandler",
                        "Core Media Audio",
                        "Core Media Video",
                    ];
                    if !generic.iter().any(|g| s.contains(g)) {
                        tr.name = s;
                    }
                }
                b"minf" => boxes(r, end, |r, t, end| {
                    if &t == b"stbl" {
                        stbl(r, end, tr)?;
                    }
                    Ok(())
                })?,
                _ => {}
            }
            Ok(())
        })
    }

    fn stbl(r: &mut Rd, end: u64, tr: &mut Trak) -> std::io::Result<()> {
        boxes(r, end, |r, t, _end| {
            match &t {
                b"stsd" => {
                    r.skip(8)?;
                    r.skip(4)?;
                    tr.fourcc.copy_from_slice(&r.bytes(4)?);
                    if &tr.handler == b"soun" {
                        r.skip(16)?;
                        tr.channels = r.uint(2)? as u16;
                    }
                }
                b"stts" => {
                    r.skip(4)?;
                    let n = r.uint(4)?.min(1 << 22);
                    for _ in 0..n {
                        let c = r.uint(4)? as u32;
                        let d = r.uint(4)? as u32;
                        tr.stts.push((c, d));
                    }
                }
                // Таблицы размещения нужны только дорожкам текста (субтитры и главы).
                b"stsz" if is_text(&tr.handler) => {
                    r.skip(4)?;
                    tr.stsz_fixed = r.uint(4)? as u32;
                    let n = r.uint(4)?.min(1 << 20);
                    if tr.stsz_fixed == 0 {
                        for _ in 0..n {
                            tr.stsz.push(r.uint(4)? as u32);
                        }
                    } else {
                        tr.stsz = vec![tr.stsz_fixed; n as usize];
                    }
                }
                b"stsc" if is_text(&tr.handler) => {
                    r.skip(4)?;
                    let n = r.uint(4)?.min(1 << 20);
                    for _ in 0..n {
                        let first = r.uint(4)? as u32;
                        let spc = r.uint(4)? as u32;
                        r.skip(4)?;
                        tr.stsc.push((first, spc));
                    }
                }
                b"stco" | b"co64" if is_text(&tr.handler) => {
                    r.skip(4)?;
                    let n = r.uint(4)?.min(1 << 20);
                    let w = if &t == b"co64" { 8 } else { 4 };
                    for _ in 0..n {
                        tr.offsets.push(r.uint(w)?);
                    }
                }
                _ => {}
            }
            Ok(())
        })
    }

    fn is_text(h: &[u8; 4]) -> bool {
        h == b"sbtl" || h == b"text" || h == b"subt"
    }

    fn codec(f: &[u8; 4]) -> String {
        match f {
            b"mp4a" => "AAC".into(),
            b"ac-3" => "AC3".into(),
            b"ec-3" => "E-AC3".into(),
            b"Opus" => "Opus".into(),
            b"fLaC" => "FLAC".into(),
            b"alac" => "ALAC".into(),
            b".mp3" => "MP3".into(),
            b"tx3g" => "TX3G".into(),
            b"dtsc" | b"dtsh" | b"dtsl" => "DTS".into(),
            x => String::from_utf8_lossy(x).trim().to_uppercase(),
        }
    }

    impl Trak {
        /// (смещение, размер, начало, длительность) каждого сэмпла — в секундах.
        fn samples(&self) -> Vec<(u64, u32, f64, f64)> {
            let ts = self.timescale.max(1) as f64;
            let mut times = Vec::new();
            let mut t = 0u64;
            for &(c, d) in &self.stts {
                for _ in 0..c {
                    times.push((t as f64 / ts, d as f64 / ts));
                    t += d as u64;
                }
            }
            let mut out = Vec::new();
            let mut si = 0usize;
            for (ci, &off) in self.offsets.iter().enumerate() {
                let chunk = ci as u32 + 1;
                let spc = self
                    .stsc
                    .iter()
                    .rev()
                    .find(|(f, _)| *f <= chunk)
                    .map_or(1, |x| x.1);
                let mut o = off;
                for _ in 0..spc {
                    let Some(&sz) = self.stsz.get(si) else {
                        return out;
                    };
                    let (s, d) = times.get(si).copied().unwrap_or((0.0, 0.0));
                    out.push((o, sz, s, d));
                    o += sz as u64;
                    si += 1;
                }
            }
            out
        }

        /// Текст сэмпла tx3g/text: длина (2 байта) и строка.
        fn texts(&self, path: &Path) -> Vec<Cue> {
            let Ok(mut r) = Rd::open(path) else {
                return Vec::new();
            };
            let mut out = Vec::new();
            for (off, sz, s, d) in self.samples() {
                if sz < 2 || r.goto(off).is_err() {
                    continue;
                }
                let Ok(n) = r.uint(2) else { continue };
                let n = (n as u32).min(sz - 2) as usize;
                let Ok(b) = r.bytes(n) else { continue };
                let text = clean_text(&decode_text(&b));
                out.push(Cue { s, e: s + d, text });
            }
            out
        }
    }

    impl Mp4 {
        pub fn info(&self) -> VideoInfo {
            let mut vi = VideoInfo {
                duration: self.duration,
                ..Default::default()
            };
            let chap_ids: Vec<u32> = self.traks.iter().flat_map(|t| t.chap.clone()).collect();
            for t in &self.traks {
                match &t.handler {
                    b"vide" if vi.width == 0 => {
                        vi.width = t.w;
                        vi.height = t.h;
                        let (n, d): (u64, u64) = t.stts.iter().fold((0, 0), |(n, d), &(c, dd)| {
                            (n + c as u64, d + c as u64 * dd as u64)
                        });
                        if d > 0 && t.timescale > 0 {
                            vi.fps = n as f64 * t.timescale as f64 / d as f64;
                        }
                    }
                    b"soun" => vi.audio.push(AudioTrack {
                        id: t.idx,
                        stream: t.idx,
                        lang: lang(&t.lang),
                        name: t.name.clone(),
                        codec: codec(&t.fourcc),
                        channels: t.channels as u32,
                        default: t.enabled,
                    }),
                    h if is_text(h)
                        && !chap_ids.contains(&t.id)
                        && (&t.fourcc == b"tx3g" || &t.fourcc == b"text") =>
                    {
                        vi.subs.push(SubSource {
                            src: format!("mp4:{}", t.idx),
                            lang: lang(&t.lang),
                            name: t.name.clone(),
                            codec: "TX3G".into(),
                            default: false,
                            forced: false,
                        })
                    }
                    _ => {}
                }
            }
            vi.chapters = self.chpl.clone();
            if vi.chapters.is_empty() {
                vi.chapters = vi_chapters_from_track(self, &chap_ids);
            }
            vi.chapters.sort_by(|a, b| a.t.total_cmp(&b.t));
            vi
        }

        pub fn subtitles(&self, path: &Path) -> Result<HashMap<String, Vec<Cue>>, String> {
            let mut out = HashMap::new();
            for t in &self.traks {
                if is_text(&t.handler) && !t.offsets.is_empty() {
                    let mut c: Vec<Cue> = t
                        .texts(path)
                        .into_iter()
                        .filter(|c| !c.text.is_empty())
                        .collect();
                    close_cues(&mut c);
                    out.insert(format!("mp4:{}", t.idx), c);
                }
            }
            Ok(out)
        }
    }

    /// Главы QuickTime: текстовая дорожка, на которую ссылается tref/chap.
    fn vi_chapters_from_track(m: &Mp4, ids: &[u32]) -> Vec<Chapter> {
        let Some(t) = m
            .traks
            .iter()
            .find(|t| ids.contains(&t.id) && !t.offsets.is_empty())
        else {
            return Vec::new();
        };
        t.texts(&m.path)
            .into_iter()
            .map(|c| Chapter {
                t: c.s,
                title: c.text,
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn srt_and_ass() {
        let s = "1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Привет</i>\r\nмир\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,250\r\n{\\an8}Сверху\r\n";
        let c = parse_srt(s);
        assert_eq!(c.len(), 2);
        assert_eq!(c[0].s, 1.5);
        assert_eq!(c[0].text, "Привет\nмир");
        assert_eq!(c[1].text, "Сверху");
        let a = "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:02.00,0:00:04.50,Default,,0,0,0,,{\\b1}Раз, два\\Nтри\n";
        let c = parse_ass(a);
        assert_eq!(c[0].e, 4.5);
        assert_eq!(c[0].text, "Раз, два\nтри");
        let vtt = "WEBVTT\n\n00:01.000 --> 00:02.000 line:0\nТест\n";
        assert_eq!(parse_srt(vtt)[0].s, 1.0);
    }

    #[test]
    fn cp1251() {
        assert_eq!(
            decode_text(&[0xCF, 0xF0, 0xE8, 0xE2, 0xE5, 0xF2, 0x20, 0xA8, 0xB8]),
            "Привет Ёё"
        );
        assert_eq!(decode_text("ok ✓".as_bytes()), "ok ✓");
    }

    #[test]
    fn track_path() {
        assert_eq!(
            split_track("C:\\v\\a.mkv*2:1"),
            Some(("C:\\v\\a.mkv", (2, 1)))
        );
        assert!(split_track("C:\\v\\a.mkv").is_none());
        assert!(is_video_str("C:\\v\\a.MKV*2:1"));
    }
}
