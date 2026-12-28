#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  printf '\n[FEHLER] Node.js wurde nicht gefunden. Bitte Node.js 22.13 oder neuer installieren.\n' >&2
  exit 1
fi
exec node server/start.js --wiederherstellen "$@"
