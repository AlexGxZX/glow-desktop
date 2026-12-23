// Glow для ПК — picdialog.js (1.40.1): окно «Стиль из картинки». Файл, перетащенная картинка или обложка,
// которая играет, → живой пример окна Glow → готовый стиль или тот же стиль в редакторе.

import { openModal, topModal } from './dialogs.js';
import { addImported, deleteCustom } from './editor.js';
import { I } from './icons.js';
import { t as tl } from './i18n.js';
import { CHARS, pictureStyle, readPicture } from './picstyle.js';
import { useStyle } from './settings.js';
import { curTrack, editor, settings } from './state.js';
import { STYLES } from './theme.js';
import { toastUndo } from './undo.js';
import { $, esc, invoke, picSrc, toast } from './util.js';

export const PIC_FILE = /\.(jpe?g|png|webp|gif|bmp)$/i;
const N = 72;
const FONT = { rounded: '"Segoe UI Variable Display", "Segoe UI", sans-serif', helvetica: 'Arial, sans-serif', bahnschrift: 'Bahnschrift, "Segoe UI", sans-serif', georgia: 'Georgia, serif', inter: '"Glow Inter", "Segoe UI", sans-serif', fraunces: '"Glow Fraunces", Georgia, serif' };
let D = null; // { m, src, name, pic, pick, out }

function load(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = cv.height = N;
        const cx = cv.getContext('2d', { willReadFrequently: true });
        cx.fillStyle = '#808080'; cx.fillRect(0, 0, N, N); // прозрачные места — нейтральный серый
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(img, 0, 0, N, N);
        resolve(readPicture(cx.getImageData(0, 0, N, N).data, N, N));
      } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

const nameOf = (path) => String(path).split(/[\\/]/).pop().replace(/\.[^.]+$/, '').trim().slice(0, 40);

/** Открыть окно. path — картинка уже выбрана (её перетащили в Glow). */
export function openPicture(path = null) {
  if (settings.style === '__edit') { toast('Сначала закрой редактор стиля'); return; }
  if (!D || topModal() !== D.back) {
    const m = openModal(`<div class="modal-head"><div class="heading">Стиль из картинки</div><button class="icon-btn" data-close title="Закрыть">${I.close}</button></div><div id="pic"></div>`, { wide: true, onClose: () => { D = null; } });
    m.el.classList.add('pic-modal');
    D = { m, back: m.el.parentElement, src: null, name: '', pic: null, pick: {}, out: null };
    m.el.addEventListener('click', onClick);
  }
  if (path) take(picSrc(path, 512), nameOf(path)); else draw();
}

async function take(src, name) {
  const d = D;
  let pic;
  try { pic = await load(src); } catch { toast('Не получилось прочитать картинку'); if (d === D && !d.pic) draw(); return; }
  if (d !== D) return;
  Object.assign(d, { src, name: name || tl('Из картинки'), pic, pick: {} });
  draw();
}

function preview({ layers: L, blobs, second, accents, main }) {
  const t = L.theme, a = L.accent, r = L.shape.radius, dark = L.accent.btn;
  const btn = dark === 'outline' ? `background:none;border:2px solid ${a.color}` : `background:${dark === 'text' ? t.text : a.color}`;
  const pr = { circle: '50%', square: '0', squircle: '34%', ring: '50%' }[L.look.play] || '50%';
  const line = (w, c, o = 1) => `<i style="width:${w}%;background:${c};opacity:${o}"></i>`;
  const border = L.effects.borders ? `border:1px solid ${t.line};` : '';
  return `<div class="pic-win" style="background:${blobs.join(',')},${t.bg};color:${t.text};border-color:${t.line}">
    <div class="pw-side" style="border-color:${t.line}">${line(70, a.color)}${line(82, t.muted, 0.6)}${line(60, t.muted, 0.6)}${line(74, t.muted, 0.6)}</div>
    <div class="pw-main">
      <div class="pw-title" data-noi18n style="font-family:${esc(FONT[L.type.font] || FONT.rounded)};font-weight:${L.type.weight};text-transform:${L.type.upper ? 'uppercase' : 'none'}">${esc(D.name)}</div>
      <div class="pw-cards">${[a.color, second, accents.filter((c) => c !== main)[1] || t.muted].map((c, i) => `<div style="${border}background:${t.surface};border-radius:${Math.min(16, r)}px"><b style="border-radius:${Math.min(14, L.shape.cover)}px;${i ? `background:${c}` : `background:url(&quot;${esc(D.src)}&quot;) center/cover`}"></b>${line(78, t.text, 0.9)}${line(52, t.muted, 0.8)}</div>`).join('')}</div>
    </div>
    <div class="pw-bar" style="background:${t.strong};border-color:${t.line}"><span style="background:${t.line}"><u style="background:${a.color}"></u></span><em style="border-radius:${pr};${btn}"></em></div>
  </div>`;
}

function draw() {
  const box = $('#pic', D.m.el), t = curTrack();
  if (!D.pic) {
    box.innerHTML = `<div class="pic-empty"><div class="pic-ico">${I.palette}</div>
      <div class="body-strong">Выбери картинку, и Glow оденется в её цвета</div>
      <div class="caption">Фото, постер, обои — что угодно. Можно просто перетащить файл в окно Glow. Картинка остаётся у тебя: в стиль попадают только цвета.</div>
      <div class="actions"><button class="btn primary" data-pic="file">${I.folder}Выбрать файл</button>${t && t.cover ? `<button class="btn" data-pic="cover">${I.disc || I.music}Обложка, которая играет</button>` : ''}</div></div>`;
    return;
  }
  const o = D.out = pictureStyle(D.pic, D.pick);
  const own = pictureStyle(D.pic);
  const chip = (k, v, on, label) => `<button class="chip${on ? ' on' : ''}" data-pick="${k}" data-v="${v}">${label}</button>`;
  box.innerHTML = `${preview(o)}
    <div class="pic-row"><span class="caption">Характер</span><div class="chips">${Object.entries(CHARS).map(([k, c]) => chip('char', k, o.char === k, `${tl(c[0])}${own.char === k ? ' ★' : ''}`)).join('')}</div></div>
    <div class="pic-row"><span class="caption">Тон</span><div class="chips">${chip('light', 0, !o.light, 'Тёмный')}${chip('light', 1, o.light, 'Светлый')}</div></div>
    ${o.accents.length > 1 ? `<div class="pic-row"><span class="caption">Главный цвет</span><div class="swatches">${o.accents.map((c, i) => `<button class="swatch${o.main === c ? ' on' : ''}" data-pick="accent" data-v="${c}" style="background:${c}" title="Цвет ${i + 1}"></button>`).join('')}</div></div>` : ''}
    <div class="modal-foot"><button class="btn" data-pic="file">${I.folder}Другая картинка</button><span class="spacer"></span><button class="btn" data-pic="edit">${I.edit || ''}Доработать в редакторе</button><button class="btn primary" data-pic="use">Готово</button></div>`;
}

async function onClick(e) {
  const p = e.target.closest('[data-pick]'), b = e.target.closest('[data-pic]');
  if (p) {
    const k = p.dataset.pick, v = p.dataset.v;
    D.pick[k] = k === 'light' ? v === '1' : v;
    draw();
    return;
  }
  if (!b) return;
  const act = b.dataset.pic;
  if (act === 'file') {
    const path = await invoke('pick_image').catch(() => null);
    if (path && D) take(picSrc(path, 512), nameOf(path));
  } else if (act === 'cover') {
    const t = curTrack();
    if (t && t.cover) take(picSrc(t.cover, 512), t.album || t.title);
  } else if (D.out) {
    const prev = settings.style, { out, name, m } = D;
    const item = addImported({ name, base: 'aura', layers: out.layers, css: out.css });
    m.close();
    useStyle(item.id);
    if (act === 'edit') editor.open({ targetId: item.id });
    else toastUndo(`Стиль «${item.name}» готов`, () => { useStyle(STYLES[prev] ? prev : 'aura'); deleteCustom(item.id); });
  }
}
