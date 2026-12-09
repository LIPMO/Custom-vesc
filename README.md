# RideDash

**RideDash** (anciennement Custom VESC) est une application pour les contrôleurs **VESC®** et leurs dérivés modifiés (trottinettes, skates, vélos, véhicules perso). Elle se connecte en **Bluetooth** (ou en **USB** sur ordinateur) et parle directement le protocole du firmware VESC. Elle existe en **APK Android** et en application web (PWA, fonctionne hors ligne), avec les mêmes fonctions.

<p align="center">
  <img src="docs/capture-tableau-de-bord.png" width="260" alt="Tableau de bord">
  <img src="docs/capture-modes.png" width="260" alt="Modes de conduite">
  <img src="docs/capture-temps-reel.png" width="260" alt="Graphiques temps réel">
</p>

<p align="center">
  <img src="docs/photos/10-ecran-cross.png" width="640" alt="Écran Cross du mode conduite">
</p>

Plus de captures dans [`docs/photos`](docs/photos).

## Fonctionnalités

**Assistant de premier démarrage**
- À la première ouverture, un assistant guide la configuration en quelques écrans : type de véhicule (roue, moteur et batterie préremplis), batterie (tension du pack, capacité, limite de charge), connexion au contrôleur, téléphone dédié ou non, anti-plantage du module Système, détection de chute, puis un résumé.
- On peut le passer, revenir en arrière, restaurer une sauvegarde à la place, et le relancer plus tard dans **Réglages → Assistant de configuration**.

**Conduite**
- Compteur de vitesse avec arc de puissance et repère de limite du mode actif.
- **Modes de vitesse** (Éco, Normal, Sport, Illimité + modes personnalisés), activables d'un geste, même en roulant. Chaque mode règle :
  - la vitesse max (et la vitesse en marche arrière),
  - l'accélération (% du courant moteur max),
  - le freinage régénératif (% du courant de frein max),
  - la puissance max (W),
  - en avancé : rapport cyclique max et limites de courant batterie.
- **Puissance réglable en roulant**, comme sur les motos électriques tout-terrain : de 10 à 100 % par pas de 10, frein régénératif de 0 à 100 %, et **∞ Illimité** (toutes les limites retirées, après confirmation). Le réglage s'applique par-dessus le mode actif.
- **Verrouillage** : coupe l'accélérateur, avec **code** facultatif pour déverrouiller. La roue reste libre (on peut pousser le véhicule) et le frein moteur n'est pas utilisé. Le verrou dure tant que le contrôleur reste allumé ; il est réappliqué à chaque reconnexion du téléphone.
- **Boutons physiques** : touches volume du téléphone ou télécommande Bluetooth au guidon (déclencheur photo, télécommande multimédia ou de présentation). Appui court et appui long, une action au choix par touche : puissance ± 10 %, mode suivant / précédent, verrouiller, écran de conduite, annonce vocale de la vitesse, de la batterie et de l'autonomie, bip d'avertissement.
- **Mode conduite** plein écran, trois écrans au choix :
  - **Cross** : vitesse géante, barre de puissance à segments, kW, puissance et frein en grand avec boutons − / + / ∞, mode précédent / suivant (ou glisser sur la vitesse), horloge, et jusqu'à **6 cases au choix** (températures, autonomie, trajet, tension, **inclinaison**, **force G**, courant, conso, moyenne, max, durée, énergie, dénivelé, odomètre, heure) ;
  - **Minimal** : la vitesse seule, lisible de loin ;
  - **Classique** : compteur à aiguille.
- **Miroir (affichage tête haute)** : image inversée à lire en reflet sur un pare-brise.
- **Inclinaison en virage et force G** : le gyroscope du téléphone et la vitesse du VESC donnent l'angle (sin(angle) = v·ω/g), quelle que soit la façon dont le téléphone est fixé ; accélération et freinage d'après la vitesse du VESC. Records par trajet.
- **Thème automatique jour / nuit** selon la lumière ambiante (capteur du téléphone dans l'APK) et **mode plein soleil** : fond blanc, chiffres noirs très épais, luminosité au maximum.
- Batterie en % (Li-ion, LiFePO4, LiPo) avec compensation de la chute de tension, **autonomie** calculée avec la **consommation apprise** sur vos trajets précédents (Wh/km mis à jour à chaque trajet), et **alerte retour** quand la batterie couvre à peine le chemin déjà parcouru.
- **Détection de la recharge et temps restant** : à l'arrêt, si la tension de la batterie monte, l'appli sait que le chargeur est branché. Elle affiche le niveau, le **temps restant** et l'heure de fin (carte sur le tableau de bord, « ⚡ 3 h 10 » sur l'écran Cross), annonce le temps à voix haute et prévient quand la charge visée (80, 90 ou 100 %) est atteinte ou quand le chargeur est débranché. Indiquez le courant du chargeur (ex. 10 A) dans Réglages → Batterie : le temps est alors exact dès la détection ; sinon il est estimé d'après la vitesse de remontée de la tension (juste au bout de 15 min environ). Le contrôleur doit rester allumé et connecté au téléphone pendant la charge.
- Courants, rapport cyclique, températures contrôleur et moteur (avec seuils colorés).
- **Temps de roulage restant** (« 2 h 01 ») d'après l'autonomie et votre vitesse moyenne, en case sur l'écran Cross.
- **Alerte de surchauffe anticipée** : si la température du moteur ou du contrôleur monte vite, l'appli prévient avant d'atteindre le seuil (« 80 °C dans 3 min environ »).
- **Annonce vocale tous les N km** (distance, batterie, autonomie), au choix.
- **Chrono au tour** : départ au point GPS actuel, chaque passage à moins de 15 m enregistre le temps du tour, meilleur tour et historique (page Performance).
- **Détection de chute** (facultative) : un choc violent suivi d'un arrêt ouvre un compte à rebours ; sans réponse, l'appli prépare un SMS avec votre position pour le contact choisi (il faut toucher Envoyer : Android n'autorise pas l'envoi sans vous) et propose de l'appeler.

**Suivi**
- **Trajets** enregistrés automatiquement : distance, durée, vitesses moyenne et max, énergie consommée et récupérée, Wh/km, températures max, courbes.
- Tracé **GPS** optionnel (activable sur la page Trajets) : carte colorée selon la vitesse, **dénivelé** positif et négatif, courbe d'altitude, export **GPX** complet (altitude, heure, vitesse) pour Strava ou Komoot, export **CSV**.
- Odomètre, totaux, record de vitesse.
- **Statistiques** : objectifs de distance par semaine et par mois avec barres de progression, graphique par semaine ou par mois, **records personnels** (plus long trajet, vitesse, dénivelé, meilleure conso…) annoncés à voix haute quand vous en battez un, **bilan de fin de trajet** (toast et voix).
- **Nom et note** sur chaque trajet, **score éco** (0 à 100), **coût** du trajet, **carte de tous les trajets** sur un seul écran, **export CSV de tout l'historique**.
- **Argent et CO₂ économisés** par rapport à une voiture (consommation, prix du carburant et de l'électricité réglables), **heures moteur**.
- **Résumé du jour** sur le tableau de bord : distance, temps en route, énergie, coût.

**Batterie et recharges** (nouvelle page)
- **Historique des recharges** (durée, % gagnés, courant moyen, coût), **cycles** équivalents, **coût aux 100 km** et total dépensé.
- **Santé de la batterie** : capacité estimée d'après vos trajets, comparée à la capacité réglée, et **résistance interne** mesurée en roulant (chute de tension sous fort courant), utilisable pour la compensation.

**Entretien** (nouvelle page)
- Rappels kilométriques : serrage de la visserie, freins, pneus, connectiques, roulements ; badge dans le menu quand un entretien est dû, journal de ce qui a été fait.
- **Où suis-je garé ?** : la position est notée quand le contrôleur s'éteint (si la trace GPS est active) ou d'un geste avec « Noter la position du véhicule ici », avec un lien vers la carte.
- **Graphiques temps réel** : vitesse, puissance, courants, tension, batterie, températures, rapport cyclique, ERPM (fenêtre 30 s / 1 min / 5 min, pause).

**Performance**
- **Chrono départ arrêté** : 0-25, 0-50 et 0-80 km/h (20/30/50 mph), 100 m et 201 m (⅛ mile) avec vitesse au passage, vitesse et puissance max, records et historique. Le chrono s'arme tout seul à l'arrêt et part au premier tour de roue.

**Téléphone dédié (kiosque, façon Fully Kiosk)**
- RideDash en **écran d'accueil**, **connexion automatique** au contrôleur, orientation fixe, démarrage en mode conduite.
- **Code d'accès** : réglages, sortie du kiosque, déverrouillage du véhicule et arrêt de l'alarme protégés.
- **Téléphone bloqué sur RideDash** (épinglage d'Android), **plein écran permanent**, **écran allumé au branchement** du véhicule, **par-dessus l'écran de verrouillage**.
- **Luminosité** fixe (plein soleil / nuit), **atténuation à l'arrêt**, **économiseur d'écran** (horloge) quand le contrôleur est éteint, **écran allumé pendant la charge**.
- **Alarme antivol** : véhicule verrouillé, armée après 5 s à l'arrêt ; si la roue tourne (ou si le téléphone est secoué), sirène, vibrations, volume au maximum et écran rouge clignotant.
- **Annonces vocales** : mode et puissance, batterie tous les 10 %, alertes, connexion, temps du chrono.

**Sécurité et diagnostic**
- **Alertes** : défaut contrôleur, surchauffe, batterie faible, bip de vitesse (son et vibration).
- **Journal des défauts** : chaque code (surtension, DRV, surintensité…) est expliqué en français, avec le contexte (vitesse, tension, courant, températures).
- **Diagnostic** : version firmware, matériel, UUID, statistiques de liaison, toutes les valeurs brutes.
- **Bus CAN** : détection des autres contrôleurs (bi-moteur), lecture de leurs valeurs, sommes des courants, modes appliqués à tous.
- **Terminal** VESC (`faults`, `hw_status`, `foc_state`…).
- **Test moteur** roue levée (bouton à maintenir, sens de rotation, courant réglable).
- **Calibration de la roue au GPS** : compare la vitesse GPS et la vitesse VESC et propose le bon diamètre.
- **Sauvegarde de la configuration du contrôleur** : copie exacte de la configuration moteur et des applis (accélérateur, UART…), automatique à la connexion une fois par mois, ou à la demande. Restauration en un geste, à l'arrêt, uniquement sur la même version de firmware (signature vérifiée), avec une copie de l'état actuel juste avant. Export et import en fichier.

**Autres**
- Mode **démo** avec un contrôleur simulé, pour découvrir l'appli sans matériel.
- km/h ou mph, °C ou °F, thème sombre, clair, automatique ou **coucher du soleil** (sombre de l'heure du coucher à celle du lever, calculées pour votre position).
- **Couleur d'accent** au choix (turquoise, bleu, vert, orange, rouge, violet, rose, jaune), **grands chiffres**, **double tape** sur la vitesse pour passer d'un écran de conduite à l'autre.
- **Vérification des mises à jour** : l'appli compare sa version à la dernière publiée sur GitHub et propose de télécharger l'APK.
- Nouvelles cases pour l'écran Cross : roulage restant, coût du trajet, heures moteur, résistance batterie.
- Sauvegarde et restauration de tout (réglages, modes, trajets) en un fichier JSON.

<p>
  <img src="docs/photos/16-inclinaison-force-g.png" alt="Écran Cross avec inclinaison et force G" width="49%">
  <img src="docs/photos/17-plein-soleil.png" alt="Mode plein soleil" width="49%">
</p>
<p>
  <img src="docs/photos/18-sauvegarde-config.png" alt="Sauvegarde de la configuration du contrôleur" width="60%">
  <img src="docs/photos/19-boutons.png" alt="Boutons physiques" width="25%">
</p>
<p>
  <img src="docs/photos/20-recharge-tableau.png" alt="Recharge détectée : temps restant sur le tableau de bord" width="25%">
  <img src="docs/photos/21-recharge-cross.png" alt="Recharge sur l'écran Cross" width="70%">
</p>
<p>
  <img src="docs/photos/22-systeme.png" alt="Module Système : redémarrages imprévus et anti-plantage" width="30%">
  <img src="docs/photos/23-trajets-stats.png" alt="Objectifs et statistiques des trajets" width="30%">
  <img src="docs/photos/26-batterie-recharges.png" alt="Batterie et recharges" width="30%">
</p>
<p>
  <img src="docs/photos/27-chrono-tour.png" alt="Chrono au tour" width="30%">
  <img src="docs/photos/28-entretien.png" alt="Entretien" width="30%">
  <img src="docs/photos/29-chute.png" alt="Détection de chute" width="30%">
</p>
<p>
  <img src="docs/photos/31-cases-cross.png" alt="Nouvelles cases de l'écran Cross" width="70%">
</p>
<p>
  <img src="docs/photos/32-assistant-bienvenue.png" alt="Assistant : bienvenue" width="24%">
  <img src="docs/photos/33-assistant-vehicule.png" alt="Assistant : choix du véhicule" width="24%">
  <img src="docs/photos/34-assistant-telephone.png" alt="Assistant : téléphone dédié" width="24%">
  <img src="docs/photos/35-assistant-resume.png" alt="Assistant : résumé" width="24%">
</p>

## Utiliser l'application

### APK Android

📱 **[Télécharger ridedash.apk](https://github.com/LIPMO/Custom-vesc/releases/latest/download/ridedash.apk)** (toujours la dernière version, aussi sur <https://lipmo.github.io/Custom-vesc/ridedash.apk>)

1. Ouvrez le lien sur le téléphone Android (Android 7 ou plus récent) et téléchargez le fichier.
2. Ouvrez-le. Si Android le demande, autorisez **l'installation d'applications inconnues** pour le navigateur ou l'appli Fichiers.
3. Au premier « Connecter → Bluetooth », acceptez l'autorisation **Appareils à proximité** (sur Android 11 et moins : **Localisation**, exigée par Android pour la recherche Bluetooth). Activez le Bluetooth si l'appli le propose.
4. Choisissez votre contrôleur dans la liste. Il est mémorisé et proposé en tête la fois suivante.

Dans l'APK, le Bluetooth passe par le module natif d'Android (la vue web des applis Android ne gère pas le Bluetooth web). L'écran reste allumé pendant la connexion, le bouton retour d'Android ferme les fenêtres et revient en arrière, le mode conduite masque les barres système, et les exports (CSV, GPX, sauvegarde) ouvrent le menu de partage (Drive, e-mail, Fichiers…). Pour mettre à jour, installez simplement le nouvel APK par-dessus : réglages, modes et trajets sont conservés.

> Vous aviez installé l'ancienne version « Custom VESC » ? RideDash est une nouvelle application à côté de l'ancienne : faites **Trajets → Sauvegarde** dans Custom VESC, installez RideDash, faites **Restaurer** avec le fichier, puis désinstallez Custom VESC.

L'APK est compilé par **GitHub Actions** à chaque envoi sur la branche par défaut et publié dans les [versions (releases)](https://github.com/LIPMO/Custom-vesc/releases) du dépôt.

**Google Play** : la version au format AAB, les images, les textes de la fiche et le guide pas à pas sont dans [`docs/play-store`](docs/play-store). Politique de confidentialité : <https://lipmo.github.io/Custom-vesc/confidentialite.html>.

### Téléphone dédié (Zenfone 5Z, TWRP, Magisk)

Pour un vieux téléphone fixé en permanence sur le véhicule : dans l'APK, **Plus → Kiosque et écran** fait de RideDash l'écran d'accueil (connexion automatique, orientation fixe) et un vrai kiosque : code d'accès, téléphone bloqué sur l'appli, écran allumé au branchement, luminosité, économiseur, alarme antivol et annonces vocales. Sur un téléphone rooté (par exemple un **Asus Zenfone 5Z** avec TWRP), le module Magisk **RideDash Système** va plus loin : application système, animation de démarrage RideDash, autorisations accordées d'office, pas de mise en veille par l'économiseur de batterie, et **anti-plantage** (cause de chaque redémarrage notée et affichée dans l'appli, redémarrage automatique après un plantage du noyau, RideDash relancé s'il se ferme, charge limitée à 80 % et coupée à chaud, mode stabilité du processeur, **anti boot loop** : le module se désactive tout seul après 3 démarrages ratés). Compatible Android d'origine et LineageOS. Téléphone en boot loop : flashez [ridedash-secours.zip](https://github.com/LIPMO/Custom-vesc/releases/latest/download/ridedash-secours.zip) dans TWRP (désactive les modules Magisk et enregistre la cause du plantage), voir le [guide](docs/systeme-zenfone-5z.md#en-cas-de-problème).

📦 **[Télécharger ridedash-systeme.zip](https://github.com/LIPMO/Custom-vesc/releases/latest/download/ridedash-systeme.zip)** · guide pas à pas : [`docs/systeme-zenfone-5z.md`](docs/systeme-zenfone-5z.md)

### En ligne (navigateur)

👉 **<https://lipmo.github.io/Custom-vesc/>**

Ouvrez ce lien dans **Chrome** (Android ou ordinateur), puis menu ⋮ → **Installer l'application** (ou **Ajouter à l'écran d'accueil**). L'appli s'ouvre alors en plein écran comme une appli normale et fonctionne hors ligne.

Le site est compilé et mis en ligne par **GitHub Actions** (`.github/workflows/pages.yml`) à chaque envoi sur la branche par défaut : tests, compilation, publication sur la branche `gh-pages` servie par GitHub Pages. Les téléphones qui ont installé l'appli proposent la mise à jour au lancement suivant.

### En local

```bash
python3 -m http.server 8080     # ou : npm start
```

Ouvrez ensuite <http://localhost:8080>. Pour démarrer directement en démo : <http://localhost:8080/?demo>.

> Le Bluetooth et l'USB ne fonctionnent que sur une page sécurisée : `https://` ou `localhost`.

### Compatibilité

| | Bluetooth | USB |
|---|---|---|
| **APK Android** (Android 7+) | ✅ | — |
| Android (Chrome, Edge, Opera, Samsung Internet) | ✅ | — |
| Windows / macOS / Linux (Chrome, Edge) | ✅ | ✅ |
| iPhone / iPad | ✅ avec le navigateur gratuit **Bluefy** (Safari ne gère pas le Bluetooth web) | — |
| Firefox | ❌ | ❌ |

Contrôleurs : tout ce qui tourne sous firmware VESC (VESC 4.x, 6.x, 75, Flipsky, Makerbase, Spintend, Trampa, ENNOID, VESC Express…), avec un module BLE VESC (NRF51/NRF52, VESC Express) ou en USB. Les modes de vitesse demandent un firmware récent (5.x / 6.x conseillé).

## Premiers réglages

L'assistant de premier démarrage fait tout ça pour vous. Pour régler à la main :

1. **Connexion** : touchez « Connecter » puis Bluetooth, USB (ordinateur) ou Démo. Fermez VESC Tool avant : une seule appli peut être connectée au module à la fois. Avec un module BLE externe, l'UART doit être actif dans VESC Tool (*App Settings → General → App to Use : UART* ou *PPM and UART*, 115 200 bauds).
2. **Réglages → Véhicule** : taille de roue, nombre de pôles moteur (souvent 30 pour un moteur moyeu de trottinette), rapport de réduction (1 pour un moteur moyeu). Vitesse, distance et limites des modes en dépendent.
3. **Réglages → Batterie** : nombre de cellules en série (13S = 48 V, 16S = 60 V, 20S = 72 V…), chimie, capacité.
4. Vérifiez la vitesse avec **Calibrer la roue avec le GPS**.

## Comment fonctionnent les modes de vitesse

L'appli envoie au contrôleur une **configuration moteur temporaire** (`COMM_SET_MCCONF_TEMP`), le même mécanisme que les profils de l'appli mobile VESC Tool :

| Réglage du mode | Paramètre VESC |
|---|---|
| Vitesse max / marche arrière | `l_max_erpm` / `l_min_erpm` (calculés depuis la roue, les pôles et le rapport) |
| Accélération | `l_current_max_scale` |
| Freinage | `l_current_min_scale` |
| Puissance max | `l_watt_max` |
| Rapport cyclique max | `l_max_duty` |
| Limites batterie | `l_in_current_max` / `l_in_current_min` |

- Par défaut, le mode **n'est pas écrit en mémoire flash** : au redémarrage, le VESC reprend sa configuration de base et l'appli réapplique le mode à la connexion. L'option « Mémoriser dans le contrôleur » rend le mode permanent (à utiliser à l'arrêt).
- « Sans limite » rétablit les limites par défaut du firmware (100 000 ERPM, 1,5 MW).
- Les courants de base (100 %) restent ceux réglés dans VESC Tool : l'appli ne fait pas la détection moteur et n'écrit pas la configuration complète.
- Pour un bi-moteur relié en CAN, l'option « Appliquer à tous les contrôleurs » transmet le mode à chacun.

> ⚠️ **Sécurité et loi.** Sur la voie publique, respectez la limite légale de votre pays (en France, 25 km/h pour une trottinette électrique). Les modes plus rapides sont réservés aux terrains privés. Le verrouillage est un frein à l'usage, pas un antivol : sans « Mémoriser », il disparaît si le contrôleur redémarre. Faites le test moteur uniquement roue levée.

## Structure du code

L'appli web n'a aucune dépendance ni compilation : des modules JavaScript natifs servis tels quels. L'APK embarque ces mêmes fichiers dans un projet Android [Capacitor](https://capacitorjs.com), avec le module Bluetooth natif `@capacitor-community/bluetooth-le`.

```
index.html              structure de toutes les pages
css/app.css             style (thèmes sombre et clair)
sw.js                   service worker (hors ligne)
js/
  app.js                démarrage, connexion, navigation, modes, verrou
  perf.js               chrono de performance (passages interpolés)
  voice.js              annonces vocales
  telemetry.js          boucle d'acquisition, grandeurs dérivées, autonomie
  trip.js               enregistrement des trajets
  modes.js              mode → configuration temporaire VESC
  alerts.js             alertes son / vibration
  battery.js, units.js  état de charge, conversions
  charge.js             détection de la recharge, temps restant
  store.js              réglages, modes, stockage (localStorage, IndexedDB)
  setup.js              assistant de premier démarrage (préréglages véhicule, étapes)
  gps.js                position (trace, calibration)
  motion.js             inclinaison (gyroscope + vitesse) et force G
  vesc/
    packet.js           trames VESC, CRC16, décodeur de flux
    buffer.js           lecture / écriture des types du firmware
    commands.js         identifiants et (dé)codage des commandes
    client.js           requêtes / réponses indépendantes du transport
    faults.js           codes défaut expliqués
    transports/         ble.js (Nordic UART), native-ble.js (Bluetooth natif de l'APK),
                        serial.js (Web Serial), demo.js (simulateur)
  ui/                   un module par écran + compteur, graphiques, recherche Bluetooth ;
                        ride.js (puissance), cross.js (écran Cross), kiosk.js (kiosque),
                        alarm.js (antivol), perf.js (chrono), backup.js (sauvegarde config),
                        buttons.js (boutons physiques), ambient.js (thème auto, plein soleil),
                        charge.js (affichage de la recharge), setup.js (assistant)
native/entry.js         pont vers les modules natifs (Bluetooth, partage, écran allumé…)
scripts/build-www.mjs   prépare www/ (appli + pont natif) pour l'APK
scripts/build-systeme.sh  assemble le module Magisk RideDash Système
scripts/build-secours.sh  assemble le zip de secours TWRP (boot loop)
systeme/                module Magisk (scripts, animation de démarrage)
secours/                zip de secours TWRP en cas de boot loop
capacitor.config.json   configuration de l'appli Android
android/                projet Android (Gradle)
tests/                  tests du protocole, de la logique, du Bluetooth natif et du module (node --test)
```

### Compiler l'APK soi-même

Il faut Node 22, le JDK 21 et le SDK Android (Android Studio) :

```bash
npm ci
npm run android                        # prépare www/ et synchronise le projet Android
cd android && ./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
```

L'APK est signé avec la clé du dépôt (`android/app/custom-vesc.keystore`), pour que chaque version s'installe par-dessus la précédente. Cette clé étant publique, n'importe qui peut signer un APK avec : installez l'APK uniquement depuis ce dépôt. Pour une clé privée, ajoutez dans les secrets GitHub du dépôt `ANDROID_KEYSTORE_BASE64` (fichier keystore en base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` et `ANDROID_KEY_PASSWORD` : le workflow l'utilisera (il faudra alors désinstaller une fois l'ancienne version).

## Tests

```bash
npm test
```

Les tests couvrent les trames et le CRC, l'encodage des valeurs, la commande de configuration temporaire, les conversions, la batterie, la logique des modes et des trajets, un échange complet avec le contrôleur simulé (version, valeurs, mode, terminal, CAN) le transport Bluetooth natif de l'APK (découpage en paquets de 20 octets, reconnexion, appareil non VESC refusé) le réglage de puissance et l'illimité, le chrono (armement, passages interpolés, distances, records), les annonces vocales, le tracé GPS (distance, dénivelé, GPX), la consommation apprise, le calcul d'inclinaison et de force G, le thème automatique, la sauvegarde de configuration et les boutons, et le module RideDash Système (contenu, format de l'animation, installation TWRP et Magisk, scripts de démarrage et de retrait avec de fausses commandes Android).

---

RideDash est une application indépendante, sans lien officiel avec le projet VESC. VESC® est une marque déposée de Benjamin Vedder.
