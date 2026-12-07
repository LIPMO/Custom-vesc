// Écran « Temps réel » : petits graphiques par grandeur, fenêtre glissante.
import { $, $$, esc, icon, setText } from './dom.js';
import { LineChart } from './chart.js';
import { fmt, toSpeed, toTemp, speedUnit, tempUnit } from '../units.js';

const CAPACITY = 300 * 25; // 5 min à 25 Hz max
const VISIBLE_KEY = 'customvesc.liveSeries';

function seriesDefs(units) {
  return [
    { key: 'speed', label: 'Vitesse', unit: speedUnit(units), color: '#3ee0c5', digits: 1, get: (s) => toSpeed(Math.abs(s.speed), units), minSpan: 5, fixedMin: 0 },
    { key: 'power', label: 'Puissance', unit: 'W', color: '#4da3ff', digits: 0, get: (s) => s.power, zero: true, minSpan: 200 },
    { key: 'currentMotor', label: 'Courant moteur', unit: 'A', color: '#a78bfa', digits: 1, get: (s) => s.currentMotorTotal, zero: true, minSpan: 5 },
    { key: 'currentIn', label: 'Courant batterie', unit: 'A', color: '#f472b6', digits: 1, get: (s) => s.currentInTotal, zero: true, minSpan: 5 },
    { key: 'voltage', label: 'Tension', unit: 'V', color: '#ffb547', digits: 1, get: (s) => s.voltage, minSpan: 2 },
    { key: 'battery', label: 'Batterie', unit: '%', color: '#3ee08a', digits: 0, get: (s) => s.batteryPct ?? 0, minSpan: 5 },
    { key: 'tempFet', label: 'Temp. contrôleur', unit: tempUnit(units), color: '#ff7a45', digits: 1, get: (s) => toTemp(s.tempFetMax, units), minSpan: 5 },
    { key: 'tempMotor', label: 'Temp. moteur', unit: tempUnit(units), color: '#ff5c6c', digits: 1, get: (s) => toTemp(s.tempMotorMax, units), minSpan: 5 },
    { key: 'duty', label: 'Rapport cyclique', unit: '%', color: '#8be9fd', digits: 0, get: (s) => Math.abs(s.duty) * 100, minSpan: 10, fixedMin: 0 },
    { key: 'erpm', label: 'ERPM', unit: '', color: '#8592ad', digits: 0, get: (s) => s.erpm, zero: true, minSpan: 500 },
  ];
}

export function initLive(app) {
  const { store, telemetry } = app;
  const chartsBox = $('#liveCharts');
  const chipsBox = $('#liveSeries');
  let defs = seriesDefs(store.settings.units);
  let visible;
  try { visible = JSON.parse(localStorage.getItem(VISIBLE_KEY)); } catch { visible = null; }
  if (!Array.isArray(visible)) visible = ['speed', 'power', 'currentMotor', 'voltage', 'tempFet', 'tempMotor'];

  // Tampon circulaire : temps + une colonne par grandeur (valeurs en unités d'affichage)
  const times = new Float64Array(CAPACITY);
  let cols = {};
  let head = 0;
  let count = 0;
  let windowS = 60;
  let paused = false;
  let charts = [];
  let raf = 0;
  let dirty = false;

  function resetBuffers() {
    cols = Object.fromEntries(defs.map((d) => [d.key, new Float64Array(CAPACITY)]));
    head = 0;
    count = 0;
  }
  resetBuffers();

  function renderChips() {
    chipsBox.innerHTML = defs.map((d) => `<button class="chip${visible.includes(d.key) ? ' on' : ''}" data-key="${d.key}" style="--c:${d.color}"><span class="swatch"></span>${esc(d.label)}</button>`).join('');
  }

  function buildCharts() {
    chartsBox.innerHTML = '';
    charts = defs.filter((d) => visible.includes(d.key)).map((d) => {
      const card = document.createElement('div');
      card.className = 'chart-card';
      card.style.setProperty('--c', d.color);
      card.innerHTML = `<div class="chart-head"><span>${esc(d.label)}</span><b>–<small> ${esc(d.unit)}</small></b></div>
        <canvas></canvas><div class="chart-foot"><span>min –</span><span>max –</span></div>`;
      chartsBox.appendChild(card);
      return {
        def: d,
        chart: new LineChart(card.querySelector('canvas'), { color: d.color, zero: d.zero, minSpan: d.minSpan, fixedMin: d.fixedMin }),
        value: card.querySelector('.chart-head b'),
        min: card.querySelector('.chart-foot span:first-child'),
        max: card.querySelector('.chart-foot span:last-child'),
      };
    });
    if (!charts.length) chartsBox.innerHTML = '<div class="empty">Choisissez au moins une grandeur à afficher.</div>';
    dirty = true;
    schedule();
  }

  chipsBox.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-key]');
    if (!chip) return;
    const k = chip.dataset.key;
    visible = visible.includes(k) ? visible.filter((x) => x !== k) : [...visible, k];
    localStorage.setItem(VISIBLE_KEY, JSON.stringify(visible));
    renderChips();
    buildCharts();
  });

  $('#liveWindow').addEventListener('click', (e) => {
    const b = e.target.closest('[data-window]');
    if (!b) return;
    windowS = Number(b.dataset.window);
    $$('#liveWindow button').forEach((x) => x.classList.toggle('active', x === b));
    dirty = true;
    schedule();
  });

  $('#btnLivePause').addEventListener('click', (e) => {
    paused = !paused;
    e.currentTarget.innerHTML = paused ? `${icon('play')}<span>Reprendre</span>` : `${icon('pause')}<span>Pause</span>`;
    dirty = true;
    schedule();
  });

  // Ordre chronologique pour le dessin (copie du tampon circulaire)
  const tOrdered = new Float64Array(CAPACITY);
  const vOrdered = new Float64Array(CAPACITY);
  function ordered(src, dst) {
    const start = (head - count + CAPACITY) % CAPACITY;
    for (let i = 0; i < count; i++) dst[i] = src[(start + i) % CAPACITY];
  }

  let frozenEnd = 0;
  function draw() {
    raf = 0;
    if (!dirty || !app.isPage('live')) return;
    dirty = false;
    const tEnd = paused ? frozenEnd : (count ? times[(head - 1 + CAPACITY) % CAPACITY] : Date.now());
    const tStart = tEnd - windowS * 1000;
    ordered(times, tOrdered);
    for (const c of charts) {
      ordered(cols[c.def.key], vOrdered);
      const r = c.chart.draw(tOrdered, vOrdered, count, tStart, tEnd);
      const last = count ? vOrdered[count - 1] : null;
      c.value.innerHTML = `${last == null ? '–' : fmt(last, c.def.digits)}<small> ${esc(c.def.unit)}</small>`;
      setText(c.min, `min ${r ? fmt(r.min, c.def.digits) : '–'}`);
      setText(c.max, `max ${r ? fmt(r.max, c.def.digits) : '–'}`);
    }
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(draw);
  }

  telemetry.addEventListener('sample', (e) => {
    const s = e.detail;
    times[head] = s.t;
    for (const d of defs) cols[d.key][head] = d.get(s);
    head = (head + 1) % CAPACITY;
    count = Math.min(count + 1, CAPACITY);
    if (!paused) {
      frozenEnd = s.t;
      dirty = true;
      schedule();
    }
  });

  store.addEventListener('change', (e) => {
    if (e.detail.what.startsWith('settings.units')) {
      defs = seriesDefs(store.settings.units);
      resetBuffers();
      renderChips();
      buildCharts();
    }
  });

  app.events.addEventListener('page', (e) => {
    if (e.detail === 'live') {
      dirty = true;
      schedule();
    }
  });
  window.addEventListener('resize', () => { dirty = true; schedule(); });

  renderChips();
  buildCharts();
}
