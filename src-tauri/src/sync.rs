//! Синхронизация ПК и телефона по локальной сети (Glow 2.0, часть ПК).
//!
//! Устройства равны: каждое отдаёт свою медиатеку и принимает файлы по одному
//! и тому же протоколу (docs/SYNC-PROTOCOL.md). Ничего не копируется и не
//! удаляется само — только по команде пользователя с экрана синхронизации.
//!
//! - Сервер ПК: простой HTTP/1.1 на `std::net`, одно соединение — один запрос.
//! - Клиент к телефону: `ureq`.
//! - Скачанное кладём в «Музыка/Glow/Исполнитель/Альбом», чужие папки не трогаем.
//! - Удаление на ПК — только в корзину.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// Версия протокола. Растёт только при несовместимых изменениях.
pub const API: u32 = 1;
const DEFAULT_PORT: u16 = 47631;
const MAX_HEAD: usize = 16 * 1024;
const MAX_JSON: u64 = 4 * 1024 * 1024;
const MAX_FILE: u64 = 4 * 1024 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Peer {
    pub name: String,
    pub host: String,
    pub port: u16,
    pub platform: String,
    pub version: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct Config {
    token: String,
    port: u16,
    peer: Option<Peer>,
}

/// Трек в том виде, в каком устройства показывают его друг другу.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct RTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub duration: f64,
    pub size: u64,
    /// Формат по расширению, заглавными: MP3, FLAC…
    pub format: String,
    pub bitrate: u32,
    pub track_no: u32,
    pub year: String,
    /// Имя файла с расширением.
    pub name: String,
    pub mtime: u64,
    /// Лежит в папке Glow (скачан через синхронизацию).
    pub glow: bool,
}

#[derive(Serialize, Clone, Default)]
pub struct Info {
    running: bool,
    ip: String,
    port: u16,
    token: String,
    link: String,
    qr: String,
    name: String,
    peer: Option<Peer>,
    glow_dir: String,
    free: Option<u64>,
    total: Option<u64>,
    error: String,
}

/// Задание очереди передачи.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Job {
    pub id: u64,
    /// send — с ПК на телефон, fetch — с телефона на ПК.
    pub kind: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub name: String,
    /// Путь на ПК (для send) или куда сохранён файл (для fetch).
    pub path: String,
    /// id трека на телефоне (для fetch).
    pub rid: String,
    pub size: u64,
    /// Длительность в секундах (для send — подсказка телефону).
    pub duration: f64,
    pub done: u64,
    /// wait, run, ok, skip, err, cancel
    pub state: String,
    pub error: String,
    /// fetch в «Отложенные» (1.18): файл ляжет на ПК, но в медиатеку не попадёт.
    pub shelf: bool,
}

static CONFIG: Mutex<Option<Config>> = Mutex::new(None);
static RUNNING: AtomicBool = AtomicBool::new(false);
static GEN: AtomicU64 = AtomicU64::new(0);
static PORT: Mutex<u16> = Mutex::new(0);
static QUEUE: Mutex<Vec<Job>> = Mutex::new(Vec::new());
static NEXT_JOB: AtomicU64 = AtomicU64::new(1);
static WORKER: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

// ---------- Настройки синхронизации ----------

fn config_path(app: &AppHandle) -> PathBuf {
    super::data_dir(app).join("sync.json")
}

fn with_config<T>(app: &AppHandle, f: impl FnOnce(&mut Config) -> T) -> T {
    let mut g = CONFIG.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() {
        let c: Config = fs::read(config_path(app))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        *g = Some(c);
    }
    let c = g.as_mut().unwrap();
    if c.token.len() < 32 {
        c.token = new_token();
    }
    if c.port == 0 {
        c.port = DEFAULT_PORT;
    }
    let before = serde_json::to_vec(&*c).unwrap_or_default();
    let out = f(c);
    let after = serde_json::to_vec(&*c).unwrap_or_default();
    if before != after {
        let _ = fs::write(config_path(app), after);
    }
    out
}

/// 128 бит случайности из ключей `RandomState` (их ОС выдаёт при запуске).
pub(crate) fn new_token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    (0..2u64)
        .map(|i| {
            let mut h = RandomState::new().build_hasher();
            h.write_u64(i);
            h.write_u128(nanos);
            format!("{:016x}", h.finish())
        })
        .collect()
}

pub(crate) fn pc_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "Glow PC".into())
}

/// Адрес интерфейса, через который ушёл бы пакет к `target`. Ничего не отправляется.
pub(crate) fn route_ip(target: &str) -> Option<IpAddr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect(target).ok()?;
    let ip = s.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then_some(ip)
}

/// Насколько адрес похож на домашнюю сеть: меньше — лучше. С включённым VPN пакеты наружу
/// идут через его адаптер, и раньше в QR попадал адрес VPN, недоступный телефону.
fn lan_rank(ip: Ipv4Addr, prefix: u8, default: bool) -> Option<u32> {
    let o = ip.octets();
    let class = match o {
        // VirtualBox Host-Only.
        [192, 168, 56, _] => 60,
        [192, 168, ..] => 0,
        [10, ..] => 20,
        [172, 16..=31, ..] => 30,
        _ => return None,
    };
    // Туннели VPN раздают сети из одного-двух адресов.
    let tunnel = if prefix >= 30 { 100 } else { 0 };
    Some(class + tunnel + if default { 0 } else { 5 })
}

/// Адреса ПК в домашней сети, лучший — первый.
pub(crate) fn lan_ips() -> Vec<IpAddr> {
    let def = route_ip("8.8.8.8:80");
    let mut v: Vec<(u32, IpAddr)> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.addr {
            if_addrs::IfAddr::V4(a) => {
                let p = u32::from(a.netmask).count_ones() as u8;
                let ip = IpAddr::V4(a.ip);
                lan_rank(a.ip, p, def == Some(ip)).map(|r| (r, ip))
            }
            _ => None,
        })
        .collect();
    v.sort_by_key(|x| x.0);
    v.dedup_by_key(|x| x.1);
    let mut out: Vec<IpAddr> = v.into_iter().map(|x| x.1).collect();
    if out.is_empty() {
        out.extend(def.or_else(|| route_ip("192.168.1.1:80")));
    }
    out
}

fn local_ip() -> Option<IpAddr> {
    lan_ips().into_iter().next()
}

/// Папка для скачанного: «Музыка/Glow».
pub fn glow_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .audio_dir()
        .or_else(|_| app.path().home_dir().map(|h| h.join("Music")))
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("Glow")
}

#[cfg(windows)]
fn disk_space(p: &Path) -> Option<(u64, u64)> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let mut dir = p;
    while !dir.exists() {
        dir = dir.parent()?;
    }
    let w: Vec<u16> = dir
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let (mut free, mut total) = (0u64, 0u64);
    unsafe { GetDiskFreeSpaceExW(PCWSTR(w.as_ptr()), Some(&mut free), Some(&mut total), None) }
        .ok()?;
    Some((free, total))
}

#[cfg(not(windows))]
fn disk_space(_p: &Path) -> Option<(u64, u64)> {
    None
}

fn pair_link(ip: &str, port: u16, token: &str, name: &str) -> String {
    format!(
        "glow://pair?v={}&h={}&p={}&t={}&n={}",
        API,
        ip,
        port,
        token,
        url_enc(name)
    )
}

pub(crate) fn url_enc(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

pub(crate) fn url_dec(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            let hex = std::str::from_utf8(&b[i + 1..i + 3]).unwrap_or("");
            if let Ok(v) = u8::from_str_radix(hex, 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// QR-код ссылки сопряжения в виде SVG (чёрное на белом, с полями).
pub(crate) fn qr_svg(text: &str) -> String {
    let Ok(code) = qrcode::QrCode::new(text.as_bytes()) else {
        return String::new();
    };
    let w = code.width();
    let colors = code.to_colors();
    let q = 3;
    let mut d = String::new();
    for (i, c) in colors.iter().enumerate() {
        if *c == qrcode::Color::Dark {
            d.push_str(&format!("M{} {}h1v1h-1z", i % w + q, i / w + q));
        }
    }
    let n = w + q * 2;
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {n} {n}\" shape-rendering=\"crispEdges\"><rect width=\"{n}\" height=\"{n}\" fill=\"#fff\"/><path d=\"{d}\" fill=\"#000\"/></svg>"
    )
}

fn info(app: &AppHandle, error: String) -> Info {
    let (token, peer) = with_config(app, |c| (c.token.clone(), c.peer.clone()));
    let running = RUNNING.load(Ordering::SeqCst);
    let port = *PORT.lock().unwrap_or_else(|e| e.into_inner());
    let ip = local_ip().map(|i| i.to_string()).unwrap_or_default();
    let name = pc_name();
    let (link, qr) = if running && !ip.is_empty() {
        let l = pair_link(&ip, port, &token, &name);
        let q = qr_svg(&l);
        (l, q)
    } else {
        (String::new(), String::new())
    };
    let gd = glow_dir(app);
    let space = disk_space(&gd);
    Info {
        running,
        ip,
        port,
        token,
        link,
        qr,
        name,
        peer,
        glow_dir: gd.to_string_lossy().into_owned(),
        free: space.map(|s| s.0),
        total: space.map(|s| s.1),
        error,
    }
}

// ---------- Видео ПК для телефона (1.27) ----------

/// Видео из раздела «Видео» с позициями просмотра (их знает интерфейс): (описание, путь).
/// В описании для телефона пути нет — только id.
fn pc_videos(app: &AppHandle) -> Option<Vec<(Value, String)>> {
    let doc = ask_js(app, "videos", Value::Null)?;
    let v: Value = serde_json::from_str(&doc).ok()?;
    let list = v.get("videos")?.as_array()?.clone();
    Some(
        list.into_iter()
            .filter_map(|mut x| {
                let path = x.get("path")?.as_str()?.to_string();
                if !Path::new(&path).is_file() {
                    return None;
                }
                let o = x.as_object_mut()?;
                o.remove("path");
                o.insert("id".into(), Value::String(track_id(&path)));
                Some((x, path))
            })
            .collect(),
    )
}

// ---------- Медиатека ПК для телефона ----------

pub(crate) fn track_id(path: &str) -> String {
    super::hash_bytes(super::norm(path).as_bytes())
}

fn local_tracks(app: &AppHandle) -> Vec<(RTrack, String)> {
    let gd = super::norm(&glow_dir(app).to_string_lossy());
    super::load_cache(app)
        .into_iter()
        // Треки из CUE — куски одного файла, телефон их не сыграет.
        .filter(|t| !t.cue)
        .map(|t| {
            let name = Path::new(&t.path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let np = super::norm(&t.path);
            let r = RTrack {
                id: track_id(&t.path),
                title: t.title,
                artist: t.artist,
                album: t.album,
                album_artist: t.album_artist,
                duration: t.duration,
                size: t.size,
                format: t.format,
                bitrate: t.bitrate,
                track_no: t.track_no,
                year: t.year,
                name,
                mtime: t.mtime,
                glow: np.starts_with(&format!("{}/", gd)),
            };
            (r, t.path)
        })
        .collect()
}

fn hello(app: &AppHandle) -> Value {
    let space = disk_space(&glow_dir(app));
    json!({
        "api": API,
        "app": "Glow",
        "platform": "pc",
        "name": pc_name(),
        "version": env!("CARGO_PKG_VERSION"),
        "free": space.map(|s| s.0),
        "total": space.map(|s| s.1),
    })
}

// ---------- Имена файлов ----------

/// Часть пути из чужих данных: без запрещённых знаков, «..» и зарезервированных имён Windows.
pub fn safe_part(s: &str, fallback: &str) -> String {
    let t: String = s
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let mut t = t.trim().trim_end_matches(['.', ' ']).trim().to_string();
    if t.is_empty() || t.chars().all(|c| c == '.') {
        t = fallback.to_string();
    }
    let stem = t.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
        || ((stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.len() == 4
            && stem.as_bytes()[3].is_ascii_digit());
    if reserved {
        t = format!("_{}", t);
    }
    if t.chars().count() > 120 {
        // Обрезаем середину, расширение оставляем.
        let ext = Path::new(&t)
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy()))
            .unwrap_or_default();
        let head: String = t.chars().take(110).collect();
        t = format!("{}{}", head.trim_end(), ext);
    }
    t
}

/// Куда положить скачанный трек: Glow/Исполнитель/Альбом/имя.
pub fn dest_for(root: &Path, artist: &str, album: &str, name: &str) -> PathBuf {
    root.join(safe_part(artist, "Неизвестный исполнитель"))
        .join(safe_part(album, "Без альбома"))
        .join(safe_part(name, "track"))
}

/// Свободное имя: «Песня.mp3» → «Песня (2).mp3».
pub fn unique_path(p: &Path) -> PathBuf {
    if !p.exists() {
        return p.to_path_buf();
    }
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let ext = p
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for i in 2..10_000 {
        let c = p.with_file_name(format!("{} ({}){}", stem, i, ext));
        if !c.exists() {
            return c;
        }
    }
    p.to_path_buf()
}

/// Тот же файл уже лежит на месте (то же имя и размер) — второй раз не качаем.
fn same_exists(p: &Path, size: u64) -> bool {
    fs::metadata(p).map_or(false, |m| m.is_file() && m.len() == size)
}

// ---------- HTTP-сервер ----------

pub(crate) struct Req {
    pub method: String,
    pub path: String,
    pub query: HashMap<String, String>,
    pub headers: HashMap<String, String>,
    pub ip: IpAddr,
}

pub(crate) fn read_head(r: &mut BufReader<TcpStream>, ip: IpAddr) -> io::Result<Req> {
    let mut first = String::new();
    let mut total = r.read_line(&mut first)?;
    let mut it = first.split_whitespace();
    let method = it.next().unwrap_or("").to_string();
    let target = it.next().unwrap_or("").to_string();
    let mut headers = HashMap::new();
    loop {
        let mut line = String::new();
        let n = r.read_line(&mut line)?;
        total += n;
        if total > MAX_HEAD {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "head"));
        }
        let line = line.trim_end();
        if n == 0 || line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    let (path, qs) = target.split_once('?').unwrap_or((target.as_str(), ""));
    let query = qs
        .split('&')
        .filter(|p| !p.is_empty())
        .map(|p| {
            let (k, v) = p.split_once('=').unwrap_or((p, ""));
            (url_dec(k), url_dec(v))
        })
        .collect();
    Ok(Req {
        method,
        path: path.to_string(),
        query,
        headers,
        ip,
    })
}

fn status_text(code: u16) -> &'static str {
    match code {
        200 => "OK",
        206 => "Partial Content",
        304 => "Not Modified",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        409 => "Conflict",
        413 => "Payload Too Large",
        415 => "Unsupported Media Type",
        416 => "Range Not Satisfiable",
        429 => "Too Many Requests",
        503 => "Service Unavailable",
        507 => "Insufficient Storage",
        _ => "Error",
    }
}

pub(crate) fn send_head(s: &mut TcpStream, code: u16, ctype: &str, len: u64, extra: &str) -> io::Result<()> {
    write!(
        s,
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n{}\r\n",
        code,
        status_text(code),
        ctype,
        len,
        extra
    )
}

pub(crate) fn send_json(s: &mut TcpStream, code: u16, v: &Value) -> io::Result<()> {
    let body = serde_json::to_vec(v).unwrap_or_default();
    send_head(
        s,
        code,
        "application/json; charset=utf-8",
        body.len() as u64,
        "",
    )?;
    s.write_all(&body)?;
    s.flush()
}

pub(crate) fn err_json(s: &mut TcpStream, code: u16, msg: &str) -> io::Result<()> {
    send_json(s, code, &json!({ "error": msg }))
}

pub(crate) fn content_len(req: &Req) -> u64 {
    req.headers
        .get("content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0)
}

pub(crate) fn read_json(r: &mut BufReader<TcpStream>, req: &Req) -> Option<Value> {
    let len = content_len(req);
    if len == 0 || len > MAX_JSON {
        return None;
    }
    let mut buf = vec![0u8; len as usize];
    r.read_exact(&mut buf).ok()?;
    serde_json::from_slice(&buf).ok()
}

fn serve(app: AppHandle, listener: TcpListener, gen: u64) {
    for conn in listener.incoming() {
        if GEN.load(Ordering::SeqCst) != gen || !RUNNING.load(Ordering::SeqCst) {
            break;
        }
        if let Ok(stream) = conn {
            let app = app.clone();
            std::thread::spawn(move || {
                let _ = handle(&app, stream);
            });
        }
    }
}

fn handle(app: &AppHandle, stream: TcpStream) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(60)))?;
    let ip = stream.peer_addr()?.ip();
    let mut out = stream.try_clone()?;
    let mut r = BufReader::new(stream);
    let req = read_head(&mut r, ip)?;
    let token = with_config(app, |c| c.token.clone());
    let auth = req
        .headers
        .get("authorization")
        .cloned()
        .unwrap_or_default();
    if auth != format!("Bearer {}", token) {
        return err_json(&mut out, 401, "bad token");
    }
    let route = req.path.trim_end_matches('/');
    // Стрим медиатеки и пульт (1.35) — те же методы, что у страницы в браузере телефона.
    if let Some(res) = crate::web::api(app, &mut r, &mut out, &req, crate::web::Role::Owner) {
        return res;
    }
    match (req.method.as_str(), route) {
        ("GET", "/glow/v1/hello") => send_json(&mut out, 200, &hello(app)),
        ("POST", "/glow/v1/pair") => {
            let Some(body) = read_json(&mut r, &req) else {
                return err_json(&mut out, 400, "json");
            };
            let s = |k: &str| {
                body.get(k)
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string()
            };
            let peer = Peer {
                name: s("name"),
                host: req.ip.to_string(),
                port: body.get("port").and_then(Value::as_u64).unwrap_or(0) as u16,
                platform: s("platform"),
                version: s("version"),
            };
            if peer.port == 0 {
                return err_json(&mut out, 400, "port");
            }
            with_config(app, |c| c.peer = Some(peer.clone()));
            let _ = app.emit("sync-paired", &peer);
            send_json(&mut out, 200, &hello(app))
        }
        ("GET", "/glow/v1/library") => {
            let list: Vec<RTrack> = local_tracks(app).into_iter().map(|(t, _)| t).collect();
            send_json(
                &mut out,
                200,
                &json!({ "tracks": list, "shelf": crate::shelf::shelf_for_phone(app) }),
            )
        }
        // Тема телефона из Design Lab (1.19) и схемы Flow (1.20), которые ПК отдаёт телефону.
        ("GET", "/glow/v1/theme") | ("GET", "/glow/v1/flow") => {
            let kind = if req.path.ends_with("theme") {
                "theme"
            } else {
                "flow"
            };
            match fs::read_to_string(published_path(app, kind)) {
                Ok(body) => send_raw_json(&mut out, 200, &body),
                Err(_) => err_json(&mut out, 404, "none"),
            }
        }
        // Видео (1.27): список с позициями просмотра, файл целиком, позиция с телефона.
        ("GET", "/glow/v1/videos") => match pc_videos(app) {
            Some(list) => {
                let v: Vec<Value> = list.into_iter().map(|(v, _)| v).collect();
                send_json(&mut out, 200, &json!({ "videos": v }))
            }
            None => err_json(&mut out, 503, "busy"),
        },
        ("GET", p) if p.starts_with("/glow/v1/video/") => {
            let id = &p["/glow/v1/video/".len()..];
            let Some((v, path)) = pc_videos(app)
                .unwrap_or_default()
                .into_iter()
                .find(|(v, _)| v.get("id").and_then(Value::as_str) == Some(id))
            else {
                return err_json(&mut out, 404, "no video");
            };
            let Ok(mut f) = fs::File::open(&path) else {
                return err_json(&mut out, 404, "no file");
            };
            let len = f.metadata()?.len();
            let name = v.get("name").and_then(Value::as_str).unwrap_or("");
            let extra = format!("X-Glow-Name: {}\r\n", url_enc(name));
            send_head(&mut out, 200, "application/octet-stream", len, &extra)?;
            io::copy(&mut f, &mut out)?;
            out.flush()
        }
        ("POST", "/glow/v1/video-pos") => {
            let Some(body) = read_json(&mut r, &req) else {
                return err_json(&mut out, 400, "json");
            };
            match ask_js(app, "video-pos", body) {
                Some(doc) => send_raw_json(&mut out, 200, &doc),
                None => err_json(&mut out, 503, "busy"),
            }
        }
        ("GET", p) if p.starts_with("/glow/v1/file/") => {
            let id = &p["/glow/v1/file/".len()..];
            let Some((t, path)) = local_tracks(app).into_iter().find(|(t, _)| t.id == id) else {
                return err_json(&mut out, 404, "no track");
            };
            let Ok(mut f) = fs::File::open(&path) else {
                return err_json(&mut out, 404, "no file");
            };
            let len = f.metadata()?.len();
            let extra = format!("X-Glow-Name: {}\r\n", url_enc(&t.name));
            send_head(&mut out, 200, "application/octet-stream", len, &extra)?;
            io::copy(&mut f, &mut out)?;
            out.flush()
        }
        // История, оценки, избранное и плейлисты живут в интерфейсе (JS) — спрашиваем его.
        ("GET", "/glow/v1/data") => match ask_js(app, "get", Value::Null) {
            Some(doc) => send_raw_json(&mut out, 200, &doc),
            None => err_json(&mut out, 503, "busy"),
        },
        ("POST", "/glow/v1/data") => {
            let Some(body) = read_json(&mut r, &req) else {
                return err_json(&mut out, 400, "json");
            };
            match ask_js(app, "merge", body) {
                Some(doc) => send_raw_json(&mut out, 200, &doc),
                None => err_json(&mut out, 503, "busy"),
            }
        }
        ("PUT", "/glow/v1/file") => receive(app, &mut r, &mut out, &req),
        // Резервные копии телефона (с 1.17 / Android 1.13).
        ("PUT", "/glow/v1/backup") => receive_backup(app, &mut r, &mut out, &req),
        ("GET", "/glow/v1/backup") => {
            send_json(&mut out, 200, &json!({ "backups": list_backups(app) }))
        }
        ("GET", p) if p.starts_with("/glow/v1/backup/") => {
            let id = url_dec(&p["/glow/v1/backup/".len()..]);
            let Some(path) = backup_path(app, &id) else {
                return err_json(&mut out, 404, "no backup");
            };
            let Ok(mut f) = fs::File::open(&path) else {
                return err_json(&mut out, 404, "no file");
            };
            let len = f.metadata()?.len();
            send_head(&mut out, 200, "application/zip", len, "")?;
            io::copy(&mut f, &mut out)?;
            out.flush()
        }
        ("POST", "/glow/v1/delete") => {
            let Some(body) = read_json(&mut r, &req) else {
                return err_json(&mut out, 400, "json");
            };
            let ids: Vec<String> = body
                .get("ids")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();
            let lib: HashMap<String, String> = local_tracks(app)
                .into_iter()
                .map(|(t, p)| (t.id, p))
                .collect();
            let (mut deleted, mut failed) = (vec![], vec![]);
            for id in ids {
                match lib.get(&id).map(|p| trash::delete(p)) {
                    Some(Ok(())) => deleted.push(id),
                    _ => failed.push(id),
                }
            }
            if !deleted.is_empty() {
                let _ = app.emit("sync-changed", "deleted");
            }
            send_json(
                &mut out,
                200,
                &json!({ "deleted": deleted, "failed": failed, "pending": [] }),
            )
        }
        _ => err_json(&mut out, 404, "unknown"),
    }
}

// ---------- Данные (история, оценки, избранное, плейлисты) ----------

/// Запросы, которые ждут ответа интерфейса: id и канал для ответа. С 1.35 их может быть
/// несколько сразу (телефон, гости общей очереди).
static DATA_WAIT: Mutex<Vec<(u64, mpsc::Sender<String>)>> = Mutex::new(Vec::new());
static NEXT_ASK: AtomicU64 = AtomicU64::new(1);

/// Попросить интерфейс собрать (kind = get) или слить (kind = merge) данные. Ждём до 10 с.
pub(crate) fn ask_js(app: &AppHandle, kind: &str, body: Value) -> Option<String> {
    let id = NEXT_ASK.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    DATA_WAIT
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .push((id, tx));
    let sent = app.emit("sync-data", json!({ "id": id, "kind": kind, "body": body }));
    let res = sent
        .ok()
        .and_then(|_| rx.recv_timeout(Duration::from_secs(10)).ok());
    DATA_WAIT
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|(i, _)| *i != id);
    res
}

/// Ответ интерфейса на `sync-data`: JSON-строка.
#[tauri::command]
pub fn sync_data_reply(id: u64, doc: String) {
    let w = DATA_WAIT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, tx)) = w.iter().find(|(i, _)| *i == id) {
        let _ = tx.send(doc);
    }
}

fn send_raw_json(s: &mut TcpStream, code: u16, body: &str) -> io::Result<()> {
    send_head(
        s,
        code,
        "application/json; charset=utf-8",
        body.len() as u64,
        "",
    )?;
    s.write_all(body.as_bytes())?;
    s.flush()
}

/// Данные телефона (GET) или отправка своих на слияние (POST, тело — документ).
#[tauri::command]
pub async fn sync_peer_data(app: AppHandle, doc: Option<Value>) -> Result<Value, String> {
    blocking(move || {
        let (base, auth) = peer_base(&app)?;
        let url = format!("{}/data", base);
        let resp = match doc {
            Some(d) => agent().post(&url).set("Authorization", &auth).send_json(d),
            None => agent().get(&url).set("Authorization", &auth).call(),
        };
        resp.map_err(net_err)?
            .into_json::<Value>()
            .map_err(|e| e.to_string())
    })
    .await
}

/// Телефон присылает файл: кладём в Glow/Исполнитель/Альбом.
fn receive(
    app: &AppHandle,
    r: &mut BufReader<TcpStream>,
    out: &mut TcpStream,
    req: &Req,
) -> io::Result<()> {
    let q = |k: &str| req.query.get(k).cloned().unwrap_or_default();
    let name = q("name");
    let len = content_len(req);
    if !super::is_audio(Path::new(&name)) {
        return err_json(out, 415, "not audio");
    }
    if len == 0 || len > MAX_FILE {
        return err_json(out, 413, "size");
    }
    let root = glow_dir(app);
    if let Some((free, _)) = disk_space(&root) {
        if free < len + 64 * 1024 * 1024 {
            return err_json(out, 507, "no space");
        }
    }
    let dest = dest_for(&root, &q("artist"), &q("album"), &name);
    if same_exists(&dest, len) {
        // Уже есть: тело дочитываем впустую, чтобы отправитель не получил обрыв.
        io::copy(&mut r.take(len), &mut io::sink())?;
        return send_json(
            out,
            200,
            &json!({ "path": dest.to_string_lossy(), "existed": true }),
        );
    }
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir)?;
    }
    let part = dest.with_extension("glowpart");
    let copied = {
        let mut f = fs::File::create(&part)?;
        let n = io::copy(&mut r.take(len), &mut f)?;
        f.flush()?;
        n
    };
    if copied != len {
        let _ = fs::remove_file(&part);
        return err_json(out, 400, "short body");
    }
    let fin = unique_path(&dest);
    fs::rename(&part, &fin)?;
    let _ = app.emit("sync-changed", "received");
    send_json(
        out,
        200,
        &json!({ "path": fin.to_string_lossy(), "existed": false }),
    )
}

// ---------- Резервные копии телефона ----------
//
// Телефон присылает zip своей резервной копии (плейлисты, история, настройки — без музыки).
// Лежат в %APPDATA%\Glow\phone-backups\<телефон>\<время>_<версия>.zip, по 5 последних.
// Восстанавливает телефон сам, по нажатию пользователя.

const MAX_BACKUP: u64 = 1024 * 1024 * 1024;
const KEEP_BACKUPS: usize = 5;

fn backups_root(app: &AppHandle) -> PathBuf {
    super::data_dir(app).join("phone-backups")
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Копия из имени файла «<время>_<версия>.zip».
fn backup_entry(device: &str, file: &Path) -> Option<Value> {
    let name = file.file_name()?.to_string_lossy().to_string();
    let stem = name.strip_suffix(".zip")?;
    let (secs, version) = stem.split_once('_').unwrap_or((stem, ""));
    let time: u64 = secs.parse().ok()?;
    let size = fs::metadata(file).ok()?.len();
    Some(json!({
        "id": format!("{}/{}", device, name),
        "device": device,
        "time": time,
        "size": size,
        "version": version,
    }))
}

/// Все копии, новые сверху.
fn list_backups(app: &AppHandle) -> Vec<Value> {
    let mut out = vec![];
    let Ok(devs) = fs::read_dir(backups_root(app)) else {
        return out;
    };
    for d in devs.flatten().filter(|d| d.path().is_dir()) {
        let device = d.file_name().to_string_lossy().to_string();
        if let Ok(files) = fs::read_dir(d.path()) {
            out.extend(
                files
                    .flatten()
                    .filter_map(|f| backup_entry(&device, &f.path())),
            );
        }
    }
    out.sort_by_key(|v| std::cmp::Reverse(v["time"].as_u64().unwrap_or(0)));
    out
}

/// Путь к копии по id «телефон/файл». Только внутри папки копий.
fn backup_path(app: &AppHandle, id: &str) -> Option<PathBuf> {
    let (dev, file) = id.split_once('/')?;
    if dev != safe_part(dev, "")
        || file != safe_part(file, "")
        || !file.ends_with(".zip")
        || file.contains('/')
    {
        return None;
    }
    let p = backups_root(app).join(dev).join(file);
    p.is_file().then_some(p)
}

fn receive_backup(
    app: &AppHandle,
    r: &mut BufReader<TcpStream>,
    out: &mut TcpStream,
    req: &Req,
) -> io::Result<()> {
    let len = content_len(req);
    if len == 0 || len > MAX_BACKUP {
        return err_json(out, 413, "size");
    }
    let q = |k: &str| req.query.get(k).cloned().unwrap_or_default();
    let device = safe_part(&q("device"), "Телефон");
    let version: String = q("version")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
        .take(20)
        .collect();
    let dir = backups_root(app).join(&device);
    if let Some((free, _)) = disk_space(&super::data_dir(app)) {
        if free < len + 64 * 1024 * 1024 {
            io::copy(&mut r.take(len), &mut io::sink())?;
            return err_json(out, 507, "no space");
        }
    }
    fs::create_dir_all(&dir)?;
    let part = dir.join("incoming.glowpart");
    let (copied, head) = {
        let mut f = fs::File::create(&part)?;
        let n = io::copy(&mut r.take(len), &mut f)?;
        f.flush()?;
        let mut head = [0u8; 2];
        let _ = fs::File::open(&part).and_then(|mut g| g.read_exact(&mut head));
        (n, head)
    };
    if copied != len || &head != b"PK" {
        let _ = fs::remove_file(&part);
        return err_json(out, 400, "not a backup");
    }
    let name = format!(
        "{}_{}.zip",
        now_secs(),
        if version.is_empty() { "0" } else { &version }
    );
    let fin = dir.join(&name);
    fs::rename(&part, &fin)?;
    // Оставляем 5 последних копий этого телефона.
    let mut old: Vec<PathBuf> = fs::read_dir(&dir)
        .map(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().map_or(false, |e| e == "zip"))
                .collect()
        })
        .unwrap_or_default();
    old.sort_by_key(|p| {
        p.file_stem()
            .and_then(|s| {
                s.to_string_lossy()
                    .split('_')
                    .next()
                    .and_then(|x| x.parse::<u64>().ok())
            })
            .unwrap_or(0)
    });
    while old.len() > KEEP_BACKUPS {
        let _ = fs::remove_file(old.remove(0));
    }
    let _ = app.emit("sync-backup", &device);
    send_json(
        out,
        200,
        &json!({ "ok": true, "id": format!("{}/{}", device, name), "size": len }),
    )
}

/// Копии телефона на ПК (для экрана синхронизации).
#[tauri::command]
pub fn sync_backups(app: AppHandle) -> Value {
    json!({ "dir": backups_root(&app).to_string_lossy(), "list": list_backups(&app) })
}

// ---------- Клиент: запросы к телефону ----------

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(4))
        .timeout_read(Duration::from_secs(60))
        .timeout_write(Duration::from_secs(60))
        .build()
}

fn peer_base(app: &AppHandle) -> Result<(String, String), String> {
    with_config(app, |c| {
        let p = c
            .peer
            .as_ref()
            .ok_or_else(|| "Телефон не сопряжён".to_string())?;
        Ok((
            format!("http://{}:{}/glow/v1", p.host, p.port),
            format!("Bearer {}", c.token),
        ))
    })
}

fn net_err(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(code, resp) => {
            let msg = resp
                .into_json::<Value>()
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(String::from))
                .unwrap_or_default();
            format!("{} {}", code, msg).trim().to_string()
        }
        ureq::Error::Transport(_) => "Телефон не отвечает".to_string(),
    }
}

fn peer_get(app: &AppHandle, path: &str) -> Result<Value, String> {
    let (base, auth) = peer_base(app)?;
    agent()
        .get(&format!("{}{}", base, path))
        .set("Authorization", &auth)
        .call()
        .map_err(net_err)?
        .into_json::<Value>()
        .map_err(|e| e.to_string())
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

// ---------- Очередь передачи ----------

fn emit_queue(app: &AppHandle) {
    let q = QUEUE.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let _ = app.emit("sync-queue", q);
}

fn update_job(id: u64, f: impl FnOnce(&mut Job)) {
    let mut q = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(j) = q.iter_mut().find(|j| j.id == id) {
        f(j);
    }
}

/// Считает переданные байты, раз в 250 мс сообщает интерфейсу, умеет прерываться.
struct Progress<'a, R> {
    inner: R,
    id: u64,
    done: u64,
    last: Instant,
    app: &'a AppHandle,
}

impl<R: Read> Read for Progress<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if CANCEL.load(Ordering::SeqCst) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancel"));
        }
        let n = self.inner.read(buf)?;
        self.done += n as u64;
        if self.last.elapsed() > Duration::from_millis(250) {
            self.last = Instant::now();
            let d = self.done;
            update_job(self.id, |j| j.done = d);
            emit_queue(self.app);
        }
        Ok(n)
    }
}

fn run_send(app: &AppHandle, job: &Job) -> Result<(String, String), String> {
    let (base, auth) = peer_base(app)?;
    let f = fs::File::open(&job.path).map_err(|_| "Файл не найден".to_string())?;
    let len = f.metadata().map_err(|e| e.to_string())?.len();
    let url = format!(
        "{}/file?artist={}&album={}&name={}&title={}&duration={}",
        base,
        url_enc(&job.artist),
        url_enc(&job.album),
        url_enc(&job.name),
        url_enc(&job.title),
        job.duration.round()
    );
    let body = Progress {
        inner: f,
        id: job.id,
        done: 0,
        last: Instant::now(),
        app,
    };
    let v: Value = agent()
        .put(&url)
        .set("Authorization", &auth)
        .set("Content-Type", "application/octet-stream")
        .set("Content-Length", &len.to_string())
        .send(body)
        .map_err(|e| {
            if CANCEL.load(Ordering::SeqCst) {
                "cancel".to_string()
            } else {
                net_err(e)
            }
        })?
        .into_json()
        .map_err(|e| e.to_string())?;
    let existed = v.get("existed").and_then(Value::as_bool).unwrap_or(false);
    let path = v
        .get("path")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    Ok((if existed { "skip" } else { "ok" }.into(), path))
}

fn run_fetch(app: &AppHandle, job: &Job) -> Result<(String, String), String> {
    let (base, auth) = peer_base(app)?;
    let root = if job.shelf {
        crate::shelf::shelf_dir(app)
    } else {
        glow_dir(app)
    };
    let dest = dest_for(&root, &job.artist, &job.album, &job.name);
    if job.size > 0 && same_exists(&dest, job.size) {
        return Ok(("skip".into(), dest.to_string_lossy().into_owned()));
    }
    if let Some((free, _)) = disk_space(&root) {
        if free < job.size + 64 * 1024 * 1024 {
            return Err("Мало места на ПК".into());
        }
    }
    let resp = agent()
        .get(&format!("{}/file/{}", base, url_enc(&job.rid)))
        .set("Authorization", &auth)
        .call()
        .map_err(net_err)?;
    let expect: Option<u64> = resp.header("Content-Length").and_then(|v| v.parse().ok());
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let part = dest.with_extension("glowpart");
    let res = (|| -> Result<u64, String> {
        let mut f = fs::File::create(&part).map_err(|e| e.to_string())?;
        let mut src = Progress {
            inner: resp.into_reader().take(MAX_FILE),
            id: job.id,
            done: 0,
            last: Instant::now(),
            app,
        };
        let n = io::copy(&mut src, &mut f).map_err(|e| {
            if CANCEL.load(Ordering::SeqCst) {
                "cancel".to_string()
            } else {
                e.to_string()
            }
        })?;
        f.flush().map_err(|e| e.to_string())?;
        Ok(n)
    })();
    match res {
        Ok(n) if expect.map_or(true, |e| e == n) && n > 0 => {
            let fin = unique_path(&dest);
            fs::rename(&part, &fin).map_err(|e| e.to_string())?;
            Ok(("ok".into(), fin.to_string_lossy().into_owned()))
        }
        Ok(_) => {
            let _ = fs::remove_file(&part);
            Err("Файл пришёл не целиком".into())
        }
        Err(e) => {
            let _ = fs::remove_file(&part);
            Err(e)
        }
    }
}

fn worker(app: AppHandle) {
    let mut fetched = false;
    loop {
        let next = {
            let mut q = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
            let j = q.iter_mut().find(|j| j.state == "wait");
            j.map(|j| {
                j.state = "run".into();
                j.clone()
            })
        };
        let Some(job) = next else { break };
        CANCEL.store(false, Ordering::SeqCst);
        emit_queue(&app);
        let res = if job.kind == "send" {
            run_send(&app, &job)
        } else {
            run_fetch(&app, &job)
        };
        let cancelled = CANCEL.swap(false, Ordering::SeqCst);
        update_job(job.id, |j| match res {
            Ok((state, path)) => {
                if job.kind == "fetch" && state == "ok" {
                    fetched = true;
                }
                j.done = j.size;
                j.state = state;
                if job.kind == "fetch" {
                    j.path = path;
                }
            }
            Err(e) => {
                j.state = if cancelled {
                    "cancel".into()
                } else {
                    "err".into()
                };
                j.error = if cancelled { String::new() } else { e };
            }
        });
        emit_queue(&app);
    }
    WORKER.store(false, Ordering::SeqCst);
    let _ = app.emit("sync-queue-done", fetched);
}

// ---------- Документы для телефона: тема (1.19), Flow (1.20) ----------

fn published_path(app: &AppHandle, kind: &str) -> PathBuf {
    super::data_dir(app).join(format!("phone-{}.json", kind))
}

/// Сохранить документ, который телефон заберёт GET /glow/v1/theme или /flow.
/// Тема получает новый `id` при каждом сохранении и `src: "pc"`. Возвращает id.
#[tauri::command]
pub fn sync_publish(app: AppHandle, kind: String, doc: Value) -> Result<String, String> {
    if kind != "theme" && kind != "flow" {
        return Err("unknown kind".into());
    }
    let mut doc = doc;
    let id = format!(
        "{:x}",
        now_secs() * 1000 + (NEXT_JOB.fetch_add(1, Ordering::SeqCst) % 1000)
    );
    if let Some(o) = doc.as_object_mut() {
        o.insert("id".into(), json!(id));
        o.insert("src".into(), json!("pc"));
    }
    let body = serde_json::to_string(&doc).map_err(|e| e.to_string())?;
    fs::write(published_path(&app, &kind), body).map_err(|e| e.to_string())?;
    Ok(id)
}

/// Убрать документ: телефон получит 404.
#[tauri::command]
pub fn sync_unpublish(app: AppHandle, kind: String) {
    if kind == "theme" || kind == "flow" {
        let _ = fs::remove_file(published_path(&app, &kind));
    }
}

/// Сказать телефону «забери»: POST /glow/v1/theme-ready (или flow-ready). Старый телефон ответит 404 — это не ошибка.
#[tauri::command]
pub async fn sync_notify(app: AppHandle, kind: String) -> Result<bool, String> {
    blocking(move || {
        let (base, auth) = peer_base(&app)?;
        match agent()
            .post(&format!("{}/{}-ready", base, kind))
            .set("Authorization", &auth)
            .send_string("")
        {
            Ok(_) => Ok(true),
            Err(ureq::Error::Status(404, _)) => Ok(false),
            Err(e) => Err(net_err(e)),
        }
    })
    .await
}

// ---------- Команды для интерфейса ----------

#[tauri::command]
pub fn sync_status(app: AppHandle) -> Info {
    info(&app, String::new())
}

#[tauri::command]
pub fn sync_start(app: AppHandle) -> Info {
    if RUNNING.load(Ordering::SeqCst) {
        return info(&app, String::new());
    }
    let want = with_config(&app, |c| c.port);
    let listener =
        TcpListener::bind(("0.0.0.0", want)).or_else(|_| TcpListener::bind(("0.0.0.0", 0)));
    let listener = match listener {
        Ok(l) => l,
        Err(e) => return info(&app, e.to_string()),
    };
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(want);
    if port != want {
        with_config(&app, |c| c.port = port);
    }
    *PORT.lock().unwrap_or_else(|e| e.into_inner()) = port;
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    RUNNING.store(true, Ordering::SeqCst);
    let a = app.clone();
    std::thread::spawn(move || serve(a, listener, gen));
    info(&app, String::new())
}

#[tauri::command]
pub fn sync_stop(app: AppHandle) -> Info {
    if RUNNING.swap(false, Ordering::SeqCst) {
        GEN.fetch_add(1, Ordering::SeqCst);
        let port = *PORT.lock().unwrap_or_else(|e| e.into_inner());
        // Будим accept(), чтобы поток сервера завершился.
        let _ =
            TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(300));
    }
    info(&app, String::new())
}

/// Забыть телефон и сменить ключ: старый QR-код перестаёт работать.
#[tauri::command]
pub fn sync_forget(app: AppHandle) -> Info {
    with_config(&app, |c| {
        c.peer = None;
        c.token = new_token();
    });
    info(&app, String::new())
}

#[tauri::command]
pub async fn sync_peer_hello(app: AppHandle) -> Result<Value, String> {
    blocking(move || peer_get(&app, "/hello")).await
}

#[tauri::command]
pub async fn sync_peer_library(app: AppHandle) -> Result<Vec<RTrack>, String> {
    blocking(move || {
        let v = peer_get(&app, "/library")?;
        serde_json::from_value::<Vec<RTrack>>(v.get("tracks").cloned().unwrap_or(json!([])))
            .map_err(|e| e.to_string())
    })
    .await
}

/// Удалить треки на телефоне. Телефон может попросить подтвердить удаление у себя (pending).
#[tauri::command]
pub async fn sync_peer_delete(app: AppHandle, ids: Vec<String>) -> Result<Value, String> {
    blocking(move || {
        let (base, auth) = peer_base(&app)?;
        agent()
            .post(&format!("{}/delete", base))
            .set("Authorization", &auth)
            .send_json(json!({ "ids": ids }))
            .map_err(net_err)?
            .into_json::<Value>()
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub fn sync_queue(jobs: Vec<Job>, app: AppHandle) -> Vec<Job> {
    {
        let mut q = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
        for mut j in jobs {
            if j.kind != "send" && j.kind != "fetch" {
                continue;
            }
            j.id = NEXT_JOB.fetch_add(1, Ordering::SeqCst);
            j.done = 0;
            j.state = "wait".into();
            j.error.clear();
            q.push(j);
        }
    }
    if !WORKER.swap(true, Ordering::SeqCst) {
        let a = app.clone();
        std::thread::spawn(move || worker(a));
    }
    let q = QUEUE.lock().unwrap_or_else(|e| e.into_inner()).clone();
    q
}

/// Отменить задание (id) или всё, что ещё не завершено (id = 0).
#[tauri::command]
pub fn sync_cancel(app: AppHandle, id: u64) {
    {
        let mut q = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
        for j in q.iter_mut().filter(|j| id == 0 || j.id == id) {
            if j.state == "wait" {
                j.state = "cancel".into();
            } else if j.state == "run" {
                CANCEL.store(true, Ordering::SeqCst);
            }
        }
    }
    emit_queue(&app);
}

/// Убрать из списка завершённые задания.
#[tauri::command]
pub fn sync_clear_done(app: AppHandle) {
    QUEUE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|j| j.state == "wait" || j.state == "run");
    emit_queue(&app);
}

#[tauri::command]
pub fn sync_jobs() -> Vec<Job> {
    QUEUE.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names() {
        assert_eq!(safe_part("AC/DC", "x"), "AC_DC");
        assert_eq!(safe_part("..", "x"), "x");
        assert_eq!(safe_part("  ", "x"), "x");
        assert_eq!(safe_part("con", "x"), "_con");
        assert_eq!(safe_part("COM1.mp3", "x"), "_COM1.mp3");
        assert_eq!(safe_part("Song. ", "x"), "Song");
        let p = dest_for(Path::new("/m"), "", "../..", "a.mp3");
        // «../..» становится обычным именем папки: подняться выше нельзя.
        assert!(!p.components().any(|c| c == std::path::Component::ParentDir));
    }

    #[test]
    fn home_network_beats_vpn() {
        let r = |ip: [u8; 4], p, d| lan_rank(ip.into(), p, d).unwrap();
        assert!(r([192, 168, 1, 5], 24, false) < r([10, 8, 0, 2], 24, true));
        assert!(r([10, 0, 0, 7], 24, true) < r([172, 19, 0, 1], 30, true));
        assert!(r([10, 0, 0, 7], 24, true) < r([192, 168, 56, 1], 24, false));
        assert!(lan_rank([8, 8, 8, 8].into(), 24, true).is_none());
        assert!(lan_rank([169, 254, 1, 1].into(), 16, false).is_none());
    }

    #[test]
    fn url_roundtrip() {
        let s = "Би-2 & Co / 100%";
        assert_eq!(url_dec(&url_enc(s)), s);
    }
}
