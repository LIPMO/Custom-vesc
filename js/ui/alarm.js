// Alarme antivol : quand le véhicule est verrouillé, la roue qui tourne (ou les secousses du
// téléphone) déclenche sirène, vibrations et écran rouge clignotant.
import { $, setText } from './dom.js';
import { siren } from '../alerts.js';
import { speak } from '../voice.js';

const WHEEL_KMH = 2.5;   // vitesse de roue considérée comme un déplacement
const WHEEL_SAMPLES = 3; // mesures consécutives (≈ 0,3 s à 10 Hz)
const SHAKE_MS2 = 3.5;   // écart d'accélération (m/s²) considéré comme une secousse
const AUTO_STOP_MS = 60000;
const ARM_STILL_MS = 5000; // l'alarme s'arme après 5 s d'immobilité, véhicule verrouillé

export function initAlarm(app, native) {
  const { store, telemetry } = app;
  const overlay = $('#alarmOverlay');
  let active = false;
  let wheelCount = 0;
  let quietUntil = 0;
  let autoStop = null;
  let buzz = null;
  let baseline = null;
  let shakes = [];
  let isArmed = false;
  let stillSince = null;

  const armed = () => isArmed && store.locked && store.settings.alarm.enabled;

  /** Armement : verrouillé et immobile depuis 5 s (on peut verrouiller en roulant au pas). */
  function checkArming(speed) {
    if (!store.locked || !store.settings.alarm.enabled) { isArmed = false; stillSince = null; return; }
    if (isArmed) return;
    const now = Date.now();
    if (Math.abs(speed) < 1) {
      if (stillSince == null) stillSince = now;
      if (now - stillSince >= ARM_STILL_MS) {
        isArmed = true;
        app.emit('alarm', { active: false, armed: true });
        app.voice?.say('mode', 'Alarme armée');
      }
    } else stillSince = null;
  }
  app.alarmArmed = () => armed();
  app.alarmActive = () => active;

  function trigger(reason) {
    if (active || Date.now() < quietUntil) return;
    active = true;
    setText($('#alarmReason'), reason);
    overlay.hidden = false;
    siren(true);
    if (navigator.vibrate) {
      navigator.vibrate([600, 200, 600, 200]);
      buzz = setInterval(() => navigator.vibrate([600, 200, 600, 200]), 1600);
    }
    native?.kiosk?.wake();
    if (store.settings.alarm.maxVolume) native?.kiosk?.alarmVolume(true);
    app.kioskWake?.();
    speak('Alarme ! Véhicule verrouillé.', { flush: true });
    clearTimeout(autoStop);
    autoStop = setTimeout(() => stop(), AUTO_STOP_MS);
    app.emit('alarm', { active: true, reason });
  }

  function stop() {
    if (!active) return;
    active = false;
    overlay.hidden = true;
    siren(false);
    clearInterval(buzz);
    clearTimeout(autoStop);
    if (navigator.vibrate) navigator.vibrate(0);
    native?.kiosk?.alarmVolume(false);
    quietUntil = Date.now() + 10000; // le temps de remettre le véhicule en place
    wheelCount = 0;
    shakes = [];
    app.emit('alarm', { active: false });
  }
  app.stopAlarm = stop;

  $('#alarmStop').addEventListener('click', async () => {
    if (await app.requirePin('unlock', "Arrêter l'alarme")) stop();
  });

  app.testAlarm = () => {
    quietUntil = 0;
    trigger('Test de l\'alarme');
    setTimeout(stop, 3000);
  };

  // Roue qui tourne alors que le véhicule est verrouillé
  telemetry.addEventListener('sample', (e) => {
    checkArming(e.detail.speed);
    if (!armed()) { wheelCount = 0; return; }
    if (Math.abs(e.detail.speed) >= WHEEL_KMH) {
      if (++wheelCount >= WHEEL_SAMPLES) trigger('La roue tourne : quelqu\'un déplace le véhicule');
    } else wheelCount = 0;
  });

  // Secousses (accéléromètre du téléphone)
  window.addEventListener('devicemotion', (e) => {
    if (!armed() || !store.settings.alarm.motion) { baseline = null; return; }
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    const mag = Math.hypot(a.x, a.y, a.z);
    if (baseline == null) { baseline = mag; return; }
    baseline += 0.05 * (mag - baseline);
    if (Math.abs(mag - baseline) > SHAKE_MS2) {
      const now = Date.now();
      shakes = shakes.filter((t) => now - t < 1500);
      shakes.push(now);
      if (shakes.length >= 4) trigger('Secousses détectées');
    }
  });

  // Déverrouillage : l'alarme s'arrête
  store.addEventListener('change', (e) => {
    if (e.detail.what !== 'locked') return;
    isArmed = false;
    stillSince = null;
    if (!store.locked) stop();
  });
  $('#btnAlarmTest').addEventListener('click', () => app.testAlarm());
}
