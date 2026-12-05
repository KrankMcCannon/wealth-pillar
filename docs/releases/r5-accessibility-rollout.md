# R5 · Accessibilità, colori e leggibilità su tutta l’app

R5 mantiene il lavoro già previsto su Conti e navigazione. Estende a **tutte**
le pagine e sottopagine esistenti, e a tutte le sezioni, i criteri applicati
alla scheda «Come sono cambiate le spese» in R4. Non è un audit limitato alle
cinque schede principali. Stesso design system, stessi flussi, niente secondo
set di componenti o nuova spesa di servizio.

## Criteri comuni

- **Il testo dà il significato.** Specificare metrica, periodo, unità e
  direzione. «403,99 € in più di spesa» è diverso da un accredito o da
  «saldo in aumento». Segni algebrici solo quando sono necessari e spiegati.
  Zero, nessun dato, errore e dato non confrontabile non sono sinonimi.
- **Colori con un ruolo.** Usare i token di `DESIGN.md`: inchiostro per dati
  neutri, pine per azione primaria e selezione, income/expense per entrate
  e uscite effettive, warning per una cautela concreta. Distinguere
  collegamenti, selezione, errore e stato anche con testo, sottolineatura,
  forma o icona. Non dipingere un link come se il suo importo fosse un’entrata.
- **WCAG 2.2 AA come soglia.** Testo normale almeno 4,5:1 e testo grande
  almeno 3:1; componenti, indicatori necessari e focus verificati in
  entrambi i temi. Target ordinari a 44 px nel progetto (oltre il minimo AA
  di 24 px dove applicabile), azioni raggiungibili da tastiera, focus
  visibile e non coperto da elementi sticky, ripristino del focus quando si
  chiude un dialogo. Link con scopo e contesto, icone decorative escluse
  dalla lettura. Riferimento: [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
- **Mobile e tablet.** Verificare reflow a 320/390/820 px e testo ingrandito
  al 200%, nomi lunghi, importi grandi, vuoti ed errori. Nessuno scroll
  orizzontale di pagina; nelle tabelle che lo richiedono lo scroll è locale
  e segnalato. Grafici con un’alternativa leggibile in testo o tabella.
  Rispettare la preferenza di movimento ridotto.

## Matrice da completare prima della chiusura di R5

1. Inventariare tutte le route di `app/[locale]`, comprese autenticazione,
   onboarding, impostazioni, investimenti, consultazione dei conti, budget
   e storico, registrati e ricorrenti, report e dettagli di contributi.
   Per ogni route registrare anche le sezioni condizionali, i dialoghi,
   drawer, filtri, menu e conferme che può aprire, non solo il primo schermo.
2. Correggere prima token e componenti condivisi, poi le eccezioni locali.
   Verificare italiano/inglese, tema chiaro/scuro, admin/membro e stati
   attesi (caricamento, vuoto, errore, dati disponibili, invio pendente).
   Non riformulare i calcoli o indebolire le autorizzazioni per sistemare
   la presentazione.
3. Automatizzare navigazione da tastiera, nomi/ruoli, reflow e contrasto dove
   possibile con la suite esistente. Provare manualmente i flussi ad alto
   impatto con tastiera, VoiceOver o equivalente, zoom e tema scuro.
   Conservare la matrice con esito, riproduzione ed eccezioni giustificate.
   Nessuna dichiarazione di conformità finché non è stata verificata la
   copertura, e nessuna schermata omessa in silenzio.

Nessun cambiamento a Supabase o ai dati finanziari è necessario per questa
estensione. Le eventuali correzioni tecniche restano limitate a quanto
serve per accessibilità e navigazione, oltre al programma Conti già concordato.

## Implementazione R5

- La navigazione primaria è **Home · Movimenti · Budget · Conti · Rapporti**.
  Le sottopagine indicano il tab attivo senza dichiararlo come pagina corrente.
  Investimenti rimane collegato da Conti. Non cambia l'autorizzazione di nessun tab.
- Conti raggruppa per destinazione del denaro (quotidiano oppure riserva), non
  per tipo bancario. Un conto corrente esplicitamente destinato alle vacanze
  rimane una riserva; il nome e il tipo effettivo restano visibili. Le righe
  sono link, preservano la prospettiva del proprietario, e portano al dettaglio
  già collegato al registro filtrato. Il primo render usa i dati già autorizzati
  dal server anziché mostrare per un istante una lista vuota.
- I controlli condividono contorno di tastiera, contrasto del bordo dei campi,
  target ordinari da 44 px e preferenza di movimento ridotto. Il pannello
  aperto da tastiera riceve il focus senza aprire la tastiera virtuale; alla
  chiusura il focus torna al controllo di apertura, quando ancora presente.
  Gli importi di saldo sono in inchiostro; entrate e uscite hanno testo oltre
  al colore. Le riserve non sono un accredito o una spesa. Le serie dei grafici
  di Investimenti si possono leggere anche in tabella, caricata all'apertura.
- Nessun nuovo fornitore, dipendenza, flag, migrazione o scrittura in produzione.

### Matrice di regressione

Gli stati e le interazioni indicate nella colonna «Test» sono campioni, non una
certificazione. I layout di caricamento/errore, il dock dei filtri, le conferme e
i pannelli sono modificati anche attraverso le primitive condivise. Per una
modifica locale riprovare il caso specifico, oltre allo smoke.

| Superficie                              | Sezioni e stati da coprire                                                                        | Test / evidenza                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Accesso e registrazione                 | salto al contenuto, campi, collegamenti Clerk                                                     | Smoke anonimo su entrambe le route                                                      |
| Onboarding                              | gruppo, conti multipli, predefinito, avvisi, focus sul titolo del passo                           | Revisione dei componenti; niente creazione di identità o gruppi reali nei test          |
| Home                                    | disponibilità, budget, prossime scadenze, ultimi movimenti, cambio prospettiva, nuova transazione | Matrice route e smoke navigazione; no dati reali                                        |
| Movimenti                               | registrati, ricerca/filtri, paginazione, inserimento/modifica, conferma distruttiva               | Matrice e smoke transazioni                                                             |
| Ricorrenti                              | saldo stimato, accrediti/addebiti, filtri di stato, dettaglio, modifica e pausa                   | Matrice su tab ricorrenti; suite transazioni dedicata                                   |
| Conti e dettaglio                       | quotidiano/riserve, saldi, lista vuota, filtro membro, registro filtrato, aggiungi/modifica       | Smoke di classificazione, tastiera e persistenza; test di scope server                  |
| Budget, singolo budget, storico cicli   | stato corrente, uso / limite, dettaglio e dati grafico, confronto, lista e correzioni             | Matrice e smoke ciclo/snapshot R4                                                       |
| Rapporti                                | periodo, riepilogo, spesa per categoria, cambiamenti, riserve e cicli                             | Matrice e smoke drill-down; contrasto testo della scheda cambiamenti in entrambi i temi |
| Rapporti: periodo, contributi e riserva | dettagli, date, progressivi, stati senza dati, back                                               | Matrice sulle tre route e smoke dettaglio categoria                                     |
| Investimenti e simulazione              | totale/rendimento, ripartizione, benchmark, andamento, dati alternativi e simulazione             | Matrice e apertura da tastiera dei dati della simulazione                               |
| Impostazioni                            | profilo, gruppo/inviti, categorie, notifiche, preferenze, assistenza                              | Matrice, smoke pannello notifiche e test dei componenti                                 |
| Trasversali                             | skip link, focus, drawer, navigazione corrente, riduzione movimento, reflow                       | Controlli Chromium e verifiche unitarie delle primitive                                 |

Il gate Chromium attraversa pagine e sottopagine a 320/390/820 px e controlla
testo al 200% in un viewport compatibile, con percorsi in italiano e inglese.
L'audit non sostituisce una sessione manuale con VoiceOver/TalkBack, un controllo
su dispositivi fisici o una prova di ogni combinazione ruolo × tema × lingua ×
stato: nessuna dichiarazione di conformità WCAG complessiva.

La scelta dei metodi di accesso e la lingua dei testi interni al widget seguono
la configurazione di Clerk; lo smoke non presuppone che sia abilitato un campo
email e non esegue un login OAuth o una registrazione esterna.
