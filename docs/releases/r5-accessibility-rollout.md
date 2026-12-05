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
