// Détection de recharge (tension qui monte à l'arrêt) et temps restant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeDetector, chargeMinutes, linearFit } from '../js/charge.js';
import { cellVoltage } from '../js/battery.js';

const battery = { cells: 13, chemistry: 'liion', capacityAh: 15, resistanceMohm: 80, chargerA: 0, chargeTarget: 100 };
const q = (v) => Math.round(v * 10) / 10; // le VESC mesure au dixième de volt

/** Recharge simulée : courant constant jusqu'à 85 %, puis réduit. Mesures toutes les secondes. */
function simulate(det, { soc0 = 40, amps = 3, minutes = 60, unplugAt = null, plugAt = 0, bat = battery, hz = 1, onSample } = {}) {
  let soc = soc0;
  const events = [];
  for (const type of ['start', 'end', 'target']) det.addEventListener(type, (e) => events.push({ type, at: t, ...e.detail }));
  let t = 1_000_000;
  for (let k = 0; k < minutes * 60 * hz; k++) {
    t += 1000 / hz;
    const i = Math.floor(k / hz);
    const plugged = i >= plugAt * 60 && (unplugAt == null || i < unplugAt * 60);
    const a = plugged ? (soc < 85 ? amps : amps * Math.max(0.05, (100 - soc) / 15)) : 0;
    soc = Math.min(100, soc + (a / 3600 / hz / bat.capacityAh) * 100);
    const v = cellVoltage(soc) * bat.cells + a * 0.08;
    const info = det.update({ t, voltage: q(v), speed: 0, currentIn: 0.1 }, bat);
    if (k % hz === 0) onSample?.(i, info, soc);
  }
  return events;
}

test('temps de charge : courant plein puis fin de charge plus lente', () => {
  assert.equal(chargeMinutes({ soc: 40, target: 80, amps: 3, capacityAh: 15 }), 120);
  // 40→85 % à 3 A (135 min) + 85→100 % à 1,35 A (100 min)
  assert.ok(Math.abs(chargeMinutes({ soc: 40, target: 100, amps: 3, capacityAh: 15 }) - 235) < 0.5);
  assert.equal(chargeMinutes({ soc: 90, target: 80, amps: 3, capacityAh: 15 }), 0);
  assert.equal(chargeMinutes({ soc: 50, amps: 0, capacityAh: 15 }), 0);
  const f = linearFit([{ t: 0, v: 1 }, { t: 1000, v: 3 }, { t: 2000, v: 5 }]);
  assert.equal(f.slope, 0.002);
});

test('recharge à 3 A détectée en quelques minutes, temps restant cohérent', () => {
  const det = new ChargeDetector();
  let infoAt30 = null;
  let socAt30 = null;
  const ev = simulate(det, { minutes: 40, onSample: (i, info, soc) => { if (i === 30 * 60) { infoAt30 = info; socAt30 = soc; } } });
  const start = ev.find((e) => e.type === 'start');
  assert.ok(start, 'recharge détectée');
  const after = (start.at - 1_000_000) / 60000;
  assert.ok(after >= 5 && after <= 15, `détectée après ${after.toFixed(1)} min`);
  assert.ok(infoAt30.estimated);
  assert.ok(infoAt30.amps > 1.8 && infoAt30.amps < 4.5, `courant estimé ${infoAt30.amps.toFixed(2)} A`);
  assert.ok(Math.abs(infoAt30.soc - socAt30) < 6, `état de charge ${infoAt30.soc.toFixed(1)} % (réel ${socAt30.toFixed(1)} %)`);
  const real = chargeMinutes({ soc: socAt30, target: 100, amps: 3, capacityAh: 15 });
  assert.ok(Math.abs(infoAt30.minutes - real) < real * 0.4, `reste ${infoAt30.minutes.toFixed(0)} min (réel ≈ ${real.toFixed(0)})`);
});

test('courant du chargeur indiqué : estimation précise', () => {
  const det = new ChargeDetector();
  let info = null;
  let socReal = null;
  simulate(det, { minutes: 20, bat: { ...battery, chargerA: 3 }, onSample: (i, inf, soc) => { info = inf; socReal = soc; } });
  assert.equal(info.amps, 3);
  assert.equal(info.estimated, false);
  assert.ok(Math.abs(info.watts - 3 * 50) < 15);
  const real = chargeMinutes({ soc: socReal, target: 100, amps: 3, capacityAh: 15 });
  assert.ok(Math.abs(info.minutes - real) < 25, `reste ${info.minutes.toFixed(0)} min (réel ≈ ${real.toFixed(0)})`);
});

test('chargeur débranché : fin de charge signalée', () => {
  const det = new ChargeDetector();
  const ev = simulate(det, { minutes: 30, unplugAt: 20 });
  const end = ev.find((e) => e.type === 'end');
  assert.ok(end, 'fin détectée');
  assert.equal(end.reason, 'unplugged');
  assert.ok((end.at - 1_000_000) / 60000 < 21, 'aussitôt après le débranchement');
  assert.equal(det.charging, false);
});

test('charge cible atteinte : signalée une fois', () => {
  const det = new ChargeDetector();
  const ev = simulate(det, { soc0: 72, minutes: 40, bat: { ...battery, chargerA: 3, chargeTarget: 80 } });
  const targets = ev.filter((e) => e.type === 'target');
  assert.equal(targets.length, 1);
  assert.equal(targets[0].target, 80);
});

test('branchement du chargeur : saut de tension, détection en 2 minutes', () => {
  const det = new ChargeDetector();
  const ev = simulate(det, { soc0: 50, amps: 3, minutes: 12, plugAt: 5, hz: 5 });
  const start = ev.find((e) => e.type === 'start');
  assert.ok(start, 'détectée');
  const after = (start.at - 1_000_000) / 60000 - 5;
  assert.ok(after > 1 && after < 2.5, `détectée ${after.toFixed(1)} min après le branchement`);
});

test('branchement 3 min après un trajet : saut détecté malgré la remontée de tension', () => {
  const det = new ChargeDetector();
  let started = null;
  det.addEventListener('start', () => { started = t; });
  let t = 0;
  let soc = 50;
  const base = cellVoltage(soc) * 13;
  for (let i = 0; i < 60; i++) { t += 1000; det.update({ t, voltage: q(base - 1.5), speed: 25, currentIn: 12 }, battery); }
  for (let k = 0; k < 15 * 60 * 5; k++) {
    t += 200;
    const sec = k / 5;
    const a = sec >= 180 ? 3 : 0;
    soc += (a / 3600 / 5 / 15) * 100;
    const v = cellVoltage(soc) * 13 - 0.5 * Math.exp(-sec / 120) + a * 0.08;
    det.update({ t, voltage: q(v), speed: 0, currentIn: 0.1 }, battery);
  }
  assert.ok(started, 'détectée');
  const after = (started - 60000) / 60000 - 3;
  assert.ok(after < 3, `détectée ${after.toFixed(1)} min après le branchement`);
});

test('chargeur lent (1,5 A) détecté aussi', () => {
  const det = new ChargeDetector();
  const ev = simulate(det, { soc0: 30, amps: 1.5, minutes: 40 });
  const start = ev.find((e) => e.type === 'start');
  assert.ok(start, 'recharge lente détectée');
  assert.ok((start.at - 1_000_000) / 60000 < 25);
});

test('pas de fausse alerte : remontée de tension après un trajet, tension stable, roulage', () => {
  // Après un trajet, la tension remonte de 0,4 V puis se stabilise (relaxation de la batterie)
  let started = false;
  let t = 0;
  const base = cellVoltage(55) * 13;
  for (let run = 0; run < 20; run++) {
    const det = new ChargeDetector();
    det.addEventListener('start', () => { started = true; });
    const drop = 0.2 + run * 0.04; // 0,2 à 1 V
    const tau = 60 + run * 25; // 1 à 9 min
    for (let i = 0; i < 60; i++) { t += 1000; det.update({ t, voltage: q(base - drop - 0.5), speed: 25, currentIn: 10 }, battery); }
    for (let i = 0; i < 30 * 60; i++) {
      t += 1000;
      const v = base - drop * Math.exp(-i / tau);
      det.update({ t, voltage: q(v + (Math.random() - 0.5) * 0.08), speed: 0, currentIn: 0.1 }, battery);
    }
    assert.equal(started, false, `relaxation après trajet (${drop.toFixed(2)} V, ${tau} s)`);
  }
  // Tension stable avec bruit de mesure
  const det2 = new ChargeDetector();
  det2.addEventListener('start', () => { started = true; });
  for (let i = 0; i < 30 * 60; i++) { t += 1000; det2.update({ t, voltage: q(base + (Math.random() - 0.5) * 0.15), speed: 0, currentIn: 0 }, battery); }
  assert.equal(started, false, 'tension stable');
  // En roulant, jamais
  const det3 = new ChargeDetector();
  for (let i = 0; i < 20 * 60; i++) { t += 1000; det3.update({ t, voltage: base + i * 0.001, speed: 20, currentIn: 8 }, battery); }
  assert.equal(det3.charging, false, 'en roulant');
});

test('chargeur 10 A : estimation annoncée seulement quand elle est fiable', () => {
  for (const chargerA of [0, 10]) {
    const det = new ChargeDetector();
    const bat = { ...battery, chargerA };
    let first = null;
    simulate(det, { soc0: 30, amps: 10, minutes: 30, plugAt: 3, bat, onSample: (i, info, soc) => {
      if (first == null && info?.stable) first = { i, minutes: info.minutes, real: chargeMinutes({ soc, amps: 10, capacityAh: 15 }) };
    } });
    assert.ok(first, `estimation stable (chargeur ${chargerA} A)`);
    // Chargeur connu : tout de suite après la détection ; sinon après quelques minutes de mesure
    assert.ok(chargerA ? first.i < 6 * 60 : first.i >= 12 * 60, `annonce à ${first.i} s`);
    assert.ok(Math.abs(first.minutes - first.real) / first.real < 0.2, `${first.minutes.toFixed(0)} min annoncées pour ${first.real.toFixed(0)} réelles`);
  }
});
