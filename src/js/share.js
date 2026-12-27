// Glow для ПК — share.js (2.4): работа одним кодом. «glow1:…» — сжатый JSON, его можно вставить в любое сообщение.
// Здесь только упаковка и распаковка: что внутри, проверяет «Каталог» теми же правилами, что и записи из сети.

const HEAD = 'glow1:', MAX_CODE = 6e6, MAX_JSON = 12e6;

/** Прогнать байты через сжатие или распаковку. limit — чтобы крошечный код не развернулся в гигабайты. */
async function through(bytes, stream, limit = Infinity) {
  const w = stream.writable.getWriter(), r = stream.readable.getReader(), out = [];
  const sent = w.write(bytes).then(() => w.close());
  sent.catch(() => {}); // ту же ошибку отдаст чтение
  let n = 0;
  for (;;) {
    const { value, done } = await r.read();
    if (done) break;
    n += value.length;
    if (n > limit) { r.cancel().catch(() => {}); throw new Error('big'); }
    out.push(value);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const c of out) { all.set(c, at); at += c.length; }
  return all;
}

/** Работа → код. x: { kind, name, about, by, data }. */
export async function packCode(x) {
  const doc = { kind: x.kind, name: String(x.name || '').slice(0, 60), data: x.data };
  if (x.about) doc.about = String(x.about).slice(0, 200);
  if (x.by) doc.by = String(x.by).slice(0, 40);
  const z = await through(new TextEncoder().encode(JSON.stringify(doc)), new CompressionStream('deflate-raw'));
  let s = '';
  for (let i = 0; i < z.length; i += 0x8000) s += String.fromCharCode(...z.subarray(i, i + 0x8000));
  return HEAD + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.';
}

/** Код → работа, ещё не проверенная. Вокруг кода может быть любой текст, внутри — переносы строк. null — кода нет. */
export async function readCode(text) {
  const s = String(text || ''), i = s.indexOf(HEAD);
  if (i < 0) return null;
  const from = s.slice(i + HEAD.length, i + HEAD.length + MAX_CODE);
  // Точка в конце — метка конца: мессенджер мог разбить код на строки, а после него может идти обычный текст.
  const m = /^([\w\s-]+)\./.exec(from) || /^([\w-]+)/.exec(from), body = m ? m[1].replace(/\s+/g, '') : '';
  try {
    const b = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
    const doc = JSON.parse(new TextDecoder().decode(await through(Uint8Array.from(b, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'), MAX_JSON)));
    if (!doc || typeof doc !== 'object' || typeof doc.kind !== 'string') throw new Error('empty');
    return { kind: doc.kind, name: doc.name, about: doc.about, by: doc.by, data: doc.data };
  } catch { throw new Error('Код не читается. Скопируй его целиком'); }
}
