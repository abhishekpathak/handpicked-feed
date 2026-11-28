#!/bin/sh
# Builds dist/handpicked-<version>.zip from the committed extension files.
set -eu
cd "$(dirname "$0")/.."
if [ -n "$(git status --porcelain -- manifest.json content.js content.css popup.html popup.js popup.css lib icons)" ]; then
  echo "Uncommitted changes in extension files; commit them first." >&2
  exit 1
fi
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json)
mkdir -p dist
out="dist/handpicked-$version.zip"
git archive --format=zip -o "$out" HEAD \
  manifest.json content.js content.css popup.html popup.js popup.css lib icons
echo "$out"
