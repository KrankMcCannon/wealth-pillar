# R6 · Trasferimenti tra membri del gruppo

## Comportamento

- Da **Movimenti → Trasferimenti tra membri** si registra un trasferimento
  già effettuato. L'app non avvia bonifici.
- Il destinatario sceglie in anticipo un conto **quotidiano** intestato solo
  a sé. L'altro membro vede soltanto nome e identificatore della persona
  abilitata nello stesso gruppo. Il server decide quale conto accreditare:
  non accetta un identificatore del conto destinatario dal client.
- Il mittente usa un conto quotidiano intestato solo a sé. Non si aggiungono
  permessi di gestione su conti o categorie condivisi. La revoca e le modifiche
  a proprietari, tipo o liquidità invalidano il consenso, non i trasferimenti
  già confermati.
- Un trasferimento è una singola registrazione con due variazioni esatte in
  centesimi. Non è flusso esterno del gruppo; resta attribuito alle due parti
  registrate, anche se in seguito cambia la classificazione dei conti. La
  categoria di sistema non viene assegnata automaticamente ad alcuna busta.
- Le viste di un membro mostrano soltanto la propria gamba autorizzata.
  Una ricevuta contiene identificatore del movimento, data e importo, senza
  identificatori o saldi dei conti. Lo scope admin resta limitato al gruppo.
- I trasferimenti confermati sono in sola lettura. Non si possono eliminare
  indirettamente cancellando un conto; non c'è ancora uno storno guidato.
  L'eliminazione dell'intero gruppo conserva il percorso di cancellazione
  a cascata. Non mutare righe confermate a mano come procedura di rollback.

## Contabilità e sicurezza

Le azioni usano l'identità durevole esistente, vincolata ad attore, gruppo e
campi dell'intento. La stessa consegna non crea un secondo movimento.
Il comando acquisisce il blocco finanziario del gruppo, ricontrolla i due
membri, blocca i conti in ordine stabile e ricontrolla il consenso prima di
toccare il ledger. Le modifiche ai saldi e la ricevuta si confermano insieme.
Gli errori dopo l'inizio delle scritture annullano l'intero comando. La vista
non mostra un successo ottimistico e, se l'esito è incerto, verifica la stessa
identità già registrata nel browser. Nessun dato del form è salvato in IndexedDB.

La migrazione 0006 aggiunge il consenso disattivato in partenza, il riferimento
al destinatario e i controlli di integrità applicati ai nuovi dati. Non riclassifica
o retrodata movimenti storici. Non crea un indice sincrono sulla tabella grande
dei movimenti; i percorsi continuano a usare gruppo, conti, data e keyset.
Le letture di proiezione non richiedono chiamate esterne o letture aggiuntive per
ciascuna riga. Verifiche e lock seguono le semantiche di [ALTER TABLE PostgreSQL 17](https://www.postgresql.org/docs/17/sql-altertable.html)
e dei [blocchi di riga](https://www.postgresql.org/docs/17/explicit-locking.html).

## Ordine di rilascio, senza costi aggiuntivi

1. Prima di pubblicare il codice R6, applicare **0006** usando il processo di
   rilascio del progetto (`pnpm db:release --production --apply`, dal codice
   R6 verificato e col profilo di migrazione già configurato). Verificare
   `pending: 0`. La verifica Netlify è in sola lettura e ferma il deploy se
   il suo ruolo non vede il nuovo schema. Non usare `supabase db push`.
2. Pubblicare con `WP_MEMBER_TRANSFERS` assente o `false`: nessun nuovo invio
   è abilitato. In GitHub Actions il flag è attivo **solo** nel processo web
   di Playwright sul PostgreSQL locale isolato.
3. Per attivare, impostare `WP_MEMBER_TRANSFERS=true` nel contesto **Production**
   di Wealth Pillar su Netlify e riavviare il deploy dopo la verifica della
   migrazione. Non disabilitare `DB_DURABLE_OPERATIONS` per forzare l'invio.
4. Per sospendere nuovi invii, riportare il flag a `false` e mantenere il
   lettore R6 e lo schema: i movimenti confermati restano visibili e coerenti.
   Non ripubblicare un lettore pre-R6 dopo la prima registrazione: non conosce
   la nuova proiezione che oscura la controparte.

Le prove di regressione usano fixture sintetiche: A→B e B→A simultanei,
replay, revoca durante un invio, rollback a metà, gruppo estraneo, proiezioni
delle parti e percorso Chromium del consenso e della registrazione.
Nessuna prova muta il database di produzione.
