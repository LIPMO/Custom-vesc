// Transport Bluetooth natif (APK Android) : même protocole que ble.js (service Nordic UART),
// mais via le module Capacitor « bluetooth-le », car la WebView Android n'a pas le Bluetooth web.
import { NUS_SERVICE, NUS_RX, NUS_TX } from './ble.js';

const CHUNK = 20;
const LAST_DEVICE_KEY = 'custom-vesc.lastBleDevice';

export const VESC_NAME_PREFIXES = ['vesc', 'flipsky', 'makerbase', 'ennoid', 'trampa', 'spintend', 'ubox', 'maytech', 'stormcore', 'thor'];

const sameUuid = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** Ce résultat de scan ressemble-t-il à un module VESC ? */
export function looksLikeVesc(result) {
  const name = (result?.localName || result?.device?.name || '').toLowerCase();
  const uuids = result?.uuids || result?.device?.uuids || [];
  return uuids.some((u) => sameUuid(u, NUS_SERVICE)) || VESC_NAME_PREFIXES.some((p) => name.startsWith(p));
}

export function lastBleDevice() {
  try {
    return JSON.parse(localStorage.getItem(LAST_DEVICE_KEY)) || null;
  } catch {
    return null;
  }
}

function rememberDevice(device) {
  try {
    localStorage.setItem(LAST_DEVICE_KEY, JSON.stringify({ deviceId: device.deviceId, name: device.name || '' }));
  } catch { /* stockage plein */ }
}

function bleClient() {
  return window.CustomVescNative?.BleClient;
}

let initialized = false;
/** Demande les autorisations (appareils à proximité) et l'activation du Bluetooth. */
export async function ensureBle({ interactive = true } = {}) {
  const ble = bleClient();
  if (!ble) throw new Error('Module Bluetooth natif absent');
  if (!initialized) {
    try {
      await ble.initialize({ androidNeverForLocation: true });
    } catch (err) {
      const e = new Error("Autorisez « Appareils à proximité » (Bluetooth) pour RideDash dans les réglages Android, puis réessayez.");
      e.name = 'PermissionError';
      e.cause = err;
      throw e;
    }
    initialized = true;
  }
  if (!(await ble.isEnabled())) {
    if (!interactive) {
      const e = new Error('Bluetooth désactivé');
      e.name = 'BluetoothOffError';
      throw e;
    }
    try {
      await ble.requestEnable();
    } catch { /* refus : vérifié juste après */ }
    if (!(await ble.isEnabled())) {
      const e = new Error('Activez le Bluetooth du téléphone pour vous connecter.');
      e.name = 'BluetoothOffError';
      throw e;
    }
  }
  return ble;
}

/**
 * Recherche des appareils BLE. onResult(result) est appelé à chaque annonce reçue.
 * Renvoie une fonction d'arrêt.
 */
export async function startScan(onResult) {
  const ble = await ensureBle();
  await ble.requestLEScan({ allowDuplicates: false }, onResult);
  let stopped = false;
  return async () => {
    if (stopped) return;
    stopped = true;
    try { await ble.stopLEScan(); } catch { /* déjà arrêté */ }
  };
}

export class NativeBleTransport {
  static isSupported() {
    return !!bleClient();
  }

  /**
   * @param {object} o
   * @param {{deviceId: string, name?: string}} o.device appareil choisi (écran de recherche)
   * @param {boolean} [o.autoReconnect]
   */
  constructor({ device, autoReconnect = true, interactive = true } = {}) {
    this.kind = 'ble';
    this.device = device;
    this.autoReconnect = autoReconnect;
    this.interactive = interactive;
    this.onData = null;
    this.onStatus = null;
    this.writeWithoutResponse = true;
    this._queue = Promise.resolve();
    this._closing = false;
    this._connected = false;
    this._reconnecting = false;
  }

  get name() {
    return this.device?.name || 'VESC Bluetooth';
  }

  async connect() {
    if (!this.device?.deviceId) throw new Error('Aucun appareil choisi');
    await ensureBle({ interactive: this.interactive });
    await this._open();
    rememberDevice(this.device);
  }

  async _open() {
    const ble = bleClient();
    const id = this.device.deviceId;
    await ble.connect(id, () => this._onDisconnected(), { timeout: 15000 });
    try {
      const services = await ble.getServices(id);
      const nus = services.find((s) => sameUuid(s.uuid, NUS_SERVICE));
      if (!nus) {
        const e = new Error("Cet appareil n'expose pas le service UART VESC. Est-ce bien un module BLE VESC ?");
        e.name = 'NotVescError';
        throw e;
      }
      const rx = nus.characteristics?.find((c) => sameUuid(c.uuid, NUS_RX));
      if (!rx || !nus.characteristics?.some((c) => sameUuid(c.uuid, NUS_TX))) throw new Error('Service UART VESC incomplet');
      this.writeWithoutResponse = !!rx.properties?.writeWithoutResponse;
      try {
        await ble.requestConnectionPriority(id, 1); // CONNECTION_PRIORITY_HIGH : télémétrie plus fluide
      } catch { /* facultatif */ }
      await ble.startNotifications(id, NUS_SERVICE, NUS_TX, (dv) => {
        this.onData?.(new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength)));
      });
      this._connected = true;
    } catch (err) {
      try { await ble.disconnect(id); } catch { /* déjà déconnecté */ }
      throw err;
    }
  }

  async _onDisconnected() {
    const was = this._connected;
    this._connected = false;
    if (this._closing || this._reconnecting || !was) return;
    if (!this.autoReconnect) {
      this.onStatus?.('disconnected');
      return;
    }
    this._reconnecting = true;
    this.onStatus?.('reconnecting');
    try {
      for (let attempt = 1; attempt <= 6 && !this._closing; attempt++) {
        await new Promise((r) => setTimeout(r, Math.min(1000 * attempt, 4000)));
        if (this._closing) return;
        try {
          await this._open();
          this.onStatus?.('connected');
          return;
        } catch (err) {
          console.warn(`Reconnexion BLE ${attempt} échouée`, err);
        }
      }
      if (!this._closing) this.onStatus?.('disconnected');
    } finally {
      this._reconnecting = false;
    }
  }

  write(data) {
    const job = this._queue.then(async () => {
      if (!this._connected) throw new Error('Non connecté');
      const ble = bleClient();
      const id = this.device.deviceId;
      for (let i = 0; i < data.length; i += CHUNK) {
        const part = data.slice(i, i + CHUNK);
        const dv = new DataView(part.buffer, part.byteOffset, part.byteLength);
        if (this.writeWithoutResponse) await ble.writeWithoutResponse(id, NUS_SERVICE, NUS_RX, dv);
        else await ble.write(id, NUS_SERVICE, NUS_RX, dv);
      }
    });
    this._queue = job.catch(() => {});
    return job;
  }

  async disconnect() {
    this._closing = true;
    const ble = bleClient();
    const id = this.device?.deviceId;
    if (!ble || !id) return;
    try { await ble.stopNotifications(id, NUS_SERVICE, NUS_TX); } catch { /* déjà arrêté */ }
    try { await ble.disconnect(id); } catch { /* déjà déconnecté */ }
    this._connected = false;
  }
}
