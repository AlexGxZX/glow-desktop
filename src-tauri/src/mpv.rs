//! 1.31: libmpv — видео, которые WebView2 не открывает (AVI, HEVC, WMV, MPEG, старые MKV…).
//! libmpv-2.dll (сборка zhongfly, LGPL) грузится во время работы: без неё Glow собирается
//! и работает как раньше, просто такие видео не показываются.
//! Картинка: mpv рисует в своём дочернем окне главного окна (--wid), окно опущено под WebView2,
//! а страница над кадром прозрачная (как оверлей из 1.24). Звук обычно идёт из звукового ядра
//! Glow (aid=no) — эквалайзер и «Чёткие диалоги» работают, кадр подстраивает video.js.

use serde::Serialize;
use serde_json::{json, Value};
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const FMT_NONE: c_int = 0;
const FMT_STRING: c_int = 1;
const FMT_FLAG: c_int = 3;
const FMT_INT64: c_int = 4;
const FMT_DOUBLE: c_int = 5;

const EV_SHUTDOWN: c_int = 1;
const EV_END_FILE: c_int = 7;
const EV_FILE_LOADED: c_int = 8;
const EV_VIDEO_RECONFIG: c_int = 17;
const EV_PLAYBACK_RESTART: c_int = 21;
const EV_PROPERTY_CHANGE: c_int = 22;

const END_EOF: c_int = 0;
const END_ERROR: c_int = 4;

#[repr(C)]
struct Event {
    id: c_int,
    error: c_int,
    reply: u64,
    data: *mut c_void,
}

#[repr(C)]
struct EvProp {
    name: *const c_char,
    format: c_int,
    data: *mut c_void,
}

#[repr(C)]
struct EvEnd {
    reason: c_int,
    error: c_int,
}

type Handle = *mut c_void;

struct Api {
    create: unsafe extern "C" fn() -> Handle,
    initialize: unsafe extern "C" fn(Handle) -> c_int,
    set_option_string: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    set_property_string: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    get_property: unsafe extern "C" fn(Handle, *const c_char, c_int, *mut c_void) -> c_int,
    command: unsafe extern "C" fn(Handle, *const *const c_char) -> c_int,
    observe_property: unsafe extern "C" fn(Handle, u64, *const c_char, c_int) -> c_int,
    wait_event: unsafe extern "C" fn(Handle, f64) -> *mut Event,
    wakeup: unsafe extern "C" fn(Handle),
    terminate_destroy: unsafe extern "C" fn(Handle),
    error_string: unsafe extern "C" fn(c_int) -> *const c_char,
}

/// Где лежит libmpv: `GLOW_LIBMPV`, папка `mpv` рядом с Glow (установщик), рядом с Glow, иначе PATH.
fn candidates() -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Some(p) = std::env::var_os("GLOW_LIBMPV") {
        v.push(PathBuf::from(p));
    }
    if let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
    {
        v.push(dir.join("mpv").join("libmpv-2.dll"));
        v.push(dir.join("libmpv-2.dll"));
    }
    v.push(PathBuf::from("libmpv-2.dll"));
    v
}

#[cfg(windows)]
fn load() -> Result<Api, String> {
    use windows::core::{HSTRING, PCSTR};
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::LibraryLoader::{
        GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_FLAGS, LOAD_WITH_ALTERED_SEARCH_PATH,
    };
    let mut last = String::from("libmpv-2.dll не найдена");
    for p in candidates() {
        let abs = p.is_absolute();
        if abs && !p.is_file() {
            continue;
        }
        // Абсолютный путь: зависимости ищутся рядом с самой DLL.
        let flags = if abs {
            LOAD_WITH_ALTERED_SEARCH_PATH
        } else {
            LOAD_LIBRARY_FLAGS(0)
        };
        let m = match unsafe {
            LoadLibraryExW(&HSTRING::from(p.as_os_str()), HANDLE::default(), flags)
        } {
            Ok(m) => m,
            Err(e) => {
                last = format!("{}: {e}", p.display());
                continue;
            }
        };
        macro_rules! sym {
            ($name:literal) => {{
                let f = unsafe { GetProcAddress(m, PCSTR(concat!($name, "\0").as_ptr())) };
                match f {
                    // SAFETY: сигнатуры — из mpv/client.h (API 2.x).
                    Some(f) => unsafe { std::mem::transmute(f) },
                    None => return Err(format!("в libmpv нет {}", $name)),
                }
            }};
        }
        return Ok(Api {
            create: sym!("mpv_create"),
            initialize: sym!("mpv_initialize"),
            set_option_string: sym!("mpv_set_option_string"),
            set_property_string: sym!("mpv_set_property_string"),
            get_property: sym!("mpv_get_property"),
            command: sym!("mpv_command"),
            observe_property: sym!("mpv_observe_property"),
            wait_event: sym!("mpv_wait_event"),
            wakeup: sym!("mpv_wakeup"),
            terminate_destroy: sym!("mpv_terminate_destroy"),
            error_string: sym!("mpv_error_string"),
        });
    }
    Err(last)
}

#[cfg(not(windows))]
fn load() -> Result<Api, String> {
    let _ = candidates();
    Err("libmpv подключается только в Windows".into())
}

fn api() -> Result<&'static Api, String> {
    static API: OnceLock<Result<Api, String>> = OnceLock::new();
    API.get_or_init(load).as_ref().map_err(|e| e.clone())
}

fn cs(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap_or_default()
}

fn err_text(a: &Api, code: c_int) -> String {
    let p = unsafe { (a.error_string)(code) };
    if p.is_null() {
        format!("код {code}")
    } else {
        unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned()
    }
}

/// Сам плеер mpv. Вызовы API идут под `alive`: поток событий уничтожает mpv под тем же замком.
struct Player {
    h: usize,
    gen: u64,
    alive: Arc<Mutex<bool>>,
}

impl Player {
    fn with<R>(&self, f: impl FnOnce(&Api, Handle) -> R) -> Option<R> {
        let a = api().ok()?;
        let g = self.alive.lock().unwrap();
        if !*g {
            return None;
        }
        Some(f(a, self.h as Handle))
    }
}

static CUR: Mutex<Option<Player>> = Mutex::new(None);
static GEN: AtomicU64 = AtomicU64::new(0);

fn set_opt(a: &Api, h: Handle, k: &str, v: &str) {
    let (k, v) = (cs(k), cs(v));
    unsafe { (a.set_option_string)(h, k.as_ptr(), v.as_ptr()) };
}

fn command(a: &Api, h: Handle, args: &[&str]) -> Result<(), String> {
    let owned: Vec<CString> = args.iter().map(|s| cs(s)).collect();
    let mut ptrs: Vec<*const c_char> = owned.iter().map(|c| c.as_ptr()).collect();
    ptrs.push(std::ptr::null());
    let r = unsafe { (a.command)(h, ptrs.as_ptr()) };
    if r < 0 {
        Err(err_text(a, r))
    } else {
        Ok(())
    }
}

fn get_f64(a: &Api, h: Handle, name: &str) -> Option<f64> {
    let n = cs(name);
    let mut v = 0f64;
    let r =
        unsafe { (a.get_property)(h, n.as_ptr(), FMT_DOUBLE, &mut v as *mut f64 as *mut c_void) };
    (r >= 0).then_some(v)
}

/// Создать mpv с общими настройками: без своих клавиш, OSD, конфигов и субтитров (их рисует Glow).
fn create(a: &Api, opts: &[(&str, String)]) -> Result<Handle, String> {
    let h = unsafe { (a.create)() };
    if h.is_null() {
        return Err("mpv_create не удался".into());
    }
    for (k, v) in [
        ("config", "no"),
        ("terminal", "no"),
        ("input-default-bindings", "no"),
        ("input-vo-keyboard", "no"),
        ("input-cursor", "no"),
        ("cursor-autohide", "no"),
        ("osc", "no"),
        ("osd-level", "0"),
        ("ytdl", "no"),
        ("load-scripts", "no"),
        ("sub-auto", "no"),
        ("sid", "no"),
        ("audio-display", "no"),
        ("hwdec", "auto-safe"),
        ("keep-open", "yes"),
        ("hr-seek", "yes"),
        ("volume-max", "100"),
    ] {
        set_opt(a, h, k, v);
    }
    for (k, v) in opts {
        set_opt(a, h, k, v);
    }
    let r = unsafe { (a.initialize)(h) };
    if r < 0 {
        unsafe { (a.terminate_destroy)(h) };
        return Err(err_text(a, r));
    }
    Ok(h)
}

#[cfg(windows)]
fn main_hwnd(app: &AppHandle) -> Option<isize> {
    let w = app.get_webview_window("main")?;
    let raw = w.hwnd().ok()?;
    Some(raw.0 as isize)
}

#[cfg(not(windows))]
fn main_hwnd(_app: &AppHandle) -> Option<isize> {
    None
}

/// Окна mpv в главном окне — под WebView2 (иначе кадр закрыл бы весь интерфейс).
#[cfg(windows)]
fn sink(parent: isize) {
    use windows::core::w;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, SetWindowPos, HWND_BOTTOM, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE,
    };
    let parent = HWND(parent as _);
    let mut after = HWND::default();
    for _ in 0..8 {
        let Ok(c) = (unsafe { FindWindowExW(parent, after, w!("mpv"), None) }) else {
            break;
        };
        if c.0.is_null() {
            break;
        }
        let _ = unsafe {
            SetWindowPos(
                c,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
            )
        };
        after = c;
    }
}

#[cfg(not(windows))]
fn sink(_parent: isize) {}

/// Есть ли libmpv. Ok — путь не важен, Err — почему нет.
#[tauri::command]
pub async fn mpv_check() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| api().map(|_| true))
        .await
        .map_err(|e| e.to_string())?
}

/// Открыть видео. `audio` — звук из mpv (ядро Glow дорожку не читает), иначе только картинка.
/// Возвращает номер сеанса: события `mpv-ev` с другим номером — от прошлого видео.
#[tauri::command]
pub async fn mpv_open(
    app: AppHandle,
    path: String,
    start: f64,
    audio: bool,
    volume: f64,
    opts: Option<Vec<(String, String)>>,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        open(app, path, start, audio, volume, opts.unwrap_or_default())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn open(
    app: AppHandle,
    path: String,
    start: f64,
    audio: bool,
    volume: f64,
    extra: Vec<(String, String)>,
) -> Result<u64, String> {
    let a = api()?;
    close();
    let parent = main_hwnd(&app).ok_or("нет главного окна")?;
    let mut opts: Vec<(&str, String)> = vec![
        ("wid", parent.to_string()),
        ("force-window", "no".into()),
        ("pause", "yes".into()),
        ("aid", if audio { "auto".into() } else { "no".into() }),
        ("volume", format!("{:.1}", (volume.clamp(0.0, 1.0) * 100.0))),
        ("screenshot-jpeg-quality", "88".into()),
    ];
    if start > 0.0 {
        opts.push(("start", format!("{start:.3}")));
    }
    for (k, v) in &extra {
        opts.push((k.as_str(), v.clone()));
    }
    let h = create(a, &opts)?;
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    for (i, (n, f)) in [
        ("time-pos", FMT_DOUBLE),
        ("duration", FMT_DOUBLE),
        ("pause", FMT_FLAG),
        ("dwidth", FMT_INT64),
        ("dheight", FMT_INT64),
        ("eof-reached", FMT_FLAG),
        ("paused-for-cache", FMT_FLAG),
        ("container-fps", FMT_DOUBLE),
        ("video-codec", FMT_STRING),
    ]
    .iter()
    .enumerate()
    {
        let c = cs(n);
        unsafe { (a.observe_property)(h, i as u64 + 1, c.as_ptr(), *f) };
    }
    let alive = Arc::new(Mutex::new(true));
    let p = Player {
        h: h as usize,
        gen,
        alive: alive.clone(),
    };
    if let Err(e) = command(a, h, &["loadfile", &path]) {
        *alive.lock().unwrap() = false;
        unsafe { (a.terminate_destroy)(h) };
        return Err(e);
    }
    *CUR.lock().unwrap() = Some(p);
    let hh = h as usize;
    std::thread::Builder::new()
        .name("glow-mpv".into())
        .spawn(move || events(app, hh, gen, alive, parent))
        .map_err(|e| e.to_string())?;
    Ok(gen)
}

/// Поток событий mpv → `mpv-ev` {gen, k, …}. Время шлётся не чаще 10 раз в секунду.
fn events(app: AppHandle, h: usize, gen: u64, alive: Arc<Mutex<bool>>, parent: isize) {
    let Ok(a) = api() else { return };
    let h = h as Handle;
    let mut last_t = Instant::now() - Duration::from_secs(1);
    let emit = |v: Value| {
        let _ = app.emit("mpv-ev", v);
    };
    loop {
        if !*alive.lock().unwrap() {
            break;
        }
        let e = unsafe { &*(a.wait_event)(h, 0.5) };
        match e.id {
            EV_SHUTDOWN => break,
            EV_FILE_LOADED => {
                let d = get_f64(a, h, "duration").unwrap_or(0.0);
                emit(json!({ "gen": gen, "k": "loaded", "duration": d }));
            }
            EV_VIDEO_RECONFIG => {
                sink(parent);
                emit(json!({ "gen": gen, "k": "vconf" }));
            }
            EV_PLAYBACK_RESTART => emit(json!({ "gen": gen, "k": "restart" })),
            EV_END_FILE if !e.data.is_null() => {
                let end = unsafe { &*(e.data as *const EvEnd) };
                if end.reason == END_ERROR {
                    emit(json!({ "gen": gen, "k": "error", "error": err_text(a, end.error) }));
                } else if end.reason == END_EOF {
                    emit(json!({ "gen": gen, "k": "ended" }));
                }
            }
            EV_PROPERTY_CHANGE if !e.data.is_null() => {
                let p = unsafe { &*(e.data as *const EvProp) };
                let name = unsafe { CStr::from_ptr(p.name) }.to_string_lossy();
                let v = unsafe {
                    match p.format {
                        FMT_DOUBLE if !p.data.is_null() => json!(*(p.data as *const f64)),
                        FMT_FLAG if !p.data.is_null() => json!(*(p.data as *const c_int) != 0),
                        FMT_INT64 if !p.data.is_null() => json!(*(p.data as *const i64)),
                        FMT_STRING if !p.data.is_null() => {
                            let s = *(p.data as *const *const c_char);
                            if s.is_null() {
                                Value::Null
                            } else {
                                json!(CStr::from_ptr(s).to_string_lossy())
                            }
                        }
                        FMT_NONE => Value::Null,
                        _ => Value::Null,
                    }
                };
                if name == "time-pos" {
                    if last_t.elapsed() < Duration::from_millis(100) {
                        continue;
                    }
                    last_t = Instant::now();
                }
                emit(json!({ "gen": gen, "k": "p", "n": name, "v": v }));
            }
            _ => {}
        }
    }
    // Уничтожаем здесь: mpv_wait_event и mpv_terminate_destroy — из одного потока.
    let mut g = alive.lock().unwrap();
    if *g {
        *g = false;
    }
    unsafe { (a.terminate_destroy)(h) };
    drop(g);
}

/// Закрыть видео mpv (окно mpv исчезает вместе с ним). `gen` — только этот сеанс:
/// закрытие старого видео не должно задеть уже открытое новое.
fn close_gen(gen: Option<u64>) {
    let p = {
        let mut g = CUR.lock().unwrap();
        if gen.map_or(true, |n| g.as_ref().map_or(false, |p| p.gen == n)) {
            g.take()
        } else {
            None
        }
    };
    if let Some(p) = p {
        let a = match api() {
            Ok(a) => a,
            Err(_) => return,
        };
        let mut g = p.alive.lock().unwrap();
        if *g {
            *g = false;
            // Поток событий проснётся, увидит alive=false и уничтожит mpv.
            unsafe { (a.wakeup)(p.h as Handle) };
        }
    }
}

fn close() {
    close_gen(None);
}

#[tauri::command]
pub async fn mpv_close(gen: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || close_gen(Some(gen))).await;
}

fn with_cur<R>(gen: u64, f: impl FnOnce(&Api, Handle) -> R) -> Result<R, String> {
    let g = CUR.lock().unwrap();
    let p = g
        .as_ref()
        .filter(|p| p.gen == gen)
        .ok_or("видео mpv закрыто")?;
    p.with(f).ok_or_else(|| "видео mpv закрыто".to_string())
}

/// Команда mpv: ["seek", "12.5", "absolute+exact"], ["frame-step"] и т. п.
#[tauri::command]
pub async fn mpv_cmd(gen: u64, args: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_cur(gen, |a, h| {
            let v: Vec<&str> = args.iter().map(String::as_str).collect();
            command(a, h, &v)
        })?
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Свойства mpv строками: pause, speed, volume, aid, video-margin-ratio-*, panscan, keepaspect…
#[tauri::command]
pub async fn mpv_set(app: AppHandle, gen: u64, props: Vec<(String, String)>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_cur(gen, |a, h| {
            for (k, v) in &props {
                let (k, v) = (cs(k), cs(v));
                unsafe { (a.set_property_string)(h, k.as_ptr(), v.as_ptr()) };
            }
        })?;
        if let Some(p) = main_hwnd(&app) {
            sink(p);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn temp_jpg(tag: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "glow-mpv-{tag}-{}-{}.jpg",
        std::process::id(),
        GEN.load(Ordering::SeqCst)
    ))
}

/// Текущий кадр в JPEG (обложка из кадра, открытка, свечение).
#[tauri::command]
pub async fn mpv_shot(gen: u64) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let f = temp_jpg("shot");
        let fs = f.to_string_lossy().into_owned();
        with_cur(gen, |a, h| {
            command(a, h, &["screenshot-to-file", &fs, "video"])
        })??;
        let b = std::fs::read(&f).map_err(|e| e.to_string());
        let _ = std::fs::remove_file(&f);
        b
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct Thumb {
    jpg: Vec<u8>,
    duration: f64,
}

/// Обложка для списка «Видео» без окна: отдельный mpv пишет один кадр в JPEG (vo=image).
#[tauri::command]
pub async fn mpv_thumb(path: String, width: u32) -> Result<Thumb, String> {
    tauri::async_runtime::spawn_blocking(move || thumb(&path, width))
        .await
        .map_err(|e| e.to_string())?
}

fn thumb(path: &str, width: u32) -> Result<Thumb, String> {
    let a = api()?;
    let dir = std::env::temp_dir().join(format!(
        "glow-mpv-thumb-{}-{}",
        std::process::id(),
        GEN.fetch_add(1, Ordering::SeqCst)
    ));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let h = create(
        a,
        &[
            ("vo", "image".into()),
            ("vo-image-format", "jpg".into()),
            ("vo-image-jpeg-quality", "86".into()),
            ("vo-image-outdir", dir.to_string_lossy().into_owned()),
            ("frames", "1".into()),
            ("aid", "no".into()),
            ("hwdec", "no".into()),
            ("keep-open", "no".into()),
            ("start", "10%".into()),
            ("vf", format!("scale=w={}:h=-2", width.clamp(64, 1920))),
        ],
    )?;
    let mut duration = 0.0;
    let res = (|| {
        command(a, h, &["loadfile", path])?;
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(15) {
            let e = unsafe { &*(a.wait_event)(h, 0.5) };
            match e.id {
                EV_FILE_LOADED => duration = get_f64(a, h, "duration").unwrap_or(0.0),
                EV_END_FILE => {
                    if !e.data.is_null() {
                        let end = unsafe { &*(e.data as *const EvEnd) };
                        if end.reason == END_ERROR {
                            return Err(err_text(a, end.error));
                        }
                    }
                    return Ok(());
                }
                EV_SHUTDOWN => return Ok(()),
                _ => {}
            }
        }
        Err("mpv не успел за 15 с".to_string())
    })();
    unsafe { (a.terminate_destroy)(h) };
    let jpg = std::fs::read_dir(&dir)
        .ok()
        .and_then(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.path())
                .find(|p| p.is_file())
        })
        .and_then(|p| std::fs::read(p).ok());
    let _ = std::fs::remove_dir_all(&dir);
    res?;
    Ok(Thumb {
        jpg: jpg.ok_or("кадр не получился")?,
        duration,
    })
}
