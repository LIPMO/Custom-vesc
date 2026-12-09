// Conversion d'un mode de conduite en configuration moteur temporaire VESC.
import { LIMITS } from './vesc/commands.js';
import { erpmFromSpeed, toSpeed, speedUnit, fmt } from './units.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Avec la méthode « setup », pas de limite = 150 m/s (540 km/h)
const SETUP_UNLIMITED = 150;

/**
 * Mode + réglage rapide (settings.ride) → configuration temporaire.
 * - puissance (10–100 %) : réduit le courant d'accélération et la puissance max du mode ;
 * - frein régénératif (0–100 %) : réduit le courant de freinage du mode ;
 * - illimité : retire les limites de vitesse, de puissance et d'accélération.
 */
export function modeToMcconf(mode, settings, { lock = false } = {}) {
  const opt = settings.modeOptions;
  const setup = opt.method === 'setup';
  const ride = settings.ride || {};
  const unl = !!ride.unlimited && !lock;
  const power = clamp((ride.power ?? 100) / 100, 0.05, 1);
  const regen = clamp((ride.regen ?? 100) / 100, 0, 1);
  const limit = (kmh) => {
    if (kmh == null || !(kmh > 0)) return setup ? SETUP_UNLIMITED : LIMITS.ERPM_MAX;
    return setup ? kmh / 3.6 : Math.min(LIMITS.ERPM_MAX, erpmFromSpeed(kmh, settings.vehicle));
  };

  const opts = {
    store: !!opt.store,
    forwardCan: !!opt.forwardCan,
    ack: true,
    divideByControllers: !!opt.forwardCan,
    currentMinScale: clamp((mode.brake ?? 100) / 100, 0, 1) * regen,
    currentMaxScale: lock ? 0 : unl ? 1 : clamp((mode.accel ?? 100) / 100, 0, 1) * power,
    speedMin: -limit(unl ? null : mode.speedRev ?? mode.speedMax),
    speedMax: limit(unl ? null : mode.speedMax),
    dutyMin: LIMITS.DUTY_MIN,
    dutyMax: unl ? LIMITS.DUTY_MAX : clamp((mode.dutyMax ?? 95) / 100, 0.1, LIMITS.DUTY_MAX),
    wattMin: -LIMITS.WATT_MAX,
    wattMax: unl || !(mode.wattMax > 0) ? LIMITS.WATT_MAX : mode.wattMax * power,
  };
  if (mode.battery?.enabled && !unl) {
    opts.inCurrentMin = -Math.abs(mode.battery.regen || 0);
    opts.inCurrentMax = Math.abs(mode.battery.max || 0);
  }
  return { opts, setup };
}

export function describeMode(mode, units) {
  const parts = [];
  parts.push(mode.speedMax ? `${fmt(toSpeed(mode.speedMax, units), 0)}\u00a0${speedUnit(units)}` : 'Sans\u00a0limite');
  parts.push(`Accél.\u00a0${mode.accel}\u00a0%`);
  parts.push(`Frein\u00a0${mode.brake}\u00a0%`);
  if (mode.wattMax) parts.push(`${fmt(mode.wattMax, 0)}\u00a0W\u00a0max`);
  if (mode.battery?.enabled) parts.push(`Batt.\u00a0${mode.battery.max}\u00a0A`);
  return parts.join(' · ');
}

export function newModeId() {
  return `mode-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Texte court du réglage rapide : « ∞ », « 80 % » ou '' (100 %). */
export function rideLabel(ride) {
  if (!ride) return '';
  if (ride.unlimited) return '∞';
  return ride.power < 100 ? `${ride.power}\u00a0%` : '';
}
