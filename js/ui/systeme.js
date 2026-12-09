// Module Magisk « RideDash Système » vu depuis l'appli : redémarrages imprévus (plantages du
// noyau), état de la batterie et du processeur, réglages anti-plantage.
// Échange par fichiers (voir systeme/gardien.sh) : l'appli écrit « config », le module
// remplit « etat.json » et « rapport.txt » toutes les 30 secondes.
import { $, setText, toast } from './dom.js';

/** Cause d'un redémarrage, en clair. */
export function causeText(raison = '', detail = '') {
  const r = `${raison} ${detail}`.toLowerCase();
  if (/bootloop|boucle/.test(r)) return 'Boucle de démarrage (Android n\'a pas fini de démarrer)';
  if (/panic|unable to handle|internal error|bug:|oops|fatal exception|serror/.test(r)) return 'Plantage du noyau (kernel panic)';
  if (/watchdog|wdog|wdt|bark|bite/.test(r)) return 'Téléphone figé, redémarré par le chien de garde';
  if (/thermal|overheat/.test(r)) return 'Surchauffe';
  if (/battery|undervolt|brownout|power_?off,?low/.test(r)) return 'Batterie vide ou chute de tension';
  if (/hw_reset|hard_reset|abnormal|crash/.test(r)) return 'Redémarrage matériel imprévu';
  if (/userrequested|shell|reboot,?$|^reboot|recovery|bootloader|cold/.test(r.trim())) return 'Redémarrage normal';
  return raison || 'Inconnue';
}

/** Texte « clé=valeur » lu par le gardien du module. */
export function configText(s) {
  return [
    `stabilite=${s.stabilite ? 1 : 0}`,
    `relance=${s.relance ? 1 : 0}`,
    `charge_max=${Number(s.chargeMax) || 0}`,
    `temp_max=${Number(s.tempMax) || 0}`,
    `ecran_eteint=${s.couperEcran === false ? 1 : 0}`,
  ].join('\n') + '\n';
}

export function parseEtat(text) {
  if (!text || !text.trim()) return null;
  try {
    const e = JSON.parse(text);
    return e && typeof e === 'object' && e.module ? e : null;
  } catch {
    return null;
  }
}

const dateText = (t) => new Date(t * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ghz = (khz) => `${(khz / 1e6).toFixed(1).replace('.', ',')} GHz`;
const CHARGE = { normale: 'normale', limite: 'en pause (limite atteinte)', chaud: 'coupée (batterie chaude)' };

export function initSysteme(app, native) {
  const { store } = app;
  const ns = native?.systeme;
  if (!ns) return;
  let etat = null;
  let rapport = '';

  async function pushConfig() {
    await ns.setConfig(configText(store.settings.systeme));
  }

  function render() {
    $('#sysAbsent').hidden = !!etat;
    $('#sysPresent').hidden = !etat;
    if (!etat) return;
    const b = etat.batterie || {};
    const rows = [
      ['Module', `${etat.module}${etat.lineage ? ` · LineageOS ${etat.lineage}` : ''}`],
      ['Démarré', etat.demarrage ? `${dateText(etat.demarrage)} · ${causeText(etat.raison)}` : '–'],
      ['Batterie', b.pct == null ? '–' : `${b.pct} %${b.temp == null ? '' : ` · ${b.temp} °C`} · charge ${CHARGE[b.charge] || b.charge}${b.commande ? '' : ' (pas de commande de charge sur ce téléphone)'}`],
      ['Processeur', etat.cpu?.length ? etat.cpu.map((c) => `gros cœurs limités à ${ghz(c.limite)} (sur ${ghz(c.max)})`).join(', ') : 'pleine vitesse'],
      ['Après un plantage', etat.panic > 0 ? `redémarre tout seul en ${etat.panic} s` : 'reste figé'],
      ['RideDash relancé', `${etat.relances || 0} fois`],
    ];
    const info = $('#sysInfo');
    info.replaceChildren(...rows.map(([k, v]) => {
      const row = document.createElement('div');
      const a = document.createElement('span'); a.textContent = k;
      const b2 = document.createElement('b'); b2.textContent = v;
      row.append(a, b2);
      return row;
    }));
    const list = $('#sysCrashes');
    const crashes = [...(etat.redemarrages || [])].reverse();
    list.replaceChildren(...crashes.map((c) => {
      const li = document.createElement('li');
      const t = document.createElement('b'); t.textContent = `${dateText(c.t)} · ${causeText(c.raison, c.detail)}`;
      li.append(t);
      if (c.detail) { const d = document.createElement('small'); d.textContent = c.detail; li.append(d); }
      return li;
    }));
    setText($('#sysCrashCount'), crashes.length ? `${crashes.length} redémarrage${crashes.length > 1 ? 's' : ''} imprévu${crashes.length > 1 ? 's' : ''} (10 derniers)` : 'Aucun redémarrage imprévu enregistré.');
    $('#btnSysReport').hidden = !rapport.trim();
  }

  async function refresh({ announce = false } = {}) {
    const r = await ns.get();
    etat = parseEtat(r?.etat);
    rapport = r?.rapport || '';
    render();
    if (!etat) return;
    // Nouveau plantage depuis la dernière ouverture : on prévient (le trajet a été repris)
    const last = (etat.redemarrages || []).at(-1);
    const seen = store.settings.systeme.vu || 0;
    if (last && last.t > seen) {
      store.set('systeme.vu', last.t);
      if (announce && seen > 0) {
        toast({ level: 'warn', title: 'Le téléphone a redémarré tout seul', message: `${causeText(last.raison, last.detail)} à ${dateText(last.t)}. Le trajet en cours a été repris. Détails : Plus → Kiosque et écran → Système.`, timeout: 12000 });
      }
    }
  }

  $('#btnSysRefresh')?.addEventListener('click', () => refresh());
  $('#btnSysReport')?.addEventListener('click', async () => {
    try {
      await native.shareFile(`ridedash-plantage-${new Date().toISOString().slice(0, 10)}.txt`, rapport);
    } catch (err) {
      toast({ level: 'error', title: 'Partage impossible', message: err?.message || String(err) });
    }
  });
  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || (w.startsWith('settings.systeme') && w !== 'settings.systeme.vu')) {
      pushConfig();
      if (w !== 'all') toast({ level: 'ok', title: 'Réglage envoyé au module', message: 'Appliqué dans les 30 secondes.' });
    }
  });
  window.addEventListener('hashchange', () => { if (location.hash === '#/kiosk') refresh(); });
  native.onResume?.(() => refresh());

  pushConfig();
  // Le module écrit l'état 30 s après le démarrage : on regarde une première fois, puis un peu plus tard
  refresh({ announce: true });
  setTimeout(() => refresh({ announce: true }), 40000);
  setInterval(() => { if (location.hash === '#/kiosk') refresh(); }, 30000);
}
