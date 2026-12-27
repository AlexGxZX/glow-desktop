<div align="center">

# Glow

**Музыкальный плеер для Windows, который светится цветом обложки.**

Играет твою музыку с диска. Без аккаунтов, рекламы и подписок.

### [Скачать для Windows](https://github.com/AlexGxZX/glow-desktop/releases/latest)

[Что нового](docs/CHANGELOG.md) · [Руководство](docs/GUIDE.md) · [Планы](docs/ROADMAP.md) · [Glow для Android](https://github.com/AlexGxZX/GlowPlayer-android) · [English](#english)

<img src="docs/screenshots/player.webp" width="860" alt="Экран плеера Glow: обложка, живая краска в её цветах и текст песни">

</div>

## Главное

- **Интерфейс из обложки.** Цвета, свет и фон меняются с каждым альбомом. 41 стиль и редактор своего.
- **3D-дом.** Комната, где на полке стоят твои альбомы: возьми пластинку и поставь её на диск.
- **Понимает музыку.** Glow заранее слушает трек: перед дропом свет гаснет, на дропе всё взрывается.
- **Караоке из любой песни.** Нейросеть на твоём ПК отделяет голос от музыки.
- **Серьёзный звук.** Своё ядро на Rust, переход без пауз, эквалайзер и профили для 6000+ наушников.
- **Работает без интернета.** Онлайн-функции можно выключить одной кнопкой.

## 3D-дом

Настоящая комната, где играет твоя музыка. По дому можно ходить: гладить кота, включать магнитофон, выйти за дверь к машине, на концерт или в мир, выросший из обложки. В игровом автомате ждут «Ночные истории»: четыре пиксельных хоррора на 24 главы. К Новому году дом украшается сам. Для слабых видеокарт есть версия Lite.

<img src="docs/screenshots/3d-room.webp" width="860" alt="Комната 3D-дома: колонки, проигрыватель, ламповый усилитель, полка с пластинками и кот на ковре">

<table>
<tr>
<td width="50%"><img src="docs/screenshots/3d-deck.webp" alt="Проигрыватель крупным планом, подсветка в цвет обложки"></td>
<td width="50%"><img src="docs/screenshots/3d-car.webp" alt="Салон машины ночью, на экране играет альбом"></td>
</tr>
<tr>
<td align="center">Проигрыватель</td>
<td align="center">Машина</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/3d-show.webp" alt="Концерт: толпа, лучи и сцена в цветах обложки"></td>
<td width="50%"><img src="docs/screenshots/3d-world.webp" alt="Озеро, планета с кольцами и обложка альбома на берегу"></td>
</tr>
<tr>
<td align="center">Концерт</td>
<td align="center">Мир альбома</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/3d-newyear.webp" alt="Новогодняя комната: ёлка с огнями, венок и гирлянды"></td>
<td width="50%"><img src="docs/screenshots/3d-arcade.webp" alt="Игровой автомат, на экране пиксельный маяк светит в море"></td>
</tr>
<tr>
<td align="center">Новый год</td>
<td align="center">Автомат с «Ночными историями»</td>
</tr>
</table>

## Стили, в которых живёт песня

<table>
<tr>
<td width="50%"><img src="docs/screenshots/style-vhs.webp" alt="Песня на экране старого телевизора, рядом кассеты"></td>
<td width="50%"><img src="docs/screenshots/style-notebook.webp" alt="Песня нарисована ручкой в школьной тетради"></td>
</tr>
<tr>
<td align="center">VHS</td>
<td align="center">Школьная тетрадь</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/style-kintsugi.webp" alt="Обложка на тарелке, склеенной золотом"></td>
<td width="50%"><img src="docs/screenshots/style-graffiti.webp" alt="Песня нарисована баллончиком на кирпичной стене"></td>
</tr>
<tr>
<td align="center">Кинцуги</td>
<td align="center">Граффити</td>
</tr>
</table>

<table>
<tr>
<td width="33%"><img src="docs/screenshots/style-haze.webp" alt="Горные хребты в утреннем тумане"></td>
<td width="33%"><img src="docs/screenshots/style-halo.webp" alt="Чёрный экран и тонкие линии света вокруг обложки"></td>
<td width="33%"><img src="docs/screenshots/style-sunset.webp" alt="Закат над морем, полоса трека стала горизонтом"></td>
</tr>
<tr>
<td align="center">Morning Haze: солнце встаёт вместе с песней</td>
<td align="center">Halo: линии света слушают музыку</td>
<td align="center">Sunset: закат длиной в песню</td>
</tr>
</table>

## Плеер и медиатека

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
<td width="50%"><img src="docs/screenshots/lyrics.webp" alt="Кинотекст: строка песни на весь экран"></td>
<td width="50%"><img src="docs/screenshots/karaoke.webp" alt="Панель караоке на экране плеера"></td>
</tr>
<tr>
<td align="center">Кинотекст: строки песни на весь экран</td>
<td align="center">Караоке: голос отдельно от музыки</td>
</tr>
</table>

<div align="center">
<img src="docs/screenshots/mini-players.webp" width="860" alt="Восемь скинов мини-плеера: магнитолы, стрелочные индикаторы, ресивер, кассетная дека, проигрыватель винила">

8 скинов мини-плеера
</div>

<sub>Обложки, исполнители и альбомы на снимках придуманы для примера.</sub>

## Возможности

**Вид**
- 45 стилей: Liquid Glass, Holographic, Aurora, Morning Haze, Material You, стили эпох от газеты 1936 года до Frutiger Aero и другие.
- Свой стиль — в редакторе или из любой картинки. Ещё Glow умеет менять стиль под жанр альбома.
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
- Режим винила: альбом играет целиком, без пропусков, а между сторонами пластинку надо перевернуть.
- Капсула времени: спрячь песню на год, и она вернётся сюрпризом.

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

**За пределами окна**

- Подсветка в такт (OpenRGB, WLED, Philips Hue), живые обои, заставка и виджет для OBS.
- Обмен стилями и сценами одним кодом: чужой вид можно примерить и вернуть как было.
- Радио Glow: ведущий между песнями, без интернета. Text-to-speech powered by [TeraTTSv2 by TeraSpace](https://huggingface.co/TeraSpace/TeraTTSv2).

Подробно обо всём — в [руководстве](docs/GUIDE.md), а в самом Glow — в разделе «Что умеет Glow».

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

- **The cover drives the interface.** Colors, light and background change with every album. 41 styles plus a style editor.
- **A 3D home for your music.** Your albums stand on a shelf: take a record and put it on the turntable. There is also a car, a concert and a world grown from the cover, plus an arcade cabinet with four pixel horror stories. The home decorates itself for New Year. A Lite version suits weaker graphics cards.
- **It understands music.** Glow analyses tracks in advance: the lights go down before a drop and burst on it.
- **Karaoke from any song.** A neural network on your PC separates the vocals.
- **Serious sound.** A Rust audio core, gapless playback, parametric EQ, AutoEQ profiles for 6000+ headphones, WASAPI exclusive mode.
- **Beyond its window.** Lights in time with music (OpenRGB, WLED, Philips Hue), live wallpaper, a screensaver and an OBS widget. Styles are shared as a single code.
- **Works offline.** Online features can be switched off with one toggle.

It also has a vinyl mode, a time capsule for songs, synced full-screen lyrics, a video player, 8 mini-player skins, Chromecast and DLNA output, and Wi-Fi sync with [Glow for Android](https://github.com/AlexGxZX/GlowPlayer-android). The interface is available in English and Russian; the 3D home is in Russian for now.

**[Download for Windows 10 and 11](https://github.com/AlexGxZX/glow-desktop/releases/latest)**. The installer is not code-signed yet, so SmartScreen may warn you: click "More info", then "Run anyway".

Licensed under the [GNU GPL 3.0](LICENSE).
