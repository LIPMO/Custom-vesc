// Écran « Réglages » : liaison automatique des champs [data-setting], calibration GPS.
import { $, $$, setText, confirmDialog, toast } from './dom.js';
import { CHEMISTRIES, packWh } from '../battery.js';
import { tripsDb } from '../store.js';
import { Gps } from '../gps.js';
import { fmt, toSpeed, fromSpeed, toTemp, fromTemp, toConsumption, consumptionUnit } from '../units.js';

export function initSettings(app) {
  const { store } = app;
  const inputs = $$('[data-setting]');

  function toDisplay(input, v) {
    const u = store.settings.units;
    if (input.dataset.unit === 'speed') return v > 0 ? Math.round(toSpeed(v, u)) : 0;
    if (input.dataset.unit === 'temp') return v > 0 ? Math.round(toTemp(v, u)) : 0;
    return v;
  }

  function fromDisplay(input, v) {
    const u = store.settings.units;
    if (input.dataset.unit === 'speed') return v > 0 ? Math.round(fromSpeed(v, u) * 10) / 10 : 0;
    if (input.dataset.unit === 'temp') return v > 0 ? Math.round(fromTemp(v, u) * 10) / 10 : 0;
    return v;
  }

  function load() {
    for (const input of inputs) {
      const v = store.get(input.dataset.setting);
      if (input.type === 'checkbox') input.checked = !!v;
      else input.value = toDisplay(input, v);
    }
    syncWheelPreset();
    renderBattery();
  }

  for (const input of inputs) {
    input.addEventListener('change', () => {
      const path = input.dataset.setting;
      let v;
      if (input.type === 'checkbox') v = input.checked;
      else if (input.type === 'number' || input.dataset.type === 'number') {
        v = parseFloat(input.value);
        if (!Number.isFinite(v)) { load(); return; }
        if (input.min !== '' && v < Number(input.min)) v = Number(input.min);
        if (input.max !== '' && v > Number(input.max)) v = Number(input.max);
        v = fromDisplay(input, v);
      } else v = input.value;
      store.set(path, v);
      if (input.type === 'number') input.value = toDisplay(input, v);
    });
  }

  // Taille de roue prédéfinie
  const preset = $('#wheelPreset');
  function syncWheelPreset() {
    const d = String(store.settings.vehicle.wheelDiameterMm);
    preset.value = [...preset.options].some((o) => o.value === d) ? d : '';
  }
  preset.addEventListener('change', () => {
    if (!preset.value) return;
    store.set('vehicle.wheelDiameterMm', Number(preset.value));
    load();
  });

  function renderBattery() {
    const b = store.settings.battery;
    const chem = CHEMISTRIES[b.chemistry] || CHEMISTRIES.liion;
    const full = chem.curve[chem.curve.length - 1][0] * b.cells;
    setText($('#battNominal'), `${fmt(chem.nominal * b.cells, 1)} V nominal · ${fmt(full, 1)} V chargée · ${fmt(packWh(b), 0)} Wh`);
  }

  function renderLearned() {
    const l = store.learned;
    const u = store.settings.units;
    setText($('#learnedInfo'), l?.whPerKm
      ? `Consommation apprise : ${fmt(toConsumption(l.whPerKm, u), 1)} ${consumptionUnit(u)} (sur ${fmt(l.km, 0)} km). C'est elle qui sert à l'autonomie.`
      : 'Consommation apprise : pas encore de trajet de plus de 1 km.');
    $('#btnLearnedReset').hidden = !l?.whPerKm;
  }
  $('#btnLearnedReset').addEventListener('click', () => store.setLearned({ whPerKm: null, km: 0 }));

  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'learned' || w === 'all' || w.startsWith('settings.units')) renderLearned();
    // Un même réglage peut apparaître sur plusieurs pages : on garde les copies synchronisées
    if (w.startsWith('settings.')) {
      const path = w.slice('settings.'.length);
      for (const input of inputs) {
        if (input.dataset.setting !== path || input === document.activeElement) continue;
        const v = store.get(path);
        if (input.type === 'checkbox') input.checked = !!v;
        else input.value = toDisplay(input, v);
      }
    }
    if (w === 'all' || w === 'settings.units.speed' || w === 'settings.units.temp') load();
    if (w.startsWith('settings.battery')) renderBattery();
    if (w === 'settings.vehicle.wheelDiameterMm') syncWheelPreset();
  });

  // Réinitialisation
  $('#btnResetAll').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Tout réinitialiser ?',
      text: 'Réglages, modes, odomètre, journal des défauts et historique des trajets seront effacés. Exportez une sauvegarde avant si besoin.',
      okLabel: 'Tout effacer', danger: true,
    });
    if (!ok) return;
    await app.disconnect();
    store.resetAll();
    try { await tripsDb.clear(); } catch { /* ignore */ }
    location.reload();
  });

  initCalibration(app);
  load();
  renderLearned();
}

// ------------------------------------------------------------ Calibration GPS de la roue
function initCalibration(app) {
  const { store, telemetry, gps } = app;
  const dlg = $('#calibDialog');
  const NEEDED = 25;
  let ratios = [];
  let suggestion = null;

  function reset() {
    ratios = [];
    suggestion = null;
    $('#cApply').disabled = true;
    $('#cProgress').style.width = '0';
    setText($('#cResult'), 'En attente de mesures…');
  }

  function onPosition(e) {
    const p = e.detail;
    const u = store.settings.units;
    setText($('#cGps'), p.speedKmh == null ? '–' : fmt(toSpeed(p.speedKmh, u), 1));
    setText($('#cAcc'), fmt(p.accuracy, 0));
    const s = telemetry.last;
    if (!s || Date.now() - s.t > 1500) return;
    const vesc = Math.abs(s.speed);
    setText($('#cVesc'), fmt(toSpeed(vesc, u), 1));
    if (p.speedKmh == null || p.speedKmh < 12 || vesc < 8 || p.accuracy > 20) return;
    const r = p.speedKmh / vesc;
    if (r < 0.5 || r > 2) return;
    ratios.push(r);
    $('#cProgress').style.width = `${Math.min(100, (ratios.length / NEEDED) * 100)}%`;
    if (ratios.length >= 5) {
      const sorted = [...ratios].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      suggestion = Math.round(store.settings.vehicle.wheelDiameterMm * median);
      const pct = (median - 1) * 100;
      setText($('#cResult'), ratios.length < NEEDED
        ? `Mesure en cours (${ratios.length}/${NEEDED})… écart actuel ${pct >= 0 ? '+' : ''}${fmt(pct, 1)} %`
        : `Écart ${pct >= 0 ? '+' : ''}${fmt(pct, 1)} % → diamètre conseillé : ${suggestion} mm (actuel ${store.settings.vehicle.wheelDiameterMm} mm)`);
      $('#cApply').disabled = ratios.length < NEEDED;
    }
  }

  function onError(e) {
    setText($('#cResult'), `GPS indisponible : ${e.detail?.message || 'autorisation refusée'}`);
  }

  $('#btnCalib').addEventListener('click', () => {
    if (!Gps.isSupported()) return toast({ level: 'warn', title: 'GPS indisponible sur cet appareil' });
    if (!app.connected) toast({ level: 'info', title: 'Connectez le contrôleur', message: 'La calibration compare GPS et vitesse VESC.' });
    reset();
    gps.addEventListener('position', onPosition);
    gps.addEventListener('error', onError);
    gps.acquire('calib');
    dlg.showModal();
  });

  dlg.addEventListener('close', () => {
    gps.removeEventListener('position', onPosition);
    gps.removeEventListener('error', onError);
    gps.release('calib');
  });

  $('#cApply').addEventListener('click', () => {
    if (!suggestion) return;
    store.set('vehicle.wheelDiameterMm', suggestion);
    toast({ level: 'ok', title: 'Diamètre de roue mis à jour', message: `${suggestion} mm` });
    dlg.close();
  });
}
