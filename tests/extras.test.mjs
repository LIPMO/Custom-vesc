// Trajets GPS, autonomie apprise, inclinaison, thème auto, sauvegarde de configuration, boutons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TripRecorder, tripStats, tripGpx, haversine } from '../js/trip.js';
import { learnConsumption, rangeConsumption } from '../js/battery.js';
import { MotionTracker, leanFromYaw } from '../js/motion.js';
import { ambientStep } from '../js/ui/ambient.js';
import { toBase64, fromBase64, validBackup } from '../js/ui/backup.js';
import { webKey } from '../js/ui/buttons.js';
import { confSignature, encode, COMM } from '../js/vesc/commands.js';

test('trajet GPS : distance, dénivelé filtré, points imprécis ignorés, GPX', () => {
  const trip = new TripRecorder();
  const t0 = Date.now();
  // 10 points vers le nord, ~11 m chacun, montée de 1 m par point
  for (let i = 0; i < 10; i++) {
    trip.addGps({ lat: 45 + i * 0.0001, lon: 5, speedKmh: 20, t: t0 + i * 2500, accuracy: 5, alt: 200 + i, altAccuracy: 4 });
  }
  trip.addGps({ lat: 46, lon: 5, speedKmh: 20, t: t0 + 30000, accuracy: 200, alt: 500 }); // imprécis : ignoré
  const d = trip.data;
  assert.equal(d.gps.length, 10);
  assert.ok(Math.abs(d.gpsDistM - haversine(45, 5, 45.0009, 5)) < 0.5);
  assert.ok(d.climbM >= 3 && d.climbM <= 9, `montée ${d.climbM}`);
  assert.equal(d.descentM, 0);
  // Sans tachymètre, la distance GPS sert de distance du trajet
  assert.ok(Math.abs(tripStats(d).km - d.gpsDistM / 1000) < 1e-9);
  const gpx = tripGpx(d, 'Essai <1>');
  assert.match(gpx, /<ele>209<\/ele>/);
  assert.match(gpx, /<speed>5\.56<\/speed>/);
  assert.match(gpx, /Essai &lt;1&gt;/);
  assert.equal((gpx.match(/<trkpt /g) || []).length, 10);
});

test('trajet : records d\'inclinaison et de force G', () => {
  const trip = new TripRecorder();
  trip.addMotion({ lean: -32, accelG: 0.4 });
  trip.addMotion({ lean: 18, accelG: -0.7 });
  trip.addMotion({ lean: NaN, accelG: 0.2 });
  assert.equal(trip.data.maxLeanL, 32);
  assert.equal(trip.data.maxLeanR, 18);
  assert.equal(trip.data.maxAccelG, 0.4);
  assert.equal(trip.data.maxBrakeG, 0.7);
});

test('consommation apprise : moyenne pondérée, mesures absurdes ignorées', () => {
  let l = learnConsumption(null, 10, 200); // 20 Wh/km
  assert.equal(l.whPerKm, 20);
  l = learnConsumption(l, 10, 300); // 30 Wh/km
  assert.equal(l.whPerKm, 25);
  assert.deepEqual(learnConsumption(l, 0.5, 20), l); // trop court
  assert.deepEqual(learnConsumption(l, 5, 2000), l); // 400 Wh/km : incohérent
  // Mémoire limitée : un long historique n'empêche pas de suivre un changement
  let m = { whPerKm: 20, km: 1000 };
  for (let i = 0; i < 6; i++) m = learnConsumption(m, 10, 300);
  assert.ok(m.whPerKm > 25, `${m.whPerKm}`);
  // Autonomie : la conso apprise remplace la valeur par défaut en début de trajet
  assert.equal(rangeConsumption({ km: 0, whPerKm: null }, { whPerKm: 22 }, 18), 22);
  assert.equal(rangeConsumption({ km: 0, whPerKm: null }, null, 18), 18);
  assert.equal(rangeConsumption({ km: 6, whPerKm: 30 }, { whPerKm: 22 }, 18), 30);
});

test('inclinaison : sin(angle) = v·ω/g, gauche négatif, arrêt = 0', () => {
  // 36 km/h, virage à gauche à 0,5 rad/s → asin(10*0.5/9.81) ≈ 30,6°
  assert.ok(Math.abs(leanFromYaw(10, 0.5) + 30.65) < 0.1);
  assert.ok(leanFromYaw(10, -0.5) > 30);
  assert.ok(leanFromYaw(10, 0.5, true) > 30);
  assert.equal(leanFromYaw(1, 2), 0);

  // Téléphone fixé debout (portrait) : gravité sur y, le lacet du véhicule se lit sur gamma
  const m = new MotionTracker();
  for (let i = 0; i < 400; i++) m.updateGravity([0, 9.81, 0], 0.05);
  m.updateSpeed(0, 36);
  for (let i = 0; i < 100; i++) m.updateRotation({ alpha: 0, beta: 0, gamma: 0.5 * 180 / Math.PI }, 0.02);
  assert.ok(Math.abs(m.lean + 30.65) < 0.5, `inclinaison ${m.lean}`);
  assert.ok(Math.abs(m.latG - Math.tan(30.65 * Math.PI / 180)) < 0.02);
  // Accélération : 0 → 36 km/h en ~2 s ≈ 0,5 g (lissée)
  const a = new MotionTracker();
  for (let i = 0; i <= 20; i++) a.updateSpeed(i * 100, i * 1.8);
  assert.ok(a.accelG > 0.4 && a.accelG < 0.55, `accel ${a.accelG}`);
});

test('thème auto : hystérésis et confirmation, plein soleil', () => {
  const st = { theme: null, sun: false, pendingTheme: null, pendingSun: null, since: 0, sunSince: 0 };
  ambientStep(st, 5, 0);
  assert.equal(st.theme, null);
  ambientStep(st, 5, 4500);
  assert.equal(st.theme, 'dark');
  ambientStep(st, 100, 9000); // zone intermédiaire : pas de changement
  assert.equal(st.theme, 'dark');
  ambientStep(st, 30000, 10000);
  ambientStep(st, 30000, 12500);
  assert.equal(st.sun, true);
  ambientStep(st, 30000, 15000);
  assert.equal(st.theme, 'light');
  ambientStep(st, 8000, 16000); // entre les deux seuils : reste au soleil
  assert.equal(st.sun, true);
});

test('sauvegarde de configuration : signature, base64, commandes', () => {
  const bytes = new Uint8Array(700).map((_, i) => (i * 37) & 0xff);
  bytes.set([0x3e, 0x91, 0x0b, 0x6f]);
  assert.equal(confSignature(bytes), 0x3e910b6f);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
  const b = { mc: toBase64(bytes), mcSig: 0x3e910b6f, date: Date.now() };
  assert.ok(validBackup(b));
  assert.ok(!validBackup({ ...b, mcSig: 1 }));
  assert.ok(!validBackup({ date: 1 }));
  const set = encode.setConf('mc', bytes);
  assert.equal(set[0], COMM.SET_MCCONF);
  assert.equal(set.length, 701);
  assert.equal(encode.getConf('app')[0], COMM.GET_APPCONF);
});

test('boutons : touches de télécommande reconnues', () => {
  assert.equal(webKey({ key: 'AudioVolumeUp' }), 'up');
  assert.equal(webKey({ key: 'PageDown' }), 'down');
  assert.equal(webKey({ key: 'MediaTrackNext' }), 'next');
  assert.equal(webKey({ key: 'MediaPlayPause' }), 'play');
  assert.equal(webKey({ key: 'a' }), null);
});

test('module système : causes de redémarrage en clair et réglages envoyés', async () => {
  const { causeText, configText, parseEtat } = await import('../js/ui/systeme.js');
  assert.match(causeText('kernel_panic'), /noyau/);
  assert.match(causeText('reboot', 'Watchdog bark! Now = 1'), /chien de garde/);
  assert.match(causeText('shutdown,battery'), /Batterie vide/);
  assert.match(causeText('shutdown,thermal'), /Surchauffe/);
  assert.equal(causeText('reboot,userrequested'), 'Redémarrage normal');
  assert.equal(configText({ stabilite: true, relance: false, chargeMax: 80, tempMax: 0 }), 'stabilite=1\nrelance=0\ncharge_max=80\ntemp_max=0\necran_eteint=0\n');
  assert.match(configText({ couperEcran: false }), /^ecran_eteint=1$/m);
  assert.equal(parseEtat(''), null);
  assert.equal(parseEtat('{"cassé'), null);
  assert.equal(parseEtat('{"module":"v1","redemarrages":[]}').module, 'v1');
});
