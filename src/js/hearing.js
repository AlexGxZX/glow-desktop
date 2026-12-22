// Glow для ПК — «Защита слуха» (1.35): недельная доза громкости, как в телефонах.
// Ядро меряет звук с А-взвешиванием после громкости Glow и сообщает громкость Windows
// (src-tauri/src/audio/hearing.rs), здесь — норма ВОЗ, статистика и предупреждения.
// Это оценка: точный уровень зависит от наушников и посадки.

import { t as tl } from './i18n.js';
import { I } from './icons.js';
import { setVolume } from './player.js';
import { hearAdd, hearDose, hearHours, hearLevel, hearLimit, hearWeek } from './pure.js';
import { row, sel, tog } from './settings.js';
import { LS, S, engine, settings } from './state.js';
import { $, LOCALE, fmtLong, invoke, toast } from './util.js';

const STEP = 10_000;
/** Измерения: дни, последний уровень и какие предупреждения уже показаны. */
let H = null;
const data = () => (H ||= { days: {}, warned: 0, ...LS.get('hearing', {}), db: 0 });

async function measure() {
  if (settings.hearing === false || !engine.playing || !engine.rust) { data().db = 0; return; }
  let d;
  try { d = await invoke('audio_dose'); } catch { return; }
  if (!d || !(d.secs > 0)) return;
  // Простой между замерами (сон ПК) не засчитываем одним куском.
  const secs = Math.min(d.secs, 60);
  const h = data();
  // Колонки: сколько дошло до ушей, зависит от комнаты — считаем только наушники, если не попросили всё.
  if (d.headphones !== true && !settings.hearAll) { h.db = 0; return; }
  const db = hearLevel(d.ms, d.sys_db, +settings.hearMax || 106);
  h.db = db;
  h.days = hearAdd(h.days, new Date(), hearDose(db, secs), secs);
  LS.set('hearing', { days: h.days, warned: h.warned });
  warn();
  const cap = +settings.hearCap;
  if (cap && db > cap + 1) {
    setVolume(hearLimit(settings.volume, db, cap));
    toast(tl('Стало громче твоего предела — Glow убавил громкость'), 3500);
  }
  if (S.view.name === 'stats' && $('#hear') && !document.hidden) $('#hear').outerHTML = hearingCard();
}

/** Предупреждение на 80 и 100 % недельной нормы — по одному разу, пока доза не спадёт. */
function warn() {
  const h = data(), pct = hearWeek(h.days, new Date()).pct;
  const level = pct >= 100 ? 2 : pct >= 80 ? 1 : 0;
  if (level > h.warned) {
    toast(level === 2 ? tl('Недельная норма громкости исчерпана. Дай ушам отдохнуть или слушай тише') : tl('80% недельной нормы громкости. Лучше убавить'), 9000);
    h.warned = level;
  } else if (pct < 70) h.warned = 0;
  else if (pct < 95 && h.warned === 2) h.warned = 1;
}

/** Карточка на странице «Статистика». */
export function hearingCard() {
  if (settings.hearing === false) return '';
  const h = data(), w = hearWeek(h.days, new Date());
  const pct = Math.round(w.pct);
  const tone = pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : 'ok';
  const top = Math.max(100 / 7, ...w.days.map((d) => d.pct));
  const day = (d) => d.date.toLocaleDateString(LOCALE, { weekday: 'short' });
  const head = !w.secs ? 'Пока нет данных. Glow меряет громкость, когда ты слушаешь в наушниках'
    : pct >= 100 ? 'Норма за неделю исчерпана. Дай ушам отдохнуть или слушай тише' : pct >= 80 ? 'Близко к недельной норме. Лучше убавить' : 'Громкость безопасная';
  const facts = [
    w.secs ? `В наушниках за неделю: ${fmtLong(w.secs)}` : '',
    w.db ? `Средний уровень: ${Math.round(w.db)} дБА` : '',
    h.db ? `Сейчас: ${Math.round(h.db)} дБА` : '',
    h.db > 70 ? `На такой громкости норма — ${Math.max(1, Math.round(hearHours(h.db)))} ч в неделю` : '',
  ].filter(Boolean);
  return `<div class="hear ${tone}" id="hear"><div class="hear-main"><div class="overline">Защита слуха</div><div class="hear-pct"><b>${pct}%</b> <span class="muted">недельной нормы</span></div>
      <div class="body-strong">${head}</div>${facts.map((f) => `<div class="caption">${f}</div>`).join('')}</div>
    <div class="hear-days">${w.days.map((d) => `<div class="hear-day" title="${Math.round(d.pct)}%"><div class="hear-bar"><i style="height:${Math.max(d.secs ? 4 : 0, d.pct / top * 100).toFixed(1)}%"></i></div><span data-noi18n>${day(d)}</span></div>`).join('')}</div></div>`;
}

/** Группа настроек. */
export function hearingGroup() {
  const on = settings.hearing !== false;
  return `<div class="set-group"><div class="heading">Защита слуха</div><div class="set-card">
      ${row('Следить за громкостью', 'Glow считает, сколько громкой музыки ты услышал за 7 дней, и сравнивает с нормой ВОЗ: 80 дБА 40 часов в неделю. Данные остаются на этом ПК', tog('hearing', on))}
      ${on ? `${row('Чувствительность наушников', 'Громкость на максимуме. От неё зависит точность оценки', sel('hearMax', { 98: 'Тихие (98 дБ)', 106: 'Обычные (106 дБ)', 114: 'Громкие, вкладыши (114 дБ)' }))}
      ${row('Не давать играть громче', 'Если музыка громче, Glow сам убавит звук', sel('hearCap', { off: 'Выкл', 80: '80 дБА', 85: '85 дБА', 90: '90 дБА' }))}
      ${row('Считать и колонки', 'По умолчанию учитываются только наушники. Включи, если Windows не узнаёт твои наушники', tog('hearAll', settings.hearAll))}
      ${row('', '', `<button class="btn" data-go="stats">${I.stats}Открыть статистику</button>`)}` : ''}
    </div></div>`;
}

export function initHearing() {
  setInterval(measure, STEP);
}
