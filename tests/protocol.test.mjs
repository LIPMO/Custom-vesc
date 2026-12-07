// Tests du protocole VESC : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { crc16, encodePacket, PacketDecoder } from '../js/vesc/packet.js';
import { BufferReader, BufferWriter } from '../js/vesc/buffer.js';
import { COMM, encode, decodeValues, encodeValues, decodeFwVersion, encodeFwVersion } from '../js/vesc/commands.js';
import { VescClient } from '../js/vesc/client.js';
import { DemoTransport, SIM_VEHICLE } from '../js/vesc/transports/demo.js';
import { speedFromErpm, erpmFromSpeed, metersFromTach } from '../js/units.js';
import { cellPercent, cellVoltage, packPercent } from '../js/battery.js';

test('CRC16 XMODEM', () => {
  assert.equal(crc16(new TextEncoder().encode('123456789')), 0x31c3);
});

test('trame courte : GET_VALUES', () => {
  const pkt = encodePacket(new Uint8Array([COMM.GET_VALUES]));
  // Trame de référence envoyée par VESC Tool
  assert.deepEqual(Array.from(pkt), [0x02, 0x01, 0x04, 0x40, 0x84, 0x03]);
});

test('trame moyenne (> 255 octets) et décodage par morceaux', () => {
  const payload = new Uint8Array(600).map((_, i) => i & 0xff);
  const pkt = encodePacket(payload);
  assert.equal(pkt[0], 3);
  const got = [];
  const dec = new PacketDecoder((p) => got.push(p));
  dec.push(new Uint8Array([0x00, 0x99, 0x02])); // octets parasites
  for (let i = 0; i < pkt.length; i += 7) dec.push(pkt.subarray(i, i + 7));
  assert.equal(got.length, 1);
  assert.deepEqual(got[0], payload);
});

test('trame corrompue ignorée, la suivante est lue', () => {
  const good = encodePacket(new Uint8Array([1, 2, 3]));
  const bad = encodePacket(new Uint8Array([9, 9, 9]));
  bad[4] ^= 0xff;
  const got = [];
  const dec = new PacketDecoder((p) => got.push(Array.from(p)));
  dec.push(new Uint8Array([...bad, ...good]));
  assert.deepEqual(got, [[1, 2, 3]]);
  assert.ok(dec.crcErrors >= 1);
});

test('float32_auto == IEEE-754 big-endian', () => {
  const w = new BufferWriter().float32Auto(0.75).float32Auto(-1234.5).float32Auto(1e-40);
  const r = new BufferReader(w.toUint8Array());
  assert.equal(r.float32Auto(), 0.75);
  assert.equal(r.float32Auto(), -1234.5);
  assert.equal(r.float32Auto(), 0);
  // 1.0 = 0x3F800000 dans le firmware
  assert.deepEqual(Array.from(new BufferWriter().float32Auto(1).toUint8Array()), [0x3f, 0x80, 0, 0]);
});

test('valeurs temps réel : aller-retour', () => {
  const v = {
    tempFet: 41.3, tempMotor: 55.2, currentMotor: 23.45, currentIn: -4.12, duty: 0.456,
    erpm: 12345, voltage: 50.3, ah: 1.2345, ahCharged: 0.1234, wh: 61.5, whCharged: 6.2,
    tach: 123456, tachAbs: 234567, fault: 5, controllerId: 3,
  };
  const enc = encodeValues(v);
  assert.equal(enc[0], COMM.GET_VALUES);
  const d = decodeValues(enc.subarray(1));
  assert.equal(d.tempFet, 41.3);
  assert.equal(d.currentMotor, 23.45);
  assert.equal(d.currentIn, -4.12);
  assert.equal(d.duty, 0.456);
  assert.equal(d.erpm, 12345);
  assert.equal(d.voltage, 50.3);
  assert.equal(d.tachAbs, 234567);
  assert.equal(d.fault, 5);
  assert.equal(d.controllerId, 3);
});

test('valeurs : paquet tronqué (vieux firmware) décodé sans erreur', () => {
  const enc = encodeValues({ tempFet: 30, voltage: 40, fault: 0 });
  const d = decodeValues(enc.subarray(1, 1 + 53)); // jusqu'au code défaut
  assert.equal(d.tempFet, 30);
  assert.equal(d.voltage, 40);
  assert.equal(d.fault, 0);
  assert.equal(d.controllerId, undefined);
});

test('version firmware', () => {
  const enc = encodeFwVersion({ major: 6, minor: 5, hwName: '60_MK6', pairingDone: true });
  const fw = decodeFwVersion(enc.subarray(1));
  assert.equal(fw.version, '6.05');
  assert.equal(fw.hwName, '60_MK6');
  assert.equal(fw.uuid.length, 24);
});

test('COMM_SET_MCCONF_TEMP : disposition des champs', () => {
  const p = encode.mcconfTemp({
    store: false, forwardCan: true, ack: true, divideByControllers: true,
    currentMinScale: 1, currentMaxScale: 0.5, speedMin: -20000, speedMax: 20000,
    dutyMin: 0.005, dutyMax: 0.95, wattMin: -1.5e6, wattMax: 800,
  });
  assert.equal(p.length, 1 + 4 + 8 * 4);
  assert.deepEqual(Array.from(p.subarray(0, 5)), [COMM.SET_MCCONF_TEMP, 0, 1, 1, 1]);
  const r = new BufferReader(p, 5);
  assert.equal(r.float32Auto(), 1);
  assert.equal(r.float32Auto(), 0.5);
  assert.equal(r.float32Auto(), -20000);
  assert.equal(r.float32Auto(), 20000);
  // avec limites batterie
  const p2 = encode.mcconfTemp({
    store: true, forwardCan: false, ack: false, divideByControllers: false,
    currentMinScale: 1, currentMaxScale: 1, speedMin: -1, speedMax: 1,
    dutyMin: 0.005, dutyMax: 0.95, wattMin: -1, wattMax: 1, inCurrentMin: -10, inCurrentMax: 30,
  }, true);
  assert.equal(p2[0], COMM.SET_MCCONF_TEMP_SETUP);
  assert.equal(p2.length, 1 + 4 + 10 * 4);
});

test('conversions véhicule', () => {
  const veh = { motorPoles: 30, gearRatio: 1, wheelDiameterMm: 254 };
  const erpm = erpmFromSpeed(25, veh);
  assert.ok(Math.abs(speedFromErpm(erpm, veh) - 25) < 1e-9);
  // 1 tour de roue = 6 * 15 pas = 90 pas
  assert.ok(Math.abs(metersFromTach(90, veh) - Math.PI * 0.254) < 1e-9);
});

test('batterie', () => {
  assert.equal(cellPercent(4.2), 100);
  assert.equal(cellPercent(3.0), 0);
  assert.ok(Math.abs(cellPercent(cellVoltage(63)) - 63) < 1e-6);
  assert.ok(Math.abs(packPercent(13 * 3.8, { cells: 13, chemistry: 'liion' }) - 50) < 1e-6);
});

test('client + VESC simulé : version, valeurs, mode, terminal, CAN', async () => {
  const client = new VescClient();
  await client.connect(new DemoTransport());
  try {
    const fw = await client.getFwVersion();
    assert.equal(fw.version, '6.05');

    await new Promise((r) => setTimeout(r, 300));
    const v = await client.getValues();
    assert.ok(v.voltage > 40 && v.voltage < 55);
    assert.equal(v.controllerId, 0);

    const erpmMax = erpmFromSpeed(20, SIM_VEHICLE);
    const ok = await client.setMcconfTemp({
      store: false, forwardCan: true, ack: true, divideByControllers: true,
      currentMinScale: 1, currentMaxScale: 0.8, speedMin: -erpmMax, speedMax: erpmMax,
      dutyMin: 0.005, dutyMax: 0.95, wattMin: -1.5e6, wattMax: 1.5e6,
    });
    assert.equal(ok, true);
    assert.ok(Math.abs(client.transport.sim.limits.erpmMax - erpmMax) < 0.01);

    const printed = new Promise((resolve) => client.addEventListener('print', (e) => resolve(e.detail), { once: true }));
    await client.terminal('faults');
    assert.match(await printed, /No faults/);

    const ids = await client.pingCan();
    assert.deepEqual(ids, [1]);
    const canV = await client.getValues(1);
    assert.equal(canV.controllerId, 1);
  } finally {
    await client.disconnect();
  }
});

// ------------------------------------------------------------ Logique appli
import { modeToMcconf } from '../js/modes.js';
import { TripRecorder } from '../js/trip.js';
import { DEFAULT_SETTINGS, DEFAULT_MODES } from '../js/store.js';

test('mode → configuration temporaire', () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  const normal = DEFAULT_MODES.find((m) => m.id === 'normal');
  const { opts, setup } = modeToMcconf(normal, settings);
  assert.equal(setup, false);
  assert.ok(Math.abs(opts.speedMax - erpmFromSpeed(25, settings.vehicle)) < 1e-6);
  assert.equal(opts.speedMin, -opts.speedMax); // marche arrière identique
  assert.equal(opts.currentMaxScale, 0.8);
  assert.equal(opts.wattMax, 1500000);
  assert.equal(opts.inCurrentMax, undefined);

  // Verrou : plus d'accélération, frein conservé
  const lock = modeToMcconf(normal, settings, { lock: true }).opts;
  assert.equal(lock.currentMaxScale, 0);
  assert.equal(lock.currentMinScale, 1);

  // Méthode « setup » : vitesse en m/s, limites batterie
  settings.modeOptions.method = 'setup';
  const m = { ...normal, speedRev: 10, wattMax: 800, battery: { enabled: true, max: 25, regen: 8 } };
  const s2 = modeToMcconf(m, settings);
  assert.equal(s2.setup, true);
  assert.ok(Math.abs(s2.opts.speedMax - 25 / 3.6) < 1e-9);
  assert.ok(Math.abs(s2.opts.speedMin + 10 / 3.6) < 1e-9);
  assert.equal(s2.opts.wattMax, 800);
  assert.equal(s2.opts.inCurrentMin, -8);
  assert.equal(s2.opts.inCurrentMax, 25);

  // Sans limite
  const unl = modeToMcconf(DEFAULT_MODES.find((x) => x.id === 'unlimited'), DEFAULT_SETTINGS).opts;
  assert.equal(unl.speedMax, 100000);
});

test('trajet : distance, énergie, redémarrage du VESC', () => {
  const veh = { motorPoles: 30, gearRatio: 1, wheelDiameterMm: 254 };
  const trip = new TripRecorder();
  const base = { speed: 20, power: 500, voltage: 50, currentMotorTotal: 20, tempFetMax: 30, tempMotorMax: 30, batteryPct: 80 };
  let t = Date.now();
  trip.update({ ...base, t, tachAbs: 1000, whTotal: 10, whChargedTotal: 1, ahTotal: 0.2, ahChargedTotal: 0 }, veh);
  t += 1000;
  trip.update({ ...base, t, tachAbs: 1090, whTotal: 10.5, whChargedTotal: 1, ahTotal: 0.21, ahChargedTotal: 0 }, veh);
  assert.ok(Math.abs(trip.data.distanceM - Math.PI * 0.254) < 1e-9);
  assert.ok(Math.abs(trip.data.whUsed - 0.5) < 1e-9);
  // Redémarrage : compteurs remis à zéro → pas de distance négative ni de saut
  t += 1000;
  trip.update({ ...base, t, tachAbs: 0, whTotal: 0, whChargedTotal: 0, ahTotal: 0, ahChargedTotal: 0 }, veh);
  t += 1000;
  trip.update({ ...base, t, tachAbs: 90, whTotal: 0.2, whChargedTotal: 0, ahTotal: 0, ahChargedTotal: 0 }, veh);
  assert.ok(Math.abs(trip.data.distanceM - 2 * Math.PI * 0.254) < 1e-9);
  assert.ok(Math.abs(trip.data.whUsed - 0.7) < 1e-9);
});
