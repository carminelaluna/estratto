/* ============================================================
   Estratto — verifica del lettore

   Confronta quello che `fattura.js` estrae con quello che c'e'
   scritto in attese.json, caso per caso.

   Il punto di questo file: le attese sono state scritte a mano
   leggendo l'XML, non copiate dall'uscita del lettore. Un banco
   di prova generato dal codice che deve provare misura solo la
   coerenza del codice con se stesso — che e' garantita e non
   dimostra niente.

   Uso:
     node verifica.mjs             esegue tutto
     node verifica.mjs --dettagli  mostra anche cosa e' passato
   ============================================================ */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { leggiFattura } from './fattura.js';

const QUI = dirname(fileURLToPath(import.meta.url));
const DETTAGLI = process.argv.includes('--dettagli');
const attese = JSON.parse(readFileSync(join(QUI, 'attese.json'), 'utf8'));

const arrotonda = n => Math.round(n * 100) / 100;
const somma = (elenco, campo) => arrotonda(elenco.reduce((a, x) => a + (x[campo] || 0), 0));

let prove = 0, cadute = 0;
const guasti = [];

function uguale(nome, ottenuto, atteso) {
  prove++;
  const ok = typeof atteso === 'number' && typeof ottenuto === 'number'
    ? Math.abs(ottenuto - atteso) < 0.005
    : JSON.stringify(ottenuto) === JSON.stringify(atteso);
  if (!ok) {
    cadute++;
    guasti.push(`${nome}\n        atteso   ${JSON.stringify(atteso)}\n        ottenuto ${JSON.stringify(ottenuto)}`);
  } else if (DETTAGLI) {
    console.log(`      ok  ${nome} = ${JSON.stringify(ottenuto)}`);
  }
  return ok;
}

function almeno(nome, ottenuto, minimo) {
  prove++;
  if (!(ottenuto >= minimo)) {
    cadute++;
    guasti.push(`${nome}\n        atteso   almeno ${minimo}\n        ottenuto ${ottenuto}`);
  } else if (DETTAGLI) {
    console.log(`      ok  ${nome} = ${ottenuto} (almeno ${minimo})`);
  }
}

/* Il corpus non e' un elenco scritto altrove: si legge la cartella.
   Cosi' un caso aggiunto senza attese fallisce subito invece di
   restare li' a non essere provato da nessuno. */
const file = readdirSync(join(QUI, 'casi')).filter(f => f.endsWith('.xml')).sort();
const senzaAttese = file.filter(f => !attese[f]);
if (senzaAttese.length) {
  console.error(`\n  Casi senza attese in attese.json: ${senzaAttese.join(', ')}`);
  console.error('  Ogni file in casi/ deve avere le sue attese, altrimenti non prova niente.\n');
  process.exit(1);
}

console.log(`\n  ${file.length} casi\n`);

for (const nome of file) {
  const atteso = attese[nome];
  const xml = readFileSync(join(QUI, 'casi', nome), 'utf8');
  const primaDelleCadute = cadute;

  let letto;
  try {
    letto = leggiFattura(xml);
  } catch (e) {
    cadute++; prove++;
    guasti.push(`${nome}: la lettura e' fallita\n        ${e.message}`);
    console.log(`  ROTTO  ${nome.padEnd(26)} ${atteso.descrizione || ''}`);
    continue;
  }

  const c = (campo, valore, riferimento) => {
    if (riferimento === undefined) return;
    uguale(`${nome} · ${campo}`, valore, riferimento);
  };

  c('fornitore', letto.fornitore?.denominazione, atteso.fornitore);
  c('fornitorePiva', letto.fornitore?.piva, atteso.fornitorePiva);
  c('cliente', letto.cliente?.denominazione, atteso.cliente);
  if (atteso.clienteSenzaPiva) c('cliente senza P.IVA', letto.cliente?.piva, null);
  c('documenti', letto.documenti.length, atteso.documenti);

  (atteso.doc || []).forEach((att, i) => {
    const d = letto.documenti[i];
    if (!d) {
      cadute++; prove++;
      guasti.push(`${nome} · documento ${i + 1} mancante`);
      return;
    }
    const p = `${nome} · doc ${i + 1}`;
    if (att.tipo !== undefined) uguale(`${p} · tipo`, d.tipo, att.tipo);
    if (att.tipoTesto !== undefined) uguale(`${p} · tipo in chiaro`, d.tipoTesto, att.tipoTesto);
    if (att.numero !== undefined) uguale(`${p} · numero`, d.numero, att.numero);
    if (att.data !== undefined) uguale(`${p} · data`, d.data, att.data);
    if (att.totale !== undefined) uguale(`${p} · totale`, d.totale, att.totale);
    if (att.righe !== undefined) uguale(`${p} · righe`, d.righe.length, att.righe);
    if (att.riepiloghi !== undefined) uguale(`${p} · riepiloghi`, d.riepilogo.length, att.riepiloghi);
    if (att.ddt !== undefined) uguale(`${p} · DDT collegati`, d.ddt.length, att.ddt);
    if (att.imponibileTotale !== undefined)
      uguale(`${p} · imponibile`, somma(d.riepilogo, 'imponibile'), att.imponibileTotale);
    if (att.impostaTotale !== undefined)
      uguale(`${p} · imposta`, somma(d.riepilogo, 'imposta'), att.impostaTotale);
    if (att.aliquote !== undefined)
      uguale(`${p} · aliquote`, d.riepilogo.map(r => r.aliquota), att.aliquote);
    if (att.natura !== undefined) uguale(`${p} · natura`, d.riepilogo[0]?.natura, att.natura);
    if (att.esigibilita !== undefined)
      uguale(`${p} · esigibilita`, d.riepilogo[0]?.esigibilita, att.esigibilita);
    if (att.ritenuta !== undefined) uguale(`${p} · ritenuta`, d.ritenuta?.importo, att.ritenuta);
    if (att.cassa !== undefined) uguale(`${p} · cassa`, d.cassa?.importo, att.cassa);
    if (att.bollo !== undefined) uguale(`${p} · bollo`, d.bollo?.importo, att.bollo);
    if (att.daPagare !== undefined)
      uguale(`${p} · da pagare`, somma(d.pagamento?.rate || [], 'importo'), att.daPagare);
    if (att.modalitaPagamento !== undefined)
      uguale(`${p} · modalita`, d.pagamento?.rate[0]?.modalitaTesto, att.modalitaPagamento);

    const allarmi = d.controlli.filter(x => x.esito === 'allarme').length;
    if (att.allarmi !== undefined) uguale(`${p} · allarmi`, allarmi, att.allarmi);
    if (att.allarmiMinimo !== undefined) almeno(`${p} · allarmi`, allarmi, att.allarmiMinimo);
  });

  const esito = cadute === primaDelleCadute ? '  ok   ' : '  ROTTO';
  console.log(`${esito} ${nome.padEnd(26)} ${atteso.descrizione || ''}`);
}

console.log(`\n  ${prove - cadute} verifiche superate su ${prove}`);

if (cadute) {
  console.error(`\n  ${cadute} verifiche fallite:\n`);
  for (const g of guasti) console.error(`    ${g}\n`);
  process.exit(1);
}
console.log('  Tutto a posto.\n');
