// Glow для ПК — filter.js (2.2): кнопки-фильтры над списком и поиск по открытому списку (Ctrl+F).
// Набор живёт в S.view.flt: ушёл в альбом и вернулся — фильтр на месте, открыл раздел заново — список целый.

import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { hideMenu, promptModal, showMenu } from './dialogs.js';
import { bpmOf } from './bpmkey.js';
import { losslessTrack } from './pure.js';
import { ruleMatch, saveSmart } from './smart.js';
import { newPlaylist } from './sidebar.js';
import { S, favs, meta, settings } from './state.js';
import { emptyHtml } from './ui.js';
import { $, coll, esc, norm, toast } from './util.js';

const DAY = 86400;
/** Кнопка: название, быстрая проверка и те же условия для подборки. */
const CHIPS = {
  fav: ['Любимые', (t) => favs.has(t.path), [{ field: 'favorite', op: 'yes', value: '' }]],
  hq: ['Без потерь', losslessTrack, [{ field: 'lossless', op: 'yes', value: '' }]],
  star: ['★ 4 и выше', (t) => (meta.ratings[t.path] || 0) >= 4, [{ field: 'rating', op: 'gt', value: '3' }]],
  fresh: ['Новые', (t) => Date.now() / 1000 - (t.added || 0) < 30 * DAY, [{ field: 'added', op: 'lt', value: '30' }]],
  never: ['Ни разу не слушал', (t) => !meta.plays[t.path], [{ field: 'plays', op: 'lt', value: '1' }]],
  long: ['Давно не слушал', (t) => !!meta.last[t.path] && Date.now() / 1000 - meta.last[t.path] > 90 * DAY, [{ field: 'last', op: 'gt', value: '90' }, { field: 'plays', op: 'gt', value: '0' }]],
  calm: ['Спокойные', (t) => { const b = bpmOf(t); return b > 0 && b < 95; }, [{ field: 'bpm', op: 'lt', value: '95' }]],
  fast: ['Быстрые', (t) => bpmOf(t) > 125, [{ field: 'bpm', op: 'gt', value: '125' }]],
};
/** Где фильтры уместны: в «Топе треков» или на странице Яндекса они только мешали бы. */
const LISTS = new Set(['tracks', 'favorites', 'genre', 'folder', 'playlist', 'smart', 'smartx', 'artist', 'album', 'history', 'similar', 'discover']);
const GRIDS = new Set(['albums', 'artists', 'folders']);
const MIN = 12;

const blank = () => ({ q: '', on: [], genre: '', dec: 0, open: false });
const now = () => S.view.flt || null;
const need = () => (S.view.flt = S.view.flt || blank());
const active = (f) => !!f && !!(f.q || f.on.length || f.genre || f.dec);
export const filterOn = () => active(now());
const year = (t) => parseInt(t.year, 10) || 0;
const decade = (t) => { const y = year(t); return y > 1900 ? Math.floor(y / 10) * 10 : 0; };
const decName = (d) => (d >= 2000 ? `${d}-е` : `${d % 100}-е`);
const hits = (f, s) => norm(f.q).split(/\s+/).filter(Boolean).every((w) => s.includes(w));

function pass(f, t) {
  if (f.q && !hits(f, t._s || norm(`${t.title} ${t.artist} ${t.album}`))) return false;
  if (f.genre && t.genre !== f.genre) return false;
  if (f.dec && decade(t) !== f.dec) return false;
  return f.on.every((id) => CHIPS[id][1](t));
}

// ================= Полоса =================

let again = null; // нарисовать список заново с новым набором

function barHtml(items, chips) {
  const f = now() || blank();
  const some = (test) => { let yes = false, no = false; for (const t of items) { if (test(t)) yes = true; else no = true; if (yes && no) return true; } return false; };
  let h = '';
  if (chips) {
    for (const [id, [name, test]] of Object.entries(CHIPS)) if (f.on.includes(id) || some(test)) h += `<button class="chip${f.on.includes(id) ? ' on' : ''}" data-flt="${id}" aria-pressed="${f.on.includes(id)}">${name}</button>`;
    const g0 = items[0] && items[0].genre, d0 = items[0] && decade(items[0]);
    if (f.genre || items.some((t) => t.genre !== g0)) h += `<button class="chip${f.genre ? ' on' : ''}" data-fmenu="genre">${f.genre ? esc(f.genre) : 'Жанр'}${I.down}</button>`;
    if (f.dec || items.some((t) => decade(t) !== d0)) h += `<button class="chip${f.dec ? ' on' : ''}" data-fmenu="dec">${f.dec ? decName(f.dec) : 'Годы'}${I.down}</button>`;
  }
  return h;
}

/**
 * Полоса перед `host`; возвращает отобранное. kind — 'list' или 'grid', text(x) — где искать слова в сетке.
 * redo(x) рисует список снова: полоса при этом остаётся той же, и курсор в поле не теряется.
 */
export function filterItems(host, items, kind, redo, text) {
  const where = kind === 'grid' ? GRIDS : LISTS, name = S.view.name;
  let bar = host.previousElementSibling;
  if (!bar || !bar.classList.contains('flt')) bar = null;
  if (!where.has(name)) return { items, on: false };
  const f = now(), chips = kind === 'list' && settings.listChips !== false && items.length >= MIN && name !== 'album';
  again = redo;
  if (!chips && !(f && (f.open || active(f)))) { if (bar) bar.remove(); return { items, on: false }; }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'flt';
    bar.innerHTML = `<div class="flt-find"><button class="icon-btn" data-fcmd="find" title="Фильтр этого списка (Ctrl+F)">${I.search}</button><input class="flt-in" type="text" spellcheck="false" autocomplete="off" placeholder="Найти в этом списке" title="Ещё раз Ctrl+F — поиск везде"></div>
      <div class="flt-chips"></div><div class="flt-end"><span class="caption flt-n"></span><button class="btn-text" data-fcmd="save">Сохранить</button><button class="btn-text" data-fcmd="reset">Сбросить</button></div>`;
    host.before(bar);
  }
  const on = active(f), out = !on ? items : kind === 'grid' ? items.filter((x) => hits(f, norm(text(x)))) : items.filter((t) => pass(f, t));
  const h = barHtml(items, chips), box = $('.flt-chips', bar);
  if (box._h !== h) { box.innerHTML = h; box._h = h; }
  const inp = $('.flt-in', bar);
  if (document.activeElement !== inp && inp.value !== (f ? f.q : '')) inp.value = f ? f.q : '';
  bar.classList.toggle('find', !!f && (f.open || !!f.q));
  bar.classList.toggle('on', on);
  bar.classList.toggle('only', !chips);
  $('.flt-n', bar).textContent = on ? `${out.length} из ${items.length}` : '';
  $('[data-fcmd="save"]', bar).style.display = on && kind === 'list' && out.length ? '' : 'none';
  $('[data-fcmd="reset"]', bar).style.display = on ? '' : 'none';
  return { items: out, on, none: on && !out.length };
}

export const filterNone = () => emptyHtml('search', 'Под фильтр ничего не подходит', 'Убери одно из условий.', `<button class="btn" data-fcmd="reset">${tl('Сбросить')}</button>`);

function redraw() {
  if (!again) return;
  const c = $('#content'), bar = $('.flt', c);
  again();
  // Список стал короче: остаёмся у его начала, а не в пустоте под ним.
  if (bar && c.scrollTop > bar.offsetTop) c.scrollTop = Math.max(0, bar.offsetTop - 8);
  S.vl && S.vl.update(true);
}

// ================= Подборка из набора =================

/** Условия самой страницы: фильтр в «Синтвейве» должен и в подборке остаться синтвейвом. null — правилами не описать. */
function viewRules() {
  const { name, param } = S.view, r = (field, value, op = 'eq') => ({ field, op, value });
  if (name === 'tracks') return [];
  if (name === 'favorites') return [r('favorite', '', 'yes')];
  if (name === 'genre' || name === 'artist' || name === 'folder') return [r(name, param)];
  if (name === 'smartx') { const sl = meta.smartLists.find((x) => x.id === param); return sl && sl.match !== 'any' && !sl.limit ? sl.rules : null; }
  return null;
}

export function filterRules(f) {
  const out = f.on.flatMap((id) => CHIPS[id][2]);
  if (f.genre) out.push({ field: 'genre', op: 'eq', value: f.genre });
  if (f.dec) out.push({ field: 'year', op: 'gt', value: String(f.dec - 1) }, { field: 'year', op: 'lt', value: String(f.dec + 10) });
  for (const w of f.q.split(/\s+/).filter(Boolean)) out.push({ field: 'any', op: 'has', value: w });
  return out.map((r) => ({ ...r }));
}

async function save() {
  const f = now(), base = viewRules();
  if (!active(f)) return;
  if (!base) { newPlaylist(S.viewList.filter((t) => !t.missing).map((t) => t.path)); return; }
  const name = [f.q && `«${f.q}»`, f.genre, f.dec && decName(f.dec), ...f.on.map((id) => tl(CHIPS[id][0]))].filter(Boolean).join(', ');
  const n = await promptModal('Сохранить как подборку', name.slice(0, 60));
  if (!n) return;
  const sort = { title: 'title', artist: 'artist', album: 'artist', added: 'added', plays: 'plays', rating: 'rating', bpm: 'bpm' }[settings.sort] || 'title';
  saveSmart({ name: n, match: 'all', rules: [...base, ...filterRules(f)].filter((r, i, a) => a.findIndex((x) => JSON.stringify(x) === JSON.stringify(r)) === i), sort, limit: 0 });
  toast('Подборка сохранена: она обновляется сама');
}

function menu(kind, el) {
  const f = need(), r = el.getBoundingClientRect(), list = S.vl && S.vl.all ? S.vl.all : S.viewList, n = new Map();
  for (const t of list) { const k = kind === 'genre' ? t.genre : decade(t); if (k) n.set(k, (n.get(k) || 0) + 1); }
  const rows = [...n].sort((a, b) => (kind === 'genre' ? b[1] - a[1] || coll.compare(a[0], b[0]) : b[0] - a[0])).slice(0, 60);
  const cur = kind === 'genre' ? f.genre : f.dec;
  showMenu(`${cur ? `<button class="mi" data-m="off">${I.close}Любые</button><div class="mi-sep"></div>` : ''}<div class="flt-menu">${rows.map(([k, c], i) => `<button class="mi${k === cur ? ' on' : ''}" data-m="${i}"><span class="grow">${kind === 'genre' ? esc(k) : decName(k)}</span><span class="caption">${c}</span></button>`).join('')}</div>`,
    r.left, r.bottom + 6, (cmd) => { f[kind] = cmd === 'off' ? (kind === 'genre' ? '' : 0) : rows[+cmd][0]; redraw(); });
}

function reset() {
  S.view.flt = null;
  const i = $('.flt-in');
  if (i) { i.value = ''; i.blur(); }
  redraw();
}

/** Ctrl+F: поле над списком. false — фильтровать нечего или уже в поле, тогда — общий поиск. */
export function openFilter() {
  if (S.nowOpen || !(LISTS.has(S.view.name) || GRIDS.has(S.view.name)) || !again || !S.vl) return false;
  if (document.activeElement && document.activeElement.classList.contains('flt-in')) return false;
  need().open = true;
  hideMenu();
  again();
  const inp = $('.flt-in');
  if (!inp) return false;
  inp.focus({ preventScroll: true });
  inp.select();
  const c = $('#content'), top = $('.flt', c).offsetTop - 8;
  if (c.scrollTop > top) { c.scrollTop = top; S.vl && S.vl.update(true); }
  return true;
}

export const forgetFilter = () => { again = null; };

export function initFilter() {
  const c = $('#content');
  let timer = 0;
  c.addEventListener('input', (e) => {
    if (!e.target.classList.contains('flt-in')) return;
    clearTimeout(timer);
    timer = setTimeout(() => { need().q = e.target.value.trim(); redraw(); }, S.viewList.length > 4000 ? 140 : 40);
  });
  c.addEventListener('keydown', (e) => {
    if (!e.target.classList.contains('flt-in')) return;
    if (e.key === 'Escape') { e.stopPropagation(); clearTimeout(timer); const f = need(); f.q = ''; f.open = false; e.target.value = ''; e.target.blur(); redraw(); }
    else if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); clearTimeout(timer); need().q = e.target.value.trim(); redraw(); e.target.blur(); S.onFilterDown && S.onFilterDown(); }
  });
  c.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-flt]'), m = e.target.closest('[data-fmenu]'), cmd = e.target.closest('[data-fcmd]');
    if (chip) {
      const f = need(), id = chip.dataset.flt;
      f.on = f.on.includes(id) ? f.on.filter((x) => x !== id) : [...f.on.filter((x) => !(id === 'calm' && x === 'fast') && !(id === 'fast' && x === 'calm') && !(id === 'never' && x === 'long') && !(id === 'long' && x === 'never')), id];
      redraw();
    } else if (m) menu(m.dataset.fmenu, m);
    else if (cmd) {
      if (cmd.dataset.fcmd === 'find') openFilter();
      else if (cmd.dataset.fcmd === 'save') save();
      else reset();
    }
  });
}

/** Для проверок: подходит ли трек под сохранённые правила так же, как под кнопки. */
export const sameAsRules = (f, t) => filterRules(f).every((r) => ruleMatch(t, r)) === pass(f, t);
