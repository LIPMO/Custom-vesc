// Transport Bluetooth Low Energy (module BLE VESC / VESC Express : service Nordic UART).

export const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // écriture vers le VESC
export const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // notifications du VESC

const CHUNK = 20; // MTU par défaut (23) - 3 : accepté par tous les modules

export class BleTransport {
  static isSupported() {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
  }

  constructor({ acceptAllDevices = false, autoReconnect = true } = {}) {
    this.kind = 'ble';
    this.acceptAllDevices = acceptAllDevices;
    this.autoReconnect = autoReconnect;
    this.device = null;
    this.rx = null;
    this.tx = null;
    this.onData = null;
    this.onStatus = null;
    this._queue = Promise.resolve();
    this._closing = false;
    this._onNotify = this._onNotify.bind(this);
    this._onGattDisconnected = this._onGattDisconnected.bind(this);
  }

  get name() {
    return this.device?.name || 'VESC Bluetooth';
  }

  async connect() {
    const options = this.acceptAllDevices
      ? { acceptAllDevices: true, optionalServices: [NUS_SERVICE] }
      : {
        filters: [
          { services: [NUS_SERVICE] },
          { namePrefix: 'VESC' },
          { namePrefix: 'Vesc' },
          { namePrefix: 'FLIPSKY' },
          { namePrefix: 'Flipsky' },
          { namePrefix: 'MAKERBASE' },
          { namePrefix: 'ENNOID' },
          { namePrefix: 'Trampa' },
          { namePrefix: 'Spintend' },
          { namePrefix: 'Ubox' },
        ],
        optionalServices: [NUS_SERVICE],
      };

    this.device = await navigator.bluetooth.requestDevice(options);
    this.device.addEventListener('gattserverdisconnected', this._onGattDisconnected);
    await this._connectGatt();
  }

  async _connectGatt() {
    const server = await this.device.gatt.connect();
    let service;
    try {
      service = await server.getPrimaryService(NUS_SERVICE);
    } catch {
      throw new Error("Cet appareil n'expose pas le service UART VESC. Est-ce bien un module BLE VESC ?");
    }
    this.rx = await service.getCharacteristic(NUS_RX);
    this.tx = await service.getCharacteristic(NUS_TX);
    this.tx.addEventListener('characteristicvaluechanged', this._onNotify);
    await this.tx.startNotifications();
  }

  _onNotify(event) {
    const dv = event.target.value;
    this.onData?.(new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength)));
  }

  async _onGattDisconnected() {
    if (this._closing) return;
    if (!this.autoReconnect) {
      this.onStatus?.('disconnected');
      return;
    }
    this.onStatus?.('reconnecting');
    for (let attempt = 1; attempt <= 6 && !this._closing; attempt++) {
      await new Promise((r) => setTimeout(r, Math.min(1000 * attempt, 4000)));
      if (this._closing) return;
      try {
        await this._connectGatt();
        this.onStatus?.('connected');
        return;
      } catch (err) {
        console.warn(`Reconnexion BLE ${attempt} échouée`, err);
      }
    }
    if (!this._closing) this.onStatus?.('disconnected');
  }

  write(data) {
    // Les opérations GATT ne peuvent pas se chevaucher : file d'attente.
    const job = this._queue.then(async () => {
      if (!this.rx) throw new Error('Non connecté');
      const noResp = this.rx.properties.writeWithoutResponse && this.rx.writeValueWithoutResponse;
      for (let i = 0; i < data.length; i += CHUNK) {
        const part = data.slice(i, i + CHUNK);
        if (noResp) await this.rx.writeValueWithoutResponse(part);
        else if (this.rx.writeValueWithResponse) await this.rx.writeValueWithResponse(part);
        else await this.rx.writeValue(part);
      }
    });
    this._queue = job.catch(() => {});
    return job;
  }

  async disconnect() {
    this._closing = true;
    try {
      this.tx?.removeEventListener('characteristicvaluechanged', this._onNotify);
      if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    } finally {
      this.device?.removeEventListener('gattserverdisconnected', this._onGattDisconnected);
    }
  }
}
