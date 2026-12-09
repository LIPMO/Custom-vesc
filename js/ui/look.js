// Interface : couleur d'accent, taille des chiffres, thème au lever / coucher du soleil,
// double tape sur la vitesse pour changer d'écran de conduite, résumé du jour sur le tableau
// de bord, vérification des mises à jour de l'application.
import { $, esc, toast } from './dom.js';
import { tripsDb } from '../store.js';
import { isNight, todaySummary, savings, newerVersion } from '../stats.js';
import { fmt, fmtDuration, toDist, distUnit } from '../units.js';

export const ACCENTS = {
  '': { label: 'Turquoise (par défaut)' },
  blue: { label: 'Bleu', dark: '#4da3ff', light: '#1f6fd1', ink: '#ffffff' },
  green: { label: 'Vert', dark: '#3ee08a', light: '#15924f', ink: '#03210f' },
  orange: { label: 'Orange', dark: '#ff9a3c', light: '#d4660a', ink: '#2a1300' },
  red: { label: 'Rouge', dark: '#ff5c6c', light: '#d42c3e', ink: '#ffffff' },
  violet: { label: 'Violet', dark: '#a78bfa', light: '#6d4fd6', ink: '#ffffff' },
  pink: { label: 'Rose', dark: '#ff6fb5', light: '#cc2f7f', ink: '#ffffff' },
  yellow: { label: 'Jaune', dark: '#ffd23f', light: '#b88a00', ink: '#241a00' },
};

const STYLES = ['cross', 'minimal', 'classic'];
const STYLE_NAMES = { cross: 'Cross', minimal: 'Minimal', classic: 'Classique' };
const REPO = 'LIPMO/Custom-vesc';

export function initLook(app, { appVersion, native } = {}) {
  const { store, telemetry, gps } = app;

  // ------------------------------------------------------------ Couleur d'accent et chiffres
  function applyLook() {
    const l = store.settings.look;
    const root = document.documentElement;
    const a = ACCENTS[l.accent];
    const theme = root.dataset.theme || 'dark';
    if (a?.dark) {
      root.style.setProperty('--accent', theme === 'light' ? a.light : a.dark);
      root.style.setProperty('--accent-ink', theme === 'light' ? '#ffffff' : a.ink);
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-ink');
    }
    document.body.dataset.digits = l.digits || 'normal';
    $('#todayCard').hidden = !l.today || !todayHasData;
  }
  // Le thème change (soleil, capteur…) : la couleur suit
  new MutationObserver(applyLook).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ------------------------------------------------------------ Thème au lever / coucher du soleil
  app.sunTheme = () => {
    const pos = gps.last || store.data.parking;
    return isNight(Date.now(), pos) ? 'dark' : 'light';
  };
  setInterval(() => { if (store.settings.display.theme === 'sun') app.applyTheme?.(); }, 60000);

  // ------------------------------------------------------------ Double tape : écran suivant
  function nextStyle() {
    if (!store.settings.look.doubleTap) return;
    const cur = store.settings.display.style || 'cross';
    const next = STYLES[(STYLES.indexOf(cur) + 1) % STYLES.length];
    store.set('display.style', next);
    toast({ level: 'info', title: `Écran ${STYLE_NAMES[next]}`, timeout: 1200 });
  }
  for (const sel of ['#xSpeedBox', '.gauge-wrap']) {
    const el = $(sel);
    if (!el) continue;
    let lastUp = 0;
    el.addEventListener('pointerup', (e) => {
      if (!document.body.classList.contains('riding')) return;
      const now = e.timeStamp || performance.now();
      if (now - lastUp < 350) { lastUp = 0; nextStyle(); } else lastUp = now;
    });
  }
  app.nextRideStyle = nextStyle;

  // ------------------------------------------------------------ Résumé du jour
  let todayHasData = false;
  let trips = [];
  async function loadTrips() {
    try { trips = await tripsDb.all(); } catch { trips = []; }
    renderToday();
  }
  function renderToday() {
    const u = store.settings.units;
    const st = telemetry.trip?.stats;
    const d = todaySummary(trips, st ? { km: st.km, whNet: st.whNet, movingS: st.movingS } : null);
    todayHasData = d.km >= 0.05;
    const card = $('#todayCard');
    card.hidden = !store.settings.look.today || !todayHasData;
    if (card.hidden) return;
    const c = store.settings.costs;
    const cost = savings(d.km, d.wh, c).cost;
    $('#todayStats').innerHTML = [
      ['Distance', `${fmt(toDist(d.km, u), 1)} ${distUnit(u)}`],
      ['En route', fmtDuration(d.movingS)],
      ['Énergie', `${fmt(d.wh, 0)} Wh`],
      ['Coût', `${fmt(cost, 2)} ${c.currency}`],
    ].map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
  }
  let lastToday = 0;
  telemetry.addEventListener('sample', () => {
    if (!app.isPage('dashboard') || Date.now() - lastToday < 5000) return;
    lastToday = Date.now();
    renderToday();
  });
  telemetry.addEventListener('trip', loadTrips);

  // ------------------------------------------------------------ Mises à jour de l'application
  async function checkUpdate({ silent = false } = {}) {
    const box = $('#updateInfo');
    if (!silent) box.textContent = 'Recherche…';
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const rel = await r.json();
      localStorage.setItem('customvesc.updateChecked', String(Date.now()));
      const latest = rel.tag_name;
      if (newerVersion(latest, appVersion)) {
        box.innerHTML = `<b>Version ${esc(latest.replace(/^v/, ''))} disponible</b> (vous avez ${esc(appVersion)}).`;
        $('#updateGet').hidden = !native;
        if (silent) {
          toast({
            level: 'info', title: `Mise à jour ${latest.replace(/^v/, '')} disponible`,
            message: native ? 'Touchez pour télécharger la nouvelle version.' : 'Rechargez la page pour l\'obtenir.',
            timeout: 10000, onClick: () => { if (native) location.href = `https://github.com/${REPO}/releases/latest/download/ridedash.apk`; else location.reload(); },
          });
        }
      } else {
        box.textContent = `Vous avez la dernière version (${appVersion}).`;
        $('#updateGet').hidden = true;
      }
    } catch (err) {
      if (!silent) box.textContent = `Vérification impossible (${err.message}). Vérifiez la connexion Internet.`;
    }
  }
  $('#btnUpdateCheck').addEventListener('click', () => checkUpdate());
  // Une fois par jour dans l'application Android (le site web se met à jour tout seul)
  if (native && store.settings.look.updateCheck && appVersion !== '1.0.0') {
    const last = Number(localStorage.getItem('customvesc.updateChecked') || 0);
    if (Date.now() - last > 86400000) setTimeout(() => checkUpdate({ silent: true }), 8000);
  }

  store.addEventListener('change', (e) => {
    const w = e.detail.what;
    if (w === 'all' || w.startsWith('settings.look')) applyLook();
    if (w === 'all' || w.startsWith('settings.look') || w.startsWith('settings.costs') || w.startsWith('settings.units')) renderToday();
  });
  app.events.addEventListener('page', (e) => { if (e.detail === 'dashboard') renderToday(); });
  applyLook();
  loadTrips();
  return { checkUpdate };
}
