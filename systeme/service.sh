#!/system/bin/sh
# RideDash Système : réglages appliqués à chaque démarrage du téléphone
# (exécuté par Magisk, en root, une fois Android démarré).

MODDIR=${0%/*}
LOG=$MODDIR/ridedash.log
. "$MODDIR/commun.sh"

until [ "$(getprop sys.boot_completed)" = "1" ]; do sleep 2; done
sleep 3
: > "$LOG"
log "Android $(getprop ro.build.version.release) sur $(getprop ro.product.model)$( [ -n "$(getprop ro.lineage.version)" ] && echo " (LineageOS $(getprop ro.lineage.version))")"

# ---------------------------------------------------------------- Pourquoi le téléphone a-t-il redémarré ?
# Android note la cause (sys.boot.reason) ; après un plantage du noyau, son dernier message
# reste en mémoire (pstore / last_kmsg). On garde un rapport des 10 derniers plantages.
mkdir -p "$MEM/rapports"
RAISON=$(getprop sys.boot.reason)
RAISON_BOOT=$(getprop ro.boot.bootreason)
PSTORE=$SYS/fs/pstore
DETAIL=
INATTENDU=0
for f in "$PSTORE"/dmesg-ramoops-* "$PSTORE"/console-ramoops* "$PROC/last_kmsg"; do
  [ -f "$f" ] || continue
  l=$(grep -a -m 1 -E 'Kernel panic|Unable to handle kernel|Internal error:|BUG:|watchdog|Watchdog bark|SError|Fatal exception' "$f" 2>/dev/null)
  if [ -n "$l" ]; then DETAIL=$(esc "$(echo "$l" | sed 's/^\[[^]]*\] *//')"); INATTENDU=1; fi
  case "$f" in *dmesg-ramoops*) INATTENDU=1 ;; esac
  [ -n "$DETAIL" ] && break
done
case "$RAISON $RAISON_BOOT" in
  *panic*|*watchdog*|*wdog*|*wdt*|*bark*|*bite*|*oops*|*hw_reset*|*hard_reset*|*crash*|*thermal*|*battery*|*undervolt*|*brownout*|*abnormal*) INATTENDU=1 ;;
esac
NOW=$(date +%s)
echo "$NOW" > "$MEM/demarrage"
echo "${RAISON:-$RAISON_BOOT}" > "$MEM/raison"

# Boucle de démarrage : post-fs-data.sh compte les démarrages commencés ; Android est démarré,
# donc les précédents (s'il y en a) n'étaient pas arrivés au bout.
B=$MEM/boucle
e=$(lire "$B/essais")
case "$e" in ''|*[!0-9]*) e=0 ;; esac
if [ "$e" -gt 1 ]; then
  rates=$((e - 1))
  r=$MEM/rapports/$(date '+%Y%m%d-%H%M%S')-boucle.txt
  {
    echo "RideDash Système : boucle de démarrage"
    echo "Date : $(date)"
    echo "$rates démarrage(s) inachevé(s) avant celui-ci"
    echo "Appareil : $(getprop ro.product.model) ($(getprop ro.product.device)), Android $(getprop ro.build.version.release) $(getprop ro.lineage.version)"
    for f in "$B"/essai-*.txt; do
      [ -f "$f" ] || continue
      echo; echo "===== ${f##*/} ====="
      cat "$f"
    done
  } > "$r" 2>/dev/null
  d=$(cat "$B"/essai-*.txt 2>/dev/null | grep -a -m 1 -E 'Kernel panic|Unable to handle kernel|Internal error:|BUG:|watchdog|Watchdog bark|SError|Fatal exception' | sed 's/^\[[^]]*\] *//')
  echo "$NOW|bootloop|$(esc "$rates démarrage(s) inachevé(s) avant celui-ci. $d")" >> "$MEM/historique"
  log "boucle de démarrage : $rates démarrage(s) inachevé(s) (rapport $r)"
fi
echo 0 > "$B/essais" 2>/dev/null
rm -f "$B"/essai-*.txt
# Désactivé par post-fs-data.sh pendant ce démarrage, mais Android a fini par démarrer : on garde le module
if [ -f "$B/desactive" ]; then
  rm -f "$MODDIR/disable" "$B/desactive"
  log "démarrage réussi : le module reste actif"
fi
if [ "$INATTENDU" = 1 ]; then
  echo "$NOW|$(esc "${RAISON:-$RAISON_BOOT}")|$DETAIL" >> "$MEM/historique"
  tail -n 10 "$MEM/historique" > "$MEM/historique.tmp" && mv "$MEM/historique.tmp" "$MEM/historique"
  r=$MEM/rapports/$(date '+%Y%m%d-%H%M%S').txt
  {
    echo "RideDash Système : redémarrage imprévu"
    echo "Date : $(date)"
    echo "Appareil : $(getprop ro.product.model) ($(getprop ro.product.device)), Android $(getprop ro.build.version.release) $(getprop ro.lineage.version)"
    echo "Noyau : $(uname -r 2>/dev/null)"
    echo "Cause notée par Android : ${RAISON:-?} / ${RAISON_BOOT:-?}"
    for f in "$PSTORE"/dmesg-ramoops-* "$PSTORE"/console-ramoops* "$PROC/last_kmsg"; do
      [ -f "$f" ] || continue
      echo; echo "===== $f (fin) ====="
      tail -n 150 "$f" 2>/dev/null
    done
  } > "$r" 2>/dev/null
  log "redémarrage imprévu : ${RAISON:-$RAISON_BOOT} $DETAIL (rapport $r)"
else
  log "démarrage normal (${RAISON:-$RAISON_BOOT})"
fi

tail -n 10 "$MEM/historique" > "$MEM/historique.tmp" 2>/dev/null && mv "$MEM/historique.tmp" "$MEM/historique"
ls -1t "$MEM/rapports"/*.txt 2>/dev/null | tail -n +11 | while read -r old; do rm -f "$old"; done
[ -s "$MEM/historique" ] || rm -f "$MEM/historique"

# Plantage du noyau : redémarrer tout seul après 5 s au lieu de rester figé sur un écran noir
p=$(lire "$PROC/sys/kernel/panic")
if [ "$p" = 0 ] || [ -z "$p" ]; then
  echo 5 > "$PROC/sys/kernel/panic" 2>/dev/null && log "redémarrage automatique après un plantage du noyau"
fi

if ! pm path "$PKG" >/dev/null 2>&1; then
  log "RideDash introuvable : rien à faire"
  exit 0
fi

# Autorisations : Bluetooth (appareils à proximité), localisation (GPS ; Bluetooth sur Android 11 et moins)
for perm in BLUETOOTH_SCAN BLUETOOTH_CONNECT ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do
  pm grant "$PKG" "android.permission.$perm" >/dev/null 2>&1 && log "autorisation $perm"
done

# Pas de mise en veille de RideDash par l'économiseur de batterie
dumpsys deviceidle whitelist "+$PKG" >/dev/null 2>&1 && log "exclu de l'optimisation de batterie"
cmd appops set "$PKG" RUN_ANY_IN_BACKGROUND allow >/dev/null 2>&1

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

# Fonctions de l'écran éteint réappliquées au premier tour du gardien (Android a pu les remettre)
rm -f "$MEM/ecran_applique"

# Gardien : relance RideDash, limite de charge, mode stabilité, état pour l'appli (toutes les 30 s)
[ -n "$RIDEDASH_SANS_GARDIEN" ] || nohup sh "$MODDIR/gardien.sh" >/dev/null 2>&1 &
