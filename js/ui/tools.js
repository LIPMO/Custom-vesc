// Écrans outils : diagnostic, journal des défauts, terminal, test moteur.
import { $, $$, esc, icon, setText, confirmDialog, toast } from './dom.js';
import { faultInfo } from '../vesc/faults.js';
import { fmt, fmtDate, toSpeed, toTemp, tempUnit, speedUnit } from '../units.js';

const RAW_FIELDS = [
  ['tempFet', 'Temp. MOSFET', '°C', 1],
  ['tempMotor', 'Temp. moteur', '°C', 1],
  ['currentMotor', 'Courant moteur', 'A', 2],
  ['currentIn', 'Courant batterie', 'A', 2],
  ['id', 'Courant Id', 'A', 2],
  ['iq', 'Courant Iq', 'A', 2],
  ['duty', 'Rapport cyclique', '', 3],
  ['erpm', 'ERPM', '', 0],
  ['voltage', 'Tension', 'V', 1],
  ['ah', 'Ah consommés', 'Ah', 4],
  ['ahCharged', 'Ah récupérés', 'Ah', 4],
  ['wh', 'Wh consommés', 'Wh', 3],
  ['whCharged', 'Wh récupérés', 'Wh', 3],
  ['tach', 'Tachymètre', '', 0],
  ['tachAbs', 'Tachymètre absolu', '', 0],
  ['fault', 'Code défaut', '', 0],
  ['pidPos', 'Position PID', '°', 2],
  ['controllerId', 'ID contrôleur', '', 0],
  ['vd', 'Tension Vd', 'V', 2],
  ['vq', 'Tension Vq', 'V', 2],
];

export function initTools(app) {
  initDiag(app);
  initFaults(app);
  initTerminal(app);
  initMotorTest(app);
}

// ------------------------------------------------------------ Diagnostic
function initDiag(app) {
  const { client, telemetry, store } = app;

  function kv(rows) {
    return rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  }

  function renderFw() {
    const fw = app.fw;
    if (!app.connected) {
      $('#diagFw').innerHTML = kv([['État', 'Non connecté']]);
      return;
    }
    $('#diagFw').innerHTML = kv([
      ['Firmware', fw ? `${fw.version}${fw.testVersion ? ` (test ${fw.testVersion})` : ''}` : '–'],
      ['Matériel', fw?.hwName || '–'],
      ['Type', fw?.hwTypeName || 'VESC'],
      ['UUID', fw?.uuid || '–'],
      ['ID contrôleur', client.localControllerId ?? '–'],
      ['Appairage BLE', fw?.pairingDone == null ? '–' : fw.pairingDone ? 'Oui' : 'Non'],
    ]);
  }

  function renderLink() {
    const s = client.stats;
    $('#diagLink').innerHTML = kv([
      ['Connexion', app.connected ? `${app.transportName} (${{ ble: 'Bluetooth', usb: 'USB', demo: 'démo' }[client.transport?.kind] || '–'})` : 'Aucune'],
      ['Rafraîchissement', app.connected ? `${fmt(telemetry.rate, 1)} Hz (cible ${store.settings.telemetry.rateHz} Hz)` : '–'],
      ['Latence', app.connected ? `${fmt(telemetry.latency, 0)} ms` : '–'],
      ['Paquets envoyés / reçus', `${s.tx} / ${s.rx}`],
      ['Octets envoyés / reçus', `${s.txBytes} / ${s.rxBytes}`],
      ['Sans réponse', String(s.timeouts)],
      ['Erreurs CRC', String(client.crcErrors)],
    ]);
  }

  function renderRaw(v) {
    const rows = RAW_FIELDS.filter(([k]) => v[k] !== undefined).map(([k, label, unit, d]) => {
      const val = k === 'fault' ? `${v[k]} – ${faultInfo(v[k]).label}` : `${fmt(v[k], d)}${unit ? ` ${unit}` : ''}`;
      return `<span>${esc(label)}</span><span>${esc(val)}</span>`;
    });
    if (v.tempMos) rows.push(`<span>Temp. MOSFET 1/2/3</span><span>${v.tempMos.map((t) => fmt(t, 1)).join(' / ')} °C</span>`);
    if (v.status !== undefined) rows.push(`<span>Timeout / kill switch</span><span>${v.timeout ? 'oui' : 'non'} / ${v.killSwitch ? 'oui' : 'non'}</span>`);
    $('#diagRaw').innerHTML = rows.join('');
  }

  function renderCan() {
    const ids = store.settings.telemetry.canIds;
    const u = store.settings.units;
    if (!ids.length) {
      $('#canList').innerHTML = '';
      return;
    }
    $('#canList').innerHTML = `<div class="list">${ids.map((id) => {
      const v = telemetry.can.get(id);
      const detail = v
        ? `${fmt(toTemp(v.tempFet, u), 0)} ${tempUnit(u)} · ${fmt(v.currentMotor, 1)} A · ${fmt(v.voltage, 1)} V${v.fault ? ` · ⚠ ${faultInfo(v.fault).label}` : ''}`
        : (store.settings.telemetry.canPoll ? 'en attente…' : 'interrogation désactivée');
      return `<div class="can-node"><b>Contrôleur CAN ${id}</b><span class="muted">${esc(detail)}</span></div>`;
    }).join('')}</div>`;
  }

  $('#btnScanCan').addEventListener('click', () => app.scanCan());

  $('#btnReboot').addEventListener('click', async () => {
    if (!app.connected) return toast({ level: 'warn', title: 'Non connecté' });
    const ok = await confirmDialog({
      title: 'Redémarrer le contrôleur ?',
      text: 'Le moteur sera coupé pendant quelques secondes. Ne le faites jamais en roulant.',
      okLabel: 'Redémarrer', danger: true,
    });
    if (!ok) return;
    try {
      await client.reboot();
      toast({ level: 'info', title: 'Redémarrage demandé', message: 'La liaison peut être coupée quelques secondes.' });
    } catch (err) {
      toast({ level: 'danger', title: 'Échec', message: err.message });
    }
  });

  let last = 0;
  telemetry.addEventListener('sample', (e) => {
    if (!app.isPage('diag') || Date.now() - last < 400) return;
    last = Date.now();
    renderFw();
    renderRaw(e.detail.raw);
    renderLink();
    renderCan();
  });
  app.events.addEventListener('fw', renderFw);
  app.events.addEventListener('connection', () => { renderFw(); renderLink(); });
  app.events.addEventListener('can', renderCan);
  app.events.addEventListener('page', (e) => {
    if (e.detail !== 'diag') return;
    renderFw();
    renderLink();
    renderCan();
    if (telemetry.last) renderRaw(telemetry.last.raw);
    else $('#diagRaw').innerHTML = '<span>Aucune donnée</span><span></span>';
  });
}

// ------------------------------------------------------------ Défauts
function initFaults(app) {
  const { store, telemetry } = app;

  function renderList() {
    const u = store.settings.units;
    const log = store.faultLog;
    const badge = $('#faultCount');
    badge.hidden = !log.length;
    badge.textContent = log.length > 99 ? '99+' : String(log.length);
    if (!log.length) {
      $('#faultList').innerHTML = '<div class="empty">Aucun défaut enregistré. 👍</div>';
      return;
    }
    $('#faultList').innerHTML = log.map((f) => {
      const info = faultInfo(f.code);
      const ctx = `${fmt(toSpeed(Math.abs(f.speed), u), 0)} ${speedUnit(u)} · ${fmt(f.voltage, 1)} V · ${fmt(f.current, 1)} A · ${fmt(toTemp(f.tempFet, u), 0)}/${fmt(toTemp(f.tempMotor, u), 0)} ${tempUnit(u)}`;
      return `<div class="list-item fault-item">
        <span class="li-icon">${icon('alert')}</span>
        <span class="li-main"><b>${esc(info.label)}${f.controller && f.controller !== 'local' ? ` (${esc(f.controller.replace('can', 'CAN '))})` : ''}</b>
        <small>${esc(fmtDate(f.t))} · ${esc(ctx)}</small>
        ${info.help ? `<small>${esc(info.help)}</small>` : ''}
        <small class="muted">${esc(info.name)}</small></span>
      </div>`;
    }).join('');
  }

  let lastCode = -1;
  function renderNow(s) {
    const box = $('#faultNow');
    const text = $('#faultNowText');
    if (!app.connected || !s) {
      box.classList.remove('has-fault');
      setText(text, 'Non connecté');
      lastCode = -1;
      return;
    }
    if (s.fault === lastCode) return;
    lastCode = s.fault;
    box.classList.toggle('has-fault', s.fault !== 0);
    setText(text, s.fault ? `${faultInfo(s.fault).label} — ${faultInfo(s.fault).help}` : 'Aucun défaut actif ✓');
  }

  $('#btnClearFaults').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Effacer le journal des défauts ?', okLabel: 'Effacer', danger: true });
    if (ok) store.clearFaultLog();
  });

  telemetry.addEventListener('sample', (e) => renderNow(e.detail));
  app.events.addEventListener('connection', () => renderNow(null));
  store.addEventListener('change', (e) => { if (['faultLog', 'all'].includes(e.detail.what) || e.detail.what.startsWith('settings.units')) renderList(); });
  renderList();
  renderNow(null);
}

// ------------------------------------------------------------ Terminal
function initTerminal(app) {
  const { client } = app;
  const out = $('#termOut');
  const input = $('#termCmd');
  const history = [];
  let hIndex = -1;

  function append(text, cls = '') {
    const span = document.createElement('span');
    if (cls) span.className = cls;
    span.textContent = text.endsWith('\n') ? text : `${text}\n`;
    out.appendChild(span);
    while (out.childNodes.length > 600) out.firstChild.remove();
    out.scrollTop = out.scrollHeight;
  }

  async function run(cmd) {
    cmd = cmd.trim();
    if (!cmd) return;
    history.unshift(cmd);
    hIndex = -1;
    append(`> ${cmd}`, 'cmd');
    if (!app.connected) {
      append('Non connecté.', 'sys');
      return;
    }
    try {
      await client.terminal(cmd);
    } catch (err) {
      append(`Erreur : ${err.message}`, 'sys');
    }
  }

  client.addEventListener('print', (e) => append(e.detail));

  $('#termForm').addEventListener('submit', (e) => {
    e.preventDefault();
    run(input.value);
    input.value = '';
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && history.length) {
      hIndex = Math.min(history.length - 1, hIndex + 1);
      input.value = history[hIndex];
      e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      hIndex = Math.max(-1, hIndex - 1);
      input.value = hIndex < 0 ? '' : history[hIndex];
      e.preventDefault();
    }
  });
  $('#termQuick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (b) run(b.dataset.cmd);
  });
  $('#termClear').addEventListener('click', () => { out.innerHTML = ''; });
  append('Terminal VESC. Tapez « help » pour la liste des commandes du firmware.', 'sys');
}

// ------------------------------------------------------------ Test moteur
function initMotorTest(app) {
  const { client, telemetry, store } = app;
  const arm = $('#motorArm');
  const hold = $('#motorHold');
  const cur = $('#motorCur');
  const controls = $('#motorControls');
  let dir = 1;
  let timer = null;

  function sync() {
    const ready = arm.checked && app.connected;
    controls.classList.toggle('disabled', !arm.checked);
    hold.disabled = !ready;
    hold.textContent = !app.connected ? 'Connectez un contrôleur' : 'Maintenir pour faire tourner';
  }

  cur.addEventListener('input', () => setText($('#motorCurVal'), cur.value));
  $('#motorDir').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dir]');
    if (!b) return;
    dir = Number(b.dataset.dir);
    $$('#motorDir button').forEach((x) => x.classList.toggle('active', x === b));
  });
  arm.addEventListener('change', sync);

  function start(e) {
    if (hold.disabled || timer) return;
    e.preventDefault();
    hold.setPointerCapture?.(e.pointerId);
    hold.classList.add('holding');
    const send = () => client.setCurrent(dir * Number(cur.value)).catch(stop);
    send();
    timer = setInterval(send, 100);
  }

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    hold.classList.remove('holding');
    if (app.connected) client.setCurrent(0).catch(() => {});
  }

  hold.addEventListener('pointerdown', start);
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) hold.addEventListener(ev, stop);
  hold.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', stop);
  window.addEventListener('blur', stop);
  app.events.addEventListener('page', (e) => { if (e.detail !== 'motor') { stop(); arm.checked = false; sync(); } });
  app.events.addEventListener('connection', () => { stop(); sync(); });

  telemetry.addEventListener('sample', (e) => {
    if (!app.isPage('motor')) return;
    const s = e.detail;
    const u = store.settings.units;
    setText($('#mSpeed'), fmt(Math.abs(toSpeed(s.speed, u)), 1));
    setText($('#mErpm'), fmt(s.erpm, 0));
    setText($('#mCur'), fmt(s.currentMotor, 1));
  });
  sync();
}
