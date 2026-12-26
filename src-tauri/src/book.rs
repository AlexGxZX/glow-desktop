//! Главы аудиокниг и подкастов (2.3): MP4 (.m4b, .m4a) — тем же разбором, что у видео, MP3 — кадры
//! CHAP из ID3v2.

use crate::video::{self, Chapter};
use std::io::Read;
use std::path::Path;

#[tauri::command]
pub async fn book_chapters(path: String) -> Vec<Chapter> {
    tauri::async_runtime::spawn_blocking(move || chapters(Path::new(&path)))
        .await
        .unwrap_or_default()
}

pub fn chapters(path: &Path) -> Vec<Chapter> {
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let mut v = match ext.as_str() {
        "mp3" => id3(path).unwrap_or_default(),
        "m4b" | "m4a" | "mp4" | "mka" => video::info(path).map(|i| i.chapters).unwrap_or_default(),
        _ => Vec::new(),
    };
    v.retain(|c| c.t.is_finite() && c.t >= 0.0);
    v.sort_by(|a, b| a.t.total_cmp(&b.t));
    v
}

fn u32be(b: &[u8]) -> usize {
    b.iter().take(4).fold(0, |n, x| n << 8 | *x as usize)
}
fn synch(b: &[u8]) -> usize {
    b.iter().take(4).fold(0, |n, x| n << 7 | (*x & 0x7f) as usize)
}

/// Кадры ID3v2.3 и 2.4 подряд: имя и содержимое.
fn frames(b: &[u8], v4: bool) -> Vec<(&[u8], &[u8])> {
    let mut out = Vec::new();
    let mut at = 0;
    while at + 10 <= b.len() && b[at] != 0 {
        let n = if v4 { synch(&b[at + 4..]) } else { u32be(&b[at + 4..]) };
        let Some(body) = b.get(at + 10..at + 10 + n) else { break };
        out.push((&b[at..at + 4], body));
        at += 10 + n;
    }
    out
}

fn text(b: &[u8]) -> String {
    let Some((enc, s)) = b.split_first() else {
        return String::new();
    };
    let wide = |le: bool, s: &[u8]| -> String {
        let u: Vec<u16> = s
            .chunks_exact(2)
            .map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) })
            .collect();
        String::from_utf16_lossy(&u)
    };
    let t = match enc {
        1 if s.starts_with(&[0xff, 0xfe]) => wide(true, &s[2..]),
        1 if s.starts_with(&[0xfe, 0xff]) => wide(false, &s[2..]),
        1 => wide(true, s),
        2 => wide(false, s),
        3 => String::from_utf8_lossy(s).into_owned(),
        _ => s.iter().map(|c| *c as char).collect(),
    };
    t.trim_matches('\0').trim().to_string()
}

fn id3(path: &Path) -> std::io::Result<Vec<Chapter>> {
    let mut f = std::fs::File::open(path)?;
    let mut h = [0u8; 10];
    f.read_exact(&mut h)?;
    // Тег больше 64 МБ — испорченный размер. «Рассинхронизация» целиком (0x80) встречается только у старых тегов без глав.
    let n = synch(&h[6..]);
    if &h[..3] != b"ID3" || !(3..=4).contains(&h[3]) || h[5] & 0x80 != 0 || n > 64 << 20 {
        return Ok(Vec::new());
    }
    let mut b = vec![0u8; n];
    f.read_exact(&mut b)?;
    let v4 = h[3] == 4;
    let skip = if h[5] & 0x40 == 0 {
        0
    } else if v4 {
        synch(&b)
    } else {
        u32be(&b) + 4
    };
    let mut out = Vec::new();
    for (id, body) in frames(b.get(skip..).unwrap_or(&[]), v4) {
        if id != b"CHAP" {
            continue;
        }
        // Имя кадра до нуля, начало и конец в миллисекундах, два смещения, вложенные кадры.
        let Some(z) = body.iter().position(|c| *c == 0) else { continue };
        let Some(rest) = body.get(z + 1..).filter(|r| r.len() >= 16) else { continue };
        let title = frames(&rest[16..], v4)
            .into_iter()
            .find(|(id, _)| id == b"TIT2")
            .map(|(_, t)| text(t))
            .unwrap_or_default();
        out.push(Chapter {
            t: u32be(rest) as f64 / 1000.0,
            title,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mp3_chapters() {
        let frame = |id: &[u8], body: &[u8]| {
            let mut v = id.to_vec();
            v.extend((body.len() as u32).to_be_bytes());
            v.extend([0, 0]);
            v.extend(body);
            v
        };
        let chap = |id: &str, ms: u32, title: &str| {
            let mut b = id.as_bytes().to_vec();
            b.push(0);
            b.extend(ms.to_be_bytes());
            b.extend((ms + 1000).to_be_bytes());
            b.extend([0xff; 8]);
            let mut t = vec![1, 0xff, 0xfe];
            t.extend(title.encode_utf16().flat_map(|c| c.to_le_bytes()));
            b.extend(frame(b"TIT2", &t));
            frame(b"CHAP", &b)
        };
        let mut body = frame(b"TIT2", b"\x00Book");
        body.extend(chap("c2", 65_500, "Глава вторая"));
        body.extend(chap("c1", 0, "Начало"));
        body.extend([0; 64]);
        let mut f = b"ID3\x03\x00\x00".to_vec();
        f.extend([0, 0, (body.len() >> 7) as u8, (body.len() & 0x7f) as u8]);
        f.extend(body);
        let p = std::env::temp_dir().join(format!("glow-chap-{}.mp3", std::process::id()));
        std::fs::write(&p, f).unwrap();
        let v = serde_json::to_value(chapters(&p)).unwrap();
        let _ = std::fs::remove_file(&p);
        assert_eq!(
            v,
            serde_json::json!([{ "t": 0.0, "title": "Начало" }, { "t": 65.5, "title": "Глава вторая" }])
        );
    }
}
