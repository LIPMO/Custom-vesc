// Graphique linéaire léger sur canvas (aucune dépendance).

export class LineChart {
  constructor(canvas, { color = '#3ee0c5', zero = false, minSpan = 1, fixedMin = null, fixedMax = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.color = color;
    this.zero = zero;
    this.minSpan = minSpan;
    this.fixedMin = fixedMin;
    this.fixedMax = fixedMax;
  }

  _resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (w && h && (this.canvas.width !== w || this.canvas.height !== h)) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { w: this.canvas.width, h: this.canvas.height, dpr };
  }

  /**
   * @param {Float64Array|number[]} ts temps (ms ou s)
   * @param {Float64Array|number[]} vs valeurs
   * @param {number} n nombre de points valides
   * @param {number} tMin début de la fenêtre
   * @param {number} tMax fin de la fenêtre
   */
  draw(ts, vs, n, tMin, tMax) {
    const { w, h, dpr } = this._resize();
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    if (!w || !h) return null;

    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i++) {
      if (ts[i] < tMin) continue;
      const v = vs[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const style = getComputedStyle(this.canvas);
    const lineColor = style.getPropertyValue('--line').trim() || '#243149';
    const pad = 4 * dpr;

    // grille
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([3 * dpr, 4 * dpr]);
    for (let i = 0; i <= 2; i++) {
      const y = Math.round(pad + ((h - 2 * pad) * i) / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (!Number.isFinite(lo)) return null;

    const dataLo = lo;
    const dataHi = hi;
    if (this.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (this.fixedMin != null) lo = Math.min(lo, this.fixedMin);
    if (this.fixedMax != null) hi = Math.max(hi, this.fixedMax);
    if (hi - lo < this.minSpan) {
      const mid = (hi + lo) / 2;
      lo = mid - this.minSpan / 2;
      hi = mid + this.minSpan / 2;
      if (this.zero && dataLo >= 0) { hi -= lo; lo = 0; }
    }
    const span = hi - lo;
    lo -= span * 0.06;
    hi += span * 0.06;

    const X = (t) => ((t - tMin) / (tMax - tMin)) * w;
    const Y = (v) => pad + (1 - (v - lo) / (hi - lo)) * (h - 2 * pad);

    if (this.zero && lo < 0 && hi > 0) {
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(0, Y(0));
      ctx.lineTo(w, Y(0));
      ctx.stroke();
    }

    ctx.beginPath();
    let started = false;
    let firstX = 0;
    let lastX = 0;
    for (let i = 0; i < n; i++) {
      if (ts[i] < tMin) continue;
      const x = X(ts[i]);
      const y = Y(vs[i]);
      if (!started) { ctx.moveTo(x, y); firstX = x; started = true; } else ctx.lineTo(x, y);
      lastX = x;
    }
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 2 * dpr;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // remplissage dégradé
    const base = Y(this.zero ? Math.max(lo, Math.min(0, hi)) : lo);
    ctx.lineTo(lastX, base);
    ctx.lineTo(firstX, base);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, hexA(this.color, 0.28));
    grad.addColorStop(1, hexA(this.color, 0));
    ctx.fillStyle = grad;
    ctx.fill();

    return { min: dataLo, max: dataHi };
  }
}

export function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
