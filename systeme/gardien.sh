#!/system/bin/sh
# RideDash Système : gardien lancé par service.sh, un tour toutes les 30 secondes.
#   - relance RideDash s'il a été fermé ou s'il a planté ;
#   - limite de charge (batterie qui ne reste pas à 100 % branchée en permanence) et coupure
#     de la charge quand la batterie chauffe ;
#   - mode stabilité (gros cœurs du processeur bridés) ;
#   - fonctions de l'écran éteint coupées (affichage permanent, toucher pour réveiller) ;
#   - état pour l'application (Plus → Kiosque et écran → Système).
# « gardien.sh --une-fois » fait un seul tour (tests).

MODDIR=${0%/*}
LOG=$MODDIR/ridedash.log
. "$MODDIR/commun.sh"
mkdir -p "$MEM"

tour() {
  NOW=$(date +%s)

  # ------------------------------------------------------------ Batterie
  CHARGE_MAX=$(conf charge_max 80)
  TEMP_MAX=$(conf temp_max 45)
  CAP=$(lire "$BAT/capacity")
  T10=$(lire "$BAT/temp")
  TEMP=
  [ -n "$T10" ] && TEMP=$((T10 / 10))
  NOEUD=$(noeud_charge)
  ETAT_CHARGE=normale
  if [ -n "$NOEUD" ] && [ -n "$CAP" ]; then
    coupe=$(lire "$MEM/charge_coupee")
    raison=
    [ "$CHARGE_MAX" -gt 0 ] 2>/dev/null && [ "$CHARGE_MAX" -lt 100 ] && [ "$CAP" -ge "$CHARGE_MAX" ] && raison=limite
    [ -n "$TEMP" ] && [ "$TEMP_MAX" -gt 0 ] 2>/dev/null && [ "$TEMP" -ge "$TEMP_MAX" ] && raison=chaud
    if [ -n "$raison" ]; then
      [ "$coupe" = "$raison" ] || log "charge coupée ($raison : $CAP %, ${TEMP:-?} °C)"
      echo "$raison" > "$MEM/charge_coupee"
      charge_autorisee 0
      ETAT_CHARGE=$raison
    elif [ -n "$coupe" ]; then
      # Reprise : 5 % sous la limite et 5 °C sous le seuil (évite de couper et remettre sans arrêt)
      ok=1
      [ "$CHARGE_MAX" -gt 0 ] 2>/dev/null && [ "$CHARGE_MAX" -lt 100 ] && [ "$CAP" -gt $((CHARGE_MAX - 5)) ] && ok=0
      [ -n "$TEMP" ] && [ "$TEMP_MAX" -gt 0 ] 2>/dev/null && [ "$TEMP" -gt $((TEMP_MAX - 5)) ] && ok=0
      if [ "$ok" = 1 ]; then
        charge_autorisee 1
        rm -f "$MEM/charge_coupee"
        log "charge reprise ($CAP %, ${TEMP:-?} °C)"
      else
        charge_autorisee 0
        ETAT_CHARGE=$coupe
      fi
    fi
  fi

  # ------------------------------------------------------------ Processeur
  CPU=
  if [ "$(conf stabilite 1)" = 1 ]; then
    CPU=$(cpu_stabilite 1)
    [ -n "$CPU" ] && [ ! -f "$MEM/cpu_bride" ] && { touch "$MEM/cpu_bride"; log "mode stabilité : $CPU"; }
  elif [ -f "$MEM/cpu_bride" ]; then
    cpu_stabilite 0 >/dev/null
    rm -f "$MEM/cpu_bride"
    log "mode stabilité arrêté"
  fi

  # ------------------------------------------------------------ Écran éteint
  # Appliqué au premier tour après le démarrage puis seulement quand le réglage change
  # (« settings » est une commande lente : pas toutes les 30 s)
  EE=$(conf ecran_eteint 0)
  if [ "$EE" != "$(lire "$MEM/ecran_applique")" ]; then
    ecran_eteint "$EE"
    echo "$EE" > "$MEM/ecran_applique"
    if [ "$EE" = 0 ]; then log "affichage permanent et toucher pour réveiller coupés"; else log "fonctions écran éteint rendues"; fi
  fi

  # ------------------------------------------------------------ Relance de RideDash
  if [ "$(conf relance 1)" = 1 ] && pm path "$PKG" >/dev/null 2>&1 && [ -z "$(pidof "$PKG" 2>/dev/null)" ]; then
    # Au plus 5 relances en 10 minutes (si l'appli plante en boucle, on n'insiste pas)
    touch "$MEM/relances"
    while read -r t; do [ -n "$t" ] && [ $((NOW - t)) -lt 600 ] && echo "$t"; done < "$MEM/relances" > "$MEM/relances.tmp"
    mv "$MEM/relances.tmp" "$MEM/relances"
    if [ "$(wc -l < "$MEM/relances")" -lt 5 ]; then
      am start -n "$PKG/.MainActivity" >/dev/null 2>&1
      echo "$NOW" >> "$MEM/relances"
      echo $(($(lire "$MEM/relances_total" || echo 0) + 1)) > "$MEM/relances_total"
      log "RideDash relancé"
    fi
  fi

  echo "$NOW" > "$MEM/vivant"
  exporter
}

# État lu par l'application (fichier créé par elle : il garde son propriétaire)
exporter() {
  [ -f "$APPDIR/etat.json" ] || return 0
  hist=
  if [ -f "$MEM/historique" ]; then
    hist=$(while IFS='|' read -r t r d; do
      [ -n "$t" ] && printf '{"t":%s,"raison":"%s","detail":"%s"},' "$t" "$(esc "$r")" "$(esc "$d")"
    done < "$MEM/historique")
    hist=${hist%,}
  fi
  cpu=
  for c in $CPU; do
    cpu="$cpu{\"groupe\":\"${c%%:*}\",\"limite\":$(echo "$c" | cut -d: -f2),\"max\":${c##*:}},"
  done
  cpu=${cpu%,}
  {
    printf '{"module":"%s","maj":%s,"demarrage":%s,"raison":"%s",' \
      "$(esc "$(grep -m 1 '^version=' "$MODDIR/module.prop" | cut -d= -f2)")" "$NOW" \
      "$(lire "$MEM/demarrage" || echo 0)" "$(esc "$(lire "$MEM/raison")")"
    printf '"redemarrages":[%s],' "$hist"
    printf '"batterie":{"pct":%s,"temp":%s,"charge":"%s","commande":"%s"},' \
      "${CAP:-null}" "${TEMP:-null}" "$ETAT_CHARGE" "$NOEUD"
    printf '"cpu":[%s],"panic":%s,"relances":%s,' "$cpu" "$(lire "$PROC/sys/kernel/panic" || echo null)" "$(lire "$MEM/relances_total" || echo 0)"
    printf '"ecran":%s,' "$(lire "$MEM/ecran_applique" || echo null)"
    printf '"lineage":"%s"}\n' "$(esc "$(getprop ro.lineage.version)")"
  } > "$MEM/etat.json"
  cat "$MEM/etat.json" > "$APPDIR/etat.json" 2>/dev/null
  # Dernier rapport de plantage, à partager depuis l'appli
  if [ -f "$APPDIR/rapport.txt" ]; then
    last=$(ls -1t "$MEM/rapports"/*.txt 2>/dev/null | head -n 1)
    [ -n "$last" ] && cat "$last" > "$APPDIR/rapport.txt" 2>/dev/null
  fi
}

if [ "$1" = "--une-fois" ]; then
  tour
  exit 0
fi

# Un seul gardien à la fois
old=$(lire "$MEM/gardien.pid")
[ -n "$old" ] && [ -d "/proc/$old" ] && grep -q gardien "/proc/$old/cmdline" 2>/dev/null && exit 0
echo $$ > "$MEM/gardien.pid"
log "gardien démarré"
while true; do
  tour
  sleep 30
done
