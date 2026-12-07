#!/system/bin/sh
# Retrait de RideDash Système (exécuté par Magisk au démarrage, avant Android) :
# remet l'ancien réglage d'écran en charge une fois Android démarré.
# Sans l'application système, Android reprend tout seul l'écran d'accueil habituel.

MODDIR=${0%/*}
PKG=com.ridedash.app
AVANT=$(cat "$MODDIR/.ecran-avant" 2>/dev/null)
case "$AVANT" in ''|null|*[!0-9]*) AVANT=0 ;; esac

nohup sh -c "
  until [ \"\$(getprop sys.boot_completed)\" = 1 ]; do sleep 2; done
  settings put global stay_on_while_plugged_in $AVANT
  dumpsys deviceidle whitelist -$PKG
" >/dev/null 2>&1 &
