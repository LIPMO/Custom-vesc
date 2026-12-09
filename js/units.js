// Conversions véhicule (ERPM <-> vitesse, tachymètre -> distance) et unités d'affichage.

const KMH_TO_MPH = 0.621371;

function wheelCircumference(vehicle) {
  return Math.PI * (vehicle.wheelDiameterMm / 1000);
}

function polePairs(vehicle) {
  return Math.max(1, vehicle.motorPoles / 2);
}

/** ERPM (tours électriques/min) -> km/h */
export function speedFromErpm(erpm, vehicle) {
  const wheelRpm = erpm / polePairs(vehicle) / (vehicle.gearRatio || 1);
  return (wheelRpm * wheelCircumference(vehicle) * 60) / 1000;
}

/** km/h -> ERPM */
export function erpmFromSpeed(kmh, vehicle) {
  const wheelRpm = (kmh * 1000) / 60 / wheelCircumference(vehicle);
  return wheelRpm * (vehicle.gearRatio || 1) * polePairs(vehicle);
}

/** Pas du tachymètre (6 par tour électrique) -> mètres parcourus */
export function metersFromTach(steps, vehicle) {
  const motorRevs = steps / (Math.max(2, vehicle.motorPoles) * 3);
  return (motorRevs / (vehicle.gearRatio || 1)) * wheelCircumference(vehicle);
}

// ------------------------------------------------------------ Affichage

export function speedUnit(units) { return units.speed === 'mph' ? 'mph' : 'km/h'; }
export function distUnit(units) { return units.speed === 'mph' ? 'mi' : 'km'; }
export function tempUnit(units) { return units.temp === 'f' ? '°F' : '°C'; }
export function consumptionUnit(units) { return units.speed === 'mph' ? 'Wh/mi' : 'Wh/km'; }

export function toSpeed(kmh, units) { return units.speed === 'mph' ? kmh * KMH_TO_MPH : kmh; }
export function fromSpeed(v, units) { return units.speed === 'mph' ? v / KMH_TO_MPH : v; }
export function toDist(km, units) { return units.speed === 'mph' ? km * KMH_TO_MPH : km; }
export function toTemp(c, units) { return units.temp === 'f' ? c * 1.8 + 32 : c; }
export function fromTemp(v, units) { return units.temp === 'f' ? (v - 32) / 1.8 : v; }
export function toConsumption(whPerKm, units) { return units.speed === 'mph' ? whPerKm / KMH_TO_MPH : whPerKm; }

export function fmt(v, digits = 0) {
  if (v == null || !Number.isFinite(v)) return '–';
  // Pas de « -0,0 » pour une valeur qui s'arrondit à zéro
  if (Math.abs(v) < 0.5 * 10 ** -digits) v = 0;
  return v.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function fmtDate(ts) {
  return new Date(ts).toLocaleString('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
