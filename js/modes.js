// Conversion d'un mode de conduite en configuration moteur temporaire VESC.
import { LIMITS } from './vesc/commands.js';
import { erpmFromSpeed, toSpeed, speedUnit, fmt } from './units.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Avec la méthode « setup », pas de limite = 150 m/s (540 km/h)
const SETUP_UNLIMITED = 150;

export function modeToMcconf(mode, settings, { lock = false } = {}) {
  const opt = settings.modeOptions;
  const setup = opt.method === 'setup';
  const limit = (kmh) => {
    if (kmh == null || !(kmh > 0)) return setup ? SETUP_UNLIMITED : LIMITS.ERPM_MAX;
    return setup ? kmh / 3.6 : Math.min(LIMITS.ERPM_MAX, erpmFromSpeed(kmh, settings.vehicle));
  };

  const opts = {
    store: !!opt.store,
    forwardCan: !!opt.forwardCan,
    ack: true,
    divideByControllers: !!opt.forwardCan,
    currentMinScale: clamp((mode.brake ?? 100) / 100, 0, 1),
    currentMaxScale: lock ? 0 : clamp((mode.accel ?? 100) / 100, 0, 1),
    speedMin: -limit(mode.speedRev ?? mode.speedMax),
    speedMax: limit(mode.speedMax),
    dutyMin: LIMITS.DUTY_MIN,
    dutyMax: clamp((mode.dutyMax ?? 95) / 100, 0.1, LIMITS.DUTY_MAX),
    wattMin: -LIMITS.WATT_MAX,
    wattMax: mode.wattMax > 0 ? mode.wattMax : LIMITS.WATT_MAX,
  };
  if (mode.battery?.enabled) {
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
