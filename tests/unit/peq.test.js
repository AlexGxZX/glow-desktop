import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OLD_FREQS, bandResponse, eqActive, eqChain, eqResponse, gainsToBands, hpBands, migrateEq, normBand, preToSlider, profileToHp, searchProfiles, sliderToPre,
} from '../../src/js/peq.js';
import autoeq from '../../src/data/autoeq.js';

const near = (a, b, eps = 0.05) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('peq: пик даёт своё усиление на своей частоте и почти 0 вдали', () => {
  const r = bandResponse({ t: 'peak', f: 1000, g: 6, q: 1 }, [1000, 20, 20000]);
  near(r[0], 6, 0.01);
  near(r[1], 0, 0.1);
  near(r[2], 0, 0.3);
});

test('peq: полки и срезы', () => {
  const lo = bandResponse({ t: 'low', f: 100, g: 6, q: 0.707 }, [20, 100, 5000]);
  near(lo[0], 6, 0.3); near(lo[1], 3, 0.1); near(lo[2], 0, 0.05);
  const hp = bandResponse({ t: 'hp', f: 100, g: 0, q: 0.707 }, [100, 20, 5000]);
  near(hp[0], -3, 0.1); assert.ok(hp[1] < -20); near(hp[2], 0, 0.05);
  const lp = bandResponse({ t: 'lp', f: 5000, g: 0, q: 0.707 }, [5000, 100]);
  near(lp[0], -3, 0.1); near(lp[1], 0, 0.05);
});

test('peq: перенос старых 10 полос и своих пресетов', () => {
  const s = migrateEq({ eq: { enabled: true, gains: [3, 0, 0, 0, 0, 0, 0, 0, 0, -2], preamp: -1 }, customPresets: [{ name: 'Мой', gains: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1] }, null] });
  assert.equal(s.eq.bands.length, 10);
  assert.deepEqual(s.eq.bands.map((b) => b.f), OLD_FREQS);
  assert.equal(s.eq.bands[0].t, 'low');
  assert.equal(s.eq.bands[9].t, 'high');
  assert.equal(s.eq.bands[0].g, 3);
  assert.equal(s.eq.bands[5].q, 1.3);
  assert.equal(s.eq.hp, null);
  assert.equal(s.customPresets.length, 1);
  assert.equal(s.customPresets[0].bands.length, 10);
  // Повторный перенос ничего не ломает.
  const again = migrateEq(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(again.eq.bands, s.eq.bands);
  assert.deepEqual(again.customPresets, s.customPresets);
});

test('peq: цепочка для ядра — профиль наушников первым, выключенное не уходит', () => {
  const p = autoeq.list.find((x) => x.n === 'Sennheiser HD 600') || autoeq.list[0];
  const eq = { enabled: true, preamp: 1, bands: [normBand({ t: 'peak', f: 200, g: 2 }), normBand({ t: 'peak', f: 300, g: 0 }), normBand({ t: 'lp', f: 15000 }), { ...normBand({ t: 'peak', f: 50, g: 4 }), on: false }], hp: profileToHp(p) };
  const c = eqChain(eq);
  assert.equal(c.bands.length, p.f.length + 2);
  assert.deepEqual(c.bands.slice(0, p.f.length), hpBands(eq.hp).map(({ t, f, g, q }) => ({ t, f, g, q })));
  near(c.preamp, 1 + p.pre, 1e-9);
  eq.hp.on = false;
  assert.equal(eqChain(eq).bands.length, 2);
  assert.equal(eqChain(eq).preamp, 1);
  eq.enabled = false;
  assert.deepEqual(eqChain(eq), { bands: [], preamp: 0 });
  assert.equal(eqActive(eq), false);
  assert.equal(eqActive({ enabled: true, bands: gainsToBands([]) }), false);
});

test('peq: сумма полос = сумма откликов', () => {
  const a = { t: 'peak', f: 500, g: 3, q: 2 }, b = { t: 'high', f: 8000, g: -4, q: 0.707 };
  const f = [100, 500, 8000];
  const s = eqResponse([a, b], f), ra = bandResponse(a, f), rb = bandResponse(b, f);
  f.forEach((_, i) => near(s[i], ra[i] + rb[i], 1e-9));
});

test('peq: база AutoEQ целая и поиск находит модели', () => {
  assert.ok(autoeq.list.length > 5000);
  for (const p of autoeq.list) {
    assert.ok(p.n && ['o', 'i', 'b'].includes(p.k) && Array.isArray(p.f) && p.f.length > 0, p.n);
    for (const [t, f, g, q] of p.f) assert.ok('plh'.includes(t) && f > 0 && Math.abs(g) <= 30 && q > 0, p.n);
  }
  const r = searchProfiles(autoeq.list, 'hd 600');
  assert.ok(r.some((p) => /HD 600/i.test(p.n)));
  assert.ok(searchProfiles(autoeq.list, '', 'b').every((p) => p.k === 'b'));
});

test('peq: ползунок усиления — до +45 дБ, прежние ±12 дБ в левой половине (1.38.1)', () => {
  assert.equal(sliderToPre(0), -12);
  assert.equal(sliderToPre(0.25), 0);
  assert.equal(sliderToPre(0.5), 12);
  assert.equal(sliderToPre(1), 45);
  for (let db = -12; db <= 45; db += 0.5) assert.equal(sliderToPre(preToSlider(db)), db);
});
