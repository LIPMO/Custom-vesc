// Écran « Cross » du mode conduite : grands chiffres lisibles en roulant, barre de puissance
// segmentée, réglage de puissance et changement de mode à portée de pouce. Style « Minimal » : la vitesse seule.
import { $, setText, icon } from './dom.js';
import { fmt, toSpeed, toDist, toTemp } from '../units.js';
import { faultInfo } from '../vesc/faults.js';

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

  function tempTile(tile, label, temp, limit) {
    setText(label, Number.isFinite(temp) ? fmt(toTemp(temp, store.settings.units), 0) : '–');
    const ratio = limit > 0 ? temp / limit : 0;
    tile.classList.toggle('critical', ratio >= 1);
    tile.classList.toggle('hot', ratio >= 0.85 && ratio < 1);
  }

  function clear() {
    setText($('#xSpeed'), '0');
    renderPower(0);
    renderBattery(null);
    for (const id of ['#xTempFet', '#xTempMotor', '#xRange', '#xVolt']) setText($(id), '–');
    $('#xTileFet').classList.remove('hot', 'critical');
    $('#xTileMotor').classList.remove('hot', 'critical');
    lastFault = 0;
    renderStatus();
  }

  function onSample(s) {
    const u = store.settings.units;
    const a = store.settings.alerts;
    setText($('#xSpeed'), fmt(Math.abs(toSpeed(s.speed, u)), 0));
    renderPower(s.power);
    renderBattery(s.batteryPct);
    tempTile($('#xTileFet'), $('#xTempFet'), s.tempFetMax, a.fetTemp);
    tempTile($('#xTileMotor'), $('#xTempMotor'), s.tempMotorMax, a.motorTemp);
    setText($('#xRange'), s.rangeKm == null ? '–' : fmt(toDist(s.rangeKm, u), 0));
    setText($('#xTrip'), fmt(toDist(s.trip.km, u), 1));
    setText($('#xVolt'), fmt(s.voltage, 1));
    if (s.fault !== lastFault) { lastFault = s.fault; renderStatus(); }
  }

  function tickClock() {
    const d = new Date();
    setText($('#xClock'), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  }

  /** Mode suivant (+1) ou précédent (-1), en boucle. */
  function cycleMode(dir) {
    if (store.locked || app.pendingModeId) return;
    const list = store.modes;
    const i = list.findIndex((m) => m.id === store.activeModeId);
    const next = list[(i + dir + list.length) % list.length];
    app.applyMode(next.id);
  }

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
    if (w === 'all' || w === 'activeMode' || w === 'modes' || w === 'locked' || w.startsWith('settings.ride')) renderMode();
  });
  app.events.addEventListener('connection', (e) => {
    if (e.detail.state === 'disconnected') clear();
    renderStatus();
  });

  applyStyle();
  renderMode();
  clear();
  tickClock();
  setInterval(tickClock, 10000);
}
