# P0 · Misurare navigazione e inserimento

P0 aggiunge misure, non ottimizzazioni. Non introduce migrazioni, costi, nuovi
servizi, né modifiche ad autenticazione, cache finanziarie o permessi.

## Banco riproducibile

Usare la [fixture sintetica](../../tests/README.md): PostgreSQL usa-e-getta in
loopback e utente Clerk di sviluppo. Non usare dati o URL di produzione.
`pnpm baseline:browser` misura tramite un build Next di produzione:

- Home, Movimenti, Budget, Conti, Rapporti e dettaglio conto: primo contenuto
  utile in contesto nuovo, ricarica e, dove applicabile, tap dalla Home.
- Home → Movimenti e primo/secondo tap su Aggiungi: frame in cui compare la
  prima riga o l'importo è editabile; per il drawer anche richieste JS locali
  completate e byte effettivamente trasferiti.
- Crea transazione: IndexedDB dal tentativo di acquisizione alla fine della
  transazione locale; dal tap all'invio, primo byte e fine risposta POST; dal tap
  alla chiusura del drawer. Il test esige esattamente una riga dopo una
  navigazione di documento con ricerca esatta della fixture, non solo UI ottimistica.
- Il test del form usa due profili Chromium/Pixel 5: loopback e rete simulata
  (100 ms, 2/0,75 Mbit/s, CPU browser 4×). Il server e PostgreSQL restano
  locali, condividono la cache fra campioni e non sono riavviati per ogni tap.
  L'intercettazione Clerk disattiva la cache HTTP del browser.

Per una serie più lunga sul solo flusso di creazione:
`WP_TRANSACTION_PERF_SAMPLES=30 pnpm baseline:browser --grep 'durable save'`.
Default: 5 per profilo; min e max osservati non sono SLA. Il report del form
separa fallimenti per fase dal campione valido, mostra p75 a partire da 30
osservazioni valide e p95 a partire da 100. Il benchmark di navigazione riporta
campioni e mediana, non stime di coda fuorvianti con cinque osservazioni.
Ripetere su più run comparabili; registrare commit, ruolo, dispositivo, rete e
numero di fallimenti. I browser artifact non contengono URL, cookie, sessioni,
dati del form o snapshot. GitHub Actions → **CI** → esecuzione manuale con
`browser_baseline` pubblica solo JSON numerici; nessuna soglia arbitraria in CI.

## Diagnosi server opt-in

`WP_PERF_TELEMETRY=true` abilita i record `wp.performance.v1`, disattivi per
default. Da usare in una finestra breve e concordata (o solo sul banco).
Sessione e riferimenti separano auth, preferenze, FX, membri, conti/categorie e
categorie in uso; Movimenti misura il percorso cache/ledger. Crea transazione
separa autorizzazione, lock di gruppo e attore, claim, INSERT, scritture e
letture saldo, ricevuta, finalizzazione DB e invalidazione dopo commit.
La fase lock include il round-trip SQL; per distinguere l'attesa effettiva
dall'RTT verificare i segnali PostgreSQL nel banco isolato. `tx.total` include
le sottofasi: non sommare parent e child. Le fasi parallele della sessione
possono sovrapporsi. Un esito tecnico “completed” della sessione non dichiara
che tutti i servizi esterni siano disponibili.

Raggruppare le fasi dello stesso lavoro tramite `requestId` generato dal proxy,
sovrascritto a ogni richiesta e mai accettato come riferimento utente. Per
query, connessioni e pool usare per una finestra breve la telemetria già
presente con `DB_TELEMETRY_ENABLED=true`: gli eventi SQL contestualizzati
usano lo stesso identificativo; gli eventi globali di pool possono non
averlo. Niente payload, descrizioni, importi, ID di persone/conti, SQL,
parametri, indirizzi o messaggi di errore nel nuovo evento. Il benchmark
non esporta questi identificativi: browser e server si confrontano per
scenario/finestra nel banco. Non si aggiungono header di risposta o chiamate
di raccolta dal browser. Il mark User Timing del registro è solo locale e
richiede il mark di acquisizione esplicito nella pagina.

`firstInRuntimeForFlow` significa prima osservazione di quella fase in quella
istanza Node, non misura il cold start della piattaforma. In produzione,
`region` e `commit` si basano sui metadati Vercel `VERCEL_REGION` e
`VERCEL_GIT_COMMIT_SHA`; non dedurre la regione dalla CDN né da Supabase. Disattivare le opzioni dopo
la verifica; mai esportare log grezzi. Nessuna opzione è stata attivata in
produzione da P0.

## Criterio di passaggio a P1

Confermare sul banco le cause già riprodotte e confrontare il primo contenuto
utile su dispositivo reale. Su produzione osservare i normali utilizzi
autorizzati in una finestra concordata: niente movimenti di prova sul DB
famiglia. Distinguere il costo iniziale del documento dal tap idratato,
dalla prima apertura del form e dal commit; se il POST è lento solo ospitato,
verificare latenza Vercel–PostgreSQL, pool e cold start prima di cambiare
indici o lock. Le misure locali non sostituiscono questa verifica.
