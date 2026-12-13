// Окно всплывашки игрового режима (1.24). Получает событие `overlay` от Rust (game.rs).
const T = globalThis.__TAURI__;
const $ = (id) => document.getElementById(id);
const ICON = { volume: '🔊', mute: '🔇', like: '♥', unlike: '♡', pause: '⏸', play: '▶' };
let timer = 0;

function show(p) {
  if (!p) return;
  const card = $('card');
  card.style.setProperty('--a', p.accent || '140 120 255');
  card.className = `k-${p.kind}${p.light ? ' light' : ''}`;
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
