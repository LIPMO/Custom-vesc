// Assistant de premier démarrage : logique sans interface (préréglages, étapes, résumé).
import { CHEMISTRIES, packWh } from './battery.js';

/**
 * Véhicules types : de quoi rouler juste tout de suite (la vitesse et la distance dépendent
 * de la roue, des pôles du moteur et du rapport de réduction). Valeurs courantes, à affiner
 * dans Réglages ou avec la calibration GPS.
 */
export const VEHICLES = {
  scooter: { label: 'Trottinette', sub: 'roue 10", moteur dans la roue', icon: '🛴', wheelDiameterMm: 254, motorPoles: 30, gearRatio: 1, cells: 13 },
  scooterOff: { label: 'Trottinette tout-terrain', sub: 'roue 11", 60 V', icon: '🛴', wheelDiameterMm: 279, motorPoles: 30, gearRatio: 1, cells: 16 },
  skate: { label: 'Skate électrique', sub: 'roues 90 mm, courroie', icon: '🛹', wheelDiameterMm: 90, motorPoles: 14, gearRatio: 2.4, cells: 10 },
  ebike: { label: 'Vélo électrique', sub: 'roue 26", moteur dans la roue', icon: '🚲', wheelDiameterMm: 660, motorPoles: 46, gearRatio: 1, cells: 13 },
  moto: { label: 'Moto électrique', sub: 'roue 19", chaîne · à vérifier', icon: '🏍️', wheelDiameterMm: 640, motorPoles: 10, gearRatio: 6.5, cells: 20 },
  other: { label: 'Autre', sub: 'je règle moi-même', icon: '⚙️' },
};

/** Tensions affichées sur les batteries Li-ion du commerce et leur nombre de cellules. */
export const PACKS = [
  { volts: 36, cells: 10 }, { volts: 48, cells: 13 }, { volts: 52, cells: 14 },
  { volts: 60, cells: 16 }, { volts: 72, cells: 20 },
];

/** Cellules pour une tension du commerce : table Li-ion, sinon calcul selon la chimie. */
export function packCells(volts, chemistry = 'liion') {
  if (chemistry === 'liion') return PACKS.find((p) => p.volts === volts)?.cells ?? cellsForVolts(volts);
  return cellsForVolts(volts, chemistry);
}

/** Préréglage le plus proche des réglages actuels (pour le surligner à la réouverture). */
export function vehicleKey(v) {
  for (const [k, p] of Object.entries(VEHICLES)) {
    if (p.wheelDiameterMm === v.wheelDiameterMm && p.motorPoles === v.motorPoles && p.gearRatio === v.gearRatio) return k;
  }
  return null;
}

/** Réglages à écrire pour un véhicule type : [chemin, valeur]. */
export function vehicleSettings(key) {
  const p = VEHICLES[key];
  if (!p || p.wheelDiameterMm == null) return [];
  return [
    ['vehicle.wheelDiameterMm', p.wheelDiameterMm],
    ['vehicle.motorPoles', p.motorPoles],
    ['vehicle.gearRatio', p.gearRatio],
    ['battery.cells', p.cells],
  ];
}

/** Nombre de cellules pour une tension nominale, selon la chimie. */
export function cellsForVolts(volts, chemistry = 'liion') {
  const nominal = (CHEMISTRIES[chemistry] || CHEMISTRIES.liion).nominal;
  return Math.max(1, Math.round(volts / nominal));
}

export function packVolts(battery) {
  const nominal = (CHEMISTRIES[battery.chemistry] || CHEMISTRIES.liion).nominal;
  return Math.round(nominal * battery.cells);
}

/** L'assistant s'ouvre tout seul : installation neuve ou assistant pas terminé, hors démo. */
export function shouldOpen({ setup, demo }) {
  return !demo && !setup?.done;
}

/**
 * Étapes, dans l'ordre. « dashboard » (téléphone dédié) n'existe que dans l'APK, « systeme »
 * seulement si le module Magisk RideDash Système répond.
 */
export function stepsFor({ native = false, module = false } = {}) {
  return ['welcome', 'vehicle', 'battery', 'connect',
    ...(native ? ['dashboard'] : []),
    ...(module ? ['systeme'] : []),
    'safety', 'done'];
}

/** Réglages appliqués quand le téléphone reste fixé sur le véhicule (ou ne l'est pas). */
export function dashboardSettings(dedicated) {
  return [
    ['dashboard.autoConnect', true],
    ['dashboard.startRiding', !!dedicated],
    ['kiosk.wakeOnPower', !!dedicated],
    ['kiosk.awakeCharging', !!dedicated],
    ['kiosk.immersive', !!dedicated],
  ];
}

const fmt1 = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Résumé de la configuration, pour la dernière étape : [libellé, valeur]. */
export function summary(s, { connected = null, dedicated = null, module = false } = {}) {
  const v = s.vehicle;
  const b = s.battery;
  const key = vehicleKey(v);
  const veh = key ? VEHICLES[key].label : 'Personnalisé';
  const rows = [
    ['Véhicule', `${veh} · roue ${v.wheelDiameterMm} mm · ${v.motorPoles} pôles${v.gearRatio !== 1 ? ` · rapport ${fmt1(v.gearRatio)}` : ''}`],
    ['Batterie', `${b.cells}S ${(CHEMISTRIES[b.chemistry] || CHEMISTRIES.liion).label.split(' ')[0]} · ${packVolts(b)} V · ${fmt1(b.capacityAh)} Ah · ${Math.round(packWh(b))} Wh`],
    ['Chargeur', b.chargerA > 0 ? `${fmt1(b.chargerA)} A · charge jusqu'à ${b.chargeTarget} %` : `courant estimé · charge jusqu'à ${b.chargeTarget} %`],
    ['Contrôleur', connected ? `connecté (${connected})` : 'pas encore connecté : bouton Se connecter du tableau de bord'],
  ];
  if (dedicated != null) rows.push(['Téléphone', dedicated ? 'fixé sur le véhicule : connexion automatique, écran de conduite au démarrage' : 'téléphone personnel']);
  if (module) {
    const sy = s.systeme;
    rows.push(['Anti-plantage', [
      sy.stabilite ? 'processeur bridé' : 'processeur libre',
      sy.chargeMax ? `charge limitée à ${sy.chargeMax} %` : 'charge à 100 %',
      sy.couperEcran !== false ? 'écran éteint sans gestes' : 'gestes écran éteint gardés',
    ].join(' · ')]);
  }
  const extras = [s.voice.enabled && 'annonces vocales', s.gps.record && 'tracé GPS', s.safety.fall && 'détection de chute'].filter(Boolean);
  rows.push(['Options', extras.length ? extras.join(', ') : 'aucune (activables dans Réglages)']);
  return rows;
}
