//! Миниатюры обложек (1.39.1): `stream://…/обложка.jpg?s=128`.
//!
//! Список и сетка просят картинку нужного размера. Без этого браузер держал в памяти оригиналы:
//! сотня обложек по 1500–3000 точек — это сотни мегабайт. Готовые миниатюры лежат в кэше обложек
//! (`covers/thumbs`), папку можно удалить. Не вышло — отдаём оригинал, как раньше.

use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageReader};
use tauri::http::{Request, Response};
use tauri::AppHandle;

/// Больше двух картинок сразу не раскодируем: быстрая прокрутка не должна съесть память.
static SLOTS: [Mutex<()>; 2] = [Mutex::new(()), Mutex::new(())];

/// Размер из адреса. Берём только несколько размеров, чтобы кэш не разрастался.
fn wanted(query: Option<&str>) -> Option<u32> {
    let n: u32 = query?
        .split('&')
        .find_map(|p| p.strip_prefix("s="))?
        .parse()
        .ok()?;
    [128, 512, 768, 1280].into_iter().find(|s| n <= *s)
}

pub fn response(app: &AppHandle, req: &Request<Vec<u8>>) -> Option<Response<Vec<u8>>> {
    if *req.method() != tauri::http::Method::GET {
        return None;
    }
    let size = wanted(req.uri().query())?;
    let raw = req.uri().path();
    let path = PathBuf::from(super::percent_decode(raw.strip_prefix('/').unwrap_or(raw)));
    let (data, mime) = thumb(&super::cover_dir(app).join("thumbs"), &path, size)?;
    Response::builder()
        .header("Content-Type", mime)
        .header("Access-Control-Allow-Origin", "*")
        .header("Content-Length", data.len().to_string())
        .body(data)
        .ok()
}

/// Небольшая обложка для виджета OBS (2.4): миниатюра, а если файл и так мал — он сам.
pub fn small(app: &AppHandle, path: &str, size: u32) -> Option<(Vec<u8>, &'static str)> {
    let p = Path::new(path);
    if let Some(x) = thumb(&super::cover_dir(app).join("thumbs"), p, size) {
        return Some(x);
    }
    let mime = super::mime_for(&super::ext_of(p)?).filter(|m| m.starts_with("image/"))?;
    fs::read(p).ok().map(|b| (b, mime))
}

fn mime(b: &[u8]) -> &'static str {
    if b.starts_with(&[0x89, b'P']) {
        "image/png"
    } else {
        "image/jpeg"
    }
}

/// None — миниатюра не нужна (оригинал и так небольшой) или не получилась.
fn thumb(dir: &Path, path: &Path, size: u32) -> Option<(Vec<u8>, &'static str)> {
    let ext = super::ext_of(path)?;
    // GIF бывает живым, поэтому его не трогаем.
    if !["jpg", "jpeg", "png", "webp", "bmp"].contains(&ext.as_str()) {
        return None;
    }
    let meta = fs::metadata(path).ok()?;
    let time = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis());
    let key = super::hash_bytes(format!("{}|{time}|{}", path.display(), meta.len()).as_bytes());
    let file = dir.join(format!("{key}-{size}"));
    let ready = || fs::read(&file).ok().filter(|b| b.len() > 64);
    if let Some(b) = ready() {
        let m = mime(&b);
        return Some((b, m));
    }
    let dim = imagesize::size(path).ok()?;
    let short = dim.width.min(dim.height) as u32;
    if short == 0 || short <= size + size / 4 {
        return None;
    }
    let slot = key.bytes().last().unwrap_or(0) as usize % SLOTS.len();
    let _g = SLOTS[slot].lock().unwrap_or_else(|e| e.into_inner());
    if let Some(b) = ready() {
        let m = mime(&b);
        return Some((b, m));
    }
    let b = shrink(path, size)?;
    let _ = fs::create_dir_all(dir);
    // Через временный файл: оборванная запись не останется битой картинкой.
    let tmp = dir.join(format!("{key}-{size}.tmp"));
    if fs::write(&tmp, &b).is_ok() {
        let _ = fs::rename(&tmp, &file);
    }
    let m = mime(&b);
    Some((b, m))
}

/// Короткая сторона станет `size`. Поворот из EXIF и цветовой профиль сохраняются.
fn shrink(path: &Path, size: u32) -> Option<Vec<u8>> {
    let mut dec = ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .into_decoder()
        .ok()?;
    let icc = dec.icc_profile().ok().flatten();
    let turn = dec.orientation().ok();
    let img = DynamicImage::from_decoder(dec).ok()?;
    let k = size as f64 / img.width().min(img.height()).max(1) as f64;
    let n = |v: u32| ((v as f64 * k).round() as u32).max(1);
    let (w, h) = (n(img.width()), n(img.height()));
    let mut img = img.resize_exact(w, h, FilterType::CatmullRom);
    if let Some(t) = turn {
        img.apply_orientation(t);
    }
    let mut out = Cursor::new(Vec::new());
    let clear = img.color().has_alpha() && img.to_rgba8().pixels().any(|p| p[3] < 255);
    if clear {
        let mut e = PngEncoder::new(&mut out);
        if let Some(p) = icc {
            let _ = e.set_icc_profile(p);
        }
        DynamicImage::ImageRgba8(img.to_rgba8())
            .write_with_encoder(e)
            .ok()?;
    } else {
        let mut e = JpegEncoder::new_with_quality(&mut out, 90);
        if let Some(p) = icc {
            let _ = e.set_icc_profile(p);
        }
        DynamicImage::ImageRgb8(img.to_rgb8())
            .write_with_encoder(e)
            .ok()?;
    }
    Some(out.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_are_limited() {
        assert_eq!(wanted(Some("s=128")), Some(128));
        assert_eq!(wanted(Some("x=1&s=300")), Some(512));
        assert_eq!(wanted(Some("s=9000")), None);
        assert_eq!(wanted(Some("s=abc")), None);
        assert_eq!(wanted(None), None);
    }

    #[test]
    fn shrinks_once_and_leaves_small_alone() {
        let dir = std::env::temp_dir().join(format!("glow-thumbs-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let big = dir.join("обложка.png");
        let pic = image::RgbImage::from_fn(900, 1200, |x, _| image::Rgb([(x / 4) as u8, 90, 200]));
        pic.save(&big).unwrap();
        let t = dir.join("thumbs");
        let (b, m) = thumb(&t, &big, 128).unwrap();
        assert_eq!(m, "image/jpeg");
        let r = image::load_from_memory(&b).unwrap();
        assert_eq!((r.width(), r.height()), (128, 171));
        assert_eq!(thumb(&t, &big, 128).unwrap().0, b);
        assert_eq!(fs::read_dir(&t).unwrap().count(), 1);
        // Для большого размера оригинала хватает.
        assert!(thumb(&t, &big, 1280).is_none());
        // Прозрачность остаётся, битый файл не роняет.
        let clear = dir.join("clear.png");
        image::RgbaImage::from_pixel(700, 700, image::Rgba([1, 2, 3, 60])).save(&clear).unwrap();
        assert_eq!(thumb(&t, &clear, 512).unwrap().1, "image/png");
        let bad = dir.join("bad.jpg");
        fs::write(&bad, b"not a picture").unwrap();
        assert!(thumb(&t, &bad, 128).is_none());
        let _ = fs::remove_dir_all(&dir);
    }
}
