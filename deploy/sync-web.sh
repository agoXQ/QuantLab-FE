#!/usr/bin/env bash
# Build and publish only the frontend to the production Nginx release directory.
set -euo pipefail
PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE="${QUANTLAB_SERVER:-root@43.139.151.228}"
PORT="${QUANTLAB_SSH_PORT:-22}"
[[ "$REMOTE" =~ ^[a-zA-Z0-9_.@:-]+$ && "$PORT" =~ ^[0-9]+$ ]] || { echo 'Invalid SSH target/port' >&2; exit 1; }
cd "$PROJECT_ROOT"
if [ ! -d node_modules ]; then npm ci; fi
npm run build
test -s dist/index.html
work=$(mktemp -d)
ssh_opts=(-p "$PORT" -o ConnectTimeout=15 -o ControlMaster=auto -o ControlPersist=300 -o "ControlPath=$work/ssh")
cleanup() {
  ssh -O exit -o "ControlPath=$work/ssh" "$REMOTE" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT
# Fail before uploading if this is not the expected production layout.
ssh "${ssh_opts[@]}" "$REMOTE" 'test -L /var/www/quantlab/current && test -s /var/www/quantlab/current/index.html && nginx -t'
release="web-$(date -u +%Y%m%dT%H%M%SZ)-$$"
remote_dir="/var/www/quantlab/releases/$release"
tar -czf "$work/web.tar.gz" -C dist .
ssh "${ssh_opts[@]}" "$REMOTE" "mkdir -p '$remote_dir'"
scp -P "$PORT" -o "ControlPath=$work/ssh" "$work/web.tar.gz" "$REMOTE:$remote_dir/web.tar.gz"
ssh "${ssh_opts[@]}" "$REMOTE" "bash -s -- '$remote_dir'" <<'REMOTE_SCRIPT'
set -euo pipefail
release_dir=$1
previous=$(readlink -f /var/www/quantlab/current)
tar -xzf "$release_dir/web.tar.gz" -C "$release_dir"
rm "$release_dir/web.tar.gz"
# Existing tabs can still request old lazy-loaded chunks after the update.
if [ -d "$previous/assets" ]; then
  mkdir -p "$release_dir/assets"
  cp -an "$previous/assets/." "$release_dir/assets/"
fi
chmod -R a+rX "$release_dir"
test -s "$release_dir/index.html"
next_link="/var/www/quantlab/.current-$(basename "$release_dir")"
ln -s "$release_dir" "$next_link"
mv -Tf "$next_link" /var/www/quantlab/current
if ! curl -fsS http://127.0.0.1/ -o /dev/null || ! curl -fsS http://127.0.0.1/trainings -o /dev/null; then
  ln -s "$previous" "$next_link"
  mv -Tf "$next_link" /var/www/quantlab/current
  echo 'Frontend check failed; previous release restored.' >&2
  exit 1
fi
printf 'Published: %s\nPrevious release: %s\n' "$release_dir" "$previous"
REMOTE_SCRIPT
echo 'Frontend published. Open the production website and refresh.'
