// Glow для ПК — extra.js (2.0): «Доп. контент» — всё, что Glow скачивает отдельно, в одном месте.
// Караоке качает свою модель само (karaoke.js), здесь только строка; модели автосубтитров — отсюда целиком.

import { row } from './settings.js';
import { saveSettings, settings } from './state.js';
import { $, TAURI, invoke, toast } from './util.js';

const ASR = {
  lite: ['Лёгкая', 'Успевает даже на слабом ПК, но чаще ошибается'],
  fast: ['Быстрая', 'Золотая середина для большинства видео'],
  best: ['Точная', 'Лучше всех понимает речь, медленнее на слабом процессоре'],
};
const E = { list: null, busy: '', done: 0, total: 0 };

export function extraGroups() {
  setTimeout(load, 0);
  return `<div class="set-group"><div class="heading">Модель караоке</div><div class="set-card">
      ${row('Модель для отделения голоса', '<span id="kar-model">Kim Mel-Band RoFormer</span>', '<button class="btn" data-cmd="kar-model" id="kar-model-b" style="display:none"></button>')}
      <div class="folder-row muted caption">С ней караоке убирает голос из любой песни или оставляет только его. Kim Mel-Band RoFormer — модель Kimberley Jensen, лицензия MIT. Считает ONNX Runtime от Microsoft</div>
    </div></div>
    <div class="set-group"><div class="heading">Модели автосубтитров</div><div class="set-card">
      ${Object.entries(ASR).map(([id, [n, about]]) => row(`${n} модель субтитров`, `<span id="asr-m-${id}">${about}</span>`, `<button class="btn" data-asrm="${id}" id="asr-b-${id}" style="display:none"></button>`)).join('')}
      <div class="folder-row muted caption">Распознают речь в видео прямо на компьютере, без интернета. Хватит одной. Whisper, лицензия MIT</div>
    </div></div>`;
}

async function load() {
  if (TAURI) try { E.list = await invoke('asr_models'); } catch { E.list = null; }
  draw();
}

function draw() {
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
      settings.asrModel = id; saveSettings();
      toast('Модель автосубтитров готова');
    }
  } catch (e) { toast(String(e), 5000); }
  E.busy = '';
  load();
}

export function initExtra() {
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-asrm]'); if (b) press(b.dataset.asrm); });
  if (TAURI && TAURI.event) TAURI.event.listen('asr-progress', (e) => { const p = e.payload || {}; if (p.id !== E.busy) return; E.done = p.done; E.total = p.total; draw(); });
}
