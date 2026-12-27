import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildM3u, parseM3u, matchM3u, joinPath, findDuplicates, qualityScore, computeWrapped, historyYears, firstArtist, normTitle } from '../../src/js/pure.js';

const T = (path, title, artist, extra = {}) => ({ path, title, artist, album: '', duration: 200, ...extra });

test('m3u: сборка и обратный разбор', () => {
  const text = buildM3u([T('C:\\Music\\a.flac', 'Свет', 'Mira'), T('C:\\Music\\b.mp3', 'Ночь', '')]);
  assert.ok(text.startsWith('#EXTM3U'));
  const e = parseM3u(text);
  assert.equal(e.length, 2);
  assert.deepEqual(e[0], { path: 'C:\\Music\\a.flac', title: 'Свет', artist: 'Mira', duration: 200 });
  assert.equal(e[1].artist, '');
  assert.equal(e[1].title, 'Ночь');
});

test('m3u: относительные пути, file://, ссылки и BOM', () => {
  const e = parseM3u('\uFEFF#EXTM3U\n..\\Rock\\x.mp3\nsub/y.flac\nfile:///D:/Music/z%20z.mp3\nhttp://radio.example/stream\n', 'C:\\Music\\Lists');
  assert.deepEqual(e.map((x) => x.path), ['C:\\Music\\Rock\\x.mp3', 'C:\\Music\\Lists\\sub\\y.flac', 'D:\\Music\\z z.mp3']);
  assert.equal(joinPath('C:\\A\\B', '..\\..\\..\\c.mp3'), 'C:\\c.mp3');
});

test('m3u: сопоставление с медиатекой', () => {
  const lib = [T('C:\\Music\\A\\one.flac', 'One', 'Artist'), T('C:\\Music\\B\\two.mp3', 'Two (Remastered 2011)', 'Band feat. X', { duration: 180 })];
  const { found, missing } = matchM3u([
    { path: 'c:/music/a/ONE.flac', title: '', artist: '', duration: 0 }, // регистр и слеши
    { path: 'E:\\old\\two.mp3', title: '', artist: '', duration: 0 }, // по имени файла
    { path: 'E:\\x.mp3', title: 'Two', artist: 'Band', duration: 181 }, // по тегам
    { path: 'E:\\nope.mp3', title: 'Nope', artist: 'Nobody', duration: 100 },
  ], lib);
  assert.deepEqual(found.map((t) => t.title), ['One', 'Two (Remastered 2011)', 'Two (Remastered 2011)']);
  assert.equal(missing.length, 1);
});

test('нормализация имён для сравнения', () => {
  assert.equal(firstArtist('VELIAL SQUAD/Meep'), 'velial squad');
  assert.equal(firstArtist('Kairo feat. Nova'), 'kairo');
  assert.equal(normTitle('Ёлка (Remastered 2019)'), 'елка');
});

test('дубликаты: группы, качество, разные версии не склеиваются', () => {
  const lib = [
    T('a.mp3', 'Song', 'Band', { format: 'mp3', bitrate: 320, duration: 200 }),
    T('a.flac', 'Song', 'Band', { format: 'flac', bit_depth: 16, sample_rate: 44100, duration: 201 }),
    T('a128.mp3', 'song', 'band, guest', { format: 'mp3', bitrate: 128, duration: 199 }),
    T('live.mp3', 'Song', 'Band', { format: 'mp3', bitrate: 320, duration: 320 }), // другая версия
    T('other.mp3', 'Other', 'Band'),
  ];
  const g = findDuplicates(lib);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map((t) => t.path), ['a.flac', 'a.mp3', 'a128.mp3']);
  assert.ok(qualityScore(lib[1]) > qualityScore(lib[0]));
});

test('итоги года', () => {
  const byPath = new Map([
    ['a', T('a', 'A', 'X', { duration: 180, album: 'Al', genre: 'Rock' })],
    ['b', T('b', 'B', 'Y', { duration: 240, genre: 'Pop' })],
  ]);
  const at = (y, m, d, h = 12) => Math.floor(new Date(y, m, d, h).getTime() / 1000);
  const history = [
    { p: 'b', t: at(2025, 5, 1) },
    { p: 'a', t: at(2026, 0, 1, 9) }, { p: 'a', t: at(2026, 0, 2, 9) }, { p: 'a', t: at(2026, 0, 3, 21) },
    { p: 'b', t: at(2026, 2, 10, 21) }, { p: 'gone', t: at(2026, 2, 11, 21) },
  ];
  assert.deepEqual(historyYears(history), [2026, 2025]);
  const w = computeWrapped(history, byPath, 2026);
  assert.equal(w.plays, 5);
  assert.equal(w.minutes, 13); // 3×3 мин + 4 мин, у удалённого трека длительность неизвестна
  assert.equal(w.topTracks[0][0], 'a');
  assert.equal(w.topArtists[0][0], 'X');
  assert.equal(w.topGenre[0], 'Rock');
  assert.equal(w.streak, 3);
  assert.equal(w.days, 5);
  assert.equal(w.peakHour, 21);
  assert.equal(w.discovery[0], 'X'); // Y слушали ещё в 2025-м
  assert.equal(w.topAlbums[0].album, 'Al');
});

// ---------- 1.34: темп и тональность, умный микс, «Открытия» ----------
import { camelot, discoverPicks, keyCompat, normKey, smartOrder, tempoCompat } from '../../src/js/pure.js';

test('тональность из тегов и Camelot (1.34)', () => {
  assert.equal(normKey('A minor'), 'Am');
  assert.equal(normKey('8A'), 'Am');
  assert.equal(normKey('Ebmaj'), 'Eb');
  assert.equal(normKey('Dbm'), 'C#m');
  assert.equal(normKey('мусор'), '');
  assert.equal(camelot('Am'), '8A');
  assert.equal(camelot('C'), '8B');
  assert.equal(camelot('E'), '12B');
  assert.equal(keyCompat('Am', 'C'), 0.85); // параллельные
  assert.equal(keyCompat('Am', 'Em'), 0.85); // соседи по кругу
  assert.ok(keyCompat('Am', 'F#') < 0.2);
  assert.equal(tempoCompat(128, 64), 1); // двойной темп сводится
  assert.ok(tempoCompat(128, 126) > 0.9 && tempoCompat(128, 100) < 0.1);
});

test('умный микс: следующий трек ближе по темпу и тональности (1.34)', () => {
  const info = { a: { b: 120, k: 'Am' }, b: { b: 90, k: 'F#' }, c: { b: 121, k: 'Em' }, d: { b: 140, k: 'Bb' } };
  let n = 0;
  const rand = () => ((n = (n * 9301 + 49297) % 233280) / 233280) * 0.01; // почти всегда лучший
  const order = smartOrder('a', ['b', 'c', 'd'], (p) => info[p], () => 0);
  assert.equal(order[0], 'c');
  assert.equal(smartOrder('a', ['b', 'c', 'd'], (p) => info[p], rand).length, 3);
});

test('«Открытия»: давно не слушанные и новые, не больше 2 треков исполнителя (1.34)', () => {
  const now = 1_800_000_000;
  const tracks = [];
  for (let i = 0; i < 10; i++) tracks.push({ path: `/a${i}`, artist: 'A', album: `Al${i}`, added: now - 400 * 86400 });
  tracks.push({ path: '/b', artist: 'B', album: 'X', added: now - 400 * 86400 });
  tracks.push({ path: '/fresh', artist: 'C', album: 'Y', added: now - 86400 });
  tracks.push({ path: '/recent', artist: 'D', album: 'Z', added: now - 400 * 86400 });
  const last = { '/recent': now - 5 * 86400, '/b': now - 200 * 86400 };
  const plays = { '/recent': 3, '/b': 2 };
  const picks = discoverPicks(tracks, { plays, last }, { seed: 7, n: 30, now });
  const paths = picks.map((p) => p.path);
  assert.ok(!paths.includes('/fresh') && !paths.includes('/recent'));
  assert.equal(paths.filter((p) => p.startsWith('/a')).length, 2);
  assert.equal(picks.find((p) => p.path === '/b').why, 'forgot');
  assert.deepEqual(discoverPicks(tracks, { plays, last }, { seed: 7, n: 30, now }), picks); // тот же день — та же подборка
});

// ---------- 2.2 ----------
import { askParse, diaryFold, diarySum, metaNear, quoteOf, skyAlong, skyInit, skyWalk } from '../../src/js/pure.js';
const R = (q, ctx) => { const a = askParse(q, ctx); return a && a.rules.map((r) => `${r.field} ${r.op} ${r.value}`.trim()); };
test('поиск словами: настроение, годы, длина, отрицания', () => {
  assert.deepEqual(R('грустное из 90-х без рэпа'), ['year gt 1989', 'year lt 2000', 'm_sad gt 56', 'fam not hiphop']);
  assert.deepEqual(R('что-нибудь для тренировки до 4 минут'), ['duration lt 4', 'm_energy gt 56']);
  assert.deepEqual(R('весёлый рок после 2010'), ['year gt 2010', 'm_joy gt 56', 'fam eq rock']);
  assert.deepEqual(R('спокойная музыка без слов'), ['m_calm gt 56', 'm_inst gt 56']);
  assert.deepEqual(R('не грустное'), ['m_sad lt 52']);
  assert.deepEqual(R('давно не слушал'), ['last gt 90', 'plays gt 0']);
  assert.deepEqual(R('sad songs from the 80s with female vocals'), ['year gt 1979', 'year lt 1990', 'm_sad gt 56', 'm_female gt 56']);
  assert.equal(askParse('20 быстрых песен').limit, 20);
  assert.equal(askParse('похоже на Кино', { artists: ['Кино', 'Киноман'] }).like, 'Кино');
});
test('поиск словами не мешает искать по названию', () => {
  for (const q of ['неон', 'Последний трамвай', 'Звезда по имени Солнце', 'Night Drive', 'группа крови на рукаве', 'love will tear us apart']) assert.equal(askParse(q), null, q);
});
test('дневник: дни складываются и не теряются, когда история короче', () => {
  const t = (d, h) => Math.floor(new Date(2026, 4, d, h).getTime() / 1000);
  const a = diaryFold([{ p: 'a', t: t(1, 9) }, { p: 'a', t: t(1, 10) }, { p: 'b', t: t(1, 11) }, { p: 'b', t: t(2, 9) }], {}, () => 100);
  assert.deepEqual(a['2026-05-01'], { n: 3, s: 300, top: [['a', 2], ['b', 1]] });
  const b = diaryFold([{ p: 'b', t: t(1, 11) }, { p: 'b', t: t(2, 9) }, { p: 'c', t: t(2, 10) }], { ...a, '2026-05-02': { ...a['2026-05-02'], note: 'x' } }, () => 100);
  assert.equal(b['2026-05-01'].n, 3); assert.equal(b['2026-05-02'].n, 2); assert.equal(b['2026-05-02'].note, 'x');
  const s = diarySum(Object.entries(b), (p) => (p === 'a' ? 'A' : 'B'));
  assert.equal(s.n, 5); assert.equal(s.best[0], '2026-05-01'); assert.equal(s.days, 2);
});
test('цитата — повторяющаяся строка, а не обрывок', () => {
  assert.equal(quoteOf('[ar:X]\n[00:01.00]Мы едем в ночь без карты\n[00:02.00]и снова\n[00:03.00]Ты смотришь на огни города\n[00:05.00]Мы едем в ночь без карты'), 'Мы едем в ночь без карты');
  assert.equal(quoteOf('да\nнет'), '');
});
test('карта: у каждой песни место, свои рядом, путь идёт по порядку', () => {
  const T = Array.from({ length: 300 }, (_, i) => ({ path: `p${i}`, artist: `a${i % 20}`, genre: ['Rock', 'Jazz', 'Techno'][i % 3], album: 'x', track_no: i }));
  const P = skyInit(T), d = (i, j) => Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]);
  assert.ok(P.every((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1])));
  let own = 0, far = 0; for (let i = 0; i < 240; i++) { own += d(i, i + 60); far += d(i, i + 1); }
  assert.ok(own < far * 0.35, `${own} ${far}`);
  assert.equal(new Set(skyWalk(P, 5, 50)).size, 50);
  assert.deepEqual(skyAlong([[0, 0], [5, 0.2], [2, 0.1], [3, 4]], [[0, 0], [6, 0]], 0.5), [0, 2, 1]);
});
test('похожие по тегам: свой жанр ближе чужого', () => {
  const a = { artist: 'A', genre: 'Rock', year: '2001' }, near = metaNear(a, { artist: 'B', genre: 'Rock', year: '2003' }, { b: 140, k: 'Am' }, { b: 70, k: 'Am' }), far = metaNear(a, { artist: 'C', genre: 'Jazz', year: '1960' }, { b: 140, k: 'Am' }, { b: 101, k: 'F#' });
  assert.ok(near.s > far.s + 0.3 && near.why === 'Тот же жанр');
});

import { nameless, safeName, tidyPlan } from '../../src/js/pure.js';
test('раскладка: папки по тегам, сборники вместе, спорное не трогает', () => {
  const t = (path, o) => ({ path: `D:\\M\\${path}`, title: 'Песня', artist: 'Кино', album: 'Ночь', track_no: 1, disc_no: 0, ...o });
  const p = tidyPlan([t('a.mp3'), t('b.mp3', { track_no: 1 }), t('c.flac', { title: 'AC/DC: "что?"', track_no: 2, year: '1986' }), t('x.mp3', { artist: '' }), t('q\\y.mp3', { cue: true }), t('q\\z.mp3'), { path: 'E:\\z.mp3' }], 'D:\\M\\');
  assert.deepEqual(p.moves.map((m) => m[1]), ['D:\\M\\Кино\\Ночь\\01 Песня.mp3', 'D:\\M\\Кино\\Ночь\\01 Песня (2).mp3', "D:\\M\\Кино\\Ночь\\02 AC-DC - 'что'.flac"]);
  assert.deepEqual(p.stay, { cue: 2, tags: 1, long: 0 });
  assert.equal(tidyPlan([t('Кино\\Ночь\\01 Песня.mp3')], 'D:\\M').same, 1);
  const v = tidyPlan(['A', 'B', 'C', 'D', 'E'].map((a, i) => t(`h\\${i}.mp3`, { artist: a, album: 'Хиты', track_no: i + 1 })), 'D:\\M');
  assert.ok(v.moves.every((m) => m[1].startsWith('D:\\M\\Сборники\\Хиты\\')));
  assert.equal(tidyPlan([t('z.mp3', { artist: 'A feat. B', year: '2001-05' })], 'D:\\M', 'year').moves[0][1], 'D:\\M\\A\\2001 - Ночь\\01 Песня.mp3');
});
test('раскладка: сначала уезжает тот, чьё место нужно', () => {
  const t = (f, title) => ({ path: `/m/К/Н/${f}.mp3`, title, artist: 'К', album: 'Н', track_no: 0 });
  const p = tidyPlan([t('Б', 'А'), t('А', 'В')], '/m');
  assert.deepEqual(p.moves.map((m) => [m[0], m[1]]), [['/m/К/Н/А.mp3', '/m/К/Н/В.mp3'], ['/m/К/Н/Б.mp3', '/m/К/Н/А.mp3']]);
});
test('имена для Windows и песни без имени', () => {
  assert.equal(safeName('CON'), '_CON'); assert.equal(safeName('Vol. 4...'), 'Vol. 4'); assert.equal(safeName('a/b\\c<d>'), 'a-b-c-d-');
  assert.ok(nameless({ title: 'Track 03', artist: 'X' }) && nameless({ title: 'Да', artist: '' }) && !nameless({ title: '99 проблем', artist: 'X' }));
});
import { hearName, soundsLike, voiceParse } from '../../src/js/pure.js';
test('голос: команды понимаются и с огрехами распознавания', () => {
  const d = (s, o) => { const r = voiceParse(s, o); return r && [r.do, r.n ?? r.text ?? null].filter((x) => x !== null).join(' '); };
  for (const [s, want] of [['Включи следующую песню.', 'next'], ['Бауза.', 'pause'], ['Пауза.', 'pause'], ['Gloo сделай потише.', 'down'], ['Glow, сделай потише.', 'down'], ['Поставь громкость 30%.', 'vol 30'], ['громкость тридцать пять', 'vol 35'],
    ['таймер сна на полчаса.', 'sleep-t 30'], ['Выключи таймер', 'sleep-t 0'], ['Выключись через час', 'sleep-t 60'], ['Перемотай вперёд на 30 секунд', 'seek 30'], ['Отмотай на минуту назад', 'seek -60'], ['Что играет?', 'what'], ['Кто это поёт?', 'what'],
    ['Включи Night Drive.', 'play-x night drive'], ['Включи что-нибудь грустное.', 'play-x что-нибудь грустное'], ['Добавь в избранное', 'like'], ['Play the next song.', 'next'], ['Включи избранное', 'favs'], ['режим сон', 'sleep']]) assert.equal(d(s), want, s);
  assert.equal(voiceParse('просто разговор о погоде', { wake: true }), null);
  assert.equal(d('Глоу, пауза', { wake: true }), 'pause');
  assert.equal(voiceParse('Включи группу Кино').kind, 'artist');
});
test('голос: названия узнаются на слух', () => {
  const names = ['Night Drive', 'Последний трамвай', 'Still Dead', 'Кино', 'Neon Coast', 'Blue Hour'], f = names.map(soundsLike);
  for (const [s, i] of [['найт драйв', 0], ['последней трамвай', 1], ['стил дэд', 2], ['кино', 3], ['неон коуст', 4], ['трамвай', 1], ['блю аур', 5]]) { const [k, sc] = hearName(s, f); assert.equal(k, i, `${s} ${sc}`); assert.ok(sc > 0.55, `${s} ${sc}`); }
});

test('стили: нет :has() у body, html и #content — с ним прокрутка списка теряет кадры (2.2)', async () => {
  const fs = await import('node:fs');
  const dir = new URL('../../src/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.css'))) {
    const css = fs.readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const bad = /(?:^|[\s,}])(?:body|html|#content)[\w.#[\]="-]*:has\(/.exec(css);
    assert.equal(bad, null, `${f}: ${bad && bad[0]}`);
  }
});

test('стили: правила, из-за которых любая мелочь пересчитывает всё окно (2.3.4)', async () => {
  const fs = await import('node:fs');
  const dir = new URL('../../src/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.css'))) {
    const css = fs.readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // [style…] в селекторе: каждая правка style у любого элемента, хоть у <html>, перепроверяет всё внутри него.
    const attr = /[^{};]*\[style[^\]]*\][^{};]*\{/.exec(css);
    assert.equal(attr, null, `${f}: ${attr && attr[0].trim()}`);
    // Порядковый номер карточки считается раньше, чем стиль окна: новый ряд сетки пересчитывал все карточки во всех стилях.
    // Стиль окна пишем внутрь: .card:is(body.style-x *):nth-child(…).
    const nth = /[^{},;]*\.(?:card|row|q-item)(?!:is\(body)[\w.-]*:nth-[^{},]*[{,]/.exec(css);
    assert.equal(nth, null, `${f}: ${nth && nth[0].trim()}`);
  }
});

test('музыка под ведущего: внизу к первому слову, приподнимается в паузе, в конце возвращается (2.2.2)', async () => {
  const { duckCurve, DUCK } = await import('../../src/js/pure.js');
  const say = (ms, v) => Array(ms / 20).fill(v);
  const c = duckCurve([...say(100, 0), ...say(1000, 0.3), ...say(200, 0), ...say(600, 0.2), ...say(1200, 0.001), ...say(800, 0.3), ...say(300, 0)], { lead: 700 });
  const at = (t) => { let p = [0, 0]; for (const q of c) { if (t <= q[0]) return p[1] + (q[1] - p[1]) * ((t - p[0]) / (q[0] - p[0] || 1)); p = q; } return p[1]; };
  assert.ok(c.every((p, i) => !i || p[0] >= c[i - 1][0]), JSON.stringify(c));
  assert.equal(at(800), DUCK.deep); // первое слово
  assert.equal(at(1900), DUCK.deep); // короткий вдох — не пауза
  assert.equal(at(3300), DUCK.rest);
  assert.equal(at(3800), DUCK.deep);
  assert.equal(c.at(-1)[1], 0);
  assert.ok(c.at(-1)[0] - (700 + 4900 - 1000) > 1000, 'возврат резкий');
  assert.deepEqual(duckCurve([0, 0, 0]), [[300, 0]]);
});

test('Радио Glow: реплики заполнены целиком и не повторяются подряд (2.2)', async () => {
  const { hostLine, LINES } = await import('../../src/js/radiotext.js');
  for (const lang of ['ru', 'en']) {
    const used = [];
    for (let i = 0; i < 60; i++) {
      const r = hostLine('now', { t: 'Неон', a: 'Кино', pt: 'Звезда', pa: 'Сплин', plays: i, lastDays: i * 9, year: 1984, now: 2026, secs: 200 + i * 9, hour: i % 24, wday: i % 7, mood: 'sad', used: used.slice(-5) }, lang);
      assert.ok(r.text.length > 5 && !/[{}]|undefined|NaN/.test(r.text), r.text);
      assert.ok(!used.slice(-5).includes(r.line), 'повтор');
      used.push(r.line);
    }
    assert.ok(Object.keys(LINES[lang]).length > 15);
  }
});

test('движок: на что подписываются, то кто-то и отправляет (2.2.3)', async () => {
  const fs = await import('node:fs'), dir = new URL('../../src/js/', import.meta.url);
  const all = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(new URL(f, dir), 'utf8')).join('\n');
  const heard = new Set([...all.matchAll(/\bengine\.addEventListener\('([\w-]+)'/g)].map((m) => m[1]));
  const lost = [...heard].filter((n) => !new RegExp(`(new (Custom)?Event\\('${n}'|_emit\\('${n}')`).test(all));
  assert.deepEqual(lost, []);
  assert.ok(heard.has('trackchange'));
});

test('караоке: следующая песня считается не сразу, но с запасом (2.2.3)', async () => {
  const { stemsSoon } = await import('../../src/js/pure.js');
  assert.equal(stemsSoon(200, 240, 6), false); // быстрая карта, впереди почти вся песня
  assert.equal(stemsSoon(140, 240, 6), true);
  assert.equal(stemsSoon(200, 240, 1), true); // медленной нужна вся песня
  assert.equal(stemsSoon(10, 0, 0), true);
});

test('радио: числа в английских названиях — английскими словами, на экране как есть (2.2.4)', async () => {
  const { sayName, hostLine } = await import('../../src/js/radiotext.js');
  for (const [name, want, near] of [
    ['4 Non Blondes', 'four Non Blondes'], ['4NonBlondes', 'four NonBlondes'], ['38 Special', 'thirty eight Special'], ['blink-182', 'blink one eighty two'],
    ['U2', 'U two'], ['2Pac', 'two Pac'], ['50 Cent', 'fifty Cent'], ['The 1975', 'The nineteen seventy five'], ['Sum 41', 'Sum forty one'],
    ['505', 'five oh five', 'Arctic Monkeys'], ['1979', 'nineteen seventy nine', 'The Smashing Pumpkins'], ['2004', '2004', 'Сплин'], ['99', '99', ''],
    ['21st Century', 'twenty first Century'], ['20th Century Boy', 'twentieth Century Boy'], ['The B-52s', 'The B fifty twos'], ["80's", 'eighties', 'Queen'],
    ['Mambo No.5', 'Mambo number five'], ['Part 2', 'Part two'], ['Brick Pt. 2', 'Brick part two'], ['2step', 'two step'], ['Year 2000', 'Year two thousand'], ['2001', 'two thousand one', 'Dr. Dre'],
    ['10,000 Days', 'ten thousand Days'], ['24/7', 'twenty four seven', 'Kygo'], ['3.5 Miles', 'three point five Miles'], ['007', 'oh oh seven', 'Duran'], ['100% Pure', 'one hundred percent Pure'],
    ['7Б', '7Б'], ['5\'nizza', 'Пятница'], ['3 сентября', '3 сентября', 'Shufutinsky'], ['Сектор 5 Remix', 'Сектор five Remix'], ['Remix 5 Сектор', 'Remix 5 Сектор'], ['Кукрыниксы', 'Кукрыниксы'],
  ]) assert.equal(sayName(name, near), want, name);
  const { sayRu } = await import('../../src/js/radiotext.js');
  for (const [a, b] of [['1 год', 'один год'], ['17 раз', 'семнадцать раз'], ['22 раза', 'двадцать два раза'], ['2 минуты', 'две минуты'], ['21 минута', 'двадцать одна минута'], ['в 1981 год.', 'в тысяча девятьсот восемьдесят первый год.'],
    ['в 2000 год', 'в двухтысячный год'], ['в 2010 год', 'в две тысячи десятый год'], ['в 1990 год', 'в тысяча девятьсот девяностый год'], ['в 1900 год', 'в тысяча девятисотый год'], ['3 сентября', 'третье сентября'], ['90-е', 'девяностые'], ['5-й элемент', 'пятый элемент'], ['7Б', 'семь Б'],
    ['«2004», Сплин', '«две тысячи четыре», Сплин'], ['100 лет', 'сто лет'], ['2 дня', 'два дня'], ['Пятница', 'Пятница'], ['1 000 дней', 'тысяча дней']]) assert.equal(sayRu(a), b, a);
  const r = hostLine('what', { t: '505', a: '4 Non Blondes' });
  assert.equal(r.text, 'Сейчас играет «505», 4 Non Blondes.');
  assert.equal(r.say, 'Сейчас играет «five oh five», four Non Blondes.');
  assert.ok(hostLine('now', { t: 'x', a: 'y', mood: 'calm', plays: 3, secs: 100, hour: 14, rnd: () => 0.9999 }).pace < 1);
});
