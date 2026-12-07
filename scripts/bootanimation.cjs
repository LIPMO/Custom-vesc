// Génère l'animation de démarrage RideDash (systeme/system/media/bootanimation.zip).
// Usage : node scripts/bootanimation.cjs   (nécessite Playwright et la commande zip)
//
// Format Android : desc.txt + dossiers d'images PNG, dans un zip non compressé.
//  - part0 : joué une fois (balayage complet du compteur, comme un tableau de bord au contact)
//  - part1 : répété jusqu'à la fin du démarrage (pulsation douce)
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SIZE = 720;
const FPS = 30;
const BG = '#0a0e17';
const OUT = path.join(__dirname, '..', 'systeme', 'system', 'media', 'bootanimation.zip');

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v) => Math.max(0, Math.min(1, v));
const seg = (f, a, b) => clamp((f - a) / (b - a));

// État d'une image : valeur de l'arc (0..100), opacités, lueur
function intro(f) {
  const track = seg(f, 0, 8);
  let arc;
  if (f < 26) arc = 100 * ease(seg(f, 3, 26));
  else arc = 100 - 38 * ease(seg(f, 26, 40)); // retour à la position de l'icône
  return { track, arc, bolt: ease(seg(f, 18, 32)), boltScale: 0.6 + 0.4 * ease(seg(f, 18, 32)), text: seg(f, 26, 42), glow: 0.5 * seg(f, 20, 32) };
}
function loop(f, n) {
  const p = 0.5 - 0.5 * Math.cos((2 * Math.PI * f) / n);
  return { track: 1, arc: 62, bolt: 1, boltScale: 1, text: 1, glow: 0.5 + 0.5 * p };
}

function frameHtml(s) {
  return `<html><body style="margin:0;width:${SIZE}px;height:${SIZE}px;background:${BG};overflow:hidden">
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="${SIZE}" height="${SIZE}">
    <defs>
      <linearGradient id="arc" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#3ee0c5"/><stop offset="1" stop-color="#4da3ff"/></linearGradient>
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
    </defs>
    <g transform="translate(300 255) scale(0.92) translate(-256 -256)">
      <path d="M138 360 A 150 150 0 1 1 374 360" fill="none" stroke="#1f2a40" stroke-width="34" stroke-linecap="round" opacity="${s.track}"/>
      <path d="M138 360 A 150 150 0 1 1 374 360" fill="none" stroke="url(#arc)" stroke-width="34" stroke-linecap="round"
        pathLength="100" stroke-dasharray="${s.arc} 200" opacity="${s.arc > 0.5 ? s.glow : 0}" filter="url(#glow)"/>
      <path d="M138 360 A 150 150 0 1 1 374 360" fill="none" stroke="url(#arc)" stroke-width="34" stroke-linecap="round"
        pathLength="100" stroke-dasharray="${s.arc} 200" opacity="${s.arc > 0.5 ? 1 : 0}"/>
      <g opacity="${s.bolt}" transform="translate(257 264) scale(${s.boltScale}) translate(-257 -264)">
        <path d="M276 150 196 286h58l-18 92 82-138h-60z" fill="#3ee0c5" filter="url(#glow)" opacity="${0.6 * s.glow}"/>
        <path d="M276 150 196 286h58l-18 92 82-138h-60z" fill="#3ee0c5"/>
      </g>
    </g>
    <text x="300" y="548" text-anchor="middle" font-family="system-ui, 'Segoe UI', Roboto, sans-serif" font-size="58" font-weight="800"
      letter-spacing="-1" fill="#e6ebf5" opacity="${s.text}">RideDash</text>
  </svg></body></html>`;
}

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bootanim-'));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
  const parts = [
    ['part0', 44, (f) => intro(f)],
    ['part1', 45, (f, n) => loop(f, n)],
  ];
  for (const [name, count, fn] of parts) {
    fs.mkdirSync(path.join(work, name));
    for (let f = 0; f < count; f++) {
      await page.setContent(frameHtml(fn(f, count)));
      await page.screenshot({ path: path.join(work, name, `${String(f).padStart(3, '0')}.png`), clip: { x: 0, y: 0, width: SIZE, height: SIZE } });
    }
  }
  await browser.close();
  // Images en palette (128 couleurs) : ~4× plus léger, décodé normalement par Android
  try {
    execFileSync('python3', ['-c', `
import sys, glob
from PIL import Image
for p in glob.glob(sys.argv[1] + '/part*/*.png'):
    Image.open(p).convert('RGB').quantize(128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(p, optimize=True)
`, work]);
  } catch (e) {
    console.warn('Python/Pillow absent : images laissées en couleurs complètes');
  }
  // Le fichier desc.txt doit finir par un saut de ligne
  fs.writeFileSync(path.join(work, 'desc.txt'), `${SIZE} ${SIZE} ${FPS}\np 1 0 part0 ${BG}\np 0 0 part1 ${BG}\n`);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.rmSync(OUT, { force: true });
  const files = ['desc.txt', ...parts.flatMap(([name, count]) => Array.from({ length: count }, (_, f) => `${name}/${String(f).padStart(3, '0')}.png`))];
  execFileSync('zip', ['-0', '-X', '-q', OUT, ...files], { cwd: work });
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} Ko)`);
})().catch((e) => { console.error(e); process.exit(1); });
