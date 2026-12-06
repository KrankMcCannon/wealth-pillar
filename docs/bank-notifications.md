# Notifiche bancarie · dismissione

L’importazione dei movimenti dalle notifiche iOS è stata rimossa dal prodotto.
Non sono più presenti il collegamento dispositivi, la posta delle notifiche o
l’indirizzo webhook attivo. Un vecchio collegamento alle impostazioni non apre
più un pannello. L’importazione da file e i normali messaggi di esito restano
disponibili.

## Dati e rilascio

- Un movimento già registrato è un normale movimento del ledger. La rimozione
  applicativa non modifica movimenti, saldi, categorie o ricevute finanziarie.
  Ricategorizzare un movimento non crea più regole legate alle notifiche.
- Le tabelle storiche `bank_connections`, `bank_notification_events` e
  `bank_merchant_rules` sono mantenute solo per compatibilità con lo schema
  distribuito e per il rollback. Le migrazioni applicate e i metadati storici
  sono immutati. Questa release non esegue un backfill o una cancellazione.
- L’eventuale eliminazione fisica è un secondo rilascio, dopo conferma che
  la versione con endpoint rimosso è attiva e dopo la chiusura del periodo di
  rollback. Prima della migrazione, verificare la politica di conservazione
  per i payload e rilevare gli oggetti dipendenti senza leggere i payload.
  Il riferimento `bank_events_transaction_fkey` va dagli eventi ai movimenti,
  non in senso opposto. Aggiornare `public.category_reference_keys(uuid)`
  affinché le tabelle ritirate non concorrano all’uso della categoria, ma
  conservare le regole per transazioni, budget, ricorrenze e snapshot.
  Verificare anche la funzione condivisa `public.guard_category_reference()`
  e i trigger. Rimuovere esplicitamente le sole tabelle della funzionalità
  senza `CASCADE`, così dipendenze inattese fanno fallire la migrazione.
  Non cancellare righe dal ledger o dai registri finanziari.

## Coda persistente sul dispositivo

Se sul dispositivo è ancora attiva un’automazione di invio, disabilitarla
manualmente. Il nuovo applicativo non acquisisce gli invii e non legge né
cancella i file in coda sul dispositivo.
