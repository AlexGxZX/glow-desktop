// Glow для ПК — extra.js (2.0): «Доп. контент» — всё, что Glow скачивает отдельно, в одном месте.
// Караоке качает свою модель само (karaoke.js), здесь только строка; модели автосубтитров — отсюда целиком.

import { EAR, earDrop, earLoad, earStatus, earText, onEar } from './ear.js';
import { range, row, sel, tog } from './settings.js';
import { partsExtra } from './places.js';
import { I } from './icons.js';
import { TTS, onTts, radioTest, ttsDrop, ttsLoad, voiceKind } from './radio.js';
import { t as tl } from './i18n.js';
import { saveSettings, settings } from './state.js';
import { $, TAURI, esc, invoke, toast } from './util.js';

const ASR = {
  lite: ['Лёгкая', 'Успевает даже на слабом ПК, но чаще ошибается'],
  fast: ['Быстрая', 'Золотая середина для большинства видео'],
  best: ['Точная', 'Лучше всех понимает речь, медленнее на слабом процессоре'],
};
const E = { list: null, busy: '', done: 0, total: 0 };

export function extraGroups() {
  setTimeout(load, 0);
  return `<div class="set-group"><div class="heading">Слух Glow</div><div class="set-card">
      ${row('Понимать настроение', '<span id="ear-m"></span>', '<button class="btn" data-earb id="ear-b" style="display:none"></button>')}
      <div class="folder-row muted caption">Две нейросети слушают музыку и читают текст прямо на компьютере. От них — настроение визуализатора и текста, похожие песни, карта музыки и поиск словами. LAION CLAP, лицензия Apache 2.0, и rubert-tiny2, лицензия MIT</div>
    </div></div>
    <div class="set-group"><div class="heading">Голосовое управление</div><div class="set-card">
      ${row('Голосовые команды', 'Кнопка в верхней полосе и Ctrl+Пробел. Нажми и говори: Glow сам поймёт, когда ты договорил', tog('voice', settings.voice))}
      ${row('Распознавание речи', '<span id="vo-m"></span>', '<button class="btn" data-vob id="vo-b" style="display:none"></button>')}
      ${settings.voice ? row('Отзываться на «Глоу»', 'Микрофон открыт всё время, но ничего не записывается и не уходит в интернет. С колонками работает хуже: музыка мешает', tog('voiceWake', settings.voiceWake)) + row('Отвечать вслух', '«Что играет?» — скажет название. Нужен голос из раздела «Радио Glow»', tog('voiceTalk', settings.voiceTalk)) : ''}
      <div class="folder-row muted caption vo-say"><span>Примеры:</span> <span>«Включи что-нибудь грустное»</span> · <span>«Включи группу Кино»</span> · <span>«Громкость тридцать»</span> · <span>«Что играет?»</span> · <span>«Таймер сна на полчаса»</span> · <span>«Включи похожее»</span> · <span>«Режим вечеринка»</span></div>
    </div></div>
    <div class="set-group"><div class="heading">Радио Glow</div><div class="set-card">
      ${row('Ведущий между песнями', 'Объявляет песни поверх вступления, вспоминает, когда ты их слушал, и шутит. Музыка в это время тише', tog('radio', settings.radio))}
      ${row('Голос ведущего', '<span id="tts-m"></span>', '<button class="btn" data-ttsb id="tts-b" style="display:none"></button>')}
      ${row('Кто говорит', '', `${sel('radioVoice', { M1: 'Он', F1: 'Она', F2: 'Она, спокойная' })}<button class="btn" data-ttst>${I.play}Послушать</button>`)}
      ${row('Манера', 'Спокойно — ровнее, без восклицаний и шуток', sel('radioMood', { live: 'Живо, с шутками', calm: 'Спокойно, без шуток' }))}
      ${row('Колокольчик перед фразой', 'Три мягкие ноты, с которых ведущий иногда начинает', tog('radioBell', settings.radioBell !== false))}
      ${row('Громкость ведущего', 'Относительно музыки', range('radioVol', 0.3, 1.5, 0.05, settings.radioVol, Math.round(settings.radioVol * 100) + '%'))}
      ${row('Как часто', '', sel('radioEvery', { 1: 'Перед каждой песней', 2: 'Через одну', 3: 'Раз в три песни', 5: 'Раз в пять песен' }))}
      ${row('Свои ударения', 'Если ведущий ошибся в имени, поставь плюс перед ударной гласной. Слова через запятую', `<input class="field radio-say" data-set="radioSay" value="${esc(settings.radioSay)}" placeholder="Земф+ира, Агут+ин" maxlength="2000" spellcheck="false">`)}
      <div class="folder-row muted caption">Голос искусственный: TeraTTSv2, модель TeraSpace на основе Supertonic 3, лицензия OpenRAIL-M. Словарь ударений — RUAccent, лицензия MIT. Говорит через обычное устройство Windows</div>
    </div></div>
    <div class="set-group"><div class="heading">Модель караоке</div><div class="set-card">
      ${row('Чище: Kim Mel-Band RoFormer', '<span id="kar-m-kim"></span>', '<button class="btn" data-cmd="kar-kim" id="kar-b-kim" style="display:none"></button>')}
      ${row('Быстрее: UVR-MDX-Net Inst HQ 5', '<span id="kar-m-fast"></span>', '<button class="btn" data-cmd="kar-fast" id="kar-b-fast" style="display:none"></button>')}
      <div class="folder-row muted caption">С моделью караоке убирает голос из любой песни или оставляет только его. Какой считать, выбирается в самом караоке. Kim Mel-Band RoFormer — модель Kimberley Jensen, лицензия MIT. Inst HQ 5 — модель авторов Ultimate Vocal Remover (Anjok07 и aufr33). Считает ONNX Runtime от Microsoft</div>
    </div></div>
    <div class="set-group"><div class="heading">Пульт по инструментам</div><div class="set-card">
      ${partsExtra(row)}
      <div class="folder-row muted caption">Делит песню на ударные, бас, голос и остальное: кнопка «Места» внизу, вкладка «Инструменты». HTDemucs — модель Alexandre Défossez, код под лицензией MIT. Считает ONNX Runtime от Microsoft</div>
    </div></div>
    <div class="set-group"><div class="heading">Модели автосубтитров</div><div class="set-card">
      ${Object.entries(ASR).map(([id, [n, about]]) => row(`${n} модель субтитров`, `<span id="asr-m-${id}">${about}</span>`, `<button class="btn" data-asrm="${id}" id="asr-b-${id}" style="display:none"></button>`)).join('')}
      <div class="folder-row muted caption">Распознают речь в видео прямо на компьютере, без интернета. Хватит одной. Whisper, лицензия MIT</div>
    </div></div>`;
}

async function load() {
  earStatus();
  if (TAURI) try { E.list = await invoke('asr_models'); } catch { E.list = null; }
  draw();
}

function drawEar() {
  const s = $('#ear-m'), b = $('#ear-b');
  if (!s || !b) return;
  b.style.display = EAR.mb ? '' : 'none';
  b.textContent = tl(EAR.busy ? 'Отменить' : EAR.ready ? 'Удалить' : 'Скачать');
  s.textContent = tl(EAR.busy ? (EAR.total ? `${Math.round(EAR.done / 1e6)} из ${Math.round(EAR.total / 1e6)} МБ` : 'Начинаю…') : EAR.ready ? earText() : `Злость, грусть, радость и крик — по звуку и смыслу слов. Не скачано, ${EAR.mb} МБ`);
}

function drawVoice() {
  const s = $('#vo-m'), b = $('#vo-b'), m = (E.list || []).find((x) => x.id === 'lite'), any = (E.list || []).some((x) => x.have);
  if (s && m) {
    const busy = E.busy === 'lite';
    b.style.display = any && !m.have ? 'none' : ''; b.disabled = !!E.busy; b.textContent = tl(m.have ? 'Удалить' : 'Скачать');
    s.textContent = tl(busy ? (E.total ? `${Math.round(E.done / 1e6)} из ${Math.round(E.total / 1e6)} МБ` : 'Начинаю…') : any ? 'Готово, работает без интернета' : `Нужна один раз, ${m.mb} МБ. Дальше всё без интернета`);
  }
  const ts = $('#tts-m'), tb = $('#tts-b');
  if (ts && TTS.mb) {
    tb.style.display = ''; tb.textContent = tl(TTS.busy ? 'Отменить' : TTS.ready && !TTS.old ? 'Удалить' : 'Скачать');
    ts.textContent = tl(TTS.busy ? (TTS.total ? `${Math.round(TTS.done / 1e6)} из ${Math.round(TTS.total / 1e6)} МБ` : 'Начинаю…') : TTS.old ? `Вышел новый голос: живая интонация и ударения по словарю, ${TTS.mb} МБ. Прежний исчезнет сам` : TTS.ready ? 'Живой голос скачан, работает без интернета' : voiceKind() === 'win' ? `Сейчас говорит голос Windows. Живой голос — ${TTS.mb} МБ, один раз` : `Живой голос — ${TTS.mb} МБ, один раз`);
  }
}

function draw() {
  drawEar(); drawVoice();
  for (const m of E.list || []) {
    const s = $(`#asr-m-${m.id}`), b = $(`#asr-b-${m.id}`);
    if (!s || !b || !ASR[m.id]) continue;
    const busy = E.busy === m.id;
    b.style.display = '';
    b.disabled = !!E.busy;
    b.textContent = m.have ? 'Удалить' : 'Скачать';
    s.textContent = busy ? (E.total ? `${Math.round(E.done / 1e6)} из ${Math.round(E.total / 1e6)} МБ` : 'Начинаю…') : `${ASR[m.id][1]}. ${m.have ? 'Скачана' : 'Не скачана'}, ${m.mb} МБ`;
  }
}

async function press(id) {
  const m = (E.list || []).find((x) => x.id === id);
  if (!m || E.busy) return;
  try {
    if (m.have) await invoke('asr_delete', { id });
    else {
      E.busy = id; E.done = E.total = 0; draw();
      await invoke('asr_download', { id });
      if (id !== 'lite' || !settings.asrModel) { settings.asrModel = id; saveSettings(); }
      toast(id === 'lite' ? 'Распознавание речи готово' : 'Модель автосубтитров готова');
    }
  } catch (e) { toast(String(e), 5000); }
  E.busy = '';
  load();
}

export function initExtra() {
  onEar(drawEar); onTts(drawVoice);
  document.addEventListener('click', (e) => {
    const c = e.target.closest ? e.target : null;
    if (!c) return;
    if (c.closest('[data-vob]')) press('lite');
    else if (c.closest('[data-ttst]')) radioTest();
    else if (c.closest('[data-ttsb]')) { if (TTS.ready && !TTS.busy && !TTS.old) ttsDrop(); else ttsLoad(); }
  });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-earb]')) { if (EAR.ready && !EAR.busy) earDrop(); else earLoad(); } });
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-asrm]'); if (b) press(b.dataset.asrm); });
  if (TAURI && TAURI.event) TAURI.event.listen('asr-progress', (e) => { const p = e.payload || {}; if (p.id !== E.busy) return; E.done = p.done; E.total = p.total; draw(); });
}
