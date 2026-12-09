// Chrono de performance : 0 → vitesses cibles et temps sur distance (départ arrêté).
// Les passages sont interpolés entre deux mesures pour une précision meilleure que la période d'acquisition.

export const STOP_KMH = 0.8;     // en dessous : arrêté
export const START_KMH = 1.5;    // au-dessus : départ détecté
export const ARM_MS = 800;       // arrêt minimal pour armer le chrono
export const MAX_RUN_MS = 60000;

const lerp = (a, b, f) => a + (b - a) * f;

export class PerfTimer extends EventTarget {
  /**
   * @param {object} o
   * @param {number[]} o.speeds    vitesses cibles en km/h (ex. [25, 50, 80])
   * @param {number[]} o.distances distances cibles en m (ex. [100, 201])
   */
  constructor({ speeds = [25, 50, 80], distances = [100, 201] } = {}) {
    super();
    this.speeds = [...speeds].sort((a, b) => a - b);
    this.distances = [...distances].sort((a, b) => a - b);
    this.state = 'idle';
    this.prev = null;
    this.stoppedSince = null;
    this.run = null;
  }

  setTargets({ speeds, distances }) {
    if (speeds) this.speeds = [...speeds].sort((a, b) => a - b);
    if (distances) this.distances = [...distances].sort((a, b) => a - b);
  }

  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  _setState(state) {
    if (this.state === state) return;
    this.state = state;
    this._emit('state', state);
  }

  reset() {
    this.run = null;
    this.prev = null;
    this.stoppedSince = null;
    this._setState('idle');
  }

  /** Nouvelle mesure : t en ms, speed en km/h (valeur absolue), power en W. */
  update({ t, speed, power = 0 }) {
    const v = Math.abs(speed);
    const prev = this.prev;
    this.prev = { t, v };

    if (this.state === 'running') {
      this._runStep(prev, t, v, power);
      return;
    }

    // Armement : arrêté assez longtemps
    if (v < STOP_KMH) {
      if (this.stoppedSince == null) this.stoppedSince = t;
      if (t - this.stoppedSince >= ARM_MS) this._setState('armed');
    } else {
      this.stoppedSince = null;
      if (this.state === 'armed' && v >= START_KMH && prev) {
        // Départ : instant estimé où la vitesse a quitté zéro
        const f = prev.v >= v ? 0 : Math.max(0, Math.min(1, (STOP_KMH / 2 - prev.v) / (v - prev.v)));
        const t0 = lerp(prev.t, t, f);
        this.run = { t0, date: Date.now(), speeds: {}, distances: {}, maxSpeed: v, maxPower: power, dist: 0, last: { t: t0, v: 0 } };
        this._setState('running');
        this._runStep(null, t, v, power);
      } else if (this.state !== 'armed') {
        this._setState('idle');
      }
    }
  }

  _runStep(_prev, t, v, power) {
    const r = this.run;
    const last = r.last;
    const dt = (t - last.t) / 1000;
    if (dt > 0) {
      const d0 = r.dist;
      const d1 = d0 + ((last.v + v) / 2 / 3.6) * dt;
      // Vitesses cibles franchies
      for (const target of this.speeds) {
        if (r.speeds[target] == null && v >= target && last.v < target) {
          const f = (target - last.v) / (v - last.v);
          r.speeds[target] = (lerp(last.t, t, f) - r.t0) / 1000;
          this._emit('split', { kind: 'speed', target, time: r.speeds[target] });
        }
      }
      // Distances cibles franchies (vitesse au passage)
      for (const target of this.distances) {
        if (r.distances[target] == null && d1 >= target && d0 < target) {
          const f = (target - d0) / (d1 - d0);
          r.distances[target] = { time: (lerp(last.t, t, f) - r.t0) / 1000, speed: lerp(last.v, v, f) };
          this._emit('split', { kind: 'distance', target, time: r.distances[target].time, speed: r.distances[target].speed });
        }
      }
      r.dist = d1;
    }
    r.last = { t, v };
    r.maxSpeed = Math.max(r.maxSpeed, v);
    r.maxPower = Math.max(r.maxPower, power);
    r.elapsed = (t - r.t0) / 1000;

    const allDone = this.speeds.every((s) => r.speeds[s] != null) && this.distances.every((d) => r.distances[d] != null);
    const slowing = r.maxSpeed > 10 && v < r.maxSpeed - Math.max(5, r.maxSpeed * 0.15);
    if (v < STOP_KMH || slowing || allDone || t - r.t0 > MAX_RUN_MS) this._finish(v < STOP_KMH ? t : null);
  }

  _finish(stoppedAt) {
    const r = this.run;
    this.run = null;
    this.stoppedSince = stoppedAt;
    const useful = Object.keys(r.speeds).length > 0 || Object.keys(r.distances).length > 0;
    const result = {
      date: r.date,
      speeds: r.speeds,
      distances: r.distances,
      maxSpeed: r.maxSpeed,
      maxPower: r.maxPower,
      distance: r.dist,
      duration: r.elapsed ?? 0,
    };
    this._setState('idle');
    if (useful) this._emit('result', result);
    return result;
  }

  /** Temps écoulé du passage en cours (s), ou null. */
  elapsed(now) {
    return this.run ? (now - this.run.t0) / 1000 : null;
  }
}

/** Meilleurs temps de l'historique : { speeds: {25: 3.1}, distances: {100: {time, speed}}, maxSpeed, maxPower } */
export function bestOf(runs) {
  const best = { speeds: {}, distances: {}, maxSpeed: 0, maxPower: 0 };
  for (const r of runs) {
    for (const [k, t] of Object.entries(r.speeds || {})) if (best.speeds[k] == null || t < best.speeds[k]) best.speeds[k] = t;
    for (const [k, d] of Object.entries(r.distances || {})) if (best.distances[k] == null || d.time < best.distances[k].time) best.distances[k] = d;
    best.maxSpeed = Math.max(best.maxSpeed, r.maxSpeed || 0);
    best.maxPower = Math.max(best.maxPower, r.maxPower || 0);
  }
  return best;
}
