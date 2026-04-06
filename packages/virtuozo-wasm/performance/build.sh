#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "==> Building wasm-bindgen version (wasm-pack, --target web)..."
wasm-pack build --target web --release

echo ""
echo "==> Building raw worklet version (no wasm-bindgen)..."
cargo build --target wasm32-unknown-unknown --release \
    --no-default-features --features worklet

WORKLET_WASM="target/wasm32-unknown-unknown/release/virtuozo_performance_wasm.wasm"
if [ -f "$WORKLET_WASM" ]; then
    mkdir -p pkg/worklet
    cp "$WORKLET_WASM" pkg/worklet/
    echo "  Worklet WASM copied to pkg/worklet/"
fi

echo ""
echo "Done. Outputs:"
echo "  pkg/                          — wasm-bindgen build (JS + WASM)"
echo "  pkg/worklet/                  — raw WASM for AudioWorklet"
