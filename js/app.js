// Point d'entrée : connexion, navigation, application des modes, verrouillage.
import { VescClient, TimeoutError } from './vesc/client.js';
import { BleTransport } from './vesc/transports/ble.js';
import { SerialTransport } from './vesc/transports/serial.js';
import { DemoTransport } from './vesc/transports/demo.js';
import { NativeBleTransport, lastBleDevice } from './vesc/transports/native-ble.js';
import { store } from './store.js';
import { Telemetry } from './telemetry.js';
import { Alerts, unlockAudio } from './alerts.js';
import { Gps } from './gps.js';
import { modeToMcconf } from './modes.js';
import { faultInfo } from './vesc/faults.js';
import { $, $$, toast, wireDialogs, icon, esc, confirmDialog } from './ui/dom.js';
import { initDashboard } from './ui/dashboard.js';
import { initModes } from './ui/modes.js';
import { initLive } from './ui/live.js';
import { initTrips } from './ui/trips.js';
import { initTools } from './ui/tools.js';
import { initSettings } from './ui/settings.js';
import { pickBleDevice } from './ui/blescan.js';
import { initRide, rideMessage } from './ui/ride.js';
import { initCross } from './ui/cross.js';
import { initKiosk } from './ui/kiosk.js';
import { initAlarm } from './ui/alarm.js';
import { initPerf } from './ui/perf.js';
import { initBackup } from './ui/backup.js';
import { initButtons } from './ui/buttons.js';
import { initAmbient } from './ui/ambient.js';
import { initSysteme } from './ui/systeme.js';
import { initSetup } from './ui/setup.js';
import { initEnergy } from './ui/energy.js';
import { initInsights } from './ui/insights.js';
import { initRideExtras } from './ui/ride-extras.js';
import { initLook } from './ui/look.js';
import { initCharge } from './ui/charge.js';
import { MotionTracker } from './motion.js';
import { Voice, setNativeSpeaker } from './voice.js';
import { speedUnit, distUnit, tempUnit, consumptionUnit, fmt, toDist } from './units.js';

export const APP_VERSION = '1.0.20';

// Dans l'APK Android : chargement du pont vers les modules natifs (Bluetooth, partage…)
const NATIVE = !!window.Capacitor?.isNativePlatform?.();
if (NATIVE) {
  try {
    await import('./native.js');
  } catch (err) {
    console.error('Pont natif indisponible', err);
  }
}
const native = window.CustomVescNative || null;
document.body.classList.toggle('native', !!native);

const client = new VescClient();
const telemetry = new Telemetry(client, store);
const gps = new Gps();
const motion = new MotionTracker();

const app = {
  store, client, telemetry, gps, motion,
  events: new EventTarget(),
  fw: null,
  connState: 'disconnected',
  transportName: '',
  pendingModeId: null,
  page: 'dashboard',
  get connected() { return this.connState === 'connected'; },
  isPage(p) { return this.page === p && document.visibilityState === 'visible'; },
  emit(type, detail) { this.events.dispatchEvent(new CustomEvent(type, { detail })); },
};

const voice = new Voice(store);
app.voice = voice;
if (native?.speak) setNativeSpeaker(native.speak);

// Alertes : notification à l'écran, et à voix haute pour les plus importantes
const alerts = new Alerts(store, (n) => {
  toast(n);
  if (n.level === 'warn' || n.level === 'danger') voice.say('alerts', n.title, { flush: n.level === 'danger' });
});
app.alerts = alerts;

// ------------------------------------------------------------ Connexion

function setConnState(state, name = app.transportName) {
  const before = app.connState;
  app.connState = state;
  if (state === 'connected' && before !== 'connected') voice.say('connection', 'Contrôleur connecté');
  if (state === 'disconnected' && (before === 'connected' || before === 'reconnecting')) voice.say('connection', 'Contrôleur déconnecté');
  app.transportName = name;
  const pill = $('#connPill');
  pill.dataset.state = state;
  const label = {
    disconnected: 'Connecter',
    connecting: 'Connexion…',
    reconnecting: 'Reconnexion…',
    connected: name || 'Connecté',
  }[state];
  pill.querySelector('.label').textContent = label;
  document.body.classList.toggle('connected', state === 'connected' || state === 'reconnecting');
  $('#reconnectBanner').hidden = state !== 'reconnecting';
  if (state !== 'connected') $('#staleBanner').hidden = true;
  app.emit('connection', { state });
  updateWakeLock();
  updateGps();
  if (state === 'connected') motion.start();
  else if (state === 'disconnected') motion.stop();
}

app.openConnect = () => openConnect();
app.connect = (kind) => connect(kind);
function openConnect() {
  unlockAudio();
  const notes = [];
  const ble = native ? NativeBleTransport.isSupported() : BleTransport.isSupported() && window.isSecureContext;
  const usb = !native && SerialTransport.isSupported() && window.isSecureContext;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const framed = !native && window.self !== window.top;
  $('#fullAppLink').hidden = !framed;
  $('[data-transport="usb"]').hidden = !!native;
  if (native) {
    if (!ble) notes.push('Module Bluetooth natif indisponible : réinstallez l\'application.');
  } else if (framed) notes.push("Cet aperçu bloque le Bluetooth et l'USB. Essayez le mode démo ici, ou ouvrez l'appli complète pour vous connecter et l'installer.");
  else if (!window.isSecureContext) notes.push("Bluetooth et USB demandent une page sécurisée (https:// ou localhost).");
  else if (!BleTransport.isSupported()) {
    notes.push(ios
      ? "Sur iPhone / iPad, Safari ne gère pas le Bluetooth web : ouvrez l'appli dans le navigateur gratuit « Bluefy »."
      : 'Ce navigateur ne gère pas le Bluetooth web : utilisez Chrome, Edge ou Opera (Android, Windows, macOS, Linux).');
  }
  if (!native && window.isSecureContext && !SerialTransport.isSupported()) notes.push("L'USB est disponible dans Chrome ou Edge sur ordinateur.");
  $('[data-transport="ble"]').disabled = !ble || framed;
  $('[data-transport="usb"]').disabled = !usb || framed;
  $('#supportNote').textContent = notes.join(' ');
  $('#connectDialog').showModal();
}

async function connect(kind) {
  $('#connectDialog').close();
  app.autoPaused = false;
  unlockAudio();
  const c = store.settings.connection;
  let transport;
  if (kind === 'ble' && native) {
    let device;
    try {
      device = await pickBleDevice({ showAllDevices: c.acceptAllBle });
    } catch (err) {
      toast({ level: 'danger', title: 'Bluetooth indisponible', message: friendlyError(err) });
      return;
    }
    if (!device) return; // recherche annulée
    transport = new NativeBleTransport({ device, autoReconnect: c.autoReconnect });
  } else if (kind === 'ble') transport = new BleTransport({ acceptAllDevices: c.acceptAllBle, autoReconnect: c.autoReconnect });
  else if (kind === 'usb') transport = new SerialTransport();
  else transport = new DemoTransport();

  setConnState('connecting', '');
  try {
    await client.connect(transport);
  } catch (err) {
    setConnState('disconnected', '');
    if (err?.name === 'NotFoundError' || err?.name === 'AbortError' || /cancel/i.test(err?.message || '')) return; // sélection annulée
    toast({ level: 'danger', title: 'Connexion impossible', message: friendlyError(err) });
    return;
  }
  await onConnected(true);
}

function friendlyError(err) {
  const msg = err?.message || String(err);
  if (native && /timeout|timed out|connection failed|status 133|gatt/i.test(msg)) {
    return "L'appareil ne répond pas. Rapprochez-vous, vérifiez qu'il est allumé et qu'il n'est pas déjà connecté à une autre appli (VESC Tool…).";
  }
  if (err?.name === 'NetworkError') return "L'appareil ne répond pas. Rapprochez-vous et vérifiez qu'il n'est pas déjà connecté à une autre appli (VESC Tool…).";
  if (err?.name === 'SecurityError') {
    return window.self !== window.top
      ? "Le Bluetooth et l'USB sont bloqués quand l'appli est affichée dans un cadre intégré : ouvrez-la directement à son adresse https."
      : 'Accès refusé par le navigateur.';
  }
  if (err?.name === 'InvalidStateError') return 'Le port est déjà utilisé par une autre application.';
  return msg;
}

async function onConnected(first) {
  setConnState('connected', client.transport?.name || 'VESC');

  app.fw = null;
  for (let i = 0; i < 3 && !app.fw && client.connected; i++) {
    try {
      app.fw = await client.getFwVersion();
    } catch { /* nouvel essai */ }
  }
  app.emit('fw', app.fw);
  if (!client.connected) return;

  telemetry.start();
  if (first) {
    toast({
      level: app.fw ? 'ok' : 'warn',
      title: app.fw ? `Connecté à ${app.transportName}` : 'Liaison établie, mais le VESC ne répond pas',
      message: app.fw ? `Firmware ${app.fw.version}${app.fw.hwName ? ` · ${app.fw.hwName}` : ''}` : 'Vérifiez que le contrôleur est allumé et que le module est bien configuré (UART, 115200 bauds).',
    });
  }

  if (store.settings.connection.autoScanCan || store.settings.telemetry.canPoll) {
    if (!store.settings.telemetry.canIds.length || store.settings.connection.autoScanCan) await scanCan({ silent: true });
  }

  try {
    if (store.locked) await sendMode(store.activeMode, true);
    else if (store.settings.connection.reapplyMode) await sendMode(store.activeMode, false);
  } catch (err) {
    toast({ level: 'warn', title: store.locked ? "Le verrou n'a pas pu être appliqué" : "Le mode n'a pas pu être appliqué", message: err.message });
  }
  // Copie de la configuration du contrôleur (une fois par mois et par contrôleur)
  if (first) setTimeout(() => app.autoBackup?.().catch(() => {}), 1500);
}

client.addEventListener('status', (e) => {
  const { status } = e.detail;
  if (status === 'reconnecting') {
    setConnState('reconnecting');
  } else if (status === 'connected' && app.connState === 'reconnecting') {
    toast({ level: 'ok', title: 'Reconnecté' });
    onConnected(false);
  } else if (status === 'disconnected' && app.connState !== 'disconnected') {
    telemetry.stop();
    const wasConnected = app.connState === 'connected' || app.connState === 'reconnecting';
    setConnState('disconnected', '');
    if (wasConnected && !app.userDisconnect) toast({ level: 'warn', title: 'Contrôleur déconnecté' });
    app.userDisconnect = false;
    scheduleAutoConnect(5000);
  }
});

async function disconnect() {
  app.userDisconnect = true;
  app.autoPaused = true; // l'utilisateur a choisi de se déconnecter : pas de reconnexion auto

  telemetry.stop();
  await client.disconnect();
  setConnState('disconnected', '');
}
app.disconnect = disconnect;

$('#connPill').addEventListener('click', async () => {
  if (app.connState === 'disconnected') openConnect();
  else if (app.connState === 'connecting') { /* patience */ } else {
    if (await confirmDialog({ title: `Se déconnecter de ${app.transportName} ?`, okLabel: 'Déconnecter' })) disconnect();
  }
});
$$('[data-action="connect"]').forEach((b) => b.addEventListener('click', openConnect));
$$('.connect-option').forEach((b) => b.addEventListener('click', () => connect(b.dataset.transport)));

telemetry.addEventListener('stale', (e) => { $('#staleBanner').hidden = !e.detail; });
telemetry.addEventListener('sample', (e) => {
  const s = e.detail;
  alerts.check(s);
  voice.battery(s.batteryPct);
  // Inclinaison et force G : records du trajet en cours
  motion.invert = store.settings.display.leanInvert;
  motion.updateSpeed(s.t, s.speed);
  if (Math.abs(s.speed) > 5) telemetry.trip.addMotion({ lean: motion.hasGyro ? motion.lean : NaN, accelG: motion.accelG });
  const banner = $('#faultBanner');
  if (s.fault) {
    const f = faultInfo(s.fault);
    $('#faultTitle').textContent = `Défaut : ${f.label}`;
    $('#faultHelp').textContent = f.help;
  }
  banner.hidden = !s.fault;
});

// ------------------------------------------------------------ Modes et verrou

async function sendMode(mode, lock) {
  const { opts, setup } = modeToMcconf(mode, store.settings, { lock });
  try {
    await client.setMcconfTemp(opts, setup);
  } catch (err) {
    if (!(err instanceof TimeoutError) || !client.connected) throw err;
    await client.setMcconfTemp(opts, setup); // un second essai (BLE parfois capricieux)
  }
}

app.applyMode = async (id, { force = false } = {}) => {
  const mode = store.modes.find((m) => m.id === id);
  if (!mode || app.pendingModeId) return false;
  if (store.locked) {
    toast({ level: 'warn', title: 'Véhicule verrouillé', message: "Déverrouillez-le d'abord." });
    return false;
  }
  if (id === store.activeModeId && !force && app.connected) {
    // déjà actif : on le renvoie quand même (utile après un redémarrage du VESC)
  }
  if (!app.connected) {
    store.setActiveMode(id);
    toast({ level: 'info', title: `Mode ${mode.name} sélectionné`, message: 'Il sera appliqué à la connexion.' });
    return true;
  }
  app.pendingModeId = id;
  app.emit('pending');
  try {
    await sendMode(mode, false);
    store.setActiveMode(id);
    voice.say('mode', `Mode ${mode.name}`);
    if (navigator.vibrate && store.settings.alerts.vibrate) navigator.vibrate(30);
    toast({ level: 'ok', title: `Mode ${mode.name} activé`, timeout: 1800 });
    return true;
  } catch (err) {
    toast({
      level: 'danger', title: `Mode ${mode.name} non appliqué`,
      message: err instanceof TimeoutError ? "Le contrôleur n'a pas confirmé (firmware trop ancien ou liaison faible)." : err.message,
    });
    return false;
  } finally {
    app.pendingModeId = null;
    app.emit('pending');
  }
};

/**
 * Verrouille (true) ou déverrouille (false) le véhicule.
 * pin : demander le code pour déverrouiller ; reason : message (verrouillage automatique…).
 */
app.setLock = async (want, { pin = true, reason = '' } = {}) => {
  if (want === store.locked) return true;
  if (want && !app.connected) {
    toast({ level: 'warn', title: 'Connectez le contrôleur pour le verrouiller' });
    return false;
  }
  if (!want && pin && !(await app.requirePin('unlock', 'Déverrouiller le véhicule'))) return false;
  try {
    if (app.connected) await sendMode(store.activeMode, want);
    store.setLocked(want);
    voice.say('mode', want ? 'Véhicule verrouillé' : 'Véhicule déverrouillé', { flush: !!reason });
    if (reason && navigator.vibrate && store.settings.alerts.vibrate) navigator.vibrate(want ? [80, 60, 80] : 40);
    toast({
      level: want ? 'warn' : 'ok',
      title: want ? 'Véhicule verrouillé' : 'Véhicule déverrouillé',
      message: reason || (want ? "L'accélérateur est désactivé." : `Mode ${store.activeMode.name}`),
    });
    return true;
  } catch (err) {
    toast({ level: 'danger', title: 'Échec', message: err.message });
    return false;
  }
};
app.toggleLock = () => app.setLock(!store.locked);
/** Renvoie le mode actif (et le verrou) au contrôleur, par exemple après une restauration. */
app.reapplyMode = () => (app.connected ? sendMode(store.activeMode, store.locked) : Promise.resolve());

let rideTimer = null;
let rideWhat = 'power';
/** Puissance / frein / illimité modifiés : on renvoie le mode actif (regroupé si on enchaîne les appuis). */
function scheduleRideApply(what) {
  rideWhat = what;
  clearTimeout(rideTimer);
  rideTimer = setTimeout(async () => {
    const msg = rideMessage(store.settings.ride, rideWhat);
    voice.say('mode', msg.replace(/ %/g, ' pour cent').replace('∞', ''));
    if (!app.connected || store.locked) return;
    try {
      await sendMode(store.activeMode, false);
      toast({ level: store.settings.ride.unlimited ? 'warn' : 'ok', title: msg, timeout: 1600 });
    } catch (err) {
      toast({ level: 'danger', title: 'Réglage non appliqué', message: err instanceof TimeoutError ? "Le contrôleur n'a pas confirmé." : err.message });
    }
  }, 350);
}

function renderLock() {
  const locked = store.locked;
  const top = $('#btnLockTop');
  top.innerHTML = icon(locked ? 'lock' : 'unlock');
  top.classList.toggle('locked', locked);
  for (const id of ['#btnLockDash', '#btnLockModes']) {
    const b = $(id);
    b.innerHTML = `${icon(locked ? 'unlock' : 'lock')}<span>${locked ? 'Déverrouiller' : 'Verrouiller'}</span>`;
    b.classList.toggle('active-lock', locked);
  }
}
$('#btnLockTop').addEventListener('click', () => app.toggleLock());

// ------------------------------------------------------------ CAN

app.scanCan = async ({ silent = false } = {}) => {
  if (!app.connected) {
    if (!silent) toast({ level: 'warn', title: 'Non connecté' });
    return;
  }
  const btn = $('#btnScanCan');
  btn.disabled = true;
  $('#canInfo').textContent = 'Scan du bus CAN en cours…';
  try {
    const ids = (await client.pingCan()).filter((id) => id !== client.localControllerId);
    store.set('telemetry.canIds', ids);
    $('#canInfo').textContent = ids.length ? `${ids.length} contrôleur(s) trouvé(s) sur le bus CAN.` : 'Aucun autre contrôleur sur le bus CAN.';
    if (!silent) toast({ level: 'info', title: ids.length ? `CAN : ${ids.join(', ')}` : 'Aucun contrôleur CAN' });
  } catch (err) {
    $('#canInfo').textContent = 'Le scan CAN a échoué (pas de bus CAN ou firmware trop ancien).';
    if (!silent) toast({ level: 'warn', title: 'Scan CAN impossible', message: err.message });
  } finally {
    btn.disabled = false;
    app.emit('can');
  }
};

// ------------------------------------------------------------ Trajets

app.newTrip = async () => {
  const saved = await telemetry.newTrip();
  // Trajet enregistré : le bilan (distance, coût, note éco, records) est affiché par insights.js
  if (!saved) toast({ level: 'info', title: 'Nouveau trajet', message: 'Le précédent était trop court pour être enregistré.' });
};

// ------------------------------------------------------------ GPS

function onGpsPosition(e) {
  telemetry.addGps(e.detail);
  gpsState(`GPS actif · précision ${Math.round(e.detail.accuracy ?? 0)} m`);
}
gps.addEventListener('position', onGpsPosition);
gps.addEventListener('error', (e) => {
  if (store.settings.gps.record) gpsState(e.detail?.code === 1 ? 'GPS refusé : autorisez la position pour RideDash dans les réglages du téléphone.' : 'Recherche du signal GPS…');
});
function gpsState(text) {
  const el = $('#gpsState');
  el.hidden = !text;
  el.textContent = text;
}
function updateGps() {
  if (!Gps.isSupported()) {
    if (store.settings.gps.record) gpsState('GPS non disponible sur cet appareil.');
    return;
  }
  if (store.settings.gps.record && app.connected) {
    if (!gps.users.has('trip')) gpsState('Recherche du signal GPS…');
    gps.acquire('trip');
  } else {
    gps.release('trip');
    gpsState(store.settings.gps.record ? 'Le tracé démarre à la connexion du contrôleur.' : '');
  }
}

// ------------------------------------------------------------ Écran : veille, mode conduite, thème

let wakeLock = null;
let nativeAwake = false;
async function updateWakeLock() {
  const want = document.visibilityState === 'visible'
    && ((app.connState !== 'disconnected' && store.settings.display.keepAwake)
      || (!!native && store.settings.dashboard.alwaysOn)
      || (store.settings.kiosk.awakeCharging && !!app.plugged)
      || !!app.alarmActive?.());
  if (native) {
    if (want !== nativeAwake) {
      nativeAwake = want;
      native.keepAwake(want);
    }
    return;
  }
  if (want && !wakeLock && 'wakeLock' in navigator) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { /* refusé (économie d'énergie…) */ }
  } else if (!want && wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}
app.updateWakeLock = updateWakeLock;
app.events.addEventListener('power', updateWakeLock);
app.events.addEventListener('alarm', updateWakeLock);
document.addEventListener('visibilitychange', () => {
  updateWakeLock();
  if (document.visibilityState === 'hidden') telemetry.persist();
  else app.emit('page', app.page);
});
window.addEventListener('pagehide', () => telemetry.persist());

app.setRiding = async (on) => {
  document.body.classList.toggle('riding', on);
  app.emit('riding', on);
  if (native) {
    // La WebView ne gère pas le plein écran web : on masque les barres système
    if (on && app.page !== 'dashboard') location.hash = '#/dashboard';
    if (on) window.scrollTo(0, 0);
    app.updateBars();
    return;
  }
  if (on) {
    if (app.page !== 'dashboard') location.hash = '#/dashboard';
    window.scrollTo(0, 0);
    try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* iOS */ }
  } else if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
};
/** Barres système d'Android masquées en mode conduite, ou partout en kiosque plein écran. */
app.updateBars = () => {
  if (native) native.fullscreen(document.body.classList.contains('riding') || store.settings.kiosk.immersive);
};

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && document.body.classList.contains('riding')) {
    document.body.classList.remove('riding');
    app.emit('riding', false);
  }
});

const darkQuery = window.matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  const t = store.settings.display.theme;
  // Plein soleil : thème clair très contrasté ; auto : capteur de lumière, sinon réglage du téléphone
  // sun : selon le lever et le coucher du soleil à la position du véhicule (look.js)
  const theme = app.sunlight ? 'light'
    : t === 'auto' ? (app.ambientTheme || (darkQuery.matches ? 'light' : 'dark'))
      : t === 'sun' ? (app.sunTheme?.() || 'dark') : t;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#f2f4f9' : '#0a0e17';
  native?.barsStyle(theme);
}
darkQuery.addEventListener?.('change', applyTheme);
app.applyTheme = applyTheme;

function applyUnits() {
  const u = store.settings.units;
  $$('.u-speed').forEach((e) => { e.textContent = speedUnit(u); });
  $$('.u-dist').forEach((e) => { e.textContent = distUnit(u); });
  $$('.u-temp').forEach((e) => { e.textContent = tempUnit(u); });
  $$('.u-cons').forEach((e) => { e.textContent = consumptionUnit(u); });
}

store.addEventListener('change', (e) => {
  const w = e.detail.what;
  if (w === 'locked' || w === 'all') renderLock();
  if (w.startsWith('settings.display') || w === 'all') { applyTheme(); updateWakeLock(); }
  if (w.startsWith('settings.units') || w === 'all') applyUnits();
  if (w.startsWith('settings.gps')) updateGps();
  if (w.startsWith('settings.ride.')) scheduleRideApply(w.slice('settings.ride.'.length));
  if (w.startsWith('settings.dashboard') || w === 'all') { applyDashboard(); scheduleAutoConnect(800); }
  if (w === 'settings.vehicle.motorPoles' || w === 'settings.vehicle.gearRatio' || w === 'settings.vehicle.wheelDiameterMm' || w === 'settings.modeOptions.method') {
    // les limites ERPM dépendent du véhicule : on réapplique le mode actif
    if (app.connected && !store.locked && store.settings.modeOptions.method === 'erpm') sendMode(store.activeMode, false).catch(() => {});
  }
});

// ------------------------------------------------------------ Navigation

const TABS = new Set(['dashboard', 'modes', 'live', 'trips', 'more']);

function route() {
  const name = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0];
  const page = $(`.page[data-page="${CSS.escape(name)}"]`) ? name : 'dashboard';
  if (app.pageNeedsPin?.(page)) {
    // On reste sur la page actuelle tant que le code n'est pas donné
    history.replaceState(null, '', `#/${app.page}`);
    app.requirePin('settings').then((ok) => { if (ok) location.hash = `#/${page}`; });
    return;
  }
  const el = $(`.page[data-page="${page}"]`);
  $$('.page').forEach((p) => p.classList.toggle('active', p === el));
  const parent = el.dataset.parent;
  const tab = TABS.has(page) ? page : parent || 'more';
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  $('#pageTitle').textContent = el.dataset.title || 'RideDash';
  $('#btnBack').hidden = !parent;
  document.body.classList.toggle('subpage', !!parent);
  if (page !== 'dashboard' && document.body.classList.contains('riding')) app.setRiding(false);
  app.page = page;
  window.scrollTo(0, 0);
  app.emit('page', page);
}
window.addEventListener('hashchange', route);
$('#btnBack').addEventListener('click', () => {
  const parent = $(`.page[data-page="${app.page}"]`)?.dataset.parent;
  location.hash = `#/${parent || 'dashboard'}`;
});
$('#brand').addEventListener('click', () => { if (!document.body.classList.contains('subpage')) location.hash = '#/dashboard'; });

// ------------------------------------------------------------ À propos, installation, hors ligne

function renderAbout() {
  const secure = window.isSecureContext;
  const items = [
    [native ? NativeBleTransport.isSupported() : secure && BleTransport.isSupported(), 'Bluetooth (BLE)'],
    ...(native ? [] : [[secure && SerialTransport.isSupported(), 'USB (Web Serial)']]),
    [Gps.isSupported(), 'GPS (trace et calibration)'],
    [!!native || 'wakeLock' in navigator, "Écran toujours allumé"],
    [true, 'Mode démo'],
  ];
  $('#compatList').innerHTML = items.map(([ok, label]) => `<li><span class="${ok ? 'ok' : 'ko'}">${ok ? '✓' : '✗'}</span> ${esc(label)}${ok ? '' : ' — non disponible sur ce navigateur'}</li>`).join('')
    + '<li>Contrôleurs : VESC 4.x / 6.x / 75, Flipsky, Makerbase, Spintend, Trampa, ENNOID, VESC Express… (firmware VESC)</li>';
  $('#appVersion').textContent = `Version ${APP_VERSION}${native ? ' · application Android' : ''}`;
}

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#btnInstall').hidden = false;
});
$('#btnInstall').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('#btnInstall').hidden = true;
});

let reloadOnUpdate = false;
if (!native && 'serviceWorker' in navigator && window.isSecureContext && !new URLSearchParams(location.search).has('nosw')) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      sw?.addEventListener('statechange', () => {
        if (sw.state === 'installed' && navigator.serviceWorker.controller) {
          toast({
            level: 'info', title: 'Mise à jour disponible', message: 'Touchez ici pour recharger.', timeout: 0,
            onClick: () => { reloadOnUpdate = true; sw.postMessage('skipWaiting'); },
          });
        }
      });
    });
  }).catch((err) => console.warn('Service worker', err));
  // Recharger seulement quand l'utilisateur a accepté la mise à jour
  // (pas à la première installation, où le service worker prend aussi la main)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadOnUpdate) { reloadOnUpdate = false; location.reload(); }
  });
}

// ------------------------------------------------------------ Bouton retour Android (APK)

if (native) {
  native.onBack(() => {
    if (app.alarmActive?.()) return;
    const open = [...document.querySelectorAll('dialog[open]')].pop();
    if (open?.id === 'setupDialog') { app.setupBack?.(); return; }
    if (open) { open.close(); return; }
    if (document.body.classList.contains('riding')) { app.setRiding(false); return; }
    const parent = $(`.page[data-page="${app.page}"]`)?.dataset.parent;
    if (parent) { location.hash = `#/${parent}`; return; }
    if (app.page !== 'dashboard') { location.hash = '#/dashboard'; return; }
    telemetry.persist();
    if (dashboardHome) return; // écran d'accueil : on ne quitte pas (Android le relancerait aussitôt)
    native.exit();
  });
  native.onResume(() => {
    updateWakeLock();
    app.updateBars();
    app.emit('page', app.page);
    refreshDashboardStatus();
    scheduleAutoConnect(1000);
  });
}

// ------------------------------------------------------------ Mode tableau de bord (APK)

let dashboardHome = false;
let autoTimer = null;
let autoBusy = false;

async function refreshDashboardStatus() {
  if (!native?.dashboard) return;
  const st = await native.dashboard.status();
  dashboardHome = !!st.isDefaultHome;
  const el = $('#dashHomeStatus');
  el.classList.toggle('on', dashboardHome);
  el.textContent = dashboardHome
    ? "RideDash est l'écran d'accueil : il s'ouvre au démarrage du téléphone et avec le bouton Accueil."
    : "RideDash n'est pas l'écran d'accueil du téléphone.";
  $('#btnDashHome').lastChild.textContent = dashboardHome ? "Revenir à l'écran d'accueil habituel" : "Définir comme écran d'accueil";
  $('#btnDashLauncher').hidden = !st.otherLauncher;
}

function applyDashboard() {
  if (!native?.dashboard) return;
  native.dashboard.setOrientation(store.settings.dashboard.orientation);
  updateWakeLock();
}

function scheduleAutoConnect(delay = 1500) {
  clearTimeout(autoTimer);
  if (!native || !store.settings.dashboard.autoConnect || app.autoPaused || !lastBleDevice()) return;
  autoTimer = setTimeout(autoConnectTick, delay);
}

/** Connexion automatique au dernier contrôleur, en boucle tant qu'il n'est pas trouvé. */
async function autoConnectTick() {
  const device = lastBleDevice();
  if (autoBusy || !native || !store.settings.dashboard.autoConnect || app.autoPaused || !device) return;
  if (app.connState !== 'disconnected' || document.querySelector('dialog[open]') || document.visibilityState !== 'visible') {
    scheduleAutoConnect(8000);
    return;
  }
  autoBusy = true;
  try {
    const transport = new NativeBleTransport({ device, autoReconnect: store.settings.connection.autoReconnect, interactive: false });
    setConnState('connecting', '');
    await client.connect(transport);
    await onConnected(true);
  } catch {
    if (app.connState === 'connecting') setConnState('disconnected', '');
  } finally {
    autoBusy = false;
  }
  if (app.connState === 'disconnected') scheduleAutoConnect(10000);
}

if (native?.dashboard) {
  $('#btnDashHome').addEventListener('click', () => native.dashboard.openHomeSettings());
  $('#btnDashSettings').addEventListener('click', () => native.dashboard.openSettings());
  $('#btnDashLauncher').addEventListener('click', () => {
    native.dashboard.openOtherLauncher().catch((err) => toast({ level: 'warn', title: 'Impossible', message: err?.message || String(err) }));
  });
  app.events.addEventListener('page', (e) => { if (e.detail === 'kiosk') refreshDashboardStatus(); });
}

// ------------------------------------------------------------ Démarrage

wireDialogs();
applyTheme();
applyUnits();
renderLock();
renderAbout();
initDashboard(app);
initModes(app);
initLive(app);
const tripsUi = initTrips(app);
initInsights(app, { openTrip: tripsUi.openTrip });
initRideExtras(app, { gps });
initLook(app, { appVersion: APP_VERSION, native });
applyTheme();
initTools(app);
initSettings(app);
initRide(app);
initCross(app);
initKiosk(app, native);
initAlarm(app, native);
initPerf(app);
initBackup(app);
initButtons(app, native);
initAmbient(app, native);
initCharge(app);
initSysteme(app, native);
initEnergy(app);
route();
// Le premier toucher autorise le son (sirène, bips) dans la WebView
document.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
setConnState('disconnected', '');

// Accès console pour le débogage
window.customVesc = app;

// Démarrage direct en démo : index.html?demo
if (new URLSearchParams(location.search).has('demo')) connect('demo');

// Premier lancement : assistant de configuration
initSetup(app, native);

// APK : mode tableau de bord
if (native) {
  applyDashboard();
  refreshDashboardStatus();
  app.updateBars();
  if (store.settings.dashboard.startRiding) app.setRiding(true);
  scheduleAutoConnect(600);
}
