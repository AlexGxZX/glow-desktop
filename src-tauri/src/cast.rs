//! Вывод на телевизор и колонки (1.35): Chromecast и DLNA.
//!
//! Устройство само забирает файл с ПК по HTTP (`web.rs`, `/cast/…`), Glow только управляет.
//! Chromecast — протокол CASTV2 (TLS, порт 8009, сообщения protobuf с JSON внутри),
//! DLNA — SOAP-запросы AVTransport и RenderingControl. Устройства ищутся по кнопке.

use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, TryRecvError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::web::{cast_publish, cast_server, CastFile};

#[derive(Clone, Serialize, Debug, PartialEq)]
pub struct Device {
    id: String,
    name: String,
    model: String,
    /// `cast` или `dlna`.
    kind: &'static str,
    #[serde(skip)]
    addr: Option<SocketAddr>,
    /// Адреса управления DLNA: AVTransport, RenderingControl, ConnectionManager.
    #[serde(skip)]
    ctl: [String; 3],
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Load {
    n: u64,
    path: String,
    title: String,
    artist: String,
    album: String,
    cover: String,
    duration: f64,
    start: f64,
    play: bool,
}

/// Трек, готовый к отправке: ссылки, которые откроет устройство.
struct Media {
    n: u64,
    url: String,
    mime: String,
    cover: String,
    title: String,
    artist: String,
    album: String,
    duration: f64,
    start: f64,
    play: bool,
}

enum Cmd {
    Load(Media),
    Play,
    Pause,
    Seek(f64),
    Volume(f64),
    Close,
}

#[derive(Serialize, Clone, Default, PartialEq)]
struct Status {
    /// Номер загрузки, к которой относится состояние.
    n: u64,
    /// playing, paused, buffering, ended, error, gone.
    state: &'static str,
    t: f64,
    volume: f64,
    #[serde(skip_serializing_if = "String::is_empty")]
    error: String,
}

struct Session {
    dev: Device,
    /// Адрес ПК, который видит устройство.
    me: IpAddr,
    port: u16,
    flac: bool,
    tx: Sender<Cmd>,
}

static DEVICES: Mutex<Vec<Device>> = Mutex::new(Vec::new());
static SESSION: Mutex<Option<Session>> = Mutex::new(None);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn emit(app: &AppHandle, s: &Status) {
    let _ = app.emit("cast-status", s);
}

// ---------- Поиск ----------

fn find_cast(wait: Duration) -> Vec<Device> {
    use mdns_sd::{ServiceDaemon, ServiceEvent};
    let Ok(d) = ServiceDaemon::new() else {
        return vec![];
    };
    let mut out: Vec<Device> = vec![];
    if let Ok(rx) = d.browse("_googlecast._tcp.local.") {
        let end = Instant::now() + wait;
        while let Some(left) = end.checked_duration_since(Instant::now()) {
            let Ok(ev) = rx.recv_timeout(left) else { break };
            let ServiceEvent::ServiceResolved(s) = ev else {
                continue;
            };
            let Some(ip) = s.get_addresses_v4().into_iter().next() else {
                continue;
            };
            let p = |k: &str| s.get_property_val_str(k).unwrap_or("").to_string();
            let id = match p("id") {
                x if x.is_empty() => s.fullname.clone(),
                x => x,
            };
            let name = match p("fn") {
                x if x.is_empty() => s.fullname.split('.').next().unwrap_or("").to_string(),
                x => x,
            };
            let dev = Device {
                id: format!("cast:{id}"),
                name,
                model: p("md"),
                kind: "cast",
                addr: Some((ip, s.port).into()),
                ctl: Default::default(),
            };
            out.retain(|x| x.id != dev.id);
            out.push(dev);
        }
    }
    let _ = d.shutdown();
    out
}

/// Спросить рендереры в сети (SSDP) с каждого адреса ПК и прочитать их описания.
fn find_dlna(wait: Duration) -> Vec<Device> {
    let threads: Vec<_> = crate::sync::lan_ips()
        .into_iter()
        .filter_map(|ip| match ip {
            IpAddr::V4(v) => Some(v),
            _ => None,
        })
        .map(|ip| std::thread::spawn(move || ssdp(ip, wait).unwrap_or_default()))
        .collect();
    let mut urls: Vec<String> = threads
        .into_iter()
        .flat_map(|t| t.join().unwrap_or_default())
        .collect();
    urls.sort();
    urls.dedup();
    let threads: Vec<_> = urls
        .into_iter()
        .take(32)
        .map(|u| std::thread::spawn(move || describe(&u)))
        .collect();
    let mut out: Vec<Device> = vec![];
    for d in threads.into_iter().filter_map(|t| t.join().ok().flatten()) {
        if !out.iter().any(|x| x.id == d.id) {
            out.push(d);
        }
    }
    out
}

fn ssdp(ip: Ipv4Addr, wait: Duration) -> io::Result<Vec<String>> {
    use socket2::{Domain, Protocol, Socket, Type};
    let s = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    s.set_multicast_if_v4(&ip)?;
    s.set_multicast_ttl_v4(2)?;
    s.bind(&SocketAddr::from((ip, 0)).into())?;
    let s: std::net::UdpSocket = s.into();
    s.set_read_timeout(Some(Duration::from_millis(200)))?;
    let msg = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n";
    let to = SocketAddr::from(([239, 255, 255, 250], 1900));
    let start = Instant::now();
    let mut sent = 0u32;
    let mut out = vec![];
    let mut buf = [0u8; 4096];
    while start.elapsed() < wait {
        // UDP теряется: спрашиваем трижды.
        if sent < 3 && start.elapsed() >= Duration::from_millis(400) * sent {
            s.send_to(msg.as_bytes(), to)?;
            sent += 1;
        }
        if let Ok((n, from)) = s.recv_from(&mut buf) {
            let text = String::from_utf8_lossy(&buf[..n]).into_owned();
            if let Some(u) = location(&text, from.ip()) {
                out.push(u);
            }
        }
    }
    Ok(out)
}

/// Адрес описания из ответа SSDP. Чужим адресам не верим: описание должно лежать
/// на том же устройстве, которое ответило.
fn location(resp: &str, from: IpAddr) -> Option<String> {
    let url = resp.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim()
            .eq_ignore_ascii_case("location")
            .then(|| v.trim().to_string())
    })?;
    (host_port(&url)?.ip() == from).then_some(url)
}

/// `http://1.2.3.4:80/путь` → адрес.
fn host_port(url: &str) -> Option<SocketAddr> {
    let h = url.strip_prefix("http://")?.split('/').next()?;
    h.parse()
        .ok()
        .or_else(|| Some(SocketAddr::new(h.parse().ok()?, 80)))
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(3))
        .timeout(Duration::from_secs(8))
        .redirects(0)
        .build()
}

fn body_of(r: ureq::Response) -> Option<String> {
    let mut b = vec![];
    r.into_reader().take(512 * 1024).read_to_end(&mut b).ok()?;
    Some(String::from_utf8_lossy(&b).into_owned())
}

fn describe(url: &str) -> Option<Device> {
    let xml = body_of(agent().get(url).call().ok()?)?;
    parse_description(url, &xml)
}

fn parse_description(url: &str, xml: &str) -> Option<Device> {
    let addr = host_port(url)?;
    let base = format!("http://{addr}");
    // Относительный путь — от корня или от папки описания.
    let abs = |p: &str| -> String {
        if p.starts_with("http://") {
            // Управлять разрешаем только самим устройством.
            return if host_port(p).map(|a| a.ip()) == Some(addr.ip()) {
                p.to_string()
            } else {
                String::new()
            };
        }
        if p.starts_with('/') {
            return format!("{base}{p}");
        }
        let dir = url.rsplit_once('/').map_or(base.as_str(), |x| x.0);
        let dir = if dir.len() < base.len().min(8) { &base } else { dir };
        format!("{dir}/{p}")
    };
    let mut ctl: [String; 3] = Default::default();
    let mut rest = xml;
    while let Some((s, tail)) = cut(rest, "service") {
        let ty = tag(s, "serviceType").unwrap_or_default();
        let i = ["AVTransport", "RenderingControl", "ConnectionManager"]
            .iter()
            .position(|k| ty.contains(&format!(":{k}:")));
        if let (Some(i), Some(c)) = (i, tag(s, "controlURL")) {
            if ctl[i].is_empty() {
                ctl[i] = abs(c.trim());
            }
        }
        rest = tail;
    }
    if ctl[0].is_empty() {
        return None;
    }
    let udn = tag(xml, "UDN").unwrap_or_else(|| url.to_string());
    Some(Device {
        id: format!("dlna:{}", udn.trim()),
        name: tag(xml, "friendlyName").unwrap_or_else(|| addr.ip().to_string()),
        model: tag(xml, "modelName").unwrap_or_default(),
        kind: "dlna",
        addr: Some(addr),
        ctl,
    })
}

/// Содержимое первого элемента `name` (с любым префиксом) и остаток текста после него.
fn cut<'a>(xml: &'a str, name: &str) -> Option<(&'a str, &'a str)> {
    let mut at = 0;
    loop {
        let open = at + xml[at..].find('<')?;
        let end = open + xml[open..].find('>')?;
        let head = &xml[open + 1..end];
        let full = head
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("");
        let local = full.rsplit(':').next().unwrap_or("");
        if local == name && !full.is_empty() {
            if head.ends_with('/') {
                return Some(("", &xml[end + 1..]));
            }
            let close = format!("</{full}>");
            let stop = end + 1 + xml[end + 1..].find(&close)?;
            return Some((&xml[end + 1..stop], &xml[stop + close.len()..]));
        }
        at = end + 1;
    }
}

fn tag(xml: &str, name: &str) -> Option<String> {
    cut(xml, name).map(|(v, _)| unesc(v.trim()))
}

fn esc(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_control())
        .flat_map(|c| {
            match c {
                '&' => "&amp;".to_string(),
                '<' => "&lt;".to_string(),
                '>' => "&gt;".to_string(),
                '"' => "&quot;".to_string(),
                c => c.to_string(),
            }
            .chars()
            .collect::<Vec<_>>()
        })
        .collect()
}

fn unesc(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

/// `1:02:03.5` → секунды.
fn secs_of(s: &str) -> Option<f64> {
    let mut v = 0.0;
    for p in s.trim().split(':') {
        v = v * 60.0 + p.parse::<f64>().ok()?;
    }
    (v.is_finite() && v >= 0.0).then_some(v)
}

fn hms(t: f64) -> String {
    let t = t.max(0.0) as u64;
    format!("{}:{:02}:{:02}", t / 3600, t / 60 % 60, t % 60)
}

// ---------- Что отправить ----------

/// Формат для устройства: (MIME, перекодировать в WAV).
fn format_for(kind: &str, ext: &str, codec: &str, rate: u32, flac: bool) -> (&'static str, bool) {
    let wav = ("audio/wav", true);
    match ext {
        "mp3" => ("audio/mpeg", false),
        // Chromecast читает FLAC до 96 кГц, DLNA — если устройство само это обещает.
        "flac" if kind == "cast" && rate <= 96_000 => ("audio/flac", false),
        "flac" if kind == "dlna" && flac => ("audio/flac", false),
        "m4a" if codec.to_lowercase().contains("aac") => ("audio/mp4", false),
        "ogg" | "oga" | "opus" if kind == "cast" => ("audio/ogg", false),
        _ => wav,
    }
}

fn prepare(s: &Session, l: Load) -> Result<Media, String> {
    let live = crate::yandex::is_ym(&l.path) || crate::cue::is_cue_path(&l.path);
    let ext = if live {
        String::new()
    } else {
        std::path::Path::new(&l.path)
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default()
    };
    let (codec, rate) = if ext == "m4a" || ext == "flac" {
        crate::audio::probe(std::path::Path::new(&l.path))
            .map(|i| (i.codec().to_string(), i.rate()))
            .unwrap_or_default()
    } else {
        Default::default()
    };
    let (mime, wav) = format_for(s.dev.kind, &ext, &codec, rate, s.flac);
    let local_cover = std::path::Path::new(&l.cover).is_file();
    let tok = cast_publish(CastFile {
        path: l.path,
        duration: l.duration,
        mime: mime.into(),
        wav,
        cover: if local_cover { l.cover.clone() } else { String::new() },
    });
    let base = format!("http://{}:{}/cast/{tok}", s.me, s.port);
    let name = match mime {
        "audio/mpeg" => "track.mp3",
        "audio/flac" => "track.flac",
        "audio/mp4" => "track.m4a",
        "audio/ogg" => "track.ogg",
        _ => "track.wav",
    };
    Ok(Media {
        n: l.n,
        url: format!("{base}/{name}"),
        mime: mime.into(),
        cover: if local_cover {
            format!("{base}/cover.jpg")
        } else if l.cover.starts_with("https://") {
            l.cover
        } else {
            String::new()
        },
        title: l.title,
        artist: l.artist,
        album: l.album,
        duration: l.duration,
        start: l.start,
        play: l.play,
    })
}

// ---------- Chromecast ----------

const NS_CONN: &str = "urn:x-cast:com.google.cast.tp.connection";
const NS_BEAT: &str = "urn:x-cast:com.google.cast.tp.heartbeat";
const NS_RECV: &str = "urn:x-cast:com.google.cast.receiver";
const NS_MEDIA: &str = "urn:x-cast:com.google.cast.media";
/// Стандартный приёмник Google: играет файл по ссылке.
const APP_ID: &str = "CC1AD845";

fn varint(out: &mut Vec<u8>, mut v: u64) {
    while v >= 0x80 {
        out.push(v as u8 | 0x80);
        v >>= 7;
    }
    out.push(v as u8);
}

/// Сообщение CastMessage с длиной впереди.
fn frame(to: &str, ns: &str, body: &str) -> Vec<u8> {
    let mut m = vec![0x08, 0x00];
    for (field, s) in [(2u8, "glow"), (3, to), (4, ns)] {
        m.push(field << 3 | 2);
        varint(&mut m, s.len() as u64);
        m.extend_from_slice(s.as_bytes());
    }
    m.extend_from_slice(&[0x28, 0x00, 6 << 3 | 2]);
    varint(&mut m, body.len() as u64);
    m.extend_from_slice(body.as_bytes());
    let mut out = (m.len() as u32).to_be_bytes().to_vec();
    out.extend(m);
    out
}

/// (отправитель, канал, JSON) из тела CastMessage.
fn parse_msg(m: &[u8]) -> Option<(String, String, String)> {
    let mut i = 0;
    let vi = |i: &mut usize| -> Option<u64> {
        let (mut v, mut sh) = (0u64, 0);
        loop {
            let b = *m.get(*i)?;
            *i += 1;
            v |= ((b & 0x7f) as u64) << sh;
            if b & 0x80 == 0 {
                return Some(v);
            }
            sh += 7;
            if sh > 63 {
                return None;
            }
        }
    };
    let mut f: HashMap<u64, String> = HashMap::new();
    while i < m.len() {
        let key = vi(&mut i)?;
        match key & 7 {
            0 => {
                vi(&mut i)?;
            }
            2 => {
                let n = vi(&mut i)? as usize;
                let s = m.get(i..i.checked_add(n)?)?;
                i += n;
                f.insert(key >> 3, String::from_utf8_lossy(s).into_owned());
            }
            1 => i += 8,
            5 => i += 4,
            _ => return None,
        }
    }
    let mut g = |k| f.remove(&k).unwrap_or_default();
    Some((g(2), g(4), g(6)))
}

/// Сертификат Chromecast подписан самим устройством, проверять его нечем; данные — только
/// команды плеера внутри домашней сети.
#[derive(Debug)]
struct AnyCert(rustls::crypto::CryptoProvider);

impl rustls::client::danger::ServerCertVerifier for AnyCert {
    fn verify_server_cert(
        &self,
        _: &rustls::pki_types::CertificateDer<'_>,
        _: &[rustls::pki_types::CertificateDer<'_>],
        _: &rustls::pki_types::ServerName<'_>,
        _: &[u8],
        _: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        Ok(rustls::client::danger::ServerCertVerified::assertion())
    }
    fn verify_tls12_signature(
        &self,
        _: &[u8],
        _: &rustls::pki_types::CertificateDer<'_>,
        _: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
    }
    fn verify_tls13_signature(
        &self,
        _: &[u8],
        _: &rustls::pki_types::CertificateDer<'_>,
        _: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
    }
    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        self.0.signature_verification_algorithms.supported_schemes()
    }
}

struct Tls {
    s: rustls::StreamOwned<rustls::ClientConnection, TcpStream>,
    buf: Vec<u8>,
}

impl Tls {
    fn open(addr: SocketAddr) -> Result<Self, String> {
        let p = rustls::crypto::ring::default_provider();
        let cfg = rustls::ClientConfig::builder_with_provider(Arc::new(p.clone()))
            .with_safe_default_protocol_versions()
            .map_err(|e| e.to_string())?
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(AnyCert(p)))
            .with_no_client_auth();
        let c = rustls::ClientConnection::new(Arc::new(cfg), addr.ip().into())
            .map_err(|e| e.to_string())?;
        let t =
            TcpStream::connect_timeout(&addr, Duration::from_secs(5)).map_err(|e| e.to_string())?;
        let _ = t.set_nodelay(true);
        t.set_read_timeout(Some(Duration::from_secs(5)))
            .and_then(|_| t.set_write_timeout(Some(Duration::from_secs(5))))
            .map_err(|e| e.to_string())?;
        let mut s = rustls::StreamOwned::new(c, t);
        while s.conn.is_handshaking() {
            s.conn
                .complete_io(&mut s.sock)
                .map_err(|e| e.to_string())?;
        }
        s.sock
            .set_read_timeout(Some(Duration::from_millis(150)))
            .map_err(|e| e.to_string())?;
        Ok(Tls { s, buf: vec![] })
    }

    fn send(&mut self, to: &str, ns: &str, v: Value) -> io::Result<()> {
        self.s.write_all(&frame(to, ns, &v.to_string()))?;
        self.s.flush()
    }

    /// Следующее сообщение или None, если за 150 мс ничего не пришло.
    fn recv(&mut self) -> io::Result<Option<(String, String, Value)>> {
        loop {
            if self.buf.len() >= 4 {
                let n = u32::from_be_bytes([self.buf[0], self.buf[1], self.buf[2], self.buf[3]])
                    as usize;
                if n > 1 << 20 {
                    return Err(io::Error::new(io::ErrorKind::InvalidData, "size"));
                }
                if self.buf.len() >= 4 + n {
                    let m = parse_msg(&self.buf[4..4 + n]);
                    self.buf.drain(..4 + n);
                    let Some((from, ns, body)) = m else { continue };
                    let v = serde_json::from_str(&body).unwrap_or(Value::Null);
                    return Ok(Some((from, ns, v)));
                }
            }
            let mut tmp = [0u8; 8192];
            match self.s.read(&mut tmp) {
                Ok(0) => return Err(io::ErrorKind::UnexpectedEof.into()),
                Ok(n) => self.buf.extend_from_slice(&tmp[..n]),
                Err(e)
                    if matches!(
                        e.kind(),
                        io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                    ) =>
                {
                    return Ok(None)
                }
                Err(e) => return Err(e),
            }
        }
    }
}

struct Chromecast {
    tls: Tls,
    req: u64,
    /// Приложение на устройстве: (transportId, sessionId).
    app: (String, String),
    /// Номер запроса LOAD, ответа на который ждём.
    loading: u64,
    media: Option<i64>,
    st: Status,
}

impl Chromecast {
    fn next(&mut self) -> u64 {
        self.req += 1;
        self.req
    }

    /// Подключиться и запустить приёмник. Возвращает громкость устройства.
    fn open(addr: SocketAddr) -> Result<Self, String> {
        let mut c = Chromecast {
            tls: Tls::open(addr)?,
            req: 0,
            app: Default::default(),
            loading: 0,
            media: None,
            st: Status {
                state: "paused",
                ..Default::default()
            },
        };
        let io = |e: io::Error| e.to_string();
        c.tls
            .send("receiver-0", NS_CONN, json!({ "type": "CONNECT" }))
            .map_err(io)?;
        let id = c.next();
        c.tls
            .send(
                "receiver-0",
                NS_RECV,
                json!({ "type": "LAUNCH", "appId": APP_ID, "requestId": id }),
            )
            .map_err(io)?;
        let end = Instant::now() + Duration::from_secs(15);
        while c.app.0.is_empty() {
            if Instant::now() > end {
                return Err("устройство не ответило".into());
            }
            if let Some((from, ns, v)) = c.tls.recv().map_err(io)? {
                if v["type"] == "LAUNCH_ERROR" {
                    return Err("устройство не запустило приёмник".into());
                }
                c.on(&from, &ns, &v).map_err(io)?;
            }
        }
        let to = c.app.0.clone();
        c.tls
            .send(&to, NS_CONN, json!({ "type": "CONNECT" }))
            .map_err(io)?;
        Ok(c)
    }

    fn media_cmd(&mut self, ty: &str, mut extra: Value) -> io::Result<()> {
        let Some(m) = self.media else { return Ok(()) };
        extra["type"] = json!(ty);
        extra["mediaSessionId"] = json!(m);
        extra["requestId"] = json!(self.next());
        let to = self.app.0.clone();
        self.tls.send(&to, NS_MEDIA, extra)
    }

    fn load(&mut self, m: Media) -> io::Result<()> {
        self.media = None;
        self.loading = self.next();
        self.st = Status {
            n: m.n,
            state: "buffering",
            t: m.start,
            volume: self.st.volume,
            error: String::new(),
        };
        let mut meta = json!({
            "metadataType": 3, "title": m.title, "artist": m.artist, "albumName": m.album,
        });
        if !m.cover.is_empty() {
            meta["images"] = json!([{ "url": m.cover }]);
        }
        let mut media = json!({
            "contentId": m.url, "contentType": m.mime, "streamType": "BUFFERED", "metadata": meta,
        });
        if m.duration > 0.0 {
            media["duration"] = json!(m.duration);
        }
        let v = json!({
            "type": "LOAD", "requestId": self.loading, "sessionId": self.app.1,
            "media": media, "autoplay": m.play, "currentTime": m.start,
        });
        let to = self.app.0.clone();
        self.tls.send(&to, NS_MEDIA, v)
    }

    /// Разобрать сообщение. false — приёмник закрыли с другого устройства.
    fn on(&mut self, from: &str, ns: &str, v: &Value) -> io::Result<bool> {
        match ns {
            NS_BEAT if v["type"] == "PING" => {
                self.tls.send(from, NS_BEAT, json!({ "type": "PONG" }))?;
            }
            NS_CONN if v["type"] == "CLOSE" && from == self.app.0 => return Ok(false),
            NS_RECV if v["type"] == "RECEIVER_STATUS" => {
                let s = &v["status"];
                if let Some(l) = s["volume"]["level"].as_f64() {
                    self.st.volume = if s["volume"]["muted"] == true { 0.0 } else { l };
                }
                let app = s["applications"]
                    .as_array()
                    .and_then(|a| a.iter().find(|x| x["appId"] == APP_ID));
                match app {
                    Some(a) if self.app.0.is_empty() => {
                        self.app = (
                            a["transportId"].as_str().unwrap_or("").into(),
                            a["sessionId"].as_str().unwrap_or("").into(),
                        );
                    }
                    Some(a) if a["sessionId"] != json!(self.app.1) => return Ok(false),
                    None if !self.app.0.is_empty() => return Ok(false),
                    _ => {}
                }
            }
            NS_MEDIA => match v["type"].as_str().unwrap_or("") {
                "MEDIA_STATUS" => self.media_status(v),
                "LOAD_FAILED" | "LOAD_CANCELLED" | "INVALID_REQUEST"
                    if v["requestId"].as_u64() == Some(self.loading) =>
                {
                    self.loading = 0;
                    self.st.state = "error";
                    self.st.error = "устройство не смогло открыть трек".into();
                }
                _ => {}
            },
            _ => {}
        }
        Ok(true)
    }

    fn media_status(&mut self, v: &Value) {
        let Some(s) = v["status"].as_array().and_then(|a| a.first()) else {
            return;
        };
        let id = s["mediaSessionId"].as_i64();
        if self.media.is_none() && self.loading != 0 && v["requestId"].as_u64() == Some(self.loading)
        {
            self.media = id;
            self.loading = 0;
        }
        // Состояния прошлого трека, пока грузится новый, не нужны.
        if self.media.is_none() || id != self.media {
            return;
        }
        if let Some(t) = s["currentTime"].as_f64() {
            self.st.t = t;
        }
        self.st.state = match s["playerState"].as_str().unwrap_or("") {
            "PLAYING" => "playing",
            "PAUSED" => "paused",
            "BUFFERING" | "LOADING" => "buffering",
            _ => match s["idleReason"].as_str().unwrap_or("") {
                "FINISHED" => "ended",
                "ERROR" => {
                    self.st.error = "устройство не смогло открыть трек".into();
                    "error"
                }
                "" => return,
                _ => "paused",
            },
        };
        if matches!(self.st.state, "ended" | "error") {
            self.media = None;
        }
    }

    fn exec(&mut self, c: Cmd) -> io::Result<bool> {
        match c {
            Cmd::Load(m) => self.load(m)?,
            Cmd::Play => self.media_cmd("PLAY", json!({}))?,
            Cmd::Pause => self.media_cmd("PAUSE", json!({}))?,
            Cmd::Seek(t) => self.media_cmd("SEEK", json!({ "currentTime": t }))?,
            Cmd::Volume(v) => {
                let id = self.next();
                self.tls.send(
                    "receiver-0",
                    NS_RECV,
                    json!({ "type": "SET_VOLUME", "volume": { "level": v }, "requestId": id }),
                )?;
            }
            Cmd::Close => {
                let id = self.next();
                let v = json!({ "type": "STOP", "sessionId": self.app.1, "requestId": id });
                let _ = self.tls.send("receiver-0", NS_RECV, v);
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Цикл сеанса: команды, сообщения, пульс раз в 5 секунд, время раз в секунду.
    fn run(&mut self, rx: &Receiver<Cmd>, mut out: impl FnMut(&Status)) -> io::Result<()> {
        let (mut beat, mut ask) = (Instant::now(), Instant::now());
        let mut heard = Instant::now();
        loop {
            loop {
                match rx.try_recv() {
                    Ok(c) => {
                        if !self.exec(c)? {
                            return Ok(());
                        }
                    }
                    Err(TryRecvError::Empty) => break,
                    Err(TryRecvError::Disconnected) => return Ok(()),
                }
            }
            if beat.elapsed() > Duration::from_secs(5) {
                beat = Instant::now();
                self.tls
                    .send("receiver-0", NS_BEAT, json!({ "type": "PING" }))?;
            }
            if heard.elapsed() > Duration::from_secs(20) {
                return Err(io::ErrorKind::TimedOut.into());
            }
            if ask.elapsed() > Duration::from_secs(1) && self.media.is_some() {
                ask = Instant::now();
                self.media_cmd("GET_STATUS", json!({}))?;
            }
            let was = self.st.clone();
            if let Some((from, ns, v)) = self.tls.recv()? {
                heard = Instant::now();
                if !self.on(&from, &ns, &v)? {
                    return Err(io::ErrorKind::ConnectionAborted.into());
                }
            }
            if self.st != was {
                out(&self.st);
            }
        }
    }
}

// ---------- DLNA ----------

const AVT: &str = "urn:schemas-upnp-org:service:AVTransport:1";
const RC: &str = "urn:schemas-upnp-org:service:RenderingControl:1";
const CM: &str = "urn:schemas-upnp-org:service:ConnectionManager:1";

fn soap(url: &str, svc: &str, action: &str, args: &[(&str, &str)]) -> Result<String, String> {
    if url.is_empty() {
        return Err("нет службы".into());
    }
    let inner: String = args
        .iter()
        .map(|(k, v)| format!("<{k}>{}</{k}>", esc(v)))
        .collect();
    let body = format!("<?xml version=\"1.0\" encoding=\"utf-8\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:{action} xmlns:u=\"{svc}\">{inner}</u:{action}></s:Body></s:Envelope>");
    match agent()
        .post(url)
        .set("Content-Type", "text/xml; charset=\"utf-8\"")
        .set("SOAPACTION", &format!("\"{svc}#{action}\""))
        .send_string(&body)
    {
        Ok(r) => body_of(r).ok_or_else(|| "ответ".into()),
        Err(ureq::Error::Status(c, r)) => {
            let b = body_of(r).unwrap_or_default();
            Err(tag(&b, "errorDescription").unwrap_or_else(|| format!("HTTP {c}")))
        }
        Err(e) => Err(e.to_string()),
    }
}

fn didl(m: &Media) -> String {
    let art = if m.cover.is_empty() {
        String::new()
    } else {
        format!("<upnp:albumArtURI>{}</upnp:albumArtURI>", esc(&m.cover))
    };
    let dur = if m.duration > 0.0 {
        format!(" duration=\"{}\"", hms(m.duration))
    } else {
        String::new()
    };
    format!(
        "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\"><item id=\"1\" parentID=\"0\" restricted=\"1\"><dc:title>{}</dc:title><dc:creator>{a}</dc:creator><upnp:artist>{a}</upnp:artist><upnp:album>{}</upnp:album>{art}<upnp:class>object.item.audioItem.musicTrack</upnp:class><res protocolInfo=\"http-get:*:{}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000\"{dur}>{}</res></item></DIDL-Lite>",
        esc(&m.title),
        esc(&m.album),
        m.mime,
        esc(&m.url),
        a = esc(&m.artist),
    )
}

struct Dlna {
    ctl: [String; 3],
    media: Option<Media>,
    /// Устройство уже начинало играть этот трек.
    started: bool,
    /// Место, на которое перейти после старта (не все умеют начинать не с нуля).
    want: f64,
    st: Status,
}

impl Dlna {
    fn av(&self, action: &str, extra: &[(&str, &str)]) -> Result<String, String> {
        let mut a = vec![("InstanceID", "0")];
        a.extend_from_slice(extra);
        soap(&self.ctl[0], AVT, action, &a)
    }

    fn load(&mut self, m: Media) {
        self.started = false;
        self.want = if m.start > 1.0 { m.start } else { 0.0 };
        self.st = Status {
            n: m.n,
            state: "buffering",
            t: m.start,
            volume: self.st.volume,
            error: String::new(),
        };
        let _ = self.av("Stop", &[]);
        let r = self
            .av(
                "SetAVTransportURI",
                &[("CurrentURI", &m.url), ("CurrentURIMetaData", &didl(&m))],
            )
            .and_then(|_| {
                if m.play {
                    self.av("Play", &[("Speed", "1")])
                } else {
                    Ok(String::new())
                }
            });
        if let Err(e) = r {
            self.st.state = "error";
            self.st.error = e;
        } else if !m.play {
            self.st.state = "paused";
        }
        self.media = Some(m);
    }

    /// false — сеанс закончен.
    fn exec(&mut self, c: Cmd) -> bool {
        match c {
            Cmd::Load(m) => self.load(m),
            Cmd::Play => {
                if self.av("Play", &[("Speed", "1")]).is_ok() {
                    self.st.state = "buffering";
                }
            }
            Cmd::Pause => {
                if self.av("Pause", &[]).is_ok() {
                    self.st.state = "paused";
                }
            }
            Cmd::Seek(t) => {
                self.st.t = t;
                if self.started {
                    let _ = self.av("Seek", &[("Unit", "REL_TIME"), ("Target", &hms(t))]);
                } else {
                    self.want = t;
                }
            }
            Cmd::Volume(v) => {
                self.st.volume = v;
                let n = ((v * 100.0).round() as i64).to_string();
                let _ = soap(
                    &self.ctl[1],
                    RC,
                    "SetVolume",
                    &[
                        ("InstanceID", "0"),
                        ("Channel", "Master"),
                        ("DesiredVolume", &n),
                    ],
                );
            }
            Cmd::Close => {
                let _ = self.av("Stop", &[]);
                return false;
            }
        }
        true
    }

    fn poll(&mut self) -> Result<(), String> {
        let Some(dur) = self.media.as_ref().map(|m| m.duration) else {
            return Ok(());
        };
        if matches!(self.st.state, "ended" | "error") {
            return Ok(());
        }
        let x = self.av("GetTransportInfo", &[])?;
        let state = tag(&x, "CurrentTransportState").unwrap_or_default();
        match state.as_str() {
            "PLAYING" => {
                self.started = true;
                self.st.state = "playing";
                if self.want > 0.0 {
                    let t = hms(self.want);
                    self.want = 0.0;
                    let _ = self.av("Seek", &[("Unit", "REL_TIME"), ("Target", &t)]);
                    return Ok(());
                }
            }
            "PAUSED_PLAYBACK" => self.st.state = "paused",
            "TRANSITIONING" => self.st.state = "buffering",
            "STOPPED" | "NO_MEDIA_PRESENT" if self.started => {
                // Остановился в конце — трек доигран; посреди трека — нажали «стоп» на устройстве.
                self.started = false;
                if dur <= 0.0 || self.st.t >= dur - 8.0 {
                    self.st.state = "ended";
                } else {
                    self.want = self.st.t;
                    self.st.state = "paused";
                }
                return Ok(());
            }
            _ => {}
        }
        if self.started {
            let p = self.av("GetPositionInfo", &[])?;
            if let Some(t) = tag(&p, "RelTime").and_then(|t| secs_of(&t)) {
                self.st.t = t;
            }
        }
        Ok(())
    }

    fn run(&mut self, rx: &Receiver<Cmd>, mut out: impl FnMut(&Status)) -> Result<(), String> {
        let mut fails = 0;
        loop {
            let was = self.st.clone();
            match rx.recv_timeout(Duration::from_secs(1)) {
                Ok(c) => {
                    if !self.exec(c) {
                        return Ok(());
                    }
                    // Ещё команды в очереди — опрос подождёт.
                    while let Ok(c) = rx.try_recv() {
                        if !self.exec(c) {
                            return Ok(());
                        }
                    }
                }
                Err(RecvTimeoutError::Timeout) => match self.poll() {
                    Ok(()) => fails = 0,
                    Err(e) => {
                        fails += 1;
                        if fails >= 5 {
                            return Err(e);
                        }
                    }
                },
                Err(RecvTimeoutError::Disconnected) => return Ok(()),
            }
            if self.st != was {
                out(&self.st);
            }
        }
    }
}

fn open_dlna(d: &Device) -> Result<(Dlna, bool), String> {
    // Отвечает ли вообще, и умеет ли FLAC.
    let info = soap(&d.ctl[0], AVT, "GetTransportInfo", &[("InstanceID", "0")]);
    if let Err(e) = info {
        return Err(e);
    }
    let sink = soap(&d.ctl[2], CM, "GetProtocolInfo", &[]).unwrap_or_default();
    let vol = soap(
        &d.ctl[1],
        RC,
        "GetVolume",
        &[("InstanceID", "0"), ("Channel", "Master")],
    )
    .ok()
    .and_then(|x| tag(&x, "CurrentVolume"))
    .and_then(|v| v.parse::<f64>().ok())
    .map_or(0.3, |v| (v / 100.0).clamp(0.0, 1.0));
    Ok((
        Dlna {
            ctl: d.ctl.clone(),
            media: None,
            started: false,
            want: 0.0,
            st: Status {
                state: "paused",
                volume: vol,
                ..Default::default()
            },
        },
        sink.contains("audio/flac") || sink.contains("audio/x-flac"),
    ))
}

// ---------- Команды интерфейса ----------

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

/// Найти устройства в домашней сети (около четырёх секунд).
#[tauri::command]
pub async fn cast_discover() -> Result<Vec<Device>, String> {
    blocking(|| {
        let wait = Duration::from_millis(3500);
        let a = std::thread::spawn(move || find_cast(wait));
        let mut all = find_dlna(wait);
        all.extend(a.join().unwrap_or_default());
        all.sort_by_key(|d| (d.kind, d.name.to_lowercase()));
        *lock(&DEVICES) = all.clone();
        Ok(all)
    })
    .await
}

/// Подключиться к найденному устройству. Возвращает его громкость.
#[tauri::command]
pub async fn cast_connect(app: AppHandle, id: String) -> Result<Value, String> {
    blocking(move || {
        let dev = lock(&DEVICES)
            .iter()
            .find(|d| d.id == id)
            .cloned()
            .ok_or("Устройство не найдено, обнови список")?;
        close();
        let addr = dev.addr.ok_or("адрес")?;
        let me = crate::sync::route_ip(&addr.to_string()).ok_or("нет сети")?;
        let port = cast_server(&app, true)?;
        let (tx, rx) = mpsc::channel();
        let a = app.clone();
        let opened = if dev.kind == "cast" {
            Chromecast::open(addr).map(|mut c| {
                let v = c.st.volume;
                std::thread::spawn(move || {
                    let r = c.run(&rx, |s| emit(&a, s));
                    finish(&a, c.st, r.err().map(|e| e.to_string()));
                });
                (v, true)
            })
        } else {
            open_dlna(&dev).map(|(mut d, flac)| {
                let v = d.st.volume;
                std::thread::spawn(move || {
                    let r = d.run(&rx, |s| emit(&a, s));
                    finish(&a, d.st, r.err());
                });
                (v, flac)
            })
        };
        let (volume, flac) = match opened {
            Ok(x) => x,
            Err(e) => {
                let _ = cast_server(&app, false);
                return Err(e);
            }
        };
        let res = json!({ "name": dev.name, "kind": dev.kind, "volume": volume });
        *lock(&SESSION) = Some(Session {
            dev,
            me,
            port,
            flac,
            tx,
        });
        Ok(res)
    })
    .await
}

/// Поток сеанса кончился. С ошибкой — устройство пропало, интерфейс вернёт звук на ПК.
fn finish(app: &AppHandle, mut st: Status, err: Option<String>) {
    if let Some(e) = err {
        st.state = "gone";
        st.error = e;
        emit(app, &st);
    }
}

fn close() {
    if let Some(s) = lock(&SESSION).take() {
        let _ = s.tx.send(Cmd::Close);
    }
}

#[tauri::command]
pub async fn cast_load(load: Load) -> Result<(), String> {
    blocking(move || {
        let g = lock(&SESSION);
        let s = g.as_ref().ok_or("нет устройства")?;
        let m = prepare(s, load)?;
        s.tx.send(Cmd::Load(m)).map_err(|_| "устройство отключилось".to_string())
    })
    .await
}

#[tauri::command]
pub fn cast_cmd(cmd: String, value: Option<f64>) -> Result<(), String> {
    let v = value.unwrap_or(0.0);
    let c = match cmd.as_str() {
        "play" => Cmd::Play,
        "pause" => Cmd::Pause,
        "seek" => Cmd::Seek(v.max(0.0)),
        "volume" => Cmd::Volume(v.clamp(0.0, 1.0)),
        _ => return Err("cmd".into()),
    };
    let g = lock(&SESSION);
    let s = g.as_ref().ok_or("нет устройства")?;
    s.tx.send(c).map_err(|_| "устройство отключилось".to_string())
}

#[tauri::command]
pub async fn cast_disconnect(app: AppHandle) -> Result<(), String> {
    blocking(move || {
        close();
        cast_server(&app, false).map(|_| ())
    })
    .await
}

/// Выход из Glow: остановить устройство, иначе оно доигрывает буфер.
pub fn shutdown() {
    if lock(&SESSION).is_some() {
        close();
        std::thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cast_frame_roundtrip() {
        let body = json!({ "type": "LOAD", "x": "я".repeat(200) }).to_string();
        let f = frame("receiver-0", NS_MEDIA, &body);
        assert_eq!(
            u32::from_be_bytes([f[0], f[1], f[2], f[3]]) as usize,
            f.len() - 4
        );
        let (from, ns, b) = parse_msg(&f[4..]).unwrap();
        assert_eq!(
            (from.as_str(), ns.as_str(), b.as_str()),
            ("glow", NS_MEDIA, body.as_str())
        );
        assert!(parse_msg(&f[4..40]).is_none());
    }

    const DESC: &str = r#"<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><friendlyName>ТВ &amp; колонка</friendlyName><modelName>X1</modelName><UDN>uuid:42</UDN><serviceList><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>av/ctl</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>http://10.9.9.9/cm</controlURL></service></serviceList></device></root>"#;

    #[test]
    fn dlna_description() {
        let d = parse_description("http://192.168.1.7:8080/dev/desc.xml", DESC).unwrap();
        assert_eq!(d.name, "ТВ & колонка");
        assert_eq!(d.id, "dlna:uuid:42");
        assert_eq!(d.ctl[0], "http://192.168.1.7:8080/dev/av/ctl");
        assert_eq!(d.ctl[1], "http://192.168.1.7:8080/rc");
        assert_eq!(d.ctl[2], "", "чужой адрес не берём");
    }

    #[test]
    fn ssdp_answer() {
        let r = "HTTP/1.1 200 OK\r\nLocation: http://192.168.1.7:80/d.xml\r\n\r\n";
        assert!(location(r, [192, 168, 1, 7].into()).is_some());
        assert!(location(r, [192, 168, 1, 8].into()).is_none());
    }

    #[test]
    fn times_and_xml() {
        assert_eq!(hms(3723.9), "1:02:03");
        assert_eq!(secs_of("0:01:02.5"), Some(62.5));
        assert_eq!(secs_of("NOT_IMPLEMENTED"), None);
        assert_eq!(unesc(&esc("a<b>&\"")), "a<b>&\"");
        assert_eq!(
            tag("<a:x k='1'>1</a:x><b:y/>", "y").as_deref(),
            Some("")
        );
    }

    #[test]
    fn formats() {
        assert_eq!(format_for("cast", "flac", "FLAC", 96000, true).0, "audio/flac");
        assert!(format_for("cast", "flac", "FLAC", 192000, true).1);
        assert!(format_for("dlna", "flac", "FLAC", 44100, false).1);
        assert!(format_for("cast", "m4a", "ALAC", 44100, true).1);
        assert!(!format_for("cast", "m4a", "AAC", 44100, true).1);
        assert!(format_for("dlna", "", "", 0, true).1);
    }
}
