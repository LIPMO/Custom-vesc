// Écran « Modes » : liste, activation, éditeur.
import { $, esc, icon, confirmDialog } from './dom.js';
import { MODE_COLORS } from '../store.js';
import { describeMode, newModeId } from '../modes.js';
import { fmt, toSpeed, fromSpeed, speedUnit } from '../units.js';

export function initModes(app) {
  const { store } = app;
  const list = $('#modeList');
  const dlg = $('#modeDialog');
  const form = $('#modeForm');
  let editing = null;
  let color = MODE_COLORS[0];

  function render() {
    const u = store.settings.units;
    list.innerHTML = store.modes.map((m) => {
      const active = m.id === store.activeModeId;
      const pending = m.id === app.pendingModeId;
      const speed = m.speedMax ? fmt(toSpeed(m.speedMax, u), 0) : '∞';
      return `<div class="mode-card${active ? ' active' : ''}${pending ? ' pending' : ''}" data-id="${esc(m.id)}" style="--c:${esc(m.color)}" role="button" tabindex="0">
        <div class="mc-main">
          <b>${esc(m.name)}${active ? `<span class="tag">${store.locked ? 'Verrouillé' : 'Actif'}</span>` : ''}${pending ? '<span class="spinner" style="width:14px;height:14px;color:var(--c)"></span>' : ''}</b>
          <small>${esc(describeMode(m, u))}</small>
        </div>
        <div class="mc-speed">${speed}<small>${speedUnit(u)}</small></div>
        <button class="icon-btn" data-edit aria-label="Modifier ${esc(m.name)}">${icon('edit')}</button>
      </div>`;
    }).join('');
  }

  list.addEventListener('click', (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    if (e.target.closest('[data-edit]')) openEditor(store.modes.find((m) => m.id === card.dataset.id));
    else app.applyMode(card.dataset.id);
  });
  list.addEventListener('keydown', (e) => {
    const card = e.target.closest('.mode-card');
    if (card && (e.key === 'Enter' || e.key === ' ') && e.target === card) {
      e.preventDefault();
      app.applyMode(card.dataset.id);
    }
  });

  // ------------------------------------------------------------ Éditeur
  const f = (name) => form.elements[name];

  function link(rangeName, numName) {
    f(rangeName).addEventListener('input', () => { f(numName).value = f(rangeName).value; });
    f(numName).addEventListener('input', () => { f(rangeName).value = f(numName).value; });
  }
  link('speedMaxRange', 'speedMax');
  link('speedRevRange', 'speedRev');
  link('accelRange', 'accel');
  link('brakeRange', 'brake');
  link('wattMaxRange', 'wattMax');
  link('dutyMaxRange', 'dutyMax');

  function syncDisabled() {
    f('speedMaxRange').closest('.range-row').classList.toggle('disabled', f('noSpeedLimit').checked);
    $('#revRow').classList.toggle('disabled', f('sameRev').checked);
    f('wattMaxRange').closest('.range-row').classList.toggle('disabled', f('noWattLimit').checked);
    $('#battFields').style.opacity = f('battEnabled').checked ? '' : '0.4';
    for (const el of $('#battFields').querySelectorAll('input')) el.disabled = !f('battEnabled').checked;
  }
  for (const n of ['noSpeedLimit', 'sameRev', 'noWattLimit', 'battEnabled']) f(n).addEventListener('change', syncDisabled);

  function renderSwatches() {
    $('#modeColors').innerHTML = MODE_COLORS.map((c) => `<button type="button" style="--c:${c}" data-color="${c}" class="${c === color ? 'on' : ''}" aria-label="Couleur ${c}"></button>`).join('');
  }
  $('#modeColors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    color = b.dataset.color;
    renderSwatches();
  });

  function openEditor(mode) {
    const u = store.settings.units;
    const isNew = !mode;
    editing = mode ? structuredClone(mode) : {
      id: newModeId(), name: 'Nouveau mode', color: MODE_COLORS[(store.modes.length + 2) % MODE_COLORS.length],
      speedMax: 20, speedRev: null, accel: 70, brake: 100, wattMax: null, dutyMax: 95,
      battery: { enabled: false, max: 30, regen: 10 },
    };
    color = editing.color;
    $('#modeDialogTitle').textContent = isNew ? 'Nouveau mode' : 'Modifier le mode';
    $('#modeDelete').hidden = isNew || store.modes.length <= 1;

    const maxSpeed = Math.round(toSpeed(100, u));
    f('speedMaxRange').max = maxSpeed;
    f('speedRevRange').max = Math.round(toSpeed(60, u));
    f('name').value = editing.name;
    f('noSpeedLimit').checked = !editing.speedMax;
    const sp = Math.round(toSpeed(editing.speedMax || 25, u));
    f('speedMax').value = sp;
    f('speedMaxRange').value = sp;
    f('sameRev').checked = editing.speedRev == null;
    const rev = Math.round(toSpeed(editing.speedRev ?? Math.min(editing.speedMax || 15, 15), u));
    f('speedRev').value = rev;
    f('speedRevRange').value = rev;
    f('accel').value = editing.accel;
    f('accelRange').value = editing.accel;
    f('brake').value = editing.brake;
    f('brakeRange').value = editing.brake;
    f('noWattLimit').checked = !editing.wattMax;
    f('wattMax').value = editing.wattMax || 1000;
    f('wattMaxRange').value = editing.wattMax || 1000;
    f('dutyMax').value = editing.dutyMax ?? 95;
    f('dutyMaxRange').value = editing.dutyMax ?? 95;
    f('battEnabled').checked = !!editing.battery?.enabled;
    f('battMax').value = editing.battery?.max ?? 30;
    f('battRegen').value = editing.battery?.regen ?? 10;
    form.querySelector('details.advanced').open = !!editing.battery?.enabled || (editing.dutyMax ?? 95) !== 95;
    renderSwatches();
    syncDisabled();
    dlg.showModal();
  }

  const num = (name, def) => {
    const v = parseFloat(f(name).value);
    return Number.isFinite(v) ? v : def;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = store.settings.units;
    const mode = {
      ...editing,
      name: f('name').value.trim() || 'Mode',
      color,
      speedMax: f('noSpeedLimit').checked ? null : Math.round(fromSpeed(clamp(num('speedMax', 25), 1, 300), u) * 10) / 10,
      speedRev: f('sameRev').checked ? null : Math.round(fromSpeed(clamp(num('speedRev', 10), 1, 300), u) * 10) / 10,
      accel: clamp(Math.round(num('accel', 100)), 0, 100),
      brake: clamp(Math.round(num('brake', 100)), 0, 100),
      wattMax: f('noWattLimit').checked ? null : clamp(Math.round(num('wattMax', 1000)), 50, 100000),
      dutyMax: clamp(Math.round(num('dutyMax', 95)), 10, 95),
      battery: {
        enabled: f('battEnabled').checked,
        max: clamp(num('battMax', 30), 1, 500),
        regen: clamp(num('battRegen', 10), 0, 200),
      },
    };
    store.saveMode(mode);
    dlg.close();
    if (mode.id === store.activeModeId && app.connected && !store.locked) await app.applyMode(mode.id, { force: true });
  });

  $('#modeDelete').addEventListener('click', async () => {
    if (!editing) return;
    dlg.close();
    const ok = await confirmDialog({ title: `Supprimer « ${editing.name} » ?`, okLabel: 'Supprimer', danger: true });
    if (ok) store.deleteMode(editing.id);
  });

  $('#btnAddMode').addEventListener('click', () => openEditor(null));
  $('#btnLockModes').addEventListener('click', () => app.toggleLock());
  $('#btnResetModes').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Restaurer les modes par défaut ?', text: 'Vos modes personnalisés seront supprimés.', okLabel: 'Restaurer', danger: true });
    if (ok) store.resetModes();
  });

  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (['modes', 'activeMode', 'locked', 'all'].includes(w) || w.startsWith('settings.units')) render();
  });
  app.events.addEventListener('pending', render);
  render();
}
