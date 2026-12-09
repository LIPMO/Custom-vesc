// Transport USB (port série virtuel du VESC) via l'API Web Serial.

export class SerialTransport {
  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  constructor() {
    this.kind = 'usb';
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.onData = null;
    this.onStatus = null;
    this._closing = false;
    this._onDisconnectEvent = this._onDisconnectEvent.bind(this);
  }

  get name() {
    const info = this.port?.getInfo?.();
    if (info?.usbVendorId === 0x0483) return 'VESC USB';
    return 'VESC (série)';
  }

  async connect() {
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: 115200, bufferSize: 8192 });
    this.writer = this.port.writable.getWriter();
    navigator.serial.addEventListener('disconnect', this._onDisconnectEvent);
    this._readLoop();
  }

  async _readLoop() {
    while (this.port?.readable && !this._closing) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) this.onData?.(value);
        }
      } catch (err) {
        if (!this._closing) console.warn('Lecture série interrompue', err);
        break;
      } finally {
        try { this.reader.releaseLock(); } catch { /* déjà libéré */ }
      }
    }
    if (!this._closing) this.onStatus?.('disconnected');
  }

  _onDisconnectEvent(e) {
    if (e.target === this.port || e.port === this.port) {
      if (!this._closing) this.onStatus?.('disconnected');
    }
  }

  async write(data) {
    if (!this.writer) throw new Error('Non connecté');
    await this.writer.write(data);
  }

  async disconnect() {
    this._closing = true;
    navigator.serial.removeEventListener('disconnect', this._onDisconnectEvent);
    try { await this.reader?.cancel(); } catch { /* ignore */ }
    try { this.writer?.releaseLock(); } catch { /* ignore */ }
    try { await this.port?.close(); } catch { /* ignore */ }
  }
}
