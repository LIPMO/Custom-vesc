#!/system/bin/sh
# RideDash Système : réglages appliqués à chaque démarrage du téléphone
# (exécuté par Magisk, en root, une fois Android démarré).

MODDIR=${0%/*}
PKG=com.ridedash.app
LOG=$MODDIR/ridedash.log

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

until [ "$(getprop sys.boot_completed)" = "1" ]; do sleep 2; done
sleep 3
: > "$LOG"
log "Android $(getprop ro.build.version.release) sur $(getprop ro.product.model)"

if ! pm path "$PKG" >/dev/null 2>&1; then
  log "RideDash introuvable : rien à faire"
  exit 0
fi

# Autorisations : Bluetooth (appareils à proximité), localisation (GPS ; Bluetooth sur Android 11 et moins)
for perm in BLUETOOTH_SCAN BLUETOOTH_CONNECT ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do
  pm grant "$PKG" "android.permission.$perm" >/dev/null 2>&1 && log "autorisation $perm"
done

# Pas de mise en veille de RideDash par l'économiseur de batterie
dumpsys deviceidle whitelist "+$PKG" >/dev/null 2>&1 && log "exclu de l'optimisation de batterie"

# Bluetooth allumé
if svc bluetooth enable >/dev/null 2>&1 || cmd bluetooth_manager enable >/dev/null 2>&1; then
  log "Bluetooth activé"
fi

# Premier démarrage avec le module : écran allumé en charge et RideDash écran d'accueil.
# Ensuite, ces réglages restent modifiables normalement dans Android et dans RideDash.
if [ ! -f "$MODDIR/.premier-demarrage" ]; then
  settings get global stay_on_while_plugged_in > "$MODDIR/.ecran-avant" 2>/dev/null
  settings put global stay_on_while_plugged_in 7 && log "écran allumé pendant la charge"
  if cmd role add-role-holder --user 0 android.app.role.HOME "$PKG" >/dev/null 2>&1; then
    log "RideDash est l'écran d'accueil"
  elif cmd package set-home-activity --user 0 "$PKG/.MainActivity" >/dev/null 2>&1; then
    log "RideDash est l'écran d'accueil"
  else
    log "écran d'accueil non modifié (à choisir dans RideDash > Réglages)"
  fi
  touch "$MODDIR/.premier-demarrage"
  am start -a android.intent.action.MAIN -c android.intent.category.HOME >/dev/null 2>&1
fi

log "terminé"
