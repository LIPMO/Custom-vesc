// Boutons physiques : touches volume du téléphone, télécommande Bluetooth au guidon
// (déclencheur photo, télécommande multimédia ou de présentation).
// Appui court et appui long sur volume + / − ; suivant / précédent / lecture pour les télécommandes.
import { $, setText, toast } from './dom.js';
import { beep } from '../alerts.js';
import { speak, sayNumber } from '../voice.js';
import { fmt, toSpeed, toDist, speedUnit } from '../units.js';

export const BUTTON_ACTIONS = {
  none: 'Rien',
  powerUp: 'Puissance +10 %',
  powerDown: 'Puissance −10 %',
  modeNext: 'Mode suivant',
  modePrev: 'Mode précédent',
  lock: 'Verrouiller / déverrouiller',
  riding: 'Écran de conduite',
  status: 'Annonce vitesse, batterie, autonomie',
  horn: 'Bip d\'avertissement',
};

export const BUTTON_KEYS = {
  up: 'Volume + (appui court)',
  upLong: 'Volume + (appui long)',
  down: 'Volume − (appui court)',
  downLong: 'Volume − (appui long)',
  next: 'Télécommande : suivant',
  prev: 'Télécommande : précédent',
  play: 'Télécommande : lecture / pause',
};

const LONG_MS = 600;

/** Touche du navigateur (clavier ou télécommande Bluetooth vue comme un clavier) → touche RideDash. */
export function webKey(e) {
  switch (e.key) {
    case 'AudioVolumeUp': case 'VolumeUp': case 'PageUp': case 'ArrowUp': return 'up';
    case 'AudioVolumeDown': case 'VolumeDown': case 'PageDown': case 'ArrowDown': return 'down';
    case 'MediaTrackNext': case 'ArrowRight': return 'next';
    case 'MediaTrackPrevious': case 'ArrowLeft': return 'prev';
    case 'MediaPlayPause': case 'MediaPlay': case 'MediaPause': return 'play';
    default: return null;
  }
}

export function initButtons(app, native) {
  const { store, telemetry } = app;
  const pressed = new Map(); // touche → { t, timer, long }
  let lastLabel = '';

  const cfg = () => store.settings.buttons;
  const active = () => cfg().enabled && document.visibilityState === 'visible'
    && (!cfg().onlyRiding || document.body.classList.contains('riding'))
    && !document.querySelector('dialog[open]');

  /** Côté Android : les touches ne sont interceptées (volume bloqué) que si la fonction est active. */
  function syncNative() {
    native?.keys?.set(cfg().enabled && (!cfg().onlyRiding || document.body.classList.contains('riding')));
  }

  function run(action, keyName) {
    lastLabel = `${BUTTON_KEYS[keyName] || keyName} → ${BUTTON_ACTIONS[action] || action}`;
    setText($('#btnKeyLast'), `Dernier appui : ${lastLabel}`);
    app.kioskWake?.();
    const r = store.settings.ride;
    switch (action) {
      case 'powerUp':
        if (r.unlimited || store.locked) return;
        app.setRide({ power: r.power + 10 });
        break;
      case 'powerDown':
        if (r.unlimited || store.locked) return;
        app.setRide({ power: r.power - 10 });
        break;
      case 'modeNext': app.cycleMode?.(1); break;
      case 'modePrev': app.cycleMode?.(-1); break;
      case 'lock': app.toggleLock(); break;
      case 'riding': app.setRiding(!document.body.classList.contains('riding')); break;
      case 'horn': beep(1500, 220, 3); break;
      case 'status': announce(); break;
      default: return;
    }
    if (navigator.vibrate && store.settings.alerts.vibrate) navigator.vibrate(25);
  }

  /** Annonce vocale à la demande (même si les annonces automatiques sont coupées). */
  function announce() {
    const s = telemetry.last;
    const u = store.settings.units;
    if (!app.connected || !s) { speak('Contrôleur non connecté', { flush: true }); return; }
    const parts = [`${fmt(Math.abs(toSpeed(s.speed, u)), 0)} ${speedUnit(u) === 'mph' ? 'miles par heure' : 'kilomètres heure'}`];
    if (s.batteryPct != null) parts.push(`batterie ${Math.round(s.batteryPct)} pour cent`);
    if (s.rangeKm != null) parts.push(`autonomie ${sayNumber(toDist(s.rangeKm, u), 0)} ${u.speed === 'mph' ? 'miles' : 'kilomètres'}`);
    speak(parts.join(', '), { flush: true });
  }

  function press(key) {
    if (!active() || pressed.has(key)) return;
    const st = { t: Date.now(), long: false, timer: null };
    // Volume + / − : appui long pour une deuxième action
    if (key === 'up' || key === 'down') {
      st.timer = setTimeout(() => {
        st.long = true;
        run(cfg()[`${key}Long`], `${key}Long`);
      }, LONG_MS);
    }
    pressed.set(key, st);
  }

  function release(key) {
    const st = pressed.get(key);
    pressed.delete(key);
    if (!st || !active()) { if (st) clearTimeout(st.timer); return; }
    clearTimeout(st.timer);
    if (!st.long) run(cfg()[key], key);
  }

  // APK : touches transmises par Android (volume, multimédia, présentation)
  native?.keys?.onKey(({ key, action }) => {
    if (action === 'down') press(key);
    else release(key);
  });

  // Navigateur : télécommandes Bluetooth vues comme un clavier
  document.addEventListener('keydown', (e) => {
    const key = webKey(e);
    if (!key || !active() || e.target.closest?.('input, textarea, select')) return;
    e.preventDefault();
    if (!e.repeat) press(key);
  });
  document.addEventListener('keyup', (e) => {
    const key = webKey(e);
    if (!key || !pressed.has(key)) return;
    e.preventDefault();
    release(key);
  });

  // Réglages : une liste d'actions par touche
  function renderSettings() {
    const box = $('#buttonSlots');
    const c = cfg();
    box.innerHTML = Object.entries(BUTTON_KEYS).map(([k, label]) => `<label class="field"><span>${label}</span><select data-button="${k}">${Object.entries(BUTTON_ACTIONS).map(([a, al]) => `<option value="${a}"${c[k] === a ? ' selected' : ''}>${al}</option>`).join('')}</select></label>`).join('');
  }
  $('#buttonSlots').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-button]');
    if (sel) store.set(`buttons.${sel.dataset.button}`, sel.value);
  });
  $('#btnButtonsTest').addEventListener('click', () => {
    if (!cfg().enabled) store.set('buttons.enabled', true);
    if (cfg().onlyRiding) toast({ level: 'info', title: 'Essai des boutons', message: 'Les boutons agissent en mode conduite. Passez en mode conduite puis appuyez sur volume + ou −.' });
    else toast({ level: 'info', title: 'Essai des boutons', message: 'Appuyez sur volume + ou − (ou sur votre télécommande).' });
  });

  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w.startsWith('settings.buttons') || w === 'all') { renderSettings(); syncNative(); }
  });
  app.events.addEventListener('riding', syncNative);
  app.events.addEventListener('page', syncNative);
  renderSettings();
  syncNative();
}
