//! Музыка уходит под голос ведущего (2.2.2). Интерфейс присылает кривую в децибелах: когда спуститься,
//! где в паузах между словами чуть вернуться и когда отпустить. Ведёт её само ядро, по отсчётам,
//! отдельно от громкости: раньше её двигал таймер окна, и клавиши громкости с ним спорили.

/// Громкость, под которую рассчитана глубина: плотная современная песня.
const LOUD: f32 = -14.0;
/// Насколько мельче можно приглушить совсем тихую песню.
const RELIEF: f32 = 9.0;

pub struct Duck {
    rate: f32,
    /// (отсчёт от начала, дБ).
    pts: Vec<(f32, f32)>,
    at: f32,
    i: usize,
    from: f32,
    /// Кривая сейчас, дБ.
    now: f32,
    /// Средняя энергия музыки и её сглаживание.
    pow: f32,
    k: f32,
}

impl Duck {
    pub fn new(rate: u32) -> Self {
        Duck {
            rate: rate as f32,
            pts: Vec::new(),
            at: 0.0,
            i: 0,
            from: 0.0,
            now: 0.0,
            pow: 0.04,
            k: (-1.0 / (1.5 * rate as f32)).exp(),
        }
    }

    /// Новая частота устройства: то, что шло, продолжается с того же места.
    pub fn set_rate(&mut self, rate: u32) {
        let q = rate as f32 / self.rate;
        for p in &mut self.pts {
            p.0 *= q;
        }
        self.at *= q;
        self.rate = rate as f32;
        self.k = (-1.0 / (1.5 * self.rate)).exp();
    }

    /// Кривая: (миллисекунды от этой минуты, дБ). Начинается с того места, где громкость сейчас.
    pub fn set(&mut self, curve: &[(f32, f32)]) {
        self.from = self.now;
        self.at = 0.0;
        self.i = 0;
        let mut last = 0.0f32;
        self.pts = curve
            .iter()
            .filter(|p| p.0.is_finite() && p.1.is_finite())
            .take(600)
            .map(|p| {
                last = last.max(p.0.clamp(0.0, 600_000.0) * self.rate / 1000.0);
                (last, p.1.clamp(-40.0, 0.0))
            })
            .collect();
    }

    /// Ничего не приглушаем: звук не трогаем вовсе.
    pub fn idle(&self) -> bool {
        self.pts.is_empty() && self.now == 0.0
    }

    /// Множитель для очередного отсчёта; `l`, `r` — звук до регулятора громкости.
    pub fn step(&mut self, l: f32, r: f32) -> f32 {
        let e = (l * l + r * r) * 0.5;
        self.pow = e + self.k * (self.pow - e);
        while self.i < self.pts.len() && self.at >= self.pts[self.i].0 {
            self.from = self.pts[self.i].1;
            self.i += 1;
        }
        if let Some(&(end, db)) = self.pts.get(self.i) {
            let start = if self.i > 0 {
                self.pts[self.i - 1].0
            } else {
                0.0
            };
            let p = ((self.at - start) / (end - start).max(1.0)).clamp(0.0, 1.0);
            self.now = self.from + (db - self.from) * p * p * (3.0 - 2.0 * p);
            self.at += 1.0;
        } else {
            self.now = self.from;
            self.pts.clear();
            self.i = 0;
        }
        if self.now > -0.001 {
            return 1.0;
        }
        // Тихую песню прячем меньше: голос её и так перекрывает, а пропадать совсем ей незачем.
        let quiet = ((LOUD - 10.0 * self.pow.max(1e-9).log10()) * 0.7).clamp(0.0, RELIEF);
        10f32.powf(self.now * (1.0 - quiet / 24.0) / 20.0)
    }
}

/// Приглушить музыку по кривой. Пустая кривая ничего не меняет, вернуть громкость — [(мс, 0)].
#[tauri::command]
pub fn audio_duck(curve: Vec<(f32, f32)>) {
    super::mixer().duck.set(&curve);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(d: &mut Duck, amp: f32, ms: usize) -> Vec<f32> {
        (0..ms * 48)
            .map(|i| {
                let v = (i as f32 * 0.05).sin() * amp;
                d.step(v, v)
            })
            .collect()
    }
    fn db(g: f32) -> f32 {
        20.0 * g.log10()
    }

    #[test]
    fn goes_down_and_returns_without_steps() {
        let mut d = Duck::new(48000);
        assert!(d.idle());
        run_loud(&mut d);
        d.set(&[(600.0, -18.0), (1500.0, -18.0), (3000.0, 0.0)]);
        let g = run(&mut d, 0.4, 3200);
        let jump = g
            .windows(2)
            .map(|w| (w[1] - w[0]).abs())
            .fold(0.0, f32::max);
        assert!(jump < 1e-3, "ступенька: {jump}");
        assert!(
            (db(g[48 * 1200]) + 18.0).abs() < 1.0,
            "{}",
            db(g[48 * 1200])
        );
        assert_eq!(*g.last().unwrap(), 1.0);
        assert!(d.idle());
    }
    fn run_loud(d: &mut Duck) {
        run(d, 0.4, 4000);
    }

    #[test]
    fn new_curve_starts_from_here_and_quiet_song_ducks_less() {
        let mut d = Duck::new(48000);
        run_loud(&mut d);
        d.set(&[(400.0, -18.0), (9000.0, -18.0)]);
        let a = *run(&mut d, 0.4, 200).last().unwrap();
        d.set(&[(700.0, 0.0)]);
        assert!((d.step(0.3, 0.3) - a).abs() < 1e-2);
        let mut q = Duck::new(48000);
        run(&mut q, 0.05, 6000);
        q.set(&[(300.0, -18.0), (900.0, -18.0)]);
        let deep = db(*run(&mut q, 0.05, 600).last().unwrap());
        assert!(deep > -13.5 && deep < -9.0, "{deep}");
    }

    #[test]
    fn device_change_keeps_the_place() {
        let mut d = Duck::new(48000);
        d.set(&[(100.0, -18.0), (200.0, 0.0)]);
        run(&mut d, 0.4, 150);
        d.set_rate(96000);
        run(&mut d, 0.4, 104); // 104·48 отсчётов при 96 кГц — ещё 52 мс
        assert!(d.idle());
    }
}
