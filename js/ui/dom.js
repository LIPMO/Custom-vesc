// Petits utilitaires DOM partagés par les écrans.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function icon(name) {
  return `<svg><use href="#i-${name}"/></svg>`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Met à jour un texte seulement s'il change (évite de redessiner pour rien à 10 Hz). */
export function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

const TOAST_ICONS = { ok: 'bolt', info: 'info', warn: 'alert', danger: 'alert' };

export function toast({ level = 'info', title, message = '', timeout, onClick } = {}) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${level}`;
  el.innerHTML = `${icon(TOAST_ICONS[level] || 'info')}<div><strong>${esc(title)}</strong>${message ? `<span>${esc(message)}</span>` : ''}</div>`;
  const close = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  };
  el.addEventListener('click', () => {
    onClick?.();
    close();
  });
  box.prepend(el);
  while (box.children.length > 4) box.lastChild.remove();
  const ms = timeout ?? (level === 'danger' ? 9000 : level === 'warn' ? 6000 : 3500);
  if (ms > 0) setTimeout(close, ms);
  return close;
}

export function confirmDialog({ title, text = '', okLabel = 'Confirmer', danger = false }) {
  const dlg = $('#confirmDialog');
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  const ok = $('#confirmOk');
  ok.textContent = okLabel;
  ok.className = `btn ${danger ? 'danger' : 'primary'}`;
  return new Promise((resolve) => {
    const done = (v) => {
      ok.removeEventListener('click', onOk);
      $('#confirmCancel').removeEventListener('click', onCancel);
      dlg.removeEventListener('close', onCancel);
      if (dlg.open) dlg.close();
      resolve(v);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    ok.addEventListener('click', onOk);
    $('#confirmCancel').addEventListener('click', onCancel);
    dlg.addEventListener('close', onCancel);
    dlg.showModal();
  });
}

export function download(filename, content, mime = 'application/octet-stream') {
  // Dans l'APK Android : enregistrement puis menu de partage (Drive, e-mail, Fichiers…)
  const native = window.CustomVescNative;
  if (native?.shareFile) {
    return native.shareFile(filename, content).catch((err) => {
      toast({ level: 'danger', title: 'Export impossible', message: err?.message || String(err) });
    });
  }
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      try {
        resolve(JSON.parse(r.result));
      } catch {
        reject(new Error('Fichier JSON invalide'));
      }
    };
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

/** Ferme les dialogues avec les boutons [data-close] et un clic sur le fond. */
export function wireDialogs() {
  for (const dlg of $$('dialog')) {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg && !dlg.hasAttribute('data-sticky')) dlg.close();
      if (e.target.closest('[data-close]')) {
        e.preventDefault();
        dlg.close();
      }
    });
  }
}

export function stamp(ts) {
  return new Date(ts).toISOString().slice(0, 16).replace(/[-:T]/g, '');
}
