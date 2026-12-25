//! Съёмка клипа (2.1). Картинку и звук собирает интерфейс (WebCodecs, js/clip.js), здесь — две вещи,
//! которых он не может: отдать звук отрезка песни и записать готовый файл в «Видео\Glow».
//! Файл пишется кусками во временный и получает своё имя только целиком: сорванная съёмка следов не оставляет.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager};

use crate::audio;

pub const RATE: u32 = 48000;

struct Job {
    id: u32,
    file: File,
    tmp: PathBuf,
    dest: PathBuf,
}
static JOB: Mutex<Option<Job>> = Mutex::new(None);

/// Звук отрезка: стерео i16, 48 кГц, подряд L R. Дальше 90 секунд не отдаёт.
#[tauri::command]
pub async fn clip_pcm(path: String, start: f64, secs: f64) -> Result<tauri::ipc::Response, String> {
    if crate::yandex::is_ym(&path) || crate::video::is_video_str(&path) {
        return Err("Этот трек играет из сети".into());
    }
    tauri::async_runtime::spawn_blocking(move || pcm(&path, start.max(0.0), secs.clamp(1.0, 90.0)))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

fn pcm(path: &str, start: f64, secs: f64) -> Result<Vec<u8>, String> {
    let need = (secs * RATE as f64).round() as usize * 4;
    let mut out = Vec::with_capacity(need);
    audio::pcm_stereo(path, start, RATE, |x| {
        out.extend(x.iter().flat_map(|v| ((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()));
        out.len() < need
    })?;
    out.truncate(need);
    Ok(out)
}

/// Имя файла без запрещённых в Windows знаков.
fn clean(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c })
        .collect();
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let s: String = s.chars().take(120).collect();
    let s = s.trim_matches(|c| c == '.' || c == ' ').to_string();
    if s.is_empty() { "Glow".into() } else { s }
}

/// Свободное имя: «Песня.mp4», «Песня (2).mp4»…
fn free_name(dir: &Path, name: &str, ext: &str) -> PathBuf {
    let name = clean(name);
    (1..)
        .map(|i| dir.join(if i == 1 { format!("{name}.{ext}") } else { format!("{name} ({i}).{ext}") }))
        .find(|p| !p.exists())
        .unwrap()
}

fn open_in(dir: &Path, name: &str) -> Result<u32, String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut g = JOB.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(old) = g.take() {
        let _ = fs::remove_file(old.tmp);
    }
    let dest = free_name(dir, name, "mp4");
    let tmp = dest.with_extension("mp4.part");
    let file = File::create(&tmp).map_err(|e| e.to_string())?;
    let id = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos() ^ d.as_secs() as u32)
        .unwrap_or(1);
    *g = Some(Job { id, file, tmp, dest });
    Ok(id)
}

fn write(id: u32, data: &[u8]) -> Result<(), String> {
    let mut g = JOB.lock().unwrap_or_else(|e| e.into_inner());
    match g.as_mut() {
        Some(j) if j.id == id => j.file.write_all(data).map_err(|e| e.to_string()),
        _ => Err("Съёмка уже закрыта".into()),
    }
}

/// `keep` = false — бросить и убрать за собой.
fn close(id: u32, keep: bool) -> Result<String, String> {
    let mut g = JOB.lock().unwrap_or_else(|e| e.into_inner());
    if !g.as_ref().is_some_and(|j| j.id == id) {
        return Err("Съёмка уже закрыта".into());
    }
    let Job { mut file, tmp, dest, .. } = g.take().unwrap();
    let ok = file.flush();
    drop(file);
    if !keep {
        let _ = fs::remove_file(&tmp);
        return Ok(String::new());
    }
    ok.map_err(|e| e.to_string())?;
    fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn clip_open(app: AppHandle, name: String) -> Result<u32, String> {
    let dir = app
        .path()
        .video_dir()
        .unwrap_or_else(|_| crate::data_dir(&app))
        .join("Glow");
    open_in(&dir, &name)
}

/// Кусок файла — тело запроса как есть, номер съёмки — в заголовке `clip`.
#[tauri::command]
pub async fn clip_write(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let id = request
        .headers()
        .get("clip")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("clip?")?;
    match request.body() {
        tauri::ipc::InvokeBody::Raw(b) => write(id, b),
        // Запасной путь IPC (postMessage) присылает байты списком чисел.
        tauri::ipc::InvokeBody::Json(v) => {
            let b: Vec<u8> = serde_json::from_value(v.clone()).map_err(|e| e.to_string())?;
            write(id, &b)
        }
    }
}

#[tauri::command]
pub async fn clip_close(id: u32, keep: bool) -> Result<String, String> {
    close(id, keep)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe_and_free() {
        assert_eq!(clean("AC/DC: Back?  in \"Black\"."), "AC DC Back in Black");
        assert_eq!(clean("..."), "Glow");
        let d = std::env::temp_dir().join(format!("glow-clip-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        let id = open_in(&d, "Песня").unwrap();
        write(id, b"abc").unwrap();
        write(id, b"def").unwrap();
        assert!(write(id ^ 1, b"x").is_err());
        let p = close(id, true).unwrap();
        assert!(p.ends_with("Песня.mp4"));
        assert_eq!(fs::read(&p).unwrap(), b"abcdef");
        let id = open_in(&d, "Песня").unwrap();
        assert!(close(id, true).unwrap().ends_with("Песня (2).mp4"));
        let id = open_in(&d, "Песня").unwrap();
        close(id, false).unwrap();
        assert_eq!(fs::read_dir(&d).unwrap().count(), 2);
        let _ = fs::remove_dir_all(&d);
    }
}
