// Glow для ПК — places.js (2.3): кнопка «Места и скорость» рядом с эквалайзером.
// Места — как музыка звучала бы в машине или за стеной; скорость и тон, петля A–B; пульт по инструментам.
// Эквалайзер здесь ни при чём: его настройки не меняются. Скорость, петля и пульт живут до закрытия Glow.

import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { bookPace, bookSpeed, chapterAt, chapters, chaptersNow, isBook, setBookSpeed, sleepAtChapter } from './books.js';
import { bye } from './glide.js';
import { karaokeBusy, karaokeStop } from './karaoke.js';
import { makeSlider, nextIndex, updateButtons } from './player.js';
import { semis, stemsSoon } from './pure.js';
import { toastGo } from './setpages.js';
import { curTrack, engine, saveSettings, settings, track } from './state.js';
import { applyAudio, roadNow } from './ui.js';
import { $, $$, TAURI, esc, fmt, invoke, toast } from './util.js';

export const PLACES = [
  ['Как есть', 'music', 'Без обработки'],
  ['Машина', 'car', 'Тесный салон: низ гудит, верх гасят сиденья'],
  ['Вечеринка', 'party', 'Огромные колонки в большом помещении: бас толкает в грудь'],
  ['Старое радио', 'radio', 'Маленький динамик в деревянном корпусе'],
  ['За стеной', 'door', 'Музыка из соседней комнаты: проходят только низы'],
  ['Концертный зал', 'hall', 'Сцена впереди, звук отражается от стен'],
];
export const SPACES = ['Нет', 'Комната', 'Клуб', 'Зал'];
const SOLO = [['Всё', [1, 1, 1, 1]], ['Без ударных', [0, 1, 1, 1]], ['Без баса', [1, 0, 1, 1]], ['Без голоса', [1, 1, 0, 1]], ['Ритм', [1, 1, 0, 0]], ['Только голос', [0, 0, 1, 0]]];
const NAMES = ['Ударные', 'Бас', 'Голос', 'Остальное'];

const P = { tab: 'place', speed: 1, semi: 0, link: false, verb: 0, a: null };
const D = { on: false, lv: [1, 1, 1, 1], st: null, dl: null, prog: new Map(), key: '', next: '', sent: 0, last: 0, speed: 0 };
let panel = null, soon = 0;

const usable = () => !!TAURI && !engine.casting && settings.audioCore !== 'web' && (engine.rust || !engine.track);
const needCore = (what) => { if (engine.casting) toast('Работает, когда звук идёт с этого ПК', 4000); else toastGo(`${tl(what)}: ${tl('нужно звуковое ядро Glow')}`, 'player', 'out', 'Звуковое ядро'); };
const paced = () => P.speed !== 1 || P.semi !== 0 || P.verb > 0;
/** Кнопка горит, если звук чем-то изменён: по ней видно, почему песня звучит не так. */
export const placesActive = () => !!settings.place || !!+settings.space || paced() || !!engine.ab || D.on;

// ================= Места =================

export function setPlace(kind) {
  if (kind && !usable()) { needCore('Места'); return; }
  settings.place = kind;
  saveSettings(); applyAudio(); mark(); draw();
}
export const nextPlace = () => { setPlace((settings.place + 1) % PLACES.length); toast(tl(PLACES[settings.place][0]), 1400); };

// ================= Скорость и тон =================

function pace(now = false) {
  engine.setVerb(isBook(engine.track) ? 0 : P.verb);
  clearTimeout(soon);
  // Ползунок ещё едет — звук перестраивается, когда он остановится.
  soon = setTimeout(() => engine.applyPace(), now ? 0 : 140);
  mark(); draw();
}
export function setPace(p, now = true) { Object.assign(P, p); pace(now); }
const PRESETS = {
  none: ['Обычно', { speed: 1, semi: 0, link: false, verb: 0 }],
  slow: ['Slowed + reverb', { speed: 0.85, semi: 0, link: true, verb: 0.55 }],
  night: ['Nightcore', { speed: 1.25, semi: 0, link: true, verb: 0 }],
};
const presetNow = () => Object.keys(PRESETS).find((k) => Object.entries(PRESETS[k][1]).every(([x, v]) => P[x] === v));
export function pacePreset(id) {
  if (id !== 'none' && !usable()) { needCore('Скорость и тон'); return; }
  setPace(PRESETS[id][1]);
}
export const paceIs = presetNow;

// ================= Петля A–B =================

/** Первое нажатие ставит A, второе — B, третье убирает петлю. */
export function stepAb() {
  if (!engine.track) { toast('Включи песню'); return; }
  if (engine.ab) { engine.setAb(null); P.a = null; toast('Петля убрана', 1400); } else if (P.a === null) { P.a = engine.time; toast(`A: ${fmt(P.a)}. ${tl('Теперь отметь конец')}`, 2500); } else setB();
  mark(); draw();
}
function setB() {
  const [a, b] = [P.a, engine.time].sort((x, y) => x - y);
  if (b - a < 0.5) { toast('Отметь конец чуть дальше начала'); return; }
  engine.setAb([a, b]);
  P.a = null;
  toast(`${tl('Повторяю')} ${fmt(a)}–${fmt(b)}`, 2000);
}
function drawAb() {
  const d = engine.duration || 0;
  for (const el of $$('#progress, #n-progress')) {
    let m = el.querySelector('.ab-mark');
    if (!engine.ab && P.a === null) { m && m.remove(); continue; }
    if (!d) continue;
    if (!m) { m = document.createElement('i'); m.className = 'ab-mark'; el.appendChild(m); }
    const [a, b] = engine.ab || [P.a, P.a];
    m.style.left = `${(a / d) * 100}%`;
    m.style.width = `${((b - a) / d) * 100}%`;
  }
}

// ================= Пульт по инструментам =================

const send = (p) => engine._cmd('parts_set', { p }).catch(() => {});
async function status() {
  try { D.st = (await invoke('parts_status')) || D.st; } catch { /* ядра нет */ }
  if (D.st && !D.st.downloading) D.dl = null;
  draw(); fillExtra();
}
function setParts(on) {
  if (on && !usable()) { needCore('Пульт по инструментам'); return; }
  if (on === D.on) return;
  if (on && karaokeBusy()) karaokeStop();
  D.on = on; D.key = '';
  send({ on, levels: D.lv });
  engine.rechain();
  if (on) { want(true); status(); }
  mark(); draw();
}
export const partsOn = () => D.on;
export const partsStop = () => { if (D.on) setParts(false); };
function setLevels(lv) {
  D.lv = lv;
  if (!D.on) setParts(true); else send({ levels: lv });
  draw();
}
function want(force = false) {
  if (!D.on) return;
  const cur = engine.track, i = nextIndex();
  let nx = cur && i >= 0 ? track(i) : null;
  if (nx && D.next !== nx.path) { if (engine.playing && stemsSoon((engine.duration || 0) - engine.time, nx.duration, D.speed)) D.next = nx.path; else nx = null; }
  const paths = [cur, nx].filter((t) => t && !t.missing && !(D.prog.get(t.path) || {}).error).map((t) => t.path), key = paths.join('\n');
  if (!force && key === D.key) return;
  D.key = key; D.sent = performance.now();
  invoke('parts_want', { paths, pos: engine.time || 0 }).catch(() => {});
}
async function download() {
  if (D.dl) { invoke('parts_cancel').catch(() => {}); return; }
  D.dl = { done: (D.st && D.st.part) || 0, total: ((D.st && D.st.mb) || 84) * 1e6 };
  draw(); fillExtra();
  try { await invoke('parts_download'); toast('Нейросеть для пульта готова'); D.prog.clear(); } catch (e) { if (String(e) !== 'cancel') toast(`${tl('Не скачалось')}: ${tl(String(e))}`, 6000); }
  D.dl = null;
  await status();
  want(true);
}
const dlText = () => (D.dl.check ? 'Проверяю файл…' : `${Math.round(D.dl.done / 1e6)} из ${Math.round(D.dl.total / 1e6)} МБ`);
function partsText() {
  const t = engine.track, p = t && D.prog.get(t.path);
  if (D.st && !D.st.have) return 'Сначала скачай нейросеть';
  if (!D.on) return 'Выключено: песня играет как есть';
  if (!t) return 'Включи песню';
  if (p && p.error) return p.error === 'no-model' ? 'Сначала скачай нейросеть' : p.error;
  if (p && p.total && p.done >= p.total) return 'Инструменты разделены';
  if (!p || p.loading || !p.total) return 'Готовлю нейросеть…';
  const n = Math.max(1, Math.floor((p.done / p.total) * 100));
  if (!p.gpu && p.speed && p.speed < 1.1) return `Разделяю: ${n}% · процессор не успевает за песней`;
  return p.gpu ? `Разделяю: ${n}% · видеокарта` : `Разделяю: ${n}% · процессор`;
}

/** Строка в «Доп. контенте». */
export const partsExtra = (row) => { setTimeout(status, 0); return row('Нейросеть для пульта', '<span id="prt-m">HTDemucs</span>', '<button class="btn" id="prt-b" style="display:none"></button>'); };
function fillExtra() {
  const m = $('#prt-m'), b = $('#prt-b'), s = D.st;
  if (!m || !s) return;
  b.style.display = '';
  b.textContent = tl(D.dl ? 'Отменить' : s.have ? 'Удалить' : 'Скачать');
  m.textContent = tl(D.dl ? dlText() : s.have ? `Скачана, ${s.mb} МБ` : `Не скачана, ${s.mb} МБ`);
  b.onclick = async () => {
    if (D.dl || !s.have) { download(); return; }
    setParts(false);
    await invoke('parts_delete', { what: 'model' }).catch((e) => toast(tl(String(e))));
    status();
  };
}

// ================= Панель =================

const TABS = [['place', 'Места'], ['pace', 'Скорость'], ['parts', 'Инструменты']];
const book = () => isBook(engine.track);
const BOOK_SPEEDS = [1, 1.25, 1.5, 1.75, 2, 2.5];
const slider = (id) => `<div class="slider" data-ps="${id}"><div class="sl-fill"></div><div class="sl-thumb"></div></div>`;
const line = (id, name) => `<div class="kar-voice snd-line"><span class="caption">${name}</span>${slider(id)}<span class="time" data-pv="${id}" data-noi18n></span></div>`;

function body() {
  if (P.tab === 'place') return `<div class="snd-places">${PLACES.map(([n, ic], i) => `<button data-pl="${i}">${I[ic]}<span>${n}</span></button>`).join('')}</div>
    <div class="caption snd-say" data-say></div>
    ${line('k', 'Сила')}
    ${settings.place === 1 ? `<div class="snd-row snd-road"><span class="grow" id="snd-road">Дорога за окном</span><button class="toggle" data-road role="switch" aria-labelledby="snd-road"></button></div>${line('road', 'Громкость')}` : ''}
    <div class="snd-h body-strong">Объём в наушниках</div>
    <div class="chips snd-chips">${SPACES.map((n, i) => `<button class="chip" data-sp="${i}">${n}</button>`).join('')}</div>`;
  if (P.tab === 'pace' && book()) {
    const l = chaptersNow(engine.track);
    return `<div class="chips snd-chips">${BOOK_SPEEDS.map((v) => `<button class="chip" data-bs="${v}" data-noi18n>×${v}</button>`).join('')}</div>
    ${line('bspeed', 'Скорость')}<div class="caption snd-say">Голос не становится выше. Скорость запоминается для этой книги</div>
    <div class="snd-ab snd-jump"><button class="btn" data-jump="-15">−15 с</button><button class="btn" data-jump="30">+30 с</button><button class="btn" data-bend>${I.timer}До конца главы</button></div>
    ${l.length ? `<div class="snd-h body-strong">Главы</div><div class="snd-chaps">${l.map((x, i) => `<button class="mi" data-ch="${i}"><span class="grow">${esc(x.title || `${tl('Глава')} ${i + 1}`)}</span><span class="time" data-noi18n>${fmt(x.t)}</span></button>`).join('')}</div>` : ''}`;
  }
  if (P.tab === 'pace') return `<div class="chips snd-chips">${Object.entries(PRESETS).map(([k, [n]]) => `<button class="chip" data-pp="${k}">${n}</button>`).join('')}</div>
    ${line('speed', 'Скорость')}${line('semi', 'Тон')}
    <div class="snd-row"><span class="grow" id="snd-link">Тон вместе со скоростью</span><button class="toggle" data-link role="switch" aria-labelledby="snd-link"></button></div>
    ${line('verb', 'Эхо')}
    <div class="snd-h body-strong">Повтор куска</div>
    <div class="snd-ab"><button class="btn" data-ab="a"></button><button class="btn" data-ab="b"></button><button class="btn" data-ab="off">Убрать</button></div>`;
  const need = D.st && !D.st.have;
  return `<div class="snd-row"><div class="grow"><div class="body-strong" id="snd-prt">Пульт по инструментам</div></div><button class="toggle" data-prt role="switch" aria-labelledby="snd-prt"></button></div>
    <div class="kar-state"><div class="kar-line"><i></i></div><div class="caption" data-prt-st></div></div>
    ${need ? `<div class="kar-model"><div class="caption">Нейросеть делит песню на ударные, бас, голос и остальное. Скачивается один раз, работает без интернета.</div><div class="kar-dl"><button class="btn primary" data-prt-get></button><span class="caption" data-prt-dl></span></div></div>` : ''}
    <div class="snd-desk">${NAMES.map((n, i) => line(`l${i}`, n)).join('')}</div>
    <div class="chips snd-chips">${SOLO.map(([n], i) => `<button class="chip" data-solo="${i}">${n}</button>`).join('')}</div>`;
}

const LOG = Math.log(2);
const RANGE = {
  k: [() => settings.placeK ?? 0.7, (v) => { settings.placeK = Math.round(v * 20) / 20; saveSettings(); engine.setPlace(settings.place, settings.placeK); }, (v) => `${Math.round(v * 100)}%`],
  road: [() => settings.roadK ?? 0.5, (v) => { settings.roadK = Math.max(0.05, Math.round(v * 20) / 20); settings.road = true; saveSettings(); engine.setRoad(roadNow()); }, (v) => `${Math.round(v * 100)}%`],
  // Середина — обычная скорость, края — вдвое медленнее и вдвое быстрее.
  speed: [() => (Math.log(P.speed) / LOG + 1) / 2, (v) => { P.speed = Math.round(2 ** (v * 2 - 1) * 20) / 20; pace(); }, () => `×${P.speed.toFixed(2)}`],
  semi: [() => (P.link ? Math.max(0, Math.min(1, Math.log(P.speed) / LOG / 2 + 0.5)) : (P.semi + 12) / 24), (v) => { P.link = false; P.semi = Math.round(v * 24) - 12; pace(); }, () => { const n = P.link ? (Math.log(P.speed) / LOG) * 12 : P.semi; return `${n > 0.05 ? '+' : n < -0.05 ? '−' : ''}${Math.abs(n).toFixed(P.link ? 1 : 0)}`; }],
  bspeed: [() => (bookSpeed() - 0.5) / 2.5, (v) => { setBookSpeed(0.5 + v * 2.5); pace(); }, () => `×${bookSpeed().toFixed(2)}`],
  verb: [() => P.verb, (v) => { P.verb = Math.round(v * 20) / 20; engine.setVerb(P.verb); mark(); draw(); }, (v) => `${Math.round(v * 100)}%`],
  ...Object.fromEntries(NAMES.map((_, i) => [`l${i}`, [() => D.lv[i] / 1.5, (v) => { const x = Math.round(v * 30) / 20; setLevels(D.lv.map((o, k) => (k === i ? (Math.abs(x - 1) < 0.06 ? 1 : x) : o))); }, () => `${Math.round(D.lv[i] * 100)}%`]])),
};

const put = (el, s) => { const v = tl(s); if (el && el.textContent !== v) el.textContent = v; };

function draw() {
  drawAb();
  if (!panel) return;
  const bk = P.tab === 'pace' && book(), shape = `${P.tab}|${P.tab === 'place' && settings.place === 1}|${P.tab === 'parts' && D.st && !D.st.have}|${bk ? `${engine.track.path}${chaptersNow(engine.track).length}` : ''}`;
  const was = panel._shape && panel._shape !== shape ? panel.offsetHeight : 0;
  if (panel._shape !== shape) {
    panel._shape = shape;
    $('.snd-body', panel).innerHTML = body();
    for (const el of $$('[data-ps]', panel)) { const [, set] = RANGE[el.dataset.ps]; makeSlider(el, { onInput: (v) => { set(v); draw(); } }); }
  }
  for (const b of $$('[data-ptb]', panel)) { b.classList.toggle('on', b.dataset.ptb === P.tab); b.setAttribute('aria-selected', b.dataset.ptb === P.tab); }
  for (const el of $$('[data-ps]', panel)) {
    const [get, , text] = RANGE[el.dataset.ps], v = get();
    if (!el.classList.contains('drag')) el.style.setProperty('--p', v);
    $(`[data-pv="${el.dataset.ps}"]`, panel).textContent = text(v);
  }
  const on = (sel, f) => { for (const b of $$(sel, panel)) { const x = !!f(b.dataset); b.classList.toggle('on', x); b.setAttribute('aria-pressed', x); } };
  if (P.tab === 'place') {
    on('[data-pl]', (d) => +d.pl === settings.place);
    on('[data-sp]', (d) => d.sp === String(settings.space));
    const road = $('[data-road]', panel);
    if (road) { const x = settings.road !== false; road.classList.toggle('on', x); road.setAttribute('aria-checked', x); $('[data-ps="road"]', panel).parentElement.classList.toggle('dim', !x); }
    put($('[data-say]', panel), PLACES[settings.place][2]);
    $('[data-ps="k"]', panel).parentElement.classList.toggle('dim', !settings.place);
  } else if (bk) {
    on('[data-bs]', (d) => +d.bs === bookSpeed());
    const i = chapterAt(chaptersNow(engine.track), engine.time);
    on('[data-ch]', (d) => +d.ch === i);
  } else if (P.tab === 'pace') {
    const now = presetNow();
    on('[data-pp]', (d) => d.pp === now);
    $('[data-link]', panel).classList.toggle('on', P.link);
    const [a, b] = engine.ab || [P.a, null];
    put($('[data-ab="a"]', panel), a === null ? 'Начало здесь' : `A ${fmt(a)}`);
    put($('[data-ab="b"]', panel), b === null ? 'Конец здесь' : `B ${fmt(b)}`);
    $('[data-ab="b"]', panel).disabled = a === null;
    $('[data-ab="off"]', panel).disabled = a === null;
  } else {
    $('[data-prt]', panel).classList.toggle('on', D.on);
    put($('[data-prt-st]', panel), partsText());
    const p = D.prog.get(engine.track && engine.track.path), ln = $('.kar-line', panel);
    ln.classList.toggle('on', D.on && !!p && !p.error && !(p.total && p.done >= p.total));
    ln.firstElementChild.style.transform = `scaleX(${p && p.total ? p.done / p.total : 0})`;
    if (D.st && !D.st.have) { put($('[data-prt-get]', panel), D.dl ? 'Отменить' : D.st.part ? 'Докачать' : 'Скачать'); put($('[data-prt-dl]', panel), D.dl ? dlText() : `${D.st.mb} МБ`); }
    on('[data-solo]', (d) => D.on && String(SOLO[+d.solo][1]) === String(D.lv));
    $('.snd-desk', panel).classList.toggle('dim', !D.on);
  }
  if (was && settings.animations !== false && panel.offsetHeight !== was) {
    const me = panel;
    me.style.overflow = 'hidden';
    me.animate([{ height: `${was}px` }, { height: `${me.offsetHeight}px` }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => { me.style.overflow = ''; };
  }
}

function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.ptb) { P.tab = d.ptb; if (d.ptb === 'parts') status(); draw(); } else if (d.pl) setPlace(+d.pl);
  else if ('road' in d) { settings.road = settings.road === false; saveSettings(); engine.setRoad(roadNow()); draw(); } else if (d.sp) { settings.space = d.sp; saveSettings(); applyAudio(); mark(); draw(); } else if (d.pp) pacePreset(d.pp);
  else if ('link' in d) { P.link = !P.link; P.semi = 0; pace(true); } else if (d.ab === 'a') { if (engine.track) { engine.ab && engine.setAb(null); P.a = engine.time; mark(); draw(); } } else if (d.ab === 'b') { if (engine.ab) P.a = engine.ab[0]; setB(); mark(); draw(); } else if (d.ab === 'off') { P.a = null; engine.setAb(null); mark(); draw(); } else if ('prt' in d) setParts(!D.on);
  else if (d.bs) { setBookSpeed(+d.bs); pace(true); } else if (d.jump) engine.seek(Math.max(0, engine.time + +d.jump)); else if ('bend' in d) sleepAtChapter();
  else if (d.ch) { engine.seek(chaptersNow(engine.track)[+d.ch].t); setTimeout(draw, 60); }
  else if ('prtGet' in d) download();
  else if (d.solo) setLevels(SOLO[+d.solo][1].slice());
}

const mark = () => { for (const b of $$('#b-place, #now-place')) b.classList.toggle('on', placesActive()); };

export const placesOpen = () => !!panel;
export function closePlaces() { if (panel) { bye(panel, 120); panel = null; } }
export function openPlaces(btn, tab) {
  if (panel) { closePlaces(); if (!tab) return; }
  if (tab) P.tab = tab; else if (book()) P.tab = 'pace';
  const W = 360, r = btn && btn.offsetParent !== null ? btn.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight - 90, bottom: innerHeight - 90 };
  panel = document.createElement('div');
  panel.className = 'menu kar snd is-on in';
  panel.id = 'snd';
  panel.innerHTML = `<div class="snd-tabs" role="tablist">${TABS.map(([k, n]) => `<button role="tab" data-ptb="${k}">${n}</button>`).join('')}</div><div class="snd-body"></div>`;
  const right = Math.max(10, Math.min(innerWidth - W - 10, innerWidth - (r.left + r.right) / 2 - W / 2));
  panel.style.right = `${right}px`;
  if (r.top > innerHeight / 2) panel.style.bottom = `${innerHeight - r.top + 10}px`; else panel.style.top = `${r.bottom + 8}px`;
  panel.style.transformOrigin = `50% ${r.top > innerHeight / 2 ? '100%' : '0'}`;
  panel.addEventListener('click', onClick);
  document.body.appendChild(panel);
  draw();
  if (P.tab === 'parts') status();
  if (book()) chapters(engine.track).then(draw);
}

export function initPlaces() {
  engine.solid = isBook;
  engine.paceOf = (t) => (isBook(t) ? bookPace(t) : [P.speed, P.link ? P.speed : semis(P.semi)]);
  for (const id of ['#b-place', '#now-place']) $(id).onclick = (e) => openPlaces(e.currentTarget);
  // Правая кнопка — вернуть обычный звук.
  for (const id of ['#b-place', '#now-place']) $(id).oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); if (placesActive()) resetPlaces(); else openPlaces(e.currentTarget); };
  document.addEventListener('pointerdown', (e) => { if (panel && !e.target.closest('#snd, #b-place, #now-place')) closePlaces(); }, true);
  window.addEventListener('resize', closePlaces);
  const again = () => { engine.setVerb(isBook(engine.track) ? 0 : P.verb); want(); mark(); draw(); };
  engine.addEventListener('trackchange', () => { P.a = null; again(); });
  engine.addEventListener('advanced', again);
  engine.addEventListener('statechange', () => { want(); drawAb(); });
  engine.addEventListener('ab', () => { mark(); draw(); });
  engine.addEventListener('timeupdate', () => {
    // У движка браузера своей петли нет.
    if (engine.ab && !engine.rust && engine.time >= engine.ab[1]) engine.seek(engine.ab[0]);
    if (!D.on) return;
    const t = engine.time, jump = Math.abs(t - D.last) > 3, p = D.prog.get(engine.track && engine.track.path);
    D.last = t;
    want(!(p && p.total && p.done === p.total) && (jump || performance.now() - D.sent > 4000));
  });
  mark();
  if (!TAURI || !TAURI.event) return;
  TAURI.event.listen('parts-progress', ({ payload: p }) => {
    if (!p || !p.path) return;
    D.prog.set(p.path, p);
    if (p.speed) D.speed = p.speed;
    if (p.error === 'no-model') { if (D.st) D.st.have = false; } else if (p.error && D.on && curTrack() && curTrack().path === p.path) toast(tl(p.error), 5000);
    draw();
  });
  TAURI.event.listen('parts-download', ({ payload: p }) => { if (p && D.dl) { D.dl = p; draw(); fillExtra(); } });
}

/** Вернуть обычный звук одним нажатием. */
export function resetPlaces() {
  settings.place = 0; settings.space = '0';
  saveSettings(); applyAudio();
  P.a = null;
  if (engine.ab) engine.setAb(null);
  setParts(false);
  setPace(PRESETS.none[1]);
  updateButtons();
  toast('Обычный звук', 1400);
}
