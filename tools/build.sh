#!/usr/bin/env bash
# Build the store-ready ZIP: tools/build.sh
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
OUT="dist/chatgpt-bulk-manager-${VERSION}.zip"

mkdir -p dist
rm -f "$OUT"

zip -r -q "$OUT" \
  manifest.json \
  src \
  icons \
  README.md \
  LICENSE \
  privacy.md \
  -x '*.DS_Store' '*/.*'

echo "Built $OUT"
unzip -l "$OUT"
