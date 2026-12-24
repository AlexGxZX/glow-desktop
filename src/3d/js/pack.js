// Готовые формы (pack/shapes.bin): тела, руки, мягкая мебель и ступени упрощения не считаются при каждом запуске.
// Ключ берётся из самой формы, поэтому изменённая форма не найдётся в файле и просто посчитается на месте.
// Перепечь файл после правки форм: node bake.js (в тестах 3D).
const TYPES = { f: Float32Array, w: Uint32Array, h: Uint16Array, b: Uint8Array };
let items = null, bin = null; export const rec = globalThis.PACK_REC ? new Map() : null; export const stat = { hit: 0, miss: 0, used: new Set() };

export class Hash {
  constructor() { this.a = 0x811c9dc5; this.b = 0x9e3779b9; }
  int(v) { this.a = Math.imul(this.a ^ v, 16777619); this.b = Math.imul(this.b ^ v ^ this.b >>> 15, 0x85ebca6b); return this; }
  text(s) { for (let i = 0; i < s.length; i++) this.int(s.charCodeAt(i)); return this; }
  data(t) { const n = t.byteLength >> 2, u = t.byteOffset % 4 ? new Uint32Array(t.slice().buffer, 0, n) : new Uint32Array(t.buffer, t.byteOffset, n); for (let i = 0; i < n; i++) this.int(u[i]); return this.int(t.length); }
  get key() { return (this.a >>> 0).toString(36) + (this.b >>> 0).toString(36); }
}
export async function load() {
  if (items || rec) return; items = new Map(); if (globalThis.location?.hash.includes('nopack')) return;
  try { const r = await fetch('pack/shapes.bin'); if (!r.ok) return; const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true); items = new Map(Object.entries(JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))))); bin = { b, at: Math.ceil((4 + n) / 4) * 4 }; } catch (e) { console.warn('3D: готовые формы', e); }
}
// запись: число, список записей или массив чисел [тип, место, длина, был ли обычным массивом]
const open = v => v && v.t ? (a => v.p ? Array.from(a) : a)(new TYPES[v.t](bin.b.slice(bin.at + v.o, bin.at + v.o + v.n * TYPES[v.t].BYTES_PER_ELEMENT))) : Array.isArray(v) ? v.map(open) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, open(q)])) : v;
export function get(key) { const v = items?.get(key); if (v === undefined) { stat.miss++; return; } stat.hit++; stat.used?.add(key); return open(v); }
export function put(key, v) { rec?.set(key, structuredClone(v)); }
