#!/system/bin/sh
# RideDash Système : protection contre les boucles de démarrage.
# Exécuté par Magisk très tôt, avant le démarrage d'Android (doit rester rapide : pas d'attente).
#
# - Chaque démarrage est compté ; service.sh remet le compteur à zéro une fois Android démarré.
#   Si Android n'a pas fini de démarrer 3 fois de suite, le module se désactive lui-même
#   (fichier « disable », lu par Magisk au démarrage suivant) : le téléphone redémarre alors
#   sans RideDash Système. Il se réactive dans l'application Magisk.
# - Le dernier message du noyau de chaque essai raté est gardé, pour comprendre la cause.
# - Mode stabilité appliqué dès maintenant : le démarrage est le plus gros pic de charge du
#   processeur, celui qui fait le plus souvent lâcher une batterie fatiguée.

MODDIR=${0%/*}
. "$MODDIR/commun.sh"
B=$MEM/boucle
mkdir -p "$B"

# Le module avait été désactivé puis l'utilisateur l'a réactivé dans Magisk : on repart de zéro
if [ -f "$B/desactive" ]; then
  rm -f "$B/desactive" "$B"/essai-*.txt
  echo 0 > "$B/essais"
fi

n=$(lire "$B/essais")
case "$n" in ''|*[!0-9]*) n=0 ;; esac

# n démarrages commencés sans arriver au bout : on garde la trace du noyau du dernier
if [ "$n" -ge 1 ]; then
  for f in "$SYS"/fs/pstore/dmesg-ramoops-* "$SYS"/fs/pstore/console-ramoops*; do
    [ -f "$f" ] && tail -n 200 "$f" > "$B/essai-$n-${f##*/}.txt" 2>/dev/null
  done
fi

n=$((n + 1))
echo "$n" > "$B/essais"

[ "$(conf stabilite 1)" = 1 ] && cpu_stabilite 1 >/dev/null 2>&1

if [ "$n" -gt 3 ]; then
  rates=$((n - 1))
  touch "$MODDIR/disable"
  touch "$B/desactive"
  detail=$(cat "$B"/essai-*.txt 2>/dev/null | grep -a -m 1 -E 'Kernel panic|Unable to handle kernel|Internal error:|BUG:|watchdog|Watchdog bark|SError|Fatal exception' | sed 's/^\[[^]]*\] *//')
  echo "$(date +%s)|bootloop|$(esc "$rates démarrages inachevés : module désactivé. $detail")" >> "$MEM/historique"
fi
exit 0
