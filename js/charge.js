// Détection de la recharge de la batterie du véhicule et temps restant.
//
// Le chargeur est branché sur la batterie, pas sur le contrôleur : le VESC ne voit pas le
// courant de charge. On le déduit de la tension, à l'arrêt, de deux façons :
// - au branchement, la tension fait un saut net (courant de charge × résistance de la
//   batterie) puis ne redescend pas : détection en 1 à 2 minutes ;
// - sinon (contrôleur allumé alors que la charge a déjà commencé, petit chargeur), une tension
//   qui monte de façon régulière pendant plusieurs minutes. Après un trajet, la tension
//   remonte aussi un peu, mais de moins en moins vite : ce cas est écarté.
// Le VESC mesure la tension au dixième de volt : la seconde méthode prend 10 à 15 minutes.
import { cellPercent, packPercent } from './battery.js';

const MIN = 60000;
const SAMPLE_MS = 2000;
const WINDOW_MS = 15 * MIN; // fenêtre d'analyse
const SETTLE_MS = 3 * MIN; // on ignore la remontée de tension juste après l'arrêt
const MIN_SPAN_MS = 6 * MIN; // durée minimale analysée
const AFTER_RIDE_MS = 20 * MIN; // après avoir roulé, la pente n'est analysée qu'après 20 min d'arrêt
const STEP_V = 0.15; // saut de tension au branchement du chargeur
const STEP_CONFIRM_MS = 90000; // le saut doit tenir 1 min 30
const MIN_SLOPE = 0.4; // mV par cellule et par minute
const MIN_RISE = 0.1; // V sur la fenêtre (au moins un pas de mesure du VESC)
const CC_END = 85; // % : au-delà, le chargeur réduit son courant (phase de tension constante)
const CV_FACTOR = 0.45; // courant moyen de la fin de charge, relatif au courant plein

export function median(values) {
  if (!values.length) return NaN;
  const v = [...values].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Droite des moindres carrés : pente (unité / ms) et ordonnée. */
export function linearFit(pts, key = 'v') {
  const n = pts.length;
  if (n < 2) return null;
  const t0 = pts[0].t;
  let sx = 0; let sy = 0; let sxx = 0; let sxy = 0;
  for (const p of pts) {
    const x = p.t - t0;
    sx += x; sy += p[key]; sxx += x * x; sxy += x * p[key];
  }
  const d = n * sxx - sx * sx;
  if (d === 0) return null;
  const slope = (n * sxy - sx * sy) / d;
  return { slope, intercept: (sy - slope * sx) / n, span: pts[n - 1].t - t0 };
}

/**
 * Temps restant (minutes) : courant plein jusqu'à 85 %, puis courant réduit en fin de charge.
 */
export function chargeMinutes({ soc, target = 100, amps, capacityAh }) {
  if (!(amps > 0) || !(capacityAh > 0) || soc >= target) return 0;
  let h = 0;
  const ccTo = Math.min(target, CC_END);
  if (soc < ccTo) h += ((ccTo - soc) / 100) * capacityAh / amps;
  if (target > CC_END) h += ((target - Math.max(soc, CC_END)) / 100) * capacityAh / (amps * CV_FACTOR);
  return h * 60;
}

export class ChargeDetector extends EventTarget {
  constructor() {
    super();
    this.reset();
  }

  reset() {
    this.rode = false;
    this.fast = [];
    this.step = null;
    this.pts = [];
    this.parkedSince = null;
    this.charging = false;
    this.info = null;
    this.vMax = null;
    this.lastRiseT = null;
    this.targetDone = false;
    this.ampsEma = null;
    this.minutesEma = null;
  }

  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  _stop(reason, soc) {
    const was = this.charging;
    this.charging = false;
    this.info = null;
    this.pts = [];
    this.fast = [];
    this.step = null;
    this.parkedSince = null;
    this.vMax = null;
    this.targetDone = false;
    this.ampsEma = null;
    this.minutesEma = null;
    if (was) this._emit('end', { reason, soc });
  }

  /**
   * Nouvelle mesure. s : { t, voltage, speed, currentIn } ; battery : réglages batterie.
   * Renvoie l'état de charge en cours (ou null).
   */
  update(s, battery) {
    const t = s.t;
    const cells = Math.max(1, battery.cells || 1);
    const moving = Math.abs(s.speed) > 0.5 || Math.abs(s.currentIn) > 1.5;
    if (moving || !(s.voltage > 1)) {
      if (this.charging) this._stop('ride', this.info?.soc);
      if (Math.abs(s.speed) > 0.5) this.rode = true;
      this.pts = [];
      this.fast = [];
      this.step = null;
      this.parkedSince = null;
      return null;
    }
    this.parkedSince ??= t;
    this.fast.push({ t, v: s.voltage });
    while (this.fast.length && t - this.fast[0].t > 60000) this.fast.shift();
    const last = this.pts[this.pts.length - 1];
    if (!last || t - last.t >= SAMPLE_MS) {
      this.pts.push({ t, v: s.voltage, soc: cellPercent(s.voltage / cells, battery.chemistry) });
      while (this.pts.length && t - this.pts[0].t > WINDOW_MS + MIN) this.pts.shift();
    }
    const win = this.pts.filter((p) => t - p.t <= WINDOW_MS);
    if (!this.charging) this._detect(t, win, cells);
    if (this.charging) this._track(t, win, s, battery, cells);
    return this.info;
  }

  /** Saut de tension net et durable : chargeur branché. */
  _detectStep(t) {
    if (this.step) {
      const recent = this.fast.filter((p) => t - p.t <= 10000).map((p) => p.v);
      if (median(recent) < this.step.level - 0.05) { this.step = null; return false; }
      return t - this.step.t >= STEP_CONFIRM_MS;
    }
    if (t - this.parkedSince < 90000) return false;
    const before = this.fast.filter((p) => t - p.t >= 15000 && t - p.t <= 40000).map((p) => p.v);
    const after = this.fast.filter((p) => t - p.t <= 6000).map((p) => p.v);
    if (before.length < 5 || after.length < 3) return false;
    if (Math.max(...before) - Math.min(...before) > 0.3) return false;
    const level = median(after);
    const ref = Math.max(...before);
    if (level - ref >= STEP_V && Math.min(...after) - ref >= STEP_V - 0.05) this.step = { t, level };
    return false;
  }

  _detect(t, all, cells) {
    if (this._detectStep(t)) {
      // Estimation à partir des mesures prises après le saut seulement
      this._start(t, all, this.step.t + 10000);
      return;
    }
    // Juste après un trajet, la tension remonte d'elle-même : on attend qu'elle se stabilise
    const settle = this.rode ? AFTER_RIDE_MS : SETTLE_MS;
    const win = all.filter((p) => p.t >= this.parkedSince + settle);
    if (win.length < 20 || win[win.length - 1].t - win[0].t < MIN_SPAN_MS - SAMPLE_MS) return;
    const fit = linearFit(win);
    if (!fit) return;
    const mvPerCellMin = (fit.slope * MIN * 1000) / cells;
    const rise = fit.slope * fit.span;
    if (mvPerCellMin < MIN_SLOPE || rise < MIN_RISE) return;
    // Remontée après un trajet : de plus en plus lente. Charge : régulière.
    const third = Math.floor(win.length / 3);
    const a = linearFit(win.slice(0, third));
    const b = linearFit(win.slice(-third));
    if (!a || !b || b.slope < 0.6 * a.slope || b.slope * b.span < 0.05) return;
    this._start(t, win, win[0].t);
  }

  _start(t, win, fitFrom) {
    this.fitFrom = fitFrom;
    this.charging = true;
    this.step = null;
    this.vMax = win[win.length - 1].v;
    this.lastRiseT = t;
    this.startT = t;
    this._emit('start', {});
  }

  _track(t, win, s, battery, cells) {
    const v = s.voltage;
    if (v > this.vMax + 0.05) { this.vMax = v; this.lastRiseT = t; }
    // Chargeur débranché : la surtension de charge disparaît aussitôt (chute de tension)
    const socNow = cellPercent(v / cells, battery.chemistry);
    if (v <= this.vMax - 0.15) {
      this._stop(socNow >= 95 ? 'full' : 'unplugged', socNow);
      return;
    }
    // Plus aucune hausse depuis longtemps : charge terminée
    if (t - this.lastRiseT > 45 * MIN) {
      this._stop(socNow >= 95 ? 'full' : 'stalled', socNow);
      return;
    }

    // Courant de charge : celui du chargeur s'il est connu, sinon estimé d'après la vitesse de remontée
    let amps = battery.chargerA > 0 ? battery.chargerA : null;
    let estimated = false;
    if (!amps) {
      const f = linearFit(win.filter((p) => p.t >= this.fitFrom), 'soc');
      this.fitSpan = f ? f.span : 0;
      if (f && f.span > 5 * MIN) {
        const pctPerH = f.slope * 3600000;
        const a = (pctPerH / 100) * battery.capacityAh;
        if (a > 0) {
          this.ampsEma = this.ampsEma == null ? a : this.ampsEma + 0.05 * (a - this.ampsEma);
        }
      }
      amps = this.ampsEma;
      estimated = true;
    }
    amps = amps == null ? null : Math.max(0.2, Math.min(40, amps));
    // État de charge corrigé de la surtension due au courant de charge
    const soc = Math.max(0, Math.min(100, packPercent(v, battery, amps ? -amps : 0)));
    const target = battery.chargeTarget || 100;
    let minutes = amps ? chargeMinutes({ soc, target, amps, capacityAh: battery.capacityAh }) : null;
    if (minutes != null) {
      this.minutesEma = this.minutesEma == null ? minutes : this.minutesEma + 0.1 * (minutes - this.minutesEma);
      minutes = this.minutesEma;
    }
    this.info = {
      soc, target, amps, estimated, minutes,
      // Estimation fiable : courant du chargeur connu, ou au moins 12 min de mesures
      stable: minutes != null && (!estimated || this.fitSpan >= 12 * MIN),
      watts: amps ? amps * v : null,
      since: this.startT,
      eta: minutes == null ? null : t + minutes * MIN,
    };
    if (!this.targetDone && soc >= target - 0.5) {
      this.targetDone = true;
      this._emit('target', { soc, target });
    }
  }
}
