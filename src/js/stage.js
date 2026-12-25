// Glow для ПК — stage.js (1.37): свет, краска, стекло и анимированная обложка переезжают вместе —
// между окном, экраном плеера и мини-плеером.

import { placeExp } from './expstage.js';
import { refreshArt } from './art.js';
import { glassScan, initGlass } from './glass.js';
import { initInk, place as placeInk } from './ink.js';
import { initLux, placeLux } from './lux.js';
import { initInst, placeInst } from './instlight.js';
import { placeMilk } from './milkshow.js';
import { initMotion, syncMotion } from './motion.js';
import { initScapes, placeScape, scapeTheme } from './scapes.js';
import { setThemeHook } from './theme.js';

setThemeHook(scapeTheme);

export function placeStage() {
  placeExp();
  refreshArt();
  glassScan();
  placeInk();
  placeScape();
  placeLux();
  placeMilk();
  placeInst();
  syncMotion();
}

/** Видео, кинотекст и стена обложек занимают весь экран: слои под ними убираем и возвращаем сами. */
export function initStage() {
  const key = () => ['body.vid-open', '#now.kino', '#now.milk', '#content.wall-on'].map((q) => !!document.querySelector(q)).join();
  let was = key();
  const mo = new MutationObserver(() => { const k = key(); if (k !== was) { was = k; placeStage(); } });
  for (const el of [document.body, document.getElementById('now'), document.getElementById('content')]) mo.observe(el, { attributes: true, attributeFilter: ['class'] });
  initGlass(); initScapes(); initLux(); initInk(); initMotion(); initInst();
  placeStage();
}
