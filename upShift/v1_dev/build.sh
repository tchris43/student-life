#!/bin/bash
# Build script for Momentum Chrome Extension
# Creates a zip ready for Chrome Web Store upload

set -e

VERSION=$(node -e "console.log(JSON.parse(require('fs').readFileSync('extension/manifest.json','utf8')).version)")
OUTFILE="momentum-v${VERSION}.zip"

echo "Building Momentum v${VERSION}..."

# Remove old zip if it exists
rm -f "$OUTFILE"

# Create zip with only the files the extension needs
cd extension
npx --yes bestzip "../${OUTFILE}" \
  manifest.json \
  background.js \
  content.js \
  popup.html \
  popup.css \
  popup_v3.js \
  canvas_api.js \
  ls_api.js \
  estimator.js \
  preprocessor.js \
  scheduler.js \
  icons/icon16.png \
  icons/icon48.png \
  icons/icon128.png

cd ..
echo ""
echo "Built: ${OUTFILE} ($(du -h "$OUTFILE" | cut -f1))"
echo "Upload this file to Chrome Web Store Developer Dashboard"
