<div align="center">

# Glow

**Музыкальный плеер для Windows, который светится цветом обложки.**

Играет твою музыку с диска. Без аккаунтов, рекламы и подписок.

### [Скачать для Windows](https://github.com/AlexGxZX/glow-desktop/releases/latest)

[Что нового](docs/CHANGELOG.md) · [Руководство](docs/GUIDE.md) · [Планы](docs/ROADMAP.md) · [Glow для Android](https://github.com/AlexGxZX/GlowPlayer-android) · [English](#english)

<img src="docs/screenshots/player.webp" width="860" alt="Экран плеера Glow: обложка, живая краска в её цветах и текст песни">

</div>

## Главное

- **Интерфейс из обложки.** Цвета, свет и фон меняются с каждым альбомом. 34 стиля и редактор своего.
- **Понимает музыку.** Glow заранее слушает трек: перед дропом свет гаснет, на дропе всё взрывается.
- **Караоке из любой песни.** Нейросеть на твоём ПК отделяет голос от музыки.
- **Серьёзный звук.** Своё ядро на Rust, переход без пауз, эквалайзер и профили для 6000+ наушников.
- **Работает без интернета.** Онлайн-функции можно выключить одной кнопкой.

## Как выглядит

<table>
<tr>
<td width="50%"><img src="docs/screenshots/albums.webp" alt="Альбомы в стиле Liquid Glass"></td>
<td width="50%"><img src="docs/screenshots/wall.webp" alt="Стена обложек в виде 3D-полки"></td>
</tr>
<tr>
<td align="center">Альбомы, стиль Liquid Glass</td>
<td align="center">Стена обложек</td>
</tr>
<tr>
<td><img src="docs/screenshots/lyrics.webp" alt="Кинотекст: строка песни на весь экран"></td>
<td><img src="docs/screenshots/karaoke.webp" alt="Панель караоке на экране плеера"></td>
</tr>
<tr>
<td align="center">Кинотекст: строки песни на весь экран</td>
<td align="center">Караоке: голос отдельно от музыки</td>
</tr>
<tr>
<td><img src="docs/screenshots/vinyl.webp" alt="Сцена с пластинкой, стиль Dark Premium"></td>
<td><img src="docs/screenshots/paper.webp" alt="Экран плеера в светлом стиле Warm Paper"></td>
</tr>
<tr>
<td align="center">Сцена «Винил», стиль Dark Premium</td>
<td align="center">Стиль Warm Paper</td>
</tr>
<tr>
<td><img src="docs/screenshots/album.webp" alt="Страница альбома в стиле Fluent"></td>
<td><img src="docs/screenshots/equalizer.webp" alt="Параметрический эквалайзер"></td>
</tr>
<tr>
<td align="center">Страница альбома, стиль Fluent</td>
<td align="center">Параметрический эквалайзер</td>
</tr>
</table>

<div align="center">
<img src="docs/screenshots/mini-players.webp" width="860" alt="Скины мини-плеера: магнитолы, стрелочные индикаторы, ресивер, проигрыватель винила">

Скины мини-плеера
</div>

<sub>Обложки, исполнители и альбомы на снимках придуманы для примера.</sub>

## Возможности

**Вид**
- 41 стиль: Liquid Glass, Holographic, Aurora, Neo-Noir, Fluent, Material You, Sunset, VHS, кинцуги и другие. Свой стиль можно собрать в редакторе и сохранить в файл.
- 3D-дом: комната, где на полке стоят твои альбомы, а пластинку можно взять и поставить на диск. Есть версия Lite для слабых видеокарт.
- Живая краска, преломляющее стекло и свет от обложки.
- Сцены вместо обложки: винил, кассета, светодиоды, планета, спектр, город.
- Свои GIF и видео вместо обложек, погода и времена года на фоне.

**Звук**
- FLAC, ALAC, MP3, AAC, WAV, AIFF, OGG, Opus, APE, WMA, DSD, CUE.
- Умный кроссфейд, режим диджея со сведением по долям, выравнивание громкости.
- Параметрический эквалайзер, AutoEQ, ночной режим.
- Эксклюзивный режим WASAPI, вывод на два устройства сразу, Chromecast и DLNA.

**Медиатека**
- Альбомы, исполнители, жанры, папки, плейлисты, оценки, история и «Итоги года».
- Умные подборки по правилам, поиск дубликатов, редактор тегов и обложек.
- Быстрый поиск Ctrl+K: треки, настройки и действия в одной строке.

**Тексты песен**
- Синхронные тексты из файлов и интернета, перевод, подсветка по словам.

**Видео**
- MP4, MKV, WebM, AVI, HEVC и другие форматы. Эквалайзер работает и в кино.
- Свечение вокруг кадра, две строки субтитров, автосубтитры на твоём ПК.

**Телефон**
- Синхронизация с [Glow для Android](https://github.com/AlexGxZX/GlowPlayer-android) по домашней Wi-Fi сети: музыка, плейлисты, оценки.
- Пульт в браузере телефона по QR-коду и общая очередь для гостей.

**Windows**
- Мини-плеер с 8 скинами, трей, медиаклавиши, горячие клавиши, геймпад и окно поверх игр.
- Обновления ставятся в один клик.

**Онлайн, по желанию**
- Яндекс Музыка, скробблинг в Last.fm и ListenBrainz, статус в Discord, поиск обложек.

Подробно обо всём — в [руководстве](docs/GUIDE.md).

## Установка

1. Скачай `Glow_…_x64-setup.exe` со [страницы выпусков](https://github.com/AlexGxZX/glow-desktop/releases/latest).
2. Запусти. Нужна Windows 10 или 11.

Установщик пока без цифровой подписи, поэтому Windows может показать предупреждение. Нажми «Подробнее» → «Выполнить в любом случае».

## Лицензия

Glow — свободная программа под лицензией [GNU GPL 3.0](LICENSE). Код можно изучать, менять и распространять, но изменённые версии тоже должны оставаться открытыми.

Чужие компоненты и их лицензии перечислены в [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md).

---

## English

**Glow is a music player for Windows that glows with the colors of the album art.** It plays the music on your disk, with no accounts, ads or subscriptions.

- **The cover drives the interface.** Colors, light and background change with every album. 28 styles plus a style editor.
- **It understands music.** Glow analyses tracks in advance: the lights go down before a drop and burst on it.
- **Karaoke from any song.** A neural network on your PC separates the vocals.
- **Serious sound.** A Rust audio core, gapless playback, parametric EQ, AutoEQ profiles for 6000+ headphones, WASAPI exclusive mode.
- **Works offline.** Online features can be switched off with one toggle.

It also has synced full-screen lyrics, a video player, 8 mini-player skins, Chromecast and DLNA output, and Wi-Fi sync with [Glow for Android](https://github.com/AlexGxZX/GlowPlayer-android). The interface is available in English and Russian.

**[Download for Windows 10 and 11](https://github.com/AlexGxZX/glow-desktop/releases/latest)**. The installer is not code-signed yet, so SmartScreen may warn you: click "More info", then "Run anyway".

Licensed under the [GNU GPL 3.0](LICENSE).
