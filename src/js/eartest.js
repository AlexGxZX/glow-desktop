// Glow для ПК — eartest.js (2.3): проверка слуха с личной коррекцией, слепой тест «оригинал или MP3»
// и громкость под шум комнаты. Звук и микрофон — в ядре (src-tauri/src/audio/lab.rs).

import { openModal } from './dialogs.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { makeSlider } from './player.js';
import { EAR_HZ, earGains, earStep, luck } from './pure.js';
import { row, tog } from './settings.js';
import { S, engine, saveSettings, settings } from './state.js';
import { applyAudio } from './ui.js';
import { $, $$, TAURI, invoke, toast } from './util.js';
import { render } from './views.js';

const again = () => { if (S.view.name === 'settings') render($('#content').scrollTop); };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const khz = (f) => (f >= 1000 ? `${f / 1000}k` : String(f));
/** Сначала середина: её легче понять. */
const ORDER = [1, 2, 3, 4, 5, 0];

// ================= Проверка слуха =================

/** Линия коррекции обоих ушей. */
function curve(fix, k = 1) {
  const g = earGains(fix), W = 480, H = 150, x = (i) => 40 + (i * (W - 60)) / (EAR_HZ.length - 1), y = (v) => H - 34 - (v * k / 12) * (H - 60);
  const path = (e) => e.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  return `<svg class="ear-cv" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path class="ear-0" d="M30 ${y(0)}H${W - 10}"/>${EAR_HZ.map((f, i) => `<text x="${x(i)}" y="${H - 8}">${khz(f)}</text>`).join('')}
    <path class="ear-l" d="${path(g[0])}"/><path class="ear-r" d="${path(g[1])}"/>${g.map((e, n) => e.map((v, i) => `<circle class="ear-${n ? 'r' : 'l'}" cx="${x(i)}" cy="${y(v)}" r="4"/>`).join('')).join('')}</svg>`;
}

export function openEarTest() {
  if (!TAURI) return;
  let live = true, press = null, m = null;
  const quiet = () => invoke('tone_set', { on: false, tone: null }).catch(() => {});
  const onKey = (e) => { if (e.code === 'Space' && press) { e.preventDefault(); e.stopPropagation(); press(); } };
  const close = () => { live = false; quiet(); document.removeEventListener('keydown', onKey, true); };
  engine.pause();
  document.addEventListener('keydown', onKey, true);
  m = openModal(`<div class="modal-head"><div class="heading">Проверка слуха</div><button class="icon-btn" data-close>${I.close}</button></div><div id="ear-body" class="ear-body"></div>`, { onClose: close });
  const box = $('#ear-body', m.el);

  const intro = () => {
    box.innerHTML = `<div class="ear-pic">${I.headphones}</div>
      <p>Надень наушники, поставь обычную громкость и сядь там, где тихо. В одно ухо будут звучать очень тихие гудки. Слышишь гудок — жми «Слышу» или пробел. Занимает около четырёх минут.</p>
      <p class="caption muted">Это не медицинская проверка. По ней Glow сделает звук ровным для твоих ушей и твоих наушников. Эквалайзер останется как был.</p>
      <div class="ear-act"><button class="btn primary" data-ear="go">Начать</button></div>`;
    $('[data-ear="go"]', box).onclick = run;
  };

  /** Один гудок: ждём нажатия. Пауза перед ним случайная, чтобы нельзя было жать в такт. */
  const ask = async (hz, db, ear) => {
    await sleep(500 + Math.random() * 1100);
    if (!live) return false;
    let heard = false, go;
    const wait = new Promise((r) => { go = r; });
    press = () => { heard = true; go(); };
    invoke('tone_set', { on: true, tone: { hz, db, ear } }).catch(() => {});
    await Promise.race([wait, sleep(2100)]);
    press = null;
    invoke('tone_set', { on: true, tone: null }).catch(() => {});
    return heard;
  };

  const run = async () => {
    const res = [[], []];
    let done = 0;
    box.innerHTML = `<div class="ear-side"><span data-e="0">${tl('Левое ухо')}</span><span data-e="1">${tl('Правое ухо')}</span></div><div class="scan-bar ear-bar"><div></div></div>
      <button class="ear-hear" id="ear-hear">Слышу</button><p class="caption muted ear-note">Жми, даже если гудок едва слышен. Не слышно — просто жди</p>`;
    const btn = $('#ear-hear', box);
    btn.onpointerdown = () => { if (press) { press(); btn.classList.add('hit'); setTimeout(() => btn.classList.remove('hit'), 160); } };
    for (const ear of [0, 1]) {
      for (const s of $$('[data-e]', box)) s.classList.toggle('on', +s.dataset.e === ear);
      let start = -45;
      for (const i of ORDER) {
        let st = { db: start, hits: {}, n: 0, up: false };
        while (!st.done) {
          const h = await ask(EAR_HZ[i], st.db, ear);
          if (!live) return;
          st = earStep(st, h);
        }
        res[ear][i] = st.at;
        start = Math.min(-30, st.at + 15);
        $('.ear-bar div', box).style.width = `${(++done / (ORDER.length * 2)) * 100}%`;
      }
    }
    quiet();
    settings.earFix = { l: res[0], r: res[1], on: true, at: Date.now() };
    saveSettings(); applyAudio(); again();
    result();
  };

  const result = () => {
    const f = settings.earFix, flat = earGains(f).flat().every((v) => Math.abs(v) < 0.5);
    box.innerHTML = `${curve(f, settings.earFixK)}<div class="ear-side small"><span class="ear-l">${tl('Левое ухо')}</span><span class="ear-r">${tl('Правое ухо')}</span></div>
      <p>${flat ? 'Оба уха слышат ровно, поправлять нечего.' : 'Линии показывают, где Glow добавит звук. Включи песню и сравни с выключенной коррекцией.'}</p>
      <div class="snd-row"><span class="grow" id="ear-onl">Коррекция включена</span><button class="toggle${f.on ? ' on' : ''}" data-ear="on" role="switch" aria-labelledby="ear-onl"></button></div>
      <div class="kar-voice snd-line"><span class="caption">Сила</span><div class="slider" id="ear-k" style="--p:${settings.earFixK / 1.5}"><div class="sl-fill"></div><div class="sl-thumb"></div></div><span class="time" id="ear-kv" data-noi18n>${Math.round(settings.earFixK * 100)}%</span></div>
      <div class="ear-act"><button class="btn" data-ear="again">${I.refresh}Пройти заново</button><button class="btn" data-ear="play">${I.play}Слушать</button><button class="btn primary" data-close>Готово</button></div>`;
    makeSlider($('#ear-k', box), { onInput: (v) => { settings.earFixK = Math.round(v * 30) / 20; saveSettings(); applyAudio(); $('#ear-kv', box).textContent = `${Math.round(settings.earFixK * 100)}%`; $('.ear-cv', box).outerHTML = curve(f, settings.earFixK); } });
    $('[data-ear="on"]', box).onclick = (e) => { f.on = !f.on; e.currentTarget.classList.toggle('on', f.on); saveSettings(); applyAudio(); again(); };
    $('[data-ear="again"]', box).onclick = () => { engine.pause(); run(); };
    $('[data-ear="play"]', box).onclick = () => { if (engine.track) engine.toggle(); else toast('Включи песню'); };
    $('[data-close]', box).onclick = () => m.close();
  };
  if (settings.earFix) result(); else intro();
}

// ================= Слепой тест =================

const ROUNDS = 10;
export function openBlind() {
  const t = engine.track;
  if (!TAURI) return;
  if (!t || t.ym) { toast('Включи песню из своих файлов, лучше FLAC'); return; }
  const at = Math.max(0, Math.min(engine.time || 0, (t.duration || 0) - 14)) || Math.max(0, (t.duration || 0) * 0.35);
  let live = true, x = 0, round = 0, right = 0, kbps = 128;
  const play = (which, el) => { invoke('blind_play', { which }).catch(() => {}); for (const b of $$('[data-bl]', box)) b.classList.toggle('on', b === el); };
  engine.pause();
  const m = openModal(`<div class="modal-head"><div class="heading">Оригинал или MP3?</div><button class="icon-btn" data-close>${I.close}</button></div><div class="ear-body" id="bl-body"></div>`,
    { onClose: () => { live = false; invoke('blind_stop').catch(() => {}); } });
  const box = $('#bl-body', m.el);

  const intro = () => {
    box.innerHTML = `<p>Glow возьмёт 12 секунд песни с того места, где она сейчас, и сожмёт их в MP3. Послушай оба варианта, а потом угадай, какой из них спрятан под знаком вопроса. ${ROUNDS} раз.</p>
      <div class="chips snd-chips">${[128, 192, 256, 320].map((k) => `<button class="chip${k === kbps ? ' on' : ''}" data-k="${k}">MP3 ${k}</button>`).join('')}</div>
      <p class="caption muted">Чем больше число, тем труднее услышать разницу. Эквалайзер и «Места» на это время выключены.</p>
      <div class="ear-act"><button class="btn primary" id="bl-go">Начать</button></div>`;
    for (const b of $$('[data-k]', box)) b.onclick = () => { kbps = +b.dataset.k; for (const o of $$('[data-k]', box)) o.classList.toggle('on', o === b); };
    $('#bl-go', box).onclick = async (e) => {
      e.currentTarget.disabled = true; e.currentTarget.textContent = tl('Готовлю…');
      try {
        const r = await invoke('blind_load', { path: t.path, start: at, kbps });
        if (!live) return;
        if (r && !r.lossless) toast('Эта песня уже сжата: сравнение будет с ней, а не с диском', 5000);
        round = right = 0; step();
      } catch (err) { toast(`${tl('Не вышло')}: ${tl(String(err))}`, 5000); if (live) intro(); }
    };
  };

  const step = () => {
    x = Math.random() < 0.5 ? 0 : 1;
    box.innerHTML = `<div class="caption muted bl-n" data-noi18n>${round + 1} / ${ROUNDS}</div>
      <div class="bl-abx"><button data-bl="0"><b>Оригинал</b></button><button data-bl="x"><b data-noi18n>?</b></button><button data-bl="1"><b data-noi18n>MP3 ${kbps}</b></button></div>
      <p class="bl-q">Что под знаком вопроса?</p>
      <div class="ear-act"><button class="btn" data-an="0">Оригинал</button><button class="btn" data-an="1">MP3</button></div>`;
    for (const b of $$('[data-bl]', box)) b.onclick = () => play(b.dataset.bl === 'x' ? x : +b.dataset.bl, b);
    for (const b of $$('[data-an]', box)) b.onclick = () => { if (+b.dataset.an === x) right++; if (++round >= ROUNDS) end(); else step(); };
    play(x, $('[data-bl="x"]', box));
  };

  const end = () => {
    invoke('blind_play', { which: null }).catch(() => {});
    const p = luck(right, ROUNDS), sure = p < 0.06;
    box.innerHTML = `<div class="bl-res" data-noi18n>${right} / ${ROUNDS}</div>
      <p>${sure ? 'Разницу ты слышишь: столько случайно почти не угадать.' : right >= 7 ? 'Похоже, что-то слышно, но так может и повезти. Попробуй ещё раз.' : 'Разницы не слышно: примерно столько же угадала бы монетка.'}</p>
      <p class="caption muted">${sure ? 'Для этой песни и этих наушников имеет смысл хранить файлы без потерь.' : 'На этих наушниках такой MP3 звучит для тебя как оригинал. Это обычный результат.'}</p>
      <div class="ear-act"><button class="btn" id="bl-again">${I.refresh}Ещё раз</button><button class="btn primary" id="bl-close">Готово</button></div>`;
    $('#bl-again', box).onclick = intro;
    $('#bl-close', box).onclick = () => m.close();
  };
  intro();
}

// ================= Громкость под шум комнаты =================

const N = { on: false, busy: false, db: null, gain: 0 };
const noiseText = () => (N.busy ? 'Открываю микрофон…' : !N.on ? 'Glow слушает микрофон и прибавляет громкость, когда вокруг шумно, а потом убавляет. Записи нет: остаётся одно число. Включается каждый раз вручную'
  : N.db === null ? 'Слушаю комнату…' : `${tl('Сейчас поправка')} ${N.gain > 0.05 ? '+' : N.gain < -0.05 ? '−' : ''}${Math.abs(N.gain).toFixed(1)} ${tl('дБ')}`);
const drawNoise = () => { const s = $('#noise-st'), b = $('[data-cmd="noise"]'); if (s) s.textContent = tl(noiseText()); if (b) b.classList.toggle('on', N.on); };
export async function flipNoise() {
  if (N.busy) return;
  if (N.on) { N.on = false; N.db = null; invoke('noise_stop').catch(() => {}); drawNoise(); return; }
  N.busy = true; drawNoise();
  try { await invoke('noise_start', { max: +settings.noiseMax || 6 }); N.on = true; } catch (e) { toast(tl(String(e)), 6000); }
  N.busy = false; drawNoise();
}
export async function noiseMax() { if (N.on) { await flipNoise(); flipNoise(); } }

export function initEarTest() {
  if (TAURI && TAURI.event) TAURI.event.listen('noise', ({ payload: p }) => { if (p && N.on) { N.db = p.db; N.gain = p.gain; drawNoise(); } });
}

/** Группы настроек «Твой слух» и «Старые записи». */
export function earGroups(range) {
  const f = settings.earFix;
  return `<div class="set-group"><div class="heading">Твой слух</div><div class="set-card">
      ${row('Проверка слуха', f ? `Пройдена ${new Date(f.at).toLocaleDateString('ru-RU')}. ${f.on ? 'Коррекция включена' : 'Коррекция выключена'}` : 'Четыре минуты тихих гудков, и Glow подстроит звук под каждое ухо', `<button class="btn" data-cmd="ear-test">${I.ear}${f ? 'Открыть' : 'Пройти'}</button>`)}
      ${row('Оригинал или MP3?', 'Слепой тест: слышишь ли ты разницу на своих наушниках', `<button class="btn" data-cmd="blind-test">${I.ab}Проверить</button>`)}
      ${row('Громкость под шум комнаты', `<span id="noise-st">${noiseText()}</span>`, `<button class="toggle${N.on ? ' on' : ''}" data-cmd="noise"></button>`)}
      ${row('Насколько прибавлять', 'Предел для громкости под шум', range('noiseMax', 3, 12, 1, settings.noiseMax, `+${settings.noiseMax} ${tl('дБ')}`))}
    </div></div>
    <div class="set-group"><div class="heading">Старые записи</div><div class="set-card">
      ${row('Вернуть верха', 'У старых MP3 срезаны высокие частоты. Glow достраивает их по тому, что осталось. Файлы не меняются, а у целых записей ничего не происходит', tog('restoreHigh', settings.restoreHigh))}
      ${row('Вернуть удары', 'Современные записи часто сжаты до предела. Glow восстанавливает срезанные пики, и барабаны снова бьют', tog('restorePunch', settings.restorePunch))}
    </div></div>`;
}
