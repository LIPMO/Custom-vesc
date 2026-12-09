// Écran « Trajets » : trajet en cours, totaux, historique, détail, exports CSV / GPX.
import { $, esc, icon, confirmDialog, download, readJsonFile, stamp, toast } from './dom.js';
import { LineChart } from './chart.js';
import { tripsDb } from '../store.js';
import { tripStats, tripGpx, SAMPLE_FIELDS } from '../trip.js';
import { savings, ecoScore, ecoLabel } from '../stats.js';
import {
  fmt, fmtDuration, fmtDate, toSpeed, toDist, toTemp, toConsumption,
  speedUnit, distUnit, tempUnit, consumptionUnit,
} from '../units.js';

function statHtml(label, value, unit = '') {
  return `<div class="stat"><span>${esc(label)}</span><b>${value}${unit ? ` <small>${esc(unit)}</small>` : ''}</b></div>`;
}

function statsHtml(st, d, u, { full = false } = {}) {
  let html = statHtml('Distance', fmt(toDist(st.km, u), 2), distUnit(u))
    + statHtml('Durée', fmtDuration(st.durationS))
    + statHtml('En mouvement', fmtDuration(st.movingS))
    + statHtml('Vitesse moy.', st.avgSpeed == null ? '–' : fmt(toSpeed(st.avgSpeed, u), 1), speedUnit(u))
    + statHtml('Vitesse max', fmt(toSpeed(st.maxSpeed, u), 1), speedUnit(u))
    + statHtml('Énergie nette', fmt(st.whNet, 1), 'Wh')
    + statHtml('Consommation', st.whPerKm == null ? '–' : fmt(toConsumption(st.whPerKm, u), 1), consumptionUnit(u))
    + statHtml('Récupérée', fmt(st.whRegen, 1), st.regenPct == null ? 'Wh' : `Wh (${fmt(st.regenPct, 0)} %)`);
  if (st.climbM > 0 || st.descentM > 0) html += statHtml('Dénivelé', `+${fmt(st.climbM, 0)} / −${fmt(st.descentM, 0)}`, 'm');
  if (d.maxLeanL || d.maxLeanR) html += statHtml('Inclinaison max', `◀ ${fmt(d.maxLeanL || 0, 0)}° · ${fmt(d.maxLeanR || 0, 0)}° ▶`);
  if (d.maxAccelG || d.maxBrakeG) html += statHtml('Force G max', `+${fmt(d.maxAccelG || 0, 2)} / −${fmt(d.maxBrakeG || 0, 2)}`, 'g');
  if (full) {
    html += statHtml('Puissance max', fmt(d.maxPower, 0), 'W')
      + statHtml('Courant max', fmt(d.maxCurrent, 1), 'A')
      + statHtml('Temp. contrôleur max', fmt(toTemp(d.maxTempFet, u), 0), tempUnit(u))
      + statHtml('Temp. moteur max', fmt(toTemp(d.maxTempMotor, u), 0), tempUnit(u))
      + statHtml('Batterie', d.startBattery == null ? '–' : `${fmt(d.startBattery, 0)} → ${fmt(d.endBattery, 0)}`, '%')
      + statHtml('Tension min', d.minVoltage == null ? '–' : fmt(d.minVoltage, 1), 'V');
  } else {
    html += statHtml('Batterie', d.startBattery == null ? '–' : `${fmt(d.startBattery, 0)} → ${fmt(d.endBattery, 0)}`, '%');
  }
  return html;
}

export function initTrips(app) {
  const { store, telemetry } = app;
  const dlg = $('#tripDialog');
  let trips = [];
  let current = null;

  function renderCurrent() {
    const u = store.settings.units;
    const d = telemetry.trip.data;
    $('#tCurStart').textContent = `depuis ${fmtDate(d.start)}`;
    $('#tCurStats').innerHTML = statsHtml(telemetry.trip.stats, d, u);
  }

  function renderTotals() {
    const u = store.settings.units;
    const totalKm = trips.reduce((a, t) => a + t.distanceM / 1000, 0);
    const totalWh = trips.reduce((a, t) => a + t.whUsed - t.whRegen, 0);
    const best = trips.reduce((a, t) => Math.max(a, t.maxSpeed), 0);
    $('#tTotals').innerHTML = statHtml('Odomètre', fmt(toDist(store.odometerKm, u), 1), distUnit(u))
      + statHtml('Trajets', fmt(trips.length))
      + statHtml('Distance enreg.', fmt(toDist(totalKm, u), 1), distUnit(u))
      + statHtml('Énergie totale', fmt(totalWh / 1000, 2), 'kWh')
      + statHtml('Conso. moyenne', totalKm > 1 ? fmt(toConsumption(totalWh / totalKm, u), 1) : '–', consumptionUnit(u))
      + statHtml('Record vitesse', fmt(toSpeed(best, u), 1), speedUnit(u))
      + statHtml('Conso. apprise', store.learned?.whPerKm ? fmt(toConsumption(store.learned.whPerKm, u), 1) : '–', consumptionUnit(u))
      + statHtml('Économisé', fmt(savings(totalKm, totalWh, store.settings.costs).saved, 0), store.settings.costs.currency)
      + statHtml('Heures moteur', fmt(((store.data.motorS || 0) + (telemetry.trip?.data?.movingS || 0)) / 3600, 1), 'h');
  }

  function renderList() {
    const u = store.settings.units;
    const box = $('#tripList');
    if (!trips.length) {
      box.innerHTML = '<div class="empty">Aucun trajet enregistré.<br>Les trajets sont mesurés automatiquement pendant la connexion.</div>';
      return;
    }
    box.innerHTML = trips.map((t) => {
      const st = tripStats(t);
      return `<button class="list-item" data-id="${esc(t.id)}">
        <span class="li-icon">${icon(t.gps?.length ? 'pin' : 'route')}</span>
        <span class="li-main"><b>${esc(store.data.trips?.[t.id]?.name || fmtDate(t.start))}</b>
          <small>${store.data.trips?.[t.id]?.name ? `${esc(fmtDate(t.start))} · ` : ''}${fmtDuration(st.durationS)} · max ${fmt(toSpeed(st.maxSpeed, u), 0)} ${speedUnit(u)}${st.whPerKm != null ? ` · ${fmt(toConsumption(st.whPerKm, u), 1)} ${consumptionUnit(u)}` : ''}</small></span>
        <span class="li-side"><b>${fmt(toDist(st.km, u), 1)} ${distUnit(u)}</b><small>${fmt(st.whNet, 0)} Wh</small></span>
      </button>`;
    }).join('');
  }

  async function reload() {
    try {
      trips = await tripsDb.all();
    } catch (err) {
      console.warn(err);
      trips = [];
    }
    renderList();
    renderTotals();
  }

  $('#tripList').addEventListener('click', (e) => {
    const item = e.target.closest('[data-id]');
    if (item) openTrip(trips.find((t) => t.id === item.dataset.id));
  });

  // ------------------------------------------------------------ Détail
  function openTrip(t) {
    if (!t) return;
    current = t;
    const u = store.settings.units;
    const meta = store.data.trips?.[t.id] || {};
    $('#tripTitle').textContent = meta.name || fmtDate(t.start);
    $('#tripName').value = meta.name || '';
    $('#tripNote').value = meta.note || '';
    const st0 = tripStats(t);
    const c = store.settings.costs;
    const eco = ecoScore(t, store.learned?.whPerKm || store.settings.battery.defaultConsumption);
    $('#tripStats').innerHTML = statsHtml(st0, t, u, { full: true })
      + statHtml('Coût', fmt(savings(st0.km, st0.whNet, c).cost, 2), c.currency)
      + statHtml('Score éco', eco == null ? '–' : `${eco}/100`, eco == null ? '' : ecoLabel(eco));

    const box = $('#tripCharts');
    box.innerHTML = '';
    const n = t.samples.length;
    const ts = Float64Array.from(t.samples, (s) => s[0]);
    const charts = [
      { label: 'Vitesse', unit: speedUnit(u), color: '#3ee0c5', idx: 1, conv: (v) => toSpeed(Math.abs(v), u), opts: { fixedMin: 0, minSpan: 5 } },
      { label: 'Puissance', unit: 'W', color: '#4da3ff', idx: 2, conv: (v) => v, opts: { zero: true, minSpan: 200 } },
      { label: 'Batterie', unit: '%', color: '#3ee08a', idx: 7, conv: (v) => v, opts: { minSpan: 5 } },
      { label: 'Températures (contrôleur)', unit: tempUnit(u), color: '#ff7a45', idx: 5, conv: (v) => toTemp(v, u), opts: { minSpan: 5 } },
    ];
    if (n < 2) {
      box.innerHTML = '<p class="muted">Pas assez de mesures pour tracer les courbes.</p>';
    }
    dlg.showModal();
    if (n >= 2) {
      for (const c of charts) {
        const card = document.createElement('div');
        card.className = 'chart-card';
        card.style.setProperty('--c', c.color);
        card.innerHTML = `<div class="chart-head"><span>${esc(c.label)}</span><b></b></div><canvas></canvas><div class="chart-foot"><span></span><span></span></div>`;
        box.appendChild(card);
        const vs = Float64Array.from(t.samples, (s) => c.conv(s[c.idx]));
        const r = new LineChart(card.querySelector('canvas'), { color: c.color, ...c.opts }).draw(ts, vs, n, ts[0], ts[n - 1]);
        if (r) {
          card.querySelector('.chart-foot span:first-child').textContent = `min ${fmt(r.min, 0)} ${c.unit}`;
          card.querySelector('.chart-foot span:last-child').textContent = `max ${fmt(r.max, 0)} ${c.unit}`;
        }
      }
    }

    const alts = (t.gps || []).filter((p) => p[5] != null);
    if (alts.length > 5) {
      const card = document.createElement('div');
      card.className = 'chart-card';
      card.style.setProperty('--c', '#a78bfa');
      card.innerHTML = '<div class="chart-head"><span>Altitude</span><b></b></div><canvas></canvas><div class="chart-foot"><span></span><span></span></div>';
      box.appendChild(card);
      const at = Float64Array.from(alts, (p) => (p[3] - t.start) / 1000);
      const av = Float64Array.from(alts, (p) => p[5]);
      const r = new LineChart(card.querySelector('canvas'), { color: '#a78bfa', minSpan: 20 }).draw(at, av, alts.length, at[0], at[alts.length - 1]);
      if (r) {
        card.querySelector('.chart-foot span:first-child').textContent = `min ${fmt(r.min, 0)} m`;
        card.querySelector('.chart-foot span:last-child').textContent = `max ${fmt(r.max, 0)} m`;
      }
    }

    const hasGps = t.gps?.length > 1;
    $('#tripMapWrap').hidden = !hasGps;
    $('#tripGpx').hidden = !hasGps;
    if (hasGps) drawTrack($('#tripMap'), t.gps);
  }

  function drawTrack(canvas, pts) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const lat0 = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const k = Math.cos((lat0 * Math.PI) / 180);
    const xs = pts.map((p) => p[1] * k);
    const ys = pts.map((p) => -p[0]);
    const minX = Math.min(...xs); const maxX = Math.max(...xs);
    const minY = Math.min(...ys); const maxY = Math.max(...ys);
    const pad = 18 * dpr;
    const scale = Math.min((w - 2 * pad) / Math.max(maxX - minX, 1e-9), (h - 2 * pad) / Math.max(maxY - minY, 1e-9));
    const ox = (w - (maxX - minX) * scale) / 2;
    const oy = (h - (maxY - minY) * scale) / 2;
    const X = (i) => ox + (xs[i] - minX) * scale;
    const Y = (i) => oy + (ys[i] - minY) * scale;
    const vmax = Math.max(10, ...pts.map((p) => p[2]));
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 4 * dpr;
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      const f = Math.min(1, pts[i][2] / vmax);
      ctx.strokeStyle = `hsl(${160 - f * 160}, 85%, 55%)`;
      ctx.beginPath();
      ctx.moveTo(X(i - 1), Y(i - 1));
      ctx.lineTo(X(i), Y(i));
      ctx.stroke();
    }
    const dot = (i, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(X(i), Y(i), 7 * dpr, 0, Math.PI * 2);
      ctx.fill();
    };
    dot(0, '#3ee08a');
    dot(pts.length - 1, '#ff5c6c');
  }

  // Nom et note du trajet
  function saveMeta() {
    if (!current) return;
    const all = { ...(store.data.trips || {}) };
    const name = $('#tripName').value.trim().slice(0, 60);
    const note = $('#tripNote').value.trim().slice(0, 500);
    if (name || note) all[current.id] = { name, note }; else delete all[current.id];
    store.setData('trips', all);
    $('#tripTitle').textContent = name || fmtDate(current.start);
    renderList();
  }
  $('#tripName').addEventListener('change', saveMeta);
  $('#tripNote').addEventListener('change', saveMeta);

  $('#tripDelete').addEventListener('click', async () => {
    if (!current) return;
    dlg.close();
    const ok = await confirmDialog({ title: 'Supprimer ce trajet ?', okLabel: 'Supprimer', danger: true });
    if (!ok) return;
    await tripsDb.delete(current.id);
    current = null;
    reload();
  });

  $('#tripCsv').addEventListener('click', () => {
    if (!current) return;
    const header = SAMPLE_FIELDS.map((f) => ({
      t: 'temps_s', speed: 'vitesse_kmh', power: 'puissance_w', voltage: 'tension_v', current: 'courant_moteur_a',
      tempFet: 'temp_controleur_c', tempMotor: 'temp_moteur_c', battery: 'batterie_pct',
    }[f]));
    const lines = [header.join(';'), ...current.samples.map((s) => s.join(';'))];
    download(`trajet-${stamp(current.start)}.csv`, lines.join('\n'), 'text/csv');
  });

  $('#tripGpx').addEventListener('click', () => {
    if (!current?.gps?.length) return;
    download(`trajet-${stamp(current.start)}.gpx`, tripGpx(current, `Trajet ${fmtDate(current.start)}`), 'application/gpx+xml');
  });

  // ------------------------------------------------------------ Actions
  $('#btnSaveTrip').addEventListener('click', () => app.newTrip());
  $('#btnResetTrip').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Remettre le trajet en cours à zéro ?', text: "Il ne sera pas enregistré dans l'historique.", okLabel: 'Remettre à zéro', danger: true });
    if (ok) telemetry.resetTrip();
  });

  async function exportAll() {
    const data = store.exportAll(await tripsDb.all());
    download(`ridedash-sauvegarde-${stamp(Date.now())}.json`, JSON.stringify(data), 'application/json');
  }

  async function importAll(file) {
    try {
      const data = await readJsonFile(file);
      store.importAll(data);
      if (Array.isArray(data.trips)) for (const t of data.trips) if (t?.id && t.start) await tripsDb.put(t);
      toast({ level: 'ok', title: 'Sauvegarde restaurée', message: `${data.trips?.length ?? 0} trajet(s) importé(s)` });
      reload();
    } catch (err) {
      toast({ level: 'danger', title: 'Import impossible', message: err.message });
    }
  }

  $('#btnExportAll').addEventListener('click', exportAll);
  $('#btnExportSettings').addEventListener('click', exportAll);
  for (const id of ['#importFile', '#importFile2']) {
    $(id).addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) importAll(file);
    });
  }

  let lastRender = 0;
  telemetry.addEventListener('sample', () => {
    if (!app.isPage('trips') || Date.now() - lastRender < 1000) return;
    lastRender = Date.now();
    renderCurrent();
  });
  telemetry.addEventListener('trip', () => { renderCurrent(); reload(); });
  store.addEventListener('change', (e) => {
    if (e.detail.what.startsWith('settings.units') || e.detail.what === 'all') { renderCurrent(); renderList(); renderTotals(); }
  });
  app.events.addEventListener('page', (e) => { if (e.detail === 'trips') { renderCurrent(); renderTotals(); } });

  renderCurrent();
  reload();
  return { reload, openTrip };
}
