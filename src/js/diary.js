// Glow для ПК — diary.js (2.2): музыкальный дневник. Что играло в каждый день, этот день год назад и итог месяца.
// Сырая история хранит последние 5000 прослушиваний, поэтому дни складываются в отдельную память и живут всегда.

import { earAt } from './ear.js';
import { I } from './icons.js';
import { playTracks } from './player.js';
import { dayId, diaryFold, diarySum } from './pure.js';
import { newPlaylist } from './sidebar.js';
import { LS, S, meta } from './state.js';
import { coverHtml, emptyHtml, mountList, viewHead } from './ui.js';
import { $, LANG, LOCALE, UNKNOWN_ARTIST, esc, fmtLong, plural } from './util.js';
import { render } from './views.js';

const D = { days: null, n: -1 };
const dur = (p) => (S.byPath.get(p) || {}).duration || 0;

/** Дни дневника. Пересчитываются, только если прибавилось прослушиваний. */
export function days() {
  if (!D.days) D.days = LS.get('diary', {});
  const last = meta.history[meta.history.length - 1], key = `${meta.history.length}|${last ? last.t : 0}`;
  if (key !== D.n) { D.n = key; D.days = diaryFold(meta.history, D.days, dur); LS.set('diary', D.days); }
  return D.days;
}
/** Файлы переехали: дневник помнит песни по пути. */
export function moveDiary(m) {
  for (const d of Object.values(days())) for (const x of d.top || []) x[0] = m.get(x[0]) || x[0];
  LS.set('diary', D.days);
}
const artist = (p) => { const t = S.byPath.get(p); return t ? t.artist || UNKNOWN_ARTIST : ''; };
const asDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const long = (k) => { const s = asDate(k).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
const monthName = (y, m) => { const s = new Date(y, m, 1).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }).replace(/ г\.$/, ''); return s[0].toUpperCase() + s.slice(1); };
const known = (l) => l.map(([p]) => S.byPath.get(p)).filter((t) => t && !t.missing);
/** Песни дня: из истории по порядку, а если она уже забыла этот день — главные из дневника. */
function tracksOf(k) {
  const seen = new Set(), l = [];
  for (const h of meta.history) if (dayId(h.t) === k && !seen.has(h.p)) { seen.add(h.p); const t = S.byPath.get(h.p); if (t) l.push(t); }
  const d = days()[k];
  return l.length >= Math.min(8, d && d.top ? d.top.length : 0) ? l : known((d && d.top) || []);
}

const MOOD = { angry: 'злость', sad: 'грусть', joy: 'радость', tender: 'нежность', dark: 'мрак', calm: 'покой' };
function moodOf(songs) {
  const s = {}; let n = 0;
  for (const [p, c] of songs.slice(0, 60)) for (const k in MOOD) { const v = earAt(p, k); if (v !== null) { s[k] = (s[k] || 0) + v * c; n += c / 6; } }
  if (n < 5) return '';
  return MOOD[Object.keys(s).sort((a, b) => s[b] - s[a])[0]];
}

function past(today) {
  const all = days(), d = asDate(today), out = [];
  for (let y = 1; y <= 12; y++) {
    // Ровно в этот день могли и не слушать: берём ближайший в пределах трёх дней.
    for (const o of [0, -1, 1, -2, 2, -3, 3]) {
      const k = dayId(new Date(d.getFullYear() - y, d.getMonth(), d.getDate() + o));
      if (all[k] && all[k].n && known(all[k].top || []).length) { out.push([k, y === 1 ? 'Год назад' : plural(y, 'год назад', 'года назад', 'лет назад')]); break; }
    }
  }
  if (!out.length) for (const [m, name] of [[6, 'Полгода назад'], [3, 'Три месяца назад'], [1, 'Месяц назад']]) {
    const k = dayId(new Date(d.getFullYear(), d.getMonth() - m, d.getDate()));
    if (all[k] && all[k].n && known(all[k].top || []).length) out.push([k, name]);
  }
  return out.slice(0, 4);
}

function calendar(y, m, sel) {
  const all = days(), first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate(), today = dayId(new Date());
  let top = 1;
  for (let i = 1; i <= n; i++) top = Math.max(top, (all[dayId(new Date(y, m, i))] || {}).n || 0);
  const names = LANG === 'en' ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] : ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  return `<div class="dy-cal" data-noi18n>${names.map((x) => `<span class="dy-wd">${x}</span>`).join('')}${'<span></span>'.repeat(lead)}${Array.from({ length: n }, (_, i) => {
    const k = dayId(new Date(y, m, i + 1)), d = all[k], t = d && d.n ? known(d.top || [])[0] : null;
    return `<button class="dy-day${k === sel ? ' on' : ''}${k === today ? ' today' : ''}${d && d.note ? ' note' : ''}" data-day="${k}" ${d && (d.n || d.note) ? '' : k > today ? 'disabled' : ''} style="--k:${d ? (d.n / top).toFixed(2) : 0}" title="${esc(d && d.n ? plural(d.n, 'песня', 'песни', 'песен') : '')}">${t ? coverHtml(t.cover, false, 128) : ''}<b>${i + 1}</b></button>`;
  }).join('')}</div>`;
}

export function renderDiary(c, param) {
  const all = days(), today = dayId(new Date()), v = S.view;
  const sel = v.day || (typeof param === 'string' && /^\d{4}-\d\d-\d\d$/.test(param) ? param : today);
  const [y, m0] = (v.month || sel.slice(0, 7)).split('-').map(Number), m = m0 - 1, prefix = `${y}-${String(m0).padStart(2, '0')}`;
  const list = Object.entries(all).filter(([k]) => k.startsWith(prefix)), sum = diarySum(list, artist), old = past(today), d = all[sel] || { n: 0 }, tr = tracksOf(sel);
  const began = Object.keys(all).sort()[0] || today, mood = moodOf(sum.songs);
  const songs = known(sum.songs).slice(0, 5);
  c.innerHTML = `${viewHead({ title: 'Дневник', noCover: true, actions: false, metaText: Object.keys(all).length ? `Записей: ${Object.values(all).filter((x) => x.n).length}` : '' })}
    ${old.length ? `<div class="dy-past">${old.map(([k, name]) => { const l = known(all[k].top); return `<button class="dy-card" data-day="${k}"><span class="dy-covers">${[...new Set(l.map((t) => t.cover))].slice(0, 3).map((x) => `<i>${coverHtml(x, false, 256)}</i>`).join('')}</span><span class="dy-t"><b>${name}</b><span class="caption" data-noi18n>${esc(long(k))}</span><span class="dy-line" data-noi18n>${esc(l.slice(0, 2).map((t) => `${t.title} — ${t.artist || UNKNOWN_ARTIST}`).join(', '))}</span></span></button>`; }).join('')}</div>` : ''}
    <div class="dy-grid"><div class="dy-box"><div class="dy-nav"><button class="icon-btn" data-dy="prev" title="Прошлый месяц" ${prefix <= began.slice(0, 7) ? 'disabled' : ''}>${I.back}</button><h2 class="heading" data-noi18n>${esc(monthName(y, m))}</h2><button class="icon-btn" data-dy="next" title="Следующий месяц" ${prefix >= today.slice(0, 7) ? 'disabled' : ''}>${I.right}</button></div>${calendar(y, m, sel)}</div>
      <div class="dy-box dy-sum"><h2 class="heading">Месяц в музыке</h2>${sum.n ? `<div class="dy-nums"><div><b>${sum.n}</b><span>прослушиваний</span></div><div><b>${esc(fmtLong(sum.s))}</b><span>с музыкой</span></div><div><b>${sum.days}</b><span>дней с музыкой</span></div></div>
        <div class="dy-says"><p>${sum.artists[0] ? esc(`Больше всего звучал исполнитель ${sum.artists[0][0]}.`) : ''}</p><p>${sum.best ? esc(`Самый музыкальный день: ${asDate(sum.best[0]).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })}.`) : ''}</p>${mood ? `<p>${esc(`Настроение месяца: ${mood}.`)}</p>` : ''}</div>
        <div class="dy-top">${songs.map((t, i) => `<button data-magplay="${esc(t.path)}" data-noi18n><b>${i + 1}</b><span class="r-cover">${coverHtml(t.cover, false, 128)}</span><span class="t">${esc(t.title)}<em>${esc(t.artist || UNKNOWN_ARTIST)}</em></span></button>`).join('')}</div>
        <div class="actions"><button class="btn primary" data-dy="play">${I.play}Слушать месяц</button><button class="btn" data-dy="save">${I.playlist}В плейлист</button></div>` : '<p class="muted">В этом месяце музыка не играла.</p>'}</div></div>
    <div class="dy-one"><h2 class="heading" data-noi18n>${esc(long(sel))}</h2><div class="caption">${d.n ? `${plural(d.n, 'песня', 'песни', 'песен')} · ${fmtLong(d.s || 0, true)}` : 'Музыка не играла'}</div>
      <textarea id="dy-note" rows="2" maxlength="2000" spellcheck="false" placeholder="Записать пару слов об этом дне">${esc(d.note || '')}</textarea></div><div id="tl"></div>`;
  if (tr.length) mountList($('#tl'), tr); else if (!Object.keys(all).length) $('#tl').innerHTML = emptyHtml('diary', 'Дневник пока пуст', 'Включи музыку: каждый день станет страницей.');
  const redo = (o) => { Object.assign(S.view, o); render(c.scrollTop); };
  c.querySelectorAll('[data-day]').forEach((b) => { b.onclick = () => redo({ day: b.dataset.day, month: b.dataset.day.slice(0, 7) }); });
  c.querySelectorAll('[data-dy]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.dy, l = known(sum.songs).slice(0, 200);
      if (k === 'prev' || k === 'next') { const x = new Date(y, m + (k === 'next' ? 1 : -1), 1); redo({ month: dayId(x).slice(0, 7) }); } else if (k === 'play') playTracks(l, 0); else newPlaylist(l.map((t) => t.path));
    };
  });
  let t = 0;
  const note = $('#dy-note');
  const keep = () => { clearTimeout(t); t = 0; const s = note.value.trim(), o = all[sel] || { n: 0, s: 0, top: [] }; if ((o.note || '') === s) return; if (s) o.note = s; else delete o.note; if (o.n || o.note) all[sel] = o; else delete all[sel]; LS.set('diary', D.days = all); };
  note.oninput = () => { clearTimeout(t); t = setTimeout(keep, 500); };
  note.onblur = keep;
}
