//! Анимированные обложки (1.37): выбор GIF или видео и поиск готового файла в папке альбома.

use std::path::Path;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

use crate::{desktop, ext_of};

const NAMES: &[&str] = &["cover", "folder", "animated", "motion"];
/// WebP здесь нет: cover.webp почти всегда обычная картинка. Выбрать его вручную можно.
const EXT: &[&str] = &["mp4", "webm", "gif", "m4v", "mov"];

/// Файл вроде cover.mp4 — обложка, а не клип: в медиатеку и в «Видео» он не попадает.
pub fn is_motion_cover(p: &Path) -> bool {
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    NAMES.contains(&stem.as_str()) && ext_of(p).map_or(false, |e| EXT.contains(&e.as_str()))
}

fn find(folder: &Path) -> Option<String> {
    let mut best: Option<(usize, String)> = None;
    for e in std::fs::read_dir(folder).ok()?.filter_map(|e| e.ok()) {
        let p = e.path();
        if !is_motion_cover(&p) || !p.is_file() {
            continue;
        }
        let ext = ext_of(&p).unwrap_or_default();
        let rank = EXT.iter().position(|x| *x == ext).unwrap_or(EXT.len());
        if best.as_ref().map_or(true, |b| rank < b.0) {
            best = Some((rank, p.to_string_lossy().into_owned()));
        }
    }
    best.map(|b| b.1)
}

/// Готовая анимированная обложка в папке альбома: cover.mp4, folder.gif и другие.
#[tauri::command]
pub async fn motion_cover(folder: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || find(Path::new(&folder)))
        .await
        .ok()
        .flatten()
}

/// Выбрать GIF, WebP или видео для обложки.
#[tauri::command]
pub async fn pick_motion(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .add_filter(
            desktop::l("GIF и видео", "GIF and video"),
            &["gif", "webp", "mp4", "m4v", "mov", "webm", "mkv"],
        )
        .blocking_pick_file()
        .map(|p| p.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_motion_cover_and_prefers_video() {
        let d = std::env::temp_dir().join(format!("glow-motion-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        assert_eq!(find(&d), None);
        for n in ["clip.mp4", "cover.jpg", "cover.webp"] {
            std::fs::write(d.join(n), b"x").unwrap();
        }
        assert_eq!(find(&d), None);
        std::fs::write(d.join("folder.gif"), b"x").unwrap();
        assert!(find(&d).unwrap().ends_with("folder.gif"));
        std::fs::write(d.join("Cover.MP4"), b"x").unwrap();
        assert!(find(&d).unwrap().ends_with("Cover.MP4"));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn only_exact_names_are_covers() {
        assert!(is_motion_cover(Path::new("/m/cover.webm")));
        assert!(!is_motion_cover(Path::new("/m/Cover me.webm")));
        assert!(!is_motion_cover(Path::new("/m/cover.flac")));
    }
}
