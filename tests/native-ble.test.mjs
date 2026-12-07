// Transport Bluetooth natif (APK) : un faux module Capacitor relié au VESC simulé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VescClient } from '../js/vesc/client.js';
import { DemoTransport } from '../js/vesc/transports/demo.js';
import { NUS_SERVICE, NUS_RX, NUS_TX } from '../js/vesc/transports/ble.js';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

function fakeBleClient({ withNus = true } = {}) {
  const sim = new DemoTransport();
  const log = { writes: [], maxChunk: 0, connects: 0, priority: null, initOptions: null };
  let notify = null;
  let onDisconnect = null;
  const client = {
    log,
    sim,
    async initialize(o) { log.initOptions = o; },
    async isEnabled() { return true; },
    async requestEnable() {},
    async connect(id, onDisc) {
      log.connects++;
      onDisconnect = onDisc;
      if (!sim.timer) await sim.connect();
      sim.onData = (bytes) => notify?.(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    },
    async getServices() {
      if (!withNus) return [{ uuid: '0000180f-0000-1000-8000-00805f9b34fb', characteristics: [] }];
      return [{
        uuid: NUS_SERVICE.toUpperCase(), // Android renvoie parfois les UUID en majuscules
        characteristics: [
          { uuid: NUS_RX, properties: { writeWithoutResponse: true, write: true } },
          { uuid: NUS_TX, properties: { notify: true } },
        ],
      }];
    },
    async requestConnectionPriority(id, p) { log.priority = p; },
    async startNotifications(id, s, c, cb) {
      assert.equal(s, NUS_SERVICE);
      assert.equal(c, NUS_TX);
      notify = cb;
    },
    async stopNotifications() { notify = null; },
    async writeWithoutResponse(id, s, c, dv) {
      assert.equal(c, NUS_RX);
      assert.ok(dv instanceof DataView);
      log.maxChunk = Math.max(log.maxChunk, dv.byteLength);
      const bytes = new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
      log.writes.push(bytes);
      await sim.write(bytes);
    },
    async write() { throw new Error('write avec réponse inattendu'); },
    async disconnect() {
      notify = null;
      await sim.disconnect();
    },
    dropLink() { onDisconnect?.('AA:BB'); },
  };
  return client;
}

test('Bluetooth natif : connexion, autorisations, échanges, mémorisation', async () => {
  const ble = fakeBleClient();
  globalThis.window = { CustomVescNative: { BleClient: ble } };
  const { NativeBleTransport, lastBleDevice } = await import('../js/vesc/transports/native-ble.js');
  assert.equal(NativeBleTransport.isSupported(), true);

  const client = new VescClient();
  await client.connect(new NativeBleTransport({ device: { deviceId: 'AA:BB', name: 'VESC BLE UART' }, autoReconnect: true }));
  try {
    assert.deepEqual(ble.log.initOptions, { androidNeverForLocation: true });
    assert.equal(ble.log.priority, 1);
    assert.equal(client.transport.name, 'VESC BLE UART');

    const fw = await client.getFwVersion();
    assert.equal(fw.version, '6.05');
    const v = await client.getValues();
    assert.ok(v.voltage > 40);

    const printed = new Promise((resolve) => client.addEventListener('print', (e) => resolve(e.detail), { once: true }));
    await client.terminal('help');
    assert.match(await printed, /faults/);

    // trame de mode (~50 octets) découpée en paquets de 20 octets, avec accusé de réception
    const before = ble.log.writes.length;
    const ok = await client.setMcconfTemp({
      store: false, forwardCan: false, ack: true, divideByControllers: false,
      currentMinScale: 1, currentMaxScale: 0.5, speedMin: -20000, speedMax: 20000,
      dutyMin: 0.005, dutyMax: 0.95, wattMin: -1.5e6, wattMax: 800,
    });
    assert.equal(ok, true);
    assert.ok(ble.log.writes.length - before >= 3);
    assert.equal(ble.log.maxChunk, 20);
    assert.equal(ble.sim.sim.limits.wattMax, 800);

    assert.deepEqual(lastBleDevice(), { deviceId: 'AA:BB', name: 'VESC BLE UART' });

    // coupure de liaison : reconnexion automatique
    const statuses = [];
    client.addEventListener('status', (e) => statuses.push(e.detail.status));
    ble.dropLink();
    await new Promise((r) => setTimeout(r, 1300));
    assert.deepEqual(statuses, ['reconnecting', 'connected']);
    assert.equal(ble.log.connects, 2);
    const fw2 = await client.getFwVersion();
    assert.equal(fw2.version, '6.05');
  } finally {
    await client.disconnect();
  }
});

test('Bluetooth natif : appareil sans service UART VESC refusé', async () => {
  globalThis.window = { CustomVescNative: { BleClient: fakeBleClient({ withNus: false }) } };
  const { NativeBleTransport } = await import('../js/vesc/transports/native-ble.js');
  const t = new NativeBleTransport({ device: { deviceId: 'CC:DD', name: 'Montre' } });
  await assert.rejects(t.connect(), /service UART VESC/);
});

test('Bluetooth natif : reconnaissance des modules VESC au scan', async () => {
  const { looksLikeVesc } = await import('../js/vesc/transports/native-ble.js');
  assert.equal(looksLikeVesc({ device: { deviceId: '1', name: 'VESC 6 BLE' } }), true);
  assert.equal(looksLikeVesc({ device: { deviceId: '2' }, localName: 'Flipsky-75100' }), true);
  assert.equal(looksLikeVesc({ device: { deviceId: '3', name: 'Mi Band' }, uuids: [NUS_SERVICE.toUpperCase()] }), true);
  assert.equal(looksLikeVesc({ device: { deviceId: '4', name: 'Mi Band' }, uuids: [] }), false);
});
