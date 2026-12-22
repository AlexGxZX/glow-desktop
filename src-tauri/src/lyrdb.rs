//! Ещё две базы синхронных текстов (1.35.1), обе без ключа и входа.
//!
//! KuGou — большой китайский каталог, в нём много русских и узбекских песен, которых нет в LRCLIB.
//! BiniLyrics — открытый поиск по текстам в формате TTML, часть из них с метками на каждом слове.
//! Формат ответов может поменяться: тогда источник вернёт ошибку, а остальные продолжат работать.

use crate::net::{get_bytes, get_json, same_title};
use base64::Engine;
use serde_json::Value;

/// Песня из базы с готовым текстом (LRC или обычный).
pub struct Hit {
    pub artist: String,
    pub title: String,
    pub duration: f64,
    pub synced: bool,
    pub text: String,
}

/// Насколько может отличаться длина песни, чтобы метки времени ещё подходили.
const SAME_LEN: f64 = 4.0;

fn has_latin(s: &str) -> bool {
    s.chars().any(|c| c.is_ascii_alphabetic())
}

/// Та же песня: название, исполнитель и длина. Имена в базах бывают латиницей («Zemfira»);
/// тогда сравнить их нельзя, и длина должна совпасть точнее.
fn matches(
    (who, name, len): (&str, &str, f64),
    (artist, title, duration): (&str, &str, f64),
    limit: f64,
) -> bool {
    if !same_title(name, title) || !crate::mxm::same_artist(who, artist) {
        return false;
    }
    let known = duration > 0.0 && len > 0.0;
    if !artist.trim().is_empty() && has_latin(who) != has_latin(artist) {
        return known && (len - duration).abs() <= 2.0;
    }
    !known || (len - duration).abs() <= limit
}

// =============== KuGou ===============

/// Убирает заголовок, строку «Исполнитель - Песня» и авторов, которых KuGou пишет в начало текста.
fn kugou_clean(raw: &str, artist: &str, title: &str) -> Option<String> {
    const CREDITS: [&str; 18] = [
        "作词", "作詞", "作曲", "编曲", "編曲", "制作", "混音", "母带", "和声", "监制", "词：", "曲：",
        "lyrics by", "composed by", "written by", "produced by", "arranged by", "music by",
    ];
    let mut out: Vec<String> = Vec::new();
    let mut texts = 0;
    for line in raw.trim_start_matches('\u{feff}').lines() {
        let line = line.trim();
        if !line.starts_with('[') || !line[1..].starts_with(|c: char| c.is_ascii_digit()) {
            // Из заголовка нужен только сдвиг времени.
            if line.starts_with("[offset:") && line != "[offset:0]" {
                out.push(line.into());
            }
            continue;
        }
        let body = line.rsplit(']').next().unwrap_or("").trim().to_lowercase();
        if CREDITS.iter().any(|c| body.starts_with(c)) {
            continue;
        }
        if texts == 0
            && body.contains(" - ")
            && body.contains(&title.trim().to_lowercase())
            && (artist.trim().is_empty() || body.contains(&artist.trim().to_lowercase()))
        {
            continue;
        }
        // «Это инструментал, наслаждайтесь».
        if body.contains("纯音乐") {
            return None;
        }
        if !body.is_empty() {
            texts += 1;
        }
        out.push(crate::genius::decode_entities(line));
    }
    (texts >= 3).then(|| out.join("\n"))
}

fn kugou_text(c: &Value, artist: &str, title: &str) -> Result<Option<String>, String> {
    // id приходит то строкой, то числом.
    let id = match &c["id"] {
        Value::String(s) => s.clone(),
        v => v.to_string(),
    };
    let Some(key) = c["accesskey"].as_str() else {
        return Ok(None);
    };
    let v = get_json(
        "https://lyrics.kugou.com/download",
        &[
            ("ver", "1"),
            ("client", "pc"),
            ("fmt", "lrc"),
            ("charset", "utf8"),
            ("id", &id),
            ("accesskey", key),
        ],
    )?;
    let raw = base64::engine::general_purpose::STANDARD
        .decode(v["content"].as_str().unwrap_or("").trim())
        .map_err(|_| bad_format())?;
    Ok(kugou_clean(&String::from_utf8_lossy(&raw), artist, title))
}

fn kugou_search(query: &[(&str, &str)]) -> Result<Vec<Value>, String> {
    let mut q = vec![("ver", "1"), ("man", "yes"), ("client", "pc")];
    q.extend_from_slice(query);
    let v = get_json("https://lyrics.kugou.com/search", &q)?;
    Ok(v["candidates"].as_array().cloned().unwrap_or_default())
}

pub fn kugou(artist: &str, title: &str, duration: f64, max: usize) -> Result<Vec<Hit>, String> {
    let want = (artist, title, duration);
    let mut out: Vec<Hit> = Vec::new();
    let hit = |who: &str, name: &str, len: f64, text: String| Hit {
        artist: who.into(),
        title: name.into(),
        duration: len,
        synced: true,
        text,
    };
    // Сразу по базе текстов.
    let word = format!("{} - {}", artist.trim(), title.trim());
    let ms = format!("{}", (duration.max(0.0) * 1000.0) as u64);
    let mut query = vec![("keyword", word.trim_matches([' ', '-']))];
    if duration > 0.0 {
        query.push(("duration", &ms));
    }
    let mut asked = 0;
    for c in kugou_search(&query)? {
        let (who, name) = (c["singer"].as_str().unwrap_or(""), c["song"].as_str().unwrap_or(""));
        let len = c["duration"].as_f64().unwrap_or(0.0) / 1000.0;
        if asked <= max && matches((who, name, len), want, SAME_LEN) {
            asked += 1;
            if let Some(text) = kugou_text(&c, artist, title)? {
                if !out.iter().any(|h| h.text == text) {
                    out.push(hit(who, name, len, text));
                }
            }
            if out.len() >= max {
                return Ok(out);
            }
        }
    }
    // Потом по каталогу песен: у найденной песни текст ищется по её отпечатку.
    // Длинный запрос кириллицей KuGou часто не понимает, поэтому второй раз — только исполнитель.
    let both = format!("{} {}", artist.trim(), title.trim());
    let mut asked = 0;
    for (word, size) in [(both.trim(), "10"), (artist.trim(), "50")] {
        if word.is_empty() || !out.is_empty() {
            continue;
        }
        let v = get_json(
            "https://mobileservice.kugou.com/api/v3/search/song",
            &[
                ("version", "9108"),
                ("plat", "0"),
                ("pagesize", size),
                ("showtype", "0"),
                ("keyword", word),
            ],
        )?;
        for s in v.pointer("/data/info").and_then(Value::as_array).into_iter().flatten() {
            let (who, name) =
                (s["singername"].as_str().unwrap_or(""), s["songname"].as_str().unwrap_or(""));
            let len = s["duration"].as_f64().unwrap_or(0.0);
            let hash = s["hash"].as_str().unwrap_or("");
            if hash.is_empty() || asked > max || !matches((who, name, len), want, SAME_LEN) {
                continue;
            }
            asked += 1;
            if let Some(c) = kugou_search(&[("hash", hash)])?.first() {
                let text = kugou_text(c, artist, title)?;
                if let Some(text) = text.filter(|t| !out.iter().any(|h| h.text == *t)) {
                    out.push(hit(who, name, len, text));
                }
                if out.len() >= max {
                    return Ok(out);
                }
            }
        }
    }
    Ok(out)
}

// =============== BiniLyrics ===============

pub fn bini(artist: &str, title: &str, duration: f64, max: usize) -> Result<Vec<Hit>, String> {
    if artist.trim().is_empty() || title.trim().is_empty() {
        return Ok(Vec::new());
    }
    let v = get_json(
        "https://lyrics-api.binimum.org/",
        &[("track", title.trim()), ("artist", artist.trim())],
    )?;
    let mut found = bini_pick(&v, artist, title, duration);
    found.truncate(max);
    let mut out = Vec::new();
    for (mut hit, url) in found {
        let xml = String::from_utf8(get_bytes(&url, 2 * 1024 * 1024)?).map_err(|_| bad_format())?;
        let (text, synced) = ttml_to_lrc(&xml).ok_or_else(bad_format)?;
        // У песни другой длины время строк не подходит.
        let far = duration > 0.0 && hit.duration > 0.0 && (hit.duration - duration).abs() > SAME_LEN;
        hit.synced = synced && !far;
        hit.text = if synced && far { crate::net::strip_times(&text) } else { text };
        if !hit.text.trim().is_empty() {
            out.push(hit);
        }
    }
    Ok(out)
}

/// Подходящие песни: сначала с временем строк, ближе по длине и с метками на словах.
fn bini_pick(v: &Value, artist: &str, title: &str, duration: f64) -> Vec<(Hit, String)> {
    let mut list: Vec<(u32, Hit, String)> = Vec::new();
    for r in v["results"].as_array().into_iter().flatten() {
        let s = |k: &str| r[k].as_str().unwrap_or("").to_string();
        let (who, name, url, kind) =
            (s("artist_name"), s("track_name"), s("lyricsUrl"), s("timing_type"));
        let len = r["duration"].as_f64().unwrap_or(0.0);
        let synced = kind != "none";
        // Адрес приходит из ответа, поэтому ходим только на известный сервер.
        if !url.starts_with("https://lrc.red/")
            || !matches((&who, &name, len), (artist, title, duration), 60.0)
        {
            continue;
        }
        let diff = if duration > 0.0 && len > 0.0 { (len - duration).abs() } else { 0.0 };
        let rank = if !synced || diff > SAME_LEN { 1000 } else { 0 }
            + diff.round() as u32 * 2
            + (kind != "word") as u32 * 3;
        let hit = Hit { artist: who, title: name, duration: len, synced, text: String::new() };
        list.push((rank, hit, url));
    }
    list.sort_by_key(|x| x.0);
    list.into_iter().map(|(_, h, u)| (h, u)).collect()
}

/// «17.407», «1:16.304», «1:02:03.4», «5s» → секунды.
fn ttml_time(s: &str) -> Option<f64> {
    s.trim_end_matches('s').split(':').try_fold(0.0, |acc, p| Some(acc * 60.0 + p.parse::<f64>().ok()?))
}

fn attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let (_, r) = tag.split_once(&format!(" {name}=\""))?;
    r.split('"').next()
}

fn stamp(t: f64) -> String {
    let c = (t.max(0.0) * 100.0).round() as u64;
    format!("{:02}:{:02}.{:02}", c / 6000, c / 100 % 60, c % 100)
}

/// TTML → LRC: [время] строка, у текстов по словам ещё и <время>слово. Без времени — обычный текст.
pub fn ttml_to_lrc(xml: &str) -> Option<(String, bool)> {
    let body = &xml[xml.find("<body")?..];
    let mut out: Vec<String> = Vec::new();
    let mut synced = false;
    let mut line: Option<(Option<f64>, String)> = None;
    // Открытые <span>: время начала (пока не записано) и «пропустить» для переводов и транслита.
    let mut spans: Vec<(Option<f64>, bool)> = Vec::new();
    let mut rest = body;
    while let Some(i) = rest.find('<') {
        let text = &rest[..i];
        if let Some((_, l)) = line.as_mut() {
            if !text.is_empty() && !spans.iter().any(|s| s.1) {
                if let Some(t) = spans.last_mut().and_then(|s| s.0.take()) {
                    l.push_str(&format!("<{}>", stamp(t)));
                }
                // «<» и «>» в самом тексте сломали бы метки слов.
                l.push_str(&crate::genius::decode_entities(text).replace(['<', '>', '\n'], " "));
            }
        }
        let end = i + rest[i..].find('>')?;
        let tag = &rest[i + 1..end];
        rest = &rest[end + 1..];
        let closed = tag.ends_with('/');
        match tag.split([' ', '/', '\n']).next().unwrap_or("") {
            "p" if !closed => {
                line = Some((attr(tag, "begin").and_then(ttml_time), String::new()));
                spans.clear();
            }
            "span" if !closed => {
                let skip = attr(tag, "ttm:role").map_or(false, |r| r != "x-bg");
                spans.push((attr(tag, "begin").and_then(ttml_time), skip));
            }
            "" => match tag {
                "/span" => {
                    spans.pop();
                }
                "/p" => {
                    if let Some((t, l)) = line.take() {
                        let l = l.trim();
                        match t {
                            _ if l.is_empty() => {}
                            Some(t) => {
                                synced = true;
                                out.push(format!("[{}]{l}", stamp(t)));
                            }
                            None => out.push(l.into()),
                        }
                    }
                }
                // Пустая строка между куплетами обычного текста.
                "/div" if !synced && !out.is_empty() => out.push(String::new()),
                _ => {}
            },
            _ => {}
        }
    }
    let text = out.join("\n").trim().to_string();
    (!text.is_empty()).then_some((text, synced))
}

fn bad_format() -> String {
    crate::desktop::l("изменился формат ответа", "the response format changed").into()
}

/// Лучший вариант для автоматического поиска.
pub fn best(r: Result<Vec<Hit>, String>) -> Result<Option<(String, bool)>, String> {
    Ok(r?.into_iter().next().map(|h| (h.text, h.synced)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn ttml_words() {
        let x = r#"<tt><head><metadata><p>нет</p></metadata></head><body dur="4:42.621"><div begin="17.407"><p begin="17.407" end="20.9"><span begin="17.407" end="17.8">Здесь</span> <span begin="17.890">я</span><span ttm:role="x-translation">here</span></p><p begin="1:16.304"><span begin="1:16.304">Rock</span><span begin="1:16.5">&amp;roll</span> <span ttm:role="x-bg"><span begin="1:17">(эй)</span></span></p></div></body></tt>"#;
        let (t, s) = ttml_to_lrc(x).unwrap();
        assert!(s);
        assert_eq!(
            t,
            "[00:17.41]<00:17.41>Здесь <00:17.89>я\n[01:16.30]<01:16.30>Rock<01:16.50>&roll <01:17.00>(эй)"
        );
    }

    #[test]
    fn ttml_lines_and_plain() {
        let (t, s) = ttml_to_lrc(r#"<tt><body><div><p begin="16.87">Раз, два</p></div></body></tt>"#).unwrap();
        assert_eq!((t.as_str(), s), ("[00:16.87]Раз, два", true));
        let (t, s) = ttml_to_lrc("<tt><body><div><p>а</p><p>б</p></div><div><p>в</p></div></body></tt>").unwrap();
        assert_eq!((t.as_str(), s), ("а\nб\n\nв", false));
        assert!(ttml_to_lrc("<html>Error</html>").is_none());
    }

    #[test]
    fn kugou_header() {
        let raw = "\u{feff}[id:$00000000]\r\n[ti:Комета]\r\n[offset:0]\r\n[00:00.00]Jony - Комета\r\n[00:03.10]作曲 : X\r\n[00:04.00]Lyrics by：X\r\n[00:13.06]Все без тебя не так\r\n[00:16.33]Don&apos;t\r\n[00:20.00]три\r\n";
        assert_eq!(
            kugou_clean(raw, "JONY", "Комета").unwrap(),
            "[00:13.06]Все без тебя не так\n[00:16.33]Don't\n[00:20.00]три"
        );
        assert!(kugou_clean("[00:00.00]纯音乐，请欣赏", "a", "b").is_none());
    }

    #[test]
    fn picks_same_song() {
        let r = |who: &str, name: &str, d: f64, kind: &str, url: &str| {
            json!({"artist_name": who, "track_name": name, "duration": d, "timing_type": kind, "lyricsUrl": url})
        };
        let v = json!({"results": [
            r("CAGMO", "Лесник", 202.0, "line", "https://lrc.red/s/1.ttml"),
            r("Король и Шут", "Лесник", 190.0, "line", "https://lrc.red/s/2.ttml"),
            r("Король и Шут", "Лесник", 191.0, "word", "https://lrc.red/s/3.ttml"),
            r("Король и Шут", "Лесник", 190.0, "word", "https://evil.example/4.ttml"),
        ]});
        let got = bini_pick(&v, "Король и Шут", "Лесник", 190.0);
        let urls: Vec<&str> = got.iter().map(|x| x.1.as_str()).collect();
        assert_eq!(urls, ["https://lrc.red/s/3.ttml", "https://lrc.red/s/2.ttml"]);
        // Имя латиницей — только при точном совпадении длины.
        assert!(matches(("Zemfira", "Искала", 214.0), ("Земфира", "Искала", 215.0), 4.0));
        assert!(!matches(("Zemfira", "Искала", 214.0), ("Земфира", "Искала", 0.0), 4.0));
        assert!(!matches(("Zemfira", "Искала", 214.0), ("Земфира", "Искала", 218.0), 4.0));
    }

    /// Живая проверка: cargo test --lib live_lyrics -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_lyrics() {
        for (a, t, d) in [
            ("Скриптонит", "Положение", 283.0),
            ("Лампабикт", "Клещ", 254.0),
            ("Электрофорез", "Мёртв внутри", 218.0),
            ("Shahzoda", "Layli va Majnun", 211.0),
            ("Земфира", "Искала", 214.0),
            ("Нет такого", "Совсем нет такой песни", 100.0),
        ] {
            for (n, r) in [("KuGou", kugou(a, t, d, 1)), ("Bini", bini(a, t, d, 1))] {
                match r {
                    Ok(v) => match v.first() {
                        Some(h) => println!(
                            "{n} {a} — {t}: {} — {} {} synced={} lines={}\n    {}",
                            h.artist, h.title, h.duration, h.synced, h.text.lines().count(),
                            h.text.lines().take(3).collect::<Vec<_>>().join("\n    ")
                        ),
                        None => println!("{n} {a} — {t}: нет"),
                    },
                    Err(e) => println!("{n} {a} — {t}: ошибка {e}"),
                }
            }
        }
    }
}
