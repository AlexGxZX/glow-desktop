// Glow — виджет для OBS (2.4). Страница живёт внутри OBS и знает только то, что отдаёт Glow на этом же компьютере.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s), B = document.body, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LOOKS = ['card', 'line', 'vinyl', 'bars'];
  // ?look=vinyl — свой вид у этого источника, что бы ни стояло в настройках.
  const own = new URLSearchParams(location.search).get('look');
  const S = { doc: null, got: 0, v: 0, song: null, look: '', say: '', hit: 0, turn: 0, goal: new Float32Array(16), now: new Float32Array(16), rgb: [[150, 130, 255], [90, 160, 255]], es: null, last: 0, quiet: 0, raf: 0 };
  const eq = $('#eq'), g = eq.getContext('2d');

  const place = (now) => { const d = S.doc; if (!d) return 0; const t = d.t + (d.playing ? (now - S.got) / 1000 * (d.rate || 1) : 0); return Math.max(0, d.dur ? Math.min(d.dur, t) : t); };
  function lineAt(lines, t) {
    let hit = '';
    for (const l of lines || []) { if (!(l.t >= 0) || l.t > t + 0.15) break; hit = l.end > 0 && t > l.end + 4 ? '' : l.text || ''; }
    return hit;
  }

  /** Новая картинка проявляется поверх старой. */
  function picture(box, url) {
    const [a, b] = box.children, on = a.classList.contains('on') ? b : a, off = on === a ? b : a;
    on.style.backgroundImage = url ? `url("${url}")` : 'none';
    box.append(on); void on.offsetWidth;
    on.classList.toggle('on', !!url);
    setTimeout(() => off.classList.remove('on'), url ? 820 : 0);
  }
  /** Длинное название медленно проезжает туда и обратно. */
  function fit() {
    for (const c of document.querySelectorAll('.clip')) {
      const s = c.firstElementChild, over = s.offsetWidth - c.clientWidth;
      for (const a of s.getAnimations()) if (a.id === 'ride') a.cancel();
      c.classList.toggle('long', over > 4);
      if (over > 4 && !still) s.animate([{ transform: 'none' }, { transform: 'none', offset: 0.2 }, { transform: `translateX(${-over}px)`, offset: 0.5 }, { transform: `translateX(${-over}px)`, offset: 0.7 }, { transform: 'none' }], { id: 'ride', duration: 9000 + over * 28, iterations: Infinity, easing: 'ease-in-out' });
    }
  }

  function apply(d) {
    const o = d.obs || {}, first = !S.doc;
    S.doc = d; S.got = performance.now() - (d.age || 0);
    document.documentElement.lang = d.lang || 'ru';
    const look = LOOKS.includes(own) ? own : LOOKS.includes(o.look) ? o.look : 'card';
    if (look !== S.look) { B.classList.remove(...LOOKS); B.classList.add(look); S.look = look; setTimeout(fit, 60); }
    B.classList.toggle('lyric', !!o.lyric);
    const c = (d.colors && d.colors.length ? d.colors : [d.accent || S.rgb[0]]).slice(0, 2);
    S.rgb = [c[0], c[1] || c[0]];
    B.style.setProperty('--a', S.rgb[0].join(' ')); B.style.setProperty('--b', S.rgb[1].join(' '));
    const has = !!(d.title || d.artist);
    B.classList.toggle('off', !(has && (d.playing || !o.hide)));
    B.classList.toggle('out', !!(has && d.playing));
    const song = JSON.stringify([d.title, d.artist]), key = `${song}${d.cover}`;
    if (key !== S.art) {
      S.art = key;
      const url = d.cover ? `cover?v=${d.v}` : '';
      const show = () => { picture($('#cover'), url); picture($('#disc'), url); };
      // Пластинка сначала прячется в конверт, потом выезжает уже новая.
      if (look === 'vinyl' && !first && d.playing) { B.classList.remove('out'); setTimeout(show, 700); setTimeout(() => B.classList.toggle('out', !!(S.doc && S.doc.playing)), 1300); }
      else if (url) { const im = new Image(); im.onload = im.onerror = show; im.src = url; } else show();
    }
    if (has && song !== S.song) {
      S.song = song;
      const set = () => { $('#title').textContent = d.title || ''; $('#artist').textContent = d.artist || ''; $('#txt').classList.remove('swap'); fit(); };
      clearTimeout(S.swap);
      if (first) set(); else { $('#txt').classList.add('swap'); S.swap = setTimeout(set, 340); }
    }
    wake();
  }

  // ---------- Спектр ----------

  function listen() {
    if (S.es) return;
    S.es = new EventSource('levels');
    S.es.onmessage = (e) => { try { const [v, hit, bass] = JSON.parse(e.data); for (let i = 0; i < 16; i++) S.goal[i] = (v[i] || 0) / 99; S.beat = Math.max(hit, bass * 0.55) / 99; wake(); } catch { /* битая посылка */ } };
  }

  function bars() {
    const r = Math.min(2, devicePixelRatio || 1), w = Math.round(eq.clientWidth * r), h = Math.round(eq.clientHeight * r);
    if (!w || !h) return;
    if (eq.width !== w || eq.height !== h) { eq.width = w; eq.height = h; }
    g.clearRect(0, 0, w, h);
    const wide = S.look === 'bars', n = wide ? 48 : 7, gap = w / n * (wide ? 0.34 : 0.4), bw = (w - gap * (n - 1)) / n;
    const at = (x) => { const i = Math.min(14.999, Math.max(0, x)), k = Math.floor(i), f = i - k, u = f * f * (3 - 2 * f); return S.now[k] * (1 - u) + S.now[k + 1] * u; };
    const [a, b] = S.rgb, mix = (k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
    for (let i = 0; i < n; i++) {
      // Широкий спектр симметричен: бас в середине, верх по краям.
      const k = wide ? Math.abs(i - (n - 1) / 2) / (n / 2) : i / (n - 1);
      const v = Math.max(0, at(k * 15) * (wide ? 0.94 + 0.06 * Math.cos(i * 2.3) : 1)), bh = Math.max(bw, v * h), x = i * (bw + gap), y = wide ? h - bh : (h - bh) / 2, c = mix(k);
      g.fillStyle = `rgb(${c.join(' ')})`;
      if (wide) { const f = g.createLinearGradient(0, h - bh, 0, h); f.addColorStop(0, `rgb(${c.map((q) => Math.min(255, q + 60)).join(' ')})`); f.addColorStop(1, `rgb(${c.join(' ')} / .55)`); g.fillStyle = f; }
      g.beginPath(); g.roundRect(x, y, bw, bh, bw / 2); g.fill();
    }
  }

  function frame(now) {
    S.raf = 0;
    const d = S.doc, dt = Math.min(0.1, (now - (S.last || now)) / 1000);
    S.last = now;
    if (!d) return;
    let live = 0;
    for (let i = 0; i < 16; i++) { const to = d.playing ? S.goal[i] : 0; S.now[i] += (to - S.now[i]) * (1 - Math.exp(-dt * (to > S.now[i] ? 26 : 9))); live = Math.max(live, S.now[i]); }
    const beat = d.playing && !still ? S.beat || 0 : 0;
    S.hit += (beat - S.hit) * (1 - Math.exp(-dt * (beat > S.hit ? 12 : 3.5)));
    const hit = S.hit.toFixed(2);
    if (hit !== S.shown) { S.shown = hit; B.style.setProperty('--hit', hit); }
    bars();
    // Диск разгоняется и останавливается, как настоящий: 33 оборота в минуту.
    S.speed = (S.speed || 0) + ((d.playing ? 1 : 0) - (S.speed || 0)) * (1 - Math.exp(-dt * 1.8));
    if (S.look === 'vinyl' && !still) { S.turn = (S.turn + dt * 200 * S.speed) % 360; for (const i of $('#disc').children) i.style.transform = `rotate(${S.turn.toFixed(2)}deg)`; }
    const t = place(now);
    $('#bar i').style.transform = `translateX(${(d.dur ? t / d.dur * 100 - 100 : -100).toFixed(2)}%)`;
    const say = d.lines && d.playing ? lineAt(d.lines, t) : '', el = $('#line');
    if (say !== S.say) { S.say = say; el.classList.remove('on'); clearTimeout(S.sayT); S.sayT = setTimeout(() => { el.textContent = say; if (say) el.classList.add('on'); }, el.textContent ? 210 : 10); }
    // На паузе, когда всё опустилось, рисовать нечего.
    if (d.playing || live > 0.004 || S.speed > 0.004) S.raf = requestAnimationFrame(frame);
  }
  function wake() { if (!S.raf) { S.last = 0; S.raf = requestAnimationFrame(frame); } }

  async function follow() {
    for (;;) {
      try {
        const r = await fetch(`now?since=${S.v}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        if (d.v && d.v !== S.v) { S.v = d.v; apply(d); listen(); } else if (!d.v) await new Promise((k) => setTimeout(k, 1000));
      } catch (e) {
        console.warn(e);
        // Glow закрыли: виджет уходит из кадра и ждёт возвращения.
        S.v = 0; B.classList.add('off'); if (S.es) { S.es.close(); S.es = null; }
        await new Promise((k) => setTimeout(k, 2500));
      }
    }
  }
  addEventListener('resize', () => { fit(); wake(); });
  follow();
})();
