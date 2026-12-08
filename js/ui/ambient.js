// Thème automatique jour / nuit et mode plein soleil, selon la lumière ambiante.
// Capteur de lumière du téléphone dans l'APK (ou du navigateur s'il le propose) ;
// à défaut, le thème suit le réglage clair / sombre du téléphone.

const DARK_BELOW = 30; // lux : pièce sombre, nuit
const LIGHT_ABOVE = 250; // lux : intérieur éclairé, jour
const SUN_ABOVE = 15000; // lux : plein soleil
const SUN_EXIT = 6000;

/**
 * Décision avec hystérésis et délai de confirmation (évite le clignotement sous les arbres).
 * state : { theme, sun, pendingTheme, pendingSun, since, sunSince } mis à jour en place.
 */
export function ambientStep(state, lux, now, { confirmMs = 4000 } = {}) {
  let theme = state.theme;
  if (lux < DARK_BELOW) theme = 'dark';
  else if (lux > LIGHT_ABOVE) theme = 'light';
  if (theme !== state.theme) {
    if (state.pendingTheme !== theme) { state.pendingTheme = theme; state.since = now; }
    if (now - state.since >= confirmMs) { state.theme = theme; state.pendingTheme = null; }
  } else state.pendingTheme = null;

  let sun = state.sun;
  if (lux > SUN_ABOVE) sun = true;
  else if (lux < SUN_EXIT) sun = false;
  if (sun !== state.sun) {
    if (state.pendingSun !== sun) { state.pendingSun = sun; state.sunSince = now; }
    if (now - state.sunSince >= (sun ? 2000 : confirmMs)) { state.sun = sun; state.pendingSun = null; }
  } else state.pendingSun = null;
  return state;
}

export function initAmbient(app, native) {
  const { store } = app;
  const state = { theme: null, sun: false, pendingTheme: null, pendingSun: null, since: 0, sunSince: 0 };
  let sensor = null;
  let listening = false;
  let lightSub = null;
  app.lux = null;

  const wanted = () => store.settings.display.theme === 'auto' || store.settings.display.sun === 'auto';

  function onLux(lux) {
    if (!Number.isFinite(lux)) return;
    app.lux = lux;
    ambientStep(state, lux, Date.now());
    apply();
  }

  function apply() {
    const d = store.settings.display;
    const sun = d.sun === 'on' || (d.sun === 'auto' && state.sun);
    const theme = d.theme === 'auto' ? state.theme : null;
    const changed = sun !== !!app.sunlight || theme !== app.ambientTheme;
    app.sunlight = sun;
    app.ambientTheme = theme;
    document.body.classList.toggle('sunlight', sun);
    if (changed) {
      app.applyTheme?.();
      app.emit('sunlight', sun);
    }
  }

  function start() {
    if (listening) return;
    listening = true;
    if (native?.light) {
      if (!lightSub) lightSub = native.light.onLight((e) => onLux(e.lux));
      native.light.start(true);
      return;
    }
    if ('AmbientLightSensor' in window) {
      try {
        sensor = new window.AmbientLightSensor({ frequency: 1 });
        sensor.addEventListener('reading', () => onLux(sensor.illuminance));
        sensor.addEventListener('error', () => { sensor = null; });
        sensor.start();
      } catch { sensor = null; }
    }
  }

  function stop() {
    if (!listening) return;
    listening = false;
    native?.light?.start(false);
    try { sensor?.stop(); } catch { /* déjà arrêté */ }
    sensor = null;
  }

  function sync() {
    if (wanted() && document.visibilityState === 'visible') start();
    else stop();
    apply();
  }

  /** Pour l'écran Réglages : le capteur est-il disponible ? */
  app.hasLightSensor = () => !!native?.light || 'AmbientLightSensor' in window;

  store.addEventListener('change', (e) => {
    if (e.detail.what.startsWith('settings.display') || e.detail.what === 'all') sync();
  });
  document.addEventListener('visibilitychange', sync);
  sync();
}
