// Client VESC indépendant du transport : envoi de commandes, attente des réponses.
import { PacketDecoder, encodePacket } from './packet.js';
import { COMM, encode, decodeValues, decodeFwVersion, decodePingCan } from './commands.js';

export class TimeoutError extends Error {
  constructor(what) {
    super(`Pas de réponse du contrôleur (${what})`);
    this.name = 'TimeoutError';
  }
}

export class VescClient extends EventTarget {
  constructor() {
    super();
    this.transport = null;
    this.connected = false;
    this.localControllerId = null;
    this.waiters = [];
    this.decoder = new PacketDecoder((p) => this._onPacket(p));
    this.stats = { tx: 0, rx: 0, timeouts: 0, rxBytes: 0, txBytes: 0 };
  }

  get crcErrors() { return this.decoder.crcErrors; }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  async connect(transport) {
    if (this.transport) await this.disconnect();
    this.transport = transport;
    this.localControllerId = null;
    this.decoder.reset();
    this.stats = { tx: 0, rx: 0, timeouts: 0, rxBytes: 0, txBytes: 0 };
    transport.onData = (chunk) => {
      this.stats.rxBytes += chunk.length;
      this.decoder.push(chunk);
    };
    transport.onStatus = (status) => this._onTransportStatus(transport, status);
    try {
      await transport.connect();
    } catch (err) {
      if (this.transport === transport) this.transport = null;
      throw err;
    }
    this.connected = true;
    this._emit('status', { status: 'connected', transport });
  }

  _onTransportStatus(transport, status) {
    if (transport !== this.transport) return;
    if (status === 'connected') {
      this.decoder.reset();
      this.connected = true;
    } else {
      this.connected = false;
      this._rejectAll(new Error('Connexion perdue'));
      if (status === 'disconnected') this.transport = null;
    }
    this._emit('status', { status, transport });
  }

  async disconnect() {
    const t = this.transport;
    this.transport = null;
    this.connected = false;
    this._rejectAll(new Error('Déconnecté'));
    if (t) {
      try { await t.disconnect(); } catch (err) { console.warn(err); }
    }
    this._emit('status', { status: 'disconnected', transport: t });
  }

  _rejectAll(err) {
    const list = this.waiters;
    this.waiters = [];
    for (const w of list) {
      clearTimeout(w.timer);
      w.reject(err);
    }
  }

  async send(payload, canId = null) {
    if (!this.transport || !this.connected) throw new Error('Non connecté');
    const body = canId == null ? payload : encode.forwardCan(canId, payload);
    const pkt = encodePacket(body);
    this.stats.tx++;
    this.stats.txBytes += pkt.length;
    await this.transport.write(pkt);
  }

  /** Envoie une commande et attend la réponse portant l'identifiant `responseId`. */
  request(payload, responseId, { timeout = 1000, canId = null, match = null, what = '' } = {}) {
    return new Promise((resolve, reject) => {
      const waiter = { id: responseId, match, resolve, reject };
      waiter.timer = setTimeout(() => {
        this._removeWaiter(waiter);
        this.stats.timeouts++;
        reject(new TimeoutError(what || `commande ${responseId}`));
      }, timeout);
      this.waiters.push(waiter);
      this.send(payload, canId).catch((err) => {
        this._removeWaiter(waiter);
        clearTimeout(waiter.timer);
        reject(err);
      });
    });
  }

  _removeWaiter(w) {
    const i = this.waiters.indexOf(w);
    if (i >= 0) this.waiters.splice(i, 1);
  }

  _onPacket(payload) {
    this.stats.rx++;
    const id = payload[0];
    const body = payload.subarray(1);

    if (id === COMM.PRINT) {
      this._emit('print', new TextDecoder().decode(body));
    }

    for (const w of this.waiters) {
      if (w.id !== id) continue;
      if (w.match && !w.match(body)) continue;
      this._removeWaiter(w);
      clearTimeout(w.timer);
      w.resolve(body);
      break;
    }

    this._emit('packet', { id, body });
  }

  // ------------------------------------------------------------ Commandes

  async getFwVersion() {
    const body = await this.request(encode.fwVersion(), COMM.FW_VERSION, { timeout: 1500, what: 'version firmware' });
    return decodeFwVersion(body);
  }

  async getValues(canId = null) {
    let match;
    if (canId != null) {
      match = (b) => {
        const v = decodeValues(b);
        return v.controllerId === undefined || v.controllerId === canId;
      };
    } else if (this.localControllerId != null) {
      match = (b) => {
        const v = decodeValues(b);
        return v.controllerId === undefined || v.controllerId === this.localControllerId;
      };
    }
    const body = await this.request(encode.getValues(), COMM.GET_VALUES, {
      timeout: canId == null ? 900 : 500,
      canId,
      match,
      what: 'valeurs temps réel',
    });
    const v = decodeValues(body);
    if (canId == null && this.localControllerId == null && v.controllerId !== undefined) {
      this.localControllerId = v.controllerId;
    }
    return v;
  }

  /** Applique une configuration moteur temporaire. Retourne true si acquittée. */
  async setMcconfTemp(opts, setup = false) {
    const payload = encode.mcconfTemp(opts, setup);
    if (!opts.ack) {
      await this.send(payload);
      return true;
    }
    const id = setup ? COMM.SET_MCCONF_TEMP_SETUP : COMM.SET_MCCONF_TEMP;
    await this.request(payload, id, { timeout: 2000, what: 'application du mode' });
    return true;
  }

  /** Configuration complète du contrôleur ('mc' moteur ou 'app' applis) en octets bruts. */
  async getConfRaw(kind = 'mc') {
    const id = kind === 'app' ? COMM.GET_APPCONF : COMM.GET_MCCONF;
    const body = await this.request(encode.getConf(kind), id, { timeout: 5000, what: 'lecture de la configuration' });
    return new Uint8Array(body);
  }

  /** Réécrit une configuration complète (enregistrée dans la mémoire du contrôleur). */
  async setConfRaw(kind, bytes) {
    const id = kind === 'app' ? COMM.SET_APPCONF : COMM.SET_MCCONF;
    await this.request(encode.setConf(kind, bytes), id, { timeout: 8000, what: 'écriture de la configuration' });
    return true;
  }

  async pingCan() {
    const body = await this.request(encode.pingCan(), COMM.PING_CAN, { timeout: 8000, what: 'scan CAN' });
    return decodePingCan(body);
  }

  terminal(cmd) { return this.send(encode.terminal(cmd)); }
  reboot() { return this.send(encode.reboot()); }
  alive() { return this.send(encode.alive()); }
  setCurrent(amps, canId = null) { return this.send(encode.setCurrent(amps), canId); }
  setCurrentBrake(amps, canId = null) { return this.send(encode.setCurrentBrake(amps), canId); }
}
