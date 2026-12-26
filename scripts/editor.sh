#!/usr/bin/env bash
# Baixa o PhotoCraft no commit certo, aplica as mudanças da pasta editor/ e compila pra WebAssembly.
# Precisa de git, Rust (rustup) e uns 10 GB de memória, contando a de troca (swap). Resultado: editor/dist
set -euo pipefail
cd "$(dirname "$0")/.."; ROOT=$PWD; W=$ROOT/.cache
PHOTOCRAFT=27daf5bb780c61197d7b8896650b0762cba1c742
BINDGEN=0.2.130
fetch() { # pasta, repositório, commit
  if [ "$(git -C "$1" rev-parse HEAD 2>/dev/null)" != "$3" ]; then
    rm -rf "$1"; mkdir -p "$1"; git -C "$1" init -q; git -C "$1" remote add origin "$2"
    git -C "$1" fetch -q --depth 1 origin "$3"; git -C "$1" checkout -q FETCH_HEAD
  fi
}
fetch "$W/photocraft" https://github.com/storytold/photocraft "$PHOTOCRAFT"
cd "$W/photocraft"; git checkout -q -- .
I18N=$(tr -d '[:space:]' < craft-i18n.rev)
fetch "$W/craft-i18n" https://github.com/storytold/craft-i18n "$I18N"
# Só o português entra no programa
find "$W/craft-i18n/locales" -mindepth 1 -maxdepth 1 -type d ! -name pt-br -exec rm -rf {} +
git apply --whitespace=nowarn "$ROOT/editor/photocraft.patch"
cp "$ROOT/editor/livery.rs" apps/photocraft-web/src/livery.rs
cp "$ROOT/editor/uv_overlay.rs" crates/ui-egui/src/canvas/uv_overlay.rs
cp "$ROOT/editor/icon-128.png" assets/app-icon/hicolor/128x128/apps/ai.storyteller.photocraft.png
export CRAFT_I18N_DIR=$W/craft-i18n CARGO_PROFILE_WASM_RELEASE_LTO=off CARGO_PROFILE_WASM_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_WASM_RELEASE_OPT_LEVEL=2
cargo build --locked -p photocraft-web --profile wasm-release --target wasm32-unknown-unknown
if [ "$(wasm-bindgen --version 2>/dev/null)" != "wasm-bindgen $BINDGEN" ]; then cargo install wasm-bindgen-cli --version "$BINDGEN" --locked --root "$W/tools"; export PATH="$W/tools/bin:$PATH"; fi
rm -rf "$ROOT/editor/dist"
wasm-bindgen --target web --no-typescript --remove-name-section --remove-producers-section --out-dir "$ROOT/editor/dist" --out-name photocraft-web target/wasm32-unknown-unknown/wasm-release/photocraft-web.wasm
mkdir -p "$ROOT/editor/dist/fonts"; cp assets/fonts/{Inter-Regular,Inter-Medium,Inter-SemiBold,JetBrainsMono-Regular}.ttf "$ROOT/editor/dist/fonts/"
echo "Editor pronto em editor/dist"
