// Glow для ПК — «Каталог» (1.35): стили ПК, плееры, темы телефона и схемы Flow одним списком.
// Список — src/data/catalog.json: едет вместе с Glow и обновляется из репозитория, когда раздел
// открывают. Правила для своих работ — docs/CATALOG.md.
// Чужим данным не верим: каждая запись проходит ту же проверку, что и импорт из файла, CSS выбрасывается.

import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { addImported, sanitizeImported } from './editor.js';
import { CATALOG, newId, normalizeFlow } from './flowgraph.js';
import { argbCss, normalizeTheme, openLabTab, phoneMock, usePlayer } from './lab.js';
import { normalizePlayer } from './playerlook.js';
import { useStyle } from './settings.js';
import { S, saveSettings, settings } from './state.js';
import { emptyHtml, viewHead } from './ui.js';
import { $, LANG, esc, invoke, toast } from './util.js';
import { go, render } from './views.js';

const KINDS = { style: 'Стили ПК', player: 'Экраны плеера', theme: 'Темы телефона', flow: 'Схемы Flow' };
const K = { items: null, kind: '', loading: false, fresh: false };

/** Проверить список: незнакомые и битые записи пропускаются, остальные приводятся к полному виду. */
export function readCatalog(doc) {
  const out = [], seen = new Set();
  for (const x of (doc && Array.isArray(doc.items) ? doc.items : []).slice(0, 500)) {
    try {
      const id = String(x.id || '');
      if (!/^[\w-]{1,60}$/.test(id) || seen.has(id) || !KINDS[x.kind]) continue;
      let data;
      if (x.kind === 'style') data = { ...sanitizeImported(x.data), css: '' };
      else if (x.kind === 'player') data = normalizePlayer(x.data);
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
  if (x.kind === 'flow') return flowPreview(x.data);
  const th = x.kind === 'theme' ? x.data : normalizeTheme({ player: x.data });
  return `<div class="cat-phone" style="background:${argbCss(th.colors.bg)}">${phoneMock(th)}</div>`;
}

// ---------- Применить ----------

function use(x) {
  const d = JSON.parse(JSON.stringify(x.data));
  if (x.kind === 'style') {
    const item = addImported({ ...d, name: x.name });
    useStyle(item.id);
    toast(`Стиль «${x.name}» включён. Он лежит в Настройках → Вид → «Мои стили»`, 4000);
  } else if (x.kind === 'player') {
    usePlayer({ ...d, name: x.name });
    settings.labPresets = [normalizePlayer({ ...d, name: x.name }), ...(settings.labPresets || []).filter((p) => p.name !== x.name)].slice(0, 40);
    saveSettings();
    toast('Плеер применён. Открой экран плеера, чтобы посмотреть');
  } else if (x.kind === 'theme') {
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

/** «Предложить свою»: файл работы человек прикладывает к заявке сам. */
function suggest() {
  const body = 'Название:\nЧто это (стиль ПК, плеер, тема телефона, схема Flow):\nПара слов о работе:\n\nПриложи файл .glowtheme, .glowplayer или .glowflow (заархивируй в .zip — GitHub не принимает другие расширения).';
  invoke('open_url', { url: `https://github.com/AlexGxZX/glow-desktop/issues/new?title=${encodeURIComponent(tl('Каталог: '))}&body=${encodeURIComponent(tl(body))}` }).catch((e) => toast(String(e)));
}

export function renderCatalog(c) {
  if (!K.items || (!K.fresh && !K.loading && !K.tried)) { K.tried = true; load(false); }
  const items = (K.items || []).filter((x) => !K.kind || x.kind === K.kind);
  c.innerHTML = `<div id="cat">${viewHead({ title: 'Каталог', metaText: 'Готовые стили, плееры, темы телефона и схемы Flow', noCover: true, actions: false,
    extra: `<button class="btn" data-cat="refresh">${I.refresh}Обновить</button><button class="btn" data-cat="suggest">${I.plus}Предложить свою</button>` })}
    <div class="chips cat-chips"><button class="chip${K.kind ? '' : ' on'}" data-catk="">Все</button>${Object.entries(KINDS).map(([k, n]) => `<button class="chip${K.kind === k ? ' on' : ''}" data-catk="${k}">${n}</button>`).join('')}</div>
    ${items.length ? `<div class="cat-grid">${items.map((x) => `<div class="cat-card"><div class="cat-prev">${preview(x)}</div>
      <div class="cat-body"><div class="overline">${KINDS[x.kind]}</div><div class="body-strong" data-noi18n>${esc(x.name)}</div><div class="caption" data-noi18n>${esc(x.about)}</div>
      <div class="cat-foot"><span class="caption" data-noi18n>${esc(x.by)}</span><button class="btn primary" data-cat="use" data-key="${x.id}">${x.kind === 'flow' ? 'Добавить' : x.kind === 'theme' ? 'Открыть' : 'Применить'}</button></div></div></div>`).join('')}</div>`
    : K.items ? emptyHtml('store', 'Здесь пока пусто', 'Загляни позже или предложи свою работу.') : ''}</div>`;
  $('#cat').onclick = (e) => {
    const k = e.target.closest('[data-catk]');
    if (k) { K.kind = k.dataset.catk; draw(); return; }
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    if (b.dataset.cat === 'refresh') load(true);
    else if (b.dataset.cat === 'suggest') suggest();
    else { const x = K.items.find((i) => i.id === b.dataset.key); if (x) use(x); }
  };
}
