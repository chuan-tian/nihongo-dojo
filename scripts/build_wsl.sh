#!/usr/bin/env bash
set -euo pipefail

PROJECT="/home/chuantian/projects/nihongo-dojo"

echo "1/2 Building React PWA production bundle (src/frontend)..."
/home/chuantian/.nvm/versions/node/v24.20.0/bin/npm --prefix "$PROJECT/src/frontend" run build

echo "2/2 Compiling WSL2 Linux OpenAPI server binary (data/nihongo.db untouched)..."
mkdir -p "$PROJECT/dist" "$PROJECT/src/backend/bin"
CGO_ENABLED=0 /usr/local/go/bin/go -C "$PROJECT/src/backend" build -ldflags="-s -w" -o "$PROJECT/src/backend/bin/nihongo_dojo" ./cmd/nihongo_dojo
cp "$PROJECT/src/backend/bin/nihongo_dojo" "$PROJECT/dist/nihongo-dojo"

echo "DONE! Binary ready at $PROJECT/src/backend/bin/nihongo_dojo (and $PROJECT/dist/nihongo-dojo)"
