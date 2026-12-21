#!/usr/bin/env bash
# Copies the static site to dist/ for deployment, leaving out local-only preview data.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir dist
rsync -a --exclude 'data/members.preview.json' --exclude 'preview-logos/' --exclude '.DS_Store' public/ dist/
echo "Built dist/ ($(find dist -type f | wc -l | tr -d ' ') files)"
