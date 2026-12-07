// Prépare le dossier www/ embarqué dans l'APK Android :
// les fichiers de l'appli web + le pont natif regroupé (www/js/native.js).
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const f of ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons']) {
  cpSync(join(root, f), join(out, f), { recursive: true });
}

await build({
  entryPoints: [join(root, 'native/entry.js')],
  outfile: join(out, 'js/native.js'),
  bundle: true,
  format: 'esm',
  target: 'chrome90',
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
});

// Version affichée dans « À propos » (ex. 1.0.42 sur GitHub Actions)
const version = process.env.APP_VERSION;
if (version) {
  const appJs = join(out, 'js/app.js');
  writeFileSync(appJs, readFileSync(appJs, 'utf8').replace(/APP_VERSION = '[^']*'/, `APP_VERSION = '${version}'`));
}
console.log(`www/ prêt${version ? ` (version ${version})` : ''}`);
