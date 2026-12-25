// Glow для ПК — modes.js (2.2): режимы одной кнопкой. Работа, игра, вечеринка, сон — каждый меняет и вид, и звук,
// и музыку под дело, а при выключении всё возвращается как было. Что человек поменял сам за это время, остаётся.

import { hideMenu, showMenu } from './dialogs.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { milkOn, toggleMilk } from './milkshow.js';
import { openNow, playTracks, setSleep, setVolume } from './player.js';
import { afterSetting } from './settings.js';
import { moodLevel } from './smart.js';
import { S, curTrack, engine, saveSettings, settings } from './state.js';
import { $, toast } from './util.js';
import { render } from './views.js';

const QUIET = { particles: false, coverDust: false, ink: 'off', instLight: false, letters: false };
/** id → иконка, название, что делает, настройки, как выбирать песни (больше — лучше), громкость. */
export const DOING = {
  work: { icon: 'work', name: 'Работа', text: 'Спокойный вид без лишнего движения и ровная музыка, лучше без слов', set: { ...QUIET, scene: 'none', director: false, tapSound: 'off' },
    rank: (t) => (at(t, 'inst') || 0.4) * 1.3 + at(t, 'calm') * 0.8 - at(t, 'scream') - at(t, 'angry') * 0.5 },
  game: { icon: 'game', name: 'Игра', text: 'Glow не мешает видеокарте: эффекты выключены, над игрой видно, что играет. Музыка бодрая', set: { ...QUIET, scene: 'none', director: false, motionCovers: false, liveCover: false, realGlass: 'off', coverMotion: 'none', gameOverlay: 'games' },
    rank: (t) => at(t, 'energy') * 1.2 + at(t, 'angry') * 0.3 + at(t, 'epic') * 0.3 - at(t, 'calm') * 0.6 },
  party: { icon: 'party', name: 'Вечеринка', text: 'Танцевальное без пауз: диджей сводит песни, на экране визуализатор', set: { dj: true, instLight: true, letters: true, particles: true, director: true, autoContinue: true },
    rank: (t) => at(t, 'dance') * 1.4 + at(t, 'energy') * 0.6 + at(t, 'joy') * 0.4 - at(t, 'sad') * 0.6 },
  sleep: { icon: 'moon', name: 'Сон', text: 'Тише и темнее, без резких перепадов. Через 45 минут музыка сама затихнет', set: { ...QUIET, nightMode: true, dj: false, tapSound: 'off', director: false },
    rank: (t) => at(t, 'calm') * 1.4 + at(t, 'tender') * 0.5 + at(t, 'dreamy') * 0.4 - at(t, 'energy') - at(t, 'scream') * 2 },
};
const at = (t, k) => moodLevel(t, k) || 0;

/** Очередь режима: треть медиатеки, что подходит лучше всего, вперемешку. Недавно звучавшее — реже. */
export function doingList(id, n = 60) {
  const f = DOING[id].rank; let all = S.tracks.filter((t) => !t.missing && !t.ym && !(t.duration > 1200) && (t.duration || 60) > 40);
  if (all.length < 8) all = S.tracks.filter((t) => !t.missing && !t.ym);
  const best = all.map((t) => [f(t), t]).sort((a, b) => b[0] - a[0]).slice(0, Math.max(20, Math.ceil(all.length / 4)));
  return best.sort(() => Math.random() - 0.5).slice(0, n).map((x) => x[1]);
}

const mark = () => {
  document.body.classList.toggle('doing-sleep', settings.doing === 'sleep');
  const b = $('#btn-doing'), d = DOING[settings.doing];
  if (!b) return;
  b.classList.toggle('on', !!d);
  b.innerHTML = I[d ? d.icon : 'modes'];
  b.title = d ? `${tl('Режим')}: ${tl(d.name)}` : tl('Режимы: работа, игра, вечеринка, сон');
};

function put(vals) {
  const diff = Object.keys(vals).filter((k) => settings[k] !== vals[k]);
  Object.assign(settings, vals);
  for (const k of diff) afterSetting(k, false);
}

/** Выключить режим и вернуть всё, что он менял. */
export function doingOff(quiet = false) {
  const d = DOING[settings.doing], was = settings.doingWas || {};
  if (!d) return;
  const slept = settings.doing === 'sleep';
  settings.doing = ''; settings.doingWas = null;
  put(Object.fromEntries(Object.entries(was).filter(([k]) => k in d.set && settings[k] === d.set[k])));
  if (slept) { if (S.sleep) setSleep(0); if (was.volume !== undefined && Math.abs(settings.volume - was.quiet) < 0.02) setVolume(was.volume); }
  if (milkOn() && was.milk) toggleMilk(false);
  mark(); saveSettings();
  if (S.view.name === 'settings') render($('#content').scrollTop);
  if (!quiet) toast(`${tl('Выключено')}: ${tl(d.name)}`);
}

export function doingOn(id) {
  const d = DOING[id];
  if (!d) return;
  if (settings.doing) doingOff(true);
  const was = Object.fromEntries(Object.keys(d.set).map((k) => [k, settings[k]]));
  if (id === 'sleep') { was.volume = settings.volume; was.quiet = Math.round(settings.volume * 60) / 100; }
  if (id === 'party') was.milk = !milkOn();
  settings.doing = id; settings.doingWas = was;
  put(d.set);
  if (settings.doingMusic) { const list = doingList(id); if (list.length) playTracks(list, 0); }
  if (id === 'sleep') { setSleep(45); setVolume(was.quiet); }
  else if (id === 'party' && (engine.playing || settings.doingMusic) && curTrack()) { if (!S.nowOpen) openNow(); setTimeout(() => { if (settings.doing === 'party' && S.nowOpen && !milkOn()) toggleMilk(true); }, 900); }
  mark(); saveSettings();
  if (S.view.name === 'settings') render($('#content').scrollTop);
  toast(`${tl('Режим')}: ${tl(d.name)}`);
}
export const doingToggle = (id) => (settings.doing === id ? doingOff() : doingOn(id));

export function doingMenu() {
  const r = $('#btn-doing').getBoundingClientRect();
  showMenu(`<div class="mi-cap overline">Чем занят?</div>${Object.entries(DOING).map(([id, d]) => `<button class="mi mi-doing ${settings.doing === id ? 'on' : ''}" data-m="${id}">${I[d.icon]}<span class="grow"><span>${d.name}</span><small>${d.text}</small></span>${settings.doing === id ? I.check : ''}</button>`).join('')}
    <div class="mi-sep"></div><button class="mi" data-m="music">${I.music}<span class="grow">Сразу включать музыку под режим</span>${settings.doingMusic ? I.check : ''}</button>
    ${settings.doing ? `<button class="mi" data-m="off">${I.close}<span class="grow">Выключить режим</span></button>` : ''}`, r.left, r.bottom + 6, (m) => {
    if (m === 'music') { settings.doingMusic = !settings.doingMusic; saveSettings(); doingMenu(); }
    else if (m === 'off') doingOff();
    else doingToggle(m);
  });
}

export function initModes() {
  const b = $('#btn-doing');
  if (b) b.onclick = (e) => { e.stopPropagation(); if ($('#menu').classList.contains('hidden')) doingMenu(); else hideMenu(); };
  // Утром «Сон» уже не нужен: новый запуск начинается с обычного вида.
  if (settings.doing === 'sleep') doingOff(true);
  mark();
}
