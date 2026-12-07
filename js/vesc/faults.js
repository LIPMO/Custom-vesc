// Codes de défaut du firmware VESC (mc_fault_code) avec une explication en français.

export const FAULTS = [
  { code: 'NONE', label: 'Aucun défaut', help: '' },
  { code: 'OVER_VOLTAGE', label: 'Surtension', help: 'La tension batterie dépasse la limite max. Vérifiez la limite de tension et le freinage régénératif batterie pleine.' },
  { code: 'UNDER_VOLTAGE', label: 'Sous-tension', help: 'La tension est passée sous la limite min. Batterie trop faible ou chute de tension sous forte charge.' },
  { code: 'DRV', label: 'Défaut du driver (DRV)', help: 'Le driver des MOSFET a signalé une erreur. Souvent un court-circuit, une phase endommagée ou un MOSFET défectueux.' },
  { code: 'ABS_OVER_CURRENT', label: 'Surintensité absolue', help: 'Le courant a dépassé la limite absolue. Paramètres moteur incorrects ou limite trop basse.' },
  { code: 'OVER_TEMP_FET', label: 'Surchauffe contrôleur', help: 'Les MOSFET ont dépassé la température max. Laissez refroidir et améliorez la ventilation.' },
  { code: 'OVER_TEMP_MOTOR', label: 'Surchauffe moteur', help: 'Le moteur a dépassé la température max. Laissez refroidir ou réduisez le courant.' },
  { code: 'GATE_DRIVER_OVER_VOLTAGE', label: 'Surtension driver de grille', help: 'Tension anormale sur l\'alimentation des drivers de grille.' },
  { code: 'GATE_DRIVER_UNDER_VOLTAGE', label: 'Sous-tension driver de grille', help: 'Alimentation des drivers de grille trop faible.' },
  { code: 'MCU_UNDER_VOLTAGE', label: 'Sous-tension microcontrôleur', help: 'Le 3,3 V du microcontrôleur est trop bas. Vérifiez la charge sur les sorties 3,3 V / 5 V.' },
  { code: 'BOOTING_FROM_WATCHDOG_RESET', label: 'Redémarrage watchdog', help: 'Le firmware a redémarré suite à un blocage. Si cela se répète, mettez à jour le firmware.' },
  { code: 'ENCODER_SPI', label: 'Erreur encodeur SPI', help: 'Communication perdue avec l\'encodeur SPI.' },
  { code: 'ENCODER_SINCOS_BELOW_MIN_AMPLITUDE', label: 'Encodeur sin/cos : amplitude trop faible', help: 'Vérifiez le câblage de l\'encodeur.' },
  { code: 'ENCODER_SINCOS_ABOVE_MAX_AMPLITUDE', label: 'Encodeur sin/cos : amplitude trop forte', help: 'Vérifiez le câblage de l\'encodeur.' },
  { code: 'FLASH_CORRUPTION', label: 'Mémoire flash corrompue', help: 'Reflashez le firmware.' },
  { code: 'HIGH_OFFSET_CURRENT_SENSOR_1', label: 'Offset capteur de courant 1', help: 'Capteur de courant 1 hors tolérance. Souvent un défaut matériel.' },
  { code: 'HIGH_OFFSET_CURRENT_SENSOR_2', label: 'Offset capteur de courant 2', help: 'Capteur de courant 2 hors tolérance. Souvent un défaut matériel.' },
  { code: 'HIGH_OFFSET_CURRENT_SENSOR_3', label: 'Offset capteur de courant 3', help: 'Capteur de courant 3 hors tolérance. Souvent un défaut matériel.' },
  { code: 'UNBALANCED_CURRENTS', label: 'Courants déséquilibrés', help: 'Les courants de phase sont déséquilibrés : phase ou connecteur défectueux.' },
  { code: 'BRK', label: 'Défaut BRK (matériel)', help: 'Le signal d\'arrêt d\'urgence matériel s\'est déclenché (surintensité ou court-circuit).' },
  { code: 'RESOLVER_LOT', label: 'Résolveur : perte de suivi', help: '' },
  { code: 'RESOLVER_DOS', label: 'Résolveur : dégradation du signal', help: '' },
  { code: 'RESOLVER_LOS', label: 'Résolveur : perte du signal', help: '' },
  { code: 'FLASH_CORRUPTION_APP_CFG', label: 'Config appli corrompue', help: 'Réécrivez la configuration appli avec VESC Tool.' },
  { code: 'FLASH_CORRUPTION_MC_CFG', label: 'Config moteur corrompue', help: 'Réécrivez la configuration moteur avec VESC Tool.' },
  { code: 'ENCODER_NO_MAGNET', label: 'Encodeur : aimant absent', help: 'L\'aimant de l\'encodeur n\'est pas détecté.' },
  { code: 'ENCODER_MAGNET_TOO_STRONG', label: 'Encodeur : aimant trop proche', help: '' },
  { code: 'PHASE_FILTER', label: 'Défaut filtre de phase', help: '' },
  { code: 'ENCODER_FAULT', label: 'Défaut encodeur', help: '' },
  { code: 'LV_OUTPUT_FAULT', label: 'Défaut sortie basse tension', help: 'Court-circuit ou surcharge sur une sortie 3,3 V / 5 V / 12 V.' },
];

export function faultInfo(code) {
  const f = FAULTS[code];
  if (f) return { id: code, name: `FAULT_CODE_${f.code}`, label: f.label, help: f.help };
  return { id: code, name: `FAULT_CODE_${code}`, label: `Défaut inconnu (${code})`, help: '' };
}
