//! Musixmatch (1.34.1): тексты из неофициального API настольного приложения Musixmatch.
//!
//! API никем не обещан и может сломаться в любой день, поэтому здесь защита:
//! - короткие тайм-ауты и пауза между запросами (чтобы не нарваться на капчу);
//! - несколько адресов: если первый перестал отвечать, пробуем следующий и запоминаем рабочий;
//! - «предохранитель»: после сбоя (нет связи, капча, ошибка сервера, изменился формат ответа)
//!   источник молча пропускается 10 мин → 1 ч → 6 ч → 24 ч, остальные источники работают как обычно;
//! - удалённая настройка: раз в сутки читаем docs/online-sources.json из репозитория Glow —
//!   там можно выключить Musixmatch или дать новые адреса без выпуска новой версии.
//! Состояние хранится в `<data>/musixmatch.json`.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::AppHandle;

use crate::now_secs;

const DEFAULT_EPS: &[(&str, &str)] = &[
    ("https://apic-desktop.musixmatch.com/ws/1.1/", "web-desktop-app-v1.0"),
    ("https://apic.musixmatch.com/ws/1.1/", "mac-ios-v2.0"),
];
const REMOTE: &str =
    "https://raw.githubusercontent.com/AlexGxZX/glow-desktop/main/docs/online-sources.json";
/// Паузы после 1-го, 2-го, 3-го и следующих сбоев подряд (секунды).
const PAUSES: [u64; 4] = [600, 3600, 6 * 3600, 24 * 3600];
const GAP: Duration = Duration::from_millis(600);

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Endpoint {
    pub host: String,
    pub app_id: String,
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
struct State {
    fails: u32,
    until: u64,
    reason: String,
    ep: usize,
    /// Из удалённой настройки: None — не задано (включено).
    enabled: Option<bool>,
    endpoints: Vec<Endpoint>,
    note: String,
    fetched: u64,
}

static DIR: OnceLock<PathBuf> = OnceLock::new();
static ST: Mutex<Option<State>> = Mutex::new(None);
static TOKEN: Mutex<Option<(String, String)>> = Mutex::new(None); // (host, token)
static LAST: Mutex<Option<Instant>> = Mutex::new(None);

fn file() -> Option<PathBuf> {
    DIR.get().map(|d| d.join("musixmatch.json"))
}

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    let mut g = ST.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() {
        *g = Some(
            file()
                .and_then(|p| fs::read(p).ok())
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default(),
        );
    }
    f(g.as_mut().unwrap())
}

fn save() {
    let Some(p) = file() else { return };
    let data = with(|s| serde_json::to_vec_pretty(s).unwrap_or_default());
    let _ = fs::write(p, data);
}

/// Вызывается при старте: папка данных + обновление удалённой настройки раз в сутки (в фоне).
pub fn init(app: &AppHandle) {
    let _ = DIR.set(crate::data_dir(app));
    if now_secs().saturating_sub(with(|s| s.fetched)) > 86400 {
        std::thread::spawn(|| {
            let _ = refresh_remote();
        });
    }
}

fn agent() -> ureq::Agent {
    static AGENT: crate::proxy::Cached = crate::proxy::Cached::new();
    AGENT.get(|b| {
        b.timeout_connect(Duration::from_secs(5))
            .timeout(Duration::from_secs(8))
            .user_agent(concat!("Glow/", env!("CARGO_PKG_VERSION")))
            .build()
    })
}

/// Адрес из настройки принимаем, только если это https на домене musixmatch.com.
pub fn valid_endpoint(e: &Endpoint) -> bool {
    let Some(rest) = e.host.strip_prefix("https://") else { return false };
    let host = rest.split('/').next().unwrap_or("");
    let host_ok = (host == "musixmatch.com" || host.ends_with(".musixmatch.com"))
        && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    host_ok
        && e.host.ends_with('/')
        && !e.app_id.is_empty()
        && e.app_id.len() <= 64
        && e.app_id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// Разбор docs/online-sources.json: (включён, адреса, пояснение). Плохие адреса отбрасываются.
pub fn parse_remote(v: &Value) -> Option<(Option<bool>, Vec<Endpoint>, String)> {
    let m = v.get("musixmatch")?;
    let enabled = m.get("enabled").and_then(Value::as_bool);
    let eps = m
        .get("endpoints")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|x| serde_json::from_value::<Endpoint>(x.clone()).ok())
                .filter(valid_endpoint)
                .take(6)
                .collect()
        })
        .unwrap_or_default();
    let note: String = m
        .get("note")
        .and_then(Value::as_str)
        .unwrap_or("")
        .chars()
        .take(200)
        .collect();
    Some((enabled, eps, note))
}

fn refresh_remote() -> Result<(), String> {
    let v: Value = agent()
        .get(REMOTE)
        .call()
        .map_err(|e| e.to_string())?
        .into_json()
        .map_err(|e| e.to_string())?;
    let parsed = parse_remote(&v);
    with(|s| {
        s.fetched = now_secs();
        if let Some((en, eps, note)) = parsed {
            if s.endpoints != eps {
                s.ep = 0;
            }
            s.enabled = en;
            s.endpoints = eps;
            s.note = note;
        }
    });
    save();
    Ok(())
}

fn endpoints() -> Vec<Endpoint> {
    let remote = with(|s| s.endpoints.clone());
    if !remote.is_empty() {
        return remote;
    }
    DEFAULT_EPS
        .iter()
        .map(|(h, a)| Endpoint {
            host: h.to_string(),
            app_id: a.to_string(),
        })
        .collect()
}

pub fn pause_for(fails: u32) -> u64 {
    PAUSES[(fails.max(1) as usize - 1).min(PAUSES.len() - 1)]
}

fn failed(reason: &str) {
    with(|s| {
        s.fails += 1;
        s.until = now_secs() + pause_for(s.fails);
        s.reason = reason.to_string();
    });
    save();
}

fn succeeded(ep: usize) {
    let changed = with(|s| {
        let c = s.fails != 0 || s.ep != ep || !s.reason.is_empty();
        s.fails = 0;
        s.until = 0;
        s.reason.clear();
        s.ep = ep;
        c
    });
    if changed {
        save();
    }
}

/// Ошибка, после которой есть смысл пробовать другой адрес / включать паузу.
struct Hard(String);

fn get(ep: &Endpoint, method: &str, query: &[(&str, &str)]) -> Result<Value, Hard> {
    {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(t) = *last {
            let el = t.elapsed();
            if el < GAP {
                std::thread::sleep(GAP - el);
            }
        }
        *last = Some(Instant::now());
    }
    let ts = now_secs().to_string();
    let host = ep.host.trim_start_matches("https://").split('/').next().unwrap_or("");
    let mut req = agent()
        .get(&format!("{}{method}", ep.host))
        .set("Cookie", "x-mxm-token-guid=; AWSELB=0; AWSELBCORS=0")
        .set("Authority", host)
        .query("app_id", &ep.app_id)
        .query("format", "json")
        .query("t", &ts);
    for (k, v) in query {
        req = req.query(k, v);
    }
    let v: Value = match req.call() {
        Ok(r) => r.into_json().map_err(|_| Hard(bad_format()))?,
        Err(ureq::Error::Status(code, _)) => {
            return Err(Hard(format!(
                "{} {code}",
                crate::desktop::l("ошибка сервера", "server error")
            )))
        }
        Err(_) => return Err(Hard(crate::desktop::l("нет связи", "no connection").into())),
    };
    if v.pointer("/message/header/status_code").and_then(Value::as_u64).is_none() {
        return Err(Hard(bad_format()));
    }
    Ok(v)
}

fn bad_format() -> String {
    crate::desktop::l("изменился формат ответа", "response format changed").into()
}

fn status(v: &Value) -> u64 {
    v.pointer("/message/header/status_code").and_then(Value::as_u64).unwrap_or(0)
}

/// 1.35: вместо отказа Musixmatch может выдать ключ из одних нулей. С ним сервер отвечает «200»,
/// но на любой запрос отдаёт чужую песню с бессмысленным текстом. Это отказ, а не «не найдено».
fn fake_token(tok: &str) -> bool {
    tok.is_empty() || tok.starts_with("UpgradeOnly") || tok.chars().all(|c| c == '0')
}

fn token(ep: &Endpoint) -> Result<String, Hard> {
    if let Some((h, t)) = TOKEN.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        if h == ep.host {
            return Ok(t);
        }
    }
    let v = get(ep, "token.get", &[("user_language", "en")])?;
    let tok = v.pointer("/message/body/user_token").and_then(Value::as_str).unwrap_or("");
    if status(&v) != 200 || fake_token(tok) {
        let hint = v.pointer("/message/header/hint").and_then(Value::as_str).unwrap_or("");
        return Err(Hard(if hint == "captcha" {
            crate::desktop::l("просит капчу", "asks for a captcha").into()
        } else {
            denied_text(status(&v), "")
        }));
    }
    *TOKEN.lock().unwrap_or_else(|e| e.into_inner()) = Some((ep.host.clone(), tok.to_string()));
    Ok(tok.to_string())
}

fn drop_token() {
    *TOKEN.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

/// Обычный текст Musixmatch без служебной приписки «NOT for Commercial use».
pub fn plain(body: &str) -> String {
    let cut = body.find("*******").unwrap_or(body.len());
    body[..cut].trim_end().trim_end_matches("...").trim_end().to_string()
}

/// 1.35: общий ответ «200», а внутри отказ на поиск трека (капча, лимит, старый токен).
/// Раньше это выглядело как «не найдено». Возвращает (код, подсказка).
fn denied(v: &Value) -> Option<(u64, String)> {
    let h = v.pointer("/message/body/macro_calls/matcher.track.get/message/header")?;
    let st = h.get("status_code").and_then(Value::as_u64)?;
    let hint = h.get("hint").and_then(Value::as_str).unwrap_or("");
    (st != 200 && st != 404).then(|| (st, hint.to_string()))
}

fn denied_text(st: u64, hint: &str) -> String {
    if hint == "captcha" {
        crate::desktop::l("просит капчу", "asks for a captcha").into()
    } else if st == 200 {
        crate::desktop::l("не дал доступ", "access denied").into()
    } else {
        format!("{} ({st})", crate::desktop::l("не дал доступ", "access denied"))
    }
}

/// Исполнитель тот же. Разные алфавиты («Кино» и «Kino») сравнить нельзя — верим названию.
pub(crate) fn same_artist(theirs: &str, ours: &str) -> bool {
    let latin = |s: &str| s.chars().any(|c| c.is_ascii_alphabetic());
    ours.trim().is_empty()
        || theirs.is_empty()
        || latin(theirs) != latin(ours)
        || crate::net::same_title(theirs, ours)
        || crate::net::same_title(ours.split([',', ';', '&', '/']).next().unwrap_or(""), theirs)
}

/// Разбор ответа macro.subtitles.get. Err — формат изменился.
pub fn parse_macro(v: &Value, artist: &str, title: &str) -> Result<Option<(String, bool)>, String> {
    let calls = v.pointer("/message/body/macro_calls").ok_or_else(bad_format)?;
    let matcher = calls.get("matcher.track.get").ok_or_else(bad_format)?;
    let tr = matcher.pointer("/message/body/track").cloned().unwrap_or(Value::Null);
    if tr.is_null() || !tr.is_object() {
        return Ok(None);
    }
    // Нашёлся не тот трек — не берём.
    let name = tr["track_name"].as_str().unwrap_or("");
    let who = tr["artist_name"].as_str().unwrap_or("");
    if !crate::net::same_title(name, title) || !same_artist(who, artist) {
        return Ok(None);
    }
    if tr["instrumental"].as_u64() == Some(1) {
        return Ok(Some((
            format!("[00:00.00]♪ {}", crate::desktop::l("Инструментал", "Instrumental")),
            true,
        )));
    }
    let sub = calls
        .pointer("/track.subtitles.get/message/body/subtitle_list/0/subtitle/subtitle_body")
        .and_then(Value::as_str)
        .unwrap_or("");
    if sub.contains("[0") || sub.contains("[1") {
        return Ok(Some((sub.to_string(), true)));
    }
    let p = calls
        .pointer("/track.lyrics.get/message/body/lyrics/lyrics_body")
        .and_then(Value::as_str)
        .map(plain)
        .unwrap_or_default();
    Ok((!p.is_empty()).then_some((p, false)))
}

fn search(ep: &Endpoint, artist: &str, title: &str, duration: f64) -> Result<Option<(String, bool)>, Hard> {
    let dur = if duration > 0.0 { format!("{}", duration.round() as i64) } else { String::new() };
    for attempt in 0..2 {
        let tok = token(ep)?;
        let mut q = vec![
            ("namespace", "lyrics_richsynched"),
            ("subtitle_format", "lrc"),
            ("q_artist", artist),
            ("q_track", title),
            ("usertoken", tok.as_str()),
        ];
        if !dur.is_empty() {
            q.push(("q_duration", dur.as_str()));
            q.push(("f_subtitle_length", dur.as_str()));
            q.push(("f_subtitle_length_max_deviation", "4"));
        }
        let v = get(ep, "macro.subtitles.get", &q)?;
        match status(&v) {
            // Токен истёк — берём новый и пробуем ещё раз.
            401 if attempt == 0 => {
                drop_token();
                continue;
            }
            200 => match denied(&v) {
                None => return parse_macro(&v, artist, title).map_err(Hard),
                Some((401, hint)) if attempt == 0 && hint != "captcha" => {
                    drop_token();
                    continue;
                }
                Some((st, hint)) => {
                    drop_token();
                    return Err(Hard(denied_text(st, &hint)));
                }
            },
            404 => return Ok(None),
            st => {
                drop_token();
                let hint = v.pointer("/message/header/hint").and_then(Value::as_str).unwrap_or("");
                return Err(Hard(denied_text(st, hint)));
            }
        }
    }
    Err(Hard(crate::desktop::l("не дал доступ", "access denied").into()))
}

/// Поиск текста. Выключен удалённо — тихо `Ok(None)`, на паузе — ошибка с причиной последнего сбоя.
pub fn find(artist: &str, title: &str, duration: f64) -> Result<Option<(String, bool)>, String> {
    let (off, paused, reason) =
        with(|s| (s.enabled == Some(false), s.until > now_secs(), s.reason.clone()));
    if title.trim().is_empty() || off {
        return Ok(None);
    }
    if paused {
        return Err(format!("Musixmatch: {reason}"));
    }
    let eps = endpoints();
    let start = with(|s| s.ep) % eps.len();
    let mut last = String::new();
    for k in 0..eps.len() {
        let i = (start + k) % eps.len();
        match search(&eps[i], artist, title, duration) {
            Ok(r) => {
                succeeded(i);
                return Ok(r);
            }
            Err(Hard(e)) => {
                drop_token();
                last = e;
            }
        }
    }
    failed(&last);
    Err(format!("Musixmatch: {last}"))
}

#[derive(Serialize)]
pub struct MxmStatus {
    /// "ok" | "paused" | "off" (выключен удалённо)
    state: String,
    reason: String,
    until: u64,
    fails: u32,
    note: String,
}

fn snapshot() -> MxmStatus {
    with(|s| MxmStatus {
        state: if s.enabled == Some(false) {
            "off"
        } else if s.until > now_secs() {
            "paused"
        } else {
            "ok"
        }
        .into(),
        reason: s.reason.clone(),
        until: s.until,
        fails: s.fails,
        note: s.note.clone(),
    })
}

#[tauri::command]
pub fn mxm_status() -> MxmStatus {
    snapshot()
}

/// «Проверить сейчас»: свежая удалённая настройка, снятие паузы и пробный запрос ко всем адресам.
#[tauri::command]
pub async fn mxm_check() -> Result<MxmStatus, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _ = refresh_remote();
        if with(|s| s.enabled) == Some(false) {
            return snapshot();
        }
        drop_token();
        let eps = endpoints();
        let mut last = String::new();
        for (i, ep) in eps.iter().enumerate() {
            match token(ep) {
                Ok(_) => {
                    succeeded(i);
                    return snapshot();
                }
                Err(Hard(e)) => last = e,
            }
        }
        // Проверка не удалась: пауза, но без наращивания счётчика.
        with(|s| {
            s.until = now_secs() + pause_for(s.fails.max(1));
            s.reason = last;
        });
        save();
        snapshot()
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn zero_token_is_refusal() {
        assert!(fake_token(&"0".repeat(56)));
        assert!(fake_token("") && fake_token("UpgradeOnlyUpgradeOnly"));
        assert!(!fake_token("2001a0b0c0"));
    }

    #[test]
    fn plain_cut() {
        assert_eq!(
            plain("a\nb\n...\n\n******* This Lyrics is NOT for Commercial use *******\n(1)"),
            "a\nb"
        );
    }

    #[test]
    fn backoff() {
        assert_eq!(pause_for(1), 600);
        assert_eq!(pause_for(2), 3600);
        assert_eq!(pause_for(9), 86400);
    }

    #[test]
    fn remote_config() {
        let v = json!({"musixmatch": {"enabled": false, "note": "сломался", "endpoints": [
            {"host": "https://apic2.musixmatch.com/ws/1.1/", "app_id": "web-desktop-app-v2.0"},
            {"host": "http://apic.musixmatch.com/ws/1.1/", "app_id": "x"},
            {"host": "https://evil.com/musixmatch.com/", "app_id": "x"},
            {"host": "https://musixmatch.com.evil.com/", "app_id": "x"},
            {"host": "https://apic.musixmatch.com/ws/1.1/", "app_id": "bad id"}
        ]}});
        let (en, eps, note) = parse_remote(&v).unwrap();
        assert_eq!(en, Some(false));
        assert_eq!(note, "сломался");
        assert_eq!(eps.len(), 1);
        assert_eq!(eps[0].app_id, "web-desktop-app-v2.0");
        assert!(parse_remote(&json!({"other": 1})).is_none());
    }

    #[test]
    fn macro_shape() {
        // Формат сменился — это сбой, а не «не найдено».
        assert!(parse_macro(&json!({"message": {"body": {}}}), "a", "x").is_err());
        let nf = json!({"message": {"body": {"macro_calls": {"matcher.track.get": {"message": {"body": ""}}}}}});
        assert_eq!(parse_macro(&nf, "a", "x").unwrap(), None);
        assert!(same_artist("Кино", "Kino")); // другой алфавит сравнить нельзя
        assert!(same_artist("Queen feat. X", "queen") && !same_artist("Drake", "Queen"));
        // Отказ внутри успешного ответа — сбой, 404 — «не найдено».
        let inner = |st: u64, hint: &str| json!({"message": {"body": {"macro_calls": {"matcher.track.get":
            {"message": {"header": {"status_code": st, "hint": hint}, "body": ""}}}}}});
        assert_eq!(denied(&inner(401, "captcha")), Some((401, "captcha".into())));
        assert_eq!(denied(&inner(404, "")), None);
        assert_eq!(denied(&inner(200, "")), None);
    }
}
