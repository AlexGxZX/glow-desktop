//! «Прокси для онлайн-функций» (1.34, как в Android 2.2): Яндекс Музыка, тексты, перевод,
//! обложки, скробблинг, модели распознавания и обновления идут через прокси.
//! Обмен с телефоном (домашняя сеть) прокси не касается.
//! Формат: `хост:порт` или `http://хост:порт` — HTTP-прокси, `socks5://хост:порт` — SOCKS5.

use std::sync::Mutex;

/// (поколение, адрес): поколение растёт при каждой смене — агенты пересоздаются.
static PROXY: Mutex<(u64, String)> = Mutex::new((0, String::new()));

/// Привести запись к виду, понятному ureq. Пусто — без прокси.
pub fn normalize(spec: &str) -> Result<Option<String>, String> {
    let s = spec.trim();
    if s.is_empty() {
        return Ok(None);
    }
    let (scheme, rest) = match s.split_once("://") {
        Some((a, b)) => (a.to_ascii_lowercase(), b),
        None => ("http".to_string(), s),
    };
    let scheme = match scheme.as_str() {
        "http" => "http",
        "socks" | "socks5" | "socks5h" => "socks5",
        "socks4" => "socks4",
        _ => return Err("Прокси: поддерживаются http:// и socks5://".into()),
    };
    let rest = rest.trim_end_matches('/');
    let host_port = rest.rsplit('@').next().unwrap_or(rest);
    let (host, port) = host_port
        .rsplit_once(':')
        .ok_or("Прокси: укажи порт, например 127.0.0.1:1080")?;
    if host.is_empty() || port.parse::<u16>().map_or(true, |p| p == 0) {
        return Err("Прокси: неверный адрес или порт".into());
    }
    Ok(Some(format!("{scheme}://{rest}")))
}

pub fn current() -> Option<String> {
    let g = PROXY.lock().unwrap_or_else(|e| e.into_inner());
    (!g.1.is_empty()).then(|| g.1.clone())
}

fn generation() -> u64 {
    PROXY.lock().unwrap_or_else(|e| e.into_inner()).0
}

/// Построитель агента с текущим прокси.
pub fn builder() -> ureq::AgentBuilder {
    let b = ureq::AgentBuilder::new();
    match current().and_then(|p| ureq::Proxy::new(p).ok()) {
        Some(p) => b.proxy(p),
        None => b,
    }
}

/// Агент, который сам пересоздаётся после смены прокси.
pub struct Cached(Mutex<Option<(u64, ureq::Agent)>>);

impl Cached {
    pub const fn new() -> Self {
        Self(Mutex::new(None))
    }
    pub fn get(&self, make: impl FnOnce(ureq::AgentBuilder) -> ureq::Agent) -> ureq::Agent {
        let gen = generation();
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((have, a)) = g.as_ref() {
            if *have == gen {
                return a.clone();
            }
        }
        let a = make(builder());
        *g = Some((gen, a.clone()));
        a
    }
}

/// Прокси для обновлений (reqwest плагина обновлений): только HTTP.
pub fn updater_url() -> Option<tauri::Url> {
    current()
        .filter(|p| p.starts_with("http://"))
        .and_then(|p| p.parse().ok())
}

/// Задать прокси из настроек. Ответ — адрес в полном виде (пусто — напрямую).
#[tauri::command]
pub fn proxy_set(spec: String) -> Result<String, String> {
    let p = normalize(&spec)?.unwrap_or_default();
    let mut g = PROXY.lock().unwrap_or_else(|e| e.into_inner());
    if g.1 != p {
        g.0 += 1;
        g.1 = p.clone();
    }
    Ok(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forms() {
        assert_eq!(normalize("").unwrap(), None);
        assert_eq!(
            normalize(" 127.0.0.1:8080 ").unwrap().unwrap(),
            "http://127.0.0.1:8080"
        );
        assert_eq!(
            normalize("socks5://h:1080").unwrap().unwrap(),
            "socks5://h:1080"
        );
        assert_eq!(
            normalize("SOCKS://u:p@h:1080/").unwrap().unwrap(),
            "socks5://u:p@h:1080"
        );
        assert!(normalize("h").is_err());
        assert!(normalize("https://h:1").is_err());
        assert!(normalize("h:0").is_err());
    }
}
