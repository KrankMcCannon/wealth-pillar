# Daily Review del 25 dicembre

## Stato dell’implementazione locale

Sono stati aggiornati i confini Clerk, il ciclo di vita dei conti e dei profili,
la coerenza delle letture Reports, la destinazione finale delle transazioni e
le relazioni accessibili di PageTabs. Le finestre dei periodi Reports vengono
unite solo quando si sovrappongono o sono contigue.

La migrazione 0008 introduce titolari espliciti. Le associazioni storiche di
visibilità non provano la titolarità e non vengono promosse automaticamente.
Un amministratore può assegnare un successore a un conto senza titolari.
L’ultimo titolare può rinunciare. L’archiviazione richiede saldo zero e conserva
i movimenti. Alla cancellazione del profilo resta un riferimento non autenticante
con l’ultimo nome noto, che può differire dal nome al momento del movimento.

## Rilascio della migrazione

Prima del rilascio verificare il catalogo con il comando di verifica del
repository, contare i conti senza titolari e riconciliare i saldi con il ledger.
Preparare l’assegnazione esplicita da parte degli amministratori. La migrazione
e il codice applicativo devono essere coordinati, perché il codice legge le
nuove colonne. Dopo il rilascio verificare assegnazioni, conti archiviati,
accesso revocato e storico. In caso di problemi sospendere le scritture interessate
e usare il processo di recupero del database documentato in database-runtime.md.
Non eliminare i riferimenti storici per ripristinare il vecchio comportamento.

## Lavoro ancora aperto

- Estensione uniforme delle ricevute durable e dei controlli sotto lock a tutti
  i percorsi di mutazione, inclusi import e operazioni concorrenti lato client.
- Ripartizione annuale dei centesimi e verifica completa delle transizioni dei
  cicli e delle ricorrenze.
- Precedenza e lease dei writer Market Data, copertura temporale FX e misure
  su dati sintetici rappresentativi.
- Stato condiviso del roster, sessione di import e recupero dei relativi flussi.
- Verifiche residue di accessibilità, navigazione, filtri, investimenti e
  prefetch. Servono prove browser con ambiente di test disponibile.
- Verifica della CI sul commit esatto e procedura di rilascio. Nessuna modifica
  è stata pubblicata o applicata a un database remoto.
