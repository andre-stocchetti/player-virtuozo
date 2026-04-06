#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "=== Building Virtuozo WASM modules ==="

# Build Performance engine (OxiSynth wrapper)
echo "--- Building Performance engine ---"
cd "$SCRIPT_DIR/performance"
wasm-pack build --target web --release
echo "Performance WASM built: $(du -sh pkg/*.wasm 2>/dev/null | head -1)"

# Build HD engine (SFZ sampler)
echo "--- Building HD engine ---"
cd "$SCRIPT_DIR/hd"
wasm-pack build --target web --release
echo "HD WASM built: $(du -sh pkg/*.wasm 2>/dev/null | head -1)"

echo "=== All WASM modules built ==="
