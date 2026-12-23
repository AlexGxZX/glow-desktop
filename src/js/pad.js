// Геймпад (1.25). Кнопки приходят из Rust (pad.rs, XInput) событием `pad` — и когда Glow впереди,
// и когда он в фоне. Glow впереди: стрелки/стик двигают рамку фокуса, A — выбрать, B — назад.
// Где угодно, в том числе в игре: модификатор (View) + кнопка. View + Menu поверх игры — меню
// «Плейлисты / Избранное / Недавние» в окне всплывашки, листается крестовиной.
import { t } from './i18n.js';
import { hideMenu, topModal } from './dialogs.js';
import { selectRow } from './handlers.js';
import { onMedia } from './library.js';
import { closeNow, openNow, playTracks } from './player.js';
import { padAction, spatialPick } from './pure.js';
import { S, curTrack, favs, meta, settings } from './state.js';
import { $, $$, ROW, TAURI, UNKNOWN_ARTIST, invoke, picSrc } from './util.js';
import { goBack } from './views.js';
import { glideBy, glideInto, scroller } from './glide.js';

const FOCUSABLE = 'button, a[href], input, select, textarea, [data-cmd], [data-go], [data-view], [data-toggle], .nav, .row, [tabindex]:not([tabindex="-1"])';

export function padEnable() {
  if (TAURI) invoke('pad_enable', { on: settings.pad !== false, modifier: settings.padMod || 'View' }).catch(() => {});
}

export function initPad() {
  if (!TAURI) return;
  padEnable();
  TAURI.event.listen('pad', (e) => onPad(e.payload));
  // Мышь снова главная — рамку фокуса прячем.
  window.addEventListener('mousemove', () => { if (focused) setFocus(null); }, { passive: true });
}

export function onPad(p) {
  if (settings.pad === false || !p) return;
  const a = padAction(p, { mod: settings.padMod || 'View', menu: !!menu });
  if (!a) return;
  if (a.kind === 'combo') {
    if (a.act === 'menu') { if (p.front) { if (S.nowOpen) closeNow(); else if (curTrack()) openNow(); } else toggleMenu(); return; }
    onMedia(a.act);
    return;
  }
  if (a.kind === 'menu') { menuKey(a.act); return; }
  if (a.kind === 'ui') { onMedia(a.act); return; }
  navKey(a.act);
}

// ---------------- Интерфейс Glow ----------------

let focused = null;

function setFocus(el) {
  if (focused) focused.classList.remove('pad-focus');
  focused = el;
  if (!el) return;
  el.classList.add('pad-focus');
  if (el.matches('input, select, textarea, button, a[href], [tabindex]')) el.focus({ preventScroll: true });
  const box = scroller(el);
  if (box) glideInto(box, el); else el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (el.matches('#content .row')) selectRow(+el.dataset.i);
}

/** Где сейчас искать: открытое меню, верхнее окно или всё окно. */
function scope() {
  const m = $('#menu');
  if (m && !m.classList.contains('hidden')) return m;
  return topModal() || document.body;
}

function visible(el) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
  if (el.disabled || el.closest('.hidden, [hidden], [aria-hidden="true"]')) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.pointerEvents !== 'none' && +st.opacity > 0.05;
}

function candidates() {
  const root = scope();
  const all = $$(FOCUSABLE, root).filter(visible);
  const set = new Set(all);
  // Кнопка внутри строки трека — часть строки: в строке рамка одна.
  return all.filter((el) => {
    const row = el.parentElement && el.parentElement.closest('.row, .card');
    return !(row && set.has(row));
  });
}

const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

function start(list) {
  return list.find((el) => el.closest('#content') && el.matches('.row.sel, .row, .card'))
    || list.find((el) => el.closest('#content'))
    || list.find((el) => el.matches('.nav.active'))
    || list[0] || null;
}

/** Вверх/вниз по списку треков — по номеру: строки рисуются лениво, соседней может не быть в DOM. */
function rowStep(dir) {
  if (!focused || !focused.matches('#content .row') || (dir !== 'Up' && dir !== 'Down')) return false;
  const i = +focused.dataset.i + (dir === 'Down' ? 1 : -1);
  if (i < 0 || i >= S.viewList.length) return false;
  const c = $('#content');
  let el = $(`.row[data-i="${i}"]`, c);
  if (!el || !visible(el)) {
    c.scrollTop += dir === 'Down' ? ROW : -ROW;
    if (S.vl) S.vl.update();
    el = $(`.row[data-i="${i}"]`, c);
  }
  if (!el) return false;
  setFocus(el);
  return true;
}

function stepRange(el, dir) {
  const d = dir === 'Right' ? 1 : -1;
  const step = +el.step || 1;
  el.value = String(Math.min(+el.max || 100, Math.max(+el.min || 0, +el.value + d * step * (el.max - el.min > 50 ? 5 : 1))));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function stepSelect(el) {
  el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function navKey(b) {
  if (focused && (!focused.isConnected || !scope().contains(focused))) setFocus(null);
  switch (b) {
    case 'Up': case 'Down': case 'Left': case 'Right': {
      if (focused && focused.matches('input[type="range"]') && (b === 'Left' || b === 'Right')) { stepRange(focused, b); return; }
      if (rowStep(b)) return;
      const list = candidates();
      if (!focused) { setFocus(start(list)); return; }
      const others = list.filter((el) => el !== focused);
      const i = spatialPick(rectOf(focused), others.map(rectOf), b);
      if (i >= 0) setFocus(others[i]);
      return;
    }
    case 'A': {
      if (!focused) { setFocus(start(candidates())); return; }
      const el = focused;
      if (el.matches('#content .row')) { playTracks(S.viewList, +el.dataset.i); return; }
      if (el.matches('select')) { stepSelect(el); return; }
      if (el.matches('input:not([type="range"]):not([type="checkbox"]), textarea')) { el.focus(); return; }
      el.click();
      return;
    }
    case 'B': {
      const m = $('#menu');
      if (m && !m.classList.contains('hidden')) { hideMenu(); return; }
      const md = topModal();
      if (md) { md._close(); return; }
      if (S.nowOpen) { closeNow(); return; }
      if (document.activeElement && document.activeElement.matches('input, textarea')) { document.activeElement.blur(); return; }
      goBack();
      return;
    }
    case 'Menu': {
      // Как правая кнопка мыши: меню трека, альбома, папки.
      if (!focused) return;
      const r = focused.getBoundingClientRect();
      focused.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + Math.min(r.width / 2, 120), clientY: r.top + r.height / 2 }));
      return;
    }
    case 'RUp': case 'RDown': {
      const md = topModal();
      const box = (md && $$('*', md).find((x) => x.scrollHeight > x.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(x).overflowY))) || (S.nowOpen ? $('#now') : null) || $('#content');
      if (box) glideBy(box, b === 'RDown' ? 90 : -90, { tau: 90 });
      return;
    }
    default: break;
  }
}

// ---------------- Меню поверх игры ----------------

const TABS = ['Плейлисты', 'Избранное', 'Недавние'];
const SHOWN = 7;
let menu = null; // { tab, sel: [..], timer }

const tracksOf = (paths) => paths.map((p) => S.byPath.get(p)).filter(Boolean);

function menuItems(tab) {
  if (tab === 0) {
    const all = S.tracks.length ? [{ title: t('Вся медиатека'), sub: t('Перемешать'), play: () => playTracks(S.tracks, 0, { shuffle: true }) }] : [];
    return all.concat((meta.playlists || []).map((pl) => {
      const list = tracksOf(pl.tracks || []);
      return { title: pl.name, sub: `${list.length} ${t('треков')}`, play: () => list.length && playTracks(list, 0) };
    }));
  }
  const list = tab === 1
    ? tracksOf([...favs].reverse())
    : tracksOf([...new Set((meta.history || []).slice(-400).reverse().map((h) => h.p))].slice(0, 60));
  return list.map((tr, i) => ({ title: tr.title, sub: tr.artist || UNKNOWN_ARTIST, cover: tr.cover ? picSrc(tr.cover, 128) : '', play: () => playTracks(list, i) }));
}

function drawMenu() {
  if (!menu) return;
  const items = menuItems(menu.tab);
  const sel = Math.min(menu.sel[menu.tab], Math.max(0, items.length - 1));
  menu.sel[menu.tab] = sel;
  const from = Math.max(0, Math.min(sel - 3, items.length - SHOWN));
  const tr = curTrack();
  const payload = {
    kind: 'menu',
    tabs: TABS.map((x) => t(x)),
    tab: menu.tab,
    items: items.slice(from, from + SHOWN).map((x, k) => ({ title: x.title, sub: x.sub, cover: x.cover || '', on: from + k === sel })),
    pos: items.length ? `${sel + 1} / ${items.length}` : '',
    empty: t('Здесь пока пусто'),
    now: tr ? `${tr.title} — ${tr.artist || UNKNOWN_ARTIST}` : '',
    hint: t('A — играть · B — закрыть · ◀ ▶ — разделы'),
    accent: getComputedStyle(document.body).getPropertyValue('--accent-rgb').trim() || '140 120 255',
    light: document.body.classList.contains('light'),
    ms: 0,
  };
  invoke('overlay_show', { payload, mode: 'menu', pos: settings.gameOverlayPos || 'tr', menu: true })
    .then((shown) => { if (!shown) closeMenu(); })
    .catch(() => closeMenu());
  idle();
}

function idle() {
  if (!menu) return;
  clearTimeout(menu.timer);
  menu.timer = setTimeout(closeMenu, 20000);
}

function toggleMenu() {
  if (menu) { closeMenu(); return; }
  menu = { tab: (meta.playlists || []).length ? 0 : 1, sel: [0, 0, 0], timer: 0 };
  S.padMenu = true;
  drawMenu();
}

function closeMenu() {
  if (!menu) return;
  clearTimeout(menu.timer);
  menu = null;
  S.padMenu = false;
  invoke('overlay_hide').catch(() => {});
}

function menuKey(b) {
  if (!menu) return;
  const n = menuItems(menu.tab).length;
  switch (b) {
    case 'Up': menu.sel[menu.tab] = n ? (menu.sel[menu.tab] - 1 + n) % n : 0; break;
    case 'Down': menu.sel[menu.tab] = n ? (menu.sel[menu.tab] + 1) % n : 0; break;
    case 'Left': case 'LB': menu.tab = (menu.tab + 2) % 3; break;
    case 'Right': case 'RB': menu.tab = (menu.tab + 1) % 3; break;
    case 'A': {
      const it = menuItems(menu.tab)[menu.sel[menu.tab]];
      closeMenu();
      if (it) it.play();
      return;
    }
    case 'B': closeMenu(); return;
    default: return;
  }
  drawMenu();
}
