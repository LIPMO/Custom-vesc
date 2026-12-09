// Écran « Tableau de bord » : compteur, modes, batterie, tuiles, trajet.
import { $, setText, esc } from './dom.js';
import { Gauge } from './gauge.js';
import { fmt, fmtDuration, toSpeed, toDist, toTemp, toConsumption, speedUnit } from '../units.js';
import { rideLabel } from '../modes.js';

const roundUp = (v, step) => Math.ceil(v / step) * step;

export function initDashboard(app) {
  const { store, telemetry } = app;
  const gauge = new Gauge($('#gauge'));
  const els = {
    speed: $('#dSpeed'), power: $('#dPower'), badge: $('#dModeBadge'), chips: $('#modeChips'),
    batt: $('#dBatt'), battBar: $('#dBattBar'), volt: $('#dVolt'), range: $('#dRange'),
    curMotor: $('#dCurMotor'), curIn: $('#dCurIn'), duty: $('#dDuty'),
    tempFet: $('#dTempFet'), tempMotor: $('#dTempMotor'), tempFetBar: $('#dTempFetBar'), tempMotorBar: $('#dTempMotorBar'),
    tileFet: $('#tileFet'), tileMotor: $('#tileMotor'), cons: $('#dCons'),
    tripDist: $('#dTripDist'), tripTime: $('#dTripTime'), tripAvg: $('#dTripAvg'), tripMax: $('#dTripMax'),
    tripWh: $('#dTripWh'), odo: $('#dOdo'),
  };

  let maxPowerSeen = 1000;
  let dynamicMax = 0;

  function gaugeMax() {
    const u = store.settings.units;
    const fixed = store.settings.display.gaugeMax;
    if (fixed > 0) return toSpeed(fixed, u);
    const limited = store.modes.map((m) => m.speedMax).filter((v) => v > 0);
    const base = Math.max(40, ...limited.map((v) => v * 1.15));
    return Math.max(roundUp(toSpeed(base, u), 10), dynamicMax);
  }

  function refreshGauge() {
    gauge.setScale(gaugeMax());
    const m = store.activeMode;
    const free = store.locked || !m.speedMax || store.settings.ride.unlimited;
    gauge.setLimit(free ? null : toSpeed(m.speedMax, store.settings.units));
  }

  function renderChips() {
    const u = store.settings.units;
    els.chips.innerHTML = store.modes.map((m) => {
      const active = m.id === store.activeModeId;
      const pending = m.id === app.pendingModeId;
      const sub = m.speedMax ? `${fmt(toSpeed(m.speedMax, u), 0)} ${speedUnit(u)}` : 'Sans limite';
      return `<button class="mode-chip${active ? ' active' : ''}${pending ? ' pending' : ''}" role="radio" aria-checked="${active}"
        data-id="${esc(m.id)}" style="--c:${esc(m.color)}" ${store.locked ? 'disabled' : ''}>
        <b>${esc(m.name)}</b><small>${sub}</small></button>`;
    }).join('');
  }

  function renderMode() {
    const m = store.activeMode;
    document.body.style.setProperty('--mode', store.locked ? 'var(--danger)' : m.color);
    const extra = rideLabel(store.settings.ride);
    setText(els.badge, store.locked ? 'Verrouillé' : extra ? `${m.name} · ${extra}` : m.name);
    els.badge.classList.toggle('locked', store.locked);
    renderChips();
    refreshGauge();
  }

  els.chips.addEventListener('click', (e) => {
    const chip = e.target.closest('.mode-chip');
    if (chip && !chip.disabled) app.applyMode(chip.dataset.id);
  });

  function clear() {
    setText(els.speed, '0');
    setText(els.power, '0');
    gauge.setSpeed(0);
    gauge.setPower(0, 1);
    for (const k of ['batt', 'volt', 'range', 'curMotor', 'curIn', 'duty', 'tempFet', 'tempMotor']) setText(els[k], '–');
    els.battBar.style.width = '0';
    els.tempFetBar.style.width = '0';
    els.tempMotorBar.style.width = '0';
    els.tileFet.classList.remove('hot', 'critical');
    els.tileMotor.classList.remove('hot', 'critical');
  }

  function tempTile(tile, bar, label, temp, limit) {
    const u = store.settings.units;
    setText(label, fmt(toTemp(temp, u), 0));
    const ratio = limit > 0 ? temp / limit : temp / 100;
    bar.style.width = `${Math.max(0, Math.min(100, ratio * 100))}%`;
    bar.style.background = ratio >= 1 ? 'var(--danger)' : ratio >= 0.85 ? 'var(--warn)' : 'var(--ok)';
    tile.classList.toggle('critical', ratio >= 1);
    tile.classList.toggle('hot', ratio >= 0.85 && ratio < 1);
  }

  function renderTrip(stats) {
    const u = store.settings.units;
    setText(els.tripDist, fmt(toDist(stats.km, u), stats.km < 100 ? 1 : 0));
    setText(els.tripTime, fmtDuration(stats.durationS));
    setText(els.tripAvg, stats.avgSpeed == null ? '–' : fmt(toSpeed(stats.avgSpeed, u), 1));
    setText(els.tripMax, fmt(toSpeed(stats.maxSpeed, u), 0));
    setText(els.tripWh, fmt(stats.whNet, 0));
    setText(els.cons, stats.whPerKm == null ? '–' : fmt(toConsumption(stats.whPerKm, u), 1));
    setText(els.odo, fmt(toDist(store.odometerKm, u), store.odometerKm < 1000 ? 1 : 0));
  }

  function onSample(s) {
    const u = store.settings.units;
    const st = store.settings;
    const speed = Math.abs(toSpeed(s.speed, u));
    setText(els.speed, fmt(speed, 0));
    if (speed > gauge.max) {
      dynamicMax = roundUp(speed * 1.1, 10);
      refreshGauge();
    }
    gauge.setSpeed(speed);

    if (Math.abs(s.power) > maxPowerSeen) maxPowerSeen = Math.abs(s.power);
    gauge.setPower(s.power, maxPowerSeen);
    setText(els.power, fmt(s.power, 0));

    const pct = app.batteryPct ? app.batteryPct(s) : s.batteryPct;
    if (pct != null) {
      setText(els.batt, fmt(pct, 0));
      els.battBar.style.width = `${Math.max(2, pct)}%`;
      els.battBar.style.background = pct > 40 ? 'var(--ok)' : pct > 20 ? 'var(--warn)' : 'var(--danger)';
    }
    setText(els.volt, fmt(s.voltage, 1));
    setText(els.range, s.rangeKm == null ? '–' : fmt(toDist(s.rangeKm, u), 0));

    setText(els.curMotor, fmt(s.currentMotorTotal, 1));
    setText(els.curIn, fmt(s.currentInTotal, 1));
    setText(els.duty, fmt(Math.abs(s.duty) * 100, 0));
    tempTile(els.tileFet, els.tempFetBar, els.tempFet, s.tempFetMax, st.alerts.fetTemp);
    tempTile(els.tileMotor, els.tempMotorBar, els.tempMotor, s.tempMotorMax, st.alerts.motorTemp);
    renderTrip(s.trip);
  }

  telemetry.addEventListener('sample', (e) => onSample(e.detail));
  telemetry.addEventListener('trip', () => renderTrip(telemetry.trip.stats));
  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'activeMode' || w === 'modes' || w === 'locked' || w === 'all' || w.startsWith('settings.units') || w.startsWith('settings.display') || w.startsWith('settings.ride')) {
      if (w.startsWith('settings.units')) dynamicMax = 0;
      renderMode();
      renderTrip(telemetry.trip.stats);
    }
  });
  app.events.addEventListener('pending', renderChips);
  app.events.addEventListener('connection', (e) => {
    if (e.detail.state === 'disconnected') clear();
  });

  // Actions
  $('#btnRiding').addEventListener('click', () => app.setRiding(true));
  $('#btnRidingExit').addEventListener('click', () => app.setRiding(false));
  $('#btnLockDash').addEventListener('click', () => app.toggleLock());
  $('#btnNewTrip').addEventListener('click', () => app.newTrip());

  renderMode();
  renderTrip(telemetry.trip.stats);
  clear();
}
