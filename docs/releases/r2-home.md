# R2 · Home per decidere

R2 parte da R1 e non cambia tab, schema, configurazione dei deploy o permessi.
La Home mobile mette in ordine il saldo dei conti spendibili, l’azione
«Aggiungi movimento», i budget attivi più utilizzati, le ricorrenze da
registrare e gli ultimi movimenti. Su tablet budget e ricorrenze sono affiancati.

## Contratti

- «Disponibile da spendere» è il saldo registrato dei conti classificati
  spendibili. La riserva è mostrata a parte. Non è il residuo dei budget né
  una previsione: le ricorrenze non modificano il saldo. Un conto condiviso
  conta una sola volta nella vista di gruppo.
- I budget mostrano al massimo tre voci per prospettiva in ordine di utilizzo.
  Il saldo del budget e il dettaglio usano lo stesso calcolo integrale: il
  limite vale solo per i risultati presentati, non per il registro contabile.
  Senza un periodo attivo non viene simulato un ciclo e non si legge il registro
  per quella persona. Ogni voce apre il dettaglio di R1.
- Le scadenze derivano dal calendario ricorrente riferito al giorno di Roma,
  senza mutazioni automatiche; la lista dei movimenti recenti è separata,
  limitata a tre e non include date successive a oggi.
- L’autenticazione precede tutte le letture. Solo gli admin ricevono le
  prospettive degli altri membri. Un membro non può cambiare perimetro con
  il parametro `user`. Per i movimenti recenti dei membri PostgreSQL non
  esegue il ramo della vista di gruppo. I link mantengono la prospettiva e
  il tasto Indietro dei dettagli torna al punto di partenza.
- Il saldo non dipende dal calcolo dei budget né dalla lettura delle
  ricorrenze o dei movimenti. Ogni sezione ha un fallback e distingue
  indisponibilità da zero o assenza di dati. Non si caricano categorie o
  grafici per la Home. Il prefetch automatico della barra riguarda un solo
  percorso vicino (Home o Transazioni) e solo la struttura della pagina;
  l’avvio delle letture di Home e Transazioni è rimandato alla navigazione
  effettiva. Il bootstrap della sessione legge in parallelo preferenze,
  lingua e, solo per gli admin, le persone del gruppo.

## Validazione

- Regressioni su saldo indipendente da un registro budget in attesa o in
  errore, riepilogo coerente con Budget anche su 2.500 movimenti, limiti
  per prospettiva, ruoli e ritorno contestuale.
- PostgreSQL isolato verifica che il saldo combaci con Conti dopo scritture e
  che il riepilogo recente escluda sia la vista di gruppo non richiesta
  sia i movimenti futuri.
- Il controllo Chromium obbligatorio prova Home → aggiunta → dettaglio
  budget → Home, conservando la prospettiva e senza overflow a 360/820 px.
- Per confrontare i tempi si usa `pnpm baseline:browser` su build di produzione
  locali, stessa fixture Clerk dev/PostgreSQL e stesso profilo Chromium Pixel 5.
  I dati di laboratorio non certificano la latenza Netlify né i Web Vitals
  sul campo. Il calcolo completo dei budget può ancora essere costoso
  sui periodi lunghi: resta fuori dal percorso critico del saldo.

Rilascio senza migrazioni, costi, nuovi segreti o flag di produzione.
