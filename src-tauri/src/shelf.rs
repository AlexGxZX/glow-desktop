//! «Отложенные» (1.18): треки, которые пока не нужны в медиатеке.
//!
//! Файлы лежат в «Музыка/Glow/Отложенные/Исполнитель/Альбом» и место на диске занимают,
//! но Glow эту папку не сканирует: их нет ни в медиатеке ПК, ни в списке для телефона.
//! Телефону ПК отдаёт отдельный список `shelf` в `/glow/v1/library`, чтобы он скрыл
//! у себя такие же файлы (по имени и размеру). Вернуть трек — одна кнопка.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

use crate::sync::{dest_for, glow_dir, unique_path};

/// Имя папки внутри «Музыка/Glow».
pub const SHELF_NAME: &str = "Отложенные";

pub fn shelf_dir(app: &AppHandle) -> PathBuf {
    glow_dir(app).join(SHELF_NAME)
}

/// Откуда трек пришёл: путь в «Отложенных» (нормализованный) → прежний путь.
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Index {
    from: HashMap<String, String>,
}

fn index_path(app: &AppHandle) -> PathBuf {
    super::data_dir(app).join("shelf.json")
}

fn load_index(app: &AppHandle) -> Index {
    fs::read(index_path(app))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_index(app: &AppHandle, ix: &Index) {
    if let Ok(b) = serde_json::to_vec(ix) {
        let _ = fs::write(index_path(app), b);
    }
}

/// Перенос файла: rename, а между дисками — копия и удаление.
fn move_file(from: &Path, to: &Path) -> Result<(), String> {
    if let Some(d) = to.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    fs::copy(from, to).map_err(|e| e.to_string())?;
    fs::remove_file(from).map_err(|e| {
        let _ = fs::remove_file(to);
        e.to_string()
    })
}

/// Текст .lrc рядом с треком переезжает вместе с ним.
fn move_with_lrc(from: &Path, to: &Path) -> Result<(), String> {
    move_file(from, to)?;
    let lrc = from.with_extension("lrc");
    if lrc.is_file() {
        let _ = move_file(&lrc, &to.with_extension("lrc"));
    }
    Ok(())
}

fn audio_files(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file() && super::is_audio(e.path()))
        .map(|e| e.into_path())
        .collect();
    v.sort();
    v
}

/// Список отложенного с тегами (для экрана синхронизации).
#[tauri::command]
pub async fn shelf_list(app: AppHandle) -> Result<Vec<super::Track>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let covers = super::cover_dir(&app);
        audio_files(&shelf_dir(&app))
            .into_iter()
            .map(|p| {
                let ps = p.to_string_lossy().to_string();
                let m = fs::metadata(&p).ok();
                let size = m.as_ref().map(|m| m.len()).unwrap_or(0);
                let mtime = m
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                super::read_track(&p, &ps, mtime, size, mtime, &covers)
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct PutItem {
    path: String,
    artist: String,
    album: String,
}

/// Отложить треки медиатеки. Возвращает, сколько перенесено.
#[tauri::command]
pub async fn shelf_put(app: AppHandle, items: Vec<PutItem>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = shelf_dir(&app);
        let mut ix = load_index(&app);
        let mut n = 0;
        let mut last_err = String::new();
        for it in items {
            let from = PathBuf::from(&it.path);
            if super::norm(&it.path)
                .starts_with(&format!("{}/", super::norm(&root.to_string_lossy())))
            {
                continue; // уже там
            }
            let name = from
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            let to = unique_path(&dest_for(&root, &it.artist, &it.album, &name));
            match move_with_lrc(&from, &to) {
                Ok(()) => {
                    ix.from
                        .insert(super::norm(&to.to_string_lossy()), it.path.clone());
                    n += 1;
                }
                Err(e) => last_err = e,
            }
        }
        save_index(&app, &ix);
        if n == 0 && !last_err.is_empty() {
            Err(last_err)
        } else {
            Ok(n)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Вернуть отложенные треки на прежнее место (или в «Музыка/Glow/Исполнитель/Альбом»).
#[tauri::command]
pub async fn shelf_back(app: AppHandle, paths: Vec<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let glow = glow_dir(&app);
        let covers = super::cover_dir(&app);
        let mut ix = load_index(&app);
        let mut n = 0;
        let mut last_err = String::new();
        for p in paths {
            let from = PathBuf::from(&p);
            let key = super::norm(&p);
            let to = match ix.from.get(&key) {
                Some(orig) => PathBuf::from(orig),
                None => {
                    let t = super::read_track(&from, &p, 0, 0, 0, &covers);
                    let name = from
                        .file_name()
                        .map(|s| s.to_string_lossy().into_owned())
                        .unwrap_or_default();
                    dest_for(&glow, &t.artist, &t.album, &name)
                }
            };
            match move_with_lrc(&from, &unique_path(&to)) {
                Ok(()) => {
                    ix.from.remove(&key);
                    n += 1;
                }
                Err(e) => last_err = e,
            }
        }
        save_index(&app, &ix);
        if n == 0 && !last_err.is_empty() {
            Err(last_err)
        } else {
            Ok(n)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Открыть папку «Отложенные» в проводнике.
#[tauri::command]
pub fn shelf_open(app: AppHandle) -> String {
    let d = shelf_dir(&app);
    let _ = fs::create_dir_all(&d);
    let s = d.to_string_lossy().into_owned();
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer").arg(&s).spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(&s).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = std::process::Command::new("xdg-open").arg(&s).spawn();
    }
    s
}

/// Краткий список для телефона: по имени и размеру он скрывает такие же файлы у себя.
pub fn shelf_for_phone(app: &AppHandle) -> Value {
    let list: Vec<Value> = audio_files(&shelf_dir(app))
        .into_iter()
        .map(|p| {
            let name = p
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            let size = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
            json!({ "name": name, "size": size })
        })
        .collect();
    Value::Array(list)
}
