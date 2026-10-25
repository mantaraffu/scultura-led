#!/bin/bash
# Installa il LaunchAgent che avvia la scultura al login dell'utente (e la riavvia se si ferma).
#   ops/install.sh            installa e avvia
#   ops/install.sh --print    stampa il plist senza installarlo
#   ops/install.sh --remove   ferma e toglie
set -euo pipefail

LABEL=it.accademiasironi.scultura
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node || true)"
TARGET="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

if [[ -z "$NODE" ]]; then
  echo "node non trovato nel PATH" >&2
  exit 1
fi

plist() {
  sed -e "s#__NODE_DIR__#$(dirname "$NODE")#g" -e "s#__NODE__#$NODE#g" -e "s#__ROOT__#$ROOT#g" "$ROOT/ops/$LABEL.plist"
}

case "${1:-}" in
  --print)
    plist
    ;;
  --remove)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$TARGET"
    echo "LaunchAgent tolto."
    ;;
  "")
    mkdir -p "$HOME/Library/LaunchAgents" "$ROOT/logs"
    plist > "$TARGET"
    plutil -lint "$TARGET" >/dev/null
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$TARGET"
    echo "LaunchAgent installato e avviato: $TARGET"
    ;;
  *)
    echo "uso: $0 [--print|--remove]" >&2
    exit 1
    ;;
esac
