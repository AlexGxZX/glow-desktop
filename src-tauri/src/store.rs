//! Glow для ПК — store.rs (2.2.1): данные пользователя (оценки, избранное, история, плейлисты) пишутся по изменениям.
//!
//! `meta.json` — полный снимок, как и раньше: его читают и старые версии Glow. Рядом `meta.log` — журнал правок:
//! первая строка говорит, к какому снимку он относится, дальше по строке на правку. Строка дописывается и сразу
//! сбрасывается на диск, поэтому после отключения света теряется самое большее одна недописанная правка.
//! При запуске, при выходе и когда журнал вырос, правки вливаются в снимок.
//!
//! Защита: `copies/` хранит нетронутую копию всех данных до перехода на журнал и по копии за последние семь дней,
//! когда Glow запускали. Это обычные .glowbackup — открываются кнопкой «Восстановить» в настройках.

use indexmap::IndexMap;
use serde::Deserialize;
use serde_json::value::{to_raw_value, RawValue};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

type Raw = Box<RawValue>;
type Obj = IndexMap<String, Raw>;

/// Журнал больше этого вливается в снимок, не дожидаясь выхода.
const LOG_MAX: u64 = 4 * 1024 * 1024;
const DAYS: usize = 7;
const BEFORE: &str = "before-2.2.1.glowbackup";

/// Одна правка. Порядок применения — как у полей.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Patch {
    /// Разделы, которых больше нет.
    drop: Vec<String>,
    /// Разделы целиком.
    all: Obj,
    /// Ключи раздела: удалить, записать.
    del: IndexMap<String, Vec<String>>,
    set: IndexMap<String, Obj>,
    /// Списки строк: убрать значения.
    cut: IndexMap<String, Vec<String>>,
    /// Списки: дописать в конец и оставить не больше `keep` последних.
    push: IndexMap<String, Vec<Raw>>,
    keep: HashMap<String, usize>,
}

fn main_path(dir: &Path) -> PathBuf {
    dir.join("meta.json")
}
fn log_path(dir: &Path) -> PathBuf {
    dir.join("meta.log")
}
fn bak(p: &Path) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(".bak");
    s.into()
}
fn hash(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
fn bad<E: std::fmt::Display>(e: E) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, e.to_string())
}

/// Антивирус или индексатор Windows могут на миг держать файл: пробуем несколько раз.
fn rename(from: &Path, to: &Path) -> io::Result<()> {
    let mut n = 0;
    loop {
        match fs::rename(from, to) {
            Err(e) if n < 6 && e.kind() == io::ErrorKind::PermissionDenied => {
                n += 1;
                std::thread::sleep(std::time::Duration::from_millis(15 * n));
            }
            r => return r,
        }
    }
}

/// Записать файл целиком: либо останется прежний, либо будет новый.
pub fn write_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut t = path.as_os_str().to_owned();
    t.push(".tmp");
    let tmp = PathBuf::from(t);
    let mut f = File::create(&tmp)?;
    f.write_all(data)?;
    f.sync_all()?;
    drop(f);
    rename(&tmp, path)
}

fn read_obj(p: &Path) -> Option<(String, Obj)> {
    let s = fs::read_to_string(p).ok()?;
    let o = serde_json::from_str(&s).ok()?;
    Some((s, o))
}

/// Журнал: хэш снимка и правки до первой испорченной строки.
fn read_log(p: &Path) -> Option<(String, Vec<Patch>)> {
    #[derive(Deserialize)]
    struct Head {
        base: String,
    }
    let bytes = fs::read(p).ok()?;
    // Строка без перевода строки в конце не дописана.
    let end = bytes.iter().rposition(|b| *b == b'\n')?;
    let mut lines = bytes[..end].split(|b| *b == b'\n');
    let head: Head = serde_json::from_slice(lines.next()?).ok()?;
    let patches = lines.map_while(|l| serde_json::from_slice(l).ok());
    Some((head.base, patches.collect()))
}

fn section<T: serde::de::DeserializeOwned + Default>(o: &Obj, k: &str) -> T {
    o.get(k)
        .and_then(|v| serde_json::from_str(v.get()).ok())
        .unwrap_or_default()
}

fn apply(o: &mut Obj, patches: Vec<Patch>) -> io::Result<()> {
    // Разделы разбираем один раз на все правки, а не на каждую.
    let mut maps: HashMap<String, Obj> = HashMap::new();
    let mut lists: HashMap<String, Vec<Raw>> = HashMap::new();
    for p in patches {
        for k in p.drop.iter().chain(p.all.keys()) {
            maps.remove(k);
            lists.remove(k);
        }
        for k in &p.drop {
            o.shift_remove(k);
        }
        o.extend(p.all);
        for (k, keys) in p.del {
            let m = maps.entry(k.clone()).or_insert_with(|| section(o, &k));
            let gone: HashSet<String> = keys.into_iter().collect();
            m.retain(|x, _| !gone.contains(x));
        }
        for (k, vals) in p.set {
            maps.entry(k.clone())
                .or_insert_with(|| section(o, &k))
                .extend(vals);
        }
        for (k, vals) in p.cut {
            let l = lists.entry(k.clone()).or_insert_with(|| section(o, &k));
            let gone: HashSet<String> = vals.into_iter().collect();
            l.retain(|x| {
                serde_json::from_str::<String>(x.get()).map_or(true, |s| !gone.contains(&s))
            });
        }
        for (k, vals) in p.push {
            let l = lists.entry(k.clone()).or_insert_with(|| section(o, &k));
            l.extend(vals);
            if let Some(n) = p.keep.get(&k) {
                l.drain(..l.len().saturating_sub(*n));
            }
        }
    }
    for (k, m) in maps {
        o.insert(k, to_raw_value(&m).map_err(bad)?);
    }
    for (k, l) in lists {
        o.insert(k, to_raw_value(&l).map_err(bad)?);
    }
    Ok(())
}

struct Merged {
    text: String,
    obj: Obj,
    /// Снимок на диске отличается от `text`.
    dirty: bool,
    /// Сам снимок цел (иначе собрано из запасного).
    whole: bool,
}

fn merge(dir: &Path) -> Option<Merged> {
    let (main, log) = (main_path(dir), log_path(dir));
    let cur = read_log(&log);
    let had = main.exists();
    if let Some((text, mut obj)) = read_obj(&main) {
        // Журнал другого снимка уже влит (сбой посреди слияния) или устарел (данные писала старая версия).
        let p = match cur {
            Some((base, p)) if !p.is_empty() && base == hash(text.as_bytes()) => p,
            _ => {
                return Some(Merged {
                    text,
                    obj,
                    dirty: false,
                    whole: true,
                });
            }
        };
        let joined = apply(&mut obj, p).and_then(|_| serde_json::to_string(&obj).map_err(bad));
        return match joined {
            Ok(text) => Some(Merged {
                text,
                obj,
                dirty: true,
                whole: true,
            }),
            // Снимок цел в любом случае: лучше без последних правок, чем пусто.
            Err(_) => read_obj(&main).map(|(text, obj)| Merged {
                text,
                obj,
                dirty: false,
                whole: true,
            }),
        };
    }
    // Снимок испорчен: прошлый снимок, правки между ними и последние правки.
    let old = read_obj(&main.with_extension("json.bak"));
    if old.is_none() && (had || cur.is_none()) {
        return None;
    }
    let (text, mut obj) = old.unwrap_or_default();
    if let Some((base, p)) = read_log(&bak(&log)) {
        if base == hash(text.as_bytes()) {
            apply(&mut obj, p).ok()?;
        }
    }
    if let Some((_, p)) = cur {
        apply(&mut obj, p).ok()?;
    }
    let text = serde_json::to_string(&obj).ok()?;
    Some(Merged {
        text,
        obj,
        dirty: true,
        whole: false,
    })
}

fn save(dir: &Path, m: &Merged) -> io::Result<()> {
    let (main, log) = (main_path(dir), log_path(dir));
    // Испорченным снимком хороший запасной не затираем.
    if m.whole {
        fs::copy(&main, main.with_extension("json.bak"))?;
        fs::copy(&log, bak(&log))?;
    }
    write_atomic(&main, m.text.as_bytes())?;
    // Не удалился — не страшно: он относится к прошлому снимку и применён не будет.
    let _ = fs::remove_file(&log);
    Ok(())
}

/// Все данные с учётом журнала; заодно журнал вливается в снимок.
pub fn read(dir: &Path) -> Option<String> {
    let main = main_path(dir);
    let Some(m) = merge(dir) else {
        // Прочесть нечего, но файл есть: сохраним его, прежде чем кто-то запишет поверх.
        if fs::metadata(&main).map_or(false, |f| f.len() > 0) {
            let _ = fs::copy(
                &main,
                dir.join(format!("meta.broken-{}.json", crate::now_secs())),
            );
        }
        return None;
    };
    if m.dirty {
        if let Err(e) = save(dir, &m) {
            eprintln!("meta: снимок не обновлён: {e}");
        }
    } else {
        // Журнал не от этого снимка: убираем, иначе новые правки допишутся в него и пропадут.
        let log = log_path(dir);
        if log.exists() {
            let _ = rename(&log, &dir.join("meta.log.old"));
        }
    }
    Some(m.text)
}

/// Влить журнал в снимок (при выходе, перед резервной копией).
pub fn compact(dir: &Path) -> io::Result<()> {
    match log_path(dir).exists().then(|| merge(dir)).flatten() {
        Some(m) if m.dirty => save(dir, &m),
        _ => Ok(()),
    }
}

/// Дописать правку. Ошибка — правка не записана, журнал остался прежним.
pub fn append(dir: &Path, patch: &str) -> io::Result<()> {
    let _: Patch = serde_json::from_str(patch).map_err(bad)?;
    if patch.contains('\n') {
        return Err(bad("перевод строки в правке"));
    }
    let (main, log) = (main_path(dir), log_path(dir));
    let base = |main: &Path| match fs::read(main) {
        Ok(b) => Ok(hash(&b)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            // Самая первая правка новичка: журналу нужен снимок.
            write_atomic(main, b"{}")?;
            Ok(hash(b"{}"))
        }
        Err(e) => Err(e),
    };
    let mut f = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&log)?;
    let mut len = f.seek(SeekFrom::End(0))?;
    // Хвост без перевода строки — след обрыва: иначе новая правка склеится с ним и пропадёт.
    if len > 0 {
        let mut last = [0u8];
        f.seek(SeekFrom::End(-1))?;
        f.read_exact(&mut last)?;
        if last[0] != b'\n' {
            let mut all = Vec::new();
            f.seek(SeekFrom::Start(0))?;
            f.read_to_end(&mut all)?;
            len = all
                .iter()
                .rposition(|b| *b == b'\n')
                .map_or(0, |i| i as u64 + 1);
            f.set_len(len)?;
        }
    }
    let mut out = String::with_capacity(patch.len() + 96);
    if len == 0 {
        out = format!("{{\"base\":\"{}\"}}\n", base(&main)?);
    }
    out.push_str(patch);
    out.push('\n');
    f.seek(SeekFrom::Start(len))?;
    if let Err(e) = f.write_all(out.as_bytes()).and_then(|_| f.sync_data()) {
        let _ = f.set_len(len);
        return Err(e);
    }
    drop(f);
    if len + out.len() as u64 > LOG_MAX {
        let _ = compact(dir);
    }
    Ok(())
}

/// Записать данные целиком, без журнала: первый перенос и запасной путь.
pub fn write_whole(dir: &Path, text: &str) -> io::Result<()> {
    let _: Obj = serde_json::from_str(text).map_err(bad)?;
    let main = main_path(dir);
    if read_obj(&main).is_some() {
        compact(dir)?;
        fs::copy(&main, main.with_extension("json.bak"))?;
    }
    write_atomic(&main, text.as_bytes())?;
    let _ = fs::remove_file(log_path(dir));
    let _ = fs::remove_file(bak(&log_path(dir)));
    Ok(())
}

pub fn delete(dir: &Path) {
    let (main, log) = (main_path(dir), log_path(dir));
    for p in [bak(&log), log, main.with_extension("json.bak"), main] {
        let _ = fs::remove_file(p);
    }
}

/// Сверка с тем, что показывает интерфейс: раздел → [сколько записей, сумма чисел]. Считается с диска.
pub fn digest(dir: &Path) -> Option<HashMap<String, [f64; 2]>> {
    let m = merge(dir)?;
    let mut out = HashMap::new();
    for (k, v) in &m.obj {
        let one = match v.get().as_bytes().first() {
            Some(b'{') => {
                let o: Obj = section(&m.obj, k);
                let sum = if ["plays", "last", "ratings"].contains(&&**k) {
                    o.values().filter_map(|x| x.get().parse::<f64>().ok()).sum()
                } else {
                    0.0
                };
                [o.len() as f64, sum]
            }
            Some(b'[') if k == "history" => {
                #[derive(Deserialize)]
                struct H {
                    #[serde(default)]
                    t: f64,
                }
                let l: Vec<H> = section(&m.obj, k);
                [l.len() as f64, l.iter().map(|h| h.t).sum()]
            }
            Some(b'[') => [section::<Vec<Raw>>(&m.obj, k).len() as f64, 0.0],
            _ => continue,
        };
        out.insert(k.clone(), one);
    }
    Some(out)
}

/// .glowbackup из готовых текстов.
fn backup_doc(data: &IndexMap<&str, String>) -> io::Result<Vec<u8>> {
    let doc = serde_json::json!({ "format": "glowbackup", "version": env!("CARGO_PKG_VERSION"), "data": data });
    serde_json::to_vec(&doc).map_err(bad)
}

/// Копия всех данных до перехода на журнал: делается один раз, не удаляется никогда.
/// false — копии нет, значит журнал включать нельзя.
pub fn keep_before(dir: &Path, keys: &[&'static str]) -> bool {
    let to = dir.join("copies").join(BEFORE);
    if to.exists() || !main_path(dir).exists() {
        return true;
    }
    let mut data = IndexMap::new();
    for k in keys {
        if let Ok(s) = fs::read_to_string(dir.join(format!("{k}.json"))) {
            data.insert(*k, s);
        }
    }
    let run = || -> io::Result<()> {
        let doc = backup_doc(&data)?;
        fs::create_dir_all(dir.join("copies"))?;
        write_atomic(&to, &doc)?;
        // Прочитали обратно и сравнили: копия, которую не проверили, — не копия.
        if fs::read(&to)? != doc {
            let _ = fs::remove_file(&to);
            return Err(bad("копия не совпала"));
        }
        Ok(())
    };
    run()
        .map_err(|e| eprintln!("meta: копия до переноса: {e}"))
        .is_ok()
}

/// Копия за сегодня (номер дня от 1970 года); хранятся последние семь.
pub fn keep_daily(dir: &Path, meta: &str, day: u64) -> io::Result<()> {
    let copies = dir.join("copies");
    let to = copies.join(format!("day-{day}.glowbackup"));
    if to.exists() || meta.len() < 3 {
        return Ok(());
    }
    fs::create_dir_all(&copies)?;
    write_atomic(
        &to,
        &backup_doc(&IndexMap::from([("meta", meta.to_string())]))?,
    )?;
    let mut all: Vec<(u64, PathBuf)> = fs::read_dir(&copies)?
        .filter_map(|e| {
            let p = e.ok()?.path();
            let n = p
                .file_name()?
                .to_str()?
                .strip_prefix("day-")?
                .strip_suffix(".glowbackup")?
                .parse()
                .ok()?;
            Some((n, p))
        })
        .collect();
    all.sort();
    let extra = all.len().saturating_sub(DAYS);
    for (_, p) in all.drain(..extra) {
        let _ = fs::remove_file(p);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    struct Dir(PathBuf);
    impl Dir {
        fn new(n: &str) -> Self {
            let p = std::env::temp_dir().join(format!("glow-store-{n}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(&p).unwrap();
            Dir(p)
        }
        fn val(&self) -> Value {
            serde_json::from_str(&merge(&self.0).unwrap().text).unwrap()
        }
        fn copy(&self, n: &str) -> Dir {
            let d = Dir::new(n);
            for e in fs::read_dir(&self.0).unwrap().flatten() {
                if e.path().is_file() {
                    fs::copy(e.path(), d.0.join(e.file_name())).unwrap();
                }
            }
            d
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    const START: &str = r#"{"favorites":["a","b"],"ratings":{"z":1,"a":5},"plays":{"a":3},"history":[{"p":"a","t":1}],"playlists":[{"id":"1","tracks":["a"]}],"listenSec":1.5}"#;
    fn rate(n: usize) -> String {
        json!({ "set": { "ratings": { format!("k{n}"): n } }, "push": { "history": [{ "p": "x", "t": n }] }, "keep": { "history": 5000 } }).to_string()
    }

    #[test]
    fn patches_change_only_what_they_say() {
        let d = Dir::new("ops");
        fs::write(main_path(&d.0), START).unwrap();
        append(&d.0, r#"{"set":{"ratings":{"b":4},"tags":{"q":"w"}},"del":{"ratings":["a","нет"]},"cut":{"favorites":["a"]},"push":{"favorites":["c"],"history":[{"p":"b","t":2}]},"keep":{"history":1},"all":{"playlists":[]},"drop":["listenSec"]}"#).unwrap();
        let want = json!({"favorites":["b","c"],"ratings":{"z":1,"b":4},"plays":{"a":3},"history":[{"p":"b","t":2}],"playlists":[],"tags":{"q":"w"}});
        assert_eq!(d.val(), want);
        assert_eq!(
            fs::read_to_string(main_path(&d.0)).unwrap(),
            START,
            "снимок не тронут"
        );
        compact(&d.0).unwrap();
        assert!(!log_path(&d.0).exists());
        assert_eq!(
            serde_json::from_str::<Value>(&fs::read_to_string(main_path(&d.0)).unwrap()).unwrap(),
            want
        );
        assert!(append(&d.0, "{\"set\":").is_err());
        assert!(append(&d.0, "{\"set\":\n{}}").is_err());
        assert_eq!(d.val(), want);
    }

    #[test]
    fn torn_log_keeps_everything_before_the_tear() {
        let d = Dir::new("torn");
        fs::write(main_path(&d.0), START).unwrap();
        let mut ends = vec![];
        for n in 1..=4 {
            append(&d.0, &rate(n)).unwrap();
            ends.push(fs::metadata(log_path(&d.0)).unwrap().len() as usize);
        }
        let full = fs::read(log_path(&d.0)).unwrap();
        for cut in 0..=full.len() {
            // Обрыв на любом байте; вторая половина случаев — хвост из нулей, как бывает после сбоя питания.
            for zeros in [0, 64] {
                let mut b = full[..cut].to_vec();
                b.extend(std::iter::repeat(0u8).take(zeros));
                fs::write(log_path(&d.0), &b).unwrap();
                let whole = ends.iter().filter(|e| **e <= cut).count();
                let v = d.val();
                assert_eq!(
                    v["history"].as_array().unwrap().len(),
                    1 + whole,
                    "обрыв на {cut}"
                );
                // После обрыва новые правки не теряются.
                append(&d.0, &rate(9)).unwrap();
                assert_eq!(d.val()["ratings"]["k9"], 9, "после обрыва на {cut}");
                assert_eq!(d.val()["history"].as_array().unwrap().len(), 2 + whole);
            }
        }
    }

    #[test]
    fn crash_at_any_step_of_compaction() {
        let d = Dir::new("crash");
        fs::write(main_path(&d.0), START).unwrap();
        for n in 1..=3 {
            append(&d.0, &rate(n)).unwrap();
        }
        let want = d.val();
        let old_log = fs::read(log_path(&d.0)).unwrap();
        // Недописанный временный файл.
        fs::write(d.0.join("meta.json.tmp"), "{\"fav").unwrap();
        assert_eq!(d.val(), want);
        compact(&d.0).unwrap();
        // Снимок уже новый, а журнал удалить не успели: дважды не применяется.
        fs::write(log_path(&d.0), &old_log).unwrap();
        assert_eq!(d.val(), want);
        append(&d.0, &rate(7)).unwrap_or(());
        fs::remove_file(log_path(&d.0)).unwrap();
        append(&d.0, &rate(8)).unwrap();
        let want = d.val();
        // Снимок испорчен: собирается из запасного и двух журналов.
        for junk in ["", "{\"favorites\":[", "\0\0\0\0"] {
            let e = d.copy("crash2");
            fs::write(main_path(&e.0), junk).unwrap();
            assert_eq!(e.val(), want);
            assert_eq!(
                serde_json::from_str::<Value>(&read(&e.0).unwrap()).unwrap(),
                want
            );
            assert_eq!(e.val(), want);
        }
    }

    #[test]
    fn stale_log_does_not_spoil_newer_data() {
        let d = Dir::new("stale");
        fs::write(main_path(&d.0), START).unwrap();
        append(&d.0, r#"{"set":{"ratings":{"a":1}}}"#).unwrap();
        // Откатились на 2.2, поставили другую оценку, вернулись.
        fs::write(main_path(&d.0), START.replace("\"a\":5", "\"a\":2")).unwrap();
        assert_eq!(d.val()["ratings"]["a"], 2);
        // И дальше журнал снова работает.
        read(&d.0);
        append(&d.0, r#"{"set":{"ratings":{"a":3}}}"#).unwrap();
        assert_eq!(d.val()["ratings"]["a"], 3);
    }

    #[test]
    fn first_run_whole_write_and_copies() {
        let d = Dir::new("first");
        assert!(read(&d.0).is_none());
        assert!(keep_before(&d.0, &["settings", "meta"]));
        append(&d.0, &rate(1)).unwrap();
        assert_eq!(d.val()["ratings"]["k1"], 1);
        write_whole(&d.0, START).unwrap();
        assert_eq!(d.val()["ratings"]["a"], 5);
        assert!(write_whole(&d.0, "{\"a\":").is_err());
        assert_eq!(d.val()["ratings"]["a"], 5);
        assert!(keep_before(&d.0, &["settings", "meta"]));
        let doc: Value =
            serde_json::from_slice(&fs::read(d.0.join("copies").join(BEFORE)).unwrap()).unwrap();
        assert_eq!(doc["data"]["meta"], START);
        write_whole(&d.0, "{\"plays\":{}}").unwrap();
        assert!(keep_before(&d.0, &["meta"]));
        let again: Value =
            serde_json::from_slice(&fs::read(d.0.join("copies").join(BEFORE)).unwrap()).unwrap();
        assert_eq!(again, doc, "первая копия не меняется");
        for day in 100..112 {
            keep_daily(&d.0, START, day).unwrap();
        }
        let n = fs::read_dir(d.0.join("copies")).unwrap().count();
        assert_eq!(n, DAYS + 1);
        assert!(d.0.join("copies/day-111.glowbackup").exists());
        let dg = digest(&d.0).unwrap();
        assert_eq!(dg["plays"], [0.0, 0.0]);
        write_whole(&d.0, START).unwrap();
        let dg = digest(&d.0).unwrap();
        assert_eq!(
            (dg["ratings"], dg["history"], dg["favorites"]),
            ([2.0, 6.0], [1.0, 1.0], [2.0, 0.0])
        );
        delete(&d.0);
        assert!(read(&d.0).is_none());
    }

    #[test]
    fn unreadable_file_is_set_aside() {
        let d = Dir::new("broken");
        fs::write(main_path(&d.0), "мусор").unwrap();
        assert!(read(&d.0).is_none());
        assert!(fs::read_dir(&d.0)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with("meta.broken-")));
    }

    /// Правки, которые сделал настоящий интерфейс (tests/unit/store.test.js пишет их сюда): итог обязан совпасть.
    #[test]
    fn same_result_as_interface() {
        let Ok(s) = fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../tests/unit/fixtures/store.json"
        )) else {
            panic!("нет tests/unit/fixtures/store.json");
        };
        let v: Value = serde_json::from_str(&s).unwrap();
        let d = Dir::new("same");
        fs::write(main_path(&d.0), v["start"].to_string()).unwrap();
        for (i, step) in v["steps"].as_array().unwrap().iter().enumerate() {
            append(&d.0, &step["patch"].to_string()).unwrap();
            assert_eq!(d.val(), step["meta"], "шаг {i}");
            if i % 7 == 6 {
                read(&d.0);
            }
        }
    }
}
