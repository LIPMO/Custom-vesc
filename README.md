# Custom VESC

Application web pour les contrôleurs **VESC** et leurs dérivés modifiés (trottinettes, skates, vélos, véhicules perso). Elle se connecte en **Bluetooth** ou en **USB** et parle directement le protocole du firmware VESC. Rien à installer depuis un store : elle s'ouvre dans le navigateur et s'installe sur l'écran d'accueil (PWA, fonctionne hors ligne).

<p align="center">
  <img src="docs/capture-tableau-de-bord.png" width="260" alt="Tableau de bord">
  <img src="docs/capture-modes.png" width="260" alt="Modes de conduite">
  <img src="docs/capture-temps-reel.png" width="260" alt="Graphiques temps réel">
</p>

Plus de captures dans [`docs/photos`](docs/photos).

## Fonctionnalités

**Conduite**
- Compteur de vitesse avec arc de puissance et repère de limite du mode actif.
- **Modes de vitesse** (Éco, Normal, Sport, Illimité + modes personnalisés), activables d'un geste, même en roulant. Chaque mode règle :
  - la vitesse max (et la vitesse en marche arrière),
  - l'accélération (% du courant moteur max),
  - le freinage régénératif (% du courant de frein max),
  - la puissance max (W),
  - en avancé : rapport cyclique max et limites de courant batterie.
- **Verrouillage** : coupe l'accélération (le frein reste actif).
- **Mode conduite** plein écran, adapté au paysage ; écran maintenu allumé.
- Batterie en % (Li-ion, LiFePO4, LiPo) avec compensation de la chute de tension, **autonomie estimée** d'après votre consommation réelle.
- Courants, rapport cyclique, températures contrôleur et moteur (avec seuils colorés).

**Suivi**
- **Trajets** enregistrés automatiquement : distance, durée, vitesses moyenne et max, énergie consommée et récupérée, Wh/km, températures max, courbes.
- Trace **GPS** optionnelle, export **CSV** et **GPX**.
- Odomètre, totaux, record de vitesse.
- **Graphiques temps réel** : vitesse, puissance, courants, tension, batterie, températures, rapport cyclique, ERPM (fenêtre 30 s / 1 min / 5 min, pause).

**Sécurité et diagnostic**
- **Alertes** : défaut contrôleur, surchauffe, batterie faible, bip de vitesse (son et vibration).
- **Journal des défauts** : chaque code (surtension, DRV, surintensité…) est expliqué en français, avec le contexte (vitesse, tension, courant, températures).
- **Diagnostic** : version firmware, matériel, UUID, statistiques de liaison, toutes les valeurs brutes.
- **Bus CAN** : détection des autres contrôleurs (bi-moteur), lecture de leurs valeurs, sommes des courants, modes appliqués à tous.
- **Terminal** VESC (`faults`, `hw_status`, `foc_state`…).
- **Test moteur** roue levée (bouton à maintenir, sens de rotation, courant réglable).
- **Calibration de la roue au GPS** : compare la vitesse GPS et la vitesse VESC et propose le bon diamètre.

**Autres**
- Mode **démo** avec un contrôleur simulé, pour découvrir l'appli sans matériel.
- km/h ou mph, °C ou °F, thème sombre, clair ou automatique.
- Sauvegarde et restauration de tout (réglages, modes, trajets) en un fichier JSON.

## Utiliser l'application

### En ligne (recommandé pour le téléphone)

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
| Android (Chrome, Edge, Opera, Samsung Internet) | ✅ | — |
| Windows / macOS / Linux (Chrome, Edge) | ✅ | ✅ |
| iPhone / iPad | ✅ avec le navigateur gratuit **Bluefy** (Safari ne gère pas le Bluetooth web) | — |
| Firefox | ❌ | ❌ |

Contrôleurs : tout ce qui tourne sous firmware VESC (VESC 4.x, 6.x, 75, Flipsky, Makerbase, Spintend, Trampa, ENNOID, VESC Express…), avec un module BLE VESC (NRF51/NRF52, VESC Express) ou en USB. Les modes de vitesse demandent un firmware récent (5.x / 6.x conseillé).

## Premiers réglages

1. **Connexion** : touchez « Connecter » puis Bluetooth, USB ou Démo. Fermez VESC Tool avant : une seule appli peut être connectée au module à la fois. Avec un module BLE externe, l'UART doit être actif dans VESC Tool (*App Settings → General → App to Use : UART* ou *PPM and UART*, 115 200 bauds).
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

Aucune dépendance, aucune compilation : des modules JavaScript natifs servis tels quels.

```
index.html              structure de toutes les pages
css/app.css             style (thèmes sombre et clair)
sw.js                   service worker (hors ligne)
js/
  app.js                démarrage, connexion, navigation, modes, verrou
  telemetry.js          boucle d'acquisition, grandeurs dérivées, autonomie
  trip.js               enregistrement des trajets
  modes.js              mode → configuration temporaire VESC
  alerts.js             alertes son / vibration
  battery.js, units.js  état de charge, conversions
  store.js              réglages, modes, stockage (localStorage, IndexedDB)
  gps.js                position (trace, calibration)
  vesc/
    packet.js           trames VESC, CRC16, décodeur de flux
    buffer.js           lecture / écriture des types du firmware
    commands.js         identifiants et (dé)codage des commandes
    client.js           requêtes / réponses indépendantes du transport
    faults.js           codes défaut expliqués
    transports/         ble.js (Nordic UART), serial.js (Web Serial), demo.js (simulateur)
  ui/                   un module par écran + compteur et graphiques
tests/                  tests du protocole et de la logique (node --test)
```

## Tests

```bash
npm test
```

Les tests couvrent les trames et le CRC, l'encodage des valeurs, la commande de configuration temporaire, les conversions, la batterie, la logique des modes et des trajets, et un échange complet avec le contrôleur simulé (version, valeurs, mode, terminal, CAN).
