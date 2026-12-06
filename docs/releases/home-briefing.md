# Home: saldo, azione e dettagli al posto giusto

- Un’unica superficie mette in evidenza «Disponibile da spendere»; il saldo
  dei conti di riserva è distinto. L’inserimento resta subito sotto. Budget,
  scadenze e ultimi movimenti sono liste leggere con collegamenti alle sezioni
  complete. Restano le stesse letture indipendenti e gli stessi limiti.
- Una selezione esplicita di una persona non diventa la prospettiva del gruppo
  se la persona è assente o se l’elenco non risponde. In quest’ultimo caso si
  può riprovare; il gruppo si apre solo con un’azione esplicita. Una sezione
  indisponibile non viene mostrata come vuota o con un saldo pari a zero.
- Home e Movimenti condividono la presentazione del segno e della direzione;
  la proiezione autorizzata del server continua a decidere quale lato vede il
  membro. Un trasferimento è neutro e distinto da un’entrata, e i trasferimenti
  tra membri non aprono l’editor. Le normali righe aprono lo stesso form e
  restituiscono il focus alla chiusura.
- Nessun cambiamento a query, cache, database, permessi, calcoli o deploy.
  Il passaggio non include la riorganizzazione di Inviti/Categorie in Impostazioni.

Verifica: regressioni DOM su saldo zero/errore, selezione, nuovo movimento,
continuità del perimetro e trasferimenti; smoke Chromium con dati sintetici
su telefono/tablet, tastiera, recupero filtro e scansione axe già richiesta.
