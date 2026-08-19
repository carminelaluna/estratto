/* ============================================================
   Estratto — lettura della fattura elettronica italiana

   Un file solo, usato da due parti:
     verifica.mjs  (Node, in fase di prova)  controlla i casi
     app.js        (browser, a ogni file)    legge e mostra

   Stessa ragione di sempre: se la lettura fosse scritta due
   volte, prima o poi le due versioni divergerebbero e nessuno
   se ne accorgerebbe, perche' non fallirebbe niente — mostrerebbe
   soltanto un numero diverso da quello vero.

   Perche' un parser XML scritto a mano
   ------------------------------------
   DOMParser esiste nel browser ma non in Node, quindi usarlo
   vorrebbe dire una dipendenza esterna per le prove e un codice
   diverso fra prova ed esecuzione. FatturaPA e' un formato
   rigido, generato da macchine, senza contenuto misto e senza
   entita' personalizzate: e' uno dei pochi casi in cui scrivere
   il parser e' piu' sicuro che importarne uno.

   Cosa gestisce, perche' capita davvero:
     - BOM in testa al file
     - dichiarazione <?xml ... ?> e commenti
     - prefissi di spazio dei nomi (p:FatturaElettronica)
     - elementi autochiusi
     - entita' standard e numeriche (&amp; &#233; &#xE9;)
     - CDATA, che nelle fatture non dovrebbe esserci ma costa
       dieci righe metterlo al sicuro
   ============================================================ */

/* ------------------------------------------------------------
   1 — Parser XML
   ------------------------------------------------------------ */
const ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodifica(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (intero, corpo) => {
    if (corpo[0] === '#') {
      const n = corpo[1] === 'x' || corpo[1] === 'X'
        ? parseInt(corpo.slice(2), 16)
        : parseInt(corpo.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : intero;
    }
    return corpo in ENTITA ? ENTITA[corpo] : intero;
  });
}

/* Il nome locale: da "p:FatturaElettronica" si tiene
   "FatturaElettronica". Lo spazio dei nomi non serve a niente in
   questo formato, e ignorarlo evita di dover indovinare quale
   prefisso ha usato il gestionale che ha emesso il file. */
const locale = nome => {
  const i = nome.indexOf(':');
  return i === -1 ? nome : nome.slice(i + 1);
};

export function analizzaXml(testo) {
  if (testo.charCodeAt(0) === 0xfeff) testo = testo.slice(1);   // BOM

  const radice = { nome: '#radice', attributi: {}, figli: [], testo: '' };
  const pila = [radice];
  let i = 0;

  while (i < testo.length) {
    const apertura = testo.indexOf('<', i);
    if (apertura === -1) break;

    // testo fra due tag
    if (apertura > i) {
      const contenuto = testo.slice(i, apertura);
      if (contenuto.trim()) pila[pila.length - 1].testo += decodifica(contenuto);
    }

    // dichiarazioni, commenti, sezioni marcate
    if (testo.startsWith('<?', apertura)) { i = salta(testo, apertura, '?>'); continue; }
    if (testo.startsWith('<!--', apertura)) { i = salta(testo, apertura, '-->'); continue; }
    if (testo.startsWith('<![CDATA[', apertura)) {
      const fine = testo.indexOf(']]>', apertura);
      const f = fine === -1 ? testo.length : fine;
      pila[pila.length - 1].testo += testo.slice(apertura + 9, f);
      i = fine === -1 ? testo.length : fine + 3;
      continue;
    }
    if (testo.startsWith('<!', apertura)) { i = salta(testo, apertura, '>'); continue; }

    const chiusura = testo.indexOf('>', apertura);
    if (chiusura === -1) throw new Error('XML troncato: manca la chiusura di un tag');
    let dentro = testo.slice(apertura + 1, chiusura);
    i = chiusura + 1;

    // tag di chiusura
    if (dentro[0] === '/') {
      const nome = locale(dentro.slice(1).trim());
      // si risale fino al tag corrispondente: un file malformato non
      // deve mandare in crisi la pila
      for (let k = pila.length - 1; k > 0; k--) {
        if (pila[k].nome === nome) { pila.length = k; break; }
      }
      continue;
    }

    const autochiuso = dentro.endsWith('/');
    if (autochiuso) dentro = dentro.slice(0, -1);

    const spazio = dentro.search(/\s/);
    const nome = locale((spazio === -1 ? dentro : dentro.slice(0, spazio)).trim());
    const attributi = {};
    if (spazio !== -1) {
      const re = /([\w:.-]+)\s*=\s*"([^"]*)"|([\w:.-]+)\s*=\s*'([^']*)'/g;
      let m;
      while ((m = re.exec(dentro)) !== null) {
        attributi[locale(m[1] || m[3])] = decodifica(m[2] ?? m[4]);
      }
    }

    const nodo = { nome, attributi, figli: [], testo: '' };
    pila[pila.length - 1].figli.push(nodo);
    if (!autochiuso) pila.push(nodo);
  }

  if (!radice.figli.length) throw new Error('Nessun elemento XML trovato nel file');
  return radice.figli[0];
}

function salta(testo, da, chiusura) {
  const fine = testo.indexOf(chiusura, da);
  return fine === -1 ? testo.length : fine + chiusura.length;
}

/* ---- accesso all'albero, tollerante ------------------------- */
const figlio = (nodo, ...percorso) => {
  let n = nodo;
  for (const p of percorso) {
    if (!n) return null;
    n = n.figli.find(f => f.nome === p) || null;
  }
  return n;
};
const figliTutti = (nodo, nome) => (nodo ? nodo.figli.filter(f => f.nome === nome) : []);
const val = (nodo, ...percorso) => {
  const n = figlio(nodo, ...percorso);
  return n ? n.testo.trim() : '';
};
const num = (nodo, ...percorso) => {
  const t = val(nodo, ...percorso);
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/* ------------------------------------------------------------
   2 — Tabelle dei codici

   E' la parte che rende il file leggibile a una persona. Un
   gestionale scrive "MP05" e "RF19": senza la traduzione, il
   documento resta illeggibile esattamente come lo era prima.
   Fonte: specifiche tecniche FatturaPA 1.2.
   ------------------------------------------------------------ */
export const TABELLE = {
  tipoDocumento: {
    TD01: 'Fattura', TD02: 'Acconto su fattura', TD03: 'Acconto su parcella',
    TD04: 'Nota di credito', TD05: 'Nota di debito', TD06: 'Parcella',
    TD16: 'Integrazione fattura reverse charge interno',
    TD17: 'Integrazione/autofattura per acquisto servizi dall\'estero',
    TD18: 'Integrazione per acquisto beni intracomunitari',
    TD19: 'Integrazione/autofattura per acquisto beni ex art. 17 c.2',
    TD20: 'Autofattura per regolarizzazione', TD21: 'Autofattura per splafonamento',
    TD22: 'Estrazione beni da deposito IVA', TD23: 'Estrazione beni da deposito IVA con versamento',
    TD24: 'Fattura differita', TD25: 'Fattura differita art. 21 c.4 t.p.',
    TD26: 'Cessione di beni ammortizzabili', TD27: 'Fattura per autoconsumo',
    TD28: 'Acquisti da San Marino con IVA'
  },
  modalitaPagamento: {
    MP01: 'Contanti', MP02: 'Assegno', MP03: 'Assegno circolare', MP04: 'Contanti presso tesoreria',
    MP05: 'Bonifico', MP06: 'Vaglia cambiario', MP07: 'Bollettino bancario', MP08: 'Carta di pagamento',
    MP09: 'RID', MP10: 'RID utenze', MP11: 'RID veloce', MP12: 'RIBA', MP13: 'MAV',
    MP14: 'Quietanza erario', MP15: 'Giroconto su conti di contabilita\' speciale',
    MP16: 'Domiciliazione bancaria', MP17: 'Domiciliazione postale',
    MP18: 'Bollettino di c/c postale', MP19: 'SEPA Direct Debit', MP20: 'SEPA Core',
    MP21: 'SEPA B2B', MP22: 'Trattenuta su somme gia\' riscosse', MP23: 'PagoPA'
  },
  condizioniPagamento: {
    TP01: 'Pagamento a rate', TP02: 'Pagamento completo', TP03: 'Anticipo'
  },
  natura: {
    N1: 'Escluse ex art. 15', N2: 'Non soggette',
    'N2.1': 'Non soggette ad IVA ex artt. da 7 a 7-septies',
    'N2.2': 'Non soggette — altri casi', N3: 'Non imponibili',
    'N3.1': 'Non imponibili — esportazioni', 'N3.2': 'Non imponibili — cessioni intracomunitarie',
    'N3.3': 'Non imponibili — cessioni verso San Marino',
    'N3.4': 'Non imponibili — operazioni assimilate alle esportazioni',
    'N3.5': 'Non imponibili — a seguito di dichiarazioni d\'intento',
    'N3.6': 'Non imponibili — altre operazioni che non concorrono al plafond',
    N4: 'Esenti', N5: 'Regime del margine / IVA non esposta',
    N6: 'Inversione contabile (reverse charge)',
    'N6.1': 'Inversione contabile — rottami', 'N6.2': 'Inversione contabile — oro e argento',
    'N6.3': 'Inversione contabile — subappalto edilizia', 'N6.4': 'Inversione contabile — fabbricati',
    'N6.5': 'Inversione contabile — telefoni cellulari', 'N6.6': 'Inversione contabile — elettronica',
    'N6.7': 'Inversione contabile — prestazioni comparto edile',
    'N6.8': 'Inversione contabile — settore energetico',
    'N6.9': 'Inversione contabile — altri casi',
    N7: 'IVA assolta in altro Stato UE'
  },
  esigibilitaIVA: { I: 'Immediata', D: 'Differita', S: 'Scissione dei pagamenti (split payment)' },
  regimeFiscale: {
    RF01: 'Ordinario', RF02: 'Contribuenti minimi', RF04: 'Agricoltura e pesca',
    RF05: 'Vendita sali e tabacchi', RF06: 'Commercio fiammiferi', RF07: 'Editoria',
    RF08: 'Gestione servizi telefonia', RF09: 'Rivendita documenti di trasporto',
    RF10: 'Intrattenimenti e giochi', RF11: 'Agenzie viaggi e turismo', RF12: 'Agriturismo',
    RF13: 'Vendite a domicilio', RF14: 'Rivendita beni usati', RF15: 'Agenzie vendite all\'asta',
    RF16: 'IVA per cassa P.A.', RF17: 'IVA per cassa', RF18: 'Altro',
    RF19: 'Regime forfettario'
  },
  tipoRitenuta: {
    RT01: 'Ritenuta persone fisiche', RT02: 'Ritenuta persone giuridiche',
    RT03: 'Contributo INPS', RT04: 'Contributo ENASARCO', RT05: 'Contributo ENPAM',
    RT06: 'Altro contributo previdenziale'
  }
};

const etichetta = (tabella, codice) =>
  codice ? (TABELLE[tabella][codice] || 'codice non riconosciuto') : '';

/* ------------------------------------------------------------
   3 — Estrazione
   ------------------------------------------------------------ */
function anagrafica(nodo) {
  if (!nodo) return null;
  const dati = figlio(nodo, 'DatiAnagrafici');
  const ana = figlio(dati, 'Anagrafica');
  const denominazione = val(ana, 'Denominazione')
    || [val(ana, 'Nome'), val(ana, 'Cognome')].filter(Boolean).join(' ');
  const paese = val(dati, 'IdFiscaleIVA', 'IdPaese');
  const codice = val(dati, 'IdFiscaleIVA', 'IdCodice');
  const sede = figlio(nodo, 'Sede');
  return {
    denominazione: denominazione || null,
    piva: codice ? `${paese}${codice}` : null,
    codiceFiscale: val(dati, 'CodiceFiscale') || null,
    regimeFiscale: val(dati, 'RegimeFiscale') || null,
    regimeFiscaleTesto: etichetta('regimeFiscale', val(dati, 'RegimeFiscale')),
    indirizzo: sede ? [
      [val(sede, 'Indirizzo'), val(sede, 'NumeroCivico')].filter(Boolean).join(' '),
      [val(sede, 'CAP'), val(sede, 'Comune')].filter(Boolean).join(' '),
      val(sede, 'Provincia') ? `(${val(sede, 'Provincia')})` : '',
      val(sede, 'Nazione') && val(sede, 'Nazione') !== 'IT' ? val(sede, 'Nazione') : ''
    ].filter(Boolean).join(', ') : null
  };
}

function corpo(body) {
  const generali = figlio(body, 'DatiGenerali', 'DatiGeneraliDocumento');
  const beni = figlio(body, 'DatiBeniServizi');

  const righe = figliTutti(beni, 'DettaglioLinee').map(l => ({
    n: num(l, 'NumeroLinea'),
    descrizione: val(l, 'Descrizione'),
    quantita: num(l, 'Quantita'),
    unitaMisura: val(l, 'UnitaMisura') || null,
    prezzoUnitario: num(l, 'PrezzoUnitario'),
    prezzoTotale: num(l, 'PrezzoTotale'),
    aliquota: num(l, 'AliquotaIVA'),
    natura: val(l, 'Natura') || null,
    naturaTesto: etichetta('natura', val(l, 'Natura')),
    sconti: figliTutti(l, 'ScontoMaggiorazione').map(s => ({
      tipo: val(s, 'Tipo'),
      percentuale: num(s, 'Percentuale'),
      importo: num(s, 'Importo')
    }))
  }));

  const riepilogo = figliTutti(beni, 'DatiRiepilogo').map(r => ({
    aliquota: num(r, 'AliquotaIVA'),
    natura: val(r, 'Natura') || null,
    naturaTesto: etichetta('natura', val(r, 'Natura')),
    imponibile: num(r, 'ImponibileImporto'),
    imposta: num(r, 'Imposta'),
    esigibilita: val(r, 'EsigibilitaIVA') || null,
    esigibilitaTesto: etichetta('esigibilitaIVA', val(r, 'EsigibilitaIVA')),
    riferimentoNormativo: val(r, 'RiferimentoNormativo') || null
  }));

  const ritenutaNodo = figlio(generali, 'DatiRitenuta');
  const cassaNodo = figlio(generali, 'DatiCassaPrevidenziale');
  const bolloNodo = figlio(generali, 'DatiBollo');
  const pagamento = figlio(body, 'DatiPagamento');

  const tipo = val(generali, 'TipoDocumento');

  return {
    tipo,
    tipoTesto: etichetta('tipoDocumento', tipo),
    numero: val(generali, 'Numero') || null,
    data: val(generali, 'Data') || null,
    divisa: val(generali, 'Divisa') || 'EUR',
    totale: num(generali, 'ImportoTotaleDocumento'),
    causale: figliTutti(generali, 'Causale').map(c => c.testo.trim()).filter(Boolean),
    righe,
    riepilogo,
    ritenuta: ritenutaNodo ? {
      tipo: val(ritenutaNodo, 'TipoRitenuta') || null,
      tipoTesto: etichetta('tipoRitenuta', val(ritenutaNodo, 'TipoRitenuta')),
      importo: num(ritenutaNodo, 'ImportoRitenuta'),
      aliquota: num(ritenutaNodo, 'AliquotaRitenuta'),
      causale: val(ritenutaNodo, 'CausalePagamento') || null
    } : null,
    cassa: cassaNodo ? {
      tipo: val(cassaNodo, 'TipoCassa') || null,
      aliquota: num(cassaNodo, 'AlCassa'),
      importo: num(cassaNodo, 'ImportoContributoCassa'),
      imponibile: num(cassaNodo, 'ImponibileCassa'),
      aliquotaIVA: num(cassaNodo, 'AliquotaIVA')
    } : null,
    bollo: bolloNodo ? {
      assolto: val(bolloNodo, 'BolloVirtuale') === 'SI',
      importo: num(bolloNodo, 'ImportoBollo')
    } : null,
    ddt: figliTutti(figlio(body, 'DatiGenerali'), 'DatiDDT').map(d => ({
      numero: val(d, 'NumeroDDT') || null,
      data: val(d, 'DataDDT') || null
    })),
    ordini: figliTutti(figlio(body, 'DatiGenerali'), 'DatiOrdineAcquisto').map(o => ({
      id: val(o, 'IdDocumento') || null,
      data: val(o, 'Data') || null
    })),
    pagamento: pagamento ? {
      condizioni: val(pagamento, 'CondizioniPagamento') || null,
      condizioniTesto: etichetta('condizioniPagamento', val(pagamento, 'CondizioniPagamento')),
      rate: figliTutti(pagamento, 'DettaglioPagamento').map(d => ({
        modalita: val(d, 'ModalitaPagamento') || null,
        modalitaTesto: etichetta('modalitaPagamento', val(d, 'ModalitaPagamento')),
        scadenza: val(d, 'DataScadenzaPagamento') || null,
        importo: num(d, 'ImportoPagamento'),
        iban: val(d, 'IBAN') || null
      }))
    } : null
  };
}

/* ------------------------------------------------------------
   4 — Controlli aritmetici

   La parte che trasforma un visualizzatore in uno strumento. Un
   file puo' essere validissimo per lo schema e avere i conti
   sbagliati: lo schema controlla la forma, non la somma.

   La tolleranza e' di un centesimo perche' gli arrotondamenti
   per aliquota sono legittimi e ricorrenti.

   Nota di onesta': una differenza non e' automaticamente un
   errore. Il totale documento puo' legittimamente includere
   bollo e cassa, e la ritenuta si sottrae al pagamento e non al
   totale. Per questo i controlli distinguono "non torna" da
   "attenzione", e spiegano invece di sentenziare.
   ------------------------------------------------------------ */
const TOLLERANZA = 0.011;
const arrotonda = n => Math.round(n * 100) / 100;

function controlla(doc) {
  const esiti = [];
  const dice = (esito, testo) => esiti.push({ esito, testo });

  // 1 — imponibile + imposta contro totale documento
  if (doc.riepilogo.length && doc.totale != null) {
    const somma = arrotonda(doc.riepilogo.reduce(
      (a, r) => a + (r.imponibile || 0) + (r.imposta || 0), 0));
    const scarto = arrotonda(doc.totale - somma);
    if (Math.abs(scarto) <= TOLLERANZA) {
      dice('ok', `Imponibile piu' imposta fa ${somma.toFixed(2)}, come il totale documento.`);
    } else {
      /* Solo il bollo si aggiunge legittimamente a imponibile piu'
         imposta. Il contributo cassa e' gia' dentro l'imponibile, e
         la ritenuta si sottrae al pagamento, non al totale.

         La prima versione elencava tutto quello che c'era nel
         documento — "puo' dipendere da bollo 2,00 e ritenuta
         200,00" — davanti a uno scarto di due euro che era tutto
         bollo. Uno strumento di verifica che butta li' cause
         possibili sbagliate insegna a ignorarlo. */
      const bollo = doc.bollo?.importo || 0;
      if (bollo && Math.abs(arrotonda(scarto - bollo)) <= TOLLERANZA) {
        dice('nota', `Imponibile piu' imposta fa ${somma.toFixed(2)}, il totale dichiarato e' `
          + `${doc.totale.toFixed(2)}: la differenza e' il bollo.`);
      } else {
        dice('allarme', `Imponibile piu' imposta fa ${somma.toFixed(2)}, il totale dichiarato e' `
          + `${doc.totale.toFixed(2)}: differenza di ${scarto.toFixed(2)} non spiegata`
          + (bollo ? ` dal bollo di ${bollo.toFixed(2)}.` : '.'));
      }
    }
  }

  // 2 — imposta contro aliquota, riepilogo per riepilogo
  for (const r of doc.riepilogo) {
    if (r.imponibile == null || r.imposta == null || r.aliquota == null) continue;
    const attesa = arrotonda(r.imponibile * r.aliquota / 100);
    if (Math.abs(attesa - r.imposta) > TOLLERANZA) {
      dice('allarme', `Aliquota ${r.aliquota}%: su ${r.imponibile.toFixed(2)} l'imposta `
        + `dovrebbe essere ${attesa.toFixed(2)}, nel file e' ${r.imposta.toFixed(2)}.`);
    }
    if (r.aliquota === 0 && !r.natura) {
      dice('allarme', 'Aliquota a zero senza codice Natura: lo Sdi scarta il file (errore 00400).');
    }
  }

  // 3 — righe contro riepilogo, raggruppando per aliquota
  const perAliquota = new Map();
  for (const l of doc.righe) {
    if (l.aliquota == null || l.prezzoTotale == null) continue;
    perAliquota.set(l.aliquota, arrotonda((perAliquota.get(l.aliquota) || 0) + l.prezzoTotale));
  }
  for (const r of doc.riepilogo) {
    if (r.aliquota == null || r.imponibile == null) continue;
    const daRighe = perAliquota.get(r.aliquota);
    if (daRighe == null) continue;
    // cassa e sconti generali entrano nell'imponibile ma non nelle righe
    const scarto = arrotonda(r.imponibile - daRighe);
    if (Math.abs(scarto) > TOLLERANZA) {
      const cassa = doc.cassa?.importo;
      const spiegabile = cassa != null && Math.abs(arrotonda(scarto - cassa)) <= TOLLERANZA;
      dice(spiegabile ? 'nota' : 'allarme',
        `Aliquota ${r.aliquota}%: le righe sommano ${daRighe.toFixed(2)}, il riepilogo `
        + `dichiara ${r.imponibile.toFixed(2)}.`
        + (spiegabile ? ` La differenza e' il contributo cassa.` : ''));
    }
  }

  /* 4 — rate contro quello che il cliente deve davvero versare.

     Non e' il totale documento, e confonderli fa gridare lo
     strumento sui due casi piu' comuni in cui e' tutto regolare:

     - scissione dei pagamenti (esigibilita' S): l'IVA la versa
       l'ente all'erario, al fornitore va solo l'imponibile;
     - ritenuta d'acconto: la trattiene il cliente e la versa lui.

     In entrambi i casi le rate sono legittimamente piu' basse del
     totale. Uno strumento che lo segnala come anomalia viene spento
     dopo tre fatture. */
  if (doc.pagamento?.rate.length && doc.totale != null) {
    const somma = arrotonda(doc.pagamento.rate.reduce((a, r) => a + (r.importo || 0), 0));
    const scissione = doc.riepilogo.some(r => r.esigibilita === 'S');
    const imponibile = arrotonda(doc.riepilogo.reduce((a, r) => a + (r.imponibile || 0), 0));
    const base = scissione ? imponibile : doc.totale;
    const atteso = arrotonda(base - (doc.ritenuta?.importo || 0));

    const perche = [];
    if (scissione) perche.push('scissione dei pagamenti');
    if (doc.ritenuta?.importo) perche.push('ritenuta trattenuta dal cliente');

    if (Math.abs(somma - atteso) <= TOLLERANZA) {
      if (perche.length) {
        dice('ok', `Le rate sommano ${somma.toFixed(2)} invece di ${doc.totale.toFixed(2)}: `
          + `e' corretto, c'e' ${perche.join(' e ')}.`);
      }
    } else {
      dice('nota', `Le rate sommano ${somma.toFixed(2)}, ma da versare risultano `
        + `${atteso.toFixed(2)}.`);
    }
  }

  return esiti;
}

/* ------------------------------------------------------------
   5 — Ingresso
   ------------------------------------------------------------ */
export function leggiFattura(testo) {
  const radice = analizzaXml(testo);
  if (radice.nome !== 'FatturaElettronica' && radice.nome !== 'FatturaElettronicaSemplificata') {
    throw new Error(`Non e' una fattura elettronica: l'elemento principale e' <${radice.nome}>`);
  }
  const header = figlio(radice, 'FatturaElettronicaHeader');
  const trasmissione = figlio(header, 'DatiTrasmissione');

  const documenti = figliTutti(radice, 'FatturaElettronicaBody').map(b => {
    const d = corpo(b);
    d.controlli = controlla(d);
    return d;
  });

  return {
    versione: radice.attributi.versione || null,
    formato: val(trasmissione, 'FormatoTrasmissione') || null,
    progressivo: val(trasmissione, 'ProgressivoInvio') || null,
    codiceDestinatario: val(trasmissione, 'CodiceDestinatario') || null,
    pecDestinatario: val(trasmissione, 'PECDestinatario') || null,
    fornitore: anagrafica(figlio(header, 'CedentePrestatore')),
    cliente: anagrafica(figlio(header, 'CessionarioCommittente')),
    documenti
  };
}

/* ------------------------------------------------------------
   6 — File firmati (.p7m)

   Le fatture verso la pubblica amministrazione vanno firmate
   digitalmente, e arrivano come buste PKCS#7. Estrarre l'XML in
   modo rigoroso vorrebbe dire un parser ASN.1; qui si fa la cosa
   pragmatica — si cerca l'XML dentro la busta — e si dichiara
   che e' pragmatica.

   Cosa NON fa, ed e' importante dirlo: non verifica la firma.
   Legge il contenuto, non attesta chi l'ha emesso.
   ------------------------------------------------------------ */
export function estraiDaBusta(byte) {
  let testo = new TextDecoder('utf-8', { fatal: false }).decode(byte);

  // alcune buste sono in base64 invece che in DER binario
  const ripulito = testo.replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/=]+$/.test(ripulito) && ripulito.length > 100) {
    try {
      const bin = atob(ripulito);
      const arr = Uint8Array.from(bin, c => c.charCodeAt(0));
      testo = new TextDecoder('utf-8', { fatal: false }).decode(arr);
    } catch (e) { /* non era base64: si prosegue col testo grezzo */ }
  }

  const inizio = testo.search(/<\??[A-Za-z0-9_:.-]*(FatturaElettronica|xml)/);
  if (inizio === -1) throw new Error('Nessun XML di fattura trovato dentro la busta firmata');
  const chiusura = testo.lastIndexOf('FatturaElettronica>');
  if (chiusura === -1) throw new Error('XML incompleto dentro la busta firmata');
  return testo.slice(inizio, chiusura + 'FatturaElettronica>'.length);
}
