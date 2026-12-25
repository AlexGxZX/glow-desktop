// Glow для ПК — mp4.js (2.1): сборка файла MP4 из готовых кадров H.264 и звука AAC или Opus (для съёмки клипа).
// Оглавление (moov) стоит в начале: такой файл сразу играет в Telegram и принимается соцсетями.

const enc = new TextEncoder();
const cat = (l) => { let n = 0; for (const a of l) n += a.length; const o = new Uint8Array(n); let p = 0; for (const a of l) { o.set(a, p); p += a.length; } return o; };
const u32 = (...v) => { const o = new Uint8Array(v.length * 4), d = new DataView(o.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return o; };
const u16 = (...v) => { const o = new Uint8Array(v.length * 2), d = new DataView(o.buffer); v.forEach((x, i) => d.setUint16(i * 2, x & 0xffff)); return o; };
const u8 = (...v) => Uint8Array.from(v);
const box = (type, ...parts) => { const b = cat(parts); return cat([u32(b.length + 8), enc.encode(type), b]); };
const full = (type, ver, flags, ...parts) => box(type, u32((ver << 24) | flags), ...parts);
const table32 = (rows) => u32(rows.length, ...rows.flat());
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

/** Длина описателя MPEG-4 (esds). */
const desc = (tag, body) => cat([u8(tag, 0x80, 0x80, 0x80, body.length), body]);

function sampleEntry(t) {
  if (t.kind === 'video') return box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(t.w, t.h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(0x18, 0xffff), box('avcC', t.config), box('colr', enc.encode('nclx'), u16(1, 1, 1), u8(0)));
  const head = [u32(0), u16(0, 1), u32(0, 0), u16(t.ch, 16, 0, 0), u32((t.rate << 16) >>> 0)];
  if (t.codec === 'opus') {
    // dOps: у OpusHead числа записаны младшим байтом вперёд, в MP4 — старшим.
    const c = t.config, skip = c && c.length >= 19 ? c[10] | (c[11] << 8) : 312;
    return box('Opus', ...head, box('dOps', u8(0, t.ch), u16(skip), u32(48000), u16(0), u8(0)));
  }
  const dec = desc(4, cat([u8(0x40, 0x15, 0, 0, 0), u32(t.bitrate || 192000, t.bitrate || 192000), desc(5, t.config)]));
  return box('mp4a', ...head, full('esds', 0, 0, desc(3, cat([u16(1), u8(0), dec, desc(6, u8(2))]))));
}

function trak(t, id, movieScale) {
  const total = t.samples.reduce((s, x) => s + x.dur, 0), S = t.samples;
  // Одинаковые длительности подряд складываются в одну запись.
  const stts = []; for (const s of S) { const l = stts[stts.length - 1]; if (l && l[1] === s.dur) l[0]++; else stts.push([1, s.dur]); }
  const stsc = []; t.chunks.forEach((c, i) => { const l = stsc[stsc.length - 1]; if (!l || l[1] !== c.n) stsc.push([i + 1, c.n, 1]); });
  const keys = S.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean), v = t.kind === 'video', dur = Math.round(total / t.scale * movieScale);
  return box('trak',
    full('tkhd', 0, 3, u32(0, 0, id, 0, dur, 0, 0), u16(0, 0, v ? 0 : 0x100, 0), MATRIX, u32(v ? t.w << 16 : 0, v ? t.h << 16 : 0)),
    box('mdia',
      full('mdhd', 0, 0, u32(0, 0, t.scale, total), u16(0x55c4, 0)),
      full('hdlr', 0, 0, u32(0), enc.encode(v ? 'vide' : 'soun'), u32(0, 0, 0), enc.encode('Glow\0')),
      box('minf', v ? full('vmhd', 0, 1, u16(0, 0, 0, 0)) : full('smhd', 0, 0, u16(0, 0)),
        box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
        box('stbl', full('stsd', 0, 0, u32(1), sampleEntry(t)), full('stts', 0, 0, table32(stts)), ...(v ? [full('stss', 0, 0, table32(keys.map((k) => [k])))] : []),
          full('stsc', 0, 0, table32(stsc)), full('stsz', 0, 0, u32(0, S.length, ...S.map((s) => s.data.length))), full('stco', 0, 0, table32(t.chunks.map((c) => [c.at])))))));
}

/**
 * tracks: [{ kind: 'video', w, h, scale, config: avcC, samples: [{ data, dur, key }] },
 *          { kind: 'audio', codec: 'aac' | 'opus', ch, rate, scale, config, bitrate, samples }].
 * Возвращает список кусков файла по порядку (их удобно писать на диск, не склеивая).
 */
export function mp4(tracks, title = '') {
  // Кадры и звук лежат вперемешку, по полсекунды: проигрывателю не нужно прыгать по файлу.
  const order = [];
  for (const t of tracks) {
    let time = 0, cur = null; t.chunks = [];
    for (const s of t.samples) {
      const slot = Math.floor(time / t.scale * 2);
      if (!cur || cur.slot !== slot) { cur = { slot, n: 0, size: 0, list: [], at: 0 }; t.chunks.push(cur); order.push(cur); }
      cur.n++; cur.size += s.data.length; cur.list.push(s.data); time += s.dur;
    }
  }
  order.sort((a, b) => a.slot - b.slot);
  const scale = 1000, dur = Math.round(Math.max(...tracks.map((t) => t.samples.reduce((s, x) => s + x.dur, 0) / t.scale)) * scale);
  const ftyp = box('ftyp', enc.encode('isom'), u32(0x200), enc.encode('isomiso2avc1mp41'));
  const name = title ? box('udta', full('meta', 0, 0, full('hdlr', 0, 0, u32(0), enc.encode('mdirappl'), u32(0, 0), u8(0)), box('ilst', box('\u00a9nam'.replace('\u00a9', '#'), box('data', u32(1, 0), enc.encode(title)))))) : new Uint8Array(0);
  // Знак © в коде атома — один байт 0xA9, а не два, как в UTF-8.
  for (let i = 0; i + 4 < name.length; i++) if (name[i] === 35 && name[i + 1] === 110 && name[i + 2] === 97 && name[i + 3] === 109) { name[i] = 0xa9; break; }
  const moov = () => box('moov', full('mvhd', 0, 0, u32(0, 0, scale, dur, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, u32(0, 0, 0, 0, 0, 0, tracks.length + 1)), ...tracks.map((t, i) => trak(t, i + 1, scale)), name);
  // Длина оглавления от самих адресов не зависит: сначала меряем, потом ставим настоящие.
  let at = ftyp.length + moov().length + 8;
  const body = order.reduce((s, c) => s + c.size, 0);
  for (const c of order) { c.at = at; at += c.size; }
  return [ftyp, moov(), u32(body + 8), enc.encode('mdat'), ...order.flatMap((c) => c.list)];
}
