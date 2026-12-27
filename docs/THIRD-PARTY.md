# Лицензия Glow и чужие компоненты

Copyright (C) 2026 AlexGxZX

Glow распространяется на условиях GNU General Public License версии 3. Полный текст — в файле [LICENSE](../LICENSE). Программа поставляется без каких-либо гарантий.

## Дополнительное разрешение (GPL-3.0, раздел 7)

As an additional permission under section 7 of the GNU GPL version 3, the copyright holder of Glow gives you permission to link or combine Glow with Microsoft DirectML, the Microsoft Visual C++ runtime and Microsoft Edge WebView2, and to convey the resulting work. The GPL applies to all parts of the resulting work other than those components, which stay under their own licenses.

По-русски: Glow можно собирать и распространять вместе с DirectML, библиотеками Visual C++ и WebView2 от Microsoft, хотя их код закрыт.

## Что входит в установщик или скачивается программой

| Компонент | Для чего | Лицензия |
|---|---|---|
| [Tauri](https://github.com/tauri-apps/tauri) | окно программы | MIT или Apache-2.0 |
| [FFmpeg](https://github.com/FFmpeg/FFmpeg), сборка [scripts/build-ffmpeg.sh](../scripts/build-ffmpeg.sh) | звук AC-3, DTS, TrueHD, Opus | LGPL-2.1+ |
| [libmpv](https://github.com/mpv-player/mpv), сборка [mpv-winbuild](https://github.com/zhongfly/mpv-winbuild) (lgpl) | видео AVI, HEVC и других форматов | LGPL-2.1+, FFmpeg внутри — LGPL-3.0 |
| [Symphonia](https://github.com/pdeljanov/Symphonia) | декодеры звука | MPL-2.0 |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | автосубтитры | MIT |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | запуск модели караоке | MIT |
| [DirectML](https://www.nuget.org/packages/Microsoft.AI.DirectML) | караоке на видеокарте | закрытая лицензия Microsoft, распространение с программами разрешено |
| [Mel-Band RoFormer](https://huggingface.co/KimberleyJSN/melbandroformer), Kimberley Jensen | отделение голоса | MIT |
| [UVR-MDX-Net Inst HQ 5](https://github.com/Anjok07/ultimatevocalremovergui), Anjok07 и aufr33, Ultimate Vocal Remover; архитектура [MDX-Net](https://github.com/kuielab/mdx-net), KUIELab и Woosung Choi | быстрое отделение голоса, веса скачиваются по нажатию с [страницы моделей UVR](https://github.com/TRvlvr/model_repo/releases/tag/all_public_uvr_models) | код MIT; авторы UVR разрешают другим программам брать их модели на условиях MIT с указанием авторства, отдельного файла лицензии у этой модели нет |
| [HTDemucs](https://github.com/adefossez/demucs), Alexandre Défossez, Meta | пульт по инструментам, веса скачиваются по нажатию с [страницы автора](https://huggingface.co/adefossez/HTDemucs) | код MIT; для весов отдельная лицензия автором не указана |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) 1.3.1 и Signalsmith Linear, Signalsmith Audio | скорость и тон песен, код в `src-tauri/native/stretch` | MIT |
| [LAME](https://lame.sourceforge.io) через [mp3lame-encoder](https://github.com/DoumanAsh/mp3lame-encoder) | кодер MP3 для слепого теста | LGPL-2.0; исходный код в пакете mp3lame-sys |
| [LAION CLAP](https://github.com/LAION-AI/CLAP) | «Слух»: настроение по звуку, скачивается по нажатию | код CC0 1.0, модель Apache-2.0 |
| [rubert-tiny2](https://huggingface.co/Djacon/rubert-tiny2-russian-emotion-detection), Djacon | «Слух»: смысл слов, скачивается по нажатию | MIT |
| [TeraTTSv2](https://huggingface.co/TeraSpace/TeraTTSv2), TeraSpace, на основе [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), Supertone | голос Радио Glow, скачивается по нажатию. Text-to-speech powered by TeraTTSv2 by TeraSpace. Голос «Она, спокойная» (ru_f2 этой модели) лежит в `src-tauri/voice` и едет вместе с Glow на тех же условиях | модель [OpenRAIL-M](https://huggingface.co/TeraSpace/TeraTTSv2) с ограничениями на применение: нельзя обманывать, выдавать себя за другого человека и вредить людям |
| [RUAccent](https://github.com/Den4ikAI/ruaccent), Денис Петров | словарь ударений ведущего, скачивается вместе с голосом | MIT |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), Supertone | прежний голос Радио Glow (до 2.4), работает, пока не скачан новый | код MIT, модель [OpenRAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE) с ограничениями на применение: нельзя обманывать, выдавать себя за других людей, вредить |
| [rusty-chromaprint](https://github.com/darksv/rusty-chromaprint), порт [Chromaprint](https://github.com/acoustid/chromaprint) на Rust | отпечаток звука | MIT |
| [AcoustID](https://acoustid.org) | имя песни по отпечатку, только по нажатию | бесплатно для некоммерческих программ |
| [three.js](https://github.com/mrdoob/three.js), с правками для Glow | 3D-дом | MIT |
| [meshoptimizer](https://github.com/zeux/meshoptimizer), Arseny Kapoulkine | упрощение дальних предметов в 3D-доме | MIT |
| Звуки кота, машины и быта с [Freesound](https://freesound.org) | 3D-дом | CC0 1.0, авторы — в [rec.js](../src/3d/js/rec.js) |
| [AutoEq](https://github.com/jaakkopasanen/AutoEq), Jaakko Pasanen | профили наушников | MIT, [текст](../src/data/AUTOEQ-LICENSE.txt) |
| [three.js](https://github.com/mrdoob/three.js) и [meshoptimizer](https://github.com/zeux/meshoptimizer), внутри `src/3d` | 3D-дом | MIT |
| Шрифты интерфейса | стили | SIL OFL 1.1, [текст](../src/fonts/OFL.txt) |

Остальные библиотеки Rust перечислены в `src-tauri/Cargo.lock`, у каждой своя свободная лицензия.
