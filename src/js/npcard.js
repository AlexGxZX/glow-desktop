// Glow для ПК — карточка «Сейчас играет» (1.35): картинка с треком для сторис и чатов.
// Виды — как на телефоне (Android 2.3, StoryCard.kt): «Свечение», «Винил», «Постер».

import { openModal } from './dialogs.js';
import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { S, curTrack, engine, saveSettings, settings } from './state.js';
import { drawPrint, printsOn } from './print.js';
import { signPath } from './pure.js';
import { mapNow, onMap, printOf, wantPrints } from './songmap.js';
import { $, $$, UNKNOWN_ARTIST, fmt, invoke, toast, picSrc } from './util.js';

const LOOKS = { glow: 'Свечение', vinyl: 'Винил', poster: 'Постер' };
const SIZES = { story: ['Сторис 9:16', 1080, 1920], square: ['Квадрат', 1080, 1080], wide: ['Широкая 16:9', 1920, 1080] };

const loadImg = (src) => new Promise((res) => {
  if (!src) { res(null); return; }
  const im = new Image();
  im.crossOrigin = 'anonymous'; // иначе холст нельзя сохранить
  im.onload = () => res(im);
  im.onerror = () => res(null);
  im.src = src;
});

/** Сочный средний цвет обложки: основа свечения. */
export function coverAccent(px) {
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i < px.length; i += 4) {
    const mx = Math.max(px[i], px[i + 1], px[i + 2]), mn = Math.min(px[i], px[i + 1], px[i + 2]);
    const k = 0.02 + ((mx - mn) / 255) ** 2 * (mx / 255);
    r += px[i] * k; g += px[i + 1] * k; b += px[i + 2] * k; w += k;
  }
  if (!w) return [124, 92, 255];
  const c = [r / w, g / w, b / w], top = Math.max(...c, 1);
  // Тёмную обложку подсвечиваем, иначе свечения не видно.
  return c.map((v) => Math.round(top < 170 ? v * (170 / top) : v));
}

/** Разбить текст на строки не шире max; лишнее — в последнюю строку с многоточием. */
export function wrap(measure, text, max, lines) {
  const out = [];
  let cur = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (measure(next) <= max || !cur) cur = next;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  const cut = (s, more) => {
    if (measure(s) <= max && !more) return s;
    let x = s;
    while (x.length > 1 && measure(`${x}…`) > max) x = x.slice(0, -1).trimEnd();
    return `${x}…`;
  };
  return out.slice(0, lines).map((s, i) => cut(s, i === lines - 1 && out.length > lines));
}

const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

/** Нарисовать карточку. d — { title, artist, album, line, p, time, dur, img }. */
function draw(cv, look, size, d) {
  const [, W, H] = SIZES[size];
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const wide = size === 'wide', sq = size === 'square';
  const st = getComputedStyle(document.body);
  const ff = st.getPropertyValue('--font-display') || st.fontFamily;
  let acc = [124, 92, 255];
  if (d.img) {
    const s = document.createElement('canvas'); s.width = s.height = 32;
    const x = s.getContext('2d', { willReadFrequently: true });
    x.drawImage(d.img, 0, 0, 32, 32);
    try { acc = coverAccent(x.getImageData(0, 0, 32, 32).data); } catch { /* чужая картинка без CORS */ }
  }
  const pic = (x, y, s) => {
    if (!d.img) {
      const gr = g.createLinearGradient(x, y, x + s, y + s); gr.addColorStop(0, css(acc)); gr.addColorStop(1, '#15151d');
      g.fillStyle = gr; g.fillRect(x, y, s, s); return;
    }
    const k = Math.min(d.img.width, d.img.height);
    g.drawImage(d.img, (d.img.width - k) / 2, (d.img.height - k) / 2, k, k, x, y, s, s);
  };
  g.fillStyle = '#0b0b10'; g.fillRect(0, 0, W, H);
  // Фон: сильно размытая обложка — уменьшаем и растягиваем, так быстрее фильтра на весь холст.
  if (look !== 'poster' || !d.img) {
    const s = document.createElement('canvas'); s.width = s.height = 90;
    const x = s.getContext('2d');
    x.filter = 'blur(12px) saturate(1.5)';
    if (d.img) x.drawImage(d.img, -20, -20, 130, 130); else { x.fillStyle = css(acc); x.fillRect(0, 0, 90, 90); }
    const m = Math.max(W, H) * 1.1;
    g.imageSmoothingQuality = 'high';
    g.drawImage(s, 8, 8, 74, 74, (W - m) / 2, (H - m) / 2, m, m);
    const sh = g.createLinearGradient(0, 0, 0, H);
    sh.addColorStop(0, 'rgba(8,8,14,.45)'); sh.addColorStop(0.55, 'rgba(8,8,14,.55)'); sh.addColorStop(1, 'rgba(8,8,14,.88)');
    g.fillStyle = sh; g.fillRect(0, 0, W, H);
  }

  const pad = wide ? 110 : 90;
  let cov, cx, cy, tx, tw, ty, align;
  if (wide) { cov = 700; cx = pad; cy = (H - cov) / 2; tx = cx + cov + 90; tw = W - tx - pad; ty = 400; align = 'left'; }
  else if (sq) { cov = 560; cx = (W - cov) / 2; cy = 90; tx = W / 2; tw = W - pad * 2; ty = cy + cov + 100; align = 'center'; }
  else { cov = 860; cx = (W - cov) / 2; cy = 330; tx = W / 2; tw = W - pad * 2; ty = cy + cov + 150; align = 'center'; }

  if (look === 'poster') {
    // Обложка во весь верх, крупный заголовок слева.
    const s = wide ? H : W;
    pic(0, 0, s);
    if (wide) {
      const e = g.createLinearGradient(s - 380, 0, s, 0); e.addColorStop(0, 'rgba(11,11,16,0)'); e.addColorStop(1, 'rgba(11,11,16,1)');
      g.fillStyle = e; g.fillRect(s - 380, 0, W, H);
      tx = s + 30; tw = W - tx - pad; ty = 380;
    } else {
      const from = sq ? H * 0.3 : s * 0.45, to = sq ? H * 0.92 : s;
      const e = g.createLinearGradient(0, from, 0, to); e.addColorStop(0, 'rgba(11,11,16,0)'); e.addColorStop(1, 'rgba(11,11,16,1)');
      g.fillStyle = e; g.fillRect(0, from, W, H - from);
      tx = pad; tw = W - pad * 2; ty = sq ? 740 : s + 90;
    }
    align = 'left';
  } else if (look === 'vinyl') {
    const r = cov / 2 + (sq ? 10 : 30), x = cx + cov / 2, y = cy + cov / 2;
    g.save(); g.shadowColor = css(acc, 0.8); g.shadowBlur = 130;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = '#0d0d11'; g.fill(); g.restore();
    g.lineWidth = 1.5;
    for (let k = r * 0.52; k < r - 8; k += 7) { g.strokeStyle = `rgba(255,255,255,${k % 21 < 7 ? 0.09 : 0.035})`; g.beginPath(); g.arc(x, y, k, 0, 7); g.stroke(); }
    const sheen = g.createConicGradient(0.6, x, y);
    for (const [o, a] of [[0, 0], [0.08, 0.2], [0.16, 0], [0.5, 0], [0.58, 0.16], [0.66, 0], [1, 0]]) sheen.addColorStop(o, `rgba(255,255,255,${a})`);
    g.fillStyle = sheen; g.beginPath(); g.arc(x, y, r - 4, 0, 7); g.fill();
    const l = r * 0.5;
    g.save(); g.beginPath(); g.arc(x, y, l, 0, 7); g.clip(); pic(x - l, y - l, l * 2); g.restore();
    g.fillStyle = '#0b0b10'; g.beginPath(); g.arc(x, y, 15, 0, 7); g.fill();
  } else {
    g.save(); g.shadowColor = css(acc, 0.95); g.shadowBlur = 160; g.shadowOffsetY = 26;
    rr(g, cx, cy, cov, cov, 52); g.fillStyle = css(acc); g.fill(); g.restore();
    g.save(); rr(g, cx, cy, cov, cov, 52); g.clip(); pic(cx, cy, cov); g.restore();
    rr(g, cx, cy, cov, cov, 52); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 2; g.stroke();
  }

  g.textBaseline = 'alphabetic'; g.textAlign = align;
  const text = (s, px, weight, color, lines, lh = 1.18) => {
    g.font = `${weight} ${px}px ${ff}`; g.fillStyle = color;
    for (const l of wrap((v) => g.measureText(v).width, s, tw, lines)) { g.fillText(l, tx, ty); ty += px * lh; }
  };
  const big = look === 'poster' ? (sq ? 76 : 96) : sq ? 58 : 72;
  text(d.title, big, 800, '#fff', sq ? 1 : 2, 1.1);
  ty += 4;
  text(d.artist, sq ? 38 : 44, 500, 'rgba(255,255,255,.78)', 1);
  if (d.line) {
    ty += sq ? 14 : 34;
    text(`«${d.line}»`, sq ? 32 : 42, 500, css(acc.map((v) => Math.round(v + (255 - v) * 0.55))), sq ? 1 : 3, 1.32);
  }
  // Полоса прогресса и подпись Glow — у нижнего края.
  const by = H - (sq ? 84 : wide ? 150 : 230), bx = align === 'center' ? pad : tx;
  if (d.dur) {
    if (d.print) drawPrint(g, d.print, bx, by - 40, tw, 84, d.p, css(acc), 'rgba(255,255,255,.32)');
    else {
      rr(g, bx, by, tw, 8, 4); g.fillStyle = 'rgba(255,255,255,.2)'; g.fill();
      rr(g, bx, by, Math.max(8, tw * d.p), 8, 4); g.fillStyle = css(acc); g.fill();
    }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(bx + tw * d.p, by + 4, 12, 0, 7); g.fill();
    g.font = `500 28px ${ff}`; g.fillStyle = 'rgba(255,255,255,.65)';
    g.textAlign = 'left'; g.fillText(d.time, bx, by + 52);
    g.textAlign = 'right'; g.fillText(d.dur, bx + tw, by + 52);
  }
  // Подпись песни её собственным почерком — как автограф на обложке.
  if (d.sign) {
    const w = wide ? 480 : sq ? 380 : 540, h = w * 0.42, s = signPath(d.sign, w, h);
    const [x, y] = look === 'poster' ? (wide ? [H - w - 70, H - h - 90] : [W - w - 60, sq ? 60 : 90]) : [cx + cov - w * 0.86, cy + cov - h * (look === 'vinyl' ? 0.6 : 0.78)];
    if (s) {
      g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(-0.1); g.translate(-w / 2, -h / 2);
      g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 16; g.shadowOffsetY = 3;
      g.fillStyle = css(acc.map((v) => Math.round(v + (255 - v) * 0.86)));
      g.fill(new Path2D(s)); g.restore();
    }
  }
  g.font = `800 34px ${ff}`; g.fillStyle = css(acc.map((v) => Math.round(v + (255 - v) * 0.35)));
  g.textAlign = 'center'; g.fillText('Glow', bx + tw / 2, by + 54);
}

/** Строка текста, которая звучит сейчас. */
function currentLine(t) {
  const l = S.lyrics;
  if (t !== curTrack() || !l || !l.synced || S.lyIdx < 0) return '';
  const x = l.lines[S.lyIdx];
  return x ? String(x.text || '').trim() : '';
}

/** Окно «Карточка для сторис». */
export async function openCard(t) {
  if (!t) return;
  const cur = t === curTrack();
  const line = currentLine(t);
  const getPrint = () => printOf(t.path) || (cur && mapNow() ? mapNow().print : null);
  const d0 = {
    print: printsOn() ? getPrint() : null, hand: getPrint(),
    title: t.title, artist: t.artist || UNKNOWN_ARTIST, p: cur && engine.duration ? engine.time / engine.duration : 0,
    time: cur ? fmt(engine.time) : '', dur: cur ? fmt(engine.duration) : '',
  };
  const chips = (name, obj, val, label) => `<div class="npc-row"><span class="caption">${label}</span><div class="chips">${Object.entries(obj).map(([k, n]) => `<button class="chip${settings[name] === k ? ' on' : ''}" data-npc="${name}" data-v="${k}">${val(n)}</button>`).join('')}</div></div>`;
  const m = openModal(`<div class="modal-head"><div class="heading">Карточка для сторис</div><button class="icon-btn" data-close title="Закрыть">${I.close}</button></div>
    <div class="npc"><div class="npc-prev"><canvas id="npc"></canvas></div><div class="npc-side">
      ${chips('cardLook', LOOKS, (n) => n, 'Вид')}${chips('cardSize', SIZES, (n) => n[0], 'Размер')}
      ${line ? '<div class="npc-row"><span class="caption">Строка песни</span><button class="toggle" id="npc-line"></button></div>' : ''}
      <div class="npc-row" id="npc-sign-row" title="Автограф, нарисованный звуком этой песни"><span class="caption">Подпись песни</span><button class="toggle" id="npc-sign"></button></div>
      <div class="npc-row npc-btns"><button class="btn primary" id="npc-save">${I.down}Сохранить PNG</button><button class="btn" id="npc-copy">${I.copy}Скопировать</button></div></div></div>`, { wide: true });
  const cv = $('#npc', m.el);
  const img = await loadImg(t.cover ? picSrc(t.cover, 1280) : '');
  const paint = () => {
    if (!LOOKS[settings.cardLook]) settings.cardLook = 'glow';
    if (!SIZES[settings.cardSize]) settings.cardSize = 'story';
    draw(cv, settings.cardLook, settings.cardSize, { ...d0, img, line: settings.cardLyric !== false ? line : '', sign: settings.cardPrint !== false ? d0.hand : null });
    $('#npc-sign-row', m.el).hidden = !d0.hand;
    $('#npc-sign', m.el).classList.toggle('on', settings.cardPrint !== false);
    for (const b of $$('[data-npc]', m.el)) b.classList.toggle('on', settings[b.dataset.npc] === b.dataset.v);
    if (line) $('#npc-line', m.el).classList.toggle('on', settings.cardLyric !== false);
  };
  paint();
  // Почерк ещё не прочитан или трек только разбирается: подпись появится сама.
  if (!d0.hand) {
    let off = () => {};
    const got = () => { if (!m.el.isConnected) { off(); return; } if (d0.hand) return; d0.hand = getPrint(); if (d0.hand) { if (printsOn()) d0.print = d0.hand; paint(); } };
    wantPrints([t.path], got);
    if (cur) off = onMap(got);
  }
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-npc]');
    if (b) settings[b.dataset.npc] = b.dataset.v;
    else if (e.target.closest('#npc-sign')) settings.cardPrint = settings.cardPrint === false;
    else if (e.target.closest('#npc-line')) settings.cardLyric = settings.cardLyric === false;
    else return;
    saveSettings(); paint();
  });
  const blob = () => new Promise((res) => { try { cv.toBlob(res, 'image/png'); } catch { res(null); } });
  $('#npc-save', m.el).onclick = async () => {
    const b = await blob();
    if (!b) { toast('Не удалось сохранить карточку'); return; }
    const name = `${t.artist ? `${t.artist} - ` : ''}${t.title}.png`.replace(/[\\/:*?"<>|]/g, '_');
    const ok = await invoke('save_image', { name, data: [...new Uint8Array(await b.arrayBuffer())] }).catch((e) => { toast(String(e)); return null; });
    if (ok) toast('Карточка сохранена');
  };
  $('#npc-copy', m.el).onclick = async () => {
    const b = await blob();
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast(tl('Карточка скопирована — вставь её в чат')); } catch { toast('Не удалось скопировать'); }
  };
}
