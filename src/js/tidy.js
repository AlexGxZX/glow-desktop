// Glow для ПК — tidy.js (2.2): «Порядок в файлах». Узнать песни без названий, проверить качество, разложить файлы
// по папкам. Ничего не начинается само и ничего не стирается: сначала показываем, что будет, и всё можно вернуть.

import { confirmModal, trackMenu } from './dialogs.js';
import { applyRelinks } from './features.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { scan } from './library.js';
import { QUAL } from './quality.js';
import { ymFind, ymSignedIn } from './yandex.js';
import { TIDY_TPL, betterCopy, qualOf, nameless, tidyPlan } from './pure.js';
import { playTracks, updateNowPlaying } from './player.js';
import { newPlaylist } from './sidebar.js';
import { S, saveSettings, setLibrary, settings } from './state.js';
import { coverHtml, emptyHtml, viewHead } from './ui.js';
import { toastUndo } from './undo.js';
import { $, TAURI, UNKNOWN_ARTIST, esc, invoke, plural, toast, tracksWord } from './util.js';
import { go, render } from './views.js';

const T = { tab: 'names', q: { on: false, stop: false, done: 0, total: 0, res: QUAL, find: new Map() }, n: { on: false, stop: false, done: 0, total: 0, res: new Map(), err: '', none: 0 }, org: { root: '', plan: null, busy: false, last: 0 } };
export const tidyState = T;
const files = () => S.tracks.filter((t) => !t.missing && !t.ym && !t.cue && !S.external.has(t.path));
const here = () => S.view.name === 'tidy';
const redraw = () => { if (here()) render($('#content').scrollTop); };
/** Полоса и счётчик меняются на месте: страницу ради них не перерисовываем. */
const tick = (x) => { const b = $('#td-bar'); if (!here() || !b) return; b.firstElementChild.style.width = `${(x.done / Math.max(1, x.total)) * 100}%`; $('#td-n').textContent = `${x.done} / ${x.total}`; };
const bar = (x, stop) => `<div class="td-run"><div class="scan-bar td-bar" id="td-bar"><div style="width:${(x.done / Math.max(1, x.total)) * 100}%"></div></div><span id="td-n" class="muted" data-noi18n>${x.done} / ${x.total}</span><button class="btn" data-td="${stop}">${I.close}Остановить</button></div>`;
const rowOf = (t, sub, right) => `<div class="td-row" data-p="${esc(t.path)}"><button class="r-cover" data-td="play" title="Слушать">${coverHtml(t.cover, false, 96)}</button>
  <div class="grow"><b data-noi18n>${esc(t.title)} <i>— ${esc(t.artist || UNKNOWN_ARTIST)}</i></b><small>${sub}</small></div>${right}</div>`;

// ---------- Узнать песню ----------

/** Узнать песни по звуку. Сеть — только здесь и только по нажатию: уходит отпечаток, не файл. */
export async function guessNames(list) {
  const n = T.n;
  if (n.on) return;
  if (settings.offline) { toast('Включён режим без интернета: распознавание недоступно', 4000); return; }
  Object.assign(n, { on: true, stop: false, done: 0, total: list.length, err: '', none: 0, ran: true });
  redraw();
  for (const t of list) {
    if (n.stop) break;
    try {
      const g = await invoke('acoust_find', { path: t.path });
      if (g && g.length && g[0].score >= 0.5) n.res.set(t.path, { g, i: 0, on: g[0].score >= 0.8 && !!g[0].artist });
      else n.none++;
    } catch (e) {
      const m = String(e);
      if (/^(net|key):/.test(m)) { n.err = m.slice(4); break; }
      n.none++;
    }
    n.done++; tick(n);
  }
  n.on = false;
  redraw();
}

/** Что записать: название и исполнителя — всегда, альбом, год и номер — только если их не было. */
function editOf(t, g) {
  const e = { title: g.title, artist: g.artist };
  if (!t.album && g.album) { e.album = g.album; if (!t.track_no && g.track_no) e.track_no = g.track_no; }
  if (!t.year && g.year) e.year = String(g.year);
  return e;
}
const FULL = { title: null, artist: null, album: null, album_artist: null, genre: null, year: null, track_no: null, cover: null, remove_cover: false };

async function putTags(jobs) {
  let ok = 0, err = '';
  for (const [path, edit] of jobs) {
    try {
      const upd = await invoke('write_tags', { path, edit: { ...FULL, ...edit } });
      const i = S.tracks.findIndex((x) => x.path === path);
      if (i >= 0) S.tracks[i] = upd;
      ok++;
    } catch (e) { err = String(e); }
  }
  setLibrary(S.full || S.tracks); updateNowPlaying(); redraw();
  if (err) toast(`Часть файлов не записалась: ${err}`, 6000);
  return ok;
}
async function saveNames(paths) {
  const jobs = [], back = [];
  for (const p of paths) {
    const r = T.n.res.get(p), t = S.byPath.get(p);
    if (!r || !t) continue;
    const e = editOf(t, r.g[r.i]);
    jobs.push([p, e]);
    back.push([p, Object.fromEntries(Object.keys(e).map((k) => [k, k === 'track_no' ? t[k] || 0 : t[k] || '']))]);
  }
  if (!jobs.length) return;
  const ok = await putTags(jobs);
  for (const [p] of jobs) T.n.res.delete(p);
  redraw();
  if (ok) toastUndo(`Подписано песен: ${ok}`, () => { putTags(back); });
}

/** «Узнать песню» из меню песни: одна, с ответом сразу. */
export async function guessOne(t) {
  if (settings.offline) { toast('Включён режим без интернета: распознавание недоступно', 4000); return; }
  toast('Слушаю песню…', 20000);
  try {
    const g = await invoke('acoust_find', { path: t.path });
    if (!g || !g.length || g[0].score < 0.5) { toast('Такой песни в базе AcoustID нет', 4000); return; }
    toast('Песня узнана');
    T.n.res.set(t.path, { g, i: 0, on: true }); T.n.ran = true; T.tab = 'names';
    go('tidy');
  } catch (e) { toast(String(e).replace(/^(net|key):/, ''), 7000); }
}

function namesHtml() {
  const n = T.n, list = files().filter(nameless).filter((t) => !n.res.has(t.path)), res = [...n.res].map(([p, r]) => [S.byPath.get(p), r]).filter((x) => x[0]);
  const on = res.filter((x) => x[1].on).length;
  const head = n.on ? bar(n, 'n-stop') : `<div class="td-act">${list.length ? `<button class="btn primary" data-td="n-go">${I.mag}Узнать: ${tracksWord(list.length)}</button>` : ''}${res.length ? `<button class="btn ${list.length ? '' : 'primary'}" data-td="n-save" ${on ? '' : 'disabled'}>${I.check}Записать в файлы: ${on}</button><button class="btn" data-td="n-clear">Убрать список</button>` : ''}</div>`;
  return `<p class="muted td-say">Glow слушает песню и спрашивает её имя у открытой базы AcoustID. В интернет уходит только отпечаток звука: ни файла, ни его названия.</p>
    ${n.err ? `<div class="td-err">${I.info}<span>${esc(n.err)}</span></div>` : ''}${head}
    ${n.ran && !n.on && n.none ? `<p class="caption">${plural(n.none, 'песню', 'песни', 'песен')} узнать не удалось: их нет в базе.</p>` : ''}
    ${res.length ? `<div class="td-list">${res.map(([t, r]) => { const g = r.g[r.i], e = editOf(t, g); return rowOf(t, `<em class="td-new" data-noi18n>${I.right}${esc(g.title)} — ${esc(g.artist || '?')}${e.album ? ` · ${esc(e.album)}` : ''}${e.year ? ` · ${esc(e.year)}` : ''}</em>`,
    `${r.g.length > 1 ? `<button class="btn td-var" data-td="n-var">Другой вариант</button>` : ''}<span class="td-pc ${g.score > 0.8 ? 'good' : ''}" title="Насколько совпал звук" data-noi18n>${Math.round(g.score * 100)}%</span><input type="checkbox" class="td-ck" data-td="n-ck" ${r.on ? 'checked' : ''}>`); }).join('')}</div>`
    : list.length || n.on || n.err ? '' : emptyHtml('check', 'У всех песен есть имя', 'Если какая-то подписана неверно, нажми по ней правой кнопкой и выбери «Узнать песню».')}`;
}

// ---------- Качество ----------

const VERDICT = {
  bad: ['Не читается', () => 'Файл повреждён целиком или это не музыка', 'bad'],
  cut: ['Обрывается', (q) => tl('Читается {0} из {1}').replace('{0}', mmss(q.secs)).replace('{1}', mmss(q.want)), 'bad'],
  holes: ['Битые куски', (q) => tl('Не прочиталось примерно {0} с').replace('{0}', (q.want - q.secs).toFixed(1)), 'bad'],
  fake: ['Похоже, из MP3', (q) => tl('Верх обрезан на {0} кГц, как у MP3 {1} кбит/с. Файл большой, а звук нет').replace('{0}', (q.top / 1000).toFixed(1)).replace('{1}', q.was), 'warn'],
  puffed: ['Дутый битрейт', (q) => tl('Верх обрезан на {0} кГц: сжато из файла около {1} кбит/с').replace('{0}', (q.top / 1000).toFixed(1)).replace('{1}', q.was), 'warn'],
  hires: ['Hi-Res без Hi-Res', () => 'Выше обычных 22 кГц пусто: это тот же CD, только больше размером', 'note'],
};
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// «Найти лучше» (2.3): для тех, у кого есть и свои файлы, и Яндекс Музыка. Сначала медиатека, потом каталог Яндекса.
const canFind = () => settings.ymOn && ymSignedIn();
async function findBetter(t) {
  const q = T.q, own = betterCopy(t, files(), (x) => QUAL.get(x.path));
  if (own) { q.find.set(t.path, { own }); redraw(); return; }
  if (settings.offline) { toast('Включён режим без интернета', 3000); return; }
  q.find.set(t.path, { wait: true }); redraw();
  let hit = null;
  try {
    const r = await invoke('ym_search', { text: [t.artist, t.title].filter(Boolean).join(' ') });
    hit = betterCopy({ ...t, path: '' }, ((r && r.tracks) || []).map((x) => ({ ...x, ym: false, format: 'FLAC' })), () => null);
  } catch (e) { q.find.delete(t.path); redraw(); toast(tl(String(e)), 4000); return; }
  q.find.set(t.path, hit ? { ym: hit } : { none: true });
  redraw();
}
function foundHtml(t) {
  const f = T.q.find.get(t.path);
  if (!f) return '';
  if (f.wait) return `<em class="td-new">${tl('Ищу…')}</em>`;
  if (f.own) { const q = qualOf(f.own, QUAL.get(f.own.path)); return `<em class="td-new" data-noi18n>${I.right}${esc(tl('В медиатеке есть'))} ${esc(q ? q.name : f.own.format)} <button class="btn-text" data-td="q-own">${esc(tl('Слушать'))}</button></em>`; }
  if (f.ym) return `<em class="td-new" data-noi18n>${I.right}${esc(tl('Есть в Яндекс Музыке'))}: ${esc(f.ym.title)} — ${esc(f.ym.artist || '')} <button class="btn-text" data-td="q-ym">${esc(tl('Открыть'))}</button></em>`;
  return `<em class="td-new">${tl('Лучше не нашлось')}</em>`;
}

/** Прежние итоги проверки пришли: метки в списке и плеере обновляются на месте. */
export function qualReady() { S.vl && S.vl.refresh(); updateNowPlaying(); }

export async function checkQuality() {
  const q = T.q;
  if (q.on) return;
  Object.assign(q, { on: true, stop: false, done: 0, ran: true });
  const todo = files().filter((t) => !q.res.has(t.path));
  q.total = todo.length; redraw();
  let i = 0;
  const work = async () => {
    while (i < todo.length && !q.stop) {
      const t = todo[i++];
      const r = await invoke('quality_check', { path: t.path, last: i >= todo.length || q.stop }).catch(() => null);
      if (r) q.res.set(t.path, r);
      q.done++; tick(q);
      // Находки показываем сразу, но не чаще, чем глаз успевает прочесть.
      if (r && r.v !== 'ok' && Date.now() - (q.at || 0) > 2500) { q.at = Date.now(); redraw(); }
    }
  };
  // Музыка важнее проверки: два файла разом, не больше.
  await Promise.all([work(), work()]);
  q.on = false; redraw(); updateNowPlaying();
  const bad = [...q.res.values()].filter((r) => r.v !== 'ok').length;
  if (!q.stop) toast(bad ? `Проверка закончена. Обрати внимание: ${tracksWord(bad)}` : 'Проверка закончена: всё в порядке', 4000);
}

function qualityHtml() {
  const q = T.q, all = files(), left = all.filter((t) => !q.res.has(t.path)).length;
  const found = Object.keys(VERDICT).map((v) => [v, all.filter((t) => (q.res.get(t.path) || {}).v === v)]).filter((x) => x[1].length);
  const checked = all.length - left;
  return `<p class="muted td-say">Glow прочитает каждый файл до конца и посмотрит на верхние частоты. Так видно оборванные песни и FLAC, сделанный из MP3. Это подсказка, а не приговор: бывает, что так звучит сама запись.</p>
    ${q.on ? bar(q, 'q-stop') : `<div class="td-act">${left ? `<button class="btn primary" data-td="q-go">${I.search}${checked ? 'Проверить остальные' : 'Проверить'}: ${tracksWord(left)}</button>` : ''}${checked ? `<span class="muted">Проверено: ${tracksWord(checked)}</span>` : ''}</div>`}
    ${found.map(([v, l]) => `<div class="section-title heading td-h"><span>${VERDICT[v][0]}</span> <span class="muted" data-noi18n>${l.length}</span><button class="btn" data-td="q-pl" data-v="${v}">${I.playlist}В плейлист</button></div>
      <div class="td-list">${l.slice(0, 200).map((t) => rowOf(t, `<span class="td-v ${VERDICT[v][2]}">${esc(tl(VERDICT[v][1](q.res.get(t.path))))}</span>${foundHtml(t)}`, `${canFind() && (v === 'puffed' || v === 'fake') && !q.find.has(t.path) ? `<button class="btn" data-td="q-find">${I.search}Найти лучше</button>` : ''}<button class="icon-btn" data-td="reveal" title="Показать в папке">${I.folder}</button>`)).join('')}</div>`).join('')}
    ${!found.length && checked && !left && !q.on ? emptyHtml('check', 'Все файлы в порядке', 'Ни обрывов, ни подделок под высокое качество.') : ''}`;
}

// ---------- Раскладка ----------

const rootsOf = () => settings.folders.filter((f) => S.tracks.some((t) => t.path.startsWith(f)));
function orgPlan() {
  const o = T.org, roots = rootsOf();
  if (!roots.includes(o.root)) o.root = roots[0] || '';
  const key = `${o.root}|${settings.tidyTpl}|${S.tracks.length}|${S.tidyVer || 0}`;
  if (o.key !== key) { o.key = key; o.plan = o.root ? tidyPlan(files().concat(S.tracks.filter((t) => t.cue)), o.root, settings.tidyTpl, tl('Сборники')) : null; o.sample = null; }
  return o.plan;
}
function orgHtml() {
  const o = T.org, p = orgPlan(), roots = rootsOf();
  if (!p) return emptyHtml('folder', 'Папок с музыкой нет', 'Добавь папку в настройках, и её можно будет разложить.');
  const cut = (s) => esc(s.slice(o.root.length).replace(/^[\\/]/, '')).replace(/[\\/]/g, '<i>›</i>'), stay = p.stay;
  const why = [stay.tags && `<span>${tl('Не хватает названия, исполнителя или альбома')}: ${stay.tags}</span>`, stay.cue && `<span>${tl('Альбом одним файлом с CUE')}: ${stay.cue}</span>`, stay.long && `<span>${tl('Слишком длинный путь для Windows')}: ${stay.long}</span>`].filter(Boolean);
  return `<p class="muted td-say">Файлы переедут в понятные папки по своим тегам. Оценки, плейлисты, дневник и обложки поедут следом, а разложенное можно вернуть одной кнопкой. Ничего не удаляется.</p>
    <div class="td-act">${roots.length > 1 ? `<select class="select" id="td-root" data-noi18n>${roots.map((r) => `<option ${r === o.root ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>` : ''}
      <select class="select" id="td-tpl">${Object.entries(TIDY_TPL).map(([k, v]) => `<option value="${k}" ${k === settings.tidyTpl ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
      <button class="btn primary" data-td="o-go" ${p.moves.length && !o.busy ? '' : 'disabled'}>${I.folder}${o.busy ? 'Раскладываю…' : `Разложить: ${plural(p.moves.length, 'файл', 'файла', 'файлов')}`}</button>
      ${o.last && !o.busy ? `<button class="btn" data-td="o-undo">${I.back}Вернуть как было: ${o.last}</button>` : ''}</div>
    ${o.busy ? bar(o, 'o-none').replace(/<button.*<\/button>/, '') : ''}
    <p class="caption td-sum">${p.same ? `<span>${tl('Уже на месте')}: ${p.same}</span>` : ''}${why.length ? `<span>${tl('Останутся где были')}. </span>${why.join('')}` : ''}</p>
    ${p.moves.length ? `<div class="td-moves" data-noi18n>${p.moves.slice(0, 200).map(([a, b]) => `<div><span>${cut(a)}</span>${I.right}<b>${cut(b)}</b></div>`).join('')}${p.moves.length > 200 ? `<div class="muted">… ${p.moves.length - 200}</div>` : ''}</div>` : emptyHtml('check', 'Всё уже разложено', 'Файлы лежат именно так, как в выбранном порядке.')}`;
}

async function orgDone(r, say) {
  const o = T.org;
  // Сначала память о песнях едет за файлами, потом медиатека перечитывает папки.
  if (r.done.length) {
    await applyRelinks(r.done.map(([from, to]) => ({ from, to })));
    const to = new Map(r.done);
    setLibrary((S.full || S.tracks).map((t) => (to.has(t.path) ? { ...t, path: to.get(t.path) } : t)));
  }
  o.busy = false; S.tidying = false; S.tidyVer = (S.tidyVer || 0) + 1;
  o.last = await invoke('organize_last').catch(() => 0) || 0;
  await scan(true); redraw();
  toast(r.failed.length ? `${tl(say)}: ${r.done.length}. ${tl('Не получилось')}: ${r.failed.length} (${r.failed[0][1]})` : `${tl(say)}: ${r.done.length}`, 6000);
}
async function orgGo() {
  const o = T.org, p = o.plan;
  if (!(await confirmModal('Разложить файлы?', `Переедет: <b>${plural(p.moves.length, 'файл', 'файла', 'файлов')}</b>. Они останутся в той же папке с музыкой, изменятся только подпапки и имена. Вернуть можно здесь же.`, 'Разложить'))) return;
  Object.assign(o, { busy: true, done: 0, total: p.moves.length }); S.tidying = true; redraw();
  try { await orgDone(await invoke('organize_apply', { root: o.root, moves: p.moves.map((m) => [m[0], m[1]]) }), 'Разложено файлов'); } catch (e) { o.busy = false; S.tidying = false; redraw(); toast(`Не получилось разложить: ${e}`, 6000); }
}
async function orgUndo() {
  const o = T.org;
  o.busy = true; S.tidying = true; redraw();
  try { await orgDone(await invoke('organize_undo', { root: o.root }), 'Вернулось файлов'); } catch (e) { o.busy = false; S.tidying = false; redraw(); toast(`Не получилось вернуть: ${e}`, 6000); }
}

// ---------- Экран ----------

const TABS = { names: ['Узнать песни', 'mag'], quality: ['Качество', 'eq'], folders: ['Разложить по папкам', 'folder'] };
export function renderTidy(c) {
  if (!T.init) {
    T.init = true;
    invoke('quality_all', { paths: files().map((t) => t.path) }).then((r) => { if (r) for (const [p, q] of Object.entries(r)) T.q.res.set(p, q); redraw(); }).catch(() => {});
    invoke('organize_last').then((n) => { T.org.last = n || 0; if (n) redraw(); }).catch(() => {});
    if (TAURI && TAURI.event) TAURI.event.listen('organize', (e) => { T.org.done = e.payload[0]; T.org.total = e.payload[1]; tick(T.org); });
  }
  c.innerHTML = `${viewHead({ title: 'Порядок в файлах', noCover: true, actions: false })}
    <div class="td-tabs" role="tablist">${Object.entries(TABS).map(([k, [n, i]]) => `<button role="tab" class="${T.tab === k ? 'on' : ''}" data-td="tab" data-k="${k}">${I[i]}<span>${n}</span></button>`).join('')}<button data-go="dupes">${I.queue}<span>Дубликаты</span></button></div>
    <div class="td-body">${T.tab === 'names' ? namesHtml() : T.tab === 'quality' ? qualityHtml() : orgHtml()}</div>`;
  const track = (e) => { const r = e.target.closest('[data-p]'); return r && S.byPath.get(r.dataset.p); };
  const body = c.querySelector('.td-body');
  body.oncontextmenu = (e) => { const t = track(e); if (t) trackMenu(e, t); };
  c.querySelectorAll('[data-td]').forEach((b) => {
    b.onclick = (e) => {
      const k = b.dataset.td, t = track(e);
      if (k === 'tab') { T.tab = b.dataset.k; render(0); }
      else if (k === 'play') playTracks([t], 0);
      else if (k === 'reveal') invoke('reveal', { path: t.path });
      else if (k === 'n-go') guessNames(files().filter(nameless).filter((x) => !T.n.res.has(x.path)));
      else if (k === 'n-stop') T.n.stop = true;
      else if (k === 'n-ck') { T.n.res.get(t.path).on = b.checked; redraw(); }
      else if (k === 'n-var') { const r = T.n.res.get(t.path); r.i = (r.i + 1) % r.g.length; r.on = true; redraw(); }
      else if (k === 'n-save') saveNames([...T.n.res].filter((x) => x[1].on).map((x) => x[0]));
      else if (k === 'n-clear') { T.n.res.clear(); T.n.err = ''; redraw(); }
      else if (k === 'q-go') checkQuality();
      else if (k === 'q-find') findBetter(t);
      else if (k === 'q-own') playTracks([T.q.find.get(t.path).own], 0);
      else if (k === 'q-ym') ymFind(t);
      else if (k === 'q-stop') T.q.stop = true;
      else if (k === 'q-pl') newPlaylist(files().filter((x) => (T.q.res.get(x.path) || {}).v === b.dataset.v).map((x) => x.path));
      else if (k === 'o-go') orgGo();
      else if (k === 'o-undo') orgUndo();
    };
  });
  const root = $('#td-root'), tpl = $('#td-tpl');
  if (root) root.onchange = () => { T.org.root = root.value; redraw(); };
  if (tpl) tpl.onchange = () => { settings.tidyTpl = tpl.value; saveSettings(); redraw(); };
}
