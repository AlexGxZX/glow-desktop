// Glow — acoust.rs (2.2): что это за песня. По звуку считается отпечаток (Chromaprint), по отпечатку сервис AcoustID
// отвечает названием. В сеть уходит только отпечаток и длина: ни файла, ни его имени.

use base64::Engine;
use rusty_chromaprint::{Configuration, FingerprintCompressor, Fingerprinter};
use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Ключ приложения Glow на acoustid.org. Он открытый: такие ключи лежат в самих программах.
const KEY: &str = "o5Svo9fxdI";
const URL: &str = "https://api.acoustid.org/v2/lookup";

#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct Guess {
    pub score: f32,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub year: u32,
    pub track_no: u32,
}

/// Отпечаток первых двух минут и длина всей песни в секундах.
fn print(path: &str) -> Result<(String, u32), String> {
    let mut src = crate::audio::decode::open(Path::new(path))?;
    let sr = src.rate();
    let cfg = Configuration::preset_test2();
    let mut fp = Fingerprinter::new(&cfg);
    let mut started = false;
    let (mut n, want) = (0u64, sr as u64 * 120);
    while n < want {
        let Some(b) = src.next_block()? else { break };
        let ch = src.channels().max(1);
        if !started {
            fp.start(sr, 1).map_err(|e| format!("{e:?}"))?;
            started = true;
        }
        let take = ((want - n) as usize).min(b.len() / ch);
        let pcm: Vec<i16> = b
            .chunks_exact(ch)
            .take(take)
            .map(|c| {
                let v = c.iter().sum::<f32>() / ch as f32;
                (v.clamp(-1.0, 1.0) * 32767.0) as i16
            })
            .collect();
        fp.consume(&pcm);
        n += take as u64;
    }
    if n < sr as u64 * 10 {
        return Err("Песня короче десяти секунд: по ней не узнать".into());
    }
    fp.finish();
    let raw = FingerprintCompressor::from(&cfg).compress(fp.fingerprint());
    let len = src
        .total_frames()
        .map(|t| t as f64 / sr as f64)
        .or_else(|| crate::audio::track_len(path))
        .unwrap_or(n as f64 / sr as f64);
    Ok((
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(raw),
        len.round() as u32,
    ))
}

/// Ответ сервиса → до пяти разных вариантов, лучшие сверху.
fn parse(v: &Value) -> Vec<Guess> {
    let s = |v: &Value| v.as_str().unwrap_or("").trim().to_string();
    let arr = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let mut out: Vec<(f32, Guess)> = Vec::new();
    for r in arr(&v["results"]) {
        let score = r["score"].as_f64().unwrap_or(0.0) as f32;
        for rec in arr(&r["recordings"]) {
            let title = s(&rec["title"]);
            if title.is_empty() {
                continue;
            }
            let artist = arr(&rec["artists"])
                .iter()
                .map(|a| format!("{}{}", s(&a["name"]), a["joinphrase"].as_str().unwrap_or("")))
                .collect::<String>();
            // Из всех изданий берём обычный альбом, самый ранний: сборники и концерты — в последнюю очередь.
            let mut best: Option<(u32, String, u32, u32)> = None;
            for g in arr(&rec["releasegroups"]) {
                let kind = s(&g["type"]);
                let second = arr(&g["secondarytypes"]).len() as u32;
                let rank = second * 10 + match kind.as_str() {
                    "Album" => 0,
                    "EP" => 1,
                    "Single" => 2,
                    _ => 4,
                };
                let (mut year, mut no) = (0u32, 0u32);
                for rel in arr(&g["releases"]) {
                    let y = rel["date"]["year"].as_u64().unwrap_or(0) as u32;
                    if year == 0 || (y > 0 && y < year) {
                        year = y;
                        no = arr(&rel["mediums"])
                            .first()
                            .and_then(|m| arr(&m["tracks"]).first().cloned())
                            .and_then(|t| t["position"].as_u64())
                            .unwrap_or(0) as u32;
                    }
                }
                let key = (rank, if year == 0 { 9999 } else { year });
                if best
                    .as_ref()
                    .map_or(true, |b| key < (b.0, if b.2 == 0 { 9999 } else { b.2 }))
                {
                    best = Some((rank, s(&g["title"]), year, no));
                }
            }
            let known = arr(&rec["releasegroups"]).len() as f32;
            let (_, album, year, track_no) = best.unwrap_or_default();
            // У одного отпечатка бывает несколько записей: вернее та, что вышла на большем числе изданий.
            let k = score + (known.min(20.0)) * 0.004 + if artist.is_empty() { -0.2 } else { 0.0 };
            out.push((k, Guess { score, title, artist, album, year, track_no }));
        }
    }
    out.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut res: Vec<Guess> = Vec::new();
    for (_, g) in out {
        let same = |x: &Guess| {
            x.title.to_lowercase() == g.title.to_lowercase()
                && x.artist.to_lowercase() == g.artist.to_lowercase()
        };
        if !res.iter().any(same) {
            res.push(g);
        }
    }
    res.truncate(5);
    res
}

/// Не чаще трёх запросов в секунду — правило сервиса.
fn turn() {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    let mut l = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(t) = *l {
        let gap = Duration::from_millis(360);
        if t.elapsed() < gap {
            std::thread::sleep(gap - t.elapsed());
        }
    }
    *l = Some(Instant::now());
}

fn ask(fp: &str, len: u32) -> Result<Value, String> {
    let len = len.to_string();
    for again in 0..2 {
        turn();
        let r = crate::net::agent()
            .post(URL)
            .send_form(&[
                ("client", KEY),
                ("format", "json"),
                ("meta", "recordings releasegroups releases tracks compress"),
                ("duration", &len),
                ("fingerprint", fp),
            ]);
        let (code, body) = match r {
            Ok(r) => (200, r.into_json::<Value>().unwrap_or(Value::Null)),
            Err(ureq::Error::Status(c, r)) => (c, r.into_json::<Value>().unwrap_or(Value::Null)),
            Err(_) => {
                return Err("net:Нет связи с acoustid.org. Проверь интернет; если сайт не открывается и в браузере, поможет прокси в настройках".into())
            }
        };
        if body["status"] == "ok" {
            return Ok(body);
        }
        let err = body["error"]["code"].as_u64().unwrap_or(0);
        // 14 — слишком часто: ждём и пробуем ещё раз.
        if (err == 14 || code == 429 || code >= 500) && again == 0 {
            std::thread::sleep(Duration::from_secs(2));
            continue;
        }
        return Err(match (err, code) {
            (4, _) => "key:Сервис AcoustID не принял ключ Glow".into(),
            (3, _) => "Отпечаток песни не подошёл".into(),
            (_, c) if c == 403 || c == 407 => {
                "net:Доступ к acoustid.org закрыт сетью. Поможет прокси в настройках".into()
            }
            (_, c) => format!("net:AcoustID сейчас не отвечает (код {c}). Попробуй позже"),
        });
    }
    Err("net:AcoustID сейчас не отвечает. Попробуй позже".into())
}

/// Узнать песню по звуку. Ошибки сети начинаются с «net:», ключа — с «key:»: дальше пробовать нет смысла.
#[tauri::command]
pub async fn acoust_find(path: String) -> Result<Vec<Guess>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (fp, len) = print(&path)?;
        Ok(parse(&ask(&fp, len)?))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_answer() {
        let v = serde_json::json!({"status": "ok", "results": [
            {"score": 0.4, "recordings": [{"title": "Другая", "artists": [{"name": "X"}]}]},
            {"score": 0.97, "recordings": [
                {"title": "Song"},
                {"title": "Song", "artists": [{"name": "A", "joinphrase": " feat. "}, {"name": "B"}], "releasegroups": [
                    {"title": "Hits", "type": "Album", "secondarytypes": ["Compilation"], "releases": [{"date": {"year": 1990}}]},
                    {"title": "Single", "type": "Single", "releases": [{"date": {"year": 1985}}]},
                    {"title": "First", "type": "Album", "releases": [
                        {"date": {"year": 1999}, "mediums": [{"tracks": [{"position": 9}]}]},
                        {"date": {"year": 1986}, "mediums": [{"tracks": [{"position": 3}]}]}]}]}]}]});
        let g = parse(&v);
        assert_eq!(g[0], Guess { score: 0.97, title: "Song".into(), artist: "A feat. B".into(), album: "First".into(), year: 1986, track_no: 3 });
        assert_eq!(g.len(), 3);
        assert!(parse(&serde_json::json!({"results": []})).is_empty());
    }

    /// GLOW_SONG — любая песня; GLOW_FP — отпечаток от программы fpcalc для сверки (необязательно).
    #[test]
    #[ignore]
    fn real_print() {
        let p = std::env::var("GLOW_SONG").unwrap();
        let (fp, len) = print(&p).unwrap();
        println!("{len} {fp}");
        assert!(fp.starts_with("AQA") && fp.len() > 200);
        if std::env::var("GLOW_NET").is_ok() {
            println!("{:?}", ask(&fp, len).map(|v| parse(&v)));
        }
    }
}
