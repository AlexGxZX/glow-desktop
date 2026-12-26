// Glow для ПК — pictures.js: живые картины для своего стиля. Рисует их scapes.js, шейдеры первых пяти — picturesgl.js.
// Остальные общие с готовыми стилями: Orbit, Horizon, Tide, Afterglow (fineglsl.js), Morning Haze, Halo и Sunset (scapesglsl.js).

import { KNOBS as FINE_KNOBS } from './fine.js';

export const PICTURES = {
  nocturne: { name: 'Дождь на стекле', preview: 'radial-gradient(circle at 74% 38%, #ff4d7dcc 0 11px, transparent 12px), radial-gradient(circle at 88% 56%, #ffb45ea6 0 14px, transparent 15px), radial-gradient(circle at 58% 60%, #6d8bffa6 0 9px, transparent 10px), linear-gradient(#08080c, #15101a)' },
  fluted: { name: 'Рифлёное стекло', preview: 'repeating-linear-gradient(90deg, #000a 0 1px, transparent 5px 9px, #000a 10px), linear-gradient(100deg, transparent 52%, #ff3d6e 64%, #ffd2dc 67%, #ff3d6e 70%, transparent 84%), #0a0a0d' },
  chrono: { name: 'Циферблат', preview: 'radial-gradient(circle at 74% 50%, #050506 0 12px, #e8e8ee 12px 13px, transparent 14px), conic-gradient(from 20deg at 74% 50%, #0b0b0e, #54303c, #0b0b0e 25%, #0b0b0e 50%, #54303c 54%, #0b0b0e 75%)' },
  asphalt: { name: 'Мокрый асфальт', preview: 'linear-gradient(transparent 62%, #000b 62%), linear-gradient(90deg, transparent 56%, #ff3d6e 56% 58%, transparent 58% 88%, #ff3d6e 88% 90%, transparent 90%), radial-gradient(60% 90% at 74% 50%, #ff3d6e55, transparent), #08080b' },
  jalousie: { name: 'Жалюзи и дым', preview: 'repeating-linear-gradient(168deg, transparent 0 7px, #000c 8px 12px), linear-gradient(100deg, #0a0a0d 24%, #c9455f 62%, #ffb3a8 90%)' },
  orbit: { name: 'Край планеты', preview: 'radial-gradient(circle at 50% 330%, #030408 0 74.4%, #dfeaff 74.8%, #4d86ff 76%, #16245a 79%, transparent 88%), #020306' },
  horizon: { name: 'Чёрная дыра', preview: 'radial-gradient(circle at 50% 50%, #000 0 17%, #ffe2bd 18% 20%, transparent 25%), radial-gradient(52% 9% at 50% 54%, #fff1dc, #ff9a4d 45%, transparent), radial-gradient(circle at 50% 50%, #7a3a14, transparent 48%), #030305' },
  tide: { name: 'Ночной океан', preview: 'linear-gradient(#4fb7ff, #1c5f96) 50% 30% / 26% 40% no-repeat, repeating-linear-gradient(transparent 0 3px, #03060a 3px 5px) 0 100% / 100% 42% no-repeat, linear-gradient(#4fb7ff, transparent) 50% 100% / 34% 42% no-repeat, linear-gradient(#03060a, #0d2a42 58%, #03060a)' },
  afterglow: { name: 'Неоновое кольцо', preview: 'radial-gradient(circle at 50% 44%, transparent 0 26%, #ff4d7d 28%, #fff 30%, #ff4d7d 32%, #ff4d7d44 36%, transparent 62%), linear-gradient(transparent 76%, #ff4d7d55 78%, transparent 96%), #050506' },
  haze: { name: 'Горы в тумане', preview: 'radial-gradient(circle at 78% 34%, #fffaf0 0 13px, #ffe2c800 40px), radial-gradient(70% 40% at 30% 100%, #8ea3b8, transparent 72%), radial-gradient(60% 34% at 86% 104%, #7790a6, transparent 74%), linear-gradient(#bfd6ea, #ffdcc8 55%, #fff5ea 78%, #e6ebef)' },
  halo: { name: 'Контуры света', preview: 'radial-gradient(120% 150% at 78% 50%, transparent 0 22%, #cfdcff 22.6%, transparent 23.4% 34%, #9fb8ff88 34.6%, transparent 35.4% 46%, #9fb8ff44 46.6%, transparent 47.4%), #050507' },
  sunset: { name: 'Закат', preview: 'radial-gradient(circle at 72% 64%, #fff0c4 0 13px, transparent 14px), linear-gradient(transparent 72%, #4b2a58 72%), linear-gradient(#4a3f7d, #c0607a 45%, #f9a55b 72%)' },
};
/** Картины, которых нет среди готовых стилей. */
export const OWN_PICTURES = ['nocturne', 'fluted', 'chrono', 'asphalt', 'jalousie'];
/** Ручки картин: [название, значение по умолчанию от 0 до 1]. */
export const KNOBS = {
  nocturne: [['Дождь', 0.6], ['Огни города', 0.6], ['Запотевание', 0.5]],
  fluted: [['Ширина рёбер', 0.4], ['Преломление', 0.5], ['Свет за стеклом', 0.5]],
  chrono: [['Блик', 0.5], ['Шлифовка', 0.5], ['Метки', 0.5]],
  asphalt: [['Лужи', 0.55], ['Рябь', 0.4], ['Неон', 0.5]],
  jalousie: [['Сила света', 0.5], ['Ширина полос', 0.4], ['Дым', 0.5]],
  ...FINE_KNOBS,
};
