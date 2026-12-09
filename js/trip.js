// Enregistrement du trajet en cours : distance (tachymètre), énergie, vitesses, échantillons.
import { metersFromTach } from './units.js';

const SAMPLE_EVERY_MS = 1000;
const MAX_SAMPLES = 4 * 3600; // 4 h à 1 échantillon/s

export class TripRecorder {
  constructor(saved = null) {
    if (saved && saved.start && Date.now() - saved.updated < 12 * 3600 * 1000) {
      this.data = saved;
    } else {
      this.reset();
    }
    this._clearBaselines();
  }

  reset() {
    const now = Date.now();
    this.data = {
      id: `trip-${now}`,
      start: now,
      updated: now,
      distanceM: 0,
      whUsed: 0,
      whRegen: 0,
      ahUsed: 0,
      ahRegen: 0,
      movingS: 0,
      maxSpeed: 0,
      maxPower: 0,
      maxCurrent: 0,
      maxTempFet: 0,
      maxTempMotor: 0,
      startBattery: null,
      endBattery: null,
      minVoltage: null,
      samples: [],
      gps: [],
      gpsDistM: 0,
      climbM: 0,
      descentM: 0,
      maxLeanL: 0,
      maxLeanR: 0,
      maxAccelG: 0,
      maxBrakeG: 0,
    };
    this._clearBaselines();
  }

  _clearBaselines() {
    this.lastTach = null;
    this.lastWh = null;
    this.lastWhCh = null;
    this.lastAh = null;
    this.lastAhCh = null;
    this.lastT = null;
    this.lastSampleT = 0;
    this.altRef = null;
    this.altSmooth = null;
  }

  /** Appelé quand la connexion est (re)établie : les compteurs du VESC peuvent avoir changé. */
  rebase() { this._clearBaselines(); }

  _delta(key, value, maxStep) {
    const prev = this[key];
    this[key] = value;
    if (prev == null || value == null) return 0;
    const d = value - prev;
    // Compteur remis à zéro (redémarrage du VESC) ou saut aberrant : on ignore
    if (d < 0 || d > maxStep) return 0;
    return d;
  }

  update(s, vehicle) {
    const d = this.data;
    const now = s.t;
    const dt = this.lastT == null ? 0 : (now - this.lastT) / 1000;
    this.lastT = now;

    // 200 km/h max entre deux mesures pour filtrer les sauts du tachymètre
    const maxSteps = dt > 0 ? (200 / 3.6) * Math.max(dt, 0.1) / metersFromTach(1, vehicle) : 1e9;
    const steps = this._delta('lastTach', s.tachAbs, maxSteps);
    const meters = metersFromTach(steps, vehicle);
    d.distanceM += meters;

    d.whUsed += this._delta('lastWh', s.whTotal, 50);
    d.whRegen += this._delta('lastWhCh', s.whChargedTotal, 50);
    d.ahUsed += this._delta('lastAh', s.ahTotal, 2);
    d.ahRegen += this._delta('lastAhCh', s.ahChargedTotal, 2);

    const speed = Math.abs(s.speed);
    if (speed > 1.5 && dt < 5) d.movingS += dt;
    if (speed < 150) d.maxSpeed = Math.max(d.maxSpeed, speed);
    d.maxPower = Math.max(d.maxPower, s.power);
    d.maxCurrent = Math.max(d.maxCurrent, Math.abs(s.currentMotorTotal));
    d.maxTempFet = Math.max(d.maxTempFet, s.tempFetMax);
    d.maxTempMotor = Math.max(d.maxTempMotor, s.tempMotorMax);
    if (d.startBattery == null && s.batteryPct != null) d.startBattery = s.batteryPct;
    d.endBattery = s.batteryPct;
    d.minVoltage = d.minVoltage == null ? s.voltage : Math.min(d.minVoltage, s.voltage);
    d.updated = now;

    if (now - this.lastSampleT >= SAMPLE_EVERY_MS && d.samples.length < MAX_SAMPLES) {
      this.lastSampleT = now;
      d.samples.push([
        Math.round((now - d.start) / 1000),
        round1(s.speed),
        Math.round(s.power),
        round1(s.voltage),
        round1(s.currentMotorTotal),
        round1(s.tempFetMax),
        round1(s.tempMotorMax),
        Math.round(s.batteryPct ?? 0),
      ]);
    }
    return meters;
  }

  /** Point GPS : [lat, lon, vitesse km/h, heure, précision m, altitude m]. */
  addGps(pos) {
    const d = this.data;
    const g = d.gps;
    const last = g[g.length - 1];
    if (last && pos.t - last[3] < 2000) return;
    if (pos.accuracy != null && pos.accuracy > 60) return; // position trop imprécise (intérieur, démarrage)
    if (last) {
      const m = haversine(last[0], last[1], pos.lat, pos.lon);
      const dt = (pos.t - last[3]) / 1000;
      if (m / Math.max(dt, 1) > 70) return; // saut aberrant (> 250 km/h)
      d.gpsDistM = (d.gpsDistM || 0) + m;
    }
    const alt = pos.alt == null || (pos.altAccuracy != null && pos.altAccuracy > 30) ? null : pos.alt;
    if (alt != null) this._climb(alt);
    g.push([round6(pos.lat), round6(pos.lon), round1(pos.speedKmh ?? 0), pos.t, Math.round(pos.accuracy ?? 0), alt == null ? null : round1(alt)]);
  }

  /** Dénivelé : altitude lissée et seuil de 3 m pour ignorer le bruit du GPS. */
  _climb(alt) {
    const d = this.data;
    this.altSmooth = this.altSmooth == null ? alt : this.altSmooth + 0.3 * (alt - this.altSmooth);
    if (this.altRef == null) { this.altRef = this.altSmooth; return; }
    const diff = this.altSmooth - this.altRef;
    if (Math.abs(diff) < 3) return;
    if (diff > 0) d.climbM = (d.climbM || 0) + diff;
    else d.descentM = (d.descentM || 0) - diff;
    this.altRef = this.altSmooth;
  }

  /** Inclinaison (°, négatif = gauche) et accélération longitudinale (g) : records du trajet. */
  addMotion({ lean, accelG }) {
    const d = this.data;
    if (Number.isFinite(lean)) {
      if (lean < 0) d.maxLeanL = Math.max(d.maxLeanL || 0, -lean);
      else d.maxLeanR = Math.max(d.maxLeanR || 0, lean);
    }
    if (Number.isFinite(accelG)) {
      if (accelG > 0) d.maxAccelG = Math.max(d.maxAccelG || 0, accelG);
      else d.maxBrakeG = Math.max(d.maxBrakeG || 0, -accelG);
    }
  }

  get stats() { return tripStats(this.data); }
}

export function tripStats(d) {
  // Sans tachymètre exploitable (pas de VESC), la distance GPS prend le relais
  const km = (d.distanceM > 0 ? d.distanceM : d.gpsDistM || 0) / 1000;
  const whNet = d.whUsed - d.whRegen;
  return {
    km,
    durationS: (d.updated - d.start) / 1000,
    movingS: d.movingS,
    avgSpeed: d.movingS > 30 ? km / (d.movingS / 3600) : null,
    maxSpeed: d.maxSpeed,
    whUsed: d.whUsed,
    whRegen: d.whRegen,
    whNet,
    whPerKm: km > 0.3 ? whNet / km : null,
    regenPct: d.whUsed > 1 ? (d.whRegen / d.whUsed) * 100 : null,
    climbM: d.climbM || 0,
    descentM: d.descentM || 0,
  };
}

export const SAMPLE_FIELDS = ['t', 'speed', 'power', 'voltage', 'current', 'tempFet', 'tempMotor', 'battery'];

/** Distance en mètres entre deux points GPS. */
export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Fichier GPX (Strava, Komoot…) : altitude, heure et vitesse de chaque point. */
export function tripGpx(d, name = 'Trajet RideDash') {
  const xml = (t) => String(t).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const pts = (d.gps || []).map(([lat, lon, speed, t, , alt]) => {
    const ele = alt == null ? '' : `<ele>${alt}</ele>`;
    const spd = Number.isFinite(speed) ? `<extensions><speed>${Math.round((speed / 3.6) * 100) / 100}</speed></extensions>` : '';
    return `      <trkpt lat="${lat}" lon="${lon}">${ele}<time>${new Date(t).toISOString()}</time>${spd}</trkpt>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RideDash" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xml(name)}</name><time>${new Date(d.start).toISOString()}</time></metadata>
  <trk><name>${xml(name)}</name><type>e_bike_ride</type><trkseg>
${pts}
  </trkseg></trk>
</gpx>
`;
}

const round1 = (v) => Math.round((v ?? 0) * 10) / 10;
const round6 = (v) => Math.round(v * 1e6) / 1e6;
