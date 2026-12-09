# Installation de RideDash Système depuis l'application Magisk.
# (Exécuté par l'installateur de Magisk : $API, $MODPATH, ui_print, abort, set_perm_recursive.)

ui_print " "
ui_print "  RideDash Système"
ui_print "  Tableau de bord VESC dédié"
ui_print " "
ui_print "- Appareil : $(getprop ro.product.model), Android $(getprop ro.build.version.release)"
[ -n "$(getprop ro.lineage.version)" ] && ui_print "- LineageOS $(getprop ro.lineage.version)"
case "$(getprop ro.product.device) $(getprop ro.product.name) $(getprop ro.product.model)" in
  *Z01R*|*ZS620KL*) ui_print "- Zenfone 5Z détecté" ;;
esac
[ "$API" -lt 24 ] && abort "! Android 7.0 ou plus récent est nécessaire."

set_perm_recursive "$MODPATH" 0 0 0755 0644
for f in service.sh post-fs-data.sh gardien.sh commun.sh uninstall.sh; do set_perm "$MODPATH/$f" 0 0 0755; done

ui_print "- RideDash installé comme application système"
ui_print "- Animation de démarrage RideDash"
ui_print "- Au prochain démarrage : RideDash devient l'écran"
ui_print "  d'accueil, Bluetooth autorisé, écran allumé en charge."
ui_print "- Anti-plantage : cause de chaque redémarrage notée,"
ui_print "  RideDash relancé s'il se ferme, charge limitée à 80 %"
ui_print "  et coupée si la batterie chauffe, processeur bridé."
ui_print "- Anti boot loop : après 3 démarrages ratés de suite,"
ui_print "  le module se désactive tout seul (réactivable dans Magisk)."
ui_print "  Réglable dans RideDash > Kiosque et écran > Système."
