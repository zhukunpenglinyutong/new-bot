#!/bin/sh
# Optional CPU-only offline iPhone build. Run from mobile/.
set -eu
mkdir -p build/qwen-sources
base="$PWD/build"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$base/qwen-sources"
fetch() {
  if [ ! -f "$1" ]; then
    curl --fail --location --retry 2 --proto '=https' --output "$work/$1" "$2"
    mv "$work/$1" "$1"
  fi
  printf '%s  %s\n' "$3" "$1" | shasum -a 256 -c - || {
    echo "Remove build/qwen-sources/$1 and retry. Do not use unverified inputs." >&2
    exit 1
  }
}
repo=https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67
fetch llama.tar.gz https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/v1.2.0 \
  37b7738ab4410424bc0534720c39b9cfd0157f2ee99f971b2428f512c386f895
fetch license-qwen "$repo/LICENSE" 832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e
fetch qwen.gguf "$repo/qwen2.5-0.5b-instruct-q4_k_m.gguf?download=true" \
  74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db
cd "$work"
mkdir -p llama pack/include pack/resources
tar xzf "$base/qwen-sources/llama.tar.gz" --strip-components=1 -C llama
cmake -S llama -B native -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT=iphoneos \
  -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_DEPLOYMENT_TARGET=16.4 \
  -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DLLAMA_BUILD_COMMON=OFF \
  -DLLAMA_BUILD_APP=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_TOOLS=OFF \
  -DLLAMA_BUILD_EXAMPLES=OFF -DGGML_OPENMP=OFF -DGGML_NATIVE=OFF \
  -DGGML_METAL=OFF -DGGML_BLAS=OFF -DGGML_ACCELERATE=ON -DGGML_CCACHE=OFF
cmake --build native --target llama --parallel 6
cp llama/include/llama.h llama/ggml/include/*.h pack/include/
echo 'module NewBotLlama { header "llama.h" export * }' > pack/include/module.modulemap
xcrun libtool -static -o pack/libNewBotLlama.a native/src/libllama.a \
  native/ggml/src/libggml-base.a native/ggml/src/libggml-cpu.a native/ggml/src/libggml.a
cp "$base/qwen-sources/qwen.gguf" pack/resources/Qwen.gguf
cp "$base/qwen-sources/license-qwen" pack/resources/Qwen-LICENSE.txt
cp llama/LICENSE pack/resources/llama-LICENSE.txt
mkdir -p "$base/qwen"
ditto pack "$base/qwen"
