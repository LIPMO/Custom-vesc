// Compteur de vitesse SVG : arc de vitesse, arc de puissance, graduations, repère de limite.

const NS = 'http://www.w3.org/2000/svg';
const CX = 150;
const CY = 140;
const R = 124;
const R_POWER = 103;
const A0 = 135; // degrés, sens horaire depuis l'axe x
const SWEEP = 270;

const rad = (d) => (d * Math.PI) / 180;
const pt = (r, a) => [CX + r * Math.cos(rad(a)), CY + r * Math.sin(rad(a))];

function arcPath(r, a0, a1) {
  const [x0, y0] = pt(r, a0);
  const [x1, y1] = pt(r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.appendChild(e);
  return e;
}

function niceStep(max) {
  if (max <= 30) return 5;
  if (max <= 70) return 10;
  if (max <= 140) return 20;
  return 50;
}

export class Gauge {
  constructor(svg) {
    this.svg = svg;
    this.max = 0;
    this.speed = 0;
    this.build(60);
  }

  build(max) {
    this.max = max;
    const svg = this.svg;
    svg.innerHTML = '';
    el('path', { d: arcPath(R, A0, A0 + SWEEP), class: 'track', 'stroke-width': 16, 'stroke-linecap': 'round', fill: 'none' }, svg);
    el('path', { d: arcPath(R_POWER, A0, A0 + SWEEP), class: 'power-track', 'stroke-width': 5, 'stroke-linecap': 'round', fill: 'none' }, svg);

    this.ticks = el('g', {}, svg);
    const step = niceStep(max);
    const minor = step / 2;
    for (let v = 0; v <= max + 1e-6; v += minor) {
      const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
      const a = A0 + (v / max) * SWEEP;
      const [x0, y0] = pt(R - 14, a);
      const [x1, y1] = pt(R - (major ? 24 : 19), a);
      el('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: major ? 'tick' : 'tick minor' }, this.ticks);
      if (major) {
        const [tx, ty] = pt(R - 38, a);
        const t = el('text', { x: tx, y: ty + 4.5, 'text-anchor': 'middle' }, this.ticks);
        t.textContent = Math.round(v);
      }
    }

    this.speedArc = el('path', {
      d: arcPath(R, A0, A0 + SWEEP), class: 'speed-arc', 'stroke-width': 16, 'stroke-linecap': 'round', fill: 'none',
      pathLength: 1000, 'stroke-dasharray': '1000 3000', 'stroke-dashoffset': 1000,
    }, svg);
    this.powerArc = el('path', {
      d: arcPath(R_POWER, A0, A0 + SWEEP), class: 'power-arc', 'stroke-width': 5, 'stroke-linecap': 'round', fill: 'none',
      pathLength: 1000, 'stroke-dasharray': '1000 3000', 'stroke-dashoffset': 1000,
    }, svg);
    this.limitMark = el('line', { class: 'limit-mark', 'stroke-linecap': 'round', visibility: 'hidden' }, svg);
    this.setSpeed(this.speed);
  }

  setScale(max) {
    const m = Math.max(10, Math.round(max));
    if (m !== this.max) this.build(m);
  }

  setSpeed(v) {
    this.speed = v;
    const f = Math.max(0, Math.min(1, Math.abs(v) / this.max));
    // un minimum visible pour que l'arc ne disparaisse pas à l'arrêt
    this.speedArc.setAttribute('stroke-dashoffset', (1000 - Math.max(f * 1000, 0.5)).toFixed(1));
  }

  setPower(w, maxW) {
    const f = Math.max(0, Math.min(1, Math.abs(w) / Math.max(1, maxW)));
    this.powerArc.setAttribute('stroke-dashoffset', (1000 - f * 1000).toFixed(1));
    this.powerArc.classList.toggle('regen', w < 0);
    this.powerArc.setAttribute('visibility', f > 0.002 ? 'visible' : 'hidden');
  }

  setLimit(v) {
    if (v == null || v <= 0 || v >= this.max) {
      this.limitMark.setAttribute('visibility', 'hidden');
      return;
    }
    const a = A0 + (v / this.max) * SWEEP;
    const [x0, y0] = pt(R + 11, a);
    const [x1, y1] = pt(R - 11, a);
    Object.entries({ x1: x0, y1: y0, x2: x1, y2: y1 }).forEach(([k, val]) => this.limitMark.setAttribute(k, val));
    this.limitMark.setAttribute('visibility', 'visible');
  }
}
