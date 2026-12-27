// Glow для ПК — «Каталог» (1.35): стили ПК, плееры, темы телефона и схемы Flow одним списком.
// Список — src/data/catalog.json: едет вместе с Glow и обновляется из репозитория, когда раздел
// открывают. Правила для своих работ — docs/CATALOG.md.
// Чужим данным не верим: каждая запись проходит ту же проверку, что и импорт из файла, CSS выбрасывается.

import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { openModal } from './dialogs.js';
import { addImported, deleteCustom, exportData, getCustom, loadCustom, sanitizeImported, styleToLayers } from './editor.js';
import { CATALOG, newId, normalizeFlow } from './flowgraph.js';
import { argbCss, normalizeTheme, openLabTab, phoneMock, usePlayer } from './lab.js';
import { normalizePlayer } from './playerlook.js';
import { openNow } from './player.js';
import { afterSetting } from './settings.js';
import { packCode, readCode } from './share.js';
import { S, curTrack, saveSettings, settings } from './state.js';
import { STYLES } from './theme.js';
import { applyVisualSettings, emptyHtml, syncScene, viewHead } from './ui.js';
import { $, LANG, esc, invoke, toast } from './util.js';
import { go, render } from './views.js';
import { VKEYS, sanitize } from './vprofiles.js';

const KINDS = { look: 'Сцены', style: 'Стили ПК', player: 'Экраны плеера', theme: 'Темы телефона', flow: 'Схемы Flow' };
const K = { items: null, kind: '', loading: false, fresh: false };

/** Это можно надеть и снять. */
const WEAR = ['look', 'style', 'player'];
const verb = (x) => (WEAR.includes(x.kind) ? 'Примерить' : x.kind === 'flow' ? 'Добавить' : 'Открыть');

/** Сцена: готовый стиль по имени или свой целиком, поверх — фон, частицы, плеер. */
function readLook(d) {
  const own = d.own ? { ...sanitizeImported(d.own), css: '' } : undefined, style = typeof d.style === 'string' && Object.hasOwn(STYLES, d.style) && !STYLES[d.style].user ? d.style : '';
  if (!own && !style) return null;
  const kn = Array.isArray(d.knobs) ? d.knobs.slice(0, 3).map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5)) : undefined;
  return { style, own, values: sanitize(d.values && typeof d.values === 'object' ? d.values : {}), knobs: kn, player: d.player && typeof d.player === 'object' ? normalizePlayer(d.player) : undefined };
}

/** Проверить список: незнакомые и битые записи пропускаются, остальные приводятся к полному виду. */
export function readCatalog(doc) {
  const out = [], seen = new Set();
  for (const x of (doc && Array.isArray(doc.items) ? doc.items : []).slice(0, 500)) {
    try {
      const id = String(x.id || '');
      if (!/^[\w-]{1,60}$/.test(id) || seen.has(id) || !KINDS[x.kind]) continue;
      let data;
      if (x.kind === 'style') data = { ...sanitizeImported(x.data), css: '' };
      else if (x.kind === 'look') { data = readLook(x.data); if (!data) continue; } else if (x.kind === 'player') data = normalizePlayer(x.data);
      else if (x.kind === 'theme') data = normalizeTheme(x.data);
      else { data = normalizeFlow(x.data); if (!data.graphs.length) continue; }
      const en = LANG === 'en' && x.en ? x.en : {};
      out.push({ id, kind: x.kind, name: String(en.name || x.name || id).slice(0, 60), about: String(en.about || x.about || '').slice(0, 200), by: String(x.by || '').slice(0, 40), data });
      seen.add(id);
    } catch { /* битая запись не мешает остальным */ }
  }
  return out;
}

async function load(force) {
  if (K.loading) return;
  K.loading = true;
  try {
    if (!K.items) K.items = readCatalog(await (await fetch('data/catalog.json')).json());
  } catch (e) { console.warn('catalog', e); K.items = K.items || []; }
  draw();
  if ((force || !K.fresh) && !settings.offline) {
    try {
      const list = readCatalog(JSON.parse(await invoke('catalog_fetch')));
      // Встроенные записи остаются: в репозитории может быть список старее, чем в этой версии.
      const ids = new Set(list.map((x) => x.id));
      K.items = [...list, ...K.items.filter((x) => !ids.has(x.id))];
      K.fresh = true;
      if (force) toast('Каталог обновлён');
    } catch (e) { if (force) toast(`${tl('Не удалось обновить каталог')}: ${e}`); }
  }
  K.loading = false;
  draw();
}

const draw = () => { if (S.view.name === 'catalog') render($('#content').scrollTop); };

// ---------- Предпросмотр ----------

function stylePreview({ layers: l }) {
  const acc = l.accent.color, r = Math.round(l.shape.cover / 2.2), rr = Math.min(14, l.shape.radius);
  const glow = l.effects.glow > 0.3 ? `box-shadow:0 8px ${Math.round(34 * l.effects.glow)}px -4px ${acc}` : '';
  return `<div class="cat-st" style="background:${l.theme.bg};color:${l.theme.text}"><div class="cat-st-side" style="background:${l.theme.surface};border-color:${l.theme.line}">${[60, 44, 52, 38].map((w, i) => `<i style="width:${w}%;background:${i ? l.theme.muted : acc}"></i>`).join('')}</div>
    <div class="cat-st-main"><div class="cat-st-cov" style="border-radius:${r}px;background:linear-gradient(135deg,${acc},${l.theme.strong});${glow};${l.effects.borders ? `outline:1px solid ${l.theme.line}` : ''}"></div>
      <b style="${l.type.upper ? 'text-transform:uppercase;' : ''}font-weight:${l.type.weight};${l.type.font === 'georgia' ? 'font-family:Georgia,serif' : l.type.font === 'mono' ? 'font-family:Consolas,monospace' : ''}">Night Drive</b><span style="color:${l.theme.muted}">Neon Coast</span></div>
    <div class="cat-st-bar" style="background:${l.theme.strong};border-color:${l.theme.line};border-radius:${rr}px"><u style="background:${l.theme.line}"><s style="background:${acc}"></s></u><em style="background:${l.accent.btn === 'text' ? l.theme.text : acc}"></em></div></div>`;
}

function flowPreview(d) {
  const g = d.graphs[0], name = (n) => ((CATALOG[n.k] || {})[n.t] || [n.t])[0];
  return `<div class="cat-flow">${g.nodes.slice(0, 5).map((n) => `<div class="cat-node ${esc(n.k)}"><span>${esc(name(n))}</span>${n.a ? `<b data-noi18n>${esc(n.a)}</b>` : ''}</div>`).join('')}</div>`;
}

function preview(x) {
  if (x.kind === 'style') return stylePreview(x.data);
  if (x.kind === 'look') return stylePreview(x.data.own || { layers: styleToLayers(x.data.style, settings) });
  if (x.kind === 'flow') return flowPreview(x.data);
  const th = x.kind === 'theme' ? x.data : normalizeTheme({ player: x.data });
  return `<div class="cat-phone" style="background:${argbCss(th.colors.bg)}">${phoneMock(th)}</div>`;
}

// ---------- Применить ----------

/** Что меняет примерка: всё это «Вернуть» ставит на место. */
const TRY = ['style', 'playerLook', 'labPresets', 'styleKnobs', ...VKEYS];
const T = { was: null, added: '', bar: null };

function dressAll() { applyVisualSettings(); syncScene(); afterSetting('style'); }
function back() {
  if (!T.was) return;
  Object.assign(settings, T.was);
  if (T.added) deleteCustom(T.added);
  T.was = null; T.added = '';
}
function endTry(keep) {
  const { bar } = T;
  if (!keep) { back(); dressAll(); }
  T.was = null; T.added = ''; T.bar = null;
  if (bar) { bar.classList.remove('on'); setTimeout(() => bar.remove(), 260); }
}
/** Примерить: вид меняется сразу, а внизу остаётся выбор — оставить или вернуть как было. */
function tryOn(x) {
  back(); // вторая примерка подряд начинается с того же места, что и первая
  T.was = JSON.parse(JSON.stringify(Object.fromEntries(TRY.map((k) => [k, settings[k] ?? null]))));
  const d = JSON.parse(JSON.stringify(x.data));
  if (x.kind === 'player') {
    usePlayer({ ...d, name: x.name });
    settings.labPresets = [normalizePlayer({ ...d, name: x.name }), ...(settings.labPresets || []).filter((p) => p.name !== x.name)].slice(0, 40);
  } else if (x.kind === 'style') {
    settings.style = T.added = addImported({ ...d, name: x.name }).id;
    settings.playerLook = null;
  } else {
    settings.style = d.own ? T.added = addImported({ ...d.own, name: x.name }).id : d.style;
    settings.playerLook = d.player || null;
    Object.assign(settings, d.values);
    if (d.knobs && !d.own) settings.styleKnobs = { ...settings.styleKnobs, [d.style]: d.knobs };
  }
  dressAll();
  if (!T.bar) {
    T.bar = document.createElement('div');
    T.bar.id = 'try-bar'; T.bar.setAttribute('role', 'status');
    document.body.append(T.bar);
    T.bar.onclick = (e) => { const b = e.target.closest('[data-try]'); if (!b) return; if (b.dataset.try === 'see') openNow(); else endTry(b.dataset.try === 'keep'); };
    void T.bar.offsetWidth; T.bar.classList.add('on');
  }
  T.bar.innerHTML = `<div class="grow"><div class="caption">${tl('Примерка')}</div><div class="body-strong" data-noi18n>${esc(x.name)}</div></div>${curTrack() ? `<button class="btn" data-try="see">${I.expand}${tl('Плеер')}</button>` : ''}<button class="btn" data-try="back">${tl('Вернуть')}</button><button class="btn primary" data-try="keep">${tl('Оставить')}</button>`;
}

function use(x) {
  if (WEAR.includes(x.kind)) { tryOn(x); return; }
  const d = JSON.parse(JSON.stringify(x.data));
  if (x.kind === 'theme') {
    settings.labPhone = { ...d, name: x.name };
    saveSettings();
    openLabTab('phone');
    go('lab');
    toast('Тема открыта в Design Lab. Отправь её на телефон кнопкой внизу', 4000);
  } else {
    settings.flow = normalizeFlow(settings.flow);
    settings.flow.graphs.push(...d.graphs.map((g) => ({ ...g, name: x.name, id: newId('g') })));
    saveSettings();
    go('flow');
    toast(`Схема «${x.name}» добавлена. Отправь её на телефон, чтобы заработала`, 4000);
  }
}

// ---------- Поделиться и вставить код (2.4) ----------

const styleData = (c) => { const d = JSON.parse(exportData(c)); delete d.css; return d; };
/** Сцена — то, как Glow выглядит прямо сейчас: стиль, фон, частицы и свой плеер вместе. */
function lookNow() {
  const own = getCustom(settings.style), values = {};
  for (const k of VKEYS) if (settings[k] !== undefined) values[k] = settings[k];
  return { style: own ? '' : settings.style, own: own ? styleData(own) : undefined, values: sanitize(values), knobs: (settings.styleKnobs || {})[settings.style], player: settings.playerLook || undefined };
}
/** Всё, чем можно поделиться: [ключ, вид, название, данные]. */
function works() {
  const list = [['look', 'look', (STYLES[settings.style] || {}).name || 'Glow', lookNow]];
  for (const c of loadCustom()) list.push([`style:${c.id}`, 'style', c.name, () => styleData(c)]);
  if (settings.playerLook) list.push(['player', 'player', settings.playerLook.name || 'Плеер', () => normalizePlayer(settings.playerLook)]);
  (settings.labPresets || []).forEach((p, i) => list.push([`player:${i}`, 'player', p.name || 'Плеер', () => normalizePlayer(p)]));
  if (settings.labPhone) list.push(['theme', 'theme', settings.labPhone.name || 'Тема', () => normalizeTheme(settings.labPhone)]);
  const f = normalizeFlow(settings.flow);
  f.graphs.forEach((g, i) => list.push([`flow:${i}`, 'flow', g.name || 'Схема', () => ({ ...f, graphs: [g] })]));
  return list;
}

export function shareWork(key = 'look') {
  const list = works(), at = (k) => list.find((x) => x[0] === k) || list[0];
  const groups = Object.entries(KINDS).map(([k, n]) => [n, list.filter((x) => x[1] === k)]).filter((x) => x[1].length);
  const m = openModal(`<div class="modal-head"><div class="heading">Поделиться</div><button class="icon-btn" data-close title="Закрыть">${I.close}</button></div>
    <div class="shr"><div class="cat-prev" id="shr-p"></div><div class="shr-f">
      <label class="caption">Что отправить<select class="select" id="shr-w">${groups.map(([n, xs]) => `<optgroup label="${tl(n)}">${xs.map((x) => `<option value="${esc(x[0])}"${x === at(key) ? ' selected' : ''}>${esc(x[0] === 'look' ? tl('Как сейчас') : x[2])}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <label class="caption">Название<input class="field" id="shr-n" maxlength="60" spellcheck="false"></label>
      <label class="caption">Подпись, если хочешь<input class="field" id="shr-b" maxlength="40" spellcheck="false" value="${esc(settings.shareBy || '')}"></label></div></div>
    <div class="caption" id="shr-s"></div>
    <div class="modal-foot"><button class="btn" id="shr-g">${I.store}Предложить в каталог</button><button class="btn primary" id="shr-c">${I.copy}Скопировать код</button></div>`);
  const q = (s) => $(s, m.el);
  const show = () => {
    const w = at(q('#shr-w').value);
    q('#shr-n').value = w[2];
    try { q('#shr-p').innerHTML = preview(readCatalog({ items: [{ id: 'x', kind: w[1], name: w[2], data: w[3]() }] })[0]); } catch { q('#shr-p').textContent = ''; }
    say('Музыка, пути к файлам и аккаунты в код не попадают.');
  };
  const say = (s) => { q('#shr-s').textContent = tl(s); };
  const copy = async () => {
    const w = at(q('#shr-w').value);
    settings.shareBy = q('#shr-b').value.trim(); saveSettings();
    const code = await packCode({ kind: w[1], name: q('#shr-n').value.trim() || w[2], by: settings.shareBy, data: w[3]() });
    await navigator.clipboard.writeText(code);
    say(code.length > 4000 ? 'Код скопирован. Он длинный из-за картинок: в мессенджер может не влезть, отправь его текстовым файлом.' : 'Код скопирован. Вставь его в любое сообщение: в Glow его откроет кнопка «Вставить код».');
  };
  q('#shr-w').onchange = show;
  q('#shr-c').onclick = () => copy().catch(() => toast('Не удалось скопировать'));
  q('#shr-g').onclick = () => copy().then(suggest, () => toast('Не удалось скопировать'));
  show();
}

function pasteWork() {
  const m = openModal(`<div class="modal-head"><div class="heading">Вставить код</div><button class="icon-btn" data-close title="Закрыть">${I.close}</button></div>
    <textarea class="field shr-code" id="pst-t" placeholder="glow1:…" spellcheck="false"></textarea>
    <div id="pst-r"><div class="caption">Код начинается с glow1. Можно вставить всё сообщение целиком, Glow найдёт его сам.</div></div>`);
  const t = $('#pst-t', m.el), r = $('#pst-r', m.el);
  let n = 0;
  t.focus();
  t.oninput = async () => {
    const id = ++n, bad = (s) => { r.innerHTML = `<div class="caption">${esc(tl(s))}</div>`; };
    let raw;
    try { raw = await readCode(t.value); } catch (e) { if (id === n) bad(e.message); return; }
    if (id !== n) return;
    if (!raw) { bad(t.value.trim() ? 'Здесь нет кода Glow' : 'Код начинается с glow1. Можно вставить всё сообщение целиком, Glow найдёт его сам.'); return; }
    const x = readCatalog({ items: [{ ...raw, id: 'code' }] })[0];
    if (!x) { bad('Эта работа сделана в более новой версии Glow или повреждена'); return; }
    r.innerHTML = `<div class="shr"><div class="cat-prev">${preview(x)}</div><div class="shr-f"><div class="overline">${tl(KINDS[x.kind])}</div><div class="heading" data-noi18n>${esc(x.name)}</div><div class="caption" data-noi18n>${esc([x.by, x.about].filter(Boolean).join(' · '))}</div><button class="btn primary" id="pst-u">${tl(verb(x))}</button></div></div>`;
    $('#pst-u', m.el).onclick = () => { m.close(); use(x); };
  };
}

/** «Предложить свою»: код уже в буфере, человек вставляет его в заявку сам. */
function suggest() {
  const body = 'Название:\nПара слов о работе:\n\nКод (он уже скопирован, вставь его сюда):\n\n';
  invoke('open_url', { url: `https://github.com/AlexGxZX/glow-desktop/issues/new?title=${encodeURIComponent(tl('Каталог: '))}&body=${encodeURIComponent(tl(body))}` }).catch((e) => toast(String(e)));
}

export function renderCatalog(c) {
  if (!K.items || (!K.fresh && !K.loading && !K.tried)) { K.tried = true; load(false); }
  const items = (K.items || []).filter((x) => !K.kind || x.kind === K.kind);
  c.innerHTML = `<div id="cat">${viewHead({ title: 'Каталог', metaText: 'Стили, сцены, плееры, темы телефона и схемы Flow. Делись своими одним кодом', noCover: true, actions: false,
    extra: `<button class="btn" data-cat="refresh">${I.refresh}Обновить</button><button class="btn" data-cat="paste">${I.plus}Вставить код</button><button class="btn primary" data-cat="share">${I.up}Поделиться</button>` })}
    <div class="chips cat-chips"><button class="chip${K.kind ? '' : ' on'}" data-catk="">Все</button>${Object.entries(KINDS).map(([k, n]) => `<button class="chip${K.kind === k ? ' on' : ''}" data-catk="${k}">${n}</button>`).join('')}</div>
    ${items.length ? `<div class="cat-grid">${items.map((x) => `<div class="cat-card"><div class="cat-prev">${preview(x)}</div>
      <div class="cat-body"><div class="overline">${KINDS[x.kind]}</div><div class="body-strong" data-noi18n>${esc(x.name)}</div><div class="caption" data-noi18n>${esc(x.about)}</div>
      <div class="cat-foot"><span class="caption" data-noi18n>${esc(x.by)}</span><button class="btn primary" data-cat="use" data-key="${x.id}">${verb(x)}</button></div></div></div>`).join('')}</div>`
    : K.items ? emptyHtml('store', 'Здесь пока пусто', 'Загляни позже или предложи свою работу.') : ''}</div>`;
  $('#cat').onclick = (e) => {
    const k = e.target.closest('[data-catk]');
    if (k) { K.kind = k.dataset.catk; draw(); return; }
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    if (b.dataset.cat === 'refresh') load(true);
    else if (b.dataset.cat === 'share') shareWork();
    else if (b.dataset.cat === 'paste') pasteWork();
    else { const x = K.items.find((i) => i.id === b.dataset.key); if (x) use(x); }
  };
}
