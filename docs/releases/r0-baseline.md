# R0 · Baseline SQL Wealth Pillar

Questo runner misura **query e mapping dei repository effettivi** su PostgreSQL 17 isolato. Non è un benchmark di rete, delle Server Actions, di Next.js o della percezione su iPhone/iPad. Non cambia codice applicativo, indici o policy.

## Esecuzione ripetibile

Usare Node e pnpm fissati dal repository; installare le dipendenze del checkout con il lockfile e avere i binari PostgreSQL 17 (inclusa l'estensione uuid-ossp) già installati. Esempio macOS/Homebrew, dalla radice:

```bash
node scripts/baseline/run.mjs \
  --pg-bin "$(brew --prefix postgresql@17)/bin" \
  --rows 10000,100000,1000000 \
  --samples 20 --concurrency 1,8 \
  --output output/database/r0-sql-baseline.json
```

Su Linux indicare, se non nel PATH, ad esempio --pg-bin /usr/lib/postgresql/17/bin. Per uno smoke usare --rows 10000 --concurrency 1. Il file di destinazione deve essere nuovo: non si sovrascrivono misure precedenti. Servono un utente locale non-root, spazio disco temporaneo e qualche minuto nella matrice completa. Non serve un progetto Supabase, una credenziale DB o l'app live.

### Isolamento

Il runner non accetta un URL nemmeno per localhost. Crea un cluster PostgreSQL 17 in una nuova directory privata /tmp, avvia **solo un socket Unix locale** senza endpoint TCP e controlla database e data directory prima di applicare le migrazioni canoniche. Non legge .env, non usa password e neutralizza le variabili DB e PG ereditate; il ruolo di lettura è pool_user appena creato nello stesso cluster. Il cluster viene fermato e rimosso anche in caso di errore ordinario. SIGKILL o interruzioni del sistema possono richiedere la pulizia del solo cluster temporaneo appartenente al runner.

Il seed usa 16 gruppi, otto persone e 17 conti per gruppo, un conto condiviso, categorie sbilanciate, movimenti in entrata/uscita e trasferimenti tra persone o verso riserve; date e ID deterministici, timestamp densi con microsecondi e anche null. Il gruppo caldo contiene circa il 60% delle righe, la persona selezionata circa 42% del gruppo caldo. Il report include le cardinalità effettive per gruppo/persona e per finestre di report. Durante il solo caricamento sintetico sono disabilitati i trigger utente di transactions dentro una transazione; CHECK e FK rimangono attivi. Si riesegue ANALYZE per coorte. I saldi fixture non derivano dal ledger; la query conti misura lettura/mapping, non correttezza dei saldi.

### Workload

| Caso                                   | Funzione effettiva / condizioni                                                                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ledger gruppo, membro, pagina profonda | TransactionsRepository.getByGroup con limite 30, filtro proprietario e cursore mediano a timestamp testuale; il calcolo del cursore non fa parte delle misure                                                         |
| Ledger conto e riserva                 | Stessa funzione; condizioni di ingresso/uscita per conto, classificazione spendibile/riserva con filtro proprietario                                                                                                  |
| Rapporti mensili e annuali             | TransactionsRepository.aggregateByGroup sul gruppo caldo, finestra unione corrente/confronto; include quanto poi viene scartato o riclassificato dal modello applicativo, non simula un futuro filtro SQL per persona |
| Home, proiezione conti                 | AccountsRepository.findByGroup con lettura relazionale attiva; non è il modello completo della Home                                                                                                                   |
| Budget corrente e storico              | BudgetPeriodsRepository.findActiveByUser e findByUser; non sono l'intera pagina o il calcolo budget                                                                                                                   |

Registriamo una SELECT per caso tramite il logger Drizzle e usiamo la **stessa SQL con i parametri della fixture** in EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON). Le misure sono chiamate complete del repository, incluso il mapping e, a concorrenza 8, l'attesa dell'unico pool con tre connessioni. Il JSON contiene fingerprint SQL, piano eseguito, numero di righe mappate, byte JSON mappati, max/p50/p95/p99 e picchi campionati del pool. I byte non sono il payload browser o i byte di rete. Il primo campione osservato non è a cache fredda; non svuotiamo cache OS o PostgreSQL. Con 20 campioni il p99 equivale al massimo: per decisioni prestazionali ripetere su host comparabili e aumentare il numero di campioni (es. 100).

## Come usare la baseline

- Prima di dichiarare una regressione, confrontare stesso commit base/schema, dataset, host, Node, PostgreSQL, concorrenza e numero di campioni. Considerare la forma del piano, righe esaminate vs restituite, cache e I/O, volume del risultato e coda del pool insieme ai percentili.
- Un indice o un aggregato non è una conclusione automatica. Per R1–R3 confrontare le query candidate con la baseline e riprovare parità contabile, permessi, costo di scrittura e interferenza tra tenant con test appositi. Questo runner non prova l'autorizzazione end-to-end.
- Misurare separatamente primo importo effettivo, tap → feedback, tap → contenuto caricato, payload RSC e Core Web Vitals usando la preview autenticata su database sintetico e profili mobili confrontabili. Nessuna misura di produzione o tempo di pagina si deduce dai benchmark repository.

## Riferimento misurato (5 dicembre 2026)

Mac arm64 (10 CPU logiche, 16 GiB), Node 24.22.3, PostgreSQL 17.11, base applicativa 6f4de69d e sei migrazioni canoniche verificate. Tutte le coorti completate, 20 campioni per caso e livello, unico pool da tre connessioni. Una singola rilevazione di sviluppo, non un target e non un test di carico in produzione.

| Righe complessive | Gruppo caldo | Membro caldo | p95 ledger gruppo iniziale, 1 / 8 | p95 ledger membro profondo, 1 / 8 | p95 report mese, 1 / 8 | p95 report anno, 1 / 8 |
| ----------------: | -----------: | -----------: | --------------------------------: | --------------------------------: | ---------------------: | ---------------------: |
|            10.000 |        6.008 |        2.530 |                    1,00 / 5,33 ms |                    1,59 / 5,17 ms |        5,97 / 34,94 ms |      16,40 / 126,26 ms |
|           100.000 |       60.010 |       25.201 |                    0,71 / 4,32 ms |                   7,47 / 22,14 ms |       27,11 / 98,97 ms |      94,27 / 739,87 ms |
|         1.000.000 |      600.001 |      252.099 |                   0,63 / 19,42 ms |                141,75 / 564,06 ms |   308,28 / 1.102,65 ms |   515,90 / 2.523,25 ms |

- Il ledger profondo usa già transactions_group_user_keyset_idx, ma a un milione di righe scarta **126.050 righe** nell'Index Scan per produrre 31 candidati. È un motivo per confrontare predicato e forma del cursore, non per aggiungere alla cieca un indice simile.
- Il report anno genera 63.118 righe aggregate e ~15,1 MB di JSON mappato nella coorte più grande. Il piano misura spill su disco (5.573 blocchi temporanei letti, 5.588 scritti). Sono le dimensioni della proiezione repository locale, non dati inviati al browser né latenza mobile. Prima di aumentare la memoria del database, verificare in R3 se si possono evitare gruppi e dimensioni non necessari **senza cambiare i totali**.
- A un milione la sola query conti Home restituisce 17 conti e ha p95 singolo 0,74 ms; non va scambiata per l'intero tempo della Home. Nessuna deduzione sulla velocità effettiva del front-end.
