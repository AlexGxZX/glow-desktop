// Окно «Эквалайзер и звук» (1.23): параметрический эквалайзер с графиком АЧХ,
// точки полос перетаскиваются мышью, профили наушников AutoEQ вшиты в приложение.

import { I } from './icons.js';
import { EQ_PRESETS } from './audio.js';
import { openModal, promptModal, confirmModal } from './dialogs.js';
import { makeSlider, updateButtons } from './player.js';
import { saveSettings, settings } from './state.js';
import { applyAudio } from './ui.js';
import { $, $$, clamp, esc, toast } from './util.js';
import {
  BAND_TYPES, F_MAX, F_MIN, MAX_BANDS, SHELF_Q, eqResponse, fmtHz, gainsToBands, hpBands, isCut,
  logFreqs, normBand, PRE_MID, preToSlider, profileToHp, searchProfiles, sliderToPre,
} from './peq.js';

const TYPE_NAMES = { peak: 'Пик', low: 'Полка НЧ', high: 'Полка ВЧ', hp: 'Срез НЧ', lp: 'Срез ВЧ' };
const KIND_NAMES = { o: 'Полноразмерные', i: 'Внутриканальные', b: 'Вкладыши' };
const DB = 15; // видимый диапазон графика, ± дБ
const GRID_F = [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
const FREQS = logFreqs(220);

let autoeq = null;
/** База AutoEQ (≈6000 моделей) грузится только при первом открытии выбора наушников. */
export async function loadAutoEq() {
  if (!autoeq) autoeq = (await import('../data/autoeq.js')).default;
  return autoeq;
}

export function openEq() {
  const eq = settings.eq;
  let sel = -1;
  const presetChips = () => Object.entries(EQ_PRESETS).map(([k, p]) => `<button class="chip${eq.preset === k ? ' on' : ''}" data-preset="${k}">${p.name}</button>`).join('')
    + settings.customPresets.map((p, i) => `<button class="chip${eq.preset === 'c' + i ? ' on' : ''}" data-cpreset="${i}" title="Правый клик — удалить">${esc(p.name)}</button>`).join('')
    + `<button class="chip" data-psave>${I.plus}Сохранить</button>`;
  const m = openModal(`<div class="modal-head"><div class="heading">Эквалайзер и звук</div>
      <span class="caption">Включён</span><button class="toggle${eq.enabled ? ' on' : ''}" id="eq-on"></button>
      <button class="icon-btn" data-close>${I.close}</button></div>
    <div class="peq-graph"><canvas id="peq-cv"></canvas></div>
    <div class="caption peq-hint">Тяните точку: влево-вправо — частота, вверх-вниз — усиление, колесо — ширина (Q). Двойной щелчок по графику — новая полоса, правый щелчок по точке — удалить.</div>
    <div class="peq-hp" id="peq-hp"></div>
    <div class="preset-chips" id="eq-presets">${presetChips()}</div>
    <div class="peq-head"><span>№</span><span>Тип</span><span>Частота, Гц</span><span>Усиление, дБ</span><span>Q</span><span></span></div>
    <div class="peq-list" id="peq-list"></div>
    <div class="peq-actions"><button class="btn" id="peq-add">${I.plus}Полоса</button><button class="btn" id="peq-flat">Сбросить полосы</button></div>
    <div class="eq-row"><div>Усиление</div><div class="slider" id="eq-pre"><div class="sl-fill"></div><div class="sl-thumb"></div></div><div class="time" id="eq-pre-v"></div></div>
    <div class="eq-note" id="eq-pre-note"><div>Выше +12 дБ всегда работает лимитер: тихое станет громким, но звук не захрипит. Убавь громкость, перед тем как прибавлять.</div></div>
    <div class="eq-row"><div>Баланс L / R</div><div class="slider" id="eq-bal"><div class="sl-fill"></div><div class="sl-thumb"></div></div><div class="time" id="eq-bal-v"></div></div>
    <div class="eq-row"><div>Лимитер</div><div class="caption">Не даёт звуку хрипеть при сильном басе</div><button class="toggle${eq.limiter ? ' on' : ''}" id="eq-lim"></button></div>
    <div class="eq-row"><div>ReplayGain</div><div class="caption">Выравнивает громкость треков по тегам</div>
      <select class="select" id="eq-rg"><option value="off">Выкл</option><option value="track">По треку</option><option value="album">По альбому</option></select></div>`, { wide: true, onClose: () => ro.disconnect() });
  const el = m.el;
  $('#eq-rg', el).value = settings.replayGain;
  const cv = $('#peq-cv', el);

  // ---------- график ----------
  const geo = () => {
    const w = cv.clientWidth, h = cv.clientHeight;
    const padL = 30, padB = 18, padT = 8;
    const x = (f) => padL + (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * (w - padL - 6);
    const fx = (px) => F_MIN * Math.pow(F_MAX / F_MIN, clamp((px - padL) / (w - padL - 6), 0, 1));
    const y = (db) => padT + ((DB - clamp(db, -DB - 3, DB + 3)) / (2 * DB)) * (h - padT - padB);
    const gy = (py) => DB - ((py - padT) / (h - padT - padB)) * 2 * DB;
    return { w, h, x, fx, y, gy };
  };
  const dotPos = (b, g) => ({ px: g.x(b.f), py: g.y(isCut(b.t) ? 0 : b.g) });

  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const g = geo();
    if (!g.w) return;
    cv.width = g.w * dpr; cv.height = g.h * dpr;
    const cx = cv.getContext('2d');
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = getComputedStyle(document.documentElement);
    const acc = cs.getPropertyValue('--accent').trim() || '#7c5cff';
    const muted = cs.getPropertyValue('--muted').trim() || '#999';
    cx.font = '10px ' + (cs.getPropertyValue('--mono').trim() || 'monospace');
    cx.fillStyle = muted; cx.lineWidth = 1;
    for (const f of GRID_F) {
      const px = g.x(f);
      cx.strokeStyle = 'rgba(127,127,127,.14)';
      cx.beginPath(); cx.moveTo(px, 4); cx.lineTo(px, g.h - 16); cx.stroke();
      cx.fillText(fmtHz(f), px - 8, g.h - 4);
    }
    for (const db of [-12, -6, 0, 6, 12]) {
      const py = g.y(db);
      cx.strokeStyle = db === 0 ? 'rgba(127,127,127,.4)' : 'rgba(127,127,127,.14)';
      cx.beginPath(); cx.moveTo(28, py); cx.lineTo(g.w, py); cx.stroke();
      cx.fillText((db > 0 ? '+' : '') + db, 2, py + 3);
    }
    const on = eq.enabled;
    const hpOn = !!(eq.hp && eq.hp.on !== false);
    const own = eq.bands.filter((b) => b.on !== false);
    // Большое усиление увело бы кривую за край графика: показываем не больше +12 дБ.
    const pre = Math.min(PRE_MID, eq.preamp || 0) + (hpOn ? eq.hp.pre || 0 : 0);
    const line = (resp, add = 0) => { cx.beginPath(); FREQS.forEach((f, i) => { const px = g.x(f), py = g.y(resp[i] + add); i ? cx.lineTo(px, py) : cx.moveTo(px, py); }); };
    cx.globalAlpha = on ? 1 : 0.35;
    // Профиль наушников — пунктиром.
    if (hpOn) {
      line(eqResponse(hpBands(eq.hp), FREQS), eq.hp.pre || 0);
      cx.setLineDash([4, 4]); cx.strokeStyle = muted; cx.lineWidth = 1.5; cx.stroke(); cx.setLineDash([]);
    }
    // Выбранная полоса отдельно.
    if (sel >= 0 && eq.bands[sel]) {
      line(eqResponse([eq.bands[sel]], FREQS));
      cx.strokeStyle = acc + '88'; cx.lineWidth = 1; cx.stroke();
    }
    // Итог: всё вместе с усилением.
    const total = eqResponse([...(hpOn ? hpBands(eq.hp) : []), ...own], FREQS);
    line(total, pre);
    cx.strokeStyle = acc; cx.lineWidth = 2.5; cx.shadowColor = acc; cx.shadowBlur = 14; cx.stroke(); cx.shadowBlur = 0;
    cx.lineTo(g.x(F_MAX), g.y(0)); cx.lineTo(g.x(F_MIN), g.y(0)); cx.closePath();
    const grad = cx.createLinearGradient(0, 0, 0, g.h);
    grad.addColorStop(0, acc + '44'); grad.addColorStop(1, acc + '00');
    cx.fillStyle = grad; cx.fill();
    // Точки своих полос.
    cx.font = '600 10px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    eq.bands.forEach((b, i) => {
      const { px, py } = dotPos(b, g);
      const r = i === sel ? 10 : 8;
      cx.globalAlpha = (on ? 1 : 0.35) * (b.on === false ? 0.4 : 1);
      cx.beginPath(); cx.arc(px, py, r, 0, Math.PI * 2);
      cx.fillStyle = i === sel ? acc : 'rgba(20,20,28,.85)'; cx.fill();
      cx.lineWidth = 2; cx.strokeStyle = i === sel ? '#fff' : acc; cx.stroke();
      cx.fillStyle = '#fff'; cx.fillText(String(i + 1), px, py + 0.5);
    });
    cx.globalAlpha = 1; cx.textAlign = 'start'; cx.textBaseline = 'alphabetic';
  };

  // ---------- список полос ----------
  const typeSel = (t) => `<select class="select" data-k="t">${BAND_TYPES.map((k) => `<option value="${k}"${k === t ? ' selected' : ''}>${TYPE_NAMES[k]}</option>`).join('')}</select>`;
  const renderList = () => {
    $('#peq-list', el).innerHTML = eq.bands.map((b, i) => `<div class="peq-row${i === sel ? ' sel' : ''}${b.on === false ? ' off' : ''}" data-i="${i}">
      <button class="peq-num" data-act="on" title="Включить или выключить полосу">${i + 1}</button>${typeSel(b.t)}
      <input class="field" type="number" data-k="f" min="${F_MIN}" max="${F_MAX}" step="1" value="${b.f}">
      <input class="field" type="number" data-k="g" min="-24" max="24" step="0.1" value="${b.g}"${isCut(b.t) ? ' disabled' : ''}>
      <input class="field" type="number" data-k="q" min="0.1" max="20" step="0.01" value="${b.q}">
      <button class="icon-btn" data-act="del" title="Удалить полосу">${I.close}</button></div>`).join('')
      || '<div class="caption">Полос нет — добавьте кнопкой ниже или двойным щелчком по графику.</div>';
    $('#peq-add', el).disabled = eq.bands.length >= MAX_BANDS;
  };
  const syncRow = (i) => {
    const r = $(`.peq-row[data-i="${i}"]`, el);
    const b = eq.bands[i];
    if (!r || !b) return;
    $('[data-k="f"]', r).value = b.f; $('[data-k="g"]', r).value = b.g; $('[data-k="q"]', r).value = b.q;
  };
  const selectBand = (i) => {
    sel = i;
    $$('.peq-row', el).forEach((r) => r.classList.toggle('sel', +r.dataset.i === i));
    draw();
  };

  // ---------- профиль наушников ----------
  const renderHp = () => {
    const hp = eq.hp;
    $('#peq-hp', el).innerHTML = `<div class="peq-hp-text"><div>Профиль наушников (AutoEQ)</div>
      <div class="caption">${hp ? `${esc(hp.name)}${hp.src ? ' · ' : ''}${hp.src ? `замеры ${esc(hp.src)}` : ''}` : 'Не выбран — звук без поправки под модель наушников'}</div></div>
      ${hp ? `<button class="toggle${hp.on !== false ? ' on' : ''}" id="peq-hp-on" title="Поправка наушников"></button>` : ''}
      <button class="btn" id="peq-hp-pick">${I.search}${hp ? 'Сменить' : 'Выбрать'}</button>
      ${hp ? '<button class="btn" id="peq-hp-del">Убрать</button>' : ''}`;
  };

  const sliders = () => {
    $('#eq-pre', el).style.setProperty('--p', preToSlider(eq.preamp));
    $('#eq-pre-note', el).classList.toggle('on', eq.preamp > PRE_MID);
    $('#eq-pre-v', el).textContent = `${eq.preamp > 0 ? '+' : ''}${eq.preamp.toFixed(1)} дБ`;
    $('#eq-bal', el).style.setProperty('--p', (eq.balance + 1) / 2);
    $('#eq-bal-v', el).textContent = eq.balance === 0 ? 'Центр' : eq.balance < 0 ? `L ${Math.round(-eq.balance * 100)}` : `R ${Math.round(eq.balance * 100)}`;
  };
  const live = () => { applyAudio(); draw(); };
  const commit = () => { applyAudio(); saveSettings(); updateButtons(); draw(); };
  const custom = () => { if (eq.preset !== 'custom') { eq.preset = 'custom'; $('#eq-presets', el).innerHTML = presetChips(); } };
  const setBands = (bands) => { eq.bands = bands.map(normBand); sel = -1; renderList(); };
  const enable = () => { if (!eq.enabled) { eq.enabled = true; $('#eq-on', el).classList.add('on'); } };

  // ---------- мышь на графике ----------
  const hit = (e) => {
    const r = cv.getBoundingClientRect(), g = geo();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = -1, bd = 14;
    eq.bands.forEach((b, i) => { const { px, py } = dotPos(b, g); const d = Math.hypot(px - mx, py - my); if (d < bd) { bd = d; best = i; } });
    return { i: best, mx, my, g };
  };
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const h = hit(e);
    if (h.i < 0) { selectBand(-1); return; }
    selectBand(h.i);
    drag = { i: h.i, id: e.pointerId };
    cv.setPointerCapture(e.pointerId);
    cv.classList.add('drag');
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) { cv.style.cursor = hit(e).i >= 0 ? 'grab' : 'crosshair'; return; }
    const r = cv.getBoundingClientRect(), g = geo();
    const b = eq.bands[drag.i];
    b.f = Math.round(g.fx(e.clientX - r.left));
    if (!isCut(b.t)) b.g = Math.round(clamp(g.gy(e.clientY - r.top), -24, 24) * 10) / 10;
    enable(); custom(); syncRow(drag.i); live();
  });
  const endDrag = () => { if (!drag) return; drag = null; cv.classList.remove('drag'); commit(); };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('dblclick', (e) => {
    const h = hit(e);
    if (h.i >= 0 || eq.bands.length >= MAX_BANDS) return;
    eq.bands.push(normBand({ t: 'peak', f: h.g.fx(h.mx), g: h.g.gy(h.my), q: 1 }));
    enable(); custom(); renderList(); selectBand(eq.bands.length - 1); commit();
  });
  cv.addEventListener('wheel', (e) => {
    const h = hit(e);
    const i = h.i >= 0 ? h.i : sel;
    if (i < 0 || !eq.bands[i]) return;
    e.preventDefault();
    const b = eq.bands[i];
    b.q = Math.round(clamp(b.q * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.1, 20) * 100) / 100;
    custom(); syncRow(i); if (sel !== i) selectBand(i); live();
    clearTimeout(cv._wt); cv._wt = setTimeout(commit, 300);
  }, { passive: false });
  cv.addEventListener('contextmenu', (e) => {
    const h = hit(e);
    if (h.i < 0) return;
    e.preventDefault();
    eq.bands.splice(h.i, 1);
    sel = -1; custom(); renderList(); commit();
  });

  // ---------- поля полос ----------
  const list = $('#peq-list', el);
  list.addEventListener('change', (e) => {
    const r = e.target.closest('.peq-row');
    if (!r) return;
    const i = +r.dataset.i, b = eq.bands[i], k = e.target.dataset.k;
    if (!k) return;
    if (k === 't') {
      b.t = e.target.value;
      if (isCut(b.t)) { b.g = 0; b.q = SHELF_Q; } else if (b.t !== 'peak') b.q = SHELF_Q;
    } else b[k] = +e.target.value;
    eq.bands[i] = normBand(b);
    enable(); custom(); renderList(); selectBand(i); commit();
  });
  list.addEventListener('focusin', (e) => { const r = e.target.closest('.peq-row'); if (r && +r.dataset.i !== sel) selectBand(+r.dataset.i); });
  list.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    const r = e.target.closest('.peq-row');
    if (!r) return;
    const i = +r.dataset.i;
    if (!a) { if (i !== sel) selectBand(i); return; }
    if (a.dataset.act === 'del') { eq.bands.splice(i, 1); sel = -1; }
    else if (a.dataset.act === 'on') { eq.bands[i].on = eq.bands[i].on === false; }
    custom(); renderList(); commit();
  });
  $('#peq-add', el).addEventListener('click', () => {
    if (eq.bands.length >= MAX_BANDS) return;
    // Новая полоса — в самом пустом месте шкалы.
    const used = eq.bands.map((b) => Math.log(b.f));
    let f = 1000, best = -1;
    for (const c of [60, 120, 250, 500, 1000, 2000, 4000, 8000, 12000]) {
      const d = used.length ? Math.min(...used.map((u) => Math.abs(u - Math.log(c)))) : 9;
      if (d > best) { best = d; f = c; }
    }
    eq.bands.push(normBand({ t: 'peak', f, g: 0, q: 1 }));
    renderList(); selectBand(eq.bands.length - 1); commit();
  });
  $('#peq-flat', el).addEventListener('click', () => { setBands(gainsToBands([])); eq.preset = 'flat'; $('#eq-presets', el).innerHTML = presetChips(); commit(); });

  // ---------- профиль наушников ----------
  $('#peq-hp', el).addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'peq-hp-on') { eq.hp.on = eq.hp.on === false; b.classList.toggle('on', eq.hp.on); commit(); }
    else if (b.id === 'peq-hp-del') { eq.hp = null; renderHp(); commit(); }
    else if (b.id === 'peq-hp-pick') {
      const p = await pickHeadphones();
      if (!p) return;
      eq.hp = profileToHp(p);
      enable(); renderHp(); commit();
      toast(`Профиль «${p.n}» включён`);
    }
  });

  // ---------- пресеты ----------
  $('#eq-presets', el).addEventListener('click', async (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (b.dataset.preset) { setBands(gainsToBands(EQ_PRESETS[b.dataset.preset].gains)); eq.preset = b.dataset.preset; }
    else if (b.dataset.cpreset !== undefined) { const p = settings.customPresets[+b.dataset.cpreset]; setBands(p.bands); eq.preset = 'c' + b.dataset.cpreset; }
    else if (b.hasAttribute('data-psave')) {
      const name = await promptModal('Сохранить пресет', '', 'Название');
      if (!name) return;
      settings.customPresets.push({ name, bands: eq.bands.map(normBand) });
      eq.preset = 'c' + (settings.customPresets.length - 1);
    }
    enable();
    $('#eq-presets', el).innerHTML = presetChips(); commit();
  });
  $('#eq-presets', el).addEventListener('contextmenu', async (e) => {
    const b = e.target.closest('[data-cpreset]');
    if (!b) return;
    e.preventDefault();
    const i = +b.dataset.cpreset;
    if (!(await confirmModal('Удалить пресет?', `«${esc(settings.customPresets[i].name)}» будет удалён.`))) return;
    settings.customPresets.splice(i, 1);
    if (eq.preset.startsWith('c')) eq.preset = 'custom';
    $('#eq-presets', el).innerHTML = presetChips(); commit();
  });

  // ---------- общие ----------
  makeSlider($('#eq-pre', el), { onInput: (p) => { eq.preamp = sliderToPre(p); sliders(); live(); }, onCommit: commit });
  makeSlider($('#eq-bal', el), {
    onInput: (p) => { let b = Math.round((p * 2 - 1) * 20) / 20; if (Math.abs(b) < 0.06) b = 0; eq.balance = b; sliders(); applyAudio(); },
    onCommit: commit,
  });
  $('#eq-on', el).addEventListener('click', (e) => { eq.enabled = !eq.enabled; e.currentTarget.classList.toggle('on', eq.enabled); commit(); });
  $('#eq-lim', el).addEventListener('click', (e) => { eq.limiter = !eq.limiter; e.currentTarget.classList.toggle('on', eq.limiter); commit(); });
  $('#eq-rg', el).addEventListener('change', (e) => { settings.replayGain = e.target.value; commit(); });

  const ro = new ResizeObserver(() => draw());
  ro.observe(cv);
  renderHp(); renderList(); sliders();
  requestAnimationFrame(draw);
}

/** Выбор модели наушников из вшитой базы AutoEQ. Возвращает профиль или null. */
function pickHeadphones() {
  return new Promise((resolve) => {
    let done = false, kind = '';
    const m = openModal(`<div class="modal-head"><div class="heading">Профиль наушников</div><button class="icon-btn" data-close>${I.close}</button></div>
      <div class="caption">Поправка АЧХ под модель наушников по замерам AutoEQ — звук становится ровнее, ближе к эталону. Работает без интернета.</div>
      <input class="field" id="ae-q" placeholder="Модель, например: Sennheiser HD 600" spellcheck="false">
      <div class="chips ae-kinds" id="ae-kinds"><button class="chip on" data-k="">Все</button>${Object.entries(KIND_NAMES).map(([k, n]) => `<button class="chip" data-k="${k}">${n}</button>`).join('')}</div>
      <div class="caption" id="ae-count">Загрузка базы…</div>
      <div class="ae-list" id="ae-list"></div>
      <div class="caption ae-credit">Данные: проект AutoEQ (Jaakko Pasanen, лицензия MIT); замеры oratory1990, crinacle, Rtings, Innerfidelity и других.</div>`,
    { wide: true, onClose: () => { if (!done) resolve(null); } });
    const el = m.el;
    let found = [];
    const show = async () => {
      const db = await loadAutoEq();
      found = searchProfiles(db.list, $('#ae-q', el).value, kind, 200);
      const total = searchProfiles(db.list, $('#ae-q', el).value, kind, 1e9).length;
      $('#ae-count', el).textContent = total > found.length ? `Найдено: ${total}, показаны первые ${found.length}` : `Найдено: ${total}`;
      $('#ae-list', el).innerHTML = found.map((p, i) => `<button class="ae-item" data-i="${i}"><span>${esc(p.n)}</span><span class="caption">${KIND_NAMES[p.k] || ''} · ${esc(p.s)}</span></button>`).join('');
    };
    $('#ae-q', el).addEventListener('input', () => { clearTimeout(el._t); el._t = setTimeout(show, 120); });
    $('#ae-kinds', el).addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      kind = b.dataset.k;
      $$('.chip', $('#ae-kinds', el)).forEach((c) => c.classList.toggle('on', c === b));
      show();
    });
    $('#ae-list', el).addEventListener('click', (e) => {
      const b = e.target.closest('.ae-item');
      if (!b) return;
      done = true; m.close(); resolve(found[+b.dataset.i]);
    });
    show().catch(() => { $('#ae-count', el).textContent = 'Не удалось загрузить базу профилей'; });
    setTimeout(() => $('#ae-q', el).focus(), 30);
  });
}
