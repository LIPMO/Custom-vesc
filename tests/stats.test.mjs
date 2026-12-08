// Statistiques, records, coûts, batterie, éco-conduite, chrono de tour, chute, soleil.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  weekStart, periodBuckets, goalProgress, todaySummary, personalRecords, beatenRecords, savings,
  ecoScore, capacityEstimate, chargeCycles, chargeRecord, ResistanceMeter, rideMinutesLeft, TempTrend,
  LapTimer, FallDetector, sunTimes, isNight, maintenanceStatus, newerVersion,
} from '../js/stats.js';

const H = 3600000;
const trip = (start, km, extra = {}) => ({
  id: `t${start}`, start, updated: start + H / 2, distanceM: km * 1000, movingS: 1500, maxSpeed: 30,
  whUsed: km * 20, whRegen: km * 2, climbM: 0, descentM: 0, samples: [], ...extra,
});
const NOW = new Date(2026, 11, 9, 18, 0).getTime(); // mercredi 9 décembre 2026

test('semaines, mois, objectif et résumé du jour', () => {
  assert.equal(new Date(weekStart(NOW)).getDay(), 1);
  const trips = [trip(NOW - 2 * H, 10), trip(NOW - 3 * 24 * H, 5), trip(NOW - 9 * 24 * H, 7)];
  const w = periodBuckets(trips, 'week', 4, NOW);
  assert.equal(w.length, 4);
  assert.equal(w[3].km, 10);
  assert.equal(w[2].km, 12);
  const m = periodBuckets(trips, 'month', 3, NOW);
  assert.equal(m[2].km, 15); // le 30 novembre compte pour novembre
  assert.equal(m[1].km, 7);
  const g = goalProgress(trips, 'week', 50, NOW, 5);
  assert.equal(g.km, 15);
  assert.equal(g.pct, 30);
  assert.equal(g.done, false);
  const d = todaySummary(trips, { km: 2, whNet: 40, movingS: 300 }, NOW);
  assert.equal(d.km, 12);
  assert.equal(d.count, 2);
});

test('records personnels et records battus', () => {
  const trips = [trip(1, 10, { maxSpeed: 40, maxPower: 1500 }), trip(2, 20, { maxSpeed: 35 })];
  const r = personalRecords(trips);
  assert.equal(r.km.value, 20);
  assert.equal(r.maxSpeed.value, 40);
  assert.equal(r.eco.value, 18);
  const beaten = beatenRecords(r, trip(3, 25, { maxSpeed: 39, whUsed: 25 * 15, whRegen: 0 }));
  assert.deepEqual(beaten.map((b) => b.key).sort(), ['eco', 'km']);
  assert.deepEqual(beatenRecords({}, trip(4, 0.2)), []);
});

test('coût et économies face à une voiture', () => {
  const s = savings(100, 1700, { kwhPrice: 0.25, carL100: 6, fuelPrice: 2, carCo2: 140, gridCo2: 60 });
  assert.ok(Math.abs(s.cost - 0.5) < 1e-9); // 1,7 kWh / 0,85 = 2 kWh
  assert.equal(s.carCost, 12);
  assert.ok(Math.abs(s.co2Kg - 13.88) < 1e-9);
  assert.ok(Math.abs(s.perKm - 0.005) < 1e-9);
});

test('éco-conduite', () => {
  assert.equal(ecoScore(trip(1, 10, { whUsed: 140, whRegen: 0 }), 20), 100);
  const glouton = ecoScore(trip(1, 10, { whUsed: 300, whRegen: 0, maxAccelG: 0.6 }), 20);
  assert.ok(glouton < 30, String(glouton));
  assert.equal(ecoScore(trip(1, 0.1), 20), null);
});

test('batterie : capacité mesurée, cycles, recharge, résistance', () => {
  const bat = { cells: 13, chemistry: 'liion', capacityAh: 15 };
  const c = capacityEstimate([trip(1, 20, { whUsed: 400, whRegen: 40, startBattery: 90, endBattery: 40 })], bat);
  assert.equal(c.wh, 720);
  assert.ok(c.health > 90 && c.health < 110, String(c.health));
  assert.equal(capacityEstimate([trip(1, 1, { startBattery: 90, endBattery: 85 })], bat), null);
  assert.equal(chargeCycles([{ socStart: 20, socEnd: 80 }, { socStart: 50, socEnd: 90 }]), 1);
  const rec = chargeRecord({ start: 0, end: H, socStart: 20, socEnd: 70 }, bat, 0.2);
  assert.ok(rec.wh > 300 && rec.wh < 400);
  assert.ok(rec.cost > 0.07 && rec.cost < 0.1);
  const m = new ResistanceMeter();
  let t = 0;
  for (let i = 0; i < 20; i++) {
    m.update((t += 100), 50, 2);
    m.update((t += 100), 50 - 0.12 * 25, 27); // 120 mΩ
  }
  assert.ok(Math.abs(m.value - 120) < 1, String(m.value));
  assert.equal(rideMinutesLeft(20, 20), 60);
  assert.equal(rideMinutesLeft(20, 1), null);
});

test('surchauffe anticipée', () => {
  const tt = new TempTrend();
  for (let s = 0; s <= 60; s++) tt.update(s * 1000, 60 + s / 30); // +2 °C/min
  assert.ok(Math.abs(tt.slope - 2) < 0.01);
  assert.ok(Math.abs(tt.minutesTo(80) - 9) < 0.1);
  const flat = new TempTrend();
  for (let s = 0; s <= 60; s++) flat.update(s * 1000, 50);
  assert.equal(flat.minutesTo(80), null);
});

test('chrono de tour GPS', () => {
  const lap = new LapTimer();
  const lat0 = 45; const lon0 = 5;
  const R = 200 / 111320; // cercle d'environ 200 m de rayon
  lap.start(lat0, lon0, 0);
  const laps = [];
  for (let s = 1; s <= 200; s++) {
    const a = (s / 60) * 2 * Math.PI; // un tour en 60 s
    const r = lap.update(lat0 + R * (1 - Math.cos(a)), lon0 + (R * Math.sin(a)) / Math.cos(lat0 * Math.PI / 180), s * 1000);
    if (r) laps.push(r);
  }
  assert.equal(laps.length, 3);
  for (const l of laps) assert.ok(Math.abs(l - 60) <= 1, String(l));
  assert.ok(Math.abs(lap.best - 60) <= 1);
});

test('détection de chute', () => {
  const f = new FallDetector();
  let ev = null;
  for (let t = 0; t <= 20000; t += 200) {
    const speed = t < 5000 ? 25 : 0;
    const totalG = t === 5000 ? 3.5 : 1;
    ev = f.update({ t, speed, totalG }) || ev;
  }
  assert.ok(ev && ev.g === 3.5);
  // Choc puis il repart : pas d'alerte
  const g = new FallDetector();
  let none = null;
  for (let t = 0; t <= 20000; t += 200) none = g.update({ t, speed: t > 5000 && t < 7000 ? 2 : 25, totalG: t === 5000 ? 3.5 : 1 }) || none;
  assert.equal(none, null);
});

test('lever et coucher du soleil', () => {
  const d = new Date(Date.UTC(2026, 5, 21, 12));
  const { sunrise, sunset } = sunTimes(48.85, 2.35, d); // Paris, solstice : ~3 h 47 et ~19 h 58 UTC
  assert.ok(Math.abs(new Date(sunrise).getUTCHours() * 60 + new Date(sunrise).getUTCMinutes() - 227) < 6);
  assert.ok(Math.abs(new Date(sunset).getUTCHours() * 60 + new Date(sunset).getUTCMinutes() - 1198) < 6);
  assert.equal(isNight(Date.UTC(2026, 5, 21, 12), { lat: 48.85, lon: 2.35 }), false);
  assert.equal(isNight(Date.UTC(2026, 5, 21, 23), { lat: 48.85, lon: 2.35 }), true);
});

test('entretien et versions', () => {
  const st = maintenanceStatus(1600, { brakes: 0, bolts: 1500 });
  const brakes = st.find((m) => m.id === 'brakes');
  assert.equal(brakes.due, true);
  assert.equal(st.find((m) => m.id === 'bolts').since, 100);
  assert.equal(newerVersion('v1.0.15', '1.0.14'), true);
  assert.equal(newerVersion('v1.0.9', '1.0.14'), false);
  assert.equal(newerVersion('v1.0.14', '1.0.14'), false);
});
