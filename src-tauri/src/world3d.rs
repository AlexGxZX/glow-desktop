//! 3D-дом (2.0): отдельное окно со сценой из `src/3d`.
//! Пока окно закрыто, сцена не занимает ни памяти, ни видеопамяти: закрытие уничтожает страницу целиком.
//! Музыку играет само ядро Glow; сцене для света и стрелок отдаём моно-копию трека (`audio_pcm`).

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "world3d";

/// Открыть 3D-дом. `lite` — только дом с упрощённой графикой, `bench` — десятисекундная проверка скорости.
/// Команда асинхронная: синхронная команда, создающая окно, вешает Glow в Windows (WebView2 ждёт главный поток).
#[tauri::command]
pub async fn world3d_open(app: AppHandle, scene: String, lite: bool, bench: bool) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.unminimize();
        let _ = w.show();
        return w.set_focus().map_err(|e| e.to_string());
    }
    // В адрес попадает только известное слово, а не то, что прислала страница.
    let scene = ["deck", "tape", "reel", "room", "car", "show", "world"]
        .into_iter()
        .find(|s| *s == scene)
        .unwrap_or("room");
    let url = format!(
        "3d/index.html#glow-{scene}{}{}",
        if lite { "-lite" } else { "" },
        if bench { "-bench" } else { "" }
    );
    let w = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App(url.into()))
        .title("Glow 3D")
        .inner_size(1280.0, 760.0)
        .min_inner_size(800.0, 500.0)
        .center()
        .background_color(tauri::window::Color(5, 4, 4, 255))
        .additional_browser_args(crate::game::BROWSER_ARGS)
        .build()
        .map_err(|e| e.to_string())?;
    let app2 = app.clone();
    w.on_window_event(move |e| {
        if let tauri::WindowEvent::Destroyed = e {
            let _ = app2.emit_to("main", "w3d-closed", ());
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn world3d_close(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.destroy();
    }
}

/// F11 в сцене: во весь экран и обратно.
#[tauri::command]
pub async fn world3d_full(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.set_fullscreen(!w.is_fullscreen().unwrap_or(false));
    }
}
