//! Glow для ПК — Rust-часть.
//!
//! Что здесь:
//! - сканирование папок с музыкой и чтение тегов, обложек, ReplayGain (lofty);
//! - кэш медиатеки, чтобы повторное сканирование не перечитывало неизменённые файлы;
//! - протокол `stream://` — отдаёт аудио и обложки в интерфейс с поддержкой перемотки
//!   (Range-запросы) и CORS, чтобы звук можно было пропускать через эквалайзер Web Audio;
//! - тексты песен (.lrc рядом с треком или встроенные в теги), в т.ч. в кодировке Windows-1251;
//! - выбор папок и файлов, «показать в папке», управление окном и мини-плеер.

use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use lofty::config::{ParseOptions, ParsingMode, WriteOptions};
use lofty::picture::{Picture, PictureType};
use lofty::prelude::*;
use lofty::tag::{ItemKey, Tag};
use tauri::http::{Request, Response};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

mod acoust;
mod asr;
mod audio;
mod cast;
mod clip;
mod cue;
mod desktop;
mod ear;
mod game;
mod genius;
mod lights;
mod lyrdb;
mod memory;
mod revive;
mod mend;
mod motion;
mod mpv;
mod mxm;
mod net;
mod obs;
mod outside;
mod pad;
mod proxy;
mod pulse;
mod shelf;
mod store;
mod sync;
mod thumbs;
mod tidy;
mod tts;
mod video;
mod book;
mod voice;
mod weather;
mod web;
mod world3d;
mod yandex;

const AUDIO_EXT: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "oga", "opus", "m4a", "m4b", "aac", "webm",
    // С 1.21 их читает звуковое ядро на Rust.
    "aiff", "aif", "aifc", "caf", "ape", "wma", "dsf", "dff",
];
/// Файлы, с которыми запустили Glow (двойной щелчок в Проводнике, 1.25.2).
/// Окно забирает их после загрузки медиатеки командой `open_files_take`.
static OPEN_FILES: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Из аргументов запуска — только существующие музыкальные файлы и плейлисты .m3u.
fn file_args(args: Vec<String>, cwd: &str) -> Vec<String> {
    args.into_iter()
        .filter(|a| !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(&a);
            if p.is_relative() && !cwd.is_empty() {
                Path::new(cwd).join(p).to_string_lossy().into_owned()
            } else {
                a
            }
        })
        .filter(|a| {
            let p = Path::new(a);
            p.is_file()
                && (is_audio(p)
                    || video::is_video(p)
                    || matches!(ext_of(p).as_deref(), Some("m3u") | Some("m3u8")))
        })
        .collect()
}

#[tauri::command]
fn open_files_take() -> Vec<String> {
    OPEN_FILES
        .lock()
        .map(|mut v| std::mem::take(&mut *v))
        .unwrap_or_default()
}

const COVER_NAMES: &[&str] = &["cover", "folder", "front", "album", "albumart"];
const COVER_EXT: &[&str] = &["jpg", "jpeg", "png", "webp"];
/// Сколько байт отдаём за один Range-запрос. Плеер сам дозапрашивает следующие куски.
const CHUNK: u64 = 2 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Track {
    path: String,
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    genre: String,
    track_no: u32,
    disc_no: u32,
    year: String,
    /// Длительность в секундах.
    duration: f64,
    /// Путь к файлу обложки (извлечённой в кэш или лежащей в папке альбома).
    cover: Option<String>,
    /// Когда трек впервые попал в медиатеку (unix, секунды).
    added: u64,
    mtime: u64,
    size: u64,
    format: String,
    sample_rate: u32,
    bit_depth: u32,
    channels: u32,
    /// kbps
    bitrate: u32,
    rg_track: String,
    rg_album: String,
    folder: String,
    has_lyrics: bool,
    /// Теги удалось прочитать. До 1.16.3 файлы с битой датой читались без тегов —
    /// такие записи в кэше без этого флага перечитываются один раз.
    tags_read: bool,
    /// Трек из CUE (1.22): путь вида `<файл .cue>|<номер>`, теги правятся в самом .cue.
    cue: bool,
}

// ---------- Пути и утилиты ----------

/// Папка с данными Glow: %APPDATA%\Glow на Windows.
/// Специально не папка с именем приложения (com.glow.desktop): её установщик
/// может удалить при обновлении или переустановке, а эту он не трогает.
fn data_dir(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .config_dir()
        .map(|d| d.join("Glow"))
        .or_else(|_| app.path().app_data_dir())
        .unwrap_or_else(|_| PathBuf::from("."));
    let _ = fs::create_dir_all(&dir);
    // Однократный перенос кэша медиатеки из старой папки.
    let lib = dir.join("library.json");
    if !lib.exists() {
        if let Ok(old) = app.path().app_data_dir() {
            let _ = fs::copy(old.join("library.json"), &lib);
        }
    }
    dir
}

// ---------- Хранилище настроек в файлах ----------

/// Что хранится: настройки, избранное/оценки/плейлисты/история, очередь, свои стили, черновик стиля.
const STORE_KEYS: &[&str] = &[
    "settings",
    "meta",
    "resume",
    "customStyles",
    "styleDraft",
    "styleAssets",
    "hearing",
];
static STORE_LOCK: Mutex<()> = Mutex::new(());

fn store_path(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    if !STORE_KEYS.contains(&key) {
        return Err(format!("Неизвестный ключ: {key}"));
    }
    Ok(data_dir(app).join(format!("{key}.json")))
}

fn read_store_file(path: &Path) -> Option<String> {
    let s = fs::read_to_string(path).ok()?;
    // Битый (недописанный) файл не считаем настройками.
    serde_json::from_str::<serde_json::Value>(&s).ok()?;
    Some(s)
}

/// При смене версии сохраняем копию всех данных в backups/<старая версия>, храним 5 последних.
fn backup_on_version_change(app: &AppHandle) {
    let dir = data_dir(app);
    let ver = app.package_info().version.to_string();
    let vfile = dir.join("version.txt");
    let prev = fs::read_to_string(&vfile)
        .unwrap_or_default()
        .trim()
        .to_string();
    if prev == ver {
        return;
    }
    if !prev.is_empty() {
        let bdir = dir.join("backups").join(format!("{}-{}", prev, now_secs()));
        if fs::create_dir_all(&bdir).is_ok() {
            for k in STORE_KEYS {
                let _ = fs::copy(
                    dir.join(format!("{k}.json")),
                    bdir.join(format!("{k}.json")),
                );
            }
            let _ = fs::copy(dir.join("meta.log"), bdir.join("meta.log"));
        }
        if let Ok(rd) = fs::read_dir(dir.join("backups")) {
            let mut all: Vec<PathBuf> = rd
                .filter_map(|e| e.ok())
                .map(|e| e.path())
                .filter(|p| p.is_dir())
                .collect();
            all.sort_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).ok());
            while all.len() > 5 {
                let _ = fs::remove_dir_all(all.remove(0));
            }
        }
    }
    let _ = fs::write(&vfile, &ver);
}

/// Все сохранённые данные: ключ → JSON-текст. Если основной файл повреждён, берём .bak.
/// Ключ `_journal` есть, когда правки данных можно писать журналом (store.rs): копия «до переноса» на месте.
#[tauri::command]
async fn store_read_all(app: AppHandle) -> Result<HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        backup_on_version_change(&app);
        let dir = data_dir(&app);
        let mut out = HashMap::new();
        if store::keep_before(&dir, STORE_KEYS) {
            out.insert("_journal".to_string(), "1".to_string());
        }
        for k in STORE_KEYS {
            let v = if *k == "meta" {
                store::read(&dir)
            } else {
                let p = dir.join(format!("{k}.json"));
                read_store_file(&p).or_else(|| read_store_file(&p.with_extension("json.bak")))
            };
            if let Some(v) = v {
                out.insert(k.to_string(), v);
            }
        }
        // Копия за день — следом, чтобы не задерживать запуск.
        if let Some(m) = out.get("meta").cloned() {
            std::thread::spawn(move || {
                let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
                if let Err(e) = store::keep_daily(&dir, &m, now_secs() / 86400) {
                    eprintln!("meta: копия за день: {e}");
                }
            });
        }
        out
    })
    .await
    .map_err(|e| e.to_string())
}

/// Работа с файлами данных в фоне: окно не ждёт диск, записи идут по одной.
async fn store_job<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&Path) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        f(&data_dir(&app))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Записать данные атомарно: во временный файл, прошлую версию — в .bak, потом подмена.
#[tauri::command]
async fn store_write(app: AppHandle, key: String, content: String) -> Result<(), String> {
    let path = store_path(&app, &key)?;
    store_job(app, move |dir| {
        if key == "meta" {
            return store::write_whole(dir, &content).map_err(|e| e.to_string());
        }
        if path.exists() {
            let _ = fs::copy(&path, path.with_extension("json.bak"));
        }
        store::write_atomic(&path, content.as_bytes()).map_err(|e| e.to_string())
    })
    .await
}

/// Дописать правку данных в журнал (2.2.1).
#[tauri::command]
async fn store_patch(app: AppHandle, patch: String) -> Result<(), String> {
    store_job(app, move |dir| store::append(dir, &patch).map_err(|e| e.to_string())).await
}

/// Что на самом деле лежит на диске: для сверки с интерфейсом.
#[tauri::command]
async fn store_digest(app: AppHandle) -> Result<Option<HashMap<String, [f64; 2]>>, String> {
    store_job(app, |dir| Ok(store::digest(dir))).await
}

/// Перед выходом: журнал — в снимок, чтобы и прежние версии Glow видели всё.
pub(crate) fn store_close(app: &AppHandle) {
    revive::leaving();
    let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Err(e) = store::compact(&data_dir(app)) {
        eprintln!("meta: {e}");
    }
}

#[tauri::command]
async fn store_delete(app: AppHandle, key: String) -> Result<(), String> {
    let path = store_path(&app, &key)?;
    store_job(app, move |dir| {
        if key == "meta" {
            store::delete(dir);
        }
        let _ = fs::remove_file(&path);
        let _ = fs::remove_file(path.with_extension("json.bak"));
        Ok(())
    })
    .await
}

/// Ручная резервная копия: все данные одним файлом .glowbackup.
#[tauri::command]
async fn backup_save(app: AppHandle) -> Result<bool, String> {
    store_job(app.clone(), |dir| store::compact(dir).map_err(|e| e.to_string())).await?;
    let mut map = serde_json::Map::new();
    for k in STORE_KEYS {
        if let Some(v) = store_path(&app, k).ok().and_then(|p| read_store_file(&p)) {
            map.insert(k.to_string(), serde_json::Value::String(v));
        }
    }
    let doc = serde_json::json!({ "format": "glowbackup", "version": app.package_info().version.to_string(), "data": map });
    let picked = app
        .dialog()
        .file()
        .add_filter(
            desktop::l("Резервная копия Glow", "Glow backup"),
            &["glowbackup"],
        )
        .set_file_name(format!("Glow-{}.glowbackup", now_secs()))
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(false) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    fs::write(
        &path,
        serde_json::to_vec_pretty(&doc).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    Ok(true)
}

/// Восстановить из .glowbackup. Возвращает false, если пользователь отменил.
#[tauri::command]
async fn backup_restore(app: AppHandle, auto: Option<bool>) -> Result<bool, String> {
    let mut dialog = app.dialog().file();
    // «Копии Glow» (2.2.1): сразу папка с копиями, которые Glow делает сам.
    let copies = data_dir(&app).join("copies");
    if auto == Some(true) && copies.is_dir() {
        dialog = dialog.set_directory(copies);
    }
    let picked = dialog
        .add_filter(
            desktop::l("Резервная копия Glow", "Glow backup"),
            &["glowbackup", "json"],
        )
        .blocking_pick_file();
    let Some(fp) = picked else { return Ok(false) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let doc: serde_json::Value =
        serde_json::from_str(&text).map_err(|_| "Это не резервная копия Glow".to_string())?;
    let data = doc
        .get("data")
        .and_then(|d| d.as_object())
        .ok_or("Это не резервная копия Glow")?;
    for k in STORE_KEYS {
        if let Some(v) = data.get(*k).and_then(|v| v.as_str()) {
            if serde_json::from_str::<serde_json::Value>(v).is_ok() {
                let p = store_path(&app, k)?;
                if *k == "meta" {
                    let v = v.to_string();
                    store_job(app.clone(), move |dir| store::write_whole(dir, &v).map_err(|e| e.to_string())).await?;
                    continue;
                }
                if p.exists() {
                    let _ = fs::copy(&p, p.with_extension("json.bak"));
                }
                fs::write(&p, v).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(true)
}

fn cover_dir(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| data_dir(app))
        .join("covers");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn ext_of(p: &Path) -> Option<String> {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
}

fn is_audio(p: &Path) -> bool {
    ext_of(p).map_or(false, |e| AUDIO_EXT.contains(&e.as_str()))
}

/// Нормализованный путь для сравнения: нижний регистр, прямые слеши, без слеша в конце.
fn norm(s: &str) -> String {
    s.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

fn is_excluded(p: &Path, excl: &[String]) -> bool {
    if excl.is_empty() {
        return false;
    }
    let n = norm(&p.to_string_lossy());
    excl.iter()
        .any(|e| !e.is_empty() && (n == *e || n.starts_with(&format!("{}/", e))))
}

fn hash_bytes(b: &[u8]) -> String {
    let mut h = DefaultHasher::new();
    b.hash(&mut h);
    format!("{:016x}", h.finish())
}

// ---------- Кэш медиатеки ----------

fn load_cache(app: &AppHandle) -> Vec<Track> {
    fs::read(data_dir(app).join("library.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_cache(app: &AppHandle, tracks: &[Track]) {
    if let Ok(json) = serde_json::to_vec(tracks) {
        let dir = data_dir(app);
        let tmp = dir.join("library.json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, dir.join("library.json"));
        }
    }
}

// ---------- Чтение тегов ----------

/// Читать теги снисходительно: битый фрейм (например, год из двух цифр) пропускается,
/// а не мешает открыть файл. При записи такой фрейм просто исчезает.
fn read_tagged(p: &Path) -> lofty::error::Result<lofty::file::TaggedFile> {
    let opts = || ParseOptions::new().parsing_mode(ParsingMode::Relaxed);
    let first = lofty::probe::Probe::open(p)?.options(opts()).read();
    if first.as_ref().is_ok_and(|t| !t.tags().is_empty()) {
        return first;
    }
    // Не открылся или вышел безымянным: возможно, между тегом и звуком мусор (2.2).
    match mend::mended_file(p) {
        Some(b) => lofty::probe::Probe::with_file_type(
            std::io::Cursor::new(b),
            lofty::file::FileType::Mpeg,
        )
        .options(opts())
        .read()
        .or(first),
        None => first,
    }
}

/// Записать теги. Lofty не узнаёт MP3 с мусором перед звуком: тогда сначала убираем мусор, потом пишем (2.2).
fn save_tag(tag: &Tag, p: &Path) -> Result<(), String> {
    let err = match tag.save_to_path(p, WriteOptions::default()) {
        Ok(()) => return Ok(()),
        Err(e) => e,
    };
    if matches!(err.kind(), lofty::error::ErrorKind::UnknownFormat) {
        if let Some(b) = mend::mended_file(p) {
            return mend::replace_with(p, &b, |tmp| {
                tag.save_to_path(tmp, WriteOptions::default())
                    .map_err(|e| e.to_string())
            })
            .map_err(|e| format!("Не удалось записать теги: {e}"));
        }
    }
    Err(match mend::real_kind(p) {
        Some(k) if ext_of(p).as_deref() == Some("mp3") => {
            format!("Это {k}, а не MP3: у файла чужое расширение")
        }
        _ => format!("Не удалось записать теги: {err}"),
    })
}

fn write_cover(covers: &Path, key: &str, data: &[u8]) -> Option<String> {
    if data.len() < 64 {
        return None;
    }
    let ext = if data.starts_with(&[0x89, b'P', b'N', b'G']) {
        "png"
    } else if data.starts_with(b"RIFF") {
        "webp"
    } else {
        "jpg"
    };
    let file = covers.join(format!("{}.{}", key, ext));
    if !file.exists() && fs::write(&file, data).is_err() {
        return None;
    }
    Some(file.to_string_lossy().to_string())
}

fn folder_cover(folder: &Path) -> Option<String> {
    for name in COVER_NAMES {
        for ext in COVER_EXT {
            for n in [name.to_string(), name[..1].to_uppercase() + &name[1..]] {
                let f = folder.join(format!("{}.{}", n, ext));
                if f.exists() {
                    return Some(f.to_string_lossy().to_string());
                }
            }
        }
    }
    None
}

fn clean(v: Option<std::borrow::Cow<'_, str>>) -> String {
    v.map(|s| s.trim().to_string()).unwrap_or_default()
}

fn read_track(p: &Path, ps: &str, mtime: u64, size: u64, added: u64, covers: &Path) -> Track {
    let folder_path = p.parent().map(Path::to_path_buf).unwrap_or_default();
    let folder = folder_path.to_string_lossy().to_string();
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let mut t = Track {
        path: ps.to_string(),
        title: stem,
        folder: folder.clone(),
        mtime,
        size,
        added,
        format: ext_of(p).unwrap_or_default().to_uppercase(),
        ..Default::default()
    };

    if let Ok(tagged) = read_tagged(p) {
        t.tags_read = true;
        let props = tagged.properties();
        t.duration = props.duration().as_secs_f64();
        t.sample_rate = props.sample_rate().unwrap_or(0);
        t.bit_depth = props.bit_depth().unwrap_or(0) as u32;
        t.channels = props.channels().unwrap_or(0) as u32;
        t.bitrate = props
            .audio_bitrate()
            .or_else(|| props.overall_bitrate())
            .unwrap_or(0);

        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            let title = clean(tag.title());
            if !title.is_empty() {
                t.title = title;
            }
            t.artist = clean(tag.artist());
            t.album = clean(tag.album());
            t.genre = clean(tag.genre());
            t.track_no = tag.track().unwrap_or(0);
            t.disc_no = tag.disk().unwrap_or(0);
            t.album_artist = tag
                .get_string(&ItemKey::AlbumArtist)
                .unwrap_or("")
                .trim()
                .to_string();
            t.year = tag
                .get_string(&ItemKey::Year)
                .or_else(|| tag.get_string(&ItemKey::RecordingDate))
                .unwrap_or("")
                .trim()
                .chars()
                .take(4)
                .collect();
            t.rg_track = tag
                .get_string(&ItemKey::ReplayGainTrackGain)
                .unwrap_or("")
                .to_string();
            t.rg_album = tag
                .get_string(&ItemKey::ReplayGainAlbumGain)
                .unwrap_or("")
                .to_string();
            t.has_lyrics = tag
                .get_string(&ItemKey::Lyrics)
                .map_or(false, |s| !s.trim().is_empty());

            if let Some(pic) = tag
                .pictures()
                .iter()
                .find(|p| p.pic_type() == PictureType::CoverFront)
                .or_else(|| tag.pictures().first())
            {
                // Имя файла — хэш самой картинки: одинаковые обложки альбома хранятся один раз,
                // а изменённая обложка сразу получает новый файл.
                t.cover = write_cover(covers, &hash_bytes(pic.data()), pic.data());
            }
        }
    }

    // DSD, WMA и другие файлы, которые не описали теги: длительность и параметры — от ядра.
    if t.duration <= 0.0 {
        if let Some(i) = audio::probe(p) {
            t.duration = i.duration();
            t.sample_rate = i.rate();
            t.bit_depth = i.bits();
            t.channels = i.channels() as u32;
            if t.size > 0 && t.duration > 0.0 && t.bitrate == 0 {
                t.bitrate = (t.size as f64 * 8.0 / t.duration / 1000.0) as u32;
            }
        }
    }
    if t.cover.is_none() {
        t.cover = folder_cover(&folder_path);
    }
    if !t.has_lyrics {
        t.has_lyrics = p.with_extension("lrc").exists();
    }
    t
}

fn scan_blocking(app: &AppHandle, folders: Vec<String>, excluded: Vec<String>) -> Vec<Track> {
    let cache: HashMap<String, Track> = load_cache(app)
        .into_iter()
        .map(|t| (t.path.clone(), t))
        .collect();
    let first_scan = cache.is_empty();
    let mut excl: Vec<String> = excluded.iter().map(|e| norm(e)).collect();
    // «Отложенные» (1.18) не попадают в медиатеку никогда.
    excl.push(norm(&shelf::shelf_dir(app).to_string_lossy()));

    let mut files: Vec<PathBuf> = Vec::new();
    let mut cues: Vec<PathBuf> = Vec::new();
    for f in &folders {
        let walker = walkdir::WalkDir::new(f)
            .follow_links(true)
            .into_iter()
            .filter_entry(|e| !is_excluded(e.path(), &excl));
        for entry in walker.filter_map(|e| e.ok()) {
            if entry.file_type().is_file() {
                if is_audio(entry.path()) && !motion::is_motion_cover(entry.path()) {
                    files.push(entry.into_path());
                } else if ext_of(entry.path()).as_deref() == Some("cue") {
                    cues.push(entry.into_path());
                }
            }
        }
    }
    files.sort();
    files.dedup();
    cues.sort();
    cues.dedup();

    // CUE: большой файл альбома заменяется треками из CUE.
    let covers = cover_dir(app);
    let now = now_secs();
    let mut out = Vec::with_capacity(files.len());
    let mut covered: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();
    for c in &cues {
        let (tracks, used) = cue_tracks(
            c,
            &cache,
            &covers,
            if first_scan { None } else { Some(now) },
        );
        if !tracks.is_empty() {
            covered.extend(used);
            out.extend(tracks);
        }
    }
    files.retain(|f| !covered.contains(f));

    let total = files.len();
    let _ = app.emit("scan-progress", (0usize, total));

    for (i, p) in files.iter().enumerate() {
        let ps = p.to_string_lossy().to_string();
        let meta = fs::metadata(p).ok();
        let mtime = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let size = meta.map(|m| m.len()).unwrap_or(0);

        let cached = cache.get(&ps);
        let fresh = cached.map_or(false, |t| {
            t.mtime == mtime
                && t.size == size
                && t.cover.as_ref().map_or(true, |c| Path::new(c).exists())
                && (t.tags_read || !(t.artist.is_empty() && t.album.is_empty()))
        });
        if fresh {
            out.push(cached.unwrap().clone());
        } else {
            // При первом сканировании «дата добавления» = дата файла, потом — момент появления.
            let added =
                cached
                    .map(|t| t.added)
                    .unwrap_or(if first_scan { mtime.min(now) } else { now });
            out.push(read_track(p, &ps, mtime, size, added, &covers));
        }
        if i % 25 == 0 || i + 1 == total {
            let _ = app.emit("scan-progress", (i + 1, total));
        }
    }

    save_cache(app, &out);
    out
}

fn file_meta(p: &Path) -> (u64, u64) {
    let meta = fs::metadata(p).ok();
    let mtime = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    (mtime, meta.map(|m| m.len()).unwrap_or(0))
}

/// Треки из одного .cue и файлы, которые они заменяют. Файл, на который в CUE один трек,
/// остаётся обычным треком. `now` — время добавления новых треков (None — дата файла).
fn cue_tracks(
    cue_path: &Path,
    cache: &HashMap<String, Track>,
    covers: &Path,
    now: Option<u64>,
) -> (Vec<Track>, Vec<PathBuf>) {
    let Some(sheet) = cue::load(cue_path) else {
        return (Vec::new(), Vec::new());
    };
    let cs = cue_path.to_string_lossy().to_string();
    let (cue_mtime, _) = file_meta(cue_path);
    let mut out = Vec::new();
    let mut used = Vec::new();
    let mut groups: Vec<&str> = sheet.tracks.iter().map(|t| t.file.as_str()).collect();
    groups.dedup();
    for g in groups {
        let list: Vec<&cue::CueTrack> = sheet.tracks.iter().filter(|t| t.file == g).collect();
        if list.len() < 2 {
            continue;
        }
        // 1.27: концерт из видео по главам — CUE ссылается на MKV/MP4, звук играет ядро.
        let Some(audio) = cue::find_audio(cue_path, g, |p| is_audio(p) || video::is_video(p))
        else {
            continue;
        };
        // Opus и WebM ядро не читает, а кусок файла играет только ядро.
        if matches!(ext_of(&audio).as_deref(), Some("opus" | "webm")) {
            continue;
        }
        let (amtime, size) = file_meta(&audio);
        let mtime = amtime.max(cue_mtime);
        let paths: Vec<String> = list.iter().map(|t| cue::track_path(&cs, t.no)).collect();
        let fresh = paths.iter().all(|p| {
            cache.get(p).map_or(false, |t| {
                t.mtime == mtime
                    && t.size == size
                    && t.cover.as_ref().map_or(true, |c| Path::new(c).exists())
            })
        });
        if fresh {
            out.extend(paths.iter().map(|p| cache[p].clone()));
            used.push(audio);
            continue;
        }
        let aps = audio.to_string_lossy().to_string();
        let mut base = read_track(&audio, &aps, amtime, size, 0, covers);
        if base.duration <= 0.0 {
            if let Some(i) = audio::probe(&audio) {
                base.duration = i.duration();
            }
        }
        for (t, p) in list.iter().zip(paths) {
            let start = t.start as f64 / 75.0;
            let end = t.end.map(|e| e as f64 / 75.0).unwrap_or(base.duration);
            let mut x = base.clone();
            x.path = p.clone();
            x.cue = true;
            x.tags_read = true;
            x.has_lyrics = false;
            x.mtime = mtime;
            x.added = cache
                .get(&p)
                .map(|c| c.added)
                .unwrap_or(now.unwrap_or(mtime));
            x.title = if t.title.is_empty() {
                format!("Трек {:02}", t.no)
            } else {
                t.title.clone()
            };
            if !t.performer.is_empty() {
                x.artist = t.performer.clone();
            } else if !sheet.performer.is_empty() {
                x.artist = sheet.performer.clone();
            }
            if !sheet.performer.is_empty() {
                x.album_artist = sheet.performer.clone();
            }
            if !sheet.title.is_empty() {
                x.album = sheet.title.clone();
            }
            if !sheet.genre.is_empty() {
                x.genre = sheet.genre.clone();
            }
            if !sheet.date.is_empty() {
                x.year = sheet.date.clone();
            }
            if sheet.disc > 0 {
                x.disc_no = sheet.disc;
            }
            x.track_no = t.no;
            x.duration = (end - start).max(0.0);
            x.rg_track = t.rg_gain.clone();
            if !sheet.rg_album.is_empty() {
                x.rg_album = sheet.rg_album.clone();
            }
            out.push(x);
        }
        used.push(audio);
    }
    (out, used)
}

// ---------- Текст в Windows-1251 ----------

fn decode_text(bytes: Vec<u8>) -> String {
    let bytes = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes[3..].to_vec()
    } else {
        bytes
    };
    match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => e.into_bytes().iter().map(|&b| cp1251(b)).collect(),
    }
}

fn cp1251(b: u8) -> char {
    match b {
        0x00..=0x7F => b as char,
        0xC0..=0xFF => char::from_u32(0x0410 + (b as u32 - 0xC0)).unwrap_or('?'),
        0xA8 => 'Ё',
        0xB8 => 'ё',
        0x85 => '…',
        0x96 => '–',
        0x97 => '—',
        0x91 => '‘',
        0x92 => '’',
        0x93 => '“',
        0x94 => '”',
        0xAB => '«',
        0xBB => '»',
        0xB9 => '№',
        0xA0 => ' ',
        _ => '?',
    }
}

// ---------- Обновления (GitHub Releases) ----------

#[derive(Serialize)]
struct UpdateInfo {
    version: String,
    current: String,
    notes: String,
    date: String,
}

/// Проверка обновлений — тоже через «Прокси для онлайн-функций» (1.34, только HTTP-прокси).
fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let mut b = app.updater_builder();
    if let Some(u) = proxy::updater_url() {
        b = b.proxy(u);
    }
    b.build().map_err(|e| e.to_string())
}

/// Есть ли новая версия. None — у тебя последняя.
#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let updater = updater(&app)?;
    let Some(u) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    // Описания со страниц релизов (их правят после сборки, а latest.json остаётся старым),
    // по всем версиям, которые пропущены с текущей.
    let notes = match net::release_notes(u.current_version.clone(), u.version.clone()).await {
        Some(n) => n,
        None => net::clean_release_body(u.body.as_deref().unwrap_or("")),
    };
    Ok(Some(UpdateInfo {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes,
        date: u.date.map(|d| d.to_string()).unwrap_or_default(),
    }))
}

/// Скачать и поставить обновление, затем перезапустить Glow.
/// Ход загрузки приходит событием "update-progress" (0…1).
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    let updater = updater(&app)?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("Обновлений нет".into());
    };
    let mut got: u64 = 0;
    let h = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                got += chunk as u64;
                if let Some(t) = total {
                    let _ = h.emit("update-progress", got as f64 / t.max(1) as f64);
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit("before-quit", ());
    std::thread::sleep(std::time::Duration::from_millis(300));
    app.restart();
}

// ---------- Протокол stream:// ----------

fn percent_decode(s: &str) -> String {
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
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn mime_for(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "m4a" | "m4b" => "audio/mp4",
        "aac" => "audio/aac",
        "webm" => "video/webm",
        // Видео (1.26): картинку показывает видеоэлемент, MKV Chromium читает как WebM.
        "mp4" | "m4v" | "mov" => "video/mp4",
        "mkv" => "video/webm",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => return None,
    })
}

fn parse_range(v: &str, len: u64) -> Option<(u64, u64)> {
    let v = v.trim().strip_prefix("bytes=")?;
    let first = v.split(',').next()?.trim();
    let (a, b) = first.split_once('-')?;
    if len == 0 {
        return None;
    }
    if a.is_empty() {
        let n: u64 = b.parse().ok()?;
        let start = len.saturating_sub(n);
        return Some((start, len - 1));
    }
    let start: u64 = a.parse().ok()?;
    if start >= len {
        return None;
    }
    let end: u64 = if b.is_empty() {
        len - 1
    } else {
        b.parse::<u64>().ok()?.min(len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn empty(status: u16) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Headers", "*")
        .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        .body(Vec::new())
        .unwrap()
}

fn stream_response(req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if *req.method() == tauri::http::Method::OPTIONS {
        return empty(204);
    }
    let raw = req.uri().path();
    let raw = raw.strip_prefix('/').unwrap_or(raw);
    let path = PathBuf::from(percent_decode(raw));
    let ext = ext_of(&path).unwrap_or_default();
    let Some(mime) = mime_for(&ext) else {
        return empty(403);
    };
    let Ok(mut file) = fs::File::open(&path) else {
        return empty(404);
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let range = req
        .headers()
        .get("range")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| parse_range(v, len));

    let base = Response::builder()
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes")
        .header("Access-Control-Allow-Origin", "*")
        .header(
            "Access-Control-Expose-Headers",
            "Content-Range, Content-Length, Accept-Ranges",
        );

    match range {
        Some((start, end)) => {
            let end = end.min(start + CHUNK - 1);
            let n = (end - start + 1) as usize;
            let mut buf = vec![0u8; n];
            if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
                return empty(500);
            }
            base.status(206)
                .header("Content-Range", format!("bytes {}-{}/{}", start, end, len))
                .header("Content-Length", n.to_string())
                .body(buf)
                .unwrap()
        }
        None => {
            let mut buf = Vec::with_capacity(len as usize);
            if file.read_to_end(&mut buf).is_err() {
                return empty(500);
            }
            base.status(200)
                .header("Content-Length", buf.len().to_string())
                .body(buf)
                .unwrap()
        }
    }
}

// ---------- Команды ----------

#[tauri::command]
async fn load_library(app: AppHandle) -> Vec<Track> {
    load_cache(&app)
}

#[tauri::command]
async fn scan_library(
    app: AppHandle,
    folders: Vec<String>,
    excluded: Vec<String>,
) -> Result<Vec<Track>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_blocking(&app, folders, excluded))
        .await
        .map_err(|e| e.to_string())
}

/// Текст песни: сначала .lrc рядом с треком, потом встроенный в теги.
#[tauri::command]
async fn read_lyrics(path: String) -> Option<String> {
    if cue::is_cue_path(&path) {
        return None;
    }
    let p = Path::new(&path);
    if let Ok(b) = fs::read(p.with_extension("lrc")) {
        return Some(decode_text(b));
    }
    let tagged = read_tagged(p).ok()?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
    tag.get_string(&ItemKey::Lyrics).map(|s| s.to_string())
}

#[tauri::command]
async fn read_text(path: String) -> Option<String> {
    fs::read(&path).ok().map(decode_text)
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .map(|p| p.to_string())
}

#[tauri::command]
async fn pick_lrc(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .add_filter(desktop::l("Тексты песен", "Lyrics"), &["lrc", "txt"])
        .blocking_pick_file()
        .map(|p| p.to_string())
}

/// Сохранить свой стиль в файл .glowtheme. Возвращает false, если пользователь отменил.
#[tauri::command]
async fn save_theme(app: AppHandle, name: String, content: String) -> Result<bool, String> {
    let safe: String = name
        .chars()
        .map(|c| if r#"\/:*?"<>|"#.contains(c) { '_' } else { c })
        .collect();
    let picked = app
        .dialog()
        .file()
        .add_filter(desktop::l("Стиль Glow", "Glow style"), &["glowtheme"])
        .set_file_name(&safe)
        .blocking_save_file();
    let Some(fp) = picked else {
        return Ok(false);
    };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(true)
}

// ---------- Редактирование тегов ----------

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct TagEdit {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    album_artist: Option<String>,
    genre: Option<String>,
    year: Option<String>,
    track_no: Option<u32>,
    /// Путь к картинке JPG/PNG — новая обложка.
    cover: Option<String>,
    remove_cover: bool,
}

fn set_or_remove(tag: &mut Tag, key: ItemKey, v: &str) {
    let v = v.trim();
    tag.retain(|item| item.key() != &key);
    if !v.is_empty() {
        tag.insert_text(key, v.to_string());
    }
}

fn write_tags_blocking(app: &AppHandle, path: &str, e: TagEdit) -> Result<Track, String> {
    if cue::is_cue_path(path) {
        return Err("Трек из CUE: теги хранятся в файле .cue".into());
    }
    let p = Path::new(path);
    let mut tagged = read_tagged(p).map_err(|err| format!("Не удалось открыть файл: {err}"))?;
    if tagged.primary_tag().is_none() {
        let tt = tagged.primary_tag_type();
        tagged.insert_tag(Tag::new(tt));
    }
    let tag = tagged
        .primary_tag_mut()
        .ok_or("Этот формат не поддерживает теги")?;

    if let Some(v) = e.title {
        if v.trim().is_empty() {
            tag.remove_title();
        } else {
            tag.set_title(v.trim().to_string());
        }
    }
    if let Some(v) = e.artist {
        if v.trim().is_empty() {
            tag.remove_artist();
        } else {
            tag.set_artist(v.trim().to_string());
        }
    }
    if let Some(v) = e.album {
        if v.trim().is_empty() {
            tag.remove_album();
        } else {
            tag.set_album(v.trim().to_string());
        }
    }
    if let Some(v) = e.genre {
        if v.trim().is_empty() {
            tag.remove_genre();
        } else {
            tag.set_genre(v.trim().to_string());
        }
    }
    if let Some(v) = e.album_artist {
        set_or_remove(tag, ItemKey::AlbumArtist, &v);
    }
    if let Some(v) = e.year {
        tag.retain(|item| item.key() != &ItemKey::RecordingDate);
        set_or_remove(tag, ItemKey::Year, &v);
    }
    if let Some(n) = e.track_no {
        if n > 0 {
            tag.set_track(n);
        } else {
            tag.remove_track();
        }
    }
    if e.remove_cover {
        while !tag.pictures().is_empty() {
            tag.remove_picture(0);
        }
    }
    if let Some(c) = e.cover {
        let mut f =
            fs::File::open(&c).map_err(|err| format!("Не удалось открыть картинку: {err}"))?;
        let mut pic =
            Picture::from_reader(&mut f).map_err(|_| "Нужна картинка JPG или PNG".to_string())?;
        pic.set_pic_type(PictureType::CoverFront);
        tag.remove_picture_type(PictureType::CoverFront);
        tag.push_picture(pic);
    }

    save_tag(tag, p)?;
    Ok(reread(app, path).0)
}

/// Перечитать трек с диска и обновить кэш медиатеки. Второе — изменилось ли что-нибудь.
fn reread(app: &AppHandle, path: &str) -> (Track, bool) {
    let p = Path::new(path);
    let meta = fs::metadata(p).ok();
    let mtime = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let size = meta.map(|m| m.len()).unwrap_or(0);
    let mut cache = load_cache(app);
    let added = cache
        .iter()
        .find(|t| t.path == path)
        .map(|t| t.added)
        .unwrap_or_else(now_secs);
    let t = read_track(p, path, mtime, size, added, &cover_dir(app));
    let json = |t: &Track| serde_json::to_string(t).unwrap_or_default();
    let changed = match cache.iter_mut().find(|x| x.path == path) {
        Some(slot) => {
            let other = json(slot) != json(&t);
            *slot = t.clone();
            other
        }
        None => {
            cache.push(t.clone());
            true
        }
    };
    if changed {
        save_cache(app, &cache);
    }
    (t, changed)
}

/// Теги могли поменять в другой программе, не тронув дату файла: сканирование такого не видит.
/// Спрашиваем файл, когда песня заиграла или открыли сведения о ней (2.2). None — всё по-старому.
#[tauri::command]
async fn reread_track(app: AppHandle, path: String) -> Option<Track> {
    if cue::is_cue_path(&path) || !Path::new(&path).is_file() {
        return None;
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !load_cache(&app).iter().any(|t| t.path == path) {
            return None;
        }
        let (t, changed) = reread(&app, &path);
        changed.then_some(t)
    })
    .await
    .ok()
    .flatten()
}

/// Записать теги и обложку в файл. Возвращает обновлённый трек.
#[tauri::command]
async fn write_tags(app: AppHandle, path: String, edit: TagEdit) -> Result<Track, String> {
    tauri::async_runtime::spawn_blocking(move || write_tags_blocking(&app, &path, edit))
        .await
        .map_err(|e| e.to_string())?
}

/// Выбрать картинку для обложки трека (в теги можно только JPG и PNG).
#[tauri::command]
async fn pick_cover(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .add_filter(desktop::l("Обложка", "Cover"), &["jpg", "jpeg", "png"])
        .blocking_pick_file()
        .map(|p| p.to_string())
}

/// Сохранить картинку (вставленную из буфера обмена) в папку обложек и вернуть путь.
#[tauri::command]
async fn save_cover_bytes(app: AppHandle, data: Vec<u8>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        if data.len() > 20 * 1024 * 1024 {
            return None;
        }
        write_cover(&cover_dir(&app), &hash_bytes(&data), &data)
    })
    .await
    .ok()
    .flatten()
}

/// Все .lrc в папке с текстами (с подпапками) — для автопоиска текстов по имени.
#[tauri::command]
async fn list_lrc(folder: String) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        walkdir::WalkDir::new(&folder)
            .follow_links(true)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file() && ext_of(e.path()).as_deref() == Some("lrc"))
            .map(|e| e.path().to_string_lossy().to_string())
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Сохранить текстовый файл через диалог (обмен с Android и т. п.). false — отменено.
#[tauri::command]
async fn save_file(
    app: AppHandle,
    name: String,
    content: String,
    ext: String,
    label: String,
) -> Result<bool, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(&label, &[ext.as_str()])
        .set_file_name(&name)
        .blocking_save_file();
    let Some(fp) = picked else {
        return Ok(false);
    };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Выбрать файл с заданными расширениями.
#[tauri::command]
async fn pick_file(app: AppHandle, exts: Vec<String>, label: String) -> Option<String> {
    let refs: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
    app.dialog()
        .file()
        .add_filter(&label, &refs)
        .blocking_pick_file()
        .map(|p| p.to_string())
}

/// Положить картинку в папку с музыкой как folder.jpg (или folder.png) —
/// её подхватят другие плееры, Android-версия Glow и Проводник.
#[tauri::command]
fn write_folder_image(src: String, folder: String) -> Result<String, String> {
    let ext = ext_of(Path::new(&src)).unwrap_or_default();
    let name = if ext == "png" {
        "folder.png"
    } else {
        "folder.jpg"
    };
    if ext != "jpg" && ext != "jpeg" && ext != "png" {
        return Err("Для folder.jpg нужна картинка JPG или PNG".into());
    }
    let dest = Path::new(&folder).join(name);
    fs::copy(&src, &dest).map_err(|e| format!("Не удалось записать {name}: {e}"))?;
    Ok(dest.to_string_lossy().to_string())
}

/// Выбрать картинку (обложку папки).
#[tauri::command]
async fn pick_image(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .add_filter(
            desktop::l("Изображения", "Images"),
            &["jpg", "jpeg", "png", "webp", "gif", "bmp"],
        )
        .blocking_pick_file()
        .map(|p| p.to_string())
}

/// Выбрать файл стиля для импорта.
#[tauri::command]
async fn pick_theme(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .add_filter(
            desktop::l("Стиль Glow", "Glow style"),
            &["glowtheme", "json"],
        )
        .blocking_pick_file()
        .map(|p| p.to_string())
}

/// Сохранить профиль визуала (.glowvis).
#[tauri::command]
async fn save_profile(app: AppHandle, name: String, content: String) -> Result<bool, String> {
    let safe: String = name
        .chars()
        .map(|c| if r#"\/:*?"<>|"#.contains(c) { '_' } else { c })
        .collect();
    let picked = app
        .dialog()
        .file()
        .add_filter(
            desktop::l("Профиль визуала Glow", "Glow visual profile"),
            &["glowvis"],
        )
        .set_file_name(&safe)
        .blocking_save_file();
    let Some(fp) = picked else {
        return Ok(false);
    };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Выбрать файл профиля визуала для импорта.
#[tauri::command]
async fn pick_profile(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .add_filter(
            desktop::l("Профиль визуала Glow", "Glow visual profile"),
            &["glowvis", "json"],
        )
        .blocking_pick_file()
        .map(|p| p.to_string())
}

/// Что сказать Проводнику: выделить файл, а если его уже нет, открыть ближайшую живую папку.
#[cfg(any(target_os = "windows", test))]
fn explorer_arg(path: &str, exists: impl Fn(&Path) -> bool) -> String {
    let p = path.trim_start_matches(r"\\?\").replace('/', "\\");
    if exists(Path::new(&p)) {
        return format!("/select,\"{p}\"");
    }
    let mut dir = p.as_str();
    while let Some(i) = dir.trim_end_matches('\\').rfind('\\') {
        dir = &dir[..i];
        // «C:» без черты — текущая папка диска, а не его корень.
        let root = if dir.ends_with(':') {
            format!("{dir}\\")
        } else {
            dir.to_string()
        };
        if exists(Path::new(&root)) {
            return format!("\"{root}\"");
        }
    }
    format!("\"{p}\"")
}

/// Открыть папку с файлом и выделить его.
#[tauri::command]
fn reveal(path: String) {
    let path = cue::file_part(&path).to_string();
    #[cfg(target_os = "windows")]
    {
        // Проводник сам разбирает строку: в кавычках должен быть только путь. Если взять в них всё вместе
        // с /select (так делает Command для путей с пробелами), он молча открывает «Документы».
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("explorer")
            .raw_arg(explorer_arg(&path, |p| p.exists()))
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(parent) = Path::new(&path).parent() {
            let _ = std::process::Command::new("xdg-open").arg(parent).spawn();
        }
    }
}

// ---------- Иконки приложения ----------

macro_rules! app_icon {
    ($n:literal) => {
        (
            $n,
            include_bytes!(concat!("../icons/app/", $n, ".png")) as &[u8],
            include_bytes!(concat!("../icons/app/", $n, ".ico")) as &[u8],
        )
    };
}

/// Пак иконок: имя, PNG для окна и панели задач, ICO для ярлыков.
const APP_ICONS: &[(&str, &[u8], &[u8])] = &[
    app_icon!("glow"),
    app_icon!("sunset"),
    app_icon!("gold"),
    app_icon!("clean"),
    app_icon!("swiss"),
    app_icon!("frost"),
    app_icon!("prism"),
    app_icon!("moss"),
    app_icon!("pulse"),
    app_icon!("capsule"),
    app_icon!("neon"),
    app_icon!("vinyl"),
];

/// Меняет иконку окна и панели задач. С shortcuts = true обновляет ещё и ярлыки
/// Glow на рабочем столе, в меню «Пуск» и закреплённый на панели задач.
#[tauri::command]
fn set_app_icon(
    app: AppHandle,
    window: WebviewWindow,
    name: String,
    shortcuts: bool,
) -> Result<(), String> {
    let (_, png, ico) = APP_ICONS
        .iter()
        .find(|(n, _, _)| *n == name)
        .ok_or("Нет такой иконки")?;
    let img = tauri::image::Image::from_bytes(png).map_err(|e| e.to_string())?;
    window.set_icon(img).map_err(|e| e.to_string())?;
    if shortcuts {
        update_shortcuts(&app, &name, ico)?;
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn update_shortcuts(app: &AppHandle, name: &str, ico: &[u8]) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let dir = data_dir(app).join("icons");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("glow-{}.ico", name));
    fs::write(&path, ico).map_err(|e| e.to_string())?;
    let ico_path = path.to_string_lossy().replace('\'', "''");
    let script = format!(
        r#"$ico = '{ico_path}'
$sh = New-Object -ComObject WScript.Shell
$dirs = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'), (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'))
foreach ($d in $dirs) {{
  if ($d -and (Test-Path $d)) {{
    Get-ChildItem -Path $d -Filter 'Glow*.lnk' -Recurse -Depth 1 -ErrorAction SilentlyContinue | ForEach-Object {{
      try {{ $l = $sh.CreateShortcut($_.FullName); $l.IconLocation = $ico + ',0'; $l.Save() }} catch {{ }}
    }}
  }}
}}
try {{ ie4uinit.exe -show }} catch {{ }}"#
    );
    std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ])
        .creation_flags(0x0800_0000) // без окна консоли
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn update_shortcuts(_app: &AppHandle, _name: &str, _ico: &[u8]) -> Result<(), String> {
    Ok(())
}

struct MiniState(Mutex<Option<tauri::PhysicalSize<u32>>>);

#[tauri::command]
fn win_minimize(window: WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn win_toggle_max(window: WebviewWindow) {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
}

/// Где главное окно и какого оно размера: рабочие места (2.5).
#[derive(serde::Serialize)]
struct WinGeom {
    rect: [i32; 4],
    max: bool,
}

/// None — окно свёрнуто, на весь экран или стало мини-плеером: такой размер запоминать нельзя.
#[tauri::command]
async fn win_geom(window: WebviewWindow) -> Option<WinGeom> {
    if window.is_minimized().ok()? || window.is_fullscreen().ok()? {
        return None;
    }
    let (p, s) = (window.outer_position().ok()?, window.inner_size().ok()?);
    let k = window.scale_factor().ok()?;
    if (s.width as f64) < 959.0 * k || (s.height as f64) < 599.0 * k {
        return None;
    }
    Some(WinGeom {
        rect: [p.x, p.y, s.width as i32, s.height as i32],
        max: window.is_maximized().unwrap_or(false),
    })
}

/// Вписать окно в монитор, на котором его больше всего. Монитор могли отключить — тогда в первый.
fn fit_rect(r: [i32; 4], screens: &[[i32; 4]]) -> [i32; 4] {
    let over = |m: &[i32; 4]| {
        let w = (r[0] as i64 + r[2] as i64).min(m[0] as i64 + m[2] as i64) - r[0].max(m[0]) as i64;
        let h = (r[1] as i64 + r[3] as i64).min(m[1] as i64 + m[3] as i64) - r[1].max(m[1]) as i64;
        w.max(0) * h.max(0)
    };
    let Some(first) = screens.first() else { return r };
    let m = screens.iter().fold(first, |a, b| if over(b) > over(a) { b } else { a });
    let (w, h) = (r[2].min(m[2]), r[3].min(m[3]));
    [r[0].clamp(m[0], m[0] + m[2] - w), r[1].clamp(m[1], m[1] + m[3] - h), w, h]
}

/// Поставить окно: rect — точное место, size — только размер вокруг прежнего центра (логические px).
#[tauri::command]
async fn win_put(window: WebviewWindow, rect: Option<[i32; 4]>, size: Option<[f64; 2]>, max: bool) {
    if window.is_fullscreen().unwrap_or(false) {
        return;
    }
    if rect.is_some() || size.is_some() {
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        }
        let screens: Vec<[i32; 4]> = window
            .available_monitors()
            .unwrap_or_default()
            .iter()
            .map(|m| {
                let a = m.work_area();
                [a.position.x, a.position.y, a.size.width as i32, a.size.height as i32]
            })
            .collect();
        let want = rect.or_else(|| {
            let (s, k) = (size?, window.scale_factor().ok()?);
            let (p, o) = (window.outer_position().ok()?, window.inner_size().ok()?);
            let (w, h) = ((s[0].clamp(960.0, 8000.0) * k) as i32, (s[1].clamp(600.0, 8000.0) * k) as i32);
            Some([p.x + (o.width as i32 - w) / 2, p.y + (o.height as i32 - h) / 2, w, h])
        });
        if let Some(r) = want {
            let [x, y, w, h] = fit_rect(r, &screens);
            let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
            let _ = window.set_size(tauri::PhysicalSize::new(w.max(1) as u32, h.max(1) as u32));
        }
    }
    if max && !window.is_maximized().unwrap_or(false) {
        let _ = window.maximize();
    }
}

#[cfg(test)]
mod desk_tests {
    use super::fit_rect;

    #[test]
    fn window_stays_on_a_screen() {
        let two = [[0, 0, 1920, 1040], [1920, 0, 2560, 1400]];
        assert_eq!(fit_rect([100, 50, 1200, 800], &two), [100, 50, 1200, 800]);
        // Большая часть на втором мониторе: остаётся на нём.
        assert_eq!(fit_rect([1800, 50, 1200, 800], &two), [1920, 50, 1200, 800]);
        // Второй монитор отключили.
        assert_eq!(fit_rect([2500, 300, 1200, 800], &two[..1]), [720, 240, 1200, 800]);
        // Больше экрана.
        assert_eq!(fit_rect([-50, -50, 3000, 2000], &two[..1]), [0, 0, 1920, 1040]);
        assert_eq!(fit_rect([5, 5, 10, 10], &[]), [5, 5, 10, 10]);
    }
}

/// Полный экран для видео (1.26).
#[tauri::command]
fn win_fullscreen(window: WebviewWindow, on: bool) {
    let _ = window.set_fullscreen(on);
}

#[tauri::command]
fn win_close(window: WebviewWindow) {
    if desktop::CLOSE_TO_TRAY.load(std::sync::atomic::Ordering::Relaxed) {
        let _ = window.hide();
    } else {
        // 1.26.1: закрыть только окно мало — скрытое окно всплывашки (1.24) держало Glow
        // в трее. Окно уже всё сохранило — выходим целиком.
        outside_close(window.app_handle());
        cast::shutdown();
        store_close(window.app_handle());
        window.app_handle().exit(0);
    }
}

/// Перед выходом (2.4): вернуть обычные обои и прежний свет ламп.
pub(crate) fn outside_close(app: &tauri::AppHandle) {
    outside::shutdown(app);
    lights::shutdown();
}

/// Видео в маленьком окне поверх всех (1.27, «картинка в картинке»). Размер — 16:9 в углу.
#[tauri::command]
fn win_pip(window: WebviewWindow, state: tauri::State<'_, MiniState>, on: bool) {
    if on {
        let _ = window.set_fullscreen(false);
        if !window.is_maximized().unwrap_or(false) {
            if let Ok(s) = window.inner_size() {
                *state.0.lock().unwrap() = Some(s);
            }
        }
        let _ = window.unmaximize();
        let _ = window.set_min_size(Some(tauri::LogicalSize::new(320.0, 180.0)));
        let _ = window.set_size(tauri::LogicalSize::new(512.0, 288.0));
        if let Ok(Some(m)) = window.current_monitor() {
            let k = m.scale_factor();
            let (mw, mh) = (m.size().width as f64, m.size().height as f64);
            let p = m.position();
            let _ = window.set_position(tauri::PhysicalPosition::new(
                p.x + (mw - (512.0 + 24.0) * k) as i32,
                p.y + (mh - (288.0 + 72.0) * k) as i32,
            ));
        }
        let _ = window.set_always_on_top(true);
    } else {
        let _ = window.set_always_on_top(false);
        let _ = window.set_min_size(Some(tauri::LogicalSize::new(960.0, 600.0)));
        match state.0.lock().unwrap().take() {
            Some(s) => {
                let _ = window.set_size(s);
            }
            None => {
                let _ = window.set_size(tauri::LogicalSize::new(1280.0, 800.0));
            }
        }
        let _ = window.center();
    }
}

/// Размер окна мини-плеера под скин (1.32). У скина окно ровно по устройству с прозрачными
/// полями под тени: без системной тени и без растягивания. Классический вид — как раньше.
#[tauri::command]
fn mini_geom(window: WebviewWindow, w: f64, h: f64, top: bool, skin: bool) {
    let (w, h) = (w.clamp(200.0, 2000.0), h.clamp(100.0, 1400.0));
    if skin {
        let _ = window.set_min_size(None::<tauri::LogicalSize<f64>>);
    } else {
        let _ = window.set_min_size(Some(tauri::LogicalSize::new(340.0, 120.0)));
    }
    // 1.32.1: сначала размер, потом запрет растягивания — иначе Windows иногда оставлял старую ширину.
    let _ = window.set_resizable(true);
    let _ = window.set_shadow(!skin);
    let _ = window.set_size(tauri::LogicalSize::new(w, h));
    let _ = window.set_resizable(!skin);
    let _ = window.set_always_on_top(top);
}

/// Части окна скина, где мышь работает (логические px окна). Вне их — клики проходят
/// к рабочему столу (1.32.1): у прозрачных полей под тени не должно быть «невидимой рамки».
static MINI_HIT: Mutex<Vec<[f64; 4]>> = Mutex::new(Vec::new());
static MINI_HIT_RUN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
fn mini_hit(window: WebviewWindow, rects: Vec<[f64; 4]>) {
    use std::sync::atomic::Ordering::SeqCst;
    let empty = rects.is_empty();
    *MINI_HIT.lock().unwrap() = rects;
    if empty {
        let _ = window.set_ignore_cursor_events(false);
        return;
    }
    if MINI_HIT_RUN.swap(true, SeqCst) {
        return;
    }
    // Мышь вне окна не видна WebView, поэтому курсор опрашиваем сами, ~30 раз в секунду.
    std::thread::spawn(move || {
        let mut ignoring = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(33));
            let rects = MINI_HIT.lock().unwrap().clone();
            if rects.is_empty() {
                if ignoring {
                    let _ = window.set_ignore_cursor_events(false);
                }
                MINI_HIT_RUN.store(false, SeqCst);
                // Прямоугольники могли прийти заново, пока поток завершался.
                if !MINI_HIT.lock().unwrap().is_empty() && !MINI_HIT_RUN.swap(true, SeqCst) {
                    ignoring = false;
                    continue;
                }
                return;
            }
            let (Ok(c), Ok(p), Ok(k)) = (
                window.cursor_position(),
                window.inner_position(),
                window.scale_factor(),
            ) else {
                continue;
            };
            let (x, y) = ((c.x - p.x as f64) / k, (c.y - p.y as f64) / k);
            let inside = rects
                .iter()
                .any(|r| x >= r[0] && y >= r[1] && x <= r[0] + r[2] && y <= r[1] + r[3]);
            if inside == ignoring {
                ignoring = !inside;
                let _ = window.set_ignore_cursor_events(ignoring);
            }
        }
    });
}

/// Мини-плеер: маленькое окно поверх всех. При выходе возвращаем прежний размер.
#[tauri::command]
fn set_mini(window: WebviewWindow, state: tauri::State<'_, MiniState>, mini: bool) {
    if mini {
        if !window.is_maximized().unwrap_or(false) {
            if let Ok(s) = window.inner_size() {
                *state.0.lock().unwrap() = Some(s);
            }
        }
        let _ = window.unmaximize();
        let _ = window.set_min_size(Some(tauri::LogicalSize::new(340.0, 120.0)));
        let _ = window.set_size(tauri::LogicalSize::new(400.0, 140.0));
        let _ = window.set_always_on_top(true);
    } else {
        let _ = window.set_always_on_top(false);
        // 1.32: скин делал окно прозрачным без тени и без изменения размера — возвращаем.
        MINI_HIT.lock().unwrap().clear();
        let _ = window.set_ignore_cursor_events(false);
        let _ = window.set_shadow(true);
        let _ = window.set_resizable(true);
        let _ = window.set_min_size(Some(tauri::LogicalSize::new(960.0, 600.0)));
        let prev = state.0.lock().unwrap().take();
        match prev {
            Some(s) => {
                let _ = window.set_size(s);
            }
            None => {
                let _ = window.set_size(tauri::LogicalSize::new(1280.0, 800.0));
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cwd = std::env::current_dir()
        .map(|d| d.to_string_lossy().into_owned())
        .unwrap_or_default();
    if let Ok(mut v) = OPEN_FILES.lock() {
        *v = file_args(std::env::args().skip(1).collect(), &cwd);
    }
    // Главное окно создаём скрытым, показывает его desktop::window_ready (1.40.4).
    let mut context = tauri::generate_context!();
    for w in context.config_mut().app.windows.iter_mut() {
        w.visible = false;
    }
    tauri::Builder::default()
        // Второй запуск Glow показывает уже открытое окно; файлы из Проводника играют в нём.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            desktop::show_main(app);
            let files = file_args(args.into_iter().skip(1).collect(), &cwd);
            if !files.is_empty() {
                let _ = app.emit("open-files", files);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(desktop::shortcut_plugin())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(MiniState(Mutex::new(None)))
        .setup(|app| {
            desktop::setup(app.handle());
            audio::init(app.handle());
            game::init(app.handle());
            revive::init(app.handle());
            memory::init(app.handle());
            pad::start(app.handle());
            yandex::init(app.handle());
            mxm::init(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main"
                    && desktop::CLOSE_TO_TRAY.load(std::sync::atomic::Ordering::Relaxed)
                {
                    api.prevent_close();
                    let _ = window.hide();
                } else if window.label() == "main" {
                    // Alt+F4 и закрытие с панели задач: выйти целиком, дав окну сохраниться.
                    api.prevent_close();
                    let _ = window.emit("before-quit", ());
                    let app = window.app_handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(350));
                        outside_close(&app);
                        cast::shutdown();
                        store_close(&app);
                        app.exit(0);
                    });
                }
            }
        })
        .register_asynchronous_uri_scheme_protocol("stream", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || {
                responder.respond(
                    thumbs::response(&app, &request).unwrap_or_else(|| stream_response(&request)),
                );
            });
        })
        .invoke_handler(tauri::generate_handler![
            load_library,
            scan_library,
            read_lyrics,
            read_text,
            pick_folder,
            pick_lrc,
            reveal,
            win_minimize,
            win_toggle_max,
            win_geom,
            win_put,
            win_close,
            set_mini,
            mini_geom,
            mini_hit,
            set_app_icon,
            save_theme,
            pick_theme,
            pick_profile,
            save_profile,
            pick_image,
            write_tags,
            reread_track,
            pick_cover,
            save_cover_bytes,
            store_read_all,
            store_write,
            store_patch,
            store_digest,
            store_delete,
            backup_save,
            backup_restore,
            list_lrc,
            save_file,
            pick_file,
            write_folder_image,
            desktop::set_tray_tip,
            desktop::set_close_to_tray,
            desktop::set_global_hotkeys,
            game::overlay_show,
            game::overlay_last,
            game::overlay_hide,
            game::smtc_update,
            pad::pad_enable,
            desktop::set_thumb_playing,
            desktop::watch_folders,
            desktop::set_ui_lang,
            desktop::window_ready,
            revive::win_alive,
            revive::revive_take,
            check_update,
            install_update,
            net::online_lyrics,
            net::forget_online_lyrics,
            net::search_covers,
            net::lastfm_available,
            net::lastfm_begin,
            net::lastfm_finish,
            net::lastfm_now_playing,
            net::lastfm_scrobble,
            net::listenbrainz_check,
            net::listenbrainz_now_playing,
            net::listenbrainz_submit,
            net::discord_set,
            net::cover_url_for,
            net::read_tracks,
            net::trash_file,
            net::open_url,
            sync::sync_status,
            sync::sync_start,
            sync::sync_stop,
            sync::sync_forget,
            sync::sync_peer_hello,
            sync::sync_peer_library,
            sync::sync_peer_delete,
            sync::sync_queue,
            sync::sync_cancel,
            sync::sync_clear_done,
            sync::sync_jobs,
            sync::sync_data_reply,
            sync::sync_peer_data,
            sync::sync_backups,
            sync::sync_publish,
            sync::sync_unpublish,
            sync::sync_notify,
            shelf::shelf_list,
            shelf::shelf_put,
            shelf::shelf_back,
            shelf::shelf_open,
            open_files_take,
            audio::audio_devices,
            audio::audio_owner,
            audio::audio_open,
            audio::audio_load,
            audio::audio_prepare,
            audio::audio_play,
            audio::audio_pause,
            audio::audio_seek,
            audio::audio_stop,
            audio::audio_set,
            audio::duck::audio_duck,
            audio::vcore::vaudio_load,
            audio::vcore::vaudio_play,
            audio::vcore::vaudio_pause,
            audio::vcore::vaudio_seek,
            audio::vcore::vaudio_set,
            audio::vcore::vaudio_close,
            audio::audio_fade_out,
            audio::audio_vis,
            audio::audio_loudness,
            audio::audio_wave,
            audio::audio_pcm,
            world3d::world3d_open,
            world3d::world3d_close,
            world3d::world3d_full,
            audio::audio_map,
            audio::audio_prints,
            yandex::ym_status,
            yandex::ym_login_start,
            yandex::ym_login_poll,
            yandex::ym_logout,
            yandex::ym_config,
            yandex::ym_likes,
            yandex::ym_playlists,
            yandex::ym_playlist,
            yandex::ym_like,
            yandex::ym_wave_start,
            yandex::ym_wave_more,
            yandex::ym_wave_feedback,
            yandex::ym_cover,
            yandex::ym_search,
            yandex::ym_album,
            yandex::ym_artist,
            proxy::proxy_set,
            mxm::mxm_status,
            mxm::mxm_check,
            net::lyrics_translate,
            net::lyrics_candidates,
            audio::bpmkey::audio_bpmkey,
            audio::taste::taste_todo,
            audio::taste::taste_get,
            audio::taste::taste_near,
            audio::taste::taste_map,
            ear::ear_status,
            ear::ear_download,
            ear::ear_cancel,
            ear::ear_delete,
            ear::ear_all,
            ear::ear_get,
            ear::ear_line,
            ear::ear_text,
            tidy::organize_apply,
            tidy::organize_last,
            tidy::organize_undo,
            tidy::paths_moved,
            tidy::lyrics_find,
            audio::quality::quality_check,
            audio::quality::quality_all,
            acoust::acoust_find,
            voice::voice_start,
            voice::voice_stop,
            voice::voice_free,
            tts::tts_status,
            tts::tts_download,
            tts::tts_cancel,
            tts::tts_delete,
            tts::tts_say,
            motion::motion_cover,
            motion::pick_motion,
            video::video_scan,
            mpv::mpv_check,
            mpv::mpv_open,
            mpv::mpv_close,
            mpv::mpv_cmd,
            mpv::mpv_set,
            mpv::mpv_shot,
            mpv::mpv_thumb,
            video::video_info,
            video::video_subs,
            video::video_save_cue,
            video::save_image,
            clip::clip_pcm,
            clip::clip_open,
            clip::clip_write,
            clip::clip_close,
            asr::asr_models,
            asr::asr_gpu,
            asr::asr_download,
            asr::asr_delete,
            asr::asr_start,
            asr::asr_stop,
            asr::asr_pos,
            audio::hearing::audio_dose,
            audio::second::audio_second,
            audio::stems::karaoke_status,
            audio::stems::karaoke_download,
            audio::stems::karaoke_cancel,
            audio::stems::karaoke_delete,
            audio::stems::karaoke_set,
            audio::stems::karaoke_want,
            audio::stems::karaoke_later_stop,
            audio::stems::karaoke_gpu_retry,
            book::book_chapters,
            audio::parts::parts_status,
            audio::parts::parts_download,
            audio::parts::parts_cancel,
            audio::parts::parts_delete,
            audio::parts::parts_set,
            audio::parts::parts_want,
            audio::lab::blind_load,
            audio::lab::blind_play,
            audio::lab::blind_stop,
            audio::lab::tone_set,
            audio::lab::noise_start,
            audio::lab::noise_stop,
            cast::cast_discover,
            cast::cast_connect,
            cast::cast_load,
            cast::cast_cmd,
            cast::cast_disconnect,
            net::catalog_fetch,
            weather::weather_city,
            weather::weather_now,
            lights::lights_set,
            lights::lights_status,
            lights::lights_test,
            lights::lights_find,
            lights::lights_wled,
            lights::lights_hue,
            obs::obs_set,
            outside::out_state,
            outside::out_last,
            outside::out_vis,
            outside::out_asleep,
            outside::outside_set,
            outside::outside_error,
            outside::saver_show,
            outside::saver_hide,
            web::web_info,
            web::web_set,
            web::web_forget,
            web::web_state,
            win_fullscreen,
            win_pip
        ])
        .run(context)
        .expect("не удалось запустить Glow");
}

#[cfg(test)]
mod reveal_tests {
    use super::explorer_arg;
    use std::path::Path;

    #[test]
    fn explorer_gets_quoted_path_only() {
        let here = |p: &Path| {
            [
                r"C:\",
                r"C:\My Music",
                r"C:\My Music\Ben, Nichols- The Last.mp3",
            ]
            .contains(&p.to_str().unwrap())
        };
        assert_eq!(
            explorer_arg(r"\\?\C:\My Music/Ben, Nichols- The Last.mp3", here),
            r#"/select,"C:\My Music\Ben, Nichols- The Last.mp3""#
        );
        assert_eq!(
            explorer_arg(r"C:\My Music\gone\a.mp3", here),
            r#""C:\My Music""#
        );
        assert_eq!(explorer_arg(r"C:\no\a.mp3", here), r#""C:\""#);
    }
}
