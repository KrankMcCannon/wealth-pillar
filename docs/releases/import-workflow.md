# Movimenti: import da file

- «Importa» apre una pagina con quattro passaggi: file, conti, anteprima e
  ricevuta. I vecchi collegamenti `?modal=import` restano compatibili e usano lo
  stesso flusso. Il registro Movimenti non monta l’importazione durante la
  consultazione; l’anteprima usa lo scorrimento normale e mantiene la paginazione.
- Il ritorno conserva i filtri di Movimenti e l'origine Conti se corrisponde al
  conto filtrato; non accetta altre destinazioni né riapre modali. La prospettiva
  nel registro non cambia l'assegnazione suggerita dal flusso di importazione.
- File e anteprima restano in memoria; il registro di recupero conserva solo
  l’identità dell’operazione, non il documento. Uscendo dal collegamento di
  ritorno viene chiesta conferma se esiste una bozza; il browser può proteggere
  anche da ricariche/chiusure, ma non tutte le uscite interne e mobile.
- Stessa preparazione, stessi controlli sui duplicati, stessa scrittura con
  ricevuta e recupero; nessuna migrazione e nessuna nuova dipendenza.
- Le categorie suggerite ma assenti dal catalogo non vengono inviate: si può
  assegnare una categoria esistente o deselezionare la riga. Restano attivi
  i vincoli del database.
- Smoke con CSV sintetico: formato errato, assegnazione mancante, rientro
  annullato, anteprima su telefono, ricevuta e una sola riga dopo il reload.
  Il collaudo con tastiera, testo grande e VoiceOver su dispositivi fisici
  rimane distinto.
