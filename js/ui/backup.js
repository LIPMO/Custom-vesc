// Sauvegarde de la configuration du contrôleur : copie exacte de la configuration moteur
// (et des applis) lue dans le VESC, pour revenir en arrière si un réglage tourne mal.
import { $, esc, icon, confirmDialog, download, readJsonFile, stamp, toast } from './dom.js';
import { confSignature } from '../vesc/commands.js';
import { fmtDate } from '../units.js';

const AUTO_EVERY_MS = 30 * 24 * 3600 * 1000; // une copie automatique par contrôleur et par mois

export function toBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(str) {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

/** Une sauvegarde importée est-elle exploitable ? */
export function validBackup(b) {
  return !!b && typeof b.mc === 'string' && Number.isFinite(b.mcSig) && Number.isFinite(b.date)
    && confSignature(fromBase64(b.mc)) === b.mcSig;
}

export function initBackup(app) {
  const { store, client, telemetry } = app;
  let busy = false;

  const sameController = (b) => !!b.uuid && !!app.fw?.uuid && b.uuid === app.fw.uuid;

  function setBusy(v, text = '') {
    busy = v;
    const st = $('#backupStatus');
    st.hidden = !text;
    st.textContent = text;
    render();
  }

  async function read(reason) {
    const mc = await client.getConfRaw('mc');
    let appConf = null;
    try { appConf = await client.getConfRaw('app'); } catch { /* firmware sans configuration d'applis */ }
    return {
      id: `bk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: Date.now(),
      reason,
      fw: app.fw?.version || '',
      hw: app.fw?.hwName || '',
      uuid: app.fw?.uuid || '',
      mc: toBase64(mc),
      mcSig: confSignature(mc),
      app: appConf ? toBase64(appConf) : null,
      appSig: appConf ? confSignature(appConf) : null,
    };
  }

  async function backup(reason = 'Manuelle', { silent = false } = {}) {
    if (!app.connected) {
      if (!silent) toast({ level: 'warn', title: 'Connectez le contrôleur', message: 'La configuration est lue dans le VESC.' });
      return null;
    }
    if (busy) return null;
    setBusy(true, silent ? '' : 'Lecture de la configuration…');
    try {
      const b = await read(reason);
      store.addMcBackup(b);
      if (!silent) toast({ level: 'ok', title: 'Configuration sauvegardée', message: `${b.hw || 'Contrôleur'} · firmware ${b.fw || '?'}` });
      return b;
    } catch (err) {
      if (!silent) toast({ level: 'danger', title: 'Sauvegarde impossible', message: err.message });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function restore(b) {
    if (!app.connected) return toast({ level: 'warn', title: 'Connectez le contrôleur' });
    if (Math.abs(telemetry.last?.speed ?? 0) > 1) return toast({ level: 'warn', title: "Arrêtez-vous d'abord", message: 'La restauration se fait à l\'arrêt.' });
    if (busy) return;
    const other = b.uuid && app.fw?.uuid && !sameController(b);
    const ok = await confirmDialog({
      title: 'Restaurer cette configuration ?',
      text: `Sauvegarde du ${fmtDate(b.date)}${b.hw ? ` (${b.hw})` : ''}. Le contrôleur réécrit sa mémoire : restez à l'arrêt.`
        + (other ? ' Attention : elle vient d\'un autre contrôleur. Seule la configuration moteur sera restaurée.' : '')
        + ' Une copie de la configuration actuelle est faite avant.',
      okLabel: 'Restaurer', danger: true,
    });
    if (!ok) return;
    setBusy(true, 'Vérification du firmware…');
    try {
      const current = await read('Avant restauration');
      if (current.mcSig !== b.mcSig) {
        throw new Error('Cette sauvegarde vient d\'une autre version du firmware : restauration annulée pour protéger le contrôleur.');
      }
      store.addMcBackup(current);
      setBusy(true, 'Écriture de la configuration moteur…');
      await client.setConfRaw('mc', fromBase64(b.mc));
      let appNote = '';
      if (b.app && !other) {
        if (b.appSig === current.appSig) {
          setBusy(true, 'Écriture de la configuration des applis…');
          await client.setConfRaw('app', fromBase64(b.app));
        } else appNote = ' La configuration des applis (accélérateur, UART) n\'a pas été touchée : firmware différent.';
      }
      toast({ level: 'ok', title: 'Configuration restaurée', message: `Le contrôleur est revenu à l'état du ${fmtDate(b.date)}.${appNote}`, timeout: 6000 });
      // La configuration complète remplace les limites temporaires : on réapplique le mode et le verrou
      await app.reapplyMode?.();
    } catch (err) {
      toast({ level: 'danger', title: 'Restauration impossible', message: err.message, timeout: 8000 });
    } finally {
      setBusy(false);
    }
  }

  /** À la connexion : copie automatique si ce contrôleur n'a pas de sauvegarde récente. */
  app.autoBackup = async () => {
    if (!store.settings.backup.auto || !app.connected || !app.fw) return;
    const key = app.fw.uuid || app.fw.hwName;
    const recent = store.mcBackups.some((b) => (b.uuid || b.hw) === key && Date.now() - b.date < AUTO_EVERY_MS);
    if (recent) return;
    const b = await backup('Automatique', { silent: true });
    if (b) toast({ level: 'info', title: 'Configuration du contrôleur sauvegardée', message: 'Plus → Sauvegarde config pour la restaurer.', timeout: 3000 });
  };
  app.backupConfig = backup;

  function render() {
    $('#btnBackupNow').disabled = busy || !app.connected;
    const list = $('#backupList');
    const items = store.mcBackups;
    if (!items.length) {
      list.innerHTML = '<div class="empty">Aucune sauvegarde.<br>Connectez le contrôleur puis touchez « Sauvegarder maintenant ».</div>';
      return;
    }
    list.innerHTML = items.map((b) => {
      const mine = sameController(b);
      const kb = Math.round(((b.mc.length + (b.app?.length || 0)) * 3) / 4 / 100) / 10;
      return `<div class="list-item backup-item" data-id="${esc(b.id)}">
        <span class="li-icon">${icon(mine ? 'check' : 'cpu')}</span>
        <span class="li-main"><b>${esc(fmtDate(b.date))}</b>
          <small>${esc(b.reason || '')} · ${esc(b.hw || 'Contrôleur')} · fw ${esc(b.fw || '?')} · ${kb} ko${b.app ? '' : ' · moteur seul'}</small></span>
        <span class="backup-actions">
          <button class="btn small" data-act="restore" ${busy || !app.connected ? 'disabled' : ''}>Restaurer</button>
          <button class="icon-btn" data-act="export" aria-label="Exporter">${icon('download')}</button>
          <button class="icon-btn" data-act="delete" aria-label="Supprimer">${icon('trash')}</button>
        </span>
      </div>`;
    }).join('');
  }

  $('#backupList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const item = e.target.closest('[data-id]');
    if (!btn || !item) return;
    const b = store.mcBackups.find((x) => x.id === item.dataset.id);
    if (!b) return;
    if (btn.dataset.act === 'restore') restore(b);
    if (btn.dataset.act === 'export') {
      download(`ridedash-config-${(b.hw || 'vesc').replace(/[^\w-]+/g, '_')}-${stamp(b.date)}.json`, JSON.stringify({ app: 'ridedash-config', version: 1, ...b }), 'application/json');
    }
    if (btn.dataset.act === 'delete') {
      if (await confirmDialog({ title: 'Supprimer cette sauvegarde ?', okLabel: 'Supprimer', danger: true })) store.deleteMcBackup(b.id);
    }
  });

  $('#btnBackupNow').addEventListener('click', () => backup('Manuelle'));
  $('#backupImport').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = await readJsonFile(file);
      if (!validBackup(data)) throw new Error("Ce fichier n'est pas une sauvegarde de configuration RideDash");
      const { app: _tag, version: _v, ...b } = data;
      store.addMcBackup({ ...b, id: `bk-${Date.now()}`, reason: `Importée (${b.reason || 'fichier'})` });
      toast({ level: 'ok', title: 'Sauvegarde importée' });
    } catch (err) {
      toast({ level: 'danger', title: 'Import impossible', message: err.message });
    }
  });

  store.addEventListener('change', (e) => { if (e.detail.what === 'mcBackups' || e.detail.what === 'all') render(); });
  app.events.addEventListener('connection', render);
  app.events.addEventListener('fw', render);
  render();
}
