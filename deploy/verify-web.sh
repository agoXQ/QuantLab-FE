#!/usr/bin/env bash
set -euo pipefail
URL="${QUANTLAB_URL:-http://43.139.151.228}"
for path in / /trainings /strategies /backtests /healthz; do
  echo "Checking $URL$path"
  curl -fsS -o /dev/null "$URL$path"
done
node "$(dirname "$0")/forward-smoke.mjs" "$URL"
echo 'Frontend routes and gateway health passed.'
