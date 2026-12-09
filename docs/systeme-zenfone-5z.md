# RideDash Système : un téléphone dédié au véhicule (Asus Zenfone 5Z)

**RideDash Système** transforme un téléphone rooté, par exemple un **Asus Zenfone 5Z (ZS620KL)** avec TWRP, sous Android d'origine ou **LineageOS**, en **tableau de bord VESC dédié** : le téléphone démarre sur une animation RideDash, s'ouvre directement sur le compteur et se connecte tout seul au contrôleur.

<p align="center"><img src="systeme-animation.png" width="600" alt="Animation de démarrage RideDash"></p>

📦 **[Télécharger ridedash-systeme.zip](https://github.com/LIPMO/Custom-vesc/releases/latest/download/ridedash-systeme.zip)** (toujours la dernière version)

## Ce que fait le module

| | |
|---|---|
| 📱 **Application système** | RideDash est intégré au système : il ne peut pas être désinstallé par erreur et démarre avec le téléphone. Pas besoin d'installer l'APK avant. |
| 🏠 **Écran d'accueil** | Le téléphone s'allume directement sur RideDash (plus de bureau Asus). Le bouton Accueil ramène au compteur. |
| 🔵 **Connexion automatique** | Le dernier contrôleur utilisé est reconnecté dès qu'il est allumé, sans rien toucher. Si la liaison coupe, RideDash réessaie toutes les 10 secondes. |
| 🎬 **Animation de démarrage** | Le compteur RideDash remplace l'animation Asus. |
| ✅ **Autorisations** | Bluetooth et localisation (GPS des trajets) accordés d'office, Bluetooth activé à chaque démarrage. |
| 🔋 **Pas de mise en veille** | RideDash est exclu de l'optimisation de batterie : Android ne coupe pas la connexion. |
| 💡 **Écran allumé en charge** | Tant que le téléphone est branché (USB du véhicule), l'écran reste allumé. |
| 🩺 **Cause des redémarrages** | À chaque redémarrage imprévu (plantage du noyau, téléphone figé, batterie vide, surchauffe), la cause et le dernier message du noyau sont notés. RideDash vous prévient à l'ouverture et garde les 10 derniers, avec un rapport complet à partager. |
| ♻️ **Redémarrage automatique** | Après un plantage du noyau, le téléphone redémarre tout seul en 5 s au lieu de rester figé sur un écran noir. Le trajet en cours est repris. |
| 🔁 **RideDash relancé** | S'il se ferme ou plante, il est rouvert dans les 30 secondes (au plus 5 fois en 10 minutes). |
| 🔋 **Batterie protégée** | Charge limitée à 80 % (reprise à 75 %) et coupée au-dessus de 45 °C : un téléphone branché en permanence sur un véhicule garde sa batterie à 100 % et au chaud, elle gonfle et provoque des redémarrages. |
| 🧊 **Mode stabilité** | Gros cœurs du processeur limités à 75 % de leur vitesse (2,1 GHz au lieu de 2,8 sur le 5Z), **dès le début du démarrage** : moins de chaleur et de pics de courant. Sur les noyaux Qualcomm, la limite est aussi posée dans le noyau (msm_performance) : la gestion d'énergie de LineageOS 22.2, qui pousse les gros cœurs à 2,8 GHz au lancement des applis depuis septembre 2026, ne peut plus la lever. RideDash n'en a pas besoin pour rester fluide. |
| 🌙 **Écran éteint sans risque** | L'affichage permanent (Always-on display) et le toucher pour réveiller sont coupés : ces fonctions de l'écran éteint sont liées aux plantages du noyau sur le 5Z. Vos réglages d'avant sont gardés et remis si vous décochez l'option ou désinstallez le module. |
| 🛟 **Anti boot loop** | Si Android n'arrive pas au bout du démarrage 3 fois de suite, le module se désactive tout seul : le téléphone redémarre comme avant le module. La trace du noyau de chaque essai raté est gardée et affichée dans l'écran Système. Réactivation dans Magisk → Modules. |

Tous ces réglages se changent dans **RideDash → Plus → Kiosque et écran → Système**, qui affiche aussi l'état du module (batterie, température, processeur, plantages).

## Zenfone 5Z qui plante ou redémarre tout seul

Ce téléphone a souvent des redémarrages imprévus, même sous Android d'origine. Les causes les plus fréquentes, de la plus probable à la moins probable :

**Il se fige une dizaine de secondes, puis redémarre** : c'est le chien de garde du processeur Qualcomm (il force le redémarrage après environ 11 s sans réponse du noyau). Un cœur du processeur est resté bloqué : tension trop faible (batterie), fréquence trop haute pour une puce vieillissante, ou pilote bloqué. Gardez le **mode stabilité** actif et partagez le rapport : la ligne « Watchdog bark » et celles qui suivent montrent le cœur et la fonction bloqués.

1. **Batterie fatiguée ou gonflée** : quand le processeur accélère, la tension s'effondre et le téléphone redémarre (souvent sans message, ou « watchdog »). Vérifiez que l'arrière n'est pas bombé. Le **mode stabilité** et la **limite de charge** réduisent nettement ce problème ; une batterie neuve le règle.
2. **Chaleur** : téléphone en plein soleil, en charge, derrière une vitre. La coupure de charge à 45 °C aide ; évitez le soleil direct.
3. **Gestes écran éteint (LineageOS)** : sur le fil XDA de LineageOS pour le 5Z, le développeur relie les kernel panics au « double tap pour réveiller » puis aux **gestes écran éteint** (dessiner une lettre…), retirés dans LineageOS 22. Désactivez *Toucher pour réveiller* et les gestes écran éteint, et passez à LineageOS 22 si vous êtes sur une version plus ancienne.
4. **Logiciel** : un noyau ou une version de LineageOS instable. Le rapport de plantage (Système → Partager le dernier rapport) montre la fonction du noyau en cause : joignez-le à un signalement de bogue LineageOS si la même ligne revient à chaque fois.
5. **Mémoire de stockage abîmée** (plus rare) : plantages aléatoires avec des messages « mmc », « ufs » ou « I/O error » dans le rapport.

Sous LineageOS, **Paramètres → Batterie → Contrôle de la charge** fait la même chose que la limite de charge du module si votre version le propose : activez l'un ou l'autre, pas les deux.

**Ce qui n'est pas touché** : la partition système (le module est *systemless* : Magisk superpose les fichiers au démarrage), vos données, le reste d'Android. Tout s'enlève en un clic depuis Magisk.

> **Pourquoi pas une ROM complète ?** Compiler un Android sur mesure (LineageOS…) pour le Zenfone 5Z demande des centaines de Go de sources, des heures de compilation, et apporte des risques réels (redémarrages en boucle, modem, caméra, mises à jour de sécurité). Pour un tableau de bord, un module Magisk donne le même résultat à l'usage, garde l'Android d'Asus qui fonctionne, et se retire sans rien casser.

## Ce qu'il faut

- Le téléphone avec le **bootloader déverrouillé** et **TWRP** installé (c'est votre cas).
- **Magisk** 20.4 ou plus récent (installation expliquée à l'étape 1).
- La batterie chargée à plus de 50 %, un câble USB et un ordinateur ou une carte micro-SD pour copier les fichiers.

## Étape 0 : sauvegarde TWRP (obligatoire)

1. Éteignez le téléphone, puis maintenez **Volume +** et **Marche/Arrêt** : le menu du bootloader s'affiche. Choisissez **Recovery mode** avec les touches de volume et validez avec Marche/Arrêt.
2. Si TWRP demande un mot de passe, entrez le **code de déverrouillage** du téléphone (pour accéder à vos données).
3. **Backup** → cochez **Boot**, **System** (ou System Image), **Vendor** et **Data** → choisissez la **carte micro-SD** comme stockage si vous en avez une → glissez pour sauvegarder.
4. Copiez le dossier `TWRP/BACKUPS` sur un ordinateur.

Avec cette sauvegarde, **Restore** remet le téléphone exactement comme avant, quoi qu'il arrive.

## Étape 1 : installer Magisk (si ce n'est pas déjà fait)

Si l'application **Magisk** est déjà sur le téléphone et indique une version installée, passez à l'étape 2.

1. Téléchargez le dernier **Magisk-vXX.X.apk** sur la page officielle : <https://github.com/topjohnwu/Magisk/releases>.
2. Copiez-le sur le téléphone et **renommez-le** en `Magisk-vXX.X.zip`.
3. Dans TWRP : **Install** → choisissez le fichier `.zip` → glissez pour flasher.
4. **Reboot System**. Ouvrez l'application **Magisk** (si l'icône n'apparaît pas, installez le fichier `.apk` normalement). Acceptez si elle demande de finir l'installation et de redémarrer.

## Étape 2 : installer RideDash Système

Copiez `ridedash-systeme.zip` sur le téléphone, puis au choix :

**A. Depuis l'application Magisk** (le plus simple)
1. Magisk → onglet **Modules** → **Installer depuis le stockage**.
2. Choisissez `ridedash-systeme.zip`, attendez « Terminé » puis touchez **Redémarrer**.

**B. Depuis TWRP**
1. **Install** → choisissez `ridedash-systeme.zip` → glissez pour flasher.
2. **Reboot System**.

Si RideDash était déjà installé (APK), vos réglages, modes et trajets sont conservés : c'est la même application, signée avec la même clé.

## Étape 3 : premier démarrage

1. L'animation RideDash s'affiche pendant le démarrage.
2. Une dizaine de secondes après l'arrivée d'Android, **RideDash s'ouvre comme écran d'accueil**.
3. **L'assistant de configuration** s'ouvre : il détecte le module (et la version de LineageOS), règle le véhicule, la batterie, la connexion, le mode tableau de bord et l'anti-plantage. Les étapes 4 à 7 ci-dessous sont faites par l'assistant ; elles restent utiles pour changer un réglage plus tard.
4. Touchez **Connecter → Bluetooth** et choisissez votre contrôleur **une seule fois**. Ensuite, la connexion est automatique à chaque démarrage.
5. Dans **Plus → Kiosque et écran → Mode tableau de bord** :
   - **Connexion automatique** (activée par défaut) ;
   - **Démarrer en mode conduite** : compteur plein écran dès l'ouverture ;
   - **Écran toujours allumé** : même sans connexion ni charge ;
   - **Orientation** : *Paysage (support guidon)* pour un téléphone posé en travers ;
   - **Autres applis** ouvre l'ancien bureau Asus (pour lancer une autre appli), **Réglages Android** ouvre les paramètres.
6. Toujours dans **Kiosque et écran**, pour un vrai tableau de bord d'origine :
   - **Définir un code** (4 à 8 chiffres) : réglages, sortie du kiosque, déverrouillage et alarme protégés ;
   - **Bloquer le téléphone sur RideDash** : boutons Accueil et Applis récentes inactifs (épinglage d'Android ; si rien ne se passe, activez « Épinglage d'application » dans Paramètres → Sécurité) ;
   - **Plein écran permanent**, **Allumer l'écran au branchement**, **Par-dessus l'écran de verrouillage** ;
   - **Luminosité** 100 % (plein soleil), **Atténuer à l'arrêt**, **Économiseur d'écran** ;
   - **Alarme antivol** et **Annonces vocales**.
7. Dans **Réglages → Affichage → Écran du mode conduite** : **Cross** (conseillé en paysage), **Minimal** ou **Classique**.

> Code oublié : Paramètres Android → Applications → RideDash → Stockage → **Effacer les données** (tous les réglages et trajets sont remis à zéro ; faites une sauvegarde avant).

Conseils pour un téléphone fixé sur le véhicule :
- **Paramètres → Sécurité → Verrouillage de l'écran : Aucun**, pour arriver directement sur le compteur.
- Sans carte SIM, le **mode avion** avec le Bluetooth (et le GPS) activés économise la batterie.
- Évitez le plein soleil derrière une vitre ou un pare-brise : un téléphone en charge chauffe vite.

## Revenir au bureau Asus

- RideDash → **Plus → Kiosque et écran → Choisir l'écran d'accueil** → choisissez le lanceur Asus (désactivez d'abord « Bloquer le téléphone sur RideDash ») ;
- ou **Paramètres Android → Applications → Applications par défaut → Application d'accueil**.

Le module reste installé (application système, animation, autorisations) ; vous pouvez remettre RideDash en écran d'accueil de la même façon.

## Mettre à jour

**Automatique** : l'application Magisk vérifie toute seule s'il existe une nouvelle version du module. Ouvrez **Magisk → Modules** : un bouton **Mettre à jour** apparaît sur RideDash Système ; touchez-le puis **Redémarrer**. L'application, l'animation et les scripts anti-plantage sont mis à jour d'un coup, vos réglages et trajets sont gardés.

À la main :
- Installez simplement le nouveau **ridedash.apk** par-dessus : il met à jour l'application système ;
- ou installez le nouveau **ridedash-systeme.zip** depuis Magisk (étape 2), ce qui met aussi à jour l'animation et les scripts.

## Désinstaller

**Depuis Magisk** : onglet **Modules** → **RideDash Système** → **Supprimer** → **Redémarrer**. Au démarrage suivant, l'animation d'origine revient, la charge et le processeur retrouvent leur fonctionnement normal, l'historique des plantages est effacé, le réglage d'écran en charge reprend sa valeur d'avant et le bureau Asus redevient l'écran d'accueil. Si RideDash avait aussi été installé en APK (avant le module, ou en mise à jour après), il reste comme application normale, éventuellement toujours écran d'accueil : choisissez le bureau Asus (voir plus haut) ou désinstallez-le comme les autres applis.

**Depuis TWRP** : **Advanced → Terminal**, puis :

```sh
touch /data/adb/modules/ridedash_systeme/remove
```

et **Reboot System** : Magisk retire le module proprement au démarrage. (Supprimer le dossier `/data/adb/modules/ridedash_systeme` avec le gestionnaire de fichiers de TWRP marche aussi, sans remettre l'ancien réglage d'écran en charge.)

## En cas de problème

**Le téléphone ne démarre plus (boot loop)**

Le module se désactive déjà tout seul après 3 démarrages ratés. Si la boucle continue, ce n'est probablement pas lui. Dans l'ordre :

1. **Mode sans échec** (le plus simple, sans PC ni TWRP) : téléphone éteint, allumez-le et **maintenez Volume bas** dès que le logo apparaît, jusqu'à la fin du démarrage. Magisk désactive alors **tous** les modules. Une fois démarré, redémarrez normalement, ouvrez **Magisk → Modules** et réactivez-les un par un pour trouver le coupable.
2. **Zip de secours dans TWRP** : téléchargez [ridedash-secours.zip](https://github.com/LIPMO/Custom-vesc/releases/latest/download/ridedash-secours.zip), copiez-le sur le téléphone (ou `adb push`), puis **TWRP → Install**. Il désactive tous les modules Magisk (rien n'est supprimé) et enregistre la **cause du plantage** dans la mémoire interne : `RideDash-boot-loop-<date>.txt`. C'est le seul moyen de connaître la cause si Android ne démarre jamais.
3. **Avec un PC** (débogage USB déjà autorisé) : `adb wait-for-device shell magisk --remove-modules` pendant le démarrage supprime tous les modules et redémarre.
4. **Batterie** : si la boucle s'arrête quand le téléphone est **branché** et reprend dès qu'il est débranché, c'est la batterie (cas très fréquent sur les 5Z). Laissez-le démarrer sur le chargeur et prévoyez une batterie neuve ; si l'arrière est bombé, ne le chargez plus.
5. Toujours en boucle avec tous les modules coupés : **Restore** de la sauvegarde de l'étape 0 dans TWRP, ou réinstallation de la ROM.

**RideDash ne devient pas l'écran d'accueil** : choisissez-le dans RideDash → Plus → Kiosque et écran → Choisir l'écran d'accueil.

**L'animation Asus s'affiche toujours** : certaines versions du système rangent l'animation dans un autre emplacement (`/oem`). Le reste du module fonctionne normalement.

**Journal** : chaque démarrage écrit ce qui a été fait dans `/data/adb/modules/ridedash_systeme/ridedash.log` (lisible avec le gestionnaire de fichiers de TWRP ou une appli de fichiers root). Joignez-le si vous signalez un problème dans les [issues GitHub](https://github.com/LIPMO/Custom-vesc/issues).

## Compatibilité

Le module a été préparé pour le Zenfone 5Z (Android d'origine ou LineageOS) mais fonctionne sur **tout téléphone Android 7 ou plus récent avec Magisk 20.4+**. La limite de charge demande un noyau qui expose la commande de charge (`battery_charging_enabled`, `charging_enabled` ou `input_suspend`, présente sur les Qualcomm comme le 5Z) ; sinon l'écran Système l'indique et le reste fonctionne. L'installation (TWRP et Magisk) et les scripts de démarrage sont vérifiés automatiquement à chaque compilation (`tests/systeme.test.mjs`), mais **pas encore sur un vrai Zenfone 5Z** : faites bien la sauvegarde de l'étape 0.

Sans root, l'APK seul offre déjà le **mode tableau de bord et le kiosque** (connexion automatique, écran d'accueil, code, téléphone bloqué, réveil au branchement, luminosité, alarme, voix) : seules l'application système, l'animation de démarrage et les autorisations automatiques demandent le module.

## Contenu du module

```
module.prop                         identité du module (ridedash_systeme)
customize.sh                        installation depuis Magisk
META-INF/…/update-binary            installation depuis TWRP ou Magisk
service.sh                          à chaque démarrage : cause du redémarrage, autorisations,
                                    Bluetooth, batterie ; au premier : écran d'accueil, écran en charge
gardien.sh                          toutes les 30 s : relance de RideDash, limite de charge,
                                    mode stabilité, état envoyé à l'appli
post-fs-data.sh                     tout début du démarrage : anti boot loop, mode stabilité
commun.sh                           fonctions partagées (batterie, processeur)
uninstall.sh                        à la suppression : remet l'ancien réglage d'écran
system/app/RideDash/RideDash.apk    l'application (ajoutée à la compilation)
system/media/bootanimation.zip      animation de démarrage (scripts/bootanimation.cjs)
```

Le module est assemblé par `scripts/build-systeme.sh` à chaque compilation GitHub Actions et publié avec l'APK dans les [versions](https://github.com/LIPMO/Custom-vesc/releases).
