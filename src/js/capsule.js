// Glow для ПК — capsule.js (2.0): капсула времени.
// Трек прячется из медиатеки и перемешивания, файл лежит где лежал. Когда срок вышел, приходит
// запечатанная капсула без названия песни. Сама она никогда не заиграет.

import { openModal, confirmModal } from './dialogs.js';
import { bye } from './glide.js';
import { I } from './icons.js';
import { afterQueueChange, playTracks } from './player.js';
import { readyCapsules } from './pure.js';
import { S, curTrack, meta, saveMeta, setLibrary } from './state.js';
import { toastUndo } from './undo.js';
import { $, LOCALE, UNKNOWN_ARTIST, esc, picSrc, plural, toast } from './util.js';
import { render } from './views.js';

const DAY = 864e5;
export const TERMS = [['30', 'Месяц'], ['91', 'Три месяца'], ['182', 'Полгода'], ['365', 'Год'], ['1096', 'Три года']];
const list = () => (Array.isArray(meta.capsules) ? meta.capsules : (meta.capsules = []));
const sealed = () => list().filter((c) => !c.done);
export const capsuleHides = () => new Set(sealed().map((c) => c.path));
const day = (ms) => new Date(ms).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
const refresh = () => { setLibrary(S.full || S.tracks); render($('#content').scrollTop); };

// ================= Запечатать =================

export function sealDialog(t) {
  let term = '365';
  const m = openModal(`<div class="modal-head"><div class="heading">Капсула времени</div></div>
    <div class="muted">«${esc(t.title)}» исчезнет из Glow и вернётся сюрпризом. Файл никуда не денется, а открыть капсулу можно и раньше срока.</div>
    <div class="chips cap-terms">${TERMS.map(([d, n]) => `<button class="chip${d === term ? ' on' : ''}" data-term="${d}">${n}</button>`).join('')}</div>
    <textarea class="field cap-note" id="cap-note" maxlength="600" rows="3" placeholder="Записка себе: почему эта песня, что сейчас происходит"></textarea>
    <div class="modal-foot"><button class="btn" data-close>Отмена</button><button class="btn primary" id="cap-ok">Запечатать</button></div>`);
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-term]');
    if (b) { term = b.dataset.term; for (const x of m.el.querySelectorAll('[data-term]')) x.classList.toggle('on', x === b); return; }
    if (!e.target.closest('#cap-ok')) return;
    seal(t, +term, $('#cap-note', m.el).value.trim());
    m.close();
  });
}

export function seal(t, days, note = '', now = Date.now()) {
  const c = { id: Math.random().toString(36).slice(2, 10), path: t.path, title: t.title, artist: t.artist || '', cover: t.cover || '', at: now, open: now + days * DAY, note };
  list().push(c);
  saveMeta();
  // Играющий трек доиграет, а из очереди впереди капсула уходит сразу.
  const cur = curTrack(), keep = cur && cur.path === t.path ? S.qi : -1;
  const q = S.queue.filter((p, i) => p !== t.path || i === keep);
  if (q.length !== S.queue.length) { const now_ = S.queue[S.qi]; S.queue = q; S.qi = q.indexOf(now_); if (S.orig) S.orig = S.orig.filter((p) => p !== t.path || keep >= 0); afterQueueChange(); }
  refresh();
  toastUndo(`Капсула запечатана до ${day(c.open)}`, () => { meta.capsules = list().filter((x) => x !== c); saveMeta(); refresh(); });
  return c;
}

// ================= Открыть =================

let pill = null, later = 0;
/** Капсула пришла: табличка внизу. Название не показываем и ничего не включаем. */
export function checkCapsules() {
  const c = readyCapsules(list())[0];
  if (!c || pill || S.mini || Date.now() < later) return;
  pill = document.createElement('div');
  pill.className = 'cap-pill';
  pill.innerHTML = `<span class="cap-orb"></span><div class="cap-txt"><b>Пришла капсула времени</b><span>Запечатана ${esc(day(c.at))}</span></div><button class="btn primary" data-cap="open">Открыть</button><button class="icon-btn" data-cap="later" title="Позже">${I.close}</button>`;
  pill.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cap]');
    if (!b) return;
    if (b.dataset.cap === 'later') later = Date.now() + 6 * 36e5; else openCapsule(c);
    bye(pill, 160); pill = null;
  });
  document.body.append(pill);
}

export function openCapsule(c) {
  const t = (S.full || S.tracks).find((x) => x.path === c.path);
  c.done = Date.now();
  saveMeta();
  refresh();
  const cover = (t && t.cover) || c.cover;
  const m = openModal(`<div class="cap-open"><div class="cap-shell"><i></i><i></i><div class="cap-cover">${cover ? `<img src="${esc(picSrc(cover, 512))}" alt="">` : I.music}</div></div>
    <div class="cap-name" data-noi18n><b>${esc(t ? t.title : c.title)}</b><span>${esc((t ? t.artist : c.artist) || UNKNOWN_ARTIST)}</span></div>
    <div class="muted">Запечатана ${esc(day(c.at))}</div>
    ${c.note ? `<blockquote class="cap-letter" data-noi18n>${esc(c.note)}</blockquote>` : ''}
    ${t ? '' : '<div class="muted">Файла на прежнем месте уже нет</div>'}</div>
    <div class="modal-foot"><button class="btn" data-close>Закрыть</button>${t ? `<button class="btn primary" id="cap-play">${I.play}Слушать</button>` : ''}</div>`);
  const p = $('#cap-play', m.el);
  if (p) p.onclick = () => { playTracks([t], 0); m.close(); };
}

export function capsulesText() {
  const s = sealed();
  if (!s.length) return 'Правый клик по треку → «В капсулу времени». Он вернётся сюрпризом в выбранный срок';
  return `${plural(s.length, 'капсула ждёт', 'капсулы ждут', 'капсул ждут')} своего срока. Ближайшая: ${day(Math.min(...s.map((c) => c.open)))}`;
}

/** Список запечатанных: дата без названия песни, чтобы не испортить сюрприз. */
export function capsulesDialog() {
  const s = sealed().sort((a, b) => a.open - b.open);
  if (!s.length) { toast('Запечатанных капсул нет'); return; }
  const m = openModal(`<div class="modal-head"><div class="heading">Капсулы времени</div></div>
    <div class="cap-list">${s.map((c) => `<div class="cap-row"><span class="cap-orb"></span><div class="cap-txt"><b>Откроется ${esc(day(c.open))}</b><span>Запечатана ${esc(day(c.at))}</span></div><button class="btn" data-early="${c.id}">Открыть раньше</button></div>`).join('')}</div>
    <div class="modal-foot"><button class="btn" data-close>Закрыть</button></div>`);
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-early]');
    if (!b) return;
    const c = s.find((x) => x.id === b.dataset.early);
    if (!c || (c.open > Date.now() && !(await confirmModal('Открыть раньше срока?', `Капсула должна была ждать до ${esc(day(c.open))}.`)))) return;
    m.close();
    openCapsule(c);
  });
}

export function initCapsules() {
  setTimeout(checkCapsules, 4000);
  setInterval(checkCapsules, 10 * 60e3);
}
