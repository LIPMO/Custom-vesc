// Écran « Cross » du mode conduite : grands chiffres lisibles en roulant, barre de puissance
// segmentée, réglage de puissance et changement de mode à portée de pouce. Style « Minimal » : la vitesse seule.
import { $, setText, icon, esc } from './dom.js';
import {
  fmt, fmtDuration, toSpeed, toDist, toTemp, toConsumption, speedUnit, distUnit, tempUnit, consumptionUnit,
} from '../units.js';
import { faultInfo } from '../vesc/faults.js';
import { rideMinutesLeft, savings } from '../stats.js';

/** Cases disponibles en bas de l'écran Cross (choix et ordre dans Réglages → Affichage). */
export const TILES = {
  tempFet: { label: 'Contrôleur', unit: (u) => tempUnit(u) },
  tempMotor: { label: 'Moteur', unit: (u) => tempUnit(u) },
  range: { label: 'Autonomie', unit: (u) => distUnit(u) },
  trip: { label: 'Trajet', unit: (u) => distUnit(u) },
  volt: { label: 'Tension', unit: () => 'V' },
  lean: { label: 'Inclinaison', unit: () => '' },
  gforce: { label: 'Force G', unit: () => 'g' },
  current: { label: 'Courant', unit: () => 'A' },
  duty: { label: 'Cycle', unit: () => '%' },
  cons: { label: 'Conso', unit: (u) => consumptionUnit(u) },
  avg: { label: 'Moyenne', unit: (u) => speedUnit(u) },
  max: { label: 'Max', unit: (u) => speedUnit(u) },
  time: { label: 'Durée', unit: () => '' },
  energy: { label: 'Énergie', unit: () => 'Wh' },
  climb: { label: 'Dénivelé +', unit: () => 'm' },
  odo: { label: 'Odomètre', unit: (u) => distUnit(u) },
  clock: { label: 'Heure', unit: () => '' },
  rideTime: { label: 'Roulage restant', unit: () => '' },
  tripCost: { label: 'Coût du trajet', unit: (u, st) => st?.costs?.currency || '€' },
  motorHours: { label: 'Heures moteur', unit: () => 'h' },
  battRes: { label: 'Résistance batt.', unit: () => 'mΩ' },
};
export const MAX_TILES = 6;

const SEGMENTS = 30;
const SWIPE_PX = 60;

export function initCross(app) {
  const { store, telemetry } = app;
  const seg = $('#xSeg');
  seg.innerHTML = '<i></i>'.repeat(SEGMENTS);
  const cells = [...seg.children];
  cells.forEach((c, i) => c.classList.add(i < SEGMENTS * 0.6 ? 'g' : i < SEGMENTS * 0.85 ? 'y' : 'r'));
  const battCells = [...$('#xBattIcon').children];
  let maxPower = 1500;
  let lastFault = 0;
  let tiles = []; // { key, el, value }

  function tileKeys() {
    const list = (store.settings.display.tiles || []).filter((k) => TILES[k]).slice(0, MAX_TILES);
    return list.length ? list : ['tempFet', 'tempMotor', 'range'];
  }

  function buildTiles() {
    const u = store.settings.units;
    const box = $('#xStats');
    const keys = tileKeys();
    box.style.setProperty('--n', keys.length);
    box.innerHTML = keys.map((k) => `<div data-tile="${k}"><small>${esc(TILES[k].label.toUpperCase())}</small><b><span>–</span><i>${esc(TILES[k].unit(u, store.settings))}</i></b></div>`).join('');
    tiles = [...box.children].map((el) => ({ key: el.dataset.tile, el, value: el.querySelector('span') }));
    renderSlots();
  }

  /** Réglages → Affichage : une liste déroulante par case. */
  function renderSlots() {
    const box = $('#tileSlots');
    if (!box) return;
    const keys = store.settings.display.tiles || [];
    const opts = (sel) => `<option value="">— vide —</option>${Object.entries(TILES).map(([k, t]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}`;
    box.innerHTML = Array.from({ length: MAX_TILES }, (_, i) => `<label class="field tile-slot"><span>Case ${i + 1}${i < 3 ? '' : ' <small>(paysage)</small>'}</span><select data-slot="${i}">${opts(keys[i] || '')}</select></label>`).join('');
  }

  $('#tileSlots')?.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-slot]');
    if (!sel) return;
    const keys = Array.from({ length: MAX_TILES }, (_, i) => (store.settings.display.tiles || [])[i] || '');
    keys[Number(sel.dataset.slot)] = sel.value;
    store.set('display.tiles', keys.filter(Boolean));
  });
  $('#btnTilesReset')?.addEventListener('click', () => store.set('display.tiles', ['tempFet', 'tempMotor', 'range', 'trip', 'lean', 'gforce']));

  function tileValue(key, s) {
    const u = store.settings.units;
    const a = store.settings.alerts;
    const m = app.motion;
    switch (key) {
      case 'tempFet': return { text: Number.isFinite(s.tempFetMax) ? fmt(toTemp(s.tempFetMax, u), 0) : '–', ratio: a.fetTemp > 0 ? s.tempFetMax / a.fetTemp : 0 };
      case 'tempMotor': return { text: Number.isFinite(s.tempMotorMax) ? fmt(toTemp(s.tempMotorMax, u), 0) : '–', ratio: a.motorTemp > 0 ? s.tempMotorMax / a.motorTemp : 0 };
      case 'range': return { text: s.rangeKm == null ? '–' : fmt(toDist(s.rangeKm, u), 0) };
      case 'trip': return { text: fmt(toDist(s.trip.km, u), 1) };
      case 'volt': return { text: fmt(s.voltage, 1) };
      case 'lean': {
        if (!m?.hasGyro) return { text: '–' };
        const l = Math.round(m.lean);
        return { text: l === 0 ? '0°' : l < 0 ? `◀ ${-l}°` : `${l}° ▶` };
      }
      case 'gforce': return { text: m ? fmt(m.accelG >= 0 ? m.totalG : -m.totalG, 2) : '–' };
      case 'current': return { text: fmt(s.currentMotorTotal, 0) };
      case 'duty': return { text: fmt(Math.abs(s.duty) * 100, 0) };
      case 'cons': return { text: s.trip.whPerKm == null ? '–' : fmt(toConsumption(s.trip.whPerKm, u), 0) };
      case 'avg': return { text: s.trip.avgSpeed == null ? '–' : fmt(toSpeed(s.trip.avgSpeed, u), 0) };
      case 'max': return { text: fmt(toSpeed(s.trip.maxSpeed, u), 0) };
      case 'time': return { text: fmtDuration(s.trip.movingS) };
      case 'energy': return { text: fmt(s.trip.whNet, 0) };
      case 'climb': return { text: fmt(s.trip.climbM || 0, 0) };
      case 'odo': return { text: fmt(toDist(store.odometerKm, u), 0) };
      case 'clock': return { text: clockText() };
      case 'rideTime': {
        const min = rideMinutesLeft(s.rangeKm, s.trip.avgSpeed || 18);
        return { text: min == null ? '–' : min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}` : `${Math.round(min)} min` };
      }
      case 'tripCost': return { text: fmt(savings(s.trip.km, s.trip.whNet, store.settings.costs).cost, 2) };
      case 'motorHours': return { text: fmt(((store.data.motorS || 0) + (s.trip.movingS || 0)) / 3600, 1) };
      case 'battRes': return { text: app.resistance?.value == null ? '–' : fmt(app.resistance.value, 0) };
      default: return { text: '–' };
    }
  }

  function renderTiles(s) {
    for (const t of tiles) {
      if (!s) {
        setText(t.value, t.key === 'clock' ? clockText() : t.key === 'odo' ? fmt(toDist(store.odometerKm, store.settings.units), 0) : '–');
        t.el.classList.remove('hot', 'critical');
        continue;
      }
      const v = tileValue(t.key, s);
      setText(t.value, v.text);
      if (v.ratio != null) {
        t.el.classList.toggle('critical', v.ratio >= 1);
        t.el.classList.toggle('hot', v.ratio >= 0.85 && v.ratio < 1);
      }
    }
  }

  function applyStyle() {
    const d = store.settings.display;
    document.body.dataset.rideStyle = d.style || 'cross';
    document.body.classList.toggle('mirror', !!d.mirror);
  }

  function renderMode() {
    const m = store.activeMode;
    setText($('#xMode'), store.locked ? 'Verrouillé' : m.name);
    const lock = $('#xLock');
    lock.innerHTML = icon(store.locked ? 'lock' : 'unlock');
    lock.classList.toggle('locked', store.locked);
    lock.setAttribute('aria-label', store.locked ? 'Déverrouiller' : 'Verrouiller');
    $('#xPrev').disabled = store.locked;
    $('#xNext').disabled = store.locked;
    renderRide();
    renderStatus();
  }

  function renderRide() {
    const r = store.settings.ride;
    setText($('#xLevel'), r.unlimited ? '∞' : `${r.power} %`);
    setText($('#xRegen'), `${r.regen} %`);
    $('#xDown').disabled = r.unlimited || store.locked || r.power <= 10;
    $('#xUp').disabled = r.unlimited || store.locked || r.power >= 100;
    $('#xUnl').classList.toggle('on', r.unlimited);
    $('#xUnl').disabled = store.locked;
  }

  function renderStatus() {
    const el = $('#xStatus');
    let text = '';
    let danger = false;
    if (lastFault) { text = `Défaut : ${faultInfo(lastFault).label}`; danger = true; }
    else if (app.connState === 'disconnected') text = 'Non connecté · toucher pour connecter';
    else if (app.connState === 'connecting') text = 'Connexion…';
    else if (app.connState === 'reconnecting') text = 'Reconnexion…';
    el.hidden = !text;
    el.classList.toggle('danger', danger);
    setText(el, text);
  }

  function renderPower(p) {
    if (Math.abs(p) > maxPower) maxPower = Math.abs(p);
    const n = Math.round(Math.min(1, Math.abs(p) / maxPower) * SEGMENTS);
    for (let i = 0; i < SEGMENTS; i++) cells[i].classList.toggle('on', i < n);
    seg.classList.toggle('regen', p < -20);
    setText($('#xKw'), fmt(p / 1000, 1));
  }

  function renderBattery(pct) {
    setText($('#xBatt'), pct == null ? '–' : fmt(pct, 0));
    const lit = pct == null ? 0 : Math.ceil(pct / 20);
    battCells.forEach((c, i) => c.classList.toggle('on', i < lit));
    const icon = $('#xBattIcon');
    icon.classList.toggle('low', pct != null && pct <= 40 && pct > 20);
    icon.classList.toggle('critical', pct != null && pct <= 20);
  }

  function clear() {
    setText($('#xSpeed'), '0');
    renderPower(0);
    renderBattery(null);
    renderTiles(null);
    lastFault = 0;
    renderStatus();
  }

  function onSample(s) {
    const u = store.settings.units;
    setText($('#xSpeed'), fmt(Math.abs(toSpeed(s.speed, u)), 0));
    renderPower(s.power);
    renderBattery(app.batteryPct ? app.batteryPct(s) : s.batteryPct);
    renderTiles(s);
    if (s.fault !== lastFault) { lastFault = s.fault; renderStatus(); }
  }

  function clockText() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function tickClock() {
    setText($('#xClock'), clockText());
    if (!app.connected) for (const t of tiles) if (t.key === 'clock') setText(t.value, clockText());
  }

  /** Mode suivant (+1) ou précédent (-1), en boucle. */
  function cycleMode(dir) {
    if (store.locked || app.pendingModeId) return;
    const list = store.modes;
    const i = list.findIndex((m) => m.id === store.activeModeId);
    const next = list[(i + dir + list.length) % list.length];
    app.applyMode(next.id);
  }

  app.cycleMode = cycleMode;
  $('#xPrev').addEventListener('click', () => cycleMode(-1));
  $('#xNext').addEventListener('click', () => cycleMode(1));
  $('#xDown').addEventListener('click', () => app.setRide({ power: store.settings.ride.power - 10 }));
  $('#xUp').addEventListener('click', () => app.setRide({ power: store.settings.ride.power + 10 }));
  $('#xUnl').addEventListener('click', () => app.setRide({ unlimited: !store.settings.ride.unlimited }));
  $('#xLock').addEventListener('click', () => app.toggleLock());
  $('#xExit').addEventListener('click', () => app.setRiding(false));
  $('#xStatus').addEventListener('click', () => {
    if (app.connState === 'disconnected') app.openConnect();
  });

  // Glisser sur la vitesse : changer de mode (le miroir HUD inverse le sens)
  let x0 = null;
  const box = $('#xSpeedBox');
  box.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
  box.addEventListener('pointerup', (e) => {
    if (x0 == null) return;
    let dx = e.clientX - x0;
    x0 = null;
    if (store.settings.display.mirror) dx = -dx;
    if (Math.abs(dx) >= SWIPE_PX) cycleMode(dx < 0 ? 1 : -1);
  });
  box.addEventListener('pointercancel', () => { x0 = null; });

  telemetry.addEventListener('sample', (e) => onSample(e.detail));
  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || w.startsWith('settings.display')) applyStyle();
    if (w === 'all' || w === 'settings.display.tiles' || w.startsWith('settings.units')) { buildTiles(); renderTiles(telemetry.last && app.connected ? telemetry.last : null); }
    if (w === 'all' || w === 'activeMode' || w === 'modes' || w === 'locked' || w.startsWith('settings.ride')) renderMode();
  });
  app.events.addEventListener('connection', (e) => {
    if (e.detail.state === 'disconnected') clear();
    renderStatus();
  });

  applyStyle();
  buildTiles();
  renderMode();
  clear();
  tickClock();
  setInterval(tickClock, 10000);
}
