// Service worker : l'appli fonctionne hors ligne (utile en balade sans réseau).
// Changer VERSION force le rechargement complet du cache chez tous les utilisateurs.
const VERSION = 'custom-vesc-fcc534b';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './js/app.js',
  './js/alerts.js',
  './js/battery.js',
  './js/gps.js',
  './js/modes.js',
  './js/store.js',
  './js/telemetry.js',
  './js/trip.js',
  './js/units.js',
  './js/ui/chart.js',
  './js/ui/dashboard.js',
  './js/ui/dom.js',
  './js/ui/gauge.js',
  './js/ui/live.js',
  './js/ui/modes.js',
  './js/ui/settings.js',
  './js/ui/blescan.js',
  './js/ui/ride.js',
  './js/ui/cross.js',
  './js/ui/kiosk.js',
  './js/ui/alarm.js',
  './js/ui/perf.js',
  './js/perf.js',
  './js/voice.js',
  './js/motion.js',
  './js/charge.js',
  './js/ui/charge.js',
  './js/ui/systeme.js',
  './js/ui/energy.js',
  './js/ui/insights.js',
  './js/ui/ride-extras.js',
  './js/ui/look.js', './js/ui/setup.js', './js/setup.js',
  './js/stats.js',
  './js/ui/backup.js',
  './js/ui/buttons.js',
  './js/ui/ambient.js',
  './js/ui/tools.js',
  './js/ui/trips.js',
  './js/vesc/buffer.js',
  './js/vesc/client.js',
  './js/vesc/commands.js',
  './js/vesc/faults.js',
  './js/vesc/packet.js',
  './js/vesc/transports/ble.js',
  './js/vesc/transports/demo.js',
  './js/vesc/transports/native-ble.js',
  './js/vesc/transports/serial.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

// Cache d'abord (démarrage instantané, hors ligne) puis mise à jour en arrière-plan :
// la version suivante est utilisée au prochain lancement.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    if (hit) {
      event.waitUntil(network);
      return hit;
    }
    return (await network) || (await cache.match('./index.html')) || Response.error();
  }));
});
