#!/bin/sh
# Assemble le module Magisk « RideDash Système » (ridedash-systeme.zip).
# Usage : scripts/build-systeme.sh <ridedash.apk> <version> <versionCode> <sortie.zip> [updateJson]
#   ex. : scripts/build-systeme.sh ridedash.apk 1.0.9 9 ridedash-systeme.zip
# updateJson : adresse du fichier de mise à jour ; l'application Magisk y vérifie toute seule
# s'il existe une version plus récente du module et propose de l'installer.
set -eu

APK=$1
VERSION=$2
CODE=$3
OUT=$4
UPDATE_JSON=${5:-}

[ -f "$APK" ] || { echo "APK introuvable : $APK" >&2; exit 1; }
case "$CODE" in ''|*[!0-9]*) echo "versionCode invalide : $CODE" >&2; exit 1 ;; esac

ROOT=$(cd "$(dirname "$0")/.." && pwd)
case "$OUT" in /*) ;; *) OUT=$(pwd)/$OUT ;; esac
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

cp -R "$ROOT/systeme/." "$WORK/"
rm -f "$WORK/ridedash.log" "$WORK"/.premier-demarrage "$WORK"/.ecran-avant

# Application système (Magisk la monte dans /system/app, sans toucher la partition)
mkdir -p "$WORK/system/app/RideDash"
cp "$APK" "$WORK/system/app/RideDash/RideDash.apk"

# Animation de démarrage : Android la cherche dans /product/media puis /system/media
mkdir -p "$WORK/system/product/media"
cp "$WORK/system/media/bootanimation.zip" "$WORK/system/product/media/bootanimation.zip"

sed -i "s/^version=.*/version=v$VERSION/; s/^versionCode=.*/versionCode=$CODE/" "$WORK/module.prop"
[ -n "$UPDATE_JSON" ] && echo "updateJson=$UPDATE_JSON" >> "$WORK/module.prop"

chmod 0755 "$WORK/META-INF/com/google/android/update-binary" "$WORK/service.sh" "$WORK/uninstall.sh" "$WORK/gardien.sh" "$WORK/commun.sh" "$WORK/post-fs-data.sh"
rm -f "$OUT"
# (l'archive interne bootanimation.zip reste non compressée une fois extraite)
(cd "$WORK" && zip -r -9 -X -q "$OUT" META-INF module.prop customize.sh service.sh post-fs-data.sh gardien.sh commun.sh uninstall.sh system)
echo "$OUT ($(($(wc -c < "$OUT") / 1024)) Ko)"
