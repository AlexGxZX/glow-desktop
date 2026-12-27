//! «За пределами окна» (2.4): живые обои и заставка. Обе — страница `src/out.html` в отдельных окнах, что в них
//! показывать, присылает главное окно (`out_state`). То же состояние читают подсветка (lights.rs) и виджет OBS (obs.rs).
//!
//! Обои живут за значками рабочего стола. Пока стол закрыт развёрнутым окном или игрой, страница спит
//! и видеокарту не занимает. Перезапуск Проводника и смену экранов обои переживают сами.
//!
//! Заставка появляется, когда компьютер оставили в покое, и никогда — поверх игры, фильма или показа слайдов.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::audio::vis::{Analyzer, VisFrame};

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

// ================= Что играет =================

struct Now {
    ver: u64,
    doc: Value,
    at: Instant,
}
static NOW: Mutex<Option<Now>> = Mutex::new(None);
static CHANGED: Condvar = Condvar::new();
static VIS: Mutex<Option<HashMap<String, Analyzer>>> = Mutex::new(None);

fn aged(n: &Now) -> Value {
    let mut v = n.doc.clone();
    v["v"] = json!(n.ver);
    // Сколько миллисекунд назад снято время песни: страница досчитывает сама.
    v["age"] = json!(n.at.elapsed().as_millis() as u64);
    v
}

/// Дождаться состояния новее `since`; по истечении `max` — отдать то, что есть.
pub fn wait(since: u64, max: Duration, go: &dyn Fn() -> bool) -> Value {
    let end = Instant::now() + max;
    let mut g = lock(&NOW);
    loop {
        let left = end.saturating_duration_since(Instant::now());
        match &*g {
            Some(n) if n.ver != since || left.is_zero() || !go() => return aged(n),
            None if left.is_zero() || !go() => return json!({ "v": 0 }),
            _ => {}
        }
        g = CHANGED.wait_timeout(g, left).unwrap_or_else(|e| e.into_inner()).0;
    }
}
pub fn wake() {
    CHANGED.notify_all();
}
pub fn cover() -> Option<String> {
    let g = lock(&NOW);
    g.as_ref()?.doc["cover"].as_str().filter(|c| !c.is_empty()).map(String::from)
}

fn ours(label: &str) -> bool {
    label.starts_with("wall") || label.starts_with("saver")
}

#[tauri::command]
pub fn out_state(app: AppHandle, doc: Value) {
    crate::lights::colors(&doc);
    let v = {
        let mut g = lock(&NOW);
        let ver = g.as_ref().map_or(1, |n| n.ver + 1);
        let n = Now { ver, doc, at: Instant::now() };
        let v = aged(&n);
        *g = Some(n);
        v
    };
    CHANGED.notify_all();
    for l in app.webview_windows().keys().filter(|l| ours(l)) {
        let _ = app.emit_to(l.as_str(), "out", &v);
    }
}

/// Окно загрузилось и просит то, что надо показать.
#[tauri::command]
pub fn out_last() -> Option<Value> {
    lock(&NOW).as_ref().map(aged)
}

/// Кадр анализа звука. У каждого окна своё сглаживание: они спрашивают с разной частотой.
#[tauri::command]
pub fn out_vis(window: WebviewWindow) -> VisFrame {
    let mut g = lock(&VIS);
    let a = g.get_or_insert_default().entry(window.label().to_string()).or_insert_with(Analyzer::new);
    match crate::audio::tap() {
        Some((snap, rate)) => a.frame(&snap, rate),
        None => {
            a.reset();
            VisFrame { rate: 48_000, ..Default::default() }
        }
    }
}

// ================= Настройки и окна =================

#[derive(Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Config {
    wall: bool,
    /// На всех экранах или только на главном.
    all: bool,
    /// Не рисовать от батареи.
    battery: bool,
    /// Через сколько минут покоя показать заставку; 0 — выключена.
    saver: u32,
    /// Заставка только под музыку.
    music: bool,
}

static CONFIG: Mutex<Option<Config>> = Mutex::new(None);
static TICKING: AtomicBool = AtomicBool::new(false);
static ERROR: Mutex<String> = Mutex::new(String::new());
/// Когда показали заставку.
static SHOWN: Mutex<Option<Instant>> = Mutex::new(None);

type Rect = (i32, i32, i32, i32); // x, y, ширина, высота

fn screens(app: &AppHandle, all: bool) -> Vec<Rect> {
    let r = |m: &tauri::Monitor| {
        let (p, s) = (m.position(), m.size());
        (p.x, p.y, s.width as i32, s.height as i32)
    };
    let main = app.primary_monitor().ok().flatten().map(|m| r(&m));
    let mut v: Vec<Rect> = main.into_iter().collect();
    if all || v.is_empty() {
        for m in app.available_monitors().unwrap_or_default() {
            let x = r(&m);
            if !v.contains(&x) {
                v.push(x);
            }
        }
    }
    v
}

fn window(app: &AppHandle, label: &str, page: &str, r: Rect) -> Result<WebviewWindow, String> {
    let w = WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("out.html#{page}").into()))
        .title("Glow")
        .inner_size(800.0, 450.0)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .additional_browser_args(crate::game::BROWSER_ARGS)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = w.set_position(PhysicalPosition::new(r.0, r.1));
    let _ = w.set_size(PhysicalSize::new(r.2.max(1) as u32, r.3.max(1) as u32));
    Ok(w)
}

fn close(app: &AppHandle, prefix: &str) -> bool {
    let mut any = false;
    for (l, w) in app.webview_windows() {
        if l.starts_with(prefix) {
            any = true;
            let _ = w.destroy();
            if let Some(v) = &mut *lock(&VIS) {
                v.remove(&l);
            }
        }
    }
    any
}

/// Настройки обоев и заставки. Ошибка — если Windows не пустила обои за значки.
#[tauri::command]
pub async fn outside_set(app: AppHandle, cfg: Config) -> Result<(), String> {
    let was = lock(&CONFIG).replace(cfg.clone()).unwrap_or_default();
    lock(&ERROR).clear();
    if was.wall && (!cfg.wall || was.all != cfg.all) && close(&app, "wall") && !cfg.wall {
        desk::restore();
    }
    if cfg.wall || cfg.saver > 0 {
        tick_start(&app);
    }
    if cfg.wall {
        // Первые обои ставим сразу, чтобы ответить, получилось ли.
        let a = app.clone();
        return tauri::async_runtime::spawn_blocking(move || Walls::default().check(&a, &cfg)).await.map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn outside_error() -> String {
    lock(&ERROR).clone()
}

/// Выход из Glow: вернуть обычные обои.
pub fn shutdown(app: &AppHandle) {
    let was = lock(&CONFIG).take().unwrap_or_default();
    close(app, "saver");
    if was.wall && close(app, "wall") {
        desk::restore();
    }
}

// ================= Обои =================

#[derive(Default)]
struct Walls {
    asleep: HashMap<String, bool>,
}
static BUILD: Mutex<()> = Mutex::new(());

impl Walls {
    /// Создать недостающие окна, поправить места, усыпить те, которых не видно.
    fn check(&mut self, app: &AppHandle, cfg: &Config) -> Result<(), String> {
        let _one = lock(&BUILD);
        let list = screens(app, cfg.all);
        let power = cfg.battery && desk::on_battery();
        for (i, r) in list.iter().enumerate() {
            let label = format!("wall{i}");
            let mut w = app.get_webview_window(&label);
            // Проводник перезапустился: рабочий стол новый, старое окно ушло вместе с ним.
            if w.as_ref().is_some_and(|w| !desk::attached(w)) {
                if let Some(w) = w.take() {
                    let _ = w.destroy();
                    std::thread::sleep(Duration::from_millis(200));
                }
            }
            let w = match w {
                Some(w) => w,
                None => {
                    self.asleep.remove(&label);
                    let w = window(app, &label, "wall", *r)?;
                    let (w2, r2) = (w.clone(), *r);
                    let (tx, rx) = std::sync::mpsc::channel();
                    let _ = app.run_on_main_thread(move || {
                        let _ = tx.send(desk::attach(&w2, r2));
                    });
                    let done = rx.recv_timeout(Duration::from_secs(8)).unwrap_or_else(|_| Err("Windows не ответила".into()));
                    if let Err(e) = done {
                        let _ = w.destroy();
                        return Err(e);
                    }
                    w
                }
            };
            desk::place(&w, *r);
            let sleep = power || lock(&SHOWN).is_some() || desk::covered(app, *r);
            if self.asleep.insert(label.clone(), sleep) != Some(sleep) {
                let _ = app.emit_to(label.as_str(), "out-sleep", sleep);
            }
        }
        for i in list.len()..8 {
            if let Some(w) = app.get_webview_window(&format!("wall{i}")) {
                let _ = w.destroy();
            }
        }
        Ok(())
    }
}

/// Страница обоев открылась позже, чем её усыпили.
#[tauri::command]
pub fn out_asleep(app: AppHandle, window: WebviewWindow) -> bool {
    let l = window.label();
    if !l.starts_with("wall") {
        return false;
    }
    let cfg = lock(&CONFIG).clone().unwrap_or_default();
    let i: usize = l[4..].parse().unwrap_or(0);
    screens(&app, cfg.all).get(i).is_some_and(|r| desk::covered(&app, *r)) || (cfg.battery && desk::on_battery())
}

// ================= Заставка =================

/// Показать заставку. На главном экране картина, остальные гаснут.
fn saver_open(app: &AppHandle) -> Result<(), String> {
    let _one = lock(&BUILD);
    if app.webview_windows().keys().any(|l| l.starts_with("saver")) {
        return Ok(());
    }
    let list = screens(app, true);
    let mut made = vec![];
    for (i, r) in list.iter().enumerate() {
        made.push((window(app, &format!("saver{i}"), if i == 0 { "saver" } else { "dark" }, *r)?, *r));
    }
    *lock(&SHOWN) = Some(Instant::now());
    for (i, (w, r)) in made.iter().enumerate().rev() {
        let _ = w.set_always_on_top(true);
        let _ = w.show();
        // Окно могло встать на экран с другим масштабом: размер ставим ещё раз, уже на месте.
        let _ = w.set_position(PhysicalPosition::new(r.0, r.1));
        let _ = w.set_size(PhysicalSize::new(r.2 as u32, r.3 as u32));
        let _ = w.set_cursor_visible(false);
        if i == 0 {
            let _ = w.set_focus();
        }
    }
    let a = app.clone();
    std::thread::spawn(move || saver_watch(&a));
    Ok(())
}

fn saver_close(app: &AppHandle) {
    if lock(&SHOWN).take().is_none() {
        return;
    }
    for l in app.webview_windows().keys().filter(|l| l.starts_with("saver")) {
        let _ = app.emit_to(l.as_str(), "out-bye", ());
    }
    // Картина гаснет плавно, потом окно уходит.
    std::thread::sleep(Duration::from_millis(330));
    close(app, "saver");
}

/// Пока заставка на экране: ждём мышь, клавишу, геймпад или игру.
fn saver_watch(app: &AppHandle) {
    let from = desk::cursor();
    let mut pads = desk::pads();
    std::thread::sleep(Duration::from_millis(900));
    let mut seen = desk::last_input();
    loop {
        std::thread::sleep(Duration::from_millis(120));
        if lock(&SHOWN).is_none() {
            return;
        }
        // Пока играет музыка, экран не гаснет; в тишине Windows выключит его, как обычно.
        if lock(&NOW).as_ref().is_some_and(|n| n.doc["playing"] == true) {
            desk::stay_awake();
        }
        let input = desk::last_input();
        let p = desk::pads();
        let c = desk::cursor();
        // Мышь дрогнула от стука по столу — это ещё не человек.
        let moved = (c.0 - from.0).abs() + (c.1 - from.1).abs();
        let hand = input != seen && (moved > 14 || moved == 0);
        seen = input;
        if hand || p != pads {
            saver_close(app);
            return;
        }
        pads = p;
    }
}

#[tauri::command]
pub async fn saver_show(app: AppHandle) -> Result<(), String> {
    saver_open(&app)
}
#[tauri::command]
pub async fn saver_hide(app: AppHandle) {
    let _ = tauri::async_runtime::spawn_blocking(move || saver_close(&app)).await;
}

// ================= Часы =================

fn tick_start(app: &AppHandle) {
    if TICKING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let mut walls = Walls::default();
        let (mut n, mut pads, mut pad_at) = (0u32, desk::pads(), Instant::now());
        loop {
            std::thread::sleep(Duration::from_millis(500));
            n += 1;
            let Some(cfg) = lock(&CONFIG).clone().filter(|c| c.wall || c.saver > 0) else {
                TICKING.store(false, Ordering::SeqCst);
                return;
            };
            if cfg.wall {
                let e = walls.check(&app, &cfg).err().unwrap_or_default();
                let bad = !e.is_empty();
                *lock(&ERROR) = e;
                if bad {
                    // Рабочего стола ещё нет (Проводник запускается): не торопим.
                    std::thread::sleep(Duration::from_secs(4));
                }
            }
            if cfg.saver > 0 && n % 4 == 0 && lock(&SHOWN).is_none() {
                let p = desk::pads();
                if p != pads {
                    (pads, pad_at) = (p, Instant::now());
                }
                let need = Duration::from_secs(cfg.saver.clamp(1, 180) as u64 * 60);
                let (playing, video) = lock(&NOW)
                    .as_ref()
                    .map_or((false, false), |n| (n.doc["playing"] == true, n.doc["video"] == true));
                if desk::idle() >= need
                    && pad_at.elapsed() >= need
                    && !video
                    && (playing || !cfg.music)
                    && desk::free()
                {
                    let _ = saver_open(&app);
                }
            }
        }
    });
}

// ================= Windows =================

#[cfg(windows)]
mod desk {
    use super::Rect;
    use std::time::Duration;
    use tauri::{AppHandle, Manager, WebviewWindow};
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{BOOL, COLORREF, HWND, LPARAM, POINT, RECT, TRUE, WPARAM};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::Graphics::Gdi::MapWindowPoints;
    use windows::Win32::System::Power::{
        CallNtPowerInformation, GetSystemPowerStatus, SetThreadExecutionState, SystemExecutionState, ES_DISPLAY_REQUIRED,
        ES_SYSTEM_REQUIRED, SYSTEM_POWER_STATUS,
    };
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows::Win32::UI::Input::XboxController::{XInputGetState, XINPUT_STATE};
    use windows::Win32::UI::WindowsAndMessaging::*;

    struct Desk {
        /// Куда вешать окно.
        parent: HWND,
        /// Новый рабочий стол Windows 11 24H2: значки и обои лежат внутри Progman, наше окно — между ними.
        raised: Option<(HWND, HWND)>,
    }

    fn child(parent: HWND, class: PCWSTR) -> Option<HWND> {
        unsafe { FindWindowExW(parent, HWND::default(), class, PCWSTR::null()) }.ok().filter(|h| !h.is_invalid())
    }

    fn find() -> Option<Desk> {
        unsafe {
            let progman = FindWindowW(w!("Progman"), PCWSTR::null()).ok().filter(|h| !h.is_invalid())?;
            // Просим Проводник отделить обои от значков. Если уже отделены, ничего не случится.
            SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(1), SMTO_NORMAL, 1000, None);
            if GetWindowLongPtrW(progman, GWL_EXSTYLE) as u32 & WS_EX_NOREDIRECTIONBITMAP.0 != 0 {
                let icons = child(progman, w!("SHELLDLL_DefView"))?;
                let back = child(progman, w!("WorkerW"))?;
                return Some(Desk { parent: progman, raised: Some((icons, back)) });
            }
            // Раньше: окно WorkerW сразу за тем, в котором лежат значки.
            unsafe extern "system" fn each(h: HWND, out: LPARAM) -> BOOL {
                if child(h, w!("SHELLDLL_DefView")).is_some() {
                    if let Ok(x) = FindWindowExW(HWND::default(), h, w!("WorkerW"), PCWSTR::null()) {
                        *(out.0 as *mut HWND) = x;
                    }
                }
                TRUE
            }
            let mut at = HWND::default();
            let _ = EnumWindows(Some(each), LPARAM(&mut at as *mut HWND as isize));
            (!at.is_invalid()).then_some(Desk { parent: at, raised: None })
        }
    }

    fn hwnd(w: &WebviewWindow) -> Option<HWND> {
        w.hwnd().ok().map(|h| HWND(h.0 as _))
    }

    /// Поставить окно за значки. Зовётся из главного потока: окно принадлежит ему.
    pub fn attach(w: &WebviewWindow, r: Rect) -> Result<(), String> {
        let h = hwnd(w).ok_or("окно обоев не создалось")?;
        // После запроса Проводнику нужно мгновение.
        let d = (0..6)
            .find_map(|i| {
                std::thread::sleep(Duration::from_millis(i * 60));
                find()
            })
            .ok_or("не нашёл рабочий стол Windows")?;
        unsafe {
            let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
            let off = WS_POPUP.0 | WS_CAPTION.0 | WS_THICKFRAME.0 | WS_SYSMENU.0 | WS_MINIMIZEBOX.0 | WS_MAXIMIZEBOX.0;
            SetWindowLongPtrW(h, GWL_STYLE, ((style & !off) | WS_CHILD.0) as isize);
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
            let mut ex = (ex & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0;
            if d.raised.is_some() {
                ex |= WS_EX_LAYERED.0;
            }
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex as isize);
            if d.raised.is_some() {
                SetLayeredWindowAttributes(h, COLORREF(0), 255, LWA_ALPHA).map_err(|e| e.to_string())?;
            }
            SetParent(h, d.parent).map_err(|e| format!("Windows не пустила обои за значки: {e}"))?;
            if let Some((icons, back)) = d.raised {
                let keep = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
                let _ = SetWindowPos(h, icons, 0, 0, 0, 0, keep);
                let _ = SetWindowPos(back, HWND_BOTTOM, 0, 0, 0, 0, keep);
            }
            place(w, r);
            let _ = ShowWindow(h, SW_SHOWNOACTIVATE);
        }
        Ok(())
    }

    /// Держится ли окно за нынешний рабочий стол.
    pub fn attached(w: &WebviewWindow) -> bool {
        let Some(h) = hwnd(w) else { return false };
        unsafe {
            if !IsWindow(h).as_bool() {
                return false;
            }
            let Ok(p) = GetParent(h) else { return false };
            let mut name = [0u16; 32];
            let n = GetClassNameW(p, &mut name).max(0) as usize;
            let name = String::from_utf16_lossy(&name[..n]);
            if name == "Progman" {
                // Обои сменили в Windows: Проводник мог положить свою картинку поверх нашей.
                if let (Some(icons), Some(back)) = (child(p, w!("SHELLDLL_DefView")), child(p, w!("WorkerW"))) {
                    let above = GetWindow(h, GW_HWNDPREV).unwrap_or_default();
                    if above != icons && !other_wall(above) {
                        let keep = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
                        let _ = SetWindowPos(h, icons, 0, 0, 0, 0, keep);
                        let _ = SetWindowPos(back, HWND_BOTTOM, 0, 0, 0, 0, keep);
                    }
                }
                return true;
            }
            name == "WorkerW" && IsWindowVisible(p).as_bool()
        }
    }

    /// Окно этой же программы: обои второго экрана.
    fn other_wall(h: HWND) -> bool {
        let mut id = 0u32;
        unsafe { GetWindowThreadProcessId(h, Some(&mut id)) };
        id == std::process::id()
    }

    pub fn place(w: &WebviewWindow, r: Rect) {
        let Some(h) = hwnd(w) else { return };
        unsafe {
            let Ok(p) = GetParent(h) else { return };
            // Место на рабочем столе отсчитывается от угла самого левого экрана.
            let mut pt = [POINT { x: r.0, y: r.1 }];
            MapWindowPoints(HWND::default(), p, &mut pt);
            let mut now = RECT::default();
            let _ = GetWindowRect(h, &mut now);
            if (now.left, now.top, now.right - now.left, now.bottom - now.top) != r {
                let _ = SetWindowPos(h, HWND::default(), pt[0].x, pt[0].y, r.2, r.3, SWP_NOACTIVATE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS);
            }
        }
    }

    /// Закрыт ли экран развёрнутым окном.
    pub fn covered(app: &AppHandle, r: Rect) -> bool {
        struct Look {
            area: RECT,
            skip: Vec<isize>,
            hit: bool,
        }
        unsafe extern "system" fn each(h: HWND, p: LPARAM) -> BOOL {
            let l = &mut *(p.0 as *mut Look);
            if !IsWindowVisible(h).as_bool() || IsIconic(h).as_bool() || l.skip.contains(&(h.0 as isize)) {
                return TRUE;
            }
            // Прозрачные накладки (всплывашки, FPS-счётчики) обои не закрывают.
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
            if ex & (WS_EX_TRANSPARENT.0 | WS_EX_TOOLWINDOW.0 | WS_EX_LAYERED.0) != 0 && !IsZoomed(h).as_bool() {
                return TRUE;
            }
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as _, 4);
            if cloaked != 0 {
                return TRUE;
            }
            let mut name = [0u16; 32];
            let n = GetClassNameW(h, &mut name).max(0) as usize;
            if ["Progman", "WorkerW", "Shell_TrayWnd"].contains(&String::from_utf16_lossy(&name[..n]).as_str()) {
                return TRUE;
            }
            let mut w = RECT::default();
            let _ = GetWindowRect(h, &mut w);
            let a = &l.area;
            l.hit = w.left <= a.left + 4 && w.top <= a.top + 4 && w.right >= a.right - 4 && w.bottom >= a.bottom - 4;
            BOOL(!l.hit as i32)
        }
        let mut area = RECT { left: r.0, top: r.1, right: r.0 + r.2, bottom: r.1 + r.3 };
        unsafe {
            use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONEAREST};
            let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
            if GetMonitorInfoW(MonitorFromRect(&area, MONITOR_DEFAULTTONEAREST), &mut mi).as_bool() {
                area = mi.rcWork;
            }
            let skip = app
                .webview_windows()
                .iter()
                .filter(|(l, _)| super::ours(l) || l.as_str() == "overlay")
                .filter_map(|(_, w)| w.hwnd().ok().map(|h| h.0 as isize))
                .collect();
            let mut l = Look { area, skip, hit: false };
            let _ = EnumWindows(Some(each), LPARAM(&mut l as *mut Look as isize));
            l.hit
        }
    }

    /// Обычные обои на место: до 24H2 на столе остаётся последний кадр.
    pub fn restore() {
        unsafe {
            let raised = FindWindowW(w!("Progman"), PCWSTR::null())
                .is_ok_and(|p| GetWindowLongPtrW(p, GWL_EXSTYLE) as u32 & WS_EX_NOREDIRECTIONBITMAP.0 != 0);
            if !raised {
                let _ = SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, None, SPIF_UPDATEINIFILE);
            }
        }
    }

    pub fn on_battery() -> bool {
        let mut s = SYSTEM_POWER_STATUS::default();
        unsafe { GetSystemPowerStatus(&mut s) }.is_ok() && s.ACLineStatus == 0
    }

    pub fn last_input() -> u32 {
        let mut i = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        unsafe {
            let _ = GetLastInputInfo(&mut i);
        }
        i.dwTime
    }
    pub fn idle() -> Duration {
        Duration::from_millis(unsafe { GetTickCount() }.wrapping_sub(last_input()) as u64)
    }
    pub fn cursor() -> (i32, i32) {
        let mut p = POINT::default();
        unsafe {
            let _ = GetCursorPos(&mut p);
        }
        (p.x, p.y)
    }
    /// Номера последних нажатий на геймпадах: сменились — человек играет.
    pub fn pads() -> [u32; 4] {
        std::array::from_fn(|i| {
            let mut s = XINPUT_STATE::default();
            // Стик, который чуть «плывёт», меняет номер сам по себе: смотрим только на кнопки и сильные отклонения.
            if unsafe { XInputGetState(i as u32, &mut s) } != 0 {
                return 0;
            }
            let g = s.Gamepad;
            let far = |v: i16| (v.unsigned_abs() > 12_000) as u32;
            1 + ((g.wButtons.0 as u32) << 8)
                + (((g.bLeftTrigger > 60) as u32) << 1)
                + (((g.bRightTrigger > 60) as u32) << 2)
                + ((far(g.sThumbLX) | far(g.sThumbLY)) << 3)
                + ((far(g.sThumbRX) | far(g.sThumbRY)) << 4)
        })
    }

    /// Можно ли занять экран: нет ни полноэкранных программ, ни фильма, который просит экран не гасить.
    pub fn free() -> bool {
        let mut es = 0u32;
        let r = unsafe { CallNtPowerInformation(SystemExecutionState, None, 0, Some(&mut es as *mut u32 as _), 4) };
        crate::game::desk_is_free() && !(r.is_ok() && es & ES_DISPLAY_REQUIRED.0 != 0)
    }

    pub fn stay_awake() {
        unsafe { SetThreadExecutionState(ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED) };
    }
}

/// Не Windows: обои — обычное окно (так их смотрят при разработке), покоя не бывает.
#[cfg(not(windows))]
mod desk {
    use super::Rect;
    use std::time::Duration;
    use tauri::{AppHandle, WebviewWindow};

    pub fn attach(w: &WebviewWindow, _r: Rect) -> Result<(), String> {
        w.set_always_on_bottom(true).and_then(|_| w.show()).map_err(|e| e.to_string())
    }
    pub fn attached(_w: &WebviewWindow) -> bool {
        true
    }
    pub fn place(_w: &WebviewWindow, _r: Rect) {}
    pub fn covered(_app: &AppHandle, _r: Rect) -> bool {
        false
    }
    pub fn restore() {}
    pub fn on_battery() -> bool {
        false
    }
    pub fn last_input() -> u32 {
        0
    }
    pub fn idle() -> Duration {
        Duration::ZERO
    }
    pub fn cursor() -> (i32, i32) {
        (0, 0)
    }
    pub fn pads() -> [u32; 4] {
        [0; 4]
    }
    pub fn free() -> bool {
        true
    }
    pub fn stay_awake() {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_news() {
        *lock(&NOW) = Some(Now { ver: 7, doc: json!({ "title": "a", "cover": "/c.jpg" }), at: Instant::now() });
        let v = wait(3, Duration::from_secs(5), &|| true);
        assert_eq!((&v["v"], &v["title"]), (&json!(7), &json!("a")));
        let t = Instant::now();
        assert_eq!(wait(7, Duration::from_millis(80), &|| true)["v"], 7);
        assert!(t.elapsed() >= Duration::from_millis(70));
        assert_eq!(cover().as_deref(), Some("/c.jpg"));
        assert!(ours("wall1") && ours("saver0") && !ours("main"));
    }
}
