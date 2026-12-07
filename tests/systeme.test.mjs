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
  execFileSync('sh', [path.join(ROOT, 'scripts', 'build-systeme.sh'), apk, '1.2.3', '42', zip]);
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
function fakeAndroid({ pmPathOk = true } = {}) {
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
esac
exit 0
`, { mode: 0o755 });
  for (const cmd of ['getprop', 'pm', 'dumpsys', 'svc', 'cmd', 'settings', 'am', 'sleep']) {
    fs.symlinkSync('stub', path.join(bin, cmd));
  }
  const mod = path.join(dir, 'module');
  fs.mkdirSync(mod);
  for (const f of ['service.sh', 'uninstall.sh']) fs.copyFileSync(path.join(ROOT, 'systeme', f), path.join(mod, f));
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const run = (script) => spawnSync('sh', [path.join(mod, script)], { env, timeout: 10000 });
  const calls = () => (fs.existsSync(callLog) ? fs.readFileSync(callLog, 'utf8').trim().split('\n') : []);
  return { mod, run, calls, reset: () => fs.rmSync(callLog, { force: true }) };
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
