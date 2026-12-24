// Одно меню на старт и паузу: слева пункты, справа содержание, снизу проигрыватель, под ними живая сцена.
const $ = s => document.querySelector(s), mm = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
// в этих разделах видно, что меняется, поэтому сцена остаётся чёткой
const SEE = new Set(['look', 'gfx']);

export class Menu {
  // go: { walk, resume, free, walking, photo, where, seek, vol, now } — что делать по кнопкам и что показать
  constructor(go) {
    this.go = go; this.el = $('#menu'); this.on = false; this.tab = null; this.cv = null; const nav = [...this.el.querySelectorAll('[data-p]')];
    nav.forEach(b => b.onclick = () => this.open(this.kind, this.tab === b.dataset.p && !this.wide ? null : b.dataset.p));
    $('#mGo').onclick = () => { const k = this.kind; this.close(); k === 'pause' ? go.resume() : go.walk(); }; $('#mFree').onclick = () => { this.close(); go.free(); }; $('#mPh').onclick = () => { this.close(); go.photo(); };
    $('#menuB').onclick = () => this.open(go.walking() ? 'pause' : 'menu'); $('#more').onclick = () => this.open(go.walking() ? 'pause' : 'menu', 'look');
    this.el.querySelectorAll('[data-as]').forEach(b => b.onclick = () => { $(b.dataset.as).click(); setTimeout(() => this.sync(), 60); });
    $('#mBack').onclick = () => this.open(this.kind, null);
    const S = $('#mS'); S.oninput = () => { this.drag = 1; S.style.setProperty('--p', S.value / 10 + '%'); $('#mA').textContent = mm(S.value / 1000 * go.now().dur); }; S.onchange = () => { this.drag = 0; go.seek(S.value / 1000); };
    const Vo = $('#mV'); Vo.oninput = () => { go.vol(Vo.value / 100); Vo.style.setProperty('--p', Vo.value + '%'); };
    $('#scenes').addEventListener('click', e => { if (e.target.closest('[data-m]')) this.close(); });
    addEventListener('resize', () => { if (this.on && this.wide && !this.tab) this.open(this.kind, 'scenes'); });
    addEventListener('keydown', e => { if (!this.on) return; if (e.code === 'Escape') { if (!e.repeat && performance.now() - this.t0 > 250) { if (this.tab && !this.wide) this.open(this.kind, null); else if (this.kind === 'pause') { this.close(); this.go.resume(true); } else $('#mFree').click(); } } else if (e.code === 'KeyP' && !e.repeat && !e.target.matches?.('input,textarea')) $('#mPh').click(); else if (e.target.matches?.('input,textarea') || /^(Tab|Enter|Space|Arrow|Home|End|Page)/.test(e.code)) { this.arrows(e); e.stopPropagation(); return; } else if (e.ctrlKey || e.metaKey || /^F\d/.test(e.code)) return; e.stopImmediatePropagation(); }, true);
  }
  get wide() { return innerWidth >= 760; }
  // стрелки вверх и вниз ходят по пунктам слева, влево и вправо по карточкам
  arrows(e) { const d = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[e.code]; if (!d || e.target.matches?.('input,textarea')) return; const at = document.activeElement, box = at?.closest?.('#scenes') || (/Up|Down/.test(e.code) ? $('#mL') : null); if (!box) return; const L = [...box.querySelectorAll('button')].filter(b => b.offsetParent), i = L.indexOf(at); let n = i + d; if (box.id === 'scenes' && /Up|Down/.test(e.code)) { const c = getComputedStyle(box).gridTemplateColumns.split(' ').length; n = i + d * c; } (L[n] || (i < 0 ? L[0] : null))?.focus(); e.preventDefault(); }
  open(kind = 'menu', tab = null) {
    if (!tab && this.wide) tab = 'scenes'; const was = this.on; if (!was) { this.go.open?.(); this.t0 = performance.now(); } this.kind = kind; this.tab = tab; this.on = true; this.el.hidden = false; $('#queue').hidden = true; const p = kind === 'pause';
    document.body.classList.add('menu'); document.body.classList.toggle('far', !SEE.has(tab)); this.el.classList.toggle('see', SEE.has(tab)); this.el.classList.toggle('sub', !!tab);
    $('#mGo span').textContent = p ? 'Продолжить' : 'Гулять по дому'; $('#mGo kbd').hidden = !p; $('#mFree span').textContent = p ? 'Свободная камера' : kind === 'start' ? 'Остаться у проигрывателя' : 'Вернуться к сцене'; $('#mH').textContent = p ? 'Пауза' : 'Glow'; $('#mWh').textContent = this.go.where();
    this.el.querySelectorAll('[data-p]').forEach(b => b.setAttribute('aria-expanded', b.dataset.p === tab)); this.el.querySelectorAll('[data-s]').forEach(s => s.hidden = s.dataset.s !== tab); $('#mR').scrollTop = 0; this.k = -1; this.tick(performance.now()); this.sync(); if (!was) $('#mGo').focus({ preventScroll: true });
  }
  sync() { if (!this.on) return; const n = this.go.now(); $('#mT').textContent = n.t; $('#mTs').textContent = n.a; const V = $('#mV'); V.value = Math.round(n.vol * 100); V.style.setProperty('--p', V.value + '%'); if (this.cv !== n.c) { this.cv = n.c; $('#mC').getContext('2d').drawImage(n.c, 0, 0, 112, 112); }
    this.el.querySelectorAll('[data-as]').forEach(b => { const s = $(b.dataset.as); if (b.dataset.as === '#snd') b.textContent = s.textContent; else if (b.dataset.as === '#play') { b.classList.toggle('on', s.classList.contains('on')); b.setAttribute('aria-label', s.getAttribute('aria-label')); } else if (s.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', s.getAttribute('aria-pressed')); }); }
  // каждый кадр, пока меню открыто: полоса трека; остальное сверяется дважды в секунду
  tick(t) { if (!this.on) return; const n = this.go.now(), k = Math.round(n.pos / n.dur * 1000); if (!this.drag && k !== this.k) { this.k = k; $('#mS').value = k; $('#mS').style.setProperty('--p', k / 10 + '%'); $('#mA').textContent = mm(n.pos); $('#mE').textContent = mm(n.dur); } if (t - (this.t || 0) > 500) { this.t = t; this.sync(); } }
  close() { this.on = false; this.el.hidden = true; this.tab = null; document.body.classList.remove('menu', 'far'); $('#view').focus({ preventScroll: true }); }
}
