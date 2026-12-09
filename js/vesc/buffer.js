// Lecture / écriture de buffers au format du firmware VESC (big-endian).
// Reprend les fonctions buffer_append_* / buffer_get_* de bldc/buffer.c.

export class BufferWriter {
  constructor(size = 64) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
    this.pos = 0;
  }

  _ensure(n) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v) { this._ensure(1); this.view.setUint8(this.pos, v & 0xff); this.pos += 1; return this; }
  bool(v) { return this.u8(v ? 1 : 0); }
  i16(v) { this._ensure(2); this.view.setInt16(this.pos, v); this.pos += 2; return this; }
  u16(v) { this._ensure(2); this.view.setUint16(this.pos, v); this.pos += 2; return this; }
  i32(v) { this._ensure(4); this.view.setInt32(this.pos, v); this.pos += 4; return this; }
  u32(v) { this._ensure(4); this.view.setUint32(this.pos, v >>> 0); this.pos += 4; return this; }

  // buffer_append_float16 : entier 16 bits = valeur * échelle (tronqué)
  f16(v, scale) { return this.i16(clampInt(Math.trunc(v * scale), -32768, 32767)); }
  // buffer_append_float32 : entier 32 bits = valeur * échelle (tronqué)
  f32(v, scale) { return this.i32(clampInt(Math.trunc(v * scale), -2147483648, 2147483647)); }

  // buffer_append_float32_auto : identique à l'IEEE-754 pour les nombres normaux,
  // les sous-normaux sont ramenés à 0.
  float32Auto(v) {
    this._ensure(4);
    const n = Math.abs(v) < 1.5e-38 ? 0 : v;
    this.view.setFloat32(this.pos, n);
    this.pos += 4;
    return this;
  }

  bytes(arr) { this._ensure(arr.length); this.buf.set(arr, this.pos); this.pos += arr.length; return this; }

  str(s, nullTerminated = false) {
    const enc = new TextEncoder().encode(s);
    this.bytes(enc);
    if (nullTerminated) this.u8(0);
    return this;
  }

  toUint8Array() { return this.buf.slice(0, this.pos); }
}

export class BufferReader {
  constructor(u8, offset = 0) {
    this.buf = u8;
    this.view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    this.pos = offset;
  }

  remaining() { return this.buf.length - this.pos; }
  has(n) { return this.remaining() >= n; }

  _need(n) {
    if (!this.has(n)) throw new RangeError('Paquet trop court');
  }

  u8() { this._need(1); return this.view.getUint8(this.pos++); }
  i8() { this._need(1); return this.view.getInt8(this.pos++); }
  bool() { return this.u8() !== 0; }
  i16() { this._need(2); const v = this.view.getInt16(this.pos); this.pos += 2; return v; }
  u16() { this._need(2); const v = this.view.getUint16(this.pos); this.pos += 2; return v; }
  i32() { this._need(4); const v = this.view.getInt32(this.pos); this.pos += 4; return v; }
  u32() { this._need(4); const v = this.view.getUint32(this.pos); this.pos += 4; return v; }
  f16(scale) { return this.i16() / scale; }
  f32(scale) { return this.i32() / scale; }
  float32Auto() { this._need(4); const v = this.view.getFloat32(this.pos); this.pos += 4; return v; }

  bytes(n) { this._need(n); const out = this.buf.slice(this.pos, this.pos + n); this.pos += n; return out; }

  // Chaîne terminée par un octet nul (ou fin du buffer)
  cstr() {
    let end = this.pos;
    while (end < this.buf.length && this.buf[end] !== 0) end++;
    const s = new TextDecoder().decode(this.buf.subarray(this.pos, end));
    this.pos = Math.min(end + 1, this.buf.length);
    return s;
  }

  rest() { const out = this.buf.slice(this.pos); this.pos = this.buf.length; return out; }
}

function clampInt(v, min, max) {
  return v < min ? min : v > max ? max : v;
}
