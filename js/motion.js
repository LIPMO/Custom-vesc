// Inclinaison en virage et force G, à partir des capteurs du téléphone et de la vitesse du VESC.
//
// Inclinaison : en virage, une moto (ou trottinette) s'incline pour équilibrer la force
// centrifuge : l'accéléromètre seul ne voit donc presque rien. On mesure plutôt la vitesse
// de rotation (gyroscope) autour de l'axe « haut » du véhicule : sin(angle) = v·ω / g.
// L'axe « haut » est la direction moyenne de la gravité vue par le téléphone : peu importe
// comment le téléphone est fixé au guidon, aucune calibration n'est nécessaire.
// Force G longitudinale : dérivée de la vitesse du VESC (plus précise que l'accéléromètre).

const G = 9.81;
const DEG = Math.PI / 180;

export class MotionTracker extends EventTarget {
  constructor() {
    super();
    this.up = null; // axe « haut » du véhicule dans le repère du téléphone (unitaire)
    this.grav = null;
    this.speedMs = 0;
    this.lean = 0; // degrés, négatif = à gauche
    this.accelG = 0; // g, positif = accélération, négatif = freinage
    this.latG = 0;
    this.invert = false;
    this.lastMotionT = null;
    this.lastSpeed = null;
    this.hasGyro = false;
    this._onMotion = (e) => this.onMotion(e);
    this.listening = false;
  }

  static isSupported() {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  start() {
    if (this.listening || !MotionTracker.isSupported()) return;
    window.addEventListener('devicemotion', this._onMotion);
    this.listening = true;
  }

  stop() {
    if (!this.listening) return;
    window.removeEventListener('devicemotion', this._onMotion);
    this.listening = false;
    this.lean = 0;
    this.latG = 0;
  }

  onMotion(e) {
    const ag = e.accelerationIncludingGravity;
    const rr = e.rotationRate;
    const t = e.timeStamp ?? performance.now();
    const dt = this.lastMotionT == null ? 0.02 : Math.min(0.2, Math.max(0.001, (t - this.lastMotionT) / 1000));
    this.lastMotionT = t;
    if (ag && Number.isFinite(ag.x)) {
      this.updateGravity([ag.x, ag.y ?? 0, ag.z ?? 0], dt);
      // Choc (détection de chute) : plus forte accélération brute depuis la dernière lecture
      this.peakG = Math.max(this.peakG || 0, Math.hypot(ag.x, ag.y ?? 0, ag.z ?? 0) / G);
    }
    if (rr && Number.isFinite(rr.alpha)) {
      this.hasGyro = true;
      this.updateRotation({ alpha: rr.alpha, beta: rr.beta ?? 0, gamma: rr.gamma ?? 0 }, dt);
    }
  }

  /** Gravité filtrée (constante de temps 2 s) : donne l'axe « haut » du véhicule. */
  updateGravity(v, dt) {
    const k = 1 - Math.exp(-dt / 2);
    this.grav = this.grav ? this.grav.map((g, i) => g + k * (v[i] - g)) : v.slice();
    const n = Math.hypot(...this.grav);
    if (n > 3) this.up = this.grav.map((g) => g / n);
  }

  /**
   * Vitesse de rotation (degrés/s, repère du téléphone : alpha autour de z, beta de x, gamma de y)
   * projetée sur l'axe « haut » : c'est le lacet du véhicule.
   */
  updateRotation(rr, dt) {
    if (!this.up) return;
    const [ux, uy, uz] = this.up;
    const yaw = (rr.beta * ux + rr.gamma * uy + rr.alpha * uz) * DEG; // rad/s
    this.lean = this.smooth(this.lean, leanFromYaw(this.speedMs, yaw, this.invert), dt, 0.25);
    this.latG = Math.tan(Math.abs(this.lean) * DEG);
  }

  /** Vitesse du VESC (km/h) : sert à l'inclinaison et donne l'accélération longitudinale. */
  updateSpeed(t, speedKmh) {
    const v = Math.abs(speedKmh) / 3.6;
    this.speedMs = v;
    if (this.lastSpeed) {
      const dt = (t - this.lastSpeed.t) / 1000;
      if (dt > 0.02 && dt < 2) {
        const a = (v - this.lastSpeed.v) / dt / G;
        this.accelG = this.smooth(this.accelG, Math.max(-2, Math.min(2, a)), dt, 0.35);
      }
    }
    this.lastSpeed = { t, v };
    if (v < 5 / 3.6) {
      this.lean = 0;
      this.latG = 0;
    }
  }

  smooth(prev, next, dt, tau) {
    return prev + (1 - Math.exp(-dt / tau)) * (next - prev);
  }

  /** Plus fort choc mesuré par le téléphone depuis le dernier appel (en g, 1 = au repos). */
  takePeak() {
    const p = this.peakG || 0;
    this.peakG = 0;
    return p;
  }

  /** Force G totale (longitudinale + latérale). */
  get totalG() { return Math.hypot(this.accelG, this.latG); }
}

/** Angle d'inclinaison (degrés) pour une vitesse (m/s) et un lacet (rad/s) ; négatif = gauche. */
export function leanFromYaw(speedMs, yawRad, invert = false) {
  if (speedMs < 5 / 3.6) return 0;
  const s = Math.max(-1, Math.min(1, (speedMs * yawRad) / G));
  // Lacet positif = rotation anti-horaire vue de dessus = virage à gauche
  const lean = -Math.asin(s) / DEG;
  return invert ? -lean : lean;
}
