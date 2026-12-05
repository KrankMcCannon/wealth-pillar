# R7 · Movimenti, ricorrenze e tablet

- **Registrati** e **Ricorrenti** condividono la barra ma non la lettura.
  Il server istanzia solo il pannello indicato da `tab`. Non avvia richieste
  per il pannello nascosto e non precarica dati senza un gesto di attivazione.
  La scelta crea una voce nella cronologia del browser. I filtri già applicati
  all'URL (ricerca, periodo, conto, stato e persona) sopravvivono al cambio tab.
  Con la tastiera le frecce spostano il focus, Invio o Spazio aprono la vista.
  Una risposta lenta non sostituisce la vista corrente con dati vuoti.
- Per Ricorrenti c'è una lettura circoscritta a gruppo e prospettiva richiesta.
  Per un membro servono sia l'associazione alla serie sia l'accesso al conto.
  Per ciascuna serie si proiettano le sole date effettivamente collegate, da
  oggi in avanti, più la data originale delle una tantum. Non si carica
  l'intero storico per dimostrare la prossima scadenza.
- Scadenze, finestra dei **prossimi 7 giorni** e stima mensile usano lo stesso
  giorno contabile di Roma. Il giorno si aggiorna al cambio data, anche
  rientrando nella scheda del browser. Una scadenza registrata non conta due
  volte come «in arrivo»; la UI non usa il contatore di esecuzioni come prova.
  La cadenza già supportata, il clamp a fine mese, la pausa e l'annullamento
  della pausa non cambiano. Le una tantum non diventano costi mensili.
- Su tablet, Conti può affiancare quotidiani e riserve, e Ricorrenti affianca
  gruppi di scadenze senza cambiare l'ordine di lettura. Su telefono resta
  una colonna; niente shell desktop. CSV, notifiche e movimenti già
  registrati rimangono flussi separati.

## Misure e verifiche

- Il test di selezione server prova che la lettura inattiva non parte. Lo
  smoke Chromium trattiene la risposta del tab Ricorrenti, controlla il
  pannello ancora attivo, poi prova i filtri e la cronologia avanti/indietro.
  Un secondo percorso verifica pausa, annullamento, ricarica e filtri.
- Sul PostgreSQL 17 locale, dataset sintetico con 300.000 movimenti, 2.000
  serie totali e 20 nella vista: **1.200 → 20 date** proiettate. Mediana di
  cinque `EXPLAIN (ANALYZE, BUFFERS)` a cache calda: **1,44 → 0,53 ms**
  per il solo nucleo SQL del campione (aggregazione date storiche contro
  interrogazione per serie con l'indice esistente). Non è un tempo
  misurato su Supabase o un guadagno end-to-end.
- La suite test controlla fuso, anno bisestile, fine mese, eventuali date
  duplicate e il confine fra previsione e occorrenza collegata. Matrice
  browser: 320, 390, 768, 820 e 1024 px; il controllo sul testo ingrandito
  rimane nella matrice trasversale. Non sostituisce VoiceOver/TalkBack o
  la rotazione su iPhone, Android e iPad fisici.

Il cambio di tab usa navigation App Router ([riferimento Next.js](https://nextjs.org/docs/app/api-reference/functions/use-router)).
Nessuna migrazione, nuovo flag, cron o scrittura automatica. Non è stato
verificato un job di generazione: R7 modifica la previsione e la consultazione,
non la produzione delle occorrenze.
