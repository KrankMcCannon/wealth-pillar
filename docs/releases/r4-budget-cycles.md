# R4 · Buste, cicli e storico

Budget confronta la stessa busta nel ciclo aperto e nel ciclo registrato
immediatamente precedente. Nei dettagli di un ciclo chiuso si possono
confrontare le buste salvate con quelle del ciclo precedente. Non è il confronto
dei mesi di calendario di Rapporti.

- L’identità è l’ID della busta, con intestatario e gruppo uguali. Una rinomina
  non interrompe la corrispondenza. Non si salta un ciclo senza dati per
  cercare un risultato più vecchio e non si associa una busta per nome.
- I limiti e le chiavi delle categorie vengono dalla configurazione salvata
  di ciascun ciclo. I totali storici provengono dai contributi firmati per
  categoria salvati nello stesso ciclo, con la stessa regola di spesa delle
  buste. Non vengono ricalcolati dal registro attuale. Se il consuntivo non
  si riconcilia, le identità sono ambigue o le definizioni sono state corrette
  dopo l’ultimo calcolo, il confronto non è verificabile.
- Il ciclo aperto dichiara che il valore è parziale. Se la durata o le
  categorie differiscono, si vedono importi, limiti e date ma non un delta
  di spesa fuorviante. Non si tagliano né si completano cicli a calendario.
- Lo storico è accessibile direttamente da Budget, reso con una pagina di
  massimo 20 cicli chiusi e un cursore per data e ID. L’indice mostra solo
  il gruppo e la persona autorizzati. Le vecchie righe senza gruppo non sono
  usate come prova nel confronto, e i collegamenti storici di Rapporti
  restano utilizzabili con i permessi esistenti.
- Il dettaglio apre in consultazione: importi archiviati, data dell’ultimo
  calcolo e movimenti attuali sono distinti. Le correzioni sono dietro una
  scelta esplicita, e il ricalcolo dei valori salvati richiede conferma.
  Ricalcolo e riapertura usano lo stesso meccanismo di ricevute di Budget,
  senza introdurre un nuovo registro delle versioni storiche.

**Nuovo ciclo** è un’azione esplicita: scegli la data di inizio; se esiste un
ciclo aperto, termina il giorno precedente. Le operazioni sulla sequenza
verificano le finestre inclusive sotto il lock già usato per l’intestatario.
Le date possono lasciare intervalli vuoti, non sovrapporsi. Chiusura e nuovo
ciclo rimangono atomici e il retry conserva la ricevuta dell’operazione.

Verifica: rinomina, storia assente o incoerente, categorie cambiate,
movimenti tardivi, sovrapposizioni e isolamento. La preview Chromium prova
busta → consuntivo in sola lettura → busta. Nessuna migrazione o ricostruzione
dei dati in produzione.

## Leggibilità del confronto in Rapporti

La scheda «Come sono cambiate le spese» usa direzioni scritte, date esplicite
per i due periodi e importi neutrali. I link ai movimenti sono riconoscibili
per sottolineatura, icona e nome accessibile, non per il verde. I dati e le
finestre di confronto non sono cambiati. R5 estende il criterio all’intera app:
[vai alla matrice di revisione](./r5-accessibility-rollout.md).
