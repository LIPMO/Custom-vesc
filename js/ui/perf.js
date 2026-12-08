// Écran « Performance » : chrono départ arrêté (0 → vitesses cibles, temps sur distance), records.
import { $, setText, esc, toast, confirmDialog } from './dom.js';
import { PerfTimer, bestOf } from '../perf.js';
import { fmt, toSpeed, fromSpeed, speedUnit } from '../units.js';
import { sayNumber } from '../voice.js';

const KEY = 'customvesc.perfRuns';
const MAX_RUNS = 30;
const DISTANCES = [100, 201];

function loadRuns() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function saveRuns(runs) {
  try { localStorage.setItem(KEY, JSON.stringify(runs.slice(0, MAX_RUNS))); } catch { /* plein */ }
}

/** Vitesses cibles en km/h selon l'unité affichée (valeurs rondes dans l'unité choisie). */
export function speedTargets(units) {
  const shown = units.speed === 'mph' ? [20, 30, 50] : [25, 50, 80];
  return shown.map((v) => fromSpeed(v, units));
}

export function initPerf(app) {
  const { store, telemetry } = app;
  const timer = new PerfTimer({ speeds: speedTargets(store.settings.units), distances: DISTANCES });
  let runs = loadRuns();
  let last = runs[0] || null;
  let raf = null;
  const sec = (t) => fmt(t, 2);
  const units = () => store.settings.units;

  /** Plus haute vitesse cible atteinte pendant le passage. */
  const mainTarget = (r) => timer.speeds.filter((v) => r.speeds?.[v] != null).pop() ?? null;
  const speedLabel = (kmh) => `0 – ${fmt(toSpeed(kmh, units()), 0)} ${speedUnit(units())}`;
  const distLabel = (m) => (m === 201 ? '201 m (⅛ mile)' : `${m} m`);

  function renderTable() {
    const best = bestOf(runs);
    const rows = ['<span class="head">Passage</span><span class="head">Dernier</span><span class="head">Record</span>'];
    for (const s of timer.speeds) {
      const key = String(s);
      const t = last?.speeds?.[key];
      const b = best.speeds[key];
      rows.push(`<span>${esc(speedLabel(s))}</span><b class="${t != null && t === b ? 'fresh' : ''}">${t == null ? '–' : `${sec(t)} s`}</b><span class="best">${b == null ? '–' : `${sec(b)} s`}</span>`);
    }
    for (const d of timer.distances) {
      const r = last?.distances?.[d];
      const b = best.distances[d];
      const v = (x) => `${fmt(toSpeed(x.speed, units()), 0)} ${speedUnit(units())}`;
      rows.push(`<span>${esc(distLabel(d))}</span><b>${r ? `${sec(r.time)} s` : '–'}</b><span class="best">${b ? `${sec(b.time)} s · ${v(b)}` : '–'}</span>`);
    }
    rows.push(`<span>Vitesse max</span><b>${last ? `${fmt(toSpeed(last.maxSpeed, units()), 0)}` : '–'}</b><span class="best">${best.maxSpeed ? `${fmt(toSpeed(best.maxSpeed, units()), 0)} ${speedUnit(units())}` : '–'}</span>`);
    rows.push(`<span>Puissance max</span><b>${last ? `${fmt(last.maxPower / 1000, 1)}` : '–'}</b><span class="best">${best.maxPower ? `${fmt(best.maxPower / 1000, 1)} kW` : '–'}</span>`);
    $('#perfTable').innerHTML = rows.join('');
  }

  function summary(r) {
    const parts = [];
    for (const [k, t] of Object.entries(r.speeds || {})) parts.push(`${speedLabel(Number(k)).replace('0 – ', '0-')} : ${sec(t)} s`);
    for (const [k, d] of Object.entries(r.distances || {})) parts.push(`${k} m : ${sec(d.time)} s`);
    parts.push(`max ${fmt(toSpeed(r.maxSpeed, units()), 0)} ${speedUnit(units())}`);
    return parts.join(' · ');
  }

  function renderHistory() {
    $('#perfHistory').innerHTML = runs.length
      ? runs.map((r) => `<div class="perf-run"><small>${esc(new Date(r.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }))}</small><span>${esc(summary(r))}</span></div>`).join('')
      : '<p class="muted small-text">Aucun passage enregistré.</p>';
  }

  function renderState() {
    const live = $('#perfLive');
    live.dataset.state = timer.state;
    const text = !app.connected ? 'Connectez le contrôleur'
      : timer.state === 'armed' ? 'Prêt · accélérez !'
        : timer.state === 'running' ? 'Chrono en cours…'
          : 'Arrêtez-vous pour armer le chrono';
    setText($('#perfState'), text);
    if (timer.state === 'running' && !raf) raf = requestAnimationFrame(frame);
    if (timer.state !== 'running') {
      const main = last && mainTarget(last);
      setText($('#perfTime'), last ? sec(main != null ? last.speeds[main] : last.duration) : '0,00');
    }
  }

  function frame() {
    raf = null;
    if (timer.state !== 'running') return;
    // Les mesures sont horodatées avec Date.now() : même horloge ici
    setText($('#perfTime'), sec(Math.max(0, timer.elapsed(Date.now()))));
    raf = requestAnimationFrame(frame);
  }

  timer.addEventListener('state', renderState);
  timer.addEventListener('result', (e) => {
    const r = e.detail;
    const before = bestOf(runs);
    runs = [r, ...runs].slice(0, MAX_RUNS);
    last = r;
    saveRuns(runs);
    renderTable();
    renderHistory();
    renderState();
    const main = mainTarget(r);
    const record = main != null && (before.speeds[main] == null || r.speeds[main] < before.speeds[main]);
    if (main != null) {
      const label = speedLabel(main);
      toast({ level: 'ok', title: `${label} : ${sec(r.speeds[main])} s${record ? ' · record !' : ''}`, message: summary(r), timeout: 6000 });
      app.voice?.say('perf', `${label.replace('0 – ', 'Zéro à ').replace('km/h', 'kilomètres heure').replace('mph', 'miles heure')} : ${sayNumber(r.speeds[main], 2)} secondes${record ? '. Nouveau record !' : ''}`);
    }
  });

  const active = () => app.isPage('perf');
  telemetry.addEventListener('sample', (e) => {
    const s = e.detail;
    if (!active()) return;
    setText($('#perfSpeed'), fmt(Math.abs(toSpeed(s.speed, units())), 0));
    timer.update({ t: s.t, speed: Math.abs(s.speed), power: s.power });
  });

  app.events.addEventListener('page', (e) => {
    if (e.detail === 'perf') { timer.reset(); renderState(); renderTable(); renderHistory(); }
  });
  app.events.addEventListener('connection', () => { if (active()) { timer.reset(); renderState(); } });
  store.addEventListener('change', (e) => {
    if (e.detail.what === 'all' || e.detail.what.startsWith('settings.units')) {
      timer.setTargets({ speeds: speedTargets(units()) });
      renderTable();
      renderHistory();
    }
  });

  $('#btnPerfClear').addEventListener('click', async () => {
    if (!runs.length) return;
    if (!(await confirmDialog({ title: 'Effacer les passages ?', text: 'Historique et records du chrono.', okLabel: 'Effacer', danger: true }))) return;
    runs = [];
    last = null;
    saveRuns(runs);
    renderTable();
    renderHistory();
    renderState();
  });

  renderTable();
  renderHistory();
  renderState();
}
