// Alertes de conduite : défauts, surchauffe, batterie faible, vitesse.
import { faultInfo } from './vesc/faults.js';
import { fmt, toTemp, tempUnit, toSpeed, speedUnit } from './units.js';

let audioCtx = null;

export function unlockAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return;
  }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (Ctx) audioCtx = new Ctx();
}

let sirenNodes = null;

/** Sirène d'alarme (balayage 450 → 1350 Hz) jusqu'à siren(false). */
export function siren(on) {
  if (on) {
    unlockAudio();
    if (!audioCtx || sirenNodes) return;
    const osc = audioCtx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 900;
    const lfo = audioCtx.createOscillator();
    lfo.frequency.value = 1.7;
    const depth = audioCtx.createGain();
    depth.gain.value = 450;
    lfo.connect(depth).connect(osc.frequency);
    const gain = audioCtx.createGain();
    gain.gain.value = 0.55;
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    lfo.start();
    sirenNodes = { osc, lfo };
  } else if (sirenNodes) {
    try { sirenNodes.osc.stop(); sirenNodes.lfo.stop(); } catch { /* déjà arrêtée */ }
    sirenNodes = null;
  }
}

export function beep(freq = 880, ms = 150, times = 1) {
  if (!audioCtx) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  for (let i = 0; i < times; i++) {
    const t0 = audioCtx.currentTime + i * (ms / 1000) * 1.6;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + ms / 1000 + 0.02);
  }
}

export class Alerts {
  constructor(store, notify) {
    this.store = store;
    this.notify = notify;
    this.lastFault = new Map();
    this.cooldown = {};
    this.batteryWarned = false;
    this.returnWarned = false;
  }

  _ready(key, seconds) {
    const now = Date.now();
    if (this.cooldown[key] && now - this.cooldown[key] < seconds * 1000) return false;
    this.cooldown[key] = now;
    return true;
  }

  _signal(level, pattern) {
    const a = this.store.settings.alerts;
    if (a.sound) {
      if (level === 'danger') beep(520, 220, 3);
      else if (level === 'warn') beep(760, 160, 2);
      else beep(1100, 90, 1);
    }
    if (a.vibrate && navigator.vibrate) navigator.vibrate(pattern);
  }

  check(s) {
    const a = this.store.settings.alerts;
    const units = this.store.settings.units;

    // Défauts (contrôleur local + bus CAN)
    const sources = [{ key: 'local', label: '', v: s.raw }, ...s.can.map((c) => ({ key: `can${c.canId}`, label: ` (CAN ${c.canId})`, v: c }))];
    for (const src of sources) {
      const code = src.v.fault ?? 0;
      const prev = this.lastFault.get(src.key) ?? 0;
      if (code !== prev) {
        this.lastFault.set(src.key, code);
        if (code !== 0) {
          const f = faultInfo(code);
          this.store.logFault({
            t: s.t, code, name: f.name, label: f.label, controller: src.key,
            speed: s.speed, voltage: s.voltage, current: src.v.currentMotor ?? 0,
            tempFet: src.v.tempFet ?? 0, tempMotor: src.v.tempMotor ?? 0, duty: src.v.duty ?? 0,
          });
          this.notify({ level: 'danger', title: `Défaut${src.label} : ${f.label}`, message: f.help });
          this._signal('danger', [200, 100, 200, 100, 400]);
        }
      }
    }

    if (a.fetTemp > 0 && s.tempFetMax >= a.fetTemp && this._ready('fet', 60)) {
      this.notify({ level: 'warn', title: 'Contrôleur chaud', message: `${fmt(toTemp(s.tempFetMax, units), 0)} ${tempUnit(units)} — réduisez l'effort.` });
      this._signal('warn', [150, 80, 150]);
    }

    if (a.motorTemp > 0 && s.tempMotorMax >= a.motorTemp && this._ready('motor', 60)) {
      this.notify({ level: 'warn', title: 'Moteur chaud', message: `${fmt(toTemp(s.tempMotorMax, units), 0)} ${tempUnit(units)} — réduisez l'effort.` });
      this._signal('warn', [150, 80, 150]);
    }

    if (s.batteryPct != null && a.lowBattery > 0) {
      if (s.batteryPct <= a.lowBattery && !this.batteryWarned) {
        this.batteryWarned = true;
        this.notify({ level: 'warn', title: 'Batterie faible', message: `${fmt(s.batteryPct, 0)} % restants.` });
        this._signal('warn', [300]);
      } else if (s.batteryPct > a.lowBattery + 5) {
        this.batteryWarned = false;
      }
    }

    // Retour : l'autonomie restante ne couvre plus le chemin déjà parcouru (aller = retour)
    if (s.trip && s.rangeKm != null) {
      if (s.trip.km < 0.5) this.returnWarned = false;
      else if (a.returnWarn && !this.returnWarned && s.trip.km >= 2 && s.rangeKm < s.trip.km + 1) {
        this.returnWarned = true;
        this.notify({ level: 'warn', title: 'Autonomie juste pour rentrer', message: 'La batterie restante couvre à peine le chemin déjà parcouru. Pensez au retour.' });
        this._signal('warn', [300, 120, 300]);
      }
    }

    if (a.speedWarn > 0 && Math.abs(s.speed) >= a.speedWarn && this._ready('speed', 8)) {
      this._signal('info', [80]);
      this.notify({ level: 'info', title: 'Alerte vitesse', message: `${fmt(toSpeed(Math.abs(s.speed), units), 0)} ${speedUnit(units)}`, timeout: 2000 });
    }
  }
}
