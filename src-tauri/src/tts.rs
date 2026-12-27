//! Голос ведущего «Радио Glow» прямо на компьютере: TeraTTSv2 (TeraSpace, OpenRAIL-M, 2.4), раньше Supertonic 3 (2.2).
//! Новый голос понимает ударения: «+» перед гласной. Их ставит словарь RUAccent (Denis Petrov, MIT), см. `Stress`.
//! Скачивается по нажатию, дальше интернет не нужен. Без модели говорит голос Windows — это делает интерфейс.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use ort::session::Session;
use ort::value::Tensor;
use serde_json::{json, Value};
use tauri::AppHandle;
use unicode_normalization::UnicodeNormalization;

const SR: u32 = 44_100;
/// Отсчётов звука в одном кадре скрытого слоя и его ширина.
const HOP: usize = 512 * 6;
const DIM: usize = 24 * 6;
const STEPS: usize = 8;
/// Обычный темп; ведущий меняет его под настроение реплики.
const SPEED: f32 = 1.05;

macro_rules! at {
    ($f:literal) => {
        concat!(
            "https://huggingface.co/TeraSpace/TeraTTSv2/resolve/4c3bf2eb99c148cb657af10bd3bf717befb714c8/",
            $f
        )
    };
}
const FILES: [(&str, &str, u64, &str); 16] = [
    (
        "duration_predictor.onnx",
        at!("models/duration_predictor.onnx"),
        1_572_411,
        "15248b4751493fe48543f01164cd9b74d103b4483c63367a01c344442ebf03d8",
    ),
    (
        "text_encoder.onnx",
        at!("models/text_encoder.onnx"),
        27_910_305,
        "d59b7911fe9e465988f26bedbf7c34ef9b2c5588d9b0da5f86d41340a3324a12",
    ),
    (
        "sampler.onnx",
        at!("models/sampler_distilled_cfg3_8step.onnx"),
        256_417_643,
        "921a050f19794bf97234ca8ffc0298559eaca466d9f7f3b72ec41dfefb37acc6",
    ),
    (
        "vocoder.onnx",
        at!("models/vocoder.onnx"),
        101_416_199,
        "d4e4cf9a9b9de8cca28f309c4cb7735327322b5a764ba61dfc3706c3c7942c07",
    ),
    (
        "unicode_indexer.json",
        at!("unicode_indexer.json"),
        262_171,
        "c1ed0c0804b836bd0e38170ae7b5b00647d818c5f659fcf21fa0feea950aa04d",
    ),
    (
        "accents.json.gz",
        at!("ruaccent/dictionary/accents.json.gz"),
        20_954_156,
        "aa460ebba90de00fbbf3d41d121961f605b98667e45efb7920f127473b15515e",
    ),
    (
        "omographs.json.gz",
        at!("ruaccent/dictionary/omographs.json.gz"),
        219_047,
        "04a9e81c68d65f65ba493fe0110f99e79087548c2beeec3032e2b66e28706f36",
    ),
    (
        "yo_words.json.gz",
        at!("ruaccent/dictionary/yo_words.json.gz"),
        548_914,
        "a19fa89a964a0691d9fe4ee384783e3934904891843d8f59a1c480d67947a82a",
    ),
    (
        "ru_m5.ttl.npy",
        at!("styles/ru_m5/style_ttl.npy"),
        51_328,
        "6eccc64350dcc23a8e790eebd7abbec24b0055e6451d975deffa899885e26e99",
    ),
    (
        "ru_m5.dp.npy",
        at!("styles/ru_m5/style_dp.npy"),
        640,
        "79741747bb75e0dac2357c089bc923926c4a34fe46b5ce9f85376b14b8e59bf9",
    ),
    (
        "ru_f1.ttl.npy",
        at!("styles/ru_f1/style_ttl.npy"),
        51_328,
        "489cb6d10f3e2528d7ac4b3e4d8b01ca54d44b98d193dd26684b16c3a24bd9a7",
    ),
    (
        "ru_f1.dp.npy",
        at!("styles/ru_f1/style_dp.npy"),
        640,
        "189e1eabfccf8f0f76a6b10d84ba0fdde18de2ecc2c2e16e3a790f961db95382",
    ),
    (
        "eng_m3.ttl.npy",
        at!("styles/eng_m3/style_ttl.npy"),
        51_328,
        "f0ffd38329830d1556e1096d396c2a807626b9308eb12af84ea4733c712d8d01",
    ),
    (
        "eng_m3.dp.npy",
        at!("styles/eng_m3/style_dp.npy"),
        640,
        "dbcc78e880d2e7c6a45f4bff464ee90c9ba17a2599c9d3cc3dea2c0abcb94524",
    ),
    (
        "eng_f3.ttl.npy",
        at!("styles/eng_f3/style_ttl.npy"),
        51_328,
        "95fdfe490f5b3d3cf699495309177c405a38a89707bc9c711f93dc083fe099b6",
    ),
    (
        "eng_f3.dp.npy",
        at!("styles/eng_f3/style_dp.npy"),
        640,
        "8471b25d2db5281feebc6e03af5bfb413c647368d75cdd8cebc44be36def7948",
    ),
];
/// Голос из 2.2 (Supertonic 3): у кого он скачан, тот слушает его, пока не нажмёт «Скачать новый».
const OLD: [(&str, u64); 7] = [
    ("duration_predictor.onnx", 3_700_147),
    ("text_encoder.onnx", 36_416_150),
    ("vector_estimator.onnx", 256_534_781),
    ("vocoder.onnx", 101_424_195),
    ("unicode_indexer.json", 277_676),
    ("M1.json", 291_748),
    ("F1.json", 292_046),
];

/// Спокойная ведущая (2.4.1): ниже и без придыхания. Смесь поровну голосов ru_f2 и eng_f3 из TeraTTSv2. Весит 50 КБ
/// и едет вместе с Glow, поэтому скачивать голос заново не нужно.
const CALM: (&[u8], &[u8]) = (
    include_bytes!("../voice/calm_f.ttl.npy"),
    include_bytes!("../voice/calm_f.dp.npy"),
);

type Part = (Vec<usize>, Vec<f32>);
struct Voice {
    /// TeraTTSv2 (иначе Supertonic 3 из 2.2).
    new: bool,
    stress: Option<Stress>,
    length: Session,
    text: Session,
    flow: Session,
    wave: Session,
    index: Vec<i64>,
    styles: HashMap<String, (Part, Part)>,
}
static NET: Mutex<Option<Voice>> = Mutex::new(None);
static LOADING: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);

fn dir(data: &Path) -> PathBuf {
    data.join("models").join("teratts2")
}
fn old_dir(data: &Path) -> PathBuf {
    data.join("models").join("supertonic3")
}
fn whole(d: &Path, f: &str, size: u64) -> bool {
    fs::metadata(d.join(f)).is_ok_and(|m| m.len() == size)
}
fn ready(d: &Path) -> bool {
    FILES.iter().all(|f| whole(d, f.0, f.2))
}
fn old_ready(d: &Path) -> bool {
    OLD.iter().all(|f| whole(d, f.0, f.1))
}

/// Массив numpy: float32 подряд после заголовка.
fn npy(b: &[u8], dims: &[usize]) -> Result<Part, String> {
    let n: usize = dims.iter().product();
    let bad = || "файл голоса испорчен — удали голос и скачай ещё раз".to_string();
    let head = 10 + u16::from_le_bytes([*b.get(8).ok_or_else(bad)?, *b.get(9).ok_or_else(bad)?]) as usize;
    let d = b.get(head..head + n * 4).ok_or_else(bad)?;
    Ok((
        dims.to_vec(),
        d.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect(),
    ))
}

/// Кто говорит: выбор в настройках → голос модели. Английские фразы читают английские голоса.
fn who_is(voice: &str, lang: &str, new: bool) -> Option<&'static str> {
    Some(match (new, lang, voice) {
        (false, _, "M1") => "M1",
        (false, _, "F1" | "F2") => "F1",
        (true, "en", "M1") => "eng_m3",
        (true, "en", "F1" | "F2") => "eng_f3",
        (true, _, "M1") => "ru_m5",
        (true, _, "F1") => "ru_f1",
        (true, _, "F2") => "calm_f",
        _ => return None,
    })
}

// ================= Ударения (2.4) =================

/// Слова, которые пишутся одинаково, а читаются по-разному: в песнях и у ведущего почти всегда звучит этот вариант.
/// Остальные такие слова («замок», «атлас») не размечаем: модель сама решает по фразе.
const USUAL: &str = "мо+я тво+я дор+ога сто+ит р+уки н+оги глаз+а слов+а город+а мор+я пол+я лес+а д+уши ст+ены \
    р+еки г+оры г+убы +окна н+очи был+а жил+а пот+ом так+ая как+ая б+ольно больш+ая больш+ие пор+а цел+ую м+ало п+осле \
    стр+аны голос+а поезд+а берег+а вечер+а цвет+а сердц+а облак+а нач+ало плач+у стр+елы од+ин бл+изко высок+о уж+е \
    р+аза г+ода дел+а светл+о темн+о душ+а зеркал+а дв+ери крыл+о кр+ови колокол+а взял+а дал+а спал+а спал+и брал+а \
    звал+а ждал+а понял+а собрал+а волн+ы добр+ался кол+онках кол+онки напис+ал н+ашей сп+орю в+олнах п+илот";

const VOWELS: &str = "аеёиоуыэюя";
/// Слово известно, но ударение зависит от смысла.
const EITHER: u8 = 0x7f;
/// Вместо «е» на этом месте должна быть «ё».
const YO: u8 = 0x80;

/// Словарь RUAccent (3,2 млн слов) в сжатом виде: по 8 байт на слово, по порядку. Ищем прямо в файле, в памяти он не живёт.
struct Stress {
    file: fs::File,
    len: u64,
}

fn key(word: &str) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325u64;
    for b in word.bytes() {
        h = (h ^ b as u64).wrapping_mul(0x0100_0000_01b3);
    }
    h ^= h >> 32;
    h = h.wrapping_mul(0xd6e8_feb8_6659_fd93);
    (h ^ (h >> 32)) & !0xff
}

/// Прочитать `{ "слово": … }` из .json.gz, не держа его целиком в памяти.
fn each<V: serde::de::DeserializeOwned>(file: &Path, f: &mut dyn FnMut(&str, V)) -> Result<(), String> {
    struct Go<'a, V>(&'a mut dyn FnMut(&str, V));
    impl<'de, V: serde::de::DeserializeOwned> serde::de::Visitor<'de> for Go<'_, V> {
        type Value = ();
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("словарь")
        }
        fn visit_map<A: serde::de::MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
            while let Some((k, v)) = m.next_entry::<String, V>()? {
                (self.0)(&k, v);
            }
            Ok(())
        }
    }
    let r = fs::File::open(file).map_err(|e| e.to_string())?;
    let r = std::io::BufReader::with_capacity(1 << 16, flate2::read::GzDecoder::new(r));
    serde::Deserializer::deserialize_map(&mut serde_json::Deserializer::from_reader(r), Go(f))
        .map_err(|e| e.to_string())
}

fn mark(with_plus: &str) -> Option<u8> {
    let i = with_plus.chars().position(|c| c == '+')?;
    (i < EITHER as usize).then_some(i as u8)
}

impl Stress {
    fn build(d: &Path, to: &Path) -> Result<(), String> {
        let mut all: HashMap<u64, u8> = HashMap::with_capacity(3_400_000);
        each::<String>(&d.join("accents.json.gz"), &mut |k, v| {
            if let Some(i) = mark(&v) {
                all.insert(key(k), i);
            }
        })?;
        each::<serde::de::IgnoredAny>(&d.join("omographs.json.gz"), &mut |k, _| {
            all.insert(key(k), EITHER);
        })?;
        each::<String>(&d.join("yo_words.json.gz"), &mut |k, v| {
            if let Some(i) = v.chars().position(|c| c == 'ё').filter(|i| *i < EITHER as usize) {
                all.insert(key(k), YO | i as u8);
            }
        })?;
        let mut v: Vec<u64> = all.into_iter().map(|(k, i)| k | i as u64).collect();
        v.sort_unstable();
        let mut b = Vec::with_capacity(v.len() * 8);
        v.iter().for_each(|x| b.extend(x.to_le_bytes()));
        let part = to.with_extension("part");
        fs::write(&part, b).map_err(|e| e.to_string())?;
        fs::rename(&part, to).map_err(|e| e.to_string())
    }

    fn open(d: &Path) -> Result<Stress, String> {
        let f = d.join("stress.bin");
        if !fs::metadata(&f).is_ok_and(|m| m.len() > 8_000_000) {
            Self::build(d, &f)?;
        }
        let file = fs::File::open(&f).map_err(|e| e.to_string())?;
        let len = file.metadata().map_err(|e| e.to_string())?.len() / 8;
        Ok(Stress { file, len })
    }

    fn find(&mut self, word: &str) -> Option<u8> {
        use std::io::{Read, Seek, SeekFrom};
        let k = key(word);
        let (mut a, mut z) = (0, self.len);
        while a < z {
            let m = (a + z) / 2;
            let mut b = [0u8; 8];
            self.file.seek(SeekFrom::Start(m * 8)).ok()?;
            self.file.read_exact(&mut b).ok()?;
            let v = u64::from_le_bytes(b);
            match (v & !0xff).cmp(&k) {
                std::cmp::Ordering::Equal => return Some(v as u8),
                std::cmp::Ordering::Less => a = m + 1,
                std::cmp::Ordering::Greater => z = m,
            }
        }
        None
    }

    fn word(&mut self, w: &str) -> String {
        let low = w.to_lowercase();
        if low.contains(['+', 'ё']) || low.chars().filter(|c| VOWELS.contains(*c)).count() < 2 {
            return w.into();
        }
        let usual = USUAL.split_whitespace().find(|u| u.replace('+', "") == low).and_then(mark);
        let Some(at) = usual.or_else(|| self.find(&low)).filter(|a| *a != EITHER) else {
            return w.into();
        };
        let i = (at & !YO) as usize;
        w.chars()
            .enumerate()
            .map(|(n, c)| match (n == i, at & YO != 0) {
                (true, true) => (if c.is_uppercase() { "Ё" } else { "ё" }).to_string(),
                (true, false) => format!("+{c}"),
                _ => c.to_string(),
            })
            .collect()
    }

    /// Расставить «+» перед ударными гласными. Уже размеченные слова не трогаем.
    fn text(&mut self, s: &str) -> String {
        let (mut out, mut w) = (String::new(), String::new());
        for c in s.chars().chain(['\n']) {
            if c == '+' || matches!(c, 'а'..='я' | 'А'..='Я' | 'ё' | 'Ё') {
                w.push(c);
                continue;
            }
            if !w.is_empty() {
                out.push_str(&self.word(&w));
                w.clear();
            }
            out.push(c);
        }
        out.pop();
        plus(&out)
    }
}

/// «+» остаётся только перед русской гласной: в «C++» и «+7» это не ударение.
fn plus(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let vowel = |i: usize| c.get(i).is_some_and(|x| x.to_lowercase().any(|x| VOWELS.contains(x)));
    (0..c.len()).map(|i| if c[i] == '+' && !vowel(i + 1) { ' ' } else { c[i] }).collect()
}

fn style(file: &Path) -> Result<(Part, Part), String> {
    let v: Value = serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    fn flat(v: &Value, out: &mut Vec<f32>) {
        match v {
            Value::Array(a) => a.iter().for_each(|x| flat(x, out)),
            v => out.push(v.as_f64().unwrap_or(0.0) as f32),
        }
    }
    let part = |k: &str| {
        let dims: Vec<usize> = v[k]["dims"]
            .as_array()
            .map(|a| a.iter().map(|x| x.as_u64().unwrap_or(0) as usize).collect())
            .unwrap_or_default();
        let mut d = Vec::new();
        flat(&v[k]["data"], &mut d);
        (dims, d)
    };
    Ok((part("style_ttl"), part("style_dp")))
}

/// Текст в том виде, в каком его ждёт модель.
fn prepare(text: &str, lang: &str) -> String {
    let mut s = String::new();
    for c in text.nfkd() {
        let c = match c {
            '–' | '‑' | '—' => '-',
            '“' | '”' | '«' | '»' | '„' => '"',
            '‘' | '’' | '´' | '`' => '\'',
            '_' | '[' | ']' | '|' | '/' | '#' | '\\' | '\n' | '\t' => ' ',
            '♥' | '☆' | '♡' | '©' => continue,
            c if (c as u32) >= 0x1F000 || (0x2600..0x27C0).contains(&(c as u32)) => continue,
            c => c,
        };
        if c == ' ' && (s.is_empty() || s.ends_with(' ')) {
            continue;
        }
        if ",.!?;:".contains(c) && s.ends_with(' ') {
            s.pop();
        }
        s.push(c);
    }
    let s = s.trim().to_string();
    let dot = if s.ends_with(|c: char| ".!?;:,'\")…".contains(c)) {
        ""
    } else {
        "."
    };
    format!("<{lang}>{s}{dot}</{lang}>")
}

fn t<T: ort::value::PrimitiveTensorElementType + std::fmt::Debug + Clone + 'static>(
    dims: Vec<usize>,
    v: Vec<T>,
) -> Result<Tensor<T>, String> {
    Tensor::from_array((dims, v)).map_err(|e| e.to_string())
}

impl Voice {
    fn open(d: &Path, new: bool) -> Result<Voice, String> {
        let s = |f: &str| crate::ear::session(&d.join(f));
        Ok(Voice {
            new,
            // Без словаря голос тоже говорит, просто ударения угадывает сам.
            stress: if new { Stress::open(d).ok() } else { None },
            length: s("duration_predictor.onnx")?,
            text: s("text_encoder.onnx")?,
            flow: s(if new { "sampler.onnx" } else { "vector_estimator.onnx" })?,
            wave: s("vocoder.onnx")?,
            index: serde_json::from_slice(
                &fs::read(d.join("unicode_indexer.json")).map_err(|e| e.to_string())?,
            )
            .map_err(|e| e.to_string())?,
            styles: HashMap::new(),
        })
    }

    fn say(
        &mut self,
        d: &Path,
        text: &str,
        lang: &str,
        who: &str,
        pace: f32,
    ) -> Result<Vec<f32>, String> {
        let bad = |e: ort::Error| e.to_string();
        if !self.styles.contains_key(who) {
            let s = if self.new {
                let part = |f: &str| fs::read(d.join(format!("{who}.{f}.npy"))).map_err(|e| e.to_string());
                let (ttl, dp) = match who {
                    "calm_f" => (CALM.0.to_vec(), CALM.1.to_vec()),
                    _ => (part("ttl")?, part("dp")?),
                };
                (npy(&ttl, &[1, 50, 256])?, npy(&dp, &[1, 8, 16])?)
            } else {
                style(&d.join(format!("{who}.json")))?
            };
            self.styles.insert(who.into(), s);
        }
        let (ttl, dp) = self.styles[who].clone();
        let index = &self.index;
        let feed = |s: &str| -> Result<_, String> {
            let ids: Vec<i64> = s
                .chars()
                .map(|c| index.get(c as usize).copied().unwrap_or(-1))
                // Знак, которого модель не знает, просто пропускаем.
                .filter(|i| *i >= 0)
                .collect();
            let n = ids.len();
            Ok((t(vec![1, n], ids)?, t(vec![1, 1, n], vec![1f32; n])?))
        };
        let bare = prepare(&plus(text).replace('+', ""), lang);
        let full = match self.stress.as_mut() {
            Some(s) if lang == "ru" => prepare(&s.text(text), lang),
            _ => bare.clone(),
        };
        let (ids, mask) = feed(&full)?;
        let ttl = t(ttl.0, ttl.1)?;
        // Длину модель считает по тексту без знаков ударения.
        let secs = {
            let dp = t(dp.0, dp.1)?;
            let (ids, mask) = feed(&bare)?;
            let o = self
                .length
                .run(ort::inputs!["text_ids" => &ids, "style_dp" => &dp, "text_mask" => &mask])
                .map_err(bad)?;
            let (_, v) = o[0].try_extract_tensor::<f32>().map_err(bad)?;
            v.first().copied().unwrap_or(0.0) / pace
        };
        if !(0.2..60.0).contains(&secs) {
            return Err("голос не справился с этой фразой".into());
        }
        let (dims, emb) = {
            let o = self
                .text
                .run(ort::inputs!["text_ids" => &ids, "style_ttl" => &ttl, "text_mask" => &mask])
                .map_err(bad)?;
            let (s, v) = o[0].try_extract_tensor::<f32>().map_err(bad)?;
            (
                s.iter().map(|x| *x as usize).collect::<Vec<_>>(),
                v.to_vec(),
            )
        };
        let emb = t(dims, emb)?;
        let len = (secs * SR as f32) as usize;
        let frames = len.div_ceil(HOP);
        let mut x = noise(DIM * frames);
        let lat = t(vec![1, 1, frames], vec![1f32; frames])?;
        if self.new {
            // Ученик модели проходит весь путь за один шаг.
            let xt = t(vec![1, DIM, frames], x)?;
            let guide = t(vec![1], vec![3f32])?;
            let o = self
                .flow
                .run(ort::inputs![
                    "initial_latent" => &xt, "text_emb" => &emb, "style_ttl" => &ttl, "latent_mask" => &lat,
                    "text_mask" => &mask, "guidance" => &guide
                ])
                .map_err(bad)?;
            x = o[0].try_extract_tensor::<f32>().map_err(bad)?.1.to_vec();
        }
        let total = t(vec![1], vec![STEPS as f32])?;
        for i in 0..if self.new { 0 } else { STEPS } {
            let now = t(vec![1], vec![i as f32])?;
            let xt = t(vec![1, DIM, frames], x)?;
            let o = self
                .flow
                .run(ort::inputs![
                    "noisy_latent" => &xt, "text_emb" => &emb, "style_ttl" => &ttl, "latent_mask" => &lat,
                    "text_mask" => &mask, "current_step" => &now, "total_step" => &total
                ])
                .map_err(bad)?;
            x = o["denoised_latent"]
                .try_extract_tensor::<f32>()
                .map_err(bad)?
                .1
                .to_vec();
        }
        let xt = t(vec![1, DIM, frames], x)?;
        let o = self.wave.run(ort::inputs!["latent" => &xt]).map_err(bad)?;
        let (_, w) = o[0].try_extract_tensor::<f32>().map_err(bad)?;
        let mut w = w[..len.min(w.len())].to_vec();
        let peak = w.iter().fold(0f32, |a, x| a.max(x.abs()));
        if !peak.is_finite() || peak < 1e-4 {
            return Err("голос промолчал".into());
        }
        let g = level(&w, peak);
        // Края сводим к нулю, чтобы не щёлкало.
        let (n, edge) = (w.len(), 400.min(w.len() / 2));
        for (i, x) in w.iter_mut().enumerate() {
            let k = (i.min(n - 1 - i) as f32 / edge as f32).min(1.0);
            *x *= g * k;
        }
        Ok(w)
    }
}

/// Во сколько раз усилить фразу. Раньше голоса ровняли по пику, и высокий звучал на 4 дБ громче остальных;
/// теперь — по громкости для слуха, −19 LUFS. Совсем короткую фразу измерить нельзя: её ставим по пику потише.
fn level(w: &[f32], peak: f32) -> f32 {
    let loud = ebur128::EbuR128::new(1, SR, ebur128::Mode::I)
        .and_then(|mut m| {
            m.add_frames_f32(w)?;
            m.loudness_global()
        })
        .ok()
        .filter(|l| l.is_finite());
    let g = loud.map_or(0.6 / peak, |l| 10f64.powf((-19.0 - l) / 20.0) as f32);
    g.min(0.89 / peak)
}

/// Нормальный шум: каждый раз новый, поэтому одна фраза звучит чуть по-разному.
fn noise(n: usize) -> Vec<f32> {
    let mut s = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(1, |d| d.as_nanos() as u64)
        | 1;
    let mut u = move || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        ((s >> 11) as f64 / (1u64 << 53) as f64).max(1e-12)
    };
    (0..n)
        .map(|_| ((-2.0 * u().ln()).sqrt() * (std::f64::consts::TAU * u()).cos()) as f32)
        .collect()
}

fn wav(x: &[f32]) -> Vec<u8> {
    let len = x.len() as u32 * 2;
    let mut b = Vec::with_capacity(44 + len as usize);
    b.extend(b"RIFF");
    b.extend((36 + len).to_le_bytes());
    b.extend(b"WAVEfmt ");
    b.extend(16u32.to_le_bytes());
    b.extend(1u16.to_le_bytes());
    b.extend(1u16.to_le_bytes());
    b.extend(SR.to_le_bytes());
    b.extend((SR * 2).to_le_bytes());
    b.extend(2u16.to_le_bytes());
    b.extend(16u16.to_le_bytes());
    b.extend(b"data");
    b.extend(len.to_le_bytes());
    for v in x {
        b.extend(((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    b
}

// ================= Команды =================

#[tauri::command]
pub fn tts_status(app: AppHandle) -> Value {
    let data = crate::data_dir(&app);
    let new = ready(&dir(&data));
    let old = !new && old_ready(&old_dir(&data));
    json!({ "ready": new || old, "old": old, "mb": FILES.iter().map(|f| f.2).sum::<u64>() / 1_000_000 })
}

/// Скачать голос; ход — событие `tts-progress` {done, total}.
#[tauri::command]
pub async fn tts_download(app: AppHandle) -> Result<(), String> {
    if LOADING.swap(true, Ordering::SeqCst) {
        return Err("голос уже скачивается".into());
    }
    STOP.store(false, Ordering::SeqCst);
    let r = tauri::async_runtime::spawn_blocking(move || {
        let data = crate::data_dir(&app);
        let d = dir(&data);
        crate::ear::fetch(&app, &d, &FILES, "tts-progress", &STOP)?;
        let _ = Stress::open(&d);
        // Прежний голос больше не нужен: новый его полностью заменяет.
        *NET.lock().unwrap_or_else(|e| e.into_inner()) = None;
        let _ = fs::remove_dir_all(old_dir(&data));
        Ok(())
    })
    .await
    .map_err(|e| e.to_string());
    LOADING.store(false, Ordering::SeqCst);
    r?
}

#[tauri::command]
pub fn tts_cancel() {
    STOP.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn tts_delete(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        *NET.lock().unwrap_or_else(|e| e.into_inner()) = None;
        let data = crate::data_dir(&app);
        for d in [dir(&data), old_dir(&data)] {
            if d.exists() {
                fs::remove_dir_all(d).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Сказать фразу: WAV 44,1 кГц. `free` — больше говорить не придётся, память модели можно отдать.
#[tauri::command]
pub async fn tts_say(
    app: AppHandle,
    text: String,
    lang: String,
    voice: String,
    free: bool,
    pace: Option<f32>,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut g = NET.lock().unwrap_or_else(|e| e.into_inner());
        if free {
            *g = None;
            return Ok(tauri::ipc::Response::new(Vec::new()));
        }
        let data = crate::data_dir(&app);
        let new = ready(&dir(&data));
        let d = if new { dir(&data) } else { old_dir(&data) };
        if !new && !old_ready(&d) {
            return Err("голос не скачан".to_string());
        }
        let who = who_is(&voice, &lang, new)
            .filter(|_| ["ru", "en"].contains(&lang.as_str()))
            .ok_or("нет такого голоса")?;
        if g.as_ref().is_none_or(|v| v.new != new) {
            *g = Some(Voice::open(&d, new)?);
        }
        let text: String = text.chars().take(400).collect();
        let pace = pace.unwrap_or(SPEED).clamp(0.8, 1.3);
        let w = g.as_mut().unwrap().say(&d, &text, &lang, who, pace)?;
        Ok(tauri::ipc::Response::new(wav(&w)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_loudness() {
        // Тихий ровный и громкий с одиноким пиком: после выравнивания громкость одна, пик не выше 0,89.
        let tone = |a: f32, spike: f32| {
            let mut w: Vec<f32> = (0..SR * 3).map(|i| a * (i as f32 * 0.03).sin()).collect();
            w[SR as usize] = spike;
            w
        };
        let loud = |w: &[f32]| {
            let peak = w.iter().fold(0f32, |a, x| a.max(x.abs()));
            let g = level(w, peak);
            assert!(g * peak < 0.891);
            let w: Vec<f32> = w.iter().map(|x| x * g).collect();
            let mut m = ebur128::EbuR128::new(1, SR, ebur128::Mode::I).unwrap();
            m.add_frames_f32(&w).unwrap();
            m.loudness_global().unwrap()
        };
        assert!((loud(&tone(0.05, 0.05)) + 19.0).abs() < 0.2);
        assert!((loud(&tone(0.4, 0.95)) + 19.0).abs() < 0.2);
        assert!((level(&[0.5; 400], 0.5) - 1.2).abs() < 1e-3);
    }

    #[test]
    fn text_for_voice() {
        assert_eq!(
            prepare("«Ночь»  — моя 🎵 , да", "ru"),
            "<ru>\"Ночь\" - моя, да.</ru>"
        );
        assert_eq!(prepare("Hey!", "en"), "<en>Hey!</en>");
        assert_eq!(prepare("й", "ru").chars().count(), 4 + 2 + 1 + 5);
        assert_eq!(wav(&[0.0, 1.0]).len(), 48);
    }

    #[test]
    fn voices_and_plus() {
        assert_eq!(who_is("M1", "ru", true), Some("ru_m5"));
        assert_eq!(who_is("F1", "ru", true), Some("ru_f1"));
        assert_eq!(who_is("F2", "ru", true), Some("calm_f"));
        assert_eq!(who_is("F2", "ru", false), Some("F1"));
        assert!(npy(CALM.0, &[1, 50, 256]).unwrap().1.iter().all(|x| x.is_finite()));
        assert!(npy(CALM.1, &[1, 8, 16]).unwrap().1.iter().all(|x| x.is_finite()));
        assert_eq!(who_is("F1", "en", true), Some("eng_f3"));
        assert_eq!(who_is("F1", "ru", false), Some("F1"));
        assert_eq!(who_is("../x", "ru", true), None);
        assert_eq!(plus("C++, +7 и м+оре"), "C  ,  7 и м+оре");
        // Каждое слово списка размечено один раз и перед гласной.
        for w in USUAL.split_whitespace() {
            assert_eq!(w.matches('+').count(), 1, "{w}");
            assert_eq!(plus(w), w);
        }
    }

    #[test]
    fn stress_dictionary() {
        use std::io::Write;
        let d = std::env::temp_dir().join(format!("glow-stress-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        let put = |n: &str, s: &str| {
            let mut z = flate2::write::GzEncoder::new(fs::File::create(d.join(n)).unwrap(), Default::default());
            z.write_all(s.as_bytes()).unwrap();
            z.finish().unwrap();
        };
        put("accents.json.gz", r#"{"погромче":"погр+омче","замок":"з+амок","уже":"+уже","эфире":"эф+ире"}"#);
        put("omographs.json.gz", r#"{"замок":["з+амок","зам+ок"],"уже":["+уже","уж+е"]}"#);
        put("yo_words.json.gz", r#"{"еще":"ещё"}"#);
        let f = d.join("stress.bin");
        Stress::build(&d, &f).unwrap();
        let file = fs::File::open(&f).unwrap();
        let mut s = Stress { len: file.metadata().unwrap().len() / 8, file };
        assert_eq!(
            s.text("Погромче! Замок уже в Эфире, Еще м+оре Glow."),
            "Погр+омче! Замок уж+е в Эф+ире, Ещё м+оре Glow."
        );
        fs::remove_dir_all(&d).unwrap();
    }

    /// GLOW_TTS — папка с файлами модели (TeraTTSv2), GLOW_ONNX — библиотека ONNX Runtime, результат — /tmp/voicew/tts-*.wav.
    #[test]
    #[ignore]
    fn real_voice() {
        let d = PathBuf::from(std::env::var("GLOW_TTS").unwrap());
        assert!(ready(&d));
        let t = std::time::Instant::now();
        let mut v = Voice::open(&d, true).unwrap();
        println!("открылся за {:?}", t.elapsed());
        println!("{}", v.stress.as_mut().unwrap().text("Прогноз погоды: в колонках громко, местами басы! Эту песню ты слушал уже семнадцать раз. «Группа крови», Земфира."));
        for (i, (who, lang, text)) in [
            ("ru_m5", "ru", "Ты на волне Радио Glow. Это была «Последний трамвай», а сейчас — Night Drive."),
            ("ru_f1", "ru", "Йод, ёлка и ещё немного музыки. Поехали!"),
            ("calm_f", "ru", "Радио Glow снова в эфире. Первой идёт «Последний трамвай», исполняет Земфира."),
            ("eng_f3", "en", "You are listening to Glow Radio. Next up: Neon Coast."),
        ]
        .into_iter()
        .enumerate()
        {
            let t = std::time::Instant::now();
            let w = v.say(&d, text, lang, who, SPEED).unwrap();
            println!("{i}: {:.1} с за {:?}", w.len() as f32 / SR as f32, t.elapsed());
            fs::write(format!("/tmp/voicew/tts-{i}.wav"), wav(&w)).unwrap();
        }
    }
}
