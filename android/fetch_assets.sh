#!/usr/bin/env bash
# Downloads the on-device speech stack into www/ (about 62 MB, once).
# Needed before build_apk.sh on a fresh checkout.
set -euo pipefail
cd "$(dirname "$0")"
WWW="$(cd .. && pwd)/www"
mkdir -p "$WWW/ort" "$WWW/models/Xenova/whisper-tiny/onnx"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "[1/2] transformers.js runtime + onnxruntime wasm"
( cd "$TMP" && npm pack @xenova/transformers@2.17.2 >/dev/null 2>&1 && tar xzf xenova-transformers-*.tgz )
cp "$TMP/package/dist/transformers.min.js" "$WWW/"
cp "$TMP/package/dist/ort-wasm-simd.wasm" "$WWW/ort/"
cp "$TMP/package/dist/ort-wasm-simd-threaded.wasm" "$WWW/ort/"

echo "[2/2] Whisper tiny (quantized, multilingual)"
B="https://huggingface.co/Xenova/whisper-tiny/resolve/main"
for f in config.json generation_config.json preprocessor_config.json tokenizer.json tokenizer_config.json; do
  curl -sL --retry 3 -o "$WWW/models/Xenova/whisper-tiny/$f" "$B/$f"
done
for f in encoder_model_quantized.onnx decoder_model_merged_quantized.onnx; do
  curl -sL --retry 3 -o "$WWW/models/Xenova/whisper-tiny/onnx/$f" "$B/onnx/$f"
done

du -sh "$WWW/models" "$WWW/ort"
echo "assets ready"
