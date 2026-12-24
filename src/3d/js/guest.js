// Для тех, кто открыл макет впервые или на другом компьютере: короткое знакомство, понятные сообщения, отчёт о скорости.
const $ = s => document.querySelector(s);

// 2: видеокарты нет, рисует процессор; 1: встроенная или мобильная; 0: обычная
export const weak = n => /swiftshader|llvmpipe|basic render|software/i.test(n) ? 2 : /intel(?!.*\barc\b)|\b(u?hd) graphics|iris|mali|adreno|powervr|radeon\(tm\) (graphics|vega)|vega \d+ graphics/i.test(n) || (navigator.deviceMemory || 8) < 4 ? 1 : 0;

export function noGL() {
  $('#boot').classList.add('stop'); $('#boot b').textContent = 'Браузер не даёт доступ к видеокарте';
  const p = document.createElement('p'); p.textContent = 'Включи в настройках браузера аппаратное ускорение и перезапусти его. В Chrome, Edge и Яндекс Браузере это раздел «Система». Если не помогло, обнови драйвер видеокарты или открой ссылку в другом браузере.'; $('#boot span').replaceWith(p);
}
export function lost(cvs) {
  cvs.addEventListener('webglcontextlost', e => { e.preventDefault(); const d = $('#boot'), p = document.createElement('p'), b = document.createElement('button'); document.body.classList.remove('ready'); d.classList.add('stop'); d.querySelector('b').textContent = 'Видеокарта прервала работу сцены'; p.textContent = 'Так бывает, когда не хватает видеопамяти или обновился драйвер. После обновления страницы попробуй качество ниже в меню «Графика».'; b.className = 'main'; b.textContent = 'Обновить страницу'; b.onclick = () => location.reload(); d.querySelector('span')?.remove(); d.querySelectorAll('p,button').forEach(x => x.remove()); d.append(p, b); });
}

export class Report {
  constructor(gpu, gl) { this.gpu = gpu; this.gl = gl; this.s = {}; this.err = []; this.big = []; this.t0 = performance.now(); const add = this.add = m => { if (this.err.length < 6 && !this.err.includes(m)) this.err.push(m); }; addEventListener('error', e => e.message && add(e.message.slice(0, 200))); addEventListener('unhandledrejection', e => add(String(e.reason?.message || e.reason).slice(0, 200))); }
  // кадр длиннее 0,1 с считается остановкой
  frame(m, dt, what) { if (dt > .05) { this.big.push([(performance.now() - this.t0) / 1000, dt * 1000 | 0, m, what]); if (this.big.length > 400) this.big.shift(); } const q = this.s[m] ||= { t: 0, n: 0, f: 0, w: 0, h: new Uint32Array(121) }; q.t += dt; q.n++; q.h[Math.min(120, Math.round(dt * 1000))]++; if (dt > .1) q.f++; if (dt > q.w) q.w = dt; }
  // во что обходится обычный кадр: код сцены, команды видеокарте, сама видеокарта по частям
  cost(m, up, dr, info, gpu) { const q = this.s[m]; if (!q) return; const c = q.c ||= { n: 0, u: 0, d: 0, k: 0, t: 0 }; c.n++; c.u += up; c.d += dr; c.k += info.calls; c.t += info.triangles; q.g = { ...q.g, ...gpu }; }
  // скорость самого браузера: короткий счёт, который не касается видеокарты; обычный браузер тратит до 25 мс
  js() { let best = 1e9; for (let n = 0; n < 3; n++) { const t = performance.now(); let x = 1; for (let i = 0; i < 3e6; i++) x = (x * 1.0000001 + i % 7) % 1000; this.x_ = x; best = Math.min(best, performance.now() - t); } return best; }
  text(names, info) { const f = v => v.toFixed(1).replace('.', ','), js = this.js(), u = navigator.userAgent, br = (navigator.userAgentData?.brands || []).filter(b => !/not.?a.?brand|^chromium$/i.test(b.brand)).map(b => b.brand + ' ' + b.version).join(', ') || (u.match(/(Vivaldi|YaBrowser|OPR|Edg|Firefox|Chrome)\/[\d]+/) || ['неизвестен'])[0], e = this.gl?.getExtension('WEBGL_debug_renderer_info'), api = String(e ? this.gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '').match(/Direct3D ?\d+|D3D\d+|OpenGL(?: ES)?|Vulkan|Metal|SwiftShader/i)?.[0] || 'неизвестно';
    info = [...info, 'Браузер: ' + br + ', графика через ' + api, 'Счёт в браузере: ' + f(js) + ' мс' + (js > 60 ? (/^#glow/.test(location.hash) ? ' (медленнее обычного: процессор занят или работает в экономном режиме)' : ' (очень медленно: похоже, для этого сайта выключено ускорение кода)') : '')];
    const L = ['Отчёт о 3D-мире', 'Видеокарта: ' + (this.gpu || 'неизвестна'), 'Окно: ' + innerWidth + '×' + innerHeight + ', масштаб ' + devicePixelRatio.toFixed(2).replace('.', ','), ...info, ''];
    for (const [m, q] of Object.entries(this.s)) if (q.t > 2) { let k = q.n * .01, i = 120; for (; i > 1 && (k -= q.h[i]) > 0; i--); L.push(`${names[m] || m}: ${Math.round(q.n / q.t)} кадров/с, редкие провалы до ${Math.round(1000 / i)}, остановок ${q.f}${q.f ? ', самая долгая ' + q.w.toFixed(1).replace('.', ',') + ' с' : ''}`); if (q.c) L.push(`   обычный кадр: код ${f(q.c.u / q.c.n)} мс, команды видеокарте ${f(q.c.d / q.c.n)} мс, предметов ${Math.round(q.c.k / q.c.n)}, треугольников ${f(q.c.t / q.c.n / 1e6)} млн` + (q.g && Object.keys(q.g).length ? '; видеокарта: ' + Object.entries(q.g).map(([k, v]) => ({ pre: 'отражения', main: 'сцена', air: 'дым', post: 'обработка' })[k] + ' ' + f(v)).join(', ') + ' мс' : '')); }
    const B = [...this.big].sort((a, b) => b[1] - a[1]).slice(0, 10).sort((a, b) => a[0] - b[0]); if (B.length) L.push('', 'Самые долгие кадры (' + this.big.length + ' длиннее 50 мс):', ...B.map(([t, d, m, w]) => `на ${t.toFixed(0)}-й секунде: ${d} мс, ${names[m] || m}${w ? ', ' + w : ''}`));
    if (this.err.length) L.push('', 'Ошибки:', ...this.err); return L.join('\n');
  }
  async copy(text, btn) {
    const was = btn.dataset.t ||= btn.textContent; let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch { }
    let a = $('#repT'); if (!a) { a = document.createElement('textarea'); a.id = 'repT'; a.readOnly = true; a.setAttribute('aria-label', 'Отчёт'); btn.after(a); } a.value = text; if (!ok) { a.focus(); a.select(); try { ok = document.execCommand('copy'); } catch { } }
    btn.textContent = ok ? 'Скопировано, вставь в чат' : 'Выдели текст ниже и скопируй'; clearTimeout(this.q); this.q = setTimeout(() => btn.textContent = was, 4000);
  }
}
