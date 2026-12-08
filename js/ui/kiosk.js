// Kiosque (façon Fully Kiosk) : code d'accès, pages protégées, téléphone bloqué sur RideDash,
// réveil au branchement, luminosité, atténuation à l'arrêt et économiseur d'écran.
import { $, setText, toast } from './dom.js';
import { speak, voiceSupported } from '../voice.js';

export const PROTECTED_PAGES = new Set(['settings', 'kiosk']);
const SESSION_MS = 2 * 60 * 1000; // après le code, les réglages restent ouverts 2 min
const MAX_TRIES = 5;

/** Empreinte du code (le code lui-même n'est jamais enregistré). */
export async function hashPin(pin) {
  const data = new TextEncoder().encode(`ridedash:${pin}`);
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0x811c9dc5; // repli FNV-1a (page non sécurisée)
  for (const b of data) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  return `fnv${h.toString(16)}`;
}

export const validPin = (v) => /^\d{4,8}$/.test(v);

/**
 * Demande un code. check(code) → true si accepté, sinon un message d'erreur (chaîne).
 * Résout true (accepté) ou false (annulé).
 */
function pinPrompt({ title, text = '', okLabel = 'Valider', check }) {
  const dlg = $('#pinDialog');
  const input = $('#pinInput');
  const err = $('#pinError');
  setText($('#pinTitle'), title);
  setText($('#pinText'), text);
  $('#pinOk').textContent = okLabel;
  input.value = '';
  err.hidden = true;
  return new Promise((resolve) => {
    let busy = false;
    const done = (v) => {
      $('#pinOk').removeEventListener('click', onOk);
      $('#pinCancel').removeEventListener('click', onCancel);
      input.removeEventListener('keydown', onKey);
      dlg.removeEventListener('close', onCancel);
      if (dlg.open) dlg.close();
      resolve(v);
    };
    const onOk = async (e) => {
      e?.preventDefault();
      if (busy) return;
      busy = true;
      const res = await check(input.value.trim());
      busy = false;
      if (res === true) { done(true); return; }
      err.textContent = res || 'Code incorrect';
      err.hidden = false;
      input.value = '';
      input.focus();
      if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
    };
    // L'évènement « close » arrive après coup : celui d'un dialogue précédent ne doit pas fermer celui-ci
    const onCancel = (e) => { if (e?.type === 'close' && dlg.open) return; done(false); };
    const onKey = (e) => { if (e.key === 'Enter') onOk(e); };
    $('#pinOk').addEventListener('click', onOk);
    $('#pinCancel').addEventListener('click', onCancel);
    input.addEventListener('keydown', onKey);
    dlg.addEventListener('close', onCancel);
    dlg.showModal();
    setTimeout(() => input.focus(), 50);
  });
}

export function initKiosk(app, native) {
  const { store, telemetry } = app;
  const nk = native?.kiosk || null;
  let unlockedUntil = 0;
  let tries = 0;
  let blockedUntil = 0;

  // ------------------------------------------------------------ Code
  async function askCurrent(title, text) {
    const pin = store.settings.kiosk.pin;
    return pinPrompt({
      title, text,
      check: async (v) => {
        if (Date.now() < blockedUntil) return `Trop d'essais : patientez ${Math.ceil((blockedUntil - Date.now()) / 1000)} s`;
        if ((await hashPin(v)) === pin) { tries = 0; return true; }
        tries++;
        if (tries >= MAX_TRIES) { tries = 0; blockedUntil = Date.now() + 30000; return 'Trop d\'essais : patientez 30 s'; }
        return `Code incorrect (${MAX_TRIES - tries} essai${MAX_TRIES - tries > 1 ? 's' : ''} avant blocage)`;
      },
    });
  }

  /**
   * Vérifie le code avant une action protégée.
   * scope : 'settings' (réglages, sortie du kiosque), 'unlock' (véhicule, alarme) ou 'always'.
   */
  app.requirePin = async (scope = 'settings', title = 'Code du kiosque') => {
    const k = store.settings.kiosk;
    if (!k.pin) return true;
    if (scope === 'settings' && !k.protectSettings) return true;
    if (scope === 'unlock' && !k.protectUnlock) return true;
    if (scope === 'settings' && Date.now() < unlockedUntil) return true;
    const ok = await askCurrent(title, scope === 'unlock' ? 'Code demandé pour déverrouiller.' : 'Code demandé pour accéder aux réglages.');
    if (ok && scope !== 'unlock') unlockedUntil = Date.now() + SESSION_MS;
    return ok;
  };

  /** Faut-il le code pour ouvrir cette page ? */
  app.pageNeedsPin = (page) => {
    const k = store.settings.kiosk;
    return PROTECTED_PAGES.has(page) && !!k.pin && k.protectSettings && Date.now() >= unlockedUntil;
  };

  async function setPin() {
    if (store.settings.kiosk.pin && !(await askCurrent('Code actuel', 'Entrez le code actuel pour le changer.'))) return;
    let first = '';
    const ok = await pinPrompt({
      title: 'Nouveau code', text: '4 à 8 chiffres. Notez-le : sans lui, il faudra effacer les données de l\'appli.',
      check: async (v) => (validPin(v) ? ((first = v), true) : '4 à 8 chiffres'),
    });
    if (!ok) return;
    const ok2 = await pinPrompt({ title: 'Confirmez le code', check: async (v) => (v === first ? true : 'Les deux codes sont différents') });
    if (!ok2) return;
    store.set('kiosk.pin', await hashPin(first));
    unlockedUntil = Date.now() + SESSION_MS;
    toast({ level: 'ok', title: 'Code enregistré' });
  }

  async function clearPin() {
    if (!(await askCurrent('Supprimer le code', 'Entrez le code actuel.'))) return;
    store.set('kiosk.pin', '');
    if (store.settings.kiosk.lockTask) store.set('kiosk.lockTask', false);
    toast({ level: 'info', title: 'Code supprimé' });
  }

  $('#btnPinSet').addEventListener('click', setPin);
  $('#btnPinClear').addEventListener('click', clearPin);
  $('#btnVoiceTest').addEventListener('click', () => {
    if (!voiceSupported()) {
      toast({ level: 'warn', title: 'Synthèse vocale indisponible', message: 'Ce navigateur ne sait pas parler.' });
      return;
    }
    speak('Test des annonces vocales. Batterie 80 pour cent.', { flush: true });
    if (!store.settings.voice.enabled) toast({ level: 'info', title: 'Annonces désactivées', message: 'Activez « Annonces vocales » pour les entendre en roulant.' });
  });

  // ------------------------------------------------------------ Téléphone bloqué (natif)
  let lockTaskActive = false;

  async function applyNative({ start = false } = {}) {
    if (!nk) return;
    const k = store.settings.kiosk;
    await nk.set({ showWhenLocked: k.showOnLock || k.wakeOnPower, wakeOnPower: k.wakeOnPower });
    const st = await nk.status();
    lockTaskActive = !!st.lockTask;
    // L'épinglage est remis au démarrage de l'appli et quand on active l'option,
    // pas à chaque retour : si on le retire avec le geste d'Android, on peut toujours en sortir.
    if (k.lockTask && !lockTaskActive && start) {
      const r = await nk.lockTask(true);
      lockTaskActive = !!r?.active;
    }
    if (!k.lockTask && lockTaskActive) {
      await nk.lockTask(false);
      lockTaskActive = false;
    }
    renderStatus();
  }

  function renderStatus() {
    const k = store.settings.kiosk;
    const el = $('#kioskStatus');
    const parts = [];
    parts.push(k.pin ? 'Code défini' : 'Pas de code');
    if (nk) parts.push(lockTaskActive ? 'téléphone bloqué sur RideDash' : 'téléphone libre');
    if (app.plugged) parts.push('en charge');
    el.textContent = parts.join(' · ');
    el.classList.toggle('on', !!k.pin && (!nk || lockTaskActive));
    $('#btnPinSet').lastElementChild.textContent = k.pin ? 'Changer le code' : 'Définir un code';
    $('#btnPinClear').hidden = !k.pin;
  }

  // ------------------------------------------------------------ Branchement (charge)
  app.plugged = false;
  function setPlugged(v) {
    v = !!v;
    if (v === app.plugged) return;
    app.plugged = v;
    if (v) activity();
    renderStatus();
    app.emit('power', v);
  }
  if (nk) {
    nk.status().then((st) => setPlugged(st.plugged));
    nk.onPower((e) => setPlugged(e.plugged));
  } else if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      setPlugged(b.charging);
      b.addEventListener('chargingchange', () => setPlugged(b.charging));
    }).catch(() => {});
  }

  // ------------------------------------------------------------ Luminosité, atténuation, économiseur
  const dimmer = $('#dimmer');
  const saver = $('#saver');
  let lastTouch = Date.now();
  let lastMove = Date.now();
  let lastConn = Date.now();
  let level = null; // luminosité appliquée
  let state = 'on';

  function activity() {
    lastTouch = Date.now();
    if (state !== 'on') tick();
  }

  function setBrightness(v) {
    if (v === level) return;
    level = v;
    if (nk) nk.brightness(v);
    else dimmer.style.opacity = v < 0 || v >= 100 ? '0' : String((1 - v / 100) * 0.9);
  }

  function renderSaverClock() {
    const d = new Date();
    setText($('#saverClock'), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    const date = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    setText($('#saverDate'), date.charAt(0).toUpperCase() + date.slice(1));
  }

  function tick() {
    const s = store.settings.screen;
    const now = Date.now();
    if (app.connState !== 'disconnected') lastConn = now;
    const idle = now - lastTouch;
    const alarm = app.alarmActive?.();
    let next = 'on';
    if (!alarm && s.saver && app.connState === 'disconnected' && idle > s.saverAfter * 60000 && now - lastConn > s.saverAfter * 60000) next = 'saver';
    else if (!alarm && s.dimParked && idle > s.dimAfter * 1000 && now - lastMove > s.dimAfter * 1000) next = 'dim';
    if (next !== state) {
      state = next;
      saver.hidden = state !== 'saver';
      dimmer.style.pointerEvents = state === 'dim' ? 'auto' : 'none';
      app.emit('screen', state);
    }
    if (state === 'saver') renderSaverClock();
    // Plein soleil : luminosité maximale tant que l'écran est actif
    setBrightness(state === 'saver' ? 1 : state === 'dim' ? s.dimLevel : app.sunlight ? 100 : s.brightness);
  }

  // Le toucher qui réveille l'écran n'actionne rien d'autre (calques au-dessus de l'appli)
  saver.addEventListener('pointerdown', (e) => { e.preventDefault(); activity(); });
  dimmer.addEventListener('pointerdown', (e) => { e.preventDefault(); activity(); });
  document.addEventListener('pointerdown', () => { lastTouch = Date.now(); }, { capture: true, passive: true });
  document.addEventListener('keydown', activity, { capture: true });
  telemetry.addEventListener('sample', (e) => {
    if (Math.abs(e.detail.speed) > 1) {
      lastMove = Date.now();
      if (state === 'dim') tick();
    }
  });
  app.events.addEventListener('sunlight', () => tick());
  app.events.addEventListener('connection', (e) => {
    if (e.detail.state === 'connected') { lastMove = Date.now(); activity(); }
  });
  app.kioskWake = activity;
  setInterval(tick, 1000);

  // ------------------------------------------------------------ Réactions aux réglages
  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || w.startsWith('settings.kiosk')) {
      const startLock = w === 'settings.kiosk.lockTask' && store.settings.kiosk.lockTask;
      if (startLock && !store.settings.kiosk.pin) toast({ level: 'warn', title: 'Pensez à définir un code', message: 'Sans code, n\'importe qui peut désactiver le blocage dans les réglages.' });
      applyNative({ start: startLock });
      app.updateBars?.();
      app.updateWakeLock?.();
    }
    if (w.startsWith('settings.screen')) { level = null; activity(); tick(); }
  });
  app.events.addEventListener('page', (e) => { if (e.detail === 'kiosk') { renderStatus(); applyNative(); } });
  native?.onResume?.(() => { level = null; activity(); applyNative(); });

  renderStatus();
  applyNative({ start: true });
  tick();
}
