// Identifiants de commandes et (dé)codage des messages du firmware VESC (bldc 3.x à 6.x).
import { BufferReader, BufferWriter } from './buffer.js';

export const COMM = Object.freeze({
  FW_VERSION: 0,
  GET_VALUES: 4,
  SET_DUTY: 5,
  SET_CURRENT: 6,
  SET_CURRENT_BRAKE: 7,
  SET_RPM: 8,
  TERMINAL_CMD: 20,
  PRINT: 21,
  SET_MCCONF: 13,
  GET_MCCONF: 14,
  SET_APPCONF: 16,
  GET_APPCONF: 17,
  REBOOT: 29,
  ALIVE: 30,
  FORWARD_CAN: 34,
  GET_VALUES_SETUP: 47,
  SET_MCCONF_TEMP: 48,
  SET_MCCONF_TEMP_SETUP: 49,
  GET_VALUES_SELECTIVE: 50,
  PING_CAN: 62,
});

// Valeurs par défaut du firmware pour les limites « illimitées »
export const LIMITS = Object.freeze({
  ERPM_MAX: 100000,
  WATT_MAX: 1500000,
  DUTY_MIN: 0.005,
  DUTY_MAX: 0.95,
});

export const HW_TYPES = ['VESC', 'VESC BMS', 'Module personnalisé'];

// ---------------------------------------------------------------- Encodeurs

const one = (id) => new Uint8Array([id]);

export const encode = {
  fwVersion: () => one(COMM.FW_VERSION),
  getValues: () => one(COMM.GET_VALUES),
  alive: () => one(COMM.ALIVE),
  reboot: () => one(COMM.REBOOT),
  pingCan: () => one(COMM.PING_CAN),
  getConf: (kind) => one(kind === 'app' ? COMM.GET_APPCONF : COMM.GET_MCCONF),
  /** Réécrit une configuration complète, octets bruts tels que lus (signature comprise). */
  setConf: (kind, bytes) => {
    const out = new Uint8Array(bytes.length + 1);
    out[0] = kind === 'app' ? COMM.SET_APPCONF : COMM.SET_MCCONF;
    out.set(bytes, 1);
    return out;
  },

  // Courant moteur en A (le firmware attend des mA)
  setCurrent: (amps) => new BufferWriter(5).u8(COMM.SET_CURRENT).f32(amps, 1e3).toUint8Array(),
  setCurrentBrake: (amps) => new BufferWriter(5).u8(COMM.SET_CURRENT_BRAKE).f32(amps, 1e3).toUint8Array(),
  setDuty: (duty) => new BufferWriter(5).u8(COMM.SET_DUTY).f32(duty, 1e5).toUint8Array(),
  setRpm: (erpm) => new BufferWriter(5).u8(COMM.SET_RPM).i32(Math.round(erpm)).toUint8Array(),

  terminal: (cmd) => new BufferWriter(cmd.length + 1).u8(COMM.TERMINAL_CMD).str(cmd).toUint8Array(),

  forwardCan: (canId, payload) => new BufferWriter(payload.length + 2)
    .u8(COMM.FORWARD_CAN).u8(canId).bytes(payload).toUint8Array(),

  /**
   * Configuration moteur temporaire (profils / modes de vitesse).
   * Avec setup=false (COMM_SET_MCCONF_TEMP) les limites de vitesse sont en ERPM.
   * Avec setup=true (COMM_SET_MCCONF_TEMP_SETUP) elles sont en m/s et le
   * firmware les convertit avec la roue / démultiplication de sa propre config.
   */
  mcconfTemp(o, setup = false) {
    const w = new BufferWriter(48)
      .u8(setup ? COMM.SET_MCCONF_TEMP_SETUP : COMM.SET_MCCONF_TEMP)
      .bool(o.store)
      .bool(o.forwardCan)
      .bool(o.ack)
      .bool(o.divideByControllers)
      .float32Auto(o.currentMinScale)
      .float32Auto(o.currentMaxScale)
      .float32Auto(o.speedMin)
      .float32Auto(o.speedMax)
      .float32Auto(o.dutyMin)
      .float32Auto(o.dutyMax)
      .float32Auto(o.wattMin)
      .float32Auto(o.wattMax);
    // Limites de courant batterie : facultatives (firmware 5.2+, ignorées avant)
    if (Number.isFinite(o.inCurrentMin) && Number.isFinite(o.inCurrentMax)) {
      w.float32Auto(o.inCurrentMin).float32Auto(o.inCurrentMax);
    }
    return w.toUint8Array();
  },
};

// ---------------------------------------------------------------- Décodeurs

/**
 * Décode la réponse à COMM_GET_VALUES (payload sans l'octet de commande).
 * Lecture défensive : les vieux firmwares envoient moins de champs.
 */
export function decodeValues(payload, mask = 0xffffffff) {
  const r = payload instanceof BufferReader ? payload : new BufferReader(payload);
  const v = {};
  const bit = (n) => (mask >>> n) & 1;
  const field = (n, size, fn) => {
    if (!bit(n)) return true;
    if (!r.has(size)) return false;
    fn();
    return true;
  };

  const steps = [
    () => field(0, 2, () => { v.tempFet = r.f16(1e1); }),
    () => field(1, 2, () => { v.tempMotor = r.f16(1e1); }),
    () => field(2, 4, () => { v.currentMotor = r.f32(1e2); }),
    () => field(3, 4, () => { v.currentIn = r.f32(1e2); }),
    () => field(4, 4, () => { v.id = r.f32(1e2); }),
    () => field(5, 4, () => { v.iq = r.f32(1e2); }),
    () => field(6, 2, () => { v.duty = r.f16(1e3); }),
    () => field(7, 4, () => { v.erpm = r.f32(1e0); }),
    () => field(8, 2, () => { v.voltage = r.f16(1e1); }),
    () => field(9, 4, () => { v.ah = r.f32(1e4); }),
    () => field(10, 4, () => { v.ahCharged = r.f32(1e4); }),
    () => field(11, 4, () => { v.wh = r.f32(1e4); }),
    () => field(12, 4, () => { v.whCharged = r.f32(1e4); }),
    () => field(13, 4, () => { v.tach = r.i32(); }),
    () => field(14, 4, () => { v.tachAbs = r.i32(); }),
    () => field(15, 1, () => { v.fault = r.u8(); }),
    () => field(16, 4, () => { v.pidPos = r.f32(1e6); }),
    () => field(17, 1, () => { v.controllerId = r.u8(); }),
    () => field(18, 6, () => { v.tempMos = [r.f16(1e1), r.f16(1e1), r.f16(1e1)]; }),
    () => field(19, 4, () => { v.vd = r.f32(1e3); }),
    () => field(20, 4, () => { v.vq = r.f32(1e3); }),
    () => field(21, 1, () => {
      const s = r.u8();
      v.status = s;
      v.timeout = !!(s & 1);
      v.killSwitch = !!(s & 2);
    }),
  ];

  for (const step of steps) if (!step()) break;
  return v;
}

/** Encode des valeurs comme le firmware (utilisé par le simulateur et les tests). */
export function encodeValues(v) {
  const w = new BufferWriter(80).u8(COMM.GET_VALUES);
  w.f16(v.tempFet ?? 0, 1e1);
  w.f16(v.tempMotor ?? 0, 1e1);
  w.f32(v.currentMotor ?? 0, 1e2);
  w.f32(v.currentIn ?? 0, 1e2);
  w.f32(v.id ?? 0, 1e2);
  w.f32(v.iq ?? 0, 1e2);
  w.f16(v.duty ?? 0, 1e3);
  w.f32(v.erpm ?? 0, 1e0);
  w.f16(v.voltage ?? 0, 1e1);
  w.f32(v.ah ?? 0, 1e4);
  w.f32(v.ahCharged ?? 0, 1e4);
  w.f32(v.wh ?? 0, 1e4);
  w.f32(v.whCharged ?? 0, 1e4);
  w.i32(v.tach ?? 0);
  w.i32(v.tachAbs ?? 0);
  w.u8(v.fault ?? 0);
  w.f32(v.pidPos ?? 0, 1e6);
  w.u8(v.controllerId ?? 0);
  const mos = v.tempMos ?? [v.tempFet ?? 0, v.tempFet ?? 0, v.tempFet ?? 0];
  for (const t of mos) w.f16(t, 1e1);
  w.f32(v.vd ?? 0, 1e3);
  w.f32(v.vq ?? 0, 1e3);
  w.u8(v.status ?? 0);
  return w.toUint8Array();
}

export function decodeFwVersion(payload) {
  const r = payload instanceof BufferReader ? payload : new BufferReader(payload);
  const fw = { major: r.u8(), minor: r.u8() };
  fw.version = `${fw.major}.${String(fw.minor).padStart(2, '0')}`;
  fw.hwName = r.has(1) ? r.cstr() : '';
  if (r.has(12)) {
    fw.uuid = Array.from(r.bytes(12), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  if (r.has(1)) fw.pairingDone = r.bool();
  if (r.has(1)) fw.testVersion = r.u8();
  if (r.has(1)) {
    fw.hwType = r.u8();
    fw.hwTypeName = HW_TYPES[fw.hwType] ?? `Type ${fw.hwType}`;
  }
  if (r.has(1)) fw.customConfigs = r.u8();
  return fw;
}

export function encodeFwVersion(fw) {
  const w = new BufferWriter(64).u8(COMM.FW_VERSION).u8(fw.major).u8(fw.minor).str(fw.hwName, true);
  const uuid = fw.uuidBytes ?? new Uint8Array(12);
  w.bytes(uuid).u8(fw.pairingDone ? 1 : 0).u8(fw.testVersion ?? 0).u8(fw.hwType ?? 0).u8(0);
  return w.toUint8Array();
}

export function decodePingCan(payload) {
  return Array.from(payload);
}

/** Signature d'une configuration sérialisée (4 premiers octets) : propre à la version du firmware. */
export function confSignature(bytes) {
  if (!bytes || bytes.length < 4) return null;
  return ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
}
