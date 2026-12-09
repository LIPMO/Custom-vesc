#!/system/bin/sh
# Retrait de RideDash Système (exécuté par Magisk au démarrage, avant Android) :
# remet l'ancien réglage d'écran en charge, la charge de la batterie, le processeur et les
# fonctions de l'écran éteint
# une fois Android démarré, puis efface l'historique des plantages.
# Sans l'application système, Android reprend tout seul l'écran d'accueil habituel.

MODDIR=${0%/*}
LOG=/dev/null
. "$MODDIR/commun.sh"
AVANT=$(cat "$MODDIR/.ecran-avant" 2>/dev/null)
case "$AVANT" in ''|null|*[!0-9]*) AVANT=0 ;; esac

(
  until [ "$(getprop sys.boot_completed)" = 1 ]; do sleep 2; done
  charge_autorisee 1
  cpu_stabilite 0 >/dev/null
  ecran_eteint 1
  rm -rf "$MEM"
  settings put global stay_on_while_plugged_in $AVANT
  dumpsys deviceidle whitelist -$PKG
) >/dev/null 2>&1 &
