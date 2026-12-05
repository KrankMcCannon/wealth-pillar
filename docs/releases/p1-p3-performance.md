# P1 + P3 · Accorciare il caricamento e il salvataggio

## P1: primo contenuto utile

- La sessione in EUR non fa richieste FX. Per le altre valute legge solo la
  coppia preferita dalla cache PostgreSQL (attesa massima 800 ms); mostra la data
  del cambio indicativo oppure la dicitura di fallback EUR. Il workflow
  esistente aggiorna le quotazioni: niente richiesta diretta a Frankfurter nel
  bootstrap. Gli importi contabili e i cambi storici degli investimenti non
  cambiano.
- La verifica delle categorie in uso parte solo nella gestione categorie e
  nell'editor di una categoria del gruppo, non all'apertura dell'app. Il server
  ricava il gruppo dalla sessione, espone solo le chiavi custom del gruppo e la
  UI non sblocca la cancellazione se l'uso è sconosciuto. La transazione di
  cancellazione e i vincoli database restano autorevoli.
- La finestra keyset di Movimenti e il caricamento delle opzioni indipendenti
  iniziano insieme. Filtri, scope member/admin, isolamento delle cache,
  proiezione degli importi e politica di prefetch invariati.

## P3: una lettura SQL in meno

La creazione ordinaria usa `UPDATE … RETURNING` per ricavare saldo e versione
dopo il trigger, senza un SELECT aggiuntivo per i conti modificati. I delta
zero conservano la lettura necessaria, senza un UPDATE fittizio. Restano
invariati l'ordine dei lock, i delta in centesimi, la transazione che racchiude
scritture e ricevuta e il retry idempotente. Il cambiamento non riscrive
modifica, cancellazione e import, né rimuove il lock di gruppo.

## Rilascio e confronto

Nessuna migrazione o modifica Netlify, Clerk o Supabase. Con i gate verdi,
squash su master secondo il normale rilascio. Il benchmark P0 continua a
usare PostgreSQL isolato e fixture sintetiche. Dopo il deploy, confrontare
sullo stesso telefono e rete prime aperture e riaperture, almeno alcuni
salvataggi reali normali su più run (senza generare movimenti di test sul
database famiglia). Verificare che per un normale movimento scompaia
`tx.balance-read` dalla telemetria; `tx.balance-write` include il RETURNING.
Su rete locale il risparmio di un round-trip non quantifica il guadagno
Ohio–Francoforte. Nel campione P0 la rilettura valeva 191,5 ms in una singola
richiesta, non una SLA. Terminata la finestra, disattivare la telemetria come
da [P0](p0-performance-measurement.md).
