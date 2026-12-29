#!/usr/bin/env bash
# Checks what intro-film needs, and says how to fix what is missing.
cd "$(dirname "$(readlink -f "$0")")" || exit 1
missing=0
ok() { echo "  ok    $1"; }
bad() { echo "  MISSING  $1"; echo "           $2"; missing=1; }

if command -v node >/dev/null && node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)'; then
  ok "Node $(node -v)"
else
  bad "Node 20 or newer" "Install it from https://nodejs.org or with your version manager."
fi
[ -f dist/intro-film.js ] && [ -f dist/head.js ] && ok "built files in dist/" || bad "dist/" "Run: npm install && npm run build"

echo "For encode:"
FF_FOUND=$(node -e 'import("./cli/lib/ffmpeg.mjs").then((f) => console.log(f.findFfmpeg())).catch(() => process.exit(1))' 2>/dev/null)
if [ -z "$FF_FOUND" ]; then
  bad "ffmpeg" "Run here: python3 -m venv .venv && .venv/bin/pip install imageio-ffmpeg   (or set FF=/path/to/ffmpeg)"
else
  ENCODERS=$("$FF_FOUND" -hide_banner -encoders 2>/dev/null)
  for name in libsvtav1 libx264 libwebp; do
    grep -q " $name " <<<"$ENCODERS" && ok "ffmpeg with $name" || bad "ffmpeg with $name" "This ffmpeg was built without it. Use the one from imageio-ffmpeg: python3 -m venv .venv && .venv/bin/pip install imageio-ffmpeg"
  done
fi

echo "For check and the tests:"
if [ -d node_modules/playwright-core ]; then
  ok "node packages"
  if node -e 'import("./cli/lib/browser.mjs").then((b) => b.browserOptions(b.findPlaywright())).catch((e) => { console.error(e.message); process.exit(1) })' 2>/dev/null; then
    ok "Chrome"
  else
    bad "Chrome" "Install Google Chrome, or run: npx playwright-core install chromium, or set CHROME_PATH."
  fi
else
  bad "node packages" "Run: npm install"
fi
exit $missing
