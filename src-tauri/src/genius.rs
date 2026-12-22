//! Genius (1.35): обычные тексты (без времени строк) с genius.com, без ключа.
//!
//! Поиск — тот же открытый адрес, которым пользуется сам сайт; текст берётся со страницы песни.
//! Разметка сайта может поменяться: тогда источник вернёт ошибку «изменился формат», а остальные
//! источники продолжат работать.

use serde_json::Value;

const SEARCH: &str = "https://genius.com/api/search/song";

pub struct Hit {
    pub artist: String,
    pub title: String,
    url: String,
}

/// Название или имя из базы совпадает с нашим. Genius пишет русские имена как «Кино (Kino)»,
/// поэтому сравниваем и то, что в скобках.
fn same(theirs: &str, ours: &str) -> bool {
    if crate::net::same_title(theirs, ours) {
        return true;
    }
    theirs
        .split_once('(')
        .and_then(|(_, r)| r.split_once(')'))
        .map_or(false, |(inner, _)| crate::net::same_title(inner, ours))
}

/// Подходящие песни из ответа поиска: с готовым текстом, то же название и тот же исполнитель.
fn parse_hits(v: &Value, artist: &str, title: &str) -> Result<Vec<Hit>, String> {
    let sections = v
        .pointer("/response/sections")
        .and_then(Value::as_array)
        .ok_or_else(bad_format)?;
    let mut out: Vec<Hit> = Vec::new();
    for hit in sections
        .iter()
        .filter_map(|s| s["hits"].as_array())
        .flatten()
        .filter(|h| h["type"].as_str() == Some("song"))
    {
        let r = &hit["result"];
        let name = r["title"].as_str().unwrap_or("");
        let who = r["primary_artist"]["name"].as_str().unwrap_or("");
        let all = r["artist_names"].as_str().unwrap_or("");
        let url = r["url"].as_str().unwrap_or("");
        if !url.starts_with("https://genius.com/")
            || r["instrumental"].as_bool() == Some(true)
            || r["lyrics_state"].as_str().map_or(false, |s| s != "complete")
            || !same(name, title)
            || !(artist.trim().is_empty() || same(who, artist) || same(all, artist))
            || out.iter().any(|h| h.url == url)
        {
            continue;
        }
        out.push(Hit {
            artist: who.into(),
            title: name.into(),
            url: url.into(),
        });
    }
    Ok(out)
}

fn bad_format() -> String {
    format!(
        "Genius: {}",
        crate::desktop::l("изменился формат ответа", "response format changed")
    )
}

pub(crate) fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest.find(';').filter(|e| *e <= 10);
        let ch = end.and_then(|e| match &rest[1..e] {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            n => n
                .strip_prefix("#x")
                .or_else(|| n.strip_prefix("#X"))
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| n.strip_prefix('#').and_then(|d| d.parse().ok()))
                .and_then(char::from_u32),
        });
        match (ch, end) {
            (Some(c), Some(e)) => {
                out.push(c);
                rest = &rest[e + 1..];
            }
            _ => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Текст куска страницы: `<br>` — перевод строки, служебные блоки пропускаются.
/// `inside` — читать только до закрытия тега, внутри которого мы начали.
fn html_text(html: &str, inside: bool) -> String {
    const VOID: [&str; 7] = ["br", "img", "hr", "input", "meta", "link", "wbr"];
    let mut out = String::new();
    let mut depth = 1usize;
    let mut skip: Option<usize> = None; // глубина, на которой начался служебный блок
    let mut rest = html;
    while let Some(i) = rest.find('<') {
        if skip.is_none() {
            // Переводы строк в самом HTML — только оформление.
            out.push_str(&rest[..i].replace(['\n', '\r'], " "));
        }
        let Some(e) = rest[i..].find('>') else { return out };
        let tag = &rest[i + 1..i + e];
        rest = &rest[i + e + 1..];
        let name: String = tag
            .trim_start_matches('/')
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric())
            .collect::<String>()
            .to_ascii_lowercase();
        if name == "br" && skip.is_none() {
            out.push('\n');
        }
        if name.is_empty() || VOID.contains(&name.as_str()) || tag.ends_with('/') {
            continue;
        }
        if tag.starts_with('/') {
            depth = depth.saturating_sub(1);
            if skip.map_or(false, |s| depth <= s) {
                skip = None;
            }
            if inside && depth == 0 {
                return out;
            }
        } else {
            if skip.is_none()
                && (tag.contains("data-exclude-from-selection=\"true\"")
                    || tag.contains("LyricsHeader"))
            {
                skip = Some(depth);
            }
            depth += 1;
        }
    }
    if skip.is_none() {
        out.push_str(rest);
    }
    out
}

/// Строка JS в одинарных кавычках (`JSON.parse('…')`) до закрывающей кавычки.
fn js_string(s: &str) -> Option<String> {
    let mut out = String::new();
    let mut it = s.chars();
    loop {
        match it.next()? {
            '\'' => return Some(out),
            '\\' => match it.next()? {
                'n' => out.push('\n'),
                'r' => out.push('\r'),
                't' => out.push('\t'),
                'u' => {
                    // Оставляем как есть: пары \uD83C\uDFB5 соберёт разбор JSON.
                    out.push_str("\\u");
                }
                c => out.push(c),
            },
            c => out.push(c),
        }
    }
}

/// Текст песни со страницы. None — разметка незнакомая.
fn page_lyrics(page: &str) -> Option<String> {
    let mut raw = String::new();
    let mut rest = page;
    while let Some(i) = rest.find("data-lyrics-container=\"true\"") {
        rest = &rest[i..];
        let start = rest.find('>')? + 1;
        raw.push_str(&html_text(&rest[start..], true));
        raw.push('\n');
        rest = &rest[start..];
    }
    if raw.trim().is_empty() {
        let i = page.find("window.__PRELOADED_STATE__")?;
        let from = page[i..].find("JSON.parse('")? + i + "JSON.parse('".len();
        let state: Value = serde_json::from_str(&js_string(&page[from..])?).ok()?;
        raw = html_text(state.pointer("/songPage/lyricsData/body/html")?.as_str()?, false);
    }
    let text = tidy(&decode_entities(&raw));
    (!text.is_empty()).then_some(text)
}

/// Без пометок «[Припев]» и лишних пустых строк.
fn tidy(text: &str) -> String {
    let mut out: Vec<String> = Vec::new();
    for line in text.lines() {
        let l = line.split_whitespace().collect::<Vec<_>>().join(" ");
        let l = if l.starts_with('[') && l.ends_with(']') { String::new() } else { l };
        if l.is_empty() && out.last().map_or(true, |p| p.is_empty()) {
            continue;
        }
        out.push(l);
    }
    while out.last().map_or(false, |l| l.is_empty()) {
        out.pop();
    }
    out.join("\n")
}

pub fn search(artist: &str, title: &str) -> Result<Vec<Hit>, String> {
    if title.trim().is_empty() {
        return Ok(Vec::new());
    }
    let q = format!("{} {}", artist.trim(), title.trim());
    let v = crate::net::get_json(SEARCH, &[("q", q.trim()), ("per_page", "10")])?;
    parse_hits(&v, artist, title)
}

pub fn lyrics(hit: &Hit) -> Result<String, String> {
    let b = crate::net::get_bytes(&hit.url, 6 * 1024 * 1024)?;
    page_lyrics(&String::from_utf8_lossy(&b)).ok_or_else(bad_format)
}

pub fn find(artist: &str, title: &str) -> Result<Option<(String, bool)>, String> {
    match search(artist, title)?.first() {
        Some(h) => Ok(Some((lyrics(h)?, false))),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn hits() {
        let song = |t: &str, a: &str, state: &str, u: &str| json!({"type": "song", "result": {
            "title": t, "primary_artist": {"name": a}, "artist_names": a, "lyrics_state": state,
            "url": format!("https://genius.com/{u}")}});
        let v = json!({"response": {"sections": [{"type": "song", "hits": [
            song("Группа крови (Blood Type)", "Genius English Translations", "complete", "a"),
            song("Группа крови (Gruppa krovi)", "Кино (Kino)", "unreleased", "b"),
            song("Группа крови (Gruppa krovi)", "Кино (Kino)", "complete", "c"),
        ]}]}});
        let h = parse_hits(&v, "Кино", "Группа крови").unwrap();
        assert_eq!(h.len(), 1);
        assert_eq!(h[0].url, "https://genius.com/c");
        assert_eq!(parse_hits(&v, "Kino", "Группа крови").unwrap().len(), 1);
        assert!(parse_hits(&json!({}), "a", "b").is_err());
    }

    #[test]
    fn page() {
        let p = r#"<div data-lyrics-container="true" class="Lyrics__Container"><div data-exclude-from-selection="true" class="LyricsHeader"><div>12 Contributors</div>Song Lyrics</div>[Verse 1]<br/>It&#x27;s <a href="/1"><span>one &amp; two</span></a><br>Three</div><div>реклама</div><div class="x" data-lyrics-container="true">[Chorus]<br/><i>Four</i></div><p>хвост</p>"#;
        assert_eq!(page_lyrics(p).unwrap(), "It's one & two\nThree\n\nFour");
        assert!(page_lyrics("<html></html>").is_none());
    }

    #[test]
    fn page_state() {
        let p = r#"window.__PRELOADED_STATE__ = JSON.parse('{\"songPage\":{\"lyricsData\":{\"body\":{\"html\":\"<p>[Verse]<br>\\nDon\'t \\u0410<br>\\nTwo</p>\"}}}}');"#;
        assert_eq!(page_lyrics(p).unwrap(), "Don't А\nTwo");
    }
}
