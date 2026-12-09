// Transport de démonstration : un VESC simulé qui parle le vrai protocole
// (trames, CRC, réponses découpées en morceaux de 20 octets comme en BLE).
// Permet d'essayer l'appli sans matériel et de tester toute la pile.
import { PacketDecoder, encodePacket } from '../packet.js';
import { BufferReader } from '../buffer.js';
import { COMM, LIMITS, encodeValues, encodeFwVersion } from '../commands.js';
import { cellVoltage, cellPercent } from '../../battery.js';

// Trottinette simulée : moteur moyeu 30 pôles, roue 10", batterie 13S Li-ion 15 Ah
export const SIM_VEHICLE = { motorPoles: 30, gearRatio: 1, wheelDiameterMm: 254 };
const CELLS = 13;
const CAPACITY_AH = 15;
const MAX_MOTOR_A = 55;
const MAX_BRAKE_A = 40;
const ERPM_PER_VOLT = 290;
const R_PACK = 0.12;
const MASS = 95;
const KT = 0.55; // N·m/A

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Scénario de balade en boucle : [durée (s), consigne de gâchette -1..1]
const RIDE = [
  [4, 0], [14, 1], [12, 0.55], [5, 1], [8, 0.35], [5, -0.7], [3, 0],
  [10, 0.9], [6, 0.6], [4, -0.9], [2, 0], [9, 1], [10, 0.7], [6, -0.5], [4, 0],
];
const RIDE_LEN = RIDE.reduce((s, [d]) => s + d, 0);

function rideTarget(t) {
  let x = t % RIDE_LEN;
  for (const [d, thr] of RIDE) {
    if (x < d) return thr;
    x -= d;
  }
  return 0;
}

export class VescSim {
  constructor(id = 0) {
    this.id = id;
    this.t = 0;
    this.v = 0;
    this.thr = 0;
    this.soc = 82;
    this.voltage = cellVoltage(this.soc) * CELLS;
    this.ah = 0; this.ahCh = 0; this.wh = 0; this.whCh = 0;
    this.tach = 0; this.tachAbs = 0;
    this.tempFet = 26; this.tempMotor = 24;
    this.iMotor = 0; this.iIn = 0; this.duty = 0; this.erpm = 0;
    this.fault = 0;
    this.override = null;
    this.chargeA = 0; // chargeur branché (démo) : courant en A
    this.limits = {
      currentMinScale: 1, currentMaxScale: 1,
      erpmMin: -LIMITS.ERPM_MAX, erpmMax: LIMITS.ERPM_MAX,
      dutyMin: LIMITS.DUTY_MIN, dutyMax: LIMITS.DUTY_MAX,
      wattMin: -LIMITS.WATT_MAX, wattMax: LIMITS.WATT_MAX,
    };
  }

  step(dt) {
    this.t += dt;
    const L = this.limits;
    const circ = Math.PI * SIM_VEHICLE.wheelDiameterMm / 1000;
    const erpm = (this.v / circ) * 60 * SIM_VEHICLE.gearRatio * (SIM_VEHICLE.motorPoles / 2);
    const V = this.voltage;

    let iCmd;
    if (this.override && performance.now() < this.override.until) {
      iCmd = this.override.current;
    } else {
      this.override = null;
      const target = rideTarget(this.t);
      this.thr += clamp(target - this.thr, -2.5 * dt, 2.5 * dt);
      iCmd = this.thr >= 0
        ? this.thr * MAX_MOTOR_A * L.currentMaxScale
        : this.thr * MAX_BRAKE_A * L.currentMinScale;
    }

    if (iCmd < 0 && this.v < 0.3) iCmd = 0;
    if (this.chargeA > 0) { iCmd = 0; this.thr = 0; } // en charge : véhicule garé

    if (iCmd > 0) {
      // Limite de vitesse (ERPM) : réduction progressive du courant
      if (L.erpmMax > 0) {
        const r = erpm / L.erpmMax;
        if (r > 0.96) iCmd *= clamp((1 - r) / 0.04, 0, 1);
      } else {
        iCmd = 0;
      }
      // Limite de rapport cyclique
      const erpmDuty = Math.max(1, L.dutyMax * V * ERPM_PER_VOLT);
      const rd = erpm / erpmDuty;
      if (rd > 0.94) iCmd *= clamp((1 - rd) / 0.06, 0, 1);
    }

    const duty = clamp(erpm / Math.max(1, V * ERPM_PER_VOLT), 0, 1);
    let iIn = iCmd * duty;
    const p = iIn * V;
    if (p > L.wattMax && duty > 0) { iCmd = L.wattMax / (V * duty); iIn = iCmd * duty; }
    if (p < L.wattMin && duty > 0) { iCmd = L.wattMin / (V * duty); iIn = iCmd * duty; }

    // Dynamique du véhicule
    const force = (iCmd * KT) / (SIM_VEHICLE.wheelDiameterMm / 2000);
    const drag = 0.5 * 1.2 * 0.55 * this.v * this.v + (this.v > 0.05 ? MASS * 9.81 * 0.012 : 0);
    this.v = Math.max(0, this.v + ((force - drag) / MASS) * dt);

    // Électrique
    const ocv = cellVoltage(this.soc) * CELLS;
    this.voltage = ocv - iIn * R_PACK;
    if (iIn >= 0) {
      this.ah += (iIn * dt) / 3600;
      this.wh += (iIn * this.voltage * dt) / 3600;
    } else {
      this.ahCh += (-iIn * dt) / 3600;
      this.whCh += (-iIn * this.voltage * dt) / 3600;
    }
    this.soc = clamp(this.soc - (iIn * dt) / 3600 / CAPACITY_AH * 100, 0, 100);
    // Chargeur (invisible pour le contrôleur) : la tension monte, avec la surtension de charge
    if (this.chargeA > 0) {
      const a = this.soc < 85 ? this.chargeA : this.chargeA * Math.max(0.05, (100 - this.soc) / 15);
      this.soc = clamp(this.soc + (a * dt) / 3600 / CAPACITY_AH * 100, 0, 100);
      this.voltage = cellVoltage(this.soc) * CELLS + a * R_PACK;
    }

    const steps = (erpm / 60) * 6 * dt;
    this.tachAbs += steps;
    this.tach += steps;

    // Thermique
    this.tempFet += (iCmd * iCmd * 0.0004 - (this.tempFet - 25) * 0.02) * dt * 3;
    this.tempMotor += (iCmd * iCmd * 0.0006 - (this.tempMotor - 23) * 0.012) * dt * 3;

    this.iMotor = iCmd;
    this.iIn = iIn;
    this.duty = duty;
    this.erpm = erpm;
  }

  values() {
    const noise = () => (Math.random() - 0.5) * 0.2;
    return {
      tempFet: this.tempFet,
      tempMotor: this.tempMotor,
      currentMotor: this.iMotor + noise(),
      currentIn: this.iIn + noise() * 0.5,
      id: noise(),
      iq: this.iMotor,
      duty: this.duty,
      erpm: Math.round(this.erpm),
      voltage: this.voltage,
      ah: this.ah,
      ahCharged: this.ahCh,
      wh: this.wh,
      whCharged: this.whCh,
      tach: Math.round(this.tach),
      tachAbs: Math.round(this.tachAbs),
      fault: this.fault,
      controllerId: this.id,
      tempMos: [this.tempFet + 0.4, this.tempFet - 0.3, this.tempFet + 0.1],
      vd: -0.1,
      vq: this.duty * this.voltage * 0.9,
      status: 0,
    };
  }

  applyMcconfTemp(r, setup) {
    r.u8(); // store
    r.u8(); // forward_can
    const ack = r.bool();
    r.u8(); // divide_by_controllers
    const L = this.limits;
    L.currentMinScale = clamp(r.float32Auto(), 0, 1);
    L.currentMaxScale = clamp(r.float32Auto(), 0, 1);
    let sMin = r.float32Auto();
    let sMax = r.float32Auto();
    if (setup) {
      const fact = ((SIM_VEHICLE.motorPoles / 2) * 60 * SIM_VEHICLE.gearRatio)
        / ((SIM_VEHICLE.wheelDiameterMm / 1000) * Math.PI);
      sMin *= fact;
      sMax *= fact;
    }
    L.erpmMin = sMin;
    L.erpmMax = sMax;
    L.dutyMin = r.float32Auto();
    L.dutyMax = r.float32Auto();
    L.wattMin = r.float32Auto();
    L.wattMax = r.float32Auto();
    return ack;
  }

  resetCounters() {
    this.ah = 0; this.ahCh = 0; this.wh = 0; this.whCh = 0;
    this.tach = 0; this.tachAbs = 0;
  }
}

const HELP = [
  'Valid commands are:',
  'help',
  '  Show this help',
  'faults',
  '  Prints all stored fault codes and conditions when they arrived',
  'hw_status',
  '  Print some hardware status information.',
  'uptime',
  '  Prints how many seconds have passed since boot.',
  'volt',
  '  Prints different voltages',
  'can_devs',
  '  Prints all CAN devices seen on the bus the past second',
  'foc_state',
  '  Print some FOC state variables.',
].join('\n');

export class DemoTransport {
  constructor() {
    this.kind = 'demo';
    this.name = 'VESC Démo';
    this.onData = null;
    this.onStatus = null;
    this.sim = null;
    this.can = null;
    this.timer = null;
    this.bootTime = 0;
    this.decoder = new PacketDecoder((p) => this._handle(p));
  }

  async connect() {
    await new Promise((r) => setTimeout(r, 450));
    this.sim = new VescSim(0);
    this.can = new VescSim(1);
    this.bootTime = performance.now();
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      this.sim.step(dt);
      // Second moteur (bus CAN) : suit le premier avec de légères différences
      Object.assign(this.can, {
        v: this.sim.v, erpm: this.sim.erpm * 0.995, duty: this.sim.duty,
        iMotor: this.sim.iMotor * 0.96, iIn: this.sim.iIn * 0.96,
        voltage: this.sim.voltage - 0.1, tach: this.sim.tach, tachAbs: this.sim.tachAbs,
        ah: this.sim.ah * 0.96, ahCh: this.sim.ahCh * 0.96, wh: this.sim.wh * 0.96, whCh: this.sim.whCh * 0.96,
        tempFet: this.sim.tempFet - 2.5, tempMotor: this.sim.tempMotor - 1.5,
      });
    }, 40);
  }

  async write(data) {
    this.decoder.push(data);
  }

  async disconnect() {
    clearInterval(this.timer);
    this.timer = null;
  }

  _reply(payload, delay = 6 + Math.random() * 14) {
    const pkt = encodePacket(payload);
    setTimeout(() => {
      if (!this.timer) return;
      for (let i = 0; i < pkt.length; i += 20) this.onData?.(pkt.subarray(i, i + 20));
    }, delay);
  }

  /** Configurations simulées : signature fixe puis octets pseudo-aléatoires stables. */
  _conf(kind) {
    this.confs ??= {};
    if (!this.confs[kind]) {
      const n = kind === 'app' ? 420 : 680;
      const c = new Uint8Array(n);
      const sig = kind === 'app' ? [0x7c, 0x1d, 0x52, 0xa4] : [0x3e, 0x91, 0x0b, 0x6f];
      c.set(sig);
      let x = kind === 'app' ? 7 : 3;
      for (let i = 4; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; c[i] = x >> 16; }
      this.confs[kind] = c;
    }
    return this.confs[kind];
  }

  _print(text) {
    const bytes = new TextEncoder().encode(text);
    const out = new Uint8Array(bytes.length + 1);
    out[0] = COMM.PRINT;
    out.set(bytes, 1);
    this._reply(out, 30);
  }

  _handle(p, canTarget = null) {
    const sim = canTarget ?? this.sim;
    const id = p[0];
    const r = new BufferReader(p, 1);

    switch (id) {
      case COMM.FW_VERSION: {
        const uuid = new Uint8Array([0x3a, 0x00, 0x2e, 0x00, 0x0d, 0x51, 0x36, 0x34, 0x31, 0x39, 0x34, 0x38 + sim.id]);
        this._reply(encodeFwVersion({ major: 6, minor: 5, hwName: '60_MK6 (démo)', uuidBytes: uuid, pairingDone: true }));
        break;
      }
      case COMM.GET_VALUES:
        this._reply(encodeValues(sim.values()));
        break;
      case COMM.SET_MCCONF_TEMP:
      case COMM.SET_MCCONF_TEMP_SETUP: {
        const forward = p[2] === 1;
        const ack = sim.applyMcconfTemp(r, id === COMM.SET_MCCONF_TEMP_SETUP);
        if (forward && !canTarget) this.can.limits = { ...this.sim.limits };
        if (ack && !canTarget) this._reply(new Uint8Array([id]), 40);
        break;
      }
      case COMM.SET_CURRENT:
        sim.override = { current: r.i32() / 1000, until: performance.now() + 1000 };
        break;
      case COMM.SET_CURRENT_BRAKE:
        sim.override = { current: -Math.abs(r.i32() / 1000), until: performance.now() + 1000 };
        break;
      case COMM.ALIVE:
        if (sim.override) sim.override.until = performance.now() + 1000;
        break;
      case COMM.REBOOT:
        this.sim.resetCounters();
        this.can.resetCounters();
        this.bootTime = performance.now();
        break;
      case COMM.PING_CAN:
        this._reply(new Uint8Array([COMM.PING_CAN, 1]), 700);
        break;
      case COMM.GET_MCCONF:
      case COMM.GET_APPCONF: {
        const conf = this._conf(id === COMM.GET_APPCONF ? 'app' : 'mc');
        const out = new Uint8Array(conf.length + 1);
        out[0] = id;
        out.set(conf, 1);
        this._reply(out, 60);
        break;
      }
      case COMM.SET_MCCONF:
      case COMM.SET_APPCONF: {
        const kind = id === COMM.SET_APPCONF ? 'app' : 'mc';
        const data = r.rest();
        const cur = this._conf(kind);
        // Comme le firmware : refus silencieux si la signature ne correspond pas
        if (data.length >= 4 && data[0] === cur[0] && data[1] === cur[1] && data[2] === cur[2] && data[3] === cur[3]) {
          this.confs[kind] = new Uint8Array(data);
          this.confWrites = (this.confWrites || 0) + 1;
          this._reply(new Uint8Array([id]), 120);
        }
        break;
      }
      case COMM.FORWARD_CAN: {
        const target = r.u8();
        if (target === 1) this._handle(r.rest(), this.can);
        break;
      }
      case COMM.TERMINAL_CMD:
        this._terminal(new TextDecoder().decode(r.rest()).trim());
        break;
      default:
        break;
    }
  }

  _terminal(cmd) {
    const s = this.sim;
    const uptime = ((performance.now() - this.bootTime) / 1000).toFixed(1);
    switch (cmd.split(' ')[0]) {
      case 'help': this._print(HELP); break;
      case 'faults': this._print('No faults registered since startup'); break;
      case 'uptime': this._print(`Uptime: ${uptime} s`); break;
      case 'volt': this._print(`Input voltage: ${s.voltage.toFixed(2)}\nSOC (est.): ${cellPercent(s.voltage / CELLS).toFixed(0)} %`); break;
      case 'can_devs': this._print('CAN devices seen on the bus the past second:\nID: 1, Type: VESC'); break;
      case 'hw_status':
        this._print([
          'Firmware: 6.05',
          'Hardware: 60_MK6 (démo)',
          `Mosfet temp: ${s.tempFet.toFixed(2)} degC`,
          `Motor temp: ${s.tempMotor.toFixed(2)} degC`,
          `Input voltage: ${s.voltage.toFixed(2)} V`,
          'Odometer: 1234567 m',
          'Runtime: 4521 h',
        ].join('\n'));
        break;
      case 'foc_state':
        this._print([
          `Mod d:        ${(-0.01).toFixed(2)}`,
          `Mod q:        ${(s.duty * 0.9).toFixed(2)}`,
          `Duty:         ${s.duty.toFixed(2)}`,
          `Vd:           ${(-0.1).toFixed(2)}`,
          `Vq:           ${(s.duty * s.voltage * 0.9).toFixed(2)}`,
          `Iq:           ${s.iMotor.toFixed(2)}`,
          `ERPM:         ${s.erpm.toFixed(0)}`,
        ].join('\n'));
        break;
      default:
        this._print(`Invalid command: ${cmd}\ntype help to list all available commands`);
    }
  }
}
