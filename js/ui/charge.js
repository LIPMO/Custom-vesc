// Recharge du véhicule : détection, temps restant, affichage, annonces.
import { $, setText, toast } from './dom.js';
import { chargeRecord } from '../stats.js';
import { ChargeDetector } from '../charge.js';
import { beep } from '../alerts.js';
import { fmt } from '../units.js';

/** 95 min → « 1 h 35 » ; 40 min → « 40 min » (arrondi à 5 min au-delà d'une heure). */
export function fmtLeft(minutes) {
  if (minutes == null || !Number.isFinite(minutes)) return '–';
  if (minutes < 1) return 'moins d\'une minute';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const m5 = Math.round(minutes / 5) * 5;
  const h = Math.floor(m5 / 60);
  const m = m5 % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/** Même chose, à dire à voix haute. */
export function sayLeft(minutes) {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} minutes`;
  const m5 = Math.round(minutes / 5) * 5;
  const h = Math.floor(m5 / 60);
  const m = m5 % 60;
  return `${h} heure${h > 1 ? 's' : ''}${m ? ` ${m}` : ''}`;
}

const clock = (ts) => {
  const d = new Date(ts);
  return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
};

export function initCharge(app) {
  const { store, telemetry } = app;
  const det = new ChargeDetector();
  app.charge = det;
  let announcedTime = false;
  let renderTimer = null;

  /** Affichage regroupé : au plus une fois par seconde, toujours avec la dernière mesure. */
  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = null; render(det.info); }, 1000);
  }

  function render(info) {
    const on = det.charging;
    $('#chargeCard').hidden = !on;
    document.body.classList.toggle('vehicle-charging', on);
    const x = $('#xChg');
    x.hidden = !on;
    if (!on) return;
    const pct = info?.soc;
    setText($('#chgPct'), pct == null ? '…' : `${fmt(pct, 0)} %`);
    $('#chgBar').style.width = `${Math.max(2, Math.min(100, pct ?? 0))}%`;
    $('#chgTargetMark').style.left = `${info?.target ?? 100}%`;
    $('#chgTargetMark').hidden = (info?.target ?? 100) >= 100;
    if (info?.minutes == null) {
      setText($('#chgLeft'), 'Calcul du temps restant…');
      setText($('#chgEta'), '');
      setText(x, '⚡');
    } else if (info.minutes <= 0) {
      setText($('#chgLeft'), info.target < 100 ? `Charge cible atteinte (${info.target} %)` : 'Presque pleine');
      setText($('#chgEta'), '');
      setText(x, '⚡ OK');
    } else {
      setText($('#chgLeft'), `Reste ≈ ${fmtLeft(info.minutes)}`);
      setText($('#chgEta'), info.stable
        ? `${info.target < 100 ? `${info.target} %` : 'pleine'} vers ${clock(info.eta)}`
        : 'estimation en cours, s\'affine dans quelques minutes');
      setText(x, `⚡ ${fmtLeft(info.minutes)}`);
    }
    setText($('#chgRate'), info?.amps
      ? `≈ ${fmt(info.amps, 1)} A · ${fmt(info.watts, 0)} W${info.estimated ? ' (estimé d\'après la tension ; indiquez le courant du chargeur dans Réglages → Batterie pour plus de précision)' : ''}`
      : 'Mesure de la vitesse de charge…');
  }

  /** % batterie à afficher : pendant la charge, la tension est gonflée par le chargeur, on prend le niveau corrigé. */
  app.batteryPct = (s) => (det.charging && det.info?.soc != null ? det.info.soc : s.batteryPct);

  /** Une mesure du contrôleur (aussi appelée par les tests). */
  app.chargeSample = (s) => {
    const info = det.update(s, store.settings.battery);
    if (session && info) {
      // Heure des mesures (et non de l'horloge) : juste aussi quand les mesures arrivent en rafale
      session.start ??= s.t;
      session.last = s.t;
      if (session.socStart == null && info.soc != null) session.socStart = info.soc;
      if (info.soc != null) session.lastSoc = info.soc;
      if (info.amps) { session.ampsSum += info.amps; session.ampsN++; }
    }
    if (det.charging && !announcedTime && info?.stable && info.minutes > 0) {
      announcedTime = true;
      app.voice?.say('battery', `${info.target < 100 ? `Charge à ${info.target} pour cent` : 'Batterie pleine'} dans environ ${sayLeft(info.minutes)}`);
    }
    if (det.charging) scheduleRender();
  };

  // Historique : début de la recharge (le % est connu à la première mesure suivie)
  let session = null;
  det.addEventListener('start', () => {
    session = { start: null, last: null, socStart: null, ampsSum: 0, ampsN: 0 };
    announcedTime = false;
    toast({ level: 'info', title: 'Recharge détectée', message: 'Le temps restant s\'affiche sur le tableau de bord.' });
    app.voice?.say('battery', 'Recharge détectée', { flush: true });
    render(det.info);
    app.emit('charge', true);
  });
  det.addEventListener('target', (e) => {
    const { target } = e.detail;
    toast({ level: 'ok', title: target < 100 ? `Charge cible atteinte : ${target} %` : 'Batterie chargée', message: target < 100 ? 'Vous pouvez débrancher le chargeur.' : '', timeout: 0 });
    app.voice?.say('battery', target < 100 ? `Batterie chargée à ${target} pour cent. Vous pouvez débrancher.` : 'Batterie chargée', { flush: true });
    if (store.settings.alerts.sound) beep(1200, 160, 3);
  });
  det.addEventListener('end', (e) => {
    const { reason, soc } = e.detail;
    // Fin : dernier niveau suivi pendant la charge (corrigé du courant), plus fiable que la mesure au débranchement
    const socEnd = session?.lastSoc ?? soc;
    if (session && session.socStart != null && socEnd != null) {
      const durMin = (session.last - session.start) / 60000;
      if (durMin >= 5 && socEnd - session.socStart >= 2) {
        const rec = chargeRecord({
          start: session.start, end: session.last, socStart: Math.round(session.socStart), socEnd: Math.round(socEnd),
          amps: session.ampsN ? Math.round((session.ampsSum / session.ampsN) * 10) / 10 : null, reason,
        }, store.settings.battery, store.settings.costs.kwhPrice);
        store.setData('charges', [rec, ...store.data.charges].slice(0, 100));
      }
    }
    session = null;
    const pct = soc == null ? '' : ` à ${fmt(soc, 0)} %`;
    if (reason === 'full') toast({ level: 'ok', title: 'Recharge terminée', message: `Batterie${pct}.` });
    else if (reason !== 'ride') toast({ level: 'info', title: 'Recharge arrêtée', message: `Chargeur débranché${pct}.` });
    if (reason !== 'ride') app.voice?.say('battery', reason === 'full' ? 'Recharge terminée' : `Recharge arrêtée${soc == null ? '' : ` à ${Math.round(soc)} pour cent`}`);
    render(null);
    app.emit('charge', false);
  });

  telemetry.addEventListener('sample', (e) => app.chargeSample(e.detail));
  app.events.addEventListener('connection', (e) => {
    if (e.detail.state === 'disconnected') { det.reset(); render(null); }
  });
  store.addEventListener('change', (e) => {
    if (e.detail.what.startsWith('settings.battery') && det.charging) render(det.info);
  });
  render(null);
}
