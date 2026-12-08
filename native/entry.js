// Pont vers les modules natifs Android (Capacitor), regroupé dans www/js/native.js
// par scripts/build-www.mjs. Il n'est chargé que dans l'APK.
import { Capacitor, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { App } from '@capacitor/app';
import { KeepAwake } from '@capacitor-community/keep-awake';

// Module natif propre à RideDash (android/app/src/main/java/com/ridedash/app/DashboardPlugin.java)
const Dashboard = registerPlugin('Dashboard');

async function shareFile(filename, content) {
  const safe = filename.replace(/[^\w.-]+/g, '_');
  let data;
  let encoding;
  if (content instanceof Blob) {
    const buf = new Uint8Array(await content.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    data = btoa(bin);
  } else {
    data = String(content);
    encoding = Encoding.UTF8;
  }
  const { uri } = await Filesystem.writeFile({ path: safe, data, directory: Directory.Cache, encoding });
  try {
    await Share.share({ title: safe, files: [uri] });
  } catch (err) {
    if (!/cancel/i.test(err?.message || '')) throw err;
  }
}

window.CustomVescNative = {
  platform: Capacitor.getPlatform(),
  BleClient,
  shareFile,
  onBack(handler) { return App.addListener('backButton', handler); },
  onResume(handler) { return App.addListener('resume', handler); },
  async keepAwake(on) {
    try {
      if (on) await KeepAwake.keepAwake();
      else await KeepAwake.allowSleep();
    } catch { /* non disponible */ }
  },
  async fullscreen(on) {
    try {
      if (on) await SystemBars.hide();
      else await SystemBars.show();
    } catch { /* non disponible */ }
  },
  async barsStyle(theme) {
    try {
      await SystemBars.setStyle({ style: theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark });
    } catch { /* non disponible */ }
  },
  exit() { return App.exitApp(); },
  dashboard: {
    async status() {
      try { return await Dashboard.status(); } catch { return { isDefaultHome: false, otherLauncher: false }; }
    },
    openHomeSettings: () => Dashboard.openHomeSettings(),
    openSettings: () => Dashboard.openSettings(),
    openOtherLauncher: () => Dashboard.openOtherLauncher(),
    async setOrientation(orientation) {
      try { await Dashboard.setOrientation({ orientation }); } catch { /* non disponible */ }
    },
  },
  // Kiosque : téléphone bloqué sur RideDash, réveil au branchement, luminosité, alarme
  kiosk: {
    async set(opts) {
      try { await Dashboard.setKiosk(opts); } catch { /* non disponible */ }
    },
    async status() {
      try { return await Dashboard.kioskStatus(); } catch { return { lockTask: false, plugged: false }; }
    },
    async lockTask(on) {
      try { return await Dashboard.lockTask({ on }); } catch (err) { return { active: false, error: err?.message }; }
    },
    async brightness(level) {
      try { await Dashboard.setBrightness({ level }); } catch { /* non disponible */ }
    },
    onPower(handler) { return Dashboard.addListener('power', handler); },
    async wake() {
      try { await Dashboard.wake(); } catch { /* non disponible */ }
    },
    async alarmVolume(on) {
      try { await Dashboard.alarmVolume({ on }); } catch { /* non disponible */ }
    },
  },
  // Boutons physiques : touches volume et télécommandes Bluetooth
  keys: {
    async set(on) {
      try { await Dashboard.setKeys({ on }); } catch { /* non disponible */ }
    },
    onKey(handler) { return Dashboard.addListener('key', handler); },
  },
  // Module Magisk « RideDash Système » : état (plantages, batterie, processeur) et réglages
  systeme: {
    async get() {
      try { return await Dashboard.systeme(); } catch { return null; }
    },
    async setConfig(config) {
      try { await Dashboard.systemeConfig({ config }); return true; } catch { return false; }
    },
  },
  // Capteur de lumière ambiante (lux)
  light: {
    async start(on) {
      try { return await Dashboard.light({ on }); } catch { return { available: false }; }
    },
    onLight(handler) { return Dashboard.addListener('light', handler); },
  },
  speak(text, flush = false) {
    Dashboard.speak({ text, flush }).catch(() => {});
  },
  async version() {
    try { return await App.getInfo(); } catch { return null; }
  },
};
