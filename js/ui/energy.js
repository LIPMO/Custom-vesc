// Page « Batterie et recharges » : santé de la batterie (capacité mesurée, cycles, résistance
// interne), historique et coût des recharges, coût au km et économies face à une voiture.
import { $, esc, confirmDialog, toast } from './dom.js';
import { tripsDb } from '../store.js';
import { tripStats } from '../trip.js';
import { packWh } from '../battery.js';
import { capacityEstimate, chargeCycles, savings, ResistanceMeter } from '../stats.js';
import { fmt, fmtDate, fmtDuration } from '../units.js';

const money = (v, cur = '€') => (v == null ? '–' : `${fmt(v, v < 10 ? 2 : 0)} ${cur}`);

function stat(label, value, unit = '') {
  return `<div class="stat"><span>${esc(label)}</span><b>${value}${unit ? ` <small>${esc(unit)}</small>` : ''}</b></div>`;
}

export function initEnergy(app) {
  const { store, telemetry } = app;
  const meter = new ResistanceMeter();
  app.resistance = meter;
  let trips = [];

  telemetry.addEventListener('sample', (e) => {
    const s = e.detail;
    meter.update(s.t, s.voltage, s.currentInTotal);
  });

  function renderHealth() {
    const bat = store.settings.battery;
    const cap = capacityEstimate(trips, bat);
    const cycles = chargeCycles(store.data.charges);
    const r = meter.value;
    $('#enHealth').innerHTML = stat('Capacité prévue', fmt(packWh(bat), 0), 'Wh')
      + stat('Capacité mesurée', cap ? fmt(cap.wh, 0) : '–', cap ? `Wh · ${fmt(cap.health, 0)} %` : '')
      + stat('Cycles de charge', fmt(cycles, 1))
      + stat('Résistance interne', r == null ? '–' : fmt(r, 0), r == null ? '' : 'mΩ');
    let note;
    if (!cap) note = 'La capacité mesurée apparaît après un trajet qui consomme au moins 15 % de batterie.';
    else if (cap.health < 70) note = `Capacité à ${fmt(cap.health, 0)} % : batterie fatiguée, l'autonomie a nettement baissé.`;
    else if (cap.health < 85) note = `Capacité à ${fmt(cap.health, 0)} % : usure normale, à surveiller.`;
    else note = `Capacité à ${fmt(cap.health, 0)} % de la valeur prévue (${cap.samples} trajet${cap.samples > 1 ? 's' : ''} mesuré${cap.samples > 1 ? 's' : ''}).`;
    $('#enHealthNote').textContent = note;
    const useR = $('#btnUseResistance');
    useR.hidden = r == null || Math.abs(r - bat.resistanceMohm) < 5;
    useR.textContent = r == null ? '' : `Utiliser ${fmt(r, 0)} mΩ pour le calcul du %`;
  }

  function renderCosts() {
    const c = store.settings.costs;
    const cur = c.currency || '€';
    let km = 0; let wh = 0;
    for (const t of trips) { const st = tripStats(t); km += st.km; wh += st.whNet; }
    const s = savings(km, wh, c);
    $('#enSavings').innerHTML = stat('Électricité (trajets)', money(s.cost, cur))
      + stat('Coût aux 100 km', s.perKm == null ? '–' : money(s.perKm * 100, cur))
      + stat('En voiture', money(s.carCost, cur))
      + stat('Économisé', money(s.saved, cur))
      + stat('CO₂ évité', fmt(s.co2Kg, s.co2Kg < 10 ? 1 : 0), 'kg')
      + stat('Distance comptée', fmt(km, 0), 'km');
  }

  function renderCharges() {
    const list = store.data.charges;
    const cur = store.settings.costs.currency || '€';
    const totalWh = list.reduce((a, c) => a + c.wh, 0);
    const totalCost = list.reduce((a, c) => a + c.cost, 0);
    $('#enChargeTotals').innerHTML = stat('Recharges', fmt(list.length))
      + stat('Énergie', fmt(totalWh / 1000, 2), 'kWh')
      + stat('Coût', money(totalCost, cur));
    const box = $('#enCharges');
    if (!list.length) {
      box.innerHTML = '<div class="empty">Aucune recharge enregistrée.<br>Laissez le contrôleur allumé et connecté pendant la charge : elle est détectée et notée ici.</div>';
    } else {
      box.innerHTML = list.slice(0, 30).map((c) => `<div class="list-item static">
        <span class="li-icon">⚡</span>
        <span class="li-main"><b>${esc(fmtDate(c.start))}</b><small>${fmtDuration((c.end - c.start) / 1000)} · ${c.socStart} → ${c.socEnd} %${c.amps ? ` · ${fmt(c.amps, 1)} A` : ''}${c.reason === 'full' ? ' · pleine' : ''}</small></span>
        <span class="li-side"><b>${fmt(c.wh, 0)} Wh</b><small>${money(c.cost, cur)}</small></span>
      </div>`).join('');
    }
    $('#btnChargesClear').hidden = !list.length;
  }

  async function reload() {
    try { trips = await tripsDb.all(); } catch { trips = []; }
    renderAll();
  }

  function renderAll() {
    renderHealth();
    renderCosts();
    renderCharges();
  }

  $('#btnUseResistance').addEventListener('click', () => {
    const r = meter.value;
    if (r == null) return;
    store.set('battery.resistanceMohm', Math.round(r));
    toast({ level: 'ok', title: 'Résistance interne mise à jour', message: `${fmt(r, 0)} mΩ : le % batterie bouge moins quand vous accélérez.` });
    renderHealth();
  });
  $('#btnChargesClear').addEventListener('click', async () => {
    if (await confirmDialog({ title: 'Effacer l\'historique des recharges ?', okLabel: 'Effacer', danger: true })) store.setData('charges', []);
  });

  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || w === 'data.charges' || w.startsWith('settings.costs') || w.startsWith('settings.battery')) renderAll();
  });
  telemetry.addEventListener('trip', () => reload());
  app.events.addEventListener('page', (e) => { if (e.detail === 'energy') reload(); });
  setInterval(() => { if (app.isPage('energy')) renderHealth(); }, 2000);
  reload();
}
