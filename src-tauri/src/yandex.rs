//! Яндекс Музыка (1.29): онлайн-дополнение, включается кнопкой в настройках.
//!
//! API неофициальный (тот же, что у приложений Яндекса): может измениться без предупреждения.
//! Вход — OAuth Device Flow: Glow показывает код, пользователь подтверждает его на ya.ru/device
//! своим аккаунтом. Токен хранится только здесь, в `yandex.json` папки данных, и не уходит в
//! интерфейс. Музыка не сохраняется на диск: трек идёт потоком в память и сразу в звуковое ядро
//! (путь `ym:<id>:<альбом>`), зашифрованные файлы не берём.

use std::collections::VecDeque;
use std::fs;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::Duration;

use base64::Engine as _;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::Sha256;
use tauri::AppHandle;

const API: &str = "https://api.music.yandex.net";
const OAUTH: &str = "https://oauth.yandex.ru";
// Публичные данные OAuth-клиента приложения Яндекс Музыки для Android (Device Flow).
const CLIENT_ID: &str = "23cabbbdc6cd418abb4b39c32c41195d";
const CLIENT_SECRET: &str = "53bc75238f0c4d08a118e51fe9203300";
const APP_CLIENT: &str = "YandexMusicAndroid/24023621";
// Подпись запроса get-file-info: ключ привязан к заголовку настольного клиента.
const FILE_SIGN_KEY: &str = "kzqU4XhfCaY6B6JTHODeq5";
const FILE_CLIENT: &str = "YandexMusicDesktopAppWindows/5.95.0";
// Соль прямой ссылки старого способа (download-info, MP3).
const MP3_SALT: &str = "XGRlBW9FXlekgbPrRHuSiA";
/// Глава папки у треков Яндекса в медиатеке Glow.
pub const PREFIX: &str = "ym:";

#[derive(Serialize, Deserialize, Clone, Default)]
struct Auth {
    token: String,
    uid: u64,
    login: String,
    name: String,
    plus: bool,
}

static DIR: OnceLock<PathBuf> = OnceLock::new();
static AUTH: Mutex<Option<Auth>> = Mutex::new(None);
/// Качество: lossless, hq или nq (настройка «Качество Яндекс Музыки»).
static QUALITY: Mutex<String> = Mutex::new(String::new());

pub fn init(app: &AppHandle) {
    let dir = crate::data_dir(app);
    let auth = fs::read(dir.join("yandex.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Auth>(&b).ok())
        .filter(|a| !a.token.is_empty());
    *AUTH.lock().unwrap_or_else(|e| e.into_inner()) = auth;
    let _ = DIR.set(dir);
}

fn save(auth: Option<&Auth>) {
    let Some(dir) = DIR.get() else { return };
    let f = dir.join("yandex.json");
    match auth {
        Some(a) => {
            if let Ok(b) = serde_json::to_vec(a) {
                let _ = fs::write(f, b);
            }
        }
        None => {
            let _ = fs::remove_file(f);
        }
    }
}

fn auth() -> Result<Auth, String> {
    AUTH.lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
        .ok_or_else(|| "Войди в Яндекс Музыку".to_string())
}

fn agent() -> ureq::Agent {
    // 1.34: через «Прокси для онлайн-функций», если он задан.
    static A: crate::proxy::Cached = crate::proxy::Cached::new();
    A.get(|b| {
        b.timeout_connect(Duration::from_secs(8))
            .timeout_read(Duration::from_secs(20))
            .user_agent("Glow")
            .build()
    })
}

/// Запрос к API: ответ — поле `result`. 401 — токен больше не действует.
fn call(req: ureq::Request, body: Option<Body>) -> Result<Value, String> {
    let token = auth()?.token;
    let req = req
        .set("Authorization", &format!("OAuth {token}"))
        .set("Accept-Language", "ru");
    let req = if req.header("X-Yandex-Music-Client").is_none() {
        req.set("X-Yandex-Music-Client", APP_CLIENT)
    } else {
        req
    };
    let res = match body {
        None => req.call(),
        Some(Body::Form(f)) => {
            let pairs: Vec<(&str, &str)> = f.iter().map(|(k, v)| (*k, v.as_str())).collect();
            req.send_form(&pairs)
        }
        Some(Body::Json(j)) => req.send_json(j),
    };
    match res {
        Ok(r) => {
            let v: Value = r.into_json().map_err(|e| e.to_string())?;
            Ok(v.get("result").cloned().unwrap_or(v))
        }
        Err(ureq::Error::Status(401, _)) | Err(ureq::Error::Status(403, _)) => {
            Err("Яндекс не принял вход — войди заново".into())
        }
        Err(ureq::Error::Status(code, r)) => {
            let t = r.into_string().unwrap_or_default();
            Err(format!(
                "Яндекс Музыка: ошибка {code} {}",
                t.chars().take(160).collect::<String>()
            ))
        }
        Err(e) => Err(format!("Нет связи с Яндекс Музыкой: {e}")),
    }
}

enum Body {
    Form(Vec<(&'static str, String)>),
    Json(Value),
}

fn get(path: &str, query: &[(&str, &str)]) -> Result<Value, String> {
    let mut r = agent().get(&format!("{API}{path}"));
    for (k, v) in query {
        r = r.query(k, v);
    }
    call(r, None)
}

fn post_form(path: &str, form: Vec<(&'static str, String)>) -> Result<Value, String> {
    call(
        agent().post(&format!("{API}{path}")),
        Some(Body::Form(form)),
    )
}

fn post_json(path: &str, j: Value) -> Result<Value, String> {
    call(agent().post(&format!("{API}{path}")), Some(Body::Json(j)))
}

fn now_iso() -> String {
    // Время в формате ISO 8601 (UTC) без внешних крейтов.
    let s = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let ms = s.subsec_millis();
    let secs = s.as_secs() as i64;
    let (d, rem) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    let (y, m, dd) = civil(d);
    format!(
        "{y:04}-{m:02}-{dd:02}T{:02}:{:02}:{:02}.{ms:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

/// Дни от 1970-01-01 → (год, месяц, день). Алгоритм Говарда Хиннанта.
fn civil(z: i64) -> (i64, u32, u32) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    (y, m, d)
}

// ---------- Вход ----------

#[derive(Serialize)]
pub struct Status {
    on: bool,
    login: String,
    name: String,
    plus: bool,
}

fn status_of(a: Option<&Auth>) -> Status {
    match a {
        Some(a) => Status {
            on: true,
            login: a.login.clone(),
            name: a.name.clone(),
            plus: a.plus,
        },
        None => Status {
            on: false,
            login: String::new(),
            name: String::new(),
            plus: false,
        },
    }
}

#[tauri::command]
pub fn ym_status() -> Status {
    status_of(AUTH.lock().unwrap_or_else(|e| e.into_inner()).as_ref())
}

#[derive(Serialize)]
pub struct DeviceCode {
    device_code: String,
    user_code: String,
    url: String,
    expires_in: u64,
    interval: u64,
}

/// Шаг 1 входа: код, который пользователь подтверждает на странице Яндекса.
#[tauri::command]
pub async fn ym_login_start() -> Result<DeviceCode, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let dev: String = format!(
            "glow{:x}",
            md5::compute(format!("{:?}", std::time::SystemTime::now()))
        )
        .chars()
        .take(16)
        .collect();
        let r = agent()
            .post(&format!("{OAUTH}/device/code"))
            .send_form(&[
                ("client_id", CLIENT_ID),
                ("device_id", &dev),
                ("device_name", "Glow"),
            ])
            .map_err(|e| format!("Не удалось начать вход: {e}"))?;
        let v: Value = r.into_json().map_err(|e| e.to_string())?;
        let s = |k: &str| v[k].as_str().unwrap_or("").to_string();
        if s("user_code").is_empty() {
            return Err("Яндекс не выдал код входа".into());
        }
        let mut url = s("verification_url");
        if url.is_empty() {
            url = "https://ya.ru/device".into();
        }
        Ok(DeviceCode {
            device_code: s("device_code"),
            user_code: s("user_code"),
            url,
            expires_in: v["expires_in"].as_u64().unwrap_or(300),
            interval: v["interval"].as_u64().unwrap_or(5).max(2),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Шаг 2: опрос. None — пользователь ещё не подтвердил.
#[tauri::command]
pub async fn ym_login_poll(device_code: String) -> Result<Option<Status>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let r = agent().post(&format!("{OAUTH}/token")).send_form(&[
            ("grant_type", "device_code"),
            ("code", &device_code),
            ("client_id", CLIENT_ID),
            ("client_secret", CLIENT_SECRET),
        ]);
        let v: Value = match r {
            Ok(r) => r.into_json().map_err(|e| e.to_string())?,
            Err(ureq::Error::Status(_, r)) => {
                let v: Value = r.into_json().unwrap_or(Value::Null);
                let err = v["error"].as_str().unwrap_or("");
                if err == "authorization_pending" || err == "slow_down" {
                    return Ok(None);
                }
                return Err(match err {
                    "expired_token" => "Код устарел — начни вход заново".into(),
                    "access_denied" => "Вход отменён".into(),
                    _ => format!("Вход не удался: {err}"),
                });
            }
            Err(e) => return Err(format!("Нет связи с Яндексом: {e}")),
        };
        let token = v["access_token"].as_str().unwrap_or("").to_string();
        if token.is_empty() {
            return Ok(None);
        }
        *AUTH.lock().unwrap_or_else(|e| e.into_inner()) = Some(Auth {
            token,
            ..Default::default()
        });
        let a = refresh_account()?;
        Ok(Some(status_of(Some(&a))))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Имя, uid и подписка — из account/status; сохраняется вместе с токеном.
fn refresh_account() -> Result<Auth, String> {
    let v = get("/account/status", &[])?;
    let acc = &v["account"];
    let mut a = auth()?;
    a.uid = acc["uid"].as_u64().unwrap_or(0);
    a.login = acc["login"].as_str().unwrap_or("").to_string();
    a.name = acc["displayName"]
        .as_str()
        .or(acc["fullName"].as_str())
        .unwrap_or("")
        .to_string();
    a.plus = v["plus"]["hasPlus"].as_bool().unwrap_or(false);
    if a.uid == 0 {
        return Err("Яндекс не прислал данные аккаунта".into());
    }
    save(Some(&a));
    *AUTH.lock().unwrap_or_else(|e| e.into_inner()) = Some(a.clone());
    Ok(a)
}

#[tauri::command]
pub fn ym_logout() {
    *AUTH.lock().unwrap_or_else(|e| e.into_inner()) = None;
    save(None);
    CACHE.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

#[tauri::command]
pub fn ym_config(quality: String) {
    *QUALITY.lock().unwrap_or_else(|e| e.into_inner()) = quality;
}

// ---------- Треки, лайки, плейлисты ----------

/// Трек в виде, понятном медиатеке Glow.
fn to_track(t: &Value) -> Option<Value> {
    let id = match &t["id"] {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => return None,
    };
    if t["available"].as_bool() == Some(false) {
        return None;
    }
    let album = t["albums"].get(0).cloned().unwrap_or(Value::Null);
    let album_id = match &album["id"] {
        Value::Number(n) => n.to_string(),
        Value::String(s) => s.clone(),
        _ => String::new(),
    };
    let artists: Vec<&str> = t["artists"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x["name"].as_str()).collect())
        .unwrap_or_default();
    let mut title = t["title"].as_str().unwrap_or("").to_string();
    if let Some(ver) = t["version"].as_str().filter(|v| !v.is_empty()) {
        title = format!("{title} ({ver})");
    }
    let cover = t["coverUri"]
        .as_str()
        .or(album["coverUri"].as_str())
        .map(|c| format!("https://{}", c.replace("%%", "400x400")));
    // 1.34: id исполнителей — для страниц исполнителя и волны по нему.
    let artist_ids: Vec<Value> = t["artists"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|x| Some(json!([num_id(&x["id"])?, x["name"].as_str().unwrap_or("")])))
                .collect()
        })
        .unwrap_or_default();
    let aa: Vec<&str> = album["artists"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x["name"].as_str()).collect())
        .unwrap_or_default();
    Some(json!({
        "path": format!("{PREFIX}{id}{}", if album_id.is_empty() { String::new() } else { format!(":{album_id}") }),
        "ym": id,
        "title": title,
        "artist": artists.join(", "),
        "album": album["title"].as_str().unwrap_or(""),
        "album_artist": aa.join(", "),
        "year": album["year"].as_u64().map(|y| y.to_string()).unwrap_or_default(),
        "genre": album["genre"].as_str().unwrap_or(""),
        "track_no": album["trackPosition"]["index"].as_u64().unwrap_or(0),
        "disc_no": album["trackPosition"]["volume"].as_u64().unwrap_or(0),
        "duration": t["durationMs"].as_f64().unwrap_or(0.0) / 1000.0,
        "cover": cover,
        "ym_album": album_id,
        "ym_artists": artist_ids,
        "folder": "Яндекс Музыка",
        "format": "Яндекс",
        "added": 0,
    }))
}

/// Полные данные треков по списку «id:альбом» (кусками по 200).
fn tracks_by_ids(ids: &[String]) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    for part in ids.chunks(200) {
        let v = post_form(
            "/tracks",
            vec![
                ("track-ids", part.join(",")),
                ("with-positions", "true".into()),
            ],
        )?;
        if let Some(a) = v.as_array() {
            out.extend(a.iter().filter_map(to_track));
        }
    }
    Ok(out)
}

fn id_of(v: &Value) -> Option<String> {
    let id = match &v["id"] {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => return None,
    };
    Some(match &v["albumId"] {
        Value::Number(n) => format!("{id}:{n}"),
        Value::String(s) if !s.is_empty() => format!("{id}:{s}"),
        _ => id,
    })
}

#[tauri::command]
pub async fn ym_likes() -> Result<Vec<Value>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let uid = auth()?.uid;
        let v = get(&format!("/users/{uid}/likes/tracks"), &[])?;
        let ids: Vec<String> = v["library"]["tracks"]
            .as_array()
            .map(|a| a.iter().filter_map(id_of).collect())
            .unwrap_or_default();
        tracks_by_ids(&ids)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ym_playlists() -> Result<Vec<Value>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let uid = auth()?.uid;
        let v = get(&format!("/users/{uid}/playlists/list"), &[])?;
        let mut out = Vec::new();
        for p in v.as_array().cloned().unwrap_or_default() {
            let cover = p["cover"]["uri"]
                .as_str()
                .or(p["cover"]["itemsUri"][0].as_str())
                .or(p["ogImage"].as_str())
                .map(|c| format!("https://{}", c.replace("%%", "400x400")));
            out.push(json!({
                "uid": p["owner"]["uid"].as_u64().unwrap_or(uid),
                "kind": p["kind"].as_u64().unwrap_or(0),
                "title": p["title"].as_str().unwrap_or(""),
                "count": p["trackCount"].as_u64().unwrap_or(0),
                "cover": cover,
            }));
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ym_playlist(uid: u64, kind: u64) -> Result<Vec<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let v = get(
            &format!("/users/{uid}/playlists/{kind}"),
            &[("rich-tracks", "true")],
        )?;
        let mut out = Vec::new();
        let mut missing = Vec::new();
        for it in v["tracks"].as_array().cloned().unwrap_or_default() {
            if it["track"].is_object() {
                if let Some(t) = to_track(&it["track"]) {
                    out.push(t);
                }
            } else if let Some(id) = id_of(&it) {
                missing.push(id);
            }
        }
        if !missing.is_empty() {
            out.extend(tracks_by_ids(&missing)?);
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Лайк трека в Яндексе (сердечко в Glow на треке Яндекса).
#[tauri::command]
pub async fn ym_like(id: String, on: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let uid = auth()?.uid;
        let act = if on { "add-multiple" } else { "remove" };
        post_form(
            &format!("/users/{uid}/likes/tracks/{act}"),
            vec![("track-ids", id)],
        )?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- Поиск, альбомы, исполнители (1.34) ----------

fn num_id(v: &Value) -> Option<String> {
    match v {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        _ => None,
    }
}

fn cover_of(uri: Option<&str>) -> Option<String> {
    uri.filter(|c| !c.is_empty())
        .map(|c| format!("https://{}", c.replace("%%", "400x400")))
}

fn to_album(a: &Value) -> Option<Value> {
    let id = num_id(&a["id"])?;
    let artists: Vec<&str> = a["artists"]
        .as_array()
        .map(|x| x.iter().filter_map(|r| r["name"].as_str()).collect())
        .unwrap_or_default();
    let mut title = a["title"].as_str().unwrap_or("").to_string();
    if let Some(ver) = a["version"].as_str().filter(|v| !v.is_empty()) {
        title = format!("{title} ({ver})");
    }
    Some(json!({
        "id": id,
        "title": title,
        "artist": artists.join(", "),
        "year": a["year"].as_u64().unwrap_or(0),
        "count": a["trackCount"].as_u64().unwrap_or(0),
        "type": a["type"].as_str().unwrap_or(""),
        "cover": cover_of(a["coverUri"].as_str().or(a["ogImage"].as_str())),
    }))
}

fn to_artist(a: &Value) -> Option<Value> {
    let id = num_id(&a["id"])?;
    Some(json!({
        "id": id,
        "name": a["name"].as_str().unwrap_or(""),
        "genres": a["genres"].as_array().map(|g| g.iter().filter_map(|x| x.as_str()).take(3).collect::<Vec<_>>().join(", ")).unwrap_or_default(),
        "cover": cover_of(a["cover"]["uri"].as_str().or(a["ogImage"].as_str())),
    }))
}

fn list_of(v: &Value, f: fn(&Value) -> Option<Value>) -> Vec<Value> {
    v.as_array()
        .map(|a| a.iter().filter_map(f).collect())
        .unwrap_or_default()
}

/// Поиск по каталогу Яндекса: лучший результат, треки, альбомы, исполнители.
#[tauri::command]
pub async fn ym_search(text: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let v = get(
            "/search",
            &[("text", text.as_str()), ("type", "all"), ("page", "0"), ("nocorrect", "false")],
        )?;
        let best = &v["best"];
        let best = match best["type"].as_str().unwrap_or("") {
            "track" => to_track(&best["result"]).map(|x| json!({ "type": "track", "item": x })),
            "album" => to_album(&best["result"]).map(|x| json!({ "type": "album", "item": x })),
            "artist" => to_artist(&best["result"]).map(|x| json!({ "type": "artist", "item": x })),
            _ => None,
        };
        Ok(json!({
            "best": best,
            "tracks": list_of(&v["tracks"]["results"], to_track),
            "albums": list_of(&v["albums"]["results"], to_album),
            "artists": list_of(&v["artists"]["results"], to_artist),
            "fixed": v["misspellCorrected"].as_bool().unwrap_or(false).then(|| v["text"].as_str().unwrap_or("").to_string()),
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Альбом с треками.
#[tauri::command]
pub async fn ym_album(id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !id.bytes().all(|b| b.is_ascii_digit()) {
            return Err("Неверный альбом".to_string());
        }
        let v = get(&format!("/albums/{id}/with-tracks"), &[])?;
        let mut tracks = Vec::new();
        for vol in v["volumes"].as_array().cloned().unwrap_or_default() {
            tracks.extend(list_of(&vol, to_track));
        }
        Ok(json!({ "info": to_album(&v), "tracks": tracks }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Исполнитель: популярные треки и альбомы.
#[tauri::command]
pub async fn ym_artist(id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !id.bytes().all(|b| b.is_ascii_digit()) {
            return Err("Неверный исполнитель".to_string());
        }
        let v = get(&format!("/artists/{id}/brief-info"), &[])?;
        let mut albums = list_of(&v["albums"], to_album);
        // Сборники, где он участвует, — после своих альбомов.
        albums.extend(list_of(&v["alsoAlbums"], to_album));
        Ok(json!({
            "info": to_artist(&v["artist"]),
            "tracks": list_of(&v["popularTracks"], to_track),
            "albums": albums,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- Тексты песен (1.34) ----------

/// Ключ подписи запроса текста (как у приложений Яндекса).
const LYRICS_SIGN_KEY: &str = "p93jhgh689SBReK6ghtw62";

pub fn signed_in() -> bool {
    AUTH.lock().unwrap_or_else(|e| e.into_inner()).is_some()
}

/// Яндекс ответил заглушкой «подключите Плюс»: до этого времени (секунды) тексты у него не просим.
static NO_PLUS_UNTIL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Текст трека Яндекса: сначала синхронный (LRC), иначе обычный.
fn lyrics_of(id: &str) -> Result<Option<(String, bool)>, String> {
    use std::sync::atomic::Ordering::Relaxed;
    for (fmt, synced) in [("LRC", true), ("TEXT", false)] {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        if now < NO_PLUS_UNTIL.load(Relaxed) {
            return Err(crate::net::no_plus().into());
        }
        let ts = now.to_string();
        let mut mac = Hmac::<Sha256>::new_from_slice(LYRICS_SIGN_KEY.as_bytes()).expect("hmac");
        mac.update(format!("{id}{ts}").as_bytes());
        let sign = base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes());
        let Ok(v) = get(
            &format!("/tracks/{id}/lyrics"),
            &[
                ("format", fmt),
                ("timeStamp", ts.as_str()),
                ("sign", sign.as_str()),
            ],
        ) else {
            continue;
        };
        let Some(url) = v["downloadUrl"].as_str() else {
            continue;
        };
        let text = agent()
            .get(url)
            .call()
            .map_err(|e| e.to_string())?
            .into_string()
            .map_err(|e| e.to_string())?;
        if crate::net::is_stub(&text) {
            NO_PLUS_UNTIL.store(now + 6 * 3600, Relaxed);
            return Err(crate::net::no_plus().into());
        }
        if !text.trim().is_empty() {
            return Ok(Some((text, synced)));
        }
    }
    Ok(None)
}

fn loose(s: &str) -> String {
    let s = s.to_lowercase();
    let cut = s.find(|c| c == '(' || c == '[').unwrap_or(s.len());
    s[..cut].chars().filter(|c| c.is_alphanumeric()).collect()
}

/// Треки Яндекса по запросу, у которых есть текст: (id, исполнитель, название, длительность, есть синхронный).
fn lyric_tracks(
    artist: &str,
    title: &str,
) -> Result<Vec<(String, String, String, f64, bool)>, String> {
    let q = format!("{artist} {title}");
    let v = get(
        "/search",
        &[
            ("text", q.trim()),
            ("type", "track"),
            ("page", "0"),
            ("nocorrect", "false"),
        ],
    )?;
    let mut out = Vec::new();
    for t in v["tracks"]["results"]
        .as_array()
        .cloned()
        .unwrap_or_default()
    {
        let li = &t["lyricsInfo"];
        let sync = li["hasAvailableSyncLyrics"].as_bool().unwrap_or(false);
        let text = li["hasAvailableTextLyrics"].as_bool().unwrap_or(false);
        if !sync && !text {
            continue;
        }
        let Some(id) = num_id(&t["id"]) else { continue };
        let artists: Vec<&str> = t["artists"]
            .as_array()
            .map(|a| a.iter().filter_map(|x| x["name"].as_str()).collect())
            .unwrap_or_default();
        out.push((
            id,
            artists.join(", "),
            t["title"].as_str().unwrap_or("").to_string(),
            t["durationMs"].as_f64().unwrap_or(0.0) / 1000.0,
            sync,
        ));
    }
    Ok(out)
}

/// Текст из Яндекс Музыки для любого трека (нужен вход). `id` — если это сам трек Яндекса.
pub fn lyrics_find(
    artist: &str,
    title: &str,
    duration: f64,
    id: Option<&str>,
) -> Result<Option<(String, bool)>, String> {
    if let Some(id) = id {
        return lyrics_of(id);
    }
    let want = loose(title);
    let mut best: Option<(f64, String)> = None;
    for (id, _, t, d, sync) in lyric_tracks(artist, title)? {
        let got = loose(&t);
        if want.is_empty()
            || got.is_empty()
            || !(got == want || got.contains(&want) || want.contains(&got))
        {
            continue;
        }
        if duration > 0.0 && d > 0.0 && (d - duration).abs() > 4.0 {
            continue;
        }
        let score =
            (d - duration).abs() * (duration > 0.0) as u8 as f64 + if sync { 0.0 } else { 100.0 };
        if best.as_ref().map_or(true, |b| score < b.0) {
            best = Some((score, id));
        }
    }
    match best {
        Some((_, id)) => lyrics_of(&id),
        None => Ok(None),
    }
}

/// Варианты для ручного выбора: до 4 треков с текстом.
pub fn lyrics_candidates(artist: &str, title: &str) -> Vec<(String, String, f64, String, bool)> {
    let mut out = Vec::new();
    for (id, a, t, d, _) in lyric_tracks(artist, title)
        .unwrap_or_default()
        .into_iter()
        .take(4)
    {
        if let Ok(Some((text, synced))) = lyrics_of(&id) {
            out.push((a, t, d, text, synced));
        }
    }
    out
}

// ---------- «Моя волна» ----------

#[derive(Serialize)]
pub struct WaveBatch {
    session: String,
    batch: String,
    tracks: Vec<Value>,
}

fn wave_batch(v: &Value, session: Option<String>) -> WaveBatch {
    let tracks = v["sequence"]
        .as_array()
        .map(|a| a.iter().filter_map(|s| to_track(&s["track"])).collect())
        .unwrap_or_default();
    WaveBatch {
        session: v["radioSessionId"]
            .as_str()
            .map(String::from)
            .or(session)
            .unwrap_or_default(),
        batch: v["batchId"].as_str().unwrap_or("").to_string(),
        tracks,
    }
}

/// Новая сессия «Моей волны» (`seed` — по умолчанию user:onyourwave).
#[tauri::command]
pub async fn ym_wave_start(seed: Option<String>) -> Result<WaveBatch, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let seed = seed.unwrap_or_else(|| "user:onyourwave".into());
        let v = post_json(
            "/rotor/session/new",
            json!({ "seeds": [seed], "includeTracksInResponse": true }),
        )?;
        Ok(wave_batch(&v, None))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Следующая партия: `queue` — уже полученные треки («id:альбом»).
#[tauri::command]
pub async fn ym_wave_more(session: String, queue: Vec<String>) -> Result<WaveBatch, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let v = post_json(
            &format!("/rotor/session/{session}/tracks"),
            json!({ "queue": queue }),
        )?;
        Ok(wave_batch(&v, Some(session)))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Отзыв волне: radioStarted, trackStarted, trackFinished, skip, like, dislike.
#[tauri::command]
pub async fn ym_wave_feedback(
    session: String,
    batch: String,
    kind: String,
    track: Option<String>,
    played: Option<f64>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut ev = json!({ "type": kind, "timestamp": now_iso() });
        if let Some(t) = track {
            ev["trackId"] = json!(t);
        }
        if let Some(p) = played {
            ev["totalPlayedSeconds"] = json!(p);
        }
        let mut body = json!({ "event": ev });
        if !batch.is_empty() {
            body["batchId"] = json!(batch);
        }
        post_json(&format!("/rotor/session/{session}/feedback"), body)?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Обложка в папку данных: для цвета свечения нужна картинка без ограничений CORS.
#[tauri::command]
pub async fn ym_cover(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !url.starts_with("https://avatars.yandex.net/") {
            return Err("Не обложка Яндекса".into());
        }
        let dir = DIR.get().ok_or("нет папки данных")?.join("ym-covers");
        let f = dir.join(format!("{:x}.jpg", md5::compute(&url)));
        if f.exists() {
            return Ok(f.to_string_lossy().into_owned());
        }
        let r = agent().get(&url).call().map_err(|e| e.to_string())?;
        let mut b = Vec::new();
        r.into_reader()
            .take(4 << 20)
            .read_to_end(&mut b)
            .map_err(|e| e.to_string())?;
        let _ = fs::create_dir_all(&dir);
        // Кэш обложек не растёт без конца: больше 500 файлов — чистим.
        if fs::read_dir(&dir).map(|d| d.count()).unwrap_or(0) > 500 {
            let _ = fs::remove_dir_all(&dir);
            let _ = fs::create_dir_all(&dir);
        }
        fs::write(&f, b).map_err(|e| e.to_string())?;
        Ok(f.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- Поток звука ----------

/// Путь `ym:<id>[:альбом]` → id трека.
pub fn track_id(path: &str) -> Option<&str> {
    let rest = path.strip_prefix(PREFIX)?;
    let id = rest.split(':').next()?;
    (!id.is_empty() && id.bytes().all(|b| b.is_ascii_digit())).then_some(id)
}

pub fn is_ym(path: &str) -> bool {
    path.starts_with(PREFIX)
}

fn sign_file_info(ts: &str, id: &str, quality: &str, codecs: &str, transport: &str) -> String {
    let msg = format!("{ts}{id}{quality}{}{transport}", codecs.replace(',', ""));
    let mut mac = Hmac::<Sha256>::new_from_slice(FILE_SIGN_KEY.as_bytes()).expect("hmac");
    mac.update(msg.as_bytes());
    let mut s = base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes());
    s.pop(); // Яндекс ждёт подпись без последнего «=».
    s
}

/// Ссылка на файл и расширение для декодера. Только незашифрованные файлы (transport raw).
fn stream_url(id: &str) -> Result<(String, &'static str), String> {
    let quality = {
        let q = QUALITY.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if q.is_empty() {
            "lossless".to_string()
        } else {
            q
        }
    };
    // HE-AAC декодер ядра не читает — его не просим.
    let codecs = "flac,flac-mp4,aac-mp4,aac,mp3";
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        .to_string();
    let sign = sign_file_info(&ts, id, &quality, codecs, "raw");
    let req = agent()
        .get(&format!("{API}/get-file-info"))
        .set("X-Yandex-Music-Client", FILE_CLIENT)
        .query("ts", &ts)
        .query("trackId", id)
        .query("quality", &quality)
        .query("codecs", codecs)
        .query("transports", "raw")
        .query("sign", &sign);
    if let Ok(v) = call(req, None) {
        let d = &v["downloadInfo"];
        let url = d["url"]
            .as_str()
            .or(d["urls"][0].as_str())
            .unwrap_or("")
            .to_string();
        let raw = d["transport"].as_str().unwrap_or("raw") == "raw"
            && d["key"].as_str().map_or(true, |k| k.is_empty());
        let ext = match d["codec"].as_str().unwrap_or("") {
            "flac" => Some("flac"),
            "mp3" => Some("mp3"),
            "aac" => Some("aac"),
            "flac-mp4" | "aac-mp4" => Some("mp4"),
            _ => None,
        };
        if let (true, true, Some(ext)) = (raw, !url.is_empty(), ext) {
            return Ok((url, ext));
        }
    }
    // Запасной путь: MP3 через download-info.
    let list = get(&format!("/tracks/{id}/download-info"), &[])?;
    let best = list
        .as_array()
        .into_iter()
        .flatten()
        .filter(|x| x["codec"].as_str() == Some("mp3"))
        .max_by_key(|x| x["bitrateInKbps"].as_u64().unwrap_or(0))
        .ok_or("У этого трека нет файла для прослушивания")?;
    let info_url = best["downloadInfoUrl"]
        .as_str()
        .ok_or("Нет ссылки на файл")?;
    let token = auth()?.token;
    let xml = agent()
        .get(info_url)
        .set("Authorization", &format!("OAuth {token}"))
        .call()
        .map_err(|e| e.to_string())?
        .into_string()
        .map_err(|e| e.to_string())?;
    let tag = |n: &str| -> Option<String> {
        let a = xml.find(&format!("<{n}>"))? + n.len() + 2;
        let b = xml[a..].find(&format!("</{n}>"))? + a;
        Some(xml[a..b].to_string())
    };
    let (host, path, ts, s) = (
        tag("host").ok_or("bad xml")?,
        tag("path").ok_or("bad xml")?,
        tag("ts").ok_or("bad xml")?,
        tag("s").ok_or("bad xml")?,
    );
    let sign = format!(
        "{:x}",
        md5::compute(format!("{MP3_SALT}{}{s}", &path[1.min(path.len())..]))
    );
    Ok((format!("https://{host}/get-mp3/{sign}/{ts}{path}"), "mp3"))
}

/// Файл, который ещё качается: читатель ждёт нужные байты.
///
/// 1.34: перемотка вперёд дальше скачанного не ждёт весь файл. Если размер известен, буфер
/// сразу на весь файл, а скачанные куски отмечаются отрезками. Перемотали далеко вперёд —
/// второй запрос с `Range` начинает качать с этого места, основной поток идёт дальше с начала.
struct Buf {
    st: Mutex<BufState>,
    cv: Condvar,
}

struct BufState {
    data: Vec<u8>,
    /// Скачанные отрезки [от, до), по возрастанию, без пересечений.
    have: Vec<(u64, u64)>,
    total: Option<u64>,
    /// Буфер на весь файл (размер известен): можно качать с середины.
    sparse: bool,
    /// Основной поток закончился (весь файл или ошибка).
    done: bool,
    err: Option<String>,
    url: String,
    /// Сервер отдаёт куски по Range (до первого отказа считаем, что да).
    range_ok: bool,
    /// Запрос «с середины»: поколение, откуда начат, докуда дошёл.
    jump: Option<(u64, u64, u64)>,
    gen: u64,
}

/// Дальше этого от скачанного — качать с нового места, а не ждать.
const AHEAD: u64 = 768 * 1024;
/// Больше — не держим буфер на весь файл (качаем по порядку, как раньше).
const SPARSE_MAX: u64 = 600 << 20;

impl BufState {
    /// Сколько байт подряд есть с места `pos`.
    fn avail(&self, pos: u64) -> u64 {
        self.have
            .iter()
            .find(|(a, b)| *a <= pos && pos < *b)
            .map_or(0, |(_, b)| b - pos)
    }

    /// Докуда скачано от начала файла.
    fn front(&self) -> u64 {
        self.have
            .first()
            .filter(|(a, _)| *a == 0)
            .map_or(0, |(_, b)| *b)
    }

    fn mark(&mut self, a: u64, b: u64) {
        if a >= b {
            return;
        }
        self.have.push((a, b));
        self.have.sort_unstable();
        let mut out: Vec<(u64, u64)> = Vec::with_capacity(self.have.len());
        for &(x, y) in &self.have {
            match out.last_mut() {
                Some(l) if x <= l.1 => l.1 = l.1.max(y),
                _ => out.push((x, y)),
            }
        }
        self.have = out;
    }

    fn write(&mut self, off: u64, bytes: &[u8]) {
        if self.sparse {
            let end = (off + bytes.len() as u64).min(self.data.len() as u64);
            if off >= end {
                return;
            }
            let n = (end - off) as usize;
            self.data[off as usize..end as usize].copy_from_slice(&bytes[..n]);
            self.mark(off, end);
        } else {
            self.data.extend_from_slice(bytes);
            let len = self.data.len() as u64;
            self.mark(0, len);
        }
    }

    /// Всё ли уже есть с места `pos` до конца.
    fn covered_to_end(&self, pos: u64) -> bool {
        self.total
            .map_or(false, |t| pos >= t || self.avail(pos) >= t - pos)
    }
}

/// Последние треки в памяти: повтор, волна перемотки и следующий трек не качаются заново.
static CACHE: Mutex<VecDeque<(String, Arc<Buf>, &'static str)>> = Mutex::new(VecDeque::new());
const CACHE_N: usize = 4;

fn fetch(id: &str) -> Result<(Arc<Buf>, &'static str), String> {
    {
        let c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, b, ext)) = c
            .iter()
            .find(|(k, b, _)| k == id && b.st.lock().map_or(false, |s| s.err.is_none()))
        {
            return Ok((b.clone(), ext));
        }
    }
    let (url, ext) = stream_url(id)?;
    let resp = agent()
        .get(&url)
        .timeout(Duration::from_secs(600))
        .call()
        .map_err(|e| format!("Яндекс не отдал трек: {e}"))?;
    let total = resp
        .header("Content-Length")
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|t| *t > 0);
    let sparse = total.map_or(false, |t| t <= SPARSE_MAX);
    let buf = Arc::new(Buf {
        st: Mutex::new(BufState {
            data: if sparse {
                vec![0u8; total.unwrap_or(0) as usize]
            } else {
                Vec::with_capacity(total.unwrap_or(8 << 20).min(200 << 20) as usize)
            },
            have: Vec::new(),
            total,
            sparse,
            done: false,
            err: None,
            url,
            range_ok: true,
            jump: None,
            gen: 0,
        }),
        cv: Condvar::new(),
    });
    let b2 = buf.clone();
    std::thread::spawn(move || {
        let mut r = resp.into_reader();
        let mut chunk = vec![0u8; 64 * 1024];
        let mut off = 0u64;
        loop {
            match r.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    let mut s = b2.st.lock().unwrap_or_else(|e| e.into_inner());
                    s.write(off, &chunk[..n]);
                    off += n as u64;
                    // Дальше всё уже скачал запрос «с середины» — основной поток не нужен.
                    let stop = s.sparse && s.covered_to_end(off);
                    drop(s);
                    b2.cv.notify_all();
                    if stop {
                        break;
                    }
                }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => {
                    b2.st.lock().unwrap_or_else(|e| e.into_inner()).err = Some(e.to_string());
                    break;
                }
            }
        }
        let mut s = b2.st.lock().unwrap_or_else(|e| e.into_inner());
        s.done = true;
        if !s.sparse {
            s.total = Some(s.data.len() as u64);
        }
        drop(s);
        b2.cv.notify_all();
    });
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    c.retain(|(k, _, _)| k != id);
    c.push_back((id.to_string(), buf.clone(), ext));
    while c.len() > CACHE_N {
        c.pop_front();
    }
    Ok((buf, ext))
}

/// Качать с места `start` (Range), пока не упрёмся в скачанное или не начнут новый прыжок.
fn jump(buf: Arc<Buf>, start: u64, gen: u64, url: String) {
    std::thread::spawn(move || {
        let fail = |buf: &Buf, range: bool| {
            let mut s = buf.st.lock().unwrap_or_else(|e| e.into_inner());
            if range {
                s.range_ok = false;
            }
            if s.jump.map_or(false, |j| j.0 == gen) {
                s.jump = None;
            }
            drop(s);
            buf.cv.notify_all();
        };
        let resp = match agent()
            .get(&url)
            .set("Range", &format!("bytes={start}-"))
            .timeout(Duration::from_secs(600))
            .call()
        {
            Ok(r) if r.status() == 206 => r,
            Ok(_) => return fail(&buf, true),
            Err(_) => return fail(&buf, false),
        };
        let mut r = resp.into_reader();
        let mut chunk = vec![0u8; 64 * 1024];
        let mut off = start;
        loop {
            match r.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    let mut s = buf.st.lock().unwrap_or_else(|e| e.into_inner());
                    if s.gen != gen {
                        return; // начали новый прыжок — этот больше не нужен
                    }
                    // Упёрлись в уже скачанное (догнал основной поток) — хватит.
                    let caught = s.avail(off) >= n as u64 && off > start;
                    s.write(off, &chunk[..n]);
                    off += n as u64;
                    if let Some(j) = s.jump.as_mut() {
                        j.2 = off;
                    }
                    drop(s);
                    buf.cv.notify_all();
                    if caught {
                        break;
                    }
                }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        fail(&buf, false);
    });
}

pub struct Stream {
    buf: Arc<Buf>,
    pos: u64,
}

impl Stream {
    /// Ждать, пока на месте `pos` появятся байты (или это конец файла).
    fn wait_at(&self, pos: u64) -> io::Result<()> {
        let mut s = self.buf.st.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            if s.avail(pos) > 0 || s.total.map_or(false, |t| pos >= t) {
                return Ok(());
            }
            if !s.sparse && s.done {
                return match &s.err {
                    Some(e) if (s.data.len() as u64) <= pos => {
                        Err(io::Error::new(io::ErrorKind::Other, e.clone()))
                    }
                    _ => Ok(()),
                };
            }
            if s.sparse {
                // Далеко впереди скачанного (или основной поток уже встал) — качать отсюда.
                let far = pos > s.front() + AHEAD || s.done;
                let served = s
                    .jump
                    .map_or(false, |(_, a, b)| pos >= a && pos <= b + AHEAD);
                if far && !served {
                    if !s.range_ok {
                        if s.done {
                            let e = s.err.clone().unwrap_or_else(|| "поток прервался".into());
                            return Err(io::Error::new(io::ErrorKind::Other, e));
                        }
                    } else {
                        s.gen += 1;
                        let start = pos & !0xFFFF;
                        s.jump = Some((s.gen, start, start));
                        jump(self.buf.clone(), start, s.gen, s.url.clone());
                    }
                }
            }
            let (g, t) = self
                .buf
                .cv
                .wait_timeout(s, Duration::from_secs(30))
                .unwrap_or_else(|e| e.into_inner());
            s = g;
            if t.timed_out() && s.avail(pos) == 0 && !s.total.map_or(false, |t| pos >= t) {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "Яндекс Музыка: поток остановился",
                ));
            }
        }
    }

    /// Размер файла: если сервер его не сказал — ждать конца загрузки.
    fn total(&self) -> io::Result<u64> {
        let mut s = self.buf.st.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            if let Some(t) = s.total {
                return Ok(t);
            }
            if s.done {
                return Ok(s.data.len() as u64);
            }
            s = self
                .buf
                .cv
                .wait_timeout(s, Duration::from_secs(30))
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
    }
}

impl Read for Stream {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if out.is_empty() {
            return Ok(0);
        }
        self.wait_at(self.pos)?;
        let s = self.buf.st.lock().unwrap_or_else(|e| e.into_inner());
        let n = (s.avail(self.pos) as usize).min(out.len());
        if n == 0 {
            return Ok(0);
        }
        let a = self.pos as usize;
        out[..n].copy_from_slice(&s.data[a..a + n]);
        self.pos += n as u64;
        Ok(n)
    }
}

impl Seek for Stream {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let p = match to {
            SeekFrom::Start(p) => p as i64,
            SeekFrom::Current(d) => self.pos as i64 + d,
            SeekFrom::End(d) => self.total()? as i64 + d,
        };
        if p < 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "seek < 0"));
        }
        self.pos = p as u64;
        Ok(self.pos)
    }
}

impl symphonia::core::io::MediaSource for Stream {
    fn is_seekable(&self) -> bool {
        true
    }
    fn byte_len(&self) -> Option<u64> {
        self.buf.st.lock().unwrap_or_else(|e| e.into_inner()).total
    }
}

/// Открыть трек Яндекса для декодера: поток и расширение (подсказка формата).
pub fn open(path: &str) -> Result<(Stream, &'static str), String> {
    let id = track_id(path).ok_or("Неверный трек Яндекса")?;
    let (buf, ext) = fetch(id)?;
    Ok((Stream { buf, pos: 0 }, ext))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_and_dates() {
        assert_eq!(track_id("ym:123:456"), Some("123"));
        assert_eq!(track_id("ym:77"), Some("77"));
        assert_eq!(track_id("ym:abc"), None);
        assert_eq!(track_id("C:/x.mp3"), None);
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(20438), (2025, 12, 16));
    }

    #[test]
    fn buffer_pieces() {
        let mut s = BufState {
            data: vec![0; 100],
            have: Vec::new(),
            total: Some(100),
            sparse: true,
            done: false,
            err: None,
            url: String::new(),
            range_ok: true,
            jump: None,
            gen: 0,
        };
        s.write(0, &[1; 10]);
        s.write(50, &[2; 10]);
        assert_eq!(s.avail(5), 5);
        assert_eq!(s.avail(20), 0);
        assert_eq!(s.avail(55), 5);
        assert_eq!(s.front(), 10);
        s.write(10, &[3; 40]);
        assert_eq!(s.have, vec![(0, 60)]);
        assert!(!s.covered_to_end(30));
        s.write(60, &[4; 50]);
        assert!(s.covered_to_end(30));
        assert_eq!(s.data[99], 4);
    }

    #[test]
    fn sign_has_no_padding() {
        let s = sign_file_info("1700000000", "123", "lossless", "flac,mp3", "raw");
        assert!(!s.ends_with('='));
        assert_eq!(s.len(), 43);
    }
}
