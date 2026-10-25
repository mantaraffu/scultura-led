#!/bin/bash
# Prepara macOS per l'opera (spec §8). Una volta, sul Mac mini:
#   sudo ops/setup-macos.sh [utente]          utente dell'opera, predefinito: scultura
#   ops/setup-macos.sh --dry-run [utente]     mostra i comandi senza eseguirli (--dry-run in qualunque posizione)
# I passi che macOS non lascia automatizzare sono in docs/installazione.md.
set -euo pipefail

usage() {
  echo "uso: sudo $0 [--dry-run] [utente]" >&2
  exit 2
}

DRY=0
NAMES=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    -*) echo "opzione sconosciuta: $arg" >&2; usage ;;
    *) NAMES+=("$arg") ;;
  esac
done
(( ${#NAMES[@]} <= 1 )) || usage
USER_NAME="${NAMES[0]-scultura}"

# Il nome finisce nella regola sudoers: niente ALL, %gruppo, spazi o virgole.
if [[ ! "$USER_NAME" =~ ^[a-z_][a-z0-9_-]*$ ]]; then
  echo "nome utente non valido: '$USER_NAME' (lettere minuscole, cifre, _ e -)" >&2
  exit 2
fi

if [[ $DRY == 0 && $EUID -ne 0 ]]; then
  echo "serve sudo: sudo $0 $USER_NAME" >&2
  exit 1
fi
if [[ $DRY == 0 ]] && ! id -u "$USER_NAME" > /dev/null 2>&1; then
  echo "l'utente $USER_NAME non esiste: crealo prima (docs/installazione.md)" >&2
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
run sudo -H -u "$USER_NAME" defaults -currentHost write com.apple.screensaver idleTime -int 0
run sudo -H -u "$USER_NAME" defaults write com.google.Keystone.Agent checkInterval 0

# Il server può riavviare il Mac (watchdog, al massimo una volta all'ora) senza password.
SUDOERS=/etc/sudoers.d/scultura-reboot
RULE="$USER_NAME ALL=(root) NOPASSWD: /sbin/shutdown -r now"
if [[ $DRY == 1 ]]; then
  echo "echo '$RULE' > $SUDOERS"
else
  TMP="$(mktemp)"
  trap 'rm -f "$TMP"' EXIT
  echo "$RULE" > "$TMP"
  visudo -cf "$TMP"
  install -m 0440 -o root -g wheel "$TMP" "$SUDOERS"
  echo "+ regola sudoers in $SUDOERS"
fi

echo "Fatto. Restano i passi manuali di docs/installazione.md."
