// Сквозные тесты интерфейса Glow в настоящем Chromium с подменой Tauri.
// Запуск: npm run test:e2e   (один раз до этого: npm i -D playwright && npx playwright install chromium)
// Скриншоты кладутся в tests/e2e/shots.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../src');
const shots = path.join(here, 'shots');
fs.mkdirSync(shots, { recursive: true });

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  console.error('Нужен Playwright: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

// ---------- тестовые файлы: тон 12 с и обложки ----------
function wav(freq) {
  const sr = 22050, len = sr * 12, buf = Buffer.alloc(44 + len * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + len * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(len * 2, 40);
  for (let i = 0; i < len; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / sr) * 6000), 44 + i * 2);
  return buf;
}
const COLORS = [['#ff5fa2', '#6b5cff'], ['#21d4fd', '#b721ff'], ['#f6d365', '#fda085'], ['#0f9b8e', '#c6ffdd'], ['#ff9a9e', '#2b1055'], ['#434343', '#e0c3fc']];
const media = {};
[220, 330, 440, 550].forEach((f, i) => { media[`t${i}.wav`] = wav(f); });
// Видео 160×90, 6 с (VP8 + Opus): экран видео (1.26).
media['clip.webm'] = fs.readFileSync(path.join(here, 'fixtures', 'clip.webm'));
COLORS.forEach(([a, b], i) => {
  media[`c${i}.svg`] = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="400" height="400" fill="url(#g)"/><circle cx="${120 + i * 30}" cy="150" r="90" fill="#fff" opacity=".25"/></svg>`);
});

// Та же политика безопасности (CSP), что и в собранном приложении: ловит запрещённые скрипты и стили.
const CSP = JSON.parse(fs.readFileSync(path.resolve(here, '../../src-tauri/tauri.conf.json'), 'utf8')).app.security.csp;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webm': 'video/webm', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url.startsWith('/__media/')) {
    const name = url.slice(9), data = media[name];
    if (!data) { res.writeHead(404); return res.end(); }
    const range = req.headers.range && /bytes=(\d+)-(\d*)/.exec(req.headers.range);
    if (range) {
      const s = +range[1], e = range[2] ? +range[2] : data.length - 1;
      res.writeHead(206, { 'Content-Type': TYPES[path.extname(name)], 'Content-Range': `bytes ${s}-${e}/${data.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1 });
      return res.end(data.subarray(s, e + 1));
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)], 'Accept-Ranges': 'bytes', 'Content-Length': data.length });
    return res.end(data);
  }
  const file = path.join(root, url === '/' ? 'index.html' : url);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  const head = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' };
  if (file.endsWith('.html') && CSP) head['Content-Security-Policy'] = CSP;
  res.writeHead(200, head);
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;

// ---------- сценарии ----------
const browser = await chromium.launch({ executablePath: process.env.GLOW_CHROME || undefined, args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [];
let seen = 0;

async function page(init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ru-RU' });
  const pg = await ctx.newPage();
  pg.errors = [];
  pg.on('pageerror', (e) => pg.errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) pg.errors.push(m.text()); });
  pg.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) pg.errors.push('CSP: ' + m.text()); });
  if (init) await pg.addInitScript({ content: init });
  await pg.addInitScript({ path: path.join(here, 'mock.js') });
  await pg.goto(BASE);
  await pg.waitForSelector('.row:visible, #welcome.on', { timeout: 10000 }).catch((e) => { throw new Error(`${e.message} ${pg.errors.join(' | ')}`); });
  return pg;
}
// На сборочной машине нет видеокарты: свет, краску и стекло (1.37) считает процессор, поэтому короткие паузы длиннее.
const SLOW = process.env.CI ? 2.5 : 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms < 700 ? ms * SLOW : ms));
const check = (ok, msg) => { if (!ok) throw new Error(msg); };

async function scenario(name, fn, { init } = {}) {
  // GLOW_ONLY=часть_названия — только эти сценарии (для отладки).
  if (process.env.GLOW_ONLY && !name.includes(process.env.GLOW_ONLY)) return;
  // GLOW_PART=2/4 — вторая четверть сценариев: части можно запускать одновременно.
  const [part, parts] = (process.env.GLOW_PART || '1/1').split('/').map(Number);
  if (seen++ % parts !== part - 1) return;
  // На сборочной машине случайная задержка может сорвать сценарий: даём вторую попытку. Настоящая ошибка упадёт и во второй раз.
  const tries = process.env.CI ? 2 : 1;
  for (let i = 1; i <= tries; i++) {
    const t0 = Date.now();
    let pg;
    try {
      pg = await page(init);
      await fn(pg);
      check(!pg.errors.length, 'ошибки в консоли:\n  ' + pg.errors.join('\n  '));
      results.push({ name, ok: true, ms: Date.now() - t0 });
      console.log(`  ✓ ${name}${i > 1 ? ' (со второй попытки)' : ''}`);
      return;
    } catch (e) {
      const again = i < tries;
      if (!again) results.push({ name, ok: false, err: e.message });
      console.log(`  ${again ? '↻' : '✗'} ${name}\n    ${e.message.split('\n').join('\n    ')}`);
      if (pg) await pg.screenshot({ path: path.join(shots, `FAIL-${name.replace(/[^\wа-яё]+/gi, '_')}.png`) }).catch(() => {});
    } finally {
      if (pg) await pg.context().close();
    }
  }
}

console.log('Glow — сквозные тесты');

// GLOW_LOOKS=1: только снимки всех стилей (медиатека и экран плеера) в tests/e2e/shots/looks.
if (process.env.GLOW_LOOKS) {
  const dir = path.join(shots, 'looks');
  fs.mkdirSync(dir, { recursive: true });
  const only = process.env.GLOW_LOOKS === '1' ? null : process.env.GLOW_LOOKS.split(',');
  const pg0 = await page();
  await pg0.click('#sidebar [data-view="settings"]');
  const all = await pg0.$$eval('[data-style]', (els) => [...new Set(els.map((e) => e.dataset.style))]);
  await pg0.context().close();
  for (const s of all.filter((x) => !only || only.includes(x))) {
    const pg = await page(`sessionStorage.setItem('mockFiles', JSON.stringify({ settings: JSON.stringify({ style: '${s}' }) }));`);
    await pg.click('#sidebar [data-view="albums"]');
    await sleep(500);
    await pg.screenshot({ path: path.join(dir, `${s}-lib.png`) });
    await pg.click('#sidebar [data-view="tracks"]').catch(() => {});
    await pg.dblclick('.row[data-i="2"]');
    await sleep(300);
    await pg.screenshot({ path: path.join(dir, `${s}-tracks.png`) });
    await pg.fill('#search', 'свет');
    await sleep(300);
    await pg.dblclick('.row[data-i="0"]');
    await pg.fill('#search', '');
    await pg.evaluate(() => document.activeElement.blur());
    await pg.keyboard.press('n');
    await sleep(1800);
    await pg.screenshot({ path: path.join(dir, `${s}-now.png`) });
    await pg.keyboard.press('t');
    await sleep(1600);
    await pg.screenshot({ path: path.join(dir, `${s}-kino.png`) });
    await pg.keyboard.press('Escape');
    await pg.keyboard.press('Escape');
    await sleep(500);
    await pg.click('#sidebar [data-view="settings"]').catch(() => {});
    await pg.click('[data-settab="player"]').catch(() => {});
    await sleep(400);
    await pg.screenshot({ path: path.join(dir, `${s}-set.png`) });
    if (pg.errors.length) console.log(s, pg.errors);
    await pg.context().close();
    console.log('  ' + s);
  }
  await browser.close(); server.close(); process.exit(0);
}

const mod = (pg, file, fn, arg) => pg.evaluate(`(async (a) => (${fn})(await import('./js/${file}.js'), a))(${JSON.stringify(arg ?? null)})`);

// Тестовая песня длится 12 секунд. На медленной машине она кончается посреди проверки, и всё сбивает следующая:
// перед долгими шагами возвращаем её в начало.
const rewind = (pg) => pg.evaluate(async () => { (await import('./js/state.js')).engine.seek(0); });

await scenario('медиатека загружается, трек играет', async (pg) => {
  check(await pg.$$eval('.row', (r) => r.length) > 5, 'нет строк в списке треков');
  await pg.dblclick('.row[data-i="0"]');
  await sleep(1200);
  check(await pg.evaluate(() => document.body.classList.contains('playing')), 'не играет');
  await pg.screenshot({ path: path.join(shots, 'tracks.png') });
});

await scenario('все разделы меню открываются', async (pg) => {
  const views = await pg.$$eval('#sidebar [data-view]', (els) => [...new Set(els.map((e) => e.dataset.view))]);
  check(views.length >= 6, `разделов: ${views.length}`);
  for (const v of views) {
    await pg.click(`#sidebar [data-view="${v}"]`);
    await sleep(150);
    check((await pg.innerHTML('#content')).length > 50, `пустой раздел ${v}`);
  }
});

await scenario('все стили применяются без ошибок', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-setpage="style"]');
  await sleep(200);
  const styles = await pg.$$eval('[data-style]', (els) => els.map((e) => e.dataset.style));
  check(styles.length >= 20, `стилей в настройках: ${styles.length}`);
  for (const s of styles) {
    if (s === 'notebook') await pg.click('[data-setpage="exp"]');
    await pg.click(`[data-style="${s}"]`);
    await sleep(60);
  }
  if (!(await pg.isVisible('[data-style="holo"]'))) await pg.click('[data-setpage="style"]');
  await pg.click('[data-style="holo"]');
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'holo-settings.png') });
});

await scenario('повтор одного трека не сбрасывается при смене трека', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await sleep(300);
  await pg.click('#c-repeat'); // всё
  await pg.click('#c-repeat'); // один
  const icon = await pg.innerHTML('#c-repeat');
  await pg.dblclick('.row[data-i="3"]');
  await sleep(400);
  const title = await pg.textContent('#pb-title');
  check((await pg.innerHTML('#c-repeat')) === icon, 'значок повтора сменился');
  // Перематываем к концу: после окончания должен заиграть тот же трек.
  await pg.keyboard.press('Escape');
  const bar = await pg.$('#progress');
  check(bar, 'не найдена полоса прогресса');
  const box = await bar.boundingBox();
  await pg.mouse.click(box.x + box.width * 0.93, box.y + box.height / 2);
  await sleep(2500);
  check((await pg.textContent('#pb-title')) === title, 'после конца трека заиграл другой — повтор сбросился');
  check(await pg.evaluate(() => document.body.classList.contains('playing')), 'трек не повторился');
});

await scenario('умная подборка создаётся и попадает в меню', async (pg) => {
  await pg.click('#sidebar [data-navcmd="smart-new"]');
  await sleep(200);
  await pg.fill('#sm-name', 'Тестовая подборка');
  await pg.selectOption('.sm-rule[data-ri="0"] [data-rf]', 'year');
  await pg.selectOption('.sm-rule[data-ri="0"] [data-ro]', 'gt');
  await pg.fill('.sm-rule[data-ri="0"] [data-rv]', '2021');
  await sleep(150);
  const cnt = await pg.textContent('#sm-count');
  check(/18 треков/.test(cnt), `ожидалось 18 треков (2022–2023), а: ${cnt}`);
  await pg.click('#sm-save');
  await sleep(300);
  check((await pg.textContent('#sidebar')).includes('Тестовая подборка'), 'подборки нет в меню');
  check(/18 треков/.test(await pg.textContent('#content')), 'в подборке не 18 треков');
});

await scenario('обмен .glowsync: экспорт и импорт', async (pg) => {
  await pg.click('.row[data-i="2"]', { button: 'right' });
  await sleep(150);
  const fav = await pg.$$eval('#menu .mi', (els) => els.find((e) => /избранн/i.test(e.textContent))?.dataset.m);
  if (fav) await pg.click(`#menu .mi[data-m="${fav}"]`);
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="system"]');
  await pg.click('[data-setpage="phone"]');
  await pg.click('[data-cmd="sync-export"]');
  await sleep(300);
  const doc = JSON.parse(await pg.evaluate(() => sessionStorage.getItem('savedSync')));
  check(doc.format === 'glowsync' && doc.favorites.length === 1, 'в экспорте нет избранного');
  await pg.click('[data-cmd="sync-import"]');
  await sleep(300);
  check(/Совпало треков: 1/.test(await pg.textContent('#toast')), 'импорт не сопоставил трек');
});

await scenario('папки списком: названия вместо путей, по алфавиту (1.38)', async (pg) => {
  // Две папки с одним названием и папка из другого места: путь не должен влиять на порядок.
  await pg.evaluate(async () => {
    const { S, setLibrary } = await import('./js/state.js');
    const at = ['C:\\Music\\Ямал', 'C:\\Music\\Б\\CD1', 'C:\\Music\\А\\CD1', 'D:\\Архив\\Абба'];
    setLibrary(S.tracks.map((t, i) => ({ ...t, folder: at[i % 4] })));
    (await import('./js/state.js')).settings.folderView = 'list';
  });
  await pg.click('#sidebar [data-view="folders"]');
  const rows = await pg.$$eval('.lrow[data-go="folder"]', (r) => r.map((e) => [e.querySelector('.grow').textContent, e.title]));
  check(rows.map((r) => r[0]).join('|') === 'Абба|Ямал|CD1 А|CD1 Б', `список папок: ${JSON.stringify(rows)}`);
  check(rows[0][1] === 'D:\\Архив\\Абба', 'путь не виден при наведении');
  await pg.screenshot({ path: path.join(shots, 'folders-list.png') });
  await pg.click('[data-cmd="folder-view"][data-key="grid"]');
  check((await pg.$$eval('.card[data-go="folder"] .card-title', (r) => r.map((e) => e.textContent))).join('|') === 'Абба|Ямал|CD1|CD1', 'плитка не по алфавиту');
});

await scenario('новый файл в папке подхватывается сам', async (pg) => {
  const before = await pg.evaluate(() => window.__glowCalls.filter((c) => c === 'scan_library').length);
  await pg.evaluate(() => window.__glowEmit('library-changed', ['C:\\Music\\new.flac']));
  await sleep(1200);
  const after = await pg.evaluate(() => window.__glowCalls.filter((c) => c === 'scan_library').length);
  check(after === before + 1, 'пересканирование не запустилось');
  check(await pg.evaluate(() => window.__glowCalls.includes('watch_folders')), 'слежение за папками не включено');
});

await scenario('команды из трея и клавиш', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await sleep(500);
  const calls = () => pg.evaluate(() => window.__glowCalls.filter((c) => c === 'set_tray_tip').length);
  const n0 = await calls();
  await pg.evaluate(() => window.__glowEmit('media', 'next'));
  await sleep(400);
  check((await calls()) > n0, '«Следующий» из трея не переключил трек');
  await pg.evaluate(() => window.__glowEmit('media', 'play'));
  await sleep(300);
  check(!(await pg.evaluate(() => document.body.classList.contains('playing'))), 'пауза из трея не сработала');
});

await scenario('редактор стиля: светлый фон включает светлую тему', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-setpage="style"]');
  await pg.click('[data-style="aurora"]');
  await pg.click('[data-cmd="style-new"]');
  await sleep(400);
  await pg.click('#editor [data-sec="color"]');
  await pg.$eval('#editor [data-bg="l"]', (e) => { e.value = '0.95'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(400);
  check(await pg.evaluate(() => document.body.classList.contains('light')), 'светлая тема не включилась');
  await pg.screenshot({ path: path.join(shots, 'editor-light.png') });
});

await scenario('настройки: вкладки и поиск', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  const visible = () => pg.$$eval('.set-group:not([hidden]) > .heading', (els) => els.map((e) => e.textContent.trim()));
  check((await visible()).includes('Режим Glow') && !(await visible()).includes('Горячие клавиши'), 'вкладка «Вид» показывает не то');
  await pg.click('[data-settab="player"]');
await pg.click('[data-setpage="trans"]');
  check((await visible()).join() === 'Переходы между треками', `страница переходов: ${await visible()}`);
  await pg.click('[data-toggle="gapless"]');
  await sleep(200);
  check(await pg.$eval('[data-settab="player"]', (b) => b.classList.contains('on')), 'после переключения настройки вкладка сбросилась');
  check((await visible()).join() === 'Переходы между треками', 'после переключения настройки страница сбросилась');
  await pg.fill('#set-q', 'кроссфейд');
  await sleep(100);
  const rows = await pg.$$eval('.set-row:not([hidden])', (r) => r.filter((x) => x.closest('.set-group:not([hidden])')).length);
  // «Плавный переход» (кроссфейд) и «Умный кроссфейд» (1.22).
  check(rows === 2, `поиск «кроссфейд» нашёл строк: ${rows}`);
  await pg.fill('#set-q', 'трей');
  await sleep(100);
  check((await visible()).includes('Трей и панель задач'), 'поиск не нашёл трей в другой вкладке');
  await pg.fill('#set-q', '');
  await pg.click('[data-settab="system"]');
  await pg.evaluate(() => { document.querySelector('#content').scrollTop = 400; });
  await sleep(200);
  await pg.screenshot({ path: path.join(shots, 'settings-tabs.png') });
});

await scenario('параметрический эквалайзер: перенос 10 полос, график, профиль AutoEQ', async (pg) => {
  await pg.click('#b-eq');
  await pg.waitForSelector('#peq-cv');
  const rows = () => pg.$$eval('.peq-row', (r) => r.length);
  check((await rows()) === 10, `старые 10 полос не перенесены: ${await rows()}`);
  check((await pg.$eval('.peq-row[data-i="0"] [data-k="g"]', (e) => e.value)) === '4', 'усиление первой полосы не перенесено');
  check((await pg.$eval('.peq-row[data-i="9"] [data-k="t"]', (e) => e.value)) === 'high', 'последняя полоса не полка ВЧ');
  // Двойной щелчок по пустому месту графика — новая полоса.
  await sleep(400); // окно доехало до места
  const box = await pg.$eval('#peq-cv', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await pg.mouse.dblclick(box.x + box.w * 0.62, box.y + box.h * 0.2);
  check((await rows()) === 11, 'двойной щелчок не добавил полосу');
  // Перетаскивание точки меняет частоту и усиление.
  const before = await pg.$eval('.peq-row[data-i="10"] [data-k="f"]', (e) => +e.value);
  await pg.mouse.move(box.x + box.w * 0.62, box.y + box.h * 0.2);
  await pg.mouse.down();
  await pg.mouse.move(box.x + box.w * 0.4, box.y + box.h * 0.7, { steps: 5 });
  await pg.mouse.up();
  const after = await pg.$eval('.peq-row[data-i="10"] [data-k="f"]', (e) => +e.value);
  const g = await pg.$eval('.peq-row[data-i="10"] [data-k="g"]', (e) => +e.value);
  check(after < before && g < 0, `точка не перетащилась: ${before} → ${after}, ${g} дБ`);
  // Усиление: справа +45 дБ, и видна подсказка о лимитере; посередине прежние +12 (1.38.1).
  const pre = async (part) => {
    const s = await (await pg.$('#eq-pre')).boundingBox();
    await pg.mouse.click(s.x + s.width * part, s.y + s.height / 2);
    // Подсказка раскрылась или свернулась до конца.
    await pg.waitForFunction(() => { const n = document.querySelector('#eq-pre-note'); return n.offsetHeight === (n.classList.contains('on') ? n.firstElementChild.scrollHeight : 0); });
    return { v: await pg.textContent('#eq-pre-v'), h: await pg.$eval('#eq-pre-note', (e) => e.offsetHeight) };
  };
  await (await pg.$('#eq-pre')).scrollIntoViewIfNeeded();
  const max = await pre(0.999);
  check(/45/.test(max.v) && max.h > 10, `потолок усиления: ${JSON.stringify(max)}`);
  await pg.screenshot({ path: path.join(shots, 'peq-gain.png') });
  // Стеклянная кромка стоит на месте, когда окно прокручено.
  const rim = await pg.evaluate(async () => {
    const m = document.querySelector('.modal'), at = () => parseFloat(getComputedStyle(m, '::after').translate.split(' ')[1] || 0) - m.scrollTop;
    const frame = () => new Promise(requestAnimationFrame), out = [];
    const end = m.scrollHeight;
    for (const y of [0, 40, 90, 9999]) { m.scrollTop = y; await frame(); await frame(); out.push(at()); }
    return { out, top: m.scrollTop, grew: m.scrollHeight - end, glass: document.body.classList.contains('rglass') };
  });
  check(rim.glass && rim.top > 50 && rim.grew === 0 && rim.out.every((d) => Math.abs(d) < 1), `кромка окна уехала: ${JSON.stringify(rim)}`);
  const mid = await pre(0.5);
  check(/12/.test(mid.v) && mid.h === 0, `середина усиления: ${JSON.stringify(mid)}`);
  await pre(0.25);
  // Профиль наушников из вшитой базы.
  await pg.click('#peq-hp-pick');
  await pg.waitForSelector('.ae-item', { timeout: 10000 });
  await pg.fill('#ae-q', 'HD 600');
  await sleep(400);
  const first = await pg.$eval('.ae-item span', (e) => e.textContent);
  check(/HD 600/i.test(first), `поиск наушников: ${first}`);
  await pg.click('.ae-item');
  check((await pg.textContent('#peq-hp')).includes(first), 'профиль не выбран');
  check(await pg.$eval('#b-eq', (b) => b.classList.contains('on')), 'кнопка эквалайзера не подсвечена');
  await pg.screenshot({ path: path.join(shots, 'peq.png') });
  await sleep(400);
  const saved = await pg.evaluate(() => JSON.parse(localStorage.getItem('glow.settings')).eq);
  check(saved.bands.length === 11 && saved.hp && saved.hp.f.length > 0, 'настройки эквалайзера не сохранились');
}, { init: `sessionStorage.setItem('mockFiles', JSON.stringify({ settings: JSON.stringify({ eq: { enabled: true, gains: [4, 3, 0, 0, 0, 0, 0, 0, 2, 1], preamp: 0, balance: 0, limiter: true, preset: 'custom' } }) }));` });

await scenario('тексты из LRCLIB, если своего текста нет', async (pg) => {
  await pg.evaluate(() => sessionStorage.setItem('fakeLyrics', '1'));
  await pg.reload(); await pg.waitForSelector('.row');
  await pg.dblclick('.row[data-i="1"]'); // у второго трека нет своего .lrc
  await sleep(400);
  await pg.keyboard.press('n');
  await sleep(400);
  if (!(await pg.$('#ly'))) { await pg.click('#now-lyrics'); await sleep(300); }
  check((await pg.textContent('#now-right')).includes('Текст из LRCLIB'), 'текст из LRCLIB не показан');
  check((await pg.textContent('#now-right')).includes('не тот текст'), 'нет кнопки «не тот текст»');
});

await scenario('обложка из интернета в редакторе тегов', async (pg) => {
  await pg.click('.row[data-i="0"]', { button: 'right' });
  await sleep(150);
  await pg.click('#menu .mi[data-m="tags"]');
  await sleep(200);
  await pg.click('#tg-online');
  await sleep(300);
  check(await pg.$$eval('.oc-item', (e) => e.length) === 4, 'нет вариантов обложек');
  await pg.screenshot({ path: path.join(shots, 'covers.png') });
  await pg.click('.oc-item[data-oc="2"]');
  await sleep(200);
  check((await pg.innerHTML('#tg-cover')).includes('c2'), 'выбранная обложка не подставилась');
});

await scenario('скробблинг: подключение и отправка', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="online"]');
  await pg.click('[data-setpage="scrob"]');
  await pg.click('[data-cmd="lfm-connect"]');
  await sleep(300);
  await pg.click('#lfm-done');
  await sleep(300);
  check((await pg.textContent('#content')).includes('Подключён: tester'), 'Last.fm не подключился');
  await pg.fill('#lb-token', 'abc');
  await pg.click('[data-cmd="lb-connect"]');
  await sleep(300);
  check((await pg.textContent('#content')).includes('Подключён: lb-user'), 'ListenBrainz не подключился');
  await pg.screenshot({ path: path.join(shots, 'online-settings.png') });
  // 12-секундные тестовые треки короче 30 с — по правилам Last.fm не скробблятся.
  await pg.click('#sidebar [data-view="tracks"]');
  await pg.dblclick('.row[data-i="0"]');
  await sleep(7000);
  check(!(await pg.evaluate(() => window.__glowScrobbled || 0)), 'короткий трек не должен скробблиться');
});

await scenario('плейлист .m3u: экспорт и импорт', async (pg) => {
  await pg.click('.row[data-i="0"]', { button: 'right' });
  await sleep(150);
  await pg.click('#sidebar [data-navcmd="pl-new"]');
  await sleep(150);
  await pg.fill('#pm-in', 'Экспорт');
  await pg.click('#pm-ok');
  await sleep(200);
  await pg.click('#sidebar .nav >> text=Экспорт');
  await sleep(200);
  check(await pg.$('[data-cmd="pl-export"]'), 'нет кнопки экспорта');
  // Импорт: файл с абсолютным, относительным и чужим путём.
  await pg.evaluate(() => sessionStorage.setItem('savedSync', '#EXTM3U\n#EXTINF:12,Neon Coast - Свет\nC:\\Music\\Afterglow\\1.wav#1\n#EXTINF:12,Mira Vale - Echoes\nE:\\Other\\echoes.mp3\nD:\\nope.mp3\n'));
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="library"]');
  await pg.click('[data-setpage="tidy"]');
  await pg.click('[data-cmd="m3u-import"]');
  await sleep(500);
  check(/Импортировано плейлистов: 1, треков: 2, не найдено в медиатеке: 1/.test(await pg.textContent('#toast')), `импорт: ${await pg.textContent('#toast')}`);
});

await scenario('перетаскивание файлов в окно', async (pg) => {
  await pg.evaluate(() => window.__glowEmit('tauri://drag-enter', {}));
  await sleep(100);
  check(await pg.$eval('.drop-over', (e) => e.classList.contains('show')), 'нет подсказки при перетаскивании');
  await pg.screenshot({ path: path.join(shots, 'drop.png') });
  await pg.evaluate(() => window.__glowEmit('tauri://drag-drop', { paths: ['E:\\New Music', 'E:\\single.flac'] }));
  await sleep(500);
  check((await pg.textContent('.modal')).includes('3 трека'), 'окно с треками не появилось');
  check(await pg.$('#dr-add'), 'нет кнопки «добавить папку»');
  await pg.click('#dr-play');
  await sleep(400);
  check((await pg.textContent('#pb-title')).includes('Из папки'), 'перетащенное не заиграло');
});

await scenario('дубликаты', async (pg) => {
  await pg.evaluate(() => sessionStorage.setItem('dupes', '1'));
  await pg.reload(); await pg.waitForSelector('.row');
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="library"]');
  await pg.click('[data-setpage="tidy"]');
  await pg.click('[data-go="dupes"]');
  await sleep(300);
  check(await pg.$$eval('.dupe-group', (g) => g.length) === 1, 'группа дубликатов не найдена');
  check((await pg.textContent('.dupe-row.best')).includes('FLAC'), 'лучшей должна быть FLAC-копия');
  await pg.screenshot({ path: path.join(shots, 'dupes.png') });
});

await scenario('данные пишутся правками и переживают перезапуск (2.2.1)', async (pg) => {
  const file = () => pg.evaluate(() => JSON.parse(JSON.parse(sessionStorage.getItem('mockFiles') || '{}').meta || '{}'));
  await mod(pg, 'player', '(m, p) => { m.setRating(p[0], 4); m.toggleFav(p[1]); }', await pg.evaluate(async () => (await import('./js/state.js')).S.tracks.slice(0, 2).map((t) => t.path)));
  await sleep(900);
  const calls = await pg.evaluate(() => window.__glowCalls.filter((c) => /^store_(patch|write|digest)$/.test(c)));
  check(calls.includes('store_patch') && calls.includes('store_digest'), `вызовы: ${calls}`);
  let m = await file();
  check(Object.values(m.ratings).join() === '4' && m.favorites.length === 1, `в файле: ${JSON.stringify([m.ratings, m.favorites])}`);
  check(await pg.evaluate(() => localStorage.getItem('glow.meta') === null), 'данные остались во внутреннем хранилище');
  await pg.reload();
  await pg.waitForSelector('.row:visible');
  check(await pg.evaluate(async () => { const { meta, favs, saver } = await import('./js/state.js'); return Object.values(meta.ratings).join() === '4' && favs.size === 1 && saver.journal; }), 'после перезапуска данных нет');
  // Правка не записалась: дальше целиком, оценка не теряется.
  await pg.evaluate(() => sessionStorage.setItem('patchFails', '1'));
  await mod(pg, 'player', '(m, p) => m.setRating(p, 2)', Object.keys(m.ratings)[0]);
  await sleep(900);
  m = await file();
  check(Object.values(m.ratings).join() === '2' && m.favorites.length === 1, 'запасной путь не сработал');
});

await scenario('данные больше предела внутреннего хранилища читаются целиком (2.2.1)', async (pg) => {
  const n = await pg.evaluate(async () => { const { meta, FRESH } = await import('./js/state.js'); return [Object.keys(meta.ratings).length, FRESH]; });
  check(n[0] === 60000 && !n[1], `оценок прочитано: ${n}`);
}, { init: `(() => { const g = Storage.prototype.getItem; const r = {}; for (let i = 0; i < 60000; i++) r['D:\\\\Музыка\\\\Очень длинная папка с исполнителем\\\\Альбом с длинным названием\\\\' + 'длинное имя файла '.repeat(3) + i] = 5;
  const big = JSON.stringify({ meta: JSON.stringify({ ratings: r }) }); Storage.prototype.getItem = function (k) { return this === sessionStorage && k === 'mockFiles' ? big : g.call(this, k); };
  const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k !== 'mockFiles') s.call(this, k, v); }; })();` });

await scenario('сортировки по числам дают прежний порядок (2.2.1)', async (pg) => {
  const bad = await pg.evaluate(async () => {
    const { S, SORTS, meta, sortTracks } = await import('./js/state.js'), { coll } = await import('./js/util.js');
    S.tracks.forEach((t, i) => { if (i % 3) meta.ratings[t.path] = i % 5; if (i % 4) meta.plays[t.path] = i % 7; });
    const c = coll.compare, old = {
      title: (x, y) => c(x.title, y.title), artist: (x, y) => c(x.artist, y.artist) || c(x.album, y.album) || (x.track_no - y.track_no),
      album: (x, y) => c(x.album, y.album) || (x.disc_no - y.disc_no) || (x.track_no - y.track_no), added: (x, y) => (y.added || 0) - (x.added || 0), duration: (x, y) => (y.duration || 0) - (x.duration || 0),
      plays: (x, y) => (meta.plays[y.path] || 0) - (meta.plays[x.path] || 0), rating: (x, y) => (meta.ratings[y.path] || 0) - (meta.ratings[x.path] || 0) || c(x.title, y.title),
    };
    const ext = { ...S.tracks[0], path: 'ym:1', title: 'Ёжик чужой', artist: 'ямы', album: '' }, out = [];
    for (const list of [S.tracks, [...S.tracks.slice(5, 90), ext]]) for (const k in old) if (sortTracks(list, k).map((t) => t.path).join('|') !== list.slice().sort(old[k]).map((t) => t.path).join('|')) out.push(k);
    return [out, Object.keys(SORTS).length, sortTracks(S.tracks, 'bpm').length, sortTracks(S.tracks, 'key').length, S.tracks.length];
  });
  check(!bad[0].length && bad[2] === bad[4] && bad[3] === bad[4], `другой порядок: ${JSON.stringify(bad)}`);
}, { init: "sessionStorage.setItem('bigLib', '3000');" });

await scenario('итоги года', async (pg) => {
  check((await pg.textContent('#sidebar')).includes('Итоги года'), 'нет пункта в меню');
  await pg.click('#sidebar [data-view="wrapped"]');
  await sleep(400);
  const txt = await pg.textContent('#content');
  const dbg = await pg.evaluate(() => { const m = JSON.parse(JSON.parse(sessionStorage.getItem('mockFiles') || '{}').meta || '{}'); return `history=${(m.history || []).length} files=${(sessionStorage.getItem('mockFiles') || '').length}`; });
  check(txt.includes('Итоги 2026') && txt.includes('Night Drive'), 'итоги не посчитались: ' + dbg);
  check(await pg.$('[data-go="wrapped"][data-key="2025"]'), 'нет переключателя годов');
  await pg.screenshot({ path: path.join(shots, 'wrapped.png'), fullPage: false });
}, { init: "sessionStorage.setItem('seedHistory', '1');" });

await scenario('синхронизация: обе медиатеки и отправка на телефон', async (pg) => {
  await pg.click('#sidebar [data-view="sync"]');
  await sleep(200);
  check(/Включить синхронизацию/.test(await pg.textContent('#content')), 'нет кнопки включения');
  await pg.click('[data-sy="on"]');
  await sleep(400);
  const txt = await pg.textContent('#content');
  check(/Redmi Note/.test(txt), 'телефон не показан');
  const marks = await pg.$$eval('.sy-mark', (els) => els.map((e) => e.textContent));
  check(marks.filter((m) => m === 'Оба').length === 1, `«Оба»: ${marks.filter((m) => m === 'Оба').length}`);
  check(marks.filter((m) => m === 'Телефон').length === 2, 'MP3 той же песни должен считаться отдельным файлом');
  await pg.click('[data-syf="phone"]');
  await pg.click('.sy-ghead');
  await sleep(100);
  check(/Выбрано: 1/.test(await pg.textContent('#sy-bar')), 'группа не выделилась');
  await pg.click('[data-sy="unselect"]');
  await pg.click('[data-syf="pc"]');
  await pg.click('.sy-row[data-i="0"]');
  await pg.click('.sy-row[data-i="3"]', { modifiers: ['Shift'] });
  await pg.click('[data-sy="to-phone"]');
  await sleep(200);
  const jobs = await pg.evaluate(() => window.__glowJobs);
  check(jobs && jobs.length === 4 && jobs.every((j) => j.kind === 'send'), `заданий: ${jobs && jobs.length}`);
  check(await pg.$$eval('.sy-job', (r) => r.length) === 4, 'очередь не показана');
  await pg.click('[data-sy="data"]');
  await sleep(400);
  const sent = await pg.evaluate(() => window.__glowDataSent);
  check(sent && sent.kind === 'glow-data' && sent.favorites.length >= 1 && sent.playlists.some((p) => p.name === 'С телефона'), 'данные не слились или не ушли на телефон');
  check(!JSON.stringify(sent).includes(':\\\\'), 'в данных для телефона пути ПК');
  await pg.screenshot({ path: path.join(shots, 'sync.png') });
});

await scenario('синхронизация: выбор треков не сбивает прокрутку', async (pg) => {
  await pg.click('#sidebar [data-view="sync"]');
  await sleep(200);
  await pg.click('[data-sy="on"]');
  await sleep(400);
  await pg.click('[data-syf="phone"]');
  await sleep(100);
  const top0 = await pg.evaluate(() => { const c = document.querySelector('#content'); c.scrollTop = 4000; return c.scrollTop; });
  check(top0 > 1000, 'список слишком короткий для проверки');
  const pick = async (n, shift) => {
    // Обычный щелчок — настоящей мышью по координатам (pg.click сам докручивает и портит замер),
    // щелчок с Shift — событием.
    const p = await pg.evaluate(([n, shift]) => {
      const c = document.querySelector('#content').getBoundingClientRect();
      const r = [...document.querySelectorAll('.sy-row')].filter((x) => x.getBoundingClientRect().top > c.top + 150)[n];
      if (shift) { r.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); return null; }
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }, [n, !!shift]);
    if (p) await pg.mouse.click(p.x, p.y);
    await sleep(120);
  };
  await pick(0); await pick(2); await pick(6, true);
  const top1 = await pg.evaluate(() => document.querySelector('#content').scrollTop);
  check(Math.abs(top1 - top0) < 2, `прокрутка сдвинулась: ${top0} → ${top1}`);
  const bar = await pg.textContent('#sy-bar');
  check(/Выбрано: [3-9]/.test(bar), 'выбор не сработал: ' + bar.slice(0, 40));
}, { init: "sessionStorage.setItem('bigPhone', '1');" });

await scenario('игровой режим: своя клавиша, всплывашка и Windows', async (pg) => {
  await pg.dblclick('.row[data-i="2"]');
  await sleep(400);
  const sm = await pg.evaluate(() => [window.__glowSmtcTrack, window.__glowSmtc]);
  check(sm[0] && sm[0].title && sm[1].state === 'playing', 'SMTC не получил трек: ' + JSON.stringify(sm));
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="system"]');
  await pg.click('[data-setpage="game"]');
  await sleep(200);
  check(/Игровой режим/.test(await pg.textContent('#content')), 'нет группы «Игровой режим»');
  await pg.click('[data-cmd="hk-set"][data-key="like"]');
  check(await pg.evaluate(() => window.__glowHotkeys && window.__glowHotkeys.on === false), 'на время записи клавиши не сняты');
  await pg.keyboard.press('w');
  await pg.keyboard.press('Control+Alt+KeyF');
  await sleep(200);
  const hk = await pg.evaluate(() => window.__glowHotkeys);
  check(hk.on && hk.keys.like === 'Ctrl+Alt+KeyF' && hk.keys.play === 'Ctrl+Alt+Space', 'клавиша не ушла в Rust: ' + JSON.stringify(hk));
  check((await pg.textContent('[data-cmd="hk-set"][data-key="like"]')).includes('Ctrl+Alt+F'), 'подпись клавиши не обновилась');
  await rewind(pg);
  await pg.click('[data-cmd="game-test"]');
  const ov = await pg.evaluate(() => window.__glowOverlay);
  check(ov && ov.mode === 'test' && ov.payload.kind === 'track' && ov.payload.title, 'всплывашка не вызвана: ' + JSON.stringify(ov));
  await pg.evaluate(() => window.__glowEmit('media', 'volup'));
  check((await pg.evaluate(() => window.__glowOverlay.payload.kind)) === 'volume', 'громкость не показана во всплывашке');
  await pg.evaluate(() => window.__glowEmit('media', 'did-vol:0.35'));
  const ov2 = await pg.evaluate(() => window.__glowOverlay.payload);
  check(ov2.kind === 'volume' && Math.abs(ov2.volume - 0.35) < 0.001, 'громкость из ядра не дошла до окна: ' + JSON.stringify(ov2).slice(0, 120));
  await pg.screenshot({ path: path.join(shots, 'game-mode.png') });
});

await scenario('геймпад: интерфейс, сочетания и меню поверх игры', async (pg) => {
  const pad = (b, held = b, front = true) => pg.evaluate((p) => window.__glowEmit('pad', p), { b, held, front, rep: false });
  await pad('Down');
  check(await pg.evaluate(() => !!document.querySelector('.pad-focus')), 'рамка фокуса не появилась');
  await pad('Down'); await pad('Down');
  const fi = await pg.evaluate(() => document.querySelector('#content .row.pad-focus')?.dataset.i);
  check(fi === '2', 'крестовина вниз не идёт по списку треков: ' + fi);
  await pad('A');
  await sleep(300);
  check((await pg.textContent('#pb-title')).length > 0, 'A не включил трек');
  const cur = () => pg.evaluate(() => JSON.stringify(window.__glowSmtcTrack));
  const before = await cur();
  await pad('RB', 'View RB', false);
  await sleep(300);
  check((await cur()) !== before, 'View + RB не переключил трек');
  await pad('Menu', 'View Menu', false);
  let ov = await pg.evaluate(() => window.__glowOverlay);
  check(ov.mode === 'menu' && ov.menu && ov.payload.kind === 'menu' && ov.payload.tabs.length === 3, 'меню поверх игры не открылось: ' + JSON.stringify(ov).slice(0, 200));
  const tab0 = ov.payload.tab;
  await pad('Right', 'Right', false); await pad('Right', 'Right', false);
  ov = await pg.evaluate(() => window.__glowOverlay);
  check(ov.payload.tab === (tab0 + 2) % 3, 'вкладки меню не листаются');
  await pad('Left', 'Left', false);
  check((await pg.evaluate(() => window.__glowOverlay.payload.tab)) === (tab0 + 1) % 3, 'влево не листает');
  await pad('B', 'B', false);
  check(await pg.evaluate(() => window.__glowCalls.some((c) => c === 'overlay_hide' || c.cmd === 'overlay_hide')), 'B не закрыл меню');
  await pad('B', 'B', true);
});

await scenario('файл из Проводника играет сразу, полоска Design Lab важнее волны', async (pg) => {
  await pg.evaluate(() => window.__glowEmit('open-files', ['D:\\Загрузки\\song.flac']));
  await sleep(400);
  check((await pg.textContent('#pb-title')).includes('Внешний трек'), 'файл из Проводника не заиграл');
  check(await pg.$('[data-folder-cover]'), 'Glow не открыл папку трека (1.26.1)');
  await pg.evaluate(() => { document.body.classList.add('pl-on'); document.body.dataset.plPr = 'segments'; const n = document.querySelector('#n-progress'); n.classList.add('wave'); });
  const wave = await pg.evaluate(() => { const l = document.createElement('div'); l.className = 'sl-wave'; document.querySelector('#n-progress').prepend(l); return getComputedStyle(l).display; });
  check(wave === 'none', 'волна закрывает вид полоски из Design Lab');
});

await scenario('видео: раздел, экран, субтитры, A–B, скорость, свечение', async (pg) => {
  await pg.click('#sidebar [data-view="video"]');
  await pg.waitForSelector('.vcard', { timeout: 3000 });
  check((await pg.textContent('#content')).includes('Концерт'), 'видео нет в разделе');
  await pg.waitForFunction(() => window.__glowCover > 0, null, { timeout: 5000 }).catch(() => {});
  check(await pg.evaluate(() => window.__glowCover > 0), 'обложка из кадра не сохранена');
  await pg.click('.vcard');
  await pg.waitForSelector('#vid', { timeout: 2000 });
  await pg.waitForFunction(() => document.querySelector('#vid-v')?.currentTime > 0.4, null, { timeout: 5000 });
  check(/звук из видео/.test(await pg.textContent('#vid-badge')), 'без ядра звук должен идти из видео');
  check(await pg.evaluate(() => !document.querySelector('#vid-v').muted), 'видео без звука, а ядра нет');
  await pg.waitForFunction(() => document.querySelector('#vid-subs')?.textContent.includes('Привет'), null, { timeout: 2000 });
  check(await pg.evaluate(() => window.__glowSubs?.src === 'mkv:4'), 'субтитры не загружены');
  check((await pg.$$('#vid-marks i')).length === 1, 'нет отметки главы');
  const lit = await pg.evaluate(() => { const c = document.querySelector('#vid-glow'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; return s; });
  check(lit > 0, 'свечение вокруг кадра не рисуется');
  // 1.28: маленький кадр (160×90) увеличивается на видеокарте, картинка не перевёрнута.
  await pg.waitForFunction(() => document.querySelector('#vid').classList.contains('up-on'), null, { timeout: 3000 }).catch(() => {});
  const up = await pg.evaluate(() => {
    const v = document.querySelector('#vid-v'), u = document.querySelector('#vid-up');
    if (!document.querySelector('#vid').classList.contains('up-on')) return { on: false };
    const half = (src) => { const c = document.createElement('canvas'); c.width = 32; c.height = 18; const g = c.getContext('2d'); g.drawImage(src, 0, 0, 32, 18); const d = g.getImageData(0, 0, 32, 18).data; let top = 0, bot = 0; for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) { const i = (y * 32 + x) * 4, l = d[i] + d[i + 1] + d[i + 2]; if (y < 9) top += l; else bot += l; } return { top, bot }; };
    v.pause(); u.width; // кадр стоит
    return { on: true, v: half(v), u: half(u), w: u.width };
  });
  check(up.on, 'улучшение картинки не включилось для маленького видео');
  if (up.on) {
    check(up.u.top + up.u.bot > 0, 'апскейл рисует чёрный кадр');
    check(Math.sign(up.u.top - up.u.bot) === Math.sign(up.v.top - up.v.bot) || Math.abs(up.v.top - up.v.bot) < 2000, 'апскейл перевернул картинку');
  }
  await pg.evaluate(() => document.querySelector('#vid-v').play());
  await pg.keyboard.press('KeyA');
  await sleep(500);
  await pg.keyboard.press('KeyA');
  check(await pg.evaluate(() => !document.querySelector('#vid-ab').classList.contains('hidden')), 'нет отрезка A–B');
  await pg.mouse.move(600, 400); await pg.mouse.move(640, 420); // панель прячется, пока мышь стоит
  await pg.click('#vid-speed');
  await pg.click('#menu [data-m="2"]');
  await sleep(150);
  check(await pg.evaluate(() => document.querySelector('#vid-v').playbackRate === 2), 'скорость не 2×');
  await pg.keyboard.press('Period');
  check(await pg.evaluate(() => document.querySelector('#vid-v').paused), 'покадрово — видео должно стоять');
  const box = await pg.$eval('#vid-seek', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width * 0.6, y: r.y + r.height / 2 }; });
  await pg.mouse.move(box.x, box.y);
  await sleep(300);
  check(await pg.evaluate(() => !document.querySelector('#vid-prev').classList.contains('hidden')), 'нет превью кадра над перемоткой');
  check((await pg.textContent('#vid-prev-chap')) === 'Финал', 'в превью нет главы');
  await pg.screenshot({ path: path.join(shots, 'video.png') });
  await pg.click('#vid-audio');
  check((await pg.textContent('#menu')).includes('Комментарии'), 'нет второй звуковой дорожки в меню');
  await pg.keyboard.press('Escape');
  // 1.27: чёткие диалоги, картинка в картинке, «Только звук», меню «Ещё».
  await pg.keyboard.press('KeyD');
  check(await pg.evaluate(() => document.querySelector('#vid-dialog').classList.contains('on')), 'чёткие диалоги не включились');
  await pg.keyboard.press('KeyP');
  await sleep(100);
  check(await pg.evaluate(() => document.body.classList.contains('vid-pip') && window.__glowPip === true), 'нет картинки в картинке');
  await pg.keyboard.press('Escape');
  check(await pg.evaluate(() => !document.body.classList.contains('vid-pip') && window.__glowPip === false && !!document.querySelector('#vid')), 'Esc должен выйти из картинки в картинке, а не закрыть видео');
  await pg.click('#vid-more');
  check((await pg.textContent('#menu')).includes('Открытка'), 'нет открытки в меню «Ещё»');
  await pg.keyboard.press('Escape');
  await pg.keyboard.press('KeyB');
  await sleep(100);
  check(await pg.evaluate(() => !!document.querySelector('#vid-pill') && getComputedStyle(document.querySelector('#vid')).display === 'none'), 'нет режима «Только звук»');
  await pg.click('#vid-pill-back');
  check(await pg.evaluate(() => !document.querySelector('#vid-pill') && document.body.classList.contains('vid-open')), 'картинка не вернулась');
  await pg.keyboard.press('KeyD');
  await pg.click('#vid-x');
  await sleep(200);
  check(!(await pg.$('#vid')), 'кнопка «Закрыть» не закрыла видео');
  check(await pg.evaluate(() => JSON.parse(localStorage.getItem('glow.settings')).videoSubLang !== 'off'), 'язык субтитров сбился');
});

await scenario('подсказки: всплывашки, «?», тур, точки «новое»', async (pg) => {
  await pg.waitForSelector('.tips-offer.on', { timeout: 4000 });
  check((await pg.textContent('.tips-offer')).includes('подсказки'), 'нет предложения тура');
  await pg.click('[data-offer="no"]');
  check(!(await pg.$('.tips-offer')), 'предложение тура не закрылось');
  check(await pg.$('#btn-mini.has-new'), 'нет точки «новое» у мини-плеера');
  await pg.hover('#c-shuffle');
  await pg.waitForSelector('#tip.on', { timeout: 2000 });
  const tip = await pg.textContent('#tip');
  check(tip.includes('Перемешать') && (await pg.textContent('#tip kbd')) === 'S', 'всплывашка: ' + tip);
  check(!(await pg.getAttribute('#c-shuffle', 'title')), 'системный title не убран');
  await pg.hover('#c-play');
  await sleep(300);
  check(/Играть|Пауза/.test(await pg.textContent('#tip')), 'нет живой подсказки у кнопки play');
  await pg.hover('#btn-mini');
  await sleep(700);
  check((await pg.textContent('#tip')).includes('скины'), 'в подсказке нет строки «новое»');
  await pg.click('#sidebar [data-view="settings"]');
  check(!(await pg.$('#sidebar .nav[data-view="settings"].has-new')), 'точка у настроек не погасла');
  await pg.click('[data-settab="player"]');
  await pg.click('[data-setpage="out"]');
  await sleep(200);
  const q = await pg.$('.set-group:not([hidden]) .help-q[data-help="Звуковое ядро"]');
  check(q, 'нет значка «?» у звукового ядра');
  await q.click();
  await pg.waitForSelector('.help-pop', { timeout: 1500 });
  check((await pg.textContent('.help-pop')).includes('Glow (Rust)'), 'текст «?» не тот');
  await pg.keyboard.press('Escape');
  check(await pg.waitForSelector('.help-pop', { state: 'detached', timeout: 1500 }).then(() => true, () => false), '«?» не закрылся по Esc');
  await pg.click('[data-settab="system"]');
  await pg.click('[data-setpage="tips"]');
  await sleep(3500); // к этому времени мог бы прийти вопрос про короткое меню
  check(!(await pg.$('.tips-offer')), 'второй вопрос сразу после тура');
  await pg.click('[data-cmd="tips-tour"]');
  await pg.waitForSelector('.tour', { timeout: 1500 });
  const n = await pg.textContent('.tour-n');
  check(/^1 \/ [5-7]$/.test(n), 'тур: ' + n);
  await pg.keyboard.press('ArrowRight');
  check((await pg.textContent('.tour-n')).startsWith('2 /'), 'тур не листается');
  await pg.click('[data-tour="skip"]');
  check(!(await pg.$('.tour')), 'тур не закрылся');
  await pg.click('[data-toggle="tipsHover"]');
  await pg.hover('#c-next');
  await sleep(700);
  check(!(await pg.$('#tip.on')), 'всплывашки не выключились');
  const st = await pg.evaluate(() => JSON.parse(localStorage.getItem('glow.settings')));
  check(st.tipsTour === true && st.tipsHover === false && st.tipsSeen.includes('tips'), 'настройки подсказок не сохранились');
  await pg.screenshot({ path: path.join(shots, 'tips.png') });
}, { init: `sessionStorage.setItem('tour', '1'); sessionStorage.setItem('mockFiles', JSON.stringify({ settings: JSON.stringify({ folders: ['C:\\\\Music'] }) }));` });

await scenario('1.34: открытия, перевод, караоке по словам, темп и тональность, прокси', async (pg) => {
  await pg.click('#sidebar [data-view="discover"]');
  await sleep(300);
  check(await pg.$$eval('.row', (r) => r.length) > 3, 'в «Открытиях» нет треков');
  check((await pg.textContent('.tl-head')).includes('Почему'), 'нет колонки «Почему»');
  check((await pg.textContent('#content')).includes('Ещё не слушал'), 'нет причины у трека');
  await pg.click('[data-cmd="discover-more"]');
  await sleep(300);
  check(await pg.$$eval('.row', (r) => r.length) > 3, '«Другие» не дали подборку');
  // Темп и тональность: «Посчитать все» в настройках → подпись в списке и сортировка.
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="player"]');
  await pg.click('[data-setpage="scan"]');
  await pg.click('[data-cmd="bpm-scan"]');
  await sleep(9000);
  await pg.click('#sidebar [data-view="tracks"]');
  await sleep(300);
  check(await pg.$$eval('.r-bk', (r) => r.length) > 3, 'нет темпа и тональности в списке');
  await pg.selectOption('select[data-set="sort"]', 'bpm');
  await sleep(300);
  const bpms = await pg.$$eval('.r-bk', (r) => r.map((x) => parseInt(x.textContent, 10)));
  check(bpms.every((b, i) => !i || b >= bpms[i - 1]), 'сортировка по темпу неверна: ' + bpms.join(','));
  await pg.selectOption('select[data-set="sort"]', 'title');
  // Перевод и караоке по словам (текст без меток слов — из «LRCLIB»).
  await pg.evaluate(async () => { sessionStorage.setItem('fakeLyrics', '1'); const { S, engine } = await import('./js/state.js'); S.repeat = 'one'; engine.setLoop(true); }); // трек 12 с: на медленной машине он успевал смениться
  await pg.dblclick('.row[data-i="0"]');
  await sleep(300);
  await pg.keyboard.press('n');
  await sleep(400);
  if (!(await pg.$('#ly'))) { await pg.click('#now-lyrics'); await sleep(300); }
  check(await pg.$$eval('#ly .ly .kw', (r) => r.length) >= 4, 'строки не разбиты на слова');
  await pg.click('[data-ncmd="lyrics-tr"]');
  await sleep(400);
  check(await pg.$$eval('#ly .ly-tr', (r) => r.length) >= 2, 'нет перевода под строками');
  check(await pg.$$eval('#ly .kw.on, #ly .kw.cur', (r) => r.length) > 0, 'слова не подсвечиваются');
  await pg.screenshot({ path: path.join(shots, 'lyrics-tr.png') });
  await pg.click('[data-ncmd="lyrics-tr"]');
  // Ручной поиск текста: выбрать другой вариант.
  await pg.click('[data-ncmd="lyrics-search"]');
  await sleep(300);
  check(await pg.$$eval('.lc-item', (r) => r.length) === 1, 'ручной поиск не показал варианты');
  await pg.click('[data-lc-pick="0"]');
  await sleep(400);
  check((await pg.textContent('#now-right')).includes('Выбранный вручную'), 'выбранный текст не встал');
  await pg.keyboard.press('Escape');
  await sleep(300);
  // Прокси.
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="online"]');
  await pg.click('[data-setpage="proxy"]');
  await pg.fill('#proxy-in', '127.0.0.1:8080');
  await pg.click('[data-cmd="proxy-apply"]');
  await sleep(200);
  check(await pg.evaluate(() => window.__glowProxy) === '127.0.0.1:8080', 'прокси не передан ядру');
  // Musixmatch на паузе после сбоя (1.34.1): статус и «Проверить сейчас».
  await pg.evaluate(() => { window.__glowMxm = { state: 'paused', reason: 'просит капчу', until: Date.now() / 1000 + 3000, fails: 2, note: '' }; });
  await pg.click('#sidebar [data-view="discover"]');
  await sleep(200);
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="online"]');
  await pg.click('[data-setpage="texts"]');
  await sleep(300);
  check((await pg.textContent('#mxm-st')).includes('просит капчу'), 'нет статуса паузы Musixmatch');
  check(await pg.isVisible('#mxm-check'), 'нет кнопки «Проверить сейчас»');
  await pg.click('#mxm-check');
  await sleep(300);
  check(!(await pg.isVisible('#mxm-check')) && (await pg.textContent('#mxm-st')) === '', 'пауза Musixmatch не снялась');
});

await scenario('1.34: Яндекс Музыка — поиск, альбом, исполнитель, волна по исполнителю', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="online"]');
  await pg.click('[data-setpage="yandex"]');
  await pg.click('[data-toggle="ymOn"]');
  await sleep(300);
  await pg.click('#sidebar [data-view="yandex"]');
  await sleep(400);
  await pg.fill('#ym-q', 'ya');
  await pg.press('#ym-q', 'Enter');
  await sleep(400);
  check((await pg.textContent('#content')).includes('Лучший результат'), 'нет лучшего результата');
  check(await pg.$$eval('.row', (r) => r.length) === 1, 'нет найденного трека');
  await pg.click('.card[data-key="al:10"]');
  await sleep(400);
  check(await pg.$$eval('.row', (r) => r.length) === 2, 'альбом не открылся');
  await pg.click('.pb-artist[data-key="ar:77"]');
  await sleep(400);
  check((await pg.textContent('h1')).includes('Ya Artist'), 'исполнитель не открылся');
  await pg.click('[data-ycmd="wave-artist:77"]');
  await sleep(400);
  check(await pg.evaluate(() => window.__glowWave) === 'artist:77', 'волна по исполнителю не запущена');
  await pg.click('.row[data-i="0"]', { button: 'right' });
  await sleep(150);
  check(!!(await pg.$('#menu .mi[data-m="ym-wave"]')), 'в меню трека нет «Моя волна по треку»');
});

await scenario('английский интерфейс', async (pg) => {
  const leftovers = async () => pg.evaluate(() => {
    const skip = '.row, .r-album, .r-title, .r-sub, .card-title, .lyrics, #pb-title, #pb-artist, .now-title, .now-artist, .sh-title, [data-noi18n], textarea, .nav-pin, .vh-meta, .display, .chip, .card, .rl-path, .dupe-path, .field, .lrow';
    const out = new Set();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const p = n.parentElement;
      if (!p || p.closest(skip) || !p.offsetParent) continue;
      if (/[А-Яа-яЁё]/.test(n.nodeValue)) out.add(n.nodeValue.trim().slice(0, 80) + ' ← ' + p.className + ' / ' + (p.parentElement && p.parentElement.className));
    }
    return [...out];
  });
  check((await pg.textContent('#sidebar')).includes('Tracks'), 'меню не переведено');
  const bad = new Set(await leftovers());
  for (const tab of ['look', 'player', 'library', 'online', 'system', 'about']) {
    await pg.click('#sidebar [data-view="settings"]');
    await pg.click(`[data-settab="${tab}"]`);
    await sleep(150);
    (await leftovers()).forEach((x) => bad.add(x));
    for (const p of await pg.$$eval('.set-blocks:not([hidden]) [data-setpage]', (e) => e.map((x) => x.dataset.setpage))) {
      await pg.click(`[data-setpage="${p}"]`);
      await sleep(80);
      (await leftovers()).forEach((x) => bad.add(x));
      await pg.click(`[data-setpage="${p}"]`);
    }
  }
  for (const v of ['albums', 'artists', 'genres', 'folders', 'video', 'favorites', 'history', 'stats', 'wrapped', 'sync']) {
    await pg.click(`#sidebar [data-view="${v}"]`);
    await sleep(150);
    (await leftovers()).forEach((x) => bad.add(x));
  }
  await pg.click('#sidebar [data-view="tracks"]');
  await pg.click('.row[data-i="0"]', { button: 'right' });
  await sleep(150);
  (await leftovers()).forEach((x) => bad.add(x));
  await pg.keyboard.press('Escape');
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="look"]');
  await sleep(200);
  await pg.screenshot({ path: path.join(shots, 'english.png') });
  // Русские названия треков переводиться не должны.
  await pg.click('#sidebar [data-view="tracks"]');
  await sleep(150);
  check((await pg.textContent('#content')).includes('Последний трамвай'), 'перевёл название трека');
  check(!bad.size, 'остался русский текст:\n  ' + [...bad].join('\n  '));
}, { init: "sessionStorage.setItem('mockFiles', JSON.stringify({ settings: JSON.stringify({ lang: 'en' }) }));" });

await scenario('сцены экрана плеера', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  for (const sc of ['vinyl', 'cassette', 'led', 'lava', 'planet', 'spectrum', 'city']) {
    await pg.keyboard.press('Escape');
    await pg.click('#sidebar [data-view="settings"]');
    await pg.click('[data-settab="look"]');
    await pg.click('[data-setpage="now"]');
    await pg.selectOption('[data-set="scene"]', sc);
    await sleep(100);
    await pg.keyboard.press('n');
    await sleep(1600);
    check(await pg.$eval('#now', (n, k) => n.classList.contains('has-scene') && n.dataset.scene === k, sc), `сцена ${sc} не включилась`);
    await pg.screenshot({ path: path.join(shots, `scene-${sc}.png`) });
  }
});

await scenario('стиль сам включает свою сцену', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  for (const [style, sc] of [['premium', 'vinyl'], ['studio', 'cassette'], ['space', 'planet'], ['aura', 'none'], ['graphite', 'led']]) {
    await pg.keyboard.press('Escape');
    await pg.click('#sidebar [data-view="settings"]');
    await pg.click('[data-setpage="style"]');
    await pg.click(`[data-style="${style}"]`);
    await sleep(150);
    await pg.keyboard.press('n');
    await sleep(500);
    const got = await pg.$eval('#now', (n) => (n.classList.contains('has-scene') ? n.dataset.scene : 'none'));
    check(got === sc, `${style}: сцена ${got}, ждали ${sc}`);
  }
});

await scenario('облик у стилей разный', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-setpage="style"]');
  const styles = await pg.$$eval('[data-style]', (els) => [...new Set(els.map((e) => e.dataset.style))]);
  const looks = new Set();
  for (const s of styles) {
    if (s === 'notebook') await pg.click('[data-setpage="exp"]');
    await pg.click(`[data-style="${s}"]`);
    await pg.waitForFunction((id) => document.body.classList.contains(`style-${id}`), s); // 1.36: стиль меняется внутри перехода
    looks.add(await pg.evaluate(() => { const d = document.body.dataset; return [d.layout, d.cover, d.lib, d.play, getComputedStyle(document.body).getPropertyValue('--font-display')].join('|'); }));
  }
  check(looks.size >= styles.length - 1, `уникальных обликов ${looks.size} на ${styles.length} стилей`);
});

await scenario('подписи стилей', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(300);
  await pg.screenshot({ path: path.join(shots, 'style-grid.png') });
  await pg.evaluate(() => document.querySelector('.md3-card').scrollIntoView({ block: 'center' }));
  await sleep(300);
  await pg.screenshot({ path: path.join(shots, 'style-grid-md3.png') });
  for (const st of ['aura', 'noir', 'nordic', 'softdark', 'copper', 'obsidian', 'midnight', 'paper', 'amethyst']) {
    await pg.click('#sidebar [data-view="settings"]');
    await pg.click('[data-setpage="style"]');
    await pg.click(`[data-style="${st}"]`);
    await pg.click('#sidebar [data-view="albums"]');
    await sleep(1200);
    await pg.screenshot({ path: path.join(shots, `motif-${st}.png`) });
    if (st === 'obsidian' || st === 'copper' || st === 'midnight') {
      await pg.keyboard.press('n');
      await sleep(1500);
      await pg.screenshot({ path: path.join(shots, `motif-${st}-now.png`) });
      await pg.keyboard.press('Escape');
      await sleep(300);
    }
  }
});

await scenario('Design Lab: плеер ПК на живом экране и тема телефона', async (pg) => {
  await pg.click('#sidebar [data-view="lab"]');
  await sleep(200);
  check(await pg.$$eval('.lab-pre', (e) => e.length) > 10, 'пресетов мало');
  await pg.click('[data-lpre="own:1"]');
  await sleep(150);
  check(await pg.evaluate(() => document.body.classList.contains('pl-on') && document.body.dataset.plCs === 'vinyl'), 'пресет не применился');
  await pg.click('[data-lcmd="dock"]');
  await sleep(250);
  check(await pg.isVisible('#lab-dock') && await pg.isVisible('#now'), 'панель не открылась поверх плеера');
  await pg.$eval('#lab-dock [data-lp="pc.size"]', (el) => { el.value = '60'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(150);
  check(await pg.waitForFunction(() => document.body.style.getPropertyValue('--pl-cover') === '60vh', null, { timeout: 4000 }).then(() => true, () => false), 'размер обложки не меняется');
  await pg.click('#lab-dock [data-lb="TITLE"]');
  await pg.waitForFunction(() => document.body.classList.contains('pl-hide-title'), null, { timeout: 5000 });
  await pg.click('#lab-dock .lab-dock-foot [data-ld="close"]');
  await pg.keyboard.press('Escape');
  await sleep(300);
  await pg.click('[data-ltab="phone"]');
  await sleep(150);
  check(await pg.isVisible('.lab-phone'), 'нет предпросмотра телефона');
  await pg.selectOption('#lab-form [data-lp="player.cs"]', 'CIRCLE');
  await pg.waitForFunction(() => /50%/.test(document.querySelector('.lm-cov').style.borderRadius), null, { timeout: 5000 });
  await pg.click('[data-lcmd="send"]');
  await sleep(200);
});

await scenario('Glow Flow: схема из узлов и связи', async (pg) => {
  await pg.click('#sidebar [data-view="flow"]');
  await sleep(200);
  await pg.click('[data-fl="new"]');
  await sleep(150);
  await pg.click('[data-add="do"]');
  await sleep(150);
  check(await pg.$$eval('.fl-node', (e) => e.length) === 2, 'узлы не добавились');
  const out = await pg.$('.fl-when .fl-port.out');
  const target = await pg.$('.fl-do .fl-head');
  const a = await out.boundingBox(), b = await target.boundingBox();
  await pg.mouse.move(a.x + 7, a.y + 7);
  await pg.mouse.down();
  await pg.mouse.move(b.x + 40, b.y + 10, { steps: 6 });
  await pg.mouse.up();
  await sleep(150);
  check(await pg.$$eval('path.fl-edge:not(.temp)', (e) => e.length) === 1, 'связь не провелась');
  await pg.fill('.fl-do [data-arg]', 'Дорога');
  await sleep(100);
  check(/Схема готова/.test(await pg.textContent('#fl-problems')), 'остались замечания');
  await pg.screenshot({ path: path.join(shots, 'flow.png') });
  await pg.click('.fl-when [data-try]');
  await sleep(100);
  check(await pg.$$eval('.fl-node.lit', (e) => e.length) === 2, 'пробный прогон не подсветил путь');
  await pg.click('[data-fl="send"]');
  await sleep(200);
});

await scenario('мини-плеер: 8 скинов, меню по ПКМ, масштаб (1.32)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(600);
  await pg.click('#btn-mini');
  await sleep(300);
  check(await pg.evaluate(() => getComputedStyle(document.querySelector('#mini')).display !== 'none'), 'классический мини-плеер не открылся');
  const ids = ['hu', 'vu', 'cd', 'rx', 'tt', 'mx', 'db', 'nd'];
  for (const id of ids) {
    const where = (await pg.$('body.mini-skinned')) ? '#mini-skin' : '#mini';
    await pg.click(where, { button: 'right', position: { x: 6, y: 6 } });
    await pg.click(`[data-m="skin:${id}"]`);
    await sleep(900);
    check(await pg.$(`#mini-skin .dev.sk-${id}`), `скин ${id} не появился`);
    const box = await (await pg.$('#mini-skin .dev')).boundingBox();
    check(box && box.width > 200 && box.height > 100, `скин ${id}: нулевой размер`);
    await pg.screenshot({ path: path.join(shots, `mini-${id}.png`), clip: { x: Math.max(0, box.x - 30), y: Math.max(0, box.y - 44), width: Math.min(1280, box.width + 60), height: Math.min(800, box.height + 100) } });
  }
  // Кнопка устройства управляет плеером: PAUSE/PLAY на Night Drive.
  const wasPlaying = await pg.evaluate(() => document.body.classList.contains('playing'));
  await pg.click(`#mini-skin [data-a="${wasPlaying ? 'pause' : 'play'}"]`);
  await sleep(300);
  check(await pg.evaluate(() => document.body.classList.contains('playing')) !== wasPlaying, 'кнопка скина не переключила воспроизведение');
  // Масштаб 125 %: устройство увеличивается, размер окна запрошен у Rust.
  const w1 = (await (await pg.$('#mini-skin .dev')).boundingBox()).width;
  await pg.click('#mini-skin', { button: 'right', position: { x: 6, y: 6 } });
  await pg.click('[data-m="scale:1.25"]');
  await sleep(600);
  const w2 = (await (await pg.$('#mini-skin .dev')).boundingBox()).width;
  check(Math.abs(w2 / w1 - 1.25) < 0.03, `масштаб не применился: ${w1} → ${w2}`);
  check(await pg.evaluate(() => window.__glowCalls.includes('mini_geom')), 'размер окна под скин не запрошен');
  // Назад к классическому и в обычное окно.
  await pg.click('#mini-skin', { button: 'right', position: { x: 6, y: 6 } });
  await pg.click('[data-m="skin:classic"]');
  await sleep(300);
  check(!(await pg.$('body.mini-skinned')) && !(await pg.$('#mini-skin .dev')), 'классический вид не вернулся');
  await pg.click('#mini', { button: 'right', position: { x: 200, y: 60 } });
  await pg.click('[data-m="full"]');
  await sleep(300);
  check(!(await pg.$('body.mini')), 'обычное окно не вернулось');
});

await scenario('обновление: кнопка в настройках показывает новую версию', async (pg) => {
  await pg.evaluate(() => sessionStorage.setItem('fakeUpdate', '1'));
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="about"]');
  await pg.click('[data-cmd="update-check"]');
  await sleep(400);
  check((await pg.textContent('.modal')).includes('9.9.9'), 'окно обновления не появилось');
  await pg.screenshot({ path: path.join(shots, 'update.png') });
  await pg.click('#upd-skip');
});

await scenario('тексты: видно, что ответил каждый источник (1.35)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  await pg.click('#pb-cover');
  await sleep(500);
  if (!(await pg.$('.ly-tried'))) { await pg.click('#now-lyrics'); await sleep(300); }
  const t = await pg.textContent('.ly-tried');
  check(t.includes('LRCLIB: не нашёл') && t.includes('Musixmatch: просит капчу'), `ответы источников: ${t}`);
  await pg.screenshot({ path: path.join(shots, 'lyrics-tried.png') });
}, { init: "sessionStorage.setItem('lyrTried', '1')" });

await scenario('тексты: новые базы включены и отключаются (1.35.1)', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  await sleep(200);
  await pg.click('[data-settab="online"]');
  await pg.click('[data-setpage="texts"]');
  await sleep(200);
  const card = await pg.textContent('#content');
  check(card.includes('BiniLyrics') && card.includes('KuGou'), 'в настройках нет новых баз');
  await pg.click('[data-toggle="lyrKugou"]');
  await sleep(150);
  const saved = await pg.evaluate(async () => { const m = await import('/js/online.js'); return m.lyricsSources(); });
  check(saved.includes('bini') && !saved.includes('kugou'), `источники: ${saved}`);
});

await scenario('подключения: пульт и общая очередь (1.35)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  await pg.click('#sidebar [data-view="connect"]');
  await sleep(200);
  await pg.click('.con-card:nth-of-type(1) .toggle, #con .con-card .toggle');
  await sleep(300);
  check(await pg.$('#con .sy-qr svg'), 'нет QR пульта');
  await pg.click('[data-con="ip"]');
  await sleep(150);
  check((await pg.textContent('#con')).includes('10.0.0.2'), 'второй адрес не показан');
  await pg.click('[data-con="party"]');
  await sleep(400);
  const doc = await pg.evaluate(() => window.__glowWebDoc);
  check(doc && doc.track && doc.party, 'состояние не ушло на телефон');
  // Команда с телефона и треки гостей.
  await pg.evaluate(() => window.__glowEmit('web-cmd', { cmd: 'pause' }));
  await sleep(300);
  check(!(await pg.evaluate(() => document.body.classList.contains('playing'))), 'пауза с телефона не сработала');
  const r = await pg.evaluate(async () => {
    const m = await import('./js/connect.js'), { S } = await import('./js/state.js');
    const p = S.tracks.map((t) => t.path);
    m.partyFromPhone({ op: 'add', path: p[20], guest: 'a', name: 'Аня' });
    m.partyFromPhone({ op: 'add', path: p[30], guest: 'b', name: 'Борис' });
    m.partyFromPhone({ op: 'vote', path: p[30], guest: 'a' });
    return S.queue.slice(S.qi + 1, S.qi + 3).join() === [p[30], p[20]].join();
  });
  check(r, 'треки гостей не встали после текущего по голосам');
  await sleep(200);
  check((await pg.$$('.con-pi')).length === 2, 'список гостей не показан');
  await pg.screenshot({ path: path.join(shots, 'connect.png'), fullPage: true });
});

await scenario('вывод на Chromecast и возврат на ПК (1.35)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(400);
  await pg.click('#b-cast');
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'cast-menu.png') });
  await pg.click('[data-m="d:c1"]');
  await sleep(500);
  check(await pg.evaluate(() => window.__glowCast && window.__glowCast.play && document.body.classList.contains('casting')), 'трек не ушёл на устройство');
  const n = await pg.evaluate(() => window.__glowCast.n);
  await pg.evaluate((k) => window.__glowEmit('cast-status', { n: k, state: 'ended', t: 12 }), n);
  await sleep(400);
  check(await pg.evaluate((k) => window.__glowCast.n > k, n), 'следующий трек не загрузился');
  await pg.click('#b-cast');
  await sleep(200);
  await pg.click('[data-m="pc"]');
  await sleep(300);
  check(!(await pg.evaluate(() => document.body.classList.contains('casting'))), 'звук не вернулся на ПК');
});

await scenario('каталог: применить стиль, тему и схему (1.35)', async (pg) => {
  await pg.click('#sidebar [data-view="catalog"]');
  await sleep(600);
  await pg.screenshot({ path: path.join(shots, 'catalog.png'), fullPage: true });
  const kinds = await pg.evaluate(async () => {
    const m = await import('./js/catalog.js'), doc = await (await fetch('data/catalog.json')).json();
    const list = m.readCatalog(doc);
    return { all: doc.items.length, ok: list.length, kinds: [...new Set(list.map((x) => x.kind))].length };
  });
  check(kinds.all === kinds.ok && kinds.kinds === 5, `каталог: ${JSON.stringify(kinds)}`);
  for (const k of ['style', 'player', 'theme', 'flow']) {
    await pg.click('#sidebar [data-view="catalog"]');
    await sleep(150);
    await pg.click(`[data-catk="${k}"]`);
    await sleep(150);
    await pg.click('[data-cat="use"]');
    await sleep(400);
    if (k === 'style' || k === 'player') await pg.click('[data-try="keep"]');
    if (k === 'theme') check(await pg.$('[data-ltab="phone"].on'), 'тема не открылась на вкладке телефона');
    await pg.screenshot({ path: path.join(shots, `catalog-${k}.png`) });
  }
});

await scenario('карточка для сторис: виды, размеры, сохранение (1.35)', async (pg) => {
  await pg.click('.row[data-i="1"]', { button: 'right' });
  await pg.click('#menu .mi:has-text("Карточка для сторис")');
  await sleep(500);
  for (const look of ['glow', 'vinyl', 'poster']) for (const size of ['story', 'square', 'wide']) {
    await pg.click(`[data-npc="cardLook"][data-v="${look}"]`);
    await pg.click(`[data-npc="cardSize"][data-v="${size}"]`);
    await sleep(120);
    fs.writeFileSync(path.join(shots, `card-${look}-${size}.png`), Buffer.from((await pg.evaluate(() => document.querySelector('#npc').toDataURL('image/png'))).split(',')[1], 'base64'));
  }
  await pg.click('#npc-save');
  await pg.waitForFunction(() => window.__glowImage && window.__glowImage.data.length > 10000, null, { timeout: 8000 });
});

await scenario('защита слуха: статистика и настройки (1.35)', async (pg) => {
  await pg.evaluate(async () => {
    const { LS } = await import('./js/state.js'), k = new Date();
    LS.set('hearing', { days: { [`${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, '0')}-${String(k.getDate()).padStart(2, '0')}`]: { e: 1.44, s: 36000 } }, warned: 1 });
  });
  await pg.click('#sidebar [data-view="stats"]');
  await sleep(300);
  check((await pg.textContent('#hear')).includes('90%'), `доза за неделю: ${await pg.textContent('#hear')}`);
  await (await pg.$('#hear')).screenshot({ path: path.join(shots, 'hearing.png') });
});

await scenario('плавные переходы: плеер вырастает из строки, стиль перетекает (1.36)', async (pg) => {
  await pg.evaluate(() => { const n = document.querySelector('#now'); new MutationObserver(() => { if (n.classList.contains('morph')) window.__flew = true; }).observe(n, { attributes: true }); });
  await pg.click('.row[data-i="2"] .r-cover');
  await pg.waitForFunction(() => window.__flew, null, { timeout: 5000 }).catch(() => { throw new Error('обложка не полетела'); });
  await pg.waitForFunction(() => !document.querySelector('#now').classList.contains('morph'), null, { timeout: 10000 }).catch(() => {});
  const s = await pg.evaluate(async () => ({ open: (await import('./js/state.js')).S.nowOpen, morph: document.querySelector('#now').classList.contains('morph') }));
  check(s.open && !s.morph, `переход не закончился: ${JSON.stringify(s)}`);
  await pg.keyboard.press('Escape');
  await sleep(700);
  check(!(await pg.evaluate(async () => (await import('./js/state.js')).S.nowOpen)), 'плеер не закрылся');
  for (const style of ['swiss', 'light', 'aura']) await pg.evaluate(async (id) => {
    const { settings } = await import('./js/state.js');
    settings.style = id; (await import('./js/settings.js')).afterSetting('style');
  }, style);
  await pg.waitForFunction(() => !/\bvt/.test(document.documentElement.className) && document.body.classList.contains('style-aura'), null, { timeout: 15000 }).catch(() => {});
  const end = await pg.evaluate(() => [document.documentElement.className, document.body.classList.contains('style-aura')]);
  check(!/\bvt/.test(end[0]) && end[1], `стиль: ${JSON.stringify(end)}`);
  // Анимации выключены — всё открывается сразу.
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.animations = false; });
  await pg.click('.row[data-i="1"] .r-cover');
  check(await pg.evaluate(async () => (await import('./js/state.js')).S.nowOpen && !document.querySelector('#now').classList.contains('morph')), 'без анимаций переход не нужен');
});

await scenario('живая обложка: слои поверх картинки (1.36)', async (pg) => {
  await pg.click('.row[data-i="1"] .r-cover');
  await pg.waitForSelector('#now-cover .cv-live', { timeout: 5000 });
  await sleep(700);
  await pg.screenshot({ path: path.join(shots, 'livecover.png') });
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.liveCover = false; });
  await sleep(300);
  check(!(await pg.$('#now-cover .cv-live')), 'живая обложка не выключилась');
});

await scenario('наклон за мышью: поворачивается вся обложка с рамкой (1.37.2)', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await pg.keyboard.press('n');
  await sleep(1500);
  const turned = async (x, min) => { await pg.mouse.move(x, 400); return pg.waitForFunction((m) => { const v = parseFloat(document.querySelector('#now-cover').style.getPropertyValue('--tx')); return m < 0 ? v < m : v > m; }, min, { timeout: 12000 }).then(() => true, () => false); };
  for (const [m, min] of [['beat', 2.5], ['parallax', 4], ['breathe', 2.5]]) {
    await pg.evaluate(async (v) => { (await import('./js/state.js')).settings.coverMotion = v; (await import('./js/settings.js')).afterSetting('coverMotion'); }, m);
    check(await turned(40, -min) && await turned(1240, min), `${m}: обложка не поворачивается целиком`);
    check((await pg.$eval('#now-cover', (e) => getComputedStyle(e).transform)).startsWith('matrix3d'), `${m}: нет поворота в объёме`);
    // 1.39.1: квадрат остаётся квадратом — даже в углу экрана стороны отличаются не больше чем на 5 %.
    await pg.mouse.move(1279, 2);
    await sleep(1500);
    const skew = await pg.$eval('#now-cover', (e) => {
      const m = new DOMMatrix(getComputedStyle(e).transform), w = e.offsetWidth / 2, h = e.offsetHeight / 2;
      const q = (x, y) => { const p = m.transformPoint(new DOMPoint(x, y)); return [p.x / p.w, p.y / p.w]; };
      const [a, b, c, d] = [q(-w, -h), q(w, -h), q(w, h), q(-w, h)], l = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]);
      const s = [l(a, b), l(b, c), l(c, d), l(d, a)];
      return Math.max(...s) / Math.min(...s);
    });
    check(skew < 1.05, `${m}: обложку перекосило в ${skew.toFixed(3)} раза`);
  }
});

await scenario('плеер открывается без скачка: обложка долетела и стоит (1.37.2)', async (pg) => {
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.coverMotion = 'none'; (await import('./js/settings.js')).afterSetting('coverMotion'); });
  await pg.dblclick('.row[data-i="0"]');
  for (const how of ['из строки', 'из нижней панели']) {
    // Каждый кадр после посадки: экран на месте и непрозрачен, центр обложки не сдвигается.
    await pg.evaluate(() => {
      const n = document.querySelector('#now'), c = document.querySelector('#now-cover'), out = [];
      let flew = false, till = 0;
      window.__land = new Promise((done) => {
        const f = () => {
          if (n.classList.contains('morph')) flew = true;
          else if (flew) {
            till = till || performance.now() + 900;
            const r = c.getBoundingClientRect(), s = getComputedStyle(n);
            out.push({ y: r.top + r.height / 2, x: r.left + r.width / 2, top: n.getBoundingClientRect().top, o: +s.opacity });
            if (performance.now() > till) { done(out); return; }
          }
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
    });
    await pg.click(how === 'из строки' ? '.row[data-i="2"] .r-cover' : '#pb-cover');
    const land = await Promise.race([pg.evaluate(() => window.__land), new Promise((r) => { setTimeout(r, 15000, []); })]);
    const end = land[land.length - 1];
    check(land.length > 2, `${how}: полёта обложки не было`);
    const off = Math.max(...land.map((r) => Math.hypot(r.x - end.x, r.y - end.y)));
    check(off < 7 && land.every((r) => r.o === 1 && Math.abs(r.top) < 0.5), `${how}: после посадки скачок ${off.toFixed(1)} px, ${JSON.stringify(land.find((r) => r.o < 1 || r.top) || {})}`);
    await pg.keyboard.press('Escape');
    await pg.waitForFunction(() => document.querySelector('#now').classList.contains('hidden'));
  }
});

await scenario('плеер закрывается без скачка и тени: обложка садится ровно в панель (1.38)', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  for (const motion of ['parallax', 'beat', 'breathe']) {
    await pg.evaluate(async (m) => { (await import('./js/state.js')).settings.coverMotion = m; (await import('./js/settings.js')).afterSetting('coverMotion'); }, motion);
    await pg.click('#pb-cover');
    await pg.waitForFunction(() => { const n = document.querySelector('#now').classList; return n.contains('grown') && !n.contains('morph'); });
    await pg.mouse.move(1240, 60); // обложка наклонена за мышью
    await sleep(900);
    const r = await pg.evaluate(async () => {
      const { closeNow } = await import('./js/player.js'), n = document.querySelector('#now'), c = document.querySelector('#now-cover');
      const box = (e) => { const q = e.getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2, q.width]; };
      const w0 = box(c)[2];
      closeNow();
      // Конец полёта: все анимации экрана досматриваем до последнего кадра.
      const an = n.getAnimations({ subtree: true }).filter((a) => a.effect.getTiming().fill === 'forwards');
      an.forEach((a) => { a.pause(); a.currentTime = 0; });
      const start = box(c)[2];
      an.forEach((a) => { a.currentTime = a.effect.getComputedTiming().endTime; });
      const see = (q) => { const e = document.querySelector(q); return e && n.contains(e) ? +getComputedStyle(e).opacity : 0; };
      const out = { w0, start, end: box(c), pb: box(document.querySelector('#pb-cover')), glow: Math.max(see('#lux'), see('#ink')) };
      an.forEach((a) => a.play());
      return out;
    });
    check(Math.abs(r.start - r.w0) < 1.5, `${motion}: рывок в начале, ${r.w0} → ${r.start}`);
    check(r.end.every((v, i) => Math.abs(v - r.pb[i]) < 1), `${motion}: обложка садится мимо, ${r.end} и ${r.pb}`);
    check(r.glow < 0.01, `${motion}: свет экрана плеера не погас, остаётся тень обложки`);
    await pg.waitForFunction(() => document.querySelector('#now').classList.contains('hidden'));
    check(await pg.evaluate(() => !document.querySelector('#now #lux, #now #ink')), `${motion}: свет не вернулся в окно`);
  }
});

await scenario('стена обложек: полотно, полка, порядок (1.36)', async (pg) => {
  await pg.click('#sidebar [data-view="wall"]');
  await pg.waitForFunction(async () => (await import('./js/wall.js')).wallState().loaded >= 5, null, { timeout: 8000 });
  await sleep(1200);
  await pg.screenshot({ path: path.join(shots, 'wall.png') });
  const at = await pg.evaluate(async () => {
    const { W, drawn, originOf } = (await import('./js/wall.js')).wallState();
    const o = originOf(drawn.reduce((a, b) => (Math.hypot(b.x, b.y) < Math.hypot(a.x, a.y) ? b : a)));
    return { ...o, x0: W.x };
  });
  await pg.mouse.click(at.x, at.y);
  await sleep(500);
  check(await pg.evaluate(() => document.querySelector('#wall-info').classList.contains('show') && document.querySelector('#wall-name').textContent), 'альбом не выбрался');
  await pg.mouse.move(at.x, at.y); await pg.mouse.down(); await pg.mouse.move(at.x - 200, at.y, { steps: 5 }); await pg.mouse.up();
  check((await pg.evaluate(async () => (await import('./js/wall.js')).wallState().W.x)) > at.x0 + 0.3, 'стена не поехала за мышью');
  await pg.selectOption('#wall-sort', 'color');
  await sleep(400);
  await pg.click('[data-wall="mode:shelf"]');
  await sleep(1200);
  await pg.screenshot({ path: path.join(shots, 'wall-shelf.png') });
  await pg.click('[data-wall="open"]');
  await sleep(600);
  check(await pg.$('.vh-cover'), 'альбом не открылся');
  await pg.click('#sidebar [data-view="wall"]');
  await sleep(600);
  await pg.click('[data-wall="play"]');
  await sleep(700);
  check(await pg.evaluate(async () => { const m = await import('./js/state.js'); return m.S.nowOpen && !!m.curTrack(); }), 'альбом не заиграл с полки');
});

await scenario('погода и сезон: город, снег, дождь (1.36)', async (pg) => {
  check(!(await pg.$('#wx canvas')) || await pg.evaluate(async () => (await import('./js/state.js')).settings.weather === 'off'), 'погода включилась сама');
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-setpage="weather"]');
  await pg.selectOption('[data-set="weather"]', 'auto');
  await pg.fill('#wx-city', 'Пермь');
  await pg.click('[data-cmd="wx-city"]');
  await pg.click('#menu .mi');
  await sleep(500);
  check((await pg.textContent('#wx-state')).includes('Пермь: снег, -6°'), `погода: ${await pg.textContent('#wx-state')}`);
  check(await pg.evaluate(() => window.__glowWx.lat === 58.01), 'не те координаты');
  await pg.click('#sidebar [data-view="tracks"]');
  await sleep(1500);
  await pg.screenshot({ path: path.join(shots, 'weather-snow.png') });
  for (const w of ['rain', 'storm', 'leaves', 'petals', 'summer', 'fog', 'season', 'off']) {
    await pg.evaluate(async (v) => { (await import('./js/state.js')).settings.weather = v; (await import('./js/weather.js')).applyWeather(); }, w);
    await sleep(250);
  }
});

await scenario('подпись под текстом не ложится на кнопки плеера (1.36)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await pg.keyboard.press('n');
  await pg.waitForSelector('.ly-source', { timeout: 5000 });
  await sleep(700);
  for (const [width, height] of [[960, 600], [1280, 800], [1920, 1080]]) {
    await pg.setViewportSize({ width, height });
    for (const lay of ['side', 'center', 'stage', 'cinema', 'magazine', 'deck']) {
      const d = await pg.evaluate((l) => {
        document.body.dataset.layout = l;
        const y = (q) => document.querySelector(q).getBoundingClientRect();
        return { over: y('.ly-source').bottom - y('.now-bottom').top, text: y('#ly').height };
      }, lay);
      if (width === 960) await pg.screenshot({ path: path.join(shots, `ly-${lay}.png`) });
      check(d.over <= 1 && d.text > 60, `${lay} ${width}×${height}: ${JSON.stringify(d)}`);
    }
  }
}, { init: `sessionStorage.setItem('fakeLyrics', '1')` });

await scenario('кинотекст: у каждого стиля свой характер (1.36)', async (pg) => {
  const no = await pg.evaluate(async () => {
    const { STYLE_CHAR } = await import('./js/kinetic.js'), { STYLES } = await import('./js/theme.js');
    return Object.keys(STYLES).filter((k) => !STYLES[k].user && !k.startsWith('__') && !STYLE_CHAR[k]);
  });
  check(!no.length, `стили без характера: ${no}`);
  await pg.click('.row[data-i="0"] .r-cover');
  await sleep(700);
  await pg.keyboard.press('t');
  await pg.waitForSelector('#kino .k-line .kw.in', { timeout: 5000 });
  await sleep(500);
  await pg.screenshot({ path: path.join(shots, 'kino.png') });
  check(await pg.evaluate(() => [...document.querySelectorAll('#kino .k-line')].pop().getBoundingClientRect().width <= innerWidth), 'строка шире экрана');
  await pg.keyboard.press('Escape');
  await sleep(200);
  const s = await pg.evaluate(async () => [(await import('./js/kinetic.js')).kinoOn(), (await import('./js/state.js')).S.nowOpen]);
  check(!s[0] && s[1], `Esc должен закрыть только кинотекст: ${s}`);
});

// ---------- 1.37 «Свет и материал» ----------

await scenario('единый свет: кнопки ловят цвет обложки, выключатель гасит (1.37)', async (pg) => {
  check(!(await pg.$('#lux')), 'свет горит без музыки');
  await pg.dblclick('.row[data-i="0"]');
  await pg.waitForSelector('#playerbar > #lux', { state: 'attached', timeout: 5000 });
  await sleep(1500);
  const lit = await pg.evaluate(() => [...document.querySelectorAll('.lt')].map((e) => +e.style.getPropertyValue('--li')));
  check(lit.length > 2 && Math.max(...lit) > 0.1, `никто не освещён: ${lit}`);
  await pg.screenshot({ path: path.join(shots, 'light.png') });
  await pg.keyboard.press('n');
  await sleep(1200);
  check(await pg.$('#now > #lux'), 'свет не перешёл на экран плеера');
  await pg.keyboard.press('Escape');
  await sleep(600);
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-setpage="light"]');
  await pg.click('[data-toggle="unilight"]');
  await sleep(300);
  check(!(await pg.$('#lux')) && !(await pg.evaluate(() => document.body.classList.contains('lit'))), 'свет не выключился');
});

await scenario('настоящее стекло: где подходит стилю, везде, выключено (1.37)', async (pg) => {
  const st = () => pg.evaluate(() => { const b = document.querySelector('#playerbar'); return { on: document.body.classList.contains('rglass'), lens: b.style.getPropertyValue('--lens'), bg: getComputedStyle(b).backdropFilter }; });
  let s = await st();
  check(s.on && /url\(/.test(s.lens) && /url\(/.test(s.bg), `у Aura нет стекла: ${JSON.stringify(s)}`);
  await pg.mouse.move(640, 760);
  await sleep(300);
  check(+(await pg.evaluate(() => getComputedStyle(document.querySelector('#playerbar')).getPropertyValue('--gk'))) > 0.3, 'блик не пошёл за мышью');
  const set = (k, v) => pg.evaluate(async ([a, b]) => { (await import('./js/state.js')).settings[a] = b; (await import('./js/settings.js')).afterSetting(a); }, [k, v]);
  await set('style', 'paper'); await sleep(1500);
  check(!(await st()).on, 'Paper должен остаться бумагой');
  await set('realGlass', 'all'); await sleep(200);
  check((await st()).on, '«Во всех стилях» не включилось');
  await set('realGlass', 'off'); await sleep(200);
  s = await st();
  check(!s.on && !/url\(/.test(s.bg), 'стекло не выключилось');
});

await scenario('живая краска: в окне, на экране плеера, выключается (1.37)', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await pg.waitForSelector('#ink', { state: 'attached', timeout: 5000 });
  await pg.keyboard.press('n');
  await sleep(1500);
  check(await pg.$('#now > #ink'), 'краска не на экране плеера');
  const set = (v) => pg.evaluate(async (b) => { (await import('./js/state.js')).settings.ink = b; (await import('./js/settings.js')).afterSetting('ink'); }, v);
  await set('off'); await sleep(200);
  check(!(await pg.$('#ink')), 'краска не выключилась');
  await set('now'); await sleep(200);
  check(await pg.$('#now > #ink'), '«Только экран плеера» не работает');
  await pg.keyboard.press('Escape'); await sleep(700);
  check(!(await pg.$('#ink')), 'краска осталась в окне');
});

await scenario('свет и краска не оставляют следов: меню, закрытый плеер (1.37.1)', async (pg) => {
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.style = 'noir'; (await import('./js/settings.js')).afterSetting('style'); });
  await sleep(1500);
  await pg.dblclick('.row[data-i="0"]');
  await sleep(800);
  for (const v of ['albums', 'folders', 'stats', 'settings', 'tracks']) { await pg.click(`#sidebar [data-view="${v}"]`); await sleep(250); }
  await sleep(900);
  const lit = await pg.$$eval('#sidebar .nav', (els) => els.filter((e) => e.classList.contains('lt') || (!e.classList.contains('active') && !e.matches(':hover') && getComputedStyle(e).boxShadow !== 'none')).map((e) => e.dataset.view));
  check(lit.join() === 'tracks', `рамки остались у пунктов: ${lit}`);
  // Краска экрана плеера не переезжает в окно: сразу после закрытия вода чистая.
  const dye = await pg.evaluate(async () => {
    const { I, step } = (await import('./js/ink.js')).inkState(), p = await import('./js/player.js');
    const sum = () => { const gl = I.gl, d = new Float32Array(I.dye.a.w * I.dye.a.h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, I.dye.a.fb); gl.readPixels(0, 0, I.dye.a.w, I.dye.a.h, gl.RGBA, gl.FLOAT, d); return d.reduce((a, b) => a + b, 0); };
    p.openNow(); await new Promise((r) => setTimeout(r, 900));
    for (let i = 0; i < 40; i++) step(0.033, { level: 0.4 }, true);
    const was = sum(); p.closeNow();
    // 1.38: краска гаснет вместе с улетающим экраном, вода чистая сразу, как он закрылся.
    const n = document.querySelector('#now');
    await new Promise((done) => { const mo = new MutationObserver(() => { if (n.classList.contains('hidden')) { mo.disconnect(); done(); } }); mo.observe(n, { attributes: true }); });
    // Слабая видеокарта (сервер тестов): краска в окне выключена, холст снят, и следу взяться неоткуда.
    return [was, I.cv.isConnected ? sum() : 0];
  });
  check(dye[0] > 100 && dye[1] < dye[0] * 0.2, `силуэт обложки остался в окне: ${dye}`);
});

await scenario('обложка из частиц: рассыпается и собирается, следов не остаётся (1.37)', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await pg.keyboard.press('n');
  await sleep(1300);
  await pg.evaluate(async () => { const { playTracks } = await import('./js/player.js'), { S } = await import('./js/state.js'); playTracks(S.tracks.filter((t) => t.album === 'Prism'), 0); });
  await pg.waitForSelector('.cv-dust', { state: 'attached', timeout: 5000 });
  await pg.waitForFunction(() => !document.querySelector('.cv-dust') && !document.querySelector('.cv-wait'), null, { timeout: 12000 });
  await sleep(300);
  const n = await pg.evaluate(() => { const im = [...document.querySelectorAll('#now-cover > img')]; return { n: im.length, vis: im.every((i) => getComputedStyle(i).visibility === 'visible' && +getComputedStyle(i).opacity > 0.9) }; });
  check(n.n === 1 && n.vis, `обложка после полёта: ${JSON.stringify(n)}`);
});

await scenario('анимированная обложка: треку, альбому и обратно (1.37)', async (pg) => {
  const row = '.row[data-i="0"]';
  await pg.dblclick(row);
  await pg.click(row, { button: 'right' });
  await pg.hover('#menu .submenu:has([data-m="mo-track"])');
  await pg.click('[data-m="mo-track"]');
  await pg.waitForSelector('#pb-cover > .cv-motion.ready video', { state: 'attached', timeout: 8000 });
  await pg.keyboard.press('n');
  await sleep(1500);
  check(await pg.$('#now-cover > .cv-motion.ready'), 'анимация не перешла на экран плеера');
  await pg.screenshot({ path: path.join(shots, 'motion.png') });
  // Цикл: у ролика 6 секунд, после конца играет второй плеер.
  const t0 = await pg.evaluate(async () => { const { M } = { M: (await import('./js/motion.js')).motionState() }; const v = M.el.querySelector('video'); v.currentTime = v.duration - 0.5; return v.duration; });
  await sleep(1500);
  check(await pg.evaluate(() => [...document.querySelectorAll('.cv-motion video')].some((v) => !v.paused && v.currentTime < 3)), `цикл оборвался (${t0} с)`);
  await pg.keyboard.press('Escape'); await sleep(700);
  await pg.click(row, { button: 'right' });
  await pg.hover('#menu .submenu:has([data-m="mo-off"])');
  await pg.click('[data-m="mo-off"]');
  await sleep(300);
  check(!(await pg.$('.cv-motion')), 'анимация не убралась');
  await pg.click('#sidebar [data-view="albums"]');
  await pg.click('[data-go="album"]', { button: 'right' });
  await pg.hover('#menu .submenu:has([data-m="mo-album"])');
  await pg.click('[data-m="mo-album"]');
  await sleep(200);
  check(await pg.evaluate(async () => Object.keys((await import('./js/state.js')).meta.motion).some((k) => k.startsWith('al:'))), 'альбом не запомнил обложку');
});

await scenario('сюрприз к празднику появляется в свои дни (1.37)', async (pg) => {
  const days = await pg.evaluate(async () => {
    const m = await import('./js/newyear.js'), { settings } = await import('./js/state.js'), D = window.Date, out = [];
    for (const iso of ['2026-12-25T12:00:00', '2026-07-01T12:00:00']) {
      const at = new D(iso).getTime();
      window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(at); } static now() { return at; } };
      m.applyHoliday(); out.push(!!(document.querySelector('#ny') || {}).offsetWidth);
    }
    window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super('2026-12-25T12:00:00'); } };
    settings.holiday = false; m.applyHoliday(); out.push(!!(document.querySelector('#ny') || {}).offsetWidth);
    window.Date = D;
    return out;
  });
  check(days.join() === 'true,false,false', `гирлянда: ${days}`);
});

await scenario('караоке: модель, голос, только голос, подготовка (1.38)', async (pg) => {
  await pg.dblclick('.row[data-i="2"]');
  await sleep(300);
  await pg.click('#b-karaoke');
  await pg.waitForSelector('#kar.in');
  await pg.click('[data-kar="get"]');
  await pg.waitForSelector('[data-kar="get"]', { state: 'detached', timeout: 5000 });
  await pg.click('[data-kar="toggle"]');
  const cur = await pg.evaluate(async () => (await import('./js/state.js')).engine.track.path);
  let w = await pg.evaluate(() => ({ set: window.__glowKar, want: window.__glowWant.at(-1) }));
  check(w.set.on && w.set.voice === 0 && w.want.paths[0] === cur && w.want.paths.length === 2, `не то ушло в ядро: ${JSON.stringify(w)}`);
  const h0 = await pg.evaluate(() => document.querySelector('#kar').offsetHeight);
  await pg.evaluate((path) => window.__glowEmit('karaoke-progress', { path, done: 3, total: 10, gpu: true, speed: 14 }), cur);
  check(/30% · видеокарта/.test(await pg.textContent('[data-kar-st]')), 'не видно, сколько готово');
  await pg.screenshot({ path: path.join(shots, 'karaoke.png') });
  check(h0 === await pg.evaluate(() => document.querySelector('#kar').offsetHeight), 'панель дёргается от текста');
  // Первый кусок посчитан, но участок ещё не готов: полоска уже не на нуле (1.39.2).
  await pg.evaluate((path) => window.__glowEmit('karaoke-progress', { path, done: 0, total: 50, gpu: true, speed: 0.5, part: true }), cur);
  check(/1% · видеокарта · осталось около 7 мин/.test(await pg.textContent('[data-kar-st]')), `первый кусок не виден: ${await pg.textContent('[data-kar-st]')}`);
  check(h0 === await pg.evaluate(() => document.querySelector('#kar').offsetHeight), 'панель дёргается от времени');
  // Видеокарта отказала: видно в панели и в настройках, есть «Попробовать снова» (1.38.2).
  await pg.evaluate((path) => { sessionStorage.setItem('karGpuErr', 'не хватило видеопамяти (8007000E)'); window.__glowEmit('karaoke-progress', { path, done: 3, total: 10, gpu: false, speed: 0.5 }); }, cur);
  await pg.waitForFunction(() => /30% · видеокарта отказала/.test(document.querySelector('[data-kar-st]').textContent));
  await pg.screenshot({ path: path.join(shots, 'karaoke-gpu.png') });
  // Быстрая модель (2.5.1): своя загрузка, песня считается заново, точная остаётся на месте.
  await pg.click('[data-kar="q:fast"]');
  check(await pg.evaluate(() => window.__glowKar.fast === true), 'ядро не узнало про быструю модель');
  check(/59 МБ/.test(await pg.textContent('[data-kar-dl]')), 'не предлагает скачать быструю модель');
  await pg.screenshot({ path: path.join(shots, 'karaoke-fast.png') });
  await pg.click('[data-kar="get"]');
  await pg.waitForSelector('[data-kar="get"]', { state: 'detached', timeout: 5000 });
  check(/Готовлю нейросеть/.test(await pg.textContent('[data-kar-st]')), 'старый счёт не сброшен');
  await pg.screenshot({ path: path.join(shots, 'karaoke-fast-ready.png') });
  await pg.click('[data-kar="q:kim"]');
  check(await pg.evaluate(() => window.__glowKar.fast === false && !document.querySelector('[data-kar="get"]')), 'точная модель не вернулась');
  await pg.click('[data-kar="m:solo"]');
  check(await pg.evaluate(() => window.__glowKar.solo === true), 'только голос не включился');
  await pg.click('[data-kar="m:low"]');
  check(await pg.evaluate(() => window.__glowKar.solo === false && window.__glowKar.voice === 0.25), 'голос после «только голос» не вернулся к 25%');
  await pg.keyboard.press('Escape');
  check(!(await pg.$('#kar')), 'Esc не закрыл панель');
  await pg.keyboard.press('k');
  check(await pg.evaluate(() => window.__glowKar.on === false && !document.querySelector('#b-karaoke.on')), 'K не выключил караоке');
  await pg.click('.row[data-i="4"]', { button: 'right' });
  await pg.click('[data-m="kar-prep"]');
  await sleep(150);
  check(await pg.evaluate(() => window.__glowWant.at(-1).later.length === 1), 'подготовка заранее не ушла в ядро');
  // Выключить можно из меню любой песни и правой кнопкой по микрофону (2.2.3).
  await pg.click('.row[data-i="3"]', { button: 'right' });
  await pg.click('[data-m="kar-off"]');
  await pg.click('#b-karaoke', { button: 'right' });
  check(await pg.evaluate(() => window.__glowKar.on === true), 'правая кнопка по микрофону не включила караоке');
  await pg.click('.row[data-i="4"]', { button: 'right' });
  await pg.click('[data-m="kar-off"]');
  check(await pg.evaluate(() => window.__glowKar.on === false), 'караоке не выключилось из меню песни');
  await pg.click('.row[data-i="4"]', { button: 'right' });
  check(!(await pg.$('[data-m="kar-off"]')), 'выключатель остался в меню, хотя караоке выключено');
  await pg.keyboard.press('Escape');
  await pg.click('#sidebar .nav[data-view="settings"]');
  await pg.click('[data-settab="player"]');
  await pg.click('[data-setpage="karaoke"]');
  await pg.waitForFunction(() => /Причина: не хватило видеопамяти/.test((document.querySelector('#kar-gpu') || {}).textContent || ''));
  await pg.evaluate(() => { document.querySelector('#kar-gpu').scrollIntoView({ block: 'center' }); });
  await pg.screenshot({ path: path.join(shots, 'karaoke-set.png') });
  await pg.evaluate(() => { sessionStorage.removeItem('karGpuErr'); document.querySelector('#kar-gpu-b').click(); });
  await pg.waitForFunction(() => /в разы быстрее/.test(document.querySelector('#kar-gpu').textContent) && document.querySelector('#kar-gpu-b').style.display === 'none');
  await pg.selectOption('[data-set="karModel"]', 'fast');
  check(await pg.evaluate(() => window.__glowKar.fast === true), 'выбор модели в настройках не дошёл до ядра');
  await pg.click('[data-settab="extra"]');
  await pg.click('[data-setpage="karmodel"]');
  await pg.waitForFunction(() => /Скачана, 59 МБ/.test((document.querySelector('#kar-m-fast') || {}).textContent || ''));
  await pg.screenshot({ path: path.join(shots, 'karaoke-models.png') });
  await pg.click('#kar-b-fast');
  await pg.waitForFunction(() => /Не скачана, 59 МБ/.test(document.querySelector('#kar-m-fast').textContent) && /Скачана, 913/.test(document.querySelector('#kar-m-kim').textContent));
}, { init: "sessionStorage.setItem('core', '1');" });

await scenario('плавная прокрутка колесом и мягкое закрытие окон (1.39.3)', async (pg) => {
  // Библиотека длиннее экрана: строки повторяем.
  await pg.setViewportSize({ width: 1100, height: 420 });
  await sleep(300);
  const box = await pg.evaluate(() => { const r = document.querySelector('#content').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await pg.mouse.move(...box);
  const roll = async (n) => {
    await pg.evaluate(() => {
      const c = document.querySelector('#content'); window.__ys = [c.scrollTop]; window.__rec = true;
      window.__keep = [...document.querySelectorAll('.vlist .row')];
      const f = () => { if (!window.__rec) return; window.__ys.push(c.scrollTop); requestAnimationFrame(f); };
      requestAnimationFrame(f);
    });
    for (let i = 0; i < Math.abs(n); i++) await pg.mouse.wheel(0, n > 0 ? 100 : -100);
    // Ждём, пока список остановится: под нагрузкой кадры идут реже.
    await sleep(400);
    await pg.waitForFunction(() => { const y = window.__ys; return y.length > 12 && y.slice(-8).every((v) => v === y.at(-1)); }, null, { timeout: 5000 });
    return pg.evaluate(() => { window.__rec = false; return { ys: window.__ys, kept: window.__keep.filter((r) => r.isConnected).length, rows: document.querySelectorAll('.vlist .row').length, max: document.querySelector('#content').scrollHeight - document.querySelector('#content').clientHeight }; });
  };
  const a = await roll(1);
  const goal = Math.min(100, a.max), diffs = a.ys.slice(1).map((y, i) => y - a.ys[i]);
  check(a.max > 60, `список не длиннее окна: ${a.max}`);
  check(Math.abs(a.ys.at(-1) - goal) <= 1, `доехал до ${a.ys.at(-1)}, а надо ${goal}`);
  check(diffs.every((d) => d >= 0) && diffs.filter((d) => d > 0).length >= 4, `прокрутка рывком: ${a.ys.slice(0, 14)}`);
  check(a.kept > 0, 'строки перерисованы все разом');
  const b = await roll(-3);
  check(b.ys.at(-1) === 0, `вверх не доехал: ${b.ys.at(-1)}`);
  // Порядок строк после прокрутки туда и обратно не сбился.
  check(await pg.evaluate(() => { const v = [...document.querySelectorAll('.vlist .row')].map((r) => +r.dataset.i); return v.length > 3 && v.every((x, i) => x === i + v[0]); }), 'строки перепутались');
  // Выключенная настройка возвращает обычную прокрутку.
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.smoothScroll = false; });
  const c = await roll(1);
  check(Math.abs(c.ys.at(-1) - goal) <= 1, 'без плавности не прокрутилось');
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.smoothScroll = true; });
  // Окно гаснет, но для Glow оно уже закрыто; новое открывается сразу.
  await pg.keyboard.press('Control+k');
  await pg.waitForSelector('.pal');
  await pg.keyboard.press('Escape');
  check(await pg.evaluate(async () => !(await import('./js/dialogs.js')).topModal()), 'закрытое окно считается открытым');
  await pg.keyboard.press('Control+k');
  check(await pg.evaluate(() => document.querySelector('#pal-in') === document.activeElement), 'новое окно не получило курсор');
  await pg.keyboard.press('Escape');
  await sleep(350);
  check(!(await pg.$('.modal-back')), 'погасшее окно осталось');
});

await scenario('сетка альбомов: в разметке только видимое, прокрутка без сдвигов (1.39.4)', async (pg) => {
  const r = await pg.evaluate(async () => {
    const st = await import('./js/state.js'), v = await import('./js/views.js'), { S } = st, c = document.querySelector('#content');
    const base = S.tracks[0];
    st.setLibrary(Array.from({ length: 1500 }, (_, i) => ({ ...base, path: `D:/m/${i}.flac`, title: `Песня ${i}`, artist: `Артист ${i}`, album_artist: `Артист ${i}`, album: `Альбом ${String(i).padStart(4, '0')}`, folder: `D:/m/${i}` })));
    const frame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok)));
    const out = [];
    const look = async (tag) => {
      await frame(); await frame();
      const g = c.querySelector('.grid, .list-rows'), box = c.getBoundingClientRect();
      const cards = [...g.children].map((el) => ({ k: el.dataset.key, r: el.getBoundingClientRect() }));
      // Экран закрыт карточками сверху донизу, порядок верный.
      const top = Math.min(...cards.map((x) => x.r.top)), bot = Math.max(...cards.map((x) => x.r.bottom));
      const all = S.view.name === 'albums' ? S.albums.map((a) => a.key) : S.view.name === 'artists' ? S.artists.map((a) => a.name) : S.folders.map((x) => x.path);
      const k0 = all.indexOf(cards[0].k);
      out.push({ tag, n: cards.length, full: (c.scrollTop < 200 || top <= box.top) && (c.scrollTop > c.scrollHeight - c.clientHeight - 200 || bot >= box.bottom), order: cards.every((x, i) => x.k === all[k0 + i]), h: c.scrollHeight });
    };
    for (const name of ['albums', 'artists', 'folders']) {
      v.go(name); await look(name);
      const h = c.scrollHeight;
      for (const p of [0.13, 0.5, 0.51, 1, 0.3]) { c.scrollTop = p * (h - c.clientHeight); await look(`${name} ${p}`); }
      if (Math.abs(c.scrollHeight - h) > 1) out.push({ tag: `${name}: высота ${h} → ${c.scrollHeight}`, n: 0 });
      // Последняя карточка достижима.
      c.scrollTop = 1e9; await look(`${name} конец`);
      const all = name === 'albums' ? S.albums.at(-1).key : name === 'artists' ? S.artists.at(-1).name : S.folders.at(-1).path;
      if (c.querySelector('.grid, .list-rows').lastElementChild.dataset.key !== all) out.push({ tag: `${name}: нет последней`, n: 0 });
    }
    // Соседние положения: карточка едет ровно на величину прокрутки, без рывков при смене рядов.
    v.go('albums'); await new Promise((ok) => setTimeout(ok, 500)); c.scrollTop = 3000; await frame(); await frame();
    let jump = 0;
    for (let q = 0; q < 60; q++) {
      const el = [...c.querySelectorAll('.card')].find((x) => x.getBoundingClientRect().top > 100), a = el.getBoundingClientRect().top;
      c.scrollTop += 37; await frame();
      jump = Math.max(jump, Math.abs(a - 37 - el.getBoundingClientRect().top));
    }
    // Другой вид карточек и ширина: сетка пересчитывается сама.
    for (const lib of ['list', 'poster', 'shelf', 'cards']) { document.body.dataset.lib = lib; await frame(); await look(`вид ${lib}`); }
    return { out, jump };
  });
  for (const x of r.out) check(x.n > 0 && x.n < 260 && x.full && x.order, `сетка: ${JSON.stringify(x)}`);
  check(r.jump < 1, `карточки дёргаются при прокрутке на ${r.jump}`);
  await pg.setViewportSize({ width: 900, height: 700 });
  await sleep(200);
  check(await pg.evaluate(() => { const c = document.querySelector('#content'), b = c.getBoundingClientRect(), k = [...c.querySelectorAll('.card')].map((x) => x.getBoundingClientRect()); return Math.min(...k.map((x) => x.top)) <= b.top && Math.max(...k.map((x) => x.bottom)) >= b.bottom; }), 'после смены ширины видна пустота');
});

await scenario('повторное сканирование не трогает экран, изменения не мигают обложками (1.39.4)', async (pg) => {
  const r = await pg.evaluate(async () => {
    const lib = await import('./js/library.js'), { S, settings } = await import('./js/state.js'), v = await import('./js/views.js');
    if (!settings.folders.length) settings.folders.push('D:/Music');
    await new Promise((ok) => setTimeout(ok, 700));
    const invoke = window.__TAURI__.core.invoke;
    let answer = null;
    window.__TAURI__.core.invoke = (cmd, a) => (cmd === 'scan_library' ? Promise.resolve(answer) : invoke(cmd, a));
    v.go('tracks');
    const plain = () => S.tracks.map((t) => { const x = { ...t }; for (const k in x) if (k[0] === '_') delete x[k]; return x; });
    const row = document.querySelector('#content .row');
    answer = plain();
    await lib.scan(true);
    const kept = row.isConnected;
    // Один трек сменил название: строка новая, обложки соседей — те же элементы.
    await Promise.all([...document.querySelectorAll('#content .row img')].map((m) => m.decode().catch(() => {})));
    const pics = [...document.querySelectorAll('#content .row img')].filter((m) => m.complete && m.naturalWidth);
    answer = plain(); answer[0].title = 'Новое имя';
    await lib.scan(true);
    return { kept, scanning: S.scanning, shown: document.querySelector('#content').textContent.includes('Новое имя'), pics: pics.length, same: pics.filter((m) => m.isConnected).length };
  });
  check(r.kept, 'раздел перерисован, хотя ничего не изменилось');
  check(!r.scanning, 'сканирование не закончилось');
  check(r.shown, 'новое название не показано');
  // Переименованный трек мог уйти за край списка.
  check(r.pics > 5 && r.same >= r.pics - 1, `обложки созданы заново: ${r.same} из ${r.pics}`);
});

await scenario('очередь: перенос мышью, удаление и смена трека без перерисовки (1.39.4)', async (pg) => {
  await pg.evaluate(async () => {
    const { S } = await import('./js/state.js'), p = await import('./js/player.js');
    const l = []; while (l.length < 14) l.push(...S.tracks); // с повторами: одинаковые треки не путаются
    p.playTracks(l.slice(0, 14), 0); p.toggleQueue(true);
  });
  await sleep(500);
  // Тестовая песня длится 12 секунд: на медленной машине она успевала кончиться сама посреди проверки.
  await pg.evaluate(async () => { (await import('./js/state.js')).engine.pause(); });
  const names = () => pg.evaluate(async () => { const { S } = await import('./js/state.js'); return { q: [...S.queue], dom: [...document.querySelectorAll('#queue-list .q-item')].map((x) => +x.dataset.qi), qi: S.qi }; });
  const at = (i) => pg.evaluate((i) => { const r = document.querySelector(`#queue-list [data-qi="${i}"]`).getBoundingClientRect(); return [r.left + 90, r.top + r.height / 2, r.height]; }, i);
  const a = await names();
  await pg.evaluate(() => { [...document.querySelectorAll('#queue-list .q-item')].forEach((x, i) => { x.__n = i; }); });
  const [x, y, h] = await at(2);
  await pg.mouse.move(x, y); await pg.mouse.down();
  await pg.mouse.move(x, y + 10); await pg.mouse.move(x, y + h * 3, { steps: 6 });
  await sleep(300);
  // Строки раздвинулись: 3, 4 и 5 поднялись на место перетаскиваемой.
  const up = await at(3);
  check(Math.abs(up[1] - y) < 2, `соседи не раздвинулись: ${up[1]} вместо ${y}`);
  await pg.mouse.up();
  await sleep(350);
  const b = await names(), want = [...a.q]; want.splice(5, 0, want.splice(2, 1)[0]);
  check(b.q.join() === want.join(), 'после переноса порядок не тот');
  check(b.qi === a.qi, 'перенос включил другой трек');
  check(b.dom.every((v, i) => v === i), `номера строк сбились: ${b.dom}`);
  check(await pg.evaluate(() => [...document.querySelectorAll('#queue-list .q-item')].map((e) => e.__n).join() === '0,1,3,4,5,2,6,7,8,9,10,11,12,13'), 'строки созданы заново, а не переставлены');
  check(await pg.evaluate(() => [...document.querySelectorAll('#queue-list .q-item')].every((e) => !e.style.transform)), 'остался сдвиг строк');
  // Escape отменяет перенос.
  const p2 = await at(4);
  await pg.mouse.move(p2[0], p2[1]); await pg.mouse.down(); await pg.mouse.move(p2[0], p2[1] - 80, { steps: 4 });
  await pg.keyboard.press('Escape'); await pg.mouse.up(); await sleep(300);
  check((await names()).q.join() === want.join(), 'Escape не отменил перенос');
  // Удаление: нижние строки съезжают, а не прыгают.
  const jump = await pg.evaluate(async () => {
    document.querySelector('#queue-list').scrollTop = 0;
    const el = document.querySelector('#queue-list [data-qi="5"]'), t0 = el.getBoundingClientRect().top;
    document.querySelector('#queue-list [data-qx="3"]').click();
    const now = el.getBoundingClientRect().top;
    await Promise.all(el.getAnimations().map((x) => x.finished)); // под нагрузкой кадры идут реже
    return [t0 - now, t0 - el.getBoundingClientRect().top, el.dataset.qi];
  });
  check(Math.abs(jump[0]) < 3 && jump[1] > 30 && jump[2] === '4', `удаление рывком: ${jump}`);
  // Следующий трек: строки те же, «Сейчас» сменилось.
  await pg.evaluate(async () => { (await import('./js/player.js')).next(); });
  await sleep(400);
  const c = await names();
  check(c.qi === 1 && c.dom[0] === 1 && c.dom.length === c.q.length - 1, `после смены трека: ${JSON.stringify(c.dom)}`);
  // Щелчок по строке по-прежнему включает трек.
  const p3 = await at(3);
  await pg.mouse.click(p3[0], p3[1]); await sleep(300);
  check((await names()).qi === 3, 'щелчок по строке не включил трек');
});

await scenario('перетаскивание треков и «Отменить» (1.39.5)', async (pg) => {
  const st = (f) => pg.evaluate(f);
  const settle = () => pg.waitForFunction(() => !document.querySelector('.drag-ghost'), null, { timeout: 5000 });
  await st(async () => {
    const { S, meta, saveMeta } = await import('./js/state.js'), side = await import('./js/sidebar.js'), p = await import('./js/player.js');
    meta.playlists.push({ id: 'pA', name: 'Дорога', tracks: [], created: 1 }); saveMeta(); side.renderPlaylists();
    p.playTracks(S.tracks.slice(0, 4), 0); p.toggleQueue(true);
    document.querySelector('#pl-list').scrollIntoView({ block: 'center' });
  });
  await sleep(400);
  const mid = async (sel) => { await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'nearest' }), sel); const r = await (await pg.$(sel)).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const drag = async (from, to, { drop = true } = {}) => {
    const a = await mid(from);
    await pg.mouse.move(...a); await pg.mouse.down(); await pg.mouse.move(a[0] + 12, a[1] + 4);
    const b = typeof to === 'string' ? await mid(to) : to;
    await pg.mouse.move(...b, { steps: 5 });
    await pg.waitForFunction(() => document.querySelector('.drag-ghost.ok, .nav-e.drag-over'), null, { timeout: 3000 }).catch(() => {});
    const seen = await st(() => ({ ghost: !!document.querySelector('.drag-ghost.ok'), hint: (document.querySelector('.drag-ghost .r-sub') || {}).textContent, hot: !!document.querySelector('.drop-hot') }));
    if (drop) { await pg.mouse.up(); await settle(); }
    return seen;
  };
  // В плейлист: подсветка, подпись, трек добавлен, выбранный раздел не сменился.
  const v0 = await st(async () => (await import('./js/state.js')).S.view.name);
  const a = await drag('.row[data-i="3"] .r-title', '#pl-list .nav[data-param="pA"]');
  check(a.ghost && a.hot && a.hint.includes('Дорога'), `нет подсказки над плейлистом: ${JSON.stringify(a)}`);
  const pl = () => st(async () => (await import('./js/state.js')).meta.playlists.find((p) => p.id === 'pA').tracks.length);
  check(await pl() === 1, 'трек не попал в плейлист');
  check(await st(async () => (await import('./js/state.js')).S.view.name) === v0, 'отпускание открыло плейлист');
  await pg.click('.toast-undo');
  check(await pl() === 0, '«Отменить» не убрало добавленное');
  // В очередь между строками.
  const spot = await st(() => { const r = document.querySelector('#queue-list [data-qi="2"]').getBoundingClientRect(); return [r.left + 100, r.top + 4]; });
  const want = await st(async () => { const { S } = await import('./js/state.js'); const q = [...S.queue]; q.splice(2, 0, S.viewList[4].path); return q.join(); });
  await drag('.row[data-i="4"] .r-title', spot);
  const q = () => st(async () => (await import('./js/state.js')).S.queue.join());
  check(await q() === want, 'трек встал не на то место очереди');
  await pg.waitForFunction(() => [...document.querySelectorAll('#queue-list .q-item')].every((e) => !e.style.transform), null, { timeout: 3000 });
  // Esc: ничего не изменилось.
  await drag('.row[data-i="3"] .r-title', '#pl-list .nav[data-param="pA"]', { drop: false });
  await pg.keyboard.press('Escape'); await pg.mouse.up(); await settle();
  check(await pl() === 0 && !(await pg.$('.drop-hot')), 'Esc не отменил перенос');
  // Удаление из очереди и Ctrl+Z.
  await st(() => document.querySelector('#queue-list [data-qx="2"]').click());
  check(await q() !== want, 'трек не убран из очереди');
  await pg.keyboard.press('Control+z');
  check(await q() === want, 'Ctrl+Z не вернул трек в очередь');
  await pg.click('#queue-clear');
  check(await q() !== want, 'очередь не очистилась');
  await pg.click('.toast-undo');
  check(await q() === want, 'очищенная очередь не вернулась');
  // Удаление из плейлиста возвращается на прежнее место.
  await st(async () => { const { S, meta } = await import('./js/state.js'); meta.playlists.find((p) => p.id === 'pA').tracks = S.tracks.slice(0, 4).map((t) => t.path); (await import('./js/views.js')).go('playlist', 'pA'); });
  const was = await st(async () => (await import('./js/state.js')).meta.playlists.find((p) => p.id === 'pA').tracks.join());
  await pg.click('.row[data-i="1"] .r-title', { button: 'right' });
  await pg.click('[data-m="pl-remove"]');
  check(await pl() === 3 && (await pg.$$('#content .row')).length === 3, 'трек не убран из плейлиста');
  await pg.click('.toast-undo');
  check(await st(async () => (await import('./js/state.js')).meta.playlists.find((p) => p.id === 'pA').tracks.join()) === was, 'порядок плейлиста не вернулся');
  // Включили другую музыку — старую очередь не трогаем.
  await st(() => document.querySelector('#queue-list [data-qx]').click());
  await st(async () => { const { S } = await import('./js/state.js'); (await import('./js/player.js')).playTracks(S.tracks.slice(2, 5), 0); });
  const other = await q();
  await pg.keyboard.press('Control+z');
  check(await q() === other, 'отмена испортила новую очередь');
  // Настройка меню: пункт переезжает мышью.
  await st(async () => (await import('./js/sidebar.js')).startNavEdit());
  const nav = () => st(async () => (await import('./js/state.js')).settings.sidebar.groups[0].items.map((x) => x.id).join());
  const n0 = (await nav()).split(',');
  await drag('#sidebar [data-gi="0"][data-ii="0"] .nav-label', '#sidebar [data-gi="0"][data-ii="3"] .nav-label');
  const n1 = [...n0]; n1.splice(2, 0, n1.shift());
  check(await nav() === n1.join(), `пункт меню не переехал: ${await nav()}`);
});

await scenario('быстрый поиск Ctrl+K: трек, настройка, действие, раскладка (1.38)', async (pg) => {
  const open = async (q) => { await pg.keyboard.press('Control+k'); await pg.waitForSelector('.pal'); if (q) await pg.keyboard.type(q); };
  const first = () => pg.textContent('.pal-it.on .body-strong');
  await pg.focus('#search'); // курсор в поле — всё равно открывается
  await open();
  check(await pg.$$eval('.pal-it', (x) => x.length) >= 6, 'пустая строка ничего не предлагает');
  await pg.keyboard.type('пульс mira');
  check(await first() === 'Пульс', `первым стоит ${await first()}`);
  await pg.screenshot({ path: path.join(shots, 'palette.png') });
  // Место в раскладке: окно ещё может вырастать при открытии, на медленной машине это не прыжок.
  const top0 = await pg.evaluate(() => document.querySelector('.pal').offsetTop);
  await pg.keyboard.press('Enter');
  await sleep(200);
  check(await pg.evaluate(async () => { const t = (await import('./js/state.js')).curTrack(); return t.title === 'Пульс' && t.artist === 'Mira Vale'; }), 'трек не заиграл');
  await open('ghjgecrfnm nbibye'); // «пропускать тишину» в английской раскладке
  check(await first() === 'Пропускать тишину', `раскладка: ${await first()}`);
  check(top0 === await pg.evaluate(() => document.querySelector('.pal').offsetTop), 'строка поиска прыгает');
  await pg.keyboard.press('Enter');
  check(await pg.evaluate(async () => (await import('./js/state.js')).settings.trimSilence === false) && await pg.$('.pal'), 'настройка не переключилась на месте');
  await pg.keyboard.press('Control+Enter');
  await pg.waitForSelector('.set-row.found');
  check(/Пропускать тишину/.test(await pg.textContent('.set-row.found')), 'подсвечена не та строка');
  await open('в избранное');
  await pg.keyboard.press('Enter');
  check(await pg.evaluate(async () => { const s = await import('./js/state.js'); return s.isFav(s.curTrack().path); }), 'действие не сработало');
  await open('щшзщшзщ');
  check(await pg.$('.pal-none'), 'нет сообщения, что ничего не нашлось');
  await pg.keyboard.press('Control+k');
  check(await pg.waitForSelector('.pal', { state: 'detached', timeout: 1500 }).then(() => true, () => false), 'второй Ctrl+K не закрыл');
});

await scenario('эксклюзивный режим и второе устройство (1.38)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(200);
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="player"]');
  await pg.click('[data-setpage="out"]');
  await pg.click('[data-toggle="audioExclusive"]');
  await pg.waitForFunction(() => /44,1 кГц, 24 бит/.test(document.querySelector('#out-st').textContent), null, { timeout: 4000 });
  check(await pg.evaluate(() => window.__glowOpen.exclusive === true), 'ядро не узнало про эксклюзивный режим');
  await pg.waitForFunction(() => document.querySelectorAll('[data-set="audioDevice2"] option').length === 3);
  await pg.selectOption('[data-set="audioDevice2"]', 'Наушники');
  await pg.waitForSelector('[data-range="audioShift2"]');
  await pg.$eval('[data-range="audioShift2"]', (el) => { el.value = -120; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(100);
  const s = await pg.evaluate(() => window.__glowSecond);
  check(s.device === 'Наушники' && s.shift === -120 && s.volume === 1, `второе устройство: ${JSON.stringify(s)}`);
  await pg.click('[data-setpage="karaoke"]');
  await pg.locator('.set-group:has([data-cmd="kar-clear"])').screenshot({ path: path.join(shots, 'karaoke-settings.png') });
}, { init: "sessionStorage.setItem('core', '1');" });

// ---------- 1.39: Glow понимает музыку ----------
const MUSIC = "sessionStorage.setItem('core', '1'); sessionStorage.setItem('map', '1');";
const songAt = (pg, t) => pg.evaluate((t) => window.__glowEmit('audio-time', { id: window.__glowT, t, playing: true }), t);
/** Держать песню на секунде `t`, пока условие не выполнится. */
const holdAt = async (pg, t, fn, arg, what) => {
  for (let i = 0; i < 120; i++) { await songAt(pg, t); if (await pg.evaluate(fn, arg)) return; await sleep(40); }
  throw new Error(what);
};

await scenario('режиссёр: свет гаснет перед дропом и возвращается на нём (1.39)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  await pg.keyboard.press('n');
  await sleep(700);
  const hush = (v) => holdAt(pg, v.t, (v) => { const h = +(document.querySelector('#now').style.getPropertyValue('--hush') || 0); return v.on ? h > 0.7 : h < 0.02; }, v, v.msg);
  await hush({ t: 50, on: false, msg: 'темно задолго до дропа' });
  await hush({ t: 59.7, on: true, msg: 'перед дропом не стемнело' });
  await pg.screenshot({ path: path.join(shots, 'director-hush.png') });
  await hush({ t: 60.45, on: false, msg: 'на дропе свет не вернулся' });
  check(await pg.evaluate(async () => (await import('./js/director.js')).directorState().lastDrop.endsWith('|0')), 'дроп не сработал');
  await hush({ t: 59.7, on: true, msg: 'после перемотки назад не стемнело' });
  await pg.keyboard.press('Escape');
  await sleep(700);
  check(await pg.evaluate(async () => (await import('./js/state.js')).visuals.calm === 1), 'после закрытия плеера осталось темно');
}, { init: MUSIC });

await scenario('почерк трека: в списке, на полосе времени, выключается (1.39)', async (pg) => {
  // 1.39.1: на полосе сначала волна, почерк ставят сами.
  check(await pg.evaluate(async () => (await import('./js/state.js')).settings.seekLook) === 'wave', 'почерк на полосе включён сам');
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.seekLook = 'print'; });
  await pg.dblclick('.row[data-i="1"]');
  await pg.waitForFunction(() => document.querySelector('.row[data-i="1"] .r-print path'), null, { timeout: 6000 });
  await pg.keyboard.press('n');
  await pg.waitForFunction(() => /svg/.test(getComputedStyle(document.querySelector('#n-progress .sl-wave')).maskImage + document.querySelector('#n-progress .sl-wave').style.cssText), null, { timeout: 6000 });
  check(await pg.$('#n-progress .sl-marks i'), 'нет точки дропа на полосе');
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.seekLook = 'wave'; (await import('./js/settings.js')).afterSetting('seekLook'); });
  check(!(await pg.$('#n-progress.print, #n-progress .sl-marks i')), 'выбрали волну, а почерк остался');
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.seekLook = 'line'; (await import('./js/settings.js')).afterSetting('seekLook'); });
  check(!(await pg.$('#n-progress.wave')), 'выбрали простую линию, а волна осталась');
  await sleep(600);
  await pg.keyboard.press('Escape');
  await pg.evaluate(async () => { const s = await import('./js/state.js'); s.settings.trackPrint = false; (await import('./js/settings.js')).afterSetting('trackPrint'); });
  await sleep(500);
  check(!(await pg.$('.row .r-print path')), 'выключили, а почерк остался');
}, { init: MUSIC });

await scenario('буквы под музыку: двигаются, текст и ширина прежние (1.39)', async (pg) => {
  await pg.evaluate(() => { let k = 0; setInterval(() => { const e = Math.exp(-((performance.now() % 484) / 484) * 5); window.__glowVis = { playing: true, rate: 44100, spec: Array.from({ length: 512 }, (_, i) => (i < 5 ? 60 + 180 * e : 120)), db: Array.from({ length: 512 }, (_, i) => -70 + (i < 5 ? 50 * e : 25)), k: k++ }; }, 16); });
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  const w0 = await pg.evaluate(async () => { (await import('./js/player.js')).openNow(); return document.querySelector('#now-title').textContent; });
  await sleep(900);
  const w = await pg.$eval('#now-title', (e) => e.offsetWidth);
  await holdAt(pg, 70, () => /scaleY\(1\.\d*[1-9]/.test([...document.querySelectorAll('#now-title .ll')].map((e) => e.style.transform).join()), null, 'буквы стоят');
  check(await pg.$eval('#now-title', (e) => e.textContent) === w0, 'текст названия изменился');
  check(await pg.$eval('#now-title', (e) => e.offsetWidth) === w, 'название сдвинуло раскладку');
  check(await pg.$eval('#now-title', (e) => e.classList.contains('dance')), 'класс букв пропал: его снял кто-то ещё');
}, { init: MUSIC });

await scenario('текст с настроением и какой трек играет в кинотексте (1.39)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await sleep(300);
  await pg.evaluate(async () => { (await import('./js/player.js')).openNow(); });
  await sleep(900);
  await pg.evaluate(async () => {
    const s = await import('./js/state.js'), L = await import('./js/lyrics.js');
    const ly = L.parseLrc('[01:10.00]Мне так грустно, слёзы льются\n[01:14.00]Я ненавижу тебя, сгори\n[01:18.00]КРИЧИ СО МНОЙ!!\n[01:22.00]Просто строка');
    ly.lines.forEach((l, i) => { l.end = ly.lines[i + 1] ? ly.lines[i + 1].t : l.t + 4; l.ws = L.estimateWords(l); });
    s.S.lyrics = ly; s.S.lyricsFor = s.curTrack().path;
    (await import('./js/kinetic.js')).toggleKino(true);
  });
  for (const [t, m] of [[71, 'sad'], [75, 'angry'], [79, 'scream']]) await holdAt(pg, t, (m) => document.querySelector(`#kino .k-line.m-${m}:not(.out)`), m, `нет настроения ${m}`);
  await holdAt(pg, 83, () => { const e = document.querySelector('#kino .k-line:not(.out)'); return e && !/ m-/.test(e.className); }, null, 'обычной строке досталось настроение');
  const tag = await pg.$eval('.k-now', (e) => ({ b: e.querySelector('b').textContent, a: e.querySelector('b + span').textContent, on: e.classList.contains('show') }));
  const tr = await pg.evaluate(async () => { const t = (await import('./js/state.js')).curTrack(); return { title: t.title, artist: t.artist }; });
  check(tag.on && tag.b === tr.title && tag.a === tr.artist, `не тот трек в углу: ${JSON.stringify(tag)}`);
  await pg.screenshot({ path: path.join(shots, 'kino-now.png') });
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.kinoTrack = false; });
  await holdAt(pg, 83, () => !document.querySelector('.k-now').classList.contains('show'), null, 'выключили, а трек в углу остался');
}, { init: MUSIC });

await scenario('вырезанная обложка без квадрата, кнопка Material You без тени, прокрутка бережёт фон, свечение кинотекста (2.0)', async (pg) => {
  const style = (id) => pg.evaluate(async (v) => { (await import('./js/state.js')).settings.style = v; (await import('./js/settings.js')).afterSetting('style'); }, id);
  await pg.dblclick('.row[data-i="1"]');
  await style('amethyst');
  await sleep(1500);
  check(await pg.evaluate(() => getComputedStyle(document.querySelector('#c-play')).boxShadow === 'none'), 'у кнопки Material You квадратная тень');
  for (const [open, box] of [[false, '#pb-cover'], [true, '#now-cover']]) {
    if (open) { await pg.evaluate(async () => (await import('./js/player.js')).openNow()); }
    await pg.evaluate(() => { document.body.dataset.cover = 'gem'; });
    await sleep(1600);
    const b = await pg.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { x: Math.max(0, r.x - 20), y: r.y - 20, width: r.width + 40, height: r.height + 40 }; }, box);
    b.height = Math.min(b.height, 800 - b.y);
    await pg.screenshot({ path: path.join(shots, `gem-${open ? 'now' : 'bar'}.png`), clip: b });
  }
  await pg.screenshot({ path: path.join(shots, 'gem.png') });
  // Убираем саму обложку: свет под ней не темнее, чем рядом с ней.
  const spot = await pg.evaluate(() => { const c = document.querySelector('#now-cover'), r = c.getBoundingClientRect(); c.style.opacity = '0'; return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await sleep(700);
  const shot = (await pg.screenshot()).toString('base64');
  const lum = await pg.evaluate(async ([b64, r]) => {
    const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const at = (x, y) => { const d = g.getImageData(Math.round(x) - 5, Math.round(y) - 5, 10, 10).data; let v = 0; for (let i = 0; i < d.length; i += 4) v += d[i] + d[i + 1] + d[i + 2]; return v / 300; };
    document.querySelector('#now-cover').style.opacity = '';
    return [[0.35, 0.35, 0.35, -0.03], [0.65, 0.35, 1.03, 0.35], [0.35, 0.65, -0.03, 0.65], [0.65, 0.65, 0.65, 1.03]].map(([a, b, x, y]) => [at(r.x + a * r.w, r.y + b * r.h), at(r.x + x * r.w, r.y + y * r.h)]);
  }, [shot, spot]);
  for (const [inside, near] of lum) check(inside > near * 0.85, `под обложкой тёмная дыра: ${lum.map((v) => v.map(Math.round).join('/')).join(' ')}`);
  const face = await pg.evaluate(() => { const c = getComputedStyle(document.querySelector('#n-play'), '::before'); return [parseFloat(c.width), parseFloat(c.height)]; });
  check(Math.abs(face[0] - face[1]) < 1, `фигура кнопки вытянута: ${face}`);
  await pg.evaluate(async () => (await import('./js/player.js')).closeNow());
  // Пока список едет, живой фон идёт как шёл (2.2.3), а при качестве «Низкое» стоит; остановился — фон снова идёт (2.2).
  await style('halo');
  await sleep(1200);
  const t = () => pg.evaluate(async () => (await import('./js/scapes.js')).scapeState().t);
  await pg.evaluate(() => { let n = 0; window.__mv = setInterval(() => { document.querySelector('#content').scrollTop = 100 + (n++ % 2) * 60; }, 40); });
  await sleep(700);
  const live = await pg.evaluate(async () => { const N = (await import('./js/scapes.js')).scapeState(); N.q = 1; N.slow = 0; return N.t; });
  await sleep(900);
  check(await t() > live, 'фон замер во время прокрутки');
  await pg.evaluate(async () => { (await import('./js/state.js')).settings.quality = 'low'; });
  await sleep(200);
  const a = await t(); await sleep(700);
  check(await t() === a, 'на низком качестве фон рисуется во время прокрутки');
  await pg.evaluate(() => clearInterval(window.__mv));
  await pg.waitForFunction(async (v) => (await import('./js/scapes.js')).scapeState().t > v, a, { timeout: 8000 });
  // Свечение слов — готовая картинка, а не тень текста.
  await style('aura');
  await pg.evaluate(async () => { (await import('./js/player.js')).openNow(); (await import('./js/kinetic.js')).toggleKino(true); });
  await pg.waitForFunction(() => { const c = document.querySelector('.k-bloom .kw.in .k-halo'); return c && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 60); }, null, { timeout: 8000 });
}, { init: MUSIC });

await scenario('диджей: готовит вход по долям, показывает сведение, переживает перемотку (1.39)', async (pg) => {
  // Соседние треки из разных альбомов.
  await pg.dblclick('.row[data-i="1"]');
  await songAt(pg, 5);
  await sleep(400);
  check(!(await pg.evaluate(() => (window.__glowPrep || []).some((p) => p.cue))), 'сводит, хотя выключен');
  await pg.evaluate(async () => { const { engine } = await import('./js/state.js'); engine.setDj(true, 8); });
  await pg.waitForFunction(() => (window.__glowPrep || []).some((p) => p.cue), null, { timeout: 5000 });
  const c = await pg.evaluate(() => window.__glowPrep.at(-1));
  const beat = 60 / 124, off = (t) => { const x = (t - 0.41) / beat; return Math.abs(x - Math.round(x)) * beat; };
  check(off(c.cue.at) < 0.01 && off(c.cue.from) < 0.01, `мимо доли: ${JSON.stringify(c.cue)}`);
  check(c.cue.at > 100 && c.cue.at + c.cue.len <= 200.5, 'сведение не у конца трека');
  await pg.evaluate((id) => window.__glowEmit('audio-dj', { id, s: 'start' }), c.id);
  await pg.waitForSelector('.dj-pill.show', { timeout: 3000 });
  await pg.screenshot({ path: path.join(shots, 'dj-pill.png') });
  const n = await pg.evaluate(() => window.__glowPrep.length);
  await pg.evaluate((id) => window.__glowEmit('audio-dj', { id, s: 'miss' }), c.id);
  await pg.waitForFunction((n) => !document.querySelector('.dj-pill') && window.__glowPrep.length > n, n, { timeout: 5000 });
  await pg.waitForFunction(() => window.__glowPrep.at(-1).cue, null, { timeout: 5000 });
  // Переход состоялся: играет следующий трек.
  const was = await pg.$eval('#pb-title', (e) => e.textContent + document.querySelector('#pb-artist').textContent);
  const id = await pg.evaluate(() => window.__glowPrep.at(-1).id);
  await pg.evaluate((id) => window.__glowEmit('audio-advanced', { id }), id);
  await pg.waitForFunction((was) => document.querySelector('#pb-title').textContent + document.querySelector('#pb-artist').textContent !== was, was, { timeout: 4000 });
}, { init: MUSIC });

await scenario('настройки 1.39 на месте и ищутся', async (pg) => {
  await pg.click('#sidebar [data-view="settings"]');
  for (const k of ['director', 'letters', 'lyrMood', 'kinoTrack', 'trackPrint', 'mapAuto', 'dj']) {
    let ok = false;
    const at = await pg.evaluate((k) => { const g = document.querySelector(`[data-toggle="${k}"]`)?.closest('.set-group'); return g && [g.dataset.tab, g.dataset.page]; }, k);
    if (at) {
      await pg.click(`[data-settab="${at[0]}"]`);
      if (!(await pg.$(`[data-setpage="${at[1]}"].open`))) await pg.click(`[data-setpage="${at[1]}"]`);
      await sleep(120);
      const v = await pg.evaluate(async (k) => (await import('./js/state.js')).settings[k], k);
      await pg.click(`[data-toggle="${k}"]`);
      check(await pg.evaluate(async (k) => (await import('./js/state.js')).settings[k], k) !== v, `${k} не переключился`);
      ok = true;
    }
    check(ok, `нет настройки ${k}`);
  }
});

// ---------- 1.40 ----------

const FRESH = "sessionStorage.setItem('seeded', '1'); sessionStorage.setItem('welcome', '1'); sessionStorage.setItem('empty', '1');";
const conf = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('glow.settings')));

await scenario('первый запуск: выбор режима, простые настройки, короткое меню (1.40)', async (pg) => {
  await pg.waitForSelector('#welcome.on .wl-card');
  await sleep(900);
  await pg.screenshot({ path: path.join(shots, 'welcome.png') });
  check(await pg.$eval('.wl-beauty', (e) => e === document.activeElement), '«Красиво» не под Enter');
  await pg.keyboard.press('Escape');
  check(await pg.$('#welcome.on'), 'окно закрылось без выбора');
  await pg.keyboard.press('ArrowLeft');
  await pg.keyboard.press('Enter');
  await pg.waitForSelector('#welcome', { state: 'detached', timeout: 4000 });
  await sleep(400);
  const st = await conf(pg);
  check(st.welcome === 'done' && st.setMode === 'simple' && st.ink === 'off' && st.quality === 'low' && st.tipsGuide === true, `режим не применился: ${JSON.stringify([st.welcome, st.setMode, st.ink, st.quality])}`);
  const nav = () => pg.$$eval('#sidebar .nav[data-view]', (e) => e.filter((x) => x.checkVisibility({ visibilityProperty: true })).map((x) => x.dataset.view));
  const short = await nav();
  check(short.length <= 9 && !short.includes('lab') && short.includes('albums'), `меню не короткое: ${short}`);
  await pg.click('[data-navcmd="more"]');
  await sleep(500);
  check((await nav()).includes('lab'), '«Ещё» не раскрылось');
  await pg.screenshot({ path: path.join(shots, 'nav-more.png') });
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="player"]');
  const rows = () => pg.$$eval('.set-row', (e) => e.filter((x) => x.checkVisibility()).length);
  const few = await rows();
  await pg.screenshot({ path: path.join(shots, 'set-simple.png') });
  check(few >= 5 && few <= 8, `в простом виде строк: ${few}`);
  // Поиск видит всё, быстрый поиск открывает спрятанную строку.
  await pg.fill('#set-q', 'кроссфид');
  check(await rows() >= 1, 'поиск не видит тонких настроек');
  await pg.fill('#set-q', '');
  await pg.keyboard.press('Control+k');
  await pg.fill('#pal-in', 'кроссфид');
  await pg.keyboard.press('Enter');
  await pg.waitForFunction(() => [...document.querySelectorAll('.set-row')].some((r) => r.checkVisibility() && r.textContent.includes('Кроссфид для наушников')), null, { timeout: 3000 });
  check(await rows() === few + 1, 'вместе со строкой открылось лишнее');
  await pg.click('.set-more [data-setmode="fine"]');
  check(await pg.$$eval('.set-blocks:not([hidden]) .set-block:not([hidden])', (e) => e.length) >= 6, 'тонкие настройки не открылись');
  // Режим меняется одной кнопкой и отменяется.
  await pg.click('[data-settab="look"]');
  await pg.click('[data-glowmode="max"]');
  await sleep(500);
  let now = await conf(pg);
  check(now.quality === 'high' && now.ink === 'all', 'режим не сменился');
  await pg.click('.toast-undo');
  await sleep(500);
  now = await conf(pg);
  check(now.quality === 'low' && now.ink === 'off', 'режим не вернулся');
  // Второй запуск окна не показывает.
  await pg.evaluate(() => sessionStorage.removeItem('empty'));
  await pg.reload();
  await pg.waitForSelector('.row');
  await sleep(600);
  check(!(await pg.$('#welcome')), 'окно выбора показалось второй раз');
}, { init: FRESH.replace("sessionStorage.setItem('empty', '1');", "if (!sessionStorage.getItem('ran')) { sessionStorage.setItem('ran', '1'); sessionStorage.setItem('empty', '1'); }") });

await scenario('обновление не трогает настройки того, кто уже слушал (1.40)', async (pg) => {
  await sleep(700);
  check(!(await pg.$('#welcome')), 'старому пользователю показали окно выбора');
  await pg.click('#sidebar [data-view="settings"]');
  check(await pg.$eval('[data-setmode="fine"]', (e) => e.classList.contains('on')), 'настройки не «Тонкие»');
  check(!(await pg.$('[data-navcmd="more"]')) && await pg.$('#sidebar [data-view="lab"]'), 'меню укоротилось само');
  await pg.click('[data-setmode="simple"]');
  await sleep(300);
  const st = await conf(pg);
  check(st.style === 'nordic' && st.ink === 'now' && st.partCount === 1.7 && st.setMode === 'simple' && st.tipsGuide === false, `настройки изменились: ${JSON.stringify([st.style, st.ink, st.partCount, st.setMode, st.tipsGuide])}`);
}, { init: "sessionStorage.setItem('welcome', '1'); sessionStorage.setItem('seeded', '1'); sessionStorage.setItem('mockFiles', JSON.stringify({ settings: JSON.stringify({ folders: [], style: 'nordic', ink: 'now', partCount: 1.7 }) }));" });

// ---------- 2.1.1 «Удобство» ----------

const ease = {
  st: (pg, f, a) => pg.evaluate(`(async (a) => { const s = await import('./js/state.js'); return (${f})(s, a); })(${JSON.stringify(a ?? null)})`),
  view: (pg) => ease.st(pg, ({ S }) => `${S.view.name}:${S.view.param || ''}`),
  list: (pg) => ease.st(pg, ({ S }) => S.viewList.map((t) => t.path)),
  picks: (pg) => ease.st(pg, ({ S }) => [...S.pick].sort((x, y) => x - y).join()),
};

await scenario('назад: кнопка, Esc и Alt+←, поле поиска не хранит старое (2.1.1)', async (pg) => {
  check(await pg.$eval('#btn-back', (e) => e.disabled), 'назад доступна, хотя некуда');
  await pg.click('#sidebar [data-view="albums"]');
  await pg.click('.card[data-go="album"] .card-title');
  check((await ease.view(pg)).startsWith('album:'), 'альбом не открылся');
  await pg.click('.row[data-i="1"] .r-album');
  await pg.keyboard.press('Escape');
  check((await ease.view(pg)).startsWith('album:') && await ease.picks(pg) === '', 'первый Esc должен только снять выделение');
  await pg.keyboard.press('Escape');
  check(await ease.view(pg) === 'albums:', `Esc не вернул к альбомам: ${await ease.view(pg)}`);
  await pg.keyboard.press('Escape');
  check(await ease.view(pg) === 'albums:', 'Esc ушёл из раздела');
  await pg.click('#btn-back');
  check(await ease.view(pg) === 'tracks:' && await pg.$eval('#btn-back', (e) => e.disabled), 'кнопка не вернула в начало');
  await pg.fill('#search', 'neon');
  await pg.waitForSelector('.card[data-go="artist"]');
  await pg.click('.card[data-go="artist"] .card-title');
  check(await pg.inputValue('#search') === '', 'запрос остался в поле');
  await pg.keyboard.press('Alt+ArrowLeft');
  check(await ease.view(pg) === 'search:neon' && await pg.inputValue('#search') === 'neon', 'возврат к результатам потерял запрос');
  await pg.click('#sidebar [data-view="tracks"]');
  check(await pg.inputValue('#search') === '', 'запрос висит в другом разделе');
});

await scenario('поиск: песни сверху, чужая раскладка, «Показать все» (2.1.1)', async (pg) => {
  await pg.fill('#search', 'afterglow');
  await pg.waitForSelector('.card[data-go="album"]');
  const heads = await pg.$$eval('#content .section-title', (e) => e.map((x) => x.textContent));
  check(heads[0] === 'Треки' && heads.includes('Альбомы'), `порядок блоков: ${heads}`);
  await pg.fill('#search', 'ytjy');
  await pg.waitForFunction(() => document.querySelector('.view-head .display').textContent === '«неон»');
  check(await pg.$eval('.row[data-i="0"] .r-title', (e) => e.textContent) === 'Неон', 'чужая раскладка не сработала');
  await pg.fill('#search', 'a');
  await pg.waitForSelector('.more-tracks');
  const all = (await ease.list(pg)).length;
  check(all > 10 && (await pg.$$('#content .row')).length === 8, 'длинный список не свёрнут');
  await pg.evaluate(() => document.activeElement.blur());
  await pg.keyboard.press('End');
  check(await ease.picks(pg) === '7', 'стрелки ушли в невидимые строки');
  await pg.click('.more-tracks');
  check((await pg.$$('#content .row')).length > 8 && !(await pg.$('.more-tracks')), 'список не раскрылся');
});

await scenario('щелчок по названию ведёт к играющей песне (2.1.1)', async (pg) => {
  await pg.dblclick('.row[data-i="1"] .r-album');
  await pg.click('#sidebar [data-view="albums"]');
  await pg.click('#pb-title');
  await pg.waitForSelector('.row.found.playing');
  check(await ease.view(pg) === 'tracks:', 'открылся не тот список');
  // Из альбома, включённого карточкой, — в альбом.
  await pg.click('#sidebar [data-view="albums"]');
  await pg.hover('.card[data-go="album"]');
  await pg.click('.card[data-go="album"] .card-play');
  await pg.click('#pb-title');
  await pg.waitForSelector('.row.found.playing');
  check((await ease.view(pg)).startsWith('album:'), `вместо альбома ${await ease.view(pg)}`);
});

await scenario('порядок в альбомах, папках, избранном и плейлисте запоминается (2.1.1)', async (pg) => {
  await pg.click('#sidebar [data-view="albums"]');
  await pg.selectOption('[data-sorts="albums"]', 'year');
  const names = () => pg.$$eval('.card-title', (e) => e.map((x) => x.textContent).join());
  check(await names() === 'Тёплые лампы,Slow Waves,Prism,Город спит,Midnight Static,Afterglow', `по году: ${await names()}`);
  await pg.click('#sidebar [data-view="tracks"]');
  await pg.click('#sidebar [data-view="albums"]');
  check(await pg.inputValue('[data-sorts="albums"]') === 'year', 'порядок забылся');
  await pg.click('#sidebar [data-view="folders"]');
  await pg.selectOption('[data-sorts="folders"]', 'added');
  check((await names()).startsWith('Тёплые лампы'), 'папки не по дате');
  await pg.click('.card .card-title');
  await pg.selectOption('[data-sorts="folder"]', 'title');
  const t = await pg.$$eval('#content .r-title', (e) => e.map((x) => x.textContent));
  check(t[0] !== 'Свет' && t.length === 9, `в папке: ${t}`);
  await ease.st(pg, ({ S, favs }) => { for (const i of [0, 5, 2]) favs.add(S.tracks[i].path); });
  await pg.click('#sidebar [data-view="favorites"]');
  const fav = await ease.list(pg);
  check(fav[0].endsWith('#3'), 'новые лайки не сверху');
  await pg.selectOption('[data-sorts="favorites"]', 'album');
  check((await ease.list(pg)).map((p) => p.split('#')[1]).join() === '1,3,6', 'избранное не по альбому');
});

await scenario('плейлист: Shift и Ctrl, перенос мышью, Delete и «Отменить» (2.1.1)', async (pg) => {
  await ease.st(pg, async ({ S, meta, saveMeta }) => {
    meta.playlists.push({ id: 'pE', name: 'Порядок', tracks: S.tracks.slice(0, 8).map((t) => t.path), created: 1 }); saveMeta();
    (await import('./js/sidebar.js')).renderPlaylists(); (await import('./js/views.js')).go('playlist', 'pE');
  });
  const ids = () => ease.st(pg, ({ meta }) => meta.playlists.find((p) => p.id === 'pE').tracks.map((p) => p.split('#')[1]).join(''));
  const at = (i) => `.row[data-i="${i}"] .r-album`;
  await pg.click(at(1));
  await pg.click(at(3), { modifiers: ['Shift'] });
  check(await ease.picks(pg) === '1,2,3', `Shift: ${await ease.picks(pg)}`);
  await pg.click(at(2), { modifiers: ['Control'] });
  check(await ease.picks(pg) === '1,3' && (await pg.$$('.row.sel')).length === 2, `Ctrl: ${await ease.picks(pg)}`);
  // Перенос двух строк в конец.
  const box = async (sel) => (await pg.$(sel)).boundingBox();
  const drag = async (from, k) => {
    const a = await box(`.row[data-i="${from}"] .r-title`), r = await box('.row[data-i="0"]');
    await pg.mouse.move(a.x + 5, a.y + 5); await pg.mouse.down(); await pg.mouse.move(a.x + 30, a.y + 10);
    await pg.mouse.move(a.x + 40, r.y + r.height * k, { steps: 4 });
    await pg.waitForSelector('.drop-line', { state: 'attached' });
    await pg.screenshot({ path: path.join(shots, 'playlist-order.png') });
    await pg.mouse.up();
    await pg.waitForFunction(() => !document.querySelector('.drag-ghost, .drop-line'));
  };
  await drag(3, 6);
  check(await ids() === '13562478', `после переноса: ${await ids()}`);
  check(await ease.picks(pg) === '4,5', `перенесённые не выделены: ${await ease.picks(pg)}`);
  await pg.click('.toast-undo');
  check(await ids() === '12345678', 'отмена не вернула порядок');
  // Delete: несколько сразу, потом следующая строка под рукой.
  await pg.click(at(1));
  await pg.click(at(2), { modifiers: ['Shift'] });
  await pg.keyboard.press('Delete');
  check(await ids() === '145678' && await ease.picks(pg) === '1', `Delete: ${await ids()} / ${await ease.picks(pg)}`);
  await pg.keyboard.press('Control+z');
  check(await ids() === '12345678', `Ctrl+Z: ${await ids()}`);
  // При другом порядке удаляется та строка, что видна, а мышью порядок не меняется.
  await pg.selectOption('[data-sorts="pl:pE"]', 'title');
  const gone = await pg.$eval('.row[data-i="0"] .r-title', (e) => e.textContent);
  await pg.click(at(0));
  await pg.keyboard.press('Delete');
  const left = await ease.st(pg, ({ S, meta }) => meta.playlists.find((p) => p.id === 'pE').tracks.map((p) => S.byPath.get(p).title));
  check(left.length === 7 && !left.includes(gone), `убрана не та песня: ждали ${gone}`);
  // Меню для нескольких.
  await pg.evaluate(() => document.activeElement.blur());
  await pg.keyboard.press('Control+a');
  check((await ease.picks(pg)).split(',').length === 7, 'Ctrl+A выделил не всё');
  await pg.click(at(1), { button: 'right' });
  await pg.click('[data-m="fav"]');
  check(await ease.st(pg, ({ favs }) => favs.size) === 7, 'в избранное ушли не все');
  // Вне плейлиста Delete ничего не трогает.
  await pg.click('#sidebar [data-view="tracks"]');
  const n = (await ease.list(pg)).length;
  await pg.click(at(0)); await pg.keyboard.press('Delete');
  check((await ease.list(pg)).length === n, 'Delete тронул медиатеку');
});

await scenario('клавиша M говорит, что сделала (2.1.1)', async (pg) => {
  await pg.keyboard.press('m');
  check(/Звук выключен/.test(await pg.textContent('#toast')), 'M молчит');
  await pg.keyboard.press('m');
  check(/Звук включён/.test(await pg.textContent('#toast')), 'M не сказала, что звук вернулся');
});

await scenario('меню скрыто: списки и настройки по центру (2.1.1)', async (pg) => {
  await pg.setViewportSize({ width: 1920, height: 1000 });
  const off = (sel) => pg.$eval(sel, (e) => { const r = e.getBoundingClientRect(), c = document.querySelector('#content').getBoundingClientRect(); return [Math.round(r.left - c.left), Math.round(c.right - r.right)]; });
  await pg.keyboard.press('Control+b');
  await sleep(400);
  for (const [view, sel] of [['tracks', '#tl'], ['settings', '.settings']]) {
    await ease.st(pg, async (_, v) => (await import('./js/views.js')).go(v), view);
    const [l, r] = await off(sel);
    check(l > 200 && Math.abs(l - r) < 24, `${view}: слева ${l}, справа ${r}`);
  }
  await pg.keyboard.press('Control+b');
  await sleep(400);
  check((await off('.settings'))[0] < 60, 'с меню настройки уехали');
});

await scenario('короткое меню предлагается один раз (2.1.1)', async (pg) => {
  await pg.waitForSelector('.tips-offer.on', { timeout: 9000 });
  check(/короче/.test(await pg.textContent('.tips-offer .heading')), 'предложено не то');
  await pg.click('#sidebar [data-view="settings"]');
  await pg.waitForSelector('.tips-offer', { state: 'detached', timeout: 3000 });
  await pg.reload(); // без ответа вопрос приходит при следующем запуске
  await pg.waitForSelector('.tips-offer.on', { timeout: 9000 });
  const n = () => pg.$$eval('#sidebar .nav[data-view]', (e) => e.filter((x) => x.checkVisibility({ visibilityProperty: true })).length);
  const was = await n();
  await pg.click('[data-offer="yes"]');
  check(await n() < was - 8 && !(await pg.$('.tips-offer')), 'меню не стало короче');
  await pg.click('.toast-undo');
  check(await n() === was, 'меню не вернулось');
  await pg.waitForFunction(() => JSON.parse(localStorage.getItem('glow.settings')).navOffer === true);
}, { init: "sessionStorage.setItem('tour', '1'); if (!sessionStorage.getItem('mockFiles')) sessionStorage.setItem('mockFiles', JSON.stringify({ settings: JSON.stringify({ tipsTour: true, folders: ['C:\\\\Music'] }) }));" });

await scenario('удалённые настройки: снова выбор, «Самое лёгкое» гасит всё и возвращается (2.1.1)', async (pg) => {
  await pg.waitForSelector('#welcome.on .wl-bare');
  await sleep(700);
  await pg.screenshot({ path: path.join(shots, 'welcome-bare.png') });
  await pg.click('.wl-bare');
  await pg.waitForSelector('#welcome', { state: 'detached', timeout: 4000 });
  await sleep(500);
  let st = await conf(pg);
  check(st.animations === false && st.holiday === false && st.backdrop === 'none' && st.style === 'softdark' && st.ink === 'off' && st.particles === false, `выключено не всё: ${JSON.stringify([st.animations, st.holiday, st.backdrop, st.style, st.ink])}`);
  check((await pg.$$('.row')).length > 0, 'медиатека пропала');
  await pg.click('#sidebar [data-view="settings"]');
  check(await pg.$eval('[data-glowmode="bare"]', (e) => e.classList.contains('on')), 'режим не отмечен');
  await pg.click('[data-glowmode="beauty"]');
  await sleep(500);
  st = await conf(pg);
  check(st.animations === true && st.style === 'aura' && st.backdrop === 'glow' && st.holiday === true && !st.bareWas, `другой режим не вернул прежнее: ${JSON.stringify([st.animations, st.style, st.backdrop])}`);
  check(await pg.$eval('[data-glowmode="beauty"]', (e) => e.classList.contains('on')), '«Красиво» не отмечено');
}, { init: "sessionStorage.setItem('seeded', '1'); sessionStorage.setItem('welcome', '1');" });

await scenario('стрелки ходят по списку, громкость — с Ctrl и на экране плеера (1.40.1)', async (pg) => {
  const vol = () => pg.evaluate(async () => (await import('./js/state.js')).settings.volume);
  const selId = () => pg.evaluate(async () => (await import('./js/state.js')).S.sel);
  const v0 = await vol();
  await pg.keyboard.press('ArrowDown');
  check(await selId() === 0 && await vol() === v0, 'без щелчка стрелка не выбирает первую строку');
  await pg.keyboard.press('Control+ArrowDown');
  check(await vol() < v0, 'Ctrl+↓ не меняет громкость');
  await pg.click('.row[data-i="2"] .r-album');
  const v1 = await vol();
  for (let i = 0; i < 20; i++) await pg.keyboard.press('ArrowDown');
  check(await selId() === 22 && await vol() === v1, `строка ${await selId()}`);
  // Прокрутка плавная: без видеокарты кадры редкие и список едет дольше. Ждём, пока доедет, а не время.
  const seenRow = (why) => pg.waitForFunction(() => {
    const r = document.querySelector('.row.sel'), b = document.querySelector('#playerbar').getBoundingClientRect(), h = document.querySelector('.tl-head').getBoundingClientRect();
    if (!r) return false;
    const q = r.getBoundingClientRect();
    return q.top >= h.bottom - 1 && q.bottom <= b.top + 1;
  }, null, { timeout: 8000 }).catch(() => { throw new Error(why); });
  await seenRow('выбранная строка не на виду');
  await pg.screenshot({ path: path.join(shots, 'list-keys.png') });
  for (let i = 0; i < 15; i++) await pg.keyboard.press('ArrowUp');
  await seenRow('вверх: строка не на виду');
  await pg.keyboard.press('End');
  await seenRow('End: строка не на виду');
  check(await selId() === 53, 'End не в конце');
  const title = await pg.$eval('.row.sel .r-title', (e) => e.textContent);
  await pg.keyboard.press('Enter');
  await pg.waitForFunction((t) => document.querySelector('#pb-title').textContent === t, title, { timeout: 4000 });
  await pg.keyboard.press('Escape');
  await pg.keyboard.press('ArrowUp');
  check(await vol() === v1, 'после Esc стрелка трогает громкость');
  // На странице без списка стрелки прокручивают.
  await pg.click('#sidebar .nav[data-view="settings"]');
  await pg.keyboard.press('ArrowDown');
  await pg.waitForFunction(() => document.querySelector('#content').scrollTop > 60);
  check(await vol() === v1, 'в настройках стрелка трогает громкость');
  await pg.click('#pb-cover');
  await pg.waitForSelector('#now.open, body.now-open, #now:not(.hidden)');
  await sleep(600);
  await pg.keyboard.press('ArrowUp');
  check(await vol() > v1, 'на экране плеера стрелка не меняет громкость');
});

await scenario('громкость не уезжает сама: колесо и брошенный ползунок (1.40.1)', async (pg) => {
  const vol = () => mod(pg, 'state', '(m) => m.settings.volume');
  const at = async (sel) => { const b = await (await pg.$(sel)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const v0 = await vol();
  await pg.mouse.move(...await at('#b-lyrics'));
  await pg.mouse.wheel(0, 100);
  await sleep(500);
  check(await vol() === v0, 'колесо над кнопками меняет громкость');
  // Прокручивал список, и мышь съехала на ползунок тем же движением.
  await pg.evaluate(() => { for (const q of ['#content', '#volume', '#volume', '#volume']) document.querySelector(q).dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })); });
  await pg.mouse.move(...await at('#volume'));
  check(await vol() === v0, 'прокрутка списка утащила громкость');
  await sleep(700);
  await pg.mouse.wheel(0, 100);
  await pg.waitForFunction(() => /Громкость/.test(document.querySelector('#toast').textContent));
  check(Math.abs(await vol() - (v0 - 0.05)) < 0.001, `один щелчок колеса — не один шаг: ${await vol()}`);
  // Кнопку мыши отпустили за окном: отпускания не пришло, мышь едет над ползунком без нажатия.
  const [x, y] = await at('#volume');
  const after = await pg.evaluate(async ([x, y]) => {
    const el = document.querySelector('#volume'), m = await import('./js/state.js');
    el.classList.add('drag');
    const v = m.settings.volume;
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: x - 40, clientY: y, buttons: 0, bubbles: true }));
    return m.settings.volume === v && !el.classList.contains('drag');
  }, [x, y]);
  check(after, 'ползунок едет за мышью без нажатия');
});

await scenario('открыт текст — обложка плавно уходит влево (1.40)', async (pg) => {
  await pg.evaluate(async () => { const { settings } = await import('./js/state.js'); settings.nowSide = 'queue'; settings.playerLook = null; settings.style = 'aero'; (await import('./js/settings.js')).afterSetting('style'); });
  await sleep(1200);
  await pg.dblclick('.row[data-i="0"]');
  await pg.evaluate(async () => { const m = await import('./js/state.js'), p = await import('./js/player.js'); const i = m.S.viewList.findIndex((t) => t.has_lyrics); p.playTracks(m.S.viewList, i); });
  await sleep(500);
  await pg.click('#pb-cover');
  await sleep(1200);
  const x = () => pg.$eval('#now-cover', (e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; });
  check(Math.abs(await x() - 640) < 20, `обложка не по центру: ${await x()}`);
  await pg.evaluate(() => { window.__xs = []; const f = () => { const r = document.querySelector('#now-cover').getBoundingClientRect(); window.__xs.push([Math.round(performance.now()), r.left + r.width / 2, r.width]); if (window.__xs.length < 400) requestAnimationFrame(f); }; f(); });
  await pg.click('#now-lyrics');
  await sleep(1400);
  const x1 = await x();
  check(x1 < 460, `обложка не сдвинулась: ${x1}`);
  const xs = await pg.evaluate(() => window.__xs);
  check(xs.every((p, i) => !i || p[1] <= xs[i - 1][1] + 6), 'обложка дёргается по дороге');
  await pg.screenshot({ path: path.join(shots, 'now-text.png') });
  await pg.click('#now-lyrics');
  await sleep(1100);
  check(Math.abs(await x() - 640) < 20, 'обложка не вернулась в центр');
});

await scenario('карточка: подпись песни её почерком (1.40)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  await songAt(pg, 5);
  await sleep(500);
  await pg.evaluate(async () => { const { curTrack } = await import('./js/state.js'); (await import('./js/npcard.js')).openCard(curTrack()); });
  await pg.waitForSelector('#npc-sign-row:not([hidden])', { timeout: 5000 });
  const px = () => pg.$eval('#npc', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0; return h; });
  for (const look of ['glow', 'vinyl', 'poster']) { await pg.click(`[data-npc="cardLook"][data-v="${look}"]`); await (await pg.$('#npc')).screenshot({ path: path.join(shots, `card-${look}.png`) }); }
  const a = await px();
  await pg.click('#npc-sign');
  check(await px() !== a, 'подпись не выключается');
}, { init: MUSIC });

// ---------- 2.3.2: мастерская стилей ----------

/** Открыть мастерскую: Настройки → стиль → «Создать». */
async function openStudio(pg) {
  await pg.click('#sidebar .nav[data-view="settings"]');
  await pg.click('[data-setpage="style"]');
  await pg.click('[data-cmd="style-new"]');
  await pg.waitForSelector('#editor:not(.hidden) .st-rail');
  await sleep(300);
}
// Ищем и жмём за один заход: панель перерисовывается сама, и найденная раньше кнопка могла уже уйти из окна.
const click = async (pg, sel) => { await pg.waitForSelector(sel, { state: 'attached' }); await pg.evaluate((q) => document.querySelector(q).click(), sel); };

await scenario('мастерская: старый стиль рисуется как раньше (2.3.2)', async (pg) => {
  // Стиль сохранён до 2.3.2: слоёв light, air и других в нём нет.
  const old = { id: 'uold', name: 'Старый', base: 'aura', created: 1, updated: 1, versions: [], css: '', layers: await pg.evaluate(async () => {
    const L = (await import('./js/editor.js')).styleToLayers('aura', {});
    const keep = { theme: L.theme, accent: { ...L.accent }, shape: L.shape, type: { font: L.type.font, weight: L.type.weight, upper: L.type.upper }, effects: L.effects, look: { ...L.look }, player: L.player };
    delete keep.accent.second; delete keep.look.rows; delete keep.look.lib;
    return keep;
  }) };
  const r = await pg.evaluate(async (old) => {
    localStorage.setItem('glow.customStyles', JSON.stringify([old]));
    (await import('./js/editor.js')).registerCustom();
    const { settings } = await import('./js/state.js');
    settings.style = 'uold';
    (await import('./js/ui.js')).refreshTheme();
    return { css: document.getElementById('user-css').textContent.trim(), kit: document.querySelectorAll('.kit-bg > *').length, size: getComputedStyle(document.querySelector('.display')).fontSize, same: localStorage.getItem('glow.customStyles') === JSON.stringify([old]) };
  }, old);
  check(r.css === '' && r.kit === 0 && r.size === '44px' && r.same, `старый стиль изменился: ${JSON.stringify(r)}`);
});

await scenario('мастерская: свет, материал, место в окне, сохранение и перезапуск (2.3.2)', async (pg) => {
  await openStudio(pg);
  await click(pg, '#editor [data-sec="objs"]');
  await click(pg, '#editor [data-ob="add"][data-v="glow"]');
  await sleep(300);
  check(await pg.$('.kit-bg .ob-glow'), 'слой не появился в окне');
  await click(pg, '#editor [data-sec="zones"]');
  await click(pg, '#editor [data-zone="row"]');
  await click(pg, '#editor [data-sw="z_row.own"]');
  await click(pg, '#editor [data-sec="size"]');
  await pg.fill('#editor [data-n="size.row"]', '72');
  await pg.press('#editor [data-n="size.row"]', 'Enter');
  await sleep(300);
  await pg.screenshot({ path: path.join(shots, 'studio.png') });
  await pg.keyboard.press('Control+z');
  await sleep(200);
  check(!(await pg.$eval('#editor [data-n="size.row"]', (e) => e.value)).includes('72'), 'отмена не сработала');
  await click(pg, '#editor [data-act="redo"]');
  await click(pg, '#editor [data-act="save"]');
  await pg.waitForFunction(() => document.querySelector('#editor').classList.contains('hidden'));
  const L = await pg.evaluate(() => JSON.parse(localStorage.getItem('glow.customStyles'))[0].layers);
  check(L.objs.list.length === 1 && L.z_row.own && L.size.row === 72, `сохранилось не всё: ${JSON.stringify([L.objs, L.z_row, L.size])}`);
  await pg.click('#sidebar .nav[data-view="tracks"]');
  await sleep(500);
  const step = await pg.$$eval('.row', (r) => r[1].getBoundingClientRect().top - r[0].getBoundingClientRect().top);
  check(step === 72, `высота строки ${step}`);
  check(await pg.$('.kit-bg .ob-glow'), 'после закрытия мастерской слой пропал');
});

await scenario('мастерская: «Слои» открываются снова и снова (2.3.3)', async (pg) => {
  await openStudio(pg);
  const go = async (k) => { await pg.click(`#editor .st-rail [data-sec="${k}"]`); await sleep(150); };
  const opened = async () => (await pg.$$('#editor .ob-add button')).length > 5 && (await pg.$eval('#editor .st-rail [data-sec="objs"]', (e) => e.getAttribute('aria-current'))) === 'true';
  await go('objs');
  check(await opened(), 'пустые «Слои» не открылись');
  await click(pg, '#editor [data-ob="add"][data-v="glow"]');
  await sleep(300);
  await go('back');
  await go('objs');
  check(await opened(), '«Слои» не открылись после ухода в «Фон»');
  check(await pg.$('.ob-stage .ob-box'), 'рамка слоя не вернулась');
  // Слой не выбран: в окне остаются точки слоёв.
  await click(pg, '#editor [data-ob="sel"][aria-pressed="true"]');
  await go('light');
  await go('objs');
  check(await opened(), '«Слои» не открылись, когда слой не выбран');
  check(await pg.$('.ob-stage [data-pin]'), 'точка слоя не вернулась');
  // Сохранить, открыть этот же стиль ещё раз.
  await click(pg, '#editor [data-act="save"]');
  await pg.waitForFunction(() => document.querySelector('#editor').classList.contains('hidden'));
  await pg.evaluate(async () => { const id = JSON.parse(localStorage.getItem('glow.customStyles'))[0].id; (await import('./js/state.js')).editor.open({ targetId: id }); });
  await pg.waitForSelector('#editor:not(.hidden) .st-rail');
  await sleep(300);
  await go('objs');
  check(await opened(), '«Слои» не открылись у сохранённого стиля');
});

await scenario('мастерская: ползунок не пересчитывает свет на каждой обложке (2.3.3)', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await openStudio(pg);
  await pg.evaluate(async () => (await import('./js/views.js')).go('albums'));
  await click(pg, '#editor [data-sec="size"]');
  await sleep(1800);
  const n = await pg.evaluate(() => new Promise((done) => {
    let edits = 0, i = 0, gap = 0, was = performance.now();
    const mo = new MutationObserver((l) => { edits += l.length; });
    for (const el of document.querySelectorAll('.card-art')) mo.observe(el, { attributes: true });
    const id = setInterval(() => {
      const now = performance.now(); gap = Math.max(gap, now - was); was = now;
      const s = document.querySelector('#editor [data-r="size.gap"]');
      s.value = 5 + i;
      s.dispatchEvent(new Event('input', { bubbles: true }));
      if (++i === 20) { clearInterval(id); done({ edits, gap, cards: document.querySelectorAll('.card-art').length }); }
    }, 25);
  }));
  check(n.cards > 3, `карточек: ${n.cards}`);
  // На загруженной машине шаг сам длиннее паузы, и пересчёт между шагами законный: тогда число не судим.
  check(n.gap > 190 || n.edits < n.cards * 15, `ползунок правил обложки ${n.edits} раз при ${n.cards} карточках`);
  await sleep(1800);
  check(await pg.$('.card-art.lt'), 'после ползунка свет на обложки не вернулся');
});

await scenario('плавность: свет не пересчитывает карточки на ходу, полосы времени сходятся (2.3.4)', async (pg) => {
  await pg.setViewportSize({ width: 1100, height: 700 });
  await pg.dblclick('.row[data-i="0"]');
  await pg.evaluate(async () => (await import('./js/views.js')).go('albums'));
  await pg.waitForSelector('.card-art.lt');
  await sleep(1800);
  // Прокрутка: у карточек, которые уже освещены, грань на ходу не меняется.
  const n = await pg.evaluate(() => new Promise((done) => {
    const c = document.querySelector('#content'), lit = [...document.querySelectorAll('.card-art.lt')];
    let edits = 0, i = 0, gap = 0, was = performance.now();
    const mo = new MutationObserver((l) => { edits += l.length; });
    for (const el of lit) mo.observe(el, { attributes: true });
    const id = setInterval(() => {
      const now = performance.now(); gap = Math.max(gap, now - was); was = now;
      c.scrollTop += 10;
      if (++i === 40) { clearInterval(id); done({ edits, gap, lit: lit.length }); }
    }, 25);
  }));
  check(n.lit > 3, `освещённых карточек: ${n.lit}`);
  // На загруженной машине пауза между шагами законно включает пересчёт: тогда число не судим.
  check(n.gap > 140 || n.edits === 0, `свет правил карточки на ходу ${n.edits} раз`);
  await sleep(1200);
  check(await pg.evaluate(() => { const h = innerHeight; return [...document.querySelectorAll('.card-art')].filter((e) => { const r = e.getBoundingClientRect(); return r.top < h && r.bottom > 0; }).every((e) => e.classList.contains('lt')); }), 'после прокрутки не все карточки освещены');
  // На паузе плеер открывают и закрывают: на обеих полосах одно и то же место.
  await pg.evaluate(async () => { const { engine } = await import('./js/state.js'); engine.pause(); });
  await sleep(500);
  const bars = () => pg.evaluate(() => ['#progress', '#n-progress'].map((q) => document.querySelector(q).style.getPropertyValue('--p')).concat(document.querySelector('#t-cur').textContent, document.querySelector('#n-cur').textContent));
  await pg.click('#pb-cover'); await sleep(900);
  let b = await bars();
  const at = await pg.evaluate(async () => { const { engine } = await import('./js/state.js'); return engine.time / engine.duration; });
  check(at > 0 && Math.abs(+b[1] - at) < 0.001, `плеер открыт, полоса: ${b[1]}, а песня на ${at}`);
  await pg.evaluate(async () => { const { engine } = await import('./js/state.js'); engine.seek(7); });
  await sleep(400);
  await pg.keyboard.press('Escape'); await sleep(900);
  b = await bars();
  check(b[0] === b[1] && b[2] === '0:07', `плеер закрыт, полосы: ${b}`);
});

await scenario('мастерская: живые картины рисуются, свой плеер уходит в пресеты (2.3.2)', async (pg) => {
  await pg.evaluate(async () => { const { settings } = await import('./js/state.js'); settings.labPresets = []; settings.playerLook = (await import('./js/playerlook.js')).normalizePlayer({ name: 'Мой' }); });
  await openStudio(pg);
  await click(pg, '#editor [data-sec="back"]');
  const ids = await pg.$$eval('#editor [data-t="live.id"][data-v]', (b) => b.map((x) => x.dataset.v));
  check(ids.length >= 10, `картин: ${ids.length}`);
  for (const id of ids.filter((x) => x !== 'none')) {
    await click(pg, `#editor [data-t="live.id"][data-v="${id}"]`);
    await sleep(450);
    check(await pg.evaluate(() => document.body.classList.contains('scape')), `картина ${id} не включилась`);
  }
  await click(pg, '#editor [data-act="save"]');
  await sleep(400);
  const r = await pg.evaluate(async () => { const { settings } = await import('./js/state.js'); return [settings.playerLook, settings.labPresets.length]; });
  check(r[0] === null && r[1] === 1, `свой плеер потерян: ${JSON.stringify(r)}`);
});

await scenario('мастерская: свой стиль на основе нуарных держит сцену и ручки (2.3.2)', async (pg) => {
  for (const id of ['orbit', 'horizon', 'tide', 'afterglow']) {
    await pg.evaluate(async (id) => {
      const { settings } = await import('./js/state.js');
      settings.style = id; settings.styleKnobs = { [id]: [0.9, 0.2, 0.7] };
      (await import('./js/ui.js')).refreshTheme();
    }, id);
    await openStudio(pg);
    await click(pg, '#editor [data-act="save"]');
    await pg.waitForFunction(() => document.querySelector('#editor').classList.contains('hidden'));
    await sleep(500);
    const r = await pg.evaluate(async () => {
      const { settings } = await import('./js/state.js'), { STYLES } = await import('./js/theme.js'), N = (await import('./js/scapes.js')).scapeState();
      const st = STYLES[settings.style];
      return { user: !!st.user, live: st.layers.live, id: N.id, dead: N.dead, lift: st.lift };
    });
    check(r.user && r.id === id && !r.dead && r.lift > 0 && r.live.a === 0.9 && r.live.b === 0.2 && r.live.c === 0.7, `${id}: ${JSON.stringify(r)}`);
    await pg.click('#sidebar .nav[data-view="tracks"]');
    await pg.dblclick('.row');
    await sleep(1200);
    await pg.screenshot({ path: path.join(shots, `studio-${id}-list.png`) });
    await pg.click('#pb-cover');
    await sleep(1500);
    await pg.screenshot({ path: path.join(shots, `studio-${id}-now.png`) });
    await pg.keyboard.press('Escape');
    await sleep(700);
  }
});

// ---------- 1.40.1 ----------

await scenario('стиль из картинки: окно, выбор, готовый стиль, отмена и редактор (1.40.1)', async (pg) => {
  await pg.click('#sidebar .nav[data-view="settings"]');
  await pg.click('[data-setpage="style"]');
  await pg.click('[data-cmd="style-pic"]');
  await pg.waitForSelector('.pic-empty [data-pic="file"]');
  await pg.click('[data-pic="file"]');
  await pg.waitForSelector('.pic-win');
  await sleep(500);
  await pg.screenshot({ path: path.join(shots, 'pic-style.png') });
  const bg = () => pg.$eval('.pic-win', (e) => e.getAttribute('style'));
  const dark = await bg();
  await pg.click('[data-pick="light"]:not(.on)');
  check(await bg() !== dark, 'тон не меняется');
  await pg.click('[data-pick="char"][data-v="poster"]');
  check(await pg.$eval('.pw-title', (e) => getComputedStyle(e).textTransform) === 'uppercase', 'характер не меняется');
  await pg.click('[data-pic="use"]');
  await pg.waitForFunction(() => document.body.classList.contains('u-style'));
  await pg.waitForSelector('.pic-win', { state: 'detached' });
  await sleep(900);
  await pg.click('.toast-undo');
  await pg.waitForFunction(() => document.body.classList.contains('style-aura'));
  check(await pg.evaluate(() => JSON.parse(localStorage.getItem('glow.customStyles')).length) === 0, 'отменённый стиль остался в списке');
  // Картинку перетащили в окно — и сразу в редактор.
  await pg.evaluate(() => window.__glowEmit('tauri://drag-drop', { paths: ['C:\\covers\\c2.jpg'] }));
  await pg.waitForSelector('.pic-win');
  await pg.click('[data-pic="edit"]');
  await pg.waitForSelector('#editor:not(.hidden)');
  check(await pg.evaluate(() => document.body.classList.contains('editing') && !document.querySelector('.modal-back:not(.out) .pic-modal')), 'редактор не открылся');
});

await scenario('стиль под жанр альбома: включается, держит ручной выбор, возвращается (1.40.1)', async (pg) => {
  const style = () => mod(pg, 'state', '(m) => m.settings.style');
  const wears = (id) => pg.waitForFunction((id) => document.body.classList.contains(`style-${id}`), id, { timeout: 15000 });
  const play = (i) => pg.evaluate(async (i) => { const m = await import('./js/state.js'); (await import('./js/player.js')).playTracks([m.S.albums[i].tracks[0]], 0); }, i);
  await pg.evaluate(async () => { const m = await import('./js/state.js'); ['Jazz', 'Метал', 'Непонятно'].forEach((g, i) => m.S.albums[i].tracks.forEach((t) => { t.genre = g; })); });
  await play(0);
  await sleep(1900);
  check(await style() === 'aura', 'выключенная настройка сменила стиль');
  await pg.click('#sidebar .nav[data-view="settings"]');
  await pg.click('[data-setpage="auto"]');
  await pg.click('[data-toggle="genreOn"]');
  await wears('premium');
  await pg.waitForSelector('.genre-grid select');
  check((await pg.$$('.genre-grid select')).length === 16, 'не все жанры');
  await pg.evaluate(() => document.querySelector('.genre-grid').scrollIntoView({ block: 'center' }));
  await sleep(800);
  await pg.screenshot({ path: path.join(shots, 'genre-style.png') });
  await play(1);
  await wears('obsidian');
  await play(2);
  await wears('aura');
  // Своя пара и ручной выбор.
  await pg.selectOption('select[data-genre="jazz"]', 'paper');
  await play(0);
  await wears('paper');
  await mod(pg, 'settings', "(m) => m.useStyle('nordic')");
  await sleep(1900);
  check(await style() === 'nordic', 'ручной выбор перебит');
  await play(1);
  await wears('obsidian');
  await pg.click('[data-toggle="genreOn"]');
  await wears('nordic');
});

await scenario('живые кнопки: пружина, материал и звук (1.40.1)', async (pg) => {
  const btn = await pg.$('.view-head .btn.primary');
  const b = await btn.boundingBox();
  const scale = () => btn.evaluate((e) => Number(getComputedStyle(e).scale) || 1);
  await pg.mouse.move(b.x + 12, b.y + 10);
  await pg.mouse.down();
  await sleep(300);
  check(await scale() < 0.98, `кнопка не прожимается: ${await scale()}`);
  await pg.mouse.move(b.x + 12, b.y - 60);
  await pg.mouse.up();
  await sleep(900);
  check(await scale() === 1, 'кнопка не вернулась');
  check(await mod(pg, 'alive', '(m) => m.aliveState().ctx === null'), 'звук включён сам');
  await mod(pg, 'state', "(m) => { m.settings.tapSound = 'soft'; m.settings.style = 'premium'; }");
  await mod(pg, 'settings', "(m) => m.afterSetting('style')");
  await pg.waitForFunction(() => document.body.classList.contains('mat-metal'));
  await sleep(700);
  await pg.click('#c-shuffle');
  check(await mod(pg, 'alive', '(m) => m.aliveState().played') === 2, 'нет щелчка нажатия и отпускания');
  await mod(pg, 'state', '(m) => { m.settings.alive = false; }');
  await mod(pg, 'settings', "(m) => m.afterSetting('alive')");
  check(!(await pg.evaluate(() => /mat-|alive/.test(document.body.className))), 'живые кнопки не выключаются');
});

await scenario('заставка при запуске показывается и уходит сама (1.40.1)', async (pg) => {
  await pg.reload();
  await pg.waitForSelector('#splash', { state: 'attached', timeout: 5000 });
  // Окно создаётся скрытым и показывается один раз, уже с заставкой (1.40.4).
  await pg.waitForFunction(() => window.__glowCalls.includes('window_ready'), null, { timeout: 2000 });
  check(await pg.$('#splash') && await pg.evaluate(() => window.__glowCalls.filter((c) => c === 'window_ready').length === 1), 'окно показано без заставки или дважды');
  await pg.waitForSelector('#splash', { state: 'detached', timeout: 6000 });
  await pg.reload();
  await pg.waitForSelector('#splash', { state: 'attached', timeout: 5000 });
  await pg.keyboard.press('Shift');
  await pg.waitForSelector('#splash', { state: 'detached', timeout: 3000 });
  await pg.waitForSelector('.row');
}, { init: "sessionStorage.setItem('splash', '1');" });

await scenario('смена трека: цвета меняются без лишних перерисовок (1.40.4)', async (pg) => {
  await pg.dblclick('.row >> nth=0');
  await sleep(600);
  // Подряд: сколько раз писались цвета и не застрял ли режим перекраски.
  const r = await pg.evaluate(async () => {
    const p = await import('./js/player.js'), root = document.documentElement;
    let writes = 0; const mo = new MutationObserver(() => writes++); mo.observe(root, { attributes: true, attributeFilter: ['style'] });
    for (let i = 0; i < 5; i++) { p.next(); await new Promise((r) => setTimeout(r, 60)); }
    await new Promise((r) => setTimeout(r, 2500));
    mo.disconnect();
    const { S } = await import('./js/state.js');
    return { writes, tint: root.classList.contains('tint'), css: root.style.getPropertyValue('--accent'), want: S.theme.accent };
  });
  check(r.writes <= 45, `перерисовок: ${r.writes}`);
  check(!r.tint, 'переходы цвета остались выключены');
  check(r.css === r.want, `цвет не дошёл: ${r.css} ≠ ${r.want}`);
  check(!pg.errors.length, pg.errors.join());
});

await scenario('редкие дни: каждый виден по кнопке и убирается (1.40.1)', async (pg) => {
  const show = (k) => mod(pg, 'rare', '(m, k) => m.previewRare(k)', k);
  const drawn = () => pg.evaluate(() => { const c = document.querySelector('#rare'); if (!c) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++; return n; });
  for (const k of ['notes', 'bats', 'cat', 'orbit', 'stars']) {
    await show(k);
    let n = 0;
    for (let i = 0; i < 60 && n < 40; i++) { await sleep(200); n = Math.max(n, await drawn()); }
    check(n >= 40, `${k}: на экране пусто`);
  }
  await show('moon');
  await pg.waitForSelector('#moon .mo-face');
  await sleep(4800);
  await pg.screenshot({ path: path.join(shots, 'moon.png') });
  // Отдельный выключатель (1.40.4): луна уходит, праздники остаются.
  await mod(pg, 'state', '(m) => { m.settings.rareDays = false; }');
  await mod(pg, 'settings', "(m) => m.afterSetting('rareDays')");
  await pg.waitForSelector('#moon', { state: 'detached', timeout: 3000 });
});

// ---------- 2.0: экспериментальные стили ----------

const withStyle = (style, more = {}) => ({ init: `sessionStorage.setItem('mockFiles', JSON.stringify({ settings: ${JSON.stringify(JSON.stringify({ style, ...more }))} }));` });
/** Что видит сцена: выражение от { G, VV, TVS, zones, at }. */
const scene = (pg, expr) => pg.evaluate(`import('./js/expstage.js').then((m) => { const s = m.expState(), { G, VV, TVS, zones, at } = s; return (${expr}); })`);
const sceneClick = async (pg, zone, opts) => {
  const p = await scene(pg, `at('${zone}')`);
  check(p, `на сцене нет «${zone}»`);
  await pg.mouse.move(p.x, p.y);
  await sleep(150);
  await pg.mouse.click(p.x, p.y, opts);
  await sleep(300);
};
const until = async (f, msg, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return; await sleep(100); } throw new Error(msg); };

for (const [id, name] of [['notebook', 'тетрадь'], ['graffiti', 'граффити'], ['kintsugi', 'кинцуги'], ['vhs', 'VHS']]) {
  await scenario(`сцена «${name}»: открывается, управляет песней, переключается и закрывается (2.0)`, async (pg) => {
    await pg.dblclick('.row[data-i="0"]');
    await pg.keyboard.press('n');
    await pg.waitForSelector('#now.exp-ready', { timeout: 15000 });
    const names = await scene(pg, 'zones.map((z) => z.n)');
    for (const n of ['play', 'prev', 'next', 'seek', 'vol', 'like', 'shuf', 'rep']) check(names.includes(n), `нет зоны ${n}`);
    await sleep(2500);
    await pg.screenshot({ path: path.join(shots, `scene-${id}.png`) });
    const playing = () => pg.evaluate(() => document.body.classList.contains('playing'));
    check(await playing(), 'не играет');
    await sceneClick(pg, 'play');
    check(!(await playing()), 'пауза на сцене не сработала');
    await sceneClick(pg, 'play');
    // Перемотка мышью: песня прыгает один раз, когда кнопку отпустили (раньше на каждое движение, и звук рвался).
    await pg.evaluate(() => import('./js/state.js').then(({ engine }) => { const real = engine.seek.bind(engine); window.__seeks = []; engine.seek = (t) => { window.__seeks.push(t); real(t); }; }));
    const bar = await scene(pg, "at('seek')");
    await pg.mouse.move(bar.x, bar.y);
    await sleep(150);
    await pg.mouse.down();
    for (let i = 1; i <= 12; i++) await pg.mouse.move(bar.x + i * 3, bar.y + (i % 2));
    await sleep(150);
    check(await pg.evaluate(() => window.__seeks.length) === 0, 'пока тянут, перематывать рано');
    check(await scene(pg, 'G.scr !== null && Math.abs(G.p - G.scr) < 1e-6'), 'сцена не показывает место, куда тянут');
    await pg.mouse.up();
    check(await pg.evaluate(() => window.__seeks.length) === 1 && await scene(pg, 'G.scr === null'), 'после отпускания нужна одна перемотка');
    const liked = () => pg.evaluate(() => import('./js/state.js').then((m) => m.favs.size));
    const was = await liked();
    await sceneClick(pg, 'like');
    await until(async () => (await liked()) === was + 1, 'сердце не отметило трек', 3000);
    const first = await scene(pg, 'G.tk.id');
    await sceneClick(pg, 'next');
    await until(() => scene(pg, `G.tk.id !== ${JSON.stringify(first)}`), 'сцена не узнала о новом треке');
    const vol = await scene(pg, 'G.vol');
    await pg.mouse.move(640, 300);
    await pg.mouse.wheel(0, 100);
    await until(() => scene(pg, `G.vol < ${vol}`), 'колесо не меняет громкость');
    // Обычный экран и обратно — кнопкой в шапке.
    await pg.mouse.move(640, 20);
    await pg.click('#now-scene');
    await pg.waitForSelector('#now:not(.exp) #now-cover', { state: 'visible' });
    check(!(await pg.$('#now-exp')), 'холст сцены остался');
    await pg.click('#now-scene');
    await pg.waitForSelector('#now.exp-ready', { timeout: 8000 });
    // Кинотекст поверх сцены и окно другого размера.
    await pg.keyboard.press('t');
    await pg.waitForSelector('#now.kino:not(.exp)');
    await pg.keyboard.press('t');
    await pg.waitForSelector('#now.exp-ready', { timeout: 8000 });
    await pg.setViewportSize({ width: 1000, height: 760 });
    await sleep(600);
    check(await pg.$eval('#now-exp', (c) => c.getBoundingClientRect().width <= 1000 && c.width > 600), 'сцена не подстроилась под окно');
    await pg.keyboard.press('Escape');
    await pg.waitForSelector('#now.hidden', { state: 'attached' });
    check(!(await pg.$('#now-exp')), 'сцена не убралась после закрытия');
  }, withStyle(id));
}

await scenario('ручки нуарного стиля: ползунок меняет фон, запоминается и сбрасывается (2.3.2)', async (pg) => {
  await pg.waitForSelector('#scape');
  await pg.evaluate(async () => { (await import('./js/views.js')).go('settings'); });
  await pg.waitForSelector('.style-knobs [data-knob="0"]', { state: 'attached' });
  const knobs = () => pg.evaluate(async () => { const { settings } = await import('./js/state.js'); return (await import('./js/fine.js')).knobsOf('tide', settings); });
  const was = await knobs();
  await pg.evaluate(() => { const r = document.querySelector('[data-knob="0"]'); r.value = 90; r.dispatchEvent(new Event('input', { bubbles: true })); });
  check((await knobs())[0] === 0.9, 'ползунок не изменил ручку');
  check((await knobs())[1] === was[1], 'сдвинулась чужая ручка');
  await pg.evaluate(() => document.querySelector('[data-cmd="knobs-reset"]').click());
  check(JSON.stringify(await knobs()) === JSON.stringify(was), 'сброс не вернул ручки');
}, withStyle('tide'));

const SCAPE_NAMES = [['haze', 'Morning Haze'], ['halo', 'Halo'], ['sunset', 'Sunset'], ['orbit', 'Orbit'], ['horizon', 'Horizon'], ['tide', 'Tide'], ['afterglow', 'Afterglow']];
for (const [id, name] of SCAPE_NAMES) {
  await scenario(`стиль ${name}: фон рисуется, идёт за песней, засыпает на паузе и убирается (2.0)`, async (pg) => {
    const st = (f) => mod(pg, 'scapes', `(m) => { const N = m.scapeState(); return ${f}; }`);
    // Разброс яркости по холсту: пустой или залитый одним цветом фон — ошибка.
    const spread = () => mod(pg, 'scapes', '(m) => { const N = m.scapeState(), g = N.gl; m.scapeFrame(0.016); const w = N.cv.width, h = N.cv.height, d = new Uint8Array(w * h * 4); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, d); let a = 255, b = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; a = Math.min(a, v / 3); b = Math.max(b, v / 3); } return b - a; }');
    check(await st('N.cv && N.cv.parentNode === document.body && !N.dead'), 'в окне нет фона');
    await pg.dblclick('.row[data-i="0"]');
    await sleep(800);
    check(await spread() > 20, 'фон окна пустой');
    await pg.screenshot({ path: path.join(shots, `scape-${id}-list.png`) });
    await pg.keyboard.press('n');
    await pg.waitForFunction(() => document.querySelector('body.now-open > #scape'), null, { timeout: 5000 });
    await sleep(1500);
    check(await spread() > 20, 'фон плеера пустой');
    check(await pg.evaluate(() => !document.querySelector('#now-title').classList.contains('dance')), 'буквы названия прыгают');
    await pg.screenshot({ path: path.join(shots, `scape-${id}-now.png`) });
    // Полоса песни видна и тогда, когда у трека посчитана волна (в окне и на экране песни).
    for (const el of ['#progress', '#n-progress']) {
      const seen = await pg.evaluate((q) => { const e = document.querySelector(q), had = e.classList.contains('wave'); e.classList.add('wave'); let w = e.querySelector('.sl-wave'), own = !w; if (own) { w = document.createElement('div'); w.className = 'sl-wave'; e.prepend(w); }
        const line = [getComputedStyle(e, '::before').opacity, getComputedStyle(e.querySelector('.sl-fill')).opacity].every((x) => x === '1'), wave = getComputedStyle(w).display !== 'none'; if (own) w.remove(); if (!had) e.classList.remove('wave'); return line || wave; }, el);
      check(seen, `полоса ${el} пропала`);
    }
    if (id === 'halo') {
      const box = await pg.evaluate(() => { const a = document.querySelector('#scape-ring').offsetWidth, b = document.querySelector('#now-cover').offsetWidth; return a - b; });
      check(box === 32, `контур не по обложке: ${box}`);
      // Контур идёт вровень с полосой: и пока её тянут (песня ещё не перемотана), и после отпускания, без скачка.
      const at = () => pg.evaluate(() => [+document.querySelector('#scape-ring').style.getPropertyValue('--p'), +document.querySelector('#n-progress').style.getPropertyValue('--p')]);
      const r = await pg.evaluate(() => { const b = document.querySelector('#n-progress').getBoundingClientRect(); return { x: b.left, w: b.width, y: b.top + b.height / 2 }; });
      await pg.keyboard.press('Space'); await sleep(300);
      for (const to of [0.8, 0.25]) {
        await pg.evaluate(() => { window.__ring = []; const e = document.querySelector('#scape-ring'); window.__ro = new MutationObserver(() => window.__ring.push(+e.style.getPropertyValue('--p'))); window.__ro.observe(e, { attributes: true, attributeFilter: ['style'] }); });
        await pg.mouse.move(r.x + r.w * 0.5, r.y); await pg.mouse.down(); await pg.mouse.move(r.x + r.w * to, r.y);
        await pg.waitForFunction((v) => Math.abs(+document.querySelector('#scape-ring').style.getPropertyValue('--p') - v) < 0.01, to, { timeout: 8000 });
        const steps = await pg.evaluate(() => { window.__ro.disconnect(); return new Set(window.__ring).size; });
        check(steps >= 4, `контур прыгнул за полосой: шагов ${steps}`);
        await pg.mouse.up(); await sleep(700);
        const [a, b] = await at();
        check(Math.abs(a - b) < 0.02, `контур разошёлся с полосой: ${a} и ${b}`);
      }
      await pg.keyboard.press('Space');
    }
    // Пауза: фон замирает, а перемотка на паузе всё равно двигает его.
    await pg.keyboard.press('Space');
    await pg.waitForFunction(async () => !(await import('./js/scapes.js')).scapeState().raf, null, { timeout: 15000 });
    await pg.evaluate(async () => { const { engine } = await import('./js/state.js'); engine.seek(engine.duration * 0.9); });
    await pg.waitForFunction(async () => (await import('./js/scapes.js')).scapeState().at > 0.85, null, { timeout: 15000 });
    if (id === 'sunset') {
      await pg.waitForFunction(() => document.body.classList.contains('scape-night'), null, { timeout: 5000 });
      await pg.screenshot({ path: path.join(shots, 'scape-sunset-night.png') });
    }
    // Текст на весь экран прячет обложку: её отсвет гаснет вместе с ней, даже на паузе, и потом возвращается.
    await mod(pg, 'kinetic', '(m) => m.toggleKino(true)');
    await pg.waitForFunction(async () => (await import('./js/scapes.js')).scapeState().shown < 0.02, null, { timeout: 15000 });
    await pg.screenshot({ path: path.join(shots, `scape-${id}-kino.png`) });
    await mod(pg, 'kinetic', '(m) => m.toggleKino(false)');
    await pg.waitForFunction(async () => (await import('./js/scapes.js')).scapeState().shown > 0.98, null, { timeout: 15000 });
    // Курсор: по умолчанию фон на него не отвечает, с настройкой отвечает.
    await pg.mouse.move(300, 300); await pg.mouse.move(500, 420, { steps: 5 });
    check(await st('N.m[0] === 0 && !N.mv'), 'курсор двигает фон без разрешения');
    if (id === 'haze') {
      await pg.evaluate(async () => { (await import('./js/state.js')).settings.scapeCursor = true; });
      await pg.mouse.move(300, 300); await pg.mouse.move(700, 420, { steps: 8 });
      check(await st('N.m[0] !== 0'), 'настройка курсора не работает');
    }
    // Другой стиль: ни холста, ни классов, ни контура.
    await pg.evaluate(async () => { (await import('./js/state.js')).settings.style = 'aura'; (await import('./js/settings.js')).afterSetting('style'); });
    await sleep(600);
    check(await pg.evaluate(() => !document.querySelector('#scape, #scape-ring') && !document.body.matches('.scape, .scape-night')), 'после смены стиля что-то осталось');
  }, withStyle(id));
}

await scenario('сцена VHS: своё видео, ручка «Канал», приближение, звуки (2.0)', async (pg) => {
  await pg.evaluate(() => { const real = window.__TAURI__.core.invoke; window.__TAURI__.core.invoke = (c, a) => { if (c === 'audio_set' && a.p.tv !== undefined) window.__tv = a.p.tv; return c === 'pick_file' ? Promise.resolve('D:\\clip.webm') : real(c, a); }; });
  await pg.dblclick('.row[data-i="0"]');
  await pg.keyboard.press('n');
  await pg.waitForSelector('#now.exp-ready', { timeout: 15000 });
  const playing = () => pg.evaluate(() => document.body.classList.contains('playing'));
  // Видео ещё нет: ручка сама спрашивает файл и включает «Песня + видео».
  await sceneClick(pg, 'tvk');
  await until(() => scene(pg, 'VV.m === 1 && !VV.l[0].el.paused'), 'видео не появилось');
  check(await scene(pg, 'VV.l[0].el.muted') && await playing(), 'под песню видео должно молчать');
  await sceneClick(pg, 'tvk');
  await until(() => scene(pg, 'VV.on()'), 'нет режима «Только видео»');
  check(!(await playing()) && !(await scene(pg, 'VV.l[0].el.muted')), 'песня должна замолчать, видео — зазвучать');
  await pg.keyboard.press('Space');
  await until(() => scene(pg, 'VV.l[0].el.paused'), 'пробел не остановил видео');
  await pg.keyboard.press('Space');
  // Приближение: камера подъезжает, пульт на экране, Escape возвращает, а не закрывает плеер.
  await sceneClick(pg, 'tvz');
  await until(async () => { await pg.mouse.move(600 + Math.random() * 40, 400); return scene(pg, "zones.some((z) => z.n === 'tvo')"); }, 'нет пульта вблизи');
  await sleep(500);
  await pg.screenshot({ path: path.join(shots, 'scene-vhs-near.png') });
  await pg.keyboard.press('Escape');
  check(!(await scene(pg, 'VV.zoom')) && await pg.$('#now.exp'), 'Escape должен отдалить');
  await sceneClick(pg, 'tvs');
  check(!(await scene(pg, 'TVS.on')), 'решётка не выключает звук телевизора');
  // Колесо над ручкой — назад к обложке, песня возвращается.
  const k = await scene(pg, "at('tvk')");
  await pg.mouse.move(k.x, k.y);
  for (let i = 0; i < 2; i++) { await pg.mouse.wheel(0, -100); await sleep(500); }
  await until(async () => (await scene(pg, 'VV.m')) === 0 && playing(), 'песня не вернулась');
  await pg.keyboard.press('Escape');
  await pg.waitForSelector('#now.hidden', { state: 'attached' });
  check(await pg.evaluate(() => import('./js/state.js').then((m) => m.settings.tvVideos.length === 1)), 'видео не запомнилось');
  // Настройки: раздел «Экспериментальные».
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-setpage="exp"]');
  await pg.waitForSelector('[data-fold="exp"] [data-style="kintsugi"]', { state: 'visible' });
  await sleep(500);
  await pg.screenshot({ path: path.join(shots, 'settings-exp.png') });
  await pg.click('[data-cmd="tv-clear"]');
  check(await pg.evaluate(() => import('./js/state.js').then((m) => m.settings.tvVideos.length === 0)), 'видео не убрались');
}, withStyle('vhs'));

// ---------- 1.40.2 ----------

await scenario('настройки по блокам: раскрываются на месте, «Раскрыть все», поиск, Ctrl+K, плавно (1.40.4)', async (pg) => {
  await pg.click('#sidebar .nav[data-view="settings"]');
  const heads = () => pg.$$eval('.set-group:not([hidden]) > .heading', (e) => e.filter((x) => x.offsetParent || x.parentNode.offsetParent).map((x) => x.textContent.trim()));
  const blocks = () => pg.$$eval('.set-blocks:not([hidden]) .set-block:not([hidden])', (e) => e.map((x) => x.dataset.setpage));
  const opened = () => pg.$$eval('.set-blocks:not([hidden]) .set-block.open', (e) => e.map((x) => x.dataset.setpage).join());
  // Каждая группа где-то лежит, каждый блок не пустой, соседи остаются на экране.
  check(await pg.evaluate(async () => { const { homeOf } = await import('./js/setpages.js'); return [...document.querySelectorAll('.set-group > .heading')].filter((h) => homeOf(h.textContent.trim()).rank === 999).map((h) => h.textContent).join(); }) === '', 'группа без места');
  for (const t of await pg.$$eval('[data-settab]', (e) => e.map((x) => x.dataset.settab))) {
    await pg.click(`[data-settab="${t}"]`);
    const all = await blocks();
    for (const p of all) {
      await pg.click(`[data-setpage="${p}"]`);
      check(await pg.$$eval(`[data-fold="${p}"] .set-group:not([hidden])`, (e) => e.length) >= 1, `блок ${t}/${p} пустой`);
      check((await blocks()).join() === all.join() && await opened() === p, `${t}/${p}: соседние блоки пропали`);
      await pg.click(`[data-setpage="${p}"]`);
      check(await opened() === '' && !(await pg.isVisible(`[data-fold="${p}"]`)), `${t}/${p}: не свернулся`);
    }
  }
  // Два блока сразу, Esc сворачивает последний, повторный вход — всё свёрнуто.
  await pg.click('[data-settab="look"]');
  await pg.click('[data-setpage="light"]');
  await pg.click('[data-setpage="anim"]');
  check(await opened() === 'light,anim', `раскрыто: ${await opened()}`);
  await pg.keyboard.press('Escape');
  check(await opened() === 'light', 'Esc свернул не то');
  await pg.click('#sidebar .nav[data-view="settings"]');
  check(await opened() === '', 'заново вошли — а блоки раскрыты');
  // По кадрам: нижние блоки съезжают в одну сторону, содержимое не отстаёт и не налезает.
  await sleep(500);
  const fr = await pg.evaluate(() => new Promise((done) => {
    const out = [], low = () => document.querySelector('[data-setpage="now"]'); // анализ музыки может перерисовать страницу
    document.querySelector('[data-setpage="light"]').click();
    const t0 = performance.now();
    (function f() {
      out.push(Math.round(low().getBoundingClientRect().top));
      if (performance.now() - t0 < 800) requestAnimationFrame(f); else done(out);
    })();
  }));
  check(fr.every((y, i) => !i || y >= fr[i - 1] - 1) && fr.at(-1) - fr[0] > 100, `блоки дёргаются: ${fr.join()}`);
  // «Раскрыть все» — сплошной список с заголовками, как раньше, и это запоминается.
  await pg.click('.set-blocks:not([hidden]) [data-setall]');
  check(!(await blocks()).length && (await heads()).length > 12, 'не всё раскрылось');
  await pg.click('#sidebar .nav[data-view="settings"]');
  check(!(await blocks()).length, '«Раскрыть все» забылось');
  await pg.click('.set-blocks:not([hidden]) [data-setall]');
  check((await blocks()).length > 6, 'не свернулось');
  // Поиск находит страницу по имени, быстрый поиск открывает сразу её.
  await pg.fill('#set-q', 'свет и стекло');
  check((await heads()).includes('Свет и материал'), 'поиск не нашёл страницу');
  await pg.fill('#set-q', '');
  await pg.keyboard.press('Control+k');
  await pg.fill('#pal-in', 'эксклюзивный режим');
  await sleep(150);
  await pg.keyboard.press('Control+Enter');
  await pg.waitForSelector('.set-row.found');
  check(await opened() === 'out' && /Эксклюзивный/.test(await pg.textContent('.set-row.found')), `Ctrl+K привёл не туда: ${await heads()}`);
  // Сообщение с кнопкой.
  await pg.evaluate(async () => (await import('./js/setpages.js')).toastGo('Включён режим без интернета', 'online'));
  await pg.click('.toast-undo');
  check((await heads()).join() === 'Интернет', 'кнопка в сообщении не открыла раздел');
  await pg.screenshot({ path: path.join(shots, 'set-blocks.png') });
  check(!pg.errors.length, pg.errors.join());
});

// ================= 2.0 =================

const inApp = (pg, f, a) => pg.evaluate(f, a);

await scenario('3D-дом: окно, полка, пластинка из сцены и проверка скорости (2.0)', async (pg) => {
  await pg.evaluate(async () => (await import('./js/views.js')).go('home3d'));
  await sleep(300);
  await pg.screenshot({ path: path.join(shots, 'home3d.png') });
  await pg.click('.w3-card[data-w3d="car"]');
  // Первый вход (2.1.1): сначала окно с видеокартой и советом, без выбора ничего не открывается.
  await pg.waitForSelector('.w3-gate');
  check(!(await inApp(pg, () => window.__w3d)), 'дом открылся без вопроса');
  await pg.screenshot({ path: path.join(shots, 'home3d-gate.png') });
  await pg.click('[data-gate="bench"]');
  await pg.waitForFunction(() => (window.__w3d || []).some((x) => x[1] && x[1].bench));
  await inApp(pg, () => window.__TAURI__.event.emit('w3d-cmd', { k: 'bench', fps: 90, low: 70, gpu: 'Test GPU' }));
  await pg.waitForSelector('.w3-gate');
  check(/90 кадров.*полная/.test(await pg.textContent('.w3-gate')), 'после проверки окно не вернулось с советом');
  await inApp(pg, () => { window.__w3d.length = 0; });
  await pg.click('[data-gate="full"]');
  await pg.waitForFunction(() => window.__w3d && window.__w3d.length);
  const open = await inApp(pg, () => window.__w3d[0]);
  check(open[1].scene === 'car' && open[1].lite === false, `открылось не то: ${JSON.stringify(open)}`);
  const cmd = (p) => inApp(pg, (x) => window.__TAURI__.event.emit('w3d-cmd', x), p);
  await cmd({ k: 'hello' });
  const hello = await inApp(pg, () => window.__sent.find((x) => x[2].hello));
  check(hello[0] === 'world3d' && hello[2].albums.length === 6 && hello[2].albums[0][5].length > 1, 'на полку пришли не все альбомы');
  const al = hello[2].albums[2], paths = al[5].map((t) => t[0]);
  await cmd({ k: 'play', path: paths[1], list: paths });
  await sleep(500);
  const st = () => inApp(pg, async () => { const { S, engine } = await import('./js/state.js'); return { q: S.queue, i: S.qi, on: engine.playing, t: engine.time }; });
  let s = await st();
  check(s.q.slice(0, paths.length).join() === paths.join() && s.i === 1 && s.on, 'пластинка не заиграла');
  await cmd({ k: 'seek', t: 6 }); await sleep(200);
  check((await st()).t >= 5.9, 'перемотка из сцены не сработала');
  await cmd({ k: 'pause' }); await sleep(150);
  check(!(await st()).on, 'пауза из сцены не сработала');
  await cmd({ k: 'vol', v: 0.3 });
  check((await inApp(pg, async () => (await import('./js/state.js')).settings.volume)) === 0.3, 'громкость не дошла');
  const last = await inApp(pg, () => window.__sent.at(-1)[2].st);
  check(last && last.path === paths[1], 'сцене не сообщили, что играет');
  // Праздники: выбор уходит в сцену сразу, а выбор из сцены виден в настройках.
  check(hello[2].fest && hello[2].fest.pref === 'auto' && hello[2].fest.on, 'сцена не узнала про праздники');
  await pg.selectOption('[data-set="w3dFest"]', 'ny'); await sleep(200);
  check((await inApp(pg, () => window.__sent.filter((x) => x[2].fest).at(-1)[2].fest)).pref === 'ny', 'сцене не сообщили про праздник');
  await cmd({ k: 'fest', v: 'off' }); await sleep(200);
  check((await pg.inputValue('[data-set="w3dFest"]')) === 'off', 'выбор из сцены не виден в настройках');
  // Проверка скорости: слабая карта, значит, дальше открывается Lite, а машины в ней нет.
  await pg.click('[data-w3dbench]');
  await pg.waitForFunction(() => window.__w3d.some((x) => x[1] && x[1].bench));
  await cmd({ k: 'bench', fps: 31, low: 22, gpu: 'Test' });
  await sleep(200);
  check(/31 кадров.*Lite/.test(await pg.textContent('.w3-set')), 'нет совета после проверки');
  await pg.click('.view-head [data-w3d="room"]');
  await sleep(100);
  check((await inApp(pg, () => window.__w3d.at(-1)[1])).lite === true, 'после проверки открылась не Lite');
  await pg.screenshot({ path: path.join(shots, 'home3d-lite.png') });
});

await scenario('Доп. контент и переехавшие настройки (2.0)', async (pg) => {
  const show = (tab, label, page) => inApp(pg, async ([a, b, c]) => (await import('./js/setpages.js')).showSetting(a, b, c), [tab, label, page]);
  await show('extra', 'Быстрая модель субтитров', 'asr');
  await pg.waitForSelector('#asr-b-fast:visible');
  await pg.screenshot({ path: path.join(shots, 'extra.png') });
  await pg.click('#asr-b-fast');
  await pg.waitForFunction(() => /Удалить/.test(document.querySelector('#asr-b-fast').textContent));
  await pg.click('#asr-b-fast');
  await pg.waitForFunction(() => /Скачать/.test(document.querySelector('#asr-b-fast').textContent));
  const home = await inApp(pg, () => { const o = {}; for (const g of document.querySelectorAll('.set-group')) for (const r of g.querySelectorAll('.set-row .lbl > div:first-child')) o[(r.firstChild || r).textContent.trim()] = `${g.dataset.tab}/${g.dataset.page}`; return o; });
  for (const [k, v] of [['Полоса перемотки', 'look/now'], ['Почерк трека в списках', 'look/lists'], ['Темп и тональность в списках', 'look/lists'], ['Папка с текстами .lrc', 'online/texts'], ['Быстрее: UVR-MDX-Net Inst HQ 5', 'extra/karmodel'], ['Версия 3D-дома', 'extra/w3d'], ['Капсулы времени', 'library/tidy']]) check(home[k] === v, `«${k}» лежит в ${home[k]}, а не в ${v}`);
});

await scenario('капсула времени: песня прячется, приходит без названия и сама не играет (2.0)', async (pg) => {
  const t = await inApp(pg, async () => { const { S } = await import('./js/state.js'); const t = S.tracks[3]; S.queue = S.tracks.slice(0, 6).map((x) => x.path); S.qi = 0; return { path: t.path, title: t.title, n: S.tracks.length }; });
  await pg.click('.row >> nth=3', { button: 'right' });
  await pg.click('[data-m="capsule"]');
  await pg.fill('#cap-note', 'Привет из прошлого');
  await sleep(250);
  await pg.screenshot({ path: path.join(shots, 'capsule-seal.png') });
  await pg.click('#cap-ok');
  await sleep(250);
  const c = await inApp(pg, async () => { const { S, meta } = await import('./js/state.js'); return { n: S.tracks.length, full: S.full.length, q: S.queue, cap: meta.capsules[0] }; });
  check(c.n === t.n - 1 && c.full === t.n && !c.q.includes(c.cap.path), 'трек не спрятался');
  check(Math.abs(c.cap.open - c.cap.at - 365 * 864e5) < 1000, 'срок не год');
  // Год спустя.
  await inApp(pg, async () => { const { meta } = await import('./js/state.js'); meta.capsules[0].open = Date.now() - 1000; (await import('./js/capsule.js')).checkCapsules(); });
  await pg.waitForSelector('.cap-pill');
  check(!(await pg.textContent('.cap-pill')).includes(c.cap.title), 'табличка выдала название');
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'capsule-pill.png') });
  check(!(await inApp(pg, async () => (await import('./js/state.js')).engine.playing)), 'капсула заиграла сама');
  await pg.click('[data-cap="open"]');
  await sleep(1900);
  await pg.screenshot({ path: path.join(shots, 'capsule-open.png') });
  const txt = await pg.textContent('.cap-open');
  check(txt.includes(c.cap.title) && txt.includes('Привет из прошлого'), 'нет песни или записки');
  await pg.click('#cap-play');
  await sleep(300);
  const after = await inApp(pg, async () => { const { S, curTrack } = await import('./js/state.js'); return [S.tracks.length, curTrack().path]; });
  check(after[0] === t.n && after[1] === c.cap.path, 'песня не вернулась');
});

await scenario('режим винила: без пропусков и перемотки, стороны переворачиваются (2.0)', async (pg) => {
  await inApp(pg, async () => { const { S } = await import('./js/state.js'); (await import('./js/views.js')).go('album', S.albums[0].key); });
  await pg.click('[data-cmd="vinyl"]');
  await pg.waitForSelector('.vn-pill');
  await sleep(500);
  await pg.screenshot({ path: path.join(shots, 'vinyl.png') });
  const st = () => inApp(pg, async () => { const { S, engine } = await import('./js/state.js'); const V = (await import('./js/vinyl.js')).vinylState(); return { i: S.qi, t: engine.time, on: engine.playing, edge: V && V.edge, wait: V && V.wait }; });
  await pg.click('#c-next');
  let s = await st();
  check(s.i === 0 && s.on, 'песню удалось пропустить');
  await inApp(pg, async () => (await import('./js/state.js')).engine.seek(9));
  check((await st()).t < 5, 'удалось перемотать');
  const end = () => inApp(pg, async () => (await import('./js/state.js')).engine.dispatchEvent(new Event('ended')));
  for (let i = 0; i < s.edge[0]; i++) await end();
  check((await st()).i === s.edge[0], 'сторона идёт не по порядку');
  await end();
  await pg.waitForSelector('.vn-disc');
  await sleep(300);
  await pg.screenshot({ path: path.join(shots, 'vinyl-flip.png') });
  s = await st();
  check(s.wait && !s.on, 'после стороны А музыка не остановилась');
  await pg.click('.modal-foot [data-flip]');
  await sleep(1100);
  s = await st();
  check(!s.wait && s.on && s.i === s.edge[0] + 1, 'сторона Б не заиграла');
  // Перевернуть можно и посреди стороны: туда и обратно.
  await pg.click('.vn-pill [data-turn]'); await sleep(200);
  check((await st()).i === 0 && (await st()).on, 'обратно на сторону А не перевернулась');
  await pg.click('.vn-pill [data-turn]'); await sleep(200);
  check((await st()).i === s.edge[0] + 1, 'на сторону Б посреди песни не перевернулась');
  // Другая музыка снимает пластинку, и кнопки снова работают.
  await inApp(pg, async () => { const { S } = await import('./js/state.js'); (await import('./js/player.js')).playTracks(S.tracks, 2); });
  check(!(await st()).edge && !(await pg.$('.vn-pill:not(.out)') && (await sleep(400), await pg.$('.vn-pill'))), 'пластинка не снялась');
  const i0 = (await st()).i;
  await pg.click('#c-next');
  check((await st()).i === i0 + 1, 'после пластинки не работает «дальше»');
});

await scenario('«Что умеет Glow»: примеры, фильтр, переход из «?» (2.0)', async (pg) => {
  await inApp(pg, async () => (await import('./js/views.js')).go('know'));
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'know.png') });
  const n = await pg.$$eval('.kn-card', (x) => x.length), fresh = await pg.$$eval('.kn-card.fresh', (x) => x.length);
  check(n >= 12 && fresh > 8, `карточек ${n}, новых ${fresh}`);
  await inApp(pg, async () => { const { settings } = await import('./js/state.js'); settings.dj = true; });
  await inApp(pg, async () => (await import('./js/views.js')).go('know'));
  check(!(await pg.$('.kn-card.fresh[data-know="dj"]')), 'отметка у диджея не погасла');
  await pg.click('#kn-only');
  check((await pg.$$eval('.kn-card:not([hidden])', (x) => x.length)) < n, 'фильтр не работает');
  await pg.click('[data-try="capsule"]');
  check((await inApp(pg, async () => (await import('./js/state.js')).S.view.name)) === 'tracks', '«К трекам» не сработало');
  await inApp(pg, async () => (await import('./js/setpages.js')).showSetting('player', 'Диджей', 'trans'));
  await pg.click('.help-q[data-help="Диджей"]');
  await pg.click('.help-more');
  await sleep(300);
  check(await pg.$('.kn-card.pick[data-know="dj"]'), 'из «?» карточка не открылась');
  await pg.evaluate(() => document.querySelector('#content').scrollTo(0, 700));
  await sleep(200);
  await pg.screenshot({ path: path.join(shots, 'know2.png') });
});

await scenario('столбцы списка: выбор, меню остаётся, узкое окно, «Как было» (2.1)', async (pg) => {
  const st = () => pg.evaluate(() => { const h = document.querySelector('.tl-head'), r = document.querySelector('.row'); return { head: h.innerText, n: h.children.length, rn: r.children.length, same: getComputedStyle(h).gridTemplateColumns === getComputedStyle(r).gridTemplateColumns }; });
  const was = await st();
  check(was.same && was.n === was.rn, 'шапка не совпала со строками');
  await pg.click('.tl-head', { button: 'right', position: { x: 200, y: 10 } });
  await pg.click('#menu [data-m="year"]');
  await pg.click('#menu [data-m="bpm"]');
  check(await pg.isVisible('#menu [data-m="genre"]'), 'меню закрылось после первого столбца');
  let s = await st();
  check(/год/i.test(s.head) && /bpm/i.test(s.head) && s.same && s.n === s.rn && s.n === was.n + 2, `столбцы не появились: ${s.head}`);
  await pg.screenshot({ path: path.join(shots, 'cols.png') });
  await pg.keyboard.press('Escape');
  await pg.setViewportSize({ width: 820, height: 700 });
  await sleep(300);
  s = await st();
  check(!/bpm/i.test(s.head) && s.same && s.n === s.rn, `в узком окне лишнее осталось: ${s.head}`);
  await pg.setViewportSize({ width: 1280, height: 800 });
  await sleep(300);
  await pg.click('.tl-head', { button: 'right', position: { x: 200, y: 10 } });
  await pg.click('#menu [data-m="reset"]');
  check((await st()).head === was.head, '«Как было» не вернуло столбцы');
});

await scenario('визуализатор: G, сцены, закрепить, выход; свет по инструментам (2.1)', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await pg.evaluate(() => document.activeElement.blur());
  await pg.keyboard.press('g');
  await pg.waitForSelector('#milk-hud');
  await pg.waitForFunction(async () => { const m = (await import('./js/milkshow.js')).milkState(); return m.on && m.eng && m.eng.frames > 3; });
  const now = () => inApp(pg, async () => (await import('./js/milkshow.js')).milkState().eng.now.id);
  const a = await now();
  await pg.keyboard.press(']');
  await pg.waitForFunction(async (a) => (await import('./js/milkshow.js')).milkState().eng.now.id !== a, a);
  await pg.keyboard.press('p');
  check(await inApp(pg, async () => (await import('./js/milkshow.js')).milkState().lock), 'сцена не закрепилась');
  await pg.screenshot({ path: path.join(shots, 'milk.png') });
  // 2.2: у «Кино» и пейзажей не остаётся полосы сверху, плеер поверх картины, табличка над полосой трека, название видно всегда.
  for (const id of ['aurora', 'halo', 'anime']) {
    await rewind(pg);
    const r = await inApp(pg, async (id) => {
      const { settings } = await import('./js/state.js'); settings.style = id; (await import('./js/settings.js')).afterSetting('style');
      await new Promise((r) => setTimeout(r, 900));
      const n = document.querySelector('#now'), q = (x) => n.querySelector(x).getBoundingClientRect();
      return { top: parseFloat(getComputedStyle(n, '::after').top), z: getComputedStyle(n.querySelector('.now-bottom')).zIndex, hud: q('#milk-hud').bottom, bar: q('.now-bottom').top, tag: q('#milk-now').width > 0 && n.querySelector('#milk-now').classList.contains('show') };
    }, id);
    check(r.top > 400 && r.z === '4' && r.hud <= r.bar && r.tag, `визуализатор в стиле ${id}: ${JSON.stringify(r)}`);
  }
  await pg.keyboard.press('Escape');
  await sleep(600);
  check(await inApp(pg, async () => { const { S } = await import('./js/state.js'); return S.nowOpen && !(await import('./js/milkshow.js')).milkOn(); }), 'Esc закрыл не визуализатор');
  await inApp(pg, async () => { const { settings } = await import('./js/state.js'); settings.instLight = true; (await import('./js/settings.js')).afterSetting('instLight'); });
  await pg.waitForSelector('#ilight', { state: 'attached' });
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'instlight.png') });
  await inApp(pg, async () => { const { settings } = await import('./js/state.js'); settings.instLight = false; (await import('./js/settings.js')).afterSetting('instLight'); });
  check(!(await pg.$('#ilight')), 'свет не погас');
});

await scenario('клип: окно, просмотр, съёмка в MP4 (2.1)', async (pg) => {
  await pg.dblclick('.row[data-i="0"]');
  await pg.evaluate(() => document.activeElement.blur());
  await pg.keyboard.press('c');
  await pg.click('[data-clip="clipLook"][data-v="light"]');
  await pg.click('[data-clip="clipSize"][data-v="square"]');
  await pg.waitForFunction(() => !document.querySelector('.clip-wait.on'));
  check(await inApp(pg, async () => !(await import('./js/state.js')).engine.playing), 'песня играет поверх клипа');
  await pg.screenshot({ path: path.join(shots, 'clip.png') });
  await inApp(pg, async () => { const c = (await import('./js/clip.js')).clipState(); c.len = 1; c.start = 2; });
  await pg.click('#clip-go');
  await pg.waitForFunction(() => /Готово|H\.264/.test(document.querySelector('#clip-msg').textContent), null, { timeout: 60000 });
  // В сборке браузера без H.264 (тестовый Chromium) снять нельзя: тогда Glow должен честно об этом сказать.
  if (/Готово/.test(await pg.textContent('#clip-msg'))) {
    const f = await pg.evaluate(() => window.__clip);
    check(f.head === 'ftyp' && f.size > 5000 && f.kept && f.name, `файл не похож на MP4: ${JSON.stringify(f)}`);
  } else pg.errors.length = 0;
  await pg.click('.modal [data-close]');
  await sleep(300);
  check(await inApp(pg, async () => (await import('./js/state.js')).engine.playing), 'после закрытия песня не продолжилась');
});

// ================= 2.2 =================

const EAR22 = `const P=(a,k)=>{const al=['Afterglow','Midnight Static','Город спит','Prism','Slow Waves','Тёплые лампы'][a];return 'C:\\\\Music\\\\'+al+'\\\\'+(k+1)+'.wav#'+(a*9+k+1)};const A={};for(let a=0;a<6;a++)for(let k=0;k<9;k++)A[P(a,k)]=Array.from({length:22},(_,j)=>(a*53+j*41+k*5)%255);sessionStorage.setItem('ear','1');sessionStorage.setItem('earAll',JSON.stringify(A));`;
const SKY22 = "sessionStorage.setItem('bigLib','2400');sessionStorage.setItem('tasteMap','1');sessionStorage.setItem('ear','1');const A={};for(let i=0;i<2400;i++)A[`D:\\\\Big\\\\${Math.floor((i*7919%997)/997*90)}\\\\${i}.flac`]=Array.from({length:22},(_,k)=>(i*(k+3)*37)%255);sessionStorage.setItem('earAll',JSON.stringify(A));";
const HIST22 = `
const P=(a,k)=>{const al=['Afterglow','Midnight Static','Город спит','Prism','Slow Waves','Тёплые лампы'][a];return 'C:\\\\Music\\\\'+al+'\\\\'+(k+1)+'.wav#'+(a*9+k+1)};const h=[],plays={},now=Date.now()/1000;
for(let d=400;d>=0;d--){const n=(d*7919)%9;for(let i=0;i<n;i++){const p=P((d*3+i)%6,(d+i*i)%9);h.push({p,t:Math.floor(now-d*86400-i*300)});plays[p]=(plays[p]||0)+1}}
h.sort((a,b)=>a.t-b.t);sessionStorage.setItem('mockFiles',JSON.stringify({settings:JSON.stringify({magView:true}),meta:JSON.stringify({history:h,plays,last:{},ratings:{},playlists:[],favorites:[]})}));
const A={};for(let a=0;a<6;a++)for(let k=0;k<9;k++)A[P(a,k)]=Array.from({length:22},(_,j)=>(a*53+j*41+k*5)%255);sessionStorage.setItem('ear','1');sessionStorage.setItem('earAll',JSON.stringify(A));`;
// Условие внутри приложения: ждём, пока асинхронная проверка вернёт правду.
const inTime = async (pg, fn, msg, ms = 20000) => { const t0 = Date.now(); while (!(await inApp(pg, fn))) { check(Date.now() - t0 < ms, msg); await sleep(150); } };
const gone = (pg, sel) => pg.waitForFunction((s) => !document.querySelector(s), sel);

await scenario('фильтр Ctrl+F, панель выделения, правая панель, быстрый взгляд (2.2)', async (pg) => {
  await pg.keyboard.press('Control+f');
  await pg.keyboard.type('неон');
  await pg.waitForFunction(() => / \/ /.test(document.querySelector('.flt-n').textContent));
  const n = (await pg.textContent('.flt-n')).split(' / ').map(Number);
  check(n[0] > 0 && n[0] < n[1], `фильтр не сузил список: ${n}`);
  await pg.keyboard.press('Escape');
  await pg.waitForFunction(() => !document.querySelector('.flt-n') || !document.querySelector('.flt-n').textContent);
  await pg.click('.row[data-i="1"]');
  await pg.click('.row[data-i="4"]', { modifiers: ['Shift'] });
  await pg.waitForFunction(() => /4/.test((document.querySelector('#pickbar') || {}).textContent || ''));
  await pg.screenshot({ path: path.join(shots, 'pickbar.png') });
  await pg.dblclick('.row[data-i="0"]');
  await pg.evaluate(() => document.activeElement.blur());
  await pg.keyboard.press('q');
  for (const t of ['info', 'text', 'queue']) { await pg.click(`[data-ptab="${t}"]`); await pg.waitForSelector(`[data-ptab="${t}"].on`); }
  await pg.keyboard.press('q');
  await pg.click('#sidebar [data-view="albums"]');
  await sleep(400);
  await pg.keyboard.press('ArrowDown');
  await pg.keyboard.press('ArrowRight');
  await pg.keyboard.press('Space');
  await pg.waitForSelector('#peek');
  check(await inApp(pg, async () => (await import('./js/state.js')).engine.playing), 'пробел на альбоме поставил паузу');
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'peek.png') });
  await pg.keyboard.press('Space');
  await gone(pg, '#peek');
});

await scenario('карта музыки: звёзды, путь становится плейлистом (2.2)', async (pg) => {
  await pg.click('#sidebar [data-view="sky"]');
  await inTime(pg, async () => { const M = (await import('./js/starmap.js')).skyState(); return !!(M && M.pts && M.pts.length > 2000); }, 'звёзды не появились');
  await sleep(1500);
  await pg.click('[data-sky="draw"]');
  await pg.mouse.move(400, 300);
  await pg.mouse.down();
  for (let i = 0; i < 20; i++) await pg.mouse.move(400 + i * 25, 300 + Math.sin(i / 3) * 90);
  await pg.mouse.up();
  await sleep(700);
  await pg.screenshot({ path: path.join(shots, 'sky.png') });
  await inTime(pg, async () => { const M = (await import('./js/starmap.js')).skyState(); return M.path && M.path.length > 3; }, 'не дождались');
}, { init: SKY22 });

await scenario('журналы и дневник: альбом, исполнитель, заметка (2.2)', async (pg) => {
  const go22 = (a, i) => inApp(pg, async ([a, i]) => { const { S } = await import('./js/state.js'); (await import('./js/views.js')).go(a, a === 'album' ? S.albums[i].key : a === 'artist' ? S.artists[i].name : undefined); }, [a, i]);
  await go22('album', 0);
  await pg.waitForSelector('.mag');
  await go22('artist', 1);
  await pg.waitForSelector('.mag');
  await go22('diary');
  await pg.click('.dy-card');
  await pg.fill('#dy-note', 'Хороший день');
  await pg.evaluate(() => document.activeElement.blur());
  await sleep(300);
  check(await pg.evaluate(() => Object.values(JSON.parse(localStorage.getItem('glow.diary'))).some((x) => x.note === 'Хороший день')), 'заметка не сохранилась');
  await pg.screenshot({ path: path.join(shots, 'diary.png') });
}, { init: HIST22 });

await scenario('поиск словами и режимы: понял запрос, режим вернул настройки (2.2)', async (pg) => {
  await pg.fill('#search', 'спокойное без вокала до 5 минут');
  await pg.waitForFunction(() => document.querySelectorAll('#content .row').length > 0 && /Понял так/.test(document.querySelector('#content').textContent));
  await pg.screenshot({ path: path.join(shots, 'ask.png') });
  await pg.fill('#search', '');
  const st = () => inApp(pg, async () => { const { settings } = await import('./js/state.js'); return JSON.stringify([settings.nightMode, settings.volume, settings.ink, settings.style]); });
  const was = await st();
  await pg.click('#btn-doing');
  await pg.click('[data-m="sleep"]');
  await inTime(pg, async () => (await import('./js/state.js')).settings.doing === 'sleep', 'не дождались');
  await sleep(800);
  check(await st() !== was, 'режим ничего не поменял');
  await inApp(pg, async () => { (await import('./js/modes.js')).doingOff(); });
  await sleep(300);
  check(await st() === was, `настройки не вернулись: ${was} → ${await st()}`);
}, { init: EAR22 });

await scenario('порядок в файлах: узнать, проверить, разложить и вернуть (2.2)', async (pg) => {
  await inApp(pg, async () => { const { S } = await import('./js/state.js'); S.tracks[1].artist = ''; S.tracks[4].title = 'Track 07'; (await import('./js/views.js')).go('tidy'); });
  await pg.click('[data-td="n-go"]');
  await pg.click('[data-td="n-save"]');
  await pg.click('[data-k="quality"]');
  await pg.click('[data-td="q-go"]');
  await sleep(1500);
  await pg.click('[data-k="folders"]');
  const paths = () => inApp(pg, async () => (await import('./js/state.js')).S.tracks.map((t) => t.path).sort().join());
  const was = await paths();
  await pg.click('[data-td="o-go"]');
  await sleep(300);
  check(await paths() === was, 'файлы переехали без вопроса');
  await pg.click('#cm-ok');
  await pg.waitForSelector('[data-td="o-undo"]');
  check(await paths() !== was, 'файлы не переехали');
  await pg.screenshot({ path: path.join(shots, 'tidy.png') });
  await pg.click('[data-td="o-undo"]');
  await sleep(1200);
  check(await paths() === was, 'файлы не вернулись');
});

await scenario('голос и радио: команды, чужая речь, ведущий замолкает (2.2)', async (pg) => {
  check(!(await pg.isVisible('#btn-voice')), 'кнопка голоса видна без включения');
  await inApp(pg, async () => { const { settings } = await import('./js/state.js'); settings.voice = true; (await import('./js/settings.js')).afterSetting('voice'); });
  const em = (p) => pg.evaluate((p) => (window.__glowListeners.voice || []).forEach((f) => f({ payload: p })), p);
  const say = async (t) => { await sleep(500); await pg.click('#btn-voice'); await sleep(300); await em({ stage: 'text', text: t }); await sleep(400); };
  await say('Громкость тридцать.');
  check(await inApp(pg, async () => Math.round((await import('./js/state.js')).settings.volume * 100)) === 30, 'громкость не поменялась');
  await say('Включи группу Мира Вейл');
  await inTime(pg, async () => { const t = (await import('./js/state.js')).curTrack(); return t && t.artist === 'Mira Vale'; }, 'не дождались');
  await say('абракадабра шурум бурум');
  check(/Не понял/.test(await pg.textContent('#voice')), 'непонятное не признано непонятным');
  await inApp(pg, async () => { const { engine } = await import('./js/state.js'), f = engine.duck.bind(engine); engine.duck = (c) => { window.__duck = c; f(c); }; (await import('./js/radio.js')).radioOn(true); });
  await pg.waitForSelector('#onair', { timeout: 15000 });
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'radio.png') });
  check(await pg.evaluate(() => (window.__said || []).length > 0), 'ведущий ничего не сказал');
  // 2.2.2: музыка уходит под голос до первого слова и возвращается сама; громкость и ползунок на месте.
  const dk = await pg.evaluate(() => window.__duck);
  check(dk && dk[0][0] >= 600 && dk[0][1] <= -15 && dk.at(-1)[1] === 0, `кривая приглушения: ${JSON.stringify(dk)}`);
  check(await inApp(pg, async () => Math.round((await import('./js/state.js')).settings.volume * 100)) === 30, 'радио сдвинуло громкость');
  // 2.2.3: «Перед каждой песней» — ведущий говорит и на второй, и на третьей.
  await inApp(pg, async () => { const { S, settings } = await import('./js/state.js'); settings.radioEvery = '1'; for (const p of S.queue) S.byPath.get(p).duration = 200; });
  const more = async (msg) => { await inTime(pg, () => window.__said.length > window.__was, msg); };
  for (let i = 0; i < 2; i++) {
    await inApp(pg, async () => { window.__was = window.__said.length; (await import('./js/state.js')).S.repeat = 'all'; (await import('./js/player.js')).next(); });
    await more('ведущий промолчал перед следующей песней');
  }
  // 2.2.4: на экране название как есть, голосу — числа словами и свой темп.
  await inApp(pg, async () => { window.__was = window.__said.length; const { S } = await import('./js/state.js'), t = S.byPath.get(S.queue[S.qi]); t.title = '505'; t.artist = '4 Non Blondes'; (await import('./js/radio.js')).sayWhat(); });
  await more('ведущий не ответил, что играет');
  const nb = await pg.evaluate(() => ({ said: window.__said.at(-1), a: window.__sayArgs }));
  check(/five oh five.*four Non Blondes/.test(nb.a.text) && nb.a.pace > 0.9, `числа ушли голосу цифрами: ${JSON.stringify(nb)}`);
  await pg.waitForFunction(() => /«505», 4 Non Blondes/.test((document.querySelector('#onair .oa-t') || {}).textContent || ''));
  // На паузе объявление ждёт, пока песню не включат.
  await inApp(pg, async () => { const { S } = await import('./js/state.js'), P = await import('./js/player.js'); window.__was = window.__said.length; S.qi = (S.qi + 1) % S.queue.length; P.startCurrent(false); });
  await sleep(1500);
  check(await pg.evaluate(() => window.__said.length === window.__was), 'ведущий заговорил на паузе');
  await inApp(pg, async () => (await import('./js/state.js')).engine.play());
  await more('после паузы ведущий не объявил песню');
}, { init: "sessionStorage.setItem('tts','1');sessionStorage.setItem('ttsLen','7');window.__asr=['lite'];" });

await scenario('выход из плеера в Halo и Sunset без мигания, сцены видны поверх визуализатора (2.2.5)', async (pg) => {
  await pg.dblclick('.row[data-i="1"]');
  const style = (id, set = {}) => inApp(pg, async ([id, set]) => { const { settings } = await import('./js/state.js'), U = await import('./js/ui.js'); Object.assign(settings, { style: id }, set); U.refreshTheme(); U.applyVisualSettings(); }, [id, set]);
  for (const id of ['halo', 'sunset']) {
    await style(id);
    await pg.waitForSelector('#scape');
    await sleep(500);
    // Холст фона не переезжает: ни пустоты, ни старого кадра с большой обложкой.
    const r = await inApp(pg, async () => {
      const P = await import('./js/player.js'), N = (await import('./js/scapes.js')).scapeState(), cv = document.querySelector('#scape'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
      let moves = 0;
      const mo = new MutationObserver((l) => { for (const m of l) for (const n of [...m.addedNodes, ...m.removedNodes]) if (n === cv) moves++; });
      mo.observe(document.body, { childList: true, subtree: true });
      P.openNow(); await wait(1500);
      const big = N.view.box[2], wide = N.view.wide;
      P.closeNow(); await wait(30);
      const under = getComputedStyle(document.querySelector('#now')).backgroundColor;
      await wait(2000);
      return { moves, big, wide, under, small: N.view.box[2], end: N.view.wide };
    });
    check(!r.moves && r.wide > 0.9 && r.end < 0.1 && r.big > r.small * 2 && r.under === 'rgba(0, 0, 0, 0)', `${id}: ${JSON.stringify(r)}`);
  }
  for (const id of ['premium', 'space', 'ambient', 'studio', 'graphite']) {
    await style(id, { backdrop: 'milk' });
    await inApp(pg, async () => (await import('./js/player.js')).openNow());
    await pg.waitForSelector('.now.milk-back.has-scene #milk', { state: 'attached' });
    check(await pg.evaluate(() => { const z = (q) => +getComputedStyle(document.querySelector(q)).zIndex || 0; return z('#fx') > z('#milk') && z('.now-body') > z('#fx'); }), `${id}: сцена под визуализатором`);
  }
  await style('halo', { scene: 'vinyl' });
  await pg.waitForFunction(() => getComputedStyle(document.querySelector('#fx')).opacity === '1' && !document.querySelector('#scape-ring'));
});

await scenario('окно открылось заново после сбоя: тот же трек, та же секунда (2.2.3)', async (pg) => {
  await inTime(pg, async () => { const { curTrack, engine } = await import('./js/state.js'); return engine.playing && curTrack()?.path === 'C:\\Music\\Afterglow\\3.wav#3' && engine.time >= 4; }, 'трек не продолжился с того же места');
}, { init: "sessionStorage.setItem('revive','1');localStorage.setItem('glow.resume', JSON.stringify({ queue: [1, 2, 3].map((k) => `C:\\\\Music\\\\Afterglow\\\\${k}.wav#${k}`), qi: 0, pos: 1 }));" });

await scenario('«Места», скорость, петля и пульт по инструментам (2.3)', async (pg) => {
  await pg.dblclick('.row[data-i="2"]');
  await sleep(300);
  const aset = () => pg.evaluate(() => window.__aset || {});
  await pg.click('#b-place');
  await pg.waitForSelector('#snd');
  await pg.click('[data-pl="1"]');
  await sleep(200);
  let a = await aset();
  check(JSON.stringify(a.place) === '[1,0.7]', `место не ушло в ядро: ${JSON.stringify(a.place)}`);
  check(await pg.$('#b-place.on'), 'кнопка «Места» не горит');
  check(a.road === 0.5, `дорога не поехала вместе с «Машиной»: ${a.road}`);
  await pg.screenshot({ path: path.join(shots, 'road.png') });
  await pg.click('[data-road]');
  check((await aset()).road === 0, 'дорога не выключается');
  await pg.click('[data-road]');
  await pg.click('[data-pl="2"]');
  await sleep(150);
  check((await aset()).road === 0 && !(await pg.$('[data-road]')), 'дорога осталась в другом месте');
  await pg.click('[data-pl="1"]');
  await sleep(300);
  await pg.click('[data-sp="2"]');
  await sleep(150);
  await pg.screenshot({ path: path.join(shots, 'places.png') });
  await pg.click('[data-ptb="pace"]');
  await pg.click('[data-pp="slow"]');
  await sleep(250);
  a = await aset();
  check(a.pace && a.pace[0] < 1 && a.verb > 0, `замедление: ${JSON.stringify([a.pace, a.verb])}`);
  await pg.click('[data-ab="a"]');
  await pg.evaluate(async () => { const { engine } = await import('./js/state.js'); engine.seek(6); });
  await sleep(200);
  await pg.click('[data-ab="b"]');
  await sleep(200);
  a = await aset();
  check(a.ab && a.ab.length === 2 && a.ab[1] > a.ab[0], `петля: ${JSON.stringify(a.ab)}`);
  check(await pg.$('.ab-mark'), 'петли не видно на полосе');
  await pg.screenshot({ path: path.join(shots, 'pace.png') });
  await pg.click('[data-ptb="parts"]');
  await pg.click('[data-prt-get]');
  await pg.waitForSelector('[data-prt-get]', { state: 'detached' });
  await pg.click('[data-solo="1"]');
  const cur = await pg.evaluate(async () => (await import('./js/state.js')).engine.track.path);
  await pg.evaluate((path) => window.__glowEmit('parts-progress', { path, done: 3, total: 10, gpu: true, speed: 9 }), cur);
  check(await pg.evaluate(() => window.__parts.on && window.__parts.levels[0] === 0 && window.__partsWant.paths.length > 0), 'пульт не включился');
  check(/30%/.test(await pg.textContent('[data-prt-st]')), 'не видно, сколько разделено');
  await pg.screenshot({ path: path.join(shots, 'parts.png') });
  await pg.keyboard.press('k');
  check(await pg.evaluate(() => window.__parts.on === false), 'караоке не выключило пульт');
  await pg.keyboard.press('Escape');
  if (await pg.$('#snd')) await pg.keyboard.press('Escape');
  await pg.click('#b-place', { button: 'right' });
  await sleep(200);
  check(!(await pg.$('#b-place.on')), 'правая кнопка не вернула обычный звук');
  a = await aset();
  check(a.place[0] === 0 && a.pace[0] === 1 && !a.ab.length, `сброс: ${JSON.stringify([a.place, a.pace, a.ab])}`);
}, { init: "sessionStorage.setItem('core', '1');" });

await scenario('книги и подкасты: место, скорость, главы (2.3)', async (pg) => {
  await inApp(pg, async () => { const { flipBookDir } = await import('./js/books.js'); flipBookDir('C:\\Music\\Prism'); (await import('./js/views.js')).go('books'); });
  await pg.waitForSelector('.bk-it');
  check((await pg.$$('.bk-it')).length === 1, 'книга не одна');
  await inApp(pg, async () => { const { S } = await import('./js/state.js'), { playTracks } = await import('./js/player.js'); const l = S.tracks.filter((t) => t.album === 'Prism'); playTracks(l, 0); });
  await sleep(400);
  await pg.click('#b-place');
  await pg.waitForSelector('[data-ch="1"]');
  await pg.click('[data-bs="1.5"]');
  await sleep(200);
  check(await pg.evaluate(() => window.__aset.pace[0] === 1.5 && window.__aset.pace[1] === 1), 'скорость книги не ушла в ядро');
  await pg.screenshot({ path: path.join(shots, 'book-panel.png') });
  await pg.click('[data-ch="1"]');
  await sleep(200);
  check(await pg.evaluate(async () => { const { engine } = await import('./js/state.js'); return engine.time >= 3.9 && engine.time < 7; }), 'глава не включилась');
  await pg.keyboard.press('Escape');
  await inApp(pg, async () => (await import('./js/views.js')).go('books'));
  await sleep(200);
  await pg.screenshot({ path: path.join(shots, 'books.png') });
  const mix = await inApp(pg, async () => { const { isBook } = await import('./js/books.js'), { S } = await import('./js/state.js'); return S.tracks.filter(isBook).length; });
  check(mix === 9, `книг ${mix}`);
}, { init: "sessionStorage.setItem('core', '1');" });

await scenario('круговое меню, размер строк и карточек, метка качества (2.3)', async (pg) => {
  check(/FLAC 16\/44|FLAC/.test(await pg.textContent('.row[data-i="1"]')), 'нет метки качества');
  await pg.waitForFunction(() => /на деле около 128/.test(document.querySelector('#content').textContent), null, { timeout: 9000 });
  const b = await (await pg.$('.row[data-i="4"]')).boundingBox(), x = b.x + 420, y = b.y + 20;
  await pg.mouse.move(x, y);
  await pg.mouse.down({ button: 'right' });
  await sleep(400);
  await pg.waitForSelector('.radial', { state: 'attached' });
  await pg.mouse.move(x + 55, y - 45, { steps: 4 });
  await sleep(200);
  await pg.screenshot({ path: path.join(shots, 'radial.png') });
  check((await pg.textContent('.rad-it.on b')) === 'В очередь', `выбрано: ${await pg.textContent('.rad-it.on b')}`);
  const q = await pg.evaluate(async () => (await import('./js/state.js')).S.queue.length);
  await pg.mouse.up({ button: 'right' });
  await sleep(250);
  check(await pg.evaluate(async (n) => (await import('./js/state.js')).S.queue.length > n, q), 'трек не попал в очередь');
  check(!(await pg.$('.radial')) && await pg.evaluate(() => document.querySelector('#menu').classList.contains('hidden')), 'меню осталось');
  // Короткий щелчок — обычное меню.
  await pg.click('.row[data-i="5"]', { button: 'right' });
  await pg.waitForSelector('#menu:not(.hidden) [data-m="next"]');
  await pg.keyboard.press('Escape');
  for (const [k, h] of [['small', 40], ['large', 66]]) {
    await inApp(pg, async ([v]) => { const { settings } = await import('./js/state.js'), { afterSetting } = await import('./js/settings.js'); settings.listSize = settings.gridSize = v; afterSetting('listSize'); }, [k]);
    const r = await pg.evaluate(() => { const [a, b2] = [...document.querySelectorAll('.row')].map((el) => el.getBoundingClientRect()); return [a.height, b2.top - a.top]; });
    check(r[0] === h && r[1] === h, `${k}: ${r}`);
    await pg.screenshot({ path: path.join(shots, `rows-${k}.png`) });
    await pg.click('#sidebar [data-view="albums"]');
    await sleep(300);
    await pg.screenshot({ path: path.join(shots, `cards-${k}.png`) });
    await inApp(pg, async () => (await import('./js/views.js')).go('tracks'));
    await sleep(300);
  }
  await inApp(pg, async () => { document.querySelector('#content').scrollTop = 900; });
  await sleep(500);
  const low = await pg.evaluate(() => { const a = document.querySelector('#scroll-head').getBoundingClientRect(), h = document.querySelector('.tl-head').getBoundingClientRect(); return [a.top, h.bottom]; });
  check(low[0] >= low[1], `плашка на названиях столбцов: ${low}`);
  await pg.screenshot({ path: path.join(shots, 'scroll-low.png') });
}, { init: "sessionStorage.setItem('puffed', '1');" });

await scenario('проверка слуха, слепой тест, громкость под шум (2.3)', async (pg) => {
  await pg.dblclick('.row[data-i="2"]');
  await pg.click('#sidebar .nav[data-view="settings"]');
  await pg.click('[data-settab="player"]');
  await pg.click('[data-setpage="hear"]');
  await sleep(300);
  await pg.click('[data-cmd="noise"]');
  await pg.waitForFunction(() => /3\.5/.test(document.querySelector('#noise-st').textContent));
  await pg.screenshot({ path: path.join(shots, 'hear-set.png') });
  await pg.click('[data-cmd="noise"]');
  check(await pg.evaluate(() => window.__noise === null), 'микрофон не выключился');
  await pg.click('[data-cmd="ear-test"]');
  await pg.click('[data-ear="go"]');
  await pg.waitForFunction(() => (window.__tones || []).some((t) => t.tone), null, { timeout: 5000 });
  await pg.keyboard.press('Space');
  await sleep(150);
  await pg.screenshot({ path: path.join(shots, 'ear-run.png') });
  await pg.click('.modal [data-close]');
  await sleep(300);
  check(await pg.evaluate(() => window.__tones.at(-1).on === false), 'гудок не выключился с окном');
  await inApp(pg, async () => { const { settings } = await import('./js/state.js'); settings.earFix = { l: [-50, -52, -50, -44, -30, -22], r: [-50, -52, -52, -48, -40, -34], on: true, at: Date.now() }; (await import('./js/ui.js')).applyAudio(); (await import('./js/eartest.js')).openEarTest(); });
  await sleep(250);
  await pg.screenshot({ path: path.join(shots, 'ear-result.png') });
  check(await pg.evaluate(() => (window.__aset.ear_eq || window.__aset.earEq || []).length === 2), 'коррекция не ушла в ядро');
  await pg.click('.modal .ear-act [data-close]');
  await sleep(300);
  await pg.click('[data-cmd="blind-test"]');
  await pg.click('#bl-go');
  await pg.waitForSelector('.bl-abx');
  await pg.screenshot({ path: path.join(shots, 'blind.png') });
  for (let i = 0; i < 10; i++) { const w = await pg.evaluate(() => window.__blindPlay.at(-1)); await pg.click(`[data-an="${w}"]`); }
  check(/10 \/ 10/.test(await pg.textContent('.bl-res')), 'счёт не сошёлся');
  await pg.screenshot({ path: path.join(shots, 'blind-end.png') });
}, { init: "sessionStorage.setItem('core', '1');" });

await scenario('дутый битрейт: «Найти лучше» только с Яндекс Музыкой (2.3)', async (pg) => {
  const show = () => inApp(pg, async () => { (await import('./js/views.js')).go('tidy'); });
  await inApp(pg, async () => { const q = await import('./js/quality.js'), { S } = await import('./js/state.js'); for (const t of S.tracks.filter((x) => x.artist === 'Neon Coast')) q.QUAL.set(t.path, { v: 'puffed', top: 16000, was: 128 }); });
  await show();
  await pg.click('[data-td="tab"][data-k="quality"]');
  await pg.waitForSelector('[data-td="reveal"]');
  check(!(await pg.$('[data-td="q-find"]')), 'кнопка видна без Яндекс Музыки');
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="online"]');
  await pg.click('[data-setpage="yandex"]');
  await pg.click('[data-toggle="ymOn"]');
  await sleep(400);
  // Честная копия первой песни есть в медиатеке, у второй — нигде.
  await inApp(pg, async () => { const { S } = await import('./js/state.js'); const t = S.tracks.find((x) => x.title === 'Night Drive' && x.artist === 'Neon Coast'); S.tracks.push({ ...t, path: 'C:\\Music\\Hi\\Night.flac', bit_depth: 24, sample_rate: 96000 }); });
  await show();
  await pg.waitForSelector('[data-td="q-find"]');
  await pg.evaluate(() => { for (const b of document.querySelectorAll('[data-td="q-find"]')) if (/Night Drive/.test(b.parentElement.textContent)) { b.click(); break; } });
  await pg.waitForSelector('[data-td="q-own"]');
  await pg.click('[data-td="q-find"]');
  await pg.waitForFunction(() => /Лучше не нашлось/.test(document.querySelector('#content').textContent));
  await pg.screenshot({ path: path.join(shots, 'find-better.png') });
}, { init: "sessionStorage.setItem('core', '1');" });

await scenario('Радио Glow: спокойная ведущая, манера и громкость (2.4.1)', async (pg) => {
  await pg.click('.row[data-i="1"]', { clickCount: 2 });
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="extra"]');
  await pg.click('[data-setpage="radio"]');
  await sleep(500);
  await pg.selectOption('[data-set="radioVoice"]', 'F2');
  await pg.selectOption('[data-set="radioMood"]', 'calm');
  await pg.fill('[data-range="radioVol"]', '0.5');
  await sleep(200);
  check(/50%/.test(await pg.textContent('[data-range-v="radioVol"]')), 'подпись громкости не поменялась');
  await pg.screenshot({ path: path.join(shots, 'radio-calm.png') });
  await pg.click('[data-ttst]');
  await pg.waitForFunction(() => (window.__said || []).length > 0, null, { timeout: 8000 });
  const x = await pg.evaluate(() => window.__sayArgs);
  check(x.voice === 'F2' && x.pace <= 1 && !/[!…]/.test(x.text), `ведущей ушло: ${JSON.stringify(x)}`);
  // 2.5: колокольчик перед фразой — три ноты по два голоса; выключен — ни одной.
  await pg.evaluate(() => { window.__osc = 0; const P = BaseAudioContext.prototype, f = P.createOscillator; P.createOscillator = function () { window.__osc++; return f.call(this); }; });
  const say = async () => { const n = await pg.evaluate(() => { window.__osc = 0; return window.__said.length; }); await pg.click('[data-ttst]'); await pg.waitForFunction((k) => window.__said.length > k, n, { timeout: 8000 }); await sleep(700); return pg.evaluate(() => window.__osc); };
  const loud = await say();
  await pg.click('[data-toggle="radioBell"]');
  const quiet = await say();
  check(loud === 6 && quiet === 0, `колокольчик: включён ${loud}, выключен ${quiet}`);
}, { init: "sessionStorage.setItem('tts', '1');" });

await scenario('обмен кодом: примерить, вернуть, оставить (2.4)', async (pg) => {
  await pg.evaluate(() => { window.__clip = ''; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__clip = t; } } }); });
  await pg.click('#sidebar [data-view="catalog"]');
  await sleep(500);
  // Примерка сцены и возврат: ни одна настройка не должна остаться чужой.
  const look = () => inApp(pg, async () => { const { settings } = await import('./js/state.js'), { VKEYS } = await import('./js/vprofiles.js'); return JSON.stringify([settings.style, settings.playerLook, settings.styleKnobs || null, ...VKEYS.map((k) => settings[k])]); });
  const was = await look();
  await pg.click('[data-cat="use"][data-key="sc-night-sea"]');
  await pg.waitForFunction(() => document.body.classList.contains('style-tide'));
  await sleep(400);
  await pg.screenshot({ path: path.join(shots, 'try.png') });
  check(await look() !== was, 'сцена не надета');
  await pg.click('[data-cat="use"][data-key="sakura"]');
  await sleep(900);
  await pg.click('[data-try="back"]');
  await sleep(900);
  check(await look() === was, `после «Вернуть» вид другой: ${await look()} вместо ${was}`);
  check(!(await inApp(pg, async () => (await import('./js/editor.js')).loadCustom().length)), 'чужой стиль остался в списке');
  check(!(await pg.$('#try-bar')), 'полоска примерки не ушла');
  // Свой вид — в код, код — обратно.
  await pg.click('[data-cat="share"]');
  await pg.fill('#shr-n', 'Моя сцена');
  await sleep(150);
  await pg.screenshot({ path: path.join(shots, 'share.png') });
  await pg.click('#shr-c');
  await pg.waitForFunction(() => /^glow1:/.test(window.__clip));
  await pg.click('.modal [data-close]');
  await sleep(300);
  await pg.click('[data-cat="paste"]');
  await pg.fill('#pst-t', 'какой-то текст');
  await pg.waitForFunction(() => /нет кода/.test(document.querySelector('#pst-r').textContent));
  await pg.fill('#pst-t', `Лови! ${await pg.evaluate(() => window.__clip)} Как тебе?`);
  await pg.waitForSelector('#pst-u');
  await pg.screenshot({ path: path.join(shots, 'paste.png') });
  check(/Моя сцена/.test(await pg.textContent('#pst-r')), 'название потерялось');
  await pg.click('#pst-u');
  await pg.click('[data-try="keep"]');
  await sleep(500);
  check(await look() === was, 'сцена из кода отличается от своей');
});

await scenario('за окном: подсветка, обои, заставка, OBS (2.4)', async (pg) => {
  const calls = (n) => pg.evaluate((k) => ((window.__out || {})[k] || []), n);
  await pg.click('.row[data-i="1"]', { clickCount: 2 });
  await sleep(500);
  check(!(await calls('out_state')).length, 'состояние ушло, хотя ничего не включено');
  await pg.click('#sidebar [data-view="settings"]');
  await pg.click('[data-settab="outside"]');
  await sleep(300);
  await pg.screenshot({ path: path.join(shots, 'outside.png') });
  await pg.click('[data-setpage="lights"]');
  await sleep(450);
  await pg.click('[data-ol="find"]');
  await pg.waitForSelector('[data-ol="wled"].on');
  await pg.click('[data-toggle="lightsOn"]');
  await sleep(300);
  let c = (await calls('lights_set')).at(-1).cfg;
  check(c.on && c.openrgb && c.wled[0].ip === '192.168.1.40' && c.effect === 'breathe', `подсветка: ${JSON.stringify(c)}`);
  await pg.click('[data-ol="rgb"][data-key="Мышь"]');
  await pg.click('[data-ol="hue"]');
  await pg.waitForSelector('[data-ol="hue-off"]', { timeout: 6000 });
  c = (await calls('lights_set')).at(-1).cfg;
  check(c.skip[0] === 'Мышь' && c.hue.key === 'k'.repeat(20) && c.hue.lights.length === 2, `устройства: ${JSON.stringify(c)}`);
  await pg.waitForFunction(() => /светятся/.test(document.querySelector('#ol-state').textContent));
  await pg.screenshot({ path: path.join(shots, 'outside-lights.png') });
  const doc = (await calls('out_state')).at(-1).doc;
  check(doc.title && doc.colors.length === 4 && doc.playing && doc.wall && doc.saver, `состояние: ${JSON.stringify(doc).slice(0, 400)}`);
  await pg.click('[data-setpage="wall"]');
  await sleep(450);
  await pg.click('[data-toggle="wallOn"]');
  await pg.selectOption('[data-set="wallPic"]', 'orbit');
  await sleep(300);
  check((await calls('outside_set')).at(-1).cfg.wall === true && (await calls('out_state')).at(-1).doc.wall.pic === 'orbit', 'обои не включились');
  await pg.click('[data-setpage="saver"]');
  await sleep(450);
  await pg.click('[data-toggle="saverOn"]');
  await pg.click('[data-ol="saver"]');
  await sleep(350);
  check((await calls('outside_set')).at(-1).cfg.saver === 5 && (await calls('saver_show')).length === 1, 'заставка не включилась');
  await pg.click('[data-setpage="obs"]');
  await sleep(450);
  await pg.click('[data-toggle="obsOn"]');
  await pg.waitForFunction(() => /47640/.test(document.querySelector('#oo-url')?.textContent || ''));
  await pg.screenshot({ path: path.join(shots, 'outside-obs.png') });
  // Ничего не меняется — ничего и не шлём: место в песне там досчитывают сами.
  const n = (await calls('out_state')).length;
  await sleep(1500);
  check((await calls('out_state')).length - n <= 1, `лишние сообщения: ${(await calls('out_state')).length - n}`);
});

await scenario('вкладки, второе окно и рабочие места (2.5)', async (pg) => {
  const top = () => pg.$eval('#content', (c) => Math.round(c.scrollTop));
  const head = () => pg.$eval('.view-head .display', (e) => e.textContent.trim());
  check(await pg.isHidden('#tabs'), 'полоса вкладок видна, хотя вкладка одна');
  // ---------- Вкладки ----------
  await pg.$eval('#content', (c) => { c.scrollTop = 900; });
  await sleep(300);
  await pg.click('#sidebar .nav[data-view="albums"]', { button: 'middle' });
  await sleep(300);
  check((await pg.$$('#tabs .tab')).length === 2 && await top() === 900, 'средняя кнопка: вкладка не в фоне');
  await pg.keyboard.press('Control+Tab');
  await sleep(300);
  check(await head() === 'Альбомы' && await top() === 0, `вторая вкладка: ${await head()} ${await top()}`);
  await pg.click('#content [data-go="album"]', { modifiers: ['Control'] });
  check((await pg.$$('#tabs .tab')).length === 3 && await head() === 'Альбомы', 'Ctrl+щелчок по альбому');
  await pg.keyboard.press('Control+3');
  await sleep(300);
  const album = await head();
  await pg.screenshot({ path: path.join(shots, 'tabs.png') });
  await pg.keyboard.press('Control+1');
  await sleep(300);
  check(await top() === 900, `место прокрутки: ${await top()}`);
  await pg.keyboard.press('Control+3'); await pg.keyboard.press('Control+w');
  await sleep(300);
  check(await head() === 'Альбомы' && (await pg.$$('#tabs .tab')).length === 2, `после закрытия: ${await head()}`);
  await pg.keyboard.press('Control+Shift+t');
  await sleep(300);
  check(await head() === album, 'закрытая вкладка не вернулась');
  // Перетащить последнюю вкладку на первое место.
  const box = async (sel) => { const b = await (await pg.$(sel)).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; };
  const a = await box('.tab[data-tab="2"]'), b0 = await box('.tab[data-tab="0"]');
  await pg.mouse.move(a.x - 20, a.y); await pg.mouse.down(); await pg.mouse.move(b0.x - 40, a.y, { steps: 12 }); await pg.mouse.up();
  check((await pg.$eval('.tab[data-tab="0"]', (e) => e.classList.contains('on') && e.textContent)).includes(album), 'вкладка не переехала');
  // Перезапуск: те же вкладки, та же открыта, прокрутка соседней на месте.
  await sleep(400);
  await pg.reload();
  await pg.waitForSelector('#tabs .tab');
  await sleep(1500);
  check((await pg.$$('#tabs .tab')).length === 3 && await head() === album, `после запуска: ${await head()}`);
  await pg.keyboard.press('Control+2');
  await sleep(300);
  check(await top() === 900, `прокрутка после запуска: ${await top()}`);
  await pg.keyboard.press('Control+3'); await pg.keyboard.press('Control+w'); await pg.keyboard.press('Control+1'); await pg.keyboard.press('Control+w');
  await sleep(300);
  check(await pg.isHidden('#tabs'), 'одна вкладка, а полоса осталась');
  // ---------- Второе окно ----------
  await inApp(pg, async () => {
    const { S, meta, saveMeta } = await import('./js/state.js'), { renderPlaylists } = await import('./js/sidebar.js');
    meta.playlists.push({ id: 'p25', name: 'Дорога', tracks: S.tracks.slice(20, 26).map((t) => t.path) });
    saveMeta(); renderPlaylists();
  });
  await pg.$eval('#content', (c) => { c.scrollTop = 0; });
  await pg.keyboard.press('Control+Backslash');
  await pg.waitForSelector('#pane .p-row');
  await sleep(350);
  const list = () => inApp(pg, async () => { const { meta, S } = await import('./js/state.js'); return meta.playlists.find((p) => p.id === 'p25').tracks.map((p) => S.tracks.findIndex((t) => t.path === p)); });
  const was = await list();
  check((await pg.textContent('#pane-src')).includes('Дорога') && (await pg.$$('.p-row')).length === 6, 'в окне не плейлист');
  const drag = async (from, to, dy = 0, shot = '') => {
    const f = await box(from), t = await box(to);
    await pg.mouse.move(f.x - 40, f.y); await pg.mouse.down(); await pg.mouse.move(f.x, f.y + 8, { steps: 3 }); await pg.mouse.move(t.x, t.y + dy, { steps: 8 });
    await sleep(120);
    if (shot) await pg.screenshot({ path: path.join(shots, shot) });
    await pg.mouse.up(); await sleep(350);
  };
  // Две песни из медиатеки — между второй и третьей строкой.
  await pg.click('.row[data-i="3"]'); await pg.click('.row[data-i="4"]', { modifiers: ['Shift'] });
  await drag('.row[data-i="3"] .r-title', '.p-row[data-pi="2"]', -20, 'pane-drag.png');
  let l = await list();
  check(l.length === 8 && l[0] === was[0] && l[1] === was[1] && l[4] === was[2] && (await pg.$$('.p-row.sel')).length === 2, `вставка на место: ${was} → ${l}`);
  // Переставить внутри окна: первую — в конец.
  await drag('.p-row[data-pi="0"]', '.p-row[data-pi="7"]', 20);
  l = await list();
  check(l.at(-1) === was[0] && l.length === 8, `перестановка: ${l}`);
  // Delete убирает из плейлиста, «Отменить» возвращает.
  await pg.click('.p-row[data-pi="0"]'); await pg.keyboard.press('Shift+ArrowDown'); await pg.keyboard.press('Delete');
  await sleep(200);
  check((await list()).length === 6, `Delete: ${await list()}`);
  await pg.click('.toast button');
  await sleep(200);
  check((await list()).join() === l.join(), 'отмена не вернула');
  await pg.click('.p-row[data-pi="2"]', { clickCount: 2 });
  await sleep(500);
  check(await inApp(pg, async () => { const { S } = await import('./js/state.js'); return S.queue.length === 8 && S.qi === 2 && S.from.name === 'playlist'; }), 'двойной щелчок не включил плейлист');
  // Очередь: перетащить из медиатеки сразу после играющей.
  await pg.click('#pane-src');
  await pg.screenshot({ path: path.join(shots, 'pane-menu.png') });
  await pg.click('#menu [data-m="queue:"]');
  await sleep(300);
  await drag('.row[data-i="5"] .r-title', '.p-row[data-pi="3"]', -20);
  check(await inApp(pg, async () => { const { S } = await import('./js/state.js'); return S.queue.length === 9 && S.qi === 2 && S.queue[3] === S.viewList[5].path; }), 'в очередь легло не туда');
  await drag('.p-row[data-pi="3"]', '.p-row[data-pi="6"]', 20);
  check(await inApp(pg, async () => { const { S } = await import('./js/state.js'); return S.queue[6] === S.viewList[5].path; }), 'очередь не переставилась');
  await pg.click('.p-row[data-pi="0"]'); await pg.click('.p-row[data-pi="1"]', { modifiers: ['Control'] }); await pg.keyboard.press('Delete');
  await sleep(200);
  check(await inApp(pg, async () => { const { S } = await import('./js/state.js'); return S.queue.length === 7 && S.qi === 0; }), 'удаление из очереди сбило играющую');
  await pg.click('.toast button'); await sleep(200);
  check(await inApp(pg, async () => { const { S } = await import('./js/state.js'); return S.queue.length === 9 && S.qi === 2; }), 'очередь не вернулась');
  // Альбом рядом — из меню карточки.
  await pg.click('#sidebar .nav[data-view="albums"]');
  await pg.click('#content [data-go="album"]', { button: 'right' });
  await pg.click('#menu [data-m="near-pane"]');
  await sleep(300);
  check((await pg.$$('.p-row')).length === 9, 'альбом рядом не открылся');
  // Ширина.
  const g = await box('#pane-grip'), w0 = (await box('#pane')).w;
  await pg.mouse.move(g.x, 400); await pg.mouse.down(); await pg.mouse.move(g.x + 80, 400, { steps: 4 }); await pg.mouse.up();
  check(Math.abs((await box('#pane')).w - (w0 - 80)) < 3, `ширина: ${w0} → ${(await box('#pane')).w}`);
  // ---------- Рабочие места ----------
  await pg.click('#sidebar .nav[data-view="tracks"]');
  await pg.click('#btn-desk'); await sleep(250);
  await pg.screenshot({ path: path.join(shots, 'desk-menu.png') });
  await pg.click('#menu [data-m="desk:listen"]');
  await sleep(700);
  const now = () => inApp(pg, async () => { const { S, settings } = await import('./js/state.js'); return { desk: settings.desk, nav: settings.sidebar.mode, q: S.queueOpen, tab: settings.panelTab, pane: settings.paneOn, size: settings.listSize, cols: settings.trackCols }; });
  let n = await now();
  check(n.desk === 'listen' && n.nav === 'compact' && n.q && n.tab === 'text' && !n.pane && n.size === 'large', `Слушаю: ${JSON.stringify(n)}`);
  await pg.screenshot({ path: path.join(shots, 'desk-listen.png') });
  await pg.keyboard.press('Alt+3'); await sleep(700);
  n = await now();
  check(n.nav === 'full' && !n.q && n.pane && n.size === 'small' && n.cols.length === 10, `Разбираю: ${JSON.stringify(n)}`);
  await pg.screenshot({ path: path.join(shots, 'desk-sort.png') });
  await pg.keyboard.press('Alt+4'); await sleep(700);
  await pg.setViewportSize({ width: 960, height: 600 }); await sleep(400);
  n = await now();
  check(n.nav === 'hidden' && n.q && !n.pane, `Играю: ${JSON.stringify(n)}`);
  await pg.screenshot({ path: path.join(shots, 'desk-game.png') });
  await pg.setViewportSize({ width: 1280, height: 800 });
  // «Слушаю» запоминает правку; обычное место возвращается, каким было.
  await pg.keyboard.press('Alt+2'); await sleep(500);
  await pg.keyboard.press('Control+b'); await sleep(200);
  await pg.keyboard.press('Alt+1'); await sleep(500);
  n = await now();
  check(!n.desk && n.nav === 'full' && !n.q && n.pane && n.size === 'normal' && n.cols === null, `обычное: ${JSON.stringify(n)}`);
  await pg.keyboard.press('Alt+2'); await sleep(500);
  check((await now()).nav === 'hidden', 'правка места потерялась');
  const puts = await pg.evaluate(() => window.__puts);
  check(puts[0].size[0] === 1200 && puts[1].max && puts[2].size[1] === 600 && puts[4].rect[2] === 1280 && !puts[4].max, `окно: ${JSON.stringify(puts)}`);
  // Перезапуск в рабочем месте: окно ставится до показа, панель открыта.
  await pg.reload();
  await pg.waitForSelector('.row:visible');
  await sleep(1200);
  n = await now();
  check(n.desk === 'listen' && n.q && n.nav === 'hidden' && (await pg.evaluate(() => (window.__puts || []).length)) === 1, `после запуска: ${JSON.stringify(n)}`);
});

await browser.close();
server.close();
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length} из ${results.length} прошли${bad.length ? `, упали: ${bad.map((r) => r.name).join('; ')}` : ''}`);
process.exit(bad.length ? 1 : 0);
