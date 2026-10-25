#!/bin/bash
# Prepara macOS per l'opera (spec §8). Una volta, sul Mac mini:
#   sudo ops/setup-macos.sh [utente]          utente dell'opera, predefinito: scultura
#   ops/setup-macos.sh --dry-run [utente]     mostra i comandi senza eseguirli
# I passi che macOS non lascia automatizzare sono in docs/installazione.md.
set -euo pipefail

DRY=0
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY=1
  shift
fi
USER_NAME="${1:-scultura}"

if [[ $DRY == 0 && $EUID -ne 0 ]]; then
  echo "serve sudo: sudo $0 $USER_NAME" >&2
  exit 1
fi

# Un passo non riuscito non ferma gli altri: si segnala e si continua.
run() {
  if [[ $DRY == 1 ]]; then
    echo "$*"
  else
    echo "+ $*"
    "$@" || echo "  (non riuscito, continuo)"
  fi
}

# Riaccensione dopo un'interruzione di corrente; mai in stop; display mai spento.
run pmset -a autorestart 1 sleep 0 displaysleep 0 disksleep 0 powernap 0
run systemsetup -setrestartfreeze on

# Niente aggiornamenti automatici: un riavvio non previsto spegne l'opera.
run softwareupdate --schedule off
run defaults write /Library/Preferences/com.apple.SoftwareUpdate AutomaticDownload -bool false
run defaults write /Library/Preferences/com.apple.SoftwareUpdate AutomaticallyInstallMacOSUpdates -bool false
run defaults write /Library/Preferences/com.apple.commerce AutoUpdate -bool false

# Salvaschermo spento e Chrome che non si aggiorna da solo, per l'utente dell'opera.
run sudo -u "$USER_NAME" defaults -currentHost write com.apple.screensaver idleTime -int 0
run sudo -u "$USER_NAME" defaults write com.google.Keystone.Agent checkInterval 0

# Il server può riavviare il Mac (watchdog, al massimo una volta all'ora) senza password.
SUDOERS=/etc/sudoers.d/scultura-reboot
RULE="$USER_NAME ALL=(root) NOPASSWD: /sbin/shutdown -r now"
if [[ $DRY == 1 ]]; then
  echo "echo '$RULE' > $SUDOERS"
else
  TMP="$(mktemp)"
  echo "$RULE" > "$TMP"
  visudo -cf "$TMP"
  install -m 0440 -o root -g wheel "$TMP" "$SUDOERS"
  rm -f "$TMP"
  echo "+ regola sudoers in $SUDOERS"
fi

echo "Fatto. Restano i passi manuali di docs/installazione.md."
