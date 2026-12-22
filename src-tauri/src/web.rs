//! Glow в браузере телефона (1.35): стрим медиатеки ПК, пульт и общая очередь по QR.
//!
//! Отдельный сервер на своём порту (47632): страница `/` и методы `/glow/v1/…`. Работает,
//! только когда включён пульт, идёт общая очередь или звук выводится на Chromecast/DLNA.
//! Те же методы доступны спаренному телефону через сервер синхронизации (docs/SYNC-PROTOCOL.md).
//!
//! Роли: хозяин (пульт, вся медиатека, стрим) и гость (видит очередь, ищет и предлагает
//! треки). Пути файлов наружу не уходят — только id.

use std::collections::HashMap;
use std::fs;
use std::io::{self, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::audio::wavout::WavOut;
use crate::sync::{
    ask_js, err_json, lan_ips, new_token, pc_name, qr_svg, read_head, read_json, send_head,
    send_json, track_id, Req,
};
use crate::Track;

const DEFAULT_PORT: u16 = 47632;
/// Одновременных соединений: телефоны держат по одному-два, остальное — чужой шум в сети.
const MAX_CONN: usize = 96;
/// Сколько держать запрос состояния, если ничего не меняется.
const POLL: Duration = Duration::from_secs(25);

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role {
    Owner,
    Guest,
}

/// Состояние плеера, которое интерфейс отдаёт телефонам.
struct Player {
    ver: u64,
    doc: Value,
    at: Instant,
    /// Треки очереди: id → (путь, обложка). Нужны и для треков не из медиатеки (Яндекс).
    known: HashMap<String, (String, String)>,
}

/// Файл, отданный Chromecast или DLNA по случайному имени.
#[derive(Clone)]
pub struct CastFile {
    pub path: String,
    pub duration: f64,
    pub mime: String,
    /// Перекодировать в WAV на лету.
    pub wav: bool,
    pub cover: String,
}

/// Медиатека, разобранная один раз на каждое изменение library.json.
struct Index {
    stamp: (Option<SystemTime>, u64),
    tracks: Vec<Track>,
    by_id: HashMap<String, usize>,
}

static REMOTE: AtomicBool = AtomicBool::new(false);
static CASTING: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);
static GEN: AtomicU64 = AtomicU64::new(0);
static CONNS: AtomicUsize = AtomicUsize::new(0);
static PORT: Mutex<u16> = Mutex::new(0);
/// Ключ гостей: пустой — общей очереди нет. Новый на каждый запуск.
static PARTY: Mutex<String> = Mutex::new(String::new());
static PLAYER: Mutex<Option<Player>> = Mutex::new(None);
static CHANGED: Condvar = Condvar::new();
static INDEX: Mutex<Option<Arc<Index>>> = Mutex::new(None);
static CAST: Mutex<Vec<(String, CastFile)>> = Mutex::new(Vec::new());
static RATE: Mutex<Vec<(IpAddr, Instant, u32)>> = Mutex::new(Vec::new());
/// Запуск и остановка — по одному.
static SWITCH: Mutex<()> = Mutex::new(());

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

// ---------- Ключ и порт ----------

fn config_path(app: &AppHandle) -> PathBuf {
    crate::data_dir(app).join("web.json")
}

/// (ключ хозяина, порт). Ключ создаётся при первом обращении.
fn config(app: &AppHandle) -> (String, u16) {
    let v: Value = fs::read(config_path(app))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(Value::Null);
    let port = v["port"]
        .as_u64()
        .map_or(DEFAULT_PORT, |p| p as u16)
        .max(1024);
    match v["token"].as_str() {
        Some(t) if t.len() >= 16 => (t.to_string(), port),
        _ => {
            let t = new_token();
            save_config(app, &t, port);
            (t, port)
        }
    }
}

fn save_config(app: &AppHandle, token: &str, port: u16) {
    let doc = json!({ "token": token, "port": port });
    let _ = fs::write(config_path(app), doc.to_string());
}

// ---------- Медиатека ----------

fn index(app: &AppHandle) -> Arc<Index> {
    let md = fs::metadata(crate::data_dir(app).join("library.json")).ok();
    let stamp = (
        md.as_ref().and_then(|m| m.modified().ok()),
        md.map_or(0, |m| m.len()),
    );
    let mut g = lock(&INDEX);
    if let Some(i) = &*g {
        if i.stamp == stamp {
            return i.clone();
        }
    }
    let tracks = crate::load_cache(app);
    let by_id = tracks
        .iter()
        .enumerate()
        .map(|(n, t)| (track_id(&t.path), n))
        .collect();
    let i = Arc::new(Index {
        stamp,
        tracks,
        by_id,
    });
    *g = Some(i.clone());
    i
}

/// Путь по id: из медиатеки или из текущей очереди.
fn path_of(app: &AppHandle, id: &str) -> Option<String> {
    let ix = index(app);
    if let Some(n) = ix.by_id.get(id) {
        return Some(ix.tracks[*n].path.clone());
    }
    lock(&PLAYER)
        .as_ref()
        .and_then(|p| p.known.get(id))
        .map(|x| x.0.clone())
}

fn cover_of(app: &AppHandle, id: &str) -> Option<String> {
    let ix = index(app);
    if let Some(n) = ix.by_id.get(id) {
        return ix.tracks[*n].cover.clone();
    }
    lock(&PLAYER)
        .as_ref()
        .and_then(|p| p.known.get(id))
        .map(|x| x.1.clone())
        .filter(|c| !c.is_empty())
}

fn tracks_json(app: &AppHandle) -> Value {
    let ix = index(app);
    let list: Vec<Value> = ix
        .tracks
        .iter()
        .map(|t| {
            json!({
                "id": track_id(&t.path), "t": t.title, "a": t.artist, "al": t.album,
                "aa": t.album_artist, "d": t.duration.round(), "n": t.track_no, "ds": t.disc_no,
                "y": t.year, "f": t.format, "ad": t.added, "c": t.cover.is_some(),
            })
        })
        .collect();
    json!({ "tracks": list })
}

// ---------- Состояние плеера ----------

/// Интерфейс прислал новое состояние: пути заменяются на id, ждущие телефоны просыпаются.
#[tauri::command]
pub fn web_state(mut doc: Value) {
    let mut known = HashMap::new();
    let mut hide = |x: &mut Value| {
        let Some(o) = x.as_object_mut() else { return };
        let path = o.remove("p").and_then(|p| p.as_str().map(String::from));
        let cover = o
            .remove("cover")
            .and_then(|p| p.as_str().map(String::from))
            .unwrap_or_default();
        if let Some(path) = path {
            let id = track_id(&path);
            o.insert("id".into(), json!(id));
            o.insert("c".into(), json!(!cover.is_empty()));
            known.insert(id, (path, cover));
        }
    };
    if let Some(t) = doc.get_mut("track") {
        hide(t);
    }
    if let Some(q) = doc.get_mut("queue").and_then(Value::as_array_mut) {
        q.iter_mut().for_each(&mut hide);
    }
    if let Some(q) = doc
        .get_mut("party")
        .and_then(|p| p.get_mut("items"))
        .and_then(Value::as_array_mut)
    {
        q.iter_mut().for_each(&mut hide);
    }
    let mut g = lock(&PLAYER);
    let ver = g.as_ref().map_or(1, |p| p.ver + 1);
    *g = Some(Player {
        ver,
        doc,
        at: Instant::now(),
        known,
    });
    drop(g);
    CHANGED.notify_all();
}

fn player_json(p: &Player) -> Value {
    let mut v = p.doc.clone();
    if let Some(o) = v.as_object_mut() {
        o.insert("v".into(), json!(p.ver));
        // Сколько миллисекунд назад снято время: телефон досчитывает сам.
        o.insert("age".into(), json!(p.at.elapsed().as_millis() as u64));
    }
    v
}

/// Дождаться состояния новее `since` (или вернуть текущее через 25 секунд).
fn wait_player(since: u64) -> Value {
    let end = Instant::now() + POLL;
    let mut g = lock(&PLAYER);
    loop {
        if let Some(p) = &*g {
            if p.ver != since || Instant::now() >= end {
                return player_json(p);
            }
        }
        let left = end.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return json!({ "v": 0 });
        }
        g = CHANGED
            .wait_timeout(g, left)
            .unwrap_or_else(|e| e.into_inner())
            .0;
    }
}

// ---------- Методы ----------

/// Что можно с телефона. Остальное молча не проходит.
const CMDS: [&str; 17] = [
    "play", "pause", "toggle", "next", "prev", "seek", "volume", "mute", "shuffle", "repeat",
    "fav", "tracks", "add", "after", "jump", "remove", "played",
];

/// Публичное имя гостя: по нему видно «мой голос», но нельзя проголосовать за другого.
fn guest_key(secret: &str) -> String {
    crate::hash_bytes(format!("glow-guest:{secret}").as_bytes())
}

/// Не больше 30 действий гостя за 10 секунд с одного адреса.
fn too_fast(ip: IpAddr) -> bool {
    let mut g = lock(&RATE);
    let now = Instant::now();
    g.retain(|x| now.duration_since(x.1) < Duration::from_secs(10));
    match g.iter_mut().find(|x| x.0 == ip) {
        Some(x) => {
            x.2 += 1;
            x.2 > 30
        }
        None => {
            g.push((ip, now, 1));
            false
        }
    }
}

/// Общие методы пульта, стрима и очереди. `None` — такого метода здесь нет.
pub fn api(
    app: &AppHandle,
    r: &mut BufReader<TcpStream>,
    out: &mut TcpStream,
    req: &Req,
    role: Role,
) -> Option<io::Result<()>> {
    let route = req.path.trim_end_matches('/').strip_prefix("/glow/v1/")?;
    let owner = role == Role::Owner;
    let get = matches!(req.method.as_str(), "GET" | "HEAD");
    let res = match route {
        "tracks" if get => {
            let ix = index(app);
            let tag = format!("\"{}-{}\"", ix.stamp.1, ix.tracks.len());
            let stamp = ix
                .stamp
                .0
                .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis());
            let tag = format!("\"{stamp}-{}", &tag[1..]);
            let extra = format!("ETag: {tag}\r\nCache-Control: private, no-cache\r\n");
            if req.headers.get("if-none-match") == Some(&tag) {
                send_head(out, 304, "application/json", 0, &extra)
            } else {
                let body = tracks_json(app).to_string();
                send_head(
                    out,
                    200,
                    "application/json; charset=utf-8",
                    body.len() as u64,
                    &extra,
                )
                .and_then(|_| out.write_all(body.as_bytes()))
            }
        }
        "player" if get => {
            let since = req.query.get("since").and_then(|v| v.parse().ok());
            let mut v = wait_player(since.unwrap_or(u64::MAX));
            if let (Some(o), Some(g)) = (v.as_object_mut(), req.query.get("guest")) {
                o.insert("me".into(), json!(guest_key(g)));
            }
            send_json(out, 200, &v)
        }
        "player" if owner && req.method == "POST" => match read_json(r, req) {
            Some(b) => match player_cmd(app, b) {
                Ok(()) => send_json(out, 200, &json!({ "ok": true })),
                Err(e) => err_json(out, 400, e),
            },
            None => err_json(out, 400, "json"),
        },
        "lists" if owner && get => match ask_js(app, "web-lists", Value::Null) {
            Some(d) => {
                let v = serde_json::from_str(&d).unwrap_or(Value::Null);
                send_json(out, 200, &lists_ids(v))
            }
            None => err_json(out, 503, "busy"),
        },
        "party" if req.method == "POST" => {
            if lock(&PARTY).is_empty() {
                return Some(err_json(out, 403, "party off"));
            }
            if too_fast(req.ip) {
                return Some(err_json(out, 429, "slow down"));
            }
            match read_json(r, req) {
                Some(b) => match party_cmd(app, &b) {
                    Ok(b) => match ask_js(app, "party", b) {
                        Some(d) => {
                            let v = serde_json::from_str(&d).unwrap_or(Value::Null);
                            send_json(out, 200, &v)
                        }
                        None => err_json(out, 503, "busy"),
                    },
                    Err(e) => err_json(out, 400, e),
                },
                None => err_json(out, 400, "json"),
            }
        }
        p if get && p.starts_with("cover/") => match cover_of(app, &p[6..]) {
            Some(c) => send_cover(out, &c, req.method == "HEAD"),
            None => err_json(out, 404, "no cover"),
        },
        p if get && owner && p.starts_with("stream/") => {
            let Some(path) = path_of(app, &p[7..]) else {
                return Some(err_json(out, 404, "no track"));
            };
            let ix = index(app);
            let dur = ix.by_id.get(&p[7..]).map_or(0.0, |n| ix.tracks[*n].duration);
            let wav = req.query.contains_key("wav") || !browser_plays(&path);
            let mime = crate::mime_for(&ext(&path)).unwrap_or("application/octet-stream");
            send_audio(out, req, &path, dur, mime, wav, "")
        }
        _ => return None,
    };
    Some(res)
}

fn ext(path: &str) -> String {
    Path::new(path)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// Телефон сыграет файл сам. Не сыграет (ALAC в m4a) — страница попросит `&wav=1`.
fn browser_plays(path: &str) -> bool {
    !crate::cue::is_cue_path(path)
        && !crate::yandex::is_ym(path)
        && matches!(
            ext(path).as_str(),
            "mp3" | "flac" | "wav" | "ogg" | "oga" | "opus" | "m4a" | "aac" | "webm"
        )
}

fn ids_to_paths(app: &AppHandle, v: &Value) -> Vec<String> {
    v.as_array()
        .map(|a| {
            a.iter()
                .take(20_000)
                .filter_map(|x| path_of(app, x.as_str()?))
                .collect()
        })
        .unwrap_or_default()
}

/// Команда пульта: проверить, заменить id на пути и отдать интерфейсу.
fn player_cmd(app: &AppHandle, b: Value) -> Result<(), &'static str> {
    let cmd = b["cmd"].as_str().unwrap_or("");
    if !CMDS.contains(&cmd) {
        return Err("cmd");
    }
    let mut m = json!({ "cmd": cmd });
    for k in ["value", "index"] {
        if let Some(n) = b[k].as_f64().filter(|n| n.is_finite()) {
            m[k] = json!(n);
        }
    }
    // id трека на этом месте очереди: очередь могла измениться, пока команда летела.
    if let Some(id) = b["id"].as_str() {
        m["path"] = json!(path_of(app, id).ok_or("id")?);
    }
    if b["ids"].is_array() {
        let paths = ids_to_paths(app, &b["ids"]);
        if paths.is_empty() {
            return Err("ids");
        }
        m["paths"] = json!(paths);
    }
    if b["shuffle"].as_bool() == Some(true) {
        m["shuffle"] = json!(true);
    }
    app.emit("web-cmd", m).map_err(|_| "emit")
}

fn party_cmd(app: &AppHandle, b: &Value) -> Result<Value, &'static str> {
    let op = b["op"].as_str().unwrap_or("");
    if !["add", "vote", "unvote", "remove"].contains(&op) {
        return Err("op");
    }
    let guest = b["guest"].as_str().unwrap_or("");
    if guest.len() < 8 || guest.len() > 64 {
        return Err("guest");
    }
    let path = path_of(app, b["id"].as_str().unwrap_or("")).ok_or("id")?;
    let name: String = b["name"]
        .as_str()
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control())
        .take(24)
        .collect();
    Ok(json!({ "op": op, "path": path, "guest": guest_key(guest), "name": name.trim() }))
}

/// Списки интерфейса `[{key, name, icon, paths}]` → `[{…, ids}]`.
fn lists_ids(mut v: Value) -> Value {
    if let Some(a) = v.get_mut("lists").and_then(Value::as_array_mut) {
        for l in a {
            let Some(o) = l.as_object_mut() else { continue };
            let ids: Vec<String> = o
                .remove("paths")
                .and_then(|p| {
                    p.as_array()
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(track_id)).collect())
                })
                .unwrap_or_default();
            o.insert("ids".into(), json!(ids));
        }
    }
    v
}

// ---------- Отдача файлов ----------

fn send_cover(out: &mut TcpStream, path: &str, head: bool) -> io::Result<()> {
    let mime = crate::mime_for(&ext(path)).filter(|m| m.starts_with("image/"));
    let (Some(mime), Ok(mut f)) = (mime, fs::File::open(path)) else {
        return err_json(out, 404, "no cover");
    };
    let len = f.metadata()?.len();
    send_head(
        out,
        200,
        mime,
        len,
        "Cache-Control: private, max-age=86400\r\nAccess-Control-Allow-Origin: *\r\nX-Content-Type-Options: nosniff\r\n",
    )?;
    if !head {
        io::copy(&mut f, out)?;
    }
    out.flush()
}

/// Звук с поддержкой Range: сам файл или WAV, который пересчитывается на лету.
fn send_audio(
    out: &mut TcpStream,
    req: &Req,
    path: &str,
    duration: f64,
    mime: &str,
    wav: bool,
    extra: &str,
) -> io::Result<()> {
    enum Body {
        File(fs::File),
        Wav(Box<WavOut>),
    }
    let (mut body, len, mime) = if wav {
        match WavOut::open(path, duration) {
            Ok(w) => {
                let n = w.total();
                (Body::Wav(Box::new(w)), n, "audio/wav")
            }
            Err(e) => return err_json(out, 404, &e),
        }
    } else {
        let Ok(f) = fs::File::open(path) else {
            return err_json(out, 404, "no file");
        };
        let n = f.metadata()?.len();
        (Body::File(f), n, mime)
    };
    let mut head = format!("Accept-Ranges: bytes\r\nCache-Control: private, no-cache\r\n{extra}");
    let range = req.headers.get("range");
    let (code, start, n) = match range {
        None => (200, 0, len),
        Some(v) => match crate::parse_range(v, len).filter(|(a, b)| a <= b) {
            Some((a, b)) => {
                head.push_str(&format!("Content-Range: bytes {a}-{b}/{len}\r\n"));
                (206, a, b - a + 1)
            }
            None => {
                head.push_str(&format!("Content-Range: bytes */{len}\r\n"));
                return send_head(out, 416, mime, 0, &head);
            }
        },
    };
    if req.method == "HEAD" {
        return send_head(out, code, mime, n, &head);
    }
    match &mut body {
        Body::File(f) => {
            f.seek(SeekFrom::Start(start))?;
            send_head(out, code, mime, n, &head)?;
            io::copy(&mut f.take(n), out)?;
        }
        Body::Wav(w) => {
            if start > 0 {
                w.seek_byte(start).map_err(io::Error::other)?;
            }
            send_head(out, code, mime, n, &head)?;
            // Крупными кусками: пересчёт и так идёт блоками.
            let mut buf = vec![0u8; 64 * 1024];
            let mut left = n;
            while left > 0 {
                let k = w.read(&mut buf[..left.min(64 * 1024) as usize])?;
                if k == 0 {
                    break;
                }
                out.write_all(&buf[..k])?;
                left -= k as u64;
            }
        }
    }
    out.flush()
}

// ---------- Вывод на устройства ----------

/// Отдать файл Chromecast/DLNA. Возвращает случайное имя; помнятся последние шесть.
pub fn cast_publish(f: CastFile) -> String {
    let tok = new_token();
    let mut g = lock(&CAST);
    g.push((tok.clone(), f));
    let extra = g.len().saturating_sub(6);
    g.drain(..extra);
    tok
}

fn serve_cast(out: &mut TcpStream, req: &Req) -> io::Result<()> {
    let mut it = req.path["/cast/".len()..].split('/');
    let (tok, name) = (it.next().unwrap_or(""), it.next().unwrap_or(""));
    let f = lock(&CAST)
        .iter()
        .find(|x| x.0 == tok)
        .map(|x| x.1.clone());
    let Some(f) = f else {
        return err_json(out, 404, "gone");
    };
    if name.starts_with("cover") {
        return send_cover(out, &f.cover, req.method == "HEAD");
    }
    let extra = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Range\r\nAccess-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\ntransferMode.dlna.org: Streaming\r\ncontentFeatures.dlna.org: DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000\r\n";
    if req.method == "OPTIONS" {
        return send_head(out, 200, "text/plain", 0, extra);
    }
    send_audio(out, req, &f.path, f.duration, &f.mime, f.wav, extra)
}

// ---------- Сервер ----------

const CSP: &str = "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-cache\r\n";

fn page(path: &str) -> Option<(&'static str, &'static [u8])> {
    Some(match path {
        "/" | "/index.html" => (
            "text/html; charset=utf-8",
            include_bytes!("../web/index.html"),
        ),
        "/app.js" => (
            "text/javascript; charset=utf-8",
            include_bytes!("../web/app.js"),
        ),
        "/app.css" => ("text/css; charset=utf-8", include_bytes!("../web/app.css")),
        "/icon.png" => ("image/png", include_bytes!("../icons/128x128@2x.png")),
        _ => return None,
    })
}

/// Кто пришёл: по ключу в заголовке или в `?k=` (для `<audio>` и `<img>`).
fn role(app: &AppHandle, req: &Req) -> Option<Role> {
    let key = req
        .headers
        .get("authorization")
        .and_then(|v| v.strip_prefix("Bearer "))
        .or_else(|| req.query.get("k").map(String::as_str))?;
    if key.is_empty() {
        return None;
    }
    if REMOTE.load(Ordering::SeqCst) && key == config(app).0 {
        return Some(Role::Owner);
    }
    (key == *lock(&PARTY)).then_some(Role::Guest)
}

struct Slot;
impl Drop for Slot {
    fn drop(&mut self) {
        CONNS.fetch_sub(1, Ordering::SeqCst);
    }
}

fn serve(app: AppHandle, listener: TcpListener, gen: u64) {
    for conn in listener.incoming() {
        if GEN.load(Ordering::SeqCst) != gen {
            break;
        }
        let Ok(stream) = conn else { continue };
        if CONNS.fetch_add(1, Ordering::SeqCst) >= MAX_CONN {
            CONNS.fetch_sub(1, Ordering::SeqCst);
            continue;
        }
        let slot = Slot;
        let app = app.clone();
        std::thread::spawn(move || {
            let _slot = slot;
            let _ = handle(&app, stream);
        });
    }
}

fn handle(app: &AppHandle, stream: TcpStream) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(20)))?;
    // Пауза на телефоне держит соединение: пусть стоит, но не вечно.
    stream.set_write_timeout(Some(Duration::from_secs(30 * 60)))?;
    let _ = stream.set_nodelay(true);
    let ip = stream.peer_addr()?.ip();
    let mut out = stream.try_clone()?;
    let mut r = BufReader::new(stream);
    let req = read_head(&mut r, ip)?;
    if req.path.starts_with("/cast/") {
        return if matches!(req.method.as_str(), "GET" | "HEAD" | "OPTIONS") {
            serve_cast(&mut out, &req)
        } else {
            err_json(&mut out, 400, "method")
        };
    }
    if !REMOTE.load(Ordering::SeqCst) && lock(&PARTY).is_empty() {
        return err_json(&mut out, 404, "off");
    }
    if let ("GET", Some((mime, body))) = (req.method.as_str(), page(&req.path)) {
        send_head(&mut out, 200, mime, body.len() as u64, CSP)?;
        out.write_all(body)?;
        return out.flush();
    }
    if !req.path.starts_with("/glow/v1/") {
        return err_json(&mut out, 404, "unknown");
    }
    let Some(role) = role(app, &req) else {
        return err_json(&mut out, 401, "bad token");
    };
    if req.path == "/glow/v1/me" {
        let who = if role == Role::Owner { "owner" } else { "guest" };
        return send_json(
            &mut out,
            200,
            &json!({ "role": who, "name": pc_name(), "version": env!("CARGO_PKG_VERSION") }),
        );
    }
    match api(app, &mut r, &mut out, &req, role) {
        Some(res) => res,
        None => err_json(&mut out, 404, "unknown"),
    }
}

/// Запустить или остановить сервер по тому, нужен ли он кому-нибудь.
fn refresh(app: &AppHandle) -> Result<(), String> {
    let _one = lock(&SWITCH);
    let want = REMOTE.load(Ordering::SeqCst)
        || CASTING.load(Ordering::SeqCst)
        || !lock(&PARTY).is_empty();
    if want == RUNNING.load(Ordering::SeqCst) {
        return Ok(());
    }
    if want {
        let (token, port) = config(app);
        let l = TcpListener::bind(("0.0.0.0", port))
            .or_else(|_| TcpListener::bind(("0.0.0.0", 0)))
            .map_err(|e| e.to_string())?;
        let real = l.local_addr().map(|a| a.port()).unwrap_or(port);
        if real != port {
            save_config(app, &token, real);
        }
        *lock(&PORT) = real;
        let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
        RUNNING.store(true, Ordering::SeqCst);
        let a = app.clone();
        std::thread::spawn(move || serve(a, l, gen));
    } else {
        RUNNING.store(false, Ordering::SeqCst);
        GEN.fetch_add(1, Ordering::SeqCst);
        let port = *lock(&PORT);
        let _ =
            TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(300));
    }
    Ok(())
}

/// Сервер для вывода на устройство; возвращает порт.
pub fn cast_server(app: &AppHandle, on: bool) -> Result<u16, String> {
    CASTING.store(on, Ordering::SeqCst);
    if !on {
        lock(&CAST).clear();
    }
    refresh(app)?;
    Ok(*lock(&PORT))
}

// ---------- Команды интерфейса ----------

#[derive(Serialize)]
pub struct Link {
    ip: String,
    url: String,
    qr: String,
}

#[derive(Serialize)]
pub struct Info {
    remote: bool,
    party: bool,
    port: u16,
    name: String,
    /// Ссылки пульта и гостей на каждый адрес ПК в сети, лучший — первый.
    links: Vec<Link>,
    guests: Vec<Link>,
    error: String,
}

fn links(on: bool, port: u16, key: &str, val: &str) -> Vec<Link> {
    if !on {
        return vec![];
    }
    lan_ips()
        .into_iter()
        .map(|ip| {
            let url = format!("http://{ip}:{port}/#{key}={val}");
            Link {
                ip: ip.to_string(),
                qr: qr_svg(&url),
                url,
            }
        })
        .collect()
}

fn info(app: &AppHandle, error: String) -> Info {
    let port = *lock(&PORT);
    let guest = lock(&PARTY).clone();
    let remote = REMOTE.load(Ordering::SeqCst) && error.is_empty();
    let party = !guest.is_empty() && error.is_empty();
    Info {
        remote,
        party,
        port,
        name: pc_name(),
        links: links(remote, port, "k", &config(app).0),
        guests: links(party, port, "p", &guest),
        error,
    }
}

#[tauri::command]
pub async fn web_info(app: AppHandle) -> Info {
    info(&app, String::new())
}

/// Включить пульт и стрим и/или общую очередь. `None` — не менять.
#[tauri::command]
pub async fn web_set(app: AppHandle, remote: Option<bool>, party: Option<bool>) -> Info {
    if let Some(v) = remote {
        REMOTE.store(v, Ordering::SeqCst);
    }
    if let Some(v) = party {
        let mut p = lock(&PARTY);
        if !v {
            p.clear();
        } else if p.is_empty() {
            *p = new_token();
        }
    }
    let err = refresh(&app).err().unwrap_or_default();
    info(&app, err)
}

/// Сменить ключ пульта: старые ссылки и QR перестают работать.
#[tauri::command]
pub async fn web_forget(app: AppHandle) -> Info {
    let port = config(&app).1;
    save_config(&app, &new_token(), port);
    info(&app, String::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn state_hides_paths() {
        web_state(json!({
            "track": { "p": "C:/m/a.mp3", "cover": "C:/c.jpg", "t": "A" },
            "queue": [{ "p": "C:/m/a.mp3", "t": "A" }, { "p": "ym:1", "t": "B" }],
            "party": { "items": [{ "p": "C:/m/b.mp3" }] },
        }));
        let v = wait_player(u64::MAX);
        let s = v.to_string();
        assert!(!s.contains("C:/") && !s.contains("ym:"), "{s}");
        assert_eq!(v["track"]["id"], json!(track_id("C:/m/a.mp3")));
        assert_eq!(v["track"]["c"], json!(true));
        assert_eq!(v["queue"][1]["c"], json!(false));
        assert!(v["v"].as_u64().unwrap() >= 1);
    }

    #[test]
    fn formats_for_browser() {
        assert!(browser_plays("C:/a.FLAC"));
        assert!(!browser_plays("C:/a.ape"));
        assert!(!browser_plays("C:/a.cue|03"));
        assert!(!browser_plays("ym:12:3"));
    }

    #[test]
    fn guest_key_hides_secret() {
        let k = guest_key("secret-secret");
        assert!(!k.contains("secret"));
        assert_eq!(k, guest_key("secret-secret"));
        assert_ne!(k, guest_key("secret-secreT"));
    }

    #[test]
    fn page_files() {
        assert!(page("/").is_some() && page("/app.js").is_some());
        assert!(page("/../lib.rs").is_none());
    }
}
