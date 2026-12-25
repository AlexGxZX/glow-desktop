//! Память окна (1.39.1).
//!
//! WebView2 держит запас: раскодированные картинки, скомпилированный код, буферы. Пока окна
//! не видно, запас не нужен, и мы просим его отдать (`MemoryUsageTargetLevel = Low`). Страница при этом
//! работает как обычно: музыка, горячие клавиши и геймпад живут в ядре и не замечают разницы.
//! Старый WebView2 без этой настройки просто ничего не делает.

use tauri::AppHandle;

#[cfg(windows)]
mod imp {
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Manager};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    /// Окно свернули на минутку — запас ещё пригодится. Отдаём его, если окна нет дольше.
    const AWAY: Duration = Duration::from_secs(45);
    const TICK: Duration = Duration::from_secs(1);

    fn level(app: &AppHandle, label: &str, low: bool) {
        let Some(w) = app.get_webview_window(label) else {
            return;
        };
        let _ = w.with_webview(move |v| unsafe {
            let Ok(core) = v.controller().CoreWebView2() else {
                return;
            };
            if let Ok(c) = core.cast::<ICoreWebView2_19>() {
                let _ = c.SetMemoryUsageTargetLevel(if low {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                });
            }
        });
    }

    pub fn watch(app: AppHandle) {
        // Всплывашка для игр — маленькая страница, запас ей не нужен никогда.
        level(&app, "overlay", true);
        let mut gone: Option<Instant> = None;
        let mut low = false;
        crate::revive::imp::listen(&app);
        let mut check = (crate::revive::Watch::default(), 0);
        loop {
            std::thread::sleep(TICK);
            let Some(w) = app.get_webview_window("main") else {
                return;
            };
            let seen = w.is_visible().unwrap_or(true) && !w.is_minimized().unwrap_or(false);
            crate::revive::imp::check(&app, &w, seen, &mut check);
            if seen {
                gone = None;
                if low {
                    low = false;
                    level(&app, "main", false);
                }
            } else if !low && gone.get_or_insert_with(Instant::now).elapsed() >= AWAY {
                low = true;
                level(&app, "main", true);
            }
        }
    }
}

pub fn init(app: &AppHandle) {
    #[cfg(windows)]
    {
        let app = app.clone();
        let _ = std::thread::Builder::new()
            .name("glow-memory".into())
            .spawn(move || imp::watch(app));
    }
    #[cfg(not(windows))]
    let _ = app;
}
