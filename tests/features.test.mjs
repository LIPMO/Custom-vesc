// Puissance réglable, chrono de performance, annonces vocales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modeToMcconf, rideLabel } from '../js/modes.js';
import { DEFAULT_SETTINGS, DEFAULT_MODES } from '../js/store.js';
import { PerfTimer, bestOf } from '../js/perf.js';
import { Voice, sayNumber, setNativeSpeaker } from '../js/voice.js';
import { erpmFromSpeed } from '../js/units.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const mode = (id) => DEFAULT_MODES.find((m) => m.id === id);

test('puissance et frein régénératif réduisent le mode actif', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  const m = { ...mode('normal'), wattMax: 2000 };
  s.ride = { power: 50, regen: 30, unlimited: false };
  const { opts } = modeToMcconf(m, s);
  near(opts.currentMaxScale, 0.8 * 0.5);
  near(opts.currentMinScale, 0.3);
  assert.equal(opts.wattMax, 1000);
  near(opts.speedMax, erpmFromSpeed(25, s.vehicle)); // la vitesse max du mode reste
  assert.equal(rideLabel(s.ride), '50 %');
  assert.equal(rideLabel({ power: 100 }), '');
});

test('illimité : plus aucune limite, mais le verrou reste prioritaire', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.ride = { power: 40, regen: 100, unlimited: true };
  const m = { ...mode('eco'), wattMax: 500, battery: { enabled: true, max: 10, regen: 4 } };
  const { opts } = modeToMcconf(m, s);
  assert.equal(opts.currentMaxScale, 1);
  assert.equal(opts.speedMax, 100000);
  assert.equal(opts.speedMin, -100000);
  assert.equal(opts.wattMax, 1500000);
  assert.equal(opts.dutyMax, 0.95);
  assert.equal(opts.inCurrentMax, undefined);
  assert.equal(rideLabel(s.ride), '∞');

  const locked = modeToMcconf(m, s, { lock: true }).opts;
  assert.equal(locked.currentMaxScale, 0);
  near(locked.speedMax, erpmFromSpeed(15, s.vehicle));
});

/** Rejoue une accélération : vitesse(t) en km/h, mesures toutes les `step` ms. */
function drive(timer, speedAt, { from = 0, to = 12000, step = 100 } = {}) {
  for (let t = from; t <= to; t += step) timer.update({ t, speed: speedAt(t), power: speedAt(t) * 100 });
}

test('chrono : armement à l\'arrêt, temps 0-25 / 0-50 interpolés, distances', () => {
  const timer = new PerfTimer({ speeds: [25, 50], distances: [100] });
  const results = [];
  timer.addEventListener('result', (e) => results.push(e.detail));
  // Arrêt 2 s, puis accélération constante de 10 km/h par seconde jusqu'à 60 km/h, puis freinage
  const v = (t) => (t < 2000 ? 0 : t < 8000 ? (t - 2000) / 100 : Math.max(0, 60 - (t - 8000) / 50));
  drive(timer, (t) => v(t), { to: 2000 });
  assert.equal(timer.state, 'armed');
  drive(timer, v, { from: 2100, to: 12000 });
  assert.equal(results.length, 1);
  const r = results[0];
  near(r.speeds[25], 2.5, 0.12);
  near(r.speeds[50], 5.0, 0.12);
  assert.ok(r.maxSpeed >= 59);
  assert.equal(timer.state, 'armed'); // de nouveau arrêté : prêt pour le passage suivant
});

test('chrono : départ lancé ignoré, pas de résultat sans cible atteinte', () => {
  const timer = new PerfTimer({ speeds: [25], distances: [100] });
  const results = [];
  timer.addEventListener('result', (e) => results.push(e.detail));
  drive(timer, () => 30, { to: 3000 }); // déjà en mouvement : jamais armé
  assert.equal(timer.state, 'idle');
  drive(timer, () => 0, { from: 3100, to: 4500 });
  assert.equal(timer.state, 'armed');
  drive(timer, (t) => Math.min(10, (t - 4500) / 100), { from: 4600, to: 6000 }); // 10 km/h puis arrêt
  drive(timer, () => 0, { from: 6100, to: 7000 });
  assert.equal(results.length, 0);
});

test('chrono : temps sur 100 m et vitesse au passage', () => {
  const timer = new PerfTimer({ speeds: [], distances: [100] });
  const results = [];
  timer.addEventListener('result', (e) => results.push(e.detail));
  drive(timer, () => 0, { to: 1000 });
  // 36 km/h = 10 m/s quasi immédiatement : 100 m en ~10 s
  drive(timer, (t) => Math.min(36, (t - 1000) / 10), { from: 1100, to: 13000 });
  assert.equal(results.length, 1);
  near(results[0].distances[100].time, 10.18, 0.15);
  near(results[0].distances[100].speed, 36, 0.01);
  const best = bestOf([results[0], { speeds: {}, distances: { 100: { time: 9, speed: 40 } }, maxSpeed: 40, maxPower: 9 }]);
  assert.equal(best.distances[100].time, 9);
  assert.equal(best.maxSpeed, 40);
});

test('annonces : paliers de batterie, catégories, nombres', () => {
  const said = [];
  setNativeSpeaker((t) => said.push(t));
  const store = { settings: { voice: { enabled: true, battery: true, mode: false } } };
  const voice = new Voice(store);
  for (const p of [72, 70.5, 69.8, 65, 60.2, 59.9, 61, 59.5, 75, 69]) voice.battery(p);
  assert.deepEqual(said, ['Batterie 60 pour cent', 'Batterie 50 pour cent', 'Batterie 60 pour cent']);
  voice.say('mode', 'Mode Sport');
  assert.equal(said.length, 3); // catégorie désactivée
  store.settings.voice.enabled = false;
  voice.say('battery', 'x');
  assert.equal(said.length, 3);
  assert.equal(sayNumber(4.25), '4,3');
  assert.equal(sayNumber(5), '5');
  setNativeSpeaker(null);
});
