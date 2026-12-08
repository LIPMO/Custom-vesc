// Réglage rapide « façon moto électrique » : puissance 10–100 %, frein régénératif, illimité.
// Appliqué par-dessus le mode actif (voir modeToMcconf) ; partagé par le tableau de bord et l'écran Cross.
import { $, $$, setText, confirmDialog } from './dom.js';

export const POWER_MIN = 10;

export function initRide(app) {
  const { store } = app;
  const power = $('#ridePower');
  const regen = $('#rideRegen');

  /** Modifie le réglage rapide ; l'illimité demande une confirmation. */
  app.setRide = async (patch) => {
    const ride = store.settings.ride;
    if (patch.unlimited && !ride.unlimited) {
      const ok = await confirmDialog({
        title: 'Passer en illimité ?',
        text: "Toutes les limites sont retirées : vitesse, puissance et accélération maximales du contrôleur. Réservé aux terrains privés, jamais sur la voie publique.",
        okLabel: '∞ Illimité', danger: true,
      });
      if (!ok) return false;
    }
    for (const [k, v] of Object.entries(patch)) {
      let value = v;
      if (k === 'power') value = Math.max(POWER_MIN, Math.min(100, Math.round(v / 5) * 5));
      if (k === 'regen') value = Math.max(0, Math.min(100, Math.round(v / 10) * 10));
      if (ride[k] !== value) store.set(`ride.${k}`, value);
    }
    return true;
  };

  function render() {
    const r = store.settings.ride;
    power.value = r.power;
    regen.value = r.regen;
    setText($('#ridePowerVal'), r.unlimited ? '∞' : `${r.power} %`);
    setText($('#rideRegenVal'), `${r.regen} %`);
    power.disabled = r.unlimited || store.locked;
    $$('[data-ride="power"]').forEach((b) => { b.disabled = r.unlimited || store.locked; });
    const btn = $('#btnUnlimited');
    btn.classList.toggle('on', r.unlimited);
    btn.disabled = store.locked;
    setText($('#unlimitedLabel'), r.unlimited ? 'Illimité activé · toucher pour revenir' : 'Illimité');
    document.body.classList.toggle('unlimited', r.unlimited && !store.locked);
  }

  power.addEventListener('input', () => setText($('#ridePowerVal'), `${power.value} %`));
  power.addEventListener('change', () => app.setRide({ power: Number(power.value) }));
  regen.addEventListener('input', () => setText($('#rideRegenVal'), `${regen.value} %`));
  regen.addEventListener('change', () => app.setRide({ regen: Number(regen.value) }));
  $$('.ride-step').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.ride;
    app.setRide({ [k]: store.settings.ride[k] + Number(b.dataset.step) });
  }));
  $('#btnUnlimited').addEventListener('click', () => app.setRide({ unlimited: !store.settings.ride.unlimited }));

  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || w === 'locked' || w.startsWith('settings.ride')) render();
  });
  render();
}

/** Message affiché (et annoncé) quand le réglage rapide change. */
export function rideMessage(ride, what) {
  if (what === 'unlimited') return ride.unlimited ? 'Illimité : toutes les limites retirées' : 'Limites du mode rétablies';
  if (what === 'regen') return `Frein régénératif ${ride.regen} %`;
  return `Puissance ${ride.power} %`;
}

