// Réglages, modes de conduite et données persistantes (localStorage + IndexedDB).

const PREFIX = 'customvesc.';

export const DEFAULT_SETTINGS = {
  vehicle: { motorPoles: 30, gearRatio: 1, wheelDiameterMm: 254 },
  battery: { cells: 13, chemistry: 'liion', capacityAh: 15, resistanceMohm: 80, defaultConsumption: 18, chargerA: 0, chargeTarget: 100 },
  units: { speed: 'kmh', temp: 'c' },
  // style : écran du mode conduite (classic = compteur, cross = moto électrique, minimal = vitesse seule)
  display: {
    theme: 'dark', gaugeMax: 0, keepAwake: true, style: 'cross', mirror: false,
    // sun : mode plein soleil (off / auto = capteur de lumière / on = toujours)
    sun: 'auto', leanInvert: false,
    tiles: ['tempFet', 'tempMotor', 'range', 'trip', 'lean', 'gforce'],
  },
  // Réglage rapide, appliqué par-dessus le mode actif : puissance 10–100 %, frein régénératif, illimité
  ride: { power: 100, regen: 100, unlimited: false },
  telemetry: { rateHz: 10, canPoll: false, canSum: true, canIds: [] },
  alerts: { fetTemp: 80, motorTemp: 100, lowBattery: 15, speedWarn: 0, sound: true, vibrate: true, returnWarn: true },
  connection: { acceptAllBle: false, autoReconnect: true, reapplyMode: true, autoScanCan: false },
  modeOptions: { store: false, forwardCan: true, method: 'erpm' },
  gps: { record: false },
  // Mode tableau de bord (APK Android) : téléphone dédié au véhicule
  dashboard: { autoConnect: true, startRiding: false, alwaysOn: false, orientation: 'auto' },
  // Kiosque : téléphone verrouillé sur RideDash (pin = empreinte du code, '' = aucun code)
  kiosk: {
    pin: '', protectSettings: true, protectUnlock: false,
    lockTask: false, immersive: false, wakeOnPower: false, showOnLock: false, awakeCharging: false,
  },
  // Écran : luminosité (-1 = celle d'Android), atténuation à l'arrêt, économiseur
  screen: { brightness: -1, dimParked: false, dimLevel: 15, dimAfter: 30, saver: false, saverAfter: 5 },
  alarm: { enabled: true, motion: false, maxVolume: true },
  // Boutons physiques (touches volume, télécommande Bluetooth) : action par touche
  buttons: {
    enabled: false, onlyRiding: true,
    up: 'powerUp', down: 'powerDown', upLong: 'modeNext', downLong: 'modePrev',
    next: 'modeNext', prev: 'modePrev', play: 'status',
  },
  backup: { auto: true },
  // Module Magisk « RideDash Système » : anti-plantage (vu = dernier redémarrage imprévu signalé)
  // couperEcran : le module coupe l'affichage permanent et le toucher pour réveiller
  systeme: { stabilite: true, relance: true, chargeMax: 80, tempMax: 45, couperEcran: true, vu: 0 },
  // Assistant de premier démarrage : terminé ou non, étape où il a été laissé
  setup: { done: false, step: 0 },
  // Coûts : prix de l'électricité, voiture de comparaison (CO₂ et argent économisés)
  costs: { kwhPrice: 0.25, carL100: 6.5, fuelPrice: 1.85, carCo2: 140, gridCo2: 60, currency: '€' },
  // Objectifs de distance (0 = aucun)
  goals: { week: 0, month: 0 },
  // Entretien : intervalles en km (0 = valeur conseillée)
  maintenance: { alerts: true, bolts: 0, brakes: 0, tires: 0, connectors: 0, bearings: 0 },
  // Sécurité : détection de chute et personne à prévenir
  safety: { fall: false, contact: '', countdown: 30 },
  // Interface : couleur d'accent, taille des chiffres, double tape pour changer d'écran
  look: { accent: '', digits: 'normal', doubleTap: true, today: true, updateCheck: true },
  // Annonces vocales supplémentaires
  voiceExtra: { everyKm: 0, records: true, tempTrend: true },
  voice: { enabled: false, mode: true, battery: true, alerts: true, connection: true, perf: true },
};

export const MODE_COLORS = ['#3ee08a', '#3ee0c5', '#4da3ff', '#a78bfa', '#ffb547', '#ff7a45', '#ff5c6c', '#f472b6'];

export const DEFAULT_MODES = [
  {
    id: 'eco', name: 'Éco', color: '#3ee08a',
    speedMax: 15, speedRev: null, accel: 50, brake: 100, wattMax: null, dutyMax: 95,
    battery: { enabled: false, max: 20, regen: 8 },
  },
  {
    id: 'normal', name: 'Normal', color: '#4da3ff',
    speedMax: 25, speedRev: null, accel: 80, brake: 100, wattMax: null, dutyMax: 95,
    battery: { enabled: false, max: 30, regen: 10 },
  },
  {
    id: 'sport', name: 'Sport', color: '#ffb547',
    speedMax: 45, speedRev: null, accel: 100, brake: 100, wattMax: null, dutyMax: 95,
    battery: { enabled: false, max: 40, regen: 12 },
  },
  {
    id: 'unlimited', name: 'Illimité', color: '#ff5c6c',
    speedMax: null, speedRev: null, accel: 100, brake: 100, wattMax: null, dutyMax: 95,
    battery: { enabled: false, max: 50, regen: 15 },
  },
];

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (err) {
    console.warn('Stockage impossible', err);
  }
}

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

function merge(defaults, stored) {
  if (!isObj(stored)) return structuredClone(defaults);
  const out = {};
  for (const [k, dv] of Object.entries(defaults)) {
    const sv = stored[k];
    if (isObj(dv)) out[k] = merge(dv, sv);
    else out[k] = sv === undefined || (typeof sv !== typeof dv && dv !== null && !Array.isArray(dv)) ? structuredClone(dv) : sv;
  }
  return out;
}

export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
  o[keys[keys.length - 1]] = value;
}

const DATA_DEFAULTS = {
  charges: [], // recharges terminées (les 100 dernières)
  maintDone: {}, // km de l'odomètre au dernier entretien, par élément
  maintLog: [], // carnet d'entretien : { t, km, text }
  parking: null, // { lat, lon, acc, t } dernière position à l'arrêt
  motorS: 0, // secondes de roulage cumulées (trajets enregistrés)
  laps: [], // meilleurs tours : { t, s }
  trips: {}, // noms et notes des trajets : { [id]: { name, note } }
};
const DATA_KEYS = Object.keys(DATA_DEFAULTS);

class Store extends EventTarget {
  constructor() {
    super();
    const stored = read('settings', null);
    this.settings = merge(DEFAULT_SETTINGS, stored);
    // Installation neuve : l'assistant de démarrage s'ouvre. Mise à jour d'une version sans
    // assistant : RideDash est déjà réglé, on ne le propose pas d'office.
    this.fresh = stored == null;
    if (isObj(stored) && !isObj(stored.setup)) this.settings.setup.done = true;
    const modes = read('modes', null);
    this.modes = Array.isArray(modes) && modes.length ? modes : structuredClone(DEFAULT_MODES);
    this.activeModeId = read('activeMode', 'normal');
    if (!this.modes.some((m) => m.id === this.activeModeId)) this.activeModeId = this.modes[0].id;
    this.locked = read('locked', false);
    this.odometerKm = read('odometer', 0);
    this.faultLog = read('faultLog', []);
    this.learned = read('learned', { whPerKm: null, km: 0 });
    this.mcBackups = read('mcBackups', []);
    // Données des fonctions ajoutées : recharges, entretien, stationnement, heures moteur…
    this.data = {};
    for (const k of DATA_KEYS) this.data[k] = read(`data.${k}`, DATA_DEFAULTS[k]);
  }

  setData(key, value) {
    this.data[key] = value;
    write(`data.${key}`, value);
    this._emit(`data.${key}`);
  }

  setLearned(v) {
    this.learned = v;
    write('learned', v);
    this._emit('learned');
  }

  /** Sauvegardes de la configuration moteur (octets bruts du firmware, en base64). */
  addMcBackup(b) {
    this.mcBackups.unshift(b);
    this.mcBackups = this.mcBackups.slice(0, 12);
    write('mcBackups', this.mcBackups);
    this._emit('mcBackups');
  }

  deleteMcBackup(id) {
    this.mcBackups = this.mcBackups.filter((b) => b.id !== id);
    write('mcBackups', this.mcBackups);
    this._emit('mcBackups');
  }

  _emit(what) {
    this.dispatchEvent(new CustomEvent('change', { detail: { what } }));
  }

  set(path, value) {
    setPath(this.settings, path, value);
    write('settings', this.settings);
    this._emit(`settings.${path}`);
  }

  get(path) { return getPath(this.settings, path); }

  get activeMode() { return this.modes.find((m) => m.id === this.activeModeId) ?? this.modes[0]; }

  setActiveMode(id) {
    this.activeModeId = id;
    write('activeMode', id);
    this._emit('activeMode');
  }

  saveMode(mode) {
    const i = this.modes.findIndex((m) => m.id === mode.id);
    if (i >= 0) this.modes[i] = mode;
    else this.modes.push(mode);
    write('modes', this.modes);
    this._emit('modes');
  }

  deleteMode(id) {
    if (this.modes.length <= 1) return;
    this.modes = this.modes.filter((m) => m.id !== id);
    if (this.activeModeId === id) this.setActiveMode(this.modes[0].id);
    write('modes', this.modes);
    this._emit('modes');
  }

  moveMode(id, delta) {
    const i = this.modes.findIndex((m) => m.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.modes.length) return;
    [this.modes[i], this.modes[j]] = [this.modes[j], this.modes[i]];
    write('modes', this.modes);
    this._emit('modes');
  }

  resetModes() {
    this.modes = structuredClone(DEFAULT_MODES);
    this.setActiveMode('normal');
    write('modes', this.modes);
    this._emit('modes');
  }

  setLocked(v) {
    this.locked = v;
    write('locked', v);
    this._emit('locked');
  }

  addOdometer(km) {
    this.odometerKm += km;
    write('odometer', this.odometerKm);
  }

  logFault(entry) {
    this.faultLog.unshift(entry);
    this.faultLog = this.faultLog.slice(0, 200);
    write('faultLog', this.faultLog);
    this._emit('faultLog');
  }

  clearFaultLog() {
    this.faultLog = [];
    write('faultLog', []);
    this._emit('faultLog');
  }

  saveCurrentTrip(trip) { write('currentTrip', trip); }
  loadCurrentTrip() { return read('currentTrip', null); }

  exportAll(trips) {
    return {
      app: 'custom-vesc', version: 1, exportedAt: new Date().toISOString(),
      settings: this.settings, modes: this.modes, activeModeId: this.activeModeId,
      odometerKm: this.odometerKm, faultLog: this.faultLog, learned: this.learned, mcBackups: this.mcBackups, data: this.data, trips,
    };
  }

  importAll(data) {
    if (!data || data.app !== 'custom-vesc') throw new Error("Ce fichier n'est pas une sauvegarde RideDash");
    if (data.settings) {
      this.settings = merge(DEFAULT_SETTINGS, data.settings);
      this.settings.setup = { done: true, step: 0 }; // sauvegarde restaurée : RideDash est déjà réglé
      write('settings', this.settings);
    }
    if (Array.isArray(data.modes) && data.modes.length) { this.modes = data.modes; write('modes', this.modes); }
    if (data.activeModeId) this.setActiveMode(data.activeModeId);
    if (Number.isFinite(data.odometerKm)) { this.odometerKm = data.odometerKm; write('odometer', this.odometerKm); }
    if (Array.isArray(data.faultLog)) { this.faultLog = data.faultLog; write('faultLog', this.faultLog); }
    if (data.learned && typeof data.learned === 'object') { this.learned = data.learned; write('learned', this.learned); }
    if (Array.isArray(data.mcBackups)) { this.mcBackups = data.mcBackups.slice(0, 12); write('mcBackups', this.mcBackups); }
    if (data.data && typeof data.data === 'object') {
      for (const k of DATA_KEYS) if (k in data.data) { this.data[k] = data.data[k]; write(`data.${k}`, data.data[k]); }
    }
    this._emit('all');
  }

  resetAll() {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  }
}

export const store = new Store();

// ---------------------------------------------------------------- Trajets (IndexedDB)

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('custom-vesc', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction('trips', mode);
    const os = t.objectStore('trips');
    const req = fn(os);
    t.oncomplete = () => { db.close(); resolve(req?.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export const tripsDb = {
  async all() {
    const list = await tx('readonly', (os) => os.getAll());
    return (list || []).sort((a, b) => b.start - a.start);
  },
  put: (trip) => tx('readwrite', (os) => os.put(trip)),
  delete: (id) => tx('readwrite', (os) => os.delete(id)),
  clear: () => tx('readwrite', (os) => os.clear()),
};
