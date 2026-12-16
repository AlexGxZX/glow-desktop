#!/usr/bin/env bash
# Сборка маленького ffmpeg.exe для Glow (1.30): только чтение звука из видео и музыки.
# Лицензия LGPL 2.1+ (без --enable-gpl и --enable-nonfree). Исходники: github.com/FFmpeg/FFmpeg.
# Запуск: build-ffmpeg.sh <папка исходников FFmpeg> <папка результата> [win|native]
set -euo pipefail
SRC=$(cd "$1" && pwd)
OUT=$(mkdir -p "$2" && cd "$2" && pwd)
MODE=${3:-win}
BUILD=$(mktemp -d)
cd "$BUILD"
CROSS=()
if [ "$MODE" = win ]; then
  CROSS=(--target-os=mingw32 --arch=x86_64 --cross-prefix=x86_64-w64-mingw32- --extra-ldflags=-static)
fi
FLAGS=(--pkg-config=false \
  --disable-everything --disable-autodetect --disable-network --disable-doc \
  --disable-debug --disable-ffplay --disable-ffprobe --disable-swscale --disable-avdevice \
  --enable-protocol=file,pipe \
  --enable-demuxer=matroska,mov,mpegts,avi,asf,flv,ogg,wav,w64,ac3,eac3,dts,dtshd,truehd,mlp,aac,mp3,flac \
  --enable-parser=ac3,dca,mlp,opus,aac,aac_latm,mpegaudio,vorbis,flac \
  --enable-decoder=ac3,eac3,dca,truehd,mlp,opus,aac,aac_latm,mp1,mp2,mp3,vorbis,flac,alac,wmav1,wmav2,wmapro,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s32le,pcm_f32le,pcm_u8,pcm_bluray,pcm_dvd \
  --enable-muxer=wav --enable-encoder=pcm_f32le \
  --enable-filter=aresample,aformat,anull,atrim,abuffer,abuffersink)
"$SRC/configure" "${CROSS[@]}" "${FLAGS[@]}"
BIN=ffmpeg; [ "$MODE" = win ] && BIN=ffmpeg.exe
make -j"$(nproc)" "$BIN"
if [ "$MODE" = win ]; then
  cp ffmpeg.exe "$OUT/ffmpeg.exe"
  x86_64-w64-mingw32-strip "$OUT/ffmpeg.exe"
else
  cp ffmpeg "$OUT/ffmpeg"
  strip "$OUT/ffmpeg"
fi
# Текст лицензии рядом с программой (требование LGPL).
cp "$SRC/COPYING.LGPLv2.1" "$OUT/LICENSE-ffmpeg.txt"
# Откуда взята сборка и с какими флагами (LGPL: исходники должны быть доступны).
{
  echo "FFmpeg $(cd "$SRC" && (git describe --tags 2>/dev/null || cat VERSION 2>/dev/null || echo unknown))"
  echo "Source: https://github.com/FFmpeg/FFmpeg (LGPL 2.1+), build script: scripts/build-ffmpeg.sh in github.com/AlexGxZX/glow-desktop"
  echo "configure ${CROSS[*]} ${FLAGS[*]}"
} > "$OUT/SOURCE-ffmpeg.txt"
rm -rf "$BUILD"
