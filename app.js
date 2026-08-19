/* ============================================================
   Estratto — l'interfaccia

   Tutta la lettura sta in fattura.js, che e' lo stesso file usato
   da verifica.mjs sotto Node. Qui c'e' solo: leggere i file
   trascinati, chiamare leggiFattura(), disegnare, esportare.

   Se un giorno la pagina mostrasse numeri diversi da quelli che
   `node verifica.mjs` dichiara corretti, il colpevole sarebbe in
   questo file — perche' il lettore, letteralmente, e' lo stesso.
   ============================================================ */
import { leggiFattura, estraiDaBusta } from './fattura.js';

const $ = s => document.querySelector(s);
const deposito = $('#deposito');
const esiti = $('#esiti');
const azioni = $('#azioni');
const conteggio = $('#conteggio');

let letti = [];   // { file, dati } oppure { file, errore }

/* ------------------------------------------------------------
   Formattazione: una volta sola, e sempre la stessa.
   Gli importi in italiano vogliono la virgola; le date arrivano
   in ISO e vanno girate, perche' "2026-03-12" davanti a un
   contabile non e' una data, e' una stringa.
   ------------------------------------------------------------ */
const euro = n => n == null ? '—'
  : n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataIt = s => {
  if (!s) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};
const perc = n => n == null ? '—' : `${n.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`;

const el = (tag, classe, testo) => {
  const n = document.createElement(tag);
  if (classe) n.className = classe;
  if (testo != null) n.textContent = testo;
  return n;
};

/* ------------------------------------------------------------
   Lettura dei file.

   Gli .xml si leggono come testo; i .p7m sono buste binarie e
   vanno aperte prima. Il tipo si decide dall'estensione ma con
   una rete: se la lettura come testo non trova una fattura, si
   riprova come busta. Capita che arrivino .xml che in realta'
   sono firmati, e viceversa.
   ------------------------------------------------------------ */
async function leggiFile(file) {
  const buffer = await file.arrayBuffer();
  const byte = new Uint8Array(buffer);
  const comeTesto = new TextDecoder('utf-8', { fatal: false }).decode(byte);

  const provaTesto = () => leggiFattura(comeTesto);
  const provaBusta = () => leggiFattura(estraiDaBusta(byte));

  const firmato = /\.p7m$/i.test(file.name);
  const ordine = firmato ? [provaBusta, provaTesto] : [provaTesto, provaBusta];

  let primoErrore = null;
  for (const tenta of ordine) {
    try { return tenta(); }
    catch (e) { primoErrore = primoErrore || e; }
  }
  throw primoErrore || new Error('File non leggibile');
}

async function accetta(fileList) {
  const nuovi = [...fileList];
  if (!nuovi.length) return;
  for (const f of nuovi) {
    try {
      letti.push({ file: f.name, dati: await leggiFile(f) });
    } catch (e) {
      letti.push({ file: f.name, errore: e.message });
    }
  }
  disegna();
}

/* ------------------------------------------------------------
   Disegno
   ------------------------------------------------------------ */
function tabellaRighe(doc) {
  const t = el('table');
  const thead = el('thead');
  const tr = el('tr');
  for (const [testo, destra] of [['#', false], ['Descrizione', false], ['Q.tà', true],
                                 ['U.m.', false], ['Prezzo', true], ['Totale', true], ['IVA', true]]) {
    const th = el('th', destra ? 'destra' : null, testo);
    tr.append(th);
  }
  thead.append(tr);
  t.append(thead);

  const tbody = el('tbody');
  for (const r of doc.righe) {
    const riga = el('tr');
    riga.append(el('td', 'n', r.n ?? ''));
    const desc = el('td', 'descrizione', r.descrizione || '');
    if (r.natura) {
      desc.append(document.createTextNode(' '));
      desc.append(el('span', 'pillola', `${r.natura} · ${r.naturaTesto}`));
    }
    riga.append(desc);
    riga.append(el('td', 'destra n', r.quantita == null ? '—' : euro(r.quantita)));
    riga.append(el('td', null, r.unitaMisura || ''));
    riga.append(el('td', 'destra n', euro(r.prezzoUnitario)));
    riga.append(el('td', 'destra n', euro(r.prezzoTotale)));
    riga.append(el('td', 'destra n', perc(r.aliquota)));
    tbody.append(riga);
  }
  t.append(tbody);
  return t;
}

function tabellaRiepilogo(doc) {
  const t = el('table');
  const thead = el('thead');
  const tr = el('tr');
  for (const [testo, destra] of [['Aliquota', true], ['Natura', false],
                                 ['Imponibile', true], ['Imposta', true], ['Esigibilità', false]]) {
    tr.append(el('th', destra ? 'destra' : null, testo));
  }
  thead.append(tr);
  t.append(thead);

  const tbody = el('tbody');
  for (const r of doc.riepilogo) {
    const riga = el('tr');
    riga.append(el('td', 'destra n', perc(r.aliquota)));
    riga.append(el('td', null, r.natura ? `${r.natura} — ${r.naturaTesto}` : ''));
    riga.append(el('td', 'destra n', euro(r.imponibile)));
    riga.append(el('td', 'destra n', euro(r.imposta)));
    riga.append(el('td', null, r.esigibilita ? r.esigibilitaTesto : ''));
    tbody.append(riga);
  }
  t.append(tbody);

  const tfoot = el('tfoot');
  const tr2 = el('tr');
  tr2.append(el('td', null, 'Totale'));
  tr2.append(el('td'));
  tr2.append(el('td', 'destra n', euro(doc.riepilogo.reduce((a, r) => a + (r.imponibile || 0), 0))));
  tr2.append(el('td', 'destra n', euro(doc.riepilogo.reduce((a, r) => a + (r.imposta || 0), 0))));
  tr2.append(el('td'));
  tfoot.append(tr2);
  t.append(tfoot);
  return t;
}

function sezione(titolo, contenuto) {
  const s = el('div', 'sezione');
  s.append(el('span', 'targhetta', titolo));
  const wrap = el('div', 'scroll-x');
  wrap.append(contenuto);
  s.append(wrap);
  return s;
}

function parte(ruolo, a) {
  const p = el('div', 'parte');
  p.append(el('span', 'targhetta', ruolo));
  p.append(el('h3', null, a?.denominazione || '—'));
  const d = el('div', 'dettaglio');
  const righe = [];
  if (a?.piva) righe.push(`P. IVA ${a.piva}`);
  if (a?.codiceFiscale && a.codiceFiscale !== a.piva) righe.push(`C.F. ${a.codiceFiscale}`);
  if (a?.indirizzo) righe.push(a.indirizzo);
  if (a?.regimeFiscale) righe.push(`${a.regimeFiscale} — ${a.regimeFiscaleTesto}`);
  righe.forEach((r, i) => {
    if (i) d.append(el('br'));
    d.append(el('span', /^(P\. IVA|C\.F\.)/.test(r) ? 'n' : null, r));
  });
  p.append(d);
  return p;
}

function disegnaDocumento(nomeFile, testata, doc) {
  const box = el('article', 'documento');

  const testa = el('div', 'doc__testa');
  testa.append(el('span', 'doc__tipo', `${doc.tipo} · ${doc.tipoTesto}`));
  testa.append(el('span', 'doc__numero n', doc.numero || '—'));
  testa.append(el('span', 'doc__data', dataIt(doc.data)));
  testa.append(el('span', 'doc__totale n', `${euro(doc.totale)} ${doc.divisa}`));
  testa.append(el('span', 'doc__file', nomeFile));
  box.append(testa);

  const parti = el('div', 'parti');
  parti.append(parte('Fornitore', testata.fornitore));
  parti.append(parte('Cliente', testata.cliente));
  box.append(parti);

  if (doc.causale.length) {
    const s = el('div', 'sezione');
    s.append(el('span', 'targhetta', 'Causale'));
    doc.causale.forEach(c => s.append(el('p', null, c)));
    box.append(s);
  }

  if (doc.righe.length) box.append(sezione('Righe', tabellaRighe(doc)));
  if (doc.riepilogo.length) box.append(sezione('Riepilogo IVA', tabellaRiepilogo(doc)));

  // trattenute e aggiunte, solo se ci sono
  const extra = [];
  if (doc.cassa) extra.push(`Cassa previdenziale ${perc(doc.cassa.aliquota)}: ${euro(doc.cassa.importo)}`);
  if (doc.ritenuta) extra.push(`Ritenuta ${perc(doc.ritenuta.aliquota)} (${doc.ritenuta.tipoTesto}): −${euro(doc.ritenuta.importo)}`);
  if (doc.bollo) extra.push(`Bollo: ${euro(doc.bollo.importo)}`);
  if (extra.length) {
    const s = el('div', 'sezione');
    s.append(el('span', 'targhetta', 'Trattenute e aggiunte'));
    extra.forEach(t => s.append(el('p', 'n', t)));
    box.append(s);
  }

  if (doc.pagamento?.rate.length) {
    const t = el('table');
    const thead = el('thead'); const tr = el('tr');
    for (const [testo, destra] of [['Modalità', false], ['Scadenza', false],
                                   ['Importo', true], ['IBAN', false]]) {
      tr.append(el('th', destra ? 'destra' : null, testo));
    }
    thead.append(tr); t.append(thead);
    const tbody = el('tbody');
    for (const r of doc.pagamento.rate) {
      const riga = el('tr');
      riga.append(el('td', null, r.modalita ? `${r.modalita} — ${r.modalitaTesto}` : '—'));
      riga.append(el('td', 'n', dataIt(r.scadenza)));
      riga.append(el('td', 'destra n', euro(r.importo)));
      riga.append(el('td', 'n', r.iban || ''));
      tbody.append(riga);
    }
    t.append(tbody);
    box.append(sezione(
      doc.pagamento.condizioni ? `Pagamento — ${doc.pagamento.condizioniTesto}` : 'Pagamento', t));
  }

  if (doc.ddt.length || doc.ordini.length) {
    const s = el('div', 'sezione');
    s.append(el('span', 'targhetta', 'Documenti collegati'));
    doc.ddt.forEach(d => s.append(el('p', 'n', `DDT ${d.numero || '—'} del ${dataIt(d.data)}`)));
    doc.ordini.forEach(o => s.append(el('p', 'n', `Ordine ${o.id || '—'} del ${dataIt(o.data)}`)));
    box.append(s);
  }

  const s = el('div', 'sezione');
  s.append(el('span', 'targhetta', 'Controlli sui conti'));
  const lista = el('div', 'controlli');
  const nomi = { ok: 'torna', nota: 'nota', allarme: 'attenzione' };
  for (const c of doc.controlli) {
    const riga = el('div', `controllo controllo--${c.esito}`);
    riga.append(el('b', null, nomi[c.esito]));
    riga.append(el('span', null, c.testo));
    lista.append(riga);
  }
  if (!doc.controlli.length) lista.append(el('p', null, 'Niente da confrontare in questo documento.'));
  s.append(lista);
  box.append(s);

  return box;
}

function disegna() {
  esiti.replaceChildren();
  let documenti = 0, allarmi = 0;

  for (const voce of letti) {
    if (voce.errore) {
      const g = el('div', 'guasto');
      g.append(el('b', null, voce.file));
      g.append(document.createTextNode(voce.errore));
      esiti.append(g);
      continue;
    }
    for (const doc of voce.dati.documenti) {
      documenti++;
      allarmi += doc.controlli.filter(c => c.esito === 'allarme').length;
      esiti.append(disegnaDocumento(voce.file, voce.dati, doc));
    }
  }

  azioni.hidden = !letti.length;
  conteggio.textContent = documenti
    ? `${documenti} document${documenti === 1 ? 'o' : 'i'} · ${letti.length} file`
      + (allarmi ? ` · ${allarmi} da controllare` : ' · conti a posto')
    : `${letti.length} file, nessun documento leggibile`;
}

/* ------------------------------------------------------------
   Esportazione CSV.

   Punto e virgola come separatore e virgola decimale: e' quello
   che Excel italiano apre senza chiedere niente. La virgola come
   separatore, con la nostra virgola decimale, produrrebbe colonne
   sballate — ed e' il motivo per cui meta' degli export "non
   funzionano" con i clienti italiani.
   ------------------------------------------------------------ */
const csvCampo = v => {
  const s = v == null ? '' : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvNumero = n => n == null ? '' : String(n.toFixed(2)).replace('.', ',');

function scarica(nome, righe) {
  const testo = righe.map(r => r.map(csvCampo).join(';')).join('\r\n');
  // BOM: senza, Excel apre il file in ANSI e sbaglia tutti gli accenti
  const blob = new Blob(['﻿' + testo], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvDocumenti() {
  const righe = [['File', 'Tipo', 'Descrizione tipo', 'Numero', 'Data', 'Fornitore',
    'P.IVA fornitore', 'Cliente', 'P.IVA cliente', 'Imponibile', 'Imposta', 'Totale',
    'Ritenuta', 'Divisa', 'Allarmi']];
  for (const v of letti) {
    if (!v.dati) continue;
    for (const d of v.dati.documenti) {
      righe.push([
        v.file, d.tipo, d.tipoTesto, d.numero, d.data,
        v.dati.fornitore?.denominazione, v.dati.fornitore?.piva,
        v.dati.cliente?.denominazione, v.dati.cliente?.piva,
        csvNumero(d.riepilogo.reduce((a, r) => a + (r.imponibile || 0), 0)),
        csvNumero(d.riepilogo.reduce((a, r) => a + (r.imposta || 0), 0)),
        csvNumero(d.totale), csvNumero(d.ritenuta?.importo), d.divisa,
        d.controlli.filter(c => c.esito === 'allarme').length
      ]);
    }
  }
  scarica('fatture-riepilogo.csv', righe);
}

function csvRighe() {
  const righe = [['File', 'Numero', 'Data', 'Fornitore', 'Riga', 'Descrizione',
    'Quantità', 'U.m.', 'Prezzo unitario', 'Prezzo totale', 'Aliquota', 'Natura']];
  for (const v of letti) {
    if (!v.dati) continue;
    for (const d of v.dati.documenti) {
      for (const r of d.righe) {
        righe.push([
          v.file, d.numero, d.data, v.dati.fornitore?.denominazione,
          r.n, r.descrizione, csvNumero(r.quantita), r.unitaMisura,
          csvNumero(r.prezzoUnitario), csvNumero(r.prezzoTotale),
          csvNumero(r.aliquota), r.natura
        ]);
      }
    }
  }
  scarica('fatture-righe.csv', righe);
}

/* ------------------------------------------------------------
   Esempi pronti.

   I file stanno in casi/ e sono gli stessi che verifica.mjs usa
   per le prove: quello che vedi qui e' esattamente quello su cui
   il lettore e' misurato, non una versione addomesticata per la
   vetrina.
   ------------------------------------------------------------ */
const ESEMPI = [
  ['Fattura semplice', '01-semplice.xml'],
  ['Tre aliquote', '02-aliquote-miste.xml'],
  ['Parcella con ritenuta', '03-professionista.xml'],
  ['Nota di credito', '04-nota-credito.xml'],
  ['Due fatture in un file', '06-lotto-due-fatture.xml'],
  ['Con un errore nei conti', '08-imposta-errata.xml']
];

async function caricaEsempio(nome) {
  try {
    const risposta = await fetch('casi/' + nome);
    if (!risposta.ok) throw new Error('non trovato');
    const testo = await risposta.text();
    letti.push({ file: nome, dati: leggiFattura(testo) });
  } catch (e) {
    letti.push({ file: nome, errore: `Esempio non caricato: ${e.message}` });
  }
  disegna();
}

const casaEsempi = $('#esempi');
for (const [etichetta, nome] of ESEMPI) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = etichetta;
  b.addEventListener('click', () => caricaEsempio(nome));
  casaEsempi.append(b);
}

/* ------------------------------------------------------------
   Eventi
   ------------------------------------------------------------ */
const campoFile = $('#file');
$('#scegli').addEventListener('click', () => campoFile.click());
campoFile.addEventListener('change', () => { accetta(campoFile.files); campoFile.value = ''; });

for (const evento of ['dragenter', 'dragover']) {
  deposito.addEventListener(evento, e => {
    e.preventDefault(); deposito.classList.add('sopra');
  });
}
for (const evento of ['dragleave', 'drop']) {
  deposito.addEventListener(evento, e => {
    e.preventDefault(); deposito.classList.remove('sopra');
  });
}
deposito.addEventListener('drop', e => {
  if (e.dataTransfer?.files?.length) accetta(e.dataTransfer.files);
});

/* Trascinare un file fuori dal riquadro apre il file nel browser e
   fa perdere la pagina: si annulla ovunque tranne che nel deposito. */
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => { if (!deposito.contains(e.target)) e.preventDefault(); });

$('#csv-doc').addEventListener('click', csvDocumenti);
$('#csv-righe').addEventListener('click', csvRighe);
$('#pulisci').addEventListener('click', () => { letti = []; disegna(); });

$('#tema').addEventListener('click', () => {
  const d = document.documentElement;
  const prossimo = d.getAttribute('data-tema') === 'chiaro' ? 'scuro' : 'chiaro';
  d.setAttribute('data-tema', prossimo);
  try { localStorage.setItem('estratto-tema', prossimo); } catch (e) {}
});

// segnale per la rete di sicurezza in index.html
window.__estrattoPronto = true;
