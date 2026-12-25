// Glow для ПК — radiotext.js (2.2): что говорит ведущий «Радио Glow». Это реплики, а не надписи: в словарь перевода
// они не входят, у каждого языка свои. {t} — песня, {a} — исполнитель, {pt} и {pa} — прошлая песня и её автор.

export const LINES = {
  ru: {
    hello: ['Радио Glow снова в эфире. Включай погромче, соседи тоже любят музыку. Первой идёт «{t}», {a}.', 'Привет! Ты на волне Радио Glow, где плейлист составляешь ты, а хвалят за него меня. Начинаем: {a}, «{t}».', 'Радио Glow. Без рекламы, без новостей и почти без ведущего. Сейчас «{t}».'],
    now: ['На волне Радио Glow — {a}, «{t}».', 'А это «{t}». Исполняет {a}.', '{a}. «{t}». Лучше и не скажешь, поэтому помолчу.', 'Дальше у нас {a} и песня «{t}».', 'Радио Glow продолжает. «{t}», {a}.', 'Следующая гостья нашей студии — песня «{t}». Привёл её {a}.', 'Пододвинь колонки поближе: «{t}», {a}.'],
    back: ['Это была «{pt}», {pa}. А теперь — {a}, «{t}».', 'Прозвучала «{pt}». Следом «{t}», исполняет {a}.', '«{pt}» закончилась, но мы держимся. Дальше «{t}», {a}.'],
    same: ['И снова {a}. Два раза подряд — это уже концерт. «{t}».', '{a} не уходит со сцены. Теперь «{t}».'],
    never: ['Эту песню ты ещё ни разу не слушал. Файл лежит, пылится, обижается. «{t}», {a}.', 'Премьера на Радио Glow! То есть песня старая, просто ты до неё только добрался. «{t}», {a}.'],
    long: ['Ты не включал эту песню {ago}. Она всё помнит. «{t}», {a}.', 'Старая знакомая. Последний раз вы виделись {ago} назад. «{t}», {a}.'],
    many: ['Эту песню ты слушал уже {n}. Мы не осуждаем. «{t}», {a}.', 'Абсолютный хит нашей волны, {n} в эфире: «{t}», {a}.'],
    year: ['Песне {age}, а выглядит моложе. «{t}», {a}.', 'Переносимся в {y} год. {a}, «{t}».'],
    longsong: ['Впереди {m}. Можно успеть заварить чай. «{t}», {a}.'],
    night: ['Полночь давно прошла, нормальные радиостанции спят. Мы — нет. «{t}», {a}.', 'Ночной эфир Радио Glow. Говорю тихо, играем как обычно. «{t}», {a}.'],
    morning: ['Доброе утро. Если оно не доброе, это поправит {a}. «{t}».', 'Утро на Радио Glow. Кофе — ваш, музыка — тоже ваша, а я просто говорю. «{t}».'],
    evening: ['Вечер, Радио Glow, и день уже никуда не торопится. «{t}», {a}.'],
    friday: ['Сегодня пятница, а значит, отговорок нет. «{t}», {a}.'],
    monday: ['Понедельник. Держись, у нас есть «{t}». Исполняет {a}.'],
    sad: ['Сейчас будет немного грустно. Но красиво. «{t}», {a}.'], angry: ['Внимание, песня кусается. «{t}», {a}.'], dance: ['Стул лучше отодвинуть. «{t}», {a}.'], calm: ['Выдыхаем. «{t}», {a}.'],
    joke: ['Прогноз погоды от Радио Glow: в колонках громко, местами басы. «{t}», {a}.', 'Нам написал слушатель. Хотя нет, это ты просто двигал мышкой. «{t}», {a}.', 'Реклама. Шучу, её тут не будет никогда. «{t}», {a}.', 'Пробок на дорогах не знаю, я живу в плеере. Зато знаю, что дальше «{t}».', 'Мне говорят, что я нейросеть. Не спорю, но вкус-то у нас с тобой общий. «{t}», {a}.', 'Осталось два билета на концерт у тебя в комнате. Выступает {a}. «{t}».'],
    bye: ['Радио Glow уходит с волны. Дальше сами.', 'Эфир окончен. Музыка остаётся.'],
    what: ['Сейчас играет «{t}», {a}.'], test: ['Раз, два, три. Радио Glow проверяет микрофон. Кажется, я в эфире.'],
  },
  en: {
    hello: ['Glow Radio is back on air. Turn it up, the neighbours like music too. First up: {t}, by {a}.', 'Hello! This is Glow Radio, where you pick the songs and I take the credit. We start with {t}, by {a}.'],
    now: ['On Glow Radio: {a}, with {t}.', 'This is {t}, by {a}.', '{a}. {t}. I could not put it better, so I will be quiet.', 'Next we have {a}, and the song is {t}.', 'Move the speakers a little closer. {t}, by {a}.'],
    back: ['That was {pt}, by {pa}. And now {a}, with {t}.', '{pt} is over, but we carry on. Here is {t}, by {a}.'],
    same: ['{a} again. Twice in a row is basically a concert. {t}.'],
    never: ['You have never played this one. The file has been sitting there, quietly offended. {t}, by {a}.'],
    long: ['You have not played this song for {ago}. It remembers. {t}, by {a}.'],
    many: ['You have heard this one {n}. No judgement here. {t}, by {a}.'],
    year: ['This song is {age} old and looks younger. {t}, by {a}.', 'Back to {y}. {a}, with {t}.'],
    longsong: ['The next one is {m} long. Enough time to make tea. {t}, by {a}.'],
    night: ['It is well past midnight. Proper stations are asleep. We are not. {t}, by {a}.'],
    morning: ['Good morning. If it is not good yet, {a} will fix that. {t}.'],
    evening: ['Evening on Glow Radio, and the day is in no hurry. {t}, by {a}.'],
    friday: ['It is Friday, so no excuses. {t}, by {a}.'], monday: ['Monday. Hang in there, we have {t}, by {a}.'],
    sad: ['This one is a little sad. But beautiful. {t}, by {a}.'], angry: ['Careful, this song bites. {t}, by {a}.'], dance: ['You may want to move the chair. {t}, by {a}.'], calm: ['Breathe out. {t}, by {a}.'],
    joke: ['Glow Radio weather: loud in the speakers, with some bass in places. {t}, by {a}.', 'And now, the adverts. Just kidding, there will never be any. {t}, by {a}.', 'I am told I am a neural network. Fair enough, but we share the same taste. {t}, by {a}.'],
    bye: ['Glow Radio is signing off. The music stays.'],
    what: ['This is {t}, by {a}.'], test: ['One, two, three. Glow Radio, checking the microphone. I think I am on air.'],
  },
};
const word = (n, l) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? l[0] : a > 1 && a < 5 && (b < 12 || b > 14) ? l[1] : l[2]; };
const W = {
  ru: { day: ['день', 'дня', 'дней'], month: ['месяц', 'месяца', 'месяцев'], year: ['год', 'года', 'лет'], time: ['раз', 'раза', 'раз'], min: ['минута', 'минуты', 'минут'] },
  en: { day: ['day', 'days', 'days'], month: ['month', 'months', 'months'], year: ['year', 'years', 'years'], time: ['time', 'times', 'times'], min: ['minute', 'minutes', 'minutes'] },
};
const cnt = (lang, n, k) => `${n} ${lang === 'en' ? W.en[k][n === 1 ? 0 : 1] : word(n, W.ru[k])}`;
const clean = (s) => String(s || '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[«»"“”]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);

/**
 * Реплика под песню. f: { t, a, pt, pa, plays, lastDays, year, secs, hour, wday, mood, now (год), rnd, used: [строки, которые недавно звучали] }.
 * → { text, line } — line запоминают, чтобы не повторяться.
 */
export function hostLine(kind, f, lang = 'ru') {
  const L = LINES[lang] || LINES.ru, rnd = f.rnd || Math.random, used = f.used || [];
  const ways = [];
  const add = (k, w) => { for (const s of L[k] || []) if (!used.includes(s)) ways.push([s, w / L[k].length]); };
  if (kind !== 'now') add(kind, 1);
  else {
    add('now', 3); add('joke', 1.6);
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
  if (!ways.length) for (const s of L[kind] || L.now) ways.push([s, 1]);
  let r = rnd() * ways.reduce((s, x) => s + x[1], 0), line = ways[0][0];
  for (const [s, w] of ways) { line = s; if ((r -= w) <= 0) break; }
  const d = f.lastDays || 0, yr = Math.floor(d / 365);
  const v = { t: clean(f.t), a: clean(f.a) || (lang === 'en' ? 'someone unknown' : 'кто-то неизвестный'), pt: clean(f.pt), pa: clean(f.pa), y: f.year, n: cnt(lang, f.plays || 0, 'time'), age: cnt(lang, (f.now || 0) - (f.year || 0), 'year'), m: cnt(lang, Math.round((f.secs || 0) / 60), 'min'),
    ago: yr ? cnt(lang, yr, 'year') : d >= 60 ? cnt(lang, Math.round(d / 30), 'month') : cnt(lang, Math.round(d), 'day') };
  return { line, text: line.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '').replace(/([.!?])\1+/g, '$1').replace(/\s+/g, ' ') };
}
