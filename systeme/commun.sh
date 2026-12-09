#!/system/bin/sh
# RideDash Système : chemins et fonctions communs à service.sh et gardien.sh.
# (Les variables RIDEDASH_* ne servent qu'aux tests automatiques.)

PKG=com.ridedash.app
SYS=${RIDEDASH_SYS:-/sys}
PROC=${RIDEDASH_PROC:-/proc}
DATA=${RIDEDASH_DATA:-/data}
# Historique des plantages : hors du dossier du module, pour survivre aux mises à jour
MEM=$DATA/adb/ridedash
# Échange avec l'application : elle crée ces fichiers (ils lui appartiennent), le module les lit
# (config) ou les remplit (etat.json) sans changer leur propriétaire
APPDIR=$DATA/data/$PKG/files/systeme
BAT=$SYS/class/power_supply/battery

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

lire() { [ -f "$1" ] && head -n 1 "$1" 2>/dev/null; }

# Réglage choisi dans RideDash (Plus → Kiosque et écran → Système), sinon valeur par défaut
conf() {
  v=$(grep -m 1 "^$1=" "$APPDIR/config" 2>/dev/null | cut -d= -f2- | tr -cd '0-9')
  echo "${v:-$2}"
}

# Texte sans guillemets ni retours à la ligne, pour le JSON
esc() { printf '%s' "$1" | tr -d '"\\\r' | tr '\n\t' '  ' | cut -c1-240; }

# Commande de charge de la batterie : 1 = charge autorisée, 0 = coupée (le téléphone reste
# alimenté par l'USB quand c'est possible). Premier fichier existant parmi les plus courants.
noeud_charge() {
  for n in battery_charging_enabled charging_enabled input_suspend; do
    [ -f "$BAT/$n" ] && { echo "$n"; return; }
  done
}

charge_autorisee() {
  n=$(noeud_charge)
  [ -n "$n" ] || return 1
  case "$n" in
    input_suspend) want=$([ "$1" = 1 ] && echo 0 || echo 1) ;;
    *) want=$1 ;;
  esac
  [ "$(lire "$BAT/$n")" = "$want" ] || echo "$want" > "$BAT/$n" 2>/dev/null
}

# Fréquence max des gros cœurs : bridée à ~75 % en mode stabilité (moins de pics de courant
# et de chaleur, cause fréquente de redémarrages sur un téléphone à la batterie fatiguée).
# Sur les noyaux Qualcomm, la limite est aussi posée par msm_performance : le noyau l'applique
# à chaque changement de fréquence, même quand la gestion d'énergie d'Android (PowerHAL,
# boost à 2,8 GHz au lancement des applis) réécrit scaling_max_freq entre deux tours du gardien.
cpu_stabilite() {
  on=$1
  base=$SYS/devices/system/cpu/cpufreq
  msm=$SYS/module/msm_performance/parameters/cpu_max_freq
  paires=
  min_max=
  for p in "$base"/policy*; do
    [ -f "$p/cpuinfo_max_freq" ] || continue
    m=$(lire "$p/cpuinfo_max_freq")
    [ -z "$min_max" ] || [ "$m" -lt "$min_max" ] && min_max=$m
  done
  [ -n "$min_max" ] || return 0
  for p in "$base"/policy*; do
    [ -f "$p/cpuinfo_max_freq" ] || continue
    m=$(lire "$p/cpuinfo_max_freq")
    [ "$m" -gt "$min_max" ] || continue # petits cœurs : jamais touchés
    cible=$m
    if [ "$on" = 1 ]; then
      plafond=$((m * 3 / 4))
      cible=0
      for f in $(cat "$p/scaling_available_frequencies" 2>/dev/null); do
        [ "$f" -le "$plafond" ] && [ "$f" -gt "$cible" ] && cible=$f
      done
      [ "$cible" -gt 0 ] || cible=$plafond
    fi
    if [ -f "$msm" ]; then
      cpus=$(lire "$p/related_cpus")
      [ -n "$cpus" ] || cpus=${p##*/policy}
      for c in $cpus; do paires="$paires$c:$cible "; done
    fi
    [ "$(lire "$p/scaling_max_freq")" = "$cible" ] || echo "$cible" > "$p/scaling_max_freq" 2>/dev/null
    echo "${p##*/}:$cible:$m"
  done
  [ -n "$paires" ] && echo "${paires% }" > "$msm" 2>/dev/null
  return 0
}

# Fonctions de l'écran éteint : affichage permanent, toucher pour réveiller, toucher ou soulever
# pour vérifier. Liées aux plantages du noyau du Zenfone 5Z sous LineageOS (gestes de l'écran
# tactile) et inutiles sur un tableau de bord dont l'écran reste allumé.
ECRAN_CLES="doze_always_on double_tap_to_wake doze_tap_gesture doze_pick_up_gesture"

# $1 = 0 : coupées (valeurs d'avant gardées dans $MEM/ecran_avant) ; 1 : valeurs d'avant remises
ecran_eteint() {
  if [ "$1" = 0 ]; then
    if [ ! -f "$MEM/ecran_avant" ]; then
      for k in $ECRAN_CLES; do echo "$k=$(settings get secure "$k" 2>/dev/null)"; done > "$MEM/ecran_avant"
    fi
    for k in $ECRAN_CLES; do
      [ "$(settings get secure "$k" 2>/dev/null)" = 0 ] || settings put secure "$k" 0 >/dev/null 2>&1
    done
  elif [ -f "$MEM/ecran_avant" ]; then
    while IFS='=' read -r k v; do
      [ -n "$k" ] || continue
      case "$v" in
        ''|null) settings delete secure "$k" >/dev/null 2>&1 ;;
        *) settings put secure "$k" "$v" >/dev/null 2>&1 ;;
      esac
    done < "$MEM/ecran_avant"
    rm -f "$MEM/ecran_avant"
  fi
}
