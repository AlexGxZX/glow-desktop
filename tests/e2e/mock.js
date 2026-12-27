// Подмена Tauri для автотестов: медиатека из 54 треков, файлы настроек в sessionStorage.
(() => {
  // Предложение тура (1.33) не мешает другим тестам; свой тест включает его флагом tour.
  if (!sessionStorage.getItem('tour')) window.__GLOW_NO_TOUR = true;
  // Окно первого запуска (1.40) — тоже: включается флагом welcome.
  if (!sessionStorage.getItem('welcome')) window.__GLOW_NO_WELCOME = true;
  window.__glowListeners = {};
  window.__glowEmit = (name, payload) => (window.__glowListeners[name] || []).forEach((cb) => cb({ payload }));
  window.__glowCalls = [];
  const artists = ['Neon Coast','Mira Vale','Северный ветер','Kairo','Lumen Drift','Ольга Ночь'];
  const albums = ['Afterglow','Midnight Static','Город спит','Prism','Slow Waves','Тёплые лампы'];
  const genres = ['Synthwave','Indie','Электроника','Lo-fi','Поп','Ambient'];
  const tracks = [];
  let n = 0;
  for (let a = 0; a < 6; a++) for (let k = 1; k <= 9; k++) {
    n++;
    tracks.push({ path: `C:\\Music\\${albums[a]}\\${k}.wav#${n}`, real: `/__media/t${n % 4}.wav`,
      title: ['Свет','Night Drive','Echoes','Blue Hour','Пульс','Glass Heart','Неон','Drift','Последний трамвай'][k-1] + (a ? '' : ''),
      artist: artists[a], album: albums[a], album_artist: '', genre: genres[a], track_no: k, disc_no: 1, year: String(2018 + a),
      duration: 12, cover: `C:\\covers\\c${a}.jpg`, added: 1700000000 + n * 1000, mtime: 0, size: 3e7, format: 'FLAC',
      sample_rate: 44100, bit_depth: 16, channels: 2, bitrate: 1024, rg_track: '-6.2 dB', rg_album: '', folder: `C:\\Music\\${albums[a]}`, has_lyrics: k === 1 });
  }
  // 2.2: большая медиатека для карты музыки и замеров.
  for (let i = 0; i < +(sessionStorage.getItem('bigLib') || 0); i++) {
    const a = Math.floor((i * 7919 % 997) / 997 * 90), g = ['Synthwave','Indie Rock','Phonk','Lo-fi','Поп','Ambient','Jazz','Metal','Techno','Хип-хоп','Классика','Folk'][a % 12];
    tracks.push({ ...tracks[i % 54], path: `D:\\Big\\${a}\\${i}.flac`, title: `${['Тень','Свет','Река','Echo','Night','Огонь','Drift','Город'][i % 8]} ${i}`, artist: `Группа ${a}`, album: `Альбом ${a}-${i % 3}`, genre: g, year: String(1975 + a % 50), folder: `D:\\Big\\${a}` });
  }
  tracks[1].rg_track = '';
  if (sessionStorage.getItem('moved')) tracks[35].path = 'C:\\Moved\\Prism\\9.wav';
  if (sessionStorage.getItem('dupes')) tracks.push({ ...tracks[0], path: 'C:\\Music\\Copies\\Свет.mp3', format: 'MP3', bit_depth: 0, bitrate: 320, size: 9e6 });
  const byPath = new Map(tracks.map(t => [t.path, t]));
  if (sessionStorage.getItem('seedHistory') && !sessionStorage.getItem('seeded')) {
    sessionStorage.setItem('seeded', '1');
    // История за два года: самый частый — «Night Drive» Neon Coast.
    const at = (y, m, d, h) => Math.floor(new Date(y, m, d, h).getTime() / 1000);
    const history = [];
    for (let i = 0; i < 30; i++) history.push({ p: tracks[i % 9].path, t: at(2026, i % 12, 1 + (i % 27), 8 + (i % 14)) });
    for (let i = 0; i < 12; i++) history.push({ p: tracks[1].path, t: at(2026, 3, 1 + i, 21) });
    for (let i = 0; i < 5; i++) history.push({ p: tracks[20].path, t: at(2025, 5, 1 + i, 12) });
    history.sort((a, b) => a.t - b.t);
    sessionStorage.setItem('mockFiles', JSON.stringify({ meta: JSON.stringify({ history, plays: {}, last: {}, ratings: {}, playlists: [], favorites: [] }) }));
  }
  const lrc = `[00:00.50]Свет из окна
[00:02.00]рисует на стенах
[00:04.00]тёплые линии ночи
[00:06.00]мы едем без карты
[00:08.00]и город светится
[00:10.00]в такт нашим сердцам`;
  window.__TAURI__ = {
    core: {
      invoke: async (cmd, args) => {
        window.__glowCalls.push(cmd);
        if (cmd === 'load_library' && sessionStorage.getItem('empty')) return [];
        // 2.5: окно рабочих мест. Помним, что просили, и отвечаем этим же.
        if (cmd === 'win_geom') return window.__win || { rect: [320, 140, 1280, 800], max: false };
        if (cmd === 'win_put') { (window.__puts = window.__puts || []).push(args); const w = window.__win || { rect: [320, 140, 1280, 800] }; window.__win = { rect: args.rect || (args.size ? [320, 140, ...args.size] : w.rect), max: args.max }; return null; }
        if (cmd === 'revive_take' && sessionStorage.getItem('revive')) return { at: 1, path: 'C:\\Music\\Afterglow\\3.wav#3', t: 4, playing: true };
        if (cmd === 'load_library' || cmd === 'scan_library') return tracks;
        if (cmd === 'store_read_all') return { _journal: '1', ...JSON.parse(sessionStorage.getItem('mockFiles') || '{}') };
        // 2.2.1: данные пишутся правками; здесь то же, что делает store.rs.
        if (cmd === 'store_patch') {
          if (sessionStorage.getItem('patchFails')) throw new Error('диск полон');
          const f = JSON.parse(sessionStorage.getItem('mockFiles') || '{}'), o = JSON.parse(f.meta || '{}'), p = JSON.parse(args.patch);
          for (const k of p.drop || []) delete o[k];
          Object.assign(o, p.all);
          for (const k in p.del) for (const x of p.del[k]) delete (o[k] = o[k] || {})[x];
          for (const k in p.set) o[k] = Object.assign(o[k] || {}, p.set[k]);
          for (const k in p.cut) o[k] = o[k].filter((x) => !p.cut[k].includes(x));
          for (const k in p.push) { o[k] = [...(o[k] || []), ...p.push[k]]; if (p.keep && k in p.keep) o[k] = o[k].slice(Math.max(0, o[k].length - p.keep[k])); }
          f.meta = JSON.stringify(o); sessionStorage.setItem('mockFiles', JSON.stringify(f)); return null;
        }
        if (cmd === 'store_digest') { const { digest } = await import('./js/store.js'); return digest(JSON.parse(JSON.parse(sessionStorage.getItem('mockFiles') || '{}').meta || '{}')); }
        if (cmd === 'store_write') { const f = JSON.parse(sessionStorage.getItem('mockFiles') || '{}'); f[args.key] = args.content; sessionStorage.setItem('mockFiles', JSON.stringify(f)); return null; }
        if (cmd === 'store_delete') { const f = JSON.parse(sessionStorage.getItem('mockFiles') || '{}'); delete f[args.key]; sessionStorage.setItem('mockFiles', JSON.stringify(f)); return null; }
        if (cmd === 'pick_cover' || cmd === 'pick_image') return 'C:\\covers\\c4.jpg';
        if (cmd === 'write_tags') { const t = { ...byPath.get(args.path) }; for (const [k, v] of Object.entries(args.edit)) if (v !== null && v !== undefined && k !== 'cover' && k !== 'remove_cover') t[k] = v; if (args.edit.cover) t.cover = args.edit.cover; if (args.edit.remove_cover) t.cover = null; byPath.set(t.path, t); return t; }
        if (cmd === 'online_lyrics') return sessionStorage.getItem('fakeLyrics') ? { text: '[00:00.50]Текст из LRCLIB\n[00:03.00]вторая строка', synced: true, cached: false } : sessionStorage.getItem('lyrTried') ? { text: '', tried: [{ source: 'LRCLIB', error: '' }, { source: 'Musixmatch', error: 'просит капчу' }] } : null;
        // 1.34: перевод текста, темп и тональность, прокси.
        if (cmd === 'weather_city') return [{ name: 'Пермь', area: 'Пермский край', country: 'Россия', lat: 58.01, lon: 56.25 }, { name: 'Пермь', area: 'Другой край', country: 'Россия', lat: 50, lon: 50 }];
        if (cmd === 'weather_now') { window.__glowWx = args; return { code: 73, temp: -6.4 }; }
        if (cmd === 'lyrics_candidates') return [{ source: 'LRCLIB', artist: args.artist, title: args.title, duration: 12, synced: true, text: '[00:00.50]Выбранный вручную\n[00:02.00]строка' }];
        if (cmd === 'lyrics_translate') { window.__glowTr = args.to; return { lines: args.lines.map((l) => (l ? `EN ${l}` : '')), from: 'en', source: 'Google' }; }
        if (cmd === 'audio_bpmkey') { const n = [...args.path].reduce((x, c) => x + c.charCodeAt(0), 0); return { bpm: 90 + (n % 60), key: ['Am', 'C', 'Em', 'F#m'][n % 4], src: 'calc' }; }
        if (cmd === 'mxm_status') return window.__glowMxm || { state: 'ok', reason: '', until: 0, fails: 0, note: '' };
        if (cmd === 'mxm_check') { window.__glowMxm = null; return { state: 'ok', reason: '', until: 0, fails: 0, note: '' }; }
        if (cmd === 'proxy_set') { window.__glowProxy = args.spec; return args.spec ? 'http://' + args.spec : ''; }
        if (cmd.startsWith('ym_')) {
          const yt = (id, al, title) => ({ path: `ym:${id}:${al}`, ym: id, title, artist: 'Ya Artist', album: 'Ya Album', duration: 200, cover: null, folder: 'Яндекс Музыка', format: 'Яндекс', added: 0, ym_album: al, ym_artists: [['77', 'Ya Artist']] });
          if (cmd === 'ym_status') return { on: true, login: 'tester', name: 'Tester', plus: true };
          if (cmd === 'ym_likes') return [yt('1', '10', 'Лайк')];
          if (cmd === 'ym_playlists') return [];
          if (cmd === 'ym_search') return { best: { type: 'artist', item: { id: '77', name: 'Ya Artist', genres: 'pop', cover: null } }, tracks: [yt('2', '10', 'Найденный трек')], albums: [{ id: '10', title: 'Ya Album', artist: 'Ya Artist', year: 2024, count: 2, cover: null }], artists: [] };
          if (cmd === 'ym_album') return { info: { id: '10', title: 'Ya Album', artist: 'Ya Artist', year: 2024 }, tracks: [yt('2', '10', 'Найденный трек'), yt('3', '10', 'Второй')] };
          if (cmd === 'ym_artist') return { info: { id: '77', name: 'Ya Artist', genres: 'pop' }, tracks: [yt('2', '10', 'Найденный трек')], albums: [{ id: '10', title: 'Ya Album', artist: 'Ya Artist', year: 2024 }] };
          if (cmd === 'ym_wave_start') { window.__glowWave = args.seed; throw new Error('нет сети'); } // без ядра трек Яндекса не играет
          return null;
        }
        if (cmd === 'search_covers') return [0, 1, 2, 3].map((i) => ({ path: `C:\\covers\\c${i}.jpg`, source: i % 2 ? 'MusicBrainz' : 'iTunes', title: `Вариант ${i + 1}`, size: '1000×1000' }));
        if (cmd === 'lastfm_available') return true;
        if (cmd === 'lastfm_begin') return { token: 'tok', url: 'https://www.last.fm/api/auth/?api_key=k&token=tok' };
        if (cmd === 'lastfm_finish') return { name: 'tester', key: 'sk123' };
        if (cmd === 'listenbrainz_check') return 'lb-user';
        if (cmd === 'lastfm_scrobble' || cmd === 'listenbrainz_submit') { window.__glowScrobbled = (window.__glowScrobbled || 0) + args.items.length; return args.items.length; }
        if (cmd === 'read_tracks') return args.paths.flatMap((p) => /\.wav|\.flac|\.mp3/i.test(p) ? [{ ...tracks[0], path: p, title: 'Внешний трек', artist: 'Гость' }] : [{ ...tracks[0], path: p + '\\a.flac', title: 'Из папки', artist: 'Гость' }, { ...tracks[1], path: p + '\\b.flac', title: 'Из папки 2', artist: 'Гость' }]);
        if (cmd === 'list_lrc') return ['D:\\Lyrics\\Mira Vale - Night Drive.lrc'];
        if (cmd === 'pick_motion') return sessionStorage.getItem('fakeMotion') || 'D:\\anim\\loop.webm';
        if (cmd === 'motion_cover') return null;
        if (cmd === 'pick_folder') return 'D:\\Lyrics';
        if (cmd === 'save_file') { sessionStorage.setItem('savedSync', args.content); return true; }
        if (cmd === 'pick_file') return 'D:\\x.glowsync';
        if (cmd === 'read_text') return args.path.endsWith('.lrc') ? '[00:00.00]Текст из папки\n[00:03.00]вторая строка' : sessionStorage.getItem('savedSync');
        if (cmd === 'write_folder_image') return args.folder + '\\folder.jpg';
        if (cmd === 'check_update') return sessionStorage.getItem('fakeUpdate') ? { version: '9.9.9', current: '1.13.0', notes: 'Тестовое обновление\n— пункт', date: '' } : null;
        if (cmd === 'install_update') { window.__glowEmit('update-progress', 0.5); return null; }
        if (cmd.startsWith('sync_')) {
          const on = sessionStorage.getItem('syncOn');
          const info = { running: !!on, ip: '192.168.1.5', port: 47631, token: 'x', link: 'glow://pair?v=1', qr: '<svg viewBox="0 0 4 4"><rect width="4" height="4" fill="#fff"/><path d="M1 1h2v2h-2z"/></svg>', name: 'DESKTOP-TEST', peer: on ? { name: 'Redmi Note', host: '192.168.1.7', port: 47632, platform: 'android' } : null, glow_dir: 'C:\\Users\\User\\Music\\Glow', free: 2e11, total: 5e11, error: '' };
          if (cmd === 'sync_start') { sessionStorage.setItem('syncOn', '1'); return { ...info, running: true, peer: info.peer || { name: 'Redmi Note', host: '192.168.1.7', port: 47632, platform: 'android' } }; }
          if (cmd === 'sync_status') return info;
          if (cmd === 'sync_peer_hello') return { name: 'Redmi Note', platform: 'android', free: 8e9, total: 1.28e11 };
          if (cmd === 'sync_peer_library' && sessionStorage.getItem('bigPhone')) return Array.from({ length: 300 }, (_, i) => ({ id: 'b' + i, name: `b${i}.mp3`, title: `Песня ${i}`, artist: `Группа ${i % 30}`, album: `Альбом ${i % 60}`, duration: 180, size: 7e6, format: 'MP3' }));
          if (cmd === 'sync_peer_library') return [
            { id: 'a1', name: '1.flac', title: tracks[0].title, artist: tracks[0].artist, album: tracks[0].album, duration: 12, size: 3e7, format: 'FLAC' },
            { id: 'a2', name: 'x.mp3', title: tracks[0].title, artist: tracks[0].artist, album: tracks[0].album, duration: 12, size: 9e6, format: 'MP3' },
            { id: 'a3', name: 'Только на телефоне.mp3', title: 'Только на телефоне', artist: 'Phone Band', album: 'Mobile', duration: 200, size: 8e6, format: 'MP3' }];
          if (cmd === 'sync_queue') { window.__glowJobs = args.jobs; const q = args.jobs.map((j, i) => ({ ...j, id: i + 1, done: j.size / 2, state: i ? 'wait' : 'run', error: '' })); setTimeout(() => window.__glowEmit('sync-queue', q), 50); return q; }
          if (cmd === 'sync_peer_delete') return { deleted: args.ids, failed: [], pending: [] };
          if (cmd === 'sync_peer_data') {
            if (args.doc) { window.__glowDataSent = args.doc; return { ok: true, message: 'в историю +1' }; }
            return { tracks: { 7: { title: tracks[0].title, artist: tracks[0].artist, format: 'FLAC', duration: 12, name: '1.flac', size: 3e7 } }, favorites: ['7'], ratings: { 7: 5 }, history: [{ id: '7', t: 1700000000 }], playlists: [{ name: 'С телефона', tracks: ['7'] }] };
          }
          return null;
        }
        // 1.35: пульт, общая очередь, вывод на устройства, защита слуха, каталог.
        if (cmd.startsWith('web_')) {
          const w = window.__glowWeb ||= { remote: false, party: false };
          if (cmd === 'web_state') { window.__glowWebDoc = args.doc; return null; }
          if (cmd === 'web_set') { if (args.remote !== null) w.remote = args.remote; if (args.party !== null) w.party = args.party; }
          const qr = '<svg viewBox="0 0 4 4"><rect width="4" height="4" fill="#fff"/><path d="M1 1h2v2h-2z"/></svg>';
          const l = (k) => [{ ip: '192.168.1.5', url: `http://192.168.1.5:47632/#${k}`, qr }, { ip: '10.0.0.2', url: `http://10.0.0.2:47632/#${k}`, qr }];
          return { ...w, port: 47632, error: '', links: w.remote ? l('k=1') : [], guests: w.party ? l('g=1') : [] };
        }
        // 1.38: караоке — модель «скачивается» по шагам, голос «отделяется» по запросу теста.
        if (cmd === 'world3d_open' || cmd === 'world3d_close') { (window.__w3d ||= []).push([cmd, args]); return null; }
        // 2.2: «Слух». Без sessionStorage 'ear' модели не скачаны; ключ 'earAll' — { путь: 22 числа }.
        if (cmd === 'ear_status') return { ready: !!sessionStorage.getItem('ear'), mb: 109, have: 0 };
        if (cmd === 'ear_download') { for (const d of [0.3, 1]) { window.__glowEmit('ear-progress', { done: 109e6 * d, total: 109e6 }); await new Promise((r) => setTimeout(r, 80)); } sessionStorage.setItem('ear', '1'); return null; }
        if (cmd === 'ear_delete') { sessionStorage.removeItem('ear'); return null; }
        if (cmd === 'ear_all') return JSON.parse(sessionStorage.getItem('earAll') || '{}');
        if (cmd === 'ear_get') return Array(22).fill(0).map((_, i) => ([215, 40, 60, 40, 190, 30, 215, 170][i] ?? 120));
        if (cmd === 'ear_line') return { step: 5, n: 8, v: [].concat(...Array(40).fill([215, 40, 60, 40, 190, 30, 215, 170])) };
        if (cmd === 'ear_text') return args.lines.map((s) => (/груст|sad/i.test(s) ? [5, 200, 10, 5, 20] : [10, 20, 200, 20, 20]));
        if (cmd === 'taste_map') return sessionStorage.getItem('tasteMap') ? args.init.map(([x, y]) => [x * 9 + Math.sin(y * 7) * 2, y * 9 + Math.cos(x * 6) * 2]) : null;
        // 2.2: порядок в файлах.
        const mvAll = (l) => { for (const [a, b] of l) { const t = { ...byPath.get(a), path: b }, i = tracks.findIndex((x) => x.path === a); byPath.delete(a); byPath.set(b, t); if (i >= 0) tracks[i] = t; } };
        if (cmd === 'tts_status') return { ready: !!sessionStorage.getItem('tts'), mb: 398 };
        if (cmd === 'tts_say') { const n = 44100 * (+sessionStorage.getItem('ttsLen') || 1), b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0))); w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true); for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i * 0.03) * 9000 * Math.abs(Math.sin(i / 4000)), true); (window.__said = window.__said || []).push(args.text), window.__sayArgs = args; return b; }
        if (cmd === 'audio_duck') return null;
        if (cmd === 'voice_start') { window.__voice = args; return 7; }
        if (cmd === 'acoust_find') { if (sessionStorage.getItem('noNet')) throw new Error('net:Нет связи с acoustid.org'); return [{ score: 0.96, title: 'Угадано', artist: 'Кино', album: 'Ночь', year: 1986, track_no: 3 }, { score: 0.6, title: 'Другое', artist: 'Кино', album: '', year: 0, track_no: 0 }]; }
        if (cmd === 'quality_all') return sessionStorage.getItem('puffed') ? Object.fromEntries(tracks.slice(0, 9).map((t) => [t.path, { v: 'puffed', top: 16000, was: 128 }])) : {};
        if (cmd === 'quality_check') { const n = [...byPath.keys()].indexOf(args.path); return { v: { 2: 'cut', 5: 'fake', 9: 'fake', 12: 'puffed', 20: 'hires' }[n] || 'ok', top: 16000, was: 128, secs: 41, want: 200 }; }
        if (cmd === 'organize_apply') { window.__org = args.moves; mvAll(args.moves); return { done: args.moves, failed: [] }; }
        if (cmd === 'organize_last') return (window.__org || []).length;
        if (cmd === 'organize_undo') { const r = window.__org.map(([a, b]) => [b, a]); mvAll(r); window.__org = []; return { done: r, failed: [] }; }
        if (cmd === 'lyrics_find') return /крови/.test(args.q) ? [[args.paths[3], 'Группа крови на рукаве']] : [];
        if (cmd === 'taste_near' || cmd === 'taste_todo') return cmd === 'taste_todo' ? [] : null;
        if (cmd === 'asr_models') return ['lite', 'fast', 'best'].map((id, i) => ({ id, mb: [78, 190, 547][i], have: (window.__asr ||= []).includes(id) }));
        if (cmd === 'asr_download') { window.__asr.push(args.id); return null; }
        if (cmd === 'asr_delete') { window.__asr = window.__asr.filter((x) => x !== args.id); return null; }
        if (cmd === 'karaoke_status') return { kim: { have: !!sessionStorage.getItem('karModel'), mb: 913, part: 0 }, fast: { have: !!sessionStorage.getItem('karFast'), mb: 59, part: 0 }, downloading: false, runtime: true, gpu_err: sessionStorage.getItem('karGpuErr'), cache_mb: 0, cached: 0 };
        if (cmd === 'karaoke_download') {
          for (const d of [0.2, 0.6, 1]) { window.__glowEmit('karaoke-download', { done: (args.fast ? 59e6 : 913e6) * d, total: args.fast ? 59e6 : 913e6, check: d === 1 }); await new Promise((r) => setTimeout(r, 60)); }
          sessionStorage.setItem(args.fast ? 'karFast' : 'karModel', '1');
          return null;
        }
        // 2.3: пульт по инструментам, проверка слуха, слепой тест, шум комнаты, главы.
        if (cmd === 'parts_status') return { have: !!sessionStorage.getItem('parts'), mb: 84, part: 0, downloading: false, runtime: true, cache_mb: 0, cached: 0 };
        if (cmd === 'parts_download') { for (const d of [0.4, 1]) { window.__glowEmit('parts-download', { done: 84e6 * d, total: 84e6 }); await new Promise((r) => setTimeout(r, 60)); } sessionStorage.setItem('parts', '1'); return null; }
        if (cmd === 'parts_set') { Object.assign(window.__parts ||= {}, args.p); return null; }
        if (cmd === 'parts_want') { window.__partsWant = args; return null; }
        if (cmd === 'tone_set') { (window.__tones ||= []).push(args); return null; }
        if (cmd === 'blind_load') { window.__blind = args; return { lossless: true }; }
        if (cmd === 'blind_play') { (window.__blindPlay ||= []).push(args.which); return null; }
        if (cmd === 'noise_start') { window.__noise = args.max; setTimeout(() => window.__glowEmit('noise', { db: -42, gain: 3.5 }), 60); return null; }
        if (cmd === 'noise_stop') { window.__noise = null; return null; }
        if (cmd === 'book_chapters') return [{ t: 0, title: 'Начало' }, { t: 4, title: 'Дорога' }, { t: 8, title: '' }];
        if (cmd === 'audio_set') { window.__aset = { ...window.__aset, ...Object.fromEntries(Object.entries(args.p || {}).filter(([, v]) => v !== undefined && v !== null)) }; }
        if (cmd === 'karaoke_set') { Object.assign(window.__glowKar ||= {}, args.p); return null; }
        if (cmd === 'karaoke_delete') { sessionStorage.removeItem({ kim: 'karModel', fast: 'karFast' }[args.what]); return null; }
        if (cmd === 'karaoke_want') { (window.__glowWant ||= []).push(args); return args.later.length; }
        if (cmd === 'audio_second') { window.__glowSecond = { ...window.__glowSecond, ...args }; return null; }
        // Ядро отвечает, только если тест его включил: остальные проверяют браузерный движок.
        if (sessionStorage.getItem('core')) {
          if (cmd === 'audio_open') { window.__glowOpen = args; return { name: args.device || 'Динамики', rate: 44100, channels: 2, lost: false, exclusive: !!args.exclusive, bits: 24, note: '' }; }
          // 1.39: карта трека (124 BPM, дроп на 60,4 с) и время, которое двигает сам тест.
          if (sessionStorage.getItem('map')) {
            const beat = 60 / 124, dur = 200;
            if (cmd === 'audio_map' || cmd === 'audio_prints') {
              const mk = (path) => {
                const n = [...path].reduce((x, c) => (x * 31 + c.charCodeAt(0)) >>> 0, 7);
                const wave = (i, a, b) => 0.5 + 0.5 * Math.sin(i * a + (n % 97)) * Math.cos(i * b + (n % 13));
                const lvl = (t) => (t < 15 ? 0.45 : t < 45 ? 0.75 : t < 60.4 ? 0.35 : t < 120 ? 1 : t < 180 ? 0.8 : 0.4);
                const print = []; for (let b = 0; b < 3; b++) for (let i = 0; i < 200; i++) print.push(Math.round(255 * lvl(i) * (0.35 + 0.65 * wave(i, 0.31 + b * 0.4, 0.05 + b * 0.02))));
                return { dur, bpm: 124, steady: 0.95, beats: Array.from({ length: 412 }, (_, i) => +(0.41 + i * beat).toFixed(3)), bar: 0,
                  sections: [{ s: 0, e: 15.9, k: 'intro', en: 0.45 }, { s: 15.9, e: 44.9, k: 'verse', en: 0.75 }, { s: 44.9, e: 60.4, k: 'build', en: 0.35 }, { s: 60.4, e: 120, k: 'chorus', en: 1 }, { s: 120, e: 180, k: 'verse', en: 0.8 }, { s: 180, e: 200, k: 'outro', en: 0.4 }],
                  drops: [{ t: 60.408, p: 0.9 }], en: Array.from({ length: 400 }, (_, i) => Math.round(255 * lvl(i / 2))), print };
              };
              if (cmd === 'audio_prints') return args.paths.map((p) => mk(p).print);
              return mk(args.path);
            }
            if (cmd === 'audio_load') { window.__glowT = args.id; return { duration: dur, rate: 44100 }; }
            if (cmd === 'audio_prepare') { (window.__glowPrep ||= []).push(args); return { duration: dur, rate: 44100 }; }
            if (cmd === 'audio_seek') { window.__glowSeek = args.sec; return null; }
            if (cmd === 'audio_vis') return window.__glowVis || null;
          }
          if (cmd === 'audio_load') { window.__glowT = args.id; return { duration: 12, rate: 44100 }; }
          if (cmd === 'audio_devices') return { list: ['Динамики', 'Наушники'], default: 'Динамики' };
        }
        // Клип (2.1): вместо звука — ровный удар раз в полсекунды, файл складываем в память.
        if (cmd === 'clip_pcm') {
          const n = Math.round(args.secs * 48000), v = new Int16Array(n * 2);
          for (let i = 0; i < n; i++) { const x = (args.start + i / 48000) % 0.5; v[i * 2] = v[i * 2 + 1] = Math.sin(345 * x) * Math.exp(-x * 14) * 22000; }
          return v.buffer;
        }
        if (cmd === 'clip_open') { window.__clip = { name: args.name, size: 0, head: '' }; return 5; }
        if (cmd === 'clip_write') { if (!window.__clip.size) window.__clip.head = String.fromCharCode(...args.subarray(4, 8)); window.__clip.size += args.length; return null; }
        if (cmd === 'clip_close') { window.__clip.kept = args.keep; return `C:/Users/me/Videos/Glow/${window.__clip.name}.mp4`; }
        if (cmd === 'cast_discover') return [{ id: 'c1', name: 'Колонка в зале', kind: 'cast', model: 'Nest Audio' }, { id: 'd1', name: 'Телевизор', kind: 'dlna', model: 'X90' }];
        if (cmd === 'cast_connect') return { volume: 0.4 };
        if (cmd === 'cast_load') { window.__glowCast = args.load; const n = args.load.n; setTimeout(() => window.__glowEmit('cast-status', { n, state: 'playing', t: args.load.start, volume: 0.4 }), 30); return null; }
        if (cmd === 'cast_cmd') { (window.__glowCastCmds ||= []).push(args); return null; }
        // За окном (2.4): обои, заставка, OBS, подсветка.
        if (/^(out_|outside_|saver_|obs_|lights_)/.test(cmd)) {
          ((window.__out ||= {})[cmd] ||= []).push(args);
          if (cmd === 'obs_set') return args.on ? 'http://127.0.0.1:47640/' : '';
          if (cmd === 'lights_find') return { openrgb: { ok: true, devices: [['Клавиатура', 104], ['Мышь', 2]], error: '' }, wled: [{ ip: '192.168.1.40', name: 'Лента за столом', leds: 120 }], hue: ['192.168.1.30'] };
          if (cmd === 'lights_status') return { ok: true, devices: [['Клавиатура', 104], ['Мышь', 2]], error: '' };
          if (cmd === 'lights_hue') { if ((window.__press = (window.__press || 0) + 1) < 2) throw 'press'; return { ip: args.ip, key: 'k'.repeat(20), lights: [['1', 'Торшер'], ['2', 'Полка']] }; }
          return null;
        }
        if (cmd === 'catalog_fetch') throw new Error('нет сети');
        if (cmd === 'save_image') { window.__glowImage = args; return true; }
        if (cmd === 'set_global_hotkeys') { window.__glowHotkeys = args; return []; }
        if (cmd === 'overlay_show') { window.__glowOverlay = args; return true; }
        if (cmd === 'smtc_update') { window.__glowSmtc = args; if (args.title) window.__glowSmtcTrack = args; return null; }
        if (cmd === 'read_lyrics') return byPath.get(args.path)?.has_lyrics ? lrc : null;
        // Видео (1.26): ядро здесь не играет — звук идёт из самого видео.
        if (cmd === 'video_scan') return [{ path: 'D:\\Видео\\Концерт.mkv', name: 'Концерт', folder: 'D:\\Видео', size: 7e8, mtime: 1700000000 }];
        if (cmd === 'video_info') return { duration: 6, fps: 15, width: 160, height: 90,
          audio: [{ id: 2, stream: 1, lang: 'rus', name: '', codec: 'Opus', channels: 1, default: true }, { id: 3, stream: 2, lang: 'eng', name: 'Комментарии', codec: 'AC3', channels: 6, default: false }],
          subs: [{ src: 'mkv:4', lang: 'rus', name: '', codec: 'SRT', default: true, forced: false }],
          chapters: [{ t: 0, title: 'Начало' }, { t: 3, title: 'Финал' }] };
        if (cmd === 'video_subs') { window.__glowSubs = args; return [{ s: 0, e: 5.5, text: 'Привет из субтитров' }]; }
        if (cmd === 'save_cover_bytes') { window.__glowCover = (window.__glowCover || 0) + 1; return 'C:\\covers\\c1.jpg'; }
        if (cmd === 'win_fullscreen') { window.__glowFs = args.on; return null; }
        if (cmd === 'win_pip') { window.__glowPip = args.on; return null; }
        return null;
      },
      convertFileSrc: (p) => {
        const t = byPath.get(p); if (t) return t.real;
        const m = p.match(/c(\d)\.jpg$/); if (m) return `/__media/c${m[1]}.svg`;
        if (/\.(mkv|mp4|webm)$/i.test(p)) return '/__media/clip.webm';
        return /\.(flac|mp3|wav)$/i.test(p) ? '/__media/t0.wav' : p;
      },
    },
    event: {
      listen: async (name, cb) => { (window.__glowListeners[name] ||= []).push(cb); return () => {}; },
      emitTo: async (to, name, p) => { (window.__sent ||= []).push([to, name, p]); },
      emit: async (name, p) => { for (const cb of window.__glowListeners[name] || []) cb({ payload: p }); },
    },
  };
  if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('glow.settings', JSON.stringify({ folders: ['C:\\Music'], scanOnStart: false, splash: !!sessionStorage.getItem('splash'), rareSeen: 'off' })); }
})();
