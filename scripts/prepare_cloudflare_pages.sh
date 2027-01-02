#!/usr/bin/env bash
set -euo pipefail

PROJECT="/home/chuantian/projects/nihongo-dojo"
OUT="$PROJECT/dist-cf"

echo "1/2 Building React PWA production bundle (src/frontend)..."
npm --prefix "$PROJECT/src/frontend" run build

echo "2/2 Staging static assets + L1-L50 data into $OUT for Cloudflare Pages..."
rm -rf "$OUT"
mkdir -p "$OUT/data"
cp -r "$PROJECT/src/frontend/dist/." "$OUT/"
cp -r "$PROJECT/data/extracted" "$OUT/data/extracted"
# Keep personal homework mistakes out of public static CDN (bundled privately inside the server Worker instead)
rm -f "$OUT/data/extracted/personal_mistakes.json"
cp -r "$PROJECT/data/slides" "$OUT/data/slides"
cp -r "$PROJECT/data/audio" "$OUT/data/audio"

echo "DONE! Ready to deploy from $PROJECT with:"
echo "  npx wrangler pages deploy dist-cf --project-name ct-nihongo-dojo"
