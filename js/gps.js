// Position GPS (trace des trajets et calibration de la roue).

export class Gps extends EventTarget {
  constructor() {
    super();
    this.watchId = null;
    this.last = null;
    this.users = new Set();
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'geolocation' in navigator;
  }

  /** Plusieurs fonctions peuvent demander le GPS ; il s'arrête quand plus personne ne l'utilise. */
  acquire(user) {
    this.users.add(user);
    if (this.watchId != null || !Gps.isSupported()) return;
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const c = pos.coords;
        this.last = {
          lat: c.latitude,
          lon: c.longitude,
          accuracy: c.accuracy,
          speedKmh: c.speed != null && c.speed >= 0 ? c.speed * 3.6 : null,
          alt: Number.isFinite(c.altitude) ? c.altitude : null,
          altAccuracy: Number.isFinite(c.altitudeAccuracy) ? c.altitudeAccuracy : null,
          t: pos.timestamp,
        };
        this.dispatchEvent(new CustomEvent('position', { detail: this.last }));
      },
      (err) => this.dispatchEvent(new CustomEvent('error', { detail: err })),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
  }

  release(user) {
    this.users.delete(user);
    if (this.users.size === 0 && this.watchId != null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }
}
