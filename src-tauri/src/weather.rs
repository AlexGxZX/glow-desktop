//! Погода для «Glow под погоду» (1.36): Open-Meteo, без ключа. Запросы идут, только когда
//! пользователь сам выбрал город; туда уходит название города или его координаты.

use serde::Serialize;
use serde_json::Value;

use crate::net::get_json;

#[derive(Serialize, Debug, PartialEq)]
pub struct City {
    name: String,
    area: String,
    country: String,
    lat: f64,
    lon: f64,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Now {
    /// Код погоды WMO.
    code: i64,
    temp: f64,
}

fn parse_cities(v: &Value) -> Vec<City> {
    let s = |x: &Value, k: &str| x[k].as_str().unwrap_or_default().to_string();
    v["results"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|x| {
                    Some(City {
                        name: s(x, "name"),
                        area: s(x, "admin1"),
                        country: s(x, "country"),
                        lat: x["latitude"].as_f64()?,
                        lon: x["longitude"].as_f64()?,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_now(v: &Value) -> Option<Now> {
    let c = &v["current"];
    Some(Now {
        code: c["weather_code"].as_i64()?,
        temp: c["temperature_2m"].as_f64()?,
    })
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

/// Города с таким названием (до 8).
#[tauri::command]
pub async fn weather_city(name: String, lang: String) -> Result<Vec<City>, String> {
    let lang = if lang == "en" { "en" } else { "ru" };
    blocking(move || {
        let v = get_json(
            "https://geocoding-api.open-meteo.com/v1/search",
            &[
                ("name", name.trim()),
                ("count", "8"),
                ("language", lang),
                ("format", "json"),
            ],
        )?;
        Ok(parse_cities(&v))
    })
    .await
}

/// Погода сейчас. Координаты округляются до сотых: точнее для дождя за окном не нужно.
#[tauri::command]
pub async fn weather_now(lat: f64, lon: f64) -> Result<Now, String> {
    blocking(move || {
        let v = get_json(
            "https://api.open-meteo.com/v1/forecast",
            &[
                ("latitude", &format!("{lat:.2}")),
                ("longitude", &format!("{lon:.2}")),
                ("current", "weather_code,temperature_2m"),
            ],
        )?;
        parse_now(&v).ok_or_else(|| "непонятный ответ".to_string())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cities_and_weather_are_parsed() {
        let v = json!({"results":[
            {"name":"Пермь","latitude":58.01,"longitude":56.25,"country":"Россия","admin1":"Пермский край"},
            {"name":"Без координат"}
        ]});
        let c = parse_cities(&v);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].area, "Пермский край");
        assert!(parse_cities(&json!({"generationtime_ms": 0.5})).is_empty());

        let n = json!({"current":{"time":"2026-12-22T10:00","interval":900,"weather_code":73,"temperature_2m":-6.4}});
        assert_eq!(
            parse_now(&n),
            Some(Now {
                code: 73,
                temp: -6.4
            })
        );
        assert_eq!(parse_now(&json!({"error": true})), None);
    }
}
