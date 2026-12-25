// Glow для ПК — voice.js (2.2): голосовое управление без интернета. Микрофон и распознавание — в ядре (voice.rs),
// здесь разбор фразы (voiceParse в pure.js), поиск названия на слух и табличка «Слушаю».

import { askFind, askRead } from './ask.js';
import { karaokeOn, setKaraoke } from './karaoke.js';
import { t as tl } from './i18n.js';
import { toggleMilk } from './milkshow.js';
import { DOING, doingOff, doingOn } from './modes.js';
import { cycleRepeat, next, openNow, playTracks, prev, setSleep, setVolume, toggleFav, togglePlay, toggleShuffle, closeNow } from './player.js';
import { hearName, soundsLike, voiceParse } from './pure.js';
import { duckHold, duckOff, hush, radioOn, sayWhat, voiceKind } from './radio.js';
import { playSimilar } from './similar.js';
import { S, curTrack, engine, favs, isFav, meta, saveSettings, settings } from './state.js';
import { $, LANG, TAURI, UNKNOWN_ARTIST, invoke, toast } from './util.js';

const V = { gen: 0, on: false, el: null, hide: 0, ready: null, names: null, ver: null };
export const voiceState = V;

// ---------- Что доступно ----------

export async function voiceReady() {
  const l = TAURI ? await invoke('asr_models').catch(() => []) : [];
  V.ready = Array.isArray(l) && l.some((m) => m.have);
  return V.ready;
}

/** Названия, как они слышатся: считаем один раз на медиатеку. */
function names() {
  if (V.ver === S.tracks && V.names && V.pl === meta.playlists.length) return V.names;
  const f = (l, name) => ({ l, s: l.map((x) => soundsLike(name(x))) });
  V.ver = S.tracks; V.pl = meta.playlists.length;
  const tr = S.tracks.filter((t) => !t.missing);
  V.names = { artist: f(S.artists, (a) => a.name), playlist: f(meta.playlists, (p) => p.name), album: f(S.albums.filter((a) => a.name), (a) => a.name), track: f(tr, (t) => t.title.replace(/\s*[([].*$/, '') || t.title), full: f(tr, (t) => `${t.artist} ${t.title}`) };
  return V.names;
}
const songsOf = (kind, x) => (kind === 'artist' ? S.tracks.filter((t) => t.artist === x.name || t.album_artist === x.name) : kind === 'playlist' ? x.tracks.map((p) => S.byPath.get(p)).filter((t) => t && !t.missing) : kind === 'album' ? x.tracks : null);

/** Найти, что назвали: { kind, x, s } или null. */
export function hearWhat(text, only = '') {
  const N = names(), bonus = { artist: 0.02, playlist: 0.015, album: 0.005, track: 0.01, full: 0 };
  let best = null;
  for (const k of Object.keys(N)) {
    if (only && k !== only && !(only === 'track' && k === 'full')) continue;
    const [i, s] = hearName(text, N[k].s);
    if (i >= 0 && (!best || s + bonus[k] > best.s)) best = { kind: k === 'full' ? 'track' : k, x: N[k].l[i], s: s + bonus[k] };
  }
  return best;
}

async function playWhat(text, kind, strict) {
  const hit = hearWhat(text, kind), ask = kind ? null : askRead(text);
  const go = () => {
    const { kind: k, x } = hit;
    if (k === 'track') { playTracks([x, ...S.tracks.filter((t) => t !== x && t.artist === x.artist && !t.missing)], 0); return `${x.title} — ${x.artist || UNKNOWN_ARTIST}`; }
    const l = songsOf(k, x);
    if (!l.length) return '';
    playTracks(l, k === 'album' ? 0 : Math.floor(Math.random() * l.length), { shuffle: k !== 'album' });
    return x.name;
  };
  if (hit && hit.s >= (strict ? 0.86 : 0.84)) return go();
  if (ask) { const l = await askFind(ask); if (l.length) { playTracks(l.slice(0, 200), 0); return ask.says.join(' · '); } }
  if (hit && hit.s >= (strict ? 0.8 : 0.62)) return go();
  return '';
}

/** Выполнить. → что показать человеку; '' — не вышло. */
export async function voiceDo(c) {
  const t = curTrack(), need = (f) => { if (!t) return tl('Сейчас ничего не играет'); return f(); };
  switch (c.do) {
    case 'hello': setTimeout(() => voiceListen(), 60); return tl('Слушаю…');
    case 'pause': if (engine.playing) togglePlay(); return tl('Пауза');
    case 'play': if (!engine.playing) { if (t) togglePlay(); else if (S.tracks.length) playTracks(S.tracks, Math.floor(Math.random() * S.tracks.length), { shuffle: true }); } return tl('Играет');
    case 'next': return need(() => { next(); return tl('Следующий трек'); });
    case 'prev': return need(() => { prev(); return tl('Предыдущий трек'); });
    case 'again': return need(() => { engine.seek(0); return tl('С начала'); });
    case 'up': setVolume(settings.volume + 0.12); return `${tl('Громкость')} ${Math.round(settings.volume * 100)}%`;
    case 'down': setVolume(settings.volume - 0.12); return `${tl('Громкость')} ${Math.round(settings.volume * 100)}%`;
    case 'vol': setVolume(c.n / 100); return `${tl('Громкость')} ${c.n}%`;
    case 'mute': case 'unmute': settings.muted = c.do === 'mute'; engine.setMuted(settings.muted); saveSettings(); return tl(settings.muted ? 'Звук выключен' : 'Звук включён');
    case 'like': return need(() => { if (!isFav(t.path)) toggleFav(t.path); return tl('В избранном'); });
    case 'shuffle': if (t) { if (!S.shuffle) toggleShuffle(); } else playTracks(S.tracks, 0, { shuffle: true }); return tl('Вперемешку');
    case 'repeat': cycleRepeat(); return tl('Повтор переключён');
    case 'what': return need(() => { if (settings.voiceTalk && voiceKind()) setTimeout(sayWhat, 200); return `${t.title} — ${t.artist || UNKNOWN_ARTIST}`; });
    case 'similar': return need(() => { playSimilar(t); return tl('Похожие песни'); });
    case 'milk': return need(() => { if (!S.nowOpen) openNow(); toggleMilk(true); return tl('Визуализатор'); });
    case 'lyrics': return need(() => { openNow('lyrics'); return tl('Текст песни'); });
    case 'karaoke': setKaraoke(!karaokeOn(), true); return tl('Караоке');
    case 'close': if (S.nowOpen) closeNow(); return tl('Готово');
    case 'favs': { const l = S.tracks.filter((x) => favs.has(x.path)); if (!l.length) return tl('В избранном пока пусто'); playTracks(l, 0, { shuffle: true }); return tl('Избранное'); }
    case 'radio': radioOn(true); return settings.radio ? tl('Радио Glow в эфире') : '';
    case 'radiooff': radioOn(false); return tl('Радио выключено');
    case 'work': case 'game': case 'party': case 'sleep': doingOn(c.do); return `${tl('Режим')}: ${tl(DOING[c.do].name)}`;
    case 'modeoff': doingOff(true); return tl('Обычный режим');
    case 'sleep-t': setSleep(c.n); return c.n ? tl('Таймер сна: {0} мин').replace('{0}', c.n) : tl('Таймер сна выключен');
    case 'seek': return need(() => { engine.seek(Math.max(0, engine.time + c.n)); return `${c.n > 0 ? '+' : '−'}${Math.abs(c.n)} ${tl('с')}`; });
    case 'play-x': return playWhat(c.text, c.kind, false);
    case 'maybe': return playWhat(c.text, '', true);
    default: return '';
  }
}

// ---------- Табличка ----------

const HINTS = ['«Включи что-нибудь грустное»', '«Громкость тридцать»', '«Что играет?»', '«Таймер сна на полчаса»', '«Включи похожее»', '«Режим вечеринка»'];
function panel(stage, text = '') {
  clearTimeout(V.hide);
  if (!V.el) {
    V.el = document.createElement('div'); V.el.id = 'voice';
    V.el.innerHTML = '<span class="vo-orb"><i></i><i></i><i></i><b></b></span><span class="vo-w"><b data-noi18n></b><small data-noi18n></small></span>';
    V.el.onclick = () => voiceStop();
    document.body.append(V.el); void V.el.offsetWidth;
  }
  const e = V.el, b = e.querySelector('.vo-w b'), s = e.querySelector('small');
  if (!stage) { e.className = ''; return; }
  e.className = `on ${stage}`;
  if (stage === 'listen') { b.textContent = tl('Слушаю…'); s.textContent = tl(HINTS[Math.floor(Math.random() * HINTS.length)]); }
  else if (stage === 'think') { b.textContent = tl('Понимаю…'); s.textContent = ''; }
  else { b.textContent = text; s.textContent = V.said || ''; V.hide = setTimeout(() => panel(''), stage === 'bad' ? 3400 : 2400); }
}

const prompt = () => {
  const top = [...S.artists].sort((a, b) => (b.tracks ? b.tracks.length : 0) - (a.tracks ? a.tracks.length : 0)).slice(0, 14).map((a) => a.name);
  return `${LANG === 'en' ? 'Glow player commands: play, pause, next, louder, volume 30, sleep timer, what is playing.' : 'Команды плееру Glow: включи, пауза, дальше, громче, потише, громкость 30, таймер сна, что играет.'} ${top.join(', ')}.`.slice(0, 400);
};

/** Слушать одну фразу. Повторное нажатие — отмена. */
export async function voiceListen() {
  if (V.on) { voiceStop(); return; }
  if (!(await voiceReady())) { toast(tl('Сначала скачай распознавание речи, 60 МБ'), 4000); (await import('./setpages.js')).showSetting('extra', 'Распознавание речи', 'voice'); return; }
  hush();
  V.on = true; V.said = '';
  duckHold(-20, 350); panel('listen'); $('#btn-voice')?.classList.add('on');
  try { V.gen = await invoke('voice_start', { wake: false, lang: LANG === 'en' ? 'en' : 'ru', prompt: prompt() }); } catch (e) { done('bad', String(e)); }
}
export function voiceStop() { if (V.on) { invoke('voice_stop').catch(() => {}); done(''); } else panel(''); }
function done(stage, text) {
  V.on = false; duckOff(); panel(stage, text); $('#btn-voice')?.classList.remove('on');
  setTimeout(wakeSync, 400);
}

/** Ждать «Глоу»: микрофон открыт, пока включена настройка и не идёт обычная команда. */
export async function wakeSync() {
  if (V.on) return;
  const want = settings.voice && settings.voiceWake && !S.mini;
  if (!want) { if (V.wake) { V.wake = false; invoke('voice_stop').catch(() => {}); } return; }
  if (!(await voiceReady()) || V.on) return;
  V.wake = true;
  invoke('voice_start', { wake: true, lang: LANG === 'en' ? 'en' : 'ru', prompt: `${LANG === 'en' ? 'Glow, pause.' : 'Глоу, пауза.'} ${prompt()}` }).then((g) => { V.gen = g; }).catch(() => { V.wake = false; });
}

async function onVoice(p) {
  if (p.wake) {
    if (p.stage === 'error') { V.wake = false; toast(p.text, 5000); return; }
    if (p.stage !== 'text' || V.on) return;
    const c = voiceParse(p.text, { wake: true });
    if (!c || c.do === 'maybe') return;
    V.said = p.text;
    const r = await voiceDo(c);
    if (r && c.do !== 'hello') panel('done', r);
    return;
  }
  if (!V.on) return;
  if (p.stage === 'level') { if (V.el) V.el.style.setProperty('--l', p.level.toFixed(3)); return; }
  if (p.stage === 'think') { panel('think'); return; }
  if (p.stage === 'none') { done('bad', tl('Ничего не услышал')); return; }
  if (p.stage === 'error') { done('bad', p.text); return; }
  if (p.stage !== 'text') return;
  V.said = `«${p.text.replace(/^["«]|["».]+$/g, '')}»`;
  const c = voiceParse(p.text);
  let r = '';
  // Сначала музыка возвращается к своей громкости: «громче» считается от неё.
  if (c) { V.on = false; r = await voiceDo(c); }
  done(r ? 'done' : 'bad', r || tl('Не понял. Попробуй сказать иначе'));
}

export const voiceBtn = () => { const b = $('#btn-voice'); if (b) b.hidden = !settings.voice; };
export function initVoice() {
  const b = $('#btn-voice');
  if (b) b.onclick = voiceListen;
  voiceBtn();
  if (TAURI && TAURI.event) TAURI.event.listen('voice', (e) => onVoice(e.payload || {}));
  setTimeout(wakeSync, 6000);
}
