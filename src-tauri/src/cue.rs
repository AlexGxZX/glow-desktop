//! CUE (1.22): один большой файл альбома + .cue → отдельные треки медиатеки.
//!
//! Трек из CUE в медиатеке имеет путь `<путь к .cue>|<номер трека>` (символ `|` в путях
//! Windows запрещён, поэтому с настоящим файлом не спутать). Ядро по такому пути само
//! находит файл и границы трека (`resolve`), поэтому воспроизведение, громкость и волна
//! работают как с обычным файлом.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Разделитель пути трека из CUE.
pub const SEP: char = '|';

#[derive(Clone, Default, Debug)]
pub struct CueTrack {
    pub no: u32,
    pub title: String,
    pub performer: String,
    /// Начало (INDEX 01) в кадрах CD, 75 в секунду.
    pub start: u64,
    /// Начало следующего трека того же файла; None — до конца файла.
    pub end: Option<u64>,
    pub rg_gain: String,
    /// Файл (как записан в CUE) — по нему треки делятся на группы.
    pub file: String,
}

#[derive(Clone, Default, Debug)]
pub struct Cue {
    pub title: String,
    pub performer: String,
    pub genre: String,
    pub date: String,
    pub disc: u32,
    pub rg_album: String,
    pub tracks: Vec<CueTrack>,
}

pub fn is_cue_path(p: &str) -> bool {
    p.contains(SEP)
}

/// Файл, который стоит за путём: для трека из CUE — сам .cue.
pub fn file_part(p: &str) -> &str {
    p.split(SEP).next().unwrap_or(p)
}

fn unquote(s: &str) -> String {
    let s = s.trim();
    if let Some(rest) = s.strip_prefix('"') {
        match rest.find('"') {
            Some(i) => rest[..i].to_string(),
            None => rest.to_string(),
        }
    } else {
        s.to_string()
    }
}

/// «мм:сс:кк» → кадры CD (75 в секунду).
fn msf(s: &str) -> Option<u64> {
    let mut it = s.trim().split(':');
    let m: u64 = it.next()?.trim().parse().ok()?;
    let sec: u64 = it.next()?.trim().parse().ok()?;
    let f: u64 = it.next()?.trim().parse().ok()?;
    Some((m * 60 + sec) * 75 + f)
}

pub fn parse(text: &str) -> Cue {
    let mut cue = Cue::default();
    let mut file = String::new();
    let mut cur: Option<CueTrack> = None;
    for line in text.lines() {
        let line = line.trim().trim_start_matches('\u{feff}');
        let (cmd, rest) = match line.split_once(char::is_whitespace) {
            Some((c, r)) => (c.to_ascii_uppercase(), r.trim()),
            None => (line.to_ascii_uppercase(), ""),
        };
        match cmd.as_str() {
            "FILE" => {
                // FILE "имя" WAVE — тип в конце отбрасываем.
                file = if rest.starts_with('"') {
                    unquote(rest)
                } else {
                    rest.rsplit_once(' ').map_or(rest, |(a, _)| a).to_string()
                };
            }
            "TRACK" => {
                if let Some(t) = cur.take() {
                    cue.tracks.push(t);
                }
                let no = rest
                    .split_whitespace()
                    .next()
                    .and_then(|n| n.parse().ok())
                    .unwrap_or(cue.tracks.len() as u32 + 1);
                // Дорожки данных (MODE1/2352) не музыка.
                let audio = rest.to_ascii_uppercase().contains("AUDIO");
                cur = audio.then(|| CueTrack {
                    no,
                    file: file.clone(),
                    ..Default::default()
                });
            }
            "TITLE" => match cur.as_mut() {
                Some(t) => t.title = unquote(rest),
                None => cue.title = unquote(rest),
            },
            "PERFORMER" => match cur.as_mut() {
                Some(t) => t.performer = unquote(rest),
                None => cue.performer = unquote(rest),
            },
            "INDEX" => {
                let mut it = rest.split_whitespace();
                if it.next() == Some("01") {
                    if let (Some(t), Some(v)) = (cur.as_mut(), it.next().and_then(msf)) {
                        t.start = v;
                    }
                }
            }
            "REM" => {
                let (k, v) = rest
                    .split_once(char::is_whitespace)
                    .map_or((rest, ""), |(k, v)| (k, v.trim()));
                let v = unquote(v);
                match (k.to_ascii_uppercase().as_str(), cur.as_mut()) {
                    ("GENRE", None) => cue.genre = v,
                    ("DATE", None) => cue.date = v.chars().take(4).collect(),
                    ("DISCNUMBER", None) => cue.disc = v.parse().unwrap_or(0),
                    ("REPLAYGAIN_ALBUM_GAIN", _) => cue.rg_album = v,
                    ("REPLAYGAIN_TRACK_GAIN", Some(t)) => t.rg_gain = v,
                    _ => {}
                }
            }
            _ => {}
        }
    }
    if let Some(t) = cur.take() {
        cue.tracks.push(t);
    }
    // Конец трека — начало следующего в том же файле.
    for i in 0..cue.tracks.len() {
        let next = cue.tracks.get(i + 1).cloned();
        if let Some(n) = next {
            if n.file == cue.tracks[i].file && n.start > cue.tracks[i].start {
                cue.tracks[i].end = Some(n.start);
            }
        }
    }
    cue
}

/// Найти файл, на который ссылается CUE. Часто в CUE записан «.wav», а рядом лежит «.flac»,
/// или имя не совпадает вовсе — тогда берём файл с тем же именем, что у самого .cue.
pub fn find_audio(
    cue_path: &Path,
    name: &str,
    is_audio: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    let dir = cue_path.parent()?;
    let direct = dir.join(name);
    if direct.is_file() && is_audio(&direct) {
        return Some(direct);
    }
    let stems: Vec<String> = [
        Path::new(name)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string()),
        cue_path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string()),
    ]
    .into_iter()
    .flatten()
    .collect();
    let entries: Vec<PathBuf> = fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.is_file() && is_audio(p))
        .collect();
    for stem in &stems {
        let low = stem.to_lowercase();
        if let Some(p) = entries.iter().find(|p| {
            p.file_stem()
                .map_or(false, |s| s.to_string_lossy().to_lowercase() == low)
        }) {
            return Some(p.clone());
        }
    }
    None
}

pub fn read_text(path: &Path) -> Option<String> {
    fs::read(path).ok().map(crate::decode_text)
}

/// Где играть трек из CUE: файл и границы в секундах (конец None — до конца файла).
pub struct Segment {
    pub file: PathBuf,
    pub start: f64,
    pub end: Option<f64>,
}

static CACHE: Mutex<Option<HashMap<String, (u64, Cue)>>> = Mutex::new(None);

fn mtime(p: &Path) -> u64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs())
}

pub fn load(cue_path: &Path) -> Option<Cue> {
    let key = cue_path.to_string_lossy().to_string();
    let mt = mtime(cue_path);
    if let Some((m, c)) = CACHE.lock().ok()?.as_ref().and_then(|h| h.get(&key)) {
        if *m == mt {
            return Some(c.clone());
        }
    }
    let cue = parse(&read_text(cue_path)?);
    if let Ok(mut g) = CACHE.lock() {
        g.get_or_insert_with(HashMap::new)
            .insert(key, (mt, cue.clone()));
    }
    Some(cue)
}

/// `<cue>|<номер>` → файл и границы трека.
pub fn resolve(path: &str) -> Result<Segment, String> {
    let (cue_s, no_s) = path.split_once(SEP).ok_or("not a cue path")?;
    let no: u32 = no_s.trim().parse().map_err(|_| "bad cue track")?;
    let cue_path = Path::new(cue_s);
    let cue = load(cue_path).ok_or("CUE не читается")?;
    let t = cue
        .tracks
        .iter()
        .find(|t| t.no == no)
        .ok_or("нет такого трека в CUE")?;
    let file = find_audio(cue_path, &t.file, crate::is_audio).ok_or("файл из CUE не найден")?;
    Ok(Segment {
        file,
        start: t.start as f64 / 75.0,
        end: t.end.map(|e| e as f64 / 75.0),
    })
}

/// Путь трека из CUE.
pub fn track_path(cue_path: &str, no: u32) -> String {
    format!("{cue_path}{SEP}{no:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tracks_and_bounds() {
        let c = parse(
            "REM GENRE Rock\nREM DATE 1999\nPERFORMER \"Band\"\nTITLE \"Album\"\nFILE \"a.flac\" WAVE\n  TRACK 01 AUDIO\n    TITLE \"One\"\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    TITLE \"Two\"\n    PERFORMER \"Guest\"\n    INDEX 00 03:10:00\n    INDEX 01 03:12:37\n",
        );
        assert_eq!(c.title, "Album");
        assert_eq!(c.performer, "Band");
        assert_eq!(c.genre, "Rock");
        assert_eq!(c.date, "1999");
        assert_eq!(c.tracks.len(), 2);
        assert_eq!(c.tracks[0].end, Some((3 * 60 + 12) * 75 + 37));
        assert_eq!(c.tracks[1].performer, "Guest");
        assert_eq!(c.tracks[1].end, None);
        assert_eq!(c.tracks[1].file, "a.flac");
        assert_eq!(track_path("x.cue", 2), "x.cue|02");
    }
}
