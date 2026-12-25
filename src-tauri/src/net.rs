//! Онлайн-функции Glow. Всё здесь необязательное: без интернета команды просто
//! возвращают ошибку или пустой результат, а плеер работает как обычно.
//!
//! - тексты песен из LRCLIB (с кэшем на диске — второй раз в сеть не ходим);
//! - поиск обложек (iTunes Search + MusicBrainz / Cover Art Archive);
//! - скробблинг в Last.fm и ListenBrainz;
//! - статус «Слушает…» в Discord (локальный IPC, интернет не нужен);
//! - чтение отдельных файлов для перетаскивания в окно и удаление в корзину.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::AppHandle;

use crate::{cover_dir, data_dir, hash_bytes, is_audio, now_secs, read_track, Track};

const UA: &str = concat!(
    "Glow/",
    env!("CARGO_PKG_VERSION"),
    " ( https://github.com/AlexGxZX/glow-desktop )"
);

// Ключи Last.fm подставляются при сборке на GitHub из секретов репозитория
// (GLOW_LASTFM_KEY, GLOW_LASTFM_SECRET), чтобы не лежать в открытом коде.
// Для своей сборки их можно задать переменными окружения перед `npm run build`.
const LASTFM_KEY: Option<&str> = option_env!("GLOW_LASTFM_KEY");
const LASTFM_SECRET: Option<&str> = option_env!("GLOW_LASTFM_SECRET");
const DISCORD_APP_ID: &str = "1573998800916324383";

pub(crate) fn agent() -> ureq::Agent {
    // 1.34: через «Прокси для онлайн-функций», если он задан.
    static AGENT: crate::proxy::Cached = crate::proxy::Cached::new();
    AGENT.get(|b| {
        b.timeout_connect(Duration::from_secs(8))
            .timeout(Duration::from_secs(20))
            .user_agent(UA)
            .build()
    })
}

pub(crate) fn get_json(url: &str, query: &[(&str, &str)]) -> Result<Value, String> {
    let mut req = agent().get(url);
    for (k, v) in query {
        req = req.query(k, v);
    }
    match req.call() {
        Ok(r) => r.into_json::<Value>().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(404, _)) => Ok(Value::Null),
        Err(e) => Err(e.to_string()),
    }
}

pub(crate) fn get_bytes(url: &str, limit: u64) -> Result<Vec<u8>, String> {
    let r = agent().get(url).call().map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    r.into_reader()
        .take(limit)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    Ok(buf)
}

/// Каталог тем и схем (1.35): свежий список из репозитория Glow. Без сети остаётся встроенный.
#[tauri::command]
pub async fn catalog_fetch() -> Result<String, String> {
    const URL: &str =
        "https://raw.githubusercontent.com/AlexGxZX/glow-desktop/main/src/data/catalog.json";
    blocking(|| get_bytes(URL, 2 * 1024 * 1024))
        .await?
        .and_then(|b| String::from_utf8(b).map_err(|e| e.to_string()))
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())
}

// =============== Перевод текстов песен (1.34): Google, запасной — MyMemory ===============

#[derive(Serialize, Deserialize, Clone)]
pub struct Translation {
    /// Перевод по строкам (пустая строка — переводить нечего).
    lines: Vec<String>,
    /// Язык оригинала (как его определил сервис), например «en».
    from: String,
    /// Кто перевёл: Google или MyMemory.
    source: String,
}

/// Язык по буквам: для MyMemory (он сам язык не определяет).
fn guess_lang(text: &str) -> &'static str {
    let mut counts = [0usize; 6]; // кириллица, латиница, хангыль, кана, ханьцзы, прочее
    for c in text.chars() {
        let i = match c as u32 {
            0x0400..=0x04FF => 0,
            0x41..=0x5A | 0x61..=0x7A | 0xC0..=0x24F => 1,
            0xAC00..=0xD7AF | 0x1100..=0x11FF => 2,
            0x3040..=0x30FF => 3,
            0x4E00..=0x9FFF => 4,
            _ => 5,
        };
        counts[i] += 1;
    }
    if counts[3] > 0 {
        return "ja";
    }
    let best = (0..5).max_by_key(|i| counts[*i]).unwrap_or(1);
    ["ru", "en", "ko", "ja", "zh-CN"][best]
}

/// Строки кусками не длиннее `max` байт (запросы идут в адресе).
fn chunks_of(lines: &[String], max: usize) -> Vec<Vec<usize>> {
    let mut out: Vec<Vec<usize>> = Vec::new();
    let mut cur: Vec<usize> = Vec::new();
    let mut len = 0;
    for (i, l) in lines.iter().enumerate() {
        if l.trim().is_empty() {
            continue;
        }
        if !cur.is_empty() && len + l.len() + 1 > max {
            out.push(std::mem::take(&mut cur));
            len = 0;
        }
        len += l.len() + 1;
        cur.push(i);
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

fn google_chunk(text: &str, to: &str) -> Result<(Vec<String>, String), String> {
    let v = get_json(
        "https://translate.googleapis.com/translate_a/single",
        &[
            ("client", "gtx"),
            ("sl", "auto"),
            ("tl", to),
            ("dt", "t"),
            ("q", text),
        ],
    )?;
    let mut out = String::new();
    for seg in v[0].as_array().ok_or("Google: пустой ответ")? {
        out.push_str(seg[0].as_str().unwrap_or(""));
    }
    let from = v[2].as_str().unwrap_or("").to_string();
    Ok((
        out.split('\n').map(|x| x.trim().to_string()).collect(),
        from,
    ))
}

fn mymemory_chunk(text: &str, from: &str, to: &str) -> Result<Vec<String>, String> {
    let pair = format!("{from}|{to}");
    let v = get_json(
        "https://api.mymemory.translated.net/get",
        &[("q", text), ("langpair", pair.as_str())],
    )?;
    if v["responseStatus"].as_u64().unwrap_or(200) != 200 {
        return Err(format!(
            "MyMemory: {}",
            v["responseDetails"].as_str().unwrap_or("ошибка")
        ));
    }
    let t = v["responseData"]["translatedText"]
        .as_str()
        .ok_or("MyMemory: пустой ответ")?;
    Ok(t.split('\n').map(|x| x.trim().to_string()).collect())
}

fn translate_with(lines: &[String], to: &str, google: bool) -> Result<Translation, String> {
    let mut res = vec![String::new(); lines.len()];
    let from_guess = guess_lang(&lines.join(" "));
    let mut from = String::new();
    // MyMemory берёт не больше 500 байт за раз.
    for idx in chunks_of(lines, if google { 1800 } else { 450 }) {
        let text = idx
            .iter()
            .map(|i| lines[*i].trim())
            .collect::<Vec<_>>()
            .join("\n");
        let got = if google {
            let (g, f) = google_chunk(&text, to)?;
            if from.is_empty() {
                from = f;
            }
            g
        } else {
            if from_guess == to {
                return Ok(Translation {
                    lines: res,
                    from: to.into(),
                    source: "MyMemory".into(),
                });
            }
            from = from_guess.to_string();
            mymemory_chunk(&text, from_guess, to)?
        };
        // Сервис мог склеить или разбить строки: тогда раскладываем, сколько совпало.
        for (k, i) in idx.iter().enumerate() {
            res[*i] = got.get(k).cloned().unwrap_or_default();
        }
    }
    Ok(Translation {
        lines: res,
        from,
        source: if google { "Google" } else { "MyMemory" }.into(),
    })
}

/// Перевод строк текста на язык `to` («ru», «en»…). Переведённое хранится у себя:
/// второй раз в сеть не ходим.
#[tauri::command]
pub async fn lyrics_translate(
    app: AppHandle,
    lines: Vec<String>,
    to: String,
) -> Result<Translation, String> {
    if !to.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') || to.is_empty() {
        return Err("Неверный язык".into());
    }
    let dir = data_dir(&app).join("translations");
    let key = format!("{to}\n{}", lines.join("\n"));
    let file = dir.join(format!("{}.json", hash_bytes(key.as_bytes())));
    if let Some(t) = fs::read(&file)
        .ok()
        .and_then(|b| serde_json::from_slice::<Translation>(&b).ok())
    {
        return Ok(t);
    }
    let t = blocking(move || {
        translate_with(&lines, &to, true).or_else(|e| {
            translate_with(&lines, &to, false).map_err(|e2| format!("Перевод не удался: {e}; {e2}"))
        })
    })
    .await??;
    let _ = fs::create_dir_all(&dir);
    if let Ok(b) = serde_json::to_vec(&t) {
        let _ = fs::write(&file, b);
    }
    Ok(t)
}

// =============== Тексты: LRCLIB, BiniLyrics, KuGou, NetEase, Genius, lyrics.ovh ===============

#[derive(Serialize)]
pub struct OnlineLyrics {
    text: String,
    synced: bool,
    cached: bool,
    /// Откуда текст: LRCLIB, BiniLyrics, KuGou, NetEase, Genius, lyrics.ovh.
    source: String,
    /// Текст не нашёлся: что ответил каждый источник (1.35).
    tried: Vec<Tried>,
}

/// Ответ источника при неудачном поиске. Пустая причина — «нет такого текста», иначе сбой.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Tried {
    source: String,
    error: String,
}

impl OnlineLyrics {
    fn missed(tried: Vec<Tried>, cached: bool) -> Self {
        OnlineLyrics {
            text: String::new(),
            synced: false,
            cached,
            source: String::new(),
            tried,
        }
    }
}

/// Сколько верить отметке «не найдено»: неделю, а если какой-то источник не ответил — час.
/// lyrics.ovh не считаем: он часто лежит, и остальные источники его перекрывают.
fn miss_ttl(tried: &[Tried]) -> u64 {
    if tried
        .iter()
        .any(|t| !t.error.is_empty() && t.source != "lyrics.ovh" && t.error != no_plus()) {
        3600
    } else {
        7 * 86400
    }
}

/// Заглушка вместо текста: «Подключите подписку на Плюс, чтобы видеть тексты песен» и похожие.
/// Настоящая песня не бывает такой короткой и сразу с подпиской, Плюсом и «текстом».
pub(crate) fn is_stub(text: &str) -> bool {
    let t = strip_times(text).to_lowercase();
    let has = |w: &[&str]| w.iter().any(|x| t.contains(x));
    t.chars().count() < 300
        && has(&["подписк", "подпиш", "subscri"])
        && has(&["плюс", "plus", "premium", "премиум"])
        && has(&["текст", "lyrics"])
}

/// Отметка «не найдено»: версия поиска и ответы источников. Отметки старых версий не считаются.
fn parse_miss(b: &[u8]) -> Option<Vec<Tried>> {
    serde_json::from_slice(b.strip_prefix(MISS_VER)?).ok()
}

/// Ответ Яндекса, когда у аккаунта нет подписки. Это не сбой: спрашивать каждый час незачем.
pub(crate) fn no_plus() -> &'static str {
    crate::desktop::l("тексты только с подпиской Плюс", "lyrics need a Plus subscription")
}

/// Короткая причина сбоя вместо длинной ошибки с адресом запроса.
fn short_error(e: &str) -> String {
    use crate::desktop::l;
    if let Some(rest) = e.split("status code ").nth(1) {
        let code: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        return format!("{} {code}", l("ошибка сервера", "server error"));
    }
    if e == no_plus() {
        return e.to_string();
    }
    if let Some(m) = e.strip_prefix("Musixmatch: ").or_else(|| e.strip_prefix("Genius: ")) {
        return m.to_string();
    }
    let low = e.to_lowercase();
    if low.contains("timed out") || low.contains("timeout") {
        return l("не отвечает", "not responding").into();
    }
    if low.contains("http") || low.contains("dns") || low.contains("connect") {
        return l("нет связи", "no connection").into();
    }
    e.chars().take(80).collect()
}

/// Текст без меток времени: для версии песни другой длины синхронизация не подходит.
pub(crate) fn strip_times(text: &str) -> String {
    text.lines()
        .map(|line| {
            let mut out = String::new();
            let mut close = None;
            for c in line.chars() {
                match (close, c) {
                    (None, '[') => close = Some(']'),
                    (None, '<') => close = Some('>'),
                    (Some(x), c) if c == x => close = None,
                    (Some(_), _) => {}
                    (None, c) => out.push(c),
                }
            }
            out.trim().to_string()
        })
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

fn lyrics_cache(app: &AppHandle, path: &str) -> PathBuf {
    let dir = data_dir(app).join("lyrics");
    let _ = fs::create_dir_all(&dir);
    dir.join(format!("{}.lrc", hash_bytes(path.as_bytes())))
}

/// Где лежит скачанный раньше текст песни.
pub(crate) fn lyrics_saved(app: &AppHandle, path: &str) -> PathBuf {
    lyrics_cache(app, path)
}

/// Файл песни переехал — скачанный текст едет за ним.
pub(crate) fn lyrics_moved(app: &AppHandle, from: &str, to: &str) {
    let (a, b) = (lyrics_cache(app, from), lyrics_cache(app, to));
    for e in ["lrc", "src", "none"] {
        let _ = fs::rename(a.with_extension(e), b.with_extension(e));
    }
}

/// Текст для трека: из кэша, иначе из открытых источников по очереди (`sources`). «Не найдено» тоже запоминаем на неделю,
/// чтобы не спрашивать сервер при каждом запуске трека.
#[tauri::command]
pub async fn online_lyrics(
    app: AppHandle,
    path: String,
    artist: String,
    title: String,
    album: String,
    duration: f64,
    force: bool,
    sources: Option<Vec<String>>,
) -> Result<Option<OnlineLyrics>, String> {
    let cache = lyrics_cache(&app, &path);
    let miss = cache.with_extension("none");
    let src_file = cache.with_extension("src");
    if !force {
        // Заглушка, которую сохранили версии до 1.36: стираем и ищем текст заново.
        let saved = fs::read_to_string(&cache).ok();
        if saved.as_deref().map_or(false, is_stub) {
            let _ = fs::remove_file(&cache);
            let _ = fs::remove_file(&src_file);
        } else if let Some(text) = saved {
            let synced = text.contains("[0") || text.contains("[1");
            let source = fs::read_to_string(&src_file).unwrap_or_else(|_| "LRCLIB".into());
            return Ok(Some(OnlineLyrics {
                text,
                synced,
                cached: true,
                source,
                tried: Vec::new(),
            }));
        }
        let old = fs::read(&miss).ok().and_then(|b| parse_miss(&b));
        if let (Some(tried), Ok(m)) = (old, fs::metadata(&miss)) {
            let fresh = m
                .modified()
                .ok()
                .and_then(|t| t.elapsed().ok())
                .map_or(false, |e| e.as_secs() < miss_ttl(&tried));
            if fresh {
                return Ok(Some(OnlineLyrics::missed(tried, true)));
            }
        }
    }
    let sources = sources.unwrap_or_else(|| vec!["lrclib".into()]);
    let ym = crate::yandex::track_id(&path).map(String::from);
    let found =
        blocking(move || find_lyrics(&sources, &artist, &title, &album, duration, ym.as_deref()))
            .await?;
    match found {
        Ok((text, synced, source)) => {
            let _ = fs::write(&cache, &text);
            let _ = fs::write(&src_file, &source);
            let _ = fs::remove_file(&miss);
            Ok(Some(OnlineLyrics {
                text,
                synced,
                cached: false,
                source,
                tried: Vec::new(),
            }))
        }
        Err(tried) => {
            let mut mark = MISS_VER.to_vec();
            mark.extend(serde_json::to_vec(&tried).unwrap_or_default());
            let _ = fs::write(&miss, mark);
            Ok(Some(OnlineLyrics::missed(tried, false)))
        }
    }
}

fn pick_lyrics(v: &Value) -> Option<(String, bool)> {
    if v.get("instrumental").and_then(Value::as_bool) == Some(true) {
        return Some((
            format!(
                "[00:00.00]♪ {}",
                crate::desktop::l("Инструментал", "Instrumental")
            ),
            true,
        ));
    }
    if let Some(s) = v
        .get("syncedLyrics")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
    {
        return Some((s.to_string(), true));
    }
    v.get("plainLyrics")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(|s| (s.to_string(), false))
}

/// Лучший вариант из поиска LRCLIB (той же длины) и запасной — та же песня другой длины.
fn lrclib_pick(
    v: &Value,
    artist: &str,
    title: &str,
    duration: f64,
) -> (Option<(f64, String, bool)>, Option<(f64, String)>) {
    let mut best: Option<(f64, String, bool)> = None;
    // 1.35: та же песня другой длины (другое издание): слова те же, а время строк не подходит.
    let mut other: Option<(f64, String)> = None;
    for item in v.as_array().into_iter().flatten() {
        let d = item.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
        if duration > 0.0 && (d - duration).abs() > 4.0 {
            let name = item.get("trackName").and_then(Value::as_str).unwrap_or("");
            let who = item.get("artistName").and_then(Value::as_str).unwrap_or("");
            let diff = (d - duration).abs();
            if diff <= 60.0
                && item.get("instrumental").and_then(Value::as_bool) != Some(true)
                && same_title(name, title)
                && same_title(who, artist)
                && other.as_ref().map_or(true, |o| diff < o.0)
            {
                if let Some((text, _)) = pick_lyrics(item) {
                    other = Some((diff, strip_times(&text)));
                }
            }
            continue;
        }
        if let Some((text, synced)) = pick_lyrics(item) {
            let score = (d - duration).abs() + if synced { 0.0 } else { 100.0 };
            if best.as_ref().map_or(true, |b| score < b.0) {
                best = Some((score, text, synced));
            }
        }
    }
    (best, other)
}

fn lrclib_find(
    artist: &str,
    title: &str,
    album: &str,
    duration: f64,
) -> Result<Option<(String, bool)>, String> {
    let dur = format!("{}", duration.round() as i64);
    // 1. Точное совпадение по исполнителю, названию, альбому и длительности.
    let mut q = vec![
        ("artist_name", artist),
        ("track_name", title),
        ("duration", dur.as_str()),
    ];
    if !album.is_empty() {
        q.push(("album_name", album));
    }
    let v = get_json("https://lrclib.net/api/get", &q)?;
    if let Some(r) = pick_lyrics(&v) {
        return Ok(Some(r));
    }
    // 2. Поиск: берём вариант с ближайшей длительностью, синхронный — в приоритете.
    let v = get_json(
        "https://lrclib.net/api/search",
        &[("track_name", title), ("artist_name", artist)],
    )?;
    let (mut best, other) = lrclib_pick(&v, artist, title, duration);
    if best.is_none() {
        // 3. Свободный поиск одной строкой: выручает, когда исполнитель записан иначе.
        let q = format!("{} {}", artist, title);
        let v = get_json("https://lrclib.net/api/search", &[("q", q.trim())])?;
        for item in v.as_array().into_iter().flatten() {
            let name = item.get("trackName").and_then(Value::as_str).unwrap_or("");
            let d = item.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
            if !same_title(name, title) || (duration > 0.0 && (d - duration).abs() > 3.0) {
                continue;
            }
            if let Some((text, synced)) = pick_lyrics(item) {
                let score = (d - duration).abs() + if synced { 0.0 } else { 100.0 };
                if best.as_ref().map_or(true, |b| score < b.0) {
                    best = Some((score, text, synced));
                }
            }
        }
    }
    Ok(best
        .map(|(_, t, s)| (t, s))
        .or_else(|| other.filter(|o| !o.1.is_empty()).map(|o| (o.1, false))))
}

/// Версия поиска в отметке «не найдено».
const MISS_VER: &[u8] = b"4";

/// 1.34: варианты запроса. Сначала как в тегах, потом очищенный: без номера трека в начале,
/// без «(Remastered 2011)», «- Live», «feat. …», только первый исполнитель. Если исполнителя
/// нет, а название вида «Исполнитель - Песня» (имя файла), — делим его.
pub fn query_variants(artist: &str, title: &str) -> Vec<(String, String)> {
    let (a0, t0) = (artist.trim(), title.trim());
    let (mut a, mut t) = (a0.to_string(), t0.to_string());
    // Номер трека в начале: «01 - », «01. », «1) ».
    let tb = t.as_bytes();
    let digits = tb.iter().take_while(|b| b.is_ascii_digit()).count();
    if (1..=3).contains(&digits) && t.len() > digits + 2 {
        let rest = t[digits..]
            .trim_start_matches(|c: char| c == ' ' || c == '.' || c == '-' || c == '_' || c == ')');
        if rest.len() < t.len() - digits && !rest.is_empty() {
            t = rest.to_string();
        }
    }
    if a.is_empty() || a.to_lowercase().contains("unknown") || a.contains("Неизвестн") {
        if let Some((x, y)) = t.split_once(" - ").or_else(|| t.split_once(" – ")) {
            a = x.trim().to_string();
            t = y.trim().to_string();
        }
    }
    // Скобки с версией, ремастером, участниками.
    const NOISE: [&str; 16] = [
        "remaster", "version", "edit", "mix", "live", "mono", "stereo", "deluxe", "bonus",
        "explicit", "feat", "ft.", "radio", "original", "demo", "remix",
    ];
    let mut out = String::new();
    let mut depth = 0usize;
    let mut buf = String::new();
    for c in t.chars() {
        match c {
            '(' | '[' => {
                if depth == 0 {
                    buf.clear();
                }
                depth += 1;
                buf.push(c);
            }
            ')' | ']' if depth > 0 => {
                depth -= 1;
                buf.push(c);
                if depth == 0 {
                    let l = buf.to_lowercase();
                    if !NOISE.iter().any(|n| l.contains(n)) {
                        out.push_str(&buf);
                    }
                    buf.clear();
                }
            }
            _ if depth > 0 => buf.push(c),
            _ => out.push(c),
        }
    }
    out.push_str(&buf);
    let mut t2 = out.split_whitespace().collect::<Vec<_>>().join(" ");
    for sep in [" - ", " – ", " — "] {
        if let Some((x, y)) = t2.split_once(sep) {
            let l = y.to_lowercase();
            if NOISE.iter().any(|n| l.contains(n))
                || l.chars().any(|c| c.is_ascii_digit()) && l.len() < 25
            {
                t2 = x.trim().to_string();
            }
        }
    }
    let lower = t2.to_lowercase();
    for f in [" feat. ", " feat ", " ft. ", " ft "] {
        if let Some(i) = lower.find(f) {
            t2 = t2[..i].trim().to_string();
            break;
        }
    }
    let a2 = {
        let l = a.to_lowercase();
        let mut cut = a.len();
        for sep in [",", ";", " & ", " feat", " ft.", " x ", "/", " и "] {
            if let Some(i) = l.find(sep) {
                cut = cut.min(i);
            }
        }
        a[..cut].trim().to_string()
    };
    let mut v = vec![(a0.to_string(), t0.to_string())];
    for cand in [(a.clone(), t2.clone()), (a2.clone(), t2.clone())] {
        if !cand.1.is_empty() && !v.contains(&cand) {
            v.push(cand);
        }
    }
    v
}

type Found = Result<Option<(String, bool)>, String>;

/// Запрос к одному источнику. None — источник выключен или незнаком.
fn ask_source(
    source: &str,
    artist: &str,
    title: &str,
    album: &str,
    duration: f64,
    ym_id: Option<&str>,
) -> Option<(Found, &'static str)> {
    use crate::lyrdb;
    let (found, name): (Found, &'static str) = match source {
        "lrclib" => (lrclib_find(artist, title, album, duration), "LRCLIB"),
        "yandex" if crate::yandex::signed_in() => {
            (crate::yandex::lyrics_find(artist, title, duration, ym_id), "Яндекс Музыка")
        }
        "musixmatch" => (crate::mxm::find(artist, title, duration), "Musixmatch"),
        "bini" => (lyrdb::best(lyrdb::bini(artist, title, duration, 1)), "BiniLyrics"),
        "kugou" => (lyrdb::best(lyrdb::kugou(artist, title, duration, 1)), "KuGou"),
        "netease" => (netease_find(artist, title, duration), "NetEase"),
        "genius" => (crate::genius::find(artist, title), "Genius"),
        "ovh" => (ovh_find(artist, title), "lyrics.ovh"),
        _ => return None,
    };
    Some((found.map(|f| f.filter(|(text, _)| !is_stub(text))), name))
}

/// Genius и lyrics.ovh дают только обычный текст.
fn plain_only(source: &str) -> bool {
    source == "genius" || source == "ovh"
}

/// Очерёдность запросов (1.35.1): первый источник один — чаще всего текст уже у него; остальные
/// базы синхронных текстов все сразу, чтобы поиск не тянулся; потом по одному те, где текст обычный.
fn source_waves(sources: &[String]) -> Vec<Vec<String>> {
    let (plain, timed): (Vec<String>, Vec<String>) =
        sources.iter().cloned().partition(|s| plain_only(s));
    let mut waves: Vec<Vec<String>> = Vec::new();
    let mut timed = timed.into_iter();
    waves.extend(timed.next().map(|s| vec![s]));
    waves.push(timed.collect());
    waves.extend(plain.into_iter().map(|s| vec![s]));
    waves.retain(|w| !w.is_empty());
    waves
}

/// Обходит источники: сначала ищем синхронный текст везде, потом обычный.
/// Сбой одного источника не мешает спросить остальные. Err — что ответил каждый.
fn find_lyrics(
    sources: &[String],
    artist: &str,
    title: &str,
    album: &str,
    duration: f64,
    ym_id: Option<&str>,
) -> Result<(String, bool, String), Vec<Tried>> {
    let mut tried: Vec<Tried> = Vec::new();
    let mut failed: Vec<String> = Vec::new();
    let mut plain: Option<(String, bool, String)> = None;
    let waves = source_waves(sources);
    for (vi, (artist, title)) in query_variants(artist, title).into_iter().enumerate() {
        // Альбом мешает очищенному запросу (у ремастера свой альбом).
        let album = if vi == 0 { album } else { "" };
        let ym_id = if vi == 0 { ym_id } else { None };
        for wave in &waves {
            let mut asked = Vec::new();
            for s in wave {
                // Источник уже не ответил — не ждём его ещё раз на каждом варианте запроса.
                // Обычный текст уже есть — базы обычных текстов спрашивать незачем.
                if failed.contains(s) || (plain.is_some() && plain_only(s)) {
                    continue;
                }
                let (id, artist, title, album) =
                    (s.clone(), artist.clone(), title.clone(), album.to_string());
                let ym = ym_id.map(String::from);
                asked.push((
                    s,
                    std::thread::spawn(move || {
                        ask_source(&id, &artist, &title, &album, duration, ym.as_deref())
                    }),
                ));
            }
            // Ответы разбираем по порядку источников. Нашли синхронный — остальных не ждём.
            for (s, h) in asked {
                let Ok(Some((r, name))) = h.join() else { continue };
                let error = match r {
                    Ok(Some((text, true))) => return Ok((text, true, name.into())),
                    Ok(Some((text, false))) => {
                        if plain.is_none() {
                            plain = Some((text, false, name.into()));
                        }
                        String::new()
                    }
                    Ok(None) => String::new(),
                    Err(e) => {
                        failed.push(s.clone());
                        short_error(&e)
                    }
                };
                match tried.iter_mut().find(|t| t.source == name) {
                    Some(t) if t.error.is_empty() => t.error = error,
                    Some(_) => {}
                    None => tried.push(Tried { source: name.into(), error }),
                }
            }
        }
    }
    plain.ok_or(tried)
}

/// Вариант текста для ручного выбора (1.34).
#[derive(Serialize)]
pub struct LyricsCandidate {
    source: String,
    artist: String,
    title: String,
    duration: f64,
    synced: bool,
    text: String,
}

fn lrclib_candidates(artist: &str, title: &str) -> Vec<LyricsCandidate> {
    let q = format!("{artist} {title}");
    let Ok(v) = get_json("https://lrclib.net/api/search", &[("q", q.trim())]) else {
        return Vec::new();
    };
    v.as_array()
        .into_iter()
        .flatten()
        .filter_map(|it| {
            let (text, synced) = pick_lyrics(it)?;
            Some(LyricsCandidate {
                source: "LRCLIB".into(),
                artist: it["artistName"].as_str().unwrap_or("").into(),
                title: it["trackName"].as_str().unwrap_or("").into(),
                duration: it["duration"].as_f64().unwrap_or(0.0),
                synced,
                text,
            })
        })
        .take(12)
        .collect()
}

/// Ручной поиск: варианты из всех включённых источников, синхронные и близкие по длительности — выше.
#[tauri::command]
pub async fn lyrics_candidates(
    artist: String,
    title: String,
    duration: f64,
    sources: Vec<String>,
) -> Result<Vec<LyricsCandidate>, String> {
    blocking(move || {
        let mut out = Vec::new();
        // KuGou и BiniLyrics спрашиваем одновременно с остальными (1.35.1).
        let extra: Vec<_> = [("bini", "BiniLyrics"), ("kugou", "KuGou")]
            .into_iter()
            .filter(|(id, _)| sources.iter().any(|s| s == id))
            .map(|(id, name)| {
                let (a, t) = (artist.clone(), title.clone());
                let ask = std::thread::spawn(move || match id {
                    "bini" => crate::lyrdb::bini(&a, &t, duration, 3),
                    _ => crate::lyrdb::kugou(&a, &t, duration, 3),
                });
                (name, ask)
            })
            .collect();
        if sources.iter().any(|s| s == "lrclib") {
            out.extend(lrclib_candidates(&artist, &title));
        }
        if sources.iter().any(|s| s == "yandex") && crate::yandex::signed_in() {
            for (a, t, d, text, synced) in crate::yandex::lyrics_candidates(&artist, &title) {
                out.push(LyricsCandidate {
                    source: "Яндекс Музыка".into(),
                    artist: a,
                    title: t,
                    duration: d,
                    synced,
                    text,
                });
            }
        }
        if sources.iter().any(|s| s == "musixmatch") {
            if let Ok(Some((text, synced))) = crate::mxm::find(&artist, &title, 0.0) {
                out.push(LyricsCandidate {
                    source: "Musixmatch".into(),
                    artist: artist.clone(),
                    title: title.clone(),
                    duration: 0.0,
                    synced,
                    text,
                });
            }
        }
        if sources.iter().any(|s| s == "netease") {
            if let Ok(Some((text, synced))) = netease_find(&artist, &title, 0.0) {
                out.push(LyricsCandidate {
                    source: "NetEase".into(),
                    artist: artist.clone(),
                    title: title.clone(),
                    duration: 0.0,
                    synced,
                    text,
                });
            }
        }
        if sources.iter().any(|s| s == "genius") {
            for h in crate::genius::search(&artist, &title).unwrap_or_default().iter().take(3) {
                if let Ok(text) = crate::genius::lyrics(h) {
                    out.push(LyricsCandidate {
                        source: "Genius".into(),
                        artist: h.artist.clone(),
                        title: h.title.clone(),
                        duration: 0.0,
                        synced: false,
                        text,
                    });
                }
            }
        }
        if sources.iter().any(|s| s == "ovh") {
            if let Ok(Some((text, synced))) = ovh_find(&artist, &title) {
                out.push(LyricsCandidate {
                    source: "lyrics.ovh".into(),
                    artist: artist.clone(),
                    title: title.clone(),
                    duration: 0.0,
                    synced,
                    text,
                });
            }
        }
        for (name, ask) in extra {
            for h in ask.join().ok().and_then(Result::ok).unwrap_or_default() {
                out.push(LyricsCandidate {
                    source: name.into(),
                    artist: h.artist,
                    title: h.title,
                    duration: h.duration,
                    synced: h.synced,
                    text: h.text,
                });
            }
        }
        let score = |c: &LyricsCandidate| {
            (if c.synced { 0.0 } else { 1000.0 })
                + if duration > 0.0 && c.duration > 0.0 {
                    (c.duration - duration).abs()
                } else {
                    30.0
                }
        };
        out.sort_by(|a, b| score(a).total_cmp(&score(b)));
        out
    })
    .await
}

/// Кодирование части пути URL (для lyrics.ovh: /v1/исполнитель/название).
fn path_enc(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                o.push(b as char)
            }
            _ => o.push_str(&format!("%{:02X}", b)),
        }
    }
    o
}

/// Похоже ли название из базы на наше: без регистра, скобок и «feat.».
fn loose(s: &str) -> String {
    let s = s.to_lowercase();
    let cut = s.find(|c| c == '(' || c == '[').unwrap_or(s.len());
    let s = &s[..cut];
    let s = s.split(" feat").next().unwrap_or(s);
    s.chars().filter(|c| c.is_alphanumeric()).collect()
}

pub(crate) fn same_title(a: &str, b: &str) -> bool {
    let (a, b) = (loose(a), loose(b));
    !a.is_empty() && !b.is_empty() && (a == b || a.contains(&b) || b.contains(&a))
}

/// NetEase Cloud Music: открытые веб-методы поиска и текста, без ключа.
/// Много синхронных текстов, в том числе русских и азиатских песен.
fn netease_find(
    artist: &str,
    title: &str,
    duration: f64,
) -> Result<Option<(String, bool)>, String> {
    let q = format!("{} {}", artist, title);
    let get = |url: &str, query: &[(&str, &str)]| -> Result<Value, String> {
        let mut req = agent().get(url).set("Referer", "https://music.163.com/");
        for (k, v) in query {
            req = req.query(k, v);
        }
        req.call()
            .map_err(|e| e.to_string())?
            .into_json::<Value>()
            .map_err(|e| e.to_string())
    };
    let v = get(
        "https://music.163.com/api/search/get",
        &[("s", q.trim()), ("type", "1"), ("limit", "10")],
    )?;
    let mut best: Option<(f64, i64)> = None;
    for song in v
        .pointer("/result/songs")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let name = song.get("name").and_then(Value::as_str).unwrap_or("");
        if !same_title(name, title) {
            continue;
        }
        let d = song.get("duration").and_then(Value::as_f64).unwrap_or(0.0) / 1000.0;
        if duration > 0.0 && d > 0.0 && (d - duration).abs() > 4.0 {
            continue;
        }
        let Some(id) = song.get("id").and_then(Value::as_i64) else {
            continue;
        };
        let diff = if duration > 0.0 {
            (d - duration).abs()
        } else {
            0.0
        };
        if best.map_or(true, |b| diff < b.0) {
            best = Some((diff, id));
        }
    }
    let Some((_, id)) = best else { return Ok(None) };
    let ids = id.to_string();
    let v = get(
        "https://music.163.com/api/song/lyric",
        &[("id", ids.as_str()), ("lv", "1"), ("kv", "1"), ("tv", "-1")],
    )?;
    if v.get("nolyric").and_then(Value::as_bool) == Some(true)
        || v.get("pureMusic").and_then(Value::as_bool) == Some(true)
    {
        return Ok(Some((
            format!(
                "[00:00.00]♪ {}",
                crate::desktop::l("Инструментал", "Instrumental")
            ),
            true,
        )));
    }
    let raw = v
        .pointer("/lrc/lyric")
        .and_then(Value::as_str)
        .unwrap_or("");
    // Служебные строки NetEase: «作词 : …», «作曲 : …» и т. п.
    const CREDITS: [&str; 8] = [
        "作词", "作曲", "编曲", "制作", "混音", "母带", "和声", "监制",
    ];
    let lines: Vec<&str> = raw
        .lines()
        .filter(|l| {
            let body = l.rsplit(']').next().unwrap_or("").trim();
            !CREDITS.iter().any(|c| body.starts_with(c))
        })
        .collect();
    let text = lines.join("\n");
    if text.trim().is_empty() {
        return Ok(None);
    }
    let synced = lines.iter().any(|l| {
        let b = l.as_bytes();
        b.len() > 3 && b[0] == b'[' && b[1].is_ascii_digit()
    });
    Ok(Some((text, synced)))
}

/// lyrics.ovh: открытый API, только обычный текст (без времени строк).
fn ovh_find(artist: &str, title: &str) -> Result<Option<(String, bool)>, String> {
    if artist.trim().is_empty() || title.trim().is_empty() {
        return Ok(None);
    }
    let url = format!(
        "https://api.lyrics.ovh/v1/{}/{}",
        path_enc(artist.trim()),
        path_enc(title.trim())
    );
    let v = get_json(&url, &[])?;
    Ok(v.get("lyrics")
        .and_then(Value::as_str)
        .map(|s| s.replace("\r\n", "\n"))
        .filter(|s| !s.trim().is_empty())
        .map(|s| (s.trim().to_string(), false)))
}

/// Забыть скачанный текст трека (например, если он не тот).
#[tauri::command]
pub fn forget_online_lyrics(app: AppHandle, path: String) {
    let c = lyrics_cache(&app, &path);
    let _ = fs::remove_file(&c);
    let _ = fs::remove_file(c.with_extension("src"));
    let _ = fs::write(c.with_extension("none"), b"");
}

// =============== Поиск обложек ===============

#[derive(Serialize)]
pub struct CoverCandidate {
    /// Локальный файл с картинкой (уже скачан).
    path: String,
    source: String,
    title: String,
    size: String,
}

/// До 12 вариантов обложки альбома: iTunes, Deezer, MusicBrainz / Cover Art Archive, Last.fm.
/// Картинки скачиваются в кэш, чтобы окно выбора показало их без сети.
#[tauri::command]
pub async fn search_covers(
    app: AppHandle,
    artist: String,
    album: String,
) -> Result<Vec<CoverCandidate>, String> {
    let dir = cover_dir(&app).join("online");
    let _ = fs::create_dir_all(&dir);
    blocking(move || {
        let mut urls: Vec<(String, String, String)> = Vec::new(); // url, source, title
        let term = format!("{artist} {album}");
        if let Ok(v) = get_json(
            "https://itunes.apple.com/search",
            &[("term", term.trim()), ("entity", "album"), ("limit", "6")],
        ) {
            for it in v
                .get("results")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                if let Some(u) = it.get("artworkUrl100").and_then(Value::as_str) {
                    let big = u.replace("100x100bb", "1000x1000bb");
                    let t = format!(
                        "{} — {}",
                        it.get("artistName").and_then(Value::as_str).unwrap_or(""),
                        it.get("collectionName")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                    );
                    urls.push((big, "iTunes".into(), t));
                }
            }
        }
        // Deezer: открытый поиск без ключа, обложки 1000×1000.
        let dq = if artist.trim().is_empty() {
            format!("album:\"{}\"", album.replace('"', ""))
        } else {
            format!(
                "artist:\"{}\" album:\"{}\"",
                artist.replace('"', ""),
                album.replace('"', "")
            )
        };
        if let Ok(v) = get_json(
            "https://api.deezer.com/search/album",
            &[("q", dq.as_str()), ("limit", "5")],
        ) {
            for it in v
                .get("data")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                if let Some(u) = it
                    .get("cover_xl")
                    .or_else(|| it.get("cover_big"))
                    .and_then(Value::as_str)
                {
                    let t = format!(
                        "{} — {}",
                        it.pointer("/artist/name")
                            .and_then(Value::as_str)
                            .unwrap_or(""),
                        it.get("title").and_then(Value::as_str).unwrap_or("")
                    );
                    urls.push((u.to_string(), "Deezer".into(), t));
                }
            }
        }
        // Last.fm (если в сборке есть ключ): album.getinfo, самая большая картинка.
        if let (Ok((key, _)), false) = (lastfm_keys(), artist.trim().is_empty()) {
            if let Ok(v) = get_json(
                "https://ws.audioscrobbler.com/2.0/",
                &[
                    ("method", "album.getinfo"),
                    ("api_key", key),
                    ("artist", artist.trim()),
                    ("album", album.trim()),
                    ("autocorrect", "1"),
                    ("format", "json"),
                ],
            ) {
                let big = v
                    .pointer("/album/image")
                    .and_then(Value::as_array)
                    .and_then(|a| {
                        a.iter()
                            .rev()
                            .find_map(|i| i.get("#text").and_then(Value::as_str))
                    })
                    .filter(|u| !u.is_empty())
                    .map(|u| u.replace("/300x300/", "/"));
                if let Some(u) = big {
                    urls.push((
                        u,
                        "Last.fm".into(),
                        format!("{} — {}", artist.trim(), album.trim()),
                    ));
                }
            }
        }
        let q = if artist.trim().is_empty() {
            format!("release:\"{}\"", album.replace('"', ""))
        } else {
            format!(
                "release:\"{}\" AND artist:\"{}\"",
                album.replace('"', ""),
                artist.replace('"', "")
            )
        };
        if let Ok(v) = get_json(
            "https://musicbrainz.org/ws/2/release/",
            &[("query", q.as_str()), ("fmt", "json"), ("limit", "5")],
        ) {
            for r in v
                .get("releases")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                if let Some(id) = r.get("id").and_then(Value::as_str) {
                    let who = r
                        .get("artist-credit")
                        .and_then(Value::as_array)
                        .and_then(|a| a.first())
                        .and_then(|a| a.get("name"))
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let t = format!(
                        "{} — {}",
                        who,
                        r.get("title").and_then(Value::as_str).unwrap_or("")
                    );
                    urls.push((
                        format!("https://coverartarchive.org/release/{id}/front-500"),
                        "MusicBrainz".into(),
                        t,
                    ));
                }
            }
        }
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for (url, source, title) in urls.into_iter().take(16) {
            let Ok(bytes) = get_bytes(&url, 12 * 1024 * 1024) else {
                continue;
            };
            if bytes.len() < 1024 {
                continue;
            }
            let key = hash_bytes(&bytes);
            if !seen.insert(key.clone()) {
                continue;
            }
            let ext = if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
                "png"
            } else {
                "jpg"
            };
            let file = dir.join(format!("{key}.{ext}"));
            if fs::write(&file, &bytes).is_err() {
                continue;
            }
            let size = imagesize::blob_size(&bytes)
                .map(|s| format!("{}×{}", s.width, s.height))
                .unwrap_or_default();
            out.push(CoverCandidate {
                path: file.to_string_lossy().into(),
                source,
                title,
                size,
            });
            if out.len() >= 12 {
                break;
            }
        }
        Ok(out)
    })
    .await?
}

// =============== Last.fm ===============

fn lastfm_keys() -> Result<(&'static str, &'static str), String> {
    match (LASTFM_KEY, LASTFM_SECRET) {
        (Some(k), Some(s)) if !k.is_empty() && !s.is_empty() => Ok((k, s)),
        _ => Err("В этой сборке нет ключа Last.fm".into()),
    }
}

/// Подпись запроса Last.fm: параметры по алфавиту, «имязначение» подряд, затем секрет, MD5.
fn lastfm_sign(params: &BTreeMap<String, String>, secret: &str) -> String {
    let mut s = String::new();
    for (k, v) in params {
        if k == "format" || k == "callback" {
            continue;
        }
        s.push_str(k);
        s.push_str(v);
    }
    s.push_str(secret);
    format!("{:x}", md5::compute(s.as_bytes()))
}

fn lastfm_call(
    method: &str,
    mut params: BTreeMap<String, String>,
    post: bool,
) -> Result<Value, String> {
    let (key, secret) = lastfm_keys()?;
    params.insert("method".into(), method.into());
    params.insert("api_key".into(), key.into());
    let sig = lastfm_sign(&params, secret);
    params.insert("api_sig".into(), sig);
    params.insert("format".into(), "json".into());
    let url = "https://ws.audioscrobbler.com/2.0/";
    let res = if post {
        let form: Vec<(&str, &str)> = params
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect();
        agent().post(url).send_form(&form)
    } else {
        let mut r = agent().get(url);
        for (k, v) in &params {
            r = r.query(k, v);
        }
        r.call()
    };
    let v: Value = match res {
        Ok(r) => r.into_json().map_err(|e| e.to_string())?,
        Err(ureq::Error::Status(_, r)) => r.into_json().unwrap_or(Value::Null),
        Err(e) => return Err(format!("нет связи: {e}")),
    };
    if let Some(code) = v.get("error").and_then(Value::as_i64) {
        let msg = v
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("ошибка Last.fm");
        return Err(format!("Last.fm {code}: {msg}"));
    }
    Ok(v)
}

#[derive(Serialize)]
pub struct LastfmAuth {
    token: String,
    url: String,
}

/// Шаг 1: получить токен и адрес страницы, где пользователь разрешит доступ.
#[tauri::command]
pub async fn lastfm_begin() -> Result<LastfmAuth, String> {
    blocking(|| {
        let v = lastfm_call("auth.getToken", BTreeMap::new(), false)?;
        let token = v
            .get("token")
            .and_then(Value::as_str)
            .ok_or("Last.fm не выдал токен")?
            .to_string();
        let (key, _) = lastfm_keys()?;
        Ok(LastfmAuth {
            url: format!("https://www.last.fm/api/auth/?api_key={key}&token={token}"),
            token,
        })
    })
    .await?
}

#[derive(Serialize, Deserialize)]
pub struct LastfmSession {
    name: String,
    key: String,
}

/// Шаг 2: после разрешения на сайте — постоянный ключ сессии.
#[tauri::command]
pub async fn lastfm_finish(token: String) -> Result<LastfmSession, String> {
    blocking(move || {
        let mut p = BTreeMap::new();
        p.insert("token".into(), token);
        let v = lastfm_call("auth.getSession", p, false)?;
        let s = v
            .get("session")
            .ok_or("Нет сессии — разреши доступ на странице Last.fm")?;
        Ok(LastfmSession {
            name: s.get("name").and_then(Value::as_str).unwrap_or("").into(),
            key: s.get("key").and_then(Value::as_str).unwrap_or("").into(),
        })
    })
    .await?
}

#[derive(Deserialize, Clone)]
pub struct Scrobble {
    artist: String,
    title: String,
    album: String,
    album_artist: String,
    duration: f64,
    /// Время начала прослушивания, секунды Unix.
    at: u64,
}

#[tauri::command]
pub fn lastfm_available() -> bool {
    lastfm_keys().is_ok()
}

#[tauri::command]
pub async fn lastfm_now_playing(sk: String, track: Scrobble) -> Result<(), String> {
    blocking(move || {
        let mut p = BTreeMap::new();
        p.insert("sk".into(), sk);
        p.insert("artist".into(), track.artist);
        p.insert("track".into(), track.title);
        if !track.album.is_empty() {
            p.insert("album".into(), track.album);
        }
        if track.duration > 0.0 {
            p.insert(
                "duration".into(),
                format!("{}", track.duration.round() as i64),
            );
        }
        lastfm_call("track.updateNowPlaying", p, true).map(|_| ())
    })
    .await?
}

/// Отправить до 50 прослушиваний за раз. Возвращает, сколько принято.
#[tauri::command]
pub async fn lastfm_scrobble(sk: String, items: Vec<Scrobble>) -> Result<usize, String> {
    blocking(move || {
        let items: Vec<Scrobble> = items.into_iter().take(50).collect();
        let mut p = BTreeMap::new();
        p.insert("sk".into(), sk);
        for (i, t) in items.iter().enumerate() {
            p.insert(format!("artist[{i}]"), t.artist.clone());
            p.insert(format!("track[{i}]"), t.title.clone());
            p.insert(format!("timestamp[{i}]"), t.at.to_string());
            if !t.album.is_empty() {
                p.insert(format!("album[{i}]"), t.album.clone());
            }
            if !t.album_artist.is_empty() && t.album_artist != t.artist {
                p.insert(format!("albumArtist[{i}]"), t.album_artist.clone());
            }
            if t.duration > 0.0 {
                p.insert(
                    format!("duration[{i}]"),
                    format!("{}", t.duration.round() as i64),
                );
            }
        }
        lastfm_call("track.scrobble", p, true)?;
        Ok(items.len())
    })
    .await?
}

// =============== ListenBrainz ===============

fn lb_meta(t: &Scrobble) -> Value {
    let mut m = json!({
        "artist_name": t.artist,
        "track_name": t.title,
        "additional_info": { "media_player": "Glow", "submission_client": "Glow for Windows", "submission_client_version": env!("CARGO_PKG_VERSION") }
    });
    if !t.album.is_empty() {
        m["release_name"] = json!(t.album);
    }
    if t.duration > 0.0 {
        m["additional_info"]["duration_ms"] = json!((t.duration * 1000.0).round() as i64);
    }
    m
}

fn lb_post(token: &str, body: Value) -> Result<(), String> {
    match agent()
        .post("https://api.listenbrainz.org/1/submit-listens")
        .set("Authorization", &format!("Token {token}"))
        .send_json(body)
    {
        Ok(_) => Ok(()),
        Err(ureq::Error::Status(code, r)) => {
            let msg = r.into_string().unwrap_or_default();
            Err(format!(
                "ListenBrainz {code}: {}",
                msg.chars().take(160).collect::<String>()
            ))
        }
        Err(e) => Err(format!("нет связи: {e}")),
    }
}

/// Проверить токен. Возвращает имя пользователя.
#[tauri::command]
pub async fn listenbrainz_check(token: String) -> Result<String, String> {
    blocking(move || {
        let r = agent()
            .get("https://api.listenbrainz.org/1/validate-token")
            .set("Authorization", &format!("Token {}", token.trim()))
            .call()
            .map_err(|e| e.to_string())?;
        let v: Value = r.into_json().map_err(|e| e.to_string())?;
        if v.get("valid").and_then(Value::as_bool) == Some(true) {
            Ok(v.get("user_name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string())
        } else {
            Err("Токен не подошёл".into())
        }
    })
    .await?
}

#[tauri::command]
pub async fn listenbrainz_now_playing(token: String, track: Scrobble) -> Result<(), String> {
    blocking(move || {
        lb_post(
            &token,
            json!({ "listen_type": "playing_now", "payload": [{ "track_metadata": lb_meta(&track) }] }),
        )
    })
    .await?
}

#[tauri::command]
pub async fn listenbrainz_submit(token: String, items: Vec<Scrobble>) -> Result<usize, String> {
    blocking(move || {
        let items: Vec<Scrobble> = items.into_iter().take(100).collect();
        let payload: Vec<Value> = items
            .iter()
            .map(|t| json!({ "listened_at": t.at, "track_metadata": lb_meta(t) }))
            .collect();
        let kind = if items.len() == 1 { "single" } else { "import" };
        lb_post(&token, json!({ "listen_type": kind, "payload": payload }))?;
        Ok(items.len())
    })
    .await?
}

// =============== Discord ===============
// Протокол Discord RPC: именованный канал \\.\pipe\discord-ipc-N, кадры «op (u32) + длина (u32) + JSON».
// Работает и без интернета: Discord сам отправит статус, когда сможет.

enum DiscordMsg {
    Set(Value),
    Clear,
}

static DISCORD: Mutex<Option<mpsc::Sender<DiscordMsg>>> = Mutex::new(None);

#[cfg(windows)]
mod discord_ipc {
    use serde_json::{json, Value};
    use std::fs::{File, OpenOptions};
    use std::io::{Read, Write};

    pub struct Conn(File);

    impl Conn {
        pub fn open(app_id: &str) -> Option<Conn> {
            for i in 0..10 {
                if let Ok(f) = OpenOptions::new()
                    .read(true)
                    .write(true)
                    .open(format!(r"\\.\pipe\discord-ipc-{i}"))
                {
                    let mut c = Conn(f);
                    if c.send(0, &json!({ "v": 1, "client_id": app_id })).is_ok()
                        && c.recv().is_some()
                    {
                        return Some(c);
                    }
                }
            }
            None
        }

        pub fn send(&mut self, op: u32, v: &Value) -> std::io::Result<()> {
            let body = serde_json::to_vec(v)?;
            let mut buf = Vec::with_capacity(8 + body.len());
            buf.extend_from_slice(&op.to_le_bytes());
            buf.extend_from_slice(&(body.len() as u32).to_le_bytes());
            buf.extend_from_slice(&body);
            self.0.write_all(&buf)?;
            self.0.flush()
        }

        pub fn recv(&mut self) -> Option<Value> {
            let mut head = [0u8; 8];
            self.0.read_exact(&mut head).ok()?;
            let len = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
            if len > 1 << 20 {
                return None;
            }
            let mut body = vec![0u8; len];
            self.0.read_exact(&mut body).ok()?;
            serde_json::from_slice(&body).ok()
        }
    }
}

fn discord_thread(rx: mpsc::Receiver<DiscordMsg>) {
    #[cfg(windows)]
    {
        let mut conn: Option<discord_ipc::Conn> = None;
        let mut nonce: u64 = 0;
        while let Ok(msg) = rx.recv() {
            let activity = match msg {
                DiscordMsg::Set(a) => a,
                DiscordMsg::Clear => Value::Null,
            };
            for _attempt in 0..2 {
                if conn.is_none() {
                    conn = discord_ipc::Conn::open(DISCORD_APP_ID);
                }
                let Some(c) = conn.as_mut() else { break };
                nonce += 1;
                let frame = json!({
                    "cmd": "SET_ACTIVITY",
                    "args": { "pid": std::process::id(), "activity": activity },
                    "nonce": format!("glow-{nonce}"),
                });
                if c.send(1, &frame).is_ok() && c.recv().is_some() {
                    break;
                }
                conn = None; // Discord перезапустили — переподключимся
            }
        }
    }
    #[cfg(not(windows))]
    while rx.recv().is_ok() {}
}

fn discord_send(msg: DiscordMsg) {
    let mut slot = DISCORD.lock().unwrap_or_else(|e| e.into_inner());
    if slot.is_none() {
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || discord_thread(rx));
        *slot = Some(tx);
    }
    if let Some(tx) = slot.as_ref() {
        let _ = tx.send(msg);
    }
}

#[derive(Deserialize)]
pub struct DiscordTrack {
    title: String,
    artist: String,
    album: String,
    /// Секунды от начала трека и его длительность — для полосы времени в Discord.
    position: f64,
    duration: f64,
    playing: bool,
    /// Ссылка на обложку в интернете, если нашлась.
    cover_url: Option<String>,
}

fn clip(s: &str, n: usize) -> String {
    let s: String = s.chars().take(n).collect();
    if s.chars().count() < 2 {
        format!("{s}  ")
    } else {
        s
    }
}

#[tauri::command]
pub fn discord_set(track: Option<DiscordTrack>) {
    let Some(t) = track else {
        discord_send(DiscordMsg::Clear);
        return;
    };
    let now = now_secs() as f64;
    let mut a = json!({
        "type": 2,
        "details": clip(&t.title, 120),
        "state": clip(&format!("{}", t.artist), 120),
        "assets": {
            "large_image": t.cover_url.clone().unwrap_or_else(|| "glow".into()),
            "large_text": clip(if t.album.is_empty() { "Glow" } else { &t.album }, 120),
            "small_image": if t.playing { "play" } else { "pause" },
            "small_text": if t.playing { crate::desktop::l("Играет в Glow", "Playing in Glow") } else { crate::desktop::l("Пауза", "Paused") },
        },
    });
    if t.playing && t.duration > 0.0 {
        let start = now - t.position;
        a["timestamps"] = json!({ "start": (start * 1000.0) as i64, "end": ((start + t.duration) * 1000.0) as i64 });
    }
    discord_send(DiscordMsg::Set(a));
}

/// Ссылка на обложку альбома в iTunes — Discord умеет показывать картинки по ссылке.
#[tauri::command]
pub async fn cover_url_for(artist: String, album: String, title: String) -> Option<String> {
    blocking(move || {
        let term = format!(
            "{artist} {}",
            if album.is_empty() { &title } else { &album }
        );
        let v = get_json(
            "https://itunes.apple.com/search",
            &[("term", term.trim()), ("entity", "album"), ("limit", "1")],
        )
        .ok()?;
        let u = v
            .get("results")?
            .as_array()?
            .first()?
            .get("artworkUrl100")?
            .as_str()?;
        Some(u.replace("100x100bb", "512x512bb"))
    })
    .await
    .ok()
    .flatten()
}

// =============== Перетаскивание файлов и корзина ===============

/// Прочитать теги отдельных файлов (и всех аудио в перетащенных папках).
#[tauri::command]
pub async fn read_tracks(app: AppHandle, paths: Vec<String>) -> Result<Vec<Track>, String> {
    blocking(move || {
        let covers = cover_dir(&app);
        let mut files: Vec<PathBuf> = Vec::new();
        for p in &paths {
            let p = Path::new(p);
            if p.is_dir() {
                for e in walkdir::WalkDir::new(p)
                    .follow_links(true)
                    .into_iter()
                    .flatten()
                {
                    if e.file_type().is_file() && is_audio(e.path()) {
                        files.push(e.path().to_path_buf());
                    }
                }
            } else if is_audio(p) {
                files.push(p.to_path_buf());
            }
        }
        files.sort();
        files.truncate(5000);
        let now = now_secs();
        Ok(files
            .iter()
            .map(|f| {
                let meta = fs::metadata(f).ok();
                let mtime = meta
                    .as_ref()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_secs());
                let size = meta.map_or(0, |m| m.len());
                read_track(f, &f.to_string_lossy(), mtime, size, now, &covers)
            })
            .collect())
    })
    .await?
}

/// Отправить файл в корзину Windows (не удаляет насовсем).
#[tauri::command]
pub async fn trash_file(path: String) -> Result<(), String> {
    if crate::cue::is_cue_path(&path) {
        return Err("Трек из CUE — часть общего файла альбома, удалить отдельно нельзя".into());
    }
    blocking(move || trash::delete(&path).map_err(|e| e.to_string())).await?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lrclib_other_length() {
        let v = serde_json::json!([
            {"trackName": "Song", "artistName": "Band", "duration": 200.0, "syncedLyrics": "[00:01.00]раз"},
            {"trackName": "Song", "artistName": "Other", "duration": 212.0, "syncedLyrics": "[00:01.00]чужое"},
        ]);
        let (best, _) = lrclib_pick(&v, "Band", "Song", 202.0);
        assert_eq!(best.unwrap().1, "[00:01.00]раз");
        let (best, other) = lrclib_pick(&v, "Band", "Song", 220.0);
        assert!(best.is_none());
        assert_eq!(other.unwrap().1, "раз");
        assert!(lrclib_pick(&v, "Band", "Song", 400.0).1.is_none());
    }

    #[test]
    fn lyrics_misses() {
        let t = |s: &str, e: &str| Tried { source: s.into(), error: e.into() };
        assert_eq!(miss_ttl(&[t("LRCLIB", ""), t("lyrics.ovh", "x")]), 7 * 86400);
        assert_eq!(miss_ttl(&[t("LRCLIB", ""), t("Musixmatch", "x")]), 3600);
        assert_eq!(parse_miss(b""), None);
        assert_eq!(parse_miss(b"3[]"), None); // отметка 1.35.0
        let mut m = MISS_VER.to_vec();
        m.extend(serde_json::to_vec(&vec![t("LRCLIB", "e")]).unwrap());
        assert_eq!(parse_miss(&m), Some(vec![t("LRCLIB", "e")]));
        assert!(short_error("https://lrclib.net/api/get?x=1: status code 503").ends_with(" 503"));
        assert!(!short_error("https://lrclib.net/api: Dns Failed").contains("lrclib"));
        assert_eq!(strip_times("[00:01.00]Раз <00:01.50>два\n[00:02.00]"), "Раз два");
    }

    #[test]
    fn lyrics_stubs() {
        assert!(is_stub("[00:00.00]Подключите подписку на Плюс, чтобы видеть тексты песен\n[00:05.00]♪"));
        assert!(is_stub("Subscribe to Plus to see song lyrics"));
        assert!(!is_stub("[00:01.00]Свет из окна\n[00:02.00]рисует на стенах"));
        assert!(!is_stub("Плюс на минус, подпись под текстом"));
        let long = "Подпишись, плюс текст\n".repeat(30);
        assert!(!is_stub(&long));
        let t = Tried { source: "Яндекс Музыка".into(), error: short_error(no_plus()) };
        assert_eq!(miss_ttl(&[t]), 7 * 86400);
    }

    #[test]
    fn lyrics_waves() {
        let v = |s: &[&str]| s.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            source_waves(&v(&["lrclib", "bini", "kugou", "genius", "ovh"])),
            [v(&["lrclib"]), v(&["bini", "kugou"]), v(&["genius"]), v(&["ovh"])]
        );
        assert_eq!(source_waves(&v(&["genius"])), [v(&["genius"])]);
        assert!(source_waves(&[]).is_empty());
    }

    #[test]
    fn lyrics_queries() {
        let v = query_variants("Queen", "05. Bohemian Rhapsody (Remastered 2011)");
        assert_eq!(v[1], ("Queen".to_string(), "Bohemian Rhapsody".to_string()));
        let v = query_variants("", "Кино - Группа крови");
        assert_eq!(v[1], ("Кино".to_string(), "Группа крови".to_string()));
        let v = query_variants("A, B", "Song - Live at Wembley");
        assert!(v.contains(&("A".to_string(), "Song".to_string())));
        let v = query_variants("X", "Song (feat. Y) [Radio Edit]");
        assert_eq!(v[1].1, "Song");
        let v = query_variants("X", "Love (Acoustic)");
        assert_eq!(v.len(), 1); // своё в скобках не трогаем
    }

    #[test]
    fn translate_helpers() {
        assert_eq!(guess_lang("Hello my love"), "en");
        assert_eq!(guess_lang("Привет, как дела"), "ru");
        assert_eq!(guess_lang("こんにちは"), "ja");
        let lines: Vec<String> = ["a", "", "bb", "ccc"]
            .iter()
            .map(|x| x.to_string())
            .collect();
        assert_eq!(chunks_of(&lines, 5), vec![vec![0, 2], vec![3]]);
    }

    #[test]
    fn lastfm_signature_matches_spec() {
        // Пример из документации Last.fm: api_key + method + token, отсортированные по имени.
        let mut p = BTreeMap::new();
        p.insert("method".to_string(), "auth.getSession".to_string());
        p.insert("api_key".to_string(), "xxxxxxxxxx".to_string());
        p.insert("token".to_string(), "yyyyyy".to_string());
        p.insert("format".to_string(), "json".to_string());
        let sig = lastfm_sign(&p, "ilovecher");
        let expect = format!(
            "{:x}",
            md5::compute(b"api_keyxxxxxxxxxxmethodauth.getSessiontokenyyyyyyilovecher")
        );
        assert_eq!(sig, expect);
    }
}

/// Открыть ссылку в браузере по умолчанию (только http/https).
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Можно открывать только веб-ссылки".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .creation_flags(0x0800_0000) // без окна консоли
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Номер версии «1.15.2» / «v1.15.2» → [1, 15, 2] для сравнения.
fn ver_key(v: &str) -> Vec<u64> {
    v.trim()
        .trim_start_matches('v')
        .split(|c: char| c == '.' || c == '-')
        .map_while(|p| p.parse().ok())
        .collect()
}

/// Убрать из описания релиза служебное: шаблонную строку про установщик,
/// пустые пункты «-» и заголовок «Что нового» (его заменяет номер версии).
fn clean_notes(body: &str) -> String {
    body.replace('\r', "")
        .lines()
        .filter(|l| {
            let t = l.trim();
            !(t.starts_with("Установщик")
                || t == "-"
                || t == "*"
                || t.trim_start_matches('#')
                    .trim()
                    .eq_ignore_ascii_case("Что нового")
                || t.trim_start_matches('#')
                    .trim()
                    .eq_ignore_ascii_case("What's new"))
        })
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

/// Что нового во всех версиях после `current` до `latest` включительно — по описаниям
/// релизов на GitHub (их правят после сборки, а latest.json хранит текст на момент сборки).
/// Если пропущено несколько версий, показываются изменения каждой, новые сверху.
pub async fn release_notes(current: String, latest: String) -> Option<String> {
    blocking(move || {
        let (cur, new) = (ver_key(&current), ver_key(&latest));
        let r = agent()
            .get("https://api.github.com/repos/AlexGxZX/glow-desktop/releases?per_page=40")
            .set("Accept", "application/vnd.github+json")
            .call()
            .ok()?;
        let list: Vec<Value> = r.into_json().ok()?;
        let mut parts: Vec<(Vec<u64>, String)> = list
            .iter()
            .filter(|v| !v["draft"].as_bool().unwrap_or(false))
            .filter_map(|v| {
                let tag = v["tag_name"].as_str()?;
                let k = ver_key(tag);
                if k.is_empty() || k <= cur || k > new {
                    return None;
                }
                let body = clean_notes(v["body"].as_str().unwrap_or(""));
                if body.is_empty() {
                    return None;
                }
                Some((k, format!("## {}\n{}", tag.trim_start_matches('v'), body)))
            })
            .collect();
        parts.sort_by(|a, b| b.0.cmp(&a.0));
        let text = parts
            .into_iter()
            .map(|p| p.1)
            .collect::<Vec<_>>()
            .join("\n\n");
        (!text.is_empty()).then_some(text)
    })
    .await
    .ok()
    .flatten()
}

/// Запасной вариант: текст из latest.json без служебных строк.
pub fn clean_release_body(body: &str) -> String {
    clean_notes(body)
}
