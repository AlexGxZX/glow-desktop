// Glow для ПК — экран Glow Flow (1.20): редактор схем из узлов «Когда → Если → Сделать».
// Схемы выполняет телефон (Glow для Android 2.0+): ПК отдаёт их по синхронизации (GET /glow/v1/flow)
// или файлом .glowflow. Формат и логика — flowgraph.js.

import { I } from './icons.js';
import { confirmModal } from './dialogs.js';
import { CATALOG, autoLayout, flowForPhone, newId, normalizeFlow, normalizeGraph, problems, simulate } from './flowgraph.js';
import { S, meta, saveSettings, settings } from './state.js';
import { viewHead } from './ui.js';
import { $, esc, invoke, toast } from './util.js';

const KIND = { when: 'Когда', if: 'Если', do: 'Сделать', wait: 'Подождать' };
const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const ANDROID_STYLES = ['AURA', 'DYNAMIC', 'PREMIUM', 'LIGHT', 'SWISS', 'GLASS', 'HOLO', 'MATERIAL_GLASS', 'MATERIAL_YOU', 'MONET_LIGHT', 'IMMERSIVE', 'ORGANIC', 'BRUTALIST', 'CHAMPAGNE', 'GALLERY', 'MOON_CAT'];
const W = 210; // ширина узла
const F = { sel: 0, lit: new Set() };

const flow = () => { settings.flow = normalizeFlow(settings.flow); return settings.flow; };
const graph = () => flow().graphs[F.sel] || null;

// ================= Сохранение и отправка =================

let pubT = 0;
function changed() {
  saveSettings();
  clearTimeout(pubT);
  pubT = setTimeout(publish, 800);
}

/** Схемы ПК лежат для телефона по GET /glow/v1/flow; нет схем — 404. */
function publish(notify = false) {
  const f = flow();
  if (!f.graphs.length) { invoke('sync_unpublish', { kind: 'flow' }).catch(() => {}); return Promise.resolve(); }
  return invoke('sync_publish', { kind: 'flow', doc: flowForPhone(f) })
    .then(() => (notify ? invoke('sync_notify', { kind: 'flow' }) : null))
    .then((ok) => { if (notify) toast(ok ? 'Схемы отправлены на телефон' : 'Схемы готовы: телефон заберёт их при следующей синхронизации', 5000); })
    .catch((e) => { if (notify) toast(notify && /peer|телефон/i.test(String(e)) ? 'Телефон не связан: схемы уйдут при следующей синхронизации' : String(e), 5000); });
}

// ================= Отрисовка =================

function argHtml(n) {
  const c = CATALOG[n.k] && CATALOG[n.k][n.t];
  if (!c || !c[2]) return '';
  if (c[2] === 'days') {
    const m = Number(n.a) || 0;
    return `<div class="fl-days">${DAYS.map((d, i) => `<button class="fl-day${m & (1 << i) ? ' on' : ''}" data-day="${i}">${d}</button>`).join('')}</div>`;
  }
  const list = c[2] === 'playlist' ? (meta.playlists || []).map((p) => p.name) : c[2] === 'smart' ? (meta.smartLists || []).map((p) => p.name) : c[2] === 'style' ? ANDROID_STYLES : null;
  const ph = { playlist: 'Имя плейлиста', smart: 'Имя подборки', style: 'Стиль телефона' }[c[2]] || c[2];
  return `<input class="field fl-arg" data-arg value="${esc(n.a)}" placeholder="${esc(ph)}" spellcheck="false"${list ? ` list="fl-dl-${c[2]}"` : ''}>`;
}

function nodeHtml(g, n) {
  const p = g.pc[n.id] || { x: 40, y: 40 };
  const types = CATALOG[n.k] || {};
  const known = !!types[n.t];
  const ports = n.k === 'if'
    ? '<span class="fl-port out yes" data-port="yes" title="Да">да</span><span class="fl-port out no" data-port="no" title="Нет">нет</span>'
    : '<span class="fl-port out" data-port="" title="Потяни к следующему узлу"></span>';
  return `<div class="fl-node fl-${n.k}${F.lit.has(n.id) ? ' lit' : ''}" data-node="${esc(n.id)}" style="left:${p.x}px;top:${p.y}px;width:${W}px">
    <div class="fl-head" data-drag><span class="fl-kind">${esc(KIND[n.k] || n.k)}</span><span class="spacer"></span>
      ${n.k === 'when' ? `<button class="icon-btn fl-mini" data-try title="Пробный прогон">${I.play}</button>` : ''}
      <button class="icon-btn fl-mini" data-del title="Удалить узел">${I.close}</button></div>
    <div class="fl-body"><select class="select fl-type" data-type>${known ? '' : `<option selected>${esc(n.t)}</option>`}${Object.entries(types).map(([k, v]) => `<option value="${k}"${k === n.t ? ' selected' : ''}>${esc(v[0])}${v[1] > 1 ? ' ·2' : ''}</option>`).join('')}</select>
    ${argHtml(n)}</div>
    ${n.k !== 'when' ? '<span class="fl-port in" title="Сюда"></span>' : ''}${ports}</div>`;
}

const center = (g, id, side, lab) => {
  const p = g.pc[id] || { x: 0, y: 0 };
  const el = document.querySelector(`.fl-node[data-node="${CSS.escape(id)}"]`);
  const h = el ? el.offsetHeight : 90;
  if (side === 'in') return [p.x, p.y + 22];
  const dy = lab === 'yes' ? h - 36 : lab === 'no' ? h - 14 : h / 2;
  return [p.x + W, p.y + dy];
};

function edgesSvg(g) {
  return g.edges.map((e, i) => {
    const [x1, y1] = center(g, e[0], 'out', e[2]);
    const [x2, y2] = center(g, e[1], 'in');
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    const d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    const lit = F.lit.has(e[0]) && F.lit.has(e[1]);
    return `<path class="fl-edge${e[2] ? ` ${e[2]}` : ''}${lit ? ' lit' : ''}" d="${d}" data-edge="${i}"><title>Нажми, чтобы удалить связь</title></path>`;
  }).join('');
}

function drawEdges() {
  const g = graph();
  const svg = $('#fl-svg');
  if (g && svg) svg.innerHTML = `${edgesSvg(g)}<path id="fl-temp" class="fl-edge temp" d=""/>`;
}

function drawCanvas() {
  const g = graph();
  const host = $('#fl-canvas');
  if (!host) return;
  if (!g) { host.innerHTML = '<div class="fl-empty muted">Создай схему слева</div>'; return; }
  autoLayout(g);
  const maxX = Math.max(1400, ...g.nodes.map((n) => (g.pc[n.id] || {}).x + W + 200));
  const maxY = Math.max(700, ...g.nodes.map((n) => (g.pc[n.id] || {}).y + 260));
  host.innerHTML = `<div class="fl-plane" style="width:${maxX}px;height:${maxY}px"><svg id="fl-svg" width="${maxX}" height="${maxY}"></svg>${g.nodes.map((n) => nodeHtml(g, n)).join('')}</div>`;
  drawEdges();
  drawProblems();
}

function drawProblems() {
  const g = graph();
  const box = $('#fl-problems');
  if (!box || !g) return;
  const list = problems(g);
  const sub = $(`.fl-item[data-gi="${F.sel}"] .caption`);
  if (sub) sub.textContent = `${g.nodes.length} ${g.nodes.length === 1 ? 'узел' : g.nodes.length < 5 && g.nodes.length ? 'узла' : 'узлов'}${list.length ? ' · есть замечания' : ''}`;
  box.innerHTML = list.length ? `<div class="caption fl-warn">${list.map((p) => `<div>• ${esc(p)}</div>`).join('')}</div>` : `<div class="caption fl-ok">${I.check}Схема готова. Уровень ${g.min}: нужен Glow для Android 2.0 или новее.</div>`;
}

function listHtml() {
  const f = flow();
  return f.graphs.map((g, i) => `<div class="fl-item${i === F.sel ? ' on' : ''}" data-gi="${i}"><div class="grow"><div class="body-strong" data-noi18n>${esc(g.name)}</div>
    <div class="caption">${g.nodes.length} ${g.nodes.length === 1 ? 'узел' : g.nodes.length < 5 && g.nodes.length ? 'узла' : 'узлов'}${problems(g).length ? ' · есть замечания' : ''}</div></div>
    <button class="toggle${g.on ? ' on' : ''}" data-gon="${i}" title="Включена на телефоне"></button></div>`).join('');
}

export function renderFlow(c) {
  const f = flow();
  if (F.sel >= f.graphs.length) F.sel = Math.max(0, f.graphs.length - 1);
  const g = graph();
  const dl = (id, arr) => `<datalist id="fl-dl-${id}">${arr.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;
  c.innerHTML = `<div id="fl">${viewHead({ title: 'Glow Flow', metaText: 'Схемы для телефона: рисуешь здесь, выполняет телефон', noCover: true, actions: false })}
    ${dl('playlist', (meta.playlists || []).map((p) => p.name))}${dl('smart', (meta.smartLists || []).map((p) => p.name))}${dl('style', ANDROID_STYLES)}
    <div class="fl-wrap"><div class="fl-side">
      <div class="fl-list">${listHtml() || '<div class="caption">Схем пока нет.</div>'}</div>
      <div class="fl-side-btns"><button class="btn primary" data-fl="new">${I.plus}Новая схема</button>
      <button class="btn" data-fl="send">${I.phone}Отправить на телефон</button>
      <button class="btn" data-fl="import">${I.folder}Открыть .glowflow</button>
      ${f.graphs.length ? `<button class="btn" data-fl="export">${I.folder}Сохранить .glowflow</button>` : ''}</div>
      <div class="caption">Телефон забирает схемы при каждой синхронизации и спрашивать не будет. На телефоне их можно только включать, выключать и удалять.</div>
    </div>
    <div class="fl-main">${g ? `<div class="fl-bar"><input class="field fl-name" id="fl-name" value="${esc(g.name)}" spellcheck="false" maxlength="60">
      <button class="btn" data-add="when">${I.plus}Когда</button><button class="btn" data-add="if">${I.plus}Если</button>
      <button class="btn" data-add="do">${I.plus}Сделать</button><button class="btn" data-add="wait">${I.plus}Подождать</button>
      <span class="spacer"></span><button class="btn" data-fl="layout">${I.refresh}Расставить</button><button class="btn danger" data-fl="del">${I.trash}</button></div>` : ''}
      <div class="fl-canvas" id="fl-canvas"></div><div id="fl-problems"></div>
      ${g ? '<div class="caption">Тяни от кружка справа у узла к следующему узлу. Нажми на стрелку — она удалится. У «Если» два выхода: «да» и «нет». ▶ у триггера показывает, по какому пути пойдёт схема, если на все условия ответ «да».</div>' : ''}</div></div></div>`;
  drawCanvas();
  bind($('#fl'));
}

function redraw() {
  const c = $('#content');
  if (c && S.view.name === 'flow') { const s = $('#fl-canvas'); const sx = s ? s.scrollLeft : 0, sy = s ? s.scrollTop : 0; renderFlow(c); const n = $('#fl-canvas'); if (n) { n.scrollLeft = sx; n.scrollTop = sy; } }
}

// ================= Действия =================

function addNode(k) {
  const g = graph();
  if (!g) return;
  const t = Object.keys(CATALOG[k])[0];
  const id = newId();
  // Новый узел — справа от самого правого, чтобы не лёг поверх.
  const last = g.nodes.reduce((m, n) => { const p = g.pc[n.id]; return p && (!m || p.x > m.x) ? p : m; }, null);
  const x = last ? last.x + W + 60 : 40;
  const y = last ? last.y + (k === 'if' ? 0 : 0) : 60;
  g.nodes.push({ id, k, t, a: k === 'wait' ? '10' : '' });
  g.pc[id] = { x, y };
  Object.assign(g, normalizeGraph(g));
  changed();
  redraw();
}

function connect(from, to, lab) {
  const g = graph();
  if (!g || from === to) return;
  const target = g.nodes.find((n) => n.id === to);
  if (!target || target.k === 'when') { toast('В триггер «Когда» стрелку провести нельзя'); return; }
  if (g.edges.some((e) => e[0] === from && e[1] === to && (e[2] || '') === lab)) return;
  g.edges.push(lab ? [from, to, lab] : [from, to]);
  changed();
  drawEdges();
  drawProblems();
}

async function readFlowFile() {
  const path = await invoke('pick_file', { exts: ['glowflow', 'json'], label: 'Схемы Glow Flow' }).catch(() => null);
  if (!path) return;
  try {
    const doc = JSON.parse(await invoke('read_text', { path }));
    if (doc.glow && doc.glow !== 'flow') { toast('Это не файл Glow Flow'); return; }
    if (Number(doc.v) > 2) toast('Файл из более новой версии Glow: часть узлов может быть незнакома', 5000);
    const add = normalizeFlow(doc).graphs.map((g) => ({ ...g, id: newId('g') }));
    if (!add.length) { toast(Array.isArray(doc.rules) && doc.rules.length ? 'В файле только простые правила телефона — их правят на телефоне' : 'В файле нет схем'); return; }
    settings.flow.graphs.push(...add);
    F.sel = settings.flow.graphs.length - 1;
    changed();
    redraw();
    toast(`Добавлено схем: ${add.length}`);
  } catch { toast('Файл не читается'); }
}

function bind(root) {
  root.addEventListener('click', async (e) => {
    const gi = e.target.closest('[data-gon]');
    if (gi) { const g = flow().graphs[+gi.dataset.gon]; g.on = !g.on; gi.classList.toggle('on', g.on); changed(); return; }
    const it = e.target.closest('[data-gi]');
    if (it) { F.sel = +it.dataset.gi; F.lit.clear(); redraw(); return; }
    const ad = e.target.closest('[data-add]');
    if (ad) { addNode(ad.dataset.add); return; }
    const edge = e.target.closest('[data-edge]');
    if (edge) { graph().edges.splice(+edge.dataset.edge, 1); changed(); drawEdges(); drawProblems(); return; }
    const node = e.target.closest('[data-node]');
    if (node) {
      const g = graph();
      const id = node.dataset.node;
      if (e.target.closest('[data-del]')) {
        g.nodes = g.nodes.filter((n) => n.id !== id);
        g.edges = g.edges.filter((x) => x[0] !== id && x[1] !== id);
        delete g.pc[id];
        Object.assign(g, normalizeGraph(g));
        changed(); redraw(); return;
      }
      if (e.target.closest('[data-try]')) { F.lit = new Set(simulate(g, id)); redraw(); return; }
      const day = e.target.closest('[data-day]');
      if (day) { const n = g.nodes.find((x) => x.id === id); n.a = String((Number(n.a) || 0) ^ (1 << +day.dataset.day)); day.classList.toggle('on'); changed(); drawProblems(); }
      return;
    }
    const b = e.target.closest('[data-fl]');
    if (!b) return;
    const f = flow();
    switch (b.dataset.fl) {
      case 'new': {
        const id = newId();
        f.graphs.push(normalizeGraph({ id: newId('g'), name: `Схема ${f.graphs.length + 1}`, nodes: [{ id, k: 'when', t: 'BT_ON', a: '' }], edges: [], pc: { [id]: { x: 40, y: 60 } } }, f.graphs.length));
        F.sel = f.graphs.length - 1; changed(); redraw(); break;
      }
      case 'del': {
        const g = graph();
        if (!g || !(await confirmModal('Удалить схему?', `«${esc(g.name)}» пропадёт и с телефона при следующей синхронизации.`, 'Удалить'))) break;
        f.graphs.splice(F.sel, 1); F.sel = Math.max(0, F.sel - 1); changed(); redraw(); break;
      }
      case 'layout': { const g = graph(); g.pc = {}; autoLayout(g); changed(); redraw(); break; }
      case 'send': publish(true); break;
      case 'import': readFlowFile(); break;
      case 'export':
        invoke('save_file', { name: 'Glow Flow.glowflow', content: JSON.stringify(flowForPhone(f), null, 2), ext: 'glowflow', label: 'Схемы Glow Flow' })
          .then((ok) => { if (ok) toast('Схемы сохранены. На телефоне: Flow → «Импорт»'); }).catch((er) => toast(String(er)));
        break;
      default: break;
    }
  });
  root.addEventListener('change', (e) => {
    const node = e.target.closest('[data-node]');
    const g = graph();
    if (!node || !g) return;
    const n = g.nodes.find((x) => x.id === node.dataset.node);
    if (e.target.matches('[data-type]')) { n.t = e.target.value; n.a = ''; Object.assign(g, normalizeGraph(g)); changed(); redraw(); }
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'fl-name') { graph().name = e.target.value; changed(); const it = $(`.fl-item[data-gi="${F.sel}"] .body-strong`); if (it) it.textContent = e.target.value; return; }
    const node = e.target.closest('[data-node]');
    if (node && e.target.matches('[data-arg]')) { const n = graph().nodes.find((x) => x.id === node.dataset.node); n.a = e.target.value; changed(); drawProblems(); }
  });
  root.addEventListener('keydown', (e) => { if (e.target.matches('input')) e.stopPropagation(); });
  // Перетаскивание узлов и проведение связей.
  const canvas = $('#fl-canvas', root);
  if (!canvas) return;
  canvas.addEventListener('pointerdown', (e) => {
    const g = graph();
    const node = e.target.closest('[data-node]');
    if (!g || !node || e.button !== 0) return;
    const id = node.dataset.node;
    const plane = canvas.querySelector('.fl-plane');
    const pt = (ev) => { const r = plane.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    const port = e.target.closest('.fl-port.out');
    if (port) {
      e.preventDefault();
      const lab = port.dataset.port || '';
      const [x1, y1] = center(g, id, 'out', lab);
      const temp = $('#fl-temp');
      const move = (ev) => { const [x2, y2] = pt(ev); temp.setAttribute('d', `M${x1},${y1} C${x1 + 60},${y1} ${x2 - 60},${y2} ${x2},${y2}`); };
      const up = (ev) => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        temp.setAttribute('d', '');
        const over = document.elementFromPoint(ev.clientX, ev.clientY);
        const to = over && over.closest('[data-node]');
        if (to) connect(id, to.dataset.node, lab);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      return;
    }
    if (!e.target.closest('[data-drag]') || e.target.closest('button')) return;
    e.preventDefault();
    const start = pt(e);
    const p0 = { ...(g.pc[id] || { x: 0, y: 0 }) };
    const move = (ev) => {
      const [x, y] = pt(ev);
      g.pc[id] = { x: Math.max(0, Math.round(p0.x + x - start[0])), y: Math.max(0, Math.round(p0.y + y - start[1])) };
      node.style.left = `${g.pc[id].x}px`; node.style.top = `${g.pc[id].y}px`;
      drawEdges();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); changed(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
}
