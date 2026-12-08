// Boucle d'acquisition : interroge le VESC, calcule les grandeurs dérivées
// (vitesse, puissance, batterie, autonomie) et alimente le trajet en cours.
import { speedFromErpm } from './units.js';
import { packPercent, packWh, rangeConsumption, learnConsumption } from './battery.js';
import { TripRecorder, tripStats as tripStatsOf } from './trip.js';
import { tripsDb } from './store.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Telemetry extends EventTarget {
  constructor(client, store) {
    super();
    this.client = client;
    this.store = store;
    this.running = false;
    this.last = null;
    this.can = new Map();
    this.trip = new TripRecorder(store.loadCurrentTrip());
    this.batteryFiltered = null;
    this.timeouts = 0;
    this.stale = false;
    this.rate = 0;
    this.latency = 0;
    this._gen = 0;
    this._lastProcess = null;
    this._lastPersist = 0;
    this._pendingOdo = 0;
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  start() {
    if (this.running) return;
    this.running = true;
    // Après plus d'une heure sans données, le trajet précédent est clos automatiquement
    const d = this.trip.data;
    if (Date.now() - d.updated > 3600 * 1000 && (d.distanceM >= 50 || d.samples.length >= 60)) {
      this.newTrip().catch((err) => console.warn(err));
    }
    this.trip.rebase();
    this.batteryFiltered = null;
    this._lastProcess = null;
    this._loop(++this._gen);
  }

  stop() {
    this.running = false;
    this._gen++;
    this.persist();
  }

  async _loop(gen) {
    let lastTick = performance.now();
    while (this.running && gen === this._gen) {
      if (!this.client.connected) {
        await sleep(250);
        continue;
      }
      const t0 = performance.now();
      try {
        const v = await this.client.getValues();
        this.latency = this.latency ? this.latency * 0.8 + (performance.now() - t0) * 0.2 : performance.now() - t0;
        const canValues = await this._pollCan();
        if (gen !== this._gen) break;
        this.timeouts = 0;
        if (this.stale) {
          this.stale = false;
          this._emit('stale', false);
        }
        this._process(v, canValues);
        const now = performance.now();
        const hz = 1000 / Math.max(1, now - lastTick);
        this.rate = this.rate ? this.rate * 0.8 + hz * 0.2 : hz;
        lastTick = now;
      } catch {
        if (!this.client.connected || gen !== this._gen) continue;
        this.timeouts++;
        if (this.timeouts >= 3 && !this.stale) {
          this.stale = true;
          this._emit('stale', true);
        }
      }
      const period = 1000 / (this.store.settings.telemetry.rateHz || 10);
      const wait = period - (performance.now() - t0);
      if (wait > 0) await sleep(wait);
    }
  }

  async _pollCan() {
    const t = this.store.settings.telemetry;
    if (!t.canPoll || !t.canIds.length) return [];
    const out = [];
    for (const id of t.canIds) {
      try {
        const cv = await this.client.getValues(id);
        cv.canId = id;
        cv.rxTime = Date.now();
        this.can.set(id, cv);
      } catch {
        // on garde la dernière valeur connue pour que les sommes restent cohérentes
      }
      const known = this.can.get(id);
      if (known && Date.now() - known.rxTime < 5000) out.push(known);
    }
    return out;
  }

  _process(v, can) {
    const st = this.store.settings;
    const now = Date.now();
    const dt = this._lastProcess == null ? 0 : (now - this._lastProcess) / 1000;
    this._lastProcess = now;

    const all = [v, ...can];
    const pool = st.telemetry.canSum && can.length ? all : [v];
    const sum = (k) => pool.reduce((a, x) => a + (x[k] ?? 0), 0);
    const max = (k) => all.reduce((a, x) => (x[k] == null ? a : Math.max(a, x[k])), -Infinity);

    const s = {
      t: now,
      raw: v,
      can,
      voltage: v.voltage ?? 0,
      erpm: v.erpm ?? 0,
      speed: speedFromErpm(v.erpm ?? 0, st.vehicle),
      duty: v.duty ?? 0,
      currentMotor: v.currentMotor ?? 0,
      currentIn: v.currentIn ?? 0,
      currentMotorTotal: sum('currentMotor'),
      currentInTotal: sum('currentIn'),
      tempFet: v.tempFet ?? 0,
      tempMotor: v.tempMotor ?? 0,
      tempFetMax: max('tempFet'),
      tempMotorMax: max('tempMotor'),
      fault: v.fault ?? 0,
      tachAbs: v.tachAbs,
      whTotal: sum('wh'),
      whChargedTotal: sum('whCharged'),
      ahTotal: sum('ah'),
      ahChargedTotal: sum('ahCharged'),
    };
    s.power = s.voltage * s.currentInTotal;

    // Batterie : filtrage (constante de temps ~5 s) pour un affichage stable
    const pct = packPercent(s.voltage, st.battery, s.currentInTotal);
    if (this.batteryFiltered == null || dt === 0 || dt > 10) this.batteryFiltered = pct;
    else this.batteryFiltered += (1 - Math.exp(-dt / 5)) * (pct - this.batteryFiltered);
    s.batteryPct = s.voltage > 1 ? this.batteryFiltered : null;

    // Trajet + odomètre
    const meters = this.trip.update(s, st.vehicle);
    this._pendingOdo += meters / 1000;

    // Autonomie : conso du trajet en cours, mêlée à la conso apprise sur les trajets précédents
    const stats = this.trip.stats;
    const cons = rangeConsumption(stats, this.store.learned, st.battery.defaultConsumption || 18);
    s.consumption = cons;
    s.whLeft = s.batteryPct == null ? null : (packWh(st.battery) * s.batteryPct) / 100;
    s.rangeKm = s.whLeft == null ? null : s.whLeft / Math.max(cons, 3);
    s.trip = stats;

    this.last = s;
    if (now - this._lastPersist > 15000) this.persist();
    this._emit('sample', s);
  }

  persist() {
    this._lastPersist = Date.now();
    if (this._pendingOdo > 0) {
      this.store.addOdometer(this._pendingOdo);
      this._pendingOdo = 0;
    }
    this.store.saveCurrentTrip(this.trip.data);
  }

  addGps(pos) {
    if (this.running && this.client.connected) this.trip.addGps(pos);
  }

  /** Enregistre le trajet en cours dans l'historique (s'il est significatif) et en démarre un nouveau. */
  async newTrip() {
    this.persist();
    const data = this.trip.data;
    const keep = data.distanceM >= 50 || data.samples.length >= 60;
    // reset() crée un nouvel objet : l'ancien trajet n'est plus modifié pendant l'enregistrement
    this.trip.reset();
    this.store.saveCurrentTrip(this.trip.data);
    if (keep) {
      await tripsDb.put(data);
      const st = tripStatsOf(data);
      this.store.setLearned(learnConsumption(this.store.learned, st.km, st.whNet));
    }
    const saved = keep ? data : null;
    this._emit('trip', { saved });
    return saved;
  }

  resetTrip() {
    this.trip.reset();
    this.store.saveCurrentTrip(this.trip.data);
    this._emit('trip', { saved: null });
  }
}
