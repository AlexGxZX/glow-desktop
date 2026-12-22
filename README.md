<div align="center">

# Glow

**Музыкальный плеер для Windows, который светится цветом обложки.**
28 стилей — от Liquid Glass и Material 3 до голографического, свой редактор стилей, эквалайзер, ReplayGain, тексты песен и умные подборки. Без аккаунтов, рекламы и облака: только твоя музыка с диска.

[Скачать для Windows](../../releases/latest) · [Что умеет](docs/GUIDE.md) · [Планы](docs/ROADMAP.md) · [English](#english)

<img src="docs/screenshots/now-aurora.png" width="860" alt="Экран воспроизведения Glow в стиле Aurora">

</div>

## Почему Glow
**Бесплатно. Без рекламы. Без подписок. Без облака.**

Плееры для ПК обычно либо мощные, но выглядят как в 2005-м (foobar2000, AIMP), либо красивые, но умеют только стриминг. Glow — локальный плеер для своей коллекции, где интерфейс подстраивается под каждый альбом: цвета, свечение и фон берутся из обложки.

<table>
<tr>
<td><img src="docs/screenshots/scene-vinyl.png" alt="Сцена «Светящийся винил»"></td>
<td><img src="docs/screenshots/scene-planet.png" alt="Сцена «Светящаяся планета»"></td>
</tr>
<tr>
<td align="center">Сцена «Светящийся винил» (Dark Premium)</td>
<td align="center">Сцена «Светящаяся планета» (Deep Space)</td>
</tr>
<tr>
<td><img src="docs/screenshots/now-holographic.png" alt="Голографический стиль"></td>
<td><img src="docs/screenshots/albums-liquid-glass.png" alt="Liquid Glass"></td>
</tr>
<tr>
<td align="center">Holographic</td>
<td align="center">Liquid Glass</td>
</tr>
<tr>
<td><img src="docs/screenshots/now-md3.png" alt="Material 3"></td>
<td><img src="docs/screenshots/albums-neo-noir.png" alt="Neo-Noir"></td>
</tr>
<tr>
<td align="center">Material 3 / Material You</td>
<td align="center">Neo-Noir</td>
</tr>
</table>

## Возможности

**Вид**
- 28 стилей: Aurora, Neo-Noir, Deep Space, Nordic, Fluent, Paper, Studio, Holographic, Liquid Glass, Material Glass и 8 тем Material 3 с динамическим цветом от обложки.
- Material 3 по-настоящему: волнистый прогресс, кнопка Play меняет форму, 5 вариантов схемы, светлые темы и режим «как в Windows».
- Сцены экрана плеера вместо обложки: светящийся винил, кассета, светодиодная матрица, жидкий свет, светящаяся планета.
- Живые детали у каждого стиля: лучи у Aura, снег у Nordic, угли у Copper, светлячки у Soft Dark, иней у Midnight Blue, затмение у Obsidian.
- Редактор своего стиля: слои, пресеты, история версий, экспорт в `.glowtheme`.
- Экран воспроизведения с частицами и вспышками в такт музыке, синхронные тексты.

**Звук**
- Своё звуковое ядро на Rust: FLAC, MP3, ALAC, AAC/M4A, WAV, AIFF, OGG, APE, WMA, DSD (DSF/DFF); Opus — через движок браузера.
- Переход без пауз с точностью до сэмпла, выбор устройства вывода, пропуск тишины в начале и в конце трека.
- Умный кроссфейд (внутри альбома без него, между альбомами — по затуханию трека), параметрический эквалайзер (точки тянутся на графике) с 11 пресетами и профилями наушников AutoEQ (больше 6000 моделей, без интернета).
- Моно, баланс, кроссфид для наушников, ночной режим (компрессор).
- Волна трека в полосе перемотки; CUE: большой файл альбома делится на треки.
- ReplayGain из тегов, а для файлов без тегов Glow сам измеряет громкость (EBU R128). Измеренное значение применяется со следующего запуска трека, без скачка громкости посреди песни.

**Видео (1.26)**
- Раздел «Видео»: фильмы, клипы и концерты из папок медиатеки (MP4, MKV, MOV, WebM, а с 1.31 через встроенный mpv — AVI, HEVC, WMV, MPEG, TS и другие), обложки из кадра, «Продолжить просмотр».
- Звук видео — через звуковое ядро: эквалайзер, AutoEQ и ночной режим работают и в кино.
- Свечение вокруг кадра из цветов картинки, выбор звуковой дорожки и субтитров с запоминанием языка (встроенные и .srt/.ass/.vtt рядом).
- Повтор A–B, скорость 0,5–3×, покадровый просмотр, перемотка с превью кадра, главами и волной звука.

**Видео (1.27)**
- Скорость 0,5–3× без смены тона через ядро (эквалайзер работает), «Чёткие диалоги», «Только звук», картинка в картинке.
- Субтитры с второй строкой-переводом, открытка из кадра, концерт по главам → альбом, клип к треку (клавиша V).
- Видео из Проводника двойным щелчком, правила Flow для видео, передача места просмотра на телефон.

**Медиатека**
- Альбомы, исполнители, жанры, папки, плейлисты, избранное, оценки, история и статистика.
- Подборки по правилам: «жанр — Lo-fi, год после 2020, оценка от 4».
- Новые файлы в папках появляются сами. Переехавшие треки находятся без потери плейлистов.
- Плейлисты `.m3u` из других плееров, перетаскивание файлов и папок прямо в окно.
- Поиск дубликатов: Glow покажет, какая копия лучше по качеству, и аккуратно уберёт лишние.
- «Итоги года»: минуты музыки, треки, исполнители и альбомы года, серии и любимое время суток.

**Онлайн — по желанию**
- Тексты из LRCLIB, Musixmatch, BiniLyrics, KuGou, NetEase, Яндекс Музыки и Genius, обложки из iTunes и MusicBrainz — найденное сохраняется, дальше работает без сети.
- Скробблинг в Last.fm и ListenBrainz: прослушивания копятся офлайн и уходят, когда появится интернет.
- Статус «Слушает» в Discord с обложкой альбома.
- Режим «Без интернета» — Glow не выходит в сеть совсем.
- Редактор тегов и обложек, которые видят и Проводник, и другие плееры. Обложку можно скопировать и вставить в другой трек, а Ctrl+V вставляет картинку из буфера Windows.

**Синхронизация с телефоном (1.15–1.16, бета)**
- Обе медиатеки, ПК и телефона, в одном списке с пометками «ПК», «Телефон» или «Оба». MP3 и FLAC одной песни — разные файлы.
- Сам выбираешь, что скопировать на телефон или на ПК и что где удалить: группировка, выбор целых групп, очередь передачи, свободное место.
- Только домашняя Wi-Fi сеть, без интернета и облака. Телефон связывается по QR-коду. Ничего не копируется и не удаляется само.
- Скачанное ложится в отдельную папку `Музыка/Glow/Исполнитель/Альбом`, твои папки Glow не трогает. Удаление на ПК — только в корзину.
- «История и плейлисты» (1.16): обмен историей, оценками, избранным и плейлистами для треков, которые есть на обоих. Ничего не удаляется, повторный обмен ничего не дублирует.
- Телефонная часть — Glow для Android 1.8 и новее. Протокол — [docs/SYNC-PROTOCOL.md](docs/SYNC-PROTOCOL.md).

**Подключения (1.35)**
- Телефон как пульт: QR-код, страница в браузере, ставить ничего не нужно. На ней же — вся медиатека ПК без копирования.
- Общая очередь: гости по коду добавляют треки и голосуют.
- Вывод на Chromecast и DLNA.
- Каталог стилей и схем, карточки для сторис, защита слуха.

**Визуал (1.36)**
- Обложка из списка вырастает в экран плеера, стиль перетекает в стиль.
- Стена обложек: бесконечное полотно или 3D-полка, порядок по цвету.
- Погода и сезон: дождь на стекле, снег, листопад — по погоде за окном, по времени года или по желанию.
- Кинотекст (T): строки песни на весь экран, у каждого стиля свой характер.
- Живая обложка: слои, глубина, движение в такт.

**Свет и материал (1.37)**
- Единый свет: обложка освещает интерфейс, кнопки отбрасывают тени.
- Настоящее стекло: преломление, радужный край, блик за мышью.
- Живая краска: цвета обложки текут, как чернила в воде, и отвечают на бас.
- Обложка из частиц при смене трека, свои GIF и видео вместо обложек.

**Караоке и звук (1.38)**
- Голос отдельно от музыки в любой песне: нейросеть работает на твоём ПК, ползунок от 0 до 100%, режим «Только голос».
- Ctrl+K — одна строка для треков, настроек и действий.
- Эксклюзивный режим WASAPI и музыка сразу на двух устройствах.
- Автосубтитры к видео на видеокарте.

**Glow понимает музыку (1.39)**
- Режиссёр знает, где дроп: перед ним свет гаснет, на нём всё взрывается.
- Почерк: у каждого трека свой рукописный узор на полосе перемотки и в списках.
- Буквы названия двигаются под музыку, строки текста меняются по настроению.
- Диджей сводит треки по долям и фразам.

**Язык** — русский и английский интерфейс.

**Windows**
- Трей, кнопки на миниатюре в панели задач, медиаклавиши и системная панель с обложкой.
- Глобальные горячие клавиши, мини-плеер поверх окон. С 1.32 у мини-плеера 8 скинов-устройств (автомагнитола, стрелочные VU, кассетная дека, ресивер, проигрыватель винила, матричный 90-х, приборная панель, Night Drive) — ПКМ по мини-плееру.
- Автообновление: новые версии ставятся в один клик.
- Настройки по вкладкам и поиск по ним.

Полный список — в [руководстве](docs/GUIDE.md).

## Скоро

- Вывод на два устройства сразу (наушники и колонки).

Подробнее — в [планах](docs/ROADMAP.md).

## Установка

Скачай `Glow_x.y.z_x64-setup.exe` со страницы [Releases](../../releases/latest) и запусти. Нужна Windows 10 или 11.

> Установщик пока не подписан сертификатом, поэтому Windows SmartScreen может предупредить. Нажми «Подробнее» → «Выполнить в любом случае».

Настройки, плейлисты и стили лежат в `%APPDATA%\Glow` и не стираются при обновлении.

## Сборка из исходников

Нужны [Rust](https://rustup.rs), [Node.js](https://nodejs.org) LTS и [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) с компонентом «Разработка классических приложений на C++».

```bash
npm install
npm run dev      # запуск с перезагрузкой интерфейса
npm run build    # установщик в src-tauri/target/release/bundle/nsis/
```

### Тесты

```bash
npm test                       # юнит-тесты: тексты, палитры, стили, версии
npx playwright install chromium   # один раз
npm run test:e2e               # интерфейс в настоящем браузере, скриншоты в tests/e2e/shots
```

Тесты запускаются на GitHub при каждом push. Как выпустить новую версию — в [docs/RELEASING.md](docs/RELEASING.md).

### Устройство

```
src/                интерфейс: HTML, CSS, JavaScript без сборщика
  js/main.js        запуск и связывание модулей
  js/state.js       настройки, медиатека, хранилище
  js/views.js       разделы: треки, альбомы, исполнители…
  js/player.js      воспроизведение, очередь, экран плеера
  js/core.js        связь со звуковым ядром на Rust (src-tauri/src/audio)
  js/audio.js       запасной движок: Web Audio, эквалайзер, ReplayGain, кроссфейд
  js/theme.js       стили и палитры Material 3
  js/editor.js      редактор своего стиля
  js/sync.js        экран синхронизации с телефоном
  js/video.js       раздел «Видео» и экран просмотра (картинка — WebView2, звук — ядро)
  …                 sidebar, settings, dialogs, handlers, features, smart, updates
src-tauri/          Rust (Tauri 2)
  src/lib.rs        сканер, теги (lofty), протокол stream://, хранилище, обновления
  src/desktop.rs    трей, горячие клавиши, панель задач, слежение за папками
  src/sync.rs       синхронизация с телефоном: сервер в Wi-Fi сети, очередь передачи, QR
  src/video.rs      видео: поиск файлов, дорожки, главы и субтитры MKV/MP4
  src/mpv.rs        libmpv: картинка редких форматов в окне под интерфейсом (1.31)
tests/              юнит- и сквозные тесты, sync/fake-phone.js — «телефон-имитатор»
```

Glow — часть экосистемы: есть версия для Android (Kotlin, Jetpack Compose, Media3), плейлисты и оценки переносятся между ними через файл `.glowsync`.

---

## English

**Glow is a local music player for Windows that glows with the colors of the album art.** 28 themes (Liquid Glass, Material 3 with dynamic color, Holographic, Neo-Noir…), a custom theme editor, gapless playback and crossfade, a 10-band EQ, ReplayGain with built-in loudness analysis, synced lyrics, rule-based smart playlists, automatic library updates, tray and taskbar controls, global hotkeys and one-click updates. No accounts, no ads, no cloud — just your own music.

Since 1.27 video speed keeps the EQ (pitch-preserving stretch in the core), plus clear dialogue, audio-only mode, picture-in-picture, translated second subtitle line, frame postcards, concerts saved as albums by chapters and music videos for tracks. Since 1.26 Glow is also a video player: a Videos section, sound through the audio core (EQ and AutoEQ work in movies), a glow around the picture, audio track and subtitle choice, A–B repeat, 0.5–3× speed, frame stepping and a seek bar with frame previews, chapters and a waveform.

Player-screen scenes replace the cover with a glowing vinyl record, a cassette, an LED matrix, liquid light or a glowing planet. The interface is available in English and Russian (Settings → Look → Language). Online extras: synced lyrics from LRCLIB, cover search, Last.fm and ListenBrainz scrobbling, Discord status.

Built with Tauri 2 and Rust; the UI is plain HTML/CSS/JS. New in 1.15 (beta): a Sync screen that shows the PC and phone libraries side by side (marked PC / phone / both) and lets you copy or delete tracks on either device over home Wi-Fi, paired with a QR code; downloads go to Music/Glow. The Android side arrives in Glow for Android 2.0. Coming in 2.0: shared history, ratings and playlists, and a Rust audio engine. See the [roadmap](docs/ROADMAP.md).

New in 1.39: Glow listens to every track in advance (beats, sections, drops). The player goes dark before a drop and bursts on it, each song gets its own handwritten pattern, title letters move with the music, lyrics change with their mood, and DJ mode mixes tracks by beats and phrases.

New in 1.38: karaoke (a neural network running on your PC separates the vocals of any song: remove them, turn them down or keep only them), Ctrl+K quick search for tracks, settings and actions, WASAPI exclusive mode, two output devices at once, and auto subtitles computed on the graphics card. Vocal separation: Kim Mel-Band RoFormer by Kimberley Jensen (MIT), run with ONNX Runtime and DirectML by Microsoft.

New in 1.37: the cover lights up the whole interface, real refracting glass with rainbow edges, living ink that flows in cover colors and reacts to bass, covers that fall apart into particles on track change, and animated covers from your own GIFs and videos.

New in 1.36: covers grow into the player screen and styles flow into each other, a cover wall (endless canvas or 3D shelf), weather and seasons (rain on glass, snow, falling leaves), kinetic full-screen lyrics with a different character for every style, and live covers with depth.

New in 1.35: the phone as a remote and a wireless player for the PC library (just a browser page, paired by QR), a shared guest queue with votes, Chromecast and DLNA output, a catalog of styles, story cards, weekly hearing protection and lyrics from Genius.

New in 1.23: a parametric equalizer (drag band points on the frequency-response graph) and built-in AutoEQ headphone profiles for 6000+ models, offline (AutoEQ data © Jaakko Pasanen, MIT).

Download the installer from [Releases](../../releases/latest). To build from source: `npm install && npm run build`.
