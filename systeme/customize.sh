# Installation de RideDash Système depuis l'application Magisk.
# (Exécuté par l'installateur de Magisk : $API, $MODPATH, ui_print, abort, set_perm_recursive.)

ui_print " "
ui_print "  RideDash Système"
ui_print "  Tableau de bord VESC dédié"
ui_print " "
ui_print "- Appareil : $(getprop ro.product.model), Android $(getprop ro.build.version.release)"
case "$(getprop ro.product.device) $(getprop ro.product.name) $(getprop ro.product.model)" in
  *Z01R*|*ZS620KL*) ui_print "- Zenfone 5Z détecté" ;;
esac
[ "$API" -lt 24 ] && abort "! Android 7.0 ou plus récent est nécessaire."

set_perm_recursive "$MODPATH" 0 0 0755 0644
set_perm "$MODPATH/service.sh" 0 0 0755
set_perm "$MODPATH/uninstall.sh" 0 0 0755

ui_print "- RideDash installé comme application système"
ui_print "- Animation de démarrage RideDash"
ui_print "- Au prochain démarrage : RideDash devient l'écran"
ui_print "  d'accueil, Bluetooth autorisé, écran allumé en charge."
