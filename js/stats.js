// Calculs sans interface (testés dans tests/stats.test.mjs) : statistiques par période,
// objectifs, records, coûts et économies, santé de la batterie, résistance interne,
// éco-conduite, chrono de tour, détection de chute, tendance de température, soleil.
import { tripStats, haversine } from './trip.js';
import { packWh } from './battery.js';

const DAY = 86400000;

// ---------------------------------------------------------------- Périodes et objectifs

/** Lundi 0 h de la semaine de t (heure locale). */
export function weekStart(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function monthStart(t) {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

export function dayStart(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const tripKm = (t) => tripStats(t).km;

/** Distance et énergie des n dernières semaines (ou mois), de la plus ancienne à la plus récente. */
export function periodBuckets(trips, kind = 'week', n = 8, now = Date.now()) {
  const out = [];
  let start = kind === 'month' ? monthStart(now) : weekStart(now);
  for (let i = 0; i < n; i++) {
    const end = kind === 'month'
      ? new Date(new Date(start).getFullYear(), new Date(start).getMonth() + 1, 1).getTime()
      : start + 7 * DAY;
    out.unshift({ start, end, km: 0, wh: 0, count: 0 });
    start = kind === 'month'
      ? new Date(new Date(start).getFullYear(), new Date(start).getMonth() - 1, 1).getTime()
      : weekStart(start - DAY);
  }
  for (const t of trips) {
    const b = out.find((x) => t.start >= x.start && t.start < x.end);
    if (!b) continue;
    const st = tripStats(t);
    b.km += st.km;
    b.wh += st.whNet;
    b.count++;
  }
  return out;
}

/** Distance faite depuis le début de la semaine / du mois, trajet en cours compris. */
export function goalProgress(trips, kind, target, now = Date.now(), currentKm = 0) {
  const start = kind === 'month' ? monthStart(now) : weekStart(now);
  const km = trips.filter((t) => t.start >= start).reduce((a, t) => a + tripKm(t), 0) + currentKm;
  return { km, target, pct: target > 0 ? Math.min(100, (km / target) * 100) : 0, done: target > 0 && km >= target };
}

/** Trajets du jour (et trajet en cours). */
export function todaySummary(trips, current = null, now = Date.now()) {
  const start = dayStart(now);
  const list = trips.filter((t) => t.start >= start);
  if (current && current.km > 0.05) list.push(null);
  let km = 0; let wh = 0; let movingS = 0;
  for (const t of trips.filter((x) => x.start >= start)) {
    const st = tripStats(t);
    km += st.km; wh += st.whNet; movingS += st.movingS || 0;
  }
  if (current) { km += current.km || 0; wh += current.whNet || 0; movingS += current.movingS || 0; }
  return { count: list.length, km, wh, movingS };
}

// ---------------------------------------------------------------- Records

export const RECORDS = {
  km: { label: 'Plus long trajet', unit: 'km', get: (st) => st.km },
  maxSpeed: { label: 'Vitesse max', unit: 'km/h', get: (st) => st.maxSpeed },
  movingS: { label: 'Plus long temps de roulage', unit: 's', get: (st) => st.movingS },
  climbM: { label: 'Plus gros dénivelé', unit: 'm', get: (st) => st.climbM },
  lean: { label: 'Plus forte inclinaison', unit: '°', get: (st, t) => Math.max(t.maxLeanL || 0, t.maxLeanR || 0) },
  power: { label: 'Puissance max', unit: 'W', get: (st, t) => t.maxPower || 0 },
  eco: { label: 'Trajet le plus sobre (≥ 3 km)', unit: 'Wh/km', lower: true, get: (st) => (st.km >= 3 && st.whPerKm > 0 ? st.whPerKm : null) },
};

/** Meilleur trajet pour chaque record. */
export function personalRecords(trips) {
  const out = {};
  for (const [key, r] of Object.entries(RECORDS)) {
    for (const t of trips) {
      const v = r.get(tripStats(t), t);
      if (v == null || !(v > 0)) continue;
      const best = out[key];
      if (!best || (r.lower ? v < best.value : v > best.value)) out[key] = { value: v, id: t.id, start: t.start };
    }
  }
  return out;
}

/** Records battus par un nouveau trajet (comparé aux records d'avant). */
export function beatenRecords(before, trip) {
  const st = tripStats(trip);
  const out = [];
  // Premier trajet ou trajet minuscule : rien à fêter
  if (st.km < 0.5 || !Object.keys(before).length) return out;
  for (const [key, r] of Object.entries(RECORDS)) {
    const v = r.get(st, trip);
    if (v == null || !(v > 0)) continue;
    const prev = before[key];
    const min = { km: 1, maxSpeed: 5, movingS: 300, climbM: 20, lean: 10, power: 200, eco: 1 }[key];
    if (key !== 'eco' && v < min) continue;
    if (!prev || (r.lower ? v < prev.value * 0.98 : v > prev.value * 1.01)) out.push({ key, label: r.label, value: v, prev: prev?.value ?? null, unit: r.unit });
  }
  return out;
}

// ---------------------------------------------------------------- Argent et CO₂

export const COST_DEFAULTS = { kwhPrice: 0.25, carL100: 6.5, fuelPrice: 1.85, carCo2: 140, gridCo2: 60 };

/** Coût de l'électricité (avec ~15 % de pertes du chargeur) et économies face à une voiture. */
export function savings(km, whNet, c = COST_DEFAULTS) {
  const kwhWall = Math.max(0, whNet) / 1000 / 0.85;
  const cost = kwhWall * c.kwhPrice;
  const carCost = (km * c.carL100 / 100) * c.fuelPrice;
  const co2Kg = (km * c.carCo2 - kwhWall * c.gridCo2) / 1000;
  return { cost, carCost, saved: carCost - cost, co2Kg: Math.max(0, co2Kg), perKm: km > 0.3 ? cost / km : null };
}

// ---------------------------------------------------------------- Éco-conduite

/** Note de 0 à 100 : consommation face à la moyenne apprise, récupération, accélérations. */
export function ecoScore(trip, refWhKm) {
  const st = tripStats(trip);
  if (!(st.km >= 0.5) || st.whPerKm == null || !(refWhKm > 0)) return null;
  const r = st.whPerKm / refWhKm;
  let score = 100 - ((r - 0.7) / 0.8) * 70; // 0,7 × la moyenne → 100 ; 1,5 × → 30
  score += Math.min(10, (st.regenPct || 0) / 2);
  if ((trip.maxAccelG || 0) > 0.45) score -= 8;
  if ((trip.maxBrakeG || 0) > 0.6) score -= 5;
  return Math.round(Math.max(0, Math.min(100, score)));
}

export function ecoLabel(score) {
  if (score == null) return '';
  if (score >= 85) return 'Excellent';
  if (score >= 70) return 'Très bien';
  if (score >= 55) return 'Bien';
  if (score >= 40) return 'Moyen';
  return 'Gourmand';
}

// ---------------------------------------------------------------- Batterie

/**
 * Capacité utile mesurée : énergie sortie de la batterie divisée par la baisse de %, sur les
 * trajets qui en ont consommé au moins 15 %. Médiane pour écarter les mesures douteuses.
 */
export function capacityEstimate(trips, battery) {
  const vals = [];
  for (const t of trips) {
    if (t.startBattery == null || t.endBattery == null) continue;
    const drop = t.startBattery - t.endBattery;
    const wh = t.whUsed - t.whRegen;
    if (drop >= 15 && wh > 0) vals.push((wh / drop) * 100);
  }
  if (!vals.length) return null;
  vals.sort((a, b) => a - b);
  const wh = vals[Math.floor(vals.length / 2)];
  const nominal = packWh(battery);
  return { wh, nominal, health: Math.min(120, (wh / nominal) * 100), samples: vals.length };
}

/** Cycles complets équivalents (somme des % rechargés / 100). */
export function chargeCycles(charges) {
  return charges.reduce((a, c) => a + Math.max(0, (c.socEnd ?? 0) - (c.socStart ?? 0)), 0) / 100;
}

/** Une recharge terminée, avec énergie et coût (prise au mur, pertes ~15 %). */
export function chargeRecord({ start, end, socStart, socEnd, amps = null, reason = '' }, battery, kwhPrice) {
  const wh = Math.max(0, socEnd - socStart) / 100 * packWh(battery);
  const kwhWall = wh / 1000 / 0.85;
  return {
    id: `c${start}`, start, end, socStart, socEnd, amps, reason,
    wh: Math.round(wh), cost: Math.round(kwhWall * kwhPrice * 100) / 100,
  };
}

/**
 * Résistance interne du pack mesurée en roulant : quand le courant change vite, la tension
 * baisse d'autant (ΔV = −R·ΔI). Médiane glissante des mesures valables, en mΩ.
 */
export class ResistanceMeter {
  constructor() { this.prev = null; this.vals = []; }

  update(t, voltage, current) {
    const p = this.prev;
    this.prev = { t, voltage, current };
    if (!p || t - p.t > 400 || t <= p.t) return this.value;
    const dI = current - p.current;
    const dV = voltage - p.voltage;
    if (Math.abs(dI) < 8) return this.value;
    const r = (-dV / dI) * 1000;
    if (r > 5 && r < 1000) {
      this.vals.push(r);
      if (this.vals.length > 60) this.vals.shift();
    }
    return this.value;
  }

  get value() {
    if (this.vals.length < 5) return null;
    const s = [...this.vals].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }
}

/** Minutes de roulage restantes à la vitesse moyenne. */
export function rideMinutesLeft(rangeKm, avgSpeedKmh) {
  if (rangeKm == null || !(avgSpeedKmh > 3)) return null;
  return (rangeKm / avgSpeedKmh) * 60;
}

// ---------------------------------------------------------------- Températures

/**
 * Tendance de température sur la dernière minute : minutes avant d'atteindre la limite
 * (null si elle ne monte pas assez vite ou si elle est déjà dépassée).
 */
export class TempTrend {
  constructor(windowMs = 60000) { this.window = windowMs; this.pts = []; }

  update(t, temp) {
    if (!Number.isFinite(temp)) return;
    this.pts.push([t, temp]);
    while (this.pts.length && t - this.pts[0][0] > this.window) this.pts.shift();
  }

  /** °C par minute. */
  get slope() {
    const n = this.pts.length;
    if (n < 10 || this.pts[n - 1][0] - this.pts[0][0] < this.window * 0.6) return null;
    let sx = 0; let sy = 0; let sxx = 0; let sxy = 0;
    const t0 = this.pts[0][0];
    for (const [t, v] of this.pts) { const x = (t - t0) / 60000; sx += x; sy += v; sxx += x * x; sxy += x * v; }
    const d = n * sxx - sx * sx;
    return d ? (n * sxy - sx * sy) / d : null;
  }

  minutesTo(limit) {
    const s = this.slope;
    const last = this.pts.at(-1)?.[1];
    if (s == null || s < 0.5 || last == null || last >= limit) return null;
    return (limit - last) / s;
  }
}

// ---------------------------------------------------------------- Chrono de tour (GPS)

/**
 * Tours de circuit : la ligne est la position au moment du départ. Un tour est compté en
 * repassant à moins de `radius` m après s'en être éloigné d'au moins `away` m.
 */
export class LapTimer {
  constructor({ radius = 15, away = 60, minLapS = 15 } = {}) {
    Object.assign(this, { radius, away, minLapS });
    this.reset();
  }

  reset() { this.line = null; this.laps = []; this.lapStart = null; this.far = false; this.closest = null; }

  start(lat, lon, t) { this.reset(); this.line = { lat, lon }; this.lapStart = t; }

  /** Renvoie le tour terminé (en secondes) ou null. */
  update(lat, lon, t) {
    if (!this.line) return null;
    const d = haversine(lat, lon, this.line.lat, this.line.lon);
    if (d > this.away) this.far = true;
    if (!this.far || d > this.radius) {
      if (this.closest) {
        // On s'éloigne de nouveau : le passage le plus proche de la ligne termine le tour
        const lap = this._finish(this.closest.t);
        this.closest = null;
        return lap;
      }
      return null;
    }
    if (!this.closest || d < this.closest.d) this.closest = { d, t };
    return null;
  }

  _finish(t) {
    const s = (t - this.lapStart) / 1000;
    if (s < this.minLapS) return null;
    this.laps.push(s);
    this.lapStart = t;
    this.far = false;
    return s;
  }

  get best() { return this.laps.length ? Math.min(...this.laps) : null; }
  get last() { return this.laps.at(-1) ?? null; }
}

// ---------------------------------------------------------------- Chute

/**
 * Chute probable : choc fort (≥ 2,8 g mesuré par le téléphone) en roulant, puis véhicule
 * arrêté pendant au moins 8 secondes. Déclenche une seule fois par choc.
 */
export class FallDetector {
  constructor({ impactG = 2.8, minSpeed = 12, stillS = 8 } = {}) {
    Object.assign(this, { impactG, minSpeed, stillS });
    this.lastFast = 0; this.impact = null;
  }

  update({ t, speed, totalG }) {
    if (Math.abs(speed) >= this.minSpeed) this.lastFast = t;
    if (totalG >= this.impactG && t - this.lastFast < 3000 && !this.impact) this.impact = { t, g: totalG };
    if (!this.impact) return null;
    if (Math.abs(speed) > 4) {
      // Il est reparti : fausse alerte (nid-de-poule, trottoir)
      if (t - this.impact.t > 4000) this.impact = null;
      return null;
    }
    if (t - this.impact.t >= this.stillS * 1000) {
      const ev = this.impact;
      this.impact = null;
      this.lastFast = 0;
      return ev;
    }
    return null;
  }
}

// ---------------------------------------------------------------- Soleil

/** Lever et coucher du soleil (heure locale, ms), algorithme NOAA simplifié (± 2 min). */
export function sunTimes(lat, lon, date = new Date()) {
  const rad = Math.PI / 180;
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const n = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start) / DAY);
  const g = (2 * Math.PI / 365) * (n - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosH = (Math.cos(90.833 * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
  if (cosH > 1) return { sunrise: null, sunset: null, polar: 'night' };
  if (cosH < -1) return { sunrise: null, sunset: null, polar: 'day' };
  const ha = Math.acos(cosH) / rad;
  const day0 = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const sunrise = day0 + (720 - 4 * (lon + ha) - eqt) * 60000;
  const sunset = day0 + (720 - 4 * (lon - ha) - eqt) * 60000;
  return { sunrise, sunset };
}

/** Fait-il nuit à cet endroit ? (sans position : 20 h – 7 h) */
export function isNight(now = Date.now(), pos = null) {
  if (pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lon)) {
    const { sunrise, sunset, polar } = sunTimes(pos.lat, pos.lon, new Date(now));
    if (polar) return polar === 'night';
    return now < sunrise || now > sunset;
  }
  const h = new Date(now).getHours();
  return h >= 20 || h < 7;
}

// ---------------------------------------------------------------- Entretien

export const MAINTENANCE = [
  { id: 'bolts', label: 'Serrage de la visserie', km: 300 },
  { id: 'brakes', label: 'Freins (plaquettes, réglage)', km: 1500 },
  { id: 'tires', label: 'Pneus (pression, usure)', km: 2500 },
  { id: 'connectors', label: 'Connecteurs et câbles', km: 2000 },
  { id: 'bearings', label: 'Roulements', km: 5000 },
];

/** État de chaque entretien : km depuis le dernier, % de l'intervalle, à faire ou non. */
export function maintenanceStatus(odoKm, done = {}, intervals = {}) {
  return MAINTENANCE.map((m) => {
    const every = intervals[m.id] > 0 ? intervals[m.id] : m.km;
    const last = done[m.id] ?? 0;
    const since = Math.max(0, odoKm - last);
    return { ...m, every, last, since, pct: Math.min(100, (since / every) * 100), due: since >= every, left: every - since };
  });
}

// ---------------------------------------------------------------- Mises à jour

/** « v1.0.14 » plus récent que « 1.0.13 » ? */
export function newerVersion(latest, current) {
  const p = (v) => String(v || '').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const a = p(latest); const b = p(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}
