#!/usr/bin/env bash
# Publishes the whole of kuteos.com to the gh-pages branch, replacing what is there:
#   /          Kuteos 2 (apps/web)
#   /classic/  the classic app (classic/), where old ?grocery= and ?guests= links are sent
#   /next/     a stub that sends the old preview address to / and removes its service worker
# Only the Claude main thread runs this (nightly runs and Gemini never publish).
set -euo pipefail
# Git Bash on Windows would turn "/" and "/classic/" into Windows paths.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*" MSYS2_ENV_CONV_EXCL="KUTEOS_WEB_BASE;KUTEOS_CLASSIC_BASE"
cd "$(dirname "$0")/.."
# Inside the repo (git-ignored): a /tmp path would reach gh-pages unconverted on Windows.
out=".site-out"
rm -rf "$out" && mkdir -p "$out"
KUTEOS_WEB_BASE=/ npm run build -w @kuteos/web
KUTEOS_CLASSIC_BASE=/classic/ npm run build -w kuteos-classic
cp -R apps/web/dist/. "$out/"
mkdir -p "$out/classic" "$out/next"
cp -R classic/dist/. "$out/classic/"
rm -f "$out/classic/CNAME"
cp site/next/index.html site/next/sw.js "$out/next/"
cp classic/public/CNAME "$out/CNAME"
sha="$(git rev-parse --short HEAD)"
npx gh-pages -d "$out" -m "Publish kuteos.com: Kuteos 2 at /, classic at /classic/ (from $(git rev-parse --abbrev-ref HEAD) $sha)"
rm -rf "$out"
