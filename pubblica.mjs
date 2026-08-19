/* ============================================================
   Estratto — prepara la cartella da pubblicare

   Serve solo per host diversi da GitHub Pages, che qui serve
   direttamente la radice del ramo. Mette in dist/ i file che
   fanno funzionare la pagina, casi/ compresa: gli esempi non
   sono decorazione, senza di loro chi arriva senza una fattura
   sottomano non puo' provare niente.

   Restano fuori gli attrezzi: verifica.mjs, attese.json,
   anteprima.cmd, README.

   Uso:  node pubblica.mjs
   ============================================================ */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync,
         existsSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const QUI = dirname(fileURLToPath(import.meta.url));
const DIST = join(QUI, 'dist');
const FILE = ['index.html', 'stile.css', 'app.js', 'fattura.js'];

const mancanti = FILE.filter(f => !existsSync(join(QUI, f)));
if (mancanti.length) {
  console.error(`\n  Mancano: ${mancanti.join(', ')}\n`);
  process.exit(1);
}

/* Gli esempi citati dalla pagina devono esistere davvero. Un
   bottone che chiama un file assente e' un guasto che si vede solo
   in produzione, e proprio nel momento in cui qualcuno prova lo
   strumento per la prima volta. */
const citati = [...readFileSync(join(QUI, 'app.js'), 'utf8')
  .matchAll(/'(\d\d-[a-z0-9-]+\.xml)'/g)].map(m => m[1]);
const presenti = new Set(readdirSync(join(QUI, 'casi')));
const fantasmi = citati.filter(c => !presenti.has(c));
if (fantasmi.length) {
  console.error(`\n  app.js cita esempi che non esistono in casi/: ${fantasmi.join(', ')}\n`);
  process.exit(1);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, 'casi'), { recursive: true });
for (const f of FILE) copyFileSync(join(QUI, f), join(DIST, f));
for (const c of citati) copyFileSync(join(QUI, 'casi', c), join(DIST, 'casi', c));
writeFileSync(join(DIST, '.nojekyll'), '');

const kb = n => (n / 1024).toFixed(1).padStart(6) + ' KB';
let tot = 0, totZip = 0;
console.log(`\n  pronto in  ${DIST}\n`);
for (const f of [...FILE, ...citati.map(c => `casi/${c}`)]) {
  const b = readFileSync(join(DIST, f));
  const z = gzipSync(b).length;
  tot += b.length; totZip += z;
  console.log(`  ${f.padEnd(28)} ${kb(b.length)}  ${kb(z)} compresso`);
}
console.log(`  ${'-'.repeat(28)} ${'-'.repeat(9)}  ${'-'.repeat(19)}`);
console.log(`  ${'totale'.padEnd(28)} ${kb(tot)}  ${kb(totZip)} compresso`);
console.log(`\n  ${citati.length} esempi inclusi. Nessun percorso assoluto: funziona`);
console.log(`  anche in una sottocartella.\n`);
