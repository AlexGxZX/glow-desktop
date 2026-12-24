// Сборка мелкими порциями: каждая укладывается в несколько миллисекунд, между ними плеер успевает показать кадр.
export const pace = { ms: 4, wait: null, t: 0, max: 0, log: null };
const chan = new MessageChannel(), queue = []; chan.port1.onmessage = () => { pace.t = performance.now(); queue.shift()?.(); };
// следующая порция идёт сразу после показа кадра; в скрытой вкладке кадров нет, поэтому есть запасной таймер
const frame = () => new Promise(r => { let done = 0; const go = () => { if (done++) return; queue.push(r); chan.port2.postMessage(0); }; requestAnimationFrame(go); setTimeout(go, 120); });
const note = name => { const d = performance.now() - pace.t; if (pace.log && d > 6 && d < 1e5) pace.log.push([+d.toFixed(1), name || new Error().stack.split('\n')[3]?.replace(/^.*\/js\//, '')]); };
export const rest = () => { note(); return frame(); };
export function tick(name) { const t = performance.now(), d = t - pace.t; if (d >= pace.ms) note(name); if (d < pace.ms) { if (pace.log) pace.t = pace.t; return null; } return frame(); }
export const start = ms => { pace.ms = ms; pace.t = performance.now(); };
// длинный расчёт-генератор: сразу до конца или порциями
export const drive = g => { let r; while (!(r = g.next()).done); return r.value; };
export async function crawl(g) { let r; while (!(r = g.next()).done) await tick('шаг'); return r.value; }
