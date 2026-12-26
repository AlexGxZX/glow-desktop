// Glow — tidy.rs (2.2): порядок в файлах. Раскладка по папкам с журналом и отменой, перенос памяти вслед
// за файлами, поиск песни по строчке текста. Ничего не стирает: файлы только переезжают внутри папки музыки.

use lofty::file::TaggedFileExt;
use lofty::tag::ItemKey;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

const AUDIO: &[&str] = &[
    "mp3", "flac", "m4a", "m4b", "aac", "ogg", "opus", "wav", "aiff", "aif", "ape", "wma", "dsf", "dff",
    "alac", "wv", "mka", "webm", "mp4", "mkv", "avi", "ac3", "dts",
];
/// Что переезжает вместе с альбомом, когда в старой папке не осталось музыки.
const EXTRA: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "gif", "log", "txt", "nfo", "pdf", "m3u", "m3u8",
];

#[derive(Serialize, Default)]
pub struct Moved {
    done: Vec<(String, String)>,
    failed: Vec<(String, String)>,
}

fn ext(p: &Path) -> String {
    p.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn journal(dir: &Path) -> PathBuf {
    dir.join("organize.log")
}

/// Путь лежит внутри папки музыки и не лезет наверх через «..».
fn inside(root: &Path, p: &Path) -> bool {
    p.is_absolute()
        && p.starts_with(root)
        && p != root
        && !p.components().any(|c| matches!(c, Component::ParentDir))
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

/// Переместить один файл. Занятое место не трогаем никогда.
fn mv(from: &Path, to: &Path) -> Result<(), String> {
    if to.exists() && !same_file(from, to) {
        return Err("там уже есть файл с таким именем".into());
    }
    if let Some(d) = to.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    // Другой диск: копия, сверка размера и только потом удаление.
    let part = to.with_file_name(format!(
        "{}.glowpart",
        to.file_name().unwrap_or_default().to_string_lossy()
    ));
    let size = fs::metadata(from).map_err(|e| e.to_string())?.len();
    let r = fs::copy(from, &part)
        .map_err(|e| e.to_string())
        .and_then(|n| {
            if n == size {
                Ok(())
            } else {
                Err("файл скопировался не целиком".into())
            }
        })
        .and_then(|_| fs::rename(&part, to).map_err(|e| e.to_string()));
    if let Err(e) = r {
        let _ = fs::remove_file(&part);
        return Err(e);
    }
    fs::remove_file(from).map_err(|e| {
        // Старый файл не отпустили — убираем копию, чтобы не было двух.
        let _ = fs::remove_file(to);
        e.to_string()
    })
}

/// Стереть опустевшие папки вверх до папки музыки. Непустую remove_dir не тронет.
fn prune(dir: &Path, root: &Path) {
    let mut d = dir.to_path_buf();
    while d != root && d.starts_with(root) {
        if fs::remove_dir(&d).is_err() {
            return;
        }
        match d.parent() {
            Some(p) => d = p.to_path_buf(),
            None => return,
        }
    }
}

fn organize(
    dir: &Path,
    root: &Path,
    moves: &[(String, String)],
    mut tick: impl FnMut(usize),
) -> Result<Moved, String> {
    let mut log = fs::File::create(journal(dir)).map_err(|e| e.to_string())?;
    let mut put = |from: &Path, to: &Path| {
        let v = serde_json::json!([from.to_string_lossy(), to.to_string_lossy()]);
        let _ = writeln!(log, "{v}").and_then(|_| log.flush());
    };
    let mut out = Moved::default();
    // Старая папка → куда уехали её песни.
    let mut went: HashMap<PathBuf, HashSet<PathBuf>> = HashMap::new();
    for (i, (from, to)) in moves.iter().enumerate() {
        tick(i);
        let (f, t) = (Path::new(from), Path::new(to));
        if !inside(root, f) || !inside(root, t) || ext(f) != ext(t) {
            out.failed.push((from.clone(), "путь вне папки музыки".into()));
            continue;
        }
        // Журнал пишем до переезда: выключат свет — отменить всё равно можно.
        put(f, t);
        match mv(f, t) {
            Ok(()) => {
                out.done.push((from.clone(), to.clone()));
                // Текст песни рядом с файлом едет вместе с ней.
                for e in ["lrc", "txt"] {
                    let (a, b) = (f.with_extension(e), t.with_extension(e));
                    if a.is_file() && !b.exists() {
                        put(&a, &b);
                        let _ = mv(&a, &b);
                    }
                }
                if let (Some(a), Some(b)) = (f.parent(), t.parent()) {
                    went.entry(a.into()).or_default().insert(b.into());
                }
            }
            Err(e) => out.failed.push((from.clone(), e)),
        }
    }
    for (from, to) in &went {
        let files: Vec<PathBuf> = fs::read_dir(from)
            .map(|r| r.flatten().map(|e| e.path()).filter(|p| p.is_file()).collect())
            .unwrap_or_default();
        let clean = !files.iter().any(|p| AUDIO.contains(&ext(p).as_str()) || ext(p) == "cue");
        // Обложка и прочее едут следом, только если альбом переехал целиком в одно место.
        if clean && to.len() == 1 && from != root && !to.contains(from) {
            let to = to.iter().next().unwrap();
            for a in files.iter().filter(|p| EXTRA.contains(&ext(p).as_str())) {
                let b = to.join(a.file_name().unwrap_or_default());
                if !b.exists() {
                    put(a, &b);
                    let _ = mv(a, &b);
                }
            }
        }
        prune(from, root);
    }
    Ok(out)
}

fn read_journal(dir: &Path) -> Vec<(String, String)> {
    fs::read_to_string(journal(dir))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect()
}

fn undo(dir: &Path, root: &Path) -> Moved {
    let mut out = Moved::default();
    for (from, to) in read_journal(dir).into_iter().rev() {
        let (f, t) = (Path::new(&from), Path::new(&to));
        // Строка в журнале есть, а переезда не было: файл на старом месте.
        if !t.is_file() || !inside(root, f) || !inside(root, t) {
            continue;
        }
        if f.exists() && !same_file(f, t) {
            // Журнал пишется до переезда: если «туда» было занято чужим файлом, возвращать нечего.
            continue;
        }
        match mv(t, f) {
            Ok(()) => {
                if AUDIO.contains(&ext(f).as_str()) {
                    out.done.push((to.clone(), from.clone()));
                }
                if let Some(d) = t.parent() {
                    prune(d, root);
                }
            }
            Err(e) => out.failed.push((to.clone(), e)),
        }
    }
    if out.failed.is_empty() {
        let _ = fs::remove_file(journal(dir));
    }
    out
}

/// Разложить файлы. `moves` — пары «откуда, куда», обе внутри папки `root`.
#[tauri::command]
pub async fn organize_apply(
    app: AppHandle,
    root: String,
    moves: Vec<(String, String)>,
) -> Result<Moved, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (dir, n) = (crate::data_dir(&app), moves.len());
        organize(&dir, Path::new(&root), &moves, |i| {
            if i % 10 == 0 {
                let _ = app.emit("organize", (i, n));
            }
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Сколько файлов вернёт отмена.
#[tauri::command]
pub async fn organize_last(app: AppHandle) -> usize {
    read_journal(&crate::data_dir(&app))
        .iter()
        .filter(|(_, to)| AUDIO.contains(&ext(Path::new(to)).as_str()) && Path::new(to).is_file())
        .count()
}

#[tauri::command]
pub async fn organize_undo(app: AppHandle, root: String) -> Result<Moved, String> {
    tauri::async_runtime::spawn_blocking(move || undo(&crate::data_dir(&app), Path::new(&root)))
        .await
        .map_err(|e| e.to_string())
}

/// Файлы переехали (раскладка или сам человек): память о звуке, настроении и тексте едет следом.
#[tauri::command]
pub async fn paths_moved(app: AppHandle, pairs: Vec<(String, String)>) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let dir = crate::data_dir(&app);
        crate::audio::taste::moved(&dir, &pairs);
        crate::ear::moved(&dir, &pairs);
        crate::audio::quality::moved(&dir, &pairs);
        // Записи медиатеки тоже переезжают: иначе все песни стали бы «недавно добавленными».
        let to: HashMap<&String, &String> = pairs.iter().map(|(a, b)| (a, b)).collect();
        let mut lib = crate::load_cache(&app);
        for t in lib.iter_mut() {
            if let Some(p) = to.get(&t.path) {
                t.path = p.to_string();
                t.mtime = 0;
            }
        }
        crate::save_cache(&app, &lib);
        for (from, to) in &pairs {
            crate::net::lyrics_moved(&app, from, to);
        }
    })
    .await;
}

// =============== Поётся в песне ===============

/// Слова без знаков и регистра; строки — через перевод строки.
fn plain(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        for c in c.to_lowercase() {
            let c = if c == 'ё' { 'е' } else { c };
            if c.is_alphanumeric() {
                o.push(c);
            } else if c == '\n' {
                o.push('\n');
            } else if !o.ends_with([' ', '\n']) && c != '\'' && c != '’' {
                o.push(' ');
            }
        }
    }
    o
}

fn lines(text: &str) -> Vec<(String, String)> {
    crate::net::strip_times(text)
        .lines()
        .map(|l| (plain(l).trim().to_string(), l.trim().to_string()))
        .filter(|x| !x.0.is_empty())
        .collect()
}

/// Строка, где есть все слова подряд; фраза может переходить на следующую строку.
fn hit(ls: &[(String, String)], q: &str) -> Option<String> {
    for (i, l) in ls.iter().enumerate() {
        if format!(" {}", l.0).contains(&format!(" {q}")) {
            return Some(l.1.clone());
        }
        if let Some(n) = ls.get(i + 1) {
            if format!(" {} {}", l.0, n.0).contains(&format!(" {q}")) {
                return Some(format!("{} / {}", l.1, n.1));
            }
        }
    }
    None
}

type Texts = HashMap<String, (u64, Vec<(String, String)>)>;
static TEXTS: Mutex<Option<Texts>> = Mutex::new(None);

/// Песни, в которых поют эти слова: тексты из файлов, .lrc рядом и скачанные раньше. До 30 штук.
#[tauri::command]
pub async fn lyrics_find(
    app: AppHandle,
    q: String,
    paths: Vec<String>,
) -> Result<Vec<(String, String)>, String> {
    let q = plain(&q).trim().to_string();
    if q.chars().count() < 6 || !q.contains(' ') {
        return Ok(Vec::new());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut all = TEXTS.lock().unwrap_or_else(|e| e.into_inner());
        let all = all.get_or_insert_with(HashMap::new);
        let mut out = Vec::new();
        for p in paths {
            if crate::cue::is_cue_path(&p) {
                continue;
            }
            // Текст могли дописать или скачать: смотрим на время файлов, а не держим старое.
            let saved = crate::net::lyrics_saved(&app, &p);
            let lrc = Path::new(&p).with_extension("lrc");
            let key = [Path::new(&p), &lrc, &saved]
                .iter()
               .map(|f| crate::audio::bpmkey::file_stamp(&f.to_string_lossy()))
                .map(|(m, s)| m.wrapping_mul(31).wrapping_add(s))
                .fold(0u64, |a, b| a.wrapping_mul(7).wrapping_add(b));
            if all.get(&p).map_or(true, |x| x.0 != key) {
                let text = fs::read(&lrc)
                    .ok()
                    .map(crate::decode_text)
                    .or_else(|| fs::read_to_string(&saved).ok())
                    .or_else(|| {
                        let t = crate::read_tagged(Path::new(&p)).ok()?;
                        let tag = t.primary_tag().or_else(|| t.first_tag())?;
                        tag.get_string(&ItemKey::Lyrics).map(|s| s.to_string())
                    })
                    .unwrap_or_default();
                all.insert(p.clone(), (key, lines(&text)));
            }
            if let Some(l) = hit(&all[&p].1, &q) {
                out.push((p, l));
                if out.len() >= 30 {
                    break;
                }
            }
        }
        out
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("glow-tidy-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(d.join("data")).unwrap();
        fs::create_dir_all(d.join("m/старое/диск")).unwrap();
        d
    }

    #[test]
    fn organize_and_undo() {
        let d = tmp("a");
        let (root, data) = (d.join("m"), d.join("data"));
        let old = root.join("старое/диск");
        for f in ["1.mp3", "2.mp3", "1.lrc", "cover.jpg"] {
            fs::write(old.join(f), f).unwrap();
        }
        fs::create_dir_all(root.join("Группа/2001 - Альбом")).unwrap();
        fs::write(root.join("Группа/2001 - Альбом/02 Два.mp3"), "чужой").unwrap();
        let s = |p: PathBuf| p.to_string_lossy().to_string();
        let moves = vec![
            (s(old.join("1.mp3")), s(root.join("Группа/2001 - Альбом/01 Раз.mp3"))),
            (s(old.join("2.mp3")), s(root.join("Группа/2001 - Альбом/02 Два.mp3"))),
            (s(old.join("1.mp3")), s(d.join("наружу.mp3"))),
            (s(old.join("2.mp3")), s(root.join("../вверх.mp3"))),
        ];
        let r = organize(&data, &root, &moves, |_| {}).unwrap();
        assert_eq!(r.done.len(), 1);
        assert_eq!(r.failed.len(), 3);
        // Занятое место не тронуто, спорный файл остался, обложка — тоже: альбом уехал не весь.
        assert_eq!(fs::read(root.join("Группа/2001 - Альбом/02 Два.mp3")).unwrap(), "чужой".as_bytes());
        assert!(old.join("2.mp3").is_file() && old.join("cover.jpg").is_file());
        assert!(root.join("Группа/2001 - Альбом/01 Раз.lrc").is_file());
        let u = undo(&data, &root);
        assert_eq!(u.done.len(), 1);
        assert_eq!(fs::read(old.join("1.mp3")).unwrap(), b"1.mp3");
        assert!(old.join("1.lrc").is_file());
        assert_eq!(fs::read(root.join("Группа/2001 - Альбом/02 Два.mp3")).unwrap(), "чужой".as_bytes());

        // Альбом целиком: обложка следом, пустые папки исчезли, отмена возвращает всё.
        let moves = vec![
            (s(old.join("1.mp3")), s(root.join("Новое/1.mp3"))),
            (s(old.join("2.mp3")), s(root.join("Новое/2.mp3"))),
        ];
        organize(&data, &root, &moves, |_| {}).unwrap();
        assert!(root.join("Новое/cover.jpg").is_file() && !root.join("старое").exists());
        assert_eq!(undo(&data, &root).done.len(), 2);
        assert!(old.join("cover.jpg").is_file() && !root.join("Новое").exists());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn find_line() {
        let l = lines("[ar:X]\n[00:01.00]Группа крови — на рукаве,\n[00:03.00]Мой порядковый номер");
        assert_eq!(hit(&l, "крови на рукаве").unwrap(), "Группа крови — на рукаве,");
        assert!(hit(&l, "рукаве мой порядковый").unwrap().contains(" / "));
        assert!(hit(&l, "рови на рукаве").is_none());
    }
}
