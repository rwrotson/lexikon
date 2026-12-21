#!/usr/bin/env bash
# Create the next CalVer release tag vYYYY.MM.N on HEAD; see docs/releases.md.
# Usage: scripts/release.sh [--dry-run]
set -euo pipefail

dry_run=false
case "${1:-}" in
  "") ;;
  --dry-run) dry_run=true ;;
  *)
    echo "usage: $0 [--dry-run]" >&2
    exit 2
    ;;
esac

git fetch --tags --quiet 2>/dev/null || echo "warning: could not fetch tags, using local ones" >&2

month=$(date -u +%Y.%m)
last=0
while IFS= read -r tag; do
  n=${tag##*.}
  ((n > last)) && last=$n
done < <(git tag --list "v${month}.*" | grep -E "^v${month//./\\.}\.[1-9][0-9]*$" || true)

next="v${month}.$((last + 1))"

if $dry_run; then
  echo "$next"
  exit 0
fi

git tag -a "$next" -m "Release ${next#v}"
echo "Created $next on $(git rev-parse --short HEAD)"
echo "git push origin $next"
