// Glow для ПК — similar.js (2.2): похожие песни без интернета.
// Ядро слушает по три отрывка каждой песни и запоминает её тембр (audio/taste.rs). Близость звука дополняют
// жанр, темп, тональность, год и исполнитель (metaNear в pure.js); пока звук не разобран, работают только они.

import { I } from './icons.js';
import { EAR } from './ear.js';
import { BK, BKQ } from './bpmkey.js';
import { MAPQ } from './songmap.js';
import { metaNear } from './pure.js';
import { playTracks } from './player.js';
import { S, settings } from './state.js';
import { coverHtml, emptyHtml, listMeta, mountList, viewHead } from './ui.js';
import { $, TAURI, UNKNOWN_ARTIST, esc, invoke, plural, toast } from './util.js';
import { render } from './views.js';

const ok = (t) => t && !t.missing && !t.ym;

/** [{ t, s, why }] — самые похожие, не больше `each` песен одного исполнителя. */
export async function similarTo(t, n = 40, { each = 3, skip = null } = {}) {
  if (!ok(t)) return [];
  const near = TAURI ? await invoke('taste_near', { path: t.path, n: 600 }).catch(() => null) : null;
  const ear = new Map(Array.isArray(near) ? near : []);
  const bk = (x) => BK.get(x.path), out = [];
  for (const x of S.tracks) {
    if (x === t || !ok(x) || (skip && skip.has(x.path))) continue;
    // Та же песня в другом файле — не «похожая».
    if (x.title === t.title && x.artist === t.artist) continue;
    const m = metaNear(t, x, bk(t), bk(x)), e = ear.get(x.path);
    const s = e !== undefined ? e * 0.65 + m.s * 0.35 : ear.size ? m.s * 0.55 : m.s;
    if (s > 0.2) out.push({ t: x, s, why: e > 0.75 ? 'Похоже звучит' : m.why });
  }
  out.sort((a, b) => b.s - a.s);
  const by = new Map(), res = [];
  for (const x of out) {
    const k = x.t.artist || x.t.path, c = by.get(k) || 0;
    if (c >= each) continue;
    by.set(k, c + 1);
    res.push(x);
    if (res.length >= n) break;
  }
  return res;
}

export async function playSimilar(t) {
  const list = await similarTo(t, 40);
  if (!list.length) { toast('Похожих пока не нашлось'); return; }
  playTracks([t, ...list.map((x) => x.t)], 0);
  toast(`Похоже на «${t.title}»`);
}

export function renderSimilar(c, path) {
  const t = S.byPath.get(path);
  if (!t) { c.innerHTML = emptyHtml('smart', 'Песня не найдена', 'Её больше нет в медиатеке.'); return; }
  const art = `<div class="vh-cover">${coverHtml(t.cover, true)}</div>`;
  const draw = (list) => {
    if (S.view.name !== 'similar' || S.view.param !== path) return;
    const flt = S.view.flt, top = c.scrollTop;
    c.innerHTML = `${viewHead({ title: 'Похожие песни', cover: t.cover, metaText: `${esc(t.title)} · ${esc(t.artist || UNKNOWN_ARTIST)} · ${listMeta(list)}` })}<div id="tl"></div>`;
    S.view.flt = flt;
    if (!list.length) $('#tl').innerHTML = emptyHtml('smart', 'Похожих пока не нашлось', 'Чем больше музыки разобрано, тем точнее подбор. Разбор идёт сам в фоне.');
    else mountList($('#tl'), list, { third: 'why' });
    c.scrollTop = top;
  };
  if (cache.path === path && cache.n === S.tracks.length) { draw(cache.list); return; }
  c.innerHTML = `<div class="view-head">${art}<div class="vh-text"><h1 class="display">Похожие песни</h1><div class="vh-meta">${esc(t.title)}</div></div></div>`;
  similarTo(t, 60, { each: 4 }).then((r) => {
    cache = { path, n: S.tracks.length, list: r.map((x) => Object.assign(Object.create(x.t), { _why: x.why })) };
    draw(cache.list);
  });
}
let cache = {};

// ================= Разбор звука в фоне =================

export const TQ = { on: false, done: 0, total: 0, have: 0 };
let timer = 0;

export function scheduleTaste(delay = 45000) {
  clearTimeout(timer);
  // Со «Слухом» портреты точнее и берутся из него: второй раз слушать незачем.
  if (!TAURI || settings.mapAuto === false || TQ.on || EAR.ready) return;
  timer = setTimeout(run, delay);
}

async function run() {
  if (TQ.on || EAR.ready || settings.mapAuto === false) return;
  if (BKQ.running) { scheduleTaste(30000); return; }
  const paths = S.tracks.filter(ok).map((t) => t.path);
  const todo = await invoke('taste_todo', { paths }).catch(() => null);
  if (!Array.isArray(todo)) return;
  TQ.have = paths.length - todo.length;
  if (!todo.length) return;
  TQ.on = true; TQ.done = 0; TQ.total = todo.length;
  for (const p of todo) {
    if (settings.mapAuto === false) break;
    while (document.body.classList.contains('vid-open')) await new Promise((r) => setTimeout(r, 5000));
    if (!S.byPath.has(p)) continue;
    await invoke('taste_get', { path: p }).catch(() => null);
    TQ.done++; TQ.have++;
    // Разбор структуры песен идёт одновременно: не занимаем оба ядра слабого ноутбука.
    await new Promise((r) => setTimeout(r, MAPQ.running ? 500 : 120));
  }
  TQ.on = false;
  cache = {};
  if (S.view.name === 'similar') render($('#content').scrollTop);
}

export const tasteText = () => (TQ.on ? `Слушаю музыку: ${TQ.done} из ${TQ.total}` : TQ.have ? `Разобрано: ${plural(TQ.have, 'песня', 'песни', 'песен')}` : '');
export const similarBtn = (t) => `<button class="btn" data-go="similar" data-key="${esc(t.path)}">${I.smart}Похожие</button>`;
