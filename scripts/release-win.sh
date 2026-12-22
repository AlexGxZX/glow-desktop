#!/usr/bin/env bash
# Готовит на сборочной машине GitHub (Windows) всё, что кладётся в установщик рядом с Glow,
# и то, что нужно для сборки субтитров на видеокарте. Запускается из release.yml одной строкой:
# новую библиотеку добавляй сюда, тогда release.yml менять не нужно.
# Все файлы скачиваются с официальных страниц и сверяются по sha256.
set -euo pipefail

get() { # адрес, файл, sha256
  curl -fsSL --retry 3 -o "$2" "$1"
  echo "$3  $2" | sha256sum -c -
}
# Распаковка — только 7-Zip: unzip из образа Windows на GitHub убрали в декабре 2026.
# Он молчит, если файла в архиве нет, поэтому наличие проверяется отдельно.
pick() { # архив, путь внутри, куда
  7z e -y -o"$3" "$1" "$2" > /dev/null
  test -s "$3/${2##*/}" || { echo "::error::В $1 нет $2"; exit 1; }
}
mkdir -p src-tauri/onnx src-tauri/vulkan prep
cd prep

# --- Караоке (1.38): ONNX Runtime с DirectML. Версия связана с ort в Cargo.toml (api-24) ---
nuget=https://api.nuget.org/v3-flatcontainer
get $nuget/microsoft.ml.onnxruntime.directml/1.24.4/microsoft.ml.onnxruntime.directml.1.24.4.nupkg ort.zip 57e9f11b73437bef7a309496135d4c1f96b1a8e9ddba60013fa27bfc1d788681
get $nuget/microsoft.ai.directml/1.15.4/microsoft.ai.directml.1.15.4.nupkg dml.zip 4e7cb7ddce8cf837a7a75dc029209b520ca0101470fcdf275c1f49736a3615b9
pick ort.zip runtimes/win-x64/native/onnxruntime.dll ../src-tauri/onnx
pick dml.zip bin/x64-win/DirectML.dll ../src-tauri/onnx
# Библиотеки Visual C++, без которых onnxruntime.dll не загрузится: на чистой Windows их нет.
shopt -s nullglob
crt=("/c/Program Files"*/"Microsoft Visual Studio"/*/*/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT)
if [ ${#crt[@]} -gt 0 ]; then
  cp "${crt[-1]}"/{msvcp140,msvcp140_1,vcruntime140,vcruntime140_1}.dll ../src-tauri/onnx/
else
  echo '::warning::Библиотеки Visual C++ не найдены: караоке не заработает на ПК, где их нет'
fi

# --- Автосубтитры на видеокарте (1.38): Vulkan из conda-forge ---
# Заголовки, загрузчик и glslc (собирает шейдеры whisper.cpp) складываются в одну папку, как Vulkan SDK.
# vulkan-1.dll едет вместе с Glow: без неё он не запустится на ПК без драйвера видеокарты.
conda=https://conda.anaconda.org/conda-forge/win-64
pkg() { # имя пакета, sha256
  get "$conda/$1.conda" "$1.zip" "$2"
  7z x -y -o"$1" "$1.zip" > /dev/null
  7z x -y -o"$1" "$1/pkg-$1.tar.zst" > /dev/null
  tar -xf "$1/pkg-$1.tar" -C vk
}
mkdir -p vk
pkg libvulkan-headers-1.4.370.0-h18f690b_0 4ebc6adfe2b00c611128b06569e4414e1ef97da3e9eb79d80d02916029b787ce
pkg libvulkan-loader-1.4.370.0-h18f690b_0 503da8e6434bdc0a421fef40a343cf776ad53713089a4d3c9f95a875730ce9bf
# Компилятор шейдеров — 2025 года, ровесник whisper.cpp 1.8.3: версии новее бракуют его шейдеры
# («RoundingModeRTE … multiple times»). Обновлять только вместе с whisper-rs.
pkg shaderc-2025.5-haa9a63f_0 ed369ab2775ed7ff0476cedf8926a326d8d93068ee9c3e5f0e8836393390d5b0
pkg glslang-16.0.0-h5b34520_0 ed064df5a5a0b9ef5d02422237cd53bfab8c6327c5e97f0f780e7bc783a7c982
pkg spirv-tools-2025.4-h49e36cd_0 952a88cb050d8b21c020c03181af4ae8d89dd586631438cefbe66be6c15d6b92
sdk="$PWD/vk/Library"
cp "$sdk/bin/vulkan-1.dll" ../src-tauri/vulkan/
"$sdk/bin/glslc.exe" --version

{
  echo "VULKAN_SDK=$(cygpath -w "$sdk")"
  # Пути шейдеров длиннее 260 знаков ломают сборку в D:\a\…\target — собираем в короткой папке.
  echo 'CARGO_TARGET_DIR=C:\t'
} >> "$GITHUB_ENV"

cd ..
ls -l src-tauri/onnx src-tauri/vulkan
