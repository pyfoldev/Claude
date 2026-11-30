#!/usr/bin/env bash
# Скачивает движок llama.cpp (нужной версии) в папку llama/ — в лёгком архиве его нет. Запуск: ./fetch-llama.sh
set -euo pipefail
cd "$(dirname "$0")"
[ -f llama/CMakeLists.txt ] && { echo "llama/ уже на месте"; exit 0; }
T=$(mktemp -d); git clone -q https://github.com/ggml-org/llama.cpp "$T/l" && git -C "$T/l" checkout -q c212d25
mkdir -p llama && cp -r "$T/l/CMakeLists.txt" "$T/l/cmake" "$T/l/include" "$T/l/src" "$T/l/ggml" "$T/l/LICENSE" llama/
for d in cuda metal vulkan sycl hip musa opencl cann kompute webgpu hexagon zdnn rpc blas openvino virtgpu zendnn; do rm -rf "llama/ggml/src/ggml-$d"; done
mkdir -p llama/vendor && echo "# vendor не нужен" > llama/vendor/CMakeLists.txt
rm -rf "$T"; echo "готово"
