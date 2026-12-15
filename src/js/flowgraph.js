// Glow для ПК — Glow Flow (1.20): схемы из узлов, формат .glowflow v2 (общий с Android, docs/GLOWFLOW.md
// репозитория телефона). ПК рисует и хранит схемы, выполняет их телефон. Здесь — только чистые функции.

/** Каталог: тип → [подпись, уровень, подсказка для аргумента ('' — без аргумента)]. */
export const CATALOG = {
  when: {
    BT_ON: ['Подключён Bluetooth', 1, 'Часть имени устройства (пусто — любое)'],
    BT_OFF: ['Отключён Bluetooth', 1, 'Часть имени устройства (пусто — любое)'],
    WIRED_ON: ['Подключены проводные наушники', 1, ''],
    WIRED_OFF: ['Отключены проводные наушники', 1, ''],
    CHARGE_ON: ['Поставлен на зарядку', 1, ''],
    CHARGE_OFF: ['Снят с зарядки', 1, ''],
    TIME: ['Наступило время', 1, 'ЧЧ:ММ'],
    APP_START: ['Glow открыли', 2, ''],
    PLAY_START: ['Началось воспроизведение', 2, ''],
    TRACK_CHANGE: ['Сменился трек', 2, ''],
    // Уровень 3 (ПК 1.27): видео. Эти схемы выполняет сам ПК; телефон до Android 2.3 их пропускает.
    VIDEO_START: ['Началось видео', 3, ''],
    VIDEO_END: ['Видео досмотрено', 3, ''],
  },
  if: {
    TIME_BETWEEN: ['Время между', 2, 'ЧЧ:ММ-ЧЧ:ММ'],
    DAYS: ['День недели', 2, 'days'],
    PLAYING: ['Играет музыка', 2, ''],
    CHARGING: ['Телефон на зарядке', 2, ''],
    HEADPHONES: ['Подключены наушники', 2, ''],
    DEVICE: ['Подключено устройство', 2, 'Часть имени устройства'],
    BATTERY_BELOW: ['Заряд меньше, %', 2, '0..100'],
    VIDEO_LONGER: ['Видео длиннее, мин', 3, 'минуты'],
    VIDEO_CHAPTERS: ['В видео есть главы', 3, ''],
  },
  do: {
    PLAY_PLAYLIST: ['Включить плейлист', 1, 'playlist'],
    PLAY_SMART: ['Включить подборку', 1, 'smart'],
    SHUFFLE_ALL: ['Перемешать всё', 1, ''],
    RESUME: ['Продолжить', 1, ''],
    PAUSE: ['Пауза', 1, ''],
    STYLE: ['Сменить стиль', 1, 'style'],
    VOLUME: ['Громкость, %', 1, '0..100'],
    SLEEP: ['Таймер сна, мин', 1, 'минуты'],
    NEXT: ['Следующий трек', 2, ''],
    PREV: ['Предыдущий трек', 2, ''],
    NOTIFY: ['Уведомление', 2, 'Текст'],
    THEME: ['Своя тема', 2, 'Имя темы'],
    VIS_PRESET: ['Пресет визуализатора', 2, 'Имя пресета'],
    VIDEO_AUDIO_ONLY: ['Видео: только звук', 3, ''],
    VIDEO_PIP: ['Видео: картинка в картинке', 3, ''],
    VIDEO_FULLSCREEN: ['Видео: во весь экран', 3, ''],
    VIDEO_DIALOG: ['Видео: чёткие диалоги', 3, ''],
    VIDEO_SPEED: ['Видео: скорость', 3, '0.5..3'],
    VIDEO_GLOW: ['Видео: свечение', 3, 'яркое / мягкое / выкл'],
  },
  wait: { DELAY: ['Пауза, секунд', 2, '1..3600'] },
};
export const KINDS = ['when', 'if', 'do', 'wait'];
/** Какой уровень Glow знает этот ПК. */
export const LEVEL = 3;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
let seq = 0;
export const newId = (p = 'n') => `${p}${Date.now().toString(36)}${(seq++ % 1296).toString(36)}`;

/** Уровень схемы: максимум по узлам; незнакомый узел — Infinity. */
export function graphLevel(g) {
  let lv = 1;
  for (const n of g.nodes) {
    const c = CATALOG[n.k] && CATALOG[n.k][n.t];
    lv = Math.max(lv, c ? c[1] : Infinity);
  }
  if (g.nodes.some((n) => n.k === 'if' || n.k === 'wait')) lv = Math.max(lv, 2);
  return lv;
}

export function normalizeGraph(src, i = 0) {
  const g = obj(src);
  const nodes = (Array.isArray(g.nodes) ? g.nodes : []).map(obj).filter((n) => n.id && n.k)
    .map((n) => ({ ...n, id: String(n.id), k: String(n.k), t: String(n.t || ''), a: String(n.a ?? '') }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (Array.isArray(g.edges) ? g.edges : [])
    .filter((e) => Array.isArray(e) && ids.has(String(e[0])) && ids.has(String(e[1])) && e[0] !== e[1])
    .map((e) => (e[2] === 'yes' || e[2] === 'no' ? [String(e[0]), String(e[1]), e[2]] : [String(e[0]), String(e[1])]));
  const out = { ...g, id: String(g.id || `g${i + 1}`), name: String(g.name || `Схема ${i + 1}`).slice(0, 60), on: g.on !== false, src: 'pc', nodes, edges, pc: obj(g.pc) };
  out.min = Number.isFinite(graphLevel(out)) ? graphLevel(out) : Math.max(Number(g.min) || 2, 3);
  return out;
}

export function normalizeFlow(src) {
  const f = obj(src);
  return { ...f, glow: 'flow', v: 2, graphs: (Array.isArray(f.graphs) ? f.graphs : []).map(normalizeGraph) };
}

/** Документ для телефона: только схемы ПК (`rules` телефона не трогаем). */
export function flowForPhone(f) {
  const n = normalizeFlow(f);
  return { glow: 'flow', v: 2, graphs: n.graphs.map((g) => ({ ...g, src: 'pc' })) };
}

/** Проблемы схемы человеческим языком (для подсказок в редакторе). */
export function problems(g) {
  const out = [];
  const whens = g.nodes.filter((n) => n.k === 'when');
  if (!whens.length) out.push('Нет триггера «Когда» — схема никогда не запустится');
  const outs = (id, lab) => g.edges.filter((e) => e[0] === id && (lab === undefined || e[2] === lab));
  const ins = (id) => g.edges.filter((e) => e[1] === id);
  for (const n of g.nodes) {
    const c = CATALOG[n.k] && CATALOG[n.k][n.t];
    if (!c) { out.push(`Незнакомый узел ${n.k}/${n.t}: телефон пометит схему предупреждением`); continue; }
    if (n.k !== 'when' && !ins(n.id).length) out.push(`«${c[0]}» ни с чем не соединён`);
    if (n.k === 'when' && !outs(n.id).length) out.push(`После «${c[0]}» ничего не происходит`);
    if (n.k === 'if' && !outs(n.id, 'yes').length && !outs(n.id, 'no').length) out.push(`У условия «${c[0]}» нет ни «да», ни «нет»`);
    if (n.k === 'when' && ins(n.id).length) out.push(`В триггер «${c[0]}» нельзя войти — стрелка к нему не сработает`);
    if (c[2] && !['days', ''].includes(c[2]) && !n.a && !/пусто/.test(c[2])) out.push(`У «${c[0]}» не заполнено: ${c[2]}`);
    if (n.t === 'TIME' && n.a && !/^\d{1,2}:\d{2}$/.test(n.a)) out.push('Время пишется как ЧЧ:ММ');
    if (n.t === 'TIME_BETWEEN' && n.a && !/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(n.a)) out.push('Промежуток пишется как ЧЧ:ММ-ЧЧ:ММ');
  }
  return out;
}

/**
 * Пробный прогон, как на телефоне: от триггера по рёбрам, ветки по порядку, условия отвечают answer(node)
 * (true — «да»), не больше 64 узлов, в узел дважды не заходим. Возвращает порядок узлов.
 */
export function simulate(g, startId, answer = () => true) {
  const seen = new Set();
  const order = [];
  const walk = (id) => {
    if (seen.has(id) || order.length >= 64) return;
    seen.add(id);
    const n = g.nodes.find((x) => x.id === id);
    if (!n) return;
    order.push(id);
    let next = g.edges.filter((e) => e[0] === id);
    if (n.k === 'if') { const yes = answer(n); next = next.filter((e) => e[2] === (yes ? 'yes' : 'no')); }
    for (const e of next) walk(e[1]);
  };
  walk(startId);
  return order;
}

/** Расставить узлы без координат: столбцы по глубине от триггеров. */
export function autoLayout(g) {
  const depth = {};
  const q = g.nodes.filter((n) => n.k === 'when').map((n) => [n.id, 0]);
  while (q.length) {
    const [id, d] = q.shift();
    if (depth[id] !== undefined && depth[id] <= d) continue;
    depth[id] = d;
    if (d > 64) continue;
    for (const e of g.edges) if (e[0] === id) q.push([e[1], d + 1]);
  }
  const rows = {};
  for (const n of g.nodes) {
    if (g.pc[n.id] && Number.isFinite(g.pc[n.id].x)) continue;
    const d = depth[n.id] ?? 0;
    rows[d] = (rows[d] || 0) + 1;
    g.pc[n.id] = { x: 40 + d * 250, y: 40 + (rows[d] - 1) * 120 };
  }
  return g;
}
