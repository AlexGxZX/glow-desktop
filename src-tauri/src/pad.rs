//! Геймпад (1.25): опрос XInput в отдельном потоке. XInput отвечает и тогда, когда Glow
//! в фоне или свёрнут, поэтому одним путём работают и интерфейс Glow, и управление из игры.
//! Перехватить кнопки у игры нельзя: она видит те же нажатия.
//!
//! В окно уходит событие `pad`: `{ b, held, front, rep }`.
//! - `b` — кнопка: A B X Y LB RB LT RT L3 R3 View Menu Up Down Left Right
//!   (левый стик тоже даёт Up/Down/Left/Right) и RUp/RDown/RLeft/RRight (правый стик);
//! - `held` — какие кнопки зажаты сейчас (имена через пробел), для сочетаний с View;
//! - `front` — Glow впереди (тогда геймпад управляет интерфейсом);
//! - `rep` — повтор при удержании (стрелки и стики).

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

static ON: AtomicBool = AtomicBool::new(true);
/// Бит кнопки-модификатора (View по умолчанию).
static MODIFIER: AtomicU32 = AtomicU32::new(0x0020);
/// Кнопку нажали чуть раньше модификатора — всё равно считаем сочетанием.
const CHORD_GRACE: Duration = Duration::from_millis(250);

/// Сочетание «модификатор + кнопка» → действие. Menu (меню поверх игры) уходит в окно событием `pad`.
fn combo(b: &str) -> Option<&'static str> {
    Some(match b {
        "A" => "play",
        "RB" => "next",
        "LB" => "prev",
        "Up" => "volup",
        "Down" => "voldown",
        "Y" => "like",
        "X" => "mute",
        "B" => "show",
        _ => return None,
    })
}

/// Имена битов wButtons XInput.
const BITS: [(u16, &str); 14] = [
    (0x0001, "Up"),
    (0x0002, "Down"),
    (0x0004, "Left"),
    (0x0008, "Right"),
    (0x0010, "Menu"),
    (0x0020, "View"),
    (0x0040, "L3"),
    (0x0080, "R3"),
    (0x0100, "LB"),
    (0x0200, "RB"),
    (0x1000, "A"),
    (0x2000, "B"),
    (0x4000, "X"),
    (0x8000, "Y"),
];

/// Свои биты для курков и стиков (в wButtons они свободны не все, поэтому — u32 сверху).
const LT: u32 = 1 << 16;
const RT: u32 = 1 << 17;
const LS_U: u32 = 1 << 18;
const LS_D: u32 = 1 << 19;
const LS_L: u32 = 1 << 20;
const LS_R: u32 = 1 << 21;
const RS_U: u32 = 1 << 22;
const RS_D: u32 = 1 << 23;
const RS_L: u32 = 1 << 24;
const RS_R: u32 = 1 << 25;

const STICK_DEAD: i32 = 16000;
const TRIGGER_DOWN: u8 = 100;
/// Задержка до повтора и шаг повтора (стрелки, стики).
const REPEAT_AFTER: Duration = Duration::from_millis(380);
const REPEAT_EVERY: Duration = Duration::from_millis(110);
const SCROLL_EVERY: Duration = Duration::from_millis(45);

fn name(bit: u32) -> &'static str {
    match bit {
        LT => "LT",
        RT => "RT",
        LS_U => "Up",
        LS_D => "Down",
        LS_L => "Left",
        LS_R => "Right",
        RS_U => "RUp",
        RS_D => "RDown",
        RS_L => "RLeft",
        RS_R => "RRight",
        b => BITS
            .iter()
            .find(|(m, _)| *m as u32 == b)
            .map(|(_, n)| *n)
            .unwrap_or(""),
    }
}

/// Сырые данные одного геймпада → набор битов (кнопки, курки, стики как кнопки).
pub(crate) fn mask(buttons: u16, lt: u8, rt: u8, lx: i16, ly: i16, rx: i16, ry: i16) -> u32 {
    let mut m = buttons as u32 & 0xF3FF;
    if lt > TRIGGER_DOWN {
        m |= LT;
    }
    if rt > TRIGGER_DOWN {
        m |= RT;
    }
    let dir = |x: i16, y: i16, u: u32, d: u32, l: u32, r: u32| -> u32 {
        let (x, y) = (x as i32, y as i32);
        if x.abs() < STICK_DEAD && y.abs() < STICK_DEAD {
            return 0;
        }
        // Только одно направление — по большей оси, иначе по диагонали скачет фокус.
        if y.abs() >= x.abs() {
            if y > 0 {
                u
            } else {
                d
            }
        } else if x > 0 {
            r
        } else {
            l
        }
    };
    m | dir(lx, ly, LS_U, LS_D, LS_L, LS_R) | dir(rx, ry, RS_U, RS_D, RS_L, RS_R)
}

fn repeats(bit: u32) -> bool {
    bit & (0x000F | LS_U | LS_D | LS_L | LS_R | RS_U | RS_D | RS_L | RS_R | LT | RT) != 0
}

fn held_names(m: u32) -> String {
    let mut out = Vec::new();
    for i in 0..26 {
        let b = 1u32 << i;
        if m & b != 0 {
            let n = name(b);
            if !n.is_empty() && !out.contains(&n) {
                out.push(n);
            }
        }
    }
    out.join(" ")
}

#[cfg(windows)]
fn read_all(alive: &mut [bool; 4], probe: &mut Instant) -> u32 {
    use windows::Win32::UI::Input::XboxController::{XInputGetState, XINPUT_STATE};
    // Опрос отключённого слота в XInput дорогой — пустые слоты проверяем раз в 2 секунды.
    let probe_now = probe.elapsed() > Duration::from_secs(2);
    if probe_now {
        *probe = Instant::now();
    }
    let mut all = 0u32;
    for (i, a) in alive.iter_mut().enumerate() {
        if !*a && !probe_now {
            continue;
        }
        let mut st = XINPUT_STATE::default();
        let r = unsafe { XInputGetState(i as u32, &mut st) };
        *a = r == 0;
        if r == 0 {
            let g = st.Gamepad;
            all |= mask(
                g.wButtons.0,
                g.bLeftTrigger,
                g.bRightTrigger,
                g.sThumbLX,
                g.sThumbLY,
                g.sThumbRX,
                g.sThumbRY,
            );
        }
    }
    all
}

#[cfg(not(windows))]
fn read_all(_alive: &mut [bool; 4], _probe: &mut Instant) -> u32 {
    0
}

fn emit(app: &AppHandle, bit: u32, cur: u32, rep: bool) {
    let n = name(bit);
    if n.is_empty() {
        return;
    }
    // 1.25.1: сочетания выполняет сам Rust (пауза и громкость — прямо в ядре), окно за игрой
    // могло отвечать с задержкой. Повтор при удержании — только для громкости.
    let md = MODIFIER.load(Ordering::Relaxed);
    if bit != md && cur & md != 0 {
        if let Some(a) = combo(n) {
            if !rep || a == "volup" || a == "voldown" {
                crate::desktop::emit_media(app, a);
            }
            return;
        }
    }
    let _ = app.emit(
        "pad",
        serde_json::json!({
            "b": n,
            "held": held_names(cur),
            "front": crate::game::glow_in_front(app),
            "rep": rep,
        }),
    );
}

/// Запуск потока опроса (из setup).
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::Builder::new()
        .name("glow-pad".into())
        .spawn(move || {
            let mut alive = [false; 4];
            let mut probe = Instant::now() - Duration::from_secs(10);
            let mut prev = 0u32;
            // Когда нажата каждая кнопка и когда был последний повтор.
            let mut since = [Instant::now(); 26];
            let mut last_rep = [Instant::now(); 26];
            loop {
                if !ON.load(Ordering::Relaxed) {
                    prev = 0;
                    std::thread::sleep(Duration::from_millis(500));
                    continue;
                }
                let cur = read_all(&mut alive, &mut probe);
                let now = Instant::now();
                for i in 0..26 {
                    let b = 1u32 << i;
                    if cur & b == 0 {
                        continue;
                    }
                    if prev & b == 0 {
                        since[i] = now;
                        last_rep[i] = now;
                        // Модификатор нажали чуть позже второй кнопки — это тоже сочетание.
                        if b == MODIFIER.load(Ordering::Relaxed) {
                            for j in 0..26 {
                                let o = 1u32 << j;
                                if o != b && prev & o != 0 && now - since[j] <= CHORD_GRACE {
                                    emit(&app, o, cur, false);
                                }
                            }
                        }
                        emit(&app, b, cur, false);
                    } else if repeats(b) {
                        let scroll = b & (RS_U | RS_D | RS_L | RS_R) != 0;
                        let wait = if scroll { SCROLL_EVERY } else { REPEAT_AFTER };
                        let step = if scroll { SCROLL_EVERY } else { REPEAT_EVERY };
                        if now - since[i] >= wait && now - last_rep[i] >= step {
                            last_rep[i] = now;
                            emit(&app, b, cur, true);
                        }
                    }
                }
                prev = cur;
                // Нет геймпада — опрашиваем редко.
                let idle = !alive.iter().any(|a| *a);
                std::thread::sleep(Duration::from_millis(if idle { 250 } else { 16 }));
            }
        })
        .ok();
}

/// Настройка «Геймпад»: выключено — поток спит. `modifier`: View, L3 или R3.
#[tauri::command]
pub fn pad_enable(on: bool, modifier: Option<String>) {
    ON.store(on, Ordering::Relaxed);
    let bit = match modifier.as_deref() {
        Some("L3") => 0x0040,
        Some("R3") => 0x0080,
        _ => 0x0020,
    };
    MODIFIER.store(bit, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mask_buttons_and_sticks() {
        assert_eq!(mask(0x1000, 0, 0, 0, 0, 0, 0), 0x1000);
        assert_eq!(mask(0, 255, 0, 0, 0, 0, 0), LT);
        assert_eq!(mask(0, 0, 0, 0, 30000, 0, 0), LS_U);
        assert_eq!(mask(0, 0, 0, -30000, 20000, 0, 0), LS_L);
        assert_eq!(mask(0, 0, 0, 3000, -3000, 0, -32768), RS_D);
        assert_eq!(name(LS_U), "Up");
        assert_eq!(held_names(0x0020 | 0x1000 | 0x0001 | LS_U), "Up View A");
    }
}
