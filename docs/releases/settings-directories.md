# Impostazioni: Categorie e Inviti

- Le righe di Impostazioni aprono due pagine vere, con ritorno naturale
  a Impostazioni. I link storici ai fogli continuano a funzionare.
- La pagina Categorie usa lo stesso catalogo ricercabile, le stesse sezioni
  Gruppo/Sistema e lo stesso editor. La verifica d’uso rimane on demand
  e la protezione lato server resta la fonte autorevole. Tornando dall’editor
  si mantiene ricerca/filtro e si ripristina il focus sulla riga.
- Gli amministratori vedono gli inviti in attesa con scadenza. La query prende
  il gruppo dalla sessione, espone solo i campi della lista e carica al massimo
  25 righe visibili per pagina con un cursore vincolato al gruppo.
  Una lettura indisponibile non viene mostrata come lista vuota.
- L’invito è solo registrato, non spedito né accettabile tramite email.
  Non sono stati aggiunti un provider email, un flusso di accettazione o
  impersonazione. Il cambio di nome del gruppo resta separato dall’invito.
- Nessuna migrazione o nuova configurazione. Il catalogo è condiviso fra
  pagina e vecchio foglio: nessuna seconda implementazione di ricerca,
  verifica d’uso o mutazione.
