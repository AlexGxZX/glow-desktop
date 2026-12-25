//! MP3 с мусором между тегом и звуком (2.2): перекодировщики и закачки оставляют там нули, второй тег
//! или обрывки заголовков. Lofty такие файлы не узнаёт: песня видна без названия, а теги не пишутся.
//! Здесь находим, где на самом деле начинается звук, и собираем тот же файл без мусора.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// Сколько искать начало звука: обложка лежит внутри тега, поэтому больше и не бывает.
const LOOK: usize = 4 * 1024 * 1024;

/// Длина кадра MPEG по заголовку и то, что у кадров одной песни не меняется: версия, слой и частота.
fn frame(b: &[u8]) -> Option<(usize, u32)> {
    if b.len() < 4 || b[0] != 0xFF || b[1] & 0xE0 != 0xE0 {
        return None;
    }
    let (ver, layer) = ((b[1] >> 3) & 3, (b[1] >> 1) & 3);
    let (br, sr) = ((b[2] >> 4) as usize, ((b[2] >> 2) & 3) as usize);
    // Слой III: остальные под именем .mp3 не встречаются, а ложных совпадений дают много.
    if ver == 1 || layer != 1 || br == 0 || br == 15 || sr == 3 {
        return None;
    }
    const V1: [usize; 15] = [
        0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
    ];
    const V2: [usize; 15] = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    let rate = [44100, 48000, 32000][sr]
        / if ver == 3 {
            1
        } else if ver == 2 {
            2
        } else {
            4
        };
    let (kbps, k) = if ver == 3 {
        (V1[br], 144_000)
    } else {
        (V2[br], 72_000)
    };
    let pad = ((b[2] >> 1) & 1) as usize;
    Some((
        k * kbps / rate + pad,
        u32::from(b[1] & 0xFE) << 8 | sr as u32,
    ))
}

/// Начало звука: место, с которого подряд идут четыре кадра одной песни.
fn audio_at(b: &[u8], from: usize) -> Option<usize> {
    (from..b.len().min(from + LOOK)).find(|&i| {
        let (mut at, mut same) = (i, None);
        for _ in 0..4 {
            let Some((len, id)) = b.get(at..).and_then(frame) else {
                return false;
            };
            if *same.get_or_insert(id) != id {
                return false;
            }
            at += len;
        }
        true
    })
}

/// Длина тега ID3v2 вместе с заголовком.
fn id3_len(b: &[u8]) -> Option<usize> {
    if b.len() < 10 || &b[..3] != b"ID3" || b[6..10].iter().any(|x| x & 0x80 != 0) {
        return None;
    }
    let n = b[6..10]
        .iter()
        .fold(0usize, |s, x| s << 7 | usize::from(*x));
    Some(10 + n + if b[5] & 0x10 != 0 { 10 } else { 0 })
}

/// Тот же файл без мусора: первый тег и сразу за ним звук. None — чинить нечего или это не MP3.
pub fn mended(b: &[u8]) -> Option<Vec<u8>> {
    let tag = id3_len(b).filter(|n| *n <= b.len()).unwrap_or(0);
    let at = audio_at(b, tag).or_else(|| if tag > 0 { audio_at(b, 10) } else { None })?;
    if at == tag {
        return None;
    }
    // Длина тега врёт и звук начался внутри него: такой тег не спасти, важнее песня.
    let head = if at < tag { &b[..0] } else { &b[..tag] };
    let mut out = Vec::with_capacity(head.len() + b.len() - at);
    out.extend_from_slice(head);
    out.extend_from_slice(&b[at..]);
    Some(out)
}

fn is_mp3(p: &Path) -> bool {
    p.extension().is_some_and(|e| e.eq_ignore_ascii_case("mp3"))
}

/// Прочитать файл и убрать мусор. Обычные файлы сюда не доходят, поэтому читать целиком не страшно.
pub fn mended_file(p: &Path) -> Option<Vec<u8>> {
    if !is_mp3(p) || fs::metadata(p).ok()?.len() > 600 * 1024 * 1024 {
        return None;
    }
    mended(&fs::read(p).ok()?)
}

/// Чем файл является на самом деле, если имя обманывает.
pub fn real_kind(p: &Path) -> Option<&'static str> {
    let mut b = [0u8; 12];
    let mut f = fs::File::open(p).ok()?;
    f.seek(SeekFrom::Start(0)).ok()?;
    f.read_exact(&mut b).ok()?;
    match &b {
        [0x1A, 0x45, 0xDF, 0xA3, ..] => Some("WebM"),
        [_, _, _, _, b'f', b't', b'y', b'p', ..] => Some("M4A"),
        [b'O', b'g', b'g', b'S', ..] => Some("OGG"),
        [b'R', b'I', b'F', b'F', ..] => Some("WAV"),
        [b'f', b'L', b'a', b'C', ..] => Some("FLAC"),
        _ => None,
    }
}

/// Записать новое содержимое рядом и подменить файл разом: если что-то сорвётся, старый останется цел.
pub fn replace_with(
    p: &Path,
    data: &[u8],
    finish: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let mut name = p.file_stem().unwrap_or_default().to_os_string();
    name.push(".glowtmp");
    if let Some(e) = p.extension() {
        name.push(".");
        name.push(e);
    }
    let tmp: PathBuf = p.with_file_name(name);
    let r = fs::write(&tmp, data)
        .map_err(|e| e.to_string())
        .and_then(|_| finish(&tmp))
        .and_then(|_| fs::rename(&tmp, p).map_err(|e| e.to_string()));
    if r.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Кадры MPEG-1 Layer III, 128 кбит/с, 44,1 кГц: длина 417 байт.
    fn sound(n: usize) -> Vec<u8> {
        let mut v = Vec::new();
        for _ in 0..n {
            let mut f = vec![0u8; 417];
            f[..4].copy_from_slice(&[0xFF, 0xFB, 0x90, 0x00]);
            v.extend(f);
        }
        v
    }
    fn tag(n: usize) -> Vec<u8> {
        let mut v = b"ID3\x03\0\0\0\0".to_vec();
        v.extend([(n >> 7) as u8, (n & 127) as u8]);
        v.extend(vec![0; n]);
        v
    }

    #[test]
    fn junk_goes_away_and_sound_stays() {
        let (t, s) = (tag(300), sound(40));
        assert!(mended(&[t.clone(), s.clone()].concat()).is_none());
        let good = [t.clone(), s.clone()].concat();
        // Нули, ложный кадр и второй тег между тегом и звуком.
        let junk = [
            vec![0; 5000],
            vec![0xFF, 0xFB, 0x90, 0],
            vec![7; 900],
            tag(50),
        ]
        .concat();
        assert_eq!(mended(&[t, junk, s.clone()].concat()).unwrap(), good);
        assert_eq!(mended(&[vec![9; 2000], s.clone()].concat()).unwrap(), s);
        assert!(mended(&vec![0; 90_000]).is_none());
    }

    #[test]
    fn frames_have_right_length() {
        assert_eq!(frame(&[0xFF, 0xFB, 0x90, 0]).unwrap().0, 417);
        assert_eq!(frame(&[0xFF, 0xFB, 0xE2, 0]).unwrap().0, 1045);
        assert!(frame(&[0xFF, 0xFF, 0x90, 0]).is_none());
    }

    /// Настоящая запись: файл с мусором, на котором lofty сдаётся, получает теги и читается.
    #[test]
    fn tags_get_written_past_junk() {
        use lofty::prelude::*;
        let dir = std::env::temp_dir().join(format!("glow-mend-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let p = dir.join("GlassTiger- Diamond Sun.mp3");
        fs::write(&p, [tag(300), vec![0; 6000], sound(60)].concat()).unwrap();
        let mut t = lofty::tag::Tag::new(lofty::tag::TagType::Id3v2);
        t.set_title("Diamond Sun".into());
        assert!(t
            .save_to_path(&p, lofty::config::WriteOptions::default())
            .is_err());
        crate::save_tag(&t, &p).unwrap();
        let r = crate::read_tagged(&p).unwrap();
        assert_eq!(r.primary_tag().unwrap().title().unwrap(), "Diamond Sun");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::write(&p, [b"\x1A\x45\xDF\xA3".to_vec(), vec![1; 9000]].concat()).unwrap();
        assert!(crate::save_tag(&t, &p).unwrap_err().contains("WebM"));
        let _ = fs::remove_dir_all(&dir);
    }
}
