// Assistant de premier démarrage : s'ouvre au premier lancement (installation neuve, ou premier
// démarrage du téléphone avec le module RideDash Système), se relance dans Réglages.
// Les champs [data-setting] de l'assistant sont liés aux réglages par settings.js.
import { $, $$, toast } from './dom.js';
import { CHEMISTRIES, packWh } from '../battery.js';
import {
  VEHICLES, PACKS, vehicleKey, vehicleSettings, packCells, packVolts,
  shouldOpen, stepsFor, dashboardSettings, summary,
} from '../setup.js';
import { parseEtat } from './systeme.js';

const fmt1 = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

export function initSetup(app, native) {
  const { store } = app;
  const dlg = $('#setupDialog');
  let steps = stepsFor({ native: !!native });
  let i = 0;
  let module = false;
  let lineage = '';
  let dedicated = null;
  let otherVehicle = false;

  const setMany = (pairs) => { for (const [k, v] of pairs) store.set(k, v); };

  // ------------------------------------------------------------ Véhicule
  const vehBox = $('#setupVehicles');
  for (const [key, p] of Object.entries(VEHICLES)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'setup-choice';
    b.dataset.vehicle = key;
    b.innerHTML = '<span class="setup-ico"></span><b></b><small></small>';
    b.querySelector('.setup-ico').textContent = p.icon;
    b.querySelector('b').textContent = p.label;
    b.querySelector('small').textContent = p.sub;
    vehBox.append(b);
  }
  vehBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vehicle]');
    if (!b) return;
    otherVehicle = b.dataset.vehicle === 'other';
    setMany(vehicleSettings(b.dataset.vehicle));
    if (otherVehicle) $('#setupVehicleMore').open = true;
    renderVehicle();
  });
  function renderVehicle() {
    const sel = otherVehicle ? 'other' : vehicleKey(store.settings.vehicle);
    for (const b of $$('[data-vehicle]', vehBox)) b.classList.toggle('on', b.dataset.vehicle === sel);
  }

  // ------------------------------------------------------------ Batterie
  const packBox = $('#setupPacks');
  for (const p of PACKS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.volts = p.volts;
    b.textContent = `${p.volts} V`;
    packBox.append(b);
  }
  packBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-volts]');
    if (b) store.set('battery.cells', packCells(Number(b.dataset.volts), store.settings.battery.chemistry));
  });
  function renderBattery() {
    const bt = store.settings.battery;
    for (const b of $$('[data-volts]', packBox)) b.classList.toggle('on', packCells(Number(b.dataset.volts), bt.chemistry) === bt.cells);
    const chem = CHEMISTRIES[bt.chemistry] || CHEMISTRIES.liion;
    const full = chem.curve[chem.curve.length - 1][0] * bt.cells;
    $('#setupPackInfo').textContent = `${bt.cells} cellules : ${packVolts(bt)} V nominal, ${fmt1(full)} V chargée, ${Math.round(packWh(bt))} Wh.`;
  }

  // ------------------------------------------------------------ Connexion
  function renderConn() {
    const el = $('#setupConn');
    const on = app.connState === 'connected';
    el.classList.toggle('on', on);
    el.textContent = on
      ? `✓ Connecté${app.transportName ? ` : ${app.transportName}` : ''}. Les valeurs du véhicule arrivent sur le tableau de bord.`
      : app.connState === 'connecting' ? 'Connexion en cours…' : 'Pas encore connecté.';
    $('#setupConnect').hidden = on;
    $('#setupDemo').hidden = on;
    if (steps[i] === 'connect') $('#setupNext').textContent = on ? 'Suivant' : 'Plus tard';
  }
  $('#setupConnect').addEventListener('click', () => app.openConnect());
  $('#setupDemo').addEventListener('click', () => app.connect('demo'));
  app.events.addEventListener('connection', () => { if (dlg.open) renderConn(); });

  // ------------------------------------------------------------ Téléphone dédié
  $('#setupDedicated').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dedicated]');
    if (!b) return;
    dedicated = b.dataset.dedicated === '1';
    setMany(dashboardSettings(dedicated));
    renderDedicated();
  });
  async function renderDedicated() {
    for (const b of $$('[data-dedicated]')) b.classList.toggle('on', dedicated != null && (b.dataset.dedicated === '1') === dedicated);
    const show = !!dedicated && !!native?.dashboard;
    $('#setupHome').hidden = !show;
    $('#setupHomeBtn').hidden = true;
    if (!show) return;
    let home = false;
    try { home = !!(await native.dashboard.status()).isDefaultHome; } catch { /* ignore */ }
    const el = $('#setupHome');
    el.classList.toggle('on', home);
    el.textContent = home
      ? "✓ RideDash est l'écran d'accueil : il s'ouvre dès que le téléphone démarre."
      : "Pour qu'il s'ouvre au démarrage du téléphone, mettez RideDash en écran d'accueil.";
    $('#setupHomeBtn').hidden = home;
  }
  $('#setupHomeBtn').addEventListener('click', () => native?.dashboard?.openHomeSettings());
  document.addEventListener('visibilitychange', () => {
    if (dlg.open && document.visibilityState === 'visible' && steps[i] === 'dashboard') renderDedicated();
  });

  // ------------------------------------------------------------ Sécurité
  function renderSafety() { $('#setupContact').hidden = !store.settings.safety.fall; }

  // ------------------------------------------------------------ Résumé
  function renderSummary() {
    const rows = summary(store.settings, {
      connected: app.connState === 'connected' ? (app.transportName || 'oui') : null,
      dedicated: native ? (dedicated ?? store.settings.dashboard.startRiding) : null,
      module,
    });
    const dl = $('#setupSummary');
    dl.replaceChildren();
    for (const [k, v] of rows) {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    }
  }

  store.addEventListener('change', (e) => {
    if (!dlg.open) return;
    const w = e.detail.what;
    if (w === 'all') { dlg.close(); return; } // sauvegarde restaurée : déjà réglé
    if (w.startsWith('settings.vehicle')) renderVehicle();
    if (w.startsWith('settings.battery')) renderBattery();
    if (w.startsWith('settings.safety')) renderSafety();
  });

  // ------------------------------------------------------------ Navigation
  function show(n) {
    i = Math.max(0, Math.min(steps.length - 1, n));
    const id = steps[i];
    for (const s of $$('[data-step]', dlg)) s.hidden = s.dataset.step !== id;
    $('#setupBar').style.width = `${Math.round(((i + 1) / steps.length) * 100)}%`;
    $('#setupCount').textContent = `Étape ${i + 1} sur ${steps.length}`;
    $('#setupPrev').hidden = i === 0;
    $('#setupSkip').hidden = id === 'done';
    $('#setupNext').textContent = id === 'welcome' ? 'Commencer' : id === 'done' ? "C'est parti" : 'Suivant';
    if (id === 'vehicle') renderVehicle();
    if (id === 'battery') renderBattery();
    if (id === 'connect') renderConn();
    if (id === 'dashboard') renderDedicated();
    if (id === 'systeme') {
      $('#setupSysInfo').textContent = `Le module RideDash Système est installé${lineage ? ` (LineageOS ${lineage})` : ''}. Réglages conseillés pour un téléphone qui plante ou redémarre tout seul :`;
    }
    if (id === 'safety') renderSafety();
    if (id === 'done') renderSummary();
    $('.setup-body', dlg).scrollTop = 0;
    if (store.settings.setup.step !== i) store.set('setup.step', i);
  }

  function finish() {
    store.set('setup.done', true);
    store.set('setup.step', 0);
    dlg.close();
    location.hash = '#/dashboard';
    if (native && dedicated) app.setRiding?.(true);
    toast({ level: 'ok', title: 'RideDash est prêt', message: app.connState === 'connected' ? 'Bonne route !' : 'Touchez « Se connecter » quand le véhicule est allumé.' });
  }

  function skip() {
    store.set('setup.done', true);
    store.set('setup.step', 0);
    dlg.close();
    toast({ level: 'info', title: 'Assistant passé', message: 'Il se relance dans Plus → Réglages.' });
  }

  $('#setupNext').addEventListener('click', () => (i >= steps.length - 1 ? finish() : show(i + 1)));
  $('#setupPrev').addEventListener('click', () => show(i - 1));
  $('#setupSkip').addEventListener('click', skip);
  $('#setupRestore').addEventListener('click', () => $('#importFile2').click());
  // Échap et bouton retour d'Android : étape précédente plutôt que fermer
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (i > 0) show(i - 1); });
  app.setupBack = () => { if (i > 0) show(i - 1); };

  async function detect() {
    module = false;
    lineage = '';
    if (native?.systeme) {
      try {
        const etat = parseEtat((await native.systeme.get())?.etat);
        module = !!etat;
        lineage = etat?.lineage || '';
      } catch { /* module absent */ }
    }
    steps = stepsFor({ native: !!native, module });
  }

  async function open(at = 0) {
    await detect();
    otherVehicle = false;
    dedicated = native && store.settings.setup.done ? store.settings.dashboard.startRiding : null;
    if (!dlg.open) dlg.showModal();
    show(at);
  }
  app.openSetup = open;
  $('#btnSetup').addEventListener('click', () => open(0));

  const demo = new URLSearchParams(location.search).has('demo');
  if (shouldOpen({ setup: store.settings.setup, demo })) open(store.settings.setup.step || 0);
}
