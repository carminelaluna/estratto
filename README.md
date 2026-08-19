# Estratto

Legge le **fatture elettroniche italiane** — XML e P7M, formato FatturaPA 1.2 — le
mostra in chiaro, ne controlla i conti e le esporta in CSV. Tutto dentro il browser:
il file non lascia il computer.

Secondo caso studio del laboratorio di [17Labs](https://17labs.it).

## Il problema

Dal 2019 la fattura fra imprese in Italia è un file XML. Arriva via PEC o dallo Sdi,
e chi la riceve **non può leggerla**: è marcatura, non un documento. I gestionali la
mostrano, ma solo dentro il gestionale; per una verifica veloce, per una fattura di un
fornitore nuovo, per un controllo prima di registrare, si finisce a caricarla su un
sito qualsiasi — un documento che contiene i dati dei propri clienti.

## Cosa fa

Trascini il file e vedi chi, cosa, quanto, con quale IVA e quando si paga. Codici
tradotti: `TD04` diventa *Nota di credito*, `MP05` diventa *Bonifico*, `N3.5` diventa
*Non imponibili — a seguito di dichiarazioni d'intento*.

E poi la parte che un visualizzatore non fa: **controlla i conti**. Lo schema dello
Sdi verifica che i campi ci siano, non che il 22 % di 100 faccia 22.

| Peso sul filo | **29 KB compressi**, tutti e nove gli esempi inclusi |
|---|---|
| Richieste di rete per leggere un file | **zero** |
| Dipendenze | **nessuna**, lettore XML compreso |
| Casi di prova | **9**, con l'esito atteso scritto a mano |
| Verifiche | **113** |

## I quattro controlli

1. **Imponibile più imposta contro il totale documento.** L'unica cosa che si aggiunge
   legittimamente è il bollo: se la differenza è quella, è una nota; altrimenti è un
   allarme.
2. **Imposta contro aliquota**, riepilogo per riepilogo. Più il caso di aliquota a zero
   senza codice Natura, che è lo scarto 00400 dello Sdi — fra i più frequenti in
   assoluto.
3. **Righe contro riepilogo**, raggruppando per aliquota. La differenza tipica è il
   contributo cassa, e se torna esattamente quello viene detto invece che segnalato.
4. **Rate contro quanto va davvero versato.** Non è il totale documento: con la
   scissione dei pagamenti l'IVA la versa l'ente, con la ritenuta d'acconto la
   trattiene il cliente. Uno strumento che segnala quei due casi come anomalie viene
   spento dopo tre fatture.

Il punto è tutto lì: un controllo che grida sui casi regolari non viene tenuto acceso,
e uno che tace sugli errori non serve a niente. La differenza fra `torna`, `nota` e
`attenzione` è il prodotto.

## Com'è fatto

```
fattura.js         parser XML, estrazione, controlli   (condiviso)
verifica.mjs       esegue i casi contro le attese      (Node)
attese.json        cosa deve uscire da ogni caso
casi/              9 fatture, di cui 2 rotte di proposito
index.html         la pagina
stile.css          il tema, autonomo
app.js             trascinamento, disegno, esportazione CSV
pubblica.mjs       prepara dist/ per host diversi da Pages
```

**`fattura.js` è un file solo**, usato da Node durante le prove e dal browser a ogni
file trascinato. Stessa ragione di sempre: se la lettura fosse scritta due volte, le
due versioni divergerebbero senza che niente fallisca — mostrerebbero solo numeri
diversi.

### Il parser XML è scritto a mano

`DOMParser` esiste nel browser ma non in Node, quindi usarlo vorrebbe dire una
dipendenza per le prove e codice diverso fra prova ed esecuzione. FatturaPA è un
formato rigido, generato da macchine, senza contenuto misto e senza entità
personalizzate: è uno dei pochi casi in cui scriverlo è più sicuro che importarlo.

Gestisce BOM, prefissi di spazio dei nomi, elementi autochiusi, entità numeriche e
CDATA — cose che capitano davvero nei file veri.

### I casi di prova

| | |
|---|---|
| `01-semplice` | una riga, una aliquota |
| `02-aliquote-miste` | 22 %, 10 % e 4 % con tre riepiloghi, due DDT collegati |
| `03-professionista` | cassa 4 %, ritenuta 20 %, bollo: tre differenze tutte legittime |
| `04-nota-credito` | TD04, importi positivi nel file |
| `05-non-imponibile` | aliquota zero legittima con natura N3.5 |
| `06-lotto-due-fatture` | un file, due fatture |
| `07-split-payment` | ente pubblico senza P. IVA, esigibilità S |
| `08-imposta-errata` | **rotto**: 22 % di 100 dichiarato 20,00 |
| `09-zero-senza-natura` | **rotto**: scarto 00400 |

Le attese in `attese.json` sono calcolate a mano leggendo l'XML, **non** copiate
dall'uscita del lettore: un banco di prova generato dal codice che deve provare misura
solo la coerenza del codice con sé stesso.

E la suite è stata provata rompendo il lettore di proposito: leggere solo la prima
fattura di un lotto, allargare la tolleranza aritmetica, ignorare il contributo cassa.
Tutte e tre le mutazioni vengono intercettate.

## Cosa non fa

**Non verifica la firma digitale** dei file `.p7m`. Ne estrae il contenuto per
leggerlo, ma non attesta chi li ha emessi né che non siano stati alterati. Per quello
serve un validatore di firma, che è un altro mestiere — e dirlo è più utile che
lasciarlo intendere.

L'estrazione dalla busta firmata è **pragmatica**: cerca l'XML dentro il PKCS#7 invece
di percorrere l'ASN.1. Funziona sui file veri, e quando non funziona lo dice.

## Autonomo

Nessun percorso esce dalla cartella, nessun file è condiviso con il sito di 17Labs,
nessuna richiesta va a un dominio esterno. I caratteri sono quelli di sistema.

Il tema è il terzo di fila e non somiglia agli altri due di proposito: il sito è
inchiostro scuro e ottone, Norma è carta calda e amaranto in carattere graziato, qui è
ardesia fredda e verde contabile, tutto tabulare. Il contenuto sono numeri in colonna,
e un importo che non si incolonna è un importo che non si confronta. Contrasto
verificato: 424 elementi, nessuno sotto la soglia WCAG AA nei due temi.

## Provare e ricostruire

```bash
npm test
```

Per guardarla: doppio click su **`anteprima.cmd`** (server locale sulla porta 8182).
Serve un server: da `file://` il browser blocca i moduli JavaScript. La pagina se ne
accorge e lo spiega, invece di restare muta.

## Cosa manca

- **L'indirizzo.** Il repository è pronto ma non è ancora pubblicato: manca il record
  DNS e la scheda sul sito.
- **Il PDF.** Era il formato di partenza dell'idea, poi accantonato: per misurare
  onestamente un estrattore da PDF servono fatture vere, e misurarlo su PDF generati da
  me significherebbe misurare me stesso. Resta la tappa naturale successiva, per i
  fornitori esteri e i DDT.
- **La fattura semplificata** (`FatturaElettronicaSemplificata`) è riconosciuta ma non
  ha casi di prova propri.

## Licenze

**Il codice è sotto licenza MIT** (vedi `LICENSE`). I file in `casi/` sono fatture
inventate da me a scopo di prova: nomi, partite IVA e importi non corrispondono a
nessuna azienda reale.

Il formato è definito dalle specifiche tecniche FatturaPA 1.2 dell'Agenzia delle
Entrate. Questo progetto è una dimostrazione tecnica, non uno strumento fiscale
certificato.
