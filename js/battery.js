// Estimation de l'état de charge à partir de la tension par cellule.

export const CHEMISTRIES = {
  liion: {
    label: 'Li-ion (NMC / NCA)',
    nominal: 3.6,
    curve: [
      [3.0, 0], [3.3, 5], [3.45, 10], [3.55, 15], [3.62, 20], [3.68, 30], [3.74, 40],
      [3.8, 50], [3.87, 60], [3.94, 70], [4.02, 80], [4.1, 90], [4.2, 100],
    ],
  },
  lifepo4: {
    label: 'LiFePO4',
    nominal: 3.2,
    curve: [
      [2.5, 0], [2.9, 5], [3.05, 10], [3.15, 15], [3.2, 20], [3.25, 30], [3.27, 40],
      [3.29, 50], [3.31, 60], [3.32, 70], [3.34, 80], [3.38, 90], [3.45, 99], [3.6, 100],
    ],
  },
  lipo: {
    label: 'LiPo (4,2 V)',
    nominal: 3.7,
    curve: [
      [3.3, 0], [3.5, 5], [3.6, 10], [3.69, 20], [3.73, 30], [3.77, 40], [3.8, 50],
      [3.84, 60], [3.88, 70], [3.95, 80], [4.04, 90], [4.2, 100],
    ],
  },
};

function curveOf(chem) {
  return (CHEMISTRIES[chem] || CHEMISTRIES.liion).curve;
}

export function cellPercent(vCell, chem = 'liion') {
  const c = curveOf(chem);
  if (!Number.isFinite(vCell)) return 0;
  if (vCell <= c[0][0]) return 0;
  if (vCell >= c[c.length - 1][0]) return 100;
  for (let i = 1; i < c.length; i++) {
    if (vCell <= c[i][0]) {
      const [v0, p0] = c[i - 1];
      const [v1, p1] = c[i];
      return p0 + ((vCell - v0) / (v1 - v0)) * (p1 - p0);
    }
  }
  return 100;
}

export function cellVoltage(percent, chem = 'liion') {
  const c = curveOf(chem);
  const p = Math.max(0, Math.min(100, percent));
  for (let i = 1; i < c.length; i++) {
    if (p <= c[i][1]) {
      const [v0, p0] = c[i - 1];
      const [v1, p1] = c[i];
      return v0 + ((p - p0) / (p1 - p0)) * (v1 - v0);
    }
  }
  return c[c.length - 1][0];
}

/**
 * Pourcentage batterie. La compensation de chute de tension (résistance interne
 * du pack) donne une valeur plus stable quand on accélère.
 */
export function packPercent(voltage, battery, currentIn = 0) {
  const cells = Math.max(1, battery.cells || 1);
  const rOhm = (battery.resistanceMohm || 0) / 1000;
  const vOcv = voltage + currentIn * rOhm;
  return cellPercent(vOcv / cells, battery.chemistry);
}

export function packWh(battery) {
  const nominal = (CHEMISTRIES[battery.chemistry] || CHEMISTRIES.liion).nominal;
  return battery.cells * nominal * battery.capacityAh;
}

export function packVoltageRange(battery) {
  const c = curveOf(battery.chemistry);
  return { empty: c[0][0] * battery.cells, full: c[c.length - 1][0] * battery.cells };
}
