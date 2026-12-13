// Окно всплывашки игрового режима (1.24). Получает событие `overlay` от Rust (game.rs).
const T = globalThis.__TAURI__;
const $ = (id) => document.getElementById(id);
const ICON = { volume: '🔊', mute: '🔇', like: '♥', unlike: '♡', pause: '⏸', play: '▶' };
let timer = 0;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** Меню геймпада (1.25): всё рисует главное окно (pad.js), здесь только разметка. */
function drawMenu(p) {
  $('m-now').textContent = p.now || '';
  $('m-now').style.display = p.now ? '' : 'none';
  $('m-tabs').replaceChildren(...(p.tabs || []).map((x, i) => el('span', i === p.tab ? 'on' : '', x)));
  const items = (p.items || []).map((it) => {
    const row = el('div', `m-it${it.on ? ' on' : ''}`);
    const c = el('div', 'm-c', it.cover ? '' : '♪');
    if (it.cover) c.style.backgroundImage = `url("${it.cover}")`;
    const tx = el('div', 'm-t');
    tx.append(el('b', '', it.title || ''), el('i', '', it.sub || ''));
    row.append(c, tx);
    return row;
  });
  $('m-list').replaceChildren(...(items.length ? items : [el('div', '', p.empty || '')]));
  if (!items.length) $('m-list').firstChild.id = 'm-empty';
  $('m-hint').textContent = p.hint || '';
  $('m-pos').textContent = p.pos || '';
}

function show(p) {
  if (!p) return;
  const card = $('card');
  card.style.setProperty('--a', p.accent || '140 120 255');
  card.className = `k-${p.kind}${p.light ? ' light' : ''}${p.kind === 'menu' && card.classList.contains('on') ? ' on' : ''}`;
  if (p.kind === 'menu') {
    drawMenu(p);
    clearTimeout(timer);
    requestAnimationFrame(() => card.classList.add('on'));
    return;
  }
  $('label').textContent = p.label || '';
  $('title').textContent = p.title || '';
  $('sub').textContent = p.sub || '';
  const c = $('cover');
  const icon = p.kind === 'track' ? '' : ICON[p.kind] || '';
  c.style.backgroundImage = p.cover && !icon ? `url("${p.cover}")` : '';
  c.textContent = icon || (p.cover ? '' : '♪');
  $('vol').firstElementChild.style.width = `${Math.round((p.volume || 0) * 100)}%`;
  requestAnimationFrame(() => card.classList.add('on'));
  clearTimeout(timer);
  timer = setTimeout(() => {
    card.classList.remove('on');
    timer = setTimeout(() => T && T.core.invoke('overlay_hide').catch(() => {}), 350);
  }, p.ms || 3000);
}

if (T) {
  T.event.listen('overlay', (e) => show(e.payload));
  T.core.invoke('overlay_last').then(show).catch(() => {});
}
