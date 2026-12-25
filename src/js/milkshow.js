// Glow для ПК — milkshow.js (2.1): визуализатор на экране плеера. Во весь экран (клавиша G) или фоном за обложкой
// (Настройки → Дизайн → Фон). Рисует milk.js, слушает live.js, картины подбирает ScenePlan из soul.js.

import { art } from './art.js';
import { EAR, earLoad, onEar } from './ear.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { kinoFs, kinoOn, wakeUi } from './kinetic.js';
import { listen, soulWords } from './live.js';
import { MILK, MILK_IDS } from './milkglsl.js';
import { Milk, milkPalette, rng } from './milk.js';
import { ScenePlan } from './soul.js';
import { mapNow } from './songmap.js';
import { hexToRgb } from './theme.js';
import { S, curTrack, engine, nowShown, saveSettings, settings, visuals } from './state.js';
import { $, UNKNOWN_ARTIST, esc, loadCover, picSrc, toast } from './util.js';

const M = { on: false, mode: '', eng: null, cv: null, raf: 0, last: 0, plan: null, lock: false, dead: false, k: 1, slow: 0, n: 0, ver: -1, cover: '', path: '', a: 0, wordsAt: 0, line: [], left: 0 };
export const milkOn = () => M.on;

const wantBack = () => settings.backdrop === 'milk' && !document.body.classList.contains('scape') && !$('#now').matches('.has-exp.exp');
/** Что показывать сейчас: full — во весь экран, back — фоном, '' — ничего. */
const want = () => (!nowShown() || S.mini || M.dead || !curTrack() || document.body.classList.contains('vid-open') ? '' : M.on ? 'full' : wantBack() && !kinoOn() ? 'back' : '');

export function toggleMilk(on = !M.on) {
  if (on === M.on || (on && !S.nowOpen)) return;
  M.on = on;
  $('#now').classList.toggle('milk', on);
  $('#now-milk').classList.toggle('on', on);
  if (!on && !kinoOn()) kinoFs(false, true);
  wakeUi();
  placeMilk();
}

/** Включить, выключить или переставить: зовётся при открытии плеера, смене стиля, кинотексте, видео. */
export function placeMilk() {
  if (M.on && !S.nowOpen && !S.nowLeaving) { M.on = false; $('#now').classList.remove('milk'); $('#now-milk').classList.remove('on'); }
  const mode = want(), n = $('#now');
  // Экран плеера улетает: картина уходит вместе с ним.
  if (!mode && S.nowLeaving) return;
  n.classList.toggle('milk-back', mode === 'back');
  // Обычный фон под картиной не виден, рисовать его незачем (кинотексту он отдаёт удары).
  if (S.nowOpen && !n.classList.contains('exp')) { if (mode === 'full' && !kinoOn()) visuals.stop(); else visuals.start(); }
  if (mode === M.mode) return;
  M.mode = mode;
  if (mode) start(); else stop();
}

function build() {
  const cv = document.createElement('canvas');
  cv.id = 'milk'; cv.setAttribute('aria-hidden', 'true');
  let eng = null;
  try { eng = new Milk(cv); } catch (e) { console.warn('milk', e); }
  if (!eng || eng.dead) { M.dead = true; toast('Визуализатор не запустился: видеокарта не дала WebGL 2'); return false; }
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (M.cv === cv) { drop(); M.mode = ''; setTimeout(placeMilk, 1500); } });
  M.cv = cv; M.eng = eng; M.k = 1; M.slow = 0; M.ver = -1; M.cover = '';
  M.line = [...MILK_IDS].sort((a, b) => (MILK[b].mood === 'rage') - (MILK[a].mood === 'rage'));
  if (!M.plan) M.plan = new ScenePlan(MILK, rng(Date.now()));
  // Движок новый, а выбранная картина осталась с прошлого раза: с неё и продолжаем.
  else if (M.plan.id) M.next = { id: M.plan.id, secs: 0 };
  return true;
}
function drop() { cancelAnimationFrame(M.raf); M.raf = 0; if (M.cv) M.cv.remove(); if (M.eng) M.eng.free(); M.eng = M.cv = null; }

function start() {
  clearTimeout(M.left);
  if (!M.eng && !build()) { M.mode = ''; if (M.on) { M.on = false; $('#now').classList.remove('milk'); $('#now-milk').classList.remove('on'); placeMilk(); } return; }
  const n = $('#now');
  if (M.cv.parentNode !== n) $('#fx').after(M.cv);
  hud();
  M.last = 0;
  if (!M.raf) M.raf = requestAnimationFrame(loop);
}
function stop() {
  $('#now').classList.remove('milk-in');
  if (!M.cv) return;
  M.cv.classList.remove('show');
  // Гаснет плавно, потом память возвращается.
  clearTimeout(M.left);
  M.left = setTimeout(() => { if (!M.mode) drop(); }, 700);
}

function fit() {
  const w = innerWidth, h = innerHeight, d = Math.min(2, devicePixelRatio || 1);
  const q = settings.quality === 'low' ? 0.5 : settings.quality === 'high' ? 1 : 0.8, k = Math.min(1, 1440 / (h * d)) * q * M.k * (M.mode === 'back' ? 0.7 : 1);
  M.eng.resize(w * d * Math.max(k, 0.5), h * d * Math.max(k, 0.5), Math.min(1, k / 0.5));
}

function dress() {
  if (M.ver !== art.ver && art.px) { M.ver = art.ver; M.want = performance.now() + 120; }
  // Цвета обложки перетекают около секунды: берём их, когда успокоились.
  if (M.want && performance.now() > M.want) { M.want = 0; M.eng.setColors(milkPalette(art.px, hexToRgb((S.theme && S.theme.accent) || '#7c5cff')), !M.eng.frames); }
  const t = curTrack(), c = (t && t.cover) || '';
  if (c !== M.cover) { M.cover = c; if (c) loadCover(picSrc(c, 768)).then((im) => { if (im && M.eng && M.cover === c) M.eng.setCover(im); }); }
}

function loop(now) {
  M.raf = 0;
  if (!M.eng || (!M.mode && !M.cv.classList.contains('show') && !M.cv.isConnected)) return;
  M.raf = requestAnimationFrame(loop);
  if (document.hidden) return;
  // Монитор на 144 Гц и выше: больше 75 кадров картине не нужно.
  if (M.last && now - M.last < 12) return;
  const gap = M.last ? now - M.last : 16;
  M.last = now;
  const f = listen(now), e = M.eng, t = curTrack();
  fit(); dress();
  if ((t && t.path) !== M.path) { M.path = t && t.path; M.plan.reset(); M.plan.at = M.plan.clock - 8; milkTag(); }
  // Программы готовятся по одной, заранее: первая — сразу, ярость — следующими.
  if (M.line.length && M.n % 6 === 3 && e.prep(M.line[0])) M.line.shift();
  M.n++;
  const go = M.next || M.plan.step(f.t, f.dt, f.soul, mapNow(), M.lock);
  if (go) {
    // Ещё не собрана — подождём её, показывая прежнюю.
    if (!e.now || e.prep(go.id)) { M.next = null; e.show(go.id, go.secs); name(); } else M.next = go;
  }
  const calm = settings.animations === false ? 0.4 : 1, o = f.soul, back = M.mode === 'back';
  e.frame(Math.min(0.05, f.dt), { inst: f.inst, wave: f.wave, level: f.level, build: o.build || 0, play: f.play, light: back ? 0.72 : 1,
    feel: { rage: o.rage * calm * (back ? 0.75 : 1), sad: o.sad, joy: o.joy, dark: o.dark, hit: o.hit && calm === 1 } });
  // Обложка уступает место, только когда картина уже нарисована: иначе между ними чернота.
  if (M.mode && e.frames > 1) { M.cv.classList.add('show'); $('#now').classList.toggle('milk-in', M.mode === 'full'); }
  // Не успевает — картина чуть мельче, глазу это почти не видно.
  if (gap < 90) { M.slow += (gap - M.slow) * 0.03; if (M.n % 90 === 0) { if (M.slow > 23 && M.k > 0.42) { M.k *= 0.82; M.slow = 17; } else if (M.slow < 13.5 && M.k < 1 && M.n > 900) M.k = Math.min(1, M.k * 1.06); } }
  if (now - M.wordsAt > 700) { M.wordsAt = now; const el = $('#milk-hud .mh-words'); if (el) { const w = soulWords().split(' · ').map((x) => x.split(', ').map((y) => tl(y)).join(', ')).join(' · '); if (el.textContent !== w) el.textContent = w; } }
}

// ---------- Подписи и кнопки ----------

function hud() {
  if ($('#milk-hud')) return;
  const el = document.createElement('div');
  el.id = 'milk-hud';
  el.innerHTML = `<button class="icon-btn" data-m="prev" title="${esc(tl('Прошлая картина ([)'))}">${I.prev}</button><div class="mh-mid"><b></b><span class="mh-words"></span></div>
    <button class="icon-btn" data-m="next" title="${esc(tl('Следующая картина (])'))}">${I.next}</button><button class="icon-btn" data-m="lock" title="${esc(tl('Не менять картину'))}">${I.pin}</button>`;
  el.onclick = (ev) => { const b = ev.target.closest('[data-m]'); if (!b) return; if (b.dataset.m === 'lock') lockMilk(); else milkStep(b.dataset.m === 'next' ? 1 : -1); };
  const tg = document.createElement('div');
  tg.id = 'milk-now'; tg.className = 'k-now'; tg.dataset.noi18n = '';
  tg.innerHTML = '<span class="k-art"></span><div><b></b><span></span></div>';
  const nb = $('.now-bottom');
  nb.before(tg, el);
  // Табличка стоит над плеером, какой бы высоты он ни был в этом стиле.
  new ResizeObserver(() => $('#now').style.setProperty('--nb', `${nb.offsetHeight}px`)).observe(nb);
  name(); milkTag();
  const ask = document.createElement('div');
  ask.id = 'milk-ear'; ask.dataset.noi18n = '';
  ask.onclick = (ev) => { const b = ev.target.closest('[data-e]'); if (!b) return; if (b.dataset.e === 'no') { settings.earAsk = false; saveSettings(); offer(); } else earLoad(); };
  el.before(ask);
  onEar(offer); offer();
}
/** Без моделей настроение угадывается грубо: предложить скачать их прямо здесь, один раз. */
function offer() {
  const el = $('#milk-ear');
  if (!el) return;
  const on = EAR.mb > 0 && !EAR.ready && (EAR.busy || settings.earAsk !== false);
  el.classList.toggle('on', on);
  if (!on) return;
  const html = EAR.busy ? `<span>${esc(tl('Скачиваю слух'))}: ${Math.round(EAR.done / 1e6)} / ${EAR.mb} ${esc(tl('МБ'))}</span><button data-e="load">${esc(tl('Отменить'))}</button>`
    : `<span>${esc(tl('Glow может понимать настроение песни нейросетью'))}</span><button data-e="load">${esc(tl('Скачать'))} · ${EAR.mb} ${esc(tl('МБ'))}</button><button data-e="no" title="${esc(tl('Не предлагать'))}">${I.close}</button>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}
function name() { const b = $('#milk-hud b'), id = M.eng && M.eng.now && M.eng.now.id; if (b && id) b.textContent = tl(MILK[id].name); }
/** Что играет: название и исполнитель стоят на экране всё время (можно скрыть в настройках). */
export function milkTag() {
  const el = $('#milk-now'), t = curTrack();
  if (!el) return;
  if (!t || settings.milkTag === false) { el.classList.remove('show'); return; }
  const key = [t.path, t.title, t.artist, t.cover].join('|');
  if (key === tagKey && el.classList.contains('show')) return;
  // Новая песня: прежняя подпись гаснет, потом появляется новая.
  const put = () => {
    if (key !== tagKey) return;
    el.querySelector('.k-art').style.backgroundImage = t.cover ? `url("${picSrc(t.cover, 128)}")` : 'none';
    el.querySelector('b').textContent = t.title;
    el.querySelector('b + span').textContent = t.artist || UNKNOWN_ARTIST;
    el.classList.add('show');
  };
  const swap = el.classList.contains('show');
  tagKey = key;
  if (swap) { el.classList.remove('show'); setTimeout(put, 420); } else put();
}
let tagKey = '';

export function lockMilk(on = !M.lock) {
  M.lock = on;
  const b = $('#milk-hud [data-m="lock"]');
  if (b) { b.classList.toggle('on', on); b.title = tl(on ? 'Снова менять картины под музыку' : 'Не менять картину'); }
}
/** Соседняя картина: вперёд — подходящая к песне, назад — прошлая. */
export function milkStep(d) {
  if (!M.eng || !M.eng.now) return;
  const P = M.plan, f = listen();
  let id;
  if (d < 0 && P.recent.length > 1) { P.recent.pop(); id = P.recent.pop(); P.recent.push(id); P.at = P.clock; } else { id = P.pick(f.soul); P.go(id, 0.8); }
  M.next = null;
  M.eng.show(id, 0.8);
  name(); wakeUi();
}
export function showMilk(id, secs = 0.8) { if (!M.eng || !MILK[id]) return; M.plan.go(id, secs); M.eng.show(id, secs); name(); }

export function initMilk() {
  $('#now-milk').onclick = () => toggleMilk();
  engine.addEventListener('trackchange', () => { M.wordsAt = 0; });
}
export const milkState = () => M;
export const milkOffList = (list) => { settings.milkOff = list; if (M.plan) M.plan.off = list; saveSettings(); };
