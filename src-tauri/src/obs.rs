//! Виджет для OBS (2.4): прозрачная страница «сейчас играет» для источника «Браузер».
//! Отдельный маленький сервер только на 127.0.0.1: из домашней сети его не видно, путей к файлам он не отдаёт.
//! Работает, пока виджет включён в настройках.

use std::io::{self, BufReader, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::pulse::Pulse;
use crate::sync::{err_json, read_head, send_head, send_json, Req};

const PORT: u16 = 47640;
const MAX_CONN: usize = 24;
static RUN: AtomicU64 = AtomicU64::new(0);
static CONNS: AtomicUsize = AtomicUsize::new(0);
static AT: Mutex<u16> = Mutex::new(0);

const HEAD: &str = "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\n";

fn page(path: &str) -> Option<(&'static str, &'static [u8])> {
    Some(match path {
        "/" => ("text/html; charset=utf-8", include_bytes!("../obs/index.html")),
        "/obs.js" => ("text/javascript; charset=utf-8", include_bytes!("../obs/obs.js")),
        "/obs.css" => ("text/css; charset=utf-8", include_bytes!("../obs/obs.css")),
        _ => return None,
    })
}

/// Свой ли это запрос: адрес именно локальный (защита от подмены DNS) и страница не чужая.
fn ours(req: &Req) -> bool {
    let host = req.headers.get("host").map_or("", |h| h.rsplit_once(':').map_or(h.as_str(), |x| x.0));
    let site = req.headers.get("sec-fetch-site").map_or("none", String::as_str);
    req.ip.is_loopback() && ["127.0.0.1", "localhost"].contains(&host) && ["none", "same-origin"].contains(&site)
}

/// Что видит страница: без путей и без текста, если его не просили.
fn public(mut v: Value) -> Value {
    if let Some(o) = v.as_object_mut() {
        let cover = o.remove("cover").and_then(|c| c.as_str().map(|c| !c.is_empty())).unwrap_or(false);
        o.insert("cover".into(), json!(cover));
        for k in ["path", "facts", "map", "wall", "saver"] {
            o.remove(k);
        }
        if o["obs"]["lyric"] != true {
            o.remove("lines");
        }
    }
    v
}

fn levels(out: &mut TcpStream, run: u64) -> io::Result<()> {
    write!(out, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n{HEAD}\r\n")?;
    let mut p = Pulse::new();
    let (mut last, mut quiet) = (Instant::now(), 0);
    while RUN.load(Ordering::SeqCst) == run {
        let dt = last.elapsed().as_secs_f32();
        last = Instant::now();
        let b = p.step(crate::audio::tap(), dt);
        quiet = if b.play < 0.01 { quiet + 1 } else { 0 };
        // В тишине хватает одного сообщения в секунду, чтобы связь не считалась потерянной.
        if quiet < 20 || quiet % 25 == 0 {
            let v: Vec<u8> = b.bands.iter().map(|x| (x * 99.0) as u8).collect();
            write!(out, "data:{}\n\n", json!([v, (b.hit * 99.0) as u8, (b.bass * 99.0) as u8]))?;
            out.flush()?;
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    Ok(())
}

fn handle(app: &AppHandle, s: TcpStream, run: u64) -> io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(10)))?;
    s.set_write_timeout(Some(Duration::from_secs(10)))?;
    let _ = s.set_nodelay(true);
    let ip = s.peer_addr()?.ip();
    let mut out = s.try_clone()?;
    let req = read_head(&mut BufReader::new(s), ip)?;
    if !ours(&req) || req.method != "GET" {
        return err_json(&mut out, 403, "local only");
    }
    if let Some((mime, body)) = page(&req.path) {
        send_head(&mut out, 200, mime, body.len() as u64, HEAD)?;
        out.write_all(body)?;
        return out.flush();
    }
    match req.path.as_str() {
        "/now" => {
            let since = req.query.get("since").and_then(|v| v.parse().ok()).unwrap_or(0);
            let v = crate::outside::wait(since, Duration::from_secs(20), &|| RUN.load(Ordering::SeqCst) == run);
            send_json(&mut out, 200, &public(v))
        }
        "/cover" => match crate::outside::cover().and_then(|c| crate::thumbs::small(app, &c, 512)) {
            Some((body, mime)) => {
                send_head(&mut out, 200, mime, body.len() as u64, HEAD)?;
                out.write_all(&body)?;
                out.flush()
            }
            None => err_json(&mut out, 404, "no cover"),
        },
        "/levels" => levels(&mut out, run),
        _ => err_json(&mut out, 404, "unknown"),
    }
}

/// Включить или выключить виджет. → адрес страницы или пустая строка.
#[tauri::command]
pub async fn obs_set(app: AppHandle, on: bool) -> Result<String, String> {
    let mut at = AT.lock().unwrap_or_else(|e| e.into_inner());
    if on && *at == 0 {
        // Порт занят другой программой — берём соседний, но всегда начинаем с одного и того же: адрес уже вписан в OBS.
        let l = (PORT..PORT + 8)
            .find_map(|p| TcpListener::bind((Ipv4Addr::LOCALHOST, p)).ok())
            .ok_or("не удалось запустить виджет: порты 47640–47647 заняты")?;
        *at = l.local_addr().map_err(|e| e.to_string())?.port();
        let run = RUN.fetch_add(1, Ordering::SeqCst) + 1;
        std::thread::spawn(move || {
            for s in l.incoming() {
                if RUN.load(Ordering::SeqCst) != run {
                    break;
                }
                let Ok(s) = s else { continue };
                if CONNS.fetch_add(1, Ordering::SeqCst) >= MAX_CONN {
                    CONNS.fetch_sub(1, Ordering::SeqCst);
                    continue;
                }
                let app = app.clone();
                std::thread::spawn(move || {
                    let _ = handle(&app, s, run);
                    CONNS.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
    } else if !on && *at != 0 {
        RUN.fetch_add(1, Ordering::SeqCst);
        crate::outside::wake();
        let _ = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, *at).into(), Duration::from_millis(300));
        *at = 0;
    }
    Ok(if *at == 0 { String::new() } else { format!("http://127.0.0.1:{}/", *at) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn req(host: &str, site: Option<&str>, ip: [u8; 4]) -> Req {
        let mut headers = HashMap::from([("host".to_string(), host.to_string())]);
        if let Some(s) = site {
            headers.insert("sec-fetch-site".into(), s.into());
        }
        Req { method: "GET".into(), path: "/".into(), query: HashMap::new(), headers, ip: ip.into() }
    }

    #[test]
    fn only_this_computer() {
        assert!(ours(&req("127.0.0.1:47640", None, [127, 0, 0, 1])));
        assert!(ours(&req("localhost:47640", Some("same-origin"), [127, 0, 0, 1])));
        assert!(!ours(&req("evil.example:47640", None, [127, 0, 0, 1])));
        assert!(!ours(&req("127.0.0.1:47640", Some("cross-site"), [127, 0, 0, 1])));
        assert!(!ours(&req("127.0.0.1:47640", None, [192, 168, 1, 4])));
    }

    #[test]
    fn no_paths_outside() {
        let v = public(json!({ "path": "C:/m/a.mp3", "cover": "C:/c.jpg", "title": "a", "lines": [1], "facts": {}, "obs": {} }));
        assert_eq!(v, json!({ "cover": true, "title": "a", "obs": {} }));
        let v = public(json!({ "cover": "", "lines": [1], "obs": { "lyric": true } }));
        assert_eq!((&v["cover"], &v["lines"]), (&json!(false), &json!([1])));
    }
}
