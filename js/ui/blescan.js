// Écran de recherche des appareils Bluetooth (APK Android uniquement).
import { $, esc, icon } from './dom.js';
import { startScan, looksLikeVesc, lastBleDevice } from '../vesc/transports/native-ble.js';

const SCAN_DURATION = 25000;

function bars(rssi) {
  const n = rssi == null ? 0 : rssi > -60 ? 4 : rssi > -70 ? 3 : rssi > -82 ? 2 : 1;
  return `<span class="signal" title="${rssi ?? '?'} dBm">${[1, 2, 3, 4].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
}

/**
 * Ouvre la liste des appareils et renvoie celui choisi ({deviceId, name}), ou null si annulé.
 * Les erreurs d'autorisation ou de Bluetooth éteint sont propagées.
 */
export function pickBleDevice({ showAllDevices = false } = {}) {
  const dlg = $('#bleScanDialog');
  const list = $('#bleDeviceList');
  const status = $('#bleScanStatus');
  const showAll = $('#bleShowAll');
  showAll.checked = showAllDevices;
  const found = new Map();
  const last = lastBleDevice();
  let stop = null;
  let timer = null;
  let settled = false;

  return new Promise((resolve, reject) => {
    const finish = async (value, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      await stop?.();
      list.removeEventListener('click', onClick);
      showAll.removeEventListener('change', render);
      status.removeEventListener('click', onStatusClick);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      if (error) reject(error);
      else resolve(value);
    };

    function setStatus(scanning) {
      status.classList.toggle('done', !scanning);
      status.querySelector('span:last-child').innerHTML = scanning
        ? 'Recherche des contrôleurs à proximité…'
        : `Recherche terminée. <u>Relancer</u>`;
    }

    function render() {
      const items = [...found.values()]
        .filter((r) => showAll.checked || looksLikeVesc(r) || r.device.deviceId === last?.deviceId)
        .sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
      const rows = [];
      if (last && !found.has(last.deviceId)) {
        rows.push({ device: last, rssi: null, lastOnly: true });
      }
      rows.push(...items);
      list.innerHTML = rows.map((r) => {
        const name = r.localName || r.device.name || 'Appareil sans nom';
        const isLast = r.device.deviceId === last?.deviceId;
        const sub = [isLast ? 'Dernier utilisé' : '', looksLikeVesc(r) ? 'VESC' : '', r.device.deviceId].filter(Boolean).join(' · ');
        return `<button class="list-item${isLast ? ' last-used' : ''}" data-id="${esc(r.device.deviceId)}" data-name="${esc(name)}">
          <span class="li-icon">${icon('bt')}</span>
          <span class="li-main"><b>${esc(name)}</b><small>${esc(sub)}</small></span>
          <span class="li-side">${r.lastOnly ? '<small>hors de portée ?</small>' : bars(r.rssi)}</span>
        </button>`;
      }).join('');
    }

    async function scan() {
      await stop?.();
      setStatus(true);
      try {
        stop = await startScan((result) => {
          if (!result?.device?.deviceId) return;
          const prev = found.get(result.device.deviceId);
          found.set(result.device.deviceId, { ...prev, ...result, localName: result.localName || prev?.localName });
          render();
        });
      } catch (err) {
        finish(null, err);
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await stop?.();
        stop = null;
        if (!settled) setStatus(false);
      }, SCAN_DURATION);
    }

    function onClick(e) {
      const b = e.target.closest('[data-id]');
      if (b) finish({ deviceId: b.dataset.id, name: b.dataset.name });
    }
    function onStatusClick() {
      if (status.classList.contains('done')) scan();
    }
    function onClose() { finish(null); }

    list.addEventListener('click', onClick);
    showAll.addEventListener('change', render);
    status.addEventListener('click', onStatusClick);
    dlg.addEventListener('close', onClose);
    render();
    dlg.showModal();
    scan();
  });
}
