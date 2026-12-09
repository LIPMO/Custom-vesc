// Assistant de premier démarrage : préréglages, étapes, résumé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VEHICLES, vehicleKey, vehicleSettings, packCells, packVolts, shouldOpen, stepsFor, dashboardSettings, summary,
} from '../js/setup.js';
import { DEFAULT_SETTINGS } from '../js/store.js';

const settings = () => structuredClone(DEFAULT_SETTINGS);

test('étapes : téléphone dédié dans l\'APK, anti-plantage seulement avec le module', () => {
  assert.deepEqual(stepsFor(), ['welcome', 'vehicle', 'battery', 'connect', 'safety', 'done']);
  assert.deepEqual(stepsFor({ native: true }), ['welcome', 'vehicle', 'battery', 'connect', 'dashboard', 'safety', 'done']);
  assert.ok(stepsFor({ native: true, module: true }).includes('systeme'));
});

test('ouverture : installation neuve oui, démo ou assistant terminé non', () => {
  assert.equal(shouldOpen({ setup: { done: false }, demo: false }), true);
  assert.equal(shouldOpen({ setup: { done: false }, demo: true }), false);
  assert.equal(shouldOpen({ setup: { done: true }, demo: false }), false);
});

test('véhicules types : réglages écrits et reconnus ensuite', () => {
  const s = settings();
  for (const [k, v] of vehicleSettings('skate')) {
    const [a, b] = k.split('.');
    s[a][b] = v;
  }
  assert.equal(s.vehicle.wheelDiameterMm, 90);
  assert.equal(s.battery.cells, 10);
  assert.equal(vehicleKey(s.vehicle), 'skate');
  // Les réglages par défaut correspondent à la trottinette 10"
  assert.equal(vehicleKey(DEFAULT_SETTINGS.vehicle), 'scooter');
  assert.deepEqual(vehicleSettings('other'), []);
  for (const p of Object.values(VEHICLES)) assert.ok(p.label && p.icon);
});

test('tensions du commerce : 48 V = 13S Li-ion, 60 V = 16S, LiFePO4 calculé', () => {
  assert.equal(packCells(36), 10);
  assert.equal(packCells(48), 13);
  assert.equal(packCells(52), 14);
  assert.equal(packCells(60), 16);
  assert.equal(packCells(72), 20);
  assert.equal(packCells(48, 'lifepo4'), 15);
  assert.equal(packVolts({ cells: 13, chemistry: 'liion' }), 47);
});

test('téléphone dédié : connexion auto, écran de conduite et réveil au branchement', () => {
  assert.deepEqual(Object.fromEntries(dashboardSettings(true)), {
    'dashboard.autoConnect': true, 'dashboard.startRiding': true,
    'kiosk.wakeOnPower': true, 'kiosk.awakeCharging': true, 'kiosk.immersive': true,
  });
  assert.equal(Object.fromEntries(dashboardSettings(false))['dashboard.startRiding'], false);
});

test('résumé : véhicule, batterie, chargeur, contrôleur, module et options', () => {
  const s = settings();
  s.battery.chargerA = 10;
  s.battery.chargeTarget = 80;
  s.voice.enabled = true;
  const rows = Object.fromEntries(summary(s, { connected: 'VESC 6', dedicated: true, module: true }));
  assert.match(rows['Véhicule'], /^Trottinette · roue 254 mm · 30 pôles$/);
  assert.match(rows['Batterie'], /13S Li-ion · 47 V · 15 Ah · \d+ Wh/);
  assert.equal(rows['Chargeur'], "10 A · charge jusqu'à 80 %");
  assert.match(rows['Contrôleur'], /VESC 6/);
  assert.match(rows['Téléphone'], /fixé sur le véhicule/);
  assert.match(rows['Anti-plantage'], /processeur bridé · charge limitée à 80 % · écran éteint sans gestes/);
  assert.equal(rows['Options'], 'annonces vocales');
  const web = Object.fromEntries(summary(settings()));
  assert.ok(!('Téléphone' in web) && !('Anti-plantage' in web));
  assert.match(web['Chargeur'], /estimé/);
});
