// Module Magisk « RideDash Système » : construction, installation (TWRP / Magisk)
// et scripts de démarrage, avec de fausses commandes Android.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ridedash-systeme-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const hasZip = spawnSync('zip', ['-v']).status === 0 && spawnSync('unzip', ['-v']).status === 0;
const opts = { skip: hasZip ? false : 'zip/unzip absents' };

let built = null;
function buildModule() {
  if (built) return built;
  const apk = path.join(tmp, 'ridedash.apk');
  fs.writeFileSync(apk, 'faux apk');
  const zip = path.join(tmp, 'ridedash-systeme.zip');
  execFileSync('sh', [path.join(ROOT, 'scripts', 'build-systeme.sh'), apk, '1.2.3', '42', zip, 'https://exemple.github.io/Custom-vesc/systeme-update.json']);
  built = zip;
  return zip;
}

function unzipList(zip) {
  return execFileSync('unzip', ['-Z1', zip]).toString().trim().split('\n');
}

function runInstaller({ magisk = false, bootmode = false } = {}) {
  const zip = buildModule();
  const root = fs.mkdtempSync(path.join(tmp, 'racine-'));
  if (magisk) {
    fs.mkdirSync(path.join(root, 'data/adb/magisk'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data/adb/magisk/util_functions.sh'),
      'MAGISK_VER_CODE=27000\ninstall_module() { echo "install_module $ZIPFILE"; }\n');
  }
  const bin = path.join(root, 'META-INF/com/google/android');
  fs.mkdirSync(bin, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zip, 'META-INF/com/google/android/update-binary', '-d', root]);
  // Comme TWRP : update-binary <version> <descripteur de l'écran> <zip>
  const screen = path.join(root, 'ecran.txt');
  const fd = fs.openSync(screen, 'w');
  const r = spawnSync('sh', [path.join(bin, 'update-binary'), '3', '3', zip], {
    env: { ...process.env, RIDEDASH_TEST_ROOT: root, BOOTMODE: bootmode ? 'true' : 'false' },
    stdio: ['ignore', 'pipe', 'pipe', fd],
  });
  fs.closeSync(fd);
  const out = fs.readFileSync(screen, 'utf8') + r.stdout.toString() + r.stderr.toString();
  return { root, status: r.status, out };
}

// Fausses commandes Android : chaque appel est noté dans calls.log
function fakeAndroid({ pmPathOk = true, bootReason = 'reboot,userrequested', running = true } = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'android-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const callLog = path.join(dir, 'calls.log');
  fs.writeFileSync(path.join(bin, 'stub'), `#!/bin/sh
n=\${0##*/}
echo "$n $*" >> "${callLog}"
case "$n $1" in
  "getprop sys.boot_completed") echo 1 ;;
  "getprop ro.build.version.release") echo 10 ;;
  "getprop ro.product.model") echo ASUS_Z01RD ;;
  "pm path") ${pmPathOk ? 'echo package:/system/app/RideDash/RideDash.apk' : 'exit 1'} ;;
  "settings get") echo 2 ;;
  "getprop sys.boot.reason") echo ${bootReason} ;;
  "pidof com.ridedash.app") ${running ? 'echo 1234' : 'exit 1'} ;;
esac
exit 0
`, { mode: 0o755 });
  for (const cmd of ['getprop', 'pm', 'dumpsys', 'svc', 'cmd', 'settings', 'am', 'sleep', 'pidof']) {
    fs.symlinkSync('stub', path.join(bin, cmd));
  }
  const mod = path.join(dir, 'module');
  fs.mkdirSync(mod);
  for (const f of ['service.sh', 'post-fs-data.sh', 'gardien.sh', 'commun.sh', 'uninstall.sh', 'module.prop']) fs.copyFileSync(path.join(ROOT, 'systeme', f), path.join(mod, f));
  // Faux /sys, /proc et /data
  const sys = path.join(dir, 'sys');
  const proc = path.join(dir, 'proc');
  const data = path.join(dir, 'data');
  const w = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, `${v}\n`); };
  const r = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : null);
  w(path.join(proc, 'sys/kernel/panic'), 0);
  const env = {
    ...process.env, PATH: `${bin}:${process.env.PATH}`,
    RIDEDASH_SYS: sys, RIDEDASH_PROC: proc, RIDEDASH_DATA: data, RIDEDASH_SANS_GARDIEN: '1',
  };
  const run = (script, ...args) => spawnSync('sh', [path.join(mod, script), ...args], { env, timeout: 10000 });
  const calls = () => (fs.existsSync(callLog) ? fs.readFileSync(callLog, 'utf8').trim().split('\n') : []);
  const appDir = path.join(data, 'data/com.ridedash.app/files/systeme');
  return { mod, run, calls, reset: () => fs.rmSync(callLog, { force: true }), sys, proc, data, appDir, w, r };
}

test('le module contient l\'application, l\'animation et la bonne version', opts, () => {
  const zip = buildModule();
  const files = unzipList(zip);
  for (const f of [
    'META-INF/com/google/android/update-binary',
    'META-INF/com/google/android/updater-script',
    'module.prop', 'customize.sh', 'service.sh', 'uninstall.sh',
    'system/app/RideDash/RideDash.apk',
    'system/media/bootanimation.zip',
    'system/product/media/bootanimation.zip',
  ]) assert.ok(files.includes(f), `${f} manquant`);
  const prop = execFileSync('unzip', ['-p', zip, 'module.prop']).toString();
  assert.match(prop, /^id=ridedash_systeme$/m);
  assert.match(prop, /^version=v1\.2\.3$/m);
  assert.match(prop, /^versionCode=42$/m);
  // Mises à jour proposées automatiquement par l'application Magisk
  assert.match(prop, /^updateJson=https:\/\/exemple\.github\.io\/Custom-vesc\/systeme-update\.json$/m);
  for (const f of ['gardien.sh', 'commun.sh', 'post-fs-data.sh']) assert.ok(files.includes(f), `${f} manquant`);
  assert.equal(execFileSync('unzip', ['-p', zip, 'META-INF/com/google/android/updater-script']).toString().trim(), '#MAGISK');
});

test('l\'animation de démarrage respecte le format Android', opts, () => {
  const anim = path.join(ROOT, 'systeme/system/media/bootanimation.zip');
  // Toutes les entrées doivent être stockées sans compression
  const verbose = execFileSync('unzip', ['-v', anim]).toString().split('\n').filter((l) => /\.(png|txt)$/.test(l));
  assert.ok(verbose.length > 10);
  for (const l of verbose) assert.match(l, /\bStored\b/, l);
  const desc = execFileSync('unzip', ['-p', anim, 'desc.txt']).toString();
  assert.ok(desc.endsWith('\n'), 'desc.txt doit finir par un saut de ligne');
  const [head, ...parts] = desc.trim().split('\n');
  assert.match(head, /^\d+ \d+ \d+$/);
  const files = unzipList(anim);
  for (const p of parts) {
    const [, , , dir] = p.split(' ');
    assert.ok(files.some((f) => f.startsWith(`${dir}/`) && f.endsWith('.png')), `images de ${dir}`);
  }
});

test('TWRP sans Magisk : explications et aucune modification', opts, () => {
  const { root, status, out } = runInstaller({ magisk: false });
  assert.equal(status, 1);
  assert.match(out, /ui_print ! Magisk n'est pas installé/);
  assert.match(out, /Aucune modification/);
  assert.ok(!fs.existsSync(path.join(root, 'data/adb/modules')));
});

test('TWRP avec Magisk : module copié dans /data/adb/modules', opts, () => {
  const { root, status, out } = runInstaller({ magisk: true });
  assert.equal(status, 0, out);
  assert.match(out, /Terminé/);
  const mod = path.join(root, 'data/adb/modules/ridedash_systeme');
  assert.ok(fs.existsSync(path.join(mod, 'module.prop')));
  assert.ok(fs.existsSync(path.join(mod, 'system/app/RideDash/RideDash.apk')));
  assert.ok(fs.existsSync(path.join(mod, 'system/media/bootanimation.zip')));
  assert.ok(!fs.existsSync(path.join(mod, 'META-INF')), 'META-INF ne doit pas être copié');
  assert.ok(!fs.existsSync(path.join(mod, 'customize.sh')));
  assert.equal(fs.statSync(path.join(mod, 'service.sh')).mode & 0o777, 0o755);
  assert.equal(fs.statSync(path.join(mod, 'uninstall.sh')).mode & 0o777, 0o755);
  assert.equal(fs.statSync(path.join(mod, 'module.prop')).mode & 0o777, 0o644);
  assert.equal(fs.statSync(path.join(mod, 'system/app/RideDash')).mode & 0o777, 0o755);
});

test('application Magisk : installateur standard de Magisk', opts, () => {
  const { status, out } = runInstaller({ magisk: true, bootmode: true });
  assert.equal(status, 0, out);
  assert.match(out, /install_module .*ridedash-systeme\.zip/);
});

test('premier démarrage : autorisations, accueil, écran allumé en charge', () => {
  const a = fakeAndroid();
  const r = a.run('service.sh');
  assert.equal(r.status, 0, r.stderr.toString());
  const calls = a.calls();
  for (const perm of ['BLUETOOTH_SCAN', 'BLUETOOTH_CONNECT', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION']) {
    assert.ok(calls.includes(`pm grant com.ridedash.app android.permission.${perm}`), perm);
  }
  assert.ok(calls.includes('dumpsys deviceidle whitelist +com.ridedash.app'));
  assert.ok(calls.includes('svc bluetooth enable'));
  assert.ok(calls.includes('settings put global stay_on_while_plugged_in 7'));
  assert.ok(calls.includes('cmd role add-role-holder --user 0 android.app.role.HOME com.ridedash.app'));
  assert.ok(calls.some((c) => c.startsWith('am start') && c.includes('android.intent.category.HOME')));
  assert.equal(fs.readFileSync(path.join(a.mod, '.ecran-avant'), 'utf8').trim(), '2');
  assert.ok(fs.existsSync(path.join(a.mod, '.premier-demarrage')));
  assert.match(fs.readFileSync(path.join(a.mod, 'ridedash.log'), 'utf8'), /RideDash est l'écran d'accueil/);

  // Démarrages suivants : les choix de l'utilisateur ne sont plus écrasés
  a.reset();
  assert.equal(a.run('service.sh').status, 0);
  const again = a.calls();
  assert.ok(again.includes('pm grant com.ridedash.app android.permission.BLUETOOTH_CONNECT'));
  assert.ok(!again.some((c) => c.startsWith('settings put')));
  assert.ok(!again.some((c) => c.startsWith('cmd role')));
  assert.equal(fs.readFileSync(path.join(a.mod, '.ecran-avant'), 'utf8').trim(), '2');
});

test('sans l\'application RideDash : rien n\'est modifié', () => {
  const a = fakeAndroid({ pmPathOk: false });
  assert.equal(a.run('service.sh').status, 0);
  const calls = a.calls();
  assert.ok(!calls.some((c) => c.startsWith('pm grant') || c.startsWith('settings') || c.startsWith('cmd')));
  assert.ok(!fs.existsSync(path.join(a.mod, '.premier-demarrage')));
});

test('désinstallation : ancien réglage d\'écran remis une fois Android démarré', async () => {
  const a = fakeAndroid();
  fs.writeFileSync(path.join(a.mod, '.ecran-avant'), '2\n');
  assert.equal(a.run('uninstall.sh').status, 0);
  // Le travail se fait en arrière-plan (Android n'est pas encore démarré sur un vrai téléphone)
  for (let i = 0; i < 50 && !a.calls().some((c) => c.startsWith('dumpsys')); i++) await new Promise((r) => setTimeout(r, 100));
  const calls = a.calls();
  assert.ok(calls.includes('settings put global stay_on_while_plugged_in 2'), calls.join('\n'));
  assert.ok(calls.includes('dumpsys deviceidle whitelist -com.ridedash.app'));
});

test('désinstallation sans réglage enregistré : écran remis par défaut', async () => {
  const a = fakeAndroid();
  assert.equal(a.run('uninstall.sh').status, 0);
  for (let i = 0; i < 50 && !a.calls().some((c) => c.startsWith('dumpsys')); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(a.calls().includes('settings put global stay_on_while_plugged_in 0'));
});


// Fichiers d'échange créés par l'application
function withApp(a, config = '') {
  a.w(path.join(a.appDir, 'etat.json'), '');
  a.w(path.join(a.appDir, 'rapport.txt'), '');
  a.w(path.join(a.appDir, 'config'), config);
}

test('plantage du noyau : cause notée, rapport et redémarrage automatique', () => {
  const a = fakeAndroid({ bootReason: 'kernel_panic' });
  withApp(a);
  a.w(path.join(a.sys, 'fs/pstore/console-ramoops-0'), '[  12.345] Unable to handle kernel paging request at virtual address 0000\n[  12.400] Kernel panic - not syncing: Fatal exception');
  const r = a.run('service.sh');
  assert.equal(r.status, 0, r.stderr.toString());
  assert.equal(a.r(path.join(a.proc, 'sys/kernel/panic')), '5');
  const hist = a.r(path.join(a.data, 'adb/ridedash/historique'));
  assert.match(hist, /^\d+\|kernel_panic\|Unable to handle kernel paging request/);
  const rapports = fs.readdirSync(path.join(a.data, 'adb/ridedash/rapports'));
  assert.equal(rapports.length, 1);
  assert.match(fs.readFileSync(path.join(a.data, 'adb/ridedash/rapports', rapports[0]), 'utf8'), /Kernel panic - not syncing/);
  // L'appli reçoit l'état au premier tour du gardien
  assert.equal(a.run('gardien.sh', '--une-fois').status, 0);
  const etat = JSON.parse(a.r(path.join(a.appDir, 'etat.json')));
  assert.equal(etat.raison, 'kernel_panic');
  assert.equal(etat.redemarrages.length, 1);
  assert.match(etat.redemarrages[0].detail, /Unable to handle kernel/);
  assert.equal(etat.panic, 5);
  assert.match(a.r(path.join(a.appDir, 'rapport.txt')), /redémarrage imprévu/);
});

test('redémarrage normal : rien n\'est ajouté à l\'historique', () => {
  const a = fakeAndroid();
  withApp(a);
  a.w(path.join(a.sys, 'fs/pstore/console-ramoops-0'), '[ 1.0] Booting Linux\n[ 99.0] reboot: Restarting system');
  assert.equal(a.run('service.sh').status, 0);
  assert.ok(!fs.existsSync(path.join(a.data, 'adb/ridedash/historique')));
  assert.equal(a.run('gardien.sh', '--une-fois').status, 0);
  const etat = JSON.parse(a.r(path.join(a.appDir, 'etat.json')));
  assert.deepEqual(etat.redemarrages, []);
  assert.equal(etat.raison, 'reboot,userrequested');
});

test('boucle de démarrage : désactivé après 3 démarrages ratés, trace du noyau gardée', () => {
  const a = fakeAndroid();
  withApp(a);
  const B = path.join(a.data, 'adb/ridedash/boucle');
  const cf = path.join(a.sys, 'devices/system/cpu/cpufreq');
  a.w(path.join(cf, 'policy0/cpuinfo_max_freq'), 1766400);
  a.w(path.join(cf, 'policy4/cpuinfo_max_freq'), 2803200);
  a.w(path.join(cf, 'policy4/scaling_max_freq'), 2803200);
  a.w(path.join(cf, 'policy4/scaling_available_frequencies'), '1612800 2092800 2803200');
  a.w(path.join(a.sys, 'fs/pstore/console-ramoops-0'), '[ 8.1] init: starting\n[ 9.2] Kernel panic - not syncing: Watchdog bark');
  // 3 démarrages qui n'arrivent pas au bout (service.sh ne tourne jamais)
  for (let i = 1; i <= 3; i++) {
    assert.equal(a.run('post-fs-data.sh').status, 0);
    assert.equal(a.r(path.join(B, 'essais')), String(i));
    assert.ok(!fs.existsSync(path.join(a.mod, 'disable')));
  }
  // Processeur bridé dès le début du démarrage
  assert.equal(a.r(path.join(cf, 'policy4/scaling_max_freq')), '2092800');
  assert.ok(fs.readdirSync(B).some((f) => /^essai-2-console-ramoops/.test(f)));
  // 4e essai : le module se désactive pour le démarrage suivant
  a.run('post-fs-data.sh');
  assert.ok(fs.existsSync(path.join(a.mod, 'disable')));
  assert.match(a.r(path.join(a.data, 'adb/ridedash/historique')), /\|bootloop\|3 démarrages inachevés : module désactivé\. Kernel panic - not syncing: Watchdog bark/);
  // Réactivé dans Magisk (fichier disable retiré) : on repart de zéro
  fs.rmSync(path.join(a.mod, 'disable'));
  a.run('post-fs-data.sh');
  assert.equal(a.r(path.join(B, 'essais')), '1');
});

test('boucle de démarrage : Android finit par démarrer, rapport et module gardé', () => {
  const a = fakeAndroid();
  withApp(a);
  const B = path.join(a.data, 'adb/ridedash/boucle');
  a.w(path.join(a.sys, 'fs/pstore/console-ramoops-0'), '[ 5.0] Unable to handle kernel NULL pointer dereference');
  for (let i = 0; i < 4; i++) a.run('post-fs-data.sh');
  assert.ok(fs.existsSync(path.join(a.mod, 'disable')));
  // Le 4e démarrage arrive au bout : compteur remis à zéro, module pas désactivé
  assert.equal(a.run('service.sh').status, 0);
  assert.equal(a.r(path.join(B, 'essais')), '0');
  assert.ok(!fs.existsSync(path.join(a.mod, 'disable')));
  assert.ok(!fs.readdirSync(B).some((f) => f.startsWith('essai-')));
  const rapports = fs.readdirSync(path.join(a.data, 'adb/ridedash/rapports'));
  assert.ok(rapports.some((f) => f.endsWith('-boucle.txt')));
  assert.equal(a.run('gardien.sh', '--une-fois').status, 0);
  const etat = JSON.parse(a.r(path.join(a.appDir, 'etat.json')));
  assert.ok(etat.redemarrages.some((r) => r.raison === 'bootloop' && /3 démarrage\(s\) inachevé\(s\)/.test(r.detail)));
  // Démarrage normal ensuite : rien de nouveau
  a.run('post-fs-data.sh');
  a.run('service.sh');
  assert.equal(a.r(path.join(B, 'essais')), '0');
});

test('gardien : charge limitée à 80 %, reprise à 75 %, coupure à chaud', () => {
  const a = fakeAndroid();
  withApp(a);
  const bat = path.join(a.sys, 'class/power_supply/battery');
  a.w(path.join(bat, 'battery_charging_enabled'), 1);
  const tick = (cap, temp) => {
    a.w(path.join(bat, 'capacity'), cap);
    a.w(path.join(bat, 'temp'), temp * 10);
    assert.equal(a.run('gardien.sh', '--une-fois').status, 0);
    return [a.r(path.join(bat, 'battery_charging_enabled')), JSON.parse(a.r(path.join(a.appDir, 'etat.json'))).batterie.charge];
  };
  assert.deepEqual(tick(70, 30), ['1', 'normale']);
  assert.deepEqual(tick(80, 30), ['0', 'limite']);
  assert.deepEqual(tick(77, 30), ['0', 'limite']);
  assert.deepEqual(tick(75, 30), ['1', 'normale']);
  assert.deepEqual(tick(60, 46), ['0', 'chaud']);
  assert.deepEqual(tick(60, 42), ['0', 'chaud']);
  assert.deepEqual(tick(60, 39), ['1', 'normale']);
  // Limite désactivée dans l'appli : charge jusqu'à 100 %
  a.w(path.join(a.appDir, 'config'), 'charge_max=0\ntemp_max=0');
  assert.deepEqual(tick(95, 50), ['1', 'normale']);
});

test('gardien : input_suspend inversé (1 = charge coupée)', () => {
  const a = fakeAndroid();
  const bat = path.join(a.sys, 'class/power_supply/battery');
  a.w(path.join(bat, 'input_suspend'), 0);
  a.w(path.join(bat, 'capacity'), 85);
  a.run('gardien.sh', '--une-fois');
  assert.equal(a.r(path.join(bat, 'input_suspend')), '1');
  a.w(path.join(bat, 'capacity'), 74);
  a.run('gardien.sh', '--une-fois');
  assert.equal(a.r(path.join(bat, 'input_suspend')), '0');
});

test('gardien : mode stabilité sur les gros cœurs seulement, puis retiré', () => {
  const a = fakeAndroid();
  withApp(a);
  const cf = path.join(a.sys, 'devices/system/cpu/cpufreq');
  a.w(path.join(cf, 'policy0/cpuinfo_max_freq'), 1766400);
  a.w(path.join(cf, 'policy0/scaling_max_freq'), 1766400);
  a.w(path.join(cf, 'policy4/cpuinfo_max_freq'), 2803200);
  a.w(path.join(cf, 'policy4/scaling_max_freq'), 2803200);
  a.w(path.join(cf, 'policy4/scaling_available_frequencies'), '825600 1612800 1996800 2092800 2207999 2803200');
  a.w(path.join(cf, 'policy4/related_cpus'), '4 5 6 7');
  const msm = path.join(a.sys, 'module/msm_performance/parameters/cpu_max_freq');
  a.w(msm, '');
  a.run('gardien.sh', '--une-fois');
  assert.equal(a.r(path.join(cf, 'policy0/scaling_max_freq')), '1766400');
  assert.equal(a.r(path.join(cf, 'policy4/scaling_max_freq')), '2092800');
  // Limite posée aussi dans le noyau (msm_performance), que le PowerHAL ne peut pas lever
  assert.equal(a.r(msm), '4:2092800 5:2092800 6:2092800 7:2092800');
  // Le PowerHAL remet 2,8 GHz : le tour suivant du gardien rebride
  a.w(path.join(cf, 'policy4/scaling_max_freq'), 2803200);
  a.run('gardien.sh', '--une-fois');
  assert.equal(a.r(path.join(cf, 'policy4/scaling_max_freq')), '2092800');
  assert.deepEqual(JSON.parse(a.r(path.join(a.appDir, 'etat.json'))).cpu, [{ groupe: 'policy4', limite: 2092800, max: 2803200 }]);
  a.w(path.join(a.appDir, 'config'), 'stabilite=0');
  a.run('gardien.sh', '--une-fois');
  assert.equal(a.r(path.join(cf, 'policy4/scaling_max_freq')), '2803200');
  assert.equal(a.r(msm), '4:2803200 5:2803200 6:2803200 7:2803200');
  assert.deepEqual(JSON.parse(a.r(path.join(a.appDir, 'etat.json'))).cpu, []);
});

test('gardien : RideDash relancé s\'il est fermé, sans insister s\'il plante en boucle', () => {
  const a = fakeAndroid({ running: false });
  for (let i = 0; i < 7; i++) a.run('gardien.sh', '--une-fois');
  const starts = a.calls().filter((c) => c === 'am start -n com.ridedash.app/.MainActivity');
  assert.equal(starts.length, 5);
  const on = fakeAndroid({ running: true });
  on.run('gardien.sh', '--une-fois');
  assert.ok(!on.calls().some((c) => c.startsWith('am start')));
  const off = fakeAndroid({ running: false });
  withApp(off, 'relance=0');
  off.run('gardien.sh', '--une-fois');
  assert.ok(!off.calls().some((c) => c.startsWith('am start')));
});

test('désinstallation : charge et processeur remis, historique effacé', async () => {
  const a = fakeAndroid();
  const bat = path.join(a.sys, 'class/power_supply/battery');
  a.w(path.join(bat, 'battery_charging_enabled'), 0);
  a.w(path.join(a.data, 'adb/ridedash/historique'), '1|kernel_panic|x');
  assert.equal(a.run('uninstall.sh').status, 0);
  for (let i = 0; i < 50 && !a.calls().some((c) => c.startsWith('dumpsys')); i++) await new Promise((res) => setTimeout(res, 100));
  assert.equal(a.r(path.join(bat, 'battery_charging_enabled')), '1');
  assert.ok(!fs.existsSync(path.join(a.data, 'adb/ridedash')));
});

test('zip de secours TWRP : modules désactivés et cause du plantage enregistrée', opts, () => {
  const zip = path.join(tmp, 'ridedash-secours.zip');
  execFileSync('sh', [path.join(ROOT, 'scripts', 'build-secours.sh'), zip]);
  assert.ok(unzipList(zip).includes('META-INF/com/google/android/update-binary'));
  const root = fs.mkdtempSync(path.join(tmp, 'secours-'));
  const w = (p, v) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), v); };
  w('data/adb/modules/ridedash_systeme/module.prop', 'id=ridedash_systeme\nname=RideDash Système\n');
  w('data/adb/modules/autre/module.prop', 'id=autre\nname=Autre module\n');
  w('data/adb/modules/deja/module.prop', 'id=deja\nname=Déjà coupé\n');
  w('data/adb/modules/deja/disable', '');
  w('data/adb/ridedash/boucle/essais', '3\n');
  w('sys/fs/pstore/console-ramoops-0', '[ 3.2] Kernel panic - not syncing: Watchdog bark! Now = 12.3\n');
  fs.mkdirSync(path.join(root, 'data/media/0'), { recursive: true });
  execFileSync('unzip', ['-o', '-q', zip, '-d', path.join(root, 'z')]);
  const screen = path.join(root, 'ecran.txt');
  const fd = fs.openSync(screen, 'w');
  const r = spawnSync('sh', [path.join(root, 'z/META-INF/com/google/android/update-binary'), '3', '3', zip], {
    env: { ...process.env, RIDEDASH_TEST_ROOT: root }, stdio: ['ignore', 'pipe', 'pipe', fd],
  });
  fs.closeSync(fd);
  const out = fs.readFileSync(screen, 'utf8') + r.stdout + r.stderr;
  assert.equal(r.status, 0, out);
  for (const m of ['ridedash_systeme', 'autre']) assert.ok(fs.existsSync(path.join(root, 'data/adb/modules', m, 'disable')), m);
  assert.match(out, /2 module\(s\) désactivé\(s\)/);
  assert.match(out, /Kernel panic - not syncing: Watchdog bark/);
  const rap = fs.readdirSync(path.join(root, 'data/media/0')).filter((f) => f.startsWith('RideDash-boot-loop-'));
  assert.equal(rap.length, 1);
  assert.match(fs.readFileSync(path.join(root, 'data/media/0', rap[0]), 'utf8'), /Watchdog bark/);
  assert.ok(!fs.existsSync(path.join(root, 'data/adb/ridedash/boucle')));
  assert.equal(fs.readdirSync(path.join(root, 'data/adb/ridedash/rapports')).length, 1);
});

test('gardien : affichage permanent et toucher pour réveiller coupés, puis rendus', () => {
  const a = fakeAndroid();
  withApp(a);
  a.run('gardien.sh', '--une-fois');
  const puts = a.calls().filter((c) => c.startsWith('settings put secure'));
  for (const k of ['doze_always_on', 'double_tap_to_wake', 'doze_tap_gesture', 'doze_pick_up_gesture']) {
    assert.ok(puts.includes(`settings put secure ${k} 0`), k);
  }
  assert.match(a.r(path.join(a.data, 'adb/ridedash/ecran_avant')), /^doze_always_on=2$/m);
  assert.equal(JSON.parse(a.r(path.join(a.appDir, 'etat.json'))).ecran, 0);
  // Tours suivants : la commande « settings » (lente) n'est plus appelée
  a.reset();
  a.run('gardien.sh', '--une-fois');
  assert.ok(!a.calls().some((c) => c.startsWith('settings')));
  // L'utilisateur garde ces fonctions : valeurs d'avant remises
  a.w(path.join(a.appDir, 'config'), 'ecran_eteint=1');
  a.run('gardien.sh', '--une-fois');
  assert.ok(a.calls().includes('settings put secure doze_always_on 2'));
  assert.ok(!fs.existsSync(path.join(a.data, 'adb/ridedash/ecran_avant')));
  assert.equal(JSON.parse(a.r(path.join(a.appDir, 'etat.json'))).ecran, 1);
});
