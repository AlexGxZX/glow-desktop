//! Диджей (1.39): сведение двух треков по долям.
//!
//! План составляет интерфейс (`djPlan` в pure.js) по картам обоих треков (`structure.rs`):
//! где в уходящем треке начинается фраза, с какой доли вступает новый и во сколько раз
//! подогнать его темп. Здесь — исполнение до сэмпла:
//! - «сведение»: верх и середина нового трека входят под играющий, на середине за одну долю
//!   меняются басы (две бочки вместе не звучат), потом уходит старый;
//! - «эхо», когда темпы далеки: бас старого трека тает за такт, хвост уходит в эхо по долям,
//!   новый вступает с сильной доли.
//! Темп нового трека после перехода плавно возвращается к своему, высота звука не меняется.

use serde::Deserialize;

use super::Voice;

/// План перехода к подготовленному треку. Время — секунды.
#[derive(Deserialize, Clone, Copy, Default, Debug)]
#[serde(default)]
pub struct Cue {
    /// С какого места играть новый трек (сильная доля).
    pub from: f64,
    /// Место в уходящем треке, где переход начинается.
    pub at: f64,
    /// Длина перехода и момент смены треков от его начала.
    pub len: f64,
    pub swap: f64,
    pub echo: bool,
    /// Доля уходящего трека.
    pub beat: f64,
    /// Скорость нового трека, пока он звучит вместе со старым…
    pub ratio: f64,
    /// …до этого места нового трека; потом за `ramp` секунд — к обычной.
    pub hold: f64,
    pub ramp: f64,
}

impl Cue {
    pub fn ok(&self) -> bool {
        [self.from, self.at, self.len, self.swap, self.beat, self.ratio, self.hold, self.ramp]
            .iter()
            .all(|v| v.is_finite() && *v >= 0.0)
            && self.len > 0.5
            && self.swap <= self.len
            && self.beat > 0.2
            && (0.8..=1.25).contains(&self.ratio)
    }

    /// Скорость на месте `t` нового трека.
    pub fn tempo(&self, t: f64) -> f64 {
        if t <= self.hold {
            self.ratio
        } else if t < self.hold + self.ramp {
            let k = (t - self.hold) / self.ramp;
            // Ступеньками по 0,1 %: так реже пересчёт.
            ((self.ratio + (1.0 - self.ratio) * k) * 1000.0).round() / 1000.0
        } else {
            1.0
        }
    }
}

/// Нижние частоты: два однополюсных фильтра подряд. Верх — это сигнал минус низ,
/// поэтому при равных уровнях звук остаётся бит в бит прежним.
#[derive(Default, Clone, Copy)]
struct Low([f32; 4]);

impl Low {
    fn run(&mut self, x: [f32; 2], k: f32) -> [f32; 2] {
        let s = &mut self.0;
        s[0] += k * (x[0] - s[0]);
        s[1] += k * (x[1] - s[1]);
        s[2] += k * (s[0] - s[2]);
        s[3] += k * (s[1] - s[3]);
        [s[2], s[3]]
    }
}

pub struct Dj {
    /// До смены — входящий трек, после — уходящий.
    pub other: Voice,
    pub swapped: bool,
    echo: bool,
    /// Номер кадра перехода; меньше нуля — ждём начала внутри буфера.
    i: i64,
    len: i64,
    swap: i64,
    beat: i64,
    k: f32,
    low_a: Low,
    low_b: Low,
    ring: Vec<f32>,
    at: usize,
    ta: Vec<f32>,
    tb: Vec<f32>,
}

impl Dj {
    /// `wait` — через сколько кадров начинается переход.
    pub fn new(other: Voice, c: &Cue, rate: u32, wait: u64) -> Dj {
        let n = |s: f64| (s * rate as f64).round() as i64;
        let delay = (n(c.beat * 0.75).max(64)) as usize;
        Dj {
            other,
            swapped: false,
            echo: c.echo,
            i: -(wait as i64),
            len: n(c.len),
            swap: n(c.swap),
            beat: n(c.beat).max(1),
            k: 1.0 - (-std::f32::consts::TAU * 190.0 / rate as f32).exp(),
            low_a: Low::default(),
            low_b: Low::default(),
            ring: if c.echo { vec![0.0; delay * 2] } else { Vec::new() },
            at: 0,
            ta: Vec::new(),
            tb: Vec::new(),
        }
    }

    pub fn done(&self) -> bool {
        self.i >= self.len
    }

    /// Пора сменить треки местами (для интерфейса новый уже играет).
    pub fn due(&self) -> bool {
        !self.swapped && self.i >= self.swap
    }

    /// Старый трек кончился раньше плана.
    pub fn hurry(&mut self) {
        self.i = self.i.max(self.swap);
    }

    /// Поток до смены идёт от `cur`, после — от `other`.
    pub fn mix(&mut self, cur: &mut Voice, out: &mut [f32]) {
        let frames = out.len() / 2;
        let mut ta = std::mem::take(&mut self.ta);
        let mut tb = std::mem::take(&mut self.tb);
        ta.clear();
        ta.resize(out.len(), 0.0);
        tb.clear();
        tb.resize(out.len(), 0.0);
        let enter = if self.echo { self.swap } else { 0 };
        let skip = (enter - self.i).clamp(0, frames as i64) as usize;
        let (a, b) = if self.swapped {
            (&mut self.other, cur)
        } else {
            (cur, &mut self.other)
        };
        a.pull(&mut ta);
        b.pull(&mut tb[skip * 2..]);
        if a.ended && !self.swapped {
            self.i = self.i.max(self.swap - frames as i64);
        }
        for f in 0..frames {
            let x = [ta[f * 2], ta[f * 2 + 1]];
            let y = [tb[f * 2], tb[f * 2 + 1]];
            let o = if self.i < 0 {
                x
            } else if self.echo {
                self.echo_at(x, y)
            } else {
                self.blend_at(x, y)
            };
            out[f * 2] = o[0];
            out[f * 2 + 1] = o[1];
            self.i += 1;
        }
        self.ta = ta;
        self.tb = tb;
    }

    fn blend_at(&mut self, x: [f32; 2], y: [f32; 2]) -> [f32; 2] {
        use std::f32::consts::FRAC_PI_2;
        let i = self.i as f32;
        let (s, n, b) = (self.swap as f32, self.len as f32, self.beat as f32);
        let up = (i / s.max(1.0)).min(1.0);
        let dn = ((i - s) / (n - s).max(1.0)).clamp(0.0, 1.0);
        let (mut ha, mut hb) = ((dn * FRAC_PI_2).cos(), (up * FRAC_PI_2).sin());
        // Оба трека в полный голос громче одного — чуть придерживаем.
        let over = (ha * ha + hb * hb).max(1.0).powf(-0.35);
        ha *= over;
        hb *= over;
        // Басы меняются за одну долю вокруг смены.
        let t = ((i - s) / b + 0.5).clamp(0.0, 1.0);
        let t = t * t * (3.0 - 2.0 * t);
        let (la, lb) = ((1.0 - t) * over, t * over);
        let xl = self.low_a.run(x, self.k);
        let yl = self.low_b.run(y, self.k);
        // В самом конце уходящий трек уже молчит, у нового верх и низ равны: стык незаметен.
        [
            (x[0] - xl[0]) * ha + xl[0] * la + (y[0] - yl[0]) * hb + yl[0] * lb,
            (x[1] - xl[1]) * ha + xl[1] * la + (y[1] - yl[1]) * hb + yl[1] * lb,
        ]
    }

    fn echo_at(&mut self, x: [f32; 2], y: [f32; 2]) -> [f32; 2] {
        let i = self.i as f32;
        let (s, n, b) = (self.swap as f32, self.len as f32, self.beat as f32);
        let t = (i / s.max(1.0)).min(1.0);
        // Прямой звук уходит на последней доле, бас — раньше.
        let dry = 1.0 - ((i - (s - b)) / b).clamp(0.0, 1.0);
        let xl = self.low_a.run(x, self.k);
        let bass = (1.0 - t * 1.4).max(0.0);
        let hi = [x[0] - xl[0], x[1] - xl[1]];
        let send = if i < s { t * t * 0.8 } else { 0.0 };
        let end = 1.0 - ((i - s) / (n - s).max(1.0)).clamp(0.0, 1.0);
        let inn = ((i - s) / 200.0).clamp(0.0, 1.0);
        let mut o = [0.0; 2];
        for c in 0..2 {
            let q = &mut self.ring[self.at * 2 + c];
            let wet = *q;
            *q = hi[c] * send + wet * 0.58;
            o[c] = (hi[c] + xl[c] * bass) * dry + wet * 0.62 * end + y[c] * inn;
        }
        self.at = (self.at + 1) % (self.ring.len() / 2);
        o
    }
}

#[cfg(test)]
mod tests {
    use super::super::*;
    use super::Cue;

    /// Щелчки с шагом `beat` от `from` до `to`, моно 16 бит.
    fn clicks(name: &str, rate: u32, secs: f64, beat: f64, to: f64) -> String {
        let n = (secs * rate as f64) as usize;
        let mut b = Vec::new();
        b.extend(b"RIFF");
        b.extend((36 + n as u32 * 2).to_le_bytes());
        b.extend(b"WAVEfmt ");
        b.extend(16u32.to_le_bytes());
        b.extend(1u16.to_le_bytes());
        b.extend(1u16.to_le_bytes());
        b.extend(rate.to_le_bytes());
        b.extend((rate * 2).to_le_bytes());
        b.extend(2u16.to_le_bytes());
        b.extend(16u16.to_le_bytes());
        b.extend(b"data");
        b.extend((n as u32 * 2).to_le_bytes());
        for i in 0..n {
            let t = i as f64 / rate as f64;
            let ph = t % beat;
            let v = if t < to && ph < 0.02 {
                (ph * 1500.0 * std::f64::consts::TAU).sin() * (1.0 - ph / 0.02) * 0.6
            } else {
                // Тихий фон, чтобы края не считались тишиной.
                (t * 300.0 * std::f64::consts::TAU).sin() * 0.004
            };
            b.extend(((v * 32767.0) as i16).to_le_bytes());
        }
        let p = std::env::temp_dir().join(format!("glow-dj-{}-{name}.wav", std::process::id()));
        std::fs::write(&p, b).unwrap();
        p.to_string_lossy().into_owned()
    }

    /// Сыграть переход: (звук моно, номера треков, ставших текущими).
    fn play(c: Cue, a: &str, b: &str, secs: f64) -> (Vec<f32>, Vec<u64>, Vec<&'static str>) {
        let _solo = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        let rate = 48000;
        let (tx, rx) = mpsc::channel();
        let mut m = Mixer::new(tx);
        m.volume = 1.0;
        m.vol_now = 1.0;
        m.cur = Some(Voice::spawn(1, a.into(), 0.0, 1.0, rate).unwrap().0);
        m.next = Some(Voice::spawn_cue(2, b.into(), c.from, 1.0, rate, Some(c), Default::default()).unwrap().0);
        m.cue = Some(c);
        m.paused = false;
        let mut out = Vec::new();
        let mut buf = vec![0f32; 480 * 2];
        WAIT.set(true);
        for _ in 0..(secs * 100.0) as usize {
            m.mix(&mut buf, false);
            out.extend(buf.chunks_exact(2).map(|f| f[0]));
        }
        let (mut adv, mut st) = (Vec::new(), Vec::new());
        for e in rx.try_iter() {
            match e {
                Ev::Advanced(id) => adv.push(id),
                Ev::Dj(_, s) => st.push(s),
                _ => {}
            }
        }
        (out, adv, st)
    }

    /// Запуск Glow: громкость прислали до первого звука — громче неё не должно быть ни отсчёта.
    #[test]
    fn starts_at_the_set_volume() {
        let _solo = SOLO.lock().unwrap_or_else(|e| e.into_inner());
        let a = clicks("start", 48000, 2.0, 0.05, 2.0);
        let peak = |vol: f32, muted: bool, db: f64| {
            let (tx, _rx) = mpsc::channel();
            let mut m = Mixer::new(tx);
            m.dsp.set_limiter(false);
            m.cur = Some(Voice::spawn(1, a.clone(), 0.0, 1.0, 48000).unwrap().0);
            WAIT.set(true);
            let mut buf = vec![0f32; 480 * 2];
            m.mix(&mut buf, false); // пауза
            (m.volume, m.muted) = (vol, muted);
            m.dsp.set_preamp(db);
            m.mix(&mut buf, false);
            m.paused = false;
            let mut first = 0f32;
            for _ in 0..10 {
                m.mix(&mut buf, false);
                first = buf.iter().fold(first, |p, v| p.max(v.abs()));
            }
            first
        };
        let full = peak(1.0, false, 0.0);
        assert!(full > 0.3, "нет звука: {full}");
        let quiet = peak(0.01, false, 0.0);
        assert!((quiet - full * 0.01).abs() < 1e-3, "громкий толчок: {quiet}");
        assert_eq!(peak(1.0, true, 0.0), 0.0);
        let half = peak(1.0, false, -6.0206);
        assert!((half - full * 0.5).abs() < 1e-2, "усиление доезжает по звуку: {half}");
        let _ = std::fs::remove_file(&a);
    }

    /// Начала щелчков, с.
    fn hits(x: &[f32]) -> Vec<f64> {
        let mut v: Vec<f64> = Vec::new();
        for (i, s) in x.iter().enumerate() {
            let t = i as f64 / 48000.0;
            if s.abs() > 0.05 && v.last().map_or(true, |l| t - l > 0.1) {
                v.push(t);
            }
        }
        v
    }

    #[test]
    fn beats_meet_and_tempo_returns() {
        // 120 BPM → 125 BPM: новый трек подогнан, доли ложатся на сетку уходящего.
        let a = clicks("a", 44100, 24.0, 0.5, 7.9);
        let b = clicks("b", 44100, 40.0, 0.48, 99.0);
        let c = Cue {
            from: 3.84,
            at: 8.0,
            len: 8.0,
            swap: 4.0,
            echo: false,
            beat: 0.5,
            ratio: 0.96,
            hold: 3.84 + 7.68,
            ramp: 4.0,
        };
        let (out, adv, st) = play(c, &a, &b, 24.0);
        assert_eq!(adv, [2]);
        assert_eq!(st, ["start", "end"]);
        let h = hits(&out);
        let mixed: Vec<f64> = h.iter().copied().filter(|t| (9.0..15.9).contains(t)).collect();
        assert!(mixed.len() >= 12, "{h:?}");
        for t in &mixed {
            let off = (t / 0.5 - (t / 0.5).round()) * 0.5;
            assert!(off.abs() < 0.0095, "доля {t:.3} мимо на {:.1} мс", off * 1000.0);
        }
        // Потом темп свой, без пропусков.
        let own: Vec<f64> = h.iter().copied().filter(|t| *t > 21.0).collect();
        for w in own.windows(2) {
            assert!((w[1] - w[0] - 0.48).abs() < 0.001, "{w:?}");
        }
        assert!(own.len() >= 5);
        let _ = std::fs::remove_file(a);
        let _ = std::fs::remove_file(b);
    }

    #[test]
    fn echo_enters_on_the_beat() {
        let a = clicks("c", 48000, 20.0, 0.5, 99.0);
        let b = clicks("d", 48000, 20.0, 0.7, 99.0);
        let c = Cue {
            from: 1.4,
            at: 4.0,
            len: 4.0,
            swap: 2.0,
            echo: true,
            beat: 0.5,
            ratio: 1.0,
            hold: 0.0,
            ramp: 0.0,
        };
        let (out, adv, _) = play(c, &a, &b, 12.0);
        assert_eq!(adv, [2]);
        let h = hits(&out);
        assert!(h.iter().any(|t| (t - 6.0).abs() < 0.002), "{h:?}");
        let own: Vec<f64> = h.iter().copied().filter(|t| *t > 8.1).collect();
        for w in own.windows(2) {
            assert!((w[1] - w[0] - 0.7).abs() < 0.001, "{w:?}");
        }
        assert!(out.iter().all(|v| v.abs() <= 1.0));
        let _ = std::fs::remove_file(a);
        let _ = std::fs::remove_file(b);
    }
}
