// Glow для ПК — output.js (1.38): что сейчас с устройством вывода (эксклюзивный режим, второе устройство).

import { t as tl } from './i18n.js';
import { engine, settings } from './state.js';
import { $, TAURI, toast } from './util.js';

const BASE = 'Glow играет прямо в устройство, минуя Windows, а частота — как у трека. Другие программы на этом устройстве замолчат, пока играет музыка';
let said = '';

/** Подпись настройки: пояснение или то, что получилось на самом деле. */
export function outText() {
  const d = engine.deviceInfo;
  if (!settings.audioExclusive || !d) return BASE;
  if (d.exclusive) return `Включён: ${String(d.rate / 1000).replace('.', ',')} кГц, ${d.bits} бит, без обработки Windows`;
  return d.note ? `Не включился: ${d.note}. Glow играет обычным способом` : BASE;
}

export function initOut() {
  engine.addEventListener('out', (e) => {
    const el = $('#out-st');
    if (el) el.textContent = tl(outText());
    const d = e.detail, bad = settings.audioExclusive && !d.exclusive ? d.note || '' : '';
    // Об одной и той же причине говорим один раз, а не на каждом треке.
    if (bad && bad !== said) toast(`Эксклюзивный режим не включился: ${bad}`, 5000);
    said = bad;
  });
  if (!TAURI || !TAURI.event) return;
  TAURI.event.listen('audio-second', ({ payload: p }) => {
    if (!p || !p.name || p.name !== settings.audioDevice2) return;
    toast(p.ok ? `Второе устройство играет: ${p.name}` : `Второе устройство недоступно: ${p.name}`, 3500);
  });
}
