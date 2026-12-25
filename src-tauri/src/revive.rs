//! Окно, которое «не открывается» (2.2.3).
//!
//! Страницу Glow рисует WebView2 — отдельные процессы Windows. Если они завершились (сбой, обновление WebView2,
//! нехватка памяти) или страница зависла, само окно остаётся, но оно прозрачное: значок на панели задач есть,
//! музыка идёт, а на экране пусто. Здесь это замечаем и открываем Glow заново: с тем же треком, с той же секунды,
//! а если окно было в трее или свёрнуто — там же. Причина пишется в `window.log` в папке данных.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// Чаще не перезапускаемся: если дело не в случайном сбое, круг запусков хуже пустого окна.
const PAUSE: u64 = 90;
/// Записка старше этого — от прошлого запуска, её время вышло.
const FRESH: u64 = 60;

/// Что вернуть после перезапуска.
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Note {
    at: u64,
    path: String,
    t: f64,
    playing: bool,
    hidden: bool,
    minimized: bool,
    maximized: bool,
    /// x, y, ширина, высота в пикселях экрана.
    rect: Option<[i32; 4]>,
}

static NOTE: Mutex<Option<Note>> = Mutex::new(None);
static GOING: AtomicBool = AtomicBool::new(false);
static MAXIMIZE: AtomicBool = AtomicBool::new(false);
/// До сбоя окна не было на экране: лежало в трее или было свёрнуто.
static AWAY: AtomicBool = AtomicBool::new(false);
static MINIMIZED: AtomicBool = AtomicBool::new(false);
/// Номер последней проверки, на которую ответила страница, и последней, после которой она рисовала.
static ALIVE: AtomicU32 = AtomicU32::new(0);
static PAINTED: AtomicU32 = AtomicU32::new(0);

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}
fn file(app: &AppHandle) -> PathBuf {
    crate::data_dir(app).join("revive.json")
}

/// Короткий журнал окна: по нему видно, что именно случилось.
pub fn log(app: &AppHandle, what: &str) {
    use std::io::Write;
    let p = crate::data_dir(app).join("window.log");
    if fs::metadata(&p).is_ok_and(|m| m.len() > 64_000) {
        let _ = fs::remove_file(&p);
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(p) {
        let _ = writeln!(f, "{} {} {what}", now(), env!("CARGO_PKG_VERSION"));
    }
}

// ================= Проверка окна =================

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Act {
    None,
    /// Спросить страницу, жива ли она.
    Ask,
    /// Страница отвечает, но не рисует: попросить WebView2 показать картинку заново.
    Nudge,
    /// Не помогло: открыть Glow заново.
    Revive(&'static str),
}

/// Окно только что открыли — проверяем, что в нём есть живая картинка. Шаг — раз в секунду. Считаем шаги, а не время:
/// после сна компьютера часы прыгают вперёд.
#[derive(Default)]
pub struct Watch {
    seen: bool,
    step: u32,
    /// Сколько секунд подряд окно впереди, а страница ничего не нарисовала.
    dark: u32,
    nudged: bool,
}

/// Столько секунд ждём ответа от занятой страницы.
const WAIT: u32 = 20;

impl Watch {
    /// `seen` — окно на экране, `front` — оно впереди всех: только тогда страница обязана рисовать, закрытую другим
    /// окном браузер не рисует нарочно.
    pub fn tick(&mut self, seen: bool, front: bool, alive: bool, painted: bool) -> Act {
        if !seen {
            *self = Watch::default();
            return Act::None;
        }
        if !self.seen {
            *self = Watch {
                seen: true,
                step: 1,
                ..Watch::default()
            };
            return Act::Ask;
        }
        if self.step == 0 || painted {
            self.step = 0; // проверено, до следующего открытия окна вопросов нет
            return Act::None;
        }
        self.step += 1;
        if !alive {
            return if self.step > WAIT {
                self.step = 0;
                Act::Revive("страница не отвечает")
            } else {
                Act::None
            };
        }
        self.dark = if front { self.dark + 1 } else { 0 };
        if self.dark >= 2 && !self.nudged {
            self.nudged = true;
            return Act::Nudge;
        }
        if self.dark > WAIT {
            self.step = 0;
            return Act::Revive("страница не рисует");
        }
        Act::None
    }
}

/// Ответ страницы на проверку.
#[tauri::command]
pub fn win_alive(n: u32, paint: bool) {
    if paint { &PAINTED } else { &ALIVE }.store(n, Ordering::Relaxed);
}

/// Вопрос странице: первый ответ — как только дошли руки, второй — после кадра.
#[cfg_attr(not(windows), allow(dead_code))]
fn question(n: u32) -> String {
    format!(
        "(()=>{{const i=window.__TAURI__&&window.__TAURI__.core.invoke;if(!i)return;i('win_alive',{{n:{n},paint:false}});requestAnimationFrame(()=>i('win_alive',{{n:{n},paint:true}}));}})()"
    )
}

// ================= Перезапуск =================

/// Glow закрывается сам: процессы WebView2 сейчас тоже завершатся, это не сбой.
pub fn leaving() {
    GOING.store(true, Ordering::SeqCst);
}

/// Открыть Glow заново и вернуть всё как было.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn revive(app: &AppHandle, why: &str) {
    if GOING.swap(true, Ordering::SeqCst) {
        return;
    }
    let last = fs::read(file(app))
        .ok()
        .and_then(|b| serde_json::from_slice::<Note>(&b).ok())
        .map_or(0, |n| n.at);
    if now().saturating_sub(last) < PAUSE {
        log(app, &format!("{why}: второй раз подряд, не перезапускаю"));
        GOING.store(false, Ordering::SeqCst);
        return;
    }
    log(app, &format!("{why}: перезапуск"));
    let mut n = Note {
        at: now(),
        ..Note::default()
    };
    if let Some((path, t, playing)) = crate::audio::now_playing() {
        n.path = path;
        n.t = t;
        n.playing = playing;
    }
    if let Some(w) = app.get_webview_window("main") {
        n.hidden = !w.is_visible().unwrap_or(true);
        n.minimized = w.is_minimized().unwrap_or(false);
        n.maximized = w.is_maximized().unwrap_or(false);
        let k = w.scale_factor().unwrap_or(1.0);
        if let (false, false, Ok(p), Ok(s)) =
            (n.minimized, n.maximized, w.outer_position(), w.inner_size())
        {
            // Мини-плеер не запоминаем: Glow откроется обычным окном.
            if s.width as f64 / k >= 959.0 && s.height as f64 / k >= 599.0 {
                n.rect = Some([p.x, p.y, s.width as i32, s.height as i32]);
            }
        }
    }
    if let Ok(b) = serde_json::to_vec(&n) {
        let _ = fs::write(file(app), b);
    }
    crate::cast::shutdown();
    crate::store_close(app);
    app.request_restart();
}

/// При запуске: прочитать записку и поставить окно на прежнее место (оно ещё скрыто).
pub fn init(app: &AppHandle) {
    let Some(n) = fs::read(file(app))
        .ok()
        .and_then(|b| serde_json::from_slice::<Note>(&b).ok())
        .filter(|n| now().saturating_sub(n.at) < FRESH)
    else {
        return;
    };
    if let (Some(w), Some([x, y, cw, ch])) = (app.get_webview_window("main"), n.rect) {
        let _ = w.set_size(tauri::PhysicalSize::new(cw.max(1) as u32, ch.max(1) as u32));
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    MAXIMIZE.store(n.maximized, Ordering::Relaxed);
    AWAY.store(n.hidden || n.minimized, Ordering::Relaxed);
    MINIMIZED.store(n.minimized && !n.hidden, Ordering::Relaxed);
    *NOTE.lock().unwrap_or_else(|e| e.into_inner()) = Some(n);
}

/// Страница готова. true — показывать окно не надо: до сбоя его не было на экране.
pub fn stay_away(app: &AppHandle) -> bool {
    if MINIMIZED.swap(false, Ordering::Relaxed) {
        #[cfg(windows)]
        if let Some(Ok(h)) = app.get_webview_window("main").map(|w| w.hwnd()) {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWMINNOACTIVE};
            let _ = unsafe { ShowWindow(HWND(h.0 as _), SW_SHOWMINNOACTIVE) };
        }
    }
    let _ = app;
    AWAY.swap(false, Ordering::Relaxed)
}

/// Окно было развёрнуто на весь экран — развернуть при первом показе.
pub fn maximize_once(w: &tauri::WebviewWindow) {
    if MAXIMIZE.swap(false, Ordering::Relaxed) {
        let _ = w.maximize();
    }
}

/// Что играло до перезапуска. Отдаём один раз.
#[tauri::command]
pub fn revive_take() -> Option<Note> {
    NOTE.lock().unwrap_or_else(|e| e.into_inner()).take()
}

// ================= WebView2 =================

#[cfg(windows)]
pub mod imp {
    use super::*;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2ProcessFailedEventArgs2, COREWEBVIEW2_PROCESS_FAILED_KIND,
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED, COREWEBVIEW2_PROCESS_FAILED_REASON,
    };
    use webview2_com::ProcessFailedEventHandler;
    use windows_core::Interface;

    /// Узнавать, когда завершился процесс, который рисует окно.
    pub fn listen(app: &AppHandle) {
        let Some(w) = app.get_webview_window("main") else {
            return;
        };
        let app = app.clone();
        let _ = w.with_webview(move |v| unsafe {
            let Ok(core) = v.controller().CoreWebView2() else {
                return;
            };
            let f = ProcessFailedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                let _ = args.ProcessFailedKind(&mut kind);
                let (mut why, mut code) = (COREWEBVIEW2_PROCESS_FAILED_REASON::default(), 0);
                if let Ok(a) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
                    let _ = a.Reason(&mut why);
                    let _ = a.ExitCode(&mut code);
                }
                let line = format!("WebView2: вид {}, причина {}, код {code}", kind.0, why.0);
                // Остальные процессы (видеокарта, служебные) WebView2 поднимает сам.
                let dead = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                    || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED;
                let app = app.clone();
                // Не из самого обработчика: WebView2 ещё разбирается со своими процессами.
                std::thread::spawn(move || {
                    if dead {
                        revive(&app, &line);
                    } else {
                        log(&app, &line);
                    }
                });
                Ok(())
            }));
            let mut token = 0;
            let _ = core.add_ProcessFailed(&f, &mut token);
        });
    }

    /// Раз в секунду, из потока `memory.rs`.
    pub fn check(app: &AppHandle, w: &tauri::WebviewWindow, seen: bool, s: &mut (Watch, u32)) {
        // Пока страница грузится, окно скрыто: `seen` станет true только после первого показа.
        let n = s.1;
        match s.0.tick(
            seen,
            w.is_focused().unwrap_or(false),
            ALIVE.load(Ordering::Relaxed) == n,
            PAINTED.load(Ordering::Relaxed) == n,
        ) {
            Act::None => {}
            Act::Ask => {
                s.1 += 1;
                let _ = w.eval(question(s.1));
            }
            Act::Nudge => {
                log(app, "окно открыто, но пустое: прошу показать заново");
                let _ = w.with_webview(|v| unsafe {
                    let c = v.controller();
                    let _ = c.SetIsVisible(false);
                    let _ = c.SetIsVisible(true);
                    let _ = c.NotifyParentWindowPositionChanged();
                });
            }
            Act::Revive(why) => revive(app, why),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn healthy_window_is_asked_once() {
        let mut w = Watch::default();
        assert_eq!(w.tick(true, true, false, false), Act::Ask);
        assert_eq!(w.tick(true, true, true, true), Act::None);
        for _ in 0..100 {
            assert_eq!(w.tick(true, true, false, false), Act::None);
        }
        // Свернули и открыли снова — новая проверка.
        assert_eq!(w.tick(false, false, false, false), Act::None);
        assert_eq!(w.tick(true, true, false, false), Act::Ask);
    }

    #[test]
    fn dead_page_is_revived_once() {
        let mut w = Watch::default();
        let acts: Vec<Act> = (0..60).map(|_| w.tick(true, true, false, false)).collect();
        assert_eq!(acts[0], Act::Ask);
        assert_eq!(
            acts.iter().position(|a| matches!(a, Act::Revive(_))),
            Some(WAIT as usize)
        );
        assert_eq!(acts.iter().filter(|a| **a != Act::None).count(), 2);
    }

    #[test]
    fn blank_page_is_nudged_then_revived() {
        let mut w = Watch::default();
        w.tick(true, true, false, false);
        let acts: Vec<Act> = (0..40).map(|_| w.tick(true, true, true, false)).collect();
        assert_eq!(acts.iter().position(|a| *a == Act::Nudge), Some(1));
        assert_eq!(
            acts.iter().position(|a| matches!(a, Act::Revive(_))),
            Some(WAIT as usize)
        );
    }

    #[test]
    fn covered_window_is_left_alone() {
        // Окно закрыто другим: браузер не рисует нарочно, это не поломка.
        let mut w = Watch::default();
        w.tick(true, false, false, false);
        for _ in 0..300 {
            assert_eq!(w.tick(true, false, true, false), Act::None);
        }
    }

    #[test]
    fn note_survives_old_format() {
        let n: Note = serde_json::from_str(r#"{"at":5,"path":"a.mp3","новое":1}"#).unwrap();
        assert_eq!((n.at, n.path.as_str(), n.hidden), (5, "a.mp3", false));
    }
}
