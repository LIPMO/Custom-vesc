// Page Trajets, en plus : objectifs, graphique par semaine / mois, records personnels,
// carte de tous les trajets, export CSV global, bilan de fin de trajet (records battus).
import { $, esc, download, stamp, toast } from './dom.js';
import { tripsDb } from '../store.js';
import { tripStats } from '../trip.js';
import {
  periodBuckets, goalProgress, personalRecords, beatenRecords, RECORDS, savings, ecoScore, ecoLabel,
} from '../stats.js';
import { fmt, fmtDate, fmtDuration, toDist, distUnit, toSpeed, speedUnit, toConsumption, consumptionUnit } from '../units.js';

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

function recordValue(key, v, u) {
  switch (key) {
    case 'km': return `${fmt(toDist(v, u), 1)} ${distUnit(u)}`;
    case 'maxSpeed': return `${fmt(toSpeed(v, u), 1)} ${speedUnit(u)}`;
    case 'movingS': return fmtDuration(v);
    case 'climbM': return `${fmt(v, 0)} m`;
    case 'lean': return `${fmt(v, 0)}°`;
    case 'power': return `${fmt(v, 0)} W`;
    case 'eco': return `${fmt(toConsumption(v, u), 1)} ${consumptionUnit(u)}`;
    default: return fmt(v, 1);
  }
}

/** Phrase du bilan de fin de trajet (affichée et dite). */
export function tripSummary(trip, { refWhKm, costs, beaten = [] }) {
  const st = tripStats(trip);
  const sv = savings(st.km, st.whNet, costs);
  const eco = ecoScore(trip, refWhKm);
  return { st, cost: sv.cost, eco, ecoText: ecoLabel(eco), beaten };
}

export function initInsights(app, { openTrip } = {}) {
  const { store, telemetry, voice } = app;
  let trips = [];
  let kind = 'week';

  // ------------------------------------------------------------ Objectifs
  function renderGoals() {
    const g = store.settings.goals;
    const u = store.settings.units;
    const cur = telemetry.trip?.stats?.km || 0;
    const rows = [];
    for (const [k, label] of [['week', 'Cette semaine'], ['month', 'Ce mois-ci']]) {
      if (!(g[k] > 0)) continue;
      const p = goalProgress(trips, k, g[k], Date.now(), cur);
      rows.push(`<div class="goal${p.done ? ' done' : ''}"><div class="goal-head"><span>${label}</span><b>${fmt(toDist(p.km, u), 1)} / ${fmt(toDist(g[k], u), 0)} ${distUnit(u)}${p.done ? ' ✓' : ''}</b></div><div class="progress"><div style="width:${p.pct}%"></div></div></div>`);
    }
    $('#goalBars').innerHTML = rows.join('') || '<p class="muted small-text">Fixez un objectif de distance pour la semaine ou le mois.</p>';
  }

  // ------------------------------------------------------------ Graphique
  function renderChart() {
    const u = store.settings.units;
    const buckets = periodBuckets(trips, kind, kind === 'month' ? 6 : 8);
    const canvas = $('#periodChart');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    const ctx = canvas.getContext('2d');
    const w = canvas.width; const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(1, ...buckets.map((b) => b.km));
    const css = getComputedStyle(document.body);
    const accent = css.getPropertyValue('--accent').trim() || '#3ee0c5';
    const muted = css.getPropertyValue('--muted').trim() || '#8a94a6';
    const n = buckets.length;
    const gap = 8 * dpr;
    const bw = (w - gap * (n + 1)) / n;
    const top = 18 * dpr; const bottom = 18 * dpr;
    ctx.font = `${11 * dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    buckets.forEach((b, i) => {
      const x = gap + i * (bw + gap);
      const bh = ((h - top - bottom) * b.km) / max;
      ctx.fillStyle = i === n - 1 ? accent : `${accent}88`;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, h - bottom - bh, bw, Math.max(bh, 1), 4 * dpr) : ctx.rect(x, h - bottom - bh, bw, Math.max(bh, 1));
      ctx.fill();
      ctx.fillStyle = muted;
      const d = new Date(b.start);
      ctx.fillText(kind === 'month' ? MONTHS[d.getMonth()] : `${d.getDate()}/${d.getMonth() + 1}`, x + bw / 2, h - 4 * dpr);
      if (b.km > 0) ctx.fillText(fmt(toDist(b.km, u), b.km < 10 ? 1 : 0), x + bw / 2, h - bottom - bh - 4 * dpr);
    });
    const total = buckets.reduce((a, b) => a + b.km, 0);
    $('#periodTotal').textContent = `${fmt(toDist(total, u), 0)} ${distUnit(u)} sur ${kind === 'month' ? '6 mois' : '8 semaines'} · moyenne ${fmt(toDist(total / n, u), 1)} ${distUnit(u)} par ${kind === 'month' ? 'mois' : 'semaine'}`;
  }

  // ------------------------------------------------------------ Records
  function renderRecords() {
    const u = store.settings.units;
    const rec = personalRecords(trips);
    const keys = Object.keys(RECORDS).filter((k) => rec[k]);
    $('#recordList').innerHTML = keys.length
      ? keys.map((k) => `<button class="list-item" data-trip="${esc(rec[k].id)}"><span class="li-icon">🏆</span><span class="li-main"><b>${esc(RECORDS[k].label)}</b><small>${esc(fmtDate(rec[k].start))}</small></span><span class="li-side"><b>${esc(recordValue(k, rec[k].value, u))}</b></span></button>`).join('')
      : '<div class="empty">Vos records apparaîtront après quelques trajets.</div>';
  }

  // ------------------------------------------------------------ Carte de tous les trajets
  function drawAll(canvas) {
    const tracks = trips.filter((t) => t.gps?.length > 1).map((t) => t.gps);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    const ctx = canvas.getContext('2d');
    const w = canvas.width; const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!tracks.length) return 0;
    const all = tracks.flat();
    const lat0 = all.reduce((a, p) => a + p[0], 0) / all.length;
    const k = Math.cos((lat0 * Math.PI) / 180);
    const xs = all.map((p) => p[1] * k); const ys = all.map((p) => -p[0]);
    const minX = Math.min(...xs); const maxX = Math.max(...xs);
    const minY = Math.min(...ys); const maxY = Math.max(...ys);
    const pad = 16 * dpr;
    const scale = Math.min((w - 2 * pad) / Math.max(maxX - minX, 1e-9), (h - 2 * pad) / Math.max(maxY - minY, 1e-9));
    const ox = (w - (maxX - minX) * scale) / 2; const oy = (h - (maxY - minY) * scale) / 2;
    ctx.lineWidth = 3 * dpr;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    tracks.forEach((pts, i) => {
      ctx.strokeStyle = `hsla(${(170 + i * 47) % 360}, 80%, 55%, 0.55)`;
      ctx.beginPath();
      pts.forEach((p, j) => {
        const x = ox + (p[1] * k - minX) * scale; const y = oy + (-p[0] - minY) * scale;
        if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.stroke();
    });
    ctx.globalCompositeOperation = 'source-over';
    return tracks.length;
  }

  // ------------------------------------------------------------ Export CSV de tous les trajets
  function exportCsv() {
    const c = store.settings.costs;
    const names = store.data.trips || {};
    const head = ['date', 'nom', 'distance_km', 'duree_s', 'en_mouvement_s', 'vitesse_moy_kmh', 'vitesse_max_kmh', 'energie_wh', 'recuperee_wh', 'conso_wh_km', 'denivele_m', 'batterie_debut', 'batterie_fin', 'cout', 'score_eco', 'note'];
    const q = (v) => (v == null ? '' : /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const lines = [head.join(';')];
    for (const t of [...trips].reverse()) {
      const st = tripStats(t);
      const n = names[t.id] || {};
      lines.push([
        new Date(t.start).toISOString(), n.name || '', st.km.toFixed(3), Math.round(st.durationS), Math.round(st.movingS || 0),
        st.avgSpeed == null ? '' : st.avgSpeed.toFixed(1), (st.maxSpeed || 0).toFixed(1), st.whUsed.toFixed(1), st.whRegen.toFixed(1),
        st.whPerKm == null ? '' : st.whPerKm.toFixed(1), Math.round(st.climbM || 0), t.startBattery ?? '', t.endBattery ?? '',
        savings(st.km, st.whNet, c).cost.toFixed(3), ecoScore(t, store.learned?.whPerKm || store.settings.battery.defaultConsumption) ?? '', n.note || '',
      ].map(q).join(';'));
    }
    download(`ridedash-trajets-${stamp(Date.now())}.csv`, lines.join('\n'), 'text/csv');
  }

  // ------------------------------------------------------------ Bilan de fin de trajet
  function announce(saved, before) {
    const u = store.settings.units;
    const refWhKm = store.learned?.whPerKm || store.settings.battery.defaultConsumption;
    const beaten = beatenRecords(personalRecords(before), saved);
    const sum = tripSummary(saved, { refWhKm, costs: store.settings.costs, beaten });
    const st = sum.st;
    const parts = [`${fmt(toDist(st.km, u), 1)} ${distUnit(u)}`, fmtDuration(st.movingS || st.durationS)];
    if (st.whPerKm != null) parts.push(`${fmt(toConsumption(st.whPerKm, u), 1)} ${consumptionUnit(u)}`);
    if (sum.cost > 0.005) parts.push(`${fmt(sum.cost, 2)} ${store.settings.costs.currency}`);
    if (sum.eco != null) parts.push(`éco ${sum.eco}/100 (${sum.ecoText})`);
    const rec = beaten.map((b) => `🏆 ${b.label} : ${recordValue(b.key, b.value, u)}`).join(' · ');
    toast({ level: beaten.length ? 'ok' : 'info', title: beaten.length ? 'Trajet enregistré · nouveau record !' : 'Trajet enregistré', message: parts.join(' · ') + (rec ? ` — ${rec}` : ''), timeout: 10000 });
    if (store.settings.voiceExtra.records) {
      let say = `Trajet terminé : ${fmt(toDist(st.km, u), 1)} ${u.speed === 'mph' ? 'miles' : 'kilomètres'}`;
      if (sum.eco != null) say += `, note éco ${sum.eco} sur 100`;
      if (beaten.length) say += `. Nouveau record : ${beaten.map((b) => b.label.toLowerCase()).join(', ')}`;
      voice?.say('perf', say);
    }
    app.lastSummary = sum;
  }

  async function reload() {
    try { trips = await tripsDb.all(); } catch { trips = []; }
    renderGoals();
    renderRecords();
    if (app.isPage('trips')) renderChart();
  }

  $$segs('#periodKind').forEach((b) => b.addEventListener('click', () => {
    kind = b.dataset.kind;
    $$segs('#periodKind').forEach((x) => x.classList.toggle('active', x === b));
    renderChart();
  }));
  $('#recordList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-trip]');
    if (b) openTrip?.(trips.find((t) => t.id === b.dataset.trip));
  });
  $('#btnCsvAll').addEventListener('click', exportCsv);
  $('#btnMapAll').addEventListener('click', () => {
    const dlg = $('#mapAllDialog');
    dlg.showModal();
    const n = drawAll($('#mapAll'));
    $('#mapAllInfo').textContent = n ? `${n} trajet${n > 1 ? 's' : ''} avec tracé GPS` : 'Aucun trajet avec tracé GPS : activez « Enregistrer le tracé GPS ».';
  });

  telemetry.addEventListener('trip', (e) => {
    const saved = e.detail?.saved;
    const before = trips.filter((t) => !saved || t.id !== saved.id);
    if (saved) {
      store.setData('motorS', (store.data.motorS || 0) + (saved.movingS || 0));
      announce(saved, before);
    }
    reload();
  });
  let last = 0;
  telemetry.addEventListener('sample', () => {
    if (!app.isPage('trips') || Date.now() - last < 5000) return;
    last = Date.now();
    renderGoals();
  });
  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || w.startsWith('settings.goals') || w.startsWith('settings.units')) { renderGoals(); renderRecords(); if (app.isPage('trips')) renderChart(); }
  });
  app.events.addEventListener('page', (e) => { if (e.detail === 'trips') { renderGoals(); requestAnimationFrame(renderChart); } });
  app.tripsForStats = () => trips;
  reload();
  return { reload, exportCsv, drawAll };
}

function $$segs(sel) { return [...document.querySelectorAll(`${sel} [data-kind]`)]; }
