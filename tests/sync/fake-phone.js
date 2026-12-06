// «Телефон-имитатор» для проверки синхронизации Glow без Android.
// Реализует сторону телефона из docs/SYNC-PROTOCOL.md на чистом Node.js.
//
// Запуск (на том же ПК или на другом компьютере в той же сети):
//   node tests/sync/fake-phone.js "glow://pair?..." D:\FakePhone
// Ссылку берём в Glow: Синхронизация → «Скопировать ссылку».
// Папка — «память телефона»: её аудиофайлы видны в Glow как музыка телефона,
// присланное с ПК ложится в <папка>/Glow/Исполнитель/Альбом.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [link, rootArg] = process.argv.slice(2);
if (!link || !rootArg) {
  console.log('Запуск: node tests/sync/fake-phone.js "glow://pair?..." <папка>');
  process.exit(1);
}
const u = new URL(link.replace(/^glow:\/\//, 'http://x/'));
const pc = { host: u.searchParams.get('h'), port: +u.searchParams.get('p'), token: u.searchParams.get('t') };
const root = path.resolve(rootArg);
const PORT = +(process.env.FAKE_PORT || 47632);
const AUDIO = /\.(mp3|flac|wav|ogg|oga|opus|m4a|aac|webm)$/i;
const metaFile = path.join(root, '.glow-fake.json');
fs.mkdirSync(root, { recursive: true });
const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
const saveMeta = () => fs.writeFileSync(metaFile, JSON.stringify(meta, null, 1));

const idOf = (p) => crypto.createHash('md5').update(p.toLowerCase()).digest('hex').slice(0, 16);
const safe = (s, fb) => (String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim() || fb).slice(0, 120);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (AUDIO.test(e.name)) out.push(p);
  }
  return out;
}

function library() {
  return walk(root).map((p) => {
    const rel = path.relative(root, p);
    const m = meta[rel] || {};
    const name = path.basename(p);
    const base = name.replace(/\.[^.]+$/, '');
    const dash = base.split(' - ');
    return {
      id: idOf(rel), name, size: fs.statSync(p).size,
      title: m.title || (dash.length > 1 ? dash.slice(1).join(' - ') : base),
      artist: m.artist || (dash.length > 1 ? dash[0] : ''),
      album: m.album || path.basename(path.dirname(p)),
      album_artist: '', duration: m.duration || 0, format: path.extname(p).slice(1).toUpperCase(),
      glow: rel.startsWith('Glow' + path.sep),
    };
  });
}

const json = (res, code, v) => { const b = Buffer.from(JSON.stringify(v)); res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': b.length }); res.end(b); };
const readJson = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => { s += c; }); req.on('end', () => { try { ok(JSON.parse(s)); } catch { ok({}); } }); });
const free = () => { try { const s = fs.statfsSync(root); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return { free: null, total: null }; } };

http.createServer(async (req, res) => {
  if (req.headers.authorization !== `Bearer ${pc.token}`) return json(res, 401, { error: 'bad token' });
  const url = new URL(req.url, 'http://x');
  const route = url.pathname.replace(/\/$/, '');
  console.log(req.method, route);
  if (req.method === 'GET' && route === '/glow/v1/hello') return json(res, 200, { api: 1, app: 'Glow', platform: 'test', name: 'Телефон-имитатор', version: '0', ...free() });
  if (req.method === 'GET' && route === '/glow/v1/library') return json(res, 200, { tracks: library() });
  if (req.method === 'GET' && route.startsWith('/glow/v1/file/')) {
    const id = route.split('/').pop();
    const p = walk(root).find((f) => idOf(path.relative(root, f)) === id);
    if (!p) return json(res, 404, { error: 'no track' });
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(p).size });
    return fs.createReadStream(p).pipe(res);
  }
  if (req.method === 'PUT' && route === '/glow/v1/file') {
    const q = (k) => url.searchParams.get(k) || '';
    const name = safe(q('name'), 'track');
    if (!AUDIO.test(name)) return json(res, 415, { error: 'not audio' });
    const dir = path.join(root, 'Glow', safe(q('artist'), 'Неизвестный исполнитель'), safe(q('album'), 'Без альбома'));
    fs.mkdirSync(dir, { recursive: true });
    let dest = path.join(dir, name);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(dir, name.replace(/(\.[^.]+)$/, ` (${i})$1`));
    const part = dest + '.part';
    const out = fs.createWriteStream(part);
    req.pipe(out);
    out.on('finish', () => {
      fs.renameSync(part, dest);
      meta[path.relative(root, dest)] = { title: q('title'), artist: q('artist'), album: q('album'), duration: +q('duration') || 0 };
      saveMeta();
      json(res, 200, { path: dest, existed: false });
    });
    req.on('aborted', () => { out.destroy(); fs.rmSync(part, { force: true }); });
    return;
  }
  if (req.method === 'POST' && route === '/glow/v1/delete') {
    const { ids = [] } = await readJson(req);
    const files = walk(root);
    const deleted = [], failed = [];
    for (const id of ids) {
      const p = files.find((f) => idOf(path.relative(root, f)) === id);
      if (p) { fs.rmSync(p); delete meta[path.relative(root, p)]; deleted.push(id); } else failed.push(id);
    }
    saveMeta();
    return json(res, 200, { deleted, failed, pending: [] });
  }
  // Обмен данными: имитатор отдаёт «избранное» и одно прослушивание первого трека, присланное сохраняет в glow-data.json.
  if (req.method === 'GET' && route === '/glow/v1/data') {
    const lib = library();
    const tracks = {};
    for (const t of lib) tracks[t.id] = { title: t.title, artist: t.artist, album: t.album, duration: t.duration, size: t.size, format: t.format, name: t.name };
    const first = lib[0];
    return json(res, 200, {
      api: 1, kind: 'glow-data', platform: 'test', tracks,
      favorites: first ? [first.id] : [], ratings: first ? { [first.id]: 5 } : {}, plays: {},
      history: first ? [{ id: first.id, t: Math.floor(Date.now() / 1000) }] : [],
      playlists: first ? [{ name: 'С телефона', tracks: [first.id] }] : [],
    });
  }
  if (req.method === 'POST' && route === '/glow/v1/data') {
    const doc = await readJson(req);
    fs.writeFileSync(path.join(root, 'glow-data.json'), JSON.stringify(doc, null, 1));
    return json(res, 200, { ok: true, message: `принято: история ${(doc.history || []).length}, плейлистов ${(doc.playlists || []).length}` });
  }
  json(res, 404, { error: 'unknown' });
}).listen(PORT, '0.0.0.0', async () => {
  console.log(`Телефон-имитатор: порт ${PORT}, папка ${root}`);
  const r = await fetch(`http://${pc.host}:${pc.port}/glow/v1/pair`, {
    method: 'POST', headers: { Authorization: `Bearer ${pc.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Телефон-имитатор', port: PORT, platform: 'test', version: '0' }),
  }).catch((e) => ({ ok: false, statusText: e.message }));
  console.log(r.ok ? 'Сопряжение с ПК: готово' : `Сопряжение не удалось: ${r.status || ''} ${r.statusText}`);
});
