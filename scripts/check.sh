#!/usr/bin/env bash
# One command for the checks CI's Checks job runs, plus a smoke test of both deployments.
# Works on a Mac and in a Linux cloud VM. Exits non-zero when any step fails.
#   scripts/check.sh          build, unit tests, and the smoke test (a few seconds in all)
#   scripts/check.sh --fast   build and unit tests only
#   scripts/check.sh --full   everything, even when the Stop hook runs it
# On Jesse's Macs, Claude Code's Stop hook (on-stop.sh in dotfiles) runs this file with no arguments whenever
# the tree has changes. That run is fast. The smoke test starts two local servers, so it stays out of the hook.
set -euo pipefail
cd "$(dirname "$0")/.."

fast=false
if [[ "$(ps -o args= -p "$PPID" 2>/dev/null)" == *on-stop.sh* ]]; then fast=true; fi
for arg in "$@"; do
  case "$arg" in
    --fast) fast=true ;;
    --full) fast=false ;;
    *) echo "Unknown option: $arg (use --fast, --full or nothing)" >&2; exit 2 ;;
  esac
done

step() { printf '\n== %s\n' "$1"; }
summary=()

step "Node version"
major=$(node -p 'process.versions.node.split(".")[0]')
if ((major < 24)); then
  echo "Node $(node -v) is too old. oura-mcp needs Node 24 or newer." >&2
  exit 1
fi
echo "Node $(node -v)"

# Install dependencies when node_modules is missing or older than package-lock.json.
if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  step "Install dependencies"
  npm ci --no-audit --no-fund
fi

step "Build (TypeScript typecheck and compile)"
npm run --silent build
summary+=("build passed")

step "Unit tests"
npm test --silent
summary+=("unit tests passed")

if $fast; then
  summary+=("smoke test skipped (fast run)")
else
  step "Smoke test: Jesse's and Amanda's servers"
  node scripts/smoke.mjs
  summary+=("smoke test passed")
fi

out=$(printf '%s; ' "${summary[@]}")
printf '\ncheck.sh: %s\n' "${out%; }"
