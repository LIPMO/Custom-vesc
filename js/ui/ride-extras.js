// Conduite, entretien et sécurité : chrono de tour GPS, surchauffe anticipée, annonce tous les
// N km, carnet et rappels d'entretien, position de stationnement, détection de chute.
import { $, esc, toast, confirmDialog } from './dom.js';
import { LapTimer, TempTrend, FallDetector, maintenanceStatus } from '../stats.js';
import { beep } from '../alerts.js';
import { fmt, fmtDate, toDist, distUnit, toSpeed, speedUnit, toTemp, tempUnit } from '../units.js';

const lapText = (s) => (s == null ? '–' : `${Math.floor(s / 60)}:${fmt(s % 60, 2).padStart(5, '0')}`);
const sayLap = (s) => `${Math.floor(s / 60) ? `${Math.floor(s / 60)} minute${Math.floor(s / 60) > 1 ? 's' : ''} ` : ''}${Math.round(s % 60)} secondes`;

/** Lien vers une position (ouvre Google Maps ou l'appli de cartes). */
export function mapsLink(p) {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
}

export function initRideExtras(app, { gps }) {
  const { store, telemetry, voice, motion } = app;

  // ------------------------------------------------------------ Chrono de tour
  const lap = new LapTimer();
  let lapOn = false;
  let lapTick = null;

  function renderLap() {
    $('#lapStart').hidden = lapOn;
    $('#lapStop').hidden = !lapOn;
    const cur = lapOn && lap.lapStart ? (Date.now() - lap.lapStart) / 1000 : null;
    $('#lapCurrent').textContent = !lapOn ? '–' : lap.line ? lapText(cur) : 'Recherche GPS…';
    $('#lapLast').textContent = lapText(lap.last);
    $('#lapBest').textContent = lapText(lap.best);
    $('#lapList').innerHTML = lap.laps.map((s, i) => `<span class="${s === lap.best ? 'best' : ''}">Tour ${i + 1} · ${lapText(s)}</span>`).reverse().join('');
    const best = store.data.laps || [];
    $('#lapRecords').textContent = best.length ? `Meilleurs tours : ${best.slice(0, 3).map((b) => `${lapText(b.s)} (${fmtDate(b.t)})`).join(' · ')}` : '';
  }

  function onLapPos(e) {
    const p = e.detail;
    if (!lapOn || p.accuracy > 25) return;
    if (!lap.line) { lap.start(p.lat, p.lon, p.t); voice?.say('perf', 'Ligne de départ enregistrée'); renderLap(); return; }
    const s = lap.update(p.lat, p.lon, p.t);
    if (s == null) return;
    const isBest = s === lap.best;
    beep(isBest ? 1300 : 1000, 120, isBest ? 2 : 1);
    voice?.say('perf', `Tour ${lap.laps.length} : ${sayLap(s)}${isBest && lap.laps.length > 1 ? ', meilleur tour' : ''}`);
    const all = [...(store.data.laps || []), { t: Date.now(), s }].sort((a, b) => a.s - b.s).slice(0, 10);
    store.setData('laps', all);
    renderLap();
  }
  gps.addEventListener('position', onLapPos);
  $('#lapStart').addEventListener('click', () => {
    lap.reset();
    lapOn = true;
    gps.acquire('lap');
    if (gps.last && Date.now() - gps.last.t < 3000 && gps.last.accuracy <= 25) lap.start(gps.last.lat, gps.last.lon, Date.now());
    lapTick = setInterval(() => { if (app.isPage('perf')) renderLap(); }, 250);
    renderLap();
  });
  $('#lapStop').addEventListener('click', () => {
    lapOn = false;
    gps.release('lap');
    clearInterval(lapTick);
    renderLap();
  });
  $('#lapClear').addEventListener('click', async () => {
    if (await confirmDialog({ title: 'Effacer les meilleurs tours ?', okLabel: 'Effacer', danger: true })) { store.setData('laps', []); renderLap(); }
  });

  // ------------------------------------------------------------ Surchauffe anticipée, annonces au km, chute
  const fetTrend = new TempTrend();
  const motorTrend = new TempTrend();
  const warned = { fet: 0, motor: 0 };
  let lastKmStep = null;
  const fall = new FallDetector();

  telemetry.addEventListener('sample', (e) => {
    const s = e.detail;
    const a = store.settings.alerts;
    const u = store.settings.units;
    fetTrend.update(s.t, s.tempFetMax);
    motorTrend.update(s.t, s.tempMotorMax);
    if (store.settings.voiceExtra.tempTrend) {
      for (const [key, trend, limit, name] of [['fet', fetTrend, a.fetTemp, 'contrôleur'], ['motor', motorTrend, a.motorTemp, 'moteur']]) {
        if (!(limit > 0)) continue;
        const m = trend.minutesTo(limit);
        if (m != null && m <= 3 && Date.now() - warned[key] > 120000) {
          warned[key] = Date.now();
          toast({ level: 'warn', title: `Le ${name} chauffe vite`, message: `Il atteindra ${fmt(toTemp(limit, u), 0)} ${tempUnit(u)} dans environ ${Math.max(1, Math.round(m))} min à ce rythme (+${fmt(trend.slope, 1)} °C/min). Levez le pied.` });
          voice?.say('alerts', `Attention, ${name} en surchauffe dans ${Math.max(1, Math.round(m))} minute${Math.round(m) > 1 ? 's' : ''}`);
          if (a.sound) beep(760, 160, 2);
        }
      }
    }

    // Annonce tous les N km : distance, vitesse moyenne, batterie
    const every = store.settings.voiceExtra.everyKm;
    const km = s.trip?.km ?? 0;
    if (every > 0) {
      const step = Math.floor(toDist(km, u) / every);
      if (lastKmStep == null || step < lastKmStep) lastKmStep = step;
      else if (step > lastKmStep) {
        lastKmStep = step;
        const avg = telemetry.trip?.stats?.avgSpeed;
        voice?.say('battery', `${step * every} ${u.speed === 'mph' ? 'miles' : 'kilomètres'}${avg ? `, moyenne ${Math.round(toSpeed(avg, u))}` : ''}${s.batteryPct != null ? `, batterie ${Math.round(s.batteryPct)} pour cent` : ''}`);
      }
    }

    // Chute : choc fort mesuré par le téléphone en roulant, puis véhicule immobile
    if (store.settings.safety.fall && motion) {
      const ev = fall.update({ t: s.t, speed: s.speed, totalG: motion.takePeak() });
      if (ev) startFallAlert(ev);
    }
  });

  // ------------------------------------------------------------ Alerte chute
  let fallTimer = null;
  function stopFall() {
    clearInterval(fallTimer);
    fallTimer = null;
    $('#fallDialog').close();
  }
  function helpMessage() {
    const p = gps.last && Date.now() - gps.last.t < 10 * 60000 ? gps.last : store.data.parking;
    return `RideDash : chute probable à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}, je ne réponds pas.${p ? ` Position : ${mapsLink(p)}` : ''}`;
  }
  function sendHelp() {
    const num = store.settings.safety.contact.replace(/[^\d+]/g, '');
    stopFall();
    if (!num) { toast({ level: 'warn', title: 'Aucun contact', message: 'Indiquez un numéro dans Réglages → Sécurité.' }); return; }
    location.href = `sms:${num}?body=${encodeURIComponent(helpMessage())}`;
  }
  function startFallAlert(ev) {
    if (fallTimer) return;
    gps.acquire('fall');
    setTimeout(() => gps.release('fall'), 60000);
    let left = Math.max(10, store.settings.safety.countdown || 30);
    const dlg = $('#fallDialog');
    $('#fallG').textContent = `Choc de ${fmt(ev.g, 1)} g puis arrêt.`;
    $('#fallCount').textContent = left;
    $('#fallCall').hidden = !store.settings.safety.contact;
    dlg.showModal();
    voice?.say(null, 'Chute détectée. Touchez je vais bien pour annuler.', { flush: true });
    fallTimer = setInterval(() => {
      left--;
      $('#fallCount').textContent = left;
      beep(left <= 5 ? 1200 : 900, 120, 1);
      if (navigator.vibrate) navigator.vibrate(200);
      if (left <= 0) sendHelp();
    }, 1000);
  }
  $('#fallOk').addEventListener('click', stopFall);
  $('#fallSend').addEventListener('click', sendHelp);
  $('#fallCall').addEventListener('click', () => {
    const num = store.settings.safety.contact.replace(/[^\d+]/g, '');
    stopFall();
    if (num) location.href = `tel:${num}`;
  });
  $('#btnFallTest').addEventListener('click', () => startFallAlert({ g: 3.2 }));
  app.startFallAlert = startFallAlert;

  // ------------------------------------------------------------ Entretien
  function renderMaint() {
    const u = store.settings.units;
    const st = maintenanceStatus(store.odometerKm, store.data.maintDone, store.settings.maintenance);
    $('#maintList').innerHTML = st.map((m) => `<div class="maint${m.due ? ' due' : ''}">
      <div class="maint-head"><b>${esc(m.label)}</b><button class="btn small" data-done="${m.id}"><svg><use href="#i-check"/></svg>Fait</button></div>
      <div class="progress"><div style="width:${m.pct}%"></div></div>
      <small>${m.due ? `À faire : ${fmt(toDist(m.since, u), 0)} ${distUnit(u)} depuis le dernier (tous les ${fmt(toDist(m.every, u), 0)})` : `Dans ${fmt(toDist(m.left, u), 0)} ${distUnit(u)} (tous les ${fmt(toDist(m.every, u), 0)})`}</small>
    </div>`).join('');
    const log = store.data.maintLog || [];
    $('#maintLog').innerHTML = log.length
      ? log.slice(0, 50).map((l) => `<div class="list-item static"><span class="li-main"><b>${esc(l.text)}</b><small>${esc(fmtDate(l.t))} · ${fmt(toDist(l.km, u), 0)} ${distUnit(u)}</small></span></div>`).join('')
      : '<div class="empty">Notez ici vos interventions : changement de pneu, plaquettes, réglages…</div>';
    $('#maintOdo').textContent = `${fmt(toDist(store.odometerKm, u), 0)} ${distUnit(u)}`;
    $('#maintHours').textContent = `${fmt(((store.data.motorS || 0) + (telemetry.trip?.data?.movingS || 0)) / 3600, 1)} h`;
    renderParking();
    const due = st.filter((m) => m.due).length;
    const badge = $('#maintBadge');
    badge.hidden = !due;
    badge.textContent = due;
  }
  function addLog(text) {
    store.setData('maintLog', [{ t: Date.now(), km: Math.round(store.odometerKm), text }, ...(store.data.maintLog || [])].slice(0, 200));
  }
  $('#maintList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-done]');
    if (!b) return;
    const id = b.dataset.done;
    store.setData('maintDone', { ...store.data.maintDone, [id]: Math.round(store.odometerKm) });
    const m = maintenanceStatus(0).find((x) => x.id === id);
    addLog(`${m.label} : fait`);
    toast({ level: 'ok', title: 'Entretien noté', message: m.label });
  });
  $('#maintAdd').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#maintText').value.trim();
    if (!text) return;
    addLog(text.slice(0, 200));
    $('#maintText').value = '';
  });

  // Rappel au démarrage (une fois par jour) si un entretien est dû
  setTimeout(() => {
    if (!store.settings.maintenance.alerts) return;
    const due = maintenanceStatus(store.odometerKm, store.data.maintDone, store.settings.maintenance).filter((m) => m.due && store.odometerKm > 50);
    const today = new Date().toDateString();
    if (due.length && localStorage.getItem('customvesc.maintReminder') !== today) {
      localStorage.setItem('customvesc.maintReminder', today);
      toast({ level: 'info', title: 'Entretien à prévoir', message: `${due.map((m) => m.label).join(', ')}. Plus → Entretien.`, timeout: 8000, onClick: () => { location.hash = '#/maintenance'; } });
    }
  }, 4000);

  // ------------------------------------------------------------ Stationnement
  function saveParking(p) {
    if (!p || !(p.accuracy <= 60)) return false;
    store.setData('parking', { lat: p.lat, lon: p.lon, acc: Math.round(p.accuracy), t: Date.now() });
    return true;
  }
  function locateParking() {
    if (gps.last && Date.now() - gps.last.t < 120000 && saveParking(gps.last)) return;
    // Pas de position récente : on allume le GPS une minute au plus
    let done = false;
    const onPos = (e) => {
      if (done || !saveParking(e.detail)) return;
      done = true;
      gps.removeEventListener('position', onPos);
      gps.release('parking');
    };
    gps.addEventListener('position', onPos);
    gps.acquire('parking');
    setTimeout(() => { if (!done) { gps.removeEventListener('position', onPos); gps.release('parking'); } }, 60000);
  }
  function renderParking() {
    const p = store.data.parking;
    for (const id of ['#parkCard', '#parkCard2']) {
      const card = $(id);
      if (!card) continue;
      const show = !!p && (id === '#parkCard2' || app.connState === 'disconnected');
      card.hidden = !show;
      if (!show) continue;
      card.querySelector('.park-when').textContent = `${fmtDate(p.t)} · précision ${p.acc} m`;
      card.querySelector('.park-go').href = mapsLink(p);
    }
  }
  app.events.addEventListener('connection', (e) => {
    // Automatique seulement si la trace GPS est active (sinon : bouton « Je suis garé ici »)
    if (e.detail.state === 'disconnected' && app.wasConnected && store.settings.gps.record) locateParking();
    if (e.detail.state === 'connected') app.wasConnected = true;
    renderParking();
  });
  $('#btnParkHere').addEventListener('click', () => {
    locateParking();
    toast({ level: 'info', title: 'Position du véhicule', message: 'Enregistrée dès que le GPS est assez précis.' });
  });

  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || w.startsWith('data.maint') || w === 'data.parking' || w.startsWith('settings.maintenance') || w.startsWith('settings.units')) renderMaint();
    if (w === 'data.laps') renderLap();
  });
  app.events.addEventListener('page', (e) => {
    if (e.detail === 'maintenance') renderMaint();
    if (e.detail === 'perf') renderLap();
  });
  renderMaint();
  renderLap();
}
