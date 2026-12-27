//! Подсветка в такт (2.4): корпус, клавиатура и ленты светятся цветами обложки.
//!
//! - **OpenRGB** — программа с включённым сервером SDK на этом же компьютере (127.0.0.1:6742);
//! - **WLED** — ленты в домашней сети, живые цвета по UDP 21324. Замолчим — лента сама вернётся к своему режиму;
//! - **Philips Hue** — мост в домашней сети, до десяти команд в секунду, поэтому лампы переливаются, а не мигают.
//!
//! Ничего не ищется и не подключается само: сеть трогаем только по нажатию «Найти» и пока подсветка включена.
//! После выключения и выхода из Glow всё возвращается, как было.

use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::pulse::{Beat, Pulse, BANDS};

type Rgb = [f32; 3];

#[derive(Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    on: bool,
    effect: String,
    /// 0…1
    bright: f32,
    openrgb: bool,
    /// Устройства OpenRGB, которые трогать не надо.
    skip: Vec<String>,
    wled: Vec<Wled>,
    hue: Option<Hue>,
}

#[derive(Deserialize, Serialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Wled {
    ip: String,
    name: String,
    leds: usize,
}

#[derive(Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Hue {
    ip: String,
    key: String,
    /// Номера ламп; пусто — все.
    lights: Vec<String>,
}

#[derive(Serialize, Clone, Default)]
struct Seen {
    ok: bool,
    /// Название устройства и сколько у него огоньков.
    devices: Vec<(String, usize)>,
    error: String,
}

/// Что сейчас показывать: пишет один поток, читают все устройства.
#[derive(Clone)]
struct Scene {
    t: f32,
    beat: Beat,
    /// Сколько секунд назад были последние четыре удара.
    waves: [f32; 4],
    cols: Vec<Rgb>,
    effect: String,
    bright: f32,
}

static SCENE: Mutex<Option<Scene>> = Mutex::new(None);
static COLORS: Mutex<Vec<Rgb>> = Mutex::new(Vec::new());
static CONFIG: Mutex<Option<Config>> = Mutex::new(None);
/// Номер запуска: у старых потоков он другой, и они сами заканчивают.
static RUN: AtomicU64 = AtomicU64::new(0);
static THREADS: Mutex<Vec<JoinHandle<()>>> = Mutex::new(Vec::new());
static SEEN: Mutex<Option<Seen>> = Mutex::new(None);
static TEST: Mutex<Option<Instant>> = Mutex::new(None);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
fn alive(run: u64) -> bool {
    RUN.load(Ordering::SeqCst) == run
}
/// Подождать, но проснуться, как только подсветку выключат.
fn nap(run: u64, ms: u64) {
    let end = Instant::now() + Duration::from_millis(ms);
    while alive(run) && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(40).min(end.saturating_duration_since(Instant::now())));
    }
}

/// Только адрес домашней сети: чужие серверы подсветке ни к чему.
fn home_ip(s: &str) -> Result<Ipv4Addr, String> {
    s.trim()
        .parse::<Ipv4Addr>()
        .ok()
        .filter(|i| i.is_private() || i.is_link_local() || (cfg!(test) && i.is_loopback()))
        .ok_or_else(|| "нужен адрес из домашней сети, например 192.168.1.50".into())
}

// ================= Рисунок =================

fn mix(a: Rgb, b: Rgb, k: f32) -> Rgb {
    [0, 1, 2].map(|i| a[i] + (b[i] - a[i]) * k)
}

/// Цвет обложки в точке 0…1; концы сходятся, поэтому рисунок может ехать по кругу.
fn tint(cols: &[Rgb], x: f32) -> Rgb {
    if cols.is_empty() {
        return [0.45, 0.35, 1.0];
    }
    let x = x.rem_euclid(1.0) * cols.len() as f32;
    let i = x as usize % cols.len();
    let k = x.fract();
    mix(cols[i], cols[(i + 1) % cols.len()], k * k * (3.0 - 2.0 * k))
}

/// Цвет огонька: x — место на устройстве 0…1. Пол яркости есть всегда, поэтому свет дышит, а не мигает.
fn paint(s: &Scene, x: f32) -> [u8; 3] {
    let b = &s.beat;
    let drift = s.t * 0.018;
    let (c, v) = match s.effect.as_str() {
        "spectrum" => {
            let p = x.clamp(0.0, 1.0) * (BANDS - 1) as f32;
            let i = p as usize;
            let v = b.bands[i] + (b.bands[(i + 1).min(BANDS - 1)] - b.bands[i]) * p.fract();
            (tint(&s.cols, x * 0.75 + drift), 0.10 + 0.90 * v)
        }
        "wave" => {
            // От середины к краям; старая волна слабее.
            let d = (x - 0.5).abs() * 2.0;
            let w = s.waves.iter().fold(0f32, |a, t| {
                a.max((1.0 - ((d - t * 1.5) / 0.22).powi(2)).max(0.0) * (1.0 - t / 1.1).max(0.0))
            });
            (tint(&s.cols, x * 0.35 + drift + w * 0.18), 0.16 + 0.14 * b.bass + 0.70 * w)
        }
        "calm" => {
            let v = 0.55 + 0.12 * (s.t * 0.35 + x * 4.0).sin();
            (tint(&s.cols, x * 0.5 + s.t * 0.012), v)
        }
        _ => (tint(&s.cols, x * 0.45 + drift), 0.22 + 0.55 * b.bass + 0.23 * b.hit),
    };
    // На паузе остаётся спокойный отсвет.
    let calm = 0.20;
    let v = (calm + (v - calm) * if s.effect == "calm" { 1.0 } else { b.play }) * s.bright;
    // Светодиоды линейные, глаз — нет: без степени цвета были бы бледными.
    c.map(|q| ((q * v.clamp(0.0, 1.0)).clamp(0.0, 1.0).powf(2.0) * 255.0).round() as u8)
}

fn strip(s: &Scene, n: usize) -> Vec<[u8; 3]> {
    (0..n).map(|i| paint(s, if n > 1 { i as f32 / (n - 1) as f32 } else { 0.5 })).collect()
}

fn scene_now() -> Option<Scene> {
    lock(&SCENE).clone()
}

/// Сердце подсветки: сорок раз в секунду слушает музыку и обновляет сцену.
fn heart(run: u64) {
    let mut p = Pulse::new();
    let (mut last, mut waves, mut next) = (Instant::now(), [9f32; 4], 0);
    let mut cols: Vec<Rgb> = Vec::new();
    let mut t = 0f32;
    while alive(run) {
        let dt = last.elapsed().as_secs_f32().min(0.2);
        last = Instant::now();
        t += dt;
        let test = lock(&TEST).filter(|x| x.elapsed() < Duration::from_secs(6));
        if let Some(from) = test {
            // «Проверить»: ровный пульс без музыки.
            let x = from.elapsed().as_secs_f32();
            let k = (x * 1.6).fract();
            let new = k * 0.625 < dt;
            let b = &mut p.now;
            b.play = 1.0;
            b.bass = (-k * 2.6).exp();
            b.hit = b.bass;
            b.bands = std::array::from_fn(|i| (0.5 + 0.5 * (x * 4.0 - i as f32 * 0.55).sin()).powf(1.5));
            if new {
                next = (next + 1) % 4;
                waves[next] = 0.0;
            }
        } else if p.step(crate::audio::tap(), dt).hit > 0.99 {
            next = (next + 1) % 4;
            waves[next] = 0.0;
        }
        waves.iter_mut().for_each(|w| *w += dt);
        // Цвета новой песни перетекают около секунды.
        let goal = lock(&COLORS).clone();
        if cols.len() != goal.len() {
            cols = goal;
        } else {
            let k = 1.0 - (-dt * 2.2).exp();
            cols.iter_mut().zip(&goal).for_each(|(c, g)| *c = mix(*c, *g, k));
        }
        if let Some(c) = &*lock(&CONFIG) {
            *lock(&SCENE) = Some(Scene {
                t,
                beat: p.now.clone(),
                waves,
                cols: cols.clone(),
                effect: c.effect.clone(),
                bright: c.bright.clamp(0.05, 1.0),
            });
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

// ================= OpenRGB =================

const ORGB_PORT: u16 = 6742;
/// Версия протокола, которую мы умеем разбирать целиком.
const ORGB_VER: u32 = 4;

fn packet(dev: u32, id: u32, data: &[u8]) -> Vec<u8> {
    let mut b = Vec::with_capacity(16 + data.len());
    b.extend(b"ORGB");
    b.extend(dev.to_le_bytes());
    b.extend(id.to_le_bytes());
    b.extend((data.len() as u32).to_le_bytes());
    b.extend(data);
    b
}

fn colors_packet(dev: u32, cols: &[[u8; 3]]) -> Vec<u8> {
    let mut d = Vec::with_capacity(6 + cols.len() * 4);
    d.extend((6 + cols.len() as u32 * 4).to_le_bytes());
    d.extend((cols.len() as u16).to_le_bytes());
    cols.iter().for_each(|c| d.extend([c[0], c[1], c[2], 0]));
    packet(dev, 1050, &d)
}

struct Rd<'a>(&'a [u8]);
impl<'a> Rd<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let (a, b) = self.0.split_at_checked(n)?;
        self.0 = b;
        Some(a)
    }
    fn u16(&mut self) -> Option<usize> {
        self.take(2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize)
    }
    fn u32(&mut self) -> Option<u32> {
        self.take(4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }
    fn text(&mut self) -> Option<String> {
        let n = self.u16()?;
        Some(String::from_utf8_lossy(self.take(n)?).trim_end_matches('\0').to_string())
    }
}

#[derive(Debug, PartialEq)]
struct Board {
    id: u32,
    name: String,
    leds: usize,
    /// Прежний режим и цвета — чтобы вернуть их после себя.
    mode: (u32, Vec<u8>),
    colors: Vec<[u8; 3]>,
}

fn board(id: u32, data: &[u8], ver: u32) -> Option<Board> {
    let mut r = Rd(data);
    r.u32()?; // размер
    r.u32()?; // вид устройства
    let name = r.text()?;
    for _ in 0..if ver >= 1 { 5 } else { 4 } {
        r.text()?;
    }
    let modes = r.u16()?;
    let active = r.u32()?;
    let mut mode = Vec::new();
    for i in 0..modes {
        let from = r.0;
        r.text()?;
        r.take(4 * if ver >= 3 { 12 } else { 9 })?;
        let n = r.u16()?;
        r.take(n * 4)?;
        if i as u32 == active {
            mode = from[..from.len() - r.0.len()].to_vec();
        }
    }
    for _ in 0..r.u16()? {
        r.text()?;
        r.take(16)?;
        let n = r.u16()?;
        r.take(n)?;
        if ver >= 4 {
            for _ in 0..r.u16()? {
                r.text()?;
                r.take(12)?;
            }
        }
    }
    let leds = r.u16()?;
    for _ in 0..leds {
        r.text()?;
        r.u32()?;
    }
    let n = r.u16()?;
    let colors = r.take(n * 4)?.chunks_exact(4).map(|c| [c[0], c[1], c[2]]).collect();
    Some(Board { id, name, leds: n, mode: (active, mode), colors })
}

struct OpenRgb {
    s: TcpStream,
    boards: Vec<Board>,
}

impl OpenRgb {
    /// Прочитать пакет с нужным номером; остальные пропускаем.
    fn read(s: &mut TcpStream, want: u32) -> io::Result<Vec<u8>> {
        let bad = |m| io::Error::new(io::ErrorKind::InvalidData, m);
        for _ in 0..50 {
            let mut h = [0u8; 16];
            s.read_exact(&mut h)?;
            let n = |i: usize| u32::from_le_bytes([h[i], h[i + 1], h[i + 2], h[i + 3]]);
            if &h[..4] != b"ORGB" || n(12) > 4 << 20 {
                return Err(bad("не OpenRGB"));
            }
            let mut d = vec![0u8; n(12) as usize];
            s.read_exact(&mut d)?;
            if n(8) == want {
                return Ok(d);
            }
        }
        Err(bad("нет ответа"))
    }

    fn open(addr: SocketAddr) -> io::Result<OpenRgb> {
        let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(600))?;
        s.set_nodelay(true)?;
        s.set_read_timeout(Some(Duration::from_millis(2500)))?;
        s.set_write_timeout(Some(Duration::from_millis(800)))?;
        s.write_all(&packet(0, 50, b"Glow\0"))?;
        s.write_all(&packet(0, 40, &ORGB_VER.to_le_bytes()))?;
        // Самые старые серверы на вопрос о версии не отвечают.
        let ver = match Self::read(&mut s, 40) {
            Ok(d) if d.len() >= 4 => u32::from_le_bytes([d[0], d[1], d[2], d[3]]).min(ORGB_VER),
            Ok(_) => 0,
            Err(e) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => 0,
            Err(e) => return Err(e),
        };
        s.write_all(&packet(0, 0, &[]))?;
        let d = Self::read(&mut s, 0)?;
        let count = d.get(..4).map_or(0, |d| u32::from_le_bytes([d[0], d[1], d[2], d[3]])).min(64);
        let mut boards = Vec::new();
        for i in 0..count {
            let ask = if ver > 0 { ver.to_le_bytes().to_vec() } else { vec![] };
            s.write_all(&packet(i, 1, &ask))?;
            let d = Self::read(&mut s, 1)?;
            boards.extend(board(i, &d, ver).filter(|b| b.leds > 0));
        }
        Ok(OpenRgb { s, boards })
    }

    fn take_over(&mut self, skip: &[String]) -> io::Result<()> {
        self.boards.retain(|b| !skip.contains(&b.name));
        for b in &self.boards {
            self.s.write_all(&packet(b.id, 1100, &[]))?;
        }
        Ok(())
    }

    fn show(&mut self, s: &Scene) -> io::Result<()> {
        for b in &self.boards {
            self.s.write_all(&colors_packet(b.id, &strip(s, b.leds)))?;
        }
        Ok(())
    }

    /// Список устройств сменился: сервер прислал об этом пакет.
    fn changed(&mut self) -> io::Result<bool> {
        self.s.set_nonblocking(true)?;
        let mut h = [0u8; 16];
        let r = self.s.peek(&mut h);
        self.s.set_nonblocking(false)?;
        match r {
            Ok(0) => Err(io::ErrorKind::ConnectionAborted.into()),
            Ok(_) => Ok(true),
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => Ok(false),
            Err(e) => Err(e),
        }
    }

    fn give_back(&mut self) {
        for b in &self.boards {
            let _ = self.s.write_all(&colors_packet(b.id, &b.colors));
            if !b.mode.1.is_empty() {
                let mut d = Vec::new();
                d.extend((8 + b.mode.1.len() as u32).to_le_bytes());
                d.extend(b.mode.0.to_le_bytes());
                d.extend(&b.mode.1);
                let _ = self.s.write_all(&packet(b.id, 1101, &d));
            }
        }
        let _ = self.s.flush();
        // Сервер разбирает пакеты по очереди: даём ему дочитать, прежде чем закрыть связь.
        let _ = self.s.shutdown(std::net::Shutdown::Write);
        let _ = self.s.set_read_timeout(Some(Duration::from_millis(250)));
        let _ = io::copy(&mut (&self.s).take(1 << 16), &mut io::sink());
    }
}

fn orgb_addr() -> SocketAddr {
    (Ipv4Addr::LOCALHOST, ORGB_PORT).into()
}

fn orgb_error(e: &io::Error) -> String {
    match e.kind() {
        io::ErrorKind::ConnectionRefused | io::ErrorKind::TimedOut => {
            "OpenRGB не отвечает: открой программу и нажми «Start Server» на вкладке SDK Server".into()
        }
        _ => format!("OpenRGB: {e}"),
    }
}

fn openrgb(run: u64, addr: SocketAddr, skip: Vec<String>) {
    // Прежние режимы запоминаем с первого подключения: после обрыва там были бы уже наши цвета.
    let mut first: Vec<Board> = Vec::new();
    while alive(run) {
        let mut o = match OpenRgb::open(addr) {
            Ok(o) => o,
            Err(e) => {
                *lock(&SEEN) = Some(Seen { error: orgb_error(&e), ..Default::default() });
                nap(run, 6000);
                continue;
            }
        };
        *lock(&SEEN) = Some(Seen {
            ok: true,
            devices: o.boards.iter().map(|b| (b.name.clone(), b.leds)).collect(),
            error: String::new(),
        });
        for b in &mut o.boards {
            match first.iter().find(|f| f.name == b.name && f.leds == b.leds) {
                Some(f) => (b.mode, b.colors) = (f.mode.clone(), f.colors.clone()),
                None => first.push(Board { name: b.name.clone(), mode: b.mode.clone(), colors: b.colors.clone(), ..*b }),
            }
        }
        let mut n = 0u32;
        let mut go = o.take_over(&skip);
        while go.is_ok() && alive(run) {
            if let Some(s) = scene_now() {
                go = o.show(&s);
            }
            n += 1;
            if go.is_ok() && n % 30 == 0 {
                match o.changed() {
                    Ok(true) => break,
                    Ok(false) => {}
                    Err(e) => go = Err(e),
                }
            }
            std::thread::sleep(Duration::from_millis(33));
        }
        if !alive(run) {
            o.give_back();
        }
    }
}

// ================= WLED =================

/// Пакеты живых цветов: DRGB до 490 огоньков, дальше DNRGB кусками. Второй байт — через сколько секунд
/// тишины лента вернётся к своему режиму.
fn wled_packets(cols: &[[u8; 3]]) -> Vec<Vec<u8>> {
    if cols.len() <= 490 {
        let mut b = vec![2u8, 2];
        cols.iter().for_each(|c| b.extend(c));
        return vec![b];
    }
    cols.chunks(489)
        .enumerate()
        .map(|(i, part)| {
            let at = (i * 489) as u16;
            let mut b = vec![4u8, 2];
            b.extend(at.to_be_bytes());
            part.iter().for_each(|c| b.extend(c));
            b
        })
        .collect()
}

fn wled(run: u64, list: Vec<(SocketAddr, usize)>) {
    let Ok(s) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)) else { return };
    let _ = s.set_nonblocking(true);
    while alive(run) {
        if let Some(sc) = scene_now() {
            for (a, n) in &list {
                for p in wled_packets(&strip(&sc, *n)) {
                    let _ = s.send_to(&p, a);
                }
            }
        }
        std::thread::sleep(Duration::from_millis(28));
    }
}

fn http() -> ureq::Agent {
    // Домашние устройства — мимо прокси.
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_millis(1500))
        .timeout(Duration::from_secs(4))
        .redirects(0)
        .build()
}

fn json_of(r: ureq::Response) -> Option<Value> {
    let mut b = Vec::new();
    r.into_reader().take(2 << 20).read_to_end(&mut b).ok()?;
    serde_json::from_slice(&b).ok()
}

fn wled_info(ip: Ipv4Addr) -> Option<Wled> {
    let v = json_of(http().get(&format!("http://{ip}/json/info")).call().ok()?)?;
    if v["brand"].as_str().is_some_and(|b| b != "WLED") {
        return None;
    }
    let leds = v["leds"]["count"].as_u64()? as usize;
    Some(Wled {
        ip: ip.to_string(),
        name: v["name"].as_str().unwrap_or("WLED").chars().take(60).collect(),
        leds: leds.clamp(1, 4000),
    })
}

// ================= Philips Hue =================

/// RGB (0…255, уже после степени) → цвет и яркость моста.
fn hue_xy([r, g, b]: [u8; 3]) -> ([f32; 2], u8) {
    let [r, g, b] = [r, g, b].map(|v| v as f32 / 255.0);
    let (x, y, z) = (
        r * 0.4124 + g * 0.3576 + b * 0.1805,
        r * 0.2126 + g * 0.7152 + b * 0.0722,
        r * 0.0193 + g * 0.1192 + b * 0.9505,
    );
    let s = x + y + z;
    let xy = if s < 1e-4 { [0.3127, 0.329] } else { [x / s, y / s] };
    (xy.map(|v| (v * 1000.0).round() / 1000.0), (r.max(g).max(b).sqrt() * 254.0).round().clamp(1.0, 254.0) as u8)
}

fn hue_lights(ip: &str, key: &str) -> Result<Vec<(String, Value)>, String> {
    let v = http()
        .get(&format!("http://{ip}/api/{key}/lights"))
        .call()
        .ok()
        .and_then(json_of)
        .ok_or("мост Hue не отвечает")?;
    let Some(o) = v.as_object() else {
        return Err("мост Hue забыл Glow: подключи его заново".into());
    };
    Ok(o.iter()
        .filter(|(_, l)| l["state"]["xy"].is_array())
        .map(|(k, l)| (k.clone(), l.clone()))
        .collect())
}

fn hue(run: u64, h: Hue) {
    let a = http();
    let put = |id: &str, v: Value| a.put(&format!("http://{}/api/{}/lights/{id}/state", h.ip, h.key)).send_json(v).is_ok();
    let mut list = Vec::new();
    while alive(run) && list.is_empty() {
        list = hue_lights(&h.ip, &h.key).unwrap_or_default();
        list.retain(|(id, _)| h.lights.is_empty() || h.lights.contains(id));
        if list.is_empty() {
            nap(run, 8000);
        }
    }
    let n = list.len();
    let mut i = 0;
    while alive(run) && n > 0 {
        if let Some(mut s) = scene_now() {
            // Мост успевает десять команд в секунду: по лампе за раз, поэтому вместо ударов — плавное дыхание.
            s.beat.hit = 0.0;
            if matches!(s.effect.as_str(), "spectrum" | "wave") {
                s.effect = String::new();
            }
            let (xy, bri) = hue_xy(paint(&s, i as f32 / n as f32));
            put(&list[i].0, json!({ "on": true, "xy": xy, "bri": bri, "transitiontime": 1 + n.min(8) / 2 }));
        }
        i = (i + 1) % n;
        nap(run, 105);
    }
    for (id, l) in &list {
        let s = &l["state"];
        let mut v = json!({ "transitiontime": 6 });
        for k in ["bri", "xy", "ct"] {
            // Лампа запоминает либо цвет, либо температуру белого.
            if !s[k].is_null() && !(k == "xy" && s["colormode"] == "ct") && !(k == "ct" && s["colormode"] != "ct") {
                v[k] = s[k].clone();
            }
        }
        put(id, v);
        // Цвет выключенной лампе не вернуть, поэтому гасим её последней.
        if s["on"] == false {
            put(id, json!({ "on": false }));
        }
        std::thread::sleep(Duration::from_millis(60));
    }
}

// ================= Запуск =================

fn stop() {
    RUN.fetch_add(1, Ordering::SeqCst);
    let old = std::mem::take(&mut *lock(&THREADS));
    let end = Instant::now() + Duration::from_millis(1800);
    for t in old {
        while !t.is_finished() && Instant::now() < end {
            std::thread::sleep(Duration::from_millis(15));
        }
    }
    *lock(&SCENE) = None;
}

fn start(c: &Config) {
    let run = RUN.fetch_add(1, Ordering::SeqCst) + 1;
    let mut t = lock(&THREADS);
    t.push(std::thread::spawn(move || heart(run)));
    if c.openrgb {
        let skip = c.skip.clone();
        t.push(std::thread::spawn(move || openrgb(run, orgb_addr(), skip)));
    }
    let w: Vec<(SocketAddr, usize)> = c
        .wled
        .iter()
        .filter_map(|w| Some((SocketAddr::from((home_ip(&w.ip).ok()?, 21324)), w.leds.clamp(1, 4000))))
        .collect();
    if !w.is_empty() {
        t.push(std::thread::spawn(move || wled(run, w)));
    }
    if let Some(h) = c.hue.clone().filter(|h| home_ip(&h.ip).is_ok() && key_ok(&h.key)) {
        t.push(std::thread::spawn(move || hue(run, h)));
    }
}

fn key_ok(k: &str) -> bool {
    (8..=80).contains(&k.len()) && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Выход из Glow: вернуть свет, как был.
pub fn shutdown() {
    if lock(&CONFIG).take().is_some_and(|c| c.on) {
        stop();
    }
}

/// Цвета играющей песни (их считает интерфейс по обложке).
pub fn colors(doc: &Value) {
    let c: Vec<Rgb> = doc["colors"]
        .as_array()
        .into_iter()
        .flatten()
        .take(6)
        .map(|c| [0, 1, 2].map(|i| (c[i].as_f64().unwrap_or(0.0) as f32 / 255.0).clamp(0.0, 1.0)))
        .collect();
    if !c.is_empty() {
        *lock(&COLORS) = c;
    }
}

// ================= Команды =================

#[tauri::command]
pub async fn lights_set(cfg: Config) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        static ONE: Mutex<()> = Mutex::new(());
        let _one = lock(&ONE);
        let was = lock(&CONFIG).replace(cfg.clone()).unwrap_or_default();
        // Яркость и рисунок меняются на ходу, без переподключения.
        let same = Config { effect: String::new(), bright: 0.0, ..was.clone() } == Config { effect: String::new(), bright: 0.0, ..cfg.clone() };
        if same {
            return;
        }
        if was.on {
            stop();
        }
        *lock(&SEEN) = None;
        if cfg.on {
            start(&cfg);
        }
    })
    .await;
}

/// Что с OpenRGB сейчас: { ok, devices, error } или null, если к нему не обращались.
#[tauri::command]
pub fn lights_status() -> Value {
    json!(lock(&SEEN).clone())
}

/// Шесть секунд ровного пульса, чтобы увидеть, что всё подключилось.
#[tauri::command]
pub fn lights_test() {
    *lock(&TEST) = Some(Instant::now());
}

fn browse(kind: &str, wait: Duration) -> Vec<Ipv4Addr> {
    use mdns_sd::{ServiceDaemon, ServiceEvent};
    let Ok(d) = ServiceDaemon::new() else { return vec![] };
    let mut out = Vec::new();
    if let Ok(rx) = d.browse(kind) {
        let end = Instant::now() + wait;
        while let Some(left) = end.checked_duration_since(Instant::now()) {
            let Ok(ev) = rx.recv_timeout(left) else { break };
            if let ServiceEvent::ServiceResolved(s) = ev {
                out.extend(s.get_addresses_v4().into_iter().next().filter(|i| !out.contains(i)));
            }
        }
    }
    let _ = d.shutdown();
    out
}

/// По нажатию «Найти»: OpenRGB на этом компьютере, WLED и мосты Hue в домашней сети.
#[tauri::command]
pub async fn lights_find() -> Value {
    tauri::async_runtime::spawn_blocking(|| {
        let w = std::thread::spawn(|| {
            browse("_wled._tcp.local.", Duration::from_secs(4)).into_iter().filter_map(wled_info).collect::<Vec<_>>()
        });
        let h = std::thread::spawn(|| browse("_hue._tcp.local.", Duration::from_secs(4)));
        let on = lock(&CONFIG).as_ref().is_some_and(|c| c.on && c.openrgb);
        let o = if on {
            lock(&SEEN).clone().unwrap_or_default()
        } else {
            match OpenRgb::open(orgb_addr()) {
                Ok(o) => Seen {
                    ok: true,
                    devices: o.boards.iter().map(|b| (b.name.clone(), b.leds)).collect(),
                    error: String::new(),
                },
                Err(e) => Seen { error: orgb_error(&e), ..Default::default() },
            }
        };
        json!({
            "openrgb": o,
            "wled": w.join().unwrap_or_default(),
            "hue": h.join().unwrap_or_default().iter().map(|i| i.to_string()).collect::<Vec<_>>(),
        })
    })
    .await
    .unwrap_or(Value::Null)
}

/// Лента по адресу, который ввели руками.
#[tauri::command]
pub async fn lights_wled(ip: String) -> Result<Wled, String> {
    let ip = home_ip(&ip)?;
    tauri::async_runtime::spawn_blocking(move || wled_info(ip).ok_or_else(|| "по этому адресу WLED не отвечает".into()))
        .await
        .map_err(|e| e.to_string())?
}

/// Знакомство с мостом Hue: сначала нажимают круглую кнопку на нём. → { key, lights: [[номер, имя]] }, "press" — кнопку ещё не нажали.
#[tauri::command]
pub async fn lights_hue(ip: String, key: Option<String>) -> Result<Value, String> {
    let ip = home_ip(&ip)?.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let key = match key.filter(|k| key_ok(k)) {
            Some(k) => k,
            None => {
                let v = http()
                    .post(&format!("http://{ip}/api"))
                    .send_json(json!({ "devicetype": "glow#pc" }))
                    .ok()
                    .and_then(json_of)
                    .ok_or("мост Hue не отвечает")?;
                if v[0]["error"]["type"] == 101 {
                    return Err("press".to_string());
                }
                let k = v[0]["success"]["username"].as_str().unwrap_or("").to_string();
                if !key_ok(&k) {
                    return Err("мост Hue ответил непонятно".into());
                }
                k
            }
        };
        let l: Vec<(String, String)> = hue_lights(&ip, &key)?
            .into_iter()
            .map(|(id, l)| (id, l["name"].as_str().unwrap_or("Hue").chars().take(60).collect()))
            .collect();
        Ok(json!({ "ip": ip, "key": key, "lights": l }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn scene(effect: &str) -> Scene {
        Scene {
            t: 3.0,
            beat: Beat { play: 1.0, bass: 0.5, hit: 0.2, bands: [0.5; BANDS], ..Default::default() },
            waves: [0.2, 9.0, 9.0, 9.0],
            cols: vec![[1.0, 0.0, 0.0], [0.0, 0.0, 1.0]],
            effect: effect.into(),
            bright: 1.0,
        }
    }

    #[test]
    fn effects_stay_soft() {
        for e in ["breathe", "spectrum", "wave", "calm"] {
            let s = scene(e);
            assert!(strip(&s, 60).iter().any(|c| c.iter().any(|v| *v > 20)), "{e} темно");
            // Пауза: свет не гаснет совсем и не горит в полную силу.
            let mut p = s.clone();
            p.beat = Beat::default();
            let m = strip(&p, 9).iter().flatten().copied().max().unwrap();
            assert!(m > 0 && m < 150, "{e}: {m}");
            // Самый сильный удар поднимает яркость, но не из полной темноты.
            let mut h = s.clone();
            (h.beat.hit, h.beat.bass) = (1.0, 1.0);
            assert!(strip(&h, 9).iter().flatten().count() == 27);
        }
        let mut half = scene("calm");
        half.bright = 0.5;
        assert!(paint(&half, 0.0)[0] < paint(&scene("calm"), 0.0)[0]);
    }

    #[test]
    fn wled_long_strip() {
        let p = wled_packets(&vec![[1, 2, 3]; 300]);
        assert_eq!((p.len(), p[0].len(), p[0][0]), (1, 902, 2));
        let p = wled_packets(&vec![[1, 2, 3]; 1000]);
        assert_eq!(p.len(), 3);
        assert_eq!(&p[1][..4], &[4, 2, 1, 0xe9]);
        assert!(p.iter().all(|b| b.len() <= 1472));
    }

    #[test]
    fn hue_colors() {
        let (xy, bri) = hue_xy([255, 0, 0]);
        assert!(xy[0] > 0.6 && bri == 254);
        assert!(hue_xy([0, 0, 0]).1 >= 1);
    }

    #[test]
    fn home_only() {
        assert!(home_ip("192.168.1.7").is_ok());
        for x in ["8.8.8.8", "example.com", "192.168.1.7/x", ""] {
            assert!(home_ip(x).is_err(), "{x}");
        }
        assert!(key_ok("aB3-aaaaaaaa") && !key_ok("../lights") && !key_ok(""));
    }

    fn text(b: &mut Vec<u8>, s: &str) {
        b.extend((s.len() as u16 + 1).to_le_bytes());
        b.extend(s.as_bytes());
        b.push(0);
    }

    /// Описание клавиатуры с двумя режимами, матрицей и сегментом, как его шлёт OpenRGB 0.9.
    fn keyboard() -> Vec<u8> {
        let mut b = vec![5, 0, 0, 0];
        ["Keyboard", "ACME", "test", "1", "x", "usb"].iter().for_each(|s| text(&mut b, s));
        b.extend(2u16.to_le_bytes());
        b.extend(1i32.to_le_bytes());
        for m in ["Direct", "Rainbow"] {
            text(&mut b, m);
            b.extend([7u8; 48]);
            b.extend(1u16.to_le_bytes());
            b.extend([1, 2, 3, 0]);
        }
        b.extend(1u16.to_le_bytes());
        text(&mut b, "Keys");
        b.extend([0u8; 16]);
        b.extend(16u16.to_le_bytes());
        b.extend([0u8; 16]);
        b.extend(1u16.to_le_bytes());
        text(&mut b, "Left");
        b.extend([0u8; 12]);
        b.extend(2u16.to_le_bytes());
        for l in ["A", "B"] {
            text(&mut b, l);
            b.extend([0u8; 4]);
        }
        b.extend(2u16.to_le_bytes());
        b.extend([9, 8, 7, 0, 6, 5, 4, 0]);
        let mut o = (b.len() as u32 + 4).to_le_bytes().to_vec();
        o.extend(b);
        o
    }

    #[test]
    fn openrgb_takes_and_gives_back() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut got: Vec<(u32, Vec<u8>)> = vec![];
            loop {
                let mut h = [0u8; 16];
                if s.read_exact(&mut h).is_err() {
                    return got;
                }
                let n = |i: usize| u32::from_le_bytes(h[i..i + 4].try_into().unwrap());
                let mut d = vec![0; n(12) as usize];
                s.read_exact(&mut d).unwrap();
                match n(8) {
                    40 => {
                        // Перед ответом сервер вправе прислать и другое.
                        s.write_all(&packet(0, 100, &[])).unwrap();
                        s.write_all(&packet(0, 40, &5u32.to_le_bytes())).unwrap()
                    }
                    0 => s.write_all(&packet(0, 0, &1u32.to_le_bytes())).unwrap(),
                    1 => {
                        assert_eq!(d, 4u32.to_le_bytes());
                        s.write_all(&packet(0, 1, &keyboard())).unwrap()
                    }
                    _ => {}
                }
                got.push((n(8), d));
            }
        });
        let mut o = OpenRgb::open(addr).unwrap();
        assert_eq!((o.boards[0].name.as_str(), o.boards[0].leds, o.boards[0].mode.0), ("Keyboard", 2, 1));
        assert_eq!(o.boards[0].colors, [[9, 8, 7], [6, 5, 4]]);
        o.take_over(&[]).unwrap();
        o.show(&scene("breathe")).unwrap();
        assert!(!o.changed().unwrap());
        o.give_back();
        drop(o);
        let got = server.join().unwrap();
        let ids: Vec<u32> = got.iter().map(|g| g.0).collect();
        assert_eq!(ids, [50, 40, 0, 1, 1100, 1050, 1050, 1101]);
        assert_eq!(got[6].1, colors_packet(0, &[[9, 8, 7], [6, 5, 4]])[16..]);
        // Вернулся именно режим Rainbow, байт в байт.
        let m = &got[7].1;
        assert_eq!(u32::from_le_bytes(m[..4].try_into().unwrap()) as usize, m.len());
        assert_eq!(m[4], 1);
        assert!(m[8..].windows(7).any(|w| w == b"Rainbow"));
    }

    #[test]
    fn broken_openrgb_data() {
        let k = keyboard();
        assert!(board(0, &k, 4).is_some());
        for n in 0..k.len() {
            assert!(board(0, &k[..n], 4).is_none());
        }
    }
}
