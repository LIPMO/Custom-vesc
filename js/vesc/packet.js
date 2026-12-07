// Encapsulation des paquets VESC :
//   [2][len:1]            payload [crc16:2][3]   (len <= 255)
//   [3][len:2]            payload [crc16:2][3]   (len <= 65535)
//   [4][len:3]            payload [crc16:2][3]
// CRC16 CCITT (XMODEM) : polynôme 0x1021, valeur initiale 0.

const CRC_TABLE = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let j = 0; j < 8; j++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1;
    t[i] = c & 0xffff;
  }
  return t;
})();

export function crc16(data) {
  let crc = 0;
  for (let i = 0; i < data.length; i++) {
    crc = (CRC_TABLE[((crc >> 8) ^ data[i]) & 0xff] ^ (crc << 8)) & 0xffff;
  }
  return crc;
}

// Taille maximale acceptée à la réception : bien au-delà des paquets que
// l'appli lit, et assez basse pour ne pas rester bloqué sur un faux en-tête.
export const MAX_RX_PAYLOAD = 16384;

export function encodePacket(payload) {
  const len = payload.length;
  let header;
  if (len <= 0xff) header = [2, len];
  else if (len <= 0xffff) header = [3, len >> 8, len & 0xff];
  else header = [4, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff];

  const crc = crc16(payload);
  const out = new Uint8Array(header.length + len + 3);
  out.set(header, 0);
  out.set(payload, header.length);
  out[header.length + len] = crc >> 8;
  out[header.length + len + 1] = crc & 0xff;
  out[header.length + len + 2] = 3;
  return out;
}

// Décodeur de flux : accepte des morceaux de n'importe quelle taille
// (notifications BLE de 20 octets, lectures série...) et émet les payloads.
export class PacketDecoder {
  constructor(onPacket) {
    this.onPacket = onPacket;
    this.buf = new Uint8Array(0);
    this.crcErrors = 0;
  }

  reset() {
    this.buf = new Uint8Array(0);
  }

  push(chunk) {
    if (!chunk || chunk.length === 0) return;
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf, 0);
    merged.set(chunk, this.buf.length);
    let buf = merged;
    let start = 0;

    while (buf.length - start > 0) {
      const head = readHeader(buf, start);
      if (head === INVALID) { start++; continue; }
      if (head === null) break; // en-tête incomplet

      const { lenBytes, len, total } = head;
      if (buf.length - start < total) {
        // Paquet incomplet... ou faux en-tête dans des octets parasites :
        // s'il y a déjà un paquet valide plus loin, on se resynchronise dessus.
        const next = findValidPacket(buf, start + 1);
        if (next < 0) break;
        start = next;
        continue;
      }

      const p = start + 1 + lenBytes;
      const payload = buf.subarray(p, p + len);
      const crc = (buf[p + len] << 8) | buf[p + len + 1];
      const end = buf[p + len + 2];

      if (end !== 3 || crc16(payload) !== crc) {
        this.crcErrors++;
        start++;
        continue;
      }

      const copy = payload.slice();
      start += total;
      try {
        this.onPacket(copy);
      } catch (err) {
        console.error('Erreur de traitement du paquet', err);
      }
    }

    // Garde-fou : ne jamais accumuler indéfiniment
    if (buf.length - start > MAX_RX_PAYLOAD + 8) start = buf.length;
    this.buf = buf.slice(start);
  }
}

const INVALID = -1;

// Lit l'en-tête à `i`. Retourne INVALID, null (pas assez d'octets) ou la description.
function readHeader(buf, i) {
  const type = buf[i];
  if (type < 2 || type > 4) return INVALID;
  const lenBytes = type - 1;
  if (buf.length - i < 1 + lenBytes) return null;
  let len = 0;
  for (let k = 0; k < lenBytes; k++) len = (len << 8) | buf[i + 1 + k];
  // Le firmware utilise toujours la forme la plus courte possible
  const minLen = type === 2 ? 1 : type === 3 ? 256 : 65536;
  if (len < minLen || len > MAX_RX_PAYLOAD) return INVALID;
  return { lenBytes, len, total: 1 + lenBytes + len + 3 };
}

function findValidPacket(buf, from) {
  for (let i = from; i < buf.length; i++) {
    const head = readHeader(buf, i);
    if (!head || head === INVALID || buf.length - i < head.total) continue;
    const p = i + 1 + head.lenBytes;
    if (buf[p + head.len + 2] !== 3) continue;
    const crc = (buf[p + head.len] << 8) | buf[p + head.len + 1];
    if (crc16(buf.subarray(p, p + head.len)) === crc) return i;
  }
  return -1;
}
