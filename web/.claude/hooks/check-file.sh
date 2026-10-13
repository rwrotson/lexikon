#!/usr/bin/env bash
# PostToolUse hook: checks the file Claude just edited and reports problems back (exit code 2).
set -uo pipefail

cd "$CLAUDE_PROJECT_DIR" || exit 0
command -v pnpm >/dev/null 2>&1 || eval "$(mise env -s bash 2>/dev/null)"
command -v pnpm >/dev/null 2>&1 || exit 0

file=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input?.file_path??"")}catch{}})')
[ -n "$file" ] && [ -f "$file" ] || exit 0
file=$(realpath --relative-to=. "$file" 2>/dev/null || python3 -c 'import os,sys;print(os.path.relpath(sys.argv[1]))' "$file")
case "$file" in ../*|node_modules/*|dist/*|src/shared/api/generated/*) exit 0 ;; esac

output=""
run() { local result; if ! result=$("$@" 2>&1); then output+="\$ $*"$'\n'"$result"$'\n'; fi; }

case "$file" in
  *.ts|*.tsx|*.mjs)
    run pnpm exec prettier --check "$file"
    run pnpm exec eslint --max-warnings 0 --no-warn-ignored "$file"
    ;;
  *.module.css)
    run pnpm exec prettier --check "$file"
    run pnpm exec stylelint "$file"
    pnpm css:types >/dev/null 2>&1
    ;;
  *.css)
    run pnpm exec prettier --check "$file"
    run pnpm exec stylelint "$file"
    ;;
  *.json|*.md|*.yml|*.yaml|*.html)
    run pnpm exec prettier --check --ignore-unknown "$file"
    ;;
esac

if [ -n "$output" ]; then
  printf 'Checks failed for %s. Fix the problems (run `pnpm fmt` for formatting):\n%s' "$file" "$output" >&2
  exit 2
fi
exit 0
