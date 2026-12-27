// Glow для ПК — radiotext.js (2.2): что говорит ведущий «Радио Glow». Это реплики, а не надписи: в словарь перевода
// они не входят, у каждого языка свои. Знаки «!», «?» и «…» голос слышит: от них меняются высота, паузы и темп. {t} — песня, {a} — исполнитель, {pt} и {pa} — прошлая песня и её автор.

export const LINES = {
  ru: {
    hello: ['Радио Glow снова в эфире! Включай погромче, соседи тоже любят музыку. Первой идёт «{t}», {a}.', 'Привет! Ты на волне Радио Glow, где плейлист составляешь ты, а хвалят за него меня! Начинаем: {a}, «{t}».', 'Радио Glow! Без рекламы, без новостей… и почти без ведущего. Сейчас «{t}».'],
    now: ['На волне Радио Glow — {a}, «{t}».', 'А это… «{t}»! Исполняет {a}.', '{a}. «{t}». Лучше и не скажешь… Поэтому помолчу.', 'Дальше у нас {a} и песня «{t}».', 'Радио Glow продолжает! «{t}», {a}.', 'А кто у нас следующий? Песня «{t}»! Привёл её {a}.', 'Пододвинь колонки поближе! «{t}», {a}.'],
    back: ['Это была «{pt}», {pa}. А теперь — {a}, «{t}».', 'Прозвучала «{pt}». Следом «{t}», исполняет {a}.', '«{pt}» закончилась… Но мы держимся! Дальше «{t}», {a}.'],
    same: ['И снова {a}! Два раза подряд? Это уже концерт! «{t}».', '{a} не уходит со сцены! Теперь «{t}».'],
    never: ['Эту песню ты ещё ни разу не слушал! Файл лежит, пылится… обижается. «{t}», {a}.', 'Премьера на Радио Glow! То есть песня старая, просто ты до неё только добрался. «{t}», {a}.'],
    long: ['Ты не включал эту песню {ago}! Она всё помнит… «{t}», {a}.', 'Старая знакомая! Последний раз вы виделись {ago} назад. «{t}», {a}.'],
    many: ['Эту песню ты слушал уже {n}! Мы не осуждаем… «{t}», {a}.', 'Абсолютный хит нашей волны, {n} в эфире: «{t}», {a}.'],
    year: ['Песне {age}? А выглядит моложе! «{t}», {a}.', 'Переносимся в {y} год. {a}, «{t}».'],
    longsong: ['Впереди {m}! Можно успеть заварить чай. «{t}», {a}.'],
    night: ['Полночь давно прошла, нормальные радиостанции спят… Мы — нет! «{t}», {a}.', 'Ночной эфир Радио Glow. Говорю тихо, играем как обычно. «{t}», {a}.'],
    morning: ['Доброе утро! Не доброе? Это поправит {a}. «{t}».', 'Утро на Радио Glow! Кофе — ваш, музыка — тоже ваша… А я просто говорю. «{t}».'],
    evening: ['Вечер, Радио Glow, и день уже никуда не торопится. «{t}», {a}.'],
    friday: ['Сегодня пятница! А значит, отговорок нет. «{t}», {a}.'],
    monday: ['Понедельник… Держись! У нас есть «{t}». Исполняет {a}.'],
    sad: ['Сейчас будет немного грустно… Но красиво. «{t}», {a}.'], angry: ['Внимание! Песня кусается! «{t}», {a}.'], dance: ['Стул лучше отодвинуть! «{t}», {a}.'], calm: ['Выдыхаем… «{t}», {a}.'],
    joke: ['Прогноз погоды от Радио Glow: в колонках громко, местами басы! «{t}», {a}.', 'Нам написал слушатель! Хотя нет… Это ты просто двигал мышкой. «{t}», {a}.', 'Реклама! Шучу… Её тут не будет никогда. «{t}», {a}.', 'Пробки на дорогах? Не знаю, я живу в плеере! Зато знаю, что дальше «{t}».', 'Говорят, я нейросеть? Не спорю… Но вкус-то у нас с тобой общий! «{t}», {a}.', 'Осталось два билета на концерт у тебя в комнате! Выступает {a}. «{t}».'],
    bye: ['Радио Glow уходит с волны. Дальше сами.', 'Эфир окончен. Музыка остаётся.'],
    what: ['Сейчас играет «{t}», {a}.'], test: ['Раз, два, три. Радио Glow проверяет микрофон… Кажется, я в эфире!'],
  },
  en: {
    hello: ['Glow Radio is back on air! Turn it up, the neighbours like music too. First up: {t}, by {a}.', 'Hello! This is Glow Radio, where you pick the songs and I take the credit! We start with {t}, by {a}.'],
    now: ['On Glow Radio: {a}, with {t}.', 'This is {t}, by {a}.', '{a}. {t}. I could not put it better… So I will be quiet.', 'Next we have {a}, and the song is {t}.', 'Move the speakers a little closer! {t}, by {a}.'],
    back: ['That was {pt}, by {pa}. And now {a}, with {t}.', '{pt} is over… But we carry on! Here is {t}, by {a}.'],
    same: ['{a} again! Twice in a row? That is basically a concert! {t}.'],
    never: ['You have never played this one! The file has been sitting there… quietly offended. {t}, by {a}.'],
    long: ['You have not played this song for {ago}! It remembers… {t}, by {a}.'],
    many: ['You have heard this one {n}! No judgement here… {t}, by {a}.'],
    year: ['This song is {age} old? It looks younger! {t}, by {a}.', 'Back to {y}. {a}, with {t}.'],
    longsong: ['The next one is {m} long. Enough time to make tea. {t}, by {a}.'],
    night: ['It is well past midnight. Proper stations are asleep… We are not! {t}, by {a}.'],
    morning: ['Good morning! Not good yet? {a} will fix that. {t}.'],
    evening: ['Evening on Glow Radio, and the day is in no hurry. {t}, by {a}.'],
    friday: ['It is Friday! So, no excuses. {t}, by {a}.'], monday: ['Monday… Hang in there! We have {t}, by {a}.'],
    sad: ['This one is a little sad… But beautiful. {t}, by {a}.'], angry: ['Careful! This song bites! {t}, by {a}.'], dance: ['You may want to move the chair! {t}, by {a}.'], calm: ['Breathe out… {t}, by {a}.'],
    joke: ['Glow Radio weather: loud in the speakers, with some bass in places! {t}, by {a}.', 'And now, the adverts! Just kidding… There will never be any. {t}, by {a}.', 'Am I a neural network? Fair enough… But we share the same taste! {t}, by {a}.'],
    bye: ['Glow Radio is signing off. The music stays.'],
    what: ['This is {t}, by {a}.'], test: ['One, two, three. Glow Radio, checking the microphone… I think I am on air!'],
  },
};
const word = (n, l) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? l[0] : a > 1 && a < 5 && (b < 12 || b > 14) ? l[1] : l[2]; };
const W = {
  ru: { day: ['день', 'дня', 'дней'], month: ['месяц', 'месяца', 'месяцев'], year: ['год', 'года', 'лет'], time: ['раз', 'раза', 'раз'], min: ['минута', 'минуты', 'минут'] },
  en: { day: ['day', 'days', 'days'], month: ['month', 'months', 'months'], year: ['year', 'years', 'years'], time: ['time', 'times', 'times'], min: ['minute', 'minutes', 'minutes'] },
};
const cnt = (lang, n, k) => `${n} ${lang === 'en' ? W.en[k][n === 1 ? 0 : 1] : word(n, W.ru[k])}`;
const clean = (s) => String(s || '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[«»"“”]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);

// ---------- Числа в названиях (2.2.4) ----------
// Голос читает цифры на языке фразы: «4 Non Blondes» звучало как «четыре Non Blondes». В английском названии числа
// пишем ему английскими словами, а на экране остаётся как есть.

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : ''));
const tail = (n) => (n < 10 ? `oh ${ONES[n]}` : two(n));
const digits = (s) => [...s].map((c) => (c === '0' ? 'oh' : ONES[+c])).join(' ');
const full = (n) => (n < 100 ? two(n) : n < 1000 ? `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${two(n % 100)}` : ''}` : n < 1e6 ? `${full(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${full(n % 1000)}` : ''}` : `${full(Math.floor(n / 1e6))} million${n % 1e6 ? ` ${full(n % 1e6)}` : ''}`);
/** Как число говорят в названиях: 182 — one eighty two, 1979 — nineteen seventy nine, 505 — five oh five. */
function enNumber(s) {
  if (s.includes(',')) return full(+s.replace(/,/g, ''));
  const n = +s;
  if (s.length > 1 && s[0] === '0' || s.length > 7) return digits(s);
  if (n < 100) return two(n);
  if (n < 1000) return n % 100 ? `${ONES[Math.floor(n / 100)]} ${tail(n % 100)}` : full(n);
  if (n < 10000 && n % 1000 > 9) return n % 100 ? `${two(Math.floor(n / 100))} ${tail(n % 100)}` : `${two(n / 100)} hundred`;
  return full(n);
}
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const last = (s, f) => s.replace(/\w+$/, f);
const ordinal = (s) => last(s, (w) => ORD[w] || (w.endsWith('y') ? `${w.slice(0, -1)}ieth` : `${w}th`));
const plural = (s) => last(s, (w) => (w.endsWith('y') ? `${w.slice(0, -1)}ies` : w.endsWith('x') ? `${w}es` : `${w}s`));

/** Название для голоса. `near` — соседнее имя (у песни — исполнитель): по нему решаем, если в названии одни цифры. */
export function sayName(name, near = '') {
  let s = String(name || '');
  if (!/\d/.test(s)) return s;
  if (/^5['’`]?nizza$/i.test(s)) return 'Пятница'; // так и задумано: «пять» + nizza
  const kind = (t) => (/\p{Script=Latin}/u.test(t) ? 'en' : /\p{L}/u.test(t) ? 'other' : '');
  const whole = kind(s) || (/\p{Script=Cyrillic}/u.test(near) ? 'other' : kind(near));
  if (whole !== 'en') return s;
  // В смешанном названии («Руки Вверх 2 Remix») число читается, как слово за ним, а в конце — как слово перед ним.
  const mixed = /\p{Script=Cyrillic}/u.test(s);
  const eng = (at, len) => !mixed || kind((/^\P{L}*(\p{L})/u.exec(s.slice(at + len)) || /(\p{L})\P{L}*$/u.exec(s.slice(0, at)) || [])[1] || '') === 'en';
  if (!mixed) {
    s = s.replace(/(\p{L})-(?=\d)/gu, '$1 ').replace(/(\d)[/:](?=\d)/g, '$1 ');
    s = s.replace(/(?:#|\bno\.?)\s*(?=\d)/gi, 'number ').replace(/\bpt\.?\s*(?=\d)/gi, 'part ').replace(/\bvol\.?\s*(?=\d)/gi, 'volume ');
    s = s.replace(/(\d)\s*%/g, '$1 percent').replace(/(\d)\.(\d+)(?![.\d])/g, (_, a, b) => `${a} point ${digits(b).replace(/\boh\b/g, 'zero')}`);
  }
  return s.replace(/(\d{1,3}(?:,\d{3})+|\d+)(st|nd|rd|th|['’]?s)?(?=(\p{L})?)/giu, (m, n, end, next, at) => {
    if (!eng(at, m.length)) return m;
    const gap = /\p{L}/u.test(s[at - 1] || '') ? ' ' : '';
    // «2step»: s здесь начало слова, а не множественное число.
    if (end && next) return `${gap}${enNumber(n)} ${end}`;
    const w = !end ? enNumber(n) : /s$/i.test(end) ? plural(enNumber(n)) : ordinal(full(+n.replace(/,/g, '')));
    return `${gap}${w}${next ? ' ' : ''}`;
  }).replace(/\s+/g, ' ').trim();
}

// Русские цифры голос тоже путает («1 год» звучало как «ано гоат»), поэтому и их пишем словами.
const R1 = 'ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать'.split(' ');
const R10 = '- - двадцать тридцать сорок пятьдесят шестьдесят семьдесят восемьдесят девяносто'.split(' ');
const R100 = '- сто двести триста четыреста пятьсот шестьсот семьсот восемьсот девятьсот'.split(' ');
/** Число словами; g — род: m, f, n. */
function ruNumber(n, g = 'm') {
  if (n > 999999) return [...String(n)].map((c) => R1[+c]).join(' ');
  const o = [], th = Math.floor(n / 1000), h = Math.floor(n % 1000 / 100), d = n % 100, one = (x) => (x === 1 && g !== 'm' ? (g === 'f' ? 'одна' : 'одно') : x === 2 && g === 'f' ? 'две' : R1[x]);
  if (th) o.push(th === 1 ? 'тысяча' : `${ruNumber(th, 'f')} ${word(th, ['тысяча', 'тысячи', 'тысяч'])}`);
  if (h) o.push(R100[h]);
  if (d >= 20) { o.push(R10[d / 10 | 0]); if (d % 10) o.push(one(d % 10)); } else if (d || !n) o.push(one(d));
  return o.join(' ');
}
const O1 = 'нулевой первый второй третий четвёртый пятый шестой седьмой восьмой девятый'.split(' ');
/** «Который»: 1981 — тысяча девятьсот восемьдесят первый. end: й — год, е — «девяностые», о — «третье сентября». */
function ruOrdinal(n, end = 'й') {
  const c = ruNumber(n).split(' '), d = n % 100;
  let w = c.pop();
  if (n >= 1000 && !(n % 1000)) w = { 1000: 'тысячный', 2000: 'двухтысячный' }[n] || w;
  else if (n && !d) w = { 100: 'сотый', 200: 'двухсотый', 300: 'трёхсотый', 400: 'четырёхсотый' }[n % 1000] || `${w.replace('сот', '')}сотый`.replace('пять', 'пяти').replace('шесть', 'шести').replace('семь', 'семи').replace('восемь', 'восьми').replace('девять', 'девяти');
  else if (d < 10 || d > 20 && d % 10) w = O1[d % 10];
  else w = { сорок: 'сороковой', девяносто: 'девяностый', пятьдесят: 'пятидесятый', шестьдесят: 'шестидесятый', семьдесят: 'семидесятый', восемьдесят: 'восьмидесятый' }[w] || w.replace(/ь$/, 'ый');
  if (n === 2000) c.length = 0;
  if (end === 'е') w = w === 'третий' ? 'третьи' : w.replace(/[ыо]й$/, 'ые');
  if (end === 'о') w = w === 'третий' ? 'третье' : w.replace(/[ыо]й$/, 'ое');
  return [...c, w].join(' ');
}
const MONTH = /^(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?![а-яё])/i;
/** Оставшиеся цифры в готовой реплике — русскими словами. */
export function sayRu(s) {
  return s.replace(/(?<!\d)(\d{1,3})((?: \d{3})+)(?!\d)/g, (m) => m.replace(/ /g, '')).replace(/(\d)[.,:/](?=\d)/g, '$1 ').replace(/(\p{L})(?=\d)/gu, '$1 ').replace(/(\d+)(?:-?(ый|ой|й|е|х)(?![а-яё]))?(?=(\s*)([^\s\d«»"]*))/gi, (m, d, end, gap, next) => {
    const n = +d, w = next.replace(/[^а-яё]/gi, '').toLowerCase();
    if (end && end.toLowerCase() !== 'х') return ruOrdinal(n, end.toLowerCase() === 'е' ? 'е' : 'й');
    if (w === 'год' && d.length === 4) return ruOrdinal(n);
    if (MONTH.test(w) && n > 0 && n < 32) return ruOrdinal(n, 'о');
    const g = w.length < 3 || w === 'раза' ? 'm' : n % 10 === 1 ? (/[ая]$/.test(w) ? 'f' : /[ое]$/.test(w) ? 'n' : 'm') : /[ыи]$/.test(w) ? 'f' : 'm';
    return ruNumber(n, g) + (next && !gap && /^\p{L}/u.test(next) ? ' ' : '');
  });
}

// Темп голоса под настроение: ночью и под грустное ведущий говорит спокойнее, в пятницу и под танцы — бодрее.
const PACE = { night: 0.96, sad: 0.95, calm: 0.94, evening: 1, long: 1, hello: 1.1, dance: 1.12, angry: 1.1, friday: 1.12, same: 1.09, joke: 1.08 };

/**
 * Реплика под песню. f: { t, a, pt, pa, plays, lastDays, year, secs, hour, wday, mood, now (год), rnd, used: [строки, которые недавно звучали] }.
 * → { text, say, pace, line }: text — на экран, say — голосу (числа словами), pace — темп; line запоминают, чтобы не повторяться.
 */
export function hostLine(kind, f, lang = 'ru') {
  const L = LINES[lang] || LINES.ru, rnd = f.rnd || Math.random, used = f.used || [];
  const ways = [];
  const add = (k, w) => { for (const s of L[k] || []) if (!used.includes(s)) ways.push([s, w / L[k].length, k]); };
  if (kind !== 'now') add(kind, 1);
  else {
    add('now', 3); if (!f.calm) add('joke', 1.6);
    if (f.pt && f.pa !== f.a) add('back', 2.4);
    if (f.pa && f.pa === f.a) add('same', 4);
    if (!f.plays) add('never', 2.5); else if (f.plays >= 15) add('many', 2);
    if (f.plays && f.lastDays >= 120) add('long', 5);
    if (f.year && f.now - f.year >= 15) add('year', 1.8);
    if (f.secs > 480) add('longsong', 4);
    if (f.hour < 5) add('night', 1.4); else if (f.hour < 11) add('morning', 1.2); else if (f.hour >= 19) add('evening', 0.8);
    if (f.wday === 5) add('friday', 0.7); if (f.wday === 1) add('monday', 0.7);
    if (f.mood) add(f.mood, 2.2);
  }
  if (!ways.length) for (const s of L[kind] || L.now) ways.push([s, 1, kind]);
  let r = rnd() * ways.reduce((s, x) => s + x[1], 0), line = ways[0][0], mode = kind;
  for (const [s, w, k] of ways) { line = s; mode = k; if ((r -= w) <= 0) break; }
  const d = f.lastDays || 0, yr = Math.floor(d / 365);
  const v = { t: clean(f.t), a: clean(f.a) || (lang === 'en' ? 'someone unknown' : 'кто-то неизвестный'), pt: clean(f.pt), pa: clean(f.pa), y: f.year, n: cnt(lang, f.plays || 0, 'time'), age: cnt(lang, (f.now || 0) - (f.year || 0), 'year'), m: cnt(lang, Math.round((f.secs || 0) / 60), 'min'),
    ago: yr ? cnt(lang, yr, 'year') : d >= 60 ? cnt(lang, Math.round(d / 30), 'month') : cnt(lang, Math.round(d), 'day') };
  const fill = (o) => line.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '').replace(/([.!?…])\1+/g, '$1').replace(/\s+/g, ' ');
  const voice = { ...v, t: sayName(v.t, f.a), a: sayName(v.a, f.t), pt: sayName(v.pt, f.pa), pa: sayName(v.pa, f.pt) };
  return { line, text: fill(v), say: lang === 'en' ? fill(voice).replace(/\d+/g, enNumber) : sayRu(fill(voice)), pace: PACE[mode] || 1.05 };
}

/** Спокойная манера: без восклицаний и театральных пауз, темп не быстрее обычного. На экране реплика та же. */
export const soften = (r) => ({ ...r, say: r.say.replace(/\s*…\s*(?=\p{Lu})/gu, '. ').replace(/\s*…\s*(?=\S)/g, ', ').replace(/…/g, '.').replace(/!/g, '.'), pace: Math.min(1, r.pace * 0.95) });

/** Свои ударения: «Земф+ира, Агут+ин» — плюс перед ударной гласной. Слово в фразе заменяется целиком, регистр не важен. */
export function stresses(say, list) {
  for (const w of String(list || '').split(/[,;\n]+/)) {
    const s = w.trim(), bare = s.replace(/\+/g, '');
    if (bare.length < 2 || bare === s) continue;
    say = say.replace(new RegExp(`(?<![\\p{L}+])${bare.replace(/[.*?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}+])`, 'giu'), () => s);
  }
  return say;
}
