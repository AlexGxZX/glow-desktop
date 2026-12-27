//! Пульс музыки (2.4): полосы, удар и громкость для всего, что светится вне окна, — ламп, виджета OBS.
//! У каждого слушателя свой `Pulse`: сглаживание зависит от того, как часто его спрашивают.

use crate::audio::vis::Analyzer;

pub const BANDS: usize = 16;
/// Между вспышками не меньше трети секунды: чаще трёх больших вспышек в секунду мигать нельзя (фотосенсибилизация).
const REST: f32 = 0.34;

#[derive(Clone, Default, Debug)]
pub struct Beat {
    /// 0…1: насколько музыка звучит (на паузе плавно уходит в ноль).
    pub play: f32,
    pub bass: f32,
    pub mid: f32,
    pub high: f32,
    pub level: f32,
    /// Вспышка от удара: 1 в момент удара, дальше гаснет.
    pub hit: f32,
    pub bands: [f32; BANDS],
}

pub struct Pulse {
    an: Analyzer,
    pub now: Beat,
    top: f32,
    slow: f32,
    since: f32,
}

fn ease(x: &mut f32, to: f32, dt: f32, up: f32, down: f32) {
    let k = if to > *x { up } else { down };
    *x += (to - *x) * (1.0 - (-dt * k).exp());
}

impl Pulse {
    pub fn new() -> Self {
        Pulse { an: Analyzer::new(), now: Beat::default(), top: 0.3, slow: 0.0, since: 9.0 }
    }

    /// Шаг длиной `dt` секунд. `tap` — последние кадры звука или None, когда тихо.
    pub fn step(&mut self, tap: Option<(Vec<f32>, u32)>, dt: f32) -> &Beat {
        let dt = dt.clamp(0.001, 0.25);
        let b = &mut self.now;
        self.since += dt;
        b.hit *= (-dt * 4.5).exp();
        let Some((snap, rate)) = tap else {
            self.an.reset();
            ease(&mut b.play, 0.0, dt, 1.0, 1.6);
            for x in b.bands.iter_mut().chain([&mut b.bass, &mut b.mid, &mut b.high, &mut b.level]) {
                ease(x, 0.0, dt, 1.0, 3.0);
            }
            return b;
        };
        let f = self.an.frame(&snap, rate);
        ease(&mut b.play, 1.0, dt, 3.0, 1.0);
        let hz = rate.max(1) as f32 / 1024.0;
        // Шестнадцать полос от 40 Гц до 14 кГц, в каждой — самый громкий кусочек.
        let edge = |i: usize| 40.0 * (14_000.0f32 / 40.0).powf(i as f32 / BANDS as f32);
        let mut raw = [0f32; BANDS];
        for (i, r) in raw.iter_mut().enumerate() {
            let a = ((edge(i) / hz) as usize).clamp(1, f.spec.len() - 1);
            let z = ((edge(i + 1) / hz).ceil() as usize).clamp(a + 1, f.spec.len());
            // Верхние частоты в музыке тише: чуть поднимаем, чтобы лента не стояла тёмной с краю.
            let v = f.spec[a..z].iter().copied().max().unwrap_or(0) as f32 / 255.0;
            *r = ((v - 0.28) / 0.72).max(0.0).powf(1.4) * (1.0 + i as f32 / BANDS as f32 * 0.7);
        }
        // Тихая и громкая музыка светят одинаково: равняемся на недавний пик.
        let peak = raw.iter().fold(0f32, |a, x| a.max(*x));
        self.top = peak.max(self.top * (-dt * 0.12).exp()).max(0.12);
        let k = 1.0 / self.top;
        for (x, r) in b.bands.iter_mut().zip(raw) {
            ease(x, (r * k).min(1.0), dt, 26.0, 7.0);
        }
        let mean = |a: &[f32]| a.iter().sum::<f32>() / a.len() as f32 * k;
        let (bass, mid, high) = (mean(&raw[0..4]).min(1.0), mean(&raw[5..11]).min(1.0), mean(&raw[11..]).min(1.0));
        // Удар: бас заметно громче, чем был в последнюю секунду.
        if bass - self.slow > 0.16 && bass > 0.35 && self.since > REST {
            self.since = 0.0;
            b.hit = 1.0;
        }
        self.slow += (bass - self.slow) * (1.0 - (-dt * 3.5).exp());
        ease(&mut b.bass, bass, dt, 18.0, 4.0);
        ease(&mut b.mid, mid, dt, 10.0, 4.0);
        ease(&mut b.high, high, dt, 16.0, 6.0);
        ease(&mut b.level, ((f.meters[0] + f.meters[1]) * 1.6).min(1.0), dt, 8.0, 2.5);
        b
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Бочка дважды в секунду на фоне ровного тона.
    fn song(at: f32) -> Vec<f32> {
        (0..1024)
            .flat_map(|i| {
                let t = at + i as f32 / 44_100.0;
                let kick = (t * 2.0).fract() / 2.0;
                let x = (t * 55.0 * std::f32::consts::TAU).sin() * (-kick * 16.0).exp() * 0.8 + (t * 900.0 * std::f32::consts::TAU).sin() * 0.05;
                [x, x]
            })
            .collect()
    }

    #[test]
    fn hears_beats_but_never_flickers() {
        let mut p = Pulse::new();
        let (mut hits, mut last, mut gap) = (0, -9.0f32, 9.0f32);
        for n in 0..400 {
            let t = n as f32 * 0.025;
            if p.step(Some((song(t), 44_100)), 0.025).hit > 0.99 {
                hits += 1;
                gap = gap.min(t - last);
                last = t;
            }
            assert!(p.now.bands.iter().all(|x| (0.0..=1.0).contains(x)));
        }
        assert!((15..=22).contains(&hits), "ударов {hits}");
        assert!(gap >= REST, "вспышки чаще трёх в секунду: {gap}");
        assert!(p.now.play > 0.99);
        for _ in 0..200 {
            p.step(None, 0.025);
        }
        assert!(p.now.play < 0.01 && p.now.bass < 0.01);
    }
}
