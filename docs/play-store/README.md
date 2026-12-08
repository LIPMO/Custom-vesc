# Publier RideDash sur Google Play

Tout ce qu'il faut pour la fiche Play Store est dans ce dossier. Seule la personne propriétaire du compte développeur peut faire l'envoi : il n'existe pas de publication automatique sans ce compte.

| Élément demandé par Google | Où le trouver |
|---|---|
| Application au format **AAB** | [`ridedash.aab`](https://github.com/LIPMO/Custom-vesc/releases/latest/download/ridedash.aab), compilé par GitHub Actions à chaque version |
| Icône 512 × 512 | [`icone-512.png`](icone-512.png) |
| Image de présentation 1024 × 500 | [`banniere-1024x500.jpg`](banniere-1024x500.jpg) |
| Captures d'écran (2 à 8) | dossier [`captures/`](captures) : six en 1080 × 1920, une en paysage |
| Politique de confidentialité (URL) | <https://lipmo.github.io/Custom-vesc/confidentialite.html> |
| Textes de la fiche | ci-dessous |
| Réponses aux questionnaires | ci-dessous |

## 1. Créer le compte développeur

1. Allez sur <https://play.google.com/console/signup> avec un compte Google.
2. Choisissez un compte **personnel** (« Pour vous »), payez les **25 $** (une seule fois), puis vérifiez votre identité (pièce d'identité) et votre numéro de téléphone. La vérification peut prendre quelques jours.
3. Les comptes personnels récents doivent faire un **test fermé avec au moins 12 testeurs pendant 14 jours d'affilée** avant de pouvoir publier pour tout le monde (étape 4).

## 2. Créer l'application

Dans la Play Console : **Créer une application**.

- Nom : RideDash (voir l'encadré « Le nom » à la fin).
- Langue par défaut : Français (France).
- Type : Application. Prix : Gratuite.
- Cochez les déclarations (règles du programme, lois d'exportation des États-Unis).

## 3. Remplir « Configurer votre application »

Le tableau de bord de la Play Console liste les rubriques à remplir. Réponses :

**Politique de confidentialité** : `https://lipmo.github.io/Custom-vesc/confidentialite.html`

**Accès à l'application** : « Toutes les fonctionnalités sont disponibles sans restriction d'accès ». Ajoutez en instruction pour les vérificateurs :
> Aucun matériel n'est nécessaire pour tester : touchez « Connecter » puis « Mode démo » pour piloter un contrôleur VESC simulé. Avec un vrai contrôleur, l'appli se connecte en Bluetooth (module BLE VESC).

**Annonces** : Non, l'application ne contient pas d'annonces.

**Classification du contenu** (questionnaire IARC) : catégorie « Utilitaire, productivité, communication ou autre ». Répondez **Non** à toutes les questions (violence, contenu sexuel, langage, substances, jeux d'argent, interactions entre utilisateurs, partage de position avec d'autres utilisateurs, achats numériques). Résultat attendu : PEGI 3 / Tout public.

**Public cible** : **18 ans et plus** (véhicules électriques motorisés ; évite les règles « Familles »). L'application n'est pas destinée aux enfants.

**Sécurité des données** :
- « Votre application collecte-t-elle ou partage-t-elle des données utilisateur ? » → **Non**.
  Les données (réglages, trajets, trace GPS facultative) sont traitées uniquement sur l'appareil et ne sont jamais envoyées : pour Google, ce n'est pas une « collecte ».
- Pas de compte utilisateur, donc pas de demande de suppression de compte à prévoir.

**Applications gouvernementales** : Non. **Fonctionnalités financières** : aucune. **Santé** : aucune.

**Catégorie** : Auto et véhicules. **Coordonnées** : une adresse e-mail de contact (obligatoire, visible sur la fiche).

**Autorisations** : aucun formulaire spécial à remplir. La localisation n'est utilisée qu'au premier plan (pas de localisation en arrière-plan), et le Bluetooth est déclaré « neverForLocation ».

## 4. Envoyer l'application et tester

1. **Tester → Test interne** : créez une version, laissez Google gérer la clé de signature (« Signature d'application par Google Play », proposé par défaut), importez `ridedash.aab`, notes de version : « Première version ». Ajoutez votre propre adresse comme testeur et installez l'appli depuis le lien de test pour vérifier.
2. **Tester → Test fermé** : créez une version avec le même AAB, ajoutez **au moins 12 testeurs** (leurs adresses Gmail, ou un groupe Google), envoyez-leur le lien d'inscription. Ils doivent rester inscrits **14 jours**.
3. Après les 14 jours : **Tableau de bord → Demander l'accès à la production**, répondez aux questions sur le test.
4. **Production → Créer une version** avec l'AAB le plus récent, puis **Envoyer pour examen**. L'examen prend en général de quelques heures à quelques jours.

Pour chaque mise à jour : téléchargez le dernier `ridedash.aab` (son numéro de version augmente automatiquement à chaque compilation) et créez une nouvelle version en production.

## Textes de la fiche

**Nom de l'application** (30 caractères max) :
```
RideDash
```

**Description courte** (80 caractères max) :
```
Compteur, modes de vitesse et diagnostic Bluetooth pour contrôleurs VESC®
```

**Description complète** (4000 caractères max) :
```
RideDash transforme votre téléphone en tableau de bord pour les trottinettes, skates, vélos et véhicules électriques équipés d'un contrôleur VESC® ou compatible (Flipsky, Makerbase, Spintend, Trampa, ENNOID…). L'application se connecte en Bluetooth au module BLE du contrôleur.

COMPTEUR ET MODES DE VITESSE
• Compteur de vitesse avec puissance instantanée et repère de la limite active
• Modes Éco, Normal, Sport, Illimité et modes personnalisés, à changer d'un geste, même en roulant
• Chaque mode règle la vitesse max, la marche arrière, l'accélération, le freinage régénératif et la puissance max
• Puissance réglable en roulant de 10 à 100 %, frein régénératif réglable, et mode illimité sur terrain privé
• Verrouillage : coupe l'accélération quand le véhicule est garé, avec alarme antivol si la roue tourne
• Mode conduite plein écran : écran Cross (grands chiffres, barre de puissance, 6 cases au choix), Minimal ou compteur classique, miroir pour affichage tête haute
• Inclinaison en virage et force G, records par trajet
• Thème jour / nuit automatique et mode plein soleil
• Boutons physiques : touches volume ou télécommande Bluetooth au guidon pour changer de mode ou de puissance
• Chrono de performance : 0-25 / 0-50 km/h, 100 m, records

BATTERIE ET TRAJETS
• Batterie en % (Li-ion, LiFePO4, LiPo), autonomie calculée avec votre consommation apprise trajet après trajet, alerte retour
• Recharge détectée automatiquement : temps restant, heure de fin et annonce quand la batterie est pleine
• Historique des recharges, cycles, coût aux 100 km, santé et résistance interne de la batterie
• Statistiques : objectifs semaine et mois, graphiques, records personnels annoncés, bilan de fin de trajet
• Argent et CO₂ économisés par rapport à la voiture, score éco, coût de chaque trajet
• Chrono au tour, alerte de surchauffe anticipée, détection de chute avec SMS au contact choisi
• Rappels d'entretien kilométriques et position où le véhicule est garé
• Trajets enregistrés automatiquement : distance, durée, vitesses, énergie consommée et récupérée, Wh/km
• Tracé GPS facultatif avec dénivelé, export GPX (Strava, Komoot) et CSV, odomètre et records

SÉCURITÉ ET DIAGNOSTIC
• Alertes son et vibration : défaut contrôleur, surchauffe, batterie faible, vitesse
• Journal des défauts expliqués en français (surtension, surintensité, DRV…)
• Graphiques temps réel : vitesse, puissance, courants, tension, températures
• Bi-moteur : détection des contrôleurs sur le bus CAN, modes appliqués à tous
• Terminal VESC, test moteur roue levée, calibration de la roue au GPS
• Sauvegarde et restauration de la configuration du contrôleur
• Téléphone dédié : écran d'accueil, connexion automatique, code d'accès, écran allumé au branchement, luminosité, économiseur, annonces vocales

SANS COMPTE, SANS PUBLICITÉ
Aucune donnée n'est collectée ni envoyée : tout reste sur votre téléphone. Un mode démo permet de découvrir l'application sans matériel.

COMPATIBILITÉ
Contrôleurs sous firmware VESC 5.x ou 6.x conseillé (télémétrie aussi avec la plupart des 3.x et 4.x), avec module Bluetooth BLE VESC (NRF51/NRF52) ou VESC Express. Fermez VESC Tool avant de vous connecter.

Sur la voie publique, respectez la limite de vitesse de votre pays (25 km/h pour une trottinette en France). Les modes plus rapides sont réservés aux terrains privés.

Application indépendante, sans lien officiel avec le projet VESC. VESC® est une marque déposée de Benjamin Vedder.
```

**Notes de version** (première version) :
```
Première version : compteur, modes de vitesse, trajets, batterie, alertes et diagnostic pour contrôleurs VESC.
```

## À savoir

> **Le nom.** « RideDash » a été choisi pour ne pas reprendre la marque déposée « VESC », que la fiche cite seulement pour indiquer la compatibilité (« pour contrôleurs VESC® », avec la mention « application indépendante »). Avant de créer la fiche, cherchez « RideDash » sur le Play Store pour vérifier qu'aucune appli ne porte déjà ce nom. Pour en changer : `appName` dans `capacitor.config.json`, `android/app/src/main/res/values/strings.xml`, le titre dans `index.html` et `manifest.webmanifest`.

> **Signature.** Avec la signature d'application par Google Play, Google garde la clé qui signe l'appli distribuée. La clé qui signe l'AAB sert seulement à prouver que l'envoi vient de vous (« clé d'importation »). Par défaut, c'est la clé du dépôt ; pour une clé d'importation privée, ajoutez les secrets `ANDROID_KEYSTORE_*` décrits dans le README principal avant le premier envoi.

> **APK GitHub et version Play Store.** Elles ne sont pas signées avec la même clé : on ne peut pas installer l'une par-dessus l'autre. Pour passer de l'APK à la version Play Store, faites d'abord **Trajets → Sauvegarde**, désinstallez l'APK, installez depuis le Play Store, puis **Restaurer**.
