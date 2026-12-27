//! Игровой режим (1.24): управление музыкой, не выходя из игры.
//! - SMTC: Glow виден в Xbox Game Bar (Win+G → «Мультимедиа») и в окне громкости Windows,
//!   кнопки там и мультимедиа-клавиши приходят как события `media`.
//! - Всплывашка поверх игры: отдельное прозрачное окно `overlay`, не забирает фокус
//!   и пропускает щелчки. В режиме «только в играх» показывается, когда впереди
//!   полноэкранное окно; в эксклюзивном полноэкранном режиме не показывается вовсе
//!   (там её всё равно не видно, а лишнее окно может свернуть игру).

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const OVERLAY: &str = "overlay";
/// Те же флаги WebView2, что у главного окна в tauri.conf.json (`additionalBrowserArgs`):
/// у окон с разными флагами WebView2 не создаётся. Окно за игрой не замедляется (1.25.1).
pub(crate) const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-renderer-backgrounding --disable-background-timer-throttling --gpu-program-cache-size-kb=262144 --gpu-disk-cache-size-kb=262144";
const W: f64 = 380.0;
const H: f64 = 104.0;
/// Меню геймпада (1.25): плейлисты, избранное, недавние.
const H_MENU: f64 = 470.0;

/// Последняя всплывашка: окно, которое только создаётся, забирает её само (`overlay_last`).
static LAST: Mutex<Option<serde_json::Value>> = Mutex::new(None);

// ---------------- Всплывашка ----------------

/// Что сейчас впереди. `Fullscreen` — игра или видео во весь экран (в том числе «без рамки»),
/// `Exclusive` — эксклюзивный полноэкранный Direct3D, `Normal` — обычный рабочий стол.
#[derive(PartialEq, Clone, Copy, Debug)]
enum Front {
    Normal,
    Fullscreen,
    Exclusive,
}

#[cfg(windows)]
fn front() -> Front {
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE,
        QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    match unsafe { SHQueryUserNotificationState() } {
        Ok(s) if s == QUNS_RUNNING_D3D_FULL_SCREEN => Front::Exclusive,
        Ok(s) if s == QUNS_BUSY || s == QUNS_PRESENTATION_MODE => Front::Fullscreen,
        _ => Front::Normal,
    }
}

#[cfg(not(windows))]
fn front() -> Front {
    Front::Normal
}

/// Обычный рабочий стол (2.4): ни игры, ни фильма во весь экран, ни показа слайдов, и компьютер не заблокирован.
#[cfg(windows)]
pub(crate) fn desk_is_free() -> bool {
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_ACCEPTS_NOTIFICATIONS, QUNS_QUIET_TIME,
    };
    matches!(unsafe { SHQueryUserNotificationState() }, Ok(s) if s == QUNS_ACCEPTS_NOTIFICATIONS || s == QUNS_QUIET_TIME)
}

/// Glow сам впереди — тогда всплывашка не нужна, всё и так видно.
#[cfg(windows)]
pub(crate) fn glow_in_front(app: &AppHandle) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let fg = unsafe { GetForegroundWindow() };
    app.webview_windows().values().any(|w| {
        w.label() != OVERLAY
            && w.hwnd()
                .map(|h| h.0 as isize == fg.0 as isize)
                .unwrap_or(false)
    })
}

#[cfg(not(windows))]
pub(crate) fn glow_in_front(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_focused().ok())
        .unwrap_or(false)
}

/// Рабочая область монитора, на котором сейчас окно впереди (игра), в физических пикселях.
#[cfg(windows)]
fn work_area() -> Option<(i32, i32, i32, i32)> {
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    unsafe {
        let mon = MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(mon, &mut mi).as_bool() {
            return None;
        }
        // Полноэкранная игра закрывает панель задач — берём весь монитор.
        let r = mi.rcMonitor;
        Some((r.left, r.top, r.right - r.left, r.bottom - r.top))
    }
}

#[cfg(not(windows))]
fn work_area() -> Option<(i32, i32, i32, i32)> {
    None
}

fn overlay_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        return Some(w);
    }
    let w = WebviewWindowBuilder::new(app, OVERLAY, WebviewUrl::App("overlay.html".into()))
        .title("Glow overlay")
        .inner_size(W, H)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .additional_browser_args(BROWSER_ARGS)
        .build()
        .ok()?;
    let _ = w.set_ignore_cursor_events(true);
    #[cfg(windows)]
    no_activate(&w);
    Some(w)
}

/// Окно-подсказка: не активируется, не попадает в Alt+Tab, щелчки проходят сквозь него.
#[cfg(windows)]
fn no_activate(w: &tauri::WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    };
    let Ok(raw) = w.hwnd() else { return };
    let hwnd = HWND(raw.0 as _);
    unsafe {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let add = (WS_EX_NOACTIVATE.0
            | WS_EX_TOOLWINDOW.0
            | WS_EX_TOPMOST.0
            | WS_EX_TRANSPARENT.0
            | WS_EX_LAYERED.0) as isize;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | add);
    }
}

/// Показать без активации: игра не должна терять фокус ни на миг.
#[cfg(windows)]
fn show_quiet(w: &tauri::WebviewWindow, x: i32, y: i32, cw: i32, ch: i32) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_SHOWNOACTIVATE,
    };
    let Ok(raw) = w.hwnd() else { return };
    let hwnd = HWND(raw.0 as _);
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            x,
            y,
            cw,
            ch,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
}

#[cfg(not(windows))]
fn show_quiet(w: &tauri::WebviewWindow, x: i32, y: i32, _cw: i32, _ch: i32) {
    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    let _ = w.show();
}

/// Место на экране: tl, tc, tr, bl, br. Отступ 24 логических пикселя. `lh` — высота окна.
fn place(pos: &str, area: (i32, i32, i32, i32), scale: f64, lh: f64) -> (i32, i32, i32, i32) {
    let (ax, ay, aw, ah) = area;
    let w = (W * scale).round() as i32;
    let h = (lh * scale).round() as i32;
    let m = (24.0 * scale).round() as i32;
    let x = match pos {
        "tl" | "bl" => ax + m,
        "tc" => ax + (aw - w) / 2,
        _ => ax + aw - w - m,
    };
    let y = match pos {
        "bl" | "br" => ay + ah - h - m,
        _ => ay + m,
    };
    (x, y, w, h)
}

/// Показать всплывашку. `mode`: "games" — только когда впереди полноэкранное окно, "always" — всегда,
/// когда Glow не впереди, "menu" — меню геймпада (как always, окно выше). Возвращает true, если показали.
/// Команда асинхронная: синхронная команда, создающая окно, вешает Glow в Windows (WebView2 ждёт главный поток).
#[tauri::command]
pub async fn overlay_show(
    app: AppHandle,
    payload: serde_json::Value,
    mode: String,
    pos: String,
    menu: Option<bool>,
) -> bool {
    if mode == "off" || (mode != "test" && glow_in_front(&app)) {
        return false;
    }
    let f = front();
    if f == Front::Exclusive || (mode == "games" && f != Front::Fullscreen) {
        return false;
    }
    let Some(w) = overlay_window(&app) else {
        return false;
    };
    let scale = w.scale_factor().unwrap_or(1.0);
    let area = work_area()
        .or_else(|| {
            w.primary_monitor().ok().flatten().map(|m| {
                let p = m.position();
                let s = m.size();
                (p.x, p.y, s.width as i32, s.height as i32)
            })
        })
        .unwrap_or((0, 0, 1920, 1080));
    let lh = if menu.unwrap_or(false) { H_MENU } else { H };
    let (x, y, cw, ch) = place(&pos, area, scale, lh);
    if let Ok(mut l) = LAST.lock() {
        *l = Some(payload.clone());
    }
    let _ = w.emit_to(OVERLAY, "overlay", payload);
    show_quiet(&w, x, y, cw, ch);
    true
}

/// Окно всплывашки загрузилось и просит то, что надо показать.
#[tauri::command]
pub fn overlay_last() -> Option<serde_json::Value> {
    LAST.lock().ok().and_then(|mut l| l.take())
}

/// Всплывашка доиграла анимацию и прячется.
#[tauri::command]
pub fn overlay_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.hide();
    }
}

// ---------------- SMTC: Game Bar, окно громкости, мультимедиа-клавиши ----------------

#[cfg(windows)]
mod smtc {
    use std::sync::OnceLock;
    use tauri::{AppHandle, Manager};
    use windows::core::HSTRING;
    use windows::Foundation::{TypedEventHandler, Uri};
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
    };
    use windows::Storage::Streams::RandomAccessStreamReference;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

    static CTRL: OnceLock<SystemMediaTransportControls> = OnceLock::new();

    /// Вызывается из setup (главный поток, окно уже есть).
    pub fn init(app: &AppHandle) {
        let Some(win) = app.get_webview_window("main") else {
            return;
        };
        let Ok(raw) = win.hwnd() else { return };
        let hwnd = HWND(raw.0 as _);
        let made = (|| -> windows::core::Result<SystemMediaTransportControls> {
            let interop = windows::core::factory::<
                SystemMediaTransportControls,
                ISystemMediaTransportControlsInterop,
            >()?;
            let c: SystemMediaTransportControls = unsafe { interop.GetForWindow(hwnd)? };
            c.SetIsEnabled(false)?;
            c.SetIsPlayEnabled(true)?;
            c.SetIsPauseEnabled(true)?;
            c.SetIsNextEnabled(true)?;
            c.SetIsPreviousEnabled(true)?;
            c.SetIsStopEnabled(true)?;
            let h = app.clone();
            c.ButtonPressed(&TypedEventHandler::<
                SystemMediaTransportControls,
                SystemMediaTransportControlsButtonPressedEventArgs,
            >::new(move |_, args| {
                if let Some(a) = args.as_ref() {
                    let action = match a.Button()? {
                        SystemMediaTransportControlsButton::Play => "resume",
                        SystemMediaTransportControlsButton::Pause => "pause",
                        SystemMediaTransportControlsButton::Next => "next",
                        SystemMediaTransportControlsButton::Previous => "prev",
                        SystemMediaTransportControlsButton::Stop => "stop",
                        _ => "",
                    };
                    if !action.is_empty() {
                        crate::desktop::emit_media(&h, action);
                    }
                }
                Ok(())
            }))?;
            Ok(c)
        })();
        if let Ok(c) = made {
            let _ = CTRL.set(c);
        }
    }

    pub fn update(title: &str, artist: &str, album: &str, cover: &str, state: &str) {
        let Some(c) = CTRL.get() else { return };
        let _ = (|| -> windows::core::Result<()> {
            if state == "none" {
                c.SetIsEnabled(false)?;
                return Ok(());
            }
            c.SetIsEnabled(true)?;
            c.SetPlaybackStatus(match state {
                "playing" => MediaPlaybackStatus::Playing,
                "paused" => MediaPlaybackStatus::Paused,
                _ => MediaPlaybackStatus::Stopped,
            })?;
            if title.is_empty() {
                return Ok(());
            }
            let d = c.DisplayUpdater()?;
            d.SetType(MediaPlaybackType::Music)?;
            let m = d.MusicProperties()?;
            m.SetTitle(&HSTRING::from(title))?;
            m.SetArtist(&HSTRING::from(artist))?;
            m.SetAlbumTitle(&HSTRING::from(album))?;
            if !cover.is_empty() && std::path::Path::new(cover).is_file() {
                let url = format!("file:///{}", cover.replace('\\', "/"));
                if let Ok(uri) = Uri::CreateUri(&HSTRING::from(url)) {
                    if let Ok(r) = RandomAccessStreamReference::CreateFromUri(&uri) {
                        let _ = d.SetThumbnail(&r);
                    }
                }
            } else {
                let _ = d.SetThumbnail(None::<&RandomAccessStreamReference>);
            }
            d.Update()
        })();
    }
}

pub fn init(app: &AppHandle) {
    // Окно всплывашки создаём сразу, скрытым, в главном потоке: потом его только показываем.
    let _ = overlay_window(app);
    #[cfg(windows)]
    smtc::init(app);
    #[cfg(not(windows))]
    let _ = app;
}

/// Сведения о треке для Windows. `title` пустой — меняется только состояние.
/// `state`: playing, paused, stopped, none (убрать Glow из системной панели).
#[tauri::command]
pub fn smtc_update(title: String, artist: String, album: String, cover: String, state: String) {
    #[cfg(windows)]
    smtc::update(&title, &artist, &album, &cover, &state);
    #[cfg(not(windows))]
    let _ = (title, artist, album, cover, state);
}

#[cfg(test)]
mod tests {
    use super::{place, H, H_MENU};

    #[test]
    fn corners() {
        let a = (0, 0, 1920, 1080);
        assert_eq!(place("tl", a, 1.0, H), (24, 24, 380, 104));
        assert_eq!(
            place("br", a, 1.0, H),
            (1920 - 380 - 24, 1080 - 104 - 24, 380, 104)
        );
        assert_eq!(place("tc", a, 1.0, H).0, (1920 - 380) / 2);
        assert_eq!(
            place("tr", (1920, 0, 2560, 1440), 1.5, H).0,
            1920 + 2560 - 570 - 36
        );
        assert_eq!(place("bl", a, 1.0, H_MENU).1, 1080 - 470 - 24);
    }
}
